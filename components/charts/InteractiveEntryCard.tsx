'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  createChart,
  CrosshairMode,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type LineStyle,
  type Time,
} from 'lightweight-charts';
import {
  ChevronDown,
  ChevronUp,
  Crosshair,
  Layers,
  Lock,
  Radio,
  Unlock,
} from 'lucide-react';
import type { Candle } from '@/lib/types';
import type {
  QriChartJsPluginData,
  VisionStrategyChartOverlayState,
} from '@/lib/chartjs/types';
import type {
  StrategyPatternGeometry,
  VisionStrategySetup,
} from '@/lib/research/VisionStrategiesEngine';
import { VisionErrorBoundary } from '../infinity-vision/VisionErrorBoundary';
import {
  buildSetupPriceLineSpecs,
  normalizeCandlesForLwCharts,
  QriInstitutionalOverlayPrimitive,
  syncNativePriceLines,
} from '@/lib/charts/LightweightChartPrimitives';

export interface InteractiveEntryKnowledgeAttribution {
  convergedBaselineCount: number;
  convergedPdfCount: number;
  baselineRuleIds: string[];
  pdfConceptIds: string[];
  silosAligned?: string[];
  breakevenRatchetActive?: boolean;
  breakevenTriggerPrice?: number;
  invalidationCriteria?: {
    structuralBreach: string;
    momentumOrLiquidityAbort: string;
  };
}

export interface InteractiveEntryCardProps {
  symbol: string;
  timeframe: string;
  direction: 'BUY' | 'SELL';
  grade: string;
  score?: number;
  strategyLabel: string;
  modeBadge?: 'ISOLATED_SINGLE' | 'UNIFIED_COMBINATION' | 'FUSION' | 'SINGLE_STRATEGY';
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  riskReward: number;
  priceDecimals?: number;
  candles?: Candle[];
  liveBid?: number;
  liveAsk?: number;
  factors?: string[];
  rationale?: string;
  geometry?: StrategyPatternGeometry;
  theme?: 'light' | 'dark';
  isLocked?: boolean;
  defaultExpanded?: boolean;
  compact?: boolean;
  knowledgeAttribution?: InteractiveEntryKnowledgeAttribution;
  onLockSetup?: () => void;
  onUnlockSetup?: () => void;
  actionSlot?: React.ReactNode;
}

type MechanicTag = 'FVG' | 'Order Block' | 'Liquidity Sweep' | 'BOS / CHoCH' | 'Supply / Demand' | 'Trendline';

function detectTriggeredMechanics(factors: string[] = [], rationale = '', geometry?: StrategyPatternGeometry): MechanicTag[] {
  const blob = `${factors.join(' ')} ${rationale} ${geometry?.label || ''} ${geometry?.kind || ''}`.toUpperCase();
  const tags = new Set<MechanicTag>();
  if (blob.includes('FVG') || blob.includes('IMBALANCE') || blob.includes('GAP') || blob.includes('VOID')) {
    tags.add('FVG');
  }
  if (blob.includes('OB') || blob.includes('ORDER BLOCK') || blob.includes('MITIGATION') || blob.includes('BREAKER')) {
    tags.add('Order Block');
  }
  if (blob.includes('SWEEP') || blob.includes('STOP') || blob.includes('RAID') || blob.includes('JUDAS') || blob.includes('ERL') || blob.includes('IRL') || blob.includes('SPRING') || blob.includes('UTAD')) {
    tags.add('Liquidity Sweep');
  }
  if (blob.includes('BOS') || blob.includes('CHOCH') || blob.includes('MSS') || blob.includes('SHIFT') || blob.includes('STRUCTURE')) {
    tags.add('BOS / CHoCH');
  }
  if (blob.includes('DEMAND') || blob.includes('SUPPLY') || blob.includes('POI') || blob.includes('WYCKOFF') || blob.includes('POC') || blob.includes('VAL') || blob.includes('VAH')) {
    tags.add('Supply / Demand');
  }
  if (blob.includes('TREND') || blob.includes('QML') || blob.includes('ELLIOTT') || blob.includes('WAVE') || blob.includes('FLAG') || blob.includes('CHANNEL') || tags.size === 0) {
    tags.add('Trendline');
  }
  // Ensure at least core structural layers appear on every setup card
  if (tags.size < 3) {
    tags.add('Order Block');
    tags.add('BOS / CHoCH');
    tags.add('Liquidity Sweep');
  }
  return Array.from(tags);
}

const MiniMechanicsLiveChart: React.FC<{
  symbol: string;
  timeframe: string;
  direction: 'BUY' | 'SELL';
  strategyLabel: string;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  riskReward: number;
  priceDecimals: number;
  initialCandles?: Candle[];
  liveBid?: number;
  liveAsk?: number;
  geometry?: StrategyPatternGeometry;
  mechanics: MechanicTag[];
  theme: 'light' | 'dark';
  focusedLeg: 'OVERVIEW' | 'ENTRY' | 'SL' | 'TP';
}> = ({
  symbol,
  timeframe,
  direction,
  strategyLabel,
  entryPrice,
  stopLoss,
  takeProfit,
  riskReward,
  priceDecimals,
  initialCandles,
  liveBid,
  liveAsk,
  geometry,
  mechanics,
  theme,
  focusedLeg,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick', Time> | null>(null);
  const primitiveRef = useRef<QriInstitutionalOverlayPrimitive | null>(null);
  const priceLineMapRef = useRef<Map<string, IPriceLine>>(new Map());
  const dataSigRef = useRef<string>('');
  const isDisposedRef = useRef<boolean>(false);

  const [fetchedCandles, setFetchedCandles] = useState<Candle[]>(initialCandles || []);
  const [liveSpot, setLiveSpot] = useState<number>(entryPrice);

  useEffect(() => {
    if (initialCandles && initialCandles.length >= 12) {
      setFetchedCandles(initialCandles);
      const lastC = initialCandles[initialCandles.length - 1]?.close;
      if (lastC && Number.isFinite(lastC)) setLiveSpot(lastC);
    }
  }, [initialCandles]);

  // Fetch & continuously refresh live candles anchored to exact signal timeframe
  useEffect(() => {
    let cancelled = false;
    const pullTfTelemetry = async () => {
      try {
        const res = await fetch(
          `/api/research/chart-telemetry?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(timeframe)}`,
          { cache: 'no-store' }
        );
        if (!res.ok || cancelled) return;
        const json = await res.json();
        const bars = json?.telemetry?.recentCandles;
        if (!cancelled && Array.isArray(bars) && bars.length >= 4) {
          setFetchedCandles(bars);
          if (typeof json?.telemetry?.livePrice === 'number' && json.telemetry.livePrice > 0) {
            setLiveSpot(json.telemetry.livePrice);
          }
        }
      } catch {}
    };

    if (!initialCandles || initialCandles.length < 16) {
      void pullTfTelemetry();
    }
    const timer = setInterval(() => {
      void pullTfTelemetry();
    }, 4000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [symbol, timeframe, initialCandles]);

  const normalized = useMemo(() => {
    const src = fetchedCandles.length >= 4 ? fetchedCandles.slice(-72) : [];
    return normalizeCandlesForLwCharts(src);
  }, [fetchedCandles]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const isLight = theme === 'light';
    const minMove = Number(Math.pow(10, -priceDecimals).toFixed(priceDecimals));

    isDisposedRef.current = false;
    let disposed = false;

    const chart = createChart(el, {
      width: Math.max(240, el.clientWidth || 320),
      height: 230,
      layout: {
        background: { color: isLight ? '#f8fafc' : '#060a12' },
        textColor: isLight ? '#475569' : '#94a3b8',
        fontFamily: 'JetBrains Mono, ui-monospace, monospace',
        fontSize: 9,
      },
      grid: {
        vertLines: { color: isLight ? 'rgba(203,213,225,0.4)' : 'rgba(30,41,59,0.4)' },
        horzLines: { color: isLight ? 'rgba(203,213,225,0.4)' : 'rgba(30,41,59,0.4)' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: 'rgba(6, 182, 212, 0.4)', labelBackgroundColor: '#0e7490' },
        horzLine: { color: 'rgba(6, 182, 212, 0.4)', labelBackgroundColor: '#0e7490' },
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
        rightOffset: 6,
        barSpacing: 7,
      },
    });

    const candleSeries = chart.addCandlestickSeries({
      upColor: '#10b981',
      downColor: '#ef4444',
      borderUpColor: '#10b981',
      borderDownColor: '#ef4444',
      wickUpColor: '#10b981',
      wickDownColor: '#ef4444',
      priceFormat: { type: 'price', precision: priceDecimals, minMove },
      autoscaleInfoProvider: (
        original: () => { priceRange: { minValue: number; maxValue: number } } | null
      ) => {
        const base = original();
        const prices = [entryPrice, stopLoss, takeProfit].filter((p) => Number.isFinite(p) && p > 0);
        if (!base || prices.length === 0) return base;
        const lo = Math.min(base.priceRange.minValue, ...prices);
        const hi = Math.max(base.priceRange.maxValue, ...prices);
        const pad = Math.max((hi - lo) * 0.08, lo * 0.0005);
        return {
          priceRange: { minValue: lo - pad, maxValue: hi + pad },
        };
      },
    });

    const primitive = new QriInstitutionalOverlayPrimitive();
    candleSeries.attachPrimitive(primitive);

    chartRef.current = chart;
    seriesRef.current = candleSeries;
    primitiveRef.current = primitive;
    priceLineMapRef.current.clear();
    dataSigRef.current = '';

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver((entries) => {
            if (disposed || isDisposedRef.current) return;
            for (const entry of entries) {
              const { width } = entry.contentRect;
              if (width > 20) {
                try {
                  chart.applyOptions({ width: Math.floor(width), height: 230 });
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
        candleSeries.detachPrimitive(primitive);
      } catch {}
      try {
        chart.remove();
      } catch {}
      el.innerHTML = '';
      chartRef.current = null;
      seriesRef.current = null;
      primitiveRef.current = null;
    };
  }, [theme, priceDecimals, timeframe, entryPrice, stopLoss, takeProfit]);

  useEffect(() => {
    const chart = chartRef.current;
    const series = seriesRef.current;
    const primitive = primitiveRef.current;
    if (isDisposedRef.current || !chart || !series || !primitive || normalized.candles.length < 4) return;

    const firstSec = normalized.times[0] ?? 0;
    const sig = `${symbol}|${timeframe}|${normalized.candles.length}|${firstSec}`;
    try {
      if (dataSigRef.current !== sig) {
        dataSigRef.current = sig;
        series.setData(normalized.candlestickData);
        const len = normalized.candles.length;
        chart.timeScale().setVisibleLogicalRange({
          from: Math.max(0, len - 42),
          to: len + 6,
        });
      } else {
        const lastBar = normalized.candlestickData[normalized.candlestickData.length - 1];
        if (lastBar) series.update(lastBar);
      }
    } catch {
      return;
    }

    const candles = normalized.candles;
    const recentSweepLook = candles.slice(-24);
    const sweepPrice =
      direction === 'BUY'
        ? Math.min(...recentSweepLook.map((c) => c.low))
        : Math.max(...recentSweepLook.map((c) => c.high));

    const synthSetup: VisionStrategySetup = {
      id: `inline_${symbol}_${timeframe}`,
      strategyId: 'fusion',
      strategyLabel,
      direction,
      grade: 'A+',
      score: 90,
      entryPrice,
      stopLoss,
      target1: takeProfit,
      target2: takeProfit,
      riskReward,
      candleIndex: candles.length - 1,
      timestamp: candles[candles.length - 1].timestamp,
      title: strategyLabel,
      rationale: '',
      factors: [],
      geometry,
    };

    const overlayState: VisionStrategyChartOverlayState = {
      enabled: true,
      showEntryZone: mechanics.includes('Liquidity Sweep') || true,
      activeStrategies: ['fusion'],
      unifiedMode: true,
      qualityFilter: 'A+',
      setups: [synthSetup],
      activeEntryZone: {
        id: `ez_inline_${symbol}`,
        category: 'smc_entries',
        categoryLabel: 'Liquidity Sweep Pool',
        direction,
        grade: 'A+',
        confluenceScore: 90,
        entryTrigger: entryPrice,
        tightStopLoss: stopLoss,
        holdTarget1: takeProfit,
        holdTarget2: takeProfit,
        riskReward,
        sweepLevel: sweepPrice,
        structuralAnchorLabel: direction === 'BUY' ? 'SSL Sweep' : 'BSL Sweep',
        sweepDetected: true,
        candleIndex: candles.length - 1,
        timestamp: candles[candles.length - 1].timestamp,
        statusTag: 'ACTIVE_SWEEP',
        rationale: '',
      },
    };

    const qriContext: QriChartJsPluginData = {
      candles,
      symbol,
      timeframe,
      priceDecimals,
      chartType: 'Candles',
      theme,
      livePrice: liveSpot || candles[candles.length - 1].close,
      indicators: { ema20: true, ema50: true },
      visionAtlas: {
        enabled: true,
        showLabZones: mechanics.includes('Supply / Demand') || true,
        showOrderBlocks: mechanics.includes('Order Block') || mechanics.includes('Supply / Demand') || true,
        showBos: mechanics.includes('BOS / CHoCH') || true,
        showChoch: mechanics.includes('BOS / CHoCH') || true,
        showInternalStructure: mechanics.includes('FVG') || true,
        showMarketStructure: mechanics.includes('Trendline') || true,
        showLiquidityHeatmap: true,
      },
      strategyOverlay: overlayState,
    };
    primitive.setData(qriContext);

    const specs = buildSetupPriceLineSpecs({
      strategyOverlay: overlayState,
      showLevels: true,
      liveBid,
      liveAsk,
    }).map((sp) => {
      if (focusedLeg === 'ENTRY' && sp.id === 'strategy_entry') return { ...sp, lineWidth: 3 as const };
      if (focusedLeg === 'SL' && sp.id === 'strategy_invalidation') return { ...sp, lineWidth: 3 as const };
      if (focusedLeg === 'TP' && sp.id === 'strategy_target1') return { ...sp, lineWidth: 3 as const };
      return sp;
    });
    // Also draw subtle Liquidity Sweep IPriceLine
    specs.push({
      id: 'inline_liq_sweep',
      price: sweepPrice,
      title: direction === 'BUY' ? 'SSL SWEEP' : 'BSL SWEEP',
      color: 'rgba(245, 158, 11, 0.78)',
      lineWidth: 1,
      lineStyle: 3 as LineStyle,
    });

    syncNativePriceLines(series as ISeriesApi<any, Time>, priceLineMapRef.current, specs);
  }, [
    normalized,
    symbol,
    timeframe,
    direction,
    strategyLabel,
    entryPrice,
    stopLoss,
    takeProfit,
    riskReward,
    priceDecimals,
    theme,
    liveSpot,
    liveBid,
    liveAsk,
    geometry,
    mechanics,
    focusedLeg,
  ]);

  return (
    <div className="space-y-1.5 pt-2 border-t border-slate-200/80 dark:border-terminal-border/80">
      <div className="flex flex-wrap items-center justify-between gap-1 text-[9.5px] font-mono">
        <div className="flex items-center gap-1 flex-wrap">
          <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 font-bold flex items-center gap-1">
            <Radio className="w-2.5 h-2.5 animate-pulse" />
            <span>{symbol} • {timeframe.toUpperCase()} LIVE</span>
          </span>
          {mechanics.map((m) => (
            <span
              key={m}
              className="px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-300 border border-indigo-500/25 font-semibold"
            >
              {m}
            </span>
          ))}
        </div>
        <span className="text-slate-400">
          {focusedLeg !== 'OVERVIEW' ? `Focus: ${focusedLeg} • ` : ''}
          Drag/Scroll Chart
        </span>
      </div>

      <div
        className={`relative w-full h-[230px] rounded-lg overflow-hidden border ${
          theme === 'light' ? 'border-slate-300 bg-slate-50' : 'border-terminal-border bg-[#060a12]'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {normalized.candles.length < 4 && (
          <div className="absolute inset-0 flex items-center justify-center text-[10px] font-mono text-cyan-400">
            Loading {symbol} {timeframe.toUpperCase()} live mechanics chart...
          </div>
        )}
        <div ref={containerRef} className="w-full h-full" />
      </div>
    </div>
  );
};

export const InteractiveEntryCard: React.FC<InteractiveEntryCardProps> = ({
  symbol,
  timeframe,
  direction,
  grade,
  score,
  strategyLabel,
  modeBadge,
  entryPrice,
  stopLoss,
  takeProfit,
  riskReward,
  priceDecimals = 2,
  candles,
  liveBid,
  liveAsk,
  factors = [],
  rationale,
  geometry,
  theme = 'dark',
  isLocked = false,
  defaultExpanded = false,
  compact = false,
  knowledgeAttribution,
  onLockSetup,
  onUnlockSetup,
  actionSlot,
}) => {
  const [expanded, setExpanded] = useState<boolean>(defaultExpanded);
  const [focusedLeg, setFocusedLeg] = useState<'OVERVIEW' | 'ENTRY' | 'SL' | 'TP'>('OVERVIEW');
  const [fetchedAttribution, setFetchedAttribution] = useState<InteractiveEntryKnowledgeAttribution | null>(null);
  const activeAttribution = knowledgeAttribution || fetchedAttribution;
  const isLight = theme === 'light';
  const mechanics = useMemo(
    () => detectTriggeredMechanics(factors, rationale, geometry),
    [factors, rationale, geometry]
  );

  useEffect(() => {
    if (knowledgeAttribution || !symbol || !Number.isFinite(entryPrice) || entryPrice <= 0) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const atrEst = Math.max(Math.abs(entryPrice - stopLoss) || entryPrice * 0.0025, 1e-6);
      const isUnified =
        !modeBadge || modeBadge === 'UNIFIED_COMBINATION' || modeBadge === 'FUSION';
      fetch('/api/knowledge-gateway', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          action: 'SYNTHESIZE_SIGNAL',
          payload: {
            symbol,
            timeframe: timeframe || '1h',
            mode: isUnified ? 'UNIFIED_COMBINED' : 'SINGLE_STRATEGY_ISOLATION',
            directionHint: direction,
            spotPrice: entryPrice,
            atr: atrEst,
            hasFvg: mechanics.includes('FVG'),
            hasOrderBlock: mechanics.includes('Order Block'),
            hasLiquiditySweep: mechanics.includes('Liquidity Sweep'),
            hasStructureShift: mechanics.includes('BOS / CHoCH'),
            hasSupplyDemandZone: mechanics.includes('Supply / Demand'),
          },
        }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((json) => {
          if (controller.signal.aborted || !json?.success || !json?.data) return;
          const d = json.data;
          setFetchedAttribution({
            convergedBaselineCount: d.attribution?.convergedBaselineCount ?? 0,
            convergedPdfCount: d.attribution?.convergedPdfCount ?? 0,
            baselineRuleIds: Array.isArray(d.attribution?.baselineRuleIds) ? d.attribution.baselineRuleIds : [],
            pdfConceptIds: Array.isArray(d.attribution?.pdfConceptIds) ? d.attribution.pdfConceptIds : [],
            silosAligned: Array.isArray(d.attribution?.silosAligned) ? d.attribution.silosAligned : [],
            breakevenRatchetActive: Boolean(d.breakevenRatchetActive),
            breakevenTriggerPrice: Number(d.breakevenTriggerPrice),
            invalidationCriteria: d.invalidationCriteria,
          });
        })
        .catch(() => {
          // Graceful fallback if offline
        });
    }, 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [knowledgeAttribution, symbol, timeframe, direction, entryPrice, stopLoss, modeBadge, mechanics]);

  const fmt = (v: number) => (Number.isFinite(v) ? v.toFixed(priceDecimals) : '--');
  const dirIsBuy = direction === 'BUY';

  const handleLegClick = (e: React.MouseEvent, leg: 'ENTRY' | 'SL' | 'TP') => {
    e.stopPropagation();
    setFocusedLeg(leg);
    if (!expanded) {
      setExpanded(true);
    } else if (focusedLeg === leg) {
      setFocusedLeg('OVERVIEW');
    }
  };

  return (
    <div
      onClick={() => setExpanded((prev) => !prev)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          setExpanded((prev) => !prev);
        }
      }}
      className={`w-full text-left rounded-xl border font-mono transition-all cursor-pointer ${
        compact ? 'p-2.5 space-y-2' : 'p-3 space-y-2.5'
      } ${
        isLocked
          ? isLight
            ? 'bg-cyan-50/90 border-cyan-500 text-slate-900 shadow-sm'
            : 'bg-cyan-950/25 border-cyan-500/70 text-slate-100 shadow-lg'
          : isLight
            ? 'bg-white border-slate-200 hover:border-cyan-400 text-slate-900 shadow-sm'
            : 'bg-terminal-950/95 border-terminal-border hover:border-cyan-500/60 text-slate-100 shadow-md'
      }`}
    >
      {/* Card Header */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-black border ${
              dirIsBuy
                ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                : 'bg-rose-500/15 text-rose-400 border-rose-500/40'
            }`}
          >
            {symbol} • {direction}
          </span>
          <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-slate-500/15 text-slate-300 border border-slate-500/30">
            {timeframe.toUpperCase()}
          </span>
          <span className="text-[11px] font-bold text-cyan-400 truncate max-w-[200px]">
            {strategyLabel}
          </span>
          {modeBadge && (
            <span
              className={`px-1.5 py-0.2 rounded text-[9px] font-bold border ${
                modeBadge === 'UNIFIED_COMBINATION' || modeBadge === 'FUSION'
                  ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                  : 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
              }`}
            >
              {modeBadge === 'UNIFIED_COMBINATION' || modeBadge === 'FUSION' ? 'UNIFIED 8-STRAT' : 'ISOLATED'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="px-1.5 py-0.5 rounded border text-[9.5px] font-bold bg-emerald-500/15 text-emerald-400 border-emerald-500/40">
            {grade}
            {typeof score === 'number' ? ` (${score})` : ''} • 1:{riskReward}
          </span>
          {isLocked && onUnlockSetup && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onUnlockSetup();
              }}
              className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-400 border border-rose-500/40 text-[9px] font-bold flex items-center gap-0.5 hover:bg-rose-500/25"
              title="Unlock anchored entry"
            >
              <Unlock className="w-2.5 h-2.5" />
              <span>Unlock</span>
            </button>
          )}
          {!isLocked && onLockSetup && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onLockSetup();
              }}
              className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-400 border border-cyan-500/40 text-[9px] font-bold flex items-center gap-0.5 hover:bg-cyan-500/25"
              title="Pin & plot on main chart"
            >
              <Lock className="w-2.5 h-2.5" />
              <span>Plot</span>
            </button>
          )}
          <span className="text-slate-400 flex items-center gap-0.5 text-[9.5px] font-semibold">
            {expanded ? <ChevronUp className="w-3.5 h-3.5 text-cyan-400" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </span>
        </div>
      </div>

      {/* Clickable Trade Credentials (Entry, Stop Loss, Take Profit) */}
      <div className="grid grid-cols-3 gap-1.5 text-[10px]">
        <button
          type="button"
          onClick={(e) => handleLegClick(e, 'ENTRY')}
          className={`p-1.5 rounded-lg border text-left transition-all ${
            expanded && focusedLeg === 'ENTRY'
              ? 'bg-cyan-500/20 border-cyan-400'
              : isLight
                ? 'bg-slate-50 border-slate-200 hover:border-cyan-400'
                : 'bg-terminal-900/90 border-terminal-border hover:border-cyan-500/60'
          }`}
          title="Click to inspect Entry trigger on inline mini live chart"
        >
          <span className="text-[8.5px] text-slate-400 uppercase block flex items-center gap-1">
            <Crosshair className="w-2.5 h-2.5 text-cyan-400" />
            <span>Entry Price</span>
          </span>
          <strong className="text-cyan-400 text-[11px]">{fmt(entryPrice)}</strong>
        </button>

        <button
          type="button"
          onClick={(e) => handleLegClick(e, 'SL')}
          className={`p-1.5 rounded-lg border text-left transition-all ${
            expanded && focusedLeg === 'SL'
              ? 'bg-rose-500/20 border-rose-400'
              : isLight
                ? 'bg-slate-50 border-slate-200 hover:border-rose-400'
                : 'bg-terminal-900/90 border-terminal-border hover:border-rose-500/60'
          }`}
          title="Click to inspect Structural Invalidation SL on inline mini live chart"
        >
          <span className="text-[8.5px] text-rose-400 uppercase block">Stop Loss (SL)</span>
          <strong className="text-rose-400 text-[11px]">{fmt(stopLoss)}</strong>
        </button>

        <button
          type="button"
          onClick={(e) => handleLegClick(e, 'TP')}
          className={`p-1.5 rounded-lg border text-left transition-all ${
            expanded && focusedLeg === 'TP'
              ? 'bg-emerald-500/20 border-emerald-400'
              : isLight
                ? 'bg-slate-50 border-slate-200 hover:border-emerald-400'
                : 'bg-terminal-900/90 border-terminal-border hover:border-emerald-500/60'
          }`}
          title="Click to inspect Single Take Profit Target on inline mini live chart"
        >
          <span className="text-[8.5px] text-emerald-400 uppercase block">Take Profit (TP)</span>
          <strong className="text-emerald-400 text-[11px]">{fmt(takeProfit)}</strong>
        </button>
      </div>

      {/* Factors preview + Expand Hint */}
      {factors.length > 0 && (
        <div className="flex items-center justify-between gap-2 text-[9.5px] text-slate-400 flex-wrap">
          <div className="flex items-center gap-1 flex-wrap">
            <Layers className="w-3 h-3 text-indigo-400 shrink-0" />
            {factors.slice(0, expanded ? 5 : 2).map((f, i) => (
              <span
                key={i}
                className="px-1.5 py-0.2 rounded bg-slate-500/10 border border-slate-500/20 text-slate-300 truncate max-w-[200px]"
              >
                {f}
              </span>
            ))}
          </div>
          {!expanded && (
            <span className="text-[9px] text-cyan-400 font-semibold ml-auto">
              Click to expand live chart ▾
            </span>
          )}
        </div>
      )}

      {/* Knowledge Base Baseline + PDF Attribution Strip */}
      {activeAttribution && (
        <div
          className={`rounded-lg border px-2 py-1.5 text-[9.5px] space-y-1 ${
            isLight
              ? 'bg-indigo-50/80 border-indigo-200 text-slate-800'
              : 'bg-indigo-950/25 border-indigo-500/30 text-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-1">
              <span className="px-1.5 py-0.2 rounded bg-indigo-500/20 border border-indigo-500/40 text-indigo-300 font-bold">
                KB BASELINE: {activeAttribution.convergedBaselineCount}
              </span>
              <span className="px-1.5 py-0.2 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 font-bold">
                PDF CONCEPTS: {activeAttribution.convergedPdfCount}
              </span>
              {activeAttribution.breakevenRatchetActive &&
                Number.isFinite(activeAttribution.breakevenTriggerPrice) && (
                  <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-semibold">
                    1:1 BE Ratchet @ {fmt(activeAttribution.breakevenTriggerPrice as number)}
                  </span>
                )}
            </div>
            {activeAttribution.pdfConceptIds.length > 0 && (
              <span className="text-[9px] text-cyan-300 truncate max-w-[260px]">
                {activeAttribution.pdfConceptIds.slice(0, 2).join(' + ')}
              </span>
            )}
          </div>
          {expanded && activeAttribution.invalidationCriteria && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 border-t border-indigo-500/20 text-[9px]">
              <div className="text-rose-300">
                <strong className="uppercase">1. Structural Breach: </strong>
                <span className="text-slate-300">{activeAttribution.invalidationCriteria.structuralBreach}</span>
              </div>
              <div className="text-amber-300">
                <strong className="uppercase">2. Momentum/Liquidity Abort: </strong>
                <span className="text-slate-300">{activeAttribution.invalidationCriteria.momentumOrLiquidityAbort}</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Expanded In-Place Mini Live Mechanics Chart */}
      {expanded && (
        <div className="space-y-2">
          <VisionErrorBoundary
            title="Entry Mechanics Chart"
            theme={theme}
            resetKey={`${symbol}-${timeframe}-${entryPrice}`}
            compact
          >
            <MiniMechanicsLiveChart
              symbol={symbol}
              timeframe={timeframe}
              direction={direction}
              strategyLabel={strategyLabel}
              entryPrice={entryPrice}
              stopLoss={stopLoss}
              takeProfit={takeProfit}
              riskReward={riskReward}
              priceDecimals={priceDecimals}
              initialCandles={candles}
              liveBid={liveBid}
              liveAsk={liveAsk}
              geometry={geometry}
              mechanics={mechanics}
              theme={theme}
              focusedLeg={focusedLeg}
            />
          </VisionErrorBoundary>
          {rationale && (
            <p className="text-[10px] leading-relaxed text-slate-400 font-sans">
              {rationale}
            </p>
          )}
          {actionSlot && (
            <div onClick={(e) => e.stopPropagation()}>{actionSlot}</div>
          )}
        </div>
      )}

      {!expanded && actionSlot && (
        <div onClick={(e) => e.stopPropagation()}>{actionSlot}</div>
      )}
    </div>
  );
};
