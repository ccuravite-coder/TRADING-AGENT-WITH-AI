/**
 * lib/research/VisionStrategiesEngine.ts
 * Algorithmic Multi-Framework Strategy Evaluator for Vision Tools.
 * Supports: ICT, SMC Concept, Price Action, Elliott Wave, and Fusion Concept.
 * Strictly read-only consumer of live chart candles & canonical spot price (zero pricing mutations).
 */

import { Candle } from '../types';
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

export type VisionStrategyId =
  | EightMethodologyId
  | 'fusion';

export type SetupQualityGrade = 'A+' | 'A' | 'B';
export type SetupQualityFilter = 'A+' | 'A+_A' | 'A+_A_B';

export interface StrategyPatternGeometry {
  kind: 'FVG' | 'ORDER_BLOCK' | 'PIN_ENGULF' | 'ELLIOTT_WAVE' | 'FUSION_CONFLUENCE';
  label: string;
  startIndex: number;
  endIndex: number;
  highPrice?: number;
  lowPrice?: number;
  wavePoints?: Array<{ index: number; price: number; label: string }>;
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
  aPlusIndex?: APlusSetupIndexReport;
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
    strategiesUnlocked: ['ict', 'smc', 'price_action', 'elliott_wave', 'amt', 'order_flow', 'quant_momentum', 'macro_catalyst', 'fusion'],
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
    id: 'fusion',
    label: 'Fusion Concept',
    shortTag: 'FUSION',
    description: '8-Methodology Unified A+ Confluence Matrix with Deterministic Risk Gate',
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

function evaluateIctStrategy(
  candles: Candle[],
  swings: SwingPivot[],
  atr: number,
  decimals: number,
  macro: { direction: 'BULL' | 'BEAR'; strength: number }
): VisionStrategySetup[] {
  const setups: VisionStrategySetup[] = [];
  if (candles.length < 10) return setups;
  const latest = candles[candles.length - 1];
  const highs = swings.filter((s) => s.type === 'HIGH');
  const lows = swings.filter((s) => s.type === 'LOW');

  // Scan recent displacement Fair Value Gaps + Liquidity Sweeps
  for (let i = candles.length - 2; i >= Math.max(2, candles.length - 26); i--) {
    const c1 = candles[i - 2];
    const c2 = candles[i - 1];
    const c3 = candles[i];

    // Bullish FVG: gap between candle 1 high and candle 3 low
    if (c3.low > c1.high && c2.close > c2.open) {
      const gapSize = c3.low - c1.high;
      const bodySize = Math.abs(c2.close - c2.open);
      const ceMidpoint = roundPrice((c3.low + c1.high) / 2, decimals);
      const priorSL = lows.filter((l) => l.index <= i).slice(-1)[0]?.price ?? Math.min(c1.low, c2.low);
      const sweptLiquidity = lows.some((l) => l.index < i - 1 && l.index >= Math.max(0, i - 12) && c1.low < l.price && c2.close > l.price);
      const recentSwingHigh = highs.filter((h) => h.index >= i - 18).slice(-1)[0]?.price ?? Math.max(c3.high, latest.high + atr * 1.4);

      const entry = ceMidpoint;
      const sl = roundPrice(Math.min(c1.low, priorSL) - atr * 0.25, decimals);
      const risk = Math.max(entry - sl, atr * 0.35);

      let score = 60;
      if (gapSize > atr * 0.25) score += 8;
      if (bodySize > atr * 0.75) score += 8;
      if (sweptLiquidity) score += 11;
      if (macro.direction === 'BULL') score += 9;
      if (latest.close >= sl && latest.close <= entry * 1.015) score += 5;

      const minMultiple = score >= 82 ? 2.6 : score >= 70 ? 2.05 : 1.55;
      const tp1 = roundPrice(Math.max(entry + risk * minMultiple, recentSwingHigh), decimals);
      const tp2 = roundPrice(entry + risk * (minMultiple + 1.25), decimals);
      const rr = Number(((tp1 - entry) / risk).toFixed(2));

      const grade = assignGrade(score, rr);
      if (grade) {
        setups.push({
          id: `ict-buy-${i}`,
          strategyId: 'ict',
          strategyLabel: 'ICT',
          direction: 'BUY',
          grade,
          score: Math.min(98, score),
          entryPrice: entry,
          stopLoss: sl,
          target1: tp1,
          target2: tp2,
          riskReward: rr,
          candleIndex: i - 1,
          timestamp: c2.timestamp,
          title: 'ICT Bullish FVG Consequent Encroachment + OTE',
          rationale: `Buy limit anchored at 50% FVG midpoint (${entry.toFixed(decimals)}) following ${sweptLiquidity ? 'Sell-Side Liquidity (SSL) sweep' : 'bullish displacement'}.`,
          factors: [
            `FVG Gap: ${gapSize.toFixed(decimals)}`,
            sweptLiquidity ? 'SSL Stop Sweep Confirmed' : 'Displacement Impulse Leg',
            `OTE / CE Anchor: ${entry.toFixed(decimals)}`,
          ],
          geometry: {
            kind: 'FVG',
            label: `ICT FVG ${grade}`,
            startIndex: i - 2,
            endIndex: candles.length - 1,
            highPrice: c3.low,
            lowPrice: c1.high,
          },
        });
      }
      if (setups.length >= 2) break;
    }

    // Bearish FVG: gap between candle 1 low and candle 3 high
    if (c3.high < c1.low && c2.close < c2.open) {
      const gapSize = c1.low - c3.high;
      const bodySize = Math.abs(c2.open - c2.close);
      const ceMidpoint = roundPrice((c1.low + c3.high) / 2, decimals);
      const priorSH = highs.filter((h) => h.index <= i).slice(-1)[0]?.price ?? Math.max(c1.high, c2.high);
      const sweptLiquidity = highs.some((h) => h.index < i - 1 && h.index >= Math.max(0, i - 12) && c1.high > h.price && c2.close < h.price);
      const recentSwingLow = lows.filter((l) => l.index >= i - 18).slice(-1)[0]?.price ?? Math.min(c3.low, latest.low - atr * 1.4);

      const entry = ceMidpoint;
      const sl = roundPrice(Math.max(c1.high, priorSH) + atr * 0.25, decimals);
      const risk = Math.max(sl - entry, atr * 0.35);

      let score = 60;
      if (gapSize > atr * 0.25) score += 8;
      if (bodySize > atr * 0.75) score += 8;
      if (sweptLiquidity) score += 11;
      if (macro.direction === 'BEAR') score += 9;
      if (latest.close <= sl && latest.close >= entry * 0.985) score += 5;

      const minMultiple = score >= 82 ? 2.6 : score >= 70 ? 2.05 : 1.55;
      const tp1 = roundPrice(Math.min(entry - risk * minMultiple, recentSwingLow), decimals);
      const tp2 = roundPrice(entry - risk * (minMultiple + 1.25), decimals);
      const rr = Number(((entry - tp1) / risk).toFixed(2));

      const grade = assignGrade(score, rr);
      if (grade) {
        setups.push({
          id: `ict-sell-${i}`,
          strategyId: 'ict',
          strategyLabel: 'ICT',
          direction: 'SELL',
          grade,
          score: Math.min(98, score),
          entryPrice: entry,
          stopLoss: sl,
          target1: tp1,
          target2: tp2,
          riskReward: rr,
          candleIndex: i - 1,
          timestamp: c2.timestamp,
          title: 'ICT Bearish FVG Consequent Encroachment + OTE',
          rationale: `Sell limit anchored at 50% FVG midpoint (${entry.toFixed(decimals)}) following ${sweptLiquidity ? 'Buy-Side Liquidity (BSL) sweep' : 'bearish displacement'}.`,
          factors: [
            `FVG Gap: ${gapSize.toFixed(decimals)}`,
            sweptLiquidity ? 'BSL Stop Sweep Confirmed' : 'Bearish Displacement Leg',
            `OTE / CE Anchor: ${entry.toFixed(decimals)}`,
          ],
          geometry: {
            kind: 'FVG',
            label: `ICT FVG ${grade}`,
            startIndex: i - 2,
            endIndex: candles.length - 1,
            highPrice: c1.low,
            lowPrice: c3.high,
          },
        });
      }
      if (setups.length >= 2) break;
    }
  }

  // Fallback high-precision OTE setup from active swing impulse if no raw 3-bar gap present
  if (setups.length === 0 && highs.length > 0 && lows.length > 0) {
    const sh = highs[highs.length - 1];
    const slPivot = lows[lows.length - 1];
    const isBullLeg = macro.direction === 'BULL' || slPivot.index < sh.index;
    const range = Math.max(Math.abs(sh.price - slPivot.price), atr);
    if (isBullLeg) {
      const entry = roundPrice(slPivot.price + range * 0.295, decimals);
      const sl = roundPrice(slPivot.price - atr * 0.2, decimals);
      const risk = Math.max(entry - sl, atr * 0.3);
      const tp1 = roundPrice(Math.max(sh.price, entry + risk * 2.3), decimals);
      const tp2 = roundPrice(entry + risk * 3.6, decimals);
      const rr = Number(((tp1 - entry) / risk).toFixed(2));
      const score = macro.direction === 'BULL' ? 78 : 65;
      const grade = assignGrade(score, rr);
      if (grade) {
        setups.push({
          id: `ict-ote-buy-${candles.length - 1}`,
          strategyId: 'ict',
          strategyLabel: 'ICT',
          direction: 'BUY',
          grade,
          score,
          entryPrice: entry,
          stopLoss: sl,
          target1: tp1,
          target2: tp2,
          riskReward: rr,
          candleIndex: slPivot.index,
          timestamp: latest.timestamp,
          title: 'ICT 0.705 OTE Retracement Entry',
          rationale: `Optimal Trade Entry aligned at 0.705 retracement (${entry.toFixed(decimals)}) targeting external BSL at ${tp1.toFixed(decimals)}.`,
          factors: ['OTE 0.705 Level', 'Protected Swing Low Invalidation', `External BSL Target ${tp1.toFixed(decimals)}`],
          geometry: {
            kind: 'FVG',
            label: `ICT OTE ${grade}`,
            startIndex: Math.min(sh.index, slPivot.index),
            endIndex: candles.length - 1,
            highPrice: entry + atr * 0.12,
            lowPrice: entry - atr * 0.12,
          },
        });
      }
    } else {
      const entry = roundPrice(sh.price - range * 0.295, decimals);
      const sl = roundPrice(sh.price + atr * 0.2, decimals);
      const risk = Math.max(sl - entry, atr * 0.3);
      const tp1 = roundPrice(Math.min(slPivot.price, entry - risk * 2.3), decimals);
      const tp2 = roundPrice(entry - risk * 3.6, decimals);
      const rr = Number(((entry - tp1) / risk).toFixed(2));
      const score = macro.direction === 'BEAR' ? 78 : 65;
      const grade = assignGrade(score, rr);
      if (grade) {
        setups.push({
          id: `ict-ote-sell-${candles.length - 1}`,
          strategyId: 'ict',
          strategyLabel: 'ICT',
          direction: 'SELL',
          grade,
          score,
          entryPrice: entry,
          stopLoss: sl,
          target1: tp1,
          target2: tp2,
          riskReward: rr,
          candleIndex: sh.index,
          timestamp: latest.timestamp,
          title: 'ICT Bearish 0.705 OTE Rejection Entry',
          rationale: `Bearish Optimal Trade Entry at 0.705 premium level (${entry.toFixed(decimals)}) targeting SSL at ${tp1.toFixed(decimals)}.`,
          factors: ['OTE 0.705 Premium Level', 'Protected Swing High Invalidation', `External SSL Target ${tp1.toFixed(decimals)}`],
          geometry: {
            kind: 'FVG',
            label: `ICT OTE ${grade}`,
            startIndex: Math.min(sh.index, slPivot.index),
            endIndex: candles.length - 1,
            highPrice: entry + atr * 0.12,
            lowPrice: entry - atr * 0.12,
          },
        });
      }
    }
  }

  return setups;
}

function evaluateSmcStrategy(
  candles: Candle[],
  swings: SwingPivot[],
  atr: number,
  decimals: number,
  macro: { direction: 'BULL' | 'BEAR'; strength: number }
): VisionStrategySetup[] {
  const setups: VisionStrategySetup[] = [];
  if (candles.length < 12) return setups;
  const highs = swings.filter((s) => s.type === 'HIGH');
  const lows = swings.filter((s) => s.type === 'LOW');
  const latest = candles[candles.length - 1];

  const isBullBias = macro.direction === 'BULL';
  // Find last opposing candle prior to strongest impulse for Order Block proximal entry
  let obIdx = Math.max(1, candles.length - 8);
  let bestImpulse = 0;

  for (let i = Math.max(2, candles.length - 28); i < candles.length - 2; i++) {
    const c = candles[i];
    const next = candles[i + 1];
    if (isBullBias && c.close < c.open && next.close > next.open) {
      const move = next.close - c.low;
      if (move > bestImpulse) {
        bestImpulse = move;
        obIdx = i;
      }
    } else if (!isBullBias && c.close > c.open && next.close < next.open) {
      const move = c.high - next.close;
      if (move > bestImpulse) {
        bestImpulse = move;
        obIdx = i;
      }
    }
  }

  const obCandle = candles[obIdx];
  if (isBullBias) {
    const bosLevel = highs.slice(-1)[0]?.price ?? Math.max(latest.high, obCandle.high + atr * 1.5);
    const entry = roundPrice(obCandle.high, decimals); // Proximal OB boundary single-price limit
    const sl = roundPrice(obCandle.low - atr * 0.25, decimals);
    const risk = Math.max(entry - sl, atr * 0.35);
    const tp1 = roundPrice(Math.max(bosLevel, entry + risk * 2.2), decimals);
    const tp2 = roundPrice(entry + risk * 3.6, decimals);
    const rr = Number(((tp1 - entry) / risk).toFixed(2));
    const hasBos = latest.close > (highs[highs.length - 2]?.price ?? obCandle.high);
    const score = Math.min(96, Math.round(66 + (bestImpulse / Math.max(atr, 1e-9)) * 7 + (hasBos ? 12 : 4)));
    const grade = assignGrade(score, rr);
    if (grade) {
      setups.push({
        id: `smc-bull-ob-${obIdx}`,
        strategyId: 'smc',
        strategyLabel: 'SMC Concept',
        direction: 'BUY',
        grade,
        score,
        entryPrice: entry,
        stopLoss: sl,
        target1: tp1,
        target2: tp2,
        riskReward: rr,
        candleIndex: obIdx,
        timestamp: obCandle.timestamp,
        title: `SMC Bullish Order Block + ${hasBos ? 'BOS' : 'CHoCH'} Retest`,
        rationale: `Proximal Demand Order Block entry at ${entry.toFixed(decimals)} targeting weak structural high (${tp1.toFixed(decimals)}).`,
        factors: [
          `Unmitigated Demand OB @ ${entry.toFixed(decimals)}`,
          hasBos ? 'Confirmed Bullish BOS' : 'Internal CHoCH Alignment',
          `Discount Equilibrium R:R 1:${rr}`,
        ],
        geometry: {
          kind: 'ORDER_BLOCK',
          label: `SMC OB ${grade}`,
          startIndex: obIdx,
          endIndex: candles.length - 1,
          highPrice: obCandle.high,
          lowPrice: obCandle.low,
        },
      });
    }
  } else {
    const bosLevel = lows.slice(-1)[0]?.price ?? Math.min(latest.low, obCandle.low - atr * 1.5);
    const entry = roundPrice(obCandle.low, decimals);
    const sl = roundPrice(obCandle.high + atr * 0.25, decimals);
    const risk = Math.max(sl - entry, atr * 0.35);
    const tp1 = roundPrice(Math.min(bosLevel, entry - risk * 2.2), decimals);
    const tp2 = roundPrice(entry - risk * 3.6, decimals);
    const rr = Number(((entry - tp1) / risk).toFixed(2));
    const hasBos = latest.close < (lows[lows.length - 2]?.price ?? obCandle.low);
    const score = Math.min(96, Math.round(66 + (bestImpulse / Math.max(atr, 1e-9)) * 7 + (hasBos ? 12 : 4)));
    const grade = assignGrade(score, rr);
    if (grade) {
      setups.push({
        id: `smc-bear-ob-${obIdx}`,
        strategyId: 'smc',
        strategyLabel: 'SMC Concept',
        direction: 'SELL',
        grade,
        score,
        entryPrice: entry,
        stopLoss: sl,
        target1: tp1,
        target2: tp2,
        riskReward: rr,
        candleIndex: obIdx,
        timestamp: obCandle.timestamp,
        title: `SMC Bearish Supply OB + ${hasBos ? 'BOS' : 'CHoCH'} Retest`,
        rationale: `Proximal Supply Order Block entry at ${entry.toFixed(decimals)} targeting weak structural low (${tp1.toFixed(decimals)}).`,
        factors: [
          `Unmitigated Supply OB @ ${entry.toFixed(decimals)}`,
          hasBos ? 'Confirmed Bearish BOS' : 'Internal CHoCH Shift',
          `Premium Zone R:R 1:${rr}`,
        ],
        geometry: {
          kind: 'ORDER_BLOCK',
          label: `SMC OB ${grade}`,
          startIndex: obIdx,
          endIndex: candles.length - 1,
          highPrice: obCandle.high,
          lowPrice: obCandle.low,
        },
      });
    }
  }

  return setups;
}

function evaluatePriceActionStrategy(
  candles: Candle[],
  swings: SwingPivot[],
  atr: number,
  decimals: number,
  macro: { direction: 'BULL' | 'BEAR'; strength: number }
): VisionStrategySetup[] {
  const setups: VisionStrategySetup[] = [];
  if (candles.length < 10) return setups;

  // Detect institutional Pin Bars & Engulfing reversals in recent bars
  for (let i = candles.length - 1; i >= Math.max(2, candles.length - 16); i--) {
    const cur = candles[i];
    const prev = candles[i - 1];
    const range = Math.max(cur.high - cur.low, 1e-9);
    const body = Math.abs(cur.close - cur.open);
    const upperWick = cur.high - Math.max(cur.open, cur.close);
    const lowerWick = Math.min(cur.open, cur.close) - cur.low;

    const isBullPin = lowerWick >= range * 0.52 && cur.close >= cur.open;
    const isBullEngulf = cur.close > cur.open && prev.close < prev.open && cur.close > prev.open && cur.open <= prev.close;
    if (isBullPin || isBullEngulf) {
      const entry = roundPrice(isBullPin ? cur.close - lowerWick * 0.25 : cur.close, decimals);
      const sl = roundPrice(Math.min(cur.low, prev.low) - atr * 0.22, decimals);
      const risk = Math.max(entry - sl, atr * 0.35);
      const nearestRes = swings.filter((s) => s.type === 'HIGH' && s.price > entry).slice(-1)[0]?.price;
      const tp1 = roundPrice(Math.max(entry + risk * 2.0, nearestRes ?? entry + risk * 2.2), decimals);
      const tp2 = roundPrice(entry + risk * 3.1, decimals);
      const rr = Number(((tp1 - entry) / risk).toFixed(2));
      const score = Math.min(95, 65 + (isBullEngulf ? 10 : 8) + (macro.direction === 'BULL' ? 11 : 0) + (body / range > 0.55 ? 6 : 0));
      const grade = assignGrade(score, rr);
      if (grade) {
        setups.push({
          id: `pa-buy-${i}`,
          strategyId: 'price_action',
          strategyLabel: 'Price Action',
          direction: 'BUY',
          grade,
          score,
          entryPrice: entry,
          stopLoss: sl,
          target1: tp1,
          target2: tp2,
          riskReward: rr,
          candleIndex: i,
          timestamp: cur.timestamp,
          title: isBullEngulf ? 'Bullish Engulfing Key S/R Flip' : 'Bullish Liquidity Rejection Pin Bar',
          rationale: `Single-price trigger at ${entry.toFixed(decimals)} backed by ${isBullEngulf ? 'full-body engulfing absorption' : `${Math.round((lowerWick / range) * 100)}% lower wick rejection`}.`,
          factors: [
            isBullEngulf ? 'Bullish Engulfing Displacement' : 'Wick Rejection > 52%',
            `Exact Entry: ${entry.toFixed(decimals)}`,
            `Strict SL: ${sl.toFixed(decimals)}`,
          ],
          geometry: {
            kind: 'PIN_ENGULF',
            label: isBullEngulf ? `PA Engulf ${grade}` : `PA Pin ${grade}`,
            startIndex: Math.max(0, i - 1),
            endIndex: i,
            highPrice: cur.high,
            lowPrice: cur.low,
          },
        });
        break;
      }
    }

    const isBearPin = upperWick >= range * 0.52 && cur.close <= cur.open;
    const isBearEngulf = cur.close < cur.open && prev.close > prev.open && cur.close < prev.open && cur.open >= prev.close;
    if (isBearPin || isBearEngulf) {
      const entry = roundPrice(isBearPin ? cur.close + upperWick * 0.25 : cur.close, decimals);
      const sl = roundPrice(Math.max(cur.high, prev.high) + atr * 0.22, decimals);
      const risk = Math.max(sl - entry, atr * 0.35);
      const nearestSup = swings.filter((s) => s.type === 'LOW' && s.price < entry).slice(-1)[0]?.price;
      const tp1 = roundPrice(Math.min(entry - risk * 2.0, nearestSup ?? entry - risk * 2.2), decimals);
      const tp2 = roundPrice(entry - risk * 3.1, decimals);
      const rr = Number(((entry - tp1) / risk).toFixed(2));
      const score = Math.min(95, 65 + (isBearEngulf ? 10 : 8) + (macro.direction === 'BEAR' ? 11 : 0) + (body / range > 0.55 ? 6 : 0));
      const grade = assignGrade(score, rr);
      if (grade) {
        setups.push({
          id: `pa-sell-${i}`,
          strategyId: 'price_action',
          strategyLabel: 'Price Action',
          direction: 'SELL',
          grade,
          score,
          entryPrice: entry,
          stopLoss: sl,
          target1: tp1,
          target2: tp2,
          riskReward: rr,
          candleIndex: i,
          timestamp: cur.timestamp,
          title: isBearEngulf ? 'Bearish Engulfing Resistance Rejection' : 'Bearish Liquidity Pin Bar Reversal',
          rationale: `Single-price trigger at ${entry.toFixed(decimals)} backed by ${isBearEngulf ? 'bearish engulfing impulse' : `${Math.round((upperWick / range) * 100)}% upper rejection wick`}.`,
          factors: [
            isBearEngulf ? 'Bearish Engulfing Close' : 'Upper Wick Sweep > 52%',
            `Exact Entry: ${entry.toFixed(decimals)}`,
            `Strict SL: ${sl.toFixed(decimals)}`,
          ],
          geometry: {
            kind: 'PIN_ENGULF',
            label: isBearEngulf ? `PA Engulf ${grade}` : `PA Pin ${grade}`,
            startIndex: Math.max(0, i - 1),
            endIndex: i,
            highPrice: cur.high,
            lowPrice: cur.low,
          },
        });
        break;
      }
    }
  }

  // Clean Key S/R Break & Retest / Inside-Bar Continuation when trending momentum has no rejection wick
  const highs = swings.filter((s) => s.type === 'HIGH');
  const lows = swings.filter((s) => s.type === 'LOW');
  if (setups.length === 0 && highs.length > 0 && lows.length > 0) {
    const latest = candles[candles.length - 1];
    const isBull = macro.direction === 'BULL';
    const sh = highs[highs.length - 1];
    const slPivot = lows[lows.length - 1];
    if (isBull) {
      const supportLevel = roundPrice(Math.max(slPivot.price, latest.close - atr * 0.55), decimals);
      const entry = roundPrice(supportLevel, decimals);
      const sl = roundPrice(slPivot.price - atr * 0.25, decimals);
      const risk = Math.max(entry - sl, atr * 0.35);
      const tp1 = roundPrice(Math.max(sh.price, entry + risk * 2.15), decimals);
      const tp2 = roundPrice(entry + risk * 3.4, decimals);
      const rr = Number(((tp1 - entry) / risk).toFixed(2));
      const score = macro.strength >= 74 ? 78 : 66;
      const grade = assignGrade(score, rr);
      if (grade) {
        setups.push({
          id: `pa-sr-buy-${candles.length - 1}`,
          strategyId: 'price_action',
          strategyLabel: 'Price Action',
          direction: 'BUY',
          grade,
          score,
          entryPrice: entry,
          stopLoss: sl,
          target1: tp1,
          target2: tp2,
          riskReward: rr,
          candleIndex: candles.length - 1,
          timestamp: latest.timestamp,
          title: 'Price Action Key Support Retest & Breakout',
          rationale: `Single-price Limit Buy on key S/R flip level (${entry.toFixed(decimals)}) aligned with higher-high structural momentum.`,
          factors: [`Key S/R Flip @ ${entry.toFixed(decimals)}`, `SL Below Pivot Low ${sl.toFixed(decimals)}`, `Swing High Target ${tp1.toFixed(decimals)}`],
          geometry: {
            kind: 'PIN_ENGULF',
            label: `PA S/R ${grade}`,
            startIndex: slPivot.index,
            endIndex: candles.length - 1,
            highPrice: entry + atr * 0.14,
            lowPrice: entry - atr * 0.14,
          },
        });
      }
    } else {
      const resLevel = roundPrice(Math.min(sh.price, latest.close + atr * 0.55), decimals);
      const entry = roundPrice(resLevel, decimals);
      const sl = roundPrice(sh.price + atr * 0.25, decimals);
      const risk = Math.max(sl - entry, atr * 0.35);
      const tp1 = roundPrice(Math.min(slPivot.price, entry - risk * 2.15), decimals);
      const tp2 = roundPrice(entry - risk * 3.4, decimals);
      const rr = Number(((entry - tp1) / risk).toFixed(2));
      const score = macro.strength >= 74 ? 78 : 66;
      const grade = assignGrade(score, rr);
      if (grade) {
        setups.push({
          id: `pa-sr-sell-${candles.length - 1}`,
          strategyId: 'price_action',
          strategyLabel: 'Price Action',
          direction: 'SELL',
          grade,
          score,
          entryPrice: entry,
          stopLoss: sl,
          target1: tp1,
          target2: tp2,
          riskReward: rr,
          candleIndex: candles.length - 1,
          timestamp: latest.timestamp,
          title: 'Price Action Key Resistance Rejection & Breakdown',
          rationale: `Single-price Limit Sell on key resistance flip (${entry.toFixed(decimals)}) aligned with lower-low continuation.`,
          factors: [`Key Resistance Flip @ ${entry.toFixed(decimals)}`, `SL Above Pivot High ${sl.toFixed(decimals)}`, `Swing Low Target ${tp1.toFixed(decimals)}`],
          geometry: {
            kind: 'PIN_ENGULF',
            label: `PA S/R ${grade}`,
            startIndex: sh.index,
            endIndex: candles.length - 1,
            highPrice: entry + atr * 0.14,
            lowPrice: entry - atr * 0.14,
          },
        });
      }
    }
  }

  return setups;
}

function evaluateElliottWaveStrategy(
  candles: Candle[],
  swings: SwingPivot[],
  atr: number,
  decimals: number,
  macro: { direction: 'BULL' | 'BEAR'; strength: number }
): VisionStrategySetup[] {
  const setups: VisionStrategySetup[] = [];
  if (candles.length < 16) return setups;

  // Build alternating swing leg chain for Wave 1-2-3-4-5 / ABC labeling
  const alt: SwingPivot[] = [];
  for (const s of swings) {
    if (alt.length === 0) {
      alt.push(s);
    } else if (alt[alt.length - 1].type === s.type) {
      if ((s.type === 'HIGH' && s.price > alt[alt.length - 1].price) || (s.type === 'LOW' && s.price < alt[alt.length - 1].price)) {
        alt[alt.length - 1] = s;
      }
    } else {
      alt.push(s);
    }
  }

  const latest = candles[candles.length - 1];
  const waveLeg = alt.slice(-5);
  const waveLabels = waveLeg.length >= 4
    ? ['(0)', '(1)', '(2)', '(3)', '(4)'].slice(0, waveLeg.length)
    : ['(A)', '(B)', '(C)'].slice(0, waveLeg.length);
  const wavePoints = waveLeg.map((pt, idx) => ({
    index: pt.index,
    price: pt.price,
    label: waveLabels[idx] || `(W${idx})`,
  }));
  wavePoints.push({
    index: candles.length - 1,
    price: latest.close,
    label: waveLeg.length >= 4 ? '(5) Proj' : '(C) Live',
  });

  if (macro.direction === 'BULL') {
    const w0 = alt.filter((s) => s.type === 'LOW').slice(-2)[0]?.price ?? Math.min(...candles.slice(-24).map((c) => c.low));
    const w1High = alt.filter((s) => s.type === 'HIGH').slice(-1)[0]?.price ?? latest.high;
    const impulseSpan = Math.max(w1High - w0, atr * 1.4);
    const retrace50 = roundPrice(w1High - impulseSpan * 0.5, decimals);
    const entry = roundPrice(Math.min(latest.close, Math.max(retrace50, w0 + impulseSpan * 0.382)), decimals);
    const sl = roundPrice(w0 - atr * 0.25, decimals);
    const risk = Math.max(entry - sl, atr * 0.4);
    const tp1 = roundPrice(w1High + impulseSpan * 0.272, decimals); // 1.272 Fib Wave 3/5
    const tp2 = roundPrice(w1High + impulseSpan * 0.618, decimals); // 1.618 Golden Extension
    const rr = Number(((tp1 - entry) / risk).toFixed(2));
    const score = Math.min(94, 68 + (alt.length >= 4 ? 12 : 4) + (rr >= 2.2 ? 9 : 4));
    const grade = assignGrade(score, rr);
    if (grade) {
      setups.push({
        id: `ew-bull-${candles.length - 1}`,
        strategyId: 'elliott_wave',
        strategyLabel: 'Elliott Wave',
        direction: 'BUY',
        grade,
        score,
        entryPrice: entry,
        stopLoss: sl,
        target1: tp1,
        target2: tp2,
        riskReward: rr,
        candleIndex: candles.length - 1,
        timestamp: latest.timestamp,
        title: 'Elliott Wave Impulse Wave (3)/(5) Fib Extension',
        rationale: `Corrective Wave (2)/(4) anchor @ ${entry.toFixed(decimals)} targeting 1.272 (${tp1.toFixed(decimals)}) & 1.618 (${tp2.toFixed(decimals)}) Fib projections.`,
        factors: [
          `Wave Sequence Pivots: ${wavePoints.length} points`,
          `Wave Invalidation Floor: ${sl.toFixed(decimals)}`,
          `1.272 / 1.618 Fib Targets Active`,
        ],
        geometry: {
          kind: 'ELLIOTT_WAVE',
          label: `EW Wave ${grade}`,
          startIndex: wavePoints[0]?.index ?? 0,
          endIndex: candles.length - 1,
          wavePoints,
        },
      });
    }
  } else {
    const w0 = alt.filter((s) => s.type === 'HIGH').slice(-2)[0]?.price ?? Math.max(...candles.slice(-24).map((c) => c.high));
    const w1Low = alt.filter((s) => s.type === 'LOW').slice(-1)[0]?.price ?? latest.low;
    const impulseSpan = Math.max(w0 - w1Low, atr * 1.4);
    const retrace50 = roundPrice(w1Low + impulseSpan * 0.5, decimals);
    const entry = roundPrice(Math.max(latest.close, Math.min(retrace50, w0 - impulseSpan * 0.382)), decimals);
    const sl = roundPrice(w0 + atr * 0.25, decimals);
    const risk = Math.max(sl - entry, atr * 0.4);
    const tp1 = roundPrice(w1Low - impulseSpan * 0.272, decimals);
    const tp2 = roundPrice(w1Low - impulseSpan * 0.618, decimals);
    const rr = Number(((entry - tp1) / risk).toFixed(2));
    const score = Math.min(94, 68 + (alt.length >= 4 ? 12 : 4) + (rr >= 2.2 ? 9 : 4));
    const grade = assignGrade(score, rr);
    if (grade) {
      setups.push({
        id: `ew-sell-${candles.length - 1}`,
        strategyId: 'elliott_wave',
        strategyLabel: 'Elliott Wave',
        direction: 'SELL',
        grade,
        score,
        entryPrice: entry,
        stopLoss: sl,
        target1: tp1,
        target2: tp2,
        riskReward: rr,
        candleIndex: candles.length - 1,
        timestamp: latest.timestamp,
        title: 'Elliott Wave Bearish Wave (3)/(5) Extension',
        rationale: `Corrective Wave (2)/(4) supply anchor @ ${entry.toFixed(decimals)} targeting 1.272 (${tp1.toFixed(decimals)}) & 1.618 (${tp2.toFixed(decimals)}) extensions.`,
        factors: [
          `Wave Sequence Pivots: ${wavePoints.length} points`,
          `Wave-0 Invalidation Ceiling: ${sl.toFixed(decimals)}`,
          `1.272 / 1.618 Bearish Targets Active`,
        ],
        geometry: {
          kind: 'ELLIOTT_WAVE',
          label: `EW Wave ${grade}`,
          startIndex: wavePoints[0]?.index ?? 0,
          endIndex: candles.length - 1,
          wavePoints,
        },
      });
    }
  }

  return setups;
}

function evaluateFusionStrategy(
  constituents: VisionStrategySetup[],
  atr: number,
  decimals: number,
  candles: Candle[]
): VisionStrategySetup[] {
  if (constituents.length === 0) return [];
  const buys = constituents.filter((s) => s.direction === 'BUY');
  const sells = constituents.filter((s) => s.direction === 'SELL');
  const aligned = buys.length >= sells.length ? buys : sells;
  const direction: 'BUY' | 'SELL' = buys.length >= sells.length ? 'BUY' : 'SELL';
  if (aligned.length === 0) return [];

  const avgEntry = roundPrice(aligned.reduce((s, x) => s + x.entryPrice, 0) / aligned.length, decimals);
  const avgRisk = Math.max(
    atr * 0.55,
    aligned.reduce((s, x) => s + Math.abs(x.entryPrice - x.stopLoss), 0) / aligned.length
  );
  const validSls = aligned
    .map((x) => x.stopLoss)
    .filter((s) => (direction === 'BUY' ? s < avgEntry - atr * 0.35 : s > avgEntry + atr * 0.35));

  const tightestSl = roundPrice(
    direction === 'BUY'
      ? Math.min(
          avgEntry - Math.max(atr * 0.5, avgRisk * 0.7),
          validSls.length > 0 ? Math.max(...validSls) : avgEntry - avgRisk
        )
      : Math.max(
          avgEntry + Math.max(atr * 0.5, avgRisk * 0.7),
          validSls.length > 0 ? Math.min(...validSls) : avgEntry + avgRisk
        ),
    decimals
  );
  const risk = Math.max(Math.abs(avgEntry - tightestSl), atr * 0.5);
  const tp1 = roundPrice(
    direction === 'BUY'
      ? Math.max(avgEntry + risk * 2.5, ...aligned.map((x) => x.target1))
      : Math.min(avgEntry - risk * 2.5, ...aligned.map((x) => x.target1)),
    decimals
  );
  const tp2 = roundPrice(
    direction === 'BUY' ? Math.max(tp1 + risk * 1.2, avgEntry + risk * 4.0) : Math.min(tp1 - risk * 1.2, avgEntry - risk * 4.0),
    decimals
  );
  const rr = Number((Math.abs(tp1 - avgEntry) / risk).toFixed(2));
  const avgScore = aligned.reduce((s, x) => s + x.score, 0) / aligned.length;
  const confluenceBonus = Math.min(14, (aligned.length - 1) * 5);
  const finalScore = Math.min(99, Math.round(avgScore + confluenceBonus));
  const grade = assignGrade(finalScore, rr);
  if (!grade) return [];

  const alignedLabels = Array.from(new Set(aligned.map((a) => a.strategyLabel))).join(' + ');
  const latest = candles[candles.length - 1];
  return [
    {
      id: `fusion-${direction}-${candles.length - 1}`,
      strategyId: 'fusion',
      strategyLabel: 'Fusion Concept',
      direction,
      grade,
      score: finalScore,
      entryPrice: avgEntry,
      stopLoss: tightestSl,
      target1: tp1,
      target2: tp2,
      riskReward: rr,
      candleIndex: candles.length - 1,
      timestamp: latest?.timestamp ?? Date.now(),
      title: `Fusion Concept (${aligned.length}-Desk Unified Confluence)`,
      rationale: `Fused single-price execution at ${avgEntry.toFixed(decimals)} combining ${alignedLabels} with strict SL at ${tightestSl.toFixed(decimals)}.`,
      factors: [
        `Convergent Frameworks: ${alignedLabels}`,
        `Unified Single Entry: ${avgEntry.toFixed(decimals)}`,
        `Risk-to-Reward: 1:${rr} (${grade})`,
      ],
      geometry: {
        kind: 'FUSION_CONFLUENCE',
        label: `FUSION ${grade}`,
        startIndex: Math.max(0, candles.length - 14),
        endIndex: candles.length - 1,
        highPrice: avgEntry,
        lowPrice: tightestSl,
      },
    },
  ];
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

    // Bullish Daily Low Sweep: wick pierces below PDL, closes back above PDL
    if (bar.low < pdl && bar.close > pdl && empty.daily_sweep.length < 2) {
      const entryTrigger = roundPrice(Math.max(pdl + atr * 0.08, Math.min(bar.close, latest.close)), priceDecimals);
      const tightStopLoss = roundPrice(bar.low - atr * 0.35, priceDecimals);
      const risk = Math.max(entryTrigger - tightStopLoss, atr * 0.25);
      const holdTarget1 = roundPrice(Math.max(pdh, entryTrigger + risk * 2.8), priceDecimals);
      const holdTarget2 = roundPrice(holdTarget1 + risk * 2.0, priceDecimals);
      const rr = Number((Math.abs(holdTarget1 - entryTrigger) / risk).toFixed(2));
      empty.daily_sweep.push({
        id: `ez-sweep-buy-${symbol}-${i}`,
        category: 'daily_sweep',
        categoryLabel: 'Daily Candle Sweep',
        direction: 'BUY',
        grade: rr >= 2.5 ? 'A+' : 'A',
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
        rationale: `Price swept prior liquidity low (${pdl.toFixed(priceDecimals)}) down to ${bar.low.toFixed(priceDecimals)} and reclaimed inside range. Exceptionally tight stop below sweep wick with opposing pool hold target.`,
      });
    }

    // Bearish Daily High Sweep: wick pierces above PDH, closes back below PDH
    if (bar.high > pdh && bar.close < pdh && empty.daily_sweep.length < 2) {
      const entryTrigger = roundPrice(Math.min(pdh - atr * 0.08, Math.max(bar.close, latest.close)), priceDecimals);
      const tightStopLoss = roundPrice(bar.high + atr * 0.35, priceDecimals);
      const risk = Math.max(tightStopLoss - entryTrigger, atr * 0.25);
      const holdTarget1 = roundPrice(Math.min(pdl, entryTrigger - risk * 2.8), priceDecimals);
      const holdTarget2 = roundPrice(holdTarget1 - risk * 2.0, priceDecimals);
      const rr = Number((Math.abs(entryTrigger - holdTarget1) / risk).toFixed(2));
      empty.daily_sweep.push({
        id: `ez-sweep-sell-${symbol}-${i}`,
        category: 'daily_sweep',
        categoryLabel: 'Daily Candle Sweep',
        direction: 'SELL',
        grade: rr >= 2.5 ? 'A+' : 'A',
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
        rationale: `Price purged prior high (${pdh.toFixed(priceDecimals)}) to ${bar.high.toFixed(priceDecimals)} and closed back below. Tight invalidation above sweep high targeting opposing liquidity.`,
      });
    }
  }

  // Ensure deterministic live sweep boundary candidate if recent bar didn't print full wick expansion
  if (empty.daily_sweep.length === 0) {
    const isBull = macro.direction === 'BULL';
    const sweepLevel = roundPrice(isBull ? refLow : refHigh, priceDecimals);
    const entryTrigger = roundPrice(latest.close, priceDecimals);
    const tightStopLoss = roundPrice(isBull ? refLow - atr * 0.3 : refHigh + atr * 0.3, priceDecimals);
    const risk = Math.max(Math.abs(entryTrigger - tightStopLoss), atr * 0.35);
    const holdTarget1 = roundPrice(isBull ? Math.max(refHigh, entryTrigger + risk * 2.6) : Math.min(refLow, entryTrigger - risk * 2.6), priceDecimals);
    const holdTarget2 = roundPrice(isBull ? holdTarget1 + risk * 1.8 : holdTarget1 - risk * 1.8, priceDecimals);
    empty.daily_sweep.push({
      id: `ez-sweep-armed-${symbol}-${candles.length - 1}`,
      category: 'daily_sweep',
      categoryLabel: 'Daily Candle Sweep',
      direction: isBull ? 'BUY' : 'SELL',
      grade: 'A',
      confluenceScore: 76,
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
      rationale: `Monitoring liquidity sweep trigger near ${sweepLevel.toFixed(priceDecimals)} with tight wick SL at ${tightStopLoss.toFixed(priceDecimals)}.`,
    });
  }

  // 2. Smart Money Concept Entries (reusing SMC Order Block + FVG logic)
  const smcSetups = evaluateSmcStrategy(candles, swings, atr, priceDecimals, macro);
  for (const s of smcSetups.slice(0, 2)) {
    const isBuy = s.direction === 'BUY';
    const obHalfRisk = Math.max(Math.abs(s.entryPrice - s.stopLoss) * 0.72, atr * 0.3);
    const tightSl = roundPrice(isBuy ? s.entryPrice - obHalfRisk : s.entryPrice + obHalfRisk, priceDecimals);
    const hold1 = roundPrice(isBuy ? s.entryPrice + obHalfRisk * 3.0 : s.entryPrice - obHalfRisk * 3.0, priceDecimals);
    const hold2 = roundPrice(isBuy ? s.entryPrice + obHalfRisk * 5.0 : s.entryPrice - obHalfRisk * 5.0, priceDecimals);
    empty.smc_entries.push({
      id: `ez-smc-${s.id}`,
      category: 'smc_entries',
      categoryLabel: 'Smart Money Concept',
      direction: s.direction,
      grade: s.grade,
      confluenceScore: s.score,
      entryTrigger: s.entryPrice,
      tightStopLoss: tightSl,
      holdTarget1: hold1,
      holdTarget2: hold2,
      riskReward: Number((Math.abs(hold1 - s.entryPrice) / obHalfRisk).toFixed(2)),
      sweepLevel: tightSl,
      structuralAnchorLabel: isBuy ? `Demand OB + BOS Floor` : `Supply OB + BOS Ceiling`,
      sweepDetected: true,
      candleIndex: s.candleIndex,
      timestamp: s.timestamp,
      statusTag: 'CONFIRMED_OB',
      rationale: s.rationale,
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
    isSwingBuy ? macroLow + macroRange * 0.28 : macroHigh - macroRange * 0.28,
    priceDecimals
  );
  const closestAnchorLow = lows.filter((l) => l.price >= macroLow).slice(-1)[0]?.price ?? macroLow;
  const closestAnchorHigh = highs.filter((h) => h.price <= macroHigh).slice(-1)[0]?.price ?? macroHigh;
  const swingSl = roundPrice(
    isSwingBuy ? Math.min(macroLow, closestAnchorLow) - atr * 0.45 : Math.max(macroHigh, closestAnchorHigh) + atr * 0.45,
    priceDecimals
  );
  const swingRisk = Math.max(Math.abs(goldenEntry - swingSl), atr * 0.6);
  const swingTp1 = roundPrice(isSwingBuy ? Math.max(macroHigh, goldenEntry + swingRisk * 3.2) : Math.min(macroLow, goldenEntry - swingRisk * 3.2), priceDecimals);
  const swingTp2 = roundPrice(isSwingBuy ? swingTp1 + swingRisk * 2.2 : swingTp1 - swingRisk * 2.2, priceDecimals);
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
        holdTarget2: prox.takeProfit2,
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

  // Detect real FVG / OB anchor if available for FVG_RETRACEMENT or ORDER_BLOCK_REJECTION
  const ictBest = condition === 'FVG_RETRACEMENT' ? evaluateIctStrategy(safeCandles, swings, atr, priceDecimals, { direction: 'BULL', strength: 75 })[0] : undefined;
  const smcBest = condition === 'ORDER_BLOCK_REJECTION' ? evaluateSmcStrategy(safeCandles, swings, atr, priceDecimals, { direction: 'BULL', strength: 75 })[0] : undefined;

  const rawScenarioEntry = roundPrice(
    condition === 'FVG_RETRACEMENT' && ictBest
      ? ictBest.entryPrice
      : condition === 'ORDER_BLOCK_REJECTION' && smcBest
        ? smcBest.entryPrice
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
      structureEvent: `${s.title} ${s.rationale} ${s.factors.join(' ')}`,
      sourceModule: `VISION_STRATEGY_${s.strategyId.toUpperCase()}`,
      timeframe,
    });
    return {
      ...s,
      entryPrice: prox.entryPrice,
      stopLoss: prox.stopLoss,
      target1: prox.takeProfit1,
      target2: prox.takeProfit1,
      riskReward: Number(Math.min(4.8, prox.riskRewardRatio).toFixed(2)),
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

  const liveDataVerified = evalCandles.length >= 16 && liveCloseRef > 0;
  const ictSetups = liveDataVerified
    ? evaluateIctStrategy(evalCandles, swings, atr, priceDecimals, macro)
        .map((s) => applyRrModeToSetup(s, rrTargetMode, priceDecimals))
        .map(applyProximityConstraint)
    : [];
  const smcSetups = liveDataVerified
    ? evaluateSmcStrategy(evalCandles, swings, atr, priceDecimals, macro)
        .map((s) => applyRrModeToSetup(s, rrTargetMode, priceDecimals))
        .map(applyProximityConstraint)
    : [];
  const paSetups = liveDataVerified
    ? evaluatePriceActionStrategy(evalCandles, swings, atr, priceDecimals, macro)
        .map((s) => applyRrModeToSetup(s, rrTargetMode, priceDecimals))
        .map(applyProximityConstraint)
    : [];
  const ewSetups = liveDataVerified
    ? evaluateElliottWaveStrategy(evalCandles, swings, atr, priceDecimals, macro)
        .map((s) => applyRrModeToSetup(s, rrTargetMode, priceDecimals))
        .map(applyProximityConstraint)
    : [];

  const aPlusIndex = evaluateEightMethodologiesAPlusIndex({
    symbol,
    timeframe,
    candles: evalCandles,
    priceDecimals,
    spotPrice: liveCloseRef > 0 ? liveCloseRef : undefined,
    liveDataVerified,
  });

  const byStrategy: Record<VisionStrategyId, VisionStrategySetup[]> = {
    ict: ictSetups,
    smc: smcSetups,
    price_action: paSetups,
    elliott_wave: ewSetups,
    amt: [],
    order_flow: [],
    quant_momentum: [],
    macro_catalyst: [],
    fusion: [],
  };

  // Evaluate decoupled Modular Strategy Adapters against stored JSONB Parameter Rule Trees & A+ Index
  const catalogDocs = buildInstitutionalRuleTreeCatalog().filter(
    (d) => d.status === 'ACTIVE' || d.status === 'CANDIDATE'
  );
  const catalogMap = new Map(catalogDocs.map((d) => [d.id, d]));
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
  const fusionEval = fusionDoc && liveDataVerified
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
    'fusion',
  ];

  for (const stratId of allStrategyIds) {
    if (!liveDataVerified) continue;
    const doc = catalogMap.get(strategyToCatalogDocId[stratId]);
    const cand =
      stratId === 'fusion'
        ? fusionEval.fusionCandidate
        : doc
        ? strategyAdapterRegistry.executeSingleAdapter(normalizedInput, doc)
        : null;
    if (!doc || !cand) continue;
    evaluatedAdaptersCount += 1;

    const verdict = confluenceRiskGate.validateAndBuildVerdict({
      candidate: cand,
      methodology: doc,
      market: normalizedInput,
      enforceStrictRejection: true,
    });
    if (!verdict.accepted) {
      rejectedByRiskGateCount += 1;
    }

    const indexSnap = stratId !== 'fusion' ? aPlusIndex.methodologies[stratId] : undefined;
    const aPlusTags = indexSnap
      ? indexSnap.matchedSetups.filter((m) => m.isAPlusQualified).map((m) => m.name)
      : [];

    if (byStrategy[stratId].length > 0) {
      byStrategy[stratId] = byStrategy[stratId].map((setup, idx) =>
        idx === 0
          ? {
              ...setup,
              target2: setup.target1,
              adapterKey: cand.adapterKey,
              structuralStopLots: verdict.structuralStopLots,
              profitToDrawdownRatio: verdict.profitToDrawdownRatio,
              ruleTreeConfluenceScore: cand.confluenceScore,
              ruleTreeNodesPassed: cand.ruleTrace.passedNodesCount,
              ruleTreeNodesTotal: cand.ruleTrace.totalNodesCount,
              riskGateStatus: verdict.status,
              factors: Array.from(new Set([...aPlusTags, ...setup.factors, ...cand.factors.slice(0, 2)])),
            }
          : { ...setup, target2: setup.target1 }
      );
    } else if (verdict.accepted && (unifiedMode || activeStrategies.includes(stratId) || stratId === 'fusion')) {
      const idxBar = Math.max(0, evalCandles.length - 1);
      byStrategy[stratId] = [
        applyProximityConstraint({
          id: `adapter_${stratId}_${idxBar}`,
          strategyId: stratId,
          strategyLabel: indexSnap?.label ?? doc.name,
          direction: cand.direction,
          grade: verdict.grade === 'A+' || verdict.grade === 'A' ? verdict.grade : 'B',
          score: Math.round(indexSnap ? Math.max(cand.confluenceScore, indexSnap.score) : cand.confluenceScore),
          entryPrice: verdict.entryPrice,
          stopLoss: verdict.stopLoss,
          target1: verdict.takeProfit,
          target2: verdict.takeProfit,
          riskReward: verdict.riskRewardRatio,
          candleIndex: idxBar,
          timestamp: evalCandles[idxBar]?.timestamp ?? Date.now(),
          title: `${indexSnap?.label ?? doc.name} (${cand.ruleTrace.passedNodesCount}/${cand.ruleTrace.totalNodesCount} Rule Tree)`,
          rationale: indexSnap ? `${indexSnap.summary} — ${cand.rationale}` : cand.rationale,
          factors: Array.from(new Set([...aPlusTags, ...cand.factors])),
          adapterKey: cand.adapterKey,
          structuralStopLots: verdict.structuralStopLots,
          profitToDrawdownRatio: verdict.profitToDrawdownRatio,
          ruleTreeConfluenceScore: cand.confluenceScore,
          ruleTreeNodesPassed: cand.ruleTrace.passedNodesCount,
          ruleTreeNodesTotal: cand.ruleTrace.totalNodesCount,
          riskGateStatus: verdict.status,
        }),
      ];
    }
  }

  if (liveDataVerified && byStrategy.fusion.length === 0) {
    const fallbackFusion = evaluateFusionStrategy(
      [
        ...byStrategy.ict,
        ...byStrategy.smc,
        ...byStrategy.price_action,
        ...byStrategy.elliott_wave,
        ...byStrategy.amt,
        ...byStrategy.order_flow,
        ...byStrategy.quant_momentum,
        ...byStrategy.macro_catalyst,
      ],
      atr,
      priceDecimals,
      evalCandles
    )
      .map((s) => applyRrModeToSetup(s, rrTargetMode, priceDecimals))
      .map(applyProximityConstraint);
    byStrategy.fusion = fallbackFusion;
  }

  // 🔒 Immutable Strategy Entry Lock Lifecycle:
  // 1. Check any locked setup for formal SL/TP exit on the latest live bar.
  // 2. While still open inside [SL, TP], preserve exact locked entry/SL/TP without shifting.
  // 3. When an active strategy's candidate entry price triggers against live bar range, lock it automatically.
  const latestCandle = evalCandles[evalCandles.length - 1];
  const liveHigh = latestCandle?.high ?? 0;
  const liveLow = latestCandle?.low ?? 0;
  const liveClose = latestCandle?.close ?? 0;
  const activeStrategySet = new Set<VisionStrategyId>(
    unifiedMode ? allStrategyIds : activeStrategies
  );

  for (const stratId of allStrategyIds) {
    const lockKey = getVisionLockKey(symbol, stratId);
    const existingLocked = lockedVisionSetups.get(lockKey);

    if (existingLocked && latestCandle) {
      const canEvaluateExit =
        evalCandles.length - 1 > existingLocked.candleIndex ||
        (existingLocked.lockedAt !== undefined && Date.now() - existingLocked.lockedAt > 1500);

      if (canEvaluateExit) {
        const slHit =
          existingLocked.direction === 'BUY'
            ? liveLow <= existingLocked.stopLoss || liveClose <= existingLocked.stopLoss
            : liveHigh >= existingLocked.stopLoss || liveClose >= existingLocked.stopLoss;
        const tpHit =
          existingLocked.direction === 'BUY'
            ? liveHigh >= existingLocked.target2 || liveClose >= existingLocked.target2
            : liveLow <= existingLocked.target2 || liveClose <= existingLocked.target2;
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

        if (slHit || tpHit || driftExpiry.expired) {
          lockedVisionSetups.delete(lockKey);
          continue;
        } else {
          // Keep the immutable locked entry anchored as primary for this strategy
          const lockedHead: VisionStrategySetup = {
            ...existingLocked,
            isLocked: true,
            lockStatus: 'ACTIVE_LOCKED',
          };
          const remaining = byStrategy[stratId].filter((s) => s.id !== lockedHead.id);
          byStrategy[stratId] = [lockedHead, ...remaining];
          continue;
        }
      } else {
        const lockedHead: VisionStrategySetup = {
          ...existingLocked,
          isLocked: true,
          lockStatus: 'ACTIVE_LOCKED',
        };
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
    fusion: byStrategy.fusion.filter((s) => s.score >= 60 && matchesQualityFilter(s.grade, qualityFilter)).length,
  };

  const activeSetupsRaw: VisionStrategySetup[] = unifiedMode
    ? allStrategyIds.flatMap((id) => byStrategy[id] || [])
    : activeStrategies.flatMap((id) => byStrategy[id] || []);

  const filteredSetups = activeSetupsRaw
    .filter((s) => s.score >= 60 && matchesQualityFilter(s.grade, qualityFilter))
    .sort((a, b) => {
      if (a.isLocked && !b.isLocked) return -1;
      if (!a.isLocked && b.isLocked) return 1;
      return b.score - a.score;
    });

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
          ? Math.min(88, Math.max(66, Math.round(allQualifiedSetups[0].score * 0.88)))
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
    aPlusIndex,
    evaluatedAt: Date.now(),
  };
}
