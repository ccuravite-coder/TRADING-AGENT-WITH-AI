import { NextRequest, NextResponse } from 'next/server';
import { researchEngineOrchestrator } from '@/lib/research/ResearchEngineOrchestrator';
import { ChartLiveContext } from '@/lib/research/types';
import { geminiBackendClient } from '@/lib/ai/GeminiBackendClient';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const symbol = searchParams.get('symbol') || 'NVDA';
    const timeframe = searchParams.get('timeframe') || '1h';

    const snapshot = await researchEngineOrchestrator.executeQuickSnapshot(symbol, undefined, timeframe);
    const geminiQuick = await geminiBackendClient.synthesizeResearchReport({
      symbol: snapshot.symbol,
      timeframe,
      livePrice: snapshot.brief.pricing.currentPrice,
      signal: snapshot.quickSignal,
      grade: snapshot.quickGrade,
      compositeScore: snapshot.quickScore,
      entry: snapshot.brief.pricing.currentPrice,
      stopLoss: snapshot.brief.pricing.currentPrice,
      takeProfit1: snapshot.brief.pricing.currentPrice,
      fallbackThesis: snapshot.summary,
    });

    return NextResponse.json({
      success: true,
      ...snapshot,
      summary: geminiQuick.geminiPowered ? geminiQuick.data.executiveThesis : snapshot.summary,
      geminiTelemetry: {
        geminiPowered: geminiQuick.geminiPowered,
        model: geminiQuick.model,
        interactionId: geminiQuick.interactionId,
        latencyMs: geminiQuick.latencyMs,
        usage: geminiQuick.usage,
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || 'Failed to execute quick snapshot' },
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

    const snapshot = await researchEngineOrchestrator.executeQuickSnapshot(symbol, chartContext, timeframe);
    const geminiQuick = await geminiBackendClient.synthesizeResearchReport({
      symbol: snapshot.symbol,
      timeframe,
      livePrice: snapshot.brief.pricing.currentPrice,
      signal: snapshot.quickSignal,
      grade: snapshot.quickGrade,
      compositeScore: snapshot.quickScore,
      entry: snapshot.brief.pricing.currentPrice,
      stopLoss: snapshot.brief.pricing.currentPrice,
      takeProfit1: snapshot.brief.pricing.currentPrice,
      fallbackThesis: snapshot.summary,
    });

    return NextResponse.json({
      success: true,
      ...snapshot,
      summary: geminiQuick.geminiPowered ? geminiQuick.data.executiveThesis : snapshot.summary,
      geminiTelemetry: {
        geminiPowered: geminiQuick.geminiPowered,
        model: geminiQuick.model,
        interactionId: geminiQuick.interactionId,
        latencyMs: geminiQuick.latencyMs,
        usage: geminiQuick.usage,
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || 'Failed to execute quick snapshot' },
      { status: 500 }
    );
  }
}
