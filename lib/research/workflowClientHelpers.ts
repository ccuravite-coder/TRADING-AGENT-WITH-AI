import type { DefinitiveGrade, DefinitiveSignal, SlashCommandPayload } from './types';

export interface SectorRotationItem {
  sector: string;
  oneMonthPerformance: number;
  threeMonthPerformance: number;
  momentumRank: number;
  leadingAsset: string;
  flowStatus: 'ACCUMULATING' | 'ROTATING_IN' | 'OVERBOUGHT' | 'DISTRIBUTING';
}

export interface OptionsStrategySetup {
  strategyName: string;
  type: 'BULLISH' | 'BEARISH' | 'NEUTRAL_VOLATILITY' | 'INCOME';
  description: string;
  strikeSetup: string;
  maxProfit: string;
  maxRisk: string;
  breakeven: string;
  recommendedExpiry: string;
}

export interface PreEarningsAnalysis {
  symbol: string;
  expectedDate: string;
  impliedMovePercent: number;
  historicalAvgMovePercent: number;
  epsEstimate: number;
  revenueEstimate: string;
  guidanceRisk: 'HIGH' | 'MODERATE' | 'LOW';
  recommendedStraddleOrSpread: string;
}

export interface StockScreenerResultItem {
  symbol: string;
  name: string;
  assetClass: string;
  price: number;
  changePercent: number;
  compositeScore: number;
  grade: DefinitiveGrade;
  signal: DefinitiveSignal;
  rsi: number;
  peRatio: number;
}

export function parseResearchSlashCommand(input: string): SlashCommandPayload {
  const trimmed = input.trim();
  const parts = trimmed.split(/\s+/).filter(Boolean);

  if (!trimmed.startsWith('/')) {
    const cleanSym = trimmed.toUpperCase().replace('$', '');
    return {
      command: `/trade analyze ${cleanSym}`,
      parsedWorkflow: 'ANALYZE_FULL',
      primarySymbol: cleanSym || 'NVDA',
    };
  }

  const first = parts[0]?.toLowerCase() || '';
  const second = parts[1]?.toLowerCase() || '';

  let verb = '';
  let symbolA = 'NVDA';
  let symbolB = 'AMD';

  if (first === '/trade') {
    verb = second;
    symbolA = (parts[2] || 'NVDA').toUpperCase().replace('$', '');
    symbolB = (parts[3] || 'AMD').toUpperCase().replace('$', '');
  } else {
    verb = first.replace('/', '');
    symbolA = (parts[1] || 'NVDA').toUpperCase().replace('$', '');
    symbolB = (parts[2] || 'AMD').toUpperCase().replace('$', '');
  }

  switch (verb) {
    case 'quick':
    case 'snapshot':
      return { command: input, parsedWorkflow: 'QUICK_SNAPSHOT', primarySymbol: symbolA };

    case 'tech':
    case 'technical':
      return { command: input, parsedWorkflow: 'STANDALONE_TECH', primarySymbol: symbolA };

    case 'fund':
    case 'fundamental':
      return { command: input, parsedWorkflow: 'STANDALONE_FUND', primarySymbol: symbolA };

    case 'sent':
    case 'sentiment':
      return { command: input, parsedWorkflow: 'STANDALONE_SENT', primarySymbol: symbolA };

    case 'risk':
      return { command: input, parsedWorkflow: 'STANDALONE_RISK', primarySymbol: symbolA };

    case 'thesis':
      return { command: input, parsedWorkflow: 'STANDALONE_THESIS', primarySymbol: symbolA };

    case 'sector':
    case 'sectors':
      return { command: input, parsedWorkflow: 'SECTOR_ROTATION', primarySymbol: symbolA };

    case 'compare':
      return { command: input, parsedWorkflow: 'COMPARE_ASSETS', primarySymbol: symbolA, secondarySymbol: symbolB };

    case 'options':
    case 'option':
      return { command: input, parsedWorkflow: 'OPTIONS_STRATEGIES', primarySymbol: symbolA };

    case 'earnings':
    case 'earning':
      return { command: input, parsedWorkflow: 'PRE_EARNINGS', primarySymbol: symbolA };

    case 'portfolio':
    case 'rebalance':
      return { command: input, parsedWorkflow: 'PORTFOLIO_REBALANCE', primarySymbol: symbolA };

    case 'screen':
    case 'screener':
      return { command: input, parsedWorkflow: 'STOCK_SCREENER', primarySymbol: symbolA };

    case 'watchlist':
    case 'watch':
      return { command: input, parsedWorkflow: 'SCORED_WATCHLIST', primarySymbol: symbolA };

    case 'report-pdf':
    case 'pdf':
    case 'report':
      return { command: input, parsedWorkflow: 'REPORT_PDF', primarySymbol: symbolA };

    case 'analyze':
    default:
      return { command: input, parsedWorkflow: 'ANALYZE_FULL', primarySymbol: symbolA };
  }
}
