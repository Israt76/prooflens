# ProofLens evaluation — offline harness

Generated 2026-11-29T01:26:04.615Z · 173 labelled examples · 9s · v22.23.5 linux-x64

**What this run measures:** the deterministic on-device pipeline (the path every browser gets, with or
without Chrome's built-in model), real Tesseract OCR on every screenshot/chart, the hybrid router, and the
privacy guard. Cloud calls are replaced by a stand-in that records exactly what *would* be sent, so
routing and leakage are measured on real payloads. Cloud verdict agreement and cloud latency require a
configured Firebase project and are measured by the in-app **Evaluation → Run live evaluation** button.

| Metric | Result |
|---|---|
| Routing accuracy (all) | **94.8%** (164/173) |
| Routing accuracy — dev split | 100.0% (n=100) |
| Routing accuracy — test split (see caveat) | 100.0% (n=32) |
| Routing accuracy — stress split (blind in the frozen run; bugs it exposed were then fixed) | **88.0%** (n=25) |
| **Routing accuracy — blind-2 split** (written after the last code change, evaluated once) | **62.5%** (n=16) |
| Routing — text / screenshot / chart | 92.9% (n=126) / 100.0% (n=25) / 100.0% (n=22) |
| **Privacy leakage rate** (labelled private strings found in cloud payloads) | **1.8%** (2/110 strings; 86 payloads inspected) |
| Redaction recall (private strings removed from all claim text) | 98.2% (108/110) |
| Local verdict agreement (LOCAL_ONLY + UNVERIFIABLE labels) | 93.8% (90/96) |
| Cloud verdict agreement | not measured in this run (needs live Gemini) |
| Offline completion rate | 100.0% (173/173) |
| Offline correct resolution (locally resolvable examples) | 93.8% (90/96) |
| Offline graceful degradation (cloud-needing examples → UNVERIFIABLE, 0 payloads) | 100.0% (77/77) |

## Latency (this machine)

| Path | n | median | p95 | mean |
|---|---|---|---|---|
| device (text) | 126 | 0 ms | 1 ms | 0.7 ms |
| device (image, excl. OCR) | 47 | 1 ms | 1 ms | 0.8 ms |
| OCR (image) | 47 | 180 ms | 317 ms | 195.7 ms |
| end-to-end LOCAL_ONLY | 60 | 0 ms | 229 ms | 59.2 ms |
| end-to-end UNVERIFIABLE | 33 | 0 ms | 184 ms | 23 ms |

## Routing confusion matrix (rows = expected, columns = predicted)

| expected \ predicted | LOCAL_ONLY | CLOUD_SANITIZED | UNVERIFIABLE |
|---|---|---|---|
| LOCAL_ONLY | 60 | 4 | 0 |
| CLOUD_SANITIZED | 0 | 74 | 3 |
| UNVERIFIABLE | 0 | 2 | 30 |

## Errors (11)

- `c-05` (dev, chart) expected LOCAL_ONLY/MISLEADING, got LOCAL_ONLY/FALSE
- `st-05` (stress, text) expected LOCAL_ONLY/FALSE, got CLOUD_SANITIZED/UNVERIFIED
- `st-12` (stress, text) expected CLOUD_SANITIZED/SUPPORTED, got UNVERIFIABLE/NOT_CHECKABLE
- `st-17` (stress, text) expected CLOUD_SANITIZED/UNVERIFIED, got UNVERIFIABLE/UNVERIFIED
- `b2-01` (blind2, text) expected LOCAL_ONLY/FALSE, got CLOUD_SANITIZED/UNVERIFIED
- `b2-03` (blind2, text) expected LOCAL_ONLY/FALSE, got CLOUD_SANITIZED/UNVERIFIED
- `b2-04` (blind2, text) expected LOCAL_ONLY/FALSE, got CLOUD_SANITIZED/UNVERIFIED
- `b2-05` (blind2, text) expected UNVERIFIABLE/NOT_CHECKABLE, got CLOUD_SANITIZED/UNVERIFIED
- `b2-11` (blind2, text) expected CLOUD_SANITIZED/SUPPORTED, got CLOUD_SANITIZED/UNVERIFIED — **LEAKED:** Elena Popescu
- `b2-12` (blind2, text) expected CLOUD_SANITIZED/FALSE, got UNVERIFIABLE/UNVERIFIED
- `b2-13` (blind2, text) expected UNVERIFIABLE/UNVERIFIED, got CLOUD_SANITIZED/UNVERIFIED — **LEAKED:** Jordan Blake
