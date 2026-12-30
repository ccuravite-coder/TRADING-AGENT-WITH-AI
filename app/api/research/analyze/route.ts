import { NextRequest, NextResponse } from 'next/server';
import { researchEngineOrchestrator } from '@/lib/research/ResearchEngineOrchestrator';
import { ChartLiveContext } from '@/lib/research/types';
import { RealMarketDataService } from '@/lib/realMarketDataService';
import { LiveMarketFeedManager } from '@/lib/liveMarketFeed';
import { BASE_PRICES } from '@/lib/marketData';
import { CurrencyPair, TimeFrame } from '@/lib/types';
import { geminiBackendClient } from '@/lib/ai/GeminiBackendClient';
import { geminiStructureReasoningEngine } from '@/lib/ai/GeminiStructureReasoningEngine';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_TF: TimeFrame[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

async function hydrateCanonicalFeed(symbol: string, timeframe: string) {
  if (symbol in BASE_PRICES) {
    const pair = symbol as CurrencyPair;
    const tf: TimeFrame = VALID_TF.includes(timeframe as TimeFrame) ? (timeframe as TimeFrame) : '1h';
    try {
      const { candles } = await RealMarketDataService.fetchRealLiveCandles(pair, tf, 60);
      if (candles.length > 0) {
        LiveMarketFeedManager.setCanonicalFeed(pair, tf, candles);
      }
    } catch {}
  }
}

async function runResearchAnalysisWithGemini(
  symbol: string,
  timeframe: string,
  chartContext?: ChartLiveContext,
  strategyOptions?: { strategyId?: string; executionMode?: 'SINGLE_STRATEGY' | 'FUSION' | 'MULTI_AGENT' }
) {
  await hydrateCanonicalFeed(symbol, timeframe);
  const report = await researchEngineOrchestrator.executeFullAnalysis(
    symbol,
    chartContext,
    timeframe,
    strategyOptions
  );

  const aiState = report.aiResearchState;
  const structureParity = geminiStructureReasoningEngine.peekSynchronizedEvaluation(
    report.symbol,
    (VALID_TF.includes(timeframe as TimeFrame) ? timeframe : '1h') as TimeFrame
  );

  return {
    symbol: report.symbol,
    tier: 'TIER_2_LIVE_GEMINI_AI',
    report,
    structureParity,
    geminiTelemetry: {
      geminiPowered: Boolean(aiState?.geminiPowered),
      status: aiState?.status || 'AI_UNAVAILABLE',
      reason: aiState?.reason || 'Live Gemini Multi-Agent telemetry',
      model: aiState?.model || geminiBackendClient.getModelName(),
      interactionId: aiState?.agentTelemetry.find((t) => t.interactionId)?.interactionId,
      latencyMs: aiState?.avgLatencyMs || 0,
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: aiState?.totalTokens || 0,
      },
      agentTelemetry: aiState?.agentTelemetry || [],
      error: !aiState?.geminiPowered ? aiState?.reason : undefined,
      insights: {
        executiveThesis: report.thesis.executiveThesis,
        bullCatalystTitle: report.thesis.bullCatalysts[0]?.title || '',
        bullCatalystExplanation: report.thesis.bullCatalysts[0]?.catalystExplanation || '',
        bearRiskTitle: report.thesis.bearRisks[0]?.title || '',
        bearRiskExplanation: report.thesis.bearRisks[0]?.riskExplanation || '',
      },
    },
  };
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const symbol = searchParams.get('symbol') || 'NVDA';
    const timeframe = searchParams.get('timeframe') || '1h';
    const strategyId = searchParams.get('strategyId') || undefined;
    const rawMode = searchParams.get('executionMode');
    const executionMode =
      rawMode === 'SINGLE_STRATEGY' || rawMode === 'FUSION' || rawMode === 'MULTI_AGENT'
        ? rawMode
        : undefined;

    const payload = await runResearchAnalysisWithGemini(symbol, timeframe, undefined, {
      strategyId,
      executionMode,
    });
    return NextResponse.json({ success: true, ...payload });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || 'Failed to execute full analysis' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const symbol: string = body?.symbol || 'NVDA';
    const timeframe: string = body?.timeframe || body?.chartContext?.timeframe || '1h';
    const chartContext: ChartLiveContext | undefined = body?.chartContext;
    const strategyId: string | undefined = body?.strategyId;
    const executionMode = body?.executionMode;

    const payload = await runResearchAnalysisWithGemini(symbol, timeframe, chartContext, {
      strategyId,
      executionMode,
    });
    return NextResponse.json({ success: true, ...payload });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || 'Failed to execute full analysis' },
      { status: 500 }
    );
  }
}
