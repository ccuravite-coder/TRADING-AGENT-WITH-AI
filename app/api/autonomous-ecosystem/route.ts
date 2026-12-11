import { NextRequest, NextResponse } from 'next/server';
import { marketVectorGraphStore } from '@/lib/perception/MarketVectorGraphStore';
import { agenticHybridRAGEngine } from '@/lib/perception/AgenticHybridRAG';
import { metaControllerCredibilityEngine } from '@/lib/reasoning/MetaControllerCredibility';
import { AGENT_PERSONA_SPECS } from '@/lib/reasoning/AgentPersonaSpecs';
import { directedStateGraphOrchestrator } from '@/lib/reasoning/DirectedStateGraphOrchestrator';
import { institutionalBrokerBridge } from '@/lib/execution/InstitutionalBrokerBridge';
import { autonomousSizingEngine } from '@/lib/execution/AutonomousSizingEngine';
import { activeTradeLifecycleManager } from '@/lib/execution/ActiveTradeLifecycleManager';
import { episodicMemoryStore } from '@/lib/memory/EpisodicMemoryStore';
import { asynchronousReflectionAgent } from '@/lib/memory/AsynchronousReflectionAgent';
import { continuousFineTuningPipeline } from '@/lib/memory/ContinuousFineTuningPipeline';
import { deterministicRiskFirewall } from '@/lib/governance/DeterministicRiskFirewall';
import { hardwareKillSwitch } from '@/lib/governance/HardwareKillSwitch';
import { RealMarketDataService } from '@/lib/realMarketDataService';
import { LiveMarketFeedManager } from '@/lib/liveMarketFeed';
import { BASE_PRICES } from '@/lib/marketData';
import { CurrencyPair, TimeFrame } from '@/lib/types';
import { geminiBackendClient } from '@/lib/ai/GeminiBackendClient';
import { geminiStructureReasoningEngine } from '@/lib/ai/GeminiStructureReasoningEngine';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const rawSymbol = searchParams.get('symbol') || 'XAU/USD';
    const rawTf = searchParams.get('timeframe') || '1h';
    const symbol: CurrencyPair = (rawSymbol in BASE_PRICES) ? (rawSymbol as CurrencyPair) : 'XAU/USD';
    const timeframe: TimeFrame = (['1m', '5m', '15m', '1h', '4h', '1d'].includes(rawTf)) ? (rawTf as TimeFrame) : '1h';

    let liveSpotPrice = LiveMarketFeedManager.getCanonicalPrice(symbol);
    let momentumBps = 0;
    let candleSource = 'CANONICAL_CACHE';

    try {
      const { candles, livePrice, dataSource } = await RealMarketDataService.fetchRealLiveCandles(symbol, timeframe, 40);
      if (candles.length > 0) {
        LiveMarketFeedManager.setCanonicalFeed(symbol, timeframe, candles);
        liveSpotPrice = livePrice;
        candleSource = dataSource || 'TRADINGVIEW_YAHOO_OHLCV';
        const last = candles[candles.length - 1];
        const prev = candles[Math.max(0, candles.length - 2)];
        if (prev.close > 0) {
          momentumBps = Number((((last.close - prev.close) / prev.close) * 10000).toFixed(2));
        }
      }
    } catch {
      // Fallback cleanly to latest canonical price
    }

    const perceptionStats = marketVectorGraphStore.getStats();
    const credibilityProfiles = metaControllerCredibilityEngine.getAllProfiles();
    const brokerTelemetry = institutionalBrokerBridge.getTelemetry();
    const activePositions = activeTradeLifecycleManager.getActivePositions();
    const lifecycleLogs = activeTradeLifecycleManager.getLifecycleLogs(10);
    const reflectionLogs = asynchronousReflectionAgent.getReflectionLogs(10);
    const fineTuningTelemetry = continuousFineTuningPipeline.getTelemetry();
    const recentSFT = continuousFineTuningPipeline.getRecentSFTSamples(3);
    const recentDPO = continuousFineTuningPipeline.getRecentDPOSamples(3);
    const firewallTelemetry = deterministicRiskFirewall.getSecurityTelemetry();
    const killSwitchStatus = hardwareKillSwitch.getStatus();
    const episodicCount = episodicMemoryStore.getAllSnapshots().length;
    const { unifiedLedgerService } = await import('@/lib/ledger/UnifiedLedgerService');
    const unifiedLedger = unifiedLedgerService.getSnapshot();
    const { executionPreTradeGuards } = await import('@/lib/governance/ExecutionPreTradeGuards');
    const preTradeGuards = executionPreTradeGuards.evaluateAllGuards(symbol);

    return NextResponse.json({
      status: 'ONLINE',
      timestamp: Date.now(),
      ecosystemVersion: '5.0.0-AUTONOMOUS-EVOLVING',
      activeSymbol: symbol,
      timeframe,
      liveSpotPrice,
      momentumBps,
      dataSource: candleSource,
      preTradeGuards,
      geminiStatus: geminiBackendClient.getUsageStatus(),
      layer1Perception: {
        vectorGraphStats: perceptionStats,
        recentMacroWiresCount: marketVectorGraphStore.getRecentMacroWires(5).length,
      },
      layer2Reasoning: {
        agentCount: Object.keys(AGENT_PERSONA_SPECS).length,
        personas: AGENT_PERSONA_SPECS,
        credibilityProfiles,
      },
      layer3Execution: {
        brokerTelemetry,
        activePositionsCount: activePositions.length,
        activePositions,
        recentLifecycleLogs: lifecycleLogs,
      },
      layer4MemoryReflection: {
        totalEpisodicTradesLogged: episodicCount,
        reflectionLogs,
        fineTuningTelemetry,
        sampleSFTTrajectores: recentSFT,
        sampleDPOTrajectories: recentDPO,
      },
      layer5DeterministicGovernance: {
        firewall: {
          ...firewallTelemetry,
          dailyDrawdownPercent: Math.max(firewallTelemetry.dailyDrawdownPercent, unifiedLedger.currentDrawdownPercent),
          circuitBreakerTripped: unifiedLedger.circuitBreakerTripped || firewallTelemetry.firewallStatus !== 'ACTIVE_ARMED',
        },
        killSwitch: killSwitchStatus,
        ledger: unifiedLedger,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to fetch ecosystem telemetry' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action } = body;

    switch (action) {
      case 'EXECUTE_CYCLE': {
        const symbol: CurrencyPair = body.symbol || 'XAU/USD';
        const timeframe: TimeFrame = body.timeframe || '1h';
        const { candles, livePrice } = await RealMarketDataService.fetchRealLiveCandles(symbol, timeframe, 60);
        const currentPrice = candles[candles.length - 1]?.close || livePrice;
        const derivedCvd = candles.slice(-15).reduce((acc, c) => {
          const range = Math.max(1e-8, c.high - c.low);
          return acc + ((c.close - c.open) / range) * (c.volume || 1);
        }, 0);
        const derivedSentiment = candles.length >= 2
          ? Math.max(-1, Math.min(1, ((candles[candles.length - 1].close - candles[0].open) / Math.max(1e-8, candles[0].open)) * 40))
          : 0;

        const numericCvd = typeof body.cvd === 'number' ? body.cvd : Number(derivedCvd.toFixed(2));
        const numericSentiment = typeof body.sentiment === 'number' ? body.sentiment : Number(derivedSentiment.toFixed(3));
        const momentumBps = candles.length >= 2
          ? Number((((candles[candles.length - 1].close - candles[Math.max(0, candles.length - 2)].close) / Math.max(1e-8, candles[Math.max(0, candles.length - 2)].close)) * 10000).toFixed(2))
          : 0;
        const preBias: 'BUY' | 'SELL' = numericCvd >= 0 && momentumBps >= 0 ? 'BUY' : 'SELL';
        const { orderFlowEngine } = await import('@/lib/orderFlowEngine');
        const ofPre = orderFlowEngine.deriveOrderFlowTradeCredentials({
          symbol,
          direction: preBias,
          livePrice: currentPrice,
          timeframe,
          candles,
        });
        const geminiCycle = await geminiBackendClient.synthesizeAutonomousCycleTheses({
          symbol,
          timeframe,
          livePrice: currentPrice,
          momentumBps,
          cvd: numericCvd,
          sentiment: numericSentiment,
          orderFlowEntry: ofPre.entryPrice,
          stopLoss: ofPre.stopLoss,
          singleTarget: ofPre.takeProfit,
          riskReward: ofPre.riskRewardRatio,
          orderFlowBasis: ofPre.orderFlowBasis,
          fallbackDirection: Math.abs(momentumBps) < 1.5 && Math.abs(numericCvd) < 1 ? 'NEUTRAL' : preBias,
          fallbackConfidence: Math.abs(momentumBps) < 1.5 ? 0.54 : 0.74,
        });

        const trace = await directedStateGraphOrchestrator.executeCycle(
          symbol,
          timeframe,
          candles,
          currentPrice,
          numericCvd,
          numericSentiment,
          geminiCycle
        );

        const structureParity = geminiStructureReasoningEngine.peekSynchronizedEvaluation(symbol, timeframe);
        const geminiCycleTel = trace.geminiTelemetry || {
          geminiPowered: false,
          model: geminiBackendClient.getModelName(),
          latencyMs: trace.elapsedMs,
          usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
        };

        return NextResponse.json({
          success: true,
          trace,
          structureParity,
          geminiTelemetry: {
            ...geminiCycleTel,
            insights: {
              supervisorNote: geminiCycleTel.supervisorSummary || `Directed graph cycle executed for ${symbol} (${timeframe}).`,
            },
          },
        });
      }

      case 'TRIGGER_REFLECTION': {
        const processedCount = await asynchronousReflectionAgent.runBackgroundWorkerCycle();
        return NextResponse.json({
          success: true,
          processedCount,
          logs: asynchronousReflectionAgent.getReflectionLogs(5),
        });
      }

      case 'KILL_SWITCH_TRIGGER': {
        const reason = body.reason || 'OPERATOR_MANUAL_HALT';
        const message = body.message || 'Operator triggered manual hardware kill switch override.';
        const status = await hardwareKillSwitch.triggerKillSwitch(reason, message);
        return NextResponse.json({ success: true, status });
      }

      case 'KILL_SWITCH_RESET': {
        const passcode = body.passcode || '';
        const success = hardwareKillSwitch.operatorReset(passcode);
        return NextResponse.json({ success, status: hardwareKillSwitch.getStatus() });
      }

      case 'EXPORT_FINETUNING': {
        const exportResult = continuousFineTuningPipeline.triggerBatchExport();
        return NextResponse.json({ success: true, exportResult });
      }

      case 'ORDER_PRECHECK': {
        const order = body.order;
        const equity = body.equity || 100000;
        const freeMargin = body.freeMargin || 90000;
        const riskDollars = body.riskDollars || 1000;
        const spread = body.spread || 0.8;
        const latency = body.latency || 15;

        const verification = deterministicRiskFirewall.verifyOrderPreRouting(
          order,
          equity,
          freeMargin,
          riskDollars,
          spread,
          latency
        );

        return NextResponse.json({ success: true, verification });
      }

      default:
        return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 });
    }
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Action failed' }, { status: 500 });
  }
}
