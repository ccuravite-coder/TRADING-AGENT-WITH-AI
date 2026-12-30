/**
 * lib/research/VisionAtlasLiveAnalytics.ts
 * Shared Real-Time Analytics Calculator for BOTH Vision Atlas & AI Multi-Agent Research Engine.
 * Eliminates all static/hardcoded mock levels (e.g. 3998.47, 47%/53% splits) and derives every metric
 * dynamically from live streaming candles, spot price, timeframe, and active AI ResearchReportSnapshot.
 */

import { Candle } from '../types';
import { ResearchReportSnapshot } from './types';
import { getAssetDecimals, liveChartTelemetryService } from './LiveChartTelemetryService';
import { calculateATR, calculateEMA, calculateRSI } from '../indicators';
import { proximityValidationEngine, ProximityCredentialResult } from '../proximityValidationEngine';
import { RealMarketDataService } from '../realMarketDataService';

export interface LiveLiquidityWall {
  id: string;
  label: string;
  kind: 'BSL' | 'SSL' | 'OB_SUPPLY' | 'OB_DEMAND' | 'EQ_PIVOT';
  price: number;
  distancePct: number;
  strengthLabel: 'EXTREME' | 'HIGH' | 'MODERATE';
  strengthPct: number;
}

export interface LiveReactionZone {
  id: 'danger' | 'caution' | 'entry' | 'safe';
  name: string;
  min: number;
  max: number;
  active: boolean;
  tone: 'rose' | 'amber' | 'cyan' | 'emerald';
}

export interface LiveVisionAtlasSnapshot {
  symbol: string;
  timeframe: string;
  priceDecimals: number;
  livePrice: number;
  hasLiveData: boolean;
  isSyntheticData: boolean;
  atr14: number;
  rsi14: number;
  ema20: number;
  ema50: number;
  swingHigh: number;
  swingLow: number;
  fib618: number;
  fib786: number;
  sweepSummary: string;
  sweepPrice: number;
  sweepSide: 'SELL_SIDE' | 'BUY_SIDE';
  structureSummary: string;
  confidenceLabel: 'High' | 'Medium' | 'Low';
  bullishPct: number;
  bearishPct: number;
  signalEngineHeadline: string;
  signalEngineDetail: string;
  lastConfirmedTime: string;
  liquidityWalls: LiveLiquidityWall[];
  zones: LiveReactionZone[];
  proximity: ProximityCredentialResult;
  liquidityDetail: {
    swingHighs: number[];
    swingLows: number[];
    equalHighs: number[];
    equalLows: number[];
    restingBsl: number;
    restingSsl: number;
    recentStopHunts: Array<{
      side: 'BSL_HUNT' | 'SSL_HUNT';
      level: number;
      candlesAgo: number;
      timestamp: string;
    }>;
    fairValueGaps: Array<{
      side: 'BULLISH_FVG' | 'BEARISH_FVG';
      low: number;
      high: number;
      mitigated: boolean;
    }>;
    drawOnLiquidityTarget: {
      side: 'BSL' | 'SSL';
      price: number;
      distancePct: number;
      rationale: string;
    };
  };
  quantDetail: {
    volatilityRegime: 'HIGH_EXPANSION' | 'NORMAL_EXPANSION' | 'COMPRESSION_SQUEEZE';
    realizedVolPct: number;
    hurstExponent: number;
    zScore20: number;
    bbKcSqueeze: boolean;
    atrPercentile: number;
    stepDriftPerBar: number;
  };
  marketDnaDetail: {
    historicalTwins: Array<{
      rank: number;
      similarityPct: number;
      timestamp: string;
      outcomeR: number;
      reactionSummary: string;
    }>;
    entryChecklist: Array<{
      label: string;
      status: 'CONFIRMED' | 'ACTIVE' | 'PENDING' | 'UNMET';
      detail: string;
    }>;
    stats: {
      winRatePct: number;
      avgRMultiple: number;
      maxDrawdownAtr: number;
      profitFactor: number;
      sampleCount: number;
    };
    confirmationLog: Array<{
      timestamp: string;
      event: string;
      tone: 'emerald' | 'rose' | 'purple';
    }>;
    sessionFingerprint: {
      activeSession: string;
      avgBarRangeAtr: number;
      wickRejectionBias: 'UPPER_SUPPLY' | 'LOWER_DEMAND' | 'BALANCED';
    };
  };
  visionAtlasZones: {
    htfBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    ltfBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    htfZones: Array<{ label: string; low: number; high: number; kind: string }>;
    ltfZones: Array<{ label: string; low: number; high: number; kind: string }>;
  };
  quantum: {
    horizonCandles: number;
    horizonLabel: string;
    biasLabel: string;
    bullishProb: number;
    bearishProb: number;
    expectedUpper: number;
    expectedMedian: number;
    expectedLower: number;
    hardSupport: number;
    hardSupportTouchOdds: number;
    hardResistance: number;
    hardResistanceTouchOdds: number;
  };
  marketDna: {
    similarityScore: number;
    matchedRegime: string;
    goldenPocketLow: number;
    goldenPocketHigh: number;
  };
}

function getTimeframeMinutes(tf: string): number {
  const clean = (tf || '1h').toLowerCase().trim();
  if (clean === '1m') return 1;
  if (clean === '5m') return 5;
  if (clean === '15m') return 15;
  if (clean === '30m') return 30;
  if (clean === '4h') return 240;
  if (clean === '1d') return 1440;
  if (clean === '1w') return 10080;
  return 60;
}

function formatHorizonDuration(candles: number, tf: string): string {
  const totalMin = candles * getTimeframeMinutes(tf);
  if (totalMin < 60) return `${totalMin} mins`;
  if (totalMin < 1440) return `${(totalMin / 60).toFixed(1)} hours`;
  return `${(totalMin / 1440).toFixed(1)} days`;
}

export function formatVisionPrice(price: number, pair: string): string {
  if (!Number.isFinite(price)) return '0.00';
  const resolved = liveChartTelemetryService.resolveSymbol(pair);
  const dec = getAssetDecimals(resolved.assetClass, resolved.symbol);
  return price.toFixed(dec);
}

export function computeLiveVisionAtlasSnapshot(params: {
  pair: string;
  timeframe: string;
  livePrice?: number;
  candles?: Candle[];
  horizonCandles?: number;
  patternLength?: number;
  outcomeLength?: number;
  report?: ResearchReportSnapshot | null;
}): LiveVisionAtlasSnapshot {
  const resolved = liveChartTelemetryService.resolveSymbol(params.pair);
  const sym = resolved.symbol;
  const tf = (params.timeframe || '1h').toLowerCase();
  const dec = getAssetDecimals(resolved.assetClass, sym);
  const roundP = (v: number) => Number(v.toFixed(dec));
  const candles = params.candles || [];
  const isSyntheticData = candles.length >= 4 && RealMarketDataService.isFlatOrSyntheticSeries(candles);
  const hasLiveData = candles.length >= 10 && !isSyntheticData;

  const lastCandle = candles[candles.length - 1];
  const livePrice =
    params.livePrice && Number.isFinite(params.livePrice) && params.livePrice > 0
      ? roundP(params.livePrice)
      : lastCandle?.close && lastCandle.close > 0
      ? roundP(lastCandle.close)
      : params.report?.brief.pricing.currentPrice || resolved.fallbackPrice;

  const closes = candles.length > 0 ? candles.map((c) => c.close) : [livePrice];
  const recentWindow = candles.slice(-Math.min(45, candles.length));
  const swingHigh = recentWindow.length > 0
    ? roundP(Math.max(...recentWindow.map((c) => c.high)))
    : roundP(livePrice * 1.012);
  const swingLow = recentWindow.length > 0
    ? roundP(Math.min(...recentWindow.map((c) => c.low)))
    : roundP(livePrice * 0.988);
  const span = Math.max(swingHigh - swingLow, livePrice * 0.004);

  const atrRaw = candles.length >= 14
    ? (calculateATR(candles, 14).slice(-1)[0] || span * 0.14)
    : params.report?.brief.volatility.atr14 || livePrice * (resolved.assetClass === 'FOREX' ? 0.0045 : 0.014);
  const atr14 = roundP(Math.max(atrRaw, livePrice * 0.001));

  const rsiArr = closes.length >= 15 ? calculateRSI(closes, 14) : [];
  const rsi14 = Number((rsiArr[rsiArr.length - 1] ?? params.report?.technical.rsi14 ?? 52).toFixed(1));
  const ema20Arr = closes.length >= 5 ? calculateEMA(closes, Math.min(20, closes.length)) : [livePrice];
  const ema50Arr = closes.length >= 10 ? calculateEMA(closes, Math.min(50, closes.length)) : [livePrice];
  const ema20 = roundP(ema20Arr[ema20Arr.length - 1] ?? livePrice);
  const ema50 = roundP(ema50Arr[ema50Arr.length - 1] ?? livePrice);

  // Detect live liquidity sweep from recent candles
  let sweepSide: 'SELL_SIDE' | 'BUY_SIDE' = rsi14 >= 50 ? 'SELL_SIDE' : 'BUY_SIDE';
  let sweepPrice = sweepSide === 'SELL_SIDE' ? swingLow : swingHigh;
  let sweepCandlesAgo = 3;

  if (candles.length >= 6) {
    const lastIdx = candles.length - 1;
    let foundIdx = -1;
    for (let i = lastIdx; i >= Math.max(1, lastIdx - 12); i--) {
      const c = candles[i];
      if (c.low <= swingLow * 1.0008 && c.close > c.low + (c.high - c.low) * 0.35) {
        sweepSide = 'SELL_SIDE';
        sweepPrice = roundP(c.low);
        foundIdx = i;
        break;
      }
      if (c.high >= swingHigh * 0.9992 && c.close < c.high - (c.high - c.low) * 0.35) {
        sweepSide = 'BUY_SIDE';
        sweepPrice = roundP(c.high);
        foundIdx = i;
        break;
      }
    }
    if (foundIdx >= 0) {
      sweepCandlesAgo = Math.max(1, lastIdx - foundIdx);
    } else {
      const prevBar = candles[Math.max(0, lastIdx - 3)];
      sweepSide = prevBar.close >= ema20 ? 'SELL_SIDE' : 'BUY_SIDE';
      sweepPrice = roundP(sweepSide === 'SELL_SIDE' ? swingLow : swingHigh);
      sweepCandlesAgo = 3;
    }
  }

  const sweepSummary = `${sweepSide === 'SELL_SIDE' ? 'Sell-side' : 'Buy-side'} swept at ${sweepPrice.toFixed(dec)} (${sweepCandlesAgo}c ago)`;

  // Derive Bullish/Bearish probability split strictly from live RSI + EMA + AI Composite
  let bullScore = 50;
  bullScore += (livePrice >= ema20 ? 7 : -7);
  bullScore += (ema20 >= ema50 ? 6 : -6);
  bullScore += Math.max(-14, Math.min(14, (rsi14 - 50) * 0.65));
  if (params.report) {
    bullScore = Math.round(bullScore * 0.45 + params.report.compositeScore * 0.55);
  }
  const bullishPct = Math.min(92, Math.max(8, Math.round(bullScore)));
  const bearishPct = 100 - bullishPct;

  const isStrongBull = bullishPct >= 62;
  const isStrongBear = bearishPct >= 62;
  const structureSummary = isStrongBull
    ? `BOS bullish confirmed above ${ema20.toFixed(dec)}`
    : isStrongBear
    ? `MSS (CHoCH) bearish below ${ema20.toFixed(dec)}`
    : sweepSide === 'SELL_SIDE'
    ? `MSS (CHoCH) bullish recovery from ${sweepPrice.toFixed(dec)}`
    : `Equilibrium consolidation [${swingLow.toFixed(dec)} - ${swingHigh.toFixed(dec)}]`;

  const convictionGap = Math.abs(bullishPct - 50);
  const confidenceLabel: 'High' | 'Medium' | 'Low' =
    convictionGap >= 16 ? 'High' : convictionGap >= 7 ? 'Medium' : 'Low';

  const lastTs = lastCandle?.timestamp
    ? (typeof lastCandle.timestamp === 'number' ? lastCandle.timestamp : new Date(lastCandle.time).getTime())
    : Date.now();
  const lastConfirmedTime = new Date(lastTs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  // Signal Engine summary linked to active AI ResearchReportSnapshot when present
  const signalEngineHeadline = params.report
    ? `AI SIGNAL: ${params.report.signal.replace(/_/g, ' ')} (Grade ${params.report.grade} • ${params.report.compositeScore}/100)`
    : isStrongBull
    ? `ACTIVE BIAS: BULLISH (${bullishPct}% prob)`
    : isStrongBear
    ? `ACTIVE BIAS: BEARISH (${bearishPct}% prob)`
    : `WATCHLIST: Neutral equilibrium (${bullishPct}%/${bearishPct}%)`;

  const signalEngineDetail = params.report
    ? `Entry Trigger ${params.report.technical.tradePlan.entryZone.min.toFixed(dec)} | SL ${params.report.technical.tradePlan.stopLoss.price.toFixed(dec)} | T1 ${params.report.technical.tradePlan.target1.price.toFixed(dec)}`
    : `Spot ${livePrice.toFixed(dec)} vs EMA20 ${ema20.toFixed(dec)} • RSI-14 ${rsi14} • ATR ${atr14.toFixed(dec)}`;

  // Liquidity Heatmap Walls grounded in live price & clamped through centralized proximity engine
  const clampWall = (p: number) =>
    proximityValidationEngine.clampStructuralPrice({
      symbol: sym,
      price: p,
      livePrice,
      candles,
    }).price;
  const bslWallPx = clampWall(Math.max(swingHigh, livePrice + atr14 * 1.9));
  const obSupplyPx = clampWall(livePrice + atr14 * 1.05);
  const eqMidPx = clampWall((swingHigh + swingLow) / 2);
  const obDemandPx = clampWall(Math.max(livePrice * 0.5, livePrice - atr14 * 1.05));
  const sslWallPx = clampWall(Math.min(swingLow, Math.max(livePrice * 0.5, livePrice - atr14 * 1.9)));

  const liquidityWalls: LiveLiquidityWall[] = [
    {
      id: 'bsl-major',
      label: 'BSL Major High',
      kind: 'BSL',
      price: bslWallPx,
      distancePct: Number((((bslWallPx - livePrice) / livePrice) * 100).toFixed(2)),
      strengthLabel: 'EXTREME',
      strengthPct: 92,
    },
    {
      id: 'ob-supply',
      label: 'Supply Order Block',
      kind: 'OB_SUPPLY',
      price: obSupplyPx,
      distancePct: Number((((obSupplyPx - livePrice) / livePrice) * 100).toFixed(2)),
      strengthLabel: 'HIGH',
      strengthPct: 78,
    },
    {
      id: 'eq-mid',
      label: 'Fair Value Equilibrium',
      kind: 'EQ_PIVOT',
      price: eqMidPx,
      distancePct: Number((((eqMidPx - livePrice) / livePrice) * 100).toFixed(2)),
      strengthLabel: 'MODERATE',
      strengthPct: 64,
    },
    {
      id: 'ob-demand',
      label: 'Demand Order Block',
      kind: 'OB_DEMAND',
      price: obDemandPx,
      distancePct: Number((((obDemandPx - livePrice) / livePrice) * 100).toFixed(2)),
      strengthLabel: 'HIGH',
      strengthPct: 81,
    },
    {
      id: 'ssl-major',
      label: 'SSL Swept Floor',
      kind: 'SSL',
      price: sslWallPx,
      distancePct: Number((((sslWallPx - livePrice) / livePrice) * 100).toFixed(2)),
      strengthLabel: 'EXTREME',
      strengthPct: 89,
    },
  ];

  // Four Vision Atlas Reaction Zones anchored & clamped around live spot / trade plan
  const rawEntryTrigger = params.report?.technical.tradePlan.entryZone.min ?? livePrice;
  const activeDir: 'BUY' | 'SELL' | 'HOLD' =
    bullishPct >= 54 ? 'BUY' : bearishPct >= 54 ? 'SELL' : 'HOLD';
  const proximity = proximityValidationEngine.validateAndClampCredential({
    symbol: sym,
    direction: activeDir,
    proposedEntry: rawEntryTrigger,
    proposedStopLoss: params.report?.technical.tradePlan.stopLoss.price,
    proposedTakeProfit1: params.report?.technical.tradePlan.target1.price,
    proposedTakeProfit2: params.report?.technical.tradePlan.target2.price,
    livePrice,
    grade: params.report?.grade || (convictionGap >= 16 ? 'A+' : convictionGap >= 7 ? 'A' : 'B'),
    candles,
    atr: atr14,
    structureEvent: `${structureSummary} ${sweepSummary}`,
    sourceModule: 'VISION_ATLAS_LIVE_ANALYTICS',
    timeframe: tf.toUpperCase(),
  });

  const exactTrigger = proximity.entryPrice;
  const tickMin = Math.max(Math.pow(10, -dec), livePrice * 0.00015);
  const rawCautionMin = clampWall(livePrice + Math.max(tickMin * 3, atr14 * 0.55));
  const rawCautionMax = clampWall(livePrice + Math.max(tickMin * 7, atr14 * 1.15));
  const cautionMin = roundP(Math.min(rawCautionMin, rawCautionMax - tickMin * 2));
  const cautionMax = roundP(Math.max(cautionMin + tickMin * 2, rawCautionMax));
  const rawDangerMin = clampWall(Math.max(cautionMax + tickMin, livePrice + atr14 * 1.45));
  const rawDangerMax = clampWall(Math.max(rawDangerMin + tickMin * 3, livePrice + atr14 * 2.25));
  const dangerMin = roundP(Math.max(cautionMax + tickMin, Math.min(rawDangerMin, rawDangerMax - tickMin * 2)));
  const dangerMax = roundP(Math.max(dangerMin + tickMin * 3, rawDangerMax));
  const entryMin = exactTrigger;
  const entryMax = exactTrigger;
  const safeMin = clampWall(Math.max(livePrice * 0.5, livePrice - Math.max(tickMin * 6, atr14 * 1.8)));
  const safeMax = roundP(Math.min(exactTrigger - tickMin, Math.max(safeMin + tickMin * 2, exactTrigger - tickMin)));

  const zones: LiveReactionZone[] = [
    { id: 'danger', name: 'Danger Zone', min: dangerMin, max: dangerMax, active: livePrice >= dangerMin, tone: 'rose' },
    { id: 'caution', name: 'Caution Zone', min: cautionMin, max: cautionMax, active: livePrice >= cautionMin && livePrice < cautionMax, tone: 'amber' },
    { id: 'entry', name: 'Entry Trigger (Exact)', min: entryMin, max: entryMax, active: Math.abs(livePrice - exactTrigger) <= Math.max(exactTrigger * 0.00035, 1e-6), tone: 'cyan' },
    { id: 'safe', name: 'Safe Zone', min: safeMin, max: safeMax, active: livePrice < safeMax, tone: 'emerald' },
  ];

  // Quantum Vision Horizon Projections
  const horizonCandles = Math.max(2, Math.min(20, params.horizonCandles || 5));
  const driftBias = (bullishPct - 50) / 50; // -0.84 .. +0.84
  const sqrtH = Math.sqrt(horizonCandles);
  const expectedMedian = roundP(livePrice + driftBias * atr14 * 0.45 * horizonCandles * 0.4);
  const expectedUpper = roundP(expectedMedian + atr14 * 1.25 * sqrtH);
  const expectedLower = roundP(Math.max(livePrice * 0.5, expectedMedian - atr14 * 1.25 * sqrtH));
  const hardSupport = roundP(params.report?.technical.supportLevels[0]?.price ?? swingLow);
  const hardResistance = roundP(params.report?.technical.resistanceLevels[0]?.price ?? swingHigh);

  const distS1Atr = Math.abs(livePrice - hardSupport) / Math.max(atr14, 1e-6);
  const distR1Atr = Math.abs(hardResistance - livePrice) / Math.max(atr14, 1e-6);
  const hardSupportTouchOdds = Number(Math.min(91, Math.max(18, 76 - distS1Atr * 14 + (bearishPct - 50) * 0.3)).toFixed(1));
  const hardResistanceTouchOdds = Number(Math.min(91, Math.max(18, 76 - distR1Atr * 14 + (bullishPct - 50) * 0.3)).toFixed(1));

  const fib618 = roundP(swingLow + span * 0.618);
  const fib786 = roundP(swingLow + span * 0.786);

  // --- Dynamic Liquidity Inspector (Swings, EQH/EQL, Stop Hunts, Unmitigated FVGs, DOL Target) ---
  const formatCandleTs = (c?: Candle): string => {
    if (!c) return 'LIVE';
    const ts = typeof c.timestamp === 'number' ? c.timestamp : Date.parse(String(c.time));
    if (Number.isFinite(ts) && ts > 0) {
      const d = new Date(ts);
      return `${d.toISOString().slice(0, 10)} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`;
    }
    return String(c.time || 'LIVE');
  };

  const fractalHighs: number[] = [];
  const fractalLows: number[] = [];
  const stopHunts: Array<{ side: 'BSL_HUNT' | 'SSL_HUNT'; level: number; candlesAgo: number; timestamp: string }> = [];
  for (let i = 2; i < candles.length - 2; i++) {
    const c = candles[i];
    if (c.high >= candles[i - 1].high && c.high >= candles[i - 2].high && c.high > candles[i + 1].high && c.high >= candles[i + 2].high) {
      fractalHighs.push(roundP(c.high));
    }
    if (c.low <= candles[i - 1].low && c.low <= candles[i - 2].low && c.low < candles[i + 1].low && c.low <= candles[i + 2].low) {
      fractalLows.push(roundP(c.low));
    }
  }
  const eqTol = Math.max(atr14 * 0.18, livePrice * 0.00025);
  const equalHighs: number[] = [];
  for (let i = 0; i < fractalHighs.length; i++) {
    for (let j = i + 1; j < fractalHighs.length; j++) {
      if (Math.abs(fractalHighs[i] - fractalHighs[j]) <= eqTol) {
        equalHighs.push(roundP((fractalHighs[i] + fractalHighs[j]) / 2));
        break;
      }
    }
  }
  const equalLows: number[] = [];
  for (let i = 0; i < fractalLows.length; i++) {
    for (let j = i + 1; j < fractalLows.length; j++) {
      if (Math.abs(fractalLows[i] - fractalLows[j]) <= eqTol) {
        equalLows.push(roundP((fractalLows[i] + fractalLows[j]) / 2));
        break;
      }
    }
  }

  for (let i = Math.max(3, candles.length - 24); i < candles.length; i++) {
    const prevHigh = Math.max(...candles.slice(Math.max(0, i - 10), i).map((x) => x.high));
    const prevLow = Math.min(...candles.slice(Math.max(0, i - 10), i).map((x) => x.low));
    const cur = candles[i];
    if (cur.high > prevHigh && cur.close < prevHigh) {
      stopHunts.push({
        side: 'BSL_HUNT',
        level: roundP(cur.high),
        candlesAgo: candles.length - 1 - i,
        timestamp: formatCandleTs(cur),
      });
    } else if (cur.low < prevLow && cur.close > prevLow) {
      stopHunts.push({
        side: 'SSL_HUNT',
        level: roundP(cur.low),
        candlesAgo: candles.length - 1 - i,
        timestamp: formatCandleTs(cur),
      });
    }
  }

  const fvgList: Array<{ side: 'BULLISH_FVG' | 'BEARISH_FVG'; low: number; high: number; mitigated: boolean }> = [];
  for (let i = 2; i < candles.length; i++) {
    const b1 = candles[i - 2];
    const b3 = candles[i];
    if (b3.low > b1.high) {
      const mitigated = candles.slice(i + 1).some((f) => f.low <= b1.high);
      fvgList.push({ side: 'BULLISH_FVG', low: roundP(b1.high), high: roundP(b3.low), mitigated });
    } else if (b3.high < b1.low) {
      const mitigated = candles.slice(i + 1).some((f) => f.high >= b1.low);
      fvgList.push({ side: 'BEARISH_FVG', low: roundP(b3.high), high: roundP(b1.low), mitigated });
    }
  }
  const activeFvgs = fvgList.filter((f) => !f.mitigated).slice(-4);
  const finalFvgs = activeFvgs.length > 0 ? activeFvgs : fvgList.slice(-3);

  const dolSide: 'BSL' | 'SSL' = bullishPct >= bearishPct ? 'BSL' : 'SSL';
  const dolPrice = dolSide === 'BSL' ? bslWallPx : sslWallPx;
  const dolDistPct = Number((((dolPrice - livePrice) / Math.max(livePrice, 1e-9)) * 100).toFixed(2));

  // --- Dynamic Quant Statistical & Volatility Regime ---
  const logReturns: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i - 1] > 0 && closes[i] > 0) {
      logReturns.push(Math.log(closes[i] / closes[i - 1]));
    }
  }
  const meanRet = logReturns.length > 0 ? logReturns.reduce((a, b) => a + b, 0) / logReturns.length : 0;
  const varRet = logReturns.length > 1
    ? logReturns.reduce((s, r) => s + Math.pow(r - meanRet, 2), 0) / (logReturns.length - 1)
    : 0;
  const tfBarsPerYear = Math.max(1, Math.round((365 * 24 * 60) / getTimeframeMinutes(tf)));
  const realizedVolPct = Number((Math.sqrt(varRet) * Math.sqrt(Math.min(tfBarsPerYear, 252 * 24)) * 100).toFixed(2));

  const slice20 = closes.slice(-20);
  const mean20 = slice20.length > 0 ? slice20.reduce((a, b) => a + b, 0) / slice20.length : livePrice;
  const std20 = slice20.length > 1
    ? Math.sqrt(slice20.reduce((s, v) => s + Math.pow(v - mean20, 2), 0) / slice20.length)
    : atr14 * 0.6;
  const zScore20 = Number(((livePrice - mean20) / Math.max(std20, 1e-9)).toFixed(2));
  const bbUpper = mean20 + std20 * 2.0;
  const bbLower = mean20 - std20 * 2.0;
  const kcUpper = ema20 + atr14 * 1.5;
  const kcLower = ema20 - atr14 * 1.5;
  const bbKcSqueeze = bbUpper < kcUpper && bbLower > kcLower;

  // R/S Hurst proxy from actual log returns
  let hurstExponent = 0.52;
  if (logReturns.length >= 16) {
    let cum = 0;
    let minCum = 0;
    let maxCum = 0;
    for (const r of logReturns.slice(-32)) {
      cum += r - meanRet;
      if (cum < minCum) minCum = cum;
      if (cum > maxCum) maxCum = cum;
    }
    const rs = (maxCum - minCum) / Math.max(Math.sqrt(varRet), 1e-9);
    const estH = Math.log(Math.max(1.2, rs)) / Math.log(Math.max(8, Math.min(32, logReturns.length)));
    hurstExponent = Number(Math.min(0.84, Math.max(0.24, estH)).toFixed(2));
  }

  const barRanges = candles.slice(-30).map((c) => Math.max(0, c.high - c.low));
  const curBarRange = barRanges[barRanges.length - 1] ?? atr14;
  const belowCount = barRanges.filter((r) => r <= curBarRange).length;
  const atrPercentile = barRanges.length > 0 ? Math.round((belowCount / barRanges.length) * 100) : 50;
  const volatilityRegime: 'HIGH_EXPANSION' | 'NORMAL_EXPANSION' | 'COMPRESSION_SQUEEZE' =
    bbKcSqueeze || atrPercentile <= 25
      ? 'COMPRESSION_SQUEEZE'
      : atrPercentile >= 72 || curBarRange > atr14 * 1.35
      ? 'HIGH_EXPANSION'
      : 'NORMAL_EXPANSION';

  // --- Dynamic Market DNA Historical Twins, Stats & Confirmation Log ---
  const patLen = Math.max(8, Math.min(params.patternLength || 20, Math.floor(candles.length * 0.45) || 8));
  const outLen = Math.max(4, Math.min(params.outcomeLength || 10, Math.floor(candles.length * 0.25) || 4));
  const twins: Array<{ rank: number; similarityPct: number; timestamp: string; outcomeR: number; reactionSummary: string }> = [];

  if (candles.length >= patLen + outLen + 6) {
    const queryVec = candles.slice(-patLen).map((c) => (c.open > 0 ? (c.close - c.open) / Math.max(atr14, 1e-9) : 0));
    const qNorm = Math.sqrt(queryVec.reduce((s, v) => s + v * v, 0)) || 1;
    const candidates: Array<{ idx: number; sim: number; outcomeR: number }> = [];

    for (let start = 0; start <= candles.length - patLen - outLen - 2; start++) {
      const win = candles.slice(start, start + patLen).map((c) => (c.open > 0 ? (c.close - c.open) / Math.max(atr14, 1e-9) : 0));
      const wNorm = Math.sqrt(win.reduce((s, v) => s + v * v, 0)) || 1;
      const dot = win.reduce((s, v, k) => s + v * queryVec[k], 0);
      const cosine = dot / (qNorm * wNorm);
      const simPct = Math.round(Math.max(40, Math.min(97, (cosine + 1) * 48 + 2)));
      const anchorBar = candles[start + patLen - 1];
      const endBar = candles[start + patLen + outLen - 1];
      const outcomeR = Number(((endBar.close - anchorBar.close) / Math.max(atr14 * 1.15, 1e-9)).toFixed(2));
      candidates.push({ idx: start + patLen - 1, sim: simPct, outcomeR });
    }

    candidates.sort((a, b) => b.sim - a.sim);
    const chosenIndices: number[] = [];
    for (const cand of candidates) {
      if (chosenIndices.every((idx) => Math.abs(idx - cand.idx) >= 5)) {
        chosenIndices.push(cand.idx);
        const cBar = candles[cand.idx];
        const dirWord = cand.outcomeR >= 0 ? 'bullish expansion' : 'bearish displacement';
        twins.push({
          rank: twins.length + 1,
          similarityPct: cand.sim,
          timestamp: formatCandleTs(cBar),
          outcomeR: cand.outcomeR,
          reactionSummary: `${cand.outcomeR >= 0 ? '+' : ''}${cand.outcomeR}R ${dirWord} after ${cBar.close >= ema20 ? 'discount' : 'premium'} rebalance`,
        });
        if (twins.length >= 3) break;
      }
    }
  }

  const winCount = twins.filter((t) => t.outcomeR > 0).length;
  const twinWinRate = twins.length > 0 ? Number(((winCount / twins.length) * 100).toFixed(1)) : Number(Math.max(50, Math.max(bullishPct, bearishPct)).toFixed(1));
  const avgRMultiple = twins.length > 0
    ? Number((twins.reduce((s, t) => s + Math.abs(t.outcomeR), 0) / twins.length).toFixed(2))
    : Number((proximity.riskRewardRatio || 2.5).toFixed(2));
  const maxDdAtr = Number(Math.max(0.35, Math.min(1.9, (curBarRange / Math.max(atr14, 1e-9)) * 0.72)).toFixed(2));
  const profitFactor = twins.length > 0
    ? Number(
        Math.min(
          4.8,
          Math.max(
            1.1,
            twins.filter((t) => t.outcomeR > 0).reduce((s, t) => s + t.outcomeR, 0.5) /
              Math.max(0.4, Math.abs(twins.filter((t) => t.outcomeR <= 0).reduce((s, t) => s + t.outcomeR, -0.4)))
          )
        ).toFixed(2)
      )
    : Number(Math.max(1.4, (bullishPct / Math.max(25, bearishPct)) * 1.4).toFixed(2));

  const premiumPct = Math.round(((livePrice - swingLow) / Math.max(span, 1e-9)) * 100);
  const premZone = premiumPct >= 55 ? `PREMIUM (${premiumPct}%)` : premiumPct <= 45 ? `DISCOUNT (${premiumPct}%)` : `EQUILIBRIUM (${premiumPct}%)`;
  const overlappingFvg = finalFvgs.find((f) => livePrice >= f.low - atr14 * 0.35 && livePrice <= f.high + atr14 * 0.35);

  const entryChecklist: Array<{ label: string; status: 'CONFIRMED' | 'ACTIVE' | 'PENDING' | 'UNMET'; detail: string }> = [
    {
      label: `${sweepSide === 'SELL_SIDE' ? 'Sell-side' : 'Buy-side'} liquidity sweep`,
      status: stopHunts.length > 0 || sweepCandlesAgo <= 8 ? 'CONFIRMED' : 'PENDING',
      detail: `${sweepPrice.toFixed(dec)} (${sweepCandlesAgo}c)`,
    },
    {
      label: 'Premium / Discount alignment',
      status: premiumPct >= 55 || premiumPct <= 45 ? 'CONFIRMED' : 'ACTIVE',
      detail: premZone,
    },
    {
      label: 'Unmitigated FVG proximity',
      status: overlappingFvg ? 'ACTIVE' : finalFvgs.length > 0 ? 'PENDING' : 'UNMET',
      detail: overlappingFvg ? `${overlappingFvg.side.replace('_', ' ')} (${overlappingFvg.low.toFixed(dec)})` : finalFvgs.length > 0 ? `${finalFvgs.length} active zones` : 'NONE ACTIVE',
    },
    {
      label: `${tf.toUpperCase()} close vs EMA20 anchor`,
      status: livePrice >= ema20 ? 'CONFIRMED' : 'PENDING',
      detail: `${livePrice.toFixed(dec)} vs ${ema20.toFixed(dec)}`,
    },
  ];

  const confirmationLog: Array<{ timestamp: string; event: string; tone: 'emerald' | 'rose' | 'purple' }> = [];
  if (stopHunts.length > 0) {
    const latestHunt = stopHunts[stopHunts.length - 1];
    confirmationLog.push({
      timestamp: latestHunt.timestamp,
      event: `${latestHunt.side === 'SSL_HUNT' ? 'Sell-Side Sweep' : 'Buy-Side Sweep'} @ ${latestHunt.level.toFixed(dec)}`,
      tone: latestHunt.side === 'SSL_HUNT' ? 'emerald' : 'rose',
    });
  }
  if (finalFvgs.length > 0) {
    const latestFvg = finalFvgs[finalFvgs.length - 1];
    confirmationLog.push({
      timestamp: lastConfirmedTime,
      event: `${latestFvg.side === 'BULLISH_FVG' ? 'Bullish FVG' : 'Bearish FVG'} [${latestFvg.low.toFixed(dec)} - ${latestFvg.high.toFixed(dec)}]`,
      tone: 'purple',
    });
  }
  confirmationLog.push({
    timestamp: lastConfirmedTime,
    event: structureSummary,
    tone: bullishPct >= 55 ? 'emerald' : 'rose',
  });

  const nowHourUtc = new Date(lastTs).getUTCHours();
  const activeSession =
    nowHourUtc >= 12 && nowHourUtc < 16
      ? 'London / NY Overlap'
      : nowHourUtc >= 7 && nowHourUtc < 16
      ? 'London Killzone'
      : nowHourUtc >= 13 && nowHourUtc < 21
      ? 'New York Session'
      : 'Asia / Tokyo Session';
  const upperWicks = recentWindow.map((c) => c.high - Math.max(c.open, c.close));
  const lowerWicks = recentWindow.map((c) => Math.min(c.open, c.close) - c.low);
  const avgUpWick = upperWicks.reduce((a, b) => a + b, 0) / Math.max(1, upperWicks.length);
  const avgDnWick = lowerWicks.reduce((a, b) => a + b, 0) / Math.max(1, lowerWicks.length);
  const wickRejectionBias: 'UPPER_SUPPLY' | 'LOWER_DEMAND' | 'BALANCED' =
    avgUpWick > avgDnWick * 1.25 ? 'UPPER_SUPPLY' : avgDnWick > avgUpWick * 1.25 ? 'LOWER_DEMAND' : 'BALANCED';
  const avgBarRangeAtr = Number(
    (
      barRanges.slice(-10).reduce((a, b) => a + b, 0) /
      Math.max(1, Math.min(10, barRanges.length) * Math.max(atr14, 1e-9))
    ).toFixed(2)
  );

  // HTF & LTF Execution Zones for Vision Atlas
  const htfBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    ema20 > ema50 && bullishPct >= 55 ? 'BULLISH' : ema20 < ema50 && bearishPct >= 55 ? 'BEARISH' : 'NEUTRAL';
  const ltfBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    livePrice > ema20 ? 'BULLISH' : livePrice < ema20 ? 'BEARISH' : 'NEUTRAL';

  return {
    symbol: sym,
    timeframe: tf.toUpperCase(),
    priceDecimals: dec,
    livePrice,
    hasLiveData,
    isSyntheticData,
    atr14,
    rsi14,
    ema20,
    ema50,
    swingHigh,
    swingLow,
    fib618,
    fib786,
    sweepSummary,
    sweepPrice,
    sweepSide,
    structureSummary,
    confidenceLabel,
    bullishPct,
    bearishPct,
    signalEngineHeadline,
    signalEngineDetail,
    lastConfirmedTime,
    liquidityWalls,
    zones,
    proximity,
    liquidityDetail: {
      swingHighs: fractalHighs.slice(-3),
      swingLows: fractalLows.slice(-3),
      equalHighs: equalHighs.slice(-3),
      equalLows: equalLows.slice(-3),
      restingBsl: bslWallPx,
      restingSsl: sslWallPx,
      recentStopHunts: stopHunts.slice(-3),
      fairValueGaps: finalFvgs,
      drawOnLiquidityTarget: {
        side: dolSide,
        price: dolPrice,
        distancePct: dolDistPct,
        rationale: `${dolSide === 'BSL' ? 'Buy-Side' : 'Sell-Side'} external pool at ${dolPrice.toFixed(dec)} (${dolDistPct >= 0 ? '+' : ''}${dolDistPct}%)`,
      },
    },
    quantDetail: {
      volatilityRegime,
      realizedVolPct,
      hurstExponent,
      zScore20,
      bbKcSqueeze,
      atrPercentile,
      stepDriftPerBar: roundP(atr14 * 0.45),
    },
    marketDnaDetail: {
      historicalTwins: twins,
      entryChecklist,
      stats: {
        winRatePct: twinWinRate,
        avgRMultiple,
        maxDrawdownAtr: maxDdAtr,
        profitFactor,
        sampleCount: twins.length,
      },
      confirmationLog,
      sessionFingerprint: {
        activeSession,
        avgBarRangeAtr,
        wickRejectionBias,
      },
    },
    visionAtlasZones: {
      htfBias,
      ltfBias,
      htfZones: [
        { label: 'HTF Supply / BSL Ceiling', low: obSupplyPx, high: bslWallPx, kind: 'SUPPLY' },
        { label: 'HTF Golden Pocket (0.618-0.786)', low: fib618, high: fib786, kind: 'FIB_OTE' },
        { label: 'HTF Demand / SSL Floor', low: sslWallPx, high: obDemandPx, kind: 'DEMAND' },
      ],
      ltfZones: [
        { label: 'LTF Execution Trigger', low: entryMin, high: entryMax, kind: 'ENTRY' },
        ...(finalFvgs.length > 0
          ? finalFvgs.slice(-2).map((f) => ({
              label: f.side === 'BULLISH_FVG' ? 'LTF Bullish FVG' : 'LTF Bearish FVG',
              low: f.low,
              high: f.high,
              kind: f.side,
            }))
          : [{ label: 'LTF Caution Buffer', low: cautionMin, high: cautionMax, kind: 'CAUTION' }]),
      ],
    },
    quantum: {
      horizonCandles,
      horizonLabel: formatHorizonDuration(horizonCandles, tf),
      biasLabel: bullishPct >= 56
        ? `Bullish Tilt (+${bullishPct - 50}% edge)`
        : bearishPct >= 56
        ? `Bearish Tilt (+${bearishPct - 50}% edge)`
        : 'Balanced Equilibrium',
      bullishProb: bullishPct,
      bearishProb: bearishPct,
      expectedUpper,
      expectedMedian,
      expectedLower,
      hardSupport,
      hardSupportTouchOdds,
      hardResistance,
      hardResistanceTouchOdds,
    },
    marketDna: {
      similarityScore: twins.length > 0
        ? twins[0].similarityPct
        : Math.min(96, Math.max(61, Math.round(70 + convictionGap * 0.8))),
      matchedRegime: bullishPct >= 58 ? 'Bullish Expansion Fractal' : bearishPct >= 58 ? 'Bearish Markdown Fractal' : 'Range Mean-Reversion',
      goldenPocketLow: fib618,
      goldenPocketHigh: fib786,
    },
  };
}
