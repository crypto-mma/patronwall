/**
 * PatronWall v1.3.0 Studio Client Controller (Stitch OBS Broadcast Control Room).
 * 100% textContent and safe DOM creation APIs (ZERO unsafe DOM sinks).
 */
(function () {
  'use strict';

  const AUTO_STREAM_INTERVAL_MS = 5200;

  const state = {
    activeMode: 'sim', // 'sim' (Simulated Tip Studio on load) | 'live' (Live Mainnet Firehose)
    activeView: 'control-room', // 'control-room' | 'safety' | 'streak-wall' | 'qr-export'
    stageBg: 'dark',
    autoStream: true,
    autoStreamTimer: null,
    autoStreamInFlight: false,
    liveSnapshot: null,
    simSnapshot: null,
    firehoseSnapshot: null,
    activeEs: null,
    renderedQrKey: '',
  };

  const els = {
    navTabs: Array.from(document.querySelectorAll('[data-view]')),
    brandLink: document.getElementById('brand-home-link'),
    viewControlRoom: document.getElementById('view-control-room'),
    viewSafety: document.getElementById('view-safety'),
    viewStreakWall: document.getElementById('view-streak-wall'),
    viewQrExport: document.getElementById('view-qr-export'),

    degradedBanner: document.getElementById('degraded-banner'),
    degradedDetail: document.getElementById('degraded-detail'),

    headerStatusDot: document.getElementById('header-status-dot'),
    headerStatusLabel: document.getElementById('header-status-label'),

    panicHideBtn: document.getElementById('panic-hide-btn'),
    panicHideLabel: document.getElementById('panic-hide-label'),
    panicVeil: document.getElementById('panic-veil'),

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
    liveStreamDot: document.getElementById('live-stream-dot'),
    liveStreamStatus: document.getElementById('live-stream-status'),
    firehoseToggleBtn: document.getElementById('firehose-toggle-btn'),
    firehoseToggleLabel: document.getElementById('firehose-toggle-label'),
    fhScanned: document.getElementById('fh-scanned'),
    fhScannedLabel: document.getElementById('fh-scanned-label'),
    fhBlocked: document.getElementById('fh-blocked'),
    firehoseFeed: document.getElementById('firehose-feed'),

    // Bottom 3-Panel Studio Telemetry Row (Control Room)
    gotoSafetyBtn: document.getElementById('goto-safety-btn'),
    gotoStreakBtn: document.getElementById('goto-streak-btn'),
    homeKpiDust: document.getElementById('home-kpi-dust'),
    homeKpiPhishing: document.getElementById('home-kpi-phishing'),
    homeKpiXss: document.getElementById('home-kpi-xss'),
    homeKpiDupes: document.getElementById('home-kpi-dupes'),
    homeStreakList: document.getElementById('home-streak-list'),
    homeQrBox: document.getElementById('home-qr-box'),
    homeReceiveQrImg: document.getElementById('home-receive-qr-img'),
    homeQrScopeLabel: document.getElementById('home-qr-scope-label'),
    homeReceiveAddress: document.getElementById('home-receive-address'),
    homeCopyAddrBtn: document.getElementById('home-copy-addr-btn'),
    homeCopyAddrLabel: document.getElementById('home-copy-addr-label'),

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

    // Streak Wall full tab
    wallSummaryPill: document.getElementById('wall-summary-pill'),
    supporterList: document.getElementById('supporter-list'),

    // QR Export full tab
    exportQrBox: document.getElementById('export-qr-box'),
    receiveQrImg: document.getElementById('receive-qr-img'),
    qrScopeLabel: document.getElementById('qr-scope-label'),
    receiveAddressText: document.getElementById('receive-address-text'),
    copyAddrBtn: document.getElementById('copy-addr-btn'),
    copyAddrLabel: document.getElementById('copy-addr-label'),
    exportHtmlLink: document.getElementById('export-html-link'),
    exportSvgLink: document.getElementById('export-svg-link'),

    // Stream Settings modal
    openSettingsBtn: document.getElementById('open-settings-btn'),
    onAirBtnLabel: document.getElementById('on-air-btn-label'),
    onAirChip: document.getElementById('on-air-chip'),
    onAirLabel: document.getElementById('on-air-label'),
    closeSettingsBtn: document.getElementById('close-settings-btn'),
    cancelSettingsBtn: document.getElementById('cancel-settings-btn'),
    settingsModal: document.getElementById('settings-modal'),
    settingsForm: document.getElementById('settings-form'),
    settingsError: document.getElementById('settings-error'),
    settingsSuccess: document.getElementById('settings-success'),
    inCreator: document.getElementById('input-creator-address'),
    inTitle: document.getElementById('input-campaign-title'),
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

  function shortenKeyForCard(addr) {
    if (!addr || addr.length < 24) return addr || '';
    return `${addr.slice(0, 6)}...${addr.slice(-16)}`;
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
    const valid = ['control-room', 'safety', 'streak-wall', 'qr-export'];
    state.activeView = valid.includes(viewId) ? viewId : 'control-room';

    const viewMap = {
      'control-room': els.viewControlRoom,
      safety: els.viewSafety,
      'streak-wall': els.viewStreakWall,
      'qr-export': els.viewQrExport,
    };

    Object.entries(viewMap).forEach(([key, panel]) => {
      if (panel) panel.hidden = key !== state.activeView;
    });

    els.navTabs.forEach((tab) => {
      const active = tab.dataset.view === state.activeView;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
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
    const liveConnected = h.status === 'LIVE' || (fh && fh.status === 'LIVE');

    if (els.headerStatusDot) {
      els.headerStatusDot.classList.toggle('is-idle', !isSim && !liveConnected);
    }
    if (els.headerStatusLabel) {
      els.headerStatusLabel.textContent = 'HORIZON MAINNET · ZERO-SECRET';
    }

    if (els.liveStreamDot) {
      els.liveStreamDot.classList.toggle('is-idle', !isSim && !fhActive && h.status !== 'LIVE');
    }

    if (els.liveStreamStatus && !fhActive) {
      els.liveStreamStatus.textContent = 'Read-Only Horizon SSE · 0% Fee';
    }

    // Populate the 2 sidecar metric boxes with real firehose metrics when active, or real session shield/event metrics in sim mode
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

    if (els.queueMeta) {
      if (hidden) {
        els.queueMeta.textContent = `HIDDEN · ${durSec}s`;
      } else if (paused) {
        els.queueMeta.textContent = `PAUSED · ${durSec}s`;
      } else if (q.queuedCount > 0) {
        els.queueMeta.textContent = `${activeCount} ACTIVE (+${q.queuedCount}) · ${durSec}s`;
      } else {
        els.queueMeta.textContent = `${activeCount} ACTIVE · ${durSec}s`;
      }
    }

    if (q.current) {
      const who = q.current.senderHandle || q.current.shortFrom || 'Supporter';
      if (els.queueNowPlaying) {
        els.queueNowPlaying.textContent = `On Air: ${who} · +${q.current.amountPi} Pi`;
      }
      const pct = Math.min(100, Math.round(((q.elapsedMs || 0) / (q.durationMs || 5000)) * 100));
      if (els.queueProgress) {
        els.queueProgress.style.width = `${Math.max(22, pct)}%`;
      }
    } else if (currentMode() === 'sim') {
      if (els.queueNowPlaying) els.queueNowPlaying.textContent = 'Ready · Next verified tip incoming';
      if (els.queueProgress) els.queueProgress.style.width = '18%';
    } else {
      if (els.queueNowPlaying) els.queueNowPlaying.textContent = 'Listening for incoming Mainnet tips';
      if (els.queueProgress) els.queueProgress.style.width = '8%';
    }

    if (els.btnPauseLabel) {
      els.btnPauseLabel.textContent = paused ? 'Resume' : 'Pause Queue';
    }
    if (els.panicVeil) {
      els.panicVeil.hidden = !hidden;
    }
    if (els.panicHideBtn) {
      els.panicHideBtn.classList.toggle('is-active', hidden);
      els.panicHideBtn.setAttribute('aria-pressed', hidden ? 'true' : 'false');
    }
    if (els.panicHideLabel) {
      els.panicHideLabel.textContent = hidden ? 'Restore Overlays' : 'Panic Hide';
    }
    renderOnAirState(!hidden);
  }

  // Header badge and header button always share one on-air state:
  // overlays visible = ON AIR + "On Air Active"; Panic Hide engaged = STANDBY + "Go On Air".
  function renderOnAirState(onAir) {
    const flag = onAir ? 'true' : 'false';
    if (els.onAirChip) {
      els.onAirChip.dataset.onAir = flag;
      els.onAirChip.classList.toggle('is-standby', !onAir);
    }
    if (els.onAirLabel) {
      els.onAirLabel.textContent = onAir ? 'ON AIR' : 'STANDBY';
    }
    if (els.openSettingsBtn) {
      els.openSettingsBtn.dataset.onAir = flag;
      els.openSettingsBtn.classList.toggle('is-on-air', onAir);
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
    openSettingsModal();
  }

  function renderFirehose(fh) {
    if (!fh) return;
    state.firehoseSnapshot = fh;

    const active = fh.status === 'LIVE' || fh.status === 'CONNECTING' || fh.status === 'DEGRADED';
    if (els.firehoseToggleLabel) {
      els.firehoseToggleLabel.textContent = active ? 'Stop Live Firehose' : 'Subscribe Live Firehose';
    }
    if (els.liveStreamStatus) {
      els.liveStreamStatus.textContent = fh.status === 'LIVE'
        ? `Horizon SSE Live${fh.lastLedger > 0 ? ` · Ledger ${fh.lastLedger}` : ''}`
        : active
          ? 'Connecting to Pi Mainnet Horizon SSE...'
          : 'Read-Only Horizon SSE · 0% Fee';
    }
    if (els.firehoseToggleBtn) {
      els.firehoseToggleBtn.classList.toggle('btn-primary', !active);
      els.firehoseToggleBtn.classList.toggle('btn-surface', active);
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
        : 'Subscribe to Live Mainnet Firehose from Control Room to inspect incoming ledger payments.';
      els.firehoseFeed.appendChild(empty);
      return;
    }

    items.slice(0, 8).forEach((item) => {
      const row = document.createElement('div');
      row.className = 'feed-row';

      const main = document.createElement('div');
      main.className = 'feed-main';

      const primary = document.createElement('span');
      primary.className = 'feed-primary tabular-nums';
      const piVal = formatStroopsText(item.amountStroops);
      const memoPart = item.rawMemoPreview ? ` · ${item.rawMemoPreview}` : '';
      primary.textContent = `${piVal} Pi${memoPart}`;
      main.appendChild(primary);

      const badge = document.createElement('span');
      if (item.status === 'quarantined_spam' || item.memoFiltered) {
        badge.className = 'badge-tag tag-red';
        badge.textContent = 'Filtered';
      } else {
        badge.className = 'badge-tag tag-neutral';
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
    const dustStr = String(s.dustQuarantined || 0);
    const phishStr = String(s.phishingUrlBlocked || 0);
    const xssStr = `${Number(s.xssExposurePercent || 0)}%`;
    const dupesStr = String(s.replayDupesStopped || 0);

    if (els.homeKpiDust) els.homeKpiDust.textContent = dustStr;
    if (els.homeKpiPhishing) els.homeKpiPhishing.textContent = phishStr;
    if (els.homeKpiXss) els.homeKpiXss.textContent = xssStr;
    if (els.homeKpiDupes) els.homeKpiDupes.textContent = dupesStr;

    if (els.kpiDust) els.kpiDust.textContent = dustStr;
    if (els.kpiPhishing) els.kpiPhishing.textContent = phishStr;
    if (els.kpiXss) els.kpiXss.textContent = xssStr;
    if (els.kpiDupes) els.kpiDupes.textContent = dupesStr;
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
      primary.className = 'feed-primary tabular-nums';
      const amt = formatStroopsText(entry.amountStroops);
      const preview = entry.memoPreview ? ` · ${entry.memoPreview}` : '';
      primary.textContent = `${amt} Pi${preview}`;

      const sec = document.createElement('span');
      sec.className = 'feed-secondary';
      sec.textContent = `${entry.reason} · SHA-256 ${String(entry.memoHash || entry.txHash || '').slice(0, 10)}`;

      left.appendChild(primary);
      left.appendChild(sec);

      const badge = document.createElement('span');
      badge.className = 'badge-tag tag-red';
      badge.textContent = 'Blocked';

      row.appendChild(left);
      row.appendChild(badge);
      els.quarantineFeed.appendChild(row);
    });
  }

  function renderHomeStreakTop3(snap) {
    if (!els.homeStreakList || !snap || !snap.wall) return;
    const list = Array.isArray(snap.wall.supporters) ? snap.wall.supporters : [];
    clearChildren(els.homeStreakList);

    if (list.length === 0) {
      const row = document.createElement('div');
      row.className = 'streak-mini-row';
      const msg = document.createElement('span');
      msg.className = 'feed-secondary';
      msg.textContent = snap.mode === 'sim'
        ? 'Trigger a verified tip to populate the 30-day streak wall.'
        : 'No verified Mainnet supporters recorded yet.';
      row.appendChild(msg);
      els.homeStreakList.appendChild(row);
      return;
    }

    list.slice(0, 3).forEach((sup, idx) => {
      const row = document.createElement('div');
      row.className = 'streak-mini-row';

      const left = document.createElement('div');
      left.className = 'streak-mini-left';

      const rank = document.createElement('span');
      rank.className = idx === 0 ? 'rank-badge is-top tabular-nums' : 'rank-badge tabular-nums';
      rank.textContent = String(idx + 1);

      const handle = document.createElement('span');
      handle.className = 'streak-handle';
      handle.textContent = sup.senderHandle || sup.shortAddress;

      const streak = document.createElement('span');
      streak.className = idx < 2 ? 'streak-pill is-emerald tabular-nums' : 'streak-pill tabular-nums';
      const count = Number(sup.streakCount || 1);
      streak.textContent = count > 1 ? `${count}x Streak` : '30d Active';

      left.appendChild(rank);
      left.appendChild(handle);
      left.appendChild(streak);

      const amt = document.createElement('span');
      amt.className = idx === 0 ? 'streak-amt is-top tabular-nums' : 'streak-amt tabular-nums';
      amt.textContent = `${sup.rolling30dPi} Pi`;

      row.appendChild(left);
      row.appendChild(amt);
      els.homeStreakList.appendChild(row);
    });
  }

  function renderSupporterWall(snap) {
    if (!snap || !snap.wall) return;
    renderHomeStreakTop3(snap);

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
          ? 'No supporters in this demo session yet. Trigger a verified tip in Control Room or Shield Telemetry.'
          : 'No live Mainnet tips recorded yet. Configure your public G... key in Stream Settings.';
      els.supporterList.appendChild(empty);
      return;
    }

    list.slice(0, 12).forEach((sup) => {
      const row = document.createElement('div');
      row.className = 'supporter-row';

      const left = document.createElement('div');
      left.className = 'supporter-left';

      const top = document.createElement('div');
      top.className = 'supporter-top';

      const tier = document.createElement('span');
      const rawTier = String(sup.tier || 'SUPPORTER');
      tier.className = `tier-badge tier-${rawTier.toLowerCase()}`;
      tier.textContent = rawTier.charAt(0) + rawTier.slice(1).toLowerCase();
      top.appendChild(tier);

      if (sup.senderHandle) {
        const handle = document.createElement('span');
        handle.className = 'supporter-name';
        handle.textContent = sup.senderHandle;
        top.appendChild(handle);
      }

      const addr = document.createElement('span');
      addr.className = 'supporter-addr';
      addr.textContent = sup.shortAddress;
      top.appendChild(addr);

      const meta = document.createElement('span');
      meta.className = 'feed-secondary';
      meta.textContent = `${sup.streakCount}x 30-day streak · ${sup.renewalLabel}`;

      left.appendChild(top);
      left.appendChild(meta);

      const right = document.createElement('div');
      right.className = 'supporter-right';

      const amt = document.createElement('span');
      amt.className = 'supporter-amount';
      amt.textContent = `${sup.rolling30dPi} Pi`;

      const link = document.createElement('a');
      link.className = 'explorer-link';
      link.href = sup.explorerUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Pi BlockExplorer';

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

    // Always keep img fallback src in sync first
    if (els.homeReceiveQrImg) els.homeReceiveQrImg.src = qrUrl;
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

      [els.homeQrBox, els.exportQrBox].forEach((container) => {
        if (!container) return;
        const imported = document.importNode(svgRoot, true);
        imported.setAttribute('class', 'qr-svg');
        clearChildren(container);
        container.appendChild(imported);
      });
      state.renderedQrKey = cacheKey;
    } catch {
      // Keep <img> fallback intact on transient network failure
    }
  }

  function renderQrAndExports(snap) {
    if (!snap) return;
    const mode = snap.mode;
    const activeAddr = snap.activeAddress || '';

    if (els.homeQrScopeLabel) {
      els.homeQrScopeLabel.textContent = mode === 'sim' ? 'Pi Mainnet Public Key (Demo)' : 'Pi Mainnet Public Key';
    }
    if (els.homeReceiveAddress) {
      els.homeReceiveAddress.textContent = activeAddr
        ? shortenKeyForCard(activeAddr)
        : 'Set G... key in Stream Settings';
      els.homeReceiveAddress.title = activeAddr || '';
    }

    if (els.qrScopeLabel) {
      els.qrScopeLabel.textContent =
        mode === 'sim'
          ? 'Demo Public Receive Address (56 chars)'
          : 'Pi Mainnet Public Receive Address (56 chars)';
    }
    if (els.receiveAddressText) {
      els.receiveAddressText.textContent =
        activeAddr || 'Configure your G... address in Stream Settings';
    }

    hydrateInlineQrSvgs(mode, activeAddr);

    if (els.exportHtmlLink) {
      els.exportHtmlLink.href = `/api/export/supporters.html?mode=${encodeURIComponent(mode)}&download=1`;
    }
    if (els.exportSvgLink) {
      els.exportSvgLink.href = `/api/export/supporters-badge.svg?mode=${encodeURIComponent(mode)}&download=1`;
    }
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

    renderModeAndStatus(snap);
    renderQueue(snap.queue);
    renderShieldTelemetry(snap);
    renderSupporterWall(snap);
    renderQrAndExports(snap);
    renderScenarios(snap.scenarios);
    if (snap.firehose) renderFirehose(snap.firehose);
    relayToStageIframes('pw:snapshot', snap);

    if (snap.previewMode === false) {
      if (els.modeSimBtn) els.modeSimBtn.disabled = true;
      if (els.testTipBtn) {
        els.testTipBtn.disabled = true;
        els.testTipBtn.title = 'Enable PREVIEW_MODE=true to run simulated tips';
      }
      if (els.firehoseToggleBtn) {
        els.firehoseToggleBtn.disabled = true;
        els.firehoseToggleBtn.title = 'Enable PREVIEW_MODE=true to subscribe to Live Mainnet Firehose';
      }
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

  // Raw attacker payload fragments that must never reach an OBS overlay.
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
      els.autostreamToggleBtn.classList.toggle('is-on', state.autoStream);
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

  function openSettingsModal() {
    const snap = state.liveSnapshot || state.simSnapshot;
    const cfg = snap && snap.settings;
    if (cfg) {
      els.inCreator.value = cfg.creatorAddress || '';
      els.inTitle.value = cfg.campaignTitle || '';
      els.inGoal.value = cfg.goalTargetPi || '500.00';
      els.inMinAlert.value = cfg.minAlertPi || '0.10';
      els.inDust.value = cfg.dustQuarantinePi || '0.0010000';
      els.inDuration.value = String(cfg.alertDurationMs || 5000);
      els.inBanned.value = cfg.bannedWordsCsv || '';
    }
    els.settingsError.hidden = true;
    els.settingsSuccess.hidden = true;
    els.settingsModal.hidden = false;
  }

  function closeSettingsModal() {
    els.settingsModal.hidden = true;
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
    els.settingsError.hidden = true;
    els.settingsSuccess.hidden = true;

    const secretViolation = checkSettingsFormForSecrets();
    if (secretViolation) {
      els.settingsError.textContent = secretViolation;
      els.settingsError.hidden = false;
      return;
    }

    try {
      const res = await apiPost('/api/settings', {
        creatorAddress: els.inCreator.value.trim(),
        campaignTitle: els.inTitle.value.trim(),
        goalTargetPi: els.inGoal.value.trim(),
        minAlertPi: els.inMinAlert.value.trim(),
        dustQuarantinePi: els.inDust.value.trim(),
        alertDurationMs: Number.parseInt(els.inDuration.value, 10),
        bannedWords: els.inBanned.value.trim(),
      });
      if (res.state) {
        state.liveSnapshot = res.state;
        state.renderedQrKey = '';
        renderActiveView();
      }
      els.settingsSuccess.textContent = 'Stream settings saved.';
      els.settingsSuccess.hidden = false;
      setTimeout(closeSettingsModal, 700);
    } catch (err) {
      els.settingsError.textContent = err.message;
      els.settingsError.hidden = false;
    }
  }

  function bindEvents() {
    els.navTabs.forEach((tab) => {
      tab.addEventListener('click', () => switchView(tab.dataset.view));
    });

    if (els.brandLink) {
      els.brandLink.addEventListener('click', (ev) => {
        ev.preventDefault();
        switchView('control-room');
      });
    }

    if (els.gotoSafetyBtn) {
      els.gotoSafetyBtn.addEventListener('click', () => switchView('safety'));
    }

    if (els.gotoStreakBtn) {
      els.gotoStreakBtn.addEventListener('click', () => switchView('streak-wall'));
    }

    if (els.modeLiveBtn) {
      els.modeLiveBtn.addEventListener('click', () => switchMode('live'));
    }

    if (els.modeSimBtn) {
      els.modeSimBtn.addEventListener('click', () => switchMode('sim'));
    }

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

    if (els.testTipBtn) {
      els.testTipBtn.addEventListener('click', () => {
        if (currentMode() !== 'sim') {
          switchMode('sim');
        }
        runScenario('normal_tip', 'Normal Verified Tip');
      });
    }

    els.copyRouteButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const route = btn.dataset.copyRoute || '/overlay/alerts';
        const suffix = currentMode() === 'sim' ? '?mode=sim' : '';
        copyText(`${window.location.origin}${route}${suffix}`, btn, 'Copy URL', 'Copied!');
      });
    });

    const handleCopyAddress = (labelEl) => {
      const snap = currentSnapshot();
      const addr = (snap && snap.activeAddress) || '';
      if (!addr) return;
      copyText(addr, labelEl, 'Copy Address', 'Copied');
    };

    if (els.copyAddrBtn) {
      els.copyAddrBtn.addEventListener('click', () => handleCopyAddress(els.copyAddrLabel));
    }

    if (els.homeCopyAddrBtn) {
      els.homeCopyAddrBtn.addEventListener('click', () => handleCopyAddress(els.homeCopyAddrLabel));
    }

    if (els.panicHideBtn) {
      els.panicHideBtn.addEventListener('click', () => queueAction('panic_toggle'));
    }

    if (els.btnSkip) els.btnSkip.addEventListener('click', () => queueAction('skip'));
    if (els.btnReplay) els.btnReplay.addEventListener('click', () => queueAction('replay'));
    if (els.btnPause) els.btnPause.addEventListener('click', () => queueAction('toggle_pause'));

    if (els.autostreamToggleBtn) {
      els.autostreamToggleBtn.addEventListener('click', () => {
        state.autoStream = !state.autoStream;
        renderModeAndStatus(currentSnapshot());
        syncAutoStreamTimer();
      });
    }

    if (els.firehoseToggleBtn) {
      els.firehoseToggleBtn.addEventListener('click', toggleFirehose);
    }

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
    if (els.closeSettingsBtn) els.closeSettingsBtn.addEventListener('click', closeSettingsModal);
    if (els.cancelSettingsBtn) els.cancelSettingsBtn.addEventListener('click', closeSettingsModal);
    if (els.settingsModal) {
      els.settingsModal.addEventListener('click', (ev) => {
        if (ev.target === els.settingsModal) closeSettingsModal();
      });
    }
    if (els.settingsForm) {
      els.settingsForm.addEventListener('submit', handleSettingsSubmit);
    }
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
