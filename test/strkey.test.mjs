import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  crc16Xmodem,
  deriveTestPublicKey,
  encodeBase32,
  encodeEd25519PublicKey,
  shortenAddress,
  validatePublicKey,
} from '../src/crypto/strkey.mjs';

test('validates mathematically valid 56-char Ed25519 G... StrKey public keys', () => {
  const validKey = deriveTestPublicKey('creator-unit-test-1');
  assert.equal(validKey.length, 56);
  assert.ok(validKey.startsWith('G'));

  const res = validatePublicKey(validKey);
  assert.equal(res.valid, true);
  assert.equal(res.address, validKey);
  assert.equal(shortenAddress(validKey), `${validKey.slice(0, 4)}...${validKey.slice(-4)}`);
});

test('rejects tampered checksum on G... StrKey public key', () => {
  const validKey = deriveTestPublicKey('creator-checksum-check');
  const lastChar = validKey[55];
  const tamperedLast = lastChar === 'A' ? 'B' : 'A';
  const tampered = validKey.slice(0, 55) + tamperedLast;

  const res = validatePublicKey(tampered);
  assert.equal(res.valid, false);
  assert.equal(res.code, 'INVALID_CHECKSUM');
});

test('strictly rejects S... Ed25519 secret seeds without echoing secret value', () => {
  const raw32 = crypto.randomBytes(32);
  const payload = new Uint8Array(35);
  payload[0] = 18 << 3; // 0x90 ('S')
  payload.set(raw32, 1);
  const crc = crc16Xmodem(payload.subarray(0, 33));
  payload[33] = crc & 0xff;
  payload[34] = (crc >> 8) & 0xff;
  const secretSeed = encodeBase32(payload);
  assert.ok(secretSeed.startsWith('S'));

  const res = validatePublicKey(secretSeed);
  assert.equal(res.valid, false);
  assert.equal(res.code, 'SECRET_KEY_REJECTED');
  assert.ok(!res.error.includes(secretSeed));
});

test('strictly rejects 12-word and 24-word wallet passphrases without echoing them', () => {
  const phrase12 = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima';
  const res12 = validatePublicKey(phrase12);
  assert.equal(res12.valid, false);
  assert.equal(res12.code, 'SECRET_PASSPHRASE_REJECTED');
  assert.ok(!res12.error.includes('alpha'));

  const phrase24 = `${phrase12} ${phrase12}`;
  const res24 = validatePublicKey(phrase24);
  assert.equal(res24.valid, false);
  assert.equal(res24.code, 'SECRET_PASSPHRASE_REJECTED');
});

test('rejects lowercase, short strings, and invalid Base32', () => {
  const validKey = deriveTestPublicKey('case-test');
  assert.equal(validatePublicKey(validKey.toLowerCase()).valid, false);
  assert.equal(validatePublicKey('GSHORT').valid, false);
  assert.equal(validatePublicKey('').valid, false);
  assert.throws(() => encodeEd25519PublicKey(new Uint8Array(16)));
});
