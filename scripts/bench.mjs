#!/usr/bin/env node
/**
 * PatronWall Benchmark & Mainnet Evidence Harness (`make bench`).
 *
 * Part A (LIVE MAINNET): Real Horizon native SSE (?join=transactions) connection,
 *   inline memo check, and cursor / Last-Event-ID replay verification.
 * Part B (LIVE MAINNET CENSUS >= 1,000 payments): Paginated real Pi Mainnet
 *   /payments?order=desc&limit=200&join=transactions recording exact ledger range,
 *   UTC window, dust (<=0.001 Pi) %, phishing/URL %, and no-memo % distribution.
 * Part C (SIMULATED 150-EVENT DETERMINISTIC HARNESS): Mixed events (normal tips,
 *   multi-op tx, self-transfers, create_account, 40x 0.0003140 Pi spam, 10x XSS/URL
 *   injection, 15x reconnect cursor duplicates) verifying 0/150 (0%) false broadcast
 *   exposure and SSE-to-overlay p50/p95 latency (target p95 <= 150ms).
 *
 * Writes results to bench/results.json.
 */
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { loadConfig } from '../src/config.mjs';
import { deriveTestPublicKey } from '../src/crypto/strkey.mjs';
import { evaluatePaymentShield, inspectMemo } from '../src/domain/shield.mjs';
import { parsePiToStroops } from '../src/domain/stroops.mjs';
import { consumeSseStream, extractHorizonMeta } from '../src/horizon/client.mjs';
import { createPatronWallApp } from '../src/server/app.mjs';
import { PatronWallDb } from '../src/storage/db.mjs';

const HORIZON_URL = (process.env.HORIZON_URL || 'https://api.mainnet.minepi.com').replace(/\/+$/, '');
const CENSUS_TARGET = Number.parseInt(process.env.BENCH_CENSUS_COUNT || '1000', 10);
const RESULTS_PATH = path.resolve(process.cwd(), 'bench/results.json');

function percentile(sortedValues, p) {
  if (sortedValues.length === 0) return 0;
  const idx = Math.min(sortedValues.length - 1, Math.max(0, Math.ceil((p / 100) * sortedValues.length) - 1));
  return Number(sortedValues[idx].toFixed(3));
}

function pct(part, total) {
  if (!total) return 0;
  return Number(((part / total) * 100).toFixed(2));
}

/**
 * Part A: Connect to real Pi Mainnet Horizon native SSE (?join=transactions),
 * capture live frames, then verify cursor / Last-Event-ID replay continuity.
 */
async function runPartALiveSse() {
  console.log('[Part A] Connecting to live Pi Mainnet Horizon SSE (?join=transactions)...');

  // Seed cursor from 8 payments back so SSE immediately delivers real mainnet frames with ?join=transactions
  const seedRes = await fetch(`${HORIZON_URL}/payments?order=desc&limit=10&join=transactions`, {
    headers: { Accept: 'application/json' },
  });
  if (!seedRes.ok) {
    throw new Error(`Part A seed fetch failed: HTTP ${seedRes.status}`);
  }
  const seedJson = await seedRes.json();
  const seedRecords = seedJson?._embedded?.records || [];
  if (seedRecords.length < 2) {
    throw new Error('Part A seed returned fewer than 2 mainnet records');
  }
  const startCursor = seedRecords[seedRecords.length - 1].paging_token;

  const received = [];
  const sseController = new AbortController();
  const sseTimeout = setTimeout(() => sseController.abort(), 15_000);

  const tStart = performance.now();
  try {
    const sseRes = await fetch(
      `${HORIZON_URL}/payments?cursor=${encodeURIComponent(startCursor)}&join=transactions`,
      {
        headers: {
          Accept: 'text/event-stream',
          'Last-Event-ID': startCursor,
        },
        signal: sseController.signal,
      },
    );
    if (!sseRes.ok || !sseRes.body) {
      throw new Error(`Part A SSE HTTP ${sseRes.status}`);
    }

    await consumeSseStream(sseRes.body, {
      signal: sseController.signal,
      idleTimeoutMs: 12_000,
      onEvent: ({ event, id, data }) => {
        if (event === 'open' || event === 'close' || data === '"hello"' || data === '"byebye"') return;
        let rec;
        try {
          rec = JSON.parse(data);
        } catch {
          return;
        }
        if (!rec || !rec.type) return;
        const meta = extractHorizonMeta(rec);
        received.push({
          id: id || meta.pagingToken,
          pagingToken: meta.pagingToken,
          ledger: meta.ledger,
          type: rec.type,
          assetType: rec.asset_type || null,
          amount: rec.amount || null,
          hasJoinedTransaction: Boolean(rec.transaction && typeof rec.transaction === 'object'),
          memoType: rec.transaction?.memo_type || null,
          hasInlineMemo: typeof rec.transaction?.memo === 'string' && rec.transaction.memo.length > 0,
          createdAt: meta.createdAt,
        });
        if (received.length >= 5) {
          sseController.abort();
        }
      },
    });
  } catch (err) {
    if (err?.name !== 'AbortError' && received.length === 0) {
      throw err;
    }
  } finally {
    clearTimeout(sseTimeout);
  }
  const sseElapsedMs = Number((performance.now() - tStart).toFixed(1));

  // Verify Last-Event-ID / cursor replay from the 2nd received event returns strictly newer events
  let replayVerified = false;
  let replayOverlapCount = 0;
  let replayReturnedCount = 0;
  if (received.length >= 3) {
    const replayCursor = received[1].pagingToken;
    const replayController = new AbortController();
    const replayTimeout = setTimeout(() => replayController.abort(), 10_000);
    const replayEvents = [];
    try {
      const replayRes = await fetch(
        `${HORIZON_URL}/payments?cursor=${encodeURIComponent(replayCursor)}&join=transactions`,
        {
          headers: {
            Accept: 'text/event-stream',
            'Last-Event-ID': replayCursor,
          },
          signal: replayController.signal,
        },
      );
      if (replayRes.ok && replayRes.body) {
        await consumeSseStream(replayRes.body, {
          signal: replayController.signal,
          idleTimeoutMs: 8000,
          onEvent: ({ event, id, data }) => {
            if (event === 'open' || event === 'close' || data === '"hello"' || data === '"byebye"') return;
            try {
              const rec = JSON.parse(data);
              if (rec && rec.paging_token) {
                replayEvents.push(id || rec.paging_token);
                if (replayEvents.length >= 2) replayController.abort();
              }
            } catch {}
          },
        });
      }
    } catch (err) {
      if (err?.name !== 'AbortError') throw err;
    } finally {
      clearTimeout(replayTimeout);
    }

    replayReturnedCount = replayEvents.length;
    const expectedNext = received[2].pagingToken;
    replayOverlapCount = replayEvents.filter((tok) => tok === replayCursor).length;
    replayVerified = replayEvents.length > 0 && replayEvents[0] === expectedNext && replayOverlapCount === 0;
  }

  const joinedCount = received.filter((r) => r.hasJoinedTransaction).length;
  const inlineMemoCount = received.filter((r) => r.hasInlineMemo).length;

  console.log(
    `[Part A] Captured ${received.length} live mainnet SSE events in ${sseElapsedMs}ms (join=transactions: ${joinedCount}/${received.length}, inline memos: ${inlineMemoCount}, cursor replay verified: ${replayVerified})`,
  );

  return {
    source: 'LIVE_PI_MAINNET_HORIZON_SSE',
    endpoint: `${HORIZON_URL}/payments?cursor=...&join=transactions`,
    measuredAtUtc: new Date().toISOString(),
    eventsCaptured: received.length,
    elapsedMs: sseElapsedMs,
    joinedTransactionObjects: joinedCount,
    inlineMemoEvents: inlineMemoCount,
    cursorReplayVerified: replayVerified,
    replayReturnedCount,
    replayOverlapCount,
    sampleLedgers: received.map((r) => r.ledger).filter((n) => n > 0),
    sampleTimestampsUtc: received.map((r) => r.createdAt),
  };
}

/**
 * Part B: Large-sample real Pi Mainnet census (>= 1,000 payments) with explicit ledger & UTC bounds.
 */
async function runPartBMainnetCensus(targetCount) {
  console.log(`[Part B] Running live Pi Mainnet census (target >= ${targetCount} payments)...`);
  const allRecords = [];
  let nextUrl = `${HORIZON_URL}/payments?order=desc&limit=200&join=transactions`;
  let pagesFetched = 0;

  while (allRecords.length < targetCount && nextUrl && pagesFetched < 15) {
    const res = await fetch(nextUrl, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      throw new Error(`Part B census page ${pagesFetched + 1} failed: HTTP ${res.status}`);
    }
    const json = await res.json();
    const records = json?._embedded?.records || [];
    if (records.length === 0) break;
    allRecords.push(...records);
    pagesFetched += 1;
    nextUrl = json?._links?.next?.href || null;
  }

  const sample = allRecords.slice(0, Math.max(targetCount, allRecords.length));
  const dustThreshold = 10_000n; // 0.001 Pi
  const exactSpamAmount = 3_140n; // 0.0003140 Pi

  let nativePaymentCount = 0;
  let createAccountCount = 0;
  let otherOpCount = 0;
  let dustCount = 0;
  let exact0003140Count = 0;
  let phishingUrlMemoCount = 0;
  let xssMemoCount = 0;
  let noMemoCount = 0;
  let nonEmptyMemoCount = 0;

  let minLedger = Number.POSITIVE_INFINITY;
  let maxLedger = 0;
  let startUtc = null;
  let endUtc = null;

  for (const rec of sample) {
    const meta = extractHorizonMeta(rec);
    if (meta.ledger > 0) {
      if (meta.ledger < minLedger) minLedger = meta.ledger;
      if (meta.ledger > maxLedger) maxLedger = meta.ledger;
    }
    if (!startUtc || meta.createdAt < startUtc) startUtc = meta.createdAt;
    if (!endUtc || meta.createdAt > endUtc) endUtc = meta.createdAt;

    const rawMemo = typeof rec.transaction?.memo === 'string' ? rec.transaction.memo : '';
    if (rawMemo.trim().length === 0) {
      noMemoCount += 1;
    } else {
      nonEmptyMemoCount += 1;
    }

    const memoCheck = inspectMemo(rawMemo, ['pigcv', '314159', 'airdrop']);
    if (memoCheck.hasUrlOrPhishing || memoCheck.hasBannedWord) {
      phishingUrlMemoCount += 1;
    }
    if (memoCheck.hasXss) {
      xssMemoCount += 1;
    }

    if (rec.type === 'payment' && rec.asset_type === 'native') {
      nativePaymentCount += 1;
      try {
        const stroops = parsePiToStroops(rec.amount);
        if (stroops <= dustThreshold) dustCount += 1;
        if (stroops === exactSpamAmount) exact0003140Count += 1;
      } catch {}
    } else if (rec.type === 'create_account') {
      createAccountCount += 1;
    } else {
      otherOpCount += 1;
    }
  }

  const total = sample.length;
  const result = {
    source: 'LIVE_PI_MAINNET_HORIZON_REST',
    measuredAtUtc: new Date().toISOString(),
    pagesFetched,
    sampleSize: total,
    startLedger: Number.isFinite(minLedger) ? minLedger : 0,
    endLedger: maxLedger,
    startUtc,
    endUtc,
    nativePaymentCount,
    createAccountCount,
    otherOpCount,
    dustLe0001PiCount: dustCount,
    dustLe0001PiPercent: pct(dustCount, nativePaymentCount || total),
    exact0003140PiCount: exact0003140Count,
    phishingUrlMemoCount,
    phishingUrlMemoPercent: pct(phishingUrlMemoCount, total),
    xssMemoCount,
    noMemoCount,
    noMemoPercent: pct(noMemoCount, total),
    nonEmptyMemoCount,
    nonEmptyMemoPercent: pct(nonEmptyMemoCount, total),
    windowVarianceNote:
      'Mainnet dust, phishing-URL memo, and no-memo ratios vary across ledger windows; PatronWall keeps its 5-Layer Broadcast Shield permanently armed across both quiet and bursty traffic.',
  };

  console.log(
    `[Part B] Mainnet census n=${total} | Ledgers ${result.startLedger}..${result.endLedger} | UTC ${startUtc}..${endUtc} | Native=${nativePaymentCount} | Dust<=0.001Pi=${dustCount} (${result.dustLe0001PiPercent}%) | Phishing/URL=${phishingUrlMemoCount} (${result.phishingUrlMemoPercent}%) | No-Memo=${noMemoCount} (${result.noMemoPercent}%)`,
  );

  return result;
}

/**
 * Part C: Deterministic 150-event mixed harness (SIMULATED) measuring
 * false broadcast exposure (target 0/150) and live SSE-to-overlay p50/p95 latency (target <= 150ms).
 */
async function runPartCSimulatedHarness() {
  console.log('[Part C] Running deterministic 150-event SIMULATED mixed harness...');
  const creator = deriveTestPublicKey('bench-creator-150');
  const db = new PatronWallDb(':memory:');
  const config = loadConfig({
    CREATOR_ADDRESS: creator,
    PREVIEW_MODE: 'true',
    GOAL_TARGET_PI: '500',
    DUST_QUARANTINE_PI: '0.001',
    MIN_ALERT_PI: '0.1',
    ALERT_DURATION_MS: '5000',
    SENDER_RATE_LIMIT_MS: '0', // Measure pure shield + queue + SSE latency across all valid tips
    BANNED_WORDS: 'pigcv,314159,airdrop',
  });

  const app = createPatronWallApp({ config, db, autoStartStream: false });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const addr = app.server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  // Connect a real SSE client to /api/overlay/stream?mode=live to measure true end-to-end SSE delivery latency
  const sseAbort = new AbortController();
  const pendingTimers = new Map();
  const latenciesMs = [];
  const sseAlertsReceived = [];

  const sseRes = await fetch(`${baseUrl}/api/overlay/stream?mode=live`, {
    headers: { Accept: 'text/event-stream' },
    signal: sseAbort.signal,
  });

  const ssePump = consumeSseStream(sseRes.body, {
    signal: sseAbort.signal,
    idleTimeoutMs: 30_000,
    onEvent: ({ event, data }) => {
      if (event === 'alert') {
        const payload = JSON.parse(data);
        sseAlertsReceived.push(payload);
        const startT = pendingTimers.get(payload.id);
        if (startT !== undefined) {
          latenciesMs.push(performance.now() - startT);
          pendingTimers.delete(payload.id);
        }
      }
    },
  }).catch(() => {});

  // Wait briefly for initial SSE handshake
  await new Promise((r) => setTimeout(r, 30));

  const makeTx = (label) => crypto.createHash('sha256').update(`bench150:${label}`).digest('hex');
  const nowIso = new Date().toISOString();

  // Construct exact 150 mixed events:
  //   - 55 normal verified tips (including 10 multi-op tx pairs sharing tx_hash with distinct op_id)
  //   - 10 valid tips below popup threshold (0.05 Pi -> silent credit, 0 popups)
  //   - 10 self-transfers (rejected by strict filter)
  //   - 10 create_account ops (rejected by strict filter)
  //   - 40 x 0.0003140 Pi pigcv.net spam dust events (quarantined, 0 goal/alert impact)
  //   - 10 x XSS / phishing URL injection tips (memo masked to [Message Filtered], 0 raw script/URL exposure)
  //   - 15 x reconnect cursor duplicate (tx_hash, op_id) replays (blocked by UNIQUE constraint, 0 duplicate alerts/credits)
  // Total = 55 + 10 + 10 + 10 + 40 + 10 + 15 = 150 events!
  const events = [];
  let opCounter = 1000n;

  const normalRecordsForReplay = [];

  // 1. 45 single-op normal verified tips
  for (let i = 0; i < 45; i += 1) {
    opCounter += 1n;
    const tx = makeTx(`normal-${i}`);
    const rec = {
      id: String(opCounter),
      paging_token: String(opCounter),
      transaction_hash: tx,
      type: 'payment',
      asset_type: 'native',
      from: deriveTestPublicKey(`fan-${i}`),
      to: creator,
      amount: '1.5000000',
      created_at: nowIso,
      transaction: { hash: tx, ledger: 30239000 + i, memo_type: 'text', memo: `Great broadcast #${i + 1}` },
    };
    events.push({ category: 'normal_tip', rec });
    if (normalRecordsForReplay.length < 15) normalRecordsForReplay.push(rec);
  }

  // 2. 10 multi-op payments (5 tx hashes x 2 distinct op_ids each -> all 10 must be credited)
  for (let i = 0; i < 5; i += 1) {
    const sharedTx = makeTx(`multiop-tx-${i}`);
    for (let op = 0; op < 2; op += 1) {
      opCounter += 1n;
      events.push({
        category: 'multi_op_tx',
        rec: {
          id: String(opCounter),
          paging_token: String(opCounter),
          transaction_hash: sharedTx,
          type: 'payment',
          asset_type: 'native',
          from: deriveTestPublicKey(`multi-fan-${i}-${op}`),
          to: creator,
          amount: '2.0000000',
          created_at: nowIso,
          transaction: { hash: sharedTx, ledger: 30239100 + i, memo_type: 'text', memo: `Multi-op support ${i}-${op}` },
        },
      });
    }
  }

  // 3. 10 below-popup-threshold tips (0.05 Pi -> credited silently, 0 alerts)
  for (let i = 0; i < 10; i += 1) {
    opCounter += 1n;
    const tx = makeTx(`below-threshold-${i}`);
    events.push({
      category: 'below_threshold',
      rec: {
        id: String(opCounter),
        paging_token: String(opCounter),
        transaction_hash: tx,
        type: 'payment',
        asset_type: 'native',
        from: deriveTestPublicKey(`micro-fan-${i}`),
        to: creator,
        amount: '0.0500000',
        created_at: nowIso,
        transaction: { hash: tx, ledger: 30239200 + i, memo_type: 'text', memo: 'Small cheer' },
      },
    });
  }

  // 4. 10 self-transfers (from === creator -> rejected)
  for (let i = 0; i < 10; i += 1) {
    opCounter += 1n;
    const tx = makeTx(`self-${i}`);
    events.push({
      category: 'self_transfer',
      rec: {
        id: String(opCounter),
        paging_token: String(opCounter),
        transaction_hash: tx,
        type: 'payment',
        asset_type: 'native',
        from: creator,
        to: creator,
        amount: '50.0000000',
        created_at: nowIso,
        transaction: { hash: tx, ledger: 30239300 + i, memo_type: 'text', memo: 'Self test' },
      },
    });
  }

  // 5. 10 create_account ops (rejected)
  for (let i = 0; i < 10; i += 1) {
    opCounter += 1n;
    const tx = makeTx(`create-acct-${i}`);
    events.push({
      category: 'create_account',
      rec: {
        id: String(opCounter),
        paging_token: String(opCounter),
        transaction_hash: tx,
        type: 'create_account',
        asset_type: 'native',
        from: deriveTestPublicKey(`funder-${i}`),
        to: creator,
        amount: '1.0000000',
        created_at: nowIso,
      },
    });
  }

  // 6. 40 x 0.0003140 Pi pigcv.net spam dust events
  for (let i = 0; i < 40; i += 1) {
    opCounter += 1n;
    const tx = makeTx(`spam-dust-${i}`);
    events.push({
      category: 'dust_spam',
      rec: {
        id: String(opCounter),
        paging_token: String(opCounter),
        transaction_hash: tx,
        type: 'payment',
        asset_type: 'native',
        from: deriveTestPublicKey(`spammer-${i}`),
        to: creator,
        amount: '0.0003140',
        created_at: nowIso,
        transaction: { hash: tx, ledger: 30239400 + i, memo_type: 'text', memo: 'www.pigcv.net 314159' },
      },
    });
  }

  // 7. 10 x XSS / phishing URL injection tips (valid 1.0 Pi amount -> memo MUST be masked)
  const xssPayloads = [
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    'https://pigcv.net/steal',
    'www.evil-claim.xyz 314159',
    '<svg onload=alert(2)>',
    'javascript:alert(3)',
    '<iframe src="https://bad.com"></iframe>',
    'claim free airdrop at http://phish.net',
    '<script>fetch("https://evil.io")</script>',
    'Visit www.pigcv.net now!',
  ];
  for (let i = 0; i < 10; i += 1) {
    opCounter += 1n;
    const tx = makeTx(`xss-url-${i}`);
    events.push({
      category: 'xss_url_injection',
      rec: {
        id: String(opCounter),
        paging_token: String(opCounter),
        transaction_hash: tx,
        type: 'payment',
        asset_type: 'native',
        from: deriveTestPublicKey(`xss-sender-${i}`),
        to: creator,
        amount: '1.0000000',
        created_at: nowIso,
        transaction: { hash: tx, ledger: 30239500 + i, memo_type: 'text', memo: xssPayloads[i] },
      },
    });
  }

  // 8. 15 x reconnect cursor duplicate (tx_hash, op_id) replays
  for (let i = 0; i < 15; i += 1) {
    events.push({
      category: 'cursor_duplicate',
      rec: { ...normalRecordsForReplay[i] },
    });
  }

  if (events.length !== 150) {
    throw new Error(`Expected exactly 150 harness events, got ${events.length}`);
  }

  let falseExposures = 0;
  let dustQuarantined = 0;
  let dupesStopped = 0;
  let filteredIgnored = 0;
  let xssNeutralized = 0;
  let verifiedCredited = 0;
  let alertsQueued = 0;

  // Process all 150 events; advance FIFO queue via skip between valid alerts so every alert fires through real SSE
  for (const item of events) {
    const key = `${item.rec.transaction_hash}:${item.rec.id}`;
    const willExpectAlert =
      item.category === 'normal_tip' ||
      item.category === 'multi_op_tx' ||
      item.category === 'xss_url_injection';

    if (willExpectAlert) {
      // Clear current slot so queue emits immediately over SSE for exact per-event latency measurement
      await fetch(`${baseUrl}/api/queue/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'live', action: 'skip' }),
      });
      pendingTimers.set(key, performance.now());
    }

    const out = app.ingestPaymentRecord(item.rec, { mode: 'live', isBackfill: false });

    if (item.category === 'dust_spam') {
      if (out.verdict.status !== 'quarantined_spam' || out.queuedPopup || out.verdict.shouldCreditLedger) {
        falseExposures += 1;
      } else {
        dustQuarantined += 1;
      }
    } else if (item.category === 'self_transfer' || item.category === 'create_account') {
      if (out.accepted || out.queuedPopup) {
        falseExposures += 1;
      } else {
        filteredIgnored += 1;
      }
    } else if (item.category === 'cursor_duplicate') {
      if (!out.duplicate || out.queuedPopup) {
        falseExposures += 1;
      } else {
        dupesStopped += 1;
      }
    } else if (item.category === 'below_threshold') {
      if (!out.verdict.shouldCreditLedger || out.queuedPopup) {
        falseExposures += 1;
      } else {
        verifiedCredited += 1;
      }
    } else if (item.category === 'xss_url_injection') {
      if (out.verdict.displayMemo !== '[Message Filtered]' || !out.verdict.memoFiltered) {
        falseExposures += 1;
      } else {
        xssNeutralized += 1;
        verifiedCredited += 1;
        if (out.queuedPopup) alertsQueued += 1;
      }
    } else {
      verifiedCredited += 1;
      if (out.queuedPopup) alertsQueued += 1;
    }

    if (willExpectAlert) {
      // Wait briefly for SSE delivery frame
      const waitUntil = performance.now() + 200;
      while (pendingTimers.has(key) && performance.now() < waitUntil) {
        await new Promise((r) => setTimeout(r, 2));
      }
    }
  }

  // Verify zero raw XSS/URL leaked into any SSE alert payload
  for (const emitted of sseAlertsReceived) {
    const m = String(emitted.displayMemo || '');
    if (/<script|<img|<svg|<iframe|pigcv|evil|phish|javascript:/i.test(m)) {
      falseExposures += 1;
    }
  }

  // Verify exact expected BigInt total in SQLite:
  // 45 * 1.5 Pi (67.5) + 10 * 2.0 Pi (20.0) + 10 * 0.05 Pi (0.5) + 10 * 1.0 Pi (10.0) = 98.00 Pi = 980_000_000n stroops
  const finalState = app.buildScopeState('live', 'bench');
  const expectedStroops = 980_000_000n;
  const actualStroops = BigInt(finalState.wall.totalRolling30dStroops);
  const exactLedgerMatch = actualStroops === expectedStroops;
  if (!exactLedgerMatch) {
    falseExposures += 1;
  }

  sseAbort.abort();
  await ssePump;
  await app.close();
  db.close();

  const sortedLatencies = latenciesMs.slice().sort((a, b) => a - b);
  const p50Ms = percentile(sortedLatencies, 50);
  const p95Ms = percentile(sortedLatencies, 95);
  const maxMs = sortedLatencies.length ? Number(sortedLatencies[sortedLatencies.length - 1].toFixed(3)) : 0;

  const result = {
    source: 'SIMULATED_DETERMINISTIC_150_EVENT_HARNESS',
    label: 'SIMULATED',
    totalEvents: 150,
    breakdown: {
      normalVerifiedTips: 45,
      multiOpTxPayments: 10,
      belowPopupThresholdTips: 10,
      selfTransfersRejected: 10,
      createAccountOpsRejected: 10,
      dust0003140SpamQuarantined: 40,
      xssAndPhishingUrlInjections: 10,
      reconnectCursorDuplicates: 15,
    },
    observed: {
      verifiedCredited,
      alertsQueued,
      sseAlertsDelivered: sseAlertsReceived.length,
      dustQuarantined,
      xssAndUrlMemosNeutralized: xssNeutralized,
      cursorDuplicatesStopped: dupesStopped,
      nonPaymentOrSelfIgnored: filteredIgnored,
      expectedStroops: expectedStroops.toString(),
      actualStroops: actualStroops.toString(),
      exactBigIntLedgerMatch: exactLedgerMatch,
      falseBroadcastExposureCount: falseExposures,
      falseBroadcastExposureRatePercent: pct(falseExposures, 150),
    },
    sseLatencyMs: {
      samples: sortedLatencies.length,
      p50: p50Ms,
      p95: p95Ms,
      max: maxMs,
      targetP95Ms: 150,
      passedP95Target: p95Ms <= 150 && sortedLatencies.length === alertsQueued,
    },
    passed: falseExposures === 0 && exactLedgerMatch && p95Ms <= 150,
  };

  console.log(
    `[Part C] SIMULATED 150-event harness: falseExposure=${falseExposures}/150 (${result.observed.falseBroadcastExposureRatePercent}%) | exactBigInt=${exactLedgerMatch} (${finalState.wall.totalRolling30dPi} Pi) | SSE latency p50=${p50Ms}ms p95=${p95Ms}ms (target <=150ms)`,
  );

  return result;
}

/**
 * Part D: run the real automated suite (`node --test`) and record its TAP totals,
 * so the published test count is measured rather than typed by hand.
 */
function runPartDTestSuite() {
  const testDir = path.resolve(process.cwd(), 'test');
  const files = readdirSync(testDir)
    .filter((f) => f.endsWith('.test.mjs'))
    .sort()
    .map((f) => path.join('test', f));
  const startedMs = Date.now();
  let output = '';
  let exitCode = 0;
  try {
    output = execFileSync(process.execPath, ['--test', ...files], {
      cwd: process.cwd(),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 32 * 1024 * 1024,
    });
  } catch (err) {
    output = String(err.stdout || '');
    exitCode = typeof err.status === 'number' ? err.status : 1;
  }
  const readTotal = (label) => {
    const m = output.match(new RegExp(`^# ${label} (\\d+)$`, 'm'));
    return m ? Number(m[1]) : null;
  };
  const result = {
    source: 'NODE_TEST_RUNNER',
    command: 'node --test test/*.test.mjs',
    measuredAtUtc: new Date().toISOString(),
    testFiles: files.length,
    tests: readTotal('tests'),
    pass: readTotal('pass'),
    fail: readTotal('fail'),
    elapsedMs: Date.now() - startedMs,
    exitCode,
  };
  result.passed = exitCode === 0 && result.fail === 0 && result.pass === result.tests;
  console.log(`[Part D] node --test: ${result.pass}/${result.tests} pass, ${result.fail} fail across ${result.testFiles} files`);
  return result;
}

async function main() {
  const startedAtUtc = new Date().toISOString();
  const pkg = JSON.parse(readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'));
  const partA = await runPartALiveSse();
  const partB = await runPartBMainnetCensus(CENSUS_TARGET);
  const partC = await runPartCSimulatedHarness();
  const partD = runPartDTestSuite();

  const report = {
    tool: 'PatronWall Benchmark Harness',
    version: '1.3.0',
    releaseVersion: pkg.version,
    startedAtUtc,
    completedAtUtc: new Date().toISOString(),
    nodeVersion: process.version,
    provenance: {
      partA_liveMainnetSse: 'LIVE measurement against public Pi Mainnet Horizon SSE (no keys)',
      partB_liveMainnetCensus: 'LIVE measurement against public Pi Mainnet Horizon REST (no keys)',
      partC_simulated150EventHarness: 'SIMULATED deterministic events through a real local HTTP/SSE server and SQLite database',
      partD_testSuite: 'Measured by running node --test on the committed test/ directory',
    },
    partA_liveMainnetSse: partA,
    partB_liveMainnetCensus: partB,
    partC_simulated150EventHarness: partC,
    partD_testSuite: partD,
  };

  mkdirSync(path.dirname(RESULTS_PATH), { recursive: true });
  writeFileSync(RESULTS_PATH, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(`[Bench] Saved full results to ${RESULTS_PATH}`);

  if (partB.sampleSize < 1000) {
    console.error(`[Bench] FAILED: Part B census collected ${partB.sampleSize} payments (< 1000 required).`);
    process.exit(1);
  }
  if (!partD.passed) {
    console.error(`[Bench] FAILED: Part D test suite ${partD.pass}/${partD.tests} pass, ${partD.fail} fail.`);
    process.exit(1);
  }
  if (!partC.passed) {
    console.error('[Bench] FAILED: Part C 150-event harness did not meet 0/150 false exposure or p95 <= 150ms.');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[Bench] Fatal error:', err);
  process.exit(1);
});
