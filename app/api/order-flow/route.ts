import { NextRequest, NextResponse } from 'next/server';
import { orderFlowEngine } from '@/lib/orderFlowEngine';
import { hydrateServerSymbolFeed } from '@/lib/serverMarketHydrator';
import { geminiStructureReasoningEngine } from '@/lib/ai/GeminiStructureReasoningEngine';
import { CurrencyPair } from '@/lib/types';
import { BASE_PRICES } from '@/lib/marketData';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const rawSymbol = searchParams.get('symbol') || 'XAU/USD';
    const symbol: CurrencyPair = (rawSymbol in BASE_PRICES) ? (rawSymbol as CurrencyPair) : 'XAU/USD';

    await hydrateServerSymbolFeed(symbol, '1h', 60);
    const [report, structureParity] = await Promise.all([
      Promise.resolve(orderFlowEngine.analyzeOrderFlow(symbol)),
      geminiStructureReasoningEngine.getSynchronizedEvaluation({ symbol, timeframe: '1h' }),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        ...report,
        structureParity,
      },
      timestamp: new Date().toISOString(),
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to analyze order flow' },
      { status: 500 }
    );
  }
}
