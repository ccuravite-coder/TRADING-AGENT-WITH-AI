import { NextRequest, NextResponse } from 'next/server';
import { knowledgeQueryGateway } from '@/lib/knowledge/KnowledgeQueryGateway';
import { postgresHybridStore } from '@/lib/db/postgresHybridStore';
import type {
  GatewaySignalSynthesisRequest,
  KnowledgeSiloId,
} from '@/lib/knowledge/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 30;

export async function GET() {
  try {
    await postgresHybridStore.ensureReady();
    const summary = knowledgeQueryGateway.getSanitizedSummary();
    return NextResponse.json({
      success: true,
      data: summary,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to read Unified Knowledge Gateway summary' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    await postgresHybridStore.ensureReady();
    const body = await req.json().catch(() => ({}));
    const action = body?.action || 'SYNTHESIZE_SIGNAL';

    if (action === 'SYNTHESIZE_SIGNAL') {
      const payload = body?.payload as GatewaySignalSynthesisRequest | undefined;
      if (!payload || !payload.symbol || !Number.isFinite(Number(payload.spotPrice))) {
        return NextResponse.json(
          { success: false, error: 'Missing required symbol or valid spotPrice for Knowledge Gateway synthesis.' },
          { status: 400 }
        );
      }
      const result = knowledgeQueryGateway.synthesizeSignal({
        ...payload,
        spotPrice: Number(payload.spotPrice),
        atr: Number(payload.atr || Number(payload.spotPrice) * 0.0025),
      });
      return NextResponse.json({ success: true, data: result });
    }

    if (action === 'EVALUATE_POST_ENTRY_TICK') {
      const result = knowledgeQueryGateway.evaluatePostEntryTickInvalidation({
        direction: body.direction === 'SELL' ? 'SELL' : 'BUY',
        entryPrice: Number(body.entryPrice),
        currentStopLoss: Number(body.currentStopLoss),
        breakevenTriggerPrice: Number(body.breakevenTriggerPrice),
        latestPrice: Number(body.latestPrice),
        latestCandleClose: Number(body.latestCandleClose ?? body.latestPrice),
        counterDisplacementDetected: Boolean(body.counterDisplacementDetected),
      });
      return NextResponse.json({ success: true, data: result });
    }

    if (action === 'RECORD_POST_TRADE_OUTCOME') {
      const recorded = knowledgeQueryGateway.recordPostTradeOutcome({
        symbol: String(body.symbol || 'XAU/USD'),
        direction: body.direction === 'SELL' ? 'SELL' : 'BUY',
        outcome: body.outcome || 'TP_HIT',
        rMultiple: Number(body.rMultiple ?? 2.8),
        constituentUnifiedIds: Array.isArray(body.constituentUnifiedIds) ? body.constituentUnifiedIds : [],
      });
      await postgresHybridStore.flushPostgresWrites();
      return NextResponse.json({ success: true, data: recorded });
    }

    if (action === 'HOT_RELOAD_PDF_BATCH') {
      const reloaded = knowledgeQueryGateway.hotReloadPdfBatch();
      await postgresHybridStore.flushPostgresWrites();
      return NextResponse.json({ success: true, data: reloaded });
    }

    if (action === 'INGEST_PDF_BASE64') {
      if (typeof body.base64 !== 'string' || body.base64.length < 16) {
        return NextResponse.json({ success: false, error: 'Invalid PDF base64 payload.' }, { status: 400 });
      }
      const buffer = Buffer.from(body.base64, 'base64');
      const ingested = knowledgeQueryGateway.ingestCustomPdfBuffer({
        buffer,
        pdfId: String(body.pdfId || `PDF_CUSTOM_${Date.now()}`),
        documentTitle: String(body.documentTitle || 'Custom Institutional PDF Upload'),
        sourceFileName: String(body.sourceFileName || 'upload.pdf'),
        siloId: body.siloId as KnowledgeSiloId | undefined,
      });
      await postgresHybridStore.flushPostgresWrites();
      return NextResponse.json({ success: true, data: ingested });
    }

    return NextResponse.json({ success: false, error: `Unsupported action: ${action}` }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || 'Knowledge Gateway execution error' },
      { status: 500 }
    );
  }
}
