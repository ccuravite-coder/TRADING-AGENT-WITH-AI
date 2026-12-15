import type { Candle, CurrencyPair } from '../types';
import { computeTechnicalIndicators } from '../indicators';
import { BASE_PRICES, getSymbolDecimals } from '../marketData';
import { orderFlowEngine } from '../orderFlowEngine';
import { evaluateEightMethodologiesAPlusIndex } from './InstitutionalSetupIndex';
import type {
  AdapterEvaluationCandidate,
  AdapterPatternGeometry,
  NormalizedExternalMetric,
  NormalizedStrategyMarketInput,
  RuleConditionPrimitive,
  RuleTreeEvaluationTrace,
  RuleTreeLeafNode,
  RuleTreeNode,
  RuleTreeNodeTrace,
  StrategyMethodologyDocument,
} from './types';

function detectSwingPivots(candles: Candle[], lookback = 2): Array<{ index: number; price: number; type: 'HIGH' | 'LOW' }> {
  const swings: Array<{ index: number; price: number; type: 'HIGH' | 'LOW' }> = [];
  if (candles.length < lookback * 2 + 1) return swings;
  for (let i = lookback; i < candles.length - lookback; i++) {
    const cur = candles[i];
    let isHigh = true;
    let isLow = true;
    for (let j = i - lookback; j <= i + lookback; j++) {
      if (j === i) continue;
      if (candles[j].high >= cur.high) isHigh = false;
      if (candles[j].low <= cur.low) isLow = false;
    }
    if (isHigh) swings.push({ index: i, price: cur.high, type: 'HIGH' });
    if (isLow) swings.push({ index: i, price: cur.low, type: 'LOW' });
  }
  return swings;
}

function resolveSessionTag(ts: number): NormalizedStrategyMarketInput['sessionTag'] {
  const utcHour = new Date(ts).getUTCHours();
  if (utcHour >= 12 && utcHour < 16) return 'OVERLAP';
  if (utcHour >= 7 && utcHour < 12) return 'LONDON';
  if (utcHour >= 16 && utcHour < 21) return 'NEW_YORK';
  if (utcHour >= 0 && utcHour < 7) return 'ASIAN';
  return 'GLOBAL';
}

export function normalizeMarketForAdapters(params: {
  symbol: string;
  timeframe: string;
  candles: Candle[];
  spotPrice?: number;
  priceDecimals?: number;
  externalMetrics?: NormalizedExternalMetric[];
}): NormalizedStrategyMarketInput {
  const { symbol, timeframe, candles, externalMetrics = [] } = params;
  const safeCandles = candles.length > 0 ? candles : [];
  const last = safeCandles[safeCandles.length - 1];
  const spotPrice = params.spotPrice && params.spotPrice > 0 ? params.spotPrice : (last?.close ?? 1);
  const decimals = params.priceDecimals ?? (symbol in BASE_PRICES ? getSymbolDecimals(symbol as CurrencyPair) : 2);
  const indicators = safeCandles.length >= 5
    ? computeTechnicalIndicators(safeCandles)
    : {
        rsi: 52,
        macd: { macdLine: 0, signalLine: 0, histogram: 0 },
        ema20: spotPrice,
        ema50: spotPrice,
        ema200: spotPrice,
        bollingerBands: { upper: spotPrice * 1.01, middle: spotPrice, lower: spotPrice * 0.99, bandwidth: 2.0 },
        atr: Math.max(spotPrice * 0.004, 0.0005),
        supportLevels: [spotPrice * 0.99],
        resistanceLevels: [spotPrice * 1.01],
      };

  const atr14 = Math.max(indicators.atr || spotPrice * 0.0035, 1e-6);
  const swings = detectSwingPivots(safeCandles, 2);

  // Compute Session VWAP & Order Flow snapshot cleanly without circular mutation
  let cumPv = 0;
  let cumVol = 0;
  for (const c of safeCandles.slice(-30)) {
    const typical = (c.high + c.low + c.close) / 3;
    const vol = Math.max(1, c.volume || 1);
    cumPv += typical * vol;
    cumVol += vol;
  }
  const vwap = cumVol > 0 ? Number((cumPv / cumVol).toFixed(decimals)) : spotPrice;

  let orderFlow: NormalizedStrategyMarketInput['orderFlow'] = {
    cvd: 0,
    buyingPressurePercent: 50,
    diagonalRatio: 1.0,
    pocPrice: vwap,
    vahPrice: Number((vwap + atr14 * 0.7).toFixed(decimals)),
    valPrice: Number((vwap - atr14 * 0.7).toFixed(decimals)),
    imbalanceRatio: 1.0,
  };

  if (symbol in BASE_PRICES) {
    try {
      const ofReport = orderFlowEngine.analyzeOrderFlow(symbol as CurrencyPair);
      const vp = ofReport.volumeProfile;
      const diagRatio = Number(
        (
          Math.max(vp.buyingPressurePercent, vp.sellingPressurePercent) /
          Math.max(15, Math.min(vp.buyingPressurePercent, vp.sellingPressurePercent))
        ).toFixed(2)
      );
      orderFlow = {
        cvd: vp.cumulativeVolumeDelta,
        buyingPressurePercent: vp.buyingPressurePercent,
        diagonalRatio: diagRatio,
        pocPrice: vp.pointOfControl,
        vahPrice: vp.valueAreaHigh,
        valPrice: vp.valueAreaLow,
        imbalanceRatio: diagRatio,
      };
    } catch {
      // keep fallback derived from OHLCV
    }
  } else if (safeCandles.length >= 2) {
    let netDelta = 0;
    let totalVol = 0;
    for (const c of safeCandles.slice(-15)) {
      const span = Math.max(1e-8, c.high - c.low);
      const buyRatio = (c.close - c.low) / span;
      const vol = Math.max(1, c.volume || 100);
      netDelta += vol * (2 * buyRatio - 1);
      totalVol += vol;
    }
    const buyPct = Math.min(90, Math.max(10, Math.round(50 + (netDelta / Math.max(1, totalVol)) * 40)));
    orderFlow = {
      ...orderFlow,
      cvd: Number(netDelta.toFixed(2)),
      buyingPressurePercent: buyPct,
      diagonalRatio: Number((Math.max(buyPct, 100 - buyPct) / Math.max(15, Math.min(buyPct, 100 - buyPct))).toFixed(2)),
      imbalanceRatio: Number((Math.max(buyPct, 100 - buyPct) / Math.max(15, Math.min(buyPct, 100 - buyPct))).toFixed(2)),
    };
  }

  const spread = Number((atr14 * 0.04).toFixed(decimals));
  const halfSpread = spread / 2;
  const ts = last?.timestamp ?? Date.now();
  const aPlusIndex = evaluateEightMethodologiesAPlusIndex({
    symbol,
    timeframe,
    candles: safeCandles,
    priceDecimals: decimals,
    spotPrice,
    externalMetrics,
    liveDataVerified: safeCandles.length >= 16,
  });

  return {
    symbol,
    timeframe,
    spotPrice,
    bid: Number((spotPrice - halfSpread).toFixed(decimals)),
    ask: Number((spotPrice + halfSpread).toFixed(decimals)),
    spread,
    priceDecimals: decimals,
    candles: safeCandles,
    atr14,
    rsi14: indicators.rsi || 52,
    ema20: indicators.ema20 || spotPrice,
    ema50: indicators.ema50 || spotPrice,
    ema200: indicators.ema200 || spotPrice,
    vwap: aPlusIndex.volumeProfile.anchoredVwap || vwap,
    bbBandwidthPct: aPlusIndex.quantMomentum.bbBandwidthPct || indicators.bollingerBands?.bandwidth || 2.0,
    swings,
    orderFlow: {
      ...orderFlow,
      pocPrice: aPlusIndex.volumeProfile.poc || orderFlow.pocPrice,
      vahPrice: aPlusIndex.volumeProfile.vah || orderFlow.vahPrice,
      valPrice: aPlusIndex.volumeProfile.val || orderFlow.valPrice,
    },
    externalMetrics,
    sessionTag: resolveSessionTag(ts),
    timestamp: ts,
    aPlusIndex,
  };
}

function detectFvg(candles: Candle[], atr: number, direction: 'BUY' | 'SELL'): { found: boolean; strengthAtr: number; startIndex: number; endIndex: number; high?: number; low?: number } {
  for (let i = candles.length - 1; i >= 2 && i >= candles.length - 22; i--) {
    const c1 = candles[i - 2];
    const c3 = candles[i];
    if (direction === 'BUY' && c3.low > c1.high) {
      const gap = c3.low - c1.high;
      const ratio = gap / Math.max(1e-8, atr);
      if (ratio >= 0.08) {
        return { found: true, strengthAtr: Number(ratio.toFixed(2)), startIndex: i - 2, endIndex: i, high: c3.low, low: c1.high };
      }
    }
    if (direction === 'SELL' && c3.high < c1.low) {
      const gap = c1.low - c3.high;
      const ratio = gap / Math.max(1e-8, atr);
      if (ratio >= 0.08) {
        return { found: true, strengthAtr: Number(ratio.toFixed(2)), startIndex: i - 2, endIndex: i, high: c1.low, low: c3.high };
      }
    }
  }
  return { found: false, strengthAtr: 0, startIndex: Math.max(0, candles.length - 3), endIndex: Math.max(0, candles.length - 1) };
}

function detectOrderBlock(candles: Candle[], atr: number, direction: 'BUY' | 'SELL'): { found: boolean; index: number; high: number; low: number } {
  for (let i = candles.length - 2; i >= 3 && i >= candles.length - 26; i--) {
    const ob = candles[i];
    const imp = candles[i + 1];
    if (!imp) continue;
    const move = Math.abs(imp.close - imp.open);
    if (direction === 'BUY' && ob.close < ob.open && imp.close > imp.open && move >= atr * 0.7) {
      return { found: true, index: i, high: ob.high, low: ob.low };
    }
    if (direction === 'SELL' && ob.close > ob.open && imp.close < imp.open && move >= atr * 0.7) {
      return { found: true, index: i, high: ob.high, low: ob.low };
    }
  }
  const fallback = candles[Math.max(0, candles.length - 4)];
  return { found: false, index: Math.max(0, candles.length - 4), high: fallback?.high ?? 0, low: fallback?.low ?? 0 };
}

function detectLiquiditySweep(candles: Candle[], direction: 'BUY' | 'SELL'): boolean {
  if (candles.length < 8) return false;
  const recent = candles.slice(-3);
  const prior = candles.slice(-18, -3);
  if (prior.length === 0) return false;
  const priorLow = Math.min(...prior.map((c) => c.low));
  const priorHigh = Math.max(...prior.map((c) => c.high));
  if (direction === 'BUY') {
    return recent.some((c) => c.low <= priorLow && c.close > priorLow);
  }
  return recent.some((c) => c.high >= priorHigh && c.close < priorHigh);
}

function detectPinOrEngulf(candles: Candle[], direction: 'BUY' | 'SELL'): boolean {
  if (candles.length < 3) return false;
  const prev = candles[candles.length - 2];
  const cur = candles[candles.length - 1];
  const body = Math.abs(cur.close - cur.open);
  const lowerWick = Math.min(cur.open, cur.close) - cur.low;
  const upperWick = cur.high - Math.max(cur.open, cur.close);

  if (direction === 'BUY') {
    const pin = lowerWick > Math.max(body * 1.4, (cur.high - cur.low) * 0.45);
    const engulf = cur.close > cur.open && prev.close < prev.open && cur.close >= prev.open;
    return pin || engulf;
  }
  const pin = upperWick > Math.max(body * 1.4, (cur.high - cur.low) * 0.45);
  const engulf = cur.close < cur.open && prev.close > prev.open && cur.close <= prev.open;
  return pin || engulf;
}

function evaluatePrimitive(
  primitive: RuleConditionPrimitive,
  market: NormalizedStrategyMarketInput,
  direction: 'BUY' | 'SELL',
  params: Record<string, number | string | boolean | number[] | string[]>,
  quorumMatchCount = 0
): { passed: boolean; observedValue: string | number | boolean } {
  const last = market.candles[market.candles.length - 1];
  const recentBars = market.candles.slice(-5);
  const maxBodyAtr = recentBars.reduce((mx, c) => Math.max(mx, Math.abs(c.close - c.open) / Math.max(1e-8, market.atr14)), 0);

  switch (primitive) {
    case 'EMA_TREND_STACK': {
      const aligned = direction === 'BUY'
        ? market.spotPrice >= market.ema20 && market.ema20 >= market.ema50 * 0.999
        : market.spotPrice <= market.ema20 && market.ema20 <= market.ema50 * 1.001;
      return { passed: aligned, observedValue: `${market.ema20.toFixed(2)}/${market.ema50.toFixed(2)}` };
    }
    case 'HTF_STRUCTURE_ALIGNMENT': {
      const aligned = direction === 'BUY'
        ? market.spotPrice >= market.ema50 || market.ema20 >= market.ema200
        : market.spotPrice <= market.ema50 || market.ema20 <= market.ema200;
      return { passed: aligned, observedValue: aligned };
    }
    case 'MSS_DISPLACEMENT': {
      return { passed: maxBodyAtr >= 0.85, observedValue: Number(maxBodyAtr.toFixed(2)) };
    }
    case 'FVG_IMBALANCE_PRESENT': {
      const fvg = detectFvg(market.candles, market.atr14, direction);
      return { passed: fvg.found, observedValue: fvg.strengthAtr };
    }
    case 'ORDER_BLOCK_MITIGATION': {
      const ob = detectOrderBlock(market.candles, market.atr14, direction);
      return { passed: ob.found, observedValue: ob.found };
    }
    case 'LIQUIDITY_SWEEP_REJECTION': {
      const swept = detectLiquiditySweep(market.candles, direction);
      return { passed: swept, observedValue: swept };
    }
    case 'PREMIUM_DISCOUNT_ZONE': {
      const highs = market.candles.slice(-30).map((c) => c.high);
      const lows = market.candles.slice(-30).map((c) => c.low);
      const hi = highs.length ? Math.max(...highs) : market.spotPrice;
      const lo = lows.length ? Math.min(...lows) : market.spotPrice;
      const pct = ((market.spotPrice - lo) / Math.max(1e-8, hi - lo)) * 100;
      const ok = direction === 'BUY' ? pct <= 62 : pct >= 38;
      return { passed: ok, observedValue: `${pct.toFixed(1)}%` };
    }
    case 'ELLIOTT_IMPULSE_WAVE':
    case 'ELLIOTT_ABC_CORRECTION': {
      return { passed: market.swings.length >= 3, observedValue: `${market.swings.length} pivots` };
    }
    case 'PIN_OR_ENGULF_REJECTION': {
      const ok = detectPinOrEngulf(market.candles, direction);
      return { passed: ok, observedValue: ok };
    }
    case 'ORDERFLOW_CVD_ALIGNMENT': {
      const ok = direction === 'BUY'
        ? market.orderFlow.buyingPressurePercent >= 50 || market.orderFlow.cvd >= 0
        : market.orderFlow.buyingPressurePercent <= 50 || market.orderFlow.cvd <= 0;
      return { passed: ok, observedValue: `Buy%=${market.orderFlow.buyingPressurePercent}` };
    }
    case 'ORDERFLOW_IMBALANCE_RATIO': {
      return { passed: market.orderFlow.imbalanceRatio >= 1.08, observedValue: market.orderFlow.imbalanceRatio };
    }
    case 'VWAP_DEVIATION_BAND': {
      const distAtr = Math.abs(market.spotPrice - market.vwap) / Math.max(1e-8, market.atr14);
      const ok = direction === 'BUY' ? market.spotPrice >= market.vwap - market.atr14 * 1.8 : market.spotPrice <= market.vwap + market.atr14 * 1.8;
      return { passed: ok && distAtr <= 2.8, observedValue: `${distAtr.toFixed(2)} ATR` };
    }
    case 'POC_VALUE_AREA_PROXIMITY': {
      const distAtr = Math.abs(market.spotPrice - market.orderFlow.pocPrice) / Math.max(1e-8, market.atr14);
      return { passed: distAtr <= 2.4, observedValue: `${distAtr.toFixed(2)} ATR` };
    }
    case 'VOLATILITY_SQUEEZE_EXPANSION': {
      const maxBw = typeof params.maxBbBandwidthPct === 'number' ? params.maxBbBandwidthPct : 3.2;
      const expanded = last ? Math.abs(last.close - last.open) >= market.atr14 * 0.65 : false;
      return { passed: market.bbBandwidthPct <= maxBw || expanded, observedValue: `${market.bbBandwidthPct.toFixed(2)}%` };
    }
    case 'FIB_GOLDEN_POCKET': {
      const windowCandles = market.candles.slice(-30);
      const highs = windowCandles.map((c) => c.high);
      const lows = windowCandles.map((c) => c.low);
      const hi = highs.length ? Math.max(...highs) : market.spotPrice;
      const lo = lows.length ? Math.min(...lows) : market.spotPrice;
      const swingSpan = hi - lo;
      const minValidSpan = Math.max(1e-8, market.atr14 * 1.4);
      const hiIdx = highs.indexOf(hi);
      const loIdx = lows.indexOf(lo);
      const retracementFromSwing =
        loIdx <= hiIdx
          ? (hi - market.spotPrice) / Math.max(1e-8, swingSpan) // Pullback from swing high (bullish golden pocket 0.618-0.786)
          : (market.spotPrice - lo) / Math.max(1e-8, swingSpan); // Bounce from swing low (bearish golden pocket 0.618-0.786)
      const ok = swingSpan >= minValidSpan && retracementFromSwing >= 0.58 && retracementFromSwing <= 0.786;
      return { passed: ok, observedValue: Number(retracementFromSwing.toFixed(3)) };
    }
    case 'RSI_MOMENTUM_REGIME': {
      return { passed: market.rsi14 >= 25 && market.rsi14 <= 78, observedValue: Number(market.rsi14.toFixed(1)) };
    }
    case 'ATR_VOLATILITY_ENVELOPE': {
      const atrPct = (market.atr14 / Math.max(1e-8, market.spotPrice)) * 100;
      return { passed: atrPct > 0.02 && atrPct < 8.5, observedValue: `${atrPct.toFixed(2)}%` };
    }
    case 'SESSION_KILLZONE_WINDOW': {
      return { passed: true, observedValue: market.sessionTag };
    }
    case 'EXTERNAL_METRIC_BIAS': {
      if (market.externalMetrics.length === 0) return { passed: true, observedValue: 'NO_EXTERNAL_CONFLICT' };
      const weighted = market.externalMetrics.reduce((acc, m) => acc + m.normalizedScore * m.credibilityWeight, 0);
      const ok = direction === 'BUY' ? weighted >= -15 : weighted <= 15;
      return { passed: ok, observedValue: Number(weighted.toFixed(1)) };
    }
    case 'FUSION_MULTI_ADAPTER_QUORUM': {
      return { passed: quorumMatchCount >= 2, observedValue: quorumMatchCount };
    }
    case 'ICT_KILLZONE_SILVER_BULLET': {
      const s = market.aPlusIndex?.methodologies.ict.allEvaluatedSetups.find((x) => x.setupId === 'ict_silver_bullet_killzone');
      return { passed: Boolean(s?.detected), observedValue: s?.telemetryEvidence ?? market.sessionTag };
    }
    case 'ICT_AMD_POWER_OF_THREE': {
      const s = market.aPlusIndex?.methodologies.ict.allEvaluatedSetups.find((x) => x.setupId === 'ict_amd_power_of_three');
      return { passed: Boolean(s?.detected && s.direction === direction), observedValue: s?.telemetryEvidence ?? false };
    }
    case 'ICT_SMT_DIVERGENCE': {
      const s = market.aPlusIndex?.methodologies.ict.allEvaluatedSetups.find((x) => x.setupId === 'ict_smt_divergence');
      return { passed: Boolean(s?.detected && s.direction === direction), observedValue: s?.telemetryEvidence ?? false };
    }
    case 'ICT_UNICORN_BREAKER_FVG': {
      const s = market.aPlusIndex?.methodologies.ict.allEvaluatedSetups.find((x) => x.setupId === 'ict_unicorn_model');
      return { passed: Boolean(s?.detected && s.direction === direction), observedValue: s?.telemetryEvidence ?? false };
    }
    case 'ICT_INVERSION_FVG': {
      const s = market.aPlusIndex?.methodologies.ict.allEvaluatedSetups.find((x) => x.setupId === 'ict_inversion_fvg');
      return { passed: Boolean(s?.detected && s.direction === direction), observedValue: s?.telemetryEvidence ?? false };
    }
    case 'SMC_CHOCH_MSS_SHIFT': {
      const s = market.aPlusIndex?.methodologies.smc.allEvaluatedSetups.find((x) => x.setupId === 'smc_choch_mss');
      return { passed: Boolean(s?.detected && s.direction === direction), observedValue: s?.telemetryEvidence ?? false };
    }
    case 'SMC_MITIGATION_REFINED_OB': {
      const s = market.aPlusIndex?.methodologies.smc.allEvaluatedSetups.find((x) => x.setupId === 'smc_refined_imbalance_ob');
      return { passed: Boolean(s?.detected && s.direction === direction), observedValue: s?.telemetryEvidence ?? false };
    }
    case 'SMC_LIQUIDITY_VOID': {
      const s = market.aPlusIndex?.methodologies.smc.allEvaluatedSetups.find((x) => x.setupId === 'smc_liquidity_void');
      return { passed: Boolean(s?.detected), observedValue: s?.telemetryEvidence ?? false };
    }
    case 'PA_WYCKOFF_SPRING_UTAD': {
      const s = market.aPlusIndex?.methodologies.price_action.allEvaluatedSetups.find((x) => x.setupId === 'pa_wyckoff_schematic');
      return { passed: Boolean(s?.detected && s.direction === direction), observedValue: s?.telemetryEvidence ?? false };
    }
    case 'PA_QUASIMODO_REVERSAL': {
      const s = market.aPlusIndex?.methodologies.price_action.allEvaluatedSetups.find((x) => x.setupId === 'pa_quasimodo_qml');
      return { passed: Boolean(s?.detected && s.direction === direction), observedValue: s?.telemetryEvidence ?? false };
    }
    case 'PA_EQH_EQL_ENGINEERING': {
      const s = market.aPlusIndex?.methodologies.price_action.allEvaluatedSetups.find((x) => x.setupId === 'pa_eqh_eql_engineering');
      return { passed: Boolean(s?.detected && s.direction === direction), observedValue: s?.telemetryEvidence ?? false };
    }
    case 'EW_HARMONIC_GARTLEY_CRAB_PRZ': {
      const s = market.aPlusIndex?.methodologies.elliott_wave.allEvaluatedSetups.find((x) => x.setupId === 'ew_harmonic_gartley_crab_prz');
      return { passed: Boolean(s?.detected && s.direction === direction), observedValue: s?.telemetryEvidence ?? false };
    }
    case 'AMT_AVWAP_VOLUME_NODES': {
      const m = market.aPlusIndex?.methodologies.amt;
      return { passed: Boolean(m && m.score >= 68 && m.direction === direction), observedValue: m?.summary ?? 'AMT' };
    }
    case 'OF_ABSORPTION_DOM_SWEEP': {
      const m = market.aPlusIndex?.methodologies.order_flow;
      return { passed: Boolean(m && m.score >= 68 && m.direction === direction), observedValue: m?.summary ?? 'OrderFlow' };
    }
    case 'QUANT_ZSCORE_MOMENTUM': {
      const m = market.aPlusIndex?.methodologies.quant_momentum;
      return { passed: Boolean(m && m.score >= 66 && m.direction === direction), observedValue: `Z=${market.aPlusIndex?.quantMomentum.zScore20 ?? 0}` };
    }
    case 'MACRO_CATALYST_MATRIX': {
      const m = market.aPlusIndex?.methodologies.macro_catalyst;
      return { passed: Boolean(m && m.score >= 65 && m.direction === direction), observedValue: m?.summary ?? 'MacroMatrix' };
    }
    default:
      return { passed: false, observedValue: 'UNKNOWN' };
  }
}

function compareThreshold(observed: string | number | boolean, leaf: RuleTreeLeafNode): boolean {
  if (leaf.operator === 'TRUTH') return Boolean(observed);
  if (typeof observed === 'number') {
    if (leaf.operator === '>=' && typeof leaf.threshold === 'number') return observed >= leaf.threshold;
    if (leaf.operator === '<=' && typeof leaf.threshold === 'number') return observed <= leaf.threshold;
    if (leaf.operator === '>' && typeof leaf.threshold === 'number') return observed > leaf.threshold;
    if (leaf.operator === '<' && typeof leaf.threshold === 'number') return observed < leaf.threshold;
    if (leaf.operator === '==' && typeof leaf.threshold === 'number') return observed === leaf.threshold;
    if (leaf.operator === 'BETWEEN' && Array.isArray(leaf.threshold)) {
      return observed >= leaf.threshold[0] && observed <= leaf.threshold[1];
    }
  }
  return Boolean(observed);
}

export function evaluateRuleTree(params: {
  strategy: StrategyMethodologyDocument;
  market: NormalizedStrategyMarketInput;
  direction: 'BUY' | 'SELL';
  quorumMatchCount?: number;
}): RuleTreeEvaluationTrace {
  const { strategy, market, direction, quorumMatchCount = 0 } = params;
  const traces: RuleTreeNodeTrace[] = [];

  const evalNode = (node: RuleTreeNode): { passed: boolean; scoreRatio: number } => {
    if (node.kind === 'LEAF') {
      const primRes = evaluatePrimitive(node.primitive, market, direction, strategy.parameterLibrary, quorumMatchCount);
      const passed =
        typeof primRes.observedValue === 'number' && node.operator !== 'TRUTH'
          ? primRes.passed && compareThreshold(primRes.observedValue, node)
          : primRes.passed;
      traces.push({
        nodeId: node.nodeId,
        label: node.label,
        primitive: node.primitive,
        passed,
        observedValue: primRes.observedValue,
        expectedThreshold: Array.isArray(node.threshold)
          ? `${node.threshold[0]}..${node.threshold[1]}`
          : String(node.threshold),
        weight: node.weight,
      });
      return { passed, scoreRatio: passed ? 1 : 0 };
    }

    const childResults = node.children.map((child) => ({ child, res: evalNode(child) }));
    const totalWeight = childResults.reduce((s, c) => s + c.child.weight, 0) || 1;
    const weightedPass = childResults.reduce((s, c) => s + (c.res.passed ? c.child.weight : c.res.scoreRatio * c.child.weight * 0.35), 0);
    const ratio = weightedPass / totalWeight;

    const requiredFailed = childResults.some(
      (c) => c.child.kind === 'LEAF' && c.child.required && !c.res.passed
    );

    if (node.kind === 'AND') {
      return { passed: !requiredFailed && childResults.every((c) => c.res.passed), scoreRatio: ratio };
    }
    if (node.kind === 'OR') {
      return { passed: !requiredFailed && childResults.some((c) => c.res.passed), scoreRatio: ratio };
    }
    const quorum = node.minQuorumRatio ?? 0.55;
    return { passed: !requiredFailed && ratio >= quorum, scoreRatio: ratio };
  };

  const rootRes = evalNode(strategy.ruleTree);
  const passedNodesCount = traces.filter((t) => t.passed).length;
  const failedNodesCount = traces.length - passedNodesCount;
  const confluenceScore = Number(Math.min(99, Math.max(15, rootRes.scoreRatio * 100)).toFixed(1));

  return {
    strategyId: strategy.id,
    passed: rootRes.passed,
    confluenceScore,
    passedNodesCount,
    failedNodesCount,
    totalNodesCount: traces.length,
    nodeTraces: traces,
  };
}

function inferDirectionalBias(market: NormalizedStrategyMarketInput): 'BUY' | 'SELL' {
  let score = 0;
  if (market.spotPrice >= market.ema20) score += 1;
  else score -= 1;
  if (market.ema20 >= market.ema50) score += 1;
  else score -= 1;
  if (market.orderFlow.buyingPressurePercent >= 52) score += 1;
  else if (market.orderFlow.buyingPressurePercent <= 48) score -= 1;
  const extBias = market.externalMetrics.reduce((s, m) => s + m.normalizedScore * m.credibilityWeight, 0);
  if (extBias > 10) score += 1;
  else if (extBias < -10) score -= 1;
  return score >= 0 ? 'BUY' : 'SELL';
}

function buildStructuralLevels(
  market: NormalizedStrategyMarketInput,
  direction: 'BUY' | 'SELL',
  minRr: number,
  calibratedSlAtrBuffer?: number
): { entry: number; sl: number; tp: number } {
  const safeDec = Math.min(8, Math.max(0, Number.isFinite(market.priceDecimals) ? market.priceDecimals : 2));
  const r = (v: number) => Number(v.toFixed(safeDec));
  const atr = Math.max(market.atr14, market.spotPrice * 0.0025);
  const maxAnchorDrift = atr * 0.35;
  const candidateNodes =
    direction === 'BUY'
      ? [market.orderFlow.valPrice, market.orderFlow.pocPrice, market.spotPrice]
      : [market.orderFlow.vahPrice, market.orderFlow.pocPrice, market.spotPrice];

  let anchoredEntry = market.spotPrice;
  for (const node of candidateNodes) {
    if (Number.isFinite(node) && node > 0 && Math.abs(node - market.spotPrice) <= maxAnchorDrift) {
      anchoredEntry = node;
      break;
    }
  }

  const entry = r(anchoredEntry);
  const slMult = Math.max(0.85, Math.min(2.2, calibratedSlAtrBuffer ?? 1.15));
  const slDist = atr * slMult;
  const tpDist = slDist * Math.max(3.05, minRr);
  if (direction === 'BUY') {
    const sl = r(Math.max(entry * 0.5, entry - slDist));
    const tp = r(entry + Math.max(tpDist, (entry - sl) * Math.max(3.05, minRr)));
    return { entry, sl, tp };
  }
  const sl = r(entry + slDist);
  const tp = r(Math.max(entry * 0.25, entry - Math.max(tpDist, (sl - entry) * Math.max(3.05, minRr))));
  return { entry, sl, tp };
}

function mapGrade(score: number): 'A+' | 'A' | 'B' | 'C' {
  if (score >= 82) return 'A+';
  if (score >= 70) return 'A';
  if (score >= 60) return 'B';
  return 'C';
}

export interface StrategyAdapter {
  readonly adapterKey: string;
  evaluate(
    market: NormalizedStrategyMarketInput,
    methodology: StrategyMethodologyDocument,
    peerCandidates?: AdapterEvaluationCandidate[]
  ): AdapterEvaluationCandidate | null;
}

class ParameterizedFrameworkAdapter implements StrategyAdapter {
  constructor(
    public readonly adapterKey: string,
    private readonly geometryKind: AdapterPatternGeometry['kind']
  ) {}

  public evaluate(
    market: NormalizedStrategyMarketInput,
    methodology: StrategyMethodologyDocument
  ): AdapterEvaluationCandidate | null {
    if (methodology.status !== 'ACTIVE' && methodology.status !== 'CANDIDATE') return null;

    const buyTrace = evaluateRuleTree({ strategy: methodology, market, direction: 'BUY' });
    const sellTrace = evaluateRuleTree({ strategy: methodology, market, direction: 'SELL' });
    const inferred = inferDirectionalBias(market);

    const direction: 'BUY' | 'SELL' =
      buyTrace.confluenceScore > sellTrace.confluenceScore + 4
        ? 'BUY'
        : sellTrace.confluenceScore > buyTrace.confluenceScore + 4
        ? 'SELL'
        : inferred;

    const trace = direction === 'BUY' ? buyTrace : sellTrace;
    const calSlMult =
      typeof methodology.parameterLibrary?.calibratedSlAtrBuffer === 'number'
        ? methodology.parameterLibrary.calibratedSlAtrBuffer
        : undefined;
    const levels = buildStructuralLevels(
      market,
      direction,
      methodology.riskBoundaries.minRiskReward,
      calSlMult
    );
    const winProbability = Number(
      Math.min(
        96,
        Math.max(
          40,
          trace.confluenceScore * 0.55 + methodology.winRate * 0.35 + methodology.credibilityScore * 10
        )
      ).toFixed(1)
    );

    let geometry: AdapterPatternGeometry | undefined;
    const len = market.candles.length;
    if (len >= 5) {
      if (this.geometryKind === 'FVG') {
        const fvg = detectFvg(market.candles, market.atr14, direction);
        geometry = {
          kind: 'FVG',
          label: `${methodology.frameworkFamily} ${direction} FVG`,
          startIndex: fvg.startIndex,
          endIndex: fvg.endIndex,
          highPrice: fvg.high ?? levels.entry + market.atr14 * 0.3,
          lowPrice: fvg.low ?? levels.entry - market.atr14 * 0.3,
        };
      } else if (this.geometryKind === 'ORDER_BLOCK') {
        const ob = detectOrderBlock(market.candles, market.atr14, direction);
        geometry = {
          kind: 'ORDER_BLOCK',
          label: `${methodology.frameworkFamily} ${direction} Order Block`,
          startIndex: ob.index,
          endIndex: len - 1,
          highPrice: ob.high,
          lowPrice: ob.low,
        };
      } else if (this.geometryKind === 'ELLIOTT_WAVE' && market.swings.length >= 3) {
        geometry = {
          kind: 'ELLIOTT_WAVE',
          label: `Wave Impulse ${direction}`,
          startIndex: market.swings[0].index,
          endIndex: market.swings[market.swings.length - 1].index,
          wavePoints: market.swings.slice(-5).map((sw, idx) => ({
            index: sw.index,
            price: sw.price,
            label: `W${idx + 1}`,
          })),
        };
      } else {
        geometry = {
          kind: this.geometryKind,
          label: `${methodology.name} Structure`,
          startIndex: Math.max(0, len - 8),
          endIndex: len - 1,
          highPrice: Math.max(levels.entry, levels.sl, levels.tp),
          lowPrice: Math.min(levels.entry, levels.sl, levels.tp),
        };
      }
    }

    const passedLabels = trace.nodeTraces.filter((n) => n.passed).map((n) => n.label);
    const failedLabels = trace.nodeTraces.filter((n) => !n.passed).map((n) => n.label);

    return {
      strategyId: methodology.id,
      strategyName: methodology.name,
      frameworkFamily: methodology.frameworkFamily,
      adapterKey: this.adapterKey,
      direction,
      rawEntryPrice: levels.entry,
      rawStopLoss: levels.sl,
      rawTakeProfit: levels.tp,
      winProbability,
      confluenceScore: trace.confluenceScore,
      grade: mapGrade(trace.confluenceScore),
      ruleTrace: trace,
      factors: passedLabels.length > 0 ? passedLabels : ['Fallback Structural Baseline'],
      rationale: `${methodology.name} evaluated ${trace.passedNodesCount}/${trace.totalNodesCount} rule-tree nodes (Confluence ${trace.confluenceScore}%). Passed: [${passedLabels.join(', ')}]${failedLabels.length ? `; Missing: [${failedLabels.join(', ')}]` : ''}.`,
      geometry,
      targetHorizonBars: Math.min(methodology.riskBoundaries.maxTargetHorizonBars, 24),
    };
  }
}

class FusionMetaStrategyAdapter implements StrategyAdapter {
  public readonly adapterKey = 'fusion-meta-adapter';

  public evaluate(
    market: NormalizedStrategyMarketInput,
    methodology: StrategyMethodologyDocument,
    peerCandidates: AdapterEvaluationCandidate[] = []
  ): AdapterEvaluationCandidate | null {
    const validPeers = peerCandidates.filter((c) => c.strategyId !== methodology.id);
    if (validPeers.length === 0) return null;

    let buyWeight = 0;
    let sellWeight = 0;
    for (const c of validPeers) {
      const w = (c.confluenceScore / 100) * (c.winProbability / 100);
      if (c.direction === 'BUY') buyWeight += w;
      else sellWeight += w;
    }

    const direction: 'BUY' | 'SELL' = buyWeight >= sellWeight ? 'BUY' : 'SELL';
    const agreeing = validPeers.filter((c) => c.direction === direction);
    const trace = evaluateRuleTree({
      strategy: methodology,
      market,
      direction,
      quorumMatchCount: agreeing.length,
    });

    const avgPeerScore =
      agreeing.length > 0
        ? agreeing.reduce((s, c) => s + c.confluenceScore, 0) / agreeing.length
        : 45;
    const blendedScore = Number(
      Math.min(98, trace.confluenceScore * 0.55 + avgPeerScore * 0.45).toFixed(1)
    );
    const levels = buildStructuralLevels(market, direction, methodology.riskBoundaries.minRiskReward);
    const winProbability = Number(
      Math.min(97, Math.max(45, blendedScore * 0.6 + methodology.winRate * 0.32 + 7)).toFixed(1)
    );

    return {
      strategyId: methodology.id,
      strategyName: methodology.name,
      frameworkFamily: 'FUSION',
      adapterKey: this.adapterKey,
      direction,
      rawEntryPrice: levels.entry,
      rawStopLoss: levels.sl,
      rawTakeProfit: levels.tp,
      winProbability,
      confluenceScore: blendedScore,
      grade: mapGrade(blendedScore),
      ruleTrace: { ...trace, confluenceScore: blendedScore },
      factors: [
        `${agreeing.length}/${validPeers.length} Modular Adapters Aligned (${direction})`,
        ...agreeing.slice(0, 4).map((a) => `${a.strategyName} (${a.confluenceScore}%)`),
      ],
      rationale: `Fusion Meta-Adapter synthesized ${agreeing.length}/${validPeers.length} live adapters on ${direction} vector with ${blendedScore}% multi-tree confluence.`,
      geometry: {
        kind: 'FUSION_CONFLUENCE',
        label: `Fusion ${direction} (${agreeing.length} Engines)`,
        startIndex: Math.max(0, market.candles.length - 12),
        endIndex: Math.max(0, market.candles.length - 1),
        highPrice: Math.max(levels.entry, levels.sl, levels.tp),
        lowPrice: Math.min(levels.entry, levels.sl, levels.tp),
      },
      targetHorizonBars: Math.min(methodology.riskBoundaries.maxTargetHorizonBars, 20),
      componentSignals: validPeers.map((c) => ({
        strategyId: c.strategyId,
        direction: c.direction,
        weight: Number((c.confluenceScore / 100).toFixed(2)),
        confluenceScore: c.confluenceScore,
      })),
    };
  }
}

export class StrategyAdapterRegistry {
  private static instance: StrategyAdapterRegistry;
  private adapters = new Map<string, StrategyAdapter>();

  private constructor() {
    this.register(new ParameterizedFrameworkAdapter('ict-adapter', 'FVG'));
    this.register(new ParameterizedFrameworkAdapter('smc-adapter', 'ORDER_BLOCK'));
    this.register(new ParameterizedFrameworkAdapter('price-action-adapter', 'PIN_ENGULF'));
    this.register(new ParameterizedFrameworkAdapter('elliott-wave-adapter', 'ELLIOTT_WAVE'));
    this.register(new ParameterizedFrameworkAdapter('vwap-cvd-adapter', 'VWAP_ABSORPTION'));
    this.register(new ParameterizedFrameworkAdapter('wyckoff-liquidity-adapter', 'ORDER_BLOCK'));
    this.register(new ParameterizedFrameworkAdapter('volatility-squeeze-adapter', 'FVG'));
    this.register(new ParameterizedFrameworkAdapter('harmonic-fib-adapter', 'ELLIOTT_WAVE'));
    this.register(new ParameterizedFrameworkAdapter('macro-carry-adapter', 'VWAP_ABSORPTION'));
    this.register(new ParameterizedFrameworkAdapter('order-flow-adapter', 'VWAP_ABSORPTION'));
    this.register(new ParameterizedFrameworkAdapter('quant-momentum-adapter', 'FVG'));
    this.register(new ParameterizedFrameworkAdapter('rule-tree-generic-adapter', 'PIN_ENGULF'));
    this.register(new FusionMetaStrategyAdapter());
  }

  public static getInstance(): StrategyAdapterRegistry {
    if (!StrategyAdapterRegistry.instance) {
      StrategyAdapterRegistry.instance = new StrategyAdapterRegistry();
    }
    return StrategyAdapterRegistry.instance;
  }

  public register(adapter: StrategyAdapter): void {
    this.adapters.set(adapter.adapterKey, adapter);
  }

  public getAdapter(adapterKey: string): StrategyAdapter {
    return this.adapters.get(adapterKey) ?? this.adapters.get('rule-tree-generic-adapter')!;
  }

  public listAdapterKeys(): string[] {
    return Array.from(this.adapters.keys());
  }

  public executeSingleAdapter(
    market: NormalizedStrategyMarketInput,
    methodology: StrategyMethodologyDocument
  ): AdapterEvaluationCandidate | null {
    const adapter = this.getAdapter(methodology.adapterKey);
    return adapter.evaluate(market, methodology);
  }

  public executeFusionMode(
    market: NormalizedStrategyMarketInput,
    methodologies: StrategyMethodologyDocument[],
    fusionDoc: StrategyMethodologyDocument
  ): {
    fusionCandidate: AdapterEvaluationCandidate | null;
    componentCandidates: AdapterEvaluationCandidate[];
  } {
    const activeNonFusion = methodologies.filter(
      (m) => m.id !== fusionDoc.id && (m.status === 'ACTIVE' || m.status === 'CANDIDATE')
    );
    const componentCandidates: AdapterEvaluationCandidate[] = [];
    for (const m of activeNonFusion) {
      const cand = this.executeSingleAdapter(market, m);
      if (cand) componentCandidates.push(cand);
    }
    const fusionAdapter = this.getAdapter(fusionDoc.adapterKey);
    const fusionCandidate = fusionAdapter.evaluate(market, fusionDoc, componentCandidates);
    return { fusionCandidate, componentCandidates };
  }
}

export const strategyAdapterRegistry = StrategyAdapterRegistry.getInstance();
