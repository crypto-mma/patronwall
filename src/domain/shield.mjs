/**
 * 5-Layer OBS Broadcast Shield.
 *
 * Layer 1: Dust Quarantine (<= DUST_QUARANTINE_PI, default 0.001 Pi / 10,000 stroops)
 * Layer 2: Popup Minimum Threshold (< MIN_ALERT_PI, default 0.1 Pi -> silent ledger credit)
 * Layer 3: URL / Phishing / XSS / Banned Word Filter (mask memo to "[Message Filtered]" or quarantine dust spam)
 * Layer 4: Control-Character & Length Sanitization (paired with 100% textContent client rendering)
 * Layer 5: Serial FIFO Queue & Per-Sender Rate Limit (enforced in alert-queue.mjs)
 */
import crypto from 'node:crypto';
import { parsePiToStroops } from './stroops.mjs';

const URL_OR_PHISHING_PATTERNS = [
  { name: 'URL_PROTOCOL', regex: /\bhttps?:\/\//i },
  { name: 'URL_WWW', regex: /\bwww\./i },
  { name: 'TLD_NET', regex: /[a-z0-9-]+\.net\b/i },
  { name: 'TLD_COM', regex: /[a-z0-9-]+\.com\b/i },
  { name: 'TLD_IO', regex: /[a-z0-9-]+\.io\b/i },
  { name: 'TLD_XYZ', regex: /[a-z0-9-]+\.xyz\b/i },
  { name: 'TLD_ORG', regex: /[a-z0-9-]+\.org\b/i },
  { name: 'TELEGRAM_LINK', regex: /\bt\.me\//i },
  { name: 'SPAM_314159', regex: /314159/i },
  { name: 'SPAM_PIGCV', regex: /pigcv/i },
];

const XSS_PATTERNS = [
  { name: 'XSS_SCRIPT_TAG', regex: /<\s*\/?\s*script\b/i },
  { name: 'XSS_HTML_TAG', regex: /<\s*(?:img|svg|iframe|object|embed|style|link|meta|body|a)\b/i },
  { name: 'XSS_EVENT_HANDLER', regex: /\bon[a-z]+\s*=/i },
  { name: 'XSS_JS_URI', regex: /javascript\s*:/i },
];

export const MASKED_MEMO = '[Message Filtered]';
export const MAX_MEMO_LENGTH = 140;

/**
 * Layer 4: Strip ASCII C0 (0x00-0x1F, 0x7F), C1 (0x80-0x9F), bidirectional override chars,
 * collapse whitespace, and clamp length.
 */
export function sanitizeMemoText(rawMemo, maxLength = MAX_MEMO_LENGTH) {
  if (typeof rawMemo !== 'string' || rawMemo.length === 0) return '';
  let cleaned = '';
  for (let i = 0; i < rawMemo.length; i += 1) {
    const code = rawMemo.charCodeAt(i);
    // Replace control chars (C0, DEL, C1) and bidi overrides with space
    if (
      code <= 0x1f ||
      (code >= 0x7f && code <= 0x9f) ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069)
    ) {
      cleaned += ' ';
    } else {
      cleaned += rawMemo[i];
    }
  }
  const collapsed = cleaned.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLength) return collapsed;
  return `${collapsed.slice(0, maxLength - 3)}...`;
}

export function sha256Hex(text) {
  return crypto.createHash('sha256').update(String(text || '')).digest('hex');
}

/**
 * Inspect memo for URL/phishing, XSS payload, and creator banned words.
 */
export function inspectMemo(rawMemo, customBannedWords = []) {
  const sanitized = sanitizeMemoText(rawMemo);
  const reasons = [];
  let hasUrlOrPhishing = false;
  let hasXss = false;
  let hasBannedWord = false;

  if (sanitized.length > 0) {
    for (const rule of URL_OR_PHISHING_PATTERNS) {
      if (rule.regex.test(sanitized)) {
        hasUrlOrPhishing = true;
        reasons.push(rule.name);
      }
    }
    for (const rule of XSS_PATTERNS) {
      if (rule.regex.test(sanitized)) {
        hasXss = true;
        reasons.push(rule.name);
      }
    }
    const lower = sanitized.toLowerCase();
    for (const word of customBannedWords) {
      const w = String(word || '').trim().toLowerCase();
      if (w.length >= 2 && lower.includes(w)) {
        hasBannedWord = true;
        reasons.push(`BANNED_WORD:${w}`);
      }
    }
  }

  const flagged = hasUrlOrPhishing || hasXss || hasBannedWord;
  return {
    sanitized,
    flagged,
    hasUrlOrPhishing,
    hasXss,
    hasBannedWord,
    reasons,
    memoHash: rawMemo ? sha256Hex(rawMemo) : '',
  };
}

/**
 * Strict Horizon payment operation eligibility filter (P0-1):
 * Only accepts native Pi payments sent TO creatorAddress from a different account.
 * Rejects self-transfers, create_account, account_merge, claim_claimable_balance, non-native assets.
 */
export function isEligibleCreatorPayment(record, creatorAddress) {
  if (!record || typeof record !== 'object') {
    return { eligible: false, rejectReason: 'INVALID_RECORD' };
  }
  if (record.type !== 'payment') {
    return { eligible: false, rejectReason: `UNSUPPORTED_OP_TYPE:${record.type || 'unknown'}` };
  }
  if (record.asset_type !== 'native') {
    return { eligible: false, rejectReason: `NON_NATIVE_ASSET:${record.asset_type || 'unknown'}` };
  }
  if (creatorAddress) {
    if (record.to !== creatorAddress) {
      return { eligible: false, rejectReason: 'WRONG_RECIPIENT' };
    }
    if (record.from === creatorAddress) {
      return { eligible: false, rejectReason: 'SELF_TRANSFER' };
    }
  } else if (record.from && record.to && record.from === record.to) {
    return { eligible: false, rejectReason: 'SELF_TRANSFER' };
  }
  return { eligible: true, rejectReason: null };
}

/**
 * Evaluate a Horizon payment record through Layers 1-4 of the 5-Layer Broadcast Shield.
 *
 * Options:
 *   creatorAddress: string (empty string for read-only global firehose mode)
 *   dustQuarantineStroops: BigInt (default 10_000n = 0.001 Pi)
 *   minAlertStroops: BigInt (default 1_000_000n = 0.1 Pi)
 *   bannedWords: string[]
 *   isBackfill: boolean (true -> alert_state = 'BACKFILLED_SILENT', never emits popup)
 */
export function evaluatePaymentShield(record, options) {
  const {
    creatorAddress = '',
    dustQuarantineStroops = 10_000n,
    minAlertStroops = 1_000_000n,
    bannedWords = [],
    isBackfill = false,
  } = options || {};

  const eligibility = isEligibleCreatorPayment(record, creatorAddress);
  if (!eligibility.eligible) {
    return {
      accepted: false,
      status: 'ignored',
      alertState: 'IGNORED_FILTER',
      shouldCreditLedger: false,
      shouldEmitAlert: false,
      reason: eligibility.rejectReason,
      amountStroops: 0n,
      displayMemo: '',
      memoFiltered: false,
      memoHash: '',
      shieldFlags: [eligibility.rejectReason],
    };
  }

  let amountStroops;
  try {
    amountStroops = parsePiToStroops(record.amount);
  } catch {
    return {
      accepted: false,
      status: 'ignored',
      alertState: 'IGNORED_INVALID_AMOUNT',
      shouldCreditLedger: false,
      shouldEmitAlert: false,
      reason: 'INVALID_AMOUNT',
      amountStroops: 0n,
      displayMemo: '',
      memoFiltered: false,
      memoHash: '',
      shieldFlags: ['INVALID_AMOUNT'],
    };
  }

  const rawMemo =
    typeof record.memo === 'string'
      ? record.memo
      : typeof record.transaction?.memo === 'string'
        ? record.transaction.memo
        : '';

  const memoCheck = inspectMemo(rawMemo, bannedWords);
  const isDust = amountStroops <= dustQuarantineStroops;

  // Layer 1: Dust Quarantine (<= 0.001 Pi) -> 0 effect on goal, streak, or OBS alerts
  if (isDust) {
    const flags = ['DUST_QUARANTINE', ...memoCheck.reasons];
    const reason = memoCheck.flagged ? 'DUST_AND_PHISHING_SPAM' : 'DUST_QUARANTINE';
    return {
      accepted: true,
      status: 'quarantined_spam',
      alertState: 'QUARANTINED_SPAM',
      shouldCreditLedger: false,
      shouldEmitAlert: false,
      reason,
      amountStroops,
      displayMemo: memoCheck.flagged ? MASKED_MEMO : memoCheck.sanitized,
      rawMemoPreview: memoCheck.sanitized.slice(0, 64),
      memoFiltered: memoCheck.flagged,
      memoHash: memoCheck.memoHash,
      shieldFlags: flags,
      hasUrlOrPhishing: memoCheck.hasUrlOrPhishing,
      hasXss: memoCheck.hasXss,
      hasBannedWord: memoCheck.hasBannedWord,
    };
  }

  // Layer 3: Valid amount (> dust) with URL / phishing / XSS / banned word -> mask memo, keep on-chain credit
  const displayMemo = memoCheck.flagged ? MASKED_MEMO : memoCheck.sanitized;
  const shieldFlags = memoCheck.flagged ? [...memoCheck.reasons] : [];

  // Silent Backfill overrides OBS popup emission
  if (isBackfill) {
    return {
      accepted: true,
      status: 'verified',
      alertState: 'BACKFILLED_SILENT',
      shouldCreditLedger: true,
      shouldEmitAlert: false,
      reason: memoCheck.flagged ? 'MEMO_FILTERED_BACKFILL' : 'BACKFILLED_SILENT',
      amountStroops,
      displayMemo,
      memoFiltered: memoCheck.flagged,
      memoHash: memoCheck.memoHash,
      shieldFlags,
      hasUrlOrPhishing: memoCheck.hasUrlOrPhishing,
      hasXss: memoCheck.hasXss,
      hasBannedWord: memoCheck.hasBannedWord,
    };
  }

  // Layer 2: Popup Minimum Threshold (default 0.1 Pi) -> credit silently without firing OBS popup
  if (amountStroops < minAlertStroops) {
    return {
      accepted: true,
      status: 'verified',
      alertState: 'BELOW_ALERT_THRESHOLD',
      shouldCreditLedger: true,
      shouldEmitAlert: false,
      reason: memoCheck.flagged ? 'BELOW_THRESHOLD_MEMO_FILTERED' : 'BELOW_ALERT_THRESHOLD',
      amountStroops,
      displayMemo,
      memoFiltered: memoCheck.flagged,
      memoHash: memoCheck.memoHash,
      shieldFlags: ['BELOW_ALERT_THRESHOLD', ...shieldFlags],
      hasUrlOrPhishing: memoCheck.hasUrlOrPhishing,
      hasXss: memoCheck.hasXss,
      hasBannedWord: memoCheck.hasBannedWord,
    };
  }

  // Verified live tip eligible for Layer 5 FIFO OBS alert queue
  return {
    accepted: true,
    status: 'verified',
    alertState: 'QUEUED_FOR_OBS',
    shouldCreditLedger: true,
    shouldEmitAlert: true,
    reason: memoCheck.flagged ? 'MEMO_FILTERED' : 'VERIFIED',
    amountStroops,
    displayMemo,
    memoFiltered: memoCheck.flagged,
    memoHash: memoCheck.memoHash,
    shieldFlags,
    hasUrlOrPhishing: memoCheck.hasUrlOrPhishing,
    hasXss: memoCheck.hasXss,
    hasBannedWord: memoCheck.hasBannedWord,
  };
}
