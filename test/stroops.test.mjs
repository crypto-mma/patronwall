import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeGoalProgress,
  formatStroopsDisplay,
  formatStroopsExact,
  MAX_PI_AMOUNT,
  MAX_STROOPS,
  parsePiToStroops,
  STROOPS_PER_PI,
} from '../src/domain/stroops.mjs';

test('parses exact Pi amounts into BigInt stroops without floating-point error', () => {
  assert.equal(parsePiToStroops('1'), STROOPS_PER_PI);
  assert.equal(parsePiToStroops('0.0003140'), 3_140n);
  assert.equal(parsePiToStroops('0.001'), 10_000n);
  assert.equal(parsePiToStroops('0.1'), 1_000_000n);
  assert.equal(parsePiToStroops('12.50'), 125_000_000n);
  assert.equal(parsePiToStroops('123456.7890123'), 1_234_567_890_123n);
  assert.equal(parsePiToStroops('0'), 0n);
});

test('rejects negative, malformed, or sub-stroop amounts', () => {
  assert.throws(() => parsePiToStroops('-1.0'));
  assert.throws(() => parsePiToStroops('abc'));
  assert.throws(() => parsePiToStroops('0.00000001'));
  assert.throws(() => parsePiToStroops(Number.NaN));
});

test('formats stroops accurately for exact Horizon and human display', () => {
  assert.equal(formatStroopsExact(3_140n), '0.0003140');
  assert.equal(formatStroopsDisplay(3_140n), '0.0003140');
  assert.equal(formatStroopsDisplay(10_000n), '0.0010000');
  assert.equal(formatStroopsDisplay(125_000_000n), '12.50');
  assert.equal(formatStroopsDisplay(1_250_000n), '0.125');
  assert.equal(formatStroopsDisplay(0n), '0.00');
});

test('computes goal progress with exact integer BigInt arithmetic', () => {
  const p = computeGoalProgress(3_425_000_000n, 5_000_000_000n);
  assert.equal(p.currentPi, '342.50');
  assert.equal(p.targetPi, '500.00');
  assert.equal(p.percentDisplay, '68.5');
  assert.equal(p.clampedPercent, 68.5);

  const over = computeGoalProgress(6_000_000_000n, 5_000_000_000n);
  assert.equal(over.percentDisplay, '120.0');
  assert.equal(over.clampedPercent, 100);
});

test('P0-4: enforces 100,000,000,000 Pi max cap and prevents Infinity/NaN/null in computeGoalProgress', () => {
  assert.equal(MAX_PI_AMOUNT, 100_000_000_000n);
  assert.equal(MAX_STROOPS, 1_000_000_000_000_000_000n);

  // Exact cap allowed
  assert.equal(parsePiToStroops('100000000000'), MAX_STROOPS);
  assert.equal(parsePiToStroops('100000000000.0000000'), MAX_STROOPS);
  assert.equal(parsePiToStroops(MAX_STROOPS), MAX_STROOPS);

  // Anything above cap or scientific notation rejected
  assert.throws(() => parsePiToStroops('100000000000.0000001'));
  assert.throws(() => parsePiToStroops('100000000001'));
  assert.throws(() => parsePiToStroops(`1${'0'.repeat(160)}`));
  assert.throws(() => parsePiToStroops('1e160'));
  assert.throws(() => parsePiToStroops(1e160));
  assert.throws(() => parsePiToStroops(MAX_STROOPS + 1n));

  // Extreme BigInt progress never yields Infinity, NaN, or JSON null
  const huge = computeGoalProgress(10n ** 400n, 1n);
  assert.equal(Number.isFinite(huge.percentNumber), true);
  assert.equal(Number.isFinite(huge.clampedPercent), true);
  assert.equal(huge.clampedPercent, 100);
  const serialized = JSON.parse(JSON.stringify(huge));
  assert.equal(typeof serialized.percentNumber, 'number');
  assert.equal(typeof serialized.clampedPercent, 'number');
});
