'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { CurrencyPair, TimeFrame, Candle } from '@/lib/types';
import { InfinityVisionToolbar, ChartViewMode } from './InfinityVisionToolbar';
import { InfinityVisionOhlcBar } from './InfinityVisionOhlcBar';
import { InfinityVisionChart } from './InfinityVisionChart';
import { VisionErrorBoundary } from './VisionErrorBoundary';
import { QuantumVisionDrawer } from './QuantumVisionDrawer';
import {
  DEFAULT_INDICATOR_STRATEGIES,
  evaluateIndicatorEngine,
  lockIndicatorSignal,
  unlockIndicatorSignal,
  type IndicatorCategoryId,
  type IndicatorSignalPayload,
  type IndicatorStrategyConfig,
} from '@/lib/indicators/IndicatorEngine';
import {
  DEFAULT_INSTITUTIONAL_PINE_SCRIPTS,
  type PineScriptDefinition,
} from '@/lib/indicators/PineScriptRuntime';
import { indicatorPerformanceAuditor } from '@/lib/indicators/IndicatorPerformanceAuditor';
import type { IndicatorEntityId } from '@/lib/indicators/IndicatorKnowledgeBase';
import { LiquidityHeatmapModal } from './LiquidityHeatmapModal';
import { IndicatorsModal } from './IndicatorsModal';
import { ScenariosAndZonesSidebar } from './ScenariosAndZonesSidebar';
import { MarketDnaSidebar } from './MarketDnaSidebar';
import { VisionAtlasLabSidebar } from './VisionAtlasLabSidebar';
import { StructureTimelineBottom } from './StructureTimelineBottom';
import { BASE_PRICES } from '@/lib/marketData';
import { LiveMarketFeedManager } from '@/lib/liveMarketFeed';
import { liveMarketAnchorConstraintEngine } from '@/lib/liveMarketAnchorConstraintEngine';
import { MarketSessionManager } from '@/lib/marketSessionManager';
import { visionSystemLogger } from '@/lib/visionSystemLogger';
import { proximityValidationEngine } from '@/lib/proximityValidationEngine';
import { VisionAtlasWebSocketClient } from '@/lib/visionAtlasWebSocket';
import { StreamWorkerBridge, WorkerStreamSnapshot } from '@/lib/streaming/StreamWorkerBridge';
import { useOffMainThreadQuant } from '@/lib/streaming/useOffMainThreadQuant';
import { ResearchReportSnapshot } from '@/lib/research/types';
import { computeLiveVisionAtlasSnapshot } from '@/lib/research/VisionAtlasLiveAnalytics';
import { BrowserStorageManager } from '@/lib/browserStorage';
import {
  EntryZoneCategory,
  EntryZoneSetup,
  evaluateLiveScenarioProjection,
  evaluateVisionStrategies,
  lockVisionSetup,
  RiskRewardTargetMode,
  ScenarioSimulatorCondition,
  SetupQualityFilter,
  StrategyDataScope,
  unlockVisionSetup,
  VisionStrategyId,
} from '@/lib/research/VisionStrategiesEngine';
import { InteractiveEntryCard } from '@/components/charts/InteractiveEntryCard';

export interface InfinityVisionWorkspaceProps {
  pair: CurrencyPair;
  timeframe: TimeFrame;
  candles?: Candle[];
  onSelectPair?: (p: CurrencyPair) => void;
  onSelectTimeframe?: (tf: TimeFrame) => void;
  onClose?: () => void;
  onSyncToTerminal?: (params: {
    symbol: CurrencyPair;
    direction: 'BUY' | 'SELL';
    entry: number;
    stopLoss: number;
    takeProfit: number;
  }) => void;
  onOpenJournal?: () => void;
  onOpenMatrix?: () => void;
  theme?: 'dark' | 'light';
  onToggleTheme?: () => void;
}

export const InfinityVisionWorkspace: React.FC<InfinityVisionWorkspaceProps> = ({
  pair: initialPair = 'XAU/USD',
  timeframe: initialTf = '15m',
  candles: initialCandles = [],
  onSelectPair,
  onSelectTimeframe,
  onClose,
  onSyncToTerminal,
  onOpenJournal,
  onOpenMatrix,
  theme: propTheme,
  onToggleTheme,
}) => {
  const [selectedPair, setSelectedPair] = useState<CurrencyPair>(initialPair);
  const [selectedTf, setSelectedTf] = useState<TimeFrame>(initialTf);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (propTheme) return propTheme;
    return BrowserStorageManager.loadTheme();
  });

  useEffect(() => {
    if (propTheme && (propTheme === 'light' || propTheme === 'dark')) {
      setTheme(propTheme);
    } else {
      BrowserStorageManager.loadThemeFromCloud().then((cloudTheme) => {
        if (cloudTheme) setTheme(cloudTheme);
      });
    }
  }, [propTheme]);
  const [chartViewMode, setChartViewMode] = useState<ChartViewMode>('Advanced');
  const [chartType, setChartType] = useState<'Candles' | 'Line'>('Candles');
  const [showPatternOnChart, setShowPatternOnChart] = useState<boolean>(true);
  const [isMobileRightSidebarOpen, setIsMobileRightSidebarOpen] = useState<boolean>(false);

  // 🌐 Live WebSocket Feed State (Directly synced with Terminal Engine)
  const [liveCandles, setLiveCandles] = useState<Candle[]>(() => {
    if (initialCandles && initialCandles.length > 0) return initialCandles;
    return LiveMarketFeedManager.getCanonicalCandles(initialPair, initialTf);
  });
  const [livePrice, setLivePrice] = useState<number>(() => {
    return LiveMarketFeedManager.getCanonicalPrice(initialPair) || liveMarketAnchorConstraintEngine.getAuthoritativeSpotPrice(initialPair);
  });
  const [liveBid, setLiveBid] = useState<number>(() => LiveMarketFeedManager.getCanonicalBidAsk(initialPair).bid);
  const [liveAsk, setLiveAsk] = useState<number>(() => LiveMarketFeedManager.getCanonicalBidAsk(initialPair).ask);
  const [workerEma20Series, setWorkerEma20Series] = useState<number[]>([]);
  const [workerEma50Series, setWorkerEma50Series] = useState<number[]>([]);
  const [liveChangePercent, setLiveChangePercent] = useState<number>(-0.06);
  const [liveTimestamp, setLiveTimestamp] = useState<number>(Date.now());
  const [liveLatencyMs, setLiveLatencyMs] = useState<number>(12);
  const [isInterrupted, setIsInterrupted] = useState<boolean>(false);

  // Interactive panels visibility states
  const [isQuantumVisionOpen, setIsQuantumVisionOpen] = useState<boolean>(false);
  const [isMarketDnaOpen, setIsMarketDnaOpen] = useState<boolean>(false);
  const [isVisionAtlasLabOpen, setIsVisionAtlasLabOpen] = useState<boolean>(false);
  const [isLiquidityOpen, setIsLiquidityOpen] = useState<boolean>(false);
  const [isIndicatorsOpen, setIsIndicatorsOpen] = useState<boolean>(false);
  const [activeRightSidebarMode, setActiveRightSidebarMode] = useState<'scenarios' | 'market_dna' | 'vision_atlas'>('scenarios');
  const [horizonCandles, setHorizonCandles] = useState<number>(5);
  const [syncedReport, setSyncedReport] = useState<ResearchReportSnapshot | null>(null);

  // Vision Tools Multi-Framework Strategy State + Unrestricted Workspace Fullscreen
  const [isWorkspaceFullscreen, setIsWorkspaceFullscreen] = useState<boolean>(false);
  const [activeStrategies, setActiveStrategies] = useState<VisionStrategyId[]>(['ict']);
  const [unifiedStrategyMode, setUnifiedStrategyMode] = useState<boolean>(false);
  const [showEntryZoneOverlay, setShowEntryZoneOverlay] = useState<boolean>(true);
  const [qualityFilter, setQualityFilter] = useState<SetupQualityFilter>('A+');
  const [rrTargetMode, setRrTargetMode] = useState<RiskRewardTargetMode>('STRUCTURAL');
  const [strategyDataScope, setStrategyDataScope] = useState<StrategyDataScope>('LIVE');
  const [historicalCandles60d, setHistoricalCandles60d] = useState<Candle[]>([]);
  const [activeEntryZoneTab, setActiveEntryZoneTab] = useState<EntryZoneCategory>('daily_sweep');
  const [selectedEntryZoneId, setSelectedEntryZoneId] = useState<string | null>(null);
  const [activeScenarioCondition, setActiveScenarioCondition] = useState<ScenarioSimulatorCondition | null>(null);
  const mainBodyRef = useRef<HTMLDivElement>(null);
  const lastServerStreamTickRef = useRef<number>(0);
  const [drawerMaxHeight, setDrawerMaxHeight] = useState<number>(480);
  const [workerSnapshot, setWorkerSnapshot] = useState<WorkerStreamSnapshot | null>(null);

  // Modular Indicator Engine State (Mirrors Vision Atlas Lab: Modular Switches + Unified Mode + Quality Filter)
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

  useEffect(() => {
    const el = mainBodyRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let disposed = false;
    const updateH = () => {
      if (disposed) return;
      try {
        const h = el.getBoundingClientRect().height;
        if (h > 40) {
          setDrawerMaxHeight(Math.max(240, Math.floor(h - 16)));
        }
      } catch {}
    };
    updateH();
    const ro = new ResizeObserver(updateH);
    ro.observe(el);
    return () => {
      disposed = true;
      ro.disconnect();
    };
  }, [isWorkspaceFullscreen]);

  useEffect(() => {
    if (!isWorkspaceFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsWorkspaceFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow || '';
    };
  }, [isWorkspaceFullscreen]);

  useEffect(() => {
    if (strategyDataScope !== 'HISTORICAL_60D') return;
    let cancelled = false;
    fetch(`/api/market?pair=${encodeURIComponent(selectedPair)}&timeframe=1d&count=90`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!cancelled && json?.success && Array.isArray(json.data?.candles) && json.data.candles.length > 0) {
          setHistoricalCandles60d(json.data.candles);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [strategyDataScope, selectedPair]);

  const workspacePriceDecimals = useMemo(
    () => liveMarketAnchorConstraintEngine.getTightVarianceSpec(selectedPair).decimals,
    [selectedPair]
  );

  const strategyCandlesSource = useMemo(() => {
    if (strategyDataScope === 'HISTORICAL_60D' && historicalCandles60d.length >= 12) {
      return historicalCandles60d;
    }
    return liveCandles.slice(-90);
  }, [strategyDataScope, historicalCandles60d, liveCandles]);

  const emptyStrategyFallback = useMemo(
    () =>
      evaluateVisionStrategies({
        candles: [],
        symbol: selectedPair,
        timeframe: strategyDataScope === 'HISTORICAL_60D' ? '1d' : selectedTf,
        priceDecimals: workspacePriceDecimals,
        activeStrategies,
        qualityFilter,
        unifiedMode: unifiedStrategyMode,
        rrTargetMode,
        dataScope: strategyDataScope,
      }),
    [selectedPair, selectedTf, workspacePriceDecimals, activeStrategies, qualityFilter, unifiedStrategyMode, rrTargetMode, strategyDataScope]
  );

  const strategyTailCandle = strategyCandlesSource[strategyCandlesSource.length - 1];
  const strategyImmediateSig = `${selectedPair}|${selectedTf}|${strategyDataScope}|${unifiedStrategyMode}|${activeStrategies.join(',')}|${qualityFilter}|${rrTargetMode}`;
  const strategySig = `${strategyImmediateSig}|${strategyCandlesSource.length}|${strategyTailCandle?.timestamp || 0}|${strategyTailCandle?.close || 0}`;

  const { data: strategySummary } = useOffMainThreadQuant({
    signature: strategySig,
    immediateSignature: strategyImmediateSig,
    fallback: emptyStrategyFallback,
    debounceMs: 120,
    compute: () =>
      evaluateVisionStrategies({
        candles: strategyCandlesSource,
        symbol: selectedPair,
        timeframe: strategyDataScope === 'HISTORICAL_60D' ? '1d' : selectedTf,
        priceDecimals: workspacePriceDecimals,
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
        symbol: selectedPair,
        timeframe: strategyDataScope === 'HISTORICAL_60D' ? '1d' : selectedTf,
        strategies: indicatorStrategies,
        pineScripts: indicatorPineScripts,
        workerSnapshot: null,
      }),
    [activeIndicatorMethodologies, enabledIndicators, unifiedIndicatorMode, indicatorQualityFilter, selectedPair, selectedTf, strategyDataScope, indicatorStrategies, indicatorPineScripts]
  );

  const indicatorImmediateSig = `${selectedPair}|${selectedTf}|${strategyDataScope}|${unifiedIndicatorMode}|${activeIndicatorMethodologies.join(',')}|${(enabledIndicators || []).join(',')}|${indicatorQualityFilter}|${indicatorPineScripts.map((p) => `${p.id}:${p.enabled}`).join(',')}`;
  const indicatorSig = `${indicatorImmediateSig}|${strategyCandlesSource.length}|${strategyTailCandle?.timestamp || 0}|${strategyTailCandle?.close || 0}|${workerSnapshot?.seq || 0}`;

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
        candles: strategyCandlesSource,
        symbol: selectedPair,
        timeframe: strategyDataScope === 'HISTORICAL_60D' ? '1d' : selectedTf,
        strategies: indicatorStrategies,
        pineScripts: indicatorPineScripts,
        workerSnapshot,
      }),
  });

  // Propagate autonomous structural abort & Indicator Engine events to Structure Timeline telemetry
  useEffect(() => {
    const allExits = [
      ...(strategySummary.invalidatedExits || []).map((e) => ({
        tag: `VISION:${e.strategyId.toUpperCase()}`,
        reason: e.exitReason,
        px: e.exitPrice,
      })),
      ...(indicatorSummary.invalidatedExits || []).map((e) => ({
        tag: `IND:${e.strategyId.toUpperCase()}`,
        reason: e.exitReason,
        px: e.exitPrice,
      })),
    ];
    const pxRef = strategyCandlesSource[strategyCandlesSource.length - 1]?.close || livePrice || 1;
    for (const ex of allExits) {
      visionSystemLogger.logSnapshot({
        pair: selectedPair,
        timeframe: selectedTf as TimeFrame,
        livePrice: ex.px || pxRef,
        quantumVisionBias: 'NEUTRAL',
        bullishProbability: 50,
        bearishProbability: 50,
        marketDnaSimilarity: 90,
        liquiditySweepEvent: 'Structural Invalidation Swept',
        structureShift: `${ex.tag} Structural Abort (${ex.reason})`,
        marketRegime: 'INVALIDATION_EXIT',
        language: 'en',
        voiceActive: false,
        safeZone: { min: ex.px, max: ex.px },
        entryZone: { min: ex.px, max: ex.px },
        cautionZone: { min: ex.px, max: ex.px },
        dangerZone: { min: ex.px, max: ex.px },
      });
    }
  }, [
    strategySummary.invalidatedExits,
    indicatorSummary.invalidatedExits,
    selectedPair,
    selectedTf,
    workspacePriceDecimals,
  ]);

  const handleDispatchIndicatorToMt5 = useCallback(
    async (sig: IndicatorSignalPayload) => {
      try {
        await fetch('/api/mt5-bridge', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'REPLICATE_ORDER',
            order: {
              symbol: sig.symbol,
              side: sig.direction,
              grade: sig.grade,
              lockedEntryPrice: sig.entryPrice,
              stopLoss: sig.currentStopLoss,
              takeProfit: sig.singleTarget,
              takeProfit2: sig.singleTarget,
              sourceModule: 'INDICATOR_ENGINE',
              rationale: sig.rationale,
            },
          }),
        });
        visionSystemLogger.logSnapshot({
          pair: selectedPair,
          timeframe: selectedTf as TimeFrame,
          livePrice: sig.entryPrice,
          quantumVisionBias: sig.direction === 'BUY' ? 'BULLISH' : 'BEARISH',
          bullishProbability: sig.direction === 'BUY' ? sig.confluenceScore : 100 - sig.confluenceScore,
          bearishProbability: sig.direction === 'SELL' ? sig.confluenceScore : 100 - sig.confluenceScore,
          marketDnaSimilarity: sig.calibratedWinRatePct,
          liquiditySweepEvent: `Indicator Entry (${sig.strategyId})`,
          structureShift: `MT5 Single-Target Order (${sig.direction}) @ ${sig.entryPrice}`,
          marketRegime: 'INDICATOR_ENGINE_SIGNAL',
          language: 'en',
          voiceActive: false,
          safeZone: { min: sig.singleTarget, max: sig.singleTarget },
          entryZone: { min: sig.entryPrice, max: sig.entryPrice },
          cautionZone: { min: sig.currentStopLoss, max: sig.currentStopLoss },
          dangerZone: { min: sig.initialStopLoss, max: sig.initialStopLoss },
        });
      } catch {}
    },
    [selectedPair, selectedTf, workspacePriceDecimals]
  );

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

  const scenarioProjection = useMemo(() => {
    if (!activeScenarioCondition) return null;
    return evaluateLiveScenarioProjection({
      candles: liveCandles.slice(-60),
      symbol: selectedPair,
      timeframe: selectedTf,
      priceDecimals: workspacePriceDecimals,
      condition: activeScenarioCondition,
      livePrice,
    });
  }, [activeScenarioCondition, liveCandles, selectedPair, selectedTf, workspacePriceDecimals, livePrice]);

  const handleToggleStrategy = useCallback(
    (id: VisionStrategyId) => {
      if (unifiedStrategyMode) {
        setUnifiedStrategyMode(false);
        setActiveStrategies([id]);
        setShowEntryZoneOverlay(true);
        return;
      }
      setActiveStrategies((prev) => {
        if (prev.includes(id)) {
          return prev.filter((item) => item !== id);
        }
        // Single-panel switching: turning one on switches from the other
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
      enabled: unifiedStrategyMode || activeStrategies.length > 0 || Boolean(scenarioProjection) || Boolean(showEntryZoneOverlay && activeEntryZoneSetup),
      showEntryZone: showEntryZoneOverlay,
      activeStrategies,
      unifiedMode: unifiedStrategyMode,
      qualityFilter,
      setups: strategySummary.filteredSetups,
      activeEntryZone: activeEntryZoneSetup,
      scenarioProjection,
    }),
    [unifiedStrategyMode, activeStrategies, showEntryZoneOverlay, qualityFilter, strategySummary.filteredSetups, activeEntryZoneSetup, scenarioProjection]
  );

  // Strict Two-Tier Separation (Tier 1 Deterministic Stored-Data Engine):
  // Vision Atlas Lab NEVER polls live Gemini AI Research endpoints; AI synthesis belongs exclusively to Tier 2.
  useEffect(() => {
    setSyncedReport(null);
  }, [selectedPair, selectedTf]);

  // 🧭 Bi-directional Control Panel Indicator Overlays State
  const [indicatorSettings, setIndicatorSettings] = useState<Record<string, boolean>>({
    ms_map: true,
    ms_internal: true,
    ms_bos: true,
    ms_choch: true,
    ms_mss: true,
    ms_wick_breaks: true,
    labels: true,
    supply_demand: true,
    ob_fresh: true,
    ob_mitigated: true,
    ob_breaker: true,
    ob_rejection: true,
    fvg_fresh: true,
    fvg_inversion: true,
    fvg_mitigated: true,
    liq_sweep: true,
    liq_pools: true,
    liq_equal: true,
    fib_retracement: true,
    fib_extensions: true,
    trend_ema: true,
    rsi_momentum: true,
    volume_profile: false,
    zones_danger: true,
    zones_caution: true,
    zones_entry: true,
    zones_safe: true,
    session_london: true,
    session_ny: true,
    session_asian: true,
    strength_panel: true,
    advanced_analysis: true,
  });

  // Sync pair changes from external props
  useEffect(() => {
    setSelectedPair(initialPair);
    const cp = LiveMarketFeedManager.getCanonicalPrice(initialPair);
    if (cp && Number.isFinite(cp)) setLivePrice(cp);
  }, [initialPair]);

  // Sync timeframe changes from external props
  useEffect(() => {
    setSelectedTf(initialTf);
  }, [initialTf]);

  // Sync candles from external props (Terminal parent state)
  useEffect(() => {
    if (initialCandles && initialCandles.length > 0) {
      setLiveCandles(initialCandles);
      const latest = initialCandles[initialCandles.length - 1];
      if (latest && Number.isFinite(latest.close)) {
        setLivePrice(latest.close);
      }
    }
  }, [initialCandles]);

  // 🌐 Dedicated Continuous Low-Latency WebSocket & Canonical Streaming Pipeline
  useEffect(() => {
    // 1. Dedicated VisionAtlasWebSocketClient (with multi-provider failover: OANDA v20, Twelve Data, TraderMade, MT5)
    const wsClient = VisionAtlasWebSocketClient.getInstance(selectedPair, selectedTf);

    const unsubTicks = wsClient.subscribeTicks((packet) => {
      if (packet.provider !== 'SSOT_CANONICAL_STREAM') {
        lastServerStreamTickRef.current = Date.now();
      }
      if (packet.candles && packet.candles.length > 0) {
        setLiveCandles(packet.candles);
        LiveMarketFeedManager.setCanonicalFeed(selectedPair, selectedTf, packet.candles);
      }
      if (Number.isFinite(packet.price) && packet.price > 0) {
        setLivePrice(packet.price);
      }
      if (Number.isFinite(packet.bid) && packet.bid > 0 && Number.isFinite(packet.ask) && packet.ask >= packet.bid) {
        setLiveBid(packet.bid);
        setLiveAsk(packet.ask);
      }
      setLiveChangePercent(packet.change24h);
      setLiveTimestamp(packet.timestamp);
      setLiveLatencyMs(packet.latencyMs);
      setIsInterrupted(false);
    });

    const workerBridge = StreamWorkerBridge.getInstance(selectedPair, selectedTf);
    const unsubWorker = workerBridge.subscribe((snap: WorkerStreamSnapshot) => {
      setWorkerSnapshot(snap);
      if (snap.workerOffloaded && snap.mid > 0) {
        lastServerStreamTickRef.current = Date.now();
        setLivePrice(snap.mid);
        if (snap.candles && snap.candles.length > 0) {
          setLiveCandles(snap.candles);
          LiveMarketFeedManager.setCanonicalFeed(selectedPair, selectedTf, snap.candles);
        }
      }
      if (snap.indicators?.ema20Series?.length > 0) {
        setWorkerEma20Series(snap.indicators.ema20Series);
      }
      if (snap.indicators?.ema50Series?.length > 0) {
        setWorkerEma50Series(snap.indicators.ema50Series);
      }
      if (snap.bid > 0 && snap.ask >= snap.bid) {
        setLiveBid(snap.bid);
        setLiveAsk(snap.ask);
      }
    });

    const unsubStatus = wsClient.subscribeStatus((status, provider, latencyMs) => {
      setLiveLatencyMs(latencyMs);
      setIsInterrupted(status === 'OFFLINE' || status === 'RECONNECTING');
    });

    // 2. Authoritative LiveMarketFeedManager fallback subscription (never overrides fresh server ECN worker ticks)
    const unsubscribe = LiveMarketFeedManager.subscribe((event) => {
      if (event.pair === selectedPair) {
        if (Date.now() - lastServerStreamTickRef.current < 4000) {
          return;
        }
        setLiveCandles(event.candles);
        setLivePrice(event.livePrice);
        const ba = LiveMarketFeedManager.getCanonicalBidAsk(selectedPair);
        if (ba.bid > 0 && ba.ask >= ba.bid) {
          setLiveBid(ba.bid);
          setLiveAsk(ba.ask);
        }
        setLiveChangePercent(event.change24h);
        setLiveTimestamp(event.timestamp);
        if (event.latencyMs) {
          setLiveLatencyMs(event.latencyMs);
        }
      }
    });

    // 3. Telemetry heartbeat to prevent stale data
    const unsubTel = LiveMarketFeedManager.subscribeWebSocketTelemetry((tel) => {
      const session = MarketSessionManager.getMarketSessionInfo(selectedPair);
      const isStale = !session.isFrozen && ((Date.now() - tel.lastTickTimestamp) > 20000);
      setIsInterrupted(!tel.isConnected || isStale);
      if (tel.latencyMs) setLiveLatencyMs(tel.latencyMs);
    });

    return () => {
      unsubTicks();
      unsubWorker();
      unsubStatus();
      unsubscribe();
      unsubTel();
    };
  }, [selectedPair, selectedTf]);

  const handleReconnect = () => {
    const wsClient = VisionAtlasWebSocketClient.getInstance(selectedPair, selectedTf);
    wsClient.reconnect();
    LiveMarketFeedManager.startLiveFeed(selectedPair, selectedTf, 1000);
    setIsInterrupted(false);
  };

  // Derived price metrics & spreads calculated with exact decimal parity
  const isIndianIndex = selectedPair === 'NIFTY 50' || selectedPair === 'BANK NIFTY';
  const isIndianStock = selectedPair === 'RELIANCE' || selectedPair === 'TCS' || selectedPair === 'HDFC BANK' || selectedPair === 'INFY';
  const isGold = selectedPair === 'XAU/USD';
  const isSilver = selectedPair === 'XAG/USD';
  const isPlatinum = selectedPair === 'XPT/USD';
  const isCopper = selectedPair === 'COPPER';
  const isOil = selectedPair === 'WTI_CRUDE' || selectedPair === 'BRENT_CRUDE';
  const isJpy = selectedPair.includes('JPY');
  const isRupee = selectedPair.includes('/INR');

  let decimalCount = 5;
  if (isIndianIndex || isIndianStock || isGold || isPlatinum || isOil) decimalCount = 2;
  else if (isSilver || isJpy || isRupee) decimalCount = 3;
  else if (isCopper) decimalCount = 4;

  const canonicalBa = LiveMarketFeedManager.getCanonicalBidAsk(selectedPair);
  const useStreamQuote =
    liveBid > 0 && liveAsk >= liveBid && Math.abs(livePrice - (liveBid + liveAsk) / 2) < Math.max(0.01, livePrice * 0.01);
  const bidPrice = Number((useStreamQuote ? liveBid : canonicalBa.bid).toFixed(decimalCount));
  const askPrice = Number((useStreamQuote ? liveAsk : canonicalBa.ask).toFixed(decimalCount));
  const spreadPipUnit = isGold ? 0.05 : isIndianIndex ? 0.05 : isJpy ? 0.001 : 0.0001;
  const spreadPts = Math.max(0, Math.round((askPrice - bidPrice) / spreadPipUnit));

  const lastCandle = useMemo(() => {
    if (liveCandles && liveCandles.length > 0) {
      return liveCandles[liveCandles.length - 1];
    }
    return {
      open: livePrice,
      high: livePrice,
      low: livePrice,
      close: livePrice,
      time: new Date().toISOString(),
      timestamp: Date.now(),
      volume: 1000,
    };
  }, [liveCandles, livePrice]);

  // 🛰️ Systematized Snapshot Logging: Log active Quantum Vision bias, Market DNA prints, and Vision Atlas configurations
  useEffect(() => {
    if (!liveCandles || liveCandles.length === 0) return;
    const atr = Math.max(...liveCandles.slice(-14).map(c => c.high - c.low)) || (livePrice * 0.003);
    
    // Dynamic live Vision Atlas analytics (replaces static 47/53 & 67.3 defaults)
    const liveVa = computeLiveVisionAtlasSnapshot({
      pair: selectedPair,
      timeframe: selectedTf,
      livePrice,
      candles: liveCandles,
      horizonCandles,
      report: syncedReport,
    });
    const safeZone = { min: liveVa.zones[3].min, max: liveVa.zones[3].max };
    const entryZone = { min: liveVa.zones[2].min, max: liveVa.zones[2].max };
    const cautionZone = { min: liveVa.zones[1].min, max: liveVa.zones[1].max };
    const dangerZone = { min: liveVa.zones[0].min, max: liveVa.zones[0].max };

    visionSystemLogger.logSnapshot({
      pair: selectedPair,
      timeframe: selectedTf,
      livePrice,
      quantumVisionBias: liveVa.bullishPct >= 50 ? 'BULLISH' : 'BEARISH',
      bullishProbability: liveVa.bullishPct,
      bearishProbability: liveVa.bearishPct,
      marketDnaSimilarity: liveVa.marketDna.similarityScore,
      liquiditySweepEvent: liveVa.sweepSummary,
      structureShift: liveVa.structureSummary,
      marketRegime: liveVa.marketDna.matchedRegime,
      language: 'en',
      voiceActive: true,
      safeZone,
      entryZone,
      cautionZone,
      dangerZone,
    });

    const primarySetup = strategySummary.primarySetup;
    const proxSpec = proximityValidationEngine.getProximitySpec(selectedPair, atr);
    proximityValidationEngine.publishAtomicSyncState({
      symbol: selectedPair,
      timeframe: selectedTf,
      direction: primarySetup?.direction || liveVa.proximity.direction,
      grade: primarySetup?.grade || (liveVa.bullishPct >= 62 || liveVa.bearishPct >= 62 ? 'A+' : 'A'),
      livePrice,
      entryPrice: primarySetup?.entryPrice ?? liveVa.proximity.entryPrice,
      stopLoss: primarySetup?.stopLoss ?? liveVa.proximity.stopLoss,
      takeProfit1: primarySetup?.target1 ?? liveVa.proximity.takeProfit1,
      takeProfit2: primarySetup?.target1 ?? liveVa.proximity.takeProfit1,
      riskReward: primarySetup?.riskReward ?? liveVa.proximity.riskRewardRatio,
      entryDistancePips: primarySetup?.entryDistancePips ?? liveVa.proximity.entryDistancePips,
      primaryWindowPips: primarySetup?.primaryWindowPips ?? proxSpec.primaryWindowPips,
      recalculationMethod: primarySetup?.recalculationMethod ?? liveVa.proximity.recalculationMethod,
      isClamped: primarySetup?.isClamped ?? liveVa.proximity.isClamped,
      isPriorityHighGrade: primarySetup?.isPriorityHighGrade ?? liveVa.proximity.isPriorityHighGrade,
      priorityTag: primarySetup?.priorityTag ?? liveVa.proximity.priorityTag,
      confirmationKind: primarySetup?.confirmationKind ?? liveVa.proximity.confirmationKind,
      originalStructuralEntry: primarySetup?.originalStructuralEntry ?? liveVa.proximity.originalStructuralEntry,
      originalDistancePips: primarySetup?.originalDistancePips ?? liveVa.proximity.originalDistancePips,
      driftStatus: 'VALID',
      driftPips: liveVa.proximity.entryDistancePips,
      volatilityThresholdPips: proxSpec.volatilityDriftThresholdPips,
      sourceModule: 'INFINITY_VISION_WORKSPACE',
    });
  }, [selectedPair, selectedTf, Math.floor(livePrice * 10), activeRightSidebarMode, horizonCandles, liveCandles.length]);

  // Switching Pair & Timeframe handlers that trigger global sync
  const handleSelectPair = (p: CurrencyPair) => {
    setSelectedPair(p);
    LiveMarketFeedManager.startLiveFeed(p, selectedTf, 1500);
    const pCandles = LiveMarketFeedManager.getCanonicalCandles(p, selectedTf);
    if (pCandles && pCandles.length > 0) setLiveCandles(pCandles);
    const pPrice = LiveMarketFeedManager.getCanonicalPrice(p) || liveMarketAnchorConstraintEngine.getAuthoritativeSpotPrice(p);
    if (pPrice) setLivePrice(pPrice);

    if (onSelectPair) onSelectPair(p);
  };

  const handleSelectTimeframe = (tf: any) => {
    const validTf = tf as TimeFrame;
    setSelectedTf(validTf);
    LiveMarketFeedManager.startLiveFeed(selectedPair, validTf, 1500);
    const tfCandles = LiveMarketFeedManager.getCanonicalCandles(selectedPair, validTf);
    if (tfCandles && tfCandles.length > 0) setLiveCandles(tfCandles);

    if (onSelectTimeframe) onSelectTimeframe(validTf);
  };

  // Toggle handlers for mutually exclusive or combinable panels
  const handleToggleQuantumVision = () => {
    setIsQuantumVisionOpen(prev => !prev);
  };

  const handleToggleMarketDna = () => {
    if (activeRightSidebarMode === 'market_dna' && isMarketDnaOpen) {
      setIsMarketDnaOpen(false);
      setActiveRightSidebarMode('scenarios');
    } else {
      setIsMarketDnaOpen(true);
      setIsVisionAtlasLabOpen(false);
      setActiveRightSidebarMode('market_dna');
      setIsMobileRightSidebarOpen(true);
    }
  };

  const handleToggleVisionAtlasLab = () => {
    if (activeRightSidebarMode === 'vision_atlas' && isVisionAtlasLabOpen) {
      setIsVisionAtlasLabOpen(false);
      setActiveRightSidebarMode('scenarios');
    } else {
      setIsVisionAtlasLabOpen(true);
      setIsMarketDnaOpen(false);
      setActiveRightSidebarMode('vision_atlas');
      setIsMobileRightSidebarOpen(true);
    }
  };

  const handleToggleLiquidity = () => {
    setIsLiquidityOpen(prev => !prev);
  };

  const handleToggleIndicators = () => {
    setIsIndicatorsOpen(prev => !prev);
  };

  const handleToggleTheme = () => {
    const nextTheme = theme === 'light' ? 'dark' : 'light';
    setTheme(nextTheme);
    BrowserStorageManager.saveTheme(nextTheme);
    if (typeof window !== 'undefined') {
      document.documentElement.classList.remove('dark', 'light');
      document.documentElement.classList.add(nextTheme);
    }
    if (onToggleTheme) {
      onToggleTheme();
    }
  };

  const workspaceNode = (
    <div
      style={isWorkspaceFullscreen ? { width: '100vw', height: '100dvh' } : undefined}
      className={`${
        isWorkspaceFullscreen
          ? 'fixed inset-0 z-[9999] w-screen h-[100dvh] flex flex-col overflow-hidden'
          : 'w-full flex flex-col overflow-visible'
      } font-sans select-none ${
        theme === 'light' ? 'bg-slate-100 text-slate-900' : 'bg-terminal-950 text-slate-100'
      }`}
    >
      {/* 🚀 PRIMARY CONTROL ROW (Begins directly with VISION pair selector & timeframe chips) */}
      <InfinityVisionToolbar
        selectedPair={selectedPair}
        onSelectPair={handleSelectPair}
        selectedTimeframe={selectedTf}
        onSelectTimeframe={handleSelectTimeframe}
        chartViewMode={chartViewMode}
        onChangeChartViewMode={setChartViewMode}
        isQuantumVisionOpen={isQuantumVisionOpen}
        onToggleQuantumVision={handleToggleQuantumVision}
        isMarketDnaOpen={isMarketDnaOpen}
        onToggleMarketDna={handleToggleMarketDna}
        isVisionAtlasLabOpen={isVisionAtlasLabOpen}
        onToggleVisionAtlasLab={handleToggleVisionAtlasLab}
        isLiquidityOpen={isLiquidityOpen}
        onToggleLiquidity={handleToggleLiquidity}
        isIndicatorsOpen={isIndicatorsOpen}
        onToggleIndicators={handleToggleIndicators}
        isMobileSidebarOpen={isMobileRightSidebarOpen}
        onToggleMobileSidebar={() => setIsMobileRightSidebarOpen(!isMobileRightSidebarOpen)}
        isWorkspaceFullscreen={isWorkspaceFullscreen}
        onToggleWorkspaceFullscreen={() => setIsWorkspaceFullscreen((prev) => !prev)}
        onOpenMatrix={onOpenMatrix}
        visionToolsProps={{
          theme,
          activeStrategies,
          unifiedMode: unifiedStrategyMode,
          showEntryZone: showEntryZoneOverlay,
          qualityFilter,
          summary: strategySummary,
          onToggleStrategy: handleToggleStrategy,
          onHideAllStrategies: handleHideAllStrategies,
          onToggleUnifiedMode: (enabled) => {
            setUnifiedStrategyMode(enabled);
            if (enabled) setShowEntryZoneOverlay(true);
          },
          onToggleEntryZone: setShowEntryZoneOverlay,
          onChangeQualityFilter: setQualityFilter,
          onSelectSetup: (setup) => {
            lockVisionSetup(selectedPair, setup);
            setShowEntryZoneOverlay(true);
            setLiveCandles((prev) => [...prev]);
          },
          onUnlockSetup: (strategyId) => {
            unlockVisionSetup(selectedPair, strategyId);
            setLiveCandles((prev) => [...prev]);
          },
          rrTargetMode,
          onChangeRrMode: setRrTargetMode,
          strategyDataScope,
          onChangeDataScope: setStrategyDataScope,
          activeEntryZoneTab,
          onChangeEntryZoneTab: (tab) => {
            setActiveEntryZoneTab(tab);
            setSelectedEntryZoneId(null);
          },
          activeEntryZoneId: activeEntryZoneSetup?.id || null,
          onSelectEntryZone: (ez) => {
            setActiveEntryZoneTab(ez.category);
            setSelectedEntryZoneId(ez.id);
            setShowEntryZoneOverlay(true);
          },
          candles: strategyCandlesSource,
          timeframe: strategyDataScope === 'HISTORICAL_60D' ? '1d' : selectedTf,
          liveBid,
          liveAsk,
        }}
        indicatorEngineProps={{
          summary: indicatorSummary,
          candles: strategyCandlesSource,
          liveBid,
          liveAsk,
          theme,
          enabledIndicators,
          onToggleIndicator: (indId) => {
            setUnifiedIndicatorMode(false);
            setEnabledIndicators((prev) => {
              const current = prev ?? indicatorSummary.enabledIndicators ?? [];
              return current.includes(indId)
                ? current.filter((x) => x !== indId)
                : [...current, indId];
            });
          },
          onToggleMethodology: (id) => {
            setEnabledIndicators(undefined);
            if (unifiedIndicatorMode) {
              setUnifiedIndicatorMode(false);
              setActiveIndicatorMethodologies([id]);
              return;
            }
            setActiveIndicatorMethodologies((prev) =>
              prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
            );
          },
          onHideAllMethodologies: () => {
            setUnifiedIndicatorMode(false);
            setActiveIndicatorMethodologies([]);
            setEnabledIndicators([]);
          },
          onToggleUnifiedMode: (en) => {
            setUnifiedIndicatorMode(en);
            if (en) setEnabledIndicators(undefined);
          },
          onChangeQualityFilter: setIndicatorQualityFilter,
          onTogglePineScript: (id) =>
            setIndicatorPineScripts((prev) =>
              prev.map((p) => (p.id === id ? { ...p, enabled: !p.enabled } : p))
            ),
          onUpdateCustomPineCode: (id, sourceCode) =>
            setIndicatorPineScripts((prev) =>
              prev.map((p) => (p.id === id ? { ...p, sourceCode, enabled: true } : p))
            ),
          onLockSignal: (sig) => {
            lockIndicatorSignal(selectedPair, sig);
            setLiveCandles((prev) => [...prev]);
          },
          onUnlockSignal: () => {
            unlockIndicatorSignal(selectedPair);
            setLiveCandles((prev) => [...prev]);
          },
          onDispatchMt5Signal: handleDispatchIndicatorToMt5,
          onTriggerSecondaryRecalibration: () => {
            indicatorPerformanceAuditor.triggerManualSecondaryRecalibration();
            setIndicatorStrategies((prev) => [...prev]);
          },
        }}
        theme={theme}
        onToggleTheme={handleToggleTheme}
      />

      {/* 📊 REAL-TIME LIVE OHLC & LIQUIDITY TICKER STRIP */}
      <InfinityVisionOhlcBar
        pair={selectedPair}
        timeframe={selectedTf}
        open={lastCandle.open}
        high={Math.max(lastCandle.high, livePrice)}
        low={Math.min(lastCandle.low, livePrice)}
        close={livePrice}
        changePercent={liveChangePercent}
        bidPrice={bidPrice}
        askPrice={askPrice}
        spreadPts={spreadPts}
        dateStr={new Date(liveTimestamp).toLocaleString('en-US', {
          timeZone: 'UTC',
          day: '2-digit',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        }) + ' UTC'}
        isLive={!isInterrupted}
        latencyMs={liveLatencyMs}
        isInterrupted={isInterrupted}
        theme={theme}
      />

      {/* 🤖 SYNCHRONIZED AI RESEARCH ENGINE SCORE STRIP */}
      {syncedReport && (
        <div className={`px-3.5 py-1.5 border-b flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono ${
          theme === 'light'
            ? 'bg-cyan-50 border-slate-200 text-slate-800'
            : 'bg-terminal-900/90 border-terminal-border text-slate-200'
        }`}>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-400 border border-cyan-500/40 font-bold">
              AI RESEARCH SYNC • {syncedReport.symbol} ({selectedTf.toUpperCase()})
            </span>
            <span className="font-bold">
              Composite Score: <strong className="text-emerald-400">{syncedReport.compositeScore}/100</strong>
            </span>
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-bold">
              GRADE {syncedReport.grade} • {syncedReport.signal.replace(/_/g, ' ')}
            </span>
          </div>
          <div className="flex items-center gap-3 text-[10px] text-slate-400">
            <span>25 Sub-Scores Active ({syncedReport.all25SubScores.length}/25)</span>
            <span>Tech:{syncedReport.technical.totalScore} • Fund:{syncedReport.fundamental.totalScore} • Sent:{syncedReport.sentiment.totalScore} • Risk:{syncedReport.risk.totalScore} • Thesis:{syncedReport.thesis.totalScore}</span>
          </div>
        </div>
      )}

      {/* Interactive Click-to-Expand Entry Card (Single-Strategy Isolation or Unified 1-Entry Output) */}
      {strategySummary.primarySetup && (
        <div
          className={`px-3.5 py-2 border-b ${
            theme === 'light' ? 'bg-slate-50 border-slate-200' : 'bg-terminal-950/90 border-terminal-border'
          }`}
        >
          <VisionErrorBoundary
            title="Entry Setup Card"
            theme={theme}
            resetKey={`${selectedPair}-${selectedTf}-${strategySummary.primarySetup.id}`}
            compact
          >
            <InteractiveEntryCard
              symbol={selectedPair}
              timeframe={strategyDataScope === 'HISTORICAL_60D' ? '1d' : selectedTf}
              direction={strategySummary.primarySetup.direction}
              grade={strategySummary.primarySetup.grade}
              score={strategySummary.primarySetup.score}
              strategyLabel={strategySummary.primarySetup.strategyLabel}
              modeBadge={strategySummary.executionMode}
              entryPrice={strategySummary.primarySetup.entryPrice}
              stopLoss={strategySummary.primarySetup.stopLoss}
              takeProfit={strategySummary.primarySetup.target1}
              riskReward={strategySummary.primarySetup.riskReward}
              priceDecimals={workspacePriceDecimals}
              candles={strategyCandlesSource}
              liveBid={liveBid}
              liveAsk={liveAsk}
              factors={strategySummary.primarySetup.factors}
              rationale={strategySummary.primarySetup.rationale}
              geometry={strategySummary.primarySetup.geometry}
              theme={theme}
              isLocked={strategySummary.primarySetup.isLocked}
              compact={true}
              onLockSetup={() => {
                lockVisionSetup(selectedPair, strategySummary.primarySetup!);
                setShowEntryZoneOverlay(true);
                setLiveCandles((prev) => [...prev]);
              }}
              onUnlockSetup={() => {
                unlockVisionSetup(selectedPair, strategySummary.primarySetup!.strategyId);
                setLiveCandles((prev) => [...prev]);
              }}
            />
          </VisionErrorBoundary>
        </div>
      )}

      {/* Standalone Indicator Engine Actionable Trade Credential Card (>100 2-Pass Calibrated KB) */}
      {indicatorSummary.enabled && indicatorSummary.primarySignal && (
        <div
          className={`px-3.5 py-2 border-b ${
            theme === 'light' ? 'bg-purple-50/70 border-purple-200' : 'bg-terminal-950/95 border-purple-500/35'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5 text-[10px] font-mono">
            <span className="font-bold text-purple-400">
              INDICATOR ENGINE CREDENTIAL [{indicatorSummary.primarySignal.calibratedStrategyCode}] • {indicatorSummary.primarySignal.matchedRuleCount}/{indicatorSummary.kbSummary.activeCount} KB • Agents {indicatorSummary.primarySignal.researchVerification.alignedCount}/4 ({indicatorSummary.primarySignal.researchVerification.consensusScore}%)
            </span>
            <span className="text-slate-400">
              2-Pass WR: <strong className="text-emerald-400">{indicatorSummary.primarySignal.pass1WinRatePct}% / {indicatorSummary.primarySignal.pass2WinRatePct}%</strong> • POC {indicatorSummary.quantMetrics.poc.toFixed(workspacePriceDecimals)} • BSL {indicatorSummary.canvasOverlays.zones.bslLevel.toFixed(workspacePriceDecimals)} • SSL {indicatorSummary.canvasOverlays.zones.sslLevel.toFixed(workspacePriceDecimals)}
            </span>
          </div>
          {indicatorSummary.primarySignal.deteriorationAlert && (
            <div className="mb-1.5 px-2 py-1 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-mono">
              {indicatorSummary.primarySignal.deteriorationAlert}
            </div>
          )}
          <VisionErrorBoundary
            title="Indicator Engine Workspace Credential Card"
            theme={theme}
            resetKey={`${selectedPair}-${selectedTf}-${indicatorSummary.primarySignal.id}`}
            compact
          >
            <InteractiveEntryCard
              symbol={selectedPair}
              timeframe={strategyDataScope === 'HISTORICAL_60D' ? '1d' : selectedTf}
              direction={indicatorSummary.primarySignal.direction}
              grade={indicatorSummary.primarySignal.grade}
              score={indicatorSummary.primarySignal.confluenceScore}
              strategyLabel={`${indicatorSummary.primarySignal.strategyLabel} (${indicatorSummary.primarySignal.calibratedWinRatePct}% 2P WR)`}
              modeBadge={indicatorSummary.executionMode === 'UNIFIED_COMBINED' ? 'FUSION' : 'SINGLE_STRATEGY'}
              entryPrice={indicatorSummary.primarySignal.entryPrice}
              stopLoss={indicatorSummary.primarySignal.currentStopLoss}
              takeProfit={indicatorSummary.primarySignal.singleTarget}
              riskReward={indicatorSummary.primarySignal.riskReward}
              priceDecimals={workspacePriceDecimals}
              candles={strategyCandlesSource}
              liveBid={liveBid}
              liveAsk={liveAsk}
              factors={indicatorSummary.primarySignal.factors}
              rationale={`${indicatorSummary.primarySignal.rationale} Magnet: ${indicatorSummary.primarySignal.liquidityDrawMagnet} • Anchor: ${indicatorSummary.primarySignal.stopAnchorBasis}.`}
              theme={theme}
              isLocked={indicatorSummary.primarySignal.isLocked}
              compact={true}
              onLockSetup={() => {
                lockIndicatorSignal(selectedPair, indicatorSummary.primarySignal!);
                setLiveCandles((prev) => [...prev]);
              }}
              onUnlockSetup={() => {
                unlockIndicatorSignal(selectedPair);
                setLiveCandles((prev) => [...prev]);
              }}
              actionSlot={
                <button
                  type="button"
                  onClick={() => handleDispatchIndicatorToMt5(indicatorSummary.primarySignal!)}
                  className="w-full mt-1 py-1 px-2 rounded bg-purple-600 hover:bg-purple-500 text-white font-mono text-[10px] font-bold"
                >
                  TRANSMIT VERIFIED ENTRY TO MT5 EXECUTION
                </button>
              }
            />
          </VisionErrorBoundary>
        </div>
      )}

      {/* 🧭 MAIN BODY: Real-Time Streaming Chart + Fluid Dynamic Drawers */}
      <div
        ref={mainBodyRef}
        className={`flex-1 flex relative ${isWorkspaceFullscreen ? 'min-h-0 overflow-hidden' : 'min-h-[520px] overflow-visible'}`}
      >
        {/* Left Floating Quantum Vision Drawer */}
        <QuantumVisionDrawer
          isOpen={isQuantumVisionOpen}
          onClose={() => setIsQuantumVisionOpen(false)}
          horizonCandles={horizonCandles}
          onChangeHorizon={setHorizonCandles}
          theme={theme}
          pair={selectedPair}
          timeframe={selectedTf}
          livePrice={livePrice}
          candles={liveCandles}
          report={syncedReport}
          maxHeight={drawerMaxHeight}
        />

        {/* Center Floating Liquidity Heatmap Window */}
        <LiquidityHeatmapModal
          isOpen={isLiquidityOpen}
          onClose={() => setIsLiquidityOpen(false)}
          pair={selectedPair}
          timeframe={selectedTf}
          theme={theme}
          livePrice={livePrice}
          candles={liveCandles}
          report={syncedReport}
          maxHeight={drawerMaxHeight}
        />

        {/* 📈 Central High-Frequency Lightweight Charts Streaming Container (Native ISeriesPrimitive & IPriceLine) */}
        <div className="flex-1 p-2 sm:p-3 relative flex flex-col min-w-0 min-h-0 bg-slate-100 dark:bg-terminal-950/60 overflow-visible">
          <InfinityVisionChart
            candles={liveCandles}
            pair={selectedPair}
            timeframe={selectedTf}
            theme={theme}
            showIndicatorsOverlay={chartViewMode === 'Advanced' || chartViewMode === 'Standard' || isIndicatorsOpen}
            showQuantumSimulation={isQuantumVisionOpen}
            showMarketDna={isMarketDnaOpen}
            showVisionAtlasLab={isVisionAtlasLabOpen}
            showLiquidityHeatmap={isLiquidityOpen}
            chartType={chartType}
            showPatternOnChart={showPatternOnChart}
            horizonCandles={horizonCandles}
            latencyMs={liveLatencyMs}
            isInterrupted={isInterrupted}
            liveBid={liveBid}
            liveAsk={liveAsk}
            indicatorSettings={indicatorSettings}
            workerEma20Series={workerEma20Series}
            workerEma50Series={workerEma50Series}
            indicatorOverlay={indicatorSummary.canvasOverlays}
            indicatorSignal={indicatorSummary.primarySignal}
            strategyOverlay={strategyOverlayState}
            isWorkspaceFullscreen={isWorkspaceFullscreen}
            onToggleWorkspaceFullscreen={() => setIsWorkspaceFullscreen((prev) => !prev)}
            onReconnect={handleReconnect}
          />
        </div>

        {/* Right Sidebar: Dynamic Mode (Scenarios & Zones vs Market DNA vs Vision Atlas Lab) */}
        <div className={`
          ${isMobileRightSidebarOpen ? 'fixed inset-y-0 right-0 z-50 w-[320px] sm:w-[350px] shadow-2xl flex' : 'hidden lg:flex'}
          lg:static w-[320px] lg:w-[350px] shrink-0 border-l flex flex-col transition-all ${
          isWorkspaceFullscreen ? 'min-h-0 h-full overflow-y-auto' : ''
        } ${
          theme === 'light' 
            ? 'bg-white border-slate-200 shadow-sm' 
            : 'bg-terminal-950 border-terminal-border'
        }`}>
          {/* Mobile Close Button */}
          <div className="lg:hidden p-2 flex justify-between items-center bg-slate-50 dark:bg-terminal-900 border-b border-slate-200 dark:border-terminal-border">
            <span className="font-bold text-xs uppercase tracking-wider text-slate-700 dark:text-slate-300">
              Analytical Desk
            </span>
            <button
              onClick={() => setIsMobileRightSidebarOpen(false)}
              className="px-2.5 py-1 text-xs font-bold rounded bg-slate-200 dark:bg-terminal-800 text-slate-800 dark:text-white"
            >
              ✕ Close
            </button>
          </div>

          {activeRightSidebarMode === 'scenarios' && (
            <ScenariosAndZonesSidebar
              pair={selectedPair}
              timeframe={selectedTf}
              theme={theme}
              currentPrice={livePrice}
              candles={liveCandles}
              report={syncedReport}
              selectedScenarioCondition={activeScenarioCondition}
              onSelectScenarioCondition={setActiveScenarioCondition}
              onSyncToTerminal={onSyncToTerminal}
            />
          )}

          {activeRightSidebarMode === 'market_dna' && (
            <MarketDnaSidebar
              pair={selectedPair}
              timeframe={selectedTf}
              theme={theme}
              livePrice={livePrice}
              candles={liveCandles}
              report={syncedReport}
              onTogglePatternOnChart={setShowPatternOnChart}
              onToggleChartMode={setChartType}
            />
          )}

          {activeRightSidebarMode === 'vision_atlas' && (
            <VisionAtlasLabSidebar
              pair={selectedPair}
              timeframe={selectedTf}
              theme={theme}
              livePrice={livePrice}
              candles={liveCandles}
              report={syncedReport}
              selectedScenarioCondition={activeScenarioCondition}
              onSelectScenarioCondition={setActiveScenarioCondition}
              onSimulate={() => setIsQuantumVisionOpen(true)}
            />
          )}
        </div>
      </div>

      {/* 📋 BOTTOM PANEL: Structure Timeline & Sessions & Vision Telemetry Logs */}
      <StructureTimelineBottom
        pair={selectedPair}
        timeframe={selectedTf}
        theme={theme}
        livePrice={livePrice}
        candles={liveCandles}
      />

      {/* ⚙️ Comprehensive Indicators Drawer */}
      <VisionErrorBoundary title="Indicators Configuration Drawer" theme={theme} compact>
        <IndicatorsModal
          isOpen={isIndicatorsOpen}
          onClose={() => setIsIndicatorsOpen(false)}
          theme={theme}
          settings={indicatorSettings}
          onUpdateSettings={setIndicatorSettings}
        />
      </VisionErrorBoundary>
    </div>
  );

  const safeWorkspace = (
    <VisionErrorBoundary
      title="Infinity Vision Workspace"
      theme={theme}
      resetKey={`${selectedPair}-${selectedTf}-${isWorkspaceFullscreen ? 'fs' : 'inline'}`}
    >
      {workspaceNode}
    </VisionErrorBoundary>
  );

  if (isWorkspaceFullscreen && typeof document !== 'undefined') {
    return createPortal(safeWorkspace, document.body);
  }
  return safeWorkspace;
};
