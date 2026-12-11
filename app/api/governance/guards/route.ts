import { NextRequest, NextResponse } from 'next/server';
import { executionPreTradeGuards } from '@/lib/governance/ExecutionPreTradeGuards';
import { deterministicRiskFirewall } from '@/lib/governance/DeterministicRiskFirewall';
import { hardwareKillSwitch } from '@/lib/governance/HardwareKillSwitch';
import { unifiedLedgerService } from '@/lib/ledger/UnifiedLedgerService';
import type { CurrencyPair } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const symbol = (searchParams.get('symbol') || 'XAU/USD') as CurrencyPair;
    const guards = executionPreTradeGuards.evaluateAllGuards(symbol);

    return NextResponse.json({
      success: true,
      data: {
        ...guards,
        firewall: deterministicRiskFirewall.getSecurityTelemetry(),
        killSwitch: hardwareKillSwitch.getStatus(),
        ledger: unifiedLedgerService.getSnapshot(),
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to evaluate execution guards' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const symbol = (body?.symbol || 'XAU/USD') as CurrencyPair;

    if (body?.action === 'RESET_OVERRIDES') {
      executionPreTradeGuards.setSpreadOverride(symbol, null);
      executionPreTradeGuards.setNewsBlackoutOverride(null);
    } else if (body?.action === 'SET_SPREAD_OVERRIDE') {
      executionPreTradeGuards.setSpreadOverride(
        symbol,
        typeof body.spreadPips === 'number' ? body.spreadPips : null
      );
    } else if (body?.action === 'SET_NEWS_PAUSE') {
      executionPreTradeGuards.setNewsBlackoutOverride(
        body?.paused
          ? {
              symbol,
              eventName: String(body.eventName || 'High-Impact Macro Dispatch'),
              minutesUntil: typeof body.minutesUntil === 'number' ? body.minutesUntil : 10,
            }
          : null
      );
    } else if (body?.action === 'RECORD_EXIT_SLA') {
      executionPreTradeGuards.recordExitLatency(
        Number(body?.elapsedMs ?? 20),
        String(body?.reason || 'MANUAL_SLA_PROBE')
      );
    }

    const guards = executionPreTradeGuards.evaluateAllGuards(symbol);
    return NextResponse.json({
      success: true,
      data: guards,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to update execution guards' },
      { status: 500 }
    );
  }
}
