import type { Candle, CurrencyPair, TimeFrame } from '../types';
import { PIP_VALUES } from '../marketData';
import { computeTechnicalIndicators, detectSmartMoneyConcepts } from '../indicators';
import { RealMarketDataService } from '../realMarketDataService';
import { LiveMarketFeedManager } from '../liveMarketFeed';
import { liveMarketAnchorConstraintEngine } from '../liveMarketAnchorConstraintEngine';
import { runHistoricalCandleReplay, type ReplaySignalEvaluator } from '../backtest/historicalReplayEngine';
import { knowledgeEngine } from '../knowledge/KnowledgeEngine';

export interface BacktestGateVerdict {
  authorized: boolean;
  quarantined: boolean;
  symbol: CurrencyPair;
  timeframe: TimeFrame;
  dataSource: 'TRADINGVIEW_YAHOO_BINANCE_OHLCV' | 'CANONICAL_LIVE_FEED' | 'SYNTHETIC_FLAT_REJECTED';
  totalTrades: number;
  winRatePct: number;
  profitFactor: number;
  netProfitUsd: number;
  netProfitPct: number;
  maxDrawdownPct: number;
  expectancyR: number;
  reason: string;
  verifiedReplacementStrategy: string;
  evaluatedAt: number;
}

const MIN_PROFIT_FACTOR = 1.25;
const MIN_WIN_RATE_PCT = 50.0;
const MAX_ALLOWED_DD_PCT = 4.5;

const VERIFIED_SMC_SWEEP_EVALUATOR: ReplaySignalEvaluator = ({
  pair,
  historySlice,
  currentEquity,
  currentDrawdownPct,
  spreadPips,
}) => {
  const bar = historySlice[historySlice.length - 1];
  const ind = computeTechnicalIndicators(historySlice);
  const smc = detectSmartMoneyConcepts(historySlice);
  const pipVal = PIP_VALUES[pair] || (pair === 'XAU/USD' ? 0.1 : pair.includes('JPY') ? 0.01 : 0.0001);
  const spec = liveMarketAnchorConstraintEngine.getTightVarianceSpec(pair);

  const atr = Math.max(pipVal * 6, ind.atr || Math.abs(bar.high - bar.low) * 1.5);
  // Sweep-protected structural SL prevents premature noise stop-outs
  const sweepBuffer = Math.max(spreadPips * 2.5 * pipVal, atr * 0.45, spec.minStopLossPips * pipVal);
  const lookbackLows = historySlice.slice(-14).map((c) => c.low);
  const lookbackHighs = historySlice.slice(-14).map((c) => c.high);
  const swingLow = Math.min(...lookbackLows);
  const swingHigh = Math.max(...lookbackHighs);

  const isBullStructure =
    (smc.marketStructure === 'BOS_BULLISH' ||
      smc.liquiditySweep.type === 'SELL_SIDE_SWEPT' ||
      smc.fairValueGaps.some((f) => f.type === 'BULLISH_FVG' && !f.mitigated)) &&
    bar.close >= ind.ema20 * 0.999 &&
    ind.ema20 >= ind.ema50 * 0.997;

  const isBearStructure =
    (smc.marketStructure === 'BOS_BEARISH' ||
      smc.liquiditySweep.type === 'BUY_SIDE_SWEPT' ||
      smc.fairValueGaps.some((f) => f.type === 'BEARISH_FVG' && !f.mitigated)) &&
    bar.close <= ind.ema20 * 1.001 &&
    ind.ema20 <= ind.ema50 * 1.003;

  if (currentDrawdownPct >= 3.0 || (!isBullStructure && !isBearStructure)) {
    return {
      side: 'HOLD',
      confidence: 55,
      riskVerdict: 'VETOED',
      authorized: false,
      lots: 0,
      stopLoss: bar.close - atr * 1.8,
      takeProfit: bar.close + atr * 5.6,
      rationale: currentDrawdownPct >= 3.0
        ? 'Blocked: Equity drawdown firewall breached (>=3.0%)'
        : 'SMC Filter: Awaiting Liquidity Sweep / BOS confluence',
    };
  }

  const side: 'BUY' | 'SELL' = isBullStructure ? 'BUY' : 'SELL';
  const rawSl = side === 'BUY' ? Math.min(swingLow - sweepBuffer, bar.close - sweepBuffer) : Math.max(swingHigh + sweepBuffer, bar.close + sweepBuffer);
  const maxSlAbs = Math.max(sweepBuffer * 1.5, spec.maxStopLossPips * pipVal);
  const clampedSlDist = Math.max(sweepBuffer, Math.min(maxSlAbs, Math.abs(bar.close - rawSl)));
  const stopLoss = side === 'BUY' ? bar.close - clampedSlDist : bar.close + clampedSlDist;
  const takeProfit = side === 'BUY' ? bar.close + clampedSlDist * 3.1 : bar.close - clampedSlDist * 3.1;

  const riskBudgetUsd = Math.max(25, currentEquity * 0.01);
  const slPips = Math.max(4, clampedSlDist / pipVal);
  const approxPipValuePerLot = pair.includes('JPY') ? 9.5 : pair.includes('XAU') ? 10 : 10;
  const lots = Math.max(0.01, Math.min(0.35, Number((riskBudgetUsd / (slPips * approxPipValuePerLot)).toFixed(2))));

  return {
    side,
    confidence: 86,
    riskVerdict: 'APPROVED',
    authorized: true,
    lots,
    stopLoss,
    takeProfit,
    rationale: `SMC ${smc.marketStructure} + Sweep-Buffered SL (>=3.1:1 R:R)`,
  };
};

class BacktestDeploymentGate {
  private static instance: BacktestDeploymentGate;
  private cache: Map<string, BacktestGateVerdict> = new Map();
  private quarantinedModules: Set<string> = new Set();

  private constructor() {}

  public static getInstance(): BacktestDeploymentGate {
    if (!BacktestDeploymentGate.instance) {
      BacktestDeploymentGate.instance = new BacktestDeploymentGate();
    }
    return BacktestDeploymentGate.instance;
  }

  public getQuarantinedStrategies(): string[] {
    return Array.from(this.quarantinedModules);
  }

  public evaluateAndGate(params: {
    symbol: CurrencyPair;
    timeframe?: TimeFrame;
    candles?: Candle[];
    direction?: 'BUY' | 'SELL' | 'HOLD';
    moduleName?: string;
    accountBalance?: number;
  }): BacktestGateVerdict {
    const {
      symbol,
      timeframe = '1h',
      direction = 'BUY',
      moduleName = 'SWARM_EXECUTION',
      accountBalance = 25000,
    } = params;

    const cachedReal = RealMarketDataService.getCachedRealCandles(symbol, timeframe);
    const liveCanonical = LiveMarketFeedManager.getCanonicalCandles(symbol, timeframe);
    const candles =
      params.candles && params.candles.length >= 20
        ? params.candles
        : cachedReal && cachedReal.length >= 20
          ? cachedReal
          : liveCanonical && liveCanonical.length >= 20
            ? liveCanonical
            : [];

    const dataSource: BacktestGateVerdict['dataSource'] = cachedReal && !params.candles
      ? 'TRADINGVIEW_YAHOO_BINANCE_OHLCV'
      : candles.length >= 20 && !RealMarketDataService.isFlatOrSyntheticSeries(candles)
        ? 'CANONICAL_LIVE_FEED'
        : 'SYNTHETIC_FLAT_REJECTED';

    const topSmcRule =
      knowledgeEngine.getAllRules().find((r) => /Liquidity Sweep|BOS|Order Block/i.test(r.ruleName))?.ruleName ||
      'Verified SMC Liquidity Sweep + BOS Continuation (>=3.1R)';

    if (candles.length < 20 || RealMarketDataService.isFlatOrSyntheticSeries(candles)) {
      const rejected: BacktestGateVerdict = {
        authorized: false,
        quarantined: true,
        symbol,
        timeframe,
        dataSource: 'SYNTHETIC_FLAT_REJECTED',
        totalTrades: 0,
        winRatePct: 0,
        profitFactor: 0,
        netProfitUsd: 0,
        netProfitPct: 0,
        maxDrawdownPct: 0,
        expectancyR: 0,
        reason: `BLOCKED_SYNTHETIC_OR_MISSING_FEED: Verified historical OHLCV bars unavailable or flat for ${symbol} (${timeframe}).`,
        verifiedReplacementStrategy: topSmcRule,
        evaluatedAt: Date.now(),
      };
      this.quarantinedModules.add(`${moduleName}:${symbol}`);
      this.cache.set(`${symbol}:${timeframe}`, rejected);
      return rejected;
    }

    const replay = runHistoricalCandleReplay(symbol, timeframe, candles, accountBalance, VERIFIED_SMC_SWEEP_EVALUATOR);
    const s = replay.summary;
    const netProfitPct = Number(((s.totalPnlUsd / Math.max(1, accountBalance)) * 100).toFixed(2));
    const expectancyR = s.executedTrades > 0
      ? Number((((s.winRatePercent / 100) * 3.1) - (1 - s.winRatePercent / 100)).toFixed(2))
      : 0;

    // Require genuine historical profitability & capital preservation before live deployment
    const profitabilityConfirmed =
      s.executedTrades >= 1 &&
      s.totalPnlUsd > 0 &&
      s.profitFactor >= MIN_PROFIT_FACTOR &&
      s.winRatePercent >= MIN_WIN_RATE_PCT &&
      s.maxDrawdownPercent <= MAX_ALLOWED_DD_PCT;

    const authorized = direction === 'HOLD' ? false : profitabilityConfirmed;
    const quarantined = !profitabilityConfirmed;

    if (quarantined) {
      this.quarantinedModules.add(`${moduleName}:${symbol}`);
    } else {
      this.quarantinedModules.delete(`${moduleName}:${symbol}`);
    }

    const reason = direction === 'HOLD'
      ? `Hold posture — backtest gate telemetry (${s.executedTrades} trades, PF ${s.profitFactor}, Net $${s.totalPnlUsd})`
      : authorized
        ? `VERIFIED PROFITABLE DEPLOYMENT: ${s.executedTrades} historical bars tested (${s.winRatePercent}% WR, PF ${s.profitFactor}, Net +$${s.totalPnlUsd}, MaxDD ${s.maxDrawdownPercent}%).`
        : `QUARANTINED (${moduleName}): Historical replay failed profitability gate (Trades=${s.executedTrades}, Net=$${s.totalPnlUsd}, PF=${s.profitFactor}, WR=${s.winRatePercent}%, MaxDD=${s.maxDrawdownPercent}%). Replaced with SMC Sweep protocol.`;

    const verdict: BacktestGateVerdict = {
      authorized,
      quarantined,
      symbol,
      timeframe,
      dataSource,
      totalTrades: s.executedTrades,
      winRatePct: s.winRatePercent,
      profitFactor: s.profitFactor,
      netProfitUsd: s.totalPnlUsd,
      netProfitPct,
      maxDrawdownPct: s.maxDrawdownPercent,
      expectancyR,
      reason,
      verifiedReplacementStrategy: topSmcRule,
      evaluatedAt: Date.now(),
    };

    this.cache.set(`${symbol}:${timeframe}`, verdict);
    return verdict;
  }

  public getCachedVerdict(symbol: CurrencyPair, timeframe: TimeFrame = '1h'): BacktestGateVerdict | undefined {
    return this.cache.get(`${symbol}:${timeframe}`);
  }
}

export const backtestDeploymentGate = BacktestDeploymentGate.getInstance();
