import { BASE_PRICES, PIP_VALUES } from './marketData';
import { RealMarketDataService } from './realMarketDataService';
import { LiveMarketFeedManager } from './liveMarketFeed';
import { unifiedEventBus } from './unifiedEventBus';
import { Candle, CurrencyPair, TimeFrame } from './types';

const VALID_TF: TimeFrame[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

export interface HydratedMarketContext {
  pair: CurrencyPair | null;
  timeframe: TimeFrame;
  candles: Candle[];
  livePrice: number;
  bid: number;
  ask: number;
  spreadPips: number;
  dataSource: string;
}

/**
 * Shared zero-duplication server hydrator ensuring any backend API route
 * evaluates against live TradingView Global/India + Binance/Yahoo candles & executable Bid/Ask.
 */
export async function hydrateServerSymbolFeed(
  rawSymbol?: string | null,
  rawTimeframe?: string | null,
  count: number = 60
): Promise<HydratedMarketContext> {
  const tf: TimeFrame = rawTimeframe && VALID_TF.includes(rawTimeframe as TimeFrame)
    ? (rawTimeframe as TimeFrame)
    : '1h';

  const normalized = (rawSymbol || '').trim();
  const upper = normalized.toUpperCase();
  const matchedPair = (
    normalized in BASE_PRICES
      ? normalized
      : upper in BASE_PRICES
        ? upper
        : null
  ) as CurrencyPair | null;

  if (!matchedPair) {
    return {
      pair: null,
      timeframe: tf,
      candles: [],
      livePrice: 0,
      bid: 0,
      ask: 0,
      spreadPips: 0,
      dataSource: 'EXTERNAL_SYMBOL',
    };
  }

  try {
    const [{ candles, livePrice, dataSource }, quotes] = await Promise.all([
      RealMarketDataService.fetchRealLiveCandles(matchedPair, tf, count),
      RealMarketDataService.fetchTradingViewQuotes([matchedPair]),
    ]);
    if (candles.length > 0) {
      LiveMarketFeedManager.setCanonicalFeed(matchedPair, tf, candles);
    }
    const quote = quotes.get(matchedPair);
    if (quote && quote.price > 0) {
      LiveMarketFeedManager.updateLiveQuotes([quote]);
    }

    const ba = LiveMarketFeedManager.getCanonicalBidAsk(matchedPair);
    const pipMult = PIP_VALUES[matchedPair] || (matchedPair.includes('JPY') ? 0.01 : 0.0001);
    const bid = quote?.bid && quote.bid > 0 ? quote.bid : ba.bid;
    const ask = quote?.ask && quote.ask > bid ? quote.ask : ba.ask;
    const spreadPips = Number((Math.max(0, ask - bid) / pipMult).toFixed(2));

    unifiedEventBus.broadcastTickAndSyncAgents({
      symbol: matchedPair,
      timeframe: tf,
      bid,
      ask,
      mid: livePrice || quote?.price || LiveMarketFeedManager.getCanonicalPrice(matchedPair),
      spreadPips,
    });

    return {
      pair: matchedPair,
      timeframe: tf,
      candles,
      livePrice: livePrice || quote?.price || LiveMarketFeedManager.getCanonicalPrice(matchedPair),
      bid,
      ask,
      spreadPips,
      dataSource: dataSource || 'TRADINGVIEW_YAHOO_OHLCV',
    };
  } catch {
    const fallbackCandles = LiveMarketFeedManager.getCanonicalCandles(matchedPair, tf);
    const fallbackPrice = LiveMarketFeedManager.getCanonicalPrice(matchedPair) || BASE_PRICES[matchedPair];
    const ba = LiveMarketFeedManager.getCanonicalBidAsk(matchedPair);
    const pipMult = PIP_VALUES[matchedPair] || (matchedPair.includes('JPY') ? 0.01 : 0.0001);
    return {
      pair: matchedPair,
      timeframe: tf,
      candles: fallbackCandles,
      livePrice: fallbackPrice,
      bid: ba.bid,
      ask: ba.ask,
      spreadPips: Number((Math.max(0, ba.ask - ba.bid) / pipMult).toFixed(2)),
      dataSource: 'CANONICAL_FALLBACK',
    };
  }
}

export async function hydrateServerAllQuotes(): Promise<void> {
  try {
    const quotes = await RealMarketDataService.fetchTradingViewQuotes();
    if (quotes.size > 0) {
      LiveMarketFeedManager.updateLiveQuotes(Array.from(quotes.values()));
    }
  } catch {}
}
