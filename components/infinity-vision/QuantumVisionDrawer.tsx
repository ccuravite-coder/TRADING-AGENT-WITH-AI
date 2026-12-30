'use client';

import React, { useMemo, useState } from 'react';
import { 
  X, 
  RotateCcw, 
  Play, 
  Download, 
  ChevronDown, 
  ChevronRight, 
  HelpCircle, 
  TrendingUp, 
  TrendingDown, 
  ShieldAlert,
  Info
} from 'lucide-react';
import { Candle, CurrencyPair } from '@/lib/types';
import { ResearchReportSnapshot } from '@/lib/research/types';
import { computeLiveVisionAtlasSnapshot } from '@/lib/research/VisionAtlasLiveAnalytics';

export interface QuantumVisionDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  horizonCandles?: number;
  onChangeHorizon?: (h: number) => void;
  theme?: 'light' | 'dark';
  pair?: CurrencyPair;
  timeframe?: string;
  livePrice?: number;
  candles?: Candle[];
  report?: ResearchReportSnapshot | null;
  maxHeight?: number;
}

export const QuantumVisionDrawer: React.FC<QuantumVisionDrawerProps> = ({
  isOpen,
  onClose,
  horizonCandles = 5,
  onChangeHorizon,
  theme = 'light',
  pair = 'XAU/USD',
  timeframe = '1h',
  livePrice: propLivePrice,
  candles = [],
  report = null,
  maxHeight,
}) => {
  const isLight = theme === 'light';
  const [activeViewMode, setActiveViewMode] = useState<'Candles' | 'Line'>('Candles');
  const [selectedScenario, setSelectedScenario] = useState<'BULLISH' | 'BEARISH' | 'CONSOLIDATION'>('BULLISH');
  const [isHowToUseOpen, setIsHowToUseOpen] = useState<boolean>(false);
  const [openAccordions, setOpenAccordions] = useState<Record<string, boolean>>({
    comparison: false,
    mtf: false,
    sessions: false,
    distribution: false,
  });

  const vaSnapshot = useMemo(
    () =>
      computeLiveVisionAtlasSnapshot({
        pair,
        timeframe,
        livePrice: propLivePrice,
        candles,
        horizonCandles,
        report,
      }),
    [pair, timeframe, propLivePrice, candles, horizonCandles, report]
  );

  const decimals = vaSnapshot.priceDecimals;
  const activePrice = vaSnapshot.livePrice;
  const safeQuantum = vaSnapshot.quantum ?? {
    hardSupport: activePrice,
    hardResistance: activePrice,
    expectedLower: activePrice,
    expectedUpper: activePrice,
  };
  const zoneOne = vaSnapshot.zones?.[1]?.min ?? activePrice;
  const zoneTwo = vaSnapshot.zones?.[2]?.min ?? activePrice;
  const keySupport = safeQuantum.hardSupport.toFixed(decimals);
  const keyResistance = safeQuantum.hardResistance.toFixed(decimals);
  const breakoutThreshold = safeQuantum.expectedUpper.toFixed(decimals);
  const rejectionRange = `${zoneOne.toFixed(decimals)} / ${zoneTwo.toFixed(decimals)}`;
  const rangeMin = safeQuantum.expectedLower.toFixed(decimals);
  const rangeMax = safeQuantum.expectedUpper.toFixed(decimals);

  if (!isOpen) return null;

  const toggleAccordion = (key: string) => {
    setOpenAccordions(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const handleExportCsv = () => {
    const now = Date.now();
    const tfMinutes = timeframe === '1m' ? 1 : timeframe === '5m' ? 5 : timeframe === '15m' ? 15 : timeframe === '4h' ? 240 : timeframe === '1d' ? 1440 : 60;
    const stepAtr = Math.max(vaSnapshot.atr14, activePrice * 0.0005);
    const driftRatio = (vaSnapshot.quantum.bullishProb - 50) / 50;
    let csvContent = 'data:text/csv;charset=utf-8,Step,Timestamp,UpperPath,MedianPath,LowerPath,HurstExponent\n';
    for (let step = 1; step <= horizonCandles; step++) {
      const stepTime = new Date(now + step * tfMinutes * 60 * 1000).toISOString();
      const medianVal = activePrice + driftRatio * stepAtr * 0.45 * step * 0.4;
      const spreadVal = stepAtr * 1.25 * Math.sqrt(step);
      const upper = (medianVal + spreadVal).toFixed(decimals);
      const median = medianVal.toFixed(decimals);
      const lower = Math.max(0.0001, medianVal - spreadVal).toFixed(decimals);
      csvContent += `${step},${stepTime},${upper},${median},${lower},${vaSnapshot.quantDetail.hurstExponent}\n`;
    }
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `${pair.replace('/', '')}_${timeframe}_quantum_vision.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div
      style={maxHeight ? { maxHeight: `${maxHeight}px`, minHeight: 0 } : { maxHeight: 'calc(100dvh - 12rem)', minHeight: 0 }}
      className={`min-h-0 absolute top-2 left-2 z-30 w-[94vw] sm:w-[330px] max-w-[340px] overflow-y-auto rounded-xl border shadow-2xl backdrop-blur-md select-none transition-all ${
        isLight
          ? 'bg-white/95 border-slate-300 text-slate-800'
          : 'bg-terminal-950/95 border-terminal-border text-slate-100'
      }`}
    >
      {/* Header */}
      <div className="p-3 border-b border-slate-200 dark:border-terminal-border flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-black tracking-wider uppercase">QUANTUM VISION</h3>
            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/30">
              SIMULATION · NOT A PREDICTION
            </span>
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-white"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3 space-y-3 text-xs font-sans">
        {/* Top Control Buttons: Run again, Reset, Line/Candles */}
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {}}
              className="px-2.5 py-1 rounded bg-slate-900 text-white dark:bg-cyan-600 font-bold text-[11px] flex items-center gap-1 hover:opacity-90 shadow-sm"
            >
              <span>Run again</span>
            </button>
            <button
              onClick={() => {}}
              className="px-2 py-1 rounded border border-slate-300 dark:border-terminal-border text-slate-600 dark:text-slate-300 font-medium text-[11px] hover:bg-slate-100 dark:hover:bg-terminal-900"
            >
              <span>Reset</span>
            </button>
          </div>

          {/* Line / Candles Toggle */}
          <div className="flex items-center p-0.5 rounded border border-slate-200 dark:border-terminal-border text-[10px] font-bold">
            <button
              onClick={() => setActiveViewMode('Line')}
              className={`px-2 py-0.5 rounded transition-colors ${
                activeViewMode === 'Line'
                  ? 'bg-slate-200 dark:bg-terminal-800 text-slate-900 dark:text-white'
                  : 'text-slate-400 hover:text-slate-700'
              }`}
            >
              Line
            </button>
            <button
              onClick={() => setActiveViewMode('Candles')}
              className={`px-2 py-0.5 rounded transition-colors ${
                activeViewMode === 'Candles'
                  ? 'bg-slate-200 dark:bg-terminal-800 text-slate-900 dark:text-white'
                  : 'text-slate-400 hover:text-slate-700'
              }`}
            >
              Candles
            </button>
          </div>
        </div>

        {/* Horizon Selector & Export CSV */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-1.5 text-[11px]">
            <span className="text-slate-500">Horizon:</span>
            <select
              value={horizonCandles}
              onChange={(e) => onChangeHorizon && onChangeHorizon(Number(e.target.value))}
              className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-terminal-border font-bold bg-transparent focus:outline-none"
            >
              <option value={3} className="dark:bg-terminal-900">3 candles</option>
              <option value={5} className="dark:bg-terminal-900">5 candles</option>
              <option value={10} className="dark:bg-terminal-900">10 candles</option>
              <option value={20} className="dark:bg-terminal-900">20 candles</option>
            </select>
          </div>

          <button
            onClick={handleExportCsv}
            className="flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-cyan-400 hover:underline"
          >
            <Download className="w-3 h-3" />
            <span>Export CSV</span>
          </button>
        </div>

        {/* How to use Accordion */}
        <div className="border border-slate-200 dark:border-terminal-border rounded-lg overflow-hidden">
          <button
            onClick={() => setIsHowToUseOpen(!isHowToUseOpen)}
            className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-terminal-900/50 flex items-center justify-between text-[11px] font-bold text-slate-700 dark:text-slate-300"
          >
            <span className="flex items-center gap-1">
              <HelpCircle className="w-3 h-3 text-slate-400" />
              How to use
            </span>
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isHowToUseOpen ? 'rotate-180' : ''}`} />
          </button>
          {isHowToUseOpen && (
            <div className="p-2.5 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed border-t border-slate-200 dark:border-terminal-border">
              Quantum Vision applies non-parametric Monte Carlo path simulations and order flow probability cones to model price progression without directional bias assumptions.
            </div>
          )}
        </div>

        {/* Core Metrics Table */}
        <div className="space-y-1.5 pt-1 text-[11px] font-mono border-t border-slate-200 dark:border-terminal-border">
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Market Bias:</span>
            <span className="font-bold text-slate-700 dark:text-slate-300">{vaSnapshot.quantum.biasLabel}</span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-slate-500">Bullish Probability:</span>
            <span className="font-bold text-emerald-600 dark:text-emerald-400">{vaSnapshot.quantum.bullishProb}%</span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-slate-500">Bearish Probability:</span>
            <span className="font-bold text-rose-600 dark:text-rose-400">{vaSnapshot.quantum.bearishProb}%</span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-slate-500">Key Support:</span>
            <span className="font-bold text-slate-900 dark:text-white">{keySupport}</span>
          </div>
          <p className="text-[10px] text-slate-400 -mt-1 text-right font-sans">Swing low / S1 confluence ({vaSnapshot.quantum.hardSupportTouchOdds}% touch odds)</p>

          <div className="flex items-center justify-between">
            <span className="text-slate-500">Key Resistance:</span>
            <span className="font-bold text-slate-900 dark:text-white">{keyResistance}</span>
          </div>
          <p className="text-[10px] text-slate-400 -mt-1 text-right font-sans">Swing high / R1 ceiling ({vaSnapshot.quantum.hardResistanceTouchOdds}% touch odds)</p>

          <div className="flex items-center justify-between">
            <span className="text-slate-500">Potential Breakout:</span>
            <span className="font-bold text-slate-900 dark:text-white">above {breakoutThreshold}</span>
          </div>
          <p className="text-[10px] text-slate-400 -mt-1 text-right font-sans">Upper 1σ Monte Carlo cone ({timeframe})</p>

          <div className="flex items-center justify-between">
            <span className="text-slate-500">Potential Rejection:</span>
            <span className="font-bold text-slate-900 dark:text-white">{rejectionRange}</span>
          </div>
          <p className="text-[10px] text-slate-400 -mt-1 text-right font-sans">Expected Cone Range {rangeMin} - {rangeMax}</p>

          <div className="flex items-center justify-between pt-1">
            <span className="text-slate-500">Prediction Timeframe:</span>
            <span className="font-bold text-slate-800 dark:text-slate-200">{vaSnapshot.quantum.horizonCandles} × {timeframe} = {vaSnapshot.quantum.horizonLabel}</span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-slate-500">Scenario Confidence:</span>
            <span className="font-bold text-cyan-600 dark:text-cyan-400">{vaSnapshot.confidenceLabel}</span>
          </div>
        </div>

        {/* Live Telemetry Validation Notice Box */}
        <div className="p-2.5 rounded-lg bg-slate-100 dark:bg-terminal-900/60 border border-slate-200 dark:border-terminal-border text-[10px] text-slate-600 dark:text-slate-400 leading-normal">
          Monte Carlo projection anchored strictly to {pair} spot ({activePrice.toFixed(decimals)}), ATR ({vaSnapshot.atr14.toFixed(decimals)}), and RSI ({vaSnapshot.rsi14}). Median path target: {vaSnapshot.quantum.expectedMedian.toFixed(decimals)}.
        </div>

        {/* Live Statistical & Volatility Regime Telemetry */}
        <div className="p-2.5 rounded-lg border border-cyan-500/30 bg-cyan-500/5 space-y-1.5 font-mono text-[10px]">
          <div className="flex items-center justify-between">
            <span className="font-bold text-cyan-600 dark:text-cyan-400 uppercase">Statistical &amp; Volatility Regime</span>
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500 font-bold text-[9px]">
              {vaSnapshot.quantDetail.volatilityRegime.replace(/_/g, ' ')}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <div>Realized Vol: <strong>{vaSnapshot.quantDetail.realizedVolPct}%</strong></div>
            <div>Hurst (R/S): <strong>{vaSnapshot.quantDetail.hurstExponent}</strong></div>
            <div>Z-Score(20): <strong>{vaSnapshot.quantDetail.zScore20}σ</strong></div>
            <div>ATR Pctile: <strong>{vaSnapshot.quantDetail.atrPercentile}th</strong></div>
            <div>BB/KC Squeeze: <strong className={vaSnapshot.quantDetail.bbKcSqueeze ? 'text-amber-500' : 'text-emerald-500'}>{vaSnapshot.quantDetail.bbKcSqueeze ? 'COMPRESSED' : 'EXPANDING'}</strong></div>
            <div>RSI(14): <strong>{vaSnapshot.rsi14}</strong></div>
          </div>
        </div>

        {/* Scenario Selection Dropdown */}
        <div className="pt-1">
          <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Scenario Selection</label>
          <select
            value={selectedScenario}
            onChange={(e) => setSelectedScenario(e.target.value as 'BULLISH' | 'BEARISH' | 'CONSOLIDATION')}
            className="w-full px-2 py-1 rounded border border-slate-300 dark:border-terminal-border text-xs font-bold bg-white dark:bg-terminal-900 text-slate-800 dark:text-slate-100 focus:outline-none"
          >
            <option value="BULLISH">Bullish expansion toward {keyResistance} ({vaSnapshot.quantum.bullishProb}% weight)</option>
            <option value="BEARISH">Support retest toward {keySupport} ({vaSnapshot.quantum.bearishProb}% weight)</option>
            <option value="CONSOLIDATION">Consolidation around {vaSnapshot.quantum.expectedMedian.toFixed(decimals)}</option>
          </select>
        </div>

        {/* Additional Collapsible Accordions */}
        <div className="space-y-1 pt-1 border-t border-slate-200 dark:border-terminal-border">
          {[
            { key: 'comparison', label: 'Scenario comparison' },
            { key: 'mtf', label: 'Multi-timeframe view' },
            { key: 'sessions', label: 'Sessions in this horizon' },
            { key: 'distribution', label: 'Simulated distribution & touch odds' },
          ].map(acc => (
            <div key={acc.key} className="border border-slate-200 dark:border-terminal-border rounded">
              <button
                onClick={() => toggleAccordion(acc.key)}
                className="w-full px-2.5 py-1.5 flex items-center justify-between text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-terminal-900"
              >
                <span>▶ {acc.label}</span>
                <ChevronDown className={`w-3 h-3 transition-transform ${openAccordions[acc.key] ? 'rotate-180' : ''}`} />
              </button>
              {openAccordions[acc.key] && (
                <div className="p-2 text-[10px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-terminal-900/40 border-t border-slate-200 dark:border-terminal-border">
                  Telemetry calculated across 1,000 live ATR-scaled Monte Carlo permutations. Hard S1 ({keySupport}) touch probability: {vaSnapshot.quantum.hardSupportTouchOdds}% | Hard R1 ({keyResistance}): {vaSnapshot.quantum.hardResistanceTouchOdds}%.
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
