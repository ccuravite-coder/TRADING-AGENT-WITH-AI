/**
 * Phase 2 Worker: ThesisSynthesisWorker
 * Synthesizes the holistic investment thesis, bull catalysts with upside targets,
 * bear risks with structural invalidation levels, catalyst calendar, and scaling plan
 * strictly derived from the live chart asset's price structure and community chat consensus.
 */

import {
  CatalystItem,
  DiscoveryBrief,
  FundamentalAgentResult,
  RiskAgentResult,
  SentimentAgentResult,
  TechnicalAgentResult,
  ThesisAgentResult,
} from '../types';
import { communityChatEngine } from '../CommunityChatEngine';
import { roundAssetPrice } from '../LiveChartTelemetryService';
import { geminiBackendClient } from '../../ai/GeminiBackendClient';

export class ThesisSynthesisWorker {
  public async analyze(
    brief: DiscoveryBrief,
    technicalContext?: TechnicalAgentResult,
    upstream?: {
      fundamental?: FundamentalAgentResult;
      sentiment?: SentimentAgentResult;
      risk?: RiskAgentResult;
    }
  ): Promise<ThesisAgentResult> {
    const r = (val: number) => roundAssetPrice(val, brief.assetClass, brief.symbol);
    const price = brief.chartContext?.livePrice || brief.pricing.currentPrice;
    const transcript =
      brief.chatTranscript ||
      communityChatEngine.getBufferedTranscript(brief.symbol, price);
    const messages = transcript.messages;
    const fullText = messages.map((m) => m.text).join(' ').toLowerCase();

    const atr = Math.max(brief.volatility.atr14 || price * 0.015, price * 0.002);
    const isBull = technicalContext
      ? technicalContext.trendDirection === 'STRONG_BULLISH' || technicalContext.trendDirection === 'BULLISH'
      : transcript.consensusSentiment === 'BULLISH';
    const consensusPct = transcript.consensusStrengthPercent;

    // Anchor Thesis Targets & Invalidation strictly to TechnicalAnalysisWorker's live trade plan
    // and enforce strict directional geometry: Upside Targets > Spot, Downside Floors < Spot.
    const rawT1 = technicalContext?.tradePlan?.target1?.price ?? r(isBull ? price + atr * 2.2 : price - atr * 2.2);
    const rawSL = technicalContext?.tradePlan?.stopLoss?.price ?? r(isBull ? price - atr * 1.4 : price + atr * 1.4);

    const upsideTarget1 = r(Math.max(rawT1, rawSL, price + atr * 1.8));
    const downsideFloor1 = r(Math.max(price * 0.25, Math.min(rawT1, rawSL, price - atr * 1.5)));
    const downsideFloor2 = r(Math.max(price * 0.20, Math.min(downsideFloor1 - atr * 0.9, price - atr * 2.6)));
    const activeTarget = technicalContext?.tradePlan?.target1?.price ?? (isBull ? upsideTarget1 : downsideFloor1);
    const invalidationLevel = rawSL;

    const upsidePotential = Number((Math.abs((upsideTarget1 - price) / Math.max(1e-8, price)) * 100).toFixed(2));
    const downsideRisk = Number((Math.abs((price - downsideFloor1) / Math.max(1e-8, price)) * 100).toFixed(2));
    const deepDownsideRisk = Number((Math.abs((price - downsideFloor2) / Math.max(1e-8, price)) * 100).toFixed(2));

    const dominantThemesStr = transcript.dominantThemes.join(', ');
    const topBullMsg = messages.find((m) => m.sentiment === 'BULLISH')?.text || `Live momentum monitoring for ${brief.symbol}`;
    const topBearMsg = messages.find((m) => m.sentiment === 'BEARISH')?.text || `Strict stop enforcement at ${invalidationLevel}`;

    const executiveThesis = `${brief.symbol} (${brief.name}) @ ${brief.pricing.currency} ${price} on ${brief.chartContext?.timeframe?.toUpperCase() || '1H'} chart exhibits ${technicalContext?.trendDirection || transcript.consensusSentiment} structure paired with ${transcript.consensusSentiment} community conviction (${consensusPct}% agreement across ${transcript.totalMessages} messages in ${transcript.tickerTag}). Key drivers: ${dominantThemesStr}. Single-target Order Flow objective sits at ${brief.pricing.currency} ${activeTarget} with hard invalidation at ${brief.pricing.currency} ${invalidationLevel}.`;

    const catalystCalendar: CatalystItem[] = [
      {
        id: 'cat_01',
        dateOrWindow: 'Imminent (Next 1-2 Weeks)',
        title:
          brief.assetClass === 'EQUITY' || brief.assetClass === 'INDIAN_MARKET'
            ? `${brief.symbol} Quarterly Earnings & Institutional Guidance Window`
            : `${brief.symbol} High-Impact Macro / Central Bank Volatility Release`,
        type: brief.assetClass === 'EQUITY' || brief.assetClass === 'INDIAN_MARKET' ? 'EARNINGS' : 'CENTRAL_BANK',
        expectedImpact: 'HIGH',
        directionalBias: isBull ? 'BULLISH' : 'VOLATILITY',
      },
      {
        id: 'cat_02',
        dateOrWindow: 'Monthly Cycle Window',
        title: `Macro Liquidity & ${brief.benchmarkIndex} Benchmark Rotation`,
        type: 'MACRO_DATA',
        expectedImpact: 'HIGH',
        directionalBias: 'VOLATILITY',
      },
      {
        id: 'cat_03',
        dateOrWindow: 'Rolling 30-Day Window',
        title: `${brief.symbol} Institutional Order Flow & Rebalancing`,
        type: 'PRODUCT_RELEASE',
        expectedImpact: 'MEDIUM',
        directionalBias: isBull ? 'BULLISH' : 'BEARISH',
      },
    ];

    const bullCatalysts = [
      {
        title: `${brief.symbol} Upside Resistance Objective (${brief.pricing.currency} ${upsideTarget1})`,
        catalystExplanation: `Upside expansion above spot ${brief.pricing.currency} ${price} toward resistance liquidity cluster (${technicalContext?.emaAlignment || 'MOMENTUM'}). Quote: "${topBullMsg.slice(0, 95)}..."`,
        upsideTargetPrice: upsideTarget1,
        upsidePotentialPercent: upsidePotential,
      },
    ];

    const bearRisks = [
      {
        title: `Downside Structural Support Floor (${brief.pricing.currency} ${downsideFloor1})`,
        riskExplanation: `Downside liquidity sweep below spot ${brief.pricing.currency} ${price} tests demand floor (${brief.pricing.currency} ${downsideFloor1}). Quote: "${topBearMsg.slice(0, 95)}..."`,
        downsideTargetPrice: downsideFloor1,
        downsideRiskPercent: downsideRisk,
      },
      {
        title: `Deep Bear-Case Stress Floor (${brief.pricing.currency} ${downsideFloor2})`,
        riskExplanation: `Macro shock against ${brief.benchmarkIndex} or correlation breakdown projects downside test toward ${brief.pricing.currency} ${downsideFloor2}.`,
        downsideTargetPrice: downsideFloor2,
        downsideRiskPercent: deepDownsideRisk,
      },
    ];

    // Server-side Live Gemini Cross-Verification & Thesis Synthesis (Strict Tier 2 — Fails Closed)
    const entryZone = technicalContext?.tradePlan?.entryZone;
    const entryPx = entryZone?.min || price;
    const rr1 = technicalContext?.tradePlan?.target1?.riskRewardRatio ?? 3.0;

    const techSummary = technicalContext
      ? `${technicalContext.status}: ${technicalContext.trendDirection} (${technicalContext.emaAlignment}), Score=${technicalContext.totalScore}/100. ${technicalContext.keyInsights?.[0] || ''}`
      : 'UNAVAILABLE';
    const fundSummary = upstream?.fundamental
      ? `${upstream.fundamental.status}: Score=${upstream.fundamental.totalScore}/100. ${upstream.fundamental.keyInsights?.[0] || ''}`
      : 'UNAVAILABLE';
    const sentSummary = upstream?.sentiment
      ? `${upstream.sentiment.status}: ${upstream.sentiment.wallStreetConsensus?.consensusRating}, Flow=${upstream.sentiment.institutionalActivity?.smartMoneyFlow}, Score=${upstream.sentiment.totalScore}/100.`
      : 'UNAVAILABLE';
    const riskSummary = upstream?.risk
      ? `${upstream.risk.status}: Risk=${upstream.risk.liquidityAssessment?.executionRisk}, NAV=${upstream.risk.positionSizingKelly?.recommendedPositionPercentNAV}%, Score=${upstream.risk.totalScore}/100.`
      : 'UNAVAILABLE';

    const geminiThesis = await geminiBackendClient.runThesisSynthesisAndCrossVerifyAgent({
      symbol: brief.symbol,
      timeframe: brief.chartContext?.timeframe || '1h',
      livePrice: price,
      entryPrice: entryPx,
      stopLoss: invalidationLevel,
      singleTarget: activeTarget,
      riskRewardRatio: rr1,
      technicalSummary: techSummary,
      fundamentalSummary: fundSummary,
      sentimentSummary: sentSummary,
      riskSummary,
      kbConstraints: `Strict >=60% conviction floor, >=3.0:1 single-target Order Flow R:R, structure-anchored SL (${invalidationLevel}), capital preservation.`,
    });

    if (!geminiThesis.geminiPowered) {
      return {
        agentName: 'Thesis Synthesis Agent',
        weight: 0.15,
        status: 'FAILED',
        executiveThesis: `FAIL-CLOSED NO_TRADE: ${geminiThesis.error || 'Live Gemini API unavailable for Thesis Cross-Verification.'}`,
        primaryTimeframe:
          brief.chartContext?.timeframe === '1m' || brief.chartContext?.timeframe === '5m' || brief.chartContext?.timeframe === '15m'
            ? 'DAY_TRADE'
            : brief.chartContext?.timeframe === '1d' || brief.chartContext?.timeframe === '1w'
            ? 'MULTI_WEEK'
            : 'SWING_TRADE',
        bullCatalysts,
        bearRisks,
        catalystCalendar,
        scalingPlan: {
          initialTranchePercent: 0,
          scalingTriggers: ['NO_TRADE: Live Gemini AI Thesis Synthesis required before authorizing setup.'],
          profitTakingSchedule: ['Fail-closed capital preservation active.'],
        },
        invalidationTrigger: {
          priceLevel: invalidationLevel,
          macroOrEventCondition: 'Fail-closed awaiting live Gemini AI reasoning.',
          exitAction: 'Do not execute until live Gemini consensus clears.',
        },
        subScores: { catalystClarity: 0, timing: 0, asymmetry: 0, edge: 0, conviction: 0 },
        totalScore: 0,
        keyInsights: [`FAIL-CLOSED: ${geminiThesis.error || 'Live Gemini API unavailable for Thesis Synthesis Agent.'}`],
        geminiTelemetry: {
          geminiPowered: false,
          model: geminiThesis.model,
          latencyMs: geminiThesis.latencyMs,
          totalTokens: 0,
          error: geminiThesis.error,
        },
      };
    }

    const aiTh = geminiThesis.data;
    const clampAi = (v: number | undefined, fallbackVal: number) =>
      Math.min(20, Math.max(0, Math.round(typeof v === 'number' && Number.isFinite(v) ? v : fallbackVal)));

    const catalystClarityScore = clampAi(aiTh.subScores?.catalystClarity, 12);
    const timingScore = clampAi(aiTh.subScores?.timing, 12);
    const asymmetryScore = clampAi(aiTh.subScores?.asymmetry, 12);
    const edgeScore = clampAi(aiTh.subScores?.edge, 12);
    const convictionScore = clampAi(aiTh.subScores?.conviction, 12);
    const totalScore = catalystClarityScore + timingScore + asymmetryScore + edgeScore + convictionScore;

    const finalBullCatalysts = [
      {
        title: aiTh.bullCatalystTitle || bullCatalysts[0].title,
        catalystExplanation: aiTh.bullCatalystExplanation || bullCatalysts[0].catalystExplanation,
        upsideTargetPrice: upsideTarget1,
        upsidePotentialPercent: upsidePotential,
      },
    ];
    const finalBearRisks = [
      {
        title: aiTh.bearRiskTitle || bearRisks[0].title,
        riskExplanation: aiTh.bearRiskExplanation || bearRisks[0].riskExplanation,
        downsideTargetPrice: downsideFloor1,
        downsideRiskPercent: downsideRisk,
      },
      bearRisks[1],
    ];

    const scalingPlan = {
      initialTranchePercent: aiTh.consensusDirection === 'NO_TRADE' ? 0 : 100,
      scalingTriggers: [
        aiTh.consensusDirection === 'NO_TRADE'
          ? `NO_TRADE: Cross-verification blocked entry (${aiTh.invalidationRule}).`
          : `Execute 100% single-ticket entry strictly upon exact Order Flow Entry Trigger (${entryPx}).`,
        `Ratchet Stop Loss to breakeven at 1:1 R:R progress toward single target ${brief.pricing.currency} ${activeTarget}.`,
      ],
      profitTakingSchedule: [
        `Single Target Exit: Capture 100% at ${brief.pricing.currency} ${activeTarget} (1:${rr1} R:R) — multi-target scaling disabled.`,
      ],
    };

    const invalidationTrigger = {
      priceLevel: invalidationLevel,
      macroOrEventCondition:
        aiTh.invalidationRule ||
        `${brief.chartContext?.timeframe?.toUpperCase() || '1H'} close beyond ${brief.pricing.currency} ${invalidationLevel} violating active chart swing structure.`,
      exitAction: `Close ${brief.symbol} exposure immediately upon invalidation breach; re-evaluate only after structure stabilizes.`,
    };

    return {
      agentName: 'Thesis Synthesis Agent',
      weight: 0.15,
      status: 'SUCCESS',
      executiveThesis: aiTh.executiveThesis || executiveThesis,
      primaryTimeframe:
        brief.chartContext?.timeframe === '1m' || brief.chartContext?.timeframe === '5m' || brief.chartContext?.timeframe === '15m'
          ? 'DAY_TRADE'
          : brief.chartContext?.timeframe === '1d' || brief.chartContext?.timeframe === '1w'
          ? 'MULTI_WEEK'
          : 'SWING_TRADE',
      bullCatalysts: finalBullCatalysts,
      bearRisks: finalBearRisks,
      catalystCalendar,
      scalingPlan,
      invalidationTrigger,
      subScores: {
        catalystClarity: catalystClarityScore,
        timing: timingScore,
        asymmetry: asymmetryScore,
        edge: edgeScore,
        conviction: convictionScore,
      },
      totalScore,
      keyInsights:
        aiTh.keyInsights && aiTh.keyInsights.length > 0
          ? [
              ...aiTh.keyInsights,
              `Gemini Cross-Verify Verdict: ${aiTh.consensusDirection} (Conviction ${aiTh.convictionScore}%) — ${aiTh.aiJustification}`,
            ]
          : [
              `Gemini Cross-Verify Verdict: ${aiTh.consensusDirection} (${aiTh.convictionScore}%) — ${aiTh.aiJustification}`,
              aiTh.executiveThesis,
            ],
      geminiTelemetry: {
        geminiPowered: true,
        model: geminiThesis.model,
        interactionId: geminiThesis.interactionId,
        latencyMs: geminiThesis.latencyMs,
        totalTokens: geminiThesis.usage.totalTokens,
      },
    };
  }
}

export const thesisSynthesisWorker = new ThesisSynthesisWorker();
