import { PIP_VALUES, computeInstrumentPnlUsd, computeInstrumentMarginUsd } from '../marketData';
import type { CurrencyPair, Position, TradeHistoryItem } from '../types';
import type { PortfolioState } from '../store';

export interface RiskEnforcementEvent {
  positionId: string;
  symbol: CurrencyPair;
  side: 'BUY' | 'SELL';
  lots: number;
  entryPrice: number;
  exitPrice: number;
  stopLoss: number;
  takeProfit: number;
  reason: 'STOP_LOSS_HIT' | 'TAKE_PROFIT_HIT' | 'MAX_DRAWDOWN_FLATTEN' | 'MAX_PER_TRADE_RISK_FLATTEN';
  realizedPnlUsd: number;
  timestamp: number;
}

export interface UnifiedBacktestRecord {
  pair: CurrencyPair;
  timeframe: string;
  executedTrades: number;
  vetoedTrades: number;
  winCount: number;
  lossCount: number;
  winRatePercent: number;
  totalPnlUsd: number;
  profitFactor: number;
  maxDrawdownPercent: number;
  replaySource: 'HISTORICAL_CANDLE_REPLAY';
  timestamp: number;
}

export interface UnifiedLedgerState {
  accountBalance: number;
  equity: number;
  dailyStartingBalance: number;
  marginUsed: number;
  freeMargin: number;
  realizedPnlUsd: number;
  unrealizedPnlUsd: number;
  currentDrawdownPercent: number;
  maxAllowedDrawdownPercent: number;
  zuluGuardHardStopPct: number;
  circuitBreakerTripped: boolean;
  closedTrades: TradeHistoryItem[];
  lastBacktestRun: UnifiedBacktestRecord | null;
  enforcementEvents: RiskEnforcementEvent[];
  lastUpdated: number;
}

/**
 * Single Unified Financial & Risk Ledger linking Terminal Portfolio, Journal Storage,
 * Real Historical Candle Backtester, Quantitative Audit, and Server-Side Risk Enforcement.
 */
export class UnifiedLedgerService {
  private static instance: UnifiedLedgerService;
  public static readonly DEFAULT_MAX_DAILY_DRAWDOWN_PERCENT = 3.0;
  public static readonly MAX_PER_TRADE_RISK_PERCENT = 1.5;

  private state: UnifiedLedgerState = {
    accountBalance: 0,
    equity: 0,
    dailyStartingBalance: 0,
    marginUsed: 0,
    freeMargin: 0,
    realizedPnlUsd: 0,
    unrealizedPnlUsd: 0,
    currentDrawdownPercent: 0,
    maxAllowedDrawdownPercent: UnifiedLedgerService.DEFAULT_MAX_DAILY_DRAWDOWN_PERCENT,
    zuluGuardHardStopPct: 6.0,
    circuitBreakerTripped: false,
    closedTrades: [],
    lastBacktestRun: null,
    enforcementEvents: [],
    lastUpdated: Date.now(),
  };

  public resetLedger(): UnifiedLedgerState {
    this.state = {
      accountBalance: 0,
      equity: 0,
      dailyStartingBalance: 0,
      marginUsed: 0,
      freeMargin: 0,
      realizedPnlUsd: 0,
      unrealizedPnlUsd: 0,
      currentDrawdownPercent: 0,
      maxAllowedDrawdownPercent: UnifiedLedgerService.DEFAULT_MAX_DAILY_DRAWDOWN_PERCENT,
      zuluGuardHardStopPct: 6.0,
      circuitBreakerTripped: false,
      closedTrades: [],
      lastBacktestRun: null,
      enforcementEvents: [],
      lastUpdated: Date.now(),
    };
    return this.getSnapshot();
  }

  private constructor() {}

  public static getInstance(): UnifiedLedgerService {
    if (!UnifiedLedgerService.instance) {
      UnifiedLedgerService.instance = new UnifiedLedgerService();
    }
    return UnifiedLedgerService.instance;
  }

  public setZuluGuardHardStop(hardStopPct: number): void {
    const normalized = Number(Math.max(1.0, Math.min(20.0, hardStopPct)).toFixed(2));
    this.state.zuluGuardHardStopPct = normalized;
    this.state.lastUpdated = Date.now();
  }

  public computePositionPnlUsd(symbol: CurrencyPair, side: 'BUY' | 'SELL', lots: number, entryPrice: number, exitOrCurrentPrice: number): number {
    return computeInstrumentPnlUsd(symbol, side, lots, entryPrice, exitOrCurrentPrice);
  }

  public syncPortfolioState(
    portfolio: PortfolioState,
    maxAllowedDrawdownPercent = UnifiedLedgerService.DEFAULT_MAX_DAILY_DRAWDOWN_PERCENT
  ): void {
    const unrealized = (portfolio.positions || []).reduce((sum, p) => sum + (p.pnl || 0), 0);
    const realized = (portfolio.tradeHistory || []).reduce((sum, t) => sum + (t.pnl || 0), 0);
    const equity = Number((portfolio.balance + unrealized).toFixed(2));
    const startBal = portfolio.dailyStartingBalance || portfolio.balance || 25000;
    const ddPct = Number(Math.max(0, ((startBal - equity) / Math.max(1, startBal)) * 100).toFixed(2));
    const marginUsed = Number((portfolio.marginUsed || 0).toFixed(2));

    this.state = {
      ...this.state,
      accountBalance: Number(portfolio.balance.toFixed(2)),
      equity,
      dailyStartingBalance: startBal,
      marginUsed,
      freeMargin: Number(Math.max(0, equity - marginUsed).toFixed(2)),
      realizedPnlUsd: Number(realized.toFixed(2)),
      unrealizedPnlUsd: Number(unrealized.toFixed(2)),
      currentDrawdownPercent: ddPct,
      maxAllowedDrawdownPercent,
      circuitBreakerTripped: ddPct >= maxAllowedDrawdownPercent,
      closedTrades: portfolio.tradeHistory || this.state.closedTrades,
      lastUpdated: Date.now(),
    };
  }

  public recordBacktestRun(record: UnifiedBacktestRecord): void {
    this.state.lastBacktestRun = record;
    this.state.lastUpdated = Date.now();
  }

  /**
   * Authoritative Risk Enforcement Check:
   * Immediately closes any live position breaching Stop Loss, Take Profit, or
   * Account Max Daily Drawdown across ALL execution modes.
   */
  public evaluateAndEnforcePositions(params: {
    positions: Position[];
    balance: number;
    dailyStartingBalance: number;
    maxDailyDrawdownPercent?: number;
    maxPerTradeRiskPercent?: number;
    resolvePrice: (symbol: CurrencyPair) => number;
  }): {
    remainingPositions: Position[];
    closedEvents: RiskEnforcementEvent[];
    updatedBalance: number;
    updatedEquity: number;
    updatedMarginUsed: number;
    updatedFreeMargin: number;
    drawdownPercent: number;
    drawdownBreached: boolean;
  } {
    const {
      positions,
      balance,
      dailyStartingBalance,
      maxDailyDrawdownPercent = UnifiedLedgerService.DEFAULT_MAX_DAILY_DRAWDOWN_PERCENT,
      maxPerTradeRiskPercent = UnifiedLedgerService.MAX_PER_TRADE_RISK_PERCENT,
      resolvePrice,
    } = params;
    const closedEvents: RiskEnforcementEvent[] = [];
    const surviving: Position[] = [];
    let runningBalance = balance;
    const startBal = dailyStartingBalance || balance || 25000;
    const maxSingleTradeLossUsd = Number(((startBal * maxPerTradeRiskPercent) / 100).toFixed(2));

    for (const pos of positions) {
      const livePx = resolvePrice(pos.symbol) || pos.currentPrice;
      const slHit =
        pos.stopLoss > 0 &&
        ((pos.type === 'BUY' && livePx <= pos.stopLoss) ||
          (pos.type === 'SELL' && livePx >= pos.stopLoss));
      const tpHit =
        pos.takeProfit > 0 &&
        ((pos.type === 'BUY' && livePx >= pos.takeProfit) ||
          (pos.type === 'SELL' && livePx <= pos.takeProfit));

      const mtmPnl = this.computePositionPnlUsd(pos.symbol, pos.type, pos.lots, pos.entryPrice, livePx);
      const perTradeRiskBreached = mtmPnl <= -maxSingleTradeLossUsd && maxSingleTradeLossUsd > 0;

      if (slHit || tpHit || perTradeRiskBreached) {
        const execExit = slHit ? pos.stopLoss : tpHit ? pos.takeProfit : livePx;
        const realized = this.computePositionPnlUsd(pos.symbol, pos.type, pos.lots, pos.entryPrice, execExit);
        runningBalance = Number((runningBalance + realized).toFixed(2));
        const ev: RiskEnforcementEvent = {
          positionId: pos.id,
          symbol: pos.symbol,
          side: pos.type,
          lots: pos.lots,
          entryPrice: pos.entryPrice,
          exitPrice: execExit,
          stopLoss: pos.stopLoss,
          takeProfit: pos.takeProfit,
          reason: (realized >= 0
            ? (tpHit ? 'TAKE_PROFIT_HIT' : 'TAKE_PROFIT_HIT')
            : slHit
            ? 'STOP_LOSS_HIT'
            : 'MAX_PER_TRADE_RISK_FLATTEN') as RiskEnforcementEvent['reason'],
          realizedPnlUsd: realized,
          timestamp: Date.now(),
        };
        closedEvents.push(ev);
        this.state.enforcementEvents = [ev, ...this.state.enforcementEvents].slice(0, 50);
      } else {
        const deployedMargin = Math.max(10, computeInstrumentMarginUsd(pos.symbol, pos.lots, pos.entryPrice, 30));
        surviving.push({
          ...pos,
          currentPrice: livePx,
          pnl: mtmPnl,
          pnlPercent: Number(((mtmPnl / deployedMargin) * 100).toFixed(2)),
        });
      }
    }

    const survivingOpenPnl = surviving.reduce((sum, p) => sum + p.pnl, 0);
    let updatedEquity = Number((runningBalance + survivingOpenPnl).toFixed(2));
    const drawdownPercent = Number(Math.max(0, ((startBal - updatedEquity) / Math.max(1, startBal)) * 100).toFixed(2));
    const drawdownBreached = drawdownPercent >= maxDailyDrawdownPercent;

    let remainingPositions = surviving;
    if (drawdownBreached && surviving.length > 0) {
      for (const pos of surviving) {
        const livePx = resolvePrice(pos.symbol) || pos.currentPrice;
        const realized = this.computePositionPnlUsd(pos.symbol, pos.type, pos.lots, pos.entryPrice, livePx);
        runningBalance = Number((runningBalance + realized).toFixed(2));
        const ev: RiskEnforcementEvent = {
          positionId: pos.id,
          symbol: pos.symbol,
          side: pos.type,
          lots: pos.lots,
          entryPrice: pos.entryPrice,
          exitPrice: livePx,
          stopLoss: pos.stopLoss,
          takeProfit: pos.takeProfit,
          reason: 'MAX_DRAWDOWN_FLATTEN',
          realizedPnlUsd: realized,
          timestamp: Date.now(),
        };
        closedEvents.push(ev);
        this.state.enforcementEvents = [ev, ...this.state.enforcementEvents].slice(0, 50);
      }
      remainingPositions = [];
      updatedEquity = runningBalance;
    }

    const updatedMarginUsed = Number(
      remainingPositions.reduce((sum, pos) => sum + computeInstrumentMarginUsd(pos.symbol, pos.lots, pos.entryPrice, 30), 0).toFixed(2)
    );
    const updatedFreeMargin = Number(Math.max(0, updatedEquity - updatedMarginUsed).toFixed(2));

    this.state.accountBalance = runningBalance;
    this.state.equity = updatedEquity;
    this.state.marginUsed = updatedMarginUsed;
    this.state.freeMargin = updatedFreeMargin;
    this.state.currentDrawdownPercent = drawdownPercent;
    this.state.maxAllowedDrawdownPercent = maxDailyDrawdownPercent;
    this.state.circuitBreakerTripped = drawdownBreached;
    this.state.lastUpdated = Date.now();

    import('../firebaseStore')
      .then(({ writeFirestoreDoc }) => {
        void writeFirestoreDoc('unified_ledger', 'default', this.getSnapshot());
      })
      .catch(() => {});

    return {
      remainingPositions,
      closedEvents,
      updatedBalance: runningBalance,
      updatedEquity,
      updatedMarginUsed,
      updatedFreeMargin,
      drawdownPercent,
      drawdownBreached,
    };
  }

  public getSnapshot(): UnifiedLedgerState {
    return {
      ...this.state,
      closedTrades: [...this.state.closedTrades],
      enforcementEvents: [...this.state.enforcementEvents],
    };
  }
}

export const unifiedLedgerService = UnifiedLedgerService.getInstance();
