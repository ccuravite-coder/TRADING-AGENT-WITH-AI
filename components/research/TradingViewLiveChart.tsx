/**
 * components/research/TradingViewLiveChart.tsx
 * TradingView Lightweight Charts (v4.2+) Live Chart for AI Multi-Agent Research Engine.
 *
 * Uses native ISeriesPrimitive (`QriOverlaysPrimitive`) and native IPriceLine handles
 * (`syncTradePriceLines`) bound directly to HighFrequencyStreamClient WebSocket ticks
 * so displayed candlesticks and spot prices maintain 1:1 parity with live execution.
 */

'use client';

import React, { useEffect, useRef, useState, memo, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  ColorType,
  CrosshairMode,
  IChartApi,
  IPriceLine,
  ISeriesApi,
  LineData,
  LineStyle,
  Time,
  createChart,
} from 'lightweight-charts';
import {
  BarChart3,
  RefreshCw,
  Maximize2,
  Minimize2,
  Search,
  SlidersHorizontal,
  X,
  Check,
  Radio,
  CandlestickChart,
  Compass,
  Crosshair,
  RotateCcw,
  ZoomIn,
  ZoomOut,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Droplets,
  Dna,
} from 'lucide-react';
import { ChartLiveContext, ResearchReportSnapshot } from '@/lib/research/types';
import { Candle, CurrencyPair } from '@/lib/types';
import { formatAssetPrice, liveChartTelemetryService } from '@/lib/research/LiveChartTelemetryService';
import { calculateBollingerBands, calculateEMA } from '@/lib/indicators';
import { TradePlanOverlayState } from '@/lib/chartjs/types';
import {
  QriOverlaysPrimitive,
  normalizeCandlesForLightweightCharts,
  syncTradePriceLines,
} from '@/lib/lightweight-charts/QriOverlaysPrimitive';
import {
  HighFrequencyStreamClient,
  HighFrequencyTickPacket,
  StreamStatus,
} from '@/lib/streaming/HighFrequencyStreamEngine';
import { QuantumVisionDrawer } from '../infinity-vision/QuantumVisionDrawer';
import { LiquidityHeatmapModal } from '../infinity-vision/LiquidityHeatmapModal';
import { MarketDnaSidebar } from '../infinity-vision/MarketDnaSidebar';
import { VisionAtlasLabSidebar } from '../infinity-vision/VisionAtlasLabSidebar';
import { VisionToolsDropdown } from '../infinity-vision/VisionToolsDropdown';
import {
  EntryZoneCategory,
  EntryZoneSetup,
  evaluateVisionStrategies,
  lockVisionSetup,
  RiskRewardTargetMode,
  SetupQualityFilter,
  StrategyDataScope,
  unlockVisionSetup,
  VisionStrategyId,
} from '@/lib/research/VisionStrategiesEngine';

export interface TradingViewLiveChartProps {
  symbol: string;
  timeframe?: string;
  theme?: 'dark' | 'light';
  height?: number;
  containerIdPrefix?: string;
  allowIndicatorsCustomization?: boolean;
  isMarketFrozen?: boolean;
  tradePlanOverlay?: TradePlanOverlayState;
  activeReport?: ResearchReportSnapshot | null;
  onSymbolChange?: (newSymbol: string, telemetry?: ChartLiveContext) => void;
  onTimeframeChange?: (newTimeframe: string, telemetry?: ChartLiveContext) => void;
  onChartTelemetryUpdate?: (telemetry: ChartLiveContext) => void;
}

export function mapToTradingViewSymbol(symbol: string): string {
  return liveChartTelemetryService.resolveSymbol(symbol).tvSymbol;
}

const AVAILABLE_INDICATORS = [
  { id: 'RSI', label: 'RSI (14)' },
  { id: 'EMA20', label: 'EMA 20' },
  { id: 'EMA50', label: 'EMA 50' },
  { id: 'EMA200', label: 'EMA 200' },
  { id: 'MACD', label: 'MACD (12, 26, 9)' },
  { id: 'BB', label: 'Bollinger Bands (20, 2)' },
  { id: 'STOCH', label: 'Stochastic (14, 3)' },
  { id: 'ATR', label: 'ATR (14)' },
];

const TIMEFRAMES = [
  { id: '1m', label: '1m' },
  { id: '5m', label: '5m' },
  { id: '15m', label: '15m' },
  { id: '30m', label: '30m' },
  { id: '1h', label: '1H' },
  { id: '4h', label: '4H' },
  { id: '1d', label: '1D' },
  { id: '1w', label: '1W' },
];

interface SearchMatch {
  symbol: string;
  tvSymbol: string;
  description: string;
  exchange: string;
  type: string;
  currency: string;
}

export const TradingViewLiveChart: React.FC<TradingViewLiveChartProps> = memo(({
  symbol,
  timeframe = '1h',
  theme = 'dark',
  height = 560,
  allowIndicatorsCustomization = true,
  isMarketFrozen = false,
  tradePlanOverlay,
  activeReport = null,
  onSymbolChange,
  onTimeframeChange,
  onChartTelemetryUpdate,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Line'> | null>(null);
  const ema20SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema50SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema200SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const bbUpperSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const bbLowerSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const overlayPrimitiveRef = useRef<QriOverlaysPrimitive | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const lastDatasetSigRef = useRef<string>('');
  const lastAppliedRangeSigRef = useRef<string>('');

  // Y-Axis Scaling State
  const [yAxisMode, setYAxisMode] = useState<'AUTO' | 'MANUAL'>('AUTO');
  const [manualYBounds, setManualYBounds] = useState<{ min: number; max: number } | null>(null);
  const manualYBoundsRef = useRef<{ min: number; max: number } | null>(null);
  const lastAutoYBoundsRef = useRef<{ min: number; max: number }>({ min: 0, max: 100 });

  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [chartType, setChartType] = useState<'Candles' | 'Line'>('Candles');
  const [enableVisionAtlasPlugin, setEnableVisionAtlasPlugin] = useState<boolean>(true);
  const [enableTradePlanPlugin, setEnableTradePlanPlugin] = useState<boolean>(true);

  // Integrated Vision Atlas synchronized drawers inside Research Engine Chart
  const [showQuantumDrawer, setShowQuantumDrawer] = useState<boolean>(false);
  const [showLiquidityModal, setShowLiquidityModal] = useState<boolean>(false);
  const [activeVisionPanel, setActiveVisionPanel] = useState<'none' | 'lab' | 'dna'>('none');
  const [quantumHorizon, setQuantumHorizon] = useState<number>(6);
  const [activeStrategies, setActiveStrategies] = useState<VisionStrategyId[]>(['ict']);
  const [unifiedStrategyMode, setUnifiedStrategyMode] = useState<boolean>(false);
  const [showEntryZoneOverlay, setShowEntryZoneOverlay] = useState<boolean>(true);
  const [qualityFilter, setQualityFilter] = useState<SetupQualityFilter>('A+_A_B');
  const [rrTargetMode, setRrTargetMode] = useState<RiskRewardTargetMode>('STRUCTURAL');
  const [strategyDataScope, setStrategyDataScope] = useState<StrategyDataScope>('LIVE');
  const [activeEntryZoneTab, setActiveEntryZoneTab] = useState<EntryZoneCategory>('daily_sweep');
  const [selectedEntryZoneId, setSelectedEntryZoneId] = useState<string | null>(null);

  const [activeIndicators, setActiveIndicators] = useState<string[]>([
    'RSI',
    'EMA20',
    'EMA50',
    'EMA200',
    'MACD',
    'BB',
    'ATR',
  ]);
  const [showIndicatorsMenu, setShowIndicatorsMenu] = useState<boolean>(false);
  const [showSymbolSearch, setShowSymbolSearch] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<SearchMatch[]>([]);
  const [isSearching, setIsSearching] = useState<boolean>(false);

  // High-Frequency Stream Telemetry State
  const [telemetry, setTelemetry] = useState<ChartLiveContext | null>(null);
  const telemetryRef = useRef<ChartLiveContext | null>(null);
  const [streamStatus, setStreamStatus] = useState<StreamStatus>('CONNECTING');
  const [streamLatencyMs, setStreamLatencyMs] = useState<number>(8);
  const [hoveredOhlc, setHoveredOhlc] = useState<{ o: number; h: number; l: number; c: number } | null>(null);

  const resolved = liveChartTelemetryService.resolveSymbol(symbol);
  const canonicalSymbol = resolved.symbol;
  const tvSymbol = resolved.tvSymbol;
  const priceDecimals =
    resolved.assetClass === 'FOREX' && !canonicalSymbol.includes('JPY')
      ? 5
      : canonicalSymbol.includes('JPY') || canonicalSymbol.includes('XAG')
      ? 3
      : 2;

  useEffect(() => {
    manualYBoundsRef.current = null;
    setManualYBounds(null);
    setYAxisMode('AUTO');
    lastDatasetSigRef.current = '';
    lastAppliedRangeSigRef.current = '';
  }, [canonicalSymbol, timeframe]);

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

  const visionCandles: Candle[] = useMemo(() => {
    const raw = (telemetry?.recentCandles || []).map((c) => ({
      time: c.time,
      timestamp: c.timestamp,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: c.volume,
    }));
    const spot = telemetry?.livePrice;
    if (spot && Number.isFinite(spot) && spot > 0 && raw.length > 0) {
      const copy = [...raw];
      const tail = copy[copy.length - 1];
      copy[copy.length - 1] = {
        ...tail,
        close: spot,
        high: Math.max(tail.high, spot),
        low: Math.min(tail.low, spot),
      };
      return copy;
    }
    return raw;
  }, [telemetry?.recentCandles, telemetry?.livePrice]);

  const normalized = useMemo(
    () => normalizeCandlesForLightweightCharts(visionCandles),
    [visionCandles]
  );

  const normalizedRef = useRef(normalized);
  normalizedRef.current = normalized;

  const strategySummary = useMemo(() => {
    const slice = visionCandles.slice(-90);
    return evaluateVisionStrategies({
      candles: slice,
      symbol: canonicalSymbol,
      timeframe: strategyDataScope === 'HISTORICAL_60D' ? '1d' : timeframe,
      priceDecimals,
      activeStrategies,
      qualityFilter,
      unifiedMode: unifiedStrategyMode,
      rrTargetMode,
      dataScope: strategyDataScope,
    });
  }, [
    visionCandles,
    canonicalSymbol,
    timeframe,
    priceDecimals,
    activeStrategies,
    qualityFilter,
    unifiedStrategyMode,
    rrTargetMode,
    strategyDataScope,
  ]);

  const activeEntryZoneSetup: EntryZoneSetup | null = useMemo(() => {
    const list = strategySummary.entryZonesByCategory?.[activeEntryZoneTab] || [];
    if (selectedEntryZoneId) {
      const exact = Object.values(strategySummary.entryZonesByCategory || {})
        .flat()
        .find((ez) => ez.id === selectedEntryZoneId);
      if (exact) return exact;
    }
    return list[0] || null;
  }, [strategySummary.entryZonesByCategory, activeEntryZoneTab, selectedEntryZoneId]);

  const handleToggleStrategy = useCallback(
    (id: VisionStrategyId) => {
      if (unifiedStrategyMode) {
        setUnifiedStrategyMode(false);
        setActiveStrategies([id]);
        setShowEntryZoneOverlay(true);
        return;
      }
      setActiveStrategies((prev) => {
        if (prev.includes(id)) return prev.filter((item) => item !== id);
        setShowEntryZoneOverlay(true);
        return [id];
      });
    },
    [unifiedStrategyMode]
  );

  const handleHideAllStrategies = useCallback(() => {
    setUnifiedStrategyMode(false);
    setActiveStrategies([]);
  }, []);

  const strategyOverlayState = useMemo(
    () => ({
      enabled: unifiedStrategyMode || activeStrategies.length > 0 || Boolean(showEntryZoneOverlay && activeEntryZoneSetup),
      showEntryZone: showEntryZoneOverlay,
      activeStrategies,
      unifiedMode: unifiedStrategyMode,
      qualityFilter,
      setups: strategySummary.filteredSetups,
      activeEntryZone: activeEntryZoneSetup,
    }),
    [unifiedStrategyMode, activeStrategies, showEntryZoneOverlay, qualityFilter, strategySummary.filteredSetups, activeEntryZoneSetup]
  );

  const lastPropagatedTsRef = useRef<number>(0);

  const convertPacketToContext = useCallback(
    (pkt: HighFrequencyTickPacket): ChartLiveContext => ({
      symbol: pkt.symbol,
      tvSymbol: pkt.tvSymbol,
      name: resolved.name,
      timeframe: pkt.timeframe,
      livePrice: pkt.livePrice,
      open: pkt.open,
      high: pkt.high,
      low: pkt.low,
      close: pkt.close,
      prevClose: pkt.prevClose,
      volume: pkt.volume,
      changePercent: pkt.changePercent,
      currency: pkt.currency,
      activeIndicators,
      indicatorReadings: pkt.indicatorReadings,
      recentCandles: pkt.candles,
      priceScale: pkt.priceScale,
      source: 'CHART_WIDGET_EVENT',
      timestamp: pkt.timestamp,
    }),
    [activeIndicators, resolved.name]
  );

  useEffect(() => {
    HighFrequencyStreamClient.setGlobalFrozen(Boolean(isMarketFrozen));
  }, [isMarketFrozen]);

  // 1. Subscribe to HighFrequencyStreamClient (WebSocket / High-Freq SSE)
  useEffect(() => {
    const client = HighFrequencyStreamClient.getInstance(canonicalSymbol, timeframe);

    const unsubStatus = client.subscribeStatus((st, _transport, lat) => {
      setStreamStatus(st);
      setStreamLatencyMs(lat);
    });

    const unsubTicks = client.subscribeTicks((pkt) => {
      setStreamLatencyMs(pkt.latencyMs);
      const ctx = convertPacketToContext(pkt);
      telemetryRef.current = ctx;
      setTelemetry(ctx);

      const now = Date.now();
      if (pkt.type === 'SNAPSHOT' || now - lastPropagatedTsRef.current > 1500) {
        lastPropagatedTsRef.current = now;
        onChartTelemetryUpdate?.(ctx);
      }
    });

    return () => {
      unsubStatus();
      unsubTicks();
    };
  }, [canonicalSymbol, timeframe, convertPacketToContext, onChartTelemetryUpdate]);

  // 2. Symbol Search API query when search dropdown is open
  useEffect(() => {
    if (!showSymbolSearch) return;
    let cancelled = false;
    setIsSearching(true);
    const timeoutId = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/research/chart-telemetry?action=search&q=${encodeURIComponent(searchQuery)}`,
          { cache: 'no-store' }
        );
        if (!cancelled && res.ok) {
          const data = await res.json();
          setSearchResults(data?.results || []);
        }
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 150);

    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [searchQuery, showSymbolSearch]);

  useEffect(() => {
    if (showSymbolSearch) {
      setTimeout(() => searchInputRef.current?.focus(), 40);
    }
  }, [showSymbolSearch]);

  const syncDataToChart = useCallback(() => {
    const chart = chartRef.current;
    const mainSeries = mainSeriesRef.current;
    const norm = normalizedRef.current;
    const currentTelemetry = telemetryRef.current;
    if (!chart || !mainSeries || !currentTelemetry || norm.bars.length === 0) return;

    const { bars, linePoints, times, sourceCandles } = norm;
    const closes = sourceCandles.map((c) => c.close);
    const tailLen = bars.length;

    const showEma20 = activeIndicators.includes('EMA20');
    const showEma50 = activeIndicators.includes('EMA50');
    const showEma200 = activeIndicators.includes('EMA200');
    const showBb = activeIndicators.includes('BB');

    const ema20Arr = showEma20 ? calculateEMA(closes, 20) : [];
    const ema50Arr = showEma50 ? calculateEMA(closes, Math.min(50, closes.length)) : [];
    const ema200Arr = showEma200 ? calculateEMA(closes, Math.min(200, closes.length)) : [];
    const bbObj = showBb ? calculateBollingerBands(closes, 20, 2) : null;

    const firstTime = times[0] ?? 0;
    const prevTailTime = times.length >= 2 ? times[times.length - 2] : times[0] ?? 0;
    const sig = `${canonicalSymbol}|${timeframe}|${chartType}|${tailLen}|${firstTime}|${prevTailTime}`;
    const lastIdx = tailLen - 1;
    const lastTime = times[lastIdx];

    if (lastDatasetSigRef.current === sig && lastTime) {
      if (chartType === 'Candles') {
        (mainSeries as ISeriesApi<'Candlestick'>).update(bars[lastIdx]);
      } else {
        (mainSeries as ISeriesApi<'Line'>).update(linePoints[lastIdx]);
      }
      if (showEma20 && ema20SeriesRef.current && Number.isFinite(ema20Arr[lastIdx])) {
        ema20SeriesRef.current.update({ time: lastTime, value: ema20Arr[lastIdx] });
      }
      if (showEma50 && ema50SeriesRef.current && Number.isFinite(ema50Arr[lastIdx])) {
        ema50SeriesRef.current.update({ time: lastTime, value: ema50Arr[lastIdx] });
      }
      if (showEma200 && ema200SeriesRef.current && Number.isFinite(ema200Arr[lastIdx])) {
        ema200SeriesRef.current.update({ time: lastTime, value: ema200Arr[lastIdx] });
      }
      if (showBb && bbObj && bbUpperSeriesRef.current && bbLowerSeriesRef.current) {
        const u = bbObj.upper[lastIdx];
        const l = bbObj.lower[lastIdx];
        if (Number.isFinite(u) && u > 0) bbUpperSeriesRef.current.update({ time: lastTime, value: u });
        if (Number.isFinite(l) && l > 0) bbLowerSeriesRef.current.update({ time: lastTime, value: l });
      }
    } else {
      lastDatasetSigRef.current = sig;
      if (chartType === 'Candles') {
        (mainSeries as ISeriesApi<'Candlestick'>).setData(bars);
      } else {
        (mainSeries as ISeriesApi<'Line'>).setData(linePoints);
      }

      const toLineData = (arr: number[], active: boolean): LineData<Time>[] => {
        if (!active) return [];
        const pts: LineData<Time>[] = [];
        for (let i = 0; i < times.length; i++) {
          const v = arr[i];
          if (Number.isFinite(v) && v > 0) pts.push({ time: times[i], value: v });
        }
        return pts;
      };

      ema20SeriesRef.current?.setData(toLineData(ema20Arr, showEma20));
      ema50SeriesRef.current?.setData(toLineData(ema50Arr, showEma50));
      ema200SeriesRef.current?.setData(toLineData(ema200Arr, showEma200));
      bbUpperSeriesRef.current?.setData(toLineData(bbObj?.upper || [], showBb));
      bbLowerSeriesRef.current?.setData(toLineData(bbObj?.lower || [], showBb));

      const rangeSig = `${canonicalSymbol}|${timeframe}|${chartType}`;
      if (lastAppliedRangeSigRef.current !== rangeSig) {
        lastAppliedRangeSigRef.current = rangeSig;
        try {
          chart.timeScale().setVisibleLogicalRange({
            from: Math.max(0, tailLen - 60),
            to: tailLen + Math.max(8, quantumHorizon + 2),
          });
        } catch {}
      }
    }

    const vp = strategySummary.aPlusIndex?.volumeProfile
      ? {
          poc: strategySummary.aPlusIndex.volumeProfile.poc,
          vah: strategySummary.aPlusIndex.volumeProfile.vah,
          val: strategySummary.aPlusIndex.volumeProfile.val,
          anchoredVwap: strategySummary.aPlusIndex.volumeProfile.anchoredVwap,
        }
      : undefined;

    const showAtlas = enableVisionAtlasPlugin || showQuantumDrawer || showLiquidityModal || activeVisionPanel !== 'none';
    if (overlayPrimitiveRef.current) {
      overlayPrimitiveRef.current.setData({
        candles: sourceCandles,
        candleTimes: times,
        priceDecimals,
        livePrice: currentTelemetry.livePrice,
        theme,
        visionAtlas: {
          enabled: showAtlas,
          showLabZones: enableVisionAtlasPlugin || activeVisionPanel === 'lab',
          showOrderBlocks: enableVisionAtlasPlugin,
          showBos: enableVisionAtlasPlugin,
          showChoch: enableVisionAtlasPlugin,
          showInternalStructure: enableVisionAtlasPlugin,
          showQuantumFan: showQuantumDrawer || enableVisionAtlasPlugin,
          showMarketDna: activeVisionPanel === 'dna' || enableVisionAtlasPlugin,
          showLiquidityHeatmap: showLiquidityModal || enableVisionAtlasPlugin,
          horizonCandles: quantumHorizon,
          volumeProfile: vp,
        },
        strategyOverlay: strategyOverlayState,
        tradePlan: enableTradePlanPlugin ? tradePlanOverlay : { enabled: false },
      });
    }

    priceLinesRef.current = syncTradePriceLines(mainSeries, priceLinesRef.current, {
      priceDecimals,
      livePrice: currentTelemetry.livePrice,
      strategyOverlay: strategyOverlayState,
      tradePlan: enableTradePlanPlugin ? tradePlanOverlay : undefined,
      volumeProfile: vp ? { poc: vp.poc, vah: vp.vah, val: vp.val } : undefined,
    });
  }, [
    canonicalSymbol,
    timeframe,
    chartType,
    activeIndicators,
    quantumHorizon,
    enableVisionAtlasPlugin,
    showQuantumDrawer,
    showLiquidityModal,
    activeVisionPanel,
    strategyOverlayState,
    enableTradePlanPlugin,
    tradePlanOverlay,
    priceDecimals,
    theme,
    strategySummary.aPlusIndex?.volumeProfile,
  ]);

  const syncDataRef = useRef(syncDataToChart);
  syncDataRef.current = syncDataToChart;

  // 3. Mount / Re-mount TradingView Lightweight Charts v4.2 instance
  useEffect(() => {
    const container = viewportRef.current;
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
    ema200SeriesRef.current = null;
    bbUpperSeriesRef.current = null;
    bbLowerSeriesRef.current = null;
    overlayPrimitiveRef.current = null;
    priceLinesRef.current = [];
    lastDatasetSigRef.current = '';
    lastAppliedRangeSigRef.current = '';

    const isLight = theme === 'light';
    const initW = Math.max(container.clientWidth, 320);
    const initH = Math.max(container.clientHeight, 320);

    const chart = createChart(container, {
      width: initW,
      height: initH,
      layout: {
        background: {
          type: ColorType.Solid,
          color: isLight ? '#ffffff' : '#090d16',
        },
        textColor: isLight ? '#334155' : '#94a3b8',
        fontFamily: 'JetBrains Mono, monospace',
        fontSize: 10,
      },
      grid: {
        vertLines: {
          color: isLight ? 'rgba(203, 213, 225, 0.45)' : 'rgba(30, 41, 59, 0.5)',
        },
        horzLines: {
          color: isLight ? 'rgba(203, 213, 225, 0.45)' : 'rgba(30, 41, 59, 0.5)',
        },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: 'rgba(6, 182, 212, 0.45)',
          labelBackgroundColor: '#083344',
        },
        horzLine: {
          color: 'rgba(6, 182, 212, 0.45)',
          labelBackgroundColor: '#083344',
        },
      },
      rightPriceScale: {
        borderColor: isLight ? '#cbd5e1' : '#1e293b',
        minimumWidth: 76,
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
      color: '#38bdf8',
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
    const ema200Series = chart.addLineSeries({
      color: '#a855f7',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      priceFormat: { type: 'price', precision: priceDecimals, minMove },
    });
    const bbUpperSeries = chart.addLineSeries({
      color: 'rgba(148, 163, 184, 0.5)',
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      priceFormat: { type: 'price', precision: priceDecimals, minMove },
    });
    const bbLowerSeries = chart.addLineSeries({
      color: 'rgba(148, 163, 184, 0.5)',
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      priceFormat: { type: 'price', precision: priceDecimals, minMove },
    });

    const primitive = new QriOverlaysPrimitive({
      candles: [],
      candleTimes: [],
      priceDecimals,
      livePrice: 0,
      theme,
    });
    mainSeries.attachPrimitive(primitive);

    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        setHoveredOhlc(null);
        return;
      }
      const norm = normalizedRef.current;
      const tNum = Number(param.time);
      const idx = norm.times.findIndex((t) => Number(t) === tNum);
      if (idx >= 0 && norm.sourceCandles[idx]) {
        const b = norm.sourceCandles[idx];
        setHoveredOhlc({ o: b.open, h: b.high, l: b.low, c: b.close });
      } else {
        setHoveredOhlc(null);
      }
    });

    chartRef.current = chart;
    mainSeriesRef.current = mainSeries;
    ema20SeriesRef.current = ema20Series;
    ema50SeriesRef.current = ema50Series;
    ema200SeriesRef.current = ema200Series;
    bbUpperSeriesRef.current = bbUpperSeries;
    bbLowerSeriesRef.current = bbLowerSeries;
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
      ema200SeriesRef.current = null;
      bbUpperSeriesRef.current = null;
      bbLowerSeriesRef.current = null;
      overlayPrimitiveRef.current = null;
    };
  }, [theme, priceDecimals, chartType, isFullscreen, timeframe]);

  // 4. Synchronize streaming ticks, scale changes & overlays via series.update() / native primitives
  useEffect(() => {
    syncDataToChart();
  }, [telemetry, manualYBounds, normalized, syncDataToChart]);

  const handleSelectInstrument = async (nextSymbolOrQuery: string) => {
    const clean = nextSymbolOrQuery.trim();
    if (!clean) return;
    const nextResolved = liveChartTelemetryService.resolveSymbol(clean);
    setShowSymbolSearch(false);
    setSearchQuery('');
    manualYBoundsRef.current = null;
    setManualYBounds(null);
    setYAxisMode('AUTO');

    onSymbolChange?.(nextResolved.symbol);

    try {
      const res = await fetch(
        `/api/research/chart-telemetry?symbol=${encodeURIComponent(nextResolved.symbol)}&timeframe=${encodeURIComponent(timeframe)}&indicators=${encodeURIComponent(activeIndicators.join(','))}`,
        { cache: 'no-store' }
      );
      if (res.ok) {
        const data = await res.json();
        if (data?.telemetry) {
          telemetryRef.current = data.telemetry;
          setTelemetry(data.telemetry);
          onChartTelemetryUpdate?.(data.telemetry);
          onSymbolChange?.(nextResolved.symbol, data.telemetry);
        }
      }
    } catch {}
  };

  const handleSelectTimeframe = async (nextTf: string) => {
    manualYBoundsRef.current = null;
    setManualYBounds(null);
    setYAxisMode('AUTO');
    onTimeframeChange?.(nextTf);
    try {
      const res = await fetch(
        `/api/research/chart-telemetry?symbol=${encodeURIComponent(canonicalSymbol)}&timeframe=${encodeURIComponent(nextTf)}&indicators=${encodeURIComponent(activeIndicators.join(','))}`,
        { cache: 'no-store' }
      );
      if (res.ok) {
        const data = await res.json();
        if (data?.telemetry) {
          telemetryRef.current = data.telemetry;
          setTelemetry(data.telemetry);
          onChartTelemetryUpdate?.(data.telemetry);
          onTimeframeChange?.(nextTf, data.telemetry);
        }
      }
    } catch {}
  };

  const toggleIndicator = (id: string) => {
    setActiveIndicators((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const formatVal = (v?: number) => {
    if (v === undefined || !Number.isFinite(v)) return '--';
    return formatAssetPrice(v, resolved.assetClass, canonicalSymbol);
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

  const handleZoomIn = () => {
    const chart = chartRef.current;
    if (!chart) return;
    const range = chart.timeScale().getVisibleLogicalRange();
    if (!range) return;
    const nextSpan = Math.max(14, (range.to - range.from) * 0.78);
    chart.timeScale().setVisibleLogicalRange({ from: range.to - nextSpan, to: range.to });
  };

  const handleZoomOut = () => {
    const chart = chartRef.current;
    if (!chart) return;
    const range = chart.timeScale().getVisibleLogicalRange();
    if (!range) return;
    const nextSpan = Math.min(normalizedRef.current.bars.length + 25, (range.to - range.from) * 1.28);
    chart.timeScale().setVisibleLogicalRange({ from: range.to - nextSpan, to: range.to });
  };

  const handlePanLeft = () => {
    const chart = chartRef.current;
    if (!chart) return;
    const range = chart.timeScale().getVisibleLogicalRange();
    if (!range) return;
    chart.timeScale().setVisibleLogicalRange({ from: range.from - 8, to: range.to - 8 });
  };

  const handlePanRight = () => {
    const chart = chartRef.current;
    if (!chart) return;
    const range = chart.timeScale().getVisibleLogicalRange();
    if (!range) return;
    chart.timeScale().setVisibleLogicalRange({ from: range.from + 8, to: range.to + 8 });
  };

  const handleAutoFit = () => {
    handleResetYAxis();
    const chart = chartRef.current;
    if (!chart) return;
    const len = normalizedRef.current.bars.length;
    if (len > 0) {
      try {
        chart.timeScale().setVisibleLogicalRange({
          from: Math.max(0, len - 60),
          to: len + Math.max(8, quantumHorizon + 2),
        });
      } catch {
        chart.timeScale().fitContent();
      }
    }
  };

  const chartNode = (
    <div
      style={isFullscreen ? { width: '100vw', height: '100dvh' } : { minHeight: Math.min(height, 420) }}
      className={`${
        isFullscreen
          ? 'fixed inset-0 z-[9999] w-screen h-[100dvh] p-1.5 sm:p-4 bg-terminal-950 flex flex-col overflow-hidden'
          : 'relative w-full h-full flex flex-col'
      } transition-colors`}
    >
      <div className={`relative w-full h-full flex-1 min-h-0 flex flex-col rounded-xl ${isFullscreen ? 'overflow-hidden' : 'overflow-visible'} border border-terminal-border bg-terminal-950 shadow-2xl`}>
        {/* 1. TradingView Lightweight Charts Control Toolbar + Integrated Vision Atlas Tools */}
        <div className="relative z-30 flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-2 bg-terminal-900 border-b border-terminal-border text-xs font-mono shrink-0 rounded-t-xl">
          <div className="flex items-center gap-1.5 flex-wrap">
            {/* Interactive Symbol Search */}
            <button
              type="button"
              onClick={() => setShowSymbolSearch(!showSymbolSearch)}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-terminal-950 hover:bg-terminal-800 border border-cyan-500/40 text-white font-bold transition-colors shadow-sm"
              title="Search any instrument (automatically syncs Lightweight Charts stream, Research Engine & Chat Room)"
            >
              <Search className="w-3.5 h-3.5 text-cyan-400" />
              <span>{canonicalSymbol}</span>
              <span className="text-[10px] text-cyan-300 font-normal hidden sm:inline">({tvSymbol})</span>
            </button>

            {/* Timeframe Pills */}
            <div className="flex items-center bg-terminal-950 rounded-lg border border-terminal-border p-0.5 overflow-x-auto max-w-full">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => handleSelectTimeframe(tf.id)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition-colors ${
                    timeframe.toLowerCase() === tf.id
                      ? 'bg-cyan-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tf.label}
                </button>
              ))}
            </div>

            {/* Editable Indicators Library */}
            {allowIndicatorsCustomization && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowIndicatorsMenu(!showIndicatorsMenu)}
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-semibold transition-colors ${
                    showIndicatorsMenu
                      ? 'bg-indigo-600/30 border-indigo-400 text-indigo-200'
                      : 'bg-terminal-950 hover:bg-terminal-800 border-terminal-border text-slate-300'
                  }`}
                >
                  <SlidersHorizontal className="w-3 h-3 text-cyan-400" />
                  <span>Indicators ({activeIndicators.length})</span>
                </button>

                {showIndicatorsMenu && (
                  <div className="absolute left-0 top-full mt-1.5 z-40 w-60 max-w-[calc(100vw-2rem)] bg-terminal-900 border border-terminal-border rounded-xl shadow-2xl p-2 space-y-1">
                    <div className="flex items-center justify-between px-2 py-1 border-b border-terminal-border/70 text-[10px] text-slate-400">
                      <span>LWC INDICATORS</span>
                      <button
                        type="button"
                        onClick={() => setShowIndicatorsMenu(false)}
                        className="text-slate-400 hover:text-white"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                    {AVAILABLE_INDICATORS.map((ind) => {
                      const isOn = activeIndicators.includes(ind.id);
                      return (
                        <button
                          key={ind.id}
                          type="button"
                          onClick={() => toggleIndicator(ind.id)}
                          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded text-[11px] transition-colors ${
                            isOn
                              ? 'bg-cyan-950/60 text-cyan-300 border border-cyan-500/30'
                              : 'text-slate-400 hover:bg-terminal-800 hover:text-slate-200'
                          }`}
                        >
                          <span>{ind.label}</span>
                          {isOn && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Synchronized Vision Atlas Tool Suite */}
            <VisionToolsDropdown
              theme={theme}
              activeStrategies={activeStrategies}
              unifiedMode={unifiedStrategyMode}
              showEntryZone={showEntryZoneOverlay}
              qualityFilter={qualityFilter}
              summary={strategySummary}
              onToggleStrategy={handleToggleStrategy}
              onHideAllStrategies={handleHideAllStrategies}
              onToggleUnifiedMode={(enabled) => {
                setUnifiedStrategyMode(enabled);
                if (enabled) setShowEntryZoneOverlay(true);
              }}
              onToggleEntryZone={setShowEntryZoneOverlay}
              onChangeQualityFilter={setQualityFilter}
              onSelectSetup={(setup) => {
                lockVisionSetup(canonicalSymbol, setup);
                setShowEntryZoneOverlay(true);
              }}
              onUnlockSetup={(strategyId) => {
                unlockVisionSetup(canonicalSymbol, strategyId);
              }}
              rrTargetMode={rrTargetMode}
              onChangeRrMode={setRrTargetMode}
              strategyDataScope={strategyDataScope}
              onChangeDataScope={setStrategyDataScope}
              activeEntryZoneTab={activeEntryZoneTab}
              onChangeEntryZoneTab={(tab) => {
                setActiveEntryZoneTab(tab);
                setSelectedEntryZoneId(null);
              }}
              activeEntryZoneId={activeEntryZoneSetup?.id || null}
              onSelectEntryZone={(ez) => {
                setActiveEntryZoneTab(ez.category);
                setSelectedEntryZoneId(ez.id);
                setShowEntryZoneOverlay(true);
              }}
            />

            <button
              type="button"
              onClick={() => setEnableVisionAtlasPlugin(!enableVisionAtlasPlugin)}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors ${
                enableVisionAtlasPlugin
                  ? 'bg-purple-600/25 border-purple-500/50 text-purple-300'
                  : 'bg-terminal-950 border-terminal-border text-slate-400 hover:text-slate-200'
              }`}
              title="Toggle Vision Atlas Chart Overlays"
            >
              <Compass className="w-3 h-3" />
              <span>Atlas</span>
            </button>

            <button
              type="button"
              onClick={() => setShowQuantumDrawer((p) => !p)}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors ${
                showQuantumDrawer
                  ? 'bg-cyan-600/25 border-cyan-400 text-cyan-200'
                  : 'bg-terminal-950 border-terminal-border text-slate-400 hover:text-slate-200'
              }`}
              title="Open Quantum Vision Monte Carlo Drawer"
            >
              <Sparkles className="w-3 h-3" />
              <span>Quantum</span>
            </button>

            <button
              type="button"
              onClick={() => setShowLiquidityModal((p) => !p)}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors ${
                showLiquidityModal
                  ? 'bg-blue-600/25 border-blue-400 text-blue-200'
                  : 'bg-terminal-950 border-terminal-border text-slate-400 hover:text-slate-200'
              }`}
              title="Open Live Liquidity Heatmap"
            >
              <Droplets className="w-3 h-3" />
              <span>Liquidity</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveVisionPanel((p) => (p === 'lab' ? 'none' : 'lab'))}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors ${
                activeVisionPanel === 'lab'
                  ? 'bg-amber-600/25 border-amber-400 text-amber-200'
                  : 'bg-terminal-950 border-terminal-border text-slate-400 hover:text-slate-200'
              }`}
              title="Open Docked Vision Atlas Lab"
            >
              <Compass className="w-3 h-3" />
              <span>Lab</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveVisionPanel((p) => (p === 'dna' ? 'none' : 'dna'))}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors ${
                activeVisionPanel === 'dna'
                  ? 'bg-pink-600/25 border-pink-400 text-pink-200'
                  : 'bg-terminal-950 border-terminal-border text-slate-400 hover:text-slate-200'
              }`}
              title="Open Docked Market DNA Analyzer"
            >
              <Dna className="w-3 h-3" />
              <span>DNA</span>
            </button>

            <button
              type="button"
              onClick={() => setEnableTradePlanPlugin(!enableTradePlanPlugin)}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-bold transition-colors ${
                enableTradePlanPlugin
                  ? 'bg-emerald-600/20 border-emerald-500/40 text-emerald-300'
                  : 'bg-terminal-950 border-terminal-border text-slate-400 hover:text-slate-200'
              }`}
              title="Overlay AI Single-Point Entry Trigger, Stop Loss & Target via Native IPriceLine"
            >
              <Crosshair className="w-3 h-3" />
              <span>Levels</span>
            </button>
          </div>

          <div className="flex items-center gap-1 flex-wrap">
            {/* Candles / Line Switch */}
            <button
              type="button"
              onClick={() => setChartType(chartType === 'Candles' ? 'Line' : 'Candles')}
              className="px-2 py-1 rounded bg-terminal-950 hover:bg-terminal-800 border border-terminal-border text-[10px] text-slate-300 flex items-center gap-1"
              title="Toggle Candles / Line rendering"
            >
              {chartType === 'Candles' ? (
                <>
                  <CandlestickChart className="w-3 h-3 text-emerald-400" />
                  <span className="hidden md:inline">Candles</span>
                </>
              ) : (
                <>
                  <BarChart3 className="w-3 h-3 text-cyan-400" />
                  <span className="hidden md:inline">Line</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handlePanLeft}
              className="p-1 rounded bg-terminal-800 hover:bg-terminal-700 text-slate-300 hover:text-white transition-colors"
              title="Pan Left"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handlePanRight}
              className="p-1 rounded bg-terminal-800 hover:bg-terminal-700 text-slate-300 hover:text-white transition-colors"
              title="Pan Right to Live"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleZoomIn}
              className="p-1 rounded bg-terminal-800 hover:bg-terminal-700 text-slate-300 hover:text-white transition-colors"
              title="Zoom In (Bars)"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleZoomOut}
              className="p-1 rounded bg-terminal-800 hover:bg-terminal-700 text-slate-300 hover:text-white transition-colors"
              title="Zoom Out (Bars)"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => scaleVerticalSpan(0.8)}
              className="px-1.5 py-1 rounded bg-terminal-800 hover:bg-terminal-700 text-cyan-300 text-[10px] font-bold transition-colors"
              title="Expand Vertical Price Scale (Zoom Y In)"
            >
              Y+
            </button>
            <button
              type="button"
              onClick={() => scaleVerticalSpan(1.25)}
              className="px-1.5 py-1 rounded bg-terminal-800 hover:bg-terminal-700 text-cyan-300 text-[10px] font-bold transition-colors"
              title="Compress Vertical Price Scale to view distant targets (Zoom Y Out)"
            >
              Y-
            </button>
            <button
              type="button"
              onClick={handleResetYAxis}
              className={`px-1.5 py-1 rounded text-[10px] font-bold border transition-colors ${
                yAxisMode === 'MANUAL'
                  ? 'bg-amber-500/20 border-amber-500/40 text-amber-300 hover:bg-amber-500/30'
                  : 'bg-terminal-950 border-terminal-border text-slate-400 hover:text-white'
              }`}
              title="Toggle/Reset Auto Vertical Price Scaling (Double-click Y-axis)"
            >
              {yAxisMode === 'MANUAL' ? 'Y:FREE ↺' : 'Y:AUTO'}
            </button>

            <button
              type="button"
              onClick={handleAutoFit}
              className="p-1 rounded bg-terminal-800 hover:bg-terminal-700 text-slate-300 hover:text-white transition-colors"
              title="Auto-Fit X & Y Scale"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setIsFullscreen((prev) => !prev)}
              className={`px-2 py-1 rounded border transition-colors flex items-center gap-1 text-[10px] font-bold ${
                isFullscreen
                  ? 'bg-rose-600/25 hover:bg-rose-600/40 border-rose-500/60 text-rose-200'
                  : 'bg-cyan-600/20 hover:bg-cyan-600/35 border-cyan-500/40 text-cyan-300 hover:text-white'
              }`}
              title={isFullscreen ? 'Exit Fullscreen (Esc)' : 'Enter Fullscreen Mode'}
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              <span>{isFullscreen ? 'Exit Full' : 'Full'}</span>
            </button>
          </div>
        </div>

        {/* 2. High-Frequency WebSocket Stream & Live OHLCV Strip */}
        <div className="px-3 py-1 bg-terminal-950/95 border-b border-terminal-border/80 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono shrink-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="flex items-center gap-1 text-emerald-400 font-bold">
              <Radio className="w-3 h-3 animate-pulse" />
              <span>{telemetry ? formatVal(hoveredOhlc?.c ?? telemetry.livePrice) : '...'}</span>
            </span>
            {telemetry && (
              <>
                <span className={`font-bold ${telemetry.changePercent >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  ({telemetry.changePercent >= 0 ? '+' : ''}{telemetry.changePercent}%)
                </span>
                <span className="text-slate-500">O:<span className="text-slate-300">{formatVal(hoveredOhlc?.o ?? telemetry.open)}</span></span>
                <span className="text-slate-500">H:<span className="text-emerald-300">{formatVal(hoveredOhlc?.h ?? telemetry.high)}</span></span>
                <span className="text-slate-500">L:<span className="text-rose-300">{formatVal(hoveredOhlc?.l ?? telemetry.low)}</span></span>
                <span className="text-slate-500">C:<span className="text-white">{formatVal(hoveredOhlc?.c ?? telemetry.close)}</span></span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap text-slate-400">
            {telemetry?.indicatorReadings.rsi14 !== undefined && (
              <span>RSI: <strong className="text-cyan-300">{telemetry.indicatorReadings.rsi14}</strong></span>
            )}
            {telemetry?.indicatorReadings.ema20 !== undefined && (
              <span>EMA20: <strong className="text-slate-200">{formatVal(telemetry.indicatorReadings.ema20)}</strong></span>
            )}
            {telemetry?.indicatorReadings.atr14 !== undefined && (
              <span>ATR: <strong className="text-amber-300">{formatVal(telemetry.indicatorReadings.atr14)}</strong></span>
            )}
            <span className="hidden md:inline text-[9px] text-cyan-400/80">
              Drag chart (X/Y) • Drag price axis to scale
            </span>
            <span className={`px-1.5 py-0.2 rounded border ${
              streamStatus === 'RECONNECTING' || streamStatus === 'DEGRADED'
                ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
            }`}>
              LWC v4.2 • {streamStatus === 'LIVE_WS' ? 'WS' : 'STREAM'} {streamLatencyMs}ms
            </span>
          </div>
        </div>

        {/* 3. Symbol Search Dropdown */}
        {showSymbolSearch && (
          <div className="absolute top-11 left-3 z-50 w-80 sm:w-96 max-w-[calc(100vw-1.5rem)] bg-terminal-900 border border-cyan-500/40 rounded-xl shadow-2xl overflow-hidden font-mono text-xs">
            <div className="p-2.5 border-b border-terminal-border flex items-center gap-2 bg-terminal-950">
              <Search className="w-4 h-4 text-cyan-400 shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    if (searchResults.length > 0 && searchQuery.trim()) {
                      handleSelectInstrument(searchResults[0].symbol);
                    } else if (searchQuery.trim()) {
                      handleSelectInstrument(searchQuery);
                    }
                  } else if (e.key === 'Escape') {
                    setShowSymbolSearch(false);
                  }
                }}
                placeholder="Search ticker or name (e.g. NVDA, XAU/USD, EUR/USD)..."
                className="flex-1 bg-transparent text-white text-xs focus:outline-none placeholder:text-slate-500"
              />
              {isSearching && <RefreshCw className="w-3.5 h-3.5 text-cyan-400 animate-spin" />}
              <button
                type="button"
                onClick={() => setShowSymbolSearch(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-64 overflow-y-auto divide-y divide-terminal-border/40 custom-scrollbar">
              {searchResults.map((item) => (
                <button
                  key={item.tvSymbol}
                  type="button"
                  onClick={() => handleSelectInstrument(item.symbol)}
                  className="w-full px-3 py-2 flex items-center justify-between hover:bg-terminal-800 text-left transition-colors"
                >
                  <div>
                    <div className="font-bold text-white flex items-center gap-1.5">
                      <span>{item.symbol}</span>
                      <span className="text-[10px] text-cyan-400 font-normal">{item.tvSymbol}</span>
                    </div>
                    <div className="text-[10px] text-slate-400 truncate max-w-[210px]">{item.description}</div>
                  </div>
                  <span className="px-1.5 py-0.5 rounded bg-terminal-950 border border-terminal-border text-[9px] text-slate-300 uppercase">
                    {item.exchange}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 4. Native TradingView Lightweight Charts Viewport + Integrated Drawers */}
        <div className="relative flex-1 min-h-0 flex overflow-hidden bg-terminal-950">
          <QuantumVisionDrawer
            isOpen={showQuantumDrawer}
            onClose={() => setShowQuantumDrawer(false)}
            horizonCandles={quantumHorizon}
            onChangeHorizon={setQuantumHorizon}
            theme={theme}
            pair={canonicalSymbol as CurrencyPair}
            timeframe={timeframe}
            livePrice={telemetry?.livePrice}
            candles={visionCandles}
            report={activeReport}
          />

          <LiquidityHeatmapModal
            isOpen={showLiquidityModal}
            onClose={() => setShowLiquidityModal(false)}
            pair={canonicalSymbol as CurrencyPair}
            timeframe={timeframe}
            theme={theme}
            livePrice={telemetry?.livePrice}
            candles={visionCandles}
            report={activeReport}
          />

          <div
            ref={viewportRef}
            onDoubleClick={(e) => {
              const el = viewportRef.current;
              if (!el) return;
              const rect = el.getBoundingClientRect();
              if (e.clientX - rect.left >= rect.width - 80) {
                handleResetYAxis();
              } else {
                handleAutoFit();
              }
            }}
            className="relative flex-1 min-w-0 min-h-0 bg-terminal-950 select-none touch-none cursor-crosshair"
          >
            {!telemetry && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-terminal-950/90 text-cyan-400 font-mono text-xs gap-2">
                <RefreshCw className="w-5 h-5 animate-spin" />
                <span>INITIALIZING LIGHTWEIGHT CHARTS STREAM ({canonicalSymbol})...</span>
              </div>
            )}
          </div>

          {activeVisionPanel !== 'none' && (
            <div className="w-64 sm:w-72 md:w-[300px] shrink-0 border-l border-terminal-border bg-terminal-950 flex flex-col min-h-0">
              {activeVisionPanel === 'lab' ? (
                <VisionAtlasLabSidebar
                  pair={canonicalSymbol as CurrencyPair}
                  timeframe={timeframe}
                  theme={theme}
                  livePrice={telemetry?.livePrice}
                  candles={visionCandles}
                  report={activeReport}
                  onSimulate={() => setShowQuantumDrawer(true)}
                />
              ) : (
                <MarketDnaSidebar
                  pair={canonicalSymbol as CurrencyPair}
                  timeframe={timeframe}
                  theme={theme}
                  livePrice={telemetry?.livePrice}
                  candles={visionCandles}
                  report={activeReport}
                  onToggleChartMode={setChartType}
                />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (isFullscreen && typeof document !== 'undefined') {
    return createPortal(chartNode, document.body);
  }
  return chartNode;
});

TradingViewLiveChart.displayName = 'TradingViewLiveChart';

export const ChartJsResearchChart = TradingViewLiveChart;
