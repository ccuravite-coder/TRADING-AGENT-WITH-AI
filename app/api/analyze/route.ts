import { NextRequest, NextResponse } from 'next/server';
import { SwarmCoordinator } from '@/lib/agents/SwarmCoordinator';
import { CurrencyPair, TimeFrame, Candle } from '@/lib/types';
import { BASE_PRICES } from '@/lib/marketData';
import { RealMarketDataService } from '@/lib/realMarketDataService';
import { LiveMarketFeedManager } from '@/lib/liveMarketFeed';
import { geminiBackendClient } from '@/lib/ai/GeminiBackendClient';
import { geminiStructureReasoningEngine } from '@/lib/ai/GeminiStructureReasoningEngine';
import { knowledgeQueryGateway } from '@/lib/knowledge/KnowledgeQueryGateway';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_TIMEFRAMES: TimeFrame[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

export async function POST(req: NextRequest) {
  try {
    let body: any = {};
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ success: false, error: 'Invalid JSON body' }, { status: 400 });
    }

    const { pair: rawPair, timeframe: rawTimeframe, riskConfig: rawRiskConfig, candles: rawCandles } = body;

    const pair: CurrencyPair = (typeof rawPair === 'string' && rawPair in BASE_PRICES) 
      ? (rawPair as CurrencyPair) 
      : 'EUR/USD';

    const timeframe: TimeFrame = (typeof rawTimeframe === 'string' && VALID_TIMEFRAMES.includes(rawTimeframe as TimeFrame))
      ? (rawTimeframe as TimeFrame)
      : '1h';

    // Sanitize risk config to prevent NaN or unexpected exploitation
    const riskConfig: any = {};
    if (rawRiskConfig && typeof rawRiskConfig === 'object') {
      if (typeof rawRiskConfig.accountBalance === 'number' && Number.isFinite(rawRiskConfig.accountBalance)) {
        riskConfig.accountBalance = Math.max(100, Math.min(rawRiskConfig.accountBalance, 10000000));
      }
      if (typeof rawRiskConfig.maxRiskPerTradePercent === 'number' && Number.isFinite(rawRiskConfig.maxRiskPerTradePercent)) {
        riskConfig.maxRiskPerTradePercent = Math.max(0.1, Math.min(rawRiskConfig.maxRiskPerTradePercent, 10));
      }
      if (typeof rawRiskConfig.maxDailyDrawdownPercent === 'number' && Number.isFinite(rawRiskConfig.maxDailyDrawdownPercent)) {
        riskConfig.maxDailyDrawdownPercent = Math.max(0.5, Math.min(rawRiskConfig.maxDailyDrawdownPercent, 20));
      }
      if (typeof rawRiskConfig.minRiskRewardRatio === 'number' && Number.isFinite(rawRiskConfig.minRiskRewardRatio)) {
        riskConfig.minRiskRewardRatio = Math.max(3.0, Math.min(rawRiskConfig.minRiskRewardRatio, 10));
      }
      if (typeof rawRiskConfig.maxLeverage === 'number' && Number.isFinite(rawRiskConfig.maxLeverage)) {
        riskConfig.maxLeverage = Math.max(1, Math.min(rawRiskConfig.maxLeverage, 500));
      }
    }

    // Sanitize candles: must be an array of at most 300 candles with valid numeric values
    let sanitizedCandles: Candle[] | undefined = undefined;
    if (Array.isArray(rawCandles) && rawCandles.length > 0) {
      sanitizedCandles = rawCandles.slice(0, 300).filter(c => 
        c && 
        typeof c.open === 'number' && Number.isFinite(c.open) &&
        typeof c.high === 'number' && Number.isFinite(c.high) &&
        typeof c.low === 'number' && Number.isFinite(c.low) &&
        typeof c.close === 'number' && Number.isFinite(c.close)
      );
    }

    // If client did not provide candles, ingest directly from RealMarketDataService SSOT
    if (!sanitizedCandles || sanitizedCandles.length === 0) {
      const real = await RealMarketDataService.fetchRealLiveCandles(pair, timeframe, 60);
      sanitizedCandles = real.candles;
    }

    if (sanitizedCandles.length > 0) {
      LiveMarketFeedManager.setCanonicalFeed(pair, timeframe, sanitizedCandles);
    }

    const coordinator = new SwarmCoordinator(riskConfig);
    const rawResult = coordinator.runConsensus(pair, timeframe, sanitizedCandles);
    const livePrice = LiveMarketFeedManager.getCanonicalPrice(pair) || rawResult.currentPrice;
    const result = LiveMarketFeedManager.calibrateSwarmConsensus(rawResult, livePrice);

    // Strict Pre-Execution Guardrail: 500ms freshness and 0.05% price deviation tolerance
    const now = Date.now();
    const guardrailCheck = RealMarketDataService.validatePreExecutionGuardrail(
      result.currentPrice,
      result.executionSignal.entry,
      now,
      0.05,
      500
    );

    const aiSynthesis = await geminiBackendClient.synthesizeSwarmDecision({
      symbol: pair,
      timeframe,
      livePrice,
      direction: result.consensusDirection,
      grade: result.confluenceGrade,
      confidence: result.overallConfidence,
      entry: result.executionSignal.entry,
      stopLoss: result.executionSignal.stopLoss,
      takeProfit: result.executionSignal.takeProfit,
      riskReward: result.executionSignal.riskReward,
      fallbackSummary: result.unifiedDecision?.summary || '',
    });

    if (aiSynthesis.geminiPowered && result.unifiedDecision) {
      result.unifiedDecision.summary = `${aiSynthesis.data.executiveThesis} (${aiSynthesis.data.institutionalDirective})`;
    }
    const structureParity = geminiStructureReasoningEngine.peekSynchronizedEvaluation(pair, timeframe);
    const knowledgeGateway = knowledgeQueryGateway.synthesizeSignal({
      symbol: pair,
      timeframe,
      mode: 'UNIFIED_COMBINED',
      directionHint: result.consensusDirection === 'SELL' ? 'SELL' : 'BUY',
      spotPrice: livePrice,
      atr: Math.max(livePrice * 0.0025, 0.0001),
      hasFvg: true,
      hasOrderBlock: true,
      hasLiquiditySweep: true,
      candles: sanitizedCandles,
    });

    return NextResponse.json({
      success: true,
      data: {
        ...result,
        structureParity,
        knowledgeGateway,
        geminiTelemetry: {
          geminiPowered: aiSynthesis.geminiPowered,
          model: aiSynthesis.model,
          interactionId: aiSynthesis.interactionId,
          latencyMs: aiSynthesis.latencyMs,
          usage: aiSynthesis.usage,
          insights: aiSynthesis.data,
        },
        parityGuardrail: {
          verified: guardrailCheck.valid,
          livePrice,
          freshnessLatencyMs: guardrailCheck.freshnessLatencyMs,
          maxTolerancePercent: 0.05,
          isWithinTolerance: guardrailCheck.isWithinTolerance,
          timestamp: now,
        },
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: 'Swarm consensus execution failed' },
      { status: 500 }
    );
  }
}
