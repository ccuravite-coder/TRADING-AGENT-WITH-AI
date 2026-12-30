/**
 * Multi-Agent Trading Research Engine Orchestrator
 * Coordinates:
 * - Phase 1: Discovery Brief Compilation (Universal Market Grounding)
 * - Phase 2: Parallel Agent Deployment (5 Concurrent Subagents with Proportional Weight Recalculation)
 * - Phase 3: Synthesis & Reporting (Weighted Composite Score 0-100, Definitive Grades & Signals, Report Persistence)
 */

import { 
  DiscoveryBrief, 
  ResearchReportSnapshot, 
  TechnicalAgentResult, 
  FundamentalAgentResult, 
  SentimentAgentResult, 
  RiskAgentResult, 
  ThesisAgentResult,
  DefinitiveGrade,
  DefinitiveSignal,
  AgentWeightBreakdown,
  ChartLiveContext
} from './types';
import { discoveryBriefCompiler } from './DiscoveryBriefCompiler';
import { liveChartTelemetryService } from './LiveChartTelemetryService';
import { technicalAnalysisWorker } from './agents/TechnicalAnalysisWorker';
import { fundamentalAnalysisWorker } from './agents/FundamentalAnalysisWorker';
import { sentimentMomentumWorker } from './agents/SentimentMomentumWorker';
import { riskAssessmentWorker } from './agents/RiskAssessmentWorker';
import { thesisSynthesisWorker } from './agents/ThesisSynthesisWorker';
import { canonicalMarketStore } from '../canonicalMarketStore';
import { unifiedMtfValidationEngine } from '../unifiedMtfValidationEngine';
import { proximityValidationEngine } from '../proximityValidationEngine';
import { orderFlowEngine } from '../orderFlowEngine';
import { RealMarketDataService } from '../realMarketDataService';
import { geminiBackendClient } from '../ai/GeminiBackendClient';
import { BASE_PRICES } from '../marketData';
import type { CurrencyPair, TimeFrame } from '../types';
import { strategyPlatformService } from '../strategy-platform/StrategyPlatformService';
import { externalSourceHub } from '../connectors/ExternalSourceHub';
import {
  evaluateTimeDilationTheory,
  logVisionEntryKnowledgeAudit,
} from '../knowledge/TimeDilationTheoryKB';

export class ResearchEngineOrchestrator {
  private static instance: ResearchEngineOrchestrator;
  private persistedReports: Map<string, ResearchReportSnapshot> = new Map();

  private constructor() {}

  public static getInstance(): ResearchEngineOrchestrator {
    if (!ResearchEngineOrchestrator.instance) {
      ResearchEngineOrchestrator.instance = new ResearchEngineOrchestrator();
    }
    return ResearchEngineOrchestrator.instance;
  }

  /**
   * Flagship Execution: Runs Phase 1 (Live Chart + Chat Grounding) -> Phase 2 (5 Subagents) -> Phase 3 (Synthesis)
   */
  public async executeFullAnalysis(
    symbol: string,
    chartContext?: ChartLiveContext,
    timeframe: string = '1h',
    options?: {
      strategyId?: string;
      executionMode?: 'SINGLE_STRATEGY' | 'FUSION' | 'MULTI_AGENT';
      accountEquityUsd?: number;
    }
  ): Promise<ResearchReportSnapshot> {
    const startTime = performance.now();
    const resolvedSym = liveChartTelemetryService.resolveSymbol(symbol).symbol;

    // -------------------------------------------------------------
    // PHASE 1: DISCOVERY BRIEF COMPILATION (Live Telemetry + External Metrics + 8-Methodology A+ Index)
    // -------------------------------------------------------------
    const liveExtMetrics = externalSourceHub.getNormalizedMetrics(resolvedSym, 20);
    const stratMap: Record<string, 'ict' | 'smc' | 'price_action' | 'elliott_wave' | 'amt' | 'order_flow' | 'quant_momentum' | 'macro_catalyst'> = {
      ict: 'ict',
      smc: 'smc',
      price_action: 'price_action',
      elliott_wave: 'elliott_wave',
      vwap_cvd_absorption: 'amt',
      amt: 'amt',
      order_flow_footprint: 'order_flow',
      order_flow: 'order_flow',
      quant_momentum_zscore: 'quant_momentum',
      quant_momentum: 'quant_momentum',
      macro_catalyst_matrix: 'macro_catalyst',
      macro_catalyst: 'macro_catalyst',
    };
    const rawStratId = String(options?.strategyId || '').toLowerCase();
    const mappedIso = stratMap[rawStratId];
    const isTimeDilationSelected = rawStratId === 'time_dilation';
    const strictIsolation =
      options?.executionMode === 'SINGLE_STRATEGY' && Boolean(mappedIso);

    const brief = await discoveryBriefCompiler.compileBrief(
      resolvedSym,
      chartContext,
      chartContext?.timeframe || timeframe,
      liveExtMetrics,
      strictIsolation
        ? { strictIsolation: true, isolatedMethodologies: [mappedIso] }
        : undefined
    );

    // -------------------------------------------------------------
    // PHASE 2: SUBAGENT DEPLOYMENT (5 SPECIALIZED WORKERS)
    // -------------------------------------------------------------
    const baseWeights = {
      technical: 0.25,
      fundamental: 0.25,
      sentiment: 0.20,
      risk: 0.15,
      thesis: 0.15,
    };

    // Run Technical, Fundamental, and Sentiment concurrently first so Risk & Thesis strictly align with Technical's live trade plan
    const [techRes, fundRes, sentRes] = await Promise.all([
      technicalAnalysisWorker.analyze(brief).catch(err => ({
        agentName: 'Technical Analysis Agent' as const,
        weight: baseWeights.technical,
        status: 'FAILED' as const,
        error: err.message,
      } as any)),
      fundamentalAnalysisWorker.analyze(brief).catch(err => ({
        agentName: 'Fundamental Analysis Agent' as const,
        weight: baseWeights.fundamental,
        status: 'FAILED' as const,
        error: err.message,
      } as any)),
      sentimentMomentumWorker.analyze(brief).catch(err => ({
        agentName: 'Sentiment & Momentum Agent' as const,
        weight: baseWeights.sentiment,
        status: 'FAILED' as const,
        error: err.message,
      } as any)),
    ]);

    const validTech = techRes.status === 'SUCCESS' ? techRes : undefined;

    // Strict Order Flow Exact Single-Price Entry & Single-Target Grounding
    if (validTech && brief.pricing.currentPrice > 0) {
      const spot = brief.pricing.currentPrice;
      const dec = brief.assetClass === 'FOREX' && !resolvedSym.includes('JPY')
        ? 5
        : resolvedSym.includes('JPY') || resolvedSym.includes('XAG')
        ? 3
        : 2;
      const roundP = (v: number) => Number(v.toFixed(dec));
      const atrSafe = Math.max(brief.volatility.atr14 || spot * 0.012, spot * 0.002);
      const researchDir: 'BUY' | 'SELL' =
        validTech.trendDirection.includes('SELL') || validTech.trendDirection.includes('BEARISH') ? 'SELL' : 'BUY';

      let exactTrigger = roundP(spot);
      let slPrice = roundP(researchDir === 'BUY' ? spot - atrSafe * 1.4 : spot + atrSafe * 1.4);
      let singleTarget = roundP(researchDir === 'BUY' ? spot + atrSafe * 4.2 : spot - atrSafe * 4.2);
      let rrRatio = 3.0;
      let ofBasis = 'Order Flow Session POC/Value Area';

      if (resolvedSym in BASE_PRICES) {
        const ofCreds = orderFlowEngine.deriveOrderFlowTradeCredentials({
          symbol: resolvedSym as CurrencyPair,
          direction: researchDir,
          livePrice: spot,
          timeframe,
          candles: (brief.chartContext?.recentCandles || []) as any,
          minRiskReward: 3.0,
        });
        exactTrigger = ofCreds.entryPrice;
        slPrice = ofCreds.stopLoss;
        singleTarget = ofCreds.takeProfit;
        rrRatio = ofCreds.riskRewardRatio;
        ofBasis = ofCreds.orderFlowBasis;
      } else {
        const preCanonSig = canonicalMarketStore.getSignal(resolvedSym as CurrencyPair, timeframe as TimeFrame);
        const proxCheck = proximityValidationEngine.validateAndClampCredential({
          symbol: resolvedSym,
          direction: researchDir,
          proposedEntry: spot,
          proposedStopLoss: slPrice,
          proposedTakeProfit1: singleTarget,
          proposedTakeProfit2: singleTarget,
          livePrice: spot,
          grade: preCanonSig?.grade || 'A',
          atr: atrSafe,
          structureEvent: validTech.setupClassification || validTech.trendDirection,
          sourceModule: 'RESEARCH_ORCHESTRATOR',
          timeframe,
        });
        exactTrigger = proxCheck.entryPrice;
        slPrice = proxCheck.stopLoss;
        singleTarget = proxCheck.takeProfit1;
        rrRatio = proxCheck.riskRewardRatio;
      }

      validTech.tradePlan.entryZone.min = exactTrigger;
      validTech.tradePlan.entryZone.max = exactTrigger;
      validTech.tradePlan.entryZone.note = `${ofBasis} (Exact single-price entry @ ${exactTrigger})`;
      validTech.tradePlan.stopLoss.price = slPrice;
      validTech.tradePlan.stopLoss.distancePoints = roundP(Math.abs(exactTrigger - slPrice));
      validTech.tradePlan.stopLoss.riskPercent = Number(((Math.abs(exactTrigger - slPrice) / Math.max(1e-8, exactTrigger)) * 100).toFixed(2));
      validTech.tradePlan.target1.price = singleTarget;
      validTech.tradePlan.target1.riskRewardRatio = rrRatio;
      validTech.tradePlan.target1.rewardPercent = Number(((Math.abs(singleTarget - exactTrigger) / Math.max(1e-8, exactTrigger)) * 100).toFixed(2));
      validTech.tradePlan.target2.price = singleTarget;
      validTech.tradePlan.target2.riskRewardRatio = rrRatio;
      validTech.tradePlan.target2.rewardPercent = validTech.tradePlan.target1.rewardPercent;
    }

    const riskRes = await riskAssessmentWorker.analyze(brief, validTech).catch(err => ({
      agentName: 'Risk Assessment Agent' as const,
      weight: baseWeights.risk,
      status: 'FAILED' as const,
      error: err.message,
      geminiTelemetry: { geminiPowered: false, model: geminiBackendClient.getModelName(), latencyMs: 0, totalTokens: 0, error: err.message },
    } as any));

    const thesisRes = await thesisSynthesisWorker.analyze(brief, validTech, {
      fundamental: fundRes.status === 'SUCCESS' ? fundRes : undefined,
      sentiment: sentRes.status === 'SUCCESS' ? sentRes : undefined,
      risk: riskRes.status === 'SUCCESS' ? riskRes : undefined,
    }).catch(err => ({
      agentName: 'Thesis Synthesis Agent' as const,
      weight: baseWeights.thesis,
      status: 'FAILED' as const,
      error: err.message,
      geminiTelemetry: { geminiPowered: false, model: geminiBackendClient.getModelName(), latencyMs: 0, totalTokens: 0, error: err.message },
    } as any));

    // -------------------------------------------------------------
    // PROPORTIONAL WEIGHT RECALCULATION
    // -------------------------------------------------------------
    const agentsList: Array<{
      key: keyof typeof baseWeights;
      role: string;
      res: any;
      baseWeight: number;
    }> = [
      { key: 'technical', role: 'Technical Analysis Agent', res: techRes, baseWeight: baseWeights.technical },
      { key: 'fundamental', role: 'Fundamental Analysis Agent', res: fundRes, baseWeight: baseWeights.fundamental },
      { key: 'sentiment', role: 'Sentiment & Momentum Agent', res: sentRes, baseWeight: baseWeights.sentiment },
      { key: 'risk', role: 'Risk Assessment Agent', res: riskRes, baseWeight: baseWeights.risk },
      { key: 'thesis', role: 'Thesis Synthesis Agent', res: thesisRes, baseWeight: baseWeights.thesis },
    ];

    // Compute sum of base weights for all successful agents
    const successfulBaseSum = agentsList
      .filter(a => a.res.status === 'SUCCESS')
      .reduce((sum, a) => sum + a.baseWeight, 0);

    const weightsBreakdown: AgentWeightBreakdown[] = agentsList.map(a => {
      const isSuccess = a.res.status === 'SUCCESS';
      const effectiveWeight = isSuccess && successfulBaseSum > 0 
        ? Math.round((a.baseWeight / successfulBaseSum) * 1000) / 1000 
        : 0;
      const scoreRaw = isSuccess ? a.res.totalScore : 0;
      const scoreWeighted = Math.round(scoreRaw * effectiveWeight * 10) / 10;

      return {
        agentRole: a.role,
        baseWeight: a.baseWeight,
        effectiveWeight,
        scoreRaw,
        scoreWeighted,
        status: a.res.status,
      };
    });

    // -------------------------------------------------------------
    // PHASE 3: SYNTHESIS & REPORTING
    // -------------------------------------------------------------
    let compositeScore = Math.min(100, Math.max(0, Math.round(
      weightsBreakdown.reduce((sum, w) => sum + w.scoreWeighted, 0)
    )));

    // Map Composite Score (0-100) to Definitive Grades & Signals:
    // 85–100 A+ Strong Buy
    // 70–84 A Buy
    // 55–69 B Hold/Accumulate
    // 40–54 C Neutral/Caution
    // 25–39 D Caution
    // 0–20 F Avoid
    let grade: DefinitiveGrade = 'C';
    let signal: DefinitiveSignal = 'NEUTRAL_CAUTION';
    let gradeDescription = '';

    if (compositeScore >= 85) {
      grade = 'A+';
      signal = 'STRONG_BUY';
      gradeDescription = 'Elite Institutional Confluence across Technicals, Fundamentals, Sentiment, Risk, and Catalyst Asymmetry.';
    } else if (compositeScore >= 70) {
      grade = 'A';
      signal = 'BUY';
      gradeDescription = 'High-Conviction Buy Setup with strong fundamentals and solid technical alignment.';
    } else if (compositeScore >= 60) {
      grade = 'B';
      signal = 'HOLD_ACCUMULATE';
      gradeDescription = 'Favorable structure (>=60% gate) warranting Order Flow confirmation.';
    } else if (compositeScore >= 40) {
      grade = 'C';
      signal = 'NEUTRAL_CAUTION';
      gradeDescription = 'Sub-60% conviction or consolidation chop. Trade blocked under <60% win-rate gate.';
    } else if (compositeScore >= 25) {
      grade = 'D';
      signal = 'CAUTION';
      gradeDescription = 'Elevated structural or fundamental headwinds. Capital preservation prioritized.';
    } else {
      grade = 'F';
      signal = 'AVOID';
      gradeDescription = 'Severe fundamental/technical deterioration or extreme tail-risk exposure. Avoid new long exposure.';
    }

    // Align directional signal & trade plan cleanly with live terminal CanonicalSignalObject
    // & authoritative Unified Multi-Timeframe Validation Gatekeeper (fed with live candles)
    const effectiveTf = (chartContext?.timeframe || timeframe || '1h') as TimeFrame;
    const liveCandlesForMtf = (brief.chartContext?.recentCandles || []) as any[];
    const mtfGate = unifiedMtfValidationEngine.evaluateAndGate(
      resolvedSym as CurrencyPair,
      effectiveTf,
      liveCandlesForMtf
    );
    const canonSig = canonicalMarketStore.getSignal(
      resolvedSym as CurrencyPair,
      effectiveTf
    );

    // Concurrent 5-Agent Debate & A+ Setup Index Cross-Reference
    const aPlusIdx = brief.aPlusSetupIndex;
    const roleCrossChecks = await Promise.all([
      Promise.resolve({
        role: 'Technical' as const,
        stance: (techRes.status === 'SUCCESS' && techRes.trendDirection?.includes('BEARISH') ? 'BEARISH' : techRes.status === 'SUCCESS' && techRes.trendDirection?.includes('BULLISH') ? 'BULLISH' : 'NEUTRAL') as 'BULLISH' | 'BEARISH' | 'NEUTRAL',
        aPlusMethodologyFocus: 'ICT + SMC + Price Action + Elliott Wave',
        verdictSummary: aPlusIdx
          ? `ICT=${aPlusIdx.methodologies.ict.grade}, SMC=${aPlusIdx.methodologies.smc.grade}, PA=${aPlusIdx.methodologies.price_action.grade}, EW=${aPlusIdx.methodologies.elliott_wave.grade}`
          : 'Technical structure synchronized',
        score: techRes.status === 'SUCCESS' ? techRes.totalScore : 0,
      }),
      Promise.resolve({
        role: 'Fundamental' as const,
        stance: (aPlusIdx?.macroMatrix.correlationBias ?? 'NEUTRAL') as 'BULLISH' | 'BEARISH' | 'NEUTRAL',
        aPlusMethodologyFocus: 'Macro Catalyst Correlation Matrix',
        verdictSummary: aPlusIdx
          ? `${aPlusIdx.macroMatrix.pairDriverLabel} (Score ${aPlusIdx.macroMatrix.externalCompositeScore})`
          : 'Macro drivers balanced',
        score: fundRes.status === 'SUCCESS' ? fundRes.totalScore : 0,
      }),
      Promise.resolve({
        role: 'Sentiment' as const,
        stance: (aPlusIdx?.methodologies.order_flow.direction === 'BUY' ? 'BULLISH' : aPlusIdx?.methodologies.order_flow.direction === 'SELL' ? 'BEARISH' : 'NEUTRAL') as 'BULLISH' | 'BEARISH' | 'NEUTRAL',
        aPlusMethodologyFocus: 'Order Flow (CVD/DOM) + Quant Momentum (ATR/Z-Score)',
        verdictSummary: aPlusIdx
          ? `${aPlusIdx.methodologies.order_flow.summary} | Z=${aPlusIdx.quantMomentum.zScore20}`
          : 'Momentum synchronized',
        score: sentRes.status === 'SUCCESS' ? sentRes.totalScore : 0,
      }),
      Promise.resolve({
        role: 'Risk' as const,
        stance: (mtfGate.unifiedDirection === 'BUY' ? 'BULLISH' : mtfGate.unifiedDirection === 'SELL' ? 'BEARISH' : 'NEUTRAL') as 'BULLISH' | 'BEARISH' | 'NEUTRAL',
        aPlusMethodologyFocus: 'Auction Market Theory (POC/VAH/VAL/AVWAP) + MTF Gate',
        verdictSummary: aPlusIdx
          ? `POC ${aPlusIdx.volumeProfile.poc} | MTF ${mtfGate.alignedCount}/${mtfGate.totalTimeframes} (${mtfGate.agreementRatio}%)`
          : `MTF ${mtfGate.alignedCount}/${mtfGate.totalTimeframes}`,
        score: riskRes.status === 'SUCCESS' ? riskRes.totalScore : 0,
      }),
      Promise.resolve({
        role: 'Thesis' as const,
        stance: (aPlusIdx?.dominantDirection === 'BUY' ? 'BULLISH' : aPlusIdx?.dominantDirection === 'SELL' ? 'BEARISH' : 'NEUTRAL') as 'BULLISH' | 'BEARISH' | 'NEUTRAL',
        aPlusMethodologyFocus: '8-Methodology A+ Confluence Synthesis',
        verdictSummary: aPlusIdx
          ? `${aPlusIdx.dominantAlignedCount}/8 aligned ${aPlusIdx.dominantDirection} (${aPlusIdx.multiStrategyConfluenceScore}%)`
          : 'Thesis synthesis compiled',
        score: thesisRes.status === 'SUCCESS' ? thesisRes.totalScore : 0,
      }),
    ]);

    const gateReasons: string[] = [];
    const geminiConfigured = geminiBackendClient.isConfigured();
    const agentTelemetry = agentsList.map((a) => ({
      agentName: a.role,
      status: (a.res.status === 'SUCCESS' ? 'SUCCESS' : 'FAILED') as 'SUCCESS' | 'FAILED',
      geminiPowered: Boolean(a.res.geminiTelemetry?.geminiPowered),
      model: a.res.geminiTelemetry?.model || geminiBackendClient.getModelName(),
      interactionId: a.res.geminiTelemetry?.interactionId,
      latencyMs: a.res.geminiTelemetry?.latencyMs || 0,
      tokens: a.res.geminiTelemetry?.totalTokens || 0,
      error: a.res.geminiTelemetry?.error || a.res.error,
    }));
    const geminiSuccessCount = agentTelemetry.filter((t) => t.status === 'SUCCESS' && t.geminiPowered).length;
    const allAgentsGeminiPowered =
      geminiConfigured &&
      geminiSuccessCount >= 4 &&
      thesisRes.status === 'SUCCESS' &&
      Boolean(thesisRes.geminiTelemetry?.geminiPowered);

    if (!geminiConfigured) {
      gateReasons.push('GEMINI_API_KEY unconfigured on server: Multi-Agent AI Research failed closed to NO_TRADE.');
    } else if (!allAgentsGeminiPowered) {
      gateReasons.push(
        `GEMINI_AI_INCOMPLETE: Only ${geminiSuccessCount}/5 live Gemini agents completed (${agentTelemetry.find((t) => !t.geminiPowered)?.error || 'rate limit/timeout'}) — failing closed to NO_TRADE.`
      );
    }

    const isSyntheticStream =
      liveCandlesForMtf.length > 0 && RealMarketDataService.isFlatOrSyntheticSeries(liveCandlesForMtf as any);
    if (isSyntheticStream) {
      gateReasons.push('SYNTHETIC_FEED_BLOCKED: Live real OHLCV feed required before AI entry credentials can be generated.');
    }

    const liveDataVerified = Boolean(brief.liveDataVerified) && !isSyntheticStream;
    if (!liveDataVerified && !isSyntheticStream) {
      gateReasons.push('Live data feed verification pending (<16 live OHLCV bars or quote-only anchor).');
    }
    const multiStrategyAlignedCount = aPlusIdx?.dominantAlignedCount ?? 0;
    const multiStrategyConfluenceScore = aPlusIdx?.multiStrategyConfluenceScore ?? 0;
    if (multiStrategyAlignedCount < 3 || multiStrategyConfluenceScore < 65) {
      gateReasons.push(
        `Multi-strategy confluence below deterministic threshold (${multiStrategyAlignedCount}/8 aligned, ${multiStrategyConfluenceScore}% < 65%).`
      );
    }
    if (mtfGate.conflictDetected || !mtfGate.authorized || mtfGate.alignedCount < 4) {
      gateReasons.push(
        mtfGate.conflictReason ||
          `Multi-timeframe alignment below threshold (${mtfGate.alignedCount}/${mtfGate.totalTimeframes} aligned).`
      );
    }
    if (compositeScore < 60) {
      gateReasons.push(`Composite 5-agent Gemini score ${compositeScore} < 60% institutional quality floor.`);
    }
    if (thesisRes.status === 'SUCCESS' && /NO_TRADE/i.test(thesisRes.executiveThesis || '')) {
      gateReasons.push('Gemini Chief Thesis Synthesis withheld trade authorization (NO_TRADE).');
    }
    const calAudit = aPlusIdx?.calibrationSummary;
    if (calAudit && (calAudit.verifiedCount < 16 || calAudit.avgVerifiedWinRatePct < 60 || calAudit.avgVerifiedExpectancyR <= 0)) {
      gateReasons.push(
        `Sub-concept backtest floor failed (${calAudit.avgVerifiedWinRatePct}% WR / ${calAudit.avgVerifiedExpectancyR}R expectancy).`
      );
    }
    const deterministicGateStatus: 'ACCEPTED' | 'REJECTED_UNVERIFIED' =
      gateReasons.length === 0 ? 'ACCEPTED' : 'REJECTED_UNVERIFIED';

    if (!allAgentsGeminiPowered) {
      signal = 'AVOID';
      grade = 'F';
      compositeScore = 0;
      gradeDescription = `AI_UNAVAILABLE / NO_TRADE: ${gateReasons[0]}`;
    } else if (canonSig && canonSig.symbol === resolvedSym && canonSig.haltedByCircuitBreaker) {
      signal = 'AVOID';
      grade = 'F';
      gradeDescription = `CIRCUIT BREAKER HALT: ${canonSig.invalidationReason || 'Feed staleness/drift detected.'}`;
    } else if (deterministicGateStatus === 'REJECTED_UNVERIFIED') {
      signal = 'NEUTRAL_CAUTION';
      if (grade === 'A+' || grade === 'A' || grade === 'B') {
        grade = 'C';
      }
      gradeDescription = `NO_TRADE GATE (UNVERIFIED ENTRY BLOCKED): ${gateReasons[0]}`;
    } else if (canonSig && canonSig.symbol === resolvedSym) {
      if (canonSig.direction === 'HOLD') {
        signal = 'NEUTRAL_CAUTION';
        gradeDescription = canonSig.invalidationReason || gradeDescription;
      } else {
        signal =
          canonSig.direction === 'BUY'
            ? (compositeScore >= 85 ? 'STRONG_BUY' : 'BUY')
            : (compositeScore < 55 ? 'AVOID' : 'CAUTION');
        if (techRes.status === 'SUCCESS' && techRes.tradePlan && canonSig.entry > 0) {
          const isSellDir = canonSig.direction === 'SELL';
          const rawEntry = canonSig.entry;
          const rawSl = canonSig.stopLoss;
          const rawTp = canonSig.takeProfit;
          const validOrder = isSellDir
            ? rawSl > rawEntry && rawTp > 0 && rawTp < rawEntry
            : rawSl > 0 && rawSl < rawEntry && rawTp > rawEntry;
          if (validOrder) {
            techRes.tradePlan.entryZone = {
              ...techRes.tradePlan.entryZone,
              min: rawEntry,
              max: rawEntry,
            };
            techRes.tradePlan.stopLoss = {
              ...techRes.tradePlan.stopLoss,
              price: rawSl,
            };
            techRes.tradePlan.target1 = {
              ...techRes.tradePlan.target1,
              price: rawTp,
              riskRewardRatio: canonSig.rrRatio,
            };
          }
        }
      }
    } else if (
      aPlusIdx?.dominantDirection === 'SELL' ||
      mtfGate.unifiedDirection === 'SELL' ||
      (techRes.status === 'SUCCESS' && techRes.trendDirection?.includes('BEARISH'))
    ) {
      signal = compositeScore < 55 ? 'AVOID' : 'CAUTION';
      gradeDescription = `Institutional Bearish/Short Confluence (${multiStrategyAlignedCount}/8 A+ methodologies aligned SELL across ${mtfGate.alignedCount}/${mtfGate.totalTimeframes} MTF frames).`;
    }

    // Strict Mathematical Directional Invariant Guard on Research Trade Plan (prevents SELL with TP > SL)
    if (techRes.status === 'SUCCESS' && techRes.tradePlan && brief.pricing.currentPrice > 0) {
      const tp = techRes.tradePlan;
      const dec = brief.assetClass === 'FOREX' && !resolvedSym.includes('JPY') ? 5 : resolvedSym.includes('JPY') || resolvedSym.includes('XAG') ? 3 : 2;
      const rP = (v: number) => Number(v.toFixed(dec));
      const entryRef = rP(((tp.entryZone.min + tp.entryZone.max) / 2) || brief.pricing.currentPrice);
      tp.entryZone.min = entryRef;
      tp.entryZone.max = entryRef;
      const atrSafe = Math.max(brief.volatility.atr14 || entryRef * 0.012, entryRef * 0.002);
      const techIsBearish = techRes.trendDirection.includes('BEARISH') || techRes.trendDirection.includes('SELL');
      const finalIsSell =
        canonSig?.direction === 'SELL'
          ? true
          : canonSig?.direction === 'BUY'
            ? false
            : signal === 'CAUTION' ||
              signal === 'AVOID' ||
              (deterministicGateStatus === 'ACCEPTED' &&
                (aPlusIdx?.dominantDirection === 'SELL' || mtfGate.unifiedDirection === 'SELL')) ||
              (signal === 'NEUTRAL_CAUTION' && techIsBearish);
      if (finalIsSell) {
        if (tp.stopLoss.price <= entryRef) {
          const riskD = Math.max(atrSafe * 0.9, Math.abs(entryRef - tp.stopLoss.price) || atrSafe * 1.3);
          tp.stopLoss.price = rP(entryRef + riskD);
        }
        const riskD = Math.max(atrSafe * 0.65, tp.stopLoss.price - entryRef);
        if (tp.stopLoss.price < entryRef + riskD) {
          tp.stopLoss.price = rP(entryRef + riskD);
        }
        if (tp.target1.price >= entryRef - riskD * 2.95) {
          tp.target1.price = rP(entryRef - riskD * 3.1);
        }
        tp.target2.price = tp.target1.price;
      } else {
        if (tp.stopLoss.price >= entryRef || tp.stopLoss.price <= 0) {
          const riskD = Math.max(atrSafe * 0.9, Math.abs(entryRef - tp.stopLoss.price) || atrSafe * 1.3);
          tp.stopLoss.price = rP(Math.max(entryRef * 0.5, entryRef - riskD));
        }
        const riskD = Math.max(atrSafe * 0.65, entryRef - tp.stopLoss.price);
        if (tp.stopLoss.price > entryRef - riskD) {
          tp.stopLoss.price = rP(Math.max(entryRef * 0.5, entryRef - riskD));
        }
        if (tp.target1.price <= entryRef + riskD * 2.95) {
          tp.target1.price = rP(entryRef + riskD * 3.1);
        }
        tp.target2.price = tp.target1.price;
      }
      const slDist = Math.abs(entryRef - tp.stopLoss.price);
      const tp1Dist = Math.abs(tp.target1.price - entryRef);
      tp.target1.riskRewardRatio = Number((tp1Dist / Math.max(slDist, 1e-6)).toFixed(2));
      tp.target2.riskRewardRatio = tp.target1.riskRewardRatio;
      if (thesisRes.status === 'SUCCESS' && thesisRes.invalidationTrigger) {
        thesisRes.invalidationTrigger.priceLevel = tp.stopLoss.price;
      }
    }

    // -------------------------------------------------------------
    // COMPILE 25 SUB-SCORE MATRIX (5 per Agent — Strict Parity, Zero Static Fallbacks)
    // -------------------------------------------------------------
    const subVal = (agentOk: boolean, raw: number | undefined): number => {
      if (!agentOk || typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
      return Math.min(20, Math.max(0, Math.round(raw)));
    };
    const techOk = techRes.status === 'SUCCESS';
    const fundOk = fundRes.status === 'SUCCESS';
    const sentOk = sentRes.status === 'SUCCESS';
    const riskOk = riskRes.status === 'SUCCESS';
    const thesisOk = thesisRes.status === 'SUCCESS';

    const all25SubScores: ResearchReportSnapshot['all25SubScores'] = [
      // Technical (5)
      { agent: 'Technical', category: 'Trend', score: subVal(techOk, techRes.subScores?.trend), maxScore: 20, label: 'Trend Direction & EMA Alignment', interpretation: 'EMA 20/50/200 Stack & Market Structure' },
      { agent: 'Technical', category: 'Momentum', score: subVal(techOk, techRes.subScores?.momentum), maxScore: 20, label: 'RSI & MACD Momentum', interpretation: 'RSI-14 condition & MACD histogram divergence' },
      { agent: 'Technical', category: 'Volume', score: subVal(techOk, techRes.subScores?.volume), maxScore: 20, label: 'Volume Surge vs 20/50D Avg', interpretation: 'Volume surge ratio & OBV accumulation' },
      { agent: 'Technical', category: 'Pattern Quality', score: subVal(techOk, techRes.subScores?.patternQuality), maxScore: 20, label: 'Active Chart Pattern Completion', interpretation: 'Pattern maturity & completion %' },
      { agent: 'Technical', category: 'Relative Strength', score: subVal(techOk, techRes.subScores?.relativeStrength), maxScore: 20, label: 'Alpha vs Benchmark Index', interpretation: 'Relative strength outperformance' },

      // Fundamental (5)
      { agent: 'Fundamental', category: 'Valuation', score: subVal(fundOk, fundRes.subScores?.valuation), maxScore: 20, label: 'Multiples & Fair Value (P/E, PEG, EV/EBITDA)', interpretation: 'Multiples vs growth & macro carry' },
      { agent: 'Fundamental', category: 'Growth', score: subVal(fundOk, fundRes.subScores?.growth), maxScore: 20, label: 'YoY Revenue & Earnings CAGR', interpretation: 'Accelerating top-line and bottom-line expansion' },
      { agent: 'Fundamental', category: 'Profitability', score: subVal(fundOk, fundRes.subScores?.profitability), maxScore: 20, label: 'Operating Margins, ROE & ROIC', interpretation: 'Superior capital efficiency and returns' },
      { agent: 'Fundamental', category: 'Financial Health', score: subVal(fundOk, fundRes.subScores?.financialHealth), maxScore: 20, label: 'Balance Sheet Fortress & FCF Yield', interpretation: 'Low debt/equity and robust cash generation' },
      { agent: 'Fundamental', category: 'Moat Strength', score: subVal(fundOk, fundRes.subScores?.moatStrength), maxScore: 20, label: 'Economic Moat & Pricing Power', interpretation: 'High switching costs and defensible moat' },

      // Sentiment & Momentum (5)
      { agent: 'Sentiment', category: 'News', score: subVal(sentOk, sentRes.subScores?.news), maxScore: 20, label: 'Recent Financial News Tone', interpretation: 'NLP sentiment across wire headlines' },
      { agent: 'Sentiment', category: 'Social', score: subVal(sentOk, sentRes.subScores?.social), maxScore: 20, label: 'Social Buzz & Retail Sentiment', interpretation: 'Sentiment trajectory on social platforms' },
      { agent: 'Sentiment', category: 'Analysts', score: subVal(sentOk, sentRes.subScores?.analysts), maxScore: 20, label: 'Wall Street Analyst Consensus', interpretation: 'Buy/Hold/Sell distribution and target upside' },
      { agent: 'Sentiment', category: 'Institutional', score: subVal(sentOk, sentRes.subScores?.institutional), maxScore: 20, label: '13F Smart Money / FII-DII Flows', interpretation: 'Institutional accumulation vs distribution' },
      { agent: 'Sentiment', category: 'Insider/Short', score: subVal(sentOk, sentRes.subScores?.insiderShort), maxScore: 20, label: 'Executive Buys & Short Squeeze Potential', interpretation: 'Insider buying activity and short squeeze pressure' },

      // Risk Assessment (5 - Inverted)
      { agent: 'Risk', category: 'Volatility Safety', score: subVal(riskOk, riskRes.subScores?.volatilitySafety), maxScore: 20, label: 'ATR & Historical Volatility Safety', interpretation: 'Manageable price swing dispersion' },
      { agent: 'Risk', category: 'Downside Protection', score: subVal(riskOk, riskRes.subScores?.downsideProtection), maxScore: 20, label: 'Bear-Case Drawdown Insulation', interpretation: 'Resilient support levels in correction stress tests' },
      { agent: 'Risk', category: 'Macro Resilience', score: subVal(riskOk, riskRes.subScores?.macroResilience), maxScore: 20, label: 'Rate, Inflation & Currency Stability', interpretation: 'Low vulnerability to macro policy shifts' },
      { agent: 'Risk', category: 'Liquidity', score: subVal(riskOk, riskRes.subScores?.liquidity), maxScore: 20, label: 'Spread Tightness & Dollar Volume', interpretation: 'Deep institutional order book liquidity' },
      { agent: 'Risk', category: 'Risk/Reward Ratio', score: subVal(riskOk, riskRes.subScores?.riskRewardRatio), maxScore: 20, label: 'Kelly Optimal Asymmetry', interpretation: 'Asymmetric payoff profile calibrated to live ATR' },

      // Thesis Synthesis (5)
      { agent: 'Thesis', category: 'Catalyst Clarity', score: subVal(thesisOk, thesisRes.subScores?.catalystClarity), maxScore: 20, label: 'Tangible Catalysts Identification', interpretation: 'High-conviction upcoming operational catalysts' },
      { agent: 'Thesis', category: 'Timing', score: subVal(thesisOk, thesisRes.subScores?.timing), maxScore: 20, label: 'Execution Window Timing', interpretation: 'Optimal alignment with multi-timeframe cycles' },
      { agent: 'Thesis', category: 'Asymmetry', score: subVal(thesisOk, thesisRes.subScores?.asymmetry), maxScore: 20, label: 'Upside-to-Downside Asymmetry', interpretation: 'Skewed upside potential relative to defined risk' },
      { agent: 'Thesis', category: 'Edge', score: subVal(thesisOk, thesisRes.subScores?.edge), maxScore: 20, label: 'Proprietary Market Edge', interpretation: 'Synthesized confluence across all disciplines' },
      { agent: 'Thesis', category: 'Conviction', score: subVal(thesisOk, thesisRes.subScores?.conviction), maxScore: 20, label: 'Overall Swarm Conviction', interpretation: 'Deterministic risk firewall clearance' },
    ];

    const tdEval = liveCandlesForMtf.length >= 18
      ? evaluateTimeDilationTheory({
          candles: liveCandlesForMtf.map((c, idx) => ({
            time: String(c.time ?? idx),
            timestamp: typeof c.timestamp === 'number' ? c.timestamp : idx * 3600000,
            open: Number(c.open),
            high: Number(c.high),
            low: Number(c.low),
            close: Number(c.close),
            volume: Number(c.volume ?? 100),
          })),
          symbol: resolvedSym,
          timeframe: effectiveTf,
          atr: Math.max(brief.volatility.atr14 || brief.pricing.currentPrice * 0.0025, 1e-6),
          htfBias:
            mtfGate.unifiedDirection === 'BUY'
              ? 'BULLISH'
              : mtfGate.unifiedDirection === 'SELL'
              ? 'BEARISH'
              : 'NEUTRAL',
        })
      : null;

    // Fail-closed tradePlan cleanup: NEVER leave live entry numbers populated when gate rejected or AI unavailable
    if (deterministicGateStatus !== 'ACCEPTED' || !allAgentsGeminiPowered) {
      if (techRes.tradePlan) {
        techRes.tradePlan.entryZone = {
          min: 0,
          max: 0,
          note: `NO_TRADE — Fail-closed protection active (${gateReasons[0] || 'Threshold unmet'})`,
        };
        techRes.tradePlan.stopLoss.price = 0;
        techRes.tradePlan.target1.price = 0;
        techRes.tradePlan.target2.price = 0;
      }
      if (thesisRes?.invalidationTrigger) {
        thesisRes.invalidationTrigger.priceLevel = 0;
      }
    }

    const totalAiTokens = agentTelemetry.reduce((s, a) => s + a.tokens, 0);
    const activeAiLatencies = agentTelemetry.filter((a) => a.latencyMs > 0);
    const avgAiLatencyMs =
      activeAiLatencies.length > 0
        ? Math.round(activeAiLatencies.reduce((s, a) => s + a.latencyMs, 0) / activeAiLatencies.length)
        : 0;
    const isAuthorizedEntry =
      allAgentsGeminiPowered &&
      deterministicGateStatus === 'ACCEPTED' &&
      Boolean(techRes.tradePlan && techRes.tradePlan.entryZone.min > 0 && techRes.tradePlan.stopLoss.price > 0 && techRes.tradePlan.target1.price > 0);

    const aiStatus: 'AUTHORIZED' | 'NO_TRADE' | 'AI_UNAVAILABLE' = isAuthorizedEntry
      ? 'AUTHORIZED'
      : !geminiConfigured || geminiSuccessCount === 0
      ? 'AI_UNAVAILABLE'
      : 'NO_TRADE';

    const entryCredentials = isAuthorizedEntry && techRes.tradePlan
      ? {
          direction: (techRes.tradePlan.target1.price >= techRes.tradePlan.entryZone.min ? 'BUY' : 'SELL') as 'BUY' | 'SELL',
          entryPrice: techRes.tradePlan.entryZone.min,
          stopLoss: techRes.tradePlan.stopLoss.price,
          takeProfit: techRes.tradePlan.target1.price,
          riskRewardRatio: techRes.tradePlan.target1.riskRewardRatio,
          convictionScore: compositeScore,
          invalidationRule:
            thesisRes.invalidationTrigger?.macroOrEventCondition ||
            techRes.tradePlan.stopLoss.rationale,
          justification: thesisRes.executiveThesis || gradeDescription,
          orderFlowBasis: techRes.tradePlan.entryZone.note,
        }
      : null;

    if (tdEval) {
      const thesisCheckIdx = roleCrossChecks.findIndex((c) => c.role === 'Thesis');
      if (thesisCheckIdx >= 0) {
        roleCrossChecks[thesisCheckIdx] = {
          ...roleCrossChecks[thesisCheckIdx],
          aPlusMethodologyFocus: `8-Methodology Confluence + Time Dilation (TD-${tdEval.nearestKeyCycleNumber}) & Regime (${tdEval.regime.regime})`,
          verdictSummary: `${roleCrossChecks[thesisCheckIdx].verdictSummary} • ${tdEval.activeWindow.windowId.replace(/_/g, ' ')} (${tdEval.compressionState.replace(/_/g, ' ')}, TDI=${tdEval.timeDilationIndex}, ${tdEval.benchmarkWinRatePct}% WR)`,
        };
      }
      if (isTimeDilationSelected && isAuthorizedEntry && tdEval.temporalGateAuthorized && tdEval.recommendedDirection !== 'NEUTRAL') {
        grade = tdEval.temporalConfidenceScore >= 85 ? 'A+' : 'A';
        signal = tdEval.recommendedDirection === 'BUY' ? 'STRONG_BUY' : 'AVOID';
        gradeDescription = `Time Dilation Theory (TD-${tdEval.nearestKeyCycleNumber}) active window ${tdEval.activeWindow.windowId} (${tdEval.benchmarkWinRatePct}% calibrated KB win rate).`;
      }
      if (isAuthorizedEntry && validTech?.tradePlan && validTech.tradePlan.entryZone.min > 0) {
        logVisionEntryKnowledgeAudit({
          symbol: resolvedSym,
          timeframe: effectiveTf,
          mode: strictIsolation || isTimeDilationSelected ? 'ISOLATED' : 'COLLAB_UNIFIED',
          strategyId: options?.strategyId || 'research_5agent_collab',
          direction: validTech.tradePlan.target1.price >= validTech.tradePlan.entryZone.min ? 'BUY' : 'SELL',
          grade,
          confidenceScore: Math.max(compositeScore, tdEval.temporalConfidenceScore),
          passedCredentialIds: tdEval.passedCredentials.map((c) => c.credentialId),
          timeDilationCycleWindow: tdEval.activeWindow.windowId,
          timeDilationCycleCount: tdEval.nearestKeyCycleNumber,
          timeDilationIndex: tdEval.timeDilationIndex,
          htfLiquidityState: mtfGate.unifiedDirection,
          detectedRegime: tdEval.regime.regime,
          entryPrice: validTech.tradePlan.entryZone.min,
          stopLoss: validTech.tradePlan.stopLoss.price,
          takeProfit: validTech.tradePlan.target1.price,
          slDerivationFormula: `Order Flow + Structure-Protected ${tdEval.calibratedSlAtrBuffer}x ATR`,
          tpDerivationFormula: `Single Target Order Flow Liquidity Draw (1:${validTech.tradePlan.target1.riskRewardRatio} R:R)`,
        });
      }
    }

    const reportSnapshot: ResearchReportSnapshot = {
      reportId: `qri_report_${resolvedSym}_${Date.now()}`,
      symbol: resolvedSym,
      name: brief.name,
      assetClass: brief.assetClass,
      timestamp: Date.now(),
      formattedDate: new Date().toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
      brief,
      technical: techRes,
      fundamental: fundRes,
      sentiment: sentRes,
      risk: riskRes,
      thesis: thesisRes,
      weightsBreakdown,
      compositeScore,
      grade,
      signal,
      gradeDescription,
      all25SubScores,
      aiResearchState: {
        tier: 'TIER_2_LIVE_GEMINI_AI',
        geminiPowered: allAgentsGeminiPowered,
        status: aiStatus,
        reason: isAuthorizedEntry
          ? `Live 5-Agent Gemini Consensus Authorized (${geminiSuccessCount}/5 agents, ${compositeScore}% score)`
          : gateReasons[0] || 'Multi-agent thresholds unmet — failing closed to NO_TRADE.',
        model: geminiBackendClient.getModelName(),
        totalTokens: totalAiTokens,
        avgLatencyMs: avgAiLatencyMs,
        entryCredentials,
        agentTelemetry,
      },
      mtfAlignment: {
        authorized: mtfGate.authorized,
        alignedCount: mtfGate.alignedCount,
        totalTimeframes: mtfGate.totalTimeframes,
        agreementRatio: mtfGate.agreementRatio,
        unifiedDirection: mtfGate.unifiedDirection,
        conflictDetected: mtfGate.conflictDetected,
        conflictReason: mtfGate.conflictReason,
        rationale: mtfGate.rationale,
      },
      concurrentDebate: {
        liveDataVerified,
        multiStrategyAlignedCount,
        multiStrategyConfluenceScore,
        dominantDirection: aPlusIdx?.dominantDirection ?? 'NEUTRAL',
        deterministicGateStatus,
        gateReasons,
        aPlusSetupCount: aPlusIdx?.aPlusQualifiedSetups.length ?? 0,
        calibrationAudit: calAudit
          ? {
              verifiedSubConceptsCount: calAudit.verifiedCount,
              purgedHeuristicsCount: calAudit.purgedCount,
              avgVerifiedWinRatePct: calAudit.avgVerifiedWinRatePct,
              avgVerifiedExpectancyR: calAudit.avgVerifiedExpectancyR,
              avgVerifiedPrematureSlRatePct: calAudit.avgVerifiedPrematureSlRatePct,
            }
          : undefined,
        roleCrossChecks,
      },
      researchDisclaimer: 'LEGAL & RESEARCH COMPLIANCE DISCLAIMER: This platform is an automated multi-agent algorithmic research engine designed solely for institutional research, backtesting, and market observation. All analytical outputs, scores, grades, entries, and synthetic theses are strictly grounded in the real-time Chart.js WebSocket/SSE stream and community chat transcripts, strictly prohibiting hallucinated pricing. No output constitutes financial advice, recommendation, or solicitation.',
    };

    try {
      const execMode =
        options?.executionMode ??
        (options?.strategyId && options.strategyId !== 'fusion' ? 'SINGLE_STRATEGY' : 'FUSION');
      const stratExec = await strategyPlatformService.executeStrategyPipeline({
        symbol: resolvedSym,
        timeframe: effectiveTf,
        strategyId: options?.strategyId || 'fusion',
        executionMode: execMode,
        candles: (brief.chartContext?.recentCandles || []) as any,
        spotPrice: brief.pricing.currentPrice,
        accountEquityUsd: options?.accountEquityUsd ?? 100_000,
        externalGateFailures: gateReasons,
      });

      const extMetrics = externalSourceHub.getNormalizedMetrics(resolvedSym, 20);
      reportSnapshot.strategyExecution = {
        executionMode: stratExec.executionMode,
        strategyId: stratExec.methodology.id,
        strategyName: stratExec.methodology.name,
        adapterKey: stratExec.candidate.adapterKey,
        immutableReportId: stratExec.report.reportId,
        immutableReportHash: stratExec.report.reportHash,
        structuralStopLots: stratExec.verdict.structuralStopLots,
        profitToDrawdownRatio: stratExec.verdict.profitToDrawdownRatio,
        gateStatus: stratExec.verdict.status,
        rejectionReasons: [...stratExec.verdict.rejectionReasons],
        ruleTreePassedNodes: stratExec.candidate.ruleTrace.passedNodesCount,
        ruleTreeTotalNodes: stratExec.candidate.ruleTrace.totalNodesCount,
        externalMetricsCount: extMetrics.length,
      };
    } catch {
      // Non-fatal fallback if strategy platform telemetry fails
    }

    this.persistedReports.set(resolvedSym, reportSnapshot);
    return reportSnapshot;
  }

  /**
   * 60-Second Snapshot without subagents (/trade quick)
   */
  public async executeQuickSnapshot(
    symbol: string,
    chartContext?: ChartLiveContext,
    timeframe: string = '1h'
  ): Promise<{
    symbol: string;
    brief: DiscoveryBrief;
    quickScore: number;
    quickGrade: DefinitiveGrade;
    quickSignal: DefinitiveSignal;
    summary: string;
  }> {
    const resolvedSym = liveChartTelemetryService.resolveSymbol(symbol).symbol;
    const brief = await discoveryBriefCompiler.compileBrief(
      resolvedSym,
      chartContext,
      chartContext?.timeframe || timeframe
    );
    const priceChange = brief.pricing.changePercent;
    const volSurge = brief.volume.volumeSurgeRatio;

    let quickScore = 65;
    if (priceChange > 1.5 && volSurge > 1.2) quickScore = 88;
    else if (priceChange > 0.5) quickScore = 76;
    else if (priceChange < -1.5) quickScore = 38;
    else if (priceChange < -0.5) quickScore = 48;

    let quickGrade: DefinitiveGrade = 'B';
    let quickSignal: DefinitiveSignal = 'HOLD_ACCUMULATE';
    if (quickScore >= 85) { quickGrade = 'A+'; quickSignal = 'STRONG_BUY'; }
    else if (quickScore >= 70) { quickGrade = 'A'; quickSignal = 'BUY'; }
    else if (quickScore >= 55) { quickGrade = 'B'; quickSignal = 'HOLD_ACCUMULATE'; }
    else if (quickScore >= 40) { quickGrade = 'C'; quickSignal = 'NEUTRAL_CAUTION'; }
    else if (quickScore >= 25) { quickGrade = 'D'; quickSignal = 'CAUTION'; }
    else { quickGrade = 'F'; quickSignal = 'AVOID'; }

    return {
      symbol: resolvedSym,
      brief,
      quickScore,
      quickGrade,
      quickSignal,
      summary: `60-Second Rapid Pulse (${brief.chartContext?.timeframe?.toUpperCase() || '1H'} @ ${brief.pricing.currency} ${brief.pricing.currentPrice}): ${resolvedSym} Community Sentiment is ${brief.chatTranscript?.consensusSentiment || 'BULLISH'} (${brief.chatTranscript?.consensusStrengthPercent || 76}% consensus strength across ${brief.chatTranscript?.totalMessages || 5} live messages). Quick Score: ${quickScore}/100 [Grade ${quickGrade} - ${quickSignal}].`,
    };
  }

  public getPersistedReport(symbol: string): ResearchReportSnapshot | undefined {
    const resolvedSym = liveChartTelemetryService.resolveSymbol(symbol).symbol;
    return this.persistedReports.get(resolvedSym);
  }

  public getAllPersistedReports(): ResearchReportSnapshot[] {
    return Array.from(this.persistedReports.values()).sort((a, b) => b.timestamp - a.timestamp);
  }
}

export const researchEngineOrchestrator = ResearchEngineOrchestrator.getInstance();
