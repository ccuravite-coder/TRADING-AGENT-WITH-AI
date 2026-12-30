'use client';

import React, { useMemo, useState } from 'react';
import { 
  Compass, 
  HelpCircle, 
  Play, 
  Volume2, 
  VolumeX, 
  Layers, 
  Bookmark, 
  Cpu, 
  Activity,
  CheckCircle2,
  AlertTriangle
} from 'lucide-react';
import { Candle, CurrencyPair } from '@/lib/types';
import { ResearchReportSnapshot } from '@/lib/research/types';
import { computeLiveVisionAtlasSnapshot } from '@/lib/research/VisionAtlasLiveAnalytics';
import { proximityValidationEngine } from '@/lib/proximityValidationEngine';
import {
  evaluateLiveScenarioProjection,
  SCENARIO_SIMULATOR_CONDITIONS,
  ScenarioSimulatorCondition,
} from '@/lib/research/VisionStrategiesEngine';

export interface VisionAtlasLabSidebarProps {
  pair: CurrencyPair;
  timeframe: string;
  theme?: 'light' | 'dark';
  onSimulate?: () => void;
  livePrice?: number;
  candles?: Candle[];
  report?: ResearchReportSnapshot | null;
  selectedScenarioCondition?: ScenarioSimulatorCondition | null;
  onSelectScenarioCondition?: (condition: ScenarioSimulatorCondition | null) => void;
}

export const VisionAtlasLabSidebar: React.FC<VisionAtlasLabSidebarProps> = ({
  pair,
  timeframe,
  theme = 'light',
  onSimulate,
  livePrice: propLivePrice,
  candles = [],
  report = null,
  selectedScenarioCondition = null,
  onSelectScenarioCondition,
}) => {
  const isLight = theme === 'light';
  const cleanPair = pair.replace('/', '');
  const [selectedLanguage, setSelectedLanguage] = useState<'ta' | 'en'>('en');
  const [isVoiceOn, setIsVoiceOn] = useState<boolean>(true);
  const [voiceSpeed, setVoiceSpeed] = useState<'SLOW' | 'NORMAL' | 'FAST'>('NORMAL');
  const [isExplaining, setIsExplaining] = useState<boolean>(false);
  const [explanationText, setExplanationText] = useState<string>('');
  const [localCondition, setLocalCondition] = useState<ScenarioSimulatorCondition>('BULLISH_CONTINUATION');
  const [showSimulatorPlot, setShowSimulatorPlot] = useState<boolean>(false);

  const activeCondition: ScenarioSimulatorCondition = selectedScenarioCondition || localCondition;
  const isSimulatorPlotted = Boolean(selectedScenarioCondition) || showSimulatorPlot;

  const vaSnapshot = useMemo(
    () =>
      computeLiveVisionAtlasSnapshot({
        pair,
        timeframe,
        livePrice: propLivePrice,
        candles,
        report,
      }),
    [pair, timeframe, propLivePrice, candles, report]
  );
  const decimals = vaSnapshot.priceDecimals;
  const activePrice = vaSnapshot.livePrice;
  const sweepPrice = (vaSnapshot.sweepPrice ?? activePrice).toFixed(decimals);
  const safeZones = Array.isArray(vaSnapshot?.zones) ? vaSnapshot.zones : [];
  const entryZone = safeZones.find(z => z.id === 'entry') ?? { min: activePrice, max: activePrice };
  const dangerZone = safeZones.find(z => z.id === 'danger') ?? { min: activePrice, max: activePrice };
  const entryMin = (entryZone?.min ?? activePrice).toFixed(decimals);
  const entryMax = (entryZone?.min ?? activePrice).toFixed(decimals);
  const stopThreshold = (dangerZone?.max ?? activePrice).toFixed(decimals);

  const liveScenarioProjection = useMemo(
    () =>
      evaluateLiveScenarioProjection({
        candles,
        symbol: pair,
        timeframe,
        priceDecimals: decimals,
        condition: activeCondition,
        livePrice: activePrice,
      }),
    [candles, pair, timeframe, decimals, activeCondition, activePrice]
  );

  const handleSelectScenario = (cond: ScenarioSimulatorCondition) => {
    setLocalCondition(cond);
    setShowSimulatorPlot(true);
    onSelectScenarioCondition?.(cond);
    const proj = evaluateLiveScenarioProjection({
      candles,
      symbol: pair,
      timeframe,
      priceDecimals: decimals,
      condition: cond,
      livePrice: activePrice,
    });
    setExplanationText(selectedLanguage === 'ta' ? proj.mechanicsExplanationTa : proj.mechanicsExplanationEn);
  };

  const handleAnalyseAndExplain = () => {
    setIsExplaining(true);
    const aiContextEn = report
      ? ` Multi-Agent Composite Score is ${report.compositeScore}/100 (Grade ${report.grade}, ${report.signal.replace(/_/g, ' ')}).`
      : '';
    const textEn = `Institutional Order Flow for ${cleanPair} on ${timeframe} (Live ${activePrice.toFixed(decimals)}): ${vaSnapshot.sweepSummary} with ${vaSnapshot.structureSummary}. Bullish probability is ${vaSnapshot.bullishPct}% vs Bearish ${vaSnapshot.bearishPct}%. Exact single-point entry trigger sits at ${entryMin}; invalidation threshold near ${stopThreshold}.${aiContextEn}`;
    const textTa = `${cleanPair} ${timeframe} நேரடி பகுப்பாய்வு (விலை ${activePrice.toFixed(decimals)}): ${sweepPrice} இல் பணப்புழக்க ஸ்வீப் கண்டறியப்பட்டது (${vaSnapshot.bullishPct}% Bullish / ${vaSnapshot.bearishPct}% Bearish). ${entryMin} விலையில் துல்லியமான ஒற்றை-புள்ளி என்ட்ரி டிரிக்கர் உள்ளது; ஆபத்து எல்லை ${stopThreshold}.`;
    
    const textToSpeak = selectedLanguage === 'ta' ? textTa : textEn;
    setExplanationText(textToSpeak);

    if (isVoiceOn && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(textToSpeak);
      utterance.lang = selectedLanguage === 'ta' ? 'ta-IN' : 'en-US';
      utterance.rate = voiceSpeed === 'SLOW' ? 0.8 : voiceSpeed === 'FAST' ? 1.2 : 1.0;
      utterance.onend = () => setIsExplaining(false);
      window.speechSynthesis.speak(utterance);
    } else {
      setTimeout(() => setIsExplaining(false), 3000);
    }
  };

  return (
    <div className={`w-full h-full flex flex-col select-none overflow-y-auto custom-scrollbar font-sans text-xs ${
      isLight ? 'text-slate-800' : 'text-slate-100'
    }`}>
      {/* Header */}
      <div className="p-3 border-b border-slate-200 dark:border-terminal-border flex items-start justify-between">
        <div>
          <div className="flex items-center gap-1.5">
            <Compass className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
            <h2 className="font-black text-xs uppercase tracking-wider text-slate-900 dark:text-white">
              VISION ATLAS LAB
            </h2>
          </div>
          <p className="text-[10px] text-slate-500 font-medium">Daily Advanced Market Analysis</p>
        </div>

        <button className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:underline">
          <HelpCircle className="w-3.5 h-3.5 text-slate-400" />
          <span>How to use</span>
        </button>
      </div>

      <div className="p-3.5 space-y-3.5 flex-1">
        {/* Language Selection: தமிழ் / English */}
        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-terminal-border bg-slate-50 dark:bg-terminal-900/40 space-y-1.5">
          <span className="font-bold text-[11px] text-slate-800 dark:text-white block">
            Language - மொழி
          </span>
          <p className="text-[10px] text-slate-500 leading-tight">
            Choose the language for the analysis, the chart labels and the voice. பகுப்பாய்வுக்கான மொழியைத் தேர்வு செய்யவும், விளக்கப்பட லேபிள்கள் மற்றும் குரல்.
          </p>

          <div className="flex items-center gap-1.5 pt-1">
            <button
              onClick={() => setSelectedLanguage('ta')}
              className={`px-3 py-1 rounded text-xs font-bold transition-colors ${
                selectedLanguage === 'ta'
                  ? 'bg-slate-900 text-white dark:bg-cyan-600'
                  : 'border border-slate-300 dark:border-terminal-border text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-terminal-800'
              }`}
            >
              தமிழ் (Tamil)
            </button>
            <button
              onClick={() => setSelectedLanguage('en')}
              className={`px-3 py-1 rounded text-xs font-bold transition-colors ${
                selectedLanguage === 'en'
                  ? 'bg-slate-900 text-white dark:bg-cyan-600'
                  : 'border border-slate-300 dark:border-terminal-border text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-terminal-800'
              }`}
            >
              English
            </button>
          </div>
        </div>

        {/* Institutional Liquidity Snapshot */}
        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-terminal-border space-y-2 font-mono text-[11px]">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Institutional liquidity
            </span>
            <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-terminal-800 font-bold text-slate-500">
              ESTIMATED
            </span>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-sans">Liquidity sweep:</span>
              <span className="font-bold text-slate-800 dark:text-slate-200 text-right">{vaSnapshot.sweepSummary}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-sans">Structure:</span>
              <span className="font-bold text-slate-800 dark:text-slate-200 text-right">{vaSnapshot.structureSummary}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 font-sans">Analysis confidence:</span>
              <span className={`font-bold ${vaSnapshot.confidenceLabel === 'High' ? 'text-emerald-500' : vaSnapshot.confidenceLabel === 'Medium' ? 'text-cyan-500' : 'text-amber-600'}`}>
                {vaSnapshot.confidenceLabel}
              </span>
            </div>
          </div>

          {/* Split Bar */}
          <div className="space-y-1 pt-1">
            <div className="flex justify-between text-[10px] font-bold">
              <span className="text-emerald-600">Bullish {vaSnapshot.bullishPct}%</span>
              <span className="text-rose-600">Bearish {vaSnapshot.bearishPct}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-terminal-800 overflow-hidden flex">
              <div className="bg-emerald-500 h-full transition-all" style={{ width: `${vaSnapshot.bullishPct}%` }} />
              <div className="bg-rose-500 h-full transition-all" style={{ width: `${vaSnapshot.bearishPct}%` }} />
            </div>
          </div>

          {/* Possible Reaction Zones */}
          <div className="pt-2 border-t border-slate-200 dark:border-terminal-border space-y-1">
            <span className="text-[10px] font-bold text-slate-500 uppercase block font-sans">Possible reaction zones</span>
            <div className="space-y-1 text-[11px] font-mono">
              {vaSnapshot.zones.map((z) => {
                const dotColor =
                  z.tone === 'rose'
                    ? 'bg-rose-500'
                    : z.tone === 'amber'
                    ? 'bg-amber-600'
                    : z.tone === 'cyan'
                    ? 'bg-cyan-500'
                    : 'bg-emerald-500';
                return (
                  <div key={z.id} className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${dotColor}`} />
                      <span className="text-slate-700 dark:text-slate-300">{z.name}</span>
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {z.id === 'entry' ? z.min.toFixed(decimals) : `${z.min.toFixed(decimals)} - ${z.max.toFixed(decimals)}`}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="mt-2 p-2 rounded border border-cyan-500/30 bg-cyan-500/5 space-y-1 font-mono text-[10px]">
              <div className="flex items-center justify-between">
                <span className="font-bold text-cyan-600 dark:text-cyan-400">PROXIMITY VALIDATOR</span>
                <span className="font-bold text-slate-800 dark:text-slate-100">
                  {vaSnapshot.proximity.entryDistancePips}p / {vaSnapshot.proximity.primaryWindowPips}p CAP
                </span>
              </div>
              <div className="flex items-center justify-between text-[9px] text-slate-500 dark:text-slate-400">
                <span>{vaSnapshot.proximity.recalculationMethod.replace(/_/g, ' ')}</span>
                <span>{vaSnapshot.proximity.priorityTag || 'STANDARD LOCK'}</span>
              </div>
              {proximityValidationEngine.getPrioritySetupLogs(pair).slice(0, 2).map((prio) => (
                <div key={prio.id} className="mt-1 p-1.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-700 dark:text-amber-300 text-[9px]">
                  <div className="flex justify-between font-bold">
                    <span>★ {prio.priorityTag}</span>
                    <span>{prio.originalDistancePips}p → {prio.clampedDistancePips}p</span>
                  </div>
                  <div className="truncate opacity-90">{prio.rationale}</div>
                </div>
              ))}
            </div>
            <p className="text-[9px] text-slate-400 italic pt-1 font-sans">
              Entry areas, invalidation and targets appear only when a sweep, a structure confirmation and enough history agree.
            </p>
          </div>
        </div>

        {/* Market Analysis & Explanation Form */}
        <div className="p-3 rounded-lg border border-slate-200 dark:border-terminal-border space-y-2.5">
          <span className="font-bold text-[11px] text-slate-900 dark:text-white block">
            Market analysis & explanation - {cleanPair} {timeframe}
          </span>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <select className="px-2 py-1 rounded border border-slate-300 dark:border-terminal-border bg-white dark:bg-terminal-900 text-slate-800 dark:text-slate-100 font-semibold">
              <option>{cleanPair}</option>
            </select>
            <select className="px-2 py-1 rounded border border-slate-300 dark:border-terminal-border bg-white dark:bg-terminal-900 text-slate-800 dark:text-slate-100 font-semibold">
              <option>{timeframe}</option>
            </select>
          </div>

          <button
            onClick={handleAnalyseAndExplain}
            disabled={isExplaining}
            className="w-full py-2 px-3 rounded-lg bg-slate-950 hover:bg-slate-900 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-md active:scale-98"
          >
            <Play className={`w-3.5 h-3.5 fill-current ${isExplaining ? 'animate-spin' : ''}`} />
            <span>{isExplaining ? 'ANALYSING & VOICING...' : 'ANALYSE & EXPLAIN'}</span>
          </button>

          {/* Voice Narration & Speed Controls */}
          <div className="flex items-center justify-between gap-1 pt-1 text-[11px]">
            <button
              onClick={() => setIsVoiceOn(!isVoiceOn)}
              className={`px-2 py-1 rounded border text-[10px] font-bold flex items-center gap-1 ${
                isVoiceOn 
                  ? 'bg-slate-900 text-white dark:bg-cyan-600' 
                  : 'border-slate-300 dark:border-terminal-border text-slate-400'
              }`}
            >
              {isVoiceOn ? <Volume2 className="w-3 h-3" /> : <VolumeX className="w-3 h-3" />}
              <span>{isVoiceOn ? 'Voice On' : 'Voice Off'}</span>
            </button>

            <span className="text-slate-400 text-[10px]">Speed:</span>
            {(['SLOW', 'NORMAL', 'FAST'] as const).map(s => (
              <button
                key={s}
                onClick={() => setVoiceSpeed(s)}
                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                  voiceSpeed === s
                    ? 'bg-slate-200 dark:bg-terminal-800 text-slate-900 dark:text-white'
                    : 'text-slate-400 hover:text-slate-600'
                }`}
              >
                {s}
              </button>
            ))}
          </div>

          {/* Explanation Output Box */}
          {explanationText && (
            <div className="p-2.5 rounded bg-slate-50 dark:bg-terminal-900/60 border border-slate-200 dark:border-terminal-border text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
              {explanationText}
            </div>
          )}
        </div>

        {/* Live Scenario Simulator & Structural Mechanics Engine */}
        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-terminal-border space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-[11px] text-slate-900 dark:text-white">
              Live scenario simulator - {cleanPair} {timeframe}
            </span>
            <button
              type="button"
              onClick={() => {
                if (isSimulatorPlotted) {
                  setShowSimulatorPlot(false);
                  onSelectScenarioCondition?.(null);
                } else {
                  setShowSimulatorPlot(true);
                  onSelectScenarioCondition?.(activeCondition);
                }
              }}
              className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors ${
                isSimulatorPlotted
                  ? 'bg-cyan-600 text-white border-cyan-500'
                  : 'border-slate-300 dark:border-terminal-border text-slate-500 hover:text-cyan-400'
              }`}
            >
              {isSimulatorPlotted ? 'CHART ON' : 'PLOT OFF'}
            </button>
          </div>

          {/* Condition Trigger Buttons */}
          <div className="grid grid-cols-2 gap-1.5">
            {SCENARIO_SIMULATOR_CONDITIONS.map((cond) => {
              const isActive = activeCondition === cond.id && isSimulatorPlotted;
              return (
                <button
                  key={cond.id}
                  type="button"
                  onClick={() => handleSelectScenario(cond.id)}
                  className={`px-2 py-1.5 rounded-md border text-[10px] font-bold text-left transition-all ${
                    isActive
                      ? 'bg-cyan-600 text-white border-cyan-500 shadow-sm'
                      : isLight
                        ? 'bg-white border-slate-200 text-slate-700 hover:border-cyan-400'
                        : 'bg-terminal-900 border-terminal-border text-slate-300 hover:border-cyan-500/60'
                  }`}
                >
                  {cond.shortLabel}
                </button>
              );
            })}
          </div>

          {/* Structural Swing High / Low Dynamic SL & TP Anchors */}
          <div className="p-2 rounded bg-slate-50 dark:bg-terminal-900/70 border border-slate-200 dark:border-terminal-border space-y-1.5 text-[10px] font-mono">
            <div className="flex items-center justify-between">
              <span className="font-bold text-cyan-600 dark:text-cyan-400">
                {liveScenarioProjection.conditionLabel} ({liveScenarioProjection.direction})
              </span>
              <span className="font-bold text-emerald-500">
                1:{liveScenarioProjection.riskReward} R:R
              </span>
            </div>
            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
              <div>
                <span className="text-slate-400">Entry (Exact): </span>
                <strong>{liveScenarioProjection.entryPrice.toFixed(decimals)}</strong>
              </div>
              <div>
                <span className="text-slate-400">Struct SL: </span>
                <strong className="text-rose-500">{liveScenarioProjection.structuralStopLoss.toFixed(decimals)}</strong>
              </div>
              <div className="col-span-2">
                <span className="text-slate-400">Single Target (TP): </span>
                <strong className="text-emerald-500">{liveScenarioProjection.structuralTakeProfit1.toFixed(decimals)}</strong>
              </div>
            </div>

            {/* Active HTF & LTF Execution Zones */}
            <div className="pt-1.5 border-t border-slate-200/70 dark:border-terminal-border/70 space-y-1 text-[9.5px] font-mono">
              <div className="flex justify-between text-cyan-600 dark:text-cyan-400 font-bold">
                <span>HTF: {vaSnapshot.visionAtlasZones.htfBias}</span>
                <span>LTF: {vaSnapshot.visionAtlasZones.ltfBias}</span>
              </div>
              {vaSnapshot.visionAtlasZones.htfZones.slice(0, 2).map((hz, i) => (
                <div key={`htf-${i}`} className="flex justify-between text-slate-500 dark:text-slate-400">
                  <span className="truncate">{hz.label}</span>
                  <strong>{hz.low.toFixed(decimals)} - {hz.high.toFixed(decimals)}</strong>
                </div>
              ))}
              {vaSnapshot.visionAtlasZones.ltfZones.slice(0, 2).map((lz, i) => (
                <div key={`ltf-${i}`} className="flex justify-between text-slate-500 dark:text-slate-400">
                  <span className="truncate">{lz.label}</span>
                  <strong>{lz.low === lz.high ? lz.low.toFixed(decimals) : `${lz.low.toFixed(decimals)} - ${lz.high.toFixed(decimals)}`}</strong>
                </div>
              ))}
            </div>
            <p className="text-[10px] font-sans leading-snug text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-200/70 dark:border-terminal-border/70">
              {selectedLanguage === 'ta'
                ? liveScenarioProjection.mechanicsExplanationTa
                : liveScenarioProjection.mechanicsExplanationEn}
            </p>
          </div>

          <button
            onClick={() => {
              handleSelectScenario(activeCondition);
              onSimulate?.();
            }}
            className="w-full py-1.5 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white dark:bg-terminal-800 dark:hover:bg-terminal-700 font-bold text-xs transition-colors"
          >
            SIMULATE
          </button>
        </div>

        {/* Signal Engine Status */}
        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-terminal-border space-y-1">
          <span className="font-bold text-[11px] text-slate-900 dark:text-white block">
            Signal engine - {cleanPair} {timeframe}
          </span>
          <p className="text-[10px] font-bold text-cyan-600 dark:text-cyan-400 font-mono">
            {vaSnapshot.signalEngineHeadline}
          </p>
          <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
            {vaSnapshot.signalEngineDetail}
          </p>
        </div>

        {/* Modular Strategy Adapter & Immutable Report Sync */}
        {report?.strategyExecution && (
          <div className="p-2.5 rounded-lg border border-cyan-500/30 bg-cyan-500/5 space-y-1.5 font-mono text-[10px]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-cyan-600 dark:text-cyan-400 uppercase">
                SSOT Strategy Adapter
              </span>
              <span
                className={`px-1.5 py-0.5 rounded font-bold ${
                  report.strategyExecution.gateStatus === 'ACCEPTED'
                    ? 'bg-emerald-500/20 text-emerald-500'
                    : 'bg-rose-500/20 text-rose-500'
                }`}
              >
                {report.strategyExecution.gateStatus}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <span className="text-slate-400 block">Adapter</span>
                <strong className="truncate block">{report.strategyExecution.adapterKey}</strong>
              </div>
              <div>
                <span className="text-slate-400 block">Rule Tree</span>
                <strong>
                  {report.strategyExecution.ruleTreePassedNodes}/{report.strategyExecution.ruleTreeTotalNodes} nodes
                </strong>
              </div>
              <div>
                <span className="text-slate-400 block">Stop-Lots</span>
                <strong className="text-cyan-500">{report.strategyExecution.structuralStopLots} lots</strong>
              </div>
              <div>
                <span className="text-slate-400 block">P/DD Ratio</span>
                <strong className="text-emerald-500">{report.strategyExecution.profitToDrawdownRatio}x</strong>
              </div>
            </div>
            <div className="text-[9px] text-slate-400 truncate">
              SHA256: {report.strategyExecution.immutableReportHash.slice(0, 16)}... • Ext Metrics:{' '}
              {report.strategyExecution.externalMetricsCount}
            </div>
            {report.concurrentDebate && (
              <div className="pt-1 border-t border-cyan-500/20 space-y-1 text-[9px]">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">
                    8-Method A+: <strong className="text-cyan-400">{report.concurrentDebate.multiStrategyAlignedCount}/8</strong>
                  </span>
                  <span className="text-slate-400">
                    MTF: <strong className="text-emerald-400">{report.mtfAlignment?.alignedCount ?? 0}/{report.mtfAlignment?.totalTimeframes ?? 6}</strong>
                  </span>
                  <strong className={report.concurrentDebate.deterministicGateStatus === 'ACCEPTED' ? 'text-emerald-400' : 'text-rose-400'}>
                    {report.concurrentDebate.deterministicGateStatus}
                  </strong>
                </div>
                {report.concurrentDebate.calibrationAudit && (
                  <div className="flex items-center justify-between text-[8px] text-slate-400">
                    <span>
                      Calibrated: <strong className="text-emerald-400">{report.concurrentDebate.calibrationAudit.avgVerifiedWinRatePct}% WR (+{report.concurrentDebate.calibrationAudit.avgVerifiedExpectancyR}R)</strong>
                    </span>
                    <span className="text-rose-400">
                      {report.concurrentDebate.calibrationAudit.purgedHeuristicsCount} Heuristics Purged
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
