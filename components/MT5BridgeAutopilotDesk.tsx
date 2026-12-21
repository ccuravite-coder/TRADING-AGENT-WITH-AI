'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  Activity,
  ArrowLeft,
  Bell,
  Bot,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Lock,
  MessageCircle,
  Play,
  RefreshCw,
  Server,
  ShieldCheck,
  Terminal,
  Wifi,
  WifiOff,
  XCircle,
  Zap,
} from 'lucide-react';
import { unifiedEventBus } from '@/lib/unifiedEventBus';
import type {
  AutopilotGradeFilter,
  AutopilotOperationMode,
  CurrencyPair,
  FullAutopilotModule25Config,
  MT5ReplicatedOrderRecord,
  SwarmConsensusResult,
  TimeFrame,
  UnifiedMtfValidationResult,
  WhatsAppAlertLogRecord,
} from '@/lib/types';

export interface MT5BridgeAutopilotDeskProps {
  selectedPair: CurrencyPair;
  timeframe: TimeFrame;
  consensus: SwarmConsensusResult | null;
  executionMode: 'MANUAL' | 'SEMI_AUTONOMOUS' | 'FULL_AUTOPILOT';
  theme?: 'dark' | 'light';
  onConfigSynced?: (cfg: FullAutopilotModule25Config) => void;
  onSyncExecutionMode?: (mode: 'MANUAL' | 'SEMI_AUTONOMOUS' | 'FULL_AUTOPILOT') => void;
  onBackToTerminal?: () => void;
}

const GRADE_FILTER_OPTIONS: Array<{
  id: AutopilotGradeFilter;
  label: string;
  desc: string;
}> = [
  { id: 'A+', label: 'A Plus Only (A+)', desc: 'Strictest unanimous A+ tier setups' },
  { id: 'A', label: 'A Only (A)', desc: 'Primary institutional Grade A setups' },
  { id: 'A+_AND_A', label: 'A Plus & A', desc: 'Institutional core A+ and A tiers' },
  { id: 'A+_A_AND_B', label: 'A Plus, A & B', desc: 'Includes tiered high-conviction Grade B' },
];

const DEFAULT_CLIENT_MT5_CONFIG: FullAutopilotModule25Config = {
  enabled247: false,
  gradeFilter: 'A+_AND_A',
  operationMode: 'NOTIFICATION_ONLY',
  enforceUnanimousMtf: true,
  scanIntervalSeconds: 5,
  maxConcurrentPositions: 5,
  whatsapp: {
    enabled: true,
    recipientPhone: '',
    provider: 'AUTO',
    webhookUrl: '',
    notifyOnNotificationOnly: true,
    notifyOnExecutedTrades: true,
  },
  mt5: {
    accountLogin: '',
    brokerServer: '',
    terminalAccountMode: 'HEDGING',
    transport: 'LOCAL_EA_REST',
    metaApiAccountId: '',
    metaApiRegion: 'new-york',
    bridgeUrl: '',
    hasPasswordStored: false,
    hasMetaApiTokenStored: false,
    hasBridgeSecretStored: false,
    maxSlippagePoints: 0,
    priceLockedExecution: true,
    replicateManualTrades: true,
    replicateAutopilotTrades: true,
    connectionState: 'CREDENTIALS_MISSING',
    connectionMessage:
      'Enter your personal MT5 Login, Broker Server, Password & Bridge Endpoint/MetaApi ID to link live MT5 execution.',
  },
  updatedAt: 0,
};

export const MT5BridgeAutopilotDesk: React.FC<MT5BridgeAutopilotDeskProps> = ({
  selectedPair,
  timeframe,
  consensus,
  executionMode,
  theme = 'dark',
  onConfigSynced,
  onSyncExecutionMode,
  onBackToTerminal,
}) => {
  const isLight = theme === 'light';

  const [config, setConfig] = useState<FullAutopilotModule25Config>(DEFAULT_CLIENT_MT5_CONFIG);
  const [isHydratingBridge, setIsHydratingBridge] = useState<boolean>(true);
  const [orders, setOrders] = useState<MT5ReplicatedOrderRecord[]>([]);
  const [verifiedReports, setVerifiedReports] = useState<Array<{
    reportId: string;
    reportHash: string;
    symbol: string;
    direction: 'BUY' | 'SELL' | 'HOLD';
    entryPrice: number;
    stopLoss: number;
    takeProfit: number;
    structuralStopLots: number;
    status: string;
    timestamp: number;
  }>>([]);
  const [waLogs, setWaLogs] = useState<WhatsAppAlertLogRecord[]>([]);
  const [mtfData, setMtfData] = useState<UnifiedMtfValidationResult | null>(
    consensus?.unifiedMtfValidation || null
  );
  const [bridgeScript, setBridgeScript] = useState<string>('');
  const [showScript, setShowScript] = useState<boolean>(false);

  // Ephemeral credential inputs (never prefilled back as plaintext after save)
  const [mt5PasswordInput, setMt5PasswordInput] = useState<string>('');
  const [metaApiTokenInput, setMetaApiTokenInput] = useState<string>('');
  const [bridgeSecretInput, setBridgeSecretInput] = useState<string>('');

  const [statusBanner, setStatusBanner] = useState<{
    type: 'ok' | 'warn' | 'err';
    text: string;
  } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setIsHydratingBridge(true);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    try {
      await Promise.allSettled([
        fetch('/api/mt5-bridge', { cache: 'no-store', signal: controller.signal }).then(async (bridgeRes) => {
          if (!bridgeRes.ok) return;
          const bJson = await bridgeRes.json();
          if (bJson?.config) {
            setConfig(bJson.config);
            onConfigSynced?.(bJson.config);
          }
          if (Array.isArray(bJson?.orders)) setOrders(bJson.orders);
          if (Array.isArray(bJson?.verifiedReports)) setVerifiedReports(bJson.verifiedReports);
          if (typeof bJson?.bridgeScript === 'string') setBridgeScript(bJson.bridgeScript);
        }),
        fetch('/api/whatsapp/notify', { cache: 'no-store', signal: controller.signal }).then(async (waRes) => {
          if (!waRes.ok) return;
          const wJson = await waRes.json();
          if (Array.isArray(wJson?.logs)) setWaLogs(wJson.logs);
        }),
        fetch(
          `/api/mtf-validation?symbol=${encodeURIComponent(selectedPair)}&timeframe=${encodeURIComponent(timeframe)}`,
          { cache: 'no-store', signal: controller.signal }
        ).then(async (mtfRes) => {
          if (!mtfRes.ok) return;
          const mJson = await mtfRes.json();
          if (mJson?.data) setMtfData(mJson.data);
        }),
      ]);
    } catch {
      // resilient UI fallback keeps DEFAULT_CLIENT_MT5_CONFIG active
    } finally {
      clearTimeout(timeoutId);
      setIsHydratingBridge(false);
    }
  }, [selectedPair, timeframe, onConfigSynced]);

  useEffect(() => {
    void loadAll();
    const unsub = unifiedEventBus.subscribe('EXECUTION_REPORT_PUBLISHED', (payload) => {
      const r = payload?.report;
      if (!r) return;
      setVerifiedReports((prev) => [
        {
          reportId: r.reportId,
          reportHash: r.reportHash,
          symbol: r.symbol,
          direction: r.direction,
          entryPrice: r.entryPrice,
          stopLoss: r.stopLoss,
          takeProfit: r.takeProfit,
          structuralStopLots: r.structuralStopLots,
          status: r.status,
          timestamp: r.timestamp,
        },
        ...prev.filter((item) => item.reportId !== r.reportId),
      ].slice(0, 20));
    });
    return () => unsub();
  }, [loadAll]);

  useEffect(() => {
    if (consensus?.unifiedMtfValidation) {
      setMtfData(consensus.unifiedMtfValidation);
    }
  }, [consensus?.unifiedMtfValidation]);

  const saveConfigPatch = async (
    patch: Partial<FullAutopilotModule25Config> & {
      mt5?: Partial<FullAutopilotModule25Config['mt5']> & {
        password?: string;
        metaApiToken?: string;
        bridgeSecret?: string;
      };
    },
    successMsg?: string
  ) => {
    setBusyAction('SAVE');
    try {
      const res = await fetch('/api/mt5-bridge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'SAVE_CONFIG', config: patch }),
      });
      const json = await res.json();
      if (json?.success && json.config) {
        setConfig(json.config);
        if (typeof json.bridgeScript === 'string') setBridgeScript(json.bridgeScript);
        onConfigSynced?.(json.config);
        if (typeof patch.enabled247 === 'boolean' && onSyncExecutionMode) {
          onSyncExecutionMode(patch.enabled247 ? 'FULL_AUTOPILOT' : 'MANUAL');
        }
        setMt5PasswordInput('');
        setMetaApiTokenInput('');
        setBridgeSecretInput('');
        setStatusBanner({
          type: 'ok',
          text: successMsg || 'Module 25 MT5 & Full Autopilot configuration saved to Firestore.',
        });
      } else {
        setStatusBanner({ type: 'err', text: json?.error || 'Failed to save configuration.' });
      }
    } catch (err: any) {
      setStatusBanner({ type: 'err', text: err?.message || 'Save request failed.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleTestMt5 = async () => {
    if (!config) return;
    setBusyAction('TEST_MT5');
    try {
      const res = await fetch('/api/mt5-bridge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'TEST_CONNECTION',
          config: {
            mt5: {
              ...config.mt5,
              ...(mt5PasswordInput ? { password: mt5PasswordInput } : {}),
              ...(metaApiTokenInput ? { metaApiToken: metaApiTokenInput } : {}),
              ...(bridgeSecretInput ? { bridgeSecret: bridgeSecretInput } : {}),
            },
          },
        }),
      });
      const json = await res.json();
      if (json?.config) {
        setConfig(json.config);
        onConfigSynced?.(json.config);
      }
      if (json?.probe) {
        setStatusBanner({
          type: json.probe.connected ? 'ok' : 'warn',
          text: `${json.probe.message} (${json.probe.latencyMs}ms)`,
        });
      }
    } catch (err: any) {
      setStatusBanner({ type: 'err', text: err?.message || 'Connection test failed.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendTestWhatsApp = async () => {
    if (!config) return;
    setBusyAction('TEST_WA');
    try {
      const dir = mtfData?.unifiedDirection === 'SELL' ? 'SELL' : 'BUY';
      const res = await fetch('/api/whatsapp/notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: selectedPair,
          direction: dir,
          grade: consensus?.confluenceGrade || 'A+',
          operationMode: config.operationMode,
          recipientPhone: config.whatsapp.recipientPhone.trim(),
          webhookUrl: config.whatsapp.webhookUrl,
          provider: config.whatsapp.provider,
          entryPrice: mtfData?.lockedEntryPrice ?? consensus?.executionSignal?.entry ?? consensus?.currentPrice ?? 0,
          stopLoss: mtfData?.lockedStopLoss ?? consensus?.executionSignal?.stopLoss ?? 0,
          takeProfit: mtfData?.lockedTakeProfit ?? consensus?.executionSignal?.takeProfit ?? 0,
          riskReward: mtfData?.riskRewardRatio ?? consensus?.executionSignal?.riskReward ?? 3.0,
          lots: consensus?.executionSignal?.lots || 0.05,
          mtfValidation: mtfData,
          mt5StatusText: config.mt5.connectionState,
          isTest: true,
          forceResend: true,
        }),
      });
      const json = await res.json();
      if (Array.isArray(json?.logs)) setWaLogs(json.logs);
      if (json?.record) {
        setStatusBanner({
          type: json.record.deliveryStatus === 'SENT_LIVE' ? 'ok' : 'warn',
          text:
            json.record.deliveryStatus === 'SENT_LIVE'
              ? `Live WhatsApp alert sent to ${json.record.recipientPhone} via ${json.record.providerUsed}.`
              : `Alert queued for ${json.record.recipientPhone} (${json.record.deliveryStatus}). Configure WhatsApp Cloud/Twilio/Webhook credentials in .env or open the wa.me launch link below.`,
        });
      }
    } catch (err: any) {
      setStatusBanner({ type: 'err', text: err?.message || 'WhatsApp test dispatch failed.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadPythonBridge = () => {
    if (!bridgeScript) return;
    const blob = new Blob([bridgeScript], { type: 'text/x-python' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'qri_mt5_bridge.py';
    a.click();
    URL.revokeObjectURL(url);
  };

  const cardBg = isLight
    ? 'bg-white border-slate-200 shadow-sm text-slate-900'
    : 'bg-terminal-900 border-terminal-border text-slate-100';
  const subCardBg = isLight
    ? 'bg-slate-50 border-slate-200 text-slate-800'
    : 'bg-terminal-950/80 border-terminal-border/80 text-slate-200';
  const inputCls = isLight
    ? 'w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-cyan-500/40'
    : 'w-full px-3 py-1.5 rounded-lg border border-terminal-border bg-terminal-950 text-slate-100 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-cyan-500/40';

  const isExecMode = config.operationMode === 'NOTIFICATION_AND_EXECUTION';
  const isAutopilotOn = config.enabled247 || executionMode === 'FULL_AUTOPILOT';

  return (
    <div className="space-y-4 font-sans">
      {isHydratingBridge && (
        <div className="px-3 py-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-cyan-300 font-mono text-[11px] flex items-center gap-2">
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          <span>Syncing live MT5 bridge &amp; MTF validation telemetry...</span>
        </div>
      )}
      {/* Header Strip */}
      <div className={`rounded-2xl border p-4 sm:p-5 ${cardBg}`}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3.5 mb-3.5 border-terminal-border/40">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-gradient-to-br from-emerald-500/20 to-cyan-500/20 border border-emerald-500/40 text-emerald-400 shrink-0">
              <Zap className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-extrabold tracking-tight font-mono">
                  25 // MT5 DIRECT BRIDGE &amp; 24/7 FULL AUTOPILOT
                </h2>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                    isAutopilotOn
                      ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/50 animate-pulse'
                      : 'bg-amber-500/15 text-amber-400 border-amber-500/40'
                  }`}
                >
                  {isAutopilotOn ? '24/7 AUTOPILOT ARMED' : 'STANDBY (MANUAL)'}
                </span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-cyan-500/15 text-cyan-400 border border-cyan-500/40">
                  0-DRIFT VALIDATED PRICE LOCK
                </span>
              </div>
              <p className={`text-xs mt-0.5 ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                Personal MetaTrader 5 trade mirroring • Real-time WhatsApp alerts to{' '}
                <strong className="text-emerald-400 font-mono">{config.whatsapp.recipientPhone}</strong> •
                Unified 6-Timeframe Gatekeeper
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => void loadAll()}
              className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-bold flex items-center gap-1.5 cursor-pointer ${
                isLight
                  ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-800'
                  : 'bg-terminal-800 hover:bg-terminal-700 border-terminal-border text-cyan-300'
              }`}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Sync State</span>
            </button>
            {onBackToTerminal && (
              <button
                type="button"
                onClick={onBackToTerminal}
                className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-bold flex items-center gap-1.5 cursor-pointer ${
                  isLight
                    ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-800'
                    : 'bg-terminal-800 hover:bg-terminal-700 border-terminal-border text-slate-200'
                }`}
              >
                <ArrowLeft className="w-3.5 h-3.5 text-cyan-400" />
                <span>Terminal</span>
              </button>
            )}
          </div>
        </div>

        {statusBanner && (
          <div
            className={`mb-4 p-3 rounded-xl border text-xs font-mono flex items-center justify-between gap-2 ${
              statusBanner.type === 'ok'
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : statusBanner.type === 'warn'
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
            }`}
          >
            <span>{statusBanner.text}</span>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              className="text-[10px] underline opacity-80 cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Section 1: Unified Multi-Timeframe Validation Gatekeeper Live Matrix (1m..1d) */}
        <div className={`p-3.5 rounded-xl border mb-4 ${subCardBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2">
              <ShieldCheck
                className={`w-4 h-4 ${
                  mtfData?.authorized ? 'text-emerald-400' : 'text-amber-400'
                }`}
              />
              <span className="font-mono font-bold text-xs uppercase tracking-wide">
                Unified Multi-Timeframe Gatekeeper ({selectedPair})
              </span>
              {mtfData && (
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                    mtfData.status === 'UNIFIED_BUY'
                      ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/50'
                      : mtfData.status === 'UNIFIED_SELL'
                      ? 'bg-rose-500/20 text-rose-400 border-rose-500/50'
                      : 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                  }`}
                >
                  {mtfData.status} ({mtfData.alignedCount}/{mtfData.totalTimeframes} FRAMES)
                </span>
              )}
            </div>
            {mtfData && (
              mtfData.authorized && !mtfData.conflictDetected && mtfData.unifiedDirection !== 'HOLD' ? (
                <span className="text-[11px] font-mono text-cyan-400 font-bold">
                  Locked Entry: {mtfData.lockedEntryPrice} • SL: {mtfData.lockedStopLoss} • TP:{' '}
                  {mtfData.lockedTakeProfit} ({mtfData.riskRewardRatio}:1)
                </span>
              ) : (
                <span className="text-[11px] font-mono text-rose-400 font-bold">
                  CONFLICT / HOLD — LOCKED ENTRY SUPPRESSED ({mtfData.conflictReason || mtfData.status})
                </span>
              )
            )}
          </div>

          {mtfData && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 mb-2">
                {mtfData.perTimeframe.map((tf) => (
                  <div
                    key={tf.timeframe}
                    className={`p-2 rounded-lg border font-mono text-[10px] ${
                      tf.bias === 'BULLISH'
                        ? 'border-emerald-500/40 bg-emerald-500/10'
                        : tf.bias === 'BEARISH'
                        ? 'border-rose-500/40 bg-rose-500/10'
                        : 'border-slate-500/30 bg-black/20'
                    }`}
                  >
                    <div className="flex items-center justify-between font-bold mb-0.5">
                      <span>{tf.timeframe.toUpperCase()}</span>
                      <span
                        className={
                          tf.bias === 'BULLISH'
                            ? 'text-emerald-400'
                            : tf.bias === 'BEARISH'
                            ? 'text-rose-400'
                            : 'text-amber-300'
                        }
                      >
                        {tf.bias}
                      </span>
                    </div>
                    <div className="opacity-80">RSI: {tf.rsi14}</div>
                    <div className="opacity-70 truncate">{tf.structure}</div>
                  </div>
                ))}
              </div>
              <p className="text-[11px] font-mono opacity-90">{mtfData.rationale}</p>
            </>
          )}
        </div>

        {/* Section 2: Master Full Autopilot Mode + Grade Filter + WhatsApp Target */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Left Card: 24/7 Full Autopilot & Tier Filter */}
          <div className={`p-4 rounded-xl border space-y-4 ${subCardBg}`}>
            <div className="flex items-center justify-between gap-2 border-b pb-2.5 border-terminal-border/40">
              <div className="flex items-center gap-2">
                <Bot className="w-4 h-4 text-cyan-400" />
                <h3 className="text-xs font-mono font-bold uppercase tracking-wider">
                  24/7 Full Autopilot Governance
                </h3>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={isAutopilotOn}
                onClick={() =>
                  void saveConfigPatch(
                    { enabled247: !isAutopilotOn },
                    !isAutopilotOn
                      ? '24/7 Full Autopilot ARMED cleanly.'
                      : '24/7 Full Autopilot switched to STANDBY.'
                  )
                }
                className={`px-3 py-1 rounded-lg text-xs font-mono font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                  isAutopilotOn
                    ? 'bg-emerald-600 text-white border-emerald-400 shadow-sm'
                    : 'bg-slate-700 text-slate-200 border-slate-600'
                }`}
              >
                <Play className="w-3 h-3" />
                <span>{isAutopilotOn ? 'ACTIVE (24/7 ON)' : 'ENABLE 24/7 AUTOPILOT'}</span>
              </button>
            </div>

            {/* Dual Mode Toggle: Notification Only vs Notification and Execution */}
            <div>
              <label className="text-[11px] font-mono font-bold uppercase opacity-80 block mb-2">
                Operational Dispatch Toggle
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(
                  [
                    {
                      mode: 'NOTIFICATION_ONLY' as AutopilotOperationMode,
                      title: 'Notification Only',
                      desc: 'Sends real-time WhatsApp entry alert without opening MT5/QRI trade',
                      icon: Bell,
                    },
                    {
                      mode: 'NOTIFICATION_AND_EXECUTION' as AutopilotOperationMode,
                      title: 'Notification & Execution',
                      desc: 'Sends WhatsApp alert AND auto-dispatches locked order + MT5 mirror',
                      icon: Zap,
                    },
                  ] as const
                ).map((item) => {
                  const active = config.operationMode === item.mode;
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.mode}
                      type="button"
                      onClick={() =>
                        void saveConfigPatch(
                          { operationMode: item.mode },
                          `Operational Mode switched to "${item.title}".`
                        )
                      }
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        active
                          ? 'bg-indigo-600/20 border-cyan-400 ring-1 ring-cyan-400/50'
                          : isLight
                          ? 'bg-white border-slate-200 hover:border-slate-400'
                          : 'bg-terminal-900 border-terminal-border hover:border-slate-500'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-mono font-bold text-xs mb-1">
                        <Icon className={`w-3.5 h-3.5 ${active ? 'text-cyan-400' : 'opacity-70'}`} />
                        <span>{item.title}</span>
                      </div>
                      <p className="text-[10px] opacity-80 leading-relaxed">{item.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Grade Tier Filter Selector */}
            <div>
              <label className="text-[11px] font-mono font-bold uppercase opacity-80 block mb-2">
                Qualifying Setup Grade Filter
              </label>
              <div className="grid grid-cols-2 gap-2">
                {GRADE_FILTER_OPTIONS.map((opt) => {
                  const selected = config.gradeFilter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        void saveConfigPatch(
                          { gradeFilter: opt.id },
                          `Setup filter updated to: ${opt.label}`
                        )
                      }
                      className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                        selected
                          ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                          : isLight
                          ? 'bg-white border-slate-200 hover:border-slate-400'
                          : 'bg-terminal-900 border-terminal-border hover:border-slate-500'
                      }`}
                    >
                      <div className="font-mono font-bold text-xs">{opt.label}</div>
                      <div className="text-[10px] opacity-75">{opt.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Mandatory MTF Lock Toggle */}
            <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-terminal-border/50 bg-black/20 text-xs font-mono cursor-pointer">
              <span className="flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-emerald-400" />
                <span>Require Unified MTF Consensus (Block 1h vs 1m conflicts)</span>
              </span>
              <input
                type="checkbox"
                checked={config.enforceUnanimousMtf}
                onChange={(e) =>
                  void saveConfigPatch({ enforceUnanimousMtf: e.target.checked })
                }
                className="w-4 h-4 accent-emerald-500 cursor-pointer"
              />
            </label>
          </div>

          {/* Right Card: Real-Time WhatsApp Notifications */}
          <div className={`p-4 rounded-xl border space-y-3.5 ${subCardBg}`}>
            <div className="flex items-center justify-between gap-2 border-b pb-2.5 border-terminal-border/40">
              <div className="flex items-center gap-2">
                <MessageCircle className="w-4 h-4 text-emerald-400" />
                <h3 className="text-xs font-mono font-bold uppercase tracking-wider">
                  WhatsApp Live Alerts
                </h3>
              </div>
              <button
                type="button"
                onClick={() => void handleSendTestWhatsApp()}
                disabled={busyAction === 'TEST_WA' || !config.whatsapp.recipientPhone.trim()}
                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-mono font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Bell className="w-3 h-3" />
                <span>{busyAction === 'TEST_WA' ? 'Sending...' : 'Send Test Alert'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[10px] font-mono uppercase opacity-75 block mb-1">
                  Recipient WhatsApp Number
                </label>
                <input
                  type="text"
                  value={config.whatsapp.recipientPhone}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      whatsapp: { ...config.whatsapp, recipientPhone: e.target.value },
                    })
                  }
                  placeholder="+1 555 010 9999"
                  className={inputCls}
                />
              </div>
              <div>
                <label className="text-[10px] font-mono uppercase opacity-75 block mb-1">
                  Transport Provider
                </label>
                <select
                  value={config.whatsapp.provider}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      whatsapp: {
                        ...config.whatsapp,
                        provider: e.target.value as FullAutopilotModule25Config['whatsapp']['provider'],
                      },
                    })
                  }
                  className={inputCls}
                >
                  <option value="AUTO">Auto (Cloud API / Twilio / Webhook)</option>
                  <option value="META_CLOUD_API">Meta WhatsApp Business Cloud API</option>
                  <option value="TWILIO_WHATSAPP">Twilio WhatsApp API</option>
                  <option value="CUSTOM_WEBHOOK">Custom WhatsApp Webhook URL</option>
                </select>
              </div>
            </div>

            <div>
              <label className="text-[10px] font-mono uppercase opacity-75 block mb-1">
                Optional Custom Webhook Relay URL (or configure WHATSAPP_CLOUD_TOKEN / TWILIO_* env)
              </label>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={config.whatsapp.webhookUrl || ''}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      whatsapp: { ...config.whatsapp, webhookUrl: e.target.value },
                    })
                  }
                  placeholder="https://your-whatsapp-relay.example/notify"
                  className={inputCls}
                />
                <button
                  type="button"
                  onClick={() =>
                    void saveConfigPatch(
                      { whatsapp: config.whatsapp },
                      'WhatsApp notification settings saved cleanly.'
                    )
                  }
                  className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-mono font-bold shrink-0 cursor-pointer"
                >
                  Save
                </button>
              </div>
            </div>

            {/* Recent WhatsApp Dispatch Audit Log */}
            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
              <div className="text-[10px] font-mono uppercase opacity-70">
                Recent WhatsApp Alert Dispatches ({waLogs.length})
              </div>
              {waLogs.length === 0 ? (
                <div className="text-[11px] font-mono opacity-65 p-2 rounded border border-dashed border-terminal-border/60">
                  No WhatsApp alerts dispatched yet. Click &ldquo;Send Test Alert&rdquo; or enable 24/7 Full Autopilot above.
                </div>
              ) : (
                waLogs.slice(0, 6).map((log) => (
                  <div
                    key={log.id}
                    className="p-2 rounded-lg border border-terminal-border/60 bg-black/20 text-[10px] font-mono flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-bold truncate">
                        {log.symbol} {log.direction} [{log.grade}] &rarr; {log.recipientPhone}
                      </div>
                      <div className="opacity-75 truncate">
                        {log.providerUsed} • {log.deliveryStatus}
                      </div>
                    </div>
                    <a
                      href={log.waMeDeepLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2 py-1 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shrink-0 flex items-center gap-1 hover:bg-emerald-500/30"
                      title={`Open pre-filled WhatsApp Web/App message to ${log.recipientPhone}`}
                    >
                      <span>wa.me</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Section 3: Personal MetaTrader 5 Credentials & Live Replication */}
      <div className={`rounded-2xl border p-4 sm:p-5 ${cardBg}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3 mb-3.5 border-terminal-border/40">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-mono font-bold uppercase tracking-wide">
              MetaTrader 5 Direct Account Bridge (Price-Locked Mirroring)
            </h3>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border flex items-center gap-1 ${
                config.mt5.connectionState === 'CONNECTED'
                  ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/50'
                  : 'bg-amber-500/20 text-amber-300 border-amber-500/50'
              }`}
            >
              {config.mt5.connectionState === 'CONNECTED' ? (
                <Wifi className="w-3 h-3" />
              ) : (
                <WifiOff className="w-3 h-3" />
              )}
              <span>{config.mt5.connectionState}</span>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowScript(!showScript)}
              className={`px-2.5 py-1 rounded-lg border text-xs font-mono font-bold flex items-center gap-1 cursor-pointer ${
                isLight
                  ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-800'
                  : 'bg-terminal-800 hover:bg-terminal-700 border-terminal-border text-cyan-300'
              }`}
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>{showScript ? 'Hide Local MT5 Script' : 'Local MT5 Python Bridge Script'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleTestMt5()}
              disabled={busyAction === 'TEST_MT5'}
              className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-mono font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>{busyAction === 'TEST_MT5' ? 'Testing...' : 'Test MT5 Handshake'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-3">
          <div>
            <label className="text-[10px] font-mono uppercase opacity-75 block mb-1">
              MT5 Account Login Number
            </label>
            <input
              type="text"
              value={config.mt5.accountLogin}
              onChange={(e) =>
                setConfig({
                  ...config,
                  mt5: { ...config.mt5, accountLogin: e.target.value },
                })
              }
              placeholder="e.g. 50192841"
              className={inputCls}
            />
          </div>

          <div>
            <label className="text-[10px] font-mono uppercase opacity-75 block mb-1">
              MT5 Broker Server Name
            </label>
            <input
              type="text"
              value={config.mt5.brokerServer}
              onChange={(e) =>
                setConfig({
                  ...config,
                  mt5: { ...config.mt5, brokerServer: e.target.value },
                })
              }
              placeholder="e.g. ICMarketsSC-Demo or Exness-MT5Real"
              className={inputCls}
            />
          </div>

          <div>
            <label className="text-[10px] font-mono uppercase opacity-75 block mb-1 flex items-center gap-1">
              <KeyRound className="w-3 h-3 text-cyan-400" />
              <span>MT5 Password {config.mt5.hasPasswordStored ? '(Stored)' : ''}</span>
            </label>
            <input
              type="password"
              value={mt5PasswordInput}
              onChange={(e) => setMt5PasswordInput(e.target.value)}
              placeholder={config.mt5.hasPasswordStored ? '•••••••• (enter only to replace)' : 'Enter MT5 trading password'}
              className={inputCls}
            />
          </div>

          <div>
            <label className="text-[10px] font-mono uppercase opacity-75 block mb-1">
              Bridge Transport Mode
            </label>
            <select
              value={config.mt5.transport}
              onChange={(e) =>
                setConfig({
                  ...config,
                  mt5: {
                    ...config.mt5,
                    transport: e.target.value as FullAutopilotModule25Config['mt5']['transport'],
                  },
                })
              }
              className={inputCls}
            >
              <option value="LOCAL_EA_REST">Direct Local / VPS MT5 Python REST Relay</option>
              <option value="METAAPI_CLOUD">MetaApi Cloud MT5 REST Gateway</option>
            </select>
          </div>

          {config.mt5.transport === 'LOCAL_EA_REST' ? (
            <>
              <div>
                <label className="text-[10px] font-mono uppercase opacity-75 block mb-1">
                  MT5 Bridge Endpoint URL
                </label>
                <input
                  type="url"
                  value={config.mt5.bridgeUrl || ''}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      mt5: { ...config.mt5, bridgeUrl: e.target.value },
                    })
                  }
                  placeholder="http://127.0.0.1:8765"
                  className={inputCls}
                />
              </div>
              <div>
                <label className="text-[10px] font-mono uppercase opacity-75 block mb-1">
                  Relay Bearer Secret {config.mt5.hasBridgeSecretStored ? '(Stored)' : ''}
                </label>
                <input
                  type="password"
                  value={bridgeSecretInput}
                  onChange={(e) => setBridgeSecretInput(e.target.value)}
                  placeholder="Optional shared secret token"
                  className={inputCls}
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="text-[10px] font-mono uppercase opacity-75 block mb-1">
                  MetaApi Account ID
                </label>
                <input
                  type="text"
                  value={config.mt5.metaApiAccountId || ''}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      mt5: { ...config.mt5, metaApiAccountId: e.target.value },
                    })
                  }
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  className={inputCls}
                />
              </div>
              <div>
                <label className="text-[10px] font-mono uppercase opacity-75 block mb-1">
                  MetaApi Auth Token {config.mt5.hasMetaApiTokenStored ? '(Stored)' : ''}
                </label>
                <input
                  type="password"
                  value={metaApiTokenInput}
                  onChange={(e) => setMetaApiTokenInput(e.target.value)}
                  placeholder="Enter MetaApi Cloud token"
                  className={inputCls}
                />
              </div>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-terminal-border/40">
          <div className="flex flex-wrap items-center gap-4 text-xs font-mono">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={config.mt5.replicateAutopilotTrades}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    mt5: { ...config.mt5, replicateAutopilotTrades: e.target.checked },
                  })
                }
                className="w-3.5 h-3.5 accent-cyan-500"
              />
              <span>Mirror Autopilot Trades to MT5</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={config.mt5.replicateManualTrades}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    mt5: { ...config.mt5, replicateManualTrades: e.target.checked },
                  })
                }
                className="w-3.5 h-3.5 accent-cyan-500"
              />
              <span>Mirror Manual Dispatches to MT5</span>
            </label>
            <span className="text-emerald-400 font-bold">Max Slippage Deviation: 0 pts (Locked)</span>
          </div>

          <button
            type="button"
            onClick={() =>
              void saveConfigPatch(
                {
                  mt5: {
                    ...config.mt5,
                    ...(mt5PasswordInput ? { password: mt5PasswordInput } : {}),
                    ...(metaApiTokenInput ? { metaApiToken: metaApiTokenInput } : {}),
                    ...(bridgeSecretInput ? { bridgeSecret: bridgeSecretInput } : {}),
                  },
                },
                'MT5 Bridge credentials stored securely and synced with Firestore.'
              )
            }
            disabled={busyAction === 'SAVE'}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-mono font-bold cursor-pointer disabled:opacity-50"
          >
            {busyAction === 'SAVE' ? 'Saving...' : 'Save MT5 Credentials & Sync'}
          </button>
        </div>

        {showScript && bridgeScript && (
          <div className={`mt-4 p-3 rounded-xl border font-mono text-[11px] ${subCardBg}`}>
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="font-bold text-cyan-400">
                qri_mt5_bridge.py — Run alongside MetaTrader 5 Desktop on Windows
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void navigator.clipboard?.writeText(bridgeScript)}
                  className="px-2 py-1 rounded bg-terminal-800 border border-terminal-border text-xs flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  <span>Copy</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPythonBridge}
                  className="px-2 py-1 rounded bg-cyan-600 text-white text-xs flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  <span>Download .py</span>
                </button>
              </div>
            </div>
            <pre className="overflow-x-auto max-h-60 text-[10px] leading-relaxed p-2 rounded bg-black/40 text-slate-200">
              {bridgeScript}
            </pre>
          </div>
        )}

        {/* Replicated Order Audit Ledger */}
        <div className="mt-4 pt-3 border-t border-terminal-border/40">
          <div className="flex items-center justify-between text-xs font-mono font-bold mb-2">
            <span>MT5 Replicated Trade Audit Ledger ({orders.length})</span>
            <span className="text-[10px] opacity-75">Mode: {isExecMode ? 'AUTO-MIRROR ON' : 'ALERT-ONLY'}</span>
          </div>
          {orders.length === 0 ? (
            <div className="p-3 rounded-lg border border-dashed border-terminal-border/60 text-xs font-mono opacity-70">
              No mirrored MT5 executions logged yet. Dispatches in Notification &amp; Execution mode or manual terminal orders appear here with locked entry price and ticket ID.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono text-[11px] border-collapse">
                <thead>
                  <tr className="border-b border-terminal-border/60 opacity-75">
                    <th className="py-1.5 pr-3">Symbol</th>
                    <th className="py-1.5 pr-3">Side</th>
                    <th className="py-1.5 pr-3">Lots</th>
                    <th className="py-1.5 pr-3">Locked Entry</th>
                    <th className="py-1.5 pr-3">SL / TP</th>
                    <th className="py-1.5 pr-3">Status</th>
                    <th className="py-1.5">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.slice(0, 12).map((o) => (
                    <tr key={o.id} className="border-b border-terminal-border/30">
                      <td className="py-1.5 pr-3 font-bold">
                        {o.symbol} ({o.mt5Symbol})
                      </td>
                      <td
                        className={`py-1.5 pr-3 font-bold ${
                          o.side === 'BUY' ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {o.side} [{o.grade}]
                      </td>
                      <td className="py-1.5 pr-3">{o.lots}</td>
                      <td className="py-1.5 pr-3 font-bold text-cyan-400">{o.lockedEntryPrice}</td>
                      <td className="py-1.5 pr-3">
                        {o.stopLoss} / {o.takeProfit}
                      </td>
                      <td className="py-1.5 pr-3">
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            o.status === 'MIRRORED_LIVE'
                              ? 'bg-emerald-500/20 text-emerald-400'
                              : o.status === 'FAILED'
                              ? 'bg-rose-500/20 text-rose-400'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {o.status === 'MIRRORED_LIVE' ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : o.status === 'FAILED' ? (
                            <XCircle className="w-3 h-3" />
                          ) : (
                            <Activity className="w-3 h-3" />
                          )}
                          {o.status}
                        </span>
                      </td>
                      <td className="py-1.5 opacity-80">{o.mt5TicketId || o.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Propagated Immutable SSOT Execution Reports */}
        <div className="mt-4 pt-3 border-t border-terminal-border/40">
          <div className="flex items-center justify-between text-xs font-mono font-bold mb-2">
            <span>Propagated Immutable SSOT Execution Reports ({verifiedReports.length})</span>
            <span className="text-[10px] opacity-75">Direct Bridge Intake</span>
          </div>
          {verifiedReports.length === 0 ? (
            <div className="p-3 rounded-lg border border-dashed border-terminal-border/60 text-xs font-mono opacity-70">
              No immutable strategy reports propagated yet. Execute any adapter or Fusion pipeline to arm SSOT bridge levels here.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 font-mono text-[11px]">
              {verifiedReports.slice(0, 6).map((vr) => (
                <div key={vr.reportId} className={`p-2.5 rounded-lg border ${subCardBg} space-y-1`}>
                  <div className="flex items-center justify-between gap-2">
                    <strong className="truncate">{vr.symbol} • {vr.direction}</strong>
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                      vr.status === 'ACCEPTED' ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'
                    }`}>
                      {vr.status}
                    </span>
                  </div>
                  <div className="text-[10px] opacity-85 flex flex-wrap gap-2">
                    <span>Entry: <strong>{vr.entryPrice}</strong></span>
                    <span>SL: <strong>{vr.stopLoss}</strong></span>
                    <span>TP: <strong>{vr.takeProfit}</strong></span>
                    <span>Stop-Lots: <strong>{vr.structuralStopLots}</strong></span>
                  </div>
                  <div className="text-[9px] opacity-70 truncate">SHA256: {vr.reportHash}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
