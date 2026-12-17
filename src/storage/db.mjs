/**
 * SQLite persistence using Node.js 22 built-in `node:sqlite` (DatabaseSync).
 *
 * Physical table separation guarantees zero contamination between LIVE mainnet data
 * and SIMULATED TIP STUDIO preview sessions:
 *   - supporter_events      (LIVE ONLY, enforces UNIQUE(tx_hash, op_id))
 *   - sim_supporter_events  (SIMULATED ONLY, enforces UNIQUE(session_id, tx_hash, op_id))
 *   - stream_cursors        (persists last_paging_token, last_ledger, last_event_utc, status)
 *   - shield_audit          (quarantined spam & filtered memo audit log)
 *   - scope_counters        (exact counters for replay duplicates stopped, etc.)
 *   - runtime_settings      (persisted operator config overrides)
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export class PatronWallDb {
  constructor(dbPath) {
    if (dbPath !== ':memory:') {
      mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.dbPath = dbPath;
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.#initSchema();
  }

  #initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS supporter_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tx_hash TEXT NOT NULL,
        op_id TEXT NOT NULL,
        paging_token TEXT NOT NULL,
        ledger INTEGER NOT NULL DEFAULT 0,
        from_account TEXT NOT NULL,
        to_account TEXT NOT NULL,
        amount_stroops TEXT NOT NULL,
        display_memo TEXT NOT NULL DEFAULT '',
        memo_filtered INTEGER NOT NULL DEFAULT 0,
        memo_hash TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL,
        alert_state TEXT NOT NULL,
        shield_reason TEXT NOT NULL DEFAULT '',
        shield_flags TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        recorded_at TEXT NOT NULL,
        UNIQUE(tx_hash, op_id)
      );

      CREATE INDEX IF NOT EXISTS idx_live_events_status_created
        ON supporter_events(status, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_live_events_from
        ON supporter_events(from_account, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_live_events_to_status_created
        ON supporter_events(to_account, status, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_live_events_to_id
        ON supporter_events(to_account, id DESC);

      CREATE TABLE IF NOT EXISTS sim_supporter_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        tx_hash TEXT NOT NULL,
        op_id TEXT NOT NULL,
        paging_token TEXT NOT NULL,
        ledger INTEGER NOT NULL DEFAULT 0,
        from_account TEXT NOT NULL,
        to_account TEXT NOT NULL,
        amount_stroops TEXT NOT NULL,
        display_memo TEXT NOT NULL DEFAULT '',
        memo_filtered INTEGER NOT NULL DEFAULT 0,
        memo_hash TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL,
        alert_state TEXT NOT NULL,
        shield_reason TEXT NOT NULL DEFAULT '',
        shield_flags TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        recorded_at TEXT NOT NULL,
        UNIQUE(session_id, tx_hash, op_id)
      );

      CREATE INDEX IF NOT EXISTS idx_sim_events_session_status
        ON sim_supporter_events(session_id, status, created_at DESC);

      CREATE TABLE IF NOT EXISTS stream_cursors (
        creator_address TEXT PRIMARY KEY,
        last_paging_token TEXT NOT NULL,
        last_ledger INTEGER NOT NULL DEFAULT 0,
        last_event_utc TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'IDLE',
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS shield_audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        scope TEXT NOT NULL,
        tx_hash TEXT NOT NULL,
        op_id TEXT NOT NULL,
        from_account TEXT NOT NULL,
        amount_stroops TEXT NOT NULL,
        reason TEXT NOT NULL,
        flags TEXT NOT NULL DEFAULT '[]',
        memo_hash TEXT NOT NULL DEFAULT '',
        memo_preview TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_shield_audit_scope
        ON shield_audit(scope, id DESC);

      CREATE TABLE IF NOT EXISTS scope_counters (
        scope TEXT NOT NULL,
        metric TEXT NOT NULL,
        value INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (scope, metric)
      );

      CREATE TABLE IF NOT EXISTS runtime_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
  }

  close() {
    this.db.close();
  }

  incrementCounter(scope, metric, delta = 1) {
    const stmt = this.db.prepare(`
      INSERT INTO scope_counters (scope, metric, value)
      VALUES (?, ?, ?)
      ON CONFLICT(scope, metric) DO UPDATE SET value = value + excluded.value
    `);
    stmt.run(scope, metric, delta);
  }

  getCounters(scope) {
    const stmt = this.db.prepare('SELECT metric, value FROM scope_counters WHERE scope = ?');
    const rows = stmt.all(scope);
    const result = {};
    for (const row of rows) {
      result[row.metric] = Number(row.value || 0);
    }
    return result;
  }

  /**
   * Insert a live mainnet event idempotently via UNIQUE(tx_hash, op_id).
   * Returns { inserted: boolean, duplicate: boolean, id: number | null }.
   */
  recordLiveEvent(event) {
    const nowIso = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT OR IGNORE INTO supporter_events (
        tx_hash, op_id, paging_token, ledger,
        from_account, to_account, amount_stroops,
        display_memo, memo_filtered, memo_hash,
        status, alert_state, shield_reason, shield_flags,
        created_at, recorded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(
      event.txHash,
      event.opId,
      event.pagingToken,
      Number(event.ledger || 0),
      event.fromAccount,
      event.toAccount,
      String(event.amountStroops),
      event.displayMemo || '',
      event.memoFiltered ? 1 : 0,
      event.memoHash || '',
      event.status,
      event.alertState,
      event.shieldReason || '',
      JSON.stringify(event.shieldFlags || []),
      event.createdAt || nowIso,
      nowIso,
    );

    if (Number(info.changes) === 0) {
      this.incrementCounter('live', 'replay_dupes_stopped', 1);
      return { inserted: false, duplicate: true, id: null };
    }

    this.#recordAuditIfFlagged('live', event, nowIso);
    return { inserted: true, duplicate: false, id: Number(info.lastInsertRowid) };
  }

  /**
   * Insert a simulated preview event idempotently into isolated sim_supporter_events.
   */
  recordSimEvent(sessionId, event) {
    const scope = `sim:${sessionId}`;
    const nowIso = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT OR IGNORE INTO sim_supporter_events (
        session_id, tx_hash, op_id, paging_token, ledger,
        from_account, to_account, amount_stroops,
        display_memo, memo_filtered, memo_hash,
        status, alert_state, shield_reason, shield_flags,
        created_at, recorded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(
      sessionId,
      event.txHash,
      event.opId,
      event.pagingToken,
      Number(event.ledger || 0),
      event.fromAccount,
      event.toAccount,
      String(event.amountStroops),
      event.displayMemo || '',
      event.memoFiltered ? 1 : 0,
      event.memoHash || '',
      event.status,
      event.alertState,
      event.shieldReason || '',
      JSON.stringify(event.shieldFlags || []),
      event.createdAt || nowIso,
      nowIso,
    );

    if (Number(info.changes) === 0) {
      this.incrementCounter(scope, 'replay_dupes_stopped', 1);
      return { inserted: false, duplicate: true, id: null };
    }

    this.#recordAuditIfFlagged(scope, event, nowIso);
    return { inserted: true, duplicate: false, id: Number(info.lastInsertRowid) };
  }

  #recordAuditIfFlagged(scope, event, nowIso) {
    if (event.status === 'quarantined_spam' || event.memoFiltered) {
      if (event.status === 'quarantined_spam') {
        this.incrementCounter(scope, 'dust_quarantined', 1);
      }
      if (event.hasUrlOrPhishing || event.hasBannedWord) {
        this.incrementCounter(scope, 'phishing_url_blocked', 1);
      }
      if (event.hasXss) {
        this.incrementCounter(scope, 'xss_neutralized', 1);
      }

      const auditStmt = this.db.prepare(`
        INSERT INTO shield_audit (
          scope, tx_hash, op_id, from_account, amount_stroops,
          reason, flags, memo_hash, memo_preview, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      auditStmt.run(
        scope,
        event.txHash,
        event.opId,
        event.fromAccount,
        String(event.amountStroops),
        event.shieldReason || 'SHIELD_BLOCKED',
        JSON.stringify(event.shieldFlags || []),
        event.memoHash || '',
        event.rawMemoPreview || event.displayMemo || '',
        event.createdAt || nowIso,
      );
    }
  }

  getVerifiedEvents(mode, sessionId = null, limit = 5000, creatorAddress = null) {
    if (mode === 'sim') {
      const stmt = this.db.prepare(`
        SELECT * FROM sim_supporter_events
        WHERE session_id = ? AND status = 'verified'
        ORDER BY created_at DESC, id DESC
        LIMIT ?
      `);
      return stmt.all(sessionId, limit);
    }
    if (typeof creatorAddress === 'string') {
      const addr = creatorAddress.trim();
      if (!addr) return [];
      const stmt = this.db.prepare(`
        SELECT * FROM supporter_events
        WHERE to_account = ? AND status = 'verified'
        ORDER BY created_at DESC, id DESC
        LIMIT ?
      `);
      return stmt.all(addr, limit);
    }
    const stmt = this.db.prepare(`
      SELECT * FROM supporter_events
      WHERE status = 'verified'
      ORDER BY created_at DESC, id DESC
      LIMIT ?
    `);
    return stmt.all(limit);
  }

  getRecentEvents(mode, sessionId = null, limit = 30, creatorAddress = null) {
    if (mode === 'sim') {
      const stmt = this.db.prepare(`
        SELECT * FROM sim_supporter_events
        WHERE session_id = ?
        ORDER BY id DESC
        LIMIT ?
      `);
      return stmt.all(sessionId, limit);
    }
    if (typeof creatorAddress === 'string') {
      const addr = creatorAddress.trim();
      if (!addr) return [];
      const stmt = this.db.prepare(`
        SELECT * FROM supporter_events
        WHERE to_account = ?
        ORDER BY id DESC
        LIMIT ?
      `);
      return stmt.all(addr, limit);
    }
    const stmt = this.db.prepare(`
      SELECT * FROM supporter_events
      ORDER BY id DESC
      LIMIT ?
    `);
    return stmt.all(limit);
  }

  /**
   * Read-only receipt lookup: every stored operation of one transaction in a scope.
   * Live lookups are limited to the active creator address; sim lookups to the visitor's session.
   */
  findEventsByTxHash(mode, sessionId, txHash, creatorAddress = '') {
    if (mode === 'sim') {
      return this.db
        .prepare('SELECT * FROM sim_supporter_events WHERE session_id = ? AND tx_hash = ? ORDER BY id ASC')
        .all(sessionId, txHash);
    }
    const addr = String(creatorAddress || '').trim();
    if (!addr) return [];
    return this.db
      .prepare('SELECT * FROM supporter_events WHERE to_account = ? AND tx_hash = ? ORDER BY id ASC')
      .all(addr, txHash);
  }

  getShieldAudit(scope, limit = 20) {
    const stmt = this.db.prepare(`
      SELECT * FROM shield_audit
      WHERE scope = ?
      ORDER BY id DESC
      LIMIT ?
    `);
    return stmt.all(scope, limit);
  }

  getShieldSummary(scope) {
    const counters = this.getCounters(scope);
    const recentBlocked = this.getShieldAudit(scope, 8).map((row) => ({
      id: row.id,
      txHash: row.tx_hash,
      opId: row.op_id,
      fromAccount: row.from_account,
      amountStroops: row.amount_stroops,
      reason: row.reason,
      flags: safeJsonParse(row.flags, []),
      memoHash: row.memo_hash,
      memoPreview: row.memo_preview,
      createdAt: row.created_at,
    }));

    return {
      dustQuarantined: counters.dust_quarantined || 0,
      phishingUrlBlocked: counters.phishing_url_blocked || 0,
      xssNeutralized: counters.xss_neutralized || 0,
      replayDupesStopped: counters.replay_dupes_stopped || 0,
      totalBlocked:
        (counters.dust_quarantined || 0) +
        (counters.phishing_url_blocked || 0) +
        (counters.xss_neutralized || 0) +
        (counters.replay_dupes_stopped || 0),
      xssExposurePercent: 0,
      recentBlocked,
    };
  }

  clearSimSession(sessionId) {
    const scope = `sim:${sessionId}`;
    this.db.prepare('DELETE FROM sim_supporter_events WHERE session_id = ?').run(sessionId);
    this.db.prepare('DELETE FROM shield_audit WHERE scope = ?').run(scope);
    this.db.prepare('DELETE FROM scope_counters WHERE scope = ?').run(scope);
  }

  getCursor(creatorAddress) {
    if (!creatorAddress) return null;
    const row = this.db
      .prepare('SELECT * FROM stream_cursors WHERE creator_address = ?')
      .get(creatorAddress);
    if (!row) return null;
    return {
      creatorAddress: row.creator_address,
      lastPagingToken: row.last_paging_token,
      lastLedger: Number(row.last_ledger || 0),
      lastEventUtc: row.last_event_utc,
      status: row.status,
      updatedAt: row.updated_at,
    };
  }

  upsertCursor({ creatorAddress, lastPagingToken, lastLedger = 0, lastEventUtc, status = 'LIVE' }) {
    if (!creatorAddress || !lastPagingToken) return false;
    const nextToken = String(lastPagingToken).trim();
    if (!nextToken) return false;

    const existing = this.getCursor(creatorAddress);
    if (existing?.lastPagingToken) {
      const curToken = String(existing.lastPagingToken).trim();
      const curIsNumeric = /^\d+$/.test(curToken);
      const nextIsNumeric = /^\d+$/.test(nextToken);
      if (curIsNumeric && nextIsNumeric) {
        if (BigInt(nextToken) <= BigInt(curToken)) {
          return false;
        }
      } else if (curIsNumeric && !nextIsNumeric) {
        return false;
      } else if (nextToken === curToken) {
        return false;
      }
    }

    const nowIso = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO stream_cursors (
        creator_address, last_paging_token, last_ledger, last_event_utc, status, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(creator_address) DO UPDATE SET
        last_paging_token = excluded.last_paging_token,
        last_ledger = CASE
          WHEN excluded.last_ledger > stream_cursors.last_ledger THEN excluded.last_ledger
          ELSE stream_cursors.last_ledger
        END,
        last_event_utc = excluded.last_event_utc,
        status = excluded.status,
        updated_at = excluded.updated_at
    `);
    stmt.run(
      creatorAddress,
      nextToken,
      Number(lastLedger || 0),
      lastEventUtc || nowIso,
      status,
      nowIso,
    );
    return true;
  }

  updateCursorStatus(creatorAddress, status) {
    if (!creatorAddress) return;
    const nowIso = new Date().toISOString();
    this.db
      .prepare('UPDATE stream_cursors SET status = ?, updated_at = ? WHERE creator_address = ?')
      .run(status, nowIso, creatorAddress);
  }

  getSetting(key) {
    const row = this.db.prepare('SELECT value FROM runtime_settings WHERE key = ?').get(key);
    return row ? row.value : null;
  }

  setSetting(key, value) {
    const nowIso = new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO runtime_settings (key, value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      `)
      .run(key, String(value), nowIso);
  }

  getAllSettings() {
    const rows = this.db.prepare('SELECT key, value FROM runtime_settings').all();
    const map = {};
    for (const row of rows) {
      map[row.key] = row.value;
    }
    return map;
  }
}

function safeJsonParse(str, fallback) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}
