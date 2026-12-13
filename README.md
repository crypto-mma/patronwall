# PatronWall v1.1.0

**Voluntary Pi-Only Creator Tips, Open-Source Sponsorship & OBS Broadcast Studio (Zero-Secret, Non-Custodial, 0% Platform Fee)**

**Live Preview (Instant Live Stage, No OBS Required):** [https://patronwall-preview.onrender.com](https://patronwall-preview.onrender.com) (`PUBLIC_PREVIEW_READONLY=true`, opens directly into a live auto-streaming OBS broadcast stage with an understated `Switch to Live Mainnet` toggle and a dedicated `Safety` tab with 6 one-click protection scenarios).

**Demo Video (2:37 / 156.8s, 1080p Unlisted Walkthrough):** [https://youtu.be/x7_T8VE4hJE](https://youtu.be/x7_T8VE4hJE) (Live Pi Mainnet verification, 16:9 OBS Stage Preview, 5-Layer Broadcast Shield scenarios, Panic Hide kill-switch, and static supporter export).

PatronWall turns a creator's local Pi Desktop SoloHost container (`127.0.0.1:18440`) into a broadcast control room for OBS Studio. Paste a single 56-character Pi Mainnet public receive key (`G...`), add the local OBS Browser Source routes (`/overlay/alerts`, `/overlay/goal`, `/overlay/ticker`), and stream verified Pi tips live without custodial intermediaries, platform fees, external CDNs, or private keys.

---

## Operator Workflow (Broadcast Control Room)

1. **Go On Air**: Enter only your 56-character Pi Mainnet `G...` public address. PatronWall validates Ed25519 StrKey Base32 + CRC16-XMODEM checksums and rejects any `S...` secret key or 12/24-word passphrase immediately without storing or logging it.
2. **Arm Broadcast Shield**: Configure dust quarantine (`<= 0.001 Pi`), OBS popup minimum threshold (`0.1 Pi`), alert duration (`5000ms`), and custom banned words.
3. **Preview on the 16:9 Live Stream Stage**: Test real `/overlay/alerts`, `/overlay/goal`, and `/overlay/ticker` overlays inside the top 16:9 Stage Preview with `Dark Stream`, `Chroma Green (#00B140)`, and `Transparent Grid` toggles before going live.
4. **Control Live Alerts & Panic Hide**: Manage the serial FIFO queue with `Skip`, `Replay`, `Pause Queue`, and a 1-click Shield Coral `Panic Hide Overlay` kill-switch that mutes all connected OBS Browser Sources over SSE instantly.
5. **Export Supporter Wall**: Track rolling 30-day voluntary supporter streaks (`Bronze` / `Silver` / `Gold`) and export standalone zero-CDN `supporters.html` (with per-row Pi Mainnet BlockExplorer transaction proofs) and `supporters-badge.svg` for GitHub READMEs or creator pages.

---

## Official 6-Sentence Judgment Criteria Mapping

| # | Official Judgment Criterion | PatronWall v1.1.0 Implementation & Verified Evidence |
|---|---|---|
| 1 | **Alignment with Mainnet Listing Guidelines & SoloHost standards** | Passes authoritative `validate_api.py` and `--preview-env` (`Result: OK`). Pinned image `ghcr.io/crypto-mma/patronwall:v1.1.0`, `pi.ui.primary: "true"`, loopback Slot 3 port `127.0.0.1:${PORT:-18440}:8080`, plain named volume `patronwall_data:/data`, zero `placeholder`/`min`/`max` fields in `config_options.yml`, no frame-blocking `X-Frame-Options` header, dedicated [`PRIVACY.md`](PRIVACY.md) and [`TERMS.md`](TERMS.md), zero banned tokens verified by `make lint-hygiene`. Sources: [`solohost/docker-compose.yml:6-38`](solohost/docker-compose.yml#L6-L38), [`solohost/config_options.yml:1-65`](solohost/config_options.yml#L1-L65), [`src/server/app.mjs:89-113`](src/server/app.mjs#L89-L113). |
| 2 | **Pi utility and alignment with community & ecosystem needs** | Directly solves live streamers' and open-source maintainers' lack of a 0%-fee, non-custodial Pi tip studio for OBS Studio while defending broadcasts against real Pi Mainnet `0.0003140 Pi` `www.pigcv.net` dust/phishing waves and malicious memos. Enforces exact `BigInt` stroop math (`1 Pi = 10,000,000 stroops`) and Pi Wallet-compatible 56-char raw `G...` SVG QR. Sources: [`src/domain/stroops.mjs:6-141`](src/domain/stroops.mjs#L6-L141), [`src/domain/shield.mjs:116-288`](src/domain/shield.mjs#L116-L288), [`src/qr/svg-qr.mjs:442-471`](src/qr/svg-qr.mjs#L442-L471). |
| 3 | **Technical completeness and innovation** | Native Horizon SSE (`/accounts/{creator_G}/payments?cursor={last_paging_token}&join=transactions`) with `Last-Event-ID`, persisted SQLite cursors, silent REST catch-up backfill (`BACKFILLED_SILENT`, never `cursor=now` on reconnect), explicit `HORIZON STREAM DEGRADED` reporting, `UNIQUE(tx_hash, op_id)` global idempotency, 5-Layer Broadcast Shield (XSS 0%, zero unsafe DOM sinks), and zero external npm/CDN dependencies (Node.js 22 built-ins only). Sources: [`src/horizon/client.mjs:105-391`](src/horizon/client.mjs#L105-L391), [`src/storage/db.mjs:17-129`](src/storage/db.mjs#L17-L129), [`src/server/alert-queue.mjs:8-214`](src/server/alert-queue.mjs#L8-L214), [`bench/results.json`](bench/results.json). |
| 4 | **UI/UX, accessibility, and ease of navigation** | Broadcast-first dark studio interface (`#09090B` obsidian canvas, `#111114` matte charcoal decks, vivid broadcast red `#EF4444`/`#E11D48` ON AIR tally emblem and single fixed top-right `Panic Hide` button, `#FAFAFA` crisp typography) opening immediately into a live auto-streaming **16:9 Broadcast Stage** rendering real `/overlay/alerts`, `/overlay/goal`, and `/overlay/ticker` iframes with an understated `Switch to Live Mainnet` toggle and a dedicated `Safety` tab holding all spam/XSS telemetry and 6 one-click test scenarios. Sources: [`public/index.html:52-220`](public/index.html#L52-L220), [`public/overlays/overlay.js:1-220`](public/overlays/overlay.js#L1-L220), [`public/studio.js:1-690`](public/studio.js#L1-L690). |
| 5 | **Long-term utility on Pi Mainnet** | Designed to stay running alongside Pi Desktop & OBS during broadcasts and development sessions, preserving rolling 30-day voluntary supporter streaks (`Bronze` / `Silver` / `Gold`), renewal D-day countdowns, campaign goals, and persistent SQLite supporter ledgers across restarts, plus 1-click static `supporters.html` & `supporters-badge.svg` exports linked directly to Pi Mainnet BlockExplorer. Sources: [`src/domain/streaks.mjs:56-154`](src/domain/streaks.mjs#L56-L154), [`src/export/static-kit.mjs:17-173`](src/export/static-kit.mjs#L17-L173). |
| 6 | **Uniqueness and distinctive use cases** | Purpose-built local OBS Broadcast Studio for Pi Mainnet creators and open-source maintainers: pairs real-time Horizon native SSE with a 5-layer anti-spam/anti-XSS broadcast firewall, serial FIFO alert queue with single top-right Panic Hide kill-switch, and zero-CDN static supporter badges. Sources: [`src/domain/shield.mjs:149-288`](src/domain/shield.mjs#L149-L288), [`src/server/app.mjs:223-1180`](src/server/app.mjs#L223-L1180). |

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
      - supporter_events             - /overlay/alerts  (OBS Browser Source)
        UNIQUE(tx_hash, op_id)       - /overlay/goal    (OBS Browser Source)
      - sim_supporter_events         - /overlay/ticker  (OBS Browser Source)
        (isolated preview sandbox)   - 16:9 Live Stream Stage Preview
      - stream_cursors
      - shield_audit
```

---

## Large-Sample Pi Mainnet Evidence & Benchmark (`make bench`)

Full machine-readable telemetry lives in [`bench/results.json`](bench/results.json) and [`bench/baseline.md`](bench/baseline.md).

- **Part A (Live Pi Mainnet Horizon SSE, `?join=transactions`):** Captured `5` live mainnet frames in `612ms` (ledger `30238954`) with `5/5` joined transaction objects and verified `Last-Event-ID` cursor replay (`cursorReplayVerified: true`, `2` replayed frames, `0` duplicate overlaps).
- **Part B (Live Pi Mainnet Census, `n = 1,000`):** Paginated ledgers `30238908..30238953` (`2026-12-13T02:10:54Z` to `2026-12-13T02:14:39Z`): `994` native payments, `6` `create_account`, `116` dust `<= 0.001 Pi` (`11.67%`, including `65` exact `0.0003140 Pi` transfers), `65` phishing/URL memos (`6.5%`), `912` no-memo operations (`91.2%`), and `88` non-empty memos (`8.8%`). All figures match [`bench/results.json`](bench/results.json) 1:1.
- **Part C (`SIMULATED` 150-Event Deterministic Mixed Harness):**
  - `0 / 150 (0%)` false broadcast exposures across `45` normal tips, `10` multi-op transactions, `10` below-threshold micro-tips, `10` self-transfers, `10` `create_account` ops, `40` `0.0003140 Pi` `www.pigcv.net` spam events, `10` XSS/URL injection payloads, and `15` reconnect cursor `(tx_hash, op_id)` duplicates.
  - Exact `BigInt` ledger reconciliation: `980,000,000` stroops (`98.00 Pi`).
  - End-to-end SSE-to-overlay alert latency across `65` emitted alerts: **`p50 = 1.285ms`**, **`p95 = 2.429ms`**, **`max = 3.651ms`** (target `<= 150ms`).

---

## Quick Start (Local & SoloHost)

### Local Development (Node.js 22+, Zero `npm install` Needed)

```bash
cp .env.example .env
npm start
# Open Studio:        http://127.0.0.1:8080/
# OBS Alert Overlay:  http://127.0.0.1:8080/overlay/alerts
# OBS Goal Bar:       http://127.0.0.1:8080/overlay/goal
# OBS Ticker Strip:   http://127.0.0.1:8080/overlay/ticker
```

### Verification Commands

```bash
npm test              # 40 unit & integration tests (node:test)
make lint-hygiene     # Scans all git-tracked files for zero violations
make bench            # Live Pi Mainnet SSE + 1,000-payment census + 150-event harness
```

### Pi Desktop SoloHost Deployment (Slot 3: Port `18440`)

1. Paste [`solohost/docker-compose.yml`](solohost/docker-compose.yml) and [`solohost/config_options.yml`](solohost/config_options.yml) into SoloHost.
2. Enter your 56-character `G...` receive key (or leave blank to explore Preview Mode first).
3. In OBS Studio on the same machine, add Browser Sources pointing to:
   - `http://127.0.0.1:18440/overlay/alerts` (`1280x720`, transparent background)
   - `http://127.0.0.1:18440/overlay/goal` (`480x110`)
   - `http://127.0.0.1:18440/overlay/ticker` (`1280x72`)

---

## Honest Limitations

- **Local OBS Delivery Only:** OBS Browser Source URLs bind to `127.0.0.1:18440` on the creator's own machine. For public websites or GitHub READMEs, use the 1-click static export kit (`supporters.html` and `supporters-badge.svg`) rather than exposing your local container port directly to the internet.
- **Public Mainnet Horizon Dependency:** Real-time alerts depend on connectivity to `https://api.mainnet.minepi.com`. When Horizon rate-limits (`429`), disconnects, or stalls past the idle watchdog, PatronWall displays an explicit `HORIZON STREAM DEGRADED` banner with the last successful UTC timestamp, reconnects with exponential backoff, and catches up missed tips silently via REST backfill without fake healthy status.
- **Memo Character Limits:** Pi Mainnet text memos are bounded on-chain (28 bytes on Stellar/Pi Horizon). Longer messages are truncated on-chain by wallets before reaching Horizon, and memos matching URL/phishing/XSS/banned-word rules are masked to `[Message Filtered]` while preserving the verified on-chain Pi amount.
- **Voluntary Support Model:** PatronWall tracks voluntary 30-day renewal streaks strictly from on-chain tips sent directly from Pi Wallet (avoid CEX withdrawals, which originate from exchange hot wallets rather than the supporter's personal `G...` key).
