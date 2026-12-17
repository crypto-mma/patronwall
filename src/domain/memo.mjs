/**
 * Pi Mainnet text memo limit.
 *
 * Pi Mainnet runs a Stellar-derived protocol where a MEMO_TEXT holds at most 28 bytes of UTF-8.
 * Korean syllables take 3 bytes and most emoji take 4, so a 28-character counter is not enough:
 * every check here counts encoded bytes. `public/pi-memo.js` mirrors these rules in the browser.
 */
export const PI_MEMO_MAX_BYTES = 28;

const encoder = new TextEncoder();

export function memoByteLength(memo) {
  return encoder.encode(String(memo ?? '')).length;
}

function splitGraphemes(text) {
  if (typeof Intl === 'object' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    return Array.from(segmenter.segment(text), (s) => s.segment);
  }
  return Array.from(text);
}

/**
 * Cut a memo to at most `maxBytes` UTF-8 bytes without splitting a character or emoji sequence.
 */
export function clampMemoToBytes(memo, maxBytes = PI_MEMO_MAX_BYTES) {
  const text = String(memo ?? '');
  if (memoByteLength(text) <= maxBytes) return text;
  let out = '';
  let used = 0;
  for (const part of splitGraphemes(text)) {
    const size = memoByteLength(part);
    if (used + size > maxBytes) break;
    out += part;
    used += size;
  }
  return out;
}

/**
 * Validate a supporter memo before it is offered for a Pi payment.
 * Returns the trimmed memo and its byte count, or an error code.
 */
export function validateTipMemo(memo) {
  const text = String(memo ?? '').trim();
  const bytes = memoByteLength(text);
  if (bytes > PI_MEMO_MAX_BYTES) {
    return {
      ok: false,
      code: 'MEMO_TOO_LONG',
      error: `Pi memos hold at most ${PI_MEMO_MAX_BYTES} UTF-8 bytes (this one is ${bytes}).`,
      memo: text,
      bytes,
    };
  }
  return { ok: true, memo: text, bytes };
}
