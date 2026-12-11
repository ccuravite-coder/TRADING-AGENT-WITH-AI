/**
 * lib/proximityValidationEngine.ts
 * Centralized Proximity Validation, Clamping & Single-Tick Drift Invalidation Engine.
 *
 * Enforces system-wide spatial discipline across Vision Atlas Lab, Terminal, and all 25 modules:
 *  1. Bounds every entry credential (manual or autonomous) within the asset's primary pip proximity window.
 *  2. Never discards out-of-window structural zones/levels: automatically recalculates using LTF microstructure
 *     anchors (1m/5m/15m swings, FVGs, OBs) or clamps to the nearest valid structural inflection point.
 *  3. Detects high-grade (A+ / A) setups outside the primary window confirmed by Price Retracement or CHoCH,
 *     highlights them with explicit priority tags, and logs them for analysis sidebars & decks.
 *  4. Subjects active credentials to continuous single-tick volatility drift invalidation and atomically
 *     synchronizes Chart.js annotations with Navigation Deck numerical telemetry.
 */

import { Candle, CurrencyPair } from './types';
import { PIP_VALUES, getSymbolDecimals } from './marketData';
import { calculateEMA, detectSmartMoneyConcepts } from './indicators';
import { liveMarketAnchorConstraintEngine } from './liveMarketAnchorConstraintEngine';

export type ProximityRecalculationMethod =
  | 'PRIMARY_WITHIN_WINDOW'
  | 'LTF_MICROSTRUCTURE_RECALC'
  | 'CLAMPED_STRUCTURAL_INFLECTION';

export type PriorityConfirmationKind = 'CHOCH' | 'RETRACEMENT' | 'CHOCH_AND_RETRACEMENT';

export interface ProximitySpec {
  symbol: string;
  decimals: number;
  pipMultiplier: number;
  primaryWindowPips: number;
  primaryWindowPriceSpan: number;
  maxMarkerRadiusPips: number;
  volatilityDriftThresholdPips: number;
}

export interface PrioritySetupLogEntry {
  id: string;
  symbol: string;
  timeframe: string;
  direction: 'BUY' | 'SELL';
  grade: 'A+' | 'A';
  priorityTag: string;
  confirmationKind: PriorityConfirmationKind;
  originalStructuralEntry: number;
  originalDistancePips: number;
  clampedExecutionEntry: number;
  clampedDistancePips: number;
  stopLoss: number;
  takeProfit1: number;
  livePrice: number;
  sourceModule: string;
  rationale: string;
  loggedAt: number;
}

export interface ProximityCredentialResult {
  symbol: string;
  direction: 'BUY' | 'SELL' | 'HOLD';
  livePrice: number;
  proposedEntry: number;
  entryPrice: number;
  entryZoneMin: number;
  entryZoneMax: number;
  stopLoss: number;
  takeProfit1: number;
  takeProfit2: number;
  riskRewardRatio: number;
  rawDistancePips: number;
  entryDistancePips: number;
  primaryWindowPips: number;
  withinPrimaryWindow: boolean;
  isClamped: boolean;
  recalculationMethod: ProximityRecalculationMethod;
  ltfAnchorPrice?: number;
  isPriorityHighGrade: boolean;
  priorityTag?: string;
  confirmationKind?: PriorityConfirmationKind;
  originalStructuralEntry?: number;
  originalDistancePips?: number;
  rationale: string;
  timestamp: number;
}

export interface SingleTickDriftResult {
  symbol: string;
  expired: boolean;
  status: 'VALID' | 'EXPIRED_VOLATILITY_DRIFT';
  anchoredEntryPrice: number;
  livePrice: number;
  driftPips: number;
  volatilityDriftThresholdPips: number;
  expiredAtEpochMs?: number;
  reason?: string;
}

export interface AtomicChartDeckSyncState {
  symbol: string;
  timeframe: string;
  direction: 'BUY' | 'SELL' | 'HOLD';
  grade: string;
  livePrice: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit1: number;
  takeProfit2: number;
  riskReward: number;
  entryDistancePips: number;
  primaryWindowPips: number;
  recalculationMethod: ProximityRecalculationMethod;
  isClamped: boolean;
  isPriorityHighGrade: boolean;
  priorityTag?: string;
  confirmationKind?: PriorityConfirmationKind;
  originalStructuralEntry?: number;
  originalDistancePips?: number;
  driftStatus: 'VALID' | 'EXPIRED_VOLATILITY_DRIFT';
  driftPips: number;
  volatilityThresholdPips: number;
  sourceModule: string;
  syncedAt: number;
  syncSeq: number;
}

export type ProximitySyncListener = (state: AtomicChartDeckSyncState) => void;

class ProximityValidationEngine {
  private static instance: ProximityValidationEngine;
  private priorityLogs: PrioritySetupLogEntry[] = [];
  private atomicSyncStates: Map<string, AtomicChartDeckSyncState> = new Map();
  private expiredHistory: SingleTickDriftResult[] = [];
  private listeners: Set<ProximitySyncListener> = new Set();
  private syncSeq = 0;

  private constructor() {}

  public static getInstance(): ProximityValidationEngine {
    if (!ProximityValidationEngine.instance) {
      ProximityValidationEngine.instance = new ProximityValidationEngine();
    }
    return ProximityValidationEngine.instance;
  }

  public getProximitySpec(symbol: CurrencyPair | string, atr?: number, maxProximityPipsOverride?: number): ProximitySpec {
    const cleanSym = (symbol || 'EUR/USD').trim();
    const spec = liveMarketAnchorConstraintEngine.getTightVarianceSpec(cleanSym);
    const pipMultiplier =
      PIP_VALUES[cleanSym as CurrencyPair] || spec.pipMultiplier || (cleanSym.includes('JPY') ? 0.01 : 0.0001);
    const decimals = getSymbolDecimals(cleanSym) || spec.decimals;

    const primaryWindowPips =
      typeof maxProximityPipsOverride === 'number' && maxProximityPipsOverride > 0
        ? maxProximityPipsOverride
        : spec.maxEntryVariancePips;

    const primaryWindowPriceSpan = Number((primaryWindowPips * pipMultiplier).toFixed(decimals));
    const maxMarkerRadiusPips = Math.max(spec.maxStopLossPips * 1.4, primaryWindowPips * 2.5);

    const atrPips = typeof atr === 'number' && atr > 0 ? atr / pipMultiplier : 0;
    const volatilityDriftThresholdPips = Number(
      Math.max(
        Math.min(10.0, primaryWindowPips * 1.15),
        Math.min(
          spec.maxStopLossPips * 0.45,
          atrPips > 0 ? atrPips * 0.55 : primaryWindowPips * 0.95
        )
      ).toFixed(2)
    );

    return {
      symbol: cleanSym,
      decimals,
      pipMultiplier,
      primaryWindowPips,
      primaryWindowPriceSpan,
      maxMarkerRadiusPips,
      volatilityDriftThresholdPips,
    };
  }

  /**
   * Detects lower-timeframe / tail microstructure swing pivots, FVG midpoints & EMA inflection levels
   * residing strictly within [livePrice - windowSpan, livePrice + windowSpan].
   */
  private findLtfMicrostructureAnchor(params: {
    candles?: Candle[];
    ltfCandles?: Candle[];
    direction: 'BUY' | 'SELL' | 'HOLD';
    livePrice: number;
    proposedEntry: number;
    windowSpan: number;
    decimals: number;
  }): number | null {
    const { candles = [], ltfCandles = [], direction, livePrice, proposedEntry, windowSpan, decimals } = params;
    const sourceBars = ltfCandles.length >= 6 ? ltfCandles : candles.slice(-18);
    if (sourceBars.length < 4 || windowSpan <= 0) return null;

    const candidates: number[] = [];
    const closes = sourceBars.map((c) => c.close);
    const ema9 = calculateEMA(closes, Math.min(9, closes.length));
    const lastEma9 = ema9[ema9.length - 1];
    if (Number.isFinite(lastEma9)) candidates.push(lastEma9);

    for (let i = 1; i < sourceBars.length - 1; i++) {
      const prev = sourceBars[i - 1];
      const curr = sourceBars[i];
      const next = sourceBars[i + 1];
      if (curr.low <= prev.low && curr.low <= next.low) {
        candidates.push(curr.low);
      }
      if (curr.high >= prev.high && curr.high >= next.high) {
        candidates.push(curr.high);
      }
      // Micro-FVG equilibrium
      if (prev.high < next.low) {
        candidates.push((prev.high + next.low) / 2);
      } else if (prev.low > next.high) {
        candidates.push((prev.low + next.high) / 2);
      }
    }

    const inWindow = candidates.filter((p) => Number.isFinite(p) && p > 0 && Math.abs(p - livePrice) <= windowSpan);
    if (inWindow.length === 0) return null;

    // Prefer anchors aligned with trade side & closest to intended structural pull direction
    const sidePreferred = inWindow.filter((p) =>
      direction === 'BUY' ? p <= livePrice + windowSpan * 0.25 : p >= livePrice - windowSpan * 0.25
    );
    const pool = sidePreferred.length > 0 ? sidePreferred : inWindow;

    pool.sort((a, b) => Math.abs(a - proposedEntry) - Math.abs(b - proposedEntry));
    return Number(pool[0].toFixed(decimals));
  }

  private detectPriorityConfirmation(params: {
    candles?: Candle[];
    structureEvent?: string;
    retracementConfirmed?: boolean;
    chochConfirmed?: boolean;
  }): { hasChoch: boolean; hasRetracement: boolean; kind?: PriorityConfirmationKind } {
    const { candles = [], structureEvent = '', retracementConfirmed, chochConfirmed } = params;
    const upperEvt = structureEvent.toUpperCase();

    let hasChoch = Boolean(chochConfirmed) || upperEvt.includes('CHOCH') || upperEvt.includes('MSS') || upperEvt.includes('CHANGE OF CHARACTER');
    let hasRetracement =
      Boolean(retracementConfirmed) ||
      upperEvt.includes('RETRACE') ||
      upperEvt.includes('GOLDEN') ||
      upperEvt.includes('FVG') ||
      upperEvt.includes('OTE') ||
      upperEvt.includes('FIB');

    if (candles.length >= 6) {
      const smc = detectSmartMoneyConcepts(candles);
      if (smc.marketStructure === 'CHOCH_REVERSAL' || smc.liquiditySweep.detected) {
        hasChoch = true;
      }
      const recent = candles.slice(-24);
      const hi = Math.max(...recent.map((c) => c.high));
      const lo = Math.min(...recent.map((c) => c.low));
      const span = hi - lo;
      const lastClose = candles[candles.length - 1]?.close ?? lo;
      if (span > 0) {
        const retraceRatio = (lastClose - lo) / span;
        if (retraceRatio >= 0.22 && retraceRatio <= 0.786) {
          hasRetracement = true;
        }
      }
    }

    if (hasChoch && hasRetracement) {
      return { hasChoch, hasRetracement, kind: 'CHOCH_AND_RETRACEMENT' };
    }
    if (hasChoch) {
      return { hasChoch, hasRetracement, kind: 'CHOCH' };
    }
    if (hasRetracement) {
      return { hasChoch, hasRetracement, kind: 'RETRACEMENT' };
    }
    return { hasChoch: false, hasRetracement: false };
  }

  /**
   * Core Spatial Constraint Enforcer:
   *  - Bounds entry within `primaryWindowPips` of live spot price.
   *  - Recalculates from LTF microstructure or clamps to nearest valid structural inflection when outside window.
   *  - Preserves & logs `A+` / `A` Retracement / CHoCH setups as distinct Priority Setups for analysis sidebars.
   */
  public validateAndClampCredential(params: {
    symbol: CurrencyPair | string;
    direction: 'BUY' | 'SELL' | 'HOLD';
    proposedEntry: number;
    proposedStopLoss?: number;
    proposedTakeProfit1?: number;
    proposedTakeProfit2?: number;
    livePrice: number;
    bid?: number;
    ask?: number;
    grade?: 'A+' | 'A' | 'B' | 'C' | 'D' | 'F' | string;
    candles?: Candle[];
    ltfCandles?: Candle[];
    atr?: number;
    structureEvent?: string;
    retracementConfirmed?: boolean;
    chochConfirmed?: boolean;
    maxProximityPips?: number;
    sourceModule?: string;
    timeframe?: string;
    skipPriorityLog?: boolean;
  }): ProximityCredentialResult {
    const {
      symbol,
      direction,
      proposedEntry,
      proposedStopLoss,
      proposedTakeProfit1,
      proposedTakeProfit2,
      livePrice,
      bid,
      ask,
      grade = 'B',
      candles = [],
      ltfCandles = [],
      atr,
      structureEvent,
      retracementConfirmed,
      chochConfirmed,
      maxProximityPips,
      sourceModule = 'SYSTEM',
      timeframe = '1h',
      skipPriorityLog = false,
    } = params;

    const spec = this.getProximitySpec(symbol, atr, maxProximityPips);
    const safeLive = Number.isFinite(livePrice) && livePrice > 0 ? livePrice : liveMarketAnchorConstraintEngine.getAuthoritativeSpotPrice(symbol);
    const execRef =
      direction === 'BUY' && typeof ask === 'number' && ask > 0
        ? ask
        : direction === 'SELL' && typeof bid === 'number' && bid > 0
          ? bid
          : safeLive;

    const safeProposed = Number.isFinite(proposedEntry) && proposedEntry > 0 ? proposedEntry : execRef;
    const rawDistancePips = Number((Math.abs(safeProposed - safeLive) / spec.pipMultiplier).toFixed(2));
    const windowSpan = spec.primaryWindowPriceSpan;

    const normalizedGrade = grade === 'A+' ? 'A+' : grade === 'A' ? 'A' : undefined;
    const confirm = this.detectPriorityConfirmation({
      candles,
      structureEvent,
      retracementConfirmed,
      chochConfirmed,
    });
    const isPriorityHighGrade =
      rawDistancePips > spec.primaryWindowPips &&
      Boolean(normalizedGrade) &&
      (confirm.hasChoch || confirm.hasRetracement);

    let finalEntry = Number(safeProposed.toFixed(spec.decimals));
    let recalculationMethod: ProximityRecalculationMethod = 'PRIMARY_WITHIN_WINDOW';
    let isClamped = false;
    let ltfAnchorPrice: number | undefined;

    if (direction !== 'HOLD' && rawDistancePips > spec.primaryWindowPips) {
      isClamped = true;
      const ltfAnchor = this.findLtfMicrostructureAnchor({
        candles,
        ltfCandles,
        direction,
        livePrice: safeLive,
        proposedEntry: safeProposed,
        windowSpan,
        decimals: spec.decimals,
      });

      if (ltfAnchor !== null) {
        finalEntry = ltfAnchor;
        ltfAnchorPrice = ltfAnchor;
        recalculationMethod = 'LTF_MICROSTRUCTURE_RECALC';
      } else {
        // Clamp to nearest valid structural inflection inside [safeLive - windowSpan, safeLive + windowSpan]
        const clampOffset = Math.min(windowSpan * 0.92, Math.abs(safeProposed - safeLive));
        const clampedCandidate = safeProposed < safeLive ? safeLive - clampOffset : safeLive + clampOffset;
        finalEntry = Number(clampedCandidate.toFixed(spec.decimals));
        recalculationMethod = 'CLAMPED_STRUCTURAL_INFLECTION';
      }
    }

    const entryDistancePips = Number((Math.abs(finalEntry - safeLive) / spec.pipMultiplier).toFixed(2));

    // Preserve strict directional & >= 3.0:1 R:R geometry anchored to clamped entryPrice
    const baseSpec = liveMarketAnchorConstraintEngine.getTightVarianceSpec(symbol);
    const rawRiskDist =
      typeof proposedStopLoss === 'number' && proposedStopLoss > 0
        ? Math.abs(finalEntry - proposedStopLoss)
        : ((baseSpec.minStopLossPips + baseSpec.maxStopLossPips) / 2) * spec.pipMultiplier;
    const minRisk = baseSpec.minStopLossPips * spec.pipMultiplier;
    const maxRisk = Math.max(minRisk * 1.2, baseSpec.maxStopLossPips * spec.pipMultiplier);
    const safeRiskDist = Math.max(minRisk, Math.min(maxRisk, rawRiskDist));

    const isBuy = direction === 'BUY';
    const isSell = direction === 'SELL';
    const finalStopLoss = isBuy
      ? Number((finalEntry - safeRiskDist).toFixed(spec.decimals))
      : isSell
        ? Number((finalEntry + safeRiskDist).toFixed(spec.decimals))
        : Number((finalEntry - safeRiskDist).toFixed(spec.decimals));

    const target1MinDist = safeRiskDist * 3.1;
    const proposedTp1Dist =
      typeof proposedTakeProfit1 === 'number' && proposedTakeProfit1 > 0
        ? isBuy
          ? proposedTakeProfit1 - finalEntry
          : isSell
            ? finalEntry - proposedTakeProfit1
            : target1MinDist
        : target1MinDist;
    const finalTp1Dist = Math.min(safeRiskDist * 5.0, Math.max(target1MinDist, proposedTp1Dist));

    const finalTp1 = isSell
      ? Number((finalEntry - finalTp1Dist).toFixed(spec.decimals))
      : Number((finalEntry + finalTp1Dist).toFixed(spec.decimals));

    // Enforce single-target framework (no multi-target TP2 runner divergence)
    const finalTp2 = finalTp1;

    const riskRewardRatio = Number((finalTp1Dist / Math.max(1e-8, safeRiskDist)).toFixed(2));
    const priorityTag =
      isPriorityHighGrade && normalizedGrade && confirm.kind
        ? `PRIORITY ${normalizedGrade} • ${confirm.kind === 'CHOCH_AND_RETRACEMENT' ? 'CHoCH + RETRACEMENT' : confirm.kind}`
        : undefined;

    const rationale = !isClamped
      ? `Entry ${finalEntry.toFixed(spec.decimals)} verified within ${spec.primaryWindowPips}p proximity window (${entryDistancePips}p from spot).`
      : recalculationMethod === 'LTF_MICROSTRUCTURE_RECALC'
        ? `Original level (${safeProposed.toFixed(spec.decimals)}, ${rawDistancePips}p away) recalculated to LTF microstructure anchor ${finalEntry.toFixed(spec.decimals)} (${entryDistancePips}p from spot).`
        : `Original level (${safeProposed.toFixed(spec.decimals)}, ${rawDistancePips}p away) clamped to nearest structural inflection ${finalEntry.toFixed(spec.decimals)} (<= ${spec.primaryWindowPips}p cap).`;

    if (isPriorityHighGrade && normalizedGrade && confirm.kind && direction !== 'HOLD' && !skipPriorityLog) {
      this.recordPriorityLog({
        id: `prio-${spec.symbol}-${direction}-${Math.round(safeProposed * 100)}`,
        symbol: spec.symbol,
        timeframe,
        direction,
        grade: normalizedGrade,
        priorityTag: priorityTag!,
        confirmationKind: confirm.kind,
        originalStructuralEntry: Number(safeProposed.toFixed(spec.decimals)),
        originalDistancePips: rawDistancePips,
        clampedExecutionEntry: finalEntry,
        clampedDistancePips: entryDistancePips,
        stopLoss: finalStopLoss,
        takeProfit1: finalTp1,
        livePrice: safeLive,
        sourceModule,
        rationale,
        loggedAt: Date.now(),
      });
    }

    return {
      symbol: spec.symbol,
      direction,
      livePrice: Number(safeLive.toFixed(spec.decimals)),
      proposedEntry: Number(safeProposed.toFixed(spec.decimals)),
      entryPrice: finalEntry,
      entryZoneMin: finalEntry,
      entryZoneMax: finalEntry,
      stopLoss: finalStopLoss,
      takeProfit1: finalTp1,
      takeProfit2: finalTp2,
      riskRewardRatio,
      rawDistancePips,
      entryDistancePips,
      primaryWindowPips: spec.primaryWindowPips,
      withinPrimaryWindow: entryDistancePips <= spec.primaryWindowPips + 0.01,
      isClamped,
      recalculationMethod,
      ltfAnchorPrice,
      isPriorityHighGrade,
      priorityTag,
      confirmationKind: confirm.kind,
      originalStructuralEntry: isPriorityHighGrade ? Number(safeProposed.toFixed(spec.decimals)) : undefined,
      originalDistancePips: isPriorityHighGrade ? rawDistancePips : undefined,
      rationale,
      timestamp: Date.now(),
    };
  }

  /**
   * Clamps a generic structural zone boundary, liquidity wall, or safety marker inside `maxMarkerRadiusPips`
   * so no Chart annotation or sidebar safety card projects beyond realistic institutional bounds.
   */
  public clampStructuralPrice(params: {
    symbol: string;
    price: number;
    livePrice: number;
    candles?: Candle[];
    maxRadiusPips?: number;
  }): { price: number; wasClamped: boolean; distancePips: number } {
    const spec = this.getProximitySpec(params.symbol);
    const radiusPips = params.maxRadiusPips && params.maxRadiusPips > 0 ? params.maxRadiusPips : spec.maxMarkerRadiusPips;
    const maxOffset = radiusPips * spec.pipMultiplier;
    const rawDelta = params.price - params.livePrice;

    if (Math.abs(rawDelta) <= maxOffset || !Number.isFinite(params.price) || params.price <= 0) {
      return {
        price: Number((params.price > 0 ? params.price : params.livePrice).toFixed(spec.decimals)),
        wasClamped: false,
        distancePips: Number((Math.abs(rawDelta) / spec.pipMultiplier).toFixed(2)),
      };
    }

    const ltf = this.findLtfMicrostructureAnchor({
      candles: params.candles,
      direction: rawDelta >= 0 ? 'SELL' : 'BUY',
      livePrice: params.livePrice,
      proposedEntry: params.price,
      windowSpan: maxOffset,
      decimals: spec.decimals,
    });

    const clamped =
      ltf !== null
        ? ltf
        : Number((params.livePrice + (rawDelta >= 0 ? maxOffset : -maxOffset)).toFixed(spec.decimals));

    return {
      price: clamped,
      wasClamped: true,
      distancePips: Number((Math.abs(clamped - params.livePrice) / spec.pipMultiplier).toFixed(2)),
    };
  }

  /**
   * Single-Tick Volatility Drift Invalidation:
   * Immediately expires any active pending credential moving beyond the permitted volatility threshold within one tick cycle.
   */
  public evaluateSingleTickDrift(params: {
    symbol: CurrencyPair | string;
    anchoredEntryPrice: number;
    livePrice: number;
    atr?: number;
    maxDriftPips?: number;
  }): SingleTickDriftResult {
    const spec = this.getProximitySpec(params.symbol, params.atr);
    const thresholdPips =
      typeof params.maxDriftPips === 'number' && params.maxDriftPips > 0
        ? params.maxDriftPips
        : spec.volatilityDriftThresholdPips;
    const driftPips = Number((Math.abs(params.livePrice - params.anchoredEntryPrice) / spec.pipMultiplier).toFixed(2));
    const expired =
      Number.isFinite(params.anchoredEntryPrice) &&
      params.anchoredEntryPrice > 0 &&
      Number.isFinite(params.livePrice) &&
      params.livePrice > 0 &&
      driftPips > thresholdPips;

    const result: SingleTickDriftResult = {
      symbol: spec.symbol,
      expired,
      status: expired ? 'EXPIRED_VOLATILITY_DRIFT' : 'VALID',
      anchoredEntryPrice: Number(params.anchoredEntryPrice.toFixed(spec.decimals)),
      livePrice: Number(params.livePrice.toFixed(spec.decimals)),
      driftPips,
      volatilityDriftThresholdPips: thresholdPips,
      expiredAtEpochMs: expired ? Date.now() : undefined,
      reason: expired
        ? `Single-tick volatility drift invalidation: ${driftPips}p exceeded ${thresholdPips}p permitted threshold (anchored ${params.anchoredEntryPrice.toFixed(spec.decimals)} vs live ${params.livePrice.toFixed(spec.decimals)}).`
        : undefined,
    };

    if (expired) {
      this.expiredHistory.push(result);
      if (this.expiredHistory.length > 50) this.expiredHistory = this.expiredHistory.slice(-50);

      const existingSync = this.atomicSyncStates.get(spec.symbol);
      if (existingSync && existingSync.driftStatus !== 'EXPIRED_VOLATILITY_DRIFT') {
        const updatedSync: AtomicChartDeckSyncState = {
          ...existingSync,
          livePrice: result.livePrice,
          driftStatus: 'EXPIRED_VOLATILITY_DRIFT',
          driftPips,
          volatilityThresholdPips: thresholdPips,
          syncedAt: Date.now(),
          syncSeq: ++this.syncSeq,
        };
        this.atomicSyncStates.set(spec.symbol, updatedSync);
        this.notifyListeners(updatedSync);
      }
    }

    return result;
  }

  private recordPriorityLog(entry: PrioritySetupLogEntry): void {
    const existingIdx = this.priorityLogs.findIndex(
      (item) =>
        item.symbol === entry.symbol &&
        item.direction === entry.direction &&
        Math.abs(item.originalStructuralEntry - entry.originalStructuralEntry) < 1e-6
    );
    if (existingIdx >= 0) {
      this.priorityLogs[existingIdx] = entry;
    } else {
      this.priorityLogs.push(entry);
      if (this.priorityLogs.length > 40) {
        this.priorityLogs = this.priorityLogs.slice(-40);
      }
    }
  }

  public getPrioritySetupLogs(symbol?: string): PrioritySetupLogEntry[] {
    if (!symbol) return [...this.priorityLogs].reverse();
    return this.priorityLogs.filter((l) => l.symbol === symbol).reverse();
  }

  public getExpiredDriftLogs(symbol?: string): SingleTickDriftResult[] {
    if (!symbol) return [...this.expiredHistory].reverse();
    return this.expiredHistory.filter((d) => d.symbol === symbol).reverse();
  }

  /**
   * Publishes atomic Chart <-> Navigation Deck synchronized telemetry snapshot.
   */
  public publishAtomicSyncState(state: Omit<AtomicChartDeckSyncState, 'syncSeq' | 'syncedAt'>): AtomicChartDeckSyncState {
    const full: AtomicChartDeckSyncState = {
      ...state,
      syncedAt: Date.now(),
      syncSeq: ++this.syncSeq,
    };
    this.atomicSyncStates.set(state.symbol, full);
    this.notifyListeners(full);
    return full;
  }

  public getAtomicSyncState(symbol: string): AtomicChartDeckSyncState | null {
    return this.atomicSyncStates.get(symbol) || null;
  }

  public subscribe(listener: ProximitySyncListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notifyListeners(state: AtomicChartDeckSyncState): void {
    this.listeners.forEach((fn) => {
      try {
        fn(state);
      } catch {}
    });
  }
}

export const proximityValidationEngine = ProximityValidationEngine.getInstance();
