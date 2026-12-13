# PatronWall Privacy Policy

Last Updated: 2026-12-13

## 1. Zero-Secret, Local-First Architecture

PatronWall is a self-hosted SoloHost application (`Voluntary Pi-Only Creator Tips, Open-Source Sponsorship & OBS Broadcast Studio (Zero-Secret, Non-Custodial, 0% Platform Fee)`). It runs locally on the operator's own machine or container host and does **not** operate a centralized user database, cloud analytics collector, or external CDN dependency.

## 2. Data Processed Locally

- **Public Blockchain Data Only:** PatronWall connects read-only to the public Pi Mainnet Horizon API (`https://api.mainnet.minepi.com`) to observe incoming native Pi payment operations addressed to the creator's public `G...` receive key.
- **No Private Keys or Passphrases:** PatronWall strictly rejects `S...` secret seeds and 12/24-word wallet passphrases at input validation time and never stores, logs, or transmits private cryptographic material.
- **Local SQLite Storage:** Verified supporter public keys (`G...`), transaction hashes, operation IDs, integer stroop amounts, filtered memos, stream cursors, and Broadcast Shield audit hashes are stored locally in the operator's Docker named volume (`/data/patronwall.sqlite`).
- **Preview Session Cookie (`pw_preview_sid`):** When `PREVIEW_MODE=true`, PatronWall sets a single local `HttpOnly; SameSite=Lax` session cookie containing a random hex identifier solely to isolate one visitor's Simulated Tip Studio sandbox from other visitors. No cross-site tracking or third-party cookies are used.

## 3. Third-Party Network Connections

PatronWall makes outbound network requests **only** to the configured Pi Mainnet Horizon endpoint (`HORIZON_URL`, default `https://api.mainnet.minepi.com`) to stream public ledger events and run silent cursor backfill. Zero external JavaScript CDNs, web font hosts, or telemetry endpoints are contacted.

## 4. Data Retention and Deletion

All persistent state resides inside the operator's local `/data` volume (`patronwall_data`). Operators can reset simulated preview data at any time via the Studio UI or delete all persisted data by removing the local SQLite database or Docker named volume.
