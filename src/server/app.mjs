/**
 * PatronWall HTTP + SSE Server (Zero external npm dependencies, Node.js 22 built-ins only).
 *
 * - Embed-safe headers (NO X-Frame-Options: DENY / SAMEORIGIN for SoloHost Desktop iframe compatibility)
 * - Session-isolated Preview Mode via `pw_preview_sid` cookie
 * - Real-time SSE overlay hub (`/api/overlay/stream`) powering OBS Browser Sources and 16:9 Stage Preview
 * - Strict separation between LIVE creator ledger, LIVE MAINNET FIREHOSE (read-only), and SIMULATED TIP STUDIO
 */
import crypto from 'node:crypto';
import http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseBannedWords, serializeRuntimeSettings } from '../config.mjs';
import { shortenAddress, validatePublicKey } from '../crypto/strkey.mjs';
import { detectSecretMaterial } from '../crypto/zero-secret.mjs';
import {
  buildBootstrapEvents,
  buildScenarioEvents,
  lookupSimHandle,
  SCENARIO_CATALOG,
  SIM_CREATOR_ADDRESS,
} from '../domain/scenarios.mjs';
import { evaluatePaymentShield } from '../domain/shield.mjs';
import { buildSupporterWall } from '../domain/streaks.mjs';
import { computeGoalProgress, formatStroopsDisplay, formatStroopsExact, parsePiToStroops } from '../domain/stroops.mjs';
import { escapeHtml, renderSupportersBadgeSvg, renderSupportersHtml } from '../export/static-kit.mjs';
import { CreatorHorizonStream, extractHorizonMeta, MainnetFirehoseStream } from '../horizon/client.mjs';
import { renderQrSvg } from '../qr/svg-qr.mjs';
import { BroadcastAlertQueue } from './alert-queue.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const PUBLIC_DIR = path.resolve(__dirname, '../../public');
const MAX_BODY_BYTES = 64 * 1024;
const SID_COOKIE_NAME = 'pw_preview_sid';
const SVG_CSP = "default-src 'none'; style-src 'unsafe-inline'";
const APP_VERSION = JSON.parse(readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8')).version;
const BENCH_RESULTS_PATH = path.join(ROOT_DIR, 'bench', 'results.json');

/**
 * Summarize bench/results.json for the Studio "Verified Benchmark" card.
 * Values are copied verbatim (no rounding) so the UI keeps exact parity with the committed file.
 */
export function loadBenchSummary(filePath = BENCH_RESULTS_PATH) {
  if (!existsSync(filePath)) return null;
  const raw = JSON.parse(readFileSync(filePath, 'utf8'));
  const partB = raw.partB_liveMainnetCensus || {};
  const partC = raw.partC_simulated150EventHarness || {};
  const partD = raw.partD_testSuite || {};
  const obs = partC.observed || {};
  const lat = partC.sseLatencyMs || {};
  return {
    source: 'bench/results.json',
    releaseVersion: raw.releaseVersion || null,
    completedAtUtc: raw.completedAtUtc,
    sseLatencyMs: { samples: lat.samples, p50: lat.p50, p95: lat.p95, max: lat.max },
    harnessEvents: partC.totalEvents,
    falseBroadcastExposureCount: obs.falseBroadcastExposureCount,
    actualStroops: obs.actualStroops,
    exactBigIntLedgerMatch: obs.exactBigIntLedgerMatch,
    census: {
      sampleSize: partB.sampleSize,
      startLedger: partB.startLedger,
      endLedger: partB.endLedger,
      dustPercent: partB.dustLe0001PiPercent,
      phishingPercent: partB.phishingUrlMemoPercent,
    },
    tests: { pass: partD.pass, total: partD.tests, fail: partD.fail },
  };
}

const STATIC_FILES = new Map([
  ['/', { file: 'index.html', type: 'text/html; charset=utf-8' }],
  ['/index.html', { file: 'index.html', type: 'text/html; charset=utf-8' }],
  ['/styles.css', { file: 'styles.css', type: 'text/css; charset=utf-8' }],
  ['/studio.js', { file: 'studio.js', type: 'application/javascript; charset=utf-8' }],
  ['/live-canvas.js', { file: 'live-canvas.js', type: 'application/javascript; charset=utf-8' }],
  ['/favicon.svg', { file: 'favicon.svg', type: 'image/svg+xml; charset=utf-8' }],
  ['/favicon.ico', { file: 'favicon.svg', type: 'image/svg+xml; charset=utf-8' }],
  ['/overlay/alerts', { file: 'overlays/alerts.html', type: 'text/html; charset=utf-8' }],
  ['/overlay/goal', { file: 'overlays/goal.html', type: 'text/html; charset=utf-8' }],
  ['/overlay/ticker', { file: 'overlays/ticker.html', type: 'text/html; charset=utf-8' }],
  ['/overlays/overlay.css', { file: 'overlays/overlay.css', type: 'text/css; charset=utf-8' }],
  ['/overlays/overlay.js', { file: 'overlays/overlay.js', type: 'application/javascript; charset=utf-8' }],
]);

function parseCookies(cookieHeader) {
  const result = {};
  if (typeof cookieHeader !== 'string') return result;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k) result[k] = v;
  }
  return result;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function baseHeaders(extra = {}) {
  // Intentionally omit X-Frame-Options so Pi Desktop SoloHost can embed the Studio UI cleanly
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...extra,
  };
}

function buildHtmlCsp(publicPreviewReadonly, { allowScripts = true } = {}) {
  const directives = [
    "default-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `script-src ${allowScripts ? "'self'" : "'none'"}`,
    "img-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
  ];
  // Enforce frame-ancestors 'self' only on public readonly previews so Pi Desktop SoloHost can embed cross-origin
  if (publicPreviewReadonly) {
    directives.push("frame-ancestors 'self'");
  }
  return directives.join('; ');
}

function formatInlineMarkdown(escapedLine) {
  return escapedLine
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}

function renderLegalHtmlPage(title, markdownText) {
  const lines = String(markdownText || '').replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let inList = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (inList) {
        blocks.push('</ul>');
        inList = false;
      }
      continue;
    }
    const safe = escapeHtml(line);
    if (line.startsWith('## ')) {
      if (inList) {
        blocks.push('</ul>');
        inList = false;
      }
      blocks.push(`<h2>${formatInlineMarkdown(escapeHtml(line.slice(3)))}</h2>`);
    } else if (line.startsWith('# ')) {
      if (inList) {
        blocks.push('</ul>');
        inList = false;
      }
      blocks.push(`<h1>${formatInlineMarkdown(escapeHtml(line.slice(2)))}</h1>`);
    } else if (line.startsWith('- ')) {
      if (!inList) {
        blocks.push('<ul>');
        inList = true;
      }
      blocks.push(`<li>${formatInlineMarkdown(escapeHtml(line.slice(2)))}</li>`);
    } else {
      if (inList) {
        blocks.push('</ul>');
        inList = false;
      }
      blocks.push(`<p>${formatInlineMarkdown(safe)}</p>`);
    }
  }
  if (inList) blocks.push('</ul>');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)} | PatronWall</title>
  <style>
    :root { --bg: #09090B; --surface: #111114; --border: #27272A; --accent: #EF4444; --text: #FAFAFA; --muted: #A1A1AA; }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--bg); color: var(--text); font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; line-height: 1.65; padding: 32px 16px; }
    .wrap { max-width: 820px; margin: 0 auto; }
    .card { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 28px; }
    h1 { margin: 0 0 12px; font-size: 26px; }
    h2 { margin: 24px 0 8px; font-size: 17px; color: var(--text); }
    p, li { color: #D4D4D8; font-size: 14px; }
    ul { padding-left: 20px; }
    code { background: #18181B; border: 1px solid var(--border); border-radius: 4px; padding: 1px 5px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: var(--text); }
    .nav { display: flex; gap: 16px; margin-bottom: 16px; font-size: 13px; }
    a { color: #FAFAFA; text-decoration: none; border-bottom: 1px solid #3F3F46; padding-bottom: 1px; }
    a:hover { border-bottom-color: var(--accent); color: #FCA5A5; }
  </style>
</head>
<body>
  <div class="wrap">
    <nav class="nav">
      <a href="/">Back to PatronWall Studio</a>
      <a href="/privacy">Privacy Policy</a>
      <a href="/terms">Terms of Service</a>
    </nav>
    <article class="card">
      ${blocks.join('\n      ')}
    </article>
  </div>
</body>
</html>`;
}

function loadLegalDoc(filename, fallbackHeading) {
  const fullPath = path.join(ROOT_DIR, filename);
  if (existsSync(fullPath)) {
    return readFileSync(fullPath, 'utf8');
  }
  return `# ${fallbackHeading}\n\nLegal document unavailable.`;
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(
    statusCode,
    baseHeaders({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Length': Buffer.byteLength(body),
      ...extraHeaders,
    }),
  );
  res.end(body);
}

export function createPatronWallApp({ config, db, fetchImpl = fetch, autoStartStream = true }) {
  const startedAtMs = Date.now();
  const settings = { ...config };

  // Hydrate runtime settings from SQLite, while detecting SoloHost .env changes across restarts
  const persisted = db.getAllSettings();
  const currentEnvSnapshot = {
    CREATOR_ADDRESS: config.creatorAddress || '',
    CAMPAIGN_TITLE: config.campaignTitle,
    GOAL_TARGET_PI: formatStroopsExact(config.goalTargetStroops),
    DUST_QUARANTINE_PI: formatStroopsExact(config.dustQuarantineStroops),
    MIN_ALERT_PI: formatStroopsExact(config.minAlertStroops),
    ALERT_DURATION_MS: String(config.alertDurationMs),
    BANNED_WORDS: config.bannedWords.join(','),
  };
  const currentEnvHash = crypto
    .createHash('sha256')
    .update(JSON.stringify(currentEnvSnapshot))
    .digest('hex');

  let prevEnvSnapshot = null;
  if (persisted.__ENV_SNAPSHOT__) {
    try {
      const parsed = JSON.parse(persisted.__ENV_SNAPSHOT__);
      if (parsed && typeof parsed === 'object') prevEnvSnapshot = parsed;
    } catch {}
  }

  const envChangedFor = (key) =>
    Boolean(prevEnvSnapshot && prevEnvSnapshot[key] !== currentEnvSnapshot[key]);

  if (envChangedFor('CREATOR_ADDRESS')) {
    settings.creatorAddress = config.creatorAddress || '';
    db.setSetting('CREATOR_ADDRESS', settings.creatorAddress);
  } else if (persisted.CREATOR_ADDRESS !== undefined) {
    if (persisted.CREATOR_ADDRESS === '') {
      settings.creatorAddress = '';
    } else {
      const check = validatePublicKey(persisted.CREATOR_ADDRESS);
      if (check.valid) settings.creatorAddress = check.address;
    }
  }

  if (envChangedFor('CAMPAIGN_TITLE')) {
    settings.campaignTitle = config.campaignTitle;
    db.setSetting('CAMPAIGN_TITLE', settings.campaignTitle);
  } else if (persisted.CAMPAIGN_TITLE && !detectSecretMaterial(persisted.CAMPAIGN_TITLE).detected) {
    settings.campaignTitle = persisted.CAMPAIGN_TITLE;
  }

  if (envChangedFor('GOAL_TARGET_PI')) {
    settings.goalTargetStroops = config.goalTargetStroops;
    db.setSetting('GOAL_TARGET_PI', currentEnvSnapshot.GOAL_TARGET_PI);
  } else if (persisted.GOAL_TARGET_PI) {
    try { settings.goalTargetStroops = parsePiToStroops(persisted.GOAL_TARGET_PI); } catch {}
  }

  if (envChangedFor('DUST_QUARANTINE_PI')) {
    settings.dustQuarantineStroops = config.dustQuarantineStroops;
    db.setSetting('DUST_QUARANTINE_PI', currentEnvSnapshot.DUST_QUARANTINE_PI);
  } else if (persisted.DUST_QUARANTINE_PI) {
    try { settings.dustQuarantineStroops = parsePiToStroops(persisted.DUST_QUARANTINE_PI); } catch {}
  }

  if (envChangedFor('MIN_ALERT_PI')) {
    settings.minAlertStroops = config.minAlertStroops;
    db.setSetting('MIN_ALERT_PI', currentEnvSnapshot.MIN_ALERT_PI);
  } else if (persisted.MIN_ALERT_PI) {
    try { settings.minAlertStroops = parsePiToStroops(persisted.MIN_ALERT_PI); } catch {}
  }

  if (envChangedFor('ALERT_DURATION_MS')) {
    settings.alertDurationMs = config.alertDurationMs;
    db.setSetting('ALERT_DURATION_MS', currentEnvSnapshot.ALERT_DURATION_MS);
  } else if (persisted.ALERT_DURATION_MS) {
    const n = Number.parseInt(persisted.ALERT_DURATION_MS, 10);
    if (Number.isFinite(n) && n >= 1000 && n <= 30_000) settings.alertDurationMs = n;
  }

  if (envChangedFor('BANNED_WORDS')) {
    settings.bannedWords = [...config.bannedWords];
    db.setSetting('BANNED_WORDS', currentEnvSnapshot.BANNED_WORDS);
  } else if (persisted.BANNED_WORDS !== undefined && !detectSecretMaterial(persisted.BANNED_WORDS).detected) {
    settings.bannedWords = parseBannedWords(persisted.BANNED_WORDS);
  }

  if (persisted.__ENV_HASH__ !== currentEnvHash || !persisted.__ENV_SNAPSHOT__) {
    db.setSetting('__ENV_SNAPSHOT__', JSON.stringify(currentEnvSnapshot));
    db.setSetting('__ENV_HASH__', currentEnvHash);
  }

  // Per-scope FIFO alert queues ('live' + isolated 'sim:<sid>')
  const queues = new Map();
  const simRunSeq = new Map();
  const sseClients = new Set(); // { res, scope, mode, sid }

  function getOrCreateQueue(scope) {
    let q = queues.get(scope);
    if (!q) {
      q = new BroadcastAlertQueue({
        durationMs: settings.alertDurationMs,
        senderRateLimitMs: scope === 'live' ? settings.senderRateLimitMs : 0,
      });
      q.on('alert', (alert) => {
        broadcastToScope(scope, 'alert', alert);
      });
      q.on('panic', (panicState) => {
        broadcastToScope(scope, 'panic', panicState);
      });
      q.on('state', (queueState) => {
        broadcastToScope(scope, 'queue', queueState);
      });
      queues.set(scope, q);
    }
    return q;
  }

  // Ensure live queue always exists
  getOrCreateQueue('live');

  function sendSseEvent(res, eventName, payload) {
    try {
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
    } catch {
      // Client disconnected
    }
  }

  function broadcastToScope(scope, eventName, payload) {
    for (const client of sseClients) {
      if (client.scope === scope) {
        sendSseEvent(client.res, eventName, payload);
      }
    }
  }

  function broadcastAll(eventName, payload) {
    for (const client of sseClients) {
      sendSseEvent(client.res, eventName, payload);
    }
  }

  function buildScopeState(mode, sid) {
    const normalizedMode = mode === 'sim' ? 'sim' : 'live';
    const scope = normalizedMode === 'sim' ? `sim:${sid}` : 'live';
    const liveCreatorFilter = normalizedMode === 'live' ? settings.creatorAddress || '' : null;
    const queue = getOrCreateQueue(scope);
    const verifiedEvents = db.getVerifiedEvents(normalizedMode, sid, 5000, liveCreatorFilter);
    const wallRaw = buildSupporterWall(verifiedEvents, {
      tierThresholds: settings.tierThresholds,
    });
    const wall = {
      ...wallRaw,
      supporters: wallRaw.supporters.map((s) => ({
        ...s,
        senderHandle: normalizedMode === 'sim' ? lookupSimHandle(s.address) : '',
      })),
    };
    const goal = computeGoalProgress(BigInt(wall.totalRolling30dStroops), settings.goalTargetStroops);
    const shield = db.getShieldSummary(scope);
    const recentEvents = db.getRecentEvents(normalizedMode, sid, 20, liveCreatorFilter).map((row) => ({
      id: row.id,
      txHash: row.tx_hash,
      opId: row.op_id,
      ledger: row.ledger,
      from: row.from_account,
      shortFrom: shortenAddress(row.from_account),
      senderHandle: normalizedMode === 'sim' ? lookupSimHandle(row.from_account) : '',
      amountStroops: row.amount_stroops,
      amountPi: formatStroopsDisplay(BigInt(row.amount_stroops)),
      displayMemo: row.display_memo,
      memoFiltered: Boolean(row.memo_filtered),
      status: row.status,
      alertState: row.alert_state,
      shieldReason: row.shield_reason,
      createdAt: row.created_at,
      explorerUrl: `https://blockexplorer.minepi.com/mainnet/transactions/${encodeURIComponent(row.tx_hash)}`,
    }));

    const activeAddress = normalizedMode === 'sim' ? SIM_CREATOR_ADDRESS : settings.creatorAddress || '';
    const tickerItems = verifiedEvents.slice(0, 12).map((ev) => ({
      txHash: ev.tx_hash,
      shortFrom: shortenAddress(ev.from_account),
      senderHandle: normalizedMode === 'sim' ? lookupSimHandle(ev.from_account) : '',
      amountPi: formatStroopsDisplay(BigInt(ev.amount_stroops)),
      displayMemo: ev.display_memo,
      createdAt: ev.created_at,
    }));

    return {
      mode: normalizedMode,
      scope,
      previewMode: settings.previewMode,
      publicPreviewReadonly: Boolean(settings.publicPreviewReadonly),
      activeAddress,
      shortActiveAddress: activeAddress ? shortenAddress(activeAddress) : '',
      settings: serializeRuntimeSettings(settings),
      campaignTitle: settings.campaignTitle,
      goal,
      wall,
      shield,
      queue: queue.getState(),
      ticker: tickerItems,
      recentEvents,
      horizon: horizonStream.getStatus(),
      firehose: firehoseStream.getSnapshot(),
      scenarios: SCENARIO_CATALOG,
      serverUtc: new Date().toISOString(),
    };
  }

  function ingestPaymentRecord(record, { mode = 'live', sid = null, isBackfill = false } = {}) {
    const scope = mode === 'sim' ? `sim:${sid}` : 'live';
    const targetAddress = mode === 'sim' ? SIM_CREATOR_ADDRESS : settings.creatorAddress;
    const verdict = evaluatePaymentShield(record, {
      creatorAddress: targetAddress,
      dustQuarantineStroops: settings.dustQuarantineStroops,
      minAlertStroops: settings.minAlertStroops,
      bannedWords: settings.bannedWords,
      isBackfill: Boolean(isBackfill || record._forceBackfill),
    });

    if (!verdict.accepted) {
      return { accepted: false, duplicate: false, verdict };
    }

    const meta = extractHorizonMeta(record);
    const dbEvent = {
      txHash: meta.txHash,
      opId: meta.opId,
      pagingToken: meta.pagingToken,
      ledger: meta.ledger,
      fromAccount: record.from,
      toAccount: record.to,
      amountStroops: verdict.amountStroops.toString(),
      displayMemo: verdict.displayMemo,
      rawMemoPreview: verdict.rawMemoPreview || verdict.displayMemo,
      memoFiltered: verdict.memoFiltered,
      memoHash: verdict.memoHash,
      status: verdict.status,
      alertState: verdict.alertState,
      shieldReason: verdict.reason,
      shieldFlags: verdict.shieldFlags,
      hasUrlOrPhishing: verdict.hasUrlOrPhishing,
      hasXss: verdict.hasXss,
      hasBannedWord: verdict.hasBannedWord,
      createdAt: meta.createdAt,
    };

    const insertResult =
      mode === 'sim' ? db.recordSimEvent(sid, dbEvent) : db.recordLiveEvent(dbEvent);

    if (insertResult.duplicate) {
      broadcastToScope(scope, 'snapshot', buildScopeState(mode, sid));
      return { accepted: true, duplicate: true, verdict };
    }

    let queuedPopup = false;
    let rateLimited = false;
    let broadcastLatencyMs = 0;

    if (verdict.shouldEmitAlert) {
      const t0 = performance.now();
      const liveCreatorFilter = mode === 'live' ? settings.creatorAddress || '' : null;
      const wall = buildSupporterWall(db.getVerifiedEvents(mode, sid, 5000, liveCreatorFilter), {
        tierThresholds: settings.tierThresholds,
      });
      const supporter = wall.supporters.find((s) => s.address === record.from);
      const q = getOrCreateQueue(scope);
      const enqueueRes = q.enqueue(
        {
          id: `${meta.txHash}:${meta.opId}`,
          txHash: meta.txHash,
          shortTx: meta.txHash.slice(0, 8).toUpperCase(),
          opId: meta.opId,
          from: record.from,
          shortFrom: shortenAddress(record.from),
          senderHandle: mode === 'sim' ? lookupSimHandle(record.from) : '',
          amountStroops: verdict.amountStroops.toString(),
          amountPi: formatStroopsDisplay(verdict.amountStroops),
          displayMemo: verdict.displayMemo,
          memoFiltered: verdict.memoFiltered,
          tier: supporter?.tier || 'SUPPORTER',
          streakCount: supporter?.streakCount || 1,
          mode,
          createdAt: meta.createdAt,
        },
        { bypassRateLimit: mode === 'sim' },
      );
      broadcastLatencyMs = Number((performance.now() - t0).toFixed(3));
      queuedPopup = enqueueRes.queued;
      rateLimited = enqueueRes.rateLimited;
    }

    broadcastToScope(scope, 'snapshot', buildScopeState(mode, sid));
    return {
      accepted: true,
      duplicate: false,
      queuedPopup,
      rateLimited,
      broadcastLatencyMs,
      verdict,
    };
  }

  // Horizon Creator Stream (live account)
  const horizonStream = new CreatorHorizonStream({
    horizonUrl: settings.horizonUrl,
    db,
    fetchImpl,
    onPayment: (record, { isBackfill }) => {
      ingestPaymentRecord(record, { mode: 'live', isBackfill });
    },
  });

  horizonStream.on('status', (status) => {
    broadcastAll('horizon', status);
  });

  // Read-only Global Mainnet Firehose Stream
  const firehoseStream = new MainnetFirehoseStream({
    horizonUrl: settings.horizonUrl,
    fetchImpl,
    evaluateRecord: (record) =>
      evaluatePaymentShield(record, {
        creatorAddress: '',
        dustQuarantineStroops: settings.dustQuarantineStroops,
        minAlertStroops: settings.minAlertStroops,
        bannedWords: settings.bannedWords,
        isBackfill: false,
      }),
  });

  firehoseStream.on('update', (snapshot) => {
    broadcastAll('firehose', snapshot);
  });

  if (autoStartStream && settings.creatorAddress) {
    horizonStream.start(settings.creatorAddress);
  }

  // Keep SSE connections healthy across proxies & OBS Browser Source
  const heartbeatInterval = setInterval(() => {
    for (const client of sseClients) {
      try {
        client.res.write(': heartbeat\n\n');
      } catch {
        sseClients.delete(client);
      }
    }
  }, 20_000);
  if (typeof heartbeatInterval.unref === 'function') heartbeatInterval.unref();

  function resolveSession(req) {
    const cookies = parseCookies(req.headers.cookie);
    const existing = cookies[SID_COOKIE_NAME];
    if (existing && /^[a-f0-9]{16,64}$/.test(existing)) {
      return { sid: existing, setCookieHeader: null };
    }
    const sid = crypto.randomBytes(16).toString('hex');
    const setCookieHeader = `${SID_COOKIE_NAME}=${sid}; Path=/; HttpOnly; SameSite=Lax`;
    return { sid, setCookieHeader };
  }

  function sendPreviewDisabled(res, cookieHeaders) {
    return sendJson(
      res,
      403,
      {
        ok: false,
        code: 'PREVIEW_MODE_DISABLED',
        error: 'Simulated Tip Studio and Live Mainnet Firehose are disabled when PREVIEW_MODE=false.',
      },
      cookieHeaders,
    );
  }

  const server = http.createServer(async (req, res) => {
    try {
      let url;
      try {
        url = new URL(req.url || '/', 'http://127.0.0.1');
      } catch {
        return sendJson(res, 400, { ok: false, error: 'Malformed request URL' });
      }
      const pathname = url.pathname;
      const { sid, setCookieHeader } = resolveSession(req);
      const cookieHeaders = setCookieHeader ? { 'Set-Cookie': setCookieHeader } : {};

      // 1. Health Check
      if (req.method === 'GET' && pathname === '/healthz') {
        const h = horizonStream.getStatus();
        return sendJson(
          res,
          200,
          {
            ok: true,
            service: 'patronwall',
            version: APP_VERSION,
            previewMode: settings.previewMode,
            publicPreviewReadonly: Boolean(settings.publicPreviewReadonly),
            streamStatus: h.status,
            lastLedger: h.lastLedger,
            lastEventUtc: h.lastEventUtc,
            uptimeSec: Math.floor((Date.now() - startedAtMs) / 1000),
          },
          cookieHeaders,
        );
      }

      // 1b. Legal Pages (/privacy, /terms)
      if (req.method === 'GET' && (pathname === '/privacy' || pathname === '/terms')) {
        const isPrivacy = pathname === '/privacy';
        const md = loadLegalDoc(
          isPrivacy ? 'PRIVACY.md' : 'TERMS.md',
          isPrivacy ? 'PatronWall Privacy Policy' : 'PatronWall Terms of Service',
        );
        const html = renderLegalHtmlPage(
          isPrivacy ? 'Privacy Policy' : 'Terms of Service',
          md,
        );
        res.writeHead(
          200,
          baseHeaders({
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Security-Policy': buildHtmlCsp(settings.publicPreviewReadonly, { allowScripts: true }),
            'Cache-Control': 'no-cache',
            'Content-Length': Buffer.byteLength(html),
            ...cookieHeaders,
          }),
        );
        res.end(html);
        return;
      }

      // 2. Static UI & OBS Overlay Assets
      if (req.method === 'GET' && STATIC_FILES.has(pathname)) {
        const asset = STATIC_FILES.get(pathname);
        const content = readFileSync(path.join(PUBLIC_DIR, asset.file));
        const extra = {
          'Content-Type': asset.type,
          'Cache-Control': 'no-cache',
          'Content-Length': content.length,
          ...cookieHeaders,
        };
        if (asset.type.startsWith('text/html')) {
          extra['Content-Security-Policy'] = buildHtmlCsp(settings.publicPreviewReadonly, { allowScripts: true });
        } else if (asset.type.startsWith('image/svg+xml')) {
          extra['Content-Security-Policy'] = SVG_CSP;
        }
        res.writeHead(200, baseHeaders(extra));
        res.end(content);
        return;
      }

      // 2b. Verified benchmark summary (read-only, from the committed bench/results.json)
      if (req.method === 'GET' && pathname === '/api/bench') {
        let summary = null;
        try {
          summary = loadBenchSummary();
        } catch {
          summary = null;
        }
        if (!summary) {
          return sendJson(res, 404, { ok: false, error: 'bench/results.json not bundled' }, cookieHeaders);
        }
        return sendJson(res, 200, { ok: true, bench: summary }, cookieHeaders);
      }

      // 3. Studio State API
      if (req.method === 'GET' && pathname === '/api/state') {
        const requestedMode = url.searchParams.get('mode') === 'sim' ? 'sim' : 'live';
        if (requestedMode === 'sim' && !settings.previewMode) {
          return sendPreviewDisabled(res, cookieHeaders);
        }
        return sendJson(res, 200, buildScopeState(requestedMode, sid), cookieHeaders);
      }

      // 4. Live SSE Stream for OBS Overlays & 16:9 Stage Preview & Studio UI
      if (req.method === 'GET' && pathname === '/api/overlay/stream') {
        const mode = url.searchParams.get('mode') === 'sim' ? 'sim' : 'live';
        if (mode === 'sim' && !settings.previewMode) {
          return sendPreviewDisabled(res, cookieHeaders);
        }
        const scope = mode === 'sim' ? `sim:${sid}` : 'live';

        res.writeHead(
          200,
          baseHeaders({
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
            ...cookieHeaders,
          }),
        );

        const client = { res, scope, mode, sid };
        sseClients.add(client);

        sendSseEvent(res, 'snapshot', buildScopeState(mode, sid));

        req.on('close', () => {
          sseClients.delete(client);
        });
        return;
      }

      // 5. Pure SVG QR Code for Active Receive Address (56-char G...)
      if (req.method === 'GET' && pathname === '/api/qr.svg') {
        const mode = url.searchParams.get('mode') === 'sim' ? 'sim' : 'live';
        if (mode === 'sim' && !settings.previewMode) {
          return sendPreviewDisabled(res, cookieHeaders);
        }
        const addr = mode === 'sim' ? SIM_CREATOR_ADDRESS : settings.creatorAddress || SIM_CREATOR_ADDRESS;
        const svg = renderQrSvg(addr, { ariaLabel: `Pi Mainnet public address ${addr}` });
        res.writeHead(
          200,
          baseHeaders({
            'Content-Type': 'image/svg+xml; charset=utf-8',
            'Content-Security-Policy': SVG_CSP,
            'Cache-Control': 'no-store',
            'Content-Length': Buffer.byteLength(svg),
            ...cookieHeaders,
          }),
        );
        res.end(svg);
        return;
      }

      // 6. 1-Click Static Export Kit: supporters.html
      if (req.method === 'GET' && pathname === '/api/export/supporters.html') {
        const mode = url.searchParams.get('mode') === 'sim' ? 'sim' : 'live';
        if (mode === 'sim' && !settings.previewMode) {
          return sendPreviewDisabled(res, cookieHeaders);
        }
        const state = buildScopeState(mode, sid);
        const html = renderSupportersHtml({
          campaignTitle: state.campaignTitle,
          creatorAddress: state.activeAddress || 'Configure G... address in Studio Settings',
          goal: state.goal,
          wall: state.wall,
          generatedAtUtc: state.serverUtc,
        });
        const extra = {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': buildHtmlCsp(settings.publicPreviewReadonly, { allowScripts: false }),
          'Cache-Control': 'no-store',
          'Content-Length': Buffer.byteLength(html),
          ...cookieHeaders,
        };
        if (url.searchParams.get('download') === '1') {
          extra['Content-Disposition'] = 'attachment; filename="supporters.html"';
        }
        res.writeHead(200, baseHeaders(extra));
        res.end(html);
        return;
      }

      // 7. 1-Click Static Export Kit: supporters-badge.svg
      if (req.method === 'GET' && pathname === '/api/export/supporters-badge.svg') {
        const mode = url.searchParams.get('mode') === 'sim' ? 'sim' : 'live';
        if (mode === 'sim' && !settings.previewMode) {
          return sendPreviewDisabled(res, cookieHeaders);
        }
        const state = buildScopeState(mode, sid);
        const svg = renderSupportersBadgeSvg({
          campaignTitle: state.campaignTitle,
          goal: state.goal,
          wall: state.wall,
        });
        const extra = {
          'Content-Type': 'image/svg+xml; charset=utf-8',
          'Content-Security-Policy': SVG_CSP,
          'Cache-Control': 'no-store',
          'Content-Length': Buffer.byteLength(svg),
          ...cookieHeaders,
        };
        if (url.searchParams.get('download') === '1') {
          extra['Content-Disposition'] = 'attachment; filename="supporters-badge.svg"';
        }
        res.writeHead(200, baseHeaders(extra));
        res.end(svg);
        return;
      }

      // 8. Runtime Settings Update (with Zero-Secret Validation across ALL fields)
      if (req.method === 'POST' && pathname === '/api/settings') {
        const body = await readJsonBody(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          return sendJson(res, 400, { ok: false, error: 'Settings payload must be a JSON object.' }, cookieHeaders);
        }

        // Phase 1: Zero-Secret validation across ALL fields BEFORE any read-only check or DB write
        let validatedCreatorAddress = undefined;
        if (body.creatorAddress !== undefined) {
          const rawAddr = String(body.creatorAddress).trim();
          if (rawAddr === '') {
            validatedCreatorAddress = '';
          } else {
            const check = validatePublicKey(rawAddr);
            if (!check.valid) {
              // Strictly reject secret keys & passphrases without persisting or logging them
              return sendJson(res, 400, { ok: false, code: check.code, error: check.error }, cookieHeaders);
            }
            validatedCreatorAddress = check.address;
          }
        }

        for (const [key, val] of Object.entries(body)) {
          if (key === 'creatorAddress') continue;
          if (typeof val === 'string' || Array.isArray(val)) {
            const secretCheck = detectSecretMaterial(val);
            if (secretCheck.detected) {
              return sendJson(
                res,
                400,
                { ok: false, code: secretCheck.code, error: secretCheck.error },
                cookieHeaders,
              );
            }
          }
        }

        // Phase 2: Protect global LIVE settings in Public Hosted Preview mode
        if (settings.publicPreviewReadonly) {
          return sendJson(
            res,
            403,
            {
              ok: false,
              code: 'PUBLIC_PREVIEW_READONLY',
              error:
                'Global LIVE settings are read-only in Public Hosted Preview mode. Deploy locally via SoloHost to configure your creator address and Broadcast Shield.',
            },
            cookieHeaders,
          );
        }

        // Phase 3: Validate remaining numeric/string fields before mutating state or SQLite
        let nextTitle = undefined;
        if (body.campaignTitle !== undefined) {
          const title = String(body.campaignTitle).trim().slice(0, 80);
          if (title) nextTitle = title;
        }

        let nextGoalStroops = undefined;
        let nextGoalRaw = undefined;
        if (body.goalTargetPi !== undefined) {
          try {
            const stroops = parsePiToStroops(String(body.goalTargetPi));
            if (stroops <= 0n) throw new Error('Goal target must be > 0');
            nextGoalStroops = stroops;
            nextGoalRaw = String(body.goalTargetPi).trim();
          } catch (e) {
            return sendJson(res, 400, { ok: false, error: `Invalid Goal Target: ${e.message}` }, cookieHeaders);
          }
        }

        let nextDustStroops = undefined;
        let nextDustRaw = undefined;
        if (body.dustQuarantinePi !== undefined) {
          try {
            nextDustStroops = parsePiToStroops(String(body.dustQuarantinePi));
            nextDustRaw = String(body.dustQuarantinePi).trim();
          } catch (e) {
            return sendJson(res, 400, { ok: false, error: `Invalid Dust Quarantine: ${e.message}` }, cookieHeaders);
          }
        }

        let nextMinAlertStroops = undefined;
        let nextMinAlertRaw = undefined;
        if (body.minAlertPi !== undefined) {
          try {
            nextMinAlertStroops = parsePiToStroops(String(body.minAlertPi));
            nextMinAlertRaw = String(body.minAlertPi).trim();
          } catch (e) {
            return sendJson(res, 400, { ok: false, error: `Invalid Min Alert Threshold: ${e.message}` }, cookieHeaders);
          }
        }

        let nextDurationMs = undefined;
        if (body.alertDurationMs !== undefined) {
          const ms = Number.parseInt(String(body.alertDurationMs), 10);
          if (!Number.isFinite(ms) || ms < 1000 || ms > 30_000) {
            return sendJson(res, 400, { ok: false, error: 'Alert duration must be between 1000ms and 30000ms.' }, cookieHeaders);
          }
          nextDurationMs = ms;
        }

        let nextBannedWords = undefined;
        if (body.bannedWords !== undefined) {
          nextBannedWords = parseBannedWords(body.bannedWords);
        }

        // Phase 4: Commit validated updates atomically
        let creatorChanged = false;
        if (validatedCreatorAddress !== undefined && settings.creatorAddress !== validatedCreatorAddress) {
          settings.creatorAddress = validatedCreatorAddress;
          db.setSetting('CREATOR_ADDRESS', validatedCreatorAddress);
          creatorChanged = true;
        }
        if (nextTitle !== undefined) {
          settings.campaignTitle = nextTitle;
          db.setSetting('CAMPAIGN_TITLE', nextTitle);
        }
        if (nextGoalStroops !== undefined) {
          settings.goalTargetStroops = nextGoalStroops;
          db.setSetting('GOAL_TARGET_PI', nextGoalRaw);
        }
        if (nextDustStroops !== undefined) {
          settings.dustQuarantineStroops = nextDustStroops;
          db.setSetting('DUST_QUARANTINE_PI', nextDustRaw);
        }
        if (nextMinAlertStroops !== undefined) {
          settings.minAlertStroops = nextMinAlertStroops;
          db.setSetting('MIN_ALERT_PI', nextMinAlertRaw);
        }
        if (nextDurationMs !== undefined) {
          settings.alertDurationMs = nextDurationMs;
          db.setSetting('ALERT_DURATION_MS', String(nextDurationMs));
          for (const q of queues.values()) {
            q.configure({ durationMs: nextDurationMs });
          }
        }
        if (nextBannedWords !== undefined) {
          settings.bannedWords = nextBannedWords;
          db.setSetting('BANNED_WORDS', nextBannedWords.join(','));
        }

        if (creatorChanged) {
          if (queues.has('live')) {
            queues.get('live').reset();
          }
          if (settings.creatorAddress) {
            horizonStream.start(settings.creatorAddress);
          } else {
            horizonStream.stop();
            horizonStream.start('');
          }
        }

        const nextLiveState = buildScopeState('live', sid);
        broadcastToScope('live', 'snapshot', nextLiveState);
        if (settings.previewMode) {
          broadcastToScope(`sim:${sid}`, 'snapshot', buildScopeState('sim', sid));
        }

        return sendJson(res, 200, { ok: true, state: nextLiveState }, cookieHeaders);
      }

      // 9. Serial FIFO Queue & Panic Hide Emergency Controls (Strictly Scope-Isolated)
      if (req.method === 'POST' && pathname === '/api/queue/action') {
        const body = await readJsonBody(req);
        const mode = body.mode === 'sim' ? 'sim' : 'live';
        if (mode === 'sim' && !settings.previewMode) {
          return sendPreviewDisabled(res, cookieHeaders);
        }
        if (mode === 'live' && settings.publicPreviewReadonly) {
          return sendJson(
            res,
            403,
            {
              ok: false,
              code: 'PUBLIC_PREVIEW_READONLY',
              error:
                'Global LIVE queue controls are read-only in Public Hosted Preview mode. Switch to Simulated Tip Studio to test queue and Panic Hide controls.',
            },
            cookieHeaders,
          );
        }

        const scope = mode === 'sim' ? `sim:${sid}` : 'live';
        const q = getOrCreateQueue(scope);

        let state;
        switch (body.action) {
          case 'skip':
            state = q.skip();
            break;
          case 'replay':
            state = q.replay();
            break;
          case 'pause':
            state = q.setPaused(true);
            break;
          case 'resume':
            state = q.setPaused(false);
            break;
          case 'toggle_pause':
            state = q.togglePause();
            break;
          case 'panic_on':
            state = q.setPanicHidden(true);
            break;
          case 'panic_off':
            state = q.setPanicHidden(false);
            break;
          case 'panic_toggle':
            state = q.togglePanic();
            break;
          default:
            return sendJson(res, 400, { ok: false, error: 'Unknown queue action' }, cookieHeaders);
        }

        return sendJson(res, 200, { ok: true, queue: state }, cookieHeaders);
      }

      // 10. Read-Only Live Mainnet Firehose Toggle
      if (req.method === 'POST' && pathname === '/api/firehose/subscribe') {
        if (!settings.previewMode) {
          return sendPreviewDisabled(res, cookieHeaders);
        }
        const body = await readJsonBody(req);
        if (body.active === false) {
          firehoseStream.stop();
        } else {
          if (body.reset === true) {
            firehoseStream.resetStats();
          }
          firehoseStream.start();
        }
        return sendJson(res, 200, { ok: true, firehose: firehoseStream.getSnapshot() }, cookieHeaders);
      }

      // 11. Isolated SIMULATED TIP STUDIO Scenario Runner
      if (req.method === 'POST' && pathname === '/api/sim/bootstrap') {
        if (!settings.previewMode) {
          return sendPreviewDisabled(res, cookieHeaders);
        }
        const scope = `sim:${sid}`;
        const existing = db.getVerifiedEvents('sim', sid, 1);
        let seeded = false;
        if (existing.length === 0) {
          const bundle = buildBootstrapEvents();
          for (const rec of bundle.records) {
            ingestPaymentRecord(rec, {
              mode: 'sim',
              sid,
              isBackfill: bundle.isBackfill,
            });
          }
          seeded = true;
        } else {
          const q = getOrCreateQueue(scope);
          if (!q.current && !q.paused && q.lastPlayed) {
            q.replay();
          }
        }
        const simState = buildScopeState('sim', sid);
        broadcastToScope(scope, 'snapshot', simState);
        return sendJson(res, 200, { ok: true, seeded, state: simState }, cookieHeaders);
      }

      if (req.method === 'POST' && pathname === '/api/sim/scenario') {
        if (!settings.previewMode) {
          return sendPreviewDisabled(res, cookieHeaders);
        }
        const body = await readJsonBody(req);
        const scenarioId = String(body.scenarioId || '');
        const seq = (simRunSeq.get(sid) || 0) + 1;
        simRunSeq.set(sid, seq);

        let bundle;
        try {
          bundle = buildScenarioEvents(scenarioId, seq);
        } catch (err) {
          return sendJson(res, 400, { ok: false, error: err.message }, cookieHeaders);
        }

        const summary = {
          scenarioId,
          processed: 0,
          credited: 0,
          quarantined: 0,
          memoFiltered: 0,
          duplicatesBlocked: 0,
          popupsQueued: 0,
          silentBackfilled: 0,
          maxBroadcastLatencyMs: 0,
        };

        for (const rec of bundle.records) {
          const out = ingestPaymentRecord(rec, {
            mode: 'sim',
            sid,
            isBackfill: bundle.isBackfill,
          });
          summary.processed += 1;
          if (out.duplicate) {
            summary.duplicatesBlocked += 1;
          } else if (out.verdict.status === 'quarantined_spam') {
            summary.quarantined += 1;
          } else if (out.verdict.shouldCreditLedger) {
            summary.credited += 1;
            if (out.verdict.memoFiltered) summary.memoFiltered += 1;
            if (out.verdict.alertState === 'BACKFILLED_SILENT') summary.silentBackfilled += 1;
            if (out.queuedPopup) summary.popupsQueued += 1;
            if (out.broadcastLatencyMs > summary.maxBroadcastLatencyMs) {
              summary.maxBroadcastLatencyMs = out.broadcastLatencyMs;
            }
          }
        }

        const simState = buildScopeState('sim', sid);
        broadcastToScope(`sim:${sid}`, 'snapshot', simState);
        return sendJson(res, 200, { ok: true, summary, state: simState }, cookieHeaders);
      }

      // 12. Reset Current Visitor's Isolated Simulation Session
      if (req.method === 'POST' && pathname === '/api/sim/reset') {
        if (!settings.previewMode) {
          return sendPreviewDisabled(res, cookieHeaders);
        }
        db.clearSimSession(sid);
        const scope = `sim:${sid}`;
        if (queues.has(scope)) {
          queues.get(scope).reset();
        }
        const simState = buildScopeState('sim', sid);
        broadcastToScope(scope, 'snapshot', simState);
        return sendJson(res, 200, { ok: true, state: simState }, cookieHeaders);
      }

      return sendJson(res, 404, { ok: false, error: 'Not Found' }, cookieHeaders);
    } catch (err) {
      if (res.headersSent) {
        if (!res.writableEnded) res.end();
        return;
      }
      if (err?.message === 'PAYLOAD_TOO_LARGE') {
        return sendJson(res, 413, { ok: false, error: 'Payload too large' });
      }
      if (err?.message === 'INVALID_JSON') {
        return sendJson(res, 400, { ok: false, error: 'Invalid JSON body' });
      }
      return sendJson(res, 500, { ok: false, error: 'Internal server error' });
    }
  });

  async function close() {
    clearInterval(heartbeatInterval);
    horizonStream.stop();
    firehoseStream.stop();
    for (const q of queues.values()) {
      q.destroy();
    }
    for (const client of sseClients) {
      try { client.res.end(); } catch {}
    }
    sseClients.clear();
    await new Promise((resolve) => server.close(() => resolve()));
  }

  return {
    server,
    settings,
    horizonStream,
    firehoseStream,
    ingestPaymentRecord,
    buildScopeState,
    close,
  };
}
