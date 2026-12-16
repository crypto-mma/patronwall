# PatronWall Measured Baseline (`2026-12-16`)

Recorded by `make bench` for release `v1.3.0` on Node.js `v22.24.0` against live Pi Mainnet (`https://api.mainnet.minepi.com`), completed at `2026-12-16T07:22:08.001Z`. Raw machine-readable evidence is stored in [`bench/results.json`](results.json).

## Summary Metrics

| Section | Data Source | Key Observed Result | Target / Gate |
|---|---|---|---|
| **Part A: Native Horizon SSE** | LIVE Pi Mainnet SSE (`?join=transactions`) | `5/5` joined transaction objects in `560.4ms` (ledger `30294480`); `cursorReplayVerified = true` (`replayReturnedCount = 2`, `0` overlap) | Live SSE + cursor replay OK |
| **Part B: Large-Sample Mainnet Census** | LIVE Pi Mainnet REST (`n = 1,000`) | Ledgers `30294230..30294481` (`2026-12-16T07:01:04Z` to `2026-12-16T07:21:59Z`): `977` native payments, `23` `create_account`, `10` dust `<= 0.001 Pi` (`1.02%`, including `0` exact `0.0003140 Pi`), `0` phishing/URL memos (`0%`), `980` no-memo (`98%`), `20` non-empty memos (`2%`) | `n >= 1,000` with explicit ledger & UTC bounds |
| **Part C: Broadcast Shield Accuracy** | SIMULATED 150-event mixed harness | `0 / 150 (0%)` false broadcast exposure; `40/40` dust quarantined; `10/10` XSS/URL masked; `15/15` cursor duplicates stopped; exact `BigInt` total `98.00 Pi` (`980,000,000` stroops) | `0 / 150 (0%)` false exposure |
| **Part C: Overlay SSE Latency** | SIMULATED local HTTP/SSE (`65` alerts) | `p50 = 1.088ms`, `p95 = 1.526ms`, `max = 2.49ms` | `p95 <= 150ms` |
| **Part D: Automated Tests** | Measured `node --test test/*.test.mjs` | `48/48` pass, `0` fail across `7` files | all pass |

## Mainnet Census Observation

Across the archived `1,000`-operation Pi Mainnet window (`30294230..30294481`), `10` of `977` native payments (`1.02%`) were `<= 0.001 Pi` dust, including `0` exact `0.0003140 Pi` transfers, and `0` of `1,000` operations (`0%`) carried phishing/URL memos while `980` (`98%`) had no memo. Because these ratios move between ledger windows, PatronWall keeps its 5-Layer Broadcast Shield armed by default.
