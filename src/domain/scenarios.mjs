/**
 * 6 Deterministic Scenarios for SIMULATED TIP STUDIO (P1-5).
 * Completely isolated from LIVE mainnet creator data and Live Mainnet Firehose.
 */
import crypto from 'node:crypto';
import { deriveTestPublicKey } from '../crypto/strkey.mjs';

export const SIM_CREATOR_ADDRESS = deriveTestPublicKey('patronwall-sim-creator-v1');

const SUPPORTER_ALPHA = deriveTestPublicKey('supporter-alpha');
const SUPPORTER_GOLD = deriveTestPublicKey('supporter-gold-streak');
const SUPPORTER_KAI = deriveTestPublicKey('supporter-kai-dev');
const SUPPORTER_LEO = deriveTestPublicKey('supporter-leo-pi');
const SUPPORTER_HANA = deriveTestPublicKey('supporter-hana-studio');
const SPAMMER_1 = deriveTestPublicKey('spammer-pigcv-1');
const SPAMMER_2 = deriveTestPublicKey('spammer-pigcv-2');
const ATTACKER_XSS = deriveTestPublicKey('attacker-xss-memo');
const SUPPORTER_DEDUPE = deriveTestPublicKey('supporter-cursor-dedupe');
const SUPPORTER_BACKFILL = deriveTestPublicKey('supporter-offline-backfill');

export const SIM_SUPPORTER_HANDLES = new Map([
  [SUPPORTER_ALPHA, '@maya_builds'],
  [SUPPORTER_GOLD, '@sora_live'],
  [SUPPORTER_KAI, '@kai_dev'],
  [SUPPORTER_LEO, '@leo_pi'],
  [SUPPORTER_HANA, '@hana_studio'],
  [SUPPORTER_DEDUPE, '@nina_stream'],
  [SUPPORTER_BACKFILL, '@omar_code'],
]);

export function lookupSimHandle(address) {
  return SIM_SUPPORTER_HANDLES.get(address) || '';
}

const STREAM_TIP_ROTATION = [
  {
    from: SUPPORTER_KAI,
    amount: '8.5000000',
    memo: 'Coffee on me for tonight\'s live build!',
  },
  {
    from: SUPPORTER_HANA,
    amount: '15.0000000',
    memo: 'Clean OBS setup, glad to support the stream.',
  },
  {
    from: SUPPORTER_LEO,
    amount: '5.0000000',
    memo: 'New mic sounds super crisp tonight!',
  },
  {
    from: SUPPORTER_GOLD,
    amount: '20.0000000',
    memo: 'Thanks for shipping the open-source toolkit!',
  },
  {
    from: SUPPORTER_ALPHA,
    amount: '12.5000000',
    memo: 'Keep building open-source Pi tools!',
  },
];

function makeHash(seed) {
  return crypto.createHash('sha256').update(seed).digest('hex');
}

/**
 * Deterministic initial broadcast stage seed for a visitor's isolated preview session.
 * Populates 75.00 / 500.00 Pi rolling 30-day goal, 4 supporters, 2 quarantined dust records
 * (for the Safety tab), and an immediately active +12.50 Pi popup on the stage.
 */
export function buildBootstrapEvents(nowMs = Date.now()) {
  const dayMs = 24 * 60 * 60 * 1000;
  const nowIso = new Date(nowMs).toISOString();
  const baseLedger = 30238500;
  const baseToken = BigInt('129873387549700000');

  const txGold1 = makeHash('sim-boot-gold-p2');
  const txGold2 = makeHash('sim-boot-gold-p1');
  const txGold3 = makeHash('sim-boot-gold-p0');
  const txKai = makeHash('sim-boot-kai');
  const txLeo = makeHash('sim-boot-leo');
  const txSpam1 = makeHash('sim-boot-spam-1');
  const txSpam2 = makeHash('sim-boot-spam-2');
  const txHero = makeHash('sim-boot-hero-alpha');

  return {
    scenarioId: 'stage_bootstrap',
    isBackfill: false,
    records: [
      {
        id: `${baseToken + 1n}`,
        paging_token: `${baseToken + 1n}`,
        transaction_hash: txGold1,
        type: 'payment',
        asset_type: 'native',
        from: SUPPORTER_GOLD,
        to: SIM_CREATOR_ADDRESS,
        amount: '25.0000000',
        created_at: new Date(nowMs - 65 * dayMs).toISOString(),
        _forceBackfill: true,
        transaction: { hash: txGold1, ledger: baseLedger - 200000, memo_type: 'text', memo: 'Month 1 support' },
      },
      {
        id: `${baseToken + 2n}`,
        paging_token: `${baseToken + 2n}`,
        transaction_hash: txGold2,
        type: 'payment',
        asset_type: 'native',
        from: SUPPORTER_GOLD,
        to: SIM_CREATOR_ADDRESS,
        amount: '25.0000000',
        created_at: new Date(nowMs - 35 * dayMs).toISOString(),
        _forceBackfill: true,
        transaction: { hash: txGold2, ledger: baseLedger - 100000, memo_type: 'text', memo: 'Month 2 support' },
      },
      {
        id: `${baseToken + 3n}`,
        paging_token: `${baseToken + 3n}`,
        transaction_hash: txGold3,
        type: 'payment',
        asset_type: 'native',
        from: SUPPORTER_GOLD,
        to: SIM_CREATOR_ADDRESS,
        amount: '55.0000000',
        created_at: new Date(nowMs - 180_000).toISOString(),
        _forceBackfill: true,
        transaction: { hash: txGold3, ledger: baseLedger - 18, memo_type: 'text', memo: '3-month supporter renewal!' },
      },
      {
        id: `${baseToken + 4n}`,
        paging_token: `${baseToken + 4n}`,
        transaction_hash: txKai,
        type: 'payment',
        asset_type: 'native',
        from: SUPPORTER_KAI,
        to: SIM_CREATOR_ADDRESS,
        amount: '5.0000000',
        created_at: new Date(nowMs - 120_000).toISOString(),
        _forceBackfill: true,
        transaction: { hash: txKai, ledger: baseLedger - 12, memo_type: 'text', memo: 'Great stream tonight!' },
      },
      {
        id: `${baseToken + 5n}`,
        paging_token: `${baseToken + 5n}`,
        transaction_hash: txLeo,
        type: 'payment',
        asset_type: 'native',
        from: SUPPORTER_LEO,
        to: SIM_CREATOR_ADDRESS,
        amount: '2.5000000',
        created_at: new Date(nowMs - 60_000).toISOString(),
        _forceBackfill: true,
        transaction: { hash: txLeo, ledger: baseLedger - 6, memo_type: 'text', memo: 'Appreciate the walkthrough!' },
      },
      {
        id: `${baseToken + 6n}`,
        paging_token: `${baseToken + 6n}`,
        transaction_hash: txSpam1,
        type: 'payment',
        asset_type: 'native',
        from: SPAMMER_1,
        to: SIM_CREATOR_ADDRESS,
        amount: '0.0003140',
        created_at: new Date(nowMs - 45_000).toISOString(),
        transaction: { hash: txSpam1, ledger: baseLedger - 4, memo_type: 'text', memo: 'www.pigcv.net 314159' },
      },
      {
        id: `${baseToken + 7n}`,
        paging_token: `${baseToken + 7n}`,
        transaction_hash: txSpam2,
        type: 'payment',
        asset_type: 'native',
        from: SPAMMER_2,
        to: SIM_CREATOR_ADDRESS,
        amount: '0.0003140',
        created_at: new Date(nowMs - 30_000).toISOString(),
        transaction: { hash: txSpam2, ledger: baseLedger - 2, memo_type: 'text', memo: 'https://pigcv.net/claim' },
      },
      {
        id: `${baseToken + 8n}`,
        paging_token: `${baseToken + 8n}`,
        transaction_hash: txHero,
        type: 'payment',
        asset_type: 'native',
        from: SUPPORTER_ALPHA,
        to: SIM_CREATOR_ADDRESS,
        amount: '12.5000000',
        created_at: nowIso,
        transaction: {
          hash: txHero,
          ledger: baseLedger,
          memo_type: 'text',
          memo: 'Keep building open-source Pi tools!',
        },
      },
    ],
  };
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
    case 'live_stream_tip': {
      const sample = STREAM_TIP_ROTATION[(Math.max(1, runSeq) - 1) % STREAM_TIP_ROTATION.length];
      const txHash = makeHash(`sim-stream-${runSeq}-${nowMs}`);
      return {
        scenarioId,
        isBackfill: false,
        records: [
          {
            id: `${baseToken + 5n}`,
            paging_token: `${baseToken + 5n}`,
            transaction_hash: txHash,
            type: 'payment',
            asset_type: 'native',
            from: sample.from,
            to: SIM_CREATOR_ADDRESS,
            amount: sample.amount,
            created_at: nowIso,
            transaction: {
              hash: txHash,
              ledger: baseLedger + 1,
              memo_type: 'text',
              memo: sample.memo,
            },
          },
        ],
      };
    }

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
