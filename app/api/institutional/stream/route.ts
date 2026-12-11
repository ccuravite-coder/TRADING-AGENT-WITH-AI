import { NextRequest } from 'next/server';
import { resolveInstitutionalAssetContext } from '@/lib/institutional/helpers';
import { institutionalHubService } from '@/lib/institutional/InstitutionalHubService';
import { LiveMarketFeedManager } from '@/lib/liveMarketFeed';
import { RealMarketDataService } from '@/lib/realMarketDataService';
import { MarketSessionManager } from '@/lib/marketSessionManager';
import type { CurrencyPair, TimeFrame } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const symbol = searchParams.get('symbol') || 'XAU/USD';
  const timeframe = (searchParams.get('timeframe') as TimeFrame) || '1h';
  const clientFrozen = searchParams.get('frozen') === '1';

  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let maxLifeTimer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;
  let seq = 0;

  const cleanup = () => {
    closed = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (maxLifeTimer) {
      clearTimeout(maxLifeTimer);
      maxLifeTimer = null;
    }
  };

  const stream = new ReadableStream({
    async start(controller) {
      const sendFrame = async () => {
        if (closed) return;
        const t0 = performance.now();
        seq += 1;
        const preCtx = resolveInstitutionalAssetContext(symbol, timeframe);
        const targetPair = preCtx.symbol as CurrencyPair;
        try {
          const { candles } = await RealMarketDataService.fetchRealLiveCandles(targetPair, timeframe, 60);
          if (!closed && candles.length > 0) {
            LiveMarketFeedManager.setCanonicalFeed(targetPair, timeframe, candles);
          }
        } catch {
          // Use latest canonical cache if upstream times out transiently
        }
        if (closed) return;

        const ctx = resolveInstitutionalAssetContext(symbol, timeframe);
        const isFrozen = clientFrozen || MarketSessionManager.isMarketFrozen(ctx.symbol as CurrencyPair);
        const tickSpot = Number(ctx.spotPrice.toFixed(ctx.decimals));
        const enrichment = institutionalHubService.getDebateEnrichment(ctx.symbol, timeframe);

        const bars = LiveMarketFeedManager.getCanonicalCandles(ctx.symbol as CurrencyPair, timeframe);
        const avgVol = bars.length > 1
          ? bars.slice(-20).reduce((s, b) => s + (b.volume || 0), 0) / Math.min(20, bars.length)
          : 1;
        const lastVol = bars.length > 0 ? bars[bars.length - 1].volume || avgVol : avgVol;
        const realRvol = avgVol > 0 ? Number(Math.max(0.2, Math.min(8.0, lastVol / avgVol)).toFixed(2)) : 1.0;
        const measuredMs = Number(Math.max(0.4, performance.now() - t0).toFixed(1));

        const payload = {
          type: seq === 1 ? 'SNAPSHOT' : 'INST_TICK',
          seq,
          symbol: ctx.symbol,
          timeframe,
          spotPrice: tickSpot,
          isFrozen,
          fixLatencyMs: isFrozen ? 0 : measuredMs,
          rvolMultiplier: realRvol,
          zeroGammaFlip: enrichment.zeroGammaFlipLevel,
          slippageBps: enrichment.slippageBps,
          altAlphaScore: enrichment.altDataAlphaScore,
          timestamp: Date.now(),
        };
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          cleanup();
        }
      };

      const scheduleNext = () => {
        if (closed || clientFrozen || MarketSessionManager.isMarketFrozen(symbol as CurrencyPair)) return;
        timer = setTimeout(async () => {
          await sendFrame();
          scheduleNext();
        }, 1000);
      };

      await sendFrame();
      scheduleNext();

      // Graceful close before Vercel 60s limit so EventSource reconnects cleanly
      maxLifeTimer = setTimeout(() => {
        cleanup();
        try {
          controller.enqueue(encoder.encode('retry: 1000\n\n'));
          controller.close();
        } catch {}
      }, 50000);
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
      Connection: 'keep-alive',
    },
  });
}
