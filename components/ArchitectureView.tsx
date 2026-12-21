'use client';

import React from 'react';
import { 
  ShieldCheck, 
  BarChart3, 
  Globe2, 
  Scale, 
  Cpu, 
  Cloud, 
  Newspaper, 
  Radio, 
  Database, 
  HardDrive,
  ArrowLeft 
} from 'lucide-react';
import { getRedactedFirebaseMetadata } from '@/lib/firebase';

export interface ArchitectureViewProps {
  onBackToTerminal?: () => void;
}

export const ArchitectureView: React.FC<ArchitectureViewProps> = ({ onBackToTerminal }) => {
  return (
    <div className="bg-terminal-900 border border-terminal-border rounded-xl p-4 sm:p-6 shadow-lg space-y-6">
      {/* Title */}
      <div className="border-b border-terminal-border pb-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
            <Cpu className="w-5 h-5 text-cyan-400" />
            <span>06 // ROLE ARCHITECTURE &amp; 5-LAYER AUTONOMOUS AI ECOSYSTEM</span>
          </h2>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded text-[11px] font-mono bg-cyan-500/20 text-cyan-400 border border-cyan-500/40">
              5 INTEGRATED LAYERS • 8 FT AGENTS
            </span>
            {onBackToTerminal && (
              <button
                onClick={onBackToTerminal}
                className="px-3 py-1 rounded-lg bg-terminal-800 hover:bg-terminal-700 text-slate-300 hover:text-white border border-terminal-border font-mono text-xs transition-colors flex items-center gap-1.5 font-semibold"
                title="Return to Terminal"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-cyan-400" />
                <span>RETURN TO TERMINAL</span>
              </button>
            )}
          </div>
        </div>
        <p className="text-xs text-slate-400 font-mono mt-1">
          Complete structural specifications of the 5 integrated architectural layers: Dynamic Perception RAG, Fine-Tuned 8-Agent Swarm, FIX Protocol Execution, Episodic Memory Reflection, and Immutable Deterministic Firewall.
        </p>
      </div>

      {/* 5 Integrated Re-Engineered Layers Banner */}
      <div className="p-4 rounded-xl bg-gradient-to-r from-cyan-950/60 via-indigo-950/40 to-terminal-950 border border-cyan-500/40 space-y-3 font-mono text-xs">
        <div className="flex items-center justify-between text-cyan-300 font-bold">
          <span>THE 5 RE-ENGINEERED CORE ARCHITECTURAL LAYERS</span>
          <span className="text-[10px] bg-cyan-500/20 px-2 py-0.5 rounded text-cyan-300 border border-cyan-500/40">AUTONOMOUS & SELF-EVOLVING</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 text-[11px]">
          <div className="p-2.5 rounded bg-terminal-900/90 border border-cyan-800/40">
            <div className="text-cyan-400 font-bold mb-1">01. Dynamic Perception</div>
            <p className="text-slate-400 text-[10px] font-sans">Hybrid Vector & Graph RAG indexing tick order flow, CVD, L2 DOM walls & macro wires.</p>
          </div>
          <div className="p-2.5 rounded bg-terminal-900/90 border border-indigo-800/40">
            <div className="text-indigo-400 font-bold mb-1">02. Fine-Tuned Swarm</div>
            <p className="text-slate-400 text-[10px] font-sans">8-agent directed state-graph debate chamber with runtime credibility meta-controller.</p>
          </div>
          <div className="p-2.5 rounded bg-terminal-900/90 border border-teal-800/40">
            <div className="text-teal-400 font-bold mb-1">03. Autonomous Execution</div>
            <p className="text-slate-400 text-[10px] font-sans">Institutional MT5 EA / WebSocket bridge, Kelly/Parity sizing & active structural lifecycle management.</p>
          </div>
          <div className="p-2.5 rounded bg-terminal-900/90 border border-purple-800/40">
            <div className="text-purple-400 font-bold mb-1">04. Episodic Reflection</div>
            <p className="text-slate-400 text-[10px] font-sans">Snapshot memory, background root-cause attribution & continuous SFT/DPO pipeline.</p>
          </div>
          <div className="p-2.5 rounded bg-terminal-900/90 border border-rose-800/40">
            <div className="text-rose-400 font-bold mb-1">05. Deterministic Firewall</div>
            <p className="text-slate-400 text-[10px] font-sans">Immutable code circuit breakers, 3% daily / 6% weekly drawdown caps & hardware kill switch.</p>
          </div>
        </div>
      </div>

      {/* The 8 Institutional FT Agent Roles Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* Role 1: Technical Analyst */}
        <div className="bg-terminal-950 p-4 rounded-xl border border-cyan-800/50 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-cyan-950 border border-cyan-600 text-cyan-400">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-white text-sm">Role 1: Technical Analyst</h3>
              <span className="text-[11px] font-mono text-cyan-400">Algorithmic Price Action & SMC</span>
            </div>
          </div>
          <ul className="text-xs text-slate-300 font-sans space-y-1.5 list-disc pl-4">
            <li><strong>Smart Money Concepts:</strong> Identifies Order Blocks, 3-bar Fair Value Gaps (FVG), Liquidity Sweeps, and CHOCH structural shifts.</li>
            <li><strong>Moving Average Ribbons:</strong> Computes EMA 20, 50, and 200 to establish micro and macro trend regimes across multi-timeframes.</li>
            <li><strong>Momentum Oscillators:</strong> Evaluates RSI (14) for dynamic divergences, overbought/oversold extremes, and 50-centerline crosses.</li>
            <li><strong>Precious Metals & Forex Pips:</strong> Dynamic volatility scaling tailored for Spot Gold ($/oz), Silver, Crude Oil, and FX Majors.</li>
          </ul>
        </div>

        {/* Role 2: Fundamental Analyst */}
        <div className="bg-terminal-950 p-4 rounded-xl border border-purple-800/50 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-purple-950 border border-purple-600 text-purple-400">
              <Globe2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-white text-sm">Role 2: Fundamental Analyst</h3>
              <span className="text-[11px] font-mono text-purple-400">Macroeconomics & Sovereign Policy</span>
            </div>
          </div>
          <ul className="text-xs text-slate-300 font-sans space-y-1.5 list-disc pl-4">
            <li><strong>Central Bank Policy Stance:</strong> Maps Hawkish, Neutral, and Dovish postures across the Fed, ECB, BOJ, BoE, and RBI.</li>
            <li><strong>Interest Rate Differentials:</strong> Analyzes sovereign rate spreads and 2Y/10Y bond yield curve inversions.</li>
            <li><strong>Real Yield Dynamics:</strong> Tracks TIPS real yields and inflation expectations directly driving Gold and commodities.</li>
            <li><strong>Indian Market Telemetry:</strong> Evaluates FII & DII cash flows, India VIX, NIFTY Put-Call Ratio (PCR), and RBI repo rate.</li>
          </ul>
        </div>

        {/* Role 3: Real-Time News Analyst (NEW 5th ROLE) */}
        <div className="bg-terminal-950 p-4 rounded-xl border border-sky-800/60 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-sky-950 border border-sky-600 text-sky-400">
              <Newspaper className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-white text-sm">Role 3: Real-Time News Analyst</h3>
              <span className="text-[11px] font-mono text-sky-400">38 Premier Financial Websites & Institutional Wire Scraper</span>
            </div>
          </div>
          <ul className="text-xs text-slate-300 font-sans space-y-1.5 list-disc pl-4">
            <li><strong>38 Monitored Outlets:</strong> Continuous scraping of Bloomberg, Reuters, Kitco, Fed, ECB, BoJ, LBMA, CME, WSJ, CNBC, FT, DailyFX, FXStreet, and Forexlive.</li>
            <li><strong>Precious Metals Wire:</strong> Tracks central bank bullion accumulations, Comex vault drawdowns, and LBMA delivery spreads.</li>
            <li><strong>Breaking Wire Alerts:</strong> Instant detection of geopolitical tensions, OPEC+ emergency quotes, and flash macro prints.</li>
            <li><strong>Sentiment Scoring:</strong> Generates a continuous -1.0 to +1.0 sentiment score and Market Mood gauge (Risk-On / Risk-Off).</li>
          </ul>
        </div>

        {/* Role 4: Forex & Intermarket Dynamics Analyst */}
        <div className="bg-terminal-950 p-4 rounded-xl border border-amber-800/50 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-amber-950 border border-amber-600 text-amber-400">
              <Scale className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-white text-sm">Role 4: Forex & Market Dynamics</h3>
              <span className="text-[11px] font-mono text-amber-400">Currency Mechanics & Commodities</span>
            </div>
          </div>
          <ul className="text-xs text-slate-300 font-sans space-y-1.5 list-disc pl-4">
            <li><strong>Currency Strength Index:</strong> Computes real-time 0-10 relative strength scoring across USD, EUR, GBP, JPY, AUD, CAD, CHF.</li>
            <li><strong>Dollar Index (DXY) Transmission:</strong> Tracks USD index momentum and inverse correlation against Gold and Silver.</li>
            <li><strong>Carry Trade & Cross-Correlations:</strong> Assesses net annual yield differentials and intermarket correlations (Crude Oil, Gold, Equities).</li>
            <li><strong>Session Liquidity Radar:</strong> Evaluates trading windows (London, New York, Tokyo, NSE India) to prevent execution in thin sessions.</li>
          </ul>
        </div>

        {/* Role 5: Risk Manager & Gatekeeper */}
        <div className="bg-terminal-950 p-4 rounded-xl border border-emerald-800/50 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-emerald-950 border border-emerald-600 text-emerald-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-white text-sm">Role 5: Risk Manager (CRO)</h3>
              <span className="text-[11px] font-mono text-emerald-400">Capital Preservation, Sizing &amp; Monte Carlo VaR</span>
            </div>
          </div>
          <ul className="text-xs text-slate-300 font-sans space-y-1.5 list-disc pl-4">
            <li><strong>Absolute Veto Authority:</strong> Automatically rejects setups where technical, fundamental, and news signals contradict or win rate is below 60%.</li>
            <li><strong>Mathematical Expectancy:</strong> Enforces minimum 1:3.0 Risk-to-Reward ratio with hard volatility-insulated stop losses.</li>
            <li><strong>1,000-Path Monte Carlo Engine:</strong> Simulates 1,000 stochastic price paths to calculate 95% Value-at-Risk (VaR) and win probability.</li>
            <li><strong>Circuit Breaker Protection:</strong> Imposes hard daily drawdown ceilings (e.g. 3.0%) to prevent emotional drawdown expansion.</li>
          </ul>
        </div>

        {/* Role 6: Order Flow & Liquidity Desk */}
        <div className="bg-terminal-950 p-4 rounded-xl border border-orange-800/50 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-orange-950 border border-orange-600 text-orange-400">
              <Radio className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-white text-sm">Role 6: Order Flow &amp; Liquidity Desk</h3>
              <span className="text-[11px] font-mono text-orange-400">L2 DOM, Footprint Imbalance &amp; Single-Price Anchors</span>
            </div>
          </div>
          <ul className="text-xs text-slate-300 font-sans space-y-1.5 list-disc pl-4">
            <li><strong>SSOT Exact Single-Price Entry:</strong> Computes exact institutional single-price entry levels (zero range ambiguity) from POC, VAH/VAL, and LVN sweeps.</li>
            <li><strong>Single Target Precision:</strong> Anchors one unified institutional profit target (&ge;1:3.0 R:R) aligned with opposing liquidity walls.</li>
            <li><strong>CVD &amp; Delta Divergence:</strong> Detects passive absorption and iceberg sweeps across live tick streams.</li>
          </ul>
        </div>

        {/* Role 7: Candlestick Pattern Specialist */}
        <div className="bg-terminal-950 p-4 rounded-xl border border-rose-800/50 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-rose-950 border border-rose-600 text-rose-400">
              <Newspaper className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-white text-sm">Role 7: Candlestick Pattern Desk</h3>
              <span className="text-[11px] font-mono text-rose-400">107 Verified Japanese &amp; PA Trigger Formations</span>
            </div>
          </div>
          <ul className="text-xs text-slate-300 font-sans space-y-1.5 list-disc pl-4">
            <li><strong>Pruned 107-Rule Corpus:</strong> Screens strictly &ge;60% historical win-rate engulfing, pinbar, morning/evening star, and sweep triggers.</li>
            <li><strong>Timeframe Confluence:</strong> Validates candle closure confirmation prior to releasing entry credentials.</li>
          </ul>
        </div>

        {/* Role 8: Chief Reviewer & Gatekeeper */}
        <div className="bg-terminal-950 p-4 rounded-xl border border-indigo-800/50 space-y-2.5 md:col-span-2 lg:col-span-3">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-indigo-950 border border-indigo-600 text-indigo-400">
              <Scale className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-white text-sm">Role 8: Chief Reviewer &amp; Final Gatekeeper</h3>
              <span className="text-[11px] font-mono text-indigo-400">8-Agent Consensus Audit &amp; Zero-Slip Dispatch Enforcer</span>
            </div>
          </div>
          <ul className="text-xs text-slate-300 font-sans space-y-1.5 list-disc pl-4">
            <li><strong>Final Consensus Supervision:</strong> Audits all 8 desk votes, blocks sub-60% setups, and enforces opposing directional polarity in cross-examination.</li>
            <li><strong>Deterministic Bridge Authorization:</strong> Releases dispatch clearance only when MTF validation, Order Flow single-price entry, and single-target geometry align.</li>
          </ul>
        </div>
      </div>

      {/* Backend & Firebase Cloud Firestore Persistence Architecture */}
      <div className="bg-terminal-950 p-4 rounded-xl border border-terminal-border space-y-3 font-mono text-xs">
        <h4 className="text-white font-bold text-sm flex items-center gap-2">
          <Database className="w-4 h-4 text-amber-400" />
          <span>Firebase Cloud Firestore Backend Persistence</span>
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="p-3 bg-terminal-900 rounded-lg border border-terminal-border">
            <span className="text-amber-400 font-bold block mb-1">1. Firebase Firestore Backend</span>
            <p className="text-slate-400 text-[11px] font-sans">
              Connected to protected project <code>{getRedactedFirebaseMetadata().maskedProjectId}</code>. Automatically synchronizes portfolio state, trade logs, consensus history, and execution parameters to Cloud Firestore with authenticated security rules.
            </p>
          </div>
          <div className="p-3 bg-terminal-900 rounded-lg border border-terminal-border">
            <span className="text-cyan-400 font-bold block mb-1">2. Cloud State Sync</span>
            <p className="text-slate-400 text-[11px] font-sans">
              All portfolio state, open positions, trade history, risk configurations, journals, and decision logs are synced directly to authenticated Cloud Firestore collections (<code>{getRedactedFirebaseMetadata().maskedProjectId}</code>).
            </p>
          </div>
          <div className="p-3 bg-terminal-900 rounded-lg border border-terminal-border">
            <span className="text-sky-400 font-bold block mb-1">3. 38-Source News Wire Scraper</span>
            <p className="text-slate-400 text-[11px] font-sans">
              Client-side and serverless scraping pipelines continuously ingest real-time headlines across 38 premier sources including Bloomberg, Reuters, Kitco, Fed, ECB, BoJ, LBMA, CME, WSJ, CNBC, and FT with instant sentiment classification.
            </p>
          </div>
          <div className="p-3 bg-terminal-900 rounded-lg border border-terminal-border">
            <span className="text-emerald-400 font-bold block mb-1">4. Unified 8-Agent Decision</span>
            <p className="text-slate-400 text-[11px] font-sans">
              Outputs a single consolidated BUY or SELL direction alongside the 8 institutional desk pillars driving exact Order Flow entry and single-target execution.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
