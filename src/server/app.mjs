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
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseBannedWords, serializeRuntimeSettings } from '../config.mjs';
import { shortenAddress, validatePublicKey } from '../crypto/strkey.mjs';
import { buildScenarioEvents, SCENARIO_CATALOG, SIM_CREATOR_ADDRESS } from '../domain/scenarios.mjs';
import { evaluatePaymentShield } from '../domain/shield.mjs';
import { buildSupporterWall } from '../domain/streaks.mjs';
import { computeGoalProgress, formatStroopsDisplay, parsePiToStroops } from '../domain/stroops.mjs';
import { renderSupportersBadgeSvg, renderSupportersHtml } from '../export/static-kit.mjs';
import { CreatorHorizonStream, extractHorizonMeta, MainnetFirehoseStream } from '../horizon/client.mjs';
import { renderQrSvg } from '../qr/svg-qr.mjs';
import { BroadcastAlertQueue } from './alert-queue.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../../public');
const MAX_BODY_BYTES = 64 * 1024;
const SID_COOKIE_NAME = 'pw_preview_sid';

const STATIC_FILES = new Map([
  ['/', { file: 'index.html', type: 'text/html; charset=utf-8' }],
  ['/index.html', { file: 'index.html', type: 'text/html; charset=utf-8' }],
  ['/styles.css', { file: 'styles.css', type: 'text/css; charset=utf-8' }],
  ['/studio.js', { file: 'studio.js', type: 'application/javascript; charset=utf-8' }],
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

  // Hydrate any saved runtime settings overrides from SQLite
  const persisted = db.getAllSettings();
  if (persisted.CREATOR_ADDRESS) {
    const check = validatePublicKey(persisted.CREATOR_ADDRESS);
    if (check.valid) settings.creatorAddress = check.address;
  }
  if (persisted.CAMPAIGN_TITLE) settings.campaignTitle = persisted.CAMPAIGN_TITLE;
  if (persisted.GOAL_TARGET_PI) {
    try { settings.goalTargetStroops = parsePiToStroops(persisted.GOAL_TARGET_PI); } catch {}
  }
  if (persisted.DUST_QUARANTINE_PI) {
    try { settings.dustQuarantineStroops = parsePiToStroops(persisted.DUST_QUARANTINE_PI); } catch {}
  }
  if (persisted.MIN_ALERT_PI) {
    try { settings.minAlertStroops = parsePiToStroops(persisted.MIN_ALERT_PI); } catch {}
  }
  if (persisted.ALERT_DURATION_MS) {
    const n = Number.parseInt(persisted.ALERT_DURATION_MS, 10);
    if (Number.isFinite(n) && n >= 1000 && n <= 30_000) settings.alertDurationMs = n;
  }
  if (persisted.BANNED_WORDS !== undefined) {
    settings.bannedWords = parseBannedWords(persisted.BANNED_WORDS);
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
    const queue = getOrCreateQueue(scope);
    const verifiedEvents = db.getVerifiedEvents(normalizedMode, sid);
    const wall = buildSupporterWall(verifiedEvents, {
      tierThresholds: settings.tierThresholds,
    });
    const goal = computeGoalProgress(BigInt(wall.totalRolling30dStroops), settings.goalTargetStroops);
    const shield = db.getShieldSummary(scope);
    const recentEvents = db.getRecentEvents(normalizedMode, sid, 20).map((row) => ({
      id: row.id,
      txHash: row.tx_hash,
      opId: row.op_id,
      ledger: row.ledger,
      from: row.from_account,
      shortFrom: shortenAddress(row.from_account),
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
      amountPi: formatStroopsDisplay(BigInt(ev.amount_stroops)),
      displayMemo: ev.display_memo,
      createdAt: ev.created_at,
    }));

    return {
      mode: normalizedMode,
      scope,
      previewMode: settings.previewMode,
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
      const wall = buildSupporterWall(db.getVerifiedEvents(mode, sid), {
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

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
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
            version: '1.0.0',
            previewMode: settings.previewMode,
            streamStatus: h.status,
            lastLedger: h.lastLedger,
            lastEventUtc: h.lastEventUtc,
            uptimeSec: Math.floor((Date.now() - startedAtMs) / 1000),
          },
          cookieHeaders,
        );
      }

      // 2. Static UI & OBS Overlay Assets
      if (req.method === 'GET' && STATIC_FILES.has(pathname)) {
        const asset = STATIC_FILES.get(pathname);
        const content = readFileSync(path.join(PUBLIC_DIR, asset.file));
        res.writeHead(
          200,
          baseHeaders({
            'Content-Type': asset.type,
            'Cache-Control': 'no-cache',
            'Content-Length': content.length,
            ...cookieHeaders,
          }),
        );
        res.end(content);
        return;
      }

      // 3. Studio State API
      if (req.method === 'GET' && pathname === '/api/state') {
        const requestedMode = url.searchParams.get('mode') === 'sim' ? 'sim' : 'live';
        return sendJson(res, 200, buildScopeState(requestedMode, sid), cookieHeaders);
      }

      // 4. Live SSE Stream for OBS Overlays & 16:9 Stage Preview & Studio UI
      if (req.method === 'GET' && pathname === '/api/overlay/stream') {
        const mode = url.searchParams.get('mode') === 'sim' ? 'sim' : 'live';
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
        const addr = mode === 'sim' ? SIM_CREATOR_ADDRESS : settings.creatorAddress || SIM_CREATOR_ADDRESS;
        const svg = renderQrSvg(addr, { ariaLabel: `Pi Mainnet public address ${addr}` });
        res.writeHead(
          200,
          baseHeaders({
            'Content-Type': 'image/svg+xml; charset=utf-8',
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
        const state = buildScopeState(mode, sid);
        const svg = renderSupportersBadgeSvg({
          campaignTitle: state.campaignTitle,
          goal: state.goal,
          wall: state.wall,
        });
        const extra = {
          'Content-Type': 'image/svg+xml; charset=utf-8',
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

      // 8. Runtime Settings Update (with Zero-Secret StrKey Validation)
      if (req.method === 'POST' && pathname === '/api/settings') {
        const body = await readJsonBody(req);
        let creatorChanged = false;

        if (body.creatorAddress !== undefined) {
          const rawAddr = String(body.creatorAddress).trim();
          if (rawAddr === '') {
            settings.creatorAddress = '';
            db.setSetting('CREATOR_ADDRESS', '');
            creatorChanged = true;
          } else {
            const check = validatePublicKey(rawAddr);
            if (!check.valid) {
              // Strictly reject secret keys & passphrases without persisting or logging them
              return sendJson(res, 400, { ok: false, code: check.code, error: check.error }, cookieHeaders);
            }
            if (settings.creatorAddress !== check.address) {
              settings.creatorAddress = check.address;
              db.setSetting('CREATOR_ADDRESS', check.address);
              creatorChanged = true;
            }
          }
        }

        if (body.campaignTitle !== undefined) {
          const title = String(body.campaignTitle).trim().slice(0, 80);
          if (title) {
            settings.campaignTitle = title;
            db.setSetting('CAMPAIGN_TITLE', title);
          }
        }

        if (body.goalTargetPi !== undefined) {
          try {
            const stroops = parsePiToStroops(String(body.goalTargetPi));
            if (stroops <= 0n) throw new Error('Goal target must be > 0');
            settings.goalTargetStroops = stroops;
            db.setSetting('GOAL_TARGET_PI', String(body.goalTargetPi).trim());
          } catch (e) {
            return sendJson(res, 400, { ok: false, error: `Invalid Goal Target: ${e.message}` }, cookieHeaders);
          }
        }

        if (body.dustQuarantinePi !== undefined) {
          try {
            const stroops = parsePiToStroops(String(body.dustQuarantinePi));
            settings.dustQuarantineStroops = stroops;
            db.setSetting('DUST_QUARANTINE_PI', String(body.dustQuarantinePi).trim());
          } catch (e) {
            return sendJson(res, 400, { ok: false, error: `Invalid Dust Quarantine: ${e.message}` }, cookieHeaders);
          }
        }

        if (body.minAlertPi !== undefined) {
          try {
            const stroops = parsePiToStroops(String(body.minAlertPi));
            settings.minAlertStroops = stroops;
            db.setSetting('MIN_ALERT_PI', String(body.minAlertPi).trim());
          } catch (e) {
            return sendJson(res, 400, { ok: false, error: `Invalid Min Alert Threshold: ${e.message}` }, cookieHeaders);
          }
        }

        if (body.alertDurationMs !== undefined) {
          const ms = Number.parseInt(String(body.alertDurationMs), 10);
          if (!Number.isFinite(ms) || ms < 1000 || ms > 30_000) {
            return sendJson(res, 400, { ok: false, error: 'Alert duration must be between 1000ms and 30000ms.' }, cookieHeaders);
          }
          settings.alertDurationMs = ms;
          db.setSetting('ALERT_DURATION_MS', String(ms));
          for (const q of queues.values()) {
            q.configure({ durationMs: ms });
          }
        }

        if (body.bannedWords !== undefined) {
          const words = parseBannedWords(body.bannedWords);
          settings.bannedWords = words;
          db.setSetting('BANNED_WORDS', words.join(','));
        }

        if (creatorChanged) {
          if (settings.creatorAddress) {
            horizonStream.start(settings.creatorAddress);
          } else {
            horizonStream.stop();
            horizonStream.start('');
          }
        }

        const nextLiveState = buildScopeState('live', sid);
        broadcastToScope('live', 'snapshot', nextLiveState);
        broadcastToScope(`sim:${sid}`, 'snapshot', buildScopeState('sim', sid));

        return sendJson(res, 200, { ok: true, state: nextLiveState }, cookieHeaders);
      }

      // 9. Serial FIFO Queue & Panic Hide Emergency Controls
      if (req.method === 'POST' && pathname === '/api/queue/action') {
        const body = await readJsonBody(req);
        const mode = body.mode === 'sim' ? 'sim' : 'live';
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

        // Also sync Panic Hide across both live and this session's sim overlays when toggled from Studio
        if (body.action === 'panic_on' || body.action === 'panic_off' || body.action === 'panic_toggle') {
          const otherScope = mode === 'sim' ? 'live' : `sim:${sid}`;
          if (queues.has(otherScope)) {
            queues.get(otherScope).setPanicHidden(state.panicHidden);
          }
        }

        return sendJson(res, 200, { ok: true, queue: state }, cookieHeaders);
      }

      // 10. Read-Only Live Mainnet Firehose Toggle
      if (req.method === 'POST' && pathname === '/api/firehose/subscribe') {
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
      if (req.method === 'POST' && pathname === '/api/sim/scenario') {
        if (!settings.previewMode) {
          return sendJson(
            res,
            403,
            { ok: false, error: 'Simulated Tip Studio is disabled when PREVIEW_MODE=false.' },
            cookieHeaders,
          );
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
