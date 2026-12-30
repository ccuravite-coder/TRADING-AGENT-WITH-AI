import { 
  CurrencyPair, 
  IndianMarketAsset, 
  KnowledgeMatchResult, 
  KnowledgeRule, 
  MarketSegment, 
  SignalDirection, 
  TechnicalIndicators,
  FailureConstraintRule,
  ExhaustiveStrategyCorpusEvaluation,
  AbsoluteCapitalPreservationGateResult,
  Candle,
  TechnicalAnalysis,
  FundamentalAnalysis,
  ForexAnalysis,
  NewsAnalysis,
  ConfluenceGrade,
  OrderBookLiquidityWallSnapshot,
  UnifiedProfitableSetup,
  CandlestickPatternAnalysis
} from '../types';
import { TECHNICAL_KNOWLEDGE_BASE } from './technicalKnowledge';
import { QRI_INSTITUTIONAL_QUANT_EXPANSION_RULES } from './institutionalQuantRules';
import { FUNDAMENTAL_KNOWLEDGE_BASE } from './fundamentalKnowledge';
import {
  CANDLESTICK_KNOWLEDGE_BASE,
  evaluateLiveCandlestickPatterns,
  type LiveCandlestickSignalEvaluation,
} from './candlestickKnowledge';
import { diagnosticReasoningEngine } from '../diagnosticReasoningEngine';
import { exhaustiveStrategyCorpusEngine } from '../exhaustiveStrategyCorpusEngine';
import { unifiedSetupEngine } from '../unifiedSetupEngine';
import { StrategyCorpusBacktester, KnowledgeCorpusBacktestAuditReport } from './StrategyCorpusBacktester';
import {
  partitionHealthyKnowledgeRules,
  PrunedKnowledgeRuleRecord,
} from './pruningPolicy';
import { setActiveKbRuleCount } from './kbStateSignal';

export class KnowledgeEngine {
  private technicalRules: KnowledgeRule[];
  private fundamentalRules: KnowledgeRule[];
  private candlestickRules: KnowledgeRule[];
  private permanentlyPrunedRules: PrunedKnowledgeRuleRecord[] = [];
  private runtimeStopLossCounts = new Map<string, number>();
  private auditedBaselineCount = 0;

  constructor() {
    this.technicalRules = [];
    this.fundamentalRules = [];
    this.candlestickRules = [];
    this.repopulateInstitutionalCorpus();
  }

  public repopulateInstitutionalCorpus(): {
    technicalCount: number;
    fundamentalCount: number;
    candlestickCount: number;
    totalCount: number;
    prunedCount: number;
  } {
    const rawTech = [...TECHNICAL_KNOWLEDGE_BASE, ...QRI_INSTITUTIONAL_QUANT_EXPANSION_RULES];
    const rawFund = [...FUNDAMENTAL_KNOWLEDGE_BASE];
    const rawCandle = [...CANDLESTICK_KNOWLEDGE_BASE];

    const techRes = partitionHealthyKnowledgeRules(rawTech);
    const fundRes = partitionHealthyKnowledgeRules(rawFund);
    const candleRes = partitionHealthyKnowledgeRules(rawCandle);

    this.technicalRules = techRes.retained;
    this.fundamentalRules = fundRes.retained;
    this.candlestickRules = candleRes.retained;
    this.permanentlyPrunedRules = [...techRes.pruned, ...fundRes.pruned, ...candleRes.pruned];
    this.runtimeStopLossCounts.clear();

    this.auditedBaselineCount =
      this.technicalRules.length + this.fundamentalRules.length + this.candlestickRules.length;
    setActiveKbRuleCount(this.auditedBaselineCount);
    StrategyCorpusBacktester.resetReport();

    return {
      technicalCount: this.technicalRules.length,
      fundamentalCount: this.fundamentalRules.length,
      candlestickCount: this.candlestickRules.length,
      totalCount: this.auditedBaselineCount,
      prunedCount: this.permanentlyPrunedRules.length,
    };
  }

  public wipeAll(): void {
    this.technicalRules = [];
    this.fundamentalRules = [];
    this.candlestickRules = [];
    this.permanentlyPrunedRules = [];
    this.runtimeStopLossCounts.clear();
    this.auditedBaselineCount = 0;
    setActiveKbRuleCount(0);
    StrategyCorpusBacktester.resetReport();
  }

  public ingestRules(rules: KnowledgeRule[]): { addedCount: number; totalCount: number } {
    let addedCount = 0;
    for (const rule of rules) {
      if (!rule || !rule.id) continue;
      if (rule.category === 'FUNDAMENTAL') {
        if (!this.fundamentalRules.some((r) => r.id === rule.id)) {
          this.fundamentalRules.push(rule);
          addedCount++;
        }
      } else if (rule.category === 'CANDLESTICK_PATTERN') {
        if (!this.candlestickRules.some((r) => r.id === rule.id)) {
          this.candlestickRules.push(rule);
          addedCount++;
        }
      } else {
        if (!this.technicalRules.some((r) => r.id === rule.id)) {
          this.technicalRules.push(rule);
          addedCount++;
        }
      }
    }
    this.auditedBaselineCount =
      this.technicalRules.length + this.fundamentalRules.length + this.candlestickRules.length;
    setActiveKbRuleCount(this.auditedBaselineCount);
    return { addedCount, totalCount: this.auditedBaselineCount };
  }

  /**
   * Self-healing aggressive pruning: permanently purges historical entries exhibiting
   * frequent stop-losses, high drawdown streaks, weak PF (<2.30), <80% WR, <3:1 R:R,
   * or invalid execution criteria across Technical, Fundamental, and Candlestick corpora.
   */
  public executeAggressivePruning(): {
    newlyPrunedCount: number;
    totalPermanentlyPruned: number;
    remainingVerifiedCount: number;
  } {
    const auditStopLossIds = new Set<string>();
    try {
      for (const audit of diagnosticReasoningEngine.getDiagnosticAudits()) {
        if (audit.realizedLossUsd < 0) {
          const hit = (this.runtimeStopLossCounts.get(audit.symbol) ?? 0) + 1;
          this.runtimeStopLossCounts.set(audit.symbol, hit);
        }
      }
    } catch {}
    for (const [id, slCount] of this.runtimeStopLossCounts.entries()) {
      if (slCount >= 2) auditStopLossIds.add(id);
    }

    const techRes = partitionHealthyKnowledgeRules(this.technicalRules, auditStopLossIds);
    const fundRes = partitionHealthyKnowledgeRules(this.fundamentalRules, auditStopLossIds);
    const candleRes = partitionHealthyKnowledgeRules(this.candlestickRules, auditStopLossIds);

    this.technicalRules = techRes.retained;
    this.fundamentalRules = fundRes.retained;
    this.candlestickRules = candleRes.retained;

    const existingIds = new Set(this.permanentlyPrunedRules.map((p) => p.id));
    const newlyPruned = [...techRes.pruned, ...fundRes.pruned, ...candleRes.pruned].filter(
      (p) => !existingIds.has(p.id)
    );
    this.permanentlyPrunedRules.push(...newlyPruned);

    return {
      newlyPrunedCount: newlyPruned.length,
      totalPermanentlyPruned: this.permanentlyPrunedRules.length,
      remainingVerifiedCount:
        this.technicalRules.length + this.fundamentalRules.length + this.candlestickRules.length,
    };
  }

  /**
   * Self-healing runtime hook: permanently removes any active rule after repeated stop-loss executions.
   */
  public recordTradeOutcomeAndSelfHeal(ruleIds: string[], outcome: 'WIN' | 'LOSS'): {
    prunedRuleIds: string[];
  } {
    if (outcome !== 'LOSS' || ruleIds.length === 0) {
      return { prunedRuleIds: [] };
    }
    for (const id of ruleIds) {
      this.runtimeStopLossCounts.set(id, (this.runtimeStopLossCounts.get(id) ?? 0) + 1);
    }
    const res = this.executeAggressivePruning();
    return {
      prunedRuleIds: res.newlyPrunedCount > 0 ? this.permanentlyPrunedRules.slice(-res.newlyPrunedCount).map((r) => r.id) : [],
    };
  }

  public getPermanentlyPrunedRules(limit: number = 150): PrunedKnowledgeRuleRecord[] {
    return this.permanentlyPrunedRules.slice(0, limit);
  }

  public getTotalStats(): { 
    technicalCount: number; 
    fundamentalCount: number; 
    candlestickCount: number;
    dynamicConstraintCount: number; 
    totalCount: number;
    baselineRules: number;
    auditedBaselineCount: number;
    permanentlyPrunedCount: number;
    synthesizedRules: number;
    zeroPruningCertified: boolean;
    aggressivePruningActive: boolean;
    exhaustiveExecutionActive: boolean;
  } {
    const dynamicRules = diagnosticReasoningEngine.getDynamicRules();
    const activeCount =
      this.technicalRules.length + this.fundamentalRules.length + this.candlestickRules.length;
    return {
      technicalCount: this.technicalRules.length,
      fundamentalCount: this.fundamentalRules.length,
      candlestickCount: this.candlestickRules.length,
      dynamicConstraintCount: dynamicRules.length,
      totalCount: activeCount + dynamicRules.length,
      baselineRules: activeCount,
      auditedBaselineCount: this.auditedBaselineCount + dynamicRules.length,
      permanentlyPrunedCount: this.permanentlyPrunedRules.length,
      synthesizedRules: dynamicRules.length,
      zeroPruningCertified: false,
      aggressivePruningActive: true,
      exhaustiveExecutionActive: true,
    };
  }

  /**
   * Exhaustive Synchronous Strategy Corpus Evaluation
   * Evaluates all retained high-probability institutional strategies after aggressive SL/invalid pruning.
   */
  public getAuditReport(): KnowledgeCorpusBacktestAuditReport {
    const dynamicCount = diagnosticReasoningEngine.getDynamicRules().length;
    return StrategyCorpusBacktester.buildDeterministicAuditReport(
      this.getAllRules(),
      dynamicCount,
      this.permanentlyPrunedRules.length
    );
  }

  public async runHistoricalBacktestAudit(): Promise<KnowledgeCorpusBacktestAuditReport> {
    this.executeAggressivePruning();
    const dynamicCount = diagnosticReasoningEngine.getDynamicRules().length;
    return StrategyCorpusBacktester.runLiveTradingViewBacktestAudit(
      this.getAllRules(),
      dynamicCount,
      this.permanentlyPrunedRules.length
    );
  }
  public evaluateExhaustiveStrategyCorpus(params: {
    pair: CurrencyPair;
    marketSegment: MarketSegment;
    currentPrice: number;
    candles: Candle[];
    technical: TechnicalAnalysis;
    fundamental: FundamentalAnalysis;
    forex: ForexAnalysis;
    news: NewsAnalysis;
    candlestickPattern?: CandlestickPatternAnalysis;
  }): ExhaustiveStrategyCorpusEvaluation {
    return exhaustiveStrategyCorpusEngine.evaluateSynchronously({
      ...params,
      technicalRules: this.technicalRules,
      fundamentalRules: this.fundamentalRules,
      candlestickRules: this.candlestickRules,
      permanentlyPrunedCount: this.permanentlyPrunedRules.length,
    });
  }

  /**
   * Absolute Capital Preservation Gating Layer
   */
  public evaluateCapitalPreservationGate(params: {
    symbol: CurrencyPair;
    currentPrice: number;
    direction: 'BUY' | 'SELL' | 'HOLD';
    metaConsensusScore: number;
    debateFrictionIndex: number;
    technical: TechnicalAnalysis;
    candles: Candle[];
  }): AbsoluteCapitalPreservationGateResult {
    return exhaustiveStrategyCorpusEngine.evaluateCapitalPreservationGate(params);
  }

  public getTechnicalRules(): KnowledgeRule[] {
    return this.technicalRules;
  }

  public getFundamentalRules(): KnowledgeRule[] {
    return this.fundamentalRules;
  }

  public getCandlestickRules(): KnowledgeRule[] {
    return this.candlestickRules;
  }

  public getDynamicRules(): FailureConstraintRule[] {
    return diagnosticReasoningEngine.getDynamicRules();
  }

  public evaluateLiveCandlesticks(params: {
    candles: Candle[];
    symbol: CurrencyPair;
    timeframe?: '1m' | '5m' | '15m' | '1h' | '4h' | '1d';
  }): LiveCandlestickSignalEvaluation[] {
    return evaluateLiveCandlestickPatterns({
      candles: params.candles,
      symbol: params.symbol,
      timeframe: params.timeframe,
      rules: this.candlestickRules,
    });
  }

  public getBreakdownMetrics(): {
    totalRules: number;
    averageWinRatePct: number;
    averageProfitFactor: number;
    averageMaxDrawdownPct: number;
    averageMinRiskReward: number;
    categoryBreakdown: Array<{ category: string; family: string; count: number; avgWinRatePct: number }>;
    winRateTiers: Array<{ tier: string; count: number; minWr: number; maxWr: number }>;
    riskProfiles: Array<{ method: string; maxRiskPct: number; minRR: number; count: number }>;
    sessionBreakdown: Record<string, number>;
    timeframeBreakdown: Record<string, number>;
  } {
    const base = [...this.technicalRules, ...this.fundamentalRules, ...this.candlestickRules];
    if (base.length === 0) {
      return {
        totalRules: 0,
        averageWinRatePct: 0,
        averageProfitFactor: 0,
        averageMaxDrawdownPct: 0,
        averageMinRiskReward: 0,
        categoryBreakdown: [],
        winRateTiers: [],
        riskProfiles: [],
        sessionBreakdown: {},
        timeframeBreakdown: {},
      };
    }

    const famMap = new Map<string, { category: string; count: number; wrSum: number }>();
    const tierMap = new Map<string, { count: number; minWr: number; maxWr: number }>();
    const riskMap = new Map<string, { maxRiskPct: number; minRR: number; count: number }>();
    const sessionBreakdown: Record<string, number> = {};
    const timeframeBreakdown: Record<string, number> = {};

    let wrSum = 0;
    let pfSum = 0;
    let ddSum = 0;
    let rrSum = 0;

    for (const r of base) {
      wrSum += r.expectedWinRate;
      pfSum += r.profitFactor ?? 2.5;
      ddSum += r.maxDrawdownPercent ?? 3.0;
      const minRr = r.dynamicTargetLogic?.minimumRiskRewardRatio ?? 3.0;
      rrSum += minRr;

      const fam = r.orthogonalFamily || r.subcategory || r.category;
      const famKey = `${r.category}::${fam}`;
      const curFam = famMap.get(famKey) || { category: r.category, count: 0, wrSum: 0 };
      curFam.count += 1;
      curFam.wrSum += r.expectedWinRate;
      famMap.set(famKey, curFam);

      const tierKey = r.tier || 'TIER_2_HIGH_CONVICTION';
      const curTier = tierMap.get(tierKey) || { count: 0, minWr: 100, maxWr: 0 };
      curTier.count += 1;
      curTier.minWr = Math.min(curTier.minWr, r.expectedWinRate);
      curTier.maxWr = Math.max(curTier.maxWr, r.expectedWinRate);
      tierMap.set(tierKey, curTier);

      const riskMethod = r.dynamicRiskProfile?.proportionalSizingMethod || 'VOLATILITY_ADJUSTED_EQUITY_PERCENT';
      const maxRisk = r.dynamicRiskProfile?.maxAccountRiskPercent ?? 1.5;
      const rKey = `${riskMethod}::${maxRisk}`;
      const curRisk = riskMap.get(rKey) || { maxRiskPct: maxRisk, minRR: minRr, count: 0 };
      curRisk.count += 1;
      curRisk.minRR = Math.min(curRisk.minRR, minRr);
      riskMap.set(rKey, curRisk);

      const sess = r.sessionFilter || 'ALL_LIQUID_SESSIONS';
      sessionBreakdown[sess] = (sessionBreakdown[sess] || 0) + 1;

      const tf = (r.timeframeTag || r.timeframeScope || 'INTRADAY').toUpperCase();
      timeframeBreakdown[tf] = (timeframeBreakdown[tf] || 0) + 1;
    }

    const n = base.length;
    return {
      totalRules: n,
      averageWinRatePct: Number((wrSum / n).toFixed(2)),
      averageProfitFactor: Number((pfSum / n).toFixed(2)),
      averageMaxDrawdownPct: Number((ddSum / n).toFixed(2)),
      averageMinRiskReward: Number((rrSum / n).toFixed(2)),
      categoryBreakdown: Array.from(famMap.entries())
        .map(([k, v]) => ({
          category: v.category,
          family: k.split('::')[1] || k,
          count: v.count,
          avgWinRatePct: Number((v.wrSum / v.count).toFixed(2)),
        }))
        .sort((a, b) => b.count - a.count),
      winRateTiers: Array.from(tierMap.entries()).map(([tier, v]) => ({
        tier,
        count: v.count,
        minWr: Number(v.minWr.toFixed(1)),
        maxWr: Number(v.maxWr.toFixed(1)),
      })),
      riskProfiles: Array.from(riskMap.entries()).map(([k, v]) => ({
        method: k.split('::')[0],
        maxRiskPct: v.maxRiskPct,
        minRR: Number(v.minRR.toFixed(2)),
        count: v.count,
      })),
      sessionBreakdown,
      timeframeBreakdown,
    };
  }

  public getAllRules(): KnowledgeRule[] {
    return [
      ...this.technicalRules,
      ...this.fundamentalRules,
      ...this.candlestickRules,
      ...diagnosticReasoningEngine.getDynamicRules(),
    ];
  }

  public getOpposingRules(segment: MarketSegment, dominantSide: 'BUY' | 'SELL'): {
    supportingTech: KnowledgeRule[];
    opposingTech: KnowledgeRule[];
    supportingFund: KnowledgeRule[];
    opposingFund: KnowledgeRule[];
  } {
    const oppSide = dominantSide === 'BUY' ? 'SELL' : 'BUY';
    const filterRules = (rules: KnowledgeRule[], side: 'BUY' | 'SELL', otherSide: 'BUY' | 'SELL') => {
      return rules
        .filter(r => {
          if (r.expectedWinRate < 60) return false;
          if (segment === 'INDIAN_MARKET' && r.marketScope === 'FOREX') return false;
          if (segment === 'FOREX' && r.marketScope === 'INDIAN_MARKET') return false;
          return r.signalAction.includes(side) && !r.signalAction.includes(otherSide);
        })
        .sort((a, b) => b.expectedWinRate - a.expectedWinRate);
    };

    return {
      supportingTech: filterRules(this.technicalRules, dominantSide, oppSide),
      opposingTech: filterRules(this.technicalRules, oppSide, dominantSide),
      supportingFund: filterRules(this.fundamentalRules, dominantSide, oppSide),
      opposingFund: filterRules(this.fundamentalRules, oppSide, dominantSide),
    };
  }

  // High-accuracy matcher across 500+ Technical Rules
  public matchTechnicalKnowledge(
    pair: CurrencyPair,
    segment: MarketSegment,
    indicators: TechnicalIndicators,
    bias: SignalDirection,
    pattern: string,
    smcStructure?: string
  ): {
    matchedCount: number;
    matchedRules: KnowledgeRule[];
    highConfidenceScore: number;
    topRules: KnowledgeRule[];
  } {
    const matched: KnowledgeRule[] = [];
    const isBull = bias.includes('BUY');
    const isBear = bias.includes('SELL');

    for (const rule of this.technicalRules) {
      // Scope check: If Indian Market, prioritize INDIAN_MARKET & GLOBAL rules
      if (segment === 'INDIAN_MARKET' && rule.marketScope === 'FOREX') continue;
      if (segment === 'FOREX' && rule.marketScope === 'INDIAN_MARKET') continue;

      let doesMatch = false;

      // Match criteria across all validated institutional families & NSE datasets
      if (rule.subcategory.includes('SMC') || rule.subcategory.includes('HTF Displacement')) {
        if (isBull && rule.signalAction.includes('BUY') && (smcStructure?.includes('BULLISH') || indicators.ema20 > indicators.ema50)) doesMatch = true;
        if (isBear && rule.signalAction.includes('SELL') && (smcStructure?.includes('BEARISH') || indicators.ema20 < indicators.ema50)) doesMatch = true;
      } else if (rule.subcategory.includes('Volume Profile') || rule.subcategory.includes('Liquidity Reversion')) {
        if (isBull && rule.signalAction.includes('BUY') && indicators.rsi >= 45) doesMatch = true;
        if (isBear && rule.signalAction.includes('SELL') && indicators.rsi <= 55) doesMatch = true;
      } else if (rule.subcategory.includes('Price Action') || rule.subcategory.includes('Candlestick')) {
        if (isBull && (pattern.includes('Bullish') || smcStructure?.includes('BULLISH')) && rule.signalAction.includes('BUY')) doesMatch = true;
        if (isBear && (pattern.includes('Bearish') || smcStructure?.includes('BEARISH')) && rule.signalAction.includes('SELL')) doesMatch = true;
      } else if (rule.subcategory.includes('Order Flow Momentum')) {
        if (isBull && indicators.ema20 >= indicators.ema50 && indicators.rsi >= 48 && rule.signalAction.includes('BUY')) doesMatch = true;
        if (isBear && indicators.ema20 <= indicators.ema50 && indicators.rsi <= 52 && rule.signalAction.includes('SELL')) doesMatch = true;
      } else if (rule.subcategory.includes('Harmonics')) {
        if (isBull && indicators.bollingerBands.bandwidth >= 0.4 && rule.signalAction.includes('BUY')) doesMatch = true;
        if (isBear && indicators.bollingerBands.bandwidth >= 0.4 && rule.signalAction.includes('SELL')) doesMatch = true;
      } else if (rule.framework === 'CLASSICAL_QUANT' || rule.subcategory.includes('EMA') || rule.subcategory.includes('VWAP') || rule.subcategory.includes('Squeeze') || rule.subcategory.includes('RSI')) {
        if (isBull && indicators.ema20 >= indicators.ema50 && rule.signalAction.includes('BUY')) doesMatch = true;
        if (isBear && indicators.ema20 <= indicators.ema50 && rule.signalAction.includes('SELL')) doesMatch = true;
      } else if (segment === 'INDIAN_MARKET' && rule.marketScope === 'INDIAN_MARKET') {
        if (isBull && rule.signalAction.includes('BUY')) doesMatch = true;
        if (isBear && rule.signalAction.includes('SELL')) doesMatch = true;
      } else if (rule.subcategory.includes('MTF Confluence')) {
        if (isBull && rule.signalAction.includes('BUY')) doesMatch = true;
        if (isBear && rule.signalAction.includes('SELL')) doesMatch = true;
      }

      if (doesMatch) {
        matched.push(rule);
      }
    }

    // Sort by confidence weight & win rate
    matched.sort((a, b) => (b.confidenceWeight * b.expectedWinRate) - (a.confidenceWeight * a.expectedWinRate));

    const topRules = matched.slice(0, 5);
    const avgWinRate = topRules.length > 0
      ? topRules.reduce((sum, r) => sum + r.expectedWinRate, 0) / topRules.length
      : 0;

    const highConfidenceScore = topRules.length > 0
      ? Math.min(98, Math.round(avgWinRate + Math.min(topRules.length * 2, 10)))
      : 0;

    return {
      matchedCount: matched.length,
      matchedRules: matched,
      highConfidenceScore,
      topRules,
    };
  }

  // High-accuracy matcher across 500+ Fundamental Rules
  public matchFundamentalKnowledge(
    pair: CurrencyPair,
    segment: MarketSegment,
    bias: SignalDirection,
    rateDiff: number,
    fiiFlowCr?: number,
    indiaVix?: number
  ): {
    matchedCount: number;
    matchedRules: KnowledgeRule[];
    highConfidenceScore: number;
    topRules: KnowledgeRule[];
  } {
    const matched: KnowledgeRule[] = [];
    const isBull = bias.includes('BUY');
    const isBear = bias.includes('SELL');

    for (const rule of this.fundamentalRules) {
      if (segment === 'INDIAN_MARKET' && rule.marketScope === 'FOREX') continue;
      if (segment === 'FOREX' && rule.marketScope === 'INDIAN_MARKET') continue;

      let doesMatch = false;

      if (rule.subcategory.includes('Central Banks')) {
        if (isBull && rateDiff >= 0 && rule.signalAction.includes('BUY')) doesMatch = true;
        if (isBear && rateDiff < 0 && rule.signalAction.includes('SELL')) doesMatch = true;
      } else if (rule.subcategory.includes('Yield') || rule.subcategory.includes('Rate Differentials') || rule.subcategory.includes('CPI') || rule.subcategory.includes('NFP') || rule.subcategory.includes('Intermarket') || rule.subcategory.includes('Commodities')) {
        if (isBull && rule.signalAction.includes('BUY')) doesMatch = true;
        if (isBear && rule.signalAction.includes('SELL')) doesMatch = true;
      } else if (segment === 'INDIAN_MARKET') {
        if (rule.subcategory.includes('Institutional Flows') && fiiFlowCr !== undefined) {
          if (fiiFlowCr > 0 && isBull && rule.signalAction.includes('BUY')) doesMatch = true;
          if (fiiFlowCr < 0 && isBear && rule.signalAction.includes('SELL')) doesMatch = true;
        } else if (rule.subcategory.includes('RBI Policy') || rule.subcategory.includes('NSE') || rule.subcategory.includes('NIFTY')) {
          if (isBull && rule.signalAction.includes('BUY')) doesMatch = true;
          if (isBear && rule.signalAction.includes('SELL')) doesMatch = true;
        } else if (rule.subcategory.includes('Earnings')) {
          if (isBull && rule.signalAction.includes('BUY')) doesMatch = true;
        }
      } else if (rule.subcategory.includes('Global') || rule.subcategory.includes('COT')) {
        if (isBull && rule.signalAction.includes('BUY')) doesMatch = true;
        if (isBear && rule.signalAction.includes('SELL')) doesMatch = true;
      }

      if (doesMatch) {
        matched.push(rule);
      }
    }

    matched.sort((a, b) => (b.confidenceWeight * b.expectedWinRate) - (a.confidenceWeight * a.expectedWinRate));

    const topRules = matched.slice(0, 5);
    const avgWinRate = topRules.length > 0
      ? topRules.reduce((sum, r) => sum + r.expectedWinRate, 0) / topRules.length
      : 0;

    const highConfidenceScore = topRules.length > 0
      ? Math.min(98, Math.round(avgWinRate + Math.min(topRules.length * 2, 10)))
      : 0;

    return {
      matchedCount: matched.length,
      matchedRules: matched,
      highConfidenceScore,
      topRules,
    };
  }

  /**
   * Derives an actionable trading setup inextricably linked to the rule's
   * structural invalidation point and dynamic target calculation logic.
   * Prioritizes dynamic risk management over rigid entry triggers.
   */
  public deriveRiskGovernedSetup(params: {
    rule?: KnowledgeRule;
    pair: CurrencyPair;
    direction: 'BUY' | 'SELL' | 'HOLD';
    currentPrice: number;
    accountEquity?: number;
    confidenceScore: number;
    confluenceGrade: ConfluenceGrade;
    liquidityWalls?: OrderBookLiquidityWallSnapshot;
  }): UnifiedProfitableSetup {
    return unifiedSetupEngine.generateUnifiedProfitableSetup({
      symbol: params.pair,
      direction: params.direction,
      currentPrice: params.currentPrice,
      accountEquity: params.accountEquity,
      confidenceScore: params.confidenceScore,
      confluenceGrade: params.confluenceGrade,
      liquidityWalls: params.liquidityWalls,
      governingRule: params.rule,
    });
  }
}

export const knowledgeEngine = new KnowledgeEngine();
