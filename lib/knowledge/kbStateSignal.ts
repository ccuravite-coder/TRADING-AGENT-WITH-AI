/**
 * Lightweight zero-dependency Knowledge Base active-count signal
 * so OrderFlowEngine and downstream modules check live KB presence
 * without introducing circular imports.
 */
let activeKbRuleCount = 0;

export function getActiveKbRuleCount(): number {
  return activeKbRuleCount;
}

export function setActiveKbRuleCount(count: number): void {
  activeKbRuleCount = Math.max(0, Math.floor(count));
}
