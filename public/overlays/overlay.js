/**
 * PatronWall v4 OBS Browser Source Client (100% textContent, ZERO unsafe DOM sinks).
 * Connects to /api/overlay/stream?mode={live|sim} and reacts instantly to
 * new verified tips, goal updates, ticker updates, and Panic Hide kill-switch.
 */
(function () {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  const mode = params.get('mode') === 'sim' ? 'sim' : 'live';
  const isEmbed = params.get('embed') === '1';
  const overlayType = document.body.dataset.overlay || 'alerts';

  if (isEmbed) {
    document.body.classList.add('is-embed');
  }

  const rootEl = document.getElementById('overlay-root');
  const reducedMotion =
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const INITIAL_EMBED_PREVIEW = {
    id: 'preview-init',
    mode: 'sim',
    senderHandle: '@maya_builds',
    shortFrom: 'GA52...X4UI',
    amountPi: '12.50',
    tier: 'SILVER',
    streakCount: 1,
    displayMemo: 'Keep building Pi tools!',
    memoFiltered: false,
  };

  let lastRenderedAlert = isEmbed && mode === 'sim' ? INITIAL_EMBED_PREVIEW : null;
  let lastAnimatedId = '';
  let countUpTimer = null;
  let countUpRaf = null;

  function setPanicHidden(hidden) {
    if (!rootEl) return;
    rootEl.classList.toggle('panic-hidden', Boolean(hidden));
    rootEl.setAttribute('aria-hidden', hidden ? 'true' : 'false');
  }

  function formatTierLabel(tier, streakCount) {
    const clean = String(tier || 'SUPPORTER').toLowerCase();
    const title = clean.charAt(0).toUpperCase() + clean.slice(1);
    const count = Number(streakCount || 1);
    return count > 1 ? `${title} · ${count}x streak` : title;
  }

  function formatSender(alert) {
    if (alert.senderHandle) return String(alert.senderHandle);
    return alert.shortFrom ? String(alert.shortFrom) : 'Supporter';
  }

  function initialsFromSender(sender) {
    const clean = String(sender || '').replace(/^@/, '').trim();
    if (!clean) return 'PW';
    const parts = clean.split(/[\s_.-]+/).filter(Boolean);
    if (parts.length >= 2) {
      return (Array.from(parts[0])[0] + Array.from(parts[1])[0]).toUpperCase();
    }
    return Array.from(clean).slice(0, 2).join('').toUpperCase();
  }

  function stopCountUp() {
    if (countUpTimer) {
      clearTimeout(countUpTimer);
      countUpTimer = null;
    }
    if (countUpRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(countUpRaf);
      countUpRaf = null;
    }
  }

  function animateAmount(amountEl, targetLabel, targetNum) {
    stopCountUp();
    if (!amountEl) return;
    if (reducedMotion || !Number.isFinite(targetNum) || targetNum <= 0 || typeof requestAnimationFrame !== 'function') {
      amountEl.textContent = targetLabel;
      return;
    }
    const decimals = targetLabel.includes('.') ? Math.min(4, targetLabel.split('.')[1].replace(/[^0-9]/g, '').length) : 2;
    amountEl.textContent = `+${(0).toFixed(decimals)} Pi`;
    countUpTimer = setTimeout(() => {
      const start = performance.now();
      const duration = 400;
      const step = (now) => {
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        if (t < 1) {
          amountEl.textContent = `+${(targetNum * eased).toFixed(decimals)} Pi`;
          countUpRaf = requestAnimationFrame(step);
        } else {
          amountEl.textContent = targetLabel;
          countUpRaf = null;
        }
      };
      countUpRaf = requestAnimationFrame(step);
    }, 120);
  }

  function restartProgressBar(durationMs, elapsedMs) {
    const bar = document.getElementById('alert-progress-bar');
    if (!bar) return;
    const total = Math.max(1000, Number(durationMs || 5000));
    const remaining = Math.max(0, total - Number(elapsedMs || 0));
    bar.classList.remove('is-running');
    bar.style.animationDuration = `${remaining}ms`;
    void bar.offsetWidth;
    bar.classList.add('is-running');
  }

  function paintAlertCard(alert, queueMeta) {
    const card = document.getElementById('alert-card');
    if (!card || !alert) return;

    const avatarEl = document.getElementById('alert-avatar');
    const senderEl = document.getElementById('alert-sender');
    const actionWordEl = document.getElementById('alert-action-word');
    const amountEl = document.getElementById('alert-amount');
    const msgEl = document.getElementById('alert-message');
    const verifiedTextEl = document.getElementById('alert-verified-text');
    const badgeTier = document.getElementById('alert-badge-tier');

    const sender = formatSender(alert);
    const alertId = String(alert.id || `${sender}:${alert.amountPi}:${alert.displayMemo || ''}`);
    const isNew = alertId !== lastAnimatedId;

    if (avatarEl) avatarEl.textContent = initialsFromSender(sender);
    if (senderEl) senderEl.textContent = sender;
    if (actionWordEl) actionWordEl.textContent = alert.actionWord !== undefined ? alert.actionWord : 'tipped';

    const targetLabel = alert.amountLabel || `+${String(alert.amountPi || '0.00')} Pi`;
    const targetNum = Number.parseFloat(String(alert.amountPi || '0'));

    const memo = String(alert.displayMemo || '');
    if (msgEl) {
      if (alert.memoFiltered) {
        msgEl.textContent = memo || '[Message Filtered]';
        msgEl.classList.add('is-filtered');
      } else {
        msgEl.textContent = memo.length > 0 ? memo : 'Sent a voluntary Pi tip on stream.';
        msgEl.classList.remove('is-filtered');
      }
    }

    if (verifiedTextEl) {
      verifiedTextEl.textContent = 'Verified on Pi Mainnet · 0% fee';
    }

    if (badgeTier) {
      const hasStreak = Number(alert.streakCount || 1) > 1;
      badgeTier.hidden = !hasStreak;
      if (hasStreak) badgeTier.textContent = formatTierLabel(alert.tier, alert.streakCount);
    }

    if (isNew) {
      lastAnimatedId = alertId;
      card.classList.remove('is-empty');
      if (!reducedMotion) {
        card.classList.add('is-entering');
        void card.offsetWidth;
        card.classList.remove('is-entering');
      }
      if (alert.amountLabel) {
        stopCountUp();
        if (amountEl) amountEl.textContent = targetLabel;
      } else {
        animateAmount(amountEl, targetLabel, targetNum);
      }
      restartProgressBar(queueMeta && queueMeta.durationMs, queueMeta && queueMeta.elapsedMs);
    } else {
      card.classList.remove('is-empty');
      if (amountEl && !countUpRaf && !countUpTimer) {
        amountEl.textContent = targetLabel;
      }
    }
  }

  function renderAlerts(queueState) {
    const card = document.getElementById('alert-card');
    if (!card) return;

    const current = queueState && queueState.current;
    if (current) {
      lastRenderedAlert = current;
      paintAlertCard(current, queueState);
      return;
    }

    if (isEmbed && mode === 'sim' && lastRenderedAlert) {
      paintAlertCard(lastRenderedAlert, queueState);
      return;
    }

    if (isEmbed && mode === 'live') {
      paintAlertCard(
        {
          id: 'live-listening',
          mode: 'live',
          shortFrom: 'Horizon Mainnet',
          actionWord: '',
          amountLabel: 'Listening',
          tier: 'Live',
          streakCount: 1,
          displayMemo: 'Incoming Pi Mainnet tips above your popup minimum appear here in real time.',
          memoFiltered: false,
        },
        queueState,
      );
      return;
    }

    stopCountUp();
    lastAnimatedId = '';
    card.classList.add('is-empty');
  }

  function renderGoal(state) {
    const titleEl = document.getElementById('goal-title');
    const numbersEl = document.getElementById('goal-numbers');
    const fillEl = document.getElementById('goal-fill');
    if (!titleEl || !numbersEl || !fillEl || !state || !state.goal) return;

    const titleText = String(state.campaignTitle || 'Stream goal');

    if (isEmbed && mode === 'sim' && state.goal.currentStroops === '0' && state.wall && state.wall.totalSupporters === 0) {
      titleEl.textContent = titleText;
      numbersEl.textContent = `75.00 / ${state.goal.targetPi} Pi`;
      fillEl.style.width = '15%';
      return;
    }

    titleEl.textContent = titleText;
    numbersEl.textContent = `${state.goal.currentPi} / ${state.goal.targetPi} Pi`;
    fillEl.style.width = `${Number(state.goal.clampedPercent || 0)}%`;
  }

  function buildTickerEntries(listEl, items) {
    const appendGroup = () => {
      const prefix = document.createElement('span');
      prefix.className = 'ticker-prefix';
      prefix.textContent = '· Latest Verified:';
      listEl.appendChild(prefix);

      items.forEach((item, idx) => {
        if (idx > 0) {
          const sep = document.createElement('span');
          sep.className = 'ticker-sep';
          sep.textContent = '·';
          listEl.appendChild(sep);
        }
        const entry = document.createElement('span');
        entry.className = 'ticker-entry';

        const addr = document.createElement('span');
        addr.className = 'ticker-entry-addr';
        addr.textContent = String(item.senderHandle || item.shortFrom || '');

        const amt = document.createElement('span');
        amt.className = 'ticker-entry-amt';
        amt.textContent = `${String(item.amountPi || '0.00')} Pi`;

        entry.appendChild(addr);
        entry.appendChild(amt);
        listEl.appendChild(entry);
      });

      const tail = document.createElement('span');
      tail.className = 'ticker-prefix';
      tail.textContent = '· 0% Platform Fee · Non-Custodial';
      listEl.appendChild(tail);
    };

    appendGroup();
    const gapSep = document.createElement('span');
    gapSep.className = 'ticker-sep';
    gapSep.textContent = '·';
    listEl.appendChild(gapSep);
    appendGroup();
  }

  function renderTicker(state) {
    const listEl = document.getElementById('ticker-list');
    if (!listEl || !state) return;

    const items = Array.isArray(state.ticker) ? state.ticker.slice(0, 10) : [];
    if (items.length === 0) {
      if (isEmbed && mode === 'sim') return;
      while (listEl.firstChild) listEl.removeChild(listEl.firstChild);
      listEl.classList.remove('is-flowing');
      const emptySpan = document.createElement('span');
      emptySpan.textContent = '· Listening for verified Pi Mainnet tips · 0% Platform Fee · Non-Custodial';
      listEl.appendChild(emptySpan);
      return;
    }

    while (listEl.firstChild) listEl.removeChild(listEl.firstChild);
    buildTickerEntries(listEl, items);
    listEl.classList.add('is-flowing');
  }

  function applySnapshot(state) {
    if (!state) return;
    setPanicHidden(Boolean(state.queue && state.queue.panicHidden));
    if (overlayType === 'alerts') renderAlerts(state.queue);
    if (overlayType === 'goal') renderGoal(state);
    if (overlayType === 'ticker') renderTicker(state);
  }

  if (overlayType === 'alerts' && isEmbed && mode === 'sim') {
    paintAlertCard(INITIAL_EMBED_PREVIEW, { durationMs: 5000, elapsedMs: 0 });
  }
  if (overlayType === 'ticker' && isEmbed && mode === 'sim') {
    const listEl = document.getElementById('ticker-list');
    if (listEl) {
      while (listEl.firstChild) listEl.removeChild(listEl.firstChild);
      buildTickerEntries(listEl, [
        { senderHandle: '@maya_builds', amountPi: '12.50' },
        { senderHandle: '@leo_pi', amountPi: '2.50' },
        { senderHandle: '@kai_dev', amountPi: '5.00' },
        { senderHandle: '@sora_live', amountPi: '55.00' },
      ]);
      listEl.classList.add('is-flowing');
    }
  }

  fetch(`/api/state?mode=${encodeURIComponent(mode)}`, { credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (data) applySnapshot(data);
    })
    .catch(() => {});

  if (isEmbed) {
    window.addEventListener('message', (ev) => {
      if (ev.origin !== window.location.origin) return;
      const msg = ev.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'pw:snapshot' && msg.payload) {
        applySnapshot(msg.payload);
      } else if (msg.type === 'pw:queue' && msg.payload) {
        setPanicHidden(Boolean(msg.payload.panicHidden));
        if (overlayType === 'alerts') renderAlerts(msg.payload);
      } else if (msg.type === 'pw:panic' && msg.payload) {
        setPanicHidden(Boolean(msg.payload.panicHidden));
      }
    });
  } else {
    const es = new EventSource(`/api/overlay/stream?mode=${encodeURIComponent(mode)}`);

    es.addEventListener('snapshot', (ev) => {
      try {
        applySnapshot(JSON.parse(ev.data));
      } catch {}
    });

    es.addEventListener('queue', (ev) => {
      try {
        const q = JSON.parse(ev.data);
        setPanicHidden(Boolean(q && q.panicHidden));
        if (overlayType === 'alerts') renderAlerts(q);
      } catch {}
    });

    es.addEventListener('panic', (ev) => {
      try {
        const p = JSON.parse(ev.data);
        setPanicHidden(Boolean(p && p.panicHidden));
      } catch {}
    });
  }
})();
