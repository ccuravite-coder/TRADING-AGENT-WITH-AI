import { NextRequest, NextResponse } from 'next/server';
import { mt5BridgeEngine } from '@/lib/mt5/MT5BridgeEngine';
import { geminiStructureReasoningEngine } from '@/lib/ai/GeminiStructureReasoningEngine';
import { knowledgeQueryGateway } from '@/lib/knowledge/KnowledgeQueryGateway';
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
    const knowledgeGatewaySummary = knowledgeQueryGateway.getSanitizedSummary();
    return NextResponse.json({
      success: true,
      config,
      orders,
      verifiedReports,
      bridgeScript,
      structureParity,
      knowledgeGatewaySummary,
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
      const entry = Number(order.lockedEntryPrice);
      const sl = Number(order.stopLoss);
      const tp = Number(order.takeProfit);
      const side = order.side === 'SELL' ? 'SELL' : 'BUY';
      const hasRangeConflict =
        (order.entryRange !== undefined && order.entryRange !== null) ||
        (order.entryMin !== undefined && order.entryMax !== undefined && Number(order.entryMin) !== Number(order.entryMax)) ||
        (order.takeProfit2 !== undefined && Number(order.takeProfit2) > 0 && Number(order.takeProfit2) !== tp);
      const validGeometry =
        Number.isFinite(entry) &&
        entry > 0 &&
        Number.isFinite(sl) &&
        sl > 0 &&
        Number.isFinite(tp) &&
        tp > 0 &&
        (side === 'BUY' ? sl < entry && entry < tp : tp < entry && entry < sl);
      if (hasRangeConflict || !validGeometry) {
        return NextResponse.json(
          {
            success: false,
            error: 'MT5 bridge requires unified single-price Entry, single Target (TP), and valid SL/Entry/TP geometry.',
          },
          { status: 400 }
        );
      }
      const record = await mt5BridgeEngine.replicateOrder({
        qriPositionId: order.qriPositionId,
        symbol: order.symbol as CurrencyPair,
        side,
        lots: Number(order.lots) || 0.01,
        lockedEntryPrice: entry,
        stopLoss: sl,
        takeProfit: tp,
        grade: order.grade || 'A',
      });
      return NextResponse.json({
        success: true,
        record,
        orders: mt5BridgeEngine.getReplicatedOrders(40),
      });
    }

    if (action === 'UPDATE_STRUCTURAL_SL' || action === 'AUTONOMOUS_INVALIDATION_EXIT') {
      const symbol = body?.symbol as CurrencyPair;
      if (!symbol) {
        return NextResponse.json({ success: false, error: 'Missing symbol' }, { status: 400 });
      }
      const res = await mt5BridgeEngine.updateDynamicStructuralStopOrExit({
        symbol,
        newStopLoss: typeof body?.newStopLoss === 'number' ? body.newStopLoss : undefined,
        closeImmediately: action === 'AUTONOMOUS_INVALIDATION_EXIT' || Boolean(body?.closeImmediately),
        exitPrice: typeof body?.exitPrice === 'number' ? body.exitPrice : undefined,
        reason: String(body?.reason || action),
      });
      return NextResponse.json({
        success: true,
        ...res,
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
