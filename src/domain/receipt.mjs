/**
 * Supporter receipt model for `GET /api/tx/:hash`.
 *
 * A receipt is in exactly one of three states:
 *   verified   found on Pi Mainnet and eligible for (or already shown in) the OBS alert
 *   checking   not visible on Pi Mainnet Horizon yet, or Horizon could not be reached
 *   not_shown  found, but kept off the stream (below the alert minimum, silent catch-up, dust, wrong recipient)
 *
 * Steps follow the supporter's view: sent from the wallet, found on Pi Mainnet, shown on stream.
 */
import { shortenAddress } from '../crypto/strkey.mjs';
import { formatStroopsDisplay } from './stroops.mjs';

export const RECEIPT_STATES = Object.freeze(['verified', 'checking', 'not_shown']);

// Stored ledger rows (and dry-run Horizon verdicts) map to a receipt through this table.
const ALERT_STATE_RECEIPT = Object.freeze({
  QUEUED_FOR_OBS: { state: 'verified', reason: null, credited: true, shown: 'done' },
  BELOW_ALERT_THRESHOLD: { state: 'not_shown', reason: 'BELOW_ALERT_THRESHOLD', credited: true, shown: 'skipped' },
  BACKFILLED_SILENT: { state: 'not_shown', reason: 'BACKFILLED_SILENT', credited: true, shown: 'skipped' },
  QUARANTINED_SPAM: { state: 'not_shown', reason: 'DUST_QUARANTINE', credited: false, shown: 'skipped' },
});

export function explorerUrlFor(txHash) {
  return `https://blockexplorer.minepi.com/mainnet/transactions/${encodeURIComponent(txHash)}`;
}

function baseReceipt(hash, { source, simulated }) {
  return {
    ok: true,
    hash,
    source,
    simulated: Boolean(simulated),
    explorerUrl: simulated ? null : explorerUrlFor(hash),
  };
}

export function checkingReceipt(hash, { reason = 'NOT_FOUND_YET', source = 'horizon', simulated = false, amountPi = null, memo = null } = {}) {
  return {
    ...baseReceipt(hash, { source, simulated }),
    state: 'checking',
    reason,
    credited: false,
    steps: { sent: 'done', found: 'pending', shown: 'pending' },
    amountPi,
    memo,
  };
}

export function notShownReceipt(hash, reason, { source = 'horizon', simulated = false } = {}) {
  return {
    ...baseReceipt(hash, { source, simulated }),
    state: 'not_shown',
    reason,
    credited: false,
    steps: { sent: 'done', found: 'done', shown: 'skipped' },
    amountPi: null,
    memo: null,
  };
}

/**
 * Build a receipt from stored supporter_events rows of one transaction (largest payment first).
 */
export function receiptFromRows(hash, rows, { source = 'ledger', simulated = false, handleFor = () => '' } = {}) {
  const sorted = [...rows].sort((a, b) => (BigInt(b.amount_stroops) > BigInt(a.amount_stroops) ? 1 : -1));
  const row = sorted[0];
  const mapped = ALERT_STATE_RECEIPT[row.alert_state] || ALERT_STATE_RECEIPT.QUARANTINED_SPAM;
  return {
    ...baseReceipt(hash, { source, simulated }),
    state: mapped.state,
    reason: mapped.reason,
    credited: mapped.credited,
    steps: { sent: 'done', found: 'done', shown: mapped.shown },
    amountPi: formatStroopsDisplay(BigInt(row.amount_stroops)),
    from: row.from_account,
    shortFrom: shortenAddress(row.from_account),
    senderHandle: handleFor(row.from_account) || '',
    to: row.to_account,
    shortTo: shortenAddress(row.to_account),
    ledger: Number(row.ledger || 0),
    createdAt: row.created_at,
    memo: row.display_memo || '',
    memoFiltered: Boolean(row.memo_filtered),
  };
}

/**
 * Build a receipt from a Horizon payment that the creator's stream has not stored yet.
 * The verdict is a dry run of the 5-Layer Shield: nothing is written.
 */
export function receiptFromHorizonVerdict(hash, record, verdict) {
  const mapped = ALERT_STATE_RECEIPT[verdict.alertState] || ALERT_STATE_RECEIPT.QUARANTINED_SPAM;
  return {
    ...baseReceipt(hash, { source: 'horizon', simulated: false }),
    state: mapped.state,
    reason: mapped.reason,
    credited: mapped.credited,
    // Found on chain; the stream shows it once the creator's PatronWall ingests it.
    steps: { sent: 'done', found: 'done', shown: mapped.shown === 'done' ? 'pending' : mapped.shown },
    amountPi: formatStroopsDisplay(verdict.amountStroops),
    from: record.from,
    shortFrom: shortenAddress(record.from),
    senderHandle: '',
    to: record.to,
    shortTo: shortenAddress(record.to),
    ledger: Number(record.transaction?.ledger || 0),
    createdAt: record.created_at || record.transaction?.created_at || null,
    memo: verdict.displayMemo || '',
    memoFiltered: Boolean(verdict.memoFiltered),
  };
}
