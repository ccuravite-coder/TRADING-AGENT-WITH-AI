export const HYBRID_STRATEGY_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS strategy_methodologies (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  framework_family TEXT NOT NULL,
  adapter_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PRUNED', 'REPLACED', 'CANDIDATE')),
  tier TEXT NOT NULL DEFAULT 'INSTITUTIONAL_CORE',
  win_rate NUMERIC(6, 2) NOT NULL,
  profit_factor NUMERIC(8, 3) NOT NULL,
  max_drawdown_pct NUMERIC(6, 2) NOT NULL,
  profit_to_drawdown_ratio NUMERIC(8, 3) NOT NULL,
  sharpe_ratio NUMERIC(8, 3) NOT NULL DEFAULT 1.800,
  min_risk_reward NUMERIC(6, 2) NOT NULL DEFAULT 3.00,
  credibility_score NUMERIC(5, 4) NOT NULL DEFAULT 0.8500,
  sample_size INTEGER NOT NULL DEFAULT 0,
  replaced_by_id TEXT REFERENCES strategy_methodologies(id) ON DELETE SET NULL,
  prune_reason TEXT,
  rule_tree JSONB NOT NULL,
  parameter_library JSONB NOT NULL,
  risk_boundaries JSONB NOT NULL,
  confluence_weights JSONB NOT NULL,
  telemetry_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_strategy_methodologies_status_family
  ON strategy_methodologies (status, framework_family, profit_factor DESC);

CREATE INDEX IF NOT EXISTS idx_strategy_methodologies_rule_tree_gin
  ON strategy_methodologies USING GIN (rule_tree jsonb_path_ops);

CREATE INDEX IF NOT EXISTS idx_strategy_methodologies_params_gin
  ON strategy_methodologies USING GIN (parameter_library jsonb_path_ops);

CREATE TABLE IF NOT EXISTS strategy_audit_ledger (
  audit_id TEXT PRIMARY KEY,
  strategy_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('AUDITED', 'PRUNED', 'REPLACED', 'INGESTED', 'VALIDATED', 'ACTIVATED')),
  win_rate NUMERIC(6, 2),
  profit_factor NUMERIC(8, 3),
  max_drawdown_pct NUMERIC(6, 2),
  profit_to_drawdown_ratio NUMERIC(8, 3),
  replacement_strategy_id TEXT,
  reason TEXT NOT NULL,
  profitability_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  audited_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_strategy_audit_ledger_strategy
  ON strategy_audit_ledger (strategy_id, audited_at DESC);

CREATE TABLE IF NOT EXISTS immutable_execution_reports (
  report_id TEXT PRIMARY KEY,
  sequence_number BIGSERIAL,
  report_hash TEXT NOT NULL UNIQUE,
  symbol TEXT NOT NULL,
  timeframe TEXT NOT NULL,
  execution_mode TEXT NOT NULL CHECK (execution_mode IN ('SINGLE_STRATEGY', 'FUSION', 'MULTI_AGENT')),
  strategy_id TEXT NOT NULL,
  adapter_key TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('BUY', 'SELL', 'HOLD')),
  grade TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ACCEPTED', 'REJECTED_CONFLUENCE', 'REJECTED_RISK')),
  entry_price NUMERIC(18, 6) NOT NULL,
  stop_loss NUMERIC(18, 6) NOT NULL,
  take_profit NUMERIC(18, 6) NOT NULL,
  structural_stop_lots NUMERIC(12, 4) NOT NULL,
  risk_reward_ratio NUMERIC(8, 3) NOT NULL,
  profit_to_drawdown_ratio NUMERIC(8, 3) NOT NULL,
  win_probability NUMERIC(6, 2) NOT NULL,
  confluence_score NUMERIC(6, 2) NOT NULL,
  rejection_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  analytical_justification JSONB NOT NULL,
  rule_tree_trace JSONB NOT NULL,
  market_snapshot JSONB NOT NULL,
  propagation_receipts JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_immutable_reports_symbol_time
  ON immutable_execution_reports (symbol, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_immutable_reports_justification_gin
  ON immutable_execution_reports USING GIN (analytical_justification jsonb_path_ops);

CREATE TABLE IF NOT EXISTS external_data_connectors (
  connector_id TEXT PRIMARY KEY,
  provider_name TEXT NOT NULL,
  category TEXT NOT NULL,
  auth_type TEXT NOT NULL CHECK (auth_type IN ('NONE', 'API_KEY_HEADER', 'BEARER_TOKEN', 'QUERY_PARAM', 'ENV_CREDENTIAL')),
  endpoint_template TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  permission_scope JSONB NOT NULL,
  allowed_domains JSONB NOT NULL,
  credential_env_var TEXT,
  header_name TEXT,
  query_param_name TEXT,
  field_mapping JSONB NOT NULL DEFAULT '{}'::jsonb,
  health_status TEXT NOT NULL DEFAULT 'READY',
  last_sync_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS normalized_external_metrics (
  metric_id TEXT PRIMARY KEY,
  connector_id TEXT NOT NULL REFERENCES external_data_connectors(connector_id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  metric_type TEXT NOT NULL,
  normalized_score NUMERIC(8, 3) NOT NULL,
  credibility_weight NUMERIC(5, 4) NOT NULL DEFAULT 0.8500,
  normalized_payload JSONB NOT NULL,
  ingested_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_normalized_metrics_symbol_type
  ON normalized_external_metrics (symbol, metric_type, ingested_at DESC);

CREATE TABLE IF NOT EXISTS calibrated_sub_concepts (
  sub_concept_id TEXT PRIMARY KEY,
  methodology_id TEXT NOT NULL,
  name TEXT NOT NULL,
  category_tag TEXT NOT NULL,
  is_legacy_heuristic BOOLEAN NOT NULL DEFAULT FALSE,
  calibration_status TEXT NOT NULL CHECK (calibration_status IN ('VERIFIED', 'PURGED')),
  purge_reason TEXT,
  sample_size INTEGER NOT NULL,
  wins_count INTEGER NOT NULL,
  losses_count INTEGER NOT NULL,
  win_rate_pct NUMERIC(6, 2) NOT NULL,
  expectancy_r NUMERIC(8, 3) NOT NULL,
  profit_factor NUMERIC(8, 3) NOT NULL,
  max_drawdown_pct NUMERIC(6, 2) NOT NULL,
  premature_sl_rate_pct NUMERIC(6, 2) NOT NULL,
  calibrated_sl_atr_buffer NUMERIC(6, 3) NOT NULL,
  calibrated_tp_rr NUMERIC(6, 2) NOT NULL,
  confluence_sequence JSONB NOT NULL,
  backtest_telemetry JSONB NOT NULL DEFAULT '{}'::jsonb,
  calibrated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_calibrated_sub_concepts_meth_status
  ON calibrated_sub_concepts (methodology_id, calibration_status, expectancy_r DESC);

CREATE INDEX IF NOT EXISTS idx_calibrated_sub_concepts_seq_gin
  ON calibrated_sub_concepts USING GIN (confluence_sequence jsonb_path_ops);

CREATE TABLE IF NOT EXISTS institutional_knowledge_repository (
  setup_id TEXT PRIMARY KEY,
  version TEXT NOT NULL,
  methodology_id TEXT NOT NULL,
  archetype_name TEXT NOT NULL,
  category_tag TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('VERIFIED', 'PURGED')),
  session_filter TEXT NOT NULL,
  liquidity_condition TEXT NOT NULL,
  structural_prerequisites JSONB NOT NULL,
  parameters_jsonb JSONB NOT NULL,
  invalidation_rule JSONB NOT NULL,
  benchmarks_jsonb JSONB NOT NULL,
  compiled_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_knowledge_repo_meth_status
  ON institutional_knowledge_repository (methodology_id, status);

CREATE TABLE IF NOT EXISTS unified_knowledge_strategies (
  unified_id TEXT PRIMARY KEY,
  version TEXT NOT NULL,
  silo_id TEXT NOT NULL,
  name TEXT NOT NULL,
  directional_bias TEXT NOT NULL,
  reconciliation_status TEXT NOT NULL,
  baseline_rule_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  pdf_primitive_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  provenance_trail JSONB NOT NULL DEFAULT '[]'::jsonb,
  invalidation_criteria JSONB NOT NULL,
  statistical_profile JSONB NOT NULL,
  human_summary TEXT NOT NULL,
  jsonb_execution_params JSONB NOT NULL,
  semantic_embedding JSONB NOT NULL DEFAULT '[]'::jsonb,
  quarantine_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_unified_kb_silo_status
  ON unified_knowledge_strategies (silo_id, reconciliation_status);

CREATE INDEX IF NOT EXISTS idx_unified_kb_params_gin
  ON unified_knowledge_strategies USING GIN (jsonb_execution_params jsonb_path_ops);

CREATE TABLE IF NOT EXISTS knowledge_confluence_edges (
  edge_id TEXT PRIMARY KEY,
  from_id TEXT NOT NULL,
  to_id TEXT NOT NULL,
  edge_type TEXT NOT NULL CHECK (edge_type IN ('REINFORCES', 'PREREQUISITE', 'MUTUALLY_EXCLUSIVE')),
  weight NUMERIC(6, 3) NOT NULL DEFAULT 1.000,
  rationale TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS knowledge_post_trade_telemetry (
  telemetry_id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  direction TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('TP_HIT', 'SL_HIT', 'INVALIDATED_ABORT', 'BE_EXIT')),
  r_multiple NUMERIC(8, 3) NOT NULL,
  constituent_unified_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  constituent_baseline_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  constituent_pdf_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;
