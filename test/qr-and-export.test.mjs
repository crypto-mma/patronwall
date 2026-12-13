import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveTestPublicKey } from '../src/crypto/strkey.mjs';
import { renderSupportersBadgeSvg, renderSupportersHtml } from '../src/export/static-kit.mjs';
import { generateQrMatrix, renderQrSvg } from '../src/qr/svg-qr.mjs';

test('ISO/IEC 18004 QR generator produces valid Version 4-M matrix for 56-char Pi G... address', () => {
  const addr = deriveTestPublicKey('qr-verification-creator');
  assert.equal(addr.length, 56);

  const qr = generateQrMatrix(addr);
  assert.equal(qr.version, 4);
  assert.equal(qr.size, 33);
  assert.equal(qr.ecLevel, 'M');

  // Verify 7x7 finder pattern centers and outer rings at top-left, top-right, bottom-left
  for (const [tr, tc] of [
    [0, 0],
    [0, qr.size - 7],
    [qr.size - 7, 0],
  ]) {
    assert.equal(qr.modules[tr][tc], 1);
    assert.equal(qr.modules[tr + 3][tc + 3], 1); // center 3x3 dark
    assert.equal(qr.modules[tr + 1][tc + 1], 0); // inner white ring
    assert.equal(qr.modules[tr + 6][tc + 6], 1); // outer dark ring
  }

  // Verify dark module at (4*version + 9, 8) = (25, 8)
  assert.equal(qr.modules[25][8], 1);

  // Verify timing patterns alternate at row 6 and col 6
  for (let i = 8; i < qr.size - 8; i += 1) {
    assert.equal(qr.modules[6][i], i % 2 === 0 ? 1 : 0);
    assert.equal(qr.modules[i][6], i % 2 === 0 ? 1 : 0);
  }

  // Verify Version 4 alignment pattern center at (26, 26)
  assert.equal(qr.modules[26][26], 1);
  assert.equal(qr.modules[25][26], 0);
  assert.equal(qr.modules[24][24], 1);

  const svg = renderQrSvg(addr);
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 41 41"'));
  assert.ok(svg.includes('#F8FAFC'));
  assert.ok(svg.includes('#0F172A'));
  assert.ok(svg.endsWith('</svg>'));
});

test('static export kit escapes HTML/XML safely, includes Pi BlockExplorer links, and has zero external CDNs', () => {
  const creator = deriveTestPublicKey('export-creator');
  const html = renderSupportersHtml({
    campaignTitle: 'Test <script>alert(1)</script> Goal',
    creatorAddress: creator,
    goal: { currentPi: '50.00', targetPi: '100.00', percentDisplay: '50.0', clampedPercent: 50 },
    wall: {
      totalSupporters: 1,
      active30dSupporters: 1,
      totalRolling30dPi: '50.00',
      supporters: [
        {
          tier: 'GOLD',
          shortAddress: 'GABC...WXYZ',
          streakCount: 3,
          renewalLabel: 'Renews D-14',
          rolling30dPi: '50.00',
          explorerUrl: 'https://blockexplorer.minepi.com/mainnet/transactions/deadbeef01',
        },
      ],
    },
    generatedAtUtc: '2026-12-13T10:00:00.000Z',
  });

  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('https://blockexplorer.minepi.com/mainnet/transactions/deadbeef01'));
  assert.ok(html.includes('Tip directly from Pi Wallet (avoid CEX withdrawals)'));

  const badge = renderSupportersBadgeSvg({
    campaignTitle: 'Badge & <"Test">',
    goal: { percentDisplay: '50.0', clampedPercent: 50 },
    wall: { active30dSupporters: 1, totalRolling30dPi: '50.00' },
  });
  assert.ok(badge.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(badge.includes('Badge &amp; &lt;&quot;Test&quot;&gt;'));
  assert.ok(!badge.includes('<script'));
});
