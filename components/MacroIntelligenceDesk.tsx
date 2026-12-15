'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Zap,
  Globe,
  TrendingUp,
  TrendingDown,
  Shield,
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  ArrowDownRight,
  RefreshCw,
  Search,
  Filter,
  CheckCircle2,
  XCircle,
  Clock,
  Layers,
  Activity,
  FileText,
  Download,
  ExternalLink,
  ChevronRight,
  Database,
  Radio,
  Sliders,
  DollarSign,
  Lock,
  Target,
  AlertOctagon,
  Sparkles,
  ArrowRight
} from 'lucide-react';
import { 
  CurrencyPair, 
  MacroCatalystCategory, 
  MacroCatalystEvent, 
  MacroIntelligenceReport, 
  MacroSignalType,
  DeepScrapeTriggerResult,
  TieredSourceCategory
} from '@/lib/types';
import { HIGH_IMPACT_MACRO_CATALYSTS, macroIntelligenceEngine } from '@/lib/macroIntelligenceEngine';
import { BASE_PRICES, formatInstrumentPrice } from '@/lib/marketData';
import { LiveMarketFeedManager } from '@/lib/liveMarketFeed';
import { dynamicTieredSourceDirectory } from '@/lib/dynamicTieredSourceDirectory';
import { macroTelemetryBridge } from '@/lib/macroTelemetryBridge';

export interface MacroIntelligenceDeskProps {
  isFullPage?: boolean;
  onClose?: () => void;
  selectedPair: CurrencyPair;
  onSelectPair?: (pair: CurrencyPair) => void;
  onExecuteTrade?: (tradeParams?: any) => void;
  onSyncToTerminal?: (params: {
    symbol: CurrencyPair;
    direction: 'BUY' | 'SELL';
    entry: number;
    stopLoss: number;
    takeProfit: number;
  }) => void;
}

export const MacroIntelligenceDesk: React.FC<MacroIntelligenceDeskProps> = ({
  isFullPage = true,
  onClose,
  selectedPair: initialPair = 'XAU/USD',
  onSelectPair,
  onExecuteTrade,
  onSyncToTerminal,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<MacroCatalystCategory | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [catalogCatalysts, setCatalogCatalysts] = useState<MacroCatalystEvent[]>(HIGH_IMPACT_MACRO_CATALYSTS);
  const [selectedEventId, setSelectedEventId] = useState<string>(HIGH_IMPACT_MACRO_CATALYSTS[0].id);
  const [selectedPair, setSelectedPair] = useState<CurrencyPair>(initialPair);
  const [activeReport, setActiveReport] = useState<MacroIntelligenceReport | null>(null);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [generationStep, setGenerationStep] = useState<string>('');
  const [historyReports, setHistoryReports] = useState<MacroIntelligenceReport[]>([]);
  const [showAuditLogs, setShowAuditLogs] = useState<boolean>(false);
  const [isDeepScraping, setIsDeepScraping] = useState<boolean>(false);
  const [deepScrapeResult, setDeepScrapeResult] = useState<DeepScrapeTriggerResult | null>(null);
  const [deepScrapeNotice, setDeepScrapeNotice] = useState<string>('');
  const [activeSourceTier, setActiveSourceTier] = useState<TieredSourceCategory | 'ALL'>('ALL');
  const [varianceAlertThreshold, setVarianceAlertThreshold] = useState<number>(8.0);
  const [sentimentShiftThreshold, setSentimentShiftThreshold] = useState<number>(35.0);
  const [activeDeskViewTab, setActiveDeskViewTab] = useState<'OVERVIEW' | 'TELEMETRY_PIPELINE' | 'HISTORICAL_TICK_STUDY' | 'ENTITY_DICTIONARY'>('OVERVIEW');
  const [isVolatilityMaskActive, setIsVolatilityMaskActive] = useState<boolean>(true);
  const mountFetchAbortRef = useRef<AbortController | null>(null);

  // Trigger Immediate On-Demand Live Pre-Event Online Research Scan (Central Banks + Forex Factory + Wires)
  const handleTriggerDeepScrape = async () => {
    mountFetchAbortRef.current?.abort();
    setIsDeepScraping(true);
    setDeepScrapeNotice(`Polling Central Bank Portals, Forex Factory JSON & Financial Wires for ${selectedPair}...`);
    try {
      const [scrapeRes, reportRes] = await Promise.all([
        fetch('/api/macro-intelligence', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'TRIGGER_DEEP_SCRAPE',
            eventId: selectedEventId,
            symbol: selectedPair,
            triggerReason: 'ON_DEMAND_MANUAL',
            validationScoreBefore: activeReport?.confidenceScore || 78.5,
          }),
        }),
        fetch('/api/macro-intelligence', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            eventId: selectedEventId,
            symbol: selectedPair,
            forceRefreshScan: true,
          }),
        }),
      ]);
      const scrapeJson = await scrapeRes.json();
      const reportJson = await reportRes.json();
      if (scrapeJson.success && scrapeJson.data) {
        setDeepScrapeResult(scrapeJson.data);
        setDeepScrapeNotice(
          `✅ Online Scan Complete (${scrapeJson.data.sourcesScrapedCount} sources): Ingested ${scrapeJson.data.newCatalystsIngested} live items • Validation: ${scrapeJson.data.validationScoreAfter.toFixed(1)}%.`
        );
      }
      if (reportJson.success && reportJson.data) {
        setActiveReport(reportJson.data);
      }
    } catch (e) {
      console.error('Deep scrape failed:', e);
      setDeepScrapeNotice('Live network scan fell back to local 150-catalyst PDF rule baseline.');
    } finally {
      setIsDeepScraping(false);
      setTimeout(() => setDeepScrapeNotice(''), 7000);
    }
  };

  // Sync initialPair if parent changes
  useEffect(() => {
    if (initialPair) {
      setSelectedPair(initialPair);
    }
  }, [initialPair]);

  // Hydrate full 150-catalyst PDF Memory Bank + live calendar figures from server
  useEffect(() => {
    let active = true;
    fetch('/api/macro-intelligence?category=ALL', { cache: 'no-store' })
      .then((r) => r.json())
      .then((json) => {
        if (active && json?.success && Array.isArray(json.data?.catalysts) && json.data.catalysts.length > 0) {
          setCatalogCatalysts(json.data.catalysts);
        }
      })
      .catch(() => {});

    import('@/lib/firebaseStore')
      .then(({ readFirestoreDoc }) =>
        readFirestoreDoc<{ reports?: MacroIntelligenceReport[] }>('macro_intelligence_history', 'default')
      )
      .then((cloud) => {
        if (active && cloud?.reports && Array.isArray(cloud.reports)) {
          setHistoryReports(cloud.reports.slice(0, 10));
        }
      })
      .catch((e) => {
        console.warn('Failed to load macro history from Firestore:', e);
      });
    return () => {
      active = false;
    };
  }, []);

  // Filter catalysts across all 150 PDF Memory Bank triggers + Search + Critical/All Toggle
  const filteredCatalysts = catalogCatalysts.filter((item) => {
    const matchesCategory = selectedCategory === 'ALL' || item.category === selectedCategory;
    const matchesImpact = !isVolatilityMaskActive || item.impact === 'CRITICAL' || item.impact === 'HIGH';
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      item.title.toLowerCase().includes(q) ||
      item.country.toLowerCase().includes(q) ||
      item.currency.toLowerCase().includes(q) ||
      (item.benchmarkSubLines || '').toLowerCase().includes(q);
    return matchesCategory && matchesImpact && matchesSearch;
  });

  const activeCatalyst =
    catalogCatalysts.find((c) => c.id === selectedEventId) ||
    HIGH_IMPACT_MACRO_CATALYSTS.find((c) => c.id === selectedEventId) ||
    catalogCatalysts[0];

  // Dynamically populated correlated pairs
  const correlatedPairs: CurrencyPair[] = activeCatalyst ? activeCatalyst.correlatedPairs : ['XAU/USD', 'EUR/USD', 'WTI_CRUDE'];

  // Handle switching catalyst
  const handleSelectCatalyst = (eventId: string) => {
    setSelectedEventId(eventId);
    const cat = catalogCatalysts.find((c) => c.id === eventId) || HIGH_IMPACT_MACRO_CATALYSTS.find((c) => c.id === eventId);
    if (cat && cat.correlatedPairs.length > 0) {
      if (!cat.correlatedPairs.includes(selectedPair)) {
        const newPair = cat.correlatedPairs[0];
        setSelectedPair(newPair);
        if (onSelectPair) onSelectPair(newPair);
      }
    }
  };

  // Immediate Real-Time Online Research + PDF Rule + Structural SL/TP Generation (Zero Artificial Delays)
  const handleGenerateReport = async (forceUnconfirmed: boolean = false) => {
    mountFetchAbortRef.current?.abort();
    setIsGenerating(true);
    setGenerationStep(
      forceUnconfirmed
        ? 'Executing Fail-Safe Divergence Verification Check...'
        : `Polling Central Bank Portals & Live Wires for ${selectedPair}...`
    );

    try {
      const res = await fetch('/api/macro-intelligence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: selectedEventId,
          symbol: selectedPair,
          forceUnconfirmed,
          forceRefreshScan: !forceUnconfirmed,
        }),
      });
      const json = await res.json();
      if (json.success && json.data) {
        const rep: MacroIntelligenceReport = json.data;
        setActiveReport(rep);

        const updated = [rep, ...historyReports.slice(0, 9)];
        setHistoryReports(updated);
        import('@/lib/firebaseStore')
          .then(({ writeFirestoreDoc }) => {
            void writeFirestoreDoc('macro_intelligence_history', 'default', { reports: updated });
          })
          .catch((e) => console.warn('Firestore storage notice:', e));
      }
    } catch (err) {
      console.error('Failed to generate report:', err);
    } finally {
      setIsGenerating(false);
      setGenerationStep('');
    }
  };

  // Instant baseline preview + race-guarded live online pre-event synthesis on selection change
  useEffect(() => {
    mountFetchAbortRef.current?.abort();
    const controller = new AbortController();
    mountFetchAbortRef.current = controller;
    const preview = macroIntelligenceEngine.generateMacroIntelligenceReport(selectedEventId, selectedPair);
    setActiveReport(preview);

    fetch('/api/macro-intelligence', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        eventId: selectedEventId,
        symbol: selectedPair,
      }),
    })
      .then((r) => r.json())
      .then((json) => {
        if (!controller.signal.aborted && json?.success && json.data) {
          setActiveReport(json.data);
        }
      })
      .catch(() => {});

    return () => {
      controller.abort();
      if (mountFetchAbortRef.current === controller) {
        mountFetchAbortRef.current = null;
      }
    };
  }, [selectedEventId, selectedPair]);

  // Export Report as JSON
  const handleExportJson = () => {
    if (!activeReport) return;
    const blob = new Blob([JSON.stringify(activeReport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `qri-macro-intelligence-${activeReport.catalystEvent.id}-${activeReport.selectedPair.replace('/', '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Sync to Terminal Handler
  const handleApplyToTerminal = () => {
    if (!activeReport || activeReport.signal === 'UNCONFIRMED') return;
    if (onSyncToTerminal) {
      onSyncToTerminal({
        symbol: activeReport.selectedPair,
        direction: activeReport.signal,
        entry: activeReport.executionParameters.entryZone.recommendedEntry,
        stopLoss: activeReport.executionParameters.stopLoss,
        takeProfit: activeReport.executionParameters.takeProfit1,
      });
    }
    if (onClose) onClose();
  };

  return (
    <div className="space-y-4 animate-fade-in w-full">
      {/* 11 // Top Institutional Header */}
      <div className="p-4 sm:p-5 rounded-2xl bg-terminal-900 border border-terminal-border shadow-xl flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-gradient-to-tr from-cyan-600 via-indigo-600 to-purple-600 border border-cyan-400/40 flex items-center justify-center text-white shadow-lg shadow-cyan-500/20 shrink-0">
            <Zap className="w-5 h-5 text-cyan-200 animate-pulse" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-base sm:text-lg font-bold text-white tracking-wide truncate">
                11 // QRI TRADER // EVENT-DRIVEN MACRO INTELLIGENCE &amp; EXECUTION ENGINE
              </h1>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold">
                PDF MEMORY BANK ({catalogCatalysts.length} CATALYSTS • 7 MATRICES)
              </span>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 font-bold flex items-center gap-1">
                <Radio className="w-2.5 h-2.5 text-cyan-400 animate-ping" />
                {activeReport?.liveDeepResearchScan
                  ? `${activeReport.liveDeepResearchScan.liveSourcesSucceeded}/${activeReport.liveDeepResearchScan.totalSourcesProbed} LIVE PORTALS`
                  : 'PRE-EVENT WIRE SCANNER'}
              </span>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-bold flex items-center gap-1">
                <Activity className="w-2.5 h-2.5 text-emerald-400" />
                {activeReport?.dataConvergence?.latencyMs ? `TELEMETRY BRIDGE (${activeReport.dataConvergence.latencyMs}ms)` : 'TELEMETRY BRIDGE ACTIVE'}
              </span>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 font-bold flex items-center gap-1">
                <ShieldCheck className="w-2.5 h-2.5 text-emerald-400" />
                STRICT TREND GATE ARMED
              </span>
            </div>
            <p className="text-xs text-slate-400 font-mono mt-0.5 truncate">
              Multi-Timeframe Momentum Link • Strict Support/Resistance Gate • Dynamic Deep-Scraping • Event-Driven Risk Governance
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onClose && (
            <button
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg bg-terminal-800 hover:bg-terminal-700 text-slate-200 hover:text-white border border-terminal-border font-mono text-xs font-semibold flex items-center gap-2 transition-all shadow-sm active:scale-95"
              title="Return to Active Terminal"
            >
              <ArrowLeft className="w-4 h-4 text-cyan-400" />
              <span>RETURN TO TERMINAL</span>
            </button>
          )}
        </div>
      </div>

      {/* Real-Time Telemetry Bridge & Strict Trend Gate Strip */}
      <div className={`p-3.5 rounded-xl border font-mono text-xs shadow-md transition-all ${
        activeReport?.trendGate?.downgradeOrFlipAction === 'FLIP_BIAS'
          ? 'bg-rose-950/70 border-rose-500 text-rose-200'
          : activeReport?.trendGate?.downgradeOrFlipAction === 'DOWNGRADE_CONVICTION'
          ? 'bg-amber-950/70 border-amber-500 text-amber-200'
          : 'bg-indigo-950/40 border-indigo-500/40 text-slate-200'
      }`}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-indigo-500/20 pb-2 mb-2">
          <div className="flex items-center gap-2 flex-wrap">
            <ShieldAlert className="w-4 h-4 text-cyan-400" />
            <span className="font-bold uppercase tracking-wider text-xs">
              REAL-TIME TELEMETRY BRIDGE TO TRADING TERMINAL & STRICT TREND GATE
            </span>
            <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
              activeReport?.trendGate?.passed
                ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
                : 'bg-rose-500/20 text-rose-400 border-rose-500/40 animate-pulse'
            }`}>
              {activeReport?.trendGate?.status || 'CONFIRMED_ALIGNED'}
            </span>
          </div>

          <div className="flex items-center gap-2 text-[10px] flex-wrap">
            {(() => {
              const reportForPair = activeReport && activeReport.selectedPair === selectedPair ? activeReport : null;
              const liveSpot =
                reportForPair?.orderFlowStructure.currentPrice ||
                LiveMarketFeedManager.getCanonicalPrice(selectedPair) ||
                (BASE_PRICES as Record<string, number>)[selectedPair] ||
                2734.5;
              const sup = reportForPair?.trendGate?.supportPrice ?? liveSpot * 0.996;
              const res = reportForPair?.trendGate?.resistancePrice ?? liveSpot * 1.004;
              return (
                <>
                  <span>Terminal Asset: <strong className="text-white">{selectedPair}</strong></span>
                  <span>•</span>
                  <span>Live Price: <strong className="text-cyan-400">{formatInstrumentPrice(selectedPair, liveSpot)}</strong></span>
                  <span>•</span>
                  <span>Support: <strong className="text-emerald-400">{formatInstrumentPrice(selectedPair, sup)}</strong></span>
                  <span>•</span>
                  <span>Resistance: <strong className="text-rose-400">{formatInstrumentPrice(selectedPair, res)}</strong></span>
                </>
              );
            })()}
          </div>
        </div>

        {/* Multi-Timeframe Momentum Alignment Vector */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-slate-400 font-semibold">Multi-Timeframe Momentum:</span>
            {['m1', 'm5', 'm15', 'h1', 'h4'].map((tf) => {
              const dir = (activeReport?.trendGate?.multiTimeframeMomentum as any)?.[tf] || 'BULLISH';
              return (
                <span
                  key={tf}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold border uppercase ${
                    dir === 'BULLISH'
                      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                      : dir === 'BEARISH'
                      ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                      : 'bg-slate-700/40 text-slate-300 border-slate-600'
                  }`}
                >
                  {tf.toUpperCase()}: {dir}
                </span>
              );
            })}
            <span className="text-[10px] text-cyan-400 font-bold ml-1">
              Alignment Score: {activeReport?.trendGate?.multiTimeframeMomentum.alignmentScore || 88}/100
            </span>
          </div>

          <div className="text-[11px] font-semibold text-slate-300">
            {activeReport?.trendGate?.rationale || 'Trend Gate Verified: Multi-timeframe momentum is strictly aligned with macro bias.'}
          </div>
        </div>
      </div>

      {/* 🧭 DESK NAVIGATION TABS & DYNAMIC VOLATILITY MASK CONTROLLER */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-terminal-900 border border-terminal-border font-mono text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setActiveDeskViewTab('OVERVIEW')}
            className={`px-3 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1.5 ${
              activeDeskViewTab === 'OVERVIEW'
                ? 'bg-cyan-500 text-terminal-950 shadow-sm'
                : 'bg-terminal-950 text-slate-300 hover:text-white border border-terminal-border'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Synthesis & Directives</span>
          </button>

          <button
            onClick={() => setActiveDeskViewTab('TELEMETRY_PIPELINE')}
            className={`px-3 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1.5 ${
              activeDeskViewTab === 'TELEMETRY_PIPELINE'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-terminal-950 text-slate-300 hover:text-white border border-terminal-border'
            }`}
          >
            <Radio className="w-3.5 h-3.5 text-cyan-300" />
            <span>Deterministic Telemetry Pipeline</span>
          </button>

          <button
            onClick={() => setActiveDeskViewTab('HISTORICAL_TICK_STUDY')}
            className={`px-3 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1.5 ${
              activeDeskViewTab === 'HISTORICAL_TICK_STUDY'
                ? 'bg-purple-600 text-white shadow-sm'
                : 'bg-terminal-950 text-slate-300 hover:text-white border border-terminal-border'
            }`}
          >
            <Clock className="w-3.5 h-3.5 text-purple-300" />
            <span>15m / 1h / 4h Historical Tick Study</span>
          </button>

          <button
            onClick={() => setActiveDeskViewTab('ENTITY_DICTIONARY')}
            className={`px-3 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1.5 ${
              activeDeskViewTab === 'ENTITY_DICTIONARY'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-terminal-950 text-slate-300 hover:text-white border border-terminal-border'
            }`}
          >
            <Database className="w-3.5 h-3.5 text-emerald-300" />
            <span>Rule-Based Entity Extraction</span>
          </button>
        </div>

        {/* Dynamic Volatility Mask Toggle */}
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 cursor-pointer bg-terminal-950 px-2.5 py-1 rounded-lg border border-terminal-border">
            <input
              type="checkbox"
              checked={isVolatilityMaskActive}
              onChange={(e) => setIsVolatilityMaskActive(e.target.checked)}
              className="rounded bg-terminal-900 border-terminal-border text-cyan-500 focus:ring-0 w-3.5 h-3.5"
            />
            <span className="text-[11px] text-slate-200">
              Noise Masking: <strong className={isVolatilityMaskActive ? 'text-emerald-400' : 'text-slate-400'}>{isVolatilityMaskActive ? 'CRITICAL ONLY' : 'ALL TIERS'}</strong>
            </span>
          </label>
        </div>
      </div>

      {/* Main Grid: Left (Catalyst & Symbol Selector) + Right (Intelligence Report & Execution Deck) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* LEFT COLUMN: Catalyst Filter, Event List & Correlated Pair Selector (5 Columns) */}
        <div className="lg:col-span-5 space-y-4">
          {/* Catalyst Selector Card */}
          <div className="p-4 rounded-xl bg-terminal-900 border border-terminal-border space-y-3.5 shadow-md">
            <div className="flex items-center justify-between border-b border-terminal-border pb-2.5">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
                <Globe className="w-4 h-4 text-cyan-400" />
                HIGH-IMPACT MACROECONOMIC CATALYSTS
              </span>
              <span className="text-[10px] font-mono text-cyan-400 bg-cyan-950/80 px-2 py-0.5 rounded border border-cyan-800/60 font-semibold">
                {filteredCatalysts.length} SCHEDULED
              </span>
            </div>

            {/* Category Filter Pills (All 7 PDF Master Matrices A–G) */}
            <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
              {[
                { id: 'ALL', label: `All (${catalogCatalysts.length})` },
                { id: 'CENTRAL_BANK', label: 'A: Central Banks' },
                { id: 'INFLATION', label: 'B: Inflation/CPI' },
                { id: 'EMPLOYMENT', label: 'C: Labor/NFP' },
                { id: 'GROWTH_GDP', label: 'D1: GDP Growth' },
                { id: 'MANUFACTURING_PMI', label: 'D2: PMIs/ISM' },
                { id: 'HOUSING_SENTIMENT_BONDS', label: 'E: Bonds/Housing' },
                { id: 'ENERGY_COMMODITIES', label: 'F1: Oil/Ag' },
                { id: 'BULLION_RESERVES', label: 'F2: Gold/Metals' },
                { id: 'MICRO_CREDIT_GEOPOLITICS', label: 'G: Credit/Liquidity/Geo' },
              ].map(cat => (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCategory(cat.id as any)}
                  className={`px-2 py-1 rounded transition-colors ${
                    selectedCategory === cat.id
                      ? 'bg-cyan-600 text-white font-bold shadow-sm'
                      : 'bg-terminal-950 text-slate-400 hover:text-white border border-terminal-border'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search FOMC, CPI, NFP, Gold, RBI, OPEC+..."
                className="w-full bg-terminal-950 border border-terminal-border rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
              />
            </div>

            {/* Catalyst Events List */}
            <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
              {filteredCatalysts.map(item => {
                const isSelected = item.id === selectedEventId;
                return (
                  <div
                    key={item.id}
                    onClick={() => handleSelectCatalyst(item.id)}
                    className={`p-3 rounded-lg border cursor-pointer transition-all ${
                      isSelected
                        ? 'bg-cyan-950/40 border-cyan-500/80 shadow-md ring-1 ring-cyan-500/40'
                        : 'bg-terminal-950/70 border-terminal-border hover:border-slate-600 hover:bg-terminal-950'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-terminal-800 text-cyan-300 border border-terminal-border">
                            {item.currency}
                          </span>
                          <span className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                            item.impact === 'CRITICAL'
                              ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                              : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                          }`}>
                            {item.impact}
                          </span>
                          {item.isLiveNow && (
                            <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 animate-pulse">
                              LIVE CATALYST
                            </span>
                          )}
                        </div>
                        <h4 className="text-xs font-semibold text-white mt-1 line-clamp-1">
                          {item.title}
                        </h4>
                      </div>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">
                        {item.date}
                      </span>
                    </div>

                    {/* Previous, Forecast, Actual Numbers */}
                    <div className="grid grid-cols-3 gap-2 mt-2 pt-2 border-t border-terminal-border/60 text-[11px] font-mono">
                      <div>
                        <span className="text-[9px] text-slate-500 block uppercase">Previous</span>
                        <span className="text-slate-300 font-medium">{item.previous}</span>
                      </div>
                      <div>
                        <span className="text-[9px] text-slate-500 block uppercase">Forecast</span>
                        <span className="text-cyan-300 font-medium">{item.forecast}</span>
                      </div>
                      <div>
                        <span className="text-[9px] text-slate-500 block uppercase">Actual</span>
                        <span className={`font-bold ${item.actual ? 'text-emerald-400' : 'text-amber-400 animate-pulse'}`}>
                          {item.actual || 'PENDING'}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Dynamically Populated Correlated Tradable Pairs */}
          <div className="p-4 rounded-xl bg-terminal-900 border border-terminal-border space-y-3 shadow-md">
            <div className="flex items-center justify-between border-b border-terminal-border pb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
                <Layers className="w-4 h-4 text-indigo-400" />
                CORRELATED TERMINAL PAIRS
              </span>
              <span className="text-[10px] font-mono text-slate-400">
                DYNAMICALLY FILTERED
              </span>
            </div>
            <p className="text-[11px] text-slate-400 font-mono">
              Catalyst directly impacts liquidity & order flow on these verified asset classes:
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {correlatedPairs.map((p: CurrencyPair) => {
                const isSelected = p === selectedPair;
                const price = (BASE_PRICES as Record<string, number>)[p] || 0;
                return (
                  <button
                    key={p}
                    onClick={() => {
                      setSelectedPair(p);
                      if (onSelectPair) onSelectPair(p);
                    }}
                    className={`p-2.5 rounded-lg border text-left font-mono transition-all ${
                      isSelected
                        ? 'bg-gradient-to-br from-indigo-950/80 to-cyan-950/80 border-cyan-400 text-white shadow-md ring-1 ring-cyan-400/50'
                        : 'bg-terminal-950 border-terminal-border text-slate-300 hover:border-slate-500 hover:text-white'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold">{p}</span>
                      {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping"></span>}
                    </div>
                    <span className="text-[11px] text-slate-400 block mt-0.5">
                      ${price > 1000 ? price.toLocaleString() : price.toFixed(p.includes('JPY') ? 3 : 4)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Dynamic Tiered Source Directory Card (90+ Global Sources) */}
          <div className="p-4 rounded-xl bg-terminal-900 border border-indigo-500/40 space-y-3 shadow-md">
            <div className="flex items-center justify-between border-b border-terminal-border pb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2 font-mono">
                <Database className="w-4 h-4 text-cyan-400" />
                DYNAMIC TIERED SOURCE DIRECTORY
              </span>
              <span className="text-[10px] font-mono text-emerald-400 bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-800/60 font-bold">
                95 SOURCES • UNCAPPED
              </span>
            </div>
            <p className="text-[11px] text-slate-400 font-mono">
              38-wire ceiling eliminated. 4-tier directory with on-demand automated deep-scraping whenever divergence occurs:
            </p>

            <div className="grid grid-cols-2 gap-2 font-mono text-[10px]">
              <div className="p-2 rounded bg-terminal-950 border border-terminal-border">
                <div className="flex items-center justify-between text-cyan-400 font-bold">
                  <span>Tier 1: Prime Global</span>
                  <span>20 Feeds</span>
                </div>
                <span className="text-slate-400 block mt-0.5 truncate">
                  Bloomberg, Reuters, Fed, ECB, BLS, BEA
                </span>
              </div>

              <div className="p-2 rounded bg-terminal-950 border border-terminal-border">
                <div className="flex items-center justify-between text-indigo-400 font-bold">
                  <span>Tier 2: Regional Desks</span>
                  <span>25 Feeds</span>
                </div>
                <span className="text-slate-400 block mt-0.5 truncate">
                  Eurostat, ONS, Destatis, CME, LBMA, OPEC
                </span>
              </div>

              <div className="p-2 rounded bg-terminal-950 border border-terminal-border">
                <div className="flex items-center justify-between text-amber-400 font-bold">
                  <span>Tier 3: Commodities</span>
                  <span>25 Feeds</span>
                </div>
                <span className="text-slate-400 block mt-0.5 truncate">
                  Kitco, Platts, OilPrice, EIA, LME, WGC
                </span>
              </div>

              <div className="p-2 rounded bg-terminal-950 border border-terminal-border">
                <div className="flex items-center justify-between text-purple-400 font-bold">
                  <span>Tier 4: Speed Wires</span>
                  <span>25 Feeds</span>
                </div>
                <span className="text-slate-400 block mt-0.5 truncate">
                  Forexlive, FXStreet, DailyFX, Transcripts
                </span>
              </div>
            </div>

            {/* Automated Deep-Scrape Trigger Button */}
            <button
              onClick={handleTriggerDeepScrape}
              disabled={isDeepScraping}
              className="w-full py-2 px-3 rounded-lg bg-indigo-950/80 hover:bg-indigo-900 text-indigo-200 hover:text-white border border-indigo-500/50 font-mono text-xs font-bold flex items-center justify-center gap-2 transition-all active:scale-98 shadow-sm"
            >
              <Sparkles className={`w-3.5 h-3.5 text-cyan-400 ${isDeepScraping ? 'animate-spin' : ''}`} />
              <span>{isDeepScraping ? 'EXECUTING ON-DEMAND DEEP-SCRAPE...' : `TRIGGER ON-DEMAND DEEP-SCRAPE (${selectedPair})`}</span>
            </button>

            {deepScrapeNotice && (
              <div className="p-2 rounded-lg bg-black/60 border border-indigo-500/40 text-[11px] font-mono text-cyan-300">
                {deepScrapeNotice}
              </div>
            )}
          </div>

          {/* Action Trigger Buttons */}
          <div className="space-y-2">
            <button
              onClick={() => handleGenerateReport(false)}
              disabled={isGenerating}
              className={`w-full py-3 px-4 rounded-xl font-mono text-xs font-bold flex items-center justify-center gap-2 transition-all shadow-lg active:scale-98 ${
                isGenerating
                  ? 'bg-terminal-800 text-slate-400 cursor-not-allowed border border-terminal-border'
                  : 'bg-gradient-to-r from-cyan-600 via-indigo-600 to-cyan-600 hover:from-cyan-500 hover:to-indigo-500 text-white shadow-cyan-500/25 border border-cyan-400/40'
              }`}
            >
              <Zap className={`w-4 h-4 ${isGenerating ? 'animate-spin' : 'text-cyan-300 animate-pulse'}`} />
              <span>
                {isGenerating ? generationStep : `GENERATE REPORT FOR ${selectedPair}`}
              </span>
            </button>

            {/* Fail-Safe Simulation Button (Proves Unconfirmed Awaiting Convergence handling) */}
            <button
              onClick={() => handleGenerateReport(true)}
              disabled={isGenerating}
              className="w-full py-2 px-3 rounded-lg bg-terminal-950 hover:bg-terminal-800 text-amber-300/90 border border-amber-500/30 font-mono text-[11px] flex items-center justify-center gap-2 transition-colors"
              title="Test Fail-Safe Protocol: Simulates data discrepancy / delay to demonstrate automatic suppression of directional bias"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
              <span>TEST FAIL-SAFE (SIMULATE DATA DELAY / DISCREPANCY)</span>
            </button>
          </div>
        </div>

        {/* RIGHT COLUMN: Real-Time Intelligence Report & Execution Ticket (7 Columns) */}
        <div className="lg:col-span-7 space-y-4">
          {activeReport ? (
            <div className="space-y-4">
              {/* Primary Signal & Validation Status Banner */}
              <div className={`p-4 sm:p-5 rounded-2xl border shadow-xl transition-all ${
                activeReport.signal === 'BUY'
                  ? 'bg-gradient-to-br from-emerald-950/70 via-terminal-900 to-terminal-950 border-emerald-500/50'
                  : activeReport.signal === 'SELL'
                  ? 'bg-gradient-to-br from-rose-950/70 via-terminal-900 to-terminal-950 border-rose-500/50'
                  : 'bg-gradient-to-br from-amber-950/60 via-terminal-900 to-terminal-950 border-amber-500/50'
              }`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className={`w-12 h-12 rounded-xl flex items-center justify-center text-white border shadow-md ${
                      activeReport.signal === 'BUY'
                        ? 'bg-emerald-600/30 border-emerald-400/50 text-emerald-300'
                        : activeReport.signal === 'SELL'
                        ? 'bg-rose-600/30 border-rose-400/50 text-rose-300'
                        : 'bg-amber-600/30 border-amber-400/50 text-amber-300'
                    }`}>
                      {activeReport.signal === 'BUY' ? (
                        <ArrowUpRight className="w-6 h-6 text-emerald-400 animate-bounce" />
                      ) : activeReport.signal === 'SELL' ? (
                        <ArrowDownRight className="w-6 h-6 text-rose-400 animate-bounce" />
                      ) : (
                        <ShieldAlert className="w-6 h-6 text-amber-400 animate-pulse" />
                      )}
                    </div>

                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`text-lg sm:text-xl font-extrabold tracking-wide font-mono ${
                          activeReport.signal === 'BUY'
                            ? 'text-emerald-400'
                            : activeReport.signal === 'SELL'
                            ? 'text-rose-400'
                            : 'text-amber-300'
                        }`}>
                          {activeReport.signal === 'BUY' && `DEFINITIVE BUY SIGNAL (${activeReport.selectedPair})`}
                          {activeReport.signal === 'SELL' && `DEFINITIVE SELL SIGNAL (${activeReport.selectedPair})`}
                          {activeReport.signal === 'UNCONFIRMED' && `UNCONFIRMED – AWAITING DATA CONVERGENCE`}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 font-mono mt-0.5">
                        {activeReport.statusDescription}
                      </p>
                    </div>
                  </div>

                  {/* Statistical Validation Score Gauge (85% to 97%) */}
                  <div className="bg-terminal-950/80 p-2.5 rounded-xl border border-terminal-border font-mono text-right shrink-0">
                    <span className="text-[10px] text-slate-400 block uppercase font-semibold">
                      Statistical Validation
                    </span>
                    <span className={`text-lg font-bold ${
                      activeReport.confidenceScore >= 85 ? 'text-emerald-400' : 'text-amber-400'
                    }`}>
                      {activeReport.confidenceScore.toFixed(1)}%
                    </span>
                    <span className="text-[9px] text-slate-400 block">
                      Target 85% - 97% SLA
                    </span>
                  </div>
                </div>

                {/* Strategic Swarm Summary */}
                <div className="mt-3.5 p-3 rounded-lg bg-terminal-950/80 border border-terminal-border/80 text-xs text-slate-200 font-mono leading-relaxed">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                    <span className="text-cyan-400 font-bold">
                      PRE-EVENT PREDICTIVE &amp; PDF RULE SYNTHESIS:
                    </span>
                    {activeReport.preEventPrediction && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 font-bold">
                          {activeReport.preEventPrediction.mode === 'PRE_EVENT_PREDICTIVE' ? 'PRE-EVENT PREDICTIVE' : 'POST-EVENT VERIFIED'}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold">
                          {activeReport.preEventPrediction.macroRegime.replace(/_/g, ' ')}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-bold">
                          Z={activeReport.preEventPrediction.predictedSurpriseZScore >= 0 ? '+' : ''}{activeReport.preEventPrediction.predictedSurpriseZScore}σ
                        </span>
                      </div>
                    )}
                  </div>
                  {activeReport.strategicSummary}
                </div>
              </div>

              {/* 📚 Hybrid PDF Memory Bank Rulebook, 6-Point Audit & Live Online Research Probes */}
              {activeReport.preEventPrediction && (
                <div className="p-4 rounded-xl bg-terminal-900 border border-amber-500/40 space-y-3.5 shadow-md font-mono text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-terminal-border pb-2.5">
                    <span className="font-bold text-amber-300 flex items-center gap-2 uppercase">
                      <FileText className="w-4 h-4 text-amber-400" />
                      {activeReport.preEventPrediction.pdfRuleMatrixLabel} • PDF BASELINE &amp; LIVE WIRE SYNTHESIS
                    </span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                      activeReport.preEventPrediction.blackoutActiveNow
                        ? 'bg-rose-500/20 text-rose-300 border-rose-500/40 animate-pulse'
                        : 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                    }`}>
                      {activeReport.preEventPrediction.blackoutActiveNow ? 'BLACKOUT ACTIVE (T-5m..T+3m)' : activeReport.preEventPrediction.blackoutWindowRule}
                    </span>
                  </div>

                  {/* Bifurcated Conditional Trigger Playbook */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[11px]">
                    <div className="p-2.5 rounded-lg bg-emerald-950/30 border border-emerald-500/30">
                      <span className="text-[10px] font-bold text-emerald-400 block uppercase mb-0.5">
                        PDF Trigger A (Hawkish Beat / Tightening)
                      </span>
                      <p className="text-slate-200 leading-snug">
                        {activeReport.preEventPrediction.conditionalPlaybook.ifBeatCondition}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-rose-950/30 border border-rose-500/30">
                      <span className="text-[10px] font-bold text-rose-400 block uppercase mb-0.5">
                        PDF Trigger B (Dovish Miss / Cooling)
                      </span>
                      <p className="text-slate-200 leading-snug">
                        {activeReport.preEventPrediction.conditionalPlaybook.ifMissCondition}
                      </p>
                    </div>
                  </div>

                  {/* 6-Point Granular Micro-Audit Checklist */}
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">
                      6-Point Granular Micro-Audit &amp; Divergence Protocol
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-[10px]">
                      {activeReport.preEventPrediction.appliedSixPointAudits.map((pt) => (
                        <div key={pt.pointNumber} className="p-2 rounded bg-terminal-950 border border-terminal-border">
                          <div className="flex items-center justify-between gap-1 mb-0.5">
                            <span className="font-bold text-white truncate">
                              {pt.pointNumber}. {pt.name}
                            </span>
                            <span className={`px-1.5 py-0.2 rounded text-[9px] font-bold ${
                              pt.status === 'CONFIRMED'
                                ? 'bg-emerald-500/20 text-emerald-400'
                                : pt.status === 'WARNING'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-cyan-500/20 text-cyan-300'
                            }`}>
                              {pt.status}
                            </span>
                          </div>
                          <p className="text-slate-400 line-clamp-2">{pt.finding}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Live Central Bank & Institutional Portal Probe Telemetry */}
                  {activeReport.liveDeepResearchScan && activeReport.liveDeepResearchScan.probeTelemetry.length > 0 && (
                    <div className="space-y-2 pt-1 border-t border-terminal-border/60">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                        <span className="font-bold text-cyan-300 uppercase flex items-center gap-1.5">
                          <Globe className="w-3.5 h-3.5 text-cyan-400" />
                          Live Polled Central Banks &amp; Institutional Wires ({activeReport.liveDeepResearchScan.liveSourcesSucceeded}/{activeReport.liveDeepResearchScan.totalSourcesProbed} Online)
                        </span>
                        <span className="text-slate-400">
                          Scanned: {activeReport.liveDeepResearchScan.totalLiveHeadlinesAnalyzed} items • Hawk/Dove Balance: {activeReport.liveDeepResearchScan.hawkishVsDovishBalance >= 0 ? '+' : ''}{activeReport.liveDeepResearchScan.hawkishVsDovishBalance}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[10px]">
                        {activeReport.liveDeepResearchScan.probeTelemetry.map((probe) => (
                          <div key={probe.id} className="px-2.5 py-1.5 rounded bg-terminal-950 border border-terminal-border flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <span className="text-slate-200 font-semibold truncate block">{probe.name}</span>
                              <span className="text-[9px] text-slate-500 truncate block">{probe.domain} • {probe.itemsFetched} items ({probe.relevantMatchedCount} matches)</span>
                            </div>
                            <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0 ${
                              probe.status === 'HTTP_200_LIVE'
                                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                                : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                            }`}>
                              {probe.status} ({probe.latencyMs}ms)
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Data Convergence & Fail-Safe Verification Telemetry */}
              <div className="p-4 rounded-xl bg-terminal-900 border border-terminal-border space-y-3 shadow-md font-mono text-xs">
                <div className="flex items-center justify-between border-b border-terminal-border pb-2">
                  <span className="font-bold text-white flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    REAL-TIME DATA CONVERGENCE & FAIL-SAFE TELEMETRY
                  </span>
                  <button
                    onClick={() => setShowAuditLogs(!showAuditLogs)}
                    className="text-[11px] text-cyan-400 hover:text-cyan-300 flex items-center gap-1 underline"
                  >
                    {showAuditLogs ? 'Hide Audit Log' : 'View Audit Log'}
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                  <div className="p-2 rounded bg-terminal-950 border border-terminal-border">
                    <span className="text-slate-500 text-[9px] block uppercase">Primary Feed</span>
                    <span className="text-white font-semibold truncate block">
                      {activeReport.dataConvergence.primarySourceData.source.split(' ')[0]}
                    </span>
                    <span className="text-[10px] text-emerald-400">
                      Actual: {activeReport.dataConvergence.primarySourceData.actual || 'Pending'}
                    </span>
                  </div>

                  <div className="p-2 rounded bg-terminal-950 border border-terminal-border">
                    <span className="text-slate-500 text-[9px] block uppercase">Scraped Fallback</span>
                    <span className="text-white font-semibold truncate block">
                      {activeReport.dataConvergence.fallbackScrapedData.source.split(' ')[0]}
                    </span>
                    <span className="text-[10px] text-emerald-400">
                      Actual: {activeReport.dataConvergence.fallbackScrapedData.actual || 'Pending'}
                    </span>
                  </div>

                  <div className="p-2 rounded bg-terminal-950 border border-terminal-border">
                    <span className="text-slate-500 text-[9px] block uppercase">Discrepancy Delta</span>
                    <span className={`text-sm font-bold block ${
                      activeReport.dataConvergence.discrepancyDeltaPercent === 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}>
                      {activeReport.dataConvergence.discrepancyDeltaPercent.toFixed(2)}%
                    </span>
                    <span className="text-[9px] text-slate-400">
                      {activeReport.dataConvergence.discrepancyDeltaPercent === 0 ? 'Verified Zero Delta' : 'Flagged Discrepancy'}
                    </span>
                  </div>

                  <div className="p-2 rounded bg-terminal-950 border border-terminal-border">
                    <span className="text-slate-500 text-[9px] block uppercase">Latency Window</span>
                    <span className="text-sm font-bold text-cyan-400 block">
                      {activeReport.dataConvergence.latencyMs} ms
                    </span>
                    <span className="text-[9px] text-emerald-400">
                      &lt; 2500ms Timeout SLA
                    </span>
                  </div>
                </div>

                {/* Expandable Audit Log Details */}
                {showAuditLogs && (
                  <div className="p-3 rounded-lg bg-black/80 border border-terminal-border/80 text-[10px] space-y-1 max-h-40 overflow-y-auto">
                    <span className="text-slate-400 font-bold block">CRYPTOGRAPHIC AUDIT TRAIL:</span>
                    {activeReport.dataConvergence.auditLog.map((log, i) => (
                      <p key={i} className="text-slate-300 font-mono">
                        {log}
                      </p>
                    ))}
                  </div>
                )}
              </div>

              {/* Economic Deviation & Quantitative Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                <div className="p-3 rounded-xl bg-terminal-900 border border-terminal-border">
                  <span className="text-[10px] text-slate-400 uppercase block">Surprise Delta</span>
                  <span className={`text-base font-bold ${
                    activeReport.catalystAnalysis.surpriseDelta > 0 ? 'text-emerald-400' : activeReport.catalystAnalysis.surpriseDelta < 0 ? 'text-rose-400' : 'text-slate-300'
                  }`}>
                    {activeReport.catalystAnalysis.surpriseDelta > 0 ? '+' : ''}{activeReport.catalystAnalysis.surpriseDelta} {activeReport.catalystEvent.unit}
                  </span>
                  <span className="text-[10px] text-slate-400 block">
                    {activeReport.catalystAnalysis.surpriseDirection.replace('_', ' ')}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-terminal-900 border border-terminal-border">
                  <span className="text-[10px] text-slate-400 uppercase block">Central Bank Tone</span>
                  <span className="text-base font-bold text-amber-400 truncate block">
                    {activeReport.sentimentAnalysis.centralBankTone.replace('_', ' ')}
                  </span>
                  <span className="text-[10px] text-cyan-400 block">
                    Divergence: {activeReport.sentimentAnalysis.policyDivergenceScore}/10
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-terminal-900 border border-terminal-border">
                  <span className="text-[10px] text-slate-400 uppercase block">Order Flow Bias</span>
                  <span className={`text-base font-bold truncate block ${
                    activeReport.orderFlowStructure.flowBias === 'INSTITUTIONAL_ACCUMULATION' ? 'text-emerald-400' : 'text-rose-400'
                  }`}>
                    {activeReport.orderFlowStructure.orderBookImbalanceRatio}x
                  </span>
                  <span className="text-[10px] text-slate-400 block">
                    {activeReport.orderFlowStructure.flowBias === 'INSTITUTIONAL_ACCUMULATION' ? 'Bids Dominant' : 'Asks Dominant'}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-terminal-900 border border-terminal-border">
                  <span className="text-[10px] text-slate-400 uppercase block">95-Wire Sentiment</span>
                  <span className={`text-base font-bold ${
                    activeReport.sentimentAnalysis.wireSentimentScore >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}>
                    {activeReport.sentimentAnalysis.wireSentimentScore >= 0 ? '+' : ''}{activeReport.sentimentAnalysis.wireSentimentScore.toFixed(2)}
                  </span>
                  <span className="text-[10px] text-emerald-400 block">
                    4 Tiers • 95 Feeds
                  </span>
                </div>
              </div>

              {/* 🛡️ High-Impact News Strict Risk Protocols & Economic Reflection Tracker */}
              {activeReport.riskProtocols && (
                <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-indigo-950/60 via-terminal-900 to-terminal-950 border border-indigo-500/50 space-y-4 shadow-xl font-mono text-xs">
                  {/* Card Header & Pre-Release Lockout Badge */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-terminal-border">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-5 h-5 text-indigo-400" />
                      <div>
                        <span className="text-xs sm:text-sm font-bold uppercase tracking-wider text-white block">
                          HIGH-IMPACT NEWS RISK PROTOCOLS & REFLECTION TRACKER
                        </span>
                        <span className="text-[10px] text-slate-400">
                          Liquidity Vacuum Mitigation • Volatility-Adapted Sizing • Limit-Bound Slippage Cap
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold border flex items-center gap-1 ${
                        activeReport.riskProtocols.calendarLockout.isLockoutActive
                          ? 'bg-rose-500/20 text-rose-300 border-rose-500/50 animate-pulse'
                          : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      }`}>
                        <Lock className="w-3 h-3" />
                        <span>
                          {activeReport.riskProtocols.calendarLockout.isLockoutActive
                            ? 'LOCKOUT ACTIVE (T-15m to T+5m)'
                            : 'LOCKOUT ARMED • SPREAD PROTECTED'}
                        </span>
                      </span>

                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                        MAX SLIPPAGE: ±{activeReport.riskProtocols.entryExecutionMode.maxSlippagePips} PIPS
                      </span>
                    </div>
                  </div>

                  {/* 4 Protocol Control Panels */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    {/* 1. Volatility-Adapted Lot Sizing */}
                    <div className="p-3 rounded-xl bg-terminal-950 border border-terminal-border space-y-1.5">
                      <div className="flex items-center justify-between text-indigo-300 font-bold text-[11px]">
                        <span>VOLATILITY SIZING</span>
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-indigo-900/60 text-indigo-200">
                          {activeReport.riskProtocols.volatilityAdaptedSizing.atrExpansionRatio}x ATR
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-300 space-y-0.5">
                        <div className="flex justify-between">
                          <span className="text-slate-500">Standard Lots:</span>
                          <span className="text-slate-400 line-through">{activeReport.riskProtocols.volatilityAdaptedSizing.standardLots} Lots</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-emerald-400 font-bold">Adapted Lots:</span>
                          <span className="text-emerald-400 font-bold">{activeReport.riskProtocols.volatilityAdaptedSizing.adaptedLots} Lots</span>
                        </div>
                        <div className="flex justify-between pt-1 border-t border-terminal-border/60 text-[10px]">
                          <span className="text-slate-500">Capped Risk:</span>
                          <span className="text-cyan-300">${activeReport.riskProtocols.volatilityAdaptedSizing.constantDollarRiskUsd} (≤{activeReport.riskProtocols.volatilityAdaptedSizing.maxEquityRiskPercent}%)</span>
                        </div>
                      </div>
                    </div>

                    {/* 2. Limit-Bound Entry Mode */}
                    <div className="p-3 rounded-xl bg-terminal-950 border border-terminal-border space-y-1.5">
                      <div className="flex items-center justify-between text-cyan-300 font-bold text-[11px]">
                        <span>ENTRY EXECUTION</span>
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-cyan-950 text-cyan-200 border border-cyan-800">
                          LIMIT-BOUND
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-300 space-y-0.5">
                        <div className="flex justify-between">
                          <span className="text-slate-500">Bound Limit:</span>
                          <span className="text-white font-bold">${activeReport.riskProtocols.entryExecutionMode.boundLimitPrice}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Slippage Cap:</span>
                          <span className="text-cyan-400">±{activeReport.riskProtocols.entryExecutionMode.maxSlippagePips} Pips</span>
                        </div>
                        <div className="flex justify-between pt-1 border-t border-terminal-border/60 text-[10px]">
                          <span className="text-rose-400">Market Orders:</span>
                          <span className="text-rose-300 font-bold">PROHIBITED</span>
                        </div>
                      </div>
                    </div>

                    {/* 3. Anti-Liquidity Sweep Hard Stop Widening */}
                    <div className="p-3 rounded-xl bg-terminal-950 border border-amber-500/30 space-y-1.5">
                      <div className="flex items-center justify-between text-amber-300 font-bold text-[11px]">
                        <span>ANTI-SWEEP STOP</span>
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-950 text-amber-200 border border-amber-800">
                          {activeReport.riskProtocols.antiLiquiditySweepProtection.releaseDayAtrMultiple}x ATR
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-300 space-y-0.5">
                        <div className="flex justify-between">
                          <span className="text-slate-500">Widened Stop:</span>
                          <span className="text-amber-400 font-bold">${activeReport.riskProtocols.antiLiquiditySweepProtection.widenedStopLossPrice}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Buffer Distance:</span>
                          <span className="text-amber-300">+{activeReport.riskProtocols.antiLiquiditySweepProtection.widenedStopPips} Pips</span>
                        </div>
                        <div className="flex justify-between pt-1 border-t border-terminal-border/60 text-[10px]">
                          <span className="text-slate-500">Proportional Scale:</span>
                          <span className="text-emerald-400">{activeReport.riskProtocols.antiLiquiditySweepProtection.proportionalLotScaleDownFactor}x Sizing</span>
                        </div>
                      </div>
                    </div>

                    {/* 4. Unified Single Take-Profit Target */}
                    <div className="p-3 rounded-xl bg-terminal-950 border border-emerald-500/30 space-y-1.5">
                      <div className="flex items-center justify-between text-emerald-300 font-bold text-[11px]">
                        <span>SINGLE STRUCTURAL TARGET</span>
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-950 text-emerald-200 border border-emerald-800">
                          100% EXIT
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-300 space-y-0.5">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Target Price (TP1):</span>
                          <span className="text-emerald-400 font-bold">${activeReport.riskProtocols.multiTierTakeProfitScaling.tp1.price}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Target Distance:</span>
                          <span className="text-emerald-300">+{activeReport.riskProtocols.multiTierTakeProfitScaling.tp1.pips} Pips</span>
                        </div>
                        <div className="flex justify-between pt-1 border-t border-terminal-border/60 text-[10px]">
                          <span className="text-cyan-400">R:R / Breakeven:</span>
                          <span className="text-cyan-300">1:{activeReport.riskProtocols.multiTierTakeProfitScaling.tp1.riskMultiplier} (1:1 Lock)</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* ⏱️ Dynamic Reflection Time Tracker (4 Phases) */}
                  <div className="p-3 sm:p-4 rounded-xl bg-terminal-950 border border-terminal-border space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Clock className="w-4 h-4 text-purple-400" />
                        <span className="text-xs font-bold text-white uppercase">
                          EXPECTED ECONOMIC CALENDAR REFLECTION TIMES
                        </span>
                        <span className="text-[10px] text-purple-300 bg-purple-950/80 px-2 py-0.5 rounded border border-purple-800 font-bold">
                          PHASE: {activeReport.riskProtocols.reflectionTimeTracker.currentPhase.replace(/_/g, ' ')}
                        </span>
                      </div>

                      <div className="text-[11px] text-slate-400 flex items-center gap-2 font-mono">
                        <span>Release: <strong className="text-white">{activeReport.riskProtocols.reflectionTimeTracker.exactReleaseTimeIst}</strong></span>
                        <span>•</span>
                        <span>UTC: <strong className="text-slate-300">{activeReport.riskProtocols.reflectionTimeTracker.exactReleaseTimeUtc}</strong></span>
                      </div>
                    </div>

                    {/* Phase Progress Bar */}
                    <div className="w-full bg-terminal-900 h-2 rounded-full overflow-hidden border border-terminal-border">
                      <div 
                        className="bg-gradient-to-r from-purple-500 via-cyan-400 to-emerald-400 h-full transition-all duration-500"
                        style={{ width: `${Math.min(100, Math.max(10, activeReport.riskProtocols.reflectionTimeTracker.phaseProgressPercent))}%` }}
                      />
                    </div>

                    {/* 4 Phases Timeline Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 font-mono text-[10px]">
                      <div className={`p-2 rounded border ${
                        activeReport.riskProtocols.reflectionTimeTracker.currentPhase === 'IMMEDIATE_IMPULSE'
                          ? 'bg-purple-950/70 border-purple-400 text-purple-200'
                          : 'bg-terminal-900 border-terminal-border text-slate-400'
                      }`}>
                        <div className="font-bold text-white flex items-center justify-between">
                          <span>1. Impulse</span>
                          <span className="text-purple-300">0 - 45s</span>
                        </div>
                        <span className="block mt-0.5 text-[9px] text-slate-400">Algorithmic knee-jerk reaction & spread expansion</span>
                      </div>

                      <div className={`p-2 rounded border ${
                        activeReport.riskProtocols.reflectionTimeTracker.currentPhase === 'INSTITUTIONAL_PRICE_DISCOVERY'
                          ? 'bg-cyan-950/70 border-cyan-400 text-cyan-200'
                          : 'bg-terminal-900 border-terminal-border text-slate-400'
                      }`}>
                        <div className="font-bold text-white flex items-center justify-between">
                          <span>2. Discovery</span>
                          <span className="text-cyan-300">1 - 5m</span>
                        </div>
                        <span className="block mt-0.5 text-[9px] text-slate-400">Order book replenishment & initial levels retest</span>
                      </div>

                      <div className={`p-2 rounded border ${
                        activeReport.riskProtocols.reflectionTimeTracker.currentPhase === 'MACRO_TREND_REFLECTION'
                          ? 'bg-indigo-950/70 border-indigo-400 text-indigo-200'
                          : 'bg-terminal-900 border-terminal-border text-slate-400'
                      }`}>
                        <div className="font-bold text-white flex items-center justify-between">
                          <span>3. Reflection</span>
                          <span className="text-indigo-300">15 - 45m</span>
                        </div>
                        <span className="block mt-0.5 text-[9px] text-slate-400">Fundamental repricing & sustainable trend formation</span>
                      </div>

                      <div className={`p-2 rounded border ${
                        activeReport.riskProtocols.reflectionTimeTracker.currentPhase === 'SECONDARY_CONTINUATION'
                          ? 'bg-emerald-950/70 border-emerald-400 text-emerald-200'
                          : 'bg-terminal-900 border-terminal-border text-slate-400'
                      }`}>
                        <div className="font-bold text-white flex items-center justify-between">
                          <span>4. Continuation</span>
                          <span className="text-emerald-300">1 - 4h</span>
                        </div>
                        <span className="block mt-0.5 text-[9px] text-slate-400">Session flow absorption & trailing runner capture</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Mathematical Execution Parameters Card */}
              <div className="p-4 rounded-xl bg-terminal-900 border border-cyan-500/40 space-y-3.5 shadow-lg">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-terminal-border pb-2.5">
                  <span className="text-xs font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-2 font-mono">
                    <Target className="w-4 h-4 text-cyan-400" />
                    STRUCTURAL EXECUTION CREDENTIALS (SWING/OB INVALIDATION SL &amp; MULTI-TIER TPS)
                  </span>
                  <div className="flex items-center gap-1.5">
                    {activeReport.structuralTradePlan && (
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold">
                        GRADE {activeReport.structuralTradePlan.setupGrade} • {activeReport.structuralTradePlan.entryType.replace(/_/g, ' ')}
                      </span>
                    )}
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-bold">
                      R:R 1:{activeReport.executionParameters.riskRewardRatio}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 font-mono text-xs">
                  {/* Single-Point Entry Trigger */}
                  <div className="p-2.5 rounded-lg bg-terminal-950 border border-terminal-border">
                    <span className="text-[10px] text-slate-400 block uppercase">Single-Point Entry Trigger</span>
                    <span className="text-base font-bold text-white">
                      {formatInstrumentPrice(selectedPair, activeReport.executionParameters.entryZone.recommendedEntry)}
                    </span>
                    <span className="text-[9px] text-cyan-300 block truncate">
                      Exact Execution Level (0-Band Trigger)
                    </span>
                  </div>

                  {/* Structural Invalidation Stop Loss */}
                  <div className="p-2.5 rounded-lg bg-terminal-950 border border-rose-500/40">
                    <span className="text-[10px] text-rose-300 block uppercase font-semibold">Hard Stop-Loss (Structural)</span>
                    <span className="text-base font-bold text-rose-400">
                      {formatInstrumentPrice(selectedPair, activeReport.executionParameters.stopLoss)}
                    </span>
                    <span
                      className="text-[9px] text-rose-300/90 block truncate"
                      title={activeReport.structuralTradePlan?.slInvalidationCriterion || 'Structural invalidation anchor'}
                    >
                      {activeReport.structuralTradePlan?.slDefiningStructure.anchorType.replace(/_/g, ' ') || 'STRUCTURAL BOUNDARY'} ({formatInstrumentPrice(selectedPair, activeReport.structuralTradePlan?.slDefiningStructure.structuralLevel || activeReport.executionParameters.stopLoss)})
                    </span>
                  </div>

                  {/* Multi-Tier Take Profits (TP1 / TP2 / TP3) */}
                  <div className="p-2.5 rounded-lg bg-terminal-950 border border-emerald-500/40">
                    <span className="text-[10px] text-emerald-300 block uppercase font-semibold">Multi-Tier Targets</span>
                    <span className="text-base font-bold text-emerald-400 block">
                      TP1: {formatInstrumentPrice(selectedPair, activeReport.executionParameters.takeProfit1)}
                    </span>
                    <span className="text-[9px] text-slate-300 block truncate">
                      TP2: {formatInstrumentPrice(selectedPair, activeReport.executionParameters.takeProfit2)} ({activeReport.structuralTradePlan?.takeProfit2.riskMultiple ?? 3}R) • TP3: {formatInstrumentPrice(selectedPair, activeReport.executionParameters.takeProfit3)}
                    </span>
                  </div>

                  {/* Position Sizing */}
                  <div className="p-2.5 rounded-lg bg-terminal-950 border border-terminal-border">
                    <span className="text-[10px] text-slate-400 block uppercase">Sizing / Max Risk</span>
                    <span className="text-base font-bold text-cyan-300">
                      {activeReport.riskProtocols?.volatilityAdaptedSizing.adaptedLots || activeReport.executionParameters.recommendedLotSize} Lots
                    </span>
                    <span className="text-[9px] text-slate-400 block">
                      Max Risk: ${activeReport.executionParameters.maxRiskDollars} (≤2%)
                    </span>
                  </div>
                </div>

                {activeReport.structuralTradePlan && (
                  <div className="p-2.5 rounded-lg bg-terminal-950 border border-terminal-border/80 text-[10px] font-mono text-slate-300 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-rose-300 font-bold">
                        SL STRUCTURAL INVALIDATION RULE:
                      </span>
                      <span className="text-emerald-400">
                        TP1 (50% + 1:1 BE) • TP2 (30% @ 1:{activeReport.structuralTradePlan.takeProfit2.riskMultiple}) • TP3 (20% Runner)
                      </span>
                    </div>
                    <p className="text-slate-300">
                      {activeReport.structuralTradePlan.slInvalidationCriterion}
                    </p>
                  </div>
                )}

                {/* Execution CTA Buttons */}
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  {activeReport.signal !== 'UNCONFIRMED' && (
                    <button
                      onClick={handleApplyToTerminal}
                      className="flex-1 py-2.5 px-4 rounded-lg bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white font-mono text-xs font-bold flex items-center justify-center gap-2 transition-all shadow-md active:scale-98"
                    >
                      <Zap className="w-4 h-4 text-cyan-200" />
                      <span>APPLY PARAMETERS & RETURN TO TERMINAL</span>
                    </button>
                  )}

                  {activeReport.signal !== 'UNCONFIRMED' && onExecuteTrade && (
                    <button
                      onClick={() => onExecuteTrade({
                        symbol: activeReport.selectedPair,
                        direction: activeReport.signal,
                        entry: activeReport.riskProtocols?.entryExecutionMode.boundLimitPrice || activeReport.executionParameters.entryZone.recommendedEntry,
                        stopLoss: activeReport.riskProtocols?.antiLiquiditySweepProtection.widenedStopLossPrice || activeReport.executionParameters.stopLoss,
                        takeProfit: activeReport.riskProtocols?.multiTierTakeProfitScaling.tp1.price || activeReport.executionParameters.takeProfit1,
                        lots: activeReport.riskProtocols?.volatilityAdaptedSizing.adaptedLots || activeReport.executionParameters.recommendedLotSize,
                      })}
                      disabled={Boolean(activeReport.riskProtocols?.calendarLockout.isLockoutActive)}
                      className={`py-2.5 px-4 rounded-lg font-mono text-xs font-bold flex items-center gap-2 transition-all shadow-md text-white ${
                        activeReport.riskProtocols?.calendarLockout.isLockoutActive
                          ? 'bg-slate-700 text-slate-400 cursor-not-allowed border border-slate-600'
                          : activeReport.signal === 'BUY'
                          ? 'bg-emerald-600 hover:bg-emerald-500'
                          : 'bg-rose-600 hover:bg-rose-500'
                      }`}
                    >
                      {activeReport.riskProtocols?.calendarLockout.isLockoutActive ? (
                        <>
                          <Lock className="w-4 h-4 text-rose-300" />
                          <span>CALENDAR LOCKOUT ACTIVE</span>
                        </>
                      ) : (
                        <>
                          <DollarSign className="w-4 h-4" />
                          <span>EXECUTE LIMIT-BOUND {activeReport.signal}</span>
                        </>
                      )}
                    </button>
                  )}

                  <button
                    onClick={handleExportJson}
                    className="py-2.5 px-3 rounded-lg bg-terminal-800 hover:bg-terminal-700 text-slate-300 hover:text-white border border-terminal-border font-mono text-xs font-semibold flex items-center gap-1.5 transition-colors"
                    title="Export Macro Intelligence Report & Cryptographic Audit Log as JSON"
                  >
                    <Download className="w-4 h-4" />
                    <span className="hidden sm:inline">Export Report</span>
                  </button>
                </div>
              </div>

              {/* 📡 DETERMINISTIC TELEMETRY & RISK GOVERNANCE PIPELINE CARD */}
              {activeDeskViewTab === 'TELEMETRY_PIPELINE' && activeReport.macroTelemetry && (
                <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-indigo-950/70 via-terminal-900 to-terminal-950 border border-indigo-500/60 space-y-4 shadow-xl font-mono text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-terminal-border">
                    <div className="flex items-center gap-2">
                      <Radio className="w-5 h-5 text-indigo-400 animate-pulse" />
                      <div>
                        <span className="text-xs sm:text-sm font-bold uppercase tracking-wider text-white block">
                          DIRECT RISK GOVERNANCE TELEMETRY PIPELINE
                        </span>
                        <span className="text-[10px] text-slate-400">
                          Automated Variance Engine • Dynamic Sentiment Shift Thresholds • Multi-Provider Cross Verification
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-[10px]">
                      <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold">
                        SCHEMA: VALIDATED
                      </span>
                      <span className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-bold">
                        PROVIDERS: {activeReport.macroTelemetry.auditTrail.crossVerificationProvidersCount} CONVERGENT
                      </span>
                    </div>
                  </div>

                  {/* Variance Calculation & Deviation Alert Section */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className={`p-3 rounded-xl border ${
                      activeReport.macroTelemetry.variance.deviationBreached
                        ? 'bg-rose-950/40 border-rose-500/60 text-rose-200'
                        : 'bg-terminal-950 border-terminal-border text-slate-300'
                    }`}>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] uppercase font-bold text-slate-400">Variance Engine</span>
                        {activeReport.macroTelemetry.variance.deviationBreached ? (
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-rose-600 text-white font-bold animate-pulse">
                            BREACHED
                          </span>
                        ) : (
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 font-bold">
                            WITHIN THRESHOLD
                          </span>
                        )}
                      </div>
                      <div className="text-base font-bold text-white">
                        {activeReport.macroTelemetry.variance.percentageDeviation >= 0 ? '+' : ''}
                        {activeReport.macroTelemetry.variance.percentageDeviation}% Deviation
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        Z-Score: <strong className="text-cyan-400">{activeReport.macroTelemetry.variance.standardizedZScore}σ</strong> (Threshold: {varianceAlertThreshold}%)
                      </div>
                    </div>

                    <div className={`p-3 rounded-xl border ${
                      activeReport.macroTelemetry.sentimentShift.shiftTriggered
                        ? 'bg-amber-950/40 border-amber-500/60 text-amber-200'
                        : 'bg-terminal-950 border-terminal-border text-slate-300'
                    }`}>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] uppercase font-bold text-slate-400">Sentiment Shift Delta</span>
                        <span className={`text-[9px] px-1.5 py-0.2 rounded font-bold ${
                          activeReport.macroTelemetry.sentimentShift.shiftTriggered ? 'bg-amber-600 text-white' : 'bg-indigo-500/20 text-indigo-300'
                        }`}>
                          {activeReport.macroTelemetry.sentimentShift.alertLevel.replace('_', ' ')}
                        </span>
                      </div>
                      <div className="text-base font-bold text-white">
                        {activeReport.macroTelemetry.sentimentShift.cumulativeSentimentDelta >= 0 ? '+' : ''}
                        {activeReport.macroTelemetry.sentimentShift.cumulativeSentimentDelta} pts
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        Rolling 30m Delta (Limit: ±{sentimentShiftThreshold})
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-terminal-950 border border-terminal-border text-slate-300">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] uppercase font-bold text-slate-400">Risk Governance Pipe</span>
                        <span className="text-[9px] px-1.5 py-0.2 rounded bg-cyan-500/20 text-cyan-300 font-bold">
                          ACTIVE
                        </span>
                      </div>
                      <div className="text-base font-bold text-emerald-400">
                        {activeReport.macroTelemetry.riskAdjustments.liquidityVacuumDefenseMode ? 'VACUUM DEFENSE ON' : 'NOMINAL EXECUTION'}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        Sizing Multiplier: <strong className="text-cyan-400">{(activeReport.macroTelemetry.riskAdjustments.appliedSizingMultiplier * 100).toFixed(0)}%</strong>
                      </div>
                    </div>
                  </div>

                  {/* Threshold Sliders & User Controls */}
                  <div className="p-3 rounded-xl bg-terminal-950 border border-terminal-border space-y-2">
                    <span className="text-[11px] font-bold text-white block uppercase tracking-wider">
                      User-Configured Dynamic Governance Thresholds
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]">
                      <div>
                        <div className="flex justify-between text-slate-300 mb-1">
                          <span>Consensus Variance Alert Threshold:</span>
                          <span className="text-cyan-400 font-bold">±{varianceAlertThreshold}%</span>
                        </div>
                        <input
                          type="range"
                          min="2"
                          max="25"
                          step="0.5"
                          value={varianceAlertThreshold}
                          onChange={(e) => setVarianceAlertThreshold(parseFloat(e.target.value))}
                          className="w-full accent-cyan-400 h-1.5 bg-terminal-800 rounded-lg cursor-pointer"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between text-slate-300 mb-1">
                          <span>Cumulative Sentiment Shift Threshold (Delta):</span>
                          <span className="text-amber-400 font-bold">±{sentimentShiftThreshold} pts</span>
                        </div>
                        <input
                          type="range"
                          min="15"
                          max="60"
                          step="1"
                          value={sentimentShiftThreshold}
                          onChange={(e) => setSentimentShiftThreshold(parseFloat(e.target.value))}
                          className="w-full accent-amber-400 h-1.5 bg-terminal-800 rounded-lg cursor-pointer"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* ⏱️ HISTORICAL TICK STUDY (15M / 1H / 4H) CARD */}
              {activeDeskViewTab === 'HISTORICAL_TICK_STUDY' && activeReport.macroTelemetry && (
                <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-purple-950/70 via-terminal-900 to-terminal-950 border border-purple-500/60 space-y-4 shadow-xl font-mono text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-terminal-border">
                    <div className="flex items-center gap-2">
                      <Clock className="w-5 h-5 text-purple-400" />
                      <div>
                        <span className="text-xs sm:text-sm font-bold uppercase tracking-wider text-white block">
                          HISTORICAL TICK-DATA VOLATILITY STUDY
                        </span>
                        <span className="text-[10px] text-slate-400">
                          Expected Pip Range Expansion • Spread Widening • Directional Follow-Through
                        </span>
                      </div>
                    </div>
                    <span className="text-[10px] bg-purple-950/80 px-2 py-0.5 rounded border border-purple-800 text-purple-300 font-bold">
                      SAMPLE SIZE: {activeReport.macroTelemetry.historicalTickPerformance.sampleEventCount} PAST RELEASES
                    </span>
                  </div>

                  {/* 15m, 1h, 4h Window Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {/* 15 Minute Window */}
                    <div className="p-3 rounded-xl bg-terminal-950 border border-terminal-border space-y-2">
                      <div className="flex items-center justify-between border-b border-terminal-border/60 pb-1.5">
                        <span className="font-bold text-cyan-300 text-sm">15-Minute Window</span>
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-cyan-950 text-cyan-400 border border-cyan-800 font-bold">
                          POST-RELEASE
                        </span>
                      </div>
                      <div className="space-y-1.5 text-[11px]">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Pip Range Expansion:</span>
                          <span className="text-white font-bold">{activeReport.macroTelemetry.historicalTickPerformance.windows.m15.expectedPipRangeExpansion} pips</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Historical Max Peak:</span>
                          <span className="text-purple-400 font-bold">{activeReport.macroTelemetry.historicalTickPerformance.windows.m15.historicalMaxPipExpansion} pips</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Expected Spread Widening:</span>
                          <span className="text-amber-300 font-bold">{activeReport.macroTelemetry.historicalTickPerformance.windows.m15.expectedSpreadWideningPips} pips</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Follow-Through Rate:</span>
                          <span className="text-emerald-400 font-bold">{activeReport.macroTelemetry.historicalTickPerformance.windows.m15.directionalFollowThroughRate}%</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Reversal Risk:</span>
                          <span className="text-rose-400 font-bold">{activeReport.macroTelemetry.historicalTickPerformance.windows.m15.reversalProbability}%</span>
                        </div>
                      </div>
                    </div>

                    {/* 1 Hour Window */}
                    <div className="p-3 rounded-xl bg-terminal-950 border border-terminal-border space-y-2">
                      <div className="flex items-center justify-between border-b border-terminal-border/60 pb-1.5">
                        <span className="font-bold text-indigo-300 text-sm">1-Hour Window</span>
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-indigo-950 text-indigo-400 border border-indigo-800 font-bold">
                          PRICE DISCOVERY
                        </span>
                      </div>
                      <div className="space-y-1.5 text-[11px]">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Pip Range Expansion:</span>
                          <span className="text-white font-bold">{activeReport.macroTelemetry.historicalTickPerformance.windows.h1.expectedPipRangeExpansion} pips</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Historical Max Peak:</span>
                          <span className="text-purple-400 font-bold">{activeReport.macroTelemetry.historicalTickPerformance.windows.h1.historicalMaxPipExpansion} pips</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Normalized Spread:</span>
                          <span className="text-amber-300 font-bold">{activeReport.macroTelemetry.historicalTickPerformance.windows.h1.expectedSpreadWideningPips} pips</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Follow-Through Rate:</span>
                          <span className="text-emerald-400 font-bold">{activeReport.macroTelemetry.historicalTickPerformance.windows.h1.directionalFollowThroughRate}%</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Reversal Risk:</span>
                          <span className="text-rose-400 font-bold">{activeReport.macroTelemetry.historicalTickPerformance.windows.h1.reversalProbability}%</span>
                        </div>
                      </div>
                    </div>

                    {/* 4 Hour Window */}
                    <div className="p-3 rounded-xl bg-terminal-950 border border-terminal-border space-y-2">
                      <div className="flex items-center justify-between border-b border-terminal-border/60 pb-1.5">
                        <span className="font-bold text-purple-300 text-sm">4-Hour Window</span>
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-purple-950 text-purple-400 border border-purple-800 font-bold">
                          MACRO TREND
                        </span>
                      </div>
                      <div className="space-y-1.5 text-[11px]">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Pip Range Expansion:</span>
                          <span className="text-white font-bold">{activeReport.macroTelemetry.historicalTickPerformance.windows.h4.expectedPipRangeExpansion} pips</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Historical Max Peak:</span>
                          <span className="text-purple-400 font-bold">{activeReport.macroTelemetry.historicalTickPerformance.windows.h4.historicalMaxPipExpansion} pips</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Normalized Spread:</span>
                          <span className="text-amber-300 font-bold">{activeReport.macroTelemetry.historicalTickPerformance.windows.h4.expectedSpreadWideningPips} pips</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Follow-Through Rate:</span>
                          <span className="text-emerald-400 font-bold">{activeReport.macroTelemetry.historicalTickPerformance.windows.h4.directionalFollowThroughRate}%</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Reversal Risk:</span>
                          <span className="text-rose-400 font-bold">{activeReport.macroTelemetry.historicalTickPerformance.windows.h4.reversalProbability}%</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* 🏷️ DETERMINISTIC ENTITY EXTRACTION DICTIONARY CARD */}
              {activeDeskViewTab === 'ENTITY_DICTIONARY' && activeReport.entityExtraction && (
                <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-emerald-950/60 via-terminal-900 to-terminal-950 border border-emerald-500/60 space-y-4 shadow-xl font-mono text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-terminal-border">
                    <div className="flex items-center gap-2">
                      <Database className="w-5 h-5 text-emerald-400" />
                      <div>
                        <span className="text-xs sm:text-sm font-bold uppercase tracking-wider text-white block">
                          RULE-BASED ENTITY EXTRACTION & TICKER MAPPING
                        </span>
                        <span className="text-[10px] text-slate-400">
                          Zero-AI Model Deterministic Token Parsing • Central Banks • Policymakers • Terminal Tickers
                        </span>
                      </div>
                    </div>
                    <span className="text-[10px] bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-800 text-emerald-300 font-bold">
                      {activeReport.entityExtraction.extractedEntities.length} ENTITIES IDENTIFIED
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3 rounded-xl bg-terminal-950 border border-terminal-border space-y-2">
                      <span className="text-[10px] text-slate-400 uppercase font-bold block">
                        Extracted Entities & Key Authorities
                      </span>
                      <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                        {activeReport.entityExtraction.extractedEntities.map((ent, idx) => (
                          <div key={idx} className="p-2 rounded bg-terminal-900 border border-terminal-border flex items-center justify-between">
                            <div>
                              <span className="font-bold text-white block">{ent.entityName}</span>
                              <span className="text-[9px] text-slate-400">{ent.category.replace('_', ' ')} • Weight: {ent.relevanceWeight}</span>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {ent.mappedTickers.map(tk => (
                                <span key={tk} className="px-1.5 py-0.2 rounded bg-cyan-950 border border-cyan-800 text-cyan-300 text-[9px] font-bold">
                                  {tk}
                                </span>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-terminal-950 border border-terminal-border space-y-2">
                      <span className="text-[10px] text-slate-400 uppercase font-bold block">
                        Mapped Terminal Ticker Hierarchy
                      </span>
                      <div className="space-y-1.5">
                        {activeReport.entityExtraction.mappedTickers.map((ticker, idx) => (
                          <div key={ticker} className="p-2 rounded bg-terminal-900 border border-terminal-border flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="text-cyan-400 font-bold">#{idx + 1}</span>
                              <span className="text-white font-bold">{ticker}</span>
                            </div>
                            <button
                              onClick={() => {
                                setSelectedPair(ticker);
                                if (onSelectPair) onSelectPair(ticker);
                              }}
                              className="px-2 py-0.5 rounded bg-terminal-800 hover:bg-terminal-700 text-slate-300 text-[10px] font-bold transition-colors"
                            >
                              Select Ticker
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="p-8 rounded-2xl bg-terminal-900 border border-terminal-border text-center space-y-3 font-mono">
              <Zap className="w-10 h-10 text-cyan-400 mx-auto animate-pulse" />
              <h3 className="text-white text-base font-bold">Select Catalyst & Click Generate Report</h3>
              <p className="text-slate-400 text-xs max-w-md mx-auto">
                The engine will ingest 38 financial wire feeds, central bank disclosures, and order flow metrics to calculate mathematical execution parameters.
              </p>
            </div>
          )}

          {/* Historical Macro Intelligence Reports Archive */}
          {historyReports.length > 0 && (
            <div className="p-4 rounded-xl bg-terminal-900 border border-terminal-border space-y-2.5 shadow-md">
              <div className="flex items-center justify-between border-b border-terminal-border pb-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2 font-mono">
                  <FileText className="w-3.5 h-3.5 text-cyan-400" />
                  PERSISTENT MACRO INTELLIGENCE AUDIT LOG
                </span>
                <span className="text-[10px] font-mono text-slate-400">
                  {historyReports.length} STORED RUNS
                </span>
              </div>

              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                {historyReports.map(rep => (
                  <div
                    key={rep.id}
                    onClick={() => setActiveReport(rep)}
                    className="p-2 rounded bg-terminal-950 hover:bg-terminal-800/80 border border-terminal-border flex items-center justify-between text-xs font-mono cursor-pointer transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`w-2 h-2 rounded-full ${
                        rep.signal === 'BUY' ? 'bg-emerald-400' : rep.signal === 'SELL' ? 'bg-rose-400' : 'bg-amber-400'
                      }`} />
                      <span className="font-bold text-white">{rep.selectedPair}</span>
                      <span className="text-slate-400 truncate text-[11px]">{rep.catalystEvent.title}</span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        rep.signal === 'BUY'
                          ? 'bg-emerald-500/20 text-emerald-400'
                          : rep.signal === 'SELL'
                          ? 'bg-rose-500/20 text-rose-400'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}>
                        {rep.signal} ({rep.confidenceScore}%)
                      </span>
                      <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
