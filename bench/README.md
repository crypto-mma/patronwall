# PatronWall Benchmark Suite (`make bench`)

This benchmark measures live Pi Mainnet Horizon SSE behavior, large-sample Pi Mainnet payment/spam distribution (`n >= 1,000`), and deterministic 5-Layer Broadcast Shield accuracy + overlay SSE latency (`n = 150`, explicitly labeled `SIMULATED`).

## Running Locally

```bash
make bench
```

Output is written to [`bench/results.json`](results.json).

## Three-Part Measurement Design

1. **Part A (`LIVE_PI_MAINNET_HORIZON_SSE`)**
   - Opens a real `Accept: text/event-stream` connection to `https://api.mainnet.minepi.com/payments?cursor=...&join=transactions` with `Last-Event-ID`.
   - Verifies inline joined `transaction` objects are delivered on every frame and confirms cursor replay resumes strictly after the persisted `paging_token` with `0` overlap duplicates.
2. **Part B (`LIVE_PI_MAINNET_HORIZON_REST`, `n >= 1,000`)**
   - Paginates `GET /payments?order=desc&limit=200&join=transactions` across 5 pages (`1,000` operations) and records exact `startLedger`, `endLedger`, `startUtc`, `endUtc`, native payment count, dust (`<= 0.001 Pi`) ratio, phishing/URL memo ratio, and no-memo ratio.
   - Because Pi Mainnet spam waves swing sharply across minutes (from 54% `0.0003140 Pi` `www.pigcv.net` spam bursts to quiet 99%+ no-memo windows), single 100-payment snapshots are misleading; this census always records a `>= 1,000` window with explicit ledger and UTC bounds.
3. **Part C (`SIMULATED_DETERMINISTIC_150_EVENT_HARNESS`, labeled `SIMULATED`)**
   - Injects 150 deterministic mixed events against a real local PatronWall HTTP/SSE server and SQLite database:
     - 45 single-operation normal verified tips (`1.50 Pi`)
     - 10 multi-operation transaction payments (5 shared `tx_hash` pairs with distinct `op_id`, `2.00 Pi` each)
     - 10 valid tips below popup threshold (`0.05 Pi`, silent ledger credit, `0` popups)
     - 10 self-transfers (`from === to`, rejected)
     - 10 `create_account` operations (rejected)
     - 40 `0.0003140 Pi` `www.pigcv.net` dust spam transfers (quarantined, `0` ledger/goal/alert impact)
     - 10 XSS & phishing URL injection tips (`1.00 Pi`, memo masked to `[Message Filtered]`, `0` raw script/URL broadcast)
     - 15 reconnect cursor duplicate `(tx_hash, op_id)` replays (stopped by `UNIQUE(tx_hash, op_id)`, `0` duplicate credits/alerts)
   - Measures real end-to-end ingestion-to-SSE-overlay delivery `p50` and `p95` latency (target `p95 <= 150ms`) and verifies `0 / 150 (0%)` false broadcast exposure plus exact `BigInt` stroop reconciliation (`980,000,000 stroops` = `98.00 Pi`).
