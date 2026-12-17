/**
 * Pi Mainnet text memo limit for the browser (mirrors src/domain/memo.mjs).
 * A MEMO_TEXT holds at most 28 bytes of UTF-8, so the counter and the clamp work on bytes, not characters.
 */
(function (root) {
  'use strict';

  const PI_MEMO_MAX_BYTES = 28;
  const encoder = new TextEncoder();

  function memoByteLength(memo) {
    return encoder.encode(String(memo == null ? '' : memo)).length;
  }

  function splitGraphemes(text) {
    if (typeof Intl === 'object' && typeof Intl.Segmenter === 'function') {
      const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
      return Array.from(segmenter.segment(text), (s) => s.segment);
    }
    return Array.from(text);
  }

  function clampMemoToBytes(memo, maxBytes) {
    const limit = typeof maxBytes === 'number' ? maxBytes : PI_MEMO_MAX_BYTES;
    const text = String(memo == null ? '' : memo);
    if (memoByteLength(text) <= limit) return text;
    let out = '';
    let used = 0;
    for (const part of splitGraphemes(text)) {
      const size = memoByteLength(part);
      if (used + size > limit) break;
      out += part;
      used += size;
    }
    return out;
  }

  root.PatronWallMemo = { PI_MEMO_MAX_BYTES, memoByteLength, clampMemoToBytes };
})(typeof window !== 'undefined' ? window : globalThis);
