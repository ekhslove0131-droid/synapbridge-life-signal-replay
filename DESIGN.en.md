# SynapBridge · Wearable signals before a support need

The competition demo opens during a change from play to cleanup. A caregiver reviews Galaxy Watch, Polar H10 and Muse S together, freezes the pre-observation signal review, then opens two scripted observations at 11:06:25. In one the child requests a break. In the other the child continues cleanup. They intentionally share the same synthetic signal history. This replay demonstrates how to review an early signal and its context. Prospective prediction of meltdowns and challenging behavior remains a research objective.

[Research on classroom speech, lesson goals and wearable observations](RESEARCH.en.md)

## Wearable monitor

The opening monitor follows the approved full-width charcoal reference. All three traces share a time axis and vertical scale. A missing or uncalibrated channel holds the joint review. Changing the cutoff, view or plotted feature starts a fresh review. An optional watch-only view shows median pulse-derived heart rate (30 s), the latest conductance and the last second's mean absolute departure of acceleration magnitude from 1 g. Its three centre/scale pairs are illustrative display anchors.

**Research variables** exposes 34 device-specific measurements at 30, 60 and 180 s. The original numerical kernel extracts them from deterministic synthetic PPG, EDA, temperature, ECG, EEG and acceleration. No participant record or fitted predictor is loaded. **Three devices** opens with conductance slope, ECG R–R RMSSD and channel 1 EEG alpha share. Select a row or open Research variables, choose a device, measure and window, then **Plot in three-device view**. The trace, selected window, current value, z and slope update together. Each row opens the study finding, calculation and evidence strength. The 60 s chart slope is fitted to standardized feature values. An EDA slope in µS/s is a separate, native-unit quantity.

The research reference uses median and 1.4826 × MAD from 31 earlier synthetic feature windows; the 31 windows overlap. A zero scale leaves z unavailable. A trace missing its current value or with under 75% valid chart coverage holds the visual decision. The owner kernel independently enforces waveform quality. The amber +2.0 z line is an illustrative upper review threshold. The paper results and the model outcome are separate; no behavior probability is issued here.

[Approved reference](wearable-monitor-concept-v1.png) · [Original evidence catalogue](src/data/research.ts) · [Synthetic fixture generator](tools/build-research-fixture.py) · [Standalone Bundle](SynapBridge.html) (`SHA-256: f5c2533d95024486d2249d8a5327593ed02fac3b7e259658e73ad2d801e558de`) · [Headless Deterministic-Fallback Chrome E2E receipt](evidence/monitor-e2e.json) (`build: f5c2533d95024486d2249d8a5327593ed02fac3b7e259658e73ad2d801e558de`) · [Live Cloud Verification receipt](evidence/live-cloud-30433d7b.json) (`Release 30433d7b1b511ee4`, `monitorSha256: 48d9aca4562f6c68767e3b8b102f33c5d2cc461a60c92660eb20b807418eabb0`)

Rebuild the fixture with Python, NumPy, SciPy and the existing beta runtime using `python -B tools/build-research-fixture.py --runtime <beta_runtime/src>`. The checked-in JSON allows the demo to build and run offline without Python or access to the owner repository's computation kernel at runtime. Run the project's existing `node build.mjs` build, then `node verify-monitor.mjs` in the Windows Chrome verification environment.

## Optional classroom application

A teacher can revisit a scripted instruction, hear the learner’s turn, “On the shelf?”, inspect the available watch readings and save one question to investigate in the next lesson. This separate example has its own recording and timeline.

[English classroom example](speech-replay/SpeechReplay.html) · [Korean classroom example](speech-replay/KoreanLesson.html) · [Daily review](SynapBridge.html)

## One moment, four possible questions

The English recording contains “Put the blue block on the shelf,” a 1.8-second scripted pause and “On the shelf?” The script establishes a clarification turn. It leaves open whether the learner wanted to confirm the location, was unsure which option to choose, or had a question about a word. There is no recorded placement of the block in the audio example.

| Question the teacher chooses | One follow-up activity | What to record |
| --- | --- | --- |
| How does the word sound? | With the object in view, elicit **shelf** independently and in **on the shelf**. In the Korean lesson, use **선반** and **선반 위**. | Keep both original turns, the time range of the word ending, any cue and the variety of the language spoken. Listen to English /lf/ or Korean ㄴ in the actual sound environment. |
| Was the location instruction understood? | Keep the objects fixed and give one location instruction at a time. Let the learner place the block. | Record the instruction, the placement, any repetition or gesture, and the wording of any reply. |
| What happens when a choice is needed? | Establish whether the learner can identify each location. Then present both options and allow speech, pointing or AAC. | Record the options, available response modes, time to first response, and whether a selection, change of choice or clarification was observed. |
| What evidence is missing? | Repeat the short activity in a quiet moment with the same wording. | Record who spoke, any overlap and what could be heard or seen. Keep unobserved outcomes open. |

The examples identify a **listening target** for a particular word. Each learner’s productions, linguistic variety and task context determine what a teacher can responsibly say about the turn. A transcript mismatch is a reason to listen again. [Cambridge Dictionary, *shelf*](https://dictionary.cambridge.org/pronunciation/english/shelf) · [National Institute of Korean Language, pronunciation rules](https://www.korean.go.kr/kornorms/m/m_regltn.do?regltn_code=0002) · [ASHA, multilingual considerations](https://www.asha.org/practice-portal/clinical-topics/articulation-and-phonology/)

## What the watch contributes

The waveform comes from the synthetic audio. The watch supplies one illustrative estimate every five seconds. The plan attaches the nearest valid sample before the learner’s reply, every valid sample within its half-open interval, and the first valid sample after it. Its sole in-turn value is **0.787 at 11:06:00 KST**. A short turn can contain no sample at all. One sample cannot establish an in-turn trend or identify why the learner asked again. Real sessions would also need a shared clock, an estimate of alignment error, and source-specific signal quality.

## Language and authorship

Write the interaction, button labels and teacher prompts in English first. Localize the meaning into Korean. On entry the interface follows supported browser preferences, with English as the fallback. Teachers can override the interface language. An interface change preserves the selected time, audio, original script, listening target and any teacher text. Choosing a different lesson opens a separate recording with its own evidence and plan.

The daily review retains the original Korean classroom material. Its English view gives an English rendering of the instruction and access to the original. The English audio lesson has its own English script and recording. A learner’s interface language, home language or nationality does not select a presumed speech difficulty.

## Saved plan and review boundary

Saving records the teacher’s question, activity, observation criteria, optional original note, source language, scene and turn identifiers, original wording and times, and the watch evidence with its illustrative unit and quality. The example saves one editable plan per lesson in browser storage. If persistence fails, the screen reports that the plan lasts for the current visit. Changing the UI language renders the saved question and activity in the teacher’s preferred language.

[Lesson planner browser checks](speech-replay/check.json) · [English screen capture](speech-replay/speech-desktop.png) · [Archived 2026-11-22 V1 daily review UI checks (`build: 6e22af1a2780eea62f6ce90171384d28568a3a989f6312aceb596ef4f4c30810`)](evidence/ui.json) · [Archived 2026-11-22 V1 Chrome 157 built-in Gemini Nano `on_device` receipt (`build: d82f8950db76b366f37227cd2600dd36a737231d1c432e5364c9e5ea8e9a9732`)](evidence/device.json)

This is a local, synthetic lesson-planning prototype. Spoken lines come from locally synthesized scripts. Live speech recognition, phoneme scoring, cross-session outcomes, clinical inference and sync to a school record are outside the implemented flow. The first field evaluation should ask an adult teacher to pick one question, explain its evidence, and specify the repeatable observation that could change the next lesson.
