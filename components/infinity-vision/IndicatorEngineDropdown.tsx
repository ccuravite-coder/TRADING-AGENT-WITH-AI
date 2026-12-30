'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Bot,
  ChevronDown,
  ChevronRight,
  Code2,
  Cpu,
  Crosshair,
  Database,
  Eye,
  Globe,
  Layers,
  ListFilter,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  TrendingUp,
  Zap,
} from 'lucide-react';
import type { Candle } from '@/lib/types';
import type { SetupQualityFilter } from '@/lib/research/VisionStrategiesEngine';
import type {
  IndicatorCategoryId,
  IndicatorEngineEvaluationSummary,
  IndicatorSignalPayload,
} from '@/lib/indicators/IndicatorEngine';
import type { IndicatorEntityId } from '@/lib/indicators/IndicatorKnowledgeBase';
import { InteractiveEntryCard } from '@/components/charts/InteractiveEntryCard';
import { VisionErrorBoundary } from './VisionErrorBoundary';

export interface IndicatorEngineDropdownProps {
  summary: IndicatorEngineEvaluationSummary;
  candles?: Candle[];
  liveBid?: number;
  liveAsk?: number;
  theme?: 'light' | 'dark';
  enabledIndicators?: IndicatorEntityId[];
  onToggleIndicator?: (indicatorId: IndicatorEntityId) => void;
  onToggleMethodology: (methodologyId: IndicatorCategoryId) => void;
  onHideAllMethodologies: () => void;
  onToggleUnifiedMode: (enabled: boolean) => void;
  onChangeQualityFilter: (filter: SetupQualityFilter) => void;
  onTogglePineScript: (scriptId: string) => void;
  onUpdateCustomPineCode?: (scriptId: string, code: string) => void;
  onLockSignal?: (signal: IndicatorSignalPayload) => void;
  onUnlockSignal?: () => void;
  onDispatchMt5Signal?: (signal: IndicatorSignalPayload) => void;
  onTriggerSecondaryRecalibration?: () => void;
}

const PILLAR_ICONS: Record<IndicatorCategoryId, React.ReactNode> = {
  ict_institutional: <Sliders className="w-3.5 h-3.5" />,
  smc_concepts: <Layers className="w-3.5 h-3.5" />,
  amt_vwap: <BarChart3 className="w-3.5 h-3.5" />,
  order_flow: <Crosshair className="w-3.5 h-3.5" />,
  quant_momentum: <Cpu className="w-3.5 h-3.5" />,
  macro_correlation: <Globe className="w-3.5 h-3.5" />,
  ema_ribbons: <TrendingUp className="w-3.5 h-3.5" />,
  pine_runtime: <Code2 className="w-3.5 h-3.5" />,
};

type PanelView = 'strategies' | 'pine_scripts' | 'kb_auditor';

export const IndicatorEngineDropdown: React.FC<IndicatorEngineDropdownProps> = ({
  summary,
  candles = [],
  liveBid,
  liveAsk,
  theme = 'dark',
  enabledIndicators,
  onToggleIndicator,
  onToggleMethodology,
  onHideAllMethodologies,
  onToggleUnifiedMode,
  onChangeQualityFilter,
  onTogglePineScript,
  onUpdateCustomPineCode,
  onLockSignal,
  onUnlockSignal,
  onDispatchMt5Signal,
  onTriggerSecondaryRecalibration,
}) => {
  const isLight = theme === 'light';
  const [isOpen, setIsOpen] = useState(false);
  const [panelView, setPanelView] = useState<PanelView>('strategies');
  const [kbQuery, setKbQuery] = useState('');
  const [showQuarantined, setShowQuarantined] = useState(false);
  const [editingPineId, setEditingPineId] = useState<string | null>(null);
  const [pineDraft, setPineDraft] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [isOpen]);

  const activeCount = summary.unifiedMode
    ? summary.categories.length
    : summary.activeMethodologies.length;
  const dec = summary.priceDecimals || 2;
  const g = summary.gatingTelemetry;
  const kb = summary.kbSummary;
  const auditor = summary.auditorSummary;

  const filteredKbRules = useMemo(() => {
    const q = kbQuery.trim().toLowerCase();
    const rows = kb.activeRulesPreview;
    if (!q) return rows.slice(0, 36);
    return rows
      .filter(
        (r) =>
          r.name.toLowerCase().includes(q) ||
          r.code.toLowerCase().includes(q) ||
          r.indicatorId.toLowerCase().includes(q) ||
          r.family.toLowerCase().includes(q) ||
          r.pillar.toLowerCase().includes(q)
      )
      .slice(0, 44);
  }, [kb.activeRulesPreview, kbQuery]);

  const activeIndicatorList = enabledIndicators ?? summary.enabledIndicators ?? [];
  const indicatorEntries = Object.entries(kb.byIndicator || {}) as Array<
    [IndicatorEntityId, { active: number; quarantined: number; label: string }]
  >;

  return (
    <div ref={wrapRef} className="relative inline-block">
      {/* Header Trigger Button Mirroring Vision Tools (Zero Master Power Switch or Manual/Autopilot) */}
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border transition-all shadow-xs ${
          isOpen || activeCount > 0
            ? isLight
              ? 'bg-purple-900 text-white border-purple-900'
              : 'bg-terminal-800 text-purple-300 border-purple-500/50'
            : isLight
              ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
              : 'bg-terminal-800 border-terminal-border text-slate-200 hover:bg-terminal-700'
        }`}
        title="Indicator Engine: Modular Institutional Methodologies (>=90% Verified KB) & Weighted Confluence Credentials"
        aria-expanded={isOpen}
      >
        <Activity className="w-3.5 h-3.5 text-purple-400 shrink-0" />
        <span>Indicator Engine</span>
        {activeCount > 0 && (
          <span className="px-1.5 py-0.2 rounded-full bg-purple-500/25 text-purple-300 text-[10px] font-bold">
            {summary.unifiedMode ? 'UNIFIED' : activeCount}
          </span>
        )}
        <ChevronDown className={`w-3 h-3 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {/* Vision Atlas Lab Hierarchy Floating Dropdown Panel */}
      {isOpen && (
        <div
          className={`fixed sm:absolute left-2 right-2 sm:left-auto sm:right-0 top-14 sm:top-full sm:mt-1.5 z-[160] sm:w-[445px] max-w-[96vw] max-h-[84vh] overflow-y-auto custom-scrollbar rounded-2xl border shadow-2xl backdrop-blur-md ${
            isLight
              ? 'bg-white/98 border-slate-200 text-slate-900'
              : 'bg-terminal-950/98 border-purple-500/40 text-slate-100'
          }`}
        >
          {panelView === 'strategies' ? (
            <div className="p-3 space-y-2.5">
              {/* Top Header Row Mirroring VisionToolsDropdown */}
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200/80 dark:border-terminal-border/80">
                <div className="flex items-center gap-1.5">
                  <ListFilter className="w-3.5 h-3.5 text-purple-400" />
                  <span className="text-xs font-bold tracking-wide">Indicator Engine</span>
                  <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/35 text-[9px] font-mono font-bold">
                    &ge;90% WR GATE
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-mono text-slate-400">
                    {summary.filteredSignals.length} {summary.qualityFilter.replace(/_/g, '+')} live
                  </span>
                  <button
                    type="button"
                    onClick={onHideAllMethodologies}
                    className={`px-2 py-0.5 rounded-lg border text-[10px] font-semibold transition-colors ${
                      isLight
                        ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                        : 'bg-terminal-900 border-terminal-border text-slate-300 hover:text-white hover:bg-terminal-800'
                    }`}
                  >
                    Hide all
                  </button>
                </div>
              </div>

              {/* Calibrated KB & Multi-Timeframe Quantitative Banner */}
              <div className="px-2.5 py-1.5 rounded-xl bg-purple-500/10 border border-purple-500/30 text-[10px] font-mono space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-purple-300">
                    KB: {kb.activeCount}/{kb.totalEvaluatedCount} VALIDATED (&ge;90% WR)
                  </span>
                  <span className="text-emerald-400 font-bold">
                    Avg {kb.avgActiveWinRatePct}% • {kb.quarantinedCount} Purged
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[9px] text-slate-400">
                  <span>HTF Bias: <strong className="text-cyan-300">{g.htfBias}</strong> • LTF: <strong>{g.ltfBias}</strong></span>
                  <span>Hurst: <strong className="text-purple-300">{g.hurstExponent}</strong> • ADX: <strong>{g.adx14}</strong></span>
                </div>
              </div>

              {/* Modular Strategy Toggles with Live Daily Signal Counters */}
              <div className="space-y-1">
                {summary.categories.map((cat) => {
                  const isOn = summary.unifiedMode || cat.enabled;
                  return (
                    <div
                      key={cat.id}
                      onClick={() => onToggleMethodology(cat.id)}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl cursor-pointer transition-colors ${
                        isOn
                          ? isLight
                            ? 'bg-purple-50/90 text-slate-900'
                            : 'bg-purple-950/35 text-white'
                          : isLight
                            ? 'hover:bg-slate-100 text-slate-800'
                            : 'hover:bg-terminal-800/70 text-slate-200'
                      }`}
                      title={
                        cat.id === 'pine_runtime'
                          ? 'Sandboxed Pine v5/v6 & Quantitative Execution Modules'
                          : `${cat.label} (${cat.kbActiveCount} >=90%-WR rules active)`
                      }
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className={isOn ? 'text-purple-400' : 'text-slate-400'}>
                          {PILLAR_ICONS[cat.id]}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate">{cat.label}</div>
                          <div className="text-[9px] font-mono text-slate-400">
                            {cat.kbActiveCount} &ge;90% setups indexed
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="text-[11px] font-mono text-slate-400">
                          {cat.todaySignalsCount} today
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isOn}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleMethodology(cat.id);
                          }}
                          className={`w-9 h-5 rounded-full p-0.5 transition-colors ${
                            isOn
                              ? 'bg-purple-600'
                              : isLight
                                ? 'bg-slate-300'
                                : 'bg-terminal-700'
                          }`}
                        >
                          <div
                            className={`w-4 h-4 rounded-full bg-white shadow transition-transform ${
                              isOn ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Individual Indicator Stored-Rule Filters (>200 Stored Concepts Per Indicator) */}
              {indicatorEntries.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[9.5px] font-mono text-slate-400">
                    <span className="uppercase tracking-wider">Indicator Concept Silos (&gt;200/ea)</span>
                    <span className="text-purple-300 font-bold">
                      {activeIndicatorList.length}/{indicatorEntries.length} active
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {indicatorEntries.map(([indId, meta]) => {
                      const isIndOn = activeIndicatorList.includes(indId);
                      return (
                        <button
                          key={indId}
                          type="button"
                          onClick={() => onToggleIndicator?.(indId)}
                          disabled={!onToggleIndicator}
                          className={`px-1.5 py-0.5 rounded-md border text-[9px] font-mono transition-colors ${
                            isIndOn
                              ? 'bg-purple-600/25 border-purple-500/60 text-purple-200 font-bold'
                              : isLight
                                ? 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100'
                                : 'bg-terminal-900/70 border-terminal-border text-slate-400 hover:text-slate-200'
                          }`}
                          title={`${meta.label}: ${meta.active} calibrated institutional concepts stored in backend`}
                        >
                          {meta.label} <span className="text-emerald-400">({meta.active})</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Unified Combined Mode Synthesis Switch */}
              <div
                className={`px-2.5 py-2 rounded-xl border flex items-center justify-between ${
                  isLight ? 'bg-slate-50 border-slate-200' : 'bg-terminal-900/80 border-terminal-border'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Eye className="w-3.5 h-3.5 text-amber-400" />
                  <div>
                    <div className="text-[11px] font-bold">Unified Combined Mode</div>
                    <div className="text-[9px] text-slate-400 font-mono">
                      Weighted Confluence Scoring • Target: {summary.targetDailyCadence}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={summary.unifiedMode}
                  onClick={() => onToggleUnifiedMode(!summary.unifiedMode)}
                  className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 ${
                    summary.unifiedMode ? 'bg-amber-500' : isLight ? 'bg-slate-300' : 'bg-terminal-700'
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded-full bg-white shadow transition-transform ${
                      summary.unifiedMode ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Quality Filter Tier Selector (A+ Only / A+ & A / A+ / A / B) */}
              <div className="space-y-1.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                  Quality Filter Tier
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      { id: 'A+', label: 'A+ Only' },
                      { id: 'A+_A', label: 'A+ & A' },
                      { id: 'A+_A_B', label: 'A+ / A / B' },
                    ] as Array<{ id: SetupQualityFilter; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeQualityFilter(opt.id)}
                      className={`py-1 px-1.5 rounded-lg text-[10px] font-mono font-bold border transition-colors ${
                        summary.qualityFilter === opt.id
                          ? 'bg-purple-600 text-white border-purple-500'
                          : isLight
                            ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                            : 'bg-terminal-900 border-terminal-border text-slate-300 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Sub-Inspectors Row (KB 110+ & Auditor / Sandboxed Pine v5-v6 Scripts) */}
              <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono">
                <button
                  type="button"
                  onClick={() => setPanelView('kb_auditor')}
                  className="px-2.5 py-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20 flex items-center justify-between font-bold"
                >
                  <span className="flex items-center gap-1">
                    <Database className="w-3 h-3" />
                    KB {kb.activeCount}+ &amp; Audit
                  </span>
                  <ChevronRight className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setPanelView('pine_scripts')}
                  className="px-2.5 py-1.5 rounded-lg border border-purple-500/35 bg-purple-500/10 text-purple-300 hover:bg-purple-500/20 flex items-center justify-between font-bold"
                >
                  <span className="flex items-center gap-1">
                    <Code2 className="w-3 h-3" />
                    Pine v5/v6 ({summary.pineScripts.length})
                  </span>
                  <ChevronRight className="w-3 h-3" />
                </button>
              </div>

              {/* Dedicated Live Entry Credentials & Entry Base Panel Immediately Beneath Controls */}
              <div className="pt-1.5 border-t border-slate-200/80 dark:border-terminal-border/80 space-y-2">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className="font-bold text-purple-300 uppercase tracking-wider">
                    Live Entry Credentials &amp; Entry Base
                  </span>
                  <span className="text-slate-400">
                    {summary.quantMetrics.sessionWindow} • {summary.quantMetrics.po3Phase}
                  </span>
                </div>

                {/* Live Institutional Entry Base Snapshot */}
                <div className="grid grid-cols-3 gap-1 text-[9.5px] font-mono p-2 rounded-lg bg-slate-500/5 border border-terminal-border">
                  <div>POC: <strong className="text-cyan-300">{summary.quantMetrics.poc.toFixed(dec)}</strong></div>
                  <div>VAH: <strong className="text-emerald-400">{summary.quantMetrics.vah.toFixed(dec)}</strong></div>
                  <div>VAL: <strong className="text-rose-400">{summary.quantMetrics.val.toFixed(dec)}</strong></div>
                  <div>OB Low/Hi: <strong>{summary.canvasOverlays.zones.bullObLow.toFixed(dec)}</strong></div>
                  <div>BSL: <strong className="text-amber-300">{summary.canvasOverlays.zones.bslLevel.toFixed(dec)}</strong></div>
                  <div>SSL: <strong className="text-emerald-300">{summary.canvasOverlays.zones.sslLevel.toFixed(dec)}</strong></div>
                </div>

                {summary.primarySignal ? (
                  <div className="space-y-2">
                    {summary.primarySignal.deteriorationAlert && (
                      <div className="p-2 rounded-lg border border-amber-500/40 bg-amber-500/10 text-[10px] font-mono text-amber-300 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{summary.primarySignal.deteriorationAlert}</span>
                      </div>
                    )}

                    {/* Multi-Agent Research Verification Breakdown */}
                    <div className="p-2 rounded-lg border border-cyan-500/30 bg-cyan-500/5 text-[9.5px] font-mono space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1 font-bold text-cyan-300">
                          <Bot className="w-3 h-3" />
                          Multi-Agent Research Consensus
                        </span>
                        <span className="text-emerald-400 font-bold">
                          {summary.primarySignal.researchVerification.alignedCount}/4 Aligned ({summary.primarySignal.researchVerification.consensusScore}%)
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1 text-[9px] text-slate-300">
                        {summary.primarySignal.researchVerification.agents.map((ag) => (
                          <div key={ag.agentId} className="truncate">
                            <span className={ag.stance === 'ALIGNED' ? 'text-emerald-400' : 'text-amber-300'}>●</span> {ag.agentLabel.replace(' Agent', '')}: {ag.confidencePct}%
                          </div>
                        ))}
                      </div>
                    </div>

                    <VisionErrorBoundary
                      title="Indicator Engine Credential Card"
                      theme={theme}
                      resetKey={`${summary.symbol}-${summary.primarySignal.id}`}
                      compact
                    >
                      <InteractiveEntryCard
                        symbol={summary.symbol}
                        timeframe={summary.timeframe}
                        direction={summary.primarySignal.direction}
                        grade={summary.primarySignal.grade}
                        score={summary.primarySignal.confluenceScore}
                        strategyLabel={`${summary.primarySignal.calibratedStrategyCode}: ${summary.primarySignal.strategyLabel}`}
                        modeBadge={summary.executionMode === 'UNIFIED_COMBINED' ? 'FUSION' : 'SINGLE_STRATEGY'}
                        entryPrice={summary.primarySignal.entryPrice}
                        stopLoss={summary.primarySignal.currentStopLoss}
                        takeProfit={summary.primarySignal.singleTarget}
                        riskReward={summary.primarySignal.riskReward}
                        priceDecimals={dec}
                        candles={candles}
                        liveBid={liveBid}
                        liveAsk={liveAsk}
                        factors={summary.primarySignal.factors}
                        rationale={`${summary.primarySignal.rationale} Magnet: ${summary.primarySignal.liquidityDrawMagnet} • Stop Basis: ${summary.primarySignal.stopAnchorBasis}.`}
                        theme={theme}
                        isLocked={summary.primarySignal.isLocked}
                        compact
                        onLockSetup={onLockSignal ? () => onLockSignal(summary.primarySignal!) : undefined}
                        onUnlockSetup={onUnlockSignal}
                        actionSlot={
                          onDispatchMt5Signal && (
                            <button
                              type="button"
                              onClick={() => onDispatchMt5Signal(summary.primarySignal!)}
                              className="w-full mt-1.5 py-1.5 px-2.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-mono text-[10px] font-bold flex items-center justify-center gap-1.5"
                            >
                              <Zap className="w-3.5 h-3.5" />
                              <span>TRANSMIT VERIFIED ENTRY TO MT5 EXECUTION</span>
                            </button>
                          )
                        }
                      />
                    </VisionErrorBoundary>

                    {/* Active Indicator State Across Enabled Engines */}
                    {summary.primarySignal.activeIndicatorState && (
                      <div className="p-2 rounded-lg border border-purple-500/25 bg-purple-500/5 text-[9px] font-mono space-y-1">
                        <div className="font-bold text-purple-300 uppercase tracking-wider">
                          Active Indicator Regime State
                        </div>
                        <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-slate-300">
                          <span className="truncate">EMA: <strong>{summary.primarySignal.activeIndicatorState.emaStack}</strong></span>
                          <span className="truncate">AVWAP: <strong>{summary.primarySignal.activeIndicatorState.avwapState}</strong></span>
                          <span className="truncate">VP/POC: <strong>{summary.primarySignal.activeIndicatorState.volumeProfileState}</strong></span>
                          <span className="truncate">ADX: <strong>{summary.primarySignal.activeIndicatorState.adxState}</strong></span>
                          <span className="truncate">RSI: <strong>{summary.primarySignal.activeIndicatorState.rsiState}</strong></span>
                          <span className="truncate">MACD: <strong>{summary.primarySignal.activeIndicatorState.macdState}</strong></span>
                          <span className="truncate">ATR: <strong>{summary.primarySignal.activeIndicatorState.atrRegime}</strong></span>
                          <span className="truncate">CVD: <strong>{summary.primarySignal.activeIndicatorState.cvdState}</strong></span>
                        </div>
                      </div>
                    )}

                    {/* Triggered Stored Institutional Concepts & Volatility/MTF Rules */}
                    {summary.primarySignal.triggeredConcepts && summary.primarySignal.triggeredConcepts.length > 0 && (
                      <div className="p-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5 text-[9px] font-mono space-y-1">
                        <div className="flex items-center justify-between font-bold text-emerald-300">
                          <span>TRIGGERED STORED CONCEPTS ({summary.primarySignal.triggeredConcepts.length})</span>
                          <span>TIER 1 DETERMINISTIC</span>
                        </div>
                        <div className="space-y-1 max-h-32 overflow-y-auto custom-scrollbar">
                          {summary.primarySignal.triggeredConcepts.slice(0, 6).map((c) => (
                            <div key={c.id} className="border-t border-emerald-500/15 pt-1 first:border-t-0 first:pt-0">
                              <div className="flex items-center justify-between gap-1 text-slate-200 font-semibold">
                                <span className="truncate">[{c.indicatorId.toUpperCase()}] {c.name}</span>
                                <span className="text-emerald-400 shrink-0">{c.winRatePct.toFixed(1)}% WR</span>
                              </div>
                              <div className="text-[8.5px] text-slate-400 truncate">
                                {c.divergenceProfile} • {c.volatilityRegime}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Real-Time Invalidation Triggers */}
                    {summary.primarySignal.invalidationTriggers && summary.primarySignal.invalidationTriggers.length > 0 && (
                      <div className="p-2 rounded-lg border border-rose-500/30 bg-rose-500/5 text-[9px] font-mono space-y-0.5 text-rose-300">
                        <div className="font-bold uppercase tracking-wider">Real-Time Invalidation Triggers</div>
                        {summary.primarySignal.invalidationTriggers.slice(0, 3).map((trig, idx) => (
                          <div key={idx} className="truncate">• {trig}</div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-2.5 rounded-lg border border-amber-500/30 bg-amber-500/5 text-[10px] font-mono text-slate-300 space-y-1">
                    <div className="flex items-center gap-1.5 text-amber-300 font-bold">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        FAIL-CLOSED NO-TRADE • {kb.activeCount} Concepts Scanned ({activeIndicatorList.length}/{indicatorEntries.length || 11} Indicators)
                      </span>
                    </div>
                    <div className="text-[9px] text-slate-400">
                      Win-rate, structural alignment, or Order Flow single-price gate unmet ({summary.qualityFilter.replace(/_/g, '+')} tier).
                    </div>
                    {g.blockedReasons.length > 0 && (
                      <div className="text-[9.5px] text-amber-400">
                        {g.blockedReasons[0]}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : panelView === 'pine_scripts' ? (
            <div className="p-3 space-y-2.5">
              <div className="flex items-center justify-between pb-1.5 border-b border-slate-200/80 dark:border-terminal-border/80">
                <button
                  type="button"
                  onClick={() => setPanelView('strategies')}
                  className="flex items-center gap-1.5 text-xs font-bold hover:text-purple-400"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Pine v5/v6 Quant Modules</span>
                </button>
                <span className="text-[9.5px] font-mono text-emerald-400">Sandboxed Execution</span>
              </div>

              <div className="space-y-2">
                {summary.pineScripts.map((ps) => {
                  const res = summary.pineResults.find((r) => r.scriptId === ps.id);
                  const isEditing = editingPineId === ps.id;
                  return (
                    <div
                      key={ps.id}
                      className="p-2.5 rounded-lg border border-purple-500/30 bg-purple-500/5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Code2 className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                          <span className="text-[11px] font-bold truncate">{ps.name}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onTogglePineScript(ps.id)}
                          className={`px-2 py-0.5 rounded text-[9.5px] font-mono font-bold shrink-0 ${
                            ps.enabled ? 'bg-purple-600 text-white' : 'bg-slate-600 text-slate-300'
                          }`}
                        >
                          {ps.enabled ? 'ACTIVE' : 'OFF'}
                        </button>
                      </div>
                      <p className="text-[10px] text-slate-400">{ps.description}</p>
                      <div className="flex items-center justify-between text-[9.5px] font-mono">
                        <span className="text-emerald-400">
                          v{ps.version} • WR {ps.calibratedWinRatePct}% • +{ps.calibratedExpectancyR}R
                        </span>
                        {res && (
                          <span className={res.triggered ? 'text-cyan-300 font-bold' : 'text-slate-400'}>
                            {res.triggered ? `${res.direction} TRIGGERED` : 'IDLE'}
                          </span>
                        )}
                      </div>
                      {onUpdateCustomPineCode && (
                        <div>
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditing) setEditingPineId(null);
                              else {
                                setEditingPineId(ps.id);
                                setPineDraft(ps.sourceCode);
                              }
                            }}
                            className="text-[9.5px] font-mono text-purple-300 hover:underline flex items-center gap-1"
                          >
                            <Play className="w-2.5 h-2.5" />
                            <span>{isEditing ? 'Close Script Editor' : 'Inspect / Edit Sandboxed Pine Code'}</span>
                          </button>
                          {isEditing && (
                            <div className="mt-1.5 space-y-1.5">
                              <textarea
                                value={pineDraft}
                                onChange={(e) => setPineDraft(e.target.value)}
                                rows={6}
                                className="w-full p-2 rounded bg-terminal-950 border border-purple-500/40 font-mono text-[10px] text-slate-200 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  onUpdateCustomPineCode(ps.id, pineDraft);
                                  setEditingPineId(null);
                                }}
                                className="px-2.5 py-1 rounded bg-purple-600 text-white font-mono text-[10px] font-bold"
                              >
                                Compile &amp; Run in Sandbox
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="p-3 space-y-2.5 font-mono">
              <div className="flex items-center justify-between pb-1.5 border-b border-slate-200/80 dark:border-terminal-border/80">
                <button
                  type="button"
                  onClick={() => setPanelView('strategies')}
                  className="flex items-center gap-1.5 text-xs font-bold hover:text-cyan-400"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>&ge;90% Verified KB &amp; Live Auditor</span>
                </button>
                {onTriggerSecondaryRecalibration && (
                  <button
                    type="button"
                    onClick={onTriggerSecondaryRecalibration}
                    className="px-2 py-0.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-[9px] font-bold flex items-center gap-1"
                  >
                    <RefreshCw className="w-2.5 h-2.5" />
                    <span>Re-Calibrate</span>
                  </button>
                )}
              </div>

              {/* Live Auditor Stats */}
              <div className="p-2.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 space-y-1 text-[9.5px]">
                <div className="grid grid-cols-3 gap-1">
                  <div>Tracked: <strong>{auditor.totalLoggedSignals}</strong></div>
                  <div>Open/Closed: <strong>{auditor.openCount}/{auditor.closedCount}</strong></div>
                  <div>Live WR: <strong className="text-emerald-400">{auditor.overallLiveWinRatePct}%</strong></div>
                </div>
                <div className="text-emerald-300 text-[9px]">
                  {auditor.flaggedDecayStrategies.length > 0
                    ? `Decay Flagged: ${auditor.flaggedDecayStrategies.map((d) => d.strategyName).join(', ')}`
                    : `All active methodologies holding above 90% 2-pass benchmark • Secondary passes: ${auditor.secondaryRecalibrationCount}`}
                </div>
              </div>

              {/* Search Active 110+ vs Quarantined <90% Legacy Rules */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-1 px-2 py-1 rounded border border-terminal-border bg-slate-500/5">
                  <Search className="w-3 h-3 text-slate-400" />
                  <input
                    type="text"
                    value={kbQuery}
                    onChange={(e) => setKbQuery(e.target.value)}
                    placeholder={`Search ${kb.activeCount} >=90% KB strategies...`}
                    className="w-full bg-transparent text-[10px] focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setShowQuarantined((v) => !v)}
                  className={`px-2 py-1 rounded text-[9px] font-bold border ${
                    showQuarantined
                      ? 'bg-rose-600/30 border-rose-500 text-rose-300'
                      : 'border-terminal-border text-slate-400'
                  }`}
                >
                  Purged ({kb.quarantinedCount})
                </button>
              </div>

              {showQuarantined ? (
                <div className="space-y-1.5 max-h-64 overflow-y-auto custom-scrollbar">
                  {kb.quarantinedPreview.map((q) => (
                    <div key={q.id} className="p-2 rounded border border-rose-500/30 bg-rose-500/5 text-[9.5px]">
                      <div className="flex items-center justify-between text-rose-300 font-bold">
                        <span>[{q.code}] {q.name}</span>
                        <ShieldAlert className="w-3 h-3 shrink-0" />
                      </div>
                      <div className="text-slate-400 mt-0.5">
                        Pass1: {q.pass1WinRatePct}% • Pass2 OOS: {q.pass2WinRatePct}% — PURGED (&lt;90% WR)
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-1.5 max-h-64 overflow-y-auto custom-scrollbar">
                  {filteredKbRules.map((r) => (
                    <div key={r.id} className="p-2 rounded border border-terminal-border bg-slate-500/5 text-[9.5px]">
                      <div className="flex items-center justify-between gap-1 font-bold">
                        <span className="truncate text-slate-200">[{r.code}] {r.name}</span>
                        <span className="text-emerald-400 shrink-0">{r.calibratedWinRatePct}%</span>
                      </div>
                      <div className="text-slate-400 flex items-center justify-between mt-0.5">
                        <span>P1: {r.pass1WinRatePct}% • P2 OOS: {r.pass2WinRatePct}% • PF {r.calibratedProfitFactor}</span>
                        <span className="text-purple-300">{r.stopAnchorMode}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default IndicatorEngineDropdown;
