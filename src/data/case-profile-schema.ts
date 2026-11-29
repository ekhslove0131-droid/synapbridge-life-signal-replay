/**
 * CaseProfileStore (10 Cases: EN-01..05 & KO-01..05), Cumulative Stress Load Engine,
 * and Literature-Aligned 5-Channel Biometric Time-Series Generator
 *
 * Ethics & Data Provenance:
 * - All 10 audio waveforms (16kHz Mono PCM) and physiological series in this module are
 *   100% synthetic examples constructed to mirror peer-reviewed literature patterns (E01–E05)
 *   and public phonological/syntactic corpus phenomena (ASDBank / PhonBank).
 * - Every screen displaying these series surfaces the badge:
 *   "Literature-Aligned Synthetic Example (No Real Child PII)"
 *   ("문헌 일치 합성 시계열 예시 · 실제 아동 음성/개인정보 무사용").
 */

export type CaseTrackId =
  | "EN-01"
  | "EN-02"
  | "EN-03"
  | "EN-04"
  | "EN-05"
  | "KO-01"
  | "KO-02"
  | "KO-03"
  | "KO-04"
  | "KO-05";

export type LearningBottleneckArchetype =
  | "01_overload_refusal"
  | "02_syntax_comprehension"
  | "03_lexical_retrieval"
  | "04_phonological_motor"
  | "05_dual_load_carryover";

export type CumulativeStressTier = "stable" | "caution" | "critical";

export interface CumulativeStressSparkPoint {
  timeLabel: string;
  eventTag: [string, string];
  score0to100: number;
  tonicEdaDriftZ: number;
}

export interface CumulativeStressLoadResult {
  score0to100: number;
  postTurnScore0to100: number;
  tier: CumulativeStressTier;
  tierBadge: [string, string];
  personalBaselineB0: {
    restingSclMicroS: number;
    restingHrBpm: number;
    restingRmssdMs: number;
    currentTonicDriftZ: number;
  };
  sleepDebtInitScore: number;
  excessArousalAucZMin: number;
  restRecoveryZMin: number;
  netAccumulatedZMin: number;
  deltaThresholdCumZ: number;
  stereotypyLinearMultiplier: string;
  meltdownRiskMultiplier: string;
  intradaySparkline: CumulativeStressSparkPoint[];
  clinicalNote: [string, string];
}

/**
 * Computes Cumulative Stress Load (Allostatic / Tonic Stress Load) relative to the child's
 * personal resting baseline B0:
 *   Score = SleepDebt(B0) + k_auc * (ExcessArousalAUC_zMin - RestRecoveryDecay_zMin) + k_drift * TonicDriftZ
 */
export function computeCumulativeStressLoad(params: {
  sleepTag: "under_6h" | "normal_8h";
  excessArousalAucZMin: number;
  restRecoveryZMin: number;
  currentTonicDriftZ: number;
  postTurnResidualEdaZ?: number;
  calibratedThresholdZ?: number;
}): CumulativeStressLoadResult {
  const sleepDebtInitScore = params.sleepTag === "under_6h" ? 28 : 8;
  const netAccumulatedZMin = Number(Math.max(0, params.excessArousalAucZMin - params.restRecoveryZMin).toFixed(1));
  const rawScore =
    sleepDebtInitScore + netAccumulatedZMin * 1.42 + Math.max(0, params.currentTonicDriftZ) * 14;
  const score0to100 = Math.max(6, Math.min(98, Math.round(rawScore)));

  const thresh = params.calibratedThresholdZ ?? 1.6;
  const postResidual = params.postTurnResidualEdaZ ?? params.currentTonicDriftZ;
  const postIncrement = postResidual >= thresh ? Math.round((postResidual - thresh) * 14 + 4) : -3;
  const postTurnScore0to100 = Math.max(6, Math.min(99, score0to100 + postIncrement));

  const tier: CumulativeStressTier =
    score0to100 >= 70 ? "critical" : score0to100 >= 40 ? "caution" : "stable";

  const tierBadge: [string, string] =
    tier === "critical"
      ? [
          `CRITICAL ${score0to100}/100 · High Anxiety & Meltdown Frequency Surge (70–100)`,
          `고위험 ${score0to100}/100 · 기저 고불안·상동행동 및 멜트다운 빈도 급증 구간 (70–100)`,
        ]
      : tier === "caution"
        ? [
            `CAUTION ${score0to100}/100 · Accumulating Allostatic Load (40–69)`,
            `누적 주의 ${score0to100}/100 · 미회복 잔류 각성 누적 구간 (40–69)`,
          ]
        : [
            `STABLE ${score0to100}/100 · Homeostatic Baseline Zone (0–39)`,
            `안정 ${score0to100}/100 · 개인 기본값(B₀) 대비 항상성 안정 구간 (0–39)`,
          ];

  const deltaThresholdCumZ = tier === "critical" ? -0.25 : tier === "caution" ? -0.12 : 0.0;
  const stereotypyLinearMultiplier = tier === "critical" ? "2.4x" : tier === "caution" ? "1.5x" : "1.0x";
  const meltdownRiskMultiplier = tier === "critical" ? "3.2x" : tier === "caution" ? "1.7x" : "1.0x";

  const s0900 = sleepDebtInitScore + 4;
  const s0945 = Math.min(96, Math.round(s0900 + netAccumulatedZMin * 0.35));
  const s1030 = Math.min(96, Math.round(s0900 + netAccumulatedZMin * 0.65));
  const s1105 = Math.max(s0900, score0to100 - 4);
  const s1106 = score0to100;
  const s1108 = postTurnScore0to100;

  return {
    score0to100,
    postTurnScore0to100,
    tier,
    tierBadge,
    personalBaselineB0: {
      restingSclMicroS: 1.45,
      restingHrBpm: 81.5,
      restingRmssdMs: 38.2,
      currentTonicDriftZ: Number(params.currentTonicDriftZ.toFixed(2)),
    },
    sleepDebtInitScore,
    excessArousalAucZMin: Number(params.excessArousalAucZMin.toFixed(1)),
    restRecoveryZMin: Number(params.restRecoveryZMin.toFixed(1)),
    netAccumulatedZMin,
    deltaThresholdCumZ,
    stereotypyLinearMultiplier,
    meltdownRiskMultiplier,
    intradaySparkline: [
      {
        timeLabel: "09:00",
        eventTag: ["Arrival (Sleep B₀)", "등원 기저치(B₀)"],
        score0to100: s0900,
        tonicEdaDriftZ: params.sleepTag === "under_6h" ? 0.45 : 0.1,
      },
      {
        timeLabel: "09:45",
        eventTag: ["Group Circle", "오전 집단활동"],
        score0to100: s0945,
        tonicEdaDriftZ: Number((params.currentTonicDriftZ * 0.45).toFixed(2)),
      },
      {
        timeLabel: "10:30",
        eventTag: ["Free Play / Recovery", "자유놀이·부분회복"],
        score0to100: s1030,
        tonicEdaDriftZ: Number((params.currentTonicDriftZ * 0.68).toFixed(2)),
      },
      {
        timeLabel: "11:05:40",
        eventTag: ["Cleanup Pre-Transition", "정리 전환 직전"],
        score0to100: s1105,
        tonicEdaDriftZ: Number((params.currentTonicDriftZ * 0.9).toFixed(2)),
      },
      {
        timeLabel: "11:06:00",
        eventTag: ["Current Observation", "현재 관찰 시점"],
        score0to100: s1106,
        tonicEdaDriftZ: Number(params.currentTonicDriftZ.toFixed(2)),
      },
      {
        timeLabel: "11:06:09",
        eventTag: ["Post-Turn Carryover", "발화 직후 누적치"],
        score0to100: s1108,
        tonicEdaDriftZ: Number(postResidual.toFixed(2)),
      },
    ],
    clinicalNote: [
      `Relative to personal baseline B₀ (SCL 1.45 µS, HR 81.5 bpm, RMSSD 38.2 ms), unrecovered arousal integral is ${netAccumulatedZMin} z·min (Sleep init ${sleepDebtInitScore} + AUC ${params.excessArousalAucZMin.toFixed(1)} − Recovery ${params.restRecoveryZMin.toFixed(1)}). At ${score0to100}/100, baseline anxiety elevates self-regulatory stereotypy (${stereotypyLinearMultiplier}) and meltdown trigger risk (${meltdownRiskMultiplier}), sensitizing threshold by ΔT_cum = ${deltaThresholdCumZ.toFixed(2)} z.`,
      `개인 기본값 B₀(안정 피부전도 1.45 µS, 심박 81.5 bpm, RMSSD 38.2 ms) 대비 미회복 초과 각성 적분은 ${netAccumulatedZMin} z·min(수면부채 초기값 ${sleepDebtInitScore} + 초과적분 ${params.excessArousalAucZMin.toFixed(1)} − 휴식감쇠 ${params.restRecoveryZMin.toFixed(1)})입니다. 현재 누적 부하 ${score0to100}/100에서는 기저 불안 상승으로 상동·감각추구 빈도(${stereotypyLinearMultiplier})와 멜트다운 전이 위험(${meltdownRiskMultiplier})이 커져 유효 임계치를 ΔT_cum = ${deltaThresholdCumZ.toFixed(2)} z 자동 민감화합니다.`,
    ],
  };
}

export interface CaseMetadata {
  caseId: CaseTrackId;
  bottleneckArchetype: LearningBottleneckArchetype;
  archetypeBadge: [string, string];
  childAlias: [string, string];
  switcherPillLabel: [string, string];
  shortChipLabel: [string, string];
  trackLabel: [string, string];
  language: "en" | "ko";
  ageYearsMonths: string;
  clinicalObservationScope: [string, string];
  teacherPromptText: {
    en: string;
    ko: string;
  };
  verifiedSyntaxStage: [string, string];
  verifiedPhonologyStage: [string, string];
  corpusPatternReference: [string, string];
  dailyModifiers: {
    sleepHours: number;
    sleepTag: "under_6h" | "normal_8h";
    sleepDescription: [string, string];
    sensoryLoad: "noisy_transition" | "quiet_room";
    afternoonFatigue: "afternoon_fatigue" | "rested";
  };
}

export interface PopulationBaseModelSpec {
  modelId: string;
  modelName: [string, string];
  trainingCohortNote: [string, string];
  fixedThresholdZ: number;
  defaultWeights: {
    watch_eda_slope: number;
    watch_hr_median: number;
    watch_motion_var: number;
    h10_rr_rmssd: number;
    muse_frontal_theta: number;
    muse_beta_alpha_ratio: number;
    muse_alpha_erd: number;
  };
  baselineDecisionOnSnapshot: "unflagged_or_sensory_misclassification";
  missExplanation: [string, string];
}

export interface MorningTimelineComparisonWindow {
  windowId: "sensory_1042" | "meltdown_1055" | "missed_preoverload_110540";
  timeLabelKst: string;
  categoryLabel: [string, string];
  motionVarZ: number;
  edaSlopeZ: number;
  hrMedianZ: number;
  populationScoreZ: number;
  calibratedScoreZ: number;
  baseModelOutcome: "correct_sensory" | "correct_meltdown" | "missed_false_negative";
  outcomeBadge: [string, string];
  summary: [string, string];
}

export interface MorningMissedSlicePoint {
  timeKst: string;
  cursorOffsetSec: number;
  watchEdaSlopeZ: number;
  watchHrMedianZ: number;
  watchMotionVarZ: number;
  h10RmssdContextZ: number;
  populationCompositeZ: number;
  calibratedCompositeZ: number;
}

export interface MorningMissedWindowSnapshot {
  snapshotId: string;
  capturedWindowKst: string;
  cursorRangeSec: [number, number];
  parentGroundTruthLabel: [string, string];
  comparisonWindows: MorningTimelineComparisonWindow[];
  slicePoints: MorningMissedSlicePoint[];
  extractedHypothesisReport: [string, string];
}

export interface BiometricTimeSlicePoint {
  tSec: number;
  phase:
    | "1_pre_prompt_baseline"
    | "2_post_stimulus_alpha_erd"
    | "3_silence_1p8s_frontal_theta"
    | "4_misarticulation_beta_eda_spike"
    | "5_post_utterance_5s_residual";
  watchEdaSlopeZ: number;
  watchHrMedianZ: number;
  watchMotionVarZ: number;
  h10RmssdContextZ: number;
  museFrontalThetaZ: number;
  museBetaAlphaRatioZ: number;
  museAlphaErdZ: number;
  cumulativeStressScore: number;
}

export interface AfternoonAudioSubSegment {
  id: string;
  label: [string, string];
  phoneticTarget: string;
  startSec: number;
  endSec: number;
  linkedStage: 1 | 2 | 3 | 4 | 5;
}

export interface AfternoonCorpusSynchronizedStream {
  streamId: string;
  capturedTimeKst: string;
  audioFileRelativePath: string;
  voiceEngineNote: [string, string];
  teacherPromptText: {
    en: string;
    ko: string;
  };
  transcriptDisplay: string;
  phoneticRealization: string;
  audioDurationSec: number;
  audioSegments: {
    silenceLatencySec: [number, number];
    hesitationFillerSec: [number, number];
    carrierAndFalseStartSec: [number, number];
    codaTargetEffortSec: [number, number];
    postUtteranceWindowSec: [number, number];
  };
  subSegments: AfternoonAudioSubSegment[];
  stageAnnotations: {
    stage: 1 | 2 | 3 | 4 | 5;
    windowLabel: string;
    title: [string, string];
    metricHighlight: [string, string];
    clinicalMeaning: [string, string];
  }[];
  groundTruthParentTeacherLabel: [string, string];
  series: BiometricTimeSlicePoint[];
}

export interface PersonalizedAdapterWeights {
  adapterId: string;
  calibratedFromSnapshotId: string;
  routedPhenotypeCode: "Phenotype-A · Autonomic-Transition" | "Candidate Phenotype-D · Syntax-Phonology Dual Load";
  secondaryExpansionCode: "Candidate Phenotype-D · Syntax-Phonology Dual Load";
  deltaThresholdZ: {
    watch_eda_slope: number;
    watch_hr_median: number;
    muse_frontal_theta: number;
    muse_beta_alpha_ratio: number;
  };
  calibratedThresholdZ: {
    watch_eda_slope: number;
    watch_hr_median: number;
    muse_frontal_theta: number;
    muse_beta_alpha_ratio: number;
  };
  deltaWeights: {
    watch_eda_slope: number;
    watch_hr_median: number;
    watch_motion_var: number;
    h10_rr_rmssd_context: number;
    muse_frontal_theta: number;
    muse_beta_alpha_ratio: number;
  };
  calibratedWeights: {
    watch_eda_slope: number;
    watch_hr_median: number;
    watch_motion_var: number;
    h10_rr_rmssd_context: number;
    muse_frontal_theta: number;
    muse_beta_alpha_ratio: number;
  };
  beforeVsAfterSummary: {
    populationCompositeZ: number;
    calibratedCompositeZ: number;
    decisionFlip: [string, string];
  };
}

export interface CaseProfileRecord {
  badge: [
    "Literature-Aligned Synthetic Example (No Real Child PII)",
    "문헌 일치 합성 시계열 예시 (실제 아동 음성·개인정보 무사용)",
  ];
  metadata: CaseMetadata;
  cumulativeStress: CumulativeStressLoadResult;
  populationBaseModel: PopulationBaseModelSpec;
  morningMissedWindowSnapshot: MorningMissedWindowSnapshot;
  personalizedAdapter: PersonalizedAdapterWeights;
  afternoonStream: AfternoonCorpusSynchronizedStream;
  missedWindowSnapshot: AfternoonCorpusSynchronizedStream;
}

export const ALL_CASE_IDS: CaseTrackId[] = [
  "EN-01",
  "EN-02",
  "EN-03",
  "EN-04",
  "EN-05",
  "KO-01",
  "KO-02",
  "KO-03",
  "KO-04",
  "KO-05",
];

function archetypeForCase(trackId: CaseTrackId): LearningBottleneckArchetype {
  if (trackId.endsWith("01")) return "01_overload_refusal";
  if (trackId.endsWith("02")) return "02_syntax_comprehension";
  if (trackId.endsWith("03")) return "03_lexical_retrieval";
  if (trackId.endsWith("04")) return "04_phonological_motor";
  return "05_dual_load_carryover";
}

/**
 * Generates customized 5-channel biometric + cumulative stress time-series (-3.0s to +9.0s)
 * tailored to each of the 5 learning bottleneck archetypes (EN-01..05, KO-01..05).
 */
export function generateLiteratureAlignedSeries(trackId: CaseTrackId): BiometricTimeSlicePoint[] {
  const archetype = archetypeForCase(trackId);
  const isEn = trackId.startsWith("EN");
  const points: BiometricTimeSlicePoint[] = [];

  for (let step = -6; step <= 18; step++) {
    const tSec = Number((step * 0.5).toFixed(1));
    let phase: BiometricTimeSlicePoint["phase"] =
      tSec < 0
        ? "1_pre_prompt_baseline"
        : tSec <= 0.5
          ? "2_post_stimulus_alpha_erd"
          : tSec <= 1.8
            ? "3_silence_1p8s_frontal_theta"
            : tSec <= 4.0
              ? "4_misarticulation_beta_eda_spike"
              : "5_post_utterance_5s_residual";

    let eda = 0.6;
    let hr = 0.45;
    let motion = -0.4;
    let rmssd = -1.8;
    let theta = 0.7;
    let betaAlpha = 0.8;
    let alphaErd = -0.9;
    let cumScore = 30;

    if (archetype === "01_overload_refusal") {
      // 01: High Cumulative Stress (84/100) + Pre-Prompt Overload Refusal ("... uh-uh, no..." / "... 으응, 안 해...")
      if (tSec < 0) {
        eda = 2.35; // Already above calibrated T=+1.60z BEFORE prompt!
        hr = 1.45;
        motion = 0.35;
        rmssd = -6.8;
        theta = 1.88;
        betaAlpha = 2.18;
        alphaErd = -0.42;
        cumScore = 84;
      } else if (tSec <= 0.5) {
        eda = 2.46;
        hr = 1.55;
        motion = 0.75;
        rmssd = -7.2;
        theta = 2.02;
        betaAlpha = 2.35;
        alphaErd = -0.55; // Weak attentional registration due to sensory defensive block
        cumScore = 85;
      } else if (tSec <= 1.8) {
        eda = 2.62;
        hr = 1.68;
        motion = 1.15; // Turning head / ear cover + sigh
        rmssd = -7.8;
        theta = 2.12;
        betaAlpha = 2.48;
        alphaErd = -0.6;
        cumScore = 86;
      } else if (tSec <= 4.0) {
        eda = 2.75;
        hr = 1.72;
        motion = 0.95;
        rmssd = -8.2;
        theta = 2.15;
        betaAlpha = 2.52;
        alphaErd = -0.58;
        cumScore = 92;
      } else {
        const decay = (tSec - 4.0) / 5.0;
        eda = 2.72 - 0.12 * decay; // Remains at +2.60z (unrecovered)
        hr = 1.65 - 0.1 * decay;
        motion = 0.6;
        rmssd = -7.9;
        theta = 1.95;
        betaAlpha = 2.25;
        alphaErd = -0.5;
        cumScore = 99; // Matches computeCumulativeStressLoad postTurnScore0to100 (84 -> 99/100)
      }
    } else if (archetype === "02_syntax_comprehension") {
      // 02: Pure 2-Clause Syntax Comprehension Bottleneck ("... um ... blue one where?" / "... 어 ... 파란 건 어디요?")
      // Calm cumulative stress (28/100), isolated Frontal Theta surge (+2.25z) during 1.8s silence, intact phonology (Beta/Alpha low +1.28z), recovers after query
      if (tSec < 0) {
        eda = 0.48;
        hr = 0.35;
        motion = -0.38;
        rmssd = -1.2;
        theta = 0.52;
        betaAlpha = 0.62;
        alphaErd = -0.75;
        cumScore = 28;
      } else if (tSec <= 0.5) {
        eda = 0.55;
        hr = 0.48;
        motion = -0.35;
        rmssd = -1.6;
        theta = 1.12;
        betaAlpha = 0.88;
        alphaErd = -1.92; // Clear attentional intake
        cumScore = 28;
      } else if (tSec <= 1.8) {
        const p = Math.min(1, (tSec - 0.5) / 1.0);
        eda = 0.72 + 0.92 * p; // Reaches +1.64z
        hr = 0.58 + 0.35 * p;
        motion = -0.44;
        rmssd = -2.2 - 1.8 * p;
        theta = 1.48 + 0.77 * p; // Isolated Frontal Theta surge to +2.25z!
        betaAlpha = 0.95 + 0.32 * p; // Beta/Alpha stays moderate (+1.27z < T)
        alphaErd = -2.18;
        cumScore = 30;
      } else if (tSec <= 4.0) {
        eda = 1.65;
        hr = 0.88;
        motion = -0.25;
        rmssd = -3.8;
        theta = 1.92;
        betaAlpha = 1.28; // Intact pronunciation ("blue one where?" / "파란 건 어디요?") -> no articulatory motor spike!
        alphaErd = -1.75;
        cumScore = 28;
      } else {
        const decay = (tSec - 4.0) / 5.0;
        eda = 1.55 - 0.43 * decay; // Recovers to +1.12z (< T +1.60z)
        hr = 0.78 - 0.25 * decay;
        motion = -0.2;
        rmssd = -3.2 + 1.4 * decay;
        theta = 1.45 - 0.55 * decay;
        betaAlpha = 1.1 - 0.35 * decay;
        alphaErd = -1.2 + 0.35 * decay;
        cumScore = 25; // Matches computeCumulativeStressLoad postTurnScore0to100 (28 -> 25/100)
      }
    } else if (archetype === "03_lexical_retrieval") {
      // 03: Lexical Retrieval & Word-Finding Bottleneck ("... put it on ... uh ... that thing" / "... 저기 ... 어 ... 그거 위에요")
      // Comprehended syntax, multiple lexical search pauses with sustained Theta (+1.88z) & Beta/Alpha (+1.82z) plateau during noun search, recovers below T
      if (tSec < 0) {
        eda = 0.52;
        hr = 0.38;
        motion = -0.32;
        rmssd = -1.4;
        theta = 0.56;
        betaAlpha = 0.68;
        alphaErd = -0.78;
        cumScore = 33;
      } else if (tSec <= 0.5) {
        eda = 0.6;
        hr = 0.52;
        motion = -0.3;
        rmssd = -1.8;
        theta = 1.02;
        betaAlpha = 0.96;
        alphaErd = -1.86;
        cumScore = 33;
      } else if (tSec <= 1.8) {
        // Starts verb frame ("put it on..." / "저기...") then hits first noun search pause
        const p = Math.min(1, (tSec - 0.5) / 1.0);
        eda = 0.78 + 0.72 * p; // +1.50z
        hr = 0.62 + 0.28 * p;
        motion = -0.28;
        rmssd = -2.4 - 1.4 * p;
        theta = 1.32 + 0.52 * p; // +1.84z lexical search theta
        betaAlpha = 1.25 + 0.52 * p; // +1.77z sustained beta/alpha during word search
        alphaErd = -1.94;
        cumScore = 34;
      } else if (tSec <= 4.0) {
        // Second search pause + deictic substitution ("... uh ... that thing" / "... 어 ... 그거 위에요")
        eda = 1.58;
        hr = 0.92;
        motion = -0.18;
        rmssd = -3.9;
        theta = 1.88; // Sustained lexical retrieval plateau across Stage 3 & Stage 4
        betaAlpha = 1.82;
        alphaErd = -1.82;
        cumScore = 35;
      } else {
        const decay = (tSec - 4.0) / 5.0;
        eda = 1.52 - 0.34 * decay; // Recovers to +1.18z (< T +1.60z)
        hr = 0.82 - 0.22 * decay;
        motion = -0.22;
        rmssd = -3.4 + 1.3 * decay;
        theta = 1.42 - 0.52 * decay;
        betaAlpha = 1.38 - 0.45 * decay;
        alphaErd = -1.25 + 0.35 * decay;
        cumScore = 30;
      }
    } else if (archetype === "04_phonological_motor") {
      // 04: Specific Phoneme Articulatory Motor Bottleneck ("w-wabbit... rabbit" / "노... 놀이터")
      // Immediate onset (0.45s), Frontal Theta stays LOW (+0.65..0.95z < T), localized Beta/Alpha spike (+2.18z) & mild EDA (+1.55z) during phoneme production, fast recovery (+1.05z)
      if (tSec < 0) {
        eda = 0.5;
        hr = 0.36;
        motion = -0.35;
        rmssd = -1.1;
        theta = 0.48;
        betaAlpha = 0.6;
        alphaErd = -0.7;
        cumScore = 29;
      } else if (tSec <= 0.5) {
        eda = 0.58;
        hr = 0.48;
        motion = -0.3;
        rmssd = -1.5;
        theta = 0.65; // Low Theta: no syntax comprehension bottleneck!
        betaAlpha = 1.25; // Fast motor preparation at 0.45s
        alphaErd = -1.78;
        cumScore = 29;
      } else if (tSec <= 1.8) {
        // "w-wabbit" / "노..." initial phoneme block & gliding
        eda = 1.38;
        hr = 0.78;
        motion = -0.22;
        rmssd = -3.2;
        theta = 0.88; // Still well below Theta threshold (+1.65z)
        betaAlpha = isEn ? 2.18 : 2.15; // High Beta/Alpha motor articulation spike!
        alphaErd = -1.55;
        cumScore = 30;
      } else if (tSec <= 4.0) {
        // Self-repaired target "rabbit" / "놀이터"
        eda = 1.55; // Peaks just below +1.60z overload threshold
        hr = 0.85;
        motion = -0.2;
        rmssd = -3.6;
        theta = 0.92;
        betaAlpha = 2.08;
        alphaErd = -1.48;
        cumScore = 31;
      } else {
        const decay = (tSec - 4.0) / 5.0;
        eda = 1.42 - 0.37 * decay; // Rapidly recovers to +1.05z (< T +1.60z)
        hr = 0.74 - 0.24 * decay;
        motion = -0.25;
        rmssd = -2.8 + 1.1 * decay;
        theta = 0.72 - 0.18 * decay;
        betaAlpha = 1.35 - 0.55 * decay;
        alphaErd = -1.05 + 0.3 * decay;
        cumScore = 26;
      }
    } else {
      // 05: Dual Syntax + Phonology Load + High Cumulative Stress Carryover ("... um ... on the sh-shef?" / "... 어 ... 서, 선반 위요?")
      if (tSec < 0) {
        eda = 0.6;
        hr = 0.44 + 0.03 * Math.sin(tSec);
        motion = -0.42;
        rmssd = -1.8;
        theta = 0.68;
        betaAlpha = 0.78;
        alphaErd = -0.85;
        cumScore = 78;
      } else if (tSec <= 0.5) {
        eda = 0.65;
        hr = 0.62;
        motion = -0.38;
        rmssd = -2.2;
        theta = 1.05;
        betaAlpha = 1.08;
        alphaErd = -1.95;
        cumScore = 79;
      } else if (tSec <= 1.8) {
        const progress = Math.min(1, (tSec - 0.5) / 1.0);
        eda = 1.1 + 2.6 * progress; // Reaches +3.70 z
        hr = 0.75 + 0.45 * progress;
        motion = -0.45;
        rmssd = -3.2 - 4.3 * progress; // Reaches -7.5 z
        theta = 1.35 + 0.75 * progress; // Reaches +2.10 z
        betaAlpha = 1.45 + 0.85 * progress; // Reaches +2.30 z
        alphaErd = -2.2;
        cumScore = Math.round(80 + 5 * progress);
      } else if (tSec <= 4.0) {
        const inTargetCoda = tSec >= 2.7;
        eda = inTargetCoda ? 4.0 : 3.75; // Peaks at +4.00 z
        hr = inTargetCoda ? 1.35 : 1.18;
        motion = -0.32;
        rmssd = inTargetCoda ? -10.0 : -8.2;
        theta = inTargetCoda ? 1.9 : 2.05;
        betaAlpha = inTargetCoda ? (isEn ? 2.32 : 2.28) : 2.1;
        alphaErd = -1.9;
        cumScore = inTargetCoda ? 91 : 88;
      } else {
        const decay = (tSec - 4.0) / 5.0;
        eda = 3.55 - 1.15 * decay; // Settles at +2.40 z (>= T +1.60 z!)
        hr = 1.25 - 0.3 * decay;
        motion = -0.25;
        rmssd = -8.4 + 2.2 * decay;
        theta = 1.8 - 0.3 * decay;
        betaAlpha = 1.95 - 0.25 * decay;
        alphaErd = -1.65 + 0.25 * decay;
        cumScore = 93; // Escalates to 93/100 critical carryover (matches computeCumulativeStressLoad postTurnScore0to100 = 93)!
      }
    }

    points.push({
      tSec,
      phase,
      watchEdaSlopeZ: Number(eda.toFixed(2)),
      watchHrMedianZ: Number(hr.toFixed(2)),
      watchMotionVarZ: Number(motion.toFixed(2)),
      h10RmssdContextZ: Number(rmssd.toFixed(2)),
      museFrontalThetaZ: Number(theta.toFixed(2)),
      museBetaAlphaRatioZ: Number(betaAlpha.toFixed(2)),
      museAlphaErdZ: Number(alphaErd.toFixed(2)),
      cumulativeStressScore: cumScore,
    });
  }

  return points;
}

const SHARED_POPULATION_BASE_MODEL: PopulationBaseModelSpec = {
  modelId: "pop-base-v1",
  modelName: [
    "Standard Population Base Model (Pre-trained on synthetic cohort · fixed +2.00 z cutoff, w = 1.00x, No Cumulative Stress)",
    "표준 집단 베이스 모델 (합성 코호트 사전 학습 · 보정 전 +2.00 z 고정 임계선, 가중치 1.00x, 누적 스트레스 미반영)",
  ],
  trainingCohortNote: [
    "Accurately classifies overt Sensory Seeking (high motion + low EDA) and acute gross Meltdown, but misses low-motion pre-overload under high cumulative stress.",
    "외현적 감각추구(고움직임+저EDA)와 급성 멜트다운은 정상 구분하지만, 고누적 스트레스·수면 부족 상태에서 움직임 없이 진행되는 전조 과부하 구간은 놓침(False Negative).",
  ],
  fixedThresholdZ: 2.0,
  defaultWeights: {
    watch_eda_slope: 1.0,
    watch_hr_median: 1.0,
    watch_motion_var: 1.0,
    h10_rr_rmssd: 1.0,
    muse_frontal_theta: 1.0,
    muse_beta_alpha_ratio: 1.0,
    muse_alpha_erd: 1.0,
  },
  baselineDecisionOnSnapshot: "unflagged_or_sensory_misclassification",
  missExplanation: [
    "During the 11:05:40–11:06:00 morning transition, low physical motion (-0.42 z) diluted the unweighted population composite score to +1.78 z (< +2.00 z cutoff), causing a False Negative before the cleanup crisis.",
    "오전 11:05:40–11:06:00 정리 전환 전조 구간에서 움직임이 거의 없는 상태(-0.42 z)가 비가중 평균에 섞이면서 표준 모델 복합 점수가 +1.78 z(< +2.00 z)에 머물러 전조 과부하를 놓쳤습니다(False Negative).",
  ],
};

function buildMorningSnapshot(caseId: CaseTrackId): MorningMissedWindowSnapshot {
  const isEn = caseId.startsWith("EN");
  const childName = isEn ? "Leo" : "지우";
  return {
    snapshotId: `morning-snap-${caseId.toLowerCase()}-110540`,
    capturedWindowKst: "11:05:40–11:06:00 KST (Step 1 Morning Pre-Transition Slice)",
    cursorRangeSec: [-20, 0],
    parentGroundTruthLabel: [
      "Parent + Behavior Therapist Field Label: Pre-Meltdown Autonomic Overload under <6h sleep & cumulative stress (Silent palmar EDA surge with stillness)",
      "부모·행동치료사 실생활 라벨: 수면 부족(<6시간) 및 누적 스트레스 상태의 멜트다운 전조 과부하 (정리 바구니 제시 시 움직임 없이 손바닥 땀 기울기가 먼저 급등)",
    ],
    comparisonWindows: [
      {
        windowId: "sensory_1042",
        timeLabelKst: "10:42:15 KST",
        categoryLabel: ["Overt Sensory Seeking Play", "외현적 감각추구 놀이 구간"],
        motionVarZ: 2.35,
        edaSlopeZ: 0.48,
        hrMedianZ: 1.15,
        populationScoreZ: 0.82,
        calibratedScoreZ: 0.76,
        baseModelOutcome: "correct_sensory",
        outcomeBadge: ["Base Model: ✓ Sensory Seeking (Correct)", "표준 모델: ✓ 감각추구 정상 분류"],
        summary: [
          "High acceleration variance (+2.35 z) with stable palmar EDA (+0.48 z) correctly separated as benign sensory play.",
          "높은 신체 가속도 분산(+2.35 z)과 안정적인 EDA(+0.48 z)가 나타나 표준 모델도 감각추구 놀이로 정확히 구분함.",
        ],
      },
      {
        windowId: "meltdown_1055",
        timeLabelKst: "10:55:10 KST",
        categoryLabel: ["Acute Overt Distress Reference", "전형적 급성 외현 과부하 참조 구간"],
        motionVarZ: 1.95,
        edaSlopeZ: 3.85,
        hrMedianZ: 2.4,
        populationScoreZ: 2.88,
        calibratedScoreZ: 3.62,
        baseModelOutcome: "correct_meltdown",
        outcomeBadge: ["Base Model: ✓ Gross Overload (Correct, Late)", "표준 모델: ✓ 외현 폭발 뒤늦게 검출"],
        summary: [
          "Once overt distress already erupted (+2.88 z >= +2.00 z), the standard model flagged it, but too late for preventive scaffolding.",
          "이미 외현적 폭발이 일어난 뒤(+2.88 z >= +2.00 z)에는 표준 모델도 경보를 울리나, 사전 예방 개입 시점을 놓침.",
        ],
      },
      {
        windowId: "missed_preoverload_110540",
        timeLabelKst: "11:05:40–11:06:00 KST",
        categoryLabel: ["Silent Pre-Meltdown Window (Sliced for Adapter)", "무동작 전조 과부하 구간 (스냅샷 추출 대상)"],
        motionVarZ: -0.42,
        edaSlopeZ: 3.7,
        hrMedianZ: 0.9,
        populationScoreZ: 1.78,
        calibratedScoreZ: 2.94,
        baseModelOutcome: "missed_false_negative",
        outcomeBadge: ["Base Model: ✗ Missed (+1.78z < +2.00z) → Sliced!", "표준 모델: ✗ 미검출(+1.78z < +2.00z) → 스냅샷 추출!"],
        summary: [
          "Still body (-0.42 z) masked the steep palmar EDA surge in the unweighted population average (+1.78 z). Slicing this 20s array generates the Personalized Adapter (EDA T=+1.60z, w=1.45x).",
          "움직임이 멈춘 상태(-0.42 z)가 비가중 평균을 희석시켜 표준 모델(+1.78 z < +2.00 z)이 놓친 구간입니다. 이 20초 시계열 조각을 추출해 개인화 어댑터(EDA T=+1.60z, w=1.45x)를 생성합니다.",
        ],
      },
    ],
    slicePoints: [
      {
        timeKst: "11:05:40",
        cursorOffsetSec: -20,
        watchEdaSlopeZ: 1.12,
        watchHrMedianZ: 0.35,
        watchMotionVarZ: -0.35,
        h10RmssdContextZ: -2.4,
        populationCompositeZ: 0.94,
        calibratedCompositeZ: 1.48,
      },
      {
        timeKst: "11:05:45",
        cursorOffsetSec: -15,
        watchEdaSlopeZ: 1.68,
        watchHrMedianZ: 0.52,
        watchMotionVarZ: -0.4,
        h10RmssdContextZ: -4.1,
        populationCompositeZ: 1.28,
        calibratedCompositeZ: 2.04,
      },
      {
        timeKst: "11:05:50",
        cursorOffsetSec: -10,
        watchEdaSlopeZ: 2.34,
        watchHrMedianZ: 0.68,
        watchMotionVarZ: -0.44,
        h10RmssdContextZ: -5.8,
        populationCompositeZ: 1.54,
        calibratedCompositeZ: 2.48,
      },
      {
        timeKst: "11:05:55",
        cursorOffsetSec: -5,
        watchEdaSlopeZ: 3.7,
        watchHrMedianZ: 0.9,
        watchMotionVarZ: -0.42,
        h10RmssdContextZ: -7.5,
        populationCompositeZ: 1.78,
        calibratedCompositeZ: 2.94,
      },
      {
        timeKst: "11:06:00",
        cursorOffsetSec: 0,
        watchEdaSlopeZ: 4.0,
        watchHrMedianZ: 1.1,
        watchMotionVarZ: -0.38,
        h10RmssdContextZ: -10.0,
        populationCompositeZ: 1.89,
        calibratedCompositeZ: 3.18,
      },
    ],
    extractedHypothesisReport: [
      `Hypothesis Derived from Morning Slice (11:05:40–11:06:00): Under <6h fragmented sleep and elevated cumulative stress above B₀, ${isEn ? "Leo" : "Jiwoo"} exhibits stillness-coupled sympathetic surge (EDA slope +3.70 z with motion -0.42 z) 30 seconds before overt distress. Lowering Watch EDA threshold by ΔT = -0.40 z (to T = +1.60 z) and raising weight by Δw = +0.45 (to w = 1.45x) flips the missed window from +1.78 z to +2.94 z and provides the reference lens for Step 3 afternoon speech tasks.`,
      `오전 스냅샷(11:05:40–11:06:00) 기반 도출 가설: 개인 기본값(B₀) 대비 누적 스트레스가 상승한 상태에서 ${childName}는 외현적 저항 30초 전에 신체 정지(-0.42 z)를 동반한 피부전도 급등(+3.70 z)을 보입니다. EDA 임계치를 ΔT = -0.40 z 낮추고(T = +1.60 z) 가중치를 Δw = +0.45 높여(w = 1.45x) 미검출 구간(+1.78 z → +2.94 z)을 포착하며, 이 어댑터를 오후 Step 3 언어 코퍼스 스트림의 참조 기준선으로 전달합니다.`,
    ],
  };
}

function buildPersonalizedAdapter(caseId: CaseTrackId): PersonalizedAdapterWeights {
  return {
    adapterId: `adapter-${caseId.toLowerCase()}-morning-to-afternoon`,
    calibratedFromSnapshotId: `morning-snap-${caseId.toLowerCase()}-110540`,
    routedPhenotypeCode: "Phenotype-A · Autonomic-Transition",
    secondaryExpansionCode: "Candidate Phenotype-D · Syntax-Phonology Dual Load",
    deltaThresholdZ: {
      watch_eda_slope: -0.4,
      watch_hr_median: -0.3,
      muse_frontal_theta: -0.35,
      muse_beta_alpha_ratio: -0.35,
    },
    calibratedThresholdZ: {
      watch_eda_slope: 1.6,
      watch_hr_median: 1.7,
      muse_frontal_theta: 1.65,
      muse_beta_alpha_ratio: 1.65,
    },
    deltaWeights: {
      watch_eda_slope: +0.45,
      watch_hr_median: +0.25,
      watch_motion_var: -0.15,
      h10_rr_rmssd_context: -0.35,
      muse_frontal_theta: +0.3,
      muse_beta_alpha_ratio: +0.3,
    },
    calibratedWeights: {
      watch_eda_slope: 1.45,
      watch_hr_median: 1.25,
      watch_motion_var: 0.85,
      h10_rr_rmssd_context: 0.65,
      muse_frontal_theta: 1.3,
      muse_beta_alpha_ratio: 1.3,
    },
    beforeVsAfterSummary: {
      populationCompositeZ: 1.78,
      calibratedCompositeZ: 2.94,
      decisionFlip: [
        "Population Base Model: +1.78 z (< +2.00 z, Missed) → Morning Calibrated Adapter (EDA T = +1.60 z, w = 1.45x): +2.94 z (Captured & Carried Over to Step 3)",
        "표준 베이스 모델: +1.78 z (< +2.00 z, 미검출) → 오전 보정 어댑터(EDA T = +1.60 z, w = 1.45x): +2.94 z (전조 포착 및 Step 3 오후 수업으로 전달)",
      ],
    },
  };
}

interface CaseTemplateSpec {
  caseId: CaseTrackId;
  lang: "en" | "ko";
  archetype: LearningBottleneckArchetype;
  archetypeBadge: [string, string];
  shortChipLabel: [string, string];
  switcherPillLabel: [string, string];
  trackLabel: [string, string];
  sleepTag: "under_6h" | "normal_8h";
  excessAucZMin: number;
  restRecoveryZMin: number;
  tonicDriftZ: number;
  postResidualEdaZ: number;
  verifiedSyntaxStage: [string, string];
  verifiedPhonologyStage: [string, string];
  transcriptDisplay: string;
  phoneticRealization: string;
  audioDurationSec: number;
  subSegments: AfternoonAudioSubSegment[];
  stageAnnotations: AfternoonCorpusSynchronizedStream["stageAnnotations"];
  groundTruthLabel: [string, string];
}

const STANDARD_TEACHER_PROMPT = {
  en: "Put the red block in the box, then place the blue block on the shelf.",
  ko: "빨간 블록을 상자에 넣고, 파란 블록을 선반 위에 놓아 주세요.",
};

const CASE_TEMPLATES: CaseTemplateSpec[] = [
  // =========================================================================
  // 01: Cumulative Stress Overload Refusal (EN-01, KO-01)
  // =========================================================================
  {
    caseId: "EN-01",
    lang: "en",
    archetype: "01_overload_refusal",
    archetypeBadge: ["01 · Pre-Prompt Cumulative Stress Overload Refusal", "01 · 누적 스트레스·불안 과부하 거부"],
    shortChipLabel: ["EN-01 · Overload Refusal (84/100)", "EN-01 · 과부하 거부 (84/100)"],
    switcherPillLabel: ["EN-01 (Overload Refusal · 84/100)", "EN-01 (누적 과부하 거부 · 84/100)"],
    trackLabel: [
      "Case EN-01 · Leo · Pre-Prompt Cumulative Stress Overload Refusal ('... uh-uh, no...')",
      "케이스 EN-01 · 레오 · 누적 스트레스 과부하 기반 시작 전 거부 ('... uh-uh, no...')",
    ],
    sleepTag: "under_6h",
    excessAucZMin: 38.4,
    restRecoveryZMin: 7.2,
    tonicDriftZ: 0.85,
    postResidualEdaZ: 2.6,
    verifiedSyntaxStage: [
      "Blocked prior to syntactic decoding by pre-existing allostatic overload (Cumulative Stress 84/100, Pre-Prompt EDA +2.35z >= T +1.60z)",
      "자극 제시 전 이미 누적 스트레스(84/100) 및 기저 각성(+2.35z >= T +1.60z) 초과로 구문 해독 진입 전 감각 차단",
    ],
    verifiedPhonologyStage: [
      "Exhalation sigh + low-energy defensive withdrawal vocalization ('... uh-uh, no...')",
      "한숨 섞인 저에너지 방어·거부 발성 ('... uh-uh, no...')",
    ],
    transcriptDisplay: "... uh-uh, no...",
    phoneticRealization: "[0.75s exhalation sigh] → [ʔʌ.ʔʌː] → [0.28s] → [noʊ↘]",
    audioDurationSec: 2.52,
    subSegments: [
      {
        id: "seg_sigh",
        label: ["0.75s Pre-Prompt Overload Sigh", "0.75초 과부하 한숨 및 감각 회피"],
        phoneticTarget: "[0.75s sigh · Pre-EDA +2.35z >= T]",
        startSec: 0.0,
        endSec: 0.75,
        linkedStage: 3,
      },
      {
        id: "seg_uhuh",
        label: ["Defensive Withdrawal ('uh-uh...')", "방어적 거부 발성 ('uh-uh...')"],
        phoneticTarget: "[ʔʌ.ʔʌː] (Cumulative Stress 84/100)",
        startSec: 0.75,
        endSec: 1.55,
        linkedStage: 4,
      },
      {
        id: "seg_no",
        label: ["Overload Refusal ('no...')", "회피 단언 ('no...')"],
        phoneticTarget: "[noʊ↘] (EDA +2.75z)",
        startSec: 1.55,
        endSec: 2.52,
        linkedStage: 4,
      },
      {
        id: "seg_residual",
        label: ["+5s Unrecovered Overload Window", "+5초 과부하 지속 · 즉각 휴식 필요"],
        phoneticTarget: "[Residual EDA +2.60z · CumStress 99/100]",
        startSec: 2.52,
        endSec: 9.0,
        linkedStage: 5,
      },
    ],
    stageAnnotations: [
      {
        stage: 1,
        windowLabel: "-3.0s ~ 0.0s",
        title: ["① Pre-Prompt Already Overloaded (>= T +1.60z)", "① 자극 직전 이미 보정 임계치 초과 (과부하 상태)"],
        metricHighlight: ["Pre-EDA +2.35 z >= T +1.60 z · CumStress 84/100", "자극 전 EDA +2.35 z >= 임계치 +1.60 z · 누적 84/100"],
        clinicalMeaning: [
          "Baseline EDA (+2.35 z) and Cumulative Stress (84/100) exceeded the morning threshold BEFORE the teacher spoke.",
          "선생님이 지시하기 전부터 이미 기저 EDA(+2.35 z)와 누적 스트레스(84/100)가 임계선을 초과한 상태입니다.",
        ],
      },
      {
        stage: 2,
        windowLabel: "0.0s ~ +0.5s",
        title: ["② Weak Alpha ERD (Sensory Gating Block)", "② 알파 억제 미약 (감각 과부하로 청각 유입 차단)"],
        metricHighlight: ["Muse Alpha ERD -0.55 z (Attentional Gate Closed)", "Muse 알파 ERD -0.55 z (청각 자극 수용 불가)"],
        clinicalMeaning: [
          "Minimal alpha suppression shows the child could not take in the verbal stimulus due to autonomic saturation.",
          "자율신경 포화로 인해 지시문 청각 자극 자체가 작업기억으로 유입되지 못했음을 보여줍니다.",
        ],
      },
      {
        stage: 3,
        windowLabel: "+0.5s ~ +1.8s",
        title: ["③ Exhalation Sigh & Head Turn (Defensive Withdrawal)", "③ 한숨 및 고개 돌리기 (감각 방어 회피)"],
        metricHighlight: ["EDA +2.62 z · Motion +1.15 z · Theta +2.12 z", "EDA +2.62 z · 회피 움직임 +1.15 z"],
        clinicalMeaning: [
          "Not a syntax or phonology bottleneck — this is physiological saturation requiring immediate demand reduction.",
          "언어 이해나 발음의 문제가 아니라 생리적 포화에 의한 감각 방어 반응입니다.",
        ],
      },
      {
        stage: 4,
        windowLabel: "+1.8s ~ +4.0s",
        title: ["④ '... uh-uh, no...' (Low-Energy Vocal Refusal)", "④ '... uh-uh, no...' (짧은 거부 발성)"],
        metricHighlight: ["EDA Peak +2.75 z · Beta/Alpha +2.52 z", "피크 EDA +2.75 z · 베타/알파 +2.52 z"],
        clinicalMeaning: [
          "Short refusal vocalization signals the child is trying to prevent a full meltdown.",
          "짧은 거부 발성은 멜트다운 폭발 직전에 보내는 자기보호 신호입니다.",
        ],
      },
      {
        stage: 5,
        windowLabel: "+4.0s ~ +9.0s",
        title: ["⑤ Unrecovered Residual Load (Pause Lesson Immediately)", "⑤ 잔류 과부하 지속 (수업 즉시 중단 및 휴식 카드)"],
        metricHighlight: ["Residual EDA +2.60 z · CumStress 84→99/100", "잔류 EDA +2.60 z · 누적 스트레스 84→99/100"],
        clinicalMeaning: [
          "Pause language testing for 3 minutes and offer a break card until EDA drops below +1.60 z.",
          "언어 과제를 즉시 멈추고 3분간 조용한 휴식 카드를 제공해 각성을 +1.60 z 아래로 낮춰야 합니다.",
        ],
      },
    ],
    groundTruthLabel: [
      "Archetype 01 Verified: Pre-Prompt Cumulative Stress Overload Refusal (CumStress 84/100, Pre-EDA +2.35z >= T +1.60z). Action: Sensory break before any language demand.",
      "유형 01 검증: 누적 스트레스(84/100) 및 자극 전 임계 초과(+2.35z >= T +1.60z)로 인한 과부하 거부. 처방: 언어 과제 전 감각 휴식 제공.",
    ],
  },

  // =========================================================================
  // 02: 2-Clause Syntax Comprehension Bottleneck (EN-02)
  // =========================================================================
  {
    caseId: "EN-02",
    lang: "en",
    archetype: "02_syntax_comprehension",
    archetypeBadge: ["02 · 2-Clause Syntax Comprehension & Working-Memory Bottleneck", "02 · 2절 복합 구문 이해·작업기억 병목"],
    shortChipLabel: ["EN-02 · Syntax Comprehension (28/100)", "EN-02 · 2절 구문 이해 병목 (28/100)"],
    switcherPillLabel: ["EN-02 (2-Clause Syntax · 28/100)", "EN-02 (2절 구문 이해 병목 · 28/100)"],
    trackLabel: [
      "Case EN-02 · Leo · Pure 2-Clause Syntax Working-Memory Bottleneck ('... um ... blue one where?')",
      "케이스 EN-02 · 레오 · 순수 2절 구문 작업기억 병목 ('... um ... blue one where?')",
    ],
    sleepTag: "normal_8h",
    excessAucZMin: 18.2,
    restRecoveryZMin: 6.8,
    tonicDriftZ: 0.25,
    postResidualEdaZ: 1.12,
    verifiedSyntaxStage: [
      "1st clause ('red block in box') executed; 2nd spatial clause locative dropped from working memory during 1.8s silence (Theta +2.25z)",
      "1절(‘빨간 블록 상자’) 수행 후 1.8초 침묵 구간에서 2절 처소격 위치어 망각 (전두 세타 단독 급등 +2.25z)",
    ],
    verifiedPhonologyStage: [
      "Intact phonology & clear articulation on clarification question ('blue one where?', Beta/Alpha low +1.28z)",
      "의미 확인 질문(‘blue one where?’)의 음운·조음 산출은 완전히 명료함 (베타/알파 +1.28z 정상 범위)",
    ],
    transcriptDisplay: "... um ... blue one where?",
    phoneticRealization: "[1.80s pause] → [ɐmː] → [0.32s] → [bluː wʌn wɛɹ↗]",
    audioDurationSec: 3.45,
    subSegments: [
      {
        id: "seg_silence",
        label: ["1.80s 2-Clause Working-Memory Silence", "1.80초 2절 구문 작업기억 침묵"],
        phoneticTarget: "[1.80s silence · Isolated Theta +2.25z]",
        startSec: 0.0,
        endSec: 1.8,
        linkedStage: 3,
      },
      {
        id: "seg_um",
        label: ["Comprehension Filler ('um...')", "구문 확인 간투사 ('um...')"],
        phoneticTarget: "[ɐmː] + [0.32s pause]",
        startSec: 1.8,
        endSec: 2.55,
        linkedStage: 4,
      },
      {
        id: "seg_query",
        label: ["Clear Clarification Query ('blue one where?')", "발음 명료·위치 확인 질문 ('blue one where?')"],
        phoneticTarget: "[bluː wʌn wɛɹ↗] (Beta/Alpha low +1.28z)",
        startSec: 2.55,
        endSec: 3.45,
        linkedStage: 4,
      },
      {
        id: "seg_recovery",
        label: ["+5s Rapid Autonomic Recovery", "+5초 질문 후 안정 회복 (+1.12z < T)"],
        phoneticTarget: "[Residual EDA +1.12z < T +1.60z]",
        startSec: 3.45,
        endSec: 9.0,
        linkedStage: 5,
      },
    ],
    stageAnnotations: [
      {
        stage: 1,
        windowLabel: "-3.0s ~ 0.0s",
        title: ["① Calm Baseline & Low Cumulative Stress (28/100)", "① 자극 전 기저 안정 및 낮은 누적 스트레스 (28/100)"],
        metricHighlight: ["EDA +0.48 z < T +1.60 z · CumStress 28/100", "EDA +0.48 z < 임계치 +1.60 z · 누적 28/100"],
        clinicalMeaning: [
          "Calm baseline and low cumulative stress rule out behavioral refusal or anxiety overload.",
          "기저 각성과 누적 스트레스가 모두 낮아 행동적 거부나 불안 과부하가 아님이 명확합니다.",
        ],
      },
      {
        stage: 2,
        windowLabel: "0.0s ~ +0.5s",
        title: ["② Strong Alpha ERD (-1.92z · Attentive Listening)", "② 뚜렷한 알파파 억제 (-1.92z · 지시문 집중 확인)"],
        metricHighlight: ["Muse Alpha ERD -1.92 z · Theta +1.12 z", "Muse 알파 ERD -1.92 z · 정상 주의 집중"],
        clinicalMeaning: [
          "Confirms the child paid full attention to the teacher's two-clause prompt.",
          "선생님의 2단계 지시문을 주의 깊게 경청했음을 확증합니다.",
        ],
      },
      {
        stage: 3,
        windowLabel: "+0.5s ~ +1.8s",
        title: ["③ 1.8s Silence · Isolated Frontal Theta Surge (+2.25z)", "③ 1.8초 침묵 · 전두 세타 단독 급등 (+2.25z, 2절 기억 병목)"],
        metricHighlight: ["Frontal Theta +2.25 z >= T +1.65 z · Beta/Alpha +1.27 z", "전두 세타 +2.25 z 돌파 · 베타/알파 +1.27 z 안정"],
        clinicalMeaning: [
          "Frontal Theta surges alone during the 1.8s pause as the 2nd clause overflows working memory.",
          "1단계 수행 직후 두 번째 절의 위치를 기억해 내려는 1.8초 침묵 동안 전두 세타만 단독으로 급등합니다.",
        ],
      },
      {
        stage: 4,
        windowLabel: "+1.8s ~ +4.0s",
        title: ["④ 'blue one where?' (Clear Articulation, Syntax Query)", "④ 'blue one where?' (조음 부하 없는 구문 확인 질문)"],
        metricHighlight: ["Beta/Alpha +1.28 z (< T) · EDA +1.65 z", "베타/알파 +1.28 z (조음 부하 없음)"],
        clinicalMeaning: [
          "Low Beta/Alpha during speech confirms zero articulation difficulty — purely a 2-clause comprehension bottleneck.",
          "발화 중 베타/알파비가 낮아 발음·조음 운동 병목은 없으며, 순수한 2절 구문 작업기억 병목임이 분리됩니다.",
        ],
      },
      {
        stage: 5,
        windowLabel: "+4.0s ~ +9.0s",
        title: ["⑤ Full Post-Utterance Recovery (+1.12z < T)", "⑤ 질문 후 안정 회복 (+1.12z < T +1.60z)"],
        metricHighlight: ["Residual EDA +1.12 z < T +1.60 z (Recovered)", "잔류 EDA +1.12 z < 임계치 +1.60 z (회복)"],
        clinicalMeaning: [
          "Provide Stair i+1 visual sequence cards ([Box] → [Shelf]) to scaffold 2-clause working memory.",
          "Stair i+1 시각 순서 카드([상자] → [선반])만 받쳐주면 잔류 스트레스 없이 2절 과제를 완수할 수 있습니다.",
        ],
      },
    ],
    groundTruthLabel: [
      "Archetype 02 Verified: Pure 2-Clause Syntax Working-Memory Bottleneck (Isolated Stage ③ Frontal Theta +2.25z, intact Stage ④ phonology). Action: Stair i+1 visual clause cards.",
      "유형 02 검증: 순수 2절 구문 작업기억 병목 (Stage ③ 전두 세타 단독 급등 +2.25z, Stage ④ 조음 정상). 처방: Stair i+1 시각 분절 카드 제시.",
    ],
  },

  // =========================================================================
  // 03: Lexical Retrieval & Word-Finding Bottleneck (EN-03)
  // =========================================================================
  {
    caseId: "EN-03",
    lang: "en",
    archetype: "03_lexical_retrieval",
    archetypeBadge: ["03 · Lexical Retrieval & Word-Finding Bottleneck", "03 · 단어 선택·어휘 인출 병목"],
    shortChipLabel: ["EN-03 · Lexical Retrieval (33/100)", "EN-03 · 단어 선택·인출 병목 (33/100)"],
    switcherPillLabel: ["EN-03 (Lexical Retrieval · 33/100)", "EN-03 (단어 선택·어휘 인출 · 33/100)"],
    trackLabel: [
      "Case EN-03 · Leo · Lexical Retrieval Block & Pronoun Substitution ('... put it on ... uh ... that thing')",
      "케이스 EN-03 · 레오 · 목표 명사 어휘 인출 막힘 및 대명사 우회 ('... put it on ... uh ... that thing')",
    ],
    sleepTag: "normal_8h",
    excessAucZMin: 21.8,
    restRecoveryZMin: 7.0,
    tonicDriftZ: 0.3,
    postResidualEdaZ: 1.18,
    verifiedSyntaxStage: [
      "2-step action intent understood & verb-preposition frame ('put it on...') initiated promptly (0.55s)",
      "2단계 지시 의미 이해 완료 및 동사·전치사 구문 틀(‘put it on...’) 즉각 개시 (0.55초)",
    ],
    verifiedPhonologyStage: [
      "Target noun 'shelf' blocked in lexical access -> two search pauses (0.65s, 0.48s) + deictic replacement ('that thing')",
      "목표 명사(‘shelf’) 어휘 인출 막힘 → 2회 탐색 휴지(0.65초, 0.48초) 후 지시대명사(‘that thing’)로 우회 대체",
    ],
    transcriptDisplay: "... put it on ... uh ... that thing",
    phoneticRealization: "[0.55s] → [pʊt ɪt ɑn] → [0.65s search] → [ʌː] → [0.48s] → [ðæt θɪŋ]",
    audioDurationSec: 3.68,
    subSegments: [
      {
        id: "seg_verb_frame",
        label: ["Prompt Verb Frame ('put it on...')", "동사구 구문 시작 ('put it on...')"],
        phoneticTarget: "[0.55s] → [pʊt ɪt ɑn] (syntax intact)",
        startSec: 0.0,
        endSec: 1.35,
        linkedStage: 3,
      },
      {
        id: "seg_search_pauses",
        label: ["Multi-Pause Noun Search ('... [0.65s] uh [0.48s] ...')", "다발성 어휘 탐색 휴지 ('... uh ...')"],
        phoneticTarget: "[0.65s + ʌː + 0.48s · Theta +1.88z / Beta +1.82z]",
        startSec: 1.35,
        endSec: 2.75,
        linkedStage: 4,
      },
      {
        id: "seg_deictic",
        label: ["Deictic Circumlocution ('that thing')", "대명사 대체 발화 ('that thing')"],
        phoneticTarget: "[ðæt θɪŋ] (noun 'shelf' bypassed)",
        startSec: 2.75,
        endSec: 3.68,
        linkedStage: 4,
      },
      {
        id: "seg_recovery",
        label: ["+5s Recovery Window (+1.18z < T)", "+5초 우회 발화 후 회복 (+1.18z)"],
        phoneticTarget: "[Residual EDA +1.18z < T +1.60z]",
        startSec: 3.68,
        endSec: 9.0,
        linkedStage: 5,
      },
    ],
    stageAnnotations: [
      {
        stage: 1,
        windowLabel: "-3.0s ~ 0.0s",
        title: ["① Calm Pre-Prompt Baseline (+0.52z)", "① 자극 전 기저 안정 (+0.52z · 누적 33/100)"],
        metricHighlight: ["EDA +0.52 z < T +1.60 z · CumStress 33/100", "EDA +0.52 z < 임계치 +1.60 z · 누적 33/100"],
        clinicalMeaning: [
          "Child is calm and cooperative before the prompt.",
          "자극 제시 전 안정적이고 협조적인 각성 상태입니다.",
        ],
      },
      {
        stage: 2,
        windowLabel: "0.0s ~ +0.5s",
        title: ["② Alpha ERD & Fast Syntax Frame Entry", "② 알파 억제 및 구문 틀 즉각 진입 (0.55초)"],
        metricHighlight: ["Muse Alpha ERD -1.86 z · Latency 0.55 s", "Muse 알파 ERD -1.86 z · 초기 지연 0.55초"],
        clinicalMeaning: [
          "Starting 'put it on...' within 0.55s proves the child understood the 2-step instruction.",
          "0.55초 만에 구문 틀을 시작한 것은 지시문 의미를 정확히 이해했음을 뜻합니다.",
        ],
      },
      {
        stage: 3,
        windowLabel: "+0.5s ~ +1.8s",
        title: ["③ Mid-Sentence Noun Retrieval Block (0.65s Pause)", "③ 문장 중간 목표 명사 인출 막힘 (0.65초 탐색 휴지)"],
        metricHighlight: ["Theta +1.84 z · Beta/Alpha +1.77 z (Sustained)", "세타 +1.84 z · 베타/알파 +1.77 z 동반 지속"],
        clinicalMeaning: [
          "Pausing right after 'put it on...' reflects a lexical retrieval block on the noun 'shelf'.",
          "전치사 직후 멈춰 선 것은 ‘선반(shelf)’이라는 명사 어휘 인출이 막혔기 때문입니다.",
        ],
      },
      {
        stage: 4,
        windowLabel: "+1.8s ~ +4.0s",
        title: ["④ '... uh ... that thing' (Deictic Pronoun Circumlocution)", "④ '... uh ... that thing' (지시대명사 우회 대체)"],
        metricHighlight: ["Theta +1.88 z · Beta/Alpha +1.82 z · EDA +1.58 z", "세타 +1.88 z · 베타/알파 +1.82 z 고원 지속"],
        clinicalMeaning: [
          "Replacing 'shelf' with 'that thing' after two search pauses is the classic signature of a word-finding bottleneck.",
          "두 번의 탐색 휴지 끝에 ‘그거(that thing)’로 대체한 것은 전형적인 어휘 선택·인출 병목 패턴입니다.",
        ],
      },
      {
        stage: 5,
        windowLabel: "+4.0s ~ +9.0s",
        title: ["⑤ Safe Recovery (+1.18z) · Offer First-Syllable / Picture Cue", "⑤ 안정 회복 (+1.18z) · 첫 음절·사물 사진 단서 권장"],
        metricHighlight: ["Residual EDA +1.18 z < T +1.60 z", "잔류 EDA +1.18 z < 임계치 +1.60 z"],
        clinicalMeaning: [
          "Provide a picture label or phonemic cue ('sh...') rather than repeating the whole command.",
          "문장 전체를 반복하지 말고 사물 사진이나 첫 음소 단서(‘선...’ / ‘sh...’)만 가볍게 제시하세요.",
        ],
      },
    ],
    groundTruthLabel: [
      "Archetype 03 Verified: Lexical Retrieval & Word-Finding Bottleneck (Multi-pause noun search + deictic substitution 'that thing', sustained Stage ③–④ Theta/Beta plateau). Action: Phonemic/picture cue.",
      "유형 03 검증: 단어 선택·어휘 인출 병목 (명사 탐색 다발 휴지 및 대명사 ‘그거’ 대체, Stage ③–④ 세타·베타 지속). 처방: 첫 음절·그림 단서 제공.",
    ],
  },

  // =========================================================================
  // 04: Specific Phoneme Articulatory Motor Bottleneck (EN-04)
  // =========================================================================
  {
    caseId: "EN-04",
    lang: "en",
    archetype: "04_phonological_motor",
    archetypeBadge: ["04 · Specific Phoneme Articulatory Motor Bottleneck", "04 · 특정 발음·조음 운동 병목"],
    shortChipLabel: ["EN-04 · Phoneme Motor /r/ (29/100)", "EN-04 · 특정 발음 /r/ 병목 (29/100)"],
    switcherPillLabel: ["EN-04 (Phoneme /r/ Motor · 29/100)", "EN-04 (특정 발음 /r/ 조음 · 29/100)"],
    trackLabel: [
      "Case EN-04 · Leo · Isolated Liquid /r/ Gliding & Motor Self-Repair ('w-wabbit... rabbit')",
      "케이스 EN-04 · 레오 · 어두 유음 /r/ 활음화 대치 및 조음 자가 수정 ('w-wabbit... rabbit')",
    ],
    sleepTag: "normal_8h",
    excessAucZMin: 19.4,
    restRecoveryZMin: 6.8,
    tonicDriftZ: 0.22,
    postResidualEdaZ: 1.05,
    verifiedSyntaxStage: [
      "Immediate single-word response (0.45s latency, Frontal Theta low +0.65..0.92z < T) -> zero comprehension or lexical delay",
      "즉각적인 단일 어휘 반응(0.45초, 전두 세타 +0.65..0.92z 안정) → 구문 이해나 어휘 인출 부하 전혀 없음",
    ],
    verifiedPhonologyStage: [
      "Phoneme-specific block on alveolar approximant /r/ -> labial-velar glide substitution ('w-wabbit') before self-repair ('rabbit', Beta/Alpha +2.18z)",
      "어두 유음 /r/ 조음 시 입술 활음화 대치(‘w-wabbit’) 후 혀끝 말림 자가 교정(‘rabbit’, 베타/알파 +2.18z 국소 급등)",
    ],
    transcriptDisplay: "w-wabbit... rabbit",
    phoneticRealization: "[0.45s] → [wəʔ] (150ms) → [ˈwæb.ɪt] (/r/→[w]) → [0.36s] → [ˈɹæb.ɪt]",
    audioDurationSec: 2.95,
    subSegments: [
      {
        id: "seg_fast_onset",
        label: ["0.45s Fast Lexical Access (Low Theta)", "0.45초 즉각 어휘 인출 (세타 안정)"],
        phoneticTarget: "[0.45s onset · Theta +0.65z]",
        startSec: 0.0,
        endSec: 0.45,
        linkedStage: 2,
      },
      {
        id: "seg_glided_wabbit",
        label: ["Liquid /r/ → [w] Gliding ('w-wabbit')", "유음 /r/ → [w] 활음화 ('w-wabbit')"],
        phoneticTarget: "[wəʔ] → [ˈwæb.ɪt] (Beta/Alpha +2.18z)",
        startSec: 0.45,
        endSec: 1.55,
        linkedStage: 3,
      },
      {
        id: "seg_repair_rabbit",
        label: ["Tongue Retroflexion Self-Repair ('rabbit')", "혀끝 조음 자가 교정 ('rabbit')"],
        phoneticTarget: "[0.36s prep] → [ˈɹæb.ɪt] (EDA +1.55z)",
        startSec: 1.55,
        endSec: 2.95,
        linkedStage: 4,
      },
      {
        id: "seg_recovery",
        label: ["+5s Immediate Motor Recovery (+1.05z)", "+5초 조음 완료 후 즉각 회복 (+1.05z)"],
        phoneticTarget: "[Residual EDA +1.05z < T +1.60z]",
        startSec: 2.95,
        endSec: 9.0,
        linkedStage: 5,
      },
    ],
    stageAnnotations: [
      {
        stage: 1,
        windowLabel: "-3.0s ~ 0.0s",
        title: ["① Calm Pre-Prompt Baseline (+0.50z · 29/100)", "① 자극 전 기저 안정 (+0.50z · 누적 29/100)"],
        metricHighlight: ["EDA +0.50 z < T +1.60 z · CumStress 29/100", "EDA +0.50 z < 임계치 +1.60 z · 누적 29/100"],
        clinicalMeaning: [
          "Relaxed baseline prior to single-word naming play.",
          "단일 어휘 명명 놀이 시작 전 편안한 기저 상태입니다.",
        ],
      },
      {
        stage: 2,
        windowLabel: "0.0s ~ +0.5s",
        title: ["② Fast 0.45s Onset & Low Frontal Theta (+0.65z)", "② 0.45초 즉각 반응 및 낮은 전두 세타 (+0.65z)"],
        metricHighlight: ["Latency 0.45 s · Frontal Theta +0.65 z (No Syntax Load)", "지연 0.45초 · 전두 세타 +0.65 z (인지·인출 부하 없음)"],
        clinicalMeaning: [
          "Immediate speech initiation with low Frontal Theta proves comprehension and word retrieval are effortless.",
          "전두 세타 상승 없이 0.45초 만에 발화를 개시하여 이해와 단어 찾기는 전혀 어렵지 않음을 증명합니다.",
        ],
      },
      {
        stage: 3,
        windowLabel: "+0.5s ~ +1.8s",
        title: ["③ 'w-wabbit' · Isolated Beta/Alpha Motor Spike (+2.18z)", "③ 'w-wabbit' · 조음 운동 베타/알파 단독 급등 (+2.18z)"],
        metricHighlight: ["Beta/Alpha +2.18 z >= T +1.65 z · Theta +0.88 z (< T)", "베타/알파 +2.18 z 급등 · 세타 +0.88 z 안정"],
        clinicalMeaning: [
          "High Beta/Alpha with low Theta pinpoints pure articulatory motor effort on the target phoneme /r/.",
          "세타는 낮고 베타/알파비만 급등하여 순수하게 목표 음소(/r/) 조음 운동 계획에서만 부하가 걸렸음을 분리합니다.",
        ],
      },
      {
        stage: 4,
        windowLabel: "+1.8s ~ +4.0s",
        title: ["④ '... rabbit' (Successful Articulatory Self-Repair)", "④ '... rabbit' (혀끝 조음 자가 수정 성공)"],
        metricHighlight: ["Local EDA +1.55 z (< T +1.60 z) · Beta/Alpha +2.08 z", "국소 EDA +1.55 z (< 임계치 +1.60 z)"],
        clinicalMeaning: [
          "When given 0.36s without pressure, the child self-repairs /w/ → /r/ while staying below the overload threshold.",
          "재촉하지 않고 0.36초만 기다려 주면 과부하 임계선(+1.60 z)을 넘지 않고 스스로 /r/ 조음을 수정해 냅니다.",
        ],
      },
      {
        stage: 5,
        windowLabel: "+4.0s ~ +9.0s",
        title: ["⑤ Rapid Recovery (+1.05z) · Keep Phonology Practice Separate", "⑤ 조음 직후 빠른 회복 (+1.05z) · 단일어 놀이 유지"],
        metricHighlight: ["Residual EDA +1.05 z < T +1.60 z (Recovered)", "잔류 EDA +1.05 z < 임계치 +1.60 z (완전 회복)"],
        clinicalMeaning: [
          "Practice target phonemes in calm 1-word play like this, never stacked on top of 2-clause commands.",
          "이처럼 발음 연습은 인지 부하가 없는 단일 어휘 놀이에서 분리해 진행해야 좌절이 쌓이지 않습니다.",
        ],
      },
    ],
    groundTruthLabel: [
      "Archetype 04 Verified: Specific Phoneme Articulatory Motor Bottleneck (Low Theta +0.88z, isolated Stage ③–④ Beta/Alpha +2.18z on /r/, rapid recovery +1.05z). Action: Unpressured 1-word articulation play.",
      "유형 04 검증: 특정 발음·조음 운동 단독 병목 (낮은 세타 +0.88z, /r/ 조음 순간 베타/알파 +2.18z 단독 상승 후 +1.05z 즉시 회복). 처방: 압박 없는 단일어 조음 놀이.",
    ],
  },

  // =========================================================================
  // 05: Dual Syntax + Phonology Load + High Cumulative Stress Carryover (EN-05)
  // =========================================================================
  {
    caseId: "EN-05",
    lang: "en",
    archetype: "05_dual_load_carryover",
    archetypeBadge: [
      "05 · Dual Syntax-Phonology Load + High Cumulative Stress Meltdown Risk (Representative Case)",
      "05 · 구문+조음 이중 부하 + 고누적 스트레스 멜트다운 전이 위험 (대표 사례)",
    ],
    shortChipLabel: ["EN-05 · Dual Load + Carryover (78→93/100 ★)", "EN-05 · 구문+조음 이중부하 (78→93/100 ★)"],
    switcherPillLabel: [
      "EN-05 (Leo · Dual Syntax+/lf/ Load · 78→93/100 ★ Representative Case)",
      "EN-05 (레오 · 구문+/lf/ 이중부하 · 78→93/100 ★ 대표 사례)",
    ],
    trackLabel: [
      "Case EN-05 · Leo (5y 4m) · Representative Track: 2-Clause Spatial Latency + /lf/ Cluster Reduction under High Cumulative Stress (78→93/100)",
      "케이스 EN-05 · 레오(5세 4개월) · 영문 대표 사례 트랙: 고누적 스트레스(78→93/100) 하 2절 구문 지연 + /lf/ 자음군 단순화 이중 부하",
    ],
    sleepTag: "under_6h",
    excessAucZMin: 36.8,
    restRecoveryZMin: 7.4,
    tonicDriftZ: 0.62,
    postResidualEdaZ: 2.4,
    verifiedSyntaxStage: [
      "Mastered 1-clause spatial command ('Put the red block in the box'); working-memory bottleneck on 2nd clause ('then place the blue block on the shelf')",
      "1절 공간 지시(‘빨간 블록을 상자에 넣고’) 수행 완료; 2절 연속 공간 지시(‘파란 블록을 선반 위에 놓아 주세요’)에서 작업기억 병목",
    ],
    verifiedPhonologyStage: [
      "Word-final consonant cluster reduction (/lf/ → [f] in 'shelf' → 'on the sh-shef?') & initial postalveolar fricative prolongation",
      "어말 자음군 단순화(‘shelf’ /ʃɛlf/ → ‘on the sh-shef?’ [ʃɛf], 설측 유음 /l/ 탈락) 및 어두 마찰음 멈칫거림",
    ],
    transcriptDisplay: "... um ... on the sh-shef?",
    phoneticRealization: "[1.80s pause] → [ɐmː] → [0.34s] → [ɑn ðə] (coarticulated) → [ʃːʔ] → [0.14s] → [ʃɛf↗]",
    audioDurationSec: 4.37,
    subSegments: [
      {
        id: "seg_silence",
        label: ["1.80s 2-Clause Working-Memory Latency + Pre-Breath", "1.80초 2절 구문 작업기억 침묵 + 발성 전 미세 흡기"],
        phoneticTarget: "[1.80s silence · Theta +2.10z]",
        startSec: 0.0,
        endSec: 1.8,
        linkedStage: 3,
      },
      {
        id: "seg_filler",
        label: ["Lexical Search Filler ('um...')", "어휘 탐색 머뭇거림 ('um...')"],
        phoneticTarget: "[ɐmː] + [0.34s micro-pause]",
        startSec: 1.8,
        endSec: 2.75,
        linkedStage: 4,
      },
      {
        id: "seg_carrier_sh",
        label: ["Coarticulated Carrier + Fricative Block ('on the sh-')", "자연 연음 전치사구 + 어두 마찰음 막힘 ('on the sh-')"],
        phoneticTarget: "[ɑn ðə] → [ʃːʔ] (145ms cutoff)",
        startSec: 2.75,
        endSec: 3.42,
        linkedStage: 4,
      },
      {
        id: "seg_target_shef",
        label: ["Coda Cluster Reduction ('shef?' · /lf/ → /f/)", "어말 자음군 단순화 ('shef?' · /lf/ → /f/ 유음 탈락)"],
        phoneticTarget: "[ʃɛf↗] (Beta/Alpha +2.32z, EDA +4.00z)",
        startSec: 3.42,
        endSec: 4.03,
        linkedStage: 4,
      },
      {
        id: "seg_residual",
        label: ["+5.0s Post-Utterance Residual Autonomic Window", "발화 종료 후 +5.0초 잔류 자율신경 미회복 구간"],
        phoneticTarget: "[Residual EDA +2.40z >= T +1.60z · CumStress 93/100]",
        startSec: 4.03,
        endSec: 9.0,
        linkedStage: 5,
      },
    ],
    stageAnnotations: [
      {
        stage: 1,
        windowLabel: "-3.0s ~ 0.0s",
        title: ["① Pre-Prompt Momentary Calm (+0.60z < T · Refusal Ruled Out)", "① 자극 직전 일시 안정 (+0.60z < T · 고의적 거부 배제)"],
        metricHighlight: ["Pre-EDA +0.60 z < T +1.60 z · Background CumStress 78/100", "자극 전 EDA +0.60 z < 임계치 +1.60 z · 배경 누적부하 78/100"],
        clinicalMeaning: [
          "Momentary baseline is calm (+0.60 z) after a short break, so the child willingly starts Step 1 — but high cumulative stress (78/100) leaves narrow buffer.",
          "짧은 휴식 직후라 자극 전 순간 각성은 +0.60 z로 안정적이어서 1단계를 성실히 수행하나, 배경 누적 스트레스(78/100)가 높아 여유 폭이 좁습니다.",
        ],
      },
      {
        stage: 2,
        windowLabel: "0.0s ~ +0.5s",
        title: ["② Immediate Post-Stimulus Alpha ERD (Attention Confirmed)", "② 지시 직후 알파파 억제 (주의 집중·청각 지각 확인)"],
        metricHighlight: ["Muse Alpha ERD -1.95 z · Theta +1.05 z", "Muse 알파 억제(ERD) -1.95 z · 청각 자극 정상 유입"],
        clinicalMeaning: [
          "Strong cortical alpha desynchronization confirms the child attended to the teacher’s two-step instruction.",
          "선생님의 2단계 공간 지시문 종료 직후 뚜렷한 알파 탈동기화(-1.95 z)가 나타나 청각 자극에 집중했음을 확인합니다.",
        ],
      },
      {
        stage: 3,
        windowLabel: "+0.5s ~ +1.8s",
        title: ["③ 1.8s Silence · Frontal Theta ERS Surge (2-Clause Syntax Load)", "③ 1.8초 침묵 구간 · 전두 세타 상승 (2절 구문 작업기억 부하)"],
        metricHighlight: ["Frontal Theta +2.10 z · EDA Slope +3.70 z >= T +1.60 z", "전두엽 세타 +2.10 z · EDA 기울기 +3.70 z (임계치 +1.60 z 돌파)"],
        clinicalMeaning: [
          "Holding the 2nd spatial clause ('then place the blue block on the shelf') triggers working-memory overload during the 1.8s silence.",
          "두 번째 절(‘파란 블록을 선반 위에 놓아 주세요’)을 작업기억에 유지·해석하는 1.8초 침묵 동안 전두엽 세타(+2.10 z)와 EDA(+3.70 z)가 급등합니다.",
        ],
      },
      {
        stage: 4,
        windowLabel: "+1.8s ~ +4.0s",
        title: ["④ 'on the sh-shef?' · Beta/Alpha & Local EDA Spike (/lf/ Motor Load)", "④ 'on the sh-shef?' · 베타/알파 및 국소 EDA 급등 (/lf/ 조음 운동 부하)"],
        metricHighlight: ["Beta/Alpha +2.32 z · Peak EDA +4.00 z · H10 RMSSD -10.0 z ◇", "베타/알파비 +2.32 z · 피크 EDA +4.00 z · 어말 /lf/ 자음군 조음 부하"],
        clinicalMeaning: [
          "Initiating 'sh-' and simplifying final cluster /lf/ → [f] ('shef?') stacks articulatory motor effort on top of syntax load.",
          "어두 마찰음 멈칫거림(‘sh-’)과 어말 자음군 /lf/ → [f] 단순화(‘shef?’) 산출 과정에서 조음 운동 계획 부하(베타/알파 +2.32 z)가 중첩됩니다.",
        ],
      },
      {
        stage: 5,
        windowLabel: "+4.0s ~ +9.0s",
        title: ["⑤ +5s Residual Non-Recovery (+2.40z · CumStress Escalates 78→93)", "⑤ 발화 후 +5초 잔류 EDA 미회복 (+2.40z · 누적부하 78→93 급등)"],
        metricHighlight: ["Residual EDA +2.40 z >= T +1.60 z · CumStress 93/100!", "잔류 EDA +2.40 z >= 임계치 +1.60 z · 누적 스트레스 93/100!"],
        clinicalMeaning: [
          "Unrecovered residual load pushes Cumulative Stress to 93/100. Repeating the 2-clause prompt without Stair i+1 visual cards triggers a meltdown.",
          "미회복 잔류 부하가 누적 스트레스를 93/100으로 끌어올립니다. 이때 Stair i+1 시각 카드 없이 2절 문장을 반복 다그치면 멜트다운으로 전이됩니다.",
        ],
      },
    ],
    groundTruthLabel: [
      "Archetype 05 Verified: Dual 2-Clause Syntax (+2.10z Theta) + Final Cluster /lf/ Motor Load (+2.32z Beta/Alpha, +4.00z EDA) with Stage ⑤ non-recovery (+2.40z, CumStress 78→93/100). Action: Stair i+1 visual card split & separate phonology.",
      "유형 05 검증: 2절 구문 작업기억(세타 +2.10z) + 어말 /lf/ 조음 부하(베타/알파 +2.32z, EDA +4.00z) 이중 병목 및 발화 후 잔류 미회복(+2.40z, 누적부하 78→93/100). 처방: Stair i+1 시각 분절 및 조음 분리.",
    ],
  },

  // =========================================================================
  // KO-01: Cumulative Stress Overload Refusal (Korean)
  // =========================================================================
  {
    caseId: "KO-01",
    lang: "ko",
    archetype: "01_overload_refusal",
    archetypeBadge: ["01 · Pre-Prompt Cumulative Stress Overload Refusal (KO)", "01 · 누적 스트레스·불안 과부하 거부 (한국어)"],
    shortChipLabel: ["KO-01 · Overload Refusal (84/100)", "KO-01 · 과부하 거부 (84/100)"],
    switcherPillLabel: ["KO-01 (Overload Refusal · 84/100)", "KO-01 (누적 과부하 거부 · 84/100)"],
    trackLabel: [
      "Case KO-01 · Jiwoo · Pre-Prompt Cumulative Stress Overload Refusal ('... eu-eung, an hae...')",
      "케이스 KO-01 · 지우 · 누적 스트레스 과부하 기반 시작 전 거부 ('... 으응, 안 해...')",
    ],
    sleepTag: "under_6h",
    excessAucZMin: 38.4,
    restRecoveryZMin: 7.2,
    tonicDriftZ: 0.85,
    postResidualEdaZ: 2.6,
    verifiedSyntaxStage: [
      "Blocked prior to syntactic decoding by pre-existing allostatic overload (Cumulative Stress 84/100, Pre-Prompt EDA +2.35z >= T +1.60z)",
      "지시 제시 전 이미 누적 스트레스(84/100) 및 기저 각성(+2.35z >= T +1.60z) 초과로 구문 처리 진입 전 감각 차단",
    ],
    verifiedPhonologyStage: [
      "Overload sigh + low-energy defensive refusal ('... eu-eung, an hae [no, won't do it]...')",
      "과부하 한숨 및 감각 방어 거부 발성 ('... 으응, 안 해...')",
    ],
    transcriptDisplay: "... 으응, 안 해...",
    phoneticRealization: "[0.75s 과부하 한숨] → [ɯ.ɯŋ↘] → [0.26s] → [an hɛ↘]",
    audioDurationSec: 2.55,
    subSegments: [
      {
        id: "seg_sigh",
        label: ["0.75s Pre-Prompt Overload Sigh", "0.75초 자극 전 과부하 한숨"],
        phoneticTarget: "[0.75s 한숨 · Pre-EDA +2.35z >= T]",
        startSec: 0.0,
        endSec: 0.75,
        linkedStage: 3,
      },
      {
        id: "seg_eueung",
        label: ["Defensive Withdrawal ('eu-eung,')", "감각 방어 거부음 ('으응,')"],
        phoneticTarget: "[ɯ.ɯŋ↘] (누적 스트레스 84/100)",
        startSec: 0.75,
        endSec: 1.5,
        linkedStage: 4,
      },
      {
        id: "seg_anhae",
        label: ["Task Refusal ('an hae...')", "과제 회피 발화 ('안 해...')"],
        phoneticTarget: "[an hɛ↘] (EDA +2.75z)",
        startSec: 1.5,
        endSec: 2.55,
        linkedStage: 4,
      },
      {
        id: "seg_residual",
        label: ["+5s Unrecovered Overload Window", "+5초 과부하 지속 · 즉각 휴식 필요"],
        phoneticTarget: "[잔류 EDA +2.60z · 누적 99/100]",
        startSec: 2.55,
        endSec: 9.0,
        linkedStage: 5,
      },
    ],
    stageAnnotations: [
      {
        stage: 1,
        windowLabel: "-3.0s ~ 0.0s",
        title: ["① Pre-Prompt Already Overloaded (>= T +1.60z)", "① 자극 직전 이미 보정 임계치 초과 (과부하 상태)"],
        metricHighlight: ["Pre-EDA +2.35 z >= T +1.60 z · CumStress 84/100", "자극 전 EDA +2.35 z >= 임계치 +1.60 z · 누적 84/100"],
        clinicalMeaning: [
          "Baseline EDA (+2.35 z) and Cumulative Stress (84/100) exceeded threshold before the prompt.",
          "선생님이 말하기 전부터 기저 각성(+2.35 z)과 누적 스트레스(84/100)가 임계선을 넘은 과부하 상태입니다.",
        ],
      },
      {
        stage: 2,
        windowLabel: "0.0s ~ +0.5s",
        title: ["② Weak Alpha ERD (Sensory Gating Block)", "② 알파 억제 미약 (감각 포화로 청각 자극 차단)"],
        metricHighlight: ["Muse Alpha ERD -0.55 z", "Muse 알파 ERD -0.55 z (주의 유입 차단)"],
        clinicalMeaning: [
          "Sensory overload prevented the verbal instruction from entering working memory.",
          "생리적 과부하로 인해 청각 지시문 자체가 수용되지 못했습니다.",
        ],
      },
      {
        stage: 3,
        windowLabel: "+0.5s ~ +1.8s",
        title: ["③ Overload Sigh & Withdrawal", "③ 한숨 및 고개 돌리기 (감각 방어)"],
        metricHighlight: ["EDA +2.62 z · Motion +1.15 z", "EDA +2.62 z · 회피 움직임 +1.15 z"],
        clinicalMeaning: [
          "Not willful defiance or language failure — autonomic saturation blocks task engagement.",
          "고의적 반항이나 언어 능력 부족이 아니라 누적 스트레스 포화에 따른 방어 반응입니다.",
        ],
      },
      {
        stage: 4,
        windowLabel: "+1.8s ~ +4.0s",
        title: ["④ '... eu-eung, an hae...' (Defensive Refusal)", "④ '... 으응, 안 해...' (과부하 거부 발화)"],
        metricHighlight: ["Peak EDA +2.75 z · Beta/Alpha +2.52 z", "피크 EDA +2.75 z · 베타/알파 +2.52 z"],
        clinicalMeaning: [
          "Verbal refusal is an early self-protective brake before an acute meltdown.",
          "짧은 거부 표현은 급성 멜트다운으로 폭발하기 전 아이가 보내는 경고 신호입니다.",
        ],
      },
      {
        stage: 5,
        windowLabel: "+4.0s ~ +9.0s",
        title: ["⑤ Unrecovered Residual Load (Offer 3-Min Break Card)", "⑤ 잔류 과부하 지속 (3분 감각 휴식 카드 즉시 제공)"],
        metricHighlight: ["Residual EDA +2.60 z · CumStress 84→99/100", "잔류 EDA +2.60 z · 누적 스트레스 84→99/100"],
        clinicalMeaning: [
          "Stop language demands immediately and provide a quiet sensory break until EDA < +1.60 z.",
          "수업을 잠시 멈추고 조용한 감각 휴식을 제공해 각성이 +1.60 z 아래로 내려오게 돕습니다.",
        ],
      },
    ],
    groundTruthLabel: [
      "Archetype 01 (KO) Verified: Pre-Prompt Cumulative Stress Overload Refusal (CumStress 84/100, Pre-EDA +2.35z >= T +1.60z). Action: Immediate sensory regulation break.",
      "유형 01(KO) 검증: 누적 스트레스(84/100) 및 자극 전 임계 초과(+2.35z)에 의한 과부하 거부. 처방: 즉각적 감각 조절 휴식.",
    ],
  },

  // =========================================================================
  // KO-02: 2-Clause Syntax Comprehension Bottleneck (Korean)
  // =========================================================================
  {
    caseId: "KO-02",
    lang: "ko",
    archetype: "02_syntax_comprehension",
    archetypeBadge: ["02 · 2-Clause Syntax Comprehension Bottleneck (KO)", "02 · 2절 복합 구문 이해·작업기억 병목 (한국어)"],
    shortChipLabel: ["KO-02 · 2-Clause Syntax (28/100)", "KO-02 · 2절 구문 이해 (28/100)"],
    switcherPillLabel: ["KO-02 (2-Clause Syntax · 28/100)", "KO-02 (2절 구문 이해 병목 · 28/100)"],
    trackLabel: [
      "Case KO-02 · Jiwoo · Pure 2-Clause Syntax Working-Memory Bottleneck ('... eo ... pa-ran geon eo-di-yo?')",
      "케이스 KO-02 · 지우 · 순수 2절 구문 작업기억 병목 ('... 어 ... 파란 건 어디요?')",
    ],
    sleepTag: "normal_8h",
    excessAucZMin: 18.2,
    restRecoveryZMin: 6.8,
    tonicDriftZ: 0.25,
    postResidualEdaZ: 1.12,
    verifiedSyntaxStage: [
      "1st clause ('red block in box') completed; 2nd clause locative lost during 1.8s silence (Frontal Theta +2.25z)",
      "1절(‘빨간 블록 상자’) 수행 완료 후 1.8초 침묵 구간에서 2절 위치어 작업기억 병목 (전두 세타 단독 급등 +2.25z)",
    ],
    verifiedPhonologyStage: [
      "Clear articulation on clarification query ('pa-ran geon eo-di-yo? [blue one where?]', Beta/Alpha low +1.28z)",
      "위치 확인 질문(‘파란 건 어디요?’)의 조음은 또렷하고 운동 부하 없음 (베타/알파 +1.28z 안정)",
    ],
    transcriptDisplay: "... 어 ... 파란 건 어디요?",
    phoneticRealization: "[1.80s 침묵] → [ʌː] → [0.32s] → [pʰa.ɾan gʌn ʌ.di.jo↗]",
    audioDurationSec: 3.55,
    subSegments: [
      {
        id: "seg_silence",
        label: ["1.80s 2-Clause Working-Memory Silence", "1.80초 2절 구문 작업기억 침묵"],
        phoneticTarget: "[1.80s 침묵 · 전두 세타 단독 +2.25z]",
        startSec: 0.0,
        endSec: 1.8,
        linkedStage: 3,
      },
      {
        id: "seg_eo",
        label: ["Comprehension Filler ('eo...')", "기억 탐색 간투사 ('어...')"],
        phoneticTarget: "[ʌː] + [0.32s 휴지]",
        startSec: 1.8,
        endSec: 2.55,
        linkedStage: 4,
      },
      {
        id: "seg_query",
        label: ["Clear Locative Query ('pa-ran geon eo-di-yo?')", "발음 명료·위치 확인 질문 ('파란 건 어디요?')"],
        phoneticTarget: "[pʰa.ɾan gʌn ʌ.di.jo↗] (베타/알파 +1.28z 안정)",
        startSec: 2.55,
        endSec: 3.55,
        linkedStage: 4,
      },
      {
        id: "seg_recovery",
        label: ["+5s Rapid Autonomic Recovery", "+5초 질문 후 안정 회복 (+1.12z < T)"],
        phoneticTarget: "[잔류 EDA +1.12z < 임계치 +1.60z]",
        startSec: 3.55,
        endSec: 9.0,
        linkedStage: 5,
      },
    ],
    stageAnnotations: [
      {
        stage: 1,
        windowLabel: "-3.0s ~ 0.0s",
        title: ["① Calm Baseline & Low Cumulative Stress (28/100)", "① 자극 전 기저 안정 및 낮은 누적 스트레스 (28/100)"],
        metricHighlight: ["EDA +0.48 z < T +1.60 z · CumStress 28/100", "EDA +0.48 z < 임계치 +1.60 z · 누적 28/100"],
        clinicalMeaning: [
          "Calm baseline and low cumulative stress rule out refusal.",
          "기저 상태와 누적 스트레스가 모두 안정적이어서 거부 짜증이 아님이 분명합니다.",
        ],
      },
      {
        stage: 2,
        windowLabel: "0.0s ~ +0.5s",
        title: ["② Strong Alpha ERD (-1.92z · Attentive Listening)", "② 뚜렷한 알파파 억제 (-1.92z · 지시문 집중 확인)"],
        metricHighlight: ["Muse Alpha ERD -1.92 z", "Muse 알파 ERD -1.92 z (주의 유입 정상)"],
        clinicalMeaning: [
          "Child listened attentively to both clauses.",
          "아이가 선생님의 2절 지시문에 집중해 귀를 기울였음을 보여줍니다.",
        ],
      },
      {
        stage: 3,
        windowLabel: "+0.5s ~ +1.8s",
        title: ["③ 1.8s Silence · Isolated Frontal Theta Surge (+2.25z)", "③ 1.8초 침묵 · 전두 세타 단독 급등 (+2.25z, 2절 기억 병목)"],
        metricHighlight: ["Frontal Theta +2.25 z >= T +1.65 z · Beta/Alpha +1.27 z", "전두 세타 +2.25 z 돌파 · 베타/알파 +1.27 z 안정"],
        clinicalMeaning: [
          "Holding the 2nd clause ('place the blue block on the shelf') overloads working memory during the 1.8s pause.",
          "1단계 수행 후 두 번째 절의 위치를 떠올리는 1.8초 침묵 동안 전두 세타만 단독으로 급등합니다.",
        ],
      },
      {
        stage: 4,
        windowLabel: "+1.8s ~ +4.0s",
        title: ["④ 'pa-ran geon eo-di-yo?' (Clear Articulation, Syntax Query)", "④ '파란 건 어디요?' (조음 부하 없는 의미 확인 질문)"],
        metricHighlight: ["Beta/Alpha +1.28 z (< T) · EDA +1.65 z", "베타/알파 +1.28 z (조음 운동 부하 없음)"],
        clinicalMeaning: [
          "Clean pronunciation with low Beta/Alpha proves phonology is intact; only 2-clause working memory was overloaded.",
          "발화 시 조음 부하(베타/알파)가 낮아 발음 문제가 아닌 순수 2절 구문 기억 병목임이 확증됩니다.",
        ],
      },
      {
        stage: 5,
        windowLabel: "+4.0s ~ +9.0s",
        title: ["⑤ Full Recovery (+1.12z) · Use Stair i+1 Visual Split Cards", "⑤ 질문 후 안정 회복 (+1.12z) · Stair i+1 시각 분절 카드 권장"],
        metricHighlight: ["Residual EDA +1.12 z < T +1.60 z", "잔류 EDA +1.12 z < 임계치 +1.60 z (회복)"],
        clinicalMeaning: [
          "Split 2-step commands onto [Box] → [Shelf] visual cards to externalize working memory.",
          "[상자] → [선반] 시각 카드로 작업기억을 외재화해 주면 편안하게 2단계 지시를 수행합니다.",
        ],
      },
    ],
    groundTruthLabel: [
      "Archetype 02 (KO) Verified: Pure 2-Clause Syntax Working-Memory Bottleneck (Isolated Stage ③ Frontal Theta +2.25z, clear Stage ④ articulation). Action: Stair i+1 visual sequence cards.",
      "유형 02(KO) 검증: 순수 2절 구문 작업기억 병목 (Stage ③ 전두 세타 +2.25z 단독 급등, Stage ④ 조음 명료). 처방: Stair i+1 시각 순서 카드.",
    ],
  },

  // =========================================================================
  // KO-03: Lexical Retrieval & Word-Finding Bottleneck (Korean)
  // =========================================================================
  {
    caseId: "KO-03",
    lang: "ko",
    archetype: "03_lexical_retrieval",
    archetypeBadge: ["03 · Lexical Retrieval & Word-Finding Bottleneck (KO)", "03 · 단어 선택·어휘 인출 병목 (한국어)"],
    shortChipLabel: ["KO-03 · Word Retrieval (33/100)", "KO-03 · 단어 선택·인출 (33/100)"],
    switcherPillLabel: ["KO-03 (Lexical Retrieval · 33/100)", "KO-03 (단어 선택·어휘 인출 · 33/100)"],
    trackLabel: [
      "Case KO-03 · Jiwoo · Lexical Retrieval Block & Pronoun Substitution ('... jeo-gi ... eo ... geu-geo wi-e-yo')",
      "케이스 KO-03 · 지우 · 목표 명사(‘선반’) 어휘 인출 막힘 및 대명사 대체 ('... 저기 ... 어 ... 그거 위에요')",
    ],
    sleepTag: "normal_8h",
    excessAucZMin: 21.8,
    restRecoveryZMin: 7.0,
    tonicDriftZ: 0.3,
    postResidualEdaZ: 1.18,
    verifiedSyntaxStage: [
      "Understood 2-step spatial intent and pointed toward shelf within 0.55s",
      "2단계 공간 지시 의미를 이해하고 0.55초 만에 선반 방향을 지시하며 발화 개시",
    ],
    verifiedPhonologyStage: [
      "Target noun 'seon-ban' ('shelf') blocked in lexical retrieval -> two search pauses (0.65s, 0.48s) + pronoun replacement ('geu-geo wi-e-yo [on that thing]')",
      "목표 명사(‘선반’) 어휘 인출이 막혀 2회 탐색 휴지(0.65초, 0.48초) 후 대명사(‘그거 위에요’)로 우회 산출",
    ],
    transcriptDisplay: "... 저기 ... 어 ... 그거 위에요",
    phoneticRealization: "[0.55s] → [tɕʌ.giː] → [0.65s 어휘탐색] → [ʌː] → [0.48s] → [kɯ.gʌ wi.e.jo]",
    audioDurationSec: 3.72,
    subSegments: [
      {
        id: "seg_jeogi",
        label: ["Deictic Starter ('jeo-gi...')", "지시어 발화 개시 ('저기...')"],
        phoneticTarget: "[0.55s] → [tɕʌ.giː] (의미 이해 완료)",
        startSec: 0.0,
        endSec: 1.32,
        linkedStage: 3,
      },
      {
        id: "seg_search_pauses",
        label: ["Multi-Pause Noun Search ('... [0.65s] eo [0.48s] ...')", "명사 탐색 다발 휴지 ('... 어 ...')"],
        phoneticTarget: "[0.65s + ʌː + 0.48s · 세타 +1.88z / 베타 +1.82z]",
        startSec: 1.32,
        endSec: 2.72,
        linkedStage: 4,
      },
      {
        id: "seg_geugeo",
        label: ["Pronoun Substitution ('geu-geo wi-e-yo')", "대명사 우회 대체 ('그거 위에요')"],
        phoneticTarget: "[kɯ.gʌ wi.e.jo] ('선반' 명사 대체)",
        startSec: 2.72,
        endSec: 3.72,
        linkedStage: 4,
      },
      {
        id: "seg_recovery",
        label: ["+5s Recovery Window (+1.18z < T)", "+5초 우회 발화 후 회복 (+1.18z)"],
        phoneticTarget: "[잔류 EDA +1.18z < 임계치 +1.60z]",
        startSec: 3.72,
        endSec: 9.0,
        linkedStage: 5,
      },
    ],
    stageAnnotations: [
      {
        stage: 1,
        windowLabel: "-3.0s ~ 0.0s",
        title: ["① Calm Pre-Prompt Baseline (+0.52z · 33/100)", "① 자극 전 기저 안정 (+0.52z · 누적 33/100)"],
        metricHighlight: ["EDA +0.52 z < T +1.60 z · CumStress 33/100", "EDA +0.52 z < 임계치 +1.60 z · 누적 33/100"],
        clinicalMeaning: [
          "Calm baseline confirms readiness to participate.",
          "자극 전 기저 각성이 안정적이어서 과제 참여 준비가 되어 있습니다.",
        ],
      },
      {
        stage: 2,
        windowLabel: "0.0s ~ +0.5s",
        title: ["② Alpha ERD & Fast Deictic Orientation (0.55s)", "② 알파 억제 및 즉각적 방향 지시 (0.55초)"],
        metricHighlight: ["Muse Alpha ERD -1.86 z · Latency 0.55 s", "Muse 알파 ERD -1.86 z · 초기 지연 0.55초"],
        clinicalMeaning: [
          "Orienting to the shelf in 0.55s proves the child understood where the blue block goes.",
          "0.55초 만에 선반 쪽을 가리키며 발화를 시작해 지시 의미를 이해했음이 확인됩니다.",
        ],
      },
      {
        stage: 3,
        windowLabel: "+0.5s ~ +1.8s",
        title: ["③ Noun Retrieval Block ('jeo-gi... [0.65s]')", "③ 목표 명사('선반') 어휘 인출 막힘 (0.65초 탐색 휴지)"],
        metricHighlight: ["Theta +1.84 z · Beta/Alpha +1.77 z", "세타 +1.84 z · 베타/알파 +1.77 z 동반 지속"],
        clinicalMeaning: [
          "Sustained frontal-temporal Theta + Beta during the pause marks active lexical search for 'seon-ban' ('shelf').",
          "휴지 구간에서 세타와 베타가 함께 지속되는 것은 머릿속에서 ‘선반’ 단어를 찾고 있음을 나타냅니다.",
        ],
      },
      {
        stage: 4,
        windowLabel: "+1.8s ~ +4.0s",
        title: ["④ '... eo ... geu-geo wi-e-yo' (Pronoun Substitution)", "④ '... 어 ... 그거 위에요' (대명사 우회 대체 산출)"],
        metricHighlight: ["Theta +1.88 z · Beta/Alpha +1.82 z · EDA +1.58 z", "세타 +1.88 z · 베타/알파 +1.82 z 고원 지속"],
        clinicalMeaning: [
          "Substituting 'geu-geo' ('that thing') when 'seon-ban' ('shelf') won't come out isolates a word-finding bottleneck.",
          "‘선반’이라는 명사가 떠오르지 않아 ‘그거 위에요’로 우회한 전형적 단어 선택·어휘 인출 병목입니다.",
        ],
      },
      {
        stage: 5,
        windowLabel: "+4.0s ~ +9.0s",
        title: ["⑤ Safe Recovery (+1.18z) · Offer First-Syllable Cue ('seon...')", "⑤ 안정 회복 (+1.18z) · 첫 음절 단서('선...') 제공 권장"],
        metricHighlight: ["Residual EDA +1.18 z < T +1.60 z", "잔류 EDA +1.18 z < 임계치 +1.60 z"],
        clinicalMeaning: [
          "Prompt gently with the first syllable ('seon...') or picture label to unlock lexical retrieval.",
          "문장을 다시 묻지 말고 첫 음절 단서(‘선...’)나 그림 라벨만 가볍게 짚어 어휘 인출을 도와주세요.",
        ],
      },
    ],
    groundTruthLabel: [
      "Archetype 03 (KO) Verified: Lexical Retrieval & Word-Finding Bottleneck (Multi-pause search + pronoun substitution 'geu-geo wi-e-yo', sustained Stage ③–④ Theta/Beta). Action: First-syllable cue ('seon...').",
      "유형 03(KO) 검증: 단어 선택·어휘 인출 병목 (다발 탐색 휴지 후 대명사 ‘그거 위에요’ 대체, Stage ③–④ 세타·베타 지속). 처방: 첫 음절 단서(‘선...’) 제시.",
    ],
  },

  // =========================================================================
  // KO-04: Specific Phoneme Articulatory Motor Bottleneck (Korean)
  // =========================================================================
  {
    caseId: "KO-04",
    lang: "ko",
    archetype: "04_phonological_motor",
    archetypeBadge: ["04 · Specific Phoneme Articulatory Motor Bottleneck (KO)", "04 · 특정 발음·조음 운동 병목 (한국어)"],
    shortChipLabel: ["KO-04 · Liquid /l/ Motor (29/100)", "KO-04 · 유음 ㄹ 조음 병목 (29/100)"],
    switcherPillLabel: ["KO-04 (Liquid /l/ Motor · 29/100)", "KO-04 (특정 발음 ㄹ 조음 · 29/100)"],
    trackLabel: [
      "Case KO-04 · Jiwoo · Isolated Alveolar Liquid /l/ Block & Self-Repair ('no... no-ri-teo')",
      "케이스 KO-04 · 지우 · 유음 받침/연음 ㄹ 조음 막힘 및 자가 수정 ('노... 놀이터')",
    ],
    sleepTag: "normal_8h",
    excessAucZMin: 19.4,
    restRecoveryZMin: 6.8,
    tonicDriftZ: 0.22,
    postResidualEdaZ: 1.05,
    verifiedSyntaxStage: [
      "Immediate single-word naming (0.45s latency, Frontal Theta low +0.65..0.92z < T) -> zero comprehension or retrieval load",
      "즉각적 단일 어휘 명명 개시(0.45초, 전두 세타 +0.65..0.92z 안정) → 이해·단어 인출 부하 전혀 없음",
    ],
    verifiedPhonologyStage: [
      "Open-syllable hesitation ('no...', 220ms) before alveolar flap/lateral /l/ liaison in 'no-ri-teo' ([no.ɾi.tʰʌ], Beta/Alpha +2.15z)",
      "유음 ㄹ 연음(‘놀-이-터’ [no.ɾi.tʰʌ]) 혀끝 탄음 조음 직전 개음절 멈칫거림(‘노...’, 220ms) 후 산출 성공 (베타/알파 +2.15z 단독 상승)",
    ],
    transcriptDisplay: "노... 놀이터",
    phoneticRealization: "[0.45s] → [noː] (220ms 유음 ㄹ 진입 지연) → [0.28s] → [no.ɾi.tʰʌ]",
    audioDurationSec: 2.38,
    subSegments: [
      {
        id: "seg_fast_onset",
        label: ["0.45s Fast Lexical Access (Low Theta)", "0.45초 즉각 어휘 인출 (세타 안정)"],
        phoneticTarget: "[0.45s 준비 · 전두 세타 +0.65z]",
        startSec: 0.0,
        endSec: 0.45,
        linkedStage: 2,
      },
      {
        id: "seg_no_hesitation",
        label: ["Liquid /l/ Pre-Closure Hesitation ('no...')", "유음 ㄹ 진입 전 개음절 멈칫거림 ('노...')"],
        phoneticTarget: "[noː] (220ms · 베타/알파 +2.15z)",
        startSec: 0.45,
        endSec: 0.95,
        linkedStage: 3,
      },
      {
        id: "seg_noriteo",
        label: ["Repaired Liquid Liaison ('no-ri-teo')", "유음 연음 자가 교정 성공 ('놀이터')"],
        phoneticTarget: "[no.ɾi.tʰʌ] (국소 EDA +1.55z < T)",
        startSec: 0.95,
        endSec: 2.38,
        linkedStage: 4,
      },
      {
        id: "seg_recovery",
        label: ["+5s Immediate Motor Recovery (+1.05z)", "+5초 조음 완료 후 즉각 회복 (+1.05z)"],
        phoneticTarget: "[잔류 EDA +1.05z < 임계치 +1.60z]",
        startSec: 2.38,
        endSec: 9.0,
        linkedStage: 5,
      },
    ],
    stageAnnotations: [
      {
        stage: 1,
        windowLabel: "-3.0s ~ 0.0s",
        title: ["① Calm Pre-Prompt Baseline (+0.50z · 29/100)", "① 자극 전 기저 안정 (+0.50z · 누적 29/100)"],
        metricHighlight: ["EDA +0.50 z < T +1.60 z · CumStress 29/100", "EDA +0.50 z < 임계치 +1.60 z · 누적 29/100"],
        clinicalMeaning: [
          "Relaxed baseline prior to single-word naming.",
          "단일 단어 명명 놀이 시작 전 편안한 기저 상태입니다.",
        ],
      },
      {
        stage: 2,
        windowLabel: "0.0s ~ +0.5s",
        title: ["② Fast 0.45s Onset & Low Frontal Theta (+0.65z)", "② 0.45초 즉각 반응 및 낮은 전두 세타 (+0.65z)"],
        metricHighlight: ["Latency 0.45 s · Frontal Theta +0.65 z", "지연 0.45초 · 전두 세타 +0.65 z (이해·인출 정상)"],
        clinicalMeaning: [
          "Starting speech in 0.45s with low Theta proves the word 'no-ri-teo' ('playground') was retrieved immediately.",
          "세타 상승 없이 0.45초 만에 발화를 시작하여 ‘놀이터’ 어휘 인출은 즉시 이루어졌음이 확인됩니다.",
        ],
      },
      {
        stage: 3,
        windowLabel: "+0.5s ~ +1.8s",
        title: ["③ 'no...' · Isolated Beta/Alpha Motor Spike (+2.15z)", "③ '노...' · 유음 ㄹ 조음 운동 베타/알파 단독 급등 (+2.15z)"],
        metricHighlight: ["Beta/Alpha +2.15 z >= T +1.65 z · Theta +0.88 z (< T)", "베타/알파 +2.15 z 급등 · 세타 +0.88 z 안정"],
        clinicalMeaning: [
          "High Beta/Alpha with low Theta isolates pure articulatory motor effort on the alveolar liquid /l/.",
          "세타는 낮고 베타/알파비만 급등하여 혀끝 유음(ㄹ) 연음 조음 운동에서만 국소적 부하가 걸렸음을 보여줍니다.",
        ],
      },
      {
        stage: 4,
        windowLabel: "+1.8s ~ +4.0s",
        title: ["④ '... no-ri-teo' (Successful Articulatory Self-Repair)", "④ '... 놀이터' (유음 연음 자가 수정 성공)"],
        metricHighlight: ["Local EDA +1.55 z (< T +1.60 z) · Beta/Alpha +2.08 z", "국소 EDA +1.55 z (< 임계치 +1.60 z)"],
        clinicalMeaning: [
          "Given 0.28s without pressure, the child completes [no.ɾi.tʰʌ] without crossing the overload line.",
          "다그치지 않고 0.28초만 기다려 주면 과부하 임계선(+1.60 z)을 넘지 않고 스스로 ‘놀이터’ 조음에 성공합니다.",
        ],
      },
      {
        stage: 5,
        windowLabel: "+4.0s ~ +9.0s",
        title: ["⑤ Rapid Recovery (+1.05z) · Separate Phonology from Syntax", "⑤ 조음 직후 빠른 회복 (+1.05z) · 단일어 조음 놀이 유지"],
        metricHighlight: ["Residual EDA +1.05 z < T +1.60 z (Recovered)", "잔류 EDA +1.05 z < 임계치 +1.60 z (완전 회복)"],
        clinicalMeaning: [
          "Keep phonology drills in calm 1-word play so motor effort never compounds with 2-clause syntax load.",
          "이처럼 조음 연습은 복합 구문 과제와 분리해 단일 어휘 놀이로 진행해야 멜트다운 전이를 막을 수 있습니다.",
        ],
      },
    ],
    groundTruthLabel: [
      "Archetype 04 (KO) Verified: Specific Phoneme Articulatory Motor Bottleneck (Low Theta +0.88z, isolated Stage ③–④ Beta/Alpha +2.15z on liquid /l/, rapid recovery +1.05z). Action: Unpressured 1-word phonology play.",
      "유형 04(KO) 검증: 특정 발음·조음 운동 단독 병목 (낮은 세타 +0.88z, 유음 ㄹ 조음 순간 베타/알파 +2.15z 단독 상승 후 +1.05z 즉시 회복). 처방: 압박 없는 단일어 조음 놀이.",
    ],
  },

  // =========================================================================
  // KO-05: Dual Syntax + Phonology Load + High Cumulative Stress Carryover (Korean)
  // =========================================================================
  {
    caseId: "KO-05",
    lang: "ko",
    archetype: "05_dual_load_carryover",
    archetypeBadge: [
      "05 · Dual Syntax-Phonology Load + High Cumulative Stress Meltdown Risk (KO Validation)",
      "05 · 구문+조음 이중 부하 + 고누적 스트레스 멜트다운 전이 위험 (한국어 주력 검증)",
    ],
    shortChipLabel: ["KO-05 · Dual Load + Carryover (78→93/100 ★)", "KO-05 · 구문+받침ㄴ 이중부하 (78→93/100 ★)"],
    switcherPillLabel: [
      "KO-05 (Jiwoo · Dual Syntax+Coda /n/ · 78→93/100 ★ KO Default)",
      "KO-05 (지우 · 구문+받침ㄴ 이중부하 · 78→93/100 ★ 한국어 대표)",
    ],
    trackLabel: [
      "Case KO-05 · Jiwoo (5y 4m) · Korean Validation Track: 2-Clause Spatial Latency + Coda /n/ Tension under High Cumulative Stress (78→93/100)",
      "케이스 KO-05 · 지우(5세 4개월) · 한국어 병행 검증 트랙: 고누적 스트레스(78→93/100) 하 2절 구문 지연 + 종성 받침 ㄴ 조음 이중 부하",
    ],
    sleepTag: "under_6h",
    excessAucZMin: 36.8,
    restRecoveryZMin: 7.4,
    tonicDriftZ: 0.62,
    postResidualEdaZ: 2.4,
    verifiedSyntaxStage: [
      "1-clause spatial action ('red block in box') intact; working-memory bottleneck on 2nd clause locative ('place the blue block on the shelf')",
      "1절 공간 지시(‘빨간 블록을 상자에 넣고’) 수행 원활; 2절 처소격 연결 지시(‘파란 블록을 선반 위에 놓아 주세요’)에서 작업기억 병목",
    ],
    verifiedPhonologyStage: [
      "Open-syllable false start ('seo,') delaying alveolar nasal coda /n/ closure before producing 'seon-ban wi-yo? [on the shelf?]'",
      "어말 비음 받침 ㄴ(‘선-반’) 치조 폐쇄 전 개음절 첫 음절 머뭇거림(‘서, 선반 위요?’) 및 조음 긴장",
    ],
    transcriptDisplay: "... 어 ... 서, 선반 위요?",
    phoneticRealization: "[1.80s 침묵] → [ʌː] → [0.32s] → [sʌ] (받침 ㄴ 전 끊김) → [0.17s] → [sʌn.ban wi.jo↗]",
    audioDurationSec: 4.32,
    subSegments: [
      {
        id: "seg_silence",
        label: ["1.80s 2-Clause Working-Memory Latency + Pre-Breath", "1.80초 2절 처소격 구문 작업기억 침묵 + 발성 전 흡기"],
        phoneticTarget: "[1.80s 침묵 · 전두 세타 +2.10z]",
        startSec: 0.0,
        endSec: 1.8,
        linkedStage: 3,
      },
      {
        id: "seg_filler",
        label: ["Lexical Search Filler ('eo...')", "어휘 인출 탐색 머뭇거림 ('어...')"],
        phoneticTarget: "[ʌː] + [0.32s 미세 휴지]",
        startSec: 1.8,
        endSec: 2.59,
        linkedStage: 4,
      },
      {
        id: "seg_false_start_seo",
        label: ["Open-Syllable False Start ('seo,' · Coda /n/ Closure Delay)", "종성 받침 ㄴ 치조 폐쇄 전 개음절 끊김 ('서,')"],
        phoneticTarget: "[sʌ] (275ms) + [0.17s 치조 폐쇄 긴장]",
        startSec: 2.59,
        endSec: 3.04,
        linkedStage: 4,
      },
      {
        id: "seg_target_seonban",
        label: ["Repaired Coda Target ('seon-ban wi-yo?' · Nasal Coda /n/)", "종성 받침 ㄴ 복구 및 확인 의문문 ('선반 위요?')"],
        phoneticTarget: "[sʌn.ban wi.jo↗] (베타/알파 +2.28z, EDA +4.00z)",
        startSec: 3.04,
        endSec: 3.98,
        linkedStage: 4,
      },
      {
        id: "seg_residual",
        label: ["+5.0s Post-Utterance Residual Autonomic Window", "발화 종료 후 +5.0초 잔류 자율신경 미회복 구간"],
        phoneticTarget: "[잔류 EDA +2.40z >= 보정 임계치 +1.60z · 누적 93/100]",
        startSec: 3.98,
        endSec: 9.0,
        linkedStage: 5,
      },
    ],
    stageAnnotations: [
      {
        stage: 1,
        windowLabel: "-3.0s ~ 0.0s",
        title: ["① Pre-Prompt Momentary Calm (+0.60z < T · Refusal Ruled Out)", "① 자극 직전 일시 안정 (+0.60z < T · 학습 거부 배제)"],
        metricHighlight: ["Pre-EDA +0.60 z < T +1.60 z · Background CumStress 78/100", "자극 전 EDA +0.60 z < 임계치 +1.60 z · 배경 누적부하 78/100"],
        clinicalMeaning: [
          "Baseline arousal (+0.60 z) is below the morning threshold (+1.60 z), ruling out willful tantrum, though background Cumulative Stress is high (78/100).",
          "지시 전 순간 기저 각성(+0.60 z)이 보정 임계선(+1.60 z)보다 낮아 하기 싫어 내는 짜증이 아님을 확증하나, 배경 누적 스트레스(78/100)가 높은 상태입니다.",
        ],
      },
      {
        stage: 2,
        windowLabel: "0.0s ~ +0.5s",
        title: ["② Immediate Post-Stimulus Alpha ERD (Attention Confirmed)", "② 지시 직후 알파파 억제 (주의 집중·청각 지각 확인)"],
        metricHighlight: ["Muse Alpha ERD -1.95 z · Theta +1.05 z", "Muse 알파 억제(ERD) -1.95 z · 문장 청각 지각 확인"],
        clinicalMeaning: [
          "Immediate alpha suppression (-1.95 z) after the 2-step block instruction confirms attentive listening.",
          "‘빨간 블록을 상자에 넣고, 파란 블록을 선반 위에 놓아 주세요’ 지시 직후 알파파 탈동기화(-1.95 z)가 나타나 주의 집중 상태임이 확인됩니다.",
        ],
      },
      {
        stage: 3,
        windowLabel: "+0.5s ~ +1.8s",
        title: ["③ 1.8s Silence · Frontal Theta ERS Surge (2-Clause Syntax Load)", "③ 1.8초 침묵 구간 · 전두 세타 상승 (2절 구문 작업기억 부하)"],
        metricHighlight: ["Frontal Theta +2.10 z · EDA Slope +3.70 z >= T +1.60 z", "전두엽 세타 +2.10 z · EDA 기울기 +3.70 z (임계치 +1.60 z 돌파)"],
        clinicalMeaning: [
          "After placing the red block in the box, holding the 2nd spatial clause ('blue block on the shelf') spikes frontal theta (+2.10 z).",
          "1단계(빨간 블록 상자) 수행 직후 두 번째 절(‘파란 블록을 선반 위에’)을 인출·해석하는 1.8초 침묵 구간에서 전두 세타(+2.10 z)가 치솟습니다.",
        ],
      },
      {
        stage: 4,
        windowLabel: "+1.8s ~ +4.0s",
        title: ["④ 'seo, seon-ban wi-yo?' · Beta/Alpha & Local EDA Spike (Coda /n/ Motor Load)", "④ '서, 선반 위요?' · 베타/알파 및 국소 EDA 급등 (종성 받침 ㄴ 조음 부하)"],
        metricHighlight: ["Beta/Alpha +2.28 z · Peak EDA +4.00 z · H10 RMSSD -10.0 z ◇", "베타/알파비 +2.28 z · 피크 EDA +4.00 z · 종성 ㄴ 치조 폐쇄 긴장"],
        clinicalMeaning: [
          "False-starting on open vowel 'seo,' before completing alveolar nasal coda /n/ in 'seon-ban wi-yo?' adds motor speech effort (+2.28 z Beta/Alpha).",
          "첫 음절 받침 ㄴ 진입 전 개음절(‘서,’)로 멈칫거린 뒤 ‘선반 위요?’를 조음하는 과정에서 운동 계획 부하(베타/알파 +2.28 z, EDA +4.00 z)가 가중됩니다.",
        ],
      },
      {
        stage: 5,
        windowLabel: "+4.0s ~ +9.0s",
        title: ["⑤ +5s Residual Non-Recovery (+2.40z · CumStress Escalates 78→93)", "⑤ 발화 후 +5초 잔류 EDA 미회복 (+2.40z · 누적부하 78→93 급등)"],
        metricHighlight: ["Residual EDA +2.40 z >= T +1.60 z · CumStress 93/100!", "잔류 EDA +2.40 z >= 보정 임계치 +1.60 z · 누적 93/100!"],
        clinicalMeaning: [
          "Residual EDA (+2.40 z) pushes Cumulative Stress to 93/100. Demanding both clauses + clear coda pronunciation now triggers meltdown carryover.",
          "발화 5초 후에도 잔류 EDA(+2.40 z)가 회복되지 않아 누적 스트레스가 93/100에 도달합니다. 이때 Stair i+1 분절 없이 다그치면 멜트다운으로 직결됩니다.",
        ],
      },
    ],
    groundTruthLabel: [
      "Archetype 05 (KO) Verified: Dual 2-Clause Syntax (+2.10z Theta) + Nasal Coda /n/ Motor Load (+2.28z Beta/Alpha, +4.00z EDA) with Stage ⑤ non-recovery (+2.40z, CumStress 78→93/100). Action: Stair i+1 visual card split.",
      "유형 05(KO) 검증: 2절 구문 작업기억(세타 +2.10z) + 종성 받침 ㄴ 조음 부하(베타/알파 +2.28z, EDA +4.00z) 이중 병목 및 잔류 미회복(+2.40z, 누적부하 78→93/100). 처방: Stair i+1 시각 분절 및 조음 분리.",
    ],
  },
];

function buildCaseProfileRecord(tpl: CaseTemplateSpec): CaseProfileRecord {
  const isEn = tpl.lang === "en";
  const cumStress = computeCumulativeStressLoad({
    sleepTag: tpl.sleepTag,
    excessArousalAucZMin: tpl.excessAucZMin,
    restRecoveryZMin: tpl.restRecoveryZMin,
    currentTonicDriftZ: tpl.tonicDriftZ,
    postTurnResidualEdaZ: tpl.postResidualEdaZ,
    calibratedThresholdZ: 1.6,
  });

  const stream: AfternoonCorpusSynchronizedStream = {
    streamId: `afternoon-stream-${tpl.caseId.toLowerCase()}-1415`,
    capturedTimeKst: `14:15:00–14:15:09 KST (Step 3 · ${tpl.archetypeBadge[0]})`,
    audioFileRelativePath: `speech-replay/case-${tpl.caseId.toLowerCase()}-child.wav`,
    voiceEngineNote: isEn
      ? [
          "Synthetic Speech Sample · 16kHz Mono PCM (English Corpus)",
          "합성 발화 샘플 · 16kHz Mono PCM (영어 발화 코퍼스)",
        ]
      : [
          "Synthetic Speech Sample · 16kHz Mono PCM (Korean Corpus)",
          "합성 발화 샘플 · 16kHz Mono PCM (한국어 발화 코퍼스)",
        ],
    teacherPromptText: STANDARD_TEACHER_PROMPT,
    transcriptDisplay: tpl.transcriptDisplay,
    phoneticRealization: tpl.phoneticRealization,
    audioDurationSec: tpl.audioDurationSec,
    audioSegments: {
      silenceLatencySec: [0.0, tpl.subSegments[0]?.endSec ?? 1.8],
      hesitationFillerSec: [tpl.subSegments[0]?.endSec ?? 1.8, tpl.subSegments[1]?.endSec ?? 2.55],
      carrierAndFalseStartSec: [tpl.subSegments[1]?.endSec ?? 2.55, tpl.subSegments[2]?.endSec ?? 3.35],
      codaTargetEffortSec: [tpl.subSegments[2]?.endSec ?? 3.35, tpl.audioDurationSec],
      postUtteranceWindowSec: [tpl.audioDurationSec, 9.0],
    },
    subSegments: tpl.subSegments,
    stageAnnotations: tpl.stageAnnotations,
    groundTruthParentTeacherLabel: tpl.groundTruthLabel,
    series: generateLiteratureAlignedSeries(tpl.caseId),
  };

  return {
    badge: [
      "Literature-Aligned Synthetic Example (No Real Child PII)",
      "문헌 일치 합성 시계열 예시 (실제 아동 음성·개인정보 무사용)",
    ],
    metadata: {
      caseId: tpl.caseId,
      bottleneckArchetype: tpl.archetype,
      archetypeBadge: tpl.archetypeBadge,
      childAlias: isEn ? ["Leo (5y 4m · EN Corpus)", "레오 (5세 4개월 · 영문 코퍼스)"] : ["Jiwoo (5y 4m · KO Corpus)", "지우 (5세 4개월 · 한국어 코퍼스)"],
      switcherPillLabel: tpl.switcherPillLabel,
      shortChipLabel: tpl.shortChipLabel,
      trackLabel: tpl.trackLabel,
      language: tpl.lang,
      ageYearsMonths: isEn ? "5y 4m" : "5세 4개월",
      clinicalObservationScope: [
        `Cumulative Stress ${cumStress.score0to100}/100 (${cumStress.tier.toUpperCase()}) · ${tpl.archetypeBadge[0]}`,
        `누적 스트레스 ${cumStress.score0to100}/100 (${cumStress.tier === "critical" ? "고위험" : cumStress.tier === "caution" ? "주의" : "안정"}) · ${tpl.archetypeBadge[1]}`,
      ],
      teacherPromptText: STANDARD_TEACHER_PROMPT,
      verifiedSyntaxStage: tpl.verifiedSyntaxStage,
      verifiedPhonologyStage: tpl.verifiedPhonologyStage,
      corpusPatternReference: [
        "Modeled on published PhonBank / ASDBank & developmental phonology error rules (100% synthetic 16kHz neural+PCM waveform)",
        "PhonBank / ASDBank 및 발달 음운론 공개 문헌의 오류 규칙 기반 100% 합성 음원 (16kHz Neural+PCM)",
      ],
      dailyModifiers: {
        sleepHours: tpl.sleepTag === "under_6h" ? 5.5 : 8.0,
        sleepTag: tpl.sleepTag,
        sleepDescription:
          tpl.sleepTag === "under_6h"
            ? [
                `5.5 h fragmented sleep (CumStress ${cumStress.score0to100}/100) -> lowers EDA threshold to T = +1.60 z (w = 1.45x, ΔT_cum = ${cumStress.deltaThresholdCumZ.toFixed(2)}z)`,
                `5.5시간 단절 수면 (누적 스트레스 ${cumStress.score0to100}/100) -> EDA 임계치 T = +1.60 z (w = 1.45x, 누적 민감화 ΔT_cum = ${cumStress.deltaThresholdCumZ.toFixed(2)}z)`,
              ]
            : [
                `8.0 h rested sleep (CumStress ${cumStress.score0to100}/100 · Homeostatic B₀) -> Morning reference lens T = +1.60 z`,
                `8.0시간 정상 수면 (누적 스트레스 ${cumStress.score0to100}/100 · 항상성 안정) -> 오전 참조 임계선 T = +1.60 z`,
              ],
        sensoryLoad: tpl.sleepTag === "under_6h" ? "noisy_transition" : "quiet_room",
        afternoonFatigue: tpl.sleepTag === "under_6h" ? "afternoon_fatigue" : "rested",
      },
    },
    cumulativeStress: cumStress,
    populationBaseModel: SHARED_POPULATION_BASE_MODEL,
    morningMissedWindowSnapshot: buildMorningSnapshot(tpl.caseId),
    personalizedAdapter: buildPersonalizedAdapter(tpl.caseId),
    afternoonStream: stream,
    missedWindowSnapshot: stream,
  };
}

export const CASE_PROFILE_STORE: Record<CaseTrackId, CaseProfileRecord> = Object.fromEntries(
  CASE_TEMPLATES.map((tpl) => [tpl.caseId, buildCaseProfileRecord(tpl)]),
) as Record<CaseTrackId, CaseProfileRecord>;

/**
 * Shared linear time-series interpolation for any tSec in [-3.0, +9.0]
 * Used identically by Step 3 CorpusBiosignalReplayer and Step 4 SanitizedContextPacket.
 */
export function interpolateSeriesAt(series: BiometricTimeSlicePoint[], tSec: number): BiometricTimeSlicePoint {
  const clamped = Math.max(-3.0, Math.min(9.0, tSec));
  let prev = series[0];
  let next = series[series.length - 1];
  for (let i = 0; i < series.length; i++) {
    if (series[i].tSec <= clamped) prev = series[i];
    if (series[i].tSec >= clamped) {
      next = series[i];
      break;
    }
  }
  if (prev.tSec === next.tSec) return prev;
  const r = (clamped - prev.tSec) / (next.tSec - prev.tSec);
  const lerp = (a: number, b: number) => Number((a + (b - a) * r).toFixed(2));
  return {
    tSec: Number(clamped.toFixed(2)),
    phase: r < 0.5 ? prev.phase : next.phase,
    watchEdaSlopeZ: lerp(prev.watchEdaSlopeZ, next.watchEdaSlopeZ),
    watchHrMedianZ: lerp(prev.watchHrMedianZ, next.watchHrMedianZ),
    watchMotionVarZ: lerp(prev.watchMotionVarZ, next.watchMotionVarZ),
    h10RmssdContextZ: lerp(prev.h10RmssdContextZ, next.h10RmssdContextZ),
    museFrontalThetaZ: lerp(prev.museFrontalThetaZ, next.museFrontalThetaZ),
    museBetaAlphaRatioZ: lerp(prev.museBetaAlphaRatioZ, next.museBetaAlphaRatioZ),
    museAlphaErdZ: lerp(prev.museAlphaErdZ, next.museAlphaErdZ),
    cumulativeStressScore: Math.round(
      prev.cumulativeStressScore + (next.cumulativeStressScore - prev.cumulativeStressScore) * r,
    ),
  };
}

/**
 * Shared 5-Stage Trajectory Summary Extractor (Stage ①..⑤)
 * Ensures Step 3 Stage Cards, Verification B Table, and Step 4 Gemini Context Packet
 * read the exact same stage peak / boundary values from the 0.5s series.
 */
export function extractFiveStageTrajectory(series: BiometricTimeSlicePoint[], edaThreshold: number) {
  const s1Pts = series.filter((p) => p.tSec < 0);
  const s2Pts = series.filter((p) => p.tSec >= 0 && p.tSec <= 0.5);
  const s3Pts = series.filter((p) => p.tSec > 0.5 && p.tSec <= 1.8);
  const s4Pts = series.filter((p) => p.tSec > 1.8 && p.tSec <= 4.0);
  const endPt = interpolateSeriesAt(series, 9.0);

  const stage1PrePromptEdaZ = Number(
    (s1Pts.length ? Math.max(...s1Pts.map((p) => p.watchEdaSlopeZ)) : interpolateSeriesAt(series, -1.0).watchEdaSlopeZ).toFixed(2),
  );
  const stage2AlphaErdZ = Number(
    (s2Pts.length ? Math.min(...s2Pts.map((p) => p.museAlphaErdZ)) : interpolateSeriesAt(series, 0.25).museAlphaErdZ).toFixed(2),
  );
  const stage3SilenceThetaZ = Number(
    (s3Pts.length ? Math.max(...s3Pts.map((p) => p.museFrontalThetaZ)) : interpolateSeriesAt(series, 1.25).museFrontalThetaZ).toFixed(2),
  );
  const stage4UtteranceBetaAlphaZ = Number(
    (s4Pts.length ? Math.max(...s4Pts.map((p) => p.museBetaAlphaRatioZ)) : interpolateSeriesAt(series, 3.25).museBetaAlphaRatioZ).toFixed(2),
  );
  const stage5ResidualEdaZ = Number(endPt.watchEdaSlopeZ.toFixed(2));

  return {
    stage1PrePromptEdaZ,
    stage2AlphaErdZ,
    stage3SilenceThetaZ,
    stage4UtteranceBetaAlphaZ,
    stage5ResidualEdaZ,
    refusalRuledOut: stage1PrePromptEdaZ < edaThreshold,
  };
}
