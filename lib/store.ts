import { CurrencyPair, Position, RiskVerdict, SwarmConsensusResult, TimeFrame, TradeHistoryItem } from './types';
import { DEFAULT_RISK_CONFIG, RiskManagerConfig } from './agents/RiskManager';

export interface PortfolioState {
  balance: number;
  equity: number;
  freeMargin: number;
  marginUsed: number;
  dailyStartingBalance: number;
  positions: Position[];
  tradeHistory: TradeHistoryItem[];
}

// Reconciled mathematically: Starting Equity $25,000 + Closed P&L (+215.00 - 180.00 + 1041.00 - 172.08 = +903.92) = Balance $25,903.92
export const INITIAL_PORTFOLIO: PortfolioState = {
  balance: 25903.92,
  equity: 25943.92,
  freeMargin: 24277.25,
  marginUsed: 1666.67,
  dailyStartingBalance: 25000,
  positions: [
    {
      id: 'pos-1',
      symbol: 'EUR/USD',
      type: 'BUY',
      lots: 0.5,
      entryPrice: 1.08120,
      currentPrice: 1.08200,
      stopLoss: 1.07850,
      takeProfit: 1.08950,
      initialStopLoss: 1.07850,
      initialTakeProfit: 1.08950,
      openTime: '10:00',
      pnl: 40.00,
      pnlPercent: 0.72,
      riskReward: 3.07,
    }
  ],
  tradeHistory: [
    {
      id: 'jrn-103',
      symbol: 'XAU/USD',
      type: 'BUY',
      lots: 0.3,
      entryPrice: 3504.20,
      exitPrice: 3538.90,
      stopLoss: 3488.70,
      takeProfit: 3543.70,
      openTime: 'Yesterday 10:10',
      closeTime: 'Yesterday 18:10',
      pnl: 1041.00,
      outcome: 'WIN',
      riskManagerVerdict: 'APPROVED',
      strategyNotes: 'Central bank sovereign bullion accumulation & falling real 10Y yields.',
    },
    {
      id: 'jrn-102',
      symbol: 'EUR/USD',
      type: 'BUY',
      lots: 0.4,
      entryPrice: 1.08500,
      exitPrice: 1.08050,
      stopLoss: 1.08050,
      takeProfit: 1.09850,
      openTime: '2 days ago 13:28',
      closeTime: '2 days ago 15:30',
      pnl: -180.00,
      outcome: 'LOSS',
      riskManagerVerdict: 'MODIFIED',
      strategyNotes: 'US Core CPI surprise triggered aggressive USD spike into hard stop loss.',
    },
    {
      id: 'jrn-101',
      symbol: 'EUR/USD',
      type: 'BUY',
      lots: 0.5,
      entryPrice: 1.08100,
      exitPrice: 1.08530,
      stopLoss: 1.07800,
      takeProfit: 1.09000,
      openTime: '3 days ago 14:15',
      closeTime: '3 days ago 19:15',
      pnl: 215.00,
      outcome: 'WIN',
      riskManagerVerdict: 'APPROVED',
      strategyNotes: 'ECB divergence + H1 Bullish Order Block retest with confirmed liquidity sweep.',
    },
    {
      id: 'jrn-104',
      symbol: 'USD/JPY',
      type: 'BUY',
      lots: 0.3,
      entryPrice: 157.80,
      exitPrice: 156.90,
      stopLoss: 156.90,
      takeProfit: 160.50,
      openTime: '4 days ago 16:30',
      closeTime: '4 days ago 19:30',
      pnl: -172.08,
      outcome: 'LOSS',
      riskManagerVerdict: 'MODIFIED',
      strategyNotes: 'BOJ surprise hawkish commentary triggered Yen appreciation into hard stop loss.',
    }
  ],
};
