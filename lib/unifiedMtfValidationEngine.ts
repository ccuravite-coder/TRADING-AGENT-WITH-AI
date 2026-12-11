import { calculateEMA, calculateMACD, calculateRSI } from './indicators';
import { LiveMarketFeedManager } from './liveMarketFeed';
import { liveMarketAnchorConstraintEngine } from './liveMarketAnchorConstraintEngine';
import { proximityValidationEngine } from './proximityValidationEngine';
import { BASE_PRICES, getSymbolDecimals } from './marketData';
import type {
  Candle,
  CurrencyPair,
  MtfBiasDirection,
  MtfTimeframeReading,
  TimeFrame,
  UnifiedMtfValidationResult,
} from './types';

const ACTIVE_MTF_TIMEFRAMES: TimeFrame[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

function resampleCandles(source: Candle[], groupSize: number): Candle[] {
  if (!source || source.length === 0 || groupSize <= 1) return source || [];
  const out: Candle[] = [];
  for (let i = 0; i < source.length; i += groupSize) {
    const chunk = source.slice(i, i + groupSize);
    if (chunk.length === 0) continue;
    const open = chunk[0].open;
    const close = chunk[chunk.length - 1].close;
    const high = Math.max(...chunk.map((c) => c.high));
    const low = Math.min(...chunk.map((c) => c.low));
    const volume = chunk.reduce((sum, c) => sum + (c.volume || 0), 0);
    out.push({
      time: chunk[chunk.length - 1].time,
      timestamp: chunk[chunk.length - 1].timestamp,
      open,
      high,
      low,
      close,
      volume,
    });
  }
  return out;
}

function evaluateSeriesStance(
  timeframe: TimeFrame,
  candles: Candle[],
  source: MtfTimeframeReading['source'],
  decimals: number
): MtfTimeframeReading {
  if (!candles || candles.length < 4) {
    const px = candles?.[candles.length - 1]?.close ?? 0;
    return {
      timeframe,
      bias: 'NEUTRAL',
      rsi14: 50,
      emaFast: Number(px.toFixed(decimals)),
      emaSlow: Number(px.toFixed(decimals)),
      macdHistogram: 0,
      structure: 'RANGE',
      candleCount: candles?.length || 0,
      source,
    };
  }

  const closes = candles.map((c) => c.close);
  const lastIdx = closes.length - 1;
  const rsiArr = calculateRSI(closes, Math.min(14, Math.max(4, closes.length - 1)));
  const emaFastArr = calculateEMA(closes, Math.min(9, closes.length));
  const emaSlowArr = calculateEMA(closes, Math.min(21, closes.length));
  const macd = calculateMACD(closes);

  const rsi14 = Number((rsiArr[lastIdx] ?? 50).toFixed(1));
  const emaFast = Number((emaFastArr[lastIdx] ?? closes[lastIdx]).toFixed(decimals));
  const emaSlow = Number((emaSlowArr[lastIdx] ?? closes[lastIdx]).toFixed(decimals));
  const macdHistogram = Number((macd.histogram[lastIdx] ?? 0).toFixed(decimals + 2));

  const lastClose = closes[lastIdx];
  const prevRef = closes[Math.max(0, lastIdx - Math.min(5, Math.floor(closes.length / 3)))];
  const pctSlope = prevRef > 0 ? ((lastClose - prevRef) / prevRef) * 100 : 0;

  let bullPoints = 0;
  let bearPoints = 0;

  if (lastClose > emaFast && emaFast >= emaSlow) bullPoints += 2;
  else if (lastClose < emaFast && emaFast <= emaSlow) bearPoints += 2;

  if (rsi14 >= 53) bullPoints += 2;
  else if (rsi14 <= 47) bearPoints += 2;

  if (macdHistogram > 0) bullPoints += 1;
  else if (macdHistogram < 0) bearPoints += 1;

  if (pctSlope > 0.04) bullPoints += 1;
  else if (pctSlope < -0.04) bearPoints += 1;

  let bias: MtfBiasDirection = 'NEUTRAL';
  let structure: MtfTimeframeReading['structure'] = 'RANGE';

  if (bullPoints >= 4 && bearPoints <= 1) {
    bias = 'BULLISH';
    structure = 'BOS_BULLISH';
  } else if (bearPoints >= 4 && bullPoints <= 1) {
    bias = 'BEARISH';
    structure = 'BOS_BEARISH';
  }

  return {
    timeframe,
    bias,
    rsi14,
    emaFast,
    emaSlow,
    macdHistogram,
    structure,
    candleCount: candles.length,
    source,
  };
}

export class UnifiedMtfValidationEngine {
  private static instance: UnifiedMtfValidationEngine;
  private cache = new Map<CurrencyPair, UnifiedMtfValidationResult>();

  private constructor() {}

  public static getInstance(): UnifiedMtfValidationEngine {
    if (!UnifiedMtfValidationEngine.instance) {
      UnifiedMtfValidationEngine.instance = new UnifiedMtfValidationEngine();
    }
    return UnifiedMtfValidationEngine.instance;
  }

  /**
   * Authoritative Multi-Timeframe Gatekeeper across 1m, 5m, 15m, 1h, 4h, 1d.
   * Synthesizes real canonical buffers when present or hierarchical resampled horizons
   * from the primary canonical OHLCV series, strictly blocking conflicting alerts (e.g. 1h vs 1m).
   */
  public evaluateAndGate(
    symbol: CurrencyPair,
    primaryTimeframe: TimeFrame = '1h',
    primaryCandles: Candle[] = [],
    options?: { minAgreementFrames?: number }
  ): UnifiedMtfValidationResult {
    const decimals = getSymbolDecimals(symbol);
    const minAgreementFrames = options?.minAgreementFrames ?? 4;

    const basePrimary =
      primaryCandles && primaryCandles.length > 0
        ? primaryCandles
        : LiveMarketFeedManager.getCanonicalCandles(symbol, primaryTimeframe);

    const perTimeframe: MtfTimeframeReading[] = ACTIVE_MTF_TIMEFRAMES.map((tf) => {
      const hasDedicatedFeed = LiveMarketFeedManager.hasCanonicalFeed(symbol, tf);
      if (tf === primaryTimeframe && basePrimary.length > 0) {
        return evaluateSeriesStance(tf, basePrimary, 'CANONICAL_FEED', decimals);
      }
      if (hasDedicatedFeed) {
        const tfCandles = LiveMarketFeedManager.getCanonicalCandles(symbol, tf);
        if (tfCandles.length >= 6) {
          return evaluateSeriesStance(tf, tfCandles, 'CANONICAL_FEED', decimals);
        }
      }

      // Derive deterministic multi-horizon series from authoritative primary canonical stream
      let derivedSeries: Candle[] = basePrimary;
      if (tf === '1m') {
        derivedSeries = basePrimary.slice(-Math.min(14, basePrimary.length));
      } else if (tf === '5m') {
        derivedSeries = basePrimary.slice(-Math.min(20, basePrimary.length));
      } else if (tf === '15m') {
        derivedSeries = basePrimary.slice(-Math.min(32, basePrimary.length));
      } else if (tf === '1h') {
        derivedSeries = basePrimary;
      } else if (tf === '4h') {
        const g = Math.max(2, Math.min(4, Math.floor(basePrimary.length / 8)));
        derivedSeries = resampleCandles(basePrimary, g);
      } else if (tf === '1d') {
        const g = Math.max(3, Math.min(6, Math.floor(basePrimary.length / 6)));
        derivedSeries = resampleCandles(basePrimary, g);
      }

      return evaluateSeriesStance(tf, derivedSeries, 'DERIVED_HORIZON', decimals);
    });

    const bullishFrames = perTimeframe.filter((r) => r.bias === 'BULLISH').map((r) => r.timeframe);
    const bearishFrames = perTimeframe.filter((r) => r.bias === 'BEARISH').map((r) => r.timeframe);
    const neutralFrames = perTimeframe.filter((r) => r.bias === 'NEUTRAL').map((r) => r.timeframe);

    const dominantCount = Math.max(bullishFrames.length, bearishFrames.length);
    const agreementRatio = Math.round((dominantCount / ACTIVE_MTF_TIMEFRAMES.length) * 100);

    const h1Reading = perTimeframe.find((r) => r.timeframe === '1h');
    const m1Reading = perTimeframe.find((r) => r.timeframe === '1m');

    // Explicit Gatekeeper Conflict Check: zero opposing timeframes allowed,
    // especially preventing opposing 1h vs 1m alerts across all modules.
    const direct1hVs1mConflict = Boolean(
      h1Reading &&
        m1Reading &&
        ((h1Reading.bias === 'BULLISH' && m1Reading.bias === 'BEARISH') ||
          (h1Reading.bias === 'BEARISH' && m1Reading.bias === 'BULLISH'))
    );
    const opposingFramesExist = bullishFrames.length > 0 && bearishFrames.length > 0;

    let status: UnifiedMtfValidationResult['status'] = 'CONFLICT_HOLD';
    let unifiedDirection: UnifiedMtfValidationResult['unifiedDirection'] = 'HOLD';
    let conflictDetected = true;
    let conflictReason: string | undefined;

    if (direct1hVs1mConflict) {
      conflictReason = `1h (${h1Reading!.bias}) vs 1m (${m1Reading!.bias}) conflict — signal suppressed by Unified MTF Gatekeeper.`;
    } else if (opposingFramesExist) {
      conflictReason = `Opposing multi-timeframe structure (${bullishFrames.join(',')} BULLISH vs ${bearishFrames.join(',')} BEARISH) — entry withheld.`;
    } else if (bullishFrames.length >= minAgreementFrames) {
      status = 'UNIFIED_BUY';
      unifiedDirection = 'BUY';
      conflictDetected = false;
    } else if (bearishFrames.length >= minAgreementFrames) {
      status = 'UNIFIED_SELL';
      unifiedDirection = 'SELL';
      conflictDetected = false;
    } else {
      conflictReason = `Insufficient MTF alignment (${dominantCount}/${ACTIVE_MTF_TIMEFRAMES.length} < ${minAgreementFrames} required frames).`;
    }

    const authoritativeSpot =
      (basePrimary.length > 0 && basePrimary[basePrimary.length - 1]?.close > 0
        ? basePrimary[basePrimary.length - 1].close
        : LiveMarketFeedManager.getCanonicalPrice(symbol)) ||
      BASE_PRICES[symbol] ||
      1.0;

    const ba = LiveMarketFeedManager.getCanonicalBidAsk(symbol);
    const lockedBid = ba.bid > 0 ? ba.bid : authoritativeSpot;
    const lockedAsk = ba.ask > 0 ? ba.ask : authoritativeSpot;
    const lockedEntryPrice =
      unifiedDirection === 'BUY'
        ? lockedAsk
        : unifiedDirection === 'SELL'
        ? lockedBid
        : Number(authoritativeSpot.toFixed(decimals));

    let lockedStopLoss = lockedEntryPrice;
    let lockedTakeProfit = lockedEntryPrice;
    let riskRewardRatio = 0;

    if (unifiedDirection !== 'HOLD') {
      const constrained = liveMarketAnchorConstraintEngine.enforceTightVarianceConstraint({
        symbol,
        direction: unifiedDirection,
        proposedEntry: lockedEntryPrice,
        customSpotPrice: authoritativeSpot,
        customBid: lockedBid,
        customAsk: lockedAsk,
        strictExecutableLock: true,
        minRiskRewardRatio: 3.0,
      });
      const mtfProx = proximityValidationEngine.validateAndClampCredential({
        symbol,
        direction: unifiedDirection,
        proposedEntry: constrained.entryPrice,
        proposedStopLoss: constrained.stopLoss,
        proposedTakeProfit1: constrained.takeProfit1,
        proposedTakeProfit2: constrained.takeProfit2,
        livePrice: authoritativeSpot,
        bid: lockedBid,
        ask: lockedAsk,
        grade: dominantCount >= 5 ? 'A+' : 'A',
        candles: basePrimary,
        ltfCandles: LiveMarketFeedManager.hasCanonicalFeed(symbol, '1m')
          ? LiveMarketFeedManager.getCanonicalCandles(symbol, '1m')
          : basePrimary.slice(-Math.min(14, basePrimary.length)),
        sourceModule: 'UNIFIED_MTF_GATEKEEPER',
        timeframe: primaryTimeframe,
      });
      lockedStopLoss = mtfProx.stopLoss;
      lockedTakeProfit = mtfProx.takeProfit1;
      riskRewardRatio = mtfProx.riskRewardRatio;
    }

    const rationale = !conflictDetected
      ? `UNIFIED MTF CONSENSUS (${unifiedDirection}): ${dominantCount}/${ACTIVE_MTF_TIMEFRAMES.length} timeframes aligned [${
          unifiedDirection === 'BUY' ? bullishFrames.join(', ') : bearishFrames.join(', ')
        }] • Locked Entry @ ${lockedEntryPrice} (0-Drift Execution).`
      : conflictReason || 'Multi-timeframe consensus pending alignment across active periods.';

    const result: UnifiedMtfValidationResult = {
      symbol,
      primaryTimeframe,
      evaluatedAt: Date.now(),
      authorized: !conflictDetected,
      status,
      unifiedDirection,
      agreementRatio,
      alignedCount: dominantCount,
      totalTimeframes: ACTIVE_MTF_TIMEFRAMES.length,
      bullishFrames,
      bearishFrames,
      neutralFrames,
      conflictDetected,
      conflictReason,
      perTimeframe,
      lockedSpotPrice: Number(authoritativeSpot.toFixed(decimals)),
      lockedBid: Number(lockedBid.toFixed(decimals)),
      lockedAsk: Number(lockedAsk.toFixed(decimals)),
      lockedEntryPrice: Number(lockedEntryPrice.toFixed(decimals)),
      lockedStopLoss: Number(lockedStopLoss.toFixed(decimals)),
      lockedTakeProfit: Number(lockedTakeProfit.toFixed(decimals)),
      riskRewardRatio,
      rationale,
    };

    this.cache.set(symbol, result);
    return result;
  }

  public getLatest(symbol: CurrencyPair): UnifiedMtfValidationResult | undefined {
    return this.cache.get(symbol);
  }
}

export const unifiedMtfValidationEngine = UnifiedMtfValidationEngine.getInstance();
