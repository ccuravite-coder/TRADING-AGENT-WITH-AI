import { liveChartTelemetryService } from '@/lib/research/LiveChartTelemetryService';
import { orderFlowEngine } from '@/lib/orderFlowEngine';
import { RealMarketDataService } from '@/lib/realMarketDataService';
import { LiveMarketFeedManager } from '@/lib/liveMarketFeed';
import { BASE_PRICES } from '@/lib/marketData';
import type { Candle, CurrencyPair, TimeFrame } from '@/lib/types';

const VALID_TF: TimeFrame[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

/**
 * Resolves live canonical spot, OHLCV indicators, and Order Flow exact single-price
 * credentials for any server-side Gemini endpoint.
 */
export async function resolveGeminiOrderFlowContext(params: {
  rawSymbol?: string;
  timeframe?: string;
  chartContext?: {
    symbol?: string;
    livePrice?: number;
    recentCandles?: Candle[];
    indicatorReadings?: {
      rsi14?: number;
      ema20?: number;
      atr14?: number;
    };
  };
}) {
  const rawTicker = params.rawSymbol?.trim() || 'XAU/USD';
  const resolved = liveChartTelemetryService.resolveSymbol(rawTicker);
  const symbol = resolved.symbol;
  const rawTf = String(params.timeframe || '1h').toLowerCase();
  const timeframe: TimeFrame = VALID_TF.includes(rawTf as TimeFrame) ? (rawTf as TimeFrame) : '1h';

  let candles: Candle[] = Array.isArray(params.chartContext?.recentCandles)
    ? params.chartContext!.recentCandles
    : [];
  let livePrice = Number(params.chartContext?.livePrice || 0);

  if (symbol in BASE_PRICES && (candles.length < 5 || livePrice <= 0)) {
    try {
      const fetched = await RealMarketDataService.fetchRealLiveCandles(symbol as CurrencyPair, timeframe, 60);
      if (fetched.candles.length > 0) {
        LiveMarketFeedManager.setCanonicalFeed(symbol as CurrencyPair, timeframe, fetched.candles);
        candles = fetched.candles;
        livePrice = fetched.livePrice;
      }
    } catch {
      // Fallback gracefully to telemetry service below
    }
  }

  const telemetry =
    params.chartContext && Number(params.chartContext.livePrice || 0) > 0
      ? params.chartContext
      : await liveChartTelemetryService.fetchLiveChartTelemetry(symbol, timeframe);

  const spot = livePrice > 0 ? livePrice : Number(telemetry.livePrice || BASE_PRICES[symbol as CurrencyPair] || 100);
  const rsi14 = telemetry.indicatorReadings?.rsi14 ?? 54.0;
  const ema20 = telemetry.indicatorReadings?.ema20 ?? spot;
  const atr14 =
    telemetry.indicatorReadings?.atr14 && telemetry.indicatorReadings.atr14 > 0
      ? telemetry.indicatorReadings.atr14
      : Number((spot * 0.0045).toFixed(spot < 10 ? 5 : 2));

  const ofPair = (symbol in BASE_PRICES ? symbol : 'XAU/USD') as CurrencyPair;
  const proposedDirection: 'BUY' | 'SELL' = rsi14 >= 52 ? 'BUY' : 'SELL';
  const orderFlowCredentials = orderFlowEngine.deriveOrderFlowTradeCredentials({
    symbol: ofPair,
    direction: proposedDirection,
    livePrice: spot,
    timeframe,
    candles,
  });

  return {
    symbol,
    ofPair,
    timeframe,
    livePrice: spot,
    rsi14,
    ema20,
    atr14,
    candles,
    proposedDirection,
    orderFlowCredentials,
  };
}
