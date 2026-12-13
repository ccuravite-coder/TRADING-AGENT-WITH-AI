import { NextRequest, NextResponse } from 'next/server';
import { mt5BridgeEngine } from '@/lib/mt5/MT5BridgeEngine';
import { geminiStructureReasoningEngine } from '@/lib/ai/GeminiStructureReasoningEngine';
import type { CurrencyPair } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const symbol = (searchParams.get('symbol') || 'XAU/USD') as CurrencyPair;
    const config = await mt5BridgeEngine.hydrate();
    const orders = mt5BridgeEngine.getReplicatedOrders(40);
    const verifiedReports = mt5BridgeEngine.getVerifiedReportSnapshots(20);
    const bridgeScript = mt5BridgeEngine.getPythonBridgeTemplate();
    const structureParity = geminiStructureReasoningEngine.peekSynchronizedEvaluation(symbol, '1h');
    return NextResponse.json({
      success: true,
      config,
      orders,
      verifiedReports,
      bridgeScript,
      structureParity,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load MT5 bridge state' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    await mt5BridgeEngine.hydrate();
    const body = await req.json();
    const action = String(body?.action || 'SAVE_CONFIG').toUpperCase();

    if (action === 'SAVE_CONFIG') {
      const config = await mt5BridgeEngine.updateConfig(body?.config || {});
      return NextResponse.json({
        success: true,
        config,
        bridgeScript: mt5BridgeEngine.getPythonBridgeTemplate(),
      });
    }

    if (action === 'TEST_CONNECTION') {
      if (body?.config) {
        await mt5BridgeEngine.updateConfig(body.config);
      }
      const probe = await mt5BridgeEngine.testConnection();
      return NextResponse.json({
        success: true,
        probe,
        config: mt5BridgeEngine.getConfig(),
      });
    }

    if (action === 'REPLICATE_ORDER') {
      const order = body?.order;
      if (!order || !order.symbol || !order.side) {
        return NextResponse.json(
          { success: false, error: 'Missing required order fields (symbol, side)' },
          { status: 400 }
        );
      }
      const record = await mt5BridgeEngine.replicateOrder({
        qriPositionId: order.qriPositionId,
        symbol: order.symbol as CurrencyPair,
        side: order.side === 'SELL' ? 'SELL' : 'BUY',
        lots: Number(order.lots) || 0.01,
        lockedEntryPrice: Number(order.lockedEntryPrice) || 0,
        stopLoss: Number(order.stopLoss) || 0,
        takeProfit: Number(order.takeProfit) || 0,
        grade: order.grade || 'A',
      });
      return NextResponse.json({
        success: true,
        record,
        orders: mt5BridgeEngine.getReplicatedOrders(40),
      });
    }

    return NextResponse.json({ success: false, error: `Unknown action: ${action}` }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'MT5 bridge operation failed' },
      { status: 500 }
    );
  }
}
