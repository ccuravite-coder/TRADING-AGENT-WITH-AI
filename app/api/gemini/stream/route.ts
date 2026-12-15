import { NextRequest } from 'next/server';
import { geminiBackendClient } from '@/lib/ai/GeminiBackendClient';
import { resolveGeminiOrderFlowContext } from '@/lib/ai/resolveGeminiOrderFlowContext';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Streaming Server-Sent Events (SSE) endpoint for real-time Gemini reasoning thoughts
 * (`thinking_level`) and live Order Flow anchored answers with optional Google Search grounding.
 */
export async function POST(req: NextRequest) {
  let body: any = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const question = String(body?.prompt || body?.question || '').trim();
  if (!question) {
    return new Response(
      JSON.stringify({ success: false, error: 'Prompt is required' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const ctx = await resolveGeminiOrderFlowContext({
    rawSymbol: typeof body?.symbol === 'string' ? body.symbol : 'XAU/USD',
    timeframe: body?.timeframe,
    chartContext: body?.chartContext,
  });
  const useSearchGrounding = Boolean(body?.useSearchGrounding);

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const sendEvent = (event: string, payload: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`));
      };

      sendEvent('init', {
        symbol: ctx.symbol,
        timeframe: ctx.timeframe,
        livePrice: ctx.livePrice,
        indicators: { rsi14: ctx.rsi14, ema20: ctx.ema20, atr14: ctx.atr14 },
        orderFlowCredentials: ctx.orderFlowCredentials,
      });

      try {
        for await (const chunk of geminiBackendClient.streamResearchThoughtTrace({
          symbol: ctx.symbol,
          timeframe: ctx.timeframe,
          livePrice: ctx.livePrice,
          question,
          orderFlowEntry: ctx.orderFlowCredentials.entryPrice,
          stopLoss: ctx.orderFlowCredentials.stopLoss,
          singleTarget: ctx.orderFlowCredentials.takeProfit,
          riskReward: ctx.orderFlowCredentials.riskRewardRatio,
          orderFlowBasis: ctx.orderFlowCredentials.orderFlowBasis,
          rsi14: ctx.rsi14,
          ema20: ctx.ema20,
          atr14: ctx.atr14,
          useSearchGrounding,
        })) {
          sendEvent(chunk.type, chunk);
        }
      } catch (err: any) {
        sendEvent('error', {
          type: 'error',
          geminiPowered: false,
          model: geminiBackendClient.getModelName(),
          error: err?.message || 'Streaming failure',
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
