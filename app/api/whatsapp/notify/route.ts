import { NextRequest, NextResponse } from 'next/server';
import { whatsappNotificationService } from '@/lib/autopilot/WhatsAppNotificationService';
import { mt5BridgeEngine } from '@/lib/mt5/MT5BridgeEngine';
import { unifiedMtfValidationEngine } from '@/lib/unifiedMtfValidationEngine';
import type { CurrencyPair } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const logs = await whatsappNotificationService.hydrate();
    return NextResponse.json({ success: true, logs });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load WhatsApp logs' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    await Promise.all([whatsappNotificationService.hydrate(), mt5BridgeEngine.hydrate()]);
    const body = await req.json();
    const cfg = mt5BridgeEngine.getConfig();

    const symbol = (body?.symbol || 'XAU/USD') as CurrencyPair;
    const recipientPhone = String(body?.recipientPhone ?? cfg.whatsapp.recipientPhone ?? '').trim();
    if (!recipientPhone) {
      return NextResponse.json(
        { success: false, error: 'Recipient WhatsApp phone number is required. Configure it in Module 25 settings.' },
        { status: 400 }
      );
    }

    const mtf = body?.mtfValidation || unifiedMtfValidationEngine.evaluateAndGate(symbol, '1h');
    const record = await whatsappNotificationService.sendAlert({
      signalKey: body?.signalKey || `${symbol}:${body?.direction || 'BUY'}:${body?.grade || 'A'}:${body?.entryPrice || mtf.lockedEntryPrice}`,
      recipientPhone,
      webhookUrl: body?.webhookUrl || cfg.whatsapp.webhookUrl,
      provider: body?.provider || cfg.whatsapp.provider || 'AUTO',
      symbol,
      direction: body?.direction === 'SELL' ? 'SELL' : 'BUY',
      grade: body?.grade || 'A+',
      operationMode: body?.operationMode || cfg.operationMode,
      entryPrice: Number(body?.entryPrice ?? mtf.lockedEntryPrice ?? 0),
      stopLoss: Number(body?.stopLoss ?? mtf.lockedStopLoss ?? 0),
      takeProfit: Number(body?.takeProfit ?? mtf.lockedTakeProfit ?? 0),
      riskReward: Number(body?.riskReward ?? mtf.riskRewardRatio ?? 3.0),
      lots: body?.lots ? Number(body.lots) : undefined,
      mtfValidation: mtf,
      mt5StatusText: body?.mt5StatusText,
      isTest: Boolean(body?.isTest),
      forceResend: Boolean(body?.forceResend || body?.isTest),
    });

    return NextResponse.json({
      success: true,
      record,
      logs: whatsappNotificationService.getLogs(40),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'WhatsApp notification failed' },
      { status: 500 }
    );
  }
}
