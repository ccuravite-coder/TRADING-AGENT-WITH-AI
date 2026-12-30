import { NextRequest } from 'next/server';
import { BASE_PRICES, CURRENCY_STRENGTH_INDEX, getActiveTradingSession, getSymbolDecimals, PIP_VALUES } from '@/lib/marketData';
import { RealMarketDataService } from '@/lib/realMarketDataService';
import { institutionalWsFeedRouter } from '@/lib/streaming/InstitutionalWsFeedRouter';
import { MarketSessionManager } from '@/lib/marketSessionManager';
import { LiveMarketFeedManager } from '@/lib/liveMarketFeed';
import { unifiedEventBus } from '@/lib/unifiedEventBus';
import { calculateRSI } from '@/lib/indicators';
import { Candle, CurrencyPair, TimeFrame } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const VALID_TIMEFRAMES: TimeFrame[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

interface LiveMomentumMetrics {
  roc1BarPercent: number;
  roc5BarPercent: number;
  momentumBps: number;
  rsi14: number;
  trendVelocity: 'ACCELERATING_BULL' | 'BULLISH' | 'NEUTRAL' | 'BEARISH' | 'ACCELERATING_BEAR';
}

function computeLiveMomentum(candles: Candle[]): LiveMomentumMetrics {
  if (!candles || candles.length < 2) {
    return { roc1BarPercent: 0, roc5BarPercent: 0, momentumBps: 0, rsi14: 50, trendVelocity: 'NEUTRAL' };
  }

  const last = candles[candles.length - 1];
  const prev1 = candles[candles.length - 2];
  const prev5 = candles[Math.max(0, candles.length - 6)];

  const roc1BarPercent = prev1.close > 0 ? Number((((last.close - prev1.close) / prev1.close) * 100).toFixed(4)) : 0;
  const roc5BarPercent = prev5.close > 0 ? Number((((last.close - prev5.close) / prev5.close) * 100).toFixed(4)) : 0;
  const momentumBps = Number((roc1BarPercent * 100).toFixed(2));

  // Authoritative Wilder 14-period RSI aligned with chart & TechnicalAnalyst
  const rsiSeries = calculateRSI(candles.map((c) => c.close), 14);
  const rsi14 = Number((rsiSeries[rsiSeries.length - 1] ?? 50).toFixed(2));

  let trendVelocity: LiveMomentumMetrics['trendVelocity'] = 'NEUTRAL';
  if (roc5BarPercent >= 0.25 && rsi14 >= 60) trendVelocity = 'ACCELERATING_BULL';
  else if (roc5BarPercent > 0.04 || rsi14 > 54) trendVelocity = 'BULLISH';
  else if (roc5BarPercent <= -0.25 && rsi14 <= 40) trendVelocity = 'ACCELERATING_BEAR';
  else if (roc5BarPercent < -0.04 || rsi14 < 46) trendVelocity = 'BEARISH';

  return { roc1BarPercent, roc5BarPercent, momentumBps, rsi14, trendVelocity };
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const rawPair = searchParams.get('pair') || searchParams.get('symbol') || 'XAU/USD';
  const rawTf = searchParams.get('timeframe') || '1h';
  const rawCount = parseInt(searchParams.get('count') || '60', 10);
  const clientFrozen = searchParams.get('frozen') === '1';

  const pair: CurrencyPair = rawPair in BASE_PRICES ? (rawPair as CurrencyPair) : 'XAU/USD';
  const timeframe: TimeFrame = VALID_TIMEFRAMES.includes(rawTf as TimeFrame) ? (rawTf as TimeFrame) : '1h';
  const count = Number.isFinite(rawCount) ? Math.min(Math.max(rawCount, 15), 240) : 60;

  const encoder = new TextEncoder();
  let closed = false;
  let loopTimer: ReturnType<typeof setTimeout> | null = null;
  let maxLifeTimer: ReturnType<typeof setTimeout> | null = null;
  let seq = 0;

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
      const pushFrame = async () => {
        if (closed) return;
        const t0 = performance.now();
        seq += 1;
        const sessionInfo = MarketSessionManager.getMarketSessionInfo(pair);
        const isFrozen = clientFrozen || sessionInfo.isFrozen;

        try {
          institutionalWsFeedRouter.ensureStarted();
          const wsSnap = institutionalWsFeedRouter.getLiveTickSnapshot(pair);
          const { candles, livePrice, ssotVerified, dataSource } = await RealMarketDataService.fetchRealLiveCandles(
            pair,
            timeframe,
            count
          );
          if (closed) return;

          const effectiveMid = wsSnap && wsSnap.provider !== 'SSOT_ANCHOR' && wsSnap.mid > 0 ? wsSnap.mid : livePrice;
          if (isFrozen) {
            MarketSessionManager.setFrozenPrice(pair, effectiveMid);
          }

          LiveMarketFeedManager.setCanonicalFeed(pair, timeframe, candles);
          const rates = await RealMarketDataService.fetchAllLiveRates(pair, effectiveMid);
          if (closed) return;

          LiveMarketFeedManager.updateLiveQuotes(rates);
          const currencyStrength = RealMarketDataService.getLatestCurrencyStrength();
          const activeQuote = rates.find((r) => r.pair === pair);
          const dec = getSymbolDecimals(pair);
          const pipSize = PIP_VALUES[pair] || (pair.includes('JPY') ? 0.01 : 0.0001);
          const ba = LiveMarketFeedManager.getCanonicalBidAsk(pair);
          const bid = wsSnap?.bid && wsSnap.bid > 0 ? wsSnap.bid : (activeQuote?.bid && activeQuote.bid > 0 ? activeQuote.bid : ba.bid);
          const ask = wsSnap?.ask && wsSnap.ask > bid ? wsSnap.ask : (activeQuote?.ask && activeQuote.ask > bid ? activeQuote.ask : ba.ask);
          const spreadPips = Number((Math.max(0, ask - bid) / pipSize).toFixed(1));

          const base = activeQuote?.prevClose || BASE_PRICES[pair] || livePrice;
          const change24h =
            typeof activeQuote?.change24h === 'number'
              ? activeQuote.change24h
              : Number((((livePrice - base) / (base || 1)) * 100).toFixed(2));

          const momentum = computeLiveMomentum(candles);
          const subMsDispatchMs = unifiedEventBus.broadcastTickAndSyncAgents({
            symbol: pair,
            timeframe,
            bid: Number(bid.toFixed(dec)),
            ask: Number(ask.toFixed(dec)),
            mid: Number(effectiveMid.toFixed(dec)),
            spreadPips,
            momentumBps: momentum.momentumBps,
            rsi14: momentum.rsi14,
            isFrozen,
          });
          const busMetrics = unifiedEventBus.getMetrics();
          const latencyMs = Math.max(1, Math.round(performance.now() - t0));
          const verifiedLiveFeed = Boolean(ssotVerified && !RealMarketDataService.isFlatOrSyntheticSeries(candles));

          const payload = {
            type: seq === 1 ? 'SNAPSHOT' : 'MARKET_TICK',
            seq,
            symbol: pair,
            pair,
            timeframe,
            livePrice: Number(effectiveMid.toFixed(dec)),
            bid: Number(bid.toFixed(dec)),
            ask: Number(ask.toFixed(dec)),
            spreadPips,
            change24h,
            candle: candles[candles.length - 1],
            candles,
            rates,
            currencyStrength: currencyStrength.length > 0 ? currencyStrength : CURRENCY_STRENGTH_INDEX,
            activeSession: getActiveTradingSession(new Date(), pair),
            sessionInfo,
            isFrozen,
            momentum,
            eventBusMetrics: {
              sequenceId: busMetrics.sequenceId,
              subMsDispatchMs,
              synchronizedAgentsCount: busMetrics.synchronizedAgentsCount,
              executableBid: Number(bid.toFixed(dec)),
              executableAsk: Number(ask.toFixed(dec)),
              latestParityAudit: busMetrics.latestParityAudit,
            },
            ssotVerified: verifiedLiveFeed,
            dataSource,
            timestamp: Date.now(),
            latencyMs,
          };

          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch (err) {
          if (!closed && seq === 1) {
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({
                  type: 'ERROR',
                  symbol: pair,
                  error: err instanceof Error ? err.message : 'Market stream fetch error',
                  timestamp: Date.now(),
                })}\n\n`
              )
            );
          }
        }
      };

      const scheduleNext = () => {
        if (closed) return;
        const frozen = clientFrozen || MarketSessionManager.isMarketFrozen(pair);
        if (frozen) return;
        loopTimer = setTimeout(async () => {
          await pushFrame();
          scheduleNext();
        }, 1000);
      };

      await pushFrame();
      scheduleNext();

      // Rotate gracefully before Vercel 60s maxDuration
      maxLifeTimer = setTimeout(() => {
        cleanup();
        try {
          controller.enqueue(encoder.encode('retry: 1000\n\n'));
          controller.close();
        } catch {}
      }, 50000);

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
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
