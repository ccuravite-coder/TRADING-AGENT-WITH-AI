import { NextRequest } from 'next/server';
import { orderFlowEngine } from '@/lib/orderFlowEngine';
import { MarketSessionManager } from '@/lib/marketSessionManager';
import { RealMarketDataService } from '@/lib/realMarketDataService';
import { LiveMarketFeedManager } from '@/lib/liveMarketFeed';
import { CurrencyPair } from '@/lib/types';
import { BASE_PRICES } from '@/lib/marketData';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const rawSymbol = searchParams.get('symbol') || 'XAU/USD';
  const symbol: CurrencyPair = (rawSymbol in BASE_PRICES) ? (rawSymbol as CurrencyPair) : 'XAU/USD';
  const clientFrozen = searchParams.get('frozen') === '1';

  const encoder = new TextEncoder();
  let closed = false;
  let tickTimer: ReturnType<typeof setTimeout> | null = null;
  let maxLifeTimer: ReturnType<typeof setTimeout> | null = null;
  let tickCount = 0;

  const cleanup = () => {
    closed = true;
    if (tickTimer) {
      clearTimeout(tickTimer);
      tickTimer = null;
    }
    if (maxLifeTimer) {
      clearTimeout(maxLifeTimer);
      maxLifeTimer = null;
    }
  };

  const stream = new ReadableStream({
    async start(controller) {
      const frozen = clientFrozen || MarketSessionManager.isMarketFrozen(symbol);

      // 1. Pull latest live TradingView quote + candles before computing initial Order Flow snapshot
      try {
        const { candles } = await RealMarketDataService.fetchRealLiveCandles(symbol, '1h', 60);
        if (!closed && candles.length > 0) {
          LiveMarketFeedManager.setCanonicalFeed(symbol, '1h', candles);
        }
      } catch {}

      if (!closed) {
        const initialReport = orderFlowEngine.analyzeOrderFlow(symbol);
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ type: 'ORDER_FLOW_SNAPSHOT', symbol, isFrozen: frozen, payload: initialReport })}\n\n`)
        );
      }

      // 2. Continuous 1-second TradingView-synced Order Flow stream (paused under Global State Freeze)
      const scheduleNext = () => {
        if (closed || frozen || MarketSessionManager.isMarketFrozen(symbol)) return;
        tickTimer = setTimeout(async () => {
          if (closed || MarketSessionManager.isMarketFrozen(symbol)) return;
          try {
            tickCount += 1;
            const { candles } = await RealMarketDataService.fetchRealLiveCandles(symbol, '1h', 60);
            if (closed) return;
            if (candles.length > 0) {
              LiveMarketFeedManager.setCanonicalFeed(symbol, '1h', candles);
            }
            const tick = orderFlowEngine.generateLiveStreamTick(symbol);
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ ...tick, symbol })}\n\n`));

            if (tickCount % 5 === 0) {
              const freshReport = orderFlowEngine.analyzeOrderFlow(symbol);
              controller.enqueue(
                encoder.encode(`data: ${JSON.stringify({ type: 'ORDER_FLOW_SNAPSHOT', symbol, isFrozen: false, payload: freshReport })}\n\n`)
              );
            }
          } catch {
            cleanup();
            try { controller.close(); } catch {}
            return;
          }
          scheduleNext();
        }, 1000);
      };

      scheduleNext();

      maxLifeTimer = setTimeout(() => {
        cleanup();
        try {
          controller.enqueue(encoder.encode('retry: 1000\n\n'));
          controller.close();
        } catch {}
      }, 50000);

      // Handle client disconnect / connection close
      req.signal.addEventListener('abort', () => {
        cleanup();
        try {
          controller.close();
        } catch {}
      });
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
