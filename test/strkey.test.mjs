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
import { detectSecretMaterial } from '../src/crypto/zero-secret.mjs';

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

test('P0-1: rejects quoted and wrapped S... secret seeds with SECRET_KEY_REJECTED (not INVALID_FORMAT)', () => {
  const raw32 = crypto.randomBytes(32);
  const payload = new Uint8Array(35);
  payload[0] = 18 << 3;
  payload.set(raw32, 1);
  const crc = crc16Xmodem(payload.subarray(0, 33));
  payload[33] = crc & 0xff;
  payload[34] = (crc >> 8) & 0xff;
  const seed = encodeBase32(payload);

  for (const variant of [`"${seed}"`, `'${seed}'`, `(${seed})`, `  "${seed}"  `, `seed: ${seed}`]) {
    const res = validatePublicKey(variant);
    assert.equal(res.valid, false);
    assert.equal(res.code, 'SECRET_KEY_REJECTED', `Expected SECRET_KEY_REJECTED for variant`);
    assert.ok(!res.error.includes(seed));

    const det = detectSecretMaterial(variant);
    assert.equal(det.detected, true);
    assert.equal(det.code, 'SECRET_KEY_REJECTED');
  }
});

test('P0-1: detectSecretMaterial catches 12/24-word mnemonics across formats with 0 false positives on normal English titles', () => {
  const words12 = [
    'abandon', 'ability', 'able', 'about', 'above', 'absent',
    'absorb', 'abstract', 'absurd', 'abuse', 'access', 'accident',
  ];
  const words24 = [
    ...words12,
    'account', 'accuse', 'achieve', 'acid', 'acoustic', 'acquire',
    'across', 'act', 'action', 'actor', 'actress', 'actual',
  ];

  const truePositives = [
    words12.join(' '),
    words24.join(' '),
    words12.join('\n'),
    words24.join(', '),
    `"${words12.join(' ')}"`,
    words12.map((w) => `"${w}"`).join(', '),
    words12.map((w, i) => `${i + 1}. ${w}`).join(' '),
    words12.map((w, i) => `${i + 1}) ${w}`).join('\n'),
    words24.map((w, i) => `${i + 1}. ${w}`).join('\n'),
    `recovery phrase: ${words12.join(' ')}`,
    words12.map((w) => w.toUpperCase()).join(' '),
    words12, // array form (e.g. bannedWords)
  ];

  for (const sample of truePositives) {
    const res = detectSecretMaterial(sample);
    assert.equal(res.detected, true, `Expected mnemonic detection for: ${JSON.stringify(sample).slice(0, 48)}`);
    assert.equal(res.code, 'SECRET_KEY_REJECTED');
  }

  const trueNegatives = [
    'Studio Broadcast Goal',
    'New Streaming Mic & Audio Interface Fund',
    '2026 Q4 Studio Upgrade: New Camera, Audio Mixer, and Lighting Kit!',
    'Help Us Build The Best Open Source Pi Studio For Live Streamers',
    'Support our weekly Pi Network live coding stream and open source tools',
    'My 12 hour charity coding marathon stream for open source Pi developers',
    'Building a fast zero fee open source broadcast studio for every creator',
    'Help fund our weekly live coding stream for new gear right now',
    'Support live tips for great open tools with fast sync every day',
    'pigcv,314159,airdrop',
    'pigcv, 314159, airdrop, spamlink, fakeclaim',
    'Weekend Indie Dev Stream: Shipping PatronWall v1.0.0 With Zero Platform Fees',
  ];

  for (const title of trueNegatives) {
    const res = detectSecretMaterial(title);
    assert.equal(res.detected, false, `False positive on normal English title: "${title}"`);
  }
});
