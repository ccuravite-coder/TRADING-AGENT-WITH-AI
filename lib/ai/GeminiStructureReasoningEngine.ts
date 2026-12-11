/**
 * lib/ai/GeminiStructureReasoningEngine.ts
 * Centralized WebSocket-SSOT Dynamic FVG & CHoCH Reasoning Engine across ALL 25 Modules.
 *
 * Architectural Guarantees:
 *  1. Absolute Single Source of Truth (WS SSOT): All consumers derive pricing & OHLCV exclusively
 *     from `institutionalWsFeedRouter` + `LiveMarketFeedManager` (zero independent polling / mock waves).
 *  2. Dynamic Gemini Price-Action Evaluation: Routes synchronized live prices & real 3-bar FVG / swing
 *     CHoCH candidates through the configured Gemini API key (`geminiBackendClient.evaluateDynamicFvgChoch`).
 *  3. Strict Dynamic Deviation Gate: Restricts entry generation within a tight ATR-bounded dynamic
 *     deviation ceiling (`proximityValidationEngine` + `liveMarketAnchorConstraintEngine`), clamping
 *     or blocking setups that deviate past permissible spot tolerances.
 *  4. Identical Data Parity Across All 25 Modules: Deduplicated single-flight cache keyed cleanly by
 *     `symbol:timeframe` and automatically invalidated on single-tick volatility drift.
 */

import type { Candle, CurrencyPair, TimeFrame } from '../types';
import { BASE_PRICES, PIP_VALUES, getSymbolDecimals } from '../marketData';
import { calculateATR } from '../indicators';
import { LiveMarketFeedManager } from '../liveMarketFeed';
import { institutionalWsFeedRouter } from '../streaming/InstitutionalWsFeedRouter';
import { hydrateServerSymbolFeed } from '../serverMarketHydrator';
import { proximityValidationEngine } from '../proximityValidationEngine';
import { liveMarketAnchorConstraintEngine } from '../liveMarketAnchorConstraintEngine';
import { knowledgeEngine } from '../knowledge/KnowledgeEngine';
import { geminiBackendClient } from './GeminiBackendClient';

export interface LiveFvgCandidate {
  detected: boolean;
  type: 'BULLISH_FVG' | 'BEARISH_FVG' | 'NONE';
  low: number;
  high: number;
  midpoint: number;
  mitigated: boolean;
  distancePips: number;
}

export interface LiveChochCandidate {
  detected: boolean;
  direction: 'BULLISH_CHoCH' | 'BEARISH_CHoCH' | 'NONE';
  breakLevel: number;
  priorSwingHigh: number;
  priorSwingLow: number;
  confirmedByDisplacement: boolean;
}

export interface UnifiedGeminiStructureEvaluation {
  symbol: CurrencyPair;
  timeframe: TimeFrame;
  wsSsot: {
    provider: string;
    seq: number;
    bid: number;
    ask: number;
    mid: number;
    spreadPips: number;
    latencyMs: number;
    timestamp: number;
  };
  fvg: LiveFvgCandidate & {
    validityScore: number;
    geminiRationale: string;
  };
  choch: LiveChochCandidate & {
    credibilityScore: number;
    geminiRationale: string;
  };
  deviationGate: {
    atrPips: number;
    maxDynamicDeviationPips: number;
    rawDeviationPips: number;
    clampedDeviationPips: number;
    withinTightDeviation: boolean;
    status: 'WITHIN_TIGHT_DEVIATION' | 'CLAMPED_TO_WINDOW' | 'DEVIATION_BLOCKED';
    recalculationMethod: string;
  };
  execution: {
    directionalBias: 'BUY' | 'SELL' | 'HOLD';
    entryTrigger: number;
    stopLoss: number;
    takeProfit1: number;
    takeProfit2: number;
    riskRewardRatio: number;
    confidence: number;
    authorized: boolean;
    blockReason?: string;
  };
  knowledgeGovernance: {
    activeVerifiedRules: number;
    permanentlyPrunedRules: number;
    aggressivePruningActive: boolean;
  };
  geminiTelemetry: {
    geminiPowered: boolean;
    model: string;
    interactionId?: string;
    latencyMs: number;
    usage: { inputTokens: number; outputTokens: number; totalTokens: number };
    unifiedSummary: string;
  };
  evaluatedAt: number;
}

const CACHE_TTL_MS = 45_000;

export function extractLiveOhlcvFvgAndChoch(
  candles: Candle[],
  livePrice: number,
  decimals: number,
  pipMultiplier: number
): { fvg: LiveFvgCandidate; choch: LiveChochCandidate; atrPips: number } {
  const safeMid = Number.isFinite(livePrice) && livePrice > 0 ? livePrice : candles[candles.length - 1]?.close || 1;
  if (!candles || candles.length < 6) {
    return {
      fvg: {
        detected: false,
        type: 'NONE',
        low: Number(safeMid.toFixed(decimals)),
        high: Number(safeMid.toFixed(decimals)),
        midpoint: Number(safeMid.toFixed(decimals)),
        mitigated: false,
        distancePips: 0,
      },
      choch: {
        detected: false,
        direction: 'NONE',
        breakLevel: Number(safeMid.toFixed(decimals)),
        priorSwingHigh: Number(safeMid.toFixed(decimals)),
        priorSwingLow: Number(safeMid.toFixed(decimals)),
        confirmedByDisplacement: false,
      },
      atrPips: Number(Math.max(4, (safeMid * 0.0012) / pipMultiplier).toFixed(2)),
    };
  }

  const atrSeries = calculateATR(candles, 14);
  const atr = atrSeries[atrSeries.length - 1] || Math.max(pipMultiplier * 6, safeMid * 0.0012);
  const atrPips = Number(Math.max(2.0, atr / pipMultiplier).toFixed(2));

  // 1. Scan real 3-candle Fair Value Gaps from recent live OHLCV bars (preferring unmitigated / closest)
  const fvgMatches: LiveFvgCandidate[] = [];
  const startIdx = Math.max(2, candles.length - 36);
  const latestClose = candles[candles.length - 1].close;

  for (let i = startIdx; i < candles.length; i++) {
    const c1 = candles[i - 2];
    const c2 = candles[i - 1];
    const c3 = candles[i];

    if (c3.low > c1.high && c2.close > c2.open) {
      const low = Number(c1.high.toFixed(decimals));
      const high = Number(c3.low.toFixed(decimals));
      const midpoint = Number(((low + high) / 2).toFixed(decimals));
      const mitigated = latestClose <= midpoint;
      fvgMatches.push({
        detected: true,
        type: 'BULLISH_FVG',
        low,
        high,
        midpoint,
        mitigated,
        distancePips: Number((Math.abs(safeMid - midpoint) / pipMultiplier).toFixed(2)),
      });
    } else if (c3.high < c1.low && c2.close < c2.open) {
      const low = Number(c3.high.toFixed(decimals));
      const high = Number(c1.low.toFixed(decimals));
      const midpoint = Number(((low + high) / 2).toFixed(decimals));
      const mitigated = latestClose >= midpoint;
      fvgMatches.push({
        detected: true,
        type: 'BEARISH_FVG',
        low,
        high,
        midpoint,
        mitigated,
        distancePips: Number((Math.abs(safeMid - midpoint) / pipMultiplier).toFixed(2)),
      });
    }
  }

  fvgMatches.sort((a, b) => Number(a.mitigated) - Number(b.mitigated) || a.distancePips - b.distancePips);
  const bestFvg: LiveFvgCandidate = fvgMatches[0] || {
    detected: false,
    type: 'NONE',
    low: Number(safeMid.toFixed(decimals)),
    high: Number(safeMid.toFixed(decimals)),
    midpoint: Number(safeMid.toFixed(decimals)),
    mitigated: false,
    distancePips: 0,
  };

  // 2. Evaluate real structural Change of Character (CHoCH) against prior swing window
  const priorWindow = candles.slice(-22, -4);
  const recentBars = candles.slice(-4);
  const priorSwingHigh =
    priorWindow.length > 0 ? Math.max(...priorWindow.map((c) => c.high)) : Math.max(...candles.map((c) => c.high));
  const priorSwingLow =
    priorWindow.length > 0 ? Math.min(...priorWindow.map((c) => c.low)) : Math.min(...candles.map((c) => c.low));

  const lastBar = recentBars[recentBars.length - 1];
  const prevBar = recentBars[Math.max(0, recentBars.length - 2)];
  const bodySize = Math.abs(lastBar.close - lastBar.open);
  const confirmedByDisplacement = bodySize >= atr * 0.45;

  let chochDirection: LiveChochCandidate['direction'] = 'NONE';
  let breakLevel = Number(safeMid.toFixed(decimals));
  let chochDetected = false;

  if (lastBar.close > priorSwingHigh || (prevBar && prevBar.high > priorSwingHigh && lastBar.close > lastBar.open)) {
    chochDetected = true;
    chochDirection = 'BULLISH_CHoCH';
    breakLevel = Number(priorSwingHigh.toFixed(decimals));
  } else if (lastBar.close < priorSwingLow || (prevBar && prevBar.low < priorSwingLow && lastBar.close < lastBar.open)) {
    chochDetected = true;
    chochDirection = 'BEARISH_CHoCH';
    breakLevel = Number(priorSwingLow.toFixed(decimals));
  }

  return {
    fvg: bestFvg,
    choch: {
      detected: chochDetected,
      direction: chochDirection,
      breakLevel,
      priorSwingHigh: Number(priorSwingHigh.toFixed(decimals)),
      priorSwingLow: Number(priorSwingLow.toFixed(decimals)),
      confirmedByDisplacement,
    },
    atrPips,
  };
}

class GeminiStructureReasoningEngine {
  private static instance: GeminiStructureReasoningEngine;
  private cache = new Map<string, UnifiedGeminiStructureEvaluation>();
  private inFlight = new Map<string, Promise<UnifiedGeminiStructureEvaluation>>();

  private constructor() {}

  public static getInstance(): GeminiStructureReasoningEngine {
    if (!GeminiStructureReasoningEngine.instance) {
      GeminiStructureReasoningEngine.instance = new GeminiStructureReasoningEngine();
    }
    return GeminiStructureReasoningEngine.instance;
  }

  private normalizeSymbol(raw?: string): CurrencyPair {
    const trimmed = (raw || 'XAU/USD').trim().toUpperCase();
    return trimmed in BASE_PRICES ? (trimmed as CurrencyPair) : 'XAU/USD';
  }

  private computeDynamicMaxDeviationPips(symbol: CurrencyPair, atrPips: number): number {
    const proxSpec = proximityValidationEngine.getProximitySpec(symbol);
    const tightSpec = liveMarketAnchorConstraintEngine.getTightVarianceSpec(symbol);
    const atrBound = Math.max(2.0, Number((atrPips * 0.75).toFixed(2)));
    return Number(
      Math.max(1.5, Math.min(proxSpec.primaryWindowPips, Math.max(tightSpec.maxEntryVariancePips * 2.2, atrBound))).toFixed(2)
    );
  }

  private assembleEvaluation(params: {
    symbol: CurrencyPair;
    timeframe: TimeFrame;
    candles: Candle[];
    biasOverride?: 'BUY' | 'SELL' | 'HOLD';
    wsTickOverride?: ReturnType<typeof institutionalWsFeedRouter.getLiveTickSnapshot>;
    geminiResult?: Awaited<ReturnType<typeof geminiBackendClient.evaluateDynamicFvgChoch>>;
  }): UnifiedGeminiStructureEvaluation {
    const { symbol, timeframe, candles, biasOverride, wsTickOverride, geminiResult } = params;
    const decimals = getSymbolDecimals(symbol);
    const pip = PIP_VALUES[symbol] || (symbol.includes('JPY') ? 0.01 : symbol.includes('XAU') ? 0.1 : 0.0001);

    // Pull synchronized live quote strictly from Institutional WebSocket SSOT Router
    const wsTick = wsTickOverride || institutionalWsFeedRouter.getLiveTickSnapshot(symbol);
    const canonicalMid = LiveMarketFeedManager.getCanonicalPrice(symbol);
    const mid = wsTick.mid > 0 ? wsTick.mid : canonicalMid;
    const bid = wsTick.bid > 0 ? wsTick.bid : Number((mid - pip * 0.5).toFixed(decimals));
    const ask = wsTick.ask >= bid ? wsTick.ask : Number((mid + pip * 0.5).toFixed(decimals));

    const { fvg, choch, atrPips } = extractLiveOhlcvFvgAndChoch(candles, mid, decimals, pip);
    const maxDynamicDeviationPips = this.computeDynamicMaxDeviationPips(symbol, atrPips);

    const gBias = geminiResult?.data.directionalBias;
    const normalizedGeminiBias: 'BUY' | 'SELL' | 'HOLD' | undefined =
      gBias === 'BUY' || gBias === 'SELL' || gBias === 'HOLD' ? gBias : undefined;
    const rawBias: 'BUY' | 'SELL' | 'HOLD' =
      biasOverride ||
      normalizedGeminiBias ||
      (choch.direction === 'BULLISH_CHoCH' || fvg.type === 'BULLISH_FVG'
        ? 'BUY'
        : choch.direction === 'BEARISH_CHoCH' || fvg.type === 'BEARISH_FVG'
          ? 'SELL'
          : 'HOLD');

    const proposedEntry =
      geminiResult?.data.recommendedEntryTrigger &&
      Number.isFinite(geminiResult.data.recommendedEntryTrigger) &&
      geminiResult.data.recommendedEntryTrigger > 0
        ? geminiResult.data.recommendedEntryTrigger
        : fvg.detected && fvg.distancePips <= maxDynamicDeviationPips * 1.8
          ? fvg.midpoint
          : rawBias === 'BUY'
            ? ask
            : rawBias === 'SELL'
              ? bid
              : mid;

    const rawDeviationPips = Number((Math.abs(proposedEntry - mid) / pip).toFixed(2));
    const conf = geminiResult?.data.confidence ?? (fvg.detected && choch.detected ? 84 : fvg.detected || choch.detected ? 74 : 52);
    const grade = conf >= 82 ? 'A+' : conf >= 72 ? 'A' : 'B';

    const clamped = proximityValidationEngine.validateAndClampCredential({
      symbol,
      direction: rawBias,
      proposedEntry,
      livePrice: mid,
      bid,
      ask,
      grade,
      candles,
      maxProximityPips: maxDynamicDeviationPips,
      structureEvent: `${choch.direction}:${fvg.type}`,
      chochConfirmed: choch.detected,
      retracementConfirmed: fvg.detected,
      sourceModule: 'GEMINI_STRUCTURE_SSOT',
      timeframe,
      skipPriorityLog: true,
    });

    const clampedDeviationPips = clamped.entryDistancePips;
    const tightSpec = liveMarketAnchorConstraintEngine.getTightVarianceSpec(symbol);
    const rrOk = clamped.riskRewardRatio >= 3.0 || rawBias === 'HOLD';
    const withinTightDeviation = clampedDeviationPips <= maxDynamicDeviationPips;
    const hardDeviationExceeded =
      Math.abs(clamped.entryPrice - mid) > tightSpec.maxPermissibleDeviationFromSpot * 1.35 || !withinTightDeviation;

    const authorized = rawBias !== 'HOLD' && rrOk && withinTightDeviation && !hardDeviationExceeded;
    const status: UnifiedGeminiStructureEvaluation['deviationGate']['status'] = !withinTightDeviation || hardDeviationExceeded
      ? 'DEVIATION_BLOCKED'
      : clamped.isClamped
        ? 'CLAMPED_TO_WINDOW'
        : 'WITHIN_TIGHT_DEVIATION';

    const kbStats = knowledgeEngine.getTotalStats();

    return {
      symbol,
      timeframe,
      wsSsot: {
        provider: wsTick.provider,
        seq: wsTick.seq,
        bid,
        ask,
        mid,
        spreadPips: wsTick.spreadPips,
        latencyMs: wsTick.latencyMs,
        timestamp: wsTick.timestamp,
      },
      fvg: {
        ...fvg,
        validityScore: Number((geminiResult?.data.fvgValidityScore ?? (fvg.detected ? 82 : 45)).toFixed(1)),
        geminiRationale:
          geminiResult?.data.fvgRationale ||
          (fvg.detected
            ? `Real OHLCV ${fvg.type} (${fvg.low}-${fvg.high}, mid ${fvg.midpoint}) tracked on WS SSOT.`
            : `No active 3-bar FVG imbalance detected on ${symbol} ${timeframe}.`),
      },
      choch: {
        ...choch,
        credibilityScore: Number((geminiResult?.data.chochCredibilityScore ?? (choch.detected ? 84 : 42)).toFixed(1)),
        geminiRationale:
          geminiResult?.data.chochRationale ||
          (choch.detected
            ? `${choch.direction} break verified at ${choch.breakLevel} (${choch.confirmedByDisplacement ? 'displaced' : 'wick test'}).`
            : `No structural CHoCH reversal break in current swing window.`),
      },
      deviationGate: {
        atrPips,
        maxDynamicDeviationPips,
        rawDeviationPips,
        clampedDeviationPips,
        withinTightDeviation,
        status,
        recalculationMethod: clamped.recalculationMethod,
      },
      execution: {
        directionalBias: rawBias,
        entryTrigger: clamped.entryPrice,
        stopLoss: clamped.stopLoss,
        takeProfit1: clamped.takeProfit1,
        takeProfit2: clamped.takeProfit2,
        riskRewardRatio: clamped.riskRewardRatio,
        confidence: Math.round(conf),
        authorized,
        ...(authorized ? {} : { blockReason: !withinTightDeviation ? `Deviation ${clampedDeviationPips}p > ${maxDynamicDeviationPips}p limit` : !rrOk ? `R:R ${clamped.riskRewardRatio}:1 < 3.0:1` : 'HOLD / awaiting CHoCH+FVG trigger' }),
      },
      knowledgeGovernance: {
        activeVerifiedRules: kbStats.totalCount,
        permanentlyPrunedRules: kbStats.permanentlyPrunedCount,
        aggressivePruningActive: kbStats.aggressivePruningActive,
      },
      geminiTelemetry: {
        geminiPowered: geminiResult?.geminiPowered ?? false,
        model: geminiResult?.model ?? geminiBackendClient.getModelName(),
        interactionId: geminiResult?.interactionId,
        latencyMs: geminiResult?.latencyMs ?? 0,
        usage: geminiResult?.usage ?? { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
        unifiedSummary:
          geminiResult?.data.unifiedSummary ||
          `${symbol} (${timeframe}) WS=${mid} (${wsTick.provider}): FVG=${fvg.type}, CHoCH=${choch.direction}, Entry=${clamped.entryPrice} (${status}).`,
      },
      evaluatedAt: Date.now(),
    };
  }

  /**
   * Synchronous read of the latest SSOT + FVG/CHoCH evaluation (enriched with latest cached Gemini output when valid).
   */
  public peekSynchronizedEvaluation(rawSymbol?: string, timeframe: TimeFrame = '1h'): UnifiedGeminiStructureEvaluation {
    const symbol = this.normalizeSymbol(rawSymbol);
    const key = `${symbol}:${timeframe}`;
    const existing = this.cache.get(key);
    const wsTick = institutionalWsFeedRouter.getLiveTickSnapshot(symbol);

    if (existing && Date.now() - existing.evaluatedAt <= CACHE_TTL_MS) {
      const drift = proximityValidationEngine.evaluateSingleTickDrift({
        symbol,
        anchoredEntryPrice: existing.wsSsot.mid,
        livePrice: wsTick.mid,
      });
      if (!drift.expired) {
        return existing;
      }
      this.cache.delete(key);
    }

    const candles = LiveMarketFeedManager.getCanonicalCandles(symbol, timeframe);
    return this.assembleEvaluation({ symbol, timeframe, candles });
  }

  /**
   * Authoritative async SSOT evaluator: deduplicates concurrent requests across all 25 modules
   * and invokes Gemini dynamically over live synchronized WS price & OHLCV FVG/CHoCH structure.
   */
  public async getSynchronizedEvaluation(params?: {
    symbol?: string;
    timeframe?: TimeFrame;
    candles?: Candle[];
    forceRefresh?: boolean;
    skipGeminiCall?: boolean;
  }): Promise<UnifiedGeminiStructureEvaluation> {
    const symbol = this.normalizeSymbol(params?.symbol);
    const timeframe: TimeFrame = params?.timeframe || '1h';
    const key = `${symbol}:${timeframe}`;

    const currentWs = institutionalWsFeedRouter.getLiveTickSnapshot(symbol);
    const cached = this.cache.get(key);
    if (!params?.forceRefresh && cached && Date.now() - cached.evaluatedAt <= CACHE_TTL_MS) {
      const drift = proximityValidationEngine.evaluateSingleTickDrift({
        symbol,
        anchoredEntryPrice: cached.wsSsot.mid,
        livePrice: currentWs.mid,
      });
      if (!drift.expired && (cached.geminiTelemetry.geminiPowered || params?.skipGeminiCall)) {
        return cached;
      }
    }

    if (!params?.skipGeminiCall && this.inFlight.has(key)) {
      return this.inFlight.get(key)!;
    }

    const run = async (): Promise<UnifiedGeminiStructureEvaluation> => {
      let candles = params?.candles && params.candles.length >= 15
        ? params.candles
        : LiveMarketFeedManager.getCanonicalCandles(symbol, timeframe);

      if (candles.length < 15 || institutionalWsFeedRouter.getLiveTickSnapshot(symbol).provider === 'SSOT_ANCHOR') {
        try {
          const hydrated = await hydrateServerSymbolFeed(symbol, timeframe, 60);
          if (hydrated.candles.length > 0) candles = hydrated.candles;
        } catch {}
      }

      const wsTick = institutionalWsFeedRouter.getLiveTickSnapshot(symbol);
      const mid = wsTick.mid > 0 ? wsTick.mid : LiveMarketFeedManager.getCanonicalPrice(symbol);
      const dec = getSymbolDecimals(symbol);
      const pip = PIP_VALUES[symbol] || (symbol.includes('JPY') ? 0.01 : symbol.includes('XAU') ? 0.1 : 0.0001);
      const { fvg, choch, atrPips } = extractLiveOhlcvFvgAndChoch(candles, mid, dec, pip);
      const maxDeviationPips = this.computeDynamicMaxDeviationPips(symbol, atrPips);
      const kbStats = knowledgeEngine.getTotalStats();

      const geminiResult = params?.skipGeminiCall
        ? undefined
        : await geminiBackendClient.evaluateDynamicFvgChoch({
            symbol,
            timeframe,
            wsProvider: wsTick.provider,
            bid: wsTick.bid,
            ask: wsTick.ask,
            mid,
            spreadPips: wsTick.spreadPips,
            atrPips,
            maxDeviationPips,
            fvgDetected: fvg.detected,
            fvgType: fvg.type,
            fvgLow: fvg.low,
            fvgHigh: fvg.high,
            fvgMidpoint: fvg.midpoint,
            chochDetected: choch.detected,
            chochDirection: choch.direction,
            chochBreakLevel: choch.breakLevel,
            activePrunedKnowledgeCount: kbStats.totalCount,
            fallbackSummary: `${symbol} (${timeframe}) WS=${mid} (${wsTick.provider}): FVG=${fvg.type}, CHoCH=${choch.direction}.`,
          });

      const assembled = this.assembleEvaluation({
        symbol,
        timeframe,
        candles,
        wsTickOverride: wsTick,
        geminiResult,
      });
      this.cache.set(key, assembled);
      return assembled;
    };

    if (params?.skipGeminiCall) {
      return run();
    }

    const promise = run().finally(() => {
      this.inFlight.delete(key);
    });
    this.inFlight.set(key, promise);
    return promise;
  }
}

export const geminiStructureReasoningEngine = GeminiStructureReasoningEngine.getInstance();
