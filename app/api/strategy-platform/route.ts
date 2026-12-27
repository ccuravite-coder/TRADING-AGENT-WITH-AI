import { NextRequest, NextResponse } from 'next/server';
import { strategyPlatformService } from '@/lib/strategy-platform/StrategyPlatformService';
import { strategyLifecycleManager } from '@/lib/strategy-platform/StrategyLifecycleManager';
import { externalSourceHub } from '@/lib/connectors/ExternalSourceHub';
import { postgresHybridStore } from '@/lib/db/postgresHybridStore';
import { RealMarketDataService } from '@/lib/realMarketDataService';
import { LiveMarketFeedManager } from '@/lib/liveMarketFeed';
import { BASE_PRICES } from '@/lib/marketData';
import type { CurrencyPair, TimeFrame } from '@/lib/types';
import type { StrategyFrameworkFamily, StrategyMethodologyDocument } from '@/lib/strategy-platform/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const symbol = searchParams.get('symbol') || undefined;
    const family = (searchParams.get('family') || undefined) as StrategyFrameworkFamily | undefined;
    const methodology = searchParams.get('methodology') || undefined;
    const includePruned = searchParams.get('includePruned') !== 'false';

    const snapshot = await strategyPlatformService.getDashboardSnapshot({
      symbol,
      frameworkFamily: family,
      methodology,
      includePruned,
    });

    return NextResponse.json({
      success: true,
      ...snapshot,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load strategy platform state' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || 'EXECUTE_FUSION');
    const symbol = String(body?.symbol || 'XAU/USD');
    const timeframe = String(body?.timeframe || '1h') as TimeFrame;

    if (action === 'EXECUTE_STRATEGY' || action === 'EXECUTE_FUSION') {
      let candles = Array.isArray(body?.candles) ? body.candles : undefined;
      if ((!candles || candles.length < 10) && symbol in BASE_PRICES) {
        try {
          const live = await RealMarketDataService.fetchRealLiveCandles(symbol as CurrencyPair, timeframe, 60);
          if (live.candles.length > 0) {
            LiveMarketFeedManager.setCanonicalFeed(symbol as CurrencyPair, timeframe, live.candles);
            candles = live.candles;
          }
        } catch {
          // fallback to canonical feed
        }
      }

      try {
        const execution = await strategyPlatformService.executeStrategyPipeline({
          symbol,
          timeframe,
          strategyId: action === 'EXECUTE_FUSION' ? 'fusion' : String(body?.strategyId || 'ict'),
          executionMode: action === 'EXECUTE_FUSION' ? 'FUSION' : 'SINGLE_STRATEGY',
          candles,
          spotPrice: typeof body?.spotPrice === 'number' ? body.spotPrice : undefined,
          accountEquityUsd: typeof body?.accountEquityUsd === 'number' ? body.accountEquityUsd : 100_000,
          syncCorpusFirst: true,
        });

        return NextResponse.json({
          success: true,
          action,
          execution,
          diagnostics: postgresHybridStore.getDiagnosticsSync(),
        });
      } catch (err: any) {
        return NextResponse.json({
          success: false,
          kbEmpty: String(err?.message || '').includes('KNOWLEDGE_BASE_EMPTY'),
          error: err?.message || 'Strategy execution blocked: Knowledge Base is empty.',
          diagnostics: postgresHybridStore.getDiagnosticsSync(),
        }, { status: 200 });
      }
    }

    if (action === 'WIPE_ALL') {
      await postgresHybridStore.wipeAllAsync();
      return NextResponse.json({
        success: true,
        action,
        diagnostics: postgresHybridStore.getDiagnosticsSync(),
      });
    }

    if (action === 'AUDIT_AND_REPLACE') {
      const replacementResult = await strategyLifecycleManager.auditPruneAndReplaceStrategies();
      await postgresHybridStore.flushPostgresWrites();
      return NextResponse.json({
        success: true,
        action,
        replacementResult,
        strategies: postgresHybridStore.listStrategiesSync(),
        auditLedger: postgresHybridStore.getAuditLedgerSync(40),
        diagnostics: postgresHybridStore.getDiagnosticsSync(),
      });
    }

    if (action === 'INGEST_STRATEGY') {
      const incoming = body?.methodology as StrategyMethodologyDocument | undefined;
      if (!incoming || !incoming.id || !incoming.name || !incoming.ruleTree) {
        return NextResponse.json(
          { success: false, error: 'methodology payload requires id, name, and ruleTree' },
          { status: 400 }
        );
      }
      await postgresHybridStore.ensureReady();
      const result = strategyLifecycleManager.ingestStrategyMethodology(incoming);
      await postgresHybridStore.flushPostgresWrites();
      return NextResponse.json({
        success: true,
        action,
        ...result,
        diagnostics: postgresHybridStore.getDiagnosticsSync(),
      });
    }

    if (action === 'RECORD_FEEDBACK') {
      const strategyId = String(body?.strategyId || '');
      const outcome = body?.outcome === 'LOSS' ? 'LOSS' : 'WIN';
      const pnlPct = Number(body?.pnlPct ?? (outcome === 'WIN' ? 3.0 : -1.0));
      await postgresHybridStore.ensureReady();
      const replacement = strategyLifecycleManager.recordExecutionFeedback(strategyId, outcome, pnlPct);
      await postgresHybridStore.flushPostgresWrites();
      return NextResponse.json({
        success: true,
        action,
        replacement,
        diagnostics: postgresHybridStore.getDiagnosticsSync(),
      });
    }

    if (action === 'SYNC_CONNECTOR') {
      await postgresHybridStore.ensureReady();
      const connectorId = String(body?.connectorId || 'conn_binance_funding');
      const syncResult = await externalSourceHub.syncConnector({
        connectorId,
        symbol,
        runtimeCredential: typeof body?.runtimeCredential === 'string' ? body.runtimeCredential : undefined,
        sampleOverridePayload: body?.sampleOverridePayload,
      });
      await postgresHybridStore.flushPostgresWrites();
      return NextResponse.json({
        action,
        ...syncResult,
        externalMetrics: externalSourceHub.getNormalizedMetrics(symbol, 30),
      });
    }

    if (action === 'SYNC_ALL_CONNECTORS') {
      await postgresHybridStore.ensureReady();
      const batchResult = await externalSourceHub.syncAllEnabledConnectors(symbol);
      await postgresHybridStore.flushPostgresWrites();
      return NextResponse.json({
        success: true,
        action,
        ...batchResult,
        connectors: externalSourceHub.listConnectors(),
        externalMetrics: externalSourceHub.getNormalizedMetrics(symbol, 30),
      });
    }

    if (action === 'REGISTER_CONNECTOR') {
      await postgresHybridStore.ensureReady();
      const conn = externalSourceHub.registerConnector({
        providerName: String(body?.providerName || 'Custom Institutional Endpoint'),
        category: body?.category || 'CUSTOM_REST',
        authType: body?.authType || 'NONE',
        endpointTemplate: String(body?.endpointTemplate || ''),
        allowedDomains: Array.isArray(body?.allowedDomains) ? body.allowedDomains : [],
        permissionScope: body?.permissionScope || {},
        credentialEnvVar: body?.credentialEnvVar,
        headerName: body?.headerName,
        queryParamName: body?.queryParamName,
        fieldMapping: body?.fieldMapping || { metricType: 'CUSTOM_ALPHA' },
      });
      await postgresHybridStore.flushPostgresWrites();
      return NextResponse.json({
        success: true,
        action,
        connector: conn,
        connectors: externalSourceHub.listConnectors(),
      });
    }

    if (action === 'TOGGLE_CONNECTOR_PERMISSION') {
      await postgresHybridStore.ensureReady();
      const connectorId = String(body?.connectorId || '');
      const updated = externalSourceHub.updateConnectorPermissions(connectorId, {
        enabled: typeof body?.enabled === 'boolean' ? body.enabled : undefined,
        permissionScope: body?.permissionScope,
      });
      if (!updated) {
        return NextResponse.json({ success: false, error: 'Connector not found' }, { status: 404 });
      }
      await postgresHybridStore.flushPostgresWrites();
      return NextResponse.json({
        success: true,
        action,
        connector: updated,
        connectors: externalSourceHub.listConnectors(),
      });
    }

    if (action === 'RECALIBRATE_BACKTEST') {
      const recalibration = await strategyPlatformService.recalibrateSubConceptsWithLiveData(
        Array.isArray(body?.symbols) ? body.symbols : undefined
      );
      return NextResponse.json({
        success: true,
        action,
        ...recalibration,
      });
    }

    return NextResponse.json({ success: false, error: `Unsupported action: ${action}` }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Strategy platform operation failed' },
      { status: 500 }
    );
  }
}
