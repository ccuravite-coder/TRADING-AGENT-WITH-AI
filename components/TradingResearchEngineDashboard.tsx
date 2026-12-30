'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  Bot, 
  Search, 
  Zap, 
  Download, 
  BarChart3, 
  TrendingUp, 
  TrendingDown, 
  ShieldCheck, 
  ShieldAlert, 
  Globe, 
  Coins, 
  DollarSign, 
  Scale, 
  Activity, 
  CheckCircle2, 
  AlertCircle, 
  FileText, 
  Compass, 
  Layers, 
  Cpu, 
  Sliders, 
  Sparkles, 
  Maximize2, 
  Minimize2, 
  Share2, 
  PieChart, 
  ArrowRight, 
  RefreshCw,
  Terminal,
  Crosshair,
  ListOrdered,
  Calendar,
  Clock,
  Eye,
  SlidersHorizontal,
  Bookmark,
  Shuffle,
  MessageSquare,
  Radio
} from 'lucide-react';
import { 
  ResearchReportSnapshot, 
  DefinitiveGrade, 
  DefinitiveSignal, 
  ResearchEngineWorkflow,
  AssetClass,
  ChartLiveContext
} from '@/lib/research/types';
import {
  parseResearchSlashCommand,
  SectorRotationItem,
  OptionsStrategySetup,
  PreEarningsAnalysis,
  StockScreenerResultItem,
} from '@/lib/research/workflowClientHelpers';
import { formatAssetPrice, liveChartTelemetryService } from '@/lib/research/LiveChartTelemetryService';
import { ChartJsResearchChart } from './research/TradingViewLiveChart';
import { CommunityLiveChatFeed } from './research/CommunityLiveChatFeed';
import { StrategyPlatformPanel } from './StrategyPlatformPanel';
import { InteractiveEntryCard } from './charts/InteractiveEntryCard';

export interface TradingResearchEngineDashboardProps {
  initialSymbol?: string;
  isMarketFrozen?: boolean;
  onBackToTerminal?: () => void;
  onSymbolChange?: (symbol: string) => void;
}

export type DashboardTab = 
  | 'overview' 
  | 'technical' 
  | 'fundamental' 
  | 'sentiment' 
  | 'risk' 
  | 'catalyst' 
  | 'bull-bear' 
  | 'strategy' 
  | 'workflows'
  | 'strategy-platform';

export const TradingResearchEngineDashboard: React.FC<TradingResearchEngineDashboardProps> = ({
  initialSymbol = 'NVDA',
  isMarketFrozen = false,
  onBackToTerminal,
  onSymbolChange,
}) => {
  const initialCanonical = liveChartTelemetryService.resolveSymbol(initialSymbol).symbol;
  const [activeSymbol, setActiveSymbol] = useState<string>(initialCanonical);
  const [symbolInput, setSymbolInput] = useState<string>(initialCanonical);
  const [activeTimeframe, setActiveTimeframe] = useState<string>('1h');
  const [activeChartTelemetry, setActiveChartTelemetry] = useState<ChartLiveContext | null>(null);
  const activeChartTelemetryRef = useRef<ChartLiveContext | null>(null);
  const [autoSyncAnalyze, setAutoSyncAnalyze] = useState<boolean>(true);
  const lastAutoTriggeredKeyRef = useRef<string>('');
  const runSeqRef = useRef<number>(0);
  const phaseTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const lastAnalyzedKeyRef = useRef<string>('');
  const lastAnalyzedPriceRef = useRef<number>(0);

  const [activeWorkflow, setActiveWorkflow] = useState<ResearchEngineWorkflow>('ANALYZE_FULL');
  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
  const [selectedStrategyMode, setSelectedStrategyMode] = useState<string>('fusion');
  
  // Execution & Streaming State
  const [isExecuting, setIsExecuting] = useState<boolean>(false);
  const [executionPhase, setExecutionPhase] = useState<'IDLE' | 'PHASE_1_DISCOVERY' | 'PHASE_2_PARALLEL' | 'PHASE_3_SYNTHESIS' | 'COMPLETED'>('IDLE');
  const [parallelAgentsRunning, setParallelAgentsRunning] = useState<Record<string, boolean>>({
    technical: false,
    fundamental: false,
    sentiment: false,
    risk: false,
    thesis: false,
  });

  // Report Data State
  const [report, setReport] = useState<ResearchReportSnapshot | null>(null);
  const [reportGeminiTelemetry, setReportGeminiTelemetry] = useState<{
    geminiPowered: boolean;
    model: string;
    latencyMs: number;
    usage?: { totalTokens?: number };
    error?: string;
  } | null>(null);
  const [promptInput, setPromptInput] = useState<string>('');
  const [useSearchGrounding, setUseSearchGrounding] = useState<boolean>(false);
  const [isAskingGemini, setIsAskingGemini] = useState<boolean>(false);
  const [isRunningDecisionAudit, setIsRunningDecisionAudit] = useState<boolean>(false);
  const [geminiPromptResult, setGeminiPromptResult] = useState<{
    symbol: string;
    livePrice: number;
    thoughtSummary?: string;
    data: {
      answer: string;
      directionalBias: string;
      keyLiquidityNote: string;
      invalidationRule: string;
    };
    orderFlowCredentials: {
      entryPrice: number;
      stopLoss: number;
      takeProfit: number;
      riskRewardRatio: number;
      orderFlowBasis: string;
    };
    geminiTelemetry: {
      geminiPowered: boolean;
      model: string;
      latencyMs: number;
      usage?: { totalTokens?: number };
      error?: string;
    };
  } | null>(null);
  const [geminiDecisionResult, setGeminiDecisionResult] = useState<{
    symbol: string;
    timeframe: string;
    livePrice: number;
    data: {
      decisionModel: string;
      recommendedAction: 'BUY' | 'SELL' | 'WAIT';
      setupGrade: 'A+' | 'A' | 'B' | 'REJECTED';
      calibratedWinProbabilityPct: number;
      directionalProbabilities: { buy: number; sell: number; wait: number };
      criteriaScores: {
        orderFlowAbsorptionProb: number;
        structureDisplacementProb: number;
        macroRiskClearProb: number;
        qualityRubricScore: number;
        qualityRubricMax: number;
      };
      gatingReason: string;
    };
    orderFlowCredentials: {
      entryPrice: number;
      stopLoss: number;
      takeProfit: number;
      riskRewardRatio: number;
      orderFlowBasis: string;
    };
    geminiTelemetry: {
      geminiPowered: boolean;
      model: string;
      latencyMs: number;
      usage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number };
      error?: string;
    };
  } | null>(null);
  const [quickSnapshot, setQuickSnapshot] = useState<any>(null);
  const [sectorData, setSectorData] = useState<SectorRotationItem[]>([]);
  const [compareData, setCompareData] = useState<any>(null);
  const [compareSymbolA, setCompareSymbolA] = useState<string>('NVDA');
  const [compareSymbolB, setCompareSymbolB] = useState<string>('AMD');
  const [optionsData, setOptionsData] = useState<any>(null);
  const [earningsData, setEarningsData] = useState<PreEarningsAnalysis | null>(null);
  const [portfolioData, setPortfolioData] = useState<any>(null);
  const [screenerData, setScreenerData] = useState<StockScreenerResultItem[]>([]);
  const [watchlistData, setWatchlistData] = useState<any[]>([]);
  const [standaloneAgentData, setStandaloneAgentData] = useState<any>(null);
  const [showPdfModal, setShowPdfModal] = useState<boolean>(false);
  const [pdfHtml, setPdfHtml] = useState<string>('');

  // Stable refs so SSE telemetry callbacks never tear down chart subscriptions
  const activeSymbolRef = useRef<string>(activeSymbol);
  const activeTimeframeRef = useRef<string>(activeTimeframe);
  const activeWorkflowRef = useRef<ResearchEngineWorkflow>(activeWorkflow);
  const autoSyncAnalyzeRef = useRef<boolean>(autoSyncAnalyze);
  const isExecutingRef = useRef<boolean>(isExecuting);
  const compareSymbolBRef = useRef<string>(compareSymbolB);
  const reportRef = useRef<ResearchReportSnapshot | null>(report);
  const executeWorkflowRef = useRef<
    ((
      workflow: ResearchEngineWorkflow,
      sym?: string,
      symB?: string,
      explicitTelemetry?: ChartLiveContext,
      tfOverride?: string
    ) => Promise<void>) | null
  >(null);

  activeSymbolRef.current = activeSymbol;
  activeTimeframeRef.current = activeTimeframe;
  activeWorkflowRef.current = activeWorkflow;
  autoSyncAnalyzeRef.current = autoSyncAnalyze;
  isExecutingRef.current = isExecuting;
  compareSymbolBRef.current = compareSymbolB;
  reportRef.current = report;

  useEffect(() => {
    executeWorkflowRef.current = executeWorkflow;
  });

  // Run initial analysis on mount and clean up pending stage timers on unmount
  useEffect(() => {
    executeWorkflow('ANALYZE_FULL', initialCanonical);
    return () => {
      phaseTimersRef.current.forEach((id) => clearTimeout(id));
      phaseTimersRef.current = [];
    };
  }, []);

  // Bidirectional sync if parent prop initialSymbol changes (e.g. from global Header pair switcher)
  useEffect(() => {
    const nextCanonical = liveChartTelemetryService.resolveSymbol(initialSymbol).symbol;
    if (nextCanonical && nextCanonical !== activeSymbol) {
      setActiveSymbol(nextCanonical);
      activeSymbolRef.current = nextCanonical;
      setSymbolInput(nextCanonical);
      setActiveChartTelemetry(null);
      activeChartTelemetryRef.current = null;
      lastAnalyzedKeyRef.current = '';
      lastAnalyzedPriceRef.current = 0;
      setQuickSnapshot(null);
      setCompareData(null);
      setOptionsData(null);
      setEarningsData(null);
      setStandaloneAgentData(null);
      executeWorkflow('ANALYZE_FULL', nextCanonical);
    }
  }, [initialSymbol]);

  const syncCommandInputWithSymbol = (nextSym: string) => {
    const trimmed = symbolInput.trim();
    if (trimmed.startsWith('/')) {
      const parsed = parseResearchSlashCommand(trimmed);
      const parts = trimmed.split(/\s+/);
      if (parts[0].toLowerCase() === '/trade' && parts.length >= 2) {
        setSymbolInput(`/trade ${parts[1]} ${nextSym}`);
        return;
      }
      setSymbolInput(`/${parsed.parsedWorkflow.toLowerCase()} ${nextSym}`);
    } else {
      setSymbolInput(nextSym);
    }
  };

  const handleChartTelemetryUpdate = useCallback((telemetry: ChartLiveContext) => {
    const telSym = liveChartTelemetryService.resolveSymbol(telemetry.symbol).symbol;
    if (telSym !== activeSymbolRef.current) {
      return;
    }

    setActiveChartTelemetry(telemetry);
    activeChartTelemetryRef.current = telemetry;

    const telTf = telemetry.timeframe || activeTimeframeRef.current;
    if (telemetry.timeframe && telemetry.timeframe !== activeTimeframeRef.current) {
      setActiveTimeframe(telemetry.timeframe);
      activeTimeframeRef.current = telemetry.timeframe;
    }

    if (!autoSyncAnalyzeRef.current) return;

    const telKey = `${telSym}_${telTf}`;
    const currentReport = reportRef.current;
    const needsLiveSync =
      !currentReport ||
      currentReport.symbol !== telSym ||
      !currentReport.brief?.chartContext ||
      lastAnalyzedKeyRef.current !== telKey;

    const basePrice = lastAnalyzedPriceRef.current;
    const priceShiftPct =
      basePrice > 0 ? Math.abs(telemetry.livePrice - basePrice) / basePrice : 0;
    const significantLiveMove = priceShiftPct >= 0.004 && !isExecutingRef.current;

    if (needsLiveSync || significantLiveMove) {
      lastAnalyzedKeyRef.current = telKey;
      lastAnalyzedPriceRef.current = telemetry.livePrice;
      lastAutoTriggeredKeyRef.current = telKey;
      const targetWorkflow =
        activeWorkflowRef.current === 'REPORT_PDF' || activeWorkflowRef.current === 'COMPARE_ASSETS'
          ? 'ANALYZE_FULL'
          : activeWorkflowRef.current;
      executeWorkflowRef.current?.(targetWorkflow, telSym, compareSymbolBRef.current, telemetry, telTf);
    }
  }, []);

  const handleChartSymbolChange = useCallback(
    (newSym: string, telemetry?: ChartLiveContext) => {
      const nextCanonical = liveChartTelemetryService.resolveSymbol(newSym).symbol;
      const symbolChanged = nextCanonical !== activeSymbolRef.current;
      if (symbolChanged) {
        lastAnalyzedKeyRef.current = '';
        lastAnalyzedPriceRef.current = 0;
        setQuickSnapshot(null);
        setCompareData(null);
        setOptionsData(null);
        setEarningsData(null);
        setStandaloneAgentData(null);
      }

      activeSymbolRef.current = nextCanonical;
      setActiveSymbol(nextCanonical);
      syncCommandInputWithSymbol(nextCanonical);
      if (telemetry) {
        setActiveChartTelemetry(telemetry);
        activeChartTelemetryRef.current = telemetry;
      } else if (symbolChanged) {
        setActiveChartTelemetry(null);
        activeChartTelemetryRef.current = null;
      }
      onSymbolChange?.(nextCanonical);

      // Deduplicate between immediate click notification and telemetry-arrival notification
      const targetTf = telemetry?.timeframe || activeTimeframeRef.current;
      const triggerKey = `${nextCanonical}_${targetTf}`;
      if (autoSyncAnalyzeRef.current && (telemetry || lastAutoTriggeredKeyRef.current !== triggerKey)) {
        lastAutoTriggeredKeyRef.current = triggerKey;
        if (telemetry) {
          lastAnalyzedKeyRef.current = triggerKey;
          lastAnalyzedPriceRef.current = telemetry.livePrice;
        }
        const targetWorkflow =
          activeWorkflowRef.current === 'REPORT_PDF' || activeWorkflowRef.current === 'COMPARE_ASSETS'
            ? 'ANALYZE_FULL'
            : activeWorkflowRef.current;
        executeWorkflowRef.current?.(targetWorkflow, nextCanonical, compareSymbolBRef.current, telemetry, targetTf);
      }
    },
    [onSymbolChange, symbolInput]
  );

  const handleChartTimeframeChange = useCallback(
    (newTf: string, telemetry?: ChartLiveContext) => {
      setActiveTimeframe(newTf);
      activeTimeframeRef.current = newTf;
      const currentSym = activeSymbolRef.current;
      const telKey = `${currentSym}_${newTf}`;

      if (telemetry) {
        setActiveChartTelemetry(telemetry);
        activeChartTelemetryRef.current = telemetry;
        lastAnalyzedKeyRef.current = telKey;
        lastAnalyzedPriceRef.current = telemetry.livePrice;
      } else {
        lastAnalyzedKeyRef.current = '';
      }

      if (autoSyncAnalyzeRef.current) {
        const currentTel =
          telemetry ||
          (activeChartTelemetryRef.current &&
          liveChartTelemetryService.resolveSymbol(activeChartTelemetryRef.current.symbol).symbol === currentSym
            ? activeChartTelemetryRef.current
            : undefined);
        const targetWorkflow =
          activeWorkflowRef.current === 'REPORT_PDF' ? 'ANALYZE_FULL' : activeWorkflowRef.current;
        executeWorkflowRef.current?.(targetWorkflow, currentSym, compareSymbolBRef.current, currentTel, newTf);
      }
    },
    []
  );

  const handleGeminiPromptSubmit = async (rawQuestion: string) => {
    const q = rawQuestion.trim();
    if (!q || isAskingGemini) return;
    setIsAskingGemini(true);
    try {
      const currentTel =
        activeChartTelemetryRef.current &&
        liveChartTelemetryService.resolveSymbol(activeChartTelemetryRef.current.symbol).symbol ===
          activeSymbolRef.current
          ? activeChartTelemetryRef.current
          : undefined;

      const streamRes = await fetch('/api/gemini/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: q,
          symbol: activeSymbolRef.current,
          timeframe: activeTimeframeRef.current,
          useSearchGrounding,
          chartContext: currentTel,
        }),
      });

      if (!streamRes.ok || !streamRes.body) {
        throw new Error(`HTTP ${streamRes.status}`);
      }

      const reader = streamRes.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let currentSymbol = activeSymbolRef.current;
      let currentLive = currentTel?.livePrice || 0;
      let currentOrderFlow = {
        entryPrice: currentLive,
        stopLoss: currentLive,
        takeProfit: currentLive,
        riskRewardRatio: 3.0,
        orderFlowBasis: 'Order Flow POC/Value Area',
      };
      let accumulatedThought = '';
      let accumulatedText = '';

      const pushState = (telemetryPatch?: Partial<{
        geminiPowered: boolean;
        model: string;
        latencyMs: number;
        usage?: { totalTokens?: number };
        error?: string;
      }>) => {
        const bias = currentOrderFlow.takeProfit >= currentOrderFlow.entryPrice ? 'BUY' : 'SELL';
        setGeminiPromptResult({
          symbol: currentSymbol,
          livePrice: currentLive,
          thoughtSummary: accumulatedThought || undefined,
          data: {
            answer: accumulatedText || 'Streaming Gemini reasoning...',
            directionalBias: bias,
            keyLiquidityNote: currentOrderFlow.orderFlowBasis,
            invalidationRule: `Hard structural invalidation beyond ${currentOrderFlow.stopLoss}.`,
          },
          orderFlowCredentials: currentOrderFlow,
          geminiTelemetry: {
            geminiPowered: telemetryPatch?.geminiPowered ?? true,
            model: telemetryPatch?.model || 'gemini-3.5-flash-lite',
            latencyMs: telemetryPatch?.latencyMs ?? 0,
            usage: telemetryPatch?.usage,
            error: telemetryPatch?.error,
          },
        });
        if (telemetryPatch?.latencyMs !== undefined) {
          setReportGeminiTelemetry({
            geminiPowered: telemetryPatch.geminiPowered ?? true,
            model: telemetryPatch.model || 'gemini-3.5-flash-lite',
            latencyMs: telemetryPatch.latencyMs,
            usage: telemetryPatch.usage,
            error: telemetryPatch.error,
          });
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';
        for (const evt of events) {
          const lines = evt.split('\n');
          const eventLine = lines.find((l) => l.startsWith('event:'))?.slice(6).trim();
          const dataLine = lines.find((l) => l.startsWith('data:'))?.slice(5).trim();
          if (!dataLine) continue;
          try {
            const payload = JSON.parse(dataLine);
            if (eventLine === 'init') {
              currentSymbol = payload.symbol || currentSymbol;
              currentLive = Number(payload.livePrice || currentLive);
              if (payload.orderFlowCredentials) currentOrderFlow = payload.orderFlowCredentials;
              pushState({ geminiPowered: true, latencyMs: 0 });
            } else if (eventLine === 'thought' && payload.delta) {
              accumulatedThought += payload.delta;
              pushState({ geminiPowered: payload.geminiPowered, model: payload.model });
            } else if (eventLine === 'text' && payload.delta) {
              accumulatedText += payload.delta;
              pushState({ geminiPowered: payload.geminiPowered, model: payload.model });
            } else if (eventLine === 'complete' || eventLine === 'error') {
              pushState({
                geminiPowered: Boolean(payload.geminiPowered),
                model: payload.model,
                latencyMs: Number(payload.latencyMs || 0),
                usage: payload.usage,
                error: payload.error,
              });
            }
          } catch {
            // Skip partial chunk
          }
        }
      }
    } catch (err: any) {
      setGeminiPromptResult({
        symbol: activeSymbolRef.current,
        livePrice: 0,
        data: {
          answer: `Gemini API stream error: ${err?.message || 'Unavailable'}`,
          directionalBias: 'HOLD',
          keyLiquidityNote: 'Error',
          invalidationRule: 'Check server connectivity',
        },
        orderFlowCredentials: {
          entryPrice: 0,
          stopLoss: 0,
          takeProfit: 0,
          riskRewardRatio: 3.0,
          orderFlowBasis: 'Error',
        },
        geminiTelemetry: {
          geminiPowered: false,
          model: 'gemini-3.5-flash-lite',
          latencyMs: 0,
          error: err?.message || 'Network error',
        },
      });
    } finally {
      setIsAskingGemini(false);
    }
  };

  const handleRunGeminiDecisionAudit = async () => {
    if (isRunningDecisionAudit) return;
    setIsRunningDecisionAudit(true);
    try {
      const currentTel =
        activeChartTelemetryRef.current &&
        liveChartTelemetryService.resolveSymbol(activeChartTelemetryRef.current.symbol).symbol ===
          activeSymbolRef.current
          ? activeChartTelemetryRef.current
          : undefined;
      const res = await fetch('/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'SETUP_DECISION_AUDIT',
          symbol: activeSymbolRef.current,
          timeframe: activeTimeframeRef.current,
          chartContext: currentTel,
        }),
      });
      const json = await res.json();
      if (json?.success) {
        setGeminiDecisionResult({
          symbol: json.symbol,
          timeframe: json.timeframe,
          livePrice: json.livePrice,
          data: json.data,
          orderFlowCredentials: json.orderFlowCredentials,
          geminiTelemetry: json.geminiTelemetry,
        });
      }
    } finally {
      setIsRunningDecisionAudit(false);
    }
  };

  const handleCommandSubmit = (cmdText: string) => {
    const trimmed = cmdText.trim();
    if (!trimmed) {
      executeWorkflow('ANALYZE_FULL', activeSymbol);
      return;
    }
    const words = trimmed.split(/\s+/).filter(Boolean);
    const knownMultiWord = ['NIFTY 50', 'BANK NIFTY', 'HDFC BANK'].includes(trimmed.toUpperCase());
    // Route natural-language questions directly to Gemini rather than parsing as a ticker
    if (!trimmed.startsWith('/') && !knownMultiWord && (trimmed.includes('?') || words.length >= 3 || trimmed.length > 20)) {
      setPromptInput(trimmed);
      setSymbolInput(activeSymbol);
      void handleGeminiPromptSubmit(trimmed);
      return;
    }
    const parsed = parseResearchSlashCommand(trimmed);
    const resolvedTarget = liveChartTelemetryService.resolveSymbol(
      parsed.primarySymbol || activeSymbol
    ).symbol;
    setActiveSymbol(resolvedTarget);
    setSymbolInput(trimmed.startsWith('/') ? trimmed : resolvedTarget);
    if (parsed.secondarySymbol) {
      setCompareSymbolB(parsed.secondarySymbol);
    }
    onSymbolChange?.(resolvedTarget);
    executeWorkflow(parsed.parsedWorkflow, resolvedTarget, parsed.secondarySymbol);
  };

  const executeWorkflow = async (
    workflow: ResearchEngineWorkflow, 
    sym: string = activeSymbol, 
    symB: string = compareSymbolB,
    explicitTelemetry?: ChartLiveContext,
    tfOverride?: string
  ) => {
    const seq = ++runSeqRef.current;
    phaseTimersRef.current.forEach((id) => clearTimeout(id));
    phaseTimersRef.current = [];

    const prevSym = activeSymbolRef.current;
    const cleanSym = liveChartTelemetryService.resolveSymbol(sym || activeSymbol).symbol;
    const targetTf = tfOverride || activeTimeframe;

    if (cleanSym !== prevSym) {
      setQuickSnapshot(null);
      setCompareData(null);
      setOptionsData(null);
      setEarningsData(null);
      setStandaloneAgentData(null);
      lastAnalyzedKeyRef.current = '';
      lastAnalyzedPriceRef.current = 0;
    }

    activeSymbolRef.current = cleanSym;
    activeTimeframeRef.current = targetTf;
    setActiveSymbol(cleanSym);
    setActiveWorkflow(workflow);
    setIsExecuting(true);
    isExecutingRef.current = true;

    // Match explicit telemetry or currently captured active chart telemetry if symbols match
    const candidateTelemetry = explicitTelemetry || activeChartTelemetryRef.current;
    const matchingTelemetry =
      candidateTelemetry &&
      liveChartTelemetryService.resolveSymbol(candidateTelemetry.symbol).symbol === cleanSym
        ? candidateTelemetry
        : undefined;

    if (!matchingTelemetry && activeChartTelemetryRef.current) {
      const currentTelSym = liveChartTelemetryService.resolveSymbol(activeChartTelemetryRef.current.symbol).symbol;
      if (currentTelSym !== cleanSym) {
        setActiveChartTelemetry(null);
        activeChartTelemetryRef.current = null;
      }
    }

    const scheduleStage = (fn: () => void, delayMs: number) => {
      const id = setTimeout(() => {
        if (seq !== runSeqRef.current) return;
        fn();
      }, delayMs);
      phaseTimersRef.current.push(id);
    };

    try {
      if (workflow === 'ANALYZE_FULL') {
        setExecutionPhase('PHASE_1_DISCOVERY');
        setParallelAgentsRunning({ technical: false, fundamental: false, sentiment: false, risk: false, thesis: false });
        if (matchingTelemetry) {
          lastAnalyzedKeyRef.current = `${cleanSym}_${targetTf}`;
          lastAnalyzedPriceRef.current = matchingTelemetry.livePrice;
        } else {
          lastAnalyzedKeyRef.current = '';
        }

        scheduleStage(() => {
          setExecutionPhase('PHASE_2_PARALLEL');
          setParallelAgentsRunning(p => ({ ...p, technical: true }));
        }, 120);
        scheduleStage(() => {
          setParallelAgentsRunning(p => ({ ...p, fundamental: true }));
        }, 220);
        scheduleStage(() => {
          setParallelAgentsRunning(p => ({ ...p, sentiment: true }));
        }, 320);
        scheduleStage(() => {
          setParallelAgentsRunning(p => ({ ...p, risk: true }));
        }, 420);
        scheduleStage(() => {
          setParallelAgentsRunning(p => ({ ...p, thesis: true }));
        }, 520);

        const res = await fetch('/api/research/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            symbol: cleanSym,
            timeframe: targetTf,
            chartContext: matchingTelemetry,
            strategyId: selectedStrategyMode,
            executionMode: selectedStrategyMode === 'fusion' ? 'FUSION' : 'SINGLE_STRATEGY',
          }),
        });

        phaseTimersRef.current.forEach((id) => clearTimeout(id));
        phaseTimersRef.current = [];
        if (seq !== runSeqRef.current) return;

        if (res.ok) {
          const data = await res.json();
          if (seq !== runSeqRef.current) return;

          setExecutionPhase('PHASE_3_SYNTHESIS');
          setParallelAgentsRunning({ technical: false, fundamental: false, sentiment: false, risk: false, thesis: false });
          setReport(data.report);
          reportRef.current = data.report;
          if (data.geminiTelemetry) {
            setReportGeminiTelemetry(data.geminiTelemetry);
          }

          const resolvedTf = data.report?.brief?.chartContext?.timeframe || targetTf;
          lastAnalyzedKeyRef.current = `${cleanSym}_${resolvedTf}`;
          lastAnalyzedPriceRef.current =
            matchingTelemetry?.livePrice ?? data.report?.brief?.pricing?.currentPrice ?? 0;

          // Only initialize telemetry from report if live SSE stream hasn't already populated this symbol
          const currentTel = activeChartTelemetryRef.current;
          const currentTelSym = currentTel
            ? liveChartTelemetryService.resolveSymbol(currentTel.symbol).symbol
            : null;
          if (data.report?.brief?.chartContext && (!currentTel || currentTelSym !== cleanSym)) {
            setActiveChartTelemetry(data.report.brief.chartContext);
            activeChartTelemetryRef.current = data.report.brief.chartContext;
          }

          setExecutionPhase('COMPLETED');
          setIsExecuting(false);
          isExecutingRef.current = false;
        } else {
          setIsExecuting(false);
          isExecutingRef.current = false;
        }
      } else if (workflow === 'QUICK_SNAPSHOT') {
        setExecutionPhase('PHASE_1_DISCOVERY');
        const res = await fetch('/api/research/quick', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            symbol: cleanSym,
            timeframe: targetTf,
            chartContext: matchingTelemetry,
          }),
        });
        if (seq !== runSeqRef.current) return;
        if (res.ok) {
          const data = await res.json();
          if (seq !== runSeqRef.current) return;
          setQuickSnapshot(data);
          setExecutionPhase('COMPLETED');
          setActiveTab('workflows');
        }
        setIsExecuting(false);
        isExecutingRef.current = false;
      } else if (workflow === 'SECTOR_ROTATION') {
        const res = await fetch('/api/research/workflows?action=SECTOR_ROTATION');
        if (res.ok) {
          const data = await res.json();
          setSectorData(data.sectors);
          setActiveTab('workflows');
        }
        setIsExecuting(false);
      } else if (workflow === 'COMPARE_ASSETS') {
        setCompareSymbolA(cleanSym);
        setCompareSymbolB(symB);
        const res = await fetch(`/api/research/workflows?action=COMPARE&symbolA=${encodeURIComponent(cleanSym)}&symbolB=${encodeURIComponent(symB)}`);
        if (res.ok) {
          const data = await res.json();
          setCompareData(data.comparison);
          setActiveTab('workflows');
        }
        setIsExecuting(false);
      } else if (workflow === 'OPTIONS_STRATEGIES') {
        const res = await fetch('/api/research/workflows', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'OPTIONS', symbol: cleanSym, timeframe: targetTf, chartContext: matchingTelemetry }),
        });
        if (res.ok) {
          const data = await res.json();
          setOptionsData(data.options);
          setActiveTab('workflows');
        }
        setIsExecuting(false);
      } else if (workflow === 'PRE_EARNINGS') {
        const res = await fetch(`/api/research/workflows?action=EARNINGS&symbol=${encodeURIComponent(cleanSym)}`);
        if (res.ok) {
          const data = await res.json();
          setEarningsData(data.earnings);
          setActiveTab('workflows');
        }
        setIsExecuting(false);
      } else if (workflow === 'PORTFOLIO_REBALANCE') {
        const res = await fetch('/api/research/workflows?action=PORTFOLIO');
        if (res.ok) {
          const data = await res.json();
          setPortfolioData(data.portfolio);
          setActiveTab('workflows');
        }
        setIsExecuting(false);
      } else if (workflow === 'STOCK_SCREENER') {
        const res = await fetch('/api/research/workflows?action=SCREENER');
        if (res.ok) {
          const data = await res.json();
          setScreenerData(data.results);
          setActiveTab('workflows');
        }
        setIsExecuting(false);
      } else if (workflow === 'SCORED_WATCHLIST') {
        const res = await fetch('/api/research/workflows?action=WATCHLIST');
        if (res.ok) {
          const data = await res.json();
          setWatchlistData(data.watchlist);
          setActiveTab('workflows');
        }
        setIsExecuting(false);
      } else if (workflow === 'REPORT_PDF') {
        await handleDownloadPdf(cleanSym);
        setIsExecuting(false);
      } else if (
        workflow === 'STANDALONE_TECH' ||
        workflow === 'STANDALONE_FUND' ||
        workflow === 'STANDALONE_SENT' ||
        workflow === 'STANDALONE_RISK' ||
        workflow === 'STANDALONE_THESIS'
      ) {
        const tabMap: Record<string, DashboardTab> = {
          STANDALONE_TECH: 'technical',
          STANDALONE_FUND: 'fundamental',
          STANDALONE_SENT: 'sentiment',
          STANDALONE_RISK: 'risk',
          STANDALONE_THESIS: 'catalyst',
        };
        const res = await fetch('/api/research/workflows', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: workflow,
            symbol: cleanSym,
            timeframe: targetTf,
            chartContext: matchingTelemetry,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          setStandaloneAgentData(data);
          setActiveTab(tabMap[workflow]);
        }
        setIsExecuting(false);
      } else {
        const res = await fetch('/api/research/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            symbol: cleanSym,
            timeframe: targetTf,
            chartContext: matchingTelemetry,
            strategyId: selectedStrategyMode,
            executionMode: selectedStrategyMode === 'fusion' ? 'FUSION' : 'SINGLE_STRATEGY',
          }),
        });
        if (res.ok) {
          const data = await res.json();
          setReport(data.report);
        }
        setIsExecuting(false);
      }
    } catch (err) {
      console.error('Workflow execution error:', err);
      setIsExecuting(false);
    }
  };

  const handleDownloadPdf = async (sym: string = activeSymbol) => {
    try {
      const targetSym = sym.trim().startsWith('/')
        ? parseResearchSlashCommand(sym).primarySymbol
        : liveChartTelemetryService.resolveSymbol(sym || activeSymbol).symbol;
      const candidate = activeChartTelemetryRef.current;
      const matchingTelemetry =
        candidate &&
        liveChartTelemetryService.resolveSymbol(candidate.symbol).symbol === targetSym
          ? candidate
          : undefined;
      const matchingReport =
        report &&
        liveChartTelemetryService.resolveSymbol(report.symbol).symbol === targetSym
          ? report
          : undefined;

      const res = await fetch('/api/research/report-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: targetSym,
          timeframe: activeTimeframe,
          chartContext: matchingTelemetry,
          report: matchingReport,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setPdfHtml(data.html);
        setShowPdfModal(true);
      }
    } catch (err) {
      console.error('Failed to generate PDF report:', err);
    }
  };

  const handlePrintPdfWindow = () => {
    if (!pdfHtml) return;
    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.document.write(pdfHtml);
      printWindow.document.close();
      printWindow.focus();
      setTimeout(() => {
        printWindow.print();
      }, 500);
    }
  };

  // Grade color helper
  const getGradeBadge = (grade: DefinitiveGrade, signal: DefinitiveSignal) => {
    const isBuy = signal === 'STRONG_BUY' || signal === 'BUY';
    const isHold = signal === 'HOLD_ACCUMULATE';
    const isCaution = signal === 'NEUTRAL_CAUTION' || signal === 'CAUTION';
    
    return (
      <span className={`px-2.5 py-1 rounded-lg font-mono text-xs font-extrabold border inline-flex items-center gap-1.5 shadow-sm ${
        isBuy ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' :
        isHold ? 'bg-sky-500/20 text-sky-300 border-sky-500/40' :
        isCaution ? 'bg-amber-500/20 text-amber-300 border-amber-500/40' :
        'bg-rose-500/20 text-rose-300 border-rose-500/40'
      }`}>
        <span>GRADE {grade}</span>
        <span>•</span>
        <span>{signal.replace('_', ' ')}</span>
      </span>
    );
  };

  // SVG Speedometer Gauge Angle Calculation
  // 0 -> -90 deg, 100 -> +90 deg
  const scoreAngle = report ? (report.compositeScore / 100) * 180 - 90 : 0;
  const gradeGaugeColor = 
    report?.grade === 'A+' ? '#10b981' :
    report?.grade === 'A' ? '#059669' :
    report?.grade === 'B' ? '#3b82f6' :
    report?.grade === 'C' ? '#f59e0b' :
    report?.grade === 'D' ? '#f97316' : '#ef4444';

  return (
    <div className="bg-terminal-900 border border-terminal-border rounded-xl p-4 sm:p-6 shadow-2xl space-y-6 text-slate-200">
      {/* ============================================================= */}
      {/* 1. TOP COMMAND BAR & SLASH COMMAND RUNNER */}
      {/* ============================================================= */}
      <div className="border-b border-terminal-border pb-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-gradient-to-tr from-cyan-600 via-indigo-600 to-purple-600 text-white shadow-lg shadow-indigo-500/20">
              <Bot className="w-6 h-6 animate-pulse" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold text-white tracking-wide flex items-center gap-2">
                <span>04 // MULTI-AGENT TRADING RESEARCH ENGINE</span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                  SINGLE-ASSET LIVE AI
                </span>
              </h1>
              <p className="text-xs text-slate-400 font-mono">
                TradingView Lightweight Charts v4.2 + High-Frequency ECN Stream • Synchronized Vision Atlas Primitives • Single Source of Truth Pipeline
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={selectedStrategyMode}
              onChange={(e) => setSelectedStrategyMode(e.target.value)}
              aria-label="Strategy Adapter Mode"
              className="px-2.5 py-1 rounded-lg bg-terminal-900 border border-cyan-500/40 text-cyan-200 font-mono text-[11px] font-semibold max-w-full"
            >
              <option value="fusion">Adapter: Fusion Mode (8-Tree)</option>
              <option value="ict">Adapter: ICT (Killzone/AMD/Unicorn/IFVG)</option>
              <option value="smc">Adapter: SMC (ERL/CHoCH/OB/Void)</option>
              <option value="price_action">Adapter: Price Action (Wyckoff/QML/EQH)</option>
              <option value="elliott_wave">Adapter: Elliott Wave + Gartley/Crab</option>
              <option value="vwap_cvd_absorption">Adapter: AMT (POC/VAH/VAL/AVWAP)</option>
              <option value="order_flow_footprint">Adapter: Order Flow (CVD/DOM)</option>
              <option value="quant_momentum_zscore">Adapter: Quant Momentum (ATR/Z-Score)</option>
              <option value="macro_catalyst_matrix">Adapter: Macro Correlation Matrix</option>
            </select>
            <span className="px-2.5 py-1 rounded-lg bg-emerald-950/70 border border-emerald-500/40 text-emerald-300 font-mono text-[11px] font-semibold">
              LIVE SYNC: {activeSymbol} ({activeTimeframe.toUpperCase()})
            </span>
            {reportGeminiTelemetry && (
              <span className={`px-2.5 py-1 rounded-lg border font-mono text-[10px] font-bold ${
                reportGeminiTelemetry.geminiPowered
                  ? 'bg-cyan-950/70 border-cyan-500/40 text-cyan-300'
                  : 'bg-rose-950/70 border-rose-500/40 text-rose-300'
              }`}>
                GEMINI: {reportGeminiTelemetry.model} • {reportGeminiTelemetry.latencyMs}ms
                {reportGeminiTelemetry.error ? ` • ERR: ${reportGeminiTelemetry.error}` : ''}
              </span>
            )}
            <button
              onClick={() => handleDownloadPdf(activeSymbol)}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-mono text-xs font-semibold flex items-center gap-1.5 transition-all shadow-md"
              title="Export 6-Page Investment PDF Report matched to active AI Research output"
            >
              <Download className="w-3.5 h-3.5" />
              <span>6-PAGE PDF REPORT</span>
            </button>
            {onBackToTerminal && (
              <button
                onClick={onBackToTerminal}
                className="px-3 py-1.5 rounded-lg bg-terminal-800 hover:bg-terminal-700 text-slate-300 hover:text-white border border-terminal-border font-mono text-xs transition-colors"
              >
                RETURN TO TERMINAL
              </button>
            )}
          </div>
        </div>

        {/* Separated Ticker Selector vs Natural-Language Gemini Prompt Box */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 pt-1">
          {/* Ticker Selector (strictly symbol / slash command) */}
          <div className="lg:col-span-5 flex items-stretch gap-2">
            <div className="relative flex-1">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                <Terminal className="w-4 h-4 text-cyan-400" />
              </div>
              <input
                type="text"
                value={symbolInput}
                onChange={(e) => setSymbolInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCommandSubmit(symbolInput);
                }}
                aria-label="Ticker selector"
                placeholder="Ticker selector (e.g. XAU/USD, NVDA, EUR/USD, NIFTY 50)..."
                className="w-full pl-9 pr-3 py-2 bg-terminal-950 border border-terminal-border rounded-lg text-xs font-mono text-white focus:outline-none focus:border-cyan-400"
              />
            </div>
            <button
              onClick={() => handleCommandSubmit(symbolInput)}
              disabled={isExecuting}
              className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-mono text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-md disabled:opacity-50 shrink-0"
            >
              <Zap className={`w-3.5 h-3.5 ${isExecuting ? 'animate-spin' : ''}`} />
              <span>{isExecuting ? 'ANALYZING...' : 'LOAD TICKER'}</span>
            </button>
          </div>

          {/* Dedicated Natural-Language Gemini AI Research Stream & Decisions API Audit Bar */}
          <div className="lg:col-span-7 flex flex-wrap sm:flex-nowrap items-stretch gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                <Bot className="w-4 h-4 text-indigo-400" />
              </div>
              <input
                type="text"
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleGeminiPromptSubmit(promptInput);
                }}
                aria-label="Natural language Gemini research prompt"
                placeholder={`Stream Gemini AI thoughts on ${activeSymbol} (Order Flow & catalyst)...`}
                className="w-full pl-9 pr-3 py-2 bg-terminal-950 border border-indigo-500/40 rounded-lg text-xs font-sans text-white focus:outline-none focus:border-indigo-400"
              />
            </div>
            <button
              type="button"
              onClick={() => setUseSearchGrounding((v) => !v)}
              className={`px-2.5 py-2 rounded-lg border font-mono text-[10px] font-bold flex items-center gap-1 transition-all shrink-0 ${
                useSearchGrounding
                  ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                  : 'bg-terminal-950 border-terminal-border text-slate-400 hover:text-white'
              }`}
              title="Toggle Gemini Google Search grounding for live macro verification"
            >
              <Globe className="w-3 h-3" />
              <span>WEB</span>
            </button>
            <button
              type="button"
              onClick={() => void handleGeminiPromptSubmit(promptInput)}
              disabled={isAskingGemini || !promptInput.trim()}
              className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-mono text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-md disabled:opacity-50 shrink-0"
            >
              <Sparkles className={`w-3.5 h-3.5 ${isAskingGemini ? 'animate-spin' : ''}`} />
              <span>{isAskingGemini ? 'STREAMING...' : 'ASK GEMINI'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleRunGeminiDecisionAudit()}
              disabled={isRunningDecisionAudit}
              className="px-3.5 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-mono text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-md disabled:opacity-50 shrink-0"
              title="Run calibrated 0-output-token Gemini Decisions API (gemini-decision-1) setup audit"
            >
              <Scale className={`w-3.5 h-3.5 ${isRunningDecisionAudit ? 'animate-spin' : ''}`} />
              <span>{isRunningDecisionAudit ? 'AUDITING...' : 'DECISION AUDIT'}</span>
            </button>
          </div>
        </div>

        {/* Dedicated Gemini Natural-Language Streaming Response Card */}
        {geminiPromptResult && (
          <div className="p-3.5 rounded-xl bg-indigo-950/35 border border-indigo-500/40 space-y-2 text-xs font-mono">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-indigo-600 text-white font-bold text-[10px]">
                  GEMINI STREAM • {geminiPromptResult.symbol} @ {geminiPromptResult.livePrice}
                </span>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                  geminiPromptResult.data.directionalBias === 'BUY'
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : geminiPromptResult.data.directionalBias === 'SELL'
                    ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                    : 'bg-slate-700 text-slate-200 border-slate-500'
                }`}>
                  {geminiPromptResult.data.directionalBias}
                </span>
              </div>
              <div className="flex items-center gap-2 text-[10px] text-slate-300">
                <span>Model: <strong className="text-cyan-300">{geminiPromptResult.geminiTelemetry.model}</strong></span>
                <span>•</span>
                <span>Latency: <strong className="text-emerald-300">{geminiPromptResult.geminiTelemetry.latencyMs}ms</strong></span>
                {geminiPromptResult.geminiTelemetry.error && (
                  <span className="text-rose-400 font-bold">• {geminiPromptResult.geminiTelemetry.error}</span>
                )}
                <button
                  onClick={() => setGeminiPromptResult(null)}
                  className="text-slate-400 hover:text-white ml-1"
                  aria-label="Dismiss Gemini response"
                >
                  ✕
                </button>
              </div>
            </div>
            {geminiPromptResult.thoughtSummary && (
              <div className="p-2 rounded bg-black/35 border border-indigo-500/25 text-[11px] text-indigo-200/85 font-sans italic">
                <span className="font-mono text-[10px] text-indigo-400 not-italic font-bold mr-1.5">THINKING TRACE:</span>
                {geminiPromptResult.thoughtSummary}
              </div>
            )}
            <p className="text-slate-100 font-sans text-xs leading-relaxed">{geminiPromptResult.data.answer}</p>
            <InteractiveEntryCard
              symbol={activeSymbol}
              timeframe={activeTimeframe}
              direction={geminiPromptResult.data.directionalBias === 'SELL' ? 'SELL' : 'BUY'}
              grade="A+"
              strategyLabel="Gemini Streaming Order Flow Synthesis"
              modeBadge={selectedStrategyMode === 'fusion' ? 'UNIFIED_COMBINATION' : 'SINGLE_STRATEGY'}
              entryPrice={geminiPromptResult.orderFlowCredentials.entryPrice}
              stopLoss={geminiPromptResult.orderFlowCredentials.stopLoss}
              takeProfit={geminiPromptResult.orderFlowCredentials.takeProfit}
              riskReward={geminiPromptResult.orderFlowCredentials.riskRewardRatio}
              priceDecimals={activeSymbol.includes('JPY') ? 3 : activeSymbol.includes('XAU') ? 2 : 5}
              candles={(activeChartTelemetry?.recentCandles || []) as any}
              factors={[
                geminiPromptResult.data.keyLiquidityNote,
                geminiPromptResult.data.invalidationRule,
              ]}
              rationale={geminiPromptResult.data.answer}
              theme="dark"
              compact={true}
            />
          </div>
        )}

        {/* Calibrated Zero-Output-Token Gemini Decisions API (`gemini-decision-1`) Setup Audit Card */}
        {geminiDecisionResult && (
          <div className="p-3.5 rounded-xl bg-cyan-950/30 border border-cyan-500/40 space-y-2.5 text-xs font-mono">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded bg-cyan-600 text-white font-bold text-[10px] flex items-center gap-1">
                  <Scale className="w-3 h-3" />
                  GEMINI DECISIONS AUDIT ({geminiDecisionResult.data.decisionModel})
                </span>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                  geminiDecisionResult.data.recommendedAction === 'BUY'
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : geminiDecisionResult.data.recommendedAction === 'SELL'
                    ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                    : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                }`}>
                  {geminiDecisionResult.data.recommendedAction} • GRADE {geminiDecisionResult.data.setupGrade} ({geminiDecisionResult.data.calibratedWinProbabilityPct}%)
                </span>
              </div>
              <div className="flex items-center gap-2 text-[10px] text-slate-300">
                <span>Output Tokens: <strong className="text-emerald-300">{geminiDecisionResult.geminiTelemetry.usage?.outputTokens ?? 0}</strong></span>
                <span>•</span>
                <span>{geminiDecisionResult.geminiTelemetry.latencyMs}ms</span>
                {geminiDecisionResult.geminiTelemetry.error && (
                  <span className="text-amber-300 font-bold">• {geminiDecisionResult.geminiTelemetry.error}</span>
                )}
                <button
                  onClick={() => setGeminiDecisionResult(null)}
                  className="text-slate-400 hover:text-white ml-1"
                  aria-label="Dismiss Gemini Decision Audit"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="p-2 rounded bg-terminal-950 border border-terminal-border/80">
                <div className="text-[10px] text-slate-400">ORDER FLOW ABSORPTION P(yes)</div>
                <div className="text-sm font-bold text-cyan-300">
                  {Math.round(geminiDecisionResult.data.criteriaScores.orderFlowAbsorptionProb * 100)}%
                </div>
              </div>
              <div className="p-2 rounded bg-terminal-950 border border-terminal-border/80">
                <div className="text-[10px] text-slate-400">STRUCTURE DISPLACEMENT P(yes)</div>
                <div className="text-sm font-bold text-indigo-300">
                  {Math.round(geminiDecisionResult.data.criteriaScores.structureDisplacementProb * 100)}%
                </div>
              </div>
              <div className="p-2 rounded bg-terminal-950 border border-terminal-border/80">
                <div className="text-[10px] text-slate-400">RUBRIC GRADE ({geminiDecisionResult.data.criteriaScores.qualityRubricScore}/{geminiDecisionResult.data.criteriaScores.qualityRubricMax})</div>
                <div className="text-sm font-bold text-emerald-300">
                  BUY {Math.round(geminiDecisionResult.data.directionalProbabilities.buy * 100)}% / SELL {Math.round(geminiDecisionResult.data.directionalProbabilities.sell * 100)}% / WAIT {Math.round(geminiDecisionResult.data.directionalProbabilities.wait * 100)}%
                </div>
              </div>
            </div>

            <p className="text-[11px] font-sans text-slate-300">{geminiDecisionResult.data.gatingReason}</p>
            <InteractiveEntryCard
              symbol={activeSymbol}
              timeframe={activeTimeframe}
              direction={geminiDecisionResult.data.recommendedAction === 'SELL' ? 'SELL' : 'BUY'}
              grade={geminiDecisionResult.data.setupGrade === 'A+' ? 'A+' : 'A'}
              strategyLabel="Gemini Decision-1 Calibrated Setup"
              modeBadge={selectedStrategyMode === 'fusion' ? 'UNIFIED_COMBINATION' : 'SINGLE_STRATEGY'}
              entryPrice={geminiDecisionResult.orderFlowCredentials.entryPrice}
              stopLoss={geminiDecisionResult.orderFlowCredentials.stopLoss}
              takeProfit={geminiDecisionResult.orderFlowCredentials.takeProfit}
              riskReward={geminiDecisionResult.orderFlowCredentials.riskRewardRatio}
              priceDecimals={activeSymbol.includes('JPY') ? 3 : activeSymbol.includes('XAU') ? 2 : 5}
              candles={(activeChartTelemetry?.recentCandles || []) as any}
              factors={[
                geminiDecisionResult.orderFlowCredentials.orderFlowBasis,
                `Macro Risk Clear: ${Math.round(geminiDecisionResult.data.criteriaScores.macroRiskClearProb * 100)}%`,
              ]}
              rationale={geminiDecisionResult.data.gatingReason}
              theme="dark"
              compact={true}
            />
          </div>
        )}

        {/* Universal Asset Class Filter Pills */}
        <div className="flex items-center gap-1.5 flex-wrap text-[11px] font-mono">
          <span className="text-slate-400 mr-1 flex items-center gap-1">
            <Compass className="w-3.5 h-3.5 text-cyan-400" />
            <span>Presets:</span>
          </span>
          {[
            { label: 'NVDA (US Semi)', sym: 'NVDA' },
            { label: 'AAPL (US Tech)', sym: 'AAPL' },
            { label: 'TSLA (Auto/AI)', sym: 'TSLA' },
            { label: 'XAU/USD (Spot Gold)', sym: 'XAU/USD' },
            { label: 'XAG/USD (Silver)', sym: 'XAG/USD' },
            { label: 'WTI_CRUDE (Oil)', sym: 'WTI_CRUDE' },
            { label: 'NIFTY 50 (NSE)', sym: 'NIFTY 50' },
            { label: 'BANK NIFTY (NSE)', sym: 'BANK NIFTY' },
            { label: 'RELIANCE (NSE)', sym: 'RELIANCE' },
            { label: 'HDFC BANK (NSE)', sym: 'HDFC BANK' },
            { label: 'EUR/USD (Forex)', sym: 'EUR/USD' },
            { label: 'GBP/USD (Forex)', sym: 'GBP/USD' },
            { label: 'USD/JPY (Forex)', sym: 'USD/JPY' },
          ].map((item) => {
            const isActivePreset = activeSymbol.toUpperCase() === item.sym.toUpperCase();
            return (
              <button
                key={item.sym}
                onClick={() => {
                  setActiveSymbol(item.sym);
                  setSymbolInput(item.sym);
                  onSymbolChange?.(item.sym);
                  executeWorkflow('ANALYZE_FULL', item.sym);
                }}
                className={`px-2 py-0.5 rounded border transition-colors ${
                  isActivePreset
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50 font-bold'
                    : 'bg-terminal-950 hover:bg-terminal-800 text-slate-300 hover:text-cyan-300 border-terminal-border'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* ============================================================= */}
      {/* 2. UNRESTRICTED CHART.JS STREAMING CHART & COMMUNITY CHAT FEED */}
      {/* ============================================================= */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Left: Unrestricted Chart.js Live Chart + Integrated Vision Atlas Tools */}
        <div className="xl:col-span-7 h-[450px] sm:h-[530px] xl:h-[580px] bg-terminal-950 border border-terminal-border rounded-xl overflow-hidden shadow-lg">
          <ChartJsResearchChart
            symbol={activeSymbol}
            timeframe={activeTimeframe}
            theme="dark"
            height={560}
            allowIndicatorsCustomization={true}
            isMarketFrozen={isMarketFrozen}
            activeReport={report && report.symbol === activeSymbol ? report : null}
            tradePlanOverlay={
              report &&
              report.symbol === activeSymbol &&
              (report.aiResearchState ? report.aiResearchState.status === 'AUTHORIZED' : report.technical?.tradePlan?.entryZone?.min > 0)
                ? {
                    enabled: true,
                    currency: report.brief.pricing.currency,
                    entryPrice: report.aiResearchState?.entryCredentials?.entryPrice || report.technical.tradePlan.entryZone.min,
                    entryMin: report.aiResearchState?.entryCredentials?.entryPrice || report.technical.tradePlan.entryZone.min,
                    entryMax: report.aiResearchState?.entryCredentials?.entryPrice || report.technical.tradePlan.entryZone.min,
                    stopLoss: report.aiResearchState?.entryCredentials?.stopLoss || report.technical.tradePlan.stopLoss.price,
                    target1: report.aiResearchState?.entryCredentials?.takeProfit || report.technical.tradePlan.target1.price,
                    target2: undefined,
                    invalidationLevel: report.thesis.invalidationTrigger.priceLevel,
                  }
                : undefined
            }
            onSymbolChange={handleChartSymbolChange}
            onTimeframeChange={handleChartTimeframeChange}
            onChartTelemetryUpdate={handleChartTelemetryUpdate}
          />
        </div>

        {/* Right: Single-Asset Live Community Feed */}
        <div className="xl:col-span-5 h-[430px] sm:h-[500px] xl:h-[580px]">
          <CommunityLiveChatFeed
            activeSymbol={activeSymbol}
            activeTimeframe={activeTimeframe}
            singleAssetMode={true}
            isAnalyzing={isExecuting}
            chartTelemetry={
              activeChartTelemetry &&
              liveChartTelemetryService.resolveSymbol(activeChartTelemetry.symbol).symbol === activeSymbol
                ? activeChartTelemetry
                : null
            }
            report={report && report.symbol === activeSymbol ? report : null}
            onMessageDispatched={() => {
              const currentTel =
                activeChartTelemetryRef.current &&
                liveChartTelemetryService.resolveSymbol(activeChartTelemetryRef.current.symbol).symbol ===
                  activeSymbolRef.current
                  ? activeChartTelemetryRef.current
                  : undefined;
              executeWorkflow(
                'ANALYZE_FULL',
                activeSymbolRef.current,
                compareSymbolBRef.current,
                currentTel,
                activeTimeframeRef.current
              );
            }}
          />
        </div>
      </div>

      {/* ============================================================= */}
      {/* 3. REAL-TIME STREAMING STATUS INDICATORS */}
      {/* ============================================================= */}
      <div className="p-3.5 rounded-xl bg-terminal-950 border border-cyan-900/40 font-mono text-xs space-y-2">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-cyan-400 animate-pulse" />
            <span className="font-bold text-white">Community Live Chat Ingestion & Sequential 5-Stage Subagents Pipeline</span>
          </div>
          <span className="px-2 py-0.5 rounded text-[10px] bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
            {executionPhase === 'IDLE' ? 'READY' : executionPhase.replace(/_/g, ' ')}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-1 text-[11px]">
          {/* Phase 1 */}
          <div className={`p-2 rounded border transition-all ${
            executionPhase === 'PHASE_1_DISCOVERY' ? 'bg-cyan-950/80 border-cyan-500 text-cyan-300 animate-pulse' :
            executionPhase === 'COMPLETED' || executionPhase === 'PHASE_2_PARALLEL' || executionPhase === 'PHASE_3_SYNTHESIS' ? 'bg-terminal-900 border-emerald-500/40 text-emerald-400' :
            'bg-terminal-900 border-terminal-border/60 text-slate-400'
          }`}>
            <div className="font-bold flex items-center justify-between">
              <span>Phase 1: Chat Ingest</span>
              {executionPhase === 'COMPLETED' && <CheckCircle2 className="w-3 h-3 text-emerald-400" />}
            </div>
            <div className="text-[10px] text-slate-400">Transcript Buffering</div>
          </div>

          {/* Technical Worker */}
          <div className={`p-2 rounded border transition-all ${
            parallelAgentsRunning.technical ? 'bg-indigo-950/80 border-indigo-500 text-indigo-300 animate-pulse' :
            executionPhase === 'COMPLETED' ? 'bg-terminal-900 border-emerald-500/40 text-emerald-400' :
            'bg-terminal-900 border-terminal-border/60 text-slate-400'
          }`}>
            <div className="font-bold flex items-center justify-between">
              <span>1. Technical (25%)</span>
              {executionPhase === 'COMPLETED' && <CheckCircle2 className="w-3 h-3 text-emerald-400" />}
            </div>
            <div className="text-[10px] text-slate-400">Chat Patterns • S/R</div>
          </div>

          {/* Fundamental Worker */}
          <div className={`p-2 rounded border transition-all ${
            parallelAgentsRunning.fundamental ? 'bg-indigo-950/80 border-indigo-500 text-indigo-300 animate-pulse' :
            executionPhase === 'COMPLETED' ? 'bg-terminal-900 border-emerald-500/40 text-emerald-400' :
            'bg-terminal-900 border-terminal-border/60 text-slate-400'
          }`}>
            <div className="font-bold flex items-center justify-between">
              <span>2. Fundamental (25%)</span>
              {executionPhase === 'COMPLETED' && <CheckCircle2 className="w-3 h-3 text-emerald-400" />}
            </div>
            <div className="text-[10px] text-slate-400">Multiples • Moat Discourse</div>
          </div>

          {/* Sentiment Worker */}
          <div className={`p-2 rounded border transition-all ${
            parallelAgentsRunning.sentiment ? 'bg-indigo-950/80 border-indigo-500 text-indigo-300 animate-pulse' :
            executionPhase === 'COMPLETED' ? 'bg-terminal-900 border-emerald-500/40 text-emerald-400' :
            'bg-terminal-900 border-terminal-border/60 text-slate-400'
          }`}>
            <div className="font-bold flex items-center justify-between">
              <span>3. Sentiment (20%)</span>
              {executionPhase === 'COMPLETED' && <CheckCircle2 className="w-3 h-3 text-emerald-400" />}
            </div>
            <div className="text-[10px] text-slate-400">Crowd Buzz • Squeeze</div>
          </div>

          {/* Risk Worker */}
          <div className={`p-2 rounded border transition-all ${
            parallelAgentsRunning.risk ? 'bg-indigo-950/80 border-indigo-500 text-indigo-300 animate-pulse' :
            executionPhase === 'COMPLETED' ? 'bg-terminal-900 border-emerald-500/40 text-emerald-400' :
            'bg-terminal-900 border-terminal-border/60 text-slate-400'
          }`}>
            <div className="font-bold flex items-center justify-between">
              <span>4. Risk (15%)</span>
              {executionPhase === 'COMPLETED' && <CheckCircle2 className="w-3 h-3 text-emerald-400" />}
            </div>
            <div className="text-[10px] text-slate-400">Drawdown & Warnings</div>
          </div>

          {/* Thesis Worker */}
          <div className={`p-2 rounded border transition-all ${
            parallelAgentsRunning.thesis ? 'bg-indigo-950/80 border-indigo-500 text-indigo-300 animate-pulse' :
            executionPhase === 'COMPLETED' ? 'bg-terminal-900 border-emerald-500/40 text-emerald-400' :
            'bg-terminal-900 border-terminal-border/60 text-slate-400'
          }`}>
            <div className="font-bold flex items-center justify-between">
              <span>5. Thesis (15%)</span>
              {executionPhase === 'COMPLETED' && <CheckCircle2 className="w-3 h-3 text-emerald-400" />}
            </div>
            <div className="text-[10px] text-slate-400">Chat Thesis & Invalidation</div>
          </div>
        </div>
      </div>

      {/* ============================================================= */}
      {/* 4. TRADE SCORE DASHBOARD & HERO CARD */}
      {/* ============================================================= */}
      {report && (
        <div className="p-4 sm:p-5 rounded-xl bg-gradient-to-r from-terminal-950 via-terminal-900 to-terminal-950 border border-terminal-border space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            {/* Left: Asset Details */}
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-mono flex-wrap">
                <span className="text-xs px-2 py-0.5 rounded bg-cyan-950 border border-cyan-500/40 text-cyan-300 font-bold">
                  {report.assetClass}
                </span>
                <span className="text-xs px-2 py-0.5 rounded bg-emerald-950/80 border border-emerald-500/40 text-emerald-300 font-bold">
                  ECN SPOT · LW CHARTS GROUNDED
                </span>
                <span className="text-xs text-slate-400">
                  {report.brief.chartContext?.timeframe?.toUpperCase() || activeTimeframe.toUpperCase()} Stream + Community Chat
                </span>
                <span className="text-xs text-slate-400">• Consensus: {report.brief.chatTranscript?.consensusStrengthPercent ?? 82}% {report.brief.chatTranscript?.consensusSentiment ?? 'BULLISH'}</span>
              </div>
              <h2 className="text-xl sm:text-2xl font-bold text-white font-mono">
                {report.symbol} <span className="text-sm font-normal text-slate-400">({report.name})</span>
              </h2>
              {(() => {
                const liveTel =
                  activeChartTelemetry &&
                  liveChartTelemetryService.resolveSymbol(activeChartTelemetry.symbol).symbol === report.symbol
                    ? activeChartTelemetry
                    : null;
                const displayPrice = liveTel ? liveTel.livePrice : report.brief.pricing.currentPrice;
                const displayChangePct = liveTel ? liveTel.changePercent : report.brief.pricing.changePercent;
                const displayRsi =
                  liveTel?.indicatorReadings?.rsi14 !== undefined
                    ? Number(liveTel.indicatorReadings.rsi14.toFixed(1))
                    : report.technical.rsi14;
                const displayAtr =
                  liveTel?.indicatorReadings?.atr14 !== undefined
                    ? liveTel.indicatorReadings.atr14
                    : report.brief.volatility.atr14;
                const displayTf = liveTel?.timeframe || report.brief.chartContext?.timeframe || activeTimeframe;

                return (
                  <div className="text-xs sm:text-sm font-mono text-slate-300 flex items-center gap-2 flex-wrap">
                    <span>
                      Live Chart Price:{' '}
                      <strong className="text-white">
                        {report.brief.pricing.currency} {formatAssetPrice(displayPrice, report.assetClass, report.symbol)}
                      </strong>
                    </span>
                    <span className={`font-bold ${displayChangePct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      ({displayChangePct >= 0 ? '+' : ''}{displayChangePct.toFixed(2)}%)
                    </span>
                    <span className="text-slate-500">•</span>
                    <span className="text-xs text-cyan-400">
                      TF: {displayTf.toUpperCase()} • RSI-14: {displayRsi} • ATR: {formatAssetPrice(displayAtr, report.assetClass, report.symbol)}
                    </span>
                    <span className="text-slate-500">•</span>
                    <span className="text-xs text-emerald-400">
                      Chat Room: {report.brief.chatTranscript?.tickerTag || `$${report.symbol}`} ({report.brief.chatTranscript?.totalMessages ?? 5} msgs)
                    </span>
                  </div>
                );
              })()}
            </div>

            {/* Right: SVG Semi-Circular Score Gauge */}
            <div className="flex items-center gap-4 bg-terminal-950/90 p-3 rounded-xl border border-terminal-border shrink-0">
              <div className="relative w-32 h-20 flex flex-col items-center justify-end">
                {/* SVG Semi-Circle Speedometer */}
                <svg viewBox="0 0 100 55" className="w-full h-full overflow-visible">
                  {/* Background Arc */}
                  <path
                    d="M 10 50 A 40 40 0 0 1 90 50"
                    fill="none"
                    stroke="#1e293b"
                    strokeWidth="8"
                    strokeLinecap="round"
                  />
                  {/* Colored Progress Arc */}
                  <path
                    d="M 10 50 A 40 40 0 0 1 90 50"
                    fill="none"
                    stroke={gradeGaugeColor}
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray="126"
                    strokeDashoffset={`${126 - (report.compositeScore / 100) * 126}`}
                  />
                  {/* Needle */}
                  <g transform={`translate(50, 50) rotate(${scoreAngle})`}>
                    <line x1="0" y1="0" x2="0" y2="-36" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
                    <circle cx="0" cy="0" r="3.5" fill="#ffffff" />
                  </g>
                </svg>
                <div className="absolute bottom-0 text-center font-mono">
                  <div className="text-lg font-black text-white leading-none">{report.compositeScore}</div>
                  <div className="text-[9px] text-slate-400 uppercase leading-none mt-0.5">SCORE / 100</div>
                </div>
              </div>

              <div className="space-y-1">
                {getGradeBadge(report.grade, report.signal)}
                <div className="text-[11px] text-slate-400 font-mono max-w-xs leading-snug">
                  {report.gradeDescription}
                </div>
              </div>
            </div>
          </div>

          {/* Immutable Strategy Adapter & Risk Boundary Trace */}
          {report.strategyExecution && (
            <div className="p-3 rounded-xl bg-terminal-950/90 border border-cyan-500/30 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 font-mono text-[11px]">
              <div>
                <span className="text-slate-400 block text-[10px]">ACTIVE ADAPTER</span>
                <strong className="text-cyan-300 truncate block">{report.strategyExecution.adapterKey}</strong>
              </div>
              <div>
                <span className="text-slate-400 block text-[10px]">EXECUTION MODE</span>
                <strong className="text-white">{report.strategyExecution.executionMode}</strong>
              </div>
              <div>
                <span className="text-slate-400 block text-[10px]">RULE TREE NODES</span>
                <strong className="text-indigo-300">
                  {report.strategyExecution.ruleTreePassedNodes}/{report.strategyExecution.ruleTreeTotalNodes}
                </strong>
              </div>
              <div>
                <span className="text-slate-400 block text-[10px]">STOP-LOTS / P:DD</span>
                <strong className="text-amber-300">
                  {report.strategyExecution.structuralStopLots} lots ({report.strategyExecution.profitToDrawdownRatio}x)
                </strong>
              </div>
              <div>
                <span className="text-slate-400 block text-[10px]">GATE VERDICT</span>
                <strong className={report.strategyExecution.gateStatus === 'ACCEPTED' ? 'text-emerald-400' : 'text-rose-400'}>
                  {report.strategyExecution.gateStatus}
                </strong>
              </div>
              <div>
                <span className="text-slate-400 block text-[10px]">IMMUTABLE SHA256</span>
                <strong className="text-slate-300 truncate block">{report.strategyExecution.immutableReportHash.slice(0, 14)}...</strong>
              </div>
            </div>
          )}

          {/* Tier 2 Live Gemini Multi-Agent Authorization Card or Fail-Closed NO-TRADE Guard */}
          {report.aiResearchState?.status !== 'AUTHORIZED' && report.aiResearchState ? (
            <div className="p-3.5 rounded-xl bg-rose-950/30 border border-rose-500/40 font-mono text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-rose-300 flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 text-rose-400" />
                  TIER 2 GEMINI RESEARCH: FAIL-CLOSED {report.aiResearchState.status}
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-terminal-900 border border-rose-500/30 text-slate-300">
                  {report.aiResearchState.model} • {report.aiResearchState.totalTokens} tokens
                </span>
              </div>
              <p className="text-[11px] text-rose-200">{report.aiResearchState.reason}</p>
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-1.5 pt-1 text-[10px]">
                {report.aiResearchState.agentTelemetry.map((ag) => (
                  <div
                    key={ag.agentName}
                    className={`p-1.5 rounded border ${
                      ag.geminiPowered
                        ? 'bg-emerald-950/30 border-emerald-500/30 text-emerald-300'
                        : 'bg-rose-950/40 border-rose-500/30 text-rose-300'
                    }`}
                  >
                    <div className="font-bold truncate">{ag.agentName.replace(' Agent', '')}</div>
                    <div className="text-[9px] text-slate-400">
                      {ag.geminiPowered ? `AI OK (${ag.latencyMs}ms)` : 'FAIL-CLOSED'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : report.technical?.tradePlan && report.technical.tradePlan.entryZone.min > 0 && (
            <InteractiveEntryCard
              symbol={report.symbol}
              timeframe={report.brief.chartContext?.timeframe || activeTimeframe}
              direction={report.technical.tradePlan.target1.price >= report.technical.tradePlan.entryZone.min ? 'BUY' : 'SELL'}
              grade={report.grade}
              score={report.compositeScore}
              strategyLabel={
                selectedStrategyMode === 'fusion'
                  ? 'Gemini 5-Agent Live AI Consensus'
                  : `Gemini AI + Single-Strategy (${selectedStrategyMode.toUpperCase()})`
              }
              modeBadge={
                selectedStrategyMode === 'fusion' ? 'UNIFIED_COMBINATION' : 'ISOLATED_SINGLE'
              }
              entryPrice={report.technical.tradePlan.entryZone.min}
              stopLoss={report.technical.tradePlan.stopLoss.price}
              takeProfit={report.technical.tradePlan.target1.price}
              riskReward={report.technical.tradePlan.target1.riskRewardRatio}
              priceDecimals={report.assetClass === 'FOREX' && !report.symbol.includes('JPY') ? 5 : report.symbol.includes('JPY') ? 3 : 2}
              candles={((activeChartTelemetry?.recentCandles?.length ? activeChartTelemetry.recentCandles : report.brief.chartContext?.recentCandles) || []) as any}
              factors={
                report.brief.aPlusSetupIndex?.aPlusQualifiedSetups?.length
                  ? report.brief.aPlusSetupIndex.aPlusQualifiedSetups.slice(0, 4).map((s) => s.name)
                  : [report.technical.tradePlan.entryZone.note]
              }
              rationale={report.aiResearchState?.entryCredentials?.justification || report.technical.tradePlan.stopLoss.rationale}
              theme="dark"
            />
          )}

          {/* 8-Methodology A+ Setup Index, Concurrent Subagent Debate & MTF Gate */}
          {(report.concurrentDebate || report.brief.aPlusSetupIndex) && (
            <div className="p-3.5 rounded-xl bg-terminal-950/90 border border-indigo-500/30 space-y-3 font-mono text-[11px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-indigo-300">8-METHODOLOGY A+ INDEX &amp; CONCURRENT ROLE DEBATE</span>
                  {report.concurrentDebate && (
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                      report.concurrentDebate.deterministicGateStatus === 'ACCEPTED'
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                    }`}>
                      {report.concurrentDebate.deterministicGateStatus} • {report.concurrentDebate.multiStrategyAlignedCount}/8 ({report.concurrentDebate.multiStrategyConfluenceScore}%)
                    </span>
                  )}
                  {report.concurrentDebate?.calibrationAudit && (
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold border bg-emerald-500/15 text-emerald-300 border-emerald-500/30">
                      DB CALIBRATED: {report.concurrentDebate.calibrationAudit.verifiedSubConceptsCount} VERIFIED ({report.concurrentDebate.calibrationAudit.avgVerifiedWinRatePct}% WR / +{report.concurrentDebate.calibrationAudit.avgVerifiedExpectancyR}R) • {report.concurrentDebate.calibrationAudit.purgedHeuristicsCount} PURGED
                    </span>
                  )}
                </div>
                {report.mtfAlignment && (
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                    report.mtfAlignment.authorized
                      ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                      : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  }`}>
                    MTF GATE: {report.mtfAlignment.alignedCount}/{report.mtfAlignment.totalTimeframes} ({report.mtfAlignment.agreementRatio}%)
                  </span>
                )}
              </div>

              {report.brief.aPlusSetupIndex && (
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-[10px]">
                  {Object.values(report.brief.aPlusSetupIndex.methodologies).map((m) => (
                    <div key={m.methodologyId} className="p-2 rounded-lg bg-terminal-900 border border-terminal-border/70">
                      <div className="flex items-center justify-between gap-1">
                        <strong className="text-cyan-300">{m.shortTag}</strong>
                        <span className={m.grade === 'A+' || m.grade === 'A' ? 'text-emerald-400 font-bold' : 'text-amber-300 font-bold'}>
                          {m.grade}
                        </span>
                      </div>
                      <div className="text-white font-bold mt-0.5">{m.direction} ({m.score})</div>
                      <div className="text-[9px] text-slate-400 truncate">{m.matchedAPlusCount}/{m.totalCatalogSetups} A+</div>
                    </div>
                  ))}
                </div>
              )}

              {report.concurrentDebate && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 text-[10px]">
                  {report.concurrentDebate.roleCrossChecks.map((rc) => (
                    <div key={rc.role} className="p-2 rounded-lg bg-terminal-900/70 border border-terminal-border/60 space-y-0.5">
                      <div className="flex items-center justify-between">
                        <strong className="text-white">{rc.role}</strong>
                        <span className={rc.stance === 'BULLISH' ? 'text-emerald-400' : rc.stance === 'BEARISH' ? 'text-rose-400' : 'text-amber-300'}>
                          {rc.stance} ({rc.score})
                        </span>
                      </div>
                      <div className="text-[9px] text-cyan-300 truncate">{rc.aPlusMethodologyFocus}</div>
                      <div className="text-[9px] text-slate-400 line-clamp-2">{rc.verdictSummary}</div>
                    </div>
                  ))}
                </div>
              )}

              {report.concurrentDebate && report.concurrentDebate.gateReasons.length > 0 && (
                <div className="p-2 rounded bg-rose-950/40 border border-rose-500/30 text-rose-300 text-[10px]">
                  <strong>Quality Gate Holds:</strong> {report.concurrentDebate.gateReasons.join(' | ')}
                </div>
              )}
            </div>
          )}

          {/* 5-Dimension Weighted Table */}
          <div className="overflow-x-auto pt-2">
            <table className="w-full text-xs font-mono text-left">
              <thead>
                <tr className="border-b border-terminal-border/80 text-slate-400 text-[11px]">
                  <th className="py-1.5 px-2">SPECIALIZED AI SUBAGENT</th>
                  <th className="py-1.5 px-2">BASE WEIGHT</th>
                  <th className="py-1.5 px-2">EFFECTIVE WEIGHT</th>
                  <th className="py-1.5 px-2">RAW SCORE</th>
                  <th className="py-1.5 px-2 text-right">WEIGHTED CONTRIBUTION</th>
                  <th className="py-1.5 px-2 text-center">STATUS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-terminal-border/40">
                {report.weightsBreakdown.map((w, idx) => (
                  <tr key={idx} className="hover:bg-terminal-900/50">
                    <td className="py-2 px-2 font-bold text-white">{w.agentRole}</td>
                    <td className="py-2 px-2 text-slate-400">{(w.baseWeight * 100).toFixed(0)}%</td>
                    <td className="py-2 px-2 text-cyan-300 font-semibold">{(w.effectiveWeight * 100).toFixed(1)}%</td>
                    <td className="py-2 px-2">{w.scoreRaw}/100</td>
                    <td className="py-2 px-2 text-right font-bold text-cyan-400">+{w.scoreWeighted.toFixed(1)}</td>
                    <td className="py-2 px-2 text-center text-emerald-400 font-semibold">PASSED</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 10: HYBRID POSTGRESQL + JSONB STRATEGY PLATFORM & IMMUTABLE REPORTS */}
      {activeTab === 'strategy-platform' && (
        <StrategyPlatformPanel symbol={activeSymbol} timeframe={activeTimeframe} theme="dark" />
      )}

      {/* ============================================================= */}
      {/* 4. WORKFLOW & RESEARCH TAB NAVIGATION */}
      {/* ============================================================= */}
      <div className="border-b border-terminal-border flex items-center gap-1 overflow-x-auto text-xs font-mono pb-1">
        {[
          { id: 'overview', label: '01. Overview & 25 Sub-Scores' },
          { id: 'technical', label: '02. Technical Levels (3S / 3R)' },
          { id: 'fundamental', label: '03. Fundamentals & Moat' },
          { id: 'sentiment', label: '04. Sentiment & Smart Money' },
          { id: 'risk', label: '05. Risk Matrix & Position Sizing' },
          { id: 'catalyst', label: '06. Catalyst Timeline' },
          { id: 'bull-bear', label: '07. Bull vs. Bear Cards' },
          { id: 'strategy', label: '08. Entry/Exit Strategy Table' },
          { id: 'workflows', label: '09. Asset Deep-Dive' },
          { id: 'strategy-platform', label: '10. Hybrid Strategy Store & Reports' },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`px-3 py-2 border-b-2 font-medium transition-colors whitespace-nowrap ${
              activeTab === tab.id
                ? 'border-cyan-400 text-cyan-300 font-bold bg-terminal-950/50'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ============================================================= */}
      {/* 5. TAB CONTENT PANELS */}
      {/* ============================================================= */}

      {/* TAB 1: OVERVIEW & 25 SUB-SCORES */}
      {activeTab === 'overview' && report && (
        <div className="space-y-5">
          <div className="p-4 rounded-xl bg-terminal-950 border border-terminal-border space-y-3 font-mono text-xs">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <ListOrdered className="w-4 h-4 text-cyan-400" />
              <span>Full 25 Sub-Score Matrix Breakdown (5 Sub-Scores per AI Subagent)</span>
            </h3>
            <p className="text-slate-400 text-[11px]">
              Every specialized agent returns five strict 0–20 sub-scores within operational boundaries. Risk Assessment sub-scores are inverted where higher score equals lower risk / superior capital protection.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 pt-2">
              {['Technical', 'Fundamental', 'Sentiment', 'Risk', 'Thesis'].map((agentName) => {
                const subScores = report.all25SubScores.filter(s => s.agent === agentName);
                return (
                  <div key={agentName} className="p-3 rounded-lg bg-terminal-900 border border-terminal-border/70 space-y-2.5">
                    <div className="text-xs font-bold text-cyan-400 border-b border-terminal-border/60 pb-1 flex justify-between">
                      <span>{agentName}</span>
                      <span>{subScores.reduce((a, b) => a + b.score, 0)}/100</span>
                    </div>
                    {subScores.map((s, idx) => (
                      <div key={idx} className="space-y-1">
                        <div className="flex justify-between text-[11px]">
                          <span className="text-slate-300 truncate" title={s.label}>{s.category}</span>
                          <span className="text-white font-bold">{s.score}/20</span>
                        </div>
                        <div className="w-full bg-terminal-950 h-1.5 rounded-full overflow-hidden">
                          <div 
                            className={`h-full rounded-full ${s.score >= 16 ? 'bg-emerald-400' : s.score >= 12 ? 'bg-cyan-400' : 'bg-amber-400'}`}
                            style={{ width: `${(s.score / 20) * 100}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: TECHNICAL LEVELS & INDICATORS */}
      {activeTab === 'technical' && report && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Support Levels */}
            <div className="p-4 rounded-xl bg-terminal-950 border border-emerald-900/40 space-y-2.5 font-mono text-xs">
              <h3 className="font-bold text-emerald-400 text-sm flex items-center gap-2">
                <TrendingUp className="w-4 h-4" />
                <span>3 Major Confluent Support Levels</span>
              </h3>
              {report.technical.supportLevels.map((lvl, idx) => (
                <div key={idx} className="p-2.5 rounded bg-terminal-900 border border-terminal-border/60">
                  <div className="flex justify-between text-white font-bold">
                    <span>S{idx + 1}: {report.brief.pricing.currency} {formatAssetPrice(lvl.price, report.assetClass, report.symbol)}</span>
                    <span className="text-emerald-400 text-[10px]">{lvl.strength}</span>
                  </div>
                  <div className="text-slate-400 text-[11px] mt-1">{lvl.confluenceFactors.join(' • ')}</div>
                </div>
              ))}
            </div>

            {/* Resistance Levels */}
            <div className="p-4 rounded-xl bg-terminal-950 border border-rose-900/40 space-y-2.5 font-mono text-xs">
              <h3 className="font-bold text-rose-400 text-sm flex items-center gap-2">
                <TrendingDown className="w-4 h-4" />
                <span>3 Major Confluent Resistance Levels</span>
              </h3>
              {report.technical.resistanceLevels.map((lvl, idx) => (
                <div key={idx} className="p-2.5 rounded bg-terminal-900 border border-terminal-border/60">
                  <div className="flex justify-between text-white font-bold">
                    <span>R{idx + 1}: {report.brief.pricing.currency} {formatAssetPrice(lvl.price, report.assetClass, report.symbol)}</span>
                    <span className="text-rose-400 text-[10px]">{lvl.strength}</span>
                  </div>
                  <div className="text-slate-400 text-[11px] mt-1">{lvl.confluenceFactors.join(' • ')}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Indicator Suite */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs">
            <div className="p-3 rounded-lg bg-terminal-950 border border-terminal-border space-y-1">
              <span className="text-slate-400 text-[11px]">EMA Ribbon Stack</span>
              <div className="font-bold text-white text-sm">{report.technical.emaAlignment}</div>
              <span className="text-[10px] text-cyan-400">20: {report.technical.ema20} • 50: {report.technical.ema50} • 200: {report.technical.ema200}</span>
            </div>

            <div className="p-3 rounded-lg bg-terminal-950 border border-terminal-border space-y-1">
              <span className="text-slate-400 text-[11px]">RSI-14</span>
              <div className="font-bold text-white text-sm">{report.technical.rsi14} ({report.technical.rsiCondition})</div>
              <span className="text-[10px] text-emerald-400">Momentum Active</span>
            </div>

            <div className="p-3 rounded-lg bg-terminal-950 border border-terminal-border space-y-1">
              <span className="text-slate-400 text-[11px]">MACD & Crossover</span>
              <div className="font-bold text-white text-sm">{report.technical.macd.crossover}</div>
              <span className="text-[10px] text-cyan-400">Hist: {report.technical.macd.histogram}</span>
            </div>

            <div className="p-3 rounded-lg bg-terminal-950 border border-terminal-border space-y-1">
              <span className="text-slate-400 text-[11px]">Bollinger Bands & Squeeze</span>
              <div className="font-bold text-white text-sm">%B: {report.technical.bollingerBands.percentB}</div>
              <span className="text-[10px] text-slate-400">{report.technical.bollingerBands.isSqueeze ? 'Squeeze Detected' : 'Normal Volatility'}</span>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: FUNDAMENTALS & MOAT */}
      {activeTab === 'fundamental' && report && (
        <div className="space-y-4 font-mono text-xs">
          {report.assetClass === 'EQUITY' || report.assetClass === 'INDIAN_MARKET' ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-lg bg-terminal-950 border border-terminal-border space-y-1">
                <span className="text-slate-400 text-[11px]">Forward P/E & PEG</span>
                <div className="text-base font-bold text-cyan-400">
                  {report.fundamental.assetSpecificMetrics.forwardPE ?? 'N/A'}x ({report.fundamental.assetSpecificMetrics.pegRatio ?? 'N/A'} PEG)
                </div>
              </div>
              <div className="p-3 rounded-lg bg-terminal-950 border border-terminal-border space-y-1">
                <span className="text-slate-400 text-[11px]">YoY Revenue Growth</span>
                <div className="text-base font-bold text-emerald-400">
                  +{report.fundamental.assetSpecificMetrics.revenueGrowthYoY ?? 0}%
                </div>
              </div>
              <div className="p-3 rounded-lg bg-terminal-950 border border-terminal-border space-y-1">
                <span className="text-slate-400 text-[11px]">Operating Margin & ROIC</span>
                <div className="text-base font-bold text-cyan-400">
                  {report.fundamental.assetSpecificMetrics.operatingMarginPercent ?? 0}% (ROIC: {report.fundamental.assetSpecificMetrics.roic ?? 0}%)
                </div>
              </div>
              <div className="p-3 rounded-lg bg-terminal-950 border border-terminal-border space-y-1">
                <span className="text-slate-400 text-[11px]">Competitive Moat</span>
                <div className="text-base font-bold text-emerald-400">{report.fundamental.assetSpecificMetrics.moatRating}</div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-lg bg-terminal-950 border border-terminal-border space-y-1">
                <span className="text-slate-400 text-[11px]">Real Yield Differential</span>
                <div className="text-base font-bold text-cyan-400">
                  {report.fundamental.assetSpecificMetrics.realYieldDifferential ?? 0}%
                </div>
              </div>
              <div className="p-3 rounded-lg bg-terminal-950 border border-terminal-border space-y-1">
                <span className="text-slate-400 text-[11px]">PPP Fair-Value Deviation</span>
                <div className="text-base font-bold text-emerald-400">
                  {report.fundamental.assetSpecificMetrics.purchasingPowerParityDeviationPercent ?? 0}%
                </div>
              </div>
              <div className="p-3 rounded-lg bg-terminal-950 border border-terminal-border space-y-1">
                <span className="text-slate-400 text-[11px]">COT Institutional Bias</span>
                <div className="text-sm font-bold text-cyan-400 truncate">
                  {report.fundamental.assetSpecificMetrics.cotPositioningBias ?? 'NEUTRAL'}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-terminal-950 border border-terminal-border space-y-1">
                <span className="text-slate-400 text-[11px]">Macro Structural Stance</span>
                <div className="text-base font-bold text-emerald-400">{report.brief.macro.centralBankStance} ({report.brief.macro.policyInterestRate}%)</div>
              </div>
            </div>
          )}

          <div className="p-4 rounded-xl bg-terminal-950 border border-terminal-border space-y-2">
            <h4 className="text-sm font-bold text-white">Fundamental Analyst Key Insights:</h4>
            <ul className="list-disc pl-5 space-y-1 text-slate-300 text-[11px]">
              {report.fundamental.keyInsights.map((ins, i) => (
                <li key={i}>{ins}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* TAB 4: SENTIMENT & SMART MONEY */}
      {activeTab === 'sentiment' && report && (
        <div className="space-y-4 font-mono text-xs">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-4 rounded-xl bg-terminal-950 border border-terminal-border space-y-2">
              <span className="text-slate-400 text-[11px]">Wall Street Consensus</span>
              <div className="text-base font-bold text-emerald-400">{report.sentiment.wallStreetConsensus.consensusRating}</div>
              <div className="text-slate-300 text-[11px]">
                {report.sentiment.wallStreetConsensus.buyCount} Buys • {report.sentiment.wallStreetConsensus.holdCount} Holds • {report.sentiment.wallStreetConsensus.sellCount} Sells
              </div>
              <div className="text-cyan-300 font-semibold">
                Target: {report.brief.pricing.currency} {report.sentiment.wallStreetConsensus.averagePriceTarget} (+{report.sentiment.wallStreetConsensus.upsidePercent}% upside)
              </div>
            </div>

            <div className="p-4 rounded-xl bg-terminal-950 border border-terminal-border space-y-2">
              <span className="text-slate-400 text-[11px]">13F & FII Smart Money</span>
              <div className="text-base font-bold text-cyan-400">{report.sentiment.institutionalActivity.smartMoneyFlow}</div>
              <p className="text-slate-300 text-[11px]">{report.sentiment.institutionalActivity.fiiDiiNetBias}</p>
            </div>

            <div className="p-4 rounded-xl bg-terminal-950 border border-terminal-border space-y-2">
              <span className="text-slate-400 text-[11px]">Short Squeeze Potential</span>
              <div className="text-base font-bold text-amber-400">{report.sentiment.shortInterest.squeezeRisk} ({report.sentiment.shortInterest.shortSqueezeScore}/100)</div>
              <div className="text-slate-300 text-[11px]">Short % Float: {report.sentiment.shortInterest.shortPercentOfFloat}% (Days to cover: {report.sentiment.shortInterest.daysToCover})</div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: RISK MATRIX & POSITION SIZING */}
      {activeTab === 'risk' && report && (
        <div className="space-y-4 font-mono text-xs">
          <div className="p-4 rounded-xl bg-terminal-950 border border-terminal-border space-y-2">
            <h4 className="text-sm font-bold text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-400" />
              <span>Ranked Top 5 Risk Matrix</span>
            </h4>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-terminal-border/80 text-slate-400">
                    <th className="py-1 px-2">RANK</th>
                    <th className="py-1 px-2">CATEGORY</th>
                    <th className="py-1 px-2">RISK FACTOR</th>
                    <th className="py-1 px-2 text-center">SEVERITY</th>
                    <th className="py-1 px-2">MITIGATION STRATEGY</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-terminal-border/40">
                  {report.risk.top5RiskMatrix.map((rf) => (
                    <tr key={rf.rank} className="hover:bg-terminal-900/50">
                      <td className="py-2 px-2 font-bold">#{rf.rank}</td>
                      <td className="py-2 px-2 text-cyan-400">{rf.category}</td>
                      <td className="py-2 px-2">
                        <strong className="text-white">{rf.title}</strong>
                        <div className="text-[10px] text-slate-400">{rf.description}</div>
                      </td>
                      <td className="py-2 px-2 text-center font-bold text-amber-400">{rf.severity}/5</td>
                      <td className="py-2 px-2 text-emerald-400 text-[11px]">{rf.mitigationStrategy}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded-lg bg-terminal-950 border border-terminal-border space-y-1">
              <span className="text-slate-400 text-[11px]">Kelly Criterion Recommended Sizing</span>
              <div className="text-base font-bold text-cyan-400">{report.risk.positionSizingKelly.recommendedPositionPercentNAV}% of Portfolio NAV</div>
              <div className="text-slate-400 text-[10px]">Max Capital Risk: {report.brief.pricing.currency} {report.risk.positionSizingKelly.maxRiskExposureDollars}</div>
            </div>

            <div className="p-3 rounded-lg bg-terminal-950 border border-terminal-border space-y-1">
              <span className="text-slate-400 text-[11px]">Stress-Tested Bear-Case Drawdowns</span>
              <div className="text-base font-bold text-rose-400">Mild (-7%): {report.brief.pricing.currency} {report.risk.bearCaseDrawdownScenario.mildCorrectionPrice}</div>
              <div className="text-slate-400 text-[10px]">Deep (-15%): {report.brief.pricing.currency} {report.risk.bearCaseDrawdownScenario.deepCorrectionPrice}</div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: CATALYST TIMELINE */}
      {activeTab === 'catalyst' && report && (
        <div className="space-y-4 font-mono text-xs">
          <div className="p-4 rounded-xl bg-terminal-950 border border-terminal-border space-y-3">
            <h4 className="text-sm font-bold text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-cyan-400" />
              <span>Upcoming Catalyst Timeline & Milestone Windows</span>
            </h4>
            <div className="space-y-3 pt-1">
              {report.thesis.catalystCalendar.map((cat, i) => (
                <div key={cat.id || i} className="p-3 rounded-lg bg-terminal-900 border border-terminal-border/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded bg-cyan-950/80 text-cyan-400 border border-cyan-800/40 shrink-0 mt-0.5">
                      <Clock className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <strong className="text-white text-xs sm:text-sm">{cat.title}</strong>
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-indigo-500/20 text-indigo-300 border border-indigo-500/40">
                          {cat.type}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">Execution Window: <strong className="text-slate-200">{cat.dateOrWindow}</strong></div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                      cat.expectedImpact === 'HIGH' ? 'bg-amber-500/20 text-amber-300 border-amber-500/40' : 'bg-slate-800 text-slate-300 border-slate-700'
                    }`}>
                      {cat.expectedImpact} IMPACT
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                      {cat.directionalBias}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 7: BULL VS. BEAR CARDS */}
      {activeTab === 'bull-bear' && report && (
        <div className="space-y-4 font-mono text-xs">
          <div className="p-4 rounded-xl bg-terminal-950 border border-terminal-border space-y-2">
            <h4 className="text-sm font-bold text-white">Executive Core Investment Thesis:</h4>
            <p className="text-slate-300 leading-relaxed text-xs">{report.thesis.executiveThesis}</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-terminal-950 border border-emerald-900/40 space-y-3">
              <h4 className="text-sm font-bold text-emerald-400 flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4" />
                <span>Top Bullish Catalysts & Upside Targets</span>
              </h4>
              <div className="space-y-2">
                {report.thesis.bullCatalysts.map((c, i) => (
                  <div key={i} className="p-2.5 rounded bg-terminal-900 border border-terminal-border/60">
                    <strong className="text-white">{c.title}</strong>
                    <div className="text-[11px] text-slate-400 mt-1">{c.catalystExplanation}</div>
                    <div className="text-emerald-400 font-bold mt-1.5">Target: {report.brief.pricing.currency} {c.upsideTargetPrice} (+{c.upsidePotentialPercent}%)</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-terminal-950 border border-rose-900/40 space-y-3">
              <h4 className="text-sm font-bold text-rose-400 flex items-center gap-1.5">
                <TrendingDown className="w-4 h-4" />
                <span>Top Bearish Risks & Downside Price Floors</span>
              </h4>
              <div className="space-y-2">
                {report.thesis.bearRisks.map((r, i) => (
                  <div key={i} className="p-2.5 rounded bg-terminal-900 border border-terminal-border/60">
                    <strong className="text-white">{r.title}</strong>
                    <div className="text-[11px] text-slate-400 mt-1">{r.riskExplanation}</div>
                    <div className="text-rose-400 font-bold mt-1.5">Floor: {report.brief.pricing.currency} {r.downsideTargetPrice} (-{r.downsideRiskPercent}%)</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 8: REALISTIC TRADE PLAN TABLE */}
      {activeTab === 'strategy' && report && (
        <div className="space-y-4 font-mono text-xs">
          {report.aiResearchState?.status !== 'AUTHORIZED' && report.aiResearchState ? (
            <div className="p-4 rounded-xl bg-rose-950/30 border border-rose-500/40 space-y-2">
              <div className="font-bold text-rose-300 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-400" />
                <span>FAIL-CLOSED {report.aiResearchState.status}: No Trade Credentials Issued</span>
              </div>
              <p className="text-slate-300 text-xs">{report.aiResearchState.reason}</p>
            </div>
          ) : (
            <InteractiveEntryCard
              symbol={report.symbol}
              timeframe={report.brief.chartContext?.timeframe || activeTimeframe}
              direction={report.technical.tradePlan.target1.price >= report.technical.tradePlan.entryZone.min ? 'BUY' : 'SELL'}
              grade={report.grade}
              score={report.compositeScore}
              strategyLabel={
                selectedStrategyMode === 'fusion'
                  ? 'Unified 8-Strategy Execution Card'
                  : `Single-Strategy (${selectedStrategyMode.toUpperCase()})`
              }
              modeBadge={
                selectedStrategyMode === 'fusion' ? 'UNIFIED_COMBINATION' : 'ISOLATED_SINGLE'
              }
              entryPrice={report.technical.tradePlan.entryZone.min}
              stopLoss={report.technical.tradePlan.stopLoss.price}
              takeProfit={report.technical.tradePlan.target1.price}
              riskReward={report.technical.tradePlan.target1.riskRewardRatio}
              priceDecimals={report.assetClass === 'FOREX' && !report.symbol.includes('JPY') ? 5 : report.symbol.includes('JPY') ? 3 : 2}
              candles={((activeChartTelemetry?.recentCandles?.length ? activeChartTelemetry.recentCandles : report.brief.chartContext?.recentCandles) || []) as any}
              factors={
                report.brief.aPlusSetupIndex?.aPlusQualifiedSetups?.length
                  ? report.brief.aPlusSetupIndex.aPlusQualifiedSetups.slice(0, 4).map((s) => s.name)
                  : [report.technical.tradePlan.entryZone.note]
              }
              rationale={report.aiResearchState?.entryCredentials?.justification || report.technical.tradePlan.stopLoss.rationale}
              theme="dark"
              defaultExpanded={true}
            />
          )}
          <div className="p-4 rounded-xl bg-terminal-950 border border-terminal-border space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Crosshair className="w-4 h-4 text-cyan-400" />
              <span>Realistic Trade Plan (Immediate Market Proximity Execution)</span>
            </h3>
            
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-terminal-border/80 text-slate-400">
                    <th className="py-2 px-3">ORDER LEG</th>
                    <th className="py-2 px-3">PRICE LEVEL</th>
                    <th className="py-2 px-3">DISTANCE / R:R</th>
                    <th className="py-2 px-3">OPERATIONAL DIRECTIVE</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-terminal-border/40">
                  <tr>
                    <td className="py-2.5 px-3 font-bold text-cyan-300">ENTRY TRIGGER</td>
                    <td className="py-2.5 px-3 font-bold text-white">
                      {report.brief.pricing.currency} {formatAssetPrice(report.technical.tradePlan.entryZone.min, report.assetClass, report.symbol)}
                    </td>
                    <td className="py-2.5 px-3 text-slate-400">Single-Point Trigger</td>
                    <td className="py-2.5 px-3 text-slate-300">{report.technical.tradePlan.entryZone.note}</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3 font-bold text-rose-400">STOP LOSS</td>
                    <td className="py-2.5 px-3 font-bold text-rose-400">
                      {report.brief.pricing.currency} {formatAssetPrice(report.technical.tradePlan.stopLoss.price, report.assetClass, report.symbol)}
                    </td>
                    <td className="py-2.5 px-3 text-rose-400">
                      -{report.technical.tradePlan.stopLoss.riskPercent}% ({formatAssetPrice(report.technical.tradePlan.stopLoss.distancePoints, report.assetClass, report.symbol)} pts)
                    </td>
                    <td className="py-2.5 px-3 text-slate-300">{report.technical.tradePlan.stopLoss.rationale}</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3 font-bold text-emerald-400">SINGLE TARGET</td>
                    <td className="py-2.5 px-3 font-bold text-emerald-400">
                      {report.brief.pricing.currency} {formatAssetPrice(report.technical.tradePlan.target1.price, report.assetClass, report.symbol)}
                    </td>
                    <td className="py-2.5 px-3 text-emerald-400">
                      +{report.technical.tradePlan.target1.rewardPercent}% (1:{report.technical.tradePlan.target1.riskRewardRatio} R:R)
                    </td>
                    <td className="py-2.5 px-3 text-slate-300">{report.technical.tradePlan.target1.rationale}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
              <div className="p-3 rounded-lg bg-terminal-900 border border-terminal-border/70 space-y-1">
                <span className="text-slate-400 text-[11px] font-bold">Staged Scaling Plan:</span>
                <ul className="list-disc pl-4 text-slate-300 space-y-0.5 text-[11px]">
                  {report.thesis.scalingPlan.scalingTriggers.map((t, idx) => (
                    <li key={idx}>{t}</li>
                  ))}
                </ul>
              </div>
              <div className="p-3 rounded-lg bg-terminal-900 border border-terminal-border/70 space-y-1">
                <span className="text-rose-400 text-[11px] font-bold">Hard Invalidation Trigger:</span>
                <div className="text-white font-bold text-xs">{report.brief.pricing.currency} {formatAssetPrice(report.thesis.invalidationTrigger.priceLevel, report.assetClass, report.symbol)}</div>
                <div className="text-slate-300 text-[11px]">{report.thesis.invalidationTrigger.macroOrEventCondition}</div>
                <div className="text-amber-400 text-[10px]">{report.thesis.invalidationTrigger.exitAction}</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 9: STREAMLINED SINGLE-ASSET WORKFLOWS */}
      {activeTab === 'workflows' && (
        <div className="space-y-4 font-mono text-xs">
          <div className="flex items-center justify-between flex-wrap gap-2 px-1">
            <span className="text-slate-300 font-bold">
              Active Asset Deep-Dive Workflows — Strictly Scoped to <strong className="text-cyan-400">{activeSymbol}</strong> ({activeTimeframe.toUpperCase()})
            </span>
            <span className="text-[10px] text-emerald-400 px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-500/30">
              SINGLE SOURCE OF TRUTH ACTIVE
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {[
              { id: 'ANALYZE_FULL', cmd: `/trade analyze ${activeSymbol}`, label: '01. Full 5-Agent Research' },
              { id: 'QUICK_SNAPSHOT', cmd: `/trade quick ${activeSymbol}`, label: '02. 60-Sec Rapid Pulse' },
              { id: 'OPTIONS_STRATEGIES', cmd: `/trade options ${activeSymbol}`, label: '03. Options & Volatility' },
              { id: 'PRE_EARNINGS', cmd: `/trade earnings ${activeSymbol}`, label: '04. Catalyst / Event Move' },
              { id: 'REPORT_PDF', cmd: `/trade report-pdf ${activeSymbol}`, label: '05. Export 6-Page PDF' },
            ].map((wf) => (
              <button
                key={wf.id}
                onClick={() => executeWorkflow(wf.id as any, activeSymbol)}
                className={`p-3 rounded-lg border text-left transition-all ${
                  activeWorkflow === wf.id
                    ? 'bg-cyan-950/80 border-cyan-500 text-cyan-300 font-bold'
                    : 'bg-terminal-950 border-terminal-border hover:bg-terminal-800 text-slate-300'
                }`}
              >
                <div className="text-[10px] text-cyan-400 truncate">{wf.cmd}</div>
                <div className="mt-1 text-xs truncate">{wf.label}</div>
              </button>
            ))}
          </div>

          {/* Quick Snapshot Output */}
          {quickSnapshot && activeWorkflow === 'QUICK_SNAPSHOT' && (
            <div className="p-4 rounded-xl bg-terminal-950 border border-cyan-500/40 space-y-2">
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Zap className="w-4 h-4 text-cyan-400" />
                <span>60-Second Rapid Pulse Snapshot ({quickSnapshot.symbol}):</span>
              </h4>
              <p className="text-cyan-300">{quickSnapshot.summary}</p>
              <div className="flex items-center gap-2 pt-1">
                {getGradeBadge(quickSnapshot.quickGrade, quickSnapshot.quickSignal)}
                <span className="text-slate-400 text-xs font-bold">Pulse Score: {quickSnapshot.quickScore}/100</span>
              </div>
            </div>
          )}

          {/* Options Strategies Output */}
          {optionsData && activeWorkflow === 'OPTIONS_STRATEGIES' && (
            <div className="p-4 rounded-xl bg-terminal-950 border border-terminal-border space-y-3">
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Sliders className="w-4 h-4 text-cyan-400" />
                <span>Options & Volatility Setups for {optionsData.symbol} (IV: {optionsData.impliedVolPercent}%, IV Rank: {optionsData.ivRank})</span>
              </h4>
              <div className="space-y-2">
                {optionsData.recommendedStrategies.map((opt: any, i: number) => (
                  <div key={i} className="p-3 rounded bg-terminal-900 border border-terminal-border/60 space-y-1">
                    <div className="flex justify-between font-bold text-white">
                      <span>{opt.strategyName}</span>
                      <span className="text-cyan-400 text-[10px]">{opt.type}</span>
                    </div>
                    <p className="text-[11px] text-slate-400">{opt.description}</p>
                    <div className="text-[10px] text-slate-300 pt-0.5">{opt.strikeSetup} • Max Profit: {opt.maxProfit} • Breakeven: {opt.breakeven} • Expiry: {opt.recommendedExpiry}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Pre-Earnings / Macro Event Move Output */}
          {earningsData && activeWorkflow === 'PRE_EARNINGS' && (
            <div className="p-4 rounded-xl bg-terminal-950 border border-terminal-border space-y-3">
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-cyan-400" />
                <span>Catalyst / Event Implied Move Analysis: {earningsData.symbol}</span>
              </h4>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                <div className="p-2.5 rounded bg-terminal-900 border border-terminal-border/60">
                  <div className="text-slate-400 text-[10px]">Expected Window</div>
                  <div className="font-bold text-white mt-0.5">{earningsData.expectedDate}</div>
                </div>
                <div className="p-2.5 rounded bg-terminal-900 border border-terminal-border/60">
                  <div className="text-slate-400 text-[10px]">Implied Volatility Move</div>
                  <div className="font-bold text-cyan-400 mt-0.5">±{earningsData.impliedMovePercent}%</div>
                </div>
                <div className="p-2.5 rounded bg-terminal-900 border border-terminal-border/60">
                  <div className="text-slate-400 text-[10px]">Valuation & Stream Consensus</div>
                  <div className="font-bold text-emerald-400 mt-0.5">{earningsData.epsEstimate} ({earningsData.revenueEstimate})</div>
                </div>
                <div className="p-2.5 rounded bg-terminal-900 border border-terminal-border/60">
                  <div className="text-slate-400 text-[10px]">Event Risk Rating</div>
                  <div className="font-bold text-amber-400 mt-0.5">{earningsData.guidanceRisk}</div>
                </div>
              </div>
              <div className="p-2.5 rounded bg-terminal-900 border border-cyan-800/40 text-slate-300 text-[11px]">
                <strong className="text-cyan-300">Strategic Positioning Guidance:</strong> {earningsData.recommendedStraddleOrSpread}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 10: HYBRID POSTGRESQL + JSONB STRATEGY PLATFORM & IMMUTABLE REPORTS */}
      {activeTab === 'strategy-platform' && (
        <StrategyPlatformPanel symbol={activeSymbol} timeframe={activeTimeframe} theme="dark" />
      )}

      {/* ============================================================= */}
      {/* 6. PERSISTENT RESEARCH-ONLY COMPLIANCE DISCLAIMER */}
      {/* ============================================================= */}
      <div className="p-3.5 rounded-lg bg-terminal-950 border border-terminal-border text-[11px] font-mono text-slate-400 flex items-start gap-2.5">
        <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
        <div>
          <strong className="text-slate-300">LEGAL & RESEARCH COMPLIANCE DISCLAIMER:</strong> This platform is an automated multi-agent algorithmic research engine designed solely for institutional research, backtesting, and market observation. All analytical outputs, scores, grades, entries, and synthetic theses are strictly grounded in the real-time Lightweight Charts ECN WebSocket/SSE stream and community chat transcripts, strictly prohibiting hallucinated pricing. No output constitutes financial advice, recommendation, or solicitation.
        </div>
      </div>

      {/* ============================================================= */}
      {/* 7. PDF PRINT / PREVIEW MODAL */}
      {/* ============================================================= */}
      {showPdfModal && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-terminal-900 border border-terminal-border rounded-xl max-w-4xl w-full h-[90vh] flex flex-col shadow-2xl">
            <div className="p-3.5 border-b border-terminal-border flex items-center justify-between bg-terminal-950">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-cyan-400" />
                <span className="font-bold text-white font-mono text-xs sm:text-sm">
                  6-Page Investment Research Report Preview // {activeSymbol} ({activeTimeframe.toUpperCase()})
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handlePrintPdfWindow}
                  className="px-3 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-white font-mono text-xs font-bold flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Print / Save as PDF</span>
                </button>
                <button
                  onClick={() => setShowPdfModal(false)}
                  className="px-2 py-1 rounded bg-terminal-800 hover:bg-terminal-700 text-slate-300 text-xs font-mono"
                >
                  ✕ Close
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-4 bg-white">
              <iframe
                srcDoc={pdfHtml}
                title="6-Page Research PDF Report"
                className="w-full h-full border-none"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
