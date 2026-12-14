/**
 * lib/chartjs/types.ts
 * Decoupled Chart Overlay & Plugin State Interfaces (TradingView Lightweight Charts v4.2+ Substrate).
 */

import { Candle } from '../types';
import type {
  EntryZoneSetup,
  LiveScenarioProjection,
  SetupQualityFilter,
  VisionStrategyId,
  VisionStrategySetup,
} from '../research/VisionStrategiesEngine';

export type ChartDrawingType = 'crosshair' | 'trendline' | 'horizontal' | 'rectangle';

export interface ChartUserDrawing {
  id: string;
  type: ChartDrawingType;
  startIndex: number;
  startPrice: number;
  startTimeSec?: number;
  endIndex?: number;
  endPrice?: number;
  endTimeSec?: number;
  color?: string;
}

export interface VisionAtlasOverlayState {
  enabled: boolean;
  showLabZones?: boolean;
  showOrderBlocks?: boolean;
  showMarketStructure?: boolean;
  showInternalStructure?: boolean;
  showBos?: boolean;
  showChoch?: boolean;
  showQuantumFan?: boolean;
  showMarketDna?: boolean;
  showLiquidityHeatmap?: boolean;
  horizonCandles?: number;
  volumeProfile?: {
    poc: number;
    vah: number;
    val: number;
    anchoredVwap?: number;
  };
}

export interface VisionStrategyChartOverlayState {
  enabled: boolean;
  showEntryZone: boolean;
  activeStrategies: VisionStrategyId[];
  unifiedMode: boolean;
  qualityFilter: SetupQualityFilter;
  setups: VisionStrategySetup[];
  activeEntryZone?: EntryZoneSetup | null;
  scenarioProjection?: LiveScenarioProjection | null;
}

export interface TradePlanOverlayState {
  enabled: boolean;
  currency?: string;
  entryPrice?: number;
  entryMin?: number;
  entryMax?: number;
  stopLoss?: number;
  target1?: number;
  target2?: number;
  invalidationLevel?: number;
  supports?: number[];
  resistances?: number[];
}

export interface TechnicalIndicatorOverlayState {
  ema20?: boolean;
  ema50?: boolean;
  ema200?: boolean;
  bollingerBands?: boolean;
  vwap?: boolean;
  rsi14?: number;
  macdHistogram?: number;
  atr14?: number;
  stochK?: number;
  stochD?: number;
}

export interface QriChartJsPluginData {
  candles: Candle[];
  symbol: string;
  timeframe: string;
  priceDecimals: number;
  chartType: 'Candles' | 'Line';
  theme: 'dark' | 'light';
  livePrice: number;
  indicators: TechnicalIndicatorOverlayState;
  visionAtlas?: VisionAtlasOverlayState;
  strategyOverlay?: VisionStrategyChartOverlayState;
  tradePlan?: TradePlanOverlayState;
  drawings?: ChartUserDrawing[];
  inProgressDrawing?: ChartUserDrawing | null;
}
