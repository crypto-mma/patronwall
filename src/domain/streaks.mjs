/**
 * Rolling 30-day voluntary supporter ledger, tiers (Bronze / Silver / Gold),
 * consecutive 30-day renewal streak counter, and renewal D-day countdown.
 * All monetary aggregation uses exact BigInt stroops.
 */
import { formatStroopsDisplay, STROOPS_PER_PI } from './stroops.mjs';
import { shortenAddress } from '../crypto/strkey.mjs';

export const WINDOW_DAYS = 30;
export const WINDOW_MS = WINDOW_DAYS * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const DEFAULT_TIER_THRESHOLDS = {
  bronze: 1n * STROOPS_PER_PI, // >= 1 Pi in rolling 30 days
  silver: 10n * STROOPS_PER_PI, // >= 10 Pi in rolling 30 days
  gold: 50n * STROOPS_PER_PI, // >= 50 Pi in rolling 30 days
};

export function resolveTier(rolling30dStroops, thresholds = DEFAULT_TIER_THRESHOLDS) {
  const amt = BigInt(rolling30dStroops);
  if (amt >= thresholds.gold) return 'GOLD';
  if (amt >= thresholds.silver) return 'SILVER';
  if (amt >= thresholds.bronze) return 'BRONZE';
  return 'SUPPORTER';
}

/**
 * Compute consecutive 30-day renewal streak for a single supporter's verified timestamps (ascending ms).
 * Period 0 is [now - 30d, now], Period 1 is [now - 60d, now - 30d], Period k is [now - (k+1)*30d, now - k*30d].
 */
export function computeConsecutive30DayStreak(timestampsMs, nowMs) {
  if (!timestampsMs || timestampsMs.length === 0) return 0;

  const activeBuckets = new Set();
  for (const ts of timestampsMs) {
    const diff = nowMs - ts;
    if (diff < 0) {
      activeBuckets.add(0);
    } else {
      const bucket = Math.floor(diff / WINDOW_MS);
      activeBuckets.add(bucket);
    }
  }

  let streak = 0;
  while (activeBuckets.has(streak)) {
    streak += 1;
  }
  return streak;
}

/**
 * Aggregate verified supporter events into the 30-day voluntary renewal leaderboard.
 * Expects rows with: { from_account, amount_stroops, created_at, tx_hash, display_memo }
 */
export function buildSupporterWall(verifiedEvents, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const thresholds = options.tierThresholds ?? DEFAULT_TIER_THRESHOLDS;
  const windowStartMs = nowMs - WINDOW_MS;

  const bySupporter = new Map();

  for (const ev of verifiedEvents) {
    const from = ev.from_account;
    if (!from) continue;
    const amount = BigInt(ev.amount_stroops);
    const ts = Date.parse(ev.created_at);
    const eventMs = Number.isFinite(ts) ? ts : nowMs;

    let entry = bySupporter.get(from);
    if (!entry) {
      entry = {
        address: from,
        shortAddress: shortenAddress(from),
        rolling30dStroops: 0n,
        lifetimeStroops: 0n,
        tipCount30d: 0,
        tipCountLifetime: 0,
        timestampsMs: [],
        lastTipMs: 0,
        lastTipUtc: ev.created_at,
        lastTxHash: ev.tx_hash,
        lastMemo: ev.display_memo || '',
      };
      bySupporter.set(from, entry);
    }

    entry.lifetimeStroops += amount;
    entry.tipCountLifetime += 1;
    entry.timestampsMs.push(eventMs);

    if (eventMs >= windowStartMs) {
      entry.rolling30dStroops += amount;
      entry.tipCount30d += 1;
    }

    if (eventMs >= entry.lastTipMs) {
      entry.lastTipMs = eventMs;
      entry.lastTipUtc = ev.created_at;
      entry.lastTxHash = ev.tx_hash;
      entry.lastMemo = ev.display_memo || '';
    }
  }

  const supporters = [];
  let totalRolling30dStroops = 0n;
  let totalLifetimeStroops = 0n;

  for (const entry of bySupporter.values()) {
    totalRolling30dStroops += entry.rolling30dStroops;
    totalLifetimeStroops += entry.lifetimeStroops;

    const streakCount = computeConsecutive30DayStreak(entry.timestampsMs, nowMs);
    const renewalDeadlineMs = entry.lastTipMs + WINDOW_MS;
    const daysRemaining = Math.max(0, Math.ceil((renewalDeadlineMs - nowMs) / DAY_MS));
    const tier = resolveTier(entry.rolling30dStroops, thresholds);

    supporters.push({
      address: entry.address,
      shortAddress: entry.shortAddress,
      tier,
      streakCount,
      renewalDaysRemaining: daysRemaining,
      renewalLabel: streakCount > 0 ? `Renews D-${String(daysRemaining).padStart(2, '0')}` : 'Expired',
      rolling30dStroops: entry.rolling30dStroops.toString(),
      rolling30dPi: formatStroopsDisplay(entry.rolling30dStroops),
      lifetimeStroops: entry.lifetimeStroops.toString(),
      lifetimePi: formatStroopsDisplay(entry.lifetimeStroops),
      tipCount30d: entry.tipCount30d,
      tipCountLifetime: entry.tipCountLifetime,
      lastTipUtc: entry.lastTipUtc,
      lastTxHash: entry.lastTxHash,
      lastMemo: entry.lastMemo,
      explorerUrl: `https://blockexplorer.minepi.com/mainnet/transactions/${encodeURIComponent(entry.lastTxHash)}`,
    });
  }

  supporters.sort((a, b) => {
    const diff30 = BigInt(b.rolling30dStroops) - BigInt(a.rolling30dStroops);
    if (diff30 !== 0n) return diff30 > 0n ? 1 : -1;
    if (b.streakCount !== a.streakCount) return b.streakCount - a.streakCount;
    return BigInt(b.lifetimeStroops) > BigInt(a.lifetimeStroops) ? 1 : -1;
  });

  return {
    supporters,
    totalSupporters: supporters.length,
    active30dSupporters: supporters.filter((s) => s.streakCount > 0).length,
    totalRolling30dStroops: totalRolling30dStroops.toString(),
    totalRolling30dPi: formatStroopsDisplay(totalRolling30dStroops),
    totalLifetimeStroops: totalLifetimeStroops.toString(),
    totalLifetimePi: formatStroopsDisplay(totalLifetimeStroops),
  };
}
