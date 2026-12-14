/**
 * Comprehensive Verification of:
 * 1. PostgreSQL + JSONB Hybrid Strategy Store & Containment Queries
 * 2. Decoupled Modular Strategy Adapters + Real-Time Fusion Mode Execution
 * 3. Deterministic Confluence Filtering, Profit-to-Drawdown Validation & Strict Rejection
 * 4. Legacy Strategy Auditing, Pruning & High-Yield Replacement
 * 5. Timestamped Immutable SHA-256 Reports & Cross-System Propagation
 * 6. External Credible Data Ingestion, Normalization & Permission Connectivity
 * 7. VisionStrategiesEngine & ResearchEngineOrchestrator End-to-End Integration
 * 8. Targeted Context / Modular File Targeting Script Verification
 */

import { execSync } from 'node:child_process';
import { postgresHybridStore } from '../lib/db/postgresHybridStore';
import { normalizeMarketForAdapters, strategyAdapterRegistry } from '../lib/strategy-platform/StrategyAdapters';
import { confluenceRiskGate } from '../lib/strategy-platform/ConfluenceRiskGate';
import { strategyLifecycleManager } from '../lib/strategy-platform/StrategyLifecycleManager';
import { immutableReportHub } from '../lib/strategy-platform/ImmutableReportHub';
import { strategyPlatformService } from '../lib/strategy-platform/StrategyPlatformService';
import { externalSourceHub } from '../lib/connectors/ExternalSourceHub';
import { unifiedEventBus } from '../lib/unifiedEventBus';
import { mt5BridgeEngine } from '../lib/mt5/MT5BridgeEngine';
import { LiveMarketFeedManager } from '../lib/liveMarketFeed';
import {
  evaluateVisionStrategies,
  lockVisionSetup,
  unlockVisionSetup,
} from '../lib/research/VisionStrategiesEngine';
import { researchEngineOrchestrator } from '../lib/research/ResearchEngineOrchestrator';
import { evaluateEightMethodologiesAPlusIndex } from '../lib/strategy-platform/InstitutionalSetupIndex';
import type { Candle } from '../lib/types';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

function buildInstitutionalBullishCandles(startPrice: number, count: number): Candle[] {
  const baseTs = Date.UTC(2026, 11, 10, 8, 0, 0);
  const candles: Candle[] = [];
  let px = startPrice;
  for (let i = 0; i < count; i++) {
    // Include subtle sweep + displacement FVG bars near the end so rule trees light up deterministically
    const isSweepBar = i === count - 4;
    const isImpulse = i >= count - 3;
    const step = isSweepBar ? -2.2 : isImpulse ? 5.8 : (i % 5 === 0 ? -0.9 : 1.4);
    const open = Number(px.toFixed(2));
    const close = Number((px + step).toFixed(2));
    const low = Number((Math.min(open, close) - (isSweepBar ? 4.5 : 0.6)).toFixed(2));
    const high = Number((Math.max(open, close) + (isImpulse ? 1.8 : 0.8)).toFixed(2));
    candles.push({
      time: new Date(baseTs + i * 3600_000).toISOString(),
      timestamp: baseTs + i * 3600_000,
      open,
      high,
      low,
      close,
      volume: isImpulse ? 6400 + i * 150 : 2100 + i * 40,
    });
    px = close;
  }
  return candles;
}

async function main() {
  console.log('=== QRI INSTITUTIONAL STRATEGY PLATFORM VERIFICATION ===');

  const candles = buildInstitutionalBullishCandles(3480, 60);
  LiveMarketFeedManager.setCanonicalFeed('XAU/USD', '1h', candles);

  // 1. Hybrid PostgreSQL + JSONB Store & Containment Querying
  await postgresHybridStore.ensureReady();
  const initialActive = await postgresHybridStore.queryStrategiesJsonb({ status: 'ACTIVE' });
  assert(initialActive.length >= 9, `Expected >=9 seeded active strategies, got ${initialActive.length}`);

  const jsonbFiltered = await postgresHybridStore.queryStrategiesJsonb({
    parameterContains: { fvgLookbackBars: 24 },
  });
  assert(jsonbFiltered.some((s) => s.id === 'ict'), 'JSONB containment query locates ICT parameter library');
  console.log(`✅ 1. Hybrid Store Ready (${postgresHybridStore.getDiagnosticsSync().storageBackend}), Active=${initialActive.length}`);

  // 2. External Data Connector Permissions, SSRF Block & Payload Normalization
  let blockedSsrf = false;
  try {
    externalSourceHub.registerConnector({
      providerName: 'Illegal Local Metadata Probe',
      category: 'CUSTOM_REST',
      authType: 'NONE',
      endpointTemplate: 'http://169.254.169.254/latest/meta-data',
      allowedDomains: ['169.254.169.254'],
      permissionScope: { allowLiveSync: true },
      fieldMapping: { metricType: 'CUSTOM_ALPHA' },
    });
  } catch {
    blockedSsrf = true;
  }
  assert(blockedSsrf, 'ExternalSourceHub blocked non-HTTPS / private metadata endpoint');

  const syncSample = await externalSourceHub.syncConnector({
    connectorId: 'conn_binance_funding',
    symbol: 'XAU/USD',
    sampleOverridePayload: { lastFundingRate: '0.00025' },
  });
  assert(syncSample.success && syncSample.metric !== undefined, 'External connector normalized sample funding payload');
  assert(syncSample.metric!.normalizedScore === 25, `Normalized score expected 25, got ${syncSample.metric!.normalizedScore}`);

  // Revoke permission & verify enforcement
  externalSourceHub.updateConnectorPermissions('conn_binance_funding', { enabled: false });
  const revokedRes = await externalSourceHub.syncConnector({
    connectorId: 'conn_binance_funding',
    symbol: 'XAU/USD',
    sampleOverridePayload: { lastFundingRate: '0.0001' },
  });
  assert(!revokedRes.success, 'Revoked permission blocks external connector sync');
  externalSourceHub.updateConnectorPermissions('conn_binance_funding', { enabled: true });
  console.log('✅ 2. ExternalSourceHub Permissions, SSRF Block & Normalization Verified');

  // 3. Decoupled Adapter Execution + Single Strategy + Fusion Mode + EventBus/MT5/Report Propagation
  let receivedBusReportId = '';
  const unsub = unifiedEventBus.subscribe('EXECUTION_REPORT_PUBLISHED', (evt) => {
    receivedBusReportId = evt.report.reportId;
  });

  const singleExec = await strategyPlatformService.executeStrategyPipeline({
    symbol: 'XAU/USD',
    timeframe: '1h',
    strategyId: 'ict',
    executionMode: 'SINGLE_STRATEGY',
    candles,
    accountEquityUsd: 100_000,
    syncCorpusFirst: true,
  });

  assert(singleExec.candidate.adapterKey === 'ict-adapter', 'Single adapter executed ict-adapter');
  assert(singleExec.candidate.ruleTrace.totalNodesCount >= 5, 'ICT rule tree evaluated >= 5 nodes');
  assert(singleExec.verdict.structuralStopLots > 0, `Structural stop-lots positive (${singleExec.verdict.structuralStopLots})`);
  assert(singleExec.verdict.profitToDrawdownRatio >= 2.0, `Profit-to-Drawdown ratio >= 2.0 (${singleExec.verdict.profitToDrawdownRatio})`);
  assert(Object.isFrozen(singleExec.report), 'Execution report is Object.frozen immutable');
  assert(singleExec.report.reportHash.length >= 16, 'Execution report carries cryptographic digest');
  assert(receivedBusReportId === singleExec.report.reportId, 'Report propagated cleanly via UnifiedEventBus');
  assert(
    mt5BridgeEngine.getVerifiedReportSnapshots(5).some((r) => r.reportId === singleExec.report.reportId),
    'Report propagated cleanly to MT5BridgeEngine'
  );
  unsub();

  const fusionExec = await strategyPlatformService.executeStrategyPipeline({
    symbol: 'XAU/USD',
    timeframe: '1h',
    executionMode: 'FUSION',
    candles,
    accountEquityUsd: 100_000,
  });
  assert(fusionExec.executionMode === 'FUSION', 'Fusion execution mode recorded');
  assert((fusionExec.componentCandidates?.length ?? 0) >= 4, 'Fusion evaluated multiple modular component adapters');
  console.log(`✅ 3. Adapters & Fusion Verified | Fusion P/DD=${fusionExec.verdict.profitToDrawdownRatio}x | Lots=${fusionExec.verdict.structuralStopLots}`);

  // 4. Deterministic Risk & Confluence Rejection Gate
  const market = normalizeMarketForAdapters({
    symbol: 'XAU/USD',
    timeframe: '1h',
    candles,
    externalMetrics: externalSourceHub.getNormalizedMetrics('XAU/USD'),
  });
  const legacyDoc = { ...postgresHybridStore.getStrategyByIdSync('legacy_naked_rsi_fade')!, status: 'ACTIVE' as const };
  const weakCand = strategyAdapterRegistry.executeSingleAdapter(market, legacyDoc)!;
  const rejectedVerdict = confluenceRiskGate.validateAndBuildVerdict({
    candidate: { ...weakCand, winProbability: 48, confluenceScore: 42 },
    methodology: {
      ...legacyDoc,
      riskBoundaries: { ...legacyDoc.riskBoundaries, minProfitToDrawdownRatio: 2.5, maxDrawdownPct: 5.0 },
    },
    market,
  });
  assert(!rejectedVerdict.accepted && rejectedVerdict.status !== 'ACCEPTED', 'Deterministic gate rejected sub-threshold strategy');
  assert(rejectedVerdict.rejectionReasons.length >= 2, 'Rejection reasons documented explicitly');

  const rejectedReport = immutableReportHub.generateAndPropagateReport({
    executionMode: 'SINGLE_STRATEGY',
    candidate: { ...weakCand, winProbability: 48, confluenceScore: 42 },
    verdict: rejectedVerdict,
    market,
  });
  assert(rejectedReport.status !== 'ACCEPTED' && rejectedReport.direction === 'HOLD', 'Rejected immutable report freezes direction to HOLD');
  console.log(`✅ 4. Deterministic Confluence & Risk Rejection Verified (${rejectedVerdict.rejectionReasons.length} guards triggered)`);

  // 5. Strategy Auditing, Legacy Pruning & High-Yield Replacement (idempotent across repeated runs)
  const existingLegacy = postgresHybridStore.getStrategyByIdSync('legacy_naked_rsi_fade')!;
  if (existingLegacy.status !== 'ACTIVE') {
    strategyLifecycleManager.ingestStrategyMethodology({
      ...existingLegacy,
      id: 'legacy_test_audit_target',
      slug: 'legacy-test-audit-target',
      status: 'ACTIVE',
      winRate: 45.0,
      profitFactor: 1.15,
      maxDrawdownPct: 12.0,
      profitToDrawdownRatio: 0.75,
      credibilityScore: 0.40,
    });
    // Ensure a test weak record bypasses ingest gate directly via store to exercise auditPruneAndReplaceStrategies
    postgresHybridStore.upsertStrategySync({
      ...existingLegacy,
      id: 'legacy_test_audit_target',
      slug: 'legacy-test-audit-target',
      status: 'ACTIVE',
      winRate: 45.0,
      profitFactor: 1.15,
      maxDrawdownPct: 12.0,
      profitToDrawdownRatio: 0.75,
      credibilityScore: 0.40,
      pruneReason: undefined,
      replacedById: undefined,
    });
  }
  const auditResult = await strategyLifecycleManager.auditPruneAndReplaceStrategies();
  assert(auditResult.prunedStrategies.length >= 1, `Expected >=1 legacy strategy pruned/replaced, got ${auditResult.prunedStrategies.length}`);
  const auditedLegacy =
    postgresHybridStore.getStrategyByIdSync('legacy_test_audit_target') ??
    postgresHybridStore.getStrategyByIdSync('legacy_naked_rsi_fade')!;
  assert(
    (auditedLegacy.status === 'REPLACED' || auditedLegacy.status === 'PRUNED') && Boolean(auditedLegacy.replacedById),
    `Legacy strategy marked ${auditedLegacy.status} with replacement link`
  );
  console.log(`✅ 5. Strategy Audit & Replacement Verified (Pruned=${auditResult.prunedStrategies.length}, Active=${auditResult.activeStrategiesCount})`);

  // 6. VisionStrategiesEngine (Single Mode Isolation + Unified Deduplication) & 144+ Stored Knowledge Repository
  const isolatedIctSummary = evaluateVisionStrategies({
    candles,
    symbol: 'XAU/USD',
    timeframe: '1h',
    priceDecimals: 2,
    activeStrategies: ['ict'],
    qualityFilter: 'A+_A_B',
    unifiedMode: false,
  });
  assert(
    isolatedIctSummary.filteredSetups.every((s) => s.strategyId === 'ict') &&
      isolatedIctSummary.allQualifiedSetups.every((s) => s.strategyId === 'ict'),
    'Single methodology mode strictly isolates evaluation to ICT with zero cross-methodology leakage'
  );
  assert(
    isolatedIctSummary.aPlusIndex?.methodologies.smc.allEvaluatedSetups.length === 0,
    'Single methodology mode leaves inactive methodologies dormant in Setup Index'
  );

  const visionSummary = evaluateVisionStrategies({
    candles,
    symbol: 'XAU/USD',
    timeframe: '1h',
    priceDecimals: 2,
    activeStrategies: ['ict', 'smc', 'fusion'],
    qualityFilter: 'A+_A_B',
    unifiedMode: true,
  });
  assert((visionSummary.adapterDiagnostics?.evaluatedAdapters ?? 0) >= 5, 'VisionStrategiesEngine evaluated >=5 modular adapters');
  assert(
    visionSummary.filteredSetups.length <= 1,
    `Unified Combination Mode synthesizes and deduplicates into <=1 signal (got ${visionSummary.filteredSetups.length})`
  );
  assert(Boolean(visionSummary.aPlusIndex), 'VisionStrategiesEngine populated 8-methodology A+ Setup Index');
  assert(
    Object.keys(visionSummary.aPlusIndex!.methodologies).length === 8,
    `Expected all 8 core methodologies indexed, got ${Object.keys(visionSummary.aPlusIndex!.methodologies).length}`
  );
  for (const s of visionSummary.allQualifiedSetups) {
    assert(s.target1 === s.target2, `Single-target invariant violated on ${s.id}: target1=${s.target1} vs target2=${s.target2}`);
  }

  const aPlusStandalone = evaluateEightMethodologiesAPlusIndex({
    symbol: 'XAU/USD',
    timeframe: '1h',
    candles,
    priceDecimals: 2,
    liveDataVerified: true,
  });
  const eightMethIds = [
    'ict',
    'smc',
    'price_action',
    'elliott_wave',
    'amt',
    'order_flow',
    'quant_momentum',
    'macro_catalyst',
  ] as const;
  for (const methId of eightMethIds) {
    const methCount = aPlusStandalone.methodologies[methId].allEvaluatedSetups.length;
    assert(methCount >= 18, `Expected >=18 indexed setups for ${methId}, got ${methCount}`);
    const fastCached = postgresHybridStore.getVerifiedSubConceptsByMethodologySync(methId);
    assert(fastCached.length >= 18, `Expected >=18 O(1) cached setups for ${methId}, got ${fastCached.length}`);
  }
  assert(aPlusStandalone.volumeProfile.poc > 0 && aPlusStandalone.volumeProfile.anchoredVwap > 0, 'AMT computes live POC & Anchored VWAP');
  assert(Boolean(aPlusStandalone.calibrationSummary), 'A+ Index exposes historical calibration summary');
  assert(aPlusStandalone.calibrationSummary!.verifiedCount >= 144, `Expected >=144 verified multi-year setups, got ${aPlusStandalone.calibrationSummary!.verifiedCount}`);
  assert(aPlusStandalone.calibrationSummary!.purgedCount >= 16, `Expected >=16 purged heuristics, got ${aPlusStandalone.calibrationSummary!.purgedCount}`);

  // Verify immediate structural invalidation exit clears locked setups when structure invalidates
  const seedForInv = isolatedIctSummary.filteredSetups[0] || visionSummary.filteredSetups[0];
  if (seedForInv) {
    const lockTestStrat = seedForInv.strategyId === 'fusion' ? 'fusion' : 'ict';
    lockVisionSetup('XAU/USD', { ...seedForInv, strategyId: lockTestStrat });
    const invBreachPx =
      seedForInv.direction === 'BUY' ? seedForInv.stopLoss - 5 : seedForInv.stopLoss + 5;
    const breachedCandles = [
      ...candles.slice(0, -1),
      {
        ...candles[candles.length - 1],
        low: Math.min(candles[candles.length - 1].low, invBreachPx),
        high: Math.max(candles[candles.length - 1].high, invBreachPx),
        close: invBreachPx,
      },
    ];
    const postInvalidation = evaluateVisionStrategies({
      candles: breachedCandles,
      symbol: 'XAU/USD',
      timeframe: '1h',
      priceDecimals: 2,
      activeStrategies: [lockTestStrat],
      qualityFilter: 'A+_A_B',
      unifiedMode: lockTestStrat === 'fusion',
    });
    assert(
      !postInvalidation.filteredSetups.some((s) => s.id === seedForInv.id && s.isLocked),
      'Structural invalidation breach immediately closes/unlocks active setup'
    );
    unlockVisionSetup('XAU/USD', lockTestStrat);
  }

  const dbCalibrated = postgresHybridStore.listCalibratedSubConceptsSync();
  assert(dbCalibrated.length >= 140, `Expected >=140 DB calibrated sub-concepts, got ${dbCalibrated.length}`);
  const verifiedSubRows = dbCalibrated.filter((r) => r.calibrationStatus === 'VERIFIED');
  assert(
    verifiedSubRows.every((r) => r.winRatePct >= 60 && r.expectancyR > 0 && r.calibratedSlAtrBuffer >= 0.55),
    'All verified DB sub-concepts satisfy >=60% WR, >0 expectancy, and calibrated SL buffer'
  );
  const legacyDefaults = [
    postgresHybridStore.getStrategyByIdSync('legacy_naked_rsi_fade'),
    postgresHybridStore.getStrategyByIdSync('legacy_ema_cross_chop'),
  ];
  assert(legacyDefaults.some((l) => l && (l.status === 'PRUNED' || l.status === 'REPLACED')), 'Legacy heuristic models purged from active pool');

  const researchReport = await researchEngineOrchestrator.executeFullAnalysis('XAU/USD', undefined, '1h', {
    executionMode: 'FUSION',
  });
  assert(Boolean(researchReport.strategyExecution?.immutableReportId), 'ResearchEngineOrchestrator attached immutableReportId');
  assert((researchReport.strategyExecution?.structuralStopLots ?? 0) > 0, 'ResearchEngineOrchestrator attached structuralStopLots');
  assert((researchReport.concurrentDebate?.roleCrossChecks.length ?? 0) === 5, 'Concurrent debate evaluated all 5 subagent roles');
  assert(Boolean(researchReport.concurrentDebate?.calibrationAudit), 'ResearchEngineOrchestrator attached calibrationAudit telemetry');
  assert(Boolean(researchReport.mtfAlignment), 'ResearchEngineOrchestrator attached MTF alignment gate telemetry');
  console.log(
    `✅ 6. Vision 8-Methodology A+ Index, Sub-Concept Backtest (${aPlusStandalone.calibrationSummary!.verifiedCount} Verified / ${aPlusStandalone.calibrationSummary!.purgedCount} Purged) & Debate Verified (Report=${researchReport.strategyExecution?.immutableReportId})`
  );

  // 7. Targeted Context & Modular File Targeting Verification
  const ctxOut = execSync(
    'node scripts/targeted_context.mjs --files lib/db/postgresHybridStore.ts,lib/strategy-platform/StrategyAdapters.ts --diff-slices',
    { encoding: 'utf8' }
  );
  const ctxJson = JSON.parse(ctxOut);
  assert(ctxJson.mode === 'TARGETED_SCOPE', 'Targeted context resolved TARGETED_SCOPE');
  assert(
    ctxJson.matchedDomains.includes('Hybrid Strategy Store, Adapters, Reports & External Connectors'),
    'Targeted context matched new modular domain'
  );
  console.log('✅ 7. Targeted Context & Modular File Targeting Verified');

  console.log('\n🎉 ALL INSTITUTIONAL STRATEGY PLATFORM TESTS PASSED SUCCESSFULLY!');
  process.exit(0);
}

main().catch((err) => {
  console.error('❌ TEST FAILED:', err);
  process.exit(1);
});
