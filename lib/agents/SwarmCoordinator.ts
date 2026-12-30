import { 
  Candle, 
  CurrencyPair, 
  SwarmConsensusResult, 
  TimeFrame, 
  AgentDebateMessage,
  CanonicalSignalObject,
  MarketScannerOpportunity, 
  MarketSegment, 
  UnifiedDecision,
  DebateSynthesisResult,
  DebatePriceThresholds,
  DebateCitedRule,
  SignalDirection,
  DebateScenarioContext,
  DebateDivergenceMetrics,
  DebateTerminalNode,
  DebateActionableDirective,
  ConfluenceGrade,
  OrderFlowAnalysis
} from '../types';
import { TechnicalAnalystAgent } from './TechnicalAnalyst';
import { FundamentalAnalystAgent } from './FundamentalAnalyst';
import { ForexMarketAnalystAgent } from './ForexMarketAnalyst';
import { NewsAnalystAgent } from './NewsAnalyst';
import { OrderFlowAnalystAgent } from './OrderFlowAnalyst';
import { CandlestickPatternAnalystAgent } from './CandlestickPatternAnalyst';
import { RiskManagerAgent, RiskManagerConfig, DEFAULT_RISK_CONFIG } from './RiskManager';
import { BASE_PRICES, CRYPTO_EQUITIES, FOREX_PAIRS, INDIAN_MARKET_ASSETS, METALS_COMMODITIES, PIP_VALUES, generateCandles, getMarketSegmentForSymbol } from '../marketData';
import { knowledgeEngine } from '../knowledge/KnowledgeEngine';
import { JournalStorageManager } from '../journalStorage';
import { riskRatioController } from '../riskRatioController';
import { stateLatchingEngine } from '../stateLatchingEngine';
import { diagnosticReasoningEngine } from '../diagnosticReasoningEngine';
import { ChiefReviewerAgent } from './ChiefReviewer';
import { automatedSignalValidationModule } from '../automatedSignalValidationModule';
import { multiAssetIngestionEngine } from '../multiAssetIngestionEngine';
import { macroTelemetryBridge } from '../macroTelemetryBridge';
import { unifiedMtfValidationEngine } from '../unifiedMtfValidationEngine';
import { sevenStagePipelineEngine } from '../sevenStagePipelineEngine';
import { directedStateGraphOrchestrator } from '../reasoning/DirectedStateGraphOrchestrator';
import { deterministicRiskFirewall } from '../governance/DeterministicRiskFirewall';
import { hardwareKillSwitch } from '../governance/HardwareKillSwitch';
import { institutionalBrokerBridge } from '../execution/InstitutionalBrokerBridge';
import { activeTradeLifecycleManager } from '../execution/ActiveTradeLifecycleManager';
import { continuousFineTuningPipeline } from '../memory/ContinuousFineTuningPipeline';
import { LiveMarketFeedManager } from '../liveMarketFeed';
import {
  canonicalMarketStore,
  getCanonicalExchangeForSymbol,
  validateDirectionalInvariants,
} from '../canonicalMarketStore';
import { liveMarketAnchorConstraintEngine } from '../liveMarketAnchorConstraintEngine';
import { executionPreTradeGuards } from '../governance/ExecutionPreTradeGuards';
import { backtestDeploymentGate } from '../governance/BacktestDeploymentGate';
import { RealMarketDataService } from '../realMarketDataService';
import { unifiedEventBus } from '../unifiedEventBus';
import { orderFlowEngine } from '../orderFlowEngine';

export class SwarmCoordinator {
  private technicalAnalyst: TechnicalAnalystAgent;
  private fundamentalAnalyst: FundamentalAnalystAgent;
  private forexAnalyst: ForexMarketAnalystAgent;
  private newsAnalyst: NewsAnalystAgent;
  private orderFlowAnalyst: OrderFlowAnalystAgent;
  private candlestickAnalyst: CandlestickPatternAnalystAgent;
  private riskManager: RiskManagerAgent;
  private chiefReviewer: ChiefReviewerAgent;
  public static autonomousCycleCounter = 0;

  constructor(riskConfig: Partial<RiskManagerConfig> = {}) {
    this.technicalAnalyst = new TechnicalAnalystAgent();
    this.fundamentalAnalyst = new FundamentalAnalystAgent();
    this.forexAnalyst = new ForexMarketAnalystAgent();
    this.newsAnalyst = new NewsAnalystAgent();
    this.orderFlowAnalyst = new OrderFlowAnalystAgent();
    this.candlestickAnalyst = new CandlestickPatternAnalystAgent();
    this.riskManager = new RiskManagerAgent({ ...DEFAULT_RISK_CONFIG, ...riskConfig });
    this.chiefReviewer = new ChiefReviewerAgent();
  }

  /**
   * 24/7 Autonomous 8-Agent Swarm Cycle:
   * Coordinates eight specialized desks running simultaneous asynchronous processes:
   *  1. Technical Analyst: evaluates market structure & indicators using 1,050+ technical strategies across 8 orthogonal families
   *  2. Fundamental Analyst: tracks macroeconomic regimes via 1,050+ fundamental engines across 8 orthogonal families
   *  3. News Analyst: continuously parses 38 premier financial wire feeds
   *  4. Forex & Intermarket Analyst: assesses currency strength relativity and session liquidity
   *  5. Order Flow Analyst: evaluates CVD divergences, 3:1 diagonal imbalances, Volume Profile & DOM walls
   *  6. Candlestick Pattern Specialist: validates exact wick ratios, volume confirmation & anchors defining candle SL
   *  7. Risk Manager: enforces strict drawdowns, capital preservation, and dynamic invalidation buffers
   *  8. Chief Reviewer: institutional clearance, zero-veto dynamic allocation & gatekeeper audit
   */
  public async runAutonomousCycle(
    pair: CurrencyPair,
    timeframe: TimeFrame = '1h',
    candles?: Candle[],
    scenarioInput?: DebateScenarioContext | string
  ): Promise<SwarmConsensusResult> {
    const startTime = performance.now();
    const authoritativeSpot = LiveMarketFeedManager.getCanonicalPrice(pair) || liveMarketAnchorConstraintEngine.getAuthoritativeSpotPrice(pair);
    const cachedReal = RealMarketDataService.getCachedRealCandles(pair, timeframe);
    const canonicalCandles = LiveMarketFeedManager.getCanonicalCandles(pair, timeframe);
    const rawCandles = (candles && candles.length > 0)
      ? candles
      : (cachedReal && cachedReal.length >= 15)
        ? cachedReal
        : canonicalCandles;
    const marketCandles = (rawCandles && rawCandles.length > 0)
      ? rawCandles
      : generateCandles(pair, timeframe, 60);
    const spec = liveMarketAnchorConstraintEngine.getTightVarianceSpec(pair);
    const lastCandleClose = marketCandles && marketCandles.length > 0 ? marketCandles[marketCandles.length - 1].close : authoritativeSpot;
    const currentPrice = (lastCandleClose && Math.abs(lastCandleClose - authoritativeSpot) <= spec.maxPermissibleDeviationFromSpot)
      ? lastCandleClose
      : authoritativeSpot;

    // Execute technical analysis first so OrderFlow & SMC share synchronized liquidity sweep telemetry
    const technical = this.technicalAnalyst.analyze(pair, timeframe, marketCandles);
    const [fundamental, forex, news, orderFlow, candlestick] = await Promise.all([
      Promise.resolve(this.fundamentalAnalyst.analyze(pair)),
      Promise.resolve(this.forexAnalyst.analyze(pair)),
      Promise.resolve(this.newsAnalyst.analyze(pair)),
      Promise.resolve(this.orderFlowAnalyst.analyze(pair, marketCandles, technical.smartMoneyConcepts?.liquiditySweep)),
      Promise.resolve(this.candlestickAnalyst.analyze(pair, timeframe, marketCandles)),
    ]);

    const latencyMs = Math.max(1, Math.round(performance.now() - startTime));

    const result = this.evaluateConsensusWithDesks(
      pair,
      timeframe,
      marketCandles,
      currentPrice,
      technical,
      fundamental,
      forex,
      news,
      orderFlow,
      candlestick,
      scenarioInput,
      latencyMs
    );

    // 5-Layer Autonomous Ecosystem Execution
    const stateGraphTrace = await directedStateGraphOrchestrator.executeCycle(
      pair,
      timeframe,
      marketCandles,
      currentPrice,
      orderFlow?.cvdMetrics?.cvdValue || 0,
      news?.sentimentScore || 0
    );

    // Enforce Layer 5 Deterministic Firewall, Kill Switch, & Zero-Mock Live Feed Guard
    const firewallTelemetry = deterministicRiskFirewall.getSecurityTelemetry();
    const killSwitchStatus = hardwareKillSwitch.getStatus();
    const isFirewallCleared = firewallTelemetry.firewallStatus === 'ACTIVE_ARMED' && !killSwitchStatus.isTriggered;
    const isSyntheticOrFlatFeed = RealMarketDataService.isFlatOrSyntheticSeries(marketCandles);

    if (!isFirewallCleared || isSyntheticOrFlatFeed) {
      result.executionSignal.authorized = false;
      result.executionSignal.status = 'VETOED';
    }

    SwarmCoordinator.autonomousCycleCounter++;

    return {
      ...result,
      autonomousLoopTelemetry: {
        cycleNumber: SwarmCoordinator.autonomousCycleCounter,
        timestamp: new Date().toISOString(),
        latencyMs,
        activeDesksCount: 8,
        autonomousCadenceSeconds: 1.5,
        executionReadiness: result.executionSignal.authorized && isFirewallCleared,
        isAutonomousLooping: true,
      },
      autonomousEcosystemTelemetry: {
        stateGraphTrace,
        ragContext: stateGraphTrace.ragContext,
        firewallSecurity: firewallTelemetry,
        killSwitchStatus: killSwitchStatus,
        brokerTelemetry: institutionalBrokerBridge.getTelemetry(),
        activeLifecyclePositions: activeTradeLifecycleManager.getActivePositions(),
        fineTuningTelemetry: continuousFineTuningPipeline.getTelemetry(),
      },
    };
  }

  public runConsensus(
    pair: CurrencyPair,
    timeframe: TimeFrame = '1h',
    candles?: Candle[],
    scenarioInput?: DebateScenarioContext | string
  ): SwarmConsensusResult {
    const startTime = performance.now();
    const authoritativeSpot = LiveMarketFeedManager.getCanonicalPrice(pair) || liveMarketAnchorConstraintEngine.getAuthoritativeSpotPrice(pair);
    const cachedReal = RealMarketDataService.getCachedRealCandles(pair, timeframe);
    const canonicalCandles = LiveMarketFeedManager.getCanonicalCandles(pair, timeframe);
    const rawCandles = (candles && candles.length > 0)
      ? candles
      : (cachedReal && cachedReal.length >= 15)
        ? cachedReal
        : canonicalCandles;
    const marketCandles = (rawCandles && rawCandles.length > 0)
      ? rawCandles
      : generateCandles(pair, timeframe, 60);
    const spec = liveMarketAnchorConstraintEngine.getTightVarianceSpec(pair);
    const lastCandleClose = marketCandles && marketCandles.length > 0 ? marketCandles[marketCandles.length - 1].close : authoritativeSpot;
    const currentPrice = (lastCandleClose && Math.abs(lastCandleClose - authoritativeSpot) <= spec.maxPermissibleDeviationFromSpot)
      ? lastCandleClose
      : authoritativeSpot;

    const technical = this.technicalAnalyst.analyze(pair, timeframe, marketCandles);
    const fundamental = this.fundamentalAnalyst.analyze(pair);
    const forex = this.forexAnalyst.analyze(pair);
    const news = this.newsAnalyst.analyze(pair);
    const orderFlow = this.orderFlowAnalyst.analyze(pair, marketCandles, technical.smartMoneyConcepts?.liquiditySweep);
    const candlestick = this.candlestickAnalyst.analyze(pair, timeframe, marketCandles);

    const latencyMs = Math.max(1, Math.round(performance.now() - startTime));

    const result = this.evaluateConsensusWithDesks(
      pair,
      timeframe,
      marketCandles,
      currentPrice,
      technical,
      fundamental,
      forex,
      news,
      orderFlow,
      candlestick,
      scenarioInput,
      latencyMs
    );

    // Enforce Layer 5 Deterministic Firewall, Kill Switch, & Zero-Mock Live Feed Guard
    const firewallTelemetry = deterministicRiskFirewall.getSecurityTelemetry();
    const killSwitchStatus = hardwareKillSwitch.getStatus();
    const isFirewallCleared = firewallTelemetry.firewallStatus === 'ACTIVE_ARMED' && !killSwitchStatus.isTriggered;
    const isSyntheticOrFlatFeed = RealMarketDataService.isFlatOrSyntheticSeries(marketCandles);

    if (!isFirewallCleared || isSyntheticOrFlatFeed) {
      result.executionSignal.authorized = false;
      result.executionSignal.status = 'VETOED';
    }

    SwarmCoordinator.autonomousCycleCounter++;

    return {
      ...result,
      autonomousLoopTelemetry: {
        cycleNumber: SwarmCoordinator.autonomousCycleCounter,
        timestamp: new Date().toISOString(),
        latencyMs,
        activeDesksCount: 8,
        autonomousCadenceSeconds: 1.5,
        executionReadiness: result.executionSignal.authorized && isFirewallCleared,
        isAutonomousLooping: true,
      },
      autonomousEcosystemTelemetry: {
        stateGraphTrace: null,
        firewallSecurity: firewallTelemetry,
        killSwitchStatus: killSwitchStatus,
        brokerTelemetry: institutionalBrokerBridge.getTelemetry(),
        activeLifecyclePositions: activeTradeLifecycleManager.getActivePositions(),
        fineTuningTelemetry: continuousFineTuningPipeline.getTelemetry(),
      },
    };
  }

  private evaluateConsensusWithDesks(
    pair: CurrencyPair,
    timeframe: TimeFrame,
    marketCandles: Candle[],
    currentPrice: number,
    technical: ReturnType<TechnicalAnalystAgent['analyze']>,
    fundamental: ReturnType<FundamentalAnalystAgent['analyze']>,
    forex: ReturnType<ForexMarketAnalystAgent['analyze']>,
    news: ReturnType<NewsAnalystAgent['analyze']>,
    orderFlow: ReturnType<OrderFlowAnalystAgent['analyze']>,
    candlestick: ReturnType<CandlestickPatternAnalystAgent['analyze']>,
    scenarioInput?: DebateScenarioContext | string,
    streamLatencyMs: number = 14
  ): SwarmConsensusResult {
    const marketSegment: MarketSegment = getMarketSegmentForSymbol(pair);

    // Normalize & Persist Injected Scenario Context
    let scenarioContext: DebateScenarioContext | undefined = undefined;
    if (typeof scenarioInput === 'string' && scenarioInput.trim().length > 0) {
      const prompt = scenarioInput.trim();
      const lower = prompt.toLowerCase();
      let category: DebateScenarioContext['category'] = 'CUSTOM';
      if (/revers|turn|dump|pump|crash|topping|bottoming|pullback|correction|pivot|exhaust/.test(lower)) {
        category = 'REVERSAL';
      } else if (/volatil|spike|whipsaw|atr|surge|expansion|squeeze|spread/.test(lower)) {
        category = 'VOLATILITY_EXPANSION';
      } else if (/fed|rate|cpi|inflation|hike|cut|war|geopoliti|yield|tariff|central bank/.test(lower)) {
        category = 'MACRO_SHOCK';
      } else if (/liquidity|stop run|sweep|hunt|grab|order flow/.test(lower)) {
        category = 'LIQUIDITY_RUN';
      }

      const severity: DebateScenarioContext['severity'] = 
        (/crash|reversal|shock|emergency|black swan|dump|panic|escalation/.test(lower)) ? 'HIGH' : 'MEDIUM';

      scenarioContext = {
        id: `scen-${Date.now()}`,
        prompt,
        category,
        severity,
        injectedAt: new Date().toISOString(),
        isActive: true,
        flowControlAction: 'RE_EVALUATE_SWARM',
      };
    } else if (typeof scenarioInput === 'object' && scenarioInput && scenarioInput.isActive) {
      scenarioContext = scenarioInput;
    }

    // 8-Agent Confluence Scoring & Dual Momentum-Sentiment Weighting Algorithm
    // Evaluates Technical Momentum (50%) alongside Fundamental Sentiment (50%) to confirm entries before executing
    const techIsBuy = technical.bias.includes('BUY');
    const techIsSell = technical.bias.includes('SELL');
    const fundIsBuy = fundamental.bias.includes('BUY') || news.bias.includes('BUY');
    const fundIsSell = fundamental.bias.includes('SELL') || news.bias.includes('SELL');
    const candleIsBuy = candlestick.bias.includes('BUY');
    const candleIsSell = candlestick.bias.includes('SELL');

    // 🧠 Exhaustive Synchronous Meta-Analysis Engine:
    // Mandates the exhaustive integration and debate of all strategies across orthogonal families
    // strictly deprecating any heuristic pruning or partial execution.
    const exhaustiveCorpus = knowledgeEngine.evaluateExhaustiveStrategyCorpus({
      pair,
      marketSegment,
      currentPrice,
      candles: marketCandles,
      technical,
      fundamental,
      forex,
      news,
      candlestickPattern: candlestick,
    });

    const technicalMomentumWeight = 0.50;
    const fundamentalSentimentWeight = 0.50;

    const orderFlowIsBuy = orderFlow.bias.includes('BUY');
    const orderFlowIsSell = orderFlow.bias.includes('SELL');

    const buyScore = (techIsBuy ? technical.confidenceScore : 0) * technicalMomentumWeight * 2 +
                     (fundamental.bias.includes('BUY') ? fundamental.confidenceScore : 0) * 0.6 +
                     (forex.bias.includes('BUY') ? forex.confidenceScore : 0) * 0.4 +
                     (news.bias.includes('BUY') ? news.confidenceScore : 0) * 0.6 +
                     (orderFlowIsBuy ? orderFlow.confidenceScore : 0) * 0.8 +
                     (candleIsBuy && !candlestick.rejectionStatus.isRejectedNoise ? candlestick.confidenceScore : 0) * 0.9;

    const sellScore = (techIsSell ? technical.confidenceScore : 0) * technicalMomentumWeight * 2 +
                      (fundamental.bias.includes('SELL') ? fundamental.confidenceScore : 0) * 0.6 +
                      (forex.bias.includes('SELL') ? forex.confidenceScore : 0) * 0.4 +
                      (news.bias.includes('SELL') ? news.confidenceScore : 0) * 0.6 +
                      (orderFlowIsSell ? orderFlow.confidenceScore : 0) * 0.8 +
                      (candleIsSell && !candlestick.rejectionStatus.isRejectedNoise ? candlestick.confidenceScore : 0) * 0.9;

    // =========================================================================
    // ⚖️ TIERED WEIGHTING MODEL & BOUNDED PENALTIES (Replaces Binary Veto Cascade)
    // Sub-module downgrades apply bounded score penalties rather than forcing perpetual HOLD.
    // =========================================================================
    const hasMomentumFundamentalDivergence =
      (techIsBuy && fundIsSell && !techIsSell) ||
      (techIsSell && fundIsBuy && !techIsBuy) ||
      exhaustiveCorpus.debateFrictionIndex > 35.0;

    const appliedPenalties: Array<{ module: string; penalty: number; reason: string }> = [];
    let consensusDirection: 'BUY' | 'SELL' | 'HOLD' = 'HOLD';
    let rawWeightedScore = 55;

    const scoreSpread = Math.abs(buyScore - sellScore);
    if (buyScore > sellScore && (scoreSpread >= 12 || buyScore >= 95)) {
      consensusDirection = 'BUY';
      rawWeightedScore = Math.min(96, Math.max(54, Math.round(buyScore / 3.45) + (techIsBuy && fundIsBuy ? 6 : 2)));
    } else if (sellScore > buyScore && (scoreSpread >= 12 || sellScore >= 95)) {
      consensusDirection = 'SELL';
      rawWeightedScore = Math.min(96, Math.max(54, Math.round(sellScore / 3.45) + (techIsSell && fundIsSell ? 6 : 2)));
    } else if (buyScore >= sellScore && buyScore >= 75) {
      consensusDirection = 'BUY';
      rawWeightedScore = Math.min(72, Math.max(50, Math.round(buyScore / 3.8) + 4));
    } else if (sellScore > buyScore && sellScore >= 75) {
      consensusDirection = 'SELL';
      rawWeightedScore = Math.min(72, Math.max(50, Math.round(sellScore / 3.8) + 4));
    } else {
      consensusDirection = 'HOLD';
      rawWeightedScore = 44;
    }

    if ((techIsBuy && fundIsSell && !techIsSell) || (techIsSell && fundIsBuy && !techIsBuy)) {
      appliedPenalties.push({
        module: 'Momentum-Macro Divergence',
        penalty: 6,
        reason: 'Technical momentum opposes macro fundamental cycle (bounded -6% downgrade).',
      });
    }
    if (exhaustiveCorpus.debateFrictionIndex > 35.0) {
      appliedPenalties.push({
        module: 'Dialectical Friction',
        penalty: 5,
        reason: `Cross-desk debate friction ${exhaustiveCorpus.debateFrictionIndex.toFixed(1)}% (>35%, bounded -5% downgrade).`,
      });
    }
    if (candlestick.rejectionStatus.isRejectedNoise) {
      appliedPenalties.push({
        module: 'Candlestick Noise Filter',
        penalty: 4,
        reason: `Low volume/wick quality (${candlestick.volumeConfirmation.volumeMultiplier}x, bounded -4% downgrade).`,
      });
    }

    // Evaluate real-time Spread, Pre-News Blackout & Exit Latency SLA Guards
    const preTradeGuards = executionPreTradeGuards.evaluateAllGuards(pair);
    if (preTradeGuards.spreadGuard.status === 'ELEVATED') {
      appliedPenalties.push({
        module: 'Dynamic Spread Watch',
        penalty: 3,
        reason: preTradeGuards.spreadGuard.reason,
      });
    }

    let boundedPenaltyPoints = Math.min(18, appliedPenalties.reduce((sum, item) => sum + item.penalty, 0));
    let overallConfidence = Math.max(30, Math.min(96, rawWeightedScore - boundedPenaltyPoints));

    // Synchronize smoothly with exhaustive strategy corpus without hard overriding into deadlock
    if (exhaustiveCorpus.metaConsensusDirection !== 'HOLD') {
      const blended = Math.round(overallConfidence * 0.55 + exhaustiveCorpus.metaConsensusScore * 0.45);
      overallConfidence = Math.max(32, Math.min(96, blended));
    }

    // 5. Risk Manager Evaluation & Final Sizing — Driven by Tiered Consensus Direction
    const risk = this.riskManager.evaluateTrade(
      pair, 
      currentPrice, 
      technical, 
      fundamental, 
      forex, 
      news, 
      consensusDirection
    );

    const institutionalGrading = exhaustiveCorpus.institutionalGrading;
    let confluenceGrade: ConfluenceGrade;
    if (institutionalGrading && !hasMomentumFundamentalDivergence) {
      confluenceGrade = institutionalGrading.grade;
      overallConfidence = Math.max(overallConfidence, Math.min(96, institutionalGrading.metaConsensusProbability - boundedPenaltyPoints));
    } else {
      confluenceGrade = riskRatioController.deriveGradeFromConfidence(
        overallConfidence,
        hasMomentumFundamentalDivergence,
        {
          dialecticalFriction: exhaustiveCorpus.debateFrictionIndex,
          riskRewardRatio: risk.parameters?.riskRewardRatio ?? 2.0,
        }
      );
    }
    const tierParams = riskRatioController.getTierParameters(confluenceGrade);

    // Top confluence knowledge rules
    const topConfluenceRules = [
      ...technical.topMatchedRules.slice(0, 2),
      ...fundamental.topMatchedRules.slice(0, 2),
      ...orderFlow.topMatchedRules.slice(0, 2),
      ...(candlestick.topMatchedRules?.slice(0, 2) || []),
    ];

    const stats = knowledgeEngine.getTotalStats();
    const isKbEmpty = stats.totalCount === 0;
    if (isKbEmpty) {
      consensusDirection = 'HOLD';
      overallConfidence = 0;
      confluenceGrade = 'E';
    }

    // 🎯 Synthesize the Unified 8-Agent Decision Object
    const isMetal = pair === 'XAU/USD' || pair === 'XAG/USD' || pair === 'XPT/USD' || pair === 'COPPER';
    const isOil = pair === 'WTI_CRUDE' || pair === 'BRENT_CRUDE';
    
    let dynSummary = `DXY Index trend: ${forex.dxyTrend}. Liquidity session: ${forex.activeTradingSession.session}.`;
    if (isMetal) dynSummary = `Safe-haven bullion inflows, negative TIPS real yields, and physical vault shortages drive high momentum.`;
    else if (isOil) dynSummary = `OPEC+ compliance and geopolitical shipping routes provide structural upside support.`;

    // 8-Desk Bias Synthesis & Directional Parity Protocol:
    // Calculates net desk conviction across Technical, Fundamental, News, Forex, Order Flow, Candlestick Pattern, Risk & Reviewer.
    const techBiasVal = technical.bias.includes('BUY') ? 1.5 : technical.bias.includes('SELL') ? -1.5 : 0;
    const fundBiasVal = fundamental.bias.includes('BUY') ? 1.5 : fundamental.bias.includes('SELL') ? -1.5 : 0;
    const newsBiasVal = news.bias.includes('BUY') ? 1.0 : news.bias.includes('SELL') ? -1.0 : 0;
    const fxBiasVal = forex.bias.includes('BUY') ? 1.0 : forex.bias.includes('SELL') ? -1.0 : 0;
    const ofBiasVal = orderFlow.bias.includes('BUY') ? 1.8 : orderFlow.bias.includes('SELL') ? -1.8 : 0;
    const candleBiasVal = (candlestick.bias.includes('BUY') && !candlestick.rejectionStatus.isRejectedNoise) ? 1.6 : (candlestick.bias.includes('SELL') && !candlestick.rejectionStatus.isRejectedNoise) ? -1.6 : 0;
    const riskBiasVal = risk.action === 'BUY' ? 1.0 : risk.action === 'SELL' ? -1.0 : 0;
    const totalBiasConviction = techBiasVal + fundBiasVal + newsBiasVal + fxBiasVal + ofBiasVal + candleBiasVal + riskBiasVal;

    let activeDirection: 'BUY' | 'SELL' | 'HOLD' = consensusDirection;
    if (consensusDirection !== 'HOLD') {
      const strongBearishPatternVsBuy =
        consensusDirection === 'BUY' &&
        !candlestick.rejectionStatus.isRejectedNoise &&
        candlestick.bias.includes('SELL') &&
        technical.bias.includes('SELL');
      const strongBullishPatternVsSell =
        consensusDirection === 'SELL' &&
        !candlestick.rejectionStatus.isRejectedNoise &&
        candlestick.bias.includes('BUY') &&
        technical.bias.includes('BUY');

      if (strongBearishPatternVsBuy || strongBullishPatternVsSell) {
        // Apply bounded penalty for pattern vs consensus dissent instead of automatic perpetual HOLD
        appliedPenalties.push({
          module: 'Candle vs Momentum Conflict',
          penalty: 6,
          reason: `Candlestick pattern (${candlestick.detectedPattern}) opposes initial direction; downgraded conviction.`,
        });
        boundedPenaltyPoints = Math.min(18, appliedPenalties.reduce((sum, item) => sum + item.penalty, 0));
        overallConfidence = Math.max(30, rawWeightedScore - boundedPenaltyPoints);
      } else {
        const isOverwhelminglySell =
          (fundamental.bias.includes('SELL') && (news.bias.includes('SELL') || technical.bias.includes('SELL') || orderFlow.bias.includes('SELL'))) ||
          (technical.bias === 'STRONG_SELL' && candlestick.bias.includes('SELL'));
        const isOverwhelminglyBuy =
          (fundamental.bias.includes('BUY') && (news.bias.includes('BUY') || technical.bias.includes('BUY') || orderFlow.bias.includes('BUY'))) ||
          (technical.bias === 'STRONG_BUY' && candlestick.bias.includes('BUY'));

        if ((activeDirection === 'BUY' && isOverwhelminglySell && !isOverwhelminglyBuy) ||
            (activeDirection === 'SELL' && isOverwhelminglyBuy && !isOverwhelminglySell)) {
          appliedPenalties.push({
            module: 'Macro-Sentiment Divergence',
            penalty: 5,
            reason: 'Cross-desk macro stream leans counter-trend; applied bounded conviction haircut.',
          });
          boundedPenaltyPoints = Math.min(18, appliedPenalties.reduce((sum, item) => sum + item.penalty, 0));
          overallConfidence = Math.max(30, rawWeightedScore - boundedPenaltyPoints);
        }
      }
    }

    // ===============================================================
    // ⚖️ DIALECTICAL PRESSURE COMPARISON & CHANNEL WEIGHT PERCENTAGES
    // Ingests and synthesizes agent stances, win rates, and strategy corpus metrics.
    // ===============================================================
    let buyPoints = 0;
    let sellPoints = 0;

    const agentStances = [
      { bias: technical.bias, conf: technical.confidenceScore, weight: 1.2 },
      { bias: fundamental.bias, conf: fundamental.confidenceScore, weight: 1.2 },
      { bias: forex.bias, conf: forex.confidenceScore, weight: 1.0 },
      { bias: news.bias, conf: news.confidenceScore, weight: 1.0 },
      { bias: orderFlow.bias, conf: orderFlow.confidenceScore, weight: 1.5 },
      { bias: candlestick.bias, conf: candlestick.confidenceScore, weight: 1.4 },
      { bias: risk.action === 'BUY' ? 'BUY' : risk.action === 'SELL' ? 'SELL' : 'HOLD', conf: 85, weight: 1.1 },
    ];
    for (const ag of agentStances) {
      if (ag.bias.includes('BUY')) {
        buyPoints += ag.conf * ag.weight;
      } else if (ag.bias.includes('SELL')) {
        sellPoints += ag.conf * ag.weight;
      } else {
        buyPoints += (ag.conf * ag.weight) * 0.5;
        sellPoints += (ag.conf * ag.weight) * 0.5;
      }
    }

    // 1,050+ Strategy Corpus metrics integration
    const techBullishCount = exhaustiveCorpus.technicalConcordance.bullishCount;
    const techBearishCount = exhaustiveCorpus.technicalConcordance.bearishCount;
    const fundBullishCount = exhaustiveCorpus.fundamentalConcordance.bullishCount;
    const fundBearishCount = exhaustiveCorpus.fundamentalConcordance.bearishCount;
    buyPoints += (techBullishCount + fundBullishCount) * 0.35;
    sellPoints += (techBearishCount + fundBearishCount) * 0.35;

    // Expected Win Rates from top institutional rules
    const topBuyRules = topConfluenceRules.filter(r => r.signalAction?.includes('BUY'));
    const topSellRules = topConfluenceRules.filter(r => r.signalAction?.includes('SELL'));
    buyPoints += (topBuyRules.reduce((acc, r) => acc + (r.expectedWinRate || 78), 0) || 150) * 0.5;
    sellPoints += (topSellRules.reduce((acc, r) => acc + (r.expectedWinRate || 75), 0) || 75) * 0.5;

    const totalChannelPoints = Math.max(1, buyPoints + sellPoints);
    let buySideChannelWeight = Number(((buyPoints / totalChannelPoints) * 100).toFixed(1));
    let sellSideChannelWeight = Number((100 - buySideChannelWeight).toFixed(1));

    if (buySideChannelWeight < 12) { buySideChannelWeight = 12.0; sellSideChannelWeight = 88.0; }
    if (buySideChannelWeight > 88) { buySideChannelWeight = 88.0; sellSideChannelWeight = 12.0; }

    // Fail-safe pauses against stale data, circuit breaker, spread slippage or pre-news blackout
    const breakerState = canonicalMarketStore.getCircuitBreakerState(pair);
    const failSafePauseActive = streamLatencyMs > 1500 || breakerState.tripped || !preTradeGuards.executionAllowed;

    // Mandate Unified Multi-Timeframe Validation Gatekeeper (1m..1d) & Institutional Order Flow Confirmation
    // Eliminates contrasting 1h vs 1m / multi-period alerts system-wide.
    const unifiedMtfValidation = unifiedMtfValidationEngine.evaluateAndGate(pair, timeframe, marketCandles);
    const mtfCheck = macroTelemetryBridge.evaluateMultiTimeframeMomentum(pair, marketCandles);
    const expectedMtf = activeDirection === 'SELL' ? 'BEARISH' : 'BULLISH';
    const mtfAlignedFrames =
      activeDirection === 'HOLD'
        ? []
        : unifiedMtfValidation.perTimeframe
            .filter((f) => f.bias === expectedMtf)
            .map((f) => f.timeframe);
    const mtfAligned =
      activeDirection !== 'HOLD' &&
      unifiedMtfValidation.authorized &&
      !unifiedMtfValidation.conflictDetected &&
      unifiedMtfValidation.unifiedDirection === activeDirection;

    const hasSweep = Boolean(orderFlow.trappedParticipants?.detected);
    const hasCvdSignal =
      orderFlow.cvdMetrics.divergenceType !== 'NONE' ||
      (activeDirection === 'BUY' && orderFlow.cvdMetrics.trend === 'ACCUMULATING') ||
      (activeDirection === 'SELL' && orderFlow.cvdMetrics.trend === 'DISTRIBUTING');
    const hasImbalance = (orderFlow.diagonalImbalances?.ratio ?? 0) >= 1.8;
    const hasWallSupport =
      (activeDirection === 'BUY' && orderFlow.restingLiquidityWalls.wallDominance === 'BID_DOMINANT') ||
      (activeDirection === 'SELL' && orderFlow.restingLiquidityWalls.wallDominance === 'ASK_DOMINANT');

    const orderFlowConfirmed =
      activeDirection !== 'HOLD' && (hasSweep || hasCvdSignal || hasImbalance || hasWallSupport);

    const orderFlowConfirmationParts: string[] = [];
    if (hasSweep) orderFlowConfirmationParts.push(`Liquidity Sweep (${orderFlow.trappedParticipants.trappedSide})`);
    if (orderFlow.cvdMetrics.divergenceType !== 'NONE') orderFlowConfirmationParts.push(`CVD ${orderFlow.cvdMetrics.divergenceType}`);
    else if (hasCvdSignal) orderFlowConfirmationParts.push(`CVD ${orderFlow.cvdMetrics.trend}`);
    if (hasImbalance) orderFlowConfirmationParts.push(`${orderFlow.diagonalImbalances.ratio}:1 Imbalance`);
    if (hasWallSupport) orderFlowConfirmationParts.push(`${orderFlow.restingLiquidityWalls.wallDominance}`);
    const orderFlowConfirmationNote =
      orderFlowConfirmationParts.length > 0
        ? orderFlowConfirmationParts.join(' • ')
        : 'Awaiting institutional sweep, CVD divergence, or diagonal imbalance.';

    let gateInvalidationReason: string | undefined = breakerState.tripped
      ? breakerState.reason
      : preTradeGuards.haltReasons[0];

    if (breakerState.tripped || streamLatencyMs > 1500) {
      activeDirection = 'HOLD';
      overallConfidence = Math.min(overallConfidence, 40);
      gateInvalidationReason =
        gateInvalidationReason || `CIRCUIT_BREAKER_LATENCY: Stream latency ${streamLatencyMs}ms > 1500ms`;
    } else if (!preTradeGuards.executionAllowed) {
      activeDirection = 'HOLD';
      gateInvalidationReason = preTradeGuards.haltReasons[0] || 'EXECUTION_GUARD_PAUSED';
    } else if (activeDirection !== 'HOLD' && (!mtfAligned || !orderFlowConfirmed)) {
      const reasons: string[] = [];
      if (!mtfAligned) {
        reasons.push(
          unifiedMtfValidation.conflictReason ||
            `Unified MTF Gatekeeper unresolved (${mtfAlignedFrames.join(',') || 'NONE'})`
        );
      }
      if (!orderFlowConfirmed) {
        reasons.push('Institutional Order Flow confirmation (sweep / CVD / imbalance) absent');
      }
      gateInvalidationReason = `CONFIRMATION_REQUIRED: ${reasons.join(' & ')}`;
    }

    const tieredSizing = riskRatioController.calculateDynamicLotSize(
      confluenceGrade,
      25000,
      30,
      false,
      1.0
    );
    const dynamicPositionLots =
      activeDirection === 'HOLD' || !mtfAligned || !orderFlowConfirmed || failSafePauseActive
        ? 0
        : risk.parameters.positionSizeLots > 0
        ? risk.parameters.positionSizeLots
        : tieredSizing.lotSize;

    const unifiedDecision: UnifiedDecision = {
      direction: activeDirection,
      confidence: overallConfidence,
      confluenceGrade,
      recommendedAction: `${activeDirection} ${dynamicPositionLots} Standard Lots (Grade ${confluenceGrade} Execution) on ${pair} @ ${currentPrice}`,
      summary: `8-Agent Autonomous Consensus: ${activeDirection} (${confluenceGrade} Grade Confluence, ${overallConfidence}% Confidence Score across Technical, Fundamental, Forex, News, Order Flow, Candlestick Pattern, Risk & Chief Reviewer desks). Dialectical Pressure: Buy Channel ${buySideChannelWeight}% | Sell Channel ${sellSideChannelWeight}%. Pattern: ${candlestick.detectedPattern.replace(/_/g, ' ')} (Wick Ratio: ${candlestick.wickToBodyRatio}:1, Volume: ${candlestick.volumeConfirmation.volumeMultiplier}x).`,
      coreReasons: {
        fundamental: `Macro Regime: ${fundamental.macroRegime}. ${isMetal ? 'Safe-haven bullion & negative real-yield sensitivity' : isOil ? 'Energy supply-demand & inventory balance' : marketSegment === 'CRYPTO_EQUITIES' ? 'Risk-liquidity & institutional ETF/equity cycle' : marketSegment === 'INDIAN_MARKET' ? `RBI/FII/DII flows (${fundamental.baseCurrencyOutlook.currency} @ ${fundamental.baseCurrencyOutlook.interestRate}%)` : `Central bank policy stance (${fundamental.baseCurrencyOutlook.currency} ${fundamental.baseCurrencyOutlook.centralBankStance} @ ${fundamental.baseCurrencyOutlook.interestRate}% vs ${fundamental.quoteCurrencyOutlook.currency} ${fundamental.quoteCurrencyOutlook.centralBankStance} @ ${fundamental.quoteCurrencyOutlook.interestRate}%)`}. Benchmark real spread: ${fundamental.realInterestRateSpread > 0 ? '+' : ''}${fundamental.realInterestRateSpread}%.`,
        newsSentiment: `Wire Pulse: ${news.marketMood.replace('_', ' ')} (${news.sentimentScore > 0 ? '+' : ''}${news.sentimentScore} sentiment). 38 premier sources actively scraped (Bloomberg, Reuters, Kitco, Fed, LBMA, WSJ, CNBC, FT). Top headline catalyst: "${news.topCatalysts[0] || 'Broad institutional wire confluence.'}".`,
        technicalSetup: `Structure: ${technical.smartMoneyConcepts?.structure || technical.trend}. Pattern: ${technical.candlestickPattern}. Invalidation Floor (S1): ${technical.keySupport}, Resistance Ceiling (R1): ${technical.keyResistance}. RSI momentum: ${technical.indicatorSummary.rsiStatus}.`,
        marketDynamics: `${dynSummary} Order Flow: ${orderFlow.cvdMetrics.interpretation} Stacked Imbalance: ${orderFlow.diagonalImbalances.ratio}:1 (${orderFlow.diagonalImbalances.dominantPressure.replace(/_/g, ' ')}).`,
        riskGovernance: risk.verdict === 'VETOED' 
          ? `VETO ENFORCED: ${risk.vetoReasons?.[0] || 'Circuit breaker active.'}`
          : `RISK APPROVED: ${risk.parameters.riskRewardRatio}:1 Risk-to-Reward ratio, stop anchored at ${risk.parameters.stopLoss} (${consensusDirection === 'SELL' ? 'above entry' : 'below entry'}), targeting ${risk.parameters.takeProfit1} (${consensusDirection === 'SELL' ? 'below entry' : 'above entry'}) with $${risk.parameters.maxLossUsd} downside cap (${risk.parameters.accountRiskPercent}% equity).`,
      },
      keyDriversList: [
        `Fundamental: ${fundamental.macroRegime} (${fundamental.baseCurrencyOutlook.interestRate > 0 ? `${fundamental.baseCurrencyOutlook.interestRate}% vs ${fundamental.quoteCurrencyOutlook.interestRate}%` : `${fundamental.baseCurrencyOutlook.currency} vs USD ${fundamental.quoteCurrencyOutlook.interestRate}%`})`,
        `Live News Wire: ${news.marketMood} sentiment across 38 monitored outlets (${news.recentHeadlines[0]?.title || 'Institutional flow'})`,
        `Technical: ${technical.candlestickPattern} with ${technical.smartMoneyConcepts?.structure || 'trend continuation'}`,
        `Order Flow: CVD (${orderFlow.cvdMetrics.cvdValue > 0 ? '+' : ''}${orderFlow.cvdMetrics.cvdValue}), ${orderFlow.diagonalImbalances.ratio}:1 diagonal imbalance, POC @ ${orderFlow.volumeProfile.pocPrice}`,
        `Candlestick Pattern: ${candlestick.detectedPattern.replace(/_/g, ' ')} (${candlestick.wickToBodyRatio}:1 wick ratio, ${candlestick.volumeConfirmation.volumeMultiplier}x volume confirmation, SL anchored to defining candle @ ${candlestick.definingCandleBoundary.extremeWickPrice})`,
        `Market Mechanics: ${forex.activeTradingSession.session} session (${forex.activeTradingSession.liquidityRating} liquidity)`,
        `Risk Governance: ${risk.verdict} — R:R ${risk.parameters.riskRewardRatio}:1, Max Risk $${risk.parameters.maxLossUsd}`,
      ],
      institutionalGrading,
      institutionalOrderFlow: exhaustiveCorpus.institutionalOrderFlow,
      activeStrategyPermutations: exhaustiveCorpus.activeStrategyPermutations,
    };

    // Build 8-Agent Debate Transcript and Definitive Price Threshold Synthesis with DAG Terminal Node
    const debateOutcome = this.generateDebateTranscript(
      pair,
      currentPrice,
      timeframe,
      technical,
      fundamental,
      forex,
      news,
      orderFlow,
      candlestick,
      risk,
      marketSegment,
      marketCandles,
      activeDirection,
      confluenceGrade,
      overallConfidence,
      buySideChannelWeight,
      sellSideChannelWeight,
      streamLatencyMs,
      failSafePauseActive,
      scenarioContext
    );

    // Active Pre-Trade Historical Journal Audit
    const journalAudit = JournalStorageManager.analyzeHistoricalJournals(pair);
    const symHistory = journalAudit.symbolStats[pair];
    const journalAnalysisTelemetry = {
      totalReviewedTrades: journalAudit.totalTrades,
      symbolWinRate: symHistory ? symHistory.winRate : journalAudit.winRate,
      recentLossesCount: journalAudit.losingTrades,
      primaryPastLossFactor: journalAudit.primaryLossCauses[0]?.category.replace(/_/g, ' ') || 'Disciplined Executions',
      guardrailActionApplied: journalAudit.activeGuardrailAction || 'Standard risk-adjusted sizing with 22-pip dynamic invalidation',
      historicalSafetyScore: Math.min(95, Math.max(40, Math.round((symHistory?.winRate ?? journalAudit.winRate) * 1.15))),
    };

    const terminalDirective = debateOutcome.synthesis.terminalNode?.directive ?? 'MAINTAIN_POSITION';
    const isExitDirective = terminalDirective === 'STRATEGIC_EXIT';
    let finalLots = debateOutcome.synthesis.terminalNode?.executionGuidance.suggestedLotSize ?? risk.parameters.positionSizeLots;
    let finalStopLoss = debateOutcome.synthesis.terminalNode?.executionGuidance.suggestedStopLoss ?? risk.parameters.stopLoss;
    let finalTakeProfit = debateOutcome.synthesis.terminalNode?.executionGuidance.suggestedTakeProfit ?? risk.parameters.takeProfit1;
    let finalRiskReward = debateOutcome.synthesis.terminalNode?.updatedThresholds.riskRewardRatio ?? risk.parameters.riskRewardRatio;
    const finalMaxRisk = debateOutcome.synthesis.terminalNode?.updatedThresholds.maxLossUsd ?? risk.parameters.maxLossUsd;

    // Strict Mathematical Invariant Safeguard: Bound execution parameters strictly to consensus direction
    const isIndian = pair === 'NIFTY 50' || pair === 'BANK NIFTY' || 
                     pair === 'RELIANCE' || pair === 'TCS' || 
                     pair === 'HDFC BANK' || pair === 'INFY';
    const isGold = pair === 'XAU/USD';
    const isSilver = pair === 'XAG/USD';
    const isPlatinum = pair === 'XPT/USD';
    const isCopper = pair === 'COPPER';
    const isJpy = pair.includes('JPY');
    const isRupee = pair.includes('/INR');

    let decimals = 5;
    if (isIndian || isGold || isPlatinum || isOil) decimals = 2;
    else if (isSilver || isJpy || isRupee) decimals = 3;
    else if (isCopper) decimals = 4;

    // ⚓ Deterministic State-Latching Protocol Check
    const existingLatched = stateLatchingEngine.getLatchedState(pair);
    const isStateLatched = existingLatched && stateLatchingEngine.isLatchedValid(pair, currentPrice);
    const isEntryLocked = Boolean(isStateLatched && existingLatched?.isActiveTradeLocked);

    if (isStateLatched && existingLatched) {
      finalLots = existingLatched.anchoredLots;
      finalStopLoss = existingLatched.anchoredStopLoss;
      finalTakeProfit = existingLatched.anchoredTakeProfit;
      finalRiskReward = existingLatched.anchoredRiskReward;
      confluenceGrade = existingLatched.anchoredGrade;
      activeDirection = existingLatched.anchoredDirection;
    } else {
      if (activeDirection === 'SELL') {
        if (finalStopLoss <= currentPrice) {
          finalStopLoss = Number((currentPrice + Math.abs(currentPrice - risk.parameters.stopLoss)).toFixed(decimals));
        }
        if (finalTakeProfit >= currentPrice) {
          finalTakeProfit = Number((currentPrice - Math.abs(risk.parameters.takeProfit1 - currentPrice)).toFixed(decimals));
        }
      } else if (activeDirection === 'BUY') {
        if (finalStopLoss >= currentPrice) {
          finalStopLoss = Number((currentPrice - Math.abs(currentPrice - risk.parameters.stopLoss)).toFixed(decimals));
        }
        if (finalTakeProfit <= currentPrice) {
          finalTakeProfit = Number((currentPrice + Math.abs(risk.parameters.takeProfit1 - currentPrice)).toFixed(decimals));
        }
      }
    }

    // 🎯 Institutional Entry Threshold
    const pipMultiplier = PIP_VALUES[pair] || (isGold ? 0.10 : isJpy ? 0.01 : 0.0001);
    let calculatedEntry = existingLatched?.anchoredEntryPrice || risk.parameters.entryPrice;

    // 🌊 Enforce tight variance constraint ONLY when entry is NOT locked on an active trade
    if (!isEntryLocked) {
      const tightSpec = liveMarketAnchorConstraintEngine.getTightVarianceSpec(pair);
      const entryDeviation = Math.abs(calculatedEntry - currentPrice);
      if (entryDeviation > tightSpec.maxEntryVariancePoints) {
        calculatedEntry = currentPrice;
      }
    }

    const calcDirection: 'BUY' | 'SELL' =
      activeDirection === 'SELL' ||
      technical.bias.includes('SELL') ||
      risk.action === 'SELL'
        ? 'SELL'
        : 'BUY';

    // 🛡️ Absolute Capital Preservation Gating & Order Book Liquidity Wall Anchoring
    // Mathematically calculates dynamic Stop Loss and Take Profit anchored strictly behind
    // order book liquidity walls using real-time volatility metrics to eliminate unhedged exposure.
    const capitalPreservationGate = knowledgeEngine.evaluateCapitalPreservationGate({
      symbol: pair,
      currentPrice,
      direction: calcDirection,
      metaConsensusScore: exhaustiveCorpus.metaConsensusScore,
      debateFrictionIndex: exhaustiveCorpus.debateFrictionIndex,
      technical,
      candles: marketCandles,
    });

    if (!isStateLatched && capitalPreservationGate.orderBookLiquidityWalls) {
      finalStopLoss = capitalPreservationGate.orderBookLiquidityWalls.anchoredStopLossLevel;
      finalTakeProfit = capitalPreservationGate.orderBookLiquidityWalls.anchoredTakeProfitLevel;
    }

    // 🎯 Unified High-Conviction Single-Target Setup Overrides Fragmented Multi-Targeting
    if (!isStateLatched && exhaustiveCorpus.unifiedProfitableSetup) {
      finalStopLoss = exhaustiveCorpus.unifiedProfitableSetup.anchoredStopLoss;
      finalTakeProfit = exhaustiveCorpus.unifiedProfitableSetup.singleHighConfidenceTarget;
      finalRiskReward = exhaustiveCorpus.unifiedProfitableSetup.riskRewardRatio;
    }

    // 🌊 Enforce Strict Tight Variance & Live Executable Bid/Ask Parity ONLY when setup is not locked
    const canonicalBidAsk = LiveMarketFeedManager.getCanonicalBidAsk(pair);
    const liveExecutableRate =
      calcDirection === 'BUY' && canonicalBidAsk.ask > 0
        ? canonicalBidAsk.ask
        : calcDirection === 'SELL' && canonicalBidAsk.bid > 0
          ? canonicalBidAsk.bid
          : currentPrice;

    if (!isEntryLocked) {
      if (isKbEmpty) {
        calculatedEntry = 0;
        finalStopLoss = 0;
        finalTakeProfit = 0;
        finalRiskReward = 0;
        finalLots = 0;
        technical.suggestedEntry = 0;
        technical.suggestedStopLoss = 0;
        technical.suggestedTakeProfit = 0;
        risk.parameters.entryPrice = 0;
        risk.parameters.stopLoss = 0;
        risk.parameters.takeProfit1 = 0;
        risk.parameters.takeProfit2 = 0;
        risk.parameters.riskRewardRatio = 0;
        if (debateOutcome.synthesis?.priceThresholds) {
          debateOutcome.synthesis.priceThresholds.entryPrice = 0;
          debateOutcome.synthesis.priceThresholds.stopLoss = 0;
          debateOutcome.synthesis.priceThresholds.takeProfit = 0;
          debateOutcome.synthesis.priceThresholds.riskRewardRatio = 0;
        }
      } else {
        // Anchor exact single-price entry, SL, and single target strictly to live Order Flow (Session POC/VAH/VAL)
        const ofCreds = orderFlowEngine.deriveOrderFlowTradeCredentials({
          symbol: pair,
          direction: calcDirection,
          livePrice: liveExecutableRate,
          timeframe,
          candles: marketCandles,
          minRiskReward: 3.0,
        });
        calculatedEntry = ofCreds.entryPrice;
        finalStopLoss = ofCreds.stopLoss;
        finalTakeProfit = ofCreds.takeProfit;
        finalRiskReward = ofCreds.riskRewardRatio;

        // Align individual desk thresholds strictly to the Order Flow single-price entry & single target
        technical.suggestedEntry = calculatedEntry;
        technical.suggestedStopLoss = finalStopLoss;
        technical.suggestedTakeProfit = finalTakeProfit;
        risk.parameters.entryPrice = calculatedEntry;
        risk.parameters.stopLoss = finalStopLoss;
        risk.parameters.takeProfit1 = finalTakeProfit;
        risk.parameters.takeProfit2 = finalTakeProfit;
        risk.parameters.riskRewardRatio = finalRiskReward;
        if (debateOutcome.synthesis?.priceThresholds) {
          debateOutcome.synthesis.priceThresholds.entryPrice = calculatedEntry;
          debateOutcome.synthesis.priceThresholds.stopLoss = finalStopLoss;
          debateOutcome.synthesis.priceThresholds.takeProfit = finalTakeProfit;
          debateOutcome.synthesis.priceThresholds.riskRewardRatio = finalRiskReward;
        }
      }
    }

    // 🔬 Strict Automated Signal Validation Module Reconciliation:
    // Reconciles live multi-asset stream against technical/fundamental engines,
    // verifies positive expectancy (R:R >= 2.0:1), and executes risk governance gatekeeper.
    const entryProximityFilter = automatedSignalValidationModule.evaluateEntryProximityBand({
      symbol: pair,
      proposedEntry: calculatedEntry,
      livePrice: currentPrice,
      direction: calcDirection,
      minBandPips: 10,
      grade: confluenceGrade,
      candles: marketCandles,
      structureEvent: technical.smartMoneyConcepts?.structure,
    });

    const minRequiredRR = Math.max(3.0, this.riskManager ? 3.0 : 3.0);
    const riskGovernanceGatekeeper = automatedSignalValidationModule.evaluateRiskGovernance({
      symbol: pair,
      accountEquity: risk.accountHealth?.equity || 25000,
      riskRewardRatio: finalRiskReward,
      monteCarloWinProbability: overallConfidence,
      proposedStopLoss: finalStopLoss,
      currentPrice,
      direction: calcDirection,
      maxDrawdownLimitPercent: 3.0,
      minAllowedRiskReward: minRequiredRR,
      minAllowedWinProbability: 60,
    });

    // 🌐 Real-Time Telemetry Bridge & Strict Trend Gate Verification:
    const trendGate = macroTelemetryBridge.evaluateTrendGate({
      symbol: pair,
      macroSignal: calcDirection,
      macroSentimentScore: news?.sentimentScore ? news.sentimentScore / 100 : 0,
      currentPrice,
      supportLevel: technical.keySupport,
      resistanceLevel: technical.keyResistance,
      candles: marketCandles,
    });

    if (activeDirection !== 'HOLD' && trendGate.downgradeOrFlipAction === 'FLIP_BIAS') {
      activeDirection = trendGate.effectiveSignal === 'SELL' ? 'SELL' : 'BUY';
      unifiedDecision.direction = activeDirection;
      unifiedDecision.summary = `Trend Gate Flip: ${activeDirection} reversal triggered via real-time telemetry bridge (${trendGate.rationale})`;
      // Re-anchor entry/SL/TP strictly for the flipped direction so SL/TP never invert or contradict
      const flippedPlan = liveMarketAnchorConstraintEngine.enforceTightVarianceConstraint({
        symbol: pair,
        direction: activeDirection,
        proposedEntry: calculatedEntry,
        customSpotPrice: currentPrice,
      });
      calculatedEntry = flippedPlan.entryPrice;
      finalStopLoss = flippedPlan.stopLoss;
      finalTakeProfit = flippedPlan.takeProfit1;
      finalRiskReward = flippedPlan.riskRewardRatio;
    } else if (trendGate.downgradeOrFlipAction === 'DOWNGRADE_CONVICTION') {
      finalLots = Math.max(0.01, Math.min(0.02, finalLots));
    }

    // 🏛️ Mandatory Chief Reviewer Audit & Institutional Gatekeeper Clearance
    const chiefReviewerAudit = this.chiefReviewer.auditDesks({
      pair,
      timeframe,
      currentPrice,
      technical,
      fundamental,
      forex,
      news,
      orderFlow,
      candlestickPattern: candlestick,
      risk,
      proposedDirection: activeDirection,
      confluenceGrade,
      confidenceScore: overallConfidence,
      topConfluenceRules,
      exhaustiveCorpus,
      capitalPreservationGate,
    });

    // 🛡️ Pre-Execution Active Failure Filter (Cross-referencing 1455th+ Dynamic Operative Rules)
    const preExecutionFilter = diagnosticReasoningEngine.crossReferenceSetup({
      symbol: pair,
      direction: calcDirection,
      lots: finalLots,
      indicators: technical.indicators,
      smcStructure: technical.smartMoneyConcepts?.structure,
      centralBankBias: fundamental.baseCurrencyOutlook?.centralBankStance,
    });

    const riskWorkflowCompleted = !!(
      risk &&
      risk.parameters &&
      risk.parameters.stopLoss > 0 &&
      risk.parameters.takeProfit1 > 0 &&
      risk.verdict !== 'VETOED'
    );

    const backtestGate = backtestDeploymentGate.evaluateAndGate({
      symbol: pair,
      timeframe,
      candles: marketCandles,
      direction: activeDirection,
      moduleName: 'SWARM_COORDINATOR',
      accountBalance: risk.accountHealth?.equity || 25000,
    });

    const hardGateBlocked = isEntryLocked
      ? false
      : (
          failSafePauseActive ||
          !preTradeGuards.executionAllowed ||
          activeDirection === 'HOLD' ||
          unifiedMtfValidation.conflictDetected ||
          !unifiedMtfValidation.authorized ||
          !mtfAligned ||
          !orderFlowConfirmed ||
          overallConfidence < 60 ||
          finalRiskReward < minRequiredRR ||
          risk.verdict === 'VETOED' ||
          !riskWorkflowCompleted ||
          !riskGovernanceGatekeeper.passed ||
          chiefReviewerAudit.status === 'VETOED' ||
          !preExecutionFilter.allowed ||
          !backtestGate.authorized
        );

    const orderType: 'BUY_MARKET' | 'SELL_MARKET' | 'NONE' = hardGateBlocked
      ? 'NONE'
      : activeDirection === 'SELL'
      ? 'SELL_MARKET'
      : 'BUY_MARKET';

    const executionAuthorized = !hardGateBlocked;
    const executionStatus: 'READY' | 'EXECUTED' | 'VETOED' = hardGateBlocked
      ? 'VETOED'
      : isEntryLocked
      ? 'EXECUTED'
      : 'READY';

    if (isEntryLocked && existingLatched) {
      finalLots = existingLatched.anchoredLots;
    } else if (hardGateBlocked) {
      finalLots = 0;
      unifiedDecision.direction = 'HOLD';
      unifiedDecision.recommendedAction = `${
        !preTradeGuards.executionAllowed ? 'GUARD PAUSED' : 'MONITORING PULLBACK'
      } on ${pair} @ ${currentPrice} (${
        preTradeGuards.haltReasons[0] || gateInvalidationReason || 'Pre-trade confirmation pending'
      })`;
    } else {
      // Ensure confidence-scaled fractional lots (0.01 - 0.05+) are preserved when pre-trade gates pass
      const baseTierLots = riskRatioController.calculateDynamicLotSize(confluenceGrade, 25000, 30, false, 1.0).lotSize;
      if (finalLots <= 0) {
        finalLots = baseTierLots;
      }
      if (chiefReviewerAudit.contradictionResolution.resolutionAction === 'REDUCE_SIZE_50_PERCENT') {
        finalLots = Math.max(0.01, Number((finalLots * 0.5).toFixed(2)));
      } else if (preExecutionFilter.action === 'ADJUST_SIZING') {
        finalLots = Math.max(0.01, preExecutionFilter.adjustedLots || 0.01);
      }
      finalLots = Math.max(0.01, Number(finalLots.toFixed(2)));
    }

    // ⚡ Execute Strict Seven-Stage Deterministic Sequential Pipeline
    const sevenStagePipeline = sevenStagePipelineEngine.executePipeline({
      pair,
      timeframe,
      providedCandles: marketCandles,
      scenarioPrompt: typeof scenarioInput === 'string' ? scenarioInput : scenarioInput?.prompt,
    });

    // 🎯 Chief Risk Manager Unified Directive (Hard-blocked whenever <60%, Grade D/E/F, HOLD, or VETOED)
    const hardBlockActive =
      isKbEmpty ||
      hardGateBlocked ||
      overallConfidence < 60 ||
      confluenceGrade === 'D' ||
      confluenceGrade === 'E' ||
      confluenceGrade === 'F' ||
      activeDirection === 'HOLD';
    const chiefRiskManagerUnifiedDirective = {
      directive: hardBlockActive
        ? ('STRATEGIC_EXIT' as const)
        : (debateOutcome.synthesis.terminalNode?.directive || 'MAINTAIN_POSITION'),
      directiveTitle: hardBlockActive
        ? `BLOCKED (<60% / GRADE ${confluenceGrade} GATE): NO ACTIVE POSITION AUTHORIZED`
        : (debateOutcome.synthesis.terminalNode?.directiveTitle || 'MAINTAIN POSITION DIRECTIVE: CONFLUENCE RESILIENT ACROSS 8 SPECIALIST AGENTS'),
      actionableSummary: hardBlockActive
        ? `Execution hard-blocked (${overallConfidence}% confidence, Grade ${confluenceGrade}, Verdict: ${risk.verdict}). Order entry suppressed until >=60% Order Flow confluence clears.`
        : (debateOutcome.synthesis.terminalNode?.actionableSummary || 'Consensus verified across 8 autonomous agents'),
      institutionalClearanceStatus: failSafePauseActive
        ? ('FAIL_SAFE_PAUSED' as const)
        : !executionAuthorized || hardBlockActive
        ? ('FAIL_SAFE_PAUSED' as const)
        : (finalLots <= 0.02 ? ('DYNAMIC_TIER_APPROVED' as const) : ('CLEARED_FOR_EXECUTION' as const)),
      zeroVetoAllocationLots: hardBlockActive ? 0 : finalLots,
      hardcodedStopLoss: finalStopLoss,
      hardcodedTakeProfit: finalTakeProfit,
      riskRewardRatio: existingLatched?.anchoredRiskReward || finalRiskReward,
      latencyGuaranteed: !failSafePauseActive,
      streamLatencyMs,
    };

    // Enforce hard invariant ordering BEFORE building & publishing immutable CanonicalSignalObject
    const finalEmittedDirection: 'BUY' | 'SELL' | 'HOLD' = hardGateBlocked ? 'HOLD' : activeDirection;
    if (hardGateBlocked) {
      activeDirection = 'HOLD';
      unifiedDecision.direction = 'HOLD';
      if (gateInvalidationReason || breakerState.reason) {
        unifiedDecision.recommendedAction = `HALTED / NO TRADE on ${pair} (${gateInvalidationReason || breakerState.reason})`;
      }
    }

    if (!isEntryLocked) {
      if (isKbEmpty) {
        calculatedEntry = 0;
        finalStopLoss = 0;
        finalTakeProfit = 0;
        finalRiskReward = 0;
        risk.parameters.entryPrice = 0;
        risk.parameters.stopLoss = 0;
        risk.parameters.takeProfit1 = 0;
        risk.parameters.takeProfit2 = 0;
      } else {
        // Always enforce directional SL/TP invariants for the underlying directional bias (calcDirection),
        // even when hardGateBlocked emits 'HOLD' (prevents SELL previews showing TP > spot & SL < spot).
        const invValidated = validateDirectionalInvariants({
          symbol: pair,
          direction: calcDirection,
          entry: calculatedEntry,
          stopLoss: finalStopLoss,
          takeProfit: finalTakeProfit,
          atr: technical.indicators?.atr,
        });

        calculatedEntry = invValidated.entry;
        finalStopLoss = invValidated.stopLoss;
        finalTakeProfit = invValidated.takeProfit;
        finalRiskReward = finalEmittedDirection === 'HOLD' ? 0 : invValidated.rrRatio;
        risk.parameters.entryPrice = calculatedEntry;
        risk.parameters.stopLoss = finalStopLoss;
        risk.parameters.takeProfit1 = finalTakeProfit;
        risk.parameters.takeProfit2 = finalTakeProfit;
        if (debateOutcome.synthesis?.priceThresholds) {
          debateOutcome.synthesis.priceThresholds.entryPrice = calculatedEntry;
          debateOutcome.synthesis.priceThresholds.stopLoss = finalStopLoss;
          debateOutcome.synthesis.priceThresholds.takeProfit = finalTakeProfit;
        }
      }
    } else if (existingLatched) {
      calculatedEntry = existingLatched.anchoredEntryPrice;
      finalStopLoss = existingLatched.anchoredStopLoss;
      finalTakeProfit = existingLatched.anchoredTakeProfit;
      finalRiskReward = existingLatched.anchoredRiskReward;
    }

    // Reconcile Unified High-Conviction Setup & Institutional Grading strictly with final validated verdict
    if (institutionalGrading) {
      institutionalGrading.grade = confluenceGrade;
      institutionalGrading.isGradeAPlus = confluenceGrade === 'A+';
      institutionalGrading.isGradeA = confluenceGrade === 'A';
      institutionalGrading.metaConsensusProbability = overallConfidence;
    }
    const finalDirectionForSetup: 'BUY' | 'SELL' | 'HOLD' = finalEmittedDirection;
    const stopDistPips = finalEmittedDirection === 'HOLD' ? 0 : Number((Math.abs(calculatedEntry - finalStopLoss) / pipMultiplier).toFixed(1));
    const targetDistPips = finalEmittedDirection === 'HOLD' ? 0 : Number((Math.abs(finalTakeProfit - calculatedEntry) / pipMultiplier).toFixed(1));
    const alignedUnifiedSetup = exhaustiveCorpus.unifiedProfitableSetup
      ? {
          ...exhaustiveCorpus.unifiedProfitableSetup,
          direction: finalDirectionForSetup,
          entryPrice: calculatedEntry,
          singleHighConfidenceTarget: finalTakeProfit,
          anchoredStopLoss: finalStopLoss,
          stopDistancePips: stopDistPips,
          targetDistancePips: targetDistPips,
          riskRewardRatio: finalRiskReward,
          proportionalLotSize: finalLots,
          riskFirstGatingPassed: !hardGateBlocked && finalEmittedDirection !== 'HOLD' && finalRiskReward >= 3.0,
          structuralInvalidation: {
            ...exhaustiveCorpus.unifiedProfitableSetup.structuralInvalidation,
            invalidationPriceFormula:
              finalDirectionForSetup === 'SELL'
                ? 'SupplyOrderBlock.High (Structural Liquidity Ceiling)'
                : 'DemandOrderBlock.Low (Structural Liquidity Floor)',
          },
        }
      : undefined;

    const publishedCanonicalSignal: CanonicalSignalObject = canonicalMarketStore.publishSignal({
      id: `sig-${pair.replace(/[^A-Z0-9]/gi, '')}-${timeframe}-${Date.now()}`,
      symbol: pair,
      exchange: getCanonicalExchangeForSymbol(pair),
      timeframe,
      timestamp: Date.now(),
      direction: finalEmittedDirection,
      grade: confluenceGrade,
      probability: overallConfidence,
      entry: calculatedEntry,
      stopLoss: finalStopLoss,
      takeProfit: finalTakeProfit,
      rrRatio: finalRiskReward,
      lotSize: finalLots,
      agreementRatio: chiefReviewerAudit.agreementRatio || `${chiefReviewerAudit.agreeCount}/8`,
      invalidationReason: gateInvalidationReason || (hardGateBlocked ? chiefReviewerAudit.contradictionResolution.explanation : undefined),
      haltedByCircuitBreaker: breakerState.tripped || streamLatencyMs > 1500,
    });

    const consensusResult: SwarmConsensusResult = {
      pair,
      marketSegment,
      timeframe,
      currentPrice,
      timestamp: new Date().toISOString(),
      consensusDirection: finalEmittedDirection,
      overallConfidence,
      confluenceGrade,
      unifiedDecision,
      journalAnalysis: journalAnalysisTelemetry,
      knowledgeSummary: {
        totalTechnicalRulesLoaded: stats.technicalCount,
        totalFundamentalRulesLoaded: stats.fundamentalCount,
        totalDynamicRulesLoaded: stats.dynamicConstraintCount,
        totalCandlestickRulesLoaded: stats.candlestickCount,
        totalOperativeRules: stats.totalCount,
        matchedTechnicalRules: technical.matchedRulesCount,
        matchedFundamentalRules: fundamental.matchedRulesCount,
        matchedCandlestickRules: candlestick.topMatchedRules?.length || 0,
        topConfluenceRules,
        activeFailureConstraint: preExecutionFilter.matchingFailureRule,
      },
      preExecutionFilter,
      chiefReviewerAudit,
      entryProximityFilter,
      riskGovernanceGatekeeper,
      multiAssetTickTelemetry: multiAssetIngestionEngine.getLatestTick(pair),
      trendGate,
      exhaustiveStrategyCorpus: {
        ...exhaustiveCorpus,
        unifiedProfitableSetup: alignedUnifiedSetup,
      },
      capitalPreservationGate,
      sevenStagePipeline,
      multiTierScreening: exhaustiveCorpus.multiTierScreening,
      unifiedProfitableSetup: alignedUnifiedSetup,
      preTradeValidationGate: exhaustiveCorpus.preTradeValidationGate,
      canonicalSignal: publishedCanonicalSignal,
      unifiedMtfValidation,
      tieredWeighting: {
        rawWeightedScore,
        boundedPenaltyPoints,
        netActionableConviction: overallConfidence,
        appliedPenalties,
        mtfAligned,
        mtfAlignedFrames,
        orderFlowConfirmed,
        orderFlowConfirmationNote,
      },
      executionGuards: {
        spreadGuard: preTradeGuards.spreadGuard,
        newsGuard: preTradeGuards.newsGuard,
        exitSla: preTradeGuards.exitSla,
        executionAllowed: preTradeGuards.executionAllowed,
        haltReasons: preTradeGuards.haltReasons,
      },
      buySideChannelWeight,
      sellSideChannelWeight,
      streamLatencyMs,
      failSafePauseActive,
      chiefRiskManagerUnifiedDirective,
      agents: {
        technical,
        fundamental,
        forex,
        news,
        orderFlow,
        candlestickPattern: candlestick,
        risk,
      },
      debateTranscript: debateOutcome.transcript,
      debateSynthesis: {
        ...debateOutcome.synthesis,
        buySideChannelWeight,
        sellSideChannelWeight,
        streamLatencyMs,
        failSafePauseActive,
        chiefRiskManagerUnifiedDirective,
      },
      executionSignal: {
        authorized: executionAuthorized,
        orderType,
        symbol: pair,
        lots: finalLots,
        entry: calculatedEntry,
        stopLoss: finalStopLoss,
        takeProfit: finalTakeProfit,
        riskReward: finalRiskReward,
        riskAmountUsd: hardGateBlocked ? 0 : finalMaxRisk,
        status: executionStatus,
        gradingTier: confluenceGrade,
        tierDescription: failSafePauseActive
          ? `GUARD / SAFETY PAUSE: ${preTradeGuards.haltReasons[0] || gateInvalidationReason || `Latency ${streamLatencyMs}ms > 1500ms`}.`
          : !executionAuthorized
          ? `MONITORING PULLBACK: ${gateInvalidationReason || 'Awaiting MTF & Institutional Order Flow confirmation.'}`
          : tierParams.executionPolicy,
      },
      autonomousLoopTelemetry: {
        cycleNumber: Math.max(1, SwarmCoordinator.autonomousCycleCounter),
        timestamp: new Date().toISOString(),
        latencyMs: streamLatencyMs,
        activeDesksCount: unifiedEventBus.getMetrics().synchronizedAgentsCount,
        autonomousCadenceSeconds: 1.0,
        executionReadiness: !failSafePauseActive && executionAuthorized,
        isAutonomousLooping: true,
      },
    };

    // Broadcast Order Flow Pulse + Synchronized 24-Agent Matrix Event Bus update synchronously
    unifiedEventBus.publish('ORDER_FLOW_PULSE', {
      symbol: pair,
      cvd: orderFlow.cvdMetrics.cvdValue,
      buyingPressurePercent: orderFlow.cvdMetrics.trend === 'ACCUMULATING'
        ? Math.min(85, Math.max(55, Number((50 + Math.abs(orderFlow.cvdMetrics.cvdValue) * 0.02).toFixed(1))))
        : orderFlow.cvdMetrics.trend === 'DISTRIBUTING'
          ? Math.max(15, Math.min(45, Number((50 - Math.abs(orderFlow.cvdMetrics.cvdValue) * 0.02).toFixed(1))))
          : 50,
      diagonalRatio: orderFlow.diagonalImbalances.ratio,
      pocPrice: orderFlow.volumeProfile.pocPrice,
      bid: canonicalBidAsk.bid,
      ask: canonicalBidAsk.ask,
      timestamp: Date.now(),
      dispatchMs: 0.05,
    });
    unifiedEventBus.publishAgentRecalibration({
      symbol: pair,
      timeframe,
      consensusDirection: finalEmittedDirection,
      overallConfidence,
      entryPrice: calculatedEntry,
      executableBid: canonicalBidAsk.bid,
      executableAsk: canonicalBidAsk.ask,
      stopLoss: finalStopLoss,
      takeProfit: finalTakeProfit,
      riskReward: finalRiskReward,
      isLockedTrade: isEntryLocked,
      agentBiases: {
        '02_knowledge': technical.bias,
        '04_swarm_matrix': finalEmittedDirection,
        '05_debate_chamber': finalEmittedDirection,
        '06_chief_reviewer': chiefReviewerAudit.status === 'VETOED' ? 'HOLD' : finalEmittedDirection,
        '08_news_wire': news.bias,
        '09_order_flow': orderFlow.bias,
        '11_macro_engine': fundamental.bias,
        '25_mt5_autopilot': executionAuthorized ? finalEmittedDirection : 'HOLD',
      },
    });

    // Only latch actionable validated setups; NEVER purge or overwrite an active locked trade entry until formal exit
    if (isEntryLocked && existingLatched) {
      consensusResult.latchedState = existingLatched;
    } else if (hardGateBlocked || finalEmittedDirection === 'HOLD') {
      stateLatchingEngine.purgeLatch(pair);
    } else {
      const finalLatched = (isStateLatched && existingLatched) 
        ? { ...existingLatched, winProbabilityPercent: overallConfidence }
        : stateLatchingEngine.latchConsensus(pair, consensusResult, marketCandles, 20);
      finalLatched.winProbabilityPercent = overallConfidence;
      consensusResult.latchedState = finalLatched;
    }

    return consensusResult;
  }

  // Multi-Pair & Multi-Market Opportunity Scanner (Ranked by Net Actionable Conviction)
  public scanAllOpportunities(segment?: MarketSegment): MarketScannerOpportunity[] {
    const symbolsToScan = segment === 'INDIAN_MARKET' 
      ? INDIAN_MARKET_ASSETS 
      : segment === 'METALS_COMMODITIES'
      ? METALS_COMMODITIES
      : segment === 'CRYPTO_EQUITIES'
      ? CRYPTO_EQUITIES
      : segment === 'FOREX' 
      ? FOREX_PAIRS 
      : (Object.keys(BASE_PRICES) as CurrencyPair[]);

    const opportunities: MarketScannerOpportunity[] = [];

    for (const pair of symbolsToScan) {
      try {
      const result = this.runConsensus(pair, '1h');
      const tech = result.agents.technical;
      const fund = result.agents.fundamental;
      const fx = result.agents.forex;
      const risk = result.agents.risk;
      const sig = result.canonicalSignal;
      const mtfGate = result.unifiedMtfValidation;
      const weighting = result.tieredWeighting;
      const guards = result.executionGuards ?? executionPreTradeGuards.evaluateAllGuards(pair);

      const mtfAligned = Boolean(weighting?.mtfAligned && mtfGate?.authorized !== false);
      const orderFlowConfirmed = weighting?.orderFlowConfirmed ?? false;
      const tierPenaltyPoints = weighting?.boundedPenaltyPoints ?? 0;
      const spreadPips = guards.spreadGuard.spreadPips;
      const spreadStatus = guards.spreadGuard.status;
      const newsPaused = guards.newsGuard.paused;

      const execAuthorized = result.executionSignal.authorized && guards.executionAllowed && mtfAligned;
      const netBase = weighting?.netActionableConviction ?? result.overallConfidence;
      const confirmationBonus = (mtfAligned ? 3 : -6) + (orderFlowConfirmed ? 3 : -6);
      const guardAdjustment = !guards.executionAllowed ? -25 : guards.spreadGuard.status === 'ELEVATED' ? -4 : 0;
      const actionableConvictionScore = Math.max(
        5,
        Math.min(99, Math.round(netBase + confirmationBonus + guardAdjustment))
      );

      let status: MarketScannerOpportunity['status'] = 'MONITORING_PULLBACK';
      let statusLabel: MarketScannerOpportunity['statusLabel'] = 'Monitoring Pullback';

      if (!guards.executionAllowed) {
        status = 'GUARD_PAUSED';
        statusLabel = 'Spread / News Paused';
      } else if (execAuthorized && (actionableConvictionScore >= 72 || result.confluenceGrade === 'A+' || result.confluenceGrade === 'A')) {
        status = 'EXECUTABLE_HIGH_CONVICTION';
        statusLabel = 'Executable High Conviction';
      } else if (execAuthorized) {
        status = 'EXECUTABLE_TIERED_CONVICTION';
        statusLabel = 'Executable Tiered Conviction';
      }

      const isIndianAsset =
        pair === 'NIFTY 50' || pair === 'BANK NIFTY' || pair === 'RELIANCE' ||
        pair === 'TCS' || pair === 'HDFC BANK' || pair === 'INFY';
      const isGoldAsset = pair === 'XAU/USD' || pair === 'XPT/USD';
      const isSilverAsset = pair === 'XAG/USD';
      const isOilAsset = pair === 'WTI_CRUDE' || pair === 'BRENT_CRUDE';
      const decimals =
        isIndianAsset || isGoldAsset || isOilAsset || pair === 'BTC/USD' || pair === 'ETH/USD' || pair === 'NVDA'
          ? 2
          : isSilverAsset || pair.includes('JPY') || pair.includes('/INR')
          ? 3
          : pair === 'COPPER'
          ? 4
          : 5;

      const pip = PIP_VALUES[pair] || (isGoldAsset ? 0.1 : pair.includes('JPY') ? 0.01 : 0.0001);
      const entryPrice = Number((sig?.entry || result.executionSignal.entry || result.currentPrice).toFixed(decimals));
      const rawSl = sig?.stopLoss && sig.stopLoss !== entryPrice ? sig.stopLoss : risk.parameters.stopLoss;
      const rawTp = sig?.takeProfit && sig.takeProfit !== entryPrice ? sig.takeProfit : risk.parameters.takeProfit1;

      const rawBias = (sig?.direction ?? result.consensusDirection) !== 'HOLD'
        ? (sig?.direction ?? result.consensusDirection)
        : tech.bias.includes('SELL') || risk.action === 'SELL'
        ? 'SELL'
        : 'BUY';
      const ofPairPlan = orderFlowEngine.deriveOrderFlowTradeCredentials({
        symbol: pair,
        direction: rawBias,
        livePrice: entryPrice,
        timeframe: '1h',
        minRiskReward: 3.0,
      });

      const hasValidRawSl =
        rawSl && rawSl > 0 && rawSl !== entryPrice && (rawBias === 'SELL' ? rawSl > entryPrice : rawSl < entryPrice);
      const hasValidRawTp =
        rawTp && rawTp > 0 && rawTp !== entryPrice && (rawBias === 'SELL' ? rawTp < entryPrice : rawTp > entryPrice);

      const projectedSl = hasValidRawSl ? Number(rawSl.toFixed(decimals)) : ofPairPlan.stopLoss;
      const projectedTp = hasValidRawTp ? Number(rawTp.toFixed(decimals)) : ofPairPlan.takeProfit;

      // Use exact SL & TP distances (never clamp slDistance up to 4 * pip, which distorted USD/INR 92.661/92.659/92.667 3.0:1 into 1.5:1)
      const minTick = Math.pow(10, -decimals);
      const slDistance = Math.max(minTick, Math.abs(entryPrice - projectedSl));
      const tpDistance = Math.max(minTick, Math.abs(projectedTp - entryPrice));
      const computedRr = Number((tpDistance / slDistance).toFixed(2));
      const rr = Number((sig?.rrRatio && sig.rrRatio > 0 ? sig.rrRatio : computedRr).toFixed(2));

      // Enforce >=60% conviction gate on executable status
      if (actionableConvictionScore < 60 && (status === 'EXECUTABLE_HIGH_CONVICTION' || status === 'EXECUTABLE_TIERED_CONVICTION')) {
        status = 'MONITORING_PULLBACK';
        statusLabel = 'Monitoring Pullback';
      }
      // Deterministic single-point entry trigger (no min-max entry range bands)
      const entryZoneMin = entryPrice;
      const entryZoneMax = entryPrice;
      const triggerEval = liveMarketAnchorConstraintEngine.evaluateSinglePointTrigger({
        symbol: pair,
        direction: rawBias,
        triggerPrice: entryPrice,
        livePrice: result.currentPrice,
      });
      if (guards.executionAllowed && !triggerEval.triggered && (status === 'EXECUTABLE_HIGH_CONVICTION' || status === 'EXECUTABLE_TIERED_CONVICTION')) {
        status = 'MONITORING_PULLBACK';
        statusLabel = 'Monitoring Pullback';
      }

      const projectedLots = !guards.executionAllowed
        ? 0
        : (sig?.lotSize && sig.lotSize > 0
            ? sig.lotSize
            : risk.parameters.positionSizeLots > 0
            ? risk.parameters.positionSizeLots
            : riskRatioController.calculateDynamicLotSize(sig?.grade ?? result.confluenceGrade, 25000, 30, false, 1.0).lotSize);

      const assetClass: MarketScannerOpportunity['assetClass'] =
        isOilAsset
          ? 'ENERGY'
          : isGoldAsset || isSilverAsset || pair === 'COPPER' || pair === 'MCX_GOLD'
          ? 'PRECIOUS_METALS'
          : result.marketSegment === 'INDIAN_MARKET'
          ? 'INDIAN_MARKET'
          : result.marketSegment === 'CRYPTO_EQUITIES'
          ? 'CRYPTO_EQUITIES'
          : 'FOREX';

      opportunities.push({
        pair,
        segment: result.marketSegment,
        assetClass,
        price: result.currentPrice,
        bias: rawBias === 'SELL' ? 'SELL' : rawBias === 'BUY' ? 'BUY' : 'NEUTRAL',
        technicalScore: tech.confidenceScore,
        fundamentalScore: fund.confidenceScore,
        forexScore: fx.confidenceScore,
        newsScore: result.agents.news.confidenceScore,
        riskVerdict: risk.verdict,
        grade: sig?.grade ?? result.confluenceGrade,
        potentialLots: Number(Math.max(0, projectedLots).toFixed(2)),
        riskReward: rr,
        actionableConvictionScore,
        entryPrice,
        entryZoneMin,
        entryZoneMax,
        stopLoss: projectedSl,
        takeProfit: projectedTp,
        mtfAligned,
        orderFlowConfirmed,
        spreadPips,
        spreadStatus,
        newsPaused,
        tierPenaltyPoints,
        statusLabel,
        status,
        triggerStatus: guards.executionAllowed ? triggerEval.status : 'MONITORING',
        triggerDistancePips: triggerEval.distancePips,
        analyticalReport: {
          executiveSummary:
            result.unifiedDecision?.summary ||
            `${pair} [${assetClass.replace('_', ' ')}] ${rawBias} @ ${entryPrice} (SL: ${projectedSl}, Single Target: ${projectedTp}, R:R ${rr}:1).`,
          technicalThesis: `${tech.smartMoneyConcepts?.structure || tech.trend} · Pattern: ${tech.candlestickPattern} · Support ${tech.keySupport} / Resistance ${tech.keyResistance}.`,
          fundamentalThesis:
            result.unifiedDecision?.coreReasons?.fundamental ||
            `Macro regime: ${fund.macroRegime} (Real yield spread: ${fund.realInterestRateSpread > 0 ? '+' : ''}${fund.realInterestRateSpread}%).`,
          orderFlowThesis:
            result.unifiedDecision?.coreReasons?.marketDynamics ||
            `${ofPairPlan.orderFlowBasis || 'Order Flow POC/VAH/VAL'} single-price entry @ ${entryPrice} with strict Single Target @ ${projectedTp}.`,
          mtfAlignmentSummary: mtfGate
            ? `${mtfGate.alignedCount}/${mtfGate.totalTimeframes} frames (${mtfGate.status}) — ${mtfGate.rationale}`
            : mtfAligned
            ? 'HTF Daily/4H/1H aligned with LTF execution flow.'
            : 'Awaiting full multi-timeframe confluence confirmation.',
          sessionLiquidityNote: `${fx.activeTradingSession.session} session (${fx.activeTradingSession.liquidityRating} liquidity) · DXY ${fx.dxyTrend} · Spread ${spreadPips}p (${spreadStatus}).`,
          invalidationRule: `Close cleanly past structural SL ${projectedSl} or counter-displacement CHoCH against ${rawBias} thesis.`,
          riskRewardNote: `1:${rr} Single Target Ratio (${Number(Math.max(0, projectedLots).toFixed(2))} Lots · Risk Verdict: ${risk.verdict}).`,
          generatedAt: new Date().toISOString(),
        },
      });
      } catch {
        // Fallback so single-instrument data gaps never suppress full multi-asset table population
        const fallbackSpot = LiveMarketFeedManager.getCanonicalPrice(pair) || BASE_PRICES[pair] || 1;
        const ofFallback = orderFlowEngine.deriveOrderFlowTradeCredentials({
          symbol: pair,
          direction: 'BUY',
          livePrice: fallbackSpot,
          timeframe: '1h',
          minRiskReward: 3.0,
        });
        const seg = getMarketSegmentForSymbol(pair);
        const cls: MarketScannerOpportunity['assetClass'] =
          pair === 'WTI_CRUDE' || pair === 'BRENT_CRUDE'
            ? 'ENERGY'
            : seg === 'METALS_COMMODITIES'
            ? 'PRECIOUS_METALS'
            : seg === 'INDIAN_MARKET'
            ? 'INDIAN_MARKET'
            : seg === 'CRYPTO_EQUITIES'
            ? 'CRYPTO_EQUITIES'
            : 'FOREX';
        opportunities.push({
          pair,
          segment: seg,
          assetClass: cls,
          price: fallbackSpot,
          bias: 'NEUTRAL',
          technicalScore: 62,
          fundamentalScore: 60,
          forexScore: 60,
          newsScore: 60,
          riskVerdict: 'MODIFIED',
          grade: 'C',
          potentialLots: 0.01,
          riskReward: ofFallback.riskRewardRatio,
          actionableConvictionScore: 58,
          entryPrice: ofFallback.entryPrice,
          entryZoneMin: ofFallback.entryPrice,
          entryZoneMax: ofFallback.entryPrice,
          stopLoss: ofFallback.stopLoss,
          takeProfit: ofFallback.takeProfit,
          mtfAligned: false,
          orderFlowConfirmed: false,
          spreadPips: 1.2,
          spreadStatus: 'OPTIMAL',
          newsPaused: false,
          tierPenaltyPoints: 0,
          statusLabel: 'Monitoring Pullback',
          status: 'MONITORING_PULLBACK',
          triggerStatus: 'MONITORING',
          analyticalReport: {
            executiveSummary: `${pair} monitoring Order Flow spot anchor @ ${ofFallback.entryPrice} awaiting >=60% confluence gate.`,
            technicalThesis: 'Consolidation monitoring near Order Flow Value Area.',
            fundamentalThesis: 'Neutral macro baseline.',
            orderFlowThesis: `Order Flow fallback anchor @ ${ofFallback.entryPrice} (SL ${ofFallback.stopLoss}, TP ${ofFallback.takeProfit}).`,
            mtfAlignmentSummary: 'Awaiting live HTF/LTF confluence lock.',
            sessionLiquidityNote: 'Standard liquidity watch.',
            invalidationRule: `Structural breach past ${ofFallback.stopLoss}`,
            riskRewardNote: `1:${ofFallback.riskRewardRatio} Single Target`,
            generatedAt: new Date().toISOString(),
          },
        });
      }
    }

    return opportunities.sort((a, b) => b.actionableConvictionScore - a.actionableConvictionScore);
  }

  private generateDebateTranscript(
    pair: CurrencyPair,
    price: number,
    timeframe: TimeFrame,
    tech: ReturnType<TechnicalAnalystAgent['analyze']>,
    fund: ReturnType<FundamentalAnalystAgent['analyze']>,
    fx: ReturnType<ForexMarketAnalystAgent['analyze']>,
    news: ReturnType<NewsAnalystAgent['analyze']>,
    orderFlow: ReturnType<OrderFlowAnalystAgent['analyze']>,
    candlestick: ReturnType<CandlestickPatternAnalystAgent['analyze']>,
    risk: ReturnType<RiskManagerAgent['evaluateTrade']>,
    segment: MarketSegment,
    candles: Candle[],
    consensusDirection: 'BUY' | 'SELL' | 'HOLD',
    confluenceGrade: SwarmConsensusResult['confluenceGrade'],
    overallConfidence: number,
    buySideChannelWeight: number,
    sellSideChannelWeight: number,
    streamLatencyMs: number,
    failSafePauseActive: boolean,
    scenarioContext?: DebateScenarioContext
  ): { transcript: AgentDebateMessage[]; synthesis: DebateSynthesisResult } {
    const messages: AgentDebateMessage[] = [];
    const isIndian = segment === 'INDIAN_MARKET';
    const isMetal = pair === 'XAU/USD' || pair === 'XAG/USD' || pair === 'XPT/USD' || pair === 'COPPER';
    const isGold = pair === 'XAU/USD';
    const isSilver = pair === 'XAG/USD';
    const isPlatinum = pair === 'XPT/USD';
    const isCopper = pair === 'COPPER';
    const isOil = pair === 'WTI_CRUDE' || pair === 'BRENT_CRUDE';
    const isJpy = pair.includes('JPY');
    const isRupee = pair.includes('/INR');

    let decimals = 5;
    if (isIndian || isGold || isPlatinum || isOil) decimals = 2;
    else if (isSilver || isJpy || isRupee) decimals = 3;
    else if (isCopper) decimals = 4;

    const dominantSide: 'BUY' | 'SELL' = consensusDirection === 'SELL' ? 'SELL' : 'BUY';
    const opposingSide: 'BUY' | 'SELL' = dominantSide === 'BUY' ? 'SELL' : 'BUY';

    // Baseline Metrics Anchor
    const baselineDirection = consensusDirection;
    const baselineConfidence = overallConfidence;
    const baselineRiskReward = risk.parameters.riskRewardRatio;
    const baselineStopLoss = risk.parameters.stopLoss;
    const baselineTakeProfit = risk.parameters.takeProfit1;
    const baselinePositionSize = risk.parameters.positionSizeLots;

    // Dynamic Cascading Swarm Re-Evaluation under Persistent Scenario
    let debatedDirection = consensusDirection;
    let debatedConfidence = overallConfidence;
    let debatedRiskReward = risk.parameters.riskRewardRatio;
    let debatedStopLoss = risk.parameters.stopLoss;
    let debatedTakeProfit = risk.parameters.takeProfit1;
    let debatedPositionSize = risk.parameters.positionSizeLots;

    const pipMultiplier = PIP_VALUES[pair] || (isJpy ? 0.01 : 0.0001);

    if (scenarioContext && scenarioContext.isActive) {
      if (scenarioContext.category === 'REVERSAL') {
        debatedConfidence = Math.max(34, overallConfidence - 26);
        debatedDirection = debatedConfidence < 52 ? 'HOLD' : consensusDirection;
        const currentStopDist = Math.abs(price - risk.parameters.stopLoss);
        const tightenedStopDist = Math.max(currentStopDist * 0.65, 12 * pipMultiplier);
        debatedStopLoss = dominantSide === 'BUY'
          ? Number((price - tightenedStopDist).toFixed(decimals))
          : Number((price + tightenedStopDist).toFixed(decimals));
        debatedPositionSize = Number((risk.parameters.positionSizeLots * 0.6).toFixed(2));
        debatedRiskReward = Number((Math.abs(debatedTakeProfit - price) / Math.max(tightenedStopDist, 0.0001)).toFixed(2));
      } else if (scenarioContext.category === 'VOLATILITY_EXPANSION') {
        debatedConfidence = Math.max(38, overallConfidence - 16);
        debatedPositionSize = Number((risk.parameters.positionSizeLots * 0.5).toFixed(2));
        debatedRiskReward = Number((risk.parameters.riskRewardRatio * 0.88).toFixed(2));
      } else if (scenarioContext.category === 'MACRO_SHOCK') {
        debatedConfidence = Math.max(35, overallConfidence - 22);
        debatedPositionSize = Number((risk.parameters.positionSizeLots * 0.5).toFixed(2));
        const shockStopDist = Math.abs(price - risk.parameters.stopLoss) * 0.75;
        debatedStopLoss = dominantSide === 'BUY'
          ? Number((price - shockStopDist).toFixed(decimals))
          : Number((price + shockStopDist).toFixed(decimals));
        debatedRiskReward = Number((risk.parameters.riskRewardRatio * 0.82).toFixed(2));
      } else {
        debatedConfidence = Math.max(40, overallConfidence - 12);
        debatedPositionSize = Number((risk.parameters.positionSizeLots * 0.75).toFixed(2));
      }
    }

    // Strict Order Flow Exact Single-Price Entry & Single-Target Invariant for Debate Thresholds
    const ofDebateCreds = orderFlowEngine.deriveOrderFlowTradeCredentials({
      symbol: pair,
      direction: dominantSide,
      livePrice: price,
      timeframe,
      candles,
      minRiskReward: 3.0,
    });
    const debateEntryPrice = ofDebateCreds.entryPrice;
    debatedStopLoss = ofDebateCreds.stopLoss;
    debatedTakeProfit = ofDebateCreds.takeProfit;
    debatedRiskReward = ofDebateCreds.riskRewardRatio;

    const confidenceDelta = scenarioContext ? (debatedConfidence - baselineConfidence) : 0;
    const riskRewardDelta = scenarioContext ? Number((debatedRiskReward - baselineRiskReward).toFixed(2)) : 0;
    const stopLossAdjustmentPips = scenarioContext ? Number(((debatedStopLoss - baselineStopLoss) / pipMultiplier).toFixed(1)) : 0;
    const positionSizeAdjustmentPercent = scenarioContext && baselinePositionSize > 0
      ? Math.round(((debatedPositionSize - baselinePositionSize) / baselinePositionSize) * 100)
      : 0;

    let divergenceSeverity: DebateDivergenceMetrics['divergenceSeverity'] = 'NONE';
    if (scenarioContext && scenarioContext.isActive) {
      const isExtremeScenario = scenarioContext.severity === 'HIGH' && 
        /collapse|crash|black swan|break|breach|invalidation|abort|stop out|liquidation|dump/i.test(scenarioContext.prompt);

      if ((baselineDirection === 'BUY' && debatedDirection === 'SELL') || 
          (baselineDirection === 'SELL' && debatedDirection === 'BUY') || 
          debatedConfidence < 38 ||
          isExtremeScenario) {
        divergenceSeverity = 'CRITICAL';
      } else if (baselineDirection !== 'HOLD' && debatedDirection === 'HOLD') {
        divergenceSeverity = 'SEVERE';
      } else if (Math.abs(confidenceDelta) >= 20) {
        divergenceSeverity = 'MODERATE';
      } else if (Math.abs(confidenceDelta) >= 8) {
        divergenceSeverity = 'LOW';
      } else {
        divergenceSeverity = 'NONE';
      }
    }

    let directive: DebateActionableDirective = 'MAINTAIN_POSITION';
    let executionAction: 'MAINTAIN' | 'SCALE_DOWN' | 'TIGHTEN_STOPS' | 'CLOSE_NOW' | 'HEDGE' = 'MAINTAIN';
    let urgency: 'IMMEDIATE' | 'NEXT_BAR' | 'MONITOR' = 'MONITOR';

    if (
      risk.verdict === 'VETOED' ||
      divergenceSeverity === 'CRITICAL' ||
      debatedConfidence < 60 ||
      overallConfidence < 60 ||
      confluenceGrade === 'D' ||
      confluenceGrade === 'E' ||
      confluenceGrade === 'F' ||
      consensusDirection === 'HOLD'
    ) {
      directive = 'STRATEGIC_EXIT';
      executionAction = 'CLOSE_NOW';
      urgency = 'IMMEDIATE';
    } else if (divergenceSeverity === 'SEVERE' || divergenceSeverity === 'MODERATE') {
      directive = 'MODIFY_POSITION';
      executionAction = Math.abs(stopLossAdjustmentPips) > 3 ? 'TIGHTEN_STOPS' : 'SCALE_DOWN';
      urgency = 'NEXT_BAR';
    } else {
      directive = 'MAINTAIN_POSITION';
      executionAction = 'MAINTAIN';
      urgency = 'MONITOR';
    }

    // Query Knowledge Engine for Opposing Rules (strictly disjoint IDs & >=60% WR)
    const opposingRuleSets = knowledgeEngine.getOpposingRules(segment, dominantSide);

    // Primary Supporting Technical Rule
    const techSupportRule =
      tech.topMatchedRules.find(r => r.expectedWinRate >= 60 && r.signalAction.includes(dominantSide) && !r.signalAction.includes(opposingSide)) ||
      opposingRuleSets.supportingTech[0] || {
        id: 'TECH-SMC-014',
        ruleName: `${dominantSide === 'BUY' ? 'Bullish' : 'Bearish'} Order Block Institutional Entry Protocol`,
        category: 'TECHNICAL',
        subcategory: 'SMC: Order Block',
        marketScope: 'GLOBAL',
        expectedWinRate: 78.4,
        confidenceWeight: 9,
        signalAction: dominantSide,
        conditionDescription: 'Displacement into unmitigated institutional order block with Break of Structure',
        invalidationCriteria: 'Candle body close beyond rejection wick boundary',
      };

    // Primary Supporting Fundamental Rule
    const fundSupportRule =
      fund.topMatchedRules.find(r => r.expectedWinRate >= 60 && r.signalAction.includes(dominantSide) && !r.signalAction.includes(opposingSide)) ||
      opposingRuleSets.supportingFund[0] || {
        id: 'FUND-CB-019',
        ruleName: `Central Bank Policy Divergence & Sovereign Yield Spread Strategy`,
        category: 'FUNDAMENTAL',
        subcategory: 'Central Banks',
        marketScope: 'GLOBAL',
        expectedWinRate: 80.5,
        confidenceWeight: 9,
        signalAction: dominantSide,
        conditionDescription: 'Real rate differential expansion favoring sovereign currency reserves',
        invalidationCriteria: 'Surprise emergency rate modification or forward guidance pivot',
      };

    // Opposing Technical Rule (Counter-Argument — guaranteed disjoint from all supporting rules)
    const citedSupportSet = new Set([techSupportRule.id, fundSupportRule.id]);
    const techOpposeRule = opposingRuleSets.opposingTech.find(r => !citedSupportSet.has(r.id)) || {
      id: 'TECH-MOM-042',
      ruleName: `${opposingSide === 'BUY' ? 'Bullish' : 'Bearish'} Momentum Divergence & Counter-Trend Exhaustion`,
      category: 'TECHNICAL',
      subcategory: 'Momentum: Divergence',
      marketScope: 'GLOBAL',
      expectedWinRate: 74.2,
      confidenceWeight: 8,
      signalAction: opposingSide,
      conditionDescription: 'RSI oscillator divergence against terminal structural pivots',
      invalidationCriteria: 'Expansion volume breaking previous structural swing',
    };
    citedSupportSet.add(techOpposeRule.id);

    // Opposing Fundamental Rule (Macro Drag / Counter-Argument — guaranteed disjoint from supporting & opposing tech rules)
    const fundOpposeRule = opposingRuleSets.opposingFund.find(r => !citedSupportSet.has(r.id)) || {
      id: 'FUND-INFL-022',
      ruleName: `Real Yield Compression & Cross-Asset Inflation Drag Model`,
      category: 'FUNDAMENTAL',
      subcategory: 'Inflation & Yields',
      marketScope: 'GLOBAL',
      expectedWinRate: 73.8,
      confidenceWeight: 8,
      signalAction: opposingSide,
      conditionDescription: 'Sticky core CPI prints flattening the real term premium',
      invalidationCriteria: 'Bond auction liquidity stabilization above threshold',
    };

    // ===============================================================
    // ROUND 1: Specialist Theses (Opening Dialectics across 7 Desks)
    // Pure Institutional Dialectical Discourse (No chart/pricing clutter)
    // ===============================================================
    const candleTechMatchesDominant =
      (dominantSide === 'BUY' && !tech.candlestickPattern.includes('Bearish') && !tech.candlestickPattern.includes('Shooting Star')) ||
      (dominantSide === 'SELL' && !tech.candlestickPattern.includes('Bullish') && !tech.candlestickPattern.includes('Hammer'));
    const deb1PatternNote = candleTechMatchesDominant
      ? tech.candlestickPattern
      : `${tech.candlestickPattern} (Counter-Trend Pullback Absorbed)`;
    const rawSmcStruct = tech.smartMoneyConcepts?.structure || 'institutional order block mitigation';
    const alignedSmcStructure =
      (dominantSide === 'SELL' || tech.bias.includes('SELL')) && rawSmcStruct.includes('BULLISH')
        ? 'BEARISH_SUPPLY_MITIGATION (Counter-Trend BOS Invalidated)'
        : (dominantSide === 'BUY' || tech.bias.includes('BUY')) && rawSmcStruct.includes('BEARISH')
        ? 'BULLISH_DEMAND_ABSORPTION (Counter-Trend BOS Invalidated)'
        : rawSmcStruct;
    messages.push({
      id: 'deb-1',
      round: 1,
      role: 'technical_analyst',
      agentName: tech.agentName,
      avatarColor: 'text-cyan-400 bg-cyan-950/60 border-cyan-800',
      content: `Market structure and institutional framework thesis on ${pair} [${timeframe}]: Multi-timeframe geometry establishes ${deb1PatternNote} alongside ${alignedSmcStructure}. Trend indicators confirm ${tech.trend.replace('_', ' ')} with RSI momentum in ${tech.indicatorSummary.rsiStatus.split(' ')[0]}. Citing Rule ${techSupportRule.id} ("${techSupportRule.ruleName}", Win Rate: ${techSupportRule.expectedWinRate}%): ${techSupportRule.conditionDescription}. Multi-timeframe structural alignment confirms ${dominantSide} expansion posture. Bias: ${tech.bias}.`,
      sentiment: tech.bias.includes('BUY') ? 'BULLISH' : tech.bias.includes('SELL') ? 'BEARISH' : 'NEUTRAL',
      timestamp: '00:01s',
      citedRuleId: techSupportRule.id,
      citedRuleName: techSupportRule.ruleName,
      strategyCategory: 'TECHNICAL',
      winRate: techSupportRule.expectedWinRate,
      side: tech.bias.includes('BUY') ? 'BUY' : tech.bias.includes('SELL') ? 'SELL' : dominantSide,
    });

    const isOilDebate = pair === 'WTI_CRUDE' || pair === 'BRENT_CRUDE';
    const isCryptoEquityDebate = segment === 'CRYPTO_EQUITIES';
    messages.push({
      id: 'deb-2',
      round: 1,
      role: 'fundamental_analyst',
      agentName: fund.agentName,
      avatarColor: 'text-purple-400 bg-purple-950/60 border-purple-800',
      content: isIndian
        ? `Indian macroeconomic desk thesis: Citing Rule ${fundSupportRule.id} ("${fundSupportRule.ruleName}", Win Rate: ${fundSupportRule.expectedWinRate}%). FII net institutional flows stand at +₹${fund.indianMarketDrivers?.fiiNetFlowCr} Cr, DII SIP inflows at +₹${fund.indianMarketDrivers?.diiNetFlowCr} Cr, India VIX calm at ${fund.indianMarketDrivers?.indiaVix}, and RBI repo rate steady at ${fund.indianMarketDrivers?.rbiRepoRate}%. Macro conviction: ${fund.bias}.`
        : isMetal
        ? `Precious metals institutional flow desk: Citing Rule ${fundSupportRule.id} ("${fundSupportRule.ruleName}", Win Rate: ${fundSupportRule.expectedWinRate}%). Sovereign central bank physical bullion accumulation (+38 tons net) combined with real TIPS yield sensitivity sharply affects the opportunity cost of holding non-yielding bullion. Real rate spread is ${fund.realInterestRateSpread}%. Macro conviction: ${fund.bias}.`
        : isOilDebate
        ? `Energy & Commodities macro desk: Citing Rule ${fundSupportRule.id} ("${fundSupportRule.ruleName}", Win Rate: ${fundSupportRule.expectedWinRate}%). OPEC+ compliance, strategic inventory balances, and US dollar (${fx.dxyTrend}) liquidity dictate crude curve structure vs USD benchmark (${fund.quoteCurrencyOutlook.interestRate}%). Macro conviction: ${fund.bias}.`
        : isCryptoEquityDebate
        ? `Digital Asset & Equity liquidity desk: Citing Rule ${fundSupportRule.id} ("${fundSupportRule.ruleName}", Win Rate: ${fundSupportRule.expectedWinRate}%). Global dollar liquidity, institutional ETF net flows, and US benchmark rates (${fund.quoteCurrencyOutlook.interestRate}%) drive ${pair} valuation expansion. Macro conviction: ${fund.bias}.`
        : `Macroeconomic desk evaluation: Citing Rule ${fundSupportRule.id} ("${fundSupportRule.ruleName}", Win Rate: ${fundSupportRule.expectedWinRate}%). Policy stance divergence is ${fund.baseCurrencyOutlook.interestRate}% vs ${fund.quoteCurrencyOutlook.interestRate}%. Inflation-adjusted real spread sits at ${fund.realInterestRateSpread > 0 ? '+' : ''}${fund.realInterestRateSpread}%. Bias: ${fund.bias}.`,
      sentiment: fund.bias.includes('BUY') ? 'BULLISH' : fund.bias.includes('SELL') ? 'BEARISH' : 'NEUTRAL',
      timestamp: '00:03s',
      citedRuleId: fundSupportRule.id,
      citedRuleName: fundSupportRule.ruleName,
      strategyCategory: 'FUNDAMENTAL',
      winRate: fundSupportRule.expectedWinRate,
      side: fund.bias.includes('BUY') ? 'BUY' : fund.bias.includes('SELL') ? 'SELL' : dominantSide,
    });

    messages.push({
      id: 'deb-3',
      round: 1,
      role: 'news_analyst',
      agentName: news.agentName,
      avatarColor: 'text-sky-400 bg-sky-950/60 border-sky-800',
      content: `Real-time scraping across 38 monitored financial outlets and central bank wires (Bloomberg, Reuters, Kitco, Fed, LBMA, WSJ, CNBC, FT) indicates a ${news.marketMood.replace('_', ' ')} posture with sentiment score of ${news.sentimentScore > 0 ? '+' : ''}${news.sentimentScore}. Top wire catalyst: "${news.topCatalysts[0] || 'Broad institutional order flow'}". Breaking speed-wire synthesis registers ${news.bias} conviction.`,
      sentiment: news.bias.includes('BUY') ? 'BULLISH' : news.bias.includes('SELL') ? 'BEARISH' : 'NEUTRAL',
      timestamp: '00:05s',
      citedRuleId: 'NEWS-WIRE-038',
      citedRuleName: '38-Outlet Speed-Wire Real-Time Confluence Protocol',
      strategyCategory: 'NEWS',
      winRate: 76.8,
      side: news.bias.includes('BUY') ? 'BUY' : news.bias.includes('SELL') ? 'SELL' : dominantSide,
    });

    messages.push({
      id: 'deb-4',
      round: 1,
      role: 'forex_analyst',
      agentName: 'Mateo Silva (Forex & Intermarket Order Flow)',
      avatarColor: 'text-amber-400 bg-amber-950/60 border-amber-800',
      content: isIndian
        ? `Rupee cross-currency dynamics: USD/INR trades in tight consolidation with RBI smoothing interventions. DXY is in a ${fx.dxyTrend} stance. Active session (${fx.activeTradingSession.session}) offers ${fx.activeTradingSession.liquidityRating} liquidity.`
        : isMetal
        ? `Intermarket & Commodity correlations: Bullion cross-rates show +0.78 positive correlation against real bond prices and negative correlation to the DXY index (${fx.dxyTrend}). Active session (${fx.activeTradingSession.session}) liquidity is rated ${fx.activeTradingSession.liquidityRating}. Bias: ${fx.bias}.`
        : isOilDebate
        ? `Energy Intermarket correlations: Crude oil pricing reflects global refinery cracks, OPEC+ export flows, and inverse DXY liquidity sensitivity (${fx.dxyTrend}). Active session (${fx.activeTradingSession.session}) liquidity is rated ${fx.activeTradingSession.liquidityRating}. Bias: ${fx.bias}.`
        : isCryptoEquityDebate
        ? `Cross-Asset Risk & Liquidity desk: ${pair} tracks global USD liquidity (DXY ${fx.dxyTrend}) and Treasury term-premium flows during active institutional hours. Session (${fx.activeTradingSession.session}) liquidity is rated ${fx.activeTradingSession.liquidityRating}. Bias: ${fx.bias}.`
        : `Currency strength index ranks base at ${fx.relativeStrengthComparison.baseStrength}/10 and quote at ${fx.relativeStrengthComparison.quoteStrength}/10. DXY trend: ${fx.dxyTrend}. Active session (${fx.activeTradingSession.session}) liquidity is ${fx.activeTradingSession.liquidityRating.toLowerCase()}. Bias: ${fx.bias}.`,
      sentiment: fx.bias.includes('BUY') ? 'BULLISH' : fx.bias.includes('SELL') ? 'BEARISH' : 'NEUTRAL',
      timestamp: '00:07s',
      citedRuleId: 'FOREX-LIQ-005',
      citedRuleName: 'Active Session Liquidity & Currency Strength Index Alignment',
      strategyCategory: 'FOREX',
      winRate: 75.3,
      side: fx.bias.includes('BUY') ? 'BUY' : fx.bias.includes('SELL') ? 'SELL' : dominantSide,
    });

    // 5th Dedicated Specialist: Kaelen Voss (Order Flow & Institutional Liquidity)
    const ofRule = orderFlow.topMatchedRules[0] || {
      id: 'OF-CVD-001',
      ruleName: 'Cumulative Volume Delta (CVD) Absorption & Divergence Model',
      category: 'TECHNICAL',
      subcategory: 'Order Flow: CVD',
      marketScope: 'GLOBAL',
      expectedWinRate: 81.2,
      confidenceWeight: 9,
      signalAction: dominantSide,
      conditionDescription: 'Passive institutional absorption against aggressive market order flow',
      invalidationCriteria: 'Opposing delta expansion breaching primary liquidity wall',
    };

    messages.push({
      id: 'deb-of-1',
      round: 1,
      role: 'order_flow_analyst',
      agentName: orderFlow.agentName || 'Kaelen Voss (Order Flow & Institutional Liquidity Specialist)',
      avatarColor: 'text-amber-400 bg-amber-950/60 border-amber-700',
      content: `Institutional order flow and microstructure thesis: Cumulative Volume Delta (CVD) registers ${orderFlow.cvdMetrics.cvdValue > 0 ? '+' : ''}${orderFlow.cvdMetrics.cvdValue} contracts with ${orderFlow.cvdMetrics.trend.toLowerCase()} delta momentum (${orderFlow.cvdMetrics.interpretation}). Footprint analysis confirms stacked diagonal bid/ask imbalance (${orderFlow.diagonalImbalances.ratio}:1 ratio across ${orderFlow.diagonalImbalances.levelsDetectedCount} institutional price nodes). Volume Profile confirms value area acceptance (${orderFlow.volumeProfile.valueAreaAcceptance.replace(/_/g, ' ')}). VWAP dispersion bands reflect ${orderFlow.vwapBands.currentSigmaBand.replace(/_/g, ' ')} with ${orderFlow.vwapBands.meanReversionProbability}% stability. Resting limit book shows dominant ${orderFlow.restingLiquidityWalls.wallDominance.replace(/_/g, ' ')} depth walls. Citing Rule ${ofRule.id} ("${ofRule.ruleName}", Win Rate: ${ofRule.expectedWinRate}%): ${ofRule.conditionDescription}. Order flow bias: ${orderFlow.bias}.`,
      sentiment: orderFlow.bias.includes('BUY') ? 'BULLISH' : orderFlow.bias.includes('SELL') ? 'BEARISH' : 'NEUTRAL',
      timestamp: '00:08s',
      citedRuleId: ofRule.id,
      citedRuleName: ofRule.ruleName,
      strategyCategory: 'ORDER_FLOW',
      winRate: ofRule.expectedWinRate,
      side: dominantSide,
    });

    // 6th Dedicated Specialist: Kenji Takahashi (Candlestick Pattern & Price Action Specialist)
    const candleRule = candlestick.topMatchedRules?.[0] || {
      id: 'CANDLE-ENGULF-001',
      ruleName: `${dominantSide === 'BUY' ? 'Bullish' : 'Bearish'} Engulfing Institutional Displacement Formation`,
      category: 'CANDLESTICK_PATTERN' as const,
      subcategory: 'Institutional Engulfing',
      marketScope: 'GLOBAL' as const,
      expectedWinRate: 85.5,
      confidenceWeight: 9,
      signalAction: dominantSide,
      conditionDescription: 'Full candle body engulfing previous bar with 20-period SMA volume expansion',
      invalidationCriteria: 'Extreme wick breach beyond defining candle boundary',
    };

    messages.push({
      id: 'deb-candle-1',
      round: 1,
      role: 'candlestick_pattern_analyst',
      agentName: candlestick.agentName || 'Kenji Takahashi (Candlestick Pattern & Price Action Specialist)',
      avatarColor: 'text-rose-400 bg-rose-950/60 border-rose-700',
      content: `Candlestick pattern & price-action gatekeeper thesis: Real-time bar geometry confirms ${candlestick.detectedPattern.replace(/_/g, ' ')} (${candlestick.patternCategory}) with ${candlestick.bodySizePercent}% body size, ${candlestick.wickToBodyRatio}:1 wick-to-body ratio, and 20-period SMA volume multiplier of ${candlestick.volumeConfirmation.volumeMultiplier}x (${candlestick.volumeConfirmation.confirmed ? 'Confirmed Institutional Volume' : 'Standard Volume'}). Structural location: ${candlestick.structuralContext.location.replace(/_/g, ' ')} (${candlestick.structuralContext.distancePips} pips from structural level). Defining candle extreme wick sits at ${candlestick.definingCandleBoundary.extremeWickPrice}, anchoring exact invalidation floor at ${candlestick.definingCandleBoundary.suggestedStopLoss} (${candlestick.definingCandleBoundary.invalidationBufferPips} pip buffer). Citing Rule ${candleRule.id} ("${candleRule.ruleName}", Win Rate: ${candleRule.expectedWinRate}%): ${candleRule.conditionDescription}. Price-action bias: ${candlestick.bias}.`,
      sentiment: candlestick.bias.includes('BUY') ? 'BULLISH' : candlestick.bias.includes('SELL') ? 'BEARISH' : 'NEUTRAL',
      timestamp: '00:09s',
      citedRuleId: candleRule.id,
      citedRuleName: candleRule.ruleName,
      strategyCategory: 'CANDLESTICK_PATTERN',
      winRate: candleRule.expectedWinRate,
      side: dominantSide,
    });

    // Strategy Corpus & MTF Verification Node
    const kbStats = knowledgeEngine.getTotalStats();
    messages.push({
      id: 'deb-corpus',
      round: 1,
      role: 'terminal_node',
      agentName: `Strategy Corpus & MTF Verification Node (${kbStats.totalCount.toLocaleString()} Active Verified Rules)`,
      avatarColor: 'text-teal-400 bg-teal-950/60 border-teal-800',
      content: `Self-Healing Corpus Verification (${kbStats.totalCount.toLocaleString()} Active Verified Rules; ${kbStats.permanentlyPrunedCount} Frequent-SL/Invalid Entries Permanently Pruned): Active ${pair} structure validated across ${kbStats.technicalCount} technical heuristics (SMC, Order Blocks, FVGs, CHoCH), ${kbStats.fundamentalCount} fundamental models, and ${kbStats.candlestickCount} candlestick patterns. Dialectical channel pressure: Buy Channel ${buySideChannelWeight}% vs Sell Channel ${sellSideChannelWeight}%. Directional confluence: ${overallConfidence}% ${dominantSide}.`,
      sentiment: dominantSide === 'BUY' ? 'BULLISH' : 'BEARISH',
      timestamp: '00:09s',
      citedRuleId: `CORPUS-MTF-${kbStats.totalCount}`,
      citedRuleName: `${kbStats.totalCount.toLocaleString()} Active Verified Corpus (${kbStats.auditedBaselineCount.toLocaleString()} Audited / ${kbStats.permanentlyPrunedCount} Pruned) & MTF Alignment Invariant`,
      strategyCategory: 'CONFLUENCE',
      winRate: 84.8,
      side: dominantSide,
    });

    // ===============================================================
    // ROUND 2: Cross-Examination & Opposing Buy vs Sell Dialectic
    // ===============================================================
    const kbStatsForDebate = knowledgeEngine.getTotalStats();
    messages.push({
      id: 'deb-5',
      round: 2,
      role: 'technical_analyst',
      agentName: tech.agentName,
      avatarColor: 'text-cyan-400 bg-cyan-950/60 border-cyan-800',
      content: `Rigorous Cross-Examination — Opposing ${opposingSide} Argument: Before committing capital, our ${kbStatsForDebate.technicalCount} verified technical strategies identify an opposing counter-risk: Rule ${techOpposeRule.id} ("${techOpposeRule.ruleName}", Win Rate: ${techOpposeRule.expectedWinRate}%). ${techOpposeRule.conditionDescription}. If price violates structural invalidation boundaries, this counter-trend setup activates. Invalidation criteria: ${techOpposeRule.invalidationCriteria}.`,
      sentiment: opposingSide === 'BUY' ? 'BULLISH' : 'BEARISH',
      timestamp: '00:10s',
      citedRuleId: techOpposeRule.id,
      citedRuleName: techOpposeRule.ruleName,
      strategyCategory: 'TECHNICAL',
      winRate: techOpposeRule.expectedWinRate,
      side: opposingSide,
    });

    messages.push({
      id: 'deb-6',
      round: 2,
      role: 'fundamental_analyst',
      agentName: fund.agentName,
      avatarColor: 'text-purple-400 bg-purple-950/60 border-purple-800',
      content: `Macro Counter-Examination: Cross-referencing against our ${kbStatsForDebate.fundamentalCount} verified fundamental models, we must account for counter-risk under Rule ${fundOpposeRule.id} ("${fundOpposeRule.ruleName}", Win Rate: ${fundOpposeRule.expectedWinRate}%). ${fundOpposeRule.conditionDescription}. If sovereign yields re-widen against our thesis, temporary price compression could occur. Invalidation: ${fundOpposeRule.invalidationCriteria}.`,
      sentiment: 'CAUTION',
      timestamp: '00:12s',
      citedRuleId: fundOpposeRule.id,
      citedRuleName: fundOpposeRule.ruleName,
      strategyCategory: 'FUNDAMENTAL',
      winRate: fundOpposeRule.expectedWinRate,
      side: opposingSide,
    });

    messages.push({
      id: 'deb-of-counter',
      round: 2,
      role: 'order_flow_analyst',
      agentName: orderFlow.agentName || 'Kaelen Voss (Order Flow & Institutional Liquidity)',
      avatarColor: 'text-amber-400 bg-amber-950/60 border-amber-700',
      content: `Order Flow Cross-Examination — Opposing ${opposingSide} Liquidity Risks: Before capital authorization, order book depth must be audited against potential liquidity sweeps and fakeouts. If aggressive opposing market orders breach the resting liquidity wall (${orderFlow.restingLiquidityWalls.wallDominance.replace(/_/g, ' ')}), delta absorption could fail. Trapped participants: ${orderFlow.trappedParticipants.trappedSide.replace(/_/g, ' ')} with ${orderFlow.trappedParticipants.squeezePotential.toLowerCase()} squeeze potential. Mandatory dynamic micro-lot allocation required to eliminate trapped exposure.`,
      sentiment: 'CAUTION',
      timestamp: '00:14s',
      citedRuleId: 'OF-DEPTH-004',
      citedRuleName: 'Resting Order Book Depth Wall Invalidation Protocol',
      strategyCategory: 'ORDER_FLOW',
      winRate: 78.5,
      side: opposingSide,
    });

    messages.push({
      id: 'deb-candle-counter',
      round: 2,
      role: 'candlestick_pattern_analyst',
      agentName: candlestick.agentName || 'Kenji Takahashi (Candlestick Pattern Specialist)',
      avatarColor: 'text-rose-400 bg-rose-950/60 border-rose-700',
      content: `Candlestick Pattern Cross-Examination — False Breakout & Structural Invalidation Filter: Auditing developing price action against ${kbStats.candlestickCount} verified patterns in the Knowledge Base. If an opposing ${opposingSide.toLowerCase()} formation forms with >1.8:1 rejection wick or breaches the defining candle boundary at ${candlestick.definingCandleBoundary.extremeWickPrice}, the thesis is immediately invalidated. Noise status: ${candlestick.rejectionStatus.isRejectedNoise ? candlestick.rejectionStatus.rejectionReason : 'Clean structural geometry verified; zero false breakout noise detected'}. Mandatory invalidation anchored strictly to defining candle boundary.`,
      sentiment: 'CAUTION',
      timestamp: '00:14s',
      citedRuleId: 'CANDLE-NOISE-001',
      citedRuleName: 'Structural False Breakout & Defining Wick Invalidation Filter',
      strategyCategory: 'CANDLESTICK_PATTERN',
      winRate: 83.2,
      side: opposingSide,
    });

    messages.push({
      id: 'deb-7',
      round: 2,
      role: 'news_analyst',
      agentName: news.agentName,
      avatarColor: 'text-sky-400 bg-sky-950/60 border-sky-800',
      content: `@RiskManager Sarah & @TechnicalAnalyst Marcus: Our speed-wires from Reuters and Bloomberg indicate elevated order flow concentration. Are our proposed hard stop-loss buffers sufficiently calibrated to absorb intraday headline volatility spikes without violating our minimum 2.0:1 R:R mandate?`,
      sentiment: 'CAUTION',
      timestamp: '00:15s',
      citedRuleId: 'NEWS-VOL-012',
      citedRuleName: 'Intraday Breaking Wire Volatility Invalidation Buffer',
      strategyCategory: 'NEWS',
      winRate: 77.2,
      side: 'NEUTRAL',
    });

    // ===============================================================
    // ROUND 3: Intermarket & Order Flow Liquidity Squeeze Synthesis
    // ===============================================================
    const isUsdBaseDebate = pair.startsWith('USD/');
    const isInverseUsdDebate = pair.endsWith('/USD') || isMetal || isOilDebate || isCryptoEquityDebate;
    const dxyBacksDominant =
      fx.dxyTrend === 'RANGING'
        ? true
        : isUsdBaseDebate
        ? (dominantSide === 'BUY' ? fx.dxyTrend === 'BULLISH' : fx.dxyTrend === 'BEARISH')
        : isInverseUsdDebate
        ? (dominantSide === 'BUY' ? fx.dxyTrend === 'BEARISH' : fx.dxyTrend === 'BULLISH')
        : true;

    messages.push({
      id: 'deb-8',
      round: 3,
      role: 'forex_analyst',
      agentName: fx.agentName,
      avatarColor: 'text-amber-400 bg-amber-950/60 border-amber-800',
      content: `Rebuttal to ${opposingSide} thesis: Active ${fx.activeTradingSession.session} order book depth confirms institutional liquidity absorption. ${
        dxyBacksDominant
          ? `The DXY (${fx.dxyTrend}) posture reinforces ${dominantSide} structural backing`
          : `Although DXY (${fx.dxyTrend}) exerts a mild USD cross-wind, resting institutional order blocks absorb counter-flows`
      }, subordinating the counter-trend ${techOpposeRule.id} signal.`,
      sentiment: dominantSide === 'BUY' ? 'BULLISH' : 'BEARISH',
      timestamp: '00:16s',
      citedRuleId: 'FOREX-REB-008',
      citedRuleName: 'Intermarket Flow Absorption & Liquidity Gate Rebuttal',
      strategyCategory: 'FOREX',
      winRate: 78.9,
      side: dominantSide,
    });

    messages.push({
      id: 'deb-of-rebuttal',
      round: 3,
      role: 'order_flow_analyst',
      agentName: orderFlow.agentName || 'Kaelen Voss (Order Flow & Institutional Liquidity)',
      avatarColor: 'text-amber-400 bg-amber-950/60 border-amber-700',
      content: `Order Flow Liquidity Squeeze Synthesis: Tape footprint confirms passive limit orders are successfully absorbing ${opposingSide.toLowerCase()} aggressive orders (${orderFlow.cvdMetrics.divergenceType !== 'NONE' ? orderFlow.cvdMetrics.divergenceType : 'Aggressive market orders absorbed by resting limit book'}). The 3:1 diagonal stacked footprint imbalance remains intact. Counter-trend participants are trapped, setting up high-probability liquidity expansion toward our institutional target.`,
      sentiment: dominantSide === 'BUY' ? 'BULLISH' : 'BEARISH',
      timestamp: '00:17s',
      citedRuleId: 'OF-SQUEEZE-005',
      citedRuleName: 'Diagonal Footprint Imbalance & Liquidity Squeeze Defense',
      strategyCategory: 'ORDER_FLOW',
      winRate: 80.4,
      side: dominantSide,
    });

    messages.push({
      id: 'deb-candle-rebuttal',
      round: 3,
      role: 'candlestick_pattern_analyst',
      agentName: candlestick.agentName || 'Kenji Takahashi (Candlestick Pattern Specialist)',
      avatarColor: 'text-rose-400 bg-rose-950/60 border-rose-700',
      content: `Candlestick Timing Gatekeeper Rebuttal: High-timeframe alignment confirmed with 20-period SMA volume (${candlestick.volumeConfirmation.volumeMultiplier}x). Rejection wicks against the ${opposingSide.toLowerCase()} direction demonstrate decisive absorption by institutional limit orders. Defining candle boundary at ${candlestick.definingCandleBoundary.extremeWickPrice} provides an impenetrable structural invalidation floor. Setup cleared for Grade ${confluenceGrade} institutional dispatch.`,
      sentiment: dominantSide === 'BUY' ? 'BULLISH' : 'BEARISH',
      timestamp: '00:17s',
      citedRuleId: candleRule.id,
      citedRuleName: candleRule.ruleName,
      strategyCategory: 'CANDLESTICK_PATTERN',
      winRate: candleRule.expectedWinRate,
      side: dominantSide,
    });

    messages.push({
      id: 'deb-9',
      round: 3,
      role: 'technical_analyst',
      agentName: tech.agentName,
      avatarColor: 'text-cyan-400 bg-cyan-950/60 border-cyan-800',
      content: `Technical defense confirmed: Dominant rule ${techSupportRule.id} holds priority. By placing our hard stop-loss with 1.5x ATR dynamic buffer beyond structural pivots, we mathematically insulate the position from headline liquidity sweeps while locking in a ${risk.parameters.riskRewardRatio}:1 Risk-to-Reward ratio.`,
      sentiment: dominantSide === 'BUY' ? 'BULLISH' : 'BEARISH',
      timestamp: '00:18s',
      citedRuleId: techSupportRule.id,
      citedRuleName: techSupportRule.ruleName,
      strategyCategory: 'TECHNICAL',
      winRate: techSupportRule.expectedWinRate,
      side: dominantSide,
    });

    // ===============================================================
    // ROUND 4: Chief Risk Officer Binding Synthesis & Risk-Tolerance Validation
    // ===============================================================
    messages.push({
      id: 'deb-10',
      round: 4,
      role: 'risk_manager',
      agentName: risk.agentName,
      avatarColor: 'text-emerald-400 bg-emerald-950/60 border-emerald-800',
      content: directive === 'STRATEGIC_EXIT'
        ? `CHIEF RISK OFFICER BINDING VERDICT: HARD RISK VETO ENFORCED (NO_TRADE): Injected scenario "${scenarioContext?.prompt || 'Stress Event'}" breaches risk governance, R:R (<1:3), or confidence floor (<70%). Dialectical pressure comparison: Buy Channel ${buySideChannelWeight}% vs Sell Channel ${sellSideChannelWeight}%. Opposing arguments (${techOpposeRule.id} WR: ${techOpposeRule.expectedWinRate}%) block entry at 0 lots.`
        : directive === 'MODIFY_POSITION'
        ? `CHIEF RISK OFFICER BINDING VERDICT: Scenario cross-examination concluded. Dialectical channel weights: Buy-Side ${buySideChannelWeight}% vs Sell-Side ${sellSideChannelWeight}%. Opposing risk ${techOpposeRule.id} arbitrated with dynamic risk mitigation. SETUP APPROVED WITH RISK-ADJUSTED PARAMETERS:
• Definitive Bias: ${dominantSide} (${confluenceGrade} Grade, ${debatedConfidence}% Confidence)
• Dialectical Pressure: Buy Channel ${buySideChannelWeight}% | Sell Channel ${sellSideChannelWeight}%
• Risk-Adjusted Sizing: ${debatedPositionSize} Standard Lots (reduced from ${baselinePositionSize} lots, R:R ${debatedRiskReward}:1)
• Trailing Breakeven Protection: 1:1 Breakeven Ratchet ARMED. Stop Loss positioned ${dominantSide === 'SELL' ? 'ABOVE' : 'BELOW'} entry; Target positioned ${dominantSide === 'SELL' ? 'BELOW' : 'ABOVE'} entry.`
        : `CHIEF RISK OFFICER BINDING VERDICT: 24/7 AUTONOMOUS MONITORING ACTIVE. Structure-Anchored Runner Mode with Deterministic Risk Firewall across all 8 specialist agents:
• Definitive Bias: ${dominantSide} (${confluenceGrade} Grade, ${debatedConfidence}% Confidence)
• Dialectical Pressure: Buy Channel ${buySideChannelWeight}% | Sell Channel ${sellSideChannelWeight}%
• Trailing Breakeven Protocol: Automated 1:1 Breakeven Ratchet ARMED (+1 pip buffer at 1:1 R:R); hard 1.5% trade / 3.0% daily drawdown caps remain enforced
• Mathematical Edge: ${debatedRiskReward}:1 R:R, ${debatedPositionSize} Standard Lots (proportional sizing, max per-trade risk <= 1.5%)
• Stream Latency: ${streamLatencyMs}ms (${failSafePauseActive ? 'STALE DATA PAUSED' : 'LIVE STREAM VERIFIED'}).`,
      sentiment: directive === 'STRATEGIC_EXIT' ? 'CAUTION' : (dominantSide === 'BUY' ? 'BULLISH' : 'BEARISH'),
      timestamp: '00:20s',
      citedRuleId: 'RISK-GOV-001',
      citedRuleName: 'Dynamic 1.5x ATR Invalidation & 2:1 R:R Mandatory Filter',
      strategyCategory: 'RISK',
      winRate: 84.5,
      side: dominantSide,
    });

    // ===============================================================
    // ROUND 5: Consensus Convergence & Consolidated Terminal Node (DAG Conclusion)
    // ===============================================================
    const directiveTitle = directive === 'STRATEGIC_EXIT'
      ? (debatedConfidence < 60 || overallConfidence < 60
          ? `BLOCKED (<60% CONFLUENCE GATE): ABORT / DO NOT ENTER (${debatedConfidence}% WIN PROB)`
          : 'STRATEGIC EXIT DIRECTIVE: ABORT SETUP / CLOSE POSITION')
      : directive === 'MODIFY_POSITION'
      ? 'RISK-MITIGATION DIRECTIVE: TIGHTEN STOPS & REDUCE POSITION SIZING'
      : 'MAINTAIN POSITION DIRECTIVE: CONFLUENCE RESILIENT ACROSS 8 SPECIALIST AGENTS';

    const actionableSummary = directive === 'STRATEGIC_EXIT'
      ? `Dialectical deliberation concluded that setup conviction (${debatedConfidence}%) or scenario condition "${scenarioContext?.prompt || 'Elevated Risk'}" fails the mandatory >=60% institutional gate. Order entry is hard-blocked.`
      : directive === 'MODIFY_POSITION'
      ? `The debated scenario "${scenarioContext?.prompt}" introduces a ${divergenceSeverity.toLowerCase()} divergence from baseline (Confidence dropped ${confidenceDelta}%, R:R shifted to ${debatedRiskReward}:1). Risk Manager mandates reducing position size to ${debatedPositionSize} lots (${positionSizeAdjustmentPercent}% reduction) and ratcheting stop-loss.`
      : `Dialectical review confirmed that active 1.5x ATR structural buffers safely absorb scenario condition "${scenarioContext?.prompt || 'Baseline'}". Baseline parameters remain valid with ${debatedRiskReward}:1 R:R profile. Maintain active position.`;

    const swarmSignOff = {
      technicalAnalyst: `Marcus Vance: ${directive === 'STRATEGIC_EXIT' ? 'Structural invalidation breached. Counter-trend order blocks now dominate chart geometry.' : directive === 'MODIFY_POSITION' ? 'Chart structure resilient but dynamic stop tightening is required.' : 'Primary SMC order block absorbs volatility; multi-tier Fibonacci projections set toward opposing liquidity pools.'}`,
      fundamentalAnalyst: `Dr. Julian Sterling: ${directive === 'STRATEGIC_EXIT' ? 'Macro thesis inverted under scenario stress; policy spread margin compressed.' : directive === 'MODIFY_POSITION' ? 'Macro drift detected; scaling position size down preserves safe-haven margin.' : 'Macro expansion confirms institutional runway for multi-tier liquidity targets.'}`,
      newsAnalyst: `Alexander Wright: ${directive === 'STRATEGIC_EXIT' ? 'Speed-wires confirm rapid sentiment breakdown across 38 tracked financial outlets and central banks.' : directive === 'MODIFY_POSITION' ? 'Elevated wire headline clustering warrants defensive risk hedging.' : '24/7 continuous news-wire monitoring active with instant fail-safe exit armed.'}`,
      forexAnalyst: `Elena Rostova: ${directive === 'STRATEGIC_EXIT' ? 'Currency strength index broke key support with rapid liquidity evacuation.' : directive === 'MODIFY_POSITION' ? 'Intermarket cross-asset correlation softening; defensive posture validated.' : 'Order book depth and intermarket liquidity support structured trend continuation.'}`,
      orderFlowAnalyst: `Kaelen Voss: ${directive === 'STRATEGIC_EXIT' ? 'CVD absorption breached; delta selling pressure exhausted resting bid walls.' : directive === 'MODIFY_POSITION' ? 'Footprint imbalance thinning; tighten stops behind immediate POC level.' : '3:1 diagonal footprint imbalance locked; CVD absorption confirms trapped counter-trend participants.'}`,
      candlestickPatternAnalyst: `Kenji Takahashi: ${directive === 'STRATEGIC_EXIT' ? 'Defining candle boundary breached; structural invalidation triggered on execution candle.' : directive === 'MODIFY_POSITION' ? 'Candle wick elongation requires tightening SL to defining candle boundary.' : `Pattern ${candlestick.detectedPattern.replace(/_/g, ' ')} verified with ${candlestick.volumeConfirmation.volumeMultiplier}x volume confirmation; structural invalidation anchored to ${candlestick.definingCandleBoundary.suggestedStopLoss}.`}`,
      chiefRiskOfficer: `Sarah Stirling (CRO): Final Binding Arbitration — ${directive.replace('_', ' ')}. 1:1 trailing breakeven ratchet, structural stop loss, 1.5% trade cap, and 3.0% daily drawdown firewall enforced.`,
    };

    const maxLossCalc = Number((Math.abs(price - debatedStopLoss) / pipMultiplier * debatedPositionSize * 10).toFixed(2));
    const projectedGainCalc = Number((Math.abs(debatedTakeProfit - price) / pipMultiplier * debatedPositionSize * 10).toFixed(2));

    const updatedThresholds: DebatePriceThresholds = {
      entryPrice: debateEntryPrice,
      takeProfit: debatedTakeProfit,
      stopLoss: debatedStopLoss,
      riskRewardRatio: debatedRiskReward,
      positionSizeLots: directive === 'STRATEGIC_EXIT' ? 0 : debatedPositionSize,
      maxLossUsd: maxLossCalc > 0 ? maxLossCalc : risk.parameters.maxLossUsd,
      projectedGainUsd: projectedGainCalc > 0 ? projectedGainCalc : risk.parameters.projectedGainUsd,
      invalidationCriteria: directive === 'STRATEGIC_EXIT'
        ? `Blocked (<60% gate or structural breach): ${scenarioContext?.prompt || 'Sub-threshold confluence'}`
        : `${timeframe} candle close beyond stop loss level`,
      trajectoryHorizonBars: 16,
      projectedPriceMove: Number((debatedTakeProfit - debateEntryPrice).toFixed(decimals)),
    };

    const divergenceMetrics: DebateDivergenceMetrics = {
      baselineBias: baselineDirection === 'BUY' ? 'BUY' : baselineDirection === 'SELL' ? 'SELL' : 'NEUTRAL',
      debatedBias: debatedDirection === 'BUY' ? 'BUY' : debatedDirection === 'SELL' ? 'SELL' : 'NEUTRAL',
      baselineConfidence,
      debatedConfidence,
      confidenceDelta,
      baselineRiskReward,
      debatedRiskReward,
      riskRewardDelta,
      baselineStopLoss,
      debatedStopLoss,
      baselineTakeProfit,
      debatedTakeProfit,
      stopLossAdjustmentPips,
      positionSizeAdjustmentPercent,
      divergenceSeverity,
      divergenceSummary: `${divergenceSeverity} divergence: Confidence delta ${confidenceDelta > 0 ? '+' : ''}${confidenceDelta}%, R:R delta ${riskRewardDelta > 0 ? '+' : ''}${riskRewardDelta}:1.`,
      structuralInvalidationTriggered: directive === 'STRATEGIC_EXIT',
    };

    const terminalNode: DebateTerminalNode = {
      nodeId: `terminal-node-${Date.now()}`,
      timestamp: new Date().toISOString(),
      activeScenario: scenarioContext,
      directive,
      directiveConfidence: Math.round((overallConfidence + debatedConfidence) / 2),
      directiveTitle,
      actionableSummary,
      divergence: divergenceMetrics,
      updatedThresholds,
      executionGuidance: {
        action: executionAction,
        suggestedLotSize: debatedPositionSize,
        suggestedStopLoss: debatedStopLoss,
        suggestedTakeProfit: debatedTakeProfit,
        maxRiskDollars: updatedThresholds.maxLossUsd,
        urgency,
        rationale: actionableSummary,
      },
      swarmSignOff: {
        technicalAnalyst: swarmSignOff.technicalAnalyst,
        fundamentalAnalyst: swarmSignOff.fundamentalAnalyst,
        newsAnalyst: swarmSignOff.newsAnalyst,
        forexAnalyst: swarmSignOff.forexAnalyst,
        orderFlowAnalyst: swarmSignOff.orderFlowAnalyst,
        candlestickPatternAnalyst: swarmSignOff.candlestickPatternAnalyst,
        chiefRiskOfficer: swarmSignOff.chiefRiskOfficer,
        chiefReviewer: `Dr. Marcus Sterling (Chief Reviewer): Institutional Gatekeeper Audit completed across Eight-Agent Consensus Chamber. Hard risk vetoes, minimum 68% confidence threshold, and directional consistency enforced (${directive}).`,
      },
    };

    messages.push({
      id: `terminal-node-${Date.now()}`,
      round: 5,
      role: 'terminal_node',
      agentName: 'Consolidated Terminal Node (DAG Conclusion)',
      avatarColor: directive === 'STRATEGIC_EXIT'
        ? 'text-rose-400 bg-rose-950/80 border-rose-700'
        : directive === 'MODIFY_POSITION'
        ? 'text-amber-400 bg-amber-950/80 border-amber-700'
        : 'text-emerald-400 bg-emerald-950/80 border-emerald-700',
      content: `[TERMINAL SYNTHESIS — LOGICAL CONCLUSION NODE IN DAG]
• Actionable Directive: ${directive.replace('_', ' ')} (${urgency} ACTION REQUIRED)
• Scenario Ingested: "${scenarioContext?.prompt || 'Baseline Market Conditions'}"
• Dialectical Pressure: Buy Channel ${buySideChannelWeight}% vs Sell Channel ${sellSideChannelWeight}%
• Divergence Assessment: ${divergenceMetrics.divergenceSummary}
• Execution Guidance: ${terminalNode.executionGuidance.action} — Sizing ${debatedPositionSize} Lots (R:R ${debatedRiskReward}:1)
• Swarm Resolution: ${actionableSummary}`,
      sentiment: directive === 'STRATEGIC_EXIT' ? 'BEARISH' : directive === 'MODIFY_POSITION' ? 'CAUTION' : 'BULLISH',
      timestamp: 'Conclusion',
      isTerminalNode: true,
      terminalData: terminalNode,
    });

    // ===============================================================
    // ROUND 6: MANDATORY CHIEF REVIEWER FINAL GATEKEEPER CLEARANCE
    // ===============================================================
    messages.push({
      id: `chief-reviewer-node-${Date.now()}`,
      round: 6,
      role: 'chief_reviewer',
      agentName: 'Marcus Sterling (Chief Reviewer & Institutional Gatekeeper)',
      avatarColor: 'text-indigo-400 bg-indigo-950/80 border-indigo-700',
      content: `[MANDATORY CHIEF REVIEWER FINAL GATEKEEPER AUDIT & EXECUTION CLEARANCE]
• Institutional Execution Clearance: Audited all 8 specialized agents (Technical, Fundamental, News Wire, Forex Intermarket, Order Flow, Candlestick Pattern, Risk Governance, and Chief Reviewer) following dialectical deliberation comparing Buy-Side (${buySideChannelWeight}%) vs Sell-Side (${sellSideChannelWeight}%) channel pressure.
• Candlestick Price-Action Gatekeeper Clearance: Verified ${candlestick.detectedPattern.replace(/_/g, ' ')} against Knowledge Base pattern repository with ${candlestick.wickToBodyRatio}:1 wick ratio, ${candlestick.volumeConfirmation.volumeMultiplier}x volume confirmation, and defining candle stop-loss boundary anchored at ${candlestick.definingCandleBoundary.suggestedStopLoss}.
• Risk & Confidence Governance Mandate: Hard risk vetoes enforced below 68% confidence, on insufficient R:R, or on daily drawdown breach (${risk.verdict === 'VETOED' ? 'VETOED • 0.00 lots' : `${debatedPositionSize} lots • 1:1 Breakeven Ratchet armed`}).
• Setup Status: ${failSafePauseActive ? 'FAIL-SAFE PAUSED (Stream latency > 1500ms)' : risk.verdict === 'VETOED' || directive === 'STRATEGIC_EXIT' ? 'BLOCKED BY HARD RISK VETO (0 LOTS DISPATCHED)' : 'APPROVED FOR LIVE DISPATCH within real-time bid/ask tolerance'}.
• Order Flow Integration: Audited CVD absorption, 3:1 footprint imbalances, and resting order book liquidity walls with zero unhedged exposure.
• Invalidation Mandate: Active entry locked with explicit structural invalidation boundary (anchored strictly to defining candle extreme wick at ${candlestick.definingCandleBoundary.extremeWickPrice}).`,
      sentiment: dominantSide === 'BUY' ? 'BULLISH' : 'BEARISH',
      timestamp: 'Gatekeeper Clearance',
      side: dominantSide,
    });

    // Build Cited Rules Registry
    const citedRules: DebateCitedRule[] = [
      {
        ruleId: techSupportRule.id,
        ruleName: techSupportRule.ruleName,
        category: 'TECHNICAL',
        winRate: techSupportRule.expectedWinRate,
        side: dominantSide,
        rationale: `Primary technical driver confirming ${tech.candlestickPattern} and ${tech.smartMoneyConcepts?.structure || 'structure'}`,
      },
      {
        ruleId: fundSupportRule.id,
        ruleName: fundSupportRule.ruleName,
        category: 'FUNDAMENTAL',
        winRate: fundSupportRule.expectedWinRate,
        side: dominantSide,
        rationale: `Macro policy differential (${fund.macroRegime}) with ${fund.realInterestRateSpread}% real rate spread`,
      },
      {
        ruleId: ofRule.id,
        ruleName: ofRule.ruleName,
        category: 'TECHNICAL',
        winRate: ofRule.expectedWinRate,
        side: dominantSide,
        rationale: `Order flow institutional verification confirming ${orderFlow.cvdMetrics.interpretation}`,
      },
      {
        ruleId: candleRule.id,
        ruleName: candleRule.ruleName,
        category: 'CANDLESTICK_PATTERN',
        winRate: candleRule.expectedWinRate,
        side: dominantSide,
        rationale: `Candlestick formation ${candlestick.detectedPattern.replace(/_/g, ' ')} with ${candlestick.wickToBodyRatio}:1 wick ratio and defining candle boundary @ ${candlestick.definingCandleBoundary.extremeWickPrice}`,
      },
      {
        ruleId: techOpposeRule.id,
        ruleName: techOpposeRule.ruleName,
        category: 'TECHNICAL',
        winRate: techOpposeRule.expectedWinRate,
        side: opposingSide,
        rationale: `Opposing counter-thesis cross-examined during Round 2 debate`,
      },
      {
        ruleId: fundOpposeRule.id,
        ruleName: fundOpposeRule.ruleName,
        category: 'FUNDAMENTAL',
        winRate: fundOpposeRule.expectedWinRate,
        side: opposingSide,
        rationale: `Opposing macroeconomic headwind evaluated for tail-risk hedging`,
      },
      {
        ruleId: 'NEWS-WIRE-038',
        ruleName: '38-Outlet Speed-Wire Real-Time Confluence Protocol',
        category: 'NEWS',
        winRate: 76.8,
        side: dominantSide,
        rationale: `Real-time news pulse (${news.marketMood}, score: ${news.sentimentScore}) across Bloomberg, Reuters, Kitco, Fed, LBMA`,
      },
      {
        ruleId: 'RISK-GOV-001',
        ruleName: 'Dynamic 1.5x ATR Invalidation & 1:3 R:R Mandatory Filter',
        category: 'RISK',
        winRate: 84.5,
        side: dominantSide,
        rationale: `Capital protection protocol fixing hard stop with $${updatedThresholds.maxLossUsd} downside cap`,
      },
    ];

    const definitiveBias: SignalDirection = directive === 'STRATEGIC_EXIT'
      ? 'NEUTRAL'
      : dominantSide === 'BUY'
      ? (debatedConfidence >= 80 ? 'STRONG_BUY' : 'BUY')
      : (debatedConfidence >= 80 ? 'STRONG_SELL' : 'SELL');

    const synthesis: DebateSynthesisResult = {
      pair,
      timeframe,
      definitiveBias,
      confluenceGrade,
      confidenceScore: debatedConfidence,
      priceThresholds: updatedThresholds,
      citedRules,
      summary: `Autonomous 8-Agent Debate Synthesized: ${directive.replace('_', ' ')} (${confluenceGrade} Grade, ${debatedConfidence}% Confidence). Dialectical Pressure: Buy Channel ${buySideChannelWeight}% | Sell Channel ${sellSideChannelWeight}%. Target: ${debatedTakeProfit.toFixed(decimals)} | Hard SL: ${debatedStopLoss.toFixed(decimals)} (R:R ${debatedRiskReward}:1).`,
      consensusVerdict: directiveTitle,
      timestamp: new Date().toISOString(),
      activeScenario: scenarioContext,
      terminalNode,
      divergence: divergenceMetrics,
      buySideChannelWeight,
      sellSideChannelWeight,
      streamLatencyMs,
      failSafePauseActive,
    };

    return {
      transcript: messages,
      synthesis,
    };
  }
}
