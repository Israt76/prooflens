# ProofLens

**Elevator pitch**  
Check claims in screenshots, charts and text. ProofLens scans for private details on your device and asks before sending a sanitized claim to Gemini for verification with sources.

**Live app**  
https://prooflens-10386.web.app/

**Public source code**  
https://github.com/Israt76/prooflens

**Platform**  
Web / Chrome

## Inspiration

A screenshot can carry a factual claim alongside a friend's name, an email address, or a phone number. Readers who want to check the claim should be able to see what gets shared. ProofLens gives them a chance to review and edit that information before an online evidence check.

## What it does

Drop in a screenshot, chart, or text. ProofLens extracts text on your device, redacts private details, and checks for arithmetic errors, contradictions, and misleading charts. A report explains what it found and which parts ran on the device.

For claims that require external evidence, ProofLens shows the exact sanitized payload. You can redact more, keep it on your device, or approve the evidence check. After approval, ProofLens searches Wikipedia with the sanitized query and asks Gemini to assess excerpts it retrieved. The app checks the returned quotes against those excerpts and checks whether they support the proposed verdict. It links to the retrieved sources and reports uncertainty when the evidence is insufficient.

## How we built it during #BuildHybridAI

The Web/Chrome entry combines local OCR and analysis, whole-input privacy scanning, an approval-gated evidence workflow, and a report that shows the inference path. Firebase AI Logic runs the privacy scan in ONLY_ON_DEVICE mode with Chrome's model. After review and approval, ONLY_IN_CLOUD runs the evidence assessment on Gemini 3.5 Flash-Lite. We improved retrieval by scoring passages from full Wikipedia extracts, so facts deeper in an article can reach the model within a bounded prompt.

Firebase Hosting serves the app. Remote Config selects the model and routing settings. Optional history sync uses Firebase Authentication and Firestore with separate approval. The evidence path uses the keyless Wikipedia API and Gemini's free tier.

## Try it as a judge

Use desktop Chrome. Under **Analyze**, try **Misleading chart** to see a device-only result, then **Private screenshot** to inspect redaction. For the citation workflow, try **Hard claim** or use **How it works → Live diagnostics → Cloud check** and approve the displayed public octopus claim. On November 30 the hosted diagnostic reported SUPPORTED and displayed one validated quote from Wikipedia's Octopus article.

## Evaluation and lessons

The project includes 252 labelled examples, 217 automated tests, and a repeatable privacy audit. All six audit invariants held. One audit scenario uses a simulated correct scan to test the privacy boundary. Early experiments showed that deterministic rules can miss names, which motivated the whole-input scan and explicit review. Limited Wikipedia coverage and conservative citation checks can leave claims unverified.

**Built with**  
Firebase AI Logic, Gemini 3.5 Flash-Lite, Chrome built-in AI, Firebase Hosting, Remote Config, Authentication, Firestore, TypeScript, Vite, and Tesseract.js. MIT licensed. Developed with AI coding assistance.
