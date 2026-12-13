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

  function setPanicHidden(hidden) {
    if (!rootEl) return;
    rootEl.classList.toggle('panic-hidden', Boolean(hidden));
    rootEl.setAttribute('aria-hidden', hidden ? 'true' : 'false');
  }

  function renderAlerts(queueState) {
    const card = document.getElementById('alert-card');
    if (!card) return;
    const badgeMain = document.getElementById('alert-badge-main');
    const badgeTier = document.getElementById('alert-badge-tier');
    const senderEl = document.getElementById('alert-sender');
    const amountEl = document.getElementById('alert-amount');
    const txEl = document.getElementById('alert-tx');
    const msgEl = document.getElementById('alert-message');

    const current = queueState && queueState.current;
    if (!current) {
      if (isEmbed) {
        card.classList.remove('is-empty');
        card.classList.add('is-standby');
        badgeMain.textContent = mode === 'sim' ? 'SIMULATED STAGE READY' : 'BROADCAST SHIELD ARMED';
        badgeMain.className = mode === 'sim' ? 'badge-pill badge-sim' : 'badge-pill badge-cyan';
        badgeTier.textContent = '0% FEE';
        senderEl.textContent = 'AWAITING VERIFIED TIP';
        amountEl.textContent = 'ON AIR STANDBY';
        txEl.textContent = 'XSS 0% | DUST SHIELD ACTIVE';
        msgEl.textContent =
          mode === 'sim'
            ? 'Trigger any scenario in Simulated Tip Studio to preview live OBS broadcast alerts.'
            : 'Verified Pi Mainnet tips above the popup threshold appear here automatically.';
        msgEl.classList.remove('is-filtered');
      } else {
        card.classList.add('is-empty');
        card.classList.remove('is-standby');
      }
      return;
    }

    card.classList.remove('is-empty', 'is-standby');
    badgeMain.textContent = current.mode === 'sim' ? 'SIMULATED TIP PREVIEW' : 'VERIFIED MAINNET TIP';
    badgeMain.className = current.mode === 'sim' ? 'badge-pill badge-sim' : 'badge-pill badge-cyan';

    const streakNum = Number(current.streakCount || 1);
    const tierLabel = String(current.tier || 'SUPPORTER');
    badgeTier.textContent = `${tierLabel} STREAK ${streakNum}x`;

    senderEl.textContent = String(current.shortFrom || '');
    amountEl.textContent = `+${String(current.amountPi || '0.00')} Pi`;
    txEl.textContent = current.shortTx ? `TX #${current.shortTx}` : '';

    const memo = String(current.displayMemo || '');
    if (current.memoFiltered) {
      msgEl.textContent = memo || '[Message Filtered]';
      msgEl.classList.add('is-filtered');
    } else if (memo.length > 0) {
      msgEl.textContent = `"${memo}"`;
      msgEl.classList.remove('is-filtered');
    } else {
      msgEl.textContent = 'Voluntary Pi supporter tip';
      msgEl.classList.remove('is-filtered');
    }
  }

  function renderGoal(state) {
    const titleEl = document.getElementById('goal-title');
    const numbersEl = document.getElementById('goal-numbers');
    const fillEl = document.getElementById('goal-fill');
    if (!titleEl || !numbersEl || !fillEl || !state || !state.goal) return;

    titleEl.textContent = String(state.campaignTitle || 'Studio Broadcast Goal');
    numbersEl.textContent = `${state.goal.currentPi} / ${state.goal.targetPi} Pi · ${state.goal.percentDisplay}%`;
    fillEl.style.width = `${Number(state.goal.clampedPercent || 0)}%`;
  }

  function renderTicker(state) {
    const listEl = document.getElementById('ticker-list');
    if (!listEl || !state) return;

    while (listEl.firstChild) {
      listEl.removeChild(listEl.firstChild);
    }

    const items = Array.isArray(state.ticker) ? state.ticker : [];
    if (items.length === 0) {
      const emptySpan = document.createElement('span');
      emptySpan.textContent =
        mode === 'sim'
          ? 'No simulated tips yet · Click a scenario button to populate the live supporter ticker'
          : 'Waiting for verified Pi Mainnet tips · 0% Platform Fee · Non-Custodial';
      listEl.appendChild(emptySpan);
      return;
    }

    items.slice(0, 8).forEach((item, idx) => {
      if (idx > 0) {
        const sep = document.createElement('span');
        sep.textContent = '·';
        listEl.appendChild(sep);
      }
      const entry = document.createElement('span');
      entry.className = 'ticker-entry';

      const addr = document.createElement('span');
      addr.className = 'ticker-entry-addr';
      addr.textContent = String(item.shortFrom || '');

      const amt = document.createElement('span');
      amt.className = 'ticker-entry-amt';
      amt.textContent = `+${String(item.amountPi || '0.00')} Pi`;

      entry.appendChild(addr);
      entry.appendChild(amt);
      listEl.appendChild(entry);
    });
  }

  function applySnapshot(state) {
    if (!state) return;
    setPanicHidden(Boolean(state.queue && state.queue.panicHidden));
    if (overlayType === 'alerts') renderAlerts(state.queue);
    if (overlayType === 'goal') renderGoal(state);
    if (overlayType === 'ticker') renderTicker(state);
  }

  // Initial fetch + live SSE subscription
  fetch(`/api/state?mode=${encodeURIComponent(mode)}`, { credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (data) applySnapshot(data);
    })
    .catch(() => {});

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
})();
