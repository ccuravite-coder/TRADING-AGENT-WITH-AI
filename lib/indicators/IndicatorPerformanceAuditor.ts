/**
 * lib/indicators/IndicatorPerformanceAuditor.ts
 * Continuous Live-Performance Auditing & Telemetry Logger for the Indicator Engine.
 * Tracks every emitted indicator trade credential from entry to single-target completion,
 * trailing profit-lock exit, or structural/momentum invalidation abort, comparing
 * rolling live win rate against the 2-pass calibrated KB benchmark and flagging decay (<80%).
 */

import { runIndicatorTwoPassCalibration } from './IndicatorKnowledgeBase';

export type LiveTradeOutcomeStatus =
  | 'OPEN'
  | 'TARGET_HIT'
  | 'TRAILING_PROFIT_LOCK_EXIT'
  | 'STRUCTURAL_INVALIDATION_ABORT'
  | 'STOPPED_OUT';

export interface LiveIndicatorAuditEntry {
  signalId: string;
  strategyId: string;
  strategyName: string;
  symbol: string;
  timeframe: string;
  direction: 'BUY' | 'SELL';
  entryPrice: number;
  initialStopLoss: number;
  currentStopLoss: number;
  singleTarget: number;
  benchmarkWinRatePct: number;
  status: LiveTradeOutcomeStatus;
  realizedR: number;
  openedAt: number;
  closedAt?: number;
  note: string;
}

export interface StrategyHealthTelemetry {
  strategyId: string;
  strategyName: string;
  totalTracked: number;
  closedCount: number;
  wins: number;
  liveWinRatePct: number;
  benchmarkWinRatePct: number;
  driftPct: number;
  flaggedForRecalibration: boolean;
}

export interface IndicatorAuditorSummary {
  totalLoggedSignals: number;
  openCount: number;
  closedCount: number;
  overallLiveWinRatePct: number;
  flaggedDecayStrategies: StrategyHealthTelemetry[];
  recentEntries: LiveIndicatorAuditEntry[];
  secondaryRecalibrationCount: number;
  lastRecalibratedAt: number | null;
}

class IndicatorPerformanceAuditor {
  private readonly records = new Map<string, LiveIndicatorAuditEntry>();
  private secondaryRecalibrationCount = 0;
  private lastRecalibratedAt: number | null = null;

  public recordOpenSignal(params: {
    signalId: string;
    strategyId: string;
    strategyName: string;
    symbol: string;
    timeframe: string;
    direction: 'BUY' | 'SELL';
    entryPrice: number;
    initialStopLoss: number;
    singleTarget: number;
    benchmarkWinRatePct: number;
  }): void {
    if (this.records.has(params.signalId)) return;
    this.records.set(params.signalId, {
      signalId: params.signalId,
      strategyId: params.strategyId,
      strategyName: params.strategyName,
      symbol: params.symbol,
      timeframe: params.timeframe,
      direction: params.direction,
      entryPrice: params.entryPrice,
      initialStopLoss: params.initialStopLoss,
      currentStopLoss: params.initialStopLoss,
      singleTarget: params.singleTarget,
      benchmarkWinRatePct: params.benchmarkWinRatePct,
      status: 'OPEN',
      realizedR: 0,
      openedAt: Date.now(),
      note: 'Active live monitoring anchored to 2-pass benchmark.',
    });
    if (this.records.size > 250) {
      const oldestKey = this.records.keys().next().value;
      if (oldestKey) this.records.delete(oldestKey);
    }
  }

  public closeSignalOutcome(params: {
    signalId: string;
    status: Exclude<LiveTradeOutcomeStatus, 'OPEN'>;
    exitPrice: number;
    note?: string;
  }): void {
    const rec = this.records.get(params.signalId);
    if (!rec || rec.status !== 'OPEN') return;
    const risk = Math.max(Math.abs(rec.entryPrice - rec.initialStopLoss), 1e-6);
    const rawR =
      rec.direction === 'BUY'
        ? (params.exitPrice - rec.entryPrice) / risk
        : (rec.entryPrice - params.exitPrice) / risk;

    rec.status = params.status;
    rec.currentStopLoss = params.exitPrice;
    rec.realizedR = Number(rawR.toFixed(2));
    rec.closedAt = Date.now();
    rec.note = params.note || `Closed via ${params.status} @ ${params.exitPrice}`;
    this.records.set(params.signalId, rec);

    // Check if decay requires automated secondary recalibration
    const stratHealth = this.computeStrategyHealth(rec.strategyId);
    if (stratHealth?.flaggedForRecalibration) {
      runIndicatorTwoPassCalibration(true);
      this.secondaryRecalibrationCount++;
      this.lastRecalibratedAt = Date.now();
    }
  }

  public updateTrailingStop(signalId: string, newStopLoss: number, currentProfitR: number): void {
    const rec = this.records.get(signalId);
    if (!rec || rec.status !== 'OPEN') return;
    rec.currentStopLoss = newStopLoss;
    rec.realizedR = currentProfitR;
    this.records.set(signalId, rec);
  }

  private computeStrategyHealth(strategyId: string): StrategyHealthTelemetry | null {
    const matching = Array.from(this.records.values()).filter((r) => r.strategyId === strategyId);
    if (matching.length === 0) return null;
    const closed = matching.filter((r) => r.status !== 'OPEN');
    const wins = closed.filter(
      (r) =>
        r.status === 'TARGET_HIT' ||
        r.status === 'TRAILING_PROFIT_LOCK_EXIT' ||
        r.realizedR > 0
    ).length;
    const liveWr = closed.length > 0 ? Number(((wins / closed.length) * 100).toFixed(2)) : matching[0].benchmarkWinRatePct;
    const benchmark = matching[0].benchmarkWinRatePct;
    const drift = Number((liveWr - benchmark).toFixed(2));
    const flagged = closed.length >= 3 && liveWr < 80;

    return {
      strategyId,
      strategyName: matching[0].strategyName,
      totalTracked: matching.length,
      closedCount: closed.length,
      wins,
      liveWinRatePct: liveWr,
      benchmarkWinRatePct: benchmark,
      driftPct: drift,
      flaggedForRecalibration: flagged,
    };
  }

  public triggerManualSecondaryRecalibration(): IndicatorAuditorSummary {
    runIndicatorTwoPassCalibration(true);
    this.secondaryRecalibrationCount++;
    this.lastRecalibratedAt = Date.now();
    return this.getSummary();
  }

  public getSummary(): IndicatorAuditorSummary {
    const all = Array.from(this.records.values());
    const open = all.filter((r) => r.status === 'OPEN');
    const closed = all.filter((r) => r.status !== 'OPEN');
    const wins = closed.filter(
      (r) =>
        r.status === 'TARGET_HIT' ||
        r.status === 'TRAILING_PROFIT_LOCK_EXIT' ||
        r.realizedR > 0
    ).length;
    const overallLiveWr =
      closed.length > 0 ? Number(((wins / closed.length) * 100).toFixed(2)) : 100;

    const uniqueIds = Array.from(new Set(all.map((r) => r.strategyId)));
    const flaggedDecayStrategies = uniqueIds
      .map((id) => this.computeStrategyHealth(id))
      .filter((h): h is StrategyHealthTelemetry => Boolean(h && h.flaggedForRecalibration));

    return {
      totalLoggedSignals: all.length,
      openCount: open.length,
      closedCount: closed.length,
      overallLiveWinRatePct: overallLiveWr,
      flaggedDecayStrategies,
      recentEntries: all.slice(-8).reverse(),
      secondaryRecalibrationCount: this.secondaryRecalibrationCount,
      lastRecalibratedAt: this.lastRecalibratedAt,
    };
  }
}

export const indicatorPerformanceAuditor = new IndicatorPerformanceAuditor();
