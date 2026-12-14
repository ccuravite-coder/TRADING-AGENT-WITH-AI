import { NextRequest } from 'next/server';
import { visionAtlasEngine } from '@/lib/visionAtlasEngine';
import { MarketSessionManager } from '@/lib/marketSessionManager';
import { RealMarketDataService } from '@/lib/realMarketDataService';
import { institutionalWsFeedRouter } from '@/lib/streaming/InstitutionalWsFeedRouter';
import { LiveMarketFeedManager } from '@/lib/liveMarketFeed';
import { CurrencyPair, TimeFrame } from '@/lib/types';
import { BASE_PRICES } from '@/lib/marketData';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const rawSymbol = searchParams.get('symbol') || searchParams.get('pair') || 'XAU/USD';
  const rawTf = searchParams.get('timeframe') || '1h';
  const clientFrozen = searchParams.get('frozen') === '1';

  const symbol: CurrencyPair = (rawSymbol in BASE_PRICES) ? (rawSymbol as CurrencyPair) : 'XAU/USD';
  const timeframe: TimeFrame = (['1m', '5m', '15m', '1h', '4h', '1d'].includes(rawTf)) ? (rawTf as TimeFrame) : '1h';
  const frozen = clientFrozen || MarketSessionManager.isMarketFrozen(symbol);

  const encoder = new TextEncoder();
  let closed = false;
  let loopTimer: ReturnType<typeof setTimeout> | null = null;
  let maxLifeTimer: ReturnType<typeof setTimeout> | null = null;

  const cleanup = () => {
    closed = true;
    if (loopTimer) {
      clearTimeout(loopTimer);
      loopTimer = null;
    }
    if (maxLifeTimer) {
      clearTimeout(maxLifeTimer);
      maxLifeTimer = null;
    }
  };

  const stream = new ReadableStream({
    async start(controller) {
      // 1. Immediate live Institutional WebSocket + OHLCV snapshot
      try {
        institutionalWsFeedRouter.ensureStarted();
        await institutionalWsFeedRouter.reconcileMultiAssetQuotes([symbol]).catch(() => {});
        const { candles, livePrice } = await RealMarketDataService.fetchRealLiveCandles(symbol, timeframe, 60);
        const wsSnap = institutionalWsFeedRouter.getLiveTickSnapshot(symbol);
        const liveMid = wsSnap.provider !== 'SSOT_ANCHOR' && wsSnap.mid > 0 ? wsSnap.mid : livePrice;
        const syncedInitialCandles =
          candles.length > 0 && liveMid > 0
            ? [
                ...candles.slice(0, -1),
                {
                  ...candles[candles.length - 1],
                  close: liveMid,
                  high: Math.max(candles[candles.length - 1].high, liveMid),
                  low: Math.min(candles[candles.length - 1].low, liveMid),
                },
              ]
            : candles;
        if (!closed) {
          LiveMarketFeedManager.setCanonicalFeed(symbol, timeframe, syncedInitialCandles);
          const initialPayload = visionAtlasEngine.generateAnalysisPayload(symbol, timeframe, syncedInitialCandles);
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify({
              type: 'SNAPSHOT',
              isFrozen: frozen,
              bid: wsSnap.bid || liveMid,
              ask: wsSnap.ask || liveMid,
              mid: liveMid,
              livePrice: liveMid,
              spreadPips: wsSnap.spreadPips,
              latencyMs: wsSnap.latencyMs,
              telemetry: initialPayload.telemetry,
              candles: syncedInitialCandles,
              payload: { ...initialPayload, candles: syncedInitialCandles },
              timestamp: Date.now(),
            })}\n\n`)
          );
        }
      } catch (err) {
        console.error('Vision Atlas SSE initial snapshot error:', err);
      }

      if (frozen) {
        req.signal.addEventListener('abort', () => {
          cleanup();
          try { controller.close(); } catch {}
        });
        return;
      }

      // 2. High-frequency (500ms) Institutional WebSocket-synced pipeline (eliminates TradingView throttling)
      const scheduleTick = () => {
        if (closed || MarketSessionManager.isMarketFrozen(symbol)) return;
        loopTimer = setTimeout(async () => {
          if (closed || MarketSessionManager.isMarketFrozen(symbol)) return;
          try {
            const liveFetch = await RealMarketDataService.fetchRealLiveCandles(symbol, timeframe, 60);
            const wsSnap = institutionalWsFeedRouter.getLiveTickSnapshot(symbol);
            const candles = liveFetch.candles;
            if (closed) return;
            const liveMid =
              wsSnap && wsSnap.provider !== 'SSOT_ANCHOR' && wsSnap.mid > 0
                ? wsSnap.mid
                : liveFetch.livePrice;
            const syncedCandles = candles.length > 0 && liveMid > 0
              ? [
                  ...candles.slice(0, -1),
                  {
                    ...candles[candles.length - 1],
                    close: liveMid,
                    high: Math.max(candles[candles.length - 1].high, liveMid),
                    low: Math.min(candles[candles.length - 1].low, liveMid),
                  },
                ]
              : candles;
            LiveMarketFeedManager.setCanonicalFeed(symbol, timeframe, syncedCandles);
            const tick = visionAtlasEngine.generateLiveStreamTick(symbol, timeframe, syncedCandles);
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(tick)}\n\n`)
            );
          } catch {
            cleanup();
            try { controller.close(); } catch {}
            return;
          }
          scheduleTick();
        }, 500);
      };

      scheduleTick();

      maxLifeTimer = setTimeout(() => {
        cleanup();
        try {
          controller.enqueue(encoder.encode('retry: 1000\n\n'));
          controller.close();
        } catch {}
      }, 50000);

      // Handle client disconnect
      req.signal.addEventListener('abort', () => {
        cleanup();
        try { controller.close(); } catch {}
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
