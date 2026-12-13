/**
 * Horizon Native SSE (?join=transactions) + Cursor Persistence + Silent REST Backfill
 * + Idle Timeout / 429 / 5xx Exponential Backoff + Explicit Degraded State.
 *
 * Also provides MainnetFirehoseStream for read-only global Pi Mainnet firehose preview.
 */
import { EventEmitter } from 'node:events';

const DEFAULT_IDLE_TIMEOUT_MS = 75_000;
const BASE_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30_000;
const MAX_BACKFILL_PAGES = 25;

/**
 * Parse a ReadableStream<Uint8Array> containing Server-Sent Events into discrete frames.
 * Calls onEvent({ event, id, data }) for every completed frame and onHeartbeat() on comment lines.
 */
export async function consumeSseStream(bodyStream, { onEvent, onHeartbeat, signal, idleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MS }) {
  const reader = bodyStream.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let currentEvent = 'message';
  let currentId = '';
  let dataLines = [];
  let idleTimer = null;

  const resetIdleTimer = (onTimeout) => {
    if (idleTimer) clearTimeout(idleTimer);
    if (idleTimeoutMs > 0) {
      idleTimer = setTimeout(onTimeout, idleTimeoutMs);
      if (typeof idleTimer.unref === 'function') idleTimer.unref();
    }
  };

  let timedOut = false;
  const triggerTimeout = () => {
    timedOut = true;
    reader.cancel(new Error('SSE_IDLE_TIMEOUT')).catch(() => {});
  };

  resetIdleTimer(triggerTimeout);

  try {
    while (true) {
      if (signal?.aborted) break;
      const { value, done } = await reader.read();
      if (done) break;
      resetIdleTimer(triggerTimeout);

      buffer += decoder.decode(value, { stream: true });
      let nlIndex;
      while ((nlIndex = buffer.indexOf('\n')) !== -1) {
        let line = buffer.slice(0, nlIndex);
        buffer = buffer.slice(nlIndex + 1);
        if (line.endsWith('\r')) line = line.slice(0, -1);

        if (line === '') {
          if (dataLines.length > 0) {
            const payload = dataLines.join('\n');
            onEvent({ event: currentEvent, id: currentId, data: payload });
          }
          currentEvent = 'message';
          currentId = '';
          dataLines = [];
        } else if (line.startsWith(':')) {
          if (onHeartbeat) onHeartbeat();
        } else {
          const colonIdx = line.indexOf(':');
          const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
          let val = colonIdx === -1 ? '' : line.slice(colonIdx + 1);
          if (val.startsWith(' ')) val = val.slice(1);

          if (field === 'event') currentEvent = val;
          else if (field === 'id') currentId = val;
          else if (field === 'data') dataLines.push(val);
        }
      }
    }
  } finally {
    if (idleTimer) clearTimeout(idleTimer);
    reader.releaseLock();
  }

  if (timedOut) {
    throw new Error('SSE_IDLE_TIMEOUT');
  }
}

export function extractHorizonMeta(record) {
  const txHash = record.transaction_hash || record.transaction?.hash || String(record.id || '');
  const opId = String(record.id || '');
  const pagingToken = String(record.paging_token || record.id || '');
  const ledger = Number(record.transaction?.ledger || record.ledger || 0);
  const createdAt = record.created_at || record.transaction?.created_at || new Date().toISOString();
  return { txHash, opId, pagingToken, ledger, createdAt };
}

/**
 * Creator-scoped Horizon payment monitor with:
 * - Persisted paging_token cursor in SQLite
 * - Paginated REST silent backfill on restart/reconnect (NEVER cursor=now when cursor exists)
 * - Native SSE with ?join=transactions and Last-Event-ID
 * - Explicit DEGRADED state on idle timeout / 429 / 5xx / disconnect
 */
export class CreatorHorizonStream extends EventEmitter {
  constructor({ horizonUrl, db, onPayment, fetchImpl = fetch, idleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MS }) {
    super();
    this.horizonUrl = horizonUrl.replace(/\/+$/, '');
    this.db = db;
    this.onPayment = onPayment;
    this.fetchImpl = fetchImpl;
    this.idleTimeoutMs = idleTimeoutMs;

    this.creatorAddress = '';
    this.running = false;
    this.abortController = null;
    this.retryTimer = null;
    this.retryCount = 0;

    this.state = {
      status: 'IDLE', // IDLE | BACKFILLING | LIVE | DEGRADED
      creatorAddress: '',
      lastPagingToken: '',
      lastLedger: 0,
      lastEventUtc: null,
      lastError: null,
      retryCount: 0,
      backfilledCount: 0,
    };
  }

  getStatus() {
    return { ...this.state };
  }

  #setStatus(patch) {
    this.state = { ...this.state, ...patch };
    if (this.creatorAddress) {
      this.db.updateCursorStatus(this.creatorAddress, this.state.status);
    }
    this.emit('status', this.getStatus());
  }

  start(creatorAddress) {
    this.stop();
    if (!creatorAddress) {
      this.creatorAddress = '';
      this.#setStatus({
        status: 'IDLE',
        creatorAddress: '',
        lastError: null,
        retryCount: 0,
      });
      return;
    }

    this.creatorAddress = creatorAddress;
    this.running = true;
    this.retryCount = 0;

    const saved = this.db.getCursor(creatorAddress);
    this.#setStatus({
      status: 'BACKFILLING',
      creatorAddress,
      lastPagingToken: saved?.lastPagingToken || '',
      lastLedger: saved?.lastLedger || 0,
      lastEventUtc: saved?.lastEventUtc || null,
      lastError: null,
      retryCount: 0,
    });

    this.#runLoop().catch(() => {});
  }

  stop() {
    this.running = false;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
  }

  async #runLoop() {
    while (this.running) {
      this.abortController = new AbortController();
      const { signal } = this.abortController;

      try {
        const cursor = await this.#syncCursorAndBackfill(signal);
        if (!this.running) return;

        await this.#openSse(cursor, signal);
        if (!this.running) return;

        // Clean EOF from Horizon triggers reconnect via backfill
        throw new Error('SSE_STREAM_ENDED');
      } catch (err) {
        if (!this.running || signal.aborted && err?.name === 'AbortError') {
          return;
        }
        this.retryCount += 1;
        const message = err?.message || 'Horizon connection lost';
        this.#setStatus({
          status: 'DEGRADED',
          lastError: message,
          retryCount: this.retryCount,
        });

        const delayMs = Math.min(
          MAX_BACKOFF_MS,
          BASE_BACKOFF_MS * Math.pow(2, Math.min(this.retryCount - 1, 5)),
        ) + Math.floor(Math.random() * 400);

        await this.#sleep(delayMs);
      }
    }
  }

  async #syncCursorAndBackfill(signal) {
    const saved = this.db.getCursor(this.creatorAddress);

    // Case 1: Saved cursor exists -> NEVER use cursor=now. Paginate REST forward silently.
    if (saved?.lastPagingToken) {
      let cursor = saved.lastPagingToken;
      let totalBackfilled = 0;
      this.#setStatus({ status: 'BACKFILLING', lastError: null });

      for (let page = 0; page < MAX_BACKFILL_PAGES; page += 1) {
        const url = `${this.horizonUrl}/accounts/${encodeURIComponent(this.creatorAddress)}/payments?cursor=${encodeURIComponent(cursor)}&order=asc&limit=200&join=transactions`;
        const res = await this.fetchImpl(url, {
          headers: { Accept: 'application/json' },
          signal,
        });
        if (res.status === 404) {
          // Account not yet funded on Mainnet
          return cursor;
        }
        if (!res.ok) {
          throw new Error(`HORIZON_BACKFILL_HTTP_${res.status}`);
        }
        const json = await res.json();
        const records = json?._embedded?.records || [];
        if (records.length === 0) break;

        for (const record of records) {
          const meta = extractHorizonMeta(record);
          await this.onPayment(record, { isBackfill: true });
          const updated = this.db.upsertCursor({
            creatorAddress: this.creatorAddress,
            lastPagingToken: meta.pagingToken,
            lastLedger: meta.ledger,
            lastEventUtc: meta.createdAt,
            status: 'BACKFILLING',
          });
          if (updated) {
            cursor = meta.pagingToken;
            this.state.lastPagingToken = cursor;
          }
          totalBackfilled += 1;
          if (meta.ledger > this.state.lastLedger) this.state.lastLedger = meta.ledger;
          this.state.lastEventUtc = meta.createdAt;
        }

        if (records.length < 200) break;
      }

      if (totalBackfilled > 0) {
        this.state.backfilledCount += totalBackfilled;
      }
      return cursor;
    }

    // Case 2: First boot for this creator -> silently hydrate latest 50 payments for 30-day rolling wall
    this.#setStatus({ status: 'BACKFILLING', lastError: null });
    const initUrl = `${this.horizonUrl}/accounts/${encodeURIComponent(this.creatorAddress)}/payments?order=desc&limit=50&join=transactions`;
    const res = await this.fetchImpl(initUrl, {
      headers: { Accept: 'application/json' },
      signal,
    });
    if (res.status === 404) {
      return 'now';
    }
    if (!res.ok) {
      throw new Error(`HORIZON_INIT_HTTP_${res.status}`);
    }
    const json = await res.json();
    const records = (json?._embedded?.records || []).slice().reverse();
    let newestCursor = 'now';

    for (const record of records) {
      const meta = extractHorizonMeta(record);
      await this.onPayment(record, { isBackfill: true });
      newestCursor = meta.pagingToken;
      this.db.upsertCursor({
        creatorAddress: this.creatorAddress,
        lastPagingToken: newestCursor,
        lastLedger: meta.ledger,
        lastEventUtc: meta.createdAt,
        status: 'BACKFILLING',
      });
      this.state.lastPagingToken = newestCursor;
      if (meta.ledger > 0) this.state.lastLedger = meta.ledger;
      this.state.lastEventUtc = meta.createdAt;
    }

    return newestCursor;
  }

  async #openSse(cursor, signal) {
    const queryCursor = cursor || 'now';
    const url = `${this.horizonUrl}/accounts/${encodeURIComponent(this.creatorAddress)}/payments?cursor=${encodeURIComponent(queryCursor)}&join=transactions`;
    const headers = { Accept: 'text/event-stream' };
    if (queryCursor !== 'now') {
      headers['Last-Event-ID'] = queryCursor;
    }

    const res = await this.fetchImpl(url, { headers, signal });
    if (res.status === 429) throw new Error('HORIZON_SSE_RATE_LIMITED_429');
    if (!res.ok || !res.body) throw new Error(`HORIZON_SSE_HTTP_${res.status}`);

    this.retryCount = 0;
    this.#setStatus({
      status: 'LIVE',
      lastError: null,
      retryCount: 0,
      lastEventUtc: this.state.lastEventUtc || new Date().toISOString(),
    });

    await consumeSseStream(res.body, {
      signal,
      idleTimeoutMs: this.idleTimeoutMs,
      onHeartbeat: () => {
        this.state.lastEventUtc = new Date().toISOString();
      },
      onEvent: ({ event, id, data }) => {
        if (event === 'open' || data === '"hello"') {
          this.#setStatus({
            status: 'LIVE',
            lastEventUtc: new Date().toISOString(),
            lastError: null,
          });
          return;
        }
        if (event === 'close' || data === '"byebye"') {
          return;
        }
        let record;
        try {
          record = JSON.parse(data);
        } catch {
          return;
        }
        if (!record || typeof record !== 'object' || !record.type) return;

        const meta = extractHorizonMeta(record);
        const token = id || meta.pagingToken;
        if (token) {
          const updated = this.db.upsertCursor({
            creatorAddress: this.creatorAddress,
            lastPagingToken: token,
            lastLedger: meta.ledger,
            lastEventUtc: new Date().toISOString(),
            status: 'LIVE',
          });
          if (updated) {
            this.state.lastPagingToken = token;
          }
        }
        if (meta.ledger > this.state.lastLedger) this.state.lastLedger = meta.ledger;
        this.state.lastEventUtc = new Date().toISOString();
        this.emit('status', this.getStatus());

        Promise.resolve(this.onPayment(record, { isBackfill: false })).catch(() => {});
      },
    });
  }

  #sleep(ms) {
    return new Promise((resolve) => {
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        resolve();
      }, ms);
      if (typeof this.retryTimer.unref === 'function') this.retryTimer.unref();
    });
  }
}

/**
 * Read-Only Live Mainnet Firehose SSE subscriber (?cursor=now&join=transactions).
 * Completely isolated from the creator's SQLite ledger and Simulated Tip Studio.
 */
export class MainnetFirehoseStream extends EventEmitter {
  constructor({
    horizonUrl,
    evaluateRecord,
    fetchImpl = fetch,
    idleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MS,
    eofBackoffMs = 1500,
  }) {
    super();
    this.horizonUrl = horizonUrl.replace(/\/+$/, '');
    this.evaluateRecord = evaluateRecord;
    this.fetchImpl = fetchImpl;
    this.idleTimeoutMs = idleTimeoutMs;
    this.eofBackoffMs = eofBackoffMs;

    this.active = false;
    this.abortController = null;
    this.retryTimer = null;
    this.retryResolve = null;
    this.retryCount = 0;
    this.cleanEofCount = 0;

    this.resetStats();
  }

  resetStats() {
    this.stats = {
      status: this.active ? 'CONNECTING' : 'STOPPED',
      lastLedger: 0,
      lastEventUtc: null,
      lastError: null,
      totalScanned: 0,
      verifiedCount: 0,
      dustBlocked: 0,
      phishingUrlBlocked: 0,
      xssNeutralized: 0,
      nonNativeOrOtherSkipped: 0,
      recentItems: [],
    };
  }

  getSnapshot() {
    return {
      ...this.stats,
      recentItems: this.stats.recentItems.slice(0, 25),
    };
  }

  start() {
    if (this.active) return;
    this.active = true;
    this.retryCount = 0;
    this.cleanEofCount = 0;
    this.stats.status = 'CONNECTING';
    this.stats.lastError = null;
    this.emit('update', this.getSnapshot());
    this.#runLoop().catch(() => {});
  }

  stop() {
    this.active = false;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.retryResolve) {
      const done = this.retryResolve;
      this.retryResolve = null;
      done();
    }
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    this.stats.status = 'STOPPED';
    this.emit('update', this.getSnapshot());
  }

  async #runLoop() {
    let lastToken = 'now';
    while (this.active) {
      this.abortController = new AbortController();
      const { signal } = this.abortController;

      try {
        const url = `${this.horizonUrl}/payments?cursor=${encodeURIComponent(lastToken)}&join=transactions`;
        const headers = { Accept: 'text/event-stream' };
        if (lastToken !== 'now') headers['Last-Event-ID'] = lastToken;

        const res = await this.fetchImpl(url, { headers, signal });
        if (res.status === 429) throw new Error('HORIZON_FIREHOSE_429');
        if (!res.ok || !res.body) throw new Error(`HORIZON_FIREHOSE_HTTP_${res.status}`);

        this.retryCount = 0;
        this.stats.status = 'LIVE';
        this.stats.lastError = null;
        this.stats.lastEventUtc = new Date().toISOString();
        this.emit('update', this.getSnapshot());

        await consumeSseStream(res.body, {
          signal,
          idleTimeoutMs: this.idleTimeoutMs,
          onEvent: ({ event, id, data }) => {
            if (event === 'open' || event === 'close' || data === '"hello"' || data === '"byebye"') {
              return;
            }
            let record;
            try {
              record = JSON.parse(data);
            } catch {
              return;
            }
            if (!record || typeof record !== 'object' || !record.type) return;

            const meta = extractHorizonMeta(record);
            this.cleanEofCount = 0;
            if (id || meta.pagingToken) lastToken = id || meta.pagingToken;
            if (meta.ledger > 0) this.stats.lastLedger = meta.ledger;
            this.stats.lastEventUtc = new Date().toISOString();
            this.stats.totalScanned += 1;

            const verdict = this.evaluateRecord(record);
            if (!verdict.accepted) {
              this.stats.nonNativeOrOtherSkipped += 1;
              return;
            }

            if (verdict.status === 'quarantined_spam') {
              this.stats.dustBlocked += 1;
              if (verdict.hasUrlOrPhishing || verdict.hasBannedWord) {
                this.stats.phishingUrlBlocked += 1;
              }
              if (verdict.hasXss) {
                this.stats.xssNeutralized += 1;
              }
            } else {
              this.stats.verifiedCount += 1;
              if (verdict.hasUrlOrPhishing || verdict.hasBannedWord) {
                this.stats.phishingUrlBlocked += 1;
              }
              if (verdict.hasXss) {
                this.stats.xssNeutralized += 1;
              }
            }

            const item = {
              txHash: meta.txHash,
              opId: meta.opId,
              ledger: meta.ledger,
              from: record.from || '',
              to: record.to || '',
              amountStroops: verdict.amountStroops.toString(),
              status: verdict.status,
              reason: verdict.reason,
              displayMemo: verdict.displayMemo,
              rawMemoPreview: verdict.rawMemoPreview || verdict.displayMemo,
              memoFiltered: verdict.memoFiltered,
              createdAt: meta.createdAt,
            };

            this.stats.recentItems.unshift(item);
            if (this.stats.recentItems.length > 30) {
              this.stats.recentItems.length = 30;
            }
            this.emit('payment', item);
            this.emit('update', this.getSnapshot());
          },
        });

        if (!this.active) return;
        // Clean EOF backoff to prevent tight reconnect loops
        this.cleanEofCount += 1;
        const eofDelayMs = Math.min(
          MAX_BACKOFF_MS,
          this.eofBackoffMs * Math.pow(2, Math.min(this.cleanEofCount - 1, 3)),
        );
        await this.#sleep(eofDelayMs);
      } catch (err) {
        if (!this.active || (signal.aborted && err?.name === 'AbortError')) return;
        this.retryCount += 1;
        this.stats.status = 'DEGRADED';
        this.stats.lastError = err?.message || 'Firehose disconnected';
        this.emit('update', this.getSnapshot());

        const delayMs = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, Math.min(this.retryCount - 1, 4)));
        await this.#sleep(delayMs);
      }
    }
  }

  #sleep(ms) {
    return new Promise((resolve) => {
      this.retryResolve = resolve;
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        this.retryResolve = null;
        resolve();
      }, ms);
      if (typeof this.retryTimer.unref === 'function') this.retryTimer.unref();
    });
  }
}
