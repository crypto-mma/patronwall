# PatronWall v1.3.0

**Voluntary Pi-only creator tips for OBS Studio: 0% platform fee, read-only Pi Mainnet verification, zero seed or key custody.**

Live preview: [patronwall-preview.onrender.com](https://patronwall-preview.onrender.com) (public tip page at `/`, creator dashboard at `/dashboard`, animated Live Canvas at `/dashboard?stage=live`) · Demo video (`2:00`): [youtu.be/WsWxdel4xpE](https://youtu.be/WsWxdel4xpE) · Image: `ghcr.io/crypto-mma/patronwall:v1.3.0` (linux/amd64 + linux/arm64) · License: MIT

## Demo Video (2:00)

- **PatronWall v4 Final Narrated Demo:** <https://youtu.be/WsWxdel4xpE> (`2:00` / `120.0s`)
- **Format & Audio:** 1080p 30fps CFR H.264, ElevenLabs `jd-ko` (`eleven_v4`) English narration + calm ambient BGM (`-14.03 LUFS`, `-2.16 dBTP`, 0 clipped samples), synced English captions.

## Judge Quick Check (keyless, no `npm install`)

```bash
git clone https://github.com/crypto-mma/patronwall && cd patronwall
npm test            # 48/48 node:test cases (Node.js 22 built-ins only, zero npm dependencies)
make bench          # live public Pi Mainnet Horizon reads + 150-event harness -> bench/results.json
make submit-check   # submission.yaml, logged-out HTTP 200s, GHCR multi-arch manifest, README <-> bench parity
```

## Official Judging Criteria -> Evidence

| Criterion | Verifiable evidence in this repo |
|---|---|
| Mainnet Listing Guidelines | [`solohost/docker-compose.yml`](solohost/docker-compose.yml) pins `ghcr.io/crypto-mma/patronwall:v1.3.0`, loopback Slot 3 port `18440`, named volume; [`solohost/config_options.yml`](solohost/config_options.yml); SoloHost `validate_api.py` and `--preview-env` return `Result: OK`; [`PRIVACY.md`](PRIVACY.md), [`TERMS.md`](TERMS.md), `/privacy`, `/terms`; `make lint-hygiene` gate. |
| Pi Utility & Community Need | 0% platform fee (table below). Live census of `1,000` Mainnet operations: `1.02%` dust `<= 0.001 Pi`, `0%` phishing/URL memos, which the Shield keeps off stream. [`src/domain/shield.mjs`](src/domain/shield.mjs), [`src/domain/stroops.mjs`](src/domain/stroops.mjs). |
| Technical Completeness & Innovation | Native Horizon SSE with `Last-Event-ID` + silent REST backfill ([`src/horizon/client.mjs`](src/horizon/client.mjs)), `UNIQUE(tx_hash, op_id)` idempotency ([`src/storage/db.mjs`](src/storage/db.mjs)), `0 / 150` false exposures, SSE alert latency p95 `1.526ms`, `48/48` tests ([`bench/results.json`](bench/results.json)). |
| UI/UX & Accessibility | Tip-first public page (`/`) with 3-state Pi Horizon receipt, light Creator Dashboard (`/dashboard`) with 16:9 OBS stage + 4 backdrops incl. animated Live Canvas, real transparent `/overlay/alerts`, 1-click Panic Hide, ARIA tabs and live regions, 0px horizontal overflow at 1440x900 and 390x844 ([`public/tip.html`](public/tip.html), [`public/dashboard.html`](public/dashboard.html), [`test/v130-live-canvas.test.mjs`](test/v130-live-canvas.test.mjs)). |
| Long-Term Mainnet Utility | Persistent SQLite cursors and supporter ledger, rolling 30-day streak tiers, zero-CDN `supporters.html` + badge export ([`src/domain/streaks.mjs`](src/domain/streaks.mjs), [`src/export/static-kit.mjs`](src/export/static-kit.mjs)), multi-arch image for Pi Desktop on x86 and ARM. |
| Originality | OBS-first Pi tip studio: 5-Layer Broadcast Shield + serial FIFO alert queue + Panic Hide kill-switch + real ISO/IEC 18004 SVG receive QR ([`src/qr/svg-qr.mjs`](src/qr/svg-qr.mjs)), all local with zero external CDNs. |

## Fee & Settlement Comparison

| | YouTube Super Chat | Third-party tip platforms (e.g. Toonation, processor-routed tips) | PatronWall on Pi Mainnet |
|---|---|---|---|
| Platform cut | 30% of Super Chat revenue | about 10-20% combined platform + payment fees | **0%** |
| Creator receives from a 100-unit tip | 70 | about 80-90 | **100 Pi** (sender pays only the Pi network base fee) |
| Settlement | Monthly AdSense cycle, USD 100 payout threshold | Provider withdrawal threshold and payout cycle | Final in the supporter's own Mainnet transaction; PatronWall only reads it from Horizon |
| Custody | Platform holds funds until payout | Platform or processor holds funds | **None**: public `G...` key only, no seed, no secret key |
| Setup | Channel monetization eligibility | Account signup + payout verification | About 4 minutes on Pi Desktop SoloHost: paste 2 files, enter `G...` key, add OBS Browser Source |

Third-party rates are public list ranges that vary by region and payment method; PatronWall did not measure them. The 4-minute figure is the operator workflow above, not a benchmark.

---

## Operator Workflow (Broadcast Control Room)

1. **Go On Air**: enter only your 56-character Pi Mainnet `G...` public key. PatronWall validates Ed25519 StrKey Base32 + CRC16-XMODEM and rejects any `S...` secret key or 12/24-word phrase without storing or logging it.
2. **Arm Broadcast Shield**: dust quarantine (`<= 0.001 Pi`), popup minimum (`0.1 Pi`), alert duration (`5000ms`), custom banned words.
3. **Preview on the 16:9 stage**: real `/overlay/alerts`, `/overlay/goal` and `/overlay/ticker` iframes over `Dark Stream`, `Chroma Green`, `Transparent Grid` or the animated `Live Canvas` gameplay feed (local Canvas 2D, zero external assets). Live Canvas shows the dashed OBS Browser Source frame and a Shield drill (`Dust 0.0003140 Pi x5`, `XSS + Phishing Memo`) that reports overlay leaks in place.
4. **Control live alerts**: `Copy OBS URL`, `Skip`, `Replay`, `Pause Queue`, and the single header `Panic Hide` that mutes every connected OBS Browser Source over SSE (header switches to `STANDBY` + `Go On Air`; the game feed keeps running).
5. **Export supporter wall**: rolling 30-day streaks (`Bronze` / `Silver` / `Gold`), standalone `supporters.html` with BlockExplorer proofs and `supporters-badge.svg`.

---

## System Architecture

```text
Pi Mainnet Horizon (https://api.mainnet.minepi.com)
  |
  +-- Restart/Reconnect --> Paginated REST Backfill (?cursor={saved}&order=asc&limit=200&join=transactions)
  |                           -> Recorded as BACKFILLED_SILENT (credits ledger/goal/streak, 0 OBS popups)
  |
  +-- Live Stream --------> Native SSE (?cursor={latest}&join=transactions, Last-Event-ID)
                              |
                              v
                   [5-Layer Broadcast Shield]
                     L1: Dust Quarantine (<= 0.001 Pi -> quarantined_spam, 0 impact)
                     L2: Popup Min Threshold (< 0.1 Pi -> BELOW_ALERT_THRESHOLD silent credit)
                     L3: URL / Phishing / XSS / Custom Banned Words -> [Message Filtered] + SHA-256 audit
                     L4: Control-Char Strip + 100% textContent Client DOM (XSS 0%)
                     L5: Serial FIFO Alert Queue (Rate Limit + Skip / Replay / Pause / Panic Hide)
                              |
                +-------------+-------------+
                |                           |
                v                           v
      SQLite (/data)                 Local SSE Hub (/api/overlay/stream)
      - supporter_events             - /overlay/alerts  (OBS Browser Source, transparent)
        UNIQUE(tx_hash, op_id)       - /overlay/goal    (OBS Browser Source)
      - sim_supporter_events         - /overlay/ticker  (OBS Browser Source)
        (isolated preview sandbox)   - 16:9 Stage Preview + Live Canvas
      - stream_cursors
      - shield_audit
```

---

## Measured Benchmark (`make bench`, 2026-12-16T07:22:08.001Z)

Machine-readable source of truth: [`bench/results.json`](bench/results.json) (release `1.3.0`, Node.js `v22.24.0`). Each part carries a provenance label; the Studio `Shield Telemetry` tab reads the same file through `/api/bench`.

- **Part A (LIVE Pi Mainnet Horizon SSE, `?join=transactions`):** captured `5` frames in `560.4ms` (ledger `30294480`), `5/5` joined transaction objects, `Last-Event-ID` replay verified (`cursorReplayVerified: true`, `0` duplicate overlaps).
- **Part B (LIVE Pi Mainnet census, `n = 1,000`):** ledgers `30294230..30294481` (`2026-12-16T07:01:04Z` to `2026-12-16T07:21:59Z`): `977` native payments, `23` `create_account`, `10` dust `<= 0.001 Pi` (`1.02%`, including `0` exact `0.0003140 Pi`), `0` phishing/URL memos (`0%`), `980` no-memo operations (`98%`), `20` non-empty memos (`2%`). Ratios vary by ledger window.
- **Part C (SIMULATED 150-event harness through a real local HTTP/SSE server + SQLite):**
  - `0 / 150 (0%)` false broadcast exposures across `45` normal tips, `10` multi-op, `10` below-threshold, `10` self-transfers, `10` `create_account`, `40` `0.0003140 Pi` dust, `10` XSS/URL memos and `15` reconnect duplicates.
  - Exact `BigInt` reconciliation: `980,000,000` stroops (`98.00 Pi`).
  - SSE-to-overlay alert latency over `65` alerts: **p50 = `1.088ms`**, **p95 = `1.526ms`**, **max = `2.49ms`** (target `<= 150ms`).
- **Part D (measured `node --test`):** `48/48` pass, `0` fail across `7` test files.

---

## Quick Start (Local & SoloHost)

### Local Development (Node.js 22+, zero `npm install`)

```bash
cp .env.example .env
npm start
# Public Tip Page:     http://127.0.0.1:8080/
# Creator Dashboard:   http://127.0.0.1:8080/dashboard
# Live Canvas Stage:   http://127.0.0.1:8080/dashboard?stage=live
# OBS Alert Overlay:   http://127.0.0.1:8080/overlay/alerts
# OBS Goal Bar:        http://127.0.0.1:8080/overlay/goal
# OBS Ticker Strip:    http://127.0.0.1:8080/overlay/ticker
```

### Pi Desktop SoloHost Deployment (Slot 3: port `18440`)

1. Paste [`solohost/docker-compose.yml`](solohost/docker-compose.yml) and [`solohost/config_options.yml`](solohost/config_options.yml) into SoloHost.
2. Enter your 56-character `G...` receive key (or leave it blank to explore Preview Mode first).
3. In OBS Studio on the same machine, add Browser Sources:
   - `http://127.0.0.1:18440/overlay/alerts` (`1280x720`, transparent background)
   - `http://127.0.0.1:18440/overlay/goal` (`480x110`)
   - `http://127.0.0.1:18440/overlay/ticker` (`1280x72`)

---

## Scope & Limitations

- **Read-only, non-custodial scope:** PatronWall never signs, sends, holds or routes Pi. It stores one public `G...` key and reads payments from public Horizon. Refunds, chargebacks and payouts are out of scope because no funds pass through it.
- **Horizon public rate limits:** live alerts depend on `https://api.mainnet.minepi.com`. On `429`, disconnects or stalls, the Studio shows `HORIZON STREAM DEGRADED` with the last good UTC time, reconnects with backoff and backfills missed tips silently via REST; it does not fake a healthy state.
- **Memo boundaries:** Pi text memos are capped at 28 bytes of UTF-8 on-chain, so multi-byte scripts (Korean, emoji) fit fewer characters and wallets may truncate. Memos matching URL/phishing/XSS/banned-word rules display as `[Message Filtered]`; the verified amount still counts.
- **Render preview vs SoloHost:** `patronwall-preview.onrender.com` runs on Render's free tier with `PUBLIC_PREVIEW_READONLY=true`; it sleeps when idle (first request can take tens of seconds) and resets its demo data on restart. Real streaming runs on the creator's own Pi Desktop SoloHost container, which never sleeps and keeps its SQLite ledger.
- **Demo vs Mainnet separation:** `Simulated Tip Studio`, the Shield drill and the Safety scenarios write only to a per-visitor `sim_supporter_events` sandbox. They never touch the live creator ledger, goal or streaks. Benchmark Part C is labeled `SIMULATED`; Parts A and B are live public Mainnet reads.
- **Local OBS delivery:** OBS Browser Source URLs bind to `127.0.0.1:18440` on the creator's machine. For public pages use the static export kit instead of exposing the container port.
- **Voluntary support only:** streaks reflect on-chain tips sent from Pi Wallet. Exchange withdrawals come from exchange hot wallets, not the supporter's own key, so they do not build a streak.
