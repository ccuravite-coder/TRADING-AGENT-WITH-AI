import { NextRequest, NextResponse } from 'next/server';
import { knowledgeEngine } from '@/lib/knowledge/KnowledgeEngine';
import { diagnosticReasoningEngine } from '@/lib/diagnosticReasoningEngine';
import { strategyRegistry } from '@/lib/strategyRegistry';
import { postgresHybridStore } from '@/lib/db/postgresHybridStore';
import { strategyLifecycleManager } from '@/lib/strategy-platform/StrategyLifecycleManager';
import { knowledgeQueryGateway } from '@/lib/knowledge/KnowledgeQueryGateway';
import { LiveMarketFeedManager } from '@/lib/liveMarketFeed';
import { RealMarketDataService } from '@/lib/realMarketDataService';
import { BASE_PRICES } from '@/lib/marketData';
import type { CurrencyPair, TimeFrame } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_TF: TimeFrame[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const category = searchParams.get('category');
    const sessionFilter = searchParams.get('session');
    const timeframeFilter = searchParams.get('timeframe');
    const tierFilter = searchParams.get('tier');
    const rawQuery = searchParams.get('query') || '';
    const rawLimit = parseInt(searchParams.get('limit') || '3000', 10);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 3500) : 3000;
    const rawSymbol = (searchParams.get('symbol') || 'XAU/USD') as CurrencyPair;
    const symbol: CurrencyPair = rawSymbol in BASE_PRICES ? rawSymbol : 'XAU/USD';
    const rawTf = searchParams.get('tf') || '1h';
    const activeTf: TimeFrame = VALID_TF.includes(rawTf as TimeFrame) ? (rawTf as TimeFrame) : '1h';

    // Bound query length to 100 characters to prevent ReDoS / CPU spike
    const query = rawQuery.slice(0, 100).toLowerCase().trim();

    let rules = knowledgeEngine.getAllRules();

    if (category === 'TECHNICAL') {
      rules = knowledgeEngine.getTechnicalRules();
    } else if (category === 'FUNDAMENTAL') {
      rules = knowledgeEngine.getFundamentalRules();
    } else if (category === 'CANDLESTICK_PATTERN' || category === 'CANDLESTICK') {
      rules = knowledgeEngine.getCandlestickRules();
    } else if (category === 'DYNAMIC_CONSTRAINTS' || category === 'FAILURE_CONSTRAINTS' || category === 'SYNTHESIZED_RULES') {
      rules = diagnosticReasoningEngine.getDynamicRules() as any;
    } else if (category === 'INDIAN_MARKET') {
      rules = rules.filter(r => r.marketScope === 'INDIAN_MARKET');
    }

    if (sessionFilter && sessionFilter !== 'ALL') {
      rules = rules.filter((r) => (r.sessionFilter || 'ALL_LIQUID_SESSIONS') === sessionFilter);
    }
    if (timeframeFilter && timeframeFilter !== 'ALL') {
      const tfLower = timeframeFilter.toLowerCase();
      rules = rules.filter((r) => (r.timeframeTag || r.timeframeScope || '').toLowerCase() === tfLower);
    }
    if (tierFilter && tierFilter !== 'ALL') {
      rules = rules.filter((r) => r.tier === tierFilter);
    }

    if (query.length > 0) {
      rules = rules.filter(r => 
        r.ruleName.toLowerCase().includes(query) ||
        r.conditionDescription.toLowerCase().includes(query) ||
        r.subcategory.toLowerCase().includes(query) ||
        r.id.toLowerCase().includes(query)
      );
    }

    const stats = knowledgeEngine.getTotalStats();
    const breakdown = knowledgeEngine.getBreakdownMetrics();
    const auditReport = knowledgeEngine.getAuditReport();
    const registryStats = strategyRegistry.getRegistryStats();
    const prunedRules = knowledgeEngine.getPermanentlyPrunedRules(50);

    // Live deterministic candlestick scanner on real non-synthetic chart candles
    let candles = LiveMarketFeedManager.getCanonicalCandles(symbol, activeTf);
    if (candles.length < 22 || RealMarketDataService.isFlatOrSyntheticSeries(candles)) {
      try {
        const liveRes = await RealMarketDataService.fetchRealLiveCandles(symbol, activeTf, 60);
        if (liveRes.candles.length >= 22 && !RealMarketDataService.isFlatOrSyntheticSeries(liveRes.candles)) {
          LiveMarketFeedManager.setCanonicalFeed(symbol, activeTf, liveRes.candles);
          candles = liveRes.candles;
        }
      } catch {}
    }
    const liveCandlestickSignals =
      candles.length >= 22 && !RealMarketDataService.isFlatOrSyntheticSeries(candles)
        ? knowledgeEngine.evaluateLiveCandlesticks({ candles, symbol, timeframe: activeTf })
        : [];

    await postgresHybridStore.ensureReady();
    const hybridStoreDiagnostics = postgresHybridStore.getDiagnosticsSync();
    const unifiedKnowledgeSummary = knowledgeQueryGateway.getSanitizedSummary();

    return NextResponse.json({
      success: true,
      tier: 'TIER_1_DETERMINISTIC_STORED_DATA',
      data: {
        stats,
        breakdown,
        auditReport,
        registryStats,
        prunedRules,
        liveCandlestickSignals,
        hybridStoreDiagnostics,
        unifiedKnowledgeSummary,
        totalReturned: rules.length,
        rules: rules.slice(0, limit),
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: 'Knowledge query failed' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const action = body?.action || 'RUN_TRADINGVIEW_BACKTEST_AUDIT';

    if (action === 'WIPE_ALL') {
      const { unifiedKnowledgeStore } = await import('@/lib/knowledge/UnifiedKnowledgeStore');
      const { institutionalKnowledgeRepository } = await import('@/lib/strategy-platform/InstitutionalKnowledgeRepository');
      unifiedKnowledgeStore.wipeAll();
      await postgresHybridStore.wipeAllAsync();
      institutionalKnowledgeRepository.wipeAll();
      strategyRegistry.wipeAll();
      diagnosticReasoningEngine.wipeAll();
      return NextResponse.json({
        success: true,
        data: {
          stats: knowledgeEngine.getTotalStats(),
          auditReport: knowledgeEngine.getAuditReport(),
          registryStats: strategyRegistry.getRegistryStats(),
          hybridStoreDiagnostics: postgresHybridStore.getDiagnosticsSync(),
          unifiedKnowledgeSummary: knowledgeQueryGateway.getSanitizedSummary(),
        },
      });
    }

    if (action === 'REPOPULATE_CORPUS') {
      const { pdfIngestionPipeline } = await import('@/lib/knowledge/PdfIngestionPipeline');
      const { institutionalKnowledgeRepository } = await import('@/lib/strategy-platform/InstitutionalKnowledgeRepository');
      pdfIngestionPipeline.restoreSourceDocuments();
      const repop = knowledgeEngine.repopulateInstitutionalCorpus();
      postgresHybridStore.repopulateInstitutionalCatalogSync();
      institutionalKnowledgeRepository.compileMultiYearRepository();
      const reloadedUnified = knowledgeQueryGateway.hotReloadPdfBatch();
      strategyLifecycleManager.syncVerifiedCorpusIntoStore(40);
      await postgresHybridStore.flushPostgresWrites();
      return NextResponse.json({
        success: true,
        tier: 'TIER_1_DETERMINISTIC_STORED_DATA',
        data: {
          repopulated: repop,
          stats: knowledgeEngine.getTotalStats(),
          breakdown: knowledgeEngine.getBreakdownMetrics(),
          auditReport: knowledgeEngine.getAuditReport(),
          registryStats: strategyRegistry.getRegistryStats(),
          hybridStoreDiagnostics: postgresHybridStore.getDiagnosticsSync(),
          unifiedKnowledgeSummary: reloadedUnified.summary,
        },
      });
    }

    if (action === 'INGEST_RULE') {
      const rule = body?.rule;
      if (!rule || !rule.id || !rule.ruleName) {
        return NextResponse.json(
          { success: false, error: 'Rule payload requires id and ruleName' },
          { status: 400 }
        );
      }
      const res = knowledgeEngine.ingestRules([rule]);
      const reloadedUnified = knowledgeQueryGateway.hotReloadPdfBatch();
      strategyLifecycleManager.syncVerifiedCorpusIntoStore(40);
      await postgresHybridStore.flushPostgresWrites();
      return NextResponse.json({
        success: true,
        data: {
          ingested: res,
          stats: knowledgeEngine.getTotalStats(),
          unifiedKnowledgeSummary: reloadedUnified.summary,
          hybridStoreDiagnostics: postgresHybridStore.getDiagnosticsSync(),
        },
      });
    }

    if (action === 'RUN_TRADINGVIEW_BACKTEST_AUDIT' || action === 'AUDIT_AND_REPLACE_LEGACY') {
      const prunedRegistry = strategyRegistry.pruneUnderperformingStrategies(70.0, 10);
      const pruningPass = knowledgeEngine.executeAggressivePruning();
      const auditReport = await knowledgeEngine.runHistoricalBacktestAudit();
      strategyLifecycleManager.syncVerifiedCorpusIntoStore(40);
      const replacementResult = await strategyLifecycleManager.auditPruneAndReplaceStrategies();
      const reloadedUnified = knowledgeQueryGateway.hotReloadPdfBatch();
      await postgresHybridStore.flushPostgresWrites();
      return NextResponse.json({
        success: true,
        data: {
          auditReport,
          prunedRegistry,
          pruningPass,
          replacementResult,
          unifiedKnowledgeSummary: reloadedUnified.summary,
          hybridStoreDiagnostics: postgresHybridStore.getDiagnosticsSync(),
          prunedRules: knowledgeEngine.getPermanentlyPrunedRules(50),
          registryStats: strategyRegistry.getRegistryStats(),
          stats: knowledgeEngine.getTotalStats(),
        },
      });
    }

    return NextResponse.json({ success: false, error: `Unsupported action: ${action}` }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: 'Historical knowledge backtest audit failed' },
      { status: 500 }
    );
  }
}
