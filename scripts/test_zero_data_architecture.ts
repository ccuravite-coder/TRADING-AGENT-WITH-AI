/**
 * End-to-End Verification of:
 * 1. Complete Knowledge Base & History Wipe (Zero-Data State)
 * 2. Inert Strategy Shells (ICT & Multi-Strategy Toggles Produce Zero Entries/Credentials/Signals)
 * 3. OrderFlow & SwarmCoordinator Zero-Entry Reflection on Empty KB / HOLD
 * 4. API Endpoints (/api/system/reset, /api/knowledge, /api/ledger, /api/journal) Zero-Data Parity
 * 5. Fresh Concept Ingestion Cleanly Isolated & Re-Wipeable
 */
import { NextRequest } from 'next/server';
import { knowledgeEngine } from '../lib/knowledge/KnowledgeEngine';
import { unifiedKnowledgeStore } from '../lib/knowledge/UnifiedKnowledgeStore';
import { knowledgeQueryGateway } from '../lib/knowledge/KnowledgeQueryGateway';
import { postgresHybridStore } from '../lib/db/postgresHybridStore';
import { institutionalKnowledgeRepository } from '../lib/strategy-platform/InstitutionalKnowledgeRepository';
import { strategyRegistry } from '../lib/strategyRegistry';
import { diagnosticReasoningEngine } from '../lib/diagnosticReasoningEngine';
import { invalidCriteriaMemoryManager } from '../lib/invalidCriteriaMemory';
import { NewsMemoryStorageManager } from '../lib/newsMemoryStorage';
import { scalpingEngine } from '../lib/scalpingEngine';
import { JournalStorageManager } from '../lib/journalStorage';
import { INITIAL_PORTFOLIO } from '../lib/store';
import { unifiedLedgerService } from '../lib/ledger/UnifiedLedgerService';
import { evaluateVisionStrategies, evaluateEntryZoneModules } from '../lib/research/VisionStrategiesEngine';
import { evaluateEightMethodologiesAPlusIndex } from '../lib/strategy-platform/InstitutionalSetupIndex';
import { evaluateIndicatorEngine } from '../lib/indicators/IndicatorEngine';
import { SwarmCoordinator } from '../lib/agents/SwarmCoordinator';
import { orderFlowEngine } from '../lib/orderFlowEngine';
import { visionAtlasEngine } from '../lib/visionAtlasEngine';
import { strategyPlatformService } from '../lib/strategy-platform/StrategyPlatformService';
import { journalRiskAuditEngine } from '../lib/institutional/JournalRiskAuditEngine';
import { LiveMarketFeedManager } from '../lib/liveMarketFeed';
import { POST as systemResetPost } from '../app/api/system/reset/route';
import { GET as knowledgeGet } from '../app/api/knowledge/route';
import { GET as ledgerGet } from '../app/api/ledger/route';
import { GET as journalGet } from '../app/api/journal/route';
import type { Candle } from '../lib/types';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

function buildCandles(start: number, count: number): Candle[] {
  const out: Candle[] = [];
  let px = start;
  const base = Date.UTC(2026, 11, 20, 10, 0, 0);
  for (let i = 0; i < count; i++) {
    const step = i % 5 === 0 ? -1.1 : 1.7;
    const open = Number(px.toFixed(2));
    const close = Number((px + step).toFixed(2));
    out.push({
      time: new Date(base + i * 3600_000).toISOString(),
      timestamp: base + i * 3600_000,
      open,
      high: Number((Math.max(open, close) + 1.4).toFixed(2)),
      low: Number((Math.min(open, close) - 1.2).toFixed(2)),
      close,
      volume: 2800 + i * 60,
    });
    px = close;
  }
  return out;
}

async function main() {
  console.log('=== END-TO-END ZERO-DATA & INERT STRATEGY VERIFICATION ===');

  const candles = buildCandles(3500, 60);
  LiveMarketFeedManager.setCanonicalFeed('XAU/USD', '1h', candles);

  // 1. Execute System Wipe API
  const resetRes = await systemResetPost();
  const resetJson = await resetRes.json();
  assert(resetJson.success === true, 'POST /api/system/reset succeeded');

  // 2. Verify all KB & History Stores are exact ZERO
  const kbStats = knowledgeEngine.getTotalStats();
  assert(kbStats.totalCount === 0, `KB totalCount expected 0, got ${kbStats.totalCount}`);
  assert(kbStats.technicalCount === 0, `KB technicalCount expected 0, got ${kbStats.technicalCount}`);
  assert(kbStats.fundamentalCount === 0, `KB fundamentalCount expected 0, got ${kbStats.fundamentalCount}`);
  assert(kbStats.candlestickCount === 0, `KB candlestickCount expected 0, got ${kbStats.candlestickCount}`);
  assert(kbStats.dynamicConstraintCount === 0, `KB dynamicConstraintCount expected 0, got ${kbStats.dynamicConstraintCount}`);
  assert(kbStats.permanentlyPrunedCount === 0, `KB permanentlyPrunedCount expected 0, got ${kbStats.permanentlyPrunedCount}`);

  const auditReport = knowledgeEngine.getAuditReport();
  assert(auditReport.totalCorpusRulesAudited === 0, `Audit totalCorpusRulesAudited expected 0, got ${auditReport.totalCorpusRulesAudited}`);
  assert(auditReport.nseIndiaValidatedCount === 0, `NSE validated count expected 0, got ${auditReport.nseIndiaValidatedCount}`);

  const unifiedSummary = unifiedKnowledgeStore.getSanitizedSummary();
  assert(unifiedSummary.baselineActiveCount === 0, 'Unified baselineActiveCount === 0');
  assert(unifiedSummary.pdfDocumentsIngested === 0, 'pdfDocumentsIngested === 0');
  assert(unifiedSummary.pdfPrimitivesExtracted === 0, 'pdfPrimitivesExtracted === 0');
  assert(unifiedSummary.unifiedActiveCount === 0, 'unifiedActiveCount === 0');
  assert(unifiedSummary.telemetryStats.liveWinRatePct === 0, 'telemetry liveWinRatePct === 0');

  const hybridDiag = postgresHybridStore.getDiagnosticsSync();
  assert(hybridDiag.totalMethodologies === 0, 'HybridStore totalMethodologies === 0');
  assert(hybridDiag.activeMethodologies === 0, 'HybridStore activeMethodologies === 0');
  assert(hybridDiag.immutableReportsCount === 0, 'HybridStore immutableReportsCount === 0');
  assert(hybridDiag.knowledgeRepoTotalSetups === 0, 'HybridStore knowledgeRepoTotalSetups === 0');
  assert(hybridDiag.calibratedSubConceptsCount === 0, 'HybridStore calibratedSubConceptsCount === 0');

  const repoDiag = institutionalKnowledgeRepository.getDiagnostics();
  assert(repoDiag.verifiedSetupsCount === 0 && repoDiag.totalCatalogEvaluated === 0, 'Repo diagnostics zeroed');

  assert(strategyRegistry.getRegistryStats().totalStrategies === 0, 'StrategyRegistry totalStrategies === 0');
  assert(diagnosticReasoningEngine.getFailureStats().totalOperativeRules === 0, 'DiagnosticReasoning totalOperativeRules === 0');
  assert(invalidCriteriaMemoryManager.getActiveCount() === 0, 'InvalidCriteria activeCount === 0');
  assert(NewsMemoryStorageManager.getDailySummary().totalMemories === 0, 'NewsMemory totalMemories === 0');
  assert(JournalStorageManager.getJournals().length === 0, 'Journals length === 0');
  assert(INITIAL_PORTFOLIO.positions.length === 0 && INITIAL_PORTFOLIO.tradeHistory.length === 0 && INITIAL_PORTFOLIO.balance === 0, 'INITIAL_PORTFOLIO zeroed');
  assert(unifiedLedgerService.getSnapshot().closedTrades.length === 0 && unifiedLedgerService.getSnapshot().accountBalance === 0, 'UnifiedLedger zeroed');
  assert(scalpingEngine.pollScannerOpportunities().length === 0, 'ScalpingEngine returns 0 opportunities when KB empty');

  const jAudit = journalRiskAuditEngine.getSnapshot({ symbol: 'XAU/USD' });
  assert(jAudit.maeMfeAnalytics.trades.length === 0 && jAudit.darwinVaREngine.darwinScore === 0 && jAudit.tiltMeter.disciplineScore === 0, 'JournalRiskAudit zeroed');
  console.log('✅ 1. Full Wipe & Zero-Data State Verified Across All Stores');

  // 3. Verify API Endpoints reflect exact ZERO
  const kbApiRes = await knowledgeGet(new NextRequest('http://localhost/api/knowledge'));
  const kbApiJson = await kbApiRes.json();
  assert(kbApiJson.data.stats.totalCount === 0 && kbApiJson.data.totalReturned === 0, 'GET /api/knowledge returns 0');

  const ledgerApiRes = await ledgerGet();
  const ledgerApiJson = await ledgerApiRes.json();
  assert(ledgerApiJson.ledger.accountBalance === 0 && ledgerApiJson.ledger.closedTrades.length === 0, 'GET /api/ledger returns 0');

  const journalApiRes = await journalGet(new NextRequest('http://localhost/api/journal'));
  const journalApiJson = await journalApiRes.json();
  assert(journalApiJson.data.totalJournals === 0 && journalApiJson.data.journals.length === 0, 'GET /api/journal returns 0');
  console.log('✅ 2. Backend API Endpoints (/api/knowledge, /api/ledger, /api/journal) Return Exact Zero');

  // 4. Verify Toggling ICT / Multiple Strategies While KB Is Empty Produces ZERO Entries/Credentials/Signals
  const ictIsolated = evaluateVisionStrategies({
    candles,
    symbol: 'XAU/USD',
    timeframe: '1h',
    priceDecimals: 2,
    activeStrategies: ['ict'],
    qualityFilter: 'A+_A_B',
    unifiedMode: false,
  });
  assert(ictIsolated.filteredSetups.length === 0 && ictIsolated.primarySetup === null, 'ICT isolated produces 0 setups and null primarySetup');
  assert(ictIsolated.allQualifiedSetups.length === 0, 'ICT isolated allQualifiedSetups === 0');
  assert(ictIsolated.totalTodayByStrategy.ict === 0, 'ICT isolated totalTodayByStrategy.ict === 0');

  const multiUnified = evaluateVisionStrategies({
    candles,
    symbol: 'XAU/USD',
    timeframe: '1h',
    priceDecimals: 2,
    activeStrategies: ['ict', 'smc', 'price_action', 'elliott_wave', 'fusion'],
    qualityFilter: 'A+_A_B',
    unifiedMode: true,
  });
  assert(multiUnified.filteredSetups.length === 0 && multiUnified.primarySetup === null, 'Multi-strategy unified produces 0 setups');

  const ez = evaluateEntryZoneModules({ candles, symbol: 'XAU/USD', timeframe: '1h', priceDecimals: 2 });
  assert(ez.daily_sweep.length === 0 && ez.smc_entries.length === 0 && ez.long_term_swing.length === 0, 'EntryZones all empty');

  const aPlus = evaluateEightMethodologiesAPlusIndex({ symbol: 'XAU/USD', timeframe: '1h', candles, priceDecimals: 2, liveDataVerified: true });
  assert(aPlus.methodologies.ict.score === 0 && aPlus.methodologies.ict.direction === 'NEUTRAL' && aPlus.methodologies.ict.allEvaluatedSetups.length === 0, 'A+ Index ICT inert');
  assert(aPlus.multiStrategyConfluenceScore === 0, 'A+ Index multiStrategyConfluenceScore === 0');

  const indSummary = evaluateIndicatorEngine({
    activeMethodologies: ['ict_institutional', 'smc_concepts'],
    unifiedMode: false,
    candles,
    symbol: 'XAU/USD',
    timeframe: '1h',
  });
  assert(indSummary.primarySignal === null && indSummary.activeSignals.length === 0 && indSummary.dailyTotalSignalsCount === 0, 'IndicatorEngine inert when KB empty');

  const gwSig = knowledgeQueryGateway.synthesizeSignal({
    symbol: 'XAU/USD',
    timeframe: '1h',
    mode: 'SINGLE_STRATEGY_ISOLATION',
    isolatedSilo: 'ICT',
    spotPrice: candles[candles.length - 1].close,
    atr: 5,
  });
  assert(gwSig.direction === 'HOLD' && gwSig.entryPrice === 0 && gwSig.stopLoss === 0 && gwSig.takeProfit === 0 && gwSig.confidenceScore === 0, 'KnowledgeQueryGateway inert');

  const coordinator = new SwarmCoordinator();
  const swarmRes = await coordinator.runAutonomousCycle('XAU/USD', '1h', candles);
  assert(swarmRes.consensusDirection === 'HOLD' && swarmRes.overallConfidence === 0, 'SwarmCoordinator emits HOLD & 0 confidence');
  assert(!swarmRes.executionSignal.authorized && swarmRes.executionSignal.entry === 0 && swarmRes.executionSignal.stopLoss === 0 && swarmRes.executionSignal.takeProfit === 0 && swarmRes.executionSignal.lots === 0, 'SwarmCoordinator emits 0 entry/SL/TP/lots');

  const ofReport = orderFlowEngine.analyzeOrderFlow('XAU/USD');
  assert(!ofReport.dualConfirmation.isEntryAuthorized && ofReport.dualConfirmation.recommendedEntryPrice === 0 && ofReport.dualConfirmation.orderFlowAnchorStopLoss === 0, 'OrderFlowEngine inert');

  const ofHold = orderFlowEngine.deriveOrderFlowTradeCredentials({ symbol: 'XAU/USD', direction: 'HOLD', livePrice: 3550 });
  assert(ofHold.entryPrice === 0 && ofHold.stopLoss === 0 && ofHold.takeProfit === 0, 'deriveOrderFlowTradeCredentials returns 0 on HOLD');

  const vaPayload = visionAtlasEngine.generateAnalysisPayload('XAU/USD', '1h', candles);
  assert(vaPayload.multiFactorConfluence?.compositeScore === 0 && vaPayload.executionBlueprint.recommendedEntry === 0, 'VisionAtlasEngine inert');

  let platformBlocked = false;
  try {
    await strategyPlatformService.executeStrategyPipeline({ symbol: 'XAU/USD', timeframe: '1h', strategyId: 'ict', executionMode: 'SINGLE_STRATEGY', candles });
  } catch (e: any) {
    platformBlocked = String(e?.message || '').includes('KNOWLEDGE_BASE_EMPTY');
  }
  assert(platformBlocked, 'StrategyPlatformService blocks execution when KB is empty');
  console.log('✅ 3. Toggling ICT & Multi-Strategies While KB Empty Strictly Produces Zero Entries/Signals/Credentials');

  // 5. Verify Fresh Concept Ingestion Works Cleanly & Re-Wipe Works
  knowledgeEngine.ingestRules([
    {
      id: 'USER-TEST-ICT-01',
      category: 'TECHNICAL',
      subcategory: 'SMC & Liquidity',
      marketScope: 'GLOBAL',
      ruleName: 'User Added Fresh ICT Rule',
      conditionDescription: 'Fresh user-defined rule after zero-data reset',
      confidenceWeight: 9,
      expectedWinRate: 85.0,
      signalAction: 'BUY',
      invalidationCriteria: 'Close below swing low',
      structuralInvalidation: {
        anchorType: 'SWING_LOW_BUFFER',
        anchorOffsetPips: 2,
        invalidationPriceFormula: 'Close < SwingLow',
        structuralBoundaryDescription: 'Swing low boundary',
        trailingBreakevenTriggerPips: 10,
        maxPermissibleStopDistancePips: 25,
      },
      dynamicTargetLogic: {
        targetType: 'OPPOSING_LIQUIDITY_POOL',
        minimumRiskRewardRatio: 3.0,
        targetCalculationFormula: 'Entry + 3.0 * Risk',
        volatilityExpansionCoefficient: 1.5,
        dynamicExitRatchet: '1:1 Breakeven lock',
      },
      dynamicRiskProfile: {
        riskFirstPrecedence: true,
        proportionalSizingMethod: 'VOLATILITY_ADJUSTED_EQUITY_PERCENT',
        maxAccountRiskPercent: 1.5,
        expectedRoiPercent: 12.0,
      },
    },
  ]);
  const afterIngest = knowledgeEngine.getTotalStats();
  assert(afterIngest.totalCount === 1 && afterIngest.technicalCount === 1, 'Fresh user rule registered cleanly as sole source of truth (count = 1)');
  await systemResetPost();
  assert(knowledgeEngine.getTotalStats().totalCount === 0, 'Post-test wipe cleanly restored 0 state');

  // Verify persisted snapshot file on disk has zeroDataMode: true and zero strategies/reports/KB entries
  const fs = await import('node:fs');
  const path = await import('node:path');
  const snapPath = path.join(process.cwd(), '.qri_strategy_store', 'hybrid_store_snapshot.json');
  assert(fs.existsSync(snapPath), 'Zero-data snapshot file persisted on disk');
  const snapJson = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
  assert(
    snapJson.zeroDataMode === true &&
      snapJson.strategies.length === 0 &&
      snapJson.reports.length === 0 &&
      snapJson.auditLedger.length === 0 &&
      snapJson.knowledgeRepository.length === 0,
    'Disk snapshot enforces zeroDataMode=true with 0 strategies/reports/audits/KB setups across restarts'
  );
  console.log('✅ 4. Fresh Ingestion + Clean Re-Wipe + Restart Persistence Verified');
  console.log('\n🎉 ALL ZERO-DATA, INERT STRATEGY SHELL, AND SYNC INVARIANTS VERIFIED!');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ VERIFICATION FAILED:', err);
    process.exit(1);
  });
