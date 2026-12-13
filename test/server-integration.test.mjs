import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.mjs';
import { deriveTestPublicKey } from '../src/crypto/strkey.mjs';
import { consumeSseStream } from '../src/horizon/client.mjs';
import { createPatronWallApp } from '../src/server/app.mjs';
import { PatronWallDb } from '../src/storage/db.mjs';

async function startTestServer(envOverrides = {}) {
  const db = new PatronWallDb(':memory:');
  const config = loadConfig({
    PREVIEW_MODE: 'true',
    CAMPAIGN_TITLE: 'Integration Test Goal',
    GOAL_TARGET_PI: '200',
    DUST_QUARANTINE_PI: '0.001',
    MIN_ALERT_PI: '0.1',
    ALERT_DURATION_MS: '5000',
    BANNED_WORDS: 'pigcv,314159,airdrop',
    ...envOverrides,
  });
  const app = createPatronWallApp({ config, db, autoStartStream: false });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  return {
    app,
    db,
    baseUrl: `http://127.0.0.1:${port}`,
    async stop() {
      await app.close();
      db.close();
    },
  };
}

function extractSidCookie(res) {
  const setCookie = res.headers.get('set-cookie') || '';
  const match = /(pw_preview_sid=[a-f0-9]+)/.exec(setCookie);
  return match ? match[1] : '';
}

test('all core HTTP routes return 200 and omit frame-blocking X-Frame-Options headers', async () => {
  const srv = await startTestServer();
  try {
    const routes = [
      '/healthz',
      '/',
      '/styles.css',
      '/studio.js',
      '/overlay/alerts',
      '/overlay/goal',
      '/overlay/ticker',
      '/overlays/overlay.css',
      '/overlays/overlay.js',
      '/api/qr.svg?mode=sim',
      '/api/export/supporters.html?mode=sim',
      '/api/export/supporters-badge.svg?mode=sim',
    ];
    for (const route of routes) {
      const res = await fetch(`${srv.baseUrl}${route}`);
      assert.equal(res.status, 200, `Expected HTTP 200 for ${route}`);
      assert.equal(res.headers.get('x-frame-options'), null, `Must not send X-Frame-Options on ${route}`);
    }
  } finally {
    await srv.stop();
  }
});

test('pw_preview_sid isolates simulated sessions and never contaminates LIVE ledger', async () => {
  const srv = await startTestServer();
  try {
    // Visitor A gets cookie and triggers Normal Verified Tip + Spam Wave
    const initA = await fetch(`${srv.baseUrl}/api/state?mode=sim`);
    const cookieA = extractSidCookie(initA);
    assert.ok(cookieA.startsWith('pw_preview_sid='));

    const initB = await fetch(`${srv.baseUrl}/api/state?mode=sim`);
    const cookieB = extractSidCookie(initB);
    assert.notEqual(cookieA, cookieB);

    const r1 = await fetch(`${srv.baseUrl}/api/sim/scenario`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ scenarioId: 'normal_tip' }),
    });
    assert.equal(r1.status, 200);
    const d1 = await r1.json();
    assert.equal(d1.summary.credited, 1);
    assert.equal(d1.summary.popupsQueued, 1);
    assert.equal(d1.state.wall.totalRolling30dPi, '12.50');

    // Visitor B's sandbox must remain completely empty (0.00 Pi)
    const stateB = await fetch(`${srv.baseUrl}/api/state?mode=sim`, {
      headers: { Cookie: cookieB },
    }).then((r) => r.json());
    assert.equal(stateB.wall.totalRolling30dPi, '0.00');
    assert.equal(stateB.wall.totalSupporters, 0);

    // LIVE ledger must also remain completely untouched (0.00 Pi)
    const stateLive = await fetch(`${srv.baseUrl}/api/state?mode=live`, {
      headers: { Cookie: cookieA },
    }).then((r) => r.json());
    assert.equal(stateLive.wall.totalRolling30dPi, '0.00');
    assert.equal(stateLive.wall.totalSupporters, 0);
  } finally {
    await srv.stop();
  }
});

test('all 6 Simulated Tip Studio scenarios satisfy Broadcast Shield & idempotency contracts', async () => {
  const srv = await startTestServer();
  try {
    const init = await fetch(`${srv.baseUrl}/api/state?mode=sim`);
    const cookie = extractSidCookie(init);

    const run = async (scenarioId) => {
      const res = await fetch(`${srv.baseUrl}/api/sim/scenario`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ scenarioId }),
      });
      assert.equal(res.status, 200);
      return res.json();
    };

    // 1. Normal Verified Tip
    const s1 = await run('normal_tip');
    assert.equal(s1.summary.credited, 1);
    assert.equal(s1.summary.popupsQueued, 1);

    // 2. 30-Day Gold Streak
    const s2 = await run('gold_streak');
    assert.equal(s2.summary.credited, 3);
    assert.equal(s2.summary.popupsQueued, 1); // Prior 2 cycles silent backfill, only current renewal fires alert
    const goldSup = s2.state.wall.supporters.find((s) => s.tier === 'GOLD');
    assert.ok(goldSup);
    assert.equal(goldSup.streakCount, 3);

    // 3. 0.0003140 Pi Spam Wave -> 5 quarantined, 0 credited, 0 popups
    const s3 = await run('spam_wave');
    assert.equal(s3.summary.quarantined, 5);
    assert.equal(s3.summary.credited, 0);
    assert.equal(s3.summary.popupsQueued, 0);

    // 4. XSS & Phishing URL Memo -> credited, memo filtered to [Message Filtered]
    const s4 = await run('xss_phishing');
    assert.equal(s4.summary.credited, 1);
    assert.equal(s4.summary.memoFiltered, 1);
    assert.equal(s4.state.recentEvents[0].displayMemo, '[Message Filtered]');

    // 5. Reconnect Cursor Duplicate -> 2 identical deliveries, 1 credited + 1 duplicate blocked
    const s5 = await run('cursor_duplicate');
    assert.equal(s5.summary.credited, 1);
    assert.equal(s5.summary.duplicatesBlocked, 1);
    assert.equal(s5.summary.popupsQueued, 1);

    // 6. Offline Silent Backfill -> 2 credited silently, 0 popups
    const s6 = await run('silent_backfill');
    assert.equal(s6.summary.credited, 2);
    assert.equal(s6.summary.silentBackfilled, 2);
    assert.equal(s6.summary.popupsQueued, 0);
  } finally {
    await srv.stop();
  }
});

test('POST /api/settings enforces Zero-Secret policy and updates runtime settings', async () => {
  const srv = await startTestServer();
  try {
    // Reject 12-word passphrase
    const badPhrase = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        creatorAddress: 'one two three four five six seven eight nine ten eleven twelve',
      }),
    });
    assert.equal(badPhrase.status, 400);
    const badJson = await badPhrase.json();
    assert.equal(badJson.code, 'SECRET_PASSPHRASE_REJECTED');

    // Accept valid G... public key
    const validKey = deriveTestPublicKey('settings-valid-creator');
    const okRes = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        creatorAddress: validKey,
        campaignTitle: 'Custom Mic Goal',
        goalTargetPi: '350',
        minAlertPi: '0.25',
      }),
    });
    assert.equal(okRes.status, 200);
    const okJson = await okRes.json();
    assert.equal(okJson.state.settings.creatorAddress, validKey);
    assert.equal(okJson.state.campaignTitle, 'Custom Mic Goal');
    assert.equal(okJson.state.goal.targetPi, '350.00');
  } finally {
    await srv.stop();
  }
});

test('Panic Hide Overlay broadcasts immediately over /api/overlay/stream SSE', async () => {
  const srv = await startTestServer();
  try {
    const init = await fetch(`${srv.baseUrl}/api/state?mode=sim`);
    const cookie = extractSidCookie(init);

    const sseAbort = new AbortController();
    const panicEvents = [];
    const sseRes = await fetch(`${srv.baseUrl}/api/overlay/stream?mode=sim`, {
      headers: { Accept: 'text/event-stream', Cookie: cookie },
      signal: sseAbort.signal,
    });
    assert.equal(sseRes.status, 200);

    const pump = consumeSseStream(sseRes.body, {
      signal: sseAbort.signal,
      idleTimeoutMs: 10_000,
      onEvent: ({ event, data }) => {
        if (event === 'panic') {
          panicEvents.push(JSON.parse(data));
          if (panicEvents.length >= 2) sseAbort.abort();
        }
      },
    }).catch(() => {});

    await new Promise((r) => setTimeout(r, 40));

    await fetch(`${srv.baseUrl}/api/queue/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ mode: 'sim', action: 'panic_on' }),
    });
    await fetch(`${srv.baseUrl}/api/queue/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ mode: 'sim', action: 'panic_off' }),
    });

    await pump;
    assert.equal(panicEvents.length, 2);
    assert.equal(panicEvents[0].panicHidden, true);
    assert.equal(panicEvents[1].panicHidden, false);
  } finally {
    await srv.stop();
  }
});
