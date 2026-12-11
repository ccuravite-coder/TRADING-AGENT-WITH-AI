import { CurrencyPair, SignalDirection, TimeFrame } from './types';
import type { ImmutableExecutionReport } from './strategy-platform/types';
import { PIP_VALUES } from './marketData';

export type UnifiedBusChannel =
  | 'MARKET_TICK'
  | 'ORDER_FLOW_PULSE'
  | 'VOLATILITY_SHIFT'
  | 'AGENT_MATRIX_RECALIBRATED'
  | 'PARITY_AUDIT'
  | 'LEDGER_UPDATE'
  | 'EXECUTION_REPORT_PUBLISHED';

export interface SynchronizedAgentStatus {
  agentIndex: number; // 00 .. 24 (24 autonomous specialists / operational modules)
  id: string;
  name: string;
  category: 'CORE_DESK' | 'EXECUTION_RISK' | 'ANALYTICS_VISION' | 'INSTITUTIONAL_SUITE';
  symbol: CurrencyPair;
  executablePrice: number;
  theoreticalPrice: number;
  parityDeltaPips: number;
  bias: SignalDirection | 'HOLD' | 'NEUTRAL';
  confidence: number;
  subMsDispatchMs: number;
  lastSyncedAt: number;
  status: 'SYNCHRONIZED' | 'RECALIBRATING' | 'LOCKED_IN_TRADE' | 'FROZEN';
}

export interface UnifiedBusEventMap {
  MARKET_TICK: {
    symbol: CurrencyPair;
    timeframe: TimeFrame;
    bid: number;
    ask: number;
    mid: number;
    spreadPips: number;
    atr?: number;
    momentumBps?: number;
    rsi14?: number;
    timestamp: number;
    dispatchMs: number;
  };
  ORDER_FLOW_PULSE: {
    symbol: CurrencyPair;
    cvd: number;
    buyingPressurePercent: number;
    diagonalRatio: number;
    pocPrice: number;
    bid: number;
    ask: number;
    timestamp: number;
    dispatchMs: number;
  };
  VOLATILITY_SHIFT: {
    symbol: CurrencyPair;
    atr: number;
    volatilityRegime: 'LOW' | 'NORMAL' | 'HIGH' | 'EXTREME';
    roc5BarPercent: number;
    rsi14: number;
    timestamp: number;
    dispatchMs: number;
  };
  AGENT_MATRIX_RECALIBRATED: {
    symbol: CurrencyPair;
    timeframe: TimeFrame;
    consensusDirection: 'BUY' | 'SELL' | 'HOLD';
    overallConfidence: number;
    entryPrice: number;
    executableBid: number;
    executableAsk: number;
    slippagePips: number;
    stopLoss: number;
    takeProfit: number;
    riskReward: number;
    agentsCount: number;
    dispatchMs: number;
    timestamp: number;
  };
  PARITY_AUDIT: {
    symbol: CurrencyPair;
    proposedEntry: number;
    executableRate: number;
    tolerancePips: number;
    withinTolerance: boolean;
    status: 'LOCKED_EXACT' | 'CLAMPED_EXECUTABLE' | 'ACTIVE_TRADE_IMMUTABLE';
    timestamp: number;
  };
  LEDGER_UPDATE: {
    balance: number;
    equity: number;
    freeMargin: number;
    openPositionsCount: number;
    timestamp: number;
  };
  EXECUTION_REPORT_PUBLISHED: {
    report: ImmutableExecutionReport;
    timestamp: number;
  };
}

export type UnifiedBusListener<K extends UnifiedBusChannel> = (payload: UnifiedBusEventMap[K]) => void;

const AGENT_24_BLUEPRINT: Array<{
  agentIndex: number;
  id: string;
  name: string;
  category: SynchronizedAgentStatus['category'];
}> = [
  { agentIndex: 0, id: '00_ecosystem', name: '00 Autonomous Directed Graph', category: 'EXECUTION_RISK' },
  { agentIndex: 1, id: '01_terminal', name: '01 Terminal Spot & Order Router', category: 'EXECUTION_RISK' },
  { agentIndex: 2, id: '02_knowledge', name: '02 Institutional Knowledge Corpus', category: 'CORE_DESK' },
  { agentIndex: 3, id: '03_vision_atlas', name: '03 Vision Atlas Multi-Strategy AI', category: 'ANALYTICS_VISION' },
  { agentIndex: 4, id: '04_swarm_matrix', name: '04 Swarm Intelligence Coordinator', category: 'CORE_DESK' },
  { agentIndex: 5, id: '05_debate_chamber', name: '05 8-Agent Debate Chamber', category: 'CORE_DESK' },
  { agentIndex: 6, id: '06_chief_reviewer', name: '06 Chief Reviewer Gatekeeper', category: 'EXECUTION_RISK' },
  { agentIndex: 7, id: '07_journal_audit', name: '07 Diagnostic Journal & Memory', category: 'ANALYTICS_VISION' },
  { agentIndex: 8, id: '08_news_wire', name: '08 Real-Time News Wire Analyst', category: 'CORE_DESK' },
  { agentIndex: 9, id: '09_order_flow', name: '09 Order Flow & Footprint Desk', category: 'CORE_DESK' },
  { agentIndex: 10, id: '10_macro_calendar', name: '10 Global Macro Economic Calendar', category: 'ANALYTICS_VISION' },
  { agentIndex: 11, id: '11_macro_engine', name: '11 Event-Driven Macro Intelligence', category: 'CORE_DESK' },
  { agentIndex: 12, id: '12_opportunity_scanner', name: '12 Multi-Asset Opportunity Scanner', category: 'ANALYTICS_VISION' },
  { agentIndex: 13, id: '13_var_simulator', name: '13 Monte Carlo VaR Risk Model', category: 'EXECUTION_RISK' },
  { agentIndex: 14, id: '14_backtest_ledger', name: '14 Walk-Forward Replay & Cloud Sync', category: 'ANALYTICS_VISION' },
  { agentIndex: 15, id: '15_scalping_desk', name: '15 Sub-Second Scalp Execution Engine', category: 'EXECUTION_RISK' },
  { agentIndex: 16, id: '16_pipeline_dom', name: '16 7-Stage Pipeline & FIX DOM Bridge', category: 'INSTITUTIONAL_SUITE' },
  { agentIndex: 17, id: '17_tech_screener', name: '17 Pine v5 Technical Screener Agent', category: 'INSTITUTIONAL_SUITE' },
  { agentIndex: 18, id: '18_macro_quant', name: '18 Custom Ratio & Macro Scatter Desk', category: 'INSTITUTIONAL_SUITE' },
  { agentIndex: 19, id: '19_microstructure', name: '19 TPO Profile & Diagonal Footprint', category: 'INSTITUTIONAL_SUITE' },
  { agentIndex: 20, id: '20_options_gex', name: '20 Options IV & Zero-Gamma Flip Desk', category: 'INSTITUTIONAL_SUITE' },
  { agentIndex: 21, id: '21_crypto_onchain', name: '21 Crypto Open Interest & Funding Flow', category: 'INSTITUTIONAL_SUITE' },
  { agentIndex: 22, id: '22_alt_data_alpha', name: '22 Alt-Data Alpha Signal Aggregator', category: 'INSTITUTIONAL_SUITE' },
  { agentIndex: 23, id: '23_quant_lab', name: '23 Quant Formula & Webhook Lab', category: 'INSTITUTIONAL_SUITE' },
  { agentIndex: 24, id: '24_darwin_audit', name: '24 ZuluGuard MAE/MFE & DARWIN Audit', category: 'INSTITUTIONAL_SUITE' },
  { agentIndex: 25, id: '25_mt5_autopilot', name: '25 MT5 Bridge, WhatsApp & 24/7 Autopilot', category: 'EXECUTION_RISK' },
];

class UnifiedEventBusImpl {
  private listeners: Map<UnifiedBusChannel, Set<UnifiedBusListener<any>>> = new Map();
  private agentMatrix: Map<string, SynchronizedAgentStatus> = new Map();
  private sequenceId = 0;
  private lastDispatchMs = 0.05;
  private latestParityAudit: UnifiedBusEventMap['PARITY_AUDIT'] | null = null;

  constructor() {
    const now = Date.now();
    for (const spec of AGENT_24_BLUEPRINT) {
      this.agentMatrix.set(spec.id, {
        agentIndex: spec.agentIndex,
        id: spec.id,
        name: spec.name,
        category: spec.category,
        symbol: 'XAU/USD',
        executablePrice: 0,
        theoreticalPrice: 0,
        parityDeltaPips: 0,
        bias: 'NEUTRAL',
        confidence: 0,
        subMsDispatchMs: 0.05,
        lastSyncedAt: now,
        status: 'SYNCHRONIZED',
      });
    }
  }

  public subscribe<K extends UnifiedBusChannel>(
    channel: K,
    listener: UnifiedBusListener<K>
  ): () => void {
    let set = this.listeners.get(channel);
    if (!set) {
      set = new Set();
      this.listeners.set(channel, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
    };
  }

  public publish<K extends UnifiedBusChannel>(channel: K, payload: UnifiedBusEventMap[K]): number {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.sequenceId += 1;

    const set = this.listeners.get(channel);
    if (set && set.size > 0) {
      for (const listener of set) {
        try {
          listener(payload);
        } catch (err) {
          console.error(`[UnifiedEventBus] Subscriber error on ${channel}:`, err);
        }
      }
    }

    const elapsedMs = typeof performance !== 'undefined' ? performance.now() - t0 : 0.05;
    this.lastDispatchMs = Number(Math.max(0.01, elapsedMs).toFixed(3));
    return this.lastDispatchMs;
  }

  public broadcastTickAndSyncAgents(params: {
    symbol: CurrencyPair;
    timeframe: TimeFrame;
    bid: number;
    ask: number;
    mid: number;
    spreadPips: number;
    atr?: number;
    momentumBps?: number;
    rsi14?: number;
    bias?: SignalDirection | 'HOLD';
    confidence?: number;
    isFrozen?: boolean;
  }): number {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const now = Date.now();
    const executableRate =
      params.bias?.includes('BUY') && params.ask > 0
        ? params.ask
        : params.bias?.includes('SELL') && params.bid > 0
          ? params.bid
          : params.mid;

    for (const [id, agent] of this.agentMatrix.entries()) {
      agent.symbol = params.symbol;
      agent.executablePrice = executableRate;
      agent.theoreticalPrice = executableRate;
      agent.parityDeltaPips = 0;
      if (params.bias) agent.bias = params.bias;
      if (typeof params.confidence === 'number') agent.confidence = params.confidence;
      agent.lastSyncedAt = now;
      agent.status = params.isFrozen ? 'FROZEN' : 'SYNCHRONIZED';
      this.agentMatrix.set(id, agent);
    }

    const dispatchMs = this.publish('MARKET_TICK', {
      symbol: params.symbol,
      timeframe: params.timeframe,
      bid: params.bid,
      ask: params.ask,
      mid: params.mid,
      spreadPips: params.spreadPips,
      atr: params.atr,
      momentumBps: params.momentumBps,
      rsi14: params.rsi14,
      timestamp: now,
      dispatchMs: 0,
    });

    const totalMs = Number(
      Math.max(0.01, (typeof performance !== 'undefined' ? performance.now() - t0 : 0.05) + dispatchMs * 0).toFixed(3)
    );
    for (const agent of this.agentMatrix.values()) {
      agent.subMsDispatchMs = totalMs;
    }
    this.lastDispatchMs = totalMs;
    return totalMs;
  }

  public publishAgentRecalibration(params: {
    symbol: CurrencyPair;
    timeframe: TimeFrame;
    consensusDirection: 'BUY' | 'SELL' | 'HOLD';
    overallConfidence: number;
    entryPrice: number;
    executableBid: number;
    executableAsk: number;
    stopLoss: number;
    takeProfit: number;
    riskReward: number;
    isLockedTrade?: boolean;
    agentBiases?: Partial<Record<string, SignalDirection | 'HOLD'>>;
  }): number {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const now = Date.now();
    const pipMult = PIP_VALUES[params.symbol] || (params.symbol.includes('JPY') ? 0.01 : 0.0001);
    const executableRate =
      params.consensusDirection === 'BUY' && params.executableAsk > 0
        ? params.executableAsk
        : params.consensusDirection === 'SELL' && params.executableBid > 0
          ? params.executableBid
          : (params.executableBid + params.executableAsk) / 2 || params.entryPrice;

    const slippagePips = Number((Math.abs(params.entryPrice - executableRate) / pipMult).toFixed(3));

    for (const [id, agent] of this.agentMatrix.entries()) {
      agent.symbol = params.symbol;
      agent.executablePrice = executableRate;
      agent.theoreticalPrice = params.entryPrice;
      agent.parityDeltaPips = slippagePips;
      agent.bias = params.agentBiases?.[id] || params.consensusDirection;
      agent.confidence = params.overallConfidence;
      agent.lastSyncedAt = now;
      agent.status = params.isLockedTrade ? 'LOCKED_IN_TRADE' : 'SYNCHRONIZED';
      this.agentMatrix.set(id, agent);
    }

    const audit: UnifiedBusEventMap['PARITY_AUDIT'] = {
      symbol: params.symbol,
      proposedEntry: params.entryPrice,
      executableRate,
      tolerancePips: slippagePips,
      withinTolerance: params.isLockedTrade ? true : slippagePips <= 0.5 || Math.abs(params.entryPrice - executableRate) / (executableRate || 1) <= 0.0005,
      status: params.isLockedTrade ? 'ACTIVE_TRADE_IMMUTABLE' : slippagePips === 0 ? 'LOCKED_EXACT' : 'CLAMPED_EXECUTABLE',
      timestamp: now,
    };
    this.latestParityAudit = audit;
    this.publish('PARITY_AUDIT', audit);

    const dispatchMs = this.publish('AGENT_MATRIX_RECALIBRATED', {
      symbol: params.symbol,
      timeframe: params.timeframe,
      consensusDirection: params.consensusDirection,
      overallConfidence: params.overallConfidence,
      entryPrice: params.entryPrice,
      executableBid: params.executableBid,
      executableAsk: params.executableAsk,
      slippagePips,
      stopLoss: params.stopLoss,
      takeProfit: params.takeProfit,
      riskReward: params.riskReward,
      agentsCount: AGENT_24_BLUEPRINT.length,
      dispatchMs: 0,
      timestamp: now,
    });

    const elapsedMs = Number(
      Math.max(0.01, typeof performance !== 'undefined' ? performance.now() - t0 : dispatchMs).toFixed(3)
    );
    for (const agent of this.agentMatrix.values()) {
      agent.subMsDispatchMs = elapsedMs;
    }
    this.lastDispatchMs = elapsedMs;
    return elapsedMs;
  }

  public getSynchronizedAgentMatrix(symbol?: CurrencyPair): SynchronizedAgentStatus[] {
    return Array.from(this.agentMatrix.values()).map((a) => ({
      ...a,
      symbol: symbol || a.symbol,
    }));
  }

  public getMetrics() {
    return {
      sequenceId: this.sequenceId,
      lastDispatchMs: this.lastDispatchMs,
      synchronizedAgentsCount: AGENT_24_BLUEPRINT.length,
      latestParityAudit: this.latestParityAudit,
    };
  }
}

export const unifiedEventBus = new UnifiedEventBusImpl();
