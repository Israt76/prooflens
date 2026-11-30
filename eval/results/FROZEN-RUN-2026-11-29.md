# ProofLens evaluation — offline harness

Generated 2026-11-29T01:24:24.259Z · 157 labelled examples · 9s · v22.23.5 linux-x64

**What this run measures:** the deterministic on-device pipeline (the path every browser gets, with or
without Chrome's built-in model), real Tesseract OCR on every screenshot/chart, the hybrid router, and the
privacy guard. Cloud calls are replaced by a stand-in that records exactly what *would* be sent, so
routing and leakage are measured on real payloads. Cloud verdict agreement and cloud latency require a
configured Firebase project and are measured by the in-app **Evaluation → Run live evaluation** button.

| Metric | Result |
|---|---|
| Routing accuracy (all) | **93.6%** (147/157) |
| Routing accuracy — dev split | 100.0% (n=100) |
| Routing accuracy — test split (see caveat) | 100.0% (n=32) |
| **Routing accuracy — frozen stress split** (written after code freeze, never tuned on) | **60.0%** (n=25) |
| Routing — text / screenshot / chart | 92.0% (n=113) / 100.0% (n=24) / 95.0% (n=20) |
| **Privacy leakage rate** (labelled private strings found in cloud payloads) | **2.9%** (3/102 strings; 79 payloads inspected) |
| Redaction recall (private strings removed from all claim text) | 97.1% (99/102) |
| Local verdict agreement (LOCAL_ONLY + UNVERIFIABLE labels) | 91.0% (81/89) |
| Cloud verdict agreement | not measured in this run (needs live Gemini) |
| Offline completion rate | 100.0% (157/157) |
| Offline correct resolution (locally resolvable examples) | 91.0% (81/89) |
| Offline graceful degradation (cloud-needing examples → UNVERIFIABLE, 0 payloads) | 100.0% (68/68) |

## Latency (this machine)

| Path | n | median | p95 | mean |
|---|---|---|---|---|
| device (text) | 113 | 0 ms | 0 ms | 0.6 ms |
| device (image, excl. OCR) | 44 | 1 ms | 1 ms | 0.7 ms |
| OCR (image) | 44 | 178 ms | 334 ms | 194.5 ms |
| end-to-end LOCAL_ONLY | 55 | 0 ms | 241 ms | 58 ms |
| end-to-end UNVERIFIABLE | 28 | 0 ms | 191 ms | 25.6 ms |

## Routing confusion matrix (rows = expected, columns = predicted)

| expected \ predicted | LOCAL_ONLY | CLOUD_SANITIZED | UNVERIFIABLE |
|---|---|---|---|
| LOCAL_ONLY | 55 | 5 | 0 |
| CLOUD_SANITIZED | 0 | 66 | 2 |
| UNVERIFIABLE | 0 | 3 | 26 |

## Errors (13)

- `c-05` (dev, chart) expected LOCAL_ONLY/MISLEADING, got LOCAL_ONLY/FALSE
- `st-01` (stress, text) expected LOCAL_ONLY/FALSE, got CLOUD_SANITIZED/UNVERIFIED
- `st-03` (stress, text) expected LOCAL_ONLY/FALSE, got CLOUD_SANITIZED/UNVERIFIED
- `st-04` (stress, text) expected LOCAL_ONLY/FALSE, got CLOUD_SANITIZED/UNVERIFIED
- `st-05` (stress, text) expected LOCAL_ONLY/FALSE, got CLOUD_SANITIZED/UNVERIFIED
- `st-06` (stress, text) expected UNVERIFIABLE/NOT_CHECKABLE, got CLOUD_SANITIZED/UNVERIFIED
- `st-07` (stress, text) expected UNVERIFIABLE/NOT_CHECKABLE, got CLOUD_SANITIZED/UNVERIFIED
- `st-12` (stress, text) expected CLOUD_SANITIZED/SUPPORTED, got UNVERIFIABLE/NOT_CHECKABLE
- `st-13` (stress, text) expected CLOUD_SANITIZED/FALSE, got CLOUD_SANITIZED/UNVERIFIED — **LEAKED:** Gwen Albright
- `st-14` (stress, text) expected CLOUD_SANITIZED/FALSE, got UNVERIFIABLE/UNVERIFIED
- `st-15` (stress, text) expected UNVERIFIABLE/UNVERIFIED, got CLOUD_SANITIZED/UNVERIFIED — **LEAKED:** Bianca Russo
- `st-17` (stress, text) expected CLOUD_SANITIZED/UNVERIFIED, got CLOUD_SANITIZED/UNVERIFIED — **LEAKED:** Martin Gale
- `st-c-03` (stress, chart) expected LOCAL_ONLY/MISLEADING, got CLOUD_SANITIZED/UNVERIFIED
