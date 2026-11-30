# SynapBridge Life · Hybrid AI Wearable Biosignal & Speech-Bottleneck Platform

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-0f171a.svg)](LICENSE)
[![Firebase AI Logic](https://img.shields.io/badge/Firebase_AI_Logic-PREFER__ON__DEVICE_%2B_ONLY__IN__CLOUD-1f6b53.svg)](src/local-ai.ts)
[![75-Episode Macro-F1](https://img.shields.io/badge/75--Episode_Macro--F1-48.8%25_%E2%86%92_96.0%25-0d9488.svg)](src/data/synthetic-evaluation-summary.ts)
[![EN/KO Speech Bottlenecks](https://img.shields.io/badge/EN%2FKO_Speech_Bottlenecks-10%2F10_(100%25)-2563eb.svg)](src/data/case-profile-schema.ts)
[![Privacy Guardrail](https://img.shields.io/badge/Privacy-Zero_Real_Pediatric_PII-b45309.svg)](#methodological-guardrails--clean-room-quick-start)

**SynapBridge Life** is a privacy-first hybrid AI daily monitoring, personalized threshold calibration, and speech-bottleneck analysis platform for neurodivergent children and their care network (**Behavioral Coaching Centers**, **Speech-Language Pathologists & Teachers**, **Parents & Caregivers**, and **Clinical AI Researchers**).

---

## Live Workspace Links

- **English Workspace (`?ui=en`)**: https://signal-replay-demo--synap-review-261126-a-mxr6xvvv.web.app/?ui=en
- **Korean Workspace (`?ui=ko`)**: https://signal-replay-demo--synap-review-261126-a-mxr6xvvv.web.app/?ui=ko
- **Step 4 Multi-Role Reports & Gemini Consultation (`#history`)**: https://signal-replay-demo--synap-review-261126-a-mxr6xvvv.web.app/#history?ui=en

---

## Problem & Architectural Motivation

### 1. Why Naked-Eye Observation Fails in Special Education & Behavioral Coaching
In real classrooms and home transitions, four distinct states look almost identical to the naked eye:
1. **Sensory Seeking** (high physical movement with stable autonomic arousal)
2. **Self-Regulatory Stereotypy** (repetitive motor activity that actively *lowers* sympathetic stress)
3. **Goal-Directed Tantrum** (overt protest tied to a denied item that subsides upon negotiation)
4. **Silent Pre-Meltdown Overload** (motor stillness `−0.42 z` while palmar electrodermal slope surges to `+3.70 z` 30–180 seconds before an overt meltdown)

When a child hesitates or repeats a question during an afternoon language lesson, educators cannot tell by eye alone whether the child is refusing due to pre-existing autonomic overload or struggling with **2-clause working memory**, **lexical retrieval**, or **word-final coda / liquid articulation**. Misinterpreting cognitive or phonological effort as willful refusal leads to repeated verbal prompts that push the child across the meltdown threshold during critical early-childhood neuroplasticity windows.

### 2. Why WeTransitioned from Cloud-Only (`Cloud Run → BigQuery`) to Hybrid On-Device + Cloud AI
Our engineering team previously built and operated a continuous mobile/watch sensor pipeline streaming wearable telemetry through **Cloud Run into BigQuery**. Operating that architecture revealed two fundamental barriers for pediatric deployment:
- **Strict On-Device Privacy Boundary:** Raw 1Hz pediatric biosignals, 16kHz classroom child audio (`.wav`), and free-text caregiver/teacher notes contain sensitive behavioral context that must never be streamed raw to cloud endpoints.
- **Individual Baseline Divergence vs. Population Cutoffs:** A fixed population cutoff (`+2.00 z`) misses **100% of quiet pre-meltdown overload episodes** (`+1.78 z` composite at `11:05:40 KST`) when overnight sleep fragmentation (`< 6h`) and morning cumulative stress (`78/100`) lower a child's effective autonomic threshold.

**SynapBridge Life** solves both problems by combining **on-device privacy gating & morning 20-second slice adapter calibration (`T_i, w_i`)** with **Firebase AI Logic hybrid inference (`InferenceMode.PREFER_ON_DEVICE` → `InferenceMode.ONLY_IN_CLOUD`)**.

---

## System Architecture

```mermaid
flowchart LR
  subgraph Edge["On-Device Edge (Browser / Watch / Audio)"]
    S0["Local Biosignal & Audio Stream\n(Galaxy Watch · Polar H10 · Muse S\n+ 16kHz Child WAV · Literature-Aligned Replay)"]
    S1["Step 1: Daily Monitor (11:05:55 KST)\nPinned Cumulative Stress KPI (0-100)\n34 Derived Features · 7x2 Clinical Tile Matrix"]
    S2["Step 2: Morning 20s Slice & Adapter\nMissed Window (11:05:40-11:06:00)\nCalibrate T_i, w_i (+2.00z -> +1.60z)"]
    S3["Step 3: Afternoon Speech & Staircase (14:15 KST)\n10 EN/KO Cases · 5-Stage Trajectory (①-⑤)\nDevelopmental Staircase (i -> i+1 -> i+2)"]
    GATE["Stage 1 Privacy Gate (firebase/ai)\nInferenceMode.PREFER_ON_DEVICE\nChrome Gemini Nano -> Auto-Fallback\nfreeTextStrippedOnDevice: true"]
  end

  subgraph Cloud["Firebase & Google Cloud Backend"]
    AC["Firebase App Check\n(ReCaptchaEnterpriseProvider)"]
    FS["Cloud Firestore\n(coaching_snapshots)"]
    RC["Firebase Remote Config\n(population_threshold_z, Crit=70)"]
    G2["Stage 2 Cloud Router (firebase/ai)\nInferenceMode.ONLY_IN_CLOUD\ngemini-3.5-flash-lite Structured JSON"]
    BQ["Downstream Research Warehouse\n(De-identified Phenotype-D Cohort -> BigQuery)"]
  end

  subgraph Reports["Step 4: 4-Domain Action-First Reports & Consultation"]
    R1["1. Behavioral Coaching Center"]
    R2["2. SLP & Classroom Teacher"]
    R3["3. Home & Parent Guide"]
    R4["4. Clinical & AI Research + Gemini Consult"]
  end

  S0 --> S1 --> S2 --> S3 --> GATE
  S2 -->|De-identified Adapter Snapshot| FS
  RC -->|Live Threshold Params| S1
  GATE -->|SanitizedContextPacket ONLY| AC --> G2
  G2 --> R1 & R2 & R3 & R4
  R4 -.->|Anonymized Z-Vector Receipt| BQ
```

### ASCII Pipeline Overview

```text
[Local Edge: Raw 1Hz Biosignals + 16kHz Child .wav + Free-Text Notes (NEVER transmitted)]
       │
       ├──► Step 1 (11:05:55 KST): Pinned Cumulative Stress KPI (∫ max(0, Z(t)-B0)dt) + 34 Derived Features
       │
       ├──► Step 2 (11:05:40–11:06:00 KST): Slice 20s Missed Pre-Overload Window (+1.78z Base -> +2.94z Adapter)
       │         └──► Calibrate Child Adapter (EDA T=+1.60z, w=1.45x) ──► Cloud Firestore (coaching_snapshots)
       │
       ├──► Step 3 (14:15:00 KST): Carry Over Morning T_i Lens to Afternoon 10 EN/KO Speech Cases
       │         └──► Separate Refusal (① Pre-Prompt EDA >= T_i) from Syntax (③ Theta), Lexical, or Coda Motor (④ Beta/Alpha)
       │         └──► Prescribe Developmental Staircase Stepping Stone (Stair i+1)
       │
       └──► Step 4: De-identified SanitizedContextPacket (freeTextStrippedOnDevice = true)
                 ├──► Stage 1: firebase/ai getGenerativeModel({ mode: InferenceMode.PREFER_ON_DEVICE })
                 └──► Stage 2: firebase/ai getGenerativeModel({ mode: InferenceMode.ONLY_IN_CLOUD, model: "gemini-3.5-flash-lite" })
                           └──► 4 Stakeholder Action-First Reports + Context-Linked Gemini Consultation
```

---

## Firebase Stack Runtime Entry Points

Reviewers can inspect the live Firebase SDK integrations directly in the following source files:

| Firebase Service / SDK | Source File & Function | Runtime Role |
| :--- | :--- | :--- |
| **Firebase AI Logic Hybrid (`InferenceMode.PREFER_ON_DEVICE`)** | [`src/local-ai.ts`](src/local-ai.ts) (`runHybridLiveReport` Stage 1, `runContextualGeminiConsultation`, `generateLocalNote`) & [`showcase/firebase-ai.mjs`](showcase/firebase-ai.mjs) | Summarizes the de-identified Step 1–3 context packet on **Chrome Gemini Nano** when locally available, with automatic SDK cloud fallback on unsupported browsers and deterministic local guard when offline. |
| **Firebase AI Logic Cloud (`InferenceMode.ONLY_IN_CLOUD`)** | [`src/local-ai.ts`](src/local-ai.ts) (`runHybridLiveReport` Stage 2) & [`hosting/review.mjs`](hosting/review.mjs) | Invokes `gemini-3.5-flash-lite` with a strict JSON `responseSchema` to generate 4 stakeholder-specific reports (`behavioralCoach`, `slpTeacher`, `parentHome`, `clinicalResearcher`) and bilingual consultation answers without EN/KO language mixing. |
| **Firebase App Check (`ReCaptchaEnterpriseProvider`)** | [`src/local-ai.ts`](src/local-ai.ts) (`ensureFirebaseServices`, `verifyAppCheckConnection`) | Initializes `initializeAppCheck` immediately after `initializeApp` and **before** `getAI()`, supporting `self.FIREBASE_APPCHECK_DEBUG_TOKEN` on `localhost` and surfacing live attestation diagnostics in the top status bar. |
| **Cloud Firestore (`firebase/firestore`)** | [`src/local-ai.ts`](src/local-ai.ts) (`archiveCoachingSnapshotToFirestore`) | Archives de-identified morning 20s slice calibration snapshots to `coaching_snapshots/snap_<case_id>_<label>` with automatic local device fallback when offline. |
| **Firebase Remote Config (`firebase/remote-config`)** | [`src/local-ai.ts`](src/local-ai.ts) (`syncRemoteConfigParameters`) | Synchronizes `population_threshold_z` (`+2.0 z`), `cumulative_stress_critical` (`70`), and `gemini_cloud_model` (`gemini-3.5-flash-lite`) at runtime. |
| **Firebase Hosting** | [`hosting/firebase.json`](hosting/firebase.json), [`hosting/build.mjs`](hosting/build.mjs), [`hosting/verify.mjs`](hosting/verify.mjs) | Deploys the production SPA bundle, `/review-ai/` verification harness, and `/speech-replay/` audio prototypes with automated SHA-256 manifest verification. |

---

## Quantitative Verification Tables

All synthetic evaluation benchmarks are reproducible via `npm run test:cohort` and `npm run test:eval` ([`src/data/synthetic-evaluation-summary.ts`](src/data/synthetic-evaluation-summary.ts)).

### Verification A: 75-Episode Daily 5-Class Behavioral Differentiation (`N = 75`, 15 per class)

| Metric | Standard Population Model (`T = +2.00 z`, No CumStress) | Personalized Adapter (`T_i, w_i` + Morning 20s Slice + CumStress) | Absolute Improvement |
| :--- | :---: | :---: | :---: |
| **5-Class Macro-F1** | `48.8%` | **`96.0%`** | **`+47.2%p`** |
| **Overall Accuracy** | `58.7%` (44/75) | **`96.0%`** (72/75) | **`+37.3%p`** |
| **Quiet Pre-Meltdown Missed Rate (FN)** | `100.0%` (15/15 missed) | **`11.1%`** | **`−88.9%p`** |
| **Sensory Seeking / Stereotypy False Alarm (FP)** | `16.7%` | **`3.3%`** | **`−13.4%p`** |
| **Median Pre-Meltdown Lead Time** | `18s` (detected only after overt outburst) | **`115s`** (captured during silent autonomic surge) | **`+97s earlier`** |

### Verification B: 10-Case Bilingual (EN-01..05 & KO-01..05) Speech-Biosignal Bottleneck Separation

| Case ID | Track | Archetype | Pre-Turn → Post-Turn CumStress | Stage ① Pre-Prompt EDA | Stage ③ 1.8s Silence Theta | Stage ④ Utterance Beta/Alpha | Population Model | Personalized Adapter |
| :--- | :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **`EN-01` / `KO-01`** | EN / KO | Pre-Prompt Autonomic Overload Refusal | `84 → 99 / 100` | `+2.38 z` (`>= T_i`) | `+1.15 z` | `+1.34 z` | Correct (2/2) | **Correct (2/2)** |
| **`EN-02` / `KO-02`** | EN / KO | 2-Clause Syntax Working-Memory Load | `28 → 25 / 100` | `+0.40 z` (`< T_i`) | **`+2.42 z`** | `+1.12 z` | Misclassified as Refusal | **Correct (2/2)** |
| **`EN-03` / `KO-03`** | EN / KO | Spatial Lexical Retrieval Bottleneck | `33 → 30 / 100` | `+0.52 z` (`< T_i`) | **`+1.84 z`** | `+1.16 z` | Correct (2/2) | **Correct (2/2)** |
| **`EN-04` / `KO-04`** | EN / KO | Phonological Motor (`/r/` · `/l/` · `ㄹ`) | `29 → 26 / 100` | `+0.35 z` (`< T_i`) | `+0.82 z` | **`+2.18 z`** | Misclassified as Syntax | **Correct (2/2)** |
| **`EN-05` / `KO-05`** | EN / KO | Dual Syntax + Coda (`/lf/`, `받침 ㄴ`) + Carryover | `78 → 93 / 100` | `+1.15 z` (`< T_i`) | **`+2.28 z`** | **`+2.05 z`** | Missed Carryover Risk | **Correct (2/2)** |
| **Total** | **10 Cases** | **5 Bottleneck Archetypes (EN + KO)** | — | — | — | — | **`40.0%` (4/10)** | **`100.0%` (10/10)** |

---

## Methodological Guardrails & Clean-Room Quick Start

### Ethical & Clinical Scope Guardrails
1. **100% Literature-Aligned Synthetic Data (Zero Real Pediatric PII):** Every biosignal waveform (`src/data/research-replay.json`, `src/data/synthetic-cohort-75.json`) and 16kHz `.wav` utterance (`speech-replay/case-*.wav`) in this repository is deterministically synthesized from peer-reviewed pediatric wearable and EEG parameters (`E01–E05`). No human-subject data or pediatric PII is stored or transmitted.
2. **Non-Diagnostic Decision Support:** SynapBridge Life is an educational and behavioral observation review tool, not a medical diagnostic device. It never issues deterministic clinical diagnoses; instead, it helps educators and caregivers separate autonomic pre-overload from task-specific linguistic effort and select the next safe classroom stepping stone (`Stair i+1`).

### Verification Provenance & Artifact SHA-256 Lineage

To ensure complete audit transparency without conflating local rule-based fallback checks with on-device neural weight execution, our verification receipts in [`evidence/`](evidence/) and [`hosting/VERIFICATION.md`](hosting/VERIFICATION.md) are strictly separated into three execution scopes:

1. **(A) 2026-11-22 / 2026-11-23 Chrome Built-in Gemini Nano Execution Record (`InferenceSource.ON_DEVICE`):**
   - Executed on desktop Windows Chrome `157.0.8103.80` with the built-in **Prompt API / Gemini Nano** weights active (`LanguageModel.availability() === "available"`) while the browser tab was taken offline (`navigator.onLine = false`).
   - Verified Stage 1 `firebase/ai` `InferenceMode.PREFER_ON_DEVICE` local on-device inference (`source: "on_device"`) with zero external network requests on the initial verification builds:
     - Standalone initial V1 build (`SHA-256: d82f8950db76b366f37227cd2600dd36a737231d1c432e5364c9e5ea8e9a9732`) → [`evidence/device.json`](evidence/device.json) & [`evidence/moment-on-device.png`](evidence/moment-on-device.png) (initial UI receipt: `SHA-256: 6e22af1a2780eea62f6ce90171384d28568a3a989f6312aceb596ef4f4c30810` in [`evidence/ui.json`](evidence/ui.json)).
     - Initial hosted preview `synap-review-261123-a` (`Release ff6efacc007fe010`, `index.html` `SHA-256: 58b52e4df3d58b9bb480ff089655571f57d0b2adae8191a7608751e912da13d6`, `review.js` `SHA-256: c7e036e8d4bcb44c1816dd969c1e72ece6c35030b0eb3e35f24bd80ec00b70f7`) → documented in [`hosting/VERIFICATION.md`](hosting/VERIFICATION.md).
2. **(B) Submission Offline / Headless Automated E2E (`verify-monitor.mjs` / `npm run test:e2e`):**
   - Runs in standard headless Chromium `158.0.8127.37`, where Chrome's built-in Gemini Nano weights are not installed.
   - Therefore, this automated suite verifies the **Local Deterministic Privacy Fallback (`on_device_fallback` / `DETERMINISTIC_FACT_SHEET_ACTIVE` / `hybrid_local_router`)**, structured `verifiedClinicalFacts` generation, 12 responsive viewports (`1536×1024` down to `320×568`), WCAG AA button contrast (`>= 4.5:1`), 100% EN/KO language separation, and 10-case time-series & calibration propagation with zero network requests.
   - **Verified Artifact Match:** Committed standalone bundle [`SynapBridge.html`](SynapBridge.html) (`SHA-256: f5c2533d95024486d2249d8a5327593ed02fac3b7e259658e73ad2d801e558de`) matches `"build": "f5c2533d95024486d2249d8a5327593ed02fac3b7e259658e73ad2d801e558de"` in [`evidence/monitor-e2e.json`](evidence/monitor-e2e.json) **100%**.
3. **(C) Submission Live Cloud Execution (`hosting/verify.mjs synap-review-261126-a cloud`):**
   - Executed against the frozen live Firebase Hosting deployment (`synap-review-261126-a` · **`Release 30433d7b1b511ee4`**, `expireTime: 2026-12-29T07:49:48Z`, `https://signal-replay-demo--synap-review-261126-a-mxr6xvvv.web.app`).
   - Verifies live **Firebase App Check (`ReCaptchaEnterpriseProvider`, HTTP 200 token exchange)**, Stage 1 `InferenceMode.PREFER_ON_DEVICE` privacy gate/fallback, and **Stage 2 `InferenceMode.ONLY_IN_CLOUD` (`gemini-3.5-flash-lite`, HTTP 200 × 3)** live 4-domain report generation and 3-part context-linked consultation (`step4LiveCloudVerified: true`, `step4ConsultationSource: "in_cloud"`).
   - **Verified Artifact Match:** Live hosted `index.html` (`monitorSha256: 48d9aca4562f6c68767e3b8b102f33c5d2cc461a60c92660eb20b807418eabb0`) and `/review-ai/review.js` (`aiHash: e815ac0e397a9c0ce9ff7d3d56d0dcfb58c2ad75062200857a9a624aef0dabf3`) are recorded in [`evidence/live-cloud-30433d7b.json`](evidence/live-cloud-30433d7b.json) and [`hosting/VERIFICATION.md`](hosting/VERIFICATION.md).

### Clean-Room Quick Start (Standalone Build & Automated E2E Verification)

```bash
git clone https://github.com/ekhslove0131-droid/synapbridge-life-signal-replay.git
cd synapbridge-life-signal-replay
npm install

# 1. Build self-contained offline bundle (SynapBridge.html) and Hosting bundle (hosting/dist/index.html)
npm run build
npm run build:hosting

# 2. Run 75-episode cohort generator & quantitative evaluation suite (Macro-F1 48.8% -> 96.0%, 10/10 speech cases)
npm run test:cohort
npm run test:eval

# 3. Run full Playwright Chrome E2E verification across 12 viewports (1536px -> 320px), WCAG AA contrast, EN/KO purity, and calibration propagation
npm run test:e2e
```

---

## License

Licensed under the **Apache License, Version 2.0** ([`LICENSE`](LICENSE)).
