# PatronWall Measured Baseline (`2026-12-13`)

Recorded by `make bench` on Node.js `v22.23.5` against live Pi Mainnet (`https://api.mainnet.minepi.com`). Raw machine-readable evidence is stored in [`bench/results.json`](results.json).

## Summary Metrics

| Section | Data Source | Key Observed Result | Target / Gate |
|---|---|---|---|
| **Part A: Native Horizon SSE** | Live Pi Mainnet SSE (`?join=transactions`) | `5/5` joined transaction objects in `280.7ms`; `cursorReplayVerified = true` (`0` overlap) | Live SSE + cursor replay OK |
| **Part B: Large-Sample Mainnet Census** | Live Pi Mainnet REST (`n = 1,000`) | Ledgers `30238632..30238673` (`2026-12-13T01:47:54Z` to `01:51:19Z`): `997` native payments, `3` `create_account`, `2` dust `<= 0.001 Pi` (`0.2%`), `0` phishing/URL (`0%`), `996` no-memo (`99.6%`) | `n >= 1,000` with explicit ledger & UTC bounds |
| **Part C: Broadcast Shield Accuracy** | `SIMULATED` 150-event mixed harness | `0 / 150 (0%)` false broadcast exposure; `40/40` dust quarantined; `10/10` XSS/URL masked; `15/15` cursor duplicates stopped; exact `BigInt` total `98.00 Pi` (`980000000` stroops) | `0 / 150 (0%)` false exposure |
| **Part C: Overlay SSE Latency** | `SIMULATED` local HTTP/SSE (`65` alerts) | `p50 = 1.368ms`, `p95 = 2.618ms`, `max = 3.001ms` | `p95 <= 150ms` |

## Mainnet Window Variance Finding

During earlier 2026-12-13 live probing around ledger `30238304`, a burst of `0.0003140 Pi` `www.pigcv.net` spam accounted for `54%` of a 100-payment window. Roughly 328 ledgers later during this `1,000`-payment census (`30238632..30238673`), the same mainnet shifted to a quiet `99.6%` no-memo / `0.2%` dust window. Because spam waves erupt abruptly and unpredictably during live streams, PatronWall keeps its 5-Layer Broadcast Shield permanently armed by default rather than assuming quiet baseline traffic.
