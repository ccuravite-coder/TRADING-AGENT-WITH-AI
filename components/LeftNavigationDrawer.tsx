'use client';

import React, { useEffect, useState, useRef } from 'react';
import {
  Activity,
  Bot,
  History,
  BookOpen,
  Shield,
  MessageSquare,
  Layers,
  Radio,
  Cloud,
  Database,
  Radar,
  Calendar,
  Compass,
  X,
  Sun,
  Moon,
  ExternalLink,
  ChevronRight,
  TrendingUp,
  PlayCircle,
  Sliders,
  ShieldAlert,
  Zap,
  BarChart2,
  Pin,
  PinOff,
  Menu,
  Cpu
} from 'lucide-react';
import { CurrencyPair, ExecutionMode, MarketSegment, NavigationTab } from '@/lib/types';
import { INITIAL_JOURNALS, JournalStorageManager } from '@/lib/journalStorage';
import { knowledgeEngine } from '@/lib/knowledge/KnowledgeEngine';
import { proximityValidationEngine, AtomicChartDeckSyncState } from '@/lib/proximityValidationEngine';

export interface LeftNavigationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onOpen?: () => void;
  activeTab: NavigationTab | string;
  setActiveTab: (tab: any) => void;
  onOpenJournal?: () => void;
  onOpenMonteCarlo?: () => void;
  onOpenNewsWire?: () => void;
  onOpenFirebase?: () => void;
  onOpenKnowledge?: () => void;
  onOpenVisionAtlas?: () => void;
  onOpenScanner?: () => void;
  onOpenCalendar?: () => void;
  onOpenMacroIntelligence?: () => void;
  onOpenOrderFlow?: () => void;
  onOpenSequentialPipeline?: () => void;
  onOpenSettings?: () => void;
  onOpenRiskRatioController?: () => void;
  executionMode?: ExecutionMode;
  onToggleExecutionMode?: () => void;
  onTriggerAnalysis?: () => void;
  theme?: 'dark' | 'light';
  onToggleTheme?: () => void;
  selectedPair?: CurrencyPair;
  journalCount?: number;
}

export const LeftNavigationDrawer: React.FC<LeftNavigationDrawerProps> = ({
  isOpen,
  onClose,
  onOpen,
  activeTab,
  setActiveTab,
  onOpenJournal,
  onOpenMonteCarlo,
  onOpenNewsWire,
  onOpenFirebase,
  onOpenKnowledge,
  onOpenScanner,
  onOpenCalendar,
  onOpenOrderFlow,
  onOpenSequentialPipeline,
  onOpenSettings,
  onOpenRiskRatioController,
  executionMode,
  onToggleExecutionMode,
  onTriggerAnalysis,
  theme = 'dark',
  onToggleTheme,
  selectedPair = 'EUR/USD',
  journalCount,
}) => {
  const [liveJournalCount, setLiveJournalCount] = useState<number>(
    journalCount ?? INITIAL_JOURNALS.length
  );
  useEffect(() => {
    setLiveJournalCount(journalCount ?? JournalStorageManager.getJournals().length);
  }, [journalCount, isOpen, activeTab]);
  const [atomicSync, setAtomicSync] = useState<AtomicChartDeckSyncState | null>(() =>
    proximityValidationEngine.getAtomicSyncState(selectedPair)
  );
  useEffect(() => {
    setAtomicSync(proximityValidationEngine.getAtomicSyncState(selectedPair));
    return proximityValidationEngine.subscribe((snap) => {
      if (snap.symbol === selectedPair) {
        setAtomicSync(snap);
      }
    });
  }, [selectedPair]);
  const [isPinned, setIsPinned] = useState<boolean>(false);
  const closeTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const hoverOpenTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const lastClosedAtRef = useRef<number>(0);
  const prevOpenRef = useRef<boolean>(isOpen);
  const lastActivatedRef = useRef<{ id: string; at: number } | null>(null);

  const activateNavItem = (item: { id: string; action: () => void }) => {
    const now = Date.now();
    if (lastActivatedRef.current && lastActivatedRef.current.id === item.id && now - lastActivatedRef.current.at < 250) {
      return;
    }
    lastActivatedRef.current = { id: item.id, at: now };
    if (closeTimeoutRef.current) {
      clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
    item.action();
  };

  const closeDrawerCleanly = () => {
    if (closeTimeoutRef.current) {
      clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
    if (hoverOpenTimeoutRef.current) {
      clearTimeout(hoverOpenTimeoutRef.current);
      hoverOpenTimeoutRef.current = null;
    }
    lastClosedAtRef.current = Date.now();
    setIsPinned(false);
    onClose();
  };

  // Clear stale hover timers & unpin whenever drawer closes via any trigger (hamburger, Escape, route change, X)
  useEffect(() => {
    if (prevOpenRef.current && !isOpen) {
      lastClosedAtRef.current = Date.now();
      setIsPinned(false);
    }
    prevOpenRef.current = isOpen;
    if (closeTimeoutRef.current) {
      clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
    if (hoverOpenTimeoutRef.current) {
      clearTimeout(hoverOpenTimeoutRef.current);
      hoverOpenTimeoutRef.current = null;
    }
  }, [isOpen]);

  // Close drawer on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        closeDrawerCleanly();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Clean up timers on unmount
  useEffect(() => {
    return () => {
      if (closeTimeoutRef.current) {
        clearTimeout(closeTimeoutRef.current);
      }
      if (hoverOpenTimeoutRef.current) {
        clearTimeout(hoverOpenTimeoutRef.current);
      }
    };
  }, []);

  const handleMouseEnterDrawer = () => {
    if (closeTimeoutRef.current) {
      clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
  };

  const handleMouseLeaveDrawer = () => {
    if (isPinned || !isOpen) return;
    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    closeTimeoutRef.current = setTimeout(() => {
      closeDrawerCleanly();
    }, 320); // 320ms smooth grace delay
  };

  const handleEdgeProximityEnter = () => {
    if (isOpen) return;
    if (typeof window !== 'undefined' && window.innerWidth < 1024) return;
    if (Date.now() - lastClosedAtRef.current < 350) return;
    if (closeTimeoutRef.current) {
      clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
    if (hoverOpenTimeoutRef.current) {
      clearTimeout(hoverOpenTimeoutRef.current);
    }
    hoverOpenTimeoutRef.current = setTimeout(() => {
      hoverOpenTimeoutRef.current = null;
      if (onOpen) onOpen();
    }, 120);
  };

  const handleEdgeProximityLeave = () => {
    if (hoverOpenTimeoutRef.current) {
      clearTimeout(hoverOpenTimeoutRef.current);
      hoverOpenTimeoutRef.current = null;
    }
  };

  // The 12 sidebar navigation modules strictly in required top-to-bottom sequence:
  // 1. Terminal, 2. Knowledge, 3. Agent, 4. Five-Agent Debate, 5. Role, 6. Journals, 
  // 7. Wire with the thirty-eight feeds, 8. Macro Calendar, 9. Scanner, 10. VAR, 11. Journals, 12. Firebase
  const navItems = [
    {
      id: 'ecosystem',
      number: '00',
      label: 'Autonomous AI Ecosystem',
      description: '5-Layer Re-Engineered AI Swarm Command Desk',
      icon: Cpu,
      color: 'text-cyan-400',
      activeBg: 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300 font-semibold',
      isActive: activeTab === 'ecosystem',
      badge: '5-LAYER',
      badgeColor: 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40',
      action: () => {
        setActiveTab('ecosystem');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'terminal',
      number: '01',
      label: 'Terminal',
      description: 'Live Chart, Orders & Swarm Signal',
      icon: Activity,
      color: 'text-cyan-400',
      activeBg: 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300 font-semibold',
      isActive: activeTab === 'terminal',
      badge: 'LIVE',
      badgeColor: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
      action: () => {
        setActiveTab('terminal');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'knowledge',
      number: '02',
      label: 'Knowledge',
      description: `${knowledgeEngine.getTotalStats().totalCount.toLocaleString()} Verified Quant Rules (${knowledgeEngine.getTotalStats().auditedBaselineCount.toLocaleString()} Audited)`,
      icon: Database,
      color: 'text-teal-400',
      activeBg: 'bg-teal-500/15 border-teal-500/40 text-teal-300 font-semibold',
      isActive: activeTab === 'knowledge',
      badge: `${knowledgeEngine.getTotalStats().totalCount.toLocaleString()} VERIFIED`,
      badgeColor: 'bg-teal-500/20 text-teal-300 border-teal-500/30',
      action: () => {
        setActiveTab('knowledge');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'vision-atlas',
      number: '03',
      label: 'Vision Atlas Lab',
      description: `${knowledgeEngine.getTotalStats().totalCount.toLocaleString()}-Rule Multi-Factor Confluence & Quant Engine`,
      icon: Compass,
      color: 'text-cyan-400',
      activeBg: 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300 font-semibold',
      isActive: activeTab === 'vision-atlas' || activeTab === 'vision-atlas-lab',
      badge: `${knowledgeEngine.getTotalStats().totalCount.toLocaleString()} CONFLUENCE`,
      badgeColor: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30',
      action: () => {
        setActiveTab('vision-atlas');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'agent',
      number: '04',
      label: 'AI Research Engine',
      description: 'Multi-Agent Research Swarm (16 Workflows & 5 Parallel Agents)',
      icon: Bot,
      color: 'text-indigo-400',
      activeBg: 'bg-indigo-500/15 border-indigo-500/40 text-indigo-300 font-semibold',
      isActive: activeTab === 'agent',
      badge: '16 WORKFLOWS',
      badgeColor: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30',
      action: () => {
        setActiveTab('agent');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'debate',
      number: '05',
      label: '8-Agent Debate',
      description: 'Autonomous 8-Agent Debate & Consensus Chamber',
      icon: MessageSquare,
      color: 'text-sky-400',
      activeBg: 'bg-sky-500/15 border-sky-500/40 text-sky-300 font-semibold',
      isActive: activeTab === 'debate' || activeTab === 'five-agent-debate' || activeTab === 'seven-agent-debate' || activeTab === 'eight-agent-debate' || activeTab === 'sequential-pipeline' || activeTab === 'pipeline',
      badge: '8 AGENTS',
      badgeColor: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30',
      action: () => {
        setActiveTab('debate');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'roles',
      number: '06',
      label: 'Role Architecture',
      description: '8-Role Governance & Architecture',
      icon: Layers,
      color: 'text-rose-400',
      activeBg: 'bg-rose-500/15 border-rose-500/40 text-rose-300 font-semibold',
      isActive: activeTab === 'roles' || activeTab === 'architecture',
      badge: '8 AGENTS',
      badgeColor: 'bg-rose-500/20 text-rose-400 border-rose-500/30',
      action: () => {
        setActiveTab('roles');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'journals',
      number: '07',
      label: 'Journals',
      description: 'Persistent Trade Journal & Loss Review',
      icon: BookOpen,
      color: 'text-emerald-400',
      activeBg: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 font-semibold',
      isActive: activeTab === 'journals',
      badge: `${liveJournalCount} LOGS`,
      badgeColor: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
      action: () => {
        setActiveTab('journals');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'wire',
      number: '08',
      label: 'Wire',
      description: 'Wire with 38 Live Financial Outlets & Institutional Feeds',
      icon: Radio,
      color: 'text-red-400',
      activeBg: 'bg-red-500/15 border-red-500/40 text-red-300 font-semibold',
      isActive: activeTab === 'wire',
      badge: '38 FEEDS',
      badgeColor: 'bg-red-500/20 text-red-400 border-red-500/30',
      action: () => {
        setActiveTab('wire');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'order-flow',
      number: '09',
      label: 'Order Flow',
      description: 'Footprint Charts, Volume Profile & Dual Confluence Execution',
      icon: BarChart2,
      color: 'text-cyan-400',
      activeBg: 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300 font-semibold',
      isActive: activeTab === 'order-flow' || activeTab === 'orderflow',
      badge: 'WEBSOCKET',
      badgeColor: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30',
      action: () => {
        setActiveTab('order-flow');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'calendar',
      number: '10',
      label: 'Macro Calendar',
      description: 'Institutional Macro Economic Release Pulse',
      icon: Calendar,
      color: 'text-orange-400',
      activeBg: 'bg-orange-500/15 border-orange-500/40 text-orange-300 font-semibold',
      isActive: activeTab === 'calendar',
      badge: 'MACRO',
      badgeColor: 'bg-orange-500/20 text-orange-400 border-orange-500/30',
      action: () => {
        setActiveTab('calendar');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'macro-intelligence',
      number: '11',
      label: 'Macro Intelligence',
      description: 'Event-Driven Macro Intelligence & Execution Engine',
      icon: Zap,
      color: 'text-cyan-400',
      activeBg: 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300 font-semibold',
      isActive: activeTab === 'macro-intelligence' || activeTab === 'macro-engine',
      badge: '95% CONVERGENCE',
      badgeColor: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30',
      action: () => {
        setActiveTab('macro-intelligence');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'scanner',
      number: '12',
      label: 'Scanner',
      description: 'Multi-Asset Screener & Confluence Hunter',
      icon: Radar,
      color: 'text-blue-400',
      activeBg: 'bg-blue-500/15 border-blue-500/40 text-blue-300 font-semibold',
      isActive: activeTab === 'scanner',
      badge: 'SCAN',
      badgeColor: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
      action: () => {
        setActiveTab('scanner');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'var',
      number: '13',
      label: 'VAR',
      description: '1,000-Path Monte Carlo Value-at-Risk',
      icon: Shield,
      color: 'text-amber-400',
      activeBg: 'bg-amber-500/15 border-amber-500/40 text-amber-300 font-semibold',
      isActive: activeTab === 'var',
      badge: '95% / 99%',
      badgeColor: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
      action: () => {
        setActiveTab('var');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'firebase',
      number: '14',
      label: 'Firebase',
      description: 'Firestore Cloud Realtime State Sync',
      icon: Cloud,
      color: 'text-yellow-400',
      activeBg: 'bg-yellow-500/15 border-yellow-500/40 text-yellow-300 font-semibold',
      isActive: activeTab === 'firebase',
      badge: 'ONLINE',
      badgeColor: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30',
      action: () => {
        if (onOpenFirebase) onOpenFirebase();
        setActiveTab('firebase');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'scalping',
      number: '15',
      label: 'Scalping',
      description: 'Ultra-Low Latency Scalp Hunter & Hold Desk',
      icon: Zap,
      color: 'text-cyan-400',
      activeBg: 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300 font-semibold',
      isActive: activeTab === 'scalping',
      badge: 'MICRO-TICK',
      badgeColor: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30',
      action: () => {
        setActiveTab('scalping');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'institutional-execution',
      number: '16',
      label: 'FIX Bridge & DOM',
      description: 'L2 Slippage, DOM Ladder, MT5 GA & cTrader C# IDE',
      icon: Layers,
      color: 'text-emerald-400',
      activeBg: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 font-semibold',
      isActive: activeTab === 'institutional-execution' || activeTab === 'institutional-suite',
      badge: 'FIX 5.0 SP2',
      badgeColor: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
      action: () => {
        setActiveTab('institutional-execution');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'institutional-microstructure',
      number: '17',
      label: 'Microstructure & Bookmap',
      description: 'TPO Profile, Footprint, Icebergs, C++ ACSIL & Liquidations',
      icon: BarChart2,
      color: 'text-orange-400',
      activeBg: 'bg-orange-500/15 border-orange-500/40 text-orange-300 font-semibold',
      isActive: activeTab === 'institutional-microstructure',
      badge: 'TPO/L2',
      badgeColor: 'bg-orange-500/20 text-orange-300 border-orange-500/30',
      action: () => {
        setActiveTab('institutional-microstructure');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'institutional-macro',
      number: '18',
      label: 'Macro & Bonds Desk',
      description: 'OTC Bonds, Supply Chain, StarMine, CDS & Ratio Formula',
      icon: Compass,
      color: 'text-cyan-400',
      activeBg: 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300 font-semibold',
      isActive: activeTab === 'institutional-macro',
      badge: 'BLOOMBERG',
      badgeColor: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30',
      action: () => {
        setActiveTab('institutional-macro');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'institutional-pine-screener',
      number: '19',
      label: 'Pine v5 & Squawk Desk',
      description: 'Pine v5 IDE, Bar Replay, Holly AI, RVOL & Audio Squawk',
      icon: Radio,
      color: 'text-rose-400',
      activeBg: 'bg-rose-500/15 border-rose-500/40 text-rose-300 font-semibold',
      isActive: activeTab === 'institutional-pine-screener',
      badge: 'PINE V5',
      badgeColor: 'bg-rose-500/20 text-rose-300 border-rose-500/30',
      action: () => {
        setActiveTab('institutional-pine-screener');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'institutional-options',
      number: '20',
      label: 'Options & GEX Surface',
      description: 'Vol Surface, Zero Gamma Flip, Dark Pool & thinkBack',
      icon: TrendingUp,
      color: 'text-indigo-400',
      activeBg: 'bg-indigo-500/15 border-indigo-500/40 text-indigo-300 font-semibold',
      isActive: activeTab === 'institutional-options',
      badge: 'GAMMA/IV',
      badgeColor: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30',
      action: () => {
        setActiveTab('institutional-options');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'institutional-crypto',
      number: '21',
      label: 'Crypto On-Chain & SQL',
      description: 'SOPR, Smart Money, Funding Arb, L3 Book & Dune SQL',
      icon: Database,
      color: 'text-amber-400',
      activeBg: 'bg-amber-500/15 border-amber-500/40 text-amber-300 font-semibold',
      isActive: activeTab === 'institutional-crypto',
      badge: 'ON-CHAIN',
      badgeColor: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
      action: () => {
        setActiveTab('institutional-crypto');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'institutional-alt-data',
      number: '22',
      label: 'Alt Data & RavenPack',
      description: 'ESG/Geo NLP, Satellite Parking, Card Spend & Hiring',
      icon: Radar,
      color: 'text-teal-400',
      activeBg: 'bg-teal-500/15 border-teal-500/40 text-teal-300 font-semibold',
      isActive: activeTab === 'institutional-alt-data',
      badge: 'ALT-ALPHA',
      badgeColor: 'bg-teal-500/20 text-teal-300 border-teal-500/30',
      action: () => {
        setActiveTab('institutional-alt-data');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'institutional-quant-bots',
      number: '23',
      label: 'Quant Lab & Webhook Bots',
      description: 'Tick Backtest, AFL, Symphonies, MT5 Webhooks & DCA/Grid',
      icon: Cpu,
      color: 'text-purple-400',
      activeBg: 'bg-purple-500/15 border-purple-500/40 text-purple-300 font-semibold',
      isActive: activeTab === 'institutional-quant-bots',
      badge: 'ALGO LAB',
      badgeColor: 'bg-purple-500/20 text-purple-300 border-purple-500/30',
      action: () => {
        setActiveTab('institutional-quant-bots');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'institutional-risk-audit',
      number: '24',
      label: 'MAE/MFE, DARWIN & Audit',
      description: 'Tilt Meter, Monte Carlo, SHA-256 Audit, VaR & ZuluGuard',
      icon: Shield,
      color: 'text-emerald-400',
      activeBg: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 font-semibold',
      isActive: activeTab === 'institutional-risk-audit',
      badge: 'AUDIT',
      badgeColor: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
      action: () => {
        setActiveTab('institutional-risk-audit');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
    {
      id: 'mt5-autopilot',
      number: '25',
      label: 'MT5 Bridge & Autopilot',
      description: 'Direct MT5 Mirror, Configurable WhatsApp Alerts & 24/7 Autopilot',
      icon: Zap,
      color: 'text-emerald-400',
      activeBg: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 font-semibold',
      isActive: activeTab === 'mt5-autopilot',
      badge: 'MT5 + WA',
      badgeColor: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
      action: () => {
        setActiveTab('mt5-autopilot');
        closeDrawerCleanly();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    },
  ];

  return (
    <>
      {/* 🧭 Cursor Proximity Trigger Strip along the left screen edge */}
      {!isOpen && (
        <div
          className="nav-proximity-trigger group cursor-pointer"
          onMouseEnter={handleEdgeProximityEnter}
          onMouseLeave={handleEdgeProximityLeave}
          onClick={() => {
            if (hoverOpenTimeoutRef.current) {
              clearTimeout(hoverOpenTimeoutRef.current);
              hoverOpenTimeoutRef.current = null;
            }
            if (onOpen) onOpen();
          }}
          aria-hidden="true"
          title="Hover cursor near left edge or click to pull out Navigation Desk"
        >
          <div className="h-full w-1 bg-cyan-400/0 group-hover:bg-cyan-400/60 transition-all duration-150 pointer-events-none" />
        </div>
      )}

      {/* Navigation Drawer Container with Immediate Hit-Target Responsiveness */}
      <div 
        className={`fixed inset-0 z-[1000] overflow-hidden transition-opacity duration-150 ${
          isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        role="dialog" 
        aria-modal="true" 
        aria-label="Navigation Menu"
      >
        {/* Backdrop overlay */}
        <div
          className={`fixed inset-0 bg-black/75 backdrop-blur-sm transition-opacity duration-150 ease-out ${
            isOpen ? 'opacity-100' : 'opacity-0'
          }`}
          onClick={closeDrawerCleanly}
          aria-hidden="true"
        />

        {/* Sliding Drawer completely attached to the left */}
        <div 
          onMouseEnter={handleMouseEnterDrawer}
          onPointerMove={handleMouseEnterDrawer}
          onPointerDown={handleMouseEnterDrawer}
          onMouseLeave={handleMouseLeaveDrawer}
          className={`fixed inset-y-0 left-0 max-w-[92vw] w-80 sm:w-[22rem] bg-terminal-900 border-r border-terminal-border shadow-2xl flex flex-col z-[1010] transform transition-transform duration-150 ease-out select-none ${
            isOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          {/* Drawer Header */}
          <div className="p-4 border-b border-terminal-border flex items-center justify-between bg-terminal-950/70">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-cyan-600 via-indigo-600 to-purple-600 flex items-center justify-center shadow-md shadow-indigo-500/20 shrink-0">
                <Bot className="w-4 h-4 text-white" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-white tracking-wide truncate">
                  QRI TRADER
                </h2>
                <p className="text-[10px] text-cyan-400 font-mono tracking-wider font-semibold">
                  NAVIGATION DESK
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Pin / Auto-Hide Mode Toggle Button */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsPinned(!isPinned);
                }}
                className={`p-1.5 rounded-lg border text-xs transition-colors flex items-center gap-1 ${
                  isPinned 
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40 shadow-sm' 
                    : 'bg-terminal-800 hover:bg-terminal-700 text-slate-300 hover:text-white border-terminal-border'
                }`}
                title={isPinned ? 'Drawer Pinned (Will stay open on mouse leave)' : 'Auto-Hide Active (Hover near edge to pull out)'}
                aria-label="Toggle Pin Navigation Drawer"
              >
                {isPinned ? <Pin className="w-3.5 h-3.5 text-cyan-400 pointer-events-none" /> : <PinOff className="w-3.5 h-3.5 text-slate-300 pointer-events-none" />}
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  closeDrawerCleanly();
                }}
                className="p-1.5 rounded-lg bg-terminal-800 hover:bg-terminal-700 text-slate-300 hover:text-white border border-terminal-border transition-colors"
                aria-label="Close navigation drawer"
              >
                <X className="w-4 h-4 pointer-events-none" />
              </button>
            </div>
          </div>

          {/* Selected Pair, Mode & Atomic Proximity Sync Info */}
          <div className="px-4 py-2 bg-terminal-950/40 border-b border-terminal-border/60 space-y-1 text-xs font-mono">
            <div className="flex items-center justify-between">
              <span className="text-slate-300 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                ACTIVE: <strong className="text-white">{selectedPair}</strong>
              </span>
              <span className="text-[10px] text-cyan-400 font-semibold uppercase">
                {isPinned ? '📌 PINNED' : '⚡ HOVER ACTIVE'}
              </span>
            </div>
            {atomicSync && (
              <div className="flex items-center justify-between text-[10px] pt-0.5 border-t border-terminal-border/40">
                <span className={atomicSync.driftStatus === 'EXPIRED_VOLATILITY_DRIFT' ? 'text-rose-400 font-bold' : 'text-emerald-400'}>
                  {atomicSync.direction} @ {atomicSync.entryPrice} ({atomicSync.entryDistancePips}p/{atomicSync.primaryWindowPips}p)
                </span>
                <span className={atomicSync.isPriorityHighGrade ? 'text-amber-400 font-bold' : 'text-cyan-400'}>
                  {atomicSync.driftStatus === 'EXPIRED_VOLATILITY_DRIFT'
                    ? 'DRIFT EXPIRED'
                    : atomicSync.priorityTag || atomicSync.recalculationMethod.replace(/_/g, ' ')}
                </span>
              </div>
            )}
          </div>

          {/* Scrollable Navigation Items List (00-25 vertically stacked with reliable hover & touch scroll) */}
          <nav className="flex-1 overflow-y-auto overscroll-contain px-2 py-3 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  type="button"
                  key={item.id}
                  onMouseEnter={handleMouseEnterDrawer}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    activateNavItem(item);
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors duration-100 flex items-center gap-3 group cursor-pointer touch-manipulation focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400 ${
                    item.isActive
                      ? item.activeBg
                      : 'bg-terminal-900/60 border-transparent hover:bg-terminal-800/90 hover:border-cyan-500/40 text-slate-300 hover:text-white'
                  }`}
                >
                  {/* Number Prefix & Icon */}
                  <div className="flex items-center gap-2 shrink-0 pointer-events-none">
                    <span className="text-[10px] font-mono text-cyan-400 font-bold group-hover:text-cyan-300 transition-colors w-4">
                      {item.number}
                    </span>
                    <div className={`p-1.5 rounded-md bg-terminal-950 border border-terminal-border/60 ${item.color}`}>
                      <Icon className="w-4 h-4" />
                    </div>
                  </div>

                  {/* Label and Subtitle */}
                  <div className="min-w-0 flex-1 pointer-events-none">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs sm:text-sm font-bold truncate tracking-tight text-white group-hover:text-cyan-300 transition-colors">
                        {item.label}
                      </span>
                      {item.badge && (
                        <span className={`text-[9px] px-1.5 py-0.5 rounded font-mono font-bold border shrink-0 ${item.badgeColor}`}>
                          {item.badge}
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-slate-300 truncate group-hover:text-white font-medium">
                      {item.description}
                    </p>
                  </div>

                  <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-300 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none" />
                </button>
              );
            })}
          </nav>

        {/* Drawer Footer with Execution Mode, Settings, Theme Toggle & Status */}
        {/* Drawer Footer with Execution Mode, Theme Toggle, Settings & Status */}
        <div className="p-3 pb-20 sm:pb-6 border-t border-terminal-border bg-terminal-950/80 space-y-2 shrink-0">
          {/* Quick Execution Mode Controller */}
          {onToggleExecutionMode && executionMode && (
            <button
              type="button"
              onClick={onToggleExecutionMode}
              className={`w-full py-2 px-3 rounded-lg border flex items-center justify-between text-xs font-semibold transition-all shadow-sm ${
                executionMode === 'FULL_AUTOPILOT'
                  ? theme === 'light'
                    ? 'bg-emerald-50 text-emerald-900 border-emerald-400 hover:bg-emerald-100'
                    : 'bg-emerald-600/20 text-emerald-300 border-emerald-500/50 hover:bg-emerald-600/30'
                  : executionMode === 'SEMI_AUTONOMOUS'
                  ? theme === 'light'
                    ? 'bg-amber-50 text-amber-900 border-amber-400 hover:bg-amber-100'
                    : 'bg-amber-600/20 text-amber-300 border-amber-500/50 hover:bg-amber-600/30'
                  : 'bg-terminal-800 text-slate-300 border-terminal-border hover:bg-terminal-700'
              }`}
              title="Toggle Autopilot / Semi-Autonomous Execution"
            >
              <div className="flex items-center gap-2 pointer-events-none">
                <PlayCircle className={`w-4 h-4 ${theme === 'light' ? 'text-cyan-700' : 'text-cyan-400'}`} />
                <span className={theme === 'light' ? 'text-slate-900 font-bold' : ''}>Execution Mode</span>
              </div>
              <span
                className={`pointer-events-none font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                  executionMode === 'FULL_AUTOPILOT' && theme === 'light'
                    ? 'bg-emerald-700 text-white border-emerald-800'
                    : executionMode === 'SEMI_AUTONOMOUS' && theme === 'light'
                    ? 'bg-amber-600 text-white border-amber-700'
                    : 'bg-terminal-900 border-terminal-border text-white'
                }`}
              >
                {executionMode.replace('_', ' ')}
              </span>
            </button>
          )}

          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              className="w-full py-2 px-3 rounded-lg bg-terminal-800 hover:bg-terminal-700 border border-terminal-border text-slate-200 hover:text-white flex items-center justify-between text-xs font-semibold transition-colors shadow-sm"
            >
              <div className="flex items-center gap-2 pointer-events-none">
                {theme === 'dark' ? (
                  <Sun className="w-4 h-4 text-amber-400 animate-spin-slow" />
                ) : (
                  <Moon className="w-4 h-4 text-indigo-600" />
                )}
                <span>Theme Mode</span>
              </div>
              <span className={`pointer-events-none font-mono text-[10px] uppercase px-2 py-0.5 rounded border ${
                theme === 'light'
                  ? 'bg-indigo-50 border-indigo-300 text-indigo-700 font-bold'
                  : 'bg-terminal-900 border-terminal-border text-cyan-400'
              }`}>
                {theme === 'dark' ? 'Dark Mode' : 'Light Mode'}
              </span>
            </button>
          )}

          {/* Dedicated Risk Ratio Controller (Dynamic Tier Sizing & Hard Risk Veto Gate) */}
          {onOpenRiskRatioController && (
            <button
              type="button"
              onClick={() => {
                closeDrawerCleanly();
                onOpenRiskRatioController();
              }}
              className={`w-full py-2 px-3 rounded-lg border flex items-center justify-between text-xs font-semibold transition-all shadow-sm group ${
                theme === 'light'
                  ? 'bg-amber-50 hover:bg-amber-100 border-amber-400 text-amber-900'
                  : 'bg-amber-500/10 hover:bg-amber-500/20 border-amber-500/40 text-amber-300 hover:text-amber-200'
              }`}
              title="Configure Dynamic Lot Sizing & Hard Drawdown/Confidence Risk Gate"
            >
              <div className="flex items-center gap-2 pointer-events-none">
                <ShieldAlert className={`w-4 h-4 ${theme === 'light' ? 'text-amber-700' : 'text-amber-400'} group-hover:scale-110 transition-transform`} />
                <span>Risk Ratio Controller</span>
              </div>
              <span className={`pointer-events-none font-mono text-[9px] font-bold uppercase px-1.5 py-0.5 rounded border ${
                theme === 'light'
                  ? 'bg-amber-600 text-white border-amber-700'
                  : 'bg-amber-500/20 border-amber-500/50 text-amber-300'
              }`}>
                HARD-VETO
              </span>
            </button>
          )}

          {/* Quick Risk Parameters & Settings */}
          {onOpenSettings && (
            <button
              type="button"
              onClick={() => {
                closeDrawerCleanly();
                onOpenSettings();
              }}
              className="w-full py-2 px-3 rounded-lg bg-terminal-800 hover:bg-terminal-700 border border-terminal-border text-slate-200 hover:text-white flex items-center justify-between text-xs font-semibold transition-colors shadow-sm"
            >
              <div className="flex items-center gap-2 pointer-events-none">
                <Sliders className="w-4 h-4 text-indigo-400" />
                <span>Risk & Account Settings</span>
              </div>
              <span className="pointer-events-none font-mono text-[10px] text-slate-400">CONFIG</span>
            </button>
          )}

          {/* Quick Backtest Walk-Forward Engine Access */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('backtest');
              closeDrawerCleanly();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="w-full py-2 px-3 rounded-lg bg-terminal-800 hover:bg-terminal-700 border border-terminal-border text-slate-200 hover:text-white flex items-center justify-between text-xs font-semibold transition-colors shadow-sm"
            title="Launch Walk-Forward Algorithmic Backtester"
          >
            <div className="flex items-center gap-2 pointer-events-none">
              <History className="w-4 h-4 text-purple-400" />
              <span>Backtest Engine</span>
            </div>
            <span className="pointer-events-none font-mono text-[10px] text-purple-300 px-1.5 py-0.5 rounded bg-purple-500/20 border border-purple-500/30">RUN</span>
          </button>

          <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 pt-1">
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400"></span>
              Qri Trader Swarm
            </span>
            <span className="text-slate-400">v1.0.0 Institutional</span>
          </div>
        </div>
      </div>
    </div>
  </>
);
};
