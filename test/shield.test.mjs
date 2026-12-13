import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveTestPublicKey } from '../src/crypto/strkey.mjs';
import {
  evaluatePaymentShield,
  MASKED_MEMO,
  sanitizeMemoText,
} from '../src/domain/shield.mjs';

const CREATOR = deriveTestPublicKey('shield-creator');
const FAN = deriveTestPublicKey('shield-fan');
const OTHER = deriveTestPublicKey('shield-other');

const DEFAULT_OPTS = {
  creatorAddress: CREATOR,
  dustQuarantineStroops: 10_000n, // 0.001 Pi
  minAlertStroops: 1_000_000n, // 0.1 Pi
  bannedWords: ['pigcv', '314159', 'airdrop'],
  isBackfill: false,
};

test('strict Horizon filter rejects self-transfers, non-payment ops, non-native assets, and wrong recipients', () => {
  const selfTx = {
    type: 'payment',
    asset_type: 'native',
    from: CREATOR,
    to: CREATOR,
    amount: '10.0000000',
  };
  assert.equal(evaluatePaymentShield(selfTx, DEFAULT_OPTS).accepted, false);

  for (const opType of ['create_account', 'account_merge', 'claim_claimable_balance']) {
    const rec = { type: opType, asset_type: 'native', from: FAN, to: CREATOR, amount: '5.0' };
    assert.equal(evaluatePaymentShield(rec, DEFAULT_OPTS).accepted, false);
  }

  const nonNative = {
    type: 'payment',
    asset_type: 'credit_alphanum4',
    from: FAN,
    to: CREATOR,
    amount: '5.0',
  };
  assert.equal(evaluatePaymentShield(nonNative, DEFAULT_OPTS).accepted, false);

  const wrongRecipient = {
    type: 'payment',
    asset_type: 'native',
    from: FAN,
    to: OTHER,
    amount: '5.0',
  };
  assert.equal(evaluatePaymentShield(wrongRecipient, DEFAULT_OPTS).accepted, false);
});

test('Layer 1 quarantines dust <= 0.001 Pi including 0.0003140 Pi pigcv.net spam with 0 credit/alert', () => {
  const spam = {
    type: 'payment',
    asset_type: 'native',
    from: FAN,
    to: CREATOR,
    amount: '0.0003140',
    transaction: { memo: 'www.pigcv.net 314159' },
  };
  const res = evaluatePaymentShield(spam, DEFAULT_OPTS);
  assert.equal(res.accepted, true);
  assert.equal(res.status, 'quarantined_spam');
  assert.equal(res.shouldCreditLedger, false);
  assert.equal(res.shouldEmitAlert, false);
  assert.equal(res.reason, 'DUST_AND_PHISHING_SPAM');
  assert.equal(res.displayMemo, MASKED_MEMO);
});

test('Layer 2 credits valid tips between dust and minAlert silently without firing OBS popup', () => {
  const micro = {
    type: 'payment',
    asset_type: 'native',
    from: FAN,
    to: CREATOR,
    amount: '0.0500000',
    transaction: { memo: 'Nice stream!' },
  };
  const res = evaluatePaymentShield(micro, DEFAULT_OPTS);
  assert.equal(res.status, 'verified');
  assert.equal(res.alertState, 'BELOW_ALERT_THRESHOLD');
  assert.equal(res.shouldCreditLedger, true);
  assert.equal(res.shouldEmitAlert, false);
});

test('Layer 3 masks URLs, phishing domains, custom banned words, and XSS payloads on valid tips', () => {
  const xssTip = {
    type: 'payment',
    asset_type: 'native',
    from: FAN,
    to: CREATOR,
    amount: '2.5000000',
    transaction: { memo: '<script>alert(1)</script> https://pigcv.net' },
  };
  const res = evaluatePaymentShield(xssTip, DEFAULT_OPTS);
  assert.equal(res.status, 'verified');
  assert.equal(res.shouldCreditLedger, true);
  assert.equal(res.shouldEmitAlert, true);
  assert.equal(res.memoFiltered, true);
  assert.equal(res.hasXss, true);
  assert.equal(res.hasUrlOrPhishing, true);
  assert.equal(res.displayMemo, MASKED_MEMO);
  assert.equal(res.memoHash.length, 64);
});

test('Layer 4 strips ASCII C0/C1 control characters and clamps memo length', () => {
  const dirty = 'Hello\x00\x07\x1bWorld\u202E' + 'A'.repeat(200);
  const clean = sanitizeMemoText(dirty, 60);
  assert.ok(!/[\x00-\x1f\x7f-\x9f\u202e]/.test(clean));
  assert.ok(clean.length <= 60);
});

test('silent backfill records BACKFILLED_SILENT with credit=true and alert=false', () => {
  const tip = {
    type: 'payment',
    asset_type: 'native',
    from: FAN,
    to: CREATOR,
    amount: '10.0000000',
    transaction: { memo: 'Missed while offline' },
  };
  const res = evaluatePaymentShield(tip, { ...DEFAULT_OPTS, isBackfill: true });
  assert.equal(res.alertState, 'BACKFILLED_SILENT');
  assert.equal(res.shouldCreditLedger, true);
  assert.equal(res.shouldEmitAlert, false);
});
