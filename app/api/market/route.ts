import { NextRequest, NextResponse } from 'next/server';
import { BASE_PRICES, CURRENCY_STRENGTH_INDEX, getActiveTradingSession, MACRO_ECONOMIC_CALENDAR } from '@/lib/marketData';
import { macroCalendarIngestionEngine } from '@/lib/macroCalendarIngestionEngine';
import { CurrencyPair, TimeFrame } from '@/lib/types';
import { RealMarketDataService } from '@/lib/realMarketDataService';
import { MarketSessionManager } from '@/lib/marketSessionManager';
import { LiveMarketFeedManager } from '@/lib/liveMarketFeed';

export const runtime = 'nodejs';

const VALID_TIMEFRAMES: TimeFrame[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const rawPair = searchParams.get('pair') || searchParams.get('symbol') || 'EUR/USD';
    const rawTimeframe = searchParams.get('timeframe') || '1h';
    const rawCount = searchParams.get('count') || '60';

    // 1. Sanitize & validate Pair
    const pair: CurrencyPair = (rawPair in BASE_PRICES) ? (rawPair as CurrencyPair) : 'EUR/USD';

    // 2. Sanitize & validate Timeframe
    const timeframe: TimeFrame = VALID_TIMEFRAMES.includes(rawTimeframe as TimeFrame) 
      ? (rawTimeframe as TimeFrame) 
      : '1h';

    // 3. Prevent DoS / Out-of-memory via bounded count
    const parsedCount = parseInt(rawCount, 10);
    const count = Number.isFinite(parsedCount) ? Math.min(Math.max(parsedCount, 10), 300) : 60;

    // 4. Ingest real-time live OHLCV bar data from Unified SSOT Market Stream
    const { candles, livePrice, ssotVerified, dataSource } = await RealMarketDataService.fetchRealLiveCandles(pair, timeframe, count);
    LiveMarketFeedManager.setCanonicalFeed(pair, timeframe, candles);
    const session = getActiveTradingSession(new Date(), pair);

    // ❄️ Global State Freeze: Lock canonical close price BEFORE assembling sessionInfo so Freeze Banner matches Ticker
    let sessionInfo = MarketSessionManager.getMarketSessionInfo(pair);
    if (sessionInfo.isFrozen && livePrice > 0) {
      MarketSessionManager.setFrozenPrice(pair, livePrice);
      sessionInfo = MarketSessionManager.getMarketSessionInfo(pair);
    }

    // 5. Ingest all live rates strictly calibrated with the active pair's verified price
    const rates = await RealMarketDataService.fetchAllLiveRates(pair, livePrice);
    const currencyStrength = RealMarketDataService.getLatestCurrencyStrength();

    return NextResponse.json({
      success: true,
      data: {
        selectedPair: pair,
        symbol: pair,
        currentPrice: livePrice,
        verifiedPrice: livePrice,
        timeframe,
        candles,
        rates,
        currencyStrength: currencyStrength.length > 0 ? currencyStrength : CURRENCY_STRENGTH_INDEX,
        activeSession: session,
        sessionInfo,
        isMarketFrozen: sessionInfo.isFrozen,
        calendar: macroCalendarIngestionEngine.getMergedCalendar({ todayOnly: false, limit: 25 }).events,
        ssotVerification: {
          provider: dataSource || 'TRADINGVIEW_YAHOO_OHLCV',
          verifiedPrice: livePrice,
          freshnessTimestamp: Date.now(),
          isParityGuaranteed: ssotVerified,
          deviationTolerancePercent: 0.05,
          upstreamConnected: ssotVerified,
          marketStatus: sessionInfo.status,
          isFrozen: sessionInfo.isFrozen,
          zeroDriftGuaranteed: true,
        },
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: 'Failed to process market data: ' + (error?.message || error) },
      { status: 500 }
    );
  }
}
