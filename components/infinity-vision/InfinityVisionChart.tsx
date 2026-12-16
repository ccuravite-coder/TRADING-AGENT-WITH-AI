/**
 * components/infinity-vision/InfinityVisionChart.tsx
 * Institutional TradingView Lightweight Charts (v4.2+) Streaming Pipeline for Vision Tools & Atlas.
 *
 * Uses native HTML5 Canvas Lightweight Charts + ISeriesPrimitive (`QriInstitutionalOverlayPrimitive`)
 * + native `IPriceLine`s for sub-millisecond ECN WSS tick parity, zero coordinate drift across zoom/pan/TF,
 * interactive drawing tools, and MetaTrader-style X/Y price scaling controls.
 */

'use client';

import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  createChart,
  CrosshairMode,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type LineData,
  type Time,
} from 'lightweight-charts';
import {
  Crosshair,
  Minus,
  Square,
  Trash2,
  AlertTriangle,
  RefreshCw,
  RotateCcw,
  Sparkles,
  ZoomIn,
  ZoomOut,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { Candle, CurrencyPair } from '@/lib/types';
import { calculateEMA } from '@/lib/indicators';
import { liveMarketAnchorConstraintEngine } from '@/lib/liveMarketAnchorConstraintEngine';
import type {
  ChartUserDrawing,
  QriChartJsPluginData,
  VisionStrategyChartOverlayState,
} from '@/lib/chartjs/types';
import type {
  IndicatorCanvasOverlayData,
  IndicatorSignalPayload,
} from '@/lib/indicators/IndicatorEngine';
import {
  buildSetupPriceLineSpecs,
  normalizeCandlesForLwCharts,
  QriInstitutionalOverlayPrimitive,
  syncNativePriceLines,
} from '@/lib/charts/LightweightChartPrimitives';

export interface InfinityVisionChartProps {
  candles: Candle[];
  pair: CurrencyPair;
  timeframe: string;
  theme?: 'light' | 'dark';
  showQuantumSimulation?: boolean;
  showMarketDna?: boolean;
  showIndicatorsOverlay?: boolean;
  showVisionAtlasLab?: boolean;
  showLiquidityHeatmap?: boolean;
  chartType?: 'Candles' | 'Line';
  showPatternOnChart?: boolean;
  horizonCandles?: number;
  latencyMs?: number;
  isInterrupted?: boolean;
  liveBid?: number;
  liveAsk?: number;
  indicatorSettings?: Record<string, boolean>;
  workerEma20Series?: number[];
  workerEma50Series?: number[];
  strategyOverlay?: VisionStrategyChartOverlayState;
  indicatorOverlay?: IndicatorCanvasOverlayData;
  indicatorSignal?: IndicatorSignalPayload | null;
  isWorkspaceFullscreen?: boolean;
  onToggleWorkspaceFullscreen?: () => void;
  onReconnect?: () => void;
  onSelectZone?: (zoneName: string) => void;
}

export type DrawingTool = 'crosshair' | 'trendline' | 'horizontal' | 'rectangle' | 'text' | 'trash';

export const InfinityVisionChart: React.FC<InfinityVisionChartProps> = ({
  candles = [],
  pair,
  timeframe,
  theme = 'light',
  showQuantumSimulation = true,
  showMarketDna = true,
  showIndicatorsOverlay = true,
  showVisionAtlasLab = true,
  showLiquidityHeatmap = true,
  chartType = 'Candles',
  horizonCandles = 5,
  latencyMs = 0,
  isInterrupted = false,
  liveBid,
  liveAsk,
  indicatorSettings = {},
  workerEma20Series,
  workerEma50Series,
  strategyOverlay,
  indicatorOverlay,
  indicatorSignal,
  isWorkspaceFullscreen = false,
  onToggleWorkspaceFullscreen,
  onReconnect,
}) => {
  const isLight = theme === 'light';
  const containerRef = useRef<HTMLDivElement>(null);
  const chartWrapperRef = useRef<HTMLDivElement>(null);
  const viewportDivRef = useRef<HTMLDivElement>(null);
  const lwContainerRef = useRef<HTMLDivElement>(null);

  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<ISeriesApi<'Candlestick', Time> | ISeriesApi<'Line', Time> | null>(null);
  const ema9SeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const ema21SeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const ema20SeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const ema50SeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const ema200SeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const avwapSeriesRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const primitiveRef = useRef<QriInstitutionalOverlayPrimitive | null>(null);
  const priceLineMapRef = useRef<Map<string, IPriceLine>>(new Map());
  const dataSigRef = useRef<string>('');

  const [yAxisMode, setYAxisMode] = useState<'AUTO' | 'MANUAL'>('AUTO');
  const manualYBoundsRef = useRef<{ min: number; max: number } | null>(null);
  const lastAutoYBoundsRef = useRef<{ min: number; max: number }>({ min: 0, max: 100 });
  const isDisposedRef = useRef<boolean>(false);

  const [activeTool, setActiveTool] = useState<DrawingTool>('crosshair');
  const [hoveredCandle, setHoveredCandle] = useState<Candle | null>(null);
  const [drawnElements, setDrawnElements] = useState<ChartUserDrawing[]>([]);
  const [isDrawing, setIsDrawing] = useState(false);
  const [drawStart, setDrawStart] = useState<{ idx: number; price: number } | null>(null);
  const [inProgressDrawing, setInProgressDrawing] = useState<ChartUserDrawing | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const isInternalStructureActive = indicatorSettings.ms_internal !== false && showIndicatorsOverlay;
  const isBosActive = indicatorSettings.ms_bos !== false && showIndicatorsOverlay;
  const isChochActive = indicatorSettings.ms_choch !== false && showIndicatorsOverlay;
  const isOrderBlocksActive = indicatorSettings.ob_fresh !== false && showIndicatorsOverlay;
  const isEmaActive = indicatorSettings.trend_ema !== false;

  const isXau = pair.includes('XAU');
  const isJpy = pair.includes('JPY');
  const isIndian = pair === 'NIFTY 50' || pair === 'BANK NIFTY' || pair.includes('/INR');
  const priceDecimals = isJpy ? 3 : isXau || isIndian ? 2 : 5;

  // Deduplicated, strictly ascending canonical spot-parity candle series
  const safeCandles = useMemo(() => {
    if (candles && candles.length >= 2) {
      return normalizeCandlesForLwCharts(candles.slice(-180));
    }
    const base = liveMarketAnchorConstraintEngine.getAuthoritativeSpotPrice(pair as CurrencyPair);
    const list: Candle[] = [];
    const now = Math.floor(Date.now() / 60000) * 60000;
    const flatWick = base * 0.0001;
    for (let i = 45; i >= 0; i--) {
      const candleTs = now - i * 15 * 60000;
      list.push({
        time: new Date(candleTs).toISOString(),
        timestamp: candleTs,
        open: base,
        high: base + flatWick,
        low: base - flatWick,
        close: base,
        volume: 1000,
      });
    }
    return normalizeCandlesForLwCharts(list);
  }, [candles, pair]);

  const candlesList = safeCandles.candles;
  const lastCandle = candlesList[candlesList.length - 1];

  useEffect(() => {
    manualYBoundsRef.current = null;
    setYAxisMode('AUTO');
    dataSigRef.current = '';
  }, [pair, timeframe]);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow || '';
    };
  }, [isFullscreen]);

  // Mount & configure native Lightweight Charts instance
  useEffect(() => {
    const el = lwContainerRef.current;
    if (!el) return;

    isDisposedRef.current = false;
    let disposed = false;

    const minMove = Number(Math.pow(10, -priceDecimals).toFixed(priceDecimals));
    const chart = createChart(el, {
      width: Math.max(280, el.clientWidth || 640),
      height: Math.max(280, el.clientHeight || 460),
      layout: {
        background: { color: isLight ? '#ffffff' : '#090d16' },
        textColor: isLight ? '#475569' : '#94a3b8',
        fontFamily: 'JetBrains Mono, ui-monospace, SFMono-Regular, monospace',
        fontSize: 10,
      },
      grid: {
        vertLines: { color: isLight ? 'rgba(226, 232, 240, 0.7)' : 'rgba(30, 41, 59, 0.45)' },
        horzLines: { color: isLight ? 'rgba(226, 232, 240, 0.7)' : 'rgba(30, 41, 59, 0.45)' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: 'rgba(6, 182, 212, 0.45)', labelBackgroundColor: '#0e7490' },
        horzLine: { color: 'rgba(6, 182, 212, 0.45)', labelBackgroundColor: '#0e7490' },
      },
      rightPriceScale: {
        visible: true,
        borderColor: isLight ? '#cbd5e1' : '#1e293b',
        scaleMargins: { top: 0.12, bottom: 0.12 },
      },
      timeScale: {
        borderColor: isLight ? '#cbd5e1' : '#1e293b',
        timeVisible: true,
        secondsVisible: timeframe === '1m' || timeframe === '5m',
        rightOffset: Math.max(5, horizonCandles || 5),
        barSpacing: 8,
        minBarSpacing: 3,
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: true,
      },
      handleScale: {
        axisPressedMouseMove: { time: true, price: true },
        mouseWheel: true,
        pinch: true,
      },
    });

    const priceFormat = {
      type: 'price' as const,
      precision: priceDecimals,
      minMove,
    };

    const autoscaleProvider = (original: () => { priceRange: { minValue: number; maxValue: number } } | null) => {
      if (manualYBoundsRef.current) {
        return { priceRange: { minValue: manualYBoundsRef.current.min, maxValue: manualYBoundsRef.current.max } };
      }
      return original();
    };

    const mainSeries =
      chartType === 'Line'
        ? chart.addLineSeries({
            color: '#06b6d4',
            lineWidth: 2,
            priceFormat,
            autoscaleInfoProvider: autoscaleProvider,
          })
        : chart.addCandlestickSeries({
            upColor: '#10b981',
            downColor: '#ef4444',
            borderUpColor: '#10b981',
            borderDownColor: '#ef4444',
            wickUpColor: '#10b981',
            wickDownColor: '#ef4444',
            priceFormat,
            autoscaleInfoProvider: autoscaleProvider,
          });

    const ema9 = chart.addLineSeries({
      color: '#22d3ee',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });
    const ema21 = chart.addLineSeries({
      color: '#a855f7',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });
    const ema20 = chart.addLineSeries({
      color: '#f59e0b',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });
    const ema50 = chart.addLineSeries({
      color: '#3b82f6',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });
    const ema200 = chart.addLineSeries({
      color: '#f43f5e',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });
    const avwapS = chart.addLineSeries({
      color: '#10b981',
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });

    const primitive = new QriInstitutionalOverlayPrimitive();
    mainSeries.attachPrimitive(primitive);

    chartRef.current = chart;
    mainSeriesRef.current = mainSeries;
    ema9SeriesRef.current = ema9;
    ema21SeriesRef.current = ema21;
    ema20SeriesRef.current = ema20;
    ema50SeriesRef.current = ema50;
    ema200SeriesRef.current = ema200;
    avwapSeriesRef.current = avwapS;
    primitiveRef.current = primitive;
    priceLineMapRef.current.clear();
    dataSigRef.current = '';

    chart.subscribeCrosshairMove((param) => {
      if (!param.point || !param.time) {
        setHoveredCandle(null);
        return;
      }
      const d = param.seriesData.get(mainSeries) as any;
      if (!d) {
        setHoveredCandle(null);
        return;
      }
      if (typeof d.open === 'number') {
        setHoveredCandle({
          time: String(param.time),
          timestamp: Number(param.time) * 1000,
          open: d.open,
          high: d.high,
          low: d.low,
          close: d.close,
          volume: 0,
        });
      } else if (typeof d.value === 'number') {
        setHoveredCandle({
          time: String(param.time),
          timestamp: Number(param.time) * 1000,
          open: d.value,
          high: d.value,
          low: d.value,
          close: d.value,
          volume: 0,
        });
      }
    });

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver((entries) => {
            if (disposed || isDisposedRef.current) return;
            for (const entry of entries) {
              const { width, height } = entry.contentRect;
              if (width > 10 && height > 10) {
                try {
                  chart.applyOptions({ width: Math.floor(width), height: Math.floor(height) });
                } catch {}
              }
            }
          })
        : null;
    ro?.observe(el);

    return () => {
      disposed = true;
      isDisposedRef.current = true;
      ro?.disconnect();
      priceLineMapRef.current.clear();
      try {
        mainSeries.detachPrimitive(primitive);
      } catch {}
      try {
        chart.remove();
      } catch {}
      el.innerHTML = '';
      chartRef.current = null;
      mainSeriesRef.current = null;
      ema20SeriesRef.current = null;
      ema50SeriesRef.current = null;
      primitiveRef.current = null;
    };
  }, [isLight, priceDecimals, chartType, timeframe, horizonCandles, isFullscreen, isWorkspaceFullscreen]);

  // Disable chart drag panning while drawing custom annotations
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.applyOptions({
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: activeTool === 'crosshair',
        horzTouchDrag: activeTool === 'crosshair',
        vertTouchDrag: true,
      },
    });
  }, [activeTool]);

  // Synchronize live candlesticks, EMAs, native IPriceLine setups, and Canvas Primitives
  useEffect(() => {
    const chart = chartRef.current;
    const mainSeries = mainSeriesRef.current;
    const ema20Series = ema20SeriesRef.current;
    const ema50Series = ema50SeriesRef.current;
    const ema9Series = ema9SeriesRef.current;
    const ema21Series = ema21SeriesRef.current;
    const ema200Series = ema200SeriesRef.current;
    const avwapSeries = avwapSeriesRef.current;
    const primitive = primitiveRef.current;
    if (!chart || !mainSeries || !primitive || candlesList.length === 0) return;

    const firstSec = safeCandles.times[0] ?? 0;
    const lastSec = safeCandles.times[safeCandles.times.length - 1] ?? 0;
    const sig = `${pair}|${timeframe}|${chartType}|${candlesList.length}|${firstSec}`;
    const prevSig = dataSigRef.current;

    if (prevSig !== sig) {
      dataSigRef.current = sig;
      if (chartType === 'Line') {
        (mainSeries as ISeriesApi<'Line', Time>).setData(safeCandles.lineData);
      } else {
        (mainSeries as ISeriesApi<'Candlestick', Time>).setData(safeCandles.candlestickData);
      }
      const total = candlesList.length;
      if (total > 8) {
        chart.timeScale().setVisibleLogicalRange({
          from: Math.max(0, total - Math.min(60, total)),
          to: total + Math.max(4, horizonCandles || 5),
        });
      }
    } else if (lastSec > 0) {
      try {
        if (chartType === 'Line') {
          const lastPt = safeCandles.lineData[safeCandles.lineData.length - 1];
          if (lastPt) (mainSeries as ISeriesApi<'Line', Time>).update(lastPt);
        } else {
          const lastBar = safeCandles.candlestickData[safeCandles.candlestickData.length - 1];
          if (lastBar) (mainSeries as ISeriesApi<'Candlestick', Time>).update(lastBar);
        }
      } catch {
        if (chartType === 'Line') {
          (mainSeries as ISeriesApi<'Line', Time>).setData(safeCandles.lineData);
        } else {
          (mainSeries as ISeriesApi<'Candlestick', Time>).setData(safeCandles.candlestickData);
        }
      }
    }

    // Track auto Y-bounds for manual Y+ / Y- controls
    const lo = Math.min(...candlesList.slice(-60).map((c) => c.low));
    const hi = Math.max(...candlesList.slice(-60).map((c) => c.high));
    const pad = Math.max((hi - lo) * 0.14, lo * 0.0018);
    lastAutoYBoundsRef.current = { min: lo - pad, max: hi + pad };

    // Synchronize EMA20 / EMA50 + Standalone Indicator Engine EMA 9/21/50/200 & AVWAP overlays
    const toAlignedLine = (vals?: number[]): LineData<Time>[] => {
      if (!vals || vals.length === 0) return [];
      const offset = vals.length - safeCandles.times.length;
      return safeCandles.times
        .map((t, i) => ({
          time: t as Time,
          value: vals[i + Math.max(0, offset)],
        }))
        .filter((d) => Number.isFinite(d.value));
    };

    if (indicatorOverlay?.enabled) {
      ema9Series?.setData(indicatorOverlay.showEma9 ? toAlignedLine(indicatorOverlay.ema9Series) : []);
      ema21Series?.setData(indicatorOverlay.showEma21 ? toAlignedLine(indicatorOverlay.ema21Series) : []);
      ema50Series?.setData(indicatorOverlay.showEma50 ? toAlignedLine(indicatorOverlay.ema50Series) : []);
      ema200Series?.setData(indicatorOverlay.showEma200 ? toAlignedLine(indicatorOverlay.ema200Series) : []);
      avwapSeries?.setData(indicatorOverlay.showAvwap ? toAlignedLine(indicatorOverlay.avwapSeries) : []);
      ema20Series?.setData([]);
    } else if (isEmaActive) {
      const closes = candlesList.map((c) => c.close);
      const computed20 =
        workerEma20Series && workerEma20Series.length >= candlesList.length
          ? workerEma20Series.slice(workerEma20Series.length - candlesList.length)
          : calculateEMA(closes, 20);
      const computed50 =
        workerEma50Series && workerEma50Series.length >= candlesList.length
          ? workerEma50Series.slice(workerEma50Series.length - candlesList.length)
          : calculateEMA(closes, Math.min(50, closes.length));

      const ema20Data: LineData<Time>[] = safeCandles.times
        .map((t, i) => ({ time: t as Time, value: computed20[i] }))
        .filter((d) => Number.isFinite(d.value));
      const ema50Data: LineData<Time>[] = safeCandles.times
        .map((t, i) => ({ time: t as Time, value: computed50[i] }))
        .filter((d) => Number.isFinite(d.value));
      ema20Series?.setData(ema20Data);
      ema50Series?.setData(ema50Data);
      ema9Series?.setData([]);
      ema21Series?.setData([]);
      ema200Series?.setData([]);
      avwapSeries?.setData([]);
    } else {
      ema20Series?.setData([]);
      ema50Series?.setData([]);
      ema9Series?.setData([]);
      ema21Series?.setData([]);
      ema200Series?.setData([]);
      avwapSeries?.setData([]);
    }

    const qriContext: QriChartJsPluginData = {
      candles: candlesList,
      symbol: pair,
      timeframe,
      priceDecimals,
      chartType,
      theme,
      livePrice: candlesList[candlesList.length - 1]?.close ?? 0,
      indicators: {
        ema20: isEmaActive,
        ema50: isEmaActive,
      },
      visionAtlas: {
        enabled: true,
        showLabZones: showVisionAtlasLab,
        showOrderBlocks: isOrderBlocksActive,
        showBos: isBosActive,
        showChoch: isChochActive,
        showInternalStructure: isInternalStructureActive,
        showQuantumFan: showQuantumSimulation,
        showMarketDna: showMarketDna,
        showLiquidityHeatmap: showLiquidityHeatmap,
        horizonCandles,
      },
      strategyOverlay,
      indicatorOverlay: {
        enabled: Boolean(indicatorOverlay?.enabled),
        primarySignal: indicatorSignal,
        avwap: indicatorOverlay?.avwapSeries?.[indicatorOverlay.avwapSeries.length - 1],
        avwapUpper: indicatorOverlay?.avwapUpper,
        avwapLower: indicatorOverlay?.avwapLower,
        zones: indicatorOverlay?.zones,
      },
      drawings: drawnElements,
      inProgressDrawing,
    };
    try {
      primitive.setData(qriContext);

      const priceLineSpecs = buildSetupPriceLineSpecs({
        strategyOverlay,
        indicatorOverlay: {
          enabled: Boolean(indicatorOverlay?.enabled),
          primarySignal: indicatorSignal,
        },
        showLevels: Boolean(strategyOverlay?.enabled || indicatorOverlay?.enabled),
        liveBid,
        liveAsk,
      });
      syncNativePriceLines(mainSeries as ISeriesApi<any, Time>, priceLineMapRef.current, priceLineSpecs);
    } catch {}
  }, [
    candlesList,
    safeCandles,
    pair,
    timeframe,
    chartType,
    theme,
    priceDecimals,
    horizonCandles,
    liveBid,
    liveAsk,
    isEmaActive,
    workerEma20Series,
    workerEma50Series,
    showVisionAtlasLab,
    isOrderBlocksActive,
    isBosActive,
    isChochActive,
    isInternalStructureActive,
    showQuantumSimulation,
    showMarketDna,
    showLiquidityHeatmap,
    strategyOverlay,
    indicatorOverlay,
    indicatorSignal,
    drawnElements,
    inProgressDrawing,
  ]);

  const pixelToChartCoords = useCallback(
    (clientX: number, clientY: number) => {
      const chart = chartRef.current;
      const series = mainSeriesRef.current;
      const el = lwContainerRef.current;
      if (isDisposedRef.current || !chart || !series || !el || candlesList.length === 0) return null;
      try {
        const rect = el.getBoundingClientRect();
        const px = clientX - rect.left;
        const py = clientY - rect.top;
        const logical = chart.timeScale().coordinateToLogical(px);
        const price = series.coordinateToPrice(py);
        if (price === null || !Number.isFinite(price)) return null;
        const clampedIdx =
          logical !== null && Number.isFinite(logical)
            ? Math.max(0, Math.min(candlesList.length - 1, Math.round(logical)))
            : candlesList.length - 1;
        return { idx: clampedIdx, price: Number(price) };
      } catch {
        return null;
      }
    },
    [candlesList.length]
  );

  const handleZoomIn = () => {
    const chart = chartRef.current;
    if (!chart || isDisposedRef.current) return;
    try {
      const rng = chart.timeScale().getVisibleLogicalRange();
      if (!rng) return;
      const span = Math.max(10, (rng.to - rng.from) * 0.78);
      chart.timeScale().setVisibleLogicalRange({ from: rng.to - span, to: rng.to });
    } catch {}
  };

  const handleZoomOut = () => {
    const chart = chartRef.current;
    if (!chart || isDisposedRef.current) return;
    try {
      const rng = chart.timeScale().getVisibleLogicalRange();
      if (!rng) return;
      const span = Math.min(Math.max(180, candlesList.length + 20), (rng.to - rng.from) * 1.25);
      chart.timeScale().setVisibleLogicalRange({ from: rng.to - span, to: rng.to });
    } catch {}
  };

  const handlePanLeft = () => {
    const chart = chartRef.current;
    if (!chart || isDisposedRef.current) return;
    try {
      const rng = chart.timeScale().getVisibleLogicalRange();
      if (!rng) return;
      chart.timeScale().setVisibleLogicalRange({ from: rng.from - 8, to: rng.to - 8 });
    } catch {}
  };

  const handlePanRight = () => {
    const chart = chartRef.current;
    if (!chart || isDisposedRef.current) return;
    try {
      const rng = chart.timeScale().getVisibleLogicalRange();
      if (!rng) return;
      chart.timeScale().setVisibleLogicalRange({ from: rng.from + 8, to: rng.to + 8 });
    } catch {}
  };

  const scaleVerticalSpan = useCallback((factor: number) => {
    if (isDisposedRef.current || !chartRef.current) return;
    const base = manualYBoundsRef.current || lastAutoYBoundsRef.current;
    const mid = (base.min + base.max) / 2;
    const curSpan = Math.max(base.max - base.min, mid * 0.0002);
    const nextHalf = Math.max(mid * 0.0001, Math.min(mid * 2.5, (curSpan * factor) / 2));
    manualYBoundsRef.current = { min: mid - nextHalf, max: mid + nextHalf };
    setYAxisMode('MANUAL');
    try {
      chartRef.current.priceScale('right').applyOptions({ autoScale: true });
      chartRef.current.timeScale().scrollToPosition(chartRef.current.timeScale().scrollPosition(), false);
    } catch {}
  }, []);

  const handleResetYAxis = useCallback(() => {
    if (isDisposedRef.current || !chartRef.current) return;
    manualYBoundsRef.current = null;
    setYAxisMode('AUTO');
    try {
      chartRef.current.priceScale('right').applyOptions({ autoScale: true });
      chartRef.current.timeScale().scrollToPosition(chartRef.current.timeScale().scrollPosition(), false);
    } catch {}
  }, []);

  const handleFitContent = () => {
    if (isDisposedRef.current || !chartRef.current) return;
    manualYBoundsRef.current = null;
    setYAxisMode('AUTO');
    try {
      chartRef.current.priceScale('right').applyOptions({ autoScale: true });
      const total = candlesList.length;
      if (total > 8) {
        chartRef.current.timeScale().setVisibleLogicalRange({
          from: Math.max(0, total - Math.min(60, total)),
          to: total + Math.max(4, horizonCandles || 5),
        });
      } else {
        chartRef.current.timeScale().fitContent();
      }
    } catch {}
  };

  const clearAllDrawings = () => {
    setDrawnElements([]);
    setInProgressDrawing(null);
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (activeTool === 'crosshair') return;
    const coords = pixelToChartCoords(e.clientX, e.clientY);
    if (!coords) return;
    setIsDrawing(true);
    setDrawStart(coords);
    setInProgressDrawing({
      id: 'preview',
      type: activeTool === 'rectangle' ? 'rectangle' : activeTool === 'horizontal' ? 'horizontal' : 'trendline',
      startIndex: coords.idx,
      startPrice: coords.price,
      endIndex: coords.idx,
      endPrice: coords.price,
    });
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isDrawing || !drawStart) return;
    const coords = pixelToChartCoords(e.clientX, e.clientY);
    if (!coords) return;
    setInProgressDrawing({
      id: 'preview',
      type: activeTool === 'rectangle' ? 'rectangle' : activeTool === 'horizontal' ? 'horizontal' : 'trendline',
      startIndex: drawStart.idx,
      startPrice: drawStart.price,
      endIndex: coords.idx,
      endPrice: coords.price,
    });
  };

  const handleMouseUp = () => {
    if (isDrawing && inProgressDrawing) {
      setDrawnElements((prev) => [
        ...prev,
        {
          ...inProgressDrawing,
          id: `${inProgressDrawing.type}-${Date.now()}`,
        },
      ]);
    }
    setIsDrawing(false);
    setDrawStart(null);
    setInProgressDrawing(null);
  };

  const chartNode = (
    <div
      ref={containerRef}
      style={isFullscreen ? { width: '100vw', height: '100dvh' } : undefined}
      className={`${
        isFullscreen
          ? 'fixed inset-0 z-[9999] w-screen h-[100dvh] p-1.5 sm:p-4 overflow-hidden'
          : 'w-full h-full'
      } flex flex-col select-none transition-colors ${
        isFullscreen ? (isLight ? 'bg-slate-100' : 'bg-terminal-950') : ''
      }`}
    >
      <div
        className={`w-full h-full flex-1 min-h-0 flex flex-col rounded-xl overflow-hidden border shadow-xl transition-colors ${
          isLight ? 'bg-white border-slate-200' : 'bg-terminal-950 border-terminal-border/80'
        }`}
      >
        {/* Header Bar: Lightweight Charts v4.2 ECN WSS Telemetry */}
        <div
          className={`flex flex-wrap items-center justify-between px-3.5 py-2.5 border-b font-mono text-xs gap-2 shrink-0 ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-terminal-900 border-terminal-border'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <div className="flex items-center gap-2">
              <span className="text-sm sm:text-base font-bold text-slate-900 dark:text-white tracking-wide">{pair}</span>
              <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-terminal-800 text-slate-700 dark:text-cyan-300 text-[10px] sm:text-[11px] font-bold border border-slate-300 dark:border-terminal-border">
                {timeframe.toUpperCase()}
              </span>
            </div>

            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-cyan-500/10 border border-cyan-500/30 text-cyan-600 dark:text-cyan-400 font-bold text-[10px]">
              <Sparkles className="w-3 h-3 text-cyan-500" />
              <span>LIGHTWEIGHT CHARTS v4.2 · ECN SPOT PRIMITIVES</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isInterrupted ? (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-amber-500/10 border border-amber-500/30 text-amber-500 font-bold text-[10px] animate-pulse">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>STREAM INTERRUPTED</span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 font-bold text-[10px]">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>{latencyMs > 0 ? `LIVE ECN SPOT · WSS ${Math.round(latencyMs)}ms` : 'LIVE ECN SPOT · SSOT SYNC'}</span>
              </div>
            )}
          </div>
        </div>

        {/* Interruption Banner */}
        {isInterrupted && (
          <div className="mx-3 mt-2 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 font-mono text-xs flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500 animate-pulse" />
              <span>DATA STREAM INTERRUPTED: Market stream connection dropped. Stale data halted to protect execution integrity.</span>
            </div>
            {onReconnect && (
              <button
                onClick={onReconnect}
                className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-800 dark:text-amber-200 font-bold border border-amber-500/40 flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Reconnect Stream</span>
              </button>
            )}
          </div>
        )}

        {/* Main Chart Wrapper */}
        <div
          ref={chartWrapperRef}
          className={`flex-1 min-h-0 relative w-full ${isWorkspaceFullscreen ? 'h-full' : 'h-[460px] sm:h-[540px]'} flex flex-col overflow-hidden`}
        >
          {/* Docked Sub-Toolbar with Drawing Tools & OHLC */}
          <div
            className={`flex flex-wrap items-center justify-between px-3 py-1.5 border-b text-xs font-mono gap-2 shrink-0 ${
              isLight ? 'bg-slate-100 border-slate-200' : 'bg-terminal-900/80 border-terminal-border'
            }`}
          >
            <div className="flex items-center gap-1">
              <button
                onClick={() => setActiveTool('crosshair')}
                className={`p-1.5 rounded transition-all ${
                  activeTool === 'crosshair'
                    ? 'bg-slate-200 dark:bg-terminal-800 text-slate-900 dark:text-cyan-400 font-bold'
                    : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:hover:bg-terminal-800'
                }`}
                title="Crosshair & 2D Panning Tool"
              >
                <Crosshair className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setActiveTool('trendline')}
                className={`p-1.5 rounded transition-all ${
                  activeTool === 'trendline'
                    ? 'bg-slate-200 dark:bg-terminal-800 text-slate-900 dark:text-cyan-400 font-bold'
                    : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:hover:bg-terminal-800'
                }`}
                title="Draw Trendline"
              >
                <span className="text-[11px] font-bold leading-none">/</span>
              </button>
              <button
                onClick={() => setActiveTool('horizontal')}
                className={`p-1.5 rounded transition-all ${
                  activeTool === 'horizontal'
                    ? 'bg-slate-200 dark:bg-terminal-800 text-slate-900 dark:text-cyan-400 font-bold'
                    : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:hover:bg-terminal-800'
                }`}
                title="Draw Horizontal Key Level"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setActiveTool('rectangle')}
                className={`p-1.5 rounded transition-all ${
                  activeTool === 'rectangle'
                    ? 'bg-slate-200 dark:bg-terminal-800 text-slate-900 dark:text-cyan-400 font-bold'
                    : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:hover:bg-terminal-800'
                }`}
                title="Draw Confluence Box"
              >
                <Square className="w-3.5 h-3.5" />
              </button>
              {drawnElements.length > 0 && (
                <button
                  onClick={clearAllDrawings}
                  className="p-1.5 rounded text-rose-500 hover:bg-rose-500/10 transition-all ml-1"
                  title="Clear User Drawings"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 text-[11px] flex-wrap">
              {lastCandle && (
                <div className="hidden md:flex items-center gap-2 text-slate-500 dark:text-slate-400">
                  <span>O: <strong className="text-slate-800 dark:text-slate-200">{(hoveredCandle?.open || lastCandle.open).toFixed(priceDecimals)}</strong></span>
                  <span>H: <strong className="text-slate-800 dark:text-slate-200">{(hoveredCandle?.high || lastCandle.high).toFixed(priceDecimals)}</strong></span>
                  <span>L: <strong className="text-slate-800 dark:text-slate-200">{(hoveredCandle?.low || lastCandle.low).toFixed(priceDecimals)}</strong></span>
                  <span>C: <strong className="text-slate-800 dark:text-slate-200">{(hoveredCandle?.close || lastCandle.close).toFixed(priceDecimals)}</strong></span>
                </div>
              )}

              <div className="flex items-center gap-1 flex-wrap">
                <button
                  type="button"
                  onClick={handlePanLeft}
                  className="p-1 rounded bg-slate-200 dark:bg-terminal-800 hover:bg-slate-300 dark:hover:bg-terminal-700 text-slate-700 dark:text-slate-300"
                  title="Pan Left"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handlePanRight}
                  className="p-1 rounded bg-slate-200 dark:bg-terminal-800 hover:bg-slate-300 dark:hover:bg-terminal-700 text-slate-700 dark:text-slate-300"
                  title="Pan Right"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleZoomIn}
                  className="p-1 rounded bg-slate-200 dark:bg-terminal-800 hover:bg-slate-300 dark:hover:bg-terminal-700 text-slate-700 dark:text-slate-300"
                  title="Zoom In"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleZoomOut}
                  className="p-1 rounded bg-slate-200 dark:bg-terminal-800 hover:bg-slate-300 dark:hover:bg-terminal-700 text-slate-700 dark:text-slate-300"
                  title="Zoom Out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => scaleVerticalSpan(0.8)}
                  className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-terminal-800 hover:bg-slate-300 dark:hover:bg-terminal-700 text-cyan-600 dark:text-cyan-300 text-[10px] font-bold"
                  title="Expand Price Scale (Y+)"
                >
                  Y+
                </button>
                <button
                  type="button"
                  onClick={() => scaleVerticalSpan(1.25)}
                  className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-terminal-800 hover:bg-slate-300 dark:hover:bg-terminal-700 text-cyan-600 dark:text-cyan-300 text-[10px] font-bold"
                  title="Compress Price Scale (Y-)"
                >
                  Y-
                </button>
                <button
                  type="button"
                  onClick={handleResetYAxis}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                    yAxisMode === 'MANUAL'
                      ? 'bg-amber-500/20 border-amber-500/40 text-amber-500'
                      : 'bg-slate-200 dark:bg-terminal-800 border-transparent text-slate-600 dark:text-slate-400'
                  }`}
                  title="Reset Auto Vertical Y-Scale"
                >
                  {yAxisMode === 'MANUAL' ? 'Y:FREE ↺' : 'Y:AUTO'}
                </button>
                <button
                  type="button"
                  onClick={handleFitContent}
                  className="px-2 py-0.5 rounded bg-slate-200 dark:bg-terminal-800 hover:bg-slate-300 dark:hover:bg-terminal-700 text-slate-700 dark:text-slate-300 font-bold flex items-center gap-1 transition-all"
                  title="Reset Zoom & Auto-Fit Scale"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Auto-Fit</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (onToggleWorkspaceFullscreen) {
                      onToggleWorkspaceFullscreen();
                    } else {
                      setIsFullscreen((prev) => !prev);
                    }
                  }}
                  className={`px-2 py-0.5 rounded border font-bold flex items-center gap-1 text-[10px] ${
                    isWorkspaceFullscreen || isFullscreen
                      ? 'bg-rose-600/20 border-rose-500/50 text-rose-500'
                      : 'bg-slate-200 dark:bg-terminal-800 border-transparent text-slate-700 dark:text-slate-300'
                  }`}
                  title={isWorkspaceFullscreen || isFullscreen ? 'Exit Fullscreen (Esc)' : 'Fullscreen Vision Suite'}
                >
                  {isWorkspaceFullscreen || isFullscreen ? (
                    <Minimize2 className="w-3.5 h-3.5" />
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5" />
                  )}
                  <span>{isWorkspaceFullscreen || isFullscreen ? 'Exit' : 'Full'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Native TradingView Lightweight Charts Viewport */}
          <div
            ref={viewportDivRef}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            className={`w-full flex-1 min-h-0 relative ${
              activeTool === 'crosshair' ? 'cursor-crosshair' : 'cursor-cell'
            }`}
          >
            <div ref={lwContainerRef} className="w-full h-full" />
          </div>
        </div>
      </div>
    </div>
  );

  if (isFullscreen && typeof document !== 'undefined') {
    return createPortal(chartNode, document.body);
  }
  return chartNode;
};
