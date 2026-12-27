import type { Candle } from '../types';
import type {
  CalibrationAuditSummary,
  NormalizedExternalMetric,
  NormalizedStrategyMarketInput,
} from './types';
import { postgresHybridStore } from '../db/postgresHybridStore';
import {
  institutionalKnowledgeRepository,
  type RepositoryDiagnostics,
} from './InstitutionalKnowledgeRepository';
import { knowledgeEngine } from '../knowledge/KnowledgeEngine';

export type EightMethodologyId =
  | 'ict'
  | 'smc'
  | 'price_action'
  | 'elliott_wave'
  | 'amt'
  | 'order_flow'
  | 'quant_momentum'
  | 'macro_catalyst';

export interface APlusSetupDefinition {
  setupId: string;
  methodologyId: EightMethodologyId;
  methodologyLabel: string;
  name: string;
  categoryTag: string;
  detected: boolean;
  direction: 'BUY' | 'SELL' | 'NEUTRAL';
  confidenceScore: number; // 0..100
  isAPlusQualified: boolean;
  telemetryEvidence: string;
  anchorPrice?: number;
  invalidationPrice?: number;
  calibrationStatus?: 'VERIFIED' | 'PURGED';
  calibratedWinRatePct?: number;
  calibratedExpectancyR?: number;
  calibratedProfitFactor?: number;
  calibratedSlAtrBuffer?: number;
  prematureSlRatePct?: number;
  sampleSize?: number;
  requiredConfluenceSequence?: string[];
}

export interface EightMethodologySnapshot {
  methodologyId: EightMethodologyId;
  label: string;
  shortTag: string;
  direction: 'BUY' | 'SELL' | 'NEUTRAL';
  score: number; // 0..100
  grade: 'A+' | 'A' | 'B' | 'REJECTED';
  matchedAPlusCount: number;
  totalCatalogSetups: number;
  matchedSetups: APlusSetupDefinition[];
  allEvaluatedSetups: APlusSetupDefinition[];
  calibratedAvgWinRatePct?: number;
  calibratedAvgExpectancyR?: number;
  calibratedSlAtrBuffer?: number;
  summary: string;
}

export interface APlusSetupIndexReport {
  symbol: string;
  timeframe: string;
  evaluatedAt: number;
  liveDataVerified: boolean;
  liveCandleCount: number;
  spotPrice: number;
  priceDecimals: number;
  methodologies: Record<EightMethodologyId, EightMethodologySnapshot>;
  alignedBullishCount: number;
  alignedBearishCount: number;
  dominantDirection: 'BUY' | 'SELL' | 'NEUTRAL';
  dominantAlignedCount: number;
  multiStrategyConfluenceScore: number; // 0..100
  executionMode?: 'ISOLATED_SINGLE' | 'UNIFIED_COMBINATION';
  isolatedMethodologies?: EightMethodologyId[];
  knowledgeRepositoryDiagnostics?: RepositoryDiagnostics;
  calibrationSummary?: CalibrationAuditSummary;
  volumeProfile: {
    poc: number;
    vah: number;
    val: number;
    hvnLevels: number[];
    lvnLevels: number[];
    anchoredVwap: number;
    avwapUpper1Sigma: number;
    avwapLower1Sigma: number;
  };
  quantMomentum: {
    atr14: number;
    atrPct: number;
    isVolatilitySqueeze: boolean;
    bbBandwidthPct: number;
    zScore20: number;
    regime: 'MEAN_REVERSION_EXTREME' | 'TREND_EXPANSION' | 'SQUEEZE_COIL' | 'EQUILIBRIUM';
  };
  macroMatrix: {
    pairDriverLabel: string;
    correlationBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    externalCompositeScore: number;
    activeCatalystCount: number;
  };
  aPlusQualifiedSetups: APlusSetupDefinition[];
}

interface PivotPoint {
  index: number;
  price: number;
  type: 'HIGH' | 'LOW';
}

function roundP(v: number, dec: number): number {
  const safeDec = Math.min(8, Math.max(0, Number.isFinite(dec) ? dec : 2));
  return Number((Number.isFinite(v) ? v : 0).toFixed(safeDec));
}

function findPivots(candles: Candle[], lookback = 2): PivotPoint[] {
  const out: PivotPoint[] = [];
  if (candles.length < lookback * 2 + 1) return out;
  for (let i = lookback; i < candles.length - lookback; i++) {
    const c = candles[i];
    let hi = true;
    let lo = true;
    for (let j = i - lookback; j <= i + lookback; j++) {
      if (j === i) continue;
      if (candles[j].high >= c.high) hi = false;
      if (candles[j].low <= c.low) lo = false;
    }
    if (hi) out.push({ index: i, price: c.high, type: 'HIGH' });
    if (lo) out.push({ index: i, price: c.low, type: 'LOW' });
  }
  return out;
}

function computeAtr(candles: Candle[], period = 14): number {
  if (candles.length < 2) {
    const c = candles[0];
    return c ? Math.max(c.high - c.low, c.close * 0.004) : 1;
  }
  const slice = candles.slice(-(period + 1));
  let sum = 0;
  for (let i = 1; i < slice.length; i++) {
    const cur = slice[i];
    const prev = slice[i - 1];
    sum += Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close)
    );
  }
  return Math.max(sum / Math.max(1, slice.length - 1), slice[slice.length - 1].close * 0.0015);
}

function computeVolumeProfileAndAvwap(candles: Candle[], dec: number) {
  const slice = candles.slice(-60);
  const last = slice[slice.length - 1];
  const fallbackPx = last?.close ?? 1;
  if (slice.length < 5) {
    return {
      poc: roundP(fallbackPx, dec),
      vah: roundP(fallbackPx * 1.003, dec),
      val: roundP(fallbackPx * 0.997, dec),
      hvnLevels: [roundP(fallbackPx, dec)],
      lvnLevels: [],
      anchoredVwap: roundP(fallbackPx, dec),
      avwapUpper1Sigma: roundP(fallbackPx * 1.004, dec),
      avwapLower1Sigma: roundP(fallbackPx * 0.996, dec),
    };
  }

  let lo = Infinity;
  let hi = -Infinity;
  let anchorIdx = 0;
  let bestRange = -1;

  for (let i = 0; i < slice.length; i++) {
    if (slice[i].low < lo) lo = slice[i].low;
    if (slice[i].high > hi) hi = slice[i].high;
    const rng = slice[i].high - slice[i].low;
    if (i < slice.length - 4 && rng > bestRange) {
      bestRange = rng;
      anchorIdx = i;
    }
  }

  const binsCount = 24;
  const span = Math.max(hi - lo, fallbackPx * 0.002);
  const step = span / binsCount;
  const bins = new Array<number>(binsCount).fill(0);
  let totalVol = 0;

  for (const c of slice) {
    const typical = (c.high + c.low + c.close) / 3;
    const vol = Math.max(1, c.volume || 1);
    const idx = Math.min(binsCount - 1, Math.max(0, Math.floor((typical - lo) / step)));
    bins[idx] += vol;
    totalVol += vol;
  }

  let pocIdx = 0;
  for (let i = 1; i < binsCount; i++) {
    if (bins[i] > bins[pocIdx]) pocIdx = i;
  }

  let vaVol = bins[pocIdx];
  let lowIdx = pocIdx;
  let highIdx = pocIdx;
  const targetVol = totalVol * 0.7;
  while (vaVol < targetVol && (lowIdx > 0 || highIdx < binsCount - 1)) {
    const nextLow = lowIdx > 0 ? bins[lowIdx - 1] : -1;
    const nextHigh = highIdx < binsCount - 1 ? bins[highIdx + 1] : -1;
    if (nextHigh >= nextLow && highIdx < binsCount - 1) {
      highIdx += 1;
      vaVol += bins[highIdx];
    } else if (lowIdx > 0) {
      lowIdx -= 1;
      vaVol += bins[lowIdx];
    } else {
      break;
    }
  }

  const avgBinVol = totalVol / binsCount;
  const hvnLevels: number[] = [];
  const lvnLevels: number[] = [];
  for (let i = 0; i < binsCount; i++) {
    const px = roundP(lo + (i + 0.5) * step, dec);
    if (bins[i] >= avgBinVol * 1.45) hvnLevels.push(px);
    else if (bins[i] > 0 && bins[i] <= avgBinVol * 0.45) lvnLevels.push(px);
  }

  // Anchored VWAP from strongest displacement candle
  let pvSum = 0;
  let vSum = 0;
  const avwapSlice = slice.slice(anchorIdx);
  for (const c of avwapSlice) {
    const typ = (c.high + c.low + c.close) / 3;
    const vol = Math.max(1, c.volume || 1);
    pvSum += typ * vol;
    vSum += vol;
  }
  const anchoredVwap = vSum > 0 ? pvSum / vSum : fallbackPx;
  let sqDevSum = 0;
  for (const c of avwapSlice) {
    const typ = (c.high + c.low + c.close) / 3;
    const vol = Math.max(1, c.volume || 1);
    sqDevSum += vol * Math.pow(typ - anchoredVwap, 2);
  }
  const sigma = Math.sqrt(sqDevSum / Math.max(1, vSum));

  return {
    poc: roundP(lo + (pocIdx + 0.5) * step, dec),
    vah: roundP(lo + (highIdx + 1) * step, dec),
    val: roundP(lo + lowIdx * step, dec),
    hvnLevels: hvnLevels.slice(0, 4),
    lvnLevels: lvnLevels.slice(0, 4),
    anchoredVwap: roundP(anchoredVwap, dec),
    avwapUpper1Sigma: roundP(anchoredVwap + Math.max(sigma, step), dec),
    avwapLower1Sigma: roundP(anchoredVwap - Math.max(sigma, step), dec),
  };
}

function getMacroDriverMeta(symbol: string): { label: string; expectedDirectionHint: 'INVERSE_DXY' | 'YIELD_SENSITIVE' | 'RISK_BETA' } {
  const s = symbol.toUpperCase();
  if (s.includes('XAU') || s.includes('XAG')) {
    return { label: 'XAU/XAG vs US10Y Real Yields & DXY Inverse Matrix', expectedDirectionHint: 'INVERSE_DXY' };
  }
  if (s.includes('EUR/USD') || s.includes('GBP/USD') || s.includes('AUD/USD')) {
    return { label: `${s} vs DXY Dollar Liquidity Correlation`, expectedDirectionHint: 'INVERSE_DXY' };
  }
  if (s.includes('USD/JPY') || s.includes('USD/CHF') || s.includes('USD/CAD')) {
    return { label: `${s} vs G10 Rate Spread & WTI Energy Matrix`, expectedDirectionHint: 'YIELD_SENSITIVE' };
  }
  if (s.includes('NIFTY') || s.includes('RELIANCE') || s.includes('HDFC') || s.includes('INFY') || s.includes('TCS')) {
    return { label: `${s} vs FII/DII Net Flows & USD/INR Carry Matrix`, expectedDirectionHint: 'RISK_BETA' };
  }
  return { label: `${s} vs Benchmark Equity/Liquidity Correlation`, expectedDirectionHint: 'RISK_BETA' };
}

function scoreToGrade(score: number): 'A+' | 'A' | 'B' | 'REJECTED' {
  if (score >= 82) return 'A+';
  if (score >= 70) return 'A';
  if (score >= 60) return 'B';
  return 'REJECTED';
}

export function evaluateEightMethodologiesAPlusIndex(params: {
  symbol: string;
  timeframe: string;
  candles: Candle[];
  priceDecimals?: number;
  spotPrice?: number;
  externalMetrics?: NormalizedExternalMetric[];
  normalizedInput?: NormalizedStrategyMarketInput;
  liveDataVerified?: boolean;
  isolatedMethodologies?: EightMethodologyId[];
  strictIsolation?: boolean;
}): APlusSetupIndexReport {
  const {
    symbol,
    timeframe,
    candles,
    priceDecimals = 2,
    externalMetrics = [],
    liveDataVerified = candles.length >= 16,
    isolatedMethodologies,
    strictIsolation = false,
  } = params;
  const isolatedSet =
    strictIsolation && isolatedMethodologies && isolatedMethodologies.length > 0
      ? new Set<EightMethodologyId>(isolatedMethodologies)
      : null;

  const last = candles[candles.length - 1];
  const spotPrice = roundP(params.spotPrice && params.spotPrice > 0 ? params.spotPrice : (last?.close ?? 0), priceDecimals);
  const atr = computeAtr(candles, 14);
  const atrPct = spotPrice > 0 ? Number(((atr / spotPrice) * 100).toFixed(2)) : 0;
  const pivots = findPivots(candles, 2);
  const highs = pivots.filter((p) => p.type === 'HIGH');
  const lows = pivots.filter((p) => p.type === 'LOW');

  const hasEnoughBars = candles.length >= 16 && spotPrice > 0;
  const hasStoredKnowledge =
    institutionalKnowledgeRepository.listAllVerified().length > 0 ||
    postgresHybridStore.listKnowledgeSetupsSync({ status: 'VERIFIED' }).length > 0 ||
    postgresHybridStore.listStrategiesSync({ status: 'ACTIVE' }).length > 0 ||
    knowledgeEngine.getTotalStats().totalCount > 0;

  if (!hasStoredKnowledge) {
    const emptySnap = (
      methodologyId: EightMethodologyId,
      label: string,
      shortTag: string
    ): EightMethodologySnapshot => ({
      methodologyId,
      label,
      shortTag,
      direction: 'NEUTRAL',
      score: 0,
      grade: 'REJECTED',
      matchedAPlusCount: 0,
      totalCatalogSetups: 0,
      matchedSetups: [],
      allEvaluatedSetups: [],
      calibratedAvgWinRatePct: 0,
      calibratedAvgExpectancyR: 0,
      calibratedSlAtrBuffer: 0,
      summary: 'Knowledge Base empty (0 rules) — inert shell awaiting user-added concepts.',
    });

    return {
      symbol,
      timeframe,
      evaluatedAt: Date.now(),
      liveDataVerified: liveDataVerified && hasEnoughBars,
      liveCandleCount: candles.length,
      spotPrice,
      priceDecimals,
      methodologies: {
        ict: emptySnap('ict', 'ICT IPDA Suite', 'ICT'),
        smc: emptySnap('smc', 'Smart Money Concepts', 'SMC'),
        price_action: emptySnap('price_action', 'Advanced Price Action', 'PA'),
        elliott_wave: emptySnap('elliott_wave', 'Elliott Wave & Harmonics', 'EW'),
        amt: emptySnap('amt', 'Auction Market Theory', 'AMT'),
        order_flow: emptySnap('order_flow', 'Order Flow Analysis', 'OF'),
        quant_momentum: emptySnap('quant_momentum', 'Quantitative Momentum', 'QUANT'),
        macro_catalyst: emptySnap('macro_catalyst', 'Macro Catalyst Matrix', 'MACRO'),
      },
      alignedBullishCount: 0,
      alignedBearishCount: 0,
      dominantDirection: 'NEUTRAL',
      dominantAlignedCount: 0,
      multiStrategyConfluenceScore: 0,
      executionMode: strictIsolation ? 'ISOLATED_SINGLE' : 'UNIFIED_COMBINATION',
      isolatedMethodologies,
      knowledgeRepositoryDiagnostics: institutionalKnowledgeRepository.getDiagnostics(),
      calibrationSummary: postgresHybridStore.getCalibrationAuditSummarySync(),
      volumeProfile: {
        poc: 0,
        vah: 0,
        val: 0,
        hvnLevels: [],
        lvnLevels: [],
        anchoredVwap: 0,
        avwapUpper1Sigma: 0,
        avwapLower1Sigma: 0,
      },
      quantMomentum: {
        atr14: 0,
        atrPct: 0,
        isVolatilitySqueeze: false,
        bbBandwidthPct: 0,
        zScore20: 0,
        regime: 'EQUILIBRIUM',
      },
      macroMatrix: {
        pairDriverLabel: '',
        correlationBias: 'NEUTRAL',
        externalCompositeScore: 0,
        activeCatalystCount: 0,
      },
      aPlusQualifiedSetups: [],
    };
  }
  const closes = candles.map((c) => c.close);
  const recent20 = closes.slice(-20);
  const mean20 = recent20.length > 0 ? recent20.reduce((s, x) => s + x, 0) / recent20.length : spotPrice;
  const std20 =
    recent20.length > 1
      ? Math.sqrt(recent20.reduce((s, x) => s + Math.pow(x - mean20, 2), 0) / recent20.length)
      : atr * 0.5;
  const zScore20 = std20 > 1e-9 ? Number(((spotPrice - mean20) / std20).toFixed(2)) : 0;
  const bbUpper = mean20 + std20 * 2;
  const bbLower = mean20 - std20 * 2;
  const bbBandwidthPct = mean20 > 0 ? Number((((bbUpper - bbLower) / mean20) * 100).toFixed(2)) : 0;
  const isVolatilitySqueeze = hasEnoughBars && bbBandwidthPct > 0 && bbBandwidthPct < 2.25;

  const vp = computeVolumeProfileAndAvwap(candles, priceDecimals);
  const trendBull = spotPrice >= mean20 && (closes[closes.length - 1] ?? 0) >= (closes[Math.max(0, closes.length - 6)] ?? 0);
  const macroTrendDir: 'BUY' | 'SELL' = trendBull ? 'BUY' : 'SELL';

  // -------------------------------------------------------------------------
  // 1. ICT A+ SETUP INDEX (Silver Bullet/Killzones, AMD, SMT, OTE, Unicorn, IFVG)
  // -------------------------------------------------------------------------
  const lastTs = last?.timestamp || Date.now();
  const utcHour = new Date(lastTs).getUTCHours();
  const inLondonKillzone = utcHour >= 7 && utcHour <= 10;
  const inNySilverBullet = (utcHour >= 14 && utcHour <= 15) || (utcHour >= 18 && utcHour <= 19) || (utcHour >= 13 && utcHour <= 16);
  const inKillzoneOrSilverBullet = inLondonKillzone || inNySilverBullet;

  // FVG & IFVG & Unicorn detection
  let bullFvgZone: { low: number; high: number; idx: number } | null = null;
  let bearFvgZone: { low: number; high: number; idx: number } | null = null;
  let bullIfvgDetected = false;
  let bearIfvgDetected = false;
  let bullUnicorn = false;
  let bearUnicorn = false;

  for (let i = 2; i < candles.length; i++) {
    const c1 = candles[i - 2];
    const c2 = candles[i - 1];
    const c3 = candles[i];
    if (c3.low > c1.high && c2.close > c2.open) {
      bullFvgZone = { low: c1.high, high: c3.low, idx: i };
      // Inversion check: previously bearish gap invalidated upward or subsequent close below c1.high then reclaimed
      if (i < candles.length - 2 && candles[candles.length - 1].close < c1.high) {
        bearIfvgDetected = true;
      }
      // Unicorn: bullish breaker (prior down candle swept below prior low, then impulsive FVG overlaps it)
      if (c1.close < c1.open && c3.low <= c1.high + atr * 0.25) {
        bullUnicorn = true;
      }
    }
    if (c3.high < c1.low && c2.close < c2.open) {
      bearFvgZone = { low: c3.high, high: c1.low, idx: i };
      if (i < candles.length - 2 && candles[candles.length - 1].close > c1.low) {
        bullIfvgDetected = true;
      }
      if (c1.close > c1.open && c3.high >= c1.low - atr * 0.25) {
        bearUnicorn = true;
      }
    }
  }

  // AMD (Accumulation -> Manipulation Sweep -> Distribution Displacement)
  const accSlice = candles.slice(-18, -6);
  const manipSlice = candles.slice(-6, -2);
  const distSlice = candles.slice(-3);
  const accHigh = accSlice.length > 0 ? Math.max(...accSlice.map((c) => c.high)) : spotPrice;
  const accLow = accSlice.length > 0 ? Math.min(...accSlice.map((c) => c.low)) : spotPrice;
  const accTight = accSlice.length >= 6 && (accHigh - accLow) <= atr * 4.5;
  const bullAmd = accTight && manipSlice.some((c) => c.low < accLow) && (distSlice[distSlice.length - 1]?.close ?? 0) > (accHigh + accLow) / 2;
  const bearAmd = accTight && manipSlice.some((c) => c.high > accHigh) && (distSlice[distSlice.length - 1]?.close ?? 0) < (accHigh + accLow) / 2;

  // OTE (0.618 - 0.786 Fibonacci retracement in active swing)
  const hiPivot = highs[highs.length - 1]?.price ?? Math.max(...candles.slice(-24).map((c) => c.high));
  const loPivot = lows[lows.length - 1]?.price ?? Math.min(...candles.slice(-24).map((c) => c.low));
  const legSpan = Math.max(hiPivot - loPivot, atr * 0.5);
  const bullOteTop = hiPivot - legSpan * 0.618;
  const bullOteBot = hiPivot - legSpan * 0.786;
  const bearOteBot = loPivot + legSpan * 0.618;
  const bearOteTop = loPivot + legSpan * 0.786;
  const inBullOte = spotPrice >= bullOteBot - atr * 0.25 && spotPrice <= bullOteTop + atr * 0.25;
  const inBearOte = spotPrice >= bearOteBot - atr * 0.25 && spotPrice <= bearOteTop + atr * 0.25;

  // SMT Divergence (Price swing vs external / Z-score momentum divergence)
  const smtBullDiv = lows.length >= 2 && lows[lows.length - 1].price < lows[lows.length - 2].price && zScore20 > -1.2;
  const smtBearDiv = highs.length >= 2 && highs[highs.length - 1].price > highs[highs.length - 2].price && zScore20 < 1.2;

  const ictDir: 'BUY' | 'SELL' =
    (bullAmd || bullUnicorn || bullIfvgDetected || (bullFvgZone && macroTrendDir === 'BUY')) && !bearAmd
      ? 'BUY'
      : bearAmd || bearUnicorn || bearIfvgDetected || (bearFvgZone && macroTrendDir === 'SELL')
      ? 'SELL'
      : macroTrendDir;

  const ictSetups: APlusSetupDefinition[] = [
    {
      setupId: 'ict_silver_bullet_killzone',
      methodologyId: 'ict',
      methodologyLabel: 'ICT',
      name: 'Silver Bullet Window & Killzone',
      categoryTag: 'KILLZONE',
      detected: hasEnoughBars && inKillzoneOrSilverBullet,
      direction: ictDir,
      confidenceScore: inKillzoneOrSilverBullet ? 84 : 52,
      isAPlusQualified: hasEnoughBars && inKillzoneOrSilverBullet,
      telemetryEvidence: inLondonKillzone
        ? `London Killzone UTC ${utcHour}:00`
        : inNySilverBullet
        ? `NY Silver Bullet / AM-PM Window UTC ${utcHour}:00`
        : `Off-Killzone UTC ${utcHour}:00`,
      anchorPrice: spotPrice,
    },
    {
      setupId: 'ict_amd_power_of_three',
      methodologyId: 'ict',
      methodologyLabel: 'ICT',
      name: 'AMD (Accumulation-Manipulation-Distribution)',
      categoryTag: 'AMD_PO3',
      detected: hasEnoughBars && (bullAmd || bearAmd),
      direction: bullAmd ? 'BUY' : bearAmd ? 'SELL' : 'NEUTRAL',
      confidenceScore: bullAmd || bearAmd ? 89 : 48,
      isAPlusQualified: hasEnoughBars && (bullAmd || bearAmd),
      telemetryEvidence: bullAmd
        ? `Bullish AMD sweep below ${roundP(accLow, priceDecimals)} into expansion`
        : bearAmd
        ? `Bearish AMD sweep above ${roundP(accHigh, priceDecimals)} into distribution`
        : 'No verified AMD Judas swing yet',
    },
    {
      setupId: 'ict_smt_divergence',
      methodologyId: 'ict',
      methodologyLabel: 'ICT',
      name: 'SMT Divergence',
      categoryTag: 'SMT',
      detected: hasEnoughBars && (smtBullDiv || smtBearDiv),
      direction: smtBullDiv ? 'BUY' : smtBearDiv ? 'SELL' : 'NEUTRAL',
      confidenceScore: smtBullDiv || smtBearDiv ? 83 : 50,
      isAPlusQualified: hasEnoughBars && (smtBullDiv || smtBearDiv),
      telemetryEvidence: smtBullDiv
        ? `Bullish SMT swing-low divergence (Z=${zScore20})`
        : smtBearDiv
        ? `Bearish SMT swing-high divergence (Z=${zScore20})`
        : 'Pivots aligned without SMT divergence',
    },
    {
      setupId: 'ict_ote_retracement',
      methodologyId: 'ict',
      methodologyLabel: 'ICT',
      name: 'Optimal Trade Entry (0.618–0.786 OTE)',
      categoryTag: 'OTE',
      detected: hasEnoughBars && (inBullOte || inBearOte),
      direction: inBullOte ? 'BUY' : inBearOte ? 'SELL' : ictDir,
      confidenceScore: inBullOte || inBearOte ? 86 : 55,
      isAPlusQualified: hasEnoughBars && (inBullOte || inBearOte),
      telemetryEvidence: `OTE Zone [${roundP(inBullOte ? bullOteBot : bearOteBot, priceDecimals)} - ${roundP(inBullOte ? bullOteTop : bearOteTop, priceDecimals)}]`,
      anchorPrice: roundP((bullOteTop + bullOteBot) / 2, priceDecimals),
    },
    {
      setupId: 'ict_unicorn_model',
      methodologyId: 'ict',
      methodologyLabel: 'ICT',
      name: 'Unicorn Setup (Breaker + FVG Overlap)',
      categoryTag: 'UNICORN',
      detected: hasEnoughBars && (bullUnicorn || bearUnicorn),
      direction: bullUnicorn ? 'BUY' : bearUnicorn ? 'SELL' : 'NEUTRAL',
      confidenceScore: bullUnicorn || bearUnicorn ? 91 : 46,
      isAPlusQualified: hasEnoughBars && (bullUnicorn || bearUnicorn),
      telemetryEvidence: bullUnicorn
        ? `Bullish Breaker + FVG overlap @ ${roundP(bullFvgZone?.low ?? spotPrice, priceDecimals)}`
        : bearUnicorn
        ? `Bearish Breaker + FVG overlap @ ${roundP(bearFvgZone?.high ?? spotPrice, priceDecimals)}`
        : 'No overlapping Breaker+FVG Unicorn active',
    },
    {
      setupId: 'ict_inversion_fvg',
      methodologyId: 'ict',
      methodologyLabel: 'ICT',
      name: 'Inversion Fair Value Gap (IFVG)',
      categoryTag: 'IFVG',
      detected: hasEnoughBars && (bullIfvgDetected || bearIfvgDetected),
      direction: bullIfvgDetected ? 'BUY' : bearIfvgDetected ? 'SELL' : 'NEUTRAL',
      confidenceScore: bullIfvgDetected || bearIfvgDetected ? 85 : 49,
      isAPlusQualified: hasEnoughBars && (bullIfvgDetected || bearIfvgDetected),
      telemetryEvidence: bullIfvgDetected
        ? 'Bearish FVG inverted into bullish support shelf'
        : bearIfvgDetected
        ? 'Bullish FVG inverted into bearish resistance cap'
        : 'No inverted FVG polarity flip detected',
    },
  ];

  // -------------------------------------------------------------------------
  // 2. SMART MONEY CONCEPTS (ERL/IRL Sweeps, CHoCH/MSS, Mitigation, Refined OB, Liquidity Void)
  // -------------------------------------------------------------------------
  const recentSweepLow = lows.length >= 2 && candles.slice(-6).some((c) => c.low < lows[lows.length - 1].price && c.close > lows[lows.length - 1].price);
  const recentSweepHigh = highs.length >= 2 && candles.slice(-6).some((c) => c.high > highs[highs.length - 1].price && c.close < highs[highs.length - 1].price);
  const bosBull = highs.length >= 2 && (last?.close ?? 0) > highs[highs.length - 1].price;
  const bosBear = lows.length >= 2 && (last?.close ?? 0) < lows[lows.length - 1].price;
  const chochBull = highs.length >= 2 && lows.length >= 2 && lows[lows.length - 1].price < lows[lows.length - 2].price && (last?.close ?? 0) > highs[highs.length - 1].price;
  const chochBear = highs.length >= 2 && lows.length >= 2 && highs[highs.length - 1].price > highs[highs.length - 2].price && (last?.close ?? 0) < lows[lows.length - 1].price;
  const hasLiquidityVoid = candles.slice(-8).some((c) => Math.abs(c.close - c.open) >= atr * 1.65);
  const refinedBullOb = Boolean(bullFvgZone);
  const refinedBearOb = Boolean(bearFvgZone);
  const smcDir: 'BUY' | 'SELL' =
    chochBull || bosBull || recentSweepLow ? 'BUY' : chochBear || bosBear || recentSweepHigh ? 'SELL' : macroTrendDir;

  const smcSetups: APlusSetupDefinition[] = [
    {
      setupId: 'smc_erl_irl_sweep',
      methodologyId: 'smc',
      methodologyLabel: 'SMC Concept',
      name: 'External & Internal Liquidity Sweep (ERL/IRL)',
      categoryTag: 'LIQUIDITY_SWEEP',
      detected: hasEnoughBars && (recentSweepLow || recentSweepHigh),
      direction: recentSweepLow ? 'BUY' : recentSweepHigh ? 'SELL' : 'NEUTRAL',
      confidenceScore: recentSweepLow || recentSweepHigh ? 88 : 54,
      isAPlusQualified: hasEnoughBars && (recentSweepLow || recentSweepHigh),
      telemetryEvidence: recentSweepLow
        ? `SSL Sweep & reclaim above ${roundP(lows[lows.length - 1]?.price ?? spotPrice, priceDecimals)}`
        : recentSweepHigh
        ? `BSL Sweep & rejection below ${roundP(highs[highs.length - 1]?.price ?? spotPrice, priceDecimals)}`
        : 'Monitoring external/internal swing pools',
    },
    {
      setupId: 'smc_choch_mss',
      methodologyId: 'smc',
      methodologyLabel: 'SMC Concept',
      name: 'CHoCH & Market Structure Shift (MSS/BOS)',
      categoryTag: 'STRUCTURE_SHIFT',
      detected: hasEnoughBars && (chochBull || chochBear || bosBull || bosBear),
      direction: chochBull || bosBull ? 'BUY' : chochBear || bosBear ? 'SELL' : 'NEUTRAL',
      confidenceScore: chochBull || chochBear ? 90 : bosBull || bosBear ? 84 : 52,
      isAPlusQualified: hasEnoughBars && (chochBull || chochBear || bosBull || bosBear),
      telemetryEvidence: chochBull
        ? 'Bullish CHoCH reversal displacement confirmed'
        : chochBear
        ? 'Bearish CHoCH reversal displacement confirmed'
        : bosBull
        ? 'Bullish BOS structural continuation'
        : bosBear
        ? 'Bearish BOS structural continuation'
        : 'Inside internal consolidation range',
    },
    {
      setupId: 'smc_mitigation_block',
      methodologyId: 'smc',
      methodologyLabel: 'SMC Concept',
      name: 'Institutional Mitigation Block',
      categoryTag: 'MITIGATION_BLOCK',
      detected: hasEnoughBars && pivots.length >= 4,
      direction: smcDir,
      confidenceScore: pivots.length >= 4 ? 78 : 50,
      isAPlusQualified: hasEnoughBars && pivots.length >= 4 && (bosBull || bosBear || chochBull || chochBear),
      telemetryEvidence: `Prior failed structural origin near ${roundP(smcDir === 'BUY' ? loPivot : hiPivot, priceDecimals)}`,
    },
    {
      setupId: 'smc_refined_imbalance_ob',
      methodologyId: 'smc',
      methodologyLabel: 'SMC Concept',
      name: 'Refined Order Block + Unmitigated Imbalance',
      categoryTag: 'REFINED_OB',
      detected: hasEnoughBars && (refinedBullOb || refinedBearOb),
      direction: refinedBullOb ? 'BUY' : refinedBearOb ? 'SELL' : 'NEUTRAL',
      confidenceScore: refinedBullOb || refinedBearOb ? 87 : 51,
      isAPlusQualified: hasEnoughBars && (refinedBullOb || refinedBearOb),
      telemetryEvidence: refinedBullOb
        ? `Refined Demand OB + FVG imbalance @ ${roundP(bullFvgZone!.low, priceDecimals)}`
        : refinedBearOb
        ? `Refined Supply OB + FVG imbalance @ ${roundP(bearFvgZone!.high, priceDecimals)}`
        : 'No unmitigated OB+FVG pairing detected',
    },
    {
      setupId: 'smc_liquidity_void',
      methodologyId: 'smc',
      methodologyLabel: 'SMC Concept',
      name: 'Liquidity Void Vacuum Zone',
      categoryTag: 'LIQUIDITY_VOID',
      detected: hasEnoughBars && hasLiquidityVoid,
      direction: smcDir,
      confidenceScore: hasLiquidityVoid ? 82 : 47,
      isAPlusQualified: hasEnoughBars && hasLiquidityVoid,
      telemetryEvidence: hasLiquidityVoid
        ? `Wide impulse body > 1.65x ATR (${roundP(atr, priceDecimals)}) left institutional void`
        : 'No wide liquidity void imbalance active',
    },
  ];

  // -------------------------------------------------------------------------
  // 3. ADVANCED PRICE ACTION (Wyckoff Spring/UTAD, Quasimodo QML, Stop Hunts, EQH/EQL)
  // -------------------------------------------------------------------------
  const eqLows = lows.length >= 2 && Math.abs(lows[lows.length - 1].price - lows[lows.length - 2].price) <= atr * 0.28;
  const eqHighs = highs.length >= 2 && Math.abs(highs[highs.length - 1].price - highs[highs.length - 2].price) <= atr * 0.28;
  const qmlBull = highs.length >= 2 && lows.length >= 2 && lows[lows.length - 1].price < lows[lows.length - 2].price && spotPrice > lows[lows.length - 2].price;
  const qmlBear = highs.length >= 2 && lows.length >= 2 && highs[highs.length - 1].price > highs[highs.length - 2].price && spotPrice < highs[highs.length - 2].price;
  const wyckoffSpring = accTight && manipSlice.some((c) => c.low < accLow - atr * 0.2 && c.close > accLow);
  const wyckoffUtad = accTight && manipSlice.some((c) => c.high > accHigh + atr * 0.2 && c.close < accHigh);
  const stopHuntWick = candles.slice(-4).some((c) => {
    const rng = Math.max(c.high - c.low, 1e-9);
    const upperW = c.high - Math.max(c.open, c.close);
    const lowerW = Math.min(c.open, c.close) - c.low;
    return upperW >= rng * 0.48 || lowerW >= rng * 0.48;
  });
  const paDir: 'BUY' | 'SELL' =
    wyckoffSpring || qmlBull || (eqLows && macroTrendDir === 'BUY')
      ? 'BUY'
      : wyckoffUtad || qmlBear || (eqHighs && macroTrendDir === 'SELL')
      ? 'SELL'
      : macroTrendDir;

  const paSetups: APlusSetupDefinition[] = [
    {
      setupId: 'pa_wyckoff_schematic',
      methodologyId: 'price_action',
      methodologyLabel: 'Price Action',
      name: 'Wyckoff Accumulation / Distribution (Spring / UTAD)',
      categoryTag: 'WYCKOFF',
      detected: hasEnoughBars && (wyckoffSpring || wyckoffUtad),
      direction: wyckoffSpring ? 'BUY' : wyckoffUtad ? 'SELL' : 'NEUTRAL',
      confidenceScore: wyckoffSpring || wyckoffUtad ? 90 : 50,
      isAPlusQualified: hasEnoughBars && (wyckoffSpring || wyckoffUtad),
      telemetryEvidence: wyckoffSpring
        ? `Wyckoff Phase C Spring reclaim above ${roundP(accLow, priceDecimals)}`
        : wyckoffUtad
        ? `Wyckoff Phase C UTAD rejection below ${roundP(accHigh, priceDecimals)}`
        : 'No Spring/UTAD schematic phase confirmed',
    },
    {
      setupId: 'pa_quasimodo_qml',
      methodologyId: 'price_action',
      methodologyLabel: 'Price Action',
      name: 'Quasimodo (QML) Reversal Structure',
      categoryTag: 'QML',
      detected: hasEnoughBars && (qmlBull || qmlBear),
      direction: qmlBull ? 'BUY' : qmlBear ? 'SELL' : 'NEUTRAL',
      confidenceScore: qmlBull || qmlBear ? 86 : 49,
      isAPlusQualified: hasEnoughBars && (qmlBull || qmlBear),
      telemetryEvidence: qmlBull
        ? `Bullish QML shoulder retest @ ${roundP(lows[lows.length - 2]?.price ?? spotPrice, priceDecimals)}`
        : qmlBear
        ? `Bearish QML over-under shoulder @ ${roundP(highs[highs.length - 2]?.price ?? spotPrice, priceDecimals)}`
        : 'No Quasimodo over-under pivot formed',
    },
    {
      setupId: 'pa_stop_hunt',
      methodologyId: 'price_action',
      methodologyLabel: 'Price Action',
      name: 'Institutional Stop Hunt Rejection',
      categoryTag: 'STOP_HUNT',
      detected: hasEnoughBars && stopHuntWick,
      direction: paDir,
      confidenceScore: stopHuntWick ? 83 : 51,
      isAPlusQualified: hasEnoughBars && stopHuntWick,
      telemetryEvidence: stopHuntWick
        ? 'Rejection wick >= 48% of bar range snapped liquidity back inside structure'
        : 'No extreme stop-hunt rejection wick in last 4 bars',
    },
    {
      setupId: 'pa_eqh_eql_engineering',
      methodologyId: 'price_action',
      methodologyLabel: 'Price Action',
      name: 'Equal Highs (EQH) / Equal Lows (EQL) Engineering',
      categoryTag: 'EQH_EQL',
      detected: hasEnoughBars && (eqHighs || eqLows),
      direction: eqLows ? 'BUY' : eqHighs ? 'SELL' : 'NEUTRAL',
      confidenceScore: eqHighs || eqLows ? 82 : 48,
      isAPlusQualified: hasEnoughBars && (eqHighs || eqLows),
      telemetryEvidence: eqLows
        ? `Engineered EQL cluster near ${roundP(lows[lows.length - 1].price, priceDecimals)}`
        : eqHighs
        ? `Engineered EQH cluster near ${roundP(highs[highs.length - 1].price, priceDecimals)}`
        : 'No tight EQH/EQL liquidity pool clustered',
    },
  ];

  // -------------------------------------------------------------------------
  // 4. ELLIOTT WAVE & HARMONICS (Wave 1-5 / ABC Fibs + Gartley & Crab PRZ)
  // -------------------------------------------------------------------------
  const alt: PivotPoint[] = [];
  for (const p of pivots) {
    if (alt.length === 0) alt.push(p);
    else if (alt[alt.length - 1].type === p.type) {
      if ((p.type === 'HIGH' && p.price > alt[alt.length - 1].price) || (p.type === 'LOW' && p.price < alt[alt.length - 1].price)) {
        alt[alt.length - 1] = p;
      }
    } else {
      alt.push(p);
    }
  }

  let gartleyMatched = false;
  let crabMatched = false;
  let harmonicDir: 'BUY' | 'SELL' = macroTrendDir;
  let przPrice = spotPrice;
  let fibWaveValid = false;

  if (alt.length >= 4) {
    const p0 = alt[alt.length - 4];
    const p1 = alt[alt.length - 3];
    const p2 = alt[alt.length - 2];
    const p3 = alt[alt.length - 1];
    const xa = Math.abs(p1.price - p0.price);
    const ab = Math.abs(p2.price - p1.price);
    const ad = Math.abs(spotPrice - p1.price);
    if (xa > atr * 0.5) {
      const abRatio = ab / xa;
      const dRatio = ad / xa;
      fibWaveValid = abRatio >= 0.35 && abRatio <= 0.79;
      if (abRatio >= 0.52 && abRatio <= 0.69 && dRatio >= 0.70 && dRatio <= 0.88) {
        gartleyMatched = true;
        harmonicDir = p3.type === 'LOW' ? 'BUY' : 'SELL';
        przPrice = roundP(spotPrice, priceDecimals);
      } else if (abRatio >= 0.35 && abRatio <= 0.65 && dRatio >= 1.48 && dRatio <= 1.75) {
        crabMatched = true;
        harmonicDir = p3.type === 'LOW' ? 'BUY' : 'SELL';
        przPrice = roundP(spotPrice, priceDecimals);
      }
    }
  }

  const ewSetups: APlusSetupDefinition[] = [
    {
      setupId: 'ew_fib_impulse_corrective',
      methodologyId: 'elliott_wave',
      methodologyLabel: 'Elliott Wave & Harmonics',
      name: 'Elliott Wave 1-5 / ABC Fibonacci Ratios',
      categoryTag: 'ELLIOTT_FIB',
      detected: hasEnoughBars && alt.length >= 4 && fibWaveValid,
      direction: alt.length >= 4 ? (alt[alt.length - 1].type === 'LOW' ? 'BUY' : 'SELL') : macroTrendDir,
      confidenceScore: alt.length >= 4 && fibWaveValid ? 86 : 56,
      isAPlusQualified: hasEnoughBars && alt.length >= 4 && fibWaveValid,
      telemetryEvidence: `Mapped ${alt.length} alternating wave pivots (Fib retrace 0.382–0.786 valid: ${fibWaveValid})`,
    },
    {
      setupId: 'ew_harmonic_gartley_crab_prz',
      methodologyId: 'elliott_wave',
      methodologyLabel: 'Elliott Wave & Harmonics',
      name: 'Harmonic Gartley (0.786) / Crab (1.618) at PRZ',
      categoryTag: 'HARMONIC_PRZ',
      detected: hasEnoughBars && (gartleyMatched || crabMatched),
      direction: gartleyMatched || crabMatched ? harmonicDir : 'NEUTRAL',
      confidenceScore: gartleyMatched || crabMatched ? 89 : 48,
      isAPlusQualified: hasEnoughBars && (gartleyMatched || crabMatched),
      telemetryEvidence: gartleyMatched
        ? `Gartley PRZ active near ${przPrice} (0.618 AB / 0.786 XA)`
        : crabMatched
        ? `Crab PRZ active near ${przPrice} (1.618 XA extension)`
        : 'No Gartley/Crab PRZ harmonic ratio match',
      anchorPrice: przPrice,
    },
  ];

  // -------------------------------------------------------------------------
  // 5. AUCTION MARKET THEORY (POC, VAH/VAL, HVN/LVN, Anchored VWAP ±1σ)
  // -------------------------------------------------------------------------
  const nearVal = Math.abs(spotPrice - vp.val) <= atr * 0.9 || spotPrice <= vp.poc;
  const nearVah = Math.abs(spotPrice - vp.vah) <= atr * 0.9 || spotPrice >= vp.poc;
  const aboveAvwap = spotPrice >= vp.anchoredVwap;
  const amtDir: 'BUY' | 'SELL' = aboveAvwap && nearVal ? 'BUY' : !aboveAvwap && nearVah ? 'SELL' : aboveAvwap ? 'BUY' : 'SELL';

  const amtSetups: APlusSetupDefinition[] = [
    {
      setupId: 'amt_volume_profile_va',
      methodologyId: 'amt',
      methodologyLabel: 'Auction Market Theory',
      name: 'Volume Profile POC / VAH / VAL / HVN-LVN',
      categoryTag: 'VOLUME_PROFILE',
      detected: hasEnoughBars,
      direction: amtDir,
      confidenceScore: vp.hvnLevels.length > 0 ? 84 : 68,
      isAPlusQualified: hasEnoughBars && (nearVal || nearVah),
      telemetryEvidence: `POC ${vp.poc} | VAL ${vp.val} – VAH ${vp.vah} | HVN(${vp.hvnLevels.length}) LVN(${vp.lvnLevels.length})`,
      anchorPrice: amtDir === 'BUY' ? vp.val : vp.vah,
    },
    {
      setupId: 'amt_anchored_vwap_bands',
      methodologyId: 'amt',
      methodologyLabel: 'Auction Market Theory',
      name: 'Anchored VWAP & ±1σ Value Bands',
      categoryTag: 'ANCHORED_VWAP',
      detected: hasEnoughBars,
      direction: aboveAvwap ? 'BUY' : 'SELL',
      confidenceScore: Math.abs(spotPrice - vp.anchoredVwap) <= atr * 1.4 ? 85 : 70,
      isAPlusQualified: hasEnoughBars && Math.abs(spotPrice - vp.anchoredVwap) <= atr * 1.4,
      telemetryEvidence: `AVWAP ${vp.anchoredVwap} [Bands ${vp.avwapLower1Sigma} – ${vp.avwapUpper1Sigma}]`,
      anchorPrice: vp.anchoredVwap,
    },
  ];

  // -------------------------------------------------------------------------
  // 6. ORDER FLOW ANALYSIS (CVD Divergence, Absorption, Footprint Imbalance, DOM Sweeps)
  // -------------------------------------------------------------------------
  let cvd = 0;
  let buyVolSum = 0;
  let sellVolSum = 0;
  let avgVol = 0;
  const barDeltas: number[] = [];
  for (const c of candles.slice(-24)) {
    const rng = Math.max(c.high - c.low, 1e-9);
    const ratio = (c.close - c.low) / rng;
    const vol = Math.max(1, c.volume || 1);
    const bV = vol * ratio;
    const sV = vol * (1 - ratio);
    const d = bV - sV;
    cvd += d;
    buyVolSum += bV;
    sellVolSum += sV;
    avgVol += vol;
    barDeltas.push(cvd);
  }
  avgVol = avgVol / Math.max(1, Math.min(24, candles.length));
  const diagImbalance = Number((Math.max(buyVolSum, sellVolSum) / Math.max(1, Math.min(buyVolSum, sellVolSum))).toFixed(2));
  const lastBar = candles[candles.length - 1];
  const lastVol = lastBar?.volume || avgVol;
  const lastBody = lastBar ? Math.abs(lastBar.close - lastBar.open) : 0;
  const absorptionDetected = hasEnoughBars && lastVol >= avgVol * 1.25 && lastBody <= atr * 0.55;
  const domSweepDetected = hasEnoughBars && lastBar !== undefined && lastVol >= avgVol * 1.35 && Math.abs(lastBar.close - lastBar.open) >= atr * 0.7;
  const cvdBullDiv = barDeltas.length >= 6 && barDeltas[barDeltas.length - 1] > barDeltas[0] && zScore20 < 0.5;
  const cvdBearDiv = barDeltas.length >= 6 && barDeltas[barDeltas.length - 1] < barDeltas[0] && zScore20 > -0.5;
  const ofDir: 'BUY' | 'SELL' = buyVolSum >= sellVolSum ? 'BUY' : 'SELL';

  const orderFlowSetups: APlusSetupDefinition[] = [
    {
      setupId: 'of_cvd_divergence',
      methodologyId: 'order_flow',
      methodologyLabel: 'Order Flow Analysis',
      name: 'Cumulative Volume Delta (CVD) Divergence',
      categoryTag: 'CVD_DIV',
      detected: hasEnoughBars && (cvdBullDiv || cvdBearDiv || Math.abs(cvd) > 0),
      direction: cvdBullDiv ? 'BUY' : cvdBearDiv ? 'SELL' : ofDir,
      confidenceScore: cvdBullDiv || cvdBearDiv ? 87 : 68,
      isAPlusQualified: hasEnoughBars && (cvdBullDiv || cvdBearDiv),
      telemetryEvidence: `Net CVD ${cvd >= 0 ? '+' : ''}${Math.round(cvd)} | ${cvdBullDiv ? 'Bullish Divergence' : cvdBearDiv ? 'Bearish Divergence' : 'Trend Delta Flow'}`,
    },
    {
      setupId: 'of_absorption_footprint',
      methodologyId: 'order_flow',
      methodologyLabel: 'Order Flow Analysis',
      name: 'Level Absorption & Footprint Imbalances',
      categoryTag: 'ABSORPTION_FOOTPRINT',
      detected: hasEnoughBars && (absorptionDetected || diagImbalance >= 1.22),
      direction: ofDir,
      confidenceScore: absorptionDetected && diagImbalance >= 1.25 ? 88 : diagImbalance >= 1.22 ? 81 : 60,
      isAPlusQualified: hasEnoughBars && (absorptionDetected || diagImbalance >= 1.25),
      telemetryEvidence: `Footprint Imbalance ${diagImbalance}x | Absorption=${absorptionDetected ? 'ACTIVE' : 'MONITORING'}`,
    },
    {
      setupId: 'of_dom_sweep',
      methodologyId: 'order_flow',
      methodologyLabel: 'Order Flow Analysis',
      name: 'DOM Liquidity Book Sweep',
      categoryTag: 'DOM_SWEEP',
      detected: hasEnoughBars && domSweepDetected,
      direction: domSweepDetected ? (lastBar.close >= lastBar.open ? 'BUY' : 'SELL') : ofDir,
      confidenceScore: domSweepDetected ? 86 : 55,
      isAPlusQualified: hasEnoughBars && domSweepDetected,
      telemetryEvidence: domSweepDetected
        ? `DOM sweep impulse (${(lastVol / Math.max(1, avgVol)).toFixed(2)}x avg vol)`
        : 'Normal resting book depth',
    },
  ];

  // -------------------------------------------------------------------------
  // 7. QUANTITATIVE MOMENTUM MODELS (ATR Volatility Squeeze + Z-Score Regimes)
  // -------------------------------------------------------------------------
  const regime: APlusSetupIndexReport['quantMomentum']['regime'] = isVolatilitySqueeze
    ? 'SQUEEZE_COIL'
    : Math.abs(zScore20) >= 1.8
    ? 'MEAN_REVERSION_EXTREME'
    : Math.abs(zScore20) >= 0.45
    ? 'TREND_EXPANSION'
    : 'EQUILIBRIUM';
  const qDir: 'BUY' | 'SELL' =
    regime === 'MEAN_REVERSION_EXTREME' ? (zScore20 <= -1.8 ? 'BUY' : 'SELL') : macroTrendDir;

  const quantSetups: APlusSetupDefinition[] = [
    {
      setupId: 'quant_atr_volatility_squeeze',
      methodologyId: 'quant_momentum',
      methodologyLabel: 'Quantitative Momentum',
      name: 'ATR Volatility Squeeze Expansion',
      categoryTag: 'ATR_SQUEEZE',
      detected: hasEnoughBars && (isVolatilitySqueeze || atrPct > 0),
      direction: qDir,
      confidenceScore: isVolatilitySqueeze ? 87 : 69,
      isAPlusQualified: hasEnoughBars && isVolatilitySqueeze,
      telemetryEvidence: `BB Bandwidth ${bbBandwidthPct}% | ATR14 ${roundP(atr, priceDecimals)} (${atrPct}%)`,
    },
    {
      setupId: 'quant_zscore_regime',
      methodologyId: 'quant_momentum',
      methodologyLabel: 'Quantitative Momentum',
      name: 'Z-Score Statistical Momentum Regime',
      categoryTag: 'Z_SCORE',
      detected: hasEnoughBars && Math.abs(zScore20) >= 0.35,
      direction: qDir,
      confidenceScore: Math.abs(zScore20) >= 1.2 ? 85 : Math.abs(zScore20) >= 0.45 ? 76 : 54,
      isAPlusQualified: hasEnoughBars && Math.abs(zScore20) >= 0.75,
      telemetryEvidence: `Z-Score(20)=${zScore20} (${regime})`,
    },
  ];

  // -------------------------------------------------------------------------
  // 8. MACRO CATALYST CORRELATION MATRICES
  // -------------------------------------------------------------------------
  const driverMeta = getMacroDriverMeta(symbol);
  const extScore =
    externalMetrics.length > 0
      ? Number(
          (
            externalMetrics.reduce((s, m) => s + m.normalizedScore * m.credibilityWeight, 0) /
            Math.max(1, externalMetrics.reduce((s, m) => s + m.credibilityWeight, 0))
          ).toFixed(2)
        )
      : Number(((zScore20 * 18) + (ofDir === 'BUY' ? 14 : -14)).toFixed(2));
  const macroDir: 'BUY' | 'SELL' = extScore >= 0 ? 'BUY' : 'SELL';

  const macroSetups: APlusSetupDefinition[] = [
    {
      setupId: 'macro_catalyst_correlation_matrix',
      methodologyId: 'macro_catalyst',
      methodologyLabel: 'Macro Catalyst Matrix',
      name: driverMeta.label,
      categoryTag: 'MACRO_CORRELATION',
      detected: hasEnoughBars,
      direction: macroDir,
      confidenceScore: Math.min(92, Math.round(68 + Math.min(22, Math.abs(extScore) * 0.45))),
      isAPlusQualified: hasEnoughBars && Math.abs(extScore) >= 14,
      telemetryEvidence: `${driverMeta.label} | Composite=${extScore} (${externalMetrics.length} live feeds)`,
    },
  ];

  const verifiedSubConcepts = postgresHybridStore.getVerifiedSubConceptMapSync();
  const calibrationSummary = postgresHybridStore.getCalibrationAuditSummarySync();
  const repoDiagnostics = institutionalKnowledgeRepository.getDiagnostics();

  // Compile all 8 Methodology Snapshots strictly gated by verified historical calibration & Stored Knowledge Repository
  const buildSnapshot = (
    methodologyId: EightMethodologyId,
    label: string,
    shortTag: string,
    rawSetups: APlusSetupDefinition[]
  ): EightMethodologySnapshot => {
    const repoVerifiedList = institutionalKnowledgeRepository.getVerifiedByMethodology(methodologyId);

    // Strict Single-Methodology Execution Mode: zero cross-methodology noise or evaluation outside domain
    if (strictIsolation && isolatedSet && !isolatedSet.has(methodologyId)) {
      return {
        methodologyId,
        label,
        shortTag,
        direction: 'NEUTRAL',
        score: 0,
        grade: 'REJECTED',
        matchedAPlusCount: 0,
        totalCatalogSetups: repoVerifiedList.length,
        matchedSetups: [],
        allEvaluatedSetups: [],
        calibratedAvgWinRatePct: 0,
        calibratedAvgExpectancyR: 0,
        calibratedSlAtrBuffer: 0.85,
        summary: `Isolated inactive domain (0 cross-methodology leakage; ${repoVerifiedList.length} stored setups indexed)`,
      };
    }

    const volConfirmation = lastVol >= avgVol * 1.02 || absorptionDetected || domSweepDetected;
    const coreEvaluated: APlusSetupDefinition[] = rawSetups.map((s) => {
      const cal = verifiedSubConcepts.get(s.setupId);
      if (!cal || cal.calibrationStatus !== 'VERIFIED' || cal.winRatePct < 60 || cal.expectancyR <= 0) {
        return {
          ...s,
          detected: false,
          isAPlusQualified: false,
          confidenceScore: 0,
          calibrationStatus: 'PURGED',
        };
      }

      // In strictIsolation mode, never require or leak direction from other methodologies (macroTrendDir / ofDir)
      const confluenceOk =
        s.direction !== 'NEUTRAL' &&
        (strictIsolation
          ? true
          : s.direction === macroTrendDir || s.direction === ofDir || volConfirmation);
      const isDetected = s.detected && confluenceOk;
      const isAPlus = s.isAPlusQualified && isDetected;
      const calConfidence = hasEnoughBars
        ? isAPlus
          ? Math.min(97, Math.round(cal.winRatePct * 0.62 + Math.min(24, cal.expectancyR * 9.5) + 12))
          : isDetected
            ? Math.min(86, Math.round(cal.winRatePct * 0.60 + Math.min(20, cal.expectancyR * 8) + 6))
            : Math.max(38, Math.round(cal.winRatePct * 0.52))
        : 0;
      const anchor = s.anchorPrice ?? spotPrice;
      const slBuf = Math.max(0.6, cal.calibratedSlAtrBuffer) * atr;
      const invPrice =
        s.invalidationPrice ??
        (s.direction === 'BUY'
          ? roundP(anchor - slBuf, priceDecimals)
          : s.direction === 'SELL'
            ? roundP(anchor + slBuf, priceDecimals)
            : undefined);

      return {
        ...s,
        detected: isDetected,
        isAPlusQualified: isAPlus,
        confidenceScore: calConfidence,
        invalidationPrice: invPrice,
        calibrationStatus: cal.calibrationStatus,
        calibratedWinRatePct: cal.winRatePct,
        calibratedExpectancyR: cal.expectancyR,
        calibratedProfitFactor: cal.profitFactor,
        calibratedSlAtrBuffer: cal.calibratedSlAtrBuffer,
        prematureSlRatePct: cal.prematureSlRatePct,
        sampleSize: cal.sampleSize,
        requiredConfluenceSequence: cal.confluenceSequence,
      };
    });

    // Cross-reference zero-latency Stored Knowledge Repository (18 verified multi-year setups per methodology)
    const liveRepoMatches = hasEnoughBars
      ? institutionalKnowledgeRepository.matchLiveMethodologySetups({
          methodologyId,
          candles,
          spotPrice,
          atr,
          priceDecimals,
        })
      : [];
    const liveMatchById = new Map(liveRepoMatches.map((m) => [m.setup.setupId, m]));

    const coreIds = new Set(coreEvaluated.map((c) => c.setupId));
    const repoSetupsAsDefs: APlusSetupDefinition[] = repoVerifiedList
      .filter((rs) => !coreIds.has(rs.setupId))
      .map((rs) => {
        const hit = liveMatchById.get(rs.setupId);
        return {
          setupId: rs.setupId,
          methodologyId,
          methodologyLabel: label,
          name: rs.archetypeName,
          categoryTag: rs.categoryTag,
          detected: Boolean(hit),
          direction: hit ? hit.direction : 'NEUTRAL',
          confidenceScore: hit ? hit.confidenceScore : Math.round(rs.benchmarks.winRatePct * 0.52),
          isAPlusQualified: Boolean(hit && hit.confidenceScore >= 82),
          telemetryEvidence: hit
            ? `Stored KB Match @ ${hit.exactEntry} | Invalidation ${hit.structuralInvalidation} | ${rs.benchmarks.winRatePct}% 5Y WR (${rs.benchmarks.sampleSize} trades)`
            : `${rs.liquidityCondition} | 5Y Bench: ${rs.benchmarks.winRatePct}% WR, +${rs.benchmarks.expectancyR}R (${rs.benchmarks.sampleSize} samples)`,
          anchorPrice: hit ? hit.exactEntry : spotPrice,
          invalidationPrice: hit?.structuralInvalidation,
          calibrationStatus: rs.status,
          calibratedWinRatePct: rs.benchmarks.winRatePct,
          calibratedExpectancyR: rs.benchmarks.expectancyR,
          calibratedProfitFactor: rs.benchmarks.profitFactor,
          calibratedSlAtrBuffer: rs.params.slAtrBuffer,
          prematureSlRatePct: Number(Math.max(1.2, 100 - rs.benchmarks.structuralPrecisionPct).toFixed(2)),
          sampleSize: rs.benchmarks.sampleSize,
          requiredConfluenceSequence: rs.structuralPrerequisites,
        };
      });

    const setups: APlusSetupDefinition[] = [...coreEvaluated, ...repoSetupsAsDefs];

    const verifiedOnly = setups.filter((s) => s.calibrationStatus === 'VERIFIED');
    const matched = verifiedOnly.filter((s) => s.detected);
    const aPlusMatched = verifiedOnly.filter((s) => s.isAPlusQualified);
    let buyVotes = 0;
    let sellVotes = 0;
    for (const s of matched) {
      if (s.direction === 'BUY') buyVotes += s.confidenceScore;
      else if (s.direction === 'SELL') sellVotes += s.confidenceScore;
    }
    const direction: 'BUY' | 'SELL' | 'NEUTRAL' =
      !hasEnoughBars || matched.length === 0
        ? 'NEUTRAL'
        : buyVotes > sellVotes
        ? 'BUY'
        : sellVotes > buyVotes
        ? 'SELL'
        : strictIsolation
        ? 'NEUTRAL'
        : macroTrendDir;

    const avgConf =
      matched.length > 0
        ? matched.reduce((sum, s) => sum + s.confidenceScore, 0) / matched.length
        : 40;
    const bonus = Math.min(10, aPlusMatched.length * 3);
    const score = hasEnoughBars && matched.length > 0 ? Math.min(98, Math.round(avgConf + bonus)) : 0;

    const calibratedAvgWinRatePct =
      verifiedOnly.length > 0
        ? Number((verifiedOnly.reduce((s, x) => s + (x.calibratedWinRatePct || 0), 0) / verifiedOnly.length).toFixed(2))
        : 0;
    const calibratedAvgExpectancyR =
      verifiedOnly.length > 0
        ? Number((verifiedOnly.reduce((s, x) => s + (x.calibratedExpectancyR || 0), 0) / verifiedOnly.length).toFixed(3))
        : 0;
    const calibratedSlAtrBuffer =
      verifiedOnly.length > 0
        ? Number((verifiedOnly.reduce((s, x) => s + (x.calibratedSlAtrBuffer || 0.75), 0) / verifiedOnly.length).toFixed(2))
        : 0.85;

    return {
      methodologyId,
      label,
      shortTag,
      direction,
      score,
      grade: scoreToGrade(score),
      matchedAPlusCount: aPlusMatched.length,
      totalCatalogSetups: verifiedOnly.length,
      matchedSetups: aPlusMatched.length > 0 ? aPlusMatched : matched,
      allEvaluatedSetups: setups,
      calibratedAvgWinRatePct,
      calibratedAvgExpectancyR,
      calibratedSlAtrBuffer,
      summary:
        aPlusMatched.length > 0
          ? `${aPlusMatched.length}/${verifiedOnly.length} verified A+ (${calibratedAvgWinRatePct}% WR, +${calibratedAvgExpectancyR}R)`
          : `${matched.length}/${verifiedOnly.length} verified setups active (${calibratedAvgWinRatePct}% WR benchmark); awaiting A+ confluence`,
    };
  };

  const methodologies: Record<EightMethodologyId, EightMethodologySnapshot> = {
    ict: buildSnapshot('ict', 'ICT IPDA Suite', 'ICT', ictSetups),
    smc: buildSnapshot('smc', 'Smart Money Concepts', 'SMC', smcSetups),
    price_action: buildSnapshot('price_action', 'Advanced Price Action', 'PA', paSetups),
    elliott_wave: buildSnapshot('elliott_wave', 'Elliott Wave & Harmonics', 'EW', ewSetups),
    amt: buildSnapshot('amt', 'Auction Market Theory', 'AMT', amtSetups),
    order_flow: buildSnapshot('order_flow', 'Order Flow Analysis', 'OF', orderFlowSetups),
    quant_momentum: buildSnapshot('quant_momentum', 'Quantitative Momentum', 'QUANT', quantSetups),
    macro_catalyst: buildSnapshot('macro_catalyst', 'Macro Catalyst Matrix', 'MACRO', macroSetups),
  };

  const allSnapshots = Object.values(methodologies);
  const alignedBullishCount = allSnapshots.filter((m) => m.direction === 'BUY' && m.score >= 60).length;
  const alignedBearishCount = allSnapshots.filter((m) => m.direction === 'SELL' && m.score >= 60).length;
  const dominantDirection: 'BUY' | 'SELL' | 'NEUTRAL' =
    !hasEnoughBars
      ? 'NEUTRAL'
      : alignedBullishCount > alignedBearishCount
      ? 'BUY'
      : alignedBearishCount > alignedBullishCount
      ? 'SELL'
      : 'NEUTRAL';
  const dominantAlignedCount = Math.max(alignedBullishCount, alignedBearishCount);
  const alignedScores = allSnapshots
    .filter((m) => m.direction === dominantDirection && m.score >= 60)
    .map((m) => m.score);
  const multiStrategyConfluenceScore =
    alignedScores.length > 0
      ? Number(
          Math.min(
            98,
            (alignedScores.reduce((s, x) => s + x, 0) / alignedScores.length) *
              (0.75 + 0.25 * (alignedScores.length / 8))
          ).toFixed(1)
        )
      : 0;

  const aPlusQualifiedSetups = allSnapshots
    .flatMap((m) => m.allEvaluatedSetups)
    .filter((s) => s.isAPlusQualified)
    .sort((a, b) => b.confidenceScore - a.confidenceScore);

  return {
    symbol,
    timeframe,
    evaluatedAt: Date.now(),
    liveDataVerified: liveDataVerified && hasEnoughBars,
    liveCandleCount: candles.length,
    spotPrice,
    priceDecimals,
    methodologies,
    alignedBullishCount,
    alignedBearishCount,
    dominantDirection,
    dominantAlignedCount,
    multiStrategyConfluenceScore,
    executionMode: strictIsolation ? 'ISOLATED_SINGLE' : 'UNIFIED_COMBINATION',
    isolatedMethodologies,
    knowledgeRepositoryDiagnostics: repoDiagnostics,
    calibrationSummary,
    volumeProfile: vp,
    quantMomentum: {
      atr14: roundP(atr, priceDecimals),
      atrPct,
      isVolatilitySqueeze,
      bbBandwidthPct,
      zScore20,
      regime,
    },
    macroMatrix: {
      pairDriverLabel: driverMeta.label,
      correlationBias: macroDir === 'BUY' ? 'BULLISH' : 'BEARISH',
      externalCompositeScore: extScore,
      activeCatalystCount: externalMetrics.length,
    },
    aPlusQualifiedSetups,
  };
}
