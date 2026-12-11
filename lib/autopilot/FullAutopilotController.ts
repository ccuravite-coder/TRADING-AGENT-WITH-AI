import type {
  AutopilotGradeFilter,
  ConfluenceGrade,
  FullAutopilotModule25Config,
  SwarmConsensusResult,
  UnifiedMtfValidationResult,
} from '../types';
import { backtestDeploymentGate } from '../governance/BacktestDeploymentGate';

export function matchesAutopilotGradeFilter(
  grade: ConfluenceGrade,
  filter: AutopilotGradeFilter
): boolean {
  if (filter === 'A+') return grade === 'A+';
  if (filter === 'A') return grade === 'A';
  if (filter === 'A+_AND_A') return grade === 'A+' || grade === 'A';
  if (filter === 'A+_A_AND_B') return grade === 'A+' || grade === 'A' || grade === 'B';
  return false;
}

export interface FullAutopilotDecision {
  eligible: boolean;
  shouldNotifyWhatsApp: boolean;
  shouldExecuteOrder: boolean;
  gradeMatched: boolean;
  mtfAuthorized: boolean;
  signalKey: string;
  direction: 'BUY' | 'SELL' | 'HOLD';
  grade: ConfluenceGrade;
  lockedEntryPrice: number;
  stopLoss: number;
  takeProfit: number;
  riskReward: number;
  reason: string;
}

export function evaluateFullAutopilotDecision(params: {
  consensus: SwarmConsensusResult;
  mtfValidation?: UnifiedMtfValidationResult;
  config: FullAutopilotModule25Config;
  openPositionCount: number;
  hasOpenPositionForSymbol: boolean;
  isMarketFrozen: boolean;
}): FullAutopilotDecision {
  const {
    consensus,
    mtfValidation,
    config,
    openPositionCount,
    hasOpenPositionForSymbol,
    isMarketFrozen,
  } = params;

  const direction = consensus.unifiedDecision?.direction || consensus.consensusDirection || 'HOLD';
  const grade = consensus.confluenceGrade;
  const sig = consensus.executionSignal;
  const lockedEntryPrice = sig?.entry || consensus.currentPrice;
  const stopLoss = sig?.stopLoss || 0;
  const takeProfit = sig?.takeProfit || 0;
  const riskReward = sig?.riskReward || 0;

  const signalKey = `${consensus.pair}:${direction}:${grade}:${lockedEntryPrice}`;
  const mtfOk = mtfValidation
    ? !config.enforceUnanimousMtf || (mtfValidation.authorized && !mtfValidation.conflictDetected)
    : !consensus.unifiedMtfValidation?.conflictDetected;
  const gradeMatched = matchesAutopilotGradeFilter(grade, config.gradeFilter);

  if (!config.enabled247) {
    return {
      eligible: false,
      shouldNotifyWhatsApp: false,
      shouldExecuteOrder: false,
      gradeMatched,
      mtfAuthorized: mtfOk,
      signalKey,
      direction,
      grade,
      lockedEntryPrice,
      stopLoss,
      takeProfit,
      riskReward,
      reason: 'Module 25 24/7 Full Autopilot toggle is OFF.',
    };
  }

  if (isMarketFrozen) {
    return {
      eligible: false,
      shouldNotifyWhatsApp: false,
      shouldExecuteOrder: false,
      gradeMatched,
      mtfAuthorized: mtfOk,
      signalKey,
      direction,
      grade,
      lockedEntryPrice,
      stopLoss,
      takeProfit,
      riskReward,
      reason: `Market closed / frozen for ${consensus.pair}.`,
    };
  }

  if (!mtfOk) {
    return {
      eligible: false,
      shouldNotifyWhatsApp: false,
      shouldExecuteOrder: false,
      gradeMatched,
      mtfAuthorized: false,
      signalKey,
      direction,
      grade,
      lockedEntryPrice,
      stopLoss,
      takeProfit,
      riskReward,
      reason: mtfValidation?.conflictReason || 'Unified MTF Validation Gatekeeper detected timeframe conflict.',
    };
  }

  const cachedBacktest = backtestDeploymentGate.getCachedVerdict(consensus.pair, consensus.timeframe);
  const sub60Conviction = (consensus.overallConfidence ?? 0) < 60 || grade === 'D' || grade === 'E';
  const invalidSingleTargetGeometry =
    lockedEntryPrice <= 0 ||
    stopLoss <= 0 ||
    takeProfit <= 0 ||
    riskReward < 3.0 ||
    (direction === 'BUY' ? !(stopLoss < lockedEntryPrice && takeProfit > lockedEntryPrice) : direction === 'SELL' ? !(stopLoss > lockedEntryPrice && takeProfit < lockedEntryPrice) : true);

  if (
    direction === 'HOLD' ||
    sub60Conviction ||
    invalidSingleTargetGeometry ||
    !sig?.authorized ||
    consensus.chiefReviewerAudit?.status === 'VETOED' ||
    cachedBacktest?.quarantined
  ) {
    return {
      eligible: false,
      shouldNotifyWhatsApp: false,
      shouldExecuteOrder: false,
      gradeMatched,
      mtfAuthorized: true,
      signalKey,
      direction,
      grade,
      lockedEntryPrice,
      stopLoss,
      takeProfit,
      riskReward,
      reason: cachedBacktest?.quarantined
        ? `Quarantined by Backtest Deployment Gate: ${cachedBacktest.reason}`
        : sub60Conviction
        ? `Blocked by >=60% Win-Rate Gate (Conviction ${consensus.overallConfidence}%, Grade ${grade}).`
        : invalidSingleTargetGeometry
        ? 'Blocked: Requires Order Flow exact single-price entry with valid >=1:3.0 single target & SL geometry.'
        : 'Swarm verdict is HOLD or blocked by risk/gatekeeper audit.',
    };
  }

  if (!gradeMatched) {
    return {
      eligible: false,
      shouldNotifyWhatsApp: false,
      shouldExecuteOrder: false,
      gradeMatched: false,
      mtfAuthorized: true,
      signalKey,
      direction,
      grade,
      lockedEntryPrice,
      stopLoss,
      takeProfit,
      riskReward,
      reason: `Setup Grade ${grade} filtered out by active Module 25 tier filter (${config.gradeFilter}).`,
    };
  }

  const isExecMode = config.operationMode === 'NOTIFICATION_AND_EXECUTION';
  const shouldNotifyWhatsApp =
    config.whatsapp.enabled &&
    (isExecMode ? config.whatsapp.notifyOnExecutedTrades : config.whatsapp.notifyOnNotificationOnly);

  const canOpenTrade =
    isExecMode &&
    !hasOpenPositionForSymbol &&
    openPositionCount < Math.max(1, config.maxConcurrentPositions || 5);

  return {
    eligible: true,
    shouldNotifyWhatsApp,
    shouldExecuteOrder: canOpenTrade,
    gradeMatched: true,
    mtfAuthorized: true,
    signalKey,
    direction,
    grade,
    lockedEntryPrice,
    stopLoss,
    takeProfit,
    riskReward,
    reason: canOpenTrade
      ? `FULL AUTOPILOT VALIDATED (${grade}): Price-locked ${direction} @ ${lockedEntryPrice} + WhatsApp + MT5 replication.`
      : isExecMode
      ? `Validated ${grade} setup (position already active or max concurrent cap reached); notification eligible.`
      : `NOTIFICATION ONLY MODE (${grade}): Real-time WhatsApp alert to ${config.whatsapp.recipientPhone} without order dispatch.`,
  };
}
