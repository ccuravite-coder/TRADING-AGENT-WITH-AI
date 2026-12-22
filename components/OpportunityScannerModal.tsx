'use client';

import React, { useState } from 'react';
import { MarketScannerOpportunity, CurrencyPair, MarketSegment } from '@/lib/types';
import { MarketSessionManager } from '@/lib/marketSessionManager';
import { unifiedEventBus } from '@/lib/unifiedEventBus';
import { SwarmCoordinator } from '@/lib/agents/SwarmCoordinator';
import { Radar, ArrowRight, X, ArrowLeft, FileText, ChevronDown, ChevronUp } from 'lucide-react';

interface OpportunityScannerModalProps {
  isOpen?: boolean;
  onClose: () => void;
  opportunities: MarketScannerOpportunity[];
  onSelectPair: (pair: CurrencyPair) => void;
  isScanning: boolean;
  onRefreshScan: () => void;
  isFullPage?: boolean;
}

type ScannerTabFilter = 'ALL' | MarketSegment | 'PRECIOUS_METALS' | 'ENERGY';

export const OpportunityScannerModal: React.FC<OpportunityScannerModalProps> = ({
  isOpen = true,
  onClose,
  opportunities,
  onSelectPair,
  isScanning,
  onRefreshScan,
  isFullPage = false,
}) => {
  const [filterSegment, setFilterSegment] = useState<ScannerTabFilter>('ALL');
  const [showGatedSub60, setShowGatedSub60] = useState<boolean>(true);
  const [localOpps, setLocalOpps] = useState<MarketScannerOpportunity[]>(opportunities);
  const [guardsSummary, setGuardsSummary] = useState<any>(null);
  const [isApiLoading, setIsApiLoading] = useState<boolean>(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [expandedReports, setExpandedReports] = useState<Record<string, boolean>>({});
  const abortRef = React.useRef<AbortController | null>(null);

  const classifyAssetClass = (opp: MarketScannerOpportunity): 'FOREX' | 'PRECIOUS_METALS' | 'ENERGY' | 'INDIAN_MARKET' | 'CRYPTO_EQUITIES' => {
    if (opp.assetClass) return opp.assetClass;
    if (opp.pair === 'WTI_CRUDE' || opp.pair === 'BRENT_CRUDE') return 'ENERGY';
    if (opp.segment === 'METALS_COMMODITIES') return 'PRECIOUS_METALS';
    if (opp.segment === 'INDIAN_MARKET') return 'INDIAN_MARKET';
    if (opp.segment === 'CRYPTO_EQUITIES') return 'CRYPTO_EQUITIES';
    return 'FOREX';
  };

  const fetchScanFromApi = async (segment: ScannerTabFilter) => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setIsApiLoading(true);
    setScanError(null);
    try {
      const apiSeg = segment === 'ENERGY' || segment === 'PRECIOUS_METALS' ? 'ALL' : segment;
      const segParam = apiSeg !== 'ALL' ? `?segment=${encodeURIComponent(apiSeg)}` : '';
      const res = await fetch(`/api/scanner${segParam}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      const json = await res.json();
      if (controller.signal.aborted) return;
      if (!res.ok || !json.success) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      if (Array.isArray(json.data?.opportunities) && json.data.opportunities.length > 0) {
        setLocalOpps(json.data.opportunities);
      } else {
        const localFallback = new SwarmCoordinator().scanAllOpportunities();
        setLocalOpps(localFallback);
      }
      if (json.data?.guardsSummary) {
        setGuardsSummary(json.data.guardsSummary);
      }
    } catch (e: any) {
      if (e?.name === 'AbortError') return;
      try {
        const localFallback = new SwarmCoordinator().scanAllOpportunities();
        setLocalOpps(localFallback);
        setScanError(null);
      } catch {
        setScanError(e?.message || 'Scanner refresh failed');
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsApiLoading(false);
      }
    }
  };

  React.useEffect(() => {
    if (!isOpen && !isFullPage) return;
    fetchScanFromApi(filterSegment);
    let lastTickAt = Date.now();
    const unsub = unifiedEventBus.subscribe('MARKET_TICK', () => {
      if (!MarketSessionManager.isMarketFrozen('XAU/USD') && Date.now() - lastTickAt >= 2500) {
        lastTickAt = Date.now();
        void fetchScanFromApi(filterSegment);
      }
    });
    return () => unsub();
  }, [isOpen, isFullPage, filterSegment]);

  const activeOpps = (localOpps.length > 0 ? localOpps : opportunities)
    .slice()
    .sort((a, b) => (b.actionableConvictionScore ?? 0) - (a.actionableConvictionScore ?? 0));

  if (!isOpen && !isFullPage) return null;

  const getOpportunityConviction = (opp: MarketScannerOpportunity) => {
    if (typeof opp.actionableConvictionScore === 'number') return opp.actionableConvictionScore;
    const scores = [opp.technicalScore, opp.fundamentalScore, opp.forexScore];
    if (opp.newsScore) scores.push(opp.newsScore);
    return Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
  };

  const gatedSub60Count = activeOpps.filter((o) => getOpportunityConviction(o) < 60 || o.riskReward < 3.0).length;

  const filteredOpps = activeOpps.filter(o => {
    const conv = getOpportunityConviction(o);
    if (!showGatedSub60 && (conv < 60 || o.riskReward < 3.0)) return false;
    if (filterSegment === 'ALL') return true;
    if (filterSegment === 'ENERGY') return classifyAssetClass(o) === 'ENERGY';
    if (filterSegment === 'PRECIOUS_METALS') return classifyAssetClass(o) === 'PRECIOUS_METALS';
    return o.segment === filterSegment;
  });

  const getStatusBadge = (opp: MarketScannerOpportunity) => {
    const conv = getOpportunityConviction(opp);
    if (conv < 60) {
      return (
        <span className="px-2 py-0.5 rounded text-[11px] font-bold font-mono bg-rose-500/15 text-rose-300 border border-rose-500/40">
          VETOED ({conv}% &lt; 60% WR GATE)
        </span>
      );
    }
    if (opp.riskReward < 3.0) {
      return (
        <span className="px-2 py-0.5 rounded text-[11px] font-bold font-mono bg-rose-500/15 text-rose-300 border border-rose-500/40">
          VETOED (R:R &lt; 3.0:1)
        </span>
      );
    }
    if (opp.status === 'EXECUTABLE_HIGH_CONVICTION') {
      return (
        <span className="px-2 py-0.5 rounded text-[11px] font-bold font-mono bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
          {opp.statusLabel || 'Executable High Conviction'}
        </span>
      );
    }
    if (opp.status === 'EXECUTABLE_TIERED_CONVICTION') {
      return (
        <span className="px-2 py-0.5 rounded text-[11px] font-bold font-mono bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
          {opp.statusLabel || 'Executable Tiered Conviction'}
        </span>
      );
    }
    if (opp.status === 'GUARD_PAUSED') {
      return (
        <span className="px-2 py-0.5 rounded text-[11px] font-bold font-mono bg-rose-500/15 text-rose-300 border border-rose-500/40">
          {opp.statusLabel || 'Spread / News Paused'}
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 rounded text-[11px] font-bold font-mono bg-amber-500/15 text-amber-300 border border-amber-500/35">
        {opp.statusLabel || 'Monitoring Pullback'}
      </span>
    );
  };

  const getGradeBadge = (grade: MarketScannerOpportunity['grade']) => {
    switch (grade) {
      case 'A+':
        return <span className="px-2 py-0.5 rounded text-[11px] font-bold font-mono bg-emerald-500/20 text-emerald-400 border border-emerald-500/40">GRADE A+</span>;
      case 'A':
        return <span className="px-2 py-0.5 rounded text-[11px] font-bold font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">GRADE A</span>;
      case 'B':
        return <span className="px-2 py-0.5 rounded text-[11px] font-bold font-mono bg-amber-500/10 text-amber-400 border border-amber-500/30">GRADE B</span>;
      case 'C':
        return <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-slate-500/10 text-slate-300 border border-slate-500/30">GRADE C</span>;
      case 'D':
      case 'E':
        return <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-rose-500/15 text-rose-300 border border-rose-500/40">GRADE {grade} (VETOED &lt;60%)</span>;
      default:
        return <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-slate-600/20 text-slate-300 border border-slate-500/30">MONITORING</span>;
    }
  };

  const content = (
    <div className={`bg-terminal-900 border border-terminal-border rounded-xl w-full ${isFullPage ? 'shadow-xl' : 'max-w-4xl max-h-[90vh] shadow-2xl'} flex flex-col overflow-hidden`}>
      {/* Modal / Page Header */}
      <div className="p-3 sm:p-4 bg-terminal-950 border-b border-terminal-border flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-cyan-950 border border-cyan-800 flex items-center justify-center text-cyan-400 shrink-0">
            <Radar className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="font-bold text-white text-sm sm:text-base truncate">
              12 // MULTI-ASSET OPPORTUNITY SCANNER & CONFLUENCE HUNTER
            </h3>
            <p className="text-[11px] text-slate-400 font-mono truncate">
              Continuous scanning across Forex, Precious Metals, Energy & Indian Markets
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 font-mono text-xs">
          <button
            onClick={() => {
              fetchScanFromApi(filterSegment);
              onRefreshScan();
            }}
            disabled={isScanning || isApiLoading}
            className="px-2.5 sm:px-3 py-1.5 rounded bg-terminal-800 hover:bg-terminal-700 text-cyan-400 border border-terminal-border transition-colors disabled:opacity-50"
          >
            {isScanning || isApiLoading ? 'SCANNING API...' : 'REFRESH'}
          </button>
          {isFullPage ? (
            <button
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-terminal-800 hover:bg-terminal-700 text-slate-300 hover:text-white border border-terminal-border font-mono text-xs transition-colors flex items-center gap-1.5 font-semibold"
              title="Return to Terminal"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-cyan-400" />
              <span>RETURN TO TERMINAL</span>
            </button>
          ) : (
            <button
              onClick={onClose}
              className="p-1.5 sm:px-3 sm:py-1.5 rounded bg-terminal-800 hover:bg-terminal-700 text-slate-300 transition-colors shrink-0"
              aria-label="Close modal"
            >
              <span className="hidden sm:inline">Close</span>
              <X className="w-4 h-4 sm:hidden" />
            </button>
          )}
        </div>
      </div>

        {/* Live Pre-Trade Guards Strip */}
        <div className="px-3 py-2 bg-terminal-950/90 border-b border-terminal-border flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`px-2 py-0.5 rounded border ${
              guardsSummary?.spreadGuard?.executionAllowed !== false
                ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                : 'bg-rose-500/15 text-rose-300 border-rose-500/40'
            }`}>
              SPREAD GUARD: {guardsSummary?.spreadGuard?.status || 'OPTIMAL'} ({guardsSummary?.spreadGuard?.spreadPips ?? 0.4}p / {guardsSummary?.spreadGuard?.estimatedSlippageBps ?? 1.2} bps)
            </span>
            <span className={`px-2 py-0.5 rounded border ${
              guardsSummary?.newsGuard?.paused
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                : 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30'
            }`}>
              NEWS BLACKOUT: {guardsSummary?.newsGuard?.paused ? `${guardsSummary.newsGuard.phase}` : 'CLEAR'}
            </span>
          </div>
          <span className="px-2 py-0.5 rounded border bg-indigo-500/10 text-indigo-300 border-indigo-500/30">
            EXIT SLA: {guardsSummary?.exitSla?.avgExitLatencyMs ?? 21}ms avg (&le; {guardsSummary?.exitSla?.slaThresholdMs ?? 250}ms)
          </span>
        </div>

        {/* Filter Segment Tabs */}
        <div className="p-2 sm:p-3 bg-terminal-950/60 border-b border-terminal-border flex items-center gap-1.5 font-mono text-xs overflow-x-auto scrollbar-none whitespace-nowrap">
          <button
            onClick={() => setFilterSegment('ALL')}
            className={`px-3 py-1 rounded transition-colors ${filterSegment === 'ALL' ? 'bg-indigo-600 text-white font-bold' : 'text-slate-400 hover:text-white'}`}
          >
            All Markets ({activeOpps.length})
          </button>
          <button
            onClick={() => setFilterSegment('FOREX')}
            className={`px-3 py-1 rounded transition-colors ${filterSegment === 'FOREX' ? 'bg-cyan-600 text-white font-bold' : 'text-slate-400 hover:text-white'}`}
          >
            Global Forex ({activeOpps.filter((o) => classifyAssetClass(o) === 'FOREX').length})
          </button>
          <button
            onClick={() => setFilterSegment('PRECIOUS_METALS')}
            className={`px-3 py-1 rounded transition-colors ${filterSegment === 'PRECIOUS_METALS' ? 'bg-amber-500 text-black font-extrabold' : 'text-slate-400 hover:text-white'}`}
          >
            🏆 Precious Metals ({activeOpps.filter((o) => classifyAssetClass(o) === 'PRECIOUS_METALS').length})
          </button>
          <button
            onClick={() => setFilterSegment('ENERGY')}
            className={`px-3 py-1 rounded transition-colors ${filterSegment === 'ENERGY' ? 'bg-orange-500 text-black font-extrabold' : 'text-slate-400 hover:text-white'}`}
          >
            ⛽ Energy ({activeOpps.filter((o) => classifyAssetClass(o) === 'ENERGY').length})
          </button>
          <button
            onClick={() => setFilterSegment('INDIAN_MARKET')}
            className={`px-3 py-1 rounded transition-colors ${filterSegment === 'INDIAN_MARKET' ? 'bg-orange-600 text-white font-bold' : 'text-slate-400 hover:text-white'}`}
          >
            🇮🇳 NSE India ({activeOpps.filter((o) => classifyAssetClass(o) === 'INDIAN_MARKET').length})
          </button>
          <button
            onClick={() => setFilterSegment('CRYPTO_EQUITIES')}
            className={`px-3 py-1 rounded transition-colors ${filterSegment === 'CRYPTO_EQUITIES' ? 'bg-purple-600 text-white font-bold' : 'text-slate-400 hover:text-white'}`}
          >
            ₿ Crypto &amp; US ({activeOpps.filter((o) => classifyAssetClass(o) === 'CRYPTO_EQUITIES').length})
          </button>
          <button
            onClick={() => setShowGatedSub60((prev) => !prev)}
            className={`ml-auto px-2.5 py-1 rounded border transition-colors text-[10px] ${
              showGatedSub60
                ? 'bg-rose-500/20 text-rose-300 border-rose-500/40 font-bold'
                : 'bg-terminal-900 text-slate-400 border-terminal-border hover:text-slate-200'
            }`}
          >
            {showGatedSub60 ? `Showing Vetoed (<60% / <3:1)` : `Hide Vetoed (${gatedSub60Count} Pruned)`}
          </button>
        </div>

        {/* Scanner Opportunities List (Ranked by Net Actionable Conviction) */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2.5 font-mono text-xs scrollbar-thin">
          {scanError && (
            <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs">
              Scanner Refresh Error: {scanError} — Displaying last verified market snapshot.
            </div>
          )}
          {filteredOpps.map((opp, idx) => {
            const scores = [opp.technicalScore, opp.fundamentalScore, opp.forexScore];
            if (opp.newsScore) scores.push(opp.newsScore);
            const fallbackConfidence = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
            const convictionPct = opp.actionableConvictionScore ?? fallbackConfidence;
            const isBuy = opp.bias.includes('BUY');
            const isSell = opp.bias.includes('SELL');
            const exactTriggerPrice = opp.entryPrice ?? opp.entryZoneMin ?? opp.price;
            const triggerState =
              opp.triggerStatus ??
              (opp.status === 'EXECUTABLE_HIGH_CONVICTION' || opp.status === 'EXECUTABLE_TIERED_CONVICTION'
                ? 'TRIGGERED'
                : 'MONITORING');

            return (
              <div
                key={opp.pair}
                className="p-3 sm:p-3.5 rounded-xl bg-terminal-950/70 border border-terminal-border hover:border-cyan-500/40 transition-all flex flex-col lg:flex-row lg:items-center justify-between gap-3"
              >
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-terminal-800 text-slate-400 border border-terminal-border">
                      #{idx + 1}
                    </span>
                    <span className="font-bold text-white text-sm">{opp.pair}</span>
                    <span className="text-[10px] text-slate-400">({opp.segment.replace('_', ' ')})</span>
                    {getStatusBadge(opp)}
                    {getGradeBadge(opp.grade)}
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      isBuy
                        ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                        : isSell
                        ? 'bg-rose-500/10 text-rose-400 border border-rose-500/30'
                        : 'bg-slate-500/10 text-slate-400 border border-slate-500/30'
                    }`}>
                      {opp.bias.replace('_', ' ')}
                    </span>
                  </div>

                  {/* Confirmation & Guard Chips */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className={`px-1.5 py-0.5 rounded border ${
                      opp.mtfAligned ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30' : 'bg-slate-800 text-slate-400 border-terminal-border'
                    }`}>
                      {opp.mtfAligned ? 'MTF Aligned ✓' : 'MTF Pending'}
                    </span>
                    <span className={`px-1.5 py-0.5 rounded border ${
                      opp.orderFlowConfirmed ? 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30' : 'bg-slate-800 text-slate-400 border-terminal-border'
                    }`}>
                      {opp.orderFlowConfirmed ? 'Order Flow Confirmed ✓' : 'Order Flow Pending'}
                    </span>
                    <span className="px-1.5 py-0.5 rounded border bg-terminal-900 text-slate-300 border-terminal-border">
                      Spread: {opp.spreadPips ?? 0.4}p ({opp.spreadStatus || 'OPTIMAL'})
                    </span>
                    {(opp.tierPenaltyPoints ?? 0) > 0 && (
                      <span className="px-1.5 py-0.5 rounded border bg-amber-500/10 text-amber-300 border-amber-500/30">
                        Tier Penalty: -{opp.tierPenaltyPoints}%
                      </span>
                    )}
                    <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${
                      triggerState === 'TRIGGERED'
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : 'bg-slate-800 text-amber-300 border-amber-500/40'
                    }`}>
                      {triggerState}{typeof opp.triggerDistancePips === 'number' && triggerState === 'MONITORING' ? ` (${opp.triggerDistancePips}p)` : ''}
                    </span>
                  </div>

                  {/* Projected Execution Plan Strip (Single-Point Trigger, SL, Target, R:R, Lots) */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-1 text-[10px]">
                    <div className="px-2 py-1 rounded bg-terminal-900/90 border border-terminal-border/70">
                      <span className="text-slate-400 block">Actionable Conviction</span>
                      <strong className="text-cyan-400 text-xs">{convictionPct}%</strong>
                    </div>
                    <div className="px-2 py-1 rounded bg-terminal-900/90 border border-terminal-border/70">
                      <span className="text-slate-400 block">Order Flow Single Entry</span>
                      <strong className="text-white text-[11px]">{exactTriggerPrice}</strong>
                    </div>
                    <div className="px-2 py-1 rounded bg-terminal-900/90 border border-terminal-border/70">
                      <span className="text-slate-400 block">Stop Loss</span>
                      <strong className="text-rose-400 text-[11px]">{opp.stopLoss ?? '—'}</strong>
                    </div>
                    <div className="px-2 py-1 rounded bg-terminal-900/90 border border-terminal-border/70">
                      <span className="text-slate-400 block">Single Target</span>
                      <strong className="text-emerald-400 text-[11px]">{opp.takeProfit ?? '—'}</strong>
                    </div>
                    <div className="px-2 py-1 rounded bg-terminal-900/90 border border-terminal-border/70">
                      <span className="text-slate-400 block">R:R Ratio</span>
                      <strong className={`text-[11px] ${opp.riskReward >= 3.0 ? 'text-emerald-400' : 'text-rose-400'}`}>{opp.riskReward}:1</strong>
                    </div>
                    <div className="px-2 py-1 rounded bg-terminal-900/90 border border-terminal-border/70">
                      <span className="text-slate-400 block">Fractional Lots</span>
                      <strong className="text-indigo-300 text-[11px]">{opp.potentialLots.toFixed(2)} Lots</strong>
                    </div>
                  </div>
                  {/* Full Market Analytical Report (Expandable per asset) */}
                  {expandedReports[opp.pair] && (
                    <div className="mt-2 p-2.5 rounded-lg bg-terminal-900/95 border border-indigo-500/35 text-[10px] space-y-1.5 font-sans">
                      <div className="flex flex-wrap items-center justify-between gap-1 border-b border-indigo-500/20 pb-1 font-mono">
                        <strong className="text-cyan-300 uppercase">
                          {opp.pair} FULL INSTITUTIONAL ANALYTICAL REPORT
                        </strong>
                        <span className="text-slate-400">
                          Tech: {opp.technicalScore}% • Macro: {opp.fundamentalScore}% • FX: {opp.forexScore}%{typeof opp.newsScore === 'number' ? ` • News: ${opp.newsScore}%` : ''}
                        </span>
                      </div>
                      <p className="text-slate-200 leading-relaxed">
                        <strong className="text-indigo-300">Executive Summary: </strong>
                        {opp.analyticalReport?.executiveSummary || `${opp.pair} ${opp.bias} @ ${exactTriggerPrice} (SL ${opp.stopLoss} / TP ${opp.takeProfit}).`}
                      </p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 text-[10px]">
                        <div className="p-1.5 rounded bg-black/25 border border-terminal-border/60">
                          <strong className="text-cyan-400 block">Technical &amp; MTF Alignment</strong>
                          <span className="text-slate-300">{opp.analyticalReport?.technicalThesis} {opp.analyticalReport?.mtfAlignmentSummary}</span>
                        </div>
                        <div className="p-1.5 rounded bg-black/25 border border-terminal-border/60">
                          <strong className="text-purple-400 block">Macro &amp; Fundamental Thesis</strong>
                          <span className="text-slate-300">{opp.analyticalReport?.fundamentalThesis} {opp.analyticalReport?.sessionLiquidityNote}</span>
                        </div>
                        <div className="p-1.5 rounded bg-black/25 border border-terminal-border/60">
                          <strong className="text-emerald-400 block">Order Flow &amp; Single Target</strong>
                          <span className="text-slate-300">{opp.analyticalReport?.orderFlowThesis} {opp.analyticalReport?.riskRewardNote}</span>
                        </div>
                        <div className="p-1.5 rounded bg-black/25 border border-rose-500/30">
                          <strong className="text-rose-400 block">Structural Invalidation Boundary</strong>
                          <span className="text-slate-300">{opp.analyticalReport?.invalidationRule}</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex flex-row lg:flex-col items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedReports((prev) => ({ ...prev, [opp.pair]: !prev[opp.pair] }))
                    }
                    className="px-3 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-300 border border-indigo-500/35 flex items-center justify-center gap-1.5 transition-all text-xs font-bold"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Report</span>
                    {expandedReports[opp.pair] ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  </button>
                  <button
                    onClick={() => {
                      onSelectPair(opp.pair);
                      onClose();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/40 text-cyan-300 border border-cyan-500/30 flex items-center justify-center gap-1.5 transition-all text-xs font-bold"
                  >
                    <span>Load Chart</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
  );

  if (isFullPage) {
    return content;
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      {content}
    </div>
  );
};
