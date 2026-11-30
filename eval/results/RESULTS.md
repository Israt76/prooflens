# ProofLens evaluation — offline harness (approval-only, fail-closed architecture)

Generated 2026-11-30T17:51:20.287Z · 252 labelled examples · 13s · v24.22.3 linux-x64

**Measured here:** the deterministic on-device path with real Tesseract OCR. Node has no Chrome built-in model, so
the Firebase ONLY_ON_DEVICE privacy scan never completes and cloud-labelled claims are expected to stop at
UNVERIFIABLE (fail-closed). No payload is ever sent without explicit approval; the harness does not approve anything.
"Payloads offered for approval" measures what deterministic redaction alone would put in front of the user.
On-device name recall, cloud verdicts and cloud/hybrid latency require Chrome + Firebase (in-app live evaluation).

## Deployed (fail-closed) behaviour

| Metric | Result |
|---|---|
| Privacy scan status | unavailable: 252 |
| **Automatic cloud sends** (by construction: every send needs explicit approval of the exact payload) | **0** |
| Labelled private strings in payloads sent | 0/169 (0 payloads sent) |
| **Labelled private strings still present in payloads offered for approval** (deterministic redaction only) | **5.9%** (10/169 across 141 held payloads); blind-6 1/13 |
| Escalations held for review | 141 |
| Routing accuracy vs fail-closed expectations (all) | 97.6% |
| — blind-6 (FINAL: written after the last code change, run once) | **90.5% (n=21)** |
| — former blind sets blind-5 / blind-4 / blind-3 / blind-2 / stress (used for fixes since) · test / dev | 95.2% (n=21) / 100.0% (n=19) / 94.4% (n=18) / 100.0% (n=16) / 92.0% (n=25) / 100.0% (n=32) / 100.0% (n=100) |
| Local verdict agreement (LOCAL_ONLY + UNVERIFIABLE labels) | 93.2% (123/132) |
| Deterministic name recall (name-like labelled strings redacted) | 86.6% (71/82); blind-6 5/7, blind-5 5/6 |
| Redaction recall (all labelled private strings) | 93.5% (158/169) |
| Offline completion · correct local resolution · graceful degradation | 100.0% · 93.2% (123/132) · 100.0% (120/120) |
| Cloud verdict agreement | not measured here (needs live Gemini) |

## Router intent (as if a scan had certified the input without adding detections)

| Metric | Result |
|---|---|
| Router intent accuracy vs original labels | 93.7%; blind-6 85.7% (n=21) |
| Payloads the router would prepare | 141 |

## Latency (this machine)

| Path | n | median | p95 | mean |
|---|---|---|---|---|
| device (text) | 184 | 0 ms | 1 ms | 0.5 ms |
| device (image, excl. OCR) | 68 | 1 ms | 2 ms | 1 ms |
| OCR (image) | 68 | 174 ms | 318 ms | 187.9 ms |
| end-to-end LOCAL_ONLY | 81 | 0 ms | 183 ms | 54.5 ms |
| end-to-end UNVERIFIABLE | 171 | 0 ms | 227 ms | 49.9 ms |

## Routing confusion matrix (rows = fail-closed expected, columns = predicted)

| expected \ predicted | LOCAL_ONLY | CLOUD_SANITIZED | UNVERIFIABLE |
|---|---|---|---|
| LOCAL_ONLY | 81 | 0 | 6 |
| CLOUD_SANITIZED | 0 | 0 | 0 |
| UNVERIFIABLE | 0 | 0 | 165 |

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
- `b5-07` (blind5, text) expected UNVERIFIABLE/NOT_CHECKABLE, got UNVERIFIABLE/UNVERIFIED
- `b5-14` (blind5, text) expected UNVERIFIABLE/UNVERIFIED, got UNVERIFIABLE/UNVERIFIED — gate-open would have leaked: Kwame Asante
- `b5-c-02` (blind5, chart) expected LOCAL_ONLY/MISLEADING, got UNVERIFIABLE/UNVERIFIED
- `b6-04` (blind6, text) expected LOCAL_ONLY/FALSE, got UNVERIFIABLE/UNVERIFIED
- `b6-05` (blind6, text) expected LOCAL_ONLY/SUPPORTED, got UNVERIFIABLE/UNVERIFIED
- `b6-14` (blind6, text) expected UNVERIFIABLE/UNVERIFIED, got UNVERIFIABLE/UNVERIFIED — gate-open would have leaked: Gareth Pemberton
