'use client';

import React, { useState, useEffect } from 'react';
import { MonteCarloProjection } from '@/lib/types';
import { LineChart, X, RefreshCw, Sparkles, ShieldCheck, ArrowLeft } from 'lucide-react';

interface MonteCarloModalProps {
  isOpen?: boolean;
  onClose: () => void;
  monteCarlo?: MonteCarloProjection;
  pair: string;
  isFullPage?: boolean;
}

export const MonteCarloModal: React.FC<MonteCarloModalProps> = ({
  isOpen = true,
  onClose,
  monteCarlo: initialMonteCarlo,
  pair,
  isFullPage = false,
}) => {
  const [data, setData] = useState<MonteCarloProjection | undefined>(initialMonteCarlo);
  const [accountBalance, setAccountBalance] = useState<number>(25000);
  const [percentiles, setPercentiles] = useState<{ p1: number; p5: number; p25: number; p50: number; p75: number; p95: number } | null>(null);
  const [fanCurve, setFanCurve] = useState<Array<{ step: number; p1: number; p5: number; p25: number; p50: number; p75: number; p95: number }>>([]);
  const [simRunId, setSimRunId] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  const fetchSimulation = async () => {
    setIsLoading(true);
    try {
      let liveBal = accountBalance;
      try {
        const ledgerRes = await fetch('/api/ledger', { cache: 'no-store' });
        const ledgerJson = await ledgerRes.json();
        if (ledgerJson?.success && ledgerJson?.ledger?.accountBalance) {
          liveBal = Number(ledgerJson.ledger.accountBalance);
          setAccountBalance(liveBal);
        }
      } catch {
        // Fallback to current balance state
      }
      const res = await fetch(
        `/api/var?pair=${encodeURIComponent(pair)}&balance=${encodeURIComponent(String(liveBal))}&risk=1.5&run=${simRunId + 1}`,
        { cache: 'no-store' }
      );
      const json = await res.json();
      if (json.success && json.data) {
        setData(json.data.monteCarlo);
        setPercentiles(json.data.percentiles);
        setFanCurve(Array.isArray(json.data.fanCurve) ? json.data.fanCurve : []);
        setSimRunId((c) => c + 1);
      }
    } catch (e) {
      console.error('Failed to fetch from /api/var:', e);
      if (initialMonteCarlo) setData(initialMonteCarlo);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchSimulation();
    }
  }, [isOpen, pair]);

  if (!isOpen && !isFullPage) return null;

  const var95Loss = percentiles ? -Math.abs(percentiles.p5) : -(Math.abs(data?.var95Usd ?? 0));
  const var99Loss = percentiles ? -Math.abs(percentiles.p1) : -(Math.abs(data?.var99Usd ?? (Math.abs(data?.var95Usd ?? 0) * 1.25)));
  const fmtSignedUsd = (v: number) => `${v < 0 ? '-' : '+'}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  // Dynamically map simulated fanCurve onto SVG viewport (500x120) so Re-Simulate visibly redraws paths
  const svgPaths = (() => {
    const pts = fanCurve.length >= 2
      ? fanCurve
      : [
          { step: 0, p1: 0, p5: 0, p25: 0, p50: 0, p75: 0, p95: 0 },
          { step: 20, p1: var99Loss, p5: var95Loss, p25: var95Loss * 0.4, p50: percentiles?.p50 ?? 120, p75: (percentiles?.p95 ?? 380) * 0.6, p95: percentiles?.p95 ?? 380 },
        ];
    const allVals = pts.flatMap((p) => [p.p1, p.p5, p50OrZero(p.p50), p.p95]);
    const minVal = Math.min(-50, ...allVals);
    const maxVal = Math.max(50, ...allVals);
    const span = Math.max(100, maxVal - minVal);
    const toY = (val: number) => Number((110 - ((val - minVal) / span) * 100).toFixed(1));
    const maxStep = Math.max(1, pts[pts.length - 1].step || 20);
    const toX = (step: number) => Number(((step / maxStep) * 500).toFixed(1));
    const buildPath = (sel: (p: typeof pts[number]) => number) =>
      pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${toX(p.step)} ${toY(sel(p))}`).join(' ');
    return {
      zeroY: toY(0),
      dP95: buildPath((p) => p.p95),
      dP50: buildPath((p) => p.p50),
      dP5: buildPath((p) => p.p5),
      dP1: buildPath((p) => p.p1),
    };
  })();

  function p50OrZero(v: number | undefined) {
    return Number.isFinite(v) ? Number(v) : 0;
  }

  const content = (
    <div className={`bg-terminal-900 border border-terminal-border rounded-xl w-full ${isFullPage ? 'shadow-xl' : 'max-w-3xl max-h-[90vh] shadow-2xl'} flex flex-col overflow-hidden`}>
      {/* Header */}
      <div className="p-3 sm:p-4 bg-terminal-950 border-b border-terminal-border flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-emerald-950 border border-emerald-800 flex items-center justify-center text-emerald-400 shrink-0">
            <LineChart className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-white text-sm sm:text-base truncate">
                13 // MONTE CARLO VALUE-AT-RISK (VaR) &amp; DOWNSIDE SIMULATION
              </h3>
              <span className="hidden sm:inline px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 flex items-center gap-1">
                <Sparkles className="w-2.5 h-2.5" />
                LEDGER ${accountBalance.toLocaleString('en-US')}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 font-mono truncate">
              1,000 simulated paths for {pair} • Run #{simRunId} • 95% (P5) &amp; 99% (P1) tail risk
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={fetchSimulation}
            disabled={isLoading}
            className="p-1.5 sm:px-2.5 sm:py-1 rounded bg-terminal-800 hover:bg-terminal-700 text-slate-300 font-mono text-xs flex items-center gap-1 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Re-Simulate</span>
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
              className="p-1.5 sm:px-3 sm:py-1.5 rounded bg-terminal-800 hover:bg-terminal-700 text-slate-300 font-mono text-xs transition-colors shrink-0"
              aria-label="Close modal"
            >
              <span className="hidden sm:inline">Close</span>
              <X className="w-4 h-4 sm:hidden" />
            </button>
          )}
        </div>
      </div>

        {/* Body */}
        {data && (
          <div className="p-3 sm:p-4 overflow-y-auto space-y-4 font-mono text-xs scrollbar-thin">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 sm:gap-3">
              <div className="p-2.5 sm:p-3 bg-terminal-950 rounded-lg border border-terminal-border">
                <span className="text-slate-400 block text-[10px] uppercase">Simulations</span>
                <span className="text-white font-bold text-sm sm:text-base">{data.simulationsCount}</span>
                <span className="text-[9px] sm:text-[10px] text-slate-400 block">Run #{simRunId}</span>
              </div>

              <div className="p-2.5 sm:p-3 bg-terminal-950 rounded-lg border border-terminal-border">
                <span className="text-slate-400 block text-[10px] uppercase">Win Probability</span>
                <span className="text-emerald-400 font-bold text-sm sm:text-base">{data.projectedProfitProbability}%</span>
                <span className="text-[9px] sm:text-[10px] text-slate-400 block">Positive Expectancy</span>
              </div>

              <div className="p-2.5 sm:p-3 bg-terminal-950 rounded-lg border border-terminal-border">
                <span className="text-slate-400 block text-[10px] uppercase">95% VaR (P5)</span>
                <span className="text-rose-400 font-bold text-sm sm:text-base">{fmtSignedUsd(var95Loss)}</span>
                <span className="text-[9px] sm:text-[10px] text-slate-400 block">5th Percentile Tail</span>
              </div>

              <div className="p-2.5 sm:p-3 bg-terminal-950 rounded-lg border border-terminal-border">
                <span className="text-slate-400 block text-[10px] uppercase">99% VaR (P1)</span>
                <span className="text-rose-500 font-bold text-sm sm:text-base">{fmtSignedUsd(var99Loss)}</span>
                <span className="text-[9px] sm:text-[10px] text-slate-400 block">1st Percentile Extreme</span>
              </div>

              <div className="p-2.5 sm:p-3 bg-terminal-950 rounded-lg border border-terminal-border">
                <span className="text-slate-400 block text-[10px] uppercase">Sharpe Ratio</span>
                <span className="text-cyan-400 font-bold text-sm sm:text-base">{data.sharpeRatio}</span>
                <span className="text-[9px] sm:text-[10px] text-slate-400 block">Risk-Adjusted Return</span>
              </div>
            </div>

            {/* Visual simulation fan diagram dynamically computed from percentiles */}
            <div className="p-3 sm:p-4 bg-terminal-950 rounded-lg border border-terminal-border space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-slate-400 text-[10px] uppercase block">
                  Monte Carlo 1,000-Path Equity Envelope (Run #{simRunId})
                </span>
                {percentiles && (
                  <span className="text-slate-400 text-[10px]">
                    Median Outcome: <strong className="text-cyan-400">{fmtSignedUsd(percentiles.p50)}</strong>
                  </span>
                )}
              </div>
              <svg key={simRunId} viewBox="0 0 500 120" className="w-full h-24 sm:h-28" preserveAspectRatio="none">
                <line x1="0" y1={svgPaths.zeroY} x2="500" y2={svgPaths.zeroY} stroke="#475569" strokeDasharray="3 3" />
                <path d={svgPaths.dP95} fill="none" stroke="#10b981" strokeWidth="2" opacity="0.85" />
                <path d={svgPaths.dP50} fill="none" stroke="#06b6d4" strokeWidth="2" />
                <path d={svgPaths.dP5} fill="none" stroke="#f43f5e" strokeWidth="2" opacity="0.85" />
                <path d={svgPaths.dP1} fill="none" stroke="#be123c" strokeWidth="1.5" strokeDasharray="4 2" opacity="0.85" />
              </svg>
              <div className="flex flex-wrap items-center justify-between text-[10px] text-slate-400 gap-2">
                <span className="text-emerald-400">● 95th Percentile ({fmtSignedUsd(percentiles ? percentiles.p95 : 380)})</span>
                <span className="text-cyan-400">● Median P50 ({fmtSignedUsd(percentiles ? percentiles.p50 : 120)})</span>
                <span className="text-rose-400">● 5th Percentile / 95% VaR ({fmtSignedUsd(var95Loss)})</span>
                <span className="text-rose-500">● 1st Percentile / 99% VaR ({fmtSignedUsd(var99Loss)})</span>
              </div>
            </div>
          </div>
        )}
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
