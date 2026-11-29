/**
 * SynapBridge Life · #BuildHybridAI 2026 Full Firebase Stack Entry Point
 * Re-exports the primary runtime implementation from `src/local-ai.ts` so references
 * to either `src/local-ai.ts` or `src/data/local-ai.ts` resolve identically.
 *
 * Integrated Firebase Services:
 * 1. Firebase AI Logic Hybrid SDK (`firebase/ai`):
 *    - Stage 1: `InferenceMode.PREFER_ON_DEVICE` (Chrome Gemini Nano -> Cloud Auto-Fallback -> Deterministic Local Guard)
 *    - Stage 2: `InferenceMode.ONLY_IN_CLOUD` (`gemini-3.5-flash-lite` structured JSON schema for 4-Domain Reports & Context-Linked Consultation)
 * 2. Firebase App Check (`firebase/app-check` · `ReCaptchaEnterpriseProvider` + localhost debug token support)
 * 3. Cloud Firestore (`firebase/firestore` · `coaching_snapshots` de-identified snapshot & adapter archive)
 * 4. Firebase Remote Config (`firebase/remote-config` · `population_threshold_z`, `cumulative_stress_critical`, `gemini_cloud_model`)
 */
export * from "../local-ai";
