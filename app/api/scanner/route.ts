import { NextRequest, NextResponse } from 'next/server';
import { SwarmCoordinator } from '@/lib/agents/SwarmCoordinator';
import { executionPreTradeGuards } from '@/lib/governance/ExecutionPreTradeGuards';
import { institutionalWsFeedRouter } from '@/lib/streaming/InstitutionalWsFeedRouter';
import { hydrateServerAllQuotes } from '@/lib/serverMarketHydrator';
import { geminiStructureReasoningEngine } from '@/lib/ai/GeminiStructureReasoningEngine';
import { knowledgeQueryGateway } from '@/lib/knowledge/KnowledgeQueryGateway';
import { MarketSegment } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const rawSegment = searchParams.get('segment');
    const isEnergyFilter = rawSegment === 'ENERGY';
    const isPreciousMetalsFilter = rawSegment === 'PRECIOUS_METALS';
    const segment: MarketSegment | undefined = (
      rawSegment === 'FOREX' || 
      rawSegment === 'METALS_COMMODITIES' || 
      rawSegment === 'INDIAN_MARKET' ||
      rawSegment === 'CRYPTO_EQUITIES'
    ) ? (rawSegment as MarketSegment) : undefined;

    // Derive quotes strictly from Terminal WebSocket SSOT with resilient timeout so refresh never hangs
    try {
      const wsTicks = institutionalWsFeedRouter.getAllLiveTicks();
      const anyStale = wsTicks.length === 0 || wsTicks.every((t) => t.provider === 'SSOT_ANCHOR');
      if (anyStale) {
        await Promise.race([
          hydrateServerAllQuotes(),
          new Promise((resolve) => setTimeout(resolve, 3500)),
        ]);
      }
    } catch {
      // Proceed cleanly with latest canonical WS SSOT snapshot
    }

    const coordinator = new SwarmCoordinator();
    const allScanned = coordinator.scanAllOpportunities(segment);
    const opportunities = isEnergyFilter
      ? allScanned.filter((o) => o.assetClass === 'ENERGY')
      : isPreciousMetalsFilter
      ? allScanned.filter((o) => o.assetClass === 'PRECIOUS_METALS')
      : allScanned;
    const primaryPair = opportunities[0]?.pair || 'XAU/USD';
    const primaryOpp = opportunities[0];
    const [guardsSummary, structureParity] = await Promise.all([
      Promise.resolve(executionPreTradeGuards.evaluateAllGuards(primaryPair)),
      geminiStructureReasoningEngine.getSynchronizedEvaluation({ symbol: primaryPair, timeframe: '1h' }),
    ]);
    const knowledgeGateway = knowledgeQueryGateway.synthesizeSignal({
      symbol: primaryPair,
      timeframe: '1h',
      mode: 'UNIFIED_COMBINED',
      directionHint: primaryOpp?.bias?.includes('SELL') ? 'SELL' : 'BUY',
      spotPrice: primaryOpp?.entryPrice || primaryOpp?.price || 1,
      atr: Math.max((primaryOpp?.entryPrice || primaryOpp?.price || 1) * 0.0025, 0.0001),
      hasFvg: true,
      hasLiquiditySweep: true,
    });

    return NextResponse.json({
      success: true,
      data: {
        timestamp: new Date().toISOString(),
        segmentFilter: segment || 'ALL',
        totalPairsScanned: opportunities.length,
        opportunities,
        guardsSummary,
        structureParity,
        knowledgeGateway,
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Opportunity scan failed' },
      { status: 500 }
    );
  }
}
