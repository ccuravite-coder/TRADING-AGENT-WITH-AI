/**
 * lib/chartjs/types.ts
 * Shared chart overlay & drawing state definitions for Lightweight Charts primitives.
 */

import { Candle } from '../types';
import type {
  EntryZoneSetup,
  LiveScenarioProjection,
  SetupQualityFilter,
  VisionStrategyId,
  VisionStrategySetup,
} from '../research/VisionStrategiesEngine';
import type { IndicatorSignalPayload } from '../indicators/IndicatorEngine';
import type { InstitutionalZoneGeometry } from '../indicators/QuantitativeMath';

export type ChartDrawingType = 'crosshair' | 'trendline' | 'horizontal' | 'rectangle';

export interface ChartUserDrawing {
  id: string;
  type: ChartDrawingType;
  startIndex: number;
  startPrice: number;
  endIndex?: number;
  endPrice?: number;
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

export interface IndicatorEngineOverlayState {
  enabled: boolean;
  primarySignal?: IndicatorSignalPayload | null;
  avwapUpper?: number;
  avwapLower?: number;
  avwap?: number;
  zones?: InstitutionalZoneGeometry;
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
  indicatorOverlay?: IndicatorEngineOverlayState;
  tradePlan?: TradePlanOverlayState;
  drawings?: ChartUserDrawing[];
  inProgressDrawing?: ChartUserDrawing | null;
}

export interface ModularChartPluginDescriptor {
  id: string;
  name: string;
  version: string;
  author: 'QRI_PROPRIETARY' | 'THIRD_PARTY' | 'CORE';
  enabled: boolean;
  createPlugin: () => unknown;
}

export interface ChartPluginErrorEvent {
  pluginId: string;
  error: string;
  timestamp: number;
}
