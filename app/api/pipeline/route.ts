import { NextRequest, NextResponse } from 'next/server';
import { sevenStagePipelineEngine } from '@/lib/sevenStagePipelineEngine';
import { hydrateServerSymbolFeed } from '@/lib/serverMarketHydrator';
import { CurrencyPair, TimeFrame } from '@/lib/types';
import { BASE_PRICES } from '@/lib/marketData';
import { geminiBackendClient } from '@/lib/ai/GeminiBackendClient';
import { geminiStructureReasoningEngine } from '@/lib/ai/GeminiStructureReasoningEngine';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const rawPair = searchParams.get('pair') || searchParams.get('symbol') || 'XAU/USD';
    const pair: CurrencyPair = (rawPair in BASE_PRICES) ? (rawPair as CurrencyPair) : 'XAU/USD';
    const timeframe = (searchParams.get('timeframe') || '1h') as TimeFrame;

    const hydrated = await hydrateServerSymbolFeed(pair, timeframe, 60);
    const result = sevenStagePipelineEngine.executePipeline({
      pair,
      timeframe: hydrated.timeframe,
      providedCandles: hydrated.candles.length > 0 ? hydrated.candles : undefined,
    });

    const dir = result.stage7?.actionableTradeDirective?.action || 'HOLD';
    const entry = hydrated.livePrice || result.stage7?.actionableTradeDirective?.entryPrice || 0;
    const geminiPipe = await geminiBackendClient.synthesizePipelineAndCycle({
      module: 'SEVEN_STAGE_PIPELINE',
      symbol: pair,
      timeframe: hydrated.timeframe,
      livePrice: entry,
      decision: dir,
      fallbackNote: `7-Stage Pipeline completed on ${pair} with decision ${dir}.`,
    });

    const structureParity = geminiStructureReasoningEngine.peekSynchronizedEvaluation(pair, hydrated.timeframe);

    return NextResponse.json({
      success: true,
      data: result,
      structureParity,
      geminiTelemetry: {
        geminiPowered: geminiPipe.geminiPowered,
        model: geminiPipe.model,
        interactionId: geminiPipe.interactionId,
        latencyMs: geminiPipe.latencyMs,
        usage: geminiPipe.usage,
        insights: geminiPipe.data,
      },
      timestamp: new Date().toISOString(),
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to execute 7-stage sequential pipeline' },
      { status: 500 }
    );
  }
}
