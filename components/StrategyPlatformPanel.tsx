'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Globe,
  Lock,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { unifiedEventBus } from '@/lib/unifiedEventBus';
import type {
  CalibrationAuditSummary,
  ExternalConnectorConfig,
  ImmutableExecutionReport,
  NormalizedExternalMetric,
  StrategyAuditRecord,
  StrategyFrameworkFamily,
  StrategyMethodologyDocument,
  SubConceptCalibrationRecord,
} from '@/lib/strategy-platform/types';

interface StrategyPlatformPanelProps {
  symbol: string;
  timeframe?: string;
  theme?: 'dark' | 'light';
}

interface DiagnosticsInfo {
  storageBackend: 'POSTGRES_JSONB' | 'HYBRID_JSONB_FALLBACK';
  postgresConnected: boolean;
  schemaMigrated: boolean;
  totalMethodologies: number;
  activeMethodologies: number;
  prunedOrReplacedMethodologies: number;
  immutableReportsCount: number;
  auditLedgerCount: number;
  connectorsCount: number;
  externalMetricsCount: number;
  lastError?: string;
}

const ADAPTER_OPTIONS: Array<{ key: string; family: StrategyFrameworkFamily; label: string }> = [
  { key: 'ict-adapter', family: 'ICT', label: 'ICT IPDA Adapter' },
  { key: 'smc-adapter', family: 'SMC', label: 'SMC Concept Adapter' },
  { key: 'price-action-adapter', family: 'PRICE_ACTION', label: 'Price Action Adapter' },
  { key: 'elliott-wave-adapter', family: 'ELLIOTT_WAVE', label: 'Elliott Wave Adapter' },
  { key: 'vwap-cvd-adapter', family: 'ORDER_FLOW_AMT', label: 'VWAP / CVD Order Flow Adapter' },
  { key: 'wyckoff-liquidity-adapter', family: 'SMC', label: 'Wyckoff Liquidity Adapter' },
  { key: 'volatility-squeeze-adapter', family: 'VOLATILITY_REGIME', label: 'Volatility Squeeze Adapter' },
  { key: 'harmonic-fib-adapter', family: 'HARMONIC_FIB', label: 'Harmonic & Fib Adapter' },
  { key: 'macro-carry-adapter', family: 'MACRO_CARRY', label: 'Macro Yield & Carry Adapter' },
];

export const StrategyPlatformPanel: React.FC<StrategyPlatformPanelProps> = ({
  symbol,
  timeframe = '1h',
  theme = 'dark',
}) => {
  const isLight = theme === 'light';
  const [subView, setSubView] = useState<'EXECUTION' | 'CALIBRATION' | 'STRATEGIES' | 'CONNECTORS' | 'AUDIT'>('EXECUTION');
  const [calibratedSubConcepts, setCalibratedSubConcepts] = useState<SubConceptCalibrationRecord[]>([]);
  const [calibrationSummary, setCalibrationSummary] = useState<CalibrationAuditSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<DiagnosticsInfo | null>(null);
  const [strategies, setStrategies] = useState<StrategyMethodologyDocument[]>([]);
  const [selectedStrategyId, setSelectedStrategyId] = useState<string>('fusion');
  const [expandedStrategy, setExpandedStrategy] = useState<StrategyMethodologyDocument | null>(null);
  const [expandedReportId, setExpandedReportId] = useState<string | null>(null);
  const [reports, setReports] = useState<ImmutableExecutionReport[]>([]);
  const [auditLedger, setAuditLedger] = useState<StrategyAuditRecord[]>([]);
  const [connectors, setConnectors] = useState<ExternalConnectorConfig[]>([]);
  const [externalMetrics, setExternalMetrics] = useState<NormalizedExternalMetric[]>([]);

  // Interactive Ingest Strategy Form State
  const [showIngestForm, setShowIngestForm] = useState(false);
  const [newStratName, setNewStratName] = useState('');
  const [newStratAdapter, setNewStratAdapter] = useState(ADAPTER_OPTIONS[0].key);
  const [newStratWinRate, setNewStratWinRate] = useState('78.5');
  const [newStratPf, setNewStratPf] = useState('2.85');
  const [newStratMaxDd, setNewStratMaxDd] = useState('3.2');
  const [newStratMinRr, setNewStratMinRr] = useState('3.0');

  // Interactive Register External Connector Form State
  const [showConnectorForm, setShowConnectorForm] = useState(false);
  const [connProviderName, setConnProviderName] = useState('');
  const [connEndpoint, setConnEndpoint] = useState('https://api.binance.com/api/v3/ticker/24hr?symbol={BINANCE_SYMBOL}');
  const [connDomains, setConnDomains] = useState('api.binance.com');
  const [connValuePath, setConnValuePath] = useState('priceChangePercent');
  const [connMetricType, setConnMetricType] = useState<NormalizedExternalMetric['metricType']>('SENTIMENT_INDEX');

  const cardBg = isLight
    ? 'bg-white border-slate-200 text-slate-800 shadow-sm'
    : 'bg-terminal-950 border-terminal-border text-slate-200';
  const subCardBg = isLight
    ? 'bg-slate-50 border-slate-200 text-slate-700'
    : 'bg-terminal-900/70 border-terminal-border text-slate-300';
  const inputCls = isLight
    ? 'bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 w-full min-w-0'
    : 'bg-terminal-900 border border-terminal-border rounded-lg px-2.5 py-1.5 text-xs text-white w-full min-w-0';

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/strategy-platform?symbol=${encodeURIComponent(symbol)}`,
        { cache: 'no-store' }
      );
      const json = await res.json();
      if (json.success) {
        setDiagnostics(json.diagnostics || null);
        setStrategies(json.strategies || []);
        setReports(json.immutableReports || []);
        setAuditLedger(json.auditLedger || []);
        setConnectors(json.connectors || []);
        setExternalMetrics(json.externalMetrics || []);
        setCalibratedSubConcepts(json.calibratedSubConcepts || []);
        setCalibrationSummary(json.calibrationSummary || null);
      }
    } catch (err: any) {
      setStatusMessage(err?.message || 'Failed to load hybrid strategy store');
    } finally {
      setLoading(false);
    }
  }, [symbol]);

  useEffect(() => {
    loadSnapshot();
    const unsub = unifiedEventBus.subscribe('EXECUTION_REPORT_PUBLISHED', (payload) => {
      if (payload?.report) {
        setReports((prev) =>
          [payload.report, ...prev.filter((r) => r.reportId !== payload.report.reportId)].slice(0, 25)
        );
      }
    });
    return () => unsub();
  }, [loadSnapshot]);

  const runAction = async (action: string, payload: Record<string, unknown> = {}) => {
    setBusyAction(action);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/strategy-platform', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, symbol, timeframe, ...payload }),
      });
      const json = await res.json();
      if (!json.success && json.error) {
        setStatusMessage(json.error);
      } else if (action === 'AUDIT_AND_REPLACE' && json.replacementResult) {
        const pr = json.replacementResult;
        setStatusMessage(
          `Audited ${pr.auditedCount} active models: Pruned/Replaced ${pr.prunedStrategies.length}, Activated ${pr.newlyActivatedReplacements.length} high-yield replacement(s).`
        );
      } else if (json.execution?.report) {
        const rep = json.execution.report as ImmutableExecutionReport;
        setStatusMessage(
          `Immutable Report ${rep.reportId} (${rep.status}) | Hash ${rep.reportHash.slice(0, 12)} | Stop-Lots ${rep.structuralStopLots} | P/DD ${rep.profitToDrawdownRatio}x`
        );
      } else if (action === 'SYNC_CONNECTOR') {
        setStatusMessage(
          json.metric
            ? `Synced ${json.connector?.providerName}: ${json.metric.metricType} score ${json.metric.normalizedScore}`
            : `Synced ${json.connector?.providerName}`
        );
      } else if (action === 'SYNC_ALL_CONNECTORS') {
        setStatusMessage(
          `Batch Sync: ${json.succeededCount}/${json.totalAttempted} permitted external sources normalized & persisted.`
        );
      } else if (action === 'INGEST_STRATEGY') {
        setStatusMessage(
          json.accepted
            ? `Ingested & validated ${json.document?.name} into PostgreSQL + JSONB catalog.`
            : `Strategy ${json.document?.name} rejected/pruned by quality threshold.`
        );
        setShowIngestForm(false);
        setNewStratName('');
      } else if (action === 'REGISTER_CONNECTOR') {
        setStatusMessage(`Registered HTTPS connector ${json.connector?.providerName} with scoped permissions.`);
        setShowConnectorForm(false);
        setConnProviderName('');
      } else if (action === 'RECALIBRATE_BACKTEST') {
        const sum = json.summary as CalibrationAuditSummary | undefined;
        setStatusMessage(
          sum
            ? `Historical Tick/OHLCV Recalibration Complete (${json.liveDatasetsCount ?? 0} live feeds): ${sum.verifiedCount} Verified (${sum.avgVerifiedWinRatePct}% WR, +${sum.avgVerifiedExpectancyR}R), ${sum.purgedCount} Legacy Heuristics Purged.`
            : 'Historical sub-concept backtest recalibration completed.'
        );
      } else if (action === 'RECORD_FEEDBACK') {
        setStatusMessage(
          json.replacement
            ? `Feedback triggered automatic lifecycle replacement for ${json.replacement.prunedStrategies?.[0]?.strategyId || 'degraded strategy'}.`
            : 'Execution outcome recorded into strategy telemetry.'
        );
      }
      await loadSnapshot();
    } catch (err: any) {
      setStatusMessage(err?.message || 'Operation failed');
    } finally {
      setBusyAction(null);
    }
  };

  const handleIngestStrategy = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newStratName.trim();
    if (!cleanName) return;
    const adapterMeta = ADAPTER_OPTIONS.find((a) => a.key === newStratAdapter) || ADAPTER_OPTIONS[0];
    const winRate = Number(newStratWinRate) || 75;
    const profitFactor = Number(newStratPf) || 2.6;
    const maxDrawdownPct = Number(newStratMaxDd) || 3.5;
    const minRiskReward = Math.max(3.0, Number(newStratMinRr) || 3.0);
    const ptd = Number(((Math.max(0.1, (winRate / 100) * profitFactor * 3.5)) / Math.max(0.5, maxDrawdownPct)).toFixed(2));
    const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const id = `custom_${slug.replace(/-/g, '_')}_${Date.now().toString(36)}`;
    const now = new Date().toISOString();

    const methodology: StrategyMethodologyDocument = {
      id,
      slug,
      name: cleanName,
      frameworkFamily: adapterMeta.family,
      adapterKey: adapterMeta.key,
      status: 'ACTIVE',
      tier: 'INSTITUTIONAL_CORE',
      winRate,
      profitFactor,
      maxDrawdownPct,
      profitToDrawdownRatio: ptd,
      sharpeRatio: 2.25,
      minRiskReward,
      credibilityScore: Number(Math.min(0.96, winRate / 100).toFixed(2)),
      sampleSize: 100,
      parameterLibrary: {
        atrSlMultiplier: 1.15,
        minRiskRewardRatio: minRiskReward,
        orderFlowImbalanceFloor: 1.15,
        htfAlignmentRequired: true,
      },
      riskBoundaries: {
        minRiskReward,
        maxDrawdownPct: 5.5,
        minProfitToDrawdownRatio: 1.8,
        minWinRatePct: 65,
        minCredibilityScore: 0.7,
        minConfluenceScore: 60,
        minAtrSlMultiplier: 0.6,
        maxAtrSlMultiplier: 3.2,
        maxTargetHorizonBars: 48,
        maxRiskPerTradePct: 1.0,
      },
      confluenceWeights: {
        htfStructure: 0.35,
        orderFlowCvd: 0.35,
        atrRiskEnvelope: 0.3,
      },
      telemetryMetrics: {
        liveTradesCount: 100,
        liveWinsCount: Math.round(winRate),
        liveLossesCount: 100 - Math.round(winRate),
        consecutiveStopLosses: 0,
        realizedPnlPercent: Number(((profitFactor - 1) * 18).toFixed(1)),
        sourceCorpus: 'USER_INGESTED_CUSTOM',
      },
      ruleTree: {
        nodeId: `${id}_root`,
        kind: 'WEIGHTED_QUORUM',
        label: `${cleanName} Institutional Rule Tree`,
        minQuorumRatio: 0.55,
        weight: 1,
        children: [
          {
            nodeId: `${id}_htf`,
            kind: 'LEAF',
            label: 'HTF Trend & Structure Alignment',
            primitive: 'HTF_STRUCTURE_ALIGNMENT',
            operator: 'TRUTH',
            threshold: true,
            weight: 0.35,
            rationale: 'Requires higher timeframe directional structure confluence.',
          },
          {
            nodeId: `${id}_of`,
            kind: 'LEAF',
            label: 'Order Flow CVD Alignment',
            primitive: 'ORDERFLOW_CVD_ALIGNMENT',
            operator: 'TRUTH',
            threshold: true,
            weight: 0.35,
            rationale: 'Validates positive/negative delta confirmation at POC/VAH/VAL.',
          },
          {
            nodeId: `${id}_atr`,
            kind: 'LEAF',
            label: 'ATR Volatility Envelope',
            primitive: 'ATR_VOLATILITY_ENVELOPE',
            operator: 'TRUTH',
            threshold: true,
            weight: 0.3,
            rationale: 'Enforces deterministic stop-loss volatility envelope.',
          },
        ],
      },
      createdAt: now,
      updatedAt: now,
    };

    void runAction('INGEST_STRATEGY', { methodology });
  };

  const handleRegisterConnector = (e: React.FormEvent) => {
    e.preventDefault();
    if (!connProviderName.trim() || !connEndpoint.trim()) return;
    const allowedDomains = connDomains
      .split(',')
      .map((d) => d.trim())
      .filter(Boolean);
    void runAction('REGISTER_CONNECTOR', {
      providerName: connProviderName.trim(),
      category: 'CUSTOM_REST',
      authType: 'NONE',
      endpointTemplate: connEndpoint.trim(),
      allowedDomains,
      permissionScope: {
        readMarketData: true,
        readMacroCalendar: true,
        readOrderBook: true,
        readSentiment: true,
        readOnChain: false,
        allowLiveSync: true,
      },
      fieldMapping: {
        valuePath: connValuePath.trim() || undefined,
        scoreMultiplier: 1,
        metricType: connMetricType,
      },
    });
  };

  const activeStrategies = strategies.filter((s) => s.status === 'ACTIVE' || s.status === 'CANDIDATE');

  return (
    <div className={`space-y-4 font-mono text-xs min-w-0 ${isLight ? 'text-slate-800' : 'text-slate-200'}`}>
      {/* Header & Diagnostics */}
      <div className={`p-3.5 rounded-xl border flex flex-col xl:flex-row xl:items-center justify-between gap-3 ${cardBg}`}>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Database className="w-4 h-4 text-cyan-400 shrink-0" />
            <span className="font-bold text-sm truncate">
              Hybrid PostgreSQL + JSONB Strategy &amp; Immutable Execution Hub
            </span>
            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
              {diagnostics?.storageBackend || 'HYBRID_JSONB'}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1 flex flex-wrap gap-x-2 gap-y-0.5">
            <span>Active Methodologies: <strong className="text-emerald-400">{diagnostics?.activeMethodologies ?? 0}</strong></span>
            <span>| Pruned/Replaced: <strong className="text-rose-400">{diagnostics?.prunedOrReplacedMethodologies ?? 0}</strong></span>
            <span>| Immutable Reports: <strong className="text-cyan-400">{diagnostics?.immutableReportsCount ?? reports.length}</strong></span>
            <span>| External Connectors: <strong className="text-amber-400">{diagnostics?.connectorsCount ?? connectors.length}</strong></span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <select
            value={selectedStrategyId}
            onChange={(e) => setSelectedStrategyId(e.target.value)}
            className={`w-full sm:w-auto sm:max-w-[260px] min-w-0 rounded-lg px-2.5 py-1.5 text-xs border ${
              isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-terminal-900 border-terminal-border text-white'
            }`}
          >
            {activeStrategies.map((s) => (
              <option key={s.id} value={s.id}>
                [{s.frameworkFamily}] {s.name} (PF {s.profitFactor})
              </option>
            ))}
          </select>

          <button
            onClick={() => runAction('EXECUTE_STRATEGY', { strategyId: selectedStrategyId })}
            disabled={busyAction !== null}
            className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-bold flex items-center gap-1.5 disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{busyAction === 'EXECUTE_STRATEGY' ? 'Evaluating...' : 'Execute Adapter'}</span>
          </button>

          <button
            onClick={() => runAction('EXECUTE_FUSION')}
            disabled={busyAction !== null}
            className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold flex items-center gap-1.5 disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{busyAction === 'EXECUTE_FUSION' ? 'Fusing...' : 'Run Fusion Mode'}</span>
          </button>

          <button
            onClick={() => runAction('AUDIT_AND_REPLACE')}
            disabled={busyAction !== null}
            className="px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-600 text-white font-bold flex items-center gap-1.5 disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{busyAction === 'AUDIT_AND_REPLACE' ? 'Auditing...' : 'Audit & Replace Legacy'}</span>
          </button>

          <button
            onClick={() => runAction('RECALIBRATE_BACKTEST')}
            disabled={busyAction !== null}
            className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white font-bold flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'RECALIBRATE_BACKTEST' ? 'animate-spin' : ''}`} />
            <span>{busyAction === 'RECALIBRATE_BACKTEST' ? 'Calibrating...' : 'Recalibrate Backtest'}</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="px-3 py-2 rounded-lg bg-cyan-950/60 border border-cyan-500/40 text-cyan-200 text-[11px] flex items-center justify-between gap-2">
          <span className="break-words">{statusMessage}</span>
          <button onClick={() => setStatusMessage(null)} className="text-slate-400 hover:text-white shrink-0">✕</button>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex items-center gap-1.5 border-b border-terminal-border pb-2 flex-wrap">
        {[
          { id: 'EXECUTION', label: `Immutable Reports (${reports.length})` },
          { id: 'CALIBRATION', label: `Sub-Concept Backtest (${calibrationSummary?.verifiedCount ?? 0} Verified / ${calibrationSummary?.purgedCount ?? 0} Purged)` },
          { id: 'STRATEGIES', label: `JSONB Rule Trees (${strategies.length})` },
          { id: 'CONNECTORS', label: `External Connectors (${connectors.length})` },
          { id: 'AUDIT', label: `Audit Ledger (${auditLedger.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setSubView(tab.id as any)}
            className={`px-3 py-1.5 rounded-lg text-[11px] transition-colors whitespace-nowrap ${
              subView === tab.id
                ? 'bg-cyan-600 text-white font-bold'
                : isLight
                ? 'bg-slate-100 text-slate-600 hover:text-slate-900'
                : 'bg-terminal-900 text-slate-400 hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
        <button
          onClick={loadSnapshot}
          disabled={loading}
          className={`ml-auto px-2.5 py-1.5 rounded-lg border flex items-center gap-1 ${
            isLight
              ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
              : 'bg-terminal-900 border-terminal-border text-slate-300 hover:text-white'
          }`}
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* 1. IMMUTABLE REPORTS */}
      {subView === 'EXECUTION' && (
        <div className="space-y-3">
          {reports.length === 0 ? (
            <div className={`p-6 rounded-xl border text-center text-slate-400 ${cardBg}`}>
              No immutable execution reports recorded yet for {symbol}. Click <strong>Execute Adapter</strong> or <strong>Run Fusion Mode</strong> above.
            </div>
          ) : (
            reports.map((rep) => {
              const isExpanded = expandedReportId === rep.reportId;
              return (
                <div key={rep.reportId} className={`p-3.5 sm:p-4 rounded-xl border space-y-2.5 ${cardBg}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <Lock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span className="font-bold truncate">{rep.strategyName}</span>
                      <span className="px-2 py-0.5 rounded text-[10px] bg-terminal-800 text-cyan-300">
                        {rep.executionMode} • {rep.adapterKey}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        rep.status === 'ACCEPTED'
                          ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                          : 'bg-rose-500/20 text-rose-400 border border-rose-500/40'
                      }`}>
                        {rep.status} ({rep.direction} • Grade {rep.grade})
                      </span>
                      <span className="text-[10px] text-slate-400">SHA256: {rep.reportHash.slice(0, 14)}...</span>
                      <button
                        type="button"
                        onClick={() => setExpandedReportId(isExpanded ? null : rep.reportId)}
                        className="px-2 py-0.5 rounded border border-terminal-border text-[10px] text-cyan-400 hover:bg-cyan-500/10 flex items-center gap-1"
                      >
                        <span>Trace</span>
                        {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                      </button>
                    </div>
                  </div>

                  <div className={`grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px] p-2.5 rounded-lg border ${subCardBg}`}>
                    <div><span className="text-slate-400 block">Entry (Single)</span><strong>{rep.entryPrice}</strong></div>
                    <div><span className="text-slate-400 block">Stop-Loss</span><strong className="text-rose-400">{rep.stopLoss}</strong></div>
                    <div><span className="text-slate-400 block">Single Target</span><strong className="text-emerald-400">{rep.takeProfit}</strong></div>
                    <div><span className="text-slate-400 block">Stop-Lots</span><strong className="text-cyan-400">{rep.structuralStopLots} lots</strong></div>
                    <div><span className="text-slate-400 block">R:R / P:DD</span><strong className="text-amber-400">{rep.riskRewardRatio}:1 / {rep.profitToDrawdownRatio}x</strong></div>
                    <div><span className="text-slate-400 block">Rule Tree</span><strong className="text-indigo-400">{rep.ruleTreeTrace.passedNodesCount}/{rep.ruleTreeTrace.totalNodesCount} ({rep.confluenceScore}%)</strong></div>
                  </div>

                  <p className="text-[11px] opacity-90">{rep.analyticalJustification.executiveSummary}</p>

                  {rep.rejectionReasons.length > 0 && (
                    <div className="p-2 rounded bg-rose-950/50 border border-rose-500/30 text-rose-300 text-[10px]">
                      <strong>Gate Rejections:</strong> {rep.rejectionReasons.join(' | ')}
                    </div>
                  )}

                  {isExpanded && (
                    <div className={`p-3 rounded-lg border space-y-2 text-[10px] ${subCardBg}`}>
                      <div><strong>Order Flow Basis:</strong> {rep.analyticalJustification.orderFlowBasis}</div>
                      <div><strong>Boundary Summary:</strong> {rep.analyticalJustification.boundarySummary}</div>
                      {rep.analyticalJustification.externalMetricsUsed.length > 0 && (
                        <div><strong>External Metrics:</strong> {rep.analyticalJustification.externalMetricsUsed.join(' • ')}</div>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                        {rep.ruleTreeTrace.nodeTraces.map((nt) => (
                          <div key={nt.nodeId} className="flex items-center justify-between gap-2 px-2 py-1 rounded border border-terminal-border/50">
                            <span className="truncate">{nt.label}</span>
                            <span className={`font-bold shrink-0 ${nt.passed ? 'text-emerald-400' : 'text-rose-400'}`}>
                              {nt.passed ? 'PASS' : 'FAIL'} ({String(nt.observedValue ?? '')})
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {rep.propagationReceipts.map((rc) => (
                      <span
                        key={rc.target}
                        title={rc.statusDetail}
                        className={`px-2 py-0.5 rounded text-[10px] flex items-center gap-1 border ${
                          rc.delivered
                            ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300'
                            : 'bg-rose-950/40 border-rose-500/30 text-rose-300'
                        }`}
                      >
                        <CheckCircle2 className="w-2.5 h-2.5" />
                        {rc.target}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* 2. JSONB STRATEGIES & RULE TREES */}
      {subView === 'STRATEGIES' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-slate-400">
              Click any methodology card to inspect its stored JSONB Parameter Library &amp; Rule Tree, or ingest a new institutional strategy.
            </span>
            <button
              type="button"
              onClick={() => setShowIngestForm((p) => !p)}
              className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-bold flex items-center gap-1.5 text-[11px]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{showIngestForm ? 'Close Ingest Form' : 'Ingest New Strategy'}</span>
            </button>
          </div>

          {showIngestForm && (
            <form onSubmit={handleIngestStrategy} className={`p-3.5 rounded-xl border space-y-3 ${cardBg}`}>
              <div className="font-bold text-xs text-cyan-400">Ingest New JSONB Parameterized Methodology</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Strategy Name</label>
                  <input
                    value={newStratName}
                    onChange={(e) => setNewStratName(e.target.value)}
                    placeholder="e.g. Asian Range Sweep + NY FVG Breaker"
                    className={inputCls}
                    required
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Execution Adapter</label>
                  <select value={newStratAdapter} onChange={(e) => setNewStratAdapter(e.target.value)} className={inputCls}>
                    {ADAPTER_OPTIONS.map((a) => (
                      <option key={a.key} value={a.key}>{a.label}</option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Win Rate %</label>
                    <input type="number" step="0.1" value={newStratWinRate} onChange={(e) => setNewStratWinRate(e.target.value)} className={inputCls} />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">Profit Factor</label>
                    <input type="number" step="0.05" value={newStratPf} onChange={(e) => setNewStratPf(e.target.value)} className={inputCls} />
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Max Drawdown %</label>
                  <input type="number" step="0.1" value={newStratMaxDd} onChange={(e) => setNewStratMaxDd(e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Min R:R Floor (≥ 3.0)</label>
                  <input type="number" step="0.1" min="3.0" value={newStratMinRr} onChange={(e) => setNewStratMinRr(e.target.value)} className={inputCls} />
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={busyAction !== null}
                    className="w-full px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs"
                  >
                    Validate &amp; Store in JSONB
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {strategies.map((s) => (
              <div
                key={s.id}
                onClick={() => setExpandedStrategy(expandedStrategy?.id === s.id ? null : s)}
                className={`p-3.5 rounded-xl border hover:border-cyan-500/50 cursor-pointer space-y-2 ${cardBg}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold truncate">{s.name}</span>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                    s.status === 'ACTIVE'
                      ? 'bg-emerald-500/20 text-emerald-400'
                      : s.status === 'CANDIDATE'
                      ? 'bg-cyan-500/20 text-cyan-400'
                      : 'bg-rose-500/20 text-rose-400'
                  }`}>
                    {s.status}
                  </span>
                </div>
                <div className="flex flex-wrap gap-3 text-[10px] text-slate-400">
                  <span>Family: <strong className="text-cyan-400">{s.frameworkFamily}</strong></span>
                  <span>Adapter: <strong>{s.adapterKey}</strong></span>
                  <span>WR: <strong className="text-emerald-400">{s.winRate}%</strong></span>
                  <span>PF: <strong className="text-indigo-400">{s.profitFactor}</strong></span>
                  <span>P/DD: <strong className="text-amber-400">{s.profitToDrawdownRatio}x</strong></span>
                  <span>MaxDD: <strong className="text-rose-400">{s.maxDrawdownPct}%</strong></span>
                </div>
                {s.status === 'ACTIVE' && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => runAction('RECORD_FEEDBACK', { strategyId: s.id, outcome: 'WIN', pnlPct: 3.1 })}
                      disabled={busyAction !== null}
                      className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-600/20 border border-emerald-500/40 text-emerald-400 hover:bg-emerald-600/30"
                    >
                      + Record WIN
                    </button>
                    <button
                      type="button"
                      onClick={() => runAction('RECORD_FEEDBACK', { strategyId: s.id, outcome: 'LOSS', pnlPct: -1.5 })}
                      disabled={busyAction !== null}
                      className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-600/20 border border-rose-500/40 text-rose-400 hover:bg-rose-600/30"
                    >
                      − Record SL Loss
                    </button>
                  </div>
                )}
                {s.pruneReason && (
                  <div className="text-[10px] text-rose-300 bg-rose-950/40 p-1.5 rounded">
                    Pruned: {s.pruneReason} {s.replacedById ? `→ Replaced by ${s.replacedById}` : ''}
                  </div>
                )}
                {expandedStrategy?.id === s.id && (
                  <pre className="mt-2 p-2 rounded bg-slate-900 text-[10px] text-cyan-200 overflow-x-auto max-h-48">
                    {JSON.stringify({ parameterLibrary: s.parameterLibrary, ruleTree: s.ruleTree }, null, 2)}
                  </pre>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. EXTERNAL CONNECTORS */}
      {subView === 'CONNECTORS' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-slate-400">
              Permission-scoped HTTPS data connectors normalize external metrics into the unified JSONB store.
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => runAction('SYNC_ALL_CONNECTORS')}
                disabled={busyAction !== null}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px]"
              >
                {busyAction === 'SYNC_ALL_CONNECTORS' ? 'Syncing All...' : 'Sync All Permitted'}
              </button>
              <button
                type="button"
                onClick={() => setShowConnectorForm((p) => !p)}
                className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-bold flex items-center gap-1 text-[11px]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{showConnectorForm ? 'Close Form' : 'Register Connector'}</span>
              </button>
            </div>
          </div>

          {showConnectorForm && (
            <form onSubmit={handleRegisterConnector} className={`p-3.5 rounded-xl border space-y-3 ${cardBg}`}>
              <div className="font-bold text-xs text-cyan-400">Register HTTPS Permissioned External Data Source</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Provider Name</label>
                  <input
                    value={connProviderName}
                    onChange={(e) => setConnProviderName(e.target.value)}
                    placeholder="e.g. Binance Spot 24h Ticker"
                    className={inputCls}
                    required
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">HTTPS Endpoint Template</label>
                  <input
                    value={connEndpoint}
                    onChange={(e) => setConnEndpoint(e.target.value)}
                    className={inputCls}
                    required
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Allowed Domains (comma-separated)</label>
                  <input
                    value={connDomains}
                    onChange={(e) => setConnDomains(e.target.value)}
                    className={inputCls}
                    required
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">JSON Value Path</label>
                  <input
                    value={connValuePath}
                    onChange={(e) => setConnValuePath(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Normalized Metric Type</label>
                  <select
                    value={connMetricType}
                    onChange={(e) => setConnMetricType(e.target.value as any)}
                    className={inputCls}
                  >
                    <option value="SENTIMENT_INDEX">SENTIMENT_INDEX</option>
                    <option value="FUNDING_RATE">FUNDING_RATE</option>
                    <option value="LIQUIDITY_DEPTH">LIQUIDITY_DEPTH</option>
                    <option value="MACRO_YIELD">MACRO_YIELD</option>
                    <option value="VOLATILITY_SURFACE">VOLATILITY_SURFACE</option>
                    <option value="CUSTOM_ALPHA">CUSTOM_ALPHA</option>
                  </select>
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={busyAction !== null}
                    className="w-full px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs"
                  >
                    Register &amp; Grant Scope
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {connectors.map((c) => (
              <div key={c.connectorId} className={`p-3.5 rounded-xl border space-y-2 ${cardBg}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Globe className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span className="font-bold truncate">{c.providerName}</span>
                  </div>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                    c.healthStatus === 'SYNCED' || c.healthStatus === 'READY'
                      ? 'bg-emerald-500/20 text-emerald-400'
                      : 'bg-amber-500/20 text-amber-400'
                  }`}>
                    {c.healthStatus}
                  </span>
                </div>
                <div className="text-[10px] text-slate-400 break-words">
                  Auth: <strong>{c.authType}</strong> | Domains: <strong className="text-cyan-400">{c.allowedDomains.join(', ')}</strong>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    onClick={() => runAction('TOGGLE_CONNECTOR_PERMISSION', { connectorId: c.connectorId, enabled: !c.enabled })}
                    className={`px-2.5 py-1 rounded text-[10px] font-bold border ${
                      c.enabled
                        ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                        : 'bg-terminal-900 border-terminal-border text-slate-400'
                    }`}
                  >
                    {c.enabled ? 'Permission: GRANTED' : 'Permission: REVOKED'}
                  </button>
                  <button
                    onClick={() => runAction('SYNC_CONNECTOR', { connectorId: c.connectorId })}
                    disabled={!c.enabled || busyAction !== null}
                    className="px-2.5 py-1 rounded text-[10px] font-bold bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-40"
                  >
                    Sync Now
                  </button>
                </div>
              </div>
            ))}
          </div>

          {externalMetrics.length > 0 && (
            <div className={`p-3 rounded-xl border space-y-1.5 ${cardBg}`}>
              <div className="text-[11px] font-bold flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-emerald-400" />
                <span>Normalized External Metrics ({externalMetrics.length})</span>
              </div>
              {externalMetrics.slice(0, 8).map((m) => (
                <div key={m.metricId} className="flex flex-wrap items-center justify-between gap-2 text-[10px] py-1 border-b border-terminal-border/40">
                  <span className="truncate">{m.providerName} • {m.symbol} ({m.metricType})</span>
                  <span className="text-cyan-400 font-bold shrink-0">Score {m.normalizedScore} (Wt {m.credibilityWeight})</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 1B. CALIBRATED SUB-CONCEPT BENCHMARKS & PURGED HEURISTICS */}
      {subView === 'CALIBRATION' && (
        <div className="space-y-3">
          {calibrationSummary && (
            <div className={`p-3 rounded-xl border grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] ${cardBg}`}>
              <div>
                <div className="text-slate-400 text-[10px]">Verified Sub-Concepts</div>
                <strong className="text-emerald-400 text-sm">
                  {calibrationSummary.verifiedCount} / {calibrationSummary.totalBenchmarked}
                </strong>
              </div>
              <div>
                <div className="text-slate-400 text-[10px]">Purged Legacy Heuristics</div>
                <strong className="text-rose-400 text-sm">{calibrationSummary.purgedCount}</strong>
              </div>
              <div>
                <div className="text-slate-400 text-[10px]">Avg Verified Win Rate</div>
                <strong className="text-cyan-400 text-sm">{calibrationSummary.avgVerifiedWinRatePct}%</strong>
              </div>
              <div>
                <div className="text-slate-400 text-[10px]">Avg Expectancy / Pre-SL</div>
                <strong className="text-emerald-400 text-sm">
                  +{calibrationSummary.avgVerifiedExpectancyR}R ({calibrationSummary.avgVerifiedPrematureSlRatePct}%)
                </strong>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {calibratedSubConcepts.map((sc) => (
              <div
                key={sc.subConceptId}
                className={`p-3 rounded-xl border space-y-1.5 ${cardBg} ${
                  sc.calibrationStatus === 'PURGED' ? 'opacity-80 border-rose-500/40' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-[11px] truncate">{sc.name}</div>
                    <div className="text-[9px] text-slate-400 uppercase">
                      {sc.methodologyId} • {sc.categoryTag} • n={sc.sampleSize}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[9px] font-bold shrink-0 ${
                      sc.calibrationStatus === 'VERIFIED'
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : 'bg-rose-500/20 text-rose-400'
                    }`}
                  >
                    {sc.calibrationStatus}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5 text-[10px]">
                  <div className={`p-1.5 rounded border ${subCardBg}`}>
                    <span className="block text-[8px] text-slate-400">Win Rate</span>
                    <strong className={sc.winRatePct >= 60 ? 'text-emerald-400' : 'text-rose-400'}>{sc.winRatePct}%</strong>
                  </div>
                  <div className={`p-1.5 rounded border ${subCardBg}`}>
                    <span className="block text-[8px] text-slate-400">Expectancy</span>
                    <strong className={sc.expectancyR > 0 ? 'text-cyan-400' : 'text-rose-400'}>{sc.expectancyR}R</strong>
                  </div>
                  <div className={`p-1.5 rounded border ${subCardBg}`}>
                    <span className="block text-[8px] text-slate-400">Pre-SL Rate</span>
                    <strong>{sc.prematureSlRatePct}%</strong>
                  </div>
                  <div className={`p-1.5 rounded border ${subCardBg}`}>
                    <span className="block text-[8px] text-slate-400">SL Buffer</span>
                    <strong>{sc.calibratedSlAtrBuffer}x ATR</strong>
                  </div>
                </div>
                <div className="text-[9px] text-slate-400 break-words">
                  {sc.purgeReason
                    ? `Purge Reason: ${sc.purgeReason}`
                    : `Verified Sequence: ${sc.confluenceSequence.join(' → ')}`}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. AUDIT LEDGER */}
      {subView === 'AUDIT' && (
        <div className="space-y-2">
          {auditLedger.length === 0 ? (
            <div className={`p-6 rounded-xl border text-center text-slate-400 ${cardBg}`}>
              No lifecycle pruning or replacement actions logged yet. Click <strong>Audit &amp; Replace Legacy</strong> to execute a live profitability audit.
            </div>
          ) : (
            auditLedger.map((a) => (
              <div key={a.auditId} className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] ${cardBg}`}>
                <div className="flex items-start sm:items-center gap-2 min-w-0">
                  {a.action === 'PRUNED' || a.action === 'REPLACED' ? (
                    <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5 sm:mt-0" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
                  )}
                  <div className="min-w-0">
                    <div className="break-words">
                      <strong>{a.strategyId}</strong>{' '}
                      <span className="text-cyan-400">[{a.action}]</span>
                      {a.replacementStrategyId && <span className="text-emerald-400"> → {a.replacementStrategyId}</span>}
                    </div>
                    <div className="text-[10px] text-slate-400 break-words">{a.reason}</div>
                  </div>
                </div>
                <span className="text-[10px] text-slate-400 whitespace-nowrap shrink-0">
                  WR {a.winRate}% | PF {a.profitFactor} | P/DD {a.profitToDrawdownRatio}x
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
