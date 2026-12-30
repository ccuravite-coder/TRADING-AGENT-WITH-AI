'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { Search, Database, CheckCircle, X, ArrowLeft, ShieldAlert, AlertTriangle, ShieldCheck, Zap, Lock, History, Trash2 } from 'lucide-react';
import { KnowledgeRule, FailureConstraintRule } from '@/lib/types';
import { knowledgeEngine } from '@/lib/knowledge/KnowledgeEngine';
import { diagnosticReasoningEngine } from '@/lib/diagnosticReasoningEngine';
import { BrowserStorageManager } from '@/lib/browserStorage';
import { StrategyPlatformPanel } from './StrategyPlatformPanel';

interface KnowledgeBaseModalProps {
  isOpen?: boolean;
  onClose: () => void;
  activeTriggeredRules?: KnowledgeRule[];
  isFullPage?: boolean;
}

export const KnowledgeBaseModal: React.FC<KnowledgeBaseModalProps> = ({
  isOpen = true,
  onClose,
  activeTriggeredRules = [],
  isFullPage = false,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [activeTab, setActiveTab] = useState<'ALL' | 'TECHNICAL' | 'FUNDAMENTAL' | 'CANDLESTICK_PATTERN' | 'INDIAN_MARKET' | 'FAILURE_CONSTRAINTS' | 'TRIGGERED' | 'HYBRID_STORE'>('ALL');
  const [sessionFilter, setSessionFilter] = useState<string>('ALL');
  const [timeframeFilter, setTimeframeFilter] = useState<string>('ALL');
  const [tierFilter, setTierFilter] = useState<string>('ALL');
  const [apiRulesState, setApiRulesState] = useState<{
    tab: string;
    query: string;
    rules: KnowledgeRule[];
  } | null>(null);
  const [apiStats, setApiStats] = useState<any>(() => knowledgeEngine.getTotalStats());
  const [apiBreakdown, setApiBreakdown] = useState<any>(() => knowledgeEngine.getBreakdownMetrics());
  const [liveCandlestickSignals, setLiveCandlestickSignals] = useState<any[]>([]);
  const [auditReport, setAuditReport] = useState<any>(() => knowledgeEngine.getAuditReport());
  const [unifiedKbSummary, setUnifiedKbSummary] = useState<any>(null);
  const [isLoadingApi, setIsLoadingApi] = useState<boolean>(false);
  const [isAuditingTv, setIsAuditingTv] = useState<boolean>(false);
  const [isRepopulating, setIsRepopulating] = useState<boolean>(false);
  const [isWipingKb, setIsWipingKb] = useState<boolean>(false);
  const [visibleLimit, setVisibleLimit] = useState<number>(200);

  const repopulateCorpus = async () => {
    setIsRepopulating(true);
    try {
      const res = await fetch('/api/knowledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'REPOPULATE_CORPUS' }),
      });
      const json = await res.json();
      knowledgeEngine.repopulateInstitutionalCorpus();
      if (json.success && json.data) {
        setApiStats(json.data.stats);
        setApiBreakdown(json.data.breakdown);
        setAuditReport(json.data.auditReport);
        setUnifiedKbSummary(json.data.unifiedKnowledgeSummary);
        setApiRulesState(null);
      }
    } catch (err) {
      console.error('Failed to repopulate Knowledge Base:', err);
    } finally {
      setIsRepopulating(false);
    }
  };

  const wipeAllKnowledgeAndHistory = async () => {
    setIsWipingKb(true);
    try {
      const res = await fetch('/api/system/reset', { method: 'POST' });
      const json = await res.json();
      knowledgeEngine.wipeAll();
      diagnosticReasoningEngine.wipeAll();
      BrowserStorageManager.resetAll();
      if (json.success && json.verification) {
        setApiStats(json.verification.knowledgeBase);
        setApiBreakdown(knowledgeEngine.getBreakdownMetrics());
        setLiveCandlestickSignals([]);
        setAuditReport(knowledgeEngine.getAuditReport());
        setUnifiedKbSummary(null);
        setApiRulesState({ tab: activeTab, query: searchTerm, rules: [] });
      }
    } catch (err) {
      console.error('Failed to wipe Knowledge Base:', err);
    } finally {
      setIsWipingKb(false);
    }
  };

  const runLiveBacktestAudit = async () => {
    setIsAuditingTv(true);
    try {
      const res = await fetch('/api/knowledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'RUN_TRADINGVIEW_BACKTEST_AUDIT' }),
      });
      const json = await res.json();
      if (json.success && json.data?.auditReport) {
        setAuditReport(json.data.auditReport);
      }
      if (json.success && json.data?.unifiedKnowledgeSummary) {
        setUnifiedKbSummary(json.data.unifiedKnowledgeSummary);
      }
      if (json.success && json.data?.stats) {
        setApiStats(json.data.stats);
      }
    } catch (err) {
      console.error('Failed to run live historical backtest audit:', err);
    } finally {
      setIsAuditingTv(false);
    }
  };

  // Clear stale API rules immediately on tab or filter switch to eliminate 1-render filter lag
  useEffect(() => {
    setVisibleLimit(200);
    setApiRulesState(null);
  }, [activeTab, searchTerm, sessionFilter, timeframeFilter, tierFilter]);

  useEffect(() => {
    if (!isOpen && !isFullPage) return;
    if (activeTab === 'HYBRID_STORE') return;
    const controller = new AbortController();
    const targetTab = activeTab;
    const targetQuery = searchTerm;
    const fetchKnowledgeFromApi = async () => {
      setIsLoadingApi(true);
      try {
        const params = new URLSearchParams();
        if (targetTab !== 'ALL' && targetTab !== 'TRIGGERED') {
          params.set('category', targetTab);
        }
        if (sessionFilter !== 'ALL') {
          params.set('session', sessionFilter);
        }
        if (timeframeFilter !== 'ALL') {
          params.set('timeframe', timeframeFilter);
        }
        if (tierFilter !== 'ALL') {
          params.set('tier', tierFilter);
        }
        if (targetQuery.trim()) {
          params.set('query', targetQuery.trim());
        }
        params.set('limit', '3000');
        const res = await fetch(`/api/knowledge?${params.toString()}`, {
          signal: controller.signal,
          cache: 'no-store',
        });
        const json = await res.json();
        if (controller.signal.aborted) return;
        if (json.success && json.data) {
          setApiRulesState({
            tab: targetTab,
            query: targetQuery,
            rules: Array.isArray(json.data.rules) ? json.data.rules : [],
          });
          setApiStats(json.data.stats);
          if (json.data.breakdown) {
            setApiBreakdown(json.data.breakdown);
          }
          if (Array.isArray(json.data.liveCandlestickSignals)) {
            setLiveCandlestickSignals(json.data.liveCandlestickSignals);
          }
          if (json.data.auditReport) {
            setAuditReport(json.data.auditReport);
          }
          if (json.data.unifiedKnowledgeSummary) {
            setUnifiedKbSummary(json.data.unifiedKnowledgeSummary);
          }
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          console.error('Failed to fetch knowledge via API:', err);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingApi(false);
        }
      }
    };

    fetchKnowledgeFromApi();
    return () => controller.abort();
  }, [isOpen, isFullPage, activeTab, searchTerm, sessionFilter, timeframeFilter, tierFilter, isRepopulating]);

  const dynamicRules: FailureConstraintRule[] = useMemo(() => {
    return diagnosticReasoningEngine.getDynamicRules();
  }, [isOpen, isFullPage, activeTab]);

  const allRules: (KnowledgeRule | FailureConstraintRule)[] = useMemo(() => {
    return knowledgeEngine.getAllRules();
  }, [dynamicRules]);

  // Deduplicate activeTriggeredRules against active verified corpus so badge & rendered list match 1:1
  const verifiedTriggeredRules = useMemo(() => {
    const validIds = new Set(allRules.map((r) => r.id));
    const seen = new Set<string>();
    const list: KnowledgeRule[] = [];
    for (const r of activeTriggeredRules) {
      if (r && r.id && !seen.has(r.id) && (validIds.has(r.id) || (r.expectedWinRate ?? 0) >= 60)) {
        seen.add(r.id);
        list.push(r);
      }
    }
    return list;
  }, [activeTriggeredRules, allRules]);

  const filteredRules = useMemo(() => {
    // Synchronous exact filter for Triggered & Operative Dynamic Rules (zero 1-render API lag)
    if (activeTab === 'TRIGGERED') {
      return verifiedTriggeredRules.filter((rule) => {
        if (!searchTerm.trim()) return true;
        const s = searchTerm.toLowerCase().trim();
        return (
          rule.ruleName.toLowerCase().includes(s) ||
          rule.conditionDescription.toLowerCase().includes(s) ||
          rule.subcategory.toLowerCase().includes(s) ||
          rule.id.toLowerCase().includes(s)
        );
      });
    }

    if (activeTab === 'FAILURE_CONSTRAINTS') {
      return dynamicRules.filter((rule) => {
        if (!searchTerm.trim()) return true;
        const s = searchTerm.toLowerCase().trim();
        return (
          rule.ruleName.toLowerCase().includes(s) ||
          rule.conditionDescription.toLowerCase().includes(s) ||
          rule.subcategory.toLowerCase().includes(s) ||
          rule.id.toLowerCase().includes(s)
        );
      });
    }

    if (apiRulesState) {
      return apiRulesState.rules;
    }

    return allRules.filter(rule => {
      const isDynamic = 'isSynthesizedFromLoss' in rule || rule.id.startsWith('RULE-KB-');

      // Tab filter
      if (activeTab === 'TECHNICAL' && (rule.category !== 'TECHNICAL' || isDynamic)) return false;
      if (activeTab === 'FUNDAMENTAL' && (rule.category !== 'FUNDAMENTAL' || isDynamic)) return false;
      if (activeTab === 'CANDLESTICK_PATTERN' && (rule.category !== 'CANDLESTICK_PATTERN' || isDynamic)) return false;
      if (activeTab === 'INDIAN_MARKET' && rule.marketScope !== 'INDIAN_MARKET') return false;

      // Search filter
      if (!searchTerm.trim()) return true;
      const s = searchTerm.toLowerCase().trim();
      return (
        rule.ruleName.toLowerCase().includes(s) ||
        rule.conditionDescription.toLowerCase().includes(s) ||
        rule.subcategory.toLowerCase().includes(s) ||
        rule.id.toLowerCase().includes(s)
      );
    });
  }, [allRules, dynamicRules, activeTab, searchTerm, verifiedTriggeredRules, apiRulesState]);

  if (!isOpen && !isFullPage) return null;

  const content = (
    <div className={`bg-terminal-900 border border-terminal-border rounded-xl w-full ${isFullPage ? 'shadow-xl' : 'max-w-5xl h-[92vh] sm:h-[85vh] shadow-2xl'} flex flex-col overflow-hidden`}>
      {/* Header */}
      <div className="p-3 sm:p-4 bg-terminal-950 border-b border-terminal-border flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-indigo-950 border border-indigo-700 flex items-center justify-center text-indigo-400 shrink-0">
            <Database className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-white text-sm sm:text-base truncate">
                02 // INSTITUTIONAL KNOWLEDGE BASE ({(apiStats?.totalCount ?? allRules.length).toLocaleString()} VERIFIED / {(apiStats?.auditedBaselineCount ?? allRules.length).toLocaleString()} AUDITED MODELS)
              </h3>
              <span className="hidden sm:inline px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-500/20 text-emerald-400 border border-emerald-500/40">
                {apiStats?.totalCount ?? allRules.length} RETAINED ({apiStats?.technicalCount ?? knowledgeEngine.getTechnicalRules().length} TECH + {apiStats?.fundamentalCount ?? knowledgeEngine.getFundamentalRules().length} FUND + {apiStats?.candlestickCount ?? knowledgeEngine.getCandlestickRules().length} CANDLE · {apiStats?.permanentlyPrunedCount ?? 0} PRUNED)
              </span>
              <span className="hidden md:inline px-2 py-0.5 rounded text-[10px] font-mono bg-rose-500/20 text-rose-300 border border-rose-500/40 font-bold">
                ≥ 3.0:1 R:R · ≤ 1.5% RISK
              </span>
            </div>
            <p className="text-[11px] sm:text-xs text-slate-400 font-mono truncate">
              {apiStats?.technicalCount ?? knowledgeEngine.getTechnicalRules().length} Technical (SMC/AMT/Harmonics/NSE) • {apiStats?.fundamentalCount ?? knowledgeEngine.getFundamentalRules().length} Fundamental • {apiStats?.candlestickCount ?? knowledgeEngine.getCandlestickRules().length} Candlestick ({apiStats?.permanentlyPrunedCount ?? 0} Frequent-SL/Invalid Entries Purged)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={repopulateCorpus}
            disabled={isRepopulating}
            className="px-2.5 py-1.5 rounded-lg bg-indigo-600/25 hover:bg-indigo-600/40 text-indigo-300 border border-indigo-500/40 font-mono text-[11px] font-bold transition-colors flex items-center gap-1.5 disabled:opacity-50"
            title="Repopulate Knowledge Base from live stored institutional libraries"
          >
            <Database className="w-3.5 h-3.5" />
            <span>{isRepopulating ? 'Repopulating...' : 'Sync / Repopulate Corpus'}</span>
          </button>
          <button
            onClick={wipeAllKnowledgeAndHistory}
            disabled={isWipingKb}
            className="px-2.5 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600/35 text-rose-300 border border-rose-500/40 font-mono text-[11px] font-bold transition-colors flex items-center gap-1.5 disabled:opacity-50"
            title="Permanently wipe Knowledge Base, attached PDFs, and trading history to zero-data state"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{isWipingKb ? 'Wiping...' : 'Wipe All (Zero State)'}</span>
          </button>
          <button
            onClick={runLiveBacktestAudit}
            disabled={isAuditingTv}
            className="px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 border border-emerald-500/40 font-mono text-[11px] font-bold transition-colors flex items-center gap-1.5 disabled:opacity-50"
          >
            <History className="w-3.5 h-3.5" />
            <span>{isAuditingTv ? 'Auditing TV History...' : 'Run Backtest Audit'}</span>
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
            aria-label="Close Explorer"
          >
            <span className="hidden sm:inline">Close Explorer</span>
            <X className="w-4 h-4 sm:hidden" />
          </button>
        )}
        </div>
      </div>

      {/* Empirical Multi-Asset TradingView Historical Audit Summary */}
      {auditReport && (
        <div className="px-3 sm:px-4 py-2 bg-emerald-950/20 border-b border-emerald-500/30 grid grid-cols-2 sm:grid-cols-5 gap-2 text-[10px] font-mono">
          <div>
            <span className="text-slate-400 block">Audited Corpus</span>
            <strong className="text-emerald-300">{auditReport.totalCorpusRulesAudited} Rules ({auditReport.nseIndiaValidatedCount} NSE)</strong>
          </div>
          <div>
            <span className="text-slate-400 block">Purged & Replaced</span>
            <strong className="text-amber-300">{auditReport.legacyRulesPurgedCount} Legacy → Verified</strong>
          </div>
          <div>
            <span className="text-slate-400 block">Sub-3:1 Upgraded</span>
            <strong className="text-cyan-300">{auditReport.sub3RRulesUpgradedCount} → ≥{auditReport.minEnforcedRR}:1 R:R</strong>
          </div>
          <div>
            <span className="text-slate-400 block">Verified Win Rate / PF</span>
            <strong className="text-white">{auditReport.overallVerifiedWinRatePct}% WR · PF {auditReport.overallProfitFactor}</strong>
          </div>
          <div>
            <span className="text-slate-400 block">History Scanned ({auditReport.assetsTested?.length || 5} Assets)</span>
            <strong className="text-emerald-400">{auditReport.totalCandlesScanned} OHLCV Bars · DD {auditReport.overallMaxDrawdownPct}%</strong>
          </div>
        </div>
      )}

      {/* Unified PDF-Enriched Server-Protected Knowledge Gateway Telemetry */}
      {unifiedKbSummary && (
        <div className="px-3 sm:px-4 py-2 bg-indigo-950/25 border-b border-indigo-500/30 grid grid-cols-2 sm:grid-cols-5 gap-2 text-[10px] font-mono">
          <div>
            <span className="text-slate-400 block">PDF Documents Ingested</span>
            <strong className="text-amber-300">
              {unifiedKbSummary.pdfDocumentsIngested} Batches ({unifiedKbSummary.pdfPrimitivesExtracted} Concepts)
            </strong>
          </div>
          <div>
            <span className="text-slate-400 block">Unified Active Silos</span>
            <strong className="text-cyan-300">
              {unifiedKbSummary.unifiedActiveCount} Active · {unifiedKbSummary.unifiedQuarantinedCount} Quarantined
            </strong>
          </div>
          <div>
            <span className="text-slate-400 block">Reconciled Composites</span>
            <strong className="text-emerald-300">
              {unifiedKbSummary.enrichedCompositeCount} Enriched · {unifiedKbSummary.conflictResolvedCount} Backtested
            </strong>
          </div>
          <div>
            <span className="text-slate-400 block">Confluence Graph &amp; Cache</span>
            <strong className="text-indigo-300">
              {unifiedKbSummary.confluenceGraphEdgesCount} Edges · {unifiedKbSummary.cacheHitLatencyUs}µs
            </strong>
          </div>
          <div className="flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="text-[9.5px] text-emerald-300 leading-tight">
              Server-Isolated PDF Rulebook (Gen #{unifiedKbSummary.hotReloadCount})
            </span>
          </div>
        </div>
      )}

      {/* Live Database Breakdown Strip: Category, Win-Rate Tiers, Risk Profile, Sessions & Timeframes */}
      {apiBreakdown && apiBreakdown.totalRules > 0 && (
        <div className="px-3 sm:px-4 py-2 bg-slate-950/70 border-b border-terminal-border grid grid-cols-2 sm:grid-cols-5 gap-2 text-[10px] font-mono">
          <div>
            <span className="text-slate-400 block">Live Corpus Win Rate / PF</span>
            <strong className="text-emerald-300">
              {apiBreakdown.averageWinRatePct}% WR · PF {apiBreakdown.averageProfitFactor}
            </strong>
          </div>
          <div>
            <span className="text-slate-400 block">Risk Profile &amp; Drawdown</span>
            <strong className="text-cyan-300">
              DD {apiBreakdown.averageMaxDrawdownPct}% · ≥{apiBreakdown.averageMinRiskReward}:1 R:R
            </strong>
          </div>
          <div>
            <span className="text-slate-400 block">Win-Rate Tiers</span>
            <strong className="text-indigo-300 truncate block">
              {(apiBreakdown.winRateTiers || [])
                .map((t: any) => `${t.tier.startsWith('TIER_1') ? 'T1(≥85%)' : 'T2'}:${t.count}`)
                .join(' · ')}
            </strong>
          </div>
          <div>
            <span className="text-slate-400 block">Session Coverage</span>
            <strong className="text-amber-300 truncate block">
              {Object.keys(apiBreakdown.sessionBreakdown || {}).length} Active Windows
            </strong>
          </div>
          <div>
            <span className="text-slate-400 block">Orthogonal Families</span>
            <strong className="text-purple-300 truncate block">
              {(apiBreakdown.categoryBreakdown || []).length} Families · {Object.keys(apiBreakdown.timeframeBreakdown || {}).length} TFs
            </strong>
          </div>
        </div>
      )}

      {/* Live Candlestick Actionable Entry Signals (computed from real live OHLCV) */}
      {liveCandlestickSignals.length > 0 && (
        <div className="px-3 sm:px-4 py-2 bg-rose-950/20 border-b border-rose-500/30 flex flex-wrap items-center gap-2 text-[10px] font-mono">
          <span className="px-2 py-0.5 rounded bg-rose-600 text-white font-bold">
            LIVE CANDLESTICK TRIGGERS ({liveCandlestickSignals.length})
          </span>
          {liveCandlestickSignals.slice(0, 3).map((sig: any) => (
            <span key={sig.ruleId} className="px-2 py-0.5 rounded bg-terminal-900 border border-rose-500/40 text-slate-200">
              <strong className={sig.direction === 'BUY' ? 'text-emerald-400' : 'text-rose-400'}>
                {sig.direction}
              </strong>{' '}
              {sig.patternType} · Entry {sig.entryPrice} · SL {sig.stopLoss} · TP {sig.takeProfit} (1:{sig.riskReward})
            </span>
          ))}
        </div>
      )}

        {/* Filter & Search Bar */}
        <div className="p-2 sm:p-3 bg-terminal-950/60 border-b border-terminal-border flex flex-col gap-2 font-mono text-xs">
          <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5">
          {/* Scrollable Tabs */}
          <div className="flex items-center gap-1 bg-terminal-900 p-1 rounded-lg border border-terminal-border overflow-x-auto scrollbar-none whitespace-nowrap">
            <button
              onClick={() => setActiveTab('ALL')}
              className={`px-2.5 py-1 rounded transition-colors ${
                activeTab === 'ALL' ? 'bg-indigo-600 text-white font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              All ({apiStats?.totalCount ?? allRules.length})
            </button>
            <button
              onClick={() => setActiveTab('TECHNICAL')}
              className={`px-2.5 py-1 rounded transition-colors ${
                activeTab === 'TECHNICAL' ? 'bg-cyan-600 text-white font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Technical ({apiStats?.technicalCount ?? knowledgeEngine.getTechnicalRules().length})
            </button>
            <button
              onClick={() => setActiveTab('FUNDAMENTAL')}
              className={`px-2.5 py-1 rounded transition-colors ${
                activeTab === 'FUNDAMENTAL' ? 'bg-purple-600 text-white font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Fundamental ({apiStats?.fundamentalCount ?? knowledgeEngine.getFundamentalRules().length})
            </button>
            <button
              onClick={() => setActiveTab('CANDLESTICK_PATTERN')}
              className={`px-2.5 py-1 rounded transition-colors ${
                activeTab === 'CANDLESTICK_PATTERN' ? 'bg-rose-600 text-white font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Candlestick ({apiStats?.candlestickCount ?? knowledgeEngine.getCandlestickRules().length})
            </button>
            <button
              onClick={() => setActiveTab('INDIAN_MARKET')}
              className={`px-2.5 py-1 rounded transition-colors ${
                activeTab === 'INDIAN_MARKET' ? 'bg-amber-600 text-white font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              🇮🇳 NSE Scope ({allRules.filter(r => r.marketScope === 'INDIAN_MARKET').length})
            </button>
            <button
              onClick={() => setActiveTab('FAILURE_CONSTRAINTS')}
              className={`px-2.5 py-1 rounded transition-colors flex items-center gap-1.5 ${
                activeTab === 'FAILURE_CONSTRAINTS' 
                  ? 'bg-rose-600 text-white font-bold shadow-sm' 
                  : 'text-rose-400 hover:text-white'
              }`}
            >
              <ShieldAlert className="w-3 h-3 text-rose-300" />
              <span>Operative Rules ({dynamicRules.length})</span>
            </button>
            {verifiedTriggeredRules.length > 0 && (
              <button
                onClick={() => setActiveTab('TRIGGERED')}
                className={`px-2.5 py-1 rounded transition-colors ${
                  activeTab === 'TRIGGERED' ? 'bg-emerald-600 text-white font-bold' : 'text-emerald-400 hover:text-white'
                }`}
              >
                Triggered ({verifiedTriggeredRules.length})
              </button>
            )}
            <button
              onClick={() => setActiveTab('HYBRID_STORE')}
              className={`px-2.5 py-1 rounded transition-colors ${
                activeTab === 'HYBRID_STORE' ? 'bg-cyan-600 text-white font-bold' : 'text-cyan-400 hover:text-white'
              }`}
            >
              Hybrid Store &amp; Reports
            </button>
          </div>

          {/* Search box */}
          <div className="relative w-full md:max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search SMC, CPI, NFP, Candlestick..."
              className="w-full bg-terminal-900 border border-terminal-border pl-8 pr-3 py-1.5 rounded-lg text-white text-xs focus:outline-none focus:border-cyan-500 font-sans"
            />
          </div>
        </div>

        {/* Live Session, Timeframe & Win-Rate Tier Filters */}
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <select
            value={sessionFilter}
            onChange={(e) => setSessionFilter(e.target.value)}
            className="bg-terminal-900 border border-terminal-border px-2 py-1 rounded text-slate-200"
          >
            <option value="ALL">Session: All ({Object.values(apiBreakdown?.sessionBreakdown || {}).reduce((a: number, b: any) => a + Number(b || 0), 0)})</option>
            {Object.entries(apiBreakdown?.sessionBreakdown || {}).map(([sess, cnt]) => (
              <option key={sess} value={sess}>{sess.replace(/_/g, ' ')} ({String(cnt)})</option>
            ))}
          </select>
          <select
            value={timeframeFilter}
            onChange={(e) => setTimeframeFilter(e.target.value)}
            className="bg-terminal-900 border border-terminal-border px-2 py-1 rounded text-slate-200"
          >
            <option value="ALL">Timeframe: All</option>
            {Object.entries(apiBreakdown?.timeframeBreakdown || {}).map(([tf, cnt]) => (
              <option key={tf} value={tf}>{tf} ({String(cnt)})</option>
            ))}
          </select>
          <select
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value)}
            className="bg-terminal-900 border border-terminal-border px-2 py-1 rounded text-slate-200"
          >
            <option value="ALL">Tier: All Win-Rate Tiers</option>
            {(apiBreakdown?.winRateTiers || []).map((t: any) => (
              <option key={t.tier} value={t.tier}>{t.tier} ({t.minWr}%–{t.maxWr}% · {t.count})</option>
            ))}
          </select>
        </div>
        </div>

        {/* Rules Table / Cards or Hybrid Store Panel */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2.5 font-mono scrollbar-thin">
          {activeTab === 'HYBRID_STORE' ? (
            <StrategyPlatformPanel symbol="XAU/USD" timeframe="1h" />
          ) : (
            <>
          <div className="text-[11px] text-slate-400 flex items-center justify-between px-1 gap-2 flex-wrap">
            <span>
              SHOWING {Math.min(visibleLimit, filteredRules.length)} OF {filteredRules.length} RULES
              {isLoadingApi ? ' (SYNCING...)' : ''}
            </span>
            <div className="flex items-center gap-2">
              {filteredRules.length > visibleLimit && (
                <button
                  onClick={() => setVisibleLimit(filteredRules.length)}
                  className="px-2 py-0.5 rounded bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-300 border border-indigo-500/40 text-[10px] font-bold"
                >
                  LOAD ALL {filteredRules.length} RULES
                </button>
              )}
              <span className="hidden sm:inline">UNIFIED HIGH-ACCURACY CONFLUENCE ENGINE</span>
            </div>
          </div>

          {filteredRules.slice(0, visibleLimit).map((rule) => {
            const isTriggered = verifiedTriggeredRules.some(r => r.id === rule.id);
            const isDynamic = 'isSynthesizedFromLoss' in rule && (rule as FailureConstraintRule).isSynthesizedFromLoss;
            const failureRule = isDynamic ? (rule as FailureConstraintRule) : null;
            const audit = failureRule?.failureAudit;
            const isTech = rule.category === 'TECHNICAL';

            if (isDynamic && failureRule) {
              return (
                <div
                  key={rule.id}
                  className="p-3 sm:p-4 rounded-xl border bg-gradient-to-r from-rose-950/40 via-terminal-950 to-amber-950/30 border-rose-500/50 hover:border-rose-400 transition-all shadow-lg"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 mb-2">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                      <span className="px-2 py-0.5 rounded text-[10px] font-black bg-rose-600 text-white border border-rose-400 flex items-center gap-1">
                        <ShieldAlert className="w-3 h-3" />
                        OPERATIVE RULE #{audit?.ruleIndex ?? 1}
                      </span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                        SYNTHESIZED FROM STOP LOSS
                      </span>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        failureRule.enforcementAction === 'DECLINE_ENTRY' 
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40' 
                          : 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40'
                      }`}>
                        ENFORCEMENT: {failureRule.enforcementAction.replace('_', ' ')}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 text-[10px] text-slate-400">
                      <span>ORIGIN: <strong className="text-white">{audit?.symbol} {audit?.orderType}</strong></span>
                      <span>LOSS: <strong className="text-rose-400">-${Math.abs(audit?.realizedLossUsd || 0).toFixed(2)}</strong></span>
                      <span>ID: {rule.id}</span>
                    </div>
                  </div>

                  <h4 className="text-white font-bold text-xs sm:text-sm mb-1">{rule.ruleName}</h4>
                  
                  {/* Point of Failure & Primary Metric */}
                  <div className="p-2.5 rounded-lg bg-terminal-900/90 border border-rose-900/60 my-2 space-y-1 text-xs">
                    <p className="text-rose-200">
                      <strong className="text-rose-400 uppercase text-[10px] tracking-wide block">Point of Failure:</strong>
                      {audit?.pointOfFailure || rule.conditionDescription}
                    </p>
                    {audit?.primaryFailureMetric && (
                      <p className="text-slate-300 text-[11px]">
                        <strong className="text-cyan-400 uppercase text-[10px] tracking-wide">Primary Failure Metric: </strong>
                        {audit.primaryFailureMetric}
                      </p>
                    )}
                    <p className="text-amber-200 text-[11px] pt-1 border-t border-rose-900/40">
                      <strong className="text-amber-400 uppercase text-[10px] tracking-wide">Active Filter Directive: </strong>
                      {failureRule.preventativeMessage}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-rose-900/40 text-[10px]">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="text-slate-400">
                        Scope: <strong className="text-slate-200">{rule.marketScope.replace('_', ' ')}</strong>
                      </span>
                      <span className="text-slate-400">
                        Inverse Signal Action: <strong className={rule.signalAction.includes('BUY') ? 'text-emerald-400' : 'text-rose-400'}>{rule.signalAction}</strong>
                      </span>
                      <span className="text-slate-400">
                        Expected Win Rate: <strong className="text-cyan-400">{rule.expectedWinRate}%</strong>
                      </span>
                      <span className="text-slate-400">
                        Weight: <strong className="text-indigo-400">{rule.confidenceWeight}/10</strong>
                      </span>
                    </div>
                    <span className="text-emerald-400 font-bold flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" /> ACTIVE PRE-EXECUTION FILTER
                    </span>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={rule.id}
                className={`p-3 sm:p-3.5 rounded-xl border transition-all ${
                  isTriggered 
                    ? 'bg-emerald-950/40 border-emerald-500/60 shadow-md shadow-emerald-500/10' 
                    : 'bg-terminal-950/70 border-terminal-border hover:border-slate-600'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 mb-2">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      rule.category === 'TECHNICAL'
                        ? 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/30' 
                        : rule.category === 'CANDLESTICK_PATTERN'
                        ? 'bg-rose-500/10 text-rose-400 border border-rose-500/30'
                        : 'bg-purple-500/10 text-purple-400 border border-purple-500/30'
                    }`}>
                      {rule.category}
                    </span>
                    {rule.tier && (
                      <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold font-mono border ${
                        rule.tier === 'TIER_1_ALPHA_VANGUARD'
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                          : rule.tier === 'TIER_2_HIGH_CONVICTION'
                          ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                          : 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40'
                      }`}>
                        {rule.tier === 'TIER_1_ALPHA_VANGUARD' ? 'ALPHA VANGUARD' : rule.tier === 'TIER_2_HIGH_CONVICTION' ? 'HIGH CONVICTION' : 'TACTICAL'}
                      </span>
                    )}
                    <span className="text-white font-bold text-xs">{rule.ruleName}</span>
                    {rule.sessionFilter && (
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-amber-500/15 text-amber-300 border border-amber-500/30">
                        {rule.sessionFilter.replace(/_/g, ' ')}
                      </span>
                    )}
                    {rule.timeframeTag && (
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-slate-800 text-cyan-300 border border-slate-600">
                        {rule.timeframeTag.toUpperCase()}
                      </span>
                    )}
                    <span className="text-[10px] text-slate-400">({rule.orthogonalFamily || rule.subcategory})</span>
                  </div>

                  <div className="flex items-center gap-2">
                    {rule.sharpeRatio && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-amber-500/15 text-amber-300 border border-amber-500/30">
                        Sharpe: <strong>{rule.sharpeRatio}</strong>
                      </span>
                    )}
                    {isTriggered && (
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/50 flex items-center gap-1">
                        <CheckCircle className="w-3 h-3" />
                        ACTIVE
                      </span>
                    )}
                    <span className="text-[10px] text-slate-400">ID: {rule.id}</span>
                  </div>
                </div>

                <p className="text-slate-300 text-xs font-sans mb-2 leading-relaxed">
                  {rule.conditionDescription}
                </p>

                {/* 🕯️ Curated Candlestick Pattern Metrics */}
                {rule.candlestickMetrics && (
                  <div className="my-2 p-2.5 rounded-lg bg-rose-950/20 border border-rose-500/30 text-[10px] font-mono grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div>
                      <span className="text-slate-400 text-[9px] block">Pattern Formation</span>
                      <strong className="text-rose-300 truncate block">{rule.candlestickMetrics.patternType.replace(/_/g, ' ')}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 text-[9px] block">Min Wick:Body Ratio</span>
                      <strong className="text-amber-300 block">{rule.candlestickMetrics.minWickToBodyRatio}:1</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 text-[9px] block">Volume Confirmation</span>
                      <strong className="text-cyan-300 block">≥{rule.candlestickMetrics.volumeConfirmationThreshold}x 20-SMA</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 text-[9px] block">Defining SL Anchor</span>
                      <strong className="text-emerald-300 truncate block">{rule.candlestickMetrics.stopLossAnchorPoint.replace(/_/g, ' ')}</strong>
                    </div>
                  </div>
                )}

                {/* ⚙️ Executable Deterministic Rule Spec & Fundamental Macro Guardrails */}
                {(rule.executableSpec || rule.fundamentalExecutionSpec) && (
                  <div className="my-2 p-2.5 rounded-lg bg-slate-900/70 border border-cyan-500/25 text-[10px] font-mono space-y-1">
                    {rule.executableSpec && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        <div className="truncate text-slate-300">
                          <span className="text-cyan-400 font-bold">HTF Bias: </span>
                          {rule.executableSpec.higherTimeframeBias}
                        </div>
                        <div className="truncate text-slate-300">
                          <span className="text-emerald-400 font-bold">Entry Trigger: </span>
                          {rule.executableSpec.exactEntryTriggerMechanics}
                        </div>
                      </div>
                    )}
                    {rule.fundamentalExecutionSpec && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 border-t border-slate-700/60">
                        <div className="truncate text-purple-300">
                          <span className="font-bold">Catalyst ({rule.fundamentalExecutionSpec.macroCatalystType}): </span>
                          Pre -{rule.fundamentalExecutionSpec.preEventWindowMinutes}m / Post +{rule.fundamentalExecutionSpec.postEventWindowMinutes}m
                        </div>
                        <div className="truncate text-amber-300">
                          <span className="font-bold">Lockout: </span>
                          {rule.fundamentalExecutionSpec.volatilityLockoutGuardrail}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* 🏛️ Standardized Unified Risk-First Schema: Structural Invalidation & Dynamic Target Logic */}
                {rule.structuralInvalidation && rule.dynamicTargetLogic && (
                  <div className="my-2 p-2.5 rounded-lg bg-black/40 border border-indigo-500/30 text-[10px] font-mono grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="min-w-0">
                      <span className="text-rose-400 font-bold block mb-0.5 truncate">
                        🛡️ STRUCTURAL INVALIDATION (STOP-LOSS):
                      </span>
                      <span className="text-slate-300 block truncate">
                        Anchor: <strong className="text-white">{rule.structuralInvalidation.anchorType}</strong> (+{rule.structuralInvalidation.anchorOffsetPips}p Buffer)
                      </span>
                      <span className="text-slate-400 text-[9px] block truncate">
                        Formula: {rule.structuralInvalidation.invalidationPriceFormula}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-emerald-400 font-bold block mb-0.5 truncate">
                        🎯 DYNAMIC TARGET LOGIC (EXIT MANAGEMENT):
                      </span>
                      <span className="text-slate-300 block truncate">
                        Target: <strong className="text-white">{rule.dynamicTargetLogic.targetType}</strong> (Min {rule.dynamicTargetLogic.minimumRiskRewardRatio}:1 R:R)
                      </span>
                      <span className="text-slate-400 text-[9px] block truncate">
                        Formula: {rule.dynamicTargetLogic.targetCalculationFormula}
                      </span>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-terminal-border/40 text-[10px]">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-slate-400">
                      Scope: <strong className="text-slate-200">{rule.marketScope.replace('_', ' ')}</strong>
                    </span>
                    <span className="text-slate-400">
                      Signal: <strong className={rule.signalAction.includes('BUY') ? 'text-emerald-400' : rule.signalAction.includes('SELL') ? 'text-rose-400' : 'text-amber-400'}>{rule.signalAction}</strong>
                    </span>
                    <span className="text-slate-400">
                      Win Rate: <strong className="text-cyan-400">{rule.expectedWinRate}%</strong>
                    </span>
                    {rule.maxDrawdownPercent !== undefined && (
                      <span className="text-slate-400">
                        Max DD: <strong className="text-emerald-400">{rule.maxDrawdownPercent}%</strong>
                      </span>
                    )}
                    {rule.profitFactor !== undefined && (
                      <span className="text-slate-400">
                        PF: <strong className="text-indigo-400">{rule.profitFactor}</strong>
                      </span>
                    )}
                    <span className="text-slate-400">
                      Weight: <strong className="text-indigo-400">{rule.confidenceWeight}/10</strong>
                    </span>
                  </div>
                  <span className="text-slate-400 truncate max-w-xs">
                    Invalidation: {rule.invalidationCriteria}
                  </span>
                </div>
              </div>
            );
          })}
            </>
          )}
        </div>
      </div>
  );

  if (isFullPage) {
    return content;
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-2 sm:p-4">
      {content}
    </div>
  );
};
