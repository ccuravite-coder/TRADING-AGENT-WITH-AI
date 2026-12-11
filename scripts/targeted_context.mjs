#!/usr/bin/env node
/**
 * Targeted Context Resolver:
 * Reads modified files (`git status --porcelain`, `git diff --name-only HEAD`, or `--files a,b`)
 * and outputs ONLY the matching modular domains and peer files from AGENTS.md so AI workflows
 * never trigger full-repository scans on small edits.
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function getTargetFiles() {
  const filesArgIdx = process.argv.indexOf('--files');
  if (filesArgIdx !== -1 && process.argv[filesArgIdx + 1]) {
    return process.argv[filesArgIdx + 1]
      .split(',')
      .map((s) => s.trim().replace(/\\/g, '/'))
      .filter(Boolean);
  }
  try {
    const raw = execSync('git status --porcelain', { encoding: 'utf8' });
    const modified = raw
      .split(/\r?\n/)
      .map((line) => line.slice(3).trim().replace(/\\/g, '/'))
      .filter(Boolean);
    if (modified.length > 0) return modified;
    const lastCommit = execSync('git diff --name-only HEAD~1..HEAD', { encoding: 'utf8' });
    return lastCommit
      .split(/\r?\n/)
      .map((s) => s.trim().replace(/\\/g, '/'))
      .filter(Boolean);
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
    const files = Array.from(cols[1].matchAll(/`([^`]+)`/g)).map((m) => m[1]);
    const check = cols[2].replace(/`/g, '');
    domains.push({ name, files, check });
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

const targets = getTargetFiles();
const domains = parseAgentsDomains();

if (targets.length === 0) {
  console.log(JSON.stringify({ mode: 'CLEAN_TREE', files: [], domains: [], recommendedChecks: ['npm run typecheck'] }, null, 2));
  process.exit(0);
}

const matchedDomains = domains.filter((d) =>
  targets.some((f) => d.files.some((pat) => matchesPattern(f, pat)))
);

const peerFiles = Array.from(new Set(matchedDomains.flatMap((d) => d.files)));
const checks = Array.from(new Set(matchedDomains.map((d) => d.check)));

console.log(
  JSON.stringify(
    {
      mode: 'TARGETED_SCOPE',
      modifiedFiles: targets,
      matchedDomains: matchedDomains.map((d) => d.name),
      allowedContextFiles: peerFiles,
      recommendedChecks: checks.length > 0 ? checks : ['npm run typecheck'],
    },
    null,
    2
  )
);
