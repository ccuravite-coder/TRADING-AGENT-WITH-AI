import type { Pool as PgPool } from 'pg';
import type {
  CalibrationAuditSummary,
  ExternalConnectorConfig,
  ImmutableExecutionReport,
  NormalizedExternalMetric,
  StrategyAuditRecord,
  StrategyFrameworkFamily,
  StrategyLifecycleStatus,
  StrategyMethodologyDocument,
  SubConceptCalibrationRecord,
} from '../strategy-platform/types';
import {
  CALIBRATION_GATES,
  historicalCalibrationEngine,
} from '../strategy-platform/HistoricalCalibrationEngine';
import { buildInstitutionalRuleTreeCatalog } from '../strategy-platform/RuleTreeCatalog';
import {
  institutionalKnowledgeRepository,
  type FrozenKnowledgeSetup,
  type RepositoryDiagnostics,
} from '../strategy-platform/InstitutionalKnowledgeRepository';
import type {
  ConfluenceGraphEdge,
  KnowledgeSiloId,
  UnifiedKnowledgeStrategyRecord,
} from '../knowledge/types';
import { HYBRID_STRATEGY_SCHEMA_SQL } from './schemaSql';

export interface KnowledgePostTradeTelemetryRecord {
  telemetryId: string;
  symbol: string;
  direction: 'BUY' | 'SELL';
  outcome: 'TP_HIT' | 'SL_HIT' | 'INVALIDATED_ABORT' | 'BE_EXIT';
  rMultiple: number;
  constituentUnifiedIds: string[];
  constituentBaselineIds: string[];
  constituentPdfIds: string[];
  recordedAt: string;
}

declare global {
  // eslint-disable-next-line no-var
  var __qriPgPool: PgPool | undefined;
  // eslint-disable-next-line no-var
  var __qriPgSchemaMigrated: boolean | undefined;
}

function getServerModule<T = any>(specifier: string): T | null {
  if (typeof window !== 'undefined') return null;
  try {
    const builtin = (process as any)?.getBuiltinModule?.(specifier);
    if (builtin) return builtin as T;
  } catch {
    // fallback to require
  }
  try {
    const req = (0, eval)('require') as NodeRequire;
    return req(specifier) as T;
  } catch {
    return null;
  }
}

export interface HybridStoreDiagnostics {
  storageBackend: 'POSTGRES_JSONB' | 'HYBRID_JSONB_FALLBACK';
  postgresConnected: boolean;
  schemaMigrated: boolean;
  totalMethodologies: number;
  activeMethodologies: number;
  prunedOrReplacedMethodologies: number;
  immutableReportsCount: number;
  auditLedgerCount: number;
  connectorsCount: number;
  externalMetricsCount: number;
  calibratedSubConceptsCount: number;
  verifiedSubConceptsCount: number;
  purgedSubConceptsCount: number;
  knowledgeRepoVersion: string;
  knowledgeRepoTotalSetups: number;
  knowledgeRepoVerifiedSetups: number;
  lastError?: string;
}

interface PersistedFallbackSnapshot {
  zeroDataMode?: boolean;
  wipedAt?: string;
  strategies: StrategyMethodologyDocument[];
  auditLedger: StrategyAuditRecord[];
  reports: ImmutableExecutionReport[];
  connectors: ExternalConnectorConfig[];
  externalMetrics: NormalizedExternalMetric[];
  calibratedSubConcepts?: SubConceptCalibrationRecord[];
  knowledgeRepository?: FrozenKnowledgeSetup[];
  unifiedKnowledge?: UnifiedKnowledgeStrategyRecord[];
  confluenceEdges?: ConfluenceGraphEdge[];
  knowledgeTelemetry?: KnowledgePostTradeTelemetryRecord[];
}

function getFallbackPaths(): { dir: string; file: string } | null {
  const pathMod = getServerModule<typeof import('node:path')>('node:path');
  if (!pathMod || typeof process === 'undefined' || !process.cwd) return null;
  const dir = pathMod.join(process.cwd(), '.qri_strategy_store');
  return { dir, file: pathMod.join(dir, 'hybrid_store_snapshot.json') };
}

function matchesJsonbContainment(doc: unknown, filter: Record<string, unknown>): boolean {
  if (!doc || typeof doc !== 'object') return false;
  const record = doc as Record<string, unknown>;
  for (const [k, v] of Object.entries(filter)) {
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      if (!matchesJsonbContainment(record[k], v as Record<string, unknown>)) return false;
    } else if (Array.isArray(v)) {
      const targetArr = Array.isArray(record[k]) ? (record[k] as unknown[]) : [];
      if (!v.every((item) => targetArr.includes(item))) return false;
    } else if (record[k] !== v) {
      return false;
    }
  }
  return true;
}

export class PostgresHybridStore {
  private static instance: PostgresHybridStore;

  private strategies = new Map<string, StrategyMethodologyDocument>();
  private auditLedger: StrategyAuditRecord[] = [];
  private reports: ImmutableExecutionReport[] = [];
  private connectors = new Map<string, ExternalConnectorConfig>();
  private externalMetrics: NormalizedExternalMetric[] = [];
  private calibratedSubConcepts = new Map<string, SubConceptCalibrationRecord>();
  private knowledgeRepository = new Map<string, FrozenKnowledgeSetup>();
  private unifiedKnowledge = new Map<string, UnifiedKnowledgeStrategyRecord>();
  private confluenceEdges: ConfluenceGraphEdge[] = [];
  private knowledgeTelemetry: KnowledgePostTradeTelemetryRecord[] = [];

  private pgPool: PgPool | null = null;
  private pgInitialized = false;
  private pgInitPromise: Promise<void> | null = null;
  private pendingPgWrites = new Set<Promise<void>>();
  private lastPgError: string | undefined;
  private seeded = false;
  private zeroDataMode = false;

  private constructor() {
    this.hydrateLocalFallbackSync();
  }

  public repopulateInstitutionalCatalogSync(): void {
    this.zeroDataMode = false;
    const docs = buildInstitutionalRuleTreeCatalog();
    for (const d of docs) {
      this.strategies.set(d.id, d);
    }
    const cal = historicalCalibrationEngine.runDeterministicCalibrationSuite();
    for (const rec of cal.records) {
      this.calibratedSubConcepts.set(rec.subConceptId, rec);
    }
    const verifiedSetups = institutionalKnowledgeRepository.listAllVerified();
    for (const setup of verifiedSetups) {
      this.knowledgeRepository.set(setup.setupId, setup);
    }
    this.persistLocalFallbackBestEffort();
  }

  public wipeAllSync(): void {
    this.strategies.clear();
    this.auditLedger = [];
    this.reports = [];
    this.externalMetrics = [];
    this.calibratedSubConcepts.clear();
    this.knowledgeRepository.clear();
    this.unifiedKnowledge.clear();
    this.confluenceEdges = [];
    this.knowledgeTelemetry = [];
    this.seeded = true;
    this.zeroDataMode = true;
    this.persistLocalFallbackBestEffort();
  }

  public async wipeAllAsync(): Promise<void> {
    this.wipeAllSync();
    await this.ensureReady();
    if (this.pgPool) {
      try {
        await this.pgPool.query(`
          TRUNCATE TABLE
            strategy_methodologies,
            strategy_audit_ledger,
            immutable_execution_reports,
            external_data_metrics,
            calibrated_sub_concepts,
            institutional_knowledge_setups,
            unified_knowledge_strategies,
            knowledge_confluence_edges,
            knowledge_post_trade_telemetry
          CASCADE
        `);
      } catch (err: any) {
        this.lastPgError = err?.message || 'PostgreSQL truncate warning';
      }
    }
    this.persistLocalFallbackBestEffort();
  }

  public static getInstance(): PostgresHybridStore {
    if (!PostgresHybridStore.instance) {
      PostgresHybridStore.instance = new PostgresHybridStore();
    }
    return PostgresHybridStore.instance;
  }

  private getDatabaseUrl(): string | undefined {
    const raw =
      process.env.DATABASE_URL ||
      process.env.POSTGRES_URL ||
      process.env.POSTGRES_PRISMA_URL ||
      process.env.POSTGRES_URL_NON_POOLING;
    return raw && raw.trim().length > 0 ? raw.trim() : undefined;
  }

  private trackPgWrite(promise: Promise<unknown>): void {
    const wrapped = promise
      .then(() => undefined)
      .catch((err: any) => {
        this.lastPgError = err?.message || 'PostgreSQL write error';
      })
      .finally(() => {
        this.pendingPgWrites.delete(wrapped);
      });
    this.pendingPgWrites.add(wrapped);
  }

  public async flushPostgresWrites(): Promise<void> {
    if (this.pendingPgWrites.size === 0) return;
    await Promise.allSettled(Array.from(this.pendingPgWrites));
  }

  private hydrateLocalFallbackSync(): void {
    if (this.seeded) return;
    this.seeded = true;

    try {
      const fsMod = getServerModule<typeof import('node:fs')>('node:fs');
      const paths = getFallbackPaths();
      if (fsMod && paths && fsMod.existsSync(paths.file)) {
        const parsed = JSON.parse(fsMod.readFileSync(paths.file, 'utf8')) as PersistedFallbackSnapshot;
        if (typeof parsed.zeroDataMode === 'boolean') {
          this.zeroDataMode = parsed.zeroDataMode;
        }
        if (Array.isArray(parsed.strategies) && parsed.strategies.length > 0) {
          for (const s of parsed.strategies) this.strategies.set(s.id, s);
          this.zeroDataMode = false;
        }
        if (Array.isArray(parsed.auditLedger)) this.auditLedger = parsed.auditLedger;
        if (Array.isArray(parsed.reports)) {
          this.reports = parsed.reports.map((r) => Object.freeze(r));
        }
        if (Array.isArray(parsed.connectors)) {
          for (const c of parsed.connectors) this.connectors.set(c.connectorId, c);
        }
        if (Array.isArray(parsed.externalMetrics)) this.externalMetrics = parsed.externalMetrics;
        if (Array.isArray(parsed.calibratedSubConcepts) && parsed.calibratedSubConcepts.length > 0) {
          for (const sub of parsed.calibratedSubConcepts) {
            this.calibratedSubConcepts.set(sub.subConceptId, sub);
          }
        }
        if (Array.isArray(parsed.knowledgeRepository) && parsed.knowledgeRepository.length > 0) {
          for (const k of parsed.knowledgeRepository) {
            this.knowledgeRepository.set(k.setupId, Object.freeze(k));
          }
        }
        if (Array.isArray(parsed.unifiedKnowledge) && parsed.unifiedKnowledge.length > 0) {
          for (const u of parsed.unifiedKnowledge) {
            this.unifiedKnowledge.set(u.unifiedId, u);
          }
        }
        if (Array.isArray(parsed.confluenceEdges)) {
          this.confluenceEdges = parsed.confluenceEdges;
        }
        if (Array.isArray(parsed.knowledgeTelemetry)) {
          this.knowledgeTelemetry = parsed.knowledgeTelemetry;
        }
      }
    } catch {
      // Ignore read issues on serverless/ephemeral storage
    }
    if (!this.zeroDataMode && (this.strategies.size === 0 || this.knowledgeRepository.size === 0)) {
      if (this.strategies.size === 0) {
        const docs = buildInstitutionalRuleTreeCatalog();
        for (const d of docs) {
          this.strategies.set(d.id, d);
        }
        const cal = historicalCalibrationEngine.runDeterministicCalibrationSuite();
        for (const rec of cal.records) {
          this.calibratedSubConcepts.set(rec.subConceptId, rec);
        }
      }
      if (this.knowledgeRepository.size === 0) {
        const verifiedSetups = institutionalKnowledgeRepository.listAllVerified();
        for (const setup of verifiedSetups) {
          this.knowledgeRepository.set(setup.setupId, setup);
        }
      }
    }
  }

  private persistLocalFallbackBestEffort(): void {
    if (typeof window !== 'undefined' || process.env.VERCEL === '1') return;
    try {
      const fsMod = getServerModule<typeof import('node:fs')>('node:fs');
      const paths = getFallbackPaths();
      if (!fsMod || !paths) return;
      if (!fsMod.existsSync(paths.dir)) {
        fsMod.mkdirSync(paths.dir, { recursive: true });
      }
      const snapshot: PersistedFallbackSnapshot = {
        zeroDataMode: this.zeroDataMode,
        wipedAt: this.zeroDataMode ? new Date().toISOString() : undefined,
        strategies: Array.from(this.strategies.values()),
        auditLedger: this.auditLedger.slice(0, 400),
        reports: this.reports.slice(0, 250),
        connectors: Array.from(this.connectors.values()),
        externalMetrics: this.externalMetrics.slice(0, 400),
        calibratedSubConcepts: Array.from(this.calibratedSubConcepts.values()),
        knowledgeRepository: Array.from(this.knowledgeRepository.values()),
        unifiedKnowledge: Array.from(this.unifiedKnowledge.values()).slice(0, 600),
        confluenceEdges: this.confluenceEdges.slice(0, 400),
        knowledgeTelemetry: this.knowledgeTelemetry.slice(0, 500),
      };
      fsMod.writeFileSync(paths.file, JSON.stringify(snapshot, null, 2), 'utf8');
    } catch {
      // Safe no-op on read-only FS
    }
  }

  public async ensureReady(): Promise<void> {
    this.hydrateLocalFallbackSync();
    const dbUrl = this.getDatabaseUrl();
    if (!dbUrl) return;
    if (this.pgInitialized && this.pgPool) return;
    if (this.pgInitPromise) return this.pgInitPromise;

    this.pgInitPromise = (async () => {
      try {
        let pool = globalThis.__qriPgPool ?? null;
        if (!pool) {
          const pgMod = getServerModule<any>('pg');
          const PoolCtor = pgMod?.Pool || pgMod?.default?.Pool;
          if (!PoolCtor) {
            throw new Error('pg Pool constructor unavailable');
          }
          const requiresSsl =
            dbUrl.includes('sslmode=require') ||
            dbUrl.includes('neon.tech') ||
            dbUrl.includes('supabase') ||
            dbUrl.includes('vercel-storage') ||
            dbUrl.includes('rds.amazonaws.com') ||
            process.env.PGSSLMODE === 'require';

          pool = new PoolCtor({
            connectionString: dbUrl,
            max: process.env.VERCEL === '1' ? 5 : 8,
            idleTimeoutMillis: 15000,
            connectionTimeoutMillis: 5000,
            ssl: requiresSsl ? { rejectUnauthorized: false } : undefined,
          }) as PgPool;
          globalThis.__qriPgPool = pool;
        }

        if (!globalThis.__qriPgSchemaMigrated) {
          let ddl = HYBRID_STRATEGY_SCHEMA_SQL;
          const fsMod = getServerModule<typeof import('node:fs')>('node:fs');
          const pathMod = getServerModule<typeof import('node:path')>('node:path');
          if (fsMod && pathMod) {
            const migrationPath = pathMod.join(
              process.cwd(),
              'lib',
              'db',
              'migrations',
              '001_hybrid_strategy_architecture.sql'
            );
            if (fsMod.existsSync(migrationPath)) {
              ddl = fsMod.readFileSync(migrationPath, 'utf8');
            }
          }
          await pool.query(ddl);
          globalThis.__qriPgSchemaMigrated = true;
        }

        this.pgPool = pool;
        this.pgInitialized = true;
        this.lastPgError = undefined;
        await this.syncFromPostgres();
      } catch (err: any) {
        this.lastPgError = err?.message || 'PostgreSQL connection unavailable; using JSONB fallback store';
        this.pgPool = null;
        this.pgInitialized = false;
      } finally {
        this.pgInitPromise = null;
      }
    })();

    return this.pgInitPromise;
  }

  private async seedStrategyIfMissingInPostgres(doc: StrategyMethodologyDocument): Promise<void> {
    if (!this.pgPool) return;
    await this.pgPool.query(
      `INSERT INTO strategy_methodologies (
        id, slug, name, framework_family, adapter_key, status, tier,
        win_rate, profit_factor, max_drawdown_pct, profit_to_drawdown_ratio,
        sharpe_ratio, min_risk_reward, credibility_score, sample_size,
        replaced_by_id, prune_reason, rule_tree, parameter_library,
        risk_boundaries, confluence_weights, telemetry_metrics, created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11,
        $12, $13, $14, $15,
        $16, $17, $18::jsonb, $19::jsonb,
        $20::jsonb, $21::jsonb, $22::jsonb, $23::timestamptz, $24::timestamptz
      )
      ON CONFLICT (id) DO NOTHING`,
      [
        doc.id,
        doc.slug,
        doc.name,
        doc.frameworkFamily,
        doc.adapterKey,
        doc.status,
        doc.tier,
        doc.winRate,
        doc.profitFactor,
        doc.maxDrawdownPct,
        doc.profitToDrawdownRatio,
        doc.sharpeRatio,
        doc.minRiskReward,
        doc.credibilityScore,
        doc.sampleSize,
        doc.replacedById ?? null,
        doc.pruneReason ?? null,
        JSON.stringify(doc.ruleTree),
        JSON.stringify(doc.parameterLibrary),
        JSON.stringify(doc.riskBoundaries),
        JSON.stringify(doc.confluenceWeights),
        JSON.stringify(doc.telemetryMetrics),
        doc.createdAt,
        doc.updatedAt,
      ]
    );
  }

  private async upsertStrategyToPostgres(doc: StrategyMethodologyDocument): Promise<void> {
    if (!this.pgPool) return;
    await this.pgPool.query(
      `INSERT INTO strategy_methodologies (
        id, slug, name, framework_family, adapter_key, status, tier,
        win_rate, profit_factor, max_drawdown_pct, profit_to_drawdown_ratio,
        sharpe_ratio, min_risk_reward, credibility_score, sample_size,
        replaced_by_id, prune_reason, rule_tree, parameter_library,
        risk_boundaries, confluence_weights, telemetry_metrics, created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11,
        $12, $13, $14, $15,
        $16, $17, $18::jsonb, $19::jsonb,
        $20::jsonb, $21::jsonb, $22::jsonb, $23::timestamptz, $24::timestamptz
      )
      ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        framework_family = EXCLUDED.framework_family,
        adapter_key = EXCLUDED.adapter_key,
        status = EXCLUDED.status,
        tier = EXCLUDED.tier,
        win_rate = EXCLUDED.win_rate,
        profit_factor = EXCLUDED.profit_factor,
        max_drawdown_pct = EXCLUDED.max_drawdown_pct,
        profit_to_drawdown_ratio = EXCLUDED.profit_to_drawdown_ratio,
        sharpe_ratio = EXCLUDED.sharpe_ratio,
        min_risk_reward = EXCLUDED.min_risk_reward,
        credibility_score = EXCLUDED.credibility_score,
        sample_size = EXCLUDED.sample_size,
        replaced_by_id = EXCLUDED.replaced_by_id,
        prune_reason = EXCLUDED.prune_reason,
        rule_tree = EXCLUDED.rule_tree,
        parameter_library = EXCLUDED.parameter_library,
        risk_boundaries = EXCLUDED.risk_boundaries,
        confluence_weights = EXCLUDED.confluence_weights,
        telemetry_metrics = EXCLUDED.telemetry_metrics,
        updated_at = NOW()`,
      [
        doc.id,
        doc.slug,
        doc.name,
        doc.frameworkFamily,
        doc.adapterKey,
        doc.status,
        doc.tier,
        doc.winRate,
        doc.profitFactor,
        doc.maxDrawdownPct,
        doc.profitToDrawdownRatio,
        doc.sharpeRatio,
        doc.minRiskReward,
        doc.credibilityScore,
        doc.sampleSize,
        doc.replacedById ?? null,
        doc.pruneReason ?? null,
        JSON.stringify(doc.ruleTree),
        JSON.stringify(doc.parameterLibrary),
        JSON.stringify(doc.riskBoundaries),
        JSON.stringify(doc.confluenceWeights),
        JSON.stringify(doc.telemetryMetrics),
        doc.createdAt,
        doc.updatedAt,
      ]
    );
  }

  private async seedSubConceptIfMissingInPostgres(rec: SubConceptCalibrationRecord): Promise<void> {
    if (!this.pgPool) return;
    await this.pgPool.query(
      `INSERT INTO calibrated_sub_concepts (
        sub_concept_id, methodology_id, name, category_tag, is_legacy_heuristic,
        calibration_status, purge_reason, sample_size, wins_count, losses_count,
        win_rate_pct, expectancy_r, profit_factor, max_drawdown_pct, premature_sl_rate_pct,
        calibrated_sl_atr_buffer, calibrated_tp_rr, confluence_sequence, backtest_telemetry, calibrated_at
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19::jsonb,$20::timestamptz
      )
      ON CONFLICT (sub_concept_id) DO NOTHING`,
      [
        rec.subConceptId,
        rec.methodologyId,
        rec.name,
        rec.categoryTag,
        rec.isLegacyHeuristic,
        rec.calibrationStatus,
        rec.purgeReason ?? null,
        rec.sampleSize,
        rec.winsCount,
        rec.lossesCount,
        rec.winRatePct,
        rec.expectancyR,
        rec.profitFactor,
        rec.maxDrawdownPct,
        rec.prematureSlRatePct,
        rec.calibratedSlAtrBuffer,
        rec.calibratedTpRr,
        JSON.stringify(rec.confluenceSequence),
        JSON.stringify({
          assetsEvaluated: rec.assetsEvaluated,
          timeframesEvaluated: rec.timeframesEvaluated,
          dataSourceMode: rec.dataSourceMode,
        }),
        rec.calibratedAt,
      ]
    );
  }

  private async upsertSubConceptToPostgres(rec: SubConceptCalibrationRecord): Promise<void> {
    if (!this.pgPool) return;
    await this.pgPool.query(
      `INSERT INTO calibrated_sub_concepts (
        sub_concept_id, methodology_id, name, category_tag, is_legacy_heuristic,
        calibration_status, purge_reason, sample_size, wins_count, losses_count,
        win_rate_pct, expectancy_r, profit_factor, max_drawdown_pct, premature_sl_rate_pct,
        calibrated_sl_atr_buffer, calibrated_tp_rr, confluence_sequence, backtest_telemetry, calibrated_at
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19::jsonb,$20::timestamptz
      )
      ON CONFLICT (sub_concept_id) DO UPDATE SET
        calibration_status = EXCLUDED.calibration_status,
        purge_reason = EXCLUDED.purge_reason,
        sample_size = EXCLUDED.sample_size,
        wins_count = EXCLUDED.wins_count,
        losses_count = EXCLUDED.losses_count,
        win_rate_pct = EXCLUDED.win_rate_pct,
        expectancy_r = EXCLUDED.expectancy_r,
        profit_factor = EXCLUDED.profit_factor,
        max_drawdown_pct = EXCLUDED.max_drawdown_pct,
        premature_sl_rate_pct = EXCLUDED.premature_sl_rate_pct,
        calibrated_sl_atr_buffer = EXCLUDED.calibrated_sl_atr_buffer,
        calibrated_tp_rr = EXCLUDED.calibrated_tp_rr,
        confluence_sequence = EXCLUDED.confluence_sequence,
        backtest_telemetry = EXCLUDED.backtest_telemetry,
        calibrated_at = NOW()`,
      [
        rec.subConceptId,
        rec.methodologyId,
        rec.name,
        rec.categoryTag,
        rec.isLegacyHeuristic,
        rec.calibrationStatus,
        rec.purgeReason ?? null,
        rec.sampleSize,
        rec.winsCount,
        rec.lossesCount,
        rec.winRatePct,
        rec.expectancyR,
        rec.profitFactor,
        rec.maxDrawdownPct,
        rec.prematureSlRatePct,
        rec.calibratedSlAtrBuffer,
        rec.calibratedTpRr,
        JSON.stringify(rec.confluenceSequence),
        JSON.stringify({
          assetsEvaluated: rec.assetsEvaluated,
          timeframesEvaluated: rec.timeframesEvaluated,
          dataSourceMode: rec.dataSourceMode,
        }),
        rec.calibratedAt,
      ]
    );
  }

  private async seedKnowledgeSetupIfMissingInPostgres(setup: FrozenKnowledgeSetup): Promise<void> {
    if (!this.pgPool) return;
    await this.pgPool.query(
      `INSERT INTO institutional_knowledge_repository (
        setup_id, version, methodology_id, archetype_name, category_tag, status,
        session_filter, liquidity_condition, structural_prerequisites, parameters_jsonb,
        invalidation_rule, benchmarks_jsonb, compiled_at
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11::jsonb,$12::jsonb,$13::timestamptz
      )
      ON CONFLICT (setup_id) DO NOTHING`,
      [
        setup.setupId,
        setup.version,
        setup.methodologyId,
        setup.archetypeName,
        setup.categoryTag,
        setup.status,
        setup.sessionFilter,
        setup.liquidityCondition,
        JSON.stringify(setup.structuralPrerequisites),
        JSON.stringify({
          detectorKind: setup.detectorKind,
          params: setup.params,
          purgeReason: setup.purgeReason,
        }),
        JSON.stringify(setup.invalidationRule),
        JSON.stringify(setup.benchmarks),
        setup.compiledAt,
      ]
    );
  }

  private async upsertKnowledgeSetupToPostgres(setup: FrozenKnowledgeSetup): Promise<void> {
    if (!this.pgPool) return;
    await this.pgPool.query(
      `INSERT INTO institutional_knowledge_repository (
        setup_id, version, methodology_id, archetype_name, category_tag, status,
        session_filter, liquidity_condition, structural_prerequisites, parameters_jsonb,
        invalidation_rule, benchmarks_jsonb, compiled_at
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11::jsonb,$12::jsonb,$13::timestamptz
      )
      ON CONFLICT (setup_id) DO UPDATE SET
        version = EXCLUDED.version,
        status = EXCLUDED.status,
        session_filter = EXCLUDED.session_filter,
        liquidity_condition = EXCLUDED.liquidity_condition,
        structural_prerequisites = EXCLUDED.structural_prerequisites,
        parameters_jsonb = EXCLUDED.parameters_jsonb,
        invalidation_rule = EXCLUDED.invalidation_rule,
        benchmarks_jsonb = EXCLUDED.benchmarks_jsonb,
        compiled_at = NOW()`,
      [
        setup.setupId,
        setup.version,
        setup.methodologyId,
        setup.archetypeName,
        setup.categoryTag,
        setup.status,
        setup.sessionFilter,
        setup.liquidityCondition,
        JSON.stringify(setup.structuralPrerequisites),
        JSON.stringify({
          detectorKind: setup.detectorKind,
          params: setup.params,
          purgeReason: setup.purgeReason,
        }),
        JSON.stringify(setup.invalidationRule),
        JSON.stringify(setup.benchmarks),
        setup.compiledAt,
      ]
    );
  }

  private async syncFromPostgres(): Promise<void> {
    if (!this.pgPool) return;
    const [stratRes, auditRes, reportRes, connRes, metricRes, subRes, knowledgeRes] = await Promise.all([
      this.pgPool.query('SELECT * FROM strategy_methodologies ORDER BY profit_factor DESC'),
      this.pgPool.query('SELECT * FROM strategy_audit_ledger ORDER BY audited_at DESC LIMIT 300'),
      this.pgPool.query('SELECT * FROM immutable_execution_reports ORDER BY created_at DESC LIMIT 200'),
      this.pgPool.query('SELECT * FROM external_data_connectors ORDER BY created_at ASC'),
      this.pgPool.query(
        `SELECT m.*, c.provider_name
         FROM normalized_external_metrics m
         LEFT JOIN external_data_connectors c ON c.connector_id = m.connector_id
         ORDER BY m.ingested_at DESC
         LIMIT 300`
      ),
      this.pgPool.query('SELECT * FROM calibrated_sub_concepts ORDER BY expectancy_r DESC'),
      this.pgPool.query('SELECT * FROM institutional_knowledge_repository ORDER BY methodology_id ASC, setup_id ASC'),
    ]);

    for (const row of stratRes.rows) {
      this.strategies.set(row.id, {
        id: row.id,
        slug: row.slug,
        name: row.name,
        frameworkFamily: row.framework_family,
        adapterKey: row.adapter_key,
        status: row.status,
        tier: row.tier,
        winRate: Number(row.win_rate),
        profitFactor: Number(row.profit_factor),
        maxDrawdownPct: Number(row.max_drawdown_pct),
        profitToDrawdownRatio: Number(row.profit_to_drawdown_ratio),
        sharpeRatio: Number(row.sharpe_ratio),
        minRiskReward: Number(row.min_risk_reward),
        credibilityScore: Number(row.credibility_score),
        sampleSize: Number(row.sample_size),
        replacedById: row.replaced_by_id ?? undefined,
        pruneReason: row.prune_reason ?? undefined,
        ruleTree: row.rule_tree,
        parameterLibrary: row.parameter_library,
        riskBoundaries: row.risk_boundaries,
        confluenceWeights: row.confluence_weights,
        telemetryMetrics: row.telemetry_metrics,
        createdAt: new Date(row.created_at).toISOString(),
        updatedAt: new Date(row.updated_at).toISOString(),
      });
    }

    if (auditRes.rows.length > 0) {
      const dbAudits: StrategyAuditRecord[] = auditRes.rows.map((row: any) => ({
        auditId: row.audit_id,
        strategyId: row.strategy_id,
        action: row.action,
        winRate: Number(row.win_rate ?? 0),
        profitFactor: Number(row.profit_factor ?? 0),
        maxDrawdownPct: Number(row.max_drawdown_pct ?? 0),
        profitToDrawdownRatio: Number(row.profit_to_drawdown_ratio ?? 0),
        replacementStrategyId: row.replacement_strategy_id ?? undefined,
        reason: row.reason,
        profitabilitySnapshot: row.profitability_snapshot || {},
        auditedAt: new Date(row.audited_at).toISOString(),
      }));
      const seenAuditIds = new Set(dbAudits.map((a) => a.auditId));
      this.auditLedger = [
        ...dbAudits,
        ...this.auditLedger.filter((a) => !seenAuditIds.has(a.auditId)),
      ].slice(0, 500);
    }

    if (reportRes.rows.length > 0) {
      const dbReports: ImmutableExecutionReport[] = reportRes.rows.map((row: any) => {
        const stratName = this.strategies.get(row.strategy_id)?.name || row.strategy_id;
        return Object.freeze({
          reportId: row.report_id,
          sequenceNumber: Number(row.sequence_number || 0),
          reportHash: row.report_hash,
          createdAtIso: new Date(row.created_at).toISOString(),
          timestamp: new Date(row.created_at).getTime(),
          symbol: row.symbol,
          timeframe: row.timeframe,
          executionMode: row.execution_mode,
          strategyId: row.strategy_id,
          strategyName: stratName,
          adapterKey: row.adapter_key,
          direction: row.direction,
          grade: row.grade,
          status: row.status,
          entryPrice: Number(row.entry_price),
          stopLoss: Number(row.stop_loss),
          takeProfit: Number(row.take_profit),
          structuralStopLots: Number(row.structural_stop_lots),
          riskAmountUsd: 1000,
          riskPercent: 1,
          projectedProfitUsd: Number((1000 * Number(row.risk_reward_ratio || 3)).toFixed(2)),
          projectedMaxDrawdownPct: 1.5,
          riskRewardRatio: Number(row.risk_reward_ratio),
          profitToDrawdownRatio: Number(row.profit_to_drawdown_ratio),
          targetHorizonBars: 24,
          winProbability: Number(row.win_probability),
          confluenceScore: Number(row.confluence_score),
          rejectionReasons: Object.freeze(Array.isArray(row.rejection_reasons) ? row.rejection_reasons : []),
          analyticalJustification: row.analytical_justification,
          ruleTreeTrace: row.rule_tree_trace,
          marketSnapshot: row.market_snapshot,
          propagationReceipts: Object.freeze(Array.isArray(row.propagation_receipts) ? row.propagation_receipts : []),
        });
      });
      const seenReportIds = new Set(dbReports.map((r) => r.reportId));
      this.reports = [
        ...dbReports,
        ...this.reports.filter((r) => !seenReportIds.has(r.reportId)),
      ].slice(0, 300);
    }

    for (const row of connRes.rows) {
      this.connectors.set(row.connector_id, {
        connectorId: row.connector_id,
        providerName: row.provider_name,
        category: row.category,
        authType: row.auth_type,
        endpointTemplate: row.endpoint_template,
        enabled: Boolean(row.enabled),
        permissionScope: row.permission_scope,
        allowedDomains: row.allowed_domains,
        credentialEnvVar: row.credential_env_var ?? undefined,
        headerName: row.header_name ?? undefined,
        queryParamName: row.query_param_name ?? undefined,
        fieldMapping: row.field_mapping,
        healthStatus: row.health_status,
        lastSyncAt: row.last_sync_at ? new Date(row.last_sync_at).toISOString() : undefined,
        createdAt: new Date(row.created_at).toISOString(),
      });
    }

    if (metricRes.rows.length > 0) {
      const dbMetrics: NormalizedExternalMetric[] = metricRes.rows.map((row: any) => ({
        metricId: row.metric_id,
        connectorId: row.connector_id,
        providerName: row.provider_name || row.connector_id,
        symbol: row.symbol,
        metricType: row.metric_type,
        normalizedScore: Number(row.normalized_score),
        credibilityWeight: Number(row.credibility_weight),
        normalizedPayload: row.normalized_payload || {},
        ingestedAt: new Date(row.ingested_at).toISOString(),
      }));
      const seenIds = new Set(dbMetrics.map((m) => m.metricId));
      this.externalMetrics = [
        ...dbMetrics,
        ...this.externalMetrics.filter((m) => !seenIds.has(m.metricId)),
      ].slice(0, 500);
    }

    for (const row of subRes.rows) {
      const bt = row.backtest_telemetry || {};
      this.calibratedSubConcepts.set(row.sub_concept_id, {
        subConceptId: row.sub_concept_id,
        methodologyId: row.methodology_id,
        name: row.name,
        categoryTag: row.category_tag,
        isLegacyHeuristic: Boolean(row.is_legacy_heuristic),
        calibrationStatus: row.calibration_status,
        purgeReason: row.purge_reason ?? undefined,
        sampleSize: Number(row.sample_size),
        winsCount: Number(row.wins_count),
        lossesCount: Number(row.losses_count),
        winRatePct: Number(row.win_rate_pct),
        expectancyR: Number(row.expectancy_r),
        profitFactor: Number(row.profit_factor),
        maxDrawdownPct: Number(row.max_drawdown_pct),
        prematureSlRatePct: Number(row.premature_sl_rate_pct),
        calibratedSlAtrBuffer: Number(row.calibrated_sl_atr_buffer),
        calibratedTpRr: Number(row.calibrated_tp_rr),
        confluenceSequence: Array.isArray(row.confluence_sequence) ? row.confluence_sequence : [],
        assetsEvaluated: Array.isArray(bt.assetsEvaluated) ? bt.assetsEvaluated : [],
        timeframesEvaluated: Array.isArray(bt.timeframesEvaluated) ? bt.timeframesEvaluated : [],
        dataSourceMode: bt.dataSourceMode || 'HISTORICAL_TICK_OHLCV_SIMULATION',
        calibratedAt: new Date(row.calibrated_at).toISOString(),
      });
    }

    for (const row of knowledgeRes.rows) {
      const pJson = row.parameters_jsonb || {};
      const existingMem = institutionalKnowledgeRepository.getSetupById(row.setup_id);
      const frozenSetup: FrozenKnowledgeSetup = Object.freeze({
        setupId: row.setup_id,
        version: row.version,
        methodologyId: row.methodology_id,
        archetypeName: row.archetype_name,
        categoryTag: row.category_tag,
        detectorKind: pJson.detectorKind || existingMem?.detectorKind || 'BOS_SHIFT',
        sessionFilter: row.session_filter,
        liquidityCondition: row.liquidity_condition,
        structuralPrerequisites: Array.isArray(row.structural_prerequisites) ? row.structural_prerequisites : [],
        params: pJson.params || existingMem?.params || {
          minBodyAtr: 0.45,
          minVolMult: 1.15,
          slAtrBuffer: 1.25,
          targetRr: 2.8,
          maxEmaExtensionAtr: 2.2,
        },
        invalidationRule: row.invalidation_rule,
        status: row.status,
        purgeReason: pJson.purgeReason ?? undefined,
        benchmarks: row.benchmarks_jsonb,
        compiledAt: new Date(row.compiled_at).toISOString(),
      });
      this.knowledgeRepository.set(row.setup_id, frozenSetup);
    }
  }

  // -------------------------------------------------------------------------
  // Synchronous & Async Strategy Methodology CRUD + JSONB Containment Querying
  // -------------------------------------------------------------------------
  public listStrategiesSync(filters?: {
    status?: StrategyLifecycleStatus;
    frameworkFamily?: StrategyFrameworkFamily;
    parameterContains?: Record<string, unknown>;
  }): StrategyMethodologyDocument[] {
    this.hydrateLocalFallbackSync();
    let list = Array.from(this.strategies.values());
    if (filters?.status) list = list.filter((s) => s.status === filters.status);
    if (filters?.frameworkFamily) list = list.filter((s) => s.frameworkFamily === filters.frameworkFamily);
    if (filters?.parameterContains) {
      list = list.filter((s) => matchesJsonbContainment(s.parameterLibrary, filters.parameterContains!));
    }
    return list.sort((a, b) => b.profitFactor - a.profitFactor);
  }

  public async queryStrategiesJsonb(filters?: {
    status?: StrategyLifecycleStatus;
    frameworkFamily?: StrategyFrameworkFamily;
    parameterContains?: Record<string, unknown>;
  }): Promise<StrategyMethodologyDocument[]> {
    await this.ensureReady();
    if (this.pgPool) {
      try {
        const clauses: string[] = [];
        const params: unknown[] = [];
        if (filters?.status) {
          params.push(filters.status);
          clauses.push(`status = $${params.length}`);
        }
        if (filters?.frameworkFamily) {
          params.push(filters.frameworkFamily);
          clauses.push(`framework_family = $${params.length}`);
        }
        if (filters?.parameterContains) {
          params.push(JSON.stringify(filters.parameterContains));
          clauses.push(`parameter_library @> $${params.length}::jsonb`);
        }
        const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
        const res = await this.pgPool.query(
          `SELECT * FROM strategy_methodologies ${whereSql} ORDER BY profit_factor DESC`,
          params
        );
        return res.rows.map((row: any) => ({
          id: row.id,
          slug: row.slug,
          name: row.name,
          frameworkFamily: row.framework_family,
          adapterKey: row.adapter_key,
          status: row.status,
          tier: row.tier,
          winRate: Number(row.win_rate),
          profitFactor: Number(row.profit_factor),
          maxDrawdownPct: Number(row.max_drawdown_pct),
          profitToDrawdownRatio: Number(row.profit_to_drawdown_ratio),
          sharpeRatio: Number(row.sharpe_ratio),
          minRiskReward: Number(row.min_risk_reward),
          credibilityScore: Number(row.credibility_score),
          sampleSize: Number(row.sample_size),
          replacedById: row.replaced_by_id ?? undefined,
          pruneReason: row.prune_reason ?? undefined,
          ruleTree: row.rule_tree,
          parameterLibrary: row.parameter_library,
          riskBoundaries: row.risk_boundaries,
          confluenceWeights: row.confluence_weights,
          telemetryMetrics: row.telemetry_metrics,
          createdAt: new Date(row.created_at).toISOString(),
          updatedAt: new Date(row.updated_at).toISOString(),
        }));
      } catch (err: any) {
        this.lastPgError = err?.message;
      }
    }
    return this.listStrategiesSync(filters);
  }

  public getStrategyByIdSync(id: string): StrategyMethodologyDocument | undefined {
    this.hydrateLocalFallbackSync();
    return this.strategies.get(id);
  }

  public upsertStrategySync(doc: StrategyMethodologyDocument): StrategyMethodologyDocument {
    this.hydrateLocalFallbackSync();
    const updated: StrategyMethodologyDocument = {
      ...doc,
      updatedAt: new Date().toISOString(),
    };
    this.strategies.set(updated.id, updated);
    this.persistLocalFallbackBestEffort();
    if (this.pgPool) {
      this.trackPgWrite(this.upsertStrategyToPostgres(updated));
    }
    return updated;
  }

  public async upsertStrategy(doc: StrategyMethodologyDocument): Promise<StrategyMethodologyDocument> {
    await this.ensureReady();
    const saved = this.upsertStrategySync(doc);
    if (this.pgPool) {
      await this.upsertStrategyToPostgres(saved);
    }
    return saved;
  }

  // -------------------------------------------------------------------------
  // Audit Ledger (Strategy Pruning & Replacement History)
  // -------------------------------------------------------------------------
  public appendAuditRecordSync(record: StrategyAuditRecord): void {
    this.hydrateLocalFallbackSync();
    this.auditLedger.unshift(record);
    if (this.auditLedger.length > 500) this.auditLedger.length = 500;
    this.persistLocalFallbackBestEffort();
    if (this.pgPool) {
      this.trackPgWrite(
        this.pgPool.query(
          `INSERT INTO strategy_audit_ledger (
            audit_id, strategy_id, action, win_rate, profit_factor,
            max_drawdown_pct, profit_to_drawdown_ratio, replacement_strategy_id,
            reason, profitability_snapshot, audited_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::timestamptz)
          ON CONFLICT (audit_id) DO NOTHING`,
          [
            record.auditId,
            record.strategyId,
            record.action,
            record.winRate,
            record.profitFactor,
            record.maxDrawdownPct,
            record.profitToDrawdownRatio,
            record.replacementStrategyId ?? null,
            record.reason,
            JSON.stringify(record.profitabilitySnapshot),
            record.auditedAt,
          ]
        )
      );
    }
  }

  public getAuditLedgerSync(limit = 50): StrategyAuditRecord[] {
    this.hydrateLocalFallbackSync();
    return this.auditLedger.slice(0, limit);
  }

  // -------------------------------------------------------------------------
  // Append-Only Immutable Execution Reports
  // -------------------------------------------------------------------------
  public appendImmutableReportSync(report: ImmutableExecutionReport): ImmutableExecutionReport {
    this.hydrateLocalFallbackSync();
    const frozen = Object.freeze({
      ...report,
      rejectionReasons: Object.freeze([...report.rejectionReasons]),
      propagationReceipts: Object.freeze([...report.propagationReceipts]),
    });
    if (!this.reports.some((r) => r.reportId === frozen.reportId || r.reportHash === frozen.reportHash)) {
      this.reports.unshift(frozen);
      if (this.reports.length > 300) this.reports.length = 300;
      this.persistLocalFallbackBestEffort();
    }

    if (this.pgPool) {
      this.trackPgWrite(
        this.pgPool.query(
          `INSERT INTO immutable_execution_reports (
            report_id, report_hash, symbol, timeframe, execution_mode,
            strategy_id, adapter_key, direction, grade, status,
            entry_price, stop_loss, take_profit, structural_stop_lots,
            risk_reward_ratio, profit_to_drawdown_ratio, win_probability, confluence_score,
            rejection_reasons, analytical_justification, rule_tree_trace,
            market_snapshot, propagation_receipts, created_at
          ) VALUES (
            $1,$2,$3,$4,$5,
            $6,$7,$8,$9,$10,
            $11,$12,$13,$14,
            $15,$16,$17,$18,
            $19::jsonb,$20::jsonb,$21::jsonb,
            $22::jsonb,$23::jsonb,$24::timestamptz
          ) ON CONFLICT (report_id) DO NOTHING`,
          [
            frozen.reportId,
            frozen.reportHash,
            frozen.symbol,
            frozen.timeframe,
            frozen.executionMode,
            frozen.strategyId,
            frozen.adapterKey,
            frozen.direction,
            frozen.grade,
            frozen.status,
            frozen.entryPrice,
            frozen.stopLoss,
            frozen.takeProfit,
            frozen.structuralStopLots,
            frozen.riskRewardRatio,
            frozen.profitToDrawdownRatio,
            frozen.winProbability,
            frozen.confluenceScore,
            JSON.stringify(frozen.rejectionReasons),
            JSON.stringify(frozen.analyticalJustification),
            JSON.stringify(frozen.ruleTreeTrace),
            JSON.stringify(frozen.marketSnapshot),
            JSON.stringify(frozen.propagationReceipts),
            frozen.createdAtIso,
          ]
        )
      );
    }
    return frozen;
  }

  public getImmutableReportsSync(symbol?: string, limit = 30): ImmutableExecutionReport[] {
    this.hydrateLocalFallbackSync();
    const filtered = symbol ? this.reports.filter((r) => r.symbol === symbol) : this.reports;
    return filtered.slice(0, limit);
  }

  public async queryImmutableReportsJsonb(filters?: {
    symbol?: string;
    status?: ImmutableExecutionReport['status'];
    justificationContains?: Record<string, unknown>;
    limit?: number;
  }): Promise<ImmutableExecutionReport[]> {
    await this.ensureReady();
    const limit = Math.min(200, Math.max(1, filters?.limit ?? 30));
    if (this.pgPool) {
      try {
        const clauses: string[] = [];
        const params: unknown[] = [];
        if (filters?.symbol) {
          params.push(filters.symbol);
          clauses.push(`symbol = $${params.length}`);
        }
        if (filters?.status) {
          params.push(filters.status);
          clauses.push(`status = $${params.length}`);
        }
        if (filters?.justificationContains) {
          params.push(JSON.stringify(filters.justificationContains));
          clauses.push(`analytical_justification @> $${params.length}::jsonb`);
        }
        params.push(limit);
        const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
        const res = await this.pgPool.query(
          `SELECT * FROM immutable_execution_reports ${whereSql} ORDER BY created_at DESC LIMIT $${params.length}`,
          params
        );
        return res.rows.map((row: any) =>
          Object.freeze({
            reportId: row.report_id,
            sequenceNumber: Number(row.sequence_number || 0),
            reportHash: row.report_hash,
            createdAtIso: new Date(row.created_at).toISOString(),
            timestamp: new Date(row.created_at).getTime(),
            symbol: row.symbol,
            timeframe: row.timeframe,
            executionMode: row.execution_mode,
            strategyId: row.strategy_id,
            strategyName: this.strategies.get(row.strategy_id)?.name || row.strategy_id,
            adapterKey: row.adapter_key,
            direction: row.direction,
            grade: row.grade,
            status: row.status,
            entryPrice: Number(row.entry_price),
            stopLoss: Number(row.stop_loss),
            takeProfit: Number(row.take_profit),
            structuralStopLots: Number(row.structural_stop_lots),
            riskAmountUsd: 1000,
            riskPercent: 1,
            projectedProfitUsd: Number((1000 * Number(row.risk_reward_ratio || 3)).toFixed(2)),
            projectedMaxDrawdownPct: 1.5,
            riskRewardRatio: Number(row.risk_reward_ratio),
            profitToDrawdownRatio: Number(row.profit_to_drawdown_ratio),
            targetHorizonBars: 24,
            winProbability: Number(row.win_probability),
            confluenceScore: Number(row.confluence_score),
            rejectionReasons: Object.freeze(Array.isArray(row.rejection_reasons) ? row.rejection_reasons : []),
            analyticalJustification: row.analytical_justification,
            ruleTreeTrace: row.rule_tree_trace,
            marketSnapshot: row.market_snapshot,
            propagationReceipts: Object.freeze(Array.isArray(row.propagation_receipts) ? row.propagation_receipts : []),
          })
        );
      } catch (err: any) {
        this.lastPgError = err?.message;
      }
    }
    let list = this.getImmutableReportsSync(filters?.symbol, 200);
    if (filters?.status) list = list.filter((r) => r.status === filters.status);
    if (filters?.justificationContains) {
      list = list.filter((r) => matchesJsonbContainment(r.analyticalJustification, filters.justificationContains!));
    }
    return list.slice(0, limit);
  }

  // -------------------------------------------------------------------------
  // External Data Connectors & Normalized Metrics
  // -------------------------------------------------------------------------
  public upsertConnectorSync(connector: ExternalConnectorConfig): ExternalConnectorConfig {
    this.hydrateLocalFallbackSync();
    this.connectors.set(connector.connectorId, connector);
    this.persistLocalFallbackBestEffort();
    if (this.pgPool) {
      this.trackPgWrite(
        this.pgPool.query(
          `INSERT INTO external_data_connectors (
            connector_id, provider_name, category, auth_type, endpoint_template,
            enabled, permission_scope, allowed_domains, credential_env_var,
            header_name, query_param_name, field_mapping, health_status, last_sync_at, created_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,$11,$12::jsonb,$13,$14::timestamptz,$15::timestamptz)
          ON CONFLICT (connector_id) DO UPDATE SET
            enabled = EXCLUDED.enabled,
            permission_scope = EXCLUDED.permission_scope,
            allowed_domains = EXCLUDED.allowed_domains,
            health_status = EXCLUDED.health_status,
            last_sync_at = EXCLUDED.last_sync_at`,
          [
            connector.connectorId,
            connector.providerName,
            connector.category,
            connector.authType,
            connector.endpointTemplate,
            connector.enabled,
            JSON.stringify(connector.permissionScope),
            JSON.stringify(connector.allowedDomains),
            connector.credentialEnvVar ?? null,
            connector.headerName ?? null,
            connector.queryParamName ?? null,
            JSON.stringify(connector.fieldMapping),
            connector.healthStatus,
            connector.lastSyncAt ?? null,
            connector.createdAt,
          ]
        )
      );
    }
    return connector;
  }

  public listConnectorsSync(): ExternalConnectorConfig[] {
    this.hydrateLocalFallbackSync();
    return Array.from(this.connectors.values());
  }

  public appendExternalMetricsSync(metrics: NormalizedExternalMetric[]): void {
    this.hydrateLocalFallbackSync();
    if (metrics.length === 0) return;
    this.externalMetrics = [...metrics, ...this.externalMetrics].slice(0, 500);
    this.persistLocalFallbackBestEffort();
    if (this.pgPool) {
      for (const m of metrics) {
        this.trackPgWrite(
          this.pgPool.query(
            `INSERT INTO normalized_external_metrics (
              metric_id, connector_id, symbol, metric_type, normalized_score,
              credibility_weight, normalized_payload, ingested_at
            ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::timestamptz)
            ON CONFLICT (metric_id) DO NOTHING`,
            [
              m.metricId,
              m.connectorId,
              m.symbol,
              m.metricType,
              m.normalizedScore,
              m.credibilityWeight,
              JSON.stringify(m.normalizedPayload),
              m.ingestedAt,
            ]
          )
        );
      }
    }
  }

  public getExternalMetricsSync(symbol?: string, limit = 40): NormalizedExternalMetric[] {
    this.hydrateLocalFallbackSync();
    const list = symbol
      ? this.externalMetrics.filter((m) => m.symbol === symbol || m.symbol === 'GLOBAL')
      : this.externalMetrics;
    return list.slice(0, limit);
  }

  public upsertCalibratedSubConceptsSync(records: SubConceptCalibrationRecord[]): void {
    this.hydrateLocalFallbackSync();
    for (const rec of records) {
      this.calibratedSubConcepts.set(rec.subConceptId, rec);
      if (this.pgPool) {
        this.trackPgWrite(this.upsertSubConceptToPostgres(rec));
      }
    }
    this.persistLocalFallbackBestEffort();
  }

  public listCalibratedSubConceptsSync(filters?: {
    methodologyId?: string;
    status?: 'VERIFIED' | 'PURGED';
  }): SubConceptCalibrationRecord[] {
    this.hydrateLocalFallbackSync();
    let list = Array.from(this.calibratedSubConcepts.values());
    if (filters?.methodologyId) {
      list = list.filter((r) => r.methodologyId === filters.methodologyId);
    }
    if (filters?.status) {
      list = list.filter((r) => r.calibrationStatus === filters.status);
    }
    return list.sort((a, b) => b.expectancyR - a.expectancyR);
  }

  public getVerifiedSubConceptMapSync(): Map<string, SubConceptCalibrationRecord> {
    const verified = this.listCalibratedSubConceptsSync({ status: 'VERIFIED' });
    return new Map(verified.map((r) => [r.subConceptId, r]));
  }

  public getCalibrationAuditSummarySync(): CalibrationAuditSummary {
    const all = this.listCalibratedSubConceptsSync();
    const verified = all.filter((r) => r.calibrationStatus === 'VERIFIED');
    const purged = all.filter((r) => r.calibrationStatus === 'PURGED');
    return {
      totalBenchmarked: all.length,
      verifiedCount: verified.length,
      purgedCount: purged.length,
      minWinRateThresholdPct: CALIBRATION_GATES.MIN_WIN_RATE_PCT,
      minExpectancyR: CALIBRATION_GATES.MIN_EXPECTANCY_R,
      minProfitFactor: CALIBRATION_GATES.MIN_PROFIT_FACTOR,
      maxPrematureSlRatePct: CALIBRATION_GATES.MAX_PREMATURE_SL_RATE_PCT,
      avgVerifiedWinRatePct:
        verified.length > 0
          ? Number((verified.reduce((s, r) => s + r.winRatePct, 0) / verified.length).toFixed(2))
          : 0,
      avgVerifiedExpectancyR:
        verified.length > 0
          ? Number((verified.reduce((s, r) => s + r.expectancyR, 0) / verified.length).toFixed(3))
          : 0,
      avgVerifiedPrematureSlRatePct:
        verified.length > 0
          ? Number((verified.reduce((s, r) => s + r.prematureSlRatePct, 0) / verified.length).toFixed(2))
          : 0,
      purgedModels: purged.map((p) => ({
        subConceptId: p.subConceptId,
        methodologyId: p.methodologyId,
        name: p.name,
        winRatePct: p.winRatePct,
        expectancyR: p.expectancyR,
        prematureSlRatePct: p.prematureSlRatePct,
        purgeReason: p.purgeReason || 'Below minimum statistical threshold',
      })),
      calibratedAt: verified[0]?.calibratedAt || new Date().toISOString(),
    };
  }

  public upsertKnowledgeSetupsSync(setups: FrozenKnowledgeSetup[]): void {
    this.hydrateLocalFallbackSync();
    for (const setup of setups) {
      this.knowledgeRepository.set(setup.setupId, Object.freeze(setup));
      if (this.pgPool) {
        this.trackPgWrite(this.upsertKnowledgeSetupToPostgres(setup));
      }
    }
    this.persistLocalFallbackBestEffort();
  }

  public listKnowledgeSetupsSync(filters?: {
    methodologyId?: string;
    status?: 'VERIFIED' | 'PURGED';
  }): FrozenKnowledgeSetup[] {
    this.hydrateLocalFallbackSync();
    let list = Array.from(this.knowledgeRepository.values());
    if (filters?.methodologyId) {
      list = list.filter((s) => s.methodologyId === filters.methodologyId);
    }
    if (filters?.status) {
      list = list.filter((s) => s.status === filters.status);
    }
    return list;
  }

  public getKnowledgeRepoDiagnosticsSync(): RepositoryDiagnostics {
    return institutionalKnowledgeRepository.getDiagnostics();
  }

  private async upsertUnifiedStrategyToPostgres(record: UnifiedKnowledgeStrategyRecord): Promise<void> {
    if (!this.pgPool) return;
    await this.pgPool.query(
      `INSERT INTO unified_knowledge_strategies (
        unified_id, version, silo_id, name, directional_bias, reconciliation_status,
        baseline_rule_ids, pdf_primitive_ids, provenance_trail, invalidation_criteria,
        statistical_profile, human_summary, jsonb_execution_params, semantic_embedding,
        quarantine_reason, created_at, updated_at
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9::jsonb,$10::jsonb,
        $11::jsonb,$12,$13::jsonb,$14::jsonb,$15,$16::timestamptz,$17::timestamptz
      )
      ON CONFLICT (unified_id) DO UPDATE SET
        version = EXCLUDED.version,
        reconciliation_status = EXCLUDED.reconciliation_status,
        baseline_rule_ids = EXCLUDED.baseline_rule_ids,
        pdf_primitive_ids = EXCLUDED.pdf_primitive_ids,
        statistical_profile = EXCLUDED.statistical_profile,
        jsonb_execution_params = EXCLUDED.jsonb_execution_params,
        quarantine_reason = EXCLUDED.quarantine_reason,
        updated_at = NOW()`,
      [
        record.unifiedId,
        record.version,
        record.siloId,
        record.name,
        record.directionalBias,
        record.reconciliationStatus,
        JSON.stringify(record.baselineRuleIds),
        JSON.stringify(record.pdfPrimitiveIds),
        JSON.stringify(record.provenanceTrail),
        JSON.stringify(record.invalidationCriteria),
        JSON.stringify(record.statisticalProfile),
        record.humanSummary,
        JSON.stringify(record.jsonbExecutionParams),
        JSON.stringify(record.semanticEmbedding),
        record.quarantineReason ?? null,
        record.createdAt,
        record.updatedAt,
      ]
    );
  }

  public upsertUnifiedKnowledgeStrategiesSync(records: UnifiedKnowledgeStrategyRecord[]): void {
    this.hydrateLocalFallbackSync();
    for (const rec of records) {
      this.unifiedKnowledge.set(rec.unifiedId, rec);
      if (this.pgPool) {
        this.trackPgWrite(this.upsertUnifiedStrategyToPostgres(rec));
      }
    }
    this.persistLocalFallbackBestEffort();
  }

  public listUnifiedKnowledgeStrategiesSync(filters?: {
    siloId?: KnowledgeSiloId;
    includeQuarantined?: boolean;
  }): UnifiedKnowledgeStrategyRecord[] {
    this.hydrateLocalFallbackSync();
    let list = Array.from(this.unifiedKnowledge.values());
    if (filters?.siloId) {
      list = list.filter((u) => u.siloId === filters.siloId);
    }
    if (!filters?.includeQuarantined) {
      list = list.filter((u) => u.reconciliationStatus !== 'QUARANTINED');
    }
    return list;
  }

  public upsertConfluenceEdgesSync(edges: ConfluenceGraphEdge[]): void {
    this.hydrateLocalFallbackSync();
    this.confluenceEdges = edges.slice(0, 600);
    if (this.pgPool) {
      for (const edge of this.confluenceEdges.slice(0, 100)) {
        const edgeId = `${edge.fromId}__${edge.edgeType}__${edge.toId}`;
        this.trackPgWrite(
          this.pgPool.query(
            `INSERT INTO knowledge_confluence_edges (edge_id, from_id, to_id, edge_type, weight, rationale)
             VALUES ($1,$2,$3,$4,$5,$6)
             ON CONFLICT (edge_id) DO UPDATE SET weight = EXCLUDED.weight, rationale = EXCLUDED.rationale`,
            [edgeId, edge.fromId, edge.toId, edge.edgeType, edge.weight, edge.rationale]
          )
        );
      }
    }
    this.persistLocalFallbackBestEffort();
  }

  public listConfluenceEdgesSync(): ConfluenceGraphEdge[] {
    this.hydrateLocalFallbackSync();
    return this.confluenceEdges;
  }

  public recordKnowledgePostTradeTelemetrySync(entry: KnowledgePostTradeTelemetryRecord): void {
    this.hydrateLocalFallbackSync();
    this.knowledgeTelemetry.unshift(entry);
    if (this.knowledgeTelemetry.length > 500) {
      this.knowledgeTelemetry = this.knowledgeTelemetry.slice(0, 500);
    }
    if (this.pgPool) {
      this.trackPgWrite(
        this.pgPool.query(
          `INSERT INTO knowledge_post_trade_telemetry (
            telemetry_id, symbol, direction, outcome, r_multiple,
            constituent_unified_ids, constituent_baseline_ids, constituent_pdf_ids, recorded_at
          ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8::jsonb,$9::timestamptz)
          ON CONFLICT (telemetry_id) DO NOTHING`,
          [
            entry.telemetryId,
            entry.symbol,
            entry.direction,
            entry.outcome,
            entry.rMultiple,
            JSON.stringify(entry.constituentUnifiedIds),
            JSON.stringify(entry.constituentBaselineIds),
            JSON.stringify(entry.constituentPdfIds),
            entry.recordedAt,
          ]
        )
      );
    }
    this.persistLocalFallbackBestEffort();
  }

  public listKnowledgePostTradeTelemetrySync(): KnowledgePostTradeTelemetryRecord[] {
    this.hydrateLocalFallbackSync();
    return this.knowledgeTelemetry;
  }

  public getDiagnosticsSync(): HybridStoreDiagnostics {
    this.hydrateLocalFallbackSync();
    const all = Array.from(this.strategies.values());
    const active = all.filter((s) => s.status === 'ACTIVE' || s.status === 'CANDIDATE');
    const pruned = all.filter((s) => s.status === 'PRUNED' || s.status === 'REPLACED');
    const subConcepts = Array.from(this.calibratedSubConcepts.values());
    const verifiedSubs = subConcepts.filter((s) => s.calibrationStatus === 'VERIFIED');
    const purgedSubs = subConcepts.filter((s) => s.calibrationStatus === 'PURGED');
    const repoDiag = institutionalKnowledgeRepository.getDiagnostics();
    return {
      storageBackend: this.pgInitialized && this.pgPool ? 'POSTGRES_JSONB' : 'HYBRID_JSONB_FALLBACK',
      postgresConnected: Boolean(this.pgInitialized && this.pgPool),
      schemaMigrated: this.pgInitialized,
      totalMethodologies: all.length,
      activeMethodologies: active.length,
      prunedOrReplacedMethodologies: pruned.length,
      immutableReportsCount: this.reports.length,
      auditLedgerCount: this.auditLedger.length,
      connectorsCount: this.connectors.size,
      externalMetricsCount: this.externalMetrics.length,
      calibratedSubConceptsCount: subConcepts.length,
      verifiedSubConceptsCount: verifiedSubs.length,
      purgedSubConceptsCount: purgedSubs.length,
      knowledgeRepoVersion: this.knowledgeRepository.size > 0 ? repoDiag.version : 'ZERO_DATA_WIPED',
      knowledgeRepoTotalSetups: this.knowledgeRepository.size,
      knowledgeRepoVerifiedSetups: Array.from(this.knowledgeRepository.values()).filter((s) => s.status === 'VERIFIED').length,
      lastError: this.lastPgError,
    };
  }
}

export const postgresHybridStore = PostgresHybridStore.getInstance();
