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

// True Zero-Data Initial Portfolio State (Zero preloaded positions or historical trades)
export const INITIAL_PORTFOLIO: PortfolioState = {
  balance: 0,
  equity: 0,
  freeMargin: 0,
  marginUsed: 0,
  dailyStartingBalance: 0,
  positions: [],
  tradeHistory: [],
};
