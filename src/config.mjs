/**
 * Runtime configuration loader & validator.
 * Every environment variable exposed in solohost/config_options.yml is wired here.
 */
import path from 'node:path';
import { validatePublicKey } from './crypto/strkey.mjs';
import { detectSecretMaterial } from './crypto/zero-secret.mjs';
import { parsePiToStroops, formatStroopsDisplay } from './domain/stroops.mjs';

function parseBool(value, fallback = false) {
  if (typeof value === 'boolean') return value;
  if (typeof value !== 'string') return fallback;
  const norm = value.trim().toLowerCase();
  if (norm === 'true' || norm === '1' || norm === 'yes') return true;
  if (norm === 'false' || norm === '0' || norm === 'no') return false;
  return fallback;
}

function parsePositiveInt(value, fallback, minVal = 1, maxVal = 600_000) {
  const num = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(num) || num < minVal || num > maxVal) return fallback;
  return num;
}

function parsePiSafe(value, fallbackPi) {
  try {
    if (value === undefined || value === null || String(value).trim() === '') {
      return parsePiToStroops(fallbackPi);
    }
    return parsePiToStroops(String(value));
  } catch {
    return parsePiToStroops(fallbackPi);
  }
}

export function parseBannedWords(raw) {
  if (Array.isArray(raw)) {
    return raw.map((w) => String(w).trim().toLowerCase()).filter(Boolean);
  }
  if (typeof raw !== 'string') return [];
  return raw
    .split(/[\n,]/)
    .map((w) => w.trim().toLowerCase())
    .filter(Boolean);
}

export const DEFAULT_PRESET_AMOUNTS = '1,5,12.5,50';
export const CREATOR_NAME_MAX = 48;
export const CREATOR_BIO_MAX = 120;

function cleanProfileText(raw, maxLength) {
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!text || detectSecretMaterial(text).detected) return '';
  return text.slice(0, maxLength);
}

/**
 * Normalize a public creator handle to `@name`. Returns '' for empty input and null when invalid.
 */
export function normalizeCreatorHandle(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  const bare = text.replace(/^@/, '');
  if (!/^[A-Za-z0-9_.]{1,30}$/.test(bare)) return null;
  return `@${bare}`;
}

/**
 * Parse 1-6 positive tip preset amounts from a CSV string or an array. Returns stroops or null when invalid.
 */
export function parsePresetAmounts(raw) {
  const parts = Array.isArray(raw) ? raw.map(String) : String(raw ?? '').split(',');
  const values = parts.map((p) => p.trim()).filter(Boolean);
  if (values.length < 1 || values.length > 6) return null;
  try {
    const stroops = values.map((v) => parsePiToStroops(v));
    if (stroops.some((s) => s <= 0n)) return null;
    return stroops;
  } catch {
    return null;
  }
}

export function loadConfig(env = process.env) {
  const port = parsePositiveInt(env.PORT, 8080, 1, 65535);
  const host = (env.HOST || '0.0.0.0').trim();
  const dataDir = path.resolve(env.DATA_DIR || './data');
  const horizonUrl = (env.HORIZON_URL || 'https://api.mainnet.minepi.com').trim().replace(/\/+$/, '');
  const previewMode = parseBool(env.PREVIEW_MODE, true);
  const publicPreviewReadonly = parseBool(env.PUBLIC_PREVIEW_READONLY, false);

  let creatorAddress = '';
  let creatorAddressError = null;
  if (env.CREATOR_ADDRESS && String(env.CREATOR_ADDRESS).trim() !== '') {
    const check = validatePublicKey(String(env.CREATOR_ADDRESS));
    if (check.valid) {
      creatorAddress = check.address;
    } else {
      // Never store or log the invalid secret/passphrase value
      creatorAddressError = check.error;
    }
  }

  const rawTitle = String(env.CAMPAIGN_TITLE || 'Studio Broadcast Goal');
  const campaignTitle =
    detectSecretMaterial(rawTitle).detected
      ? 'Studio Broadcast Goal'
      : rawTitle.trim().slice(0, 80) || 'Studio Broadcast Goal';
  const goalTargetStroops = parsePiSafe(env.GOAL_TARGET_PI, '500');
  const dustQuarantineStroops = parsePiSafe(env.DUST_QUARANTINE_PI, '0.001');
  const minAlertStroops = parsePiSafe(env.MIN_ALERT_PI, '0.1');
  const alertDurationMs = parsePositiveInt(env.ALERT_DURATION_MS, 5000, 1000, 30_000);
  const senderRateLimitMs = parsePositiveInt(env.SENDER_RATE_LIMIT_MS, 15_000, 0, 300_000);
  const rawBanned = env.BANNED_WORDS ?? 'pigcv,314159,airdrop';
  const bannedWords = detectSecretMaterial(rawBanned).detected
    ? parseBannedWords('pigcv,314159,airdrop')
    : parseBannedWords(rawBanned);

  // Public creator profile for the tip page (all optional; the page falls back to the campaign title)
  const creatorName = cleanProfileText(env.CREATOR_NAME, CREATOR_NAME_MAX);
  const creatorHandle = normalizeCreatorHandle(cleanProfileText(env.CREATOR_HANDLE, 31)) || '';
  const creatorBio = cleanProfileText(env.CREATOR_BIO, CREATOR_BIO_MAX);
  const presetAmountsStroops =
    parsePresetAmounts(env.PRESET_AMOUNTS_PI) || parsePresetAmounts(DEFAULT_PRESET_AMOUNTS);

  // Tier thresholds (30-day rolling stroops)
  const bronzeMinStroops = parsePiSafe(env.BRONZE_MIN_PI, '1');
  const silverMinStroops = parsePiSafe(env.SILVER_MIN_PI, '10');
  const goldMinStroops = parsePiSafe(env.GOLD_MIN_PI, '50');

  return {
    port,
    host,
    dataDir,
    horizonUrl,
    previewMode,
    publicPreviewReadonly,
    creatorAddress,
    creatorAddressError,
    campaignTitle,
    creatorName,
    creatorHandle,
    creatorBio,
    presetAmountsStroops,
    goalTargetStroops,
    dustQuarantineStroops,
    minAlertStroops,
    alertDurationMs,
    senderRateLimitMs,
    bannedWords,
    tierThresholds: {
      bronze: bronzeMinStroops,
      silver: silverMinStroops,
      gold: goldMinStroops,
    },
  };
}

export { cleanProfileText };

export function serializeRuntimeSettings(settings) {
  return {
    creatorAddress: settings.creatorAddress || '',
    campaignTitle: settings.campaignTitle,
    creatorName: settings.creatorName || '',
    creatorHandle: settings.creatorHandle || '',
    creatorBio: settings.creatorBio || '',
    presetAmountsPi: (settings.presetAmountsStroops || []).map((s) => formatStroopsDisplay(s)),
    goalTargetPi: formatStroopsDisplay(settings.goalTargetStroops),
    goalTargetStroops: settings.goalTargetStroops.toString(),
    dustQuarantinePi: formatStroopsDisplay(settings.dustQuarantineStroops),
    dustQuarantineStroops: settings.dustQuarantineStroops.toString(),
    minAlertPi: formatStroopsDisplay(settings.minAlertStroops),
    minAlertStroops: settings.minAlertStroops.toString(),
    alertDurationMs: settings.alertDurationMs,
    senderRateLimitMs: settings.senderRateLimitMs,
    bannedWords: settings.bannedWords,
    bannedWordsCsv: settings.bannedWords.join(', '),
    previewMode: settings.previewMode,
    publicPreviewReadonly: Boolean(settings.publicPreviewReadonly),
    horizonUrl: settings.horizonUrl,
    tierThresholds: {
      bronzePi: formatStroopsDisplay(settings.tierThresholds.bronze),
      silverPi: formatStroopsDisplay(settings.tierThresholds.silver),
      goldPi: formatStroopsDisplay(settings.tierThresholds.gold),
    },
  };
}
