/**
 * Exact BigInt stroop arithmetic for Pi Mainnet native amounts.
 * 1 Pi = 10,000,000 stroops (7 decimal places). Zero floating-point math.
 */

export const STROOPS_PER_PI = 10_000_000n;
const DECIMAL_PLACES = 7;

/**
 * Parse a Pi decimal string (e.g. "12.50", "0.0003140", "500") into exact BigInt stroops.
 */
export function parsePiToStroops(value) {
  if (typeof value === 'bigint') {
    if (value < 0n) throw new RangeError('Amount cannot be negative');
    return value;
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) {
      throw new RangeError('Amount must be a non-negative finite number');
    }
    return parsePiToStroops(value.toFixed(DECIMAL_PLACES));
  }

  if (typeof value !== 'string') {
    throw new TypeError('Amount must be a string, number, or bigint');
  }

  const trimmed = value.trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) {
    throw new RangeError(`Invalid Pi amount format: "${trimmed}"`);
  }

  const wholePart = BigInt(match[1]);
  const fracRaw = match[2] || '';
  if (fracRaw.length > DECIMAL_PLACES) {
    // Reject non-zero digits beyond 7 decimal places (sub-stroop)
    const extra = fracRaw.slice(DECIMAL_PLACES);
    if (!/^0+$/.test(extra)) {
      throw new RangeError(`Amount has more than ${DECIMAL_PLACES} decimal places: "${trimmed}"`);
    }
  }

  const fracPadded = fracRaw.slice(0, DECIMAL_PLACES).padEnd(DECIMAL_PLACES, '0');
  return wholePart * STROOPS_PER_PI + BigInt(fracPadded);
}

/**
 * Format BigInt stroops into an exact 7-decimal string matching Horizon ("0.0003140").
 */
export function formatStroopsExact(stroops) {
  const val = BigInt(stroops);
  const sign = val < 0n ? '-' : '';
  const abs = val < 0n ? -val : val;
  const whole = abs / STROOPS_PER_PI;
  const frac = (abs % STROOPS_PER_PI).toString().padStart(DECIMAL_PLACES, '0');
  return `${sign}${whole}.${frac}`;
}

/**
 * Format BigInt stroops for human display:
 * - Sub-0.01 Pi values preserve full 7 decimals (e.g. "0.0003140") so dust is never rounded to "0.00"
 * - Normal values show at least 2 decimals and trim extra trailing zeros up to 7 decimals (e.g. "12.50", "0.125")
 */
export function formatStroopsDisplay(stroops) {
  const val = BigInt(stroops);
  const sign = val < 0n ? '-' : '';
  const abs = val < 0n ? -val : val;
  const whole = abs / STROOPS_PER_PI;
  const fracFull = (abs % STROOPS_PER_PI).toString().padStart(DECIMAL_PLACES, '0');

  if (abs > 0n && abs < 100_000n) {
    // < 0.01 Pi: keep full 7 decimals so 0.0003140 displays faithfully
    return `${sign}${whole}.${fracFull}`;
  }

  let trimmed = fracFull.replace(/0+$/, '');
  if (trimmed.length < 2) {
    trimmed = trimmed.padEnd(2, '0');
  }
  return `${sign}${whole}.${trimmed}`;
}

/**
 * Compute integer progress percentage with 1 decimal precision (basis points / 10 -> 0.0%..100.0%).
 */
export function computeGoalProgress(currentStroops, targetStroops) {
  const current = BigInt(currentStroops);
  const target = BigInt(targetStroops);
  if (target <= 0n) {
    return {
      currentStroops: current.toString(),
      targetStroops: '0',
      currentPi: formatStroopsDisplay(current),
      targetPi: '0.00',
      percentDisplay: '0.0',
      percentNumber: 0,
      clampedPercent: 0,
    };
  }

  // Tenths of a percent using pure integer BigInt division
  const tenths = (current * 1000n) / target;
  const wholePct = tenths / 10n;
  const decPct = tenths % 10n;
  const percentNumber = Number(wholePct) + Number(decPct) / 10;
  const clampedPercent = Math.min(100, Math.max(0, percentNumber));

  return {
    currentStroops: current.toString(),
    targetStroops: target.toString(),
    currentPi: formatStroopsDisplay(current),
    targetPi: formatStroopsDisplay(target),
    percentDisplay: `${wholePct}.${decPct}`,
    percentNumber,
    clampedPercent,
  };
}
