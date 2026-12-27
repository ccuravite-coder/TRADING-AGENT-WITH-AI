import type { Candle, CurrencyPair } from '../types';
import { postgresHybridStore } from '../db/postgresHybridStore';
import { externalSourceHub } from '../connectors/ExternalSourceHub';
import { LiveMarketFeedManager } from '../liveMarketFeed';
import { BASE_PRICES, getSymbolDecimals } from '../marketData';
import { normalizeMarketForAdapters, strategyAdapterRegistry } from './StrategyAdapters';
import { confluenceRiskGate } from './ConfluenceRiskGate';
import { strategyLifecycleManager } from './StrategyLifecycleManager';
import { immutableReportHub } from './ImmutableReportHub';
import { historicalCalibrationEngine } from './HistoricalCalibrationEngine';
import { buildInstitutionalRuleTreeCatalog } from './RuleTreeCatalog';
import { institutionalKnowledgeRepository } from './InstitutionalKnowledgeRepository';
import type {
  AdapterEvaluationCandidate,
  ConfluenceRiskGateVerdict,
  ImmutableExecutionReport,
  StrategyFrameworkFamily,
  StrategyMethodologyDocument,
} from './types';

export interface StrategyExecutionEnvelope {
  executionMode: ImmutableExecutionReport['executionMode'];
  methodology: StrategyMethodologyDocument;
  candidate: AdapterEvaluationCandidate;
  verdict: ConfluenceRiskGateVerdict;
  report: ImmutableExecutionReport;
  componentCandidates?: AdapterEvaluationCandidate[];
}

export class StrategyPlatformService {
  private static instance: StrategyPlatformService;

  private constructor() {}

  public static getInstance(): StrategyPlatformService {
    if (!StrategyPlatformService.instance) {
      StrategyPlatformService.instance = new StrategyPlatformService();
    }
    return StrategyPlatformService.instance;
  }

  public async executeStrategyPipeline(params: {
    symbol: string;
    timeframe?: string;
    strategyId?: string;
    executionMode?: ImmutableExecutionReport['executionMode'];
    candles?: Candle[];
    spotPrice?: number;
    accountEquityUsd?: number;
    syncCorpusFirst?: boolean;
    externalGateFailures?: string[];
  }): Promise<StrategyExecutionEnvelope> {
    await postgresHybridStore.ensureReady();
    if (params.syncCorpusFirst) {
      strategyLifecycleManager.syncVerifiedCorpusIntoStore(40);
    }

    const symbol = params.symbol || 'XAU/USD';
    const timeframe = params.timeframe || '1h';
    const candles =
      params.candles && params.candles.length >= 10
        ? params.candles
        : symbol in BASE_PRICES
        ? LiveMarketFeedManager.getCanonicalCandles(symbol as CurrencyPair, timeframe as any)
        : [];
    const decimals = symbol in BASE_PRICES ? getSymbolDecimals(symbol as CurrencyPair) : 2;
    const extMetrics = externalSourceHub.getNormalizedMetrics(symbol, 20);

    const market = normalizeMarketForAdapters({
      symbol,
      timeframe,
      candles,
      spotPrice: params.spotPrice,
      priceDecimals: decimals,
      externalMetrics: extMetrics,
    });

    const activeStrategies = postgresHybridStore.listStrategiesSync({ status: 'ACTIVE' });
    if (activeStrategies.length === 0) {
      throw new Error('KNOWLEDGE_BASE_EMPTY: No active strategies or rules stored in the Hybrid Store. Add user concepts/rules before executing.');
    }
    const targetId = params.strategyId || 'fusion';
    const isFusion =
      params.executionMode === 'FUSION' ||
      targetId === 'fusion' ||
      params.executionMode === 'MULTI_AGENT';

    if (isFusion) {
      const fusionDoc =
        postgresHybridStore.getStrategyByIdSync('fusion') ??
        activeStrategies.find((s) => s.frameworkFamily === 'FUSION') ??
        activeStrategies[0];
      const { fusionCandidate, componentCandidates } = strategyAdapterRegistry.executeFusionMode(
        market,
        activeStrategies,
        fusionDoc
      );

      const candidate =
        fusionCandidate ??
        strategyAdapterRegistry.executeSingleAdapter(market, fusionDoc)!;
      const verdict = confluenceRiskGate.validateAndBuildVerdict({
        candidate,
        methodology: fusionDoc,
        market,
        accountEquityUsd: params.accountEquityUsd,
        externalGateFailures: params.externalGateFailures,
      });
      const mode: ImmutableExecutionReport['executionMode'] =
        params.executionMode === 'MULTI_AGENT' ? 'MULTI_AGENT' : 'FUSION';
      const report = immutableReportHub.generateAndPropagateReport({
        executionMode: mode,
        candidate,
        verdict,
        market,
      });
      await postgresHybridStore.flushPostgresWrites();

      return {
        executionMode: mode,
        methodology: fusionDoc,
        candidate,
        verdict,
        report,
        componentCandidates,
      };
    }

    const methodology =
      postgresHybridStore.getStrategyByIdSync(targetId) ??
      activeStrategies[0];
    const candidate = strategyAdapterRegistry.executeSingleAdapter(market, methodology);
    if (!candidate) {
      throw new Error(`Strategy ${methodology.id} (${methodology.status}) is not active for execution.`);
    }

    const verdict = confluenceRiskGate.validateAndBuildVerdict({
      candidate,
      methodology,
      market,
      accountEquityUsd: params.accountEquityUsd,
      externalGateFailures: params.externalGateFailures,
    });
    const report = immutableReportHub.generateAndPropagateReport({
      executionMode: 'SINGLE_STRATEGY',
      candidate,
      verdict,
      market,
    });
    await postgresHybridStore.flushPostgresWrites();

    return {
      executionMode: 'SINGLE_STRATEGY',
      methodology,
      candidate,
      verdict,
      report,
    };
  }

  public async getDashboardSnapshot(params?: {
    symbol?: string;
    frameworkFamily?: StrategyFrameworkFamily;
    includePruned?: boolean;
    methodology?: string;
  }) {
    await postgresHybridStore.ensureReady();
    if (postgresHybridStore.listStrategiesSync().length > 0) {
      strategyLifecycleManager.syncVerifiedCorpusIntoStore(30);
    }
    await postgresHybridStore.flushPostgresWrites();

    const allStrategies = await postgresHybridStore.queryStrategiesJsonb(
      params?.frameworkFamily ? { frameworkFamily: params.frameworkFamily } : undefined
    );
    const strategies = params?.includePruned === false
      ? allStrategies.filter((s) => s.status === 'ACTIVE' || s.status === 'CANDIDATE')
      : allStrategies;
    const knowledgeRepositorySetups = postgresHybridStore.listKnowledgeSetupsSync({
      methodologyId: params?.methodology,
      status: params?.includePruned === false ? 'VERIFIED' : undefined,
    });

    return {
      diagnostics: postgresHybridStore.getDiagnosticsSync(),
      adapters: strategyAdapterRegistry.listAdapterKeys(),
      strategies: strategies.slice(0, 80),
      auditLedger: postgresHybridStore.getAuditLedgerSync(40),
      immutableReports: immutableReportHub.getReports(params?.symbol, 25),
      connectors: externalSourceHub.listConnectors(),
      externalMetrics: externalSourceHub.getNormalizedMetrics(params?.symbol, 30),
      calibratedSubConcepts: postgresHybridStore.listCalibratedSubConceptsSync(),
      calibrationSummary: postgresHybridStore.getCalibrationAuditSummarySync(),
      knowledgeRepositoryDiagnostics: institutionalKnowledgeRepository.getDiagnostics(),
      knowledgeRepositorySetups,
    };
  }

  public async recalibrateSubConceptsWithLiveData(symbols?: CurrencyPair[]) {
    await postgresHybridStore.ensureReady();
    const res = await historicalCalibrationEngine.recalibrateWithLiveOhlcv(symbols);
    postgresHybridStore.upsertCalibratedSubConceptsSync(res.records);
    const knowledgeDiagnostics = institutionalKnowledgeRepository.compileMultiYearRepository(
      res.liveDatasets
    );
    postgresHybridStore.upsertKnowledgeSetupsSync(
      institutionalKnowledgeRepository.listAllIncludingPurged()
    );
    const refreshedCatalog = buildInstitutionalRuleTreeCatalog();
    for (const doc of refreshedCatalog) {
      const existing = postgresHybridStore.getStrategyByIdSync(doc.id);
      if (!existing || (existing.status !== 'PRUNED' && existing.status !== 'REPLACED')) {
        postgresHybridStore.upsertStrategySync(doc);
      }
    }
    await postgresHybridStore.flushPostgresWrites();
    return {
      summary: res.summary,
      calibratedSubConcepts: res.records,
      liveDatasetsCount: res.liveDatasetsCount,
      knowledgeRepositoryDiagnostics: knowledgeDiagnostics,
      diagnostics: postgresHybridStore.getDiagnosticsSync(),
    };
  }
}

export const strategyPlatformService = StrategyPlatformService.getInstance();
