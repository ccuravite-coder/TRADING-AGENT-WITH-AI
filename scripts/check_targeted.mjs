#!/usr/bin/env node
/**
 * Targeted Scope Checker: inspects ONLY modified files (git status / git diff)
 * and runs only the relevant checks to avoid scanning or testing unaffected modules.
 */
import { execSync } from 'node:child_process';

function run(cmd) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { stdio: 'inherit' });
}

const filesArgIdx = process.argv.indexOf('--files');
let changed = [];
if (filesArgIdx !== -1 && process.argv[filesArgIdx + 1]) {
  changed = process.argv[filesArgIdx + 1]
    .split(',')
    .map((s) => s.trim().replace(/\\/g, '/'))
    .filter(Boolean);
} else {
  const rawDiff = execSync('git status --porcelain -uall', { encoding: 'utf8' });
  changed = rawDiff
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.slice(3).trim();
      const arrowIdx = trimmed.indexOf(' -> ');
      return (arrowIdx !== -1 ? trimmed.slice(arrowIdx + 4) : trimmed).replace(/\\/g, '/');
    })
    .filter(Boolean);
}

if (changed.length === 0) {
  console.log('No uncommitted file modifications detected. Running lightweight TypeScript check.');
  run('npx tsc --noEmit');
  process.exit(0);
}

console.log(`Changed files (${changed.length}):`);
changed.forEach((f) => console.log(`  - ${f}`));

const touchesKnowledge = changed.some((f) =>
  f.startsWith('lib/knowledge/') ||
  f.startsWith('app/api/knowledge') ||
  f.includes('KnowledgeBaseModal')
);
const touchesIndicatorsOrVision = changed.some((f) =>
  f.startsWith('lib/indicators/') ||
  f.startsWith('app/api/indicator-engine') ||
  f.startsWith('app/api/vision-atlas') ||
  f.startsWith('components/infinity-vision/') ||
  f.includes('VisionStrategiesEngine') ||
  f.includes('VisionAtlasLiveAnalytics') ||
  f.includes('qriStreamWorker')
);
const touchesResearchGemini = changed.some((f) =>
  f.startsWith('lib/research/agents/') ||
  f.includes('ResearchEngineOrchestrator') ||
  f.includes('GeminiBackendClient') ||
  f.startsWith('app/api/research/')
);
const touchesInstitutional = changed.some((f) => f.includes('institutional/') || f.includes('OrderFlow'));
const touchesStrategyPlatform = changed.some((f) =>
  f.startsWith('lib/strategy-platform/') ||
  f.startsWith('lib/db/') ||
  f.startsWith('lib/connectors/') ||
  f.startsWith('app/api/strategy-platform/') ||
  f.includes('StrategyPlatformPanel') ||
  f.includes('VisionStrategiesEngine') ||
  f.includes('ResearchEngineOrchestrator')
);
const touchesCoreRiskOrFeed = changed.some((f) =>
  f.startsWith('lib/governance/') ||
  f.startsWith('lib/ledger/') ||
  f.includes('liveMarketFeed') ||
  f.includes('marketSessionManager') ||
  f.includes('realMarketDataService') ||
  f.includes('orderFlowEngine') ||
  f.includes('liveMarketAnchorConstraintEngine') ||
  f.includes('canonicalMarketStore') ||
  f.includes('ChiefReviewer') ||
  f.includes('RiskManager')
);

run('npx tsc --noEmit');
if (touchesKnowledge) run('npx tsx scripts/test_unified_knowledge_overhaul.ts');
if (touchesStrategyPlatform) run('npx tsx scripts/test_strategy_platform.ts');
if (touchesCoreRiskOrFeed) run('npx tsx scripts/test_system_unification.ts');
if (touchesInstitutional) run('npx tsx scripts/test_institutional_suite.ts');
if ((touchesIndicatorsOrVision || touchesResearchGemini) && !touchesStrategyPlatform) {
  run('npx tsx scripts/test_research_engine.ts');
}

console.log('\nTargeted verification completed.');
