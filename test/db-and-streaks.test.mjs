import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveTestPublicKey } from '../src/crypto/strkey.mjs';
import { buildSupporterWall } from '../src/domain/streaks.mjs';
import { CreatorHorizonStream, MainnetFirehoseStream } from '../src/horizon/client.mjs';
import { PatronWallDb } from '../src/storage/db.mjs';

const CREATOR = deriveTestPublicKey('db-creator');
const FAN_1 = deriveTestPublicKey('db-fan-1');
const FAN_2 = deriveTestPublicKey('db-fan-2');

test('UNIQUE(tx_hash, op_id) allows multi-op tx and blocks duplicate replay', () => {
  const db = new PatronWallDb(':memory:');
  const now = new Date().toISOString();

  // Same txHash, two distinct opIds -> both inserted
  const op1 = db.recordLiveEvent({
    txHash: 'tx_multi_001',
    opId: '10001',
    pagingToken: '10001',
    ledger: 30238500,
    fromAccount: FAN_1,
    toAccount: CREATOR,
    amountStroops: '50000000',
    displayMemo: 'Op 1',
    status: 'verified',
    alertState: 'QUEUED_FOR_OBS',
    createdAt: now,
  });
  const op2 = db.recordLiveEvent({
    txHash: 'tx_multi_001',
    opId: '10002',
    pagingToken: '10002',
    ledger: 30238500,
    fromAccount: FAN_2,
    toAccount: CREATOR,
    amountStroops: '30000000',
    displayMemo: 'Op 2',
    status: 'verified',
    alertState: 'QUEUED_FOR_OBS',
    createdAt: now,
  });

  // Duplicate (tx_hash, op_id) replay -> ignored & counter incremented
  const dup = db.recordLiveEvent({
    txHash: 'tx_multi_001',
    opId: '10001',
    pagingToken: '10001',
    ledger: 30238500,
    fromAccount: FAN_1,
    toAccount: CREATOR,
    amountStroops: '50000000',
    displayMemo: 'Op 1 replay',
    status: 'verified',
    alertState: 'QUEUED_FOR_OBS',
    createdAt: now,
  });

  assert.equal(op1.inserted, true);
  assert.equal(op2.inserted, true);
  assert.equal(dup.inserted, false);
  assert.equal(dup.duplicate, true);
  assert.equal(db.getVerifiedEvents('live').length, 2);
  assert.equal(db.getShieldSummary('live').replayDupesStopped, 1);

  // Physical isolation from sim table
  assert.equal(db.getVerifiedEvents('sim', 'sess-a').length, 0);
  db.close();
});

test('30-day rolling streak wall computes Bronze/Silver/Gold tiers and consecutive streaks accurately', () => {
  const nowMs = Date.parse('2026-12-13T12:00:00.000Z');
  const day = 24 * 60 * 60 * 1000;

  const events = [
    // FAN_1: 3 consecutive 30-day cycles, 60 Pi in rolling 30d -> GOLD 3x
    { from_account: FAN_1, amount_stroops: '200000000', created_at: new Date(nowMs - 65 * day).toISOString(), tx_hash: 'tx1', display_memo: '' },
    { from_account: FAN_1, amount_stroops: '200000000', created_at: new Date(nowMs - 35 * day).toISOString(), tx_hash: 'tx2', display_memo: '' },
    { from_account: FAN_1, amount_stroops: '600000000', created_at: new Date(nowMs - 5 * day).toISOString(), tx_hash: 'tx3', display_memo: 'Gold!' },
    // FAN_2: 15 Pi in rolling 30d -> SILVER 1x
    { from_account: FAN_2, amount_stroops: '150000000', created_at: new Date(nowMs - 2 * day).toISOString(), tx_hash: 'tx4', display_memo: 'Silver!' },
  ];

  const wall = buildSupporterWall(events, { nowMs });
  assert.equal(wall.totalSupporters, 2);
  assert.equal(wall.active30dSupporters, 2);
  assert.equal(wall.totalRolling30dPi, '75.00');
  assert.equal(wall.totalLifetimePi, '115.00');

  assert.equal(wall.supporters[0].address, FAN_1);
  assert.equal(wall.supporters[0].tier, 'GOLD');
  assert.equal(wall.supporters[0].streakCount, 3);
  assert.equal(wall.supporters[0].renewalDaysRemaining, 25);

  assert.equal(wall.supporters[1].address, FAN_2);
  assert.equal(wall.supporters[1].tier, 'SILVER');
  assert.equal(wall.supporters[1].streakCount, 1);
  assert.equal(wall.supporters[1].renewalDaysRemaining, 28);
});

test('CreatorHorizonStream uses saved cursor for silent REST backfill (never cursor=now) and marks DEGRADED on 429', async () => {
  const db = new PatronWallDb(':memory:');
  db.upsertCursor({
    creatorAddress: CREATOR,
    lastPagingToken: '900001',
    lastLedger: 30238000,
    lastEventUtc: '2026-12-13T00:00:00.000Z',
    status: 'LIVE',
  });

  const requestedUrls = [];
  const backfilled = [];
  const statuses = [];

  const mockFetch = async (url, init) => {
    requestedUrls.push({ url, headers: init?.headers || {} });
    // First request must be REST backfill from saved cursor 900001
    if (requestedUrls.length === 1) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          _embedded: {
            records: [
              {
                id: '900002',
                paging_token: '900002',
                transaction_hash: 'tx_bf_1',
                type: 'payment',
                asset_type: 'native',
                from: FAN_1,
                to: CREATOR,
                amount: '5.0000000',
                created_at: '2026-12-13T00:05:00.000Z',
                transaction: { hash: 'tx_bf_1', ledger: 30238010, memo: 'Backfill check' },
              },
            ],
          },
        }),
      };
    }
    // Second request is SSE from updated cursor 900002 -> simulate HTTP 429 to verify DEGRADED transition
    return { ok: false, status: 429, body: null };
  };

  const stream = new CreatorHorizonStream({
    horizonUrl: 'https://api.mainnet.minepi.com',
    db,
    fetchImpl: mockFetch,
    onPayment: (rec, meta) => {
      backfilled.push({ id: rec.id, isBackfill: meta.isBackfill });
    },
  });

  await new Promise((resolve) => {
    stream.on('status', (s) => {
      statuses.push(s.status);
      if (s.status === 'DEGRADED') {
        stream.stop();
        resolve();
      }
    });
    stream.start(CREATOR);
  });

  assert.equal(backfilled.length, 1);
  assert.equal(backfilled[0].id, '900002');
  assert.equal(backfilled[0].isBackfill, true);

  // Verify backfill URL used saved cursor and order=asc&join=transactions (never cursor=now)
  assert.ok(requestedUrls[0].url.includes('cursor=900001'));
  assert.ok(requestedUrls[0].url.includes('order=asc'));
  assert.ok(requestedUrls[0].url.includes('join=transactions'));
  assert.ok(!requestedUrls[0].url.includes('cursor=now'));

  // Verify SSE URL resumed from updated cursor 900002 with Last-Event-ID
  assert.ok(requestedUrls[1].url.includes('cursor=900002'));
  assert.ok(requestedUrls[1].url.includes('join=transactions'));
  assert.equal(requestedUrls[1].headers['Last-Event-ID'], '900002');

  // Verify cursor persisted and status explicitly DEGRADED
  const savedCursor = db.getCursor(CREATOR);
  assert.equal(savedCursor.lastPagingToken, '900002');
  assert.equal(savedCursor.lastLedger, 30238010);
  assert.equal(stream.getStatus().status, 'DEGRADED');
  assert.equal(stream.getStatus().lastError, 'HORIZON_SSE_RATE_LIMITED_429');

  db.close();
});

test('P1-1: live queries isolate verified and recent events strictly by creator to_account', () => {
  const db = new PatronWallDb(':memory:');
  const creatorA = deriveTestPublicKey('creator-a');
  const creatorB = deriveTestPublicKey('creator-b');
  const now = new Date().toISOString();

  db.recordLiveEvent({
    txHash: 'tx_creator_a',
    opId: '20001',
    pagingToken: '20001',
    ledger: 30238900,
    fromAccount: FAN_1,
    toAccount: creatorA,
    amountStroops: '100000000',
    displayMemo: 'For Creator A',
    status: 'verified',
    alertState: 'QUEUED_FOR_OBS',
    createdAt: now,
  });

  db.recordLiveEvent({
    txHash: 'tx_creator_b',
    opId: '20002',
    pagingToken: '20002',
    ledger: 30238901,
    fromAccount: FAN_2,
    toAccount: creatorB,
    amountStroops: '250000000',
    displayMemo: 'For Creator B',
    status: 'verified',
    alertState: 'QUEUED_FOR_OBS',
    createdAt: now,
  });

  const evA = db.getVerifiedEvents('live', null, 5000, creatorA);
  const evB = db.getVerifiedEvents('live', null, 5000, creatorB);
  const evEmpty = db.getVerifiedEvents('live', null, 5000, '');

  assert.equal(evA.length, 1);
  assert.equal(evA[0].to_account, creatorA);
  assert.equal(evB.length, 1);
  assert.equal(evB[0].to_account, creatorB);
  assert.equal(evEmpty.length, 0);

  const recA = db.getRecentEvents('live', null, 20, creatorA);
  const recB = db.getRecentEvents('live', null, 20, creatorB);
  assert.equal(recA.length, 1);
  assert.equal(recA[0].tx_hash, 'tx_creator_a');
  assert.equal(recB.length, 1);
  assert.equal(recB[0].tx_hash, 'tx_creator_b');

  db.close();
});

test('P1-2: upsertCursor enforces monotonic BigInt paging tokens and blocks regression', () => {
  const db = new PatronWallDb(':memory:');
  const creator = deriveTestPublicKey('cursor-monotonic');

  assert.equal(
    db.upsertCursor({
      creatorAddress: creator,
      lastPagingToken: '129873942394023937',
      lastLedger: 30238900,
      lastEventUtc: '2026-12-13T01:00:00Z',
      status: 'LIVE',
    }),
    true,
  );

  // Stale / lower BigInt token must be ignored
  assert.equal(
    db.upsertCursor({
      creatorAddress: creator,
      lastPagingToken: '129873942394023900',
      lastLedger: 30238800,
      lastEventUtc: '2026-12-13T00:55:00Z',
      status: 'LIVE',
    }),
    false,
  );

  // Equal token must be ignored
  assert.equal(
    db.upsertCursor({
      creatorAddress: creator,
      lastPagingToken: '129873942394023937',
      lastLedger: 30238900,
      lastEventUtc: '2026-12-13T01:00:00Z',
      status: 'LIVE',
    }),
    false,
  );

  // Non-numeric 'now' cannot overwrite numeric cursor
  assert.equal(
    db.upsertCursor({
      creatorAddress: creator,
      lastPagingToken: 'now',
      lastLedger: 0,
      lastEventUtc: '2026-12-13T01:01:00Z',
      status: 'LIVE',
    }),
    false,
  );

  // Strictly higher BigInt token (numeric comparison, not lexicographic) succeeds
  assert.equal(
    db.upsertCursor({
      creatorAddress: creator,
      lastPagingToken: '129873942394023938',
      lastLedger: 30238905,
      lastEventUtc: '2026-12-13T01:02:00Z',
      status: 'LIVE',
    }),
    true,
  );

  const saved = db.getCursor(creator);
  assert.equal(saved.lastPagingToken, '129873942394023938');
  assert.equal(saved.lastLedger, 30238905);
  db.close();
});

test('P2-2: MainnetFirehoseStream applies clean EOF backoff instead of tight-loop reconnecting', async () => {
  const connectTimes = [];
  const mockFetch = async () => {
    connectTimes.push(performance.now());
    // Immediately close SSE body cleanly (clean EOF)
    const body = new ReadableStream({
      start(controller) {
        controller.close();
      },
    });
    return { ok: true, status: 200, body };
  };

  const fh = new MainnetFirehoseStream({
    horizonUrl: 'https://api.mainnet.minepi.com',
    evaluateRecord: () => ({ accepted: false }),
    fetchImpl: mockFetch,
    eofBackoffMs: 120,
  });

  fh.start();
  await new Promise((resolve) => setTimeout(resolve, 220));
  fh.stop();

  assert.ok(connectTimes.length >= 2, `Expected reconnect after backoff, got ${connectTimes.length} connects`);
  assert.ok(connectTimes.length <= 3, `Expected backoff to prevent tight loop, got ${connectTimes.length} connects`);
  const gapMs = connectTimes[1] - connectTimes[0];
  assert.ok(gapMs >= 90, `Expected clean EOF backoff gap >= 90ms, got ${gapMs.toFixed(1)}ms`);
});
