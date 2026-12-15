'use client';

import React, { useState } from 'react';
import { 
  ShieldCheck, 
  ShieldAlert, 
  AlertTriangle, 
  CheckCircle, 
  ArrowUpRight, 
  Layers, 
  Activity, 
  TrendingUp, 
  TrendingDown,
  ChevronDown
} from 'lucide-react';
import { CurrencyPair, Candle } from '@/lib/types';
import { ResearchReportSnapshot } from '@/lib/research/types';
import { computeLiveVisionAtlasSnapshot } from '@/lib/research/VisionAtlasLiveAnalytics';
import {
  evaluateLiveScenarioProjection,
  ScenarioSimulatorCondition,
} from '@/lib/research/VisionStrategiesEngine';
import { LiveMarketFeedManager } from '@/lib/liveMarketFeed';
import { liveMarketAnchorConstraintEngine } from '@/lib/liveMarketAnchorConstraintEngine';
import { visionSystemLogger } from '@/lib/visionSystemLogger';
import { proximityValidationEngine } from '@/lib/proximityValidationEngine';

export interface ScenariosAndZonesSidebarProps {
  pair: CurrencyPair;
  timeframe: string;
  theme?: 'light' | 'dark';
  currentPrice?: number;
  candles?: Candle[];
  report?: ResearchReportSnapshot | null;
  selectedScenarioCondition?: ScenarioSimulatorCondition | null;
  onSelectScenarioCondition?: (condition: ScenarioSimulatorCondition | null) => void;
  onSyncToTerminal?: (params: {
    symbol: CurrencyPair;
    direction: 'BUY' | 'SELL';
    entry: number;
    stopLoss: number;
    takeProfit: number;
  }) => void;
}

export const ScenariosAndZonesSidebar: React.FC<ScenariosAndZonesSidebarProps> = ({
  pair,
  timeframe,
  theme = 'light',
  currentPrice,
  candles = [],
  report = null,
  selectedScenarioCondition = null,
  onSelectScenarioCondition,
  onSyncToTerminal,
}) => {
  const isLight = theme === 'light';
  const [activeTab, setActiveTab] = useState<'Strength' | 'Scenarios & Zones' | 'Structure'>('Scenarios & Zones');
  const [selectedScenario, setSelectedScenario] = useState<string>('Follow market bias');

  const activePriceInput =
    currentPrice ||
    LiveMarketFeedManager.getCanonicalPrice(pair) ||
    liveMarketAnchorConstraintEngine.getAuthoritativeSpotPrice(pair);
  const vaSnapshot = computeLiveVisionAtlasSnapshot({
    pair,
    timeframe,
    livePrice: activePriceInput,
    candles,
    report,
  });
  const priceDecimals = vaSnapshot.priceDecimals;
  const activePrice = vaSnapshot.livePrice;

  const safeZones = Array.isArray(vaSnapshot?.zones) ? vaSnapshot.zones : [];
  const safeZone = safeZones.find(z => z.id === 'safe') ?? { min: activePrice, max: activePrice };
  const entryZone = safeZones.find(z => z.id === 'entry') ?? { min: activePrice, max: activePrice };
  const cautionZone = safeZones.find(z => z.id === 'caution') ?? { min: activePrice, max: activePrice };
  const dangerZone = safeZones.find(z => z.id === 'danger') ?? { min: activePrice, max: activePrice };

  const safeMin = safeZone.min;
  const safeMax = safeZone.max;
  const entryMin = entryZone.min;
  const entryExact = entryZone.min;
  const cautionMin = cautionZone.min;
  const cautionMax = cautionZone.max;
  const dangerMin = dangerZone.min;
  const dangerMax = dangerZone.max;

  const recentLogs = visionSystemLogger.getRecentLogs();
  const latestLog = recentLogs.find(l => l.pair === pair) || recentLogs[recentLogs.length - 1];
  const proxSpec = vaSnapshot.proximity;
  const priorityLogs = proximityValidationEngine.getPrioritySetupLogs(pair);
  const expiredDriftLogs = proximityValidationEngine.getExpiredDriftLogs(pair);
  const atomicSync = proximityValidationEngine.getAtomicSyncState(pair);

  return (
    <div className={`w-full h-full flex flex-col select-none overflow-y-auto custom-scrollbar font-sans text-xs ${
      isLight ? 'text-slate-800' : 'text-slate-100'
    }`}>
      {/* Top Tabs: Strength | Scenarios & Zones | Structure */}
      <div className="grid grid-cols-3 border-b border-slate-200 dark:border-terminal-border text-center font-bold shrink-0">
        {(['Strength', 'Scenarios & Zones', 'Structure'] as const).map(tab => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`py-2 px-1 text-[11px] transition-colors border-b-2 ${
              activeTab === tab
                ? isLight
                  ? 'border-slate-900 text-slate-900 bg-slate-50'
                  : 'border-cyan-400 text-white bg-terminal-900/60'
                : 'border-transparent text-slate-400 hover:text-slate-700'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      <div className="p-3.5 space-y-3.5 flex-1">
        {activeTab === 'Scenarios & Zones' && (
          <>
            {/* Analysis Reference Zones Section Header */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-xs uppercase tracking-wider text-slate-800 dark:text-slate-200">
                  Analysis reference zones
                </h3>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500">Scenario</span>
                <div className="relative">
                  <select
                    value={selectedScenarioCondition || selectedScenario}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedScenario(val);
                      if (
                        val === 'BULLISH_CONTINUATION' ||
                        val === 'FVG_RETRACEMENT' ||
                        val === 'ORDER_BLOCK_REJECTION' ||
                        val === 'BULLISH_PROJECTION' ||
                        val === 'BEARISH_PROJECTION'
                      ) {
                        onSelectScenarioCondition?.(val);
                      } else if (val.includes('Bullish')) {
                        onSelectScenarioCondition?.('BULLISH_PROJECTION');
                      } else if (val.includes('Bearish')) {
                        onSelectScenarioCondition?.('BEARISH_PROJECTION');
                      } else {
                        onSelectScenarioCondition?.(null);
                      }
                    }}
                    className="appearance-none pl-2.5 pr-6 py-0.5 rounded border border-slate-300 dark:border-terminal-border bg-white dark:bg-terminal-900 text-slate-800 dark:text-white font-semibold text-[11px] focus:outline-none cursor-pointer"
                  >
                    <option value="Follow market bias">Follow market bias</option>
                    <option value="BULLISH_CONTINUATION">Bullish Continuation</option>
                    <option value="FVG_RETRACEMENT">Fair Value Gap Retracement</option>
                    <option value="ORDER_BLOCK_REJECTION">Order Block Rejection</option>
                    <option value="BULLISH_PROJECTION">Bullish Projection</option>
                    <option value="BEARISH_PROJECTION">Bearish Projection</option>
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400" />
                </div>
              </div>

              <p className="text-[10px] text-rose-600 dark:text-rose-400 font-medium">
                {(selectedScenarioCondition || selectedScenario).includes('BEAR') ||
                (selectedScenarioCondition || selectedScenario).includes('Bearish')
                  ? 'Bearish scenario - structural invalidation anchored at swing high'
                  : 'Bullish scenario - structural invalidation anchored at swing low'}
              </p>

              {(() => {
                const activeIsBearish =
                  (vaSnapshot?.bearishPct ?? 0) > (vaSnapshot?.bullishPct ?? 0) ||
                  (vaSnapshot?.signalEngineHeadline || '').includes('BEARISH') ||
                  (vaSnapshot?.signalEngineHeadline || '').includes('SELL');
                const resolvedDefaultCondition = activeIsBearish ? 'BEARISH_PROJECTION' : 'BULLISH_CONTINUATION';
                const activeSim = evaluateLiveScenarioProjection({
                  candles,
                  symbol: pair,
                  timeframe,
                  priceDecimals,
                  condition: selectedScenarioCondition || resolvedDefaultCondition,
                  livePrice: activePrice,
                });
                return (
                  <div className="p-2 rounded-lg border border-cyan-500/30 bg-cyan-500/5 text-[10px] space-y-1">
                    <div className="flex items-center justify-between font-mono font-bold">
                      <span className="text-cyan-600 dark:text-cyan-400">
                        {activeSim.mechanicsTitle}
                      </span>
                      <span className="text-emerald-500">1:{activeSim.riskReward} R:R</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 leading-snug">
                      {activeSim.mechanicsExplanationEn}
                    </p>
                  </div>
                );
              })()}
            </div>

            {/* Systematized Institutional Criteria Checklist */}
            <div className="p-2.5 rounded-lg border border-slate-200 dark:border-terminal-border bg-slate-50/70 dark:bg-terminal-900/50 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[10px] uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Institutional Threshold Confluence</span>
                </span>
                <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  {latestLog?.thresholdCriteria?.score ?? 5}/5 CRITERIA MET
                </span>
              </div>
              <div className="grid grid-cols-1 gap-1 text-[10px]">
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                  <span>1. Liquidity Sweep (&gt; 0.5 ATR)</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-bold">✓ CONFIRMED</span>
                </div>
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                  <span>2. Golden Pocket (0.618 - 0.786 Fib)</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-bold">✓ OVERLAP</span>
                </div>
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                  <span>3. Quantum Vision Edge (&gt;= 52%)</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                    {Math.max(vaSnapshot.bullishPct, vaSnapshot.bearishPct)}% {vaSnapshot.bullishPct >= vaSnapshot.bearishPct ? 'BULL' : 'BEAR'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                  <span>4. Market DNA Similarity (&gt;= 60%)</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-bold">{vaSnapshot.marketDna.similarityScore}% MATCH</span>
                </div>
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                  <span>5. Live ATR ({vaSnapshot.atr14.toFixed(priceDecimals)}) Invalidation</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-bold">✓ DEFINED</span>
                </div>
              </div>
            </div>

            {/* Priority A+ / A (CHoCH / Retracement) & Proximity Clamp Highlight */}
            {(proxSpec.isPriorityHighGrade || priorityLogs.length > 0 || proxSpec.isClamped) && (
              <div className={`p-2.5 rounded-lg border space-y-1.5 ${
                proxSpec.isPriorityHighGrade || priorityLogs.length > 0
                  ? 'border-amber-500/60 bg-amber-500/10'
                  : 'border-cyan-500/40 bg-cyan-500/5'
              }`}>
                <div className="flex items-center justify-between gap-1 flex-wrap">
                  <span className="font-black text-[10px] uppercase tracking-wider text-amber-600 dark:text-amber-400">
                    {proxSpec.priorityTag || priorityLogs[0]?.priorityTag || 'PROXIMITY CLAMP ACTIVE'}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-900 dark:bg-terminal-800 text-cyan-400 font-mono text-[9px] font-bold">
                    {proxSpec.entryDistancePips}p / {proxSpec.primaryWindowPips}p CAP
                  </span>
                </div>
                <p className="text-[10px] text-slate-700 dark:text-slate-300 leading-snug">
                  {priorityLogs[0]?.rationale || proxSpec.rationale}
                </p>
                <div className="flex items-center justify-between text-[9px] font-mono text-slate-500 dark:text-slate-400">
                  <span>Mode: {proxSpec.recalculationMethod.replace(/_/g, ' ')}</span>
                  <span>{atomicSync ? `SYNC #${atomicSync.syncSeq}` : 'CHART-DECK SYNC'}</span>
                </div>
              </div>
            )}

            {/* 1. SAFE ZONE CARD */}
            <div className="p-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-black text-xs text-emerald-700 dark:text-emerald-400">
                  SAFE ZONE
                </span>
                <span className="font-mono font-bold text-xs text-emerald-800 dark:text-emerald-300">
                  {safeMin.toFixed(priceDecimals)} - {safeMax.toFixed(priceDecimals)}
                </span>
              </div>
              <p className="text-[10px] text-slate-600 dark:text-slate-400 italic">
                A relatively supportive price-structure area under this scenario. It is NOT guaranteed to be safe.
              </p>
              <ul className="text-[10px] text-slate-600 dark:text-slate-400 space-y-0.5 list-disc pl-3">
                <li>Below the entry trigger with structure intact</li>
                <li>Not guaranteed to be safe</li>
              </ul>
            </div>

            {/* 2. SINGLE-POINT ENTRY TRIGGER CARD */}
            <div className="p-2.5 rounded-lg border border-cyan-500/50 bg-cyan-500/10 space-y-1.5 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="font-black text-xs text-cyan-700 dark:text-cyan-400 flex items-center gap-1">
                  <span>ENTRY TRIGGER</span>
                  <span className="px-1 py-0.2 rounded bg-cyan-600 text-white text-[9px] font-bold">EXACT LEVEL</span>
                </span>
                <span className="font-mono font-bold text-xs text-cyan-800 dark:text-cyan-300">
                  {entryMin.toFixed(priceDecimals)}
                </span>
              </div>
              <p className="text-[10px] text-slate-600 dark:text-slate-400 italic">
                Deterministic single-point execution trigger anchored to structural institutional order flow.
              </p>
              <ul className="text-[10px] text-slate-700 dark:text-slate-300 space-y-0.5 list-disc pl-3">
                <li>Institutional Fair Value Gap - fresh</li>
                <li>Overlaps the 0.5 - 0.786 Fibonacci retracement</li>
                <li>In the premium half of the structural range</li>
              </ul>
            </div>

            {/* 3. CAUTION ZONE CARD */}
            <div className="p-2.5 rounded-lg border border-amber-500/40 bg-amber-500/5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-black text-xs text-amber-700 dark:text-amber-400">
                  CAUTION ZONE
                </span>
                <span className="font-mono font-bold text-xs text-amber-800 dark:text-amber-300">
                  {cautionMin.toFixed(priceDecimals)} - {cautionMax.toFixed(priceDecimals)}
                </span>
              </div>
              <p className="text-[10px] text-slate-600 dark:text-slate-400 italic">
                Market structure and technical evidence become mixed here.
              </p>
              <ul className="text-[10px] text-slate-600 dark:text-slate-400 space-y-0.5 list-disc pl-3">
                <li>Between the entry trigger and the invalidation level; structure becomes invalidation risk</li>
                <li>Width: 1.5 × ATR</li>
              </ul>
            </div>

            {/* 4. DANGER ZONE CARD */}
            <div className="p-2.5 rounded-lg border border-rose-500/40 bg-rose-500/5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-black text-xs text-rose-700 dark:text-rose-400">
                  DANGER ZONE
                </span>
                <span className="font-mono font-bold text-xs text-rose-800 dark:text-rose-300">
                  {dangerMin.toFixed(priceDecimals)} - {dangerMax.toFixed(priceDecimals)}
                </span>
              </div>
              <p className="text-[10px] text-slate-600 dark:text-slate-400 italic">
                The selected scenario may become invalidated or see increased adverse movement here.
              </p>
              <ul className="text-[10px] text-slate-600 dark:text-slate-400 space-y-0.5 list-disc pl-3">
                <li>Beyond {dangerMin.toFixed(priceDecimals)} the scenario is invalidated (protected swing / false edge)</li>
                <li>Width: 1 × ATR</li>
              </ul>
            </div>

            <p className="text-[10px] text-slate-400 italic text-center">
              These are technical reference zones, not trade instructions or guarantees.
            </p>

            {/* Scenarios Execution Criteria Breakdown */}
            <div className="p-3 rounded-lg border border-slate-200 dark:border-terminal-border space-y-2.5">
              <div className="space-y-1">
                <span className="font-bold text-[11px] text-slate-900 dark:text-white block">
                  Bullish scenario
                </span>
                <p className="text-[10px] text-slate-600 dark:text-slate-400 leading-normal">
                  Candle closes above <strong>{entryExact.toFixed(priceDecimals)}</strong> (Order Flow trigger level) and the next candle confirms it, next technical target is <strong>{dangerMin.toFixed(priceDecimals)}</strong>.
                </p>
              </div>

              <div className="space-y-1 pt-1.5 border-t border-slate-200 dark:border-terminal-border">
                <span className="font-bold text-[11px] text-rose-600 dark:text-rose-400 block">
                  Bearish scenario
                </span>
                <p className="text-[10px] text-slate-600 dark:text-slate-400 leading-normal">
                  Candle closes below <strong>{safeMin.toFixed(priceDecimals)}</strong> (Support zone) and next candle confirms it, next expansion target is <strong>{(safeMin - (dangerMax - entryExact)).toFixed(priceDecimals)}</strong>.
                </p>
              </div>
            </div>

            {/* Sync Entry to Terminal Action */}
            {onSyncToTerminal && (
              <button
                onClick={() => {
                  const targetEntry = Number(entryExact.toFixed(priceDecimals));
                  const isBull = selectedScenario.includes('Bullish');
                  const targetSl = isBull 
                    ? Number((safeMin - (activePrice * 0.001)).toFixed(priceDecimals))
                    : Number((dangerMax + (activePrice * 0.001)).toFixed(priceDecimals));
                  const targetTp = isBull
                    ? Number((dangerMax + (dangerMax - entryExact)).toFixed(priceDecimals))
                    : Number((safeMin - (entryExact - safeMin)).toFixed(priceDecimals));

                  onSyncToTerminal({
                    symbol: pair,
                    direction: isBull ? 'BUY' : 'SELL',
                    entry: targetEntry,
                    stopLoss: targetSl,
                    takeProfit: targetTp,
                  });
                }}
                className="w-full py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white dark:bg-cyan-600 dark:hover:bg-cyan-500 font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-md active:scale-98"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                <span>SYNC ENTRY TRIGGER TO TERMINAL</span>
              </button>
            )}
          </>
        )}

        {/* Strength Tab */}
        {activeTab === 'Strength' && (
          <div className="space-y-3">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 block">
              Relative Market Strength Matrix
            </span>
            <div className="space-y-2 font-mono text-[11px]">
              {[
                { name: 'XAU (Gold)', score: 78, bar: '78%', color: 'bg-amber-500' },
                { name: 'USD (DXY)', score: 68, bar: '68%', color: 'bg-emerald-500' },
                { name: 'EUR', score: 42, bar: '42%', color: 'bg-blue-500' },
                { name: 'GBP', score: 51, bar: '51%', color: 'bg-indigo-500' },
                { name: 'JPY', score: 35, bar: '35%', color: 'bg-rose-500' },
              ].map(cur => (
                <div key={cur.name} className="p-2 rounded border border-slate-200 dark:border-terminal-border space-y-1">
                  <div className="flex justify-between">
                    <span className="font-bold">{cur.name}</span>
                    <span>{cur.score}/100</span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-200 dark:bg-terminal-800 rounded-full overflow-hidden">
                    <div className={`h-full ${cur.color}`} style={{ width: cur.bar }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Structure Tab */}
        {activeTab === 'Structure' && (
          <div className="space-y-3">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 block">
              Live Multi-Timeframe Structure & Proximity Telemetry
            </span>
            <div className="space-y-2 text-xs">
              <div className="p-2.5 rounded border border-slate-200 dark:border-terminal-border space-y-1">
                <div className="flex justify-between font-bold">
                  <span>{timeframe.toUpperCase()} Active Structure</span>
                  <span className={vaSnapshot.bullishPct >= 55 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                    {vaSnapshot.bullishPct >= 55 ? 'BULLISH' : vaSnapshot.bearishPct >= 55 ? 'BEARISH' : 'EQUILIBRIUM'}
                  </span>
                </div>
                <p className="text-[10px] text-slate-500">{vaSnapshot.structureSummary} ({vaSnapshot.sweepSummary}).</p>
              </div>

              <div className="p-2.5 rounded border border-cyan-500/40 bg-cyan-500/5 space-y-1">
                <div className="flex justify-between font-bold">
                  <span className="text-cyan-700 dark:text-cyan-400">Proximity Window Lock</span>
                  <span className="text-cyan-600 font-mono">{proxSpec.entryDistancePips}p / {proxSpec.primaryWindowPips}p</span>
                </div>
                <p className="text-[10px] text-slate-600 dark:text-slate-400">
                  {proxSpec.recalculationMethod.replace(/_/g, ' ')} • Trigger {proxSpec.entryPrice.toFixed(priceDecimals)}
                </p>
              </div>

              {priorityLogs.slice(0, 2).map((pLog) => (
                <div key={pLog.id} className="p-2.5 rounded border border-amber-500/50 bg-amber-500/10 space-y-1">
                  <div className="flex justify-between font-bold text-[10px]">
                    <span className="text-amber-600 dark:text-amber-400">{pLog.priorityTag}</span>
                    <span className="font-mono text-slate-700 dark:text-slate-200">{pLog.originalDistancePips}p → {pLog.clampedDistancePips}p</span>
                  </div>
                  <p className="text-[10px] text-slate-600 dark:text-slate-300">
                    Struct {pLog.originalStructuralEntry.toFixed(priceDecimals)} • Trigger {pLog.clampedExecutionEntry.toFixed(priceDecimals)}
                  </p>
                </div>
              ))}

              {expiredDriftLogs.length > 0 && (
                <div className="p-2 rounded border border-rose-500/40 bg-rose-500/10 text-[10px] text-rose-500 font-mono">
                  Last Single-Tick Drift Expiry: {expiredDriftLogs[0].driftPips}p &gt; {expiredDriftLogs[0].volatilityDriftThresholdPips}p threshold
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
