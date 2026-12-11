/**
 * components/research/TradingViewLiveChart.tsx (Chart.js Migration)
 * Unrestricted Open-Source Chart.js v4 Live Chart with High-Frequency Streaming
 * and Modular Plugin Architecture (Vision Atlas + Technical Indicators + Trade Plan Overlays).
 *
 * Strictly scoped to the AI Multi-Agent Trading Research Engine.
 */

'use client';

import React, { useEffect, useRef, useState, memo, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Chart,
  LineController,
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Tooltip,
  Filler,
} from 'chart.js';
import {
  BarChart3,
  AlertCircle,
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
import { ensureDefaultChartPluginsRegistered } from '@/lib/chartjs/registerDefaultPlugins';
import { chartPluginRegistry } from '@/lib/chartjs/ChartPluginRegistry';
import { QriChartJsPluginData, TradePlanOverlayState } from '@/lib/chartjs/types';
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

Chart.register(
  LineController,
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Tooltip,
  Filler
);
ensureDefaultChartPluginsRegistered();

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
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const chartInstanceRef = useRef<Chart | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // MetaTrader 5 Y-Axis Scaling & 2D Panning State/Refs
  const [yAxisMode, setYAxisMode] = useState<'AUTO' | 'MANUAL'>('AUTO');
  const [manualYBounds, setManualYBounds] = useState<{ min: number; max: number } | null>(null);
  const manualYBoundsRef = useRef<{ min: number; max: number } | null>(null);
  const lastAutoYBoundsRef = useRef<{ min: number; max: number }>({ min: 0, max: 100 });
  const [isHoveringYAxis, setIsHoveringYAxis] = useState<boolean>(false);
  const [interactionKind, setInteractionKind] = useState<'NONE' | 'PAN_2D' | 'SCALE_Y'>('NONE');
  const interactionRef = useRef<{
    kind: 'PAN_2D' | 'SCALE_Y';
    startX: number;
    startY: number;
    initialPanOffset: number;
    initialYMin: number;
    initialYMax: number;
  } | null>(null);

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
  const [visibleCount, setVisibleCount] = useState<number>(55);
  const [panOffset, setPanOffset] = useState<number>(0);
  const [hoveredOhlc, setHoveredOhlc] = useState<{ o: number; h: number; l: number; c: number } | null>(null);

  // Reset horizontal/vertical pan & lock on symbol/timeframe change
  useEffect(() => {
    setPanOffset(0);
    manualYBoundsRef.current = null;
    setManualYBounds(null);
    setYAxisMode('AUTO');
  }, [symbol, timeframe]);

  // Escape-key & body scroll cleanup for fullscreen portal mode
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

  // ResizeObserver keeps Chart.js canvas crisp when container size changes (sidebars / fullscreen / responsive breakpoints)
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      try {
        chartInstanceRef.current?.resize();
      } catch {}
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [isFullscreen, activeVisionPanel]);

  const resolved = liveChartTelemetryService.resolveSymbol(symbol);
  const canonicalSymbol = resolved.symbol;
  const tvSymbol = resolved.tvSymbol;
  const priceDecimals = resolved.assetClass === 'FOREX' && !canonicalSymbol.includes('JPY')
    ? 5
    : canonicalSymbol.includes('JPY') || canonicalSymbol.includes('XAG')
    ? 3
    : 2;

  const researchCandlesVisible = useMemo(
    () =>
      (telemetry?.recentCandles || []).map((c) => ({
        time: c.time,
        timestamp: c.timestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      })),
    [telemetry?.recentCandles]
  );

  const strategySummary = useMemo(() => {
    const startIdx = Math.max(0, researchCandlesVisible.length - visibleCount - panOffset);
    const endIdx = Math.max(10, researchCandlesVisible.length - panOffset);
    const slice = researchCandlesVisible.slice(startIdx, endIdx);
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
  }, [researchCandlesVisible, visibleCount, panOffset, canonicalSymbol, timeframe, priceDecimals, activeStrategies, qualityFilter, unifiedStrategyMode, rrTargetMode, strategyDataScope]);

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

      // Propagate snapshot immediately on initial load/switch, or on meaningful tick cadence (1.5s)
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

  // Synchronizes telemetry, indicators, MT5 Y-axis scale bounds, and plugins onto any active Chart instance
  const syncChartToInstance = useCallback(
    (chart: Chart) => {
      const currentTelemetry = telemetryRef.current;
      if (!currentTelemetry?.recentCandles || currentTelemetry.recentCandles.length === 0) return;

      const allBars = currentTelemetry.recentCandles;
      const totalBars = allBars.length;
      const maxPan = Math.max(0, totalBars - 15);
      const clampedPan = Math.min(panOffset, maxPan);
      const endIdx = Math.max(15, totalBars - clampedPan);
      const startIdx = Math.max(0, endIdx - visibleCount);
      const sliced = allBars.slice(startIdx, endIdx);

      const closes = sliced.map((c) => c.close);
      const timeLabels = sliced.map(
        (c) => c.time || new Date(c.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      );
      const futureSlots = clampedPan === 0 ? Math.min(8, Math.max(5, quantumHorizon)) : 0;
      const labels = [...timeLabels, ...Array(futureSlots).fill('')];

      const ema20Arr = activeIndicators.includes('EMA20') ? calculateEMA(closes, 20) : [];
      const ema50Arr = activeIndicators.includes('EMA50') ? calculateEMA(closes, Math.min(50, closes.length)) : [];
      const ema200Arr = activeIndicators.includes('EMA200') ? calculateEMA(closes, Math.min(200, closes.length)) : [];
      const bbObj = activeIndicators.includes('BB') ? calculateBollingerBands(closes, 20, 2) : null;

      chart.data.labels = labels;
      chart.data.datasets[0].data = closes;
      (chart.data.datasets[0] as any).borderColor = chartType === 'Line' ? '#06b6d4' : 'transparent';
      (chart.data.datasets[0] as any).fill = chartType === 'Line';

      chart.data.datasets[1].data = ema20Arr;
      chart.data.datasets[2].data = ema50Arr;
      chart.data.datasets[3].data = ema200Arr;
      chart.data.datasets[4].data = bbObj ? bbObj.upper : [];
      chart.data.datasets[5].data = bbObj ? bbObj.lower : [];

      const allLows = sliced.map((c) => c.low);
      const allHighs = sliced.map((c) => c.high);
      if (enableTradePlanPlugin && tradePlanOverlay?.enabled && !manualYBoundsRef.current) {
        if (tradePlanOverlay.stopLoss) allLows.push(tradePlanOverlay.stopLoss);
        if (tradePlanOverlay.target1) allHighs.push(tradePlanOverlay.target1);
      }
      const minY = Math.min(...allLows);
      const maxY = Math.max(...allHighs);
      const atrPad = currentTelemetry.priceScale?.atr14 ? currentTelemetry.priceScale.atr14 * 0.6 : 0;
      const pad = Math.max((maxY - minY) * 0.14, atrPad, minY * 0.0018);
      const autoMinY = minY - pad;
      const autoMaxY = maxY + pad;
      lastAutoYBoundsRef.current = { min: autoMinY, max: autoMaxY };

      const activeBounds = manualYBoundsRef.current;
      if (chart.options.scales?.y) {
        chart.options.scales.y.min = activeBounds ? activeBounds.min : autoMinY;
        chart.options.scales.y.max = activeBounds ? activeBounds.max : autoMaxY;
      }

      const qriContext: QriChartJsPluginData = {
        candles: sliced.map((c) => ({
          time: c.time,
          timestamp: c.timestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
          volume: c.volume,
        })),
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
        tradePlan: enableTradePlanPlugin ? tradePlanOverlay : { enabled: false },
      };

      (chart.options.plugins as any).qriContext = qriContext;

      chart.options.onHover = (_evt, elements) => {
        if (elements && elements.length > 0) {
          const idx = elements[0].index;
          const bar = sliced[idx];
          if (bar) {
            setHoveredOhlc({ o: bar.open, h: bar.high, l: bar.low, c: bar.close });
          }
        } else {
          setHoveredOhlc(null);
        }
      };

      chart.update('none');
    },
    [
      visibleCount,
      panOffset,
      quantumHorizon,
      showQuantumDrawer,
      showLiquidityModal,
      activeVisionPanel,
      chartType,
      activeIndicators,
      enableVisionAtlasPlugin,
      enableTradePlanPlugin,
      tradePlanOverlay,
      strategyOverlayState,
      canonicalSymbol,
      timeframe,
      priceDecimals,
      theme,
    ]
  );

  const syncChartRef = useRef(syncChartToInstance);
  syncChartRef.current = syncChartToInstance;

  // 3. Initialize / Re-mount Chart.js Canvas across theme, decimal, and portal fullscreen swaps with ZERO blank frame
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (chartInstanceRef.current) {
      try {
        chartInstanceRef.current.destroy();
      } catch {}
      chartInstanceRef.current = null;
    }

    const isLight = theme === 'light';
    const modularPlugins = chartPluginRegistry.buildChartJsPlugins([
      'qriCandlestick',
      'qriVisionAtlasOverlay',
      'qriTradePlanOverlay',
    ]);

    const chart = new Chart(canvas, {
      type: 'line',
      data: {
        labels: [],
        datasets: [
          {
            label: 'Price',
            data: [],
            borderColor: '#06b6d4',
            backgroundColor: 'rgba(6, 182, 212, 0.08)',
            borderWidth: 1.5,
            pointRadius: 0,
            tension: 0.15,
            fill: false,
          },
          {
            label: 'EMA 20',
            data: [],
            borderColor: '#38bdf8',
            borderWidth: 1.2,
            pointRadius: 0,
            tension: 0.2,
          },
          {
            label: 'EMA 50',
            data: [],
            borderColor: '#f59e0b',
            borderWidth: 1.2,
            pointRadius: 0,
            tension: 0.2,
          },
          {
            label: 'EMA 200',
            data: [],
            borderColor: '#a855f7',
            borderWidth: 1.2,
            borderDash: [4, 2],
            pointRadius: 0,
            tension: 0.2,
          },
          {
            label: 'BB Upper',
            data: [],
            borderColor: 'rgba(148, 163, 184, 0.45)',
            borderWidth: 1,
            borderDash: [3, 3],
            pointRadius: 0,
          },
          {
            label: 'BB Lower',
            data: [],
            borderColor: 'rgba(148, 163, 184, 0.45)',
            borderWidth: 1,
            borderDash: [3, 3],
            pointRadius: 0,
            fill: '-1',
            backgroundColor: 'rgba(56, 189, 248, 0.05)',
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        layout: {
          padding: {
            top: 24,
            right: 20,
            bottom: 16,
            left: 12,
          },
        },
        interaction: {
          mode: 'index',
          intersect: false,
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            enabled: true,
            backgroundColor: 'rgba(9, 13, 22, 0.92)',
            borderColor: 'rgba(6, 182, 212, 0.4)',
            borderWidth: 1,
            titleFont: { family: 'JetBrains Mono, monospace', size: 10 },
            bodyFont: { family: 'JetBrains Mono, monospace', size: 10 },
          },
        } as any,
        scales: {
          x: {
            grid: { color: isLight ? 'rgba(203,213,225,0.4)' : 'rgba(30,41,59,0.5)' },
            ticks: {
              color: isLight ? '#475569' : '#64748b',
              font: { family: 'JetBrains Mono, monospace', size: 9 },
              maxTicksLimit: 8,
              autoSkipPadding: 14,
              maxRotation: 0,
            },
          },
          y: {
            position: 'right',
            afterFit: (axis) => {
              axis.width = Math.max(axis.width, 76);
            },
            grid: { color: isLight ? 'rgba(203,213,225,0.4)' : 'rgba(30,41,59,0.5)' },
            ticks: {
              color: isLight ? '#334155' : '#94a3b8',
              font: { family: 'JetBrains Mono, monospace', size: 10 },
              callback: (value) => Number(value).toFixed(priceDecimals),
            },
          },
        },
      },
      plugins: modularPlugins,
    });

    chartInstanceRef.current = chart;
    // Immediately populate canvas synchronously on mount & fullscreen transition
    syncChartRef.current(chart);
    const rafId = requestAnimationFrame(() => {
      try {
        chart.resize();
        syncChartRef.current(chart);
      } catch {}
    });

    return () => {
      cancelAnimationFrame(rafId);
      try {
        chart.destroy();
      } catch {}
      chartInstanceRef.current = null;
    };
  }, [theme, priceDecimals, isFullscreen]);

  // 4. Synchronize streaming ticks, scale changes & overlays without canvas recreate
  useEffect(() => {
    const chart = chartInstanceRef.current;
    if (!chart) return;
    syncChartToInstance(chart);
  }, [telemetry, manualYBounds, syncChartToInstance]);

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

  const totalCandleCount = telemetry?.recentCandles?.length || 180;
  const maxPanAllowed = Math.max(0, totalCandleCount - 15);

  const scaleVerticalSpan = useCallback((factor: number) => {
    const base = manualYBoundsRef.current || lastAutoYBoundsRef.current;
    const mid = (base.min + base.max) / 2;
    const curSpan = Math.max(base.max - base.min, mid * 0.0002);
    const nextHalf = Math.max(mid * 0.0001, Math.min(mid * 2.5, (curSpan * factor) / 2));
    const nextBounds = { min: mid - nextHalf, max: mid + nextHalf };
    manualYBoundsRef.current = nextBounds;
    setManualYBounds(nextBounds);
    setYAxisMode('MANUAL');
    if (chartInstanceRef.current) {
      syncChartRef.current(chartInstanceRef.current);
    }
  }, []);

  const handleResetYAxis = useCallback(() => {
    manualYBoundsRef.current = null;
    setManualYBounds(null);
    setYAxisMode('AUTO');
    if (chartInstanceRef.current) {
      syncChartRef.current(chartInstanceRef.current);
    }
  }, []);

  const handleZoomIn = () => setVisibleCount((prev) => Math.max(15, prev - 10));
  const handleZoomOut = () => setVisibleCount((prev) => Math.min(Math.max(180, totalCandleCount), prev + 10));
  const handlePanLeft = () => setPanOffset((prev) => Math.min(maxPanAllowed, prev + 8));
  const handlePanRight = () => setPanOffset((prev) => Math.max(0, prev - 8));
  const handleAutoFit = () => {
    setVisibleCount(55);
    setPanOffset(0);
    handleResetYAxis();
  };

  // Native non-passive wheel listener: wheel over Y-axis strip (or Shift+Wheel) scales Y; wheel over plot zooms X
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const canvas = canvasRef.current;
      const chart = chartInstanceRef.current;
      const rect = canvas?.getBoundingClientRect();
      const px = rect ? e.clientX - rect.left : 0;
      const isOverYAxis = Boolean(chart?.chartArea && px >= chart.chartArea.right);

      if (isOverYAxis || e.shiftKey) {
        const factor = e.deltaY > 0 ? 1.15 : 0.87;
        scaleVerticalSpan(factor);
      } else {
        setVisibleCount((prev) => {
          const delta = e.deltaY > 0 ? 10 : -10;
          return Math.min(Math.max(180, totalCandleCount), Math.max(15, prev + delta));
        });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [isFullscreen, totalCandleCount, scaleVerticalSpan]);

  // Global window pointer move/up listeners for smooth MT5 Y-axis drag & 2D canvas panning
  useEffect(() => {
    if (interactionKind === 'NONE') return;

    const handleWindowPointerMove = (e: PointerEvent) => {
      const drag = interactionRef.current;
      const chart = chartInstanceRef.current;
      if (!drag || !chart) return;

      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      const baseSpan = Math.max(drag.initialYMax - drag.initialYMin, Math.abs(drag.initialYMax) * 0.0002);

      if (drag.kind === 'SCALE_Y') {
        const factor = Math.max(0.15, Math.min(8.0, Math.exp(dy * 0.007)));
        const mid = (drag.initialYMin + drag.initialYMax) / 2;
        const nextHalf = (baseSpan * factor) / 2;
        const nextBounds = { min: mid - nextHalf, max: mid + nextHalf };
        manualYBoundsRef.current = nextBounds;
        setManualYBounds(nextBounds);
        setYAxisMode('MANUAL');
        if (chart.options.scales?.y) {
          chart.options.scales.y.min = nextBounds.min;
          chart.options.scales.y.max = nextBounds.max;
          chart.update('none');
        }
        return;
      }

      // Free 2D Panning: X shifts historical candle window, Y shifts vertical price frame
      const plotW = Math.max(80, (chart.chartArea?.right ?? 400) - (chart.chartArea?.left ?? 0));
      const stepPx = Math.max(4, plotW / Math.max(10, visibleCount));
      const barShift = Math.round(dx / stepPx);
      setPanOffset(Math.max(0, Math.min(maxPanAllowed, drag.initialPanOffset + barShift)));

      if (Math.abs(dy) >= 2 || manualYBoundsRef.current !== null) {
        const plotH = Math.max(40, (chart.chartArea?.bottom ?? 300) - (chart.chartArea?.top ?? 0));
        const deltaPrice = (dy / plotH) * baseSpan;
        const nextBounds = {
          min: drag.initialYMin + deltaPrice,
          max: drag.initialYMax + deltaPrice,
        };
        manualYBoundsRef.current = nextBounds;
        setManualYBounds(nextBounds);
        setYAxisMode('MANUAL');
        if (chart.options.scales?.y) {
          chart.options.scales.y.min = nextBounds.min;
          chart.options.scales.y.max = nextBounds.max;
          chart.update('none');
        }
      }
    };

    const handleWindowPointerUp = () => {
      interactionRef.current = null;
      setInteractionKind('NONE');
    };

    window.addEventListener('pointermove', handleWindowPointerMove);
    window.addEventListener('pointerup', handleWindowPointerUp);
    window.addEventListener('pointercancel', handleWindowPointerUp);
    return () => {
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerUp);
      window.removeEventListener('pointercancel', handleWindowPointerUp);
    };
  }, [interactionKind, visibleCount, maxPanAllowed]);

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const canvas = canvasRef.current;
    const chart = chartInstanceRef.current;
    if (!canvas || !chart) return;
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const isOnYAxis = Boolean(chart.chartArea && px >= chart.chartArea.right);

    const activeBounds = manualYBoundsRef.current || lastAutoYBoundsRef.current;
    const kind: 'SCALE_Y' | 'PAN_2D' = isOnYAxis ? 'SCALE_Y' : 'PAN_2D';

    interactionRef.current = {
      kind,
      startX: e.clientX,
      startY: e.clientY,
      initialPanOffset: Math.min(panOffset, maxPanAllowed),
      initialYMin: activeBounds.min,
      initialYMax: activeBounds.max,
    };
    setInteractionKind(kind);
  };

  const handleViewportPointerMoveHover = (e: React.PointerEvent<HTMLDivElement>) => {
    const canvas = canvasRef.current;
    const chart = chartInstanceRef.current;
    if (!canvas || !chart?.chartArea) return;
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    setIsHoveringYAxis(px >= chart.chartArea.right);
  };

  const handleViewportDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const canvas = canvasRef.current;
    const chart = chartInstanceRef.current;
    if (!canvas || !chart?.chartArea) return;
    const rect = canvas.getBoundingClientRect();
    if (e.clientX - rect.left >= chart.chartArea.right) {
      handleResetYAxis();
    } else {
      handleAutoFit();
    }
  };

  const visionCandles: Candle[] = useMemo(
    () =>
      (telemetry?.recentCandles || []).map((c) => ({
        time: c.time,
        timestamp: c.timestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      })),
    [telemetry?.recentCandles]
  );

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
        {/* 1. Unrestricted Chart.js Control Toolbar + Integrated Vision Atlas Tools + MT5 Scale Controls */}
        <div className="relative z-30 flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-2 bg-terminal-900 border-b border-terminal-border text-xs font-mono shrink-0 rounded-t-xl">
          <div className="flex items-center gap-1.5 flex-wrap">
            {/* Interactive Symbol Search */}
            <button
              type="button"
              onClick={() => setShowSymbolSearch(!showSymbolSearch)}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-terminal-950 hover:bg-terminal-800 border border-cyan-500/40 text-white font-bold transition-colors shadow-sm"
              title="Search any instrument (automatically syncs Chart.js stream, Research Engine & Chat Room)"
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
                      <span>CHART.JS INDICATORS</span>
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
              title="Overlay AI Single-Point Entry Trigger, Stop Loss & Targets on Chart.js"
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

            {/* Horizontal & MT5 Vertical Price Scale Controls */}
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
              disabled={panOffset === 0}
              className="p-1 rounded bg-terminal-800 hover:bg-terminal-700 text-slate-300 hover:text-white transition-colors disabled:opacity-40"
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
              CHART.JS • {streamStatus === 'LIVE_WS' ? 'WS' : 'STREAM'} {streamLatencyMs}ms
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

        {/* 4. Unrestricted Open-Source Chart.js Canvas Viewport + MT5 Price Axis + Integrated Drawers */}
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
            onPointerDown={handleViewportPointerDown}
            onPointerMove={handleViewportPointerMoveHover}
            onPointerLeave={() => setIsHoveringYAxis(false)}
            onDoubleClick={handleViewportDoubleClick}
            className={`relative flex-1 min-w-0 min-h-0 bg-terminal-950 px-2 sm:px-3 py-2 select-none touch-none ${
              interactionKind === 'SCALE_Y' || isHoveringYAxis
                ? 'cursor-ns-resize'
                : interactionKind === 'PAN_2D'
                ? 'cursor-grabbing'
                : 'cursor-grab'
            }`}
          >
            {/* Interactive Y-Axis MT5 Visual Rail Indicator */}
            <div
              className={`pointer-events-none absolute top-2 bottom-2 right-2 w-[64px] rounded-r border-l transition-colors ${
                interactionKind === 'SCALE_Y' || isHoveringYAxis
                  ? 'border-cyan-400/60 bg-cyan-500/10'
                  : 'border-slate-700/30 bg-transparent'
              }`}
              title="Drag vertically to scale price axis (MT5 mode)"
            />

            {!telemetry && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-terminal-950/90 text-cyan-400 font-mono text-xs gap-2">
                <RefreshCw className="w-5 h-5 animate-spin" />
                <span>INITIALIZING CHART.JS STREAMING FEED ({canonicalSymbol})...</span>
              </div>
            )}
            <canvas ref={canvasRef} className="w-full h-full block" />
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

ChartJsResearchChart.displayName = 'ChartJsResearchChart';

// Export backwards-compatible symbol alias for existing Research Engine imports
export const TradingViewLiveChart = ChartJsResearchChart;
