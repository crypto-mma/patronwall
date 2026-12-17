import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

import { loadConfig, normalizeCreatorHandle, parsePresetAmounts } from '../src/config.mjs';
import { deriveTestPublicKey } from '../src/crypto/strkey.mjs';
import { clampMemoToBytes, memoByteLength, PI_MEMO_MAX_BYTES, validateTipMemo } from '../src/domain/memo.mjs';
import { buildBootstrapEvents, buildScenarioEvents, SCENARIO_CATALOG } from '../src/domain/scenarios.mjs';
import { createPatronWallApp } from '../src/server/app.mjs';
import { PatronWallDb } from '../src/storage/db.mjs';

const ROOT = process.cwd();
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');

async function startTestServer(envOverrides = {}, appOverrides = {}) {
  const db = new PatronWallDb(':memory:');
  const config = loadConfig({
    PREVIEW_MODE: 'true',
    CAMPAIGN_TITLE: 'PatronWall Live Broadcast Preview',
    GOAL_TARGET_PI: '500',
    DUST_QUARANTINE_PI: '0.001',
    MIN_ALERT_PI: '0.1',
    ALERT_DURATION_MS: '5000',
    BANNED_WORDS: 'pigcv,314159,airdrop',
    ...envOverrides,
  });
  const app = createPatronWallApp({ config, db, autoStartStream: false, previewSettleMs: 60, ...appOverrides });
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

test('v4 memo: enforces strict 28-byte UTF-8 limit across ASCII, Korean, and emoji in server and browser helpers', () => {
  assert.equal(PI_MEMO_MAX_BYTES, 28);

  // ASCII 28 bytes passes, 29 fails
  assert.equal(validateTipMemo('a'.repeat(28)).ok, true);
  assert.equal(validateTipMemo('a'.repeat(29)).ok, false);
  assert.equal(validateTipMemo('a'.repeat(29)).code, 'MEMO_TOO_LONG');

  // Korean: 3 bytes per syllable -> 9 chars = 27 bytes OK, 10 chars = 30 bytes rejected & clamped to 9 chars
  const ko9 = '가나다라마바사아자';
  const ko10 = '가나다라마바사아자차';
  assert.equal(memoByteLength(ko9), 27);
  assert.equal(memoByteLength(ko10), 30);
  assert.equal(validateTipMemo(ko9).ok, true);
  assert.equal(validateTipMemo(ko10).ok, false);
  assert.equal(clampMemoToBytes(ko10), ko9);
  assert.equal(memoByteLength(clampMemoToBytes(ko10)), 27);

  // Emoji: 4 bytes each -> 7 = 28 bytes OK, 8 = 32 bytes rejected & clamped to 7
  const em7 = '🎉'.repeat(7);
  const em8 = '🎉'.repeat(8);
  assert.equal(memoByteLength(em7), 28);
  assert.equal(memoByteLength(em8), 32);
  assert.equal(validateTipMemo(em7).ok, true);
  assert.equal(validateTipMemo(em8).ok, false);
  assert.equal(clampMemoToBytes(em8), em7);

  // Browser helper public/pi-memo.js must match server rules identically
  const sandbox = { window: {}, TextEncoder, Intl };
  vm.runInNewContext(read('public/pi-memo.js'), sandbox);
  const browserMemo = sandbox.window.PatronWallMemo;
  assert.equal(browserMemo.PI_MEMO_MAX_BYTES, 28);
  assert.equal(browserMemo.memoByteLength(ko10), 30);
  assert.equal(browserMemo.clampMemoToBytes(ko10), ko9);
  assert.equal(browserMemo.clampMemoToBytes(em8), em7);

  // Every built-in preview/scenario memo must be <= 28 UTF-8 bytes
  const bootstrap = buildBootstrapEvents();
  for (const rec of bootstrap.records) {
    const memo = rec.transaction?.memo || '';
    assert.ok(memoByteLength(memo) <= 28, `Bootstrap memo exceeds 28 bytes: "${memo}" (${memoByteLength(memo)}B)`);
  }
  for (const sc of SCENARIO_CATALOG) {
    const bundle = buildScenarioEvents(sc.id, 1);
    for (const rec of bundle.records) {
      const memo = rec.transaction?.memo || '';
      assert.ok(memoByteLength(memo) <= 28, `Scenario ${sc.id} memo exceeds 28 bytes: "${memo}" (${memoByteLength(memo)}B)`);
    }
  }
});

test('v4 tip intent & preview settlement: validates 28-byte memos and transitions checking -> verified / not_shown', async () => {
  const srv = await startTestServer();
  try {
    const init = await fetch(`${srv.baseUrl}/api/state?mode=sim`);
    const cookie = extractSidCookie(init);

    // Reject 30-byte Korean memo on /api/tip/intent
    const badMemo = await fetch(`${srv.baseUrl}/api/tip/intent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ mode: 'sim', amountPi: '12.50', memo: '가나다라마바사아자차' }),
    });
    assert.equal(badMemo.status, 400);
    assert.equal((await badMemo.json()).code, 'MEMO_TOO_LONG');

    // Valid intent returns non-custodial details & SVG QR URL
    const goodIntent = await fetch(`${srv.baseUrl}/api/tip/intent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ mode: 'sim', amountPi: '12.50', memo: '감사합니다!' }),
    });
    assert.equal(goodIntent.status, 200);
    const intentJson = await goodIntent.json();
    assert.equal(intentJson.amountPi, '12.50');
    assert.equal(intentJson.platformFeePi, '0');
    assert.equal(intentJson.qrSvgUrl, '/api/qr.svg?mode=sim');
    assert.equal(intentJson.memoBytes, 16);

    // 1. Verified preview tip: checking -> verified
    const simRes = await fetch(`${srv.baseUrl}/api/sim/tip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ amountPi: '12.50', memo: 'Nice stream!' }),
    });
    assert.equal(simRes.status, 202);
    const simJson = await simRes.json();
    assert.match(simJson.txHash, /^[a-f0-9]{64}$/);

    const checking = await fetch(`${srv.baseUrl}/api/tx/${simJson.txHash}?mode=sim`, {
      headers: { Cookie: cookie },
    }).then((r) => r.json());
    assert.equal(checking.state, 'checking');
    assert.equal(checking.simulated, true);

    await new Promise((r) => setTimeout(r, 110));
    const verified = await fetch(`${srv.baseUrl}/api/tx/${simJson.txHash}?mode=sim`, {
      headers: { Cookie: cookie },
    }).then((r) => r.json());
    assert.equal(verified.state, 'verified');
    assert.equal(verified.credited, true);
    assert.equal(verified.steps.shown, 'done');
    assert.equal(verified.amountPi, '12.50');

    // 2. Below-alert-threshold preview tip (0.05 Pi): not_shown, credited=true
    const smallRes = await fetch(`${srv.baseUrl}/api/sim/tip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ amountPi: '0.05', memo: 'Small tip' }),
    }).then((r) => r.json());
    await new Promise((r) => setTimeout(r, 110));
    const belowMin = await fetch(`${srv.baseUrl}/api/tx/${smallRes.txHash}?mode=sim`, {
      headers: { Cookie: cookie },
    }).then((r) => r.json());
    assert.equal(belowMin.state, 'not_shown');
    assert.equal(belowMin.reason, 'BELOW_ALERT_THRESHOLD');
    assert.equal(belowMin.credited, true);

    // 3. Dust preview tip (0.001 Pi): not_shown, DUST_QUARANTINE, credited=false
    const dustRes = await fetch(`${srv.baseUrl}/api/sim/tip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ amountPi: '0.001', memo: '' }),
    }).then((r) => r.json());
    await new Promise((r) => setTimeout(r, 110));
    const dust = await fetch(`${srv.baseUrl}/api/tx/${dustRes.txHash}?mode=sim`, {
      headers: { Cookie: cookie },
    }).then((r) => r.json());
    assert.equal(dust.state, 'not_shown');
    assert.equal(dust.reason, 'DUST_QUARANTINE');
    assert.equal(dust.credited, false);
  } finally {
    await srv.stop();
  }
});

test('v4 GET /api/tx/:hash live Horizon read-only lookup handles 400, 404 checking, verified, and wrong-recipient', async () => {
  const creator = deriveTestPublicKey('v4-horizon-creator');
  const sender = deriveTestPublicKey('v4-horizon-sender');
  const other = deriveTestPublicKey('v4-horizon-other');
  const hashPending = '1'.repeat(64);
  const hashVerified = '2'.repeat(64);
  const hashWrong = '3'.repeat(64);

  const fakeFetch = async (url) => {
    const u = String(url);
    if (u.includes(hashPending)) {
      return { status: 404, ok: false, json: async () => ({}) };
    }
    if (u.includes(hashVerified)) {
      return {
        status: 200,
        ok: true,
        json: async () => ({
          _embedded: {
            records: [
              {
                id: '9001',
                type: 'payment',
                asset_type: 'native',
                transaction_successful: true,
                from: sender,
                to: creator,
                amount: '5.0000000',
                created_at: new Date().toISOString(),
                transaction: { hash: hashVerified, ledger: 30300001, memo_type: 'text', memo: 'On-chain hello' },
              },
            ],
          },
        }),
      };
    }
    if (u.includes(hashWrong)) {
      return {
        status: 200,
        ok: true,
        json: async () => ({
          _embedded: {
            records: [
              {
                id: '9002',
                type: 'payment',
                asset_type: 'native',
                transaction_successful: true,
                from: sender,
                to: other,
                amount: '5.0000000',
                created_at: new Date().toISOString(),
                transaction: { hash: hashWrong, ledger: 30300002, memo_type: 'text', memo: 'Wrong target' },
              },
            ],
          },
        }),
      };
    }
    return { status: 404, ok: false, json: async () => ({}) };
  };

  const srv = await startTestServer({ CREATOR_ADDRESS: creator }, { fetchImpl: fakeFetch });
  try {
    const bad = await fetch(`${srv.baseUrl}/api/tx/not-a-hash`);
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).code, 'INVALID_TX_HASH');

    const pending = await fetch(`${srv.baseUrl}/api/tx/${hashPending}`).then((r) => r.json());
    assert.equal(pending.state, 'checking');
    assert.equal(pending.reason, 'NOT_FOUND_YET');

    const verified = await fetch(`${srv.baseUrl}/api/tx/${hashVerified}`).then((r) => r.json());
    assert.equal(verified.state, 'verified');
    assert.equal(verified.amountPi, '5.00');
    assert.equal(verified.ledger, 30300001);
    assert.equal(verified.simulated, false);
    assert.ok(verified.explorerUrl.includes(hashVerified));

    const wrong = await fetch(`${srv.baseUrl}/api/tx/${hashWrong}`).then((r) => r.json());
    assert.equal(wrong.state, 'not_shown');
    assert.equal(wrong.reason, 'NO_PAYMENT_TO_CREATOR');
  } finally {
    await srv.stop();
  }
});

test('v4 creator profile settings validate handle/presets and preserve Zero-Secret guard', async () => {
  assert.equal(normalizeCreatorHandle('studio_one'), '@studio_one');
  assert.equal(normalizeCreatorHandle('@studio.one'), '@studio.one');
  assert.equal(normalizeCreatorHandle('bad handle!'), null);
  assert.deepEqual(parsePresetAmounts('2, 10, 25'), [20_000_000n, 100_000_000n, 250_000_000n]);
  assert.equal(parsePresetAmounts('0, 5'), null);

  const srv = await startTestServer();
  try {
    const okRes = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        creatorName: 'Open Pi Studio',
        creatorHandle: 'open_pi',
        creatorBio: 'Streaming open-source Pi tools',
        presetAmountsPi: '2, 5, 15, 50',
      }),
    });
    assert.equal(okRes.status, 200);
    const json = await okRes.json();
    assert.equal(json.state.creator.name, 'Open Pi Studio');
    assert.equal(json.state.creator.handle, '@open_pi');
    assert.equal(json.state.creator.bio, 'Streaming open-source Pi tools');
    assert.deepEqual(json.state.creator.presetAmountsPi, ['2.00', '5.00', '15.00', '50.00']);

    const badSecretBio = await fetch(`${srv.baseUrl}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        creatorBio: 'abandon ability able about above absent absorb abstract absurd abuse access accident',
      }),
    });
    assert.equal(badSecretBio.status, 400);
    assert.equal((await badSecretBio.json()).code, 'SECRET_KEY_REJECTED');
  } finally {
    await srv.stop();
  }
});

test('v4 OBS overlay & Zero-CDN checks: >=18px Verified badge, no 0ms XSS jargon, local Public Sans font', async () => {
  const overlayCss = read('public/overlays/overlay.css');
  assert.match(overlayCss, /\.alert-verified-pill \{[^}]*font-size:\s*18px;/);
  assert.ok(!overlayCss.includes(['fonts', 'googleapis', 'com'].join('.')));
  assert.ok(overlayCss.includes('/fonts/public-sans-latin-wght.woff2'));

  const alertsHtml = read('public/overlays/alerts.html');
  assert.ok(alertsHtml.includes('Verified on Pi Mainnet · 0% fee'));
  assert.ok(!alertsHtml.includes('0ms XSS'));

  const overlayJs = read('public/overlays/overlay.js');
  assert.ok(!overlayJs.includes('0ms XSS'));

  const srv = await startTestServer();
  try {
    const fontRes = await fetch(`${srv.baseUrl}/fonts/public-sans-latin-wght.woff2`);
    assert.equal(fontRes.status, 200);
    assert.equal(fontRes.headers.get('content-type'), 'font/woff2');
    const bytes = await fontRes.arrayBuffer();
    assert.ok(bytes.byteLength > 10_000, 'Bundled Public Sans woff2 must be non-empty');
  } finally {
    await srv.stop();
  }
});
