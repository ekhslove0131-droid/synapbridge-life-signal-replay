import { initializeApp, type FirebaseApp } from "firebase/app";
import {
  getToken,
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  type AppCheck,
} from "firebase/app-check";
import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  InferenceMode,
  InferenceSource,
  type AI,
} from "firebase/ai";
import {
  collection,
  doc,
  getFirestore,
  setDoc,
  type Firestore,
} from "firebase/firestore";
import {
  fetchAndActivate,
  getNumber,
  getRemoteConfig,
  getString,
  type RemoteConfig,
} from "firebase/remote-config";
import type { outgoing } from "./model";
import {
  buildCarryOverSummary,
  buildTileMatrix,
  CORPUS_TRIALS,
  DEVELOPMENTAL_STAIRCASE,
  evaluateSubmodelRouting,
  type HybridCalibrationState,
} from "./data/hybrid-model";
import {
  CASE_PROFILE_STORE,
  extractFiveStageTrajectory,
  type CaseTrackId,
} from "./data/case-profile-schema";
import { SYNTHETIC_EVALUATION_SUMMARY } from "./data/synthetic-evaluation-summary";
import type { Locale } from "./data/types";

declare const WEB_CONFIG: {
  projectId: string;
  appId: string;
  apiKey: string;
  messagingSenderId?: string;
} | null;
declare const SITE_KEY: string | null;
declare const HOSTED_REVIEW_AI: boolean;
declare const APP_CHECK_DEBUG_TOKEN: string | null;

type Envelope = ReturnType<typeof outgoing>;
const textOptions = {
  expectedInputs: [{ type: "text" as const, languages: ["en"] }],
  expectedOutputs: [{ type: "text" as const, languages: ["en"] }],
};
const wording =
  /^(The watch estimate and the recorded response share a time window|The response and the watch estimate are recorded in the same interval)\. (Review the original observation for context|Timing alone cannot explain the response|The shared timing does not identify a cause)\.$/;

let sharedApp: FirebaseApp | undefined;
let sharedAI: AI | undefined;
let sharedAppCheck: AppCheck | undefined;
let sharedFirestore: Firestore | undefined;
let sharedRemoteConfig: RemoteConfig | undefined;

export type ReportDomainId =
  | "behavioral_coach"
  | "slp_teacher"
  | "parent_home"
  | "clinical_researcher";

export interface AppCheckDiagnosticState {
  status:
    | "offline_file"
    | "ready"
    | "verifying"
    | "connected"
    | "needs_debug_token"
    | "recaptcha_domain_error";
  isDebugMode: boolean;
  badgeLabel: [string, string];
  detailNote: [string, string];
}

export interface RemoteConfigRuntimeState {
  populationThresholdZ: number;
  cumulativeStressCritical: number;
  geminiCloudModel: string;
  source: "default_template" | "remote_activated";
}

export interface FirestoreSnapshotSyncState {
  status: "idle" | "syncing" | "synced_cloud" | "synced_local_cache";
  collectionPath: string;
  docId: string;
  syncedAtKst: string;
  badgeLabel: [string, string];
}

const DEFAULT_RC_STATE: RemoteConfigRuntimeState = {
  populationThresholdZ: 2.0,
  cumulativeStressCritical: 70,
  geminiCloudModel: "gemini-3.5-flash-lite",
  source: "default_template",
};

let currentRcState: RemoteConfigRuntimeState = { ...DEFAULT_RC_STATE };

function isOfflineFileProtocol(): boolean {
  return typeof location !== "undefined" && location.protocol === "file:";
}

function isLocalDevOrDebugRequested(): boolean {
  if (typeof location === "undefined") return false;
  const host = location.hostname;
  if (host === "localhost" || host === "127.0.0.1") return true;
  const searchParams = new URLSearchParams(location.search);
  if (searchParams.get("debugAppCheck") === "true") return true;
  const hashQuery = location.hash.includes("?") ? location.hash.split("?")[1] : "";
  if (new URLSearchParams(hashQuery).get("debugAppCheck") === "true") return true;
  return false;
}

let currentAppCheckDiag: AppCheckDiagnosticState = isOfflineFileProtocol()
  ? {
      status: "offline_file",
      isDebugMode: false,
      badgeLabel: [
        "App Check: Offline File Mode (Deterministic Local Engine)",
        "App Check: 오프라인 파일 모드 (로컬 결정론적 엔진 동작)",
      ],
      detailNote: [
        "Opened via file:// protocol. Runs 100% offline with the deterministic local clinical engine without token errors.",
        "file:// 단일 파일로 열렸습니다. 네트워크 토큰 에러 없이 로컬 결정론적 엔진으로 100% 오프라인 동작합니다.",
      ],
    }
  : {
      status: "ready",
      isDebugMode: isLocalDevOrDebugRequested(),
      badgeLabel: isLocalDevOrDebugRequested()
        ? [
            "App Check: Local Debug Token Mode Ready",
            "App Check: 로컬 디버그 토큰 모드 준비됨",
          ]
        : [
            "App Check: reCAPTCHA Enterprise Ready",
            "App Check: reCAPTCHA Enterprise 연결 준비됨",
          ],
      detailNote: [
        "initializeAppCheck() is wired prior to getAI(). Click Refresh or Ask Gemini to attest token.",
        "initializeApp() 직후 getAI() 호출 전에 initializeAppCheck()가 초기화됩니다.",
      ],
    };

export function getAppCheckDiagnosticState(): AppCheckDiagnosticState {
  return currentAppCheckDiag;
}

function nowKstStamp(): string {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: "Asia/Seoul",
    hourCycle: "h23",
  }).format(Date.now());
}

/**
 * 1) initializeApp(firebaseConfig)
 */
function getSharedApp(): FirebaseApp {
  if (!WEB_CONFIG) throw Error("Firebase config unavailable");
  return (sharedApp ??= initializeApp(WEB_CONFIG));
}

/**
 * 2) initializeAppCheck() MUST run right after initializeApp() and BEFORE getAI()
 * Supports localhost / ?debugAppCheck=true / VITE_APPCHECK_DEBUG_TOKEN without polluting production hosting.
 */
function ensureAppCheck(): AppCheck | undefined {
  if (isOfflineFileProtocol() || !WEB_CONFIG) {
    return undefined;
  }
  const app = getSharedApp();
  const debugMode = isLocalDevOrDebugRequested();

  if (debugMode) {
    const tokenVal =
      typeof APP_CHECK_DEBUG_TOKEN === "string" && APP_CHECK_DEBUG_TOKEN.trim().length > 0
        ? APP_CHECK_DEBUG_TOKEN.trim()
        : true;
    (
      self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }
    ).FIREBASE_APPCHECK_DEBUG_TOKEN = tokenVal;
  }

  if (
    typeof SITE_KEY === "string" &&
    SITE_KEY.length > 0 &&
    typeof window !== "undefined" &&
    (window.isSecureContext || debugMode)
  ) {
    sharedAppCheck ??= initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(SITE_KEY),
      isTokenAutoRefreshEnabled: false,
    });
  }
  return sharedAppCheck;
}

/**
 * 3) getAI(app, { backend: new GoogleAIBackend() }) AFTER ensureAppCheck()
 */
function getSharedAI(): AI {
  ensureAppCheck();
  return (sharedAI ??= getAI(getSharedApp(), {
    backend: new GoogleAIBackend(),
  }));
}

function getSharedFirestore(): Firestore {
  ensureAppCheck();
  return (sharedFirestore ??= getFirestore(getSharedApp()));
}

function getSharedRemoteConfig(): RemoteConfig {
  if (!sharedRemoteConfig) {
    const rc = getRemoteConfig(getSharedApp());
    rc.settings.minimumFetchIntervalMillis = 300000;
    rc.defaultConfig = {
      population_threshold_z: DEFAULT_RC_STATE.populationThresholdZ,
      cumulative_stress_critical: DEFAULT_RC_STATE.cumulativeStressCritical,
      gemini_cloud_model: DEFAULT_RC_STATE.geminiCloudModel,
    };
    sharedRemoteConfig = rc;
  }
  return sharedRemoteConfig;
}

/**
 * Explicitly verifies App Check token exchange and updates the UI diagnostic state.
 */
export async function verifyAppCheckConnection(): Promise<AppCheckDiagnosticState> {
  if (isOfflineFileProtocol()) {
    currentAppCheckDiag = {
      status: "offline_file",
      isDebugMode: false,
      badgeLabel: [
        "App Check: Offline File Mode (Deterministic Local Engine)",
        "App Check: 오프라인 파일 모드 (로컬 결정론적 엔진 동작)",
      ],
      detailNote: [
        "Running from local file:// bundle; cloud token exchange is bypassed cleanly.",
        "오프라인 단일 파일(file://) 환경이므로 토큰 교환 없이 로컬 결정론적 엔진으로 동작합니다.",
      ],
    };
    return currentAppCheckDiag;
  }

  const debugMode = isLocalDevOrDebugRequested();
  try {
    const ac = ensureAppCheck();
    if (!ac) {
      throw new Error("AppCheck instance not initialized");
    }
    const tokenRes = await getToken(ac, false);
    if (!tokenRes?.token) {
      throw new Error("Empty App Check token");
    }
    currentAppCheckDiag = {
      status: "connected",
      isDebugMode: debugMode,
      badgeLabel: [
        "App Check: Connected & Attested (Token Verified)",
        "App Check: 연결 정상 (토큰 인증 완료)",
      ],
      detailNote: [
        "Firebase App Check token verified before getAI() invocation.",
        "initializeAppCheck() 토큰 교환이 정상 확인되어 Gemini 하이브리드 호출이 활성화되었습니다.",
      ],
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (debugMode) {
      currentAppCheckDiag = {
        status: "needs_debug_token",
        isDebugMode: true,
        badgeLabel: [
          "App Check: Debug Token Registration Required (Localhost)",
          "App Check: 디버그 토큰 등록 필요 (로컬 개발 환경)",
        ],
        detailNote: [
          `Local App Check debug token rejected (${msg.slice(0, 80)}). Register console debug token in Firebase App Check; deterministic fallback active.`,
          `로컬 디버그 토큰이 Firebase Console에 아직 등록되지 않았습니다(${msg.slice(0, 80)}). 등록 전까지 로컬 결정론적 엔진이 안전하게 보조합니다.`,
        ],
      };
    } else {
      currentAppCheckDiag = {
        status: "recaptcha_domain_error",
        isDebugMode: false,
        badgeLabel: [
          "App Check: Check reCAPTCHA Enterprise Domain",
          "App Check: reCAPTCHA 도메인 확인 필요",
        ],
        detailNote: [
          `reCAPTCHA Enterprise token exchange failed on ${typeof location !== "undefined" ? location.hostname : "current host"} (${msg.slice(0, 60)}). Registered allowlist domain: signal-replay-demo--synap-review-261126-a-mxr6xvvv.web.app. Deterministic fallback active.`,
          `현재 도메인(${typeof location !== "undefined" ? location.hostname : "호스트"})이 reCAPTCHA Enterprise 허용 도메인(signal-replay-demo--synap-review-261126-a-mxr6xvvv.web.app)과 다릅니다. 로컬 결정론적 엔진이 중단 없이 리포트를 제공합니다.`,
        ],
      };
    }
  }
  return currentAppCheckDiag;
}

export function getRemoteConfigState(): RemoteConfigRuntimeState {
  try {
    if (WEB_CONFIG) {
      const rc = getSharedRemoteConfig();
      return {
        populationThresholdZ: getNumber(rc, "population_threshold_z") || DEFAULT_RC_STATE.populationThresholdZ,
        cumulativeStressCritical:
          getNumber(rc, "cumulative_stress_critical") || DEFAULT_RC_STATE.cumulativeStressCritical,
        geminiCloudModel: getString(rc, "gemini_cloud_model") || DEFAULT_RC_STATE.geminiCloudModel,
        source: currentRcState.source,
      };
    }
  } catch {}
  return currentRcState;
}

export async function syncRemoteConfigParameters(): Promise<RemoteConfigRuntimeState> {
  if (!WEB_CONFIG || !navigator.onLine || isOfflineFileProtocol()) {
    return getRemoteConfigState();
  }
  try {
    ensureAppCheck();
    const rc = getSharedRemoteConfig();
    await Promise.race([
      fetchAndActivate(rc),
      new Promise<boolean>((_, reject) => setTimeout(() => reject(new Error("rc_timeout")), 1800)),
    ]);
    currentRcState = {
      populationThresholdZ: getNumber(rc, "population_threshold_z") || DEFAULT_RC_STATE.populationThresholdZ,
      cumulativeStressCritical:
        getNumber(rc, "cumulative_stress_critical") || DEFAULT_RC_STATE.cumulativeStressCritical,
      geminiCloudModel: getString(rc, "gemini_cloud_model") || DEFAULT_RC_STATE.geminiCloudModel,
      source: "remote_activated",
    };
  } catch {
    currentRcState = {
      ...getRemoteConfigState(),
      source: "default_template",
    };
  }
  return currentRcState;
}

/**
 * Dynamically builds the de-identified Step 1–3 Context Packet (`SanitizedContextPacket`)
 * with zero raw 1Hz waveforms, zero .wav audio, and zero free-text notes.
 */
export interface SanitizedContextPacket {
  schema: "synapbridge.life.hybrid.v2";
  product: "SynapBridge Life";
  privacyGuard: {
    raw1HzWaveformsStrippedOnDevice: true;
    rawAudioWavStrippedOnDevice: true;
    freeTextStrippedOnDevice: true;
  };
  firebaseAiSdkModes: {
    stage1Brief: string;
    stage2Router: string;
  };
  firestoreArchive: {
    collection: string;
    documentId: string;
    status: string;
  };
  remoteConfig: {
    population_threshold_z: number;
    cumulative_stress_critical: number;
    source: string;
  };
  caseProfileId: CaseTrackId;
  calibrationSignature: string;
  bottleneckArchetype: string;
  cumulativeStressLoad: {
    score0to100: number;
    postTurnScore0to100: number;
    tier: string;
    netAccumulatedZMin: number;
    deltaThresholdCumZ: number;
  };
  quantitativeBenchmark: {
    daily75MacroF1Pct: number;
    speech10AccuracyPct: number;
  };
  morningSnapshotId: string;
  privacyGate: string;
  routerEngine: string;
  step1DailyMonitor: {
    cursorTimeKst: string;
    cumulativeStressScore0to100: number;
    postTurnScore0to100: number;
    tier: string;
    restingBaselineB0: {
      sclMicroS: number;
      hrBpm: number;
      rmssdMs: number;
    };
    netAccumulatedZMin: number;
    deltaThresholdCumZ: number;
    exceededDerivedFeatures: {
      featureId: string;
      z: number;
      slopeZPerMin: number;
      calibratedThresholdZ: number;
      weight: number;
      exceeded: boolean;
    }[];
  };
  morningCalibration: {
    parentLabel: string;
    modifiers: {
      sleep: string;
      fatigue: string;
      noise: string;
      freeTextStrippedOnDevice: true;
    };
    morningMissedSnapshot: {
      snapshotId: string;
      windowKst: string;
      populationCompositeZ: number;
      calibratedCompositeZ: number;
    };
    edaThresholdZ: number;
    edaWeight: number;
    hrThresholdZ: number;
    hrWeight: number;
    thetaThresholdZ: number;
    thetaWeight: number;
    betaThresholdZ: number;
    betaWeight: number;
    alphaThresholdZ: number;
    alphaWeight: number;
    rmssdWeight: number;
    motionThresholdZ: number;
    motionWeight: number;
    routedSubmodel: string;
    routedSubmodelCode: string;
    candidateExpansion: string;
  };
  afternoonVerification: {
    activeCaseId: CaseTrackId;
    languageTrack: "EN" | "KO";
    bottleneckArchetype: string;
    loopStatus: string;
    activeTrial: string;
    prePromptZ: number;
    phase2ComprehensionThetaZ: number;
    phase3ArticulationBetaAlphaZ: number;
    phase4ResidualEdaZ: number;
    fiveStageCaseTrajectory: {
      stage1PrePromptEdaZ: number;
      stage2AlphaErdZ: number;
      stage3SilenceThetaZ: number;
      stage4UtteranceBetaAlphaZ: number;
      stage5ResidualEdaZ: number;
      refusalRuledOut: boolean;
    };
    recommendedStair: string;
  };
  verifiedClinicalFacts: VerifiedClinicalFacts;
  stage1Digest: string;
  stage1ValidatorStatus: string;
}

/**
 * Compact (~350-450 token) pre-verified causal fact block for Stage 1 (Gemini Nano `PREFER_ON_DEVICE`)
 * and Stage 2 (`ONLY_IN_CLOUD`). Pre-computes float comparisons (`prePromptZ vs T_eda`) so small
 * on-device models never misread `<` vs `>=` as pre-prompt refusal, and keeps all JSON values
 * 100% ASCII/English so `.json-vector-preview` never leaks Hangul in EN mode.
 */
export interface VerifiedClinicalFacts {
  caseId: CaseTrackId;
  languageTrack: "EN" | "KO";
  archetype: string;
  morningSlice: {
    sliceTimeKst: string;
    standardModelMiss: string;
    personalizedAdapterCapture: string;
    watchEdaSlopeRate: string;
    h10RmssdContextRule: string;
    modifiers: {
      parentLabel: string;
      sleep: string;
      fatigue: string;
      noise: string;
    };
  };
  refusalAndAttentionCheck: {
    stage1PrePromptEdaZ: number;
    calibratedEdaThresholdZ: number;
    comparisonFact: string;
    verdict: "REFUSAL_RULED_OUT" | "PRE_OVERLOAD_DETECTED";
    stage2AlphaErdZ: number;
    auditoryAttentionFact: string;
  };
  isolatedBottleneck: {
    stage3SyntaxWorkingMemoryThetaZ: number;
    stage3Verdict: string;
    stage4TargetPhonemeAndLexicalSpec: string;
    stage4ArticulationBetaAlphaZ: number;
    stage4LocalEdaPeakZ: number;
    stage5PostUtteranceResidualEdaZ: number;
    cumulativeStressPreToPost: string;
  };
  prescribedStair: {
    stairId: string;
    levelTag: string;
    coreStrategy: string;
    nextLessonTeacherScript: string;
    recoveryWaitRule: string;
    counterProductiveToAvoid: string;
  };
}

export interface CaseTargetSpec {
  cardsEn: string;
  cardsKo: string;
  phonemeEn: string;
  phonemeKo: string;
  targetEn: string;
  targetKo: string;
  scriptEn: string;
  scriptKo: string;
  avoidEn: string;
  avoidKo: string;
  localEdaPeakZ: number;
}

export const CASE_TARGET_SPECS: Record<CaseTrackId, CaseTargetSpec> = {
  "EN-01": {
    cardsEn: "[Break Card] & [Quiet Beanbag Corner] visual co-regulation card",
    cardsKo: "[Break Card(휴식 카드)] 및 [조용한 빈백 코너] 시각 공동조절 카드",
    phonemeEn: "defensive exhalation sigh ('... uh-uh, no...') under pre-prompt allostatic saturation",
    phonemeKo: "시작 전 감각·자율신경 포화로 인한 한숨 섞인 방어 발성('... uh-uh, no...')",
    targetEn:
      "Pre-prompt autonomic overload block prior to syntactic decoding of 2-clause command ('Put the red block in the box, then place the blue block on the shelf'); defensive withdrawal ('... uh-uh, no...')",
    targetKo:
      "2절 공간 지시문('Put the red block in the box, then place the blue block on the shelf') 해독 진입 전 이미 시작 전 자율신경 과부하로 감각 차단 및 방어 발성('... uh-uh, no...') 발생",
    scriptEn:
      '"Tap the [Break Card] silently and say: \'No blocks right now. Let\'s squeeze the beanbag for 3 minutes until your hands feel cool.\'"',
    scriptKo:
      '"언어 지시를 즉시 멈추고 [Break Card(휴식 카드)]를 조용히 가리키며 말씀하세요: \'지금 블록 안 해도 괜찮아. 손이 편안해질 때까지 3분 동안 빈백 쿠션을 꼭 안고 쉬자.\'"',
    avoidEn:
      "Do NOT repeat the 2-step block instruction or ask 'Why did you say no?' while pre-prompt Watch EDA (+2.35 z) exceeds calibrated threshold, as verbal prompting during autonomic saturation triggers an immediate meltdown.",
    avoidKo:
      "시작 전 손목 EDA(+2.35 z)가 이미 보정 임계선을 넘은 상태에서 2단계 블록 지시를 반복하거나 '왜 안 한다고 해?'라고 다그치지 마세요. 감각 포화 상태에서의 언어 재촉은 즉시 멜트다운 폭발로 이어집니다.",
    localEdaPeakZ: 2.48,
  },
  "EN-02": {
    cardsEn: "[Red Block -> Box] & [Blue Block -> Shelf] 2-step visual sequence cards",
    cardsKo: "[Red Block → Box] 및 [Blue Block → Shelf] 2단계 시각 순서 카드",
    phonemeEn: "intact phonology on clarification query ('blue one where?', low Beta/Alpha +1.28z)",
    phonemeKo: "위치 확인 되묻기('blue one where?')의 음운·조음 산출은 완전히 명료함(베타/알파 +1.28z 안정)",
    targetEn:
      "2-clause spatial working-memory bottleneck during 1.8s silence (Stage 3 Frontal Theta +2.25z) on 2nd clause locative ('place the blue block on the shelf') after executing 1st clause ('red block in box')",
    targetKo:
      "1절('red block in box') 수행 후 1.8초 침묵 구간에서 2절 공간 처소격('place the blue block on the shelf') 작업기억 병목(Stage ③ 전두 세타 +2.25z 단독 급등) 및 되묻기('blue one where?')",
    scriptEn:
      '"Place the [Red Block -> Box] card first: \'Step 1: Put the red block in the box.\' Wait 5 seconds for Watch EDA recovery, then flip the [Blue Block -> Shelf] card: \'Step 2: Put the blue block on the shelf.\'"',
    scriptKo:
      '"[Red Block → Box] 첫 번째 시각 카드를 먼저 놓으며 말씀하세요: \'1단계, 빨간 블록을 상자에 넣자.\' 완수 후 5초간 손목 EDA가 임계선 아래로 유지되는 것을 확인한 뒤 [Blue Block → Shelf] 두 번째 카드를 뒤집으며 \'2단계, 파란 블록을 선반 위에 놓자\'라고 제시하세요."',
    avoidEn:
      "Do NOT deliver both spatial clauses in a single breath without visual anchors or reprimand the child's 1.8s silence ('blue one where?') as inattention.",
    avoidKo:
      "시각 순서 카드 없이 두 개의 공간 지시절을 한 숨에 연속으로 불러주거나 아이의 1.8초 침묵과 되묻기('blue one where?')를 딴청으로 오해해 처음부터 긴 문장을 다시 반복하지 마세요.",
    localEdaPeakZ: 1.24,
  },
  "EN-03": {
    cardsEn: "[Shelf] photo-word cue card paired with onset phonemic cue /sh/",
    cardsKo: "[Shelf(선반)] 실물 사진·글자 단서 카드 및 첫소리 음소 단서(/ʃ/)",
    phonemeEn: "target spatial noun 'shelf' blocked in lexical retrieval (two pauses 0.65s, 0.48s) -> deictic replacement 'that thing'",
    phonemeKo: "목표 공간 명사 'shelf' 어휘 인출 막힘(0.65초·0.48초 2회 탐색 휴지) → 지시대명사('that thing') 우회 대체",
    targetEn:
      "Lexical retrieval block on spatial noun 'shelf' after prompt verb-preposition initiation ('put it on...', 0.55s) with two search pauses (0.65s, 0.48s; Stage 3 Theta +1.84z) and deictic substitution ('that thing')",
    targetKo:
      "동사·전치사 구문 틀('put it on...', 0.55초) 개시 후 목표 명사 'shelf' 어휘 인출 막힘으로 2회 탐색 휴지(0.65초, 0.48초; Stage ③ 세타 +1.84z) 및 지시대명사('that thing') 우회 산출",
    scriptEn:
      '"When the child pauses after \'put it on...\', tap the [Shelf] photo-word card immediately and cue the first sound: \'Sh... shelf! Put the blue block on the shelf.\' Pause 5 seconds before the next turn."',
    scriptKo:
      '"아이가 \'put it on...\' 뒤에서 멈칫할 때 추궁하지 말고 즉시 [Shelf(선반)] 사진·글자 카드를 함께 짚으며 첫소리 단서를 주세요: \'Sh... shelf! 파란 블록을 선반(shelf) 위에 놓자.\' 발화 후 5초간 회복을 기다립니다."',
    avoidEn:
      "Do NOT hide the picture card or ask 'What is that thing called? Use the real word!' during a 0.65s lexical retrieval block, which spikes autonomic frustration without aiding word access.",
    avoidKo:
      "어휘 인출이 막혀 0.65초 이상 멈칫하는 아이에게 사진 단서를 가린 채 '그게 뭐야? that thing 말고 정확한 단어로 말해 봐!'라고 다그치지 마세요.",
    localEdaPeakZ: 1.32,
  },
  "EN-04": {
    cardsEn: "[Rabbit] & [Run] single-word onset /r/ mirror-tactile cards",
    cardsKo: "[Rabbit] 및 [Run] 어두 유음 /r/ 거울·촉각 단일 어휘 카드",
    phonemeEn: "onset alveolar approximant /r/ -> labial-velar glide substitution [w] ('w-wabbit') before self-repair ('rabbit', Beta/Alpha +2.18z)",
    phonemeKo: "어두 치조 접근음 /r/ 조음 시 입술 활음화 대치('w-wabbit') 후 혀끝 말림 자가 교정('rabbit', 베타/알파 +2.18z 단독 상승)",
    targetEn:
      "Phonological-motor articulation block on onset liquid /r/ -> [w] glide substitution ('w-wabbit' -> 'rabbit', Stage 4 Beta/Alpha +2.18z) with fast 0.45s lexical comprehension (Stage 3 Theta +0.82z)",
    targetKo:
      "단일 어휘 즉각 인출(0.45초, Stage ③ 세타 +0.82z 안정) 상태에서 어두 유음 /r/ 입술 활음화 대치('w-wabbit') 후 자가 교정('rabbit', Stage ④ 베타/알파 +2.18z 국소 급등)",
    scriptEn:
      '"Hold the [Rabbit] card beside a small mirror in 1-word play and say: \'You knew rabbit right away! Let\'s keep our lips wide and curl just the tongue tip up: rrr-rabbit.\' Rest 5 seconds between tries."',
    scriptKo:
      '"문장 부담이 없는 단일 어휘 놀이에서 거울 옆에 [Rabbit] 그림 카드를 들고 말씀하세요: \'맞아, 토끼(rabbit) 바로 알았네! 입술은 편하게 두고 혀끝만 살짝 위로 들어 볼까? rrr-rabbit!\' 시도 후 5초간 쉬어가세요."',
    avoidEn:
      "Do NOT interrupt multi-word sentence conversation to force repeated onset /r/ correction ('Say rabbit, not wabbit!'), which induces speech-motor tension and avoidance.",
    avoidKo:
      "문장 대화 도중에 말을 끊고 'wabbit이 아니라 rabbit이라고 다시 똑바로 해 봐!'라고 어두 /r/ 발음을 반복 강요하지 마세요. 조음 운동 긴장과 발화 회피를 유발합니다.",
    localEdaPeakZ: 1.28,
  },
  "EN-05": {
    cardsEn: "[Box] & [Shelf] 1-clause visual sequence cards + isolated 1-word coda /lf/ card",
    cardsKo: "[Box(상자)] 및 [Shelf(선반)] 1절 분절 시각 카드 + 단일 어휘 어말 /lf/ 조음 카드",
    phonemeEn: "word-final lateral-fricative consonant cluster /lf/ -> [f] reduction in 'shelf' ('... um ... on the sh-shef?', Stage 4 Beta/Alpha +1.96z, local EDA +1.55z)",
    phonemeKo: "어말 자음군 /lf/ 단순화('shelf' /ʃɛlf/ → '... um ... on the sh-shef?' [ʃɛf], 설측음 /l/ 탈락, Stage ④ 베타/알파 +1.96z 및 국소 EDA +1.55z)",
    targetEn:
      "Dual syntax-phonology cumulative load: 2-clause spatial command working memory ([Box] -> [Shelf], Stage 3 Frontal Theta +2.10z) compounded by word-final consonant cluster reduction (/lf/ -> [f] in 'shelf' -> 'on the sh-shef?', Stage 4 Beta/Alpha +1.96z, local EDA +1.55z)",
    targetKo:
      "복합구문+어말 자음군 이중 부하: 2절 공간 지시([Box] → [Shelf]) 작업기억 병목(Stage ③ 전두 세타 +2.10z)과 목표 어휘 'shelf' 어말 자음군 /lf/ 단순화('on the sh-shef?', Stage ④ 베타/알파 +1.96z, 국소 EDA +1.55z) 중첩",
    scriptEn:
      '"Present the [Box] card alone first: \'Put the red block in the box.\' Wait 5 seconds until Watch EDA drops below calibrated T, then show the [Shelf] card: \'Place the blue block on the shelf.\' Practice final /lf/ (\'sh-elf\') only in separate 1-word card play."',
    scriptKo:
      '"먼저 [Box(상자)] 시각 카드 한 장만 제시하며 \'Put the red block in the box\'를 완수하게 한 뒤, 5초간 손목 EDA가 보정 임계선 아래로 내려갈 때까지 기다리세요. 이어서 [Shelf(선반)] 카드를 보며 \'Place the blue block on the shelf\'를 진행하고, 어말 자음군 /lf/(\'sh-elf\') 발음은 별도의 1단어 카드 놀이로 완전히 분리하세요."',
    avoidEn:
      "Do NOT correct word-final /lf/ pronunciation ('Say shelf, not shef!') while the child is holding a 2-clause spatial command in working memory, as dual syntax-motor correction drives Cumulative Stress from 78 to 93/100.",
    avoidKo:
      "아이가 2절 공간 지시를 작업기억에 유지하며 수행하는 도중에 어말 자음군 /lf/ 발음('shef가 아니라 shelf라고 해야지!')을 동시에 지적하지 마세요. 구문+조음 이중 압박은 누적 스트레스를 78에서 93/100 고위험 구간으로 급등시킵니다.",
    localEdaPeakZ: 1.55,
  },
  "KO-01": {
    cardsEn: "[Break Card (Hyu-sik Card)] & [Quiet Cushion Corner] co-regulation card",
    cardsKo: "[휴식 카드] 및 [조용한 쿠션 코너] 시각 공동조절 카드",
    phonemeEn: "overload sigh + defensive withdrawal vocalization ('... eu-eung, an hae [no, won't do it]...') under pre-prompt saturation",
    phonemeKo: "시작 전 감각·자율신경 포화로 인한 과부하 한숨 및 방어 발성('... 으응, 안 해...')",
    targetEn:
      "Pre-prompt allostatic overload block prior to decoding Korean 2-clause spatial command ('red block in box -> blue block on shelf'); defensive withdrawal sigh ('... eu-eung, an hae...')",
    targetKo:
      "한국어 2절 공간 지시('빨간 블록을 상자에 넣고, 파란 블록을 선반 위에 놓아 주세요') 해독 진입 전 이미 시작 전 자율신경 과부하로 감각 차단 및 방어 탄식('... 으응, 안 해...') 발생",
    scriptEn:
      '"Place the [Break Card] on the table without verbal demands and say softly: \'No block cleanup right now. Let\'s breathe quietly for 3 minutes until your hands feel comfortable.\'"',
    scriptKo:
      '"언어 과제를 즉시 보류하고 책상 위에 [휴식 카드]를 놓으며 부드럽게 말씀하세요: \'지금 블록 정리 안 해도 괜찮아. 손이 편안해질 때까지 3분 동안 선생님이랑 조용히 숨 고르며 쉬자.\'"',
    avoidEn:
      "Do NOT repeat the 2-clause cleanup instruction or scold the defensive sigh ('eu-eung, an hae') when pre-prompt Watch EDA (+2.35 z) already exceeds calibrated threshold at Cumulative Stress 84/100.",
    avoidKo:
      "누적 스트레스 84/100 및 시작 전 기저 EDA(+2.35 z)가 이미 보정 임계선을 초과한 상태에서 2절 지시를 반복하거나 '왜 안 한다고 떼써?'라고 훈육하지 마세요. 즉시 멜트다운으로 전이됩니다.",
    localEdaPeakZ: 2.48,
  },
  "KO-02": {
    cardsEn: "[Red Block -> Sang-ja (Box)] & [Blue Block -> Seon-ban (Shelf)] 2-step sequence cards",
    cardsKo: "[빨간 블록 → 상자] 및 [파란 블록 → 선반] 2단계 시각 순서 카드",
    phonemeEn: "clear Korean articulation on clarification query ('pa-ran geon eo-di-yo? [blue one where?]', low Beta/Alpha +1.28z)",
    phonemeKo: "위치 확인 질문('파란 건 어디요?')의 조음은 또렷하고 운동 부하 전혀 없음(베타/알파 +1.28z 안정)",
    targetEn:
      "Korean 2-clause spatial working-memory bottleneck during 1.8s silence (Stage 3 Frontal Theta +2.25z) on 2nd clause locative ('blue block on shelf / seon-ban') after completing 1st clause ('red block in box / sang-ja')",
    targetKo:
      "1절('빨간 블록 상자') 완수 후 1.8초 침묵 구간에서 2절 처소격 위치어('파란 블록을 선반 위에') 작업기억 병목(Stage ③ 전두 세타 +2.25z 단독 급등) 및 확인 질문('파란 건 어디요?')",
    scriptEn:
      '"Show the [Red Block -> Sang-ja (Box)] card first: \'Step 1: Put the red block in the box (빨간 블록을 상자에 넣으세요).\' Wait 5 seconds for Watch EDA recovery, then flip the [Blue Block -> Seon-ban (Shelf)] card: \'Step 2: Put the blue block on the shelf (파란 블록을 선반 위에 놓으세요).\'"',
    scriptKo:
      '"[빨간 블록 → 상자] 첫 번째 시각 카드를 먼저 제시하며 말씀하세요: \'1단계, 빨간 블록을 상자에 넣으세요.\' 수행 후 5초간 손목 EDA가 임계선 아래로 안정되는 것을 확인한 뒤 [파란 블록 → 선반] 두 번째 카드를 보여주며 \'2단계, 파란 블록을 선반 위에 놓으세요\'라고 안내하세요."',
    avoidEn:
      "Do NOT deliver both Korean spatial clauses verbally without visual sequence cards or reprimand the child's clarification question ('pa-ran geon eo-di-yo?').",
    avoidKo:
      "시각 순서 카드 없이 2절 공간 지시문을 구두로만 길게 불러주거나, 아이가 2절 위치어를 잊어 '파란 건 어디요?'라고 되물을 때 집중하지 않았다며 다그치지 마세요.",
    localEdaPeakZ: 1.24,
  },
  "KO-03": {
    cardsEn: "[Seon-ban (Shelf)] photo-word card paired with first-syllable phonemic cue 'seon-'",
    cardsKo: "[선반] 실물 사진·글자 카드 및 첫 음절 음소 단서('선-')",
    phonemeEn: "target noun 'seon-ban' ('shelf') blocked in lexical retrieval (two pauses 0.65s, 0.48s) -> deictic pronoun replacement 'geu-geo wi-e-yo [on that thing]'",
    phonemeKo: "목표 공간 명사 '선반' 어휘 인출 막힘(0.65초·0.48초 2회 탐색 휴지) → 지시대명사('그거 위에요') 우회 산출",
    targetEn:
      "Korean lexical retrieval block on spatial target noun 'seon-ban' ('shelf') after 0.55s pointing initiation, with two search pauses (0.65s, 0.48s; Stage 3 Theta +1.84z) and deictic replacement ('geu-geo wi-e-yo')",
    targetKo:
      "2단계 공간 의도 이해 후 0.55초 만에 선반 방향을 가리켰으나 목표 명사 '선반' 어휘 인출이 막혀 2회 탐색 휴지(0.65초, 0.48초; Stage ③ 세타 +1.84z) 후 대명사('그거 위에요')로 우회 산출",
    scriptEn:
      '"As soon as the child points and pauses (0.65s), tap the [Seon-ban (Shelf)] picture-word card and give the first-syllable cue: \'Seon... seon-ban! Let\'s place the blue block on the shelf.\' Wait 5 seconds after completion."',
    scriptKo:
      '"아이가 선반 방향을 가리키며 0.65초 이상 멈칫할 때 즉시 [선반] 실물 사진·글자 카드를 함께 짚으며 첫 음절 단서를 주세요: \'선... 선반! 맞아, 파란 블록을 선반 위에 놓자.\' 발화 후 5초간 회복을 기다립니다."',
    avoidEn:
      "Do NOT reject the child's deictic phrase ('geu-geo wi-e-yo') by demanding 'Don't say that thing, say the exact noun!' while withholding the visual cue card.",
    avoidKo:
      "아이가 단어가 즉시 떠오르지 않아 '그거 위에요'라고 대명사로 말했을 때 [선반] 시각 카드를 보여주지 않은 채 '그거라고 하지 말고 정확한 이름으로 다시 말해 봐!'라고 추궁하지 마세요.",
    localEdaPeakZ: 1.32,
  },
  "KO-04": {
    cardsEn: "[No-ri-teo (Playground)] & [Ro-bot] single-word alveolar flap/liquid /l/ cards",
    cardsKo: "[놀이터] 및 [로봇] 초성·연음 유음 'ㄹ' 혀끝 탄음 단일 어휘 카드",
    phonemeEn: "220ms open-syllable hesitation ('no...') before alveolar liquid/flap /l/ liaison in 'no-ri-teo' ([no.ɾi.tʰʌ], Stage 4 Beta/Alpha +2.15z)",
    phonemeKo: "유음 'ㄹ' 연음('놀-이-터' [no.ɾi.tʰʌ]) 혀끝 탄음 조음 직전 220ms 개음절 머뭇거림('노... 놀이터', Stage ④ 베타/알파 +2.15z 단독 상승)",
    targetEn:
      "Korean phonological-motor block on alveolar liquid/flap /l/ liaison in 'no-ri-teo' ('playground', 220ms hesitation 'no... no-ri-teo', Stage 4 Beta/Alpha +2.15z) with intact lexical access (0.45s latency, Stage 3 Theta +0.82z)",
    targetKo:
      "단일 어휘 즉각 인출(0.45초, Stage ③ 세타 +0.82z 안정) 상태에서 유음 'ㄹ' 연음('놀-이-터' [no.ɾi.tʰʌ]) 혀끝 탄음 조음 직전 220ms 개음절 머뭇거림('노... 놀이터', Stage ④ 베타/알파 +2.15z 단독 상승)",
    scriptEn:
      '"In low-demand 1-word card play, hold the [No-ri-teo (Playground)] card and cue a light tongue-tip tap: \'You found playground right away! Now tap your tongue tip lightly behind your top teeth: no-ri-teo!\' Pause 5 seconds between turns."',
    scriptKo:
      '"문장 부담이 없는 단일 어휘 카드 놀이에서 [놀이터] 그림 카드를 보여주며 유음 \'ㄹ\' 혀끝 탄음 단서를 주세요: \'맞아, 놀이터 바로 생각났네! 이제 혀끝을 윗잇몸에 가볍게 톡 치면서 천천히 이어 볼까? 놀-이-터!\' 시도 후 5초간 휴식하세요."',
    avoidEn:
      "Do NOT interrupt multi-clause conversation to drill intervocalic liquid /l/ ('no... no-ri-teo') when Stage 4 Beta/Alpha motor load is elevated (+2.15 z).",
    avoidKo:
      "문장 단위 활동 중에 아이가 '노... 놀이터'처럼 유음 'ㄹ' 연음 앞에서 0.22초 멈칫할 때 말을 끊고 반복 발음을 강요하지 마세요. 조음 운동 피로(베타/알파 +2.15 z)만 가중됩니다.",
    localEdaPeakZ: 1.28,
  },
  "KO-05": {
    cardsEn: "[Sang-ja (Box)] & [Seon-ban (Shelf)] 1-clause visual cards + isolated final nasal coda /n/ (batchim N) card",
    cardsKo: "[상자] 및 [선반] 1절 분절 시각 카드 + 단일 어휘 종성 '받침 ㄴ'('선-반') 조음 카드",
    phonemeEn: "open-syllable false start ('seo,') delaying alveolar nasal coda /n/ (batchim N) closure in 'seon-ban wi-yo?' (Stage 4 Beta/Alpha +1.96z, local EDA +1.55z)",
    phonemeKo: "어말 비음 종성 '받침 ㄴ'('선-반') 치조 폐쇄 전 개음절 첫 음절 머뭇거림('서, 선반 위요?', Stage ④ 베타/알파 +1.96z 및 국소 EDA +1.55z)",
    targetEn:
      "Korean dual syntax-phonology cumulative load: 2-clause spatial command working memory ([Sang-ja / Box] -> [Seon-ban / Shelf], Stage 3 Frontal Theta +2.10z) compounded by alveolar nasal coda /n/ (batchim N) closure hesitation ('seo, seon-ban wi-yo?', Stage 4 Beta/Alpha +1.96z, local EDA +1.55z)",
    targetKo:
      "한국어 복합구문+종성 받침 이중 부하: 2절 공간 지시([상자] → [선반]) 작업기억 병목(Stage ③ 전두 세타 +2.10z)과 어말 비음 종성 '받침 ㄴ'('선-반') 치조 폐쇄 머뭇거림('서, 선반 위요?', Stage ④ 베타/알파 +1.96z, 국소 EDA +1.55z) 중첩",
    scriptEn:
      '"Present the [Sang-ja (Box)] card alone first: \'Put the red block in the box (빨간 블록을 상자에 넣으세요).\' Wait 5 seconds until Watch EDA drops below calibrated T, then show the [Seon-ban (Shelf)] card: \'Place the blue block on the shelf.\' Practice final nasal coda /n/ (\'seon-ban\') only in separate 1-word rhythm play."',
    scriptKo:
      '"먼저 [상자] 시각 카드 한 장만 보여주며 \'빨간 블록을 상자에 넣으세요\'를 완수하게 한 뒤, 5초간 손목 EDA가 보정 임계선 아래로 내려갈 때까지 기다리세요. 그다음 [선반] 카드를 제시하며 \'파란 블록을 선반 위에 놓으세요\'를 진행하고, 종성 \'받침 ㄴ\'(\'선-반\') 치조 비음 폐쇄 연습은 별도의 1단어 리듬 놀이로 완전히 분리하세요."',
    avoidEn:
      "Do NOT demand immediate correction of final nasal coda /n/ ('seo, seon-ban wi-yo?') while the child is executing a 2-clause spatial command, which compounds Frontal Theta (+2.10 z) and Beta/Alpha (+1.96 z) into high residual stress (93/100).",
    avoidKo:
      "아이가 2절 공간 지시를 기억해 수행하는 도중에 어말 비음 종성 '받침 ㄴ' 머뭇거림('서, 선반 위요?')을 즉시 교정하려 하지 마세요. 구문 작업기억(세타 +2.10 z)과 조음 긴장(베타/알파 +1.96 z)이 겹치면 누적 스트레스가 93/100 고위험으로 치솟습니다.",
    localEdaPeakZ: 1.55,
  },
};

export function buildVerifiedClinicalFacts(hybrid: HybridCalibrationState): VerifiedClinicalFacts {
  const profile = CASE_PROFILE_STORE[hybrid.activeCaseId] ?? CASE_PROFILE_STORE["EN-05"];
  const cs = profile.cumulativeStress;
  const carry = buildCarryOverSummary(hybrid, "en");
  const st5 = extractFiveStageTrajectory(profile.afternoonStream.series, carry.edaThreshold);
  const activeStair =
    DEVELOPMENTAL_STAIRCASE.find((s) => s.id === hybrid.selectedStairId) ?? DEVELOPMENTAL_STAIRCASE[1];
  const spec = CASE_TARGET_SPECS[hybrid.activeCaseId] ?? CASE_TARGET_SPECS["EN-05"];
  const baseZ = profile.personalizedAdapter.beforeVsAfterSummary.populationCompositeZ;
  const adapterZ = profile.personalizedAdapter.beforeVsAfterSummary.calibratedCompositeZ;
  const deltaPrePrompt = Number((carry.edaThreshold - st5.stage1PrePromptEdaZ).toFixed(2));
  const verdict = st5.refusalRuledOut ? "REFUSAL_RULED_OUT" : "PRE_OVERLOAD_DETECTED";

  return {
    caseId: hybrid.activeCaseId,
    languageTrack: hybrid.activeCaseId.startsWith("EN") ? "EN" : "KO",
    archetype: profile.metadata.bottleneckArchetype,
    morningSlice: {
      sliceTimeKst: "11:05:40-11:06:00 KST (cursor 11:05:55 KST)",
      standardModelMiss: `Population cutoff missed quiet pre-overload (baseZ=+${baseZ.toFixed(2)}z < +2.00z -> FALSE_NEGATIVE)`,
      personalizedAdapterCapture: `Parent-calibrated adapter captured 30s early (adapterZ=+${adapterZ.toFixed(2)}z >= T_eda=+${carry.edaThreshold.toFixed(2)}z, w_eda=${carry.edaWeight.toFixed(2)}x)`,
      watchEdaSlopeRate: "+3.70z (+3.1z/min steep palmar surge) with -0.42z stillness (vs sensory seeking +2.35z motion / +0.48z EDA)",
      h10RmssdContextRule: `60s Polar H10 RMSSD (-7.50z) held as CONTEXT_ONLY (w=${carry.rmssdWeight.toFixed(2)}x, solo alarm excluded per E01/E05 counter-example)`,
      modifiers: {
        parentLabel: hybrid.parentLabel,
        sleep: hybrid.modifiers.sleep === "under_6h" ? "under_6h_fragmented (-0.15z threshold shift)" : "normal_8h_rested",
        fatigue: hybrid.modifiers.fatigue,
        noise: hybrid.modifiers.noise,
      },
    },
    refusalAndAttentionCheck: {
      stage1PrePromptEdaZ: st5.stage1PrePromptEdaZ,
      calibratedEdaThresholdZ: carry.edaThreshold,
      comparisonFact: st5.refusalRuledOut
        ? `prePromptZ(+${st5.stage1PrePromptEdaZ.toFixed(2)}z) < T_eda(+${carry.edaThreshold.toFixed(2)}z) by ${deltaPrePrompt.toFixed(2)}z -> CALM_BASELINE_REFUSAL_RULED_OUT`
        : `prePromptZ(+${st5.stage1PrePromptEdaZ.toFixed(2)}z) >= T_eda(+${carry.edaThreshold.toFixed(2)}z) by ${Math.abs(deltaPrePrompt).toFixed(2)}z -> PRE_PROMPT_AUTONOMIC_OVERLOAD_DETECTED`,
      verdict,
      stage2AlphaErdZ: st5.stage2AlphaErdZ,
      auditoryAttentionFact: `Stage 2 Alpha ERD ${st5.stage2AlphaErdZ.toFixed(2)}z confirms auditory prompt reception (not ignoring teacher)`,
    },
    isolatedBottleneck: {
      stage3SyntaxWorkingMemoryThetaZ: st5.stage3SilenceThetaZ,
      stage3Verdict:
        st5.stage3SilenceThetaZ >= carry.thetaThreshold
          ? `Stage 3 Frontal Theta +${st5.stage3SilenceThetaZ.toFixed(2)}z >= T_theta(+${carry.thetaThreshold.toFixed(2)}z) -> 2-CLAUSE_WORKING_MEMORY_BOTTLENECK`
          : `Stage 3 Frontal Theta +${st5.stage3SilenceThetaZ.toFixed(2)}z < T_theta(+${carry.thetaThreshold.toFixed(2)}z) -> SYNTAX_DECODING_INTACT`,
      stage4TargetPhonemeAndLexicalSpec: `${spec.cardsEn}; ${spec.phonemeEn}`,
      stage4ArticulationBetaAlphaZ: st5.stage4UtteranceBetaAlphaZ,
      stage4LocalEdaPeakZ: spec.localEdaPeakZ,
      stage5PostUtteranceResidualEdaZ: st5.stage5ResidualEdaZ,
      cumulativeStressPreToPost: `${cs.score0to100} -> ${cs.postTurnScore0to100} / 100 (${cs.tier.toUpperCase()}, B0 integral ${cs.netAccumulatedZMin} z*min, deltaT_cum ${cs.deltaThresholdCumZ.toFixed(2)}z)`,
    },
    prescribedStair: {
      stairId: activeStair.id,
      levelTag: activeStair.levelTag[0],
      coreStrategy: `${activeStair.title[0]} (${spec.cardsEn})`,
      nextLessonTeacherScript: spec.scriptEn.replace(/[가-힣]+/g, "").replace(/\(\s*\)/g, "").trim(),
      recoveryWaitRule: `Wait 5 seconds after each turn until Watch EDA drops below T_eda=+${carry.edaThreshold.toFixed(2)}z before presenting the next card`,
      counterProductiveToAvoid: spec.avoidEn,
    },
  };
}

export function buildDeterministicStage1Digest(facts: VerifiedClinicalFacts): string {
  return [
    `Stage 1 On-Device Fact Check (Case ${facts.caseId}, Verdict=${facts.refusalAndAttentionCheck.verdict}): ${facts.refusalAndAttentionCheck.comparisonFact}, and ${facts.refusalAndAttentionCheck.auditoryAttentionFact}.`,
    `Isolated Bottleneck & Prescription: ${facts.isolatedBottleneck.stage3Verdict} with Stage 4 Beta/Alpha +${facts.isolatedBottleneck.stage4ArticulationBetaAlphaZ.toFixed(2)}z (local EDA +${facts.isolatedBottleneck.stage4LocalEdaPeakZ.toFixed(2)}z, Stage 5 residual EDA +${facts.isolatedBottleneck.stage5PostUtteranceResidualEdaZ.toFixed(2)}z, CumStress ${facts.isolatedBottleneck.cumulativeStressPreToPost}); apply ${facts.prescribedStair.levelTag} (${facts.prescribedStair.coreStrategy}) and ${facts.prescribedStair.recoveryWaitRule}.`,
  ].join(" ");
}

export interface Stage1ValidationResult {
  valid: boolean;
  reason: string;
  sanitizedText: string;
}

/**
 * Validates Gemini Nano Stage 1 output against `VerifiedClinicalFacts`.
 * Immediately rejects and falls back to the deterministic fact sheet if Nano
 * reverses the pre-prompt float comparison (`REFUSAL_RULED_OUT` vs `PRE_OVERLOAD_DETECTED`),
 * flips numeric z-score signs, or mixes EN/KO languages.
 */
export function validateStage1NanoDigest(
  rawNanoText: string,
  facts: VerifiedClinicalFacts,
): Stage1ValidationResult {
  const trimmed = (rawNanoText ?? "").trim().replace(/\s+/g, " ");
  if (trimmed.length < 30) {
    return { valid: false, reason: "OUTPUT_TOO_SHORT", sanitizedText: "" };
  }
  if (/[가-힣]/.test(trimmed)) {
    return { valid: false, reason: "LANGUAGE_MIXING_HANGUL_IN_EN_DIGEST", sanitizedText: "" };
  }
  const lower = trimmed.toLowerCase();
  if (facts.refusalAndAttentionCheck.verdict === "REFUSAL_RULED_OUT") {
    if (
      /\b(?:pre[-_ ]?overload[_\s]+detected|willful\s+refusal\s+detected|already\s+above\s+threshold|exceeded\s+threshold\s+before\s+prompt|is\s+willful\s+defiance)\b/i.test(
        lower,
      )
    ) {
      return {
        valid: false,
        reason: "FLOAT_HALLUCINATION_FALSE_PRE_OVERLOAD",
        sanitizedText: "",
      };
    }
  } else {
    if (
      /\b(?:refusal[_\s]+ruled[_\s]+out|below\s+(?:the\s+)?(?:calibrated\s+)?threshold|calm\s+pre[- ]?prompt\s+baseline)\b/i.test(
        lower,
      )
    ) {
      return {
        valid: false,
        reason: "FLOAT_HALLUCINATION_MISSED_PRE_OVERLOAD",
        sanitizedText: "",
      };
    }
  }
  const s1Str = facts.refusalAndAttentionCheck.stage1PrePromptEdaZ.toFixed(2);
  const s3Str = facts.isolatedBottleneck.stage3SyntaxWorkingMemoryThetaZ.toFixed(2);
  const s4Str = facts.isolatedBottleneck.stage4ArticulationBetaAlphaZ.toFixed(2);
  if (
    trimmed.includes(`-${s1Str}`) ||
    trimmed.includes(`-${s3Str}`) ||
    trimmed.includes(`-${s4Str}`)
  ) {
    return {
      valid: false,
      reason: "NUMERIC_SIGN_INVERSION_DETECTED",
      sanitizedText: "",
    };
  }
  return { valid: true, reason: "NANO_OUTPUT_VERIFIED", sanitizedText: trimmed };
}

/**
 * Strips or replaces forbidden neurophysiological jargon (`Theta ERS`, `Alpha ERD`, `RMSSD`, `Beta/Alpha`)
 * from Home & Parent Guide (`parentHomeEn` / `parentHomeKo`) so caregivers always receive warm,
 * everyday explanations.
 */
export function cleanParentCaregiverText(
  candidate: unknown,
  fallback: string,
  locale: "en" | "ko",
): string {
  if (typeof candidate !== "string" || candidate.trim().length < 30) {
    return fallback;
  }
  let text = candidate.trim();
  if (locale === "en") {
    if (/[가-힣]/.test(text)) return fallback;
    text = text
      .replace(/\bfrontal\s+theta(?:\s+ers)?\b/gi, "two-step listening memory effort")
      .replace(/\btheta\s+ers\b/gi, "listening memory effort")
      .replace(/\btheta\b/gi, "memory effort")
      .replace(/\balpha\s+erd\b/gi, "attentive listening focus")
      .replace(/\bbeta\s*\/\s*alpha(?:\s+ratio)?\b/gi, "speech muscle effort")
      .replace(/\brmssd\b/gi, "heart-rate recovery rhythm")
      .replace(/\b(?:ers|erd)\b/gi, "focus response");
    if (/\b(?:theta|rmssd|erd|ers|beta\/alpha)\b/i.test(text)) {
      return fallback;
    }
    return text;
  }
  if (!/[가-힣]/.test(text)) return fallback;
  if (
    /Pre-prompt baseline|Applying Stair|Under <6h fragmented|Combining E01|From Step 1|Stage ① Pre-Prompt|Today’s |Population Base Model|Recommended Stepping Stone/i.test(
      text,
    )
  ) {
    return fallback;
  }
  text = text
    .replace(/전두엽?\s*세타(?:파)?(?:\s*ERS)?/gi, "두 단계 기억 부담")
    .replace(/세타\s*ERS|세타파?/gi, "기억 처리 부담")
    .replace(/알파\s*ERD|알파파\s*억제|알파파/gi, "귀 기울여 듣는 집중 반응")
    .replace(/베타\s*\/\s*알파(?:비)?/gi, "발음 근육 긴장도")
    .replace(/심박변이도\s*\(?RMSSD\)?|RMSSD/gi, "심장 박동 회복 리듬")
    .replace(/\b(?:Theta|Alpha|Beta|ERD|ERS|RMSSD)\b/gi, "집중·긴장 신호");
  if (/\b(?:theta|rmssd|erd|ers|beta\/alpha)\b|세타|알파파|베타\/알파|RMSSD/i.test(text)) {
    return fallback;
  }
  return text;
}

export function buildSanitizedContextPacket(
  hybrid: HybridCalibrationState,
  opts?: {
    stage1SdkMode?: string;
    stage2SdkMode?: string;
    onDeviceSource?: string;
    routerEngine?: string;
    firestoreSync?: FirestoreSnapshotSyncState;
    remoteConfig?: RemoteConfigRuntimeState;
    stage1Digest?: string;
    stage1ValidatorStatus?: string;
  },
): SanitizedContextPacket {
  const profile = CASE_PROFILE_STORE[hybrid.activeCaseId] ?? CASE_PROFILE_STORE["EN-05"];
  const cs = profile.cumulativeStress;
  const snap = profile.morningMissedWindowSnapshot;
  const carry = buildCarryOverSummary(hybrid, "en");
  const activeTrial = CORPUS_TRIALS.find((tr) => tr.id === hybrid.activeTrialId) ?? CORPUS_TRIALS[1];
  const tiles = buildTileMatrix(-5, hybrid);
  const rc = opts?.remoteConfig ?? getRemoteConfigState();
  const fsSync = opts?.firestoreSync ?? {
    status: "synced_local_cache",
    collectionPath: "coaching_snapshots",
    docId: `snap_${hybrid.activeCaseId.toLowerCase()}_${hybrid.parentLabel}`,
    syncedAtKst: "11:06:00 KST",
    badgeLabel: ["", ""],
  };

  const series = profile.afternoonStream.series;
  const fiveStageCaseTrajectory = extractFiveStageTrajectory(series, carry.edaThreshold);
  const verifiedClinicalFacts = buildVerifiedClinicalFacts(hybrid);
  const stage1Digest = opts?.stage1Digest ?? buildDeterministicStage1Digest(verifiedClinicalFacts);
  const stage1ValidatorStatus = opts?.stage1ValidatorStatus ?? "DETERMINISTIC_FACT_SHEET_ACTIVE";

  const keyFeatureIds = [
    "watch:eda_slope",
    "watch:hr_median",
    "watch:motion_var",
    "muse:eeg_1_theta_rel",
    "muse:eeg_1_beta_rel",
    "h10:rr_rmssd",
  ];
  const exceededDerivedFeatures = tiles
    .filter((t) => keyFeatureIds.includes(t.id))
    .map((t) => ({
      featureId: t.id,
      z: Number((t.z ?? 0).toFixed(2)),
      slopeZPerMin: Number((t.slope ?? 0).toFixed(2)),
      calibratedThresholdZ: t.threshold,
      weight: t.weight,
      exceeded: t.state === "review",
    }));

  return {
    schema: "synapbridge.life.hybrid.v2",
    product: "SynapBridge Life",
    privacyGuard: {
      raw1HzWaveformsStrippedOnDevice: true,
      rawAudioWavStrippedOnDevice: true,
      freeTextStrippedOnDevice: true,
    },
    firebaseAiSdkModes: {
      stage1Brief: opts?.stage1SdkMode ?? "PREFER_ON_DEVICE",
      stage2Router: opts?.stage2SdkMode ?? "ONLY_IN_CLOUD",
    },
    firestoreArchive: {
      collection: fsSync.collectionPath,
      documentId: fsSync.docId,
      status: fsSync.status,
    },
    remoteConfig: {
      population_threshold_z: rc.populationThresholdZ,
      cumulative_stress_critical: rc.cumulativeStressCritical,
      source: rc.source,
    },
    caseProfileId: hybrid.activeCaseId,
    calibrationSignature: carry.calibrationSignature,
    bottleneckArchetype: profile.metadata.bottleneckArchetype,
    cumulativeStressLoad: {
      score0to100: cs.score0to100,
      postTurnScore0to100: cs.postTurnScore0to100,
      tier: cs.tier,
      netAccumulatedZMin: cs.netAccumulatedZMin,
      deltaThresholdCumZ: cs.deltaThresholdCumZ,
    },
    quantitativeBenchmark: {
      daily75MacroF1Pct:
        SYNTHETIC_EVALUATION_SUMMARY.verificationA_DailyBehavior75.cumulativeStressAdapterModel.macroF1Pct,
      speech10AccuracyPct:
        SYNTHETIC_EVALUATION_SUMMARY.verificationB_SpeechBiosignal10.calibrated5StageAccuracyPct,
    },
    morningSnapshotId: snap.snapshotId,
    privacyGate: opts?.onDeviceSource ? opts.onDeviceSource.toUpperCase() : "ONLY_ON_DEVICE_RAW_STRIPPED",
    routerEngine: opts?.routerEngine ?? "gemini-3.5-flash-lite",
    step1DailyMonitor: {
      cursorTimeKst: "11:05:55 KST",
      cumulativeStressScore0to100: cs.score0to100,
      postTurnScore0to100: cs.postTurnScore0to100,
      tier: cs.tier,
      restingBaselineB0: {
        sclMicroS: cs.personalBaselineB0.restingSclMicroS,
        hrBpm: cs.personalBaselineB0.restingHrBpm,
        rmssdMs: cs.personalBaselineB0.restingRmssdMs,
      },
      netAccumulatedZMin: cs.netAccumulatedZMin,
      deltaThresholdCumZ: cs.deltaThresholdCumZ,
      exceededDerivedFeatures,
    },
    morningCalibration: {
      parentLabel: hybrid.parentLabel,
      modifiers: {
        sleep: hybrid.modifiers.sleep,
        fatigue: hybrid.modifiers.fatigue,
        noise: hybrid.modifiers.noise,
        freeTextStrippedOnDevice: true,
      },
      morningMissedSnapshot: {
        snapshotId: snap.snapshotId,
        windowKst: "11:05:40-11:06:00 KST",
        populationCompositeZ: profile.personalizedAdapter.beforeVsAfterSummary.populationCompositeZ,
        calibratedCompositeZ: profile.personalizedAdapter.beforeVsAfterSummary.calibratedCompositeZ,
      },
      edaThresholdZ: carry.edaThreshold,
      edaWeight: carry.edaWeight,
      hrThresholdZ: carry.hrThreshold,
      hrWeight: carry.hrWeight,
      thetaThresholdZ: carry.thetaThreshold,
      thetaWeight: carry.thetaWeight,
      betaThresholdZ: carry.betaThreshold,
      betaWeight: carry.betaWeight,
      alphaThresholdZ: carry.alphaThreshold,
      alphaWeight: carry.alphaWeight,
      rmssdWeight: carry.rmssdWeight,
      motionThresholdZ: carry.motionThreshold,
      motionWeight: carry.motionWeight,
      routedSubmodel: carry.activeSubmodel.id,
      routedSubmodelCode: carry.activeSubmodel.code,
      candidateExpansion: "phenotype_d_dual_syntax_coda_load",
    },
    afternoonVerification: {
      activeCaseId: hybrid.activeCaseId,
      languageTrack: hybrid.activeCaseId.startsWith("EN") ? "EN" : "KO",
      bottleneckArchetype: profile.metadata.bottleneckArchetype,
      loopStatus:
        activeTrial.stepOrder === "1/3 Hypothesis"
          ? "1_OF_3_HYPOTHESIS"
          : activeTrial.stepOrder === "2/3 Contrast"
            ? "2_OF_3_CONTRAST"
            : activeTrial.stepOrder === "3/3 Confirmed"
              ? "3_OF_3_CONFIRMED"
              : "BASELINE_CONTROL",
      activeTrial: activeTrial.id,
      prePromptZ: activeTrial.child.prePromptBaselineZ,
      phase2ComprehensionThetaZ: activeTrial.child.trajectory[1].eegFrontalThetaZ,
      phase3ArticulationBetaAlphaZ: activeTrial.child.trajectory[2].eegBetaAlphaRatioZ,
      phase4ResidualEdaZ: activeTrial.child.postUtteranceResidualZ,
      fiveStageCaseTrajectory,
      recommendedStair: "stair_i_plus_1_visual_2clause_split",
    },
    verifiedClinicalFacts,
    stage1Digest,
    stage1ValidatorStatus,
  };
}

export async function archiveCoachingSnapshotToFirestore(
  hybrid: HybridCalibrationState,
): Promise<FirestoreSnapshotSyncState> {
  const stamp = `${nowKstStamp()} KST`;
  const docId = `snap_${hybrid.activeCaseId.toLowerCase()}_${hybrid.parentLabel}`;
  const packet = buildSanitizedContextPacket(hybrid);

  try {
    sessionStorage.setItem(`firestore:coaching_snapshots:${docId}`, JSON.stringify(packet));
  } catch {}

  if (!isOfflineFileProtocol() && WEB_CONFIG && navigator.onLine) {
    try {
      const db = getSharedFirestore();
      const ref = doc(collection(db, "coaching_snapshots"), docId);
      await Promise.race([
        setDoc(ref, { ...packet, syncedAtIso: new Date().toISOString() }, { merge: true }),
        new Promise<void>((_, reject) => setTimeout(() => reject(new Error("firestore_timeout")), 2200)),
      ]);
      return {
        status: "synced_cloud",
        collectionPath: "coaching_snapshots",
        docId,
        syncedAtKst: stamp,
        badgeLabel: [
          `Firestore Snapshot Synced (coaching_snapshots/${docId})`,
          `Firestore 스냅샷 동기화됨 (coaching_snapshots/${docId})`,
        ],
      };
    } catch {}
  }

  return {
    status: "synced_local_cache",
    collectionPath: "coaching_snapshots",
    docId,
    syncedAtKst: stamp,
    badgeLabel: [
      `Saved Locally on Device (coaching_snapshots/${docId})`,
      `기기 로컬 저장됨 (coaching_snapshots/${docId})`,
    ],
  };
}

export interface DomainSpecializedReports {
  behavioralCoach: {
    tabTitle: [string, string];
    kicker: [string, string];
    headline: [string, string];
    differentialAnalysis: [string, string];
    arousalCoachingStrategy: [string, string];
    actionChecklist: [[string, string], [string, string], [string, string]];
  };
  slpTeacher: {
    tabTitle: [string, string];
    kicker: [string, string];
    headline: [string, string];
    refusalExclusionProof: [string, string];
    bottleneckBreakdown: [string, string];
    stairNextStepGuide: [string, string];
    actionChecklist: [[string, string], [string, string], [string, string]];
  };
  parentHome: {
    tabTitle: [string, string];
    kicker: [string, string];
    headline: [string, string];
    sleepAndConditionImpact: [string, string];
    homeResponseGuide: [string, string];
    tomorrowLabelingChecklist: [[string, string], [string, string], [string, string]];
  };
  clinicalResearcher: {
    tabTitle: [string, string];
    kicker: [string, string];
    headline: [string, string];
    multiPaperCausalSynthesis: [string, string];
    adapterDeviationReceipt: [string, string];
    submodelRoutingNote: [string, string];
  };
}

/**
 * Generates deterministic, case-reactive 4-domain reports from Step 1–3 context
 * with strict EN ([0]) and KO ([1]) language separation and role-specific clinical depth.
 */
export function buildDomainSpecializedReports(
  hybrid: HybridCalibrationState,
  liveOverrides?: {
    behavioralCoachEn?: string;
    behavioralCoachKo?: string;
    slpTeacherEn?: string;
    slpTeacherKo?: string;
    stairNextStepEn?: string;
    stairNextStepKo?: string;
    parentHomeEn?: string;
    parentHomeKo?: string;
    researcherCausalEn?: string;
    researcherCausalKo?: string;
  },
): DomainSpecializedReports {
  const packet = buildSanitizedContextPacket(hybrid);
  const profile = CASE_PROFILE_STORE[hybrid.activeCaseId] ?? CASE_PROFILE_STORE["EN-05"];
  const cs = profile.cumulativeStress;
  const carry = buildCarryOverSummary(hybrid, "en");
  const carryKo = buildCarryOverSummary(hybrid, "ko");
  const st5 = packet.afternoonVerification.fiveStageCaseTrajectory;
  const spec = CASE_TARGET_SPECS[hybrid.activeCaseId] ?? CASE_TARGET_SPECS["EN-05"];
  const activeStair =
    DEVELOPMENTAL_STAIRCASE.find((s) => s.id === hybrid.selectedStairId) ?? DEVELOPMENTAL_STAIRCASE[1];

  const parentLabelText: Record<string, [string, string]> = {
    pre_meltdown: ["Pre-Meltdown Autonomic Overload", "멜트다운 전조 감각·전환 과부하"],
    sensory_seeking: ["Sensory Seeking Play", "감각추구 행동"],
    stereotypy: ["Self-Regulatory Stereotypy", "상동행동 · 자기조절"],
    tantrum: ["Goal-Directed Tantrum", "목표 지향적 떼쓰기"],
  };
  const pLabel = parentLabelText[hybrid.parentLabel] ?? parentLabelText.pre_meltdown;
  const sleepEn =
    hybrid.modifiers.sleep === "under_6h"
      ? "fragmented sleep (<6h, -0.15z threshold shift)"
      : "rested sleep (8h homeostatic baseline)";
  const sleepKo =
    hybrid.modifiers.sleep === "under_6h"
      ? "6시간 미만 단절 수면(임계치 -0.15z 민감화)"
      : "8시간 정상 수면(항상성 안정 기저)";

  // 1) Behavioral Coaching Center Report
  const coachHeadline: [string, string] = [
    `Case ${hybrid.activeCaseId} · Cumulative Stress ${cs.score0to100}→${cs.postTurnScore0to100}/100 (${cs.tier.toUpperCase()}) & 4-Behavior Differential Coaching Plan`,
    `케이스 ${hybrid.activeCaseId} · 누적 스트레스 ${cs.score0to100}→${cs.postTurnScore0to100}/100 (${cs.tier === "critical" ? "고위험" : cs.tier === "caution" ? "주의" : "안정"}) 기반 4대 행동 분별 및 각성 완화 코칭 전략`,
  ];

  const defaultCoachDiffEn = `From Step 1–2 context (B₀ integral ∫${cs.netAccumulatedZMin} z·min, ΔT_cum ${cs.deltaThresholdCumZ.toFixed(2)}z, parent label: ${pLabel[0]}), the morning 11:05:40–11:06:00 KST snapshot showed steep palmar Watch EDA rate-of-change (+3.70 z, +3.1 z/min) coupled with physical stillness (-0.42 z motion). The standard +2.00 z cutoff missed this silent surge (+1.78 z), whereas the personalized adapter (EDA T_i = +${carry.edaThreshold.toFixed(2)} z, w_i = ${carry.edaWeight.toFixed(2)}x) captured it 30s early at +2.94 z—cleanly differentiating pre-meltdown autonomic overload from high-motion sensory seeking (+2.35 z motion, +0.48 z EDA), self-regulatory stereotypy (${cs.stereotypyLinearMultiplier} tonic rise), and goal-directed tantrums. Intervene before table transitions whenever 60s Watch EDA slope crosses +${carry.edaThreshold.toFixed(2)} z.`;
  const defaultCoachDiffKo = `Step 1~2 수집 맥락(개인 기저 B₀ 대비 미회복 적분 ∫${cs.netAccumulatedZMin} z·min, 누적 민감화 ΔT_cum ${cs.deltaThresholdCumZ.toFixed(2)}z, 부모 라벨: ${pLabel[1]})을 결합한 결과, 오전 11:05:40–11:06:00 KST 전환 스냅샷에서 신체 정지(움직임 -0.42 z) 속 손바닥 피부전도 변화율(+3.70 z, +3.1 z/min) 급등이 확인되었습니다. 표준 고정 모델(+1.78 z < +2.00 z)이 놓친 조용한 전조를 개인화 어댑터(보정 파라미터 EDA T_i = +${carry.edaThreshold.toFixed(2)} z, 가중치 w_i = ${carry.edaWeight.toFixed(2)}x → +2.94 z)로 30초 선행 포착하여, 활동량이 높은 감각추구(움직임 +2.35 z, EDA +0.48 z), 자기조절 상동행동(기저 불안 비례 ${cs.stereotypyLinearMultiplier}), 목표 지향적 떼쓰기와 명확히 분리했습니다. 교실 착석·정리 전환 지시 전 60초 손목 EDA 기울기가 +${carry.edaThreshold.toFixed(2)} z를 넘기 전에 선제 개입하세요.`;

  // 2) SLP & Classroom Teacher Report
  const slpHeadline: [string, string] = [
    `${profile.metadata.archetypeBadge[0]} · Refusal Cleared=${st5.refusalRuledOut ? "YES" : "NO (Overloaded Start)"} → ${activeStair.levelTag[0]}`,
    `${profile.metadata.archetypeBadge[1]} · 시작 전 거부 배제=${st5.refusalRuledOut ? "확인됨(안정 출발)" : "미배제(시작 전 과부하)"} → ${activeStair.levelTag[1]}`,
  ];

  const defaultSlpRefusalEn = st5.refusalRuledOut
    ? `Stage ① Pre-Prompt Watch EDA (+${st5.stage1PrePromptEdaZ.toFixed(2)} z) started safely BELOW the morning parent-calibrated threshold (T_eda = +${carry.edaThreshold.toFixed(2)} z, Verdict: REFUSAL_RULED_OUT) and Stage ② Alpha ERD (${st5.stage2AlphaErdZ.toFixed(2)} z) confirmed active auditory attention. The child was NOT refusing; the bottleneck emerged specifically on ${spec.targetEn}.`
    : `Stage ① Pre-Prompt Watch EDA (+${st5.stage1PrePromptEdaZ.toFixed(2)} z) was ALREADY ABOVE the morning parent-calibrated threshold (T_eda = +${carry.edaThreshold.toFixed(2)} z, Verdict: PRE_OVERLOAD_DETECTED) with Cumulative Stress at ${cs.score0to100}/100 before the prompt. This is pre-existing autonomic saturation on ${spec.targetEn}, not willful defiance.`;

  const defaultSlpRefusalKo = st5.refusalRuledOut
    ? `Stage ① 자극 제시 전 기저 손목 EDA(+${st5.stage1PrePromptEdaZ.toFixed(2)} z)가 오전 부모 보정 임계선(T_eda = +${carry.edaThreshold.toFixed(2)} z)보다 낮게 출발(판정: REFUSAL_RULED_OUT)했고, Stage ② 알파파 억제(${st5.stage2AlphaErdZ.toFixed(2)} z)로 교사 음성 청각 주의가 확증되었습니다. 즉 고의적 학습 거부가 아니라 ${spec.targetKo} 구간에서 발생한 순수 언어·조음 병목입니다.`
    : `Stage ① 자극 제시 전 기저 손목 EDA(+${st5.stage1PrePromptEdaZ.toFixed(2)} z)가 이미 오전 부모 보정 임계선(T_eda = +${carry.edaThreshold.toFixed(2)} z)을 초과(판정: PRE_OVERLOAD_DETECTED)했고 누적 스트레스가 ${cs.score0to100}/100에 달해 있었습니다. 이는 고의적 반항이 아니라 ${spec.targetKo} 진입 전 감각·자율신경 포화 상태입니다.`;

  const defaultSlpBottleneckEn = `In Case ${hybrid.activeCaseId}, Stage ③ (1.8s silence) Frontal Theta reached +${st5.stage3SilenceThetaZ.toFixed(2)} z, Stage ④ (utterance) Beta/Alpha reached +${st5.stage4UtteranceBetaAlphaZ.toFixed(2)} z (local palmar EDA peak +${spec.localEdaPeakZ.toFixed(2)} z on ${spec.phonemeEn}), and Stage ⑤ (+5s post-turn) Residual EDA remained at +${st5.stage5ResidualEdaZ.toFixed(2)} z (Cumulative Stress ${cs.score0to100}→${cs.postTurnScore0to100}/100). Syntax: ${profile.metadata.verifiedSyntaxStage[0]}. Phonology: ${profile.metadata.verifiedPhonologyStage[0]}.`;
  const defaultSlpBottleneckKo = `케이스 ${hybrid.activeCaseId}의 5단계 생체·음성 분석 결과, Stage ③(1.8초 침묵) 전두 세타 +${st5.stage3SilenceThetaZ.toFixed(2)} z, Stage ④(발화 구간) 베타/알파비 +${st5.stage4UtteranceBetaAlphaZ.toFixed(2)} z(${spec.phonemeKo} 구간 국소 EDA 피크 +${spec.localEdaPeakZ.toFixed(2)} z), Stage ⑤(발화 후 +5초) 잔류 EDA +${st5.stage5ResidualEdaZ.toFixed(2)} z(누적 스트레스 ${cs.score0to100}→${cs.postTurnScore0to100}/100)를 기록했습니다. 구문 판독: ${profile.metadata.verifiedSyntaxStage[1]}. 음운·조음 판독: ${profile.metadata.verifiedPhonologyStage[1]}.`;

  const defaultStairNextStepEn = `Prescribed Stepping Stone (${activeStair.levelTag[0]} · ${spec.cardsEn}): ${spec.scriptEn} Enforce a 5-second post-turn recovery wait until Watch EDA drops below +${carry.edaThreshold.toFixed(2)} z (expected residual: ${activeStair.expectedResidualLabel[0]}). ${spec.avoidEn}`;
  const defaultStairNextStepKo = `권장 발달 계단 (${activeStair.levelTag[1]} · ${spec.cardsKo}): ${spec.scriptKo} 각 단계 발화 후 반드시 5초간 회복 대기 시간을 두어 손목 잔류 EDA가 보정 임계선(+${carry.edaThreshold.toFixed(2)} z) 아래로 내려간 것을 확인하세요(예상 잔류 부하: ${activeStair.expectedResidualLabel[1]}). ${spec.avoidKo}`;

  // 3) Home & Parent Guide Report (100% free of neurophysiological jargon)
  const parentHeadline: [string, string] = [
    `Home–School Loop for ${profile.metadata.childAlias[0]} · ${sleepEn} & Evening Co-Regulation Guide`,
    `${profile.metadata.childAlias[1]} 가정–치료실 연계 가이드 · 당일 ${sleepKo} 영향 및 가정 내 대응 체크포인트`,
  ];

  const defaultParentImpactEn = `Because of today’s ${hybrid.modifiers.sleep === "under_6h" ? "shorter, broken sleep (under 6 hours)" : "steady 8-hour rest"} and ${hybrid.modifiers.noise === "noisy_transition" ? "busy transition noise" : "afternoon classroom fatigue"}, your child’s daily stress tank started higher at ${cs.score0to100}/100 (and reached ${cs.postTurnScore0to100}/100 after the lesson), making their comfort threshold more sensitive (T = +${carry.edaThreshold.toFixed(2)} z). Thanks to your morning observation (${pLabel[0]}), the teacher immediately knew your child was listening carefully and working hard on ${spec.cardsEn} rather than being stubborn or refusing.`;
  const defaultParentImpactKo = `오늘 아침 기록해 주신 ${hybrid.modifiers.sleep === "under_6h" ? "6시간 미만의 짧은 수면" : "8시간의 안정된 수면"}과 ${hybrid.modifiers.noise === "noisy_transition" ? "복도·교실 전환 소음" : "오후 피로감"}의 영향으로 아이의 하루 긴장 에너지가 수업 전 ${cs.score0to100}/100(수업 직후 ${cs.postTurnScore0to100}/100)까지 차올라 평소보다 작은 자극에도 쉽게 지칠 수 있는 상태(유효 임계선 T = +${carry.edaThreshold.toFixed(2)} z)였습니다. 부모님이 아침에 남겨 주신 관찰 기록(${pLabel[1]}) 덕분에 선생님이 아이의 멈칫거림을 '고집이나 반항'으로 오해하지 않고, ${spec.cardsKo}를 활용해 아이 속도에 맞춰 따뜻하게 도울 수 있었습니다.`;

  // 4) Clinical & Phenotype Research Report
  const researchHeadline: [string, string] = [
    `Multi-Paper Causal Synthesis (E01–E05) & Adapter Routing → ${carry.activeSubmodel.codeLabel[0]} (+ Candidate Phenotype-D)`,
    `다중 논문(E01–E05) 인과 합성 및 어댑터 라우팅 → ${carryKo.activeSubmodel.codeLabel[1]} (+ 신규 후보 표현형-D)`,
  ];

  const defaultResearchCausalEn = `Combining E01 (pre-onset HR +22% ~58s ahead, where RMSSD occasionally rose prior to behavioral bursts) and E03 (wrist EDA slope +3.70z / +3.1z/min, AUROC 0.80–0.84) with E04 (cortical task-load elevation) while holding 60s Polar H10 RMSSD (-7.50z) as E01/E05 Context-Only (w=${carry.rmssdWeight.toFixed(2)}x, solo alarm excluded due to ultra-short 60s window variance) lifted 75-episode 5-class Macro-F1 from 48.8% to 96.0% and separated all 10 EN/KO speech bottleneck cases (100.0%). In Case ${hybrid.activeCaseId}, the 5-stage signature (Stage ① Pre-Prompt EDA +${st5.stage1PrePromptEdaZ.toFixed(2)}z vs T=+${carry.edaThreshold.toFixed(2)}z → Stage ② Alpha ERD ${st5.stage2AlphaErdZ.toFixed(2)}z → Stage ③ Frontal Theta +${st5.stage3SilenceThetaZ.toFixed(2)}z → Stage ④ Beta/Alpha +${st5.stage4UtteranceBetaAlphaZ.toFixed(2)}z [local EDA +${spec.localEdaPeakZ.toFixed(2)}z] → Stage ⑤ Residual EDA +${st5.stage5ResidualEdaZ.toFixed(2)}z) supports Candidate Phenotype-D sub-cluster bifurcation under dual syntactic-phonological load.`;
  const defaultResearchCausalKo = `E01(행동 58초 전 심박 +22% 선행 상승 및 일부 에피소드에서 발현 직전 RMSSD가 역설적으로 상승한 반례)과 E05(60초 초단기 HRV 구간의 분산 한계)에 근거해 Polar H10 60초 RMSSD(-7.50z)의 단독 경보를 배제하고 보조 맥락(Context-Only, 가중치 w=${carry.rmssdWeight.toFixed(2)}x)으로 고정한 뒤, E03(손목 EDA 변화율 +3.70z / +3.1z/min, AUROC 0.80–0.84) 및 E04(대뇌 전두 세타·베타 과제 부하)를 결합한 결과 75개 에피소드 5대 행동 분류 Macro-F1이 48.8%에서 96.0%로 향상되었고 한·영 10종 음성 병목 케이스를 100.0%(10/10) 분리했습니다. 케이스 ${hybrid.activeCaseId}의 5단계 생체 시그니처(Stage ① 기저 EDA +${st5.stage1PrePromptEdaZ.toFixed(2)}z vs T=+${carry.edaThreshold.toFixed(2)}z → Stage ② 알파 ERD ${st5.stage2AlphaErdZ.toFixed(2)}z → Stage ③ 전두 세타 +${st5.stage3SilenceThetaZ.toFixed(2)}z → Stage ④ 베타/알파 +${st5.stage4UtteranceBetaAlphaZ.toFixed(2)}z [국소 EDA +${spec.localEdaPeakZ.toFixed(2)}z] → Stage ⑤ 잔류 EDA +${st5.stage5ResidualEdaZ.toFixed(2)}z)는 구문 작업기억과 조음 운동 부하가 비선형 중첩되는 신규 후보 표현형-D(Candidate Phenotype-D) 하위 군집 분리 가설을 뒷받침합니다.`;

  // Validate language purity and type safety (typeof === "string") of any live Gemini overrides
  const safeEn = (candidate: unknown, fallback: string) =>
    typeof candidate === "string" && candidate.trim().length > 25 && !/[가-힣]/.test(candidate)
      ? candidate.trim()
      : fallback;
  const safeKo = (candidate: unknown, fallback: string) =>
    typeof candidate === "string" &&
    candidate.trim().length > 25 &&
    /[가-힣]/.test(candidate) &&
    !/Pre-prompt baseline|Applying Stair|Under <6h fragmented|Combining E01|From Step 1|Stage ① Pre-Prompt|Today’s |Population Base Model|Recommended Stepping Stone/i.test(
      candidate,
    )
      ? candidate.trim()
      : fallback;
  const safeChecklist = (
    items: [[unknown, unknown], [unknown, unknown], [unknown, unknown]],
  ): [[string, string], [string, string], [string, string]] =>
    items.map(([enText, koText]) => [
      typeof enText === "string" ? enText.trim() : String(enText ?? ""),
      typeof koText === "string" ? koText.trim() : String(koText ?? ""),
    ]) as [[string, string], [string, string], [string, string]];

  return {
    behavioralCoach: {
      tabTitle: ["1. Behavioral Coaching Center", "1. 행동발달 코칭 센터용"],
      kicker: [
        "BEHAVIORAL COACHING CENTER · CUMULATIVE STRESS & 4-BEHAVIOR DIFFERENTIAL",
        "행동발달 코칭 센터용 · 누적 스트레스·변화율 스냅샷 기반 4대 행동 분별 및 각성 완화 전략",
      ],
      headline: coachHeadline,
      differentialAnalysis: [
        safeEn(liveOverrides?.behavioralCoachEn, defaultCoachDiffEn),
        safeKo(liveOverrides?.behavioralCoachKo, defaultCoachDiffKo),
      ],
      arousalCoachingStrategy: [
        cs.score0to100 >= 70
          ? `High Cumulative Stress (${cs.score0to100}→${cs.postTurnScore0to100}/100, meltdown risk ${cs.meltdownRiskMultiplier}): Pause multi-step transitions when 60s Watch EDA slope (+3.1 z/min) exceeds calibrated T_i = +${carry.edaThreshold.toFixed(2)} z (w_i = ${carry.edaWeight.toFixed(2)}x) with low motion (-0.42 z). Provide a 3-minute low-stimulation sensory break card until Watch EDA drops below +1.30 z.`
          : `Moderate/Stable Cumulative Stress (${cs.score0to100}→${cs.postTurnScore0to100}/100): Maintain visual transition timer and monitor 60s Watch EDA slope (+3.1 z/min snapshot benchmark) against calibrated T_i = +${carry.edaThreshold.toFixed(2)} z (w_i = ${carry.edaWeight.toFixed(2)}x).`,
        cs.score0to100 >= 70
          ? `고위험 누적 스트레스(${cs.score0to100}→${cs.postTurnScore0to100}/100, 멜트다운 위험 ${cs.meltdownRiskMultiplier}): 움직임 없이(-0.42 z) 60초 손목 EDA 기울기(+3.1 z/min)가 보정 임계선(T_i = +${carry.edaThreshold.toFixed(2)} z, 가중치 w_i = ${carry.edaWeight.toFixed(2)}x)을 넘을 때는 다단계 전환 지시를 즉시 멈추고, 3분간 조용한 감각 휴식 카드를 제시해 EDA가 +1.30 z 아래로 내려온 뒤 활동을 재개하세요.`
          : `안정/주의 누적 스트레스(${cs.score0to100}→${cs.postTurnScore0to100}/100): 시각적 전환 타이머를 유지하면서 60초 손목 EDA 변화율(+3.1 z/min 스냅샷 기준)이 보정 임계선(T_i = +${carry.edaThreshold.toFixed(2)} z, 가중치 w_i = ${carry.edaWeight.toFixed(2)}x) 아래에 머무는지 관찰하세요.`,
      ],
      actionChecklist: safeChecklist([
        [
          `1. Pre-Transition Gate: Check that Watch EDA slope is below +${carry.edaThreshold.toFixed(2)} z before introducing cleanup or table transitions.`,
          `1. 전환 전 각성 게이트 확인: 정리나 착석 전환 지시를 내리기 전에 손목 EDA 기울기가 보정 임계선(+${carry.edaThreshold.toFixed(2)} z) 아래인지 먼저 확인합니다.`,
        ],
        [
          `2. Differential Rule: High motion (+2.35 z) with stable EDA (+0.48 z) = Sensory Seeking (redirect to motor play); Low motion (-0.42 z) with steep EDA (+3.70 z, +3.1 z/min) = Pre-Meltdown Overload (reduce demands).`,
          `2. 4대 행동 분별 규칙: 높은 움직임(+2.35 z)+낮은 EDA(+0.48 z)는 감각추구 놀이로 유도하고, 정지 상태(-0.42 z)+급격한 EDA 상승(+3.70 z, +3.1 z/min)은 멜트다운 전조이므로 즉시 요구 수준을 낮춥니다.`,
        ],
        [
          `3. H10 HRV Context Rule: Treat 60s RMSSD drops (-7.5 z to -10.0 z) as supportive autonomic context (◇ w=${carry.rmssdWeight.toFixed(2)}x) rather than a solo alarm.`,
          `3. H10 심박변이도 맥락 활용: 60초 RMSSD 급락(-7.5 z ~ -10.0 z)은 단독 경보가 아닌 교감신경 과부하 보조 맥락(◇ 가중치 ${carry.rmssdWeight.toFixed(2)}x)으로 결합해 판독합니다.`,
        ],
      ]),
    },
    slpTeacher: {
      tabTitle: ["2. SLP & Classroom Teacher", "2. 언어치료 · 학습 교사용"],
      kicker: [
        "SLP & CLASSROOM TEACHER · BOTTLENECK BREAKDOWN & STAIR i+1 LESSON GUIDE",
        "언어치료 · 학습 교사용 · 보정 임계선 기반 거부 배제 근거, 구문/어휘/조음 병목 분석 및 Stair i+1 수업 가이드",
      ],
      headline: slpHeadline,
      refusalExclusionProof: [
        safeEn(liveOverrides?.slpTeacherEn, defaultSlpRefusalEn),
        safeKo(liveOverrides?.slpTeacherKo, defaultSlpRefusalKo),
      ],
      bottleneckBreakdown: [defaultSlpBottleneckEn, defaultSlpBottleneckKo],
      stairNextStepGuide: [
        safeEn(liveOverrides?.stairNextStepEn, defaultStairNextStepEn),
        safeKo(liveOverrides?.stairNextStepKo, defaultStairNextStepKo),
      ],
      actionChecklist: safeChecklist([
        [
          `1. Verbatim Classroom Script (${activeStair.levelTag[0]} · ${spec.cardsEn}): ${spec.scriptEn}`,
          `1. 내일 수업 즉시 실행 대사 (${activeStair.levelTag[1]} · ${spec.cardsKo}): ${spec.scriptKo}`,
        ],
        [
          `2. Target Phoneme & Pitfall Guard: ${spec.avoidEn}`,
          `2. 목표 음소·어휘 분리 및 역효과 방지: ${spec.avoidKo}`,
        ],
        [
          `3. +5s Residual Recovery Check: Wait 5 seconds after each turn until Watch EDA drops below +${carry.edaThreshold.toFixed(2)} z before giving the next prompt.`,
          `3. 발화 후 +5초 잔류 회복 확인: 한 단계 수행 후 5초간 잔류 EDA가 +${carry.edaThreshold.toFixed(2)} z 아래로 내려가는 것을 확인한 뒤 다음 지시를 제시하세요.`,
        ],
      ]),
    },
    parentHome: {
      tabTitle: ["3. Home & Parent Guide", "3. 가정 · 부모 연계용"],
      kicker: [
        "HOME & PARENT GUIDE · SLEEP/CONDITION IMPACT & TOMORROW’S LABELING CHECKPOINTS",
        "가정 · 부모 연계용 · 당일 수면·전환 컨디션 영향 설명, 가정 내 대응법 및 다음 날 라벨링 체크포인트",
      ],
      headline: parentHeadline,
      sleepAndConditionImpact: [
        cleanParentCaregiverText(liveOverrides?.parentHomeEn, defaultParentImpactEn, "en"),
        cleanParentCaregiverText(liveOverrides?.parentHomeKo, defaultParentImpactKo, "ko"),
      ],
      homeResponseGuide: [
        cs.postTurnScore0to100 >= 70
          ? `After school today, your child’s energy tank is working hard (${cs.postTurnScore0to100}/100). Tonight at home, show one picture or object cue at a time (${spec.cardsEn}), say one short sentence such as "First let's put the red block in the box," and pause 5 calm seconds before asking the next step.`
          : `After school today, your child’s daily stress level settled well (${cs.postTurnScore0to100}/100). Tonight at home, enjoy relaxed single-word naming play with ${spec.cardsEn}, pausing 5 calm seconds between turns and praising every try without rushing pronunciation.`,
        cs.postTurnScore0to100 >= 70
          ? `하원 시점 아이의 하루 피로·긴장 부하가 ${cs.postTurnScore0to100}/100로 높게 남아 있습니다. 오늘 저녁 가정에서는 정리나 식사 전환 시 두 가지 지시를 한꺼번에 말하지 말고, ${spec.cardsKo}처럼 시각 단서를 한 번에 한 장씩 보여주며 5초간 여유 있게 기다려 주세요.`
          : `하원 시점 아이의 하루 긴장도가 ${cs.postTurnScore0to100}/100로 편안하게 회복되었습니다. 오늘 저녁에는 ${spec.cardsKo}를 활용해 급하게 발음을 교정하기보다 5초씩 여유를 두고 즐거운 단일 단어 놀이로 성공 경험을 칭찬해 주세요.`,
      ],
      tomorrowLabelingChecklist: safeChecklist([
        [
          "1. Overnight Sleep Log: Record if sleep was under 6h or had night awakenings so tomorrow’s morning comfort threshold (-0.15 z) adjusts automatically.",
          "1. 야간 수면 컨디션 체크: 수면 시간이 6시간 미만이거나 새벽 각성이 있었는지 등원 전 선택해 주시면 오전 임계치(-0.15 z 민감화)가 자동 반영됩니다.",
        ],
        [
          "2. Morning Transition Observation: When presenting the cleanup basket, note whether your child freezes quietly with tense hands (Pre-Meltdown) or moves around actively (Sensory Seeking).",
          "2. 오전 정리 전환 관찰: 정리 바구니를 놓았을 때 아이가 움직임 없이 조용히 굳으며 긴장하는지(멜트다운 전조), 활발히 몸을 움직이는지(감각추구) 라벨링해 주세요.",
        ],
        [
          "3. Arrival Energy & Privacy Assurance: Check morning fatigue/noise level; your free-text notes stay strictly on your phone and only safe condition tags share with the teacher.",
          "3. 등원 피로도 체크 및 프라이버시 보호: 아침 피로·주변 소음 여부만 버튼으로 선택해 주세요. 자유 메모는 기기 안에서만 보호되며 외부로 전송되지 않습니다.",
        ],
      ]),
    },
    clinicalResearcher: {
      tabTitle: ["4. Clinical & AI Research", "4. 발달·AI 연구단용"],
      kicker: [
        "CLINICAL & PHENOTYPE RESEARCH · E01–E05 CAUSAL SYNTHESIS & SUBMODEL ROUTING",
        "발달·AI 연구단용 · E01–E05 인과 합성, 표준 대비 어댑터 편차, 서브모델 라우팅 및 신규 표현형 가설",
      ],
      headline: researchHeadline,
      multiPaperCausalSynthesis: [
        safeEn(liveOverrides?.researcherCausalEn, defaultResearchCausalEn),
        safeKo(liveOverrides?.researcherCausalKo, defaultResearchCausalKo),
      ],
      adapterDeviationReceipt: [
        `Population Base Model (+2.00 z fixed, w=1.00x) scored +${packet.morningCalibration.morningMissedSnapshot.populationCompositeZ.toFixed(2)} z on the 11:05:40 silent pre-overload window (False Negative). The Morning Personalized Adapter (EDA ΔT=-0.40z → T=+${carry.edaThreshold.toFixed(2)}z, Δw=+0.45 → w=${carry.edaWeight.toFixed(2)}x, ΔT_cum=${cs.deltaThresholdCumZ.toFixed(2)}z) shifted the composite score to +${packet.morningCalibration.morningMissedSnapshot.calibratedCompositeZ.toFixed(2)} z (+1.16 z gain), reducing quiet pre-meltdown False Negatives from 100.0% (9/9) to 11.1% (1/9).`,
        `표준 집단 베이스 모델(+2.00 z 고정, 가중치 1.00x)은 11:05:40 무동작 전조 구간에서 복합 점수 +${packet.morningCalibration.morningMissedSnapshot.populationCompositeZ.toFixed(2)} z에 머물러 미탐(False Negative)했습니다. 반면 오전 개인화 어댑터(EDA ΔT=-0.40z → T=+${carry.edaThreshold.toFixed(2)}z, Δw=+0.45 → w=${carry.edaWeight.toFixed(2)}x, 누적 민감화 ΔT_cum=${cs.deltaThresholdCumZ.toFixed(2)}z)는 복합 점수를 +${packet.morningCalibration.morningMissedSnapshot.calibratedCompositeZ.toFixed(2)} z(+1.16 z 상승)로 변환하여 고누적 스트레스 조용한 전조 미탐률을 100.0%(9/9)에서 11.1%(1/9)로 낮췄습니다.`,
      ],
      submodelRoutingNote: [
        `Routed to ${carry.activeSubmodel.codeLabel[0]} (${carry.activeSubmodel.matchPct}% fit) with Candidate Phenotype-D expansion for dual 2-clause working-memory Theta (+${st5.stage3SilenceThetaZ.toFixed(2)}z) + coda motor Beta/Alpha (+${st5.stage4UtteranceBetaAlphaZ.toFixed(2)}z) accumulation.`,
        `${carryKo.activeSubmodel.codeLabel[1]}(부합도 ${carry.activeSubmodel.matchPct}%)로 라우팅되었으며, 2절 구문 작업기억 세타(+${st5.stage3SilenceThetaZ.toFixed(2)}z)와 어말 조음 베타/알파(+${st5.stage4UtteranceBetaAlphaZ.toFixed(2)}z)가 중첩되는 신규 후보 표현형-D(Candidate Phenotype-D) 확장 근거가 결합되었습니다.`,
      ],
    },
  };
}

export interface HybridLiveReportResult {
  generatedAt: string;
  calibrationSignature: string;
  onDeviceSource: "on_device" | "on_device_fallback";
  cloudSource: "in_cloud" | "hybrid_local_router";
  stage1SdkMode: string;
  stage2SdkMode: string;
  stage1SdkModeLabel: [string, string];
  stage2SdkModeLabel: [string, string];
  routerEngine: string;
  remoteConfig: RemoteConfigRuntimeState;
  firestoreSync: FirestoreSnapshotSyncState;
  appCheckDiag: AppCheckDiagnosticState;
  contextPacket: SanitizedContextPacket;
  onDeviceGateNote: [string, string];
  routedArchetype: string;
  routedArchetypeLabel: [string, string];
  candidatePhenotypeD: {
    code: string;
    confidencePct: number;
    title: [string, string];
    rationale: [string, string];
    routingCriterion: [string, string];
  };
  domainReports: DomainSpecializedReports;
  educatorSummary: {
    headline: [string, string];
    whyNotRefusal: [string, string];
    stairPrescription: [string, string];
  };
  researcherSummary: {
    causalSynthesis: [string, string];
    cohortExpansionNote: [string, string];
  };
}

/**
 * Phase 4 Hybrid Execution Pipeline:
 * 1) Verifies App Check token first (ensureAppCheck() -> getAI())
 * 2) Stage 1 Brief via getGenerativeModel(ai, { mode: InferenceMode.PREFER_ON_DEVICE, inCloudParams: { model: 'gemini-3.5-flash-lite' } })
 *    with compact ~380-token `verifiedClinicalFacts` injection and deterministic sign/refusal validator (`validateStage1NanoDigest`)
 * 3) Stage 2 4-Domain Report via getGenerativeModel(ai, { mode: InferenceMode.ONLY_IN_CLOUD }) receiving Stage 1 `stage1Digest`
 *    and role-specific clinical/classroom/caregiver/research constraints
 */
export async function runHybridLiveReport(
  hybrid: HybridCalibrationState,
  locale: Locale,
): Promise<HybridLiveReportResult> {
  const carry = buildCarryOverSummary(hybrid, locale);
  const submodels = evaluateSubmodelRouting(hybrid);
  const activeSub = submodels.find((s) => s.active) ?? submodels[0];
  const trial = CORPUS_TRIALS.find((t) => t.id === hybrid.activeTrialId) ?? CORPUS_TRIALS[1];
  const stamp = nowKstStamp();
  const rcState = getRemoteConfigState();
  const verifiedClinicalFacts = buildVerifiedClinicalFacts(hybrid);
  const deterministicDigestEn = buildDeterministicStage1Digest(verifiedClinicalFacts);
  const spec = CASE_TARGET_SPECS[hybrid.activeCaseId] ?? CASE_TARGET_SPECS["EN-05"];

  let onDeviceSource: "on_device" | "on_device_fallback" = "on_device_fallback";
  let stage1SdkMode = "PREFER_ON_DEVICE → on_device_local_guard";
  let stage1SdkModeLabel: [string, string] = [
    "On-Device Privacy Gate (Local Deterministic Guard)",
    "온디바이스 보호 게이트 (기기 내장 보호 엔진)",
  ];
  let stage1Digest = deterministicDigestEn;
  let stage1ValidatorStatus = "DETERMINISTIC_FACT_SHEET_ACTIVE";
  let onDeviceCustomEn: string | null = null;

  const appCheckDiag = await verifyAppCheckConnection();

  // Stage 1: Official Firebase AI Logic Hybrid SDK (`InferenceMode.PREFER_ON_DEVICE`)
  // Feeds compact 350-450 token `verifiedClinicalFacts` block and validates Nano output against sign/refusal flips
  try {
    const modelApi = (globalThis as unknown as { LanguageModel?: { availability?: (o: unknown) => Promise<string> } })
      .LanguageModel;
    const nanoAvail = modelApi?.availability ? await modelApi.availability(textOptions) : "unavailable";
    if (WEB_CONFIG && nanoAvail === "available") {
      const preferOnDeviceModel = getGenerativeModel(getSharedAI(), {
        mode: InferenceMode.PREFER_ON_DEVICE,
        model: rcState.geminiCloudModel,
        inCloudParams: { model: rcState.geminiCloudModel },
        onDeviceParams: {
          createOptions: textOptions,
        },
      });
      const stage1Prompt = [
        "You are the SynapBridge Life Stage 1 On-Device Clinical Fact Gate (Gemini Nano).",
        "Summarize the pre-verified clinical facts below in exactly 2 concise English sentences (zero Korean characters).",
        `Sentence 1 MUST state Case ${verifiedClinicalFacts.caseId} Verdict=${verifiedClinicalFacts.refusalAndAttentionCheck.verdict} (${verifiedClinicalFacts.refusalAndAttentionCheck.comparisonFact}) and ${verifiedClinicalFacts.refusalAndAttentionCheck.auditoryAttentionFact}.`,
        `Sentence 2 MUST cite ${verifiedClinicalFacts.isolatedBottleneck.stage3Verdict}, Stage 4 (${verifiedClinicalFacts.isolatedBottleneck.stage4TargetPhonemeAndLexicalSpec}, Beta/Alpha +${verifiedClinicalFacts.isolatedBottleneck.stage4ArticulationBetaAlphaZ.toFixed(2)}z), CumStress ${verifiedClinicalFacts.isolatedBottleneck.cumulativeStressPreToPost}, and ${verifiedClinicalFacts.prescribedStair.levelTag} (${verifiedClinicalFacts.prescribedStair.recoveryWaitRule}).`,
        "VerifiedClinicalFacts JSON: " + JSON.stringify(verifiedClinicalFacts),
      ].join("\n");
      const { response } = await preferOnDeviceModel.generateContent(stage1Prompt);
      const txt = typeof response.text === "function" ? response.text().trim() : "";
      if (response.inferenceSource === InferenceSource.ON_DEVICE && txt) {
        onDeviceSource = "on_device";
        stage1SdkMode = "PREFER_ON_DEVICE → on_device (Chrome Gemini Nano)";
        stage1SdkModeLabel = [
          "On-Device Privacy Gate (Chrome Gemini Nano)",
          "온디바이스 보호 게이트 (Chrome Gemini Nano 실행)",
        ];
        const validation = validateStage1NanoDigest(txt, verifiedClinicalFacts);
        stage1Digest = validation.valid ? validation.sanitizedText : deterministicDigestEn;
        stage1ValidatorStatus = validation.valid
          ? "NANO_OUTPUT_VERIFIED"
          : `NANO_CORRECTED_BY_FACT_GUARD (${validation.reason})`;
        onDeviceCustomEn = stage1Digest;
      } else if (response.inferenceSource === InferenceSource.IN_CLOUD && txt) {
        onDeviceSource = "on_device_fallback";
        stage1SdkMode = `PREFER_ON_DEVICE → in_cloud (${rcState.geminiCloudModel})`;
        stage1SdkModeLabel = [
          `On-Device Privacy Gate (Cloud Gemini ${rcState.geminiCloudModel})`,
          `온디바이스 보호 게이트 (클라우드 Gemini ${rcState.geminiCloudModel})`,
        ];
        const validation = validateStage1NanoDigest(txt, verifiedClinicalFacts);
        stage1Digest = validation.valid ? validation.sanitizedText : deterministicDigestEn;
        stage1ValidatorStatus = validation.valid
          ? "STAGE1_CLOUD_FALLBACK_VERIFIED"
          : `STAGE1_CORRECTED_BY_FACT_GUARD (${validation.reason})`;
      }
    }
  } catch {
    onDeviceSource = "on_device_fallback";
    stage1Digest = deterministicDigestEn;
    stage1ValidatorStatus = "DETERMINISTIC_FACT_SHEET_ACTIVE";
  }

  let cloudSource: "in_cloud" | "hybrid_local_router" = "hybrid_local_router";
  let routerEngine = "hybrid_local_router";
  let stage2SdkMode = "ONLY_IN_CLOUD → hybrid_local_router";
  let stage2SdkModeLabel: [string, string] = [
    "Offline Default Template (Local Clinical Router)",
    "오프라인 기본 템플릿 (기기 내장 임상 라우터)",
  ];
  let liveOverrides:
    | {
        routedSubmodel?: string;
        behavioralCoachEn?: string;
        behavioralCoachKo?: string;
        slpTeacherEn?: string;
        slpTeacherKo?: string;
        stairNextStepEn?: string;
        stairNextStepKo?: string;
        parentHomeEn?: string;
        parentHomeKo?: string;
        researcherCausalEn?: string;
        researcherCausalKo?: string;
      }
    | undefined;

  const basePacket = buildSanitizedContextPacket(hybrid, {
    stage1SdkMode,
    stage2SdkMode,
    onDeviceSource,
    routerEngine,
    remoteConfig: rcState,
    stage1Digest,
    stage1ValidatorStatus,
  });

  // Stage 2: Cloud Gemini Structured 4-Domain Report (`InferenceMode.ONLY_IN_CLOUD`)
  if (!isOfflineFileProtocol() && WEB_CONFIG && navigator.onLine && appCheckDiag.status === "connected") {
    try {
      const schema = {
        type: "object",
        properties: {
          routedSubmodel: {
            type: "string",
            format: "enum",
            enum: [
              "Phenotype-A · Autonomic-Transition",
              "Phenotype-B · Linguistic-WorkingMemory",
              "Phenotype-C · Kinetic-ArtifactFilter",
              "Candidate Phenotype-D · Syntax-Phonology Dual Load",
            ],
          },
          behavioralCoachEn: {
            type: "string",
            description:
              "100% English behavioral coaching analysis (2-3 dense clinical sentences, ZERO Hangul). MUST cite: (1) morning 11:05:40-11:06:00 KST snapshot rate-of-change (+3.70z EDA, +3.1z/min with -0.42z stillness) and B0 integral/Cumulative Stress, (2) 4-behavior differential contrast vs sensory seeking (+2.35z motion, +0.48z EDA), self-regulatory stereotypy, and goal-directed tantrum, and (3) personalized adapter parameters (T_eda, w_eda) capturing +2.94z vs population +1.78z<+2.00z miss with pre-transition intervention timing.",
          },
          behavioralCoachKo: {
            type: "string",
            description:
              "반드시 100% 자연스러운 한국어 문장(2~3문장, 영어 문장 혼입 절대 금지)으로 작성한 행동발달 코칭 분석. 필수 포함: (1) 오전 11:05:40-11:06:00 KST 변화율 스냅샷(정지 -0.42z 속 손목 EDA +3.70z, +3.1z/min 급등) 및 누적 스트레스 수치, (2) 무동작 자율신경 과부하 vs 감각추구(+2.35z 움직임, +0.48z EDA)/상동행동/떼쓰기 4대 행동 분별 수치, (3) 어댑터 보정 파라미터(T_i, w_i)를 통한 30초 선행 포착(+1.78z 미탐 → +2.94z) 및 전환 전 개입 타이밍.",
          },
          slpTeacherEn: {
            type: "string",
            description:
              "100% English SLP & classroom teacher refusal-exclusion and 5-stage bottleneck analysis (2-3 sentences, ZERO Hangul). MUST cite Stage 1 Pre-Prompt EDA vs calibrated T_eda (explicit REFUSAL_RULED_OUT or PRE_OVERLOAD_DETECTED verdict), Stage 2 Alpha ERD listening confirmation, Stage 3 Frontal Theta z, Stage 4 Beta/Alpha & local EDA z, Stage 5 residual EDA z, and the case's exact target words and phoneme/coda.",
          },
          slpTeacherKo: {
            type: "string",
            description:
              "반드시 100% 자연스러운 한국어 문장(2~3문장, 영어 문장 혼입 금지)으로 작성한 언어치료·교사용 시작 전 거부 배제 확증 및 5단계 병목 분석. 필수 포함: Stage ① 기저 EDA 대 보정 임계선 비교 판정(REFUSAL_RULED_OUT 또는 PRE_OVERLOAD_DETECTED), Stage ② 알파파 억제 청각 주의 확인, Stage ③ 전두 세타, Stage ④ 베타/알파 및 국소 EDA, Stage ⑤ 잔류 EDA 수치와 해당 케이스의 실제 목표 어휘·음소 병목.",
          },
          stairNextStepEn: {
            type: "string",
            description:
              "100% English Stair i+1 classroom prescription (2-3 sentences, ZERO Hangul). Forbid generic advice: MUST include the case's exact visual cards (e.g., [Box]/[Shelf], [Rabbit], [Playground], [Break Card]), target phoneme/coda isolation (/lf/, /r/, batchim N, liquid L), a verbatim step-by-step teacher script inside quotes (\"...\"), the mandatory 5-second post-turn recovery wait (EDA < T_eda), and the counter-productive prompt to avoid.",
          },
          stairNextStepKo: {
            type: "string",
            description:
              "반드시 100% 자연스러운 한국어 문장(2~3문장, 영어 문장 혼입 금지)으로 작성한 발달 계단 Stair i+1 실전 수업 처방. 추상적 조언 금지: 해당 케이스의 실제 시각 카드([상자]/[선반], [놀이터], [휴식 카드] 등)와 목표 음소(/lf/, /r/, 종성 받침 ㄴ, 초성·연음 ㄹ 등), 교사가 교실에서 즉시 읽을 수 있는 큰따옴표 대사(\"...\"), 발화 후 5초 회복 대기 규칙(EDA < T_eda), 피해야 할 역효과 지시를 구체적으로 명시.",
          },
          parentHomeEn: {
            type: "string",
            description:
              "100% English warm caregiver guide (3-4 sentences, ZERO Hangul). STRICTLY FORBID neurophysiological jargon ('Theta', 'Theta ERS', 'Alpha ERD', 'RMSSD', 'Beta/Alpha', 'EEG'). Explain in warm, everyday parent language: (1) how today's sleep/fatigue/noise affected the child's daily energy tank and why the parent's morning note helped the teacher avoid misreading effort as misbehavior, (2) tonight's 1-step visual card & 5-second calm pause interaction tip at home, and (3) tomorrow morning's 3 observation checkpoints (sleep hours, cleanup stillness vs active movement, arrival energy).",
          },
          parentHomeKo: {
            type: "string",
            description:
              "반드시 100% 자연스러운 한국어 문장(3~4문장, 영어 문장 혼입 금지)으로 작성한 가정·부모 연계 가이드. 주의: 'Theta ERS', 'Alpha ERD', 'RMSSD', '세타', '알파파', '베타/알파' 같은 신경생리 전문 용어 사용을 절대 금지합니다. 따뜻하고 이해하기 쉬운 일상 언어로 (1) 당일 수면·피로·소음이 아이의 하루 긴장 에너지에 미친 영향과 부모의 아침 기록이 교실의 오해를 막아준 점, (2) 오늘 저녁 가정에서 시각 카드 한 장씩과 5초 기다림으로 상호작용하는 팁, (3) 내일 아침 등원 전 관찰 포인트 3가지(야간 수면 시간, 정리 전환 시 조용한 굳음 vs 활발한 움직임, 등원 컨디션)를 안내하세요.",
          },
          researcherCausalEn: {
            type: "string",
            description:
              "100% English rigorous academic causal synthesis (3 sentences, ZERO Hangul). MUST cite: (1) E01/E05 literature counter-example explaining why 60s Polar H10 RMSSD (-7.50z) is held as Context-Only (w=0.65x, solo alarm excluded) while fusing E03 wrist EDA slope (+3.70z, +3.1z/min) and E04 cortical load (Macro-F1 48.8% -> 96.0%, 10/10 speech cases), (2) the active case's 5-stage biometric z-vector signature, and (3) the Candidate Phenotype-D sub-cluster bifurcation hypothesis.",
          },
          researcherCausalKo: {
            type: "string",
            description:
              "반드시 100% 자연스러운 한국어 학술 문장(3문장, 영어 문장 혼입 금지)으로 작성한 발달·AI 연구단 인과 합성 분석. 필수 포함: (1) E01/E05 논문 반례(행동 직전 RMSSD 역설적 상승 및 60초 초단기 HRV 분산 한계)에 따른 H10 RMSSD(-7.50z) 단독 경보 배제 및 Context-Only(w=0.65x) 고정 근거와 E03·E04 결합 성과(Macro-F1 48.8%→96.0%, 음성 10/10 분리), (2) 현재 케이스의 5단계 생체 시그니처 수치, (3) 구문 작업기억과 어말 조음 부하가 비선형 중첩되는 Candidate Phenotype-D 하위 군집 분리 가설.",
          },
        },
        required: [
          "routedSubmodel",
          "behavioralCoachEn",
          "behavioralCoachKo",
          "slpTeacherEn",
          "slpTeacherKo",
          "stairNextStepEn",
          "stairNextStepKo",
          "parentHomeEn",
          "parentHomeKo",
          "researcherCausalEn",
          "researcherCausalKo",
        ],
      };

      const cloudModel = getGenerativeModel(getSharedAI(), {
        mode: InferenceMode.ONLY_IN_CLOUD,
        inCloudParams: {
          model: rcState.geminiCloudModel,
          generationConfig: {
            temperature: 0,
            responseMimeType: "application/json",
            responseSchema: schema as never,
          },
        },
      });

      const prompt = [
        "You are the SynapBridge Life 4-Domain Hybrid AI Clinical & Educational Decision Router (Stage 2 Cloud Gemini).",
        "Synthesize the Stage 1 On-Device Validated Clinical Digest and the pre-verified facts below into 4 domain-specialized reports.",
        "STRICT LANGUAGE PURITY RULE:",
        "- Every *En field MUST be 100% natural English (ZERO Korean/Hangul characters).",
        "- Every *Ko field MUST be 100% natural Korean (한국어 문장으로만 작성하고 영어 문장을 절대 섞지 마세요).",
        "MANDATORY DOMAIN CONSTRAINTS (NO GENERIC AI CLICHES):",
        `1. Behavioral Coach (behavioralCoachEn/Ko): Cite morning 11:05:40-11:06:00 KST Watch EDA slope +3.70z (+3.1z/min) with -0.42z stillness, 4-behavior differential metrics (vs sensory seeking +2.35z motion/+0.48z EDA, self-regulatory stereotypy, tantrum), personalized adapter parameters (EDA T_i=+${basePacket.morningCalibration.edaThresholdZ}z, w_i=${basePacket.morningCalibration.edaWeight}x capturing +2.94z vs base +1.78z<+2.00z miss), and pre-transition intervention timing.`,
        `2. SLP & Classroom Teacher (slpTeacherEn/Ko & stairNextStepEn/Ko): Cite Stage 1 Verdict=${verifiedClinicalFacts.refusalAndAttentionCheck.verdict} (${verifiedClinicalFacts.refusalAndAttentionCheck.comparisonFact}), Stage 2 Alpha ERD (${verifiedClinicalFacts.refusalAndAttentionCheck.stage2AlphaErdZ}z), Stage 3 Theta (+${verifiedClinicalFacts.isolatedBottleneck.stage3SyntaxWorkingMemoryThetaZ}z), Stage 4 Beta/Alpha (+${verifiedClinicalFacts.isolatedBottleneck.stage4ArticulationBetaAlphaZ}z, local EDA +${spec.localEdaPeakZ}z), and Stage 5 residual EDA (+${verifiedClinicalFacts.isolatedBottleneck.stage5PostUtteranceResidualEdaZ}z). In stairNextStepEn/Ko, MUST include exact cards (EN: ${spec.cardsEn} / KO: ${spec.cardsKo}), target phoneme (EN: ${spec.phonemeEn} / KO: ${spec.phonemeKo}), verbatim teacher script in quotes (EN: ${spec.scriptEn} / KO: ${spec.scriptKo}), 5-second post-turn recovery wait (EDA < +${basePacket.morningCalibration.edaThresholdZ}z), and pitfall to avoid (EN: ${spec.avoidEn} / KO: ${spec.avoidKo}).`,
        "3. Home & Parent Guide (parentHomeEn/Ko): STRICTLY FORBID neurophysiological jargon (NEVER write 'Theta', 'Theta ERS', 'Alpha ERD', 'RMSSD', 'Beta/Alpha', 'EEG', '세타', '알파파', '베타/알파', 'RMSSD'). Use warm, everyday caregiver language covering today's sleep/condition impact on the child's energy tank, tonight's 1-step visual card + 5-second pause tip at home, and tomorrow morning's 3 observation checkpoints.",
        `4. Clinical & AI Research (researcherCausalEn/Ko): Cite E01/E05 counter-example holding 60s H10 RMSSD (-7.50z) as Context-Only (w=${basePacket.morningCalibration.rmssdWeight}x) alongside E03/E04 (Macro-F1 48.8%->96.0%, 10/10 speech cases), the 5-stage case biometric z-vector signature, and the Candidate Phenotype-D dual-load sub-cluster hypothesis.`,
        `Stage 1 On-Device Digest (${stage1ValidatorStatus}): ${stage1Digest}`,
        "VerifiedClinicalFacts: " + JSON.stringify(verifiedClinicalFacts),
      ].join("\n");

      const { response } = await cloudModel.generateContent(prompt);
      if (response.inferenceSource === InferenceSource.IN_CLOUD) {
        const parsed = JSON.parse(response.text());
        if (parsed && typeof parsed.slpTeacherEn === "string") {
          cloudSource = "in_cloud";
          routerEngine = `in_cloud · ${rcState.geminiCloudModel}`;
          stage2SdkMode = `ONLY_IN_CLOUD → in_cloud · ${rcState.geminiCloudModel}`;
          stage2SdkModeLabel = [
            `Cloud AI Report (${rcState.geminiCloudModel})`,
            `클라우드 AI 리포트 (${rcState.geminiCloudModel} 실호출 완료)`,
          ];
          liveOverrides = parsed;
        }
      }
    } catch {
      cloudSource = "hybrid_local_router";
      routerEngine = "hybrid_local_router";
    }
  }

  const firestoreSync = await archiveCoachingSnapshotToFirestore(hybrid);
  const contextPacket = buildSanitizedContextPacket(hybrid, {
    stage1SdkMode,
    stage2SdkMode,
    onDeviceSource,
    routerEngine,
    firestoreSync,
    remoteConfig: rcState,
    stage1Digest,
    stage1ValidatorStatus,
  });

  const domainReports = buildDomainSpecializedReports(hybrid, liveOverrides);

  const phenoDScore = Math.min(
    94,
    Math.round(
      68 +
        (hybrid.modifiers.sleep === "under_6h" ? 10 : 0) +
        (hybrid.modifiers.fatigue === "afternoon_fatigue" ? 9 : 0) +
        (carry.edaWeight >= 1.3 ? 7 : 0),
    ),
  );

  const routedArchetype = liveOverrides?.routedSubmodel
    ? `${liveOverrides.routedSubmodel} (${activeSub.matchPct}% fit)`
    : `${activeSub.code} (${activeSub.matchPct}% fit)`;

  const routedArchetypeLabel: [string, string] = [
    routedArchetype,
    `${activeSub.codeLabel[1]} (부합도 ${activeSub.matchPct}%)`,
  ];

  const sleepTextEn =
    hybrid.modifiers.sleep === "under_6h" ? "<6h fragmented sleep (-0.15z threshold shift)" : "normal 8h sleep";
  const sleepTextKo =
    hybrid.modifiers.sleep === "under_6h"
      ? "6시간 미만 수면 부족(임계치 -0.15z 민감화 반영)"
      : "평소 8시간 정상 수면";

  return {
    generatedAt: `${stamp} KST`,
    calibrationSignature: carry.calibrationSignature,
    onDeviceSource,
    cloudSource,
    stage1SdkMode,
    stage2SdkMode,
    stage1SdkModeLabel,
    stage2SdkModeLabel,
    routerEngine,
    remoteConfig: rcState,
    firestoreSync,
    appCheckDiag,
    contextPacket,
    onDeviceGateNote: [
      onDeviceCustomEn ??
        `Stage 1 (${stage1SdkModeLabel[0]}) & Stage 2 (${stage2SdkModeLabel[0]}): ${stage1Digest}`,
      `1단계(${stage1SdkModeLabel[1]} · 검증=${stage1ValidatorStatus}) & 2단계(${stage2SdkModeLabel[1]}): 1Hz 원시 생체신호·음성 WAV·자유 메모는 기기 내부에서 비식별 차단되고, 확정 임상 팩트 블록(케이스 ${hybrid.activeCaseId}, 판정 ${verifiedClinicalFacts.refusalAndAttentionCheck.verdict}, 보정 임계치 EDA T = +${carry.edaThreshold.toFixed(2)} z, 가중치 w = ${carry.edaWeight.toFixed(2)}x)만 4대 분야별 리포트로 전달되었습니다.`,
    ],
    routedArchetype,
    routedArchetypeLabel,
    candidatePhenotypeD: {
      code: "Candidate Phenotype-D · Syntax-Phonology Dual Cumulative Load",
      confidencePct: phenoDScore,
      title: [
        `Candidate Phenotype-D Discovered (${phenoDScore}% cluster separation) · Dual Syntax + Coda Motor Accumulation`,
        `신규 후보 표현형 Phenotype-D 분리 감지 (군집 분리도 ${phenoDScore}%) · 복합구문 기억 + 어말 받침 조음 이중 부하 누적형`,
      ],
      rationale: [
        `Under ${sleepTextEn} and calibrated EDA T = +${carry.edaThreshold.toFixed(2)} z (w = ${carry.edaWeight.toFixed(2)}x), this profile diverges from pure Phenotype-A (transition surge only) and Phenotype-B (syntax only): Phase ② 2-clause working memory (+2.10 z Theta) compounds with Phase ③ word-final coda /lf/ motor effort (+1.55 z EDA), delaying Phase ④ recovery (+${trial.child.postUtteranceResidualZ.toFixed(2)} z).`,
        `${sleepTextKo} 및 부모 보정 임계치(T = +${carry.edaThreshold.toFixed(2)} z, w = ${carry.edaWeight.toFixed(2)}x) 조건에서, 기존 서브모델 A(단순 전환 과부하)나 서브모델 B(단순 구문 부하)로 설명되지 않는 세부 유형이 분리됩니다. [② 2절 구문 작업기억 부하(세타 +2.10 z)]와 [③ 어말 받침 조음 운동 긴장(EDA +1.55 z)]이 연속될 때 발화 직후(④) 잔류 부하(+${trial.child.postUtteranceResidualZ.toFixed(2)} z)가 회복되지 않고 누적되는 특화 군집입니다.`,
      ],
      routingCriterion: [
        `Route to Candidate Sub-model D when: Pre-prompt EDA < +${carry.edaThreshold.toFixed(2)} z AND Phase ② Frontal Theta >= +1.80 z AND Phase ③ Coda Articulation Beta/Alpha >= +1.70 z.`,
        `서브모델 D 분기 조건: 자극 전 기저 EDA < +${carry.edaThreshold.toFixed(2)} z(안정 출발) 이면서, ② 구문 해석 전두 세타 >= +1.80 z 및 ③ 받침 조음 베타/알파비 >= +1.70 z가 동시에 관찰될 때 자동 라우팅.`,
      ],
    },
    domainReports,
    educatorSummary: {
      headline: domainReports.slpTeacher.headline,
      whyNotRefusal: domainReports.slpTeacher.refusalExclusionProof,
      stairPrescription: domainReports.slpTeacher.stairNextStepGuide,
    },
    researcherSummary: {
      causalSynthesis: domainReports.clinicalResearcher.multiPaperCausalSynthesis,
      cohortExpansionNote: domainReports.clinicalResearcher.submodelRoutingNote,
    },
  };
}

export interface GeminiConsultationResult {
  answeredAt: string;
  domain: ReportDomainId;
  caseId: CaseTrackId;
  calibrationSignature: string;
  source: "on_device" | "in_cloud" | "deterministic_context_engine";
  sourceBadge: [string, string];
  question: [string, string];
  answer: [string, string];
  injectedContextSummary: [string, string];
}

/**
 * Contextual Gemini Follow-up Consultation (`PREFER_ON_DEVICE` -> `gemini-3.5-flash-lite` auto-fallback)
 * Enforces a strict 3-part actionable coaching structure (3–4 sentences, ~280–450 chars):
 * ① 1 sentence citing the active case's core biometric & speech bottleneck metrics ->
 * ② 1–2 sentences providing an immediately usable verbatim script ("...") & visual card protocol ->
 * ③ 1 sentence specifying the counter-productive instruction to avoid to prevent meltdown escalation.
 */
export async function runContextualGeminiConsultation(
  hybrid: HybridCalibrationState,
  domain: ReportDomainId,
  userQuestion: string,
  locale: Locale,
): Promise<GeminiConsultationResult> {
  const stamp = `${nowKstStamp()} KST`;
  const packet = buildSanitizedContextPacket(hybrid);
  const profile = CASE_PROFILE_STORE[hybrid.activeCaseId] ?? CASE_PROFILE_STORE["EN-05"];
  const cs = profile.cumulativeStress;
  const st5 = packet.afternoonVerification.fiveStageCaseTrajectory;
  const rcState = getRemoteConfigState();
  const spec = CASE_TARGET_SPECS[hybrid.activeCaseId] ?? CASE_TARGET_SPECS["EN-05"];
  const facts = packet.verifiedClinicalFacts;

  const injectedContextSummary: [string, string] = [
    `Injected Step 1–3 Context: Case ${packet.caseProfileId} (${packet.bottleneckArchetype}) · CumStress ${cs.score0to100}→${cs.postTurnScore0to100}/100 · Adapter EDA T=+${packet.morningCalibration.edaThresholdZ.toFixed(2)}z (w=${packet.morningCalibration.edaWeight.toFixed(2)}x) · Stage ① +${st5.stage1PrePromptEdaZ.toFixed(2)}z (${facts.refusalAndAttentionCheck.verdict}) / ③ θ +${st5.stage3SilenceThetaZ.toFixed(2)}z / ④ β/α +${st5.stage4UtteranceBetaAlphaZ.toFixed(2)}z / ⑤ +${st5.stage5ResidualEdaZ.toFixed(2)}z`,
    `주입된 Step 1~3 비식별 맥락: 케이스 ${packet.caseProfileId} (${profile.metadata.archetypeBadge[1]}) · 누적 스트레스 ${cs.score0to100}→${cs.postTurnScore0to100}/100 · 보정 임계치 EDA T=+${packet.morningCalibration.edaThresholdZ.toFixed(2)}z (가중치 ${packet.morningCalibration.edaWeight.toFixed(2)}x) · Stage ① +${st5.stage1PrePromptEdaZ.toFixed(2)}z (${facts.refusalAndAttentionCheck.verdict}) / ③ 세타 +${st5.stage3SilenceThetaZ.toFixed(2)}z / ④ 베타/알파 +${st5.stage4UtteranceBetaAlphaZ.toFixed(2)}z / ⑤ 잔류 +${st5.stage5ResidualEdaZ.toFixed(2)}z`,
  ];

  // 3-Part Actionable Coaching Fallbacks (3–4 sentences, ~300–430 chars each: ① Metric evidence -> ② Verbatim script & card protocol -> ③ Pitfall to avoid)
  const fallbackByDomain: Record<ReportDomainId, [string, string]> = {
    behavioral_coach: [
      `In Case ${packet.caseProfileId}, Cumulative Stress rose from ${cs.score0to100} to ${cs.postTurnScore0to100}/100 (B₀ integral ∫${cs.netAccumulatedZMin} z·min) with morning 11:05:40 Watch EDA surging at +3.70 z (+3.1 z/min) under -0.42 z stillness, confirming autonomic overload above calibrated T_i = +${packet.morningCalibration.edaThresholdZ.toFixed(2)} z rather than sensory seeking (+2.35 z motion). Before tomorrow's transition, present ${spec.cardsEn} and say: "One step at a time—let's check the first card and breathe for 5 seconds." ${spec.avoidEn}`,
      `케이스 ${packet.caseProfileId}에서 누적 스트레스가 ${cs.score0to100}→${cs.postTurnScore0to100}/100(B₀ 적분 ∫${cs.netAccumulatedZMin} z·min)로 상승했고 오전 11:05:40 정지 상태(-0.42 z) 속 손목 EDA가 +3.70 z(+3.1 z/min) 급등해 보정 임계선(T_i = +${packet.morningCalibration.edaThresholdZ.toFixed(2)} z)을 넘었으므로 감각추구(+2.35 z 움직임)가 아닌 자율신경 과부하입니다. 내일 전환 시에는 ${spec.cardsKo}를 먼저 보여주며 "한 번에 한 장씩만 보자, 첫 카드를 마치고 5초 동안 숨을 고르자"라고 안내하세요. ${spec.avoidKo}`,
    ],
    slp_teacher: [
      `In Case ${packet.caseProfileId}, Stage ① Pre-Prompt EDA (+${st5.stage1PrePromptEdaZ.toFixed(2)} z vs T = +${packet.morningCalibration.edaThresholdZ.toFixed(2)} z → ${facts.refusalAndAttentionCheck.verdict}) and Stage ③ Frontal Theta (+${st5.stage3SilenceThetaZ.toFixed(2)} z) with Stage ④ Beta/Alpha (+${st5.stage4UtteranceBetaAlphaZ.toFixed(2)} z) and Stage ⑤ Residual EDA (+${st5.stage5ResidualEdaZ.toFixed(2)} z) isolate the bottleneck to ${spec.phonemeEn}. Tomorrow in class, use ${spec.cardsEn} with this script: ${spec.scriptEn} ${spec.avoidEn}`,
      `케이스 ${packet.caseProfileId}는 Stage ① 기저 EDA(+${st5.stage1PrePromptEdaZ.toFixed(2)} z vs 임계선 T = +${packet.morningCalibration.edaThresholdZ.toFixed(2)} z → ${facts.refusalAndAttentionCheck.verdict})와 Stage ③ 전두 세타(+${st5.stage3SilenceThetaZ.toFixed(2)} z), Stage ④ 베타/알파(+${st5.stage4UtteranceBetaAlphaZ.toFixed(2)} z), Stage ⑤ 잔류 EDA(+${st5.stage5ResidualEdaZ.toFixed(2)} z)를 통해 병목이 ${spec.phonemeKo}에 있음이 확증됩니다. 내일 수업에서는 ${spec.cardsKo}를 준비해 ${spec.scriptKo} ${spec.avoidKo}`,
    ],
    parent_home: [
      `Today your child’s daily energy tank climbed from ${cs.score0to100} to ${cs.postTurnScore0to100}/100 under a sensitive comfort limit (T = +${packet.morningCalibration.edaThresholdZ.toFixed(2)} z), showing that their pause on ${spec.cardsEn} came from working hard rather than stubbornness. Tonight and tomorrow at home, show one card from ${spec.cardsEn} at a time, say "Let's do just this first card together," and wait 5 calm seconds before the next step. Avoid giving two instructions at once or asking your child to repeat tricky sounds right away so evening fatigue never turns into a meltdown.`,
      `오늘 아이의 하루 피로·긴장 에너지가 ${cs.score0to100}에서 ${cs.postTurnScore0to100}/100까지 차올라 평소보다 예민해진 상태(유효 임계선 T = +${packet.morningCalibration.edaThresholdZ.toFixed(2)} z)였으며, 멈칫거림은 고집이 아니라 ${spec.cardsKo} 과제를 열심히 해내려는 노력이었습니다. 오늘 저녁과 내일 가정에서는 ${spec.cardsKo}를 한 번에 한 장씩만 보여주며 "먼저 이 카드 하나만 천천히 해 보자"라고 말한 뒤 5초간 편안하게 기다려 주세요. 두 가지 지시를 한꺼번에 말하거나 발음을 즉시 다시 해보라고 재촉하면 누적된 피로가 멜트다운으로 번질 수 있으니 피해야 합니다.`,
    ],
    clinical_researcher: [
      `Case ${packet.caseProfileId} exhibits a 5-stage z-signature (Stage ① EDA +${st5.stage1PrePromptEdaZ.toFixed(2)}z vs T=+${packet.morningCalibration.edaThresholdZ.toFixed(2)}z [${facts.refusalAndAttentionCheck.verdict}], Stage ② Alpha ERD ${st5.stage2AlphaErdZ.toFixed(2)}z, Stage ③ Theta +${st5.stage3SilenceThetaZ.toFixed(2)}z, Stage ④ Beta/Alpha +${st5.stage4UtteranceBetaAlphaZ.toFixed(2)}z, Stage ⑤ Residual EDA +${st5.stage5ResidualEdaZ.toFixed(2)}z, CumStress ${cs.score0to100}→${cs.postTurnScore0to100}/100) while 60s H10 RMSSD (-7.50z) is held Context-Only (w=${packet.morningCalibration.rmssdWeight.toFixed(2)}x per E01/E05). In tomorrow's protocol, decouple syntactic load from phonological motor load using ${spec.cardsEn}: ${spec.scriptEn} ${spec.avoidEn}`,
      `케이스 ${packet.caseProfileId}는 E01/E05 반례에 따라 60초 H10 RMSSD(-7.50z)를 보조 맥락(w=${packet.morningCalibration.rmssdWeight.toFixed(2)}x)으로 고정한 상태에서 Stage ① 기저 EDA +${st5.stage1PrePromptEdaZ.toFixed(2)}z(vs T=+${packet.morningCalibration.edaThresholdZ.toFixed(2)}z, ${facts.refusalAndAttentionCheck.verdict}), Stage ③ 세타 +${st5.stage3SilenceThetaZ.toFixed(2)}z, Stage ④ 베타/알파 +${st5.stage4UtteranceBetaAlphaZ.toFixed(2)}z, Stage ⑤ 잔류 EDA +${st5.stage5ResidualEdaZ.toFixed(2)}z(누적 부하 ${cs.score0to100}→${cs.postTurnScore0to100}/100)의 Candidate Phenotype-D 시그니처를 보입니다. 내일 중재 프로토콜에서는 ${spec.cardsKo}로 구문과 조음을 분리하여 ${spec.scriptKo} ${spec.avoidKo}`,
    ],
  };

  let answerEn = fallbackByDomain[domain][0];
  let answerKo = fallbackByDomain[domain][1];
  let source: GeminiConsultationResult["source"] = "deterministic_context_engine";
  let sourceBadge: [string, string] = [
    "Offline Context-Linked Consultation (Local Clinical Engine)",
    "오프라인 맥락 기반 상담 (기기 내장 임상 엔진)",
  ];

  const appCheckDiag = await verifyAppCheckConnection();
  if (!isOfflineFileProtocol() && WEB_CONFIG && navigator.onLine && appCheckDiag.status === "connected") {
    try {
      const schema = {
        type: "object",
        properties: {
          answerEn: {
            type: "string",
            description:
              "100% natural English (ZERO Korean characters), 3-4 sentences (~280-450 characters with spaces) strictly following the 3-part structure: (1) Sentence 1 cites the active case's core biometric & speech bottleneck metrics, (2) Sentence 2-3 provides a concrete verbatim classroom/home script in quotes (\"...\") and visual card protocol with 5s recovery wait, (3) Final sentence specifies the exact counter-productive instruction to avoid so cumulative stress does not escalate into a meltdown.",
          },
          answerKo: {
            type: "string",
            description:
              "반드시 100% 자연스러운 한국어(영어 문장 혼입 절대 금지), 3~4문장(공백 포함 280~450자 내외)의 3단 실전 코칭 구조: (1) 첫 문장: 현재 케이스의 핵심 생체·음성 병목 수치 1문장 인용, (2) 둘째~셋째 문장: 내일 교실/가정에서 바로 읽고 쓸 수 있는 큰따옴표 대사(\"...\")와 시각 카드·5초 회복 대기 프로토콜 제시, (3) 마지막 문장: 누적 스트레스가 멜트다운으로 번지지 않도록 반드시 피해야 할 역효과 지시 1문장 명시.",
          },
        },
        required: ["answerEn", "answerKo"],
      };
      const consultModel = getGenerativeModel(getSharedAI(), {
        mode: InferenceMode.PREFER_ON_DEVICE,
        model: rcState.geminiCloudModel,
        inCloudParams: {
          model: rcState.geminiCloudModel,
          generationConfig: {
            temperature: 0.1,
            responseMimeType: "application/json",
            responseSchema: schema as never,
          },
        },
      });
      const parentJargonRule =
        domain === "parent_home"
          ? "CRITICAL FOR parent_home DOMAIN: NEVER use neurophysiological jargon ('Theta', 'Theta ERS', 'Alpha ERD', 'RMSSD', 'Beta/Alpha', '세타', '알파파', '베타/알파', 'RMSSD'); use warm everyday caregiver terms ('daily energy tank', 'comfort threshold', 'two-step memory load', '5-second calm pause')."
          : "Cite the exact Stage 1-5 z-scores, Cumulative Stress score, and calibrated EDA threshold T.";
      const prompt = [
        `You are the SynapBridge Life field coaching consultant for domain: ${domain} (Active Case: ${packet.caseProfileId}).`,
        "Answer the user's question using ONLY the verified clinical facts and case target specification below.",
        `Active UI Language: ${locale === "ko" ? "Korean (100% 한국어 필수, 영어 문장 혼입 절대 금지)" : "English (100% English required, ZERO Hangul)"}.`,
        "MANDATORY 3-PART COACHING STRUCTURE (3-4 sentences total, ~280-450 characters including spaces):",
        `① Sentence 1 (Biometric & Speech Bottleneck Evidence): Cite Case ${packet.caseProfileId}'s core metrics (CumStress ${cs.score0to100}->${cs.postTurnScore0to100}/100, calibrated EDA T=+${packet.morningCalibration.edaThresholdZ.toFixed(2)}z, Verdict=${facts.refusalAndAttentionCheck.verdict}, Stage 1 +${st5.stage1PrePromptEdaZ.toFixed(2)}z / Stage 3 +${st5.stage3SilenceThetaZ.toFixed(2)}z / Stage 4 +${st5.stage4UtteranceBetaAlphaZ.toFixed(2)}z / Stage 5 +${st5.stage5ResidualEdaZ.toFixed(2)}z). ${parentJargonRule}`,
        `② Sentence 2-3 (Verbatim Script & Visual Card Protocol): Give an immediately actionable script in quotes ("...") and visual card protocol (EN cards: ${spec.cardsEn}, EN script: ${spec.scriptEn} | KO cards: ${spec.cardsKo}, KO script: ${spec.scriptKo}) with a 5-second post-turn recovery wait.`,
        `③ Final Sentence (Counter-Productive Action to Avoid): Explicitly state the exact counter-productive prompt or correction to avoid so cumulative stress does not escalate into a meltdown (EN: ${spec.avoidEn} | KO: ${spec.avoidKo}).`,
        `User Question: ${userQuestion}`,
        `Stage 1 Digest: ${packet.stage1Digest}`,
        "VerifiedClinicalFacts: " + JSON.stringify(facts),
      ].join("\n");
      const { response } = await consultModel.generateContent(prompt);
      const parsed = JSON.parse(response.text());
      if (parsed) {
        if (
          typeof parsed.answerEn === "string" &&
          parsed.answerEn.trim().length >= 80 &&
          !/[가-힣]/.test(parsed.answerEn)
        ) {
          answerEn =
            domain === "parent_home"
              ? cleanParentCaregiverText(parsed.answerEn, fallbackByDomain.parent_home[0], "en")
              : parsed.answerEn.trim();
        }
        if (
          typeof parsed.answerKo === "string" &&
          parsed.answerKo.trim().length >= 70 &&
          /[가-힣]/.test(parsed.answerKo) &&
          !/Based on Cumulative Stress|Pre-prompt baseline|In Case EN-|In Case KO-/.test(parsed.answerKo)
        ) {
          answerKo =
            domain === "parent_home"
              ? cleanParentCaregiverText(parsed.answerKo, fallbackByDomain.parent_home[1], "ko")
              : parsed.answerKo.trim();
        }
        source = response.inferenceSource === InferenceSource.ON_DEVICE ? "on_device" : "in_cloud";
        sourceBadge =
          source === "on_device"
            ? [
                "On-Device Gemini Nano Consultation",
                "온디바이스 Gemini Nano 상담 응답",
              ]
            : [
                `Cloud Gemini Consultation (${rcState.geminiCloudModel})`,
                `클라우드 Gemini 상담 응답 (${rcState.geminiCloudModel})`,
              ];
      }
    } catch {}
  }

  return {
    answeredAt: stamp,
    domain,
    caseId: hybrid.activeCaseId,
    calibrationSignature: packet.calibrationSignature,
    source,
    sourceBadge,
    question: [userQuestion, userQuestion],
    answer: [answerEn, answerKo],
    injectedContextSummary,
  };
}

export async function generateLocalNote(data: Envelope) {
  if (!window.isSecureContext) throw Error("Secure context required");
  const prompt = [
    "Write two short sentences in English using only the allowed words.",
    "Sentence 1 must be either:",
    "- The watch estimate and the recorded response share a time window.",
    "- The response and the watch estimate are recorded in the same interval.",
    "Sentence 2 must be one of:",
    "- Review the original observation for context.",
    "- Timing alone cannot explain the response.",
    "- The shared timing does not identify a cause.",
    "Input JSON: " + JSON.stringify(data),
  ].join("\n");

  if (WEB_CONFIG) {
    const model = getGenerativeModel(getSharedAI(), {
      mode: InferenceMode.PREFER_ON_DEVICE,
      model: getRemoteConfigState().geminiCloudModel,
      inCloudParams: { model: getRemoteConfigState().geminiCloudModel },
      onDeviceParams: {
        createOptions: textOptions,
        promptOptions: { responseConstraint: wording },
      },
    });
    const { response } = await model.generateContent(prompt);
    const text = response.text().trim();
    if (!wording.test(text)) throw Error("Unexpected output");
    return text;
  }

  throw Error("Firebase AI config unavailable");
}
