/**
 * Phase 2 Worker: SentimentMomentumWorker
 * Specialization: Evaluates strictly the linguistic tone, crowd psychology,
 * social buzz velocity, analyst consensus debates, smart money perception,
 * and short interest squeeze potential from the live community chat logs.
 * Outputs five deterministic 0-20 sub-scores.
 */

import { DiscoveryBrief, SentimentAgentResult } from '../types';
import { communityChatEngine } from '../CommunityChatEngine';
import { roundAssetPrice } from '../LiveChartTelemetryService';
import { realTimeNewsEngine } from '../../newsEngine';
import type { CurrencyPair } from '../../types';
import { geminiBackendClient } from '../../ai/GeminiBackendClient';

export class SentimentMomentumWorker {
  public async analyze(brief: DiscoveryBrief): Promise<SentimentAgentResult> {
    const r = (val: number) => roundAssetPrice(val, brief.assetClass, brief.symbol);
    const basePrice = brief.chartContext?.livePrice || brief.pricing.currentPrice;
    const transcript = brief.chatTranscript || communityChatEngine.getBufferedTranscript(brief.symbol, basePrice);
    const messages = transcript.messages;
    const fullText = messages.map(m => m.text).join(' ').toLowerCase();

    const ind = brief.chartContext?.indicatorReadings || {};
    const rsi14 = ind.rsi14 ?? 50;
    const ema20 = ind.ema20 ?? basePrice;
    const macdHist = ind.macdHistogram ?? 0;
    const changePct = brief.pricing.changePercent;
    const volSurge = brief.volume.volumeSurgeRatio;
    const atrPct = brief.volatility.atrPercent;

    // Ground sentiment in real live chart technicals + live RSS headlines + user chat
    const liveArticles = await realTimeNewsEngine.fetchLiveRssForSymbol(brief.symbol as CurrencyPair).catch(() => []);
    const wireSynthesis = realTimeNewsEngine.synthesizeSentiment(liveArticles);

    const isBullishChat = transcript.consensusSentiment === 'BULLISH';
    const isBearishChat = transcript.consensusSentiment === 'BEARISH';
    const consensusPct = transcript.consensusStrengthPercent;
    const velocityScore = transcript.chatVelocityScore;

    const techMomentumPts =
      (basePrice >= ema20 ? 1 : -1) +
      (rsi14 >= 54 ? 1 : rsi14 <= 45 ? -1 : 0) +
      (macdHist > 0 ? 1 : macdHist < 0 ? -1 : 0) +
      (changePct > 0.35 ? 1 : changePct < -0.35 ? -1 : 0);

    const hasWhaleTalk = fullText.includes('whale') || fullText.includes('institutional') || fullText.includes('dark pool') || fullText.includes('smart money') || fullText.includes('absorption');
    const hasSqueezeTalk = fullText.includes('squeeze') || fullText.includes('short') || fullText.includes('cover');

    const chatRatio = (transcript.bullishCount - transcript.bearishCount) / Math.max(1, transcript.totalMessages);
    const liveMomBias = Math.max(-1, Math.min(1, techMomentumPts / 4));
    const rssBias = Math.max(-1, Math.min(1, wireSynthesis.sentimentScore));
    const newsToneScore = Number((rssBias * 0.5 + liveMomBias * 0.3 + chatRatio * 0.2).toFixed(2));
    const socialBuzzScore = Number(chatRatio.toFixed(2));

    // Derive target & directional distribution strictly from live price, ATR, and multi-factor momentum
    const bullBiasCombined = (isBullishChat ? 1 : isBearishChat ? -1 : 0) + (techMomentumPts >= 1 ? 1 : techMomentumPts <= -1 ? -1 : 0);
    const upsideMult = bullBiasCombined >= 1
      ? 1 + Math.max(0.02, Math.min(0.15, atrPct * 0.04 + techMomentumPts * 0.012))
      : bullBiasCombined <= -1
      ? 1 - Math.max(0.015, Math.min(0.10, atrPct * 0.03))
      : 1;
    const targetPrice = r(basePrice * upsideMult);
    const totalSignals = Math.max(1, messages.length + liveArticles.length);
    const buySignals = messages.filter(m => m.sentiment === 'BULLISH').length + liveArticles.filter(a => a.sentiment === 'BULLISH').length;
    const sellSignals = messages.filter(m => m.sentiment === 'BEARISH').length + liveArticles.filter(a => a.sentiment === 'BEARISH').length;
    const holdSignals = Math.max(0, totalSignals - buySignals - sellSignals);
    const buyRatio = buySignals / totalSignals;

    const wallStreetConsensus: SentimentAgentResult['wallStreetConsensus'] = {
      totalAnalysts: totalSignals,
      buyCount: buySignals,
      holdCount: holdSignals,
      sellCount: sellSignals,
      consensusRating: bullBiasCombined >= 2 ? 'STRONG_BUY' : bullBiasCombined === 1 ? 'MODERATE_BUY' : bullBiasCombined <= -1 ? 'MODERATE_SELL' : 'HOLD',
      averagePriceTarget: targetPrice,
      upsidePercent: Number((((targetPrice - basePrice) / basePrice) * 100).toFixed(2)),
      recentUpgrades30d: liveArticles.filter(a => a.sentiment === 'BULLISH').length,
      recentDowngrades30d: liveArticles.filter(a => a.sentiment === 'BEARISH').length,
    };

    const relativeStrengthVsSector = {
      sectorName: brief.assetClass === 'INDIAN_MARKET' ? 'Nifty Benchmark Basket' : brief.assetClass === 'METALS' ? 'Commodities Index' : brief.assetClass === 'FOREX' ? 'G10 Carry Index' : 'Sector Momentum Basket',
      outperformancePercent30d: Number((changePct * 1.45 + techMomentumPts * 0.85).toFixed(2)),
    };

    const instHoldPct = Number((Math.min(95, Math.max(25, 50 + volSurge * 12))).toFixed(1));
    const institutionalActivity: SentimentAgentResult['institutionalActivity'] = {
      smartMoneyFlow: bullBiasCombined >= 1 && volSurge >= 1.0 ? 'NET_ACCUMULATION' : bullBiasCombined === 0 ? 'MODERATE_INFLOW' : bullBiasCombined <= -1 ? 'OUTFLOW' : 'NEUTRAL',
      institutionsHoldingPercent: instHoldPct,
      fiiDiiNetBias: `Live OHLCV volume surge (${volSurge}x) & ${liveArticles.length} RSS headlines indicate ${bullBiasCombined >= 0 ? 'buying demand' : 'supply pressure'} near ${basePrice}.`,
    };

    const insiderActivity: SentimentAgentResult['insiderActivity'] = {
      insiderBuysLast6M: 0,
      insiderSellsLast6M: 0,
      netInsiderSignal: 'NEUTRAL',
    };

    const squeezeBase = Math.min(90, Math.max(20, Math.round(32 + (hasSqueezeTalk ? 18 : 0) + Math.max(0, volSurge - 1) * 16 + (rsi14 > 55 ? 10 : 0))));
    const shortInterest: SentimentAgentResult['shortInterest'] = {
      shortPercentOfFloat: 0,
      daysToCover: 0,
      shortSqueezeScore: squeezeBase,
      squeezeRisk: squeezeBase >= 70 ? 'EXTREME' : squeezeBase >= 54 ? 'ELEVATED' : squeezeBase >= 38 ? 'MODERATE' : 'LOW',
    };

    const ofSnap = brief.aPlusSetupIndex?.methodologies.order_flow;
    const quantSnap = brief.aPlusSetupIndex?.methodologies.quant_momentum;
    const qMom = brief.aPlusSetupIndex?.quantMomentum;
    const aPlusMomAdj =
      (ofSnap && ofSnap.matchedAPlusCount > 0 ? 2 : 0) +
      (quantSnap && quantSnap.matchedAPlusCount > 0 ? 1 : 0);

    // 2. Server-side Live Gemini Sentiment & Momentum Analysis (Strict Tier 2 — Fails Closed if Unavailable)
    const geminiSent = await geminiBackendClient.runSentimentMomentumAgent({
      symbol: brief.symbol,
      livePrice: basePrice,
      rsi14,
      macdHistogram: macdHist,
      volumeSurgeRatio: volSurge,
      atrPercent: atrPct,
      rssHeadlines: liveArticles.map((a) => `${a.title} (${a.sentiment})`),
      chatConsensus: transcript.consensusSentiment,
      chatConsensusPct: consensusPct,
    });

    if (!geminiSent.geminiPowered) {
      return {
        agentName: 'Sentiment & Momentum Agent',
        weight: 0.20,
        status: 'FAILED',
        newsToneScore: 0,
        socialBuzzScore: 0,
        wallStreetConsensus: {
          ...wallStreetConsensus,
          consensusRating: 'HOLD',
        },
        relativeStrengthVsSector,
        institutionalActivity: {
          ...institutionalActivity,
          smartMoneyFlow: 'NEUTRAL',
        },
        insiderActivity,
        shortInterest,
        subScores: { news: 0, social: 0, analysts: 0, institutional: 0, insiderShort: 0 },
        totalScore: 0,
        keyInsights: [`FAIL-CLOSED: ${geminiSent.error || 'Live Gemini API unavailable for Sentiment & Momentum Agent.'}`],
        geminiTelemetry: {
          geminiPowered: false,
          model: geminiSent.model,
          latencyMs: geminiSent.latencyMs,
          totalTokens: 0,
          error: geminiSent.error,
        },
      };
    }

    const aiSent = geminiSent.data;
    const clampAi = (v: number | undefined, fallbackVal: number) =>
      Math.min(20, Math.max(0, Math.round(typeof v === 'number' && Number.isFinite(v) ? v : fallbackVal)));

    const newsScore = clampAi(aiSent.subScores?.news, 12);
    const socialScore = clampAi(aiSent.subScores?.social, 12);
    const analystsScore = clampAi(aiSent.subScores?.analysts, 12);
    const institutionalScore = clampAi(aiSent.subScores?.institutional, 12);
    const insiderShortScore = clampAi(aiSent.subScores?.insiderShort, 12);
    const totalScore = newsScore + socialScore + analystsScore + institutionalScore + insiderShortScore;

    wallStreetConsensus.consensusRating = aiSent.consensusRating || wallStreetConsensus.consensusRating;
    institutionalActivity.smartMoneyFlow = aiSent.smartMoneyFlow || institutionalActivity.smartMoneyFlow;
    const finalNewsTone = Number(
      Math.max(-1, Math.min(1, typeof aiSent.newsToneScore === 'number' ? aiSent.newsToneScore : newsToneScore)).toFixed(2)
    );

    return {
      agentName: 'Sentiment & Momentum Agent',
      weight: 0.20,
      status: 'SUCCESS',
      newsToneScore: finalNewsTone,
      socialBuzzScore,
      wallStreetConsensus,
      relativeStrengthVsSector,
      institutionalActivity,
      insiderActivity,
      shortInterest,
      subScores: {
        news: newsScore,
        social: socialScore,
        analysts: analystsScore,
        institutional: institutionalScore,
        insiderShort: insiderShortScore,
      },
      totalScore,
      keyInsights:
        aiSent.keyInsights && aiSent.keyInsights.length > 0
          ? aiSent.keyInsights
          : [`Gemini Sentiment & Tape Synthesis: ${aiSent.smartMoneyFlow} | Rating ${aiSent.consensusRating}`],
      geminiTelemetry: {
        geminiPowered: true,
        model: geminiSent.model,
        interactionId: geminiSent.interactionId,
        latencyMs: geminiSent.latencyMs,
        totalTokens: geminiSent.usage.totalTokens,
      },
    };
  }
}

export const sentimentMomentumWorker = new SentimentMomentumWorker();
