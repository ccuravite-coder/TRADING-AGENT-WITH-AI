#!/usr/bin/env node
/**
 * Targeted Context Resolver (Token-Budgeted & Slice-First):
 * Resolves ONLY modified files (`git status --porcelain`, `--staged`, `--base <ref>`, `--files a,b`,
 * or `--domain <name>`) to their exact modular domain owners and minimal line-slice recommendations
 * so AI assistants never scan the full repository or read whole multi-thousand-line files.
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);

function getArgValue(flag) {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : null;
}

function hasFlag(flag) {
  return args.includes(flag);
}

function isLikelyFilePathOrGlob(token) {
  if (!token) return false;
  if (/^\d+(-\d+)?$/.test(token)) return false;
  if (/^(runtime|maxDuration|dynamic|handleSelectPair|triggerSwarm)$/i.test(token)) return false;
  return token.includes('/') || /\.[a-zA-Z0-9]+$/.test(token) || token.startsWith('.env');
}

function getTargetFiles() {
  const explicitFiles = getArgValue('--files');
  if (explicitFiles) {
    return explicitFiles
      .split(',')
      .map((s) => s.trim().replace(/\\/g, '/'))
      .filter(Boolean);
  }

  try {
    if (hasFlag('--staged')) {
      const staged = execSync('git diff --cached --name-only', { encoding: 'utf8' });
      return staged.split(/\r?\n/).map((s) => s.trim().replace(/\\/g, '/')).filter(Boolean);
    }

    const baseRef = getArgValue('--base');
    if (baseRef) {
      const baseDiff = execSync(`git diff --name-only ${baseRef}..HEAD`, { encoding: 'utf8' });
      return baseDiff.split(/\r?\n/).map((s) => s.trim().replace(/\\/g, '/')).filter(Boolean);
    }

    const raw = execSync('git status --porcelain -uall', { encoding: 'utf8' });
    const modified = raw
      .split(/\r?\n/)
      .map((line) => {
        const trimmed = line.slice(3).trim();
        const arrowIdx = trimmed.indexOf(' -> ');
        return (arrowIdx !== -1 ? trimmed.slice(arrowIdx + 4) : trimmed).replace(/\\/g, '/');
      })
      .filter(Boolean);
    if (modified.length > 0) return modified;

    if (hasFlag('--last-commit')) {
      const lastCommit = execSync('git diff --name-only HEAD~1..HEAD', { encoding: 'utf8' });
      return lastCommit.split(/\r?\n/).map((s) => s.trim().replace(/\\/g, '/')).filter(Boolean);
    }

    return [];
  } catch {
    return [];
  }
}

function parseAgentsDomains() {
  const agentsPath = path.join(process.cwd(), 'AGENTS.md');
  if (!fs.existsSync(agentsPath)) return [];
  const raw = fs.readFileSync(agentsPath, 'utf8');
  const domains = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.startsWith('| **')) continue;
    const cols = line.split('|').map((c) => c.trim()).filter(Boolean);
    if (cols.length < 3) continue;
    const name = cols[0].replace(/\*\*/g, '');
    const tokens = Array.from(cols[1].matchAll(/`([^`]+)`/g)).map((m) => m[1]);
    const files = tokens.filter(isLikelyFilePathOrGlob);
    const sliceHints = tokens.filter((t) => !isLikelyFilePathOrGlob(t));
    const check = cols[2].replace(/`/g, '');
    domains.push({ name, files, sliceHints, check });
  }
  return domains;
}

function matchesPattern(filePath, pattern) {
  const cleanPattern = pattern.replace(/\*$/, '');
  if (pattern.includes('*')) {
    const regex = new RegExp('^' + pattern.replace(/\./g, '\\.').replace(/\*/g, '.*') + '$');
    return regex.test(filePath);
  }
  return filePath === pattern || filePath.startsWith(cleanPattern);
}

function extractDiffSlices(files) {
  const slices = [];
  for (const rel of files) {
    const abs = path.join(process.cwd(), rel);
    const exists = fs.existsSync(abs) && fs.statSync(abs).isFile();
    const totalLines = exists ? fs.readFileSync(abs, 'utf8').split(/\r?\n/).length : 0;

    let hunks = [];
    try {
      const diffOut = execSync(`git diff -U0 -- "${rel}"`, { encoding: 'utf8' });
      for (const m of diffOut.matchAll(/@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/g)) {
        const start = Math.max(1, Number(m[1]) - 20);
        const span = Math.max(1, Number(m[2] ?? '1'));
        const end = Math.min(totalLines || start + span + 20, Number(m[1]) + span + 20);
        hunks.push({ startLine: start, endLine: Math.min(end, start + 119) });
      }
    } catch {
      // ignore untracked or binary files
    }

    if (hunks.length === 0 && totalLines > 0) {
      hunks.push({ startLine: 1, endLine: Math.min(totalLines, 120) });
    } else if (hunks.length > 1) {
      hunks.sort((a, b) => a.startLine - b.startLine);
      const merged = [hunks[0]];
      for (let i = 1; i < hunks.length; i++) {
        const prev = merged[merged.length - 1];
        const cur = hunks[i];
        if (cur.startLine <= prev.endLine + 1) {
          prev.endLine = Math.max(prev.endLine, cur.endLine);
        } else {
          merged.push(cur);
        }
      }
      hunks = merged;
    }

    const sliceLines = hunks.reduce((sum, h) => sum + (h.endLine - h.startLine + 1), 0);
    slices.push({
      file: rel,
      totalLines,
      recommendedSlices: hunks,
      estimatedSliceTokens: sliceLines * 12,
      fullFileTokens: totalLines * 12,
    });
  }
  return slices;
}

const domains = parseAgentsDomains();
const domainQuery = getArgValue('--domain');

if (domainQuery) {
  const matched = domains.filter((d) =>
    d.name.toLowerCase().includes(domainQuery.toLowerCase())
  );
  console.log(
    JSON.stringify(
      {
        mode: 'DOMAIN_SCOPE',
        query: domainQuery,
        matchedDomains: matched,
      },
      null,
      2
    )
  );
  process.exit(0);
}

const targets = getTargetFiles();
if (targets.length === 0) {
  console.log(
    JSON.stringify(
      {
        mode: 'CLEAN_TREE',
        modifiedFiles: [],
        matchedDomains: [],
        allowedContextFiles: [],
        recommendedChecks: ['npm run typecheck'],
        hint: 'Pass --files a,b, --domain <name>, --staged, or --last-commit to target specific modules.',
      },
      null,
      2
    )
  );
  process.exit(0);
}

const matchedDomains = domains.filter((d) =>
  targets.some((f) => d.files.some((pat) => matchesPattern(f, pat)))
);

const peerFiles = Array.from(new Set(matchedDomains.flatMap((d) => d.files)));
const sliceHints = matchedDomains.flatMap((d) =>
  d.sliceHints.map((hint) => ({ domain: d.name, hint }))
);
const checks = Array.from(new Set(matchedDomains.map((d) => d.check)));
const diffSlices = extractDiffSlices(targets);
const totalSliceTokens = diffSlices.reduce((s, item) => s + item.estimatedSliceTokens, 0);
const totalFullFileTokens = diffSlices.reduce((s, item) => s + item.fullFileTokens, 0);

console.log(
  JSON.stringify(
    {
      mode: 'TARGETED_SCOPE',
      modifiedFiles: targets,
      matchedDomains: matchedDomains.map((d) => d.name),
      allowedContextFiles: peerFiles,
      sliceHints,
      diffSlices: hasFlag('--diff-slices') || targets.length <= 20 ? diffSlices : `${diffSlices.length} files (pass --diff-slices to expand)`,
      tokenBudget: {
        estimatedSliceTokens: totalSliceTokens,
        estimatedFullFileTokens: totalFullFileTokens,
        savingsPercent: totalFullFileTokens > 0
          ? Number((((totalFullFileTokens - totalSliceTokens) / totalFullFileTokens) * 100).toFixed(1))
          : 0,
      },
      recommendedChecks: checks.length > 0 ? checks : ['npm run typecheck'],
    },
    null,
    2
  )
);
