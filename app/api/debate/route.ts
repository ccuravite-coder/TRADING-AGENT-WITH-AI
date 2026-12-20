import { NextRequest, NextResponse } from 'next/server';
import { CurrencyPair, TimeFrame } from '@/lib/types';
import { SwarmCoordinator } from '@/lib/agents/SwarmCoordinator';
import { BASE_PRICES } from '@/lib/marketData';
import { LiveMarketFeedManager } from '@/lib/liveMarketFeed';
import { liveMarketAnchorConstraintEngine } from '@/lib/liveMarketAnchorConstraintEngine';
import { hydrateServerSymbolFeed } from '@/lib/serverMarketHydrator';
import { geminiBackendClient } from '@/lib/ai/GeminiBackendClient';
import { geminiStructureReasoningEngine } from '@/lib/ai/GeminiStructureReasoningEngine';
import { knowledgeQueryGateway } from '@/lib/knowledge/KnowledgeQueryGateway';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_TIMEFRAMES: TimeFrame[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

export async function POST(req: NextRequest) {
  try {
    let body: any = {};
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ success: false, error: 'Invalid JSON request body' }, { status: 400 });
    }

    const rawPair = typeof body.pair === 'string' ? body.pair : 'EUR/USD';
    const rawTimeframe = typeof body.timeframe === 'string' ? body.timeframe : '1h';
    const rawUserPrompt = typeof body.userPrompt === 'string' ? body.userPrompt : '';

    const pair: CurrencyPair = (rawPair in BASE_PRICES) ? (rawPair as CurrencyPair) : 'EUR/USD';
    const timeframe: TimeFrame = VALID_TIMEFRAMES.includes(rawTimeframe as TimeFrame) 
      ? (rawTimeframe as TimeFrame) 
      : '1h';

    // Check for scenario reset directive
    const resetScenario = Boolean(body.resetScenario);
    const rawScenario = resetScenario ? undefined : (body.scenario ?? body.userPrompt ?? undefined);

    // Sanitize scenario input: string prompt or structured context object
    let scenarioInput: any = undefined;
    if (typeof rawScenario === 'string' && rawScenario.trim().length > 0) {
      scenarioInput = rawScenario.slice(0, 300).replace(/[<>]/g, '').trim();
    } else if (typeof rawScenario === 'object' && rawScenario !== null) {
      scenarioInput = rawScenario;
    }

    // Validate optional incoming real-time terminal chart candles
    const candlesInput = Array.isArray(body.candles) && body.candles.length > 0
      ? body.candles.filter((c: any) => 
          typeof c === 'object' && 
          typeof c.open === 'number' && 
          typeof c.high === 'number' && 
          typeof c.low === 'number' && 
          typeof c.close === 'number'
        )
      : undefined;

    // Execute Cascading Swarm Evaluation anchored strictly to SSOT Live Market Feed
    const hydrated = (!candlesInput || candlesInput.length === 0)
      ? await hydrateServerSymbolFeed(pair, timeframe, 60)
      : null;

    const coordinator = new SwarmCoordinator();
    const authoritativeSpot =
      hydrated?.livePrice ||
      LiveMarketFeedManager.getCanonicalPrice(pair) ||
      liveMarketAnchorConstraintEngine.getAuthoritativeSpotPrice(pair);
    const activeCandles = (candlesInput && candlesInput.length > 0)
      ? candlesInput
      : (hydrated?.candles && hydrated.candles.length > 0 ? hydrated.candles : LiveMarketFeedManager.getCanonicalCandles(pair, timeframe));

    let result = coordinator.runConsensus(pair, timeframe, activeCandles, scenarioInput);
    result = LiveMarketFeedManager.calibrateSwarmConsensus(result, authoritativeSpot);

    const geminiDebate = await geminiBackendClient.synthesizeDebateVerdict({
      symbol: pair,
      timeframe,
      livePrice: authoritativeSpot,
      consensusDirection: result.consensusDirection,
      confidence: result.overallConfidence,
      scenarioPrompt: typeof scenarioInput === 'string' ? scenarioInput : JSON.stringify(scenarioInput || 'Baseline Market Conditions'),
      fallbackSummary: result.debateSynthesis?.consensusVerdict || result.unifiedDecision?.summary || '',
    });

    const geminiTelemetry = {
      geminiPowered: geminiDebate.geminiPowered,
      model: geminiDebate.model,
      interactionId: geminiDebate.interactionId,
      latencyMs: geminiDebate.latencyMs,
      usage: geminiDebate.usage,
      error: geminiDebate.error,
      insights: geminiDebate.data,
    };

    if (result.debateSynthesis) {
      result.debateSynthesis.geminiTelemetry = {
        geminiPowered: geminiDebate.geminiPowered,
        model: geminiDebate.model,
        interactionId: geminiDebate.interactionId,
        latencyMs: geminiDebate.latencyMs,
        error: geminiDebate.error,
        usage: geminiDebate.usage,
      };
      if (geminiDebate.geminiPowered && geminiDebate.data) {
        result.debateSynthesis.consensusVerdict = `${geminiDebate.data.debateSummary} — CRO: ${geminiDebate.data.croVerdict}`;
      }
    }
    const structureParity = geminiStructureReasoningEngine.peekSynchronizedEvaluation(pair, timeframe);
    const knowledgeGateway = knowledgeQueryGateway.synthesizeSignal({
      symbol: pair,
      timeframe,
      mode: 'UNIFIED_COMBINED',
      directionHint: result.consensusDirection === 'SELL' ? 'SELL' : 'BUY',
      spotPrice: authoritativeSpot,
      atr: Math.max(authoritativeSpot * 0.0025, 0.0001),
      hasFvg: true,
      hasOrderBlock: true,
      hasLiquiditySweep: true,
      candles: activeCandles,
    });

    return NextResponse.json({
      success: true,
      data: {
        pair,
        timeframe,
        transcript: result.debateTranscript,
        synthesis: result.debateSynthesis,
        terminalNode: result.debateSynthesis?.terminalNode,
        divergence: result.debateSynthesis?.divergence,
        activeScenario: result.debateSynthesis?.activeScenario,
        consensus: result.consensusDirection,
        confidence: result.overallConfidence,
        priceThresholds: result.debateSynthesis?.priceThresholds,
        executionSignal: result.executionSignal,
        structureParity,
        knowledgeGateway,
        geminiTelemetry,
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: 'Debate simulation failed' },
      { status: 500 }
    );
  }
}
