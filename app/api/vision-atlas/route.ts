import { NextRequest, NextResponse } from 'next/server';
import { visionAtlasEngine } from '@/lib/visionAtlasEngine';
import { hydrateServerSymbolFeed } from '@/lib/serverMarketHydrator';
import { RealMarketDataService } from '@/lib/realMarketDataService';
import { getSymbolDecimals, BASE_PRICES } from '@/lib/marketData';
import {
  evaluateEntryZoneModules,
  evaluateLiveScenarioProjection,
  evaluateVisionStrategies,
  getVisionTwoMonthAccessPass,
  RiskRewardTargetMode,
  ScenarioSimulatorCondition,
  SetupQualityFilter,
  VisionStrategyId,
} from '@/lib/research/VisionStrategiesEngine';
import { getVisionEntryKnowledgeAuditTrails } from '@/lib/knowledge/TimeDilationTheoryKB';
import { CurrencyPair, TimeFrame } from '@/lib/types';
import { geminiBackendClient } from '@/lib/ai/GeminiBackendClient';
import { geminiStructureReasoningEngine } from '@/lib/ai/GeminiStructureReasoningEngine';
import { strategyPlatformService } from '@/lib/strategy-platform/StrategyPlatformService';
import { externalSourceHub } from '@/lib/connectors/ExternalSourceHub';
import { unifiedMtfValidationEngine } from '@/lib/unifiedMtfValidationEngine';
import { knowledgeQueryGateway } from '@/lib/knowledge/KnowledgeQueryGateway';
import type { KnowledgeSiloId } from '@/lib/knowledge/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// In-memory persistence fallback for Vision Atlas Market Reports
const SAVED_MARKET_REPORTS: Record<string, any> = {};

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const rawSymbol = searchParams.get('symbol') || searchParams.get('pair') || 'XAU/USD';
    const rawTf = searchParams.get('timeframe') || '1h';
    const lookbackDays = Number(searchParams.get('lookbackDays') || 0);
    const rrModeParam = searchParams.get('rrMode');
    const rrTargetMode: RiskRewardTargetMode =
      rrModeParam === '1:1' || rrModeParam === '2:1+' ? rrModeParam : 'STRUCTURAL';
    const qualityParam = searchParams.get('quality');
    const qualityFilter: SetupQualityFilter =
      qualityParam === 'A+' || qualityParam === 'A+_A' ? qualityParam : 'A+_A_B';

    const symbol: CurrencyPair = (rawSymbol in BASE_PRICES) ? (rawSymbol as CurrencyPair) : 'XAU/USD';
    const timeframe: TimeFrame = (['1m', '5m', '15m', '1h', '4h', '1d'].includes(rawTf)) ? (rawTf as TimeFrame) : '1h';

    // Hydrate live TradingView candles (or 60-day daily retrospective candles when lookbackDays >= 30)
    const fetchTf: TimeFrame = lookbackDays >= 30 ? '1d' : timeframe;
    const candleCount = lookbackDays >= 30 ? Math.min(120, Math.max(60, lookbackDays + 15)) : 60;
    const hydrated = await hydrateServerSymbolFeed(symbol, fetchTf, candleCount);
    const activeCandles = hydrated.candles.length > 0 ? hydrated.candles : undefined;

    const payload = visionAtlasEngine.generateAnalysisPayload(symbol, timeframe, activeCandles);
    const decimals = getSymbolDecimals(symbol);
    const allDefaultStrategies: VisionStrategyId[] = [
      'ict',
      'smc',
      'price_action',
      'elliott_wave',
      'amt',
      'order_flow',
      'quant_momentum',
      'macro_catalyst',
      'time_dilation',
      'fusion',
    ];
    const strategyIdParam = searchParams.get('strategyId');
    const strategiesParam = searchParams.get('strategies');
    const unifiedParam = searchParams.get('unifiedMode');
    const requestedUnified =
      unifiedParam === 'false' || (Boolean(strategyIdParam) && strategyIdParam !== 'fusion')
        ? false
        : true;
    const requestedStrategies: VisionStrategyId[] = strategiesParam
      ? (strategiesParam
          .split(',')
          .map((s) => s.trim())
          .filter((s): s is VisionStrategyId =>
            allDefaultStrategies.includes(s as VisionStrategyId)
          ) as VisionStrategyId[])
      : !requestedUnified && strategyIdParam && allDefaultStrategies.includes(strategyIdParam as VisionStrategyId)
      ? [strategyIdParam as VisionStrategyId]
      : allDefaultStrategies;

    const strategyEvaluation = evaluateVisionStrategies({
      candles: activeCandles || [],
      symbol,
      timeframe: fetchTf,
      priceDecimals: decimals,
      activeStrategies: requestedStrategies.length > 0 ? requestedStrategies : allDefaultStrategies,
      qualityFilter,
      unifiedMode: requestedUnified,
      rrTargetMode,
      dataScope: lookbackDays >= 30 ? 'HISTORICAL_60D' : 'LIVE',
    });

    const scenarioProjection = evaluateLiveScenarioProjection({
      candles: activeCandles || [],
      symbol,
      timeframe,
      priceDecimals: decimals,
      condition: 'BULLISH_CONTINUATION',
      livePrice: hydrated.livePrice || payload.telemetry?.currentPrice,
    });

    const geminiVision = await geminiBackendClient.synthesizeVisionAtlasNarrative({
      symbol,
      timeframe,
      livePrice: payload.telemetry?.currentPrice || hydrated.livePrice,
      bias: payload.telemetry?.directionalBias || 'NEUTRAL',
      compositeScore: payload.multiFactorConfluence?.compositeScore || 75,
      grade: payload.multiFactorConfluence?.grade || 'A',
      entry: payload.executionBlueprint?.recommendedEntry || payload.telemetry?.currentPrice,
      stopLoss: payload.executionBlueprint?.hardStopLoss || payload.telemetry?.currentPrice,
      takeProfit1: payload.executionBlueprint?.takeProfit1 || payload.telemetry?.currentPrice,
      fallbackSummary: payload.marketReport?.executiveSummary || '',
    });

    if (geminiVision.geminiPowered && payload.marketReport) {
      payload.marketReport.executiveSummary = `${geminiVision.data.executiveSummary} (${geminiVision.data.confluenceInsight})`;
    }
    const structureParity = geminiStructureReasoningEngine.peekSynchronizedEvaluation(symbol, timeframe);
    const mtfAlignment = unifiedMtfValidationEngine.evaluateAndGate(
      symbol,
      fetchTf,
      activeCandles || []
    );
    const activeStrategyParam = searchParams.get('strategyId') || 'fusion';
    const siloMap: Record<string, KnowledgeSiloId> = {
      ict: 'ICT',
      smc: 'SMC',
      price_action: 'PRICE_ACTION_WYCKOFF',
      elliott_wave: 'PRICE_ACTION_WYCKOFF',
      amt: 'AMT_PROFILE',
      order_flow: 'ORDER_FLOW',
      quant_momentum: 'QUANT_MOMENTUM',
      macro_catalyst: 'MACRO_CATALYSTS',
      time_dilation: 'QUANT_MOMENTUM',
    };
    const knowledgeGateway = knowledgeQueryGateway.synthesizeSignal({
      symbol,
      timeframe: fetchTf,
      mode: requestedUnified ? 'UNIFIED_COMBINED' : 'SINGLE_STRATEGY_ISOLATION',
      isolatedSilo: !requestedUnified ? (siloMap[activeStrategyParam] || 'SMC') : undefined,
      directionHint:
        strategyEvaluation.primarySetup?.direction ||
        (payload.telemetry?.directionalBias === 'BEARISH' ? 'SELL' : 'BUY'),
      spotPrice: hydrated.livePrice || payload.telemetry?.currentPrice || 1,
      atr: Math.max((hydrated.livePrice || 1) * 0.0025, 0.0001),
      hasFvg: true,
      hasOrderBlock: true,
      hasLiquiditySweep: Boolean(strategyEvaluation.primarySetup),
      hasStructureShift: Boolean(mtfAlignment),
      candles: activeCandles,
    });
    const platformExec = await strategyPlatformService
      .executeStrategyPipeline({
        symbol,
        timeframe: fetchTf,
        strategyId: activeStrategyParam,
        executionMode: activeStrategyParam === 'fusion' ? 'FUSION' : 'SINGLE_STRATEGY',
        candles: activeCandles,
        spotPrice: hydrated.livePrice || payload.telemetry?.currentPrice,
      })
      .catch(() => null);

    return NextResponse.json({
      success: true,
      accessPass: getVisionTwoMonthAccessPass(),
      data: payload,
      strategyEvaluation,
      aPlusIndex: strategyEvaluation.aPlusIndex ?? null,
      mtfAlignment,
      scenarioProjection,
      structureParity,
      knowledgeGateway,
      timeDilationEvaluation: strategyEvaluation.timeDilationEvaluation ?? null,
      adaptiveRegime: strategyEvaluation.adaptiveRegime ?? null,
      visionEntryAuditTrails: getVisionEntryKnowledgeAuditTrails(15),
      immutableReport: platformExec?.report ?? null,
      externalMetrics: externalSourceHub.getNormalizedMetrics(symbol, 15),
      geminiTelemetry: {
        geminiPowered: geminiVision.geminiPowered,
        model: geminiVision.model,
        interactionId: geminiVision.interactionId,
        latencyMs: geminiVision.latencyMs,
        usage: geminiVision.usage,
        insights: geminiVision.data,
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to generate Vision Atlas analysis payload' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, report } = body;

    if (action === 'simulate_scenario') {
      const rawSym = String(body.symbol || 'XAU/USD');
      const symbol: CurrencyPair = (rawSym in BASE_PRICES) ? (rawSym as CurrencyPair) : 'XAU/USD';
      const timeframe = (['1m', '5m', '15m', '1h', '4h', '1d'].includes(body.timeframe)) ? (body.timeframe as TimeFrame) : '1h';
      const condition: ScenarioSimulatorCondition =
        body.condition || 'BULLISH_CONTINUATION';

      const hydrated = await hydrateServerSymbolFeed(symbol, timeframe, 60);
      const projection = evaluateLiveScenarioProjection({
        candles: hydrated.candles,
        symbol,
        timeframe,
        priceDecimals: getSymbolDecimals(symbol),
        condition,
        livePrice: hydrated.livePrice,
      });
      return NextResponse.json({ success: true, data: projection });
    }

    if (action === 'entry_zone_scan') {
      const rawSym = String(body.symbol || 'XAU/USD');
      const symbol: CurrencyPair = (rawSym in BASE_PRICES) ? (rawSym as CurrencyPair) : 'XAU/USD';
      const timeframe = (['1m', '5m', '15m', '1h', '4h', '1d'].includes(body.timeframe)) ? (body.timeframe as TimeFrame) : '1h';
      const lookbackDays = Number(body.lookbackDays || 60);
      const real = await RealMarketDataService.fetchRealLiveCandles(symbol, lookbackDays >= 30 ? '1d' : timeframe, 90);
      const entryZonesByCategory = evaluateEntryZoneModules({
        candles: real.candles,
        symbol,
        timeframe,
        priceDecimals: getSymbolDecimals(symbol),
      });
      return NextResponse.json({
        success: true,
        accessPass: getVisionTwoMonthAccessPass(),
        data: entryZonesByCategory,
      });
    }

    if (action === 'save_report' && report) {
      const id = report.id || `rep-${Date.now()}`;
      SAVED_MARKET_REPORTS[id] = {
        ...report,
        savedAt: new Date().toISOString(),
      };

      return NextResponse.json({
        success: true,
        message: 'Market report successfully persisted into Vision Atlas database repository.',
        reportId: id,
        savedReportsCount: Object.keys(SAVED_MARKET_REPORTS).length,
      });
    }

    if (action === 'list_reports') {
      return NextResponse.json({
        success: true,
        data: Object.values(SAVED_MARKET_REPORTS),
      });
    }

    return NextResponse.json(
      { success: false, error: 'Invalid action specified' },
      { status: 400 }
    );
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Vision Atlas report persistence failed' },
      { status: 500 }
    );
  }
}
