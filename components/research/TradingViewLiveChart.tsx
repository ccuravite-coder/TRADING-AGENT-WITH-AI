/**
 * components/research/TradingViewLiveChart.tsx
 * TradingView Lightweight Charts (v4.2+) Live Engine for the AI Multi-Agent Trading Research Engine.
 *
 * Streams live ECN spot prices from HighFrequencyStreamClient, renders native ISeriesPrimitive
 * Supply/Demand, Order Blocks, FVGs, AMT Value Area, Quantum probability fan, and native IPriceLine
 * Entry / Structural Invalidation (SL) / Target badges with zero drift across zoom/pan/timeframe switches.
 */

'use client';

import React, { useEffect, useRef, useState, memo, useCallback, useMemo } from 'react';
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
import type { QriChartJsPluginData, TradePlanOverlayState } from '@/lib/chartjs/types';
import {
  buildSetupPriceLineSpecs,
  normalizeCandlesForLwCharts,
  QriInstitutionalOverlayPrimitive,
  syncNativePriceLines,
} from '@/lib/charts/LightweightChartPrimitives';
import {
  HighFrequencyStreamClient,
  HighFrequencyTickPacket,
  StreamStatus,
} from '@/lib/streaming/HighFrequencyStreamEngine';
import { QuantumVisionDrawer } from '../infinity-vision/QuantumVisionDrawer';
import { LiquidityHeatmapModal } from '../infinity-vision/LiquidityHeatmapModal';
import { VisionErrorBoundary } from '../infinity-vision/VisionErrorBoundary';
import { MarketDnaSidebar } from '../infinity-vision/MarketDnaSidebar';
import { VisionAtlasLabSidebar } from '../infinity-vision/VisionAtlasLabSidebar';
import { VisionToolsDropdown } from '../infinity-vision/VisionToolsDropdown';
import { IndicatorEngineDropdown } from '../infinity-vision/IndicatorEngineDropdown';
import {
  DEFAULT_INDICATOR_STRATEGIES,
  evaluateIndicatorEngine,
  lockIndicatorSignal,
  unlockIndicatorSignal,
  type IndicatorCategoryId,
  type IndicatorStrategyConfig,
} from '@/lib/indicators/IndicatorEngine';
import {
  DEFAULT_INSTITUTIONAL_PINE_SCRIPTS,
  type PineScriptDefinition,
} from '@/lib/indicators/PineScriptRuntime';
import { indicatorPerformanceAuditor } from '@/lib/indicators/IndicatorPerformanceAuditor';
import type { IndicatorEntityId } from '@/lib/indicators/IndicatorKnowledgeBase';
import { useOffMainThreadQuant } from '@/lib/streaming/useOffMainThreadQuant';
import { InteractiveEntryCard } from '../charts/InteractiveEntryCard';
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

export const ChartJsResearchChart: React.FC<TradingViewLiveChartProps> = memo(({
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
  const lwContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<ISeriesApi<'Candlestick', Time> | ISeriesApi<'Line', Time> | null>(null);
  const ema20Ref = useRef<ISeriesApi<'Line', Time> | null>(null);
  const ema50Ref = useRef<ISeriesApi<'Line', Time> | null>(null);
  const ema200Ref = useRef<ISeriesApi<'Line', Time> | null>(null);
  const bbUpperRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const bbLowerRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const primitiveRef = useRef<QriInstitutionalOverlayPrimitive | null>(null);
  const priceLineMapRef = useRef<Map<string, IPriceLine>>(new Map());
  const dataSigRef = useRef<string>('');
  const isDisposedRef = useRef<boolean>(false);

  // MT5 Y-Axis manual scale state
  const [yAxisMode, setYAxisMode] = useState<'AUTO' | 'MANUAL'>('AUTO');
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
  const [qualityFilter, setQualityFilter] = useState<SetupQualityFilter>('A+');
  const [rrTargetMode, setRrTargetMode] = useState<RiskRewardTargetMode>('STRUCTURAL');
  const [strategyDataScope, setStrategyDataScope] = useState<StrategyDataScope>('LIVE');
  const [activeEntryZoneTab, setActiveEntryZoneTab] = useState<EntryZoneCategory>('daily_sweep');
  const [selectedEntryZoneId, setSelectedEntryZoneId] = useState<string | null>(null);

  // Modular Indicator Engine State Mirroring Vision Atlas Lab
  const [activeIndicatorMethodologies, setActiveIndicatorMethodologies] = useState<IndicatorCategoryId[]>([
    'ict_institutional',
    'smc_concepts',
    'amt_vwap',
  ]);
  const [unifiedIndicatorMode, setUnifiedIndicatorMode] = useState<boolean>(false);
  const [indicatorQualityFilter, setIndicatorQualityFilter] = useState<SetupQualityFilter>('A+_A');
  const [enabledIndicators, setEnabledIndicators] = useState<IndicatorEntityId[] | undefined>(undefined);
  const [indicatorStrategies, setIndicatorStrategies] = useState<IndicatorStrategyConfig[]>(
    DEFAULT_INDICATOR_STRATEGIES
  );
  const [indicatorPineScripts, setIndicatorPineScripts] = useState<PineScriptDefinition[]>(
    DEFAULT_INSTITUTIONAL_PINE_SCRIPTS
  );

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

  useEffect(() => {
    manualYBoundsRef.current = null;
    setYAxisMode('AUTO');
    dataSigRef.current = '';
  }, [symbol, timeframe]);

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

  const resolved = liveChartTelemetryService.resolveSymbol(symbol);
  const canonicalSymbol = resolved.symbol;
  const tvSymbol = resolved.tvSymbol;
  const priceDecimals = resolved.assetClass === 'FOREX' && !canonicalSymbol.includes('JPY')
    ? 5
    : canonicalSymbol.includes('JPY') || canonicalSymbol.includes('XAG')
    ? 3
    : 2;

  const normalizedStream = useMemo(
    () =>
      normalizeCandlesForLwCharts(
        (telemetry?.recentCandles || []).map((c) => ({
          time: c.time,
          timestamp: c.timestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
          volume: c.volume,
        }))
      ),
    [telemetry?.recentCandles]
  );

  const visionCandles: Candle[] = normalizedStream.candles;

  const emptyStrategyFallback = useMemo(
    () =>
      evaluateVisionStrategies({
        candles: [],
        symbol: canonicalSymbol,
        timeframe: strategyDataScope === 'HISTORICAL_60D' ? '1d' : timeframe,
        priceDecimals,
        activeStrategies,
        qualityFilter,
        unifiedMode: unifiedStrategyMode,
        rrTargetMode,
        dataScope: strategyDataScope,
      }),
    [canonicalSymbol, timeframe, priceDecimals, activeStrategies, qualityFilter, unifiedStrategyMode, rrTargetMode, strategyDataScope]
  );

  const visionTail = visionCandles[visionCandles.length - 1];
  const visionImmediateSig = `${canonicalSymbol}|${timeframe}|${strategyDataScope}|${unifiedStrategyMode}|${activeStrategies.join(',')}|${qualityFilter}|${rrTargetMode}`;
  const visionSig = `${visionImmediateSig}|${visionCandles.length}|${visionTail?.timestamp || 0}|${visionTail?.close || 0}`;

  const { data: strategySummary } = useOffMainThreadQuant({
    signature: visionSig,
    immediateSignature: visionImmediateSig,
    fallback: emptyStrategyFallback,
    debounceMs: 120,
    compute: () =>
      evaluateVisionStrategies({
        candles: visionCandles.slice(-120),
        symbol: canonicalSymbol,
        timeframe: strategyDataScope === 'HISTORICAL_60D' ? '1d' : timeframe,
        priceDecimals,
        activeStrategies,
        qualityFilter,
        unifiedMode: unifiedStrategyMode,
        rrTargetMode,
        dataScope: strategyDataScope,
      }),
  });

  const emptyIndicatorFallback = useMemo(
    () =>
      evaluateIndicatorEngine({
        activeMethodologies: activeIndicatorMethodologies,
        enabledIndicators,
        unifiedMode: unifiedIndicatorMode,
        qualityFilter: indicatorQualityFilter,
        candles: [],
        symbol: canonicalSymbol,
        timeframe: strategyDataScope === 'HISTORICAL_60D' ? '1d' : timeframe,
        strategies: indicatorStrategies,
        pineScripts: indicatorPineScripts,
      }),
    [activeIndicatorMethodologies, enabledIndicators, unifiedIndicatorMode, indicatorQualityFilter, canonicalSymbol, strategyDataScope, timeframe, indicatorStrategies, indicatorPineScripts]
  );

  const indicatorImmediateSig = `${canonicalSymbol}|${timeframe}|${strategyDataScope}|${unifiedIndicatorMode}|${activeIndicatorMethodologies.join(',')}|${(enabledIndicators || []).join(',')}|${indicatorQualityFilter}|${indicatorPineScripts.map((p) => `${p.id}:${p.enabled}`).join(',')}`;
  const indicatorSig = `${indicatorImmediateSig}|${visionCandles.length}|${visionTail?.timestamp || 0}|${visionTail?.close || 0}`;

  const { data: indicatorSummary } = useOffMainThreadQuant({
    signature: indicatorSig,
    immediateSignature: indicatorImmediateSig,
    fallback: emptyIndicatorFallback,
    debounceMs: 140,
    compute: () =>
      evaluateIndicatorEngine({
        activeMethodologies: activeIndicatorMethodologies,
        enabledIndicators,
        unifiedMode: unifiedIndicatorMode,
        qualityFilter: indicatorQualityFilter,
        candles: visionCandles.slice(-120),
        symbol: canonicalSymbol,
        timeframe: strategyDataScope === 'HISTORICAL_60D' ? '1d' : timeframe,
        strategies: indicatorStrategies,
        pineScripts: indicatorPineScripts,
      }),
  });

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
      setTimeout(() => searchInputRef.current?.focus(), 60);
    }
  }, [showSymbolSearch]);

  // 3. Initialize / Re-mount Native Lightweight Charts Instance across theme/chartType/fullscreen swaps
  useEffect(() => {
    const el = lwContainerRef.current;
    if (!el) return;

    isDisposedRef.current = false;
    const isLight = theme === 'light';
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
        vertLines: { color: isLight ? 'rgba(203,213,225,0.4)' : 'rgba(30,41,59,0.5)' },
        horzLines: { color: isLight ? 'rgba(203,213,225,0.4)' : 'rgba(30,41,59,0.5)' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: 'rgba(6, 182, 212, 0.45)', labelBackgroundColor: '#0e7490' },
        horzLine: { color: 'rgba(6, 182, 212, 0.45)', labelBackgroundColor: '#0e7490' },
      },
      rightPriceScale: {
        visible: true,
        borderColor: isLight ? '#cbd5e1' : '#1e293b',
        scaleMargins: { top: 0.14, bottom: 0.14 },
      },
      timeScale: {
        borderColor: isLight ? '#cbd5e1' : '#1e293b',
        timeVisible: true,
        secondsVisible: timeframe === '1m' || timeframe === '5m',
        rightOffset: Math.max(6, quantumHorizon),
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

    const ema20 = chart.addLineSeries({
      color: '#38bdf8',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });
    const ema50 = chart.addLineSeries({
      color: '#f59e0b',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });
    const ema200 = chart.addLineSeries({
      color: '#a855f7',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });
    const bbUpper = chart.addLineSeries({
      color: 'rgba(148, 163, 184, 0.5)',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });
    const bbLower = chart.addLineSeries({
      color: 'rgba(148, 163, 184, 0.5)',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });

    const primitive = new QriInstitutionalOverlayPrimitive();
    mainSeries.attachPrimitive(primitive);

    chartRef.current = chart;
    mainSeriesRef.current = mainSeries;
    ema20Ref.current = ema20;
    ema50Ref.current = ema50;
    ema200Ref.current = ema200;
    bbUpperRef.current = bbUpper;
    bbLowerRef.current = bbLower;
    primitiveRef.current = primitive;
    priceLineMapRef.current.clear();
    dataSigRef.current = '';

    chart.subscribeCrosshairMove((param) => {
      if (!param.point || !param.time) {
        setHoveredOhlc(null);
        return;
      }
      const d = param.seriesData.get(mainSeries) as any;
      if (!d) {
        setHoveredOhlc(null);
        return;
      }
      if (typeof d.open === 'number') {
        setHoveredOhlc({ o: d.open, h: d.high, l: d.low, c: d.close });
      } else if (typeof d.value === 'number') {
        setHoveredOhlc({ o: d.value, h: d.value, l: d.value, c: d.value });
      }
    });

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver((entries) => {
            for (const entry of entries) {
              const { width, height: h } = entry.contentRect;
              if (width > 10 && h > 10) {
                chart.applyOptions({ width: Math.floor(width), height: Math.floor(h) });
              }
            }
          })
        : null;
    ro?.observe(el);

    return () => {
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
      ema20Ref.current = null;
      ema50Ref.current = null;
      ema200Ref.current = null;
      bbUpperRef.current = null;
      bbLowerRef.current = null;
      primitiveRef.current = null;
    };
  }, [theme, priceDecimals, chartType, timeframe, isFullscreen, activeVisionPanel, quantumHorizon]);

  // 4. Synchronize streaming ticks, indicators, native IPriceLine & overlays without recreating chart
  useEffect(() => {
    const chart = chartRef.current;
    const mainSeries = mainSeriesRef.current;
    const primitive = primitiveRef.current;
    const currentTelemetry = telemetry;
    if (isDisposedRef.current || !chart || !mainSeries || !primitive || !currentTelemetry || visionCandles.length === 0) return;

    const firstSec = normalizedStream.times[0] ?? 0;
    const lastSec = normalizedStream.times[normalizedStream.times.length - 1] ?? 0;
    const sig = `${canonicalSymbol}|${timeframe}|${chartType}|${visionCandles.length}|${firstSec}`;
    const prevSig = dataSigRef.current;

    try {
      if (prevSig !== sig) {
        dataSigRef.current = sig;
        if (chartType === 'Line') {
          (mainSeries as ISeriesApi<'Line', Time>).setData(normalizedStream.lineData);
        } else {
          (mainSeries as ISeriesApi<'Candlestick', Time>).setData(normalizedStream.candlestickData);
        }
        const total = visionCandles.length;
        if (total > 8) {
          chart.timeScale().setVisibleLogicalRange({
            from: Math.max(0, total - Math.min(55, total)),
            to: total + Math.max(5, quantumHorizon),
          });
        }
      } else if (lastSec > 0) {
        try {
          if (chartType === 'Line') {
            const pt = normalizedStream.lineData[normalizedStream.lineData.length - 1];
            if (pt) (mainSeries as ISeriesApi<'Line', Time>).update(pt);
          } else {
            const bar = normalizedStream.candlestickData[normalizedStream.candlestickData.length - 1];
            if (bar) (mainSeries as ISeriesApi<'Candlestick', Time>).update(bar);
          }
        } catch {
          if (chartType === 'Line') {
            (mainSeries as ISeriesApi<'Line', Time>).setData(normalizedStream.lineData);
          } else {
            (mainSeries as ISeriesApi<'Candlestick', Time>).setData(normalizedStream.candlestickData);
          }
        }
      }
    } catch {
      return;
    }

    const lo = Math.min(...visionCandles.slice(-60).map((c) => c.low));
    const hi = Math.max(...visionCandles.slice(-60).map((c) => c.high));
    const atrPad = currentTelemetry.priceScale?.atr14 ? currentTelemetry.priceScale.atr14 * 0.6 : 0;
    const pad = Math.max((hi - lo) * 0.14, atrPad, lo * 0.0018);
    lastAutoYBoundsRef.current = { min: lo - pad, max: hi + pad };

    // Native LineSeries indicators
    const closes = visionCandles.map((c) => c.close);
    const toLine = (vals: number[]): LineData<Time>[] =>
      normalizedStream.times
        .map((t, i) => ({ time: t as Time, value: vals[i] }))
        .filter((d) => Number.isFinite(d.value));

    ema20Ref.current?.setData(
      indicatorSummary.canvasOverlays.showEma21
        ? toLine(indicatorSummary.canvasOverlays.ema21Series)
        : activeIndicators.includes('EMA20')
          ? toLine(calculateEMA(closes, 20))
          : []
    );
    ema50Ref.current?.setData(
      indicatorSummary.canvasOverlays.showEma50 || activeIndicators.includes('EMA50')
        ? toLine(calculateEMA(closes, Math.min(50, closes.length)))
        : []
    );
    ema200Ref.current?.setData(
      indicatorSummary.canvasOverlays.showEma200 || activeIndicators.includes('EMA200')
        ? toLine(calculateEMA(closes, Math.min(200, closes.length)))
        : []
    );
    if (activeIndicators.includes('BB')) {
      const bb = calculateBollingerBands(closes, 20, 2);
      bbUpperRef.current?.setData(toLine(bb.upper));
      bbLowerRef.current?.setData(toLine(bb.lower));
    } else {
      bbUpperRef.current?.setData([]);
      bbLowerRef.current?.setData([]);
    }

    const qriContext: QriChartJsPluginData = {
      candles: visionCandles,
      symbol: canonicalSymbol,
      timeframe,
      priceDecimals,
      chartType,
      theme,
      livePrice: currentTelemetry.livePrice,
      indicators: {
        ema20: activeIndicators.includes('EMA20'),
        ema50: activeIndicators.includes('EMA50'),
        ema200: activeIndicators.includes('EMA200'),
        bollingerBands: activeIndicators.includes('BB'),
        rsi14: currentTelemetry.indicatorReadings.rsi14,
        macdHistogram: currentTelemetry.indicatorReadings.macdHistogram,
        atr14: currentTelemetry.indicatorReadings.atr14,
        stochK: currentTelemetry.indicatorReadings.stochK,
        stochD: currentTelemetry.indicatorReadings.stochD,
      },
      visionAtlas: {
        enabled: enableVisionAtlasPlugin || showQuantumDrawer || showLiquidityModal || activeVisionPanel !== 'none',
        showLabZones: enableVisionAtlasPlugin || activeVisionPanel === 'lab',
        showOrderBlocks: enableVisionAtlasPlugin,
        showBos: enableVisionAtlasPlugin,
        showChoch: enableVisionAtlasPlugin,
        showInternalStructure: enableVisionAtlasPlugin,
        showQuantumFan: showQuantumDrawer || enableVisionAtlasPlugin,
        showMarketDna: activeVisionPanel === 'dna' || enableVisionAtlasPlugin,
        showLiquidityHeatmap: showLiquidityModal || enableVisionAtlasPlugin,
        horizonCandles: quantumHorizon,
      },
      strategyOverlay: strategyOverlayState,
      indicatorOverlay: {
        enabled: indicatorSummary.enabled,
        primarySignal: indicatorSummary.primarySignal,
        avwap: indicatorSummary.canvasOverlays.avwapSeries[indicatorSummary.canvasOverlays.avwapSeries.length - 1],
        avwapUpper: indicatorSummary.canvasOverlays.avwapUpper,
        avwapLower: indicatorSummary.canvasOverlays.avwapLower,
        zones: indicatorSummary.canvasOverlays.zones,
      },
      tradePlan: enableTradePlanPlugin ? tradePlanOverlay : undefined,
    };
    primitive.setData(qriContext);

    const priceLineSpecs = buildSetupPriceLineSpecs({
      strategyOverlay: strategyOverlayState,
      indicatorOverlay: {
        enabled: indicatorSummary.enabled,
        primarySignal: indicatorSummary.primarySignal,
      },
      tradePlan: enableTradePlanPlugin ? tradePlanOverlay : undefined,
      showLevels: enableTradePlanPlugin || Boolean(strategyOverlayState.enabled) || indicatorSummary.enabled,
    });
    syncNativePriceLines(mainSeries as ISeriesApi<any, Time>, priceLineMapRef.current, priceLineSpecs);
  }, [
    telemetry,
    visionCandles,
    normalizedStream,
    canonicalSymbol,
    timeframe,
    chartType,
    theme,
    priceDecimals,
    quantumHorizon,
    activeIndicators,
    enableVisionAtlasPlugin,
    showQuantumDrawer,
    showLiquidityModal,
    activeVisionPanel,
    strategyOverlayState,
    indicatorSummary,
    enableTradePlanPlugin,
    tradePlanOverlay,
  ]);

  const handleSelectInstrument = async (nextSymbolOrQuery: string) => {
    const clean = nextSymbolOrQuery.trim();
    if (!clean) return;
    const nextResolved = liveChartTelemetryService.resolveSymbol(clean);
    setShowSymbolSearch(false);
    setSearchQuery('');
    manualYBoundsRef.current = null;
    setYAxisMode('AUTO');
    dataSigRef.current = '';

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
    setYAxisMode('AUTO');
    dataSigRef.current = '';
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

  const handleZoomIn = () => {
    const chart = chartRef.current;
    if (!chart || isDisposedRef.current) return;
    try {
      const rng = chart.timeScale().getVisibleLogicalRange();
      if (!rng) return;
      const span = Math.max(12, (rng.to - rng.from) * 0.78);
      chart.timeScale().setVisibleLogicalRange({ from: rng.to - span, to: rng.to });
    } catch {}
  };

  const handleZoomOut = () => {
    const chart = chartRef.current;
    if (!chart || isDisposedRef.current) return;
    try {
      const rng = chart.timeScale().getVisibleLogicalRange();
      if (!rng) return;
      const span = Math.min(Math.max(180, visionCandles.length + 20), (rng.to - rng.from) * 1.25);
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

  const handleAutoFit = () => {
    if (isDisposedRef.current || !chartRef.current) return;
    manualYBoundsRef.current = null;
    setYAxisMode('AUTO');
    try {
      chartRef.current.priceScale('right').applyOptions({ autoScale: true });
      const total = visionCandles.length;
      if (total > 8) {
        chartRef.current.timeScale().setVisibleLogicalRange({
          from: Math.max(0, total - Math.min(55, total)),
          to: total + Math.max(5, quantumHorizon),
        });
      } else {
        chartRef.current.timeScale().fitContent();
      }
    } catch {}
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
        {/* 1. Lightweight Charts Control Toolbar + Integrated Vision Atlas Tools + MT5 Scale Controls */}
        <div className="relative z-30 flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-2 bg-terminal-900 border-b border-terminal-border text-xs font-mono shrink-0 rounded-t-xl">
          <div className="flex items-center gap-1.5 flex-wrap">
            {/* Interactive Symbol Search */}
            <button
              type="button"
              onClick={() => setShowSymbolSearch(!showSymbolSearch)}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-terminal-950 hover:bg-terminal-800 border border-cyan-500/40 text-white font-bold transition-colors shadow-sm"
              title="Search any instrument (automatically syncs Lightweight Charts ECN stream, Research Engine & Chat Room)"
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
                      <span>LW CHARTS INDICATORS</span>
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
              candles={visionCandles}
              timeframe={strategyDataScope === 'HISTORICAL_60D' ? '1d' : timeframe}
            />

            {/* Standalone Modular Indicator Engine Mirroring Vision Atlas Lab (Side-by-Side) */}
            <IndicatorEngineDropdown
              summary={indicatorSummary}
              candles={visionCandles}
              theme={theme}
              enabledIndicators={enabledIndicators}
              onToggleIndicator={(indId) => {
                setUnifiedIndicatorMode(false);
                setEnabledIndicators((prev) => {
                  const current = prev ?? indicatorSummary.enabledIndicators ?? [];
                  return current.includes(indId)
                    ? current.filter((x) => x !== indId)
                    : [...current, indId];
                });
              }}
              onToggleMethodology={(id) => {
                setEnabledIndicators(undefined);
                if (unifiedIndicatorMode) {
                  setUnifiedIndicatorMode(false);
                  setActiveIndicatorMethodologies([id]);
                  return;
                }
                setActiveIndicatorMethodologies((prev) =>
                  prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                );
              }}
              onHideAllMethodologies={() => {
                setUnifiedIndicatorMode(false);
                setActiveIndicatorMethodologies([]);
                setEnabledIndicators([]);
              }}
              onToggleUnifiedMode={(en) => {
                setUnifiedIndicatorMode(en);
                if (en) setEnabledIndicators(undefined);
              }}
              onChangeQualityFilter={setIndicatorQualityFilter}
              onTogglePineScript={(id) =>
                setIndicatorPineScripts((prev) =>
                  prev.map((p) => (p.id === id ? { ...p, enabled: !p.enabled } : p))
                )
              }
              onUpdateCustomPineCode={(id, sourceCode) =>
                setIndicatorPineScripts((prev) =>
                  prev.map((p) => (p.id === id ? { ...p, sourceCode, enabled: true } : p))
                )
              }
              onLockSignal={(sig) => lockIndicatorSignal(canonicalSymbol, sig)}
              onUnlockSignal={() => unlockIndicatorSignal(canonicalSymbol)}
              onTriggerSecondaryRecalibration={() => {
                indicatorPerformanceAuditor.triggerManualSecondaryRecalibration();
                setIndicatorStrategies((prev) => [...prev]);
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
              title="Overlay AI Single-Point Entry Trigger, Structural Invalidation SL & Target on Chart"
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

            {/* MT5 Y-Axis Price Scale Buttons */}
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
              title="Toggle/Reset Auto Vertical Price Scaling"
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

        {/* 2. High-Frequency ECN Spot Stream & Live OHLCV Strip */}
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
              LW CHARTS v4.2 • {streamStatus === 'LIVE_WS' ? 'WS' : 'ECN'} {streamLatencyMs}ms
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

        {/* Actionable Indicator Engine Trade Credential Card when live confluence matches */}
        {indicatorSummary.enabled && indicatorSummary.primarySignal && (
          <div className="px-3 py-1.5 border-b border-purple-500/35 bg-terminal-950/95 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1 text-[10px] font-mono">
              <span className="font-bold text-purple-300">
                INDICATOR ENGINE CREDENTIAL [{indicatorSummary.primarySignal.calibratedStrategyCode}] • {indicatorSummary.primarySignal.matchedRuleCount}/{indicatorSummary.kbSummary.activeCount} KB • Agents {indicatorSummary.primarySignal.researchVerification.alignedCount}/4 ({indicatorSummary.primarySignal.researchVerification.consensusScore}%)
              </span>
              <span className="text-slate-400">
                2P WR: <strong className="text-emerald-400">{indicatorSummary.primarySignal.pass1WinRatePct}% / {indicatorSummary.primarySignal.pass2WinRatePct}%</strong> • POC {indicatorSummary.quantMetrics.poc.toFixed(indicatorSummary.priceDecimals)}
              </span>
            </div>
            <VisionErrorBoundary
              title="Research Chart Indicator Credential"
              theme={theme}
              resetKey={`${canonicalSymbol}-${timeframe}-${indicatorSummary.primarySignal.id}`}
              compact
            >
              <InteractiveEntryCard
                symbol={canonicalSymbol}
                timeframe={strategyDataScope === 'HISTORICAL_60D' ? '1d' : timeframe}
                direction={indicatorSummary.primarySignal.direction}
                grade={indicatorSummary.primarySignal.grade}
                score={indicatorSummary.primarySignal.confluenceScore}
                strategyLabel={indicatorSummary.primarySignal.strategyLabel}
                modeBadge={indicatorSummary.executionMode === 'UNIFIED_COMBINED' ? 'FUSION' : 'SINGLE_STRATEGY'}
                entryPrice={indicatorSummary.primarySignal.entryPrice}
                stopLoss={indicatorSummary.primarySignal.currentStopLoss}
                takeProfit={indicatorSummary.primarySignal.singleTarget}
                riskReward={indicatorSummary.primarySignal.riskReward}
                priceDecimals={indicatorSummary.priceDecimals}
                candles={visionCandles}
                factors={indicatorSummary.primarySignal.factors}
                rationale={`${indicatorSummary.primarySignal.rationale} Magnet: ${indicatorSummary.primarySignal.liquidityDrawMagnet} • Anchor: ${indicatorSummary.primarySignal.stopAnchorBasis}.`}
                theme={theme}
                isLocked={indicatorSummary.primarySignal.isLocked}
                compact={true}
                onLockSetup={() => lockIndicatorSignal(canonicalSymbol, indicatorSummary.primarySignal!)}
                onUnlockSetup={() => unlockIndicatorSignal(canonicalSymbol)}
              />
            </VisionErrorBoundary>
          </div>
        )}

        {/* 4. Native TradingView Lightweight Charts Canvas Viewport + Integrated Drawers */}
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
            className="relative flex-1 min-w-0 min-h-0 bg-terminal-950 select-none"
          >
            {!telemetry && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-terminal-950/90 text-cyan-400 font-mono text-xs gap-2">
                <RefreshCw className="w-5 h-5 animate-spin" />
                <span>INITIALIZING LIGHTWEIGHT CHARTS ECN STREAM ({canonicalSymbol})...</span>
              </div>
            )}
            <div ref={lwContainerRef} className="w-full h-full" />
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

  const safeNode = (
    <VisionErrorBoundary
      title={`Lightweight Live Chart (${canonicalSymbol})`}
      theme={theme}
      resetKey={`${canonicalSymbol}-${timeframe}-${isFullscreen ? 'fs' : 'inline'}`}
    >
      {chartNode}
    </VisionErrorBoundary>
  );

  if (isFullscreen && typeof document !== 'undefined') {
    return createPortal(safeNode, document.body);
  }
  return safeNode;
});

ChartJsResearchChart.displayName = 'ChartJsResearchChart';

// Export backwards-compatible symbol alias for existing Research Engine imports
export const TradingViewLiveChart = ChartJsResearchChart;
