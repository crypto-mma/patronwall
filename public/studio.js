/**
 * PatronWall Studio Client Controller.
 * 100% textContent and DOM element creation APIs (ZERO unsafe DOM sinks).
 */
(function () {
  'use strict';

  const state = {
    activeTab: 'firehose', // 'firehose' (uses live overlays) | 'sim' (uses isolated sim overlays)
    stageBg: 'dark',
    liveSnapshot: null,
    simSnapshot: null,
    firehoseSnapshot: null,
    liveEs: null,
    simEs: null,
  };

  const els = {
    horizonPill: document.getElementById('horizon-status-pill'),
    horizonText: document.getElementById('horizon-status-text'),
    topModePill: document.getElementById('top-mode-pill'),
    degradedBanner: document.getElementById('degraded-banner'),
    degradedDetail: document.getElementById('degraded-detail'),

    topPanicBtn: document.getElementById('top-panic-btn'),
    topPanicLabel: document.getElementById('top-panic-label'),
    stagePanicBtn: document.getElementById('stage-panic-btn'),
    stagePanicLabel: document.getElementById('stage-panic-label'),
    mobilePanicBtn: document.getElementById('mobile-panic-btn'),
    mobilePanicLabel: document.getElementById('mobile-panic-label'),
    panicVeil: document.getElementById('panic-veil'),

    obsMonitor: document.getElementById('obs-monitor'),
    bgButtons: Array.from(document.querySelectorAll('[data-stage-bg]')),
    obsRouteSelect: document.getElementById('obs-route-select'),
    copyObsBtn: document.getElementById('copy-obs-btn'),
    copyObsLabel: document.getElementById('copy-obs-label'),

    iframeGoal: document.getElementById('stage-iframe-goal'),
    iframeAlerts: document.getElementById('stage-iframe-alerts'),
    iframeTicker: document.getElementById('stage-iframe-ticker'),
    stageModeCaption: document.getElementById('stage-mode-caption'),
    stageGoalCaption: document.getElementById('stage-goal-caption'),

    fifoMeta: document.getElementById('fifo-meta'),
    fifoNowPlaying: document.getElementById('fifo-now-playing'),
    fifoStateTag: document.getElementById('fifo-state-tag'),
    fifoProgress: document.getElementById('fifo-progress'),
    btnSkip: document.getElementById('btn-skip'),
    btnReplay: document.getElementById('btn-replay'),
    btnPause: document.getElementById('btn-pause'),
    mobileSkipBtn: document.getElementById('mobile-skip-btn'),
    mobilePauseBtn: document.getElementById('mobile-pause-btn'),

    tabFirehose: document.getElementById('tab-firehose'),
    tabSim: document.getElementById('tab-sim'),
    panelFirehose: document.getElementById('panel-firehose'),
    panelSim: document.getElementById('panel-sim'),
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
    return state.activeTab === 'sim' ? 'sim' : 'live';
  }

  function currentSnapshot() {
    return currentMode() === 'sim' ? state.simSnapshot : state.liveSnapshot;
  }

  function clearChildren(node) {
    while (node && node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function formatShortTime(isoStr) {
    if (!isoStr) return '--:--:-- UTC';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '--:--:-- UTC';
    return `${d.toISOString().slice(11, 19)} UTC`;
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

  function renderHorizonStatus(horizon, firehose) {
    const h = horizon || { status: 'IDLE' };
    const fh = firehose || state.firehoseSnapshot;
    const isDegraded = h.status === 'DEGRADED' || (fh && fh.status === 'DEGRADED');

    els.horizonPill.classList.remove('is-degraded', 'is-idle');

    if (isDegraded) {
      els.horizonPill.classList.add('is-degraded');
      const errSource = h.status === 'DEGRADED' ? h : fh;
      els.horizonText.textContent = `HORIZON DEGRADED · Last ${formatShortTime(errSource.lastEventUtc)}`;
      els.degradedBanner.hidden = false;
      els.degradedDetail.textContent =
        `Error: ${errSource.lastError || 'Stream disconnected'} | Last event: ${errSource.lastEventUtc || 'none'} | Auto-reconnecting with cursor backfill`;
      return;
    }

    els.degradedBanner.hidden = true;
    if (h.status === 'LIVE') {
      const ledgerStr = h.lastLedger > 0 ? ` · Ledger ${h.lastLedger}` : '';
      els.horizonText.textContent = `HORIZON SSE LIVE${ledgerStr} · ${formatShortTime(h.lastEventUtc)}`;
    } else if (h.status === 'BACKFILLING') {
      els.horizonText.textContent = 'HORIZON BACKFILLING SILENTLY...';
    } else if (fh && fh.status === 'LIVE') {
      const ledgerStr = fh.lastLedger > 0 ? ` · Ledger ${fh.lastLedger}` : '';
      els.horizonText.textContent = `MAINNET FIREHOSE LIVE${ledgerStr}`;
    } else {
      els.horizonPill.classList.add('is-idle');
      els.horizonText.textContent = 'HORIZON STANDBY · ZERO-SECRET';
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
    els.fifoMeta.textContent = `${q.queuedCount || 0} QUEUED · ${durSec}s`;

    if (q.current) {
      els.fifoNowPlaying.textContent = `NOW PLAYING: ${q.current.shortFrom} (+${q.current.amountPi} Pi)`;
      const pct = Math.min(100, Math.round(((q.elapsedMs || 0) / (q.durationMs || 5000)) * 100));
      els.fifoProgress.style.width = `${Math.max(12, pct)}%`;
    } else {
      els.fifoNowPlaying.textContent = 'STANDBY · Broadcast Shield Armed';
      els.fifoProgress.style.width = '0%';
    }

    const paused = Boolean(q.paused);
    const hidden = Boolean(q.panicHidden);

    els.fifoStateTag.textContent = hidden ? 'PANIC HIDDEN' : paused ? 'PAUSED' : 'ON AIR';
    els.btnPause.textContent = paused ? 'Resume Queue' : 'Pause Queue';
    els.mobilePauseBtn.textContent = paused ? 'Resume Queue' : 'Pause Queue';

    els.panicVeil.hidden = !hidden;
    els.topPanicBtn.classList.toggle('is-active', hidden);
    els.stagePanicBtn.classList.toggle('is-active', hidden);
    els.mobilePanicBtn.classList.toggle('is-active', hidden);

    els.topPanicLabel.textContent = hidden ? 'Restore Overlay' : 'Panic Hide';
    els.stagePanicLabel.textContent = hidden ? 'RESTORE OVERLAYS' : 'PANIC HIDE OVERLAY';
    els.mobilePanicLabel.textContent = hidden ? 'OVERLAYS HIDDEN (TAP TO RESTORE)' : 'PANIC HIDE OVERLAY';
  }

  function renderFirehose(fh) {
    if (!fh) return;
    state.firehoseSnapshot = fh;

    const active = fh.status === 'LIVE' || fh.status === 'CONNECTING' || fh.status === 'DEGRADED';
    els.firehoseToggleLabel.textContent = active ? 'Stop Live Firehose' : 'Subscribe Live Firehose';
    els.firehoseToggleBtn.classList.toggle('btn-cyan', !active);
    els.firehoseToggleBtn.classList.toggle('btn-ghost', active);

    els.fhScanned.textContent = String(fh.totalScanned || 0);
    els.fhBlocked.textContent = String((fh.dustBlocked || 0) + (fh.phishingUrlBlocked || 0));

    clearChildren(els.firehoseFeed);
    const items = Array.isArray(fh.recentItems) ? fh.recentItems : [];
    if (items.length === 0) {
      const row = document.createElement('div');
      row.className = 'firehose-row';
      const txt = document.createElement('span');
      txt.className = 'firehose-row-text';
      txt.textContent = active
        ? 'Connected to Pi Mainnet Horizon SSE (?join=transactions). Waiting for next ledger payments...'
        : 'Click Subscribe Live Firehose to inspect real Pi Mainnet payments & spam blocking.';
      row.appendChild(txt);
      els.firehoseFeed.appendChild(row);
      return;
    }

    items.slice(0, 12).forEach((item) => {
      const row = document.createElement('div');
      row.className = 'firehose-row';

      const txt = document.createElement('span');
      txt.className = 'firehose-row-text';
      const piVal = formatStroopsText(item.amountStroops);
      const memoPart = item.rawMemoPreview ? ` · ${item.rawMemoPreview}` : '';
      txt.textContent = `${piVal} Pi${memoPart}`;

      const badge = document.createElement('span');
      if (item.status === 'quarantined_spam' || item.memoFiltered) {
        badge.className = 'badge-tag tag-coral';
        badge.textContent = 'SHIELD BLOCKED';
      } else {
        badge.className = 'badge-tag tag-cyan';
        badge.textContent = 'VERIFIED';
      }

      row.appendChild(txt);
      row.appendChild(badge);
      els.firehoseFeed.appendChild(row);
    });
  }

  function renderShieldTelemetry(snap) {
    if (!snap || !snap.shield) return;
    const s = snap.shield;
    els.kpiDust.textContent = String(s.dustQuarantined || 0);
    els.kpiPhishing.textContent = String(s.phishingUrlBlocked || 0);
    els.kpiXss.textContent = `${Number(s.xssExposurePercent || 0)}%`;
    els.kpiDupes.textContent = String(s.replayDupesStopped || 0);
    els.shieldScopeTag.textContent = snap.mode === 'sim' ? 'SIMULATED SANDBOX' : 'LIVE LEDGER';

    clearChildren(els.quarantineFeed);
    const blocked = Array.isArray(s.recentBlocked) ? s.recentBlocked : [];
    if (blocked.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-note';
      empty.textContent = 'Zero quarantined spam or filtered memos recorded in this scope yet.';
      els.quarantineFeed.appendChild(empty);
      return;
    }

    blocked.slice(0, 5).forEach((entry) => {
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
      sec.textContent = `${entry.reason} · Hash ${String(entry.memoHash || entry.txHash || '').slice(0, 10)}`;

      left.appendChild(primary);
      left.appendChild(sec);

      const badge = document.createElement('span');
      badge.className = 'badge-tag tag-coral';
      badge.textContent = 'SHIELD BLOCKED';

      row.appendChild(left);
      row.appendChild(badge);
      els.quarantineFeed.appendChild(row);
    });
  }

  function renderSupporterWall(snap) {
    if (!snap || !snap.wall) return;
    const wall = snap.wall;
    els.wallSummaryPill.textContent = `ROLLING 30D · ${wall.active30dSupporters || 0} ACTIVE · ${wall.totalRolling30dPi || '0.00'} Pi`;

    clearChildren(els.supporterList);
    const list = Array.isArray(wall.supporters) ? wall.supporters : [];
    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-note';
      empty.textContent =
        snap.mode === 'sim'
          ? 'No simulated supporters yet. Click Normal Verified Tip or 30-Day Gold Streak above.'
          : 'No verified mainnet tips recorded yet. Configure your G... key via Go On Air or try Simulated Tip Studio.';
      els.supporterList.appendChild(empty);
      return;
    }

    list.slice(0, 8).forEach((sup) => {
      const row = document.createElement('div');
      row.className = 'supporter-row';

      const left = document.createElement('div');
      left.className = 'supporter-left';

      const top = document.createElement('div');
      top.className = 'supporter-top';

      const tier = document.createElement('span');
      tier.className = `tier-badge tier-${String(sup.tier || 'SUPPORTER').toLowerCase()}`;
      tier.textContent = String(sup.tier || 'SUPPORTER');

      const addr = document.createElement('span');
      addr.className = 'mono';
      addr.style.fontSize = '13px';
      addr.style.color = 'var(--paper)';
      addr.textContent = sup.shortAddress;

      top.appendChild(tier);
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

    els.qrScopeLabel.textContent =
      mode === 'sim'
        ? 'Simulated Sandbox Public Address (56-Char)'
        : 'Pi Mainnet Public Address (56-Char)';
    els.receiveAddressText.textContent =
      activeAddr || 'Configure your G... address via Go On Air';
    els.receiveQrImg.src = `/api/qr.svg?mode=${encodeURIComponent(mode)}&k=${encodeURIComponent(activeAddr.slice(-8) || 'init')}`;
    els.exportHtmlLink.href = `/api/export/supporters.html?mode=${encodeURIComponent(mode)}&download=1`;
    els.exportSvgLink.href = `/api/export/supporters-badge.svg?mode=${encodeURIComponent(mode)}&download=1`;
  }

  function renderScenarios(catalog) {
    if (!Array.isArray(catalog) || els.scenarioGrid.childElementCount > 0) return;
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
    els.stageModeCaption.textContent =
      mode === 'sim'
        ? 'STAGE FEED: SIMULATED TIP STUDIO (ISOLATED SANDBOX)'
        : 'STAGE FEED: LIVE CREATOR OVERLAYS (PI MAINNET)';
    if (snap.goal) {
      els.stageGoalCaption.textContent =
        `GOAL: ${snap.goal.currentPi} / ${snap.goal.targetPi} Pi (${snap.goal.percentDisplay}%)`;
    }

    renderHorizonStatus(snap.horizon, snap.firehose);
    renderQueue(snap.queue);
    renderShieldTelemetry(snap);
    renderSupporterWall(snap);
    renderQrAndExports(snap);
    renderScenarios(snap.scenarios);
    if (snap.firehose) renderFirehose(snap.firehose);

    // Disable Simulated & Firehose controls if PREVIEW_MODE=false
    if (snap.previewMode === false) {
      els.tabSim.disabled = true;
      els.tabSim.title = 'Enable PREVIEW_MODE=true to run Simulated Tip Studio';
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
    if (!els.iframeGoal.src.endsWith(targetGoal)) els.iframeGoal.src = targetGoal;
    if (!els.iframeAlerts.src.endsWith(targetAlerts)) els.iframeAlerts.src = targetAlerts;
    if (!els.iframeTicker.src.endsWith(targetTicker)) els.iframeTicker.src = targetTicker;
  }

  function switchTab(tab) {
    state.activeTab = tab === 'sim' ? 'sim' : 'firehose';
    const isSim = state.activeTab === 'sim';

    els.tabFirehose.classList.toggle('is-active', !isSim);
    els.tabFirehose.setAttribute('aria-selected', isSim ? 'false' : 'true');
    els.tabSim.classList.toggle('is-active', isSim);
    els.tabSim.setAttribute('aria-selected', isSim ? 'true' : 'false');

    els.panelFirehose.hidden = isSim;
    els.panelSim.hidden = !isSim;

    els.topModePill.textContent = isSim
      ? 'SIMULATED TIP STUDIO (ISOLATED)'
      : 'LIVE MAINNET FIREHOSE (READ-ONLY)';
    els.topModePill.classList.toggle('is-sim', isSim);

    syncStageIframes();
    renderActiveView();
  }

  function setStageBg(mode) {
    state.stageBg = mode;
    els.obsMonitor.classList.remove('bg-chroma', 'bg-grid');
    if (mode === 'chroma') els.obsMonitor.classList.add('bg-chroma');
    if (mode === 'grid') els.obsMonitor.classList.add('bg-grid');

    els.bgButtons.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.stageBg === mode);
    });
  }

  async function queueAction(action) {
    try {
      const res = await apiPost('/api/queue/action', { mode: currentMode(), action });
      if (res.queue) renderQueue(res.queue);
    } catch (err) {
      els.simFeedback.textContent = `Queue action error: ${err.message}`;
    }
  }

  async function runScenario(scenarioId, label) {
    els.simFeedback.textContent = `Running scenario: ${label}...`;
    try {
      const res = await apiPost('/api/sim/scenario', { scenarioId });
      if (res.state) {
        state.simSnapshot = res.state;
        renderActiveView();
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
      els.simFeedback.textContent = parts.join(' | ');
    } catch (err) {
      els.simFeedback.textContent = `Scenario failed: ${err.message}`;
    }
  }

  async function toggleFirehose() {
    const fh = state.firehoseSnapshot;
    const currentlyActive = fh && (fh.status === 'LIVE' || fh.status === 'CONNECTING' || fh.status === 'DEGRADED');
    try {
      const res = await apiPost('/api/firehose/subscribe', { active: !currentlyActive });
      if (res.firehose) renderFirehose(res.firehose);
      renderHorizonStatus(state.liveSnapshot?.horizon, res.firehose);
    } catch (err) {
      els.horizonText.textContent = `FIREHOSE ERROR: ${err.message}`;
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
      els.settingsSuccess.textContent = 'Broadcast Shield settings saved and armed.';
      els.settingsSuccess.hidden = false;
      setTimeout(closeSettingsModal, 700);
    } catch (err) {
      els.settingsError.textContent = err.message;
      els.settingsError.hidden = false;
    }
  }

  function bindEvents() {
    els.tabFirehose.addEventListener('click', () => switchTab('firehose'));
    els.tabSim.addEventListener('click', () => switchTab('sim'));

    els.bgButtons.forEach((btn) => {
      btn.addEventListener('click', () => setStageBg(btn.dataset.stageBg));
    });

    els.copyObsBtn.addEventListener('click', () => {
      const route = els.obsRouteSelect.value || '/overlay/alerts';
      const suffix = currentMode() === 'sim' ? '?mode=sim' : '';
      const fullUrl = `${window.location.origin}${route}${suffix}`;
      copyText(fullUrl, els.copyObsLabel, 'Copy OBS URL', 'Copied!');
    });

    els.copyAddrBtn.addEventListener('click', () => {
      const snap = currentSnapshot();
      const addr = (snap && snap.activeAddress) || '';
      if (!addr) return;
      copyText(addr, els.copyAddrLabel, 'Copy Address', 'Copied!');
    });

    els.topPanicBtn.addEventListener('click', () => queueAction('panic_toggle'));
    els.stagePanicBtn.addEventListener('click', () => queueAction('panic_toggle'));
    els.mobilePanicBtn.addEventListener('click', () => queueAction('panic_toggle'));

    els.btnSkip.addEventListener('click', () => queueAction('skip'));
    els.mobileSkipBtn.addEventListener('click', () => queueAction('skip'));
    els.btnReplay.addEventListener('click', () => queueAction('replay'));
    els.btnPause.addEventListener('click', () => queueAction('toggle_pause'));
    els.mobilePauseBtn.addEventListener('click', () => queueAction('toggle_pause'));

    els.firehoseToggleBtn.addEventListener('click', toggleFirehose);

    els.simResetBtn.addEventListener('click', async () => {
      try {
        const res = await apiPost('/api/sim/reset', {});
        if (res.state) {
          state.simSnapshot = res.state;
          renderActiveView();
        }
        els.simFeedback.textContent = 'Simulated Tip Studio sandbox reset to clean state.';
      } catch (err) {
        els.simFeedback.textContent = `Reset failed: ${err.message}`;
      }
    });

    els.openSettingsBtn.addEventListener('click', openSettingsModal);
    els.closeSettingsBtn.addEventListener('click', closeSettingsModal);
    els.cancelSettingsBtn.addEventListener('click', closeSettingsModal);
    els.settingsModal.addEventListener('click', (ev) => {
      if (ev.target === els.settingsModal) closeSettingsModal();
    });
    els.settingsForm.addEventListener('submit', handleSettingsSubmit);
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
        renderHorizonStatus(h, state.firehoseSnapshot);
      } catch {}
    });
    state.liveEs.addEventListener('firehose', (ev) => {
      try {
        const fh = JSON.parse(ev.data);
        renderFirehose(fh);
        renderHorizonStatus(state.liveSnapshot?.horizon, fh);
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
      state.simSnapshot = await fetch('/api/state?mode=sim', { credentials: 'same-origin' }).then((r) => r.json());
    }
    renderActiveView();
    connectStreams();
  }

  init().catch(() => {});
})();
