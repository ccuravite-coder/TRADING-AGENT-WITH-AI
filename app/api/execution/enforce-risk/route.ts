import { NextResponse } from 'next/server';
import { unifiedLedgerService } from '@/lib/ledger/UnifiedLedgerService';
import { LiveMarketFeedManager } from '@/lib/liveMarketFeed';
import { institutionalWsFeedRouter } from '@/lib/streaming/InstitutionalWsFeedRouter';
import { geminiStructureReasoningEngine } from '@/lib/ai/GeminiStructureReasoningEngine';
import { institutionalBrokerBridge } from '@/lib/execution/InstitutionalBrokerBridge';
import { deterministicRiskFirewall } from '@/lib/governance/DeterministicRiskFirewall';
import { hardwareKillSwitch } from '@/lib/governance/HardwareKillSwitch';
import { executionPreTradeGuards } from '@/lib/governance/ExecutionPreTradeGuards';
import { PIP_VALUES } from '@/lib/marketData';
import type { CurrencyPair, Position } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const startMs = performance.now();
    const body = await req.json().catch(() => ({}));
    const positions: Position[] = Array.isArray(body?.positions) ? body.positions : [];
    const balance = typeof body?.balance === 'number' ? body.balance : 25000;
    const dailyStartingBalance =
      typeof body?.dailyStartingBalance === 'number' ? body.dailyStartingBalance : balance;
    const maxDailyDrawdownPercent =
      typeof body?.maxDailyDrawdownPercent === 'number' && body.maxDailyDrawdownPercent > 0
        ? body.maxDailyDrawdownPercent
        : 3.0;
    const maxPerTradeRiskPercent =
      typeof body?.maxPerTradeRiskPercent === 'number' && body.maxPerTradeRiskPercent > 0
        ? Math.min(1.5, body.maxPerTradeRiskPercent)
        : 1.5;
    const overrides: Record<string, number> =
      body?.marketPrices && typeof body.marketPrices === 'object' ? body.marketPrices : {};

    const result = unifiedLedgerService.evaluateAndEnforcePositions({
      positions,
      balance,
      dailyStartingBalance,
      maxDailyDrawdownPercent,
      maxPerTradeRiskPercent,
      resolvePrice: (symbol: CurrencyPair) => {
        const clientSpot = overrides[symbol];
        if (typeof clientSpot === 'number' && clientSpot > 0) return clientSpot;
        const wsTick = institutionalWsFeedRouter.getLiveTickSnapshot(symbol);
        return wsTick.mid > 0 ? wsTick.mid : LiveMarketFeedManager.getCanonicalPrice(symbol);
      },
    });

    const brokerReports = [];
    for (const ev of result.closedEvents) {
      const units = Math.max(1000, Math.round(ev.lots * (PIP_VALUES[ev.symbol] ? 100000 : 10000)));
      const report = await institutionalBrokerBridge.routeOrder({
        protocol: 'MT5_EA_BRIDGE',
        clOrdId: `RISK_${ev.reason}_${ev.positionId}_${Date.now()}`,
        symbol: ev.symbol,
        side: ev.side === 'BUY' ? 'SELL' : 'BUY',
        orderType: 'MARKET',
        quantityUnits: units,
        price: ev.exitPrice,
        timeInForce: 'IOC',
      });
      brokerReports.push(report);
    }

    if (result.drawdownBreached) {
      const breachMsg = `Daily drawdown (${result.drawdownPercent.toFixed(2)}%) breached ${maxDailyDrawdownPercent}% hard ceiling.`;
      deterministicRiskFirewall.tripCircuitBreaker(breachMsg);
      await hardwareKillSwitch.triggerKillSwitch('DRAWDOWN_CIRCUIT_BREAKER', breachMsg);
    }
    deterministicRiskFirewall.updateEquityTelemetry(result.updatedEquity, dailyStartingBalance);

    const elapsedMs = Math.max(1, performance.now() - startMs);
    const exitSla = executionPreTradeGuards.recordExitLatency(
      elapsedMs,
      result.closedEvents.length > 0
        ? `AUTO_FLATTEN_${result.closedEvents.length}_POSITIONS`
        : 'ENFORCE_RISK_SCAN'
    );

    return NextResponse.json({
      success: true,
      enforced: result.closedEvents.length > 0,
      remainingPositions: result.remainingPositions,
      closedEvents: result.closedEvents,
      updatedBalance: result.updatedBalance,
      updatedEquity: result.updatedEquity,
      updatedMarginUsed: result.updatedMarginUsed,
      updatedFreeMargin: result.updatedFreeMargin,
      drawdownPercent: result.drawdownPercent,
      drawdownBreached: result.drawdownBreached,
      brokerReports,
      exitSla,
      structureParity: geminiStructureReasoningEngine.peekSynchronizedEvaluation(positions[0]?.symbol || 'XAU/USD', '1h'),
      ledger: unifiedLedgerService.getSnapshot(),
      timestamp: Date.now(),
    });
  } catch (error) {
    console.error('[API /execution/enforce-risk POST] error:', error);
    return NextResponse.json({ success: false, error: 'Failed to enforce risk governance' }, { status: 500 });
  }
}
