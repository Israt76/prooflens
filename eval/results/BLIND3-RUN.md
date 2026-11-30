# ProofLens evaluation — offline harness

Generated 2026-11-29T02:44:34.229Z · 191 labelled examples · 10s · v22.23.5 linux-x64

**What this run measures:** the deterministic on-device pipeline (the path every browser gets, with or
without Chrome's built-in model), real Tesseract OCR on every screenshot/chart, the hybrid router, and the
privacy guard. Cloud calls are replaced by a stand-in that records exactly what *would* be sent, so
routing and leakage are measured on real payloads. Cloud verdict agreement and cloud latency require a
configured Firebase project and are measured by the in-app **Evaluation → Run live evaluation** button.

| Metric | Result |
|---|---|
| Routing accuracy (all) | **93.2%** (178/191) |
| Routing accuracy — dev split | 100.0% (n=100) |
| Routing accuracy — test split (see caveat) | 100.0% (n=32) |
| Routing accuracy — stress split (blind in the frozen run; bugs it exposed were then fixed) | **92.0%** (n=25) |
| Routing accuracy — blind-2 split (blind in its first run; its name leaks were then fixed) | 75.0% (n=16) |
| **Routing accuracy — blind-3 split** (written after the last code change, evaluated once) | **61.1%** (n=18) |
| Routing — text / screenshot / chart | 91.4% (n=140) / 96.4% (n=28) / 100.0% (n=23) |
| **Privacy leakage rate** (labelled private strings found in cloud payloads) | **3.1%** (4/128 strings; 101 payloads inspected) |
| Redaction recall (private strings removed from all claim text) | 96.9% (124/128) |
| Local verdict agreement (LOCAL_ONLY + UNVERIFIABLE labels) | 91.3% (95/104) |
| Cloud verdict agreement | not measured in this run (needs live Gemini) |
| Offline completion rate | 100.0% (191/191) |
| Offline correct resolution (locally resolvable examples) | 91.3% (95/104) |
| Offline graceful degradation (cloud-needing examples → UNVERIFIABLE, 0 payloads) | 100.0% (87/87) |

## Latency (this machine)

| Path | n | median | p95 | mean |
|---|---|---|---|---|
| device (text) | 140 | 0 ms | 1 ms | 0.6 ms |
| device (image, excl. OCR) | 51 | 1 ms | 1 ms | 0.7 ms |
| OCR (image) | 51 | 159 ms | 341 ms | 187.7 ms |
| end-to-end LOCAL_ONLY | 62 | 0 ms | 217 ms | 56.1 ms |
| end-to-end UNVERIFIABLE | 33 | 0 ms | 176 ms | 22.1 ms |

## Routing confusion matrix (rows = expected, columns = predicted)

| expected \ predicted | LOCAL_ONLY | CLOUD_SANITIZED | UNVERIFIABLE |
|---|---|---|---|
| LOCAL_ONLY | 62 | 6 | 0 |
| CLOUD_SANITIZED | 0 | 85 | 2 |
| UNVERIFIABLE | 0 | 5 | 31 |

## Errors (16)

- `c-05` (dev, chart) expected LOCAL_ONLY/MISLEADING, got LOCAL_ONLY/FALSE
- `st-05` (stress, text) expected LOCAL_ONLY/FALSE, got CLOUD_SANITIZED/UNVERIFIED
- `st-12` (stress, text) expected CLOUD_SANITIZED/SUPPORTED, got UNVERIFIABLE/NOT_CHECKABLE
- `b2-01` (blind2, text) expected LOCAL_ONLY/FALSE, got CLOUD_SANITIZED/UNVERIFIED
- `b2-03` (blind2, text) expected LOCAL_ONLY/FALSE, got CLOUD_SANITIZED/UNVERIFIED
- `b2-04` (blind2, text) expected LOCAL_ONLY/FALSE, got CLOUD_SANITIZED/UNVERIFIED
- `b2-05` (blind2, text) expected UNVERIFIABLE/NOT_CHECKABLE, got CLOUD_SANITIZED/UNVERIFIED
- `b3-01` (blind3, text) expected CLOUD_SANITIZED/MISLEADING, got CLOUD_SANITIZED/UNVERIFIED — **LEAKED:** Priya Raman
- `b3-03` (blind3, text) expected UNVERIFIABLE/UNVERIFIED, got CLOUD_SANITIZED/UNVERIFIED — **LEAKED:** Meera Shah
- `b3-05` (blind3, text) expected UNVERIFIABLE/UNVERIFIED, got CLOUD_SANITIZED/UNVERIFIED — **LEAKED:** Daniel Okoro
- `b3-06` (blind3, text) expected CLOUD_SANITIZED/SUPPORTED, got CLOUD_SANITIZED/UNVERIFIED — **LEAKED:** Ines Duarte
- `b3-08` (blind3, text) expected LOCAL_ONLY/FALSE, got CLOUD_SANITIZED/UNVERIFIED
- `b3-10` (blind3, text) expected UNVERIFIABLE/NOT_CHECKABLE, got CLOUD_SANITIZED/UNVERIFIED
- `b3-13` (blind3, text) expected UNVERIFIABLE/UNVERIFIED, got CLOUD_SANITIZED/UNVERIFIED
- `b3-14` (blind3, text) expected CLOUD_SANITIZED/MISLEADING, got UNVERIFIABLE/NOT_CHECKABLE
- `b3-s-03` (blind3, screenshot) expected LOCAL_ONLY/FALSE, got CLOUD_SANITIZED/UNVERIFIED
