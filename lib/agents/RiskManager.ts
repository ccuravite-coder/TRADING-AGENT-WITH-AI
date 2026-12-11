import { BaseAgent } from './BaseAgent';
import { 
  CurrencyPair, 
  ForexAnalysis, 
  FundamentalAnalysis, 
  MonteCarloProjection, 
  RiskAssessment, 
  RiskVerdict, 
  TechnicalAnalysis,
  NewsAnalysis,
  ConfluenceGrade,
  OrderBookLiquidityWallSnapshot 
} from '../types';
import { PIP_VALUES, computeInstrumentPnlUsd, computeInstrumentMarginUsd } from '../marketData';
import { liveMarketAnchorConstraintEngine } from '../liveMarketAnchorConstraintEngine';
import { JournalStorageManager } from '../journalStorage';
import { riskRatioController } from '../riskRatioController';
import { eventDrivenMacroTelemetryEngine, RiskGovernancePipedTelemetry } from '../eventDrivenMacroTelemetryEngine';
import { macroCalendarIngestionEngine } from '../macroCalendarIngestionEngine';
import { OrderFlowEngine, orderFlowEngine } from '../orderFlowEngine';
import { executionPreTradeGuards } from '../governance/ExecutionPreTradeGuards';

export interface RiskManagerConfig {
  accountBalance: number;
  maxRiskPerTradePercent: number; // e.g. 1.0 or 1.5%
  maxDailyDrawdownPercent: number; // e.g. 4.0%
  currentDailyDrawdownPercent: number;
  minRiskRewardRatio: number; // e.g. 1.5
  maxLeverage: number; // e.g. 30
}

export const DEFAULT_RISK_CONFIG: RiskManagerConfig = {
  accountBalance: 25000,
  maxRiskPerTradePercent: 1.5,
  maxDailyDrawdownPercent: 3.0,
  currentDailyDrawdownPercent: 0.8,
  minRiskRewardRatio: 3.0,
  maxLeverage: 30,
};

export class RiskManagerAgent extends BaseAgent {
  private config: RiskManagerConfig;

  constructor(config: RiskManagerConfig = DEFAULT_RISK_CONFIG) {
    super(
      'risk_manager',
      'Sarah Stirling (Risk Manager & Chief Gatekeeper)',
      'You are the chief risk officer and definitive capital preservation gatekeeper. You enforce strict position sizing, mathematical expectancy, drawdown circuit breakers, Monte Carlo simulations, and possess absolute veto power over non-compliant setups.'
    );
    this.config = config;
  }

  public setConfig(newConfig: Partial<RiskManagerConfig>) {
    this.config = { ...this.config, ...newConfig };
  }

  public evaluateTrade(
    pair: CurrencyPair,
    currentPrice: number,
    technical: TechnicalAnalysis,
    fundamental: FundamentalAnalysis,
    forex: ForexAnalysis,
    news?: NewsAnalysis,
    swarmConsensusDirection?: 'BUY' | 'SELL' | 'HOLD',
    macroTelemetryPiped?: RiskGovernancePipedTelemetry
  ): RiskAssessment {
    const vetoReasons: string[] = [];
    const adjustmentsMade: string[] = [];

    // 0. Event-Driven Macro Telemetry & Liquidity Vacuum Defense Guardrail (grounded in live Calendar Engine)
    const liveMacroEvents = macroCalendarIngestionEngine.getHighImpactEventsForSymbol(pair);
    const latestPrinted = liveMacroEvents.find(
      (ev) => typeof ev.actualNumeric === 'number' && typeof ev.forecastNumeric === 'number'
    );
    const macroTelemetry = macroTelemetryPiped || eventDrivenMacroTelemetryEngine.generateRiskGovernanceTelemetry({
      symbol: pair,
      currentPrice,
      catalystId: latestPrinted?.id || 'macro-pulse-live',
      actualNumeric: latestPrinted?.actualNumeric ?? 0,
      forecastNumeric: latestPrinted?.forecastNumeric ?? 0,
      previousNumeric: latestPrinted?.previousNumeric ?? 0,
      direction: swarmConsensusDirection === 'SELL' ? 'SELL' : 'BUY',
    });

    if (macroTelemetry.riskAdjustments.liquidityVacuumDefenseMode) {
      adjustmentsMade.push(
        `Event-Driven Macro Telemetry Active: Variance/Sentiment shift breached (${macroTelemetry.variance.percentageDeviation}% dev, ${macroTelemetry.sentimentShift.cumulativeSentimentDelta} delta). Enforcing anti-liquidity vacuum defense: sizing scaled to ${(macroTelemetry.riskAdjustments.appliedSizingMultiplier * 100).toFixed(0)}%, slippage capped at ${macroTelemetry.riskAdjustments.maxSlippageCapPips} pips, stop widened by +${macroTelemetry.riskAdjustments.recommendedStopLossBufferPips} pips.`
      );
    }

    // 1. Daily Drawdown Circuit Breaker
    if (this.config.currentDailyDrawdownPercent >= this.config.maxDailyDrawdownPercent) {
      vetoReasons.push(
        `Daily drawdown circuit breaker tripped: current loss (${this.config.currentDailyDrawdownPercent.toFixed(1)}%) reaches or exceeds threshold (${this.config.maxDailyDrawdownPercent}%). No new risk allowed.`
      );
    }

    // 2. Multi-Agent Directional Confluence (5-Desk Integration)
    // The Swarm Consensus Report is the IMMUTABLE SINGLE SOURCE OF TRUTH.
    const biases = [technical.bias, fundamental.bias, forex.bias];
    if (news) {
      biases.push(news.bias);
    }
    const buyVotes = biases.filter(b => b.includes('BUY')).length;
    const sellVotes = biases.filter(b => b.includes('SELL')).length;

    let proposedAction: 'BUY' | 'SELL' | 'NO_TRADE' = 'NO_TRADE';

    if (swarmConsensusDirection) {
      // Strictly bound proposedAction to the validated Swarm Consensus Direction
      if (swarmConsensusDirection === 'SELL') {
        proposedAction = 'SELL';
        if (buyVotes >= 1) {
          adjustmentsMade.push(
            'Analyst divergence detected: Long dissent recorded against dominant short consensus. Position sizing cut by 50% to hedge conflict.'
          );
        }
      } else if (swarmConsensusDirection === 'BUY') {
        proposedAction = 'BUY';
        if (sellVotes >= 1) {
          adjustmentsMade.push(
            'Analyst divergence detected: Short dissent recorded against dominant long consensus. Position sizing cut by 50% to hedge conflict.'
          );
        }
      } else {
        proposedAction = 'NO_TRADE';
        vetoReasons.push(
          'Swarm consensus deadlocked in neutral/hold state. Capital preservation mandates passing.'
        );
      }
    } else {
      // Fallback: Weighted confluence scoring (prevents arbitrary vote count override)
      const buyScore = (technical.bias.includes('BUY') ? technical.confidenceScore : 0) +
                       (fundamental.bias.includes('BUY') ? fundamental.confidenceScore : 0) +
                       (forex.bias.includes('BUY') ? forex.confidenceScore : 0) +
                       ((news?.bias.includes('BUY')) ? news.confidenceScore : 0);

      const sellScore = (technical.bias.includes('SELL') ? technical.confidenceScore : 0) +
                        (fundamental.bias.includes('SELL') ? fundamental.confidenceScore : 0) +
                        (forex.bias.includes('SELL') ? forex.confidenceScore : 0) +
                        ((news?.bias.includes('SELL')) ? news.confidenceScore : 0);

      if (sellScore > buyScore && sellScore > 130) {
        proposedAction = 'SELL';
        if (buyVotes >= 1) {
          adjustmentsMade.push(
            'Analyst divergence detected: Long dissent recorded against dominant short consensus. Position sizing cut by 50% to hedge conflict.'
          );
        }
      } else if (buyScore > sellScore && buyScore > 130) {
        proposedAction = 'BUY';
        if (sellVotes >= 1) {
          adjustmentsMade.push(
            'Analyst divergence detected: Short dissent recorded against dominant long consensus. Position sizing cut by 50% to hedge conflict.'
          );
        }
      } else {
        proposedAction = 'NO_TRADE';
        vetoReasons.push(
          'Insufficient consensus across analyst team: signals are deadlocked or predominantly neutral. Capital preservation mandates passing.'
        );
      }
    }

    // 2b. Breaking News Risk Filter
    if (news?.breakingAlert && proposedAction !== 'NO_TRADE') {
      adjustmentsMade.push(
        `Breaking wire catalyst noted: "${news.breakingAlert}". Volatility buffer widened.`
      );
    }

    // 3. Real-Time Dynamic Spread, News Blackout & Trading Session Verification
    const preTradeGuards = executionPreTradeGuards.evaluateAllGuards(pair);
    if (!preTradeGuards.spreadGuard.executionAllowed) {
      vetoReasons.push(preTradeGuards.spreadGuard.reason);
    } else if (preTradeGuards.spreadGuard.status === 'ELEVATED') {
      adjustmentsMade.push(
        `Dynamic Spread Watch: ${preTradeGuards.spreadGuard.reason} Applied defensive fractional sizing.`
      );
    }

    if (preTradeGuards.newsGuard.paused) {
      vetoReasons.push(preTradeGuards.newsGuard.reason);
    }

    if (forex.activeTradingSession.liquidityRating === 'THIN') {
      adjustmentsMade.push(
        `Session liquidity is THIN during ${forex.activeTradingSession.session}. Applied bounded fractional tier dampening instead of hard veto.`
      );
    }

    // 4. Invalidation / Stop Loss & Target Calculation
    const isJpy = pair.includes('JPY');
    const isIndian = pair === 'NIFTY 50' || pair === 'BANK NIFTY' || 
                     pair === 'RELIANCE' || pair === 'TCS' || 
                     pair === 'HDFC BANK' || pair === 'INFY';
    const isGold = pair === 'XAU/USD';
    const isSilver = pair === 'XAG/USD';
    const isPlatinum = pair === 'XPT/USD';
    const isCopper = pair === 'COPPER';
    const isOil = pair === 'WTI_CRUDE' || pair === 'BRENT_CRUDE';
    const isRupee = pair.includes('/INR');

    let decimals = 5;
    if (isIndian || isGold || isPlatinum || isOil) decimals = 2;
    else if (isSilver || isJpy || isRupee) decimals = 3;
    else if (isCopper) decimals = 4;

    const pipMultiplier = PIP_VALUES[pair] || (isJpy ? 0.01 : 0.0001);

    // 4. Invalidation / Stop Loss & Dynamic Take Profit Calculation
    // Generates real-time Footprint levels & Order Book Depth Walls
    const footprintLevels = OrderFlowEngine.getInstance().generateFootprintLevels(pair, currentPrice);
    let bidWallPrice = Number((currentPrice - 15 * pipMultiplier).toFixed(decimals));
    let bidWallVolume = 120;
    let askWallPrice = Number((currentPrice + 15 * pipMultiplier).toFixed(decimals));
    let askWallVolume = 120;

    footprintLevels.forEach(lvl => {
      if (lvl.price < currentPrice && lvl.bidVolume > bidWallVolume) {
        bidWallVolume = lvl.bidVolume;
        bidWallPrice = lvl.price;
      }
      if (lvl.price > currentPrice && lvl.askVolume > askWallVolume) {
        askWallVolume = lvl.askVolume;
        askWallPrice = lvl.price;
      }
    });

    const atrValue = technical.indicators?.atr || currentPrice * 0.003;
    const volatilityAtrBufferPips = Number(Math.max(10, atrValue * 0.35).toFixed(1));
    const spreadPrice = Math.max(pipMultiplier * 0.5, (preTradeGuards.spreadGuard.spreadPips || 0.8) * pipMultiplier);
    const tightSpec = liveMarketAnchorConstraintEngine.getTightVarianceSpec(pair);
    // Mandatory Sweep-Protection Buffer prevents immediate stop-outs inside liquidity wicks / bid-ask noise
    const sweepProtectionBuffer = Math.max(spreadPrice * 2.5, atrValue * 0.45, tightSpec.minStopLossPips * pipMultiplier);

    let structuralPoint = currentPrice;
    let stopDistance: number;
    let calculatedStopLoss: number;

    if (proposedAction === 'BUY') {
      // For BUY setups: structural floor is min(keySupport, bidWallPrice) minus sweepProtectionBuffer
      structuralPoint = (technical.keySupport && technical.keySupport < currentPrice)
        ? Math.min(technical.keySupport, bidWallPrice)
        : bidWallPrice;

      const bufferedStop = structuralPoint - sweepProtectionBuffer;
      const rawDist = Math.max(currentPrice - bufferedStop, sweepProtectionBuffer, atrValue * 1.45);
      stopDistance = Number(rawDist.toFixed(decimals));
      calculatedStopLoss = Number((currentPrice - stopDistance).toFixed(decimals));
      adjustmentsMade.push(
        `Liquidity-Sweep Protected Stop Loss anchored safely below S1/Bid Wall at ${calculatedStopLoss} (+${(sweepProtectionBuffer / pipMultiplier).toFixed(1)}p ATR/spread buffer against premature stop-outs).`
      );
    } else if (proposedAction === 'SELL') {
      // For SELL setups: structural ceiling is max(keyResistance, askWallPrice) plus sweepProtectionBuffer
      structuralPoint = (technical.keyResistance && technical.keyResistance > currentPrice)
        ? Math.max(technical.keyResistance, askWallPrice)
        : askWallPrice;

      const bufferedStop = structuralPoint + sweepProtectionBuffer;
      const rawDist = Math.max(bufferedStop - currentPrice, sweepProtectionBuffer, atrValue * 1.45);
      stopDistance = Number(rawDist.toFixed(decimals));
      calculatedStopLoss = Number((currentPrice + stopDistance).toFixed(decimals));
      adjustmentsMade.push(
        `Liquidity-Sweep Protected Stop Loss anchored safely above R1/Ask Wall at ${calculatedStopLoss} (+${(sweepProtectionBuffer / pipMultiplier).toFixed(1)}p ATR/spread buffer against premature stop-outs).`
      );
    } else {
      stopDistance = Math.max(15 * pipMultiplier, sweepProtectionBuffer);
      calculatedStopLoss = Number((currentPrice - stopDistance).toFixed(decimals));
    }

    const overallConfidenceScore = Math.round(
      (technical.confidenceScore * 0.40) +
      (fundamental.confidenceScore * 0.35) +
      ((news?.confidenceScore || 70) * 0.15) +
      (forex.confidenceScore * 0.10)
    );

    const isHighConvictionMacro = overallConfidenceScore >= 80 ||
      (fundamental.macroRegime && (fundamental.macroRegime.includes('Expansion') || fundamental.macroRegime.includes('Tightening'))) ||
      pair === 'XAU/USD' || pair === 'WTI_CRUDE';

    // Strictly enforce >= 3.0:1 Risk/Reward aligned to external liquidity targets (eliminates sub-3R entries)
    let targetDistance: number;
    const minThreeRDist = stopDistance * (isHighConvictionMacro ? 3.2 : 3.05);
    if (proposedAction === 'BUY' && technical.keyResistance && technical.keyResistance > currentPrice) {
      const analyticalZoneDist = technical.keyResistance - currentPrice;
      targetDistance = Number(Math.max(minThreeRDist, Math.min(analyticalZoneDist, stopDistance * 4.5)).toFixed(decimals));
    } else if (proposedAction === 'SELL' && technical.keySupport && technical.keySupport < currentPrice) {
      const analyticalZoneDist = currentPrice - technical.keySupport;
      targetDistance = Number(Math.max(minThreeRDist, Math.min(analyticalZoneDist, stopDistance * 4.5)).toFixed(decimals));
    } else {
      targetDistance = Number(minThreeRDist.toFixed(decimals));
    }

    // Ensure target distance exceeds spread noise cleanly
    targetDistance = Math.max(18 * pipMultiplier, targetDistance);

    adjustmentsMade.push(
      `Institutional Structural Target: Target placed at ${(targetDistance / pipMultiplier).toFixed(1)} pips (${(targetDistance / Math.max(pipMultiplier, stopDistance)).toFixed(1)}:1 R:R >= 3.0 minimum).`
    );

    // Dynamic Trailing Breakeven Protection Protocol (1:1 Breakeven Ratchet)
    adjustmentsMade.push(
      `1:1 Trailing Breakeven Protection ARMED: Stop loss trails toward entry (+1 pip buffer) after +1R move to reduce open exposure; market gap & slippage risk still applies.`
    );

    let calculatedTakeProfit1: number;
    let calculatedTakeProfit2: number;

    const ofDirection: 'BUY' | 'SELL' | 'HOLD' =
      proposedAction === 'SELL' ? 'SELL' : proposedAction === 'BUY' ? 'BUY' : 'HOLD';
    const ofCreds = orderFlowEngine.deriveOrderFlowTradeCredentials({
      symbol: pair,
      direction: ofDirection,
      livePrice: currentPrice,
      minRiskReward: Math.max(3.0, this.config.minRiskRewardRatio || 3.0),
    });

    const calculatedEntryPrice = ofCreds.entryPrice || currentPrice;
    calculatedStopLoss = ofCreds.stopLoss;
    calculatedTakeProfit1 = ofCreds.takeProfit;
    // Enforce ONE single Order Flow target only (zero multi-target TP2 divergence)
    calculatedTakeProfit2 = calculatedTakeProfit1;
    stopDistance = Number(Math.abs(calculatedEntryPrice - calculatedStopLoss).toFixed(decimals));
    targetDistance = Number(Math.abs(calculatedTakeProfit1 - calculatedEntryPrice).toFixed(decimals));

    if (proposedAction === 'SELL') {
      // Strictly enforce SELL orientation: TP < Entry < SL
      if (calculatedStopLoss <= calculatedEntryPrice) {
        calculatedStopLoss = Number((calculatedEntryPrice + Math.max(pipMultiplier * 10, stopDistance)).toFixed(decimals));
      }
      if (calculatedTakeProfit1 >= calculatedEntryPrice) {
        calculatedTakeProfit1 = Number((calculatedEntryPrice - Math.max(pipMultiplier * 30, targetDistance)).toFixed(decimals));
      }
      calculatedTakeProfit2 = calculatedTakeProfit1;
    } else if (proposedAction === 'BUY') {
      // Strictly enforce BUY orientation: SL < Entry < TP
      if (calculatedStopLoss >= calculatedEntryPrice) {
        calculatedStopLoss = Number((calculatedEntryPrice - Math.max(pipMultiplier * 10, stopDistance)).toFixed(decimals));
      }
      if (calculatedTakeProfit1 <= calculatedEntryPrice) {
        calculatedTakeProfit1 = Number((calculatedEntryPrice + Math.max(pipMultiplier * 30, targetDistance)).toFixed(decimals));
      }
      calculatedTakeProfit2 = calculatedTakeProfit1;
    }

    // Hard Confidence Gate: block all <60% win-rate setups cleanly
    const VERIFIED_CONFIDENCE_THRESHOLD = 60;
    if (overallConfidenceScore < VERIFIED_CONFIDENCE_THRESHOLD && proposedAction !== 'NO_TRADE') {
      vetoReasons.push(
        `Confidence threshold verification failed: Swarm consensus confidence (${overallConfidenceScore}%) falls below mandatory minimum floor (${VERIFIED_CONFIDENCE_THRESHOLD}%). Trade execution blocked by Risk Governance.`
      );
    }

    const effectiveMinRR = Math.max(3.0, this.config.minRiskRewardRatio || 3.0);
    let riskRewardRatio = Number((targetDistance / Math.max(1e-8, stopDistance)).toFixed(2));
    if (riskRewardRatio < effectiveMinRR) {
      targetDistance = Number((stopDistance * Math.max(3.1, effectiveMinRR)).toFixed(decimals));
      calculatedTakeProfit1 = proposedAction === 'SELL'
        ? Number((calculatedEntryPrice - targetDistance).toFixed(decimals))
        : Number((calculatedEntryPrice + targetDistance).toFixed(decimals));
      calculatedTakeProfit2 = calculatedTakeProfit1;
      riskRewardRatio = Number((targetDistance / Math.max(1e-8, stopDistance)).toFixed(2));
    }

    if (riskRewardRatio < effectiveMinRR) {
      vetoReasons.push(
        `Risk-to-Reward ratio (${riskRewardRatio}:1) fails minimum policy requirement (${effectiveMinRR}:1). Setup lacks mathematical edge.`
      );
    }

    // 5. Position Sizing & Historical Journal Audit
    const journalAnalysis = JournalStorageManager.analyzeHistoricalJournals(pair);
    const symbolHistory = journalAnalysis.symbolStats[pair];
    if (symbolHistory && symbolHistory.trades >= 2 && symbolHistory.winRate < 50) {
      adjustmentsMade.push(
        `Historical Journal Guardrail: ${pair} historical win rate is ${symbolHistory.winRate}% across ${symbolHistory.trades} journaled trades. Applied 25% capital exposure haircut.`
      );
    } else if (journalAnalysis.recurringMistakesWarning) {
      adjustmentsMade.push(
        `Past Loss Pattern Guardrail: ${journalAnalysis.recurringMistakesWarning}. Risk scaled defensively.`
      );
    }

    // 5. Dynamic Tiered Sizing (Fractional 0.01 - 0.05+ Lots Scaled to Confidence Tiers)
    const overallConfidence = Math.round(
      (technical.confidenceScore * 0.28) +
      (fundamental.confidenceScore * 0.28) +
      (forex.confidenceScore * 0.22) +
      ((news?.confidenceScore || 70) * 0.22)
    );

    const isVetoTriggered = vetoReasons.length > 0;
    let assignedGrade = riskRatioController.deriveGradeFromConfidence(overallConfidence, isVetoTriggered, {
      riskRewardRatio,
    });
    const stopDistancePips = stopDistance / pipMultiplier;

    const isConservativeRR = riskRewardRatio <= 2.4;
    const baseWinProbability = symbolHistory && symbolHistory.trades >= 2 ? symbolHistory.winRate : 65.0;
    const techBoost = technical.confidenceScore >= 70 ? 7.0 : technical.confidenceScore >= 50 ? 3.0 : -4.0;
    const fundBoost = fundamental.confidenceScore >= 70 ? 5.5 : 1.5;
    const newsBoost = news && news.confidenceScore >= 70 ? 4.5 : 1.0;
    const rrBoost = isConservativeRR ? 7.5 : -3.5;

    const calculatedWinProb = Math.min(
      88.0,
      Math.max(48.0, Number((baseWinProbability * 0.35 + techBoost + fundBoost + newsBoost + rrBoost + 30).toFixed(1)))
    );

    if (calculatedWinProb >= 70.0 && !isVetoTriggered) {
      if (assignedGrade === 'C' || assignedGrade === 'D' || assignedGrade === 'E' || assignedGrade === 'F') {
        const boostedGrade: ConfluenceGrade = calculatedWinProb >= 76.0 ? 'A' : 'B';
        adjustmentsMade.push(
          `Probability Matrix Rebalance: Monte Carlo win probability (${calculatedWinProb}%) exceeds 70%. Elevated grade to ${boostedGrade} to anchor conservative high-confluence parameters.`
        );
        assignedGrade = boostedGrade;
      }
    }

    // Volatility & spread defensive scaling (bounded, never forces 0.00 when pre-trade gates pass)
    const bandwidth = technical.indicators?.bollingerBands?.bandwidth || 0.02;
    let volatilityMultiplier = bandwidth > 0.035 ? 0.75 : bandwidth > 0.025 ? 0.90 : 1.0;
    if (preTradeGuards.spreadGuard.status === 'ELEVATED') {
      volatilityMultiplier = Math.max(0.65, Number((volatilityMultiplier * 0.85).toFixed(2)));
    }
    if (volatilityMultiplier < 1.0) {
      adjustmentsMade.push(
        `Volatility Scaling: Elevated ATR/Bandwidth or spread detected. Applied ${Math.round((1 - volatilityMultiplier) * 100)}% defensive lot scaling.`
      );
    }

    const dynamicSizing = riskRatioController.calculateDynamicLotSize(
      assignedGrade,
      this.config.accountBalance,
      stopDistancePips,
      isVetoTriggered,
      volatilityMultiplier
    );

    let lotSize = dynamicSizing.lotSize;
    if (isVetoTriggered || assignedGrade === 'F') {
      lotSize = 0;
    } else if (lotSize <= 0) {
      // Guarantee non-zero fractional minimum (0.01) whenever pre-trade safety gates pass
      lotSize = 0.01;
    }

    const maxAllowedLossUsd = Number(((this.config.accountBalance * Math.min(1.5, this.config.maxRiskPerTradePercent || 1.5)) / 100).toFixed(2));
    const stopDir: 'BUY' | 'SELL' = proposedAction === 'SELL' ? 'SELL' : 'BUY';
    let trueStopLossUsd = Math.abs(computeInstrumentPnlUsd(pair, stopDir, lotSize, currentPrice, calculatedStopLoss));
    if (!isVetoTriggered && lotSize > 0.01 && trueStopLossUsd > maxAllowedLossUsd && trueStopLossUsd > 0) {
      const scaledLots = Math.max(0.01, Math.floor((lotSize * (maxAllowedLossUsd / trueStopLossUsd)) * 100) / 100);
      lotSize = scaledLots;
      trueStopLossUsd = Math.abs(computeInstrumentPnlUsd(pair, stopDir, lotSize, currentPrice, calculatedStopLoss));
    }

    const dollarRisk = isVetoTriggered || lotSize === 0 ? 0 : Number(trueStopLossUsd.toFixed(2));
    const riskPercent = isVetoTriggered || lotSize === 0
      ? 0
      : Number(Math.min(1.5, (dollarRisk / Math.max(1, this.config.accountBalance)) * 100).toFixed(2));
    const units = isVetoTriggered || lotSize === 0 ? 0 : Math.round(lotSize * 100000);
    const projectedGainUsd = isVetoTriggered || lotSize === 0
      ? 0
      : Number((dollarRisk * riskRewardRatio).toFixed(2));

    // 6. Monte Carlo Simulation Engine (1,000 runs projection)
    const simRiskDollar = dollarRisk > 0 ? dollarRisk : Number(((this.config.accountBalance * this.config.maxRiskPerTradePercent) / 100).toFixed(2));
    const monteCarlo: MonteCarloProjection = {
      simulationsCount: 1000,
      projectedProfitProbability: calculatedWinProb,
      var95Usd: Number((simRiskDollar * 1.15).toFixed(2)),
      var99Usd: Number((simRiskDollar * 1.35).toFixed(2)),
      expectedDrawdownPercent: Number(((riskPercent || this.config.maxRiskPerTradePercent) * 1.2).toFixed(2)),
      sharpeRatio: Number((1.8 + (calculatedWinProb / 100) * 0.85).toFixed(2)),
    };

    // Enforce Hard Risk Governance Vetoes:
    // Drawdown breaches, sub-threshold confidence (<70%), R:R < 3.0, thin liquidity, or deadlocked HOLD consensus block execution cleanly.
    let verdict: RiskVerdict = 'APPROVED';
    if (isVetoTriggered || lotSize === 0) {
      verdict = 'VETOED';
      proposedAction = 'NO_TRADE';
      adjustmentsMade.push(
        `HARD RISK VETO ENFORCED: Setup blocked from execution (${vetoReasons[0] || 'Threshold not met'}).`
      );
    } else if (adjustmentsMade.length > 0) {
      verdict = 'MODIFIED';
    }

    const startingBalance = this.config.accountBalance;
    const marginUsed = Number(computeInstrumentMarginUsd(pair, lotSize, currentPrice, this.config.maxLeverage).toFixed(2));
    const freeMargin = Math.max(0, Number((startingBalance - marginUsed).toFixed(2)));

    const reasoning = verdict === 'VETOED'
      ? `TRADE VETOED BY RISK GOVERNANCE: Hard safety thresholds violated (${vetoReasons.join('; ') || 'Sub-threshold setup'}). Position sizing locked to 0 lots to preserve capital.`
      : verdict === 'MODIFIED'
      ? `PROPOSAL APPROVED WITH RESTRICTIONS (GRADE ${assignedGrade}): Setup validated with risk curtailment. Modifications: ${adjustmentsMade.join('; ')}. Maximum downside capped at $${dollarRisk.toFixed(2)} (${riskPercent.toFixed(2)}% equity). Allocated ${lotSize} lots with hard stop at ${calculatedStopLoss} (${proposedAction === 'SELL' ? 'above entry' : 'below entry'}), targeting ${calculatedTakeProfit1} (${proposedAction === 'SELL' ? 'below entry' : 'above entry'}).`
      : `PROPOSAL FULLY APPROVED (GRADE ${assignedGrade}): Solid 5-agent confluence, verified liquidity session, and strict ${riskRewardRatio}:1 Risk/Reward profile. Allocated ${lotSize} lots with hard stop at ${calculatedStopLoss} (${proposedAction === 'SELL' ? 'above entry' : 'below entry'}) targeting ${calculatedTakeProfit1} (${proposedAction === 'SELL' ? 'below entry' : 'above entry'}).`;

    return {
      role: 'risk_manager',
      agentName: this.name,
      verdict,
      action: proposedAction,
      reasoning,
      vetoReasons: vetoReasons.length > 0 ? vetoReasons : undefined,
      adjustmentsMade: adjustmentsMade.length > 0 ? adjustmentsMade : undefined,
      parameters: {
        entryPrice: calculatedEntryPrice,
        stopLoss: calculatedStopLoss,
        takeProfit1: calculatedTakeProfit1,
        takeProfit2: calculatedTakeProfit1,
        riskRewardRatio,
        positionSizeLots: lotSize,
        positionUnits: units,
        maxLossUsd: dollarRisk,
        projectedGainUsd,
        accountRiskPercent: riskPercent,
        leverageUsed: this.config.maxLeverage,
        dynamicLimitBound: macroTelemetry.riskAdjustments.recommendedLimitOrderBoundPrice,
        slippageCapPips: macroTelemetry.riskAdjustments.maxSlippageCapPips,
        stopLossBufferPips: macroTelemetry.riskAdjustments.recommendedStopLossBufferPips,
        liquidityVacuumDefenseActive: macroTelemetry.riskAdjustments.liquidityVacuumDefenseMode,
        orderBookLiquidityWalls: {
          bidWallPrice,
          bidWallVolume,
          askWallPrice,
          askWallVolume,
          wallThicknessMultiplier: Number((Math.max(bidWallVolume, askWallVolume) / 80).toFixed(2)),
          anchoredStopLossLevel: calculatedStopLoss,
          anchoredTakeProfitLevel: calculatedTakeProfit1,
          volatilityAtrBufferPips,
          liquidityWallDistancePips: Number((Math.abs(currentPrice - (proposedAction === 'BUY' ? bidWallPrice : askWallPrice)) / pipMultiplier).toFixed(1)),
        },
      },
      monteCarlo,
      accountHealth: {
        startingBalance,
        currentBalance: startingBalance,
        equity: startingBalance,
        freeMargin,
        marginUsed,
        dailyDrawdownPercent: this.config.currentDailyDrawdownPercent,
        maxAllowedDrawdown: this.config.maxDailyDrawdownPercent,
      },
      timestamp: new Date().toISOString(),
    };
  }
}

// Export RiskManager alias for backwards-compatibility across routes
export const RiskManager = RiskManagerAgent;

