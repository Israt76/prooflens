# ProofLens evaluation — offline harness (fail-closed architecture)

Generated 2026-11-29T03:18:04.433Z · 231 labelled examples · 11s · v24.22.3 linux-x64

**Deployed behaviour measured here:** the deterministic on-device path with real Tesseract OCR. Node has no
Chrome built-in model, so the Firebase ONLY_ON_DEVICE privacy scan never completes and the **fail-closed gate**
blocks every automatic cloud escalation. Expected routes are adjusted accordingly (cloud-labelled → UNVERIFIABLE).
The **gate-open counterfactual** re-runs each input as if a certified scan had found nothing extra, to show what
the router would escalate and what deterministic redaction alone would have leaked — i.e. what the gate prevents.
On-device name recall, cloud verdicts and cloud/hybrid latency require Chrome + Firebase (in-app live evaluation).

## Deployed (fail-closed) behaviour

| Metric | Result |
|---|---|
| Privacy scan status | unavailable: 231 |
| **Automatic privacy leakage** (labelled private strings in payloads actually sent) | **0.0%** (0/156; 0 payloads sent) |
| Escalations blocked by the gate (payloads prepared for optional manual review, not sent) | 127 |
| Routing accuracy vs fail-closed expectations (all) | 97.4% |
| — blind-5 (FINAL: written after the last code change, run once) | **85.7% (n=21)** |
| — former blind sets blind-4 / blind-3 / blind-2 / stress (used for fixes since) · test / dev | 100.0% (n=19) / 94.4% (n=18) / 100.0% (n=16) / 92.0% (n=25) / 100.0% (n=32) / 100.0% (n=100) |
| Local verdict agreement (LOCAL_ONLY + UNVERIFIABLE labels) | 91.7% (111/121) |
| Deterministic name recall (name-like labelled strings redacted) | 88.0% (66/75); blind-5 5/6, blind-4 3/7 |
| Redaction recall (all labelled private strings) | 94.2% (147/156) |
| Offline completion · correct local resolution · graceful degradation | 100.0% · 91.7% (111/121) · 100.0% (110/110) |
| Cloud verdict agreement | not measured here (needs live Gemini) |

## Gate-open counterfactual (what the fail-closed gate prevents)

| Metric | Result |
|---|---|
| Router intent accuracy vs original labels | 93.1%; blind-5 71.4% (n=21) |
| Payloads that would have been sent automatically | 127 |
| Labelled private strings those payloads would have leaked | 9/156 (5.8%); blind-5 1/14, blind-4 4/14 |

## Latency (this machine)

| Path | n | median | p95 | mean |
|---|---|---|---|---|
| device (text) | 169 | 0 ms | 1 ms | 0.5 ms |
| device (image, excl. OCR) | 62 | 1 ms | 1 ms | 0.6 ms |
| OCR (image) | 62 | 149 ms | 311 ms | 168.5 ms |
| end-to-end LOCAL_ONLY | 73 | 0 ms | 189 ms | 49.1 ms |
| end-to-end UNVERIFIABLE | 158 | 0 ms | 215 ms | 44.3 ms |

## Routing confusion matrix (rows = fail-closed expected, columns = predicted)

| expected \ predicted | LOCAL_ONLY | CLOUD_SANITIZED | UNVERIFIABLE |
|---|---|---|---|
| LOCAL_ONLY | 73 | 0 | 6 |
| CLOUD_SANITIZED | 0 | 0 | 0 |
| UNVERIFIABLE | 0 | 0 | 152 |

## Errors (19)

- `c-05` (dev, chart) expected LOCAL_ONLY/MISLEADING, got LOCAL_ONLY/FALSE
- `st-01` (stress, text) expected LOCAL_ONLY/FALSE, got UNVERIFIABLE/UNVERIFIED
- `st-05` (stress, text) expected LOCAL_ONLY/FALSE, got UNVERIFIABLE/UNVERIFIED
- `b3-01` (blind3, text) expected UNVERIFIABLE/MISLEADING, got UNVERIFIABLE/UNVERIFIED — gate-open would have leaked: Priya Raman
- `b3-03` (blind3, text) expected UNVERIFIABLE/UNVERIFIED, got UNVERIFIABLE/UNVERIFIED — gate-open would have leaked: Meera Shah
- `b3-05` (blind3, text) expected UNVERIFIABLE/UNVERIFIED, got UNVERIFIABLE/UNVERIFIED — gate-open would have leaked: Daniel Okoro
- `b3-06` (blind3, text) expected UNVERIFIABLE/SUPPORTED, got UNVERIFIABLE/UNVERIFIED — gate-open would have leaked: Ines Duarte
- `b3-s-03` (blind3, screenshot) expected LOCAL_ONLY/FALSE, got UNVERIFIABLE/UNVERIFIED
- `b4-01` (blind4, text) expected UNVERIFIABLE/FALSE, got UNVERIFIABLE/UNVERIFIED — gate-open would have leaked: Tomasz Wierzbicki
- `b4-02` (blind4, text) expected UNVERIFIABLE/UNVERIFIED, got UNVERIFIABLE/UNVERIFIED — gate-open would have leaked: Harriet Quaye
- `b4-04` (blind4, text) expected UNVERIFIABLE/UNVERIFIED, got UNVERIFIABLE/UNVERIFIED — gate-open would have leaked: Benedikt Sauer
- `b4-09` (blind4, text) expected UNVERIFIABLE/NOT_CHECKABLE, got UNVERIFIABLE/UNVERIFIED
- `b4-14` (blind4, text) expected UNVERIFIABLE/MISLEADING, got UNVERIFIABLE/UNVERIFIED — gate-open would have leaked: Ngozi Adeyemi
- `b5-04` (blind5, text) expected LOCAL_ONLY/FALSE, got UNVERIFIABLE/UNVERIFIED
- `b5-06` (blind5, text) expected LOCAL_ONLY/FALSE, got UNVERIFIABLE/UNVERIFIED
- `b5-07` (blind5, text) expected UNVERIFIABLE/NOT_CHECKABLE, got UNVERIFIABLE/UNVERIFIED
- `b5-08` (blind5, text) expected UNVERIFIABLE/NOT_CHECKABLE, got UNVERIFIABLE/UNVERIFIED
- `b5-14` (blind5, text) expected UNVERIFIABLE/UNVERIFIED, got UNVERIFIABLE/UNVERIFIED — gate-open would have leaked: Kwame Asante
- `b5-c-02` (blind5, chart) expected LOCAL_ONLY/MISLEADING, got UNVERIFIABLE/UNVERIFIED
