/**
 * Pure Ed25519 StrKey validator & encoder for Pi Mainnet / Stellar public keys (G...).
 * Strictly rejects secret keys (S...) and 12/24-word passphrases (Zero-Secret guarantee).
 */
import crypto from 'node:crypto';
import {
  containsMnemonicPhrase,
  containsSecretSeed,
  ZERO_SECRET_SEED_ERROR,
} from './zero-secret.mjs';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BASE32_LOOKUP = new Int8Array(128).fill(-1);
for (let i = 0; i < BASE32_ALPHABET.length; i += 1) {
  BASE32_LOOKUP[BASE32_ALPHABET.charCodeAt(i)] = i;
}

const VERSION_ED25519_PUBLIC_KEY = 6 << 3; // 0x30 ('G')
const VERSION_ED25519_SECRET_SEED = 18 << 3; // 0x90 ('S')

export function crc16Xmodem(bytes) {
  let crc = 0x0000;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i] << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc;
}

export function decodeBase32(str) {
  if (typeof str !== 'string' || str.length === 0 || (str.length * 5) % 8 !== 0) {
    return null;
  }
  const outLen = (str.length * 5) / 8;
  const out = new Uint8Array(outLen);
  let buffer = 0;
  let bitsLeft = 0;
  let outIndex = 0;

  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code >= 128) return null;
    const val = BASE32_LOOKUP[code];
    if (val === -1) return null;
    buffer = (buffer << 5) | val;
    bitsLeft += 5;
    if (bitsLeft >= 8) {
      bitsLeft -= 8;
      out[outIndex] = (buffer >> bitsLeft) & 0xff;
      outIndex += 1;
    }
  }
  return out;
}

export function encodeBase32(bytes) {
  let out = '';
  let buffer = 0;
  let bitsLeft = 0;

  for (let i = 0; i < bytes.length; i += 1) {
    buffer = (buffer << 8) | bytes[i];
    bitsLeft += 8;
    while (bitsLeft >= 5) {
      bitsLeft -= 5;
      out += BASE32_ALPHABET[(buffer >> bitsLeft) & 0x1f];
    }
  }
  if (bitsLeft > 0) {
    out += BASE32_ALPHABET[(buffer << (5 - bitsLeft)) & 0x1f];
  }
  return out;
}

export function encodeEd25519PublicKey(raw32Bytes) {
  if (!(raw32Bytes instanceof Uint8Array) || raw32Bytes.length !== 32) {
    throw new Error('Expected 32-byte Ed25519 public key');
  }
  const payload = new Uint8Array(35);
  payload[0] = VERSION_ED25519_PUBLIC_KEY;
  payload.set(raw32Bytes, 1);
  const crc = crc16Xmodem(payload.subarray(0, 33));
  payload[33] = crc & 0xff;
  payload[34] = (crc >> 8) & 0xff;
  return encodeBase32(payload);
}

/**
 * Deterministic valid G... public key derived from a label (for isolated simulated scenarios & tests).
 */
export function deriveTestPublicKey(label) {
  const hash = crypto.createHash('sha256').update(`patronwall-sim:${label}`).digest();
  return encodeEd25519PublicKey(new Uint8Array(hash));
}

/**
 * Validates a Pi Mainnet creator public receive key.
 * Returns { valid: true, address } or { valid: false, code, error }.
 * Never echoes back secret keys or passphrases in errors.
 */
export function validatePublicKey(input) {
  if (typeof input !== 'string') {
    return {
      valid: false,
      code: 'INVALID_TYPE',
      error: 'Creator public key must be a 56-character G... StrKey address.',
    };
  }

  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return {
      valid: false,
      code: 'EMPTY',
      error: 'Enter a 56-character Pi Mainnet public receive address starting with G.',
    };
  }

  // Zero-Secret guard: detect S... secret seeds first (including quoted "S..." or wrapped variants)
  if (containsSecretSeed(trimmed)) {
    const unwrapped = trimmed.replace(/^[\s"'`“”‘’()[\]{}<>:;,.]+|[\s"'`“”‘’()[\]{}<>:;,.]+$/g, '');
    if (/^S[A-Z2-7]{55}$/i.test(unwrapped)) {
      const decodedSecret = decodeBase32(unwrapped.toUpperCase());
      if (decodedSecret && decodedSecret[0] === VERSION_ED25519_SECRET_SEED) {
        return {
          valid: false,
          code: 'SECRET_KEY_REJECTED',
          error: ZERO_SECRET_SEED_ERROR,
        };
      }
    }
    return {
      valid: false,
      code: 'SECRET_KEY_REJECTED',
      error: ZERO_SECRET_SEED_ERROR,
    };
  }

  // Zero-Secret guard: detect seed phrases / passphrases (multiple words, comma/numbered mnemonics)
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length >= 2 || containsMnemonicPhrase(trimmed)) {
    return {
      valid: false,
      code: 'SECRET_PASSPHRASE_REJECTED',
      error:
        'Zero-Secret Policy: Passphrases and 12/24-word seed phrases are strictly rejected and never stored. Enter only your public G... receive address.',
    };
  }

  if (trimmed !== trimmed.toUpperCase()) {
    return {
      valid: false,
      code: 'INVALID_CASE',
      error: 'Pi Mainnet StrKey public addresses must be uppercase (56 characters starting with G).',
    };
  }

  if (trimmed.length !== 56 || !trimmed.startsWith('G')) {
    return {
      valid: false,
      code: 'INVALID_FORMAT',
      error: 'Creator receive address must be a 56-character Ed25519 public key starting with G.',
    };
  }

  const decoded = decodeBase32(trimmed);
  if (!decoded || decoded.length !== 35) {
    return {
      valid: false,
      code: 'INVALID_BASE32',
      error: 'Creator receive address contains invalid Base32 characters.',
    };
  }

  if (decoded[0] !== VERSION_ED25519_PUBLIC_KEY) {
    return {
      valid: false,
      code: 'INVALID_VERSION_BYTE',
      error: 'Creator receive address has an invalid StrKey version byte (expected Ed25519 public key G...).',
    };
  }

  const expectedCrc = crc16Xmodem(decoded.subarray(0, 33));
  const actualCrc = decoded[33] | (decoded[34] << 8);
  if (expectedCrc !== actualCrc) {
    return {
      valid: false,
      code: 'INVALID_CHECKSUM',
      error: 'Creator receive address failed CRC16-XMODEM checksum verification.',
    };
  }

  return {
    valid: true,
    address: trimmed,
  };
}

export function shortenAddress(address) {
  if (typeof address !== 'string' || address.length < 12) return String(address || '');
  return `${address.slice(0, 4)}...${address.slice(-4)}`;
}
