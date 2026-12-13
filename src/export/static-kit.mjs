/**
 * 1-Click External Static Export Kit (P0-3):
 *   - supporters.html: Standalone zero-CDN single-file HTML wall with per-row Pi Mainnet BlockExplorer links
 *   - supporters-badge.svg: 100% static self-contained XML-escaped SVG badge for GitHub READMEs & blogs
 * Zero external scripts, stylesheets, fonts, or CDNs. Strict XML/HTML escaping everywhere.
 */

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderSupportersHtml({ campaignTitle, creatorAddress, goal, wall, generatedAtUtc }) {
  const safeTitle = escapeHtml(campaignTitle || 'PatronWall Supporter Ledger');
  const safeAddress = escapeHtml(creatorAddress || 'Not configured');
  const safeGenerated = escapeHtml(generatedAtUtc || new Date().toISOString());
  const pct = Math.min(100, Math.max(0, Number(goal?.clampedPercent || 0)));

  const rowsHtml =
    wall.supporters.length === 0
      ? `<tr><td colspan="6" class="empty">No verified supporters recorded in this window yet.</td></tr>`
      : wall.supporters
          .map((s) => {
            const tierClass = `tier-${String(s.tier || 'SUPPORTER').toLowerCase()}`;
            return [
              '<tr>',
              `<td><span class="tier ${tierClass}">${escapeHtml(s.tier)}</span></td>`,
              `<td class="mono">${escapeHtml(s.shortAddress)}</td>`,
              `<td class="mono">${escapeHtml(String(s.streakCount))}x (30d)</td>`,
              `<td class="mono">${escapeHtml(s.renewalLabel)}</td>`,
              `<td class="mono num">${escapeHtml(s.rolling30dPi)} Pi</td>`,
              `<td><a class="link" href="${escapeHtml(s.explorerUrl)}" target="_blank" rel="noopener noreferrer">Verify Tx</a></td>`,
              '</tr>',
            ].join('');
          })
          .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${safeTitle} | PatronWall Supporter Wall</title>
<style>
  :root {
    --bg: #09090B;
    --surface: #111114;
    --surface-low: #18181B;
    --border: #27272A;
    --red: #EF4444;
    --text: #FAFAFA;
    --muted: #A1A1AA;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    line-height: 1.5;
    padding: 32px 16px;
  }
  .wrap { max-width: 920px; margin: 0 auto; }
  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 24px;
    margin-bottom: 20px;
  }
  h1 {
    margin: 0 0 6px;
    font-family: 'Avenir Next', 'SF Pro Display', 'Segoe UI', system-ui, sans-serif;
    font-size: 26px;
    letter-spacing: -0.02em;
  }
  .subtitle { color: var(--muted); font-size: 13px; margin: 0 0 18px; }
  .mono { font-family: 'SF Mono', Menlo, Consolas, monospace; font-size: 13px; }
  .goal-row { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 8px; font-size: 13px; }
  .bar { height: 10px; background: var(--surface-low); border: 1px solid var(--border); border-radius: 999px; overflow: hidden; }
  .bar-fill { height: 100%; background: var(--red); }
  .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-top: 16px; }
  .stat { background: var(--surface-low); border: 1px solid var(--border); border-radius: 6px; padding: 12px; }
  .stat-label { font-size: 12px; color: var(--muted); }
  .stat-val { font-size: 20px; font-weight: 700; color: var(--text); margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid var(--border); font-size: 13px; }
  th { color: var(--muted); font-size: 12px; font-weight: 600; }
  td.num { text-align: right; font-weight: 600; color: var(--text); }
  .tier { display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 700; letter-spacing: 0.03em; }
  .tier-gold { background: var(--red); color: #FAFAFA; }
  .tier-silver { background: #27272A; color: #FAFAFA; }
  .tier-bronze { background: #18181B; border: 1px solid #3F3F46; color: #D4D4D8; }
  .tier-supporter { background: #18181B; border: 1px solid #27272A; color: #A1A1AA; }
  .link { color: #FAFAFA; text-decoration: none; border-bottom: 1px solid #3F3F46; font-weight: 600; }
  .link:hover { border-bottom-color: var(--red); color: #FCA5A5; }
  .empty { text-align: center; color: var(--muted); padding: 28px; }
  .foot { color: var(--muted); font-size: 12px; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
</style>
</head>
<body>
<div class="wrap">
  <section class="card">
    <h1>${safeTitle}</h1>
    <p class="subtitle">Voluntary Pi-Only Creator Tips, Open-Source Sponsorship &amp; OBS Broadcast Studio (Zero-Secret, Non-Custodial, 0% Platform Fee)</p>
    <div class="goal-row">
      <span>30-Day Campaign Progress</span>
      <span class="mono">${escapeHtml(goal.currentPi)} / ${escapeHtml(goal.targetPi)} Pi (${escapeHtml(goal.percentDisplay)}%)</span>
    </div>
    <div class="bar"><div class="bar-fill" style="width:${pct.toFixed(1)}%"></div></div>
    <div class="stats">
      <div class="stat"><div class="stat-label">Verified Supporters</div><div class="stat-val">${escapeHtml(String(wall.totalSupporters))}</div></div>
      <div class="stat"><div class="stat-label">Active 30d Streaks</div><div class="stat-val">${escapeHtml(String(wall.active30dSupporters))}</div></div>
      <div class="stat"><div class="stat-label">Rolling 30d Total</div><div class="stat-val">${escapeHtml(wall.totalRolling30dPi)} Pi</div></div>
      <div class="stat"><div class="stat-label">Receive Public Key</div><div class="mono" style="margin-top:6px;word-break:break-all;font-size:11px;color:#CBD5E1;">${safeAddress}</div></div>
    </div>
  </section>

  <section class="card">
    <h2 style="margin:0 0 12px;font-size:17px;">30-Day Voluntary Renewal Streak Ledger</h2>
    <div style="overflow-x:auto;">
      <table>
        <thead>
          <tr>
            <th>Tier</th>
            <th>Supporter Key</th>
            <th>Streak</th>
            <th>Renewal</th>
            <th style="text-align:right;">30d Verified</th>
            <th>On-Chain Proof</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </div>
  </section>

  <footer class="foot">
    <span>Tip directly from Pi Wallet (avoid CEX withdrawals)</span>
    <span class="mono">Exported ${safeGenerated} | Static Zero-CDN HTML</span>
  </footer>
</div>
</body>
</html>`;
}

export function renderSupportersBadgeSvg({ campaignTitle, goal, wall }) {
  const title = escapeHtml((campaignTitle || 'PatronWall').slice(0, 34));
  const summary = escapeHtml(
    `${wall.active30dSupporters} supporters | ${wall.totalRolling30dPi} Pi (30d) | ${goal.percentDisplay}% goal`,
  );
  const pct = Math.min(100, Math.max(0, Number(goal?.clampedPercent || 0)));
  const barWidth = Math.round((pct / 100) * 448);

  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="84" viewBox="0 0 480 84" role="img" aria-label="PatronWall Verified Supporter Badge">',
    '<rect width="480" height="84" rx="8" fill="#09090B" stroke="#27272A" stroke-width="1"/>',
    '<circle cx="21" cy="19" r="5" fill="#EF4444"/>',
    `<text x="34" y="23" fill="#FAFAFA" font-family="system-ui,-apple-system,Segoe UI,sans-serif" font-size="13" font-weight="700">PatronWall: ${title}</text>`,
    '<text x="464" y="23" text-anchor="end" fill="#EF4444" font-family="system-ui,-apple-system,Segoe UI,sans-serif" font-size="11" font-weight="700">ON AIR</text>',
    `<text x="16" y="47" fill="#D4D4D8" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="12">${summary}</text>`,
    '<rect x="16" y="60" width="448" height="8" rx="4" fill="#18181B" stroke="#27272A" stroke-width="1"/>',
    `<rect x="16" y="60" width="${barWidth}" height="8" rx="4" fill="#EF4444"/>`,
    '</svg>',
  ].join('');
}
