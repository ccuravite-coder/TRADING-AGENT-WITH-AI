/**
 * lib/knowledge/pruningPolicy.ts
 * Centralized Aggressive Knowledge Base Pruning Policy.
 *
 * Permanently removes historical rules exhibiting frequent stop-losses, high drawdown streaks,
 * weak profit expectancy (<2.30), sub-80% hit rates, sub-3:1 R:R schemas, or invalid execution criteria.
 */

import type { KnowledgeRule } from '../types';

export interface PrunedKnowledgeRuleRecord {
  id: string;
  ruleName: string;
  category: KnowledgeRule['category'];
  subcategory: string;
  expectedWinRate: number;
  profitFactor: number;
  maxDrawdownPercent: number;
  minimumRiskRewardRatio: number;
  pruneReason: string;
  prunedAt: string;
}

export function evaluateRuleHealthForPruning(
  rule: KnowledgeRule,
  flaggedStopLossIds?: Set<string>
): { prune: boolean; reason?: string } {
  if (flaggedStopLossIds?.has(rule.id)) {
    return {
      prune: true,
      reason: 'Frequent Stop-Loss Streak: Self-healing failure audit exceeded allowed stop-loss tolerance.',
    };
  }

  const minRr = rule.dynamicTargetLogic?.minimumRiskRewardRatio ?? 0;
  if (minRr < 3.0) {
    return {
      prune: true,
      reason: `Invalid Risk-Reward (${minRr.toFixed(2)}:1 < 3.00:1 minimum institutional requirement).`,
    };
  }

  if (
    !rule.invalidationCriteria?.trim() ||
    !rule.structuralInvalidation?.invalidationPriceFormula?.trim()
  ) {
    return {
      prune: true,
      reason: 'Invalid Execution Criteria: Missing deterministic structural invalidation price formula.',
    };
  }

  if (rule.expectedWinRate < 80.0) {
    return {
      prune: true,
      reason: `High Stop-Loss Frequency: Expected win rate ${rule.expectedWinRate}% below 80.0% retention gate.`,
    };
  }

  const pf = rule.profitFactor ?? 0;
  if (pf < 2.30) {
    return {
      prune: true,
      reason: `Weak Expectancy: Profit factor ${pf.toFixed(2)} below 2.30 retention floor.`,
    };
  }

  const dd = rule.maxDrawdownPercent ?? 99;
  const maxAllowedDd = rule.category === 'CANDLESTICK_PATTERN' ? 5.85 : 4.40;
  if (dd > maxAllowedDd) {
    return {
      prune: true,
      reason: `Excessive Drawdown: Historical DD ${dd.toFixed(2)}% exceeds ${maxAllowedDd.toFixed(2)}% cap.`,
    };
  }

  return { prune: false };
}

export function partitionHealthyKnowledgeRules(
  rules: KnowledgeRule[],
  flaggedStopLossIds?: Set<string>
): { retained: KnowledgeRule[]; pruned: PrunedKnowledgeRuleRecord[] } {
  const retained: KnowledgeRule[] = [];
  const pruned: PrunedKnowledgeRuleRecord[] = [];
  const now = new Date().toISOString();

  for (const rule of rules) {
    const verdict = evaluateRuleHealthForPruning(rule, flaggedStopLossIds);
    if (verdict.prune) {
      pruned.push({
        id: rule.id,
        ruleName: rule.ruleName,
        category: rule.category,
        subcategory: rule.subcategory,
        expectedWinRate: rule.expectedWinRate,
        profitFactor: rule.profitFactor ?? 0,
        maxDrawdownPercent: rule.maxDrawdownPercent ?? 0,
        minimumRiskRewardRatio: rule.dynamicTargetLogic?.minimumRiskRewardRatio ?? 0,
        pruneReason: verdict.reason || 'Failed institutional self-healing pruning check.',
        prunedAt: now,
      });
    } else {
      retained.push(rule);
    }
  }

  return { retained, pruned };
}
