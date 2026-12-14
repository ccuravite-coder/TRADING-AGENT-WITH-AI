/**
 * app/api/research/stream/route.ts
 * High-Frequency SSE Streaming Endpoint for Chart.js (Research Engine & Universal Instruments).
 * Anchors every intra-bar stream tick strictly to live TradingView Scanner + Yahoo Finance telemetry.
 */

import { NextRequest } from 'next/server';
import { liveChartTelemetryService } from '@/lib/research/LiveChartTelemetryService';
import { institutionalWsFeedRouter } from '@/lib/streaming/InstitutionalWsFeedRouter';
import { MarketSessionManager } from '@/lib/marketSessionManager';
import { BASE_PRICES } from '@/lib/marketData';
import type { CurrencyPair } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const rawSymbol = searchParams.get('symbol') || 'NVDA';
  const rawTf = searchParams.get('timeframe') || '1h';
  const clientFrozen = searchParams.get('frozen') === '1';

  const resolved = liveChartTelemetryService.resolveSymbol(rawSymbol);
  const symbol = resolved.symbol;
  const timeframe = rawTf.toLowerCase();

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let seq = 0;
      let isClosed = false;
      institutionalWsFeedRouter.ensureStarted();
      const wsTick = symbol in BASE_PRICES ? institutionalWsFeedRouter.getLiveTickSnapshot(symbol as CurrencyPair) : null;
      let latestTelemetry = await liveChartTelemetryService.fetchLiveChartTelemetry(symbol, timeframe);
      const isFrozen = clientFrozen || MarketSessionManager.isMarketFrozen(symbol as CurrencyPair);

      const sendFrame = (payload: any) => {
        if (isClosed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          isClosed = true;
        }
      };

      const syncCandlesTail = (arr: any[], px: number) => {
        if (!Array.isArray(arr) || arr.length === 0 || !Number.isFinite(px) || px <= 0) return arr || [];
        const copy = [...arr];
        const tail = copy[copy.length - 1];
        copy[copy.length - 1] = {
          ...tail,
          close: px,
          high: Math.max(tail.high, px),
          low: Math.min(tail.low, px),
        };
        return copy;
      };

      const initialLivePrice = wsTick && wsTick.provider !== 'SSOT_ANCHOR' ? wsTick.mid : latestTelemetry.livePrice;

      // 1. Immediate verified SNAPSHOT frame anchored to Institutional WS SSOT Bid/Ask/Mid
      sendFrame({
        seq: seq++,
        type: 'SNAPSHOT',
        symbol: latestTelemetry.symbol,
        tvSymbol: latestTelemetry.tvSymbol,
        timeframe: latestTelemetry.timeframe,
        livePrice: initialLivePrice,
        bid: wsTick?.bid ?? latestTelemetry.livePrice,
        ask: wsTick?.ask ?? latestTelemetry.livePrice,
        mid: wsTick?.mid ?? latestTelemetry.livePrice,
        spreadPips: wsTick?.spreadPips ?? 0,
        latencyMs: wsTick?.latencyMs ?? 8,
        open: latestTelemetry.open,
        high: Math.max(latestTelemetry.high, initialLivePrice),
        low: Math.min(latestTelemetry.low, initialLivePrice),
        close: initialLivePrice,
        prevClose: latestTelemetry.prevClose,
        volume: latestTelemetry.volume,
        changePercent: latestTelemetry.changePercent,
        currency: latestTelemetry.currency,
        candles: syncCandlesTail(latestTelemetry.recentCandles || [], initialLivePrice),
        indicatorReadings: latestTelemetry.indicatorReadings,
        priceScale: latestTelemetry.priceScale,
        source: wsTick?.provider ?? latestTelemetry.source,
        isFrozen,
        timestamp: Date.now(),
      });

      if (isFrozen) {
        req.signal.addEventListener('abort', () => {
          isClosed = true;
          try {
            controller.close();
          } catch {}
        });
        return;
      }

      // 2. Poll authoritative live market quote & OHLCV candles from upstream (Zero Math.random jitter!)
      const quoteRefreshInterval = setInterval(async () => {
        if (isClosed) return;
        if (MarketSessionManager.isMarketFrozen(symbol as CurrencyPair)) return;
        try {
          const fresh = await liveChartTelemetryService.fetchLiveChartTelemetry(symbol, timeframe);
          const liveWs = symbol in BASE_PRICES ? institutionalWsFeedRouter.getLiveTickSnapshot(symbol as CurrencyPair) : null;
          latestTelemetry = fresh;
          const midPx = liveWs && liveWs.provider !== 'SSOT_ANCHOR' ? liveWs.mid : latestTelemetry.livePrice;
          sendFrame({
            seq: seq++,
            type: 'TICK',
            symbol: latestTelemetry.symbol,
            tvSymbol: latestTelemetry.tvSymbol,
            timeframe: latestTelemetry.timeframe,
            livePrice: midPx,
            bid: liveWs?.bid ?? midPx,
            ask: liveWs?.ask ?? midPx,
            mid: midPx,
            spreadPips: liveWs?.spreadPips ?? 0,
            latencyMs: liveWs?.latencyMs ?? 8,
            open: latestTelemetry.open,
            high: Math.max(latestTelemetry.high, midPx),
            low: Math.min(latestTelemetry.low, midPx),
            close: midPx,
            prevClose: latestTelemetry.prevClose,
            volume: latestTelemetry.volume,
            changePercent: latestTelemetry.changePercent,
            currency: latestTelemetry.currency,
            candles: syncCandlesTail(latestTelemetry.recentCandles || [], midPx),
            indicatorReadings: latestTelemetry.indicatorReadings,
            priceScale: latestTelemetry.priceScale,
            source: liveWs?.provider ?? latestTelemetry.source,
            isFrozen: false,
            timestamp: Date.now(),
          });
        } catch {}
      }, 3000);

      const maxLifeTimer = setTimeout(() => {
        isClosed = true;
        clearInterval(quoteRefreshInterval);
        try {
          controller.enqueue(encoder.encode('retry: 1200\n\n'));
          controller.close();
        } catch {}
      }, 50000);

      req.signal.addEventListener('abort', () => {
        isClosed = true;
        clearTimeout(maxLifeTimer);
        clearInterval(quoteRefreshInterval);
        try {
          controller.close();
        } catch {}
      });
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
