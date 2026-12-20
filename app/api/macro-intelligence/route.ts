import { NextRequest, NextResponse } from 'next/server';
import { macroIntelligenceEngine, HIGH_IMPACT_MACRO_CATALYSTS } from '@/lib/macroIntelligenceEngine';
import { dynamicTieredSourceDirectory } from '@/lib/dynamicTieredSourceDirectory';
import { macroTelemetryBridge } from '@/lib/macroTelemetryBridge';
import { eventDrivenRiskProtocols } from '@/lib/eventDrivenRiskProtocols';
import { eventDrivenMacroTelemetryEngine } from '@/lib/eventDrivenMacroTelemetryEngine';
import { historicalTickDataRepository } from '@/lib/historicalTickDataRepository';
import { deterministicEntityExtractor } from '@/lib/deterministicEntityExtractor';
import { preEventDeepResearchEngine } from '@/lib/preEventDeepResearchEngine';
import { PDF_MACRO_CATALYST_RULES, PDF_MANUAL_METADATA } from '@/lib/macroPdfRuleBank';
import { hydrateServerSymbolFeed } from '@/lib/serverMarketHydrator';
import { CurrencyPair, MacroCatalystCategory } from '@/lib/types';
import { BASE_PRICES } from '@/lib/marketData';
import { geminiBackendClient } from '@/lib/ai/GeminiBackendClient';
import { knowledgeQueryGateway } from '@/lib/knowledge/KnowledgeQueryGateway';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const category = searchParams.get('category') as MacroCatalystCategory | 'ALL' | null;
    const eventId = searchParams.get('eventId');
    const action = searchParams.get('action');
    const symbolParam = (searchParams.get('symbol') || 'XAU/USD') as CurrencyPair;

    await hydrateServerSymbolFeed(symbolParam, '1h', 40);

    // Sub-action: get telemetry bridge status
    if (action === 'TELEMETRY_BRIDGE') {
      const bridgeState = macroTelemetryBridge.getBridgeState(symbolParam);
      return NextResponse.json({
        success: true,
        data: bridgeState,
      });
    }

    // Sub-action: get historical tick performance & risk governance telemetry
    if (action === 'HISTORICAL_TICK_TELEMETRY') {
      const perf = historicalTickDataRepository.evaluateEventPerformance(
        eventId || 'fomc-rate-decision',
        symbolParam
      );
      const audit = eventDrivenMacroTelemetryEngine.getRecentTelemetryAudit();
      return NextResponse.json({
        success: true,
        data: {
          performance: perf,
          auditLog: audit,
        },
      });
    }

    // Sub-action: get tiered source directory manifest
    if (action === 'TIERED_DIRECTORY') {
      const summary = dynamicTieredSourceDirectory.getDirectorySummary();
      const allSources = dynamicTieredSourceDirectory.getAllSources();
      return NextResponse.json({
        success: true,
        data: {
          summary,
          sources: allSources,
        },
      });
    }

    if (action === 'PRE_EVENT_SCAN') {
      const scan = await preEventDeepResearchEngine.executePreEventScan(
        symbolParam,
        eventId || 'fomc-rate-decision',
        { bypassCache: searchParams.get('refresh') === '1' }
      );
      return NextResponse.json({
        success: true,
        data: scan,
      });
    }

    if (eventId) {
      const correlatedPairs = macroIntelligenceEngine.getCorrelatedPairs(eventId);
      const allCatalysts = macroIntelligenceEngine.getCatalysts('ALL');
      const catalyst =
        allCatalysts.find((c) => c.id === eventId) ||
        HIGH_IMPACT_MACRO_CATALYSTS.find((c) => c.id === eventId);
      return NextResponse.json({
        success: true,
        data: {
          catalyst,
          correlatedPairs,
        },
      });
    }

    const catalysts = macroIntelligenceEngine.getCatalysts(category || 'ALL');

    return NextResponse.json({
      success: true,
      data: {
        totalCatalysts: catalysts.length,
        catalysts,
        pdfMemoryBank: {
          totalCatalogedRules: PDF_MACRO_CATALYST_RULES.length,
          declaredManualTotals: PDF_MANUAL_METADATA.declaredTotals,
          matrixCounts: PDF_MANUAL_METADATA.matrixCounts,
        },
        tieredDirectorySummary: dynamicTieredSourceDirectory.getDirectorySummary(),
        timestamp: new Date().toISOString(),
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to fetch macroeconomic catalysts' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { eventId, symbol: rawSymbol, forceUnconfirmed, action, triggerReason, validationScoreBefore } = body;

    const symbol: CurrencyPair = (rawSymbol && rawSymbol in BASE_PRICES) 
      ? (rawSymbol as CurrencyPair) 
      : 'XAU/USD';

    const hydrated = await hydrateServerSymbolFeed(symbol, '1h', 40);

    // Sub-action: Execute real-time pre-event online deep scan across Central Banks, Calendar & Wires
    if (action === 'TRIGGER_DEEP_SCRAPE') {
      const deepScrapeResult = await dynamicTieredSourceDirectory.executeOnDemandDeepScrape(
        symbol,
        triggerReason || 'ON_DEMAND_MANUAL',
        validationScoreBefore || 72.0,
        eventId || 'fomc-rate-decision'
      );
      return NextResponse.json({
        success: true,
        data: deepScrapeResult,
      });
    }

    // Sub-action: Extract entities deterministically from unstructured text
    if (action === 'EXTRACT_ENTITIES') {
      const textToExtract = body.text || '';
      const extraction = deterministicEntityExtractor.extractEntities(textToExtract);
      return NextResponse.json({
        success: true,
        data: extraction,
      });
    }

    // Sub-action: Pipe telemetry directly into Risk Governance
    if (action === 'PIPE_RISK_TELEMETRY') {
      const telemetry = eventDrivenMacroTelemetryEngine.generateRiskGovernanceTelemetry({
        symbol,
        currentPrice: hydrated.livePrice || BASE_PRICES[symbol] || 2650.0,
        catalystId: eventId || 'fomc-rate-decision',
        actualNumeric: body.actualNumeric ?? 4.50,
        forecastNumeric: body.forecastNumeric ?? 4.75,
        previousNumeric: body.previousNumeric ?? 4.75,
        sentimentShiftThreshold: body.sentimentShiftThreshold,
        varianceThreshold: body.varianceThreshold,
        direction: body.direction || 'BUY',
      });
      return NextResponse.json({
        success: true,
        data: telemetry,
      });
    }

    if (!eventId) {
      return NextResponse.json(
        { success: false, error: 'Missing required field: eventId' },
        { status: 400 }
      );
    }

    // Generate Hybrid Pre-Event Predictive Report (polls live central banks + wires + PDF memory bank + structural OHLCV geometry)
    let report = await macroIntelligenceEngine.generatePreEventPredictiveReport(
      eventId,
      symbol,
      { bypassCache: Boolean(body.forceRefreshScan) }
    );

    // Optional override for fail-safe testing
    if (forceUnconfirmed) {
      report = {
        ...report,
        signal: 'UNCONFIRMED',
        confidenceScore: 61.5,
        validationStatus: 'AWAITING_CONVERGENCE',
        statusDescription: 'Unconfirmed – Awaiting Data Convergence (Fail-safe simulated timeout exceeded)',
        dataConvergence: {
          ...report.dataConvergence,
          isConverged: false,
          confidenceThresholdMet: false,
          timeoutExceeded: true,
          discrepancyDeltaPercent: 4.85,
          auditLog: [
            ...report.dataConvergence.auditLog,
            `[TIMEOUT EXCEEDED]: Autonomous fallback scraper exceeded 2500ms SLA without verified cryptographic convergence.`,
            `[FAIL-SAFE ENFORCED]: Directional bias suppressed. State flagged as UNCONFIRMED.`
          ]
        }
      };
    }

    const geminiMacro = !forceUnconfirmed
      ? await geminiBackendClient.synthesizeMacroPrediction({
          symbol,
          eventId,
          eventTitle: report.catalystEvent?.title || eventId,
          signal: report.signal,
          confidenceScore: report.confidenceScore,
          entry: report.structuralTradePlan?.recommendedEntry || hydrated.livePrice,
          stopLoss: report.structuralTradePlan?.hardStopLoss || hydrated.livePrice,
          fallbackNarrative: report.preEventPrediction?.predictiveThesis || report.statusDescription,
        })
      : null;

    if (geminiMacro?.geminiPowered && report.preEventPrediction) {
      report.preEventPrediction.predictiveThesis = geminiMacro.data.predictiveRationale;
    }

    const knowledgeGateway = knowledgeQueryGateway.synthesizeSignal({
      symbol,
      timeframe: '1h',
      mode: 'SINGLE_STRATEGY_ISOLATION',
      isolatedSilo: 'MACRO_CATALYSTS',
      directionHint: report.signal === 'SELL' ? 'SELL' : 'BUY',
      spotPrice: report.structuralTradePlan?.recommendedEntry || hydrated.livePrice,
      atr: Math.max((hydrated.livePrice || 1) * 0.0028, 0.0001),
      newsBlackoutActive: Boolean(forceUnconfirmed),
      blackoutEventName: report.catalystEvent?.title || eventId,
    });

    return NextResponse.json({
      success: true,
      data: report,
      knowledgeGateway,
      ...(geminiMacro
        ? {
            geminiTelemetry: {
              geminiPowered: geminiMacro.geminiPowered,
              model: geminiMacro.model,
              interactionId: geminiMacro.interactionId,
              latencyMs: geminiMacro.latencyMs,
              usage: geminiMacro.usage,
              insights: geminiMacro.data,
            },
          }
        : {}),
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to generate macro intelligence report' },
      { status: 500 }
    );
  }
}
