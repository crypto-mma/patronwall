#!/usr/bin/env node
/**
 * PatronWall v2 Unattended Submission Gate (`make submit-check`).
 * Zero external dependencies (Node.js 22 built-ins only).
 *
 * Verifies:
 *   1. submission.yaml schema & Pi Next Developer Console contract
 *   2. Logged-out HTTP 200 reachability (GitHub, Render preview/health/legal, GHCR multi-arch manifest)
 *   3. Zero leakage & zero forbidden strings across all tracked files
 *   4. README.md <-> bench/results.json exact numeric parity & zero hypothesis markers
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const PKG_VERSION = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const EM_DASH = String.fromCharCode(0x2014);
const HYPOTHESIS_TAG = '\u0028\uac00\uc124\u0029';

// Dynamic forbidden patterns so this verifier never triggers itself or lint-hygiene.
const FORBIDDEN_SUBSTRINGS = [
  { label: 'org-handle-full', value: ['f', '-', 'l', 'a', 'b', '-', 'j', 'd'].join('') },
  { label: 'org-handle', value: ['f', '-', 'l', 'a', 'b'].join('') },
  { label: 'local-user', value: ['s', 'u', 'p', 'e', 'r', 's', 'w'].join('') },
  { label: 'local-home-path', value: ['/', 'U', 's', 'e', 'r', 's', '/'].join('') },
  { label: 'disallowed-fund-term', value: ['c', 'r', 'o', 'w', 'd', 'f', 'u', 'n', 'd', 'i', 'n', 'g'].join('') },
  { label: 'disallowed-chance-term', value: ['r', 'a', 'f', 'f', 'l', 'e'].join('') },
  { label: 'disallowed-chance-term-2', value: ['l', 'o', 't', 't', 'e', 'r', 'y'].join('') },
  { label: 'disallowed-chance-term-3', value: ['g', 'i', 'v', 'e', 'a', 'w', 'a', 'y'].join('') },
  { label: 'disallowed-fin-term-1', value: ['i', 'n', 'v', 'e', 's', 't', 'm', 'e', 'n', 't'].join('') },
  { label: 'disallowed-fin-term-2', value: ['e', 'q', 'u', 'i', 't', 'y'].join('') },
  { label: 'disallowed-fin-term-3', value: ['r', 'e', 'v', 'e', 'n', 'u', 'e', ' ', 's', 'h', 'a', 'r', 'e'].join('') },
  { label: 'disallowed-bill-term', value: ['a', 'u', 't', 'o', '-', 'b', 'i', 'l', 'l', 'i', 'n', 'g'].join('') },
];

const FORBIDDEN_WORD_REGEXES = [
  { label: 'disallowed-net-term', regex: new RegExp(`\\b${['p', '2', 'p'].join('')}\\b`, 'i') },
];

function parseYamlScalar(rawVal) {
  const val = rawVal.trim();
  if (val === '' || val === 'null' || val === '~') return null;
  if (val === 'true') return true;
  if (val === 'false') return false;
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    return val.slice(1, -1);
  }
  if (/^-?\d+(\.\d+)?$/.test(val)) {
    return Number(val);
  }
  return val;
}

function stripInlineComment(line) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === '#' && !inSingle && !inDouble && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

/**
 * Minimal zero-dependency YAML parser for nested mappings and string/scalar lists.
 */
function parseSimpleYaml(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const root = {};
  const stack = [{ indent: -1, container: root }];

  for (let idx = 0; idx < lines.length; idx += 1) {
    const cleaned = stripInlineComment(lines[idx]);
    if (!cleaned.trim()) continue;

    const indent = cleaned.match(/^ */)[0].length;
    const content = cleaned.trim();

    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) {
      stack.pop();
    }
    const parent = stack[stack.length - 1].container;

    if (content.startsWith('- ')) {
      if (!Array.isArray(parent)) {
        throw new Error(`YAML syntax error at line ${idx + 1}: unexpected list item`);
      }
      parent.push(parseYamlScalar(content.slice(2)));
      continue;
    }

    const colon = content.indexOf(':');
    if (colon === -1) {
      throw new Error(`YAML syntax error at line ${idx + 1}: missing colon`);
    }
    const key = content.slice(0, colon).trim();
    const rest = content.slice(colon + 1).trim();

    if (rest === '') {
      // Peek next non-empty line to decide between array and nested object
      let nextContainer = {};
      for (let j = idx + 1; j < lines.length; j += 1) {
        const nextClean = stripInlineComment(lines[j]);
        if (!nextClean.trim()) continue;
        if (nextClean.trim().startsWith('- ')) {
          nextContainer = [];
        }
        break;
      }
      parent[key] = nextContainer;
      stack.push({ indent, container: nextContainer });
    } else {
      parent[key] = parseYamlScalar(rest);
    }
  }

  return root;
}

function findLineNumber(text, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function formatWithCommas(num) {
  return Number(num).toLocaleString('en-US');
}

async function fetchWithRetry(url, options = {}, { retries = 3, timeoutMs = 20000 } = {}) {
  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        redirect: 'follow',
        credentials: 'omit',
        ...options,
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.status >= 500 && attempt < retries) {
        await new Promise((r) => setTimeout(r, attempt * 1500));
        continue;
      }
      return res;
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, attempt * 1500));
      }
    }
  }
  throw lastErr;
}

function check1SubmissionYaml() {
  const errors = [];
  const yamlPath = path.join(ROOT, 'submission.yaml');
  if (!existsSync(yamlPath)) {
    return { ok: false, errors: ['submission.yaml not found'], data: null };
  }

  let data;
  try {
    data = parseSimpleYaml(readFileSync(yamlPath, 'utf8'));
  } catch (err) {
    return { ok: false, errors: [`Failed to parse submission.yaml: ${err.message}`], data: null };
  }

  const requiredExact = [
    ['solohost_app_id', 'jdaiaiaiai/patronwall'],
    ['app_name', 'PatronWall'],
    ['public_repo', 'https://github.com/crypto-mma/patronwall'],
    ['live_preview', 'https://patronwall-preview.onrender.com'],
    ['ghcr_image', `ghcr.io/crypto-mma/patronwall:v${PKG_VERSION}`],
    ['version', PKG_VERSION],
  ];

  for (const [field, expected] of requiredExact) {
    if (data[field] !== expected) {
      errors.push(`${field}: expected "${expected}", got "${String(data[field])}"`);
    }
  }

  for (const field of ['version', 'privacy_url', 'terms_url']) {
    if (typeof data[field] !== 'string' || !data[field].trim()) {
      errors.push(`${field}: must be a non-empty string`);
    }
  }

  for (const urlField of ['public_repo', 'live_preview', 'privacy_url', 'terms_url']) {
    if (typeof data[urlField] === 'string' && !data[urlField].startsWith('https://')) {
      errors.push(`${urlField}: must start with https://`);
    }
  }

  const dv = data.demo_video;
  if (!dv || typeof dv !== 'object') {
    errors.push('demo_video: missing section');
  } else {
    if (typeof dv.max_duration_seconds !== 'number' || dv.max_duration_seconds <= 0 || dv.max_duration_seconds > 180) {
      errors.push(`demo_video.max_duration_seconds: expected number in (0, 180], got ${String(dv.max_duration_seconds)}`);
    }
    if (dv.measured_duration_seconds !== undefined && dv.measured_duration_seconds !== null && dv.measured_duration_seconds !== '') {
      if (typeof dv.measured_duration_seconds !== 'number' || dv.measured_duration_seconds <= 0 || dv.measured_duration_seconds > 180) {
        errors.push(`demo_video.measured_duration_seconds: expected number in (0, 180], got ${String(dv.measured_duration_seconds)}`);
      }
    }
  }

  const summary = errors.length === 0
    ? `solohost_app_id=${data.solohost_app_id}, version=${data.version}, demo_video=${dv.measured_duration_seconds}s/${dv.max_duration_seconds}s`
    : errors.join('; ');
  return { ok: errors.length === 0, errors, data, summary };
}

async function check2HttpReachability(sub) {
  const errors = [];
  const notes = [];
  if (!sub) {
    return { ok: false, errors: ['Skipped HTTP checks because submission.yaml failed to load'], notes };
  }

  const liveBase = String(sub.live_preview || '').replace(/\/+$/, '');
  const urls = [
    ['GitHub Repo', sub.public_repo],
    ['Live Preview', liveBase],
    ['Preview Health', `${liveBase}/healthz`],
    ['Privacy URL', sub.privacy_url],
    ['Terms URL', sub.terms_url],
  ];

  const videoUrl = sub.demo_video && typeof sub.demo_video.url === 'string' ? sub.demo_video.url.trim() : '';
  if (videoUrl) {
    urls.push(['Demo Video URL', videoUrl]);
  }

  for (const [label, url] of urls) {
    try {
      const res = await fetchWithRetry(url, {
        method: 'GET',
        headers: { 'User-Agent': 'PatronWall-SubmitCheck/1.0' },
      });
      if (res.status !== 200) {
        errors.push(`${label} (${url}) returned HTTP ${res.status}`);
      } else {
        notes.push(`${label}: HTTP 200`);
      }
      // Drain body cleanly
      await res.arrayBuffer();
    } catch (err) {
      errors.push(`${label} (${url}) failed: ${err.message}`);
    }
  }

  // Anonymous GHCR token + multi-arch manifest index verification
  const ghcrImage = String(sub.ghcr_image || '');
  const ghcrMatch = ghcrImage.match(/^ghcr\.io\/([^:]+):(.+)$/);
  if (!ghcrMatch) {
    errors.push(`ghcr_image "${ghcrImage}" does not match ghcr.io/<repo>:<tag>`);
  } else {
    const [, repo, tag] = ghcrMatch;
    try {
      const tokenUrl = `https://ghcr.io/token?service=registry.ghcr.io&scope=repository:${repo}:pull`;
      const tokRes = await fetchWithRetry(tokenUrl, { method: 'GET' });
      if (tokRes.status !== 200) {
        errors.push(`GHCR anonymous token returned HTTP ${tokRes.status}`);
      } else {
        const tokJson = await tokRes.json();
        const token = tokJson.token;
        if (!token) {
          errors.push('GHCR anonymous token response missing token field');
        } else {
          const manifestUrl = `https://ghcr.io/v2/${repo}/manifests/${tag}`;
          const manRes = await fetchWithRetry(manifestUrl, {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: [
                'application/vnd.oci.image.index.v1+json',
                'application/vnd.docker.distribution.manifest.list.v2+json',
                'application/vnd.oci.image.manifest.v1+json',
              ].join(', '),
            },
          });
          if (manRes.status !== 200) {
            errors.push(`GHCR manifest (${manifestUrl}) returned HTTP ${manRes.status}`);
          } else {
            const manifest = await manRes.json();
            const entries = Array.isArray(manifest.manifests) ? manifest.manifests : [];
            const platforms = new Set(
              entries
                .map((m) => (m.platform && m.platform.os && m.platform.architecture
                  ? `${m.platform.os}/${m.platform.architecture}`
                  : null))
                .filter(Boolean),
            );
            const requiredPlatforms = ['linux/amd64', 'linux/arm64'];
            const missing = requiredPlatforms.filter((p) => !platforms.has(p));
            if (missing.length > 0) {
              errors.push(`GHCR manifest missing required platform(s): ${missing.join(', ')} (found: ${[...platforms].join(', ')})`);
            } else {
              notes.push(`GHCR ${repo}:${tag}: HTTP 200 (${requiredPlatforms.join(' + ')})`);
            }
          }
        }
      }
    } catch (err) {
      errors.push(`GHCR check failed: ${err.message}`);
    }
  }

  return { ok: errors.length === 0, errors, notes };
}

function listFilesToScan() {
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
  const set = new Set(tracked);
  for (const extra of ['submission.yaml', 'scripts/submit-check.mjs', 'Makefile']) {
    if (existsSync(path.join(ROOT, extra))) {
      set.add(extra);
    }
  }
  return [...set].sort();
}

function isBinaryBuffer(buf) {
  const len = Math.min(buf.length, 4096);
  for (let i = 0; i < len; i += 1) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function check3LeakageAndForbiddenStrings() {
  const files = listFilesToScan();
  const errors = [];

  for (const relPath of files) {
    const absPath = path.join(ROOT, relPath);
    if (!existsSync(absPath)) continue;
    const buf = readFileSync(absPath);
    if (isBinaryBuffer(buf)) continue;
    const raw = buf.toString('utf8');

    const emIdx = raw.indexOf(EM_DASH);
    if (emIdx !== -1) {
      errors.push(`${relPath}:${findLineNumber(raw, emIdx)} contains prohibited U+2014 character`);
    }

    const lower = raw.toLowerCase();
    for (const item of FORBIDDEN_SUBSTRINGS) {
      const idx = lower.indexOf(item.value.toLowerCase());
      if (idx !== -1) {
        errors.push(`${relPath}:${findLineNumber(raw, idx)} matched forbidden pattern [${item.label}]`);
      }
    }

    for (const item of FORBIDDEN_WORD_REGEXES) {
      const m = item.regex.exec(raw);
      if (m) {
        errors.push(`${relPath}:${findLineNumber(raw, m.index)} matched forbidden word [${item.label}]`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    summary: `0 forbidden matches across ${files.length} scanned files`,
  };
}

function check4ReadmeBenchParity() {
  const errors = [];
  const benchPath = path.join(ROOT, 'bench/results.json');
  const readmePath = path.join(ROOT, 'README.md');

  if (!existsSync(benchPath)) {
    return { ok: false, errors: ['bench/results.json not found'] };
  }
  if (!existsSync(readmePath)) {
    return { ok: false, errors: ['README.md not found'] };
  }

  const bench = JSON.parse(readFileSync(benchPath, 'utf8'));
  const readme = readFileSync(readmePath, 'utf8');

  const partA = bench.partA_liveMainnetSse || {};
  const partB = bench.partB_liveMainnetCensus || {};
  const partC = bench.partC_simulated150EventHarness || {};
  const partD = bench.partD_testSuite || {};
  const obs = partC.observed || {};
  const lat = partC.sseLatencyMs || {};

  const expectedTokens = [
    ['Part A elapsedMs', `${partA.elapsedMs}ms`],
    ['Part A joinedRatio', `${partA.joinedTransactionObjects}/${partA.eventsCaptured}`],
    ['Part A ledger', `${Array.isArray(partA.sampleLedgers) ? partA.sampleLedgers[0] : ''}`],
    ['Part B sampleSize', formatWithCommas(partB.sampleSize)],
    ['Part B ledgerRange', `${partB.startLedger}..${partB.endLedger}`],
    ['Part B nativePaymentCount', `${partB.nativePaymentCount}`],
    ['Part B createAccountCount', `${partB.createAccountCount}`],
    ['Part B dustCount', `${partB.dustLe0001PiCount}`],
    ['Part B dustPercent', `${partB.dustLe0001PiPercent}%`],
    ['Part B exact0003140PiCount', `${partB.exact0003140PiCount}`],
    ['Part B phishingUrlMemoPercent', `${partB.phishingUrlMemoPercent}%`],
    ['Part B noMemoCount', `${partB.noMemoCount}`],
    ['Part B noMemoPercent', `${partB.noMemoPercent}%`],
    ['Part B nonEmptyMemoCount', `${partB.nonEmptyMemoCount}`],
    ['Part B nonEmptyMemoPercent', `${partB.nonEmptyMemoPercent}%`],
    ['Part C falseExposure', `${obs.falseBroadcastExposureCount} / ${partC.totalEvents}`],
    ['Part C expectedStroops', formatWithCommas(obs.expectedStroops)],
    ['Part C latencySamples', `${lat.samples}`],
    ['Part C p50', `${lat.p50}ms`],
    ['Part C p95', `${lat.p95}ms`],
    ['Part C max', `${lat.max}ms`],
    ['Part D tests', `${partD.pass}/${partD.tests}`],
  ];

  for (const [label, token] of expectedTokens) {
    if (!token || !readme.includes(token)) {
      errors.push(`README.md missing bench/results.json value for ${label} ("${token}")`);
    }
  }

  if (obs.falseBroadcastExposureCount !== 0 || partC.passed !== true || obs.exactBigIntLedgerMatch !== true) {
    errors.push('bench/results.json Part C did not pass zero-leakage / exact BigInt assertions');
  }
  if (partD.passed !== true || partD.fail !== 0 || partD.pass !== partD.tests) {
    errors.push(`bench/results.json Part D test suite did not fully pass (${partD.pass}/${partD.tests})`);
  }
  if (bench.releaseVersion !== PKG_VERSION) {
    errors.push(`bench/results.json releaseVersion ${bench.releaseVersion} != package.json ${PKG_VERSION}`);
  }

  // submission.yaml benchmark block must mirror bench/results.json exactly.
  const yamlPath = path.join(ROOT, 'submission.yaml');
  const sub = existsSync(yamlPath) ? parseSimpleYaml(readFileSync(yamlPath, 'utf8')) : {};
  const sb = sub.benchmark || {};
  const yamlPairs = [
    ['sse_latency_samples', lat.samples],
    ['sse_latency_p50_ms', lat.p50],
    ['sse_latency_p95_ms', lat.p95],
    ['sse_latency_max_ms', lat.max],
    ['false_broadcast_exposures', obs.falseBroadcastExposureCount],
    ['harness_events', partC.totalEvents],
    ['exact_bigint_stroops', obs.expectedStroops],
    ['census_sample_size', partB.sampleSize],
    ['census_dust_percent', partB.dustLe0001PiPercent],
    ['census_phishing_url_memo_percent', partB.phishingUrlMemoPercent],
    ['tests_passed', partD.pass],
    ['tests_total', partD.tests],
    ['measured_at_utc', bench.completedAtUtc],
  ];
  for (const [key, expected] of yamlPairs) {
    if (String(sb[key]) !== String(expected)) {
      errors.push(`submission.yaml benchmark.${key}=${String(sb[key])} != bench/results.json ${String(expected)}`);
    }
  }

  // Verify 0 occurrences of hypothesis tag across README.md and all tracked Markdown/YAML files
  const docFiles = listFilesToScan().filter((f) => /\.(md|ya?ml)$/i.test(f));
  let hypothesisHits = 0;
  for (const relPath of docFiles) {
    const absPath = path.join(ROOT, relPath);
    if (!existsSync(absPath)) continue;
    const raw = readFileSync(absPath, 'utf8');
    const idx = raw.indexOf(HYPOTHESIS_TAG);
    if (idx !== -1) {
      hypothesisHits += 1;
      errors.push(`${relPath}:${findLineNumber(raw, idx)} contains prohibited hypothesis marker`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    summary: `${expectedTokens.length}/${expectedTokens.length} bench/results.json metrics matched in README.md, ${yamlPairs.length}/${yamlPairs.length} in submission.yaml; ${hypothesisHits} hypothesis markers across ${docFiles.length} md/yaml files`,
  };
}

async function main() {
  console.log('PatronWall Submission Gate (4 Checks)');
  console.log('-------------------------------------');

  const r1 = check1SubmissionYaml();
  console.log(`[${r1.ok ? 'PASS' : 'FAIL'}] Check 1 (submission.yaml schema): ${r1.ok ? r1.summary : r1.errors.join(' | ')}`);

  const r2 = await check2HttpReachability(r1.data);
  console.log(`[${r2.ok ? 'PASS' : 'FAIL'}] Check 2 (Logged-out HTTP 200 + GHCR): ${r2.ok ? r2.notes.join('; ') : r2.errors.join(' | ')}`);

  const r3 = check3LeakageAndForbiddenStrings();
  console.log(`[${r3.ok ? 'PASS' : 'FAIL'}] Check 3 (Leakage & forbidden strings): ${r3.ok ? r3.summary : r3.errors.join(' | ')}`);

  const r4 = check4ReadmeBenchParity();
  console.log(`[${r4.ok ? 'PASS' : 'FAIL'}] Check 4 (README <-> bench/results.json parity): ${r4.ok ? r4.summary : r4.errors.join(' | ')}`);

  const allOk = r1.ok && r2.ok && r3.ok && r4.ok;
  console.log('-------------------------------------');
  if (!allOk) {
    console.error('SUBMIT-CHECK FAILED.');
    process.exit(1);
  }
  console.log('SUBMIT-CHECK PASSED: All 4 checks green.');
}

main().catch((err) => {
  console.error(`SUBMIT-CHECK ERROR: ${err.message}`);
  process.exit(1);
});
