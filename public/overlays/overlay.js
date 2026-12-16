/**
 * PatronWall OBS Browser Source Client (100% textContent, ZERO unsafe DOM sinks).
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

  const INITIAL_EMBED_PREVIEW = {
    mode: 'sim',
    senderHandle: '@maya_builds',
    shortFrom: 'GA52...X4UI',
    amountPi: '12.50',
    shortTx: 'E8A94C12',
    tier: 'SILVER',
    streakCount: 1,
    displayMemo: 'Keep building open-source Pi tools!',
    memoFiltered: false,
  };

  let lastRenderedAlert = isEmbed && mode === 'sim' ? INITIAL_EMBED_PREVIEW : null;

  function setPanicHidden(hidden) {
    if (!rootEl) return;
    rootEl.classList.toggle('panic-hidden', Boolean(hidden));
    rootEl.setAttribute('aria-hidden', hidden ? 'true' : 'false');
  }

  function formatTierLabel(tier, streakCount) {
    const clean = String(tier || 'SUPPORTER').toLowerCase();
    const title = clean.charAt(0).toUpperCase() + clean.slice(1);
    const count = Number(streakCount || 1);
    return count > 1 ? `${title} · ${count}x Streak` : title;
  }

  function formatSender(alert) {
    if (alert.senderHandle) {
      return String(alert.senderHandle);
    }
    return alert.shortFrom ? String(alert.shortFrom) : 'Supporter';
  }

  function paintAlertCard(alert) {
    const card = document.getElementById('alert-card');
    if (!card || !alert) return;
    const badgeMainText = document.getElementById('alert-badge-main-text');
    const badgeTier = document.getElementById('alert-badge-tier');
    const senderEl = document.getElementById('alert-sender');
    const amountEl = document.getElementById('alert-amount');
    const txEl = document.getElementById('alert-tx');
    const msgEl = document.getElementById('alert-message');
    const shieldPill = document.getElementById('alert-shield-pill');

    card.classList.remove('is-empty');
    if (badgeMainText) {
      badgeMainText.textContent = 'VERIFIED PI TIP · 0% FEE';
    }
    if (badgeTier) {
      const hasStreak = Number(alert.streakCount || 1) > 1;
      badgeTier.hidden = !hasStreak;
      if (hasStreak) {
        badgeTier.textContent = formatTierLabel(alert.tier, alert.streakCount);
      }
    }
    if (senderEl) senderEl.textContent = formatSender(alert);
    if (amountEl) amountEl.textContent = alert.amountLabel || `+${String(alert.amountPi || '0.00')} Pi`;

    const memo = String(alert.displayMemo || '');
    if (alert.memoFiltered) {
      if (msgEl) {
        msgEl.textContent = memo || '[Message Filtered]';
        msgEl.classList.add('is-filtered');
      }
      if (txEl) txEl.textContent = '5-Layer Shield Filtered · 0ms XSS';
      if (shieldPill) shieldPill.classList.add('is-filtered');
    } else {
      if (msgEl) {
        msgEl.textContent = memo.length > 0 ? `"${memo}"` : 'Sent a voluntary Pi tip on stream.';
        msgEl.classList.remove('is-filtered');
      }
      if (txEl) txEl.textContent = '5-Layer Shield Cleared · 0ms XSS';
      if (shieldPill) shieldPill.classList.remove('is-filtered');
    }
  }

  function renderAlerts(queueState) {
    const card = document.getElementById('alert-card');
    if (!card) return;

    const current = queueState && queueState.current;
    if (current) {
      lastRenderedAlert = current;
      paintAlertCard(current);
      return;
    }

    if (isEmbed && mode === 'sim' && lastRenderedAlert) {
      paintAlertCard(lastRenderedAlert);
      return;
    }

    if (isEmbed && mode === 'live') {
      paintAlertCard({
        mode: 'live',
        shortFrom: 'Horizon Mainnet',
        amountLabel: 'Listening Live',
        shortTx: '',
        tier: 'Live',
        streakCount: 1,
        displayMemo: 'Incoming Pi Mainnet tips above your popup threshold appear here in real time.',
        memoFiltered: false,
      });
      return;
    }

    card.classList.add('is-empty');
  }

  function renderGoal(state) {
    const titleEl = document.getElementById('goal-title');
    const numbersEl = document.getElementById('goal-numbers');
    const fillEl = document.getElementById('goal-fill');
    if (!titleEl || !numbersEl || !fillEl || !state || !state.goal) return;

    const titleText = String(state.campaignTitle || 'Creator Studio Goal').toUpperCase();

    if (isEmbed && mode === 'sim' && state.goal.currentStroops === '0' && state.wall && state.wall.totalSupporters === 0) {
      titleEl.textContent = titleText;
      numbersEl.textContent = `75.00 / ${state.goal.targetPi} Pi (15.0%)`;
      fillEl.style.width = '15%';
      return;
    }

    titleEl.textContent = titleText;
    numbersEl.textContent = `${state.goal.currentPi} / ${state.goal.targetPi} Pi (${state.goal.percentDisplay}%)`;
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
      if (isEmbed && mode === 'sim') {
        return;
      }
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

  // Paint immediately at t=0s for embedded simulated stage
  if (overlayType === 'alerts' && isEmbed && mode === 'sim') {
    paintAlertCard(INITIAL_EMBED_PREVIEW);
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
    // Embedded stage previews receive live SSE pushes relayed by parent Studio to preserve HTTP/1.1 connection slots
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
    // Standalone OBS Browser Sources subscribe directly to real server SSE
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
