#!/usr/bin/env node
/**
 * Automated Hygiene Gate for PatronWall.
 * Scans all git-tracked files for prohibited tokens, em dashes, unsafe DOM sinks,
 * external CDN URLs, and verifies zero external npm dependencies.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const EM_DASH = String.fromCharCode(0x2014);

// Construct banned tokens dynamically so this file contains zero literal matches.
const BANNED_TOKENS = [
  ['f', '-', 'l', 'a', 'b', '-', 'j', 'd'].join(''),
  ['f', '-', 'l', 'a', 'b'].join(''),
  ['s', 'u', 'p', 'e', 'r', 's', 'w'].join(''),
  ['/', 'U', 's', 'e', 'r', 's', '/'].join(''),
  ['p', '2', 'p'].join(''),
  ['c', 'r', 'o', 'w', 'd', 'f', 'u', 'n', 'd', 'i', 'n', 'g'].join(''),
  ['i', 'n', 'v', 'e', 's', 't', 'm', 'e', 'n', 't'].join(''),
  ['e', 'q', 'u', 'i', 't', 'y'].join(''),
  ['r', 'e', 'v', 'e', 'n', 'u', 'e', ' ', 's', 'h', 'a', 'r', 'e'].join(''),
  ['r', 'o', 'i'].join(''),
  ['r', 'a', 'f', 'f', 'l', 'e'].join(''),
  ['g', 'i', 'v', 'e', 'a', 'w', 'a', 'y'].join(''),
  ['l', 'o', 't', 't', 'e', 'r', 'y'].join(''),
  ['a', 'u', 't', 'o', '-', 'b', 'i', 'l', 'l', 'i', 'n', 'g'].join(''),
];

const UNSAFE_DOM_SINKS = [
  ['i', 'n', 'n', 'e', 'r', 'H', 'T', 'M', 'L'].join(''),
  ['o', 'u', 't', 'e', 'r', 'H', 'T', 'M', 'L'].join(''),
  ['d', 'o', 'c', 'u', 'm', 'e', 'n', 't', '.', 'w', 'r', 'i', 't', 'e'].join(''),
];

const EXTERNAL_CDNS = [
  ['c', 'd', 'n', '.', 't', 'a', 'i', 'l', 'w', 'i', 'n', 'd', 'c', 's', 's'].join(''),
  ['f', 'o', 'n', 't', 's', '.', 'g', 'o', 'o', 'g', 'l', 'e', 'a', 'p', 'i', 's'].join(''),
  ['u', 'n', 'p', 'k', 'g', '.', 'c', 'o', 'm'].join(''),
  ['j', 's', 'd', 'e', 'l', 'i', 'v', 'r', '.', 'n', 'e', 't'].join(''),
];

function listTrackedFiles() {
  const out = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' });
  return out.split('\0').filter(Boolean);
}

function findLineNumber(text, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function isUiOrExportFile(relPath) {
  return relPath.startsWith('public/') || relPath.startsWith('src/export/');
}

function run() {
  const files = listTrackedFiles();
  const violations = [];

  for (const relPath of files) {
    const absPath = path.join(ROOT, relPath);
    if (!existsSync(absPath)) continue;

    let raw;
    try {
      raw = readFileSync(absPath, 'utf8');
    } catch {
      continue;
    }

    // 1. Em dash check
    const emIdx = raw.indexOf(EM_DASH);
    if (emIdx !== -1) {
      violations.push({
        file: relPath,
        line: findLineNumber(raw, emIdx),
        rule: 'NO_EM_DASH',
        detail: 'Found prohibited U+2014 em dash character',
      });
    }

    // 2. Banned tokens (case-insensitive)
    const lower = raw.toLowerCase();
    for (const token of BANNED_TOKENS) {
      const idx = lower.indexOf(token.toLowerCase());
      if (idx !== -1) {
        violations.push({
          file: relPath,
          line: findLineNumber(raw, idx),
          rule: 'BANNED_TOKEN',
          detail: `Found prohibited token (length ${token.length})`,
        });
      }
    }

    // 3. External CDN URLs
    for (const cdn of EXTERNAL_CDNS) {
      const idx = lower.indexOf(cdn.toLowerCase());
      if (idx !== -1) {
        violations.push({
          file: relPath,
          line: findLineNumber(raw, idx),
          rule: 'NO_EXTERNAL_CDN',
          detail: `Found prohibited external CDN reference`,
        });
      }
    }

    // 4. Client-side unsafe DOM sinks
    if (isUiOrExportFile(relPath)) {
      for (const sink of UNSAFE_DOM_SINKS) {
        const idx = raw.indexOf(sink);
        if (idx !== -1) {
          violations.push({
            file: relPath,
            line: findLineNumber(raw, idx),
            rule: 'NO_UNSAFE_DOM_SINK',
            detail: 'Found unsafe client-side DOM sink in UI or export file',
          });
        }
      }
    }
  }

  // 5. Verify package.json has zero external dependencies
  const pkgPath = path.join(ROOT, 'package.json');
  if (existsSync(pkgPath)) {
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
    const depCount = Object.keys(pkg.dependencies || {}).length;
    const devDepCount = Object.keys(pkg.devDependencies || {}).length;
    if (depCount > 0 || devDepCount > 0) {
      violations.push({
        file: 'package.json',
        line: 1,
        rule: 'ZERO_NPM_DEPS',
        detail: `Expected 0 dependencies and 0 devDependencies, found ${depCount}/${devDepCount}`,
      });
    }
  }

  if (violations.length > 0) {
    console.error(`HYGIENE GATE FAILED: ${violations.length} violation(s) found across ${files.length} tracked files.`);
    for (const v of violations) {
      console.error(`  [${v.rule}] ${v.file}:${v.line} - ${v.detail}`);
    }
    process.exit(1);
  }

  console.log(`HYGIENE GATE PASSED: 0 violations across ${files.length} git-tracked files.`);
}

run();
