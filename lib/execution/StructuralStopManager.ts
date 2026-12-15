/**
 * lib/execution/StructuralStopManager.ts
 * Dynamic Structural-Invalidation & Profit-Ratio Trailing Stop-Loss Management Engine.
 *
 * Core Invariants:
 *  - Zero arbitrary fixed-pip stop-losses: initial SL is always placed beyond
 *    structural invalidation (liquidity sweep extreme, OB boundary, or EMA/AVWAP shelf)
 *    plus a live ATR14 buffer.
 *  - Dynamically ratchets SL forward to lock realized profit ratio (1.0R, 1.5R, 2.0R+)
 *    whenever new higher-low / lower-high structural shelves or EMA/AVWAP supports form.
 *  - Autonomously aborts and closes positions the instant market structure breaks against
 *    the active thesis, regardless of unrealized profit or loss.
 */

import type { Candle } from '../types';

export interface StructuralStopEvaluationInput {
  direction: 'BUY' | 'SELL';
  entryPrice: number;
  initialStopLoss: number;
  currentStopLoss: number;
  singleTarget: number;
  candles: Candle[];
  atr14: number;
  ema21?: number;
  avwap?: number;
  decimals: number;
  lockedAt?: number;
  entryCandleIndex?: number;
}

export interface StructuralStopEvaluationResult {
  updatedStopLoss: number;
  stopAdvanced: boolean;
  lockedProfitR: number;
  currentProfitR: number;
  shouldExit: boolean;
  exitReason?:
    | 'SINGLE_TARGET_HIT'
    | 'TRAILING_PROFIT_LOCK_EXIT'
    | 'STRUCTURAL_INVALIDATION_ABORT'
    | 'CHOCH_STRUCTURE_INVALIDATION';
  exitPrice: number;
  realizedPnlPoints: number;
  activeInvalidationCriteria: string;
}

function roundP(v: number, decimals: number): number {
  const f = Math.pow(10, Math.min(8, Math.max(0, decimals)));
  return Math.round(v * f) / f;
}

/**
 * Computes initial structural stop loss anchored beyond structural swing/OB extreme + ATR cushion.
 */
export function computeStructuralInitialStop(params: {
  direction: 'BUY' | 'SELL';
  entryPrice: number;
  candles: Candle[];
  atr14: number;
  structuralPivot?: number;
  emaDefense?: number;
  atrBufferMult?: number;
  decimals: number;
}): { stopLoss: number; criteria: string } {
  const {
    direction,
    entryPrice,
    candles,
    atr14,
    structuralPivot,
    emaDefense,
    atrBufferMult = 0.85,
    decimals,
  } = params;
  const recent = candles.slice(-12);
  const swingLow =
    recent.length > 0 ? Math.min(...recent.map((c) => c.low)) : entryPrice - atr14;
  const swingHigh =
    recent.length > 0 ? Math.max(...recent.map((c) => c.high)) : entryPrice + atr14;

  const buffer = Math.max(atr14 * atrBufferMult, entryPrice * 0.0008);
  const cushion = Math.max(atr14 * 0.28, entryPrice * 0.0004);

  if (direction === 'BUY') {
    const pivotFloor =
      typeof structuralPivot === 'number' && structuralPivot < entryPrice
        ? structuralPivot - cushion
        : swingLow - cushion;
    const emaFloor =
      typeof emaDefense === 'number' && emaDefense < entryPrice
        ? emaDefense - cushion * 1.15
        : pivotFloor;
    const bestStructural = Math.min(pivotFloor, Math.max(swingLow - buffer * 1.1, emaFloor));
    const boundedDist = Math.max(buffer, Math.min(atr14 * 1.9, Math.abs(entryPrice - bestStructural)));
    return {
      stopLoss: roundP(entryPrice - boundedDist, decimals),
      criteria: `Structural Swing/EMA Floor (${roundP(entryPrice - boundedDist, decimals)}) buffered by ${atrBufferMult.toFixed(2)}x ATR14`,
    };
  }

  const pivotCeil =
    typeof structuralPivot === 'number' && structuralPivot > entryPrice
      ? structuralPivot + cushion
      : swingHigh + cushion;
  const emaCeil =
    typeof emaDefense === 'number' && emaDefense > entryPrice
      ? emaDefense + cushion * 1.15
      : pivotCeil;
  const bestStructural = Math.max(pivotCeil, Math.min(swingHigh + buffer * 1.1, emaCeil));
  const boundedDist = Math.max(buffer, Math.min(atr14 * 1.9, Math.abs(bestStructural - entryPrice)));
  return {
    stopLoss: roundP(entryPrice + boundedDist, decimals),
    criteria: `Structural Swing/EMA Ceiling (${roundP(entryPrice + boundedDist, decimals)}) buffered by ${atrBufferMult.toFixed(2)}x ATR14`,
  };
}

/**
 * Dynamically trails structural invalidation SL as profit advances & detects immediate
 * structural abort conditions on live candles.
 */
export function evaluateDynamicStructuralStop(
  input: StructuralStopEvaluationInput
): StructuralStopEvaluationResult {
  const {
    direction,
    entryPrice,
    initialStopLoss,
    currentStopLoss,
    singleTarget,
    candles,
    atr14,
    ema21,
    avwap,
    decimals,
    lockedAt,
    entryCandleIndex = -1,
  } = input;

  const latest = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const liveClose = latest?.close ?? entryPrice;
  const liveHigh = latest?.high ?? liveClose;
  const liveLow = latest?.low ?? liveClose;
  const isBuy = direction === 'BUY';

  const initialRisk = Math.max(Math.abs(entryPrice - initialStopLoss), atr14 * 0.4, 1e-6);
  const currentProfitR = Number(
    ((isBuy ? liveClose - entryPrice : entryPrice - liveClose) / initialRisk).toFixed(2)
  );
  const prevLockedR = Number(
    ((isBuy ? currentStopLoss - entryPrice : entryPrice - currentStopLoss) / initialRisk).toFixed(2)
  );

  let updatedStopLoss = currentStopLoss;
  let stopAdvanced = false;
  let activeCriteria = isBuy
    ? `Structural Floor @ ${currentStopLoss.toFixed(decimals)}`
    : `Structural Ceiling @ ${currentStopLoss.toFixed(decimals)}`;

  // 1. Dynamic Profit-Ratio & New Structural Invalidation Shelf Advancement
  const structuralWindow = candles.slice(-6, -1);
  if (structuralWindow.length >= 3 && currentProfitR >= 0.95) {
    if (isBuy) {
      const recentHL = Math.min(...structuralWindow.map((c) => c.low));
      const dynamicSupportCandidates: number[] = [
        recentHL - atr14 * 0.25,
        currentProfitR >= 1.85
          ? entryPrice + initialRisk * 1.0
          : currentProfitR >= 1.15
            ? entryPrice + initialRisk * 0.25
            : currentStopLoss,
      ];
      if (typeof ema21 === 'number' && ema21 > entryPrice && ema21 < liveClose - atr14 * 0.2) {
        dynamicSupportCandidates.push(ema21 - atr14 * 0.22);
      }
      if (typeof avwap === 'number' && avwap > entryPrice && avwap < liveClose - atr14 * 0.2) {
        dynamicSupportCandidates.push(avwap - atr14 * 0.22);
      }

      const bestCandidate = Math.max(
        currentStopLoss,
        ...dynamicSupportCandidates.filter((p) => Number.isFinite(p) && p < liveClose - atr14 * 0.18)
      );
      if (bestCandidate > currentStopLoss + Math.pow(10, -decimals)) {
        updatedStopLoss = roundP(bestCandidate, decimals);
        stopAdvanced = true;
        activeCriteria = `Ratcheted Bullish Structural Shelf @ ${updatedStopLoss.toFixed(decimals)}`;
      }
    } else {
      const recentLH = Math.max(...structuralWindow.map((c) => c.high));
      const dynamicResistCandidates: number[] = [
        recentLH + atr14 * 0.25,
        currentProfitR >= 1.85
          ? entryPrice - initialRisk * 1.0
          : currentProfitR >= 1.15
            ? entryPrice - initialRisk * 0.25
            : currentStopLoss,
      ];
      if (typeof ema21 === 'number' && ema21 < entryPrice && ema21 > liveClose + atr14 * 0.2) {
        dynamicResistCandidates.push(ema21 + atr14 * 0.22);
      }
      if (typeof avwap === 'number' && avwap < entryPrice && avwap > liveClose + atr14 * 0.2) {
        dynamicResistCandidates.push(avwap + atr14 * 0.22);
      }

      const bestCandidate = Math.min(
        currentStopLoss,
        ...dynamicResistCandidates.filter((p) => Number.isFinite(p) && p > liveClose + atr14 * 0.18)
      );
      if (bestCandidate < currentStopLoss - Math.pow(10, -decimals)) {
        updatedStopLoss = roundP(bestCandidate, decimals);
        stopAdvanced = true;
        activeCriteria = `Ratcheted Bearish Structural Shelf @ ${updatedStopLoss.toFixed(decimals)}`;
      }
    }
  }

  const lockedProfitR = Number(
    ((isBuy ? updatedStopLoss - entryPrice : entryPrice - updatedStopLoss) / initialRisk).toFixed(2)
  );

  // 2. Real-time Exit & Immediate Structural Invalidation Abort Check (independent of unrealized PnL)
  const elapsedBarsOk =
    candles.length - 1 > entryCandleIndex ||
    (typeof lockedAt === 'number' && Date.now() - lockedAt > 1500);
  const directStopBreach = isBuy
    ? liveLow <= updatedStopLoss || liveClose <= updatedStopLoss
    : liveHigh >= updatedStopLoss || liveClose >= updatedStopLoss;
  const targetHit = isBuy ? liveHigh >= singleTarget : liveLow <= singleTarget;

  // Immediate thesis invalidation check even before static stop is touched:
  // If a full-body displacement bar closes strongly past the prior 3-bar opposing pivot
  const last3 = candles.slice(-4, -1);
  const chochStructureBreak =
    elapsedBarsOk &&
    prev !== undefined &&
    last3.length >= 3 &&
    (isBuy
      ? liveClose < Math.min(...last3.map((c) => c.low)) && (latest?.open ?? liveClose) - liveClose > atr14 * 0.45
      : liveClose > Math.max(...last3.map((c) => c.high)) && liveClose - (latest?.open ?? liveClose) > atr14 * 0.45);

  const canExitNow = elapsedBarsOk || directStopBreach;
  let shouldExit = false;
  let exitReason: StructuralStopEvaluationResult['exitReason'];

  if (canExitNow) {
    if (directStopBreach) {
      shouldExit = true;
      exitReason = prevLockedR > 0 || lockedProfitR > 0 ? 'TRAILING_PROFIT_LOCK_EXIT' : 'STRUCTURAL_INVALIDATION_ABORT';
    } else if (chochStructureBreak) {
      shouldExit = true;
      exitReason = 'CHOCH_STRUCTURE_INVALIDATION';
    } else if (targetHit) {
      shouldExit = true;
      exitReason = 'SINGLE_TARGET_HIT';
    }
  }

  const exitPrice = roundP(
    exitReason === 'SINGLE_TARGET_HIT'
      ? singleTarget
      : directStopBreach
        ? updatedStopLoss
        : liveClose,
    decimals
  );
  const realizedPnlPoints = roundP(isBuy ? exitPrice - entryPrice : entryPrice - exitPrice, decimals);

  return {
    updatedStopLoss,
    stopAdvanced,
    lockedProfitR,
    currentProfitR,
    shouldExit,
    exitReason,
    exitPrice,
    realizedPnlPoints,
    activeInvalidationCriteria: activeCriteria,
  };
}
