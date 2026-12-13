import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeGoalProgress,
  formatStroopsDisplay,
  formatStroopsExact,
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
