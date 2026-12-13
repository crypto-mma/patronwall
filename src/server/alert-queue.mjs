/**
 * Layer 5: Serial FIFO Broadcast Alert Queue & Emergency Controls.
 * Supports configurable display duration, per-sender rate limiting,
 * Skip, Replay, Pause/Resume Queue, and 1-click Panic Hide Overlay.
 */
import { EventEmitter } from 'node:events';

export class BroadcastAlertQueue extends EventEmitter {
  constructor({ durationMs = 5000, senderRateLimitMs = 15_000 } = {}) {
    super();
    this.durationMs = durationMs;
    this.senderRateLimitMs = senderRateLimitMs;
    this.queue = [];
    this.current = null;
    this.lastPlayed = null;
    this.paused = false;
    this.panicHidden = false;
    this.timer = null;
    this.remainingMs = 0;
    this.currentStartedAt = 0;
    this.lastSenderAlertAt = new Map();
  }

  configure({ durationMs, senderRateLimitMs }) {
    if (Number.isFinite(durationMs) && durationMs >= 1000) {
      this.durationMs = durationMs;
    }
    if (Number.isFinite(senderRateLimitMs) && senderRateLimitMs >= 0) {
      this.senderRateLimitMs = senderRateLimitMs;
    }
  }

  getState() {
    const now = Date.now();
    let elapsedMs = 0;
    if (this.current) {
      if (this.paused) {
        elapsedMs = Math.max(0, this.durationMs - this.remainingMs);
      } else {
        elapsedMs = Math.min(this.durationMs, Math.max(0, now - this.currentStartedAt));
      }
    }
    return {
      current: this.current,
      queuedCount: this.queue.length,
      queuePreview: this.queue.slice(0, 5).map((a) => ({
        id: a.id,
        shortFrom: a.shortFrom,
        amountPi: a.amountPi,
        tier: a.tier,
      })),
      paused: this.paused,
      panicHidden: this.panicHidden,
      durationMs: this.durationMs,
      elapsedMs,
      hasReplay: Boolean(this.lastPlayed || this.current),
    };
  }

  /**
   * Enqueue a verified tip alert into the serial FIFO queue.
   * Applies per-sender rate limit unless bypassRateLimit is true.
   */
  enqueue(alert, { bypassRateLimit = false } = {}) {
    const now = Date.now();
    if (!bypassRateLimit && this.senderRateLimitMs > 0 && alert.from) {
      const prev = this.lastSenderAlertAt.get(alert.from) || 0;
      if (now - prev < this.senderRateLimitMs) {
        return { queued: false, rateLimited: true };
      }
      this.lastSenderAlertAt.set(alert.from, now);
    }

    const item = {
      ...alert,
      enqueuedAtMs: now,
    };

    this.queue.push(item);
    if (!this.current && !this.paused) {
      this.#playNext();
    } else {
      this.emit('state', this.getState());
    }
    return { queued: true, rateLimited: false };
  }

  skip() {
    this.#clearTimer();
    this.current = null;
    this.remainingMs = 0;
    if (!this.paused) {
      this.#playNext();
    } else {
      this.emit('state', this.getState());
    }
    return this.getState();
  }

  replay() {
    const target = this.current || this.lastPlayed;
    if (!target) return this.getState();
    this.#clearTimer();
    this.current = { ...target, replayedAtMs: Date.now() };
    this.lastPlayed = this.current;
    this.currentStartedAt = Date.now();
    this.remainingMs = this.durationMs;
    if (!this.paused) {
      this.#scheduleFinish(this.durationMs);
    }
    this.emit('alert', this.current);
    this.emit('state', this.getState());
    return this.getState();
  }

  setPaused(paused) {
    const next = Boolean(paused);
    if (next === this.paused) return this.getState();
    this.paused = next;

    if (this.paused) {
      if (this.current) {
        const elapsed = Date.now() - this.currentStartedAt;
        this.remainingMs = Math.max(250, this.durationMs - elapsed);
      }
      this.#clearTimer();
    } else {
      if (this.current) {
        const waitMs = this.remainingMs > 0 ? this.remainingMs : this.durationMs;
        this.currentStartedAt = Date.now() - (this.durationMs - waitMs);
        this.#scheduleFinish(waitMs);
      } else {
        this.#playNext();
      }
    }

    this.emit('state', this.getState());
    return this.getState();
  }

  togglePause() {
    return this.setPaused(!this.paused);
  }

  setPanicHidden(hidden) {
    this.panicHidden = Boolean(hidden);
    this.emit('panic', { panicHidden: this.panicHidden, updatedAtUtc: new Date().toISOString() });
    this.emit('state', this.getState());
    return this.getState();
  }

  togglePanic() {
    return this.setPanicHidden(!this.panicHidden);
  }

  reset() {
    this.#clearTimer();
    this.queue = [];
    this.current = null;
    this.lastPlayed = null;
    this.paused = false;
    this.panicHidden = false;
    this.remainingMs = 0;
    this.lastSenderAlertAt.clear();
    this.emit('panic', { panicHidden: false, updatedAtUtc: new Date().toISOString() });
    this.emit('state', this.getState());
  }

  destroy() {
    this.#clearTimer();
    this.removeAllListeners();
  }

  #playNext() {
    this.#clearTimer();
    if (this.queue.length === 0) {
      this.current = null;
      this.remainingMs = 0;
      this.emit('state', this.getState());
      return;
    }

    const next = this.queue.shift();
    this.current = { ...next, displayedAtMs: Date.now() };
    this.lastPlayed = this.current;
    this.currentStartedAt = Date.now();
    this.remainingMs = this.durationMs;
    this.#scheduleFinish(this.durationMs);
    this.emit('alert', this.current);
    this.emit('state', this.getState());
  }

  #scheduleFinish(ms) {
    this.#clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      this.current = null;
      this.remainingMs = 0;
      if (!this.paused) {
        this.#playNext();
      } else {
        this.emit('state', this.getState());
      }
    }, ms);
    if (typeof this.timer.unref === 'function') this.timer.unref();
  }

  #clearTimer() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
