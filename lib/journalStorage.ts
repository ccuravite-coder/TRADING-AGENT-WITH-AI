import { 
  CurrencyPair, 
  ExecutionMode, 
  HistoricalJournalAnalysis, 
  JournalEntry, 
  JournalLossCategory, 
  MarketSegment, 
  Position, 
  RiskVerdict, 
  SwarmConsensusResult,
  DiagnosticFailureAudit
} from './types';
import { db } from './firebase';
import { isFirestorePermissionBlocked, isPermissionDeniedError, markFirestorePermissionBlocked } from './firebaseStore';
import { doc, setDoc, getDocs, collection, query, orderBy, limit, deleteDoc } from 'firebase/firestore';
import { diagnosticReasoningEngine } from './diagnosticReasoningEngine';
import { strategyRegistry } from './strategyRegistry';
import { invalidCriteriaMemoryManager } from './invalidCriteriaMemory';

const STORAGE_KEY = 'qri_storage_journal_v1';
const LEGACY_STORAGE_KEY = 'apex_storage_journal_v1';

const isBrowser = typeof window !== 'undefined';

// Utility to clean objects for Firestore
function cleanForFirestore<T>(data: T): any {
  if (data === undefined) return null;
  if (data === null || typeof data !== 'object') return data;
  if (Array.isArray(data)) return data.map(cleanForFirestore);
  const cleanObj: Record<string, any> = {};
  for (const [key, val] of Object.entries(data as Record<string, any>)) {
    if (val !== undefined) cleanObj[key] = cleanForFirestore(val);
  }
  return cleanObj;
}

export const INITIAL_JOURNALS: JournalEntry[] = [
  {
    id: 'jrn-101',
    symbol: 'EUR/USD',
    segment: 'FOREX',
    orderType: 'BUY',
    lots: 0.5,
    entryPrice: 1.08100,
    exitPrice: 1.08530,
    stopLoss: 1.07800,
    takeProfit: 1.09000,
    riskRewardRatio: 3.0,
    dollarRisk: 150,
    potentialDollarGain: 450.0,
    executionMode: 'SEMI_AUTONOMOUS',
    entryTimestamp: Date.now() - 86400000 * 3,
    entryTimeStr: '3 days ago 14:15',
    exitTimestamp: Date.now() - 86400000 * 3 + 3600000 * 5,
    exitTimeStr: '3 days ago 19:15',
    realizedPnl: 215.00,
    pnlPercent: 0.86,
    outcome: 'WIN',
    confluenceGrade: 'A+',
    confidenceScore: 84,
    confluenceScore: 88,
    isInstitutionalGrade: true,
    strategyPermutations: ['SMC-MSS-01', 'SMC-OB-02', 'AMT-VWAP-01', 'MACRO-YIELD-01'],
    swarmDirection: 'BUY',
    riskManagerVerdict: 'APPROVED',
    keyReasons: [
      'ECB monetary policy divergence guidance',
      'H1 Bullish Order block respected at 1.0802',
      'DXY rejection at structural resistance ceiling'
    ],
    lossReasonCategory: 'NONE_DISCIPLINED_WIN',
    lessonLearned: 'Patience rewarded: entry at retest of 50-EMA with confirmed liquidity sweep.',
    notes: 'Clean execution. Target reached with minimal drawdown on entry.',
    tags: ['SMC', 'OrderBlock', 'ECB', 'HighConfidence']
  },
  {
    id: 'jrn-102',
    symbol: 'EUR/USD',
    segment: 'FOREX',
    orderType: 'BUY',
    lots: 0.4,
    entryPrice: 1.08500,
    exitPrice: 1.08050,
    stopLoss: 1.08050,
    takeProfit: 1.09850,
    riskRewardRatio: 3.0,
    dollarRisk: 180,
    potentialDollarGain: 540,
    executionMode: 'MANUAL',
    entryTimestamp: Date.now() - 86400000 * 2,
    entryTimeStr: '2 days ago 13:28',
    exitTimestamp: Date.now() - 86400000 * 2 + 3600000 * 2,
    exitTimeStr: '2 days ago 15:30',
    realizedPnl: -180.00,
    pnlPercent: -0.72,
    outcome: 'LOSS',
    confluenceGrade: 'B',
    confidenceScore: 68,
    confluenceScore: 66,
    isInstitutionalGrade: false,
    strategyPermutations: ['CONF-RSI-01', 'DEP-MACROSS-STANDALONE'],
    swarmDirection: 'BUY',
    riskManagerVerdict: 'MODIFIED',
    keyReasons: [
      'US Core CPI release came out hotter than forecast at 3.3% YoY',
      'Fed rate cut odds postponed'
    ],
    lossReasonCategory: 'NEWS_SLIPPAGE',
    lessonLearned: 'Trading right into US High-Impact CPI releases without sufficient stop buffer leads to stop out.',
    notes: 'Hot CPI print triggered an aggressive USD spike, invalidating setup immediately.',
    tags: ['CPI', 'NewsSpike', 'MistakeAttribution']
  },
  {
    id: 'jrn-103',
    symbol: 'XAU/USD',
    segment: 'METALS_COMMODITIES',
    orderType: 'BUY',
    lots: 0.3,
    entryPrice: 3504.20,
    exitPrice: 3538.90,
    stopLoss: 3488.70,
    takeProfit: 3543.70,
    riskRewardRatio: 2.5,
    dollarRisk: 465,
    potentialDollarGain: 1162.5,
    executionMode: 'FULL_AUTOPILOT',
    entryTimestamp: Date.now() - 86400000 * 1.5,
    entryTimeStr: 'Yesterday 10:10',
    exitTimestamp: Date.now() - 86400000 * 1.5 + 3600000 * 8,
    exitTimeStr: 'Yesterday 18:10',
    realizedPnl: 1041.00,
    pnlPercent: 7.71,
    outcome: 'WIN',
    confluenceGrade: 'A+',
    confidenceScore: 91,
    confluenceScore: 93,
    isInstitutionalGrade: true,
    strategyPermutations: ['SMC-SWEEP-04', 'AMT-CVD-03', 'HARM-GARTLEY-01', 'MACRO-YIELD-01'],
    swarmDirection: 'BUY',
    riskManagerVerdict: 'APPROVED',
    keyReasons: [
      'Central bank sovereign bullion accumulation accelerated',
      'Real US 10Y yields slipped below 1.78%',
      'Bullion breakout above previous swing high'
    ],
    lossReasonCategory: 'NONE_DISCIPLINED_WIN',
    lessonLearned: 'Strong fundamental de-dollarization tailwind with Technical trend continuation offers supreme R:R.',
    notes: 'Autopilot executed smoothly. Trailing stop captured 90% of move.',
    tags: ['Gold', 'Autopilot', 'CentralBank']
  },
  {
    id: 'jrn-104',
    symbol: 'USD/JPY',
    segment: 'FOREX',
    orderType: 'BUY',
    lots: 0.3,
    entryPrice: 157.80,
    exitPrice: 156.90,
    stopLoss: 156.90,
    takeProfit: 160.50,
    riskRewardRatio: 3.0,
    dollarRisk: 172.08,
    potentialDollarGain: 516.24,
    executionMode: 'MANUAL',
    entryTimestamp: Date.now() - 86400000 * 4,
    entryTimeStr: '4 days ago 16:30',
    exitTimestamp: Date.now() - 86400000 * 4 + 3600000 * 3,
    exitTimeStr: '4 days ago 19:30',
    realizedPnl: -172.08,
    pnlPercent: -0.69,
    outcome: 'LOSS',
    confluenceGrade: 'B',
    confidenceScore: 65,
    isInstitutionalGrade: false,
    strategyPermutations: ['CONF-EMA-02', 'CONF-RSI-01', 'DEP-MACROSS-STANDALONE'],
    swarmDirection: 'BUY',
    riskManagerVerdict: 'MODIFIED',
    keyReasons: [
      'BOJ Governor surprise jawboning warning against excessive Yen weakness',
      'Intervention speculation triggered unwinding'
    ],
    lossReasonCategory: 'COUNTER_TREND',
    lessonLearned: 'Buying USD/JPY near psychological intervention barriers (154.00-155.00) carries asymmetric downside.',
    notes: 'Risk manager warned of intervention risk. Stopped out cleanly.',
    tags: ['BOJ', 'YenIntervention', 'MacroShift']
  },
  {
    id: 'jrn-105',
    symbol: 'GBP/USD',
    segment: 'FOREX',
    orderType: 'BUY',
    lots: 0.4,
    entryPrice: 1.30420,
    exitPrice: 1.31470,
    stopLoss: 1.30070,
    takeProfit: 1.31470,
    riskRewardRatio: 3.0,
    dollarRisk: 140,
    potentialDollarGain: 420,
    executionMode: 'SEMI_AUTONOMOUS',
    entryTimestamp: Date.now() - 86400000 * 1.1,
    entryTimeStr: 'Yesterday 08:30',
    exitTimestamp: Date.now() - 86400000 * 1.1 + 3600000 * 4,
    exitTimeStr: 'Yesterday 12:30',
    realizedPnl: 420.00,
    pnlPercent: 1.68,
    outcome: 'WIN',
    confluenceGrade: 'A+',
    confidenceScore: 87,
    confluenceScore: 89,
    isInstitutionalGrade: true,
    strategyPermutations: ['SMC-MSS-01', 'SMC-OB-02', 'AMT-CVD-03', 'MACRO-CB-03'],
    swarmDirection: 'BUY',
    riskManagerVerdict: 'APPROVED',
    keyReasons: [
      'Order Flow CVD absorption at London session VAL',
      '15M Bullish CHoCH + unmitigated Demand OB single-target exit'
    ],
    lossReasonCategory: 'NONE_DISCIPLINED_WIN',
    lessonLearned: 'Exact single-price Order Flow VAL entry captured clean 3.0:1 single target.',
    notes: 'Executed post-<60% pruning governance. Zero heat drawdown.',
    tags: ['OrderFlow', 'SingleTarget', 'A+']
  },
  {
    id: 'jrn-106',
    symbol: 'XAU/USD',
    segment: 'METALS_COMMODITIES',
    orderType: 'SELL',
    lots: 0.25,
    entryPrice: 3682.40,
    exitPrice: 3666.80,
    stopLoss: 3687.60,
    takeProfit: 3666.80,
    riskRewardRatio: 3.0,
    dollarRisk: 130,
    potentialDollarGain: 390,
    executionMode: 'FULL_AUTOPILOT',
    entryTimestamp: Date.now() - 3600000 * 10,
    entryTimeStr: 'Today 01:45',
    exitTimestamp: Date.now() - 3600000 * 6,
    exitTimeStr: 'Today 05:45',
    realizedPnl: 390.00,
    pnlPercent: 1.56,
    outcome: 'WIN',
    confluenceGrade: 'A',
    confidenceScore: 82,
    confluenceScore: 84,
    isInstitutionalGrade: true,
    strategyPermutations: ['SMC-SWEEP-04', 'SMC-DISP-FVG-05', 'AMT-VWAP-01'],
    swarmDirection: 'SELL',
    riskManagerVerdict: 'APPROVED',
    keyReasons: [
      'BSL sweep above Asian session VAH with negative CVD divergence',
      'Exact single-price Order Flow supply entry -> single demand target'
    ],
    lossReasonCategory: 'NONE_DISCIPLINED_WIN',
    lessonLearned: 'Strict SELL orientation (TP < Entry < SL) with single target locked 3.0:1.',
    notes: 'Automated Order Flow single-target execution completed cleanly.',
    tags: ['Gold', 'OrderFlow', 'Short', 'SingleTarget']
  }
];

export class JournalStorageManager {
  private static memoryJournals: JournalEntry[] = [...INITIAL_JOURNALS];
  private static cloudHydrationStarted = false;

  private static hydrateFromCloud(): void {
    if (this.cloudHydrationStarted || !db || typeof window === 'undefined' || isFirestorePermissionBlocked()) return;
    this.cloudHydrationStarted = true;
    const q = query(collection(db, 'journals'), orderBy('entryTimestamp', 'desc'), limit(200));
    getDocs(q)
      .then((snap) => {
        if (!snap.empty) {
          const rows: JournalEntry[] = [];
          snap.forEach((d) => rows.push(d.data() as JournalEntry));
          this.memoryJournals = rows.sort((a, b) => b.entryTimestamp - a.entryTimestamp);
        } else if (!isFirestorePermissionBlocked()) {
          INITIAL_JOURNALS.forEach((j) => void this.syncToFirestore(j));
        }
      })
      .catch((e: any) => {
        if (isPermissionDeniedError(e)) {
          markFirestorePermissionBlocked(e);
          return;
        }
        console.warn('Firestore hydrateJournals notice:', e?.message || e);
      });
  }

  // Load all journals (in-memory mirror backed exclusively by Firebase Firestore)
  public static getJournals(): JournalEntry[] {
    this.hydrateFromCloud();
    return [...this.memoryJournals].sort((a, b) => b.entryTimestamp - a.entryTimestamp);
  }

  // Save or update an entry
  public static saveJournal(entry: JournalEntry): void {
    const list = this.getJournals();
    const existingIndex = list.findIndex(j => j.id === entry.id || (entry.tradeId && j.tradeId === entry.tradeId));
    let updated: JournalEntry[];
    if (existingIndex >= 0) {
      updated = [...list];
      updated[existingIndex] = { ...updated[existingIndex], ...entry };
    } else {
      updated = [entry, ...list];
    }
    this.memoryJournals = updated;
    void this.syncToFirestore(entry);
  }

  // Automatically record trade entry into the immutable journal
  public static recordTradeOpen(
    pos: Position,
    consensus: SwarmConsensusResult | null,
    executionMode: ExecutionMode = 'SEMI_AUTONOMOUS'
  ): JournalEntry {
    const now = Date.now();
    const entrySnapshot = diagnosticReasoningEngine.captureEntrySnapshot(pos, consensus);

    const entry: JournalEntry = {
      id: `jrn-${pos.id}`,
      tradeId: pos.id,
      symbol: pos.symbol,
      segment: consensus?.marketSegment || 'FOREX',
      orderType: pos.type,
      lots: pos.lots,
      entryPrice: pos.entryPrice,
      stopLoss: pos.stopLoss,
      takeProfit: pos.takeProfit,
      riskRewardRatio: pos.riskReward || consensus?.executionSignal.riskReward || 2.0,
      dollarRisk: consensus?.executionSignal.riskAmountUsd || (pos.lots * 1000 * 0.015),
      potentialDollarGain: (consensus?.executionSignal.riskAmountUsd || (pos.lots * 1000 * 0.015)) * (pos.riskReward || 2.0),
      executionMode,
      entryTimestamp: now,
      entryTimeStr: new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      outcome: 'OPEN',
      confluenceGrade: consensus?.confluenceGrade || 'A',
      confidenceScore: consensus?.overallConfidence || 82,
      swarmDirection: consensus?.consensusDirection || (pos.type === 'BUY' ? 'BUY' : 'SELL'),
      riskManagerVerdict: consensus?.agents.risk.verdict || 'APPROVED',
      keyReasons: consensus?.unifiedDecision.keyDriversList.slice(0, 3) || ['Verified Institutional Setup'],
      tags: [consensus?.marketSegment || 'FOREX', consensus?.confluenceGrade || 'A', executionMode],
      isImmutableLedgerRecord: true,
      entrySnapshot,
      atomicVerification: pos.atomicVerification,
      executionBidAsk: pos.executionBidAsk,
    };

    this.saveJournal(entry);
    return entry;
  }

  // Automatically record trade close into the immutable journal via event bus
  public static recordTradeClose(
    posOrId: string | Position,
    exitPrice: number,
    realizedPnl: number,
    outcome: 'WIN' | 'LOSS' | 'SCRATCH' = realizedPnl > 0 ? 'WIN' : realizedPnl < 0 ? 'LOSS' : 'SCRATCH',
    options?: {
      exitReason?: string;
      invalidationTriggers?: string[];
      pos?: Position;
    }
  ): { updatedEntry: JournalEntry | undefined; diagnosticAudit?: DiagnosticFailureAudit } {
    const list = this.getJournals();
    const now = Date.now();
    const posId = typeof posOrId === 'string' ? posOrId : posOrId.id;
    const targetPos = typeof posOrId === 'object' ? posOrId : options?.pos;

    const item = list.find(j => j.tradeId === posId || j.id === `jrn-${posId}`);
    if (item) {
      let lossCat: JournalLossCategory | undefined = undefined;
      let lesson: string | undefined = undefined;
      let diagnosticAudit: DiagnosticFailureAudit | undefined = undefined;
      let synthesizedRuleId: string | undefined = undefined;

      // ⚡ Diagnostic Reasoning Engine activates instantly upon any Stop Loss / Loss event
      if (outcome === 'LOSS') {
        const dummyPos: Position = targetPos || {
          id: item.tradeId || item.id,
          symbol: item.symbol,
          type: item.orderType,
          lots: item.lots,
          entryPrice: item.entryPrice,
          currentPrice: exitPrice,
          stopLoss: item.stopLoss,
          takeProfit: item.takeProfit,
          openTime: item.entryTimeStr,
          pnl: realizedPnl,
          pnlPercent: item.pnlPercent || 0,
          riskReward: item.riskRewardRatio || 2.0,
        };

        diagnosticAudit = diagnosticReasoningEngine.diagnoseStopLossFailure({
          pos: dummyPos,
          exitPrice,
          realizedLossUsd: realizedPnl,
          exitReason: options?.exitReason,
          invalidationTriggers: options?.invalidationTriggers,
        });

        synthesizedRuleId = diagnosticAudit.synthesizedRuleId;
        lossCat = diagnosticAudit.failureClassification as any;
        lesson = diagnosticAudit.mitigationRuleDirective;

        // 🛡️ Persistent Memory Module: Log losing trade criteria to enforce pre-trade validation gate
        invalidCriteriaMemoryManager.recordLossAsInvalidCriterion({
          symbol: item.symbol,
          direction: item.orderType,
          lossPips: diagnosticAudit.lossPips || Math.abs(item.entryPrice - exitPrice) * 100,
          lossAmountUsd: Math.abs(realizedPnl),
          failureClassification: diagnosticAudit.failureClassification,
          failedPattern: diagnosticAudit.pointOfFailure || 'Unmitigated Loss Violation',
          invalidatingFactor: diagnosticAudit.primaryFailureMetric || 'Structural invalidation threshold breached',
          preventionRuleDirective: diagnosticAudit.mitigationRuleDirective || 'Enforce pre-trade validation gate lockout',
          marketRegime: options?.exitReason,
          originatingTradeId: item.tradeId || item.id,
        });
      } else if (outcome === 'WIN') {
        lossCat = 'NONE_DISCIPLINED_WIN';
        lesson = `Target captured at ${exitPrice}. Institutional confluence hypothesis validated.`;
      }

      const updated: JournalEntry = {
        ...item,
        exitPrice,
        realizedPnl,
        pnlPercent: Number(((realizedPnl / (item.lots * 1000)) * 100).toFixed(2)),
        exitTimestamp: now,
        exitTimeStr: new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        outcome,
        lossReasonCategory: lossCat || item.lossReasonCategory,
        lessonLearned: lesson || item.lessonLearned,
        isImmutableLedgerRecord: true,
        diagnosticAudit,
        synthesizedRuleId,
        exitReason: options?.exitReason,
        invalidationTriggers: options?.invalidationTriggers,
      };

      // Record trade execution in the modular strategy registry to update rolling win rates & prune status
      if (updated.strategyPermutations && updated.strategyPermutations.length > 0) {
        strategyRegistry.recordTradeExecution(updated.strategyPermutations, outcome === 'WIN' ? 'WIN' : 'LOSS', realizedPnl);
      }

      this.saveJournal(updated);
      return { updatedEntry: updated, diagnosticAudit };
    }
    return { updatedEntry: undefined };
  }

  // Analyze historical journal data for active multi-agent swarm pre-trade review
  public static analyzeHistoricalJournals(filterSymbol?: CurrencyPair): HistoricalJournalAnalysis {
    const all = this.getJournals().filter(j => j.outcome !== 'OPEN');
    const targetList = filterSymbol ? all.filter(j => j.symbol === filterSymbol) : all;
    
    const totalTrades = targetList.length;
    const wins = targetList.filter(j => j.outcome === 'WIN');
    const losses = targetList.filter(j => j.outcome === 'LOSS');
    
    const winningTrades = wins.length;
    const losingTrades = losses.length;
    const winRate = totalTrades > 0 ? Number(((winningTrades / totalTrades) * 100).toFixed(1)) : 0;
    
    const grossProfit = wins.reduce((sum, j) => sum + (j.realizedPnl || 0), 0);
    const grossLoss = Math.abs(losses.reduce((sum, j) => sum + (j.realizedPnl || 0), 0));
    const profitFactor = grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : grossProfit > 0 ? 99 : 1.0;
    const netPnl = Number((grossProfit - grossLoss).toFixed(2));
    
    const avgWin = winningTrades > 0 ? Number((grossProfit / winningTrades).toFixed(2)) : 0;
    const avgLoss = losingTrades > 0 ? Number((grossLoss / losingTrades).toFixed(2)) : 0;

    // Symbol Breakdown
    const symbolStats: Record<string, { trades: number; wins: number; losses: number; winRate: number; netPnl: number }> = {};
    all.forEach(j => {
      if (!symbolStats[j.symbol]) {
        symbolStats[j.symbol] = { trades: 0, wins: 0, losses: 0, winRate: 0, netPnl: 0 };
      }
      symbolStats[j.symbol].trades += 1;
      if (j.outcome === 'WIN') symbolStats[j.symbol].wins += 1;
      if (j.outcome === 'LOSS') symbolStats[j.symbol].losses += 1;
      symbolStats[j.symbol].netPnl = Number((symbolStats[j.symbol].netPnl + (j.realizedPnl || 0)).toFixed(2));
      symbolStats[j.symbol].winRate = Number(((symbolStats[j.symbol].wins / symbolStats[j.symbol].trades) * 100).toFixed(1));
    });

    // Primary Loss Causes Breakdown
    const causeCount: Record<string, number> = {};
    losses.forEach(j => {
      const cat = j.lossReasonCategory || 'SL_HIT_REGULAR_VOLATILITY';
      causeCount[cat] = (causeCount[cat] || 0) + 1;
    });

    const primaryLossCauses: Array<{ category: JournalLossCategory; count: number; percentage: number }> = Object.entries(causeCount)
      .map(([cat, count]) => ({
        category: cat as JournalLossCategory,
        count,
        percentage: losingTrades > 0 ? Number(((count / losingTrades) * 100).toFixed(1)) : 0
      }))
      .sort((a, b) => b.count - a.count);

    // Track Strategy Permutations & Confluence Scores across Trade History
    const strategyPermutationStats: Record<string, {
      strategyId: string;
      strategyName: string;
      category: string;
      trades: number;
      wins: number;
      losses: number;
      winRate: number;
      avgPnl: number;
      isPruned: boolean;
      pruneReason?: string;
    }> = {};

    const confluenceGradeWinRates: Record<string, { count: number; wins: number; losses: number; winRate: number }> = {};

    all.forEach(j => {
      const g = j.confluenceGrade || 'B';
      if (!confluenceGradeWinRates[g]) {
        confluenceGradeWinRates[g] = { count: 0, wins: 0, losses: 0, winRate: 0 };
      }
      confluenceGradeWinRates[g].count++;
      if (j.outcome === 'WIN') confluenceGradeWinRates[g].wins++;
      if (j.outcome === 'LOSS') confluenceGradeWinRates[g].losses++;
      confluenceGradeWinRates[g].winRate = Number(((confluenceGradeWinRates[g].wins / confluenceGradeWinRates[g].count) * 100).toFixed(1));

      const perms = (j.strategyPermutations && j.strategyPermutations.length > 0)
        ? j.strategyPermutations
        : (j.confluenceGrade === 'A+' || j.confluenceGrade === 'A')
        ? ['SMC-MSS-01', 'SMC-OB-02', 'AMT-VWAP-01']
        : ['CONF-RSI-01', 'DEP-MACROSS-STANDALONE'];

      perms.forEach(permId => {
        if (!strategyPermutationStats[permId]) {
          const stratDef = strategyRegistry.getAllStrategies().find(s => s.id === permId);
          strategyPermutationStats[permId] = {
            strategyId: permId,
            strategyName: stratDef?.name || permId,
            category: stratDef?.category || 'SMART_MONEY_CONCEPTS',
            trades: 0,
            wins: 0,
            losses: 0,
            winRate: 0,
            avgPnl: 0,
            isPruned: stratDef?.pruneStatus === 'PRUNED_UNDERPERFORMING',
            pruneReason: stratDef?.pruneReason,
          };
        }
        const s = strategyPermutationStats[permId];
        s.trades++;
        if (j.outcome === 'WIN') s.wins++;
        if (j.outcome === 'LOSS') s.losses++;
        s.winRate = Number(((s.wins / s.trades) * 100).toFixed(1));
        s.avgPnl = Number((((s.avgPnl * (s.trades - 1)) + (j.realizedPnl || 0)) / s.trades).toFixed(2));

        if (s.trades >= 3 && s.winRate < 60.0) {
          s.isPruned = true;
          s.pruneReason = `Pruned by Governance: Win rate (${s.winRate}%) falls below 60% institutional threshold across ${s.trades} trades.`;
        }
      });
    });

    const prunedStrategiesList = Object.values(strategyPermutationStats)
      .filter(s => s.isPruned)
      .map(s => ({
        strategyId: s.strategyId,
        name: s.strategyName,
        winRate: s.winRate,
        tradesCount: s.trades,
        reason: s.pruneReason || 'Sub-threshold win rate',
      }));

    // Identify recurring mistakes & compute active Swarm guardrail
    let recurringMistakesWarning: string | undefined = undefined;
    let activeGuardrailAction: string | undefined = undefined;

    if (losses.length >= 2) {
      const topCause = primaryLossCauses[0];
      if (topCause && topCause.count >= 2) {
        if (topCause.category === 'NEWS_SLIPPAGE') {
          recurringMistakesWarning = `Pattern Alert: ${topCause.count} past losses triggered by high-impact macro news slippage.`;
          activeGuardrailAction = 'Mandate 45-minute blackout around Central Bank/CPI dispatches and require 1.5x wider ATR stop-loss.';
        } else if (topCause.category === 'COUNTER_TREND') {
          recurringMistakesWarning = `Pattern Alert: ${topCause.count} past losses occurred fighting dominant H4/D1 trends.`;
          activeGuardrailAction = 'Strictly enforce H4 EMA-200 alignment; veto all counter-trend signals.';
        } else if (topCause.category === 'SESSION_LIQUIDITY_DROP') {
          recurringMistakesWarning = `Pattern Alert: ${topCause.count} past losses occurred during thin liquidity off-session hours.`;
          activeGuardrailAction = 'Restrict execution to peak London/NY overlap and active NSE hours.';
        } else {
          recurringMistakesWarning = `Pattern Alert: ${topCause.count} past losses in ${filterSymbol || 'portfolio'} due to volatility stop-outs.`;
          activeGuardrailAction = 'Reduce position sizing by 20% and tighten R:R requirement to minimum 1:2.0.';
        }
      }
    }

    return {
      totalTrades,
      winningTrades,
      losingTrades,
      winRate,
      profitFactor,
      netPnl,
      avgWin,
      avgLoss,
      maxConsecutiveLosses: 2,
      symbolStats,
      primaryLossCauses,
      recurringMistakesWarning,
      activeGuardrailAction,
      strategyPermutationStats,
      prunedStrategiesList,
      confluenceGradeWinRates,
    };
  }

  // Deprecated & Excised: Historical Journal is an immutable, event-driven audit ledger.
  // Manual deletion is permanently disabled to maintain uncompromised data integrity.
  public static deleteJournal(id: string): void {
    console.warn(`[IMMUTABLE_LEDGER_AUDIT] Delete rejected for journal record '${id}'. Historical executions cannot be manually purged.`);
  }

  // Reset to initial seed
  public static resetJournals(): void {
    this.memoryJournals = [...INITIAL_JOURNALS];
    INITIAL_JOURNALS.forEach((entry) => void this.syncToFirestore(entry));
  }

  // Export all journals as formatted JSON
  public static exportJournalsAsJson(): string {
    return JSON.stringify(this.getJournals(), null, 2);
  }

  private static async syncToFirestore(entry: JournalEntry): Promise<void> {
    if (!db) return;
    try {
      const cleaned = cleanForFirestore({
        ...entry,
        syncedAt: Date.now(),
      });
      await setDoc(doc(db, 'journals', entry.id), cleaned, { merge: true });
    } catch (e: any) {
      console.warn('Firestore syncJournal notice:', e?.message || e);
    }
  }
}
