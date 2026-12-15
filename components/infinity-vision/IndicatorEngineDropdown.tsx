'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  Code2,
  Cpu,
  Lock,
  Play,
  ShieldCheck,
  Unlock,
  Zap,
} from 'lucide-react';
import type { Candle } from '@/lib/types';
import type {
  IndicatorCategoryId,
  IndicatorEngineEvaluationSummary,
  IndicatorExecutionMode,
  IndicatorSignalPayload,
} from '@/lib/indicators/IndicatorEngine';
import { InteractiveEntryCard } from '@/components/charts/InteractiveEntryCard';
import { VisionErrorBoundary } from './VisionErrorBoundary';

export interface IndicatorEngineDropdownProps {
  summary: IndicatorEngineEvaluationSummary;
  candles?: Candle[];
  liveBid?: number;
  liveAsk?: number;
  theme?: 'light' | 'dark';
  onToggleMaster: (enabled: boolean) => void;
  onChangeExecutionMode: (mode: IndicatorExecutionMode) => void;
  onToggleStrategy: (strategyId: string) => void;
  onTogglePineScript: (scriptId: string) => void;
  onUpdateCustomPineCode?: (scriptId: string, code: string) => void;
  onLockSignal?: (signal: IndicatorSignalPayload) => void;
  onUnlockSignal?: () => void;
  onDispatchMt5Signal?: (signal: IndicatorSignalPayload) => void;
}

export const IndicatorEngineDropdown: React.FC<IndicatorEngineDropdownProps> = ({
  summary,
  candles = [],
  liveBid,
  liveAsk,
  theme = 'dark',
  onToggleMaster,
  onChangeExecutionMode,
  onToggleStrategy,
  onTogglePineScript,
  onUpdateCustomPineCode,
  onLockSignal,
  onUnlockSignal,
  onDispatchMt5Signal,
}) => {
  const isLight = theme === 'light';
  const [isOpen, setIsOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState<IndicatorCategoryId | 'overview'>('overview');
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
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [isOpen]);

  const activeSignalsCount = summary.activeSignals.length;
  const dec = summary.priceDecimals || 2;
  const g = summary.gatingTelemetry;

  return (
    <div ref={wrapRef} className="relative">
      {/* Header Trigger Pill Right Beside Vision Tools */}
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold border transition-all ${
          summary.enabled
            ? isOpen
              ? 'bg-purple-600 text-white border-purple-500 ring-2 ring-purple-400/40'
              : 'bg-purple-600/20 text-purple-300 border-purple-500/50 hover:bg-purple-600/30'
            : isLight
              ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
              : 'bg-terminal-800 border-terminal-border text-slate-300 hover:text-white'
        }`}
        title="Standalone Indicator Engine & Pine Script v5/v6 Runtime (Isolated from Vision Tools)"
      >
        <Activity className="w-3.5 h-3.5 text-purple-400" />
        <span>Indicator Engine</span>
        <span
          className={`px-1 py-0.2 rounded text-[9px] font-mono ${
            summary.enabled
              ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-500/40'
              : 'bg-slate-500/20 text-slate-400'
          }`}
        >
          {summary.enabled ? `${summary.executionMode === 'AUTOPILOT' ? 'AUTO' : 'MAN'} • ${activeSignalsCount}` : 'OFF'}
        </span>
        <ChevronDown className={`w-3 h-3 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {/* Isolated Dropdown Panel */}
      {isOpen && (
        <div
          className={`fixed sm:absolute left-2 right-2 sm:left-auto sm:right-0 top-14 sm:top-full sm:mt-1.5 z-[90] sm:w-[390px] max-w-[96vw] max-h-[80vh] overflow-y-auto custom-scrollbar rounded-xl border shadow-2xl ${
            isLight
              ? 'bg-white border-slate-300 text-slate-800'
              : 'bg-terminal-950 border-purple-500/40 text-slate-100'
          }`}
        >
          {/* Top Master Toggle + Execution Mode Bar */}
          <div className="p-3 border-b border-slate-200/70 dark:border-terminal-border space-y-2.5 sticky top-0 bg-inherit z-10">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Cpu className="w-4 h-4 text-purple-400" />
                <span className="text-xs font-bold uppercase tracking-wider">Indicator Engine</span>
                <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/30">
                  ISOLATED
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={summary.enabled}
                onClick={() => onToggleMaster(!summary.enabled)}
                className={`px-2.5 py-1 rounded-md text-[10px] font-mono font-bold transition-colors ${
                  summary.enabled
                    ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                    : 'bg-slate-600 text-slate-200 hover:bg-slate-500'
                }`}
              >
                {summary.enabled ? 'ENABLED (ON)' : 'DISABLED (OFF)'}
              </button>
            </div>

            {/* Autopilot vs Manual Mode Selector */}
            <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
              <span className="text-slate-400">Execution Mode:</span>
              <div className="grid grid-cols-2 rounded-lg border border-terminal-border overflow-hidden">
                {(['MANUAL', 'AUTOPILOT'] as IndicatorExecutionMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onChangeExecutionMode(mode)}
                    className={`px-2.5 py-1 font-bold transition-colors ${
                      summary.executionMode === mode
                        ? mode === 'AUTOPILOT'
                          ? 'bg-purple-600 text-white'
                          : 'bg-cyan-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            {/* Real-Time Off-Main-Thread Gating Telemetry */}
            <div className="grid grid-cols-4 gap-1 text-[9.5px] font-mono bg-slate-500/10 rounded-lg p-1.5 border border-slate-500/20">
              <div>
                <span className="text-slate-400 block">HTF Bias</span>
                <strong className={g.htfBias === 'BULLISH' ? 'text-emerald-400' : g.htfBias === 'BEARISH' ? 'text-rose-400' : 'text-slate-300'}>
                  {g.htfBias}
                </strong>
              </div>
              <div>
                <span className="text-slate-400 block">ADX(14)</span>
                <strong className={g.adx14 >= 20 ? 'text-emerald-400' : 'text-amber-400'}>{g.adx14}</strong>
              </div>
              <div>
                <span className="text-slate-400 block">Vol Ratio</span>
                <strong className="text-cyan-400">{g.volumeRatio}x</strong>
              </div>
              <div>
                <span className="text-slate-400 block">Z-Score</span>
                <strong className="text-purple-300">{g.zScore20}</strong>
              </div>
            </div>

            {/* Category Navigation Tabs */}
            <div className="flex flex-wrap gap-1 text-[10px] font-mono">
              <button
                type="button"
                onClick={() => setActiveCategory('overview')}
                className={`px-2 py-1 rounded border ${
                  activeCategory === 'overview'
                    ? 'bg-purple-600 text-white border-purple-500 font-bold'
                    : 'border-terminal-border text-slate-400 hover:text-white'
                }`}
              >
                Overview ({activeSignalsCount})
              </button>
              {summary.categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCategory(cat.id)}
                  className={`px-2 py-1 rounded border ${
                    activeCategory === cat.id
                      ? 'bg-purple-600 text-white border-purple-500 font-bold'
                      : 'border-terminal-border text-slate-400 hover:text-white'
                  }`}
                >
                  {cat.id === 'ema_ribbons'
                    ? 'EMAs'
                    : cat.id === 'momentum_oscillators'
                      ? 'Momentum'
                      : cat.id === 'volatility_volume'
                        ? 'Vol/VWAP'
                        : 'Pine v5/6'}{' '}
                  ({cat.enabledCount}/{cat.totalCount})
                </button>
              ))}
            </div>
          </div>

          {/* Body Content */}
          <div className="p-3 space-y-2.5">
            {activeCategory === 'overview' && (
              <>
                {summary.primarySignal ? (
                  <VisionErrorBoundary
                    title="Indicator Entry Card"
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
                      strategyLabel={summary.primarySignal.strategyLabel}
                      modeBadge="SINGLE_STRATEGY"
                      entryPrice={summary.primarySignal.entryPrice}
                      stopLoss={summary.primarySignal.currentStopLoss}
                      takeProfit={summary.primarySignal.singleTarget}
                      riskReward={summary.primarySignal.riskReward}
                      priceDecimals={dec}
                      candles={candles}
                      liveBid={liveBid}
                      liveAsk={liveAsk}
                      factors={summary.primarySignal.factors}
                      rationale={`${summary.primarySignal.rationale} Trailing Profit Lock: +${summary.primarySignal.lockedProfitR}R (${summary.primarySignal.activeInvalidationCriteria}).`}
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
                            <span>DISPATCH SINGLE-TARGET ORDER TO MT5 AUTOPILOT</span>
                          </button>
                        )
                      }
                    />
                  </VisionErrorBoundary>
                ) : (
                  <div className="p-2.5 rounded-lg border border-slate-500/20 bg-slate-500/5 text-[10px] font-mono text-slate-400 space-y-1">
                    <div className="flex items-center gap-1.5 text-purple-300 font-bold">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Deterministic Gate Holding ({summary.enabled ? 'Scanning Live Stream' : 'Engine OFF'})</span>
                    </div>
                    {g.blockedReasons.length > 0 && (
                      <div className="text-[9.5px] text-amber-400">
                        Blocked: {g.blockedReasons[0]}
                      </div>
                    )}
                  </div>
                )}

                {summary.invalidatedExits.length > 0 && (
                  <div className="p-2 rounded-lg border border-rose-500/35 bg-rose-500/10 text-[10px] font-mono text-rose-300">
                    Autonomous Invalidation Abort: {summary.invalidatedExits[0].strategyId} ({summary.invalidatedExits[0].exitReason}) @ {summary.invalidatedExits[0].exitPrice}
                  </div>
                )}
              </>
            )}

            {activeCategory !== 'overview' && activeCategory !== 'pine_runtime' && (
              <div className="space-y-2">
                {summary.strategies
                  .filter((st) => st.category === activeCategory)
                  .map((st) => (
                    <div
                      key={st.id}
                      className="p-2.5 rounded-lg border border-terminal-border bg-slate-500/5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold">{st.name}</span>
                        <button
                          type="button"
                          onClick={() => onToggleStrategy(st.id)}
                          className={`px-2 py-0.5 rounded text-[9.5px] font-mono font-bold ${
                            st.enabled
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-600 text-slate-300'
                          }`}
                        >
                          {st.enabled ? 'ON' : 'OFF'}
                        </button>
                      </div>
                      <p className="text-[10px] text-slate-400">{st.description}</p>
                      <div className="flex items-center gap-3 text-[9.5px] font-mono text-emerald-400">
                        <span>WR: {st.calibratedWinRatePct}%</span>
                        <span>Exp: +{st.calibratedExpectancyR}R</span>
                        <span>PF: {st.calibratedProfitFactor}</span>
                        <span className="text-slate-400">ADX&ge;{st.minAdxRequired}</span>
                      </div>
                    </div>
                  ))}
              </div>
            )}

            {activeCategory === 'pine_runtime' && (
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
                              if (isEditing) {
                                setEditingPineId(null);
                              } else {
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
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default IndicatorEngineDropdown;
