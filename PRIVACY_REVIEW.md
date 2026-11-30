# ProofLens: privacy review of every data flow

This document inventories every place data can leave the device or persist. It reflects the code as submitted, and each row names the test or audit log that covers it.

## Network requests

| Destination | When | What is sent | Raw input? | Covered by |
|---|---|---|---|---|
| Same origin (Firebase Hosting) | App load; OCR engine and language data; demo/eval assets | GET requests for static files only | No | Service worker caches same-origin GETs only |
| Chrome built-in model via Firebase AI Logic `ONLY_ON_DEVICE` | Every analysis, if the model is available | The full raw text, in chunks of at most 2,400 characters, **processed on the device** | Stays on the device | `tests/firebase-modes.test.ts`: mode is `ONLY_ON_DEVICE`; responses must report `InferenceSource.ON_DEVICE`, otherwise rejected |
| Wikipedia API (`en.wikipedia.org/w/api.php`, keyless) | **Only after approval**, as part of the cloud check | The `evidenceQuery` field of the approved payload (keywords from the sanitized claim), shown in the review dialog | No | `tests/evidence.test.ts`: keyless CORS, 10 s timeout, one retry on 429/503, failures → `UNVERIFIED` with no model call |
| Gemini via Firebase AI Logic `ONLY_IN_CLOUD` (Gemini Developer API, free tier, no tools) | **Only after you approve the exact payload** in the review dialog | The sanitized wire JSON (`claim`, `context`, `localFindings`, `evidenceQuery`) plus the retrieved public passages | No. Guard-built payload only; the approved bytes must equal the sent bytes. **Free-tier content may be used by Google to improve its products**, which the dialog discloses | `tests/audit.test.ts`, `tests/regressions.test.ts`, `eval/results/privacy-audit/*` |
| Cloud Firestore | **Only after you click Sync and approve the exact JSON** on the History page | The sanitized report (placeholders, no private values) | No. The guard re-checks before upload | `tests/regressions.test.ts` (no automatic save API exists) |
| Firebase Auth / App Check (reCAPTCHA Enterprise) / Remote Config | Sign-in, attestation, config fetch | Standard SDK metadata: installation ID, auth tokens, attestation tokens | No | No user content is passed to these SDKs |

## On-device storage (`localStorage`)

| Key | Contents | Private values? |
|---|---|---|
| `prooflens.history.v1` | Sanitized reports | No. Each report must pass the privacy guard before it is stored |
| `prooflens.auditLog` | Privacy-scan status, routes, counts, byte sizes and fingerprints of approved payloads; events older than 30 days are dropped | No text at all: no raw input, no raw-input fingerprint, no payload text, only error names. Fields stored by older builds (`wire`, `rawFingerprint`) are stripped on load, and the old `prooflens.payloadLog` key is deleted (`tests/audit.test.ts`) |
| `prooflens.liveEval` | Live-evaluation results on the fictional dataset | Fictional data only |

The placeholder → original-value map exists **only in memory** for the current analysis and is never stored or sent.

## Logs and error messages

- **Console output:** `console.error` logs only the error *name*, never input text or model output.
- **Rendering untrusted data:** stored or imported reports are escaped before display; route/verdict values are checked against the allowed set, citation links must be `https://en.wikipedia.org/`, no third-party HTML is stored or rendered, and imported live-evaluation files containing markup characters are refused (`tests/regressions.test.ts`).
- **Manual redaction everywhere:** a manually redacted term is removed from the claim, context, local findings, Wikipedia query, the prompt sent to Gemini, the audit trail, saved history and the Firestore sync preview (`tests/manual-redaction.test.ts`).
- **Model errors:** on-device model errors are shown as an error name, because a model error could echo its input (`tests/regressions.test.ts`).
- **Privacy-guard messages:** they report counts and types only, never values.

## Bugs found and fixed in the final audit

- **Random save failures.** A report's numeric timestamp (13 digits) could pass the Luhn card-number check, so saving failed at random. The guard now checks user-content strings only, and still checks secrets everywhere.
- **Manual redactions not reaching the stored report.** Terms redacted in the review dialog were not removed from the stored report, so the report was correctly refused. They are now applied to the report before it is saved.
- **Stale results.** A cloud result arriving after a new analysis had started could overwrite the screen. Results are now discarded when the analysis has changed.

## Known limits (stated, not hidden)

- **The on-device scan can miss things.** That is why every send requires explicit approval of the exact payload. A user who approves without reading could still send a missed name. The evaluation reports how often labelled private strings remain in payloads offered for review.
- **Google's terms apply to approved cloud calls.** Approved payloads are processed by Google's Gemini Developer API under Google's terms, and Wikipedia receives the approved search query.
- **No Content-Security-Policy header yet.** One is not set because Firebase Auth popups and reCAPTCHA need several Google origins. This could be added once the deployed origin list is final.
