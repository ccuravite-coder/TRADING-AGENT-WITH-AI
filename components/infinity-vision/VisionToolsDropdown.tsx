'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  BarChart3,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  Crosshair,
  Eye,
  GitMerge,
  Globe,
  Layers,
  ListFilter,
  Sliders,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  ENTRY_ZONE_TABS_METADATA,
  EntryZoneCategory,
  EntryZoneSetup,
  RiskRewardTargetMode,
  SetupQualityFilter,
  StrategyDataScope,
  VISION_STRATEGY_METADATA,
  VisionStrategyEvaluationSummary,
  VisionStrategyId,
  VisionStrategySetup,
} from '@/lib/research/VisionStrategiesEngine';
import type { Candle } from '@/lib/types';
import { InteractiveEntryCard } from '@/components/charts/InteractiveEntryCard';

export interface VisionToolsDropdownProps {
  theme?: 'light' | 'dark';
  activeStrategies: VisionStrategyId[];
  unifiedMode: boolean;
  showEntryZone: boolean;
  qualityFilter: SetupQualityFilter;
  summary: VisionStrategyEvaluationSummary;
  onToggleStrategy: (strategyId: VisionStrategyId) => void;
  onHideAllStrategies: () => void;
  onToggleUnifiedMode: (enabled: boolean) => void;
  onToggleEntryZone: (enabled: boolean) => void;
  onChangeQualityFilter: (filter: SetupQualityFilter) => void;
  onSelectSetup?: (setup: VisionStrategySetup) => void;
  onUnlockSetup?: (strategyId: VisionStrategyId) => void;
  rrTargetMode?: RiskRewardTargetMode;
  onChangeRrMode?: (mode: RiskRewardTargetMode) => void;
  strategyDataScope?: StrategyDataScope;
  onChangeDataScope?: (scope: StrategyDataScope) => void;
  activeEntryZoneTab?: EntryZoneCategory;
  onChangeEntryZoneTab?: (tab: EntryZoneCategory) => void;
  activeEntryZoneId?: string | null;
  onSelectEntryZone?: (ez: EntryZoneSetup) => void;
  candles?: Candle[];
  timeframe?: string;
  liveBid?: number;
  liveAsk?: number;
}

const STRATEGY_ICONS: Record<VisionStrategyId, React.ReactNode> = {
  ict: <Sliders className="w-3.5 h-3.5" />,
  smc: <Layers className="w-3.5 h-3.5" />,
  price_action: <Activity className="w-3.5 h-3.5" />,
  elliott_wave: <TrendingUp className="w-3.5 h-3.5" />,
  amt: <BarChart3 className="w-3.5 h-3.5" />,
  order_flow: <Crosshair className="w-3.5 h-3.5" />,
  quant_momentum: <Cpu className="w-3.5 h-3.5" />,
  macro_catalyst: <Globe className="w-3.5 h-3.5" />,
  time_dilation: <Clock className="w-3.5 h-3.5" />,
  fusion: <GitMerge className="w-3.5 h-3.5" />,
};

const SetupAttributionPanel: React.FC<{
  setup: VisionStrategySetup;
  executionMode?: 'ISOLATED_SINGLE' | 'UNIFIED_COMBINATION';
}> = ({ setup, executionMode }) => {
  if (executionMode === 'UNIFIED_COMBINATION' && setup.fusionParticipation && setup.fusionParticipation.length > 0) {
    return (
      <div className="p-2.5 rounded-lg border border-amber-500/35 bg-amber-500/5 space-y-2 text-[10px] font-mono">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-amber-400 uppercase">
            Participating Strategies &amp; Aligned Concepts ({setup.fusionParticipation.length})
          </span>
          <span className="text-emerald-400 font-bold">
            {setup.totalStoredConceptsEvaluated ?? 1280}+ KB
          </span>
        </div>
        <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
          {setup.fusionParticipation.map((fp) => (
            <div
              key={fp.strategyId}
              className="p-1.5 rounded bg-slate-900/50 border border-slate-700/50 space-y-1"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-bold text-cyan-300 truncate">
                  {fp.strategyLabel} ({fp.weightPct}% wt)
                </span>
                <span className="text-emerald-400 shrink-0">
                  {fp.matchedConceptCount}/{fp.totalStoredConcepts} · {fp.calibratedWinRatePct}% WR
                </span>
              </div>
              {fp.alignedConcepts.slice(0, 3).map((c) => (
                <div key={c.conceptId} className="text-[9px] text-slate-300 pl-2 border-l border-cyan-500/40">
                  <strong className="text-white">{c.conceptName}</strong> ({c.winRatePct}%): {c.evidence}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (setup.triggeredConcepts && setup.triggeredConcepts.length > 0) {
    return (
      <div className="p-2.5 rounded-lg border border-cyan-500/35 bg-cyan-500/5 space-y-1.5 text-[10px] font-mono">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-cyan-400 uppercase">
            Triggered Isolated Concepts ({setup.triggeredConcepts.length})
          </span>
          <span className="text-emerald-400">
            {setup.totalStoredConceptsEvaluated ?? 160} Silo Concepts
          </span>
        </div>
        {setup.triggeredConcepts.slice(0, 4).map((c) => (
          <div key={c.conceptId} className="text-[9px] text-slate-300 pl-2 border-l border-cyan-500/40">
            <strong className="text-white">{c.conceptName}</strong> ({c.winRatePct}%): {c.evidence}
          </div>
        ))}
        {setup.invalidationSummary && (
          <div className="pt-1 border-t border-cyan-500/20 text-[9px] text-rose-300">
            <strong>Invalidation:</strong> {setup.invalidationSummary}
          </div>
        )}
      </div>
    );
  }

  return null;
};

export const VisionToolsDropdown: React.FC<VisionToolsDropdownProps> = ({
  theme = 'dark',
  activeStrategies,
  unifiedMode,
  showEntryZone,
  qualityFilter,
  summary,
  onToggleStrategy,
  onHideAllStrategies,
  onToggleUnifiedMode,
  onToggleEntryZone,
  onChangeQualityFilter,
  onSelectSetup,
  onUnlockSetup,
  rrTargetMode = 'STRUCTURAL',
  onChangeRrMode,
  strategyDataScope = 'LIVE',
  onChangeDataScope,
  activeEntryZoneTab = 'daily_sweep',
  onChangeEntryZoneTab,
  activeEntryZoneId = null,
  onSelectEntryZone,
  candles = [],
  timeframe = '1h',
  liveBid,
  liveAsk,
}) => {
  const isLight = theme === 'light';
  const [isOpen, setIsOpen] = useState(false);
  const [panelView, setPanelView] = useState<'root' | 'strategies' | 'entry_zone'>('root');
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  const activeCount = unifiedMode ? VISION_STRATEGY_METADATA.length : activeStrategies.length;
  const totalSetups = summary.filteredSetups.length;
  const dec = summary.priceDecimals;

  const gradeBadgeClass = (grade: VisionStrategySetup['grade']) => {
    if (grade === 'A+') return 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40';
    if (grade === 'A') return 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40';
    return 'bg-amber-500/20 text-amber-400 border-amber-500/40';
  };

  return (
    <div ref={wrapperRef} className="relative inline-block">
      {/* Main Toolbar Trigger matching Reference Image 1 */}
      <button
        type="button"
        onClick={() => {
          setIsOpen((prev) => !prev);
          if (!isOpen) setPanelView('root');
        }}
        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border transition-all shadow-xs ${
          isOpen || activeCount > 0
            ? isLight
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-terminal-800 text-cyan-300 border-cyan-500/50'
            : isLight
            ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
            : 'bg-terminal-800 border-terminal-border text-slate-200 hover:bg-terminal-700'
        }`}
        title="Vision Tools: Strategies & Single-Price Entry Trigger Overlays"
        aria-expanded={isOpen}
      >
        <Sparkles className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
        <span>Vision Tools</span>
        {activeCount > 0 && (
          <span className="px-1.5 py-0.2 rounded-full bg-cyan-500/25 text-cyan-300 text-[10px] font-bold">
            {unifiedMode ? 'UNIFIED' : activeCount}
          </span>
        )}
        <ChevronDown className={`w-3 h-3 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {/* Unrestricted Non-Clipped Floating Dropdown Menu */}
      {isOpen && (
        <div
          className={`min-h-0 absolute left-0 top-full mt-1.5 z-[160] w-[345px] sm:w-[410px] max-w-[92vw] max-h-[82vh] overflow-y-auto rounded-2xl border shadow-2xl backdrop-blur-md transition-all ${
            isLight
              ? 'bg-white/98 border-slate-200 text-slate-900'
              : 'bg-terminal-950/98 border-terminal-border text-slate-100'
          }`}
        >
          {panelView === 'root' ? (
            <div className="p-3 space-y-2.5">
              {/* Root Menu Header with Two-Month Full Pro Unlocked Badge */}
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200/80 dark:border-terminal-border/80">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold tracking-wide">Vision Tools</span>
                  <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/35 text-[9px] font-mono font-bold">
                    60D PRO UNLOCKED
                  </span>
                </div>
                <span className="text-[10px] font-mono text-slate-400">
                  {totalSetups} {qualityFilter.replace(/_/g, '+')} setups
                </span>
              </div>

              {/* Strategies Entry Row (Submenu Trigger matching Image 1) */}
              <button
                type="button"
                onClick={() => setPanelView('strategies')}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl border transition-colors ${
                  isLight
                    ? 'border-transparent hover:bg-slate-100 text-slate-800'
                    : 'border-transparent hover:bg-terminal-800/80 text-slate-100'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <ListFilter className="w-4 h-4 text-slate-500 dark:text-slate-300" />
                  <div className="text-left">
                    <div className="text-xs font-semibold">Strategies</div>
                    <div className="text-[10px] text-slate-400">
                      {unifiedMode
                        ? 'Unified Multi-Framework Mode'
                        : activeStrategies.length > 0
                        ? activeStrategies
                            .map((id) => VISION_STRATEGY_METADATA.find((m) => m.id === id)?.label || id)
                            .join(', ')
                        : 'ICT, SMC Concept, Price Action, Elliott Wave, Fusion'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {totalSetups > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-400 text-[10px] font-mono font-bold">
                      {totalSetups}
                    </span>
                  )}
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                </div>
              </button>

              {/* Entry Zone Row (Submenu Trigger for 3 Tabs + Preserved Toggle Switch) */}
              <div
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl border transition-colors ${
                  isLight
                    ? 'border-transparent hover:bg-slate-100 text-slate-800'
                    : 'border-transparent hover:bg-terminal-800/80 text-slate-100'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setPanelView('entry_zone')}
                  className="flex-1 flex items-center gap-2.5 text-left min-w-0 pr-2"
                >
                  <Crosshair className="w-4 h-4 text-cyan-500 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold flex items-center gap-1.5">
                      <span>Entry Triggers</span>
                      <ChevronRight className="w-3 h-3 text-slate-400" />
                    </div>
                    <div className="text-[10px] text-slate-400 truncate">
                      Daily Sweep, SMC Entries &amp; Long Term Swing
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  role="switch"
                  aria-checked={showEntryZone}
                  onClick={() => onToggleEntryZone(!showEntryZone)}
                  className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 ${
                    showEntryZone
                      ? 'bg-cyan-600'
                      : isLight
                      ? 'bg-slate-300'
                      : 'bg-terminal-700'
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded-full bg-white shadow transition-transform ${
                      showEntryZone ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Institutional Entry Gate Telemetry (MTF, DXY/US10Y, Event Blackout, Time Dilation & Regime) */}
              {(summary.institutionalGateTelemetry || summary.timeDilationEvaluation) && (
                <div className="px-2.5 py-1.5 rounded-lg border border-slate-500/20 bg-slate-500/5 text-[9.5px] font-mono space-y-1">
                  {summary.institutionalGateTelemetry && (
                    <div className="flex items-center justify-between gap-1.5 flex-wrap">
                      <span className={summary.institutionalGateTelemetry.mtfAligned ? 'text-emerald-400 font-bold' : 'text-amber-400 font-bold'}>
                        MTF: {summary.institutionalGateTelemetry.htfBias}/{summary.institutionalGateTelemetry.ltfBias}
                      </span>
                      <span className={summary.institutionalGateTelemetry.macroCorrelationAligned ? 'text-cyan-400' : 'text-rose-400 font-bold'}>
                        DXY:{summary.institutionalGateTelemetry.dxyStance} • US10Y:{summary.institutionalGateTelemetry.us10yStance}
                      </span>
                      <span className={summary.institutionalGateTelemetry.eventBlackoutActive ? 'text-rose-400 font-bold' : 'text-emerald-400 font-bold'}>
                        {summary.institutionalGateTelemetry.eventBlackoutActive ? 'EVENT BLACKOUT' : 'GATE: >=85% WR'}
                      </span>
                    </div>
                  )}
                  {summary.timeDilationEvaluation && (
                    <div className="flex items-center justify-between gap-1.5 flex-wrap pt-1 border-t border-slate-500/15">
                      <span className="text-violet-300 font-bold">
                        TD-{summary.timeDilationEvaluation.nearestKeyCycleNumber} ({summary.timeDilationEvaluation.compressionState.replace(/_/g, ' ')})
                      </span>
                      <span className="text-cyan-300">
                        TDI: {summary.timeDilationEvaluation.timeDilationIndex}
                      </span>
                      <span className="text-amber-300 font-bold">
                        Regime: {summary.adaptiveRegime?.regime || summary.timeDilationEvaluation.regime.regime}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Active Setup Interactive Click-to-Expand Entry Card */}
              {summary.primarySetup ? (
                <div className="space-y-2">
                  <InteractiveEntryCard
                    symbol={summary.symbol}
                    timeframe={timeframe || summary.timeframe}
                    direction={summary.primarySetup.direction}
                    grade={summary.primarySetup.grade}
                    score={summary.primarySetup.score}
                    strategyLabel={summary.primarySetup.strategyLabel}
                    modeBadge={summary.executionMode}
                    entryPrice={summary.primarySetup.entryPrice}
                    stopLoss={summary.primarySetup.stopLoss}
                    takeProfit={summary.primarySetup.target1}
                    riskReward={summary.primarySetup.riskReward}
                    priceDecimals={dec}
                    candles={candles}
                    liveBid={liveBid}
                    liveAsk={liveAsk}
                    factors={summary.primarySetup.factors}
                    rationale={summary.primarySetup.rationale}
                    geometry={summary.primarySetup.geometry}
                    theme={theme}
                    isLocked={summary.primarySetup.isLocked}
                    compact={true}
                    onLockSetup={onSelectSetup ? () => onSelectSetup(summary.primarySetup!) : undefined}
                    onUnlockSetup={onUnlockSetup ? () => onUnlockSetup(summary.primarySetup!.strategyId) : undefined}
                  />
                  <SetupAttributionPanel setup={summary.primarySetup} executionMode={summary.executionMode} />
                </div>
              ) : (
                <div className="px-3 py-2 rounded-lg text-[10px] font-mono text-amber-300 bg-amber-500/5 border border-amber-500/25 space-y-1">
                  <div className="font-bold uppercase">NO-TRADE (FAIL-CLOSED GATE)</div>
                  <div className="text-slate-400">
                    {summary.institutionalGateTelemetry?.eventBlackoutActive
                      ? `Suppressed during ${summary.institutionalGateTelemetry.blackoutEventName || 'CPI/NFP/FOMC'} blackout window.`
                      : summary.institutionalGateTelemetry?.suppressedReasons?.length
                        ? `Withheld setup: ${summary.institutionalGateTelemetry.suppressedReasons[0]}`
                        : 'Structural / win-rate confluence below institutional threshold. Waiting for qualified trigger.'}
                  </div>
                </div>
              )}
            </div>
          ) : panelView === 'entry_zone' ? (
            <div className="p-3 space-y-2.5">
              {/* Entry Zone Submenu Header */}
              <div className="flex items-center justify-between pb-1.5 border-b border-slate-200/80 dark:border-terminal-border/80">
                <button
                  type="button"
                  onClick={() => setPanelView('root')}
                  className="flex items-center gap-1.5 text-xs font-bold hover:text-cyan-400 transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Single-Point Trigger Scanner</span>
                </button>
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/35 text-[9px] font-mono font-bold">
                  2M UNLOCKED
                </span>
              </div>

              {/* 3 Dedicated Entry Zone Tabs */}
              <div className="grid grid-cols-3 gap-1">
                {ENTRY_ZONE_TABS_METADATA.map((tab) => {
                  const active = activeEntryZoneTab === tab.id;
                  const count = (summary.entryZonesByCategory?.[tab.id] || []).length;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => onChangeEntryZoneTab?.(tab.id)}
                      className={`py-1.5 px-1.5 rounded-lg text-[10px] font-bold border transition-colors text-center ${
                        active
                          ? 'bg-cyan-600 text-white border-cyan-500'
                          : isLight
                            ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                            : 'bg-terminal-900 border-terminal-border text-slate-300 hover:text-white'
                      }`}
                    >
                      <div className="truncate">{tab.shortLabel}</div>
                      <div className="text-[8.5px] opacity-80 font-mono">{count} setups</div>
                    </button>
                  );
                })}
              </div>

              {/* Active Tab Setups */}
              <div className="space-y-1.5">
                {(summary.entryZonesByCategory?.[activeEntryZoneTab] || []).map((ez) => (
                  <InteractiveEntryCard
                    key={ez.id}
                    symbol={summary.symbol}
                    timeframe={timeframe || summary.timeframe}
                    direction={ez.direction}
                    grade={ez.grade}
                    score={ez.confluenceScore}
                    strategyLabel={ez.structuralAnchorLabel}
                    entryPrice={ez.entryTrigger}
                    stopLoss={ez.tightStopLoss}
                    takeProfit={ez.holdTarget1}
                    riskReward={ez.riskReward}
                    priceDecimals={dec}
                    candles={candles}
                    liveBid={liveBid}
                    liveAsk={liveAsk}
                    factors={[ez.categoryLabel, ez.statusTag]}
                    rationale={ez.rationale}
                    theme={theme}
                    isLocked={activeEntryZoneId === ez.id}
                    compact={true}
                    onLockSetup={() => {
                      onToggleEntryZone(true);
                      onSelectEntryZone?.(ez);
                    }}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="p-3 space-y-2.5">
              {/* Strategies Header matching Image 2 (with Back & Hide all) */}
              <div className="flex items-center justify-between pb-1.5 border-b border-slate-200/80 dark:border-terminal-border/80">
                <button
                  type="button"
                  onClick={() => setPanelView('root')}
                  className="flex items-center gap-1.5 text-xs font-bold hover:text-cyan-400 transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Strategies</span>
                </button>
                <div className="flex items-center gap-1.5">
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-[9px] font-mono font-bold">
                    2-MO PRO
                  </span>
                  <button
                    type="button"
                    onClick={onHideAllStrategies}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
                      isLight
                        ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                        : 'bg-terminal-900 border-terminal-border text-slate-300 hover:text-white hover:bg-terminal-800'
                    }`}
                  >
                    Hide all
                  </button>
                </div>
              </div>

              {/* Feed Scope (Live vs 60-Day Historical Retrospective) & R:R Preset */}
              <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono">
                <button
                  type="button"
                  onClick={() => onChangeDataScope?.(strategyDataScope === 'LIVE' ? 'HISTORICAL_60D' : 'LIVE')}
                  className={`py-1.5 px-2 rounded-lg border font-bold transition-colors ${
                    strategyDataScope === 'HISTORICAL_60D'
                      ? 'bg-purple-600 text-white border-purple-500'
                      : isLight
                        ? 'bg-white border-slate-300 text-slate-700'
                        : 'bg-terminal-900 border-terminal-border text-slate-300'
                  }`}
                >
                  {strategyDataScope === 'HISTORICAL_60D' ? '60D RETROSPECTIVE' : 'LIVE FEED'}
                </button>
                <button
                  type="button"
                  onClick={() => onChangeRrMode?.(rrTargetMode === '1:1' ? 'STRUCTURAL' : '1:1')}
                  className={`py-1.5 px-2 rounded-lg border font-bold transition-colors ${
                    rrTargetMode === '1:1'
                      ? 'bg-amber-600 text-white border-amber-500'
                      : isLight
                        ? 'bg-white border-slate-300 text-slate-700'
                        : 'bg-terminal-900 border-terminal-border text-slate-300'
                  }`}
                >
                  {rrTargetMode === '1:1' ? '1:1 A-SETUP MODE' : 'STRUCTURAL R:R'}
                </button>
              </div>

              {strategyDataScope === 'HISTORICAL_60D' && summary.historicalStats && (
                <div className="px-2.5 py-1.5 rounded-lg bg-purple-500/10 border border-purple-500/30 text-[10px] font-mono flex items-center justify-between text-purple-300">
                  <span>60D Scan ({summary.historicalStats.totalEvaluatedBars} bars)</span>
                  <span className="font-bold">Hit Rate ~{summary.historicalStats.estimatedHitRatePct}%</span>
                </div>
              )}

              {summary.aPlusIndex && (
                <div className="px-2.5 py-1.5 rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-[10px] font-mono space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-cyan-400">8-METHODOLOGY A+ INDEX</span>
                    <span className="font-bold text-emerald-400">
                      {summary.aPlusIndex.dominantAlignedCount}/8 {summary.aPlusIndex.dominantDirection} ({summary.aPlusIndex.multiStrategyConfluenceScore}%)
                    </span>
                  </div>
                  <div className="text-[9px] text-slate-400 truncate">
                    POC {summary.aPlusIndex.volumeProfile.poc} • AVWAP {summary.aPlusIndex.volumeProfile.anchoredVwap} • Z={summary.aPlusIndex.quantMomentum.zScore20}
                  </div>
                  {(summary.calibrationSummary || summary.aPlusIndex.calibrationSummary) && (() => {
                    const cal = summary.calibrationSummary || summary.aPlusIndex!.calibrationSummary!;
                    return (
                      <div className="text-[9px] text-emerald-400/90 flex items-center justify-between gap-2 pt-0.5 border-t border-cyan-500/20">
                        <span>Backtest: {cal.verifiedCount} Verified • {cal.avgVerifiedWinRatePct}% WR (+{cal.avgVerifiedExpectancyR}R)</span>
                        <span className="text-rose-400 shrink-0">{cal.purgedCount} Purged</span>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* 8 Core Methodologies + Fusion List */}
              <div className="space-y-1">
                {VISION_STRATEGY_METADATA.map((meta) => {
                  const isOn = unifiedMode || activeStrategies.includes(meta.id);
                  const todayCount = summary.totalTodayByStrategy[meta.id] ?? 0;
                  return (
                    <div
                      key={meta.id}
                      onClick={() => onToggleStrategy(meta.id)}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl cursor-pointer transition-colors ${
                        isOn
                          ? isLight
                            ? 'bg-cyan-50/80 text-slate-900'
                            : 'bg-cyan-950/35 text-white'
                          : isLight
                          ? 'hover:bg-slate-100 text-slate-800'
                          : 'hover:bg-terminal-800/70 text-slate-200'
                      }`}
                      title={meta.description}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className={isOn ? 'text-cyan-500' : 'text-slate-400'}>{STRATEGY_ICONS[meta.id]}</span>
                        <span className="text-xs font-semibold truncate">{meta.label}</span>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="text-[11px] font-mono text-slate-400">
                          {todayCount} {strategyDataScope === 'HISTORICAL_60D' ? 'in 60d' : 'today'}
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isOn}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleStrategy(meta.id);
                          }}
                          className={`w-9 h-5 rounded-full p-0.5 transition-colors ${
                            isOn
                              ? 'bg-cyan-600'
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

              {/* Unified Multi-Framework Mode Toggle */}
              <div
                className={`px-2.5 py-2 rounded-xl border flex items-center justify-between ${
                  isLight
                    ? 'bg-slate-50 border-slate-200'
                    : 'bg-terminal-900/80 border-terminal-border'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Eye className="w-3.5 h-3.5 text-amber-400" />
                  <span className="text-[11px] font-bold">Unified Combined Mode</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={unifiedMode}
                  onClick={() => onToggleUnifiedMode(!unifiedMode)}
                  className={`w-9 h-5 rounded-full p-0.5 transition-colors ${
                    unifiedMode ? 'bg-amber-500' : isLight ? 'bg-slate-300' : 'bg-terminal-700'
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded-full bg-white shadow transition-transform ${
                      unifiedMode ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Setup Quality Tier Filter (A+ Only / A+ & A / A+ / A / B) */}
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
                        qualityFilter === opt.id
                          ? 'bg-cyan-600 text-white border-cyan-500'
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

              {/* Qualified High-Probability Interactive Entry Cards */}
              {summary.filteredSetups.length > 0 && (
                <div className="space-y-2 pt-1 border-t border-slate-200/80 dark:border-terminal-border/80">
                  {summary.filteredSetups.slice(0, 3).map((setup) => (
                    <div key={setup.id} className="space-y-2">
                      <InteractiveEntryCard
                        symbol={summary.symbol}
                        timeframe={timeframe || summary.timeframe}
                        direction={setup.direction}
                        grade={setup.grade}
                        score={setup.score}
                        strategyLabel={setup.strategyLabel}
                        modeBadge={summary.executionMode}
                        entryPrice={setup.entryPrice}
                        stopLoss={setup.stopLoss}
                        takeProfit={setup.target1}
                        riskReward={setup.riskReward}
                        priceDecimals={dec}
                        candles={candles}
                        liveBid={liveBid}
                        liveAsk={liveAsk}
                        factors={setup.factors}
                        rationale={setup.rationale}
                        geometry={setup.geometry}
                        theme={theme}
                        isLocked={setup.isLocked}
                        compact={true}
                        onLockSetup={onSelectSetup ? () => onSelectSetup(setup) : undefined}
                        onUnlockSetup={onUnlockSetup ? () => onUnlockSetup(setup.strategyId) : undefined}
                      />
                      <SetupAttributionPanel setup={setup} executionMode={summary.executionMode} />
                    </div>
                  ))}
                </div>
              )}

              {/* Footer Helper Note + Knowledge Repository Telemetry */}
              <div className="pt-1 space-y-1">
                {summary.knowledgeRepoDiagnostics && (
                  <div className="flex items-center justify-between text-[10px] px-2 py-1 rounded bg-emerald-500/10 border border-emerald-500/25 text-emerald-500 font-bold">
                    <span>KB: {summary.knowledgeRepoDiagnostics.verifiedSetupsCount}/{summary.knowledgeRepoDiagnostics.totalCatalogEvaluated} A+ Setups ({summary.knowledgeRepoDiagnostics.yearsBacktested}Y)</span>
                    <span>{summary.executionMode === 'ISOLATED_SINGLE' ? 'STRICT ISOLATED' : 'UNIFIED 1-ENTRY'}</span>
                  </div>
                )}
                <p className="text-[11px] leading-snug text-slate-400">
                  {unifiedMode
                    ? 'Collab Unified Mode: Hierarchical weighted consensus across Structural, Order Flow, Macro & Time Dilation Temporal Gate — rejects conflicting setups.'
                    : 'Single-Strategy Mode: Isolates the selected methodology (incl. Time Dilation Theory) against its calibrated A+ Knowledge Base & regime gate.'}
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
