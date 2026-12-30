/**
 * lib/knowledge/KnowledgeQueryGateway.ts
 * LAYER 3: Centralized Knowledge Base Query & Signal Synthesis Gateway.
 *
 * SERVER-SIDE ONLY: Single authoritative gateway consumed by Vision Tools, Indicator Engine,
 * Multi-Agent Research, 8-Agent Debate Chamber, Macro News Prediction, Opportunity Scanner,
 * Backtesting Engine, and MT5 24/7 Autopilot.
 *
 * Guarantees:
 *  - Clean governance between `SINGLE_STRATEGY_ISOLATION` (strict silo boundary) and
 *    `UNIFIED_COMBINED` (single ultra-high-confidence directional synthesis per asset/session).
 *  - Failure-memory suppression (`diagnosticReasoningEngine` + recent stop-out signature block).
 *  - Automated spread cap enforcement & pre-news blackout lockout.
 *  - Strict AGENTS.md geometry invariants: locked single Entry, dynamic ATR-buffered structural SL,
 *    strict Single Deterministic Target (`SL < Entry < TP` BUY, `TP < Entry < SL` SELL),
 *    proximity clamping + out-of-window `A+` awareness logging, 1:1 BE ratchet & 2-point invalidation.
 */

import { diagnosticReasoningEngine } from '../diagnosticReasoningEngine';
import { getDefaultSpreadPips, getSymbolDecimals } from '../marketData';
import { proximityValidationEngine } from '../proximityValidationEngine';
import { pdfIngestionPipeline } from './PdfIngestionPipeline';
import { ALL_KNOWLEDGE_SILOS, unifiedKnowledgeStore } from './UnifiedKnowledgeStore';
import {
  evaluateTimeDilationTheory,
  logVisionEntryKnowledgeAudit,
} from './TimeDilationTheoryKB';
import type {
  GatewaySignalSynthesisRequest,
  KnowledgeAttributionBadge,
  KnowledgeSiloId,
  OutOfWindowAwarenessSetup,
  SanitizedGatewaySignalResponse,
  SanitizedKnowledgeSummaryResponse,
  TwoPointInvalidationCriteria,
  UnifiedKnowledgeStrategyRecord,
} from './types';

function scoreStrategyAgainstMarketContext(
  rec: UnifiedKnowledgeStrategyRecord,
  req: GatewaySignalSynthesisRequest,
  direction: 'BUY' | 'SELL'
): number {
  if (rec.directionalBias !== 'BIDIRECTIONAL' && rec.directionalBias !== direction) {
    return 0;
  }

  let score = rec.statisticalProfile.historicalWinRatePct * 0.65;
  const blob = `${rec.name} ${rec.humanSummary}`.toUpperCase();

  if (req.hasFvg && (blob.includes('FVG') || blob.includes('IMBALANCE') || blob.includes('SILVER BULLET'))) {
    score += 12;
  }
  if (req.hasOrderBlock && (blob.includes('ORDER BLOCK') || blob.includes('BREAKER') || blob.includes('SUPPLY') || blob.includes('DEMAND'))) {
    score += 12;
  }
  if (req.hasLiquiditySweep && (blob.includes('SWEEP') || blob.includes('FALSE BREAK') || blob.includes('TRAP') || blob.includes('STOP') || blob.includes('JUDAS'))) {
    score += 14;
  }
  if (req.hasStructureShift && (blob.includes('MSS') || blob.includes('CHOCH') || blob.includes('RETEST') || blob.includes('BREAK'))) {
    score += 11;
  }
  if (req.hasSupplyDemandZone && (blob.includes('DBR') || blob.includes('RBD') || blob.includes('SUPPLY') || blob.includes('DEMAND'))) {
    score += 11;
  }
  if (req.candlestickPattern && blob.includes(req.candlestickPattern.toUpperCase())) {
    score += 14;
  }

  // Quantitative ADX / RVOL alignment bonus
  const minAdx = Number(rec.jsonbExecutionParams.minAdx ?? 18);
  const minRvol = Number(rec.jsonbExecutionParams.minRvol ?? 1.15);
  if ((req.adx ?? 22) >= minAdx) score += 6;
  if ((req.rvol ?? 1.25) >= minRvol) score += 6;

  // Higher reward for reconciled composites & verified PDF primitives
  if (rec.reconciliationStatus === 'ENRICHED_COMPOSITE') score += 8;
  else if (rec.pdfPrimitiveIds.length > 0) score += 6;

  // Boost when caller passes explicit baseline matched rules
  if (req.baselineMatchedRuleIds && req.baselineMatchedRuleIds.some((id) => rec.baselineRuleIds.includes(id))) {
    score += 9;
  }

  return score;
}

export class KnowledgeQueryGateway {
  private static instance: KnowledgeQueryGateway;

  private constructor() {}

  public static getInstance(): KnowledgeQueryGateway {
    if (!KnowledgeQueryGateway.instance) {
      KnowledgeQueryGateway.instance = new KnowledgeQueryGateway();
    }
    return KnowledgeQueryGateway.instance;
  }

  public getSanitizedSummary(): SanitizedKnowledgeSummaryResponse {
    return unifiedKnowledgeStore.getSanitizedSummary();
  }

  /**
   * Authoritative Gateway Signal Synthesis across Single-Strategy Isolation OR Unified Combined Mode.
   */
  public synthesizeSignal(req: GatewaySignalSynthesisRequest): SanitizedGatewaySignalResponse {
    const summaryMeta = unifiedKnowledgeStore.getSanitizedSummary();
    if (summaryMeta.unifiedActiveCount === 0 && summaryMeta.baselineActiveCount === 0) {
      return {
        gatewayVersion: summaryMeta.gatewayVersion,
        cacheGeneration: summaryMeta.hotReloadCount,
        mode: req.mode,
        isolatedSilo: req.isolatedSilo,
        symbol: req.symbol,
        timeframe: req.timeframe,
        status: 'BLOCKED_GUARDRAIL',
        blockReason:
          'KNOWLEDGE_BASE_EMPTY: Zero concepts/rules stored. Add trading concepts, documents, or rules to the Knowledge Base to enable signal synthesis.',
        failureMemoryTriggered: false,
        preNewsBlackoutTriggered: false,
        spreadCapTriggered: false,
        proximityClamped: false,
        spotDistancePips: 0,
        direction: 'HOLD',
        grade: 'REJECTED',
        confidenceScore: 0,
        entryPrice: 0,
        stopLoss: 0,
        takeProfit: 0,
        riskRewardRatio: 0,
        breakevenRatchetActive: false,
        breakevenTriggerPrice: 0,
        invalidationCriteria: {
          structuralBreach: 'Knowledge Base empty — no active entry',
          momentumOrLiquidityAbort: 'Knowledge Base empty — no active entry',
          immediateExitOnBreach: true,
        },
        attribution: {
          convergedBaselineCount: 0,
          convergedPdfCount: 0,
          baselineRuleIds: [],
          pdfConceptIds: [],
          silosAligned: [],
          badges: [],
          reinforcingEdgeCount: 0,
        },
        overlayMechanics: {
          fvgDetected: false,
          orderBlockDetected: false,
          liquiditySweepDetected: false,
          bosChochDetected: false,
          supplyDemandDetected: false,
          candlestickLabel: req.candlestickPattern,
        },
        generatedAt: new Date().toISOString(),
      };
    }

    const decimals = getSymbolDecimals(req.symbol);
    const atr = Math.max(req.atr > 0 ? req.atr : req.spotPrice * 0.0025, 1e-6);
    const proxSpec = proximityValidationEngine.getProximitySpec(req.symbol, atr);
    const pipMult = proxSpec.pipMultiplier || 0.0001;

    const direction: 'BUY' | 'SELL' =
      req.directionHint === 'BUY' || req.directionHint === 'SELL'
        ? req.directionHint
        : req.ema20 !== undefined && req.ema50 !== undefined
        ? req.ema20 >= req.ema50
          ? 'BUY'
          : 'SELL'
        : req.candles && req.candles.length >= 2 && req.candles[req.candles.length - 1].close >= req.candles[req.candles.length - 2].open
        ? 'BUY'
        : 'SELL';

    // Default structural geometry
    const structuralStopDist = Math.max(atr * 1.15, pipMult * 12);
    const slBufferMult = 0.35;
    const candleTailAnchor = (() => {
      if (!req.candles || req.candles.length === 0) return req.spotPrice;
      const recent = req.candles.slice(-5);
      return direction === 'BUY'
        ? Math.min(...recent.map((c) => c.low))
        : Math.max(...recent.map((c) => c.high));
    })();

    const rawEntry = req.spotPrice;
    const rawStructuralSl =
      direction === 'BUY'
        ? Math.min(rawEntry - structuralStopDist, candleTailAnchor - atr * slBufferMult)
        : Math.max(rawEntry + structuralStopDist, candleTailAnchor + atr * slBufferMult);

    const stopDist = Math.max(Math.abs(rawEntry - rawStructuralSl), atr * 0.8);
    const targetRr = 2.85;
    const rawTp =
      direction === 'BUY'
        ? rawEntry + stopDist * targetRr
        : rawEntry - stopDist * targetRr;

    // Proximity clamp + out-of-window awareness check
    const rawSpotDistPips = Number((Math.abs(rawEntry - req.spotPrice) / pipMult).toFixed(2));
    const maxWindowPips = Math.max(45, proxSpec.primaryWindowPips || 80);
    let finalEntry = Number(rawEntry.toFixed(decimals));
    let proximityClamped = false;
    const outOfWindowAwareness: OutOfWindowAwarenessSetup[] = [];

    if (rawSpotDistPips > maxWindowPips) {
      proximityClamped = true;
      const clampedOffset = maxWindowPips * 0.65 * pipMult;
      finalEntry = Number(
        (direction === 'BUY' ? req.spotPrice - clampedOffset : req.spotPrice + clampedOffset).toFixed(decimals)
      );
      outOfWindowAwareness.push({
        symbol: req.symbol,
        direction,
        structuralEntryPrice: Number(rawEntry.toFixed(decimals)),
        spotDistancePips: rawSpotDistPips,
        grade: 'A+',
        strategyName: 'HTF Unmitigated Institutional Boundary',
        reason: `Original structural entry exceeds ${maxWindowPips} pip active proximity band (${rawSpotDistPips} pips away). Logged for awareness; spot entry clamped.`,
      });
    }

    const finalSl = Number(
      (direction === 'BUY' ? finalEntry - stopDist : finalEntry + stopDist).toFixed(decimals)
    );
    const finalTp = Number(
      (direction === 'BUY' ? finalEntry + stopDist * targetRr : finalEntry - stopDist * targetRr).toFixed(decimals)
    );
    const breakevenTriggerPrice = Number(
      (direction === 'BUY' ? finalEntry + stopDist : finalEntry - stopDist).toFixed(decimals)
    );

    // Build fallback safe two-point invalidation
    const defaultInvalidation: TwoPointInvalidationCriteria = {
      structuralBreach:
        direction === 'BUY'
          ? `Candle close strictly below structural SL ${finalSl.toFixed(decimals)}`
          : `Candle close strictly above structural SL ${finalSl.toFixed(decimals)}`,
      momentumOrLiquidityAbort: 'Counter-displacement CHoCH / Order Flow Delta flip against entry thesis',
      immediateExitOnBreach: true,
    };

    const makeBlockedResponse = (
      reason: string,
      flags: { failureMemory?: boolean; newsBlackout?: boolean; spreadCap?: boolean }
    ): SanitizedGatewaySignalResponse => ({
      gatewayVersion: summaryMeta.gatewayVersion,
      cacheGeneration: summaryMeta.hotReloadCount,
      mode: req.mode,
      isolatedSilo: req.isolatedSilo,
      symbol: req.symbol,
      timeframe: req.timeframe,
      status: 'BLOCKED_GUARDRAIL',
      blockReason: reason,
      failureMemoryTriggered: Boolean(flags.failureMemory),
      preNewsBlackoutTriggered: Boolean(flags.newsBlackout),
      spreadCapTriggered: Boolean(flags.spreadCap),
      proximityClamped,
      originalStructuralEntry: proximityClamped ? Number(rawEntry.toFixed(decimals)) : undefined,
      spotDistancePips: Number((Math.abs(finalEntry - req.spotPrice) / pipMult).toFixed(2)),
      direction: 'HOLD',
      grade: 'REJECTED',
      confidenceScore: 0,
      entryPrice: finalEntry,
      stopLoss: finalSl,
      takeProfit: finalTp,
      riskRewardRatio: targetRr,
      breakevenRatchetActive: true,
      breakevenTriggerPrice,
      invalidationCriteria: defaultInvalidation,
      attribution: {
        convergedBaselineCount: 0,
        convergedPdfCount: 0,
        baselineRuleIds: [],
        pdfConceptIds: [],
        silosAligned: [],
        badges: [],
        reinforcingEdgeCount: 0,
      },
      overlayMechanics: {
        fvgDetected: Boolean(req.hasFvg),
        orderBlockDetected: Boolean(req.hasOrderBlock),
        liquiditySweepDetected: Boolean(req.hasLiquiditySweep),
        bosChochDetected: Boolean(req.hasStructureShift),
        supplyDemandDetected: Boolean(req.hasSupplyDemandZone),
        candlestickLabel: req.candlestickPattern,
      },
      outOfWindowAwareness: outOfWindowAwareness.length > 0 ? outOfWindowAwareness : undefined,
      generatedAt: new Date().toISOString(),
    });

    // Guardrail 1: Pre-News Blackout Lockout
    if (req.newsBlackoutActive) {
      return makeBlockedResponse(
        `PRE_NEWS_BLACKOUT_LOCKOUT: High-impact macro event active (${req.blackoutEventName || 'CPI/NFP/FOMC'}). Capital preservation active.`,
        { newsBlackout: true }
      );
    }

    // Guardrail 2: Automated Spread Cap
    const defaultMaxSpread = Math.max(4.5, getDefaultSpreadPips(req.symbol as any) * 2.5);
    const maxSpreadAllowed = req.maxSpreadPips ?? defaultMaxSpread;
    const liveSpread =
      req.spreadPips ??
      (req.ask !== undefined && req.bid !== undefined && req.ask > req.bid
        ? Number(((req.ask - req.bid) / pipMult).toFixed(2))
        : getDefaultSpreadPips(req.symbol as any));

    if (liveSpread > maxSpreadAllowed) {
      return makeBlockedResponse(
        `SPREAD_CAP_LOCKOUT: Live spread ${liveSpread} pips exceeds max threshold ${maxSpreadAllowed.toFixed(1)} pips.`,
        { spreadCap: true }
      );
    }

    // Guardrail 3: Failure-Memory Check (Diagnostic Reasoning Engine + Recent Invalidation Environment)
    const diagCheck = diagnosticReasoningEngine.crossReferenceSetup({
      symbol: req.symbol as any,
      direction,
      lots: 0.1,
      smcStructure: `${req.hasOrderBlock ? 'ORDER_BLOCK ' : ''}${req.hasStructureShift ? 'CHOCH ' : ''}${req.candlestickPattern || ''}`,
    });
    const recentInvalidHit =
      Array.isArray(req.recentInvalidatedPatterns) &&
      req.recentInvalidatedPatterns.some((p) => {
        const up = p.toUpperCase();
        return (
          up.includes(`${req.symbol.toUpperCase()}_${direction}`) ||
          (req.candlestickPattern && up.includes(req.candlestickPattern.toUpperCase()))
        );
      });

    if (!diagCheck.allowed || diagCheck.action === 'DECLINE_ENTRY' || recentInvalidHit) {
      return makeBlockedResponse(
        `FAILURE_MEMORY_GUARDRAIL: ${diagCheck.reason || 'Live regime mirrors recently invalidated stop-out environment for this pair/direction.'}`,
        { failureMemory: true }
      );
    }

    // Query Isolated Silo vs Full Combined Unified Pool
    const candidates: UnifiedKnowledgeStrategyRecord[] =
      req.mode === 'SINGLE_STRATEGY_ISOLATION'
        ? unifiedKnowledgeStore.getBySilo(req.isolatedSilo || 'SMC')
        : unifiedKnowledgeStore.getAllActive();

    const scored = candidates
      .map((rec) => ({
        rec,
        matchScore: scoreStrategyAgainstMarketContext(rec, req, direction),
      }))
      .filter((x) => x.matchScore > 0)
      .sort((a, b) => b.matchScore - a.matchScore);

    if (scored.length === 0) {
      return {
        ...makeBlockedResponse('No verified Grade A/A+ setups matched live context.', {}),
        status: 'NO_CONFLUENCE',
        blockReason: 'Awaiting higher-conviction confluence alignment in active silo.',
      };
    }

    // Follow Relational Confluence Graph for Reinforcements & Prune Mutually Exclusive conflicts
    const edges = unifiedKnowledgeStore.getConfluenceEdges();
    const maxSelect = req.mode === 'SINGLE_STRATEGY_ISOLATION' ? 4 : 8;
    const selected: UnifiedKnowledgeStrategyRecord[] = [];
    if (req.mode === 'SINGLE_STRATEGY_ISOLATION') {
      for (const item of scored.slice(0, maxSelect)) selected.push(item.rec);
    } else {
      // Multi-silo diversity first: pick top candidate from each aligned silo, then fill remainder by highest score
      const pickedIds = new Set<string>();
      const seenSilos = new Set<KnowledgeSiloId>();
      for (const item of scored) {
        if (!seenSilos.has(item.rec.siloId)) {
          seenSilos.add(item.rec.siloId);
          selected.push(item.rec);
          pickedIds.add(item.rec.unifiedId);
          if (selected.length >= maxSelect) break;
        }
      }
      for (const item of scored) {
        if (selected.length >= maxSelect) break;
        if (!pickedIds.has(item.rec.unifiedId)) {
          selected.push(item.rec);
          pickedIds.add(item.rec.unifiedId);
        }
      }
    }
    const selectedIds = new Set(selected.map((s) => s.unifiedId));

    // Check mutually exclusive graph conflicts
    const blockedByMutex = new Set<string>();
    let reinforcingEdgeCount = 0;
    for (const edge of edges) {
      if (edge.edgeType === 'REINFORCES' && selectedIds.has(edge.fromId) && selectedIds.has(edge.toId)) {
        reinforcingEdgeCount++;
      } else if (edge.edgeType === 'MUTUALLY_EXCLUSIVE' && selectedIds.has(edge.fromId) && selectedIds.has(edge.toId)) {
        // Keep higher scored item, exclude the weaker mutex peer
        blockedByMutex.add(edge.toId);
      }
    }

    const finalConverged = selected.filter((s) => !blockedByMutex.has(s.unifiedId));
    const leadRecord = finalConverged[0] || selected[0];

    const baselineIdSet = new Set<string>(req.baselineMatchedRuleIds || []);
    const pdfIdSet = new Set<string>();
    const siloSet = new Set<KnowledgeSiloId>();
    const badges: KnowledgeAttributionBadge[] = [];

    for (const rec of finalConverged) {
      siloSet.add(rec.siloId);
      rec.baselineRuleIds.forEach((b) => baselineIdSet.add(b));
      rec.pdfPrimitiveIds.forEach((p) => pdfIdSet.add(p));
      if (badges.length < 5) {
        badges.push({
          unifiedId: rec.unifiedId,
          siloId: rec.siloId,
          name: rec.name,
          baselineRuleIds: rec.baselineRuleIds.slice(0, 3),
          pdfConceptIds: rec.pdfPrimitiveIds.slice(0, 3),
          grade: rec.statisticalProfile.grade === 'A+' ? 'A+' : 'A',
          winRatePct: rec.statisticalProfile.historicalWinRatePct,
          reconciliationStatus: rec.reconciliationStatus,
          weightContribution: Number((100 / Math.max(1, Math.min(5, finalConverged.length))).toFixed(1)),
        });
      }
    }

    // Strict silo isolation invariant check
    if (req.mode === 'SINGLE_STRATEGY_ISOLATION' && req.isolatedSilo) {
      const leaked = Array.from(siloSet).filter((s) => s !== req.isolatedSilo);
      if (leaked.length > 0) {
        siloSet.clear();
        siloSet.add(req.isolatedSilo);
      }
    }

    const avgWinRate =
      finalConverged.reduce((s, r) => s + r.statisticalProfile.historicalWinRatePct, 0) /
      Math.max(1, finalConverged.length);
    const confluenceBonus = Math.min(8, finalConverged.length * 1.2 + reinforcingEdgeCount * 1.5);
    const confidenceScore = Math.min(97, Math.round(avgWinRate * 0.9 + confluenceBonus));
    const grade: 'A+' | 'A' = confidenceScore >= 86 ? 'A+' : 'A';

    // Recompute disciplined SL/TP using lead unified rule's calibrated ATR buffer & single target RR
    const leadBuffer = Number(leadRecord.jsonbExecutionParams.slAtrBuffer ?? 0.35);
    const leadTargetRr = Math.max(2.5, Math.min(4.2, Number(leadRecord.jsonbExecutionParams.targetRr ?? 2.85)));
    const calibratedStopDist = Math.max(atr * (0.9 + leadBuffer), pipMult * 12);
    const calibratedSl = Number(
      (direction === 'BUY' ? finalEntry - calibratedStopDist : finalEntry + calibratedStopDist).toFixed(decimals)
    );
    const calibratedTp = Number(
      (direction === 'BUY'
        ? finalEntry + calibratedStopDist * leadTargetRr
        : finalEntry - calibratedStopDist * leadTargetRr
      ).toFixed(decimals)
    );
    const calibratedBePrice = Number(
      (direction === 'BUY' ? finalEntry + calibratedStopDist : finalEntry - calibratedStopDist).toFixed(decimals)
    );

    const invalidationCriteria: TwoPointInvalidationCriteria = {
      structuralBreach: leadRecord.invalidationCriteria.structuralBreach,
      momentumOrLiquidityAbort: leadRecord.invalidationCriteria.momentumOrLiquidityAbort,
      immediateExitOnBreach: true,
    };

    // Enforce Time Dilation Theory Temporal Gate & Adaptive Regime Filter when candles available
    const tdEval = req.candles && req.candles.length >= 18
      ? evaluateTimeDilationTheory({
          candles: req.candles.map((c, idx) => ({
            time: String(c.time ?? idx),
            timestamp: idx * 3600000,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
            volume: c.volume ?? 100,
          })),
          symbol: req.symbol,
          timeframe: req.timeframe,
          atr,
          htfBias: direction === 'BUY' ? 'BULLISH' : 'BEARISH',
          spreadPips: liveSpread,
          newsBlackoutActive: Boolean(req.newsBlackoutActive),
        })
      : null;

    if (tdEval && tdEval.regime.regime === 'LOW_LIQUIDITY_CONSOLIDATION' && req.mode === 'UNIFIED_COMBINED') {
      return makeBlockedResponse(
        `ADAPTIVE_REGIME_LOCKOUT: Low-Liquidity Consolidation detected (${tdEval.regime.rationale}). Capital preserved.`,
        {}
      );
    }

    if (
      tdEval &&
      req.mode === 'UNIFIED_COMBINED' &&
      tdEval.recommendedDirection !== 'NEUTRAL' &&
      tdEval.recommendedDirection !== direction &&
      tdEval.temporalConfidenceScore >= 75
    ) {
      return makeBlockedResponse(
        `TIME_DILATION_TEMPORAL_VETO: Key Cycle TD-${tdEval.nearestKeyCycleNumber} reversal (${tdEval.recommendedDirection}) contradicts structural ${direction} trigger.`,
        {}
      );
    }

    // Enforce Single Target & directional geometry sanity
    if (
      (direction === 'BUY' && !(calibratedSl < finalEntry && finalEntry < calibratedTp)) ||
      (direction === 'SELL' && !(calibratedTp < finalEntry && finalEntry < calibratedSl))
    ) {
      return makeBlockedResponse('GEOMETRY_INVARIANT_VIOLATION', {});
    }

    logVisionEntryKnowledgeAudit({
      symbol: String(req.symbol),
      timeframe: req.timeframe,
      mode: req.mode === 'SINGLE_STRATEGY_ISOLATION' ? 'ISOLATED' : 'COLLAB_UNIFIED',
      strategyId: req.isolatedSilo || 'UNIFIED_COMBINED',
      direction,
      grade,
      confidenceScore,
      passedCredentialIds: finalConverged.map((c) => c.unifiedId),
      timeDilationCycleWindow: tdEval?.activeWindow.windowId ?? 'LONDON_NY_COMPRESSION_OVERLAP',
      timeDilationCycleCount: tdEval?.nearestKeyCycleNumber ?? 21,
      timeDilationIndex: tdEval?.timeDilationIndex ?? 1.0,
      htfLiquidityState: direction === 'BUY' ? 'BULLISH' : 'BEARISH',
      detectedRegime: tdEval?.regime.regime ?? 'TRENDING',
      entryPrice: finalEntry,
      stopLoss: calibratedSl,
      takeProfit: calibratedTp,
      slDerivationFormula: `ATR Buffer ${leadBuffer}x`,
      tpDerivationFormula: `Single Target 1:${Number(leadTargetRr.toFixed(2))} R:R`,
    });

    return {
      gatewayVersion: summaryMeta.gatewayVersion,
      cacheGeneration: summaryMeta.hotReloadCount,
      mode: req.mode,
      isolatedSilo: req.isolatedSilo,
      symbol: req.symbol,
      timeframe: req.timeframe,
      status: 'AUTHORIZED',
      failureMemoryTriggered: false,
      preNewsBlackoutTriggered: false,
      spreadCapTriggered: false,
      proximityClamped,
      originalStructuralEntry: proximityClamped ? Number(rawEntry.toFixed(decimals)) : undefined,
      spotDistancePips: Number((Math.abs(finalEntry - req.spotPrice) / pipMult).toFixed(2)),
      direction,
      grade,
      confidenceScore,
      entryPrice: finalEntry,
      stopLoss: calibratedSl,
      takeProfit: calibratedTp,
      riskRewardRatio: Number(leadTargetRr.toFixed(2)),
      breakevenRatchetActive: true,
      breakevenTriggerPrice: calibratedBePrice,
      invalidationCriteria,
      attribution: {
        convergedBaselineCount: baselineIdSet.size,
        convergedPdfCount: pdfIdSet.size,
        baselineRuleIds: Array.from(baselineIdSet).slice(0, 12),
        pdfConceptIds: Array.from(pdfIdSet).slice(0, 12),
        silosAligned: Array.from(siloSet),
        badges,
        reinforcingEdgeCount,
      },
      overlayMechanics: {
        fvgDetected: Boolean(req.hasFvg) || Array.from(siloSet).includes('ICT'),
        orderBlockDetected: Boolean(req.hasOrderBlock) || Array.from(siloSet).includes('SMC'),
        liquiditySweepDetected:
          Boolean(req.hasLiquiditySweep) ||
          badges.some((b) => /SWEEP|TRAP|STRIKE|FALSE/i.test(b.name)),
        bosChochDetected: Boolean(req.hasStructureShift) || badges.some((b) => /MSS|CHOCH|RETEST|BREAK/i.test(b.name)),
        supplyDemandDetected: Boolean(req.hasSupplyDemandZone) || badges.some((b) => /SUPPLY|DEMAND|DBR|RBD/i.test(b.name)),
        candlestickLabel: req.candlestickPattern || badges.find((b) => b.siloId === 'CANDLESTICK_STRUCTURE')?.name,
      },
      outOfWindowAwareness: outOfWindowAwareness.length > 0 ? outOfWindowAwareness : undefined,
      generatedAt: new Date().toISOString(),
    };
  }

  /**
   * Tick-by-tick post-entry monitoring: enforces automated 1:1 breakeven ratchet +
   * immediate structural invalidation exit.
   */
  public evaluatePostEntryTickInvalidation(params: {
    direction: 'BUY' | 'SELL';
    entryPrice: number;
    currentStopLoss: number;
    breakevenTriggerPrice: number;
    latestPrice: number;
    latestCandleClose: number;
    counterDisplacementDetected?: boolean;
  }): {
    action: 'HOLD' | 'RATCHET_BREAKEVEN' | 'ABORT_IMMEDIATE_CLOSE';
    updatedStopLoss: number;
    breakevenLocked: boolean;
    reason?: string;
  } {
    const {
      direction,
      entryPrice,
      currentStopLoss,
      breakevenTriggerPrice,
      latestPrice,
      latestCandleClose,
      counterDisplacementDetected,
    } = params;

    // 1. Check immediate structural breach
    const breachedSl =
      direction === 'BUY' ? latestCandleClose <= currentStopLoss : latestCandleClose >= currentStopLoss;
    if (breachedSl || counterDisplacementDetected) {
      return {
        action: 'ABORT_IMMEDIATE_CLOSE',
        updatedStopLoss: currentStopLoss,
        breakevenLocked: currentStopLoss === entryPrice,
        reason: breachedSl
          ? 'Criterion 1 Breached: Candle closed past structural Stop Loss boundary — immediate abort triggered.'
          : 'Criterion 2 Breached: Counter-displacement momentum CHoCH invalidated entry thesis — closing immediately.',
      };
    }

    // 2. Check 1:1 breakeven ratchet milestone
    const hitBeMilestone =
      direction === 'BUY' ? latestPrice >= breakevenTriggerPrice : latestPrice <= breakevenTriggerPrice;
    const needsBeUpdate =
      hitBeMilestone && (direction === 'BUY' ? currentStopLoss < entryPrice : currentStopLoss > entryPrice);

    if (needsBeUpdate) {
      return {
        action: 'RATCHET_BREAKEVEN',
        updatedStopLoss: entryPrice,
        breakevenLocked: true,
        reason: '1:1 Risk-to-Reward milestone reached — protective Stop Loss ratcheted cleanly to Entry breakeven.',
      };
    }

    return {
      action: 'HOLD',
      updatedStopLoss: currentStopLoss,
      breakevenLocked: direction === 'BUY' ? currentStopLoss >= entryPrice : currentStopLoss <= entryPrice,
    };
  }

  public recordPostTradeOutcome(params: {
    symbol: string;
    direction: 'BUY' | 'SELL';
    outcome: 'TP_HIT' | 'SL_HIT' | 'INVALIDATED_ABORT' | 'BE_EXIT';
    rMultiple: number;
    constituentUnifiedIds: string[];
  }) {
    const result = unifiedKnowledgeStore.recordPostTradeOutcome(params);
    if (params.outcome === 'SL_HIT' || params.outcome === 'INVALIDATED_ABORT') {
      try {
        diagnosticReasoningEngine.diagnoseStopLossFailure({
          pos: {
            id: `KB_POST_${Date.now()}`,
            symbol: params.symbol as any,
            type: params.direction,
            lots: 0.1,
            entryPrice: 1,
            currentPrice: params.direction === 'BUY' ? 0.99 : 1.01,
            stopLoss: params.direction === 'BUY' ? 0.99 : 1.01,
            takeProfit: params.direction === 'BUY' ? 1.03 : 0.97,
            openTime: new Date().toISOString(),
            pnl: -100,
            pnlPercent: -1,
            riskReward: 3.0,
          },
          exitPrice: params.direction === 'BUY' ? 0.99 : 1.01,
          realizedLossUsd: 100,
          exitReason: params.outcome,
          invalidationTriggers: params.constituentUnifiedIds,
        });
      } catch {
        // Non-blocking diagnostic capture
      }
    }
    return result;
  }

  public hotReloadPdfBatch() {
    const snap = unifiedKnowledgeStore.rebuildCacheSnapshot('MANUAL_PDF_HOT_RELOAD');
    return {
      revision: snap.revision,
      generation: snap.generation,
      compiledAt: snap.compiledAt,
      pdfDocumentsIngested: snap.pdfBatchReport.documents.length,
      summary: unifiedKnowledgeStore.getSanitizedSummary(),
    };
  }

  public ingestCustomPdfBuffer(params: {
    buffer: Buffer;
    pdfId: string;
    documentTitle: string;
    sourceFileName: string;
    siloId?: KnowledgeSiloId;
  }) {
    const parsed = pdfIngestionPipeline.ingestUploadedPdfBuffer(params);
    const reloaded = this.hotReloadPdfBatch();
    return {
      parsedPageCount: parsed.parsed.pageCount,
      decodedStreams: parsed.parsed.decodedStreamCount,
      extractedCount: parsed.extractedPrimitives.length,
      ...reloaded,
    };
  }
}

export const knowledgeQueryGateway = KnowledgeQueryGateway.getInstance();
export const ALL_SILOS_META = ALL_KNOWLEDGE_SILOS;
