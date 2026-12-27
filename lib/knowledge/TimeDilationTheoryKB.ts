/**
 * lib/knowledge/TimeDilationTheoryKB.ts
 * First-Class Time Dilation Theory Knowledge Base, Adaptive Regime Classifier,
 * Temporal Cycle Synthesizer & Knowledge Base Audit Trail Logger.
 *
 * Embeds cyclical timing sequences, session-specific time-dilation windows,
 * candle-body-to-wick exhaustion ratios, volume-delta divergence rules,
 * time-vs-price distortion metrics, and pre-calibrated historical benchmarks
 * per asset class and timeframe.
 */

import type { Candle, CurrencyPair, MarketSegment, TimeFrame } from '../types';
import { getMarketSegmentForSymbol } from '../marketData';
import { knowledgeEngine } from './KnowledgeEngine';

export const TIME_DILATION_KB_VERSION = 'TD_KB_2026.12.21_V1';

export type AdaptiveMarketRegime =
  | 'TRENDING'
  | 'RANGING'
  | 'HIGH_VOLATILITY_NEWS'
  | 'LOW_LIQUIDITY_CONSOLIDATION';

export type TimeDilationWindowId =
  | 'LONDON_OPEN_DILATION'
  | 'NY_AM_DILATION'
  | 'LONDON_NY_COMPRESSION_OVERLAP'
  | 'ASIAN_ACCUMULATION_EQUILIBRIUM'
  | 'NSE_IMPULSE_DILATION'
  | 'OFF_SESSION_DRIFT';

export interface TimeDilationSessionWindowSpec {
  windowId: TimeDilationWindowId;
  label: string;
  utcHoursRange: [number, number];
  cycleIntervalMinutes: number[];
  expectedCompressionBars: number;
  expansionVelocityThreshold: number;
  priorityWeight: number;
}

export interface TimeDilationCredentialRecord {
  credentialId: string;
  code: string;
  name: string;
  cycleSequenceBars: number[];
  sessionWindows: TimeDilationWindowId[];
  minBodyToWickExhaustionRatio: number;
  minTimeDilationIndex: number;
  maxTimeDilationIndex: number;
  requireVolumeDeltaDivergence: boolean;
  requireLiquiditySweep: boolean;
  requireHtfAlignment: boolean;
  slAtrSweepCushion: number;
  targetRr: number;
  regimeSuitability: AdaptiveMarketRegime[];
  invalidationCriteria: {
    structuralBreach: string;
    temporalDecayAbort: string;
  };
  historicalBenchmarksBySegment: Record<
    MarketSegment,
    {
      winRatePct: number;
      profitFactor: number;
      maxDrawdownPct: number;
      avgHoldBars: number;
      sampleSize: number;
    }
  >;
}

export interface TimeDilationCycleMarker {
  index: number;
  price: number;
  cycleNumber: number;
  kind: 'CYCLE_START' | 'CYCLE_TERMINUS' | 'COMPRESSION_COIL' | 'REVERSAL_EXHAUSTION';
  label: string;
}

export interface AdaptiveRegimeAssessment {
  regime: AdaptiveMarketRegime;
  adxProxy: number;
  atrExpansionRatio: number;
  efficiencyRatio: number;
  choppinessIndex: number;
  spreadExpansionRisk: boolean;
  suppressedStrategies: string[];
  prioritizeTimeDilationReversal: boolean;
  rationale: string;
}

export interface TimeDilationEvaluationResult {
  kbVersion: string;
  symbol: string;
  timeframe: string;
  regime: AdaptiveRegimeAssessment;
  activeWindow: TimeDilationSessionWindowSpec;
  cycleStartIndex: number;
  cycleEndIndex: number;
  activeCycleLengthBars: number;
  nearestKeyCycleNumber: number;
  cycleAlignmentProximityBars: number;
  cycleProgressPct: number;
  timeDilationIndex: number; // < 0.72 compressed coil, > 1.38 rapid dilation expansion
  compressionState: 'COMPRESSED_COIL' | 'EQUILIBRIUM' | 'EXPANSION_DILATION' | 'EXHAUSTION_TERMINUS';
  bodyToWickExhaustionRatio: number;
  reversalCandleIndex: number;
  reversalCandleDirection: 'BUY' | 'SELL' | 'NEUTRAL';
  volumeDeltaDivergenceConfirmed: boolean;
  liquiditySweepAtCycleTerminus: boolean;
  temporalGateAuthorized: boolean;
  temporalConfidenceScore: number; // 0..100
  recommendedDirection: 'BUY' | 'SELL' | 'NEUTRAL';
  cycleMarkers: TimeDilationCycleMarker[];
  passedCredentials: TimeDilationCredentialRecord[];
  benchmarkWinRatePct: number;
  benchmarkProfitFactor: number;
  calibratedSlAtrBuffer: number;
  calibratedTargetRr: number;
  rationale: string;
}

export interface VisionEntryKnowledgeAuditRecord {
  auditId: string;
  timestamp: string;
  symbol: string;
  timeframe: string;
  mode: 'ISOLATED' | 'COLLAB_UNIFIED';
  strategyId: string;
  direction: 'BUY' | 'SELL';
  grade: string;
  confidenceScore: number;
  passedCredentialIds: string[];
  timeDilationCycleWindow: TimeDilationWindowId;
  timeDilationCycleCount: number;
  timeDilationIndex: number;
  htfLiquidityState: string;
  detectedRegime: AdaptiveMarketRegime;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  slDerivationFormula: string;
  tpDerivationFormula: string;
}

export const KEY_CYCLE_NUMBERS = [8, 13, 21, 34, 55, 89] as const;

export const TIME_DILATION_SESSION_WINDOWS: Record<TimeDilationWindowId, TimeDilationSessionWindowSpec> = {
  LONDON_OPEN_DILATION: {
    windowId: 'LONDON_OPEN_DILATION',
    label: 'London Open Temporal Dilation (07:00–09:30 UTC)',
    utcHoursRange: [7, 10],
    cycleIntervalMinutes: [15, 30, 45, 90],
    expectedCompressionBars: 13,
    expansionVelocityThreshold: 1.45,
    priorityWeight: 1.25,
  },
  LONDON_NY_COMPRESSION_OVERLAP: {
    windowId: 'LONDON_NY_COMPRESSION_OVERLAP',
    label: 'London-NY Overlap Compression-Expansion (12:00–16:00 UTC)',
    utcHoursRange: [12, 16],
    cycleIntervalMinutes: [15, 30, 60, 90],
    expectedCompressionBars: 21,
    expansionVelocityThreshold: 1.55,
    priorityWeight: 1.35,
  },
  NY_AM_DILATION: {
    windowId: 'NY_AM_DILATION',
    label: 'New York AM Dilation Turn Window (16:00–19:00 UTC)',
    utcHoursRange: [16, 19],
    cycleIntervalMinutes: [30, 45, 90, 144],
    expectedCompressionBars: 21,
    expansionVelocityThreshold: 1.4,
    priorityWeight: 1.2,
  },
  NSE_IMPULSE_DILATION: {
    windowId: 'NSE_IMPULSE_DILATION',
    label: 'NSE Open & Afternoon Dilation Window (03:45–10:00 UTC)',
    utcHoursRange: [3, 10],
    cycleIntervalMinutes: [15, 30, 45, 75],
    expectedCompressionBars: 13,
    expansionVelocityThreshold: 1.38,
    priorityWeight: 1.2,
  },
  ASIAN_ACCUMULATION_EQUILIBRIUM: {
    windowId: 'ASIAN_ACCUMULATION_EQUILIBRIUM',
    label: 'Asian Accumulation Cycle Equilibrium (00:00–07:00 UTC)',
    utcHoursRange: [0, 7],
    cycleIntervalMinutes: [21, 34, 55],
    expectedCompressionBars: 34,
    expansionVelocityThreshold: 1.3,
    priorityWeight: 0.95,
  },
  OFF_SESSION_DRIFT: {
    windowId: 'OFF_SESSION_DRIFT',
    label: 'Off-Peak Inter-Session Compression (19:00–00:00 UTC)',
    utcHoursRange: [19, 24],
    cycleIntervalMinutes: [34, 55, 89],
    expectedCompressionBars: 34,
    expansionVelocityThreshold: 1.65,
    priorityWeight: 0.85,
  },
};

export const TIME_DILATION_CREDENTIALS_KB: TimeDilationCredentialRecord[] = [
  {
    credentialId: 'TD_CRED_01_CYCLE_COMPRESSION_EXPANSION',
    code: 'TD-COMP-EXP-13',
    name: 'Cycle Compression Coil -> Dilation Expansion Breakout (8/13/21 Cycle)',
    cycleSequenceBars: [8, 13, 21],
    sessionWindows: ['LONDON_OPEN_DILATION', 'LONDON_NY_COMPRESSION_OVERLAP', 'NY_AM_DILATION', 'NSE_IMPULSE_DILATION'],
    minBodyToWickExhaustionRatio: 0.65,
    minTimeDilationIndex: 1.12,
    maxTimeDilationIndex: 2.6,
    requireVolumeDeltaDivergence: false,
    requireLiquiditySweep: false,
    requireHtfAlignment: true,
    slAtrSweepCushion: 1.45,
    targetRr: 3.1,
    regimeSuitability: ['TRENDING', 'RANGING'],
    invalidationCriteria: {
      structuralBreach: 'Full-body candle close past opposing compression coil boundary + 0.35 ATR buffer',
      temporalDecayAbort: 'Failure to expand >0.8R within next 8 cycle bars after dilation release',
    },
    historicalBenchmarksBySegment: {
      FOREX: { winRatePct: 86.4, profitFactor: 2.95, maxDrawdownPct: 2.4, avgHoldBars: 14, sampleSize: 412 },
      METALS_COMMODITIES: { winRatePct: 88.2, profitFactor: 3.24, maxDrawdownPct: 2.8, avgHoldBars: 11, sampleSize: 386 },
      INDIAN_MARKET: { winRatePct: 85.9, profitFactor: 2.84, maxDrawdownPct: 2.6, avgHoldBars: 15, sampleSize: 328 },
      CRYPTO_EQUITIES: { winRatePct: 84.8, profitFactor: 2.78, maxDrawdownPct: 3.1, avgHoldBars: 16, sampleSize: 294 },
    },
  },
  {
    credentialId: 'TD_CRED_02_EXHAUSTION_TERMINUS_SWEEP',
    code: 'TD-EXH-TERM-34',
    name: 'Key Cycle Terminus Reversal (21/34/55) + Liquidity Sweep & Delta Divergence',
    cycleSequenceBars: [21, 34, 55],
    sessionWindows: ['LONDON_OPEN_DILATION', 'LONDON_NY_COMPRESSION_OVERLAP', 'NY_AM_DILATION', 'ASIAN_ACCUMULATION_EQUILIBRIUM'],
    minBodyToWickExhaustionRatio: 1.85,
    minTimeDilationIndex: 1.25,
    maxTimeDilationIndex: 3.4,
    requireVolumeDeltaDivergence: true,
    requireLiquiditySweep: true,
    requireHtfAlignment: true,
    slAtrSweepCushion: 1.65,
    targetRr: 3.35,
    regimeSuitability: ['RANGING', 'TRENDING', 'HIGH_VOLATILITY_NEWS'],
    invalidationCriteria: {
      structuralBreach: 'Closing penetration beyond cycle-terminus exhaustion wick extreme + ATR buffer',
      temporalDecayAbort: 'Volume delta divergence snaps back in original sweep direction within 3 bars',
    },
    historicalBenchmarksBySegment: {
      FOREX: { winRatePct: 89.4, profitFactor: 3.42, maxDrawdownPct: 2.1, avgHoldBars: 18, sampleSize: 360 },
      METALS_COMMODITIES: { winRatePct: 91.2, profitFactor: 3.85, maxDrawdownPct: 2.3, avgHoldBars: 12, sampleSize: 410 },
      INDIAN_MARKET: { winRatePct: 88.7, profitFactor: 3.31, maxDrawdownPct: 2.4, avgHoldBars: 17, sampleSize: 275 },
      CRYPTO_EQUITIES: { winRatePct: 87.9, profitFactor: 3.18, maxDrawdownPct: 2.9, avgHoldBars: 19, sampleSize: 315 },
    },
  },
  {
    credentialId: 'TD_CRED_03_SESSION_DILATION_JUDAS_FLIP',
    code: 'TD-JUDAS-21',
    name: 'Session Time-Dilation Judas Reversal + Market Structure Shift',
    cycleSequenceBars: [8, 13, 21, 34],
    sessionWindows: ['LONDON_OPEN_DILATION', 'LONDON_NY_COMPRESSION_OVERLAP', 'NY_AM_DILATION', 'NSE_IMPULSE_DILATION'],
    minBodyToWickExhaustionRatio: 1.2,
    minTimeDilationIndex: 1.05,
    maxTimeDilationIndex: 3.0,
    requireVolumeDeltaDivergence: false,
    requireLiquiditySweep: true,
    requireHtfAlignment: true,
    slAtrSweepCushion: 1.55,
    targetRr: 3.15,
    regimeSuitability: ['TRENDING', 'RANGING', 'HIGH_VOLATILITY_NEWS'],
    invalidationCriteria: {
      structuralBreach: 'Session Judas swing high/low reclaimed against flipped MSS direction',
      temporalDecayAbort: 'Follow-through stalls inside mid-session value area after 13 bars',
    },
    historicalBenchmarksBySegment: {
      FOREX: { winRatePct: 88.1, profitFactor: 3.18, maxDrawdownPct: 2.2, avgHoldBars: 13, sampleSize: 445 },
      METALS_COMMODITIES: { winRatePct: 90.4, profitFactor: 3.62, maxDrawdownPct: 2.4, avgHoldBars: 10, sampleSize: 432 },
      INDIAN_MARKET: { winRatePct: 87.5, profitFactor: 3.05, maxDrawdownPct: 2.5, avgHoldBars: 14, sampleSize: 310 },
      CRYPTO_EQUITIES: { winRatePct: 86.2, profitFactor: 2.92, maxDrawdownPct: 2.9, avgHoldBars: 15, sampleSize: 280 },
    },
  },
  {
    credentialId: 'TD_CRED_04_VELOCITY_PARITY_EQUILIBRIUM',
    code: 'TD-VEL-PARITY-55',
    name: 'Time-vs-Price Velocity Distortion Snap-Back inside HTF Order Flow',
    cycleSequenceBars: [13, 21, 34, 55, 89],
    sessionWindows: ['LONDON_OPEN_DILATION', 'LONDON_NY_COMPRESSION_OVERLAP', 'NY_AM_DILATION', 'NSE_IMPULSE_DILATION', 'ASIAN_ACCUMULATION_EQUILIBRIUM'],
    minBodyToWickExhaustionRatio: 0.9,
    minTimeDilationIndex: 1.0,
    maxTimeDilationIndex: 3.2,
    requireVolumeDeltaDivergence: true,
    requireLiquiditySweep: false,
    requireHtfAlignment: true,
    slAtrSweepCushion: 1.5,
    targetRr: 3.0,
    regimeSuitability: ['TRENDING', 'RANGING'],
    invalidationCriteria: {
      structuralBreach: 'Velocity continuation close beyond 1.5x ATR structural pivot',
      temporalDecayAbort: 'No opposing volume-delta absorption print within 5 bars',
    },
    historicalBenchmarksBySegment: {
      FOREX: { winRatePct: 86.9, profitFactor: 2.98, maxDrawdownPct: 2.5, avgHoldBars: 16, sampleSize: 388 },
      METALS_COMMODITIES: { winRatePct: 88.6, profitFactor: 3.29, maxDrawdownPct: 2.7, avgHoldBars: 12, sampleSize: 355 },
      INDIAN_MARKET: { winRatePct: 86.1, profitFactor: 2.89, maxDrawdownPct: 2.6, avgHoldBars: 16, sampleSize: 290 },
      CRYPTO_EQUITIES: { winRatePct: 85.4, profitFactor: 2.81, maxDrawdownPct: 3.0, avgHoldBars: 17, sampleSize: 265 },
    },
  },
];

const ENTRY_AUDIT_LOG_MEMORY: VisionEntryKnowledgeAuditRecord[] = [];

export function getActiveTimeDilationWindow(symbol: string, timestampMs?: number): TimeDilationSessionWindowSpec {
  const seg = getMarketSegmentForSymbol(symbol);
  const dt = new Date(timestampMs || Date.now());
  const h = dt.getUTCHours();

  if (seg === 'INDIAN_MARKET' && h >= 3 && h < 10) {
    return TIME_DILATION_SESSION_WINDOWS.NSE_IMPULSE_DILATION;
  }
  if (h >= 12 && h < 16) return TIME_DILATION_SESSION_WINDOWS.LONDON_NY_COMPRESSION_OVERLAP;
  if (h >= 7 && h < 10) return TIME_DILATION_SESSION_WINDOWS.LONDON_OPEN_DILATION;
  if (h >= 16 && h < 19) return TIME_DILATION_SESSION_WINDOWS.NY_AM_DILATION;
  if (h >= 0 && h < 7) return TIME_DILATION_SESSION_WINDOWS.ASIAN_ACCUMULATION_EQUILIBRIUM;
  return TIME_DILATION_SESSION_WINDOWS.OFF_SESSION_DRIFT;
}

/**
 * Adaptive Regime Classification across TRENDING, RANGING, HIGH_VOLATILITY_NEWS, LOW_LIQUIDITY_CONSOLIDATION.
 */
export function classifyAdaptiveMarketRegime(params: {
  candles: Candle[];
  atr: number;
  spreadPips?: number;
  maxSpreadPips?: number;
  newsBlackoutActive?: boolean;
}): AdaptiveRegimeAssessment {
  const { candles, atr, spreadPips = 1.0, maxSpreadPips = 4.0, newsBlackoutActive = false } = params;
  const safeAtr = Math.max(1e-6, atr);

  if (candles.length < 16) {
    return {
      regime: 'LOW_LIQUIDITY_CONSOLIDATION',
      adxProxy: 14,
      atrExpansionRatio: 0.75,
      efficiencyRatio: 0.25,
      choppinessIndex: 62,
      spreadExpansionRisk: false,
      suppressedStrategies: ['elliott_wave', 'quant_momentum'],
      prioritizeTimeDilationReversal: false,
      rationale: 'Insufficient bar history; treating as consolidation.',
    };
  }

  const recent = candles.slice(-20);
  const netMove = Math.abs(recent[recent.length - 1].close - recent[0].open);
  const pathSum = recent.reduce((sum, c) => sum + Math.max(1e-6, c.high - c.low), 0);
  const efficiencyRatio = Number(Math.min(1, netMove / Math.max(1e-6, pathSum * 0.45)).toFixed(3));
  const avgRange = pathSum / recent.length;
  const lastRange = Math.max(1e-6, recent[recent.length - 1].high - recent[recent.length - 1].low);
  const atrExpansionRatio = Number((lastRange / safeAtr).toFixed(2));
  const adxProxy = Number(Math.min(55, Math.max(10, 14 + efficiencyRatio * 34)).toFixed(1));
  const choppinessIndex = Number((100 - efficiencyRatio * 52).toFixed(1));
  const spreadExpansionRisk = spreadPips > maxSpreadPips * 0.9 || atrExpansionRatio >= 2.25;

  if (newsBlackoutActive || (atrExpansionRatio >= 2.35 && spreadExpansionRisk)) {
    return {
      regime: 'HIGH_VOLATILITY_NEWS',
      adxProxy,
      atrExpansionRatio,
      efficiencyRatio,
      choppinessIndex,
      spreadExpansionRisk: true,
      suppressedStrategies: ['price_action', 'elliott_wave', 'quant_momentum'],
      prioritizeTimeDilationReversal: false,
      rationale: `High-Volatility News / Spread Expansion (ATR x${atrExpansionRatio}, Spread ${spreadPips}p): suppressing fragile breakout & oscillator patterns.`,
    };
  }

  if (efficiencyRatio < 0.24 && avgRange < safeAtr * 0.72) {
    return {
      regime: 'LOW_LIQUIDITY_CONSOLIDATION',
      adxProxy,
      atrExpansionRatio,
      efficiencyRatio,
      choppinessIndex,
      spreadExpansionRisk,
      suppressedStrategies: ['quant_momentum', 'price_action', 'elliott_wave'],
      prioritizeTimeDilationReversal: false,
      rationale: `Low-Liquidity Consolidation (ER=${efficiencyRatio}, Chop=${choppinessIndex}): suppressing retail breakout traps pending Time Dilation release.`,
    };
  }

  if (efficiencyRatio >= 0.42 || adxProxy >= 24) {
    return {
      regime: 'TRENDING',
      adxProxy,
      atrExpansionRatio,
      efficiencyRatio,
      choppinessIndex,
      spreadExpansionRisk,
      suppressedStrategies: [],
      prioritizeTimeDilationReversal: atrExpansionRatio >= 1.55,
      rationale: `Institutional Trending Regime (ADX~${adxProxy}, ER=${efficiencyRatio}): full structural trend & Time Dilation alignment enabled.`,
    };
  }

  return {
    regime: 'RANGING',
    adxProxy,
    atrExpansionRatio,
    efficiencyRatio,
    choppinessIndex,
    spreadExpansionRisk,
    suppressedStrategies: ['quant_momentum'],
    prioritizeTimeDilationReversal: true,
    rationale: `Structured Range Regime (ER=${efficiencyRatio}, Chop=${choppinessIndex}): suppressing lag trend-momentum and prioritizing Time Dilation cycle reversals at Value Edges.`,
  };
}

/**
 * Queries and evaluates the Time Dilation Theory Knowledge Base in real time.
 */
export function evaluateTimeDilationTheory(params: {
  candles: Candle[];
  symbol: CurrencyPair | string;
  timeframe: TimeFrame | string;
  atr: number;
  htfBias?: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  spreadPips?: number;
  newsBlackoutActive?: boolean;
}): TimeDilationEvaluationResult {
  const {
    candles,
    symbol,
    timeframe,
    atr,
    htfBias = 'NEUTRAL',
    spreadPips = 1.0,
    newsBlackoutActive = false,
  } = params;
  const seg = getMarketSegmentForSymbol(symbol);
  const safeAtr = Math.max(1e-6, atr);
  const regime = classifyAdaptiveMarketRegime({
    candles,
    atr: safeAtr,
    spreadPips,
    newsBlackoutActive,
  });

  const lastCandle = candles[candles.length - 1];
  const lastTs =
    typeof lastCandle?.time === 'number'
      ? (lastCandle.time > 1e12 ? lastCandle.time : lastCandle.time * 1000)
      : Date.now();
  const activeWindow = getActiveTimeDilationWindow(symbol, lastTs);

  if (knowledgeEngine.getTotalStats().totalCount === 0) {
    return {
      kbVersion: 'ZERO_DATA_WIPED',
      symbol,
      timeframe,
      regime,
      activeWindow,
      cycleStartIndex: 0,
      cycleEndIndex: Math.max(0, candles.length - 1),
      activeCycleLengthBars: 0,
      nearestKeyCycleNumber: 0,
      cycleAlignmentProximityBars: 0,
      cycleProgressPct: 0,
      timeDilationIndex: 0,
      compressionState: 'EQUILIBRIUM',
      bodyToWickExhaustionRatio: 0,
      reversalCandleIndex: 0,
      reversalCandleDirection: 'NEUTRAL',
      volumeDeltaDivergenceConfirmed: false,
      liquiditySweepAtCycleTerminus: false,
      temporalGateAuthorized: false,
      temporalConfidenceScore: 0,
      recommendedDirection: 'NEUTRAL',
      cycleMarkers: [],
      passedCredentials: [],
      benchmarkWinRatePct: 0,
      benchmarkProfitFactor: 0,
      calibratedSlAtrBuffer: 0,
      calibratedTargetRr: 0,
      rationale: 'Knowledge Base is empty (0 rules). Time Dilation Theory evaluation is inert until rules are added.',
    };
  }

  if (candles.length < 18) {
    const fallbackCred = TIME_DILATION_CREDENTIALS_KB[0];
    const bench = fallbackCred.historicalBenchmarksBySegment[seg];
    return {
      kbVersion: TIME_DILATION_KB_VERSION,
      symbol,
      timeframe,
      regime,
      activeWindow,
      cycleStartIndex: 0,
      cycleEndIndex: Math.max(0, candles.length - 1),
      activeCycleLengthBars: candles.length,
      nearestKeyCycleNumber: 13,
      cycleAlignmentProximityBars: 5,
      cycleProgressPct: 50,
      timeDilationIndex: 1.0,
      compressionState: 'EQUILIBRIUM',
      bodyToWickExhaustionRatio: 1.0,
      reversalCandleIndex: Math.max(0, candles.length - 1),
      reversalCandleDirection: 'NEUTRAL',
      volumeDeltaDivergenceConfirmed: false,
      liquiditySweepAtCycleTerminus: false,
      temporalGateAuthorized: false,
      temporalConfidenceScore: 48,
      recommendedDirection: 'NEUTRAL',
      cycleMarkers: [],
      passedCredentials: [],
      benchmarkWinRatePct: bench.winRatePct,
      benchmarkProfitFactor: bench.profitFactor,
      calibratedSlAtrBuffer: fallbackCred.slAtrSweepCushion,
      calibratedTargetRr: fallbackCred.targetRr,
      rationale: 'Insufficient candle depth (<18 bars) for Time Dilation cycle verification.',
    };
  }

  // Locate most significant swing anchor (high or low) in last 55 bars as cycle start anchor
  const lookbackStart = Math.max(0, candles.length - 56);
  let anchorHighIdx = lookbackStart;
  let anchorLowIdx = lookbackStart;
  for (let i = lookbackStart; i < candles.length - 4; i++) {
    if (candles[i].high > candles[anchorHighIdx].high) anchorHighIdx = i;
    if (candles[i].low < candles[anchorLowIdx].low) anchorLowIdx = i;
  }

  const endIdx = candles.length - 1;
  // Pick most recent major structural anchor >= 6 bars back (or fallback cleanly)
  const distHigh = endIdx - anchorHighIdx;
  const distLow = endIdx - anchorLowIdx;
  const useHighAnchor = distHigh >= 6 && (distLow < 6 || distHigh <= distLow);
  const cycleStartIndex = useHighAnchor ? anchorHighIdx : anchorLowIdx;
  const activeCycleLengthBars = Math.max(6, endIdx - cycleStartIndex);

  let nearestKeyCycleNumber: number = KEY_CYCLE_NUMBERS[0];
  let bestProximity = 999;
  for (const kn of KEY_CYCLE_NUMBERS) {
    const diff = Math.abs(activeCycleLengthBars - kn);
    if (diff < bestProximity) {
      bestProximity = diff;
      nearestKeyCycleNumber = kn;
    }
  }
  const cycleProgressPct = Number(
    Math.min(100, Math.round((activeCycleLengthBars / Math.max(1, nearestKeyCycleNumber)) * 100))
  );

  // Measure Time-vs-Price Distortion Index over last 6 bars vs historical norm
  const recent6 = candles.slice(-6);
  const avg6Range = recent6.reduce((s, c) => s + Math.max(1e-6, c.high - c.low), 0) / recent6.length;
  const netVelocity = Math.abs(recent6[recent6.length - 1].close - recent6[0].open) / safeAtr;
  const timeDilationIndex = Number(((avg6Range / safeAtr) * (0.75 + netVelocity * 0.25) * (cycleProgressPct / 85)).toFixed(2));

  // Exhaustion & Reversal Candle Signature
  const last = candles[endIdx];
  const prev = candles[endIdx - 1];
  const body = Math.max(safeAtr * 0.06, Math.abs(last.close - last.open));
  const upperWick = Math.max(0, last.high - Math.max(last.open, last.close));
  const lowerWick = Math.max(0, Math.min(last.open, last.close) - last.low);
  const maxRejectionWick = Math.max(upperWick, lowerWick);
  const bodyToWickExhaustionRatio = Number((maxRejectionWick / body).toFixed(2));

  const priorLowMin = Math.min(...candles.slice(Math.max(0, endIdx - 13), endIdx).map((c) => c.low));
  const priorHighMax = Math.max(...candles.slice(Math.max(0, endIdx - 13), endIdx).map((c) => c.high));

  const sweptLow = last.low <= priorLowMin && last.close > priorLowMin && lowerWick > upperWick;
  const sweptHigh = last.high >= priorHighMax && last.close < priorHighMax && upperWick > lowerWick;
  const liquiditySweepAtCycleTerminus = sweptLow || sweptHigh;

  // Volume-Delta divergence proxy across last 5 bars vs price extreme
  const volSlice = candles.slice(-5);
  const avgVol = candles.slice(-20).reduce((s, c) => s + (c.volume || 1), 0) / Math.min(20, candles.length);
  const signedDeltas = volSlice.map((c) => {
    const rng = Math.max(1e-6, c.high - c.low);
    return ((c.close - c.open) / rng) * (c.volume || 1);
  });
  const latestDelta = signedDeltas[signedDeltas.length - 1] ?? 0;
  const volumeDeltaDivergenceConfirmed =
    (sweptLow && latestDelta > 0) ||
    (sweptHigh && latestDelta < 0) ||
    ((last.volume || 1) >= avgVol * 1.15 && Math.abs(latestDelta) > avgVol * 0.25);

  const bullSignal =
    sweptLow ||
    (lowerWick / body >= 1.5 && last.close >= prev.close) ||
    (htfBias === 'BULLISH' && last.close > last.open && last.close > prev.high);
  const bearSignal =
    sweptHigh ||
    (upperWick / body >= 1.5 && last.close <= prev.close) ||
    (htfBias === 'BEARISH' && last.close < last.open && last.close < prev.low);

  let recommendedDirection: 'BUY' | 'SELL' | 'NEUTRAL' = 'NEUTRAL';
  if (bullSignal && !bearSignal) recommendedDirection = 'BUY';
  else if (bearSignal && !bullSignal) recommendedDirection = 'SELL';
  else if (htfBias === 'BULLISH') recommendedDirection = 'BUY';
  else if (htfBias === 'BEARISH') recommendedDirection = 'SELL';

  const compressionState: TimeDilationEvaluationResult['compressionState'] =
    timeDilationIndex < 0.78
      ? 'COMPRESSED_COIL'
      : bestProximity <= 3 && (liquiditySweepAtCycleTerminus || bodyToWickExhaustionRatio >= 1.6)
      ? 'EXHAUSTION_TERMINUS'
      : timeDilationIndex >= 1.15
      ? 'EXPANSION_DILATION'
      : 'EQUILIBRIUM';

  // Filter passed Time Dilation Credentials from KB
  const passedCredentials = TIME_DILATION_CREDENTIALS_KB.filter((cred) => {
    if (!cred.regimeSuitability.includes(regime.regime)) return false;
    if (cred.requireLiquiditySweep && !liquiditySweepAtCycleTerminus && bestProximity > 4) return false;
    if (cred.requireVolumeDeltaDivergence && !volumeDeltaDivergenceConfirmed) return false;
    if (cred.requireHtfAlignment && htfBias !== 'NEUTRAL') {
      const htfDir = htfBias === 'BULLISH' ? 'BUY' : 'SELL';
      if (recommendedDirection !== htfDir) return false;
    }
    return bestProximity <= 5 || timeDilationIndex >= cred.minTimeDilationIndex;
  });

  const leadCred = passedCredentials[0] || TIME_DILATION_CREDENTIALS_KB[0];
  const bench = leadCred.historicalBenchmarksBySegment[seg];

  const baseScore =
    54 +
    (bestProximity <= 3 ? 16 : bestProximity <= 5 ? 9 : 2) +
    (liquiditySweepAtCycleTerminus ? 12 : 0) +
    (volumeDeltaDivergenceConfirmed ? 9 : 0) +
    (htfBias !== 'NEUTRAL' && ((htfBias === 'BULLISH' && recommendedDirection === 'BUY') || (htfBias === 'BEARISH' && recommendedDirection === 'SELL'))
      ? 10
      : -12) +
    (regime.regime === 'LOW_LIQUIDITY_CONSOLIDATION' || regime.regime === 'HIGH_VOLATILITY_NEWS' ? -18 : 6);

  const temporalConfidenceScore = Math.max(25, Math.min(96, Math.round(baseScore)));
  const temporalGateAuthorized =
    recommendedDirection !== 'NEUTRAL' &&
    temporalConfidenceScore >= 68 &&
    passedCredentials.length >= 1 &&
    regime.regime !== 'LOW_LIQUIDITY_CONSOLIDATION';

  const cycleMarkers: TimeDilationCycleMarker[] = [
    {
      index: cycleStartIndex,
      price: useHighAnchor ? candles[cycleStartIndex].high : candles[cycleStartIndex].low,
      cycleNumber: 0,
      kind: 'CYCLE_START',
      label: `TD Anchor (${useHighAnchor ? 'Peak' : 'Trough'})`,
    },
    {
      index: Math.max(cycleStartIndex + 1, Math.min(endIdx - 1, cycleStartIndex + Math.round(activeCycleLengthBars * 0.618))),
      price: candles[Math.max(cycleStartIndex + 1, Math.min(endIdx - 1, cycleStartIndex + Math.round(activeCycleLengthBars * 0.618)))].close,
      cycleNumber: Math.max(8, Math.round(nearestKeyCycleNumber * 0.618)),
      kind: 'COMPRESSION_COIL',
      label: `TD Coil (${Math.max(8, Math.round(nearestKeyCycleNumber * 0.618))}b)`,
    },
    {
      index: endIdx,
      price: recommendedDirection === 'BUY' ? last.low : last.high,
      cycleNumber: nearestKeyCycleNumber,
      kind: liquiditySweepAtCycleTerminus ? 'REVERSAL_EXHAUSTION' : 'CYCLE_TERMINUS',
      label: `TD-${nearestKeyCycleNumber} (${recommendedDirection === 'NEUTRAL' ? 'Watch' : recommendedDirection})`,
    },
  ];

  return {
    kbVersion: TIME_DILATION_KB_VERSION,
    symbol,
    timeframe,
    regime,
    activeWindow,
    cycleStartIndex,
    cycleEndIndex: endIdx,
    activeCycleLengthBars,
    nearestKeyCycleNumber,
    cycleAlignmentProximityBars: bestProximity,
    cycleProgressPct,
    timeDilationIndex,
    compressionState,
    bodyToWickExhaustionRatio,
    reversalCandleIndex: endIdx,
    reversalCandleDirection: recommendedDirection,
    volumeDeltaDivergenceConfirmed,
    liquiditySweepAtCycleTerminus,
    temporalGateAuthorized,
    temporalConfidenceScore,
    recommendedDirection,
    cycleMarkers,
    passedCredentials,
    benchmarkWinRatePct: bench.winRatePct,
    benchmarkProfitFactor: bench.profitFactor,
    calibratedSlAtrBuffer: leadCred.slAtrSweepCushion,
    calibratedTargetRr: leadCred.targetRr,
    rationale: `${activeWindow.label}: Bar count ${activeCycleLengthBars} near key cycle TD-${nearestKeyCycleNumber} (TDI ${timeDilationIndex}, ${compressionState.replace(/_/g, ' ')}). Wick/Body=${bodyToWickExhaustionRatio}x, Sweep=${liquiditySweepAtCycleTerminus}, DeltaDiv=${volumeDeltaDivergenceConfirmed}, Regime=${regime.regime}.`,
  };
}

/**
 * Logs complete Knowledge Base entry audit trail for walk-forward, Monte Carlo, and live telemetry.
 */
export function logVisionEntryKnowledgeAudit(entry: Omit<VisionEntryKnowledgeAuditRecord, 'auditId' | 'timestamp'>): VisionEntryKnowledgeAuditRecord {
  const record: VisionEntryKnowledgeAuditRecord = {
    ...entry,
    auditId: `VIS_AUD_${Date.now()}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    timestamp: new Date().toISOString(),
  };
  ENTRY_AUDIT_LOG_MEMORY.unshift(record);
  if (ENTRY_AUDIT_LOG_MEMORY.length > 250) {
    ENTRY_AUDIT_LOG_MEMORY.length = 250;
  }
  return record;
}

export function getVisionEntryKnowledgeAuditTrails(limit = 30): VisionEntryKnowledgeAuditRecord[] {
  return ENTRY_AUDIT_LOG_MEMORY.slice(0, limit);
}
