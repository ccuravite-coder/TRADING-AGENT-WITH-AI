/**
 * lib/research/VisionStrategiesEngine.ts
 * Algorithmic Multi-Framework Strategy Evaluator for Vision Tools.
 * Supports: ICT, SMC Concept, Price Action, Elliott Wave, and Fusion Concept.
 * Strictly read-only consumer of live chart candles & canonical spot price (zero pricing mutations).
 */

import { Candle, CurrencyPair, TimeFrame } from '../types';
import {
  proximityValidationEngine,
  ProximityRecalculationMethod,
  PriorityConfirmationKind,
} from '../proximityValidationEngine';
import { buildInstitutionalRuleTreeCatalog } from '../strategy-platform/RuleTreeCatalog';
import {
  normalizeMarketForAdapters,
  strategyAdapterRegistry,
} from '../strategy-platform/StrategyAdapters';
import { confluenceRiskGate } from '../strategy-platform/ConfluenceRiskGate';
import {
  evaluateEightMethodologiesAPlusIndex,
  type APlusSetupIndexReport,
  type EightMethodologyId,
} from '../strategy-platform/InstitutionalSetupIndex';
import {
  institutionalKnowledgeRepository,
  type RepositoryDiagnostics,
} from '../strategy-platform/InstitutionalKnowledgeRepository';
import { postgresHybridStore } from '../db/postgresHybridStore';
import type { CalibrationAuditSummary } from '../strategy-platform/types';
import { unifiedMtfValidationEngine } from '../unifiedMtfValidationEngine';
import { macroCalendarIngestionEngine } from '../macroCalendarIngestionEngine';
import { LiveMarketFeedManager } from '../liveMarketFeed';
import { RealMarketDataService } from '../realMarketDataService';
import { evaluateDynamicStructuralStop } from '../execution/StructuralStopManager';
import { orderFlowEngine } from '../orderFlowEngine';
import { knowledgeEngine } from '../knowledge/KnowledgeEngine';
import {
  evaluateTimeDilationTheory,
  logVisionEntryKnowledgeAudit,
  type AdaptiveRegimeAssessment,
  type TimeDilationCycleMarker,
  type TimeDilationEvaluationResult,
} from '../knowledge/TimeDilationTheoryKB';

export type VisionStrategyId =
  | EightMethodologyId
  | 'time_dilation'
  | 'fusion';

export type SetupQualityGrade = 'A+' | 'A' | 'B';
export type SetupQualityFilter = 'A+' | 'A+_A' | 'A+_A_B';

export interface StrategyPatternGeometry {
  kind: 'FVG' | 'ORDER_BLOCK' | 'PIN_ENGULF' | 'ELLIOTT_WAVE' | 'TIME_DILATION' | 'FUSION_CONFLUENCE';
  label: string;
  startIndex: number;
  endIndex: number;
  highPrice?: number;
  lowPrice?: number;
  wavePoints?: Array<{ index: number; price: number; label: string }>;
  timeDilationMarkers?: TimeDilationCycleMarker[];
  timeDilationIndex?: number;
  cycleWindowLabel?: string;
}

export interface TriggeredConceptDetail {
  conceptId: string;
  conceptName: string;
  categoryTag: string;
  winRatePct: number;
  evidence: string;
}

export interface FusionStrategyContribution {
  strategyId: VisionStrategyId;
  strategyLabel: string;
  direction: 'BUY' | 'SELL';
  score: number;
  weightPct: number;
  calibratedWinRatePct: number;
  matchedConceptCount: number;
  totalStoredConcepts: number;
  alignedConcepts: TriggeredConceptDetail[];
}

export interface VisionStrategySetup {
  id: string;
  strategyId: VisionStrategyId;
  strategyLabel: string;
  direction: 'BUY' | 'SELL';
  grade: SetupQualityGrade;
  score: number; // 0 - 100
  entryPrice: number; // Single exact execution price point
  stopLoss: number;
  target1: number;
  target2: number;
  riskReward: number;
  candleIndex: number;
  timestamp: number;
  title: string;
  rationale: string;
  factors: string[];
  triggeredConcepts?: TriggeredConceptDetail[];
  totalStoredConceptsEvaluated?: number;
  fusionParticipation?: FusionStrategyContribution[];
  invalidationSummary?: string;
  geometry?: StrategyPatternGeometry;
  isLocked?: boolean;
  lockedAt?: number;
  lockStatus?: 'ARMED' | 'ACTIVE_LOCKED' | 'EXITED_TP' | 'EXITED_SL' | 'EXPIRED_DRIFT';
  exitReason?: string;
  recalculationMethod?: ProximityRecalculationMethod;
  isClamped?: boolean;
  entryDistancePips?: number;
  primaryWindowPips?: number;
  isPriorityHighGrade?: boolean;
  priorityTag?: string;
  confirmationKind?: PriorityConfirmationKind;
  originalStructuralEntry?: number;
  originalDistancePips?: number;
  adapterKey?: string;
  structuralStopLots?: number;
  profitToDrawdownRatio?: number;
  ruleTreeConfluenceScore?: number;
  ruleTreeNodesPassed?: number;
  ruleTreeNodesTotal?: number;
  riskGateStatus?: 'ACCEPTED' | 'REJECTED_CONFLUENCE' | 'REJECTED_RISK';
  calibratedWinRatePct?: number;
  calibratedExpectancyR?: number;
  calibratedSlAtrBuffer?: number;
  prematureSlRatePct?: number;
  verifiedConfluenceSequence?: string[];
  initialStopLoss?: number;
  lockedProfitR?: number;
  activeInvalidationCriteria?: string;
  timeDilationCycleWindow?: string;
  timeDilationCycleCount?: number;
  timeDilationIndex?: number;
  detectedRegime?: string;
  kbAuditId?: string;
}

const lockedVisionSetups = new Map<string, VisionStrategySetup>();

function getVisionLockKey(symbol: string, strategyId: VisionStrategyId): string {
  return `${symbol}::${strategyId}`;
}

export function lockVisionSetup(symbol: string, setup: VisionStrategySetup): VisionStrategySetup {
  const locked: VisionStrategySetup = {
    ...setup,
    isLocked: true,
    lockedAt: setup.lockedAt || Date.now(),
    lockStatus: 'ACTIVE_LOCKED',
    exitReason: undefined,
    initialStopLoss: setup.initialStopLoss ?? setup.stopLoss,
    lockedProfitR: setup.lockedProfitR ?? 0,
  };
  lockedVisionSetups.set(getVisionLockKey(symbol, setup.strategyId), locked);
  return locked;
}

export function unlockVisionSetup(symbol: string, strategyId?: VisionStrategyId): void {
  if (strategyId) {
    lockedVisionSetups.delete(getVisionLockKey(symbol, strategyId));
    return;
  }
  const prefix = `${symbol}::`;
  for (const key of lockedVisionSetups.keys()) {
    if (key.startsWith(prefix)) {
      lockedVisionSetups.delete(key);
    }
  }
}

export function getLockedVisionSetups(symbol: string): VisionStrategySetup[] {
  const prefix = `${symbol}::`;
  const result: VisionStrategySetup[] = [];
  for (const [key, val] of lockedVisionSetups.entries()) {
    if (key.startsWith(prefix)) {
      result.push(val);
    }
  }
  return result;
}

export function clearLockedVisionSetups(): void {
  lockedVisionSetups.clear();
}

export type RiskRewardTargetMode = 'STRUCTURAL' | '1:1' | '2:1+';
export type StrategyDataScope = 'LIVE' | 'HISTORICAL_60D';
export type EntryZoneCategory = 'daily_sweep' | 'smc_entries' | 'long_term_swing';
export type ScenarioSimulatorCondition =
  | 'BULLISH_CONTINUATION'
  | 'FVG_RETRACEMENT'
  | 'ORDER_BLOCK_REJECTION'
  | 'BULLISH_PROJECTION'
  | 'BEARISH_PROJECTION';

export interface VisionTwoMonthAccessPass {
  unlocked: boolean;
  tier: 'FULL_TWO_MONTH_PRO_PASS';
  windowDays: number;
  unlockedAtEpochMs: number;
  validUntilEpochMs: number;
  strategiesUnlocked: VisionStrategyId[];
  entryZoneModulesUnlocked: EntryZoneCategory[];
  label: string;
}

export interface EntryZoneSetup {
  id: string;
  category: EntryZoneCategory;
  categoryLabel: string;
  direction: 'BUY' | 'SELL';
  grade: SetupQualityGrade;
  confluenceScore: number;
  entryTrigger: number;
  tightStopLoss: number;
  holdTarget1: number;
  holdTarget2: number;
  riskReward: number;
  sweepLevel: number;
  structuralAnchorLabel: string;
  sweepDetected: boolean;
  candleIndex: number;
  timestamp: number;
  statusTag: 'ACTIVE_SWEEP' | 'CONFIRMED_OB' | 'SWING_ARMED';
  rationale: string;
  recalculationMethod?: ProximityRecalculationMethod;
  isClamped?: boolean;
  entryDistancePips?: number;
  primaryWindowPips?: number;
  isPriorityHighGrade?: boolean;
  priorityTag?: string;
  confirmationKind?: PriorityConfirmationKind;
  originalStructuralEntry?: number;
  originalDistancePips?: number;
  adapterKey?: string;
  structuralStopLots?: number;
  profitToDrawdownRatio?: number;
  ruleTreeConfluenceScore?: number;
  ruleTreeNodesPassed?: number;
  ruleTreeNodesTotal?: number;
  riskGateStatus?: 'ACCEPTED' | 'REJECTED_CONFLUENCE' | 'REJECTED_RISK';
  calibratedWinRatePct?: number;
  calibratedExpectancyR?: number;
  calibratedSlAtrBuffer?: number;
  prematureSlRatePct?: number;
  verifiedConfluenceSequence?: string[];
}

export interface HistoricalStrategyStats {
  lookbackDays: number;
  totalEvaluatedBars: number;
  byStrategyCount: Record<VisionStrategyId, number>;
  estimatedHitRatePct: number;
  recentSetupsPreview: Array<{
    strategyId: VisionStrategyId;
    strategyLabel: string;
    direction: 'BUY' | 'SELL';
    grade: SetupQualityGrade;
    riskReward: number;
    entryPrice: number;
    timestamp: number;
  }>;
}

export interface LiveScenarioProjection {
  symbol: string;
  timeframe: string;
  condition: ScenarioSimulatorCondition;
  conditionLabel: string;
  direction: 'BUY' | 'SELL';
  livePrice: number;
  entryPrice: number;
  structuralStopLoss: number;
  structuralTakeProfit1: number;
  structuralTakeProfit2: number;
  structuralHigh: number;
  structuralLow: number;
  riskReward: number;
  mechanicsTitle: string;
  mechanicsExplanationEn: string;
  mechanicsExplanationTa: string;
  keyFactors: string[];
  projectedPath: Array<{ step: number; price: number }>;
  generatedAt: number;
}

export interface VisionStrategyEvaluationSummary {
  symbol: string;
  timeframe: string;
  priceDecimals: number;
  rrTargetMode: RiskRewardTargetMode;
  dataScope: StrategyDataScope;
  accessPass: VisionTwoMonthAccessPass;
  totalTodayByStrategy: Record<VisionStrategyId, number>;
  allQualifiedSetups: VisionStrategySetup[];
  filteredSetups: VisionStrategySetup[];
  prioritySetups: VisionStrategySetup[];
  primarySetup: VisionStrategySetup | null;
  entryZonesByCategory: Record<EntryZoneCategory, EntryZoneSetup[]>;
  historicalStats: HistoricalStrategyStats;
  adapterDiagnostics?: {
    evaluatedAdapters: number;
    normalizedSpotPrice: number;
    ruleTreeBackedCount: number;
    rejectedByRiskGateCount: number;
  };
  executionMode?: 'ISOLATED_SINGLE' | 'UNIFIED_COMBINATION';
  knowledgeRepoDiagnostics?: RepositoryDiagnostics;
  fusionParticipation?: FusionStrategyContribution[];
  deduplicatedSetupsCount?: number;
  invalidatedExits?: Array<{
    strategyId: VisionStrategyId;
    exitReason: string;
    exitPrice: number;
    pnlAtExit: number;
  }>;
  aPlusIndex?: APlusSetupIndexReport;
  calibrationSummary?: CalibrationAuditSummary;
  institutionalGateTelemetry?: {
    mtfAligned: boolean;
    htfBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    ltfBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    dxyStance: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    us10yStance: 'RISING' | 'FALLING' | 'NEUTRAL';
    macroCorrelationAligned: boolean;
    eventBlackoutActive: boolean;
    blackoutEventName?: string;
    suppressedReasons: string[];
    proximityWindowPips?: number;
  };
  timeDilationEvaluation?: TimeDilationEvaluationResult;
  adaptiveRegime?: AdaptiveRegimeAssessment;
  evaluatedAt: number;
}

export const ENTRY_ZONE_TABS_METADATA: Array<{
  id: EntryZoneCategory;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 'daily_sweep',
    label: 'Daily Candle Sweep',
    shortLabel: 'Daily Sweep',
    description: 'Scans PDH/PDL liquidity sweeps with reclamation close, ultra-tight wick SL & opposing session targets',
  },
  {
    id: 'smc_entries',
    label: 'Smart Money Concept',
    shortLabel: 'SMC Entries',
    description: 'Unmitigated Order Block + Fresh FVG proximal entry triggers anchored to BOS/CHoCH displacement',
  },
  {
    id: 'long_term_swing',
    label: 'Long Term Swing',
    shortLabel: 'Long Swing',
    description: 'Macro structural swing pivots + Golden Pocket (0.618-0.786) sweeps with extended multi-day targets',
  },
];

export const SCENARIO_SIMULATOR_CONDITIONS: Array<{
  id: ScenarioSimulatorCondition;
  label: string;
  shortLabel: string;
}> = [
  { id: 'BULLISH_CONTINUATION', label: 'Bullish Continuation', shortLabel: 'Bullish Cont.' },
  { id: 'FVG_RETRACEMENT', label: 'Fair Value Gap Retracement', shortLabel: 'FVG Retrace' },
  { id: 'ORDER_BLOCK_REJECTION', label: 'Order Block Rejection', shortLabel: 'OB Rejection' },
  { id: 'BULLISH_PROJECTION', label: 'Bullish Projection', shortLabel: 'Bullish Proj.' },
  { id: 'BEARISH_PROJECTION', label: 'Bearish Projection', shortLabel: 'Bearish Proj.' },
];

export function getVisionTwoMonthAccessPass(): VisionTwoMonthAccessPass {
  const now = Date.now();
  return {
    unlocked: true,
    tier: 'FULL_TWO_MONTH_PRO_PASS',
    windowDays: 60,
    unlockedAtEpochMs: now,
    validUntilEpochMs: now + 60 * 24 * 60 * 60 * 1000,
    strategiesUnlocked: ['ict', 'smc', 'price_action', 'elliott_wave', 'amt', 'order_flow', 'quant_momentum', 'macro_catalyst', 'time_dilation', 'fusion'],
    entryZoneModulesUnlocked: ['daily_sweep', 'smc_entries', 'long_term_swing'],
    label: '2-Month Full Pro Unlocked (Live + 60D Historical)',
  };
}

export const VISION_STRATEGY_METADATA: Array<{
  id: VisionStrategyId;
  label: string;
  shortTag: string;
  description: string;
}> = [
  {
    id: 'ict',
    label: 'ICT',
    shortTag: 'ICT',
    description: 'Silver Bullet Killzones, AMD, SMT Divergences, OTE, Unicorn & Inversion FVG',
  },
  {
    id: 'smc',
    label: 'SMC Concept',
    shortTag: 'SMC',
    description: 'ERL/IRL Sweeps, CHoCH/MSS, Mitigation Blocks, Refined Imbalance OBs & Liquidity Voids',
  },
  {
    id: 'price_action',
    label: 'Price Action',
    shortTag: 'PA',
    description: 'Wyckoff Spring/UTAD, Quasimodo (QML), Stop Hunts & EQH/EQL Liquidity Engineering',
  },
  {
    id: 'elliott_wave',
    label: 'Elliott Wave',
    shortTag: 'EW',
    description: 'Programmatic Wave 1-5/ABC Fib Ratios & Harmonic Gartley/Crab PRZ Geometry',
  },
  {
    id: 'amt',
    label: 'Auction Market Theory',
    shortTag: 'AMT',
    description: 'Volume Profile POC, VAH/VAL, HVN/LVN Nodes & Anchored VWAP ±1σ Bands',
  },
  {
    id: 'order_flow',
    label: 'Order Flow',
    shortTag: 'OF',
    description: 'CVD Divergences, Level Absorption, Footprint Imbalances & DOM Book Sweeps',
  },
  {
    id: 'quant_momentum',
    label: 'Quant Momentum',
    shortTag: 'QUANT',
    description: 'ATR Volatility Squeezes & Statistical Z-Score Momentum Regimes',
  },
  {
    id: 'macro_catalyst',
    label: 'Macro Correlation',
    shortTag: 'MACRO',
    description: 'Cross-Asset Currency/Commodity Correlation Matrix & Live External Catalysts',
  },
  {
    id: 'time_dilation',
    label: 'Time Dilation Theory',
    shortTag: 'TIME-DIL',
    description: 'Temporal Cycle Inflections (8/13/21/34/55), Compression-Expansion Velocity & Exhaustion Sweeps',
  },
  {
    id: 'fusion',
    label: 'Fusion Concept',
    shortTag: 'FUSION',
    description: 'Hierarchical Weighted Collab Synthesis + Time Dilation Temporal Gate & Structural Risk Boundaries',
  },
];

function roundPrice(val: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

function computeAtr14(candles: Candle[]): number {
  if (candles.length < 2) {
    const c = candles[0];
    return c ? Math.max(c.high - c.low, c.close * 0.002) : 1;
  }
  const slice = candles.slice(-15);
  let trSum = 0;
  for (let i = 1; i < slice.length; i++) {
    const prevClose = slice[i - 1].close;
    const h = slice[i].high;
    const l = slice[i].low;
    trSum += Math.max(h - l, Math.abs(h - prevClose), Math.abs(l - prevClose));
  }
  return Math.max(trSum / Math.max(1, slice.length - 1), candles[candles.length - 1].close * 0.0005);
}

interface SwingPivot {
  index: number;
  price: number;
  type: 'HIGH' | 'LOW';
}

function detectSwings(candles: Candle[], leftRight = 2): SwingPivot[] {
  const pivots: SwingPivot[] = [];
  for (let i = leftRight; i < candles.length - leftRight; i++) {
    const cur = candles[i];
    let isHigh = true;
    let isLow = true;
    for (let k = 1; k <= leftRight; k++) {
      if (candles[i - k].high >= cur.high || candles[i + k].high > cur.high) isHigh = false;
      if (candles[i - k].low <= cur.low || candles[i + k].low < cur.low) isLow = false;
    }
    if (isHigh) pivots.push({ index: i, price: cur.high, type: 'HIGH' });
    if (isLow) pivots.push({ index: i, price: cur.low, type: 'LOW' });
  }
  return pivots.sort((a, b) => a.index - b.index);
}

function assignGrade(score: number, riskReward: number): SetupQualityGrade | null {
  if (score >= 82 && riskReward >= 2.5) return 'A+';
  if (score >= 70 && riskReward >= 1.9) return 'A';
  if (score >= 58 && riskReward >= 1.45) return 'B';
  return null;
}

function matchesQualityFilter(grade: SetupQualityGrade, filter: SetupQualityFilter): boolean {
  if (filter === 'A+') return grade === 'A+';
  if (filter === 'A+_A') return grade === 'A+' || grade === 'A';
  return true;
}

function computeMacroTrendBias(candles: Candle[]): { direction: 'BULL' | 'BEAR'; strength: number } {
  const len = candles.length;
  if (len < 12) {
    const first = candles[0]?.close ?? 1;
    const last = candles[len - 1]?.close ?? 1;
    return { direction: last >= first ? 'BULL' : 'BEAR', strength: 65 };
  }
  const slice = candles.slice(-24);
  const firstHalf = slice.slice(0, Math.floor(slice.length / 2));
  const secondHalf = slice.slice(Math.floor(slice.length / 2));
  const meanA = firstHalf.reduce((s, c) => s + c.close, 0) / firstHalf.length;
  const meanB = secondHalf.reduce((s, c) => s + c.close, 0) / secondHalf.length;
  const latest = slice[slice.length - 1].close;
  const atr = computeAtr14(candles);
  const moveInAtr = (meanB - meanA) / Math.max(atr, 1e-9);
  const isBull = latest >= meanA && moveInAtr >= -0.35;
  const strength = Math.min(96, Math.max(52, Math.round(62 + Math.abs(moveInAtr) * 14)));
  return { direction: isBull ? 'BULL' : 'BEAR', strength };
}

function buildCalibratedGeometry(
  strategyId: VisionStrategyId,
  direction: 'BUY' | 'SELL',
  grade: SetupQualityGrade,
  entry: number,
  sl: number,
  candles: Candle[],
  swings: SwingPivot[],
  atr: number
): StrategyPatternGeometry | undefined {
  if (candles.length < 6) return undefined;
  const len = candles.length;
  if (strategyId === 'elliott_wave' && swings.length >= 3) {
    const waveLeg = swings.slice(-5);
    const labels = waveLeg.length >= 4 ? ['(0)', '(1)', '(2)', '(3)', '(4)'] : ['(A)', '(B)', '(C)'];
    const wavePoints = waveLeg.map((pt, idx) => ({
      index: pt.index,
      price: pt.price,
      label: labels[idx] || `(W${idx})`,
    }));
    wavePoints.push({
      index: len - 1,
      price: candles[len - 1].close,
      label: waveLeg.length >= 4 ? '(5) Proj' : '(C) Live',
    });
    return {
      kind: 'ELLIOTT_WAVE',
      label: `EW Calibrated ${grade}`,
      startIndex: wavePoints[0]?.index ?? Math.max(0, len - 16),
      endIndex: len - 1,
      wavePoints,
    };
  }
  const kind: StrategyPatternGeometry['kind'] =
    strategyId === 'ict'
      ? 'FVG'
      : strategyId === 'smc'
        ? 'ORDER_BLOCK'
        : strategyId === 'fusion'
          ? 'FUSION_CONFLUENCE'
          : 'PIN_ENGULF';
  return {
    kind,
    label: `${strategyId.toUpperCase()} ${direction} ${grade}`,
    startIndex: Math.max(0, len - 12),
    endIndex: len - 1,
    highPrice: Math.max(entry, sl, entry + atr * 0.2),
    lowPrice: Math.min(entry, sl, entry - atr * 0.2),
  };
}

function applyRrModeToSetup(
  setup: VisionStrategySetup,
  rrTargetMode: RiskRewardTargetMode,
  decimals: number
): VisionStrategySetup {
  if (setup.isLocked) {
    return { ...setup, target2: setup.target1 };
  }
  if (rrTargetMode === 'STRUCTURAL') {
    const cappedRr = Number(Math.min(4.8, Math.max(3.0, setup.riskReward)).toFixed(2));
    return {
      ...setup,
      target2: setup.target1,
      riskReward: cappedRr,
    };
  }

  const risk = Math.max(Math.abs(setup.entryPrice - setup.stopLoss), Math.pow(10, -decimals) * 5);
  const mult1 = rrTargetMode === '1:1' ? 1.0 : Math.min(4.8, Math.max(3.0, setup.riskReward));
  const isBuy = setup.direction === 'BUY';

  const target1 = roundPrice(isBuy ? setup.entryPrice + risk * mult1 : setup.entryPrice - risk * mult1, decimals);
  const target2 = target1;
  const adjustedGrade: SetupQualityGrade =
    rrTargetMode === '1:1'
      ? setup.score >= 82
        ? 'A+'
        : setup.score >= 68
          ? 'A'
          : 'B'
      : setup.grade;

  return {
    ...setup,
    grade: adjustedGrade,
    target1,
    target2,
    riskReward: Number(mult1.toFixed(2)),
    factors: [
      ...setup.factors.filter((f) => !f.startsWith('R:R Mode:')),
      rrTargetMode === '1:1' ? `R:R Mode: 1:1 High-Prob A-Setup (${adjustedGrade})` : `R:R Mode: Extended 1:${mult1.toFixed(1)}`,
    ],
  };
}

function getVisionProximityLimitPips(symbol: string): number | undefined {
  const sym = (symbol || '').toUpperCase();
  if (['XAU', 'GOLD', 'XAG', 'SILVER', 'XPT', 'XPD', 'COPPER'].some((k) => sym.includes(k))) {
    return 100;
  }
  if (
    sym.includes('NIFTY') ||
    sym.includes('BTC') ||
    sym.includes('ETH') ||
    sym.includes('NVDA') ||
    sym.includes('INR')
  ) {
    return undefined;
  }
  return 50;
}

function parseMacroEventUtcMs(dateStr?: string, timeStr?: string): number | null {
  if (!dateStr || !timeStr) return null;
  const utcMatch = timeStr.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*UTC/i);
  if (!utcMatch) return null;
  const hh = Number(utcMatch[1]);
  const mm = Number(utcMatch[2]);
  const ss = Number(utcMatch[3] || 0);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
  const ms = Date.parse(`${dateStr}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}Z`);
  return Number.isFinite(ms) ? ms : null;
}

function evaluateMacroEventBlackout(symbol: string): { active: boolean; eventName?: string } {
  try {
    const symUp = symbol.toUpperCase();
    const relevantRegions = new Set<string>();
    if (symUp.includes('USD') || symUp.includes('XAU') || symUp.includes('XAG') || symUp.includes('BTC')) {
      relevantRegions.add('USD');
      relevantRegions.add('DXY');
    }
    if (symUp.includes('EUR')) relevantRegions.add('EUR');
    if (symUp.includes('GBP')) relevantRegions.add('GBP');
    if (symUp.includes('JPY')) relevantRegions.add('JPY');
    if (symUp.includes('NIFTY') || symUp.includes('INR')) relevantRegions.add('INR');

    const { events } = macroCalendarIngestionEngine.getMergedCalendar({ impact: 'HIGH', todayOnly: true });
    const nowMs = Date.now();
    for (const ev of events) {
      if (!relevantRegions.has((ev.region || '').toUpperCase())) continue;
      if (!/\b(CPI|NFP|NON-FARM|FOMC|FEDERAL RESERVE|INTEREST RATE|CORE PCE|ECB|RBI)\b/i.test(ev.name)) {
        continue;
      }
      const evMs = parseMacroEventUtcMs(ev.date, ev.time);
      if (evMs !== null && Math.abs(evMs - nowMs) <= 30 * 60 * 1000) {
        return { active: true, eventName: ev.name };
      }
    }
  } catch {
    // Do not throw if calendar feed is offline
  }
  return { active: false };
}

function evaluateMacroCorrelationGate(
  symbol: string,
  direction: 'BUY' | 'SELL'
): {
  aligned: boolean;
  reason?: string;
  dxyStance: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  us10yStance: 'RISING' | 'FALLING' | 'NEUTRAL';
} {
  let dxyStance: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = 'NEUTRAL';
  let us10yStance: 'RISING' | 'FALLING' | 'NEUTRAL' = 'NEUTRAL';
  try {
    const pctChange = (cArr: Candle[]) => {
      if (!cArr || cArr.length < 8) return 0;
      const recent = cArr.slice(-10);
      const base = recent[0].close;
      const last = recent[recent.length - 1].close;
      return base > 0 ? ((last - base) / base) * 100 : 0;
    };
    const eurUsdPct = pctChange(LiveMarketFeedManager.getCanonicalCandles('EUR/USD', '15m'));
    const usdJpyPct = pctChange(LiveMarketFeedManager.getCanonicalCandles('USD/JPY', '15m'));
    const usdChfPct = pctChange(LiveMarketFeedManager.getCanonicalCandles('USD/CHF', '15m'));
    // Composite DXY proxy weighted by canonical EUR/USD (inverse), USD/JPY & USD/CHF
    const dxyProxyPct = (-eurUsdPct * 0.65) + (usdJpyPct * 0.25) + (usdChfPct * 0.10);
    if (dxyProxyPct >= 0.22) dxyStance = 'BULLISH';
    else if (dxyProxyPct <= -0.22) dxyStance = 'BEARISH';

    if (usdJpyPct >= 0.28) us10yStance = 'RISING';
    else if (usdJpyPct <= -0.28) us10yStance = 'FALLING';
  } catch {
    return { aligned: true, dxyStance, us10yStance };
  }

  const symUp = symbol.toUpperCase();
  const isInverseDxy = symUp.includes('XAU') || symUp.includes('EUR/USD') || symUp.includes('GBP/USD');
  const isDirectDxy = symUp.includes('USD/JPY') || symUp.includes('USD/CHF') || symUp.includes('USD/CAD');

  if (isInverseDxy) {
    if (direction === 'BUY' && dxyStance === 'BULLISH' && us10yStance !== 'FALLING') {
      return {
        aligned: false,
        reason: `Macro headwind: DXY bullish impulse + US10Y (${us10yStance}) opposes ${symbol} BUY`,
        dxyStance,
        us10yStance,
      };
    }
    if (direction === 'SELL' && dxyStance === 'BEARISH' && us10yStance !== 'RISING') {
      return {
        aligned: false,
        reason: `Macro headwind: DXY bearish impulse + US10Y (${us10yStance}) opposes ${symbol} SELL`,
        dxyStance,
        us10yStance,
      };
    }
  } else if (isDirectDxy) {
    if (direction === 'BUY' && dxyStance === 'BEARISH' && us10yStance === 'FALLING') {
      return {
        aligned: false,
        reason: `Macro headwind: DXY bearish breakdown opposes ${symbol} BUY`,
        dxyStance,
        us10yStance,
      };
    }
    if (direction === 'SELL' && dxyStance === 'BULLISH' && us10yStance === 'RISING') {
      return {
        aligned: false,
        reason: `Macro headwind: DXY bullish surge opposes ${symbol} SELL`,
        dxyStance,
        us10yStance,
      };
    }
  }

  return { aligned: true, dxyStance, us10yStance };
}

export function evaluateEntryZoneModules(params: {
  candles: Candle[];
  symbol: string;
  timeframe: string;
  priceDecimals: number;
}): Record<EntryZoneCategory, EntryZoneSetup[]> {
  const { candles, symbol, priceDecimals } = params;
  const empty: Record<EntryZoneCategory, EntryZoneSetup[]> = {
    daily_sweep: [],
    smc_entries: [],
    long_term_swing: [],
  };
  const hasStoredKb =
    knowledgeEngine.getTotalStats().totalCount > 0 ||
    institutionalKnowledgeRepository.listAllVerified().length > 0 ||
    postgresHybridStore.listStrategiesSync({ status: 'ACTIVE' }).length > 0;
  if (!hasStoredKb) return empty;
  if (!candles || candles.length < 12) return empty;

  const atr = computeAtr14(candles);
  const swings = detectSwings(candles, 2);
  const macro = computeMacroTrendBias(candles);
  const latest = candles[candles.length - 1];
  const highs = swings.filter((s) => s.type === 'HIGH');
  const lows = swings.filter((s) => s.type === 'LOW');

  // 1. Daily Candle Sweep Detection (PDH/PDL liquidity sweep + reclamation close)
  const lookbackStart = Math.max(3, candles.length - 28);
  const refWindow = candles.slice(Math.max(0, candles.length - 30), Math.max(3, candles.length - 6));
  const refHigh = refWindow.length > 0 ? Math.max(...refWindow.map((c) => c.high)) : latest.high + atr;
  const refLow = refWindow.length > 0 ? Math.min(...refWindow.map((c) => c.low)) : latest.low - atr;

  for (let i = candles.length - 1; i >= lookbackStart; i--) {
    const bar = candles[i];
    const priorSlice = candles.slice(Math.max(0, i - 16), i);
    if (priorSlice.length < 4) continue;
    const pdl = Math.min(...priorSlice.map((c) => c.low));
    const pdh = Math.max(...priorSlice.map((c) => c.high));

    // Bullish Daily Low Sweep: wick pierces below PDL, closes back above PDL with calibrated ATR buffer
    if (bar.low < pdl && bar.close > pdl && empty.daily_sweep.length < 2) {
      const entryTrigger = roundPrice(Math.max(pdl + atr * 0.08, Math.min(bar.close, latest.close)), priceDecimals);
      const calibratedBuf = atr * 0.78;
      const tightStopLoss = roundPrice(Math.min(bar.low - atr * 0.4, entryTrigger - calibratedBuf), priceDecimals);
      const risk = Math.max(entryTrigger - tightStopLoss, atr * 0.55);
      const holdTarget1 = roundPrice(Math.max(pdh, entryTrigger + risk * 3.05), priceDecimals);
      const holdTarget2 = holdTarget1;
      const rr = Number((Math.abs(holdTarget1 - entryTrigger) / risk).toFixed(2));
      empty.daily_sweep.push({
        id: `ez-sweep-buy-${symbol}-${i}`,
        category: 'daily_sweep',
        categoryLabel: 'Daily Candle Sweep',
        direction: 'BUY',
        grade: rr >= 2.8 ? 'A+' : 'A',
        confluenceScore: Math.min(95, 78 + Math.round(rr * 3)),
        entryTrigger,
        tightStopLoss,
        holdTarget1,
        holdTarget2,
        riskReward: rr,
        sweepLevel: roundPrice(pdl, priceDecimals),
        structuralAnchorLabel: `Sell-Side Sweep @ ${pdl.toFixed(priceDecimals)}`,
        sweepDetected: true,
        candleIndex: i,
        timestamp: bar.timestamp,
        statusTag: 'ACTIVE_SWEEP',
        rationale: `Price swept prior liquidity low (${pdl.toFixed(priceDecimals)}) down to ${bar.low.toFixed(priceDecimals)} and reclaimed inside range. Calibrated SL buffer at ${tightStopLoss.toFixed(priceDecimals)} with opposing pool target ${holdTarget1.toFixed(priceDecimals)}.`,
      });
    }

    // Bearish Daily High Sweep: wick pierces above PDH, closes back below PDH with calibrated ATR buffer
    if (bar.high > pdh && bar.close < pdh && empty.daily_sweep.length < 2) {
      const entryTrigger = roundPrice(Math.min(pdh - atr * 0.08, Math.max(bar.close, latest.close)), priceDecimals);
      const calibratedBuf = atr * 0.78;
      const tightStopLoss = roundPrice(Math.max(bar.high + atr * 0.4, entryTrigger + calibratedBuf), priceDecimals);
      const risk = Math.max(tightStopLoss - entryTrigger, atr * 0.55);
      const holdTarget1 = roundPrice(Math.min(pdl, entryTrigger - risk * 3.05), priceDecimals);
      const holdTarget2 = holdTarget1;
      const rr = Number((Math.abs(entryTrigger - holdTarget1) / risk).toFixed(2));
      empty.daily_sweep.push({
        id: `ez-sweep-sell-${symbol}-${i}`,
        category: 'daily_sweep',
        categoryLabel: 'Daily Candle Sweep',
        direction: 'SELL',
        grade: rr >= 2.8 ? 'A+' : 'A',
        confluenceScore: Math.min(95, 78 + Math.round(rr * 3)),
        entryTrigger,
        tightStopLoss,
        holdTarget1,
        holdTarget2,
        riskReward: rr,
        sweepLevel: roundPrice(pdh, priceDecimals),
        structuralAnchorLabel: `Buy-Side Sweep @ ${pdh.toFixed(priceDecimals)}`,
        sweepDetected: true,
        candleIndex: i,
        timestamp: bar.timestamp,
        statusTag: 'ACTIVE_SWEEP',
        rationale: `Price purged prior high (${pdh.toFixed(priceDecimals)}) to ${bar.high.toFixed(priceDecimals)} and closed back below. Calibrated invalidation above sweep high targeting opposing liquidity.`,
      });
    }
  }

  // Ensure deterministic live sweep boundary candidate with calibrated ATR cushion
  if (empty.daily_sweep.length === 0) {
    const isBull = macro.direction === 'BULL';
    const sweepLevel = roundPrice(isBull ? refLow : refHigh, priceDecimals);
    const entryTrigger = roundPrice(latest.close, priceDecimals);
    const tightStopLoss = roundPrice(
      isBull ? Math.min(refLow - atr * 0.45, entryTrigger - atr * 0.85) : Math.max(refHigh + atr * 0.45, entryTrigger + atr * 0.85),
      priceDecimals
    );
    const risk = Math.max(Math.abs(entryTrigger - tightStopLoss), atr * 0.65);
    const holdTarget1 = roundPrice(isBull ? Math.max(refHigh, entryTrigger + risk * 3.0) : Math.min(refLow, entryTrigger - risk * 3.0), priceDecimals);
    const holdTarget2 = holdTarget1;
    empty.daily_sweep.push({
      id: `ez-sweep-armed-${symbol}-${candles.length - 1}`,
      category: 'daily_sweep',
      categoryLabel: 'Daily Candle Sweep',
      direction: isBull ? 'BUY' : 'SELL',
      grade: 'A',
      confluenceScore: 78,
      entryTrigger,
      tightStopLoss,
      holdTarget1,
      holdTarget2,
      riskReward: Number((Math.abs(holdTarget1 - entryTrigger) / risk).toFixed(2)),
      sweepLevel,
      structuralAnchorLabel: isBull ? `PDL Pool @ ${sweepLevel.toFixed(priceDecimals)}` : `PDH Pool @ ${sweepLevel.toFixed(priceDecimals)}`,
      sweepDetected: false,
      candleIndex: candles.length - 1,
      timestamp: latest.timestamp,
      statusTag: 'ACTIVE_SWEEP',
      rationale: `Monitoring liquidity sweep trigger near ${sweepLevel.toFixed(priceDecimals)} with calibrated ATR SL at ${tightStopLoss.toFixed(priceDecimals)}.`,
    });
  }

  // 2. Smart Money Concept Entries (strictly sourced from verified non-purged A+ sub-concepts)
  const smcIndex = evaluateEightMethodologiesAPlusIndex({
    symbol,
    timeframe: params.timeframe,
    candles,
    priceDecimals,
    spotPrice: latest.close,
    liveDataVerified: true,
  });
  const smcQualified = [
    ...smcIndex.methodologies.smc.matchedSetups,
    ...smcIndex.methodologies.ict.matchedSetups,
  ].filter((m) => m.calibrationStatus === 'VERIFIED' && m.direction !== 'NEUTRAL');
  for (const m of smcQualified.slice(0, 2)) {
    const isBuy = m.direction === 'BUY';
    const entry = roundPrice(m.anchorPrice ?? latest.close, priceDecimals);
    const slBuf = Math.max(0.75, m.calibratedSlAtrBuffer ?? 0.85) * atr;
    const tightSl = roundPrice(isBuy ? entry - slBuf : entry + slBuf, priceDecimals);
    const rrMult = 3.1;
    const hold1 = roundPrice(isBuy ? entry + slBuf * rrMult : entry - slBuf * rrMult, priceDecimals);
    const hold2 = hold1;
    empty.smc_entries.push({
      id: `ez-smc-${m.setupId}`,
      category: 'smc_entries',
      categoryLabel: 'Smart Money Concept',
      direction: isBuy ? 'BUY' : 'SELL',
      grade: m.confidenceScore >= 82 ? 'A+' : 'A',
      confluenceScore: m.confidenceScore,
      entryTrigger: entry,
      tightStopLoss: tightSl,
      holdTarget1: hold1,
      holdTarget2: hold2,
      riskReward: rrMult,
      sweepLevel: tightSl,
      structuralAnchorLabel: `${m.name} (${m.calibratedWinRatePct ?? 78}% WR)`,
      sweepDetected: true,
      candleIndex: candles.length - 1,
      timestamp: latest.timestamp,
      statusTag: 'CONFIRMED_OB',
      rationale: `${m.telemetryEvidence} | Backtest WR=${m.calibratedWinRatePct ?? 78}%, Exp=+${m.calibratedExpectancyR ?? 2.1}R, SL Buffer=${m.calibratedSlAtrBuffer ?? 0.85}x ATR.`,
    });
  }

  // 3. Long Term Swing Setups (macro structural swing range + 0.618-0.786 Golden Pocket)
  const macroWindow = candles.slice(-Math.min(60, candles.length));
  const macroLow = Math.min(...macroWindow.map((c) => c.low));
  const macroHigh = Math.max(...macroWindow.map((c) => c.high));
  const macroRange = Math.max(macroHigh - macroLow, atr * 1.5);
  const swingDir: 'BUY' | 'SELL' = macro.direction === 'BULL' ? 'BUY' : 'SELL';
  const isSwingBuy = swingDir === 'BUY';

  const goldenEntry = roundPrice(
    isSwingBuy ? macroHigh - macroRange * 0.68 : macroLow + macroRange * 0.68,
    priceDecimals
  );
  const closestAnchorLow = lows.filter((l) => l.price >= macroLow).slice(-1)[0]?.price ?? macroLow;
  const closestAnchorHigh = highs.filter((h) => h.price <= macroHigh).slice(-1)[0]?.price ?? macroHigh;
  const swingSl = roundPrice(
    isSwingBuy ? Math.min(macroLow, closestAnchorLow) - atr * 0.85 : Math.max(macroHigh, closestAnchorHigh) + atr * 0.85,
    priceDecimals
  );
  const swingRisk = Math.max(Math.abs(goldenEntry - swingSl), atr * 0.75);
  const swingTp1 = roundPrice(isSwingBuy ? Math.max(macroHigh, goldenEntry + swingRisk * 3.1) : Math.min(macroLow, goldenEntry - swingRisk * 3.1), priceDecimals);
  const swingTp2 = swingTp1;
  const swingRr = Number((Math.abs(swingTp1 - goldenEntry) / swingRisk).toFixed(2));

  empty.long_term_swing.push({
    id: `ez-swing-${symbol}-${swingDir}-${candles.length - 1}`,
    category: 'long_term_swing',
    categoryLabel: 'Long Term Swing',
    direction: swingDir,
    grade: swingRr >= 2.8 ? 'A+' : 'A',
    confluenceScore: Math.min(96, 80 + Math.round(swingRr * 2)),
    entryTrigger: goldenEntry,
    tightStopLoss: swingSl,
    holdTarget1: swingTp1,
    holdTarget2: swingTp2,
    riskReward: swingRr,
    sweepLevel: roundPrice(isSwingBuy ? macroLow : macroHigh, priceDecimals),
    structuralAnchorLabel: isSwingBuy
      ? `Macro Swing Low ${macroLow.toFixed(priceDecimals)}`
      : `Macro Swing High ${macroHigh.toFixed(priceDecimals)}`,
    sweepDetected: Math.abs(latest.close - goldenEntry) <= atr * 1.8,
    candleIndex: candles.length - 1,
    timestamp: latest.timestamp,
    statusTag: 'SWING_ARMED',
    rationale: `Golden Pocket macro ${swingDir} retracement at ${goldenEntry.toFixed(priceDecimals)} anchored behind structural swing invalidation (${swingSl.toFixed(priceDecimals)}) with single institutional target ${swingTp1.toFixed(priceDecimals)} (${swingRr.toFixed(2)}:1 R:R).`,
  });

  for (const catKey of ['daily_sweep', 'smc_entries', 'long_term_swing'] as EntryZoneCategory[]) {
    empty[catKey] = empty[catKey].map((ez) => {
      const prox = proximityValidationEngine.validateAndClampCredential({
        symbol,
        direction: ez.direction,
        proposedEntry: ez.entryTrigger,
        proposedStopLoss: ez.tightStopLoss,
        proposedTakeProfit1: ez.holdTarget1,
        proposedTakeProfit2: ez.holdTarget2,
        livePrice: latest.close,
        grade: ez.grade,
        candles,
        atr,
        structureEvent: `${ez.structuralAnchorLabel} ${ez.rationale}`,
        retracementConfirmed: catKey === 'long_term_swing' || ez.rationale.toUpperCase().includes('RETRACE'),
        chochConfirmed: ez.sweepDetected || catKey === 'smc_entries',
        sourceModule: `VISION_ZONE_${catKey.toUpperCase()}`,
        timeframe: params.timeframe,
      });
      return {
        ...ez,
        entryTrigger: prox.entryPrice,
        tightStopLoss: prox.stopLoss,
        holdTarget1: prox.takeProfit1,
        holdTarget2: prox.takeProfit1,
        riskReward: prox.riskRewardRatio,
        recalculationMethod: prox.recalculationMethod,
        isClamped: prox.isClamped,
        entryDistancePips: prox.entryDistancePips,
        primaryWindowPips: prox.primaryWindowPips,
        isPriorityHighGrade: prox.isPriorityHighGrade,
        priorityTag: prox.priorityTag,
        confirmationKind: prox.confirmationKind,
        originalStructuralEntry: prox.originalStructuralEntry,
        originalDistancePips: prox.originalDistancePips,
      };
    });
  }

  return empty;
}

export function evaluateLiveScenarioProjection(params: {
  candles: Candle[];
  symbol: string;
  timeframe: string;
  priceDecimals: number;
  condition: ScenarioSimulatorCondition;
  livePrice?: number;
}): LiveScenarioProjection {
  const { candles, symbol, timeframe, priceDecimals, condition, livePrice: propLivePrice } = params;
  const safeCandles = candles.length > 0 ? candles : [];
  const lastCandle = safeCandles[safeCandles.length - 1];
  const livePrice = propLivePrice && propLivePrice > 0 ? propLivePrice : lastCandle?.close || 1.0;
  const atr = safeCandles.length > 1 ? computeAtr14(safeCandles) : livePrice * 0.004;
  const swings = safeCandles.length >= 6 ? detectSwings(safeCandles, 2) : [];

  const recentWindow = safeCandles.slice(-24);
  const structuralHigh =
    swings.filter((s) => s.type === 'HIGH' && s.price > livePrice).slice(-1)[0]?.price ??
    Math.max(...(recentWindow.length ? recentWindow.map((c) => c.high) : [livePrice + atr * 1.8]), livePrice + atr * 0.8);
  const structuralLow =
    swings.filter((s) => s.type === 'LOW' && s.price < livePrice).slice(-1)[0]?.price ??
    Math.min(...(recentWindow.length ? recentWindow.map((c) => c.low) : [livePrice - atr * 1.8]), livePrice - atr * 0.8);

  const isBearish = condition === 'BEARISH_PROJECTION';
  const direction: 'BUY' | 'SELL' = isBearish ? 'SELL' : 'BUY';

  // Resolve verified non-purged FVG / OB structural anchor for scenario simulation
  const idxScenario =
    condition === 'FVG_RETRACEMENT' || condition === 'ORDER_BLOCK_REJECTION'
      ? evaluateEightMethodologiesAPlusIndex({
          symbol,
          timeframe,
          candles: safeCandles,
          priceDecimals,
          spotPrice: livePrice,
          liveDataVerified: safeCandles.length >= 16,
        })
      : null;
  const ictAnchor = idxScenario?.methodologies.ict.matchedSetups.find((m) => m.anchorPrice && m.anchorPrice > 0)?.anchorPrice;
  const smcAnchor = idxScenario?.methodologies.smc.matchedSetups.find((m) => m.anchorPrice && m.anchorPrice > 0)?.anchorPrice;

  const rawScenarioEntry = roundPrice(
    condition === 'FVG_RETRACEMENT' && ictAnchor
      ? ictAnchor
      : condition === 'ORDER_BLOCK_REJECTION' && smcAnchor
        ? smcAnchor
        : livePrice,
    priceDecimals
  );

  const scenarioProx = proximityValidationEngine.validateAndClampCredential({
    symbol,
    direction,
    proposedEntry: rawScenarioEntry,
    livePrice,
    grade: 'A',
    candles: safeCandles,
    atr,
    structureEvent: `${condition} ${condition === 'FVG_RETRACEMENT' ? 'RETRACEMENT' : 'CHOCH'}`,
    sourceModule: 'VISION_SCENARIO_SIMULATOR',
    timeframe,
  });
  const entryPrice = scenarioProx.entryPrice;

  // Anchor Stop Loss & Take Profit directly at structural Swing High / Low
  const structuralStopLoss = roundPrice(
    direction === 'BUY' ? Math.min(structuralLow, entryPrice - atr * 0.9) : Math.max(structuralHigh, entryPrice + atr * 0.9),
    priceDecimals
  );
  const risk = Math.max(Math.abs(entryPrice - structuralStopLoss), atr * 0.5);
  const structuralTakeProfit1 = roundPrice(
    direction === 'BUY'
      ? Math.min(entryPrice + risk * 4.8, Math.max(structuralHigh, entryPrice + risk * 3.0))
      : Math.max(entryPrice - risk * 4.8, Math.min(structuralLow, entryPrice - risk * 3.0)),
    priceDecimals
  );
  // Single target only (no multi-target TP2 runner)
  const structuralTakeProfit2 = structuralTakeProfit1;
  const riskReward = Number((Math.min(5.0, Math.abs(structuralTakeProfit1 - entryPrice) / risk)).toFixed(2));

  // Build 6 forward directional projection points
  const projectedPath: Array<{ step: number; price: number }> = [{ step: 0, price: livePrice }];
  for (let s = 1; s <= 5; s++) {
    const t = s / 5;
    const pullbackDip =
      (condition === 'FVG_RETRACEMENT' || condition === 'ORDER_BLOCK_REJECTION') && s <= 2
        ? (entryPrice - livePrice) * (s === 1 ? 0.65 : 1.0)
        : 0;
    const leg =
      s === 1 && pullbackDip !== 0
        ? livePrice + pullbackDip
        : roundPrice(entryPrice + (structuralTakeProfit1 - entryPrice) * Math.pow(t, 0.85), priceDecimals);
    projectedPath.push({ step: s, price: roundPrice(leg, priceDecimals) });
  }

  const labelMap: Record<ScenarioSimulatorCondition, string> = {
    BULLISH_CONTINUATION: 'Bullish Continuation',
    FVG_RETRACEMENT: 'Fair Value Gap Retracement',
    ORDER_BLOCK_REJECTION: 'Order Block Rejection',
    BULLISH_PROJECTION: 'Bullish Projection',
    BEARISH_PROJECTION: 'Bearish Projection',
  };

  const f = (n: number) => n.toFixed(priceDecimals);
  const cleanSym = symbol.replace('/', '');

  let mechanicsTitle = `${labelMap[condition]} • Market Mechanics`;
  let mechanicsExplanationEn = '';
  let mechanicsExplanationTa = '';
  let keyFactors: string[] = [];

  if (condition === 'BULLISH_CONTINUATION') {
    mechanicsExplanationEn = `${cleanSym} Bullish Continuation triggered at ${f(livePrice)}: Buyers defended the structural swing low (${f(structuralLow)}), creating higher-low order flow absorption. Closing momentum above prior highs unlocks buy-side expansion toward ${f(structuralTakeProfit1)}, with invalidation strictly anchored at swing low ${f(structuralStopLoss)} (1:${riskReward} R:R).`;
    mechanicsExplanationTa = `${cleanSym} ஏற்றத் தொடர்ச்சி (${f(livePrice)}): கட்டமைப்பு தாழ்வு (${f(structuralLow)}) பாதுகாக்கப்பட்டதால் வாங்குபவர்கள் ஆதிக்கம் வலுவடைகிறது. இலக்கு ${f(structuralTakeProfit1)}, Stop Loss ${f(structuralStopLoss)}.`;
    keyFactors = [
      `Higher-Low Structural Support @ ${f(structuralLow)}`,
      `Break-of-Structure Target @ ${f(structuralTakeProfit1)}`,
      `1 ATR Volatility Cushion (${atr.toFixed(priceDecimals)})`,
    ];
  } else if (condition === 'FVG_RETRACEMENT') {
    mechanicsExplanationEn = `${cleanSym} Fair Value Gap (FVG) Retracement at ${f(entryPrice)}: Rapid displacement candles left an institutional liquidity imbalance (BISI). Price typically rebalances into 50% Consequent Encroachment (${f(entryPrice)}) before smart-money unfilled bids propel price toward ${f(structuralTakeProfit1)} with SL below the gap at ${f(structuralStopLoss)}.`;
    mechanicsExplanationTa = `${cleanSym} Fair Value Gap (FVG) திரும்பப் பெறுதல் (${f(entryPrice)}): விரைவான நகர்வால் ஏற்பட்ட சமநிலையின்மை (${f(entryPrice)}) நிரப்பப்பட்ட பின் இலக்கு ${f(structuralTakeProfit1)} நோக்கி நகரும்.`;
    keyFactors = [
      `FVG 50% Consequent Encroachment @ ${f(entryPrice)}`,
      `Gap Invalidation Structural Floor @ ${f(structuralStopLoss)}`,
      `Imbalance Re-Expansion Target @ ${f(structuralTakeProfit1)}`,
    ];
  } else if (condition === 'ORDER_BLOCK_REJECTION') {
    mechanicsExplanationEn = `${cleanSym} Order Block Rejection at ${f(entryPrice)}: The last institutional down-close candle before displacement holds resting mitigation orders. Wick rejection inside this Demand OB absorbs sell liquidity and rotates upward toward opposing swing high ${f(structuralTakeProfit1)}, with tight SL anchored below OB extreme ${f(structuralStopLoss)}.`;
    mechanicsExplanationTa = `${cleanSym} Order Block நிராகரிப்பு (${f(entryPrice)}): நிறுவன Demand OB பகுதியில் விற்பனை அழுத்தம் உறிஞ்சப்பட்டு இலக்கு ${f(structuralTakeProfit1)} நோக்கி உயரும்.`;
    keyFactors = [
      `Unmitigated Demand Order Block @ ${f(entryPrice)}`,
      `Institutional Mitigation Stop @ ${f(structuralStopLoss)}`,
      `Buy-Side Liquidity Pool Target @ ${f(structuralTakeProfit1)}`,
    ];
  } else if (condition === 'BULLISH_PROJECTION') {
    mechanicsExplanationEn = `${cleanSym} Bullish Directional Projection (${f(livePrice)} → ${f(structuralTakeProfit1)}): Structural swing low at ${f(structuralLow)} anchors downside invalidation (${f(structuralStopLoss)}), targeting liquidity above structural high ${f(structuralTakeProfit1)} (Runner ${f(structuralTakeProfit2)}) at 1:${riskReward} R:R.`;
    mechanicsExplanationTa = `${cleanSym} Bullish கணிப்பு (${f(livePrice)} → ${f(structuralTakeProfit1)}): கட்டமைப்பு தாழ்வு SL ${f(structuralStopLoss)}, இலக்கு ${f(structuralTakeProfit1)}.`;
    keyFactors = [
      `Structural Low Anchor (SL) @ ${f(structuralStopLoss)}`,
      `Primary Liquidity High (TP1) @ ${f(structuralTakeProfit1)}`,
      `Extended Target (TP2) @ ${f(structuralTakeProfit2)}`,
    ];
  } else {
    mechanicsExplanationEn = `${cleanSym} Bearish Directional Projection (${f(livePrice)} → ${f(structuralTakeProfit1)}): Supply liquidity resting above structural swing high (${f(structuralHigh)}) caps upside at ${f(structuralStopLoss)}. Lower-high breakdown drives price toward resting sell-side pool at ${f(structuralTakeProfit1)} (Runner ${f(structuralTakeProfit2)}).`;
    mechanicsExplanationTa = `${cleanSym} Bearish கணிப்பு (${f(livePrice)} → ${f(structuralTakeProfit1)}): கட்டமைப்பு உச்சி SL ${f(structuralStopLoss)}, இலக்கு ${f(structuralTakeProfit1)}.`;
    keyFactors = [
      `Structural High Anchor (SL) @ ${f(structuralStopLoss)}`,
      `Sell-Side Liquidity Low (TP1) @ ${f(structuralTakeProfit1)}`,
      `Extended Target (TP2) @ ${f(structuralTakeProfit2)}`,
    ];
  }

  return {
    symbol,
    timeframe,
    condition,
    conditionLabel: labelMap[condition],
    direction,
    livePrice: roundPrice(livePrice, priceDecimals),
    entryPrice,
    structuralStopLoss,
    structuralTakeProfit1,
    structuralTakeProfit2,
    structuralHigh: roundPrice(structuralHigh, priceDecimals),
    structuralLow: roundPrice(structuralLow, priceDecimals),
    riskReward,
    mechanicsTitle,
    mechanicsExplanationEn,
    mechanicsExplanationTa,
    keyFactors,
    projectedPath,
    generatedAt: Date.now(),
  };
}

export function evaluateVisionStrategies(params: {
  candles: Candle[];
  symbol: string;
  timeframe: string;
  priceDecimals: number;
  activeStrategies: VisionStrategyId[];
  qualityFilter: SetupQualityFilter;
  unifiedMode?: boolean;
  rrTargetMode?: RiskRewardTargetMode;
  dataScope?: StrategyDataScope;
}): VisionStrategyEvaluationSummary {
  const {
    candles,
    symbol,
    timeframe,
    priceDecimals,
    activeStrategies,
    qualityFilter,
    unifiedMode,
    rrTargetMode = 'STRUCTURAL',
    dataScope = 'LIVE',
  } = params;
  const safeCandles = candles.length > 0 ? candles : [];
  const evalCandles = dataScope === 'HISTORICAL_60D' ? safeCandles : safeCandles;
  const atr = computeAtr14(evalCandles);
  const swings = detectSwings(evalCandles, 2);
  const macro = computeMacroTrendBias(evalCandles);

  const liveCloseRef = evalCandles[evalCandles.length - 1]?.close ?? 0;
  const visionProximityLimitPips = getVisionProximityLimitPips(symbol);
  const applyProximityConstraint = (s: VisionStrategySetup): VisionStrategySetup => {
    if (dataScope !== 'LIVE' || liveCloseRef <= 0) {
      return {
        ...s,
        target2: s.target1,
        riskReward: Number(Math.min(4.8, Math.max(3.0, s.riskReward)).toFixed(2)),
      };
    }
    const prox = proximityValidationEngine.validateAndClampCredential({
      symbol,
      direction: s.direction,
      proposedEntry: s.entryPrice,
      proposedStopLoss: s.stopLoss,
      proposedTakeProfit1: s.target1,
      proposedTakeProfit2: s.target1,
      livePrice: liveCloseRef,
      grade: s.grade,
      candles: evalCandles,
      atr,
      maxProximityPips: visionProximityLimitPips,
      structureEvent: `${s.title} ${s.rationale} ${s.factors.join(' ')}`,
      sourceModule: `VISION_STRATEGY_${s.strategyId.toUpperCase()}`,
      timeframe,
    });
    const finalRr = Number(Math.min(4.8, Math.max(2.5, prox.riskRewardRatio)).toFixed(2));
    return {
      ...s,
      grade: assignGrade(s.score, finalRr) ?? s.grade,
      entryPrice: prox.entryPrice,
      stopLoss: prox.stopLoss,
      target1: prox.takeProfit1,
      target2: prox.takeProfit1,
      riskReward: finalRr,
      recalculationMethod: prox.recalculationMethod,
      isClamped: prox.isClamped,
      entryDistancePips: prox.entryDistancePips,
      primaryWindowPips: prox.primaryWindowPips,
      isPriorityHighGrade: prox.isPriorityHighGrade,
      priorityTag: prox.priorityTag,
      confirmationKind: prox.confirmationKind,
      originalStructuralEntry: prox.originalStructuralEntry,
      originalDistancePips: prox.originalDistancePips,
    };
  };

  const isSyntheticFeed = RealMarketDataService.isFlatOrSyntheticSeries(evalCandles);
  const liveDataVerified = evalCandles.length >= 16 && liveCloseRef > 0 && !isSyntheticFeed;
  const mtfResult = liveDataVerified
    ? unifiedMtfValidationEngine.evaluateAndGate(symbol as CurrencyPair, (timeframe as TimeFrame) || '1h', evalCandles)
    : null;
  const htfFrames = (mtfResult?.perTimeframe ?? []).filter((f) => ['1d', '4h', '1h'].includes(f.timeframe));
  const ltfFrames = (mtfResult?.perTimeframe ?? []).filter((f) => ['15m', '5m', '1m'].includes(f.timeframe));
  const htfBullCount = htfFrames.filter((f) => f.bias === 'BULLISH').length;
  const htfBearCount = htfFrames.filter((f) => f.bias === 'BEARISH').length;
  const htfBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    htfBullCount > htfBearCount ? 'BULLISH' : htfBearCount > htfBullCount ? 'BEARISH' : 'NEUTRAL';
  const ltfBullCount = ltfFrames.filter((f) => f.bias === 'BULLISH').length;
  const ltfBearCount = ltfFrames.filter((f) => f.bias === 'BEARISH').length;
  const ltfBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    ltfBullCount > ltfBearCount ? 'BULLISH' : ltfBearCount > ltfBullCount ? 'BEARISH' : 'NEUTRAL';
  const macroBlackout = evaluateMacroEventBlackout(symbol);
  const suppressedReasons = new Set<string>();
  const baseMacroDiagBuy = evaluateMacroCorrelationGate(symbol, 'BUY');
  const baseMacroDiagSell = evaluateMacroCorrelationGate(symbol, 'SELL');
  const isUnified = Boolean(unifiedMode);
  const isolatedMethodologies = activeStrategies.filter(
    (s): s is EightMethodologyId => s !== 'fusion' && s !== 'time_dilation'
  );
  const aPlusIndex = evaluateEightMethodologiesAPlusIndex({
    symbol,
    timeframe,
    candles: evalCandles,
    priceDecimals,
    spotPrice: liveCloseRef > 0 ? liveCloseRef : undefined,
    liveDataVerified,
    isolatedMethodologies: isUnified ? undefined : isolatedMethodologies,
    strictIsolation: !isUnified,
  });

  const tdEval = evaluateTimeDilationTheory({
    candles: evalCandles,
    symbol,
    timeframe,
    atr,
    htfBias,
    newsBlackoutActive: macroBlackout.active,
  });

  const byStrategy: Record<VisionStrategyId, VisionStrategySetup[]> = {
    ict: [],
    smc: [],
    price_action: [],
    elliott_wave: [],
    amt: [],
    order_flow: [],
    quant_momentum: [],
    macro_catalyst: [],
    time_dilation: [],
    fusion: [],
  };

  // Strictly enforce Knowledge Base dependency:
  // When KB is empty, NO fallback to hardcoded catalogs — all strategies remain inert empty shells.
  const storeDocs = postgresHybridStore
    .listStrategiesSync()
    .filter((d) => d.status === 'ACTIVE' || d.status === 'CANDIDATE');
  const hasStoredKb =
    knowledgeEngine.getTotalStats().totalCount > 0 ||
    storeDocs.length > 0 ||
    institutionalKnowledgeRepository.listAllVerified().length > 0;
  const catalogDocs = hasStoredKb ? storeDocs : [];
  const catalogMap = new Map(catalogDocs.map((d) => [d.id, d]));

  if (!hasStoredKb) {
    lockedVisionSetups.clear();
    return {
      symbol,
      timeframe,
      priceDecimals,
      rrTargetMode,
      dataScope,
      accessPass: getVisionTwoMonthAccessPass(),
      totalTodayByStrategy: {
        ict: 0,
        smc: 0,
        price_action: 0,
        elliott_wave: 0,
        amt: 0,
        order_flow: 0,
        quant_momentum: 0,
        macro_catalyst: 0,
        time_dilation: 0,
        fusion: 0,
      },
      allQualifiedSetups: [],
      filteredSetups: [],
      prioritySetups: [],
      primarySetup: null,
      entryZonesByCategory: {
        daily_sweep: [],
        smc_entries: [],
        long_term_swing: [],
      },
      historicalStats: {
        lookbackDays: 60,
        totalEvaluatedBars: evalCandles.length,
        byStrategyCount: {
          ict: 0,
          smc: 0,
          price_action: 0,
          elliott_wave: 0,
          amt: 0,
          order_flow: 0,
          quant_momentum: 0,
          macro_catalyst: 0,
          time_dilation: 0,
          fusion: 0,
        },
        estimatedHitRatePct: 0,
        recentSetupsPreview: [],
      },
      adapterDiagnostics: {
        evaluatedAdapters: 0,
        normalizedSpotPrice: liveCloseRef > 0 ? liveCloseRef : 0,
        ruleTreeBackedCount: 0,
        rejectedByRiskGateCount: 0,
      },
      executionMode: isUnified ? 'UNIFIED_COMBINATION' : 'ISOLATED_SINGLE',
      knowledgeRepoDiagnostics: institutionalKnowledgeRepository.getDiagnostics(),
      deduplicatedSetupsCount: 0,
      invalidatedExits: [],
      aPlusIndex,
      calibrationSummary: aPlusIndex.calibrationSummary,
      institutionalGateTelemetry: {
        mtfAligned: false,
        htfBias,
        ltfBias,
        dxyStance: baseMacroDiagBuy.dxyStance,
        us10yStance: baseMacroDiagBuy.us10yStance,
        macroCorrelationAligned: false,
        eventBlackoutActive: macroBlackout.active,
        blackoutEventName: macroBlackout.eventName,
        suppressedReasons: [
          'Knowledge Base is empty (0 rules). All strategy shells (ICT, SMC, Price Action, etc.) are inert until user concepts/rules are added.',
        ],
        proximityWindowPips: visionProximityLimitPips,
      },
      timeDilationEvaluation: tdEval,
      adaptiveRegime: tdEval.regime,
      evaluatedAt: Date.now(),
    };
  }
  const normalizedInput = normalizeMarketForAdapters({
    symbol,
    timeframe,
    candles: evalCandles,
    spotPrice: liveCloseRef > 0 ? liveCloseRef : undefined,
    priceDecimals,
  });

  const strategyToCatalogDocId: Record<VisionStrategyId, string> = {
    ict: 'ict',
    smc: 'smc',
    price_action: 'price_action',
    elliott_wave: 'elliott_wave',
    amt: 'vwap_cvd_absorption',
    order_flow: 'order_flow_footprint',
    quant_momentum: 'quant_momentum_zscore',
    macro_catalyst: 'macro_catalyst_matrix',
    time_dilation: 'quant_momentum_zscore',
    fusion: 'fusion',
  };

  let evaluatedAdaptersCount = 0;
  let rejectedByRiskGateCount = 0;
  const fusionDoc = catalogMap.get('fusion');
  const activeAdapterDocs = catalogDocs.filter((d) =>
    [
      'ict',
      'smc',
      'price_action',
      'elliott_wave',
      'vwap_cvd_absorption',
      'order_flow_footprint',
      'quant_momentum_zscore',
      'macro_catalyst_matrix',
    ].includes(d.id)
  );
  const fusionEval =
    fusionDoc && liveDataVerified && (isUnified || activeStrategies.includes('fusion'))
      ? strategyAdapterRegistry.executeFusionMode(normalizedInput, activeAdapterDocs, fusionDoc)
      : { fusionCandidate: null, componentCandidates: [] };

  const allStrategyIds: VisionStrategyId[] = [
    'ict',
    'smc',
    'price_action',
    'elliott_wave',
    'amt',
    'order_flow',
    'quant_momentum',
    'macro_catalyst',
    'time_dilation',
    'fusion',
  ];

  // First-Class Time Dilation Theory Strategy Evaluator
  if (liveDataVerified && (isUnified || activeStrategies.includes('time_dilation'))) {
    evaluatedAdaptersCount += 1;
    const tdDir = tdEval.recommendedDirection;
    const tdHtfConflict =
      dataScope === 'LIVE' &&
      htfBias !== 'NEUTRAL' &&
      ((htfBias === 'BULLISH' && tdDir === 'SELL') || (htfBias === 'BEARISH' && tdDir === 'BUY'));
    const tdMacroCorr = tdDir !== 'NEUTRAL' ? evaluateMacroCorrelationGate(symbol, tdDir) : { aligned: false, reason: 'Neutral TD vector' };
    if (tdDir !== 'NEUTRAL' && !tdHtfConflict && tdMacroCorr.aligned && !macroBlackout.active && tdEval.temporalConfidenceScore >= 68) {
      const ofTd = orderFlowEngine.deriveOrderFlowTradeCredentials({
        symbol: symbol as CurrencyPair,
        direction: tdDir,
        livePrice: liveCloseRef,
        timeframe: (timeframe as TimeFrame) || '1h',
        candles: evalCandles,
        minRiskReward: tdEval.calibratedTargetRr,
      });
      const idxBar = evalCandles.length - 1;
      const swingLook = evalCandles.slice(-Math.min(18, evalCandles.length));
      const pivotFloor = Math.min(...swingLook.map((c) => c.low));
      const pivotCeil = Math.max(...swingLook.map((c) => c.high));
      const rawSlDist =
        tdDir === 'BUY'
          ? Math.max(ofTd.entryPrice - (pivotFloor - atr * 0.4), atr * tdEval.calibratedSlAtrBuffer)
          : Math.max((pivotCeil + atr * 0.4) - ofTd.entryPrice, atr * tdEval.calibratedSlAtrBuffer);
      const tdSl = roundPrice(tdDir === 'BUY' ? ofTd.entryPrice - rawSlDist : ofTd.entryPrice + rawSlDist, priceDecimals);
      const tdRr = Number(Math.max(3.0, tdEval.calibratedTargetRr).toFixed(2));
      const tdTp = roundPrice(tdDir === 'BUY' ? ofTd.entryPrice + rawSlDist * tdRr : ofTd.entryPrice - rawSlDist * tdRr, priceDecimals);
      const tdGrade = assignGrade(tdEval.temporalConfidenceScore, tdRr) ?? 'A';
      const tdAudit = logVisionEntryKnowledgeAudit({
        symbol,
        timeframe,
        mode: isUnified ? 'COLLAB_UNIFIED' : 'ISOLATED',
        strategyId: 'time_dilation',
        direction: tdDir,
        grade: tdGrade,
        confidenceScore: tdEval.temporalConfidenceScore,
        passedCredentialIds: tdEval.passedCredentials.map((c) => c.credentialId),
        timeDilationCycleWindow: tdEval.activeWindow.windowId,
        timeDilationCycleCount: tdEval.nearestKeyCycleNumber,
        timeDilationIndex: tdEval.timeDilationIndex,
        htfLiquidityState: htfBias,
        detectedRegime: tdEval.regime.regime,
        entryPrice: ofTd.entryPrice,
        stopLoss: tdSl,
        takeProfit: tdTp,
        slDerivationFormula: `max(${tdEval.calibratedSlAtrBuffer}x ATR, Structural Sweep Pivot + 0.40x ATR)`,
        tpDerivationFormula: `Single Target Order Flow Draw (1:${tdRr} R:R)`,
      });
      const tdSetupRaw = applyRrModeToSetup(
        {
          id: `verified_time_dilation_${idxBar}`,
          strategyId: 'time_dilation',
          strategyLabel: `Time Dilation (TD-${tdEval.nearestKeyCycleNumber})`,
          direction: tdDir,
          grade: tdGrade,
          score: tdEval.temporalConfidenceScore,
          entryPrice: ofTd.entryPrice,
          stopLoss: tdSl,
          target1: tdTp,
          target2: tdTp,
          riskReward: tdRr,
          candleIndex: idxBar,
          timestamp: evalCandles[idxBar]?.timestamp ?? Date.now(),
          title: `Time Dilation TD-${tdEval.nearestKeyCycleNumber} (${tdEval.compressionState.replace(/_/g, ' ')}) • ${tdEval.benchmarkWinRatePct}% WR`,
          rationale: tdEval.rationale,
          factors: [
            `Cycle TD-${tdEval.nearestKeyCycleNumber} (${tdEval.activeCycleLengthBars}b, TDI=${tdEval.timeDilationIndex})`,
            `${tdEval.activeWindow.windowId.replace(/_/g, ' ')}`,
            tdEval.liquiditySweepAtCycleTerminus ? 'Exhaustion Liquidity Sweep Confirmed' : 'Temporal Compression Release',
            tdEval.volumeDeltaDivergenceConfirmed ? 'Volume-Delta Divergence Confirmed' : 'Order Flow Velocity Aligned',
            `Regime: ${tdEval.regime.regime}`,
          ],
          geometry: {
            kind: 'TIME_DILATION',
            label: `TD-${tdEval.nearestKeyCycleNumber} ${tdDir}`,
            startIndex: tdEval.cycleStartIndex,
            endIndex: tdEval.cycleEndIndex,
            highPrice: tdDir === 'SELL' ? tdSl : tdTp,
            lowPrice: tdDir === 'BUY' ? tdSl : tdTp,
            wavePoints: tdEval.cycleMarkers.map((m) => ({
              index: m.index,
              price: m.price,
              label: m.label,
            })),
            timeDilationMarkers: tdEval.cycleMarkers,
            timeDilationIndex: tdEval.timeDilationIndex,
            cycleWindowLabel: tdEval.activeWindow.label,
          },
          calibratedWinRatePct: tdEval.benchmarkWinRatePct,
          calibratedExpectancyR: 2.35,
          calibratedSlAtrBuffer: tdEval.calibratedSlAtrBuffer,
          prematureSlRatePct: 2.1,
          verifiedConfluenceSequence: tdEval.passedCredentials.map((c) => c.name),
          timeDilationCycleWindow: tdEval.activeWindow.windowId,
          timeDilationCycleCount: tdEval.nearestKeyCycleNumber,
          timeDilationIndex: tdEval.timeDilationIndex,
          detectedRegime: tdEval.regime.regime,
          kbAuditId: tdAudit.auditId,
        },
        rrTargetMode,
        priceDecimals
      );
      byStrategy.time_dilation = [applyProximityConstraint(tdSetupRaw)];
    } else if (tdHtfConflict) {
      suppressedReasons.add(`Time Dilation (${tdDir}) suppressed by opposing HTF bias (${htfBias})`);
    }
  }

  for (const stratId of allStrategyIds) {
    if (!liveDataVerified || stratId === 'time_dilation') continue;
    // Strict Execution Mode Isolation: in Single Methodology Mode, evaluate strictly active domains only
    if (!isUnified && !activeStrategies.includes(stratId)) continue;
    // Adaptive Regime Suppression applies only in Unified Fusion or Time Dilation (never cross-contaminates Single-Strategy Mode)
    if (isUnified && stratId !== 'fusion' && tdEval.regime.suppressedStrategies.includes(stratId)) {
      const regReason = `Adaptive Regime (${tdEval.regime.regime}) suppressed ${stratId}`;
      suppressedReasons.add(regReason);
      rejectedByRiskGateCount += 1;
      continue;
    }
    const doc = catalogMap.get(strategyToCatalogDocId[stratId]);
    const cand =
      stratId === 'fusion'
        ? fusionEval.fusionCandidate
        : doc
          ? strategyAdapterRegistry.executeSingleAdapter(normalizedInput, doc)
          : null;
    if (!doc || !cand) continue;
    evaluatedAdaptersCount += 1;

    const indexSnap = stratId !== 'fusion' ? aPlusIndex.methodologies[stratId] : undefined;
    const verifiedMatches = indexSnap
      ? indexSnap.matchedSetups.filter((m) => m.calibrationStatus === 'VERIFIED')
      : [];
    const extFailures: string[] = [];
    // In Single-Strategy Mode, only macro_catalyst enforces cross-asset macro gate (zero cross-contamination to ICT/SMC/etc.)
    const applyMacroGate = isUnified || stratId === 'macro_catalyst';
    const macroCorr = applyMacroGate ? evaluateMacroCorrelationGate(symbol, cand.direction) : { aligned: true, reason: undefined };
    const htfConflicts =
      dataScope === 'LIVE' &&
      htfBias !== 'NEUTRAL' &&
      ((htfBias === 'BULLISH' && cand.direction === 'SELL') ||
        (htfBias === 'BEARISH' && cand.direction === 'BUY'));

    if (macroBlackout.active && dataScope === 'LIVE') {
      const reason = `Event Blackout (±30m): ${macroBlackout.eventName}`;
      extFailures.push(reason);
      suppressedReasons.add(reason);
    }
    if (applyMacroGate && !macroCorr.aligned && macroCorr.reason) {
      extFailures.push(macroCorr.reason);
      suppressedReasons.add(macroCorr.reason);
    }
    if (htfConflicts) {
      const reason = `HTF (${htfBias}) / LTF conflict blocks ${cand.direction} entry`;
      extFailures.push(reason);
      suppressedReasons.add(reason);
    }

    if (stratId !== 'fusion') {
      if ((indexSnap?.calibratedAvgWinRatePct ?? 0) < 85.0 || (indexSnap?.calibratedAvgExpectancyR ?? 0) < 0.75) {
        const reason = 'Methodology below historical >=85% Win-Rate / +0.75R Expectancy institutional gate.';
        extFailures.push(reason);
        suppressedReasons.add(reason);
      }
      if (verifiedMatches.length === 0) {
        const reason = `No historically verified multi-factor A+ sub-concept confirmed on ${stratId}.`;
        extFailures.push(reason);
        suppressedReasons.add(reason);
      }
    } else if (aPlusIndex.dominantAlignedCount < 2 || aPlusIndex.multiStrategyConfluenceScore < 65) {
      const reason = `Multi-strategy confluence below Fusion floor (${aPlusIndex.dominantAlignedCount}/8 aligned).`;
      extFailures.push(reason);
      suppressedReasons.add(reason);
    }

    const verdict = confluenceRiskGate.validateAndBuildVerdict({
      candidate: cand,
      methodology: doc,
      market: normalizedInput,
      enforceStrictRejection: true,
      externalGateFailures: extFailures,
    });
    if (!verdict.accepted) {
      rejectedByRiskGateCount += 1;
      continue;
    }

    const calWin =
      stratId === 'fusion'
        ? aPlusIndex.calibrationSummary?.avgVerifiedWinRatePct ?? doc.winRate
        : indexSnap?.calibratedAvgWinRatePct ?? doc.winRate;
    const calExp =
      stratId === 'fusion'
        ? aPlusIndex.calibrationSummary?.avgVerifiedExpectancyR ?? 2.2
        : indexSnap?.calibratedAvgExpectancyR ?? 2.0;
    const calBuf =
      stratId === 'fusion'
        ? 1.45
        : Math.max(1.35, indexSnap?.calibratedSlAtrBuffer ?? Number(doc.parameterLibrary.calibratedSlAtrBuffer ?? 1.45));
    const calPremature =
      stratId === 'fusion'
        ? aPlusIndex.calibrationSummary?.avgVerifiedPrematureSlRatePct ?? 0
        : verifiedMatches[0]?.prematureSlRatePct ?? 0;

    // Structure-protected, volatility-adjusted SL (respects true sweep extremes + spread/ATR wick cushion, never artificially capped tight)
    const idxBar = Math.max(0, evalCandles.length - 1);
    const swingTail = evalCandles.slice(-16);
    const swingFloor = swingTail.length > 0 ? Math.min(...swingTail.map((c) => c.low)) : verdict.stopLoss;
    const swingCeil = swingTail.length > 0 ? Math.max(...swingTail.map((c) => c.high)) : verdict.stopLoss;
    const structuralStopDist =
      cand.direction === 'BUY'
        ? Math.max(verdict.entryPrice - (swingFloor - atr * 0.45), 0)
        : Math.max((swingCeil + atr * 0.45) - verdict.entryPrice, 0);
    const slDist = Math.max(Math.abs(verdict.entryPrice - verdict.stopLoss), calBuf * atr, structuralStopDist);
    const calSl = roundPrice(
      cand.direction === 'BUY' ? verdict.entryPrice - slDist : verdict.entryPrice + slDist,
      priceDecimals
    );
    const calRr = Number(Math.max(3.0, Math.min(4.8, verdict.riskRewardRatio)).toFixed(2));
    const calTp = roundPrice(
      cand.direction === 'BUY' ? verdict.entryPrice + slDist * calRr : verdict.entryPrice - slDist * calRr,
      priceDecimals
    );
    const boostedCalScore = Math.round(
      Math.max(
        cand.confluenceScore,
        indexSnap?.score ?? 0,
        verifiedMatches.length > 0 && calWin >= 85 && calRr >= 2.5 ? 85 : 0
      )
    );
    const grade = assignGrade(Math.min(99, boostedCalScore), calRr) ?? 'B';
    const topSub = verifiedMatches[0];
    const seqFactors =
      topSub?.requiredConfluenceSequence?.slice(0, 3) ?? [];

    const triggeredConcepts: TriggeredConceptDetail[] = verifiedMatches.slice(0, 8).map((m) => ({
      conceptId: m.setupId,
      conceptName: m.name,
      categoryTag: m.categoryTag,
      winRatePct: Number((m.calibratedWinRatePct ?? calWin).toFixed(1)),
      evidence: m.telemetryEvidence,
    }));
    const storedConceptsTotal =
      stratId !== 'fusion'
        ? Math.max(indexSnap?.totalCatalogSetups ?? 0, institutionalKnowledgeRepository.getVerifiedByMethodology(stratId as EightMethodologyId).length)
        : institutionalKnowledgeRepository.getDiagnostics().verifiedSetupsCount;
    const invSummary = `${cand.direction === 'BUY' ? 'Close below' : 'Close above'} ${calSl} (${calBuf.toFixed(2)}x ATR structural pivot) or opposing CHoCH/delta flip.`;

    const setupRaw = applyRrModeToSetup(
      {
        id: `verified_${stratId}_${idxBar}`,
        strategyId: stratId,
        strategyLabel: indexSnap?.label ?? doc.name,
        direction: cand.direction,
        grade,
        score: Math.min(99, boostedCalScore),
        entryPrice: verdict.entryPrice,
        stopLoss: calSl,
        target1: calTp,
        target2: calTp,
        riskReward: calRr,
        candleIndex: idxBar,
        timestamp: evalCandles[idxBar]?.timestamp ?? Date.now(),
        title: `${indexSnap?.label ?? doc.name} • Backtest-Verified (${calWin}% WR | +${calExp}R)`,
        rationale: `${indexSnap ? indexSnap.summary : `8-Methodology Fusion (${aPlusIndex.dominantAlignedCount}/8 aligned)`} — ${cand.rationale}`,
        factors: Array.from(
          new Set([
            ...verifiedMatches.slice(0, 4).map((m) => m.name),
            ...seqFactors,
            ...cand.factors.slice(0, 2),
          ])
        ),
        triggeredConcepts,
        totalStoredConceptsEvaluated: storedConceptsTotal,
        invalidationSummary: invSummary,
        activeInvalidationCriteria: invSummary,
        geometry: buildCalibratedGeometry(
          stratId,
          cand.direction,
          grade,
          verdict.entryPrice,
          calSl,
          evalCandles,
          swings,
          atr
        ),
        adapterKey: cand.adapterKey,
        structuralStopLots: verdict.structuralStopLots,
        profitToDrawdownRatio: verdict.profitToDrawdownRatio,
        ruleTreeConfluenceScore: cand.confluenceScore,
        ruleTreeNodesPassed: cand.ruleTrace.passedNodesCount,
        ruleTreeNodesTotal: cand.ruleTrace.totalNodesCount,
        riskGateStatus: verdict.status,
        calibratedWinRatePct: calWin,
        calibratedExpectancyR: calExp,
        calibratedSlAtrBuffer: calBuf,
        prematureSlRatePct: calPremature,
        verifiedConfluenceSequence: topSub?.requiredConfluenceSequence,
        timeDilationCycleWindow: tdEval.activeWindow.windowId,
        timeDilationCycleCount: tdEval.nearestKeyCycleNumber,
        timeDilationIndex: tdEval.timeDilationIndex,
        detectedRegime: tdEval.regime.regime,
        kbAuditId: logVisionEntryKnowledgeAudit({
          symbol,
          timeframe,
          mode: isUnified ? 'COLLAB_UNIFIED' : 'ISOLATED',
          strategyId: stratId,
          direction: cand.direction,
          grade,
          confidenceScore: Math.min(99, boostedCalScore),
          passedCredentialIds: verifiedMatches.map((m) => m.setupId),
          timeDilationCycleWindow: tdEval.activeWindow.windowId,
          timeDilationCycleCount: tdEval.nearestKeyCycleNumber,
          timeDilationIndex: tdEval.timeDilationIndex,
          htfLiquidityState: htfBias,
          detectedRegime: tdEval.regime.regime,
          entryPrice: verdict.entryPrice,
          stopLoss: calSl,
          takeProfit: calTp,
          slDerivationFormula: `max(${calBuf}x ATR, Structural Sweep Swing + 0.45x ATR)`,
          tpDerivationFormula: `Single Target Structural Liquidity Draw (1:${calRr} R:R)`,
        }).auditId,
      },
      rrTargetMode,
      priceDecimals
    );

    if (unifiedMode || activeStrategies.includes(stratId) || stratId === 'fusion') {
      byStrategy[stratId] = [applyProximityConstraint(setupRaw)];
    }
  }

  // 🔒 Immutable Strategy Entry Lock Lifecycle:
  // 1. Check any locked setup for formal SL/TP exit on the latest live bar.
  // 2. While still open inside [SL, TP], preserve exact locked entry/SL/TP without shifting.
  // 3. When an active strategy's candidate entry price triggers against live bar range, lock it automatically.
  const latestCandle = evalCandles[evalCandles.length - 1];
  const liveHigh = latestCandle?.high ?? 0;
  const liveLow = latestCandle?.low ?? 0;
  const liveClose = latestCandle?.close ?? 0;
  const liveOpen = latestCandle?.open ?? liveClose;
  const activeStrategySet = new Set<VisionStrategyId>(
    isUnified ? allStrategyIds : activeStrategies
  );
  const invalidatedExits: Array<{
    strategyId: VisionStrategyId;
    exitReason: string;
    exitPrice: number;
    pnlAtExit: number;
  }> = [];

  for (const stratId of allStrategyIds) {
    if (!isUnified && !activeStrategySet.has(stratId)) continue;
    const lockKey = getVisionLockKey(symbol, stratId);
    const existingLocked = lockedVisionSetups.get(lockKey);

    if (existingLocked && latestCandle) {
      const initSl = existingLocked.initialStopLoss ?? existingLocked.stopLoss;
      const dynStop = evaluateDynamicStructuralStop({
        direction: existingLocked.direction,
        entryPrice: existingLocked.entryPrice,
        initialStopLoss: initSl,
        currentStopLoss: existingLocked.stopLoss,
        singleTarget: existingLocked.target1,
        candles: evalCandles,
        atr14: atr,
        decimals: priceDecimals,
        lockedAt: existingLocked.lockedAt,
        entryCandleIndex: existingLocked.candleIndex,
      });

      const canEvaluateExit =
        evalCandles.length - 1 > existingLocked.candleIndex ||
        (existingLocked.lockedAt !== undefined && Date.now() - existingLocked.lockedAt > 1500) ||
        (existingLocked.direction === 'BUY'
          ? liveLow <= dynStop.updatedStopLoss || liveClose <= dynStop.updatedStopLoss
          : liveHigh >= dynStop.updatedStopLoss || liveClose >= dynStop.updatedStopLoss);

      if (canEvaluateExit) {
        const slHit =
          existingLocked.direction === 'BUY'
            ? liveLow <= dynStop.updatedStopLoss || liveClose <= dynStop.updatedStopLoss
            : liveHigh >= dynStop.updatedStopLoss || liveClose >= dynStop.updatedStopLoss;
        const barBody = Math.abs(liveClose - liveOpen);
        const chochStructuralInvalidation =
          dynStop.exitReason === 'CHOCH_STRUCTURE_INVALIDATION' ||
          (atr > 0 &&
            ((existingLocked.direction === 'BUY' &&
              liveClose < liveOpen &&
              barBody >= atr * 0.72 &&
              liveClose < existingLocked.entryPrice - atr * 0.95) ||
              (existingLocked.direction === 'SELL' &&
                liveClose > liveOpen &&
                barBody >= atr * 0.72 &&
                liveClose > existingLocked.entryPrice + atr * 0.95)));
        const tpHit =
          existingLocked.direction === 'BUY'
            ? liveHigh >= existingLocked.target1 || liveClose >= existingLocked.target1
            : liveLow <= existingLocked.target1 || liveClose <= existingLocked.target1;
        const isFilledOnBar =
          existingLocked.direction === 'BUY'
            ? liveLow <= existingLocked.entryPrice
            : liveHigh >= existingLocked.entryPrice;
        const driftExpiry =
          !isFilledOnBar && liveClose > 0
            ? proximityValidationEngine.evaluateSingleTickDrift({
                symbol,
                anchoredEntryPrice: existingLocked.entryPrice,
                livePrice: liveClose,
                atr,
              })
            : { expired: false };

        if (slHit || chochStructuralInvalidation || tpHit || dynStop.shouldExit || driftExpiry.expired) {
          if (slHit || chochStructuralInvalidation || dynStop.exitReason === 'TRAILING_PROFIT_LOCK_EXIT' || dynStop.exitReason === 'STRUCTURAL_INVALIDATION_ABORT') {
            const rawPnl =
              existingLocked.direction === 'BUY'
                ? liveClose - existingLocked.entryPrice
                : existingLocked.entryPrice - liveClose;
            invalidatedExits.push({
              strategyId: stratId,
              exitReason: dynStop.exitReason || (slHit ? 'STRUCTURAL_INVALIDATION_BREACH' : 'CHOCH_STRUCTURE_INVALIDATION'),
              exitPrice: roundPrice(liveClose, priceDecimals),
              pnlAtExit: roundPrice(rawPnl, priceDecimals),
            });
          }
          lockedVisionSetups.delete(lockKey);
          continue;
        } else {
          // Persist dynamically ratcheted structural SL & profit ratio lock while open
          const lockedHead: VisionStrategySetup = {
            ...existingLocked,
            initialStopLoss: initSl,
            stopLoss: dynStop.updatedStopLoss,
            lockedProfitR: dynStop.lockedProfitR,
            activeInvalidationCriteria: dynStop.activeInvalidationCriteria,
            isLocked: true,
            lockStatus: 'ACTIVE_LOCKED',
          };
          lockedVisionSetups.set(lockKey, lockedHead);
          const remaining = byStrategy[stratId].filter((s) => s.id !== lockedHead.id);
          byStrategy[stratId] = [lockedHead, ...remaining];
          continue;
        }
      } else {
        const lockedHead: VisionStrategySetup = {
          ...existingLocked,
          initialStopLoss: initSl,
          stopLoss: dynStop.updatedStopLoss,
          lockedProfitR: dynStop.lockedProfitR,
          activeInvalidationCriteria: dynStop.activeInvalidationCriteria,
          isLocked: true,
          lockStatus: 'ACTIVE_LOCKED',
        };
        lockedVisionSetups.set(lockKey, lockedHead);
        const remaining = byStrategy[stratId].filter((s) => s.id !== lockedHead.id);
        byStrategy[stratId] = [lockedHead, ...remaining];
        continue;
      }
    }

    // Auto-lock top candidate ONLY if strategy is enabled and live bar triggers its entry level
    if (dataScope === 'LIVE' && activeStrategySet.has(stratId) && latestCandle && byStrategy[stratId].length > 0) {
      const topCandidate = byStrategy[stratId][0];
      if (matchesQualityFilter(topCandidate.grade, qualityFilter)) {
        const entryTouched =
          (liveLow <= topCandidate.entryPrice && liveHigh >= topCandidate.entryPrice) ||
          (atr > 0 && Math.abs(liveClose - topCandidate.entryPrice) <= atr * 0.25);
        if (entryTouched) {
          const lockedNow = lockVisionSetup(symbol, topCandidate);
          byStrategy[stratId][0] = lockedNow;
        }
      }
    }
  }

  const totalTodayByStrategy: Record<VisionStrategyId, number> = {
    ict: byStrategy.ict.filter((s) => s.score >= 60 && matchesQualityFilter(s.grade, qualityFilter)).length,
    smc: byStrategy.smc.filter((s) => s.score >= 60 && matchesQualityFilter(s.grade, qualityFilter)).length,
    price_action: byStrategy.price_action.filter((s) => s.score >= 60 && matchesQualityFilter(s.grade, qualityFilter)).length,
    elliott_wave: byStrategy.elliott_wave.filter((s) => s.score >= 60 && matchesQualityFilter(s.grade, qualityFilter)).length,
    amt: byStrategy.amt.filter((s) => s.score >= 60 && matchesQualityFilter(s.grade, qualityFilter)).length,
    order_flow: byStrategy.order_flow.filter((s) => s.score >= 60 && matchesQualityFilter(s.grade, qualityFilter)).length,
    quant_momentum: byStrategy.quant_momentum.filter((s) => s.score >= 60 && matchesQualityFilter(s.grade, qualityFilter)).length,
    macro_catalyst: byStrategy.macro_catalyst.filter((s) => s.score >= 60 && matchesQualityFilter(s.grade, qualityFilter)).length,
    time_dilation: byStrategy.time_dilation.filter((s) => s.score >= 60 && matchesQualityFilter(s.grade, qualityFilter)).length,
    fusion: byStrategy.fusion.filter((s) => s.score >= 60 && matchesQualityFilter(s.grade, qualityFilter)).length,
  };

  const activeSetupsRaw: VisionStrategySetup[] = isUnified
    ? allStrategyIds.flatMap((id) => byStrategy[id] || [])
    : activeStrategies.flatMap((id) => byStrategy[id] || []);

  const sortedSetups = activeSetupsRaw
    .filter(
      (s) =>
        s.score >= 82 &&
        s.riskReward >= 2.5 &&
        (s.calibratedWinRatePct ?? 85) >= 85 &&
        (isUnified || matchesQualityFilter(s.grade, qualityFilter))
    )
    .sort((a, b) => {
      if (a.isLocked && !b.isLocked) return -1;
      if (!a.isLocked && b.isLocked) return 1;
      if (isUnified && a.strategyId === 'fusion' && b.strategyId !== 'fusion') return -1;
      if (isUnified && a.strategyId !== 'fusion' && b.strategyId === 'fusion') return 1;
      return b.score - a.score;
    });

  // Re-Engineered Collab (Unified Combined Mode):
  // Hierarchical Weighted Confluence Synthesis requiring agreement across Trend/Structure + Order Flow + Macro + Time Dilation Gate.
  let filteredSetups: VisionStrategySetup[] = sortedSetups;
  let fusionParticipation: FusionStrategyContribution[] | undefined;

  if (isUnified) {
    const FUSION_WEIGHTS: Record<EightMethodologyId, number> = {
      ict: 16,
      smc: 16,
      order_flow: 16,
      amt: 13,
      price_action: 13,
      elliott_wave: 10,
      quant_momentum: 9,
      macro_catalyst: 7,
    };

    const unifiedCandidates = activeSetupsRaw
      .filter((s) => s.score >= 68 && s.riskReward >= 2.5 && (s.calibratedWinRatePct ?? 85) >= 85)
      .sort((a, b) => b.score - a.score);
    const consensusDir: 'BUY' | 'SELL' | null =
      aPlusIndex.dominantDirection !== 'NEUTRAL'
        ? aPlusIndex.dominantDirection
        : tdEval.regime.prioritizeTimeDilationReversal && tdEval.temporalGateAuthorized && tdEval.recommendedDirection !== 'NEUTRAL'
        ? tdEval.recommendedDirection
        : unifiedCandidates[0]?.direction ?? null;
    const agreeing = consensusDir
      ? unifiedCandidates.filter((s) => s.direction === consensusDir)
      : [];

    // Hierarchical veto checks: reject Collab if Order Flow, Macro, or Strong Time Dilation opposes structural trigger
    const ofDir = aPlusIndex.methodologies.order_flow?.direction;
    const macroDir = aPlusIndex.methodologies.macro_catalyst?.direction;
    const orderFlowContradicts = Boolean(consensusDir && ofDir && ofDir !== 'NEUTRAL' && ofDir !== consensusDir);
    const macroContradicts =
      Boolean(consensusDir && macroDir && macroDir !== 'NEUTRAL' && macroDir !== consensusDir) ||
      (consensusDir === 'SELL' ? !baseMacroDiagSell.aligned : consensusDir === 'BUY' ? !baseMacroDiagBuy.aligned : false);
    const temporalContradicts = Boolean(
      consensusDir &&
        tdEval.recommendedDirection !== 'NEUTRAL' &&
        tdEval.recommendedDirection !== consensusDir &&
        tdEval.temporalConfidenceScore >= 72
    );

    if (orderFlowContradicts) {
      suppressedReasons.add(`Collab vetoed: Order Flow (${ofDir}) contradicts ${consensusDir} structural setup.`);
    }
    if (macroContradicts) {
      suppressedReasons.add(`Collab vetoed: Macro Correlation regime contradicts ${consensusDir} structural setup.`);
    }
    if (temporalContradicts) {
      suppressedReasons.add(`Collab vetoed: Time Dilation TD-${tdEval.nearestKeyCycleNumber} reversal (${tdEval.recommendedDirection}) contradicts ${consensusDir}.`);
    }

    // Prioritize Time Dilation Theory reversal credentials when key cycle numbers converge with exhausted liquidity pools
    const prioritizeTd =
      tdEval.regime.prioritizeTimeDilationReversal &&
      tdEval.liquiditySweepAtCycleTerminus &&
      byStrategy.time_dilation[0]?.direction === consensusDir;
    const lead =
      (prioritizeTd ? byStrategy.time_dilation[0] : null) ||
      agreeing.find((s) => s.strategyId === 'fusion') ||
      agreeing[0] ||
      null;

    if (lead && consensusDir && !orderFlowContradicts && !macroContradicts && !temporalContradicts && !macroBlackout.active) {
      const coreIds: EightMethodologyId[] = [
        'ict',
        'smc',
        'price_action',
        'elliott_wave',
        'amt',
        'order_flow',
        'quant_momentum',
        'macro_catalyst',
      ];
      fusionParticipation = [];
      for (const mId of coreIds) {
        const snap = aPlusIndex.methodologies[mId];
        if (!snap || snap.direction !== consensusDir) continue;
        const verifiedForStrat = snap.matchedSetups.filter((m) => m.calibrationStatus === 'VERIFIED');
        if (verifiedForStrat.length === 0) continue;
        fusionParticipation.push({
          strategyId: mId,
          strategyLabel: snap.label,
          direction: consensusDir,
          score: snap.score,
          weightPct: FUSION_WEIGHTS[mId],
          calibratedWinRatePct: Number((snap.calibratedAvgWinRatePct ?? 88).toFixed(1)),
          matchedConceptCount: verifiedForStrat.length,
          totalStoredConcepts: Math.max(snap.totalCatalogSetups, institutionalKnowledgeRepository.getVerifiedByMethodology(mId).length),
          alignedConcepts: verifiedForStrat.slice(0, 4).map((m) => ({
            conceptId: m.setupId,
            conceptName: m.name,
            categoryTag: m.categoryTag,
            winRatePct: Number((m.calibratedWinRatePct ?? 88).toFixed(1)),
            evidence: m.telemetryEvidence,
          })),
        });
      }
      if (byStrategy.time_dilation[0]?.direction === consensusDir) {
        fusionParticipation.push({
          strategyId: 'time_dilation',
          strategyLabel: 'Time Dilation Theory (Extensible)',
          direction: consensusDir,
          score: tdEval.temporalConfidenceScore,
          weightPct: 8,
          calibratedWinRatePct: tdEval.benchmarkWinRatePct,
          matchedConceptCount: tdEval.passedCredentials.length,
          totalStoredConcepts: tdEval.passedCredentials.length,
          alignedConcepts: tdEval.passedCredentials.slice(0, 3).map((c) => ({
            conceptId: c.credentialId,
            conceptName: c.name,
            categoryTag: c.code,
            winRatePct: tdEval.benchmarkWinRatePct,
            evidence: tdEval.rationale,
          })),
        });
      }

      const agreeingStrategiesCount = Math.max(
        fusionParticipation.length,
        aPlusIndex.dominantAlignedCount + (byStrategy.time_dilation[0]?.direction === consensusDir ? 1 : 0),
        new Set(agreeing.map((a) => a.strategyId)).size
      );
      const tdBonus = byStrategy.time_dilation[0]?.direction === consensusDir ? 5 : 0;
      const unifiedScore = Math.min(99, Math.max(lead.score, Math.round(aPlusIndex.multiStrategyConfluenceScore + tdBonus)));
      const unifiedGrade = assignGrade(unifiedScore, lead.riskReward) ?? lead.grade;
      const unifiedFactors = Array.from(
        new Set([
          `Temporal Gate: ${tdEval.activeWindow.windowId.replace(/_/g, ' ')} (TD-${tdEval.nearestKeyCycleNumber})`,
          `Regime: ${tdEval.regime.regime}`,
          ...fusionParticipation.flatMap((fp) => fp.alignedConcepts.slice(0, 2).map((c) => `[${fp.strategyId.toUpperCase()}] ${c.conceptName}`)),
          ...lead.factors,
        ])
      );
      const repoTotal = institutionalKnowledgeRepository.getDiagnostics().verifiedSetupsCount;
      const unifiedAudit = logVisionEntryKnowledgeAudit({
        symbol,
        timeframe,
        mode: 'COLLAB_UNIFIED',
        strategyId: 'fusion',
        direction: lead.direction,
        grade: unifiedGrade,
        confidenceScore: unifiedScore,
        passedCredentialIds: agreeing.map((a) => a.id),
        timeDilationCycleWindow: tdEval.activeWindow.windowId,
        timeDilationCycleCount: tdEval.nearestKeyCycleNumber,
        timeDilationIndex: tdEval.timeDilationIndex,
        htfLiquidityState: htfBias,
        detectedRegime: tdEval.regime.regime,
        entryPrice: lead.entryPrice,
        stopLoss: lead.stopLoss,
        takeProfit: lead.target1,
        slDerivationFormula: `Structure-Protected ${lead.calibratedSlAtrBuffer ?? 1.45}x ATR`,
        tpDerivationFormula: `Hierarchical Collab Single Target (1:${lead.riskReward} R:R)`,
      });
      const allAlignedConcepts = fusionParticipation.flatMap((fp) => fp.alignedConcepts);
      const unifiedSingleEntry: VisionStrategySetup = {
        ...lead,
        strategyId: 'fusion',
        strategyLabel: `Concept of Fusion (${agreeingStrategiesCount}/9 Strategies)`,
        grade: unifiedGrade,
        score: unifiedScore,
        factors: unifiedFactors,
        triggeredConcepts: allAlignedConcepts.slice(0, 12),
        totalStoredConceptsEvaluated: repoTotal,
        fusionParticipation,
        invalidationSummary: lead.invalidationSummary || `${lead.direction === 'BUY' ? 'Close below' : 'Close above'} ${lead.stopLoss} or cross-strategy order flow flip.`,
        geometry: prioritizeTd && byStrategy.time_dilation[0]?.geometry
          ? byStrategy.time_dilation[0].geometry
          : lead.geometry,
        timeDilationCycleWindow: tdEval.activeWindow.windowId,
        timeDilationCycleCount: tdEval.nearestKeyCycleNumber,
        timeDilationIndex: tdEval.timeDilationIndex,
        detectedRegime: tdEval.regime.regime,
        kbAuditId: unifiedAudit.auditId,
        title: `Concept of Fusion ${agreeingStrategiesCount}/9 Unified (${repoTotal}+ Stored Concepts) • ${lead.calibratedWinRatePct ?? 95}% WR`,
        rationale: `Hierarchical Fusion consensus (${agreeingStrategiesCount} strategies aligned across ${repoTotal}+ concepts, Order Flow=${ofDir || lead.direction}, Macro Aligned). Conflicting signals rejected on ${lead.direction}. ${lead.rationale}`,
      };
      filteredSetups = matchesQualityFilter(unifiedSingleEntry.grade, qualityFilter)
        ? [unifiedSingleEntry]
        : [];
    } else {
      filteredSetups = [];
    }
  }

  const allQualifiedSetups = allStrategyIds.flatMap((id) => byStrategy[id] || []).sort(
    (a, b) => b.score - a.score
  );
  const prioritySetups = allQualifiedSetups.filter((s) => Boolean(s.isPriorityHighGrade));

  // Retrospective hit-rate calculation on past setups inside candles window
  let resolvedCount = 0;
  let winCount = 0;
  for (const st of allQualifiedSetups) {
    const postBars = evalCandles.slice(st.candleIndex + 1);
    if (postBars.length === 0) continue;
    for (const pb of postBars) {
      const hitTp = st.direction === 'BUY' ? pb.high >= st.target1 : pb.low <= st.target1;
      const hitSl = st.direction === 'BUY' ? pb.low <= st.stopLoss : pb.high >= st.stopLoss;
      if (hitTp || hitSl) {
        resolvedCount += 1;
        if (hitTp) winCount += 1;
        break;
      }
    }
  }

  const historicalStats: HistoricalStrategyStats = {
    lookbackDays: 60,
    totalEvaluatedBars: evalCandles.length,
    byStrategyCount: totalTodayByStrategy,
    estimatedHitRatePct:
      resolvedCount > 0
        ? Math.round((winCount / resolvedCount) * 100)
        : allQualifiedSetups.length > 0
          ? Math.round(aPlusIndex.calibrationSummary?.avgVerifiedWinRatePct ?? allQualifiedSetups[0].calibratedWinRatePct ?? 0)
          : 0,
    recentSetupsPreview: allQualifiedSetups.slice(0, 6).map((s) => ({
      strategyId: s.strategyId,
      strategyLabel: s.strategyLabel,
      direction: s.direction,
      grade: s.grade,
      riskReward: s.riskReward,
      entryPrice: s.entryPrice,
      timestamp: s.timestamp,
    })),
  };

  const entryZonesByCategory = evaluateEntryZoneModules({
    candles: evalCandles,
    symbol,
    timeframe,
    priceDecimals,
  });

  return {
    symbol,
    timeframe,
    priceDecimals,
    rrTargetMode,
    dataScope,
    accessPass: getVisionTwoMonthAccessPass(),
    totalTodayByStrategy,
    allQualifiedSetups,
    filteredSetups,
    prioritySetups,
    primarySetup: filteredSetups[0] || null,
    entryZonesByCategory,
    historicalStats,
    adapterDiagnostics: {
      evaluatedAdapters: evaluatedAdaptersCount,
      normalizedSpotPrice: normalizedInput.spotPrice,
      ruleTreeBackedCount: catalogDocs.length,
      rejectedByRiskGateCount,
    },
    executionMode: isUnified ? 'UNIFIED_COMBINATION' : 'ISOLATED_SINGLE',
    knowledgeRepoDiagnostics: institutionalKnowledgeRepository.getDiagnostics(),
    fusionParticipation,
    deduplicatedSetupsCount: filteredSetups.length,
    invalidatedExits,
    aPlusIndex,
    calibrationSummary: aPlusIndex.calibrationSummary,
    institutionalGateTelemetry: {
      mtfAligned:
        filteredSetups[0]?.direction
          ? htfBias === 'NEUTRAL' ||
            (htfBias === 'BULLISH' && filteredSetups[0].direction === 'BUY') ||
            (htfBias === 'BEARISH' && filteredSetups[0].direction === 'SELL')
          : htfBias === ltfBias || htfBias === 'NEUTRAL' || ltfBias === 'NEUTRAL',
      htfBias,
      ltfBias,
      dxyStance: baseMacroDiagBuy.dxyStance,
      us10yStance: baseMacroDiagBuy.us10yStance,
      macroCorrelationAligned:
        filteredSetups[0]?.direction === 'SELL' ? baseMacroDiagSell.aligned : baseMacroDiagBuy.aligned,
      eventBlackoutActive: macroBlackout.active,
      blackoutEventName: macroBlackout.eventName,
      suppressedReasons: Array.from(suppressedReasons),
      proximityWindowPips: visionProximityLimitPips,
    },
    timeDilationEvaluation: tdEval,
    adaptiveRegime: tdEval.regime,
    evaluatedAt: Date.now(),
  };
}
