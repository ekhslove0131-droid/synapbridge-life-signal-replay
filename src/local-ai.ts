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
 * with strict EN ([0]) and KO ([1]) language separation.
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

  const defaultCoachDiffEn = `From Step 1–2 context (B₀ integral ∫${cs.netAccumulatedZMin} z·min, ΔT_cum ${cs.deltaThresholdCumZ.toFixed(2)}z, parent label: ${pLabel[0]}), the morning 11:05:40–11:06:00 snapshot showed steep palmar EDA slope (+3.70 z) with stillness (-0.42 z motion). Standard +2.00 z cutoff missed this (+1.78 z), whereas the personalized adapter (EDA T = +${carry.edaThreshold.toFixed(2)} z, w = ${carry.edaWeight.toFixed(2)}x) captured it at +2.94 z, separating silent pre-meltdown overload from high-motion sensory seeking (+2.35 z motion) and self-regulatory stereotypy.`;
  const defaultCoachDiffKo = `Step 1~2 수집 맥락(개인 기저 B₀ 대비 미회복 적분 ∫${cs.netAccumulatedZMin} z·min, 누적 민감화 ΔT_cum ${cs.deltaThresholdCumZ.toFixed(2)}z, 부모 라벨: ${pLabel[1]})을 결합한 결과, 오전 11:05:40–11:06:00 전환 구간에서 신체 정지(움직임 -0.42 z) 속 손바닥 피부전도 기울기(+3.70 z) 급등이 확인되었습니다. 표준 고정 모델(+1.78 z < +2.00 z)이 놓친 조용한 전조를 개인화 어댑터(EDA T = +${carry.edaThreshold.toFixed(2)} z, 가중치 ${carry.edaWeight.toFixed(2)}x → +2.94 z)로 포착하여, 활동량이 높은 감각추구(+2.35 z) 및 자기조절 상동행동과 명확히 분리했습니다.`;

  // 2) SLP & Classroom Teacher Report
  const slpHeadline: [string, string] = [
    `${profile.metadata.archetypeBadge[0]} · Refusal Cleared=${st5.refusalRuledOut ? "YES" : "NO (Overloaded Start)"} → ${activeStair.levelTag[0]}`,
    `${profile.metadata.archetypeBadge[1]} · 시작 전 거부 배제=${st5.refusalRuledOut ? "확인됨(안정 출발)" : "미배제(시작 전 과부하)"} → ${activeStair.levelTag[1]}`,
  ];

  const defaultSlpRefusalEn = st5.refusalRuledOut
    ? `Stage ① Pre-Prompt EDA (+${st5.stage1PrePromptEdaZ.toFixed(2)} z) was BELOW the morning parent-calibrated threshold (T = +${carry.edaThreshold.toFixed(2)} z) and Stage ② Alpha ERD (${st5.stage2AlphaErdZ.toFixed(2)} z) confirmed attentive listening. The child did NOT refuse the lesson.`
    : `Stage ① Pre-Prompt EDA (+${st5.stage1PrePromptEdaZ.toFixed(2)} z) was ALREADY ABOVE the morning parent-calibrated threshold (T = +${carry.edaThreshold.toFixed(2)} z) with Cumulative Stress at ${cs.score0to100}/100 before the prompt. This is pre-existing autonomic saturation, not language defiance.`;

  const defaultSlpRefusalKo = st5.refusalRuledOut
    ? `Stage ① 자극 제시 전 기저 EDA(+${st5.stage1PrePromptEdaZ.toFixed(2)} z)가 오전 부모 보정 임계선(T = +${carry.edaThreshold.toFixed(2)} z)보다 낮게 출발했고, Stage ② 알파파 억제(${st5.stage2AlphaErdZ.toFixed(2)} z)로 주의 집중이 확인되었습니다. 즉 ‘공부하기 싫어서 내는 행동 짜증’이 아님이 생체 근거로 확증됩니다.`
    : `Stage ① 자극 제시 전 기저 EDA(+${st5.stage1PrePromptEdaZ.toFixed(2)} z)가 이미 오전 부모 보정 임계선(T = +${carry.edaThreshold.toFixed(2)} z)을 초과했고 누적 스트레스가 ${cs.score0to100}/100에 달해 있었습니다. 이는 고의적 반항이나 어휘 무지가 아니라 수업 시작 전 감각·자율신경 포화 상태입니다.`;

  const defaultSlpBottleneckEn = `In Case ${hybrid.activeCaseId}, Stage ③ Frontal Theta reached +${st5.stage3SilenceThetaZ.toFixed(2)} z, Stage ④ Beta/Alpha reached +${st5.stage4UtteranceBetaAlphaZ.toFixed(2)} z, and Stage ⑤ (+5s) Residual EDA remained at +${st5.stage5ResidualEdaZ.toFixed(2)} z. Syntax assessment: ${profile.metadata.verifiedSyntaxStage[0]}. Phonology assessment: ${profile.metadata.verifiedPhonologyStage[0]}.`;
  const defaultSlpBottleneckKo = `선택된 케이스 ${hybrid.activeCaseId}에서 Stage ③(1.8초 침묵) 전두 세타는 +${st5.stage3SilenceThetaZ.toFixed(2)} z, Stage ④(발화 구간) 베타/알파비는 +${st5.stage4UtteranceBetaAlphaZ.toFixed(2)} z, Stage ⑤(발화 후 +5초) 잔류 EDA는 +${st5.stage5ResidualEdaZ.toFixed(2)} z를 기록했습니다. 구문 판독: ${profile.metadata.verifiedSyntaxStage[1]}. 음운·조음 판독: ${profile.metadata.verifiedPhonologyStage[1]}.`;

  // 3) Home & Parent Guide Report
  const parentHeadline: [string, string] = [
    `Home–School Loop for ${profile.metadata.childAlias[0]} · ${sleepEn} & Evening Co-Regulation Guide`,
    `${profile.metadata.childAlias[1]} 가정–치료실 연계 가이드 · 당일 ${sleepKo} 영향 및 가정 내 대응 체크포인트`,
  ];

  const defaultParentImpactEn = `Today’s ${sleepEn} and ${hybrid.modifiers.noise === "noisy_transition" ? "noisy transition setting" : "classroom setting"} elevated baseline tonic stress to ${cs.score0to100}/100 (post-lesson ${cs.postTurnScore0to100}/100), lowering the child’s effective frustration threshold by ${cs.deltaThresholdCumZ.toFixed(2)} z to T = +${carry.edaThreshold.toFixed(2)} z. In the afternoon lesson, your morning label (${pLabel[0]}) prevented the teacher from misreading task strain as willful misbehavior.`;
  const defaultParentImpactKo = `오늘 아침 기록해 주신 ${sleepKo}과 ${hybrid.modifiers.noise === "noisy_transition" ? "전환 시간 소음 변인" : "실내 환경 변인"}으로 인해 수업 전 누적 스트레스 부하가 ${cs.score0to100}/100(수업 직후 ${cs.postTurnScore0to100}/100)로 상승했고, 유효 과부하 임계치가 ${cs.deltaThresholdCumZ.toFixed(2)} z만큼 낮아져 T = +${carry.edaThreshold.toFixed(2)} z로 민감화되었습니다. 부모님의 오전 라벨링(${pLabel[1]}) 덕분에 오후 선생님이 아이의 멈칫거림을 ‘고집이나 반항’으로 오해하지 않고 디딤돌 카드로 안전하게 도울 수 있었습니다.`;

  // 4) Clinical & Phenotype Research Report
  const researchHeadline: [string, string] = [
    `Multi-Paper Causal Synthesis (E01–E05) & Adapter Routing → ${carry.activeSubmodel.codeLabel[0]} (+ Candidate Phenotype-D)`,
    `다중 논문(E01–E05) 인과 합성 및 어댑터 라우팅 → ${carryKo.activeSubmodel.codeLabel[1]} (+ 신규 후보 표현형-D)`,
  ];

  const defaultResearchCausalEn = `Combining E01 (pre-onset HR +22% ~58s ahead) and E03 (wrist EDA slope AUROC 0.80–0.84) with E04 (frontal Theta/Beta task load) while holding 60s H10 RMSSD (-7.5z) as E01/E05 context-only (w=0.65x) lifted 75-episode 5-class Macro-F1 from 48.8% to 96.0% and separated all 10 EN/KO speech bottleneck cases (100.0%).`;
  const defaultResearchCausalKo = `E01(행동 58초 전 심박 +22% 선행 상승)과 E03(손목 EDA 기울기·가속도 결합 AUROC 0.80–0.84), E04(전두 세타/베타 인지 부하)를 결합하고 60초 초단기 H10 RMSSD(-7.5z)를 E01 반례·E05 구간 한계에 따라 맥락 참조(w=0.65x)로 고정한 결과, 75개 에피소드 5대 행동 분류 Macro-F1이 48.8%에서 96.0%로 향상되었고 한·영 10종 음성 병목 케이스를 100.0%(10/10) 정확히 분리했습니다.`;

  // Validate language purity and type safety (typeof === "string") of any live Gemini overrides
  const safeEn = (candidate: unknown, fallback: string) =>
    typeof candidate === "string" && candidate.trim().length > 15 && !/[가-힣]/.test(candidate)
      ? candidate.trim()
      : fallback;
  const safeKo = (candidate: unknown, fallback: string) =>
    typeof candidate === "string" && candidate.trim().length > 15 && /[가-힣]/.test(candidate)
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
          ? `High Cumulative Stress (${cs.score0to100}/100, meltdown risk ${cs.meltdownRiskMultiplier}): Pause multi-step transitions when Watch EDA slope exceeds +${carry.edaThreshold.toFixed(2)} z with low motion. Provide a 3-minute low-stimulation sensory break card until EDA drops below +1.30 z.`
          : `Moderate/Stable Cumulative Stress (${cs.score0to100}/100): Maintain visual transition timer and monitor 60s Watch EDA slope against calibrated T = +${carry.edaThreshold.toFixed(2)} z.`,
        cs.score0to100 >= 70
          ? `고위험 누적 스트레스(${cs.score0to100}/100, 멜트다운 위험 ${cs.meltdownRiskMultiplier}): 움직임 없이 손목 EDA 기울기가 보정 임계선(+${carry.edaThreshold.toFixed(2)} z)을 넘을 때는 다단계 전환 지시를 즉시 멈추고, 3분간 조용한 감각 휴식 카드를 제시해 EDA가 +1.30 z 아래로 내려온 뒤 활동을 재개하세요.`
          : `안정/주의 누적 스트레스(${cs.score0to100}/100): 시각적 전환 타이머를 유지하면서 60초 손목 EDA 기울기가 보정 임계선(T = +${carry.edaThreshold.toFixed(2)} z) 아래에 머무는지 관찰하세요.`,
      ],
      actionChecklist: safeChecklist([
        [
          `1. Pre-Transition Gate: Check that Watch EDA slope is below +${carry.edaThreshold.toFixed(2)} z before introducing cleanup or table transitions.`,
          `1. 전환 전 각성 게이트 확인: 정리나 착석 전환 지시를 내리기 전에 손목 EDA 기울기가 보정 임계선(+${carry.edaThreshold.toFixed(2)} z) 아래인지 먼저 확인합니다.`,
        ],
        [
          `2. Differential Rule: High motion (+2.35 z) with stable EDA (+0.48 z) = Sensory Seeking (redirect to motor play); Low motion (-0.42 z) with steep EDA (+3.70 z) = Pre-Meltdown Overload (reduce demands).`,
          `2. 4대 행동 분별 규칙: 높은 움직임(+2.35 z)+낮은 EDA(+0.48 z)는 감각추구 놀이로 유도하고, 정지 상태(-0.42 z)+급격한 EDA 상승(+3.70 z)은 멜트다운 전조이므로 즉시 요구 수준을 낮춥니다.`,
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
        safeEn(
          liveOverrides?.stairNextStepEn,
          `Recommended Stepping Stone (${activeStair.levelTag[0]}): ${activeStair.title[0]}. ${activeStair.linguisticSpec[0]}. Expected post-turn residual load: ${activeStair.expectedResidualLabel[0]}.`,
        ),
        safeKo(
          liveOverrides?.stairNextStepKo,
          `권장 발달 계단 (${activeStair.levelTag[1]}): ${activeStair.title[1]}. ${activeStair.linguisticSpec[1]}. 예상 발화 후 잔류 부하: ${activeStair.expectedResidualLabel[1]}.`,
        ),
      ],
      actionChecklist: safeChecklist([
        [
          `1. Classroom Script (${activeStair.levelTag[0]}): ${activeStair.teacherScript.en}`,
          `1. 내일 수업 제시문 (${activeStair.levelTag[1]}): ${activeStair.teacherScript.ko}`,
        ],
        [
          `2. Decouple Syntax from Articulation: Never correct word-final coda pronunciation while the child is holding a 2-clause spatial command in working memory.`,
          `2. 구문 과제와 조음 교정 분리: 아이가 2단계 지시문을 기억해 수행하는 도중에는 어말 받침이나 유음 발음을 동시에 지적하지 마세요.`,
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
        safeEn(liveOverrides?.parentHomeEn, defaultParentImpactEn),
        safeKo(liveOverrides?.parentHomeKo, defaultParentImpactKo),
      ],
      homeResponseGuide: [
        cs.postTurnScore0to100 >= 70
          ? `After school today, cumulative stress is elevated (${cs.postTurnScore0to100}/100). Keep home routines predictable, use 1-step visual cues ("First shoes in basket"), and avoid demanding multi-step explanations during evening cleanup.`
          : `After school today, cumulative stress recovered to ${cs.postTurnScore0to100}/100. Practice playful 1-word naming at home without time pressure and celebrate 1-step visual card successes.`,
        cs.postTurnScore0to100 >= 70
          ? `하원 시점 누적 스트레스 부하가 ${cs.postTurnScore0to100}/100로 높게 남아 있습니다. 오늘 저녁 가정에서는 정리나 식사 전환 시 긴 두 문장 지시 대신 시각 카드 한 장씩만 제시하고 충분한 휴식을 주세요.`
          : `하원 시점 누적 스트레스가 ${cs.postTurnScore0to100}/100로 안정 회복되었습니다. 가정에서도 놀이 중에 편안하게 단일 단어 이름을 부르며 성공 경험을 격려해 주세요.`,
      ],
      tomorrowLabelingChecklist: safeChecklist([
        [
          "1. Overnight Sleep Log: Record if sleep was under 6h or had night awakenings so tomorrow’s morning threshold (ΔT = -0.15 z) adjusts automatically.",
          "1. 야간 수면 컨디션 체크: 수면 시간이 6시간 미만이거나 새벽 각성이 있었는지 등원 전 선택해 주시면 오전 임계치(-0.15 z 민감화)가 자동 반영됩니다.",
        ],
        [
          "2. Morning Transition Observation: When presenting the cleanup basket, note whether the child freezes quietly (Pre-Meltdown) or moves actively (Sensory Seeking).",
          "2. 오전 정리 전환 관찰: 정리 바구니를 놓았을 때 아이가 움직임 없이 굳으며 긴장하는지(멜트다운 전조), 활발히 움직이는지(감각추구) 라벨링해 주세요.",
        ],
        [
          "3. Privacy Assurance: Your free-text notes stay strictly on your device and are never transmitted externally; only structured condition codes sync to the teacher’s lens.",
          "3. 프라이버시 안심 보호: 부모님이 적으신 자유 서술 메모는 기기 내부에서만 사용된 뒤 외부로 전송되지 않으며, 구조화된 컨디션 코드만 전달됩니다.",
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
 * 3) Stage 2 4-Domain Report via getGenerativeModel(ai, { mode: InferenceMode.ONLY_IN_CLOUD }) with strict KO/EN language separation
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

  let onDeviceSource: "on_device" | "on_device_fallback" = "on_device_fallback";
  let stage1SdkMode = "PREFER_ON_DEVICE → on_device_local_guard";
  let stage1SdkModeLabel: [string, string] = [
    "On-Device Privacy Gate (Local Deterministic Guard)",
    "온디바이스 보호 게이트 (기기 내장 보호 엔진)",
  ];
  let onDeviceCustomEn: string | null = null;

  const appCheckDiag = await verifyAppCheckConnection();

  // Stage 1: Official Firebase AI Logic Hybrid SDK (`InferenceMode.PREFER_ON_DEVICE`)
  // Only invoked when local Chrome Gemini Nano is available so it never falsely labels local guard as Cloud Auto-Fallback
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
          promptOptions: { responseConstraint: wording },
        },
      });
      const stage1Prompt = [
        "Write exactly two sentences using the allowed words.",
        `Pre-prompt EDA z=${trial.child.prePromptBaselineZ.toFixed(2)} vs calibrated T=${carry.edaThreshold.toFixed(2)}.`,
        "Sentence 1: The watch estimate and the recorded response share a time window.",
        "Sentence 2: Review the original observation for context.",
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
        onDeviceCustomEn = txt;
      } else if (response.inferenceSource === InferenceSource.IN_CLOUD && txt) {
        onDeviceSource = "on_device_fallback";
        stage1SdkMode = `PREFER_ON_DEVICE → in_cloud (${rcState.geminiCloudModel})`;
        stage1SdkModeLabel = [
          `On-Device Privacy Gate (Cloud Gemini ${rcState.geminiCloudModel})`,
          `온디바이스 보호 게이트 (클라우드 Gemini ${rcState.geminiCloudModel})`,
        ];
      }
    }
  } catch {
    onDeviceSource = "on_device_fallback";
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
            description: "100% English behavioral coaching analysis (ZERO Korean characters).",
          },
          behavioralCoachKo: {
            type: "string",
            description: "반드시 100% 자연스러운 한국어 문장으로만 작성한 행동발달 코칭 분석 (영어 문장 혼입 금지).",
          },
          slpTeacherEn: {
            type: "string",
            description: "100% English SLP & teacher refusal-exclusion and bottleneck analysis (ZERO Korean characters).",
          },
          slpTeacherKo: {
            type: "string",
            description: "반드시 100% 자연스러운 한국어 문장으로만 작성한 언어치료·교사용 거부 배제 및 병목 분석 (영어 문장 혼입 금지).",
          },
          stairNextStepEn: {
            type: "string",
            description: "100% English Stair i+1 classroom prescription (ZERO Korean characters).",
          },
          stairNextStepKo: {
            type: "string",
            description: "반드시 100% 자연스러운 한국어 문장으로만 작성한 발달 계단 Stair i+1 수업 처방 (영어 문장 혼입 금지).",
          },
          parentHomeEn: {
            type: "string",
            description: "100% English home & caregiver sleep/condition guide (ZERO Korean characters).",
          },
          parentHomeKo: {
            type: "string",
            description: "반드시 100% 자연스러운 한국어 문장으로만 작성한 가정·부모 연계 가이드 (영어 문장 혼입 금지).",
          },
          researcherCausalEn: {
            type: "string",
            description: "100% English E01-E05 causal synthesis and adapter deviation note (ZERO Korean characters).",
          },
          researcherCausalKo: {
            type: "string",
            description: "반드시 100% 자연스러운 한국어 문장으로만 작성한 E01-E05 인과 합성 및 어댑터 편차 분석 (영어 문장 혼입 금지).",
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
        "You are the SynapBridge Life 4-Domain Hybrid AI Clinical & Educational Decision Router.",
        "Analyze ONLY the de-identified Step 1-3 SanitizedContextPacket below (no raw audio or free text is included).",
        "STRICT LANGUAGE PURITY RULE:",
        "- Every *En field MUST be written 100% in natural English (ZERO Korean/Hangul characters).",
        "- Every *Ko field MUST be written 100% in natural Korean (한국어 문장으로만 작성하고 영어 문장을 절대 섞지 마세요).",
        `Active Case: ${basePacket.caseProfileId} (${basePacket.bottleneckArchetype}), Cumulative Stress: ${basePacket.cumulativeStressLoad.score0to100}->${basePacket.cumulativeStressLoad.postTurnScore0to100}/100, Calibrated EDA T=+${basePacket.morningCalibration.edaThresholdZ}z (w=${basePacket.morningCalibration.edaWeight}x).`,
        "Packet: " + JSON.stringify(basePacket),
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
        `Stage 1 (${stage1SdkModeLabel[0]}) & Stage 2 (${stage2SdkModeLabel[0]}): Raw 1Hz waveforms, audio WAV, and free-text notes are stripped on-device. Case ${hybrid.activeCaseId} context packet routed with EDA T = +${carry.edaThreshold.toFixed(2)} z (w = ${carry.edaWeight.toFixed(2)}x).`,
      `1단계(${stage1SdkModeLabel[1]}) & 2단계(${stage2SdkModeLabel[1]}): 1Hz 원시 생체신호·음성 WAV·자유 메모는 기기 내부에서 비식별 차단되고, 케이스 ${hybrid.activeCaseId}의 핵심 맥락 패킷(EDA 임계치 T = +${carry.edaThreshold.toFixed(2)} z, 가중치 w = ${carry.edaWeight.toFixed(2)}x)만 4대 분야별 리포트로 전달되었습니다.`,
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
 * Injects ONLY the de-identified Step 1–3 `SanitizedContextPacket` and responds 100% in the selected UI language.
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
  const domainReports = buildDomainSpecializedReports(hybrid);

  const injectedContextSummary: [string, string] = [
    `Injected Step 1–3 Context: Case ${packet.caseProfileId} (${packet.bottleneckArchetype}) · CumStress ${cs.score0to100}→${cs.postTurnScore0to100}/100 · Adapter EDA T=+${packet.morningCalibration.edaThresholdZ.toFixed(2)}z (w=${packet.morningCalibration.edaWeight.toFixed(2)}x) · Stage ① +${st5.stage1PrePromptEdaZ.toFixed(2)}z / ③ θ +${st5.stage3SilenceThetaZ.toFixed(2)}z / ④ β/α +${st5.stage4UtteranceBetaAlphaZ.toFixed(2)}z / ⑤ +${st5.stage5ResidualEdaZ.toFixed(2)}z`,
    `주입된 Step 1~3 비식별 맥락: 케이스 ${packet.caseProfileId} (${profile.metadata.archetypeBadge[1]}) · 누적 스트레스 ${cs.score0to100}→${cs.postTurnScore0to100}/100 · 보정 임계치 EDA T=+${packet.morningCalibration.edaThresholdZ.toFixed(2)}z (가중치 ${packet.morningCalibration.edaWeight.toFixed(2)}x) · Stage ① +${st5.stage1PrePromptEdaZ.toFixed(2)}z / ③ 세타 +${st5.stage3SilenceThetaZ.toFixed(2)}z / ④ 베타/알파 +${st5.stage4UtteranceBetaAlphaZ.toFixed(2)}z / ⑤ 잔류 +${st5.stage5ResidualEdaZ.toFixed(2)}z`,
  ];

  const fallbackByDomain: Record<ReportDomainId, [string, string]> = {
    behavioral_coach: [
      `[Behavioral Coaching Synthesis · Case ${packet.caseProfileId}] Based on Cumulative Stress ${cs.score0to100}→${cs.postTurnScore0to100}/100 (∫${cs.netAccumulatedZMin} z·min above B₀) and the morning 11:05:40 snapshot (+3.70 z EDA slope with -0.42 z stillness), this behavior is autonomic transition overload rather than sensory seeking or willful tantrum. Keep Watch EDA below T = +${packet.morningCalibration.edaThresholdZ.toFixed(2)} z before any multi-step demand and use a 3-minute quiet break card when residual load exceeds +1.60 z.`,
      `[행동발달 코칭 상담 결과 · 케이스 ${packet.caseProfileId}] 현재 누적 스트레스 부하 ${cs.score0to100}→${cs.postTurnScore0to100}/100(기저 B₀ 대비 ∫${cs.netAccumulatedZMin} z·min)와 오전 11:05:40 미검출 스냅샷(정지 상태 -0.42 z 속 EDA 기울기 +3.70 z 급등)을 종합하면, 이 반응은 감각추구나 고의적 떼쓰기가 아닌 자율신경 전환 과부하입니다. 다단계 지시 전 손목 EDA가 보정 임계선(T = +${packet.morningCalibration.edaThresholdZ.toFixed(2)} z) 아래인지 확인하고, 발화 후 잔류 부하(+${st5.stage5ResidualEdaZ.toFixed(2)} z)가 높을 때는 즉시 3분 감각 휴식 카드로 각성을 낮춰 주세요.`,
    ],
    slp_teacher: [
      `[SLP & Classroom Consultation · Case ${packet.caseProfileId}] ${domainReports.slpTeacher.refusalExclusionProof[0]} ${domainReports.slpTeacher.bottleneckBreakdown[0]} Apply Stair i+1: split 2-clause instructions onto [Box] → [Shelf] visual cards, pause 5 seconds for residual EDA (+${st5.stage5ResidualEdaZ.toFixed(2)} z) to drop below +${packet.morningCalibration.edaThresholdZ.toFixed(2)} z, and isolate phoneme/coda articulation drills into 1-word play.`,
      `[언어치료·교실 수업 상담 결과 · 케이스 ${packet.caseProfileId}] ${domainReports.slpTeacher.refusalExclusionProof[1]} ${domainReports.slpTeacher.bottleneckBreakdown[1]} 내일 수업에서는 발달 계단 Stair i+1을 적용해 [상자] → [선반] 시각 카드로 2절 지시를 1단계씩 분절하고, 발화 후 5초간 잔류 EDA(+${st5.stage5ResidualEdaZ.toFixed(2)} z)가 보정 임계선(+${packet.morningCalibration.edaThresholdZ.toFixed(2)} z) 아래로 내려간 뒤 다음 과제를 제시하세요. 받침·유음 조음 연습은 단일 어휘 놀이로 완전히 분리해야 멜트다운 전이를 막을 수 있습니다.`,
    ],
    parent_home: [
      `[Home & Parent Consultation · Case ${packet.caseProfileId}] ${domainReports.parentHome.sleepAndConditionImpact[0]} Tonight, use single-step visual cues and avoid repeating 2-part questions when your child pauses. Tomorrow morning, log sleep duration (<6h vs 8h) and transition stillness vs active movement so the classroom threshold stays calibrated.`,
      `[가정·부모 연계 상담 결과 · 케이스 ${packet.caseProfileId}] ${domainReports.parentHome.sleepAndConditionImpact[1]} 오늘 가정에서는 저녁 정리 시간에 두 가지 지시를 한꺼번에 말하지 말고 한 단계씩 시각 단서와 함께 제시해 주세요. 내일 아침 등원 전에는 야간 수면 시간(6시간 미만 여부)과 정리 바구니 제시 시 정지 긴장 여부를 라벨링해 주시면 교실 임계선이 정교하게 자동 보정됩니다.`,
    ],
    clinical_researcher: [
      `[Clinical & Phenotype Research Consultation · Case ${packet.caseProfileId}] ${domainReports.clinicalResearcher.multiPaperCausalSynthesis[0]} ${domainReports.clinicalResearcher.adapterDeviationReceipt[0]} ${domainReports.clinicalResearcher.submodelRoutingNote[0]}`,
      `[발달·AI 연구단 상담 결과 · 케이스 ${packet.caseProfileId}] ${domainReports.clinicalResearcher.multiPaperCausalSynthesis[1]} ${domainReports.clinicalResearcher.adapterDeviationReceipt[1]} ${domainReports.clinicalResearcher.submodelRoutingNote[1]}`,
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
            description: "2-3 concise sentences written 100% in natural English (ZERO Korean/Hangul characters).",
          },
          answerKo: {
            type: "string",
            description: "반드시 100% 자연스러운 한국어 문장(2~3문장)으로만 작성한 전문 상담 응답 (영어 문장 혼입 절대 금지).",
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
      const prompt = [
        `You are the SynapBridge Life specialist consultant for domain: ${domain}.`,
        "Answer the user's question using ONLY the de-identified Step 1-3 SanitizedContextPacket below.",
        `Active UI Language: ${locale === "ko" ? "Korean (한국어 100% 필수)" : "English (100% English required)"}.`,
        "STRICT LANGUAGE PURITY:",
        "- answerEn: 2-3 concise sentences written 100% in English (zero Korean characters).",
        "- answerKo: 2-3 concise sentences written 100% in natural Korean (한국어로만 작성하고 영어 문장을 절대 섞지 마세요).",
        `User Question: ${userQuestion}`,
        "Context Packet: " + JSON.stringify(packet),
      ].join("\n");
      const { response } = await consultModel.generateContent(prompt);
      const parsed = JSON.parse(response.text());
      if (parsed) {
        if (
          typeof parsed.answerEn === "string" &&
          parsed.answerEn.trim().length > 10 &&
          !/[가-힣]/.test(parsed.answerEn)
        ) {
          answerEn = parsed.answerEn.trim();
        }
        if (
          typeof parsed.answerKo === "string" &&
          parsed.answerKo.trim().length > 10 &&
          /[가-힣]/.test(parsed.answerKo)
        ) {
          answerKo = parsed.answerKo.trim();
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
