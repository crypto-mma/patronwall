/**
 * PatronWall v4 Creator Dashboard Controller (Pi Violet Clean).
 * 100% textContent and safe DOM creation APIs (ZERO unsafe DOM sinks, ZERO external CDNs).
 */
(function () {
  'use strict';

  const AUTO_STREAM_INTERVAL_MS = 5200;

  const state = {
    activeMode: 'sim', // 'sim' (Simulated Studio on preview) | 'live' (Live Mainnet)
    activeView: 'home', // 'home' | 'tips' | 'overlay' | 'shield' | 'settings'
    historyFilter: 'all', // 'all' | 'verified' | 'silent' | 'filtered'
    stageBg: 'dark',
    autoStream: true,
    autoStreamTimer: null,
    autoStreamInFlight: false,
    liveSnapshot: null,
    simSnapshot: null,
    firehoseSnapshot: null,
    activeEs: null,
    renderedQrKey: '',
    settingsHydrated: false,
  };

  const els = {
    navTabs: Array.from(document.querySelectorAll('[data-view]')),
    brandLink: document.getElementById('brand-home-link'),
    viewHome: document.getElementById('view-home'),
    viewTips: document.getElementById('view-tips'),
    viewOverlay: document.getElementById('view-overlay'),
    viewShield: document.getElementById('view-shield'),
    viewSettings: document.getElementById('view-settings'),

    degradedBanner: document.getElementById('degraded-banner'),
    degradedDetail: document.getElementById('degraded-detail'),

    openSettingsBtn: document.getElementById('open-settings-btn'),
    onAirBtnLabel: document.getElementById('on-air-btn-label'),
    onAirLabel: document.getElementById('on-air-label'),
    panicHideBtn: document.getElementById('panic-hide-btn'),
    panicHideLabel: document.getElementById('panic-hide-label'),
    panicVeil: document.getElementById('panic-veil'),

    // Home KPIs & Settlement history
    homeRaisedVal: document.getElementById('home-raised-val'),
    homeRaisedSub: document.getElementById('home-raised-sub'),
    homeGoalLabel: document.getElementById('home-goal-label'),
    homeGoalPct: document.getElementById('home-goal-pct'),
    homeGoalFill: document.getElementById('home-goal-fill'),
    homeSupportersVal: document.getElementById('home-supporters-val'),
    homeSupportersSub: document.getElementById('home-supporters-sub'),
    homeStreakBadge: document.getElementById('home-streak-badge'),
    homeShieldVal: document.getElementById('home-shield-val'),
    homeShieldSub: document.getElementById('home-shield-sub'),
    gotoSafetyBtn: document.getElementById('goto-safety-btn'),
    gotoStreakBtn: document.getElementById('goto-streak-btn'),
    openOverlayTabBtn: document.getElementById('open-overlay-tab-btn'),
    mobileSeeAllBtn: document.getElementById('mobile-see-all-btn'),

    filterChips: Array.from(document.querySelectorAll('[data-history-filter]')),
    settlementTbody: document.getElementById('settlement-tbody'),
    mobileRecentList: document.getElementById('mobile-recent-list'),
    settlementCount: document.getElementById('settlement-count'),
    homeExportHtmlLink: document.getElementById('home-export-html-link'),

    // Home Add to OBS & Alert Queue
    miniObsAmount: document.getElementById('mini-obs-amount'),
    miniObsSender: document.getElementById('mini-obs-sender'),
    homeObsUrlText: document.getElementById('home-obs-url-text'),
    homeTestAlertBtn: document.getElementById('home-test-alert-btn'),
    homeQueueMeta: document.getElementById('home-queue-meta'),
    homeQueueNow: document.getElementById('home-queue-now'),
    homeQueueProgress: document.getElementById('home-queue-progress'),
    homeBtnSkip: document.getElementById('home-btn-skip'),
    homeBtnReplay: document.getElementById('home-btn-replay'),
    homeBtnPause: document.getElementById('home-btn-pause'),
    homeBtnPauseLabel: document.getElementById('home-btn-pause-label'),

    // Overlay stage controls
    obsMonitor: document.getElementById('obs-monitor'),
    liveCanvas: document.getElementById('live-canvas'),
    liveFeedChip: document.getElementById('live-feed-chip'),
    obsSourceFrame: document.getElementById('obs-source-frame'),
    shieldDrill: document.getElementById('shield-drill'),
    drillButtons: Array.from(document.querySelectorAll('[data-drill-scenario]')),
    drillResult: document.getElementById('shield-drill-result'),
    bgButtons: Array.from(document.querySelectorAll('[data-stage-bg]')),
    obsRouteSelect: document.getElementById('obs-route-select'),
    copyObsBtn: document.getElementById('copy-obs-btn'),
    copyObsLabel: document.getElementById('copy-obs-label'),
    testTipBtn: document.getElementById('test-tip-btn'),
    copyRouteButtons: Array.from(document.querySelectorAll('[data-copy-route]')),

    iframeGoal: document.getElementById('stage-iframe-goal'),
    iframeAlerts: document.getElementById('stage-iframe-alerts'),
    iframeTicker: document.getElementById('stage-iframe-ticker'),

    queueMeta: document.getElementById('queue-meta'),
    queueNowPlaying: document.getElementById('queue-now-playing'),
    queueProgress: document.getElementById('queue-progress'),
    btnSkip: document.getElementById('btn-skip'),
    btnReplay: document.getElementById('btn-replay'),
    btnPause: document.getElementById('btn-pause'),
    btnPauseLabel: document.getElementById('btn-pause-label'),

    modeLiveBtn: document.getElementById('mode-live-btn'),
    modeSimBtn: document.getElementById('mode-sim-btn'),
    autostreamToggleBtn: document.getElementById('autostream-toggle-btn'),
    liveStreamStatus: document.getElementById('live-stream-status'),
    firehoseToggleBtn: document.getElementById('firehose-toggle-btn'),
    firehoseToggleLabel: document.getElementById('firehose-toggle-label'),
    fhScanned: document.getElementById('fh-scanned'),
    fhScannedLabel: document.getElementById('fh-scanned-label'),
    fhBlocked: document.getElementById('fh-blocked'),
    firehoseFeed: document.getElementById('firehose-feed'),

    // Shield Telemetry full tab
    scenarioGrid: document.getElementById('scenario-grid'),
    simResetBtn: document.getElementById('sim-reset-btn'),
    simFeedback: document.getElementById('sim-feedback'),
    kpiDust: document.getElementById('kpi-dust'),
    kpiPhishing: document.getElementById('kpi-phishing'),
    kpiXss: document.getElementById('kpi-xss'),
    kpiDupes: document.getElementById('kpi-dupes'),
    shieldScopeTag: document.getElementById('shield-scope-tag'),
    quarantineFeed: document.getElementById('quarantine-feed'),

    // Verified benchmark card (bench/results.json)
    benchMeasuredAt: document.getElementById('bench-measured-at'),
    benchLatency: document.getElementById('bench-latency'),
    benchExposure: document.getElementById('bench-exposure'),
    benchStroops: document.getElementById('bench-stroops'),
    benchCensus: document.getElementById('bench-census'),
    benchTests: document.getElementById('bench-tests'),

    // Tips / Streak Wall tab
    wallSummaryPill: document.getElementById('wall-summary-pill'),
    supporterList: document.getElementById('supporter-list'),

    // Settings & QR Export tab
    exportQrBox: document.getElementById('export-qr-box'),
    receiveQrImg: document.getElementById('receive-qr-img'),
    qrScopeLabel: document.getElementById('qr-scope-label'),
    receiveAddressText: document.getElementById('receive-address-text'),
    copyAddrBtn: document.getElementById('copy-addr-btn'),
    copyAddrLabel: document.getElementById('copy-addr-label'),
    exportHtmlLink: document.getElementById('export-html-link'),
    exportSvgLink: document.getElementById('export-svg-link'),

    settingsForm: document.getElementById('settings-form'),
    settingsError: document.getElementById('settings-error'),
    settingsSuccess: document.getElementById('settings-success'),
    inCreator: document.getElementById('input-creator-address'),
    inCreatorName: document.getElementById('input-creator-name'),
    inCreatorHandle: document.getElementById('input-creator-handle'),
    inCreatorBio: document.getElementById('input-creator-bio'),
    inTitle: document.getElementById('input-campaign-title'),
    inPresets: document.getElementById('input-preset-amounts'),
    inGoal: document.getElementById('input-goal-target'),
    inMinAlert: document.getElementById('input-min-alert'),
    inDust: document.getElementById('input-dust'),
    inDuration: document.getElementById('input-duration'),
    inBanned: document.getElementById('input-banned-words'),
  };

  function currentMode() {
    return state.activeMode === 'sim' ? 'sim' : 'live';
  }

  function currentSnapshot() {
    return currentMode() === 'sim' ? state.simSnapshot : state.liveSnapshot;
  }

  function clearChildren(node) {
    while (node && node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function formatStroopsText(stroopsStr) {
    try {
      const val = BigInt(stroopsStr || '0');
      const whole = val / 10_000_000n;
      const frac = (val % 10_000_000n).toString().padStart(7, '0');
      if (val > 0n && val < 100_000n) return `${whole}.${frac}`;
      const trimmed = frac.replace(/0+$/, '');
      return `${whole}.${trimmed.length < 2 ? trimmed.padEnd(2, '0') : trimmed}`;
    } catch {
      return '0.00';
    }
  }

  function formatShortTime(isoStr) {
    if (!isoStr) return '--:--';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '--:--';
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  function shortenHash(hash) {
    const h = String(hash || '');
    if (h.length <= 12) return h || '-';
    return `${h.slice(0, 6)}...${h.slice(-4)}`;
  }

  function initialLetter(label) {
    const clean = String(label || '').replace(/^@/, '').trim();
    return clean ? Array.from(clean)[0].toUpperCase() : 'P';
  }

  function createVerifiedSvg() {
    if (typeof document.createElementNS !== 'function') return document.createElement('span');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.4');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('class', 'verified-tick');
    svg.setAttribute('aria-hidden', 'true');
    const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    c.setAttribute('cx', '12');
    c.setAttribute('cy', '12');
    c.setAttribute('r', '9');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    p.setAttribute('points', '8.5 12.5 11 15 15.5 9.5');
    svg.appendChild(c);
    svg.appendChild(p);
    return svg;
  }

  async function apiPost(url, payload) {
    const res = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    const data = await res.json().catch(() => ({ ok: false, error: 'Invalid server response' }));
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  function copyText(text, labelEl, defaultText, copiedText) {
    const fallbackCopy = () => {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch {}
      document.body.removeChild(ta);
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }

    if (labelEl) {
      labelEl.textContent = copiedText;
      setTimeout(() => {
        labelEl.textContent = defaultText;
      }, 1500);
    }
  }

  function switchView(viewId) {
    const valid = ['home', 'tips', 'overlay', 'shield', 'settings'];
    state.activeView = valid.includes(viewId) ? viewId : 'home';

    const viewMap = {
      home: els.viewHome,
      tips: els.viewTips,
      overlay: els.viewOverlay,
      shield: els.viewShield,
      settings: els.viewSettings,
    };

    Object.entries(viewMap).forEach(([key, panel]) => {
      if (panel) panel.hidden = key !== state.activeView;
    });

    els.navTabs.forEach((tab) => {
      const active = tab.dataset.view === state.activeView;
      tab.classList.toggle('is-active', active);
      if (tab.getAttribute && tab.getAttribute('role') === 'tab') {
        tab.setAttribute('aria-selected', active ? 'true' : 'false');
      } else {
        tab.setAttribute('aria-current', active ? 'page' : 'false');
      }
    });

    if (state.activeView === 'settings') {
      hydrateSettingsForm();
    }
  }

  function renderHomeKpis(snap) {
    if (!snap) return;
    const wall = snap.wall || {};
    const goal = snap.goal || {};
    const shield = snap.shield || {};
    const supporters = Array.isArray(wall.supporters) ? wall.supporters : [];
    const activeCount = Number(wall.active30dSupporters || 0);
    const goldStreaks = supporters.filter((s) => s.tier === 'GOLD' || Number(s.streakCount || 0) >= 2).length;
    const dustCount = Number(shield.dustQuarantined || 0);
    const phishCount = Number(shield.phishingUrlBlocked || 0);
    const pct = Math.min(100, Math.max(0, Number(goal.clampedPercent || 0)));

    if (els.homeRaisedVal) els.homeRaisedVal.textContent = `${wall.totalRolling30dPi || '0.00'} Pi`;
    if (els.homeRaisedSub) {
      els.homeRaisedSub.textContent = `${activeCount} supporter${activeCount === 1 ? '' : 's'} · 0% platform fee`;
    }
    if (els.homeGoalLabel) {
      els.homeGoalLabel.textContent = `${goal.currentPi || '0.00'} / ${goal.targetPi || '0.00'} Pi goal`;
    }
    if (els.homeGoalPct) els.homeGoalPct.textContent = `${Math.round(pct)}%`;
    if (els.homeGoalFill) els.homeGoalFill.style.width = `${pct}%`;

    if (els.homeSupportersVal) els.homeSupportersVal.textContent = String(activeCount);
    if (els.homeSupportersSub) {
      els.homeSupportersSub.textContent =
        goldStreaks > 0 ? `${goldStreaks} active renewal streak${goldStreaks === 1 ? '' : 's'}` : '30-day rolling supporters';
    }
    if (els.homeStreakBadge) {
      els.homeStreakBadge.textContent = goldStreaks > 0 ? 'Active streak' : 'View streak wall';
    }

    if (els.homeShieldVal) els.homeShieldVal.textContent = String(dustCount + phishCount);
    if (els.homeShieldSub) els.homeShieldSub.textContent = `${dustCount} dust · ${phishCount} phishing links`;

    if (els.homeExportHtmlLink) {
      els.homeExportHtmlLink.href = `/api/export/supporters.html?mode=${encodeURIComponent(snap.mode)}&download=1`;
    }
    if (els.homeObsUrlText) {
      els.homeObsUrlText.textContent = snap.mode === 'sim' ? '/overlay/alerts?mode=sim' : '/overlay/alerts';
    }
  }

  function classifySettlement(ev) {
    if (ev.status === 'quarantined_spam' || ev.alertState === 'QUARANTINED_SPAM') {
      return { bucket: 'filtered', label: 'Dust quarantined', cls: 'badge badge-danger' };
    }
    if (ev.memoFiltered) {
      return { bucket: 'filtered', label: 'Memo filtered', cls: 'badge badge-pending' };
    }
    if (ev.alertState === 'BACKFILLED_SILENT') {
      return { bucket: 'silent', label: 'Silent backfill', cls: 'badge badge-neutral' };
    }
    if (ev.alertState === 'BELOW_ALERT_THRESHOLD') {
      return { bucket: 'silent', label: 'Below min', cls: 'badge badge-neutral' };
    }
    return { bucket: 'verified', label: 'Verified', cls: 'badge badge-verified' };
  }

  function renderSettlementHistory(snap) {
    if (!snap) return;
    const allEvents = Array.isArray(snap.recentEvents) ? snap.recentEvents : [];
    const filtered = allEvents.filter((ev) => {
      if (state.historyFilter === 'all') return true;
      return classifySettlement(ev).bucket === state.historyFilter;
    });

    if (els.settlementCount) {
      els.settlementCount.textContent = `Showing ${filtered.length} recent settlement${filtered.length === 1 ? '' : 's'}`;
    }

    if (els.settlementTbody) {
      clearChildren(els.settlementTbody);
      if (filtered.length === 0) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 6;
        td.className = 'empty-cell';
        td.textContent = 'No matching settlements in this scope yet.';
        tr.appendChild(td);
        els.settlementTbody.appendChild(tr);
      } else {
        filtered.slice(0, 6).forEach((ev) => {
          const info = classifySettlement(ev);
          const tr = document.createElement('tr');

          const tdTime = document.createElement('td');
          tdTime.className = 'cell-time num';
          tdTime.textContent = formatShortTime(ev.createdAt);

          const tdSup = document.createElement('td');
          tdSup.className = 'cell-supporter';
          tdSup.textContent = ev.senderHandle || ev.shortFrom || '-';

          const tdAmt = document.createElement('td');
          tdAmt.className = 'cell-amount num';
          tdAmt.textContent = `${ev.amountPi} Pi`;

          const tdMsg = document.createElement('td');
          tdMsg.className = ev.memoFiltered ? 'cell-message is-filtered' : 'cell-message';
          tdMsg.textContent = ev.displayMemo || 'No message';

          const tdTx = document.createElement('td');
          tdTx.className = 'cell-tx mono';
          const txLink = document.createElement('a');
          txLink.className = 'tx-link';
          txLink.href = `/?tx=${encodeURIComponent(ev.txHash)}&mode=${encodeURIComponent(snap.mode)}`;
          txLink.textContent = shortenHash(ev.txHash);
          txLink.title = ev.txHash;
          tdTx.appendChild(txLink);

          const tdStatus = document.createElement('td');
          tdStatus.className = 'col-status';
          const badge = document.createElement('span');
          badge.className = info.cls;
          badge.textContent = info.label;
          tdStatus.appendChild(badge);

          tr.appendChild(tdTime);
          tr.appendChild(tdSup);
          tr.appendChild(tdAmt);
          tr.appendChild(tdMsg);
          tr.appendChild(tdTx);
          tr.appendChild(tdStatus);
          els.settlementTbody.appendChild(tr);
        });
      }
    }

    // Mobile recent tips list (4 rows)
    if (els.mobileRecentList) {
      clearChildren(els.mobileRecentList);
      const mobileRows = allEvents.filter((ev) => ev.status === 'verified').slice(0, 4);
      if (mobileRows.length === 0) {
        const li = document.createElement('li');
        li.className = 'empty-note';
        li.textContent = 'No verified tips recorded yet.';
        els.mobileRecentList.appendChild(li);
      } else {
        mobileRows.forEach((ev) => {
          const li = document.createElement('li');
          li.className = 'mobile-recent-row';

          const label = ev.senderHandle || ev.shortFrom || 'Supporter';
          const av = document.createElement('span');
          av.className = 'avatar';
          av.setAttribute('aria-hidden', 'true');
          av.textContent = initialLetter(label);

          const main = document.createElement('div');
          main.className = 'mobile-recent-main';

          const top = document.createElement('div');
          top.className = 'mobile-recent-top';
          const nameSpan = document.createElement('span');
          nameSpan.textContent = label;
          top.appendChild(nameSpan);
          top.appendChild(createVerifiedSvg());

          const msg = document.createElement('p');
          msg.className = 'mobile-recent-msg';
          msg.textContent = ev.displayMemo || 'Verified Pi tip';

          main.appendChild(top);
          main.appendChild(msg);

          const amt = document.createElement('span');
          amt.className = 'mobile-recent-amt num';
          amt.textContent = `${ev.amountPi} Pi`;

          li.appendChild(av);
          li.appendChild(main);
          li.appendChild(amt);
          els.mobileRecentList.appendChild(li);
        });
      }
    }
  }

  function renderModeAndStatus(snap) {
    const isSim = currentMode() === 'sim';
    const h = snap?.horizon || { status: 'IDLE' };
    const fh = snap?.firehose || state.firehoseSnapshot;
    const isDegraded = !isSim && (h.status === 'DEGRADED' || (fh && fh.status === 'DEGRADED'));

    if (els.degradedBanner) {
      els.degradedBanner.hidden = !isDegraded;
      if (isDegraded) {
        const errSource = h.status === 'DEGRADED' ? h : fh;
        els.degradedDetail.textContent =
          `${errSource.lastError || 'Stream disconnected'} · auto-reconnecting with cursor catch-up`;
      }
    }

    if (els.modeLiveBtn) {
      els.modeLiveBtn.classList.toggle('is-active', !isSim);
      els.modeLiveBtn.setAttribute('aria-pressed', !isSim ? 'true' : 'false');
    }
    if (els.modeSimBtn) {
      els.modeSimBtn.classList.toggle('is-active', isSim);
      els.modeSimBtn.setAttribute('aria-pressed', isSim ? 'true' : 'false');
    }
    if (els.autostreamToggleBtn) {
      els.autostreamToggleBtn.hidden = !isSim;
    }

    const fhActive = Boolean(fh && (fh.status === 'LIVE' || fh.status === 'CONNECTING' || fh.status === 'DEGRADED'));
    if (els.liveStreamStatus && !fhActive) {
      els.liveStreamStatus.textContent = 'Read-Only Horizon SSE · 0% Fee';
    }

    if (!fhActive) {
      const shield = snap?.shield || {};
      const recentCount = Array.isArray(snap?.recentEvents) ? snap.recentEvents.length : 0;
      const blockedCount = Number(shield.dustQuarantined || 0) + Number(shield.phishingUrlBlocked || 0);
      if (els.fhScanned) els.fhScanned.textContent = String(recentCount + Number(shield.dustQuarantined || 0));
      if (els.fhScannedLabel) {
        els.fhScannedLabel.textContent = isSim ? 'Session Scanned' : 'Mainnet Scanned';
      }
      if (els.fhBlocked) els.fhBlocked.textContent = String(blockedCount);
    }
  }

  function renderQueue(queueState) {
    const q = queueState || {
      current: null,
      queuedCount: 0,
      paused: false,
      panicHidden: false,
      durationMs: 5000,
      elapsedMs: 0,
    };

    const durSec = (Number(q.durationMs || 5000) / 1000).toFixed(1);
    const paused = Boolean(q.paused);
    const hidden = Boolean(q.panicHidden);
    const activeCount = q.current ? 1 : 0;

    let metaText;
    if (hidden) metaText = `Hidden · ${durSec}s`;
    else if (paused) metaText = `Paused · ${durSec}s`;
    else if (q.queuedCount > 0) metaText = `${activeCount} active (+${q.queuedCount}) · ${durSec}s`;
    else metaText = `${activeCount} active · ${durSec}s`;

    if (els.queueMeta) els.queueMeta.textContent = metaText;
    if (els.homeQueueMeta) els.homeQueueMeta.textContent = metaText;

    let nowText;
    let pctWidth;
    if (q.current) {
      const who = q.current.senderHandle || q.current.shortFrom || 'Supporter';
      nowText = `On air: ${who} · +${q.current.amountPi} Pi`;
      const pct = Math.min(100, Math.round(((q.elapsedMs || 0) / (q.durationMs || 5000)) * 100));
      pctWidth = `${Math.max(22, pct)}%`;
      if (els.miniObsAmount) els.miniObsAmount.textContent = `+${q.current.amountPi} Pi`;
      if (els.miniObsSender) els.miniObsSender.textContent = who;
    } else if (currentMode() === 'sim') {
      nowText = 'Ready · Next verified tip incoming';
      pctWidth = '18%';
    } else {
      nowText = 'Listening for incoming Mainnet tips';
      pctWidth = '8%';
      if (els.miniObsAmount) els.miniObsAmount.textContent = 'Listening';
      if (els.miniObsSender) els.miniObsSender.textContent = 'Pi Mainnet Horizon';
    }

    if (els.queueNowPlaying) els.queueNowPlaying.textContent = nowText;
    if (els.homeQueueNow) els.homeQueueNow.textContent = nowText;
    if (els.queueProgress) els.queueProgress.style.width = pctWidth;
    if (els.homeQueueProgress) els.homeQueueProgress.style.width = pctWidth;

    const pauseLabel = paused ? 'Resume' : 'Pause';
    if (els.btnPauseLabel) els.btnPauseLabel.textContent = pauseLabel;
    if (els.homeBtnPauseLabel) els.homeBtnPauseLabel.textContent = pauseLabel;

    if (els.panicVeil) els.panicVeil.hidden = !hidden;
    if (els.panicHideBtn) {
      els.panicHideBtn.classList.toggle('is-active', hidden);
      els.panicHideBtn.setAttribute('aria-pressed', hidden ? 'true' : 'false');
    }
    if (els.panicHideLabel) {
      els.panicHideLabel.textContent = hidden ? 'Restore Overlays' : 'Panic Hide';
    }
    renderOnAirState(!hidden);
  }

  // Header chip and action share one on-air state:
  // overlays visible = ON AIR + "On Air Active"; Panic Hide engaged = STANDBY + "Go On Air".
  function renderOnAirState(onAir) {
    const flag = onAir ? 'true' : 'false';
    if (els.onAirLabel) {
      els.onAirLabel.textContent = onAir ? 'ON AIR' : 'STANDBY';
    }
    if (els.openSettingsBtn) {
      els.openSettingsBtn.dataset.onAir = flag;
      els.openSettingsBtn.classList.toggle('is-standby', !onAir);
      els.openSettingsBtn.setAttribute('aria-pressed', flag);
      els.openSettingsBtn.title = onAir ? 'Live: open Stream Settings' : 'Standby: restore overlays and go on air';
    }
    if (els.onAirBtnLabel) {
      els.onAirBtnLabel.textContent = onAir ? 'On Air Active' : 'Go On Air';
    }
  }

  function handleOnAirButton() {
    if (els.openSettingsBtn && els.openSettingsBtn.dataset.onAir === 'false') {
      queueAction('panic_off');
      return;
    }
    switchView('settings');
  }

  function renderFirehose(fh) {
    if (!fh) return;
    state.firehoseSnapshot = fh;

    const active = fh.status === 'LIVE' || fh.status === 'CONNECTING' || fh.status === 'DEGRADED';
    if (els.firehoseToggleLabel) {
      els.firehoseToggleLabel.textContent = active ? 'Stop Live Firehose' : 'Subscribe Live Firehose';
    }
    if (els.liveStreamStatus) {
      els.liveStreamStatus.textContent =
        fh.status === 'LIVE'
          ? `Horizon SSE Live${fh.lastLedger > 0 ? ` · Ledger ${fh.lastLedger}` : ''}`
          : active
            ? 'Connecting to Pi Mainnet Horizon SSE...'
            : 'Read-Only Horizon SSE · 0% Fee';
    }
    if (els.firehoseToggleBtn) {
      els.firehoseToggleBtn.classList.toggle('btn-primary', !active);
      els.firehoseToggleBtn.classList.toggle('btn-outline', active);
    }

    if (active) {
      if (els.fhScanned) els.fhScanned.textContent = String(fh.totalScanned || 0);
      if (els.fhScannedLabel) els.fhScannedLabel.textContent = 'Mainnet Scanned';
      if (els.fhBlocked) {
        els.fhBlocked.textContent = String((fh.dustBlocked || 0) + (fh.phishingUrlBlocked || 0));
      }
    }

    if (!els.firehoseFeed) return;
    clearChildren(els.firehoseFeed);
    const items = Array.isArray(fh.recentItems) ? fh.recentItems : [];
    if (items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-note';
      empty.textContent = active
        ? 'Connected to Pi Mainnet. Waiting for the next ledger payments...'
        : 'Subscribe to Live Mainnet Firehose from the Overlay tab to inspect incoming ledger payments.';
      els.firehoseFeed.appendChild(empty);
      return;
    }

    items.slice(0, 8).forEach((item) => {
      const row = document.createElement('div');
      row.className = 'feed-row';

      const main = document.createElement('div');
      main.className = 'feed-main';

      const primary = document.createElement('span');
      primary.className = 'feed-primary num';
      const piVal = formatStroopsText(item.amountStroops);
      const memoPart = item.rawMemoPreview ? ` · ${item.rawMemoPreview}` : '';
      primary.textContent = `${piVal} Pi${memoPart}`;
      main.appendChild(primary);

      const badge = document.createElement('span');
      if (item.status === 'quarantined_spam' || item.memoFiltered) {
        badge.className = 'badge badge-danger';
        badge.textContent = 'Filtered';
      } else {
        badge.className = 'badge badge-verified';
        badge.textContent = 'Verified';
      }

      row.appendChild(main);
      row.appendChild(badge);
      els.firehoseFeed.appendChild(row);
    });
  }

  function renderShieldTelemetry(snap) {
    if (!snap || !snap.shield) return;
    const s = snap.shield;
    if (els.kpiDust) els.kpiDust.textContent = String(s.dustQuarantined || 0);
    if (els.kpiPhishing) els.kpiPhishing.textContent = String(s.phishingUrlBlocked || 0);
    if (els.kpiXss) els.kpiXss.textContent = `${Number(s.xssExposurePercent || 0)}%`;
    if (els.kpiDupes) els.kpiDupes.textContent = String(s.replayDupesStopped || 0);
    if (els.shieldScopeTag) {
      els.shieldScopeTag.textContent = snap.mode === 'sim' ? 'Demo session' : 'Live ledger';
    }

    if (!els.quarantineFeed) return;
    clearChildren(els.quarantineFeed);
    const blocked = Array.isArray(s.recentBlocked) ? s.recentBlocked : [];
    if (blocked.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-note';
      empty.textContent = 'No quarantined spam or filtered memos recorded in this scope yet.';
      els.quarantineFeed.appendChild(empty);
      return;
    }

    blocked.slice(0, 6).forEach((entry) => {
      const row = document.createElement('div');
      row.className = 'feed-row';

      const left = document.createElement('div');
      left.className = 'feed-main';

      const primary = document.createElement('span');
      primary.className = 'feed-primary num';
      const amt = formatStroopsText(entry.amountStroops);
      const preview = entry.memoPreview ? ` · ${entry.memoPreview}` : '';
      primary.textContent = `${amt} Pi${preview}`;

      const sec = document.createElement('span');
      sec.className = 'feed-secondary';
      sec.textContent = `${entry.reason} · SHA-256 ${String(entry.memoHash || entry.txHash || '').slice(0, 10)}`;

      left.appendChild(primary);
      left.appendChild(sec);

      const badge = document.createElement('span');
      badge.className = 'badge badge-danger';
      badge.textContent = 'Blocked';

      row.appendChild(left);
      row.appendChild(badge);
      els.quarantineFeed.appendChild(row);
    });
  }

  function renderSupporterWall(snap) {
    if (!snap || !snap.wall) return;
    const wall = snap.wall;
    if (els.wallSummaryPill) {
      els.wallSummaryPill.textContent = `${wall.active30dSupporters || 0} active · ${wall.totalRolling30dPi || '0.00'} Pi (30d)`;
    }

    if (!els.supporterList) return;
    clearChildren(els.supporterList);
    const list = Array.isArray(wall.supporters) ? wall.supporters : [];
    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-note';
      empty.textContent =
        snap.mode === 'sim'
          ? 'No supporters in this demo session yet. Send a test alert from Home or Overlay.'
          : 'No live Mainnet tips recorded yet. Configure your public G... key in Settings.';
      els.supporterList.appendChild(empty);
      return;
    }

    list.slice(0, 20).forEach((sup) => {
      const row = document.createElement('div');
      row.className = 'wall-row';

      const left = document.createElement('div');
      left.className = 'wall-left';

      const top = document.createElement('div');
      top.className = 'wall-top';

      const rawTier = String(sup.tier || 'SUPPORTER');
      const tier = document.createElement('span');
      tier.className = rawTier === 'GOLD' ? 'badge badge-pending' : rawTier === 'SILVER' ? 'badge badge-violet' : 'badge badge-neutral';
      tier.textContent = rawTier.charAt(0) + rawTier.slice(1).toLowerCase();
      top.appendChild(tier);

      if (sup.senderHandle) {
        const handle = document.createElement('span');
        handle.className = 'wall-name';
        handle.textContent = sup.senderHandle;
        top.appendChild(handle);
      }

      const addr = document.createElement('span');
      addr.className = 'wall-addr mono';
      addr.textContent = sup.shortAddress;
      top.appendChild(addr);

      const meta = document.createElement('span');
      meta.className = 'feed-secondary';
      meta.textContent = `${sup.streakCount}x 30-day streak · ${sup.renewalLabel}`;

      left.appendChild(top);
      left.appendChild(meta);

      const right = document.createElement('div');
      right.className = 'wall-right';

      const amt = document.createElement('span');
      amt.className = 'wall-amt num';
      amt.textContent = `${sup.rolling30dPi} Pi`;

      const link = document.createElement('a');
      link.className = 'explorer-link';
      link.href = sup.explorerUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Pi Block Explorer';

      right.appendChild(amt);
      right.appendChild(link);

      row.appendChild(left);
      row.appendChild(right);
      els.supporterList.appendChild(row);
    });
  }

  async function hydrateInlineQrSvgs(mode, activeAddr) {
    const cacheKey = `${mode}:${activeAddr || 'default'}`;
    if (state.renderedQrKey === cacheKey) return;
    const qrUrl = `/api/qr.svg?mode=${encodeURIComponent(mode)}&k=${encodeURIComponent((activeAddr || 'init').slice(-8))}`;

    if (els.receiveQrImg) els.receiveQrImg.src = qrUrl;

    if (typeof DOMParser !== 'function' || typeof document.importNode !== 'function') {
      state.renderedQrKey = cacheKey;
      return;
    }

    try {
      const res = await fetch(qrUrl, { credentials: 'same-origin' });
      if (!res.ok) return;
      const svgText = await res.text();
      const parser = new DOMParser();
      const parsed = parser.parseFromString(svgText, 'image/svg+xml');
      const svgRoot = parsed && parsed.documentElement;
      if (!svgRoot || svgRoot.nodeName.toLowerCase() !== 'svg') return;

      if (els.exportQrBox) {
        const imported = document.importNode(svgRoot, true);
        imported.setAttribute('class', 'qr-svg');
        clearChildren(els.exportQrBox);
        els.exportQrBox.appendChild(imported);
      }
      state.renderedQrKey = cacheKey;
    } catch {
      // Keep <img> fallback intact on transient failure
    }
  }

  function renderQrAndExports(snap) {
    if (!snap) return;
    const mode = snap.mode;
    const activeAddr = snap.activeAddress || '';

    if (els.qrScopeLabel) {
      els.qrScopeLabel.textContent =
        mode === 'sim' ? 'Demo Public Receive Address (56 chars)' : 'Pi Mainnet Public Receive Address (56 chars)';
    }
    if (els.receiveAddressText) {
      els.receiveAddressText.textContent = activeAddr || 'Configure your G... address in Settings';
    }

    hydrateInlineQrSvgs(mode, activeAddr);

    if (els.exportHtmlLink) {
      els.exportHtmlLink.href = `/api/export/supporters.html?mode=${encodeURIComponent(mode)}&download=1`;
    }
    if (els.exportSvgLink) {
      els.exportSvgLink.href = `/api/export/supporters-badge.svg?mode=${encodeURIComponent(mode)}&download=1`;
    }
  }

  function hydrateSettingsForm() {
    const snap = state.liveSnapshot || state.simSnapshot;
    const cfg = snap && snap.settings;
    if (!cfg) return;
    if (els.inCreator) els.inCreator.value = cfg.creatorAddress || '';
    if (els.inCreatorName) els.inCreatorName.value = cfg.creatorName || '';
    if (els.inCreatorHandle) els.inCreatorHandle.value = cfg.creatorHandle || '';
    if (els.inCreatorBio) els.inCreatorBio.value = cfg.creatorBio || '';
    if (els.inTitle) els.inTitle.value = cfg.campaignTitle || '';
    if (els.inPresets) {
      els.inPresets.value = Array.isArray(cfg.presetAmountsPi) ? cfg.presetAmountsPi.join(', ') : '1, 5, 12.5, 50';
    }
    if (els.inGoal) els.inGoal.value = cfg.goalTargetPi || '500.00';
    if (els.inMinAlert) els.inMinAlert.value = cfg.minAlertPi || '0.10';
    if (els.inDust) els.inDust.value = cfg.dustQuarantinePi || '0.0010000';
    if (els.inDuration) els.inDuration.value = String(cfg.alertDurationMs || 5000);
    if (els.inBanned) els.inBanned.value = cfg.bannedWordsCsv || '';
    state.settingsHydrated = true;
  }

  function renderScenarios(catalog) {
    if (!Array.isArray(catalog) || !els.scenarioGrid || els.scenarioGrid.childElementCount > 0) return;
    catalog.forEach((sc) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `scenario-btn tone-${sc.tone || 'slate'}`;
      btn.dataset.scenarioId = sc.id;

      const head = document.createElement('div');
      head.className = 'scenario-head';

      const name = document.createElement('span');
      name.className = 'scenario-name';
      name.textContent = sc.label;

      const badge = document.createElement('span');
      badge.className = 'scenario-badge';
      badge.textContent = sc.badge;

      head.appendChild(name);
      head.appendChild(badge);

      const desc = document.createElement('span');
      desc.className = 'scenario-desc';
      desc.textContent = sc.description;

      btn.appendChild(head);
      btn.appendChild(desc);

      btn.addEventListener('click', () => runScenario(sc.id, sc.label));
      els.scenarioGrid.appendChild(btn);
    });
  }

  function relayToStageIframes(type, payload) {
    const origin = (window && window.location && window.location.origin) || '*';
    [els.iframeGoal, els.iframeAlerts, els.iframeTicker].forEach((iframe) => {
      try {
        if (iframe && iframe.contentWindow && typeof iframe.contentWindow.postMessage === 'function') {
          iframe.contentWindow.postMessage({ type, payload }, origin);
        }
      } catch {}
    });
  }

  function renderActiveView() {
    const snap = currentSnapshot();
    if (!snap) return;

    renderHomeKpis(snap);
    renderSettlementHistory(snap);
    renderModeAndStatus(snap);
    renderQueue(snap.queue);
    renderShieldTelemetry(snap);
    renderSupporterWall(snap);
    renderQrAndExports(snap);
    renderScenarios(snap.scenarios);
    if (!state.settingsHydrated) hydrateSettingsForm();
    if (snap.firehose) renderFirehose(snap.firehose);
    relayToStageIframes('pw:snapshot', snap);

    if (snap.previewMode === false) {
      if (els.modeSimBtn) els.modeSimBtn.disabled = true;
      if (els.testTipBtn) els.testTipBtn.disabled = true;
      if (els.homeTestAlertBtn) els.homeTestAlertBtn.disabled = true;
      if (els.firehoseToggleBtn) els.firehoseToggleBtn.disabled = true;
    }
  }

  function syncStageIframes() {
    const mode = currentMode();
    const targetGoal = `/overlay/goal?embed=1&mode=${mode}`;
    const targetAlerts = `/overlay/alerts?embed=1&mode=${mode}`;
    const targetTicker = `/overlay/ticker?embed=1&mode=${mode}`;
    if (els.iframeGoal && !els.iframeGoal.src.endsWith(targetGoal)) els.iframeGoal.src = targetGoal;
    if (els.iframeAlerts && !els.iframeAlerts.src.endsWith(targetAlerts)) els.iframeAlerts.src = targetAlerts;
    if (els.iframeTicker && !els.iframeTicker.src.endsWith(targetTicker)) els.iframeTicker.src = targetTicker;
  }

  function switchMode(nextMode) {
    state.activeMode = nextMode === 'sim' ? 'sim' : 'live';
    state.renderedQrKey = '';
    syncStageIframes();
    renderActiveView();
    connectStreams();
    syncAutoStreamTimer();
  }

  function setStageBg(mode) {
    const allowed = ['dark', 'chroma', 'grid', 'live'];
    const next = allowed.includes(mode) ? mode : 'dark';
    state.stageBg = next;
    const isLive = next === 'live';
    if (els.obsMonitor) {
      els.obsMonitor.classList.remove('bg-chroma', 'bg-grid', 'bg-live');
      if (next === 'chroma') els.obsMonitor.classList.add('bg-chroma');
      if (next === 'grid') els.obsMonitor.classList.add('bg-grid');
      if (isLive) els.obsMonitor.classList.add('bg-live');
      els.obsMonitor.dataset.stageBg = next;
    }

    [els.liveCanvas, els.liveFeedChip, els.obsSourceFrame, els.shieldDrill].forEach((node) => {
      if (node) node.hidden = !isLive;
    });

    const liveCanvasApi = window.PatronWallLiveCanvas;
    if (liveCanvasApi && els.liveCanvas) {
      if (isLive) liveCanvasApi.start(els.liveCanvas);
      else liveCanvasApi.stop();
    }

    els.bgButtons.forEach((btn) => {
      const active = btn.dataset.stageBg === next;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  const LEAK_MARKERS = ['<script', 'pigcv', 'https://', 'airdrop'];

  function countOverlayLeaks(snap) {
    if (!snap) return 0;
    const surfaces = [snap.queue, snap.ticker];
    const text = JSON.stringify(surfaces).toLowerCase();
    return LEAK_MARKERS.reduce((n, marker) => n + (text.includes(marker) ? 1 : 0), 0);
  }

  async function runShieldDrill(scenarioId) {
    if (currentMode() !== 'sim') switchMode('sim');
    if (els.drillResult) els.drillResult.textContent = 'Running drill...';
    try {
      const res = await apiPost('/api/sim/scenario', { scenarioId });
      if (res.state) {
        state.simSnapshot = res.state;
        if (currentMode() === 'sim') renderActiveView();
      }
      const sum = res.summary || {};
      const leaks = countOverlayLeaks(res.state);
      let text;
      if (scenarioId === 'spam_wave') {
        text = `Dust blocked ${sum.quarantined || 0} · popups ${sum.popupsQueued || 0} · overlay leaks ${leaks}`;
      } else {
        text = `Memo masked ${sum.memoFiltered || 0} · raw script/URL leaks ${leaks}`;
      }
      if (els.drillResult) {
        els.drillResult.textContent = text;
        els.drillResult.classList.toggle('is-leak', leaks > 0);
      }
    } catch (err) {
      if (els.drillResult) els.drillResult.textContent = `Drill failed: ${err.message}`;
    }
  }

  function formatCount(n) {
    return Number(n).toLocaleString('en-US');
  }

  async function loadBenchCard() {
    if (!els.benchLatency) return;
    try {
      const res = await fetch('/api/bench', { credentials: 'same-origin' });
      const data = await res.json();
      if (!res.ok || !data || data.ok !== true) throw new Error('bench/results.json not bundled');
      const b = data.bench;
      els.benchLatency.textContent = `${b.sseLatencyMs.p50} / ${b.sseLatencyMs.p95} / ${b.sseLatencyMs.max} ms`;
      els.benchExposure.textContent = `${b.falseBroadcastExposureCount} / ${b.harnessEvents}`;
      els.benchStroops.textContent = `${formatCount(b.actualStroops)} stroops`;
      els.benchCensus.textContent = `${b.census.dustPercent}% / ${b.census.phishingPercent}% (n=${formatCount(b.census.sampleSize)})`;
      els.benchTests.textContent = `${b.tests.pass} / ${b.tests.total} pass`;
      els.benchMeasuredAt.textContent = `MEASURED ${b.completedAtUtc.slice(0, 16).replace('T', ' ')} UTC`;
    } catch (err) {
      els.benchMeasuredAt.textContent = 'UNAVAILABLE';
      els.benchLatency.textContent = err.message;
    }
  }

  function syncAutoStreamTimer() {
    if (typeof clearInterval === 'function' && state.autoStreamTimer) {
      clearInterval(state.autoStreamTimer);
      state.autoStreamTimer = null;
    }
    if (els.autostreamToggleBtn) {
      els.autostreamToggleBtn.textContent = state.autoStream ? 'Auto-stream: On' : 'Auto-stream: Off';
      els.autostreamToggleBtn.classList.toggle('is-active', state.autoStream);
      els.autostreamToggleBtn.setAttribute('aria-pressed', state.autoStream ? 'true' : 'false');
    }
    if (!state.autoStream || currentMode() !== 'sim' || typeof setInterval !== 'function') {
      return;
    }
    state.autoStreamTimer = setInterval(async () => {
      if (state.autoStreamInFlight) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const q = state.simSnapshot && state.simSnapshot.queue;
      if (q && (q.paused || q.panicHidden)) return;

      state.autoStreamInFlight = true;
      try {
        const res = await apiPost('/api/sim/scenario', { scenarioId: 'live_stream_tip' });
        if (res.state) {
          state.simSnapshot = res.state;
          if (currentMode() === 'sim') renderActiveView();
        }
      } catch {
        // Ignore transient disconnect
      } finally {
        state.autoStreamInFlight = false;
      }
    }, AUTO_STREAM_INTERVAL_MS);
  }

  async function queueAction(action) {
    try {
      const res = await apiPost('/api/queue/action', { mode: currentMode(), action });
      if (res.queue) {
        const snap = currentSnapshot();
        if (snap) snap.queue = res.queue;
        renderQueue(res.queue);
        relayToStageIframes('pw:queue', res.queue);
      }
    } catch (err) {
      if (els.simFeedback) els.simFeedback.textContent = `Queue action error: ${err.message}`;
    }
  }

  async function runScenario(scenarioId, label) {
    if (els.simFeedback) els.simFeedback.textContent = `Running scenario: ${label}...`;
    try {
      const res = await apiPost('/api/sim/scenario', { scenarioId });
      if (res.state) {
        state.simSnapshot = res.state;
        if (currentMode() === 'sim') renderActiveView();
        else renderShieldTelemetry(res.state);
      }
      const sum = res.summary || {};
      const parts = [
        `[${label}]`,
        `processed=${sum.processed || 0}`,
        `credited=${sum.credited || 0}`,
        `quarantined=${sum.quarantined || 0}`,
        `memoFiltered=${sum.memoFiltered || 0}`,
        `dupesBlocked=${sum.duplicatesBlocked || 0}`,
        `popups=${sum.popupsQueued || 0}`,
        `silentBackfill=${sum.silentBackfilled || 0}`,
      ];
      if (els.simFeedback) els.simFeedback.textContent = parts.join(' | ');
    } catch (err) {
      if (els.simFeedback) els.simFeedback.textContent = `Scenario failed: ${err.message}`;
    }
  }

  async function toggleFirehose() {
    const fh = state.firehoseSnapshot;
    const currentlyActive = fh && (fh.status === 'LIVE' || fh.status === 'CONNECTING' || fh.status === 'DEGRADED');
    try {
      const res = await apiPost('/api/firehose/subscribe', { active: !currentlyActive });
      if (res.firehose) renderFirehose(res.firehose);
      renderModeAndStatus(currentSnapshot());
    } catch (err) {
      if (els.liveStreamStatus) els.liveStreamStatus.textContent = `Error: ${err.message}`;
    }
  }

  // Client-side Zero-Secret guard (0-byte block before any network request)
  const SECRET_SEED_RE = /(?:^|[^A-Za-z0-9])(S[A-Z2-7]{55})(?=$|[^A-Za-z0-9])/i;
  const OUTER_WRAP_RE = /^[\s"'`“”‘’()[\]{}<>:;,.]+|[\s"'`“”‘’()[\]{}<>:;,.]+$/g;
  const TOKEN_QUOTE_RE = /^["'`“”‘’()[\]{}]+|["'`“”‘’()[\]{}]+$/g;
  const NUMBERED_ITEM_RE = /(?:^|[\s,;|])#?(\d{1,2})\s*[.):\-]\s*["'`“”‘’]?([A-Za-z]{3,10})["'`“”‘’]?(?=$|[\s,;|])/g;
  const TITLE_PUNCT_RE = /[!?&/@%$+=]/;
  const NON_MNEMONIC_PROSE_WORDS = new Set([
    'the', 'for', 'with', 'from', 'this', 'that', 'your', 'our', 'their', 'into',
    'onto', 'was', 'were', 'been', 'has', 'had', 'does', 'did', 'will', 'would',
    'could', 'should', 'them', 'these', 'those', 'here', 'there', 'every', 'than',
    'stream', 'streaming', 'streamer', 'streamers', 'broadcast', 'broadcasting',
    'campaign', 'channel', 'creator', 'creators', 'studio', 'supporter', 'supporters',
    'patronwall', 'overlay', 'overlays', 'obs', 'tips', 'tipping', 'fund', 'funding',
    'goal', 'goals', 'live', 'coding', 'weekly', 'daily', 'monthly', 'community',
    'microphone', 'camera', 'lighting', 'hardware', 'upgrade', 'charity', 'marathon',
    'episode', 'hosting', 'mainnet', 'donate', 'podcast', 'youtube', 'twitch',
    'discord', 'github', 'patreon', 'new', 'tools', 'builders', 'developers',
  ]);

  function clientContainsSecretSeed(input) {
    if (typeof input !== 'string' || input.length < 56) return false;
    if (SECRET_SEED_RE.test(input)) return true;
    const unwrapped = input.replace(OUTER_WRAP_RE, '');
    if (/^S[A-Z2-7]{55}$/i.test(unwrapped)) return true;
    return SECRET_SEED_RE.test(unwrapped);
  }

  function clientContainsMnemonic(input) {
    if (typeof input !== 'string') return false;
    const trimmed = input.trim();
    if (trimmed.length < 36) return false;

    const numbered = [];
    NUMBERED_ITEM_RE.lastIndex = 0;
    let m;
    while ((m = NUMBERED_ITEM_RE.exec(trimmed)) !== null) {
      numbered.push(Number.parseInt(m[1], 10));
    }
    if (numbered.length === 12 || numbered.length === 24) {
      let seq = true;
      for (let i = 0; i < numbered.length; i += 1) {
        if (numbered[i] !== i + 1) {
          seq = false;
          break;
        }
      }
      if (seq) return true;
    }

    if (TITLE_PUNCT_RE.test(trimmed)) return false;

    let candidate = trimmed.replace(/^["'`“”‘’()[\]{}]+|["'`“”‘’()[\]{}]+$/g, '').trim();
    const labelMatch = /^[A-Za-z][A-Za-z0-9 _-]{1,32}:\s+([\s\S]+)$/.exec(candidate);
    if (labelMatch) candidate = labelMatch[1].trim();

    const denumbered = candidate.replace(/(?:^|[\s,;|])#?\d{1,2}\s*[.):\-]\s*/g, ' ');
    const tokens = denumbered
      .split(/[\s,;|]+/)
      .map((t) => t.replace(TOKEN_QUOTE_RE, '').trim())
      .filter(Boolean);

    if (tokens.length !== 12 && tokens.length !== 24) return false;
    const allLower = tokens.every((t) => /^[a-z]{3,9}$/.test(t));
    const allUpper = !allLower && tokens.every((t) => /^[A-Z]{3,9}$/.test(t));
    const firstCap =
      !allLower &&
      !allUpper &&
      /^[A-Z][a-z]{2,8}$/.test(tokens[0]) &&
      tokens.slice(1).every((t) => /^[a-z]{3,9}$/.test(t));
    if (!allLower && !allUpper && !firstCap) return false;

    let proseHits = 0;
    for (let i = 0; i < tokens.length; i += 1) {
      if (NON_MNEMONIC_PROSE_WORDS.has(tokens[i].toLowerCase())) proseHits += 1;
    }
    const maxAllowed = tokens.length === 24 ? 1 : 0;
    return proseHits <= maxAllowed;
  }

  function checkSettingsFormForSecrets() {
    if (!els.settingsForm) return null;
    const fields = Array.from(els.settingsForm.querySelectorAll('input, textarea'));
    for (const field of fields) {
      const val = String(field.value || '').trim();
      if (!val) continue;
      if (clientContainsSecretSeed(val)) {
        return 'Zero-Secret Policy (blocked locally, 0 bytes sent): Secret keys (S...) are strictly rejected. Enter only your public G... receive address.';
      }
      if (field === els.inCreator) {
        const words = val.split(/\s+/).filter(Boolean);
        if (words.length >= 2 || clientContainsMnemonic(val)) {
          return 'Zero-Secret Policy (blocked locally, 0 bytes sent): Passphrases and 12/24-word recovery phrases are strictly rejected. Enter only your public G... receive address.';
        }
      } else if (clientContainsMnemonic(val)) {
        return 'Zero-Secret Policy (blocked locally, 0 bytes sent): 12/24-word recovery phrases are strictly rejected across all settings fields.';
      }
    }
    return null;
  }

  async function handleSettingsSubmit(ev) {
    ev.preventDefault();
    if (els.settingsError) els.settingsError.hidden = true;
    if (els.settingsSuccess) els.settingsSuccess.hidden = true;

    const secretViolation = checkSettingsFormForSecrets();
    if (secretViolation) {
      if (els.settingsError) {
        els.settingsError.textContent = secretViolation;
        els.settingsError.hidden = false;
      }
      return;
    }

    const payload = {
      creatorAddress: els.inCreator ? els.inCreator.value.trim() : '',
      campaignTitle: els.inTitle ? els.inTitle.value.trim() : '',
      goalTargetPi: els.inGoal ? els.inGoal.value.trim() : '',
      minAlertPi: els.inMinAlert ? els.inMinAlert.value.trim() : '',
      dustQuarantinePi: els.inDust ? els.inDust.value.trim() : '',
      alertDurationMs: els.inDuration ? Number.parseInt(els.inDuration.value, 10) : 5000,
      bannedWords: els.inBanned ? els.inBanned.value.trim() : '',
    };
    if (els.inCreatorName) payload.creatorName = els.inCreatorName.value.trim();
    if (els.inCreatorHandle) payload.creatorHandle = els.inCreatorHandle.value.trim();
    if (els.inCreatorBio) payload.creatorBio = els.inCreatorBio.value.trim();
    if (els.inPresets && els.inPresets.value.trim()) {
      payload.presetAmountsPi = els.inPresets.value.trim();
    }

    try {
      const res = await apiPost('/api/settings', payload);
      if (res.state) {
        state.liveSnapshot = res.state;
        state.renderedQrKey = '';
        state.settingsHydrated = false;
        renderActiveView();
      }
      if (els.settingsSuccess) {
        els.settingsSuccess.textContent = 'Stream settings saved.';
        els.settingsSuccess.hidden = false;
      }
    } catch (err) {
      if (els.settingsError) {
        els.settingsError.textContent = err.message;
        els.settingsError.hidden = false;
      }
    }
  }

  function bindEvents() {
    els.navTabs.forEach((tab) => {
      tab.addEventListener('click', () => switchView(tab.dataset.view));
    });

    if (els.brandLink) {
      els.brandLink.addEventListener('click', (ev) => {
        ev.preventDefault();
        switchView('home');
      });
    }

    if (els.gotoSafetyBtn) els.gotoSafetyBtn.addEventListener('click', () => switchView('shield'));
    if (els.gotoStreakBtn) els.gotoStreakBtn.addEventListener('click', () => switchView('tips'));
    if (els.openOverlayTabBtn) els.openOverlayTabBtn.addEventListener('click', () => switchView('overlay'));
    if (els.mobileSeeAllBtn) els.mobileSeeAllBtn.addEventListener('click', () => switchView('tips'));

    els.filterChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        state.historyFilter = chip.dataset.historyFilter || 'all';
        els.filterChips.forEach((c) => {
          const active = c === chip;
          c.classList.toggle('is-active', active);
          c.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        renderSettlementHistory(currentSnapshot());
      });
    });

    if (els.modeLiveBtn) els.modeLiveBtn.addEventListener('click', () => switchMode('live'));
    if (els.modeSimBtn) els.modeSimBtn.addEventListener('click', () => switchMode('sim'));

    els.bgButtons.forEach((btn) => {
      btn.addEventListener('click', () => setStageBg(btn.dataset.stageBg));
    });

    els.drillButtons.forEach((btn) => {
      btn.addEventListener('click', () => runShieldDrill(btn.dataset.drillScenario));
    });

    if (els.copyObsBtn) {
      els.copyObsBtn.addEventListener('click', () => {
        const route = (els.obsRouteSelect && els.obsRouteSelect.value) || '/overlay/alerts';
        const suffix = currentMode() === 'sim' ? '?mode=sim' : '';
        const fullUrl = `${window.location.origin}${route}${suffix}`;
        copyText(fullUrl, els.copyObsLabel, 'Copy OBS URL', 'Copied URL');
      });
    }

    const triggerTestTip = () => {
      if (currentMode() !== 'sim') switchMode('sim');
      runScenario('normal_tip', 'Normal Verified Tip');
    };
    if (els.testTipBtn) els.testTipBtn.addEventListener('click', triggerTestTip);
    if (els.homeTestAlertBtn) els.homeTestAlertBtn.addEventListener('click', triggerTestTip);

    els.copyRouteButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const route = btn.dataset.copyRoute || '/overlay/alerts';
        const suffix = currentMode() === 'sim' ? '?mode=sim' : '';
        const span = btn.querySelector ? btn.querySelector('span') : null;
        const target = span || btn;
        const orig = target.textContent;
        copyText(`${window.location.origin}${route}${suffix}`, target, orig, 'Copied!');
      });
    });

    if (els.copyAddrBtn) {
      els.copyAddrBtn.addEventListener('click', () => {
        const snap = currentSnapshot();
        const addr = (snap && snap.activeAddress) || '';
        if (!addr) return;
        copyText(addr, els.copyAddrLabel, 'Copy Address', 'Copied');
      });
    }

    if (els.panicHideBtn) {
      els.panicHideBtn.addEventListener('click', () => queueAction('panic_toggle'));
    }

    if (els.btnSkip) els.btnSkip.addEventListener('click', () => queueAction('skip'));
    if (els.btnReplay) els.btnReplay.addEventListener('click', () => queueAction('replay'));
    if (els.btnPause) els.btnPause.addEventListener('click', () => queueAction('toggle_pause'));
    if (els.homeBtnSkip) els.homeBtnSkip.addEventListener('click', () => queueAction('skip'));
    if (els.homeBtnReplay) els.homeBtnReplay.addEventListener('click', () => queueAction('replay'));
    if (els.homeBtnPause) els.homeBtnPause.addEventListener('click', () => queueAction('toggle_pause'));

    if (els.autostreamToggleBtn) {
      els.autostreamToggleBtn.addEventListener('click', () => {
        state.autoStream = !state.autoStream;
        renderModeAndStatus(currentSnapshot());
        syncAutoStreamTimer();
      });
    }

    if (els.firehoseToggleBtn) els.firehoseToggleBtn.addEventListener('click', toggleFirehose);

    if (els.simResetBtn) {
      els.simResetBtn.addEventListener('click', async () => {
        state.autoStream = false;
        syncAutoStreamTimer();
        try {
          const res = await apiPost('/api/sim/reset', {});
          if (res.state) {
            state.simSnapshot = res.state;
            renderActiveView();
          }
          if (els.simFeedback) {
            els.simFeedback.textContent = 'Demo session reset. Click any scenario above to test fresh events.';
          }
        } catch (err) {
          if (els.simFeedback) els.simFeedback.textContent = `Reset failed: ${err.message}`;
        }
      });
    }

    if (els.openSettingsBtn) els.openSettingsBtn.addEventListener('click', handleOnAirButton);
    if (els.settingsForm) els.settingsForm.addEventListener('submit', handleSettingsSubmit);
  }

  function connectStreams() {
    if (state.activeEs && typeof state.activeEs.close === 'function') {
      state.activeEs.close();
      state.activeEs = null;
    }

    const mode = currentMode();
    const es = new EventSource(`/api/overlay/stream?mode=${encodeURIComponent(mode)}`);
    state.activeEs = es;

    es.addEventListener('snapshot', (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (mode === 'sim') state.simSnapshot = data;
        else state.liveSnapshot = data;
        if (currentMode() === mode) renderActiveView();
      } catch {}
    });

    es.addEventListener('queue', (ev) => {
      try {
        const q = JSON.parse(ev.data);
        const snap = mode === 'sim' ? state.simSnapshot : state.liveSnapshot;
        if (snap) snap.queue = q;
        if (currentMode() === mode) {
          renderQueue(q);
          relayToStageIframes('pw:queue', q);
        }
      } catch {}
    });

    es.addEventListener('panic', (ev) => {
      try {
        const p = JSON.parse(ev.data);
        const snap = mode === 'sim' ? state.simSnapshot : state.liveSnapshot;
        if (snap && snap.queue) snap.queue.panicHidden = Boolean(p.panicHidden);
        if (currentMode() === mode) {
          if (snap && snap.queue) renderQueue(snap.queue);
          relayToStageIframes('pw:panic', p);
        }
      } catch {}
    });

    es.addEventListener('horizon', (ev) => {
      try {
        const h = JSON.parse(ev.data);
        if (state.liveSnapshot) state.liveSnapshot.horizon = h;
        if (currentMode() === 'live') renderModeAndStatus(state.liveSnapshot);
      } catch {}
    });

    es.addEventListener('firehose', (ev) => {
      try {
        const fh = JSON.parse(ev.data);
        renderFirehose(fh);
        renderModeAndStatus(currentSnapshot());
      } catch {}
    });
  }

  async function init() {
    bindEvents();
    const params = new URLSearchParams(window.location.search);
    if (params.get('stage') === 'live') setStageBg('live');
    if (params.get('stage') === 'live') switchView('overlay');
    const viewParam = params.get('view');
    if (viewParam) switchView(viewParam);

    loadBenchCard();
    const liveRes = await fetch('/api/state?mode=live', { credentials: 'same-origin' }).then((r) => r.json());
    state.liveSnapshot = liveRes;

    if (liveRes && liveRes.previewMode !== false) {
      state.activeMode = 'sim';
      const bootRes = await apiPost('/api/sim/bootstrap', {}).catch(() => null);
      if (bootRes && bootRes.state) {
        state.simSnapshot = bootRes.state;
      } else {
        state.simSnapshot = await fetch('/api/state?mode=sim', { credentials: 'same-origin' }).then((r) => r.json());
      }
      syncStageIframes();
      renderActiveView();
      connectStreams();
      syncAutoStreamTimer();
    } else {
      state.activeMode = 'live';
      state.autoStream = false;
      syncStageIframes();
      renderActiveView();
      connectStreams();
    }
  }

  init().catch(() => {});
})();
