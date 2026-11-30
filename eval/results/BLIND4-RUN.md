# ProofLens evaluation — offline harness (fail-closed architecture)

Generated 2026-11-29T02:59:15.696Z · 210 labelled examples · 11s · v24.22.3 linux-x64

**Deployed behaviour measured here:** the deterministic on-device path with real Tesseract OCR. Node has no
Chrome built-in model, so the Firebase ONLY_ON_DEVICE privacy scan never completes and the **fail-closed gate**
blocks every automatic cloud escalation. Expected routes are adjusted accordingly (cloud-labelled → UNVERIFIABLE).
The **gate-open counterfactual** re-runs each input as if a certified scan had found nothing extra, to show what
the router would escalate and what deterministic redaction alone would have leaked — i.e. what the gate prevents.
On-device name recall, cloud verdicts and cloud/hybrid latency require Chrome + Firebase (in-app live evaluation).

## Deployed (fail-closed) behaviour

| Metric | Result |
|---|---|
| Privacy scan status | unavailable: 210 |
| **Automatic privacy leakage** (labelled private strings in payloads actually sent) | **0.0%** (0/142; 0 payloads sent) |
| Escalations blocked by the gate (payloads prepared for optional manual review, not sent) | 118 |
| Routing accuracy vs fail-closed expectations (all) | 95.7% |
| — blind-4 (written after the fail-closed change, run once) | **84.2% (n=19)** |
| — blind-3 / blind-2 / stress / test / dev | 88.9% (n=18) / 81.3% (n=16) / 96.0% (n=25) / 100.0% (n=32) / 100.0% (n=100) |
| Local verdict agreement (LOCAL_ONLY + UNVERIFIABLE labels) | 88.3% (98/111) |
| Deterministic name recall (name-like labelled strings redacted) | 88.4% (61/69); blind-4 3/7, blind-3 9/13 |
| Redaction recall (all labelled private strings) | 94.4% (134/142) |
| Offline completion · correct local resolution · graceful degradation | 100.0% · 88.3% (98/111) · 100.0% (99/99) |
| Cloud verdict agreement | not measured here (needs live Gemini) |

## Gate-open counterfactual (what the fail-closed gate prevents)

| Metric | Result |
|---|---|
| Router intent accuracy vs original labels | 91.4%; blind-4 73.7% (n=19) |
| Payloads that would have been sent automatically | 118 |
| Labelled private strings those payloads would have leaked | 8/142 (5.6%); blind-4 4/14, blind-3 4/18 |

## Latency (this machine)

| Path | n | median | p95 | mean |
|---|---|---|---|---|
| device (text) | 154 | 0 ms | 1 ms | 0.7 ms |
| device (image, excl. OCR) | 56 | 1 ms | 1 ms | 0.9 ms |
| OCR (image) | 56 | 174 ms | 328 ms | 187.4 ms |
| end-to-end LOCAL_ONLY | 63 | 0 ms | 203 ms | 59.6 ms |
| end-to-end UNVERIFIABLE | 147 | 0 ms | 235 ms | 47.1 ms |

## Routing confusion matrix (rows = fail-closed expected, columns = predicted)

| expected \ predicted | LOCAL_ONLY | CLOUD_SANITIZED | UNVERIFIABLE |
|---|---|---|---|
| LOCAL_ONLY | 63 | 0 | 9 |
| CLOUD_SANITIZED | 0 | 0 | 0 |
| UNVERIFIABLE | 0 | 0 | 138 |

## Errors (21)

- `c-05` (dev, chart) expected LOCAL_ONLY/MISLEADING, got LOCAL_ONLY/FALSE
- `st-05` (stress, text) expected LOCAL_ONLY/FALSE, got UNVERIFIABLE/UNVERIFIED
- `b2-01` (blind2, text) expected LOCAL_ONLY/FALSE, got UNVERIFIABLE/UNVERIFIED
- `b2-03` (blind2, text) expected LOCAL_ONLY/FALSE, got UNVERIFIABLE/UNVERIFIED
- `b2-04` (blind2, text) expected LOCAL_ONLY/FALSE, got UNVERIFIABLE/UNVERIFIED
- `b2-05` (blind2, text) expected UNVERIFIABLE/NOT_CHECKABLE, got UNVERIFIABLE/UNVERIFIED
- `b3-01` (blind3, text) expected UNVERIFIABLE/MISLEADING, got UNVERIFIABLE/UNVERIFIED — gate-open would have leaked: Priya Raman
- `b3-03` (blind3, text) expected UNVERIFIABLE/UNVERIFIED, got UNVERIFIABLE/UNVERIFIED — gate-open would have leaked: Meera Shah
- `b3-05` (blind3, text) expected UNVERIFIABLE/UNVERIFIED, got UNVERIFIABLE/UNVERIFIED — gate-open would have leaked: Daniel Okoro
- `b3-06` (blind3, text) expected UNVERIFIABLE/SUPPORTED, got UNVERIFIABLE/UNVERIFIED — gate-open would have leaked: Ines Duarte
- `b3-08` (blind3, text) expected LOCAL_ONLY/FALSE, got UNVERIFIABLE/UNVERIFIED
- `b3-10` (blind3, text) expected UNVERIFIABLE/NOT_CHECKABLE, got UNVERIFIABLE/UNVERIFIED
- `b3-s-03` (blind3, screenshot) expected LOCAL_ONLY/FALSE, got UNVERIFIABLE/UNVERIFIED
- `b4-01` (blind4, text) expected UNVERIFIABLE/FALSE, got UNVERIFIABLE/UNVERIFIED — gate-open would have leaked: Tomasz Wierzbicki
- `b4-02` (blind4, text) expected UNVERIFIABLE/UNVERIFIED, got UNVERIFIABLE/UNVERIFIED — gate-open would have leaked: Harriet Quaye
- `b4-04` (blind4, text) expected UNVERIFIABLE/UNVERIFIED, got UNVERIFIABLE/UNVERIFIED — gate-open would have leaked: Benedikt Sauer
- `b4-06` (blind4, text) expected LOCAL_ONLY/FALSE, got UNVERIFIABLE/UNVERIFIED
- `b4-08` (blind4, text) expected LOCAL_ONLY/FALSE, got UNVERIFIABLE/UNVERIFIED
- `b4-09` (blind4, text) expected UNVERIFIABLE/NOT_CHECKABLE, got UNVERIFIABLE/UNVERIFIED
- `b4-14` (blind4, text) expected UNVERIFIABLE/MISLEADING, got UNVERIFIABLE/UNVERIFIED — gate-open would have leaked: Ngozi Adeyemi
- `b4-s-03` (blind4, screenshot) expected LOCAL_ONLY/FALSE, got UNVERIFIABLE/UNVERIFIED
