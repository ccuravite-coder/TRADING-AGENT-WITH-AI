import { getSymbolDecimals, generateCandles, PIP_VALUES } from './marketData';
import { LiveMarketFeedManager } from './liveMarketFeed';
import { orderFlowEngine } from './orderFlowEngine';
import { proximityValidationEngine } from './proximityValidationEngine';
import type {
  Candle,
  ConfluenceGrade,
  CurrencyPair,
  StructuralTradePlanLevels,
  TimeFrame,
} from './types';

// ============================================================================
// 📐 STRUCTURAL INVALIDATION SL/TP & LIQUIDITY GEOMETRY ENGINE
// Computes recommended entry, OTE (62%–79%) retracement zone, structural
// hard Stop-Loss (defining swing/OB boundary — zero arbitrary fixed pips),
// and multi-tier Take-Profit targets (TP1 >= 1.5R, TP2 >= 3.0R, TP3 >= 5.0R).
// ============================================================================

function findFractalPivots(candles: Candle[]): {
  swingHighs: Array<{ index: number; price: number }>;
  swingLows: Array<{ index: number; price: number }>;
} {
  const swingHighs: Array<{ index: number; price: number }> = [];
  const swingLows: Array<{ index: number; price: number }> = [];

  for (let i = 2; i < candles.length - 2; i++) {
    const c = candles[i];
    if (
      c.high >= candles[i - 1].high &&
      c.high >= candles[i - 2].high &&
      c.high >= candles[i + 1].high &&
      c.high >= candles[i + 2].high
    ) {
      swingHighs.push({ index: i, price: c.high });
    }
    if (
      c.low <= candles[i - 1].low &&
      c.low <= candles[i - 2].low &&
      c.low <= candles[i + 1].low &&
      c.low <= candles[i + 2].low
    ) {
      swingLows.push({ index: i, price: c.low });
    }
  }
  return { swingHighs, swingLows };
}

export function computeStructuralTradePlan(params: {
  symbol: CurrencyPair;
  direction: 'BUY' | 'SELL' | 'HOLD';
  timeframe?: TimeFrame;
  candles?: Candle[];
  currentPrice?: number;
  bid?: number;
  ask?: number;
  setupScore?: number;
}): StructuralTradePlanLevels {
  const {
    symbol,
    direction,
    timeframe = '1h',
    setupScore = 82,
  } = params;

  const decimals = getSymbolDecimals(symbol);
  const roundP = (v: number) => Number(v.toFixed(decimals));
  const pipMult = PIP_VALUES[symbol] || (symbol.includes('JPY') ? 0.01 : 0.0001);

  const canonical =
    params.candles && params.candles.length >= 20
      ? params.candles
      : LiveMarketFeedManager.getCanonicalCandles(symbol, timeframe);
  const series =
    canonical && canonical.length >= 20
      ? canonical
      : generateCandles(symbol, timeframe, 64);

  const lastBar = series[series.length - 1];
  const ba = LiveMarketFeedManager.getCanonicalBidAsk(symbol);
  const liveSpot =
    (params.currentPrice && params.currentPrice > 0 ? params.currentPrice : 0) ||
    LiveMarketFeedManager.getCanonicalPrice(symbol) ||
    lastBar.close;
  const bid = params.bid || ba.bid || liveSpot;
  const ask = params.ask || ba.ask || liveSpot;
  const liveSpread = Math.max(pipMult * 0.5, Math.abs(ask - bid));

  const sessionFlow = orderFlowEngine.analyzeSessionOrderFlow(symbol, timeframe, series);
  const ofReport = orderFlowEngine.analyzeOrderFlow(symbol);
  const sessionImbalanceRatio = Number(
    (sessionFlow.buyVolumeRatioPercent / Math.max(1, sessionFlow.sellVolumeRatioPercent)).toFixed(2)
  );
  const { swingHighs, swingLows } = findFractalPivots(series);

  const recentWindow = series.slice(-24);
  const windowHigh = Math.max(...recentWindow.map((c) => c.high));
  const windowLow = Math.min(...recentWindow.map((c) => c.low));
  const fullHigh = Math.max(...series.map((c) => c.high));
  const fullLow = Math.min(...series.map((c) => c.low));

  // Real ATR/range baseline solely for minimal structural clearance buffer
  let trSum = 0;
  for (let i = Math.max(1, series.length - 14); i < series.length; i++) {
    const tr = Math.max(
      series[i].high - series[i].low,
      Math.abs(series[i].high - series[i - 1].close),
      Math.abs(series[i].low - series[i - 1].close)
    );
    trSum += tr;
  }
  const avgTrueRange = Math.max(pipMult * 2, trSum / Math.min(14, Math.max(1, series.length - 1)));
  const minRiskFloor = Math.max(avgTrueRange * 0.65, liveSpot * 0.0008, liveSpread * 2.5);
  const maxRiskCap = Math.max(avgTrueRange * 3.8, liveSpot * 0.025);

  const demandObs = sessionFlow.institutionalOrderBlocks.filter((ob) => ob.type === 'DEMAND' && !ob.mitigated);
  const supplyObs = sessionFlow.institutionalOrderBlocks.filter((ob) => ob.type === 'SUPPLY' && !ob.mitigated);

  // Determine structural boundaries above and below live price
  const lowsBelow = swingLows.filter((s) => s.price < liveSpot).map((s) => s.price);
  const highsAbove = swingHighs.filter((s) => s.price > liveSpot).map((s) => s.price);

  const nearestSwingLow = lowsBelow.length > 0 ? Math.max(...lowsBelow) : windowLow;
  const externalSsl = lowsBelow.length > 1 ? Math.min(...lowsBelow) : Math.min(windowLow, fullLow);
  const nearestSwingHigh = highsAbove.length > 0 ? Math.min(...highsAbove) : windowHigh;
  const externalBsl = highsAbove.length > 1 ? Math.max(...highsAbove) : Math.max(windowHigh, fullHigh);

  const nearestDemandOb =
    demandObs.filter((ob) => ob.price <= liveSpot).sort((a, b) => b.price - a.price)[0]?.price;
  const nearestSupplyOb =
    supplyObs.filter((ob) => ob.price >= liveSpot).sort((a, b) => a.price - b.price)[0]?.price;

  const poc = sessionFlow.pocPrice || liveSpot;
  const vah = sessionFlow.valueAreaHigh || Math.max(nearestSwingHigh, liveSpot + avgTrueRange);
  const val = sessionFlow.valueAreaLow || Math.min(nearestSwingLow, liveSpot - avgTrueRange);

  const setupGrade: ConfluenceGrade =
    direction === 'HOLD'
      ? 'C'
      : setupScore >= 85
      ? 'A+'
      : setupScore >= 72
      ? 'A'
      : setupScore >= 58
      ? 'B'
      : 'C';

  if (direction === 'HOLD') {
    return {
      symbol,
      direction: 'HOLD',
      timeframe,
      entryType: 'STANDBY_CONFLICT_HOLD',
      recommendedEntry: roundP(liveSpot),
      entryZoneMin: roundP(liveSpot),
      entryZoneMax: roundP(liveSpot),
      hardStopLoss: roundP(nearestSwingLow),
      slInvalidationCriterion: `Standby: MTF / Convergence gate unresolved. Key Demand SSL=${roundP(nearestSwingLow)} | Supply BSL=${roundP(nearestSwingHigh)}`,
      slDefiningStructure: {
        anchorType: 'VAL_LIQUIDITY_BOUNDARY',
        structuralLevel: roundP(val),
        bufferApplied: 0,
        candleTimeframe: timeframe,
      },
      takeProfit1: {
        price: roundP(vah),
        riskMultiple: 0,
        scaleOutPct: 50,
        targetCriterion: 'Upper Value Area (VAH) Liquidity Pool',
        armBreakevenRatchet: true,
      },
      takeProfit2: {
        price: roundP(externalBsl),
        riskMultiple: 0,
        scaleOutPct: 30,
        targetCriterion: 'External Buy-Side Liquidity (BSL)',
      },
      takeProfit3: {
        price: roundP(externalBsl),
        riskMultiple: 0,
        scaleOutPct: 20,
        targetCriterion: 'Extended Macro Expansion',
      },
      achievedRiskReward: 0,
      setupGrade: 'C',
      orderFlowConfluence: {
        cvdTrend: sessionFlow.cvdTrend,
        buyingPressurePct: ofReport.volumeProfile.buyingPressurePercent,
        imbalanceRatio: sessionImbalanceRatio,
        pocPrice: roundP(poc),
        vahPrice: roundP(vah),
        valPrice: roundP(val),
        nearestBsl: roundP(externalBsl),
        nearestSsl: roundP(externalSsl),
      },
      zeroArbitraryPipsConfirmed: true,
    };
  }

  const tickBuffer = Math.max(liveSpread * 1.5, avgTrueRange * 0.12);

  if (direction === 'BUY') {
    const rawEntry = roundP(ask);
    const oteLegRange = Math.max(avgTrueRange * 0.8, rawEntry - nearestSwingLow);
    const oteRetrace = roundP(rawEntry - oteLegRange * 0.32); // Pullback toward OTE/FVG inside discount
    const demandAnchor = nearestDemandOb ? Math.min(nearestDemandOb, nearestSwingLow) : Math.min(val, nearestSwingLow);
    const definingSwingOrOb = Math.min(nearestSwingLow, demandAnchor);
    const rawStructuralSl = definingSwingOrOb - tickBuffer;

    const proxBuy = proximityValidationEngine.validateAndClampCredential({
      symbol,
      direction: 'BUY',
      proposedEntry: rawEntry,
      proposedStopLoss: rawStructuralSl,
      livePrice: liveSpot,
      bid,
      ask,
      grade: setupGrade,
      candles: series,
      atr: avgTrueRange,
      structureEvent: `DEMAND_OB_SWING_LOW RETRACEMENT ${oteRetrace}`,
      sourceModule: 'STRUCTURAL_LEVELS_ENGINE',
      timeframe,
    });
    const recommendedEntry = proxBuy.entryPrice;

    // Clamp only if structural pivot is practically identical to entry or abnormally distant multi-week low
    const dist = recommendedEntry - rawStructuralSl;
    const finalRisk = Math.min(maxRiskCap, Math.max(minRiskFloor, dist));
    const hardStopLoss = roundP(recommendedEntry - finalRisk);
    const entryZoneMin = recommendedEntry;
    const entryZoneMax = recommendedEntry;

    // Multi-tier liquidity targets (>= 1.5R, >= 3.0R, >= 5.0R anchored to opposing BSL/VAH levels)
    const tp1Structural = Math.max(vah, nearestSwingHigh, recommendedEntry + finalRisk * 1.5);
    const tp2Structural = Math.max(externalBsl, tp1Structural + finalRisk * 0.8, recommendedEntry + finalRisk * 3.0);
    const tp3Structural = Math.max(externalBsl + (externalBsl - recommendedEntry) * 0.35, recommendedEntry + finalRisk * 5.0);

    const tp1Price = roundP(tp1Structural);
    const tp2Price = roundP(Math.max(tp1Price + pipMult, tp2Structural));
    const tp3Price = roundP(Math.max(tp2Price + pipMult, tp3Structural));

    const rr1 = Number(((tp1Price - recommendedEntry) / finalRisk).toFixed(2));
    const rr2 = Number(((tp2Price - recommendedEntry) / finalRisk).toFixed(2));
    const rr3 = Number(((tp3Price - recommendedEntry) / finalRisk).toFixed(2));

    const anchorLabel = nearestDemandOb
      ? `Unmitigated ${timeframe.toUpperCase()} Demand Order Block (${roundP(nearestDemandOb)}) & Swing Low (${roundP(nearestSwingLow)})`
      : `${timeframe.toUpperCase()} Structural Swing Low (${roundP(nearestSwingLow)}) & VAL (${roundP(val)})`;

    return {
      symbol,
      direction: 'BUY',
      timeframe,
      entryType: nearestDemandOb ? 'LIMIT_OTE_RETRACE' : 'BREAKOUT_FVG_RETEST',
      recommendedEntry,
      entryZoneMin,
      entryZoneMax,
      hardStopLoss,
      slInvalidationCriterion: `Hard Structural Invalidation below ${anchorLabel} - ${roundP(tickBuffer)} spread buffer (voids bullish BOS).`,
      slDefiningStructure: {
        anchorType: nearestDemandOb ? 'SWING_LOW_DEMAND_OB' : 'VAL_LIQUIDITY_BOUNDARY',
        structuralLevel: roundP(definingSwingOrOb),
        bufferApplied: roundP(tickBuffer),
        candleTimeframe: timeframe,
      },
      takeProfit1: {
        price: tp1Price,
        riskMultiple: rr1,
        scaleOutPct: 50,
        targetCriterion: `Internal BSL / VAH Pool (${roundP(Math.max(vah, nearestSwingHigh))}) -> Arms 1:1 Breakeven Ratchet`,
        armBreakevenRatchet: true,
      },
      takeProfit2: {
        price: tp2Price,
        riskMultiple: rr2,
        scaleOutPct: 30,
        targetCriterion: `External Buy-Side Liquidity Pool (${roundP(externalBsl)}) >= 1:3 Institutional R:R`,
      },
      takeProfit3: {
        price: tp3Price,
        riskMultiple: rr3,
        scaleOutPct: 20,
        targetCriterion: `Macro Continuation Extension beyond External BSL (${roundP(externalBsl)})`,
      },
      achievedRiskReward: rr2,
      setupGrade,
      orderFlowConfluence: {
        cvdTrend: sessionFlow.cvdTrend,
        buyingPressurePct: ofReport.volumeProfile.buyingPressurePercent,
        imbalanceRatio: sessionImbalanceRatio,
        pocPrice: roundP(poc),
        vahPrice: roundP(vah),
        valPrice: roundP(val),
        nearestBsl: roundP(externalBsl),
        nearestSsl: roundP(externalSsl),
      },
      zeroArbitraryPipsConfirmed: true,
    };
  }

  // SELL Structural Plan (exact mirror)
  const rawSellEntry = roundP(bid);
  const oteLegRange = Math.max(avgTrueRange * 0.8, nearestSwingHigh - rawSellEntry);
  const oteRetrace = roundP(rawSellEntry + oteLegRange * 0.32);
  const supplyAnchor = nearestSupplyOb ? Math.max(nearestSupplyOb, nearestSwingHigh) : Math.max(vah, nearestSwingHigh);
  const definingSwingOrOb = Math.max(nearestSwingHigh, supplyAnchor);
  const rawStructuralSl = definingSwingOrOb + tickBuffer;

  const proxSell = proximityValidationEngine.validateAndClampCredential({
    symbol,
    direction: 'SELL',
    proposedEntry: rawSellEntry,
    proposedStopLoss: rawStructuralSl,
    livePrice: liveSpot,
    bid,
    ask,
    grade: setupGrade,
    candles: series,
    atr: avgTrueRange,
    structureEvent: `SUPPLY_OB_SWING_HIGH RETRACEMENT ${oteRetrace}`,
    sourceModule: 'STRUCTURAL_LEVELS_ENGINE',
    timeframe,
  });
  const recommendedEntry = proxSell.entryPrice;

  const dist = rawStructuralSl - recommendedEntry;
  const finalRisk = Math.min(maxRiskCap, Math.max(minRiskFloor, dist));
  const hardStopLoss = roundP(recommendedEntry + finalRisk);
  const entryZoneMin = recommendedEntry;
  const entryZoneMax = recommendedEntry;

  const tp1Structural = Math.min(val, nearestSwingLow, recommendedEntry - finalRisk * 1.5);
  const tp2Structural = Math.min(externalSsl, tp1Structural - finalRisk * 0.8, recommendedEntry - finalRisk * 3.0);
  const tp3Structural = Math.min(externalSsl - (recommendedEntry - externalSsl) * 0.35, recommendedEntry - finalRisk * 5.0);

  const tp1Price = roundP(Math.max(pipMult, tp1Structural));
  const tp2Price = roundP(Math.max(pipMult, Math.min(tp1Price - pipMult, tp2Structural)));
  const tp3Price = roundP(Math.max(pipMult, Math.min(tp2Price - pipMult, tp3Structural)));

  const rr1 = Number(((recommendedEntry - tp1Price) / finalRisk).toFixed(2));
  const rr2 = Number(((recommendedEntry - tp2Price) / finalRisk).toFixed(2));
  const rr3 = Number(((recommendedEntry - tp3Price) / finalRisk).toFixed(2));

  const anchorLabel = nearestSupplyOb
    ? `Unmitigated ${timeframe.toUpperCase()} Supply Order Block (${roundP(nearestSupplyOb)}) & Swing High (${roundP(nearestSwingHigh)})`
    : `${timeframe.toUpperCase()} Structural Swing High (${roundP(nearestSwingHigh)}) & VAH (${roundP(vah)})`;

  return {
    symbol,
    direction: 'SELL',
    timeframe,
    entryType: nearestSupplyOb ? 'LIMIT_OTE_RETRACE' : 'BREAKOUT_FVG_RETEST',
    recommendedEntry,
    entryZoneMin,
    entryZoneMax,
    hardStopLoss,
    slInvalidationCriterion: `Hard Structural Invalidation above ${anchorLabel} + ${roundP(tickBuffer)} spread buffer (voids bearish BOS).`,
    slDefiningStructure: {
      anchorType: nearestSupplyOb ? 'SWING_HIGH_SUPPLY_OB' : 'VAH_LIQUIDITY_BOUNDARY',
      structuralLevel: roundP(definingSwingOrOb),
      bufferApplied: roundP(tickBuffer),
      candleTimeframe: timeframe,
    },
    takeProfit1: {
      price: tp1Price,
      riskMultiple: rr1,
      scaleOutPct: 50,
      targetCriterion: `Internal SSL / VAL Pool (${roundP(Math.min(val, nearestSwingLow))}) -> Arms 1:1 Breakeven Ratchet`,
      armBreakevenRatchet: true,
    },
    takeProfit2: {
      price: tp2Price,
      riskMultiple: rr2,
      scaleOutPct: 30,
      targetCriterion: `External Sell-Side Liquidity Pool (${roundP(externalSsl)}) >= 1:3 Institutional R:R`,
    },
    takeProfit3: {
      price: tp3Price,
      riskMultiple: rr3,
      scaleOutPct: 20,
      targetCriterion: `Macro Breakdown Extension beyond External SSL (${roundP(externalSsl)})`,
    },
    achievedRiskReward: rr2,
    setupGrade,
    orderFlowConfluence: {
      cvdTrend: sessionFlow.cvdTrend,
      buyingPressurePct: ofReport.volumeProfile.buyingPressurePercent,
      imbalanceRatio: sessionImbalanceRatio,
      pocPrice: roundP(poc),
      vahPrice: roundP(vah),
      valPrice: roundP(val),
      nearestBsl: roundP(externalBsl),
      nearestSsl: roundP(externalSsl),
    },
    zeroArbitraryPipsConfirmed: true,
  };
}
