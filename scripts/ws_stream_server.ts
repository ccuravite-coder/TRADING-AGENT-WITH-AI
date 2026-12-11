/**
 * scripts/ws_stream_server.ts
 * Institutional Low-Latency Node WebSocket Server (using `ws`) for Vision Atlas & Research Engine.
 * Streams normalized tick-by-tick Bid, Ask, Mid & OHLCV updates from InstitutionalWsFeedRouter
 * over ws://localhost:3001 with sub-50ms propagation latency and zero synthetic jitter.
 */

import { WebSocketServer, WebSocket } from 'ws';
import { liveChartTelemetryService } from '../lib/research/LiveChartTelemetryService';
import { institutionalWsFeedRouter } from '../lib/streaming/InstitutionalWsFeedRouter';
import { CurrencyPair } from '../lib/types';

const PORT = Number(process.env.QRI_WS_PORT || 3001);

export function startHighFrequencyWsServer(port: number = PORT) {
  const wss = new WebSocketServer({ port });
  institutionalWsFeedRouter.ensureStarted();
  console.log(`[QRI Institutional WS] Listening on ws://localhost:${port}`);

  wss.on('connection', async (ws: WebSocket, req) => {
    const reqUrl = new URL(req.url || '/', `http://localhost:${port}`);
    const rawSymbol = reqUrl.searchParams.get('symbol') || 'XAU/USD';
    const timeframe = (reqUrl.searchParams.get('timeframe') || '1h').toLowerCase();
    const resolved = liveChartTelemetryService.resolveSymbol(rawSymbol);

    let seq = 0;
    let latest = await liveChartTelemetryService.fetchLiveChartTelemetry(resolved.symbol, timeframe);

    const safeSend = (data: any) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(data));
      }
    };

    const initialTick = institutionalWsFeedRouter.getLiveTickSnapshot(resolved.symbol as CurrencyPair);
    safeSend({
      seq: seq++,
      type: 'SNAPSHOT',
      ...latest,
      bid: initialTick.bid,
      ask: initialTick.ask,
      mid: initialTick.mid,
      spreadPips: initialTick.spreadPips,
      latencyMs: initialTick.latencyMs,
      provider: initialTick.provider,
      candles: latest.recentCandles || [],
      timestamp: Date.now(),
    });

    const quoteRefresh = setInterval(async () => {
      try {
        latest = await liveChartTelemetryService.fetchLiveChartTelemetry(resolved.symbol, timeframe);
      } catch {}
    }, 3000);

    // Broadcast every normalized upstream institutional tick directly (zero random jitter)
    const unsubWsTicks = institutionalWsFeedRouter.subscribeTicks((tick) => {
      if (tick.pair !== resolved.symbol) return;
      safeSend({
        seq: seq++,
        type: 'TICK',
        symbol: latest.symbol,
        tvSymbol: latest.tvSymbol,
        timeframe: latest.timeframe,
        livePrice: tick.mid,
        bid: tick.bid,
        ask: tick.ask,
        mid: tick.mid,
        spreadPips: tick.spreadPips,
        latencyMs: tick.latencyMs,
        provider: tick.provider,
        open: latest.open,
        high: Math.max(latest.high, tick.mid),
        low: Math.min(latest.low, tick.mid),
        close: tick.mid,
        prevClose: tick.prevClose,
        volume: tick.volume ?? latest.volume,
        changePercent: tick.change24h,
        currency: latest.currency,
        indicatorReadings: latest.indicatorReadings,
        source: tick.provider,
        timestamp: tick.timestamp,
      });
    });

    ws.on('close', () => {
      clearInterval(quoteRefresh);
      unsubWsTicks();
    });
  });

  return wss;
}

if (require.main === module) {
  startHighFrequencyWsServer();
}
