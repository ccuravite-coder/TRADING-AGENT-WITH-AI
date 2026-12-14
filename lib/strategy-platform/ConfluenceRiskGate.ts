import type { CurrencyPair } from '../types';
import { BASE_PRICES, PIP_VALUES } from '../marketData';
import { orderFlowEngine } from '../orderFlowEngine';
import { canonicalMarketStore } from '../canonicalMarketStore';
import type {
  AdapterEvaluationCandidate,
  ConfluenceRiskGateVerdict,
  NormalizedStrategyMarketInput,
  StrategyMethodologyDocument,
} from './types';

export class ConfluenceRiskGate {
  private static instance: ConfluenceRiskGate;

  private constructor() {}

  public static getInstance(): ConfluenceRiskGate {
    if (!ConfluenceRiskGate.instance) {
      ConfluenceRiskGate.instance = new ConfluenceRiskGate();
    }
    return ConfluenceRiskGate.instance;
  }

  public validateAndBuildVerdict(params: {
    candidate: AdapterEvaluationCandidate;
    methodology: StrategyMethodologyDocument;
    market: NormalizedStrategyMarketInput;
    accountEquityUsd?: number;
    enforceStrictRejection?: boolean;
    externalGateFailures?: string[];
  }): ConfluenceRiskGateVerdict {
    const {
      candidate,
      methodology,
      market,
      accountEquityUsd = 100_000,
      enforceStrictRejection = true,
      externalGateFailures = [],
    } = params;

    const bounds = methodology.riskBoundaries;
    const rejectionReasons: string[] = [];
    const safeDecimals = Math.min(8, Math.max(0, Number.isFinite(market.priceDecimals) ? market.priceDecimals : 2));
    const roundP = (v: number) => Number((Number.isFinite(v) ? v : market.spotPrice || 0).toFixed(safeDecimals));

    // 1. Strict Single-Price Entry via Order Flow (AGENTS.md platform invariant)
    let entryPrice = roundP(candidate.rawEntryPrice);
    let stopLoss = roundP(candidate.rawStopLoss);
    let takeProfit = roundP(candidate.rawTakeProfit);
    let orderFlowBasis = 'Normalized Order Flow POC/Value Area';

    if (market.symbol in BASE_PRICES && market.candles.length >= 2) {
      try {
        const ofCreds = orderFlowEngine.deriveOrderFlowTradeCredentials({
          symbol: market.symbol as CurrencyPair,
          direction: candidate.direction,
          livePrice: market.spotPrice,
          timeframe: market.timeframe,
          candles: market.candles,
          minRiskReward: Math.max(3.0, bounds.minRiskReward),
        });
        entryPrice = roundP(ofCreds.entryPrice);
        stopLoss = roundP(ofCreds.stopLoss);
        takeProfit = roundP(ofCreds.takeProfit);
        orderFlowBasis = ofCreds.orderFlowBasis;
      } catch {
        // Keep structural bounds if OF derivation throws
      }
    }

    // 2. Enforce exact directional geometry invariant:
    // BUY: SL < Entry < TP | SELL: TP < Entry < SL
    const geometryValid =
      candidate.direction === 'BUY'
        ? stopLoss > 0 && stopLoss < entryPrice && takeProfit > entryPrice
        : takeProfit > 0 && takeProfit < entryPrice && stopLoss > entryPrice;

    if (!geometryValid) {
      rejectionReasons.push(
        `Directional Geometry Violation for ${candidate.direction}: Entry=${entryPrice}, SL=${stopLoss}, TP=${takeProfit}.`
      );
    }

    const stopDist = Math.abs(entryPrice - stopLoss);
    const targetDist = Math.abs(takeProfit - entryPrice);
    const riskRewardRatio = Number((targetDist / Math.max(1e-8, stopDist)).toFixed(2));

    // 3. Validate ATR Stop-Loss Corridor & Target Horizon
    const atrRatio = stopDist / Math.max(1e-8, market.atr14);
    if (atrRatio < bounds.minAtrSlMultiplier * 0.5) {
      rejectionReasons.push(
        `Stop-Loss Noise Violation: SL distance (${atrRatio.toFixed(2)}x ATR) below floor (${(bounds.minAtrSlMultiplier * 0.5).toFixed(2)}x ATR).`
      );
    }
    if (atrRatio > bounds.maxAtrSlMultiplier * 1.6) {
      rejectionReasons.push(
        `Stop-Loss Overextension: SL distance (${atrRatio.toFixed(2)}x ATR) exceeds max envelope (${(bounds.maxAtrSlMultiplier * 1.6).toFixed(2)}x ATR).`
      );
    }
    if (riskRewardRatio < bounds.minRiskReward) {
      rejectionReasons.push(
        `Risk-Reward Below Threshold: ${riskRewardRatio}:1 < ${bounds.minRiskReward}:1 institutional floor.`
      );
    }
    if (candidate.targetHorizonBars > bounds.maxTargetHorizonBars) {
      rejectionReasons.push(
        `Target Horizon Exceeded: ${candidate.targetHorizonBars} bars > ${bounds.maxTargetHorizonBars} max horizon.`
      );
    }

    // 4. Deterministic Structural Stop-Lots Sizing & Profit-to-Drawdown Ratio
    const pipUnit = (market.symbol in BASE_PRICES
      ? PIP_VALUES[market.symbol as CurrencyPair]
      : undefined) ?? (market.priceDecimals >= 4 ? 0.0001 : market.priceDecimals === 3 ? 0.01 : 1.0);
    const stopPips = Math.max(1, stopDist / pipUnit);
    const pipDollarPerStandardLot = market.symbol.includes('XAU')
      ? 100 * pipUnit
      : market.symbol.includes('BTC') || market.symbol.includes('ETH')
      ? pipUnit
      : 10;

    const riskPct = Math.min(bounds.maxRiskPerTradePct, 1.0);
    const riskAmountUsd = Number(((accountEquityUsd * riskPct) / 100).toFixed(2));
    const rawLots = riskAmountUsd / Math.max(0.01, stopPips * pipDollarPerStandardLot);
    const structuralStopLots = Number(Math.min(25, Math.max(0.01, rawLots)).toFixed(2));

    const projectedProfitUsd = Number((riskAmountUsd * riskRewardRatio).toFixed(2));
    const projectedProfitPct = Number(((projectedProfitUsd / Math.max(1, accountEquityUsd)) * 100).toFixed(2));
    // Expected streak drawdown scales with loss probability (1 - winProb); at 60% WR & 3:1 RR => exactly 2.0x P/DD boundary
    const lossProb = Math.max(0.05, 1 - candidate.winProbability / 100);
    const streakDrawdownPct = riskPct * (1 + lossProb * 1.25);
    const projectedMaxDrawdownPct = Number(
      Math.max(riskPct, Math.min(methodology.maxDrawdownPct, streakDrawdownPct)).toFixed(2)
    );
    const profitToDrawdownRatio = Number(
      (projectedProfitPct / Math.max(0.25, projectedMaxDrawdownPct)).toFixed(2)
    );

    if (profitToDrawdownRatio < bounds.minProfitToDrawdownRatio) {
      rejectionReasons.push(
        `Profit-to-Drawdown Ratio Insufficient: ${profitToDrawdownRatio} < ${bounds.minProfitToDrawdownRatio} boundary.`
      );
    }
    if (methodology.maxDrawdownPct > bounds.maxDrawdownPct) {
      rejectionReasons.push(
        `Strategy Historical Drawdown Exceeded: ${methodology.maxDrawdownPct}% > ${bounds.maxDrawdownPct}% cap.`
      );
    }

    // 5. Strict Confluence & Win-Probability Filtering (AGENTS.md: No <60% active signals)
    let confluenceRejected = false;
    if (candidate.winProbability < Math.max(60, bounds.minWinRatePct * 0.9)) {
      confluenceRejected = true;
      rejectionReasons.push(
        `Win Probability Below Gate: ${candidate.winProbability}% < 60% active threshold.`
      );
    }
    if (candidate.confluenceScore < bounds.minConfluenceScore) {
      confluenceRejected = true;
      rejectionReasons.push(
        `Confluence Score Below Threshold: ${candidate.confluenceScore}% < ${bounds.minConfluenceScore}% minimum.`
      );
    }
    if (methodology.credibilityScore < bounds.minCredibilityScore) {
      confluenceRejected = true;
      rejectionReasons.push(
        `Strategy Credibility Below Gate: ${methodology.credibilityScore} < ${bounds.minCredibilityScore}.`
      );
    }

    // Check Canonical Circuit Breaker if symbol exists
    if (market.symbol in BASE_PRICES) {
      const canon = canonicalMarketStore.getSignal(market.symbol as CurrencyPair, market.timeframe as any);
      if (canon?.haltedByCircuitBreaker) {
        rejectionReasons.push(
          `Canonical Circuit Breaker Halt: ${canon.invalidationReason || 'Feed divergence detected'}`
        );
      }
    }

    // 6. Enforce External Multi-Timeframe / Live Feed Acceptance Gate Failures
    for (const reason of externalGateFailures) {
      if (reason && reason.trim()) {
        confluenceRejected = true;
        rejectionReasons.push(reason.trim());
      }
    }

    const rejected = enforceStrictRejection && rejectionReasons.length > 0;
    const status: ConfluenceRiskGateVerdict['status'] = !rejected
      ? 'ACCEPTED'
      : confluenceRejected
      ? 'REJECTED_CONFLUENCE'
      : 'REJECTED_RISK';

    return {
      status,
      accepted: !rejected,
      grade: rejected ? 'REJECTED' : candidate.grade,
      entryPrice,
      stopLoss,
      takeProfit,
      structuralStopLots,
      accountEquityUsd,
      riskAmountUsd,
      riskPercent: riskPct,
      projectedProfitUsd,
      projectedProfitPct,
      projectedMaxDrawdownPct,
      riskRewardRatio,
      profitToDrawdownRatio,
      targetHorizonBars: candidate.targetHorizonBars,
      winProbability: candidate.winProbability,
      confluenceScore: candidate.confluenceScore,
      orderFlowBasis,
      rejectionReasons,
    };
  }
}

export const confluenceRiskGate = ConfluenceRiskGate.getInstance();
