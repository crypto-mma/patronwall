# PatronWall Measured Baseline (`2026-12-13`)

Recorded by `make bench` on Node.js `v22.23.5` against live Pi Mainnet (`https://api.mainnet.minepi.com`) completed at `2026-12-13T02:14:54.742Z`. Raw machine-readable evidence is stored in [`bench/results.json`](results.json).

## Summary Metrics

| Section | Data Source | Key Observed Result | Target / Gate |
|---|---|---|---|
| **Part A: Native Horizon SSE** | Live Pi Mainnet SSE (`?join=transactions`) | `5/5` joined transaction objects in `612ms` (ledger `30238954`); `cursorReplayVerified = true` (`replayReturnedCount = 2`, `0` overlap) | Live SSE + cursor replay OK |
| **Part B: Large-Sample Mainnet Census** | Live Pi Mainnet REST (`n = 1,000`) | Ledgers `30238908..30238953` (`2026-12-13T02:10:54Z` to `2026-12-13T02:14:39Z`): `994` native payments, `6` `create_account`, `116` dust `<= 0.001 Pi` (`11.67%`, including `65` exact `0.0003140 Pi` transfers), `65` phishing/URL memos (`6.5%`), `912` no-memo (`91.2%`), `88` non-empty memos (`8.8%`) | `n >= 1,000` with explicit ledger & UTC bounds |
| **Part C: Broadcast Shield Accuracy** | `SIMULATED` 150-event mixed harness | `0 / 150 (0%)` false broadcast exposure; `40/40` dust quarantined; `10/10` XSS/URL masked; `15/15` cursor duplicates stopped; exact `BigInt` total `98.00 Pi` (`980,000,000` stroops) | `0 / 150 (0%)` false exposure |
| **Part C: Overlay SSE Latency** | `SIMULATED` local HTTP/SSE (`65` alerts) | `p50 = 1.285ms`, `p95 = 2.429ms`, `max = 3.651ms` | `p95 <= 150ms` |

## Mainnet Census Observation

Across the archived `1,000`-operation Pi Mainnet window (`30238908..30238953`, `2026-12-13T02:10:54Z` to `2026-12-13T02:14:39Z`), `116` of `994` native payments (`11.67%`) were `<= 0.001 Pi` dust, including `65` exact `0.0003140 Pi` transfers, and `65` of `1,000` operations (`6.5%`) carried phishing/URL memos while `912` (`91.2%`) had no memo. Because dust and phishing-URL bursts occur directly on live Pi Mainnet, PatronWall keeps its 5-Layer Broadcast Shield permanently armed by default.
