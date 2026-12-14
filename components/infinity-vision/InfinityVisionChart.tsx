/**
 * components/infinity-vision/InfinityVisionChart.tsx
 * TradingView Lightweight Charts (v4.2+) High-Frequency Streaming Pipeline for Vision Atlas.
 *
 * Uses native ISeriesPrimitive (`QriOverlaysPrimitive`) and native IPriceLine handles
 * (`syncTradePriceLines`) bound directly to the sub-second WebSocket/Worker stream so
 * live spot price and candlesticks maintain 1:1 parity without coordinate drift.
 */

'use client';

import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  ColorType,
  CrosshairMode,
  IChartApi,
  IPriceLine,
  ISeriesApi,
  LineData,
  Time,
  UTCTimestamp,
  createChart,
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
import { ChartUserDrawing, VisionStrategyChartOverlayState } from '@/lib/chartjs/types';
import {
  QriLwcOverlayData,
  QriOverlaysPrimitive,
  normalizeCandlesForLightweightCharts,
  syncTradePriceLines,
} from '@/lib/lightweight-charts/QriOverlaysPrimitive';

export interface InfinityVisionChartProps {
  candles: Candle[];
  pair: CurrencyPair;
  timeframe: string;
  theme?: 'light' | 'dark';
  livePrice?: number;
  volumeProfile?: { poc: number; vah: number; val: number; anchoredVwap?: number };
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
  indicatorSettings?: Record<string, boolean>;
  workerEma20Series?: number[];
  workerEma50Series?: number[];
  strategyOverlay?: VisionStrategyChartOverlayState;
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
  livePrice,
  volumeProfile,
  showQuantumSimulation = true,
  showMarketDna = true,
  showIndicatorsOverlay = true,
  showVisionAtlasLab = true,
  showLiquidityHeatmap = true,
  chartType = 'Candles',
  horizonCandles = 5,
  latencyMs = 0,
  isInterrupted = false,
  indicatorSettings = {},
  workerEma20Series,
  workerEma50Series,
  strategyOverlay,
  isWorkspaceFullscreen = false,
  onToggleWorkspaceFullscreen,
  onReconnect,
}) => {
  const isLight = theme === 'light';
  const containerRef = useRef<HTMLDivElement>(null);
  const chartWrapperRef = useRef<HTMLDivElement>(null);
  const viewportDivRef = useRef<HTMLDivElement>(null);

  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Line'> | null>(null);
  const ema20SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema50SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const overlayPrimitiveRef = useRef<QriOverlaysPrimitive | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const lastDatasetSigRef = useRef<string>('');
  const lastAppliedRangeSigRef = useRef<string>('');

  const [yAxisMode, setYAxisMode] = useState<'AUTO' | 'MANUAL'>('AUTO');
  const [manualYBounds, setManualYBounds] = useState<{ min: number; max: number } | null>(null);
  const manualYBoundsRef = useRef<{ min: number; max: number } | null>(null);
  const lastAutoYBoundsRef = useRef<{ min: number; max: number }>({ min: 0, max: 100 });

  const [activeTool, setActiveTool] = useState<DrawingTool>('crosshair');
  const [hoveredCandle, setHoveredCandle] = useState<Candle | null>(null);
  const [drawnElements, setDrawnElements] = useState<ChartUserDrawing[]>([]);
  const [isDrawing, setIsDrawing] = useState(false);
  const [drawStart, setDrawStart] = useState<{ idx: number; timeSec: number; price: number } | null>(null);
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

  // Deduplicated, sorted canonical candle stream with 1:1 livePrice tail parity
  const safeCandles = useMemo(() => {
    let baseList: Candle[];
    if (candles && candles.length >= 8) {
      const sorted = [...candles].sort((a, b) => {
        const tA = typeof a.timestamp === 'number' ? a.timestamp : new Date(a.time).getTime();
        const tB = typeof b.timestamp === 'number' ? b.timestamp : new Date(b.time).getTime();
        return tA - tB;
      });
      const dedup: Candle[] = [];
      const seen = new Set<number>();
      for (const c of sorted) {
        const sec = Math.floor((typeof c.timestamp === 'number' ? c.timestamp : new Date(c.time).getTime()) / 1000);
        if (!seen.has(sec)) {
          seen.add(sec);
          dedup.push(c);
        }
      }
      baseList = dedup.slice(-160);
    } else {
      const base =
        livePrice && livePrice > 0
          ? livePrice
          : liveMarketAnchorConstraintEngine.getAuthoritativeSpotPrice(pair as CurrencyPair);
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
      baseList = list;
    }

    if (livePrice && Number.isFinite(livePrice) && livePrice > 0 && baseList.length > 0) {
      const updated = [...baseList];
      const tail = updated[updated.length - 1];
      updated[updated.length - 1] = {
        ...tail,
        close: livePrice,
        high: Math.max(tail.high, livePrice),
        low: Math.min(tail.low, livePrice),
      };
      return updated;
    }
    return baseList;
  }, [candles, livePrice, pair]);

  const normalized = useMemo(
    () => normalizeCandlesForLightweightCharts(safeCandles),
    [safeCandles]
  );

  const normalizedRef = useRef(normalized);
  normalizedRef.current = normalized;

  const lastCandle = normalized.sourceCandles[normalized.sourceCandles.length - 1] ?? null;

  useEffect(() => {
    manualYBoundsRef.current = null;
    setManualYBounds(null);
    setYAxisMode('AUTO');
    lastDatasetSigRef.current = '';
    lastAppliedRangeSigRef.current = '';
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

  const buildOverlayData = useCallback((): QriLwcOverlayData => {
    const norm = normalizedRef.current;
    const tailClose =
      livePrice && livePrice > 0
        ? livePrice
        : norm.sourceCandles[norm.sourceCandles.length - 1]?.close || 0;
    return {
      candles: norm.sourceCandles,
      candleTimes: norm.times,
      priceDecimals,
      livePrice: tailClose,
      theme: isLight ? 'light' : 'dark',
      visionAtlas: {
        enabled: true,
        showLabZones: showVisionAtlasLab,
        showOrderBlocks: isOrderBlocksActive,
        showBos: isBosActive,
        showChoch: isChochActive,
        showInternalStructure: isInternalStructureActive,
        showQuantumFan: showQuantumSimulation,
        showMarketDna,
        showLiquidityHeatmap,
        horizonCandles,
        volumeProfile,
      },
      strategyOverlay,
      drawings: drawnElements,
      inProgressDrawing,
    };
  }, [
    livePrice,
    priceDecimals,
    isLight,
    showVisionAtlasLab,
    isOrderBlocksActive,
    isBosActive,
    isChochActive,
    isInternalStructureActive,
    showQuantumSimulation,
    showMarketDna,
    showLiquidityHeatmap,
    horizonCandles,
    volumeProfile,
    strategyOverlay,
    drawnElements,
    inProgressDrawing,
  ]);

  const buildOverlayDataRef = useRef(buildOverlayData);
  buildOverlayDataRef.current = buildOverlayData;

  const syncDataToChart = useCallback(() => {
    const chart = chartRef.current;
    const mainSeries = mainSeriesRef.current;
    const ema20Series = ema20SeriesRef.current;
    const ema50Series = ema50SeriesRef.current;
    const primitive = overlayPrimitiveRef.current;
    if (!chart || !mainSeries) return;

    const norm = normalizedRef.current;
    const { bars, linePoints, times, sourceCandles } = norm;
    if (bars.length === 0) return;

    const closes = sourceCandles.map((c) => c.close);
    const tailLen = bars.length;

    const ema20Arr = isEmaActive
      ? workerEma20Series && workerEma20Series.length === sourceCandles.length
        ? workerEma20Series
        : calculateEMA(closes, 20)
      : [];
    const ema50Arr = isEmaActive
      ? workerEma50Series && workerEma50Series.length === sourceCandles.length
        ? workerEma50Series
        : calculateEMA(closes, Math.min(50, closes.length))
      : [];

    const firstTime = times[0] ?? 0;
    const prevTailTime = times.length >= 2 ? times[times.length - 2] : times[0] ?? 0;
    const sig = `${pair}|${timeframe}|${chartType}|${tailLen}|${firstTime}|${prevTailTime}`;
    const lastIdx = tailLen - 1;
    const lastTime = times[lastIdx];

    if (lastDatasetSigRef.current === sig && lastTime) {
      if (chartType === 'Candles') {
        (mainSeries as ISeriesApi<'Candlestick'>).update(bars[lastIdx]);
      } else {
        (mainSeries as ISeriesApi<'Line'>).update(linePoints[lastIdx]);
      }
      if (isEmaActive && ema20Series && Number.isFinite(ema20Arr[lastIdx])) {
        ema20Series.update({ time: lastTime, value: ema20Arr[lastIdx] });
      }
      if (isEmaActive && ema50Series && Number.isFinite(ema50Arr[lastIdx])) {
        ema50Series.update({ time: lastTime, value: ema50Arr[lastIdx] });
      }
    } else {
      lastDatasetSigRef.current = sig;
      if (chartType === 'Candles') {
        (mainSeries as ISeriesApi<'Candlestick'>).setData(bars);
      } else {
        (mainSeries as ISeriesApi<'Line'>).setData(linePoints);
      }

      if (ema20Series) {
        const ema20Pts: LineData<Time>[] = [];
        if (isEmaActive) {
          for (let i = 0; i < times.length; i++) {
            const v = ema20Arr[i];
            if (Number.isFinite(v) && v > 0) ema20Pts.push({ time: times[i], value: v });
          }
        }
        ema20Series.setData(ema20Pts);
      }
      if (ema50Series) {
        const ema50Pts: LineData<Time>[] = [];
        if (isEmaActive) {
          for (let i = 0; i < times.length; i++) {
            const v = ema50Arr[i];
            if (Number.isFinite(v) && v > 0) ema50Pts.push({ time: times[i], value: v });
          }
        }
        ema50Series.setData(ema50Pts);
      }

      const rangeSig = `${pair}|${timeframe}|${chartType}`;
      if (lastAppliedRangeSigRef.current !== rangeSig) {
        lastAppliedRangeSigRef.current = rangeSig;
        const fromIdx = Math.max(0, tailLen - 64);
        const toIdx = tailLen + Math.max(8, horizonCandles + 2);
        try {
          chart.timeScale().setVisibleLogicalRange({ from: fromIdx, to: toIdx });
        } catch {}
      }
    }

    const overlayData = buildOverlayDataRef.current();
    if (primitive) {
      primitive.setData(overlayData);
    }

    priceLinesRef.current = syncTradePriceLines(mainSeries, priceLinesRef.current, {
      priceDecimals,
      livePrice: overlayData.livePrice,
      strategyOverlay,
      volumeProfile: volumeProfile
        ? { poc: volumeProfile.poc, vah: volumeProfile.vah, val: volumeProfile.val }
        : undefined,
    });
  }, [
    pair,
    timeframe,
    chartType,
    isEmaActive,
    workerEma20Series,
    workerEma50Series,
    horizonCandles,
    priceDecimals,
    strategyOverlay,
    volumeProfile,
  ]);

  const syncDataRef = useRef(syncDataToChart);
  syncDataRef.current = syncDataToChart;

  // 1. Mount / Re-mount TradingView Lightweight Charts v4.2 instance
  useEffect(() => {
    const container = viewportDivRef.current;
    if (!container) return;

    if (chartRef.current) {
      try {
        chartRef.current.remove();
      } catch {}
      chartRef.current = null;
    }
    mainSeriesRef.current = null;
    ema20SeriesRef.current = null;
    ema50SeriesRef.current = null;
    overlayPrimitiveRef.current = null;
    priceLinesRef.current = [];
    lastDatasetSigRef.current = '';
    lastAppliedRangeSigRef.current = '';

    const initW = Math.max(container.clientWidth, 320);
    const initH = Math.max(container.clientHeight, 300);

    const chart = createChart(container, {
      width: initW,
      height: initH,
      layout: {
        background: {
          type: ColorType.Solid,
          color: isLight ? '#ffffff' : '#090d16',
        },
        textColor: isLight ? '#475569' : '#94a3b8',
        fontFamily: 'JetBrains Mono, monospace',
        fontSize: 10,
      },
      grid: {
        vertLines: {
          color: isLight ? 'rgba(226, 232, 240, 0.75)' : 'rgba(30, 41, 59, 0.45)',
        },
        horzLines: {
          color: isLight ? 'rgba(226, 232, 240, 0.75)' : 'rgba(30, 41, 59, 0.45)',
        },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: isLight ? 'rgba(15, 23, 42, 0.35)' : 'rgba(6, 182, 212, 0.45)',
          labelBackgroundColor: isLight ? '#0f172a' : '#083344',
        },
        horzLine: {
          color: isLight ? 'rgba(15, 23, 42, 0.35)' : 'rgba(6, 182, 212, 0.45)',
          labelBackgroundColor: isLight ? '#0f172a' : '#083344',
        },
      },
      rightPriceScale: {
        borderColor: isLight ? '#cbd5e1' : '#1e293b',
        minimumWidth: 72,
        scaleMargins: { top: 0.12, bottom: 0.12 },
      },
      timeScale: {
        borderColor: isLight ? '#cbd5e1' : '#1e293b',
        timeVisible: true,
        secondsVisible: timeframe === '1m',
        rightOffset: 10,
        barSpacing: 9,
      },
      localization: {
        priceFormatter: (price: number) => price.toFixed(priceDecimals),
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

    const minMove = Number(Math.pow(10, -priceDecimals).toFixed(priceDecimals));
    const autoscaleProvider = (original: () => { priceRange: { minValue: number; maxValue: number } } | null) => {
      const res = original();
      if (manualYBoundsRef.current) {
        return {
          priceRange: {
            minValue: manualYBoundsRef.current.min,
            maxValue: manualYBoundsRef.current.max,
          },
        };
      }
      if (res !== null) {
        lastAutoYBoundsRef.current = {
          min: res.priceRange.minValue,
          max: res.priceRange.maxValue,
        };
      }
      return res;
    };

    const mainSeries =
      chartType === 'Candles'
        ? chart.addCandlestickSeries({
            upColor: '#10b981',
            downColor: '#f43f5e',
            borderUpColor: '#10b981',
            borderDownColor: '#f43f5e',
            wickUpColor: '#10b981',
            wickDownColor: '#f43f5e',
            priceFormat: { type: 'price', precision: priceDecimals, minMove },
            autoscaleInfoProvider: autoscaleProvider,
          })
        : chart.addLineSeries({
            color: '#06b6d4',
            lineWidth: 2,
            priceFormat: { type: 'price', precision: priceDecimals, minMove },
            autoscaleInfoProvider: autoscaleProvider,
          });

    const ema20Series = chart.addLineSeries({
      color: '#3b82f6',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      priceFormat: { type: 'price', precision: priceDecimals, minMove },
    });

    const ema50Series = chart.addLineSeries({
      color: '#f59e0b',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      priceFormat: { type: 'price', precision: priceDecimals, minMove },
    });

    const primitive = new QriOverlaysPrimitive(buildOverlayDataRef.current());
    mainSeries.attachPrimitive(primitive);

    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        setHoveredCandle(null);
        return;
      }
      const norm = normalizedRef.current;
      const tNum = Number(param.time);
      const idx = norm.times.findIndex((t) => Number(t) === tNum);
      if (idx >= 0 && norm.sourceCandles[idx]) {
        setHoveredCandle(norm.sourceCandles[idx]);
      } else {
        setHoveredCandle(null);
      }
    });

    chartRef.current = chart;
    mainSeriesRef.current = mainSeries;
    ema20SeriesRef.current = ema20Series;
    ema50SeriesRef.current = ema50Series;
    overlayPrimitiveRef.current = primitive;

    syncDataRef.current();

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver((entries) => {
            const entry = entries[0];
            if (!entry || !chartRef.current) return;
            const w = Math.max(Math.floor(entry.contentRect.width), 200);
            const h = Math.max(Math.floor(entry.contentRect.height), 200);
            chartRef.current.resize(w, h);
          })
        : null;
    ro?.observe(container);

    return () => {
      ro?.disconnect();
      priceLinesRef.current = [];
      try {
        chart.remove();
      } catch {}
      chartRef.current = null;
      mainSeriesRef.current = null;
      ema20SeriesRef.current = null;
      ema50SeriesRef.current = null;
      overlayPrimitiveRef.current = null;
    };
  }, [isLight, priceDecimals, chartType, isFullscreen, timeframe]);

  // 2. High-Frequency Synchronized Update of Candles, Indicators, Native PriceLines & Primitive Overlays
  useEffect(() => {
    syncDataToChart();
  }, [syncDataToChart, normalized, drawnElements, inProgressDrawing, manualYBounds, buildOverlayData]);

  // Disable chart pan/scale while actively drawing user annotations
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const isPanningTool = activeTool === 'crosshair';
    chart.applyOptions({
      handleScroll: isPanningTool
        ? { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true }
        : false,
      handleScale: isPanningTool
        ? { axisPressedMouseMove: { time: true, price: true }, mouseWheel: true, pinch: true }
        : false,
    });
  }, [activeTool]);

  // Interactive Canvas Drawing Coordinate Conversion bound to Lightweight Charts APIs
  const pixelToChartCoords = (clientX: number, clientY: number) => {
    const chart = chartRef.current;
    const series = mainSeriesRef.current;
    const container = viewportDivRef.current;
    const norm = normalizedRef.current;
    if (!chart || !series || !container || norm.sourceCandles.length === 0) return null;

    const rect = container.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;

    const price = series.coordinateToPrice(py);
    const resolvedPrice =
      price !== null && Number.isFinite(Number(price))
        ? Number(price)
        : lastCandle?.close ?? 0;

    const rawTime = chart.timeScale().coordinateToTime(px);
    let idx = norm.sourceCandles.length - 1;
    let timeSec = Number(norm.times[idx] || Math.floor(Date.now() / 1000));
    if (rawTime !== null) {
      const tVal = Number(rawTime);
      let bestDist = Infinity;
      for (let i = 0; i < norm.times.length; i++) {
        const d = Math.abs(Number(norm.times[i]) - tVal);
        if (d < bestDist) {
          bestDist = d;
          idx = i;
          timeSec = Number(norm.times[i]);
        }
      }
    } else {
      const logical = chart.timeScale().coordinateToLogical(px);
      if (logical !== null) {
        idx = Math.max(0, Math.min(norm.sourceCandles.length - 1, Math.round(Number(logical))));
        timeSec = Number(norm.times[idx] || timeSec);
      }
    }

    return { idx, timeSec, price: resolvedPrice };
  };

  const handleZoomIn = () => {
    const chart = chartRef.current;
    if (!chart) return;
    const range = chart.timeScale().getVisibleLogicalRange();
    if (!range) return;
    const span = Math.max(12, range.to - range.from);
    const nextSpan = Math.max(14, span * 0.78);
    chart.timeScale().setVisibleLogicalRange({
      from: range.to - nextSpan,
      to: range.to,
    });
  };

  const handleZoomOut = () => {
    const chart = chartRef.current;
    if (!chart) return;
    const range = chart.timeScale().getVisibleLogicalRange();
    if (!range) return;
    const span = Math.max(12, range.to - range.from);
    const nextSpan = Math.min(normalizedRef.current.bars.length + 25, span * 1.28);
    chart.timeScale().setVisibleLogicalRange({
      from: range.to - nextSpan,
      to: range.to,
    });
  };

  const handlePanLeft = () => {
    const chart = chartRef.current;
    if (!chart) return;
    const range = chart.timeScale().getVisibleLogicalRange();
    if (!range) return;
    chart.timeScale().setVisibleLogicalRange({
      from: range.from - 8,
      to: range.to - 8,
    });
  };

  const handlePanRight = () => {
    const chart = chartRef.current;
    if (!chart) return;
    const range = chart.timeScale().getVisibleLogicalRange();
    if (!range) return;
    chart.timeScale().setVisibleLogicalRange({
      from: range.from + 8,
      to: range.to + 8,
    });
  };

  const scaleVerticalSpan = useCallback((factor: number) => {
    const base = manualYBoundsRef.current || lastAutoYBoundsRef.current;
    const mid = (base.min + base.max) / 2;
    const curSpan = Math.max(base.max - base.min, mid * 0.0002);
    const nextHalf = Math.max(mid * 0.0001, Math.min(mid * 2.5, (curSpan * factor) / 2));
    const nextBounds = { min: mid - nextHalf, max: mid + nextHalf };
    manualYBoundsRef.current = nextBounds;
    setManualYBounds(nextBounds);
    setYAxisMode('MANUAL');
    chartRef.current?.priceScale('right').applyOptions({ autoScale: true });
    chartRef.current?.timeScale().applyOptions({});
  }, []);

  const handleResetYAxis = useCallback(() => {
    manualYBoundsRef.current = null;
    setManualYBounds(null);
    setYAxisMode('AUTO');
    chartRef.current?.priceScale('right').applyOptions({ autoScale: true });
  }, []);

  const handleFitContent = () => {
    handleResetYAxis();
    const chart = chartRef.current;
    if (!chart) return;
    const len = normalizedRef.current.bars.length;
    if (len > 0) {
      try {
        chart.timeScale().setVisibleLogicalRange({
          from: Math.max(0, len - 64),
          to: len + Math.max(8, horizonCandles + 2),
        });
      } catch {
        chart.timeScale().fitContent();
      }
    }
  };

  const clearAllDrawings = () => {
    setDrawnElements([]);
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
      startTimeSec: coords.timeSec,
      startPrice: coords.price,
      endIndex: coords.idx,
      endTimeSec: coords.timeSec,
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
      startTimeSec: drawStart.timeSec,
      startPrice: drawStart.price,
      endIndex: coords.idx,
      endTimeSec: coords.timeSec,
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
        {/* Header Bar: TradingView Lightweight Charts v4.2 Engine & WSS Stream Telemetry */}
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
              <span>TRADINGVIEW LWC v4.2 · NATIVE ISeriesPrimitive</span>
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
                <span>{latencyMs > 0 ? `LIVE STREAMING · WSS ${Math.round(latencyMs)}ms` : 'LIVE STREAMING · SSOT SYNC'}</span>
              </div>
            )}
          </div>
        </div>

        {/* Interruption & Latency Degradation Banner */}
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
                <Minus className="w-3.5 h-3.5 rotate-45" />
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
                  title={(isWorkspaceFullscreen || isFullscreen) ? 'Exit Fullscreen (Esc)' : 'Fullscreen Vision Suite'}
                >
                  {(isWorkspaceFullscreen || isFullscreen) ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                  <span>{(isWorkspaceFullscreen || isFullscreen) ? 'Exit' : 'Full'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Native TradingView Lightweight Charts HTML5 Canvas Container */}
          <div
            ref={viewportDivRef}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onDoubleClick={(e) => {
              const el = viewportDivRef.current;
              if (!el) return;
              const rect = el.getBoundingClientRect();
              if (e.clientX - rect.left >= rect.width - 76) {
                handleResetYAxis();
              } else {
                handleFitContent();
              }
            }}
            className={`w-full flex-1 min-h-0 relative touch-none ${
              activeTool === 'crosshair' ? 'cursor-crosshair' : 'cursor-cell'
            }`}
          />
        </div>
      </div>
    </div>
  );

  if (isFullscreen && typeof document !== 'undefined') {
    return createPortal(chartNode, document.body);
  }
  return chartNode;
};
