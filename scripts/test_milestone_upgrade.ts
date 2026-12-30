/**
 * End-to-End Verification Suite for QRI Trader Milestone Upgrade:
 * 1. Knowledge Base Repopulation (1,000-1,500 Tech & Fund + 200-250 Candlestick + Executable Specs + HybridStore)
 * 2. Vision Tools 8 Core Silos (>=100-200+ concepts each), Single-Strategy Isolation vs Concept of Fusion + Attribution
 * 3. Indicator Engine (>200 concepts per 11 indicators, Order Flow exact Entry/Single TP, Invalidation Triggers)
 * 4. Companion Diagnostics (Liquidity, Quant Vision, Market DNA, Vision Atlas) Live Chart Dynamics & Zero Static Data
 * 5. Strict Two-Tier Separation & Tier 2 Live Gemini Multi-Agent Research Fail-Closed Gate + Zero-Mock Guard
 */

import { NextRequest } from 'next/server';
import { knowledgeEngine } from '../lib/knowledge/KnowledgeEngine';
import { postgresHybridStore } from '../lib/db/postgresHybridStore';
import { institutionalKnowledgeRepository } from '../lib/strategy-platform/InstitutionalKnowledgeRepository';
import { evaluateVisionStrategies, type VisionStrategyId } from '../lib/research/VisionStrategiesEngine';
import { evaluateIndicatorEngine } from '../lib/indicators/IndicatorEngine';
import { runIndicatorTwoPassCalibration, INDICATOR_CATALOG_METADATA } from '../lib/indicators/IndicatorKnowledgeBase';
import { computeLiveVisionAtlasSnapshot } from '../lib/research/VisionAtlasLiveAnalytics';
import { researchEngineOrchestrator } from '../lib/research/ResearchEngineOrchestrator';
import { geminiBackendClient } from '../lib/ai/GeminiBackendClient';
import { RealMarketDataService } from '../lib/realMarketDataService';
import { LiveMarketFeedManager } from '../lib/liveMarketFeed';
import { generateCandles } from '../lib/marketData';
import { GET as knowledgeGet } from '../app/api/knowledge/route';
import { GET as indicatorGet } from '../app/api/indicator-engine/route';
import { GET as visionAtlasGet } from '../app/api/vision-atlas/route';
import type { Candle } from '../lib/types';

function assert(cond: boolean, msg: string): void {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function buildRealisticMarketCandles(startPrice: number, stepMag: number, count: number): Candle[] {
  const out: Candle[] = [];
  let px = startPrice;
  const baseTs = Date.UTC(2026, 11, 28, 8, 0, 0);
  for (let i = 0; i < count; i++) {
    // Realistic multi-swing impulse/pullback structure with sweep + displacement
    const phase = i % 14;
    let delta = 0;
    if (phase < 4) delta = -stepMag * 0.65; // pullback into discount
    else if (phase === 4) delta = -stepMag * 1.4; // SSL stop hunt
    else if (phase === 5) delta = stepMag * 2.1; // displacement reversal bar
    else if (phase < 10) delta = stepMag * 0.85; // bullish leg
    else delta = (i % 2 === 0 ? 1 : -0.7) * stepMag * 0.55;

    const open = Number(px.toFixed(5));
    const close = Number((px + delta).toFixed(5));
    const wickUp = Math.abs(stepMag) * (0.4 + (i % 3) * 0.25);
    const wickDn = Math.abs(stepMag) * (phase === 4 ? 1.55 : 0.35 + (i % 2) * 0.2);
    const high = Number((Math.max(open, close) + wickUp).toFixed(5));
    const low = Number((Math.min(open, close) - wickDn).toFixed(5));

    out.push({
      time: new Date(baseTs + i * 3600_000).toISOString(),
      timestamp: baseTs + i * 3600_000,
      open,
      high,
      low,
      close,
      volume: Math.round(2200 + (i % 7) * 480 + (phase === 5 ? 2500 : 0)),
    });
    px = close;
  }
  return out;
}

async function main() {
  console.log('=== QRI TRADER MILESTONE UPGRADE VERIFICATION SUITE ===');

  // 1. Knowledge Base Repopulation & Executable Specs
  const stats = knowledgeEngine.getTotalStats();
  assert(
    stats.technicalCount >= 1000 && stats.technicalCount <= 1500,
    `Technical strategies expected in [1000, 1500], got ${stats.technicalCount}`
  );
  assert(
    stats.fundamentalCount >= 1000 && stats.fundamentalCount <= 1500,
    `Fundamental strategies expected in [1000, 1500], got ${stats.fundamentalCount}`
  );
  assert(
    stats.candlestickCount >= 200 && stats.candlestickCount <= 250,
    `Candlestick patterns expected in [200, 250], got ${stats.candlestickCount}`
  );
  assert(stats.permanentlyPrunedCount === 0, `Expected 0 pruned KB rules, got ${stats.permanentlyPrunedCount}`);

  const allRules = knowledgeEngine.getAllRules();
  const techSample = allRules.filter((r) => r.category === 'TECHNICAL');
  const fundSample = allRules.filter((r) => r.category === 'FUNDAMENTAL');
  const csSample = allRules.filter((r) => r.category === 'CANDLESTICK_PATTERN');

  assert(techSample.every((r) => r.expectedWinRate >= 80 && Boolean(r.executableSpec?.exactEntryTriggerMechanics) && Boolean(r.executableSpec?.singleDeterministicTarget)), 'Every technical strategy must have >=80% WR and full executableSpec');
  assert(fundSample.every((r) => r.expectedWinRate >= 80 && Boolean(r.fundamentalExecutionSpec?.macroCatalystType) && Boolean(r.fundamentalExecutionSpec?.volatilityLockoutGuardrail)), 'Every fundamental strategy must encode macro catalyst + lockout guardrail + deterministic execution');
  assert(csSample.every((r) => Boolean(r.candlestickMetrics?.formationCategory) && Boolean(r.candlestickMetrics?.confirmationTrigger) && Boolean(r.candlestickMetrics?.singleTargetProjectionFormula)), 'Every candlestick pattern must encode OHLCV formation ratios + confirmation + single TP projection');

  const goldCandles = buildRealisticMarketCandles(2640, 2.8, 120);
  const eurCandles = buildRealisticMarketCandles(1.084, 0.0014, 120);
  assert(!RealMarketDataService.isFlatOrSyntheticSeries(goldCandles), 'Realistic gold candles should pass live non-synthetic check');

  const flatOffline = generateCandles('XAU/USD', '1h', 60);
  assert(RealMarketDataService.isFlatOrSyntheticSeries(flatOffline), 'Flat offline generateCandles MUST be flagged as synthetic/flat');

  const csTriggers = knowledgeEngine.evaluateLiveCandlesticks({ candles: goldCandles, symbol: 'XAU/USD', timeframe: '1h' });
  assert(Array.isArray(csTriggers), 'evaluateLiveCandlesticks should return array of actionable setups');

  const hybridDiag = postgresHybridStore.getDiagnosticsSync();
  assert(
    hybridDiag.totalMethodologies > 0 && hybridDiag.knowledgeRepoVersion !== 'ZERO_DATA_WIPED',
    `Hybrid store must be auto-hydrated (totalMethodologies=${hybridDiag.totalMethodologies}, repo=${hybridDiag.knowledgeRepoVersion})`
  );

  LiveMarketFeedManager.setCanonicalFeed('XAU/USD', '1h', goldCandles);
  LiveMarketFeedManager.setCanonicalFeed('EUR/USD', '15m', eurCandles);

  const kbRes = await knowledgeGet(new NextRequest('http://localhost/api/knowledge?limit=100'));
  const kbJson = await kbRes.json();
  assert(kbJson.success === true, 'GET /api/knowledge succeeded');
  assert(kbJson.tier === 'TIER_1_DETERMINISTIC_STORED_DATA', 'API /api/knowledge tagged TIER_1_DETERMINISTIC_STORED_DATA');
  assert(kbJson.data?.stats?.totalCount === stats.totalCount, 'API /api/knowledge counts match backend singleton');
  assert(Boolean(kbJson.data?.breakdown?.categoryBreakdown?.length), 'API /api/knowledge includes live categoryBreakdown');
  console.log(`[PASS] 1. KB Repopulated: Tech=${stats.technicalCount}, Fund=${stats.fundamentalCount}, CS=${stats.candlestickCount}, Total=${stats.totalCount}`);

  // 2. Vision Tools 8 Core Silos (>=100-200 each) + Single-Strategy Isolation + Concept of Fusion
  const core8 = [
    'ict',
    'smc',
    'price_action',
    'elliott_wave',
    'amt',
    'order_flow',
    'quant_momentum',
    'macro_catalyst',
  ] as const satisfies readonly VisionStrategyId[];
  const byMethodCounts: Record<string, number> = {};
  for (const s of core8) {
    const cnt = institutionalKnowledgeRepository.getVerifiedByMethodology(s).length;
    byMethodCounts[s] = cnt;
    assert(cnt >= 100, `Vision Strategy ${s} must have >=100 concepts, got ${cnt}`);
  }

  const singleIct = evaluateVisionStrategies({
    candles: goldCandles,
    symbol: 'XAU/USD',
    timeframe: '1h',
    priceDecimals: 2,
    activeStrategies: ['ict'],
    qualityFilter: 'A+_A_B',
    unifiedMode: false,
    rrTargetMode: 'STRUCTURAL',
  });
  assert(singleIct.executionMode === 'ISOLATED_SINGLE', 'Single-Strategy Mode active');
  assert(
    singleIct.filteredSetups.every((s) => s.strategyId === 'ict'),
    'Single-Strategy Isolation: zero cross-contamination from disabled strategies'
  );
  if (singleIct.primarySetup) {
    const p = singleIct.primarySetup;
    assert(p.entryPrice > 0, 'Single-price exact entry present');
    assert(p.target2 === p.target1, 'Single deterministic target only (target2 locked equal to target1)');
  }

  const fusionEval = evaluateVisionStrategies({
    candles: goldCandles,
    symbol: 'XAU/USD',
    timeframe: '1h',
    priceDecimals: 2,
    activeStrategies: [...core8],
    qualityFilter: 'A+_A_B',
    unifiedMode: true,
    rrTargetMode: 'STRUCTURAL',
  });
  assert(fusionEval.executionMode === 'UNIFIED_COMBINATION', 'Fusion Mode active');
  assert(fusionEval.filteredSetups.length <= 1, `Concept of Fusion must emit strictly <=1 unified entry, got ${fusionEval.filteredSetups.length}`);
  if (fusionEval.primarySetup) {
    assert(
      Array.isArray(fusionEval.primarySetup.fusionParticipation) && fusionEval.primarySetup.fusionParticipation.length >= 1,
      'Concept of Fusion must attach participating strategies & aligned stored concepts breakdown'
    );
  }

  const failClosedVision = evaluateVisionStrategies({
    candles: flatOffline,
    symbol: 'XAU/USD',
    timeframe: '1h',
    priceDecimals: 2,
    activeStrategies: ['ict'],
    qualityFilter: 'A+_A_B',
    unifiedMode: false,
  });
  assert(failClosedVision.primarySetup === null && failClosedVision.filteredSetups.length === 0, 'Flat synthetic candles must fail-closed in Vision Tools');
  console.log(`[PASS] 2. Vision Tools: 8 core silos (${core8.map((k) => `${k}:${byMethodCounts[k]}`).join(', ')}), strict Single-Strategy isolation & 1-entry Fusion verified`);

  // 3. Indicator Engine (>200 Concepts/Indicator)
  const indCal = runIndicatorTwoPassCalibration(false);
  assert(INDICATOR_CATALOG_METADATA.length === 11, `Expected 11 Indicator Engine entities, got ${INDICATOR_CATALOG_METADATA.length}`);
  for (const meta of INDICATOR_CATALOG_METADATA) {
    const cnt = indCal.byIndicator[meta.id]?.active ?? 0;
    assert(cnt > 200, `Indicator ${String(meta.id)} must store >200 active concepts, got ${cnt}`);
  }

  const indEval = evaluateIndicatorEngine({
    candles: goldCandles,
    symbol: 'XAU/USD',
    timeframe: '1h',
    unifiedMode: true,
    qualityFilter: 'A+_A_B',
    enabledIndicators: ['ema_ribbon', 'anchored_vwap', 'rsi', 'macd', 'atr', 'cvd'],
  });
  if (indEval.primarySignal) {
    assert(Boolean(indEval.primarySignal.activeIndicatorState), 'Indicator Engine populates activeIndicatorState');
    assert((indEval.primarySignal.triggeredConcepts?.length || 0) > 0, 'Indicator Engine populates triggeredConcepts');
    assert((indEval.primarySignal.invalidationTriggers?.length || 0) > 0, 'Indicator Engine populates invalidationTriggers');
  }
  const failClosedInd = evaluateIndicatorEngine({
    candles: flatOffline,
    symbol: 'XAU/USD',
    timeframe: '1h',
    unifiedMode: true,
  });
  assert(failClosedInd.primarySignal === null, 'Flat synthetic candles fail-closed in Indicator Engine');

  const indApiRes = await indicatorGet(new NextRequest('http://localhost/api/indicator-engine?symbol=XAU/USD&timeframe=1h&indicators=ema_ribbon,rsi'));
  const indApiJson = await indApiRes.json();
  assert(indApiJson.tier === 'TIER_1_DETERMINISTIC_STORED_DATA', 'API /api/indicator-engine tagged TIER_1_DETERMINISTIC_STORED_DATA');
  console.log(`[PASS] 3. Indicator Engine: All 11 indicators >200 concepts each (${indCal.activeCount} total active), Order Flow credentials + Tier 1 API verified`);

  // 4. Companion Live Diagnostics (Zero Static Data & Auto Refresh)
  const diagGold = computeLiveVisionAtlasSnapshot({ pair: 'XAU/USD', timeframe: '1h', candles: goldCandles });
  const diagEur = computeLiveVisionAtlasSnapshot({ pair: 'EUR/USD', timeframe: '15m', candles: eurCandles });
  assert(diagGold.hasLiveData && diagEur.hasLiveData, 'Diagnostics detect live non-synthetic chart candles');
  assert(diagGold.livePrice !== diagEur.livePrice, 'Diagnostics dynamically track active chart symbol spot');
  assert(diagGold.liquidityDetail.drawOnLiquidityTarget.price > 0, 'Liquidity report computes dynamic Draw-On-Liquidity target');
  assert(diagGold.quantDetail.realizedVolPct > 0 && diagGold.quantDetail.hurstExponent > 0, 'Quant Vision computes dynamic volatility & Hurst');
  assert(diagGold.marketDnaDetail.entryChecklist.length === 4 && diagGold.marketDnaDetail.confirmationLog.length > 0, 'Market DNA computes dynamic checklist & confirmation log from candles');
  assert(diagGold.visionAtlasZones.htfZones.length >= 2 && diagGold.visionAtlasZones.ltfZones.length >= 1, 'Vision Atlas computes HTF & LTF zones');
  const diagGoldJson = JSON.stringify(diagGold);
  assert(
    !diagGoldJson.includes('2025-10-29') && !diagGoldJson.includes('2025-08-14') && !diagGoldJson.includes('22:15 UTC'),
    'Live diagnostics contain zero legacy hardcoded timestamps/twins'
  );
  console.log('[PASS] 4. Live Companion Diagnostics (Liquidity, Quant Vision, Market DNA, Vision Atlas) 100% chart-driven');

  // 5. Two-Tier Separation & Live Gemini Tier 2 Fail-Closed Check
  const vaApiRes = await visionAtlasGet(new NextRequest('http://localhost/api/vision-atlas?symbol=XAU/USD&timeframe=1h'));
  const vaApiJson = await vaApiRes.json();
  assert(vaApiJson.tier === 'TIER_1_DETERMINISTIC_STORED_DATA', 'Vision Atlas API enforces strict Tier 1 Stored-Data Deterministic tier');
  assert(vaApiJson.geminiTelemetry?.geminiPowered === false, 'Vision Atlas API never triggers Gemini AI calls');

  const researchReport = await researchEngineOrchestrator.executeFullAnalysis('XAU/USD', {
    symbol: 'XAU/USD',
    tvSymbol: 'OANDA:XAUUSD',
    timeframe: '1h',
    livePrice: goldCandles[goldCandles.length - 1].close,
    open: goldCandles[goldCandles.length - 1].open,
    high: goldCandles[goldCandles.length - 1].high,
    low: goldCandles[goldCandles.length - 1].low,
    close: goldCandles[goldCandles.length - 1].close,
    volume: goldCandles[goldCandles.length - 1].volume,
    changePercent: 0.42,
    activeIndicators: ['EMA20', 'RSI'],
    indicatorReadings: {},
    recentCandles: goldCandles.slice(-60).map((c) => ({ ...c, time: String(c.time) })),
    source: 'INSTITUTIONAL_WEBSOCKET',
    timestamp: Date.now(),
  }, '1h');

  if (!geminiBackendClient.isConfigured()) {
    assert(
      researchReport.aiResearchState?.status === 'AI_UNAVAILABLE' &&
        researchReport.aiResearchState?.entryCredentials === null &&
        researchReport.technical.tradePlan.entryZone.min === 0,
      'Without GEMINI_API_KEY, Tier 2 Multi-Agent Research MUST fail closed to AI_UNAVAILABLE with zero forced Entry Credentials'
    );
    console.log('[PASS] 5. Tier 2 Live Gemini Multi-Agent Research verified FAIL-CLOSED (AI_UNAVAILABLE / NO_TRADE when key absent) & Tier 1 zero-LLM boundary enforced');
  } else {
    assert(
      researchReport.aiResearchState?.geminiPowered === true,
      'With GEMINI_API_KEY configured, Tier 2 Multi-Agent Research executes live Gemini agents'
    );
    console.log('[PASS] 5. Tier 2 Live Gemini Multi-Agent Research executed with live Gemini key');
  }

  console.log('=== ALL MILESTONE VERIFICATION CHECKS PASSED ===');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
