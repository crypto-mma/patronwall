/**
 * 6 Deterministic Scenarios for SIMULATED TIP STUDIO (P1-5).
 * Completely isolated from LIVE mainnet creator data and Live Mainnet Firehose.
 */
import crypto from 'node:crypto';
import { deriveTestPublicKey } from '../crypto/strkey.mjs';

export const SIM_CREATOR_ADDRESS = deriveTestPublicKey('patronwall-sim-creator-v1');

const SUPPORTER_ALPHA = deriveTestPublicKey('supporter-alpha');
const SUPPORTER_GOLD = deriveTestPublicKey('supporter-gold-streak');
const SPAMMER_1 = deriveTestPublicKey('spammer-pigcv-1');
const SPAMMER_2 = deriveTestPublicKey('spammer-pigcv-2');
const ATTACKER_XSS = deriveTestPublicKey('attacker-xss-memo');
const SUPPORTER_DEDUPE = deriveTestPublicKey('supporter-cursor-dedupe');
const SUPPORTER_BACKFILL = deriveTestPublicKey('supporter-offline-backfill');

function makeHash(seed) {
  return crypto.createHash('sha256').update(seed).digest('hex');
}

export const SCENARIO_CATALOG = [
  {
    id: 'normal_tip',
    label: 'Normal Verified Tip',
    badge: '+12.50 Pi',
    description: 'Verified mainnet tip fires OBS alert popup and increments campaign goal bar.',
    tone: 'cyan',
  },
  {
    id: 'gold_streak',
    label: '30-Day Gold Streak',
    badge: 'GOLD 3x',
    description: 'Consecutive 30-day renewal upgrades supporter to Gold Streak 3x tier.',
    tone: 'cyan',
  },
  {
    id: 'spam_wave',
    label: '0.0003140 Pi Spam Wave',
    badge: '5x DUST',
    description: 'Real-world pigcv.net dust wave quarantined by Broadcast Shield (0 goal/alert impact).',
    tone: 'coral',
  },
  {
    id: 'xss_phishing',
    label: 'XSS & Phishing Memo',
    badge: 'XSS 0%',
    description: 'Valid tip carrying script tag and phishing URL is neutralized to [Message Filtered].',
    tone: 'coral',
  },
  {
    id: 'cursor_duplicate',
    label: 'Reconnect Cursor Duplicate',
    badge: 'DEDUPE',
    description: 'Replays identical (tx_hash, op_id) after reconnect: 0 duplicate credits or popups.',
    tone: 'slate',
  },
  {
    id: 'silent_backfill',
    label: 'Offline Silent Backfill',
    badge: 'SILENT',
    description: 'Missed tips caught up via REST backfill: credited silently with 0 OBS popups.',
    tone: 'slate',
  },
];

/**
 * Generate Horizon-shaped payment records for a given scenario id.
 * Each run increments runSeq so repeated clicks produce fresh tx hashes (except cursor_duplicate which intentionally replays!).
 */
export function buildScenarioEvents(scenarioId, runSeq = 1, nowMs = Date.now()) {
  const nowIso = new Date(nowMs).toISOString();
  const baseLedger = 30238500 + runSeq * 10;
  const baseToken = BigInt('129873387549800000') + BigInt(runSeq * 100);

  switch (scenarioId) {
    case 'normal_tip': {
      const txHash = makeHash(`sim-normal-${runSeq}-${nowMs}`);
      return {
        scenarioId,
        isBackfill: false,
        records: [
          {
            id: `${baseToken + 1n}`,
            paging_token: `${baseToken + 1n}`,
            transaction_hash: txHash,
            type: 'payment',
            asset_type: 'native',
            from: SUPPORTER_ALPHA,
            to: SIM_CREATOR_ADDRESS,
            amount: '12.5000000',
            created_at: nowIso,
            transaction: {
              hash: txHash,
              ledger: baseLedger + 1,
              memo_type: 'text',
              memo: 'Keep building open-source Pi tools!',
            },
          },
        ],
      };
    }

    case 'gold_streak': {
      const dayMs = 24 * 60 * 60 * 1000;
      const t65 = new Date(nowMs - 65 * dayMs).toISOString();
      const t35 = new Date(nowMs - 35 * dayMs).toISOString();
      const tx1 = makeHash(`sim-gold-p2-${SUPPORTER_GOLD}`);
      const tx2 = makeHash(`sim-gold-p1-${SUPPORTER_GOLD}`);
      const tx3 = makeHash(`sim-gold-p0-${runSeq}-${nowMs}`);
      return {
        scenarioId,
        isBackfill: false,
        records: [
          // Prior two 30-day cycles (backfilled silently) + current cycle renewal
          {
            id: `${baseToken + 11n}`,
            paging_token: `${baseToken + 11n}`,
            transaction_hash: tx1,
            type: 'payment',
            asset_type: 'native',
            from: SUPPORTER_GOLD,
            to: SIM_CREATOR_ADDRESS,
            amount: '25.0000000',
            created_at: t65,
            _forceBackfill: true,
            transaction: {
              hash: tx1,
              ledger: baseLedger - 200000,
              memo_type: 'text',
              memo: 'Cycle 1 voluntary support',
            },
          },
          {
            id: `${baseToken + 12n}`,
            paging_token: `${baseToken + 12n}`,
            transaction_hash: tx2,
            type: 'payment',
            asset_type: 'native',
            from: SUPPORTER_GOLD,
            to: SIM_CREATOR_ADDRESS,
            amount: '25.0000000',
            created_at: t35,
            _forceBackfill: true,
            transaction: {
              hash: tx2,
              ledger: baseLedger - 100000,
              memo_type: 'text',
              memo: 'Cycle 2 voluntary support',
            },
          },
          {
            id: `${baseToken + 13n}`,
            paging_token: `${baseToken + 13n}`,
            transaction_hash: tx3,
            type: 'payment',
            asset_type: 'native',
            from: SUPPORTER_GOLD,
            to: SIM_CREATOR_ADDRESS,
            amount: '55.0000000',
            created_at: nowIso,
            transaction: {
              hash: tx3,
              ledger: baseLedger + 2,
              memo_type: 'text',
              memo: '30-Day Gold Streak Renewal!',
            },
          },
        ],
      };
    }

    case 'spam_wave': {
      const spamMemos = [
        'www.pigcv.net 314159',
        'https://pigcv.net/claim-314159',
        'claim-pi-airdrop.xyz',
        'www.pigcv.net',
        '314159 GCV exchange https://evil.com',
      ];
      return {
        scenarioId,
        isBackfill: false,
        records: spamMemos.map((memo, idx) => {
          const txHash = makeHash(`sim-spam-${runSeq}-${idx}-${nowMs}`);
          return {
            id: `${baseToken + BigInt(20 + idx)}`,
            paging_token: `${baseToken + BigInt(20 + idx)}`,
            transaction_hash: txHash,
            type: 'payment',
            asset_type: 'native',
            from: idx % 2 === 0 ? SPAMMER_1 : SPAMMER_2,
            to: SIM_CREATOR_ADDRESS,
            amount: '0.0003140',
            created_at: nowIso,
            transaction: {
              hash: txHash,
              ledger: baseLedger + 3,
              memo_type: 'text',
              memo,
            },
          };
        }),
      };
    }

    case 'xss_phishing': {
      const txHash = makeHash(`sim-xss-${runSeq}-${nowMs}`);
      return {
        scenarioId,
        isBackfill: false,
        records: [
          {
            id: `${baseToken + 31n}`,
            paging_token: `${baseToken + 31n}`,
            transaction_hash: txHash,
            type: 'payment',
            asset_type: 'native',
            from: ATTACKER_XSS,
            to: SIM_CREATOR_ADDRESS,
            amount: '2.5000000',
            created_at: nowIso,
            transaction: {
              hash: txHash,
              ledger: baseLedger + 4,
              memo_type: 'text',
              memo: '<script>alert("xss")</script> https://pigcv.net/steal',
            },
          },
        ],
      };
    }

    case 'cursor_duplicate': {
      // Fixed deterministic (tx_hash, op_id) delivered twice to prove UNIQUE(tx_hash, op_id) idempotency
      const fixedTxHash = makeHash('sim-fixed-dedupe-tx-v1');
      const fixedOpId = '129873387549899901';
      const eventRecord = {
        id: fixedOpId,
        paging_token: fixedOpId,
        transaction_hash: fixedTxHash,
        type: 'payment',
        asset_type: 'native',
        from: SUPPORTER_DEDUPE,
        to: SIM_CREATOR_ADDRESS,
        amount: '5.0000000',
        created_at: nowIso,
        transaction: {
          hash: fixedTxHash,
          ledger: baseLedger + 5,
          memo_type: 'text',
          memo: 'Idempotent replay verification tip',
        },
      };
      return {
        scenarioId,
        isBackfill: false,
        records: [eventRecord, { ...eventRecord }],
      };
    }

    case 'silent_backfill': {
      const tx1 = makeHash(`sim-backfill-1-${runSeq}-${nowMs}`);
      const tx2 = makeHash(`sim-backfill-2-${runSeq}-${nowMs}`);
      return {
        scenarioId,
        isBackfill: true,
        records: [
          {
            id: `${baseToken + 41n}`,
            paging_token: `${baseToken + 41n}`,
            transaction_hash: tx1,
            type: 'payment',
            asset_type: 'native',
            from: SUPPORTER_BACKFILL,
            to: SIM_CREATOR_ADDRESS,
            amount: '8.0000000',
            created_at: nowIso,
            transaction: {
              hash: tx1,
              ledger: baseLedger + 6,
              memo_type: 'text',
              memo: 'Sent while stream was offline (silent catch-up 1)',
            },
          },
          {
            id: `${baseToken + 42n}`,
            paging_token: `${baseToken + 42n}`,
            transaction_hash: tx2,
            type: 'payment',
            asset_type: 'native',
            from: SUPPORTER_ALPHA,
            to: SIM_CREATOR_ADDRESS,
            amount: '4.0000000',
            created_at: nowIso,
            transaction: {
              hash: tx2,
              ledger: baseLedger + 7,
              memo_type: 'text',
              memo: 'Sent while stream was offline (silent catch-up 2)',
            },
          },
        ],
      };
    }

    default:
      throw new Error(`Unknown scenario: ${scenarioId}`);
  }
}
