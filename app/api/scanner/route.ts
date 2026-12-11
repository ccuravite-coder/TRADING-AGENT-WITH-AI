import { NextRequest, NextResponse } from 'next/server';
import { SwarmCoordinator } from '@/lib/agents/SwarmCoordinator';
import { executionPreTradeGuards } from '@/lib/governance/ExecutionPreTradeGuards';
import { institutionalWsFeedRouter } from '@/lib/streaming/InstitutionalWsFeedRouter';
import { hydrateServerAllQuotes } from '@/lib/serverMarketHydrator';
import { geminiStructureReasoningEngine } from '@/lib/ai/GeminiStructureReasoningEngine';
import { MarketSegment } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const rawSegment = searchParams.get('segment');
    const segment: MarketSegment | undefined = (
      rawSegment === 'FOREX' || 
      rawSegment === 'METALS_COMMODITIES' || 
      rawSegment === 'INDIAN_MARKET' ||
      rawSegment === 'CRYPTO_EQUITIES'
    ) ? (rawSegment as MarketSegment) : undefined;

    // Derive quotes strictly from Terminal WebSocket SSOT (no independent downstream quote polling)
    try {
      const wsTicks = institutionalWsFeedRouter.getAllLiveTicks();
      const anyStale = wsTicks.length === 0 || wsTicks.every((t) => t.provider === 'SSOT_ANCHOR');
      if (anyStale) {
        await hydrateServerAllQuotes();
      }
    } catch {
      // Proceed cleanly with latest canonical WS SSOT snapshot
    }

    const coordinator = new SwarmCoordinator();
    const opportunities = coordinator.scanAllOpportunities(segment);
    const primaryPair = opportunities[0]?.pair || 'XAU/USD';
    const [guardsSummary, structureParity] = await Promise.all([
      Promise.resolve(executionPreTradeGuards.evaluateAllGuards(primaryPair)),
      geminiStructureReasoningEngine.getSynchronizedEvaluation({ symbol: primaryPair, timeframe: '1h' }),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        timestamp: new Date().toISOString(),
        segmentFilter: segment || 'ALL',
        totalPairsScanned: opportunities.length,
        opportunities,
        guardsSummary,
        structureParity,
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Opportunity scan failed' },
      { status: 500 }
    );
  }
}
