/**
 * lib/knowledge/types.ts
 * Shared TypeScript contracts for the 3-Layer Unified Knowledge Base Overhaul.
 * Contains ONLY type interfaces and sanitized UI metadata (zero proprietary PDF rule payloads).
 */

import type { CurrencyPair, TimeFrame } from '../types';

export type KnowledgeSiloId =
  | 'SMC'
  | 'ICT'
  | 'PRICE_ACTION_WYCKOFF'
  | 'AMT_PROFILE'
  | 'ORDER_FLOW'
  | 'CANDLESTICK_STRUCTURE'
  | 'QUANT_MOMENTUM'
  | 'MACRO_CATALYSTS';

export type KnowledgeGatewayMode = 'SINGLE_STRATEGY_ISOLATION' | 'UNIFIED_COMBINED';

export type KillzoneWindowId =
  | 'LONDON_KILLZONE'
  | 'NY_AM_KILLZONE'
  | 'NY_PM_SILVER_BULLET'
  | 'LONDON_NY_OVERLAP'
  | 'ASIAN_RANGE'
  | 'ALL_LIQUID_SESSIONS';

export interface PdfProvenanceMetadata {
  pdfId: string;
  documentTitle: string;
  sourceFileName: string;
  batchVersion: string;
  pageNumber: number;
  sectionTitle: string;
  extractionMethod: 'DETERMINISTIC_PARSER_V2' | 'MULTIMODAL_DIAGRAM_VERIFIED';
  contentHash: string;
}

export interface VisualDiagramSpec {
  diagramKind:
    | 'CANDLESTICK_TAXONOMY'
    | 'BREAK_RETEST_CONFIRMATION'
    | 'DIVERGENCE_MATRIX'
    | 'SUPPLY_DEMAND_ZONE'
    | 'CHART_PATTERN_BREAKOUT_RETEST'
    | 'FIB_EXTENSION_TARGET'
    | 'MARKET_PHASE_CYCLE'
    | 'CORRELATION_MATRIX'
    | 'DARVAS_BOX_BREAKOUT'
    | 'LIQUIDITY_SWEEP_FALSE_BREAK';
  entryRuleSummary: string;
  stopPlacementSummary: string;
  singleTargetFormula: string;
  keyRatios?: number[];
  positiveCorrelations?: string[];
  inverseCorrelations?: string[];
}

export interface TwoPointInvalidationCriteria {
  structuralBreach: string;
  momentumOrLiquidityAbort: string;
  immediateExitOnBreach: true;
}

export interface AtomicPdfStrategyPrimitive {
  primitiveId: string;
  code: string;
  name: string;
  siloId: KnowledgeSiloId;
  subCategory: string;
  directionalBias: 'BUY' | 'SELL' | 'BIDIRECTIONAL';
  mtfHierarchy: {
    htfBiasTimeframes: TimeFrame[];
    ltfExecutionTimeframes: TimeFrame[];
    requireHtfAlignment: boolean;
  };
  liquidityTrigger: string;
  structuralTrigger: string;
  confluencePrerequisites: string[];
  killzoneWindows: KillzoneWindowId[];
  volatilitySpreadFilter: {
    minAdx: number;
    minRvol: number;
    maxSpreadBps: number;
    minAtrRatio: number;
    quarantineChop: boolean;
  };
  entryMechanics: {
    triggerType: string;
    singlePriceFormula: string;
    maxProximityAtr: number;
  };
  stopLossMechanics: {
    anchorType: string;
    atrBufferMultiplier: number;
    enableOneToOneBreakevenRatchet: boolean;
  };
  singleTargetLogic: {
    targetFormula: string;
    minRiskReward: number;
    maxRiskReward: number;
  };
  invalidationCriteria: TwoPointInvalidationCriteria;
  empiricalSourceStats?: {
    rankBadge?: string;
    efficiencyGrade?: string;
    documentedWinRatePct?: number;
    documentedDirectionBias?: 'CONTINUATION' | 'REVERSAL' | 'BIDIRECTIONAL';
  };
  provenance: PdfProvenanceMetadata;
  semanticKeywords: string[];
  jsonbParameters: Record<string, unknown>;
}

export type ReconciliationStatus =
  | 'ENRICHED_COMPOSITE'
  | 'STANDALONE_VERIFIED'
  | 'CONFLICT_RESOLVED_PDF_WIN'
  | 'CONFLICT_RESOLVED_BASELINE_WIN'
  | 'QUARANTINED';

export interface StatisticalProfileSnapshot {
  historicalWinRatePct: number;
  maxDrawdownPct: number;
  expectancyR: number;
  profitFactor: number;
  sampleSize: number;
  regimeCompatibility: string[];
  frictionToleranceBps: number;
  grade: 'A+' | 'A' | 'QUARANTINED';
}

export interface UnifiedKnowledgeStrategyRecord {
  unifiedId: string;
  version: string;
  siloId: KnowledgeSiloId;
  name: string;
  directionalBias: 'BUY' | 'SELL' | 'BIDIRECTIONAL';
  reconciliationStatus: ReconciliationStatus;
  baselineRuleIds: string[];
  pdfPrimitiveIds: string[];
  provenanceTrail: PdfProvenanceMetadata[];
  invalidationCriteria: TwoPointInvalidationCriteria;
  statisticalProfile: StatisticalProfileSnapshot;
  humanSummary: string;
  jsonbExecutionParams: Record<string, unknown>;
  semanticEmbedding: number[];
  quarantineReason?: string;
  createdAt: string;
  updatedAt: string;
}

export type ConfluenceEdgeType = 'REINFORCES' | 'PREREQUISITE' | 'MUTUALLY_EXCLUSIVE';

export interface ConfluenceGraphEdge {
  fromId: string;
  toId: string;
  edgeType: ConfluenceEdgeType;
  weight: number;
  rationale: string;
}

export interface GatewaySignalSynthesisRequest {
  symbol: CurrencyPair | string;
  timeframe: TimeFrame;
  mode: KnowledgeGatewayMode;
  isolatedSilo?: KnowledgeSiloId;
  directionHint?: 'BUY' | 'SELL' | 'NEUTRAL';
  spotPrice: number;
  bid?: number;
  ask?: number;
  atr: number;
  adx?: number;
  rsi?: number;
  rvol?: number;
  ema20?: number;
  ema50?: number;
  ema200?: number;
  hasFvg?: boolean;
  hasOrderBlock?: boolean;
  hasLiquiditySweep?: boolean;
  hasStructureShift?: boolean;
  hasSupplyDemandZone?: boolean;
  candlestickPattern?: string;
  newsBlackoutActive?: boolean;
  blackoutEventName?: string;
  spreadPips?: number;
  maxSpreadPips?: number;
  sessionName?: string;
  candles?: Array<{
    time?: number | string;
    open: number;
    high: number;
    low: number;
    close: number;
    volume?: number;
  }>;
  recentInvalidatedPatterns?: string[];
  baselineMatchedRuleIds?: string[];
}

export interface KnowledgeAttributionBadge {
  unifiedId: string;
  siloId: KnowledgeSiloId;
  name: string;
  baselineRuleIds: string[];
  pdfConceptIds: string[];
  grade: 'A+' | 'A';
  winRatePct: number;
  reconciliationStatus: ReconciliationStatus;
  weightContribution: number;
}

export interface OutOfWindowAwarenessSetup {
  symbol: string;
  direction: 'BUY' | 'SELL';
  structuralEntryPrice: number;
  spotDistancePips: number;
  grade: 'A+';
  strategyName: string;
  reason: string;
}

export interface SanitizedGatewaySignalResponse {
  gatewayVersion: string;
  cacheGeneration: number;
  mode: KnowledgeGatewayMode;
  isolatedSilo?: KnowledgeSiloId;
  symbol: string;
  timeframe: string;
  status: 'AUTHORIZED' | 'BLOCKED_GUARDRAIL' | 'NO_CONFLUENCE';
  blockReason?: string;
  failureMemoryTriggered: boolean;
  preNewsBlackoutTriggered: boolean;
  spreadCapTriggered: boolean;
  proximityClamped: boolean;
  originalStructuralEntry?: number;
  spotDistancePips: number;
  direction: 'BUY' | 'SELL' | 'HOLD';
  grade: 'A+' | 'A' | 'REJECTED';
  confidenceScore: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number; // Strictly Single Deterministic Target (AGENTS.md Rule 4)
  riskRewardRatio: number;
  breakevenRatchetActive: boolean;
  breakevenTriggerPrice: number;
  invalidationCriteria: TwoPointInvalidationCriteria;
  attribution: {
    convergedBaselineCount: number;
    convergedPdfCount: number;
    baselineRuleIds: string[];
    pdfConceptIds: string[];
    silosAligned: KnowledgeSiloId[];
    badges: KnowledgeAttributionBadge[];
    reinforcingEdgeCount: number;
  };
  overlayMechanics: {
    fvgDetected: boolean;
    orderBlockDetected: boolean;
    liquiditySweepDetected: boolean;
    bosChochDetected: boolean;
    supplyDemandDetected: boolean;
    candlestickLabel?: string;
  };
  outOfWindowAwareness?: OutOfWindowAwarenessSetup[];
  generatedAt: string;
}

export interface SanitizedKnowledgeSummaryResponse {
  gatewayVersion: string;
  storeRevision: string;
  cacheHitLatencyUs: number;
  hotReloadCount: number;
  baselineActiveCount: number;
  baselinePrunedCount: number;
  pdfDocumentsIngested: number;
  pdfPrimitivesExtracted: number;
  unifiedActiveCount: number;
  unifiedQuarantinedCount: number;
  enrichedCompositeCount: number;
  conflictResolvedCount: number;
  confluenceGraphEdgesCount: number;
  siloCounts: Record<KnowledgeSiloId, { active: number; quarantined: number; avgWinRatePct: number }>;
  telemetryStats: {
    totalRecordedOutcomes: number;
    liveWinRatePct: number;
    recentInvalidationsCount: number;
    lastPruneAt: string | null;
  };
  pdfBatchManifest: Array<{
    pdfId: string;
    documentTitle: string;
    batchVersion: string;
    pagesCovered: number;
    primitivesExtracted: number;
    verifiedCount: number;
    quarantinedCount: number;
  }>;
  serverProtectedRulebookNotice: string;
}
