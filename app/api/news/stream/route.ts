import { NextRequest } from 'next/server';
import { realTimeNewsEngine } from '@/lib/newsEngine';
import { MarketSessionManager } from '@/lib/marketSessionManager';
import { CurrencyPair } from '@/lib/types';
import { BASE_PRICES } from '@/lib/marketData';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const rawSymbol = searchParams.get('symbol') || 'XAU/USD';
  const symbol: CurrencyPair = (rawSymbol in BASE_PRICES) ? (rawSymbol as CurrencyPair) : 'XAU/USD';
  const impactSort = (searchParams.get('impactSort') || 'ALL') as 'ALL' | 'LOW_TO_HIGH' | 'HIGH_TO_LOW';
  const category = searchParams.get('category') || 'ALL';
  const impact = searchParams.get('impact') || 'ALL';
  const clientFrozen = searchParams.get('frozen') === '1';

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let isClosed = false;
      const seenIds = new Set<string>();
      const frozen = clientFrozen || MarketSessionManager.isMarketFrozen(symbol);

      // 1. Immediate initial live RSS snapshot (zero synthetic [FLASH] rotation)
      try {
        const initialArticles = await realTimeNewsEngine.fetchLiveRssForSymbol(symbol, impactSort, category, impact);
        initialArticles.forEach((a) => seenIds.add(a.title.toLowerCase()));
        const initialSynthesis = realTimeNewsEngine.synthesizeSentiment(initialArticles);
        const sources = realTimeNewsEngine.getMonitoredSources();

        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({
            type: 'SNAPSHOT',
            articles: initialArticles,
            synthesis: initialSynthesis,
            sources,
            isFrozen: frozen,
            timestamp: Date.now(),
          })}\n\n`)
        );
      } catch (err) {
        console.error('SSE initial RSS news snapshot error:', err);
      }

      if (frozen) {
        req.signal.addEventListener('abort', () => {
          isClosed = true;
          try { controller.close(); } catch {}
        });
        return;
      }

      // 2. Poll real RSS wires every 12 seconds and push only genuine newly arrived headlines
      const interval = setInterval(async () => {
        if (isClosed) return;
        if (MarketSessionManager.isMarketFrozen(symbol)) return;
        try {
          const freshArticles = await realTimeNewsEngine.fetchLiveRssForSymbol(symbol, impactSort, category, impact);
          const freshNew = freshArticles.filter((a) => !seenIds.has(a.title.toLowerCase()));
          for (const article of freshNew.slice(0, 3)) {
            seenIds.add(article.title.toLowerCase());
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({
                type: 'TICK',
                article,
                timestamp: Date.now(),
              })}\n\n`)
            );
          }
        } catch {
          clearInterval(interval);
          try { controller.close(); } catch {}
        }
      }, 12000);

      const maxLifeTimer = setTimeout(() => {
        isClosed = true;
        clearInterval(interval);
        try {
          controller.enqueue(encoder.encode('retry: 1500\n\n'));
          controller.close();
        } catch {}
      }, 50000);

      req.signal.addEventListener('abort', () => {
        isClosed = true;
        clearTimeout(maxLifeTimer);
        clearInterval(interval);
      });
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
