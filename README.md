# ProofLens: check online claims without giving your private data to cloud AI

[Open ProofLens](https://prooflens-10386.web.app/) · [Devpost description](DEVPOST.md) · [Three-minute demo script](DEMO_VIDEO_SCRIPT.md)

For judging, use desktop Chrome and try the three samples under **Analyze**. For a quick live check, go to **How it works → Live diagnostics**, expand **Cloud check**, review the fictional payload and approve it. The hosted app returned `SUPPORTED` with a validated quote from the [Octopus article](https://en.wikipedia.org/wiki/Octopus) on November 30, 2026, using Gemini 3.5 Flash-Lite through Firebase AI Logic.

Wikipedia search uses the approved evidence query. ProofLens ranks passages from the full article extract and sends only a bounded excerpt to the verifier. This allows it to find relevant material beyond Wikipedia's short extract limit.

**ProofLens** checks claims in text, screenshots, charts and social posts. It works through each input in three stages:

1. **On the device:** OCR; a Firebase AI Logic **`ONLY_ON_DEVICE`** privacy scan of the *entire* input (in chunks); deterministic detectors; redaction; local checks for arithmetic, contradictions, misleading charts, manipulation language and opinions.
2. **The hybrid router** decides, claim by claim, whether the device can finish (`LOCAL_ONLY`), whether real-world evidence is needed (`CLOUD_SANITIZED`), or whether to stop (`UNVERIFIABLE`). Each decision comes with an explanation.
3. **The cloud, only with your approval.** **Nothing is ever sent to the cloud automatically.** For a claim that needs evidence, ProofLens shows you the exact sanitized payload, and you can redact anything else before approving. ProofLens then retrieves sources itself (Wikipedia, free and keyless), and Gemini judges the claim **only against those passages**. A verdict counts only if its quotes match a relevant retrieved source word for word and it comes with a real explanation; otherwise the claim is reported as `UNVERIFIED`. All citations come from ProofLens's own retrieval, never from model output.

## Why hybrid inference is necessary

| | Device (Firebase `ONLY_ON_DEVICE` + local code) | Cloud (Firebase `ONLY_IN_CLOUD` Gemini) |
|---|---|---|
| Raw screenshots and text, which contain names, numbers and addresses | Scanned and redacted here. **Images never leave the device.** | Sees only a sanitized claim, and only after you approve it |
| Claims wrong by their own numbers or charts | Decided here, with **0 bytes sent** | Not used |
| Claims needing real-world evidence | Preliminary assessment, offline too | Verdict checked against retrieved sources, with verified quotes |

## Architecture

```
RAW INPUT ─▶ 🔒 DEVICE: OCR · deterministic detectors · ONLY_ON_DEVICE privacy scan of the whole input (chunked) · redaction · local analyzers
          ─▶ ⚡ HYBRID ROUTER (privacy risk · external-knowledge need · local confidence · complexity · network · Remote Config)
               ├─ LOCAL_ONLY ───────────────▶ 📋 report (0 bytes sent)
               ├─ UNVERIFIABLE ─────────────▶ 📋 report (opinion / private subject / offline / scan incomplete → fail-closed)
               └─ CLOUD_SANITIZED ─▶ 📦 payload held on device ─▶ 🔍 you review (and can redact more) ─▶ ✅ approve the final bytes
                                    ─▶ 🔎 Wikipedia retrieval (approved evidenceQuery) ─▶ ☁️ Gemini, no tools, judges ONLY those passages
                                    ─▶ ✔ quotes verified word-for-word against relevant sources (else UNVERIFIED) ─▶ 📋 report recalculated
History: saved on the device (sanitized). Firestore sync only after you approve the exact JSON.
```

## Privacy guarantee

What the code guarantees (217 tests, and logged by `npm run audit:privacy` in `eval/results/privacy-audit/`):

1. **No automatic cloud sends.** Every payload is sent only through `approveAndVerify`, which requires the exact bytes you approved; a tampered approval is rejected. In the review dialog you can redact any missed detail. The edited payload is re-checked by the guard, and you must approve the final content.
2. **Raw input goes only to `ONLY_ON_DEVICE` models.** Responses must report `InferenceSource.ON_DEVICE`.
3. **Whole-input scanning.** The scan covers the entire input in chunks of 2,400 characters or fewer, with nothing truncated. Cloud verification is *offered* only if every chunk was scanned. If any chunk fails, claims needing evidence stop at `UNVERIFIABLE` with the explanation: *"Cloud verification blocked because the on-device privacy scan was unavailable. ProofLens fails closed rather than risk sending unidentified private information."*
4. **A fail-closed payload guard.** Payloads containing a redacted value, the digits of a private number, or anything the detectors recognize are refused.
5. **Local-first history.** History is kept on the device in sanitized form. Firestore is written only after you approve the exact JSON.
6. **The audit log keeps no copies of content.** Events hold only statuses, routes, counts, byte sizes and fingerprints of approved payloads, for 30 days in this browser: no raw input, no fingerprint of raw input, no payload text and no model error text. If the scan missed something and you approved it anyway, the log is not a second copy. Sent payloads are kept in memory for the session only. See [PRIVACY_REVIEW.md](PRIVACY_REVIEW.md) for every data flow.

What it does **not** guarantee: that the scan finds every private detail. That's why approval is required. The evaluation reports how many labelled private strings remain in payloads offered for review.

## Why not Google Search grounding?

Google's pricing page lists Grounding with Google Search as **not available on the Gemini API free tier**; it is a paid-tier feature. The Gemini model itself is free of charge on the free tier.

To stay at $0 with no credit card, ProofLens retrieves evidence from Wikipedia's free, keyless API instead. It then validates the model's answer locally:

- every quote must appear verbatim in a passage ProofLens fetched;
- the source must be relevant to the claim (irrelevant search results are dropped before the model sees them);
- a definitive verdict needs at least one validated quote and an explanation;
- **the verdict must agree logically with the quotes, and keyword or number overlap alone never counts.** `src/core/agreement.ts` checks each quoted sentence structurally:
  - **who did what to whom:** the claim's verb must be present and the roles not reversed, with passive voice handled (*"Napoleon defeated Wellington"* is not supported by *"Wellington defeated Napoleon"*; it is `FALSE`);
  - **comparisons:** same dimension, direction and order (*"Jupiter is larger than Saturn"* is supported by *"Saturn is smaller than Jupiter"*, not by *"Saturn is larger than Jupiter"*);
  - **numbers bound to the right date and entity,** within one clause (*"15 million in 2006"* is not supported by *"9 million in 2006 and 15 million in 2020"*; an undated *"15 million"* is ambiguous and stays `UNVERIFIED`);
  - **exact quantities are exact** (205 ≠ 206 bones); stated precision (8,849 ≈ 8,848.86), approximations ("about") and bounds ("more than") are respected; units, years and durations are compared (*"orbits Earth every day"* vs *"every 27.3 days"*);
  - **negation is scoped to the clause** carrying the claim (*"Octopuses do not have bones; they have three hearts"* still supports *"three hearts"*; *"It is a misconception that…"* negates);
  - **all vs some:** *"most bats"* cannot support *"all bats"* (and does not refute it), *"not all"* refutes *"all"*, and *"in most countries"* does not support *"in every country"*;
  - **will vs may:** *"may cause"* or *"is projected to"* neither supports nor refutes *"causes"* or *"will"*;
  - **current vs former:** *"was the capital until 1960"*, *"formerly"* or *"in service from 1976 to 2003"* refutes a present-tense claim; a past description does not establish *"currently"*;
  - **populations and subgroups:** a newborn figure does not support a claim about adults, and a figure for adults does not establish one about everyone;
  - **parts vs totals:** *"2,000 employees, 500 of them in London"* does not support *"500 employees"*; *"including 30"* and *"12 of the 50"* are parts;
  - **planned vs completed:** *"is scheduled to open in 2027"* neither supports nor refutes *"opened in 2027"*;
  - **reported, not endorsed:** *"Some people claim that X"* never supports X; with *"…but this has been disproven"* or *"It is a myth that X"* it refutes X;
  - **different entity, place or condition:** *"the Tokyo Tower"* is not *"the Eiffel Tower"*; *"500 employees in its London office"* and *"boils at 70 °C at the summit of Everest"* neither support nor refute the general claim (an extra place in a completed past event, such as where the Titanic sank, does not narrow it);
  - **conservative abstention:** if the evidence adds context the claim doesn't share (a specific year or period for an undated claim, an age restriction, a study or scientific uncertainty, a condition such as *only*, *if* or *unless*, or a part rather than a total), there is no verdict. The one exception is an established change of state ("until 1960") for a present-tense claim;
  - **MIXED** needs one part established and another contradicted; **MISLEADING** needs the claim to match literally while the evidence contradicts part of it or qualifies it (only some, only "may", no longer true).

  Anything it cannot establish makes the answer `UNVERIFIED`. These rules are covered by 82 agreement tests (171 assertions) in `tests/agreement*.test.ts`. It is a deterministic, English-only, pattern-based checker: it errs towards `UNVERIFIED`, so some true verdicts from Gemini will be withheld.

Retrieval failures never produce a guess: if Wikipedia rate-limits (one retry honouring `Retry-After`), times out (10 s), is unreachable, or returns nothing relevant, the claim is `UNVERIFIED` with the reason shown, and the model is not called. Citation links are restricted to `https://en.wikipedia.org/` URLs.

**Trade-off.** Wikipedia covers encyclopedic claims well, but not breaking news or niche local claims. Those end up `UNVERIFIED` instead of being guessed.

## Firebase services used

| Service | Use |
|---|---|
| **Firebase AI Logic** | `ONLY_ON_DEVICE` (Chrome built-in model) scans the whole raw input and assesses claims. `ONLY_IN_CLOUD` sends Gemini (default `gemini-3.8-flash`, set in Remote Config) approved sanitized claims together with retrieved passages, using **no paid tools**. Uses the Gemini Developer API free tier on the Spark plan. |
| **Authentication** | Google or anonymous sign-in (needed only for optional cloud sync) |
| **Cloud Firestore** | Optional per-user copies of sanitized reports, written only on approval (`firestore.rules`) |
| **App Check** | reCAPTCHA Enterprise (free Essentials tier) protecting AI Logic and Firestore |
| **Remote Config** | Router thresholds, cloud kill switch, model name, on-device toggle |
| **Hosting** | Static hosting with security headers. A service worker keeps the app and OCR working offline. |

## Evaluation

### Methodology

- **Dataset:** **252 labelled examples** (184 text, 37 rendered screenshots, 31 rendered charts), all with fictional personal data. Generated by `eval/generate_dataset.py`.
- **Harness:** `src/eval/harness.ts` runs the exact browser pipeline with real Tesseract OCR. It never approves a payload, so it measures what the app *offers* to send.
- **Without Chrome's model** (as in Node), the scan is never complete, so cloud-labelled claims are expected to stop at `UNVERIFIABLE`.
- **Blind sets** are written after the last code change and run once. Their first runs are preserved in `eval/results/`.

### Final untouched blind set: blind-6 (current code, n = 21)

| Metric | Result |
|---|---|
| Payloads sent to the cloud | **0** (no approval given) |
| Routing accuracy | **90.5%** (19/21) |
| Local verdict agreement | **81.8%** (9/11) |
| Labelled private strings still present in payloads offered for review | 1/13: a name the deterministic fallback missed, which you would see in the review dialog before anything is sent |
| Deterministic private-name recall | 5/7 |

### Blind-set history (first runs, kept on purpose)

| Blind set | Architecture | Routing | Local verdicts | Private strings sent automatically |
|---|---|---|---|---|
| stress | v1: automatic send after deterministic redaction | 60.0% | 5/12 | **3/17 (17.6%)** |
| blind-2 | v1 + more name rules | 62.5% | 3/7 | **2/8 (25.0%)** |
| blind-3 | v1 + more name rules | 61.1% | 5/8 | **4/18 (22.2%)** |
| blind-4 | v2: fail-closed gate | 84.2% | 3/7 | 0/14 |
| blind-5 | v3: + generalized local analysis | 85.7% | 5/10 | 0/14 |
| **blind-6** | **v4: approval-only · whole-input scan · local history** | **90.5%** | **9/11** | **0/13 (0 sent)** |

**What fixed it.** The v1 rules kept missing people's names, and adding rules after each run never protected the next blind set. The fix was architectural:

- v2 made escalation fail closed.
- v4 removed automatic sending entirely, scans the entire input, and keeps history local.

### Development results (current code, all 252 examples; not blind)

| Metric | Result |
|---|---|
| Automatic sends | 0 |
| Labelled private strings in payloads offered for review | 10/169 (5.9%) across 141 held payloads (deterministic redaction only) |
| Local verdict agreement | 93.2% (123/132) |
| Offline: correct local resolution | 93.2% (123/132) |
| Offline: graceful degradation | 100% (120/120) |
| Median device analysis | under 1 ms (p95 1 ms) |
| Median local OCR | 174 ms per image (p95 318 ms) on the sandbox machine of the latest run |
| Privacy-audit invariants | **6/6 held**. Two use a *simulated* correct scan to check the redaction → payload path; they are not measurements of Chrome's model. |

### Demo workflows: what has been verified

Run on the production build in headless Chrome, with no Firebase project, no on-device model and no mocks (`node scripts/verify-demos.mjs` against `npx vite preview --port 4173`):

| Demo | Result | Status |
|---|---|---|
| 1 · Misleading chart | `LOCAL ONLY`, verdict `MISLEADING`, 0 bytes sent | ✅ Verified (fully on-device; needs no account) |
| 2 · Private screenshot | Fails closed to `UNVERIFIABLE`, payload held for review, 0 bytes sent | ✅ Verified without a model. ⏳ With Chrome's on-device scan: not yet run |
| 3 · Hard claim | Cloud verification after review and approval | Hosted diagnostics confirmed `SUPPORTED` with a verified citation for the octopus claim. |

No page errors, and no network requests to other hosts. The review → redact → approve → recalculate path was exercised only with the development mock (`?mockcloud=1&mockdevice=1`), which is not a real model.

### Live Firebase and Chrome diagnostics

On-device name and structured-PII recall, routing with a completed scan, cloud verdict agreement, and cloud and hybrid latency all need your Firebase project and a Chrome with the on-device model. There are two ways to get them:

- **Diagnostics:** *How it works → Live diagnostics* checks each component once. The cloud check reports **two separate results**: *cloud connectivity* (Gemini responded through Firebase AI Logic) and *factual verification* (a known-true claim came back `SUPPORTED` with a word-for-word verified quote). Reaching Gemini is not counted as verifying anything.
- **Full run:** *Evaluation → Run live evaluation* runs the whole dataset after you tick the approval box for the fictional dataset.

The hosted diagnostic is a single end-to-end evidence check. The evaluation results above measure the separate labelled dataset.

## Limitations

- **The on-device scan's recall is not yet measured**, and deterministic name detection misses some names. Approval is the safeguard.
- **Local analyzers are pattern-based** (blind-6: 9/11 local verdicts). Missed claims stay `UNVERIFIABLE` rather than being judged wrongly.
- **Charts** need readable axis and value labels. Log and dual axes aren't handled.
- **Cloud verdicts** depend on Gemini and on Wikipedia's coverage. Claims Wikipedia doesn't cover stay `UNVERIFIED`.
- **The agreement checker is conservative and pattern-based.** It is tested on 82 hand-written tests, not on a measured sample of real Gemini answers, so how often it withholds a correct verdict live is not yet known.
- **The dataset author also wrote the system.** The blind protocol limits this bias but can't remove it.
- English only. No CSP header yet (see PRIVACY_REVIEW.md).

## Reproduce

```bash
nvm use 24            # Node 24.12+ (required by the Firebase JS SDK)
npm ci
npm test              # 217 tests
npm run build
npm run eval          # → eval/results/RESULTS.md, public/eval/*
npm run audit:privacy # → eval/results/privacy-audit/*
npm run dev           # http://localhost:5173 (fully on-device without Firebase)
```

## Setup (free tier only, no billing)

1. **Create a Firebase project** on the **Spark** plan (no billing account), and add a **Web app**.
2. **Add the config.** Copy `.env.example` to `.env`, fill in the `VITE_FIREBASE_*` values, and put the project ID in `.firebaserc`.
3. **Turn on AI Logic.** Open *AI Services → AI Logic → Get started* and choose the **Gemini Developer API**. Its free tier needs no payment method.
4. **Turn on Authentication.** Enable **Google** and **Anonymous** sign-in.
5. **Create Firestore** in production mode.
6. **Set up App Check:**
   - Create a **reCAPTCHA Enterprise** score-based web key for `<project>.web.app` and `<project>.firebaseapp.com` (not `localhost`), and set `VITE_RECAPTCHA_SITE_KEY`. On a project without billing it stays on the free Essentials tier (10,000 assessments a month; beyond that requests are refused, not billed). For a classic v3 key, set `VITE_APPCHECK_PROVIDER=v3`.
   - For `npm run dev` on localhost, set `VITE_APPCHECK_DEBUG_TOKEN=true` and register the token printed in the browser console under *App Check → Apps → Manage debug tokens*. Debug tokens are ignored in production builds.
   - **Enforce** App Check once everything works.
7. **Deploy:**
   ```bash
   npm i -g firebase-tools && firebase login
   npm run deploy        # Hosting + Firestore rules + Remote Config
   ```

**Supported browsers.** The on-device privacy scan needs **desktop Chrome** with the built-in Prompt API on supported hardware. Click **Enable on-device AI** once to download the model, and check Chrome's built-in AI documentation for current requirements. Other browsers run everything else, with cloud verification failing closed.

**Cost and access for judges.** No payment is needed by you or by judges:

- Firebase Spark plan, with no billing account linked;
- the Gemini Developer API free tier (the hosted demo uses Gemini 3.5 Flash-Lite);
- the free Wikipedia API;
- reCAPTCHA Enterprise on the free Essentials tier (no billing account, 10,000 assessments a month);
- the free quotas for Hosting, Firestore, Auth and Remote Config.

Judges can use the site without signing in. Sign-in is only for optional cloud sync. Free-tier rate limits are set by Google and are shared by all visitors. If a request is refused or rate-limited, the claim stays `UNVERIFIED` and nothing breaks.

**Free-tier data use.** On the free tier, Google may use submitted content to improve its products. The review dialog says so before you approve, and only sanitized, approved payloads are ever sent.

## Attribution

- **Code.** Developed with AI coding assistance (Anthropic's Claude), directed and reviewed by the author.
- **Libraries.** Firebase JS SDK, Tesseract.js (Apache-2.0), Inter and JetBrains Mono (SIL OFL), Vite, Vitest.
- **Data.** Dataset images are generated with Pillow and Matplotlib, and all personal data is fictional.

## License

MIT. See [LICENSE](LICENSE).
