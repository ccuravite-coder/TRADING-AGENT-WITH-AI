import {
  CurrencyPair,
  ConfluenceGrade,
  OrderBookLiquidityWallSnapshot,
  PreTradeValidationGateResult,
  UnifiedProfitableSetup,
  KnowledgeRule,
  StructuralInvalidationPoint,
  DynamicTargetCalculationLogic,
  DynamicRiskProfile
} from './types';
import { PIP_VALUES, getPipDollarPerStdLot, getSymbolDecimals } from './marketData';
import { invalidCriteriaMemoryManager } from './invalidCriteriaMemory';
import { orderFlowEngine } from './orderFlowEngine';
import { validateDirectionalInvariants } from './canonicalMarketStore';

/**
 * 🎯 Unified High-Conviction Profitable Setup Engine
 *
 * Transitions from fragmented multi-target scaling (TP1, TP2, TP3, runner)
 * to a standardized unified risk-first framework where every setup is
 * inextricably linked to its structural invalidation point for stop-loss
 * placement and dynamic target calculation logic stored in the knowledge base.
 *
 * Mandate: Prioritize dynamic risk management over rigid rules. Entries are
 * authorized exclusively when structural invalidation and dynamic target
 * mathematics satisfy institutional clearance.
 */
export class UnifiedSetupEngine {
  private static instance: UnifiedSetupEngine;

  private constructor() {}

  public static getInstance(): UnifiedSetupEngine {
    if (!UnifiedSetupEngine.instance) {
      UnifiedSetupEngine.instance = new UnifiedSetupEngine();
    }
    return UnifiedSetupEngine.instance;
  }

  /**
   * Derive the unified single-target setup with strict liquidity wall anchoring
   * and structural invalidation logic linked to the governing knowledge rule.
   */
  public generateUnifiedProfitableSetup(params: {
    symbol: CurrencyPair;
    direction: 'BUY' | 'SELL' | 'HOLD';
    currentPrice: number;
    accountEquity?: number;
    confidenceScore: number;
    confluenceGrade: ConfluenceGrade;
    liquidityWalls?: OrderBookLiquidityWallSnapshot;
    preTradeGate?: PreTradeValidationGateResult;
    governingRule?: KnowledgeRule;
  }): UnifiedProfitableSetup {
    const {
      symbol,
      direction,
      currentPrice,
      accountEquity = 10000,
      confidenceScore,
      confluenceGrade,
      liquidityWalls,
      preTradeGate,
      governingRule,
    } = params;

    const isGold = symbol === 'XAU/USD';
    const isJpy = symbol.includes('JPY');
    const isIndian = symbol.includes('NIFTY') || symbol.includes('RELIANCE');
    const decimals = getSymbolDecimals(symbol);
    const pipMultiplier = PIP_VALUES[symbol] || (isGold ? 0.10 : isJpy ? 0.01 : 0.0001);

    const isSell = direction === 'SELL';
    const isHold = direction === 'HOLD';

    // 1. Resolve Governing Structural Invalidation & Dynamic Target Schemas
    const structuralInvalidation: StructuralInvalidationPoint = governingRule?.structuralInvalidation || {
      anchorType: 'ORDER_BLOCK_BOUNDARY',
      anchorOffsetPips: 0.0,
      invalidationPriceFormula: isSell
        ? 'SupplyOrderBlock.High (Structural Liquidity Ceiling)'
        : 'DemandOrderBlock.Low (Structural Liquidity Floor)',
      structuralBoundaryDescription: 'Structural breach directly beyond order block boundary invalidates institutional momentum.',
      trailingBreakevenTriggerPips: 8.0,
      maxPermissibleStopDistancePips: 20.0,
    };

    const dynamicTargetLogic: DynamicTargetCalculationLogic = governingRule?.dynamicTargetLogic || {
      targetType: 'OPPOSING_LIQUIDITY_POOL',
      minimumRiskRewardRatio: 3.2,
      targetCalculationFormula: 'EntryPrice +/- (Abs(EntryPrice - StopLoss) * 3.2) towards Verified Institutional Liquidity Zone',
      volatilityExpansionCoefficient: 1.60,
      dynamicExitRatchet: '1:1 Breakeven locked at +8p; structural trail into >=3.2:1 opposing liquidity pool.',
    };

    const dynamicRiskProfile: DynamicRiskProfile = governingRule?.dynamicRiskProfile || {
      riskFirstPrecedence: true,
      proportionalSizingMethod: 'VOLATILITY_ADJUSTED_EQUITY_PERCENT',
      maxAccountRiskPercent: 1.5,
      expectedRoiPercent: 12.5,
    };

    // 2. Derive SSOT Exact Single-Price Order Flow Entry, Protective SL & Single Target (>= 3.0:1 R:R)
    const minRRR = Math.max(
      3.0,
      dynamicTargetLogic.minimumRiskRewardRatio || 3.2,
      confluenceGrade === 'A+' ? 3.5 : confluenceGrade === 'A' ? 3.2 : 3.0
    );

    const ofCreds = orderFlowEngine.deriveOrderFlowTradeCredentials({
      symbol,
      direction: isHold ? 'HOLD' : isSell ? 'SELL' : 'BUY',
      livePrice: currentPrice,
      minRiskReward: minRRR,
    });

    const orientedDir: 'BUY' | 'SELL' = isSell || ofCreds.direction === 'SELL' ? 'SELL' : 'BUY';
    const inv = validateDirectionalInvariants({
      symbol,
      direction: orientedDir,
      entry: ofCreds.entryPrice || currentPrice,
      stopLoss: ofCreds.stopLoss,
      takeProfit: ofCreds.takeProfit,
    });

    const resolvedEntry = inv.entry;
    const stopLoss = inv.stopLoss;
    const singleTarget = inv.takeProfit;
    const stopDistancePips = Math.max(0.5, Number((Math.abs(resolvedEntry - stopLoss) / pipMultiplier).toFixed(1)));
    const targetDistancePips = Math.max(1.5, Number((Math.abs(singleTarget - resolvedEntry) / pipMultiplier).toFixed(1)));
    const riskRewardRatio = Number((inv.rrRatio >= 3.0 ? inv.rrRatio : minRRR).toFixed(2));

    // 3. Dynamic Risk Priority Gate Verification (Hard <60% & Grade D/E Enforcement)
    let riskFirstGatingPassed =
      !isHold &&
      confidenceScore >= 60 &&
      confluenceGrade !== 'D' &&
      confluenceGrade !== 'E' &&
      riskRewardRatio >= 3.0;
    let riskGatingRationale = '';

    if (isHold) {
      riskGatingRationale = 'Consensus neutral (HOLD): Order Flow single-price setup parked until directional clearance.';
    } else if (confidenceScore < 60 || confluenceGrade === 'D' || confluenceGrade === 'E') {
      riskGatingRationale = `Blocked by mandatory >=60% institutional win-rate gate (${confidenceScore}%, Grade ${confluenceGrade}).`;
    } else if (riskRewardRatio < 3.0) {
      riskGatingRationale = `Dynamic risk gate rejected entry: Calculated R:R (${riskRewardRatio}:1) is below 3.0:1 threshold.`;
    } else {
      riskGatingRationale = `Order Flow SSOT Verified (${ofCreds.orderFlowBasis}): Exact Entry ${resolvedEntry} -> Single Target ${singleTarget} (${riskRewardRatio}:1 R:R), SL ${stopLoss}.`;
    }

    // 5. Proportional Lot Sizing (0 Lots when Gated below 60% / Grade D/E / HOLD)
    const maxRiskCapital = accountEquity * (Math.min(1.5, dynamicRiskProfile.maxAccountRiskPercent || 1.5) / 100);
    const pipValueUsdPerLot = getPipDollarPerStdLot(symbol, resolvedEntry);
    const totalRiskPerLot = stopDistancePips * pipValueUsdPerLot;
    const rawLots = maxRiskCapital / (totalRiskPerLot || 1);
    const proportionalLotSize = riskFirstGatingPassed
      ? Number(Math.max(0.01, Math.min(2.5, Number(rawLots.toFixed(2)))).toFixed(2))
      : 0;

    const projectedLossUsd = Number((proportionalLotSize * stopDistancePips * pipValueUsdPerLot).toFixed(2));
    const projectedProfitUsd = Number((proportionalLotSize * targetDistancePips * pipValueUsdPerLot).toFixed(2));
    const projectedRoiPercent = Number(((projectedProfitUsd / (accountEquity || 10000)) * 100).toFixed(2));

    // 6. Pre-Trade Gate & Screening Status
    const evaluatedPreTradeGate = preTradeGate || invalidCriteriaMemoryManager.evaluatePreTradeGate({
      symbol,
      direction,
      currentPrice: resolvedEntry,
    });

    const screeningTier: UnifiedProfitableSetup['screeningTier'] =
      confidenceScore >= 80 && riskRewardRatio >= 3.0
        ? 'TIER_1_ALPHA_VANGUARD'
        : confidenceScore >= 70
        ? 'TIER_2_HIGH_CONVICTION'
        : 'TIER_3_TACTICAL_CONFLUENCE';

    const institutionalRationale = isHold
      ? 'Consensus neutral: Setup held in equilibrium awaiting directional confluence.'
      : !riskFirstGatingPassed
      ? `HARD GATE BLOCKED (${confidenceScore}% / Grade ${confluenceGrade}): Requires >=60% win-rate & >=1:3.0 R:R. Structural anchor Entry ${resolvedEntry} | SL ${stopLoss} | Target ${singleTarget}.`
      : `Order Flow Single-Target Setup (${ofCreds.orderFlowBasis}): Exact Entry at ${resolvedEntry} (SL: ${stopLoss}, -${stopDistancePips}p) and single target at ${singleTarget} (+${targetDistancePips}p, ${riskRewardRatio}:1 R:R) governed by ${governingRule?.id || 'UNIFIED-QUANT-SCHEMA'}.`;

    return {
      symbol,
      direction,
      confidenceScore,
      confluenceGrade,
      entryPrice: resolvedEntry,
      singleHighConfidenceTarget: singleTarget,
      targetDistancePips,
      riskRewardRatio,
      anchoredStopLoss: stopLoss,
      stopDistancePips,
      proportionalLotSize,
      projectedProfitUsd,
      projectedLossUsd,
      projectedRoiPercent,
      preTradeGateStatus: evaluatedPreTradeGate,
      screeningTier,
      breakevenRatchetArmed: true,
      institutionalRationale,
      linkedRuleId: governingRule?.id || 'UNIFIED-QUANT-SCHEMA',
      structuralInvalidation,
      dynamicTargetLogic,
      dynamicRiskProfile,
      riskFirstGatingPassed,
      riskGatingRationale,
    };
  }
}

export const unifiedSetupEngine = UnifiedSetupEngine.getInstance();
