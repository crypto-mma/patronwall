import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import vm from 'node:vm';
import { loadConfig } from '../src/config.mjs';
import { crc16Xmodem, deriveTestPublicKey, encodeBase32 } from '../src/crypto/strkey.mjs';
import { consumeSseStream } from '../src/horizon/client.mjs';
import { createPatronWallApp } from '../src/server/app.mjs';
import { PatronWallDb } from '../src/storage/db.mjs';

function makeTestSecretSeed() {
  const raw32 = crypto.randomBytes(32);
  const payload = new Uint8Array(35);
  payload[0] = 18 << 3; // 0x90 ('S')
  payload.set(raw32, 1);
  const crc = crc16Xmodem(payload.subarray(0, 33));
  payload[33] = crc & 0xff;
  payload[34] = (crc >> 8) & 0xff;
  return encodeBase32(payload);
}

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
      '/tip',
      '/dashboard',
      '/base.css',
      '/tip.css',
      '/tip.js',
      '/pi-memo.js',
      '/fonts/public-sans-latin-wght.woff2',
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

test('P0-1: server blocks seeds and 12/24-word mnemonics in campaignTitle, bannedWords, and quoted creatorAddress without writing to SQLite', async () => {
  const srv = await startTestServer();
  try {
    const seed = makeTestSecretSeed();
    const mnemonic12 = 'abandon ability able about above absent absorb abstract absurd abuse access accident';
    const mnemonic24 =
      `${mnemonic12} account accuse achieve acid acoustic acquire across act action actor actress actual`;

    const badPayloads = [
      { creatorAddress: `"${seed}"` },
      { campaignTitle: seed },
      { campaignTitle: `"${seed}"` },
      { campaignTitle: mnemonic12 },
      { campaignTitle: mnemonic24 },
      { campaignTitle: '1. abandon 2. ability 3. able 4. about 5. above 6. absent 7. absorb 8. abstract 9. absurd 10. abuse 11. access 12. accident' },
      { bannedWords: seed },
      { bannedWords: mnemonic12 },
      { bannedWords: mnemonic24.split(' ') },
    ];

    for (const payload of badPayloads) {
      const res = await fetch(`${srv.baseUrl}/api/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      assert.equal(res.status, 400, `Expected HTTP 400 for secret payload`);
      const json = await res.json();
      assert.equal(json.code, 'SECRET_KEY_REJECTED');
      assert.ok(!JSON.stringify(json).includes(seed));
      assert.ok(!JSON.stringify(json).includes('abandon'));
    }

    // Confirm nothing was persisted to SQLite
    const persisted = srv.db.getAllSettings();
    assert.equal(persisted.CAMPAIGN_TITLE, undefined);
    assert.equal(persisted.BANNED_WORDS, undefined);

    // Normal English campaign titles (including 12-word titles) must pass cleanly
    const goodRes = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        campaignTitle: 'Support our weekly Pi Network live coding stream and open source tools',
        bannedWords: 'pigcv,314159,airdrop,spamlink',
      }),
    });
    assert.equal(goodRes.status, 200);
    const goodJson = await goodRes.json();
    assert.equal(
      goodJson.state.campaignTitle,
      'Support our weekly Pi Network live coding stream and open source tools',
    );
  } finally {
    await srv.stop();
  }
});

test('P0-1: client studio.js blocks secret seeds and mnemonics across all settings inputs with 0 network requests', async () => {
  const studioSource = readFileSync(path.resolve(process.cwd(), 'public/studio.js'), 'utf8');
  const listeners = new Map();
  let settingsPostCalls = 0;

  const makeEl = (id, value = '') => ({
    id,
    value,
    hidden: true,
    disabled: false,
    title: '',
    textContent: '',
    src: '',
    href: '',
    dataset: {},
    style: {},
    childElementCount: 0,
    firstChild: null,
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {},
    appendChild() {},
    removeChild() {},
    addEventListener(type, fn) {
      listeners.set(`${id}:${type}`, fn);
    },
    querySelectorAll() {
      return [];
    },
  });

  const elMap = new Map();
  const getEl = (id) => {
    if (!elMap.has(id)) elMap.set(id, makeEl(id));
    return elMap.get(id);
  };

  const formEl = getEl('settings-form');
  const inCreator = getEl('input-creator-address');
  const inTitle = getEl('input-campaign-title');
  const inGoal = getEl('input-goal-target', '500');
  const inMinAlert = getEl('input-min-alert', '0.1');
  const inDust = getEl('input-dust', '0.001');
  const inDuration = getEl('input-duration', '5000');
  const inBanned = getEl('input-banned-words');
  const errEl = getEl('settings-error');

  formEl.querySelectorAll = () => [inCreator, inTitle, inGoal, inMinAlert, inDust, inDuration, inBanned];

  const sandbox = {
    window: { location: { origin: 'http://127.0.0.1:8080' } },
    navigator: {},
    document: {
      getElementById: getEl,
      querySelectorAll: () => [],
      createElement: () => makeEl('dyn'),
      body: { appendChild() {}, removeChild() {} },
    },
    EventSource: class { addEventListener() {} },
    fetch: async (url) => {
      if (String(url).includes('/api/settings')) settingsPostCalls += 1;
      return { ok: true, json: async () => ({ mode: 'live', previewMode: false, settings: {} }) };
    },
    setTimeout: () => 0,
    clearTimeout: () => {},
    console,
    BigInt,
  };

  vm.runInNewContext(studioSource, sandbox);
  const onSubmit = listeners.get('settings-form:submit');
  assert.equal(typeof onSubmit, 'function');

  const seed = makeTestSecretSeed();
  const mnemonic12 = 'abandon ability able about above absent absorb abstract absurd abuse access accident';

  // 1. Quoted seed in creator address -> blocked locally, 0 POST requests
  inCreator.value = `"${seed}"`;
  inTitle.value = 'Normal Goal';
  inBanned.value = 'pigcv';
  await onSubmit({ preventDefault() {} });
  assert.equal(settingsPostCalls, 0);
  assert.equal(errEl.hidden, false);
  assert.ok(errEl.textContent.includes('0 bytes sent'));

  // 2. 12-word mnemonic in campaignTitle -> blocked locally, 0 POST requests
  inCreator.value = '';
  inTitle.value = mnemonic12;
  inBanned.value = 'pigcv';
  errEl.hidden = true;
  await onSubmit({ preventDefault() {} });
  assert.equal(settingsPostCalls, 0);
  assert.equal(errEl.hidden, false);

  // 3. Seed in bannedWords -> blocked locally, 0 POST requests
  inCreator.value = '';
  inTitle.value = 'Studio Broadcast Goal';
  inBanned.value = `pigcv, ${seed}`;
  errEl.hidden = true;
  await onSubmit({ preventDefault() {} });
  assert.equal(settingsPostCalls, 0);
  assert.equal(errEl.hidden, false);
});

test('P0-2: SIM panic never affects LIVE panic, and PUBLIC_PREVIEW_READONLY blocks global LIVE mutations with 403', async () => {
  const srv = await startTestServer({
    PREVIEW_MODE: 'true',
    PUBLIC_PREVIEW_READONLY: 'true',
    CAMPAIGN_TITLE: 'Hosted Preview Original',
  });
  try {
    const init = await fetch(`${srv.baseUrl}/api/state?mode=sim`);
    const cookie = extractSidCookie(init);

    // 1. SIM panic_on must NOT propagate to LIVE
    const simPanic = await fetch(`${srv.baseUrl}/api/queue/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ mode: 'sim', action: 'panic_on' }),
    });
    assert.equal(simPanic.status, 200);
    assert.equal((await simPanic.json()).queue.panicHidden, true);

    const liveState = await fetch(`${srv.baseUrl}/api/state?mode=live`, {
      headers: { Cookie: cookie },
    }).then((r) => r.json());
    assert.equal(liveState.queue.panicHidden, false, 'SIM panic must NEVER affect global LIVE panic state');

    // 2. LIVE queue mutation blocked with HTTP 403 in PUBLIC_PREVIEW_READONLY
    const livePanic = await fetch(`${srv.baseUrl}/api/queue/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ mode: 'live', action: 'panic_on' }),
    });
    assert.equal(livePanic.status, 403);
    assert.equal((await livePanic.json()).code, 'PUBLIC_PREVIEW_READONLY');

    // 3. Global settings overwrite blocked with HTTP 403 in PUBLIC_PREVIEW_READONLY
    const settingsRes = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        creatorAddress: deriveTestPublicKey('attacker-creator'),
        campaignTitle: 'Hijacked Title',
        dustQuarantinePi: '0',
        bannedWords: '',
      }),
    });
    assert.equal(settingsRes.status, 403);
    assert.equal((await settingsRes.json()).code, 'PUBLIC_PREVIEW_READONLY');

    const liveAfter = await fetch(`${srv.baseUrl}/api/state?mode=live`).then((r) => r.json());
    assert.equal(liveAfter.campaignTitle, 'Hosted Preview Original');
    assert.equal(liveAfter.settings.creatorAddress, '');

    // 4. Secret key submission STILL rejected with HTTP 400 SECRET_KEY_REJECTED even in readonly preview
    const secretRes = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ campaignTitle: makeTestSecretSeed() }),
    });
    assert.equal(secretRes.status, 400);
    assert.equal((await secretRes.json()).code, 'SECRET_KEY_REJECTED');
  } finally {
    await srv.stop();
  }
});

test('P0-3: serves /privacy and /terms HTML pages, links them in Studio footer, and ships MIT LICENSE', async () => {
  const rootDir = process.cwd();
  assert.equal(existsSync(path.join(rootDir, 'LICENSE')), true);
  assert.ok(readFileSync(path.join(rootDir, 'LICENSE'), 'utf8').includes('MIT License'));
  const pkg = JSON.parse(readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  assert.equal(pkg.license, 'MIT');

  const srv = await startTestServer();
  try {
    const indexHtml = await fetch(`${srv.baseUrl}/`).then((r) => r.text());
    assert.ok(indexHtml.includes('href="/privacy"'));
    assert.ok(indexHtml.includes('href="/terms"'));

    for (const route of ['/privacy', '/terms']) {
      const res = await fetch(`${srv.baseUrl}${route}`);
      assert.equal(res.status, 200);
      assert.ok(res.headers.get('content-type').includes('text/html'));
      assert.ok(res.headers.get('content-security-policy'));
      const html = await res.text();
      assert.ok(html.includes('<!DOCTYPE html>'));
      assert.ok(html.includes('PatronWall'));
    }
  } finally {
    await srv.stop();
  }
});

test('P0-4: handles malformed Host header without 500/crash and rejects oversized Pi amounts with 400', async () => {
  const srv = await startTestServer();
  try {
    const { port } = srv.app.server.address();
    const rawResponse = await new Promise((resolve, reject) => {
      const sock = net.createConnection({ host: '127.0.0.1', port }, () => {
        sock.write('GET /healthz HTTP/1.1\r\nHost: bad:host:port\r\nConnection: close\r\n\r\n');
      });
      const chunks = [];
      sock.on('data', (c) => chunks.push(c));
      sock.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      sock.on('error', reject);
    });
    assert.ok(rawResponse.startsWith('HTTP/1.1 200'), `Expected 200 for malformed Host, got: ${rawResponse.slice(0, 60)}`);

    // Oversized amounts must return HTTP 400
    for (const badAmount of [`1${'0'.repeat(160)}`, '1e160', '100000000001']) {
      const res = await fetch(`${srv.baseUrl}/api/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goalTargetPi: badAmount }),
      });
      assert.equal(res.status, 400, `Expected HTTP 400 for oversized goalTargetPi=${badAmount.slice(0, 20)}`);
    }
  } finally {
    await srv.stop();
  }
});

test('P1-1: switching CREATOR_A -> CREATOR_B strictly isolates live state, supporter wall, and static exports', async () => {
  const creatorA = deriveTestPublicKey('live-switch-a');
  const creatorB = deriveTestPublicKey('live-switch-b');
  const fanA = deriveTestPublicKey('live-fan-a');
  const fanB = deriveTestPublicKey('live-fan-b');
  const srv = await startTestServer({ CREATOR_ADDRESS: creatorA });

  try {
    const now = new Date().toISOString();
    srv.app.ingestPaymentRecord(
      {
        id: '50001',
        paging_token: '50001',
        transaction_hash: 'tx_for_creator_a',
        type: 'payment',
        asset_type: 'native',
        from: fanA,
        to: creatorA,
        amount: '25.0000000',
        created_at: now,
        transaction: { hash: 'tx_for_creator_a', ledger: 30238910, memo: 'Tip for A' },
      },
      { mode: 'live' },
    );

    const stateA = await fetch(`${srv.baseUrl}/api/state?mode=live`).then((r) => r.json());
    assert.equal(stateA.wall.totalRolling30dPi, '25.00');
    assert.equal(stateA.recentEvents.length, 1);

    // Switch live creator address to CREATOR_B
    const switchRes = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ creatorAddress: creatorB }),
    });
    assert.equal(switchRes.status, 200);

    const stateBEmpty = await fetch(`${srv.baseUrl}/api/state?mode=live`).then((r) => r.json());
    assert.equal(stateBEmpty.wall.totalRolling30dPi, '0.00');
    assert.equal(stateBEmpty.wall.totalSupporters, 0);
    assert.equal(stateBEmpty.recentEvents.length, 0);

    // Ingest a tip for CREATOR_B and verify exports contain ONLY CREATOR_B data
    srv.app.ingestPaymentRecord(
      {
        id: '50002',
        paging_token: '50002',
        transaction_hash: 'tx_for_creator_b',
        type: 'payment',
        asset_type: 'native',
        from: fanB,
        to: creatorB,
        amount: '7.5000000',
        created_at: now,
        transaction: { hash: 'tx_for_creator_b', ledger: 30238911, memo: 'Tip for B' },
      },
      { mode: 'live' },
    );

    const stateB = await fetch(`${srv.baseUrl}/api/state?mode=live`).then((r) => r.json());
    assert.equal(stateB.wall.totalRolling30dPi, '7.50');
    assert.equal(stateB.recentEvents.length, 1);
    assert.equal(stateB.recentEvents[0].txHash, 'tx_for_creator_b');

    const exportHtml = await fetch(`${srv.baseUrl}/api/export/supporters.html?mode=live`).then((r) => r.text());
    assert.ok(exportHtml.includes('7.50 Pi'));
    assert.ok(!exportHtml.includes('25.00 Pi'));
    assert.ok(!exportHtml.includes('tx_for_creator_a'));

    const exportSvg = await fetch(`${srv.baseUrl}/api/export/supporters-badge.svg?mode=live`).then((r) => r.text());
    assert.ok(exportSvg.includes('7.50 Pi'));
    assert.ok(!exportSvg.includes('25.00 Pi'));
  } finally {
    await srv.stop();
  }
});

test('P1-3: SoloHost .env edits apply across restarts while unchanged .env preserves UI overrides', async () => {
  const db = new PatronWallDb(':memory:');
  try {
    // Boot 1: initial .env
    const env1 = {
      PREVIEW_MODE: 'false',
      CAMPAIGN_TITLE: 'Env Goal V1',
      GOAL_TARGET_PI: '500',
      BANNED_WORDS: 'pigcv,314159',
    };
    const app1 = createPatronWallApp({ config: loadConfig(env1), db, autoStartStream: false });
    await new Promise((resolve) => app1.server.listen(0, '127.0.0.1', resolve));
    const url1 = `http://127.0.0.1:${app1.server.address().port}`;

    // Operator customizes title and banned words in Studio UI
    const uiRes = await fetch(`${url1}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        campaignTitle: 'UI Override Title',
        bannedWords: 'pigcv,314159,customspam',
      }),
    });
    assert.equal(uiRes.status, 200);
    await app1.close();

    // Boot 2: restart with UNCHANGED .env -> UI overrides must stay intact
    const app2 = createPatronWallApp({ config: loadConfig(env1), db, autoStartStream: false });
    assert.equal(app2.settings.campaignTitle, 'UI Override Title');
    assert.deepEqual(app2.settings.bannedWords, ['pigcv', '314159', 'customspam']);
    await app2.close();

    // Boot 3: restart with CHANGED .env (SoloHost config_options.yml edit) -> changed keys win, untouched UI override stays
    const env2 = {
      PREVIEW_MODE: 'false',
      CAMPAIGN_TITLE: 'SoloHost Updated Goal V2',
      GOAL_TARGET_PI: '1000',
      BANNED_WORDS: 'pigcv,314159', // unchanged in .env
    };
    const app3 = createPatronWallApp({ config: loadConfig(env2), db, autoStartStream: false });
    assert.equal(app3.settings.campaignTitle, 'SoloHost Updated Goal V2');
    assert.equal(app3.settings.goalTargetStroops, 10_000_000_000n);
    assert.deepEqual(app3.settings.bannedWords, ['pigcv', '314159', 'customspam']);
    await app3.close();
  } finally {
    db.close();
  }
});

test('P1-4 & P1-5: enforces strict CSP headers across SoloHost and public preview modes and returns HTTP 403 for sim/firehose when PREVIEW_MODE=false', async () => {
  // 1. SoloHost live-only mode (PREVIEW_MODE=false, PUBLIC_PREVIEW_READONLY=false)
  const soloLive = await startTestServer({ PREVIEW_MODE: 'false', PUBLIC_PREVIEW_READONLY: 'false' });
  try {
    const htmlRes = await fetch(`${soloLive.baseUrl}/`);
    const soloHtmlCsp = htmlRes.headers.get('content-security-policy');
    assert.equal(
      soloHtmlCsp,
      "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'",
    );
    assert.ok(!soloHtmlCsp.includes('frame-ancestors'));

    const exportHtmlRes = await fetch(`${soloLive.baseUrl}/api/export/supporters.html?mode=live`);
    assert.equal(
      exportHtmlRes.headers.get('content-security-policy'),
      "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'none'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'",
    );

    const qrRes = await fetch(`${soloLive.baseUrl}/api/qr.svg?mode=live`);
    assert.equal(qrRes.headers.get('content-security-policy'), "default-src 'none'; style-src 'unsafe-inline'");

    const badgeRes = await fetch(`${soloLive.baseUrl}/api/export/supporters-badge.svg?mode=live`);
    assert.equal(badgeRes.headers.get('content-security-policy'), "default-src 'none'; style-src 'unsafe-inline'");

    // All sim & firehose routes must consistently return HTTP 403
    const getBlocked = [
      '/api/state?mode=sim',
      '/api/overlay/stream?mode=sim',
      '/api/qr.svg?mode=sim',
      '/api/export/supporters.html?mode=sim',
      '/api/export/supporters-badge.svg?mode=sim',
    ];
    for (const route of getBlocked) {
      const r = await fetch(`${soloLive.baseUrl}${route}`);
      assert.equal(r.status, 403, `Expected HTTP 403 on GET ${route} when PREVIEW_MODE=false`);
    }

    const postBlocked = [
      ['/api/firehose/subscribe', { active: true }],
      ['/api/sim/bootstrap', {}],
      ['/api/sim/scenario', { scenarioId: 'normal_tip' }],
      ['/api/sim/reset', {}],
      ['/api/queue/action', { mode: 'sim', action: 'panic_on' }],
    ];
    for (const [route, payload] of postBlocked) {
      const r = await fetch(`${soloLive.baseUrl}${route}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      assert.equal(r.status, 403, `Expected HTTP 403 on POST ${route} when PREVIEW_MODE=false`);
    }
  } finally {
    await soloLive.stop();
  }

  // 2. SoloHost default .env (PREVIEW_MODE=true, PUBLIC_PREVIEW_READONLY=false) omits frame-ancestors
  const soloDefault = await startTestServer({ PREVIEW_MODE: 'true', PUBLIC_PREVIEW_READONLY: 'false' });
  try {
    const htmlRes = await fetch(`${soloDefault.baseUrl}/`);
    const htmlCsp = htmlRes.headers.get('content-security-policy');
    assert.equal(
      htmlCsp,
      "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'",
    );
    assert.ok(!htmlCsp.includes('frame-ancestors'));

    const privacyRes = await fetch(`${soloDefault.baseUrl}/privacy`);
    assert.equal(
      privacyRes.headers.get('content-security-policy'),
      "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'",
    );

    const exportHtmlRes = await fetch(`${soloDefault.baseUrl}/api/export/supporters.html?mode=live`);
    const exportHtmlCsp = exportHtmlRes.headers.get('content-security-policy');
    assert.equal(
      exportHtmlCsp,
      "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'none'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'",
    );
    assert.ok(!exportHtmlCsp.includes('frame-ancestors'));
  } finally {
    await soloDefault.stop();
  }

  // 3. Public readonly preview (PREVIEW_MODE=true, PUBLIC_PREVIEW_READONLY=true) enforces frame-ancestors 'self'
  const publicPrev = await startTestServer({ PREVIEW_MODE: 'true', PUBLIC_PREVIEW_READONLY: 'true' });
  try {
    const htmlRes = await fetch(`${publicPrev.baseUrl}/`);
    assert.equal(
      htmlRes.headers.get('content-security-policy'),
      "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'",
    );

    const privacyRes = await fetch(`${publicPrev.baseUrl}/privacy`);
    assert.equal(
      privacyRes.headers.get('content-security-policy'),
      "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'",
    );

    const exportHtmlRes = await fetch(`${publicPrev.baseUrl}/api/export/supporters.html?mode=live`);
    assert.equal(
      exportHtmlRes.headers.get('content-security-policy'),
      "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'none'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'",
    );

    const qrRes = await fetch(`${publicPrev.baseUrl}/api/qr.svg?mode=live`);
    assert.equal(qrRes.headers.get('content-security-policy'), "default-src 'none'; style-src 'unsafe-inline'");
  } finally {
    await publicPrev.stop();
  }
});

test('v1.2.0+: live-on-load bootstrap, auto-stream tips, single Panic Hide, Safety tab, and clean first screen', async () => {
  const srv = await startTestServer({ GOAL_TARGET_PI: '500' });
  try {
    // 1. /healthz reports the current release (v1.3.0)
    const health = await fetch(`${srv.baseUrl}/healthz`).then((r) => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.version, '1.3.0');

    // 2. Bootstrap seeds isolated session with 75.00 / 500.00 Pi, active +12.50 Pi popup, 4 supporters, 2 dust blocks
    const bootRes = await fetch(`${srv.baseUrl}/api/sim/bootstrap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(bootRes.status, 200);
    const cookie = extractSidCookie(bootRes);
    const bootJson = await bootRes.json();
    assert.equal(bootJson.ok, true);
    assert.equal(bootJson.seeded, true);
    assert.equal(bootJson.state.goal.currentPi, '75.00');
    assert.equal(bootJson.state.goal.targetPi, '500.00');
    assert.equal(bootJson.state.wall.active30dSupporters, 4);
    assert.equal(bootJson.state.queue.current.amountPi, '12.50');
    assert.equal(bootJson.state.queue.current.senderHandle, '@maya_builds');
    assert.equal(bootJson.state.shield.dustQuarantined, 2);
    assert.ok(bootJson.state.ticker.length >= 4);

    // Bootstrap is idempotent for same session and never contaminates LIVE
    const bootAgain = await fetch(`${srv.baseUrl}/api/sim/bootstrap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: '{}',
    }).then((r) => r.json());
    assert.equal(bootAgain.seeded, false);
    assert.equal(bootAgain.state.goal.currentPi, '75.00');

    const liveState = await fetch(`${srv.baseUrl}/api/state?mode=live`, {
      headers: { Cookie: cookie },
    }).then((r) => r.json());
    assert.equal(liveState.wall.totalRolling30dPi, '0.00');

    // 3. Auto-stream tip scenario adds fresh rotating tip
    const streamTip = await fetch(`${srv.baseUrl}/api/sim/scenario`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ scenarioId: 'live_stream_tip' }),
    }).then((r) => r.json());
    assert.equal(streamTip.ok, true);
    assert.equal(streamTip.summary.credited, 1);
    assert.equal(streamTip.summary.popupsQueued, 1);

    // 4. Stitch v4 Tip Page (/) and Creator Dashboard (/dashboard) invariants: single header Panic Hide, ON AIR, real QR, zero external CDN
    const tipHtml = await fetch(`${srv.baseUrl}/`).then((r) => r.text());
    assert.ok(tipHtml.includes('href="/dashboard"'), 'Public tip page must link to Creator dashboard');
    assert.ok(tipHtml.includes('0/28 bytes'), 'Public tip page must display 28-byte UTF-8 memo counter');
    assert.ok(!/<(?:script|link)[^>]+https?:\/\//i.test(tipHtml), 'Tip page must have zero external HTTP(S) script/stylesheet links');

    const html = await fetch(`${srv.baseUrl}/dashboard`).then((r) => r.text());
    const panicBtnMatches = html.match(/id="[^"]*panic[^"]*-btn"/g) || [];
    assert.deepEqual(panicBtnMatches, ['id="panic-hide-btn"'], 'Must have exactly ONE Panic Hide button in header');
    assert.ok(html.includes('id="nav-home"'));
    assert.ok(html.includes('id="nav-tips"'));
    assert.ok(html.includes('id="nav-overlay"'));
    assert.ok(html.includes('id="nav-shield"'));
    assert.ok(html.includes('id="nav-settings"'));
    assert.ok(html.includes('id="view-home"'));
    assert.ok(html.includes('id="view-overlay"'));
    assert.ok(html.includes('id="view-shield"'));
    assert.ok(html.includes('ON AIR'), 'Header must preserve PatronWall ON AIR identity');
    assert.ok(!html.includes('ON AIR STANDBY'));
    assert.ok(html.includes('<span id="on-air-label">ON AIR</span>'));
    assert.ok(html.includes('<span id="on-air-btn-label" class="sr-only">On Air Active</span>'));
    assert.ok(html.includes('Dust ≤0.001 Pi Blocked'));
    assert.ok(!html.includes('&lt;=0.001'));
    assert.ok(html.includes('PatronWall v1.3.0'));
    assert.ok(!html.includes('M12 22s8-4 8-10V5'), 'LockGuard shield SVG path must not appear');
    assert.ok(!html.includes(['cdn', 'tailwindcss', 'com'].join('.')), 'Zero external Tailwind CDN');
    assert.ok(!html.includes(['fonts', 'googleapis', 'com'].join('.')), 'Zero external Google Fonts CDN');
    assert.ok(!html.includes('Material Symbols'), 'Zero external Material Symbols CDN');
    assert.ok(!/<(?:script|link)[^>]+https?:\/\//i.test(html), 'No external HTTP(S) script or stylesheet links');

    for (const requiredToken of [
      'Settlement history',
      'Add to OBS',
      'Alert queue',
      'Dark Stream',
      'Chroma Green',
      'Transparent Grid',
      'Test Verified Tip',
      'Serial FIFO Queue',
      'Horizon SSE Stream',
      'Subscribe Live Firehose',
      '30-Day Renewal Streak Wall',
      'Creator Receive QR',
      '/api/qr.svg?mode=sim',
      '/overlay/alerts?embed=1&amp;mode=sim',
    ]) {
      assert.ok(html.includes(requiredToken), `Dashboard must include "${requiredToken}"`);
    }

    const favicon = await fetch(`${srv.baseUrl}/favicon.svg`).then((r) => r.text());
    assert.ok(favicon.includes('#EF4444'), 'Favicon must use broadcast red ON AIR dot');
    assert.ok(!favicon.includes('M16 4l9 3.5v7.5'), 'Favicon must not contain shield path');
  } finally {
    await srv.stop();
  }
});
