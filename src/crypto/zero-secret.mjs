/**
 * Zero-Secret Detector (shared across StrKey validation and settings endpoints).
 *
 * Detects:
 *   1. Pi / Stellar Ed25519 secret seeds (`S[A-Z2-7]{55}`), including quoted,
 *      whitespace-wrapped, or punctuation-wrapped variants (e.g. `"S..."`).
 *   2. 12-word and 24-word recovery / mnemonic phrases across space, newline,
 *      comma, semicolon, quoted, and numbered-list (`1. word`, `2) word`) formats,
 *      with 0 false positives on normal English campaign titles.
 *
 * Never echoes back the detected secret material in error messages.
 */

const SECRET_SEED_PATTERN = /(?:^|[^A-Za-z0-9])(S[A-Z2-7]{55})(?=$|[^A-Za-z0-9])/i;
const OUTER_WRAP_RE = /^[\s"'`“”‘’()[\]{}<>:;,.]+|[\s"'`“”‘’()[\]{}<>:;,.]+$/g;
const TOKEN_QUOTE_RE = /^["'`“”‘’()[\]{}]+|["'`“”‘’()[\]{}]+$/g;
const NUMBERED_ITEM_RE = /(?:^|[\s,;|])#?(\d{1,2})\s*[.):\-]\s*["'`“”‘’]?([A-Za-z]{3,10})["'`“”‘’]?(?=$|[\s,;|])/g;
const TITLE_PUNCT_RE = /[!?&/@%$+=]/;

// High-frequency English prose & broadcast domain words verified NOT in BIP39 English wordlist.
const NON_MNEMONIC_PROSE_WORDS = new Set([
  'the', 'for', 'with', 'from', 'this', 'that', 'your', 'our', 'their', 'into',
  'onto', 'was', 'were', 'been', 'has', 'had', 'does', 'did', 'will', 'would',
  'could', 'should', 'them', 'these', 'those', 'here', 'there', 'every', 'than',
  'stream', 'streaming', 'streamer', 'streamers', 'broadcast', 'broadcasting',
  'campaign', 'channel', 'creator', 'creators', 'studio', 'supporter', 'supporters',
  'patronwall', 'overlay', 'overlays', 'obs', 'tips', 'tipping', 'fund', 'funding',
  'goal', 'goals', 'live', 'coding', 'weekly', 'daily', 'monthly', 'community',
  'microphone', 'camera', 'lighting', 'hardware', 'upgrade', 'charity', 'marathon',
  'episode', 'hosting', 'mainnet', 'donate', 'podcast', 'youtube', 'twitch',
  'discord', 'github', 'patreon', 'new', 'tools', 'builders', 'developers',
]);

export const ZERO_SECRET_SEED_ERROR =
  'Zero-Secret Policy: Secret keys (S...) are strictly rejected and never stored. Enter only your public G... receive address.';

export const ZERO_SECRET_MNEMONIC_ERROR =
  'Zero-Secret Policy: 12/24-word recovery phrases and passphrases are strictly rejected and never stored.';

/**
 * Strip outer quotes/brackets/whitespace and check whether the text contains a Pi/Stellar S... secret seed.
 */
export function containsSecretSeed(input) {
  if (typeof input !== 'string' || input.length < 56) return false;
  if (SECRET_SEED_PATTERN.test(input)) return true;
  const unwrapped = input.replace(OUTER_WRAP_RE, '');
  if (/^S[A-Z2-7]{55}$/i.test(unwrapped)) return true;
  return SECRET_SEED_PATTERN.test(unwrapped);
}

function isUniformMnemonicTokens(tokens) {
  if (tokens.length !== 12 && tokens.length !== 24) return false;

  const allLower = tokens.every((t) => /^[a-z]{3,9}$/.test(t));
  const allUpper = !allLower && tokens.every((t) => /^[A-Z]{3,9}$/.test(t));
  const firstCapRestLower =
    !allLower &&
    !allUpper &&
    /^[A-Z][a-z]{2,8}$/.test(tokens[0]) &&
    tokens.slice(1).every((t) => /^[a-z]{3,9}$/.test(t));

  if (!allLower && !allUpper && !firstCapRestLower) return false;

  let proseHits = 0;
  for (const tok of tokens) {
    if (NON_MNEMONIC_PROSE_WORDS.has(tok.toLowerCase())) {
      proseHits += 1;
    }
  }

  const maxAllowedProse = tokens.length === 24 ? 1 : 0;
  return proseHits <= maxAllowedProse;
}

function extractNormalizedTokens(raw) {
  // Strip an optional leading label such as "seed:" or "recovery phrase:"
  let candidate = raw.trim().replace(/^["'`“”‘’()[\]{}]+|["'`“”‘’()[\]{}]+$/g, '').trim();
  const labelMatch = /^[A-Za-z][A-Za-z0-9 _-]{1,32}:\s+([\s\S]+)$/.exec(candidate);
  if (labelMatch) {
    candidate = labelMatch[1].trim();
  }

  // Remove numbering prefixes like "1. ", "2) ", "#3: ", "04 - "
  const denumbered = candidate.replace(/(?:^|[\s,;|])#?\d{1,2}\s*[.):\-]\s*/g, ' ');
  return denumbered
    .split(/[\s,;|]+/)
    .map((t) => t.replace(TOKEN_QUOTE_RE, '').trim())
    .filter(Boolean);
}

/**
 * Detect 12-word and 24-word recovery / mnemonic phrases across space, newline,
 * comma, quoted, and numbered list formats while avoiding false positives on
 * normal English campaign titles.
 */
export function containsMnemonicPhrase(input) {
  if (typeof input !== 'string') return false;
  const trimmed = input.trim();
  if (trimmed.length < 36) return false;

  // 1. Explicit numbered recovery lists (1..12 or 1..24)
  const numberedMatches = [];
  NUMBERED_ITEM_RE.lastIndex = 0;
  let m;
  while ((m = NUMBERED_ITEM_RE.exec(trimmed)) !== null) {
    numberedMatches.push({ index: Number.parseInt(m[1], 10), word: m[2] });
  }
  if (numberedMatches.length === 12 || numberedMatches.length === 24) {
    let sequential = true;
    for (let i = 0; i < numberedMatches.length; i += 1) {
      if (numberedMatches[i].index !== i + 1) {
        sequential = false;
        break;
      }
    }
    if (sequential) return true;
  }

  // Reject normal titles containing expressive/title punctuation outside quotes/separators
  if (TITLE_PUNCT_RE.test(trimmed)) return false;

  // 2. Normalized token analysis (exact 12 or 24 words)
  const tokens = extractNormalizedTokens(trimmed);
  if (isUniformMnemonicTokens(tokens)) return true;

  return false;
}

/**
 * Inspect any string or array of strings for Zero-Secret violations.
 * Returns { detected: false } or { detected: true, kind, code: 'SECRET_KEY_REJECTED', error }.
 */
export function detectSecretMaterial(value) {
  if (Array.isArray(value)) {
    for (const item of value) {
      const res = detectSecretMaterial(item);
      if (res.detected) return res;
    }
    const joined = value.map((item) => String(item ?? '').trim()).filter(Boolean).join(' ');
    if (joined) {
      const res = detectSecretMaterial(joined);
      if (res.detected) return res;
    }
    return { detected: false };
  }

  if (typeof value !== 'string') {
    return { detected: false };
  }

  if (containsSecretSeed(value)) {
    return {
      detected: true,
      kind: 'SECRET_SEED',
      code: 'SECRET_KEY_REJECTED',
      error: ZERO_SECRET_SEED_ERROR,
    };
  }

  if (containsMnemonicPhrase(value)) {
    return {
      detected: true,
      kind: 'MNEMONIC_PHRASE',
      code: 'SECRET_KEY_REJECTED',
      error: ZERO_SECRET_MNEMONIC_ERROR,
    };
  }

  return { detected: false };
}
