import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import {
  parseRawPdfDocument,
  pdfIngestionPipeline,
} from '../lib/knowledge/PdfIngestionPipeline';
import {
  ALL_KNOWLEDGE_SILOS,
  unifiedKnowledgeStore,
} from '../lib/knowledge/UnifiedKnowledgeStore';
import { knowledgeQueryGateway } from '../lib/knowledge/KnowledgeQueryGateway';
import { postgresHybridStore } from '../lib/db/postgresHybridStore';
import {
  TIME_DILATION_CREDENTIALS_KB,
  classifyAdaptiveMarketRegime,
  evaluateTimeDilationTheory,
  getVisionEntryKnowledgeAuditTrails,
} from '../lib/knowledge/TimeDilationTheoryKB';
import { evaluateVisionStrategies } from '../lib/research/VisionStrategiesEngine';
import { SwarmCoordinator } from '../lib/agents/SwarmCoordinator';
import { BASE_PRICES } from '../lib/marketData';
import type { Candle } from '../lib/types';

function buildSyntheticFlatePdf(text: string): Buffer {
  const compressed = deflateSync(Buffer.from(`BT (${text}) Tj ET`, 'latin1'));
  const header = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n2 0 obj << /Filter /FlateDecode /Length ' + compressed.length + ' >>\nstream\n', 'latin1');
  const footer = Buffer.from('\nendstream\nendobj\n%%EOF', 'latin1');
  return Buffer.concat([header, compressed, footer]);
}

async function run() {
  console.log('--- Testing Layer 1: Deterministic Multimodal PDF Ingestion Pipeline ---');
  const batch = pdfIngestionPipeline.ingestAllSourceDocuments();
  assert.ok(batch.documents.length >= 4, 'Must ingest all 4 source PDFs + bridge');
  assert.ok(batch.primitives.length >= 20, 'Must extract complete atomic primitive set');

  const pdfIds = new Set(batch.documents.map((d) => d.pdfId));
  assert.ok(pdfIds.has('PDF_01_ELITE_MASTERS'), 'PDF 01 present');
  assert.ok(pdfIds.has('PDF_02_DARVAS_2M'), 'PDF 02 present');
  assert.ok(pdfIds.has('PDF_03_CANDLESTICK_BIBLE_RANKED'), 'PDF 03 present');
  assert.ok(pdfIds.has('PDF_04_MT_TRADER_BIBLE'), 'PDF 04 present');

  for (const item of batch.primitives) {
    assert.ok(item.primitive.provenance.pdfId, 'Provenance pdfId required');
    assert.ok(item.primitive.provenance.batchVersion, 'Provenance batchVersion required');
    assert.ok(item.primitive.provenance.pageNumber >= 1, 'Provenance pageNumber required');
    assert.ok(item.primitive.provenance.sectionTitle.length > 3, 'Provenance sectionTitle required');
    assert.ok(item.primitive.invalidationCriteria.structuralBreach.length > 5, 'Invalidation structuralBreach required');
  }

  // Test real /FlateDecode PDF binary buffer ingestion
  const rawPdfBuf = buildSyntheticFlatePdf('BUY Institutional Order Block Stop 1990 Target 2020 3:1 breakout');
  const parsed = parseRawPdfDocument(rawPdfBuf, 'TEST_FLATE_PDF');
  assert.equal(parsed.decodedStreamCount, 1, 'FlateDecode stream must decode');
  assert.equal(parsed.extractedSegments.length, 1, 'Text operator must extract cleanly');
  assert.ok(parsed.extractedSegments[0].ratioTokens.includes('3:1'), 'Numeric ratio extracted');

  console.log('--- Testing Layer 2: Unified Store, Reconciliation, OHLCV Backtest & Quarantine ---');
  const summary = unifiedKnowledgeStore.getSanitizedSummary();
  assert.ok(summary.baselineActiveCount >= 1454, `Expected >=1454 baseline rules, got ${summary.baselineActiveCount}`);
  assert.ok(summary.unifiedActiveCount > summary.baselineActiveCount * 0.9, 'Unified active store built');
  assert.ok(summary.unifiedQuarantinedCount >= 2, 'Weak sub-institutional retail heuristics must be quarantined');
  assert.ok(summary.enrichedCompositeCount >= 1, 'Enriched composites synthesized');
  assert.ok(summary.confluenceGraphEdgesCount >= 6, 'Confluence graph populated');

  for (const silo of ALL_KNOWLEDGE_SILOS) {
    assert.ok(summary.siloCounts[silo].active > 0, `Silo ${silo} must have active strategies`);
  }

  const quarantinedIds = new Set(unifiedKnowledgeStore.getQuarantined().map((q) => q.unifiedId));
  assert.ok(quarantinedIds.has('UNI_CP_RETAIL_TRI_STAR_DOJI_RAW'), 'Tri-Star Doji 52% quarantined');
  assert.ok(quarantinedIds.has('UNI_CP_RETAIL_MEETING_THRUSTING_LINES'), 'Meeting/Thrusting lines quarantined');

  const semanticHits = unifiedKnowledgeStore.searchBySemanticQuery('Fibonacci -27.2% 0.618 retracement sweep');
  assert.ok(semanticHits.length > 0, 'Semantic vector search returns relevant matches');

  const hybridDiag = postgresHybridStore.getDiagnosticsSync();
  assert.ok(hybridDiag.totalMethodologies > 0, 'Hybrid store diagnostics valid');

  console.log('--- Testing Layer 3: Centralized Knowledge Query & Signal Synthesis Gateway ---');
  // 1. Single-Strategy Isolation Mode
  const isolated = knowledgeQueryGateway.synthesizeSignal({
    symbol: 'XAU/USD',
    timeframe: '15m',
    mode: 'SINGLE_STRATEGY_ISOLATION',
    isolatedSilo: 'SMC',
    directionHint: 'BUY',
    spotPrice: 2650.0,
    atr: 6.5,
    adx: 26,
    rvol: 1.45,
    hasOrderBlock: true,
    hasSupplyDemandZone: true,
  });
  assert.equal(isolated.status, 'AUTHORIZED');
  assert.equal(isolated.direction, 'BUY');
  assert.deepEqual(isolated.attribution.silosAligned, ['SMC'], 'Strict isolation: zero cross-silo leak');
  assert.ok(isolated.stopLoss < isolated.entryPrice && isolated.entryPrice < isolated.takeProfit, 'BUY SL < Entry < TP');
  assert.ok(isolated.invalidationCriteria.structuralBreach.length > 5);
  assert.ok(isolated.invalidationCriteria.momentumOrLiquidityAbort.length > 5);

  // 2. Unified Combined Mode
  const unified = knowledgeQueryGateway.synthesizeSignal({
    symbol: 'EUR/USD',
    timeframe: '1h',
    mode: 'UNIFIED_COMBINED',
    directionHint: 'SELL',
    spotPrice: 1.0850,
    atr: 0.0028,
    adx: 28,
    rvol: 1.5,
    hasFvg: true,
    hasOrderBlock: true,
    hasLiquiditySweep: true,
    hasStructureShift: true,
    candlestickPattern: 'Three Line Strike',
  });
  assert.equal(unified.status, 'AUTHORIZED');
  assert.equal(unified.direction, 'SELL');
  assert.ok(unified.takeProfit < unified.entryPrice && unified.entryPrice < unified.stopLoss, 'SELL TP < Entry < SL');
  assert.ok(unified.attribution.silosAligned.length >= 2, 'Unified mode synthesizes across multiple silos');
  assert.ok(unified.attribution.convergedPdfCount >= 1, 'Unified mode attributes converged PDF rules');
  assert.ok(unified.attribution.badges.length >= 2, 'Unified badges attached');

  // 3. Guardrails: Blackout, Spread Cap, Failure Memory
  const blockedNews = knowledgeQueryGateway.synthesizeSignal({
    symbol: 'EUR/USD',
    timeframe: '15m',
    mode: 'UNIFIED_COMBINED',
    spotPrice: 1.0850,
    atr: 0.0025,
    newsBlackoutActive: true,
    blackoutEventName: 'US CPI YoY',
  });
  assert.equal(blockedNews.status, 'BLOCKED_GUARDRAIL');
  assert.equal(blockedNews.preNewsBlackoutTriggered, true);

  const blockedSpread = knowledgeQueryGateway.synthesizeSignal({
    symbol: 'EUR/USD',
    timeframe: '15m',
    mode: 'UNIFIED_COMBINED',
    spotPrice: 1.0850,
    atr: 0.0025,
    spreadPips: 12,
    maxSpreadPips: 3.5,
  });
  assert.equal(blockedSpread.status, 'BLOCKED_GUARDRAIL');
  assert.equal(blockedSpread.spreadCapTriggered, true);

  const blockedFailure = knowledgeQueryGateway.synthesizeSignal({
    symbol: 'XAU/USD',
    timeframe: '15m',
    mode: 'UNIFIED_COMBINED',
    directionHint: 'BUY',
    spotPrice: 2650,
    atr: 5.0,
    recentInvalidatedPatterns: ['XAU/USD_BUY_FAILED_ORDER_BLOCK'],
  });
  assert.equal(blockedFailure.status, 'BLOCKED_GUARDRAIL');
  assert.equal(blockedFailure.failureMemoryTriggered, true);

  // 4. 1:1 Breakeven Ratchet & Immediate Structural Abort
  const ratchetCheck = knowledgeQueryGateway.evaluatePostEntryTickInvalidation({
    direction: 'BUY',
    entryPrice: 2650,
    currentStopLoss: 2642,
    breakevenTriggerPrice: 2658,
    latestPrice: 2658.5,
    latestCandleClose: 2658.2,
  });
  assert.equal(ratchetCheck.action, 'RATCHET_BREAKEVEN');
  assert.equal(ratchetCheck.updatedStopLoss, 2650);
  assert.equal(ratchetCheck.breakevenLocked, true);

  const abortCheck = knowledgeQueryGateway.evaluatePostEntryTickInvalidation({
    direction: 'BUY',
    entryPrice: 2650,
    currentStopLoss: 2650,
    breakevenTriggerPrice: 2658,
    latestPrice: 2649.1,
    latestCandleClose: 2648.8,
  });
  assert.equal(abortCheck.action, 'ABORT_IMMEDIATE_CLOSE');

  // 5. Hot reload & post-trade telemetry attribution
  const beforeGen = unifiedKnowledgeStore.getSanitizedSummary().hotReloadCount;
  const reloaded = knowledgeQueryGateway.hotReloadPdfBatch();
  assert.ok(reloaded.generation > beforeGen, 'Hot reload increments generation');

  const telRes = knowledgeQueryGateway.recordPostTradeOutcome({
    symbol: 'EUR/USD',
    direction: 'SELL',
    outcome: 'TP_HIT',
    rMultiple: 2.85,
    constituentUnifiedIds: [unified.attribution.badges[0].unifiedId],
  });
  assert.equal(telRes.recorded.outcome, 'TP_HIT');
  assert.ok(telRes.recorded.constituentPdfIds.length >= 0);

  console.log('--- Testing Layer 4: Module 12 Multi-Asset Scanner & Complete Analytical Reports ---');
  const scannerCoord = new SwarmCoordinator();
  const scanResults = scannerCoord.scanAllOpportunities();
  const totalUniverseCount = Object.keys(BASE_PRICES).length;
  assert.equal(scanResults.length, totalUniverseCount, `All ${totalUniverseCount} assets must populate without hidden rows`);
  const assetClassesPresent = new Set(scanResults.map((r) => r.assetClass));
  assert.ok(assetClassesPresent.has('FOREX'), 'Forex populated');
  assert.ok(assetClassesPresent.has('PRECIOUS_METALS'), 'Precious Metals populated');
  assert.ok(assetClassesPresent.has('ENERGY'), 'Energy populated');
  assert.ok(assetClassesPresent.has('INDIAN_MARKET'), 'Indian Market populated');
  assert.ok(assetClassesPresent.has('CRYPTO_EQUITIES'), 'Crypto & Equities populated');
  for (const row of scanResults) {
    assert.ok(row.analyticalReport?.executiveSummary, `Missing analytical report on ${row.pair}`);
    assert.ok(row.entryZoneMin === row.entryPrice && row.entryZoneMax === row.entryPrice, `Single-price entry invariant on ${row.pair}`);
    if (row.bias === 'BUY') assert.ok(row.stopLoss < row.entryPrice && row.entryPrice < row.takeProfit, `BUY geometry valid on ${row.pair}`);
    if (row.bias === 'SELL') assert.ok(row.takeProfit < row.entryPrice && row.entryPrice < row.stopLoss, `SELL geometry valid on ${row.pair}`);
  }

  console.log('--- Testing Layer 5: Time Dilation Theory KB, Adaptive Regime & Refactored Vision Collab ---');
  assert.ok(TIME_DILATION_CREDENTIALS_KB.length >= 4, 'Time Dilation KB credentials seeded');
  const syntheticTrendCandles: Candle[] = Array.from({ length: 42 }, (_, idx) => {
    const base = 3720 + idx * 1.4 + (idx === 41 ? -3.5 : 0);
    return {
      time: new Date(Date.UTC(2026, 11, 21, 13, 0) + idx * 900_000).toISOString(),
      timestamp: Date.UTC(2026, 11, 21, 13, 0) + idx * 900_000,
      open: Number((base - 1.2).toFixed(2)),
      high: Number((base + 2.8).toFixed(2)),
      low: Number((base - (idx === 41 ? 8.2 : 1.9)).toFixed(2)),
      close: Number((base + 1.9).toFixed(2)),
      volume: idx === 41 ? 2400 : 1200 + (idx % 5) * 90,
    };
  });
  const tdRes = evaluateTimeDilationTheory({
    candles: syntheticTrendCandles,
    symbol: 'XAU/USD',
    timeframe: '15m',
    atr: 5.5,
    htfBias: 'BULLISH',
  });
  assert.ok(tdRes.cycleMarkers.length >= 3, 'Time Dilation cycle markers built');
  assert.ok(tdRes.calibratedSlAtrBuffer >= 1.4, 'Structure-protected SL ATR cushion active');

  const regimeCheck = classifyAdaptiveMarketRegime({
    candles: syntheticTrendCandles,
    atr: 5.5,
  });
  assert.ok(['TRENDING', 'RANGING', 'HIGH_VOLATILITY_NEWS', 'LOW_LIQUIDITY_CONSOLIDATION'].includes(regimeCheck.regime));

  const isolatedTdEval = evaluateVisionStrategies({
    candles: syntheticTrendCandles,
    symbol: 'XAU/USD',
    timeframe: '15m',
    priceDecimals: 2,
    activeStrategies: ['time_dilation'],
    qualityFilter: 'A+_A_B',
    unifiedMode: false,
  });
  assert.equal(isolatedTdEval.executionMode, 'ISOLATED_SINGLE');
  assert.ok(isolatedTdEval.timeDilationEvaluation, 'Time Dilation telemetry attached');

  const collabEval = evaluateVisionStrategies({
    candles: syntheticTrendCandles,
    symbol: 'XAU/USD',
    timeframe: '15m',
    priceDecimals: 2,
    activeStrategies: ['ict', 'smc', 'order_flow', 'time_dilation', 'fusion'],
    qualityFilter: 'A+_A_B',
    unifiedMode: true,
  });
  assert.equal(collabEval.executionMode, 'UNIFIED_COMBINATION');
  assert.ok(collabEval.adaptiveRegime, 'Adaptive regime telemetry returned');
  assert.ok(getVisionEntryKnowledgeAuditTrails(5).length > 0, 'KB audit trail logged');

  console.log('ALL UNIFIED KNOWLEDGE BASE OVERHAUL TESTS PASSED!', {
    baselineActive: summary.baselineActiveCount,
    pdfDocs: summary.pdfDocumentsIngested,
    pdfPrimitives: summary.pdfPrimitivesExtracted,
    unifiedActive: summary.unifiedActiveCount,
    quarantined: summary.unifiedQuarantinedCount,
    enrichedComposites: summary.enrichedCompositeCount,
    confluenceEdges: summary.confluenceGraphEdgesCount,
    scannerAssetsPopulated: scanResults.length,
    timeDilationCycle: tdRes.nearestKeyCycleNumber,
    auditTrailsLogged: getVisionEntryKnowledgeAuditTrails(20).length,
  });
  process.exit(0);
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
