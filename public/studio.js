/**
 * PatronWall v1.1.0 Studio Client Controller.
 * 100% textContent and DOM element creation APIs (ZERO unsafe DOM sinks).
 */
(function () {
  'use strict';

  const AUTO_STREAM_INTERVAL_MS = 5200;

  const state = {
    activeMode: 'sim', // 'sim' (live demo broadcast on load) | 'live' (Pi Mainnet)
    activeView: 'control-room', // 'control-room' | 'safety' | 'streak-wall' | 'qr-export'
    stageBg: 'dark',
    autoStream: true,
    autoStreamTimer: null,
    autoStreamInFlight: false,
    liveSnapshot: null,
    simSnapshot: null,
    firehoseSnapshot: null,
    liveEs: null,
    simEs: null,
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

    sourceDot: document.getElementById('source-dot'),
    sourceTitle: document.getElementById('source-title'),
    sourceSub: document.getElementById('source-sub'),
    modeToggleBtn: document.getElementById('mode-toggle-btn'),
    modeToggleLabel: document.getElementById('mode-toggle-label'),

    stagePanicBtn: document.getElementById('stage-panic-btn'),
    stagePanicLabel: document.getElementById('stage-panic-label'),
    panicVeil: document.getElementById('panic-veil'),

    obsMonitor: document.getElementById('obs-monitor'),
    bgButtons: Array.from(document.querySelectorAll('[data-stage-bg]')),
    obsRouteSelect: document.getElementById('obs-route-select'),
    copyObsBtn: document.getElementById('copy-obs-btn'),
    copyObsLabel: document.getElementById('copy-obs-label'),
    copyRouteButtons: Array.from(document.querySelectorAll('[data-copy-route]')),

    iframeGoal: document.getElementById('stage-iframe-goal'),
    iframeAlerts: document.getElementById('stage-iframe-alerts'),
    iframeTicker: document.getElementById('stage-iframe-ticker'),
    stageModeCaption: document.getElementById('stage-mode-caption'),
    stageGoalCaption: document.getElementById('stage-goal-caption'),

    queueMeta: document.getElementById('queue-meta'),
    queueNowPlaying: document.getElementById('queue-now-playing'),
    queueStateTag: document.getElementById('queue-state-tag'),
    queueProgress: document.getElementById('queue-progress'),
    btnSkip: document.getElementById('btn-skip'),
    btnReplay: document.getElementById('btn-replay'),
    btnPause: document.getElementById('btn-pause'),

    sidecarDemoPanel: document.getElementById('sidecar-demo-panel'),
    sidecarLivePanel: document.getElementById('sidecar-live-panel'),
    autostreamToggleBtn: document.getElementById('autostream-toggle-btn'),
    quickTipBtn: document.getElementById('quick-tip-btn'),
    quickStreakBtn: document.getElementById('quick-streak-btn'),
    gotoSafetyBtn: document.getElementById('goto-safety-btn'),
    recentTipsList: document.getElementById('recent-tips-list'),

    liveStreamStatus: document.getElementById('live-stream-status'),
    firehoseToggleBtn: document.getElementById('firehose-toggle-btn'),
    firehoseToggleLabel: document.getElementById('firehose-toggle-label'),
    fhScanned: document.getElementById('fh-scanned'),
    fhBlocked: document.getElementById('fh-blocked'),
    firehoseFeed: document.getElementById('firehose-feed'),

    scenarioGrid: document.getElementById('scenario-grid'),
    simResetBtn: document.getElementById('sim-reset-btn'),
    simFeedback: document.getElementById('sim-feedback'),

    kpiDust: document.getElementById('kpi-dust'),
    kpiPhishing: document.getElementById('kpi-phishing'),
    kpiXss: document.getElementById('kpi-xss'),
    kpiDupes: document.getElementById('kpi-dupes'),
    shieldScopeTag: document.getElementById('shield-scope-tag'),
    quarantineFeed: document.getElementById('quarantine-feed'),

    wallSummaryPill: document.getElementById('wall-summary-pill'),
    supporterList: document.getElementById('supporter-list'),

    receiveQrImg: document.getElementById('receive-qr-img'),
    qrScopeLabel: document.getElementById('qr-scope-label'),
    receiveAddressText: document.getElementById('receive-address-text'),
    copyAddrBtn: document.getElementById('copy-addr-btn'),
    copyAddrLabel: document.getElementById('copy-addr-label'),
    exportHtmlLink: document.getElementById('export-html-link'),
    exportSvgLink: document.getElementById('export-svg-link'),

    openSettingsBtn: document.getElementById('open-settings-btn'),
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

  function renderSourceBar(snap) {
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

    if (isSim) {
      if (els.sourceDot) els.sourceDot.classList.remove('is-idle');
      if (els.sourceTitle) els.sourceTitle.textContent = 'Live Demo Broadcast';
      if (els.sourceSub) {
        els.sourceSub.textContent = state.autoStream
          ? 'Auto-streaming supporter tips onto the OBS stage'
          : 'Demo broadcast paused · click a trigger to fire an alert';
      }
      if (els.modeToggleLabel) els.modeToggleLabel.textContent = 'Switch to Live Mainnet';
      if (els.modeToggleBtn) els.modeToggleBtn.classList.remove('is-mainnet');
    } else {
      const liveConnected = h.status === 'LIVE' || (fh && fh.status === 'LIVE');
      if (els.sourceDot) els.sourceDot.classList.toggle('is-idle', !liveConnected);
      if (els.sourceTitle) els.sourceTitle.textContent = 'Live Pi Mainnet';
      if (els.sourceSub) {
        els.sourceSub.textContent = liveConnected
          ? 'Connected to live Pi Mainnet payments'
          : 'Read-only live Pi Mainnet stream ready to connect';
      }
      if (els.modeToggleLabel) els.modeToggleLabel.textContent = 'Switch to Demo Stage';
      if (els.modeToggleBtn) els.modeToggleBtn.classList.add('is-mainnet');
    }

    if (els.sidecarDemoPanel) els.sidecarDemoPanel.hidden = !isSim;
    if (els.sidecarLivePanel) els.sidecarLivePanel.hidden = isSim;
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
    if (els.queueMeta) {
      els.queueMeta.textContent = q.queuedCount > 0
        ? `${q.queuedCount} waiting · ${durSec}s`
        : `${durSec}s display`;
    }

    if (q.current) {
      const who = q.current.senderHandle || q.current.shortFrom || 'Supporter';
      if (els.queueNowPlaying) {
        els.queueNowPlaying.textContent = `${who} · +${q.current.amountPi} Pi`;
      }
      const pct = Math.min(100, Math.round(((q.elapsedMs || 0) / (q.durationMs || 5000)) * 100));
      if (els.queueProgress) {
        els.queueProgress.style.width = `${Math.max(18, pct)}%`;
      }
    } else if (currentMode() === 'sim') {
      if (els.queueNowPlaying) els.queueNowPlaying.textContent = 'Next supporter tip arriving...';
      if (els.queueProgress) els.queueProgress.style.width = '18%';
    } else {
      if (els.queueNowPlaying) els.queueNowPlaying.textContent = 'Listening for incoming tips';
      if (els.queueProgress) els.queueProgress.style.width = '0%';
    }

    const paused = Boolean(q.paused);
    const hidden = Boolean(q.panicHidden);

    if (els.queueStateTag) {
      els.queueStateTag.textContent = hidden ? 'Hidden' : paused ? 'Paused' : 'Live';
      els.queueStateTag.classList.toggle('is-live', !hidden && !paused);
    }
    if (els.btnPause) {
      els.btnPause.textContent = paused ? 'Resume' : 'Pause';
    }
    if (els.panicVeil) {
      els.panicVeil.hidden = !hidden;
    }
    if (els.stagePanicBtn) {
      els.stagePanicBtn.classList.toggle('is-active', hidden);
      els.stagePanicBtn.setAttribute('aria-pressed', hidden ? 'true' : 'false');
    }
    if (els.stagePanicLabel) {
      els.stagePanicLabel.textContent = hidden ? 'Restore Overlays' : 'Panic Hide';
    }
  }

  function renderRecentTips(snap) {
    if (!els.recentTipsList || !snap) return;
    const verified = (Array.isArray(snap.recentEvents) ? snap.recentEvents : [])
      .filter((ev) => ev.status === 'verified')
      .slice(0, 4);

    if (verified.length === 0) return;

    clearChildren(els.recentTipsList);
    verified.forEach((ev) => {
      const row = document.createElement('div');
      row.className = 'recent-row';

      const main = document.createElement('div');
      main.className = 'recent-main';

      const sender = document.createElement('span');
      sender.className = 'recent-sender';
      sender.textContent = ev.senderHandle || ev.shortFrom;

      const memo = document.createElement('span');
      memo.className = 'recent-memo';
      memo.textContent = ev.displayMemo || 'Direct Pi tip';

      main.appendChild(sender);
      main.appendChild(memo);

      const amt = document.createElement('span');
      amt.className = 'recent-amt';
      amt.textContent = `+${ev.amountPi} Pi`;

      row.appendChild(main);
      row.appendChild(amt);
      els.recentTipsList.appendChild(row);
    });
  }

  function renderFirehose(fh) {
    if (!fh) return;
    state.firehoseSnapshot = fh;

    const active = fh.status === 'LIVE' || fh.status === 'CONNECTING' || fh.status === 'DEGRADED';
    if (els.firehoseToggleLabel) {
      els.firehoseToggleLabel.textContent = active ? 'Stop Live Stream' : 'Start Live Stream';
    }
    if (els.liveStreamStatus) {
      els.liveStreamStatus.textContent = fh.status === 'LIVE'
        ? `Connected${fh.lastLedger > 0 ? ` · Ledger ${fh.lastLedger}` : ''}`
        : active
          ? 'Connecting...'
          : 'Ready';
    }
    if (els.firehoseToggleBtn) {
      els.firehoseToggleBtn.classList.toggle('btn-accent', !active);
      els.firehoseToggleBtn.classList.toggle('btn-subtle', active);
    }

    if (els.fhScanned) els.fhScanned.textContent = String(fh.totalScanned || 0);
    if (els.fhBlocked) {
      els.fhBlocked.textContent = String((fh.dustBlocked || 0) + (fh.phishingUrlBlocked || 0));
    }

    if (!els.firehoseFeed) return;
    clearChildren(els.firehoseFeed);
    const items = Array.isArray(fh.recentItems) ? fh.recentItems : [];
    if (items.length === 0) {
      const row = document.createElement('div');
      row.className = 'firehose-row';
      const txt = document.createElement('span');
      txt.className = 'firehose-row-text';
      txt.textContent = active
        ? 'Connected to Pi Mainnet. Waiting for the next ledger payments...'
        : 'Click Start Live Stream to inspect live Pi Mainnet payments.';
      row.appendChild(txt);
      els.firehoseFeed.appendChild(row);
      return;
    }

    items.slice(0, 10).forEach((item) => {
      const row = document.createElement('div');
      row.className = 'firehose-row';

      const txt = document.createElement('span');
      txt.className = 'firehose-row-text';
      const piVal = formatStroopsText(item.amountStroops);
      const memoPart = item.rawMemoPreview ? ` · ${item.rawMemoPreview}` : '';
      txt.textContent = `${piVal} Pi${memoPart}`;

      const badge = document.createElement('span');
      if (item.status === 'quarantined_spam' || item.memoFiltered) {
        badge.className = 'badge-tag tag-red';
        badge.textContent = 'Filtered';
      } else {
        badge.className = 'badge-tag tag-neutral';
        badge.textContent = 'Verified';
      }

      row.appendChild(txt);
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
      primary.className = 'feed-primary';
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
          ? 'No supporters in this demo session yet. Trigger a tip in Control Room or Safety.'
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

  function renderQrAndExports(snap) {
    if (!snap) return;
    const mode = snap.mode;
    const activeAddr = snap.activeAddress || '';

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
    if (els.receiveQrImg) {
      els.receiveQrImg.src = `/api/qr.svg?mode=${encodeURIComponent(mode)}&k=${encodeURIComponent(activeAddr.slice(-8) || 'init')}`;
    }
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

  function renderActiveView() {
    const snap = currentSnapshot();
    if (!snap) return;

    const mode = snap.mode;
    if (els.stageModeCaption) {
      els.stageModeCaption.textContent =
        mode === 'sim'
          ? 'Live preview of OBS alerts, goal bar, and supporter ticker'
          : 'Live Pi Mainnet creator overlay preview';
    }
    if (snap.goal && els.stageGoalCaption) {
      els.stageGoalCaption.textContent =
        `Goal: ${snap.goal.currentPi} / ${snap.goal.targetPi} Pi (${snap.goal.percentDisplay}%)`;
    }

    renderSourceBar(snap);
    renderQueue(snap.queue);
    renderRecentTips(snap);
    renderShieldTelemetry(snap);
    renderSupporterWall(snap);
    renderQrAndExports(snap);
    renderScenarios(snap.scenarios);
    if (snap.firehose) renderFirehose(snap.firehose);

    if (snap.previewMode === false) {
      if (els.modeToggleBtn) els.modeToggleBtn.hidden = true;
      if (els.firehoseToggleBtn) {
        els.firehoseToggleBtn.disabled = true;
        els.firehoseToggleBtn.title = 'Enable PREVIEW_MODE=true to subscribe to Live Mainnet stream';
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
    syncStageIframes();
    renderActiveView();
    syncAutoStreamTimer();
  }

  function setStageBg(mode) {
    state.stageBg = mode;
    if (els.obsMonitor) {
      els.obsMonitor.classList.remove('bg-chroma', 'bg-grid');
      if (mode === 'chroma') els.obsMonitor.classList.add('bg-chroma');
      if (mode === 'grid') els.obsMonitor.classList.add('bg-grid');
    }

    els.bgButtons.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.stageBg === mode);
    });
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
      renderSourceBar(currentSnapshot());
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

    if (els.modeToggleBtn) {
      els.modeToggleBtn.addEventListener('click', () => {
        switchMode(currentMode() === 'sim' ? 'live' : 'sim');
      });
    }

    els.bgButtons.forEach((btn) => {
      btn.addEventListener('click', () => setStageBg(btn.dataset.stageBg));
    });

    if (els.copyObsBtn) {
      els.copyObsBtn.addEventListener('click', () => {
        const route = (els.obsRouteSelect && els.obsRouteSelect.value) || '/overlay/alerts';
        const suffix = currentMode() === 'sim' ? '?mode=sim' : '';
        const fullUrl = `${window.location.origin}${route}${suffix}`;
        copyText(fullUrl, els.copyObsLabel, 'Copy OBS URL', 'Copied!');
      });
    }

    els.copyRouteButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const route = btn.dataset.copyRoute || '/overlay/alerts';
        const suffix = currentMode() === 'sim' ? '?mode=sim' : '';
        copyText(`${window.location.origin}${route}${suffix}`, btn, 'Copy URL', 'Copied!');
      });
    });

    if (els.copyAddrBtn) {
      els.copyAddrBtn.addEventListener('click', () => {
        const snap = currentSnapshot();
        const addr = (snap && snap.activeAddress) || '';
        if (!addr) return;
        copyText(addr, els.copyAddrLabel, 'Copy Address', 'Copied!');
      });
    }

    if (els.stagePanicBtn) {
      els.stagePanicBtn.addEventListener('click', () => queueAction('panic_toggle'));
    }

    if (els.btnSkip) els.btnSkip.addEventListener('click', () => queueAction('skip'));
    if (els.btnReplay) els.btnReplay.addEventListener('click', () => queueAction('replay'));
    if (els.btnPause) els.btnPause.addEventListener('click', () => queueAction('toggle_pause'));

    if (els.autostreamToggleBtn) {
      els.autostreamToggleBtn.addEventListener('click', () => {
        state.autoStream = !state.autoStream;
        renderSourceBar(currentSnapshot());
        syncAutoStreamTimer();
      });
    }

    if (els.quickTipBtn) {
      els.quickTipBtn.addEventListener('click', () => runScenario('normal_tip', 'Normal Verified Tip'));
    }
    if (els.quickStreakBtn) {
      els.quickStreakBtn.addEventListener('click', () => runScenario('gold_streak', '30-Day Gold Streak'));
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

    if (els.openSettingsBtn) els.openSettingsBtn.addEventListener('click', openSettingsModal);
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
    state.liveEs = new EventSource('/api/overlay/stream?mode=live');
    state.liveEs.addEventListener('snapshot', (ev) => {
      try {
        state.liveSnapshot = JSON.parse(ev.data);
        if (currentMode() === 'live') renderActiveView();
      } catch {}
    });
    state.liveEs.addEventListener('queue', (ev) => {
      try {
        const q = JSON.parse(ev.data);
        if (state.liveSnapshot) state.liveSnapshot.queue = q;
        if (currentMode() === 'live') renderQueue(q);
      } catch {}
    });
    state.liveEs.addEventListener('horizon', (ev) => {
      try {
        const h = JSON.parse(ev.data);
        if (state.liveSnapshot) state.liveSnapshot.horizon = h;
        if (currentMode() === 'live') renderSourceBar(state.liveSnapshot);
      } catch {}
    });
    state.liveEs.addEventListener('firehose', (ev) => {
      try {
        const fh = JSON.parse(ev.data);
        renderFirehose(fh);
        if (currentMode() === 'live') renderSourceBar(state.liveSnapshot);
      } catch {}
    });

    if (state.liveSnapshot && state.liveSnapshot.previewMode !== false) {
      state.simEs = new EventSource('/api/overlay/stream?mode=sim');
      state.simEs.addEventListener('snapshot', (ev) => {
        try {
          state.simSnapshot = JSON.parse(ev.data);
          if (currentMode() === 'sim') renderActiveView();
        } catch {}
      });
      state.simEs.addEventListener('queue', (ev) => {
        try {
          const q = JSON.parse(ev.data);
          if (state.simSnapshot) state.simSnapshot.queue = q;
          if (currentMode() === 'sim') renderQueue(q);
        } catch {}
      });
    }
  }

  async function init() {
    bindEvents();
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
