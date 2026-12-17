import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { loadConfig } from '../src/config.mjs';
import { consumeSseStream } from '../src/horizon/client.mjs';
import { createPatronWallApp } from '../src/server/app.mjs';
import { PatronWallDb } from '../src/storage/db.mjs';

const ROOT = process.cwd();
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
const PKG = JSON.parse(read('package.json'));

async function startTestServer(envOverrides = {}) {
  const db = new PatronWallDb(':memory:');
  const config = loadConfig({
    PREVIEW_MODE: 'true',
    CAMPAIGN_TITLE: 'v1.3.0 Live Canvas Test',
    GOAL_TARGET_PI: '500',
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
    baseUrl: `http://127.0.0.1:${port}`,
    async stop() {
      await app.close();
      db.close();
    },
  };
}

async function newSimSession(baseUrl) {
  const res = await fetch(`${baseUrl}/api/sim/bootstrap`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  const setCookie = res.headers.get('set-cookie') || '';
  const match = /(pw_preview_sid=[a-f0-9]+)/.exec(setCookie);
  await res.json();
  return match ? match[1] : '';
}

function postJson(url, cookie, body) {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify(body),
  }).then((r) => r.json());
}

test('v1.3.0: version is consistent across package.json, /healthz, footer, SoloHost compose, submission.yaml and README', async () => {
  assert.equal(PKG.version, '1.3.0');
  const srv = await startTestServer();
  try {
    const health = await fetch(`${srv.baseUrl}/healthz`).then((r) => r.json());
    assert.equal(health.version, PKG.version);
    const html = await fetch(`${srv.baseUrl}/dashboard`).then((r) => r.text());
    assert.ok(html.includes(`PatronWall v${PKG.version} · OBS Broadcast Studio`));
  } finally {
    await srv.stop();
  }
  assert.ok(read('solohost/docker-compose.yml').includes(`image: ghcr.io/crypto-mma/patronwall:v${PKG.version}`));
  const submission = read('submission.yaml');
  assert.ok(submission.includes(`version: "${PKG.version}"`));
  assert.ok(submission.includes(`ghcr_image: ghcr.io/crypto-mma/patronwall:v${PKG.version}`));
  assert.ok(read('README.md').startsWith(`# PatronWall v${PKG.version}`));
});

test('v1.3.0: Live Canvas is a 1-click stage backdrop next to Dark Stream, Chroma Green and Transparent Grid', async () => {
  const srv = await startTestServer();
  try {
    const html = await fetch(`${srv.baseUrl}/dashboard`).then((r) => r.text());
    const backdrops = [...html.matchAll(/data-stage-bg="([a-z]+)"/g)].map((m) => m[1]);
    assert.deepEqual(backdrops, ['dark', 'chroma', 'grid', 'live']);
    assert.ok(html.includes('Live Canvas'));

    const monitorStart = html.indexOf('id="obs-monitor"');
    const canvasIdx = html.indexOf('id="live-canvas"');
    const alertsIframeIdx = html.indexOf('id="stage-iframe-alerts"');
    assert.ok(monitorStart > 0 && canvasIdx > monitorStart && canvasIdx < alertsIframeIdx, 'Canvas must sit inside the monitor, under the overlay iframes');
    assert.ok(/<canvas id="live-canvas"[^>]*hidden/.test(html), 'Canvas stays hidden until Live Canvas is selected');
    assert.ok(html.includes('OBS Browser Source · /overlay/alerts · 1280x720 · transparent'));
    assert.ok(html.includes('id="copy-obs-btn"'));
    assert.ok(html.includes('data-drill-scenario="spam_wave"'));
    assert.ok(html.includes('data-drill-scenario="xss_phishing"'));

    // Single header Panic Hide stays the only panic control.
    const panicBtnMatches = html.match(/id="[^"]*panic[^"]*-btn"/g) || [];
    assert.deepEqual(panicBtnMatches, ['id="panic-hide-btn"']);

    // Local scripts only, live-canvas.js loads before studio.js.
    const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(scripts, ['/live-canvas.js', '/studio.js']);
  } finally {
    await srv.stop();
  }
});

test('v1.3.0: /live-canvas.js is served locally and contains no network calls, external URLs or unsafe DOM sinks', async () => {
  const srv = await startTestServer();
  try {
    const res = await fetch(`${srv.baseUrl}/live-canvas.js`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /application\/javascript/);
    const js = await res.text();
    assert.ok(js.includes("getContext('2d')"));
    assert.ok(js.includes('requestAnimationFrame'));
    for (const banned of ['http://', 'https://', 'fetch(', 'XMLHttpRequest', 'import(', 'new Image', 'eval(']) {
      assert.ok(!js.includes(banned), `live-canvas.js must not contain ${banned}`);
    }
    const sinks = [['inner', 'HTML'], ['outer', 'HTML'], ['document', '.write']].map((p) => p.join(''));
    for (const sink of sinks) assert.ok(!js.includes(sink));
  } finally {
    await srv.stop();
  }
});

test('v1.3.0: Live Canvas renderer draws frames, then stops cleanly (vm smoke test with a fake 2D context)', () => {
  const calls = { fillRect: 0, arc: 0, fillText: 0 };
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({}, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => gradient;
      return (...args) => {
        if (prop in calls) calls[prop] += 1;
        return args.length;
      };
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  });
  const canvas = {
    width: 0,
    height: 0,
    dataset: {},
    getContext: (kind) => (kind === '2d' ? ctx : null),
    getBoundingClientRect: () => ({ width: 960, height: 540 }),
  };
  const frames = [];
  let clock = 0;
  const sandbox = {
    window: {
      devicePixelRatio: 1,
      requestAnimationFrame: (cb) => {
        frames.push(cb);
        return frames.length;
      },
      cancelAnimationFrame: () => {},
    },
    performance: { now: () => clock },
    Math,
    String,
    Number,
  };
  vm.createContext(sandbox);
  vm.runInContext(read('public/live-canvas.js'), sandbox);
  const api = sandbox.window.PatronWallLiveCanvas;
  assert.equal(typeof api.start, 'function');
  assert.equal(api.start(canvas), true);
  assert.equal(api.isRunning(), true);
  for (let i = 0; i < 3; i += 1) {
    clock += 33;
    frames.shift()(clock);
  }
  assert.equal(canvas.width, 960);
  assert.equal(canvas.height, 540);
  assert.ok(calls.fillRect > 50 && calls.arc > 50 && calls.fillText >= 4, 'Scene, game objects and HUD must be drawn');
  api.stop();
  assert.equal(api.isRunning(), false);
  assert.equal(canvas.dataset.running, 'false');
});

test('v1.3.0: /overlay/alerts stays alpha-transparent over the Live Canvas and Panic Hide does not black out the stream', () => {
  const overlayCss = read('public/overlays/overlay.css');
  assert.match(overlayCss, /html, body \{[^}]*background: transparent;/);
  const alertsHtml = read('public/overlays/alerts.html');
  assert.ok(!/<body[^>]*style=/.test(alertsHtml), 'alerts body must not carry an inline background');

  const studioCss = read('public/styles.css');
  assert.match(studioCss, /\.stage-iframe \{[^}]*background: transparent;/);
  assert.match(studioCss, /\.stage-live-canvas \{[^}]*z-index: 0;/);
  const liveVeil = studioCss.match(/\.stage-monitor\.bg-live \.panic-veil \{([^}]*)\}/);
  assert.ok(liveVeil, 'Live Canvas mode must restyle the panic veil');
  assert.match(liveVeil[1], /inset: auto/, 'Live mode veil is a compact pill, not a full-stage blackout');
});

test('v1.3.0: Shield drill over the live stream: dust and XSS/phishing never reach the overlay SSE feed', async () => {
  const srv = await startTestServer();
  try {
    const cookie = await newSimSession(srv.baseUrl);
    const sseAbort = new AbortController();
    const queueFrames = [];
    const sseRes = await fetch(`${srv.baseUrl}/api/overlay/stream?mode=sim`, {
      headers: { Accept: 'text/event-stream', Cookie: cookie },
      signal: sseAbort.signal,
    });
    assert.equal(sseRes.status, 200);
    const pump = consumeSseStream(sseRes.body, {
      signal: sseAbort.signal,
      idleTimeoutMs: 10_000,
      onEvent: ({ event, data }) => {
        if (event === 'queue') queueFrames.push(data);
      },
    }).catch(() => {});
    await new Promise((r) => setTimeout(r, 40));

    const dust = await postJson(`${srv.baseUrl}/api/sim/scenario`, cookie, { scenarioId: 'spam_wave' });
    assert.equal(dust.ok, true);
    assert.equal(dust.summary.quarantined, 5);
    assert.equal(dust.summary.popupsQueued, 0);

    const xss = await postJson(`${srv.baseUrl}/api/sim/scenario`, cookie, { scenarioId: 'xss_phishing' });
    assert.equal(xss.ok, true);
    assert.equal(xss.summary.memoFiltered, 1);
    assert.equal(xss.summary.popupsQueued, 1);

    // Advance the serial FIFO queue so the XSS tip becomes the on-screen alert card.
    const skipped = await postJson(`${srv.baseUrl}/api/queue/action`, cookie, { mode: 'sim', action: 'skip' });
    assert.equal(skipped.queue.current.amountPi, '2.50');
    assert.equal(skipped.queue.current.memoFiltered, true);
    assert.equal(skipped.queue.current.displayMemo, '[Message Filtered]');

    await new Promise((r) => setTimeout(r, 80));
    sseAbort.abort();
    await pump;

    assert.ok(queueFrames.length > 0, 'Overlay SSE must deliver queue frames');
    const overlayText = queueFrames.join('\n').toLowerCase();
    for (const leak of ['<script', 'pigcv', 'https://', '0.0003140']) {
      assert.ok(!overlayText.includes(leak), `Overlay SSE must not carry "${leak}"`);
    }
    assert.ok(overlayText.includes('[message filtered]'), 'XSS memo is replaced before it reaches the overlay');

    // The same rule the Studio drill readout uses: 0 leak markers in queue + ticker surfaces.
    const surfaces = JSON.stringify([skipped.queue, xss.state.ticker]).toLowerCase();
    for (const marker of ['<script', 'pigcv', 'https://', 'airdrop']) {
      assert.ok(!surfaces.includes(marker), `Studio overlay surfaces must not include ${marker}`);
    }
  } finally {
    await srv.stop();
  }
});

test('v1.3.0: 1-click Panic Hide clears overlays (STANDBY + Go On Air) and 1-click restore brings them back', async () => {
  const srv = await startTestServer();
  try {
    const cookie = await newSimSession(srv.baseUrl);
    const hidden = await postJson(`${srv.baseUrl}/api/queue/action`, cookie, { mode: 'sim', action: 'panic_toggle' });
    assert.equal(hidden.queue.panicHidden, true);
    const restored = await postJson(`${srv.baseUrl}/api/queue/action`, cookie, { mode: 'sim', action: 'panic_toggle' });
    assert.equal(restored.queue.panicHidden, false);
  } finally {
    await srv.stop();
  }
  const studio = read('public/studio.js');
  assert.ok(studio.includes("onAir ? 'ON AIR' : 'STANDBY'"));
  assert.ok(studio.includes("onAir ? 'On Air Active' : 'Go On Air'"));
  assert.ok(studio.includes("if (params.get('stage') === 'live') setStageBg('live');"));
});

test('v1.3.0: /api/bench, README.md and submission.yaml match bench/results.json exactly', async () => {
  const bench = JSON.parse(read('bench/results.json'));
  const partC = bench.partC_simulated150EventHarness;
  const partD = bench.partD_testSuite;
  assert.equal(bench.releaseVersion, PKG.version);
  assert.equal(partD.source, 'NODE_TEST_RUNNER');
  assert.ok(partD.tests >= 40, 'Measured suite must hold at least 40 tests');
  // partD records the suite run made by `make bench`; its all-pass gate lives in `make submit-check`
  // (asserting it here would make this test depend on its own previous result).
  assert.equal(partC.observed.falseBroadcastExposureCount, 0);

  const srv = await startTestServer();
  try {
    const api = await fetch(`${srv.baseUrl}/api/bench`).then((r) => r.json());
    assert.equal(api.ok, true);
    assert.deepEqual(api.bench.sseLatencyMs, {
      samples: partC.sseLatencyMs.samples,
      p50: partC.sseLatencyMs.p50,
      p95: partC.sseLatencyMs.p95,
      max: partC.sseLatencyMs.max,
    });
    assert.equal(api.bench.actualStroops, partC.observed.actualStroops);
    assert.deepEqual(api.bench.tests, { pass: partD.pass, total: partD.tests, fail: partD.fail });
  } finally {
    await srv.stop();
  }

  const readme = read('README.md');
  const submission = read('submission.yaml');
  const lat = partC.sseLatencyMs;
  for (const token of [`${lat.p50}ms`, `${lat.p95}ms`, `${lat.max}ms`, `${partD.pass}/${partD.tests}`]) {
    assert.ok(readme.includes(token), `README.md must include ${token}`);
  }
  for (const line of [
    `sse_latency_p50_ms: ${lat.p50}`,
    `sse_latency_p95_ms: ${lat.p95}`,
    `sse_latency_max_ms: ${lat.max}`,
    `tests_passed: ${partD.pass}`,
    `tests_total: ${partD.tests}`,
    `false_broadcast_exposures: ${partC.observed.falseBroadcastExposureCount}`,
  ]) {
    assert.ok(submission.includes(line), `submission.yaml must include "${line}"`);
  }
});
