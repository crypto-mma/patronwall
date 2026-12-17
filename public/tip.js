/**
 * PatronWall Public Creator Tip Page Controller (Screens 1-3: Tip, Confirm & Pay, Receipt).
 * 100% textContent and safe DOM creation APIs (ZERO unsafe DOM sinks, ZERO external CDNs).
 */
(function () {
  'use strict';

  const memoLib = window.PatronWallMemo || {
    PI_MEMO_MAX_BYTES: 28,
    memoByteLength: (s) => new TextEncoder().encode(String(s || '')).length,
    clampMemoToBytes: (s) => String(s || '').slice(0, 28),
  };

  const TX_HASH_RE = /^[a-f0-9]{64}$/;
  const RECEIPT_POLL_MS = 1200;

  const state = {
    mode: 'live',
    snapshot: null,
    selectedAmount: '12.50',
    customOpen: false,
    currentIntent: null,
    activeTxHash: '',
    activeReceipt: null,
    watchContext: null,
    pollTimer: null,
    es: null,
    qrLoadedKey: '',
    presetsKey: '',
  };

  const els = {
    body: document.body,
    liveChip: document.getElementById('live-chip'),
    liveChipLabel: document.getElementById('live-chip-label'),
    previewBanner: document.getElementById('preview-banner'),

    viewTip: document.getElementById('view-tip'),
    viewReceipt: document.getElementById('view-receipt'),

    creatorAvatar: document.getElementById('creator-avatar'),
    creatorName: document.getElementById('creator-name'),
    creatorHandle: document.getElementById('creator-handle'),
    creatorLiveSep: document.getElementById('creator-live-sep'),
    creatorLive: document.getElementById('creator-live'),
    creatorBio: document.getElementById('creator-bio'),
    statRaised: document.getElementById('stat-raised'),
    statSupporters: document.getElementById('stat-supporters'),
    statGoalPct: document.getElementById('stat-goal-pct'),
    goalBlock: document.getElementById('goal-block'),
    goalProgress: document.getElementById('goal-progress'),
    goalFill: document.getElementById('goal-fill'),
    goalLabel: document.getElementById('goal-label'),
    topSupporters: document.getElementById('top-supporters'),
    recentMessages: document.getElementById('recent-messages'),

    tipForm: document.getElementById('tip-form'),
    tipCreatorName: document.getElementById('tip-creator-name'),
    amountDisplay: document.getElementById('amount-display'),
    amountChips: document.getElementById('amount-chips'),
    otherAmountBtn: document.getElementById('other-amount-btn'),
    customAmountWrap: document.getElementById('custom-amount-wrap'),
    customAmount: document.getElementById('custom-amount'),
    amountHint: document.getElementById('amount-hint'),
    memoInput: document.getElementById('memo-input'),
    memoCounter: document.getElementById('memo-counter'),
    tipCta: document.getElementById('tip-cta'),
    tipError: document.getElementById('tip-error'),
    qrToggleBtn: document.getElementById('qr-toggle-btn'),
    checkStatusBtn: document.getElementById('check-status-btn'),
    qrPanel: document.getElementById('qr-panel'),
    qrPanelImg: document.getElementById('qr-panel-img'),
    qrPanelNote: document.getElementById('qr-panel-note'),

    paySheet: document.getElementById('pay-sheet'),
    payAmount: document.getElementById('pay-amount'),
    payTo: document.getElementById('pay-to'),
    payPreviewNote: document.getElementById('pay-preview-note'),
    payAddress: document.getElementById('pay-address'),
    copyAddressBtn: document.getElementById('copy-address-btn'),
    payWalletAmount: document.getElementById('pay-wallet-amount'),
    copyAmountBtn: document.getElementById('copy-amount-btn'),
    payMemoRow: document.getElementById('pay-memo-row'),
    payMemo: document.getElementById('pay-memo'),
    copyMemoBtn: document.getElementById('copy-memo-btn'),
    copyStatus: document.getElementById('copy-status'),
    payQrImg: document.getElementById('pay-qr-img'),
    payPrimaryBtn: document.getElementById('pay-primary-btn'),
    payError: document.getElementById('pay-error'),
    payCancelBtn: document.getElementById('pay-cancel-btn'),

    lookupSheet: document.getElementById('lookup-sheet'),
    lookupForm: document.getElementById('lookup-form'),
    lookupInput: document.getElementById('lookup-input'),
    lookupError: document.getElementById('lookup-error'),
    lookupCancelBtn: document.getElementById('lookup-cancel-btn'),

    receiptBackBtn: document.getElementById('receipt-back-btn'),
    receiptBackLabel: document.getElementById('receipt-back-label'),
    receiptHero: document.getElementById('receipt-hero'),
    receiptTitle: document.getElementById('receipt-title'),
    receiptAmount: document.getElementById('receipt-amount'),
    receiptReason: document.getElementById('receipt-reason'),
    receiptSub: document.getElementById('receipt-sub'),
    receiptSource: document.getElementById('receipt-source'),
    stepTracker: document.getElementById('step-tracker'),
    receiptWatch: document.getElementById('receipt-watch'),
    watchAmount: document.getElementById('watch-amount'),
    watchMemoWrap: document.getElementById('watch-memo-wrap'),
    watchMemo: document.getElementById('watch-memo'),
    watchHashForm: document.getElementById('watch-hash-form'),
    watchHashInput: document.getElementById('watch-hash-input'),
    watchError: document.getElementById('watch-error'),
    receiptCard: document.getElementById('receipt-card'),
    receiptBadge: document.getElementById('receipt-badge'),
    rcAmount: document.getElementById('rc-amount'),
    rcReceives: document.getElementById('rc-receives'),
    rcFrom: document.getElementById('rc-from'),
    rcTo: document.getElementById('rc-to'),
    rcLedger: document.getElementById('rc-ledger'),
    rcTx: document.getElementById('rc-tx'),
    rcCopyTx: document.getElementById('rc-copy-tx'),
    rcMemo: document.getElementById('rc-memo'),
    explorerLink: document.getElementById('explorer-link'),
    receiptDoneBtn: document.getElementById('receipt-done-btn'),
    legendMinAlert: document.getElementById('legend-min-alert'),
    legendDust: document.getElementById('legend-dust'),
  };

  function clearChildren(node) {
    while (node && node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function initialsFromLabel(label) {
    const clean = String(label || '').replace(/^@/, '').trim();
    if (!clean) return 'PW';
    const parts = clean.split(/[\s_.-]+/).filter(Boolean);
    if (parts.length >= 2) {
      return (Array.from(parts[0])[0] + Array.from(parts[1])[0]).toUpperCase();
    }
    return Array.from(clean).slice(0, 2).join('').toUpperCase();
  }

  function shortenHash(hash) {
    const h = String(hash || '').trim();
    if (h.length <= 14) return h || '-';
    return `${h.slice(0, 6)}...${h.slice(-4)}`;
  }

  function parseDecimalNumber(raw) {
    const text = String(raw ?? '').trim();
    if (!/^\d+(?:\.\d{0,7})?$/.test(text)) return NaN;
    const num = Number(text);
    return Number.isFinite(num) ? num : NaN;
  }

  function formatDisplayAmount(raw) {
    const num = parseDecimalNumber(raw);
    if (!Number.isFinite(num) || num <= 0) return '0.00';
    const text = String(raw).trim();
    const parts = text.split('.');
    if (parts.length === 1) return `${parts[0]}.00`;
    const frac = parts[1].replace(/0+$/, '');
    return `${parts[0]}.${frac.length < 2 ? frac.padEnd(2, '0') : frac}`;
  }

  function formatChipLabel(piStr) {
    const clean = String(piStr || '').trim();
    if (!clean) return '1';
    if (clean.endsWith('.00')) return clean.slice(0, -3);
    return clean;
  }

  function createSvgIcon(paths, className) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.4');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    if (className) svg.setAttribute('class', className);
    paths.forEach(([tag, attrs]) => {
      const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
      Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
      svg.appendChild(el);
    });
    return svg;
  }

  function copyToClipboard(text, announcement) {
    const fallback = () => {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch {}
      document.body.removeChild(ta);
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(fallback);
    } else {
      fallback();
    }

    if (els.copyStatus) {
      els.copyStatus.textContent = announcement || 'Copied.';
    }
  }

  function flashCopyButton(btn, text, announcement) {
    if (!text) return;
    copyToClipboard(text, announcement);
    if (!btn) return;
    const prevLabel = btn.getAttribute('aria-label') || '';
    btn.classList.add('is-copied');
    btn.setAttribute('aria-label', 'Copied');
    setTimeout(() => {
      btn.classList.remove('is-copied');
      if (prevLabel) btn.setAttribute('aria-label', prevLabel);
    }, 1200);
  }

  async function apiPost(url, payload) {
    const res = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    const data = await res.json().catch(() => ({ ok: false, error: 'Invalid server response.' }));
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.code = data.code || '';
      throw err;
    }
    return data;
  }

  function currentCreatorName() {
    const snap = state.snapshot;
    return (snap && snap.creator && snap.creator.name) || (snap && snap.campaignTitle) || 'PatronWall Creator';
  }

  function isCreatorLive(snap) {
    if (!snap) return true;
    const panic = Boolean(snap.queue && snap.queue.panicHidden);
    if (panic) return false;
    if (snap.mode === 'sim') return true;
    return snap.horizon && snap.horizon.status === 'LIVE';
  }

  function renderCreatorHeader(snap) {
    if (!snap) return;
    const creator = snap.creator || {};
    const name = creator.name || snap.campaignTitle || 'PatronWall Creator';
    const handle = creator.handle || '';
    const bio = creator.bio || '';
    const live = isCreatorLive(snap);

    if (els.liveChip) {
      els.liveChip.classList.toggle('is-off', !live);
    }
    if (els.liveChipLabel) {
      els.liveChipLabel.textContent = live ? 'LIVE' : 'OFFLINE';
    }
    if (els.previewBanner) {
      els.previewBanner.hidden = snap.mode !== 'sim';
    }

    if (els.creatorAvatar) {
      els.creatorAvatar.textContent = creator.initials || initialsFromLabel(name);
      els.creatorAvatar.classList.toggle('is-live', live);
    }
    if (els.creatorName) els.creatorName.textContent = name;
    if (els.tipCreatorName) els.tipCreatorName.textContent = name;
    if (els.receiptBackLabel) els.receiptBackLabel.textContent = `Back to ${name}`;

    if (els.creatorHandle) {
      els.creatorHandle.textContent = handle || (snap.shortActiveAddress ? snap.shortActiveAddress : '');
    }
    if (els.creatorLiveSep) {
      els.creatorLiveSep.hidden = !(handle || snap.shortActiveAddress);
    }
    if (els.creatorLive) {
      els.creatorLive.textContent = live ? 'Live now' : 'Offline';
      els.creatorLive.classList.toggle('is-off', !live);
    }
    if (els.creatorBio) {
      els.creatorBio.textContent = bio;
      els.creatorBio.hidden = !bio;
    }

    const wall = snap.wall || {};
    const goal = snap.goal || {};
    if (els.statRaised) els.statRaised.textContent = `${wall.totalRolling30dPi || '0.00'} Pi`;
    if (els.statSupporters) els.statSupporters.textContent = String(wall.active30dSupporters || 0);
    if (els.statGoalPct) els.statGoalPct.textContent = `${Math.round(Number(goal.clampedPercent || 0))}%`;

    const hasGoal = Number(goal.targetStroops || 0) > 0;
    if (els.goalBlock) els.goalBlock.hidden = !hasGoal;
    if (hasGoal) {
      const pct = Math.min(100, Math.max(0, Number(goal.clampedPercent || 0)));
      if (els.goalFill) els.goalFill.style.width = `${pct}%`;
      if (els.goalProgress) els.goalProgress.setAttribute('aria-valuenow', String(Math.round(pct)));
      if (els.goalLabel) els.goalLabel.textContent = `${goal.currentPi || '0.00'} / ${goal.targetPi || '0.00'} Pi goal`;
    }

    if (els.legendMinAlert && snap.settings) {
      els.legendMinAlert.textContent = snap.settings.minAlertPi || '0.10';
    }
    if (els.legendDust && snap.settings) {
      els.legendDust.textContent = snap.settings.dustQuarantinePi || '0.001';
    }

    const qrKey = `${snap.mode}:${snap.activeAddress || ''}`;
    if (state.qrLoadedKey !== qrKey) {
      const qrSrc = `/api/qr.svg?mode=${encodeURIComponent(snap.mode)}&k=${encodeURIComponent((snap.activeAddress || 'init').slice(-8))}`;
      if (els.qrPanelImg) els.qrPanelImg.src = qrSrc;
      if (els.payQrImg) els.payQrImg.src = qrSrc;
      state.qrLoadedKey = qrKey;
    }
    if (els.qrPanelNote) {
      els.qrPanelNote.textContent =
        snap.mode === 'sim'
          ? 'Preview demo address QR. Use the tip button above to run a simulated settlement.'
          : 'Scan with Pi Wallet. Add your message as the memo (up to 28 bytes).';
    }
  }

  function renderSupportersAndMessages(snap) {
    if (!snap) return;

    // Top 3 supporters
    if (els.topSupporters) {
      clearChildren(els.topSupporters);
      const list = Array.isArray(snap.wall && snap.wall.supporters) ? snap.wall.supporters.slice(0, 3) : [];
      if (list.length === 0) {
        const li = document.createElement('li');
        li.className = 'empty-note';
        li.textContent = 'No verified tips in the last 30 days yet.';
        els.topSupporters.appendChild(li);
      } else {
        list.forEach((sup, idx) => {
          const li = document.createElement('li');
          li.className = 'supporter-row';

          const rank = document.createElement('span');
          rank.className = 'supporter-rank num';
          rank.textContent = String(idx + 1);

          const label = sup.senderHandle || sup.shortAddress || 'Supporter';
          const avatar = document.createElement('span');
          avatar.className = 'avatar';
          avatar.setAttribute('aria-hidden', 'true');
          avatar.textContent = initialsFromLabel(label);

          const name = document.createElement('span');
          name.className = 'supporter-name';
          name.textContent = label;

          li.appendChild(rank);
          li.appendChild(avatar);
          li.appendChild(name);

          if (Number(sup.streakCount || 0) >= 2 || sup.tier === 'GOLD') {
            const badge = document.createElement('span');
            badge.className = 'badge badge-pending';
            const tierWord = sup.tier ? sup.tier.charAt(0) + sup.tier.slice(1).toLowerCase() : 'Streak';
            badge.textContent = `${tierWord} ${sup.streakCount || 1}x streak`;
            li.appendChild(badge);
          }

          const amt = document.createElement('span');
          amt.className = 'supporter-amount num';
          amt.textContent = `${sup.rolling30dPi} Pi`;
          li.appendChild(amt);

          els.topSupporters.appendChild(li);
        });
      }
    }

    // Recent verified messages (up to 3 non-quarantined verified tips)
    if (els.recentMessages) {
      clearChildren(els.recentMessages);
      const events = Array.isArray(snap.recentEvents)
        ? snap.recentEvents.filter((ev) => ev.status === 'verified').slice(0, 3)
        : [];
      if (events.length === 0) {
        const li = document.createElement('li');
        li.className = 'empty-note';
        li.textContent = 'Verified supporter messages appear here once settled on Pi Mainnet.';
        els.recentMessages.appendChild(li);
      } else {
        events.forEach((ev) => {
          const li = document.createElement('li');
          li.className = 'message-item';

          const meta = document.createElement('div');
          meta.className = 'message-meta';

          const who = document.createElement('span');
          who.textContent = ev.senderHandle || ev.shortFrom || 'Supporter';

          const dot = document.createElement('span');
          dot.className = 'sep';
          dot.setAttribute('aria-hidden', 'true');
          dot.textContent = '·';

          const amt = document.createElement('span');
          amt.className = 'num';
          amt.textContent = `${ev.amountPi} Pi`;

          const checkIcon = createSvgIcon(
            [
              ['circle', { cx: '12', cy: '12', r: '9' }],
              ['polyline', { points: '8.5 12.5 11 15 15.5 9.5' }],
            ],
            'verified-tick',
          );

          meta.appendChild(who);
          meta.appendChild(dot);
          meta.appendChild(amt);
          meta.appendChild(checkIcon);

          const body = document.createElement('p');
          body.className = 'message-text';
          body.textContent = ev.displayMemo || 'Sent a verified Pi tip.';

          li.appendChild(meta);
          li.appendChild(body);
          els.recentMessages.appendChild(li);
        });
      }
    }
  }

  function renderAmountChips(snap) {
    if (!els.amountChips) return;
    const presets =
      (snap && snap.creator && Array.isArray(snap.creator.presetAmountsPi) && snap.creator.presetAmountsPi.length > 0
        ? snap.creator.presetAmountsPi
        : ['1.00', '5.00', '12.50', '50.00']);
    const key = presets.join(',');
    if (state.presetsKey !== key) {
      state.presetsKey = key;
      clearChildren(els.amountChips);
      const defaultPick = presets.includes('12.50') ? '12.50' : presets[Math.min(2, presets.length - 1)];
      if (!state.customOpen && !presets.includes(state.selectedAmount)) {
        state.selectedAmount = defaultPick;
      }
      presets.slice(0, 4).forEach((val) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'amount-chip';
        btn.setAttribute('role', 'radio');
        btn.dataset.amount = val;
        btn.textContent = formatChipLabel(val);
        btn.addEventListener('click', () => {
          state.customOpen = false;
          state.selectedAmount = val;
          if (els.customAmountWrap) els.customAmountWrap.hidden = true;
          if (els.otherAmountBtn) els.otherAmountBtn.setAttribute('aria-expanded', 'false');
          updateAmountUI();
        });
        els.amountChips.appendChild(btn);
      });
    }
    updateAmountUI();
  }

  function currentAmountRaw() {
    if (state.customOpen && els.customAmount) {
      return els.customAmount.value.trim();
    }
    return state.selectedAmount;
  }

  function updateAmountUI() {
    const raw = currentAmountRaw();
    const num = parseDecimalNumber(raw);
    const valid = Number.isFinite(num) && num > 0 && num <= 1_000_000;
    const formatted = valid ? formatDisplayAmount(raw) : '0.00';

    if (els.amountDisplay) {
      els.amountDisplay.textContent = formatted;
    }

    if (els.amountChips) {
      const chips = Array.from(els.amountChips.querySelectorAll('.amount-chip'));
      chips.forEach((chip) => {
        const active = !state.customOpen && chip.dataset.amount === state.selectedAmount;
        chip.setAttribute('aria-checked', active ? 'true' : 'false');
      });
    }

    if (els.tipCta) {
      els.tipCta.disabled = !valid;
      els.tipCta.textContent = valid ? `Tip ${formatted} Pi` : 'Enter an amount in Pi';
    }

    const snap = state.snapshot;
    const minAlert = Number((snap && snap.settings && snap.settings.minAlertPi) || 0.1);
    const dustMax = Number((snap && snap.settings && snap.settings.dustQuarantinePi) || 0.001);

    if (els.amountHint) {
      if (valid && num <= dustMax) {
        els.amountHint.textContent = `Tips of ${dustMax} Pi or less are quarantined as dust and will not be credited or shown.`;
        els.amountHint.className = 'hint hint-danger amount-hint';
        els.amountHint.hidden = false;
      } else if (valid && num < minAlert) {
        els.amountHint.textContent = `Below ${minAlert.toFixed(2)} Pi: credited to the creator, but will not pop up on stream.`;
        els.amountHint.className = 'hint hint-warn amount-hint';
        els.amountHint.hidden = false;
      } else {
        els.amountHint.hidden = true;
      }
    }
  }

  function updateMemoUI() {
    if (!els.memoInput) return;
    const clamped = memoLib.clampMemoToBytes(els.memoInput.value, memoLib.PI_MEMO_MAX_BYTES);
    if (clamped !== els.memoInput.value) {
      els.memoInput.value = clamped;
    }
    const bytes = memoLib.memoByteLength(clamped);
    if (els.memoCounter) {
      els.memoCounter.textContent = `${bytes}/${memoLib.PI_MEMO_MAX_BYTES} bytes`;
      els.memoCounter.classList.toggle('is-full', bytes >= memoLib.PI_MEMO_MAX_BYTES);
    }
  }

  function openPaySheet(intent) {
    state.currentIntent = intent;
    const snap = state.snapshot;
    const creatorName = currentCreatorName();
    const handle = snap && snap.creator && snap.creator.handle;

    if (els.payAmount) els.payAmount.textContent = `${intent.amountPi} Pi`;
    if (els.payTo) els.payTo.textContent = handle ? `to ${creatorName} (${handle})` : `to ${creatorName}`;
    if (els.payPreviewNote) els.payPreviewNote.hidden = !intent.simulated;
    if (els.payAddress) {
      els.payAddress.textContent = intent.shortTo || intent.to;
      els.payAddress.title = intent.to;
    }
    if (els.payWalletAmount) els.payWalletAmount.textContent = `${intent.walletAmount} Pi`;

    const hasMemo = Boolean(intent.memo);
    if (els.payMemoRow) els.payMemoRow.hidden = !hasMemo;
    if (els.payMemo) els.payMemo.textContent = intent.memo || '';
    if (els.payQrImg && intent.qrSvgUrl) {
      els.payQrImg.src = intent.qrSvgUrl;
    }
    if (els.payError) els.payError.hidden = true;

    if (els.payPrimaryBtn) {
      els.payPrimaryBtn.disabled = false;
      els.payPrimaryBtn.textContent = intent.simulated
        ? `Simulate ${intent.amountPi} Pi settlement (Preview)`
        : "I've sent it, check status";
    }

    if (els.paySheet) els.paySheet.hidden = false;
  }

  function closePaySheet() {
    if (els.paySheet) els.paySheet.hidden = true;
  }

  function openLookupSheet() {
    if (els.lookupError) els.lookupError.hidden = true;
    if (els.lookupInput) els.lookupInput.value = '';
    if (els.lookupSheet) els.lookupSheet.hidden = false;
    if (els.lookupInput) els.lookupInput.focus();
  }

  function closeLookupSheet() {
    if (els.lookupSheet) els.lookupSheet.hidden = true;
  }

  function stopPolling() {
    if (state.pollTimer) {
      clearTimeout(state.pollTimer);
      state.pollTimer = null;
    }
  }

  function showTipView() {
    stopPolling();
    state.activeTxHash = '';
    state.activeReceipt = null;
    state.watchContext = null;
    if (els.viewReceipt) els.viewReceipt.hidden = true;
    if (els.viewTip) els.viewTip.hidden = false;
    if (els.body) els.body.classList.remove('is-receipt');
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('tx')) {
        url.searchParams.delete('tx');
        window.history.replaceState({}, '', url.pathname + url.search);
      }
    } catch {}
  }

  function showReceiptView() {
    if (els.viewTip) els.viewTip.hidden = true;
    if (els.viewReceipt) els.viewReceipt.hidden = false;
    if (els.body) els.body.classList.add('is-receipt');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function setStepStatuses(steps) {
    if (!els.stepTracker) return;
    ['sent', 'found', 'shown'].forEach((key) => {
      const item = els.stepTracker.querySelector(`[data-step="${key}"]`);
      if (item) item.dataset.status = (steps && steps[key]) || 'pending';
    });
  }

  function reasonMeta(reason, receipt) {
    switch (reason) {
      case 'BELOW_ALERT_THRESHOLD':
        return {
          badge: 'Below alert minimum',
          badgeClass: 'badge badge-danger',
          sub: 'Credited to the creator, but below the stream popup minimum.',
        };
      case 'BACKFILLED_SILENT':
        return {
          badge: 'Silent catch-up',
          badgeClass: 'badge badge-neutral',
          sub: 'Credited while the stream was offline. Not replayed as a popup.',
        };
      case 'DUST_QUARANTINE':
        return {
          badge: 'Dust quarantined',
          badgeClass: 'badge badge-danger',
          sub: 'At or below the dust threshold, so it was quarantined off stream.',
        };
      case 'NO_PAYMENT_TO_CREATOR':
        return {
          badge: 'Wrong recipient',
          badgeClass: 'badge badge-danger',
          sub: 'This transaction did not pay this creator\'s Pi receive address.',
        };
      case 'FAILED_TX':
        return {
          badge: 'Failed transaction',
          badgeClass: 'badge badge-danger',
          sub: 'This transaction failed on Pi Mainnet.',
        };
      case 'CREATOR_NOT_CONFIGURED':
        return {
          badge: 'Creator not set',
          badgeClass: 'badge badge-neutral',
          sub: 'This creator has not set a live Pi receive address yet.',
        };
      case 'PREVIEW_SETTLING':
        return {
          badge: 'Preview settling',
          badgeClass: 'badge badge-pending',
          sub: 'Simulating Pi Mainnet confirmation. This page updates by itself.',
        };
      case 'HORIZON_UNAVAILABLE':
        return {
          badge: 'Horizon busy',
          badgeClass: 'badge badge-pending',
          sub: 'Pi Mainnet Horizon did not respond yet. Retrying automatically.',
        };
      default:
        if (receipt && receipt.state === 'verified') {
          return {
            badge: receipt.simulated ? 'Verified (Preview)' : 'Verified on Pi Mainnet',
            badgeClass: 'badge badge-verified',
            sub: receipt.memoFiltered
              ? 'Credited to the creator. Message was filtered by Broadcast Shield.'
              : 'Your tip is confirmed and queued for the live stream.',
          };
        }
        if (receipt && receipt.state === 'checking') {
          return {
            badge: 'Checking',
            badgeClass: 'badge badge-pending',
            sub: 'Waiting for Pi Mainnet Horizon. This page updates by itself.',
          };
        }
        return {
          badge: 'Not shown',
          badgeClass: 'badge badge-danger',
          sub: 'Found on Pi Mainnet, but not shown on the stream overlay.',
        };
    }
  }

  function renderReceipt(receipt) {
    state.activeReceipt = receipt;
    showReceiptView();
    const creatorName = currentCreatorName();
    const st = receipt.state || 'checking';
    const meta = reasonMeta(receipt.reason, receipt);

    if (els.receiptHero) els.receiptHero.dataset.state = st;
    if (els.receiptTitle) {
      if (st === 'verified') els.receiptTitle.textContent = `Tip sent to ${creatorName}`;
      else if (st === 'checking') els.receiptTitle.textContent = 'Checking Pi Mainnet';
      else els.receiptTitle.textContent = 'Not shown on stream';
    }
    if (els.receiptAmount) {
      els.receiptAmount.textContent = receipt.amountPi ? `${receipt.amountPi} Pi` : '-';
    }
    if (els.receiptReason) {
      if (st === 'not_shown' || receipt.memoFiltered) {
        els.receiptReason.textContent = receipt.memoFiltered && st === 'verified' ? 'Message filtered' : meta.badge;
        els.receiptReason.className = `${meta.badgeClass} receipt-reason`;
        els.receiptReason.hidden = false;
      } else {
        els.receiptReason.hidden = true;
      }
    }
    if (els.receiptSub) els.receiptSub.textContent = meta.sub;
    if (els.receiptSource) {
      els.receiptSource.textContent = receipt.simulated
        ? 'Simulated preview settlement (no real Pi moved)'
        : 'Read-only Pi Mainnet Horizon check';
    }

    setStepStatuses(receipt.steps);

    const hasDetails = Boolean(receipt.hash);
    if (els.receiptWatch) els.receiptWatch.hidden = hasDetails;
    if (els.receiptCard) els.receiptCard.hidden = !hasDetails;

    if (hasDetails) {
      if (els.receiptBadge) {
        els.receiptBadge.textContent = meta.badge;
        els.receiptBadge.className = meta.badgeClass;
      }
      const amtText = receipt.amountPi ? `${receipt.amountPi} Pi` : '-';
      if (els.rcAmount) els.rcAmount.textContent = amtText;
      if (els.rcReceives) {
        els.rcReceives.textContent = receipt.credited ? amtText : st === 'checking' ? amtText : '0.00 Pi';
      }
      if (els.rcFrom) els.rcFrom.textContent = receipt.senderHandle || receipt.shortFrom || '-';
      if (els.rcTo) els.rcTo.textContent = receipt.shortTo || '-';
      if (els.rcLedger) els.rcLedger.textContent = receipt.ledger ? `#${receipt.ledger}` : 'Pending';
      if (els.rcTx) {
        els.rcTx.textContent = shortenHash(receipt.hash);
        els.rcTx.title = receipt.hash;
      }
      if (els.rcMemo) els.rcMemo.textContent = receipt.memo || 'No message';
    }

    if (els.explorerLink) {
      if (receipt.explorerUrl && !receipt.simulated) {
        els.explorerLink.href = receipt.explorerUrl;
        els.explorerLink.hidden = false;
      } else {
        els.explorerLink.hidden = true;
      }
    }
  }

  function renderLiveWatchReceipt(intent) {
    state.watchContext = {
      amountPi: intent.amountPi,
      memo: intent.memo || '',
      startedAtMs: Date.now(),
    };
    state.activeTxHash = '';
    showReceiptView();

    if (els.receiptHero) els.receiptHero.dataset.state = 'checking';
    if (els.receiptTitle) els.receiptTitle.textContent = 'Checking Pi Mainnet';
    if (els.receiptAmount) els.receiptAmount.textContent = `${intent.amountPi} Pi`;
    if (els.receiptReason) els.receiptReason.hidden = true;
    if (els.receiptSub) els.receiptSub.textContent = 'Waiting for your Pi Wallet transfer. This page updates by itself.';
    if (els.receiptSource) els.receiptSource.textContent = 'Read-only Pi Mainnet Horizon watch';

    setStepStatuses({ sent: 'done', found: 'pending', shown: 'pending' });

    if (els.receiptWatch) els.receiptWatch.hidden = false;
    if (els.receiptCard) els.receiptCard.hidden = true;
    if (els.explorerLink) els.explorerLink.hidden = true;
    if (els.watchAmount) els.watchAmount.textContent = `${intent.amountPi} Pi`;
    if (els.watchMemoWrap) els.watchMemoWrap.hidden = !intent.memo;
    if (els.watchMemo) els.watchMemo.textContent = intent.memo || '';
    if (els.watchError) els.watchError.hidden = true;
  }

  async function fetchAndRenderTx(hash, modeOverride) {
    const clean = String(hash || '').trim().toLowerCase();
    if (!TX_HASH_RE.test(clean)) {
      throw new Error('Enter a 64-character hexadecimal Pi transaction hash.');
    }
    const mode = modeOverride || state.mode;
    state.activeTxHash = clean;
    stopPolling();

    const res = await fetch(`/api/tx/${encodeURIComponent(clean)}?mode=${encodeURIComponent(mode)}`, {
      credentials: 'same-origin',
    });
    const data = await res.json().catch(() => ({ ok: false, error: 'Invalid response.' }));
    if (!res.ok) {
      throw new Error(data.error || `Transaction lookup failed (${res.status})`);
    }

    renderReceipt(data);

    if (data.state === 'checking') {
      state.pollTimer = setTimeout(() => {
        if (state.activeTxHash === clean) {
          fetchAndRenderTx(clean, mode).catch(() => {});
        }
      }, RECEIPT_POLL_MS);
    } else if (state.mode === 'sim') {
      fetch(`/api/state?mode=sim`, { credentials: 'same-origin' })
        .then((r) => (r.ok ? r.json() : null))
        .then((snap) => {
          if (snap) applySnapshot(snap);
        })
        .catch(() => {});
    }
  }

  function applySnapshot(snap) {
    if (!snap) return;
    state.snapshot = snap;
    renderCreatorHeader(snap);
    renderSupportersAndMessages(snap);
    renderAmountChips(snap);

    // If watching live incoming tip without a hash yet, check recentEvents for a match.
    if (state.watchContext && !state.activeTxHash && Array.isArray(snap.recentEvents)) {
      const hit = snap.recentEvents.find((ev) => {
        if (ev.amountPi !== state.watchContext.amountPi) return false;
        const evTime = Date.parse(ev.createdAt || '');
        if (Number.isFinite(evTime) && evTime < state.watchContext.startedAtMs - 60_000) return false;
        if (state.watchContext.memo && ev.displayMemo && ev.displayMemo !== state.watchContext.memo && !ev.memoFiltered) {
          return false;
        }
        return true;
      });
      if (hit && hit.txHash) {
        state.watchContext = null;
        fetchAndRenderTx(hit.txHash, snap.mode).catch(() => {});
      }
    }
  }

  function connectStream(mode) {
    if (state.es && typeof state.es.close === 'function') {
      state.es.close();
      state.es = null;
    }
    const es = new EventSource(`/api/overlay/stream?mode=${encodeURIComponent(mode)}`);
    state.es = es;
    es.addEventListener('snapshot', (ev) => {
      try {
        applySnapshot(JSON.parse(ev.data));
      } catch {}
    });
    es.addEventListener('panic', (ev) => {
      try {
        const p = JSON.parse(ev.data);
        if (state.snapshot && state.snapshot.queue) {
          state.snapshot.queue.panicHidden = Boolean(p.panicHidden);
          renderCreatorHeader(state.snapshot);
        }
      } catch {}
    });
  }

  function bindEvents() {
    if (els.otherAmountBtn) {
      els.otherAmountBtn.addEventListener('click', () => {
        state.customOpen = !state.customOpen;
        if (els.customAmountWrap) els.customAmountWrap.hidden = !state.customOpen;
        els.otherAmountBtn.setAttribute('aria-expanded', state.customOpen ? 'true' : 'false');
        if (state.customOpen && els.customAmount) {
          if (!els.customAmount.value) els.customAmount.value = state.selectedAmount;
          els.customAmount.focus();
          els.customAmount.select();
        }
        updateAmountUI();
      });
    }

    if (els.customAmount) {
      els.customAmount.addEventListener('input', () => {
        const sanitized = els.customAmount.value.replace(/[^0-9.]/g, '');
        const parts = sanitized.split('.');
        const clean = parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : sanitized;
        if (clean !== els.customAmount.value) els.customAmount.value = clean;
        updateAmountUI();
      });
    }

    if (els.memoInput) {
      els.memoInput.addEventListener('input', updateMemoUI);
    }

    if (els.qrToggleBtn) {
      els.qrToggleBtn.addEventListener('click', () => {
        const open = els.qrPanel ? els.qrPanel.hidden : false;
        if (els.qrPanel) els.qrPanel.hidden = !open;
        els.qrToggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    }

    if (els.checkStatusBtn) {
      els.checkStatusBtn.addEventListener('click', openLookupSheet);
    }

    if (els.tipForm) {
      els.tipForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (els.tipError) els.tipError.hidden = true;
        const amountPi = currentAmountRaw();
        const memo = els.memoInput ? memoLib.clampMemoToBytes(els.memoInput.value, memoLib.PI_MEMO_MAX_BYTES).trim() : '';
        try {
          const intent = await apiPost('/api/tip/intent', {
            mode: state.mode,
            amountPi,
            memo,
          });
          openPaySheet(intent);
        } catch (err) {
          if (els.tipError) {
            els.tipError.textContent = err.message;
            els.tipError.hidden = false;
          }
        }
      });
    }

    if (els.copyAddressBtn) {
      els.copyAddressBtn.addEventListener('click', () => {
        if (state.currentIntent) {
          flashCopyButton(els.copyAddressBtn, state.currentIntent.to, 'Creator address copied.');
        }
      });
    }

    if (els.copyAmountBtn) {
      els.copyAmountBtn.addEventListener('click', () => {
        if (state.currentIntent) {
          flashCopyButton(els.copyAmountBtn, state.currentIntent.walletAmount, 'Amount copied.');
        }
      });
    }

    if (els.copyMemoBtn) {
      els.copyMemoBtn.addEventListener('click', () => {
        if (state.currentIntent && state.currentIntent.memo) {
          flashCopyButton(els.copyMemoBtn, state.currentIntent.memo, 'Memo copied.');
        }
      });
    }

    if (els.payCancelBtn) {
      els.payCancelBtn.addEventListener('click', closePaySheet);
    }

    if (els.paySheet) {
      els.paySheet.addEventListener('click', (ev) => {
        if (ev.target === els.paySheet) closePaySheet();
      });
    }

    if (els.payPrimaryBtn) {
      els.payPrimaryBtn.addEventListener('click', async () => {
        const intent = state.currentIntent;
        if (!intent) return;
        if (els.payError) els.payError.hidden = true;

        if (!intent.simulated) {
          closePaySheet();
          renderLiveWatchReceipt(intent);
          return;
        }

        els.payPrimaryBtn.disabled = true;
        try {
          const sim = await apiPost('/api/sim/tip', {
            amountPi: intent.walletAmount,
            memo: intent.memo,
          });
          closePaySheet();
          await fetchAndRenderTx(sim.txHash, 'sim');
        } catch (err) {
          els.payPrimaryBtn.disabled = false;
          if (els.payError) {
            els.payError.textContent = err.message;
            els.payError.hidden = false;
          }
        }
      });
    }

    if (els.lookupCancelBtn) {
      els.lookupCancelBtn.addEventListener('click', closeLookupSheet);
    }

    if (els.lookupSheet) {
      els.lookupSheet.addEventListener('click', (ev) => {
        if (ev.target === els.lookupSheet) closeLookupSheet();
      });
    }

    if (els.lookupForm) {
      els.lookupForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (els.lookupError) els.lookupError.hidden = true;
        const hash = els.lookupInput ? els.lookupInput.value.trim().toLowerCase() : '';
        try {
          await fetchAndRenderTx(hash, state.mode);
          closeLookupSheet();
        } catch (err) {
          if (els.lookupError) {
            els.lookupError.textContent = err.message;
            els.lookupError.hidden = false;
          }
        }
      });
    }

    if (els.watchHashForm) {
      els.watchHashForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (els.watchError) els.watchError.hidden = true;
        const hash = els.watchHashInput ? els.watchHashInput.value.trim().toLowerCase() : '';
        try {
          await fetchAndRenderTx(hash, state.mode);
        } catch (err) {
          if (els.watchError) {
            els.watchError.textContent = err.message;
            els.watchError.hidden = false;
          }
        }
      });
    }

    if (els.rcCopyTx) {
      els.rcCopyTx.addEventListener('click', () => {
        if (state.activeReceipt && state.activeReceipt.hash) {
          flashCopyButton(els.rcCopyTx, state.activeReceipt.hash, 'Transaction hash copied.');
        }
      });
    }

    if (els.receiptBackBtn) els.receiptBackBtn.addEventListener('click', showTipView);
    if (els.receiptDoneBtn) els.receiptDoneBtn.addEventListener('click', showTipView);

    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        if (els.paySheet && !els.paySheet.hidden) closePaySheet();
        if (els.lookupSheet && !els.lookupSheet.hidden) closeLookupSheet();
      }
    });
  }

  async function init() {
    bindEvents();
    updateMemoUI();

    const params = new URLSearchParams(window.location.search);
    const liveSnap = await fetch('/api/state?mode=live', { credentials: 'same-origin' }).then((r) => r.json());
    const useSim =
      params.get('mode') === 'sim' ||
      (liveSnap && liveSnap.previewMode !== false && !liveSnap.activeAddress);

    if (useSim && liveSnap && liveSnap.previewMode !== false) {
      state.mode = 'sim';
      const boot = await apiPost('/api/sim/bootstrap', {}).catch(() => null);
      const simSnap =
        (boot && boot.state) ||
        (await fetch('/api/state?mode=sim', { credentials: 'same-origin' }).then((r) => r.json()));
      applySnapshot(simSnap);
    } else {
      state.mode = 'live';
      applySnapshot(liveSnap);
    }

    connectStream(state.mode);

    const txParam = (params.get('tx') || '').trim().toLowerCase();
    if (txParam && TX_HASH_RE.test(txParam)) {
      fetchAndRenderTx(txParam, state.mode).catch(() => {});
    }
  }

  init().catch(() => {});
})();
