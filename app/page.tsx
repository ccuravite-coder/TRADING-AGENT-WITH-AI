'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { 
  CurrencyPair, 
  TimeFrame, 
  Candle, 
  SwarmConsensusResult, 
  Position, 
  ExecutionMode, 
  MarketScannerOpportunity, 
  MacroIndicator,
  MarketSegment,
  KnowledgeRule,
  DebateScenarioContext,
  DebatePriceThresholds,
  NavigationTab
} from '@/lib/types';
import { ArrowLeft, Bot, RefreshCw, Layers } from 'lucide-react';
import { INITIAL_PORTFOLIO, PortfolioState } from '@/lib/store';
import { unifiedLedgerService } from '@/lib/ledger/UnifiedLedgerService';
import { DEFAULT_RISK_CONFIG, RiskManagerConfig } from '@/lib/agents/RiskManager';
import { BrowserStorageManager } from '@/lib/browserStorage';
import { Header } from '@/components/Header';
import { TickerBar } from '@/components/TickerBar';
import { UnifiedDecisionBanner } from '@/components/UnifiedDecisionBanner';
import { ChartView } from '@/components/ChartView';
import { AgentSwarmPanel } from '@/components/AgentSwarmPanel';
import { AgentDebateFeed } from '@/components/AgentDebateFeed';
import { PortfolioPanel } from '@/components/PortfolioPanel';
import { ActiveEntryInvalidationBanner } from '@/components/ActiveEntryInvalidationBanner';
import { MultiAssetIngestionTelemetryCard } from '@/components/MultiAssetIngestionTelemetryCard';
import { DynamicTradingSessionTimeline } from '@/components/DynamicTradingSessionTimeline';
import { BacktestView } from '@/components/BacktestModal';
import { ArchitectureView } from '@/components/ArchitectureView';
import { SettingsModal } from '@/components/SettingsModal';
import { RiskRatioControllerModal } from '@/components/RiskRatioControllerModal';
import { OpportunityScannerModal } from '@/components/OpportunityScannerModal';
import { ScalpingDesk } from '@/components/ScalpingDesk';
import { EconomicCalendarModal } from '@/components/EconomicCalendarModal';
import { VisionAtlasWorkspace } from '@/components/VisionAtlasWorkspace';
import { VisionErrorBoundary } from '@/components/infinity-vision/VisionErrorBoundary';
import { MacroIntelligenceDesk } from '@/components/MacroIntelligenceDesk';
import { MonteCarloModal } from '@/components/MonteCarloModal';
import { KnowledgeBaseModal } from '@/components/KnowledgeBaseModal';
import { NewsWireModal } from '@/components/NewsWireModal';
import { OrderFlowDesk } from '@/components/OrderFlowDesk';
import { FirebaseStatusModal } from '@/components/FirebaseStatusModal';
import { LeftNavigationDrawer } from '@/components/LeftNavigationDrawer';
import { JournalModal } from '@/components/JournalModal';
import { HistoricalJournalDesk } from '@/components/HistoricalJournalDesk';
import { SevenStagePipelineVisualizer } from '@/components/SevenStagePipelineVisualizer';
import { JournalStorageManager } from '@/lib/journalStorage';
import { BASE_PRICES, getActiveTradingSession, getMarketSegmentForSymbol, PIP_VALUES, generateCandles, computeInstrumentMarginUsd } from '@/lib/marketData';
import { LiveMarketFeedManager } from '@/lib/liveMarketFeed';
import { liveMarketAnchorConstraintEngine } from '@/lib/liveMarketAnchorConstraintEngine';
import { MarketSessionInfo, TradeHistoryItem } from '@/lib/types';
import { MarketSessionManager } from '@/lib/marketSessionManager';
import { MarketCloseFreezeBanner } from '@/components/MarketCloseFreezeBanner';
import { AutonomousSwarmEngine, AutonomousSwarmTelemetry } from '@/lib/autonomousSwarmEngine';
import { tradeInvalidationEngine } from '@/lib/tradeInvalidationEngine';
import { stateLatchingEngine } from '@/lib/stateLatchingEngine';
import { ExecutionTelemetryEngine } from '@/lib/executionTelemetryEngine';
import { diagnosticReasoningEngine } from '@/lib/diagnosticReasoningEngine';
import { preExecutionVerificationEngine } from '@/lib/preExecutionVerificationEngine';
import { tradingStore } from '@/lib/tradingStore';
import { AutonomousEcosystemDashboard } from '@/components/AutonomousEcosystemDashboard';
import { TradingResearchEngineDashboard } from '@/components/TradingResearchEngineDashboard';
import { InstitutionalWorkspace } from '@/components/institutional/InstitutionalWorkspace';
import type { InstitutionalSuiteSection } from '@/lib/institutional/types';
import { MT5BridgeAutopilotDesk } from '@/components/MT5BridgeAutopilotDesk';
import { evaluateFullAutopilotDecision } from '@/lib/autopilot/FullAutopilotController';
import type { FullAutopilotModule25Config } from '@/lib/types';

const executionTelemetryEngine = ExecutionTelemetryEngine.getInstance();

export default function Home() {
  const [selectedPair, setSelectedPair] = useState<CurrencyPair>('XAU/USD');
  const selectedPairRef = useRef<CurrencyPair>(selectedPair);
  selectedPairRef.current = selectedPair;
  const [marketSegment, setMarketSegment] = useState<MarketSegment>('METALS_COMMODITIES');
  const [timeframe, setTimeframe] = useState<TimeFrame>('1h');
  const [sessionInfo, setSessionInfo] = useState<MarketSessionInfo | null>(null);
  const [isMarketFrozen, setIsMarketFrozen] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<NavigationTab>('terminal');
  
  // Market Data state
  const [candles, setCandles] = useState<Candle[]>([]);
  const [rates, setRates] = useState<any[]>([]);
  const [calendar, setCalendar] = useState<MacroIndicator[]>([]);
  const [activeSession, setActiveSession] = useState<string>(() => getActiveTradingSession(new Date(), 'XAU/USD').session);

  // Swarm State (5 Specialized Roles)
  const [consensus, setConsensus] = useState<SwarmConsensusResult | null>(null);
  const [swarmTelemetry, setSwarmTelemetry] = useState<AutonomousSwarmTelemetry | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [isDebating, setIsDebating] = useState<boolean>(false);

  // Navigation & Execution Mode
  const [executionMode, setExecutionMode] = useState<ExecutionMode>('MANUAL');
  const [isLeftDrawerOpen, setIsLeftDrawerOpen] = useState<boolean>(false);
  const [isScrapingNews, setIsScrapingNews] = useState<boolean>(false);
  const [opportunities, setOpportunities] = useState<MarketScannerOpportunity[]>([]);
  const [isScanning, setIsScanning] = useState<boolean>(false);

  // Portfolio State (Backed exclusively by Firebase Cloud Firestore)
  const [portfolio, setPortfolio] = useState<PortfolioState>(INITIAL_PORTFOLIO);
  const portfolioRef = useRef(portfolio);
  portfolioRef.current = portfolio;

  const [riskConfig, setRiskConfig] = useState<RiskManagerConfig>(DEFAULT_RISK_CONFIG);
  const riskConfigRef = useRef(riskConfig);
  riskConfigRef.current = riskConfig;
  const closingIdsRef = useRef<Set<string>>(new Set());
  const lastRiskSyncRef = useRef<number>(0);
  const handleClosePositionRef = useRef<((posId: string, exitReason?: string, invalidationTriggers?: string[], overrideExitPrice?: number) => void) | null>(null);

  const executionModeRef = useRef(executionMode);
  executionModeRef.current = executionMode;
  const [module25Config, setModule25Config] = useState<FullAutopilotModule25Config | null>(null);
  const module25ConfigRef = useRef<FullAutopilotModule25Config | null>(null);
  module25ConfigRef.current = module25Config;
  const notifiedSignalKeysRef = useRef<Set<string>>(new Set());

  const lastWebSocketHeartbeatRef = useRef<number>(Date.now());
  const previousPriceRef = useRef<number>(0);
  const lastBreakingNewsRef = useRef<string | null>(null);

  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isRiskRatioControllerOpen, setIsRiskRatioControllerOpen] = useState<boolean>(false);
  const [notification, setNotification] = useState<string | null>(null);
  const [activeDebateScenario, setActiveDebateScenario] = useState<DebateScenarioContext | null>(null);

  const [theme, setTheme] = useState<'dark' | 'light'>('dark');

  // Hydrate theme & execution mode from Firebase Firestore
  useEffect(() => {
    BrowserStorageManager.loadThemeFromCloud().then((savedTheme) => {
      if (savedTheme === 'light' || savedTheme === 'dark') {
        setTheme(savedTheme);
        if (typeof window !== 'undefined') {
          document.documentElement.classList.remove('dark', 'light');
          document.documentElement.classList.add(savedTheme);
        }
      }
    });
  }, []);

  const handleToggleTheme = () => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    BrowserStorageManager.saveTheme(nextTheme);
    if (typeof window !== 'undefined') {
      document.documentElement.classList.remove('dark', 'light');
      document.documentElement.classList.add(nextTheme);
    }
    showNotification(`Switched to ${nextTheme === 'light' ? 'Light' : 'Dark'} Mode.`);
  };

  const showNotification = (msg: string) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 4500);
  };

  // 1. Initial Runtime State & Authoritative Backend + Cloud Sync
  useEffect(() => {
    const syncFromBackend = async () => {
      try {
        const [ledgerRes, kbRes] = await Promise.all([
          fetch('/api/ledger', { cache: 'no-store' }),
          fetch('/api/knowledge?limit=3000', { cache: 'no-store' }),
        ]);

        if (ledgerRes.ok) {
          const ledgerJson = await ledgerRes.json();
          const l = ledgerJson?.ledger;
          if (l) {
            setPortfolio((prev) => ({
              balance: Number(l.accountBalance ?? 0),
              equity: Number(l.equity ?? 0),
              freeMargin: Number(l.freeMargin ?? 0),
              marginUsed: Number(l.marginUsed ?? 0),
              dailyStartingBalance: Number(l.dailyStartingBalance ?? 0),
              positions: Array.isArray(l.closedTrades) && l.closedTrades.length === 0 && Number(l.accountBalance ?? 0) === 0
                ? []
                : prev.positions,
              tradeHistory: Array.isArray(l.closedTrades) ? l.closedTrades : [],
            }));
          }
        }

        if (kbRes.ok) {
          const kbJson = await kbRes.json();
          const serverStats = kbJson?.data?.stats;
          const serverRules = Array.isArray(kbJson?.data?.rules) ? kbJson.data.rules : [];
          const { knowledgeEngine } = await import('@/lib/knowledge/KnowledgeEngine');
          if (serverStats && serverStats.totalCount === 0) {
            knowledgeEngine.wipeAll();
          } else if (serverRules.length > 0) {
            knowledgeEngine.wipeAll();
            knowledgeEngine.ingestRules(serverRules);
          }
        }
      } catch {
        // Keep current authoritative state on transient network errors
      }
    };

    void syncFromBackend();
    const syncTimer = setInterval(() => {
      void syncFromBackend();
    }, 8000);

    setRiskConfig(BrowserStorageManager.loadRiskConfig());
    setExecutionMode(BrowserStorageManager.loadExecutionMode());

    // Asynchronous Cloud Firestore Hydration (only when Firestore holds real persisted state)
    BrowserStorageManager.loadPortfolioFromCloud().then(cloudPort => {
      if (cloudPort && (cloudPort.positions.length > 0 || cloudPort.tradeHistory.length > 0 || cloudPort.balance > 0)) {
        setPortfolio(cloudPort);
      }
    });
    BrowserStorageManager.loadRiskConfigFromCloud().then(cloudRisk => {
      if (cloudRisk) setRiskConfig(cloudRisk);
    });
    BrowserStorageManager.loadExecutionModeFromCloud().then(cloudMode => {
      if (cloudMode) setExecutionMode(cloudMode);
    });

    // Real-time Firestore Portfolio Listener
    const unsubscribe = BrowserStorageManager.subscribeToPortfolio((updatedPortfolio) => {
      setPortfolio(updatedPortfolio);
    });

    // Hydrate Module 25 (MT5 Direct Bridge, WhatsApp Alerts & 24/7 Full Autopilot)
    fetch('/api/mt5-bridge', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json?.config) {
          setModule25Config(json.config);
          if (json.config.enabled247) {
            setExecutionMode('FULL_AUTOPILOT');
          }
        }
      })
      .catch(() => {});

    return () => {
      clearInterval(syncTimer);
      if (unsubscribe) unsubscribe();
    };
  }, []);

  // ⚡ Automated WebSocket Drop Fail-Safe: Sever open positions if connection drops > 5,000ms in Autopilot/Semi-Autonomous
  useEffect(() => {
    const wsDropTimer = setInterval(() => {
      const dropCheck = executionTelemetryEngine.checkWebSocketDropFailSafe(lastWebSocketHeartbeatRef.current, 5000);
      if (dropCheck.isDropped && (executionModeRef.current === 'FULL_AUTOPILOT' || executionModeRef.current === 'SEMI_AUTONOMOUS')) {
        setPortfolio(currentPortfolio => {
          if (currentPortfolio.positions.length > 0) {
            currentPortfolio.positions.forEach((pos, idx) => {
              setTimeout(() => {
                handleClosePositionRef.current?.(pos.id, 'WS_DISCONNECT_AUTO_SEVER', [
                  `WebSocket heartbeat dropped for ${(dropCheck.dropDurationMs / 1000).toFixed(1)}s (exceeded 5,000ms threshold)`,
                  'Automated fail-safe severed position to eliminate unmonitored risk during connection loss'
                ]);
              }, idx * 10);
            });
          }
          return currentPortfolio;
        });
      }
    }, 1000);

    return () => clearInterval(wsDropTimer);
  }, []);

  // Automated Market Close & Global State Freeze Event Listener
  useEffect(() => {
    const currentInfo = MarketSessionManager.getMarketSessionInfo(selectedPair);
    setSessionInfo(currentInfo);
    setIsMarketFrozen(currentInfo.isFrozen);

    const unsubscribe = MarketSessionManager.subscribe((event) => {
      if (event.pair === selectedPair) {
        setSessionInfo(event.sessionInfo);
        setIsMarketFrozen(event.isFrozen);

        if (event.type === 'MARKET_CLOSED' || event.type === 'GLOBAL_FREEZE') {
          showNotification(`❄️ GLOBAL STATE FREEZE: ${event.pair} market closed. Pricing drift suppressed.`);
        } else if (event.type === 'MARKET_OPENED' || event.type === 'RESUME_TRADING') {
          showNotification(`🟢 TRADING RESUMED: ${event.pair} session opened.`);
        }
      }
    });

    return () => unsubscribe();
  }, [selectedPair]);

  // 2. Fetch market data & rates (calibrating against Live Chart Feed as Single Source of Truth)
  const fetchMarketData = useCallback(async (pair: CurrencyPair, tf: TimeFrame) => {
    try {
      const res = await fetch(`/api/market?pair=${encodeURIComponent(pair)}&timeframe=${tf}&count=60`);
      const json = await res.json();
      if (pair !== selectedPairRef.current) return; // Discard out-of-order response for mutated instrument
      if (json.success && json.data) {
        const incomingCandles: Candle[] = json.data.candles || [];
        LiveMarketFeedManager.setCanonicalFeed(pair, tf, incomingCandles);
        setCandles(incomingCandles);

        const livePrice = json.data.currentPrice || LiveMarketFeedManager.getCanonicalPrice(pair);
        if (json.data.sessionInfo) {
          if (json.data.sessionInfo.isFrozen && livePrice > 0) {
            MarketSessionManager.setFrozenPrice(pair, livePrice);
            setSessionInfo({ ...json.data.sessionInfo, lastClosePrice: livePrice });
          } else {
            setSessionInfo(json.data.sessionInfo);
          }
          setIsMarketFrozen(json.data.sessionInfo.isFrozen);
        }
        const syncedRates = LiveMarketFeedManager.synchronizeRates(json.data.rates || [], pair, livePrice);
        setRates(syncedRates);

        if (json.data.calendar) setCalendar(json.data.calendar);
        if (json.data.activeSession?.session) {
          setActiveSession(json.data.activeSession.session);
        }

        // Live update active position P&L strictly from Chart Feed price
        setPortfolio(prev => {
          const { positions: updatedPositions, totalOpenPnl, hasChanged } = 
            LiveMarketFeedManager.calibratePositions(prev.positions, (sym) => {
              if (sym === pair) return livePrice;
              const matched = syncedRates.find((r: any) => r.pair === sym);
              return matched ? matched.price : LiveMarketFeedManager.getCanonicalPrice(sym);
            });

          if (!hasChanged) return prev;
          const newPortfolio = {
            ...prev,
            positions: updatedPositions,
            freeMargin: Math.max(0, prev.balance - prev.marginUsed + totalOpenPnl),
          };
          BrowserStorageManager.savePortfolio(newPortfolio);
          return newPortfolio;
        });
      }
    } catch (e) {
      console.error('Market fetch error:', e);
    }
  }, []);

  // 3. Fetch opportunity scanner results
  const fetchOpportunities = useCallback(async () => {
    setIsScanning(true);
    try {
      const res = await fetch('/api/scanner');
      const json = await res.json();
      if (json.success && json.data?.opportunities) {
        setOpportunities(json.data.opportunities);
      }
    } catch (e) {
      console.error('Scanner error:', e);
    } finally {
      setIsScanning(false);
    }
  }, []);

  // Autopilot Execution & WhatsApp Alert Check (Zero Drift Locked Entry + Grade Filter)
  const executeAutopilotOrder = useCallback((calibratedResult: SwarmConsensusResult) => {
    const cfg = module25ConfigRef.current;
    const effectiveEnabled = Boolean(executionModeRef.current === 'FULL_AUTOPILOT' || cfg?.enabled247);
    if (!effectiveEnabled) return;
    if (!calibratedResult.executionSignal.authorized) return;
    if (MarketSessionManager.isMarketFrozen(calibratedResult.pair)) return;

    // 🛑 Live WebSocket Stream Fail-Safe Pause Check (>1500ms Stale Data Protection)
    if (calibratedResult.failSafePauseActive || (calibratedResult.streamLatencyMs && calibratedResult.streamLatencyMs > 1500)) {
      console.warn(`[AUTOPILOT_FAIL_SAFE_PAUSE] Stream latency > 1500ms (${calibratedResult.streamLatencyMs}ms). Stale data lockout engaged.`);
      return;
    }

    // 🏛️ SSOT Single-Source-of-Truth Clearance Check: Consensus Chamber Directive
    if (calibratedResult.chiefRiskManagerUnifiedDirective && calibratedResult.chiefRiskManagerUnifiedDirective.institutionalClearanceStatus === 'FAIL_SAFE_PAUSED') {
      console.warn(`[AUTOPILOT_SSOT_CLEARANCE_LOCK] 8-Agent Consensus Chamber institutional clearance not granted (FAIL_SAFE_PAUSED).`);
      return;
    }

    const currentPositions = portfolioRef.current.positions;
    const alreadyOpen = currentPositions.some(p => p.symbol === calibratedResult.pair);
    const effectiveConfig: FullAutopilotModule25Config = cfg || {
      enabled247: true,
      gradeFilter: 'A+_AND_A',
      operationMode: 'NOTIFICATION_AND_EXECUTION',
      enforceUnanimousMtf: true,
      scanIntervalSeconds: 5,
      maxConcurrentPositions: 5,
      whatsapp: {
        enabled: true,
        recipientPhone: '',
        provider: 'AUTO',
        notifyOnNotificationOnly: true,
        notifyOnExecutedTrades: true,
      },
      mt5: {
        accountLogin: '',
        brokerServer: '',
        terminalAccountMode: 'HEDGING',
        transport: 'LOCAL_EA_REST',
        hasPasswordStored: false,
        hasMetaApiTokenStored: false,
        hasBridgeSecretStored: false,
        maxSlippagePoints: 0,
        priceLockedExecution: true,
        replicateManualTrades: true,
        replicateAutopilotTrades: true,
        connectionState: 'CREDENTIALS_MISSING',
      },
      updatedAt: Date.now(),
    };

    const autopilotDecision = evaluateFullAutopilotDecision({
      consensus: calibratedResult,
      mtfValidation: calibratedResult.unifiedMtfValidation,
      config: { ...effectiveConfig, enabled247: effectiveEnabled },
      openPositionCount: currentPositions.length,
      hasOpenPositionForSymbol: alreadyOpen,
      isMarketFrozen: MarketSessionManager.isMarketFrozen(calibratedResult.pair),
    });

    if (!autopilotDecision.eligible) {
      return;
    }

    // Notification Only Mode -> Send WhatsApp alert without order dispatch
    if (!autopilotDecision.shouldExecuteOrder) {
      if (
        autopilotDecision.shouldNotifyWhatsApp &&
        effectiveConfig.operationMode === 'NOTIFICATION_ONLY' &&
        !notifiedSignalKeysRef.current.has(autopilotDecision.signalKey)
      ) {
        notifiedSignalKeysRef.current.add(autopilotDecision.signalKey);
        fetch('/api/whatsapp/notify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            signalKey: autopilotDecision.signalKey,
            symbol: calibratedResult.pair,
            direction: autopilotDecision.direction,
            grade: autopilotDecision.grade,
            operationMode: 'NOTIFICATION_ONLY',
            recipientPhone: effectiveConfig.whatsapp.recipientPhone,
            webhookUrl: effectiveConfig.whatsapp.webhookUrl,
            provider: effectiveConfig.whatsapp.provider,
            entryPrice: autopilotDecision.lockedEntryPrice,
            stopLoss: autopilotDecision.stopLoss,
            takeProfit: autopilotDecision.takeProfit,
            riskReward: autopilotDecision.riskReward,
            lots: calibratedResult.executionSignal.lots,
            mtfValidation: calibratedResult.unifiedMtfValidation,
          }),
        }).catch(() => {});
        showNotification(`🔔 WHATSAPP ALERT QUEUED (${autopilotDecision.grade}): ${calibratedResult.pair} ${autopilotDecision.direction} @ ${autopilotDecision.lockedEntryPrice} -> ${effectiveConfig.whatsapp.recipientPhone}`);
      }
      return;
    }

    const signal = calibratedResult.executionSignal;

    // 1. Mandatory Chief Reviewer Clearance Check
    const chiefAudit = calibratedResult.chiefReviewerAudit;
    if (chiefAudit && chiefAudit.status === 'VETOED') {
      console.warn(`[AUTOPILOT_VETOED_BY_CHIEF_REVIEWER] Entry aborted: ${chiefAudit.contradictionResolution.explanation}`);
      return;
    }

    // 2. 🛡️ Mandatory Price-Locked Atomic Verification Gate (0-Drift Execution)
    const verification = preExecutionVerificationEngine.verifyAtomicTickExecution({
      consensus: calibratedResult,
      accountBalance: portfolioRef.current.balance,
      freeMargin: portfolioRef.current.freeMargin,
      proposedLots: signal.lots,
      maxAllowedDeviationPercent: 0.05,
      priceLockedZeroSlippage: true,
    });

    if (verification.action !== 'DISPATCH_ORDER') {
      console.warn(`[AUTOPILOT_ATOMIC_ABORT] Order dispatch aborted on tick: ${verification.abortReason}`);
      return;
    }

    const liveFillPrice = verification.liveFillPrice;
    const autoTradeType = verification.orderType;
    let autoLots = verification.proportionalLotSize;

    if (chiefAudit?.contradictionResolution.resolutionAction === 'REDUCE_SIZE_50_PERCENT') {
      autoLots = Math.max(0.01, Number((autoLots * 0.50).toFixed(2)));
    }

    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    let autoStopLoss = signal.stopLoss;
    let autoTakeProfit = signal.takeProfit;
    if (autoTradeType === 'SELL') {
      if (autoStopLoss <= liveFillPrice) {
        const stopDist = Math.abs(signal.entry - signal.stopLoss) || (liveFillPrice * 0.004);
        autoStopLoss = Number((liveFillPrice + stopDist).toFixed(5));
      }
      if (autoTakeProfit >= liveFillPrice) {
        const targetDist = Math.abs(signal.takeProfit - signal.entry) || (liveFillPrice * 0.008);
        autoTakeProfit = Number((liveFillPrice - targetDist).toFixed(5));
      }
    } else {
      if (autoStopLoss >= liveFillPrice) {
        const stopDist = Math.abs(signal.entry - signal.stopLoss) || (liveFillPrice * 0.004);
        autoStopLoss = Number((liveFillPrice - stopDist).toFixed(5));
      }
      if (autoTakeProfit <= liveFillPrice) {
        const targetDist = Math.abs(signal.takeProfit - signal.entry) || (liveFillPrice * 0.008);
        autoTakeProfit = Number((liveFillPrice + targetDist).toFixed(5));
      }
    }

    const explicitInvalidation = chiefAudit?.explicitInvalidationCriteria || 
      `MANDATORY INVALIDATION: Immediate autonomous exit if ${autoTradeType === 'BUY' ? 'price breaches S1 structural floor' : 'price breaches R1 structural ceiling'} or confirmed CHoCH occurs.`;
    const invalidationPriceLevel = chiefAudit?.invalidationPriceLevel || autoStopLoss;

    const autoPos: Position = {
      id: `pos-${Date.now()}`,
      symbol: signal.symbol,
      type: autoTradeType,
      lots: autoLots,
      entryPrice: liveFillPrice,
      currentPrice: liveFillPrice,
      stopLoss: autoStopLoss,
      takeProfit: autoTakeProfit,
      initialStopLoss: autoStopLoss,
      initialTakeProfit: autoTakeProfit,
      openTime: timeStr,
      pnl: 0,
      pnlPercent: 0,
      riskReward: signal.riskReward,
      isBreakevenLocked: false,
      trailingStopActive: false,
      targetCompressed: false,
      confidenceAtEntry: calibratedResult.overallConfidence || 80,
      explicitInvalidationCriteria: explicitInvalidation,
      invalidationPriceLevel,
      chiefReviewerSignature: chiefAudit?.gatekeeperSignature,
      executionBidAsk: {
        bid: verification.liveBid,
        ask: verification.liveAsk,
        spread: verification.spreadPips,
        executionSide: autoTradeType === 'BUY' ? 'ASK' : 'BID',
        fillPrice: liveFillPrice,
      },
      atomicVerification: verification,
    };

    const marginNeeded = computeInstrumentMarginUsd(signal.symbol, autoLots, liveFillPrice, 30);
    setPortfolio(prev => {
      const updated = {
        ...prev,
        positions: [autoPos, ...prev.positions],
        marginUsed: prev.marginUsed + marginNeeded,
        freeMargin: Math.max(0, prev.balance - (prev.marginUsed + marginNeeded)),
      };
      BrowserStorageManager.savePortfolio(updated);
      return updated;
    });

    JournalStorageManager.recordTradeOpen(autoPos, calibratedResult, 'FULL_AUTOPILOT');
    stateLatchingEngine.lockActiveTradeEntry(signal.symbol, {
      tradeId: autoPos.id,
      direction: autoPos.type,
      entryPrice: autoPos.entryPrice,
      stopLoss: autoPos.stopLoss,
      takeProfit: autoPos.takeProfit,
      riskReward: autoPos.riskReward,
      lots: autoPos.lots,
      grade: calibratedResult.confluenceGrade,
      winProbabilityPercent: calibratedResult.latchedState?.winProbabilityPercent,
    });
    showNotification(`⚡ AUTOPILOT EXECUTED & ENTRY LOCKED: ${autoPos.type} ${autoPos.lots} Lots on ${signal.symbol} @ ${liveFillPrice} (0-Drift Lock) [Confluence: ${calibratedResult.confluenceGrade}]`);

    // Mirror executed setup to MetaTrader 5 Bridge & notify WhatsApp if configured
    if (effectiveConfig.mt5.replicateAutopilotTrades !== false) {
      fetch('/api/mt5-bridge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'REPLICATE_ORDER',
          order: {
            qriPositionId: autoPos.id,
            symbol: autoPos.symbol,
            side: autoPos.type,
            lots: autoPos.lots,
            lockedEntryPrice: autoPos.entryPrice,
            stopLoss: autoPos.stopLoss,
            takeProfit: autoPos.takeProfit,
            grade: calibratedResult.confluenceGrade,
          },
        }),
      }).catch(() => {});
    }
    if (
      autopilotDecision.shouldNotifyWhatsApp &&
      !notifiedSignalKeysRef.current.has(autopilotDecision.signalKey)
    ) {
      notifiedSignalKeysRef.current.add(autopilotDecision.signalKey);
      fetch('/api/whatsapp/notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signalKey: autopilotDecision.signalKey,
          symbol: autoPos.symbol,
          direction: autoPos.type,
          grade: calibratedResult.confluenceGrade,
          operationMode: 'NOTIFICATION_AND_EXECUTION',
          recipientPhone: effectiveConfig.whatsapp.recipientPhone,
          webhookUrl: effectiveConfig.whatsapp.webhookUrl,
          provider: effectiveConfig.whatsapp.provider,
          entryPrice: autoPos.entryPrice,
          stopLoss: autoPos.stopLoss,
          takeProfit: autoPos.takeProfit,
          riskReward: autoPos.riskReward,
          lots: autoPos.lots,
          mtfValidation: calibratedResult.unifiedMtfValidation,
          mt5StatusText: effectiveConfig.mt5.connectionState,
        }),
      }).catch(() => {});
    }
  }, []);

  // 4. Trigger 5-Agent Swarm (calibrating strictly against Canonical Chart Feed)
  const triggerSwarm = useCallback(async (pair: CurrencyPair, tf: TimeFrame, currentCandles?: Candle[]) => {
    setIsAnalyzing(true);
    try {
      const chartCandles = currentCandles && currentCandles.length > 0 
        ? currentCandles 
        : LiveMarketFeedManager.getCanonicalCandles(pair, tf);

      const result = await AutonomousSwarmEngine.executeAutonomousCycle(chartCandles.length > 0 ? chartCandles : undefined);
      if (result) {
        if (result.pair !== selectedPairRef.current) {
          return null;
        }
        setConsensus(result);
        BrowserStorageManager.saveConsensusResult(result);
        executeAutopilotOrder(result);

        // Background server-side Gemini synthesis enrichment (non-blocking)
        void fetch('/api/gemini', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'DEBATE_SYNTHESIS',
            symbol: pair,
            timeframe: tf,
            livePrice: result.currentPrice,
            consensusDirection: result.consensusDirection,
            confidence: result.overallConfidence,
            fallbackSummary: result.debateSynthesis?.consensusVerdict || result.unifiedDecision?.summary || '',
          }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((gJson) => {
            if (!gJson?.geminiTelemetry || result.pair !== selectedPairRef.current) return;
            setConsensus((prev) => {
              if (!prev || prev.pair !== pair || !prev.debateSynthesis) return prev;
              return {
                ...prev,
                debateSynthesis: {
                  ...prev.debateSynthesis,
                  geminiTelemetry: gJson.geminiTelemetry,
                  consensusVerdict:
                    gJson.geminiTelemetry.geminiPowered && gJson.data?.debateSummary
                      ? `${gJson.data.debateSummary} — CRO: ${gJson.data.croVerdict}`
                      : prev.debateSynthesis.consensusVerdict,
                },
              };
            });
          })
          .catch(() => {});

        return result;
      }
      return null;
    } catch (e) {
      console.error('Swarm analysis error:', e);
      return null;
    } finally {
      setIsAnalyzing(false);
    }
  }, [executeAutopilotOrder]);

  // 5. 24/7 Continuous Autonomous Multi-Agent Swarm Loop (Second-by-Second)
  useEffect(() => {
    fetchMarketData(selectedPair, timeframe);
    fetchOpportunities();

    // Start 24/7 autonomous loop at 1.0s cadence (second-by-second TradingView sync)
    const stopLoop = AutonomousSwarmEngine.startAutonomousLoop(selectedPair, timeframe, 1000);

    const unsubscribe = AutonomousSwarmEngine.subscribe((result, telemetry) => {
      if (result.pair !== selectedPairRef.current) return;
      setConsensus(result);
      setIsAnalyzing(false);
      setSwarmTelemetry(telemetry);
      BrowserStorageManager.saveConsensusResult(result);

      // 🚨 Real-Time Notification for Major Breaking News Events
      if (result.agents?.news?.breakingAlert && result.agents.news.breakingAlert !== lastBreakingNewsRef.current) {
        lastBreakingNewsRef.current = result.agents.news.breakingAlert;
        showNotification(`🚨 BREAKING NEWS ALERT: ${result.agents.news.breakingAlert}`);
      }

      // 🛡️ Second-by-Second Technical & Fundamental Invalidation Re-evaluation on Open Positions
      setPortfolio(prev => {
        if (!prev.positions || prev.positions.length === 0) return prev;
        const reevaluated = prev.positions.map(pos => {
          const symPrice = LiveMarketFeedManager.getCanonicalPrice(pos.symbol);
          const symCandles = LiveMarketFeedManager.getCanonicalCandles(pos.symbol, timeframe);
          const invStatus = tradeInvalidationEngine.evaluatePosition(
            pos,
            symPrice,
            symCandles,
            pos.symbol === result.pair ? result : null
          );

          // Automated 1:1 Breakeven Lock Notification
          if (invStatus.isBreakevenLocked && !pos.isBreakevenLocked) {
            setTimeout(() => {
              showNotification(`🛡️ 1:1 BREAKEVEN ADJUSTMENT: Position on ${pos.symbol} stop loss locked at breakeven (zero downside risk).`);
            }, 0);
          }

          return {
            ...pos,
            invalidation: invStatus,
          };
        });

        // ⚡ Autonomous Emergency / Small-Profit Exit on Invalidation (FULL_AUTOPILOT & SEMI_AUTONOMOUS)
        if (executionModeRef.current === 'FULL_AUTOPILOT' || executionModeRef.current === 'SEMI_AUTONOMOUS') {
          reevaluated.forEach((pos, idx) => {
            if (pos.invalidation?.isInvalidated && (pos.invalidation.urgency === 'HIGH' || pos.invalidation.urgency === 'CRITICAL')) {
              setTimeout(() => {
                handleClosePositionRef.current?.(pos.id, 'INVALIDATION_AUTO_CLOSE', pos.invalidation?.allReasons);
              }, idx * 15);
            }
          });
        }

        return { ...prev, positions: reevaluated };
      });

      // Autopilot Execution Check (0ms Human Latency)
      executeAutopilotOrder(result);
    });

    return () => {
      unsubscribe();
      stopLoop();
    };
  }, [selectedPair, timeframe, fetchMarketData, fetchOpportunities, executeAutopilotOrder]);

  // 5b. Dedicated 15-Second Multi-Desk Institutional Recalibration Engine
  // Automatically triggers every 15 SECONDS to synthesize data across all core analytical engines:
  // Technical (525+ strategies), Fundamental (525+ models across 8 orthogonal families), Candlestick (120+ patterns), News (38 wires), Intermarket, Order Flow, and Risk Management
  useEffect(() => {
    const recalibrationTimer = setInterval(() => {
      const activePair = selectedPairRef.current;
      if (MarketSessionManager.isMarketFrozen(activePair)) {
        return;
      }

      // 🔒 Immutable Entry Lock Guard: Never purge or shift an active locked trade until formal exit
      if (stateLatchingEngine.hasActiveLockedTrade(activePair)) {
        return;
      }

      // Expire old latch and trigger instant 5-desk high-confluence synthesis
      stateLatchingEngine.purgeLatch(activePair);

      triggerSwarm(activePair, timeframe, candles).then((freshConsensus) => {
        if (freshConsensus && freshConsensus.pair === selectedPairRef.current) {
          setConsensus(freshConsensus);
          const isHighConfluence =
            freshConsensus.confluenceGrade === 'A+' ||
            freshConsensus.confluenceGrade === 'A' ||
            freshConsensus.confluenceGrade === 'B';

          if (freshConsensus.agents?.news?.breakingAlert && freshConsensus.agents.news.breakingAlert !== lastBreakingNewsRef.current) {
            lastBreakingNewsRef.current = freshConsensus.agents.news.breakingAlert;
            showNotification(`🚨 BREAKING NEWS ALERT: ${freshConsensus.agents.news.breakingAlert}`);
          }

          if (isHighConfluence && freshConsensus.unifiedDecision.direction !== 'HOLD') {
            showNotification(
              `⚡ 15s RECALIBRATION: High-confluence synthesis updated across 5 engines [Grade ${freshConsensus.confluenceGrade} • ${freshConsensus.unifiedDecision.direction}].`
            );
          }
        }
      }).catch(err => {
        console.warn('[15s Recalibration] Error executing cycle:', err);
      });
    }, 15000); // Institutional 15-second cadence

    return () => clearInterval(recalibrationTimer);
  }, [selectedPair, timeframe, candles, triggerSwarm, showNotification]);

  // 6. Unidirectional Live Market Data Feed Engine (Single Source of Truth)
  useEffect(() => {
    // Start authoritative real-time live ticker + 1s TradingView SSE bus (every 1.0s)
    const stopTicker = LiveMarketFeedManager.startLiveFeed(selectedPair, timeframe, 1000);

    // Sync full multi-asset TradingView rates every second so TickerBar & Portfolio MTM match live TV quotes
    const unsubscribeRates = LiveMarketFeedManager.subscribeRates((liveRates) => {
      const pair = selectedPairRef.current;
      const livePrice = LiveMarketFeedManager.getCanonicalPrice(pair);
      setRates(prevRates =>
        LiveMarketFeedManager.synchronizeRates(liveRates.length > 0 ? liveRates : prevRates, pair, livePrice)
      );
    });

    // Periodic Scanner Opportunity Matrix sync while market is unfrozen (every 5s)
    const scannerTimer = setInterval(() => {
      if (!MarketSessionManager.isMarketFrozen(selectedPairRef.current)) {
        void fetchOpportunities();
      }
    }, 5000);

    const unsubscribe = LiveMarketFeedManager.subscribe((event) => {
      if (event.pair !== selectedPairRef.current || event.timeframe !== timeframe) return;

      // Track live WebSocket heartbeat and previous price for circuit breaker
      lastWebSocketHeartbeatRef.current = Date.now();
      previousPriceRef.current = event.livePrice;

      // 1. Update chart candles with live tick in-place (visual rendering remains pristine)
      setCandles(event.candles);

      // 2. Synchronize TickerBar rates
      setRates(prevRates => LiveMarketFeedManager.synchronizeRates(prevRates, selectedPairRef.current, event.livePrice));

      // 3. Dynamically calibrate Swarm Matrix & Unified Decision Banner
      setConsensus(prev => (prev && prev.pair === selectedPairRef.current) ? LiveMarketFeedManager.calibrateSwarmConsensus(prev, event.livePrice) : null);

      // 4. Dynamically calibrate active position values, P&L, and Second-by-Second Technical/Fundamental Invalidation
      setPortfolio(prev => {
        const { positions: calibratedPositions, totalOpenPnl } = 
          LiveMarketFeedManager.calibratePositions(prev.positions, (sym) => {
            if (sym === selectedPair) return event.livePrice;
            return LiveMarketFeedManager.getCanonicalPrice(sym);
          });

        // 🛡️ Evaluate second-by-second technical & fundamental health on every running position
        const updatedPositions = calibratedPositions.map(pos => {
          const symPrice = pos.symbol === selectedPair ? event.livePrice : LiveMarketFeedManager.getCanonicalPrice(pos.symbol);
          const symCandles = pos.symbol === selectedPair ? event.candles : LiveMarketFeedManager.getCanonicalCandles(pos.symbol, timeframe);
          const invStatus = tradeInvalidationEngine.evaluatePosition(
            pos,
            symPrice,
            symCandles,
            pos.symbol === selectedPair ? consensus : null
          );

          // Real-time parameter sync: Breakeven lock & Target compression
          const isBreakeven = invStatus.isBreakevenLocked || pos.isBreakevenLocked;
          const isCompressed = invStatus.targetCompressed || pos.targetCompressed;

          return {
            ...pos,
            stopLoss: invStatus.trailedStopLoss || pos.stopLoss,
            takeProfit: invStatus.compressedTakeProfit || pos.takeProfit,
            isBreakevenLocked: isBreakeven,
            trailingStopActive: isBreakeven,
            targetCompressed: isCompressed,
            structuralOverrideTriggered: invStatus.structuralOverrideTriggered,
            invalidation: invStatus,
          };
        });

        // 🛡️ Hard Automated Stop-Loss, Take-Profit, 1.5% Per-Trade & 3.0% Max Daily Drawdown Flattening (ALL Execution Modes)
        const activeMaxDrawdown = Math.min(3.0, riskConfigRef.current.maxDailyDrawdownPercent || 3.0);
        const activeMaxTradeRisk = Math.min(1.5, riskConfigRef.current.maxRiskPerTradePercent || 1.5);
        const enforcement = unifiedLedgerService.evaluateAndEnforcePositions({
          positions: updatedPositions,
          balance: prev.balance,
          dailyStartingBalance: prev.dailyStartingBalance || prev.balance,
          maxDailyDrawdownPercent: activeMaxDrawdown,
          maxPerTradeRiskPercent: activeMaxTradeRisk,
          resolvePrice: (sym) => sym === selectedPair ? event.livePrice : LiveMarketFeedManager.getCanonicalPrice(sym),
        });

        if (enforcement.closedEvents.length > 0) {
          enforcement.closedEvents.forEach((ev, idx) => {
            setTimeout(() => {
              handleClosePositionRef.current?.(
                ev.positionId,
                ev.reason,
                [
                  ev.reason === 'MAX_DRAWDOWN_FLATTEN'
                    ? `Account Drawdown ${enforcement.drawdownPercent}% breached hard cap ${activeMaxDrawdown}%`
                    : ev.reason === 'MAX_PER_TRADE_RISK_FLATTEN'
                    ? `Position loss breached immutable ${activeMaxTradeRisk}% per-trade risk ceiling`
                    : `${ev.reason} triggered automatically at ${ev.exitPrice}`,
                ],
                ev.exitPrice
              );
            }, idx * 15);
          });

          if (Date.now() - lastRiskSyncRef.current > 2000) {
            lastRiskSyncRef.current = Date.now();
            fetch('/api/execution/enforce-risk', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                positions: updatedPositions,
                balance: prev.balance,
                dailyStartingBalance: prev.dailyStartingBalance || prev.balance,
                maxDailyDrawdownPercent: activeMaxDrawdown,
                maxPerTradeRiskPercent: activeMaxTradeRisk,
              }),
            }).catch(() => {});
          }
        }

        // ⚡ Paramount Structural Override & Invalidation Exit (FULL_AUTOPILOT & SEMI_AUTONOMOUS)
        if (executionModeRef.current === 'FULL_AUTOPILOT' || executionModeRef.current === 'SEMI_AUTONOMOUS') {
          updatedPositions.forEach((pos, idx) => {
            const symPrice = pos.symbol === selectedPair ? event.livePrice : LiveMarketFeedManager.getCanonicalPrice(pos.symbol);
            const isInvalidationPriceBreached = pos.invalidationPriceLevel && (
              (pos.type === 'BUY' && symPrice <= pos.invalidationPriceLevel) ||
              (pos.type === 'SELL' && symPrice >= pos.invalidationPriceLevel)
            );

            if (pos.invalidation?.structuralOverrideTriggered || isInvalidationPriceBreached) {
              const reasons = [
                ...(pos.invalidation?.allReasons || []),
                isInvalidationPriceBreached ? `Explicit Invalidation Level Breached: Price ${symPrice} breached ${pos.invalidationPriceLevel}` : ''
              ].filter(Boolean);
              setTimeout(() => {
                handleClosePositionRef.current?.(pos.id, 'PARAMOUNT_STRUCTURAL_OVERRIDE', reasons);
              }, (enforcement.closedEvents.length + idx) * 15);
            } else if (pos.invalidation?.isInvalidated && (pos.invalidation.urgency === 'HIGH' || pos.invalidation.urgency === 'CRITICAL')) {
              setTimeout(() => {
                handleClosePositionRef.current?.(pos.id, 'INVALIDATION_AUTO_CLOSE', pos.invalidation?.allReasons);
              }, (enforcement.closedEvents.length + idx) * 15);
            }
          });
        }

        const updated = {
          ...prev,
          equity: enforcement.updatedEquity,
          positions: updatedPositions,
          freeMargin: Math.max(0, prev.balance - prev.marginUsed + totalOpenPnl),
        };
        unifiedLedgerService.syncPortfolioState(updated, riskConfigRef.current.maxDailyDrawdownPercent || 4.0);
        BrowserStorageManager.savePortfolio(updated);
        return updated;
      });
    });

    return () => {
      clearInterval(scannerTimer);
      unsubscribeRates();
      unsubscribe();
      stopTicker();
    };
  }, [selectedPair, timeframe, fetchOpportunities]);

  // Handle Pair Switch with comprehensive state invalidation & reactive propagation
  const handleSelectPair = useCallback(async (newPair: CurrencyPair) => {
    if (!newPair || newPair === selectedPairRef.current) return;

    // 1. Immediately invalidate stale consensus to prevent displaying legacy metrics (e.g. Gold floors/ceilings)
    setConsensus(null);
    setIsAnalyzing(true);

    // 2. Synchronously purge state latches ONLY if no active trade entry is locked
    if (!stateLatchingEngine.hasActiveLockedTrade(selectedPairRef.current)) {
      stateLatchingEngine.purgeLatch(selectedPairRef.current);
    }
    if (!stateLatchingEngine.hasActiveLockedTrade(newPair)) {
      stateLatchingEngine.purgeLatch(newPair);
    }

    // 3. Immediately synthesize initial canonical candles for 0ms visual latency
    let newCandles = LiveMarketFeedManager.getCanonicalCandles(newPair, timeframe);
    if (!newCandles || newCandles.length === 0) {
      newCandles = generateCandles(newPair, timeframe, 60);
      LiveMarketFeedManager.setCanonicalFeed(newPair, timeframe, newCandles);
    }
    setCandles(newCandles);

    // 4. Update selected pair, ref, segment, and session freeze state atomically
    MarketSessionManager.setSimulationOverride(false);
    setSelectedPair(newPair);
    selectedPairRef.current = newPair;
    const newSegment = getMarketSegmentForSymbol(newPair);
    setMarketSegment(newSegment);
    const nextSession = MarketSessionManager.getMarketSessionInfo(newPair);
    setSessionInfo(nextSession);
    setIsMarketFrozen(nextSession.isFrozen);

    // 5. Update tradingStore Single Source of Truth (non-blocking: handleSelectPair owns network + swarm fetch)
    tradingStore.setActivePair(newPair, false);

    // 6. Notify Autonomous Swarm and Live Feed of instrument switch
    AutonomousSwarmEngine.updateScope(newPair, timeframe);
    LiveMarketFeedManager.startLiveFeed(newPair, timeframe, 1000);

    // 7. Trigger immediate fetch & swarm cycle strictly against freshly fetched candles
    try {
      await fetchMarketData(newPair, timeframe);
      if (selectedPairRef.current !== newPair) return;
      const latestCandles = LiveMarketFeedManager.getCanonicalCandles(newPair, timeframe);
      const fresh = await triggerSwarm(newPair, timeframe, latestCandles);
      if (selectedPairRef.current === newPair && fresh) {
        setConsensus(fresh);
      }
    } finally {
      if (selectedPairRef.current === newPair) {
        setIsAnalyzing(false);
      }
    }
  }, [timeframe, fetchMarketData, triggerSwarm]);

  // Handle Market Segment Switch (Forex vs Metals vs Indian Market)
  const handleSelectMarketSegment = useCallback((newSegment: MarketSegment) => {
    setMarketSegment(newSegment);
    tradingStore.setMarketSegment(newSegment);
  }, []);

  // Handle Timeframe Switch
  const handleSelectTimeframe = useCallback((newTf: TimeFrame) => {
    setTimeframe(newTf);
    tradingStore.setTimeframe(newTf);
  }, []);

  // Toggle execution mode
  const handleToggleExecutionMode = () => {
    setExecutionMode(prev => {
      let next: ExecutionMode = 'MANUAL';
      if (prev === 'MANUAL') next = 'SEMI_AUTONOMOUS';
      else if (prev === 'SEMI_AUTONOMOUS') next = 'FULL_AUTOPILOT';
      BrowserStorageManager.saveExecutionMode(next);
      fetch('/api/mt5-bridge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'SAVE_CONFIG',
          config: { enabled247: next === 'FULL_AUTOPILOT' },
        }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((json) => {
          if (json?.config) setModule25Config(json.config);
        })
        .catch(() => {});
      return next;
    });
  };

  // Force Scrape 38 Financial Websites on demand
  const handleForceScrape = async () => {
    setIsScrapingNews(true);
    try {
      await fetch(`/api/news?symbol=${encodeURIComponent(selectedPair)}`);
      await triggerSwarm(selectedPair, timeframe);
      showNotification(`38 Financial Websites & Institutional Wires freshly scraped for ${selectedPair}`);
    } catch (e) {
      console.error(e);
    } finally {
      setIsScrapingNews(false);
    }
  };

  // Handle custom debate prompt (persistent scenario injection)
  const handleCustomDebatePrompt = async (prompt: string) => {
    setIsDebating(true);
    try {
      const res = await fetch('/api/debate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pair: selectedPair,
          timeframe,
          candles,
          scenario: prompt,
        }),
      });
      const json = await res.json();
      if (json.success && json.data && consensus) {
        setConsensus({
          ...consensus,
          debateTranscript: json.data.transcript,
          debateSynthesis: json.data.synthesis || consensus.debateSynthesis,
          executionSignal: json.data.executionSignal || consensus.executionSignal,
        });
        if (json.data.activeScenario) {
          setActiveDebateScenario(json.data.activeScenario);
          const dir = json.data.terminalNode?.directive || 'PROCESSED';
          showNotification(`Scenario Active: "${prompt}" (Directive: ${dir.replace('_', ' ')})`);
        }
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsDebating(false);
    }
  };

  // Handle clearing active debate scenario (resetting to baseline consensus)
  const handleClearDebateScenario = async () => {
    setIsDebating(true);
    try {
      setActiveDebateScenario(null);
      const res = await fetch('/api/debate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pair: selectedPair,
          timeframe,
          candles,
          resetScenario: true,
        }),
      });
      const json = await res.json();
      if (json.success && json.data && consensus) {
        setConsensus({
          ...consensus,
          debateTranscript: json.data.transcript,
          debateSynthesis: json.data.synthesis || consensus.debateSynthesis,
          executionSignal: json.data.executionSignal || consensus.executionSignal,
        });
        showNotification('Debate Scenario Cleared — Restored to Baseline Market Conditions');
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsDebating(false);
    }
  };

  // Handle Risk-Mitigation Modification
  const handleApplyRiskModification = (thresholds: DebatePriceThresholds) => {
    if (!consensus) return;
    setConsensus({
      ...consensus,
      executionSignal: {
        ...consensus.executionSignal,
        lots: thresholds.positionSizeLots,
        stopLoss: thresholds.stopLoss,
        takeProfit: thresholds.takeProfit,
        riskReward: thresholds.riskRewardRatio,
        riskAmountUsd: thresholds.maxLossUsd,
        status: 'READY',
      },
    });

    // If an open position exists for this symbol, modify its stop-loss and take-profit
    const existingPos = portfolio.positions.find(p => p.symbol === selectedPair);
    if (existingPos) {
      const updatedPositions = portfolio.positions.map(p => {
        if (p.symbol === selectedPair) {
          return {
            ...p,
            stopLoss: thresholds.stopLoss,
            takeProfit: thresholds.takeProfit,
          };
        }
        return p;
      });
      setPortfolio({
        ...portfolio,
        positions: updatedPositions,
      });
      BrowserStorageManager.savePortfolio({
        ...portfolio,
        positions: updatedPositions,
      });
    }

    showNotification(`Risk-Mitigation Applied: Stop tightened to ${thresholds.stopLoss}, Lots scaled to ${thresholds.positionSizeLots}`);
  };

  // Handle Strategic Exit / Abort Order
  const handleStrategicExit = () => {
    const openPos = portfolio.positions.find(p => p.symbol === selectedPair);
    if (openPos) {
      handleClosePosition(openPos.id);
      showNotification(`Strategic Exit Executed: Open position on ${selectedPair} closed to preserve capital.`);
    }

    if (consensus) {
      setConsensus({
        ...consensus,
        executionSignal: {
          ...consensus.executionSignal,
          authorized: false,
          orderType: 'NONE',
          status: 'VETOED',
        },
      });
    }

    if (!openPos) {
      showNotification(`Strategic Exit Mandated: Order execution aborted under scenario invalidation.`);
    }
  };

  // Execute Approved Trade into Simulated Portfolio (strictly calibrated against live chart feed)
  const handleExecuteTrade = () => {
    if (!consensus || !consensus.executionSignal.authorized) return;

    // 🛑 Fail-Safe Pause: Inhibit execution during stale market conditions (>1500ms)
    if (consensus.failSafePauseActive || (consensus.streamLatencyMs && consensus.streamLatencyMs > 1500)) {
      showNotification(`🛑 FAIL-SAFE PAUSE ENGAGED: Live WebSocket stream latency exceeds threshold (${consensus.streamLatencyMs || 1500}ms > 1500ms). Execution locked to prevent stale-state fills.`);
      return;
    }

    // 🏛️ SSOT Architectural Gatekeeper Check:
    // Actionable trade execution is derived EXCLUSIVELY from the Autonomous 8-Agent Debate and Consensus Chamber
    if (consensus.chiefRiskManagerUnifiedDirective && consensus.chiefRiskManagerUnifiedDirective.institutionalClearanceStatus === 'FAIL_SAFE_PAUSED') {
      showNotification(`🛑 SSOT GATEKEEPER LOCK: 8-Agent Consensus Chamber clearance paused due to stale data.`);
      return;
    }

    const signal = consensus.executionSignal;

    // 1. Strict API Rate Limiter
    const rateCheck = executionTelemetryEngine.checkApiRateLimit();
    if (!rateCheck.allowed) {
      showNotification(`ORDER HALTED: ${rateCheck.reason}`);
      return;
    }

    // 2. 🛡️ Mandatory Atomic Pre-Execution Verification Gate (Identical Tick)
    // Evaluates risk management completeness, real-time bid/ask decoupling,
    // tick slippage guardrails, and contradictory news wire sentiment inversions atomically on the identical tick.
    const verification = preExecutionVerificationEngine.verifyAtomicTickExecution({
      consensus,
      accountBalance: portfolio.balance,
      freeMargin: portfolio.freeMargin,
      proposedLots: signal.lots,
      maxAllowedDeviationPercent: 0.05,
      priceLockedZeroSlippage: true,
    });

    if (verification.action !== 'DISPATCH_ORDER') {
      showNotification(`🛑 ATOMIC PRE-EXECUTION ABORT: ${verification.abortReason}`);
      if (verification.action === 'ABORT_AND_RECALIBRATE') {
        // Trigger immediate re-evaluation of swarm on fresh tick
        triggerSwarm(selectedPair, timeframe);
      }
      return;
    }

    const liveFillPrice = verification.liveFillPrice;
    const tradeType = verification.orderType;
    let executionLots = verification.proportionalLotSize;

    const chiefAudit = consensus.chiefReviewerAudit;
    if (chiefAudit?.contradictionResolution.resolutionAction === 'REDUCE_SIZE_50_PERCENT') {
      executionLots = Math.max(0.01, Number((executionLots * 0.50).toFixed(2)));
    }

    // 3. Circuit Breaker Mechanism Evaluation
    const cbCheck = executionTelemetryEngine.evaluateCircuitBreaker(
      portfolio,
      liveFillPrice,
      previousPriceRef.current || liveFillPrice
    );
    if (cbCheck.isTripped) {
      showNotification(`CIRCUIT BREAKER: ${cbCheck.reason}`);
      return;
    }

    const reqTimestamp = Date.now() - 32;

    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    // Strict Mathematical Invariant: Guarantee Stop Loss & Target orientation relative to real-time fill
    let executionStopLoss = signal.stopLoss;
    let executionTakeProfit = signal.takeProfit;

    if (tradeType === 'SELL') {
      if (executionStopLoss <= liveFillPrice) {
        const stopDist = Math.abs(signal.entry - signal.stopLoss) || (liveFillPrice * 0.004);
        executionStopLoss = Number((liveFillPrice + stopDist).toFixed(5));
      }
      if (executionTakeProfit >= liveFillPrice) {
        const targetDist = Math.abs(signal.takeProfit - signal.entry) || (liveFillPrice * 0.008);
        executionTakeProfit = Number((liveFillPrice - targetDist).toFixed(5));
      }
    } else {
      if (executionStopLoss >= liveFillPrice) {
        const stopDist = Math.abs(signal.entry - signal.stopLoss) || (liveFillPrice * 0.004);
        executionStopLoss = Number((liveFillPrice - stopDist).toFixed(5));
      }
      if (executionTakeProfit <= liveFillPrice) {
        const targetDist = Math.abs(signal.takeProfit - signal.entry) || (liveFillPrice * 0.008);
        executionTakeProfit = Number((liveFillPrice + targetDist).toFixed(5));
      }
    }

    const explicitInvalidation = chiefAudit?.explicitInvalidationCriteria || 
      `MANDATORY INVALIDATION: Immediate exit if ${tradeType === 'BUY' ? 'price breaches S1 structural floor' : 'price breaches R1 structural ceiling'} or confirmed CHoCH occurs.`;
    const invalidationPriceLevel = chiefAudit?.invalidationPriceLevel || executionStopLoss;

    const newPosition: Position = {
      id: `pos-${Date.now()}`,
      symbol: signal.symbol,
      type: tradeType,
      lots: executionLots,
      entryPrice: liveFillPrice,
      currentPrice: liveFillPrice,
      stopLoss: executionStopLoss,
      takeProfit: executionTakeProfit,
      initialStopLoss: executionStopLoss,
      initialTakeProfit: executionTakeProfit,
      openTime: timeStr,
      pnl: 0,
      pnlPercent: 0,
      riskReward: signal.riskReward,
      isBreakevenLocked: false,
      trailingStopActive: false,
      targetCompressed: false,
      confidenceAtEntry: consensus.overallConfidence || 80,
      explicitInvalidationCriteria: explicitInvalidation,
      invalidationPriceLevel,
      chiefReviewerSignature: chiefAudit?.gatekeeperSignature,
      executionBidAsk: {
        bid: verification.liveBid,
        ask: verification.liveAsk,
        spread: verification.spreadPips,
        executionSide: tradeType === 'BUY' ? 'ASK' : 'BID',
        fillPrice: liveFillPrice,
      },
      atomicVerification: verification,
    };

    const marginUsedForTrade = computeInstrumentMarginUsd(signal.symbol, executionLots, liveFillPrice, 30);
    const updatedPositions = [newPosition, ...portfolio.positions];
    const openPnlAfterOpen = updatedPositions.reduce((s, p) => s + (p.pnl || 0), 0);
    const updatedEquity = Number((portfolio.balance + openPnlAfterOpen).toFixed(2));
    const newMarginUsed = Number((portfolio.marginUsed + marginUsedForTrade).toFixed(2));
    const updatedFreeMargin = Math.max(0, Number((updatedEquity - newMarginUsed).toFixed(2)));

    const updatedPortfolio: PortfolioState = {
      ...portfolio,
      equity: updatedEquity,
      positions: updatedPositions,
      marginUsed: newMarginUsed,
      freeMargin: updatedFreeMargin,
    };

    setPortfolio(updatedPortfolio);
    const activeDdCap = Math.min(3.0, riskConfigRef.current.maxDailyDrawdownPercent || 3.0);
    unifiedLedgerService.syncPortfolioState(updatedPortfolio, activeDdCap);
    BrowserStorageManager.savePortfolio(updatedPortfolio);
    fetch('/api/ledger', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        portfolio: updatedPortfolio,
        maxDailyDrawdownPercent: activeDdCap,
      }),
    }).catch(() => {});

    // 📓 Persistent Trading Journal: Auto-log entry credentials, stop-loss ratios & trade parameters
    JournalStorageManager.recordTradeOpen(newPosition, consensus, executionMode);

    // 🔒 Immutable Entry Lock: Freeze triggered entry, SL & TP until formal exit conditions are met
    stateLatchingEngine.lockActiveTradeEntry(signal.symbol, {
      tradeId: newPosition.id,
      direction: newPosition.type,
      entryPrice: newPosition.entryPrice,
      stopLoss: newPosition.stopLoss,
      takeProfit: newPosition.takeProfit,
      riskReward: newPosition.riskReward,
      lots: newPosition.lots,
      grade: consensus?.confluenceGrade,
      winProbabilityPercent: consensus?.latchedState?.winProbabilityPercent,
    });

    // 📡 Dedicated Execution Latency & Slippage Logger
    executionTelemetryEngine.logTradeExecution({
      symbol: signal.symbol,
      direction: tradeType,
      lots: executionLots,
      targetEntry: signal.entry,
      filledEntry: liveFillPrice,
      requestTimestamp: reqTimestamp,
      confirmTimestamp: Date.now(),
    });

    showNotification(`ORDER EXECUTED: ${newPosition.type} ${executionLots} Lots on ${signal.symbol} @ ${liveFillPrice} (0-Drift Validated Lock)`);

    // Mirror manual execution immediately to Module 25 MT5 Bridge when enabled
    if (module25ConfigRef.current?.mt5?.replicateManualTrades !== false) {
      fetch('/api/mt5-bridge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'REPLICATE_ORDER',
          order: {
            qriPositionId: newPosition.id,
            symbol: newPosition.symbol,
            side: newPosition.type,
            lots: newPosition.lots,
            lockedEntryPrice: newPosition.entryPrice,
            stopLoss: newPosition.stopLoss,
            takeProfit: newPosition.takeProfit,
            grade: consensus.confluenceGrade,
          },
        }),
      }).catch(() => {});
    }
  };

  // Close Position & Save to Local Browser Storage (calibrated against live chart feed & atomic against double-close)
  const handleClosePosition = (
    posId: string,
    exitReason?: string,
    invalidationTriggers?: string[],
    overrideExitPrice?: number
  ) => {
    if (closingIdsRef.current.has(posId)) return;
    closingIdsRef.current.add(posId);

    let closedPos: Position | null = null;
    let liveExitPrice = 0;
    let finalPnl = 0;

    setPortfolio(prev => {
      const pos = prev.positions.find(p => p.id === posId);
      if (!pos) {
        closingIdsRef.current.delete(posId);
        return prev;
      }

      closedPos = pos;
      liveExitPrice = typeof overrideExitPrice === 'number' && overrideExitPrice > 0
        ? overrideExitPrice
        : LiveMarketFeedManager.getCanonicalPrice(pos.symbol);

      finalPnl = unifiedLedgerService.computePositionPnlUsd(
        pos.symbol,
        pos.type,
        pos.lots,
        pos.entryPrice,
        liveExitPrice
      );

      const updatedPositions = prev.positions.filter(p => p.id !== posId);
      const newBalance = Number((prev.balance + finalPnl).toFixed(2));
      const marginFreed = (pos.lots * 100000) / 30;
      const newMarginUsed = Math.max(0, prev.marginUsed - marginFreed);
      const remainingOpenPnl = updatedPositions.reduce((s, p) => s + (p.pnl || 0), 0);
      const newEquity = Number((newBalance + remainingOpenPnl).toFixed(2));

      const now = new Date();
      const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const isAutoInvalidation = exitReason === 'INVALIDATION_AUTO_CLOSE';
      const notes = isAutoInvalidation
        ? `⚡ Autonomous Exit on Invalidation: Closed at ${liveExitPrice}. ${finalPnl >= 0 ? `Small profit of +$${finalPnl.toFixed(2)} locked` : `Capital preserved (Loss: -$${Math.abs(finalPnl).toFixed(2)})`}. Reasons: ${invalidationTriggers?.join(' | ') || 'Technical/Fundamental Invalidation'}`
        : `Position closed (${exitReason || 'MANUAL_CLOSE'}) at ${liveExitPrice}. Realized P&L: $${finalPnl.toFixed(2)}.`;

      const historyItem: TradeHistoryItem = {
        id: `th-${Date.now()}-${posId.slice(-4)}`,
        symbol: pos.symbol,
        type: pos.type,
        lots: pos.lots,
        entryPrice: pos.entryPrice,
        exitPrice: liveExitPrice,
        stopLoss: pos.stopLoss,
        takeProfit: pos.takeProfit,
        openTime: pos.openTime,
        closeTime: timeStr,
        pnl: finalPnl,
        outcome: (finalPnl > 0 ? 'WIN' : finalPnl < 0 ? 'LOSS' : 'SCRATCH') as 'WIN' | 'LOSS' | 'SCRATCH',
        riskManagerVerdict: 'APPROVED' as const,
        strategyNotes: notes,
        exitReason: exitReason || 'MANUAL_CLOSE',
        invalidationTriggers: invalidationTriggers || [],
      };

      const updatedPortfolio: PortfolioState = {
        ...prev,
        balance: newBalance,
        equity: newEquity,
        positions: updatedPositions,
        marginUsed: newMarginUsed,
        freeMargin: Math.max(0, newEquity - newMarginUsed),
        tradeHistory: [historyItem, ...prev.tradeHistory],
      };

      unifiedLedgerService.syncPortfolioState(updatedPortfolio, riskConfigRef.current.maxDailyDrawdownPercent || 4.0);
      BrowserStorageManager.savePortfolio(updatedPortfolio);
      fetch('/api/ledger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          portfolio: updatedPortfolio,
          maxDailyDrawdownPercent: riskConfigRef.current.maxDailyDrawdownPercent || 4.0,
        }),
      }).catch(() => {});

      return updatedPortfolio;
    });

    setTimeout(() => closingIdsRef.current.delete(posId), 300);
    if (!closedPos) return;
    const pos: Position = closedPos;
    const isAutoInvalidation = exitReason === 'INVALIDATION_AUTO_CLOSE';

    // 📓 Immutable Event-Driven Data Bus: Transmit complete execution payload directly to journal
    const closeResult = JournalStorageManager.recordTradeClose(
      pos,
      liveExitPrice,
      finalPnl,
      finalPnl > 0 ? 'WIN' : finalPnl < 0 ? 'LOSS' : 'SCRATCH',
      {
        exitReason: exitReason || 'MANUAL_CLOSE',
        invalidationTriggers: invalidationTriggers || [],
        pos,
      }
    );

    // 🔬 Diagnostic Reasoning Engine: Instant notification when recursive audit synthesizes a new failure rule
    if (finalPnl < 0 && closeResult.diagnosticAudit) {
      const audit = closeResult.diagnosticAudit;
      showNotification(
        `🔬 DIAGNOSTIC AUDIT: ${audit.failureClassification.replace('_', ' ')} isolated on ${pos.symbol}. Dynamically synthesized Operative Rule #${audit.ruleIndex} into Knowledge Base.`
      );
    }

    const pnlPrefix = finalPnl >= 0 ? '+' : '';
    const alertMsg = isAutoInvalidation
      ? `⚡ AUTONOMOUS EXIT ON INVALIDATION: Closed ${pos.symbol} @ ${liveExitPrice} | P&L: ${pnlPrefix}$${finalPnl.toFixed(2)} (${finalPnl >= 0 ? 'Small profit secured' : 'Capital preserved'})`
      : `CLOSED POSITION (${exitReason || 'MANUAL'}): ${pos.symbol} @ ${liveExitPrice} | Realized P&L: ${pnlPrefix}$${finalPnl.toFixed(2)}`;

    showNotification(alertMsg);

    // Real-Time Liquidity Re-Synchronization: Formal exit unlocks immutable entry lock and enables fresh setup derivation
    stateLatchingEngine.unlockOnFormalExit(pos.symbol, exitReason || 'MANUAL_CLOSE', pos.id);
    if (pos.symbol === selectedPair) {
      triggerSwarm(selectedPair, timeframe, candles);
    }
  };
  handleClosePositionRef.current = handleClosePosition;

  const handleForceRecalibrate = useCallback(() => {
    stateLatchingEngine.forceRecalibrate(selectedPair);
    triggerSwarm(selectedPair, timeframe, candles);
    showNotification(`⚡ State-latch released for ${selectedPair}. Recalibrating 5-agent swarm consensus.`);
  }, [selectedPair, timeframe, candles, triggerSwarm, showNotification]);

  const triggeredRules: KnowledgeRule[] = consensus ? consensus.knowledgeSummary.topConfluenceRules : [];

  return (
    <div className={`min-h-screen flex flex-col transition-colors duration-200 ${theme === 'light' ? 'bg-slate-50 text-slate-900' : 'bg-terminal-950 text-slate-100'} selection:bg-cyan-500/30 selection:text-cyan-200`}>
      {/* Toast Notification (pointer-events-none wrapper so background controls stay clickable) */}
      {notification && (
        <div className="fixed bottom-4 right-4 sm:bottom-5 sm:right-5 z-[60] pointer-events-none max-w-[calc(100vw-2rem)]">
          <div className="pointer-events-auto px-4 py-2.5 rounded-lg bg-emerald-600 text-white font-mono text-xs font-semibold shadow-2xl flex items-center gap-2 border border-emerald-400 animate-fade-in">
            <span className="w-2 h-2 rounded-full bg-white animate-ping shrink-0"></span>
            <span className="truncate">{notification}</span>
            <button
              type="button"
              onClick={() => setNotification(null)}
              className="ml-1 text-white/80 hover:text-white font-bold px-1"
              aria-label="Dismiss notification"
            >
              ×
            </button>
          </div>
        </div>
      )}

      {/* Main Header with Market Selector & 18-Source News Wire Tool */}
      <Header
        selectedPair={selectedPair}
        marketSegment={marketSegment}
        onSelectMarketSegment={handleSelectMarketSegment}
        timeframe={timeframe}
        onSelectPair={handleSelectPair}
        onSelectTimeframe={handleSelectTimeframe}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        portfolio={portfolio}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenScanner={() => setActiveTab('scanner')}
        onOpenCalendar={() => setActiveTab('calendar')}
        onOpenMonteCarlo={() => setActiveTab('var')}
        onOpenKnowledge={() => setActiveTab('knowledge')}
        onOpenNewsWire={() => setActiveTab('wire')}
        onOpenFirebase={() => setActiveTab('firebase')}
        onOpenJournal={() => setActiveTab('journals')}
        onOpenLeftDrawer={() => setIsLeftDrawerOpen((prev) => !prev)}
        isLeftDrawerOpen={isLeftDrawerOpen}
        isAnalyzing={isAnalyzing}
        onTriggerAnalysis={() => triggerSwarm(selectedPair, timeframe, candles)}
        activeSession={activeSession}
        executionMode={executionMode}
        onToggleExecutionMode={handleToggleExecutionMode}
        confluenceGrade={consensus?.confluenceGrade}
        isMarketFrozen={isMarketFrozen}
        sessionInfo={sessionInfo}
        onToggleFreeze={() => {
          const nextFreeze = !isMarketFrozen;
          if (nextFreeze) {
            MarketSessionManager.setManualFreeze(true);
            LiveMarketFeedManager.stopLiveFeed();
          } else {
            MarketSessionManager.setManualFreeze(false);
            const postClear = MarketSessionManager.getMarketSessionInfo(selectedPair);
            if (!postClear.isOpen) {
              MarketSessionManager.setSimulationOverride(true);
            }
            LiveMarketFeedManager.startLiveFeed(selectedPair, timeframe, 1500);
          }
          const updatedSession = MarketSessionManager.getMarketSessionInfo(selectedPair);
          setSessionInfo(updatedSession);
          setIsMarketFrozen(updatedSession.isFrozen);
          showNotification(updatedSession.isFrozen ? '❄️ Global State Freeze activated.' : '🟢 Trading resumed. Global State Unfrozen.');
        }}
        cycleNumber={consensus?.autonomousLoopTelemetry?.cycleNumber || swarmTelemetry?.cycleCount}
      />

      {/* Live Ticker Bar (Forex, Metals & Commodities, or Indian Markets) */}
      <TickerBar
        rates={rates}
        selectedPair={selectedPair}
        onSelectPair={handleSelectPair}
        marketSegment={marketSegment}
        isMarketFrozen={isMarketFrozen}
        sessionInfo={sessionInfo}
      />

      {/* Main Content Area - Strictly aligned to max-w-7xl container boundary with zoom stability */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-4 py-3 sm:py-4 space-y-4 zoom-block-stable">
        {/* ❄️ Global State Freeze upon Market Closure Banner */}
        {activeTab !== 'vision-atlas' && (activeTab as string) !== 'vision-atlas-lab' && (
          <MarketCloseFreezeBanner
            sessionInfo={sessionInfo}
            theme={theme}
            onToggleManualOverride={(override) => {
              const updatedSession = MarketSessionManager.getMarketSessionInfo(selectedPair);
              setSessionInfo(updatedSession);
              setIsMarketFrozen(updatedSession.isFrozen);
              if (updatedSession.isFrozen) {
                LiveMarketFeedManager.stopLiveFeed();
              } else {
                LiveMarketFeedManager.startLiveFeed(selectedPair, timeframe, 1500);
              }
              showNotification(override ? '🟢 State temporarily unfrozen for simulation.' : '❄️ State re-frozen.');
            }}
          />
        )}

        {/* Tab 00: Autonomous AI Ecosystem */}
        {activeTab === 'ecosystem' && (
          <AutonomousEcosystemDashboard
            selectedPair={selectedPair}
            timeframe={timeframe}
            onBackToTerminal={() => setActiveTab('terminal')}
          />
        )}

        {/* Tab 1: Terminal */}
        {activeTab === 'terminal' && (
          <div className="space-y-4">
            {/* 🌐 Dynamic Trading Session Clock Timeline & Overlap Matrix (Placed at the very top) */}
            <DynamicTradingSessionTimeline
              currentPair={selectedPair}
              theme={theme}
            />

            {/* 🌟 UNIFIED 5-ROLE BUY/SELL DECISION BANNER (Preserved Institutional Real-Time Engine Layer) */}
            {consensus && consensus.pair === selectedPair ? (
              <UnifiedDecisionBanner
                consensus={consensus}
                onExecuteTrade={handleExecuteTrade}
                onOpenNewsWire={() => setActiveTab('wire')}
                onOpenMonteCarlo={() => setActiveTab('var')}
                onOpenSequentialPipeline={() => setActiveTab('debate')}
                onForceRecalibrate={handleForceRecalibrate}
                isMarketFrozen={isMarketFrozen}
                sessionInfo={sessionInfo}
                theme={theme}
                suppressIntermediateModules={false}
              />
            ) : isAnalyzing ? (
              <div className="rounded-xl border border-cyan-500/20 bg-terminal-900/80 p-5 backdrop-blur-md flex flex-col sm:flex-row items-center justify-between gap-3 text-xs font-mono shadow-lg animate-pulse">
                <div className="flex items-center gap-3 text-cyan-400">
                  <RefreshCw className="h-5 w-5 animate-spin shrink-0" />
                  <div>
                    <span className="font-bold uppercase tracking-wider text-white block">
                      Recalibrating 5-Agent Swarm Consensus for {selectedPair}
                    </span>
                    <span className="text-slate-400 text-[11px]">
                      Purged legacy state latches • Evaluating 1,454 verified institutional technical, fundamental & candlestick rules...
                    </span>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded bg-cyan-500/10 text-cyan-300 border border-cyan-500/30 text-[10px] font-bold">
                  0ms RE-ANCHOR IN PROGRESS
                </span>
              </div>
            ) : null}

            {/* 🛡️ Active Running Entry Real-Time Invalidation Monitor */}
            {portfolio.positions.find(p => p.symbol === selectedPair) && (
              <ActiveEntryInvalidationBanner
                position={portfolio.positions.find(p => p.symbol === selectedPair)}
                onClosePosition={handleClosePosition}
                executionMode={executionMode}
              />
            )}

            {/* 🌐 Multi-Asset Real-Time Ingestion Layer & Normalized Pip Metrics */}
            <MultiAssetIngestionTelemetryCard
              selectedPair={selectedPair}
              onSelectPair={handleSelectPair}
              theme={theme}
            />

            {/* Candlestick Chart (OANDA Live Streaming or Swarm Matrix) */}
            <ChartView
              candles={candles}
              pair={selectedPair}
              timeframe={timeframe}
              stopLoss={consensus?.pair === selectedPair ? consensus.agents.risk.parameters.stopLoss : undefined}
              takeProfit={consensus?.pair === selectedPair ? consensus.agents.risk.parameters.takeProfit1 : undefined}
              entryPrice={consensus?.pair === selectedPair ? consensus.agents.risk.parameters.entryPrice : undefined}
              signalBias={consensus?.pair === selectedPair ? consensus.agents.technical.bias : undefined}
              indicators={consensus?.pair === selectedPair ? consensus.agents.technical.indicators : undefined}
              theme={theme}
            />

            {/* 📓 Active Pre-Trade Historical Journal Loss Review & Guardrails Desk */}
            <HistoricalJournalDesk
              selectedPair={selectedPair}
              onOpenJournalModal={() => setActiveTab('journals')}
              journalAnalysis={consensus?.pair === selectedPair ? consensus.journalAnalysis : undefined}
            />

            {/* 7 Specialized Agent Desks - Retained in DOM for full operational background execution, but hidden to declutter the Terminal UI */}
            {consensus && consensus.pair === selectedPair && (
              <div className="hidden" aria-hidden="true">
                <AgentSwarmPanel
                  technical={consensus.agents.technical}
                  fundamental={consensus.agents.fundamental}
                  forex={consensus.agents.forex}
                  news={consensus.agents.news}
                  risk={consensus.agents.risk}
                  orderFlow={consensus.agents.orderFlow}
                  candlestickPattern={consensus.agents.candlestickPattern}
                  chiefReviewerAudit={consensus.chiefReviewerAudit}
                  onExecuteTrade={handleExecuteTrade}
                  onOpenMonteCarlo={() => setActiveTab('var')}
                  onOpenNewsWire={() => setActiveTab('wire')}
                  telemetry={consensus.autonomousLoopTelemetry}
                  theme={theme}
                />
              </div>
            )}

            {/* Portfolio & Position Management (Saved in Local Browser) */}
            <PortfolioPanel
              portfolio={portfolio}
              onClosePosition={handleClosePosition}
              executionMode={executionMode}
              theme={theme}
            />
          </div>
        )}

        {/* Tab 03: Vision Atlas Lab - Multi-Factor Confluence & 1,454 Verified Institutional Strategies */}
        {(activeTab === 'vision-atlas' || (activeTab as string) === 'vision-atlas-lab') && (
          <VisionErrorBoundary
            title="Vision Atlas Lab Workspace"
            theme={theme}
            resetKey={`${selectedPair}-${timeframe}-${activeTab}`}
          >
            <VisionAtlasWorkspace
              pair={selectedPair}
              timeframe={timeframe}
              candles={candles}
              onSelectPair={handleSelectPair}
              onSelectTimeframe={handleSelectTimeframe}
              onClose={() => setActiveTab('terminal')}
              onOpenJournal={() => setActiveTab('journals')}
              onSyncToTerminal={(params) => {
                handleSelectPair(params.symbol);
                setActiveTab('terminal');
                showNotification(`VISION ATLAS SYNCED: ${params.direction} on ${params.symbol} loaded into Terminal.`);
              }}
              theme={theme}
              onToggleTheme={handleToggleTheme}
            />
          </VisionErrorBoundary>
        )}

        {/* Tab 2: Multi-Agent Trading Research Engine (All 16 Workflows) */}
        {activeTab === 'agent' && (
          <TradingResearchEngineDashboard
            initialSymbol={selectedPair}
            isMarketFrozen={isMarketFrozen}
            onSymbolChange={(sym) => {
              if (sym in BASE_PRICES) {
                handleSelectPair(sym as CurrencyPair);
              }
            }}
            onBackToTerminal={() => setActiveTab('terminal')}
          />
        )}

        {/* Tab 3: Historical Backtest */}
        {activeTab === 'backtest' && (
          <BacktestView defaultPair={selectedPair} onBackToTerminal={() => setActiveTab('terminal')} />
        )}

        {/* Tab 4: Persistent Trade Journals & Loss Attribution */}
        {activeTab === 'journals' && (
          <JournalModal
            isFullPage={true}
            onClose={() => setActiveTab('terminal')}
            selectedPair={selectedPair}
          />
        )}

        {/* Tab 5: 1,000-Path Monte Carlo Value-at-Risk Desk */}
        {activeTab === 'var' && (
          <MonteCarloModal
            isFullPage={true}
            onClose={() => setActiveTab('terminal')}
            monteCarlo={consensus?.pair === selectedPair ? consensus.agents.risk.monteCarlo : undefined}
            pair={selectedPair}
          />
        )}

        {/* Tab 5: Autonomous 8-Agent Debate & Consensus Chamber (Unified with 7-Stage Pipeline) */}
        {(activeTab === 'debate' || (activeTab as string) === 'five-agent-debate' || (activeTab as string) === 'seven-agent-debate' || (activeTab as string) === 'eight-agent-debate' || (activeTab as string) === 'sequential-pipeline' || (activeTab as string) === 'pipeline') && (
          <AgentDebateFeed
            messages={(consensus && consensus.pair === selectedPair) ? consensus.debateTranscript : []}
            candles={candles}
            pair={selectedPair}
            timeframe={timeframe}
            synthesis={(consensus && consensus.pair === selectedPair) ? consensus.debateSynthesis : undefined}
            activeScenario={activeDebateScenario}
            executionMode={executionMode}
            onExecuteTrade={handleExecuteTrade}
            onApplyModification={handleApplyRiskModification}
            onStrategicExit={handleStrategicExit}
            onSendCustomPrompt={handleCustomDebatePrompt}
            onClearScenario={handleClearDebateScenario}
            isDebating={isDebating}
            onBackToTerminal={() => setActiveTab('terminal')}
            theme={theme}
            pipeline={consensus?.sevenStagePipeline}
          />
        )}

        {/* Tab 7: 5-Role Institutional Architecture & System Governance */}
        {(activeTab === 'roles' || activeTab === 'architecture') && (
          <ArchitectureView onBackToTerminal={() => setActiveTab('terminal')} />
        )}

        {/* Tab 8: 38-Source Real-Time Financial Wire & Memory Stream */}
        {activeTab === 'wire' && (
          <NewsWireModal
            isFullPage={true}
            onClose={() => setActiveTab('terminal')}
            articles={consensus?.agents.news.recentHeadlines || []}
            sentimentScore={consensus?.agents.news.sentimentScore || 0}
            marketMood={consensus?.agents.news.marketMood || 'NEUTRAL'}
            symbol={selectedPair}
            onRefreshScrape={handleForceScrape}
            isScraping={isScrapingNews}
          />
        )}

        {/* Tab 09: Order Flow & Real-Time Price Action Analytics (Footprint & Volume Profile) */}
        {(activeTab === 'order-flow' || (activeTab as string) === 'orderflow') && (
          <OrderFlowDesk
            isFullPage={true}
            onClose={() => setActiveTab('terminal')}
            selectedPair={selectedPair}
            isMarketFrozen={isMarketFrozen}
            onSelectPair={handleSelectPair}
            onExecuteTrade={(trade) => {
              if (trade.symbol !== selectedPair) {
                handleSelectPair(trade.symbol);
                showNotification(`ORDER FLOW ROUTED: ${trade.symbol} loaded into 8-Agent Consensus Chamber for debate synthesis.`);
              } else {
                handleExecuteTrade();
              }
            }}
          />
        )}

        {/* Tab 9: Firebase Cloud Firestore Realtime State Sync & Diagnostics */}
        {activeTab === 'firebase' && (
          <FirebaseStatusModal
            isFullPage={true}
            onClose={() => setActiveTab('terminal')}
          />
        )}

        {/* Tab 10: Institutional Knowledge Base (1,454 Verified Rules) */}
        {activeTab === 'knowledge' && (
          <KnowledgeBaseModal
            isFullPage={true}
            onClose={() => setActiveTab('terminal')}
            activeTriggeredRules={triggeredRules}
          />
        )}

        {/* Tab 08: Institutional Macroeconomic Calendar */}
        {activeTab === 'calendar' && (
          <EconomicCalendarModal
            isFullPage={true}
            onClose={() => setActiveTab('terminal')}
            calendar={calendar}
          />
        )}

        {/* Tab 09: Dedicated Event-Driven Macro Intelligence and Execution Engine */}
        {(activeTab === 'macro-intelligence' || (activeTab as string) === 'macro-engine') && (
          <MacroIntelligenceDesk
            isFullPage={true}
            onClose={() => setActiveTab('terminal')}
            selectedPair={selectedPair}
            onSelectPair={handleSelectPair}
            onExecuteTrade={(tradeParams) => {
              if (tradeParams) {
                handleExecuteTrade();
                showNotification(`MACRO TRADE EXECUTED: ${tradeParams.direction} ${tradeParams.symbol} @ ${tradeParams.entry}`);
              }
            }}
            onSyncToTerminal={(params) => {
              handleSelectPair(params.symbol);
              setActiveTab('terminal');
              showNotification(`MACRO PARAMS SYNCED: ${params.direction} on ${params.symbol} loaded into Terminal.`);
            }}
          />
        )}

        {/* Tab 10: Multi-Asset Screener & Opportunity Scanner */}
        {activeTab === 'scanner' && (
          <OpportunityScannerModal
            isFullPage={true}
            onClose={() => setActiveTab('terminal')}
            opportunities={opportunities}
            onSelectPair={(pair) => {
              handleSelectPair(pair);
              setActiveTab('terminal');
            }}
            isScanning={isScanning}
            onRefreshScan={fetchOpportunities}
          />
        )}

        {/* Tab 15: Dedicated Ultra-Low Latency Scalping Module */}
        {activeTab === 'scalping' && (
          <ScalpingDesk
            isFullPage={true}
            pair={selectedPair}
            livePrice={LiveMarketFeedManager.getCanonicalPrice(selectedPair) || (candles && candles.length > 0 ? candles[candles.length - 1]?.close : undefined) || liveMarketAnchorConstraintEngine.getAuthoritativeSpotPrice(selectedPair)}
            consensus={consensus}
            onSelectPair={(pair) => {
              handleSelectPair(pair);
            }}
            onBackToTerminal={() => setActiveTab('terminal')}
            theme={theme}
          />
        )}

        {/* Tabs 16-24: Institutional Grade 50-Platform Expansion Suite (Strictly Additive) */}
        {typeof activeTab === 'string' && activeTab.startsWith('institutional-') && (
          <InstitutionalWorkspace
            initialSection={((): InstitutionalSuiteSection => {
              if (activeTab === 'institutional-microstructure') return 'microstructure';
              if (activeTab === 'institutional-macro') return 'macro';
              if (activeTab === 'institutional-pine-screener') return 'screener';
              if (activeTab === 'institutional-options') return 'options';
              if (activeTab === 'institutional-crypto') return 'crypto';
              if (activeTab === 'institutional-alt-data') return 'alt-data';
              if (activeTab === 'institutional-quant-bots') return 'quant';
              if (activeTab === 'institutional-risk-audit') return 'risk';
              return 'execution';
            })()}
            selectedPair={selectedPair}
            timeframe={timeframe}
            isMarketFrozen={isMarketFrozen}
            onSelectPair={handleSelectPair}
            onSyncToDebate={(scenarioNote) => {
              handleCustomDebatePrompt(scenarioNote);
              setActiveTab('debate');
              showNotification('INSTITUTIONAL CONFLUENCE INJECTED: Live institutional brief routed into 8-Agent Debate.');
            }}
            onBackToTerminal={() => setActiveTab('terminal')}
            onSectionChange={(nextSection) => {
              const mapSectionToTab: Record<InstitutionalSuiteSection, NavigationTab> = {
                execution: 'institutional-suite',
                microstructure: 'institutional-microstructure',
                macro: 'institutional-macro',
                screener: 'institutional-pine-screener',
                options: 'institutional-options',
                crypto: 'institutional-crypto',
                'alt-data': 'institutional-alt-data',
                quant: 'institutional-quant-bots',
                risk: 'institutional-risk-audit',
              };
              setActiveTab(mapSectionToTab[nextSection] || 'institutional-suite');
            }}
          />
        )}

        {/* Tab 25: MetaTrader 5 Direct Bridge, WhatsApp Live Alerts & 24/7 Full Autopilot */}
        {activeTab === 'mt5-autopilot' && (
          <MT5BridgeAutopilotDesk
            selectedPair={selectedPair}
            timeframe={timeframe}
            consensus={consensus}
            executionMode={executionMode}
            theme={theme}
            onConfigSynced={(cfg) => setModule25Config(cfg)}
            onSyncExecutionMode={(nextMode) => {
              setExecutionMode(nextMode);
              BrowserStorageManager.saveExecutionMode(nextMode);
            }}
            onBackToTerminal={() => setActiveTab('terminal')}
          />
        )}
      </main>

      {/* Settings Modal (Persisted in Firebase Cloud Firestore) */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        config={riskConfig}
        onSaveConfig={(newCfg) => {
          const clampedCfg: RiskManagerConfig = {
            ...newCfg,
            maxRiskPerTradePercent: Math.min(1.5, Math.max(0.2, newCfg.maxRiskPerTradePercent)),
            maxDailyDrawdownPercent: Math.min(3.0, Math.max(1.0, newCfg.maxDailyDrawdownPercent)),
            minRiskRewardRatio: Math.max(3.0, newCfg.minRiskRewardRatio),
          };
          setRiskConfig(clampedCfg);
          BrowserStorageManager.saveRiskConfig(clampedCfg);
          setPortfolio(prev => {
            const openPnl = prev.positions.reduce((s, p) => s + (p.pnl || 0), 0);
            const nextEq = Number((clampedCfg.accountBalance + openPnl).toFixed(2));
            const updated: PortfolioState = {
              ...prev,
              balance: clampedCfg.accountBalance,
              dailyStartingBalance: clampedCfg.accountBalance,
              equity: nextEq,
              freeMargin: Math.max(0, Number((nextEq - prev.marginUsed).toFixed(2))),
            };
            unifiedLedgerService.syncPortfolioState(updated, clampedCfg.maxDailyDrawdownPercent);
            BrowserStorageManager.savePortfolio(updated);
            fetch('/api/ledger', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                portfolio: updated,
                maxDailyDrawdownPercent: clampedCfg.maxDailyDrawdownPercent,
              }),
            }).catch(() => {});
            return updated;
          });
          showNotification('Risk parameters & unified capital ledger synchronized.');
        }}
      />

      {/* 🛡️ Risk Ratio Controller Modal (Dynamic Sizing & Zero-Veto Decoupling) */}
      <RiskRatioControllerModal
        isOpen={isRiskRatioControllerOpen}
        onClose={() => setIsRiskRatioControllerOpen(false)}
        onConfigSaved={() => {
          showNotification('Risk Ratio Controller: 7-Tier parameters saved & dynamic sizing updated.');
        }}
      />

      {/* 🧭 Collapsible Left-Hand Hamburger Navigation Drawer (14 Items with Hover Proximity Pullout) */}
      <LeftNavigationDrawer
        isOpen={isLeftDrawerOpen}
        onClose={() => setIsLeftDrawerOpen(false)}
        onOpen={() => setIsLeftDrawerOpen(true)}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onOpenJournal={() => setActiveTab('journals')}
        onOpenMonteCarlo={() => setActiveTab('var')}
        onOpenNewsWire={() => setActiveTab('wire')}
        onOpenFirebase={() => setActiveTab('firebase')}
        onOpenKnowledge={() => setActiveTab('knowledge')}
        onOpenScanner={() => setActiveTab('scanner')}
        onOpenCalendar={() => setActiveTab('calendar')}
        onOpenOrderFlow={() => setActiveTab('order-flow')}
        onOpenSequentialPipeline={() => setActiveTab('debate')}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenRiskRatioController={() => setIsRiskRatioControllerOpen(true)}
        executionMode={executionMode}
        onToggleExecutionMode={handleToggleExecutionMode}
        onTriggerAnalysis={() => triggerSwarm(selectedPair, timeframe, candles)}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        selectedPair={selectedPair}
      />
    </div>
  );
}
