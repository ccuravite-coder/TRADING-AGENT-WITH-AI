import type { Candle, CurrencyPair, TimeFrame } from '../types';
import type { APlusSetupIndexReport } from './InstitutionalSetupIndex';

export type StrategyFrameworkFamily =
  | 'ICT'
  | 'SMC'
  | 'PRICE_ACTION'
  | 'ELLIOTT_WAVE'
  | 'FUSION'
  | 'ORDER_FLOW_AMT'
  | 'HARMONIC_FIB'
  | 'VOLATILITY_REGIME'
  | 'MACRO_CARRY'
  | 'STAT_ARB_QUANT'
  | 'LEGACY';

export type StrategyLifecycleStatus = 'ACTIVE' | 'PRUNED' | 'REPLACED' | 'CANDIDATE';

export type RuleConditionPrimitive =
  | 'EMA_TREND_STACK'
  | 'HTF_STRUCTURE_ALIGNMENT'
  | 'MSS_DISPLACEMENT'
  | 'FVG_IMBALANCE_PRESENT'
  | 'ORDER_BLOCK_MITIGATION'
  | 'LIQUIDITY_SWEEP_REJECTION'
  | 'PREMIUM_DISCOUNT_ZONE'
  | 'ELLIOTT_IMPULSE_WAVE'
  | 'ELLIOTT_ABC_CORRECTION'
  | 'PIN_OR_ENGULF_REJECTION'
  | 'ORDERFLOW_CVD_ALIGNMENT'
  | 'ORDERFLOW_IMBALANCE_RATIO'
  | 'VWAP_DEVIATION_BAND'
  | 'POC_VALUE_AREA_PROXIMITY'
  | 'VOLATILITY_SQUEEZE_EXPANSION'
  | 'FIB_GOLDEN_POCKET'
  | 'RSI_MOMENTUM_REGIME'
  | 'ATR_VOLATILITY_ENVELOPE'
  | 'SESSION_KILLZONE_WINDOW'
  | 'EXTERNAL_METRIC_BIAS'
  | 'FUSION_MULTI_ADAPTER_QUORUM'
  | 'ICT_KILLZONE_SILVER_BULLET'
  | 'ICT_AMD_POWER_OF_THREE'
  | 'ICT_SMT_DIVERGENCE'
  | 'ICT_UNICORN_BREAKER_FVG'
  | 'ICT_INVERSION_FVG'
  | 'SMC_CHOCH_MSS_SHIFT'
  | 'SMC_MITIGATION_REFINED_OB'
  | 'SMC_LIQUIDITY_VOID'
  | 'PA_WYCKOFF_SPRING_UTAD'
  | 'PA_QUASIMODO_REVERSAL'
  | 'PA_EQH_EQL_ENGINEERING'
  | 'EW_HARMONIC_GARTLEY_CRAB_PRZ'
  | 'AMT_AVWAP_VOLUME_NODES'
  | 'OF_ABSORPTION_DOM_SWEEP'
  | 'QUANT_ZSCORE_MOMENTUM'
  | 'MACRO_CATALYST_MATRIX';

export type RuleComparisonOperator = '>=' | '<=' | '>' | '<' | '==' | 'BETWEEN' | 'TRUTH';

export interface RuleTreeLeafNode {
  nodeId: string;
  kind: 'LEAF';
  label: string;
  primitive: RuleConditionPrimitive;
  parameterKey?: string;
  operator: RuleComparisonOperator;
  threshold: number | [number, number] | boolean;
  weight: number;
  required?: boolean;
  rationale: string;
}

export interface RuleTreeCompositeNode {
  nodeId: string;
  kind: 'AND' | 'OR' | 'WEIGHTED_QUORUM';
  label: string;
  minQuorumRatio?: number;
  weight: number;
  children: RuleTreeNode[];
}

export type RuleTreeNode = RuleTreeLeafNode | RuleTreeCompositeNode;

export interface StrategyRiskBoundaries {
  minRiskReward: number;
  maxDrawdownPct: number;
  minProfitToDrawdownRatio: number;
  minWinRatePct: number;
  minCredibilityScore: number;
  minConfluenceScore: number;
  minAtrSlMultiplier: number;
  maxAtrSlMultiplier: number;
  maxTargetHorizonBars: number;
  maxRiskPerTradePct: number;
}

export interface StrategyTelemetryMetrics {
  liveTradesCount: number;
  liveWinsCount: number;
  liveLossesCount: number;
  consecutiveStopLosses: number;
  realizedPnlPercent: number;
  lastEvaluatedAt?: string;
  lastBacktestAuditAt?: string;
  sourceCorpus?: string;
}

export interface StrategyMethodologyDocument {
  id: string;
  slug: string;
  name: string;
  frameworkFamily: StrategyFrameworkFamily;
  adapterKey: string;
  status: StrategyLifecycleStatus;
  tier: 'TIER_1_ALPHA_VANGUARD' | 'INSTITUTIONAL_CORE' | 'CANDIDATE_EXPANSION' | 'DEPRECATED_LEGACY';
  winRate: number;
  profitFactor: number;
  maxDrawdownPct: number;
  profitToDrawdownRatio: number;
  sharpeRatio: number;
  minRiskReward: number;
  credibilityScore: number; // 0..1
  sampleSize: number;
  replacedById?: string;
  pruneReason?: string;
  ruleTree: RuleTreeNode;
  parameterLibrary: Record<string, number | string | boolean | number[] | string[]>;
  riskBoundaries: StrategyRiskBoundaries;
  confluenceWeights: Record<string, number>;
  telemetryMetrics: StrategyTelemetryMetrics;
  createdAt: string;
  updatedAt: string;
}

export interface StrategyAuditRecord {
  auditId: string;
  strategyId: string;
  action: 'AUDITED' | 'PRUNED' | 'REPLACED' | 'INGESTED' | 'VALIDATED' | 'ACTIVATED';
  winRate: number;
  profitFactor: number;
  maxDrawdownPct: number;
  profitToDrawdownRatio: number;
  replacementStrategyId?: string;
  reason: string;
  profitabilitySnapshot: Record<string, unknown>;
  auditedAt: string;
}

export interface NormalizedExternalMetric {
  metricId: string;
  connectorId: string;
  providerName: string;
  symbol: string;
  metricType:
    | 'LIQUIDITY_DEPTH'
    | 'FUNDING_RATE'
    | 'MACRO_YIELD'
    | 'SENTIMENT_INDEX'
    | 'VOLATILITY_SURFACE'
    | 'COT_POSITIONING'
    | 'CUSTOM_ALPHA';
  normalizedScore: number; // -100 (bearish) .. +100 (bullish)
  credibilityWeight: number; // 0 .. 1
  normalizedPayload: Record<string, unknown>;
  ingestedAt: string;
}

export interface ExternalConnectorPermissionScope {
  readMarketData: boolean;
  readMacroCalendar: boolean;
  readOrderBook: boolean;
  readSentiment: boolean;
  readOnChain: boolean;
  allowLiveSync: boolean;
}

export interface ExternalConnectorConfig {
  connectorId: string;
  providerName: string;
  category: 'MARKET_DATA' | 'ORDER_FLOW' | 'MACRO_ECONOMIC' | 'SENTIMENT' | 'CUSTOM_REST';
  authType: 'NONE' | 'API_KEY_HEADER' | 'BEARER_TOKEN' | 'QUERY_PARAM' | 'ENV_CREDENTIAL';
  endpointTemplate: string;
  enabled: boolean;
  permissionScope: ExternalConnectorPermissionScope;
  allowedDomains: string[];
  credentialEnvVar?: string;
  headerName?: string;
  queryParamName?: string;
  fieldMapping: {
    valuePath?: string;
    symbolPath?: string;
    scoreMultiplier?: number;
    metricType: NormalizedExternalMetric['metricType'];
  };
  healthStatus: 'READY' | 'SYNCED' | 'AUTH_REQUIRED' | 'BLOCKED' | 'ERROR';
  lastSyncAt?: string;
  createdAt: string;
}

export interface NormalizedStrategyMarketInput {
  symbol: CurrencyPair | string;
  timeframe: TimeFrame | string;
  spotPrice: number;
  bid: number;
  ask: number;
  spread: number;
  priceDecimals: number;
  candles: Candle[];
  atr14: number;
  rsi14: number;
  ema20: number;
  ema50: number;
  ema200: number;
  vwap: number;
  bbBandwidthPct: number;
  swings: Array<{ index: number; price: number; type: 'HIGH' | 'LOW' }>;
  orderFlow: {
    cvd: number;
    buyingPressurePercent: number;
    diagonalRatio: number;
    pocPrice: number;
    vahPrice: number;
    valPrice: number;
    imbalanceRatio: number;
  };
  externalMetrics: NormalizedExternalMetric[];
  sessionTag: 'LONDON' | 'NEW_YORK' | 'ASIAN' | 'OVERLAP' | 'GLOBAL';
  timestamp: number;
  aPlusIndex?: APlusSetupIndexReport;
}

export interface RuleTreeNodeTrace {
  nodeId: string;
  label: string;
  primitive?: RuleConditionPrimitive;
  passed: boolean;
  observedValue?: string | number | boolean;
  expectedThreshold?: string;
  weight: number;
}

export interface RuleTreeEvaluationTrace {
  strategyId: string;
  passed: boolean;
  confluenceScore: number; // 0..100
  passedNodesCount: number;
  failedNodesCount: number;
  totalNodesCount: number;
  nodeTraces: RuleTreeNodeTrace[];
}

export interface AdapterPatternGeometry {
  kind: 'FVG' | 'ORDER_BLOCK' | 'PIN_ENGULF' | 'ELLIOTT_WAVE' | 'VWAP_ABSORPTION' | 'FUSION_CONFLUENCE';
  label: string;
  startIndex: number;
  endIndex: number;
  highPrice?: number;
  lowPrice?: number;
  wavePoints?: Array<{ index: number; price: number; label: string }>;
}

export interface AdapterEvaluationCandidate {
  strategyId: string;
  strategyName: string;
  frameworkFamily: StrategyFrameworkFamily;
  adapterKey: string;
  direction: 'BUY' | 'SELL';
  rawEntryPrice: number;
  rawStopLoss: number;
  rawTakeProfit: number;
  winProbability: number; // 0..100
  confluenceScore: number; // 0..100
  grade: 'A+' | 'A' | 'B' | 'C';
  ruleTrace: RuleTreeEvaluationTrace;
  factors: string[];
  rationale: string;
  geometry?: AdapterPatternGeometry;
  targetHorizonBars: number;
  componentSignals?: Array<{
    strategyId: string;
    direction: 'BUY' | 'SELL';
    weight: number;
    confluenceScore: number;
  }>;
}

export interface ConfluenceRiskGateVerdict {
  status: 'ACCEPTED' | 'REJECTED_CONFLUENCE' | 'REJECTED_RISK';
  accepted: boolean;
  grade: 'A+' | 'A' | 'B' | 'C' | 'REJECTED';
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  structuralStopLots: number;
  accountEquityUsd: number;
  riskAmountUsd: number;
  riskPercent: number;
  projectedProfitUsd: number;
  projectedProfitPct: number;
  projectedMaxDrawdownPct: number;
  riskRewardRatio: number;
  profitToDrawdownRatio: number;
  targetHorizonBars: number;
  winProbability: number;
  confluenceScore: number;
  orderFlowBasis: string;
  rejectionReasons: string[];
}

export interface ReportPropagationReceipt {
  target: 'UNIFIED_EVENT_BUS' | 'POSTGRES_HYBRID_STORE' | 'MT5_BRIDGE' | 'WHATSAPP_ALERT_PIPELINE' | 'FRONTEND_CACHE';
  delivered: boolean;
  statusDetail: string;
  deliveredAt: string;
}

export interface ImmutableExecutionReport {
  readonly reportId: string;
  readonly sequenceNumber: number;
  readonly reportHash: string;
  readonly createdAtIso: string;
  readonly timestamp: number;
  readonly symbol: string;
  readonly timeframe: string;
  readonly executionMode: 'SINGLE_STRATEGY' | 'FUSION' | 'MULTI_AGENT';
  readonly strategyId: string;
  readonly strategyName: string;
  readonly adapterKey: string;
  readonly direction: 'BUY' | 'SELL' | 'HOLD';
  readonly grade: 'A+' | 'A' | 'B' | 'C' | 'REJECTED';
  readonly status: 'ACCEPTED' | 'REJECTED_CONFLUENCE' | 'REJECTED_RISK';
  readonly entryPrice: number;
  readonly stopLoss: number;
  readonly takeProfit: number;
  readonly structuralStopLots: number;
  readonly riskAmountUsd: number;
  readonly riskPercent: number;
  readonly projectedProfitUsd: number;
  readonly projectedMaxDrawdownPct: number;
  readonly riskRewardRatio: number;
  readonly profitToDrawdownRatio: number;
  readonly targetHorizonBars: number;
  readonly winProbability: number;
  readonly confluenceScore: number;
  readonly rejectionReasons: readonly string[];
  readonly analyticalJustification: {
    readonly executiveSummary: string;
    readonly orderFlowBasis: string;
    readonly factors: readonly string[];
    readonly externalMetricsUsed: readonly string[];
    readonly boundarySummary: string;
  };
  readonly ruleTreeTrace: RuleTreeEvaluationTrace;
  readonly marketSnapshot: {
    readonly spotPrice: number;
    readonly bid: number;
    readonly ask: number;
    readonly atr14: number;
    readonly rsi14: number;
    readonly sessionTag: string;
  };
  readonly propagationReceipts: readonly ReportPropagationReceipt[];
}

export interface StrategyReplacementResult {
  auditedCount: number;
  prunedStrategies: Array<{
    strategyId: string;
    name: string;
    reason: string;
    replacedById?: string;
    replacedByName?: string;
  }>;
  newlyActivatedReplacements: string[];
  activeStrategiesCount: number;
  auditRecords: StrategyAuditRecord[];
}

export interface SubConceptCalibrationRecord {
  subConceptId: string;
  methodologyId:
    | 'ict'
    | 'smc'
    | 'price_action'
    | 'elliott_wave'
    | 'amt'
    | 'order_flow'
    | 'quant_momentum'
    | 'macro_catalyst';
  name: string;
  categoryTag: string;
  isLegacyHeuristic: boolean;
  calibrationStatus: 'VERIFIED' | 'PURGED';
  purgeReason?: string;
  sampleSize: number;
  winsCount: number;
  lossesCount: number;
  winRatePct: number;
  expectancyR: number;
  profitFactor: number;
  maxDrawdownPct: number;
  prematureSlRatePct: number;
  calibratedSlAtrBuffer: number;
  calibratedTpRr: number;
  confluenceSequence: string[];
  assetsEvaluated: string[];
  timeframesEvaluated: string[];
  dataSourceMode: 'HISTORICAL_TICK_OHLCV_SIMULATION' | 'LIVE_FEED_RECALIBRATED';
  calibratedAt: string;
}

export interface CalibrationAuditSummary {
  repositoryVersion?: string;
  totalBenchmarked: number;
  verifiedCount: number;
  purgedCount: number;
  minWinRateThresholdPct: number;
  minExpectancyR: number;
  minProfitFactor: number;
  maxPrematureSlRatePct: number;
  avgVerifiedWinRatePct: number;
  avgVerifiedExpectancyR: number;
  avgVerifiedPrematureSlRatePct: number;
  purgedModels: Array<{
    subConceptId: string;
    methodologyId: string;
    name: string;
    winRatePct: number;
    expectancyR: number;
    prematureSlRatePct: number;
    purgeReason: string;
  }>;
  calibratedAt: string;
}
