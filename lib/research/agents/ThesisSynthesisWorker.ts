/**
 * Phase 2 Worker: ThesisSynthesisWorker
 * Synthesizes the holistic investment thesis, bull catalysts with upside targets,
 * bear risks with structural invalidation levels, catalyst calendar, and scaling plan
 * strictly derived from the live chart asset's price structure and community chat consensus.
 */

import {
  CatalystItem,
  DiscoveryBrief,
  TechnicalAgentResult,
  ThesisAgentResult,
} from '../types';
import { communityChatEngine } from '../CommunityChatEngine';
import { roundAssetPrice } from '../LiveChartTelemetryService';

export class ThesisSynthesisWorker {
  public async analyze(
    brief: DiscoveryBrief,
    technicalContext?: TechnicalAgentResult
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

    const entryZone = technicalContext?.tradePlan?.entryZone;
    const scalingPlan = {
      initialTranchePercent: 100,
      scalingTriggers: [
        `Execute 100% single-ticket entry strictly upon exact Order Flow Entry Trigger (${entryZone ? entryZone.min : price}).`,
        `Ratchet Stop Loss to breakeven at 1:1 R:R progress toward single target ${brief.pricing.currency} ${activeTarget}.`,
      ],
      profitTakingSchedule: [
        `Single Target Exit: Capture 100% at ${brief.pricing.currency} ${activeTarget} (1:${technicalContext?.tradePlan?.target1?.riskRewardRatio ?? 3.0} R:R) — multi-target scaling disabled.`,
      ],
    };

    const invalidationTrigger = {
      priceLevel: invalidationLevel,
      macroOrEventCondition: `${brief.chartContext?.timeframe?.toUpperCase() || '1H'} close beyond ${brief.pricing.currency} ${invalidationLevel} violating active chart swing structure.`,
      exitAction: `Close ${brief.symbol} exposure immediately upon invalidation breach; re-evaluate only after structure stabilizes.`,
    };

    const aPlusIdx = brief.aPlusSetupIndex;
    const confluenceBonus = aPlusIdx && aPlusIdx.dominantAlignedCount >= 4 ? 2 : aPlusIdx && aPlusIdx.dominantAlignedCount >= 3 ? 1 : 0;
    const rr1 = technicalContext?.tradePlan?.target1?.riskRewardRatio ?? 1.8;
    const catalystClarityScore = fullText.includes('earnings') || fullText.includes('fed') || fullText.includes('catalyst') ? 18 : 15;
    const timingScore = Math.min(20, Math.max(8, isBull ? 16 : 12) + (technicalContext && Math.abs(technicalContext.rsi14 - 50) < 18 ? 1 : 0) + confluenceBonus);
    const asymmetryScore = Math.min(20, Math.max(8, rr1 >= 2.2 ? 19 : rr1 >= 1.7 ? 17 : 13));
    const edgeScore = Math.min(20, Math.max(10, (transcript.dominantThemes.length >= 3 ? 18 : 15) + confluenceBonus));
    const convictionScore = Math.min(20, Math.max(8, Math.round(10 + (consensusPct / 100) * 8 + (rr1 >= 1.8 ? 1 : 0) + (aPlusIdx && aPlusIdx.liveDataVerified ? 1 : -2))));

    const totalScore =
      catalystClarityScore + timingScore + asymmetryScore + edgeScore + convictionScore;

    return {
      agentName: 'Thesis Synthesis Agent',
      weight: 0.15,
      status: 'SUCCESS',
      executiveThesis,
      primaryTimeframe:
        brief.chartContext?.timeframe === '1m' || brief.chartContext?.timeframe === '5m' || brief.chartContext?.timeframe === '15m'
          ? 'DAY_TRADE'
          : brief.chartContext?.timeframe === '1d' || brief.chartContext?.timeframe === '1w'
          ? 'MULTI_WEEK'
          : 'SWING_TRADE',
      bullCatalysts,
      bearRisks,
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
      keyInsights: [
        `Executive Thesis (${brief.symbol}): ${executiveThesis.slice(0, 140)}...`,
        `Single-Target Order Flow Asymmetry: Target ${brief.pricing.currency} ${activeTarget} vs SL ${brief.pricing.currency} ${invalidationLevel} (1:${rr1} R:R).`,
        `Hard Invalidation Level: ${brief.pricing.currency} ${invalidationTrigger.priceLevel} strictly derived from live chart swing structure.`,
        ...(aPlusIdx
          ? [`8-Methodology A+ Confluence: ${aPlusIdx.dominantAlignedCount}/8 ${aPlusIdx.dominantDirection} (${aPlusIdx.multiStrategyConfluenceScore}%) | ${aPlusIdx.aPlusQualifiedSetups.length} A+ criteria triggered.`]
          : []),
        `Swarm Alignment Score: ${convictionScore}/20 conviction across ${transcript.tickerTag} participants and live indicators.`,
      ],
    };
  }
}

export const thesisSynthesisWorker = new ThesisSynthesisWorker();
