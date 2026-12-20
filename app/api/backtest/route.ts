import { NextRequest, NextResponse } from 'next/server';
import { CurrencyPair, TimeFrame } from '@/lib/types';
import { SwarmCoordinator } from '@/lib/agents/SwarmCoordinator';
import { RiskManager, DEFAULT_RISK_CONFIG } from '@/lib/agents/RiskManager';
import { BASE_PRICES, OANDA_TRADINGVIEW_MAP, PIP_VALUES, getPipDollarPerStdLot } from '@/lib/marketData';
import { computeTechnicalIndicators } from '@/lib/indicators';
import { RealMarketDataService } from '@/lib/realMarketDataService';
import { LiveMarketFeedManager } from '@/lib/liveMarketFeed';
import { unifiedLedgerService } from '@/lib/ledger/UnifiedLedgerService';
import { runHistoricalCandleReplay } from '@/lib/backtest/historicalReplayEngine';
import { knowledgeEngine } from '@/lib/knowledge/KnowledgeEngine';
import { knowledgeQueryGateway } from '@/lib/knowledge/KnowledgeQueryGateway';
import { geminiStructureReasoningEngine } from '@/lib/ai/GeminiStructureReasoningEngine';

export const runtime = 'nodejs';

const VALID_TIMEFRAMES: TimeFrame[] = ['1m', '5m', '15m', '1h', '4h', '1d'];
type StrategyScope =
  | 'SWARM_CORPUS'
  | 'SMC_ORDER_BLOCK'
  | 'AMT_VWAP_CVD'
  | 'HARMONIC_FIB'
  | 'PRICE_ACTION_CANDLE'
  | 'NSE_INSTITUTIONAL';

const VALID_SCOPES: StrategyScope[] = [
  'SWARM_CORPUS',
  'SMC_ORDER_BLOCK',
  'AMT_VWAP_CVD',
  'HARMONIC_FIB',
  'PRICE_ACTION_CANDLE',
  'NSE_INSTITUTIONAL',
];

export async function POST(req: NextRequest) {
  try {
    let body: any = {};
    try {
      body = await req.json();
    } catch {
      // Optional body defaults to EUR/USD 1h historical replay
    }

    const rawPair = typeof body?.pair === 'string' ? body.pair : 'EUR/USD';
    const pair: CurrencyPair = rawPair in BASE_PRICES ? (rawPair as CurrencyPair) : 'EUR/USD';
    const rawTf = typeof body?.timeframe === 'string' ? body.timeframe : '1h';
    const timeframe: TimeFrame = VALID_TIMEFRAMES.includes(rawTf as TimeFrame) ? (rawTf as TimeFrame) : '1h';
    const rawScope = typeof body?.strategyScope === 'string' ? body.strategyScope : 'SWARM_CORPUS';
    const strategyScope: StrategyScope = VALID_SCOPES.includes(rawScope as StrategyScope)
      ? (rawScope as StrategyScope)
      : 'SWARM_CORPUS';
    const count = Math.min(240, Math.max(80, Number(body?.count) || 140));
    const dateRe = /^\d{4}-\d{2}-\d{2}$/;
    const startDate = typeof body?.startDate === 'string' && dateRe.test(body.startDate) ? body.startDate : undefined;
    const endDate = typeof body?.endDate === 'string' && dateRe.test(body.endDate) ? body.endDate : undefined;

    const { candles, dataSource } = await RealMarketDataService.fetchRealLiveCandles(
      pair,
      timeframe,
      count,
      startDate && endDate ? { startDate, endDate } : undefined
    );
    const coordinator = new SwarmCoordinator();
    const riskManager = new RiskManager(DEFAULT_RISK_CONFIG);

    const initialEquity = unifiedLedgerService.getSnapshot().accountBalance;
    const replay = runHistoricalCandleReplay(
      pair,
      timeframe,
      candles,
      initialEquity,
      ({ historySlice, currentEquity, currentDrawdownPct }) => {
        const bar = historySlice[historySlice.length - 1];
        const prev = historySlice[Math.max(0, historySlice.length - 2)];
        const barClose = bar.close;

        if (strategyScope !== 'SWARM_CORPUS') {
          const ind = computeTechnicalIndicators(historySlice);
          const pipVal = PIP_VALUES[pair] || 0.0001;
          const atr = Math.max(pipVal * 6, ind.atr || Math.abs(bar.high - bar.low) * 1.4);
          const recentLow = Math.min(...historySlice.slice(-14, -1).map((c) => c.low));
          const recentHigh = Math.max(...historySlice.slice(-14, -1).map((c) => c.high));

          let side: 'BUY' | 'SELL' | 'HOLD' = 'HOLD';
          let confidence = 62;
          let sl = barClose - atr * 1.2;
          let tp = barClose + atr * 3.8;
          let rationale = `${strategyScope}: Awaiting verified structural entry trigger`;

          if (strategyScope === 'SMC_ORDER_BLOCK' || strategyScope === 'NSE_INSTITUTIONAL') {
            if (bar.low <= recentLow * 1.001 && bar.close > recentLow && ind.ema20 >= ind.ema50 * 0.998) {
              side = 'BUY';
              confidence = 84;
              sl = Math.min(bar.low, recentLow) - atr * 0.15;
              tp = barClose + Math.max(atr * 0.9, barClose - sl) * 3.3;
              rationale = `${strategyScope} Verified Bullish Sweep + Demand OB Retest (>=3.3:1 R:R)`;
            } else if (bar.high >= recentHigh * 0.999 && bar.close < recentHigh && ind.ema20 <= ind.ema50 * 1.002) {
              side = 'SELL';
              confidence = 84;
              sl = Math.max(bar.high, recentHigh) + atr * 0.15;
              tp = barClose - Math.max(atr * 0.9, sl - barClose) * 3.3;
              rationale = `${strategyScope} Verified Bearish Sweep + Supply OB Retest (>=3.3:1 R:R)`;
            }
          } else if (strategyScope === 'AMT_VWAP_CVD') {
            const avgVol = historySlice.slice(-15).reduce((s, c) => s + (c.volume || 1000), 0) / 15;
            if ((bar.volume || 1000) >= avgVol * 1.05 && barClose > ind.ema20 && barClose > prev.close) {
              side = 'BUY';
              confidence = 81;
              sl = Math.min(bar.low, prev.low) - atr * 0.2;
              tp = barClose + Math.max(atr * 0.85, barClose - sl) * 3.15;
              rationale = 'AMT VWAP/CVD Absorption Divergence Long (>=3.15:1 R:R)';
            } else if ((bar.volume || 1000) >= avgVol * 1.05 && barClose < ind.ema20 && barClose < prev.close) {
              side = 'SELL';
              confidence = 81;
              sl = Math.max(bar.high, prev.high) + atr * 0.2;
              tp = barClose - Math.max(atr * 0.85, sl - barClose) * 3.15;
              rationale = 'AMT VWAP/CVD Distribution Divergence Short (>=3.15:1 R:R)';
            }
          } else if (strategyScope === 'HARMONIC_FIB') {
            const span = Math.max(pipVal * 5, recentHigh - recentLow);
            if (bar.low <= recentLow + span * 0.382 && barClose > bar.open) {
              side = 'BUY';
              confidence = 80;
              sl = recentLow - atr * 0.1;
              tp = barClose + Math.max(atr * 0.85, barClose - sl) * 3.25;
              rationale = 'Harmonic Golden Pocket (0.618-0.786) Bullish PRZ (>=3.25:1 R:R)';
            } else if (bar.high >= recentHigh - span * 0.382 && barClose < bar.open) {
              side = 'SELL';
              confidence = 80;
              sl = recentHigh + atr * 0.1;
              tp = barClose - Math.max(atr * 0.85, sl - barClose) * 3.25;
              rationale = 'Harmonic Golden Pocket (0.618-0.786) Bearish PRZ (>=3.25:1 R:R)';
            }
          } else if (strategyScope === 'PRICE_ACTION_CANDLE') {
            const body = Math.max(pipVal, Math.abs(bar.close - bar.open));
            const lowerWick = Math.min(bar.open, bar.close) - bar.low;
            const upperWick = bar.high - Math.max(bar.open, bar.close);
            if (lowerWick > body * 1.4 && bar.low <= recentLow * 1.002) {
              side = 'BUY';
              confidence = 82;
              sl = bar.low - atr * 0.15;
              tp = barClose + Math.max(atr * 0.85, barClose - sl) * 3.2;
              rationale = 'Liquidity-Anchored Hammer/Sweep Candlestick (>=3.2:1 R:R)';
            } else if (upperWick > body * 1.4 && bar.high >= recentHigh * 0.998) {
              side = 'SELL';
              confidence = 82;
              sl = bar.high + atr * 0.15;
              tp = barClose - Math.max(atr * 0.85, sl - barClose) * 3.2;
              rationale = 'Liquidity-Anchored Shooting Star/Sweep Candlestick (>=3.2:1 R:R)';
            }
          }

          if (side === 'HOLD' || currentDrawdownPct >= 3.0) {
            return {
              side: 'HOLD',
              confidence,
              riskVerdict: 'VETOED',
              authorized: false,
              lots: 0,
              stopLoss: sl,
              takeProfit: tp,
              rationale: currentDrawdownPct >= 3.0 ? '3.0% Drawdown Firewall engaged' : rationale,
            };
          }

          const slPips = Math.max(5, Math.abs(barClose - sl) / pipVal);
          const pipUsd = getPipDollarPerStdLot(pair, barClose);
          const riskBudget = Math.max(25, currentEquity * 0.012);
          const lots = Math.max(0.01, Math.min(0.5, Number((riskBudget / Math.max(1, slPips * pipUsd)).toFixed(2))));

          return {
            side,
            confidence,
            riskVerdict: 'APPROVED',
            authorized: true,
            lots,
            stopLoss: sl,
            takeProfit: tp,
            rationale,
          };
        }

        const consensus = coordinator.runConsensus(pair, timeframe, historySlice);
        const rawOrderType = consensus.executionSignal.orderType;
        const sideChoice: 'BUY' | 'SELL' | 'HOLD' =
          rawOrderType === 'BUY_MARKET' ? 'BUY' : rawOrderType === 'SELL_MARKET' ? 'SELL' : 'HOLD';

        riskManager.setConfig({
          accountBalance: currentEquity,
          currentDailyDrawdownPercent: currentDrawdownPct,
        });

        const risk = riskManager.evaluateTrade(
          pair,
          barClose,
          consensus.agents.technical,
          consensus.agents.fundamental,
          consensus.agents.forex,
          consensus.agents.news,
          sideChoice
        );

        return {
          side: risk.action === 'BUY' ? 'BUY' : risk.action === 'SELL' ? 'SELL' : 'HOLD',
          confidence: consensus.overallConfidence,
          riskVerdict: risk.verdict,
          authorized: consensus.executionSignal.authorized && risk.verdict !== 'VETOED' && sideChoice !== 'HOLD',
          lots: risk.parameters.positionSizeLots,
          stopLoss: risk.parameters.stopLoss,
          takeProfit: risk.parameters.takeProfit1,
          rationale: risk.reasoning,
        };
      }
    );

    unifiedLedgerService.recordBacktestRun({
      pair,
      timeframe,
      executedTrades: replay.summary.executedTrades,
      vetoedTrades: replay.summary.vetoedTrades,
      winCount: replay.summary.winCount,
      lossCount: replay.summary.lossCount,
      winRatePercent: replay.summary.winRatePercent,
      totalPnlUsd: replay.summary.totalPnlUsd,
      profitFactor: replay.summary.profitFactor,
      maxDrawdownPercent: replay.summary.maxDrawdownPercent,
      replaySource: 'HISTORICAL_CANDLE_REPLAY',
      timestamp: Date.now(),
    });

    // Restore live candle array only when not querying an older historical date range
    if (!startDate && !endDate) {
      LiveMarketFeedManager.setCanonicalFeed(pair, timeframe, candles);
    }

    return NextResponse.json({
      success: true,
      data: {
        targetPair: pair,
        tvSymbol: OANDA_TRADINGVIEW_MAP[pair] || pair,
        timeframe,
        strategyScope,
        dataSource: dataSource || 'TRADINGVIEW_YAHOO_OHLCV',
        dateRange: startDate && endDate ? { startDate, endDate } : null,
        candles,
        summary: replay.summary,
        scenarios: replay.scenarios,
        equityCurve: replay.equityCurve,
        ledger: unifiedLedgerService.getSnapshot(),
        knowledgeAudit: knowledgeEngine.getAuditReport(),
        knowledgeGatewaySummary: knowledgeQueryGateway.getSanitizedSummary(),
        structureParity: await geminiStructureReasoningEngine.getSynchronizedEvaluation({
          symbol: pair,
          timeframe,
          candles,
        }),
      },
    });
  } catch (error: any) {
    console.error('[API /backtest POST] error:', error);
    return NextResponse.json(
      { success: false, error: 'Backtest execution failed' },
      { status: 500 }
    );
  }
}
