import { calibration, frameAt, windowSeconds, type Family, type Lookback } from "./monitor.ts";
import { describe, options, papers } from "./research.ts";
import { ALL_CASE_IDS, type CaseTrackId } from "./case-profile-schema.ts";
import type { Locale } from "./types.ts";

export type Polarity = "upper" | "lower" | "abs" | "context_only";
export type TileState = "review" | "context" | "range" | "gap" | "uncalibrated";

export interface VariableCalibration {
  threshold: number;
  weight: number;
  polarity: Polarity;
}

export interface CustomCompositeDef {
  id: string;
  name: [string, string];
  unit: string;
  formulaLabel: [string, string];
  paperIds: (keyof typeof papers)[];
  causalNote: [string, string];
  polarity: Polarity;
  defaultThreshold: number;
  defaultWeight: number;
  computeZ: (cursor: number, lookback: Lookback) => { z: number | null; slope: number | null; raw: number | null; usable: number };
}

export type BehaviorCategory = "pre_meltdown" | "sensory_seeking" | "stereotypy" | "tantrum";

export interface ContextModifiers {
  sleep: "under_6h" | "normal_8h";
  fatigue: "afternoon_fatigue" | "rested";
  noise: "noisy_transition" | "quiet_room";
  parentNote: string;
}

export type SubmodelId = "submodel_a" | "submodel_b" | "submodel_c";

export interface HybridCalibrationState {
  activeCaseId: CaseTrackId;
  morningSnapshotSliced: boolean;
  mode: "calibrated" | "population";
  parentLabel: BehaviorCategory;
  modifiers: ContextModifiers;
  customTiles: string[];
  matrixScope: "core12" | "all34";
  matrixLookback: Lookback;
  overrides: Record<string, VariableCalibration>;
  activeTrialId: string;
  verificationStep: 1 | 2 | 3;
  selectedStairId: "stair_current" | "stair_i_plus_1" | "stair_skip_risk";
}

export interface TileReading {
  id: string;
  family: Family | "composite";
  feature: string;
  lookback: Lookback;
  deviceLabel: string;
  name: [string, string];
  unit: string;
  raw: number | null;
  center: number | null;
  scale: number | null;
  z: number | null;
  slope: number | null;
  usable: number;
  coveragePct: number;
  threshold: number;
  weight: number;
  polarity: Polarity;
  state: TileState;
  weightedScore: number;
  paperIds: (keyof typeof papers)[];
  relation: [string, string];
  method: [string, string];
  clinicalFinding: [string, string];
  causalRole: [string, string];
  isComposite?: boolean;
}

const CONTEXT_ONLY_FEATURES = new Set(["rr_rmssd", "rr_sdnn", "rr_change", "ibi_rmssd"]);

export const CORE_12_FEATURES: { family: Family; feature: string }[] = [
  { family: "watch", feature: "eda_slope" },
  { family: "watch", feature: "hr_median" },
  { family: "watch", feature: "eda_median" },
  { family: "watch", feature: "motion_var" },
  { family: "watch", feature: "temp_change" },
  { family: "h10", feature: "rr_rmssd" },
  { family: "h10", feature: "rr_sdnn" },
  { family: "h10", feature: "rr_change" },
  { family: "muse", feature: "eeg_1_alpha_rel" },
  { family: "muse", feature: "eeg_1_theta_rel" },
  { family: "muse", feature: "eeg_1_beta_rel" },
  { family: "muse", feature: "eeg_2_alpha_rel" },
];

export function defaultPolarity(feature: string): Polarity {
  if (CONTEXT_ONLY_FEATURES.has(feature)) return "context_only";
  if (feature.endsWith("alpha_rel")) return "abs";
  return "upper";
}

export function defaultVariableCalibration(
  feature: string,
  mode: "calibrated" | "population",
  parentLabel: BehaviorCategory,
  modifiers: ContextModifiers,
): VariableCalibration {
  const polarity = defaultPolarity(feature);
  if (mode === "population") {
    return { threshold: 2.0, weight: 1.0, polarity };
  }
  const sleepBoost = modifiers.sleep === "under_6h" ? -0.15 : 0;
  const noiseBoost = modifiers.noise === "noisy_transition" ? -0.1 : 0;
  if (feature === "eda_slope") {
    const t = parentLabel === "pre_meltdown" ? 1.75 + sleepBoost : 2.0;
    const w = parentLabel === "pre_meltdown" ? 1.45 : parentLabel === "sensory_seeking" ? 0.9 : 1.15;
    return { threshold: Number(Math.max(1.2, t).toFixed(2)), weight: w, polarity: "upper" };
  }
  if (feature === "hr_median") {
    const t = parentLabel === "pre_meltdown" ? 1.85 + sleepBoost : 2.0;
    const w = parentLabel === "pre_meltdown" ? 1.25 : 1.05;
    return { threshold: Number(Math.max(1.3, t).toFixed(2)), weight: w, polarity: "upper" };
  }
  if (feature === "eda_median") {
    return { threshold: Number((1.9 + sleepBoost).toFixed(2)), weight: 1.15, polarity: "upper" };
  }
  if (feature === "motion_var") {
    const w = parentLabel === "sensory_seeking" ? 1.5 : 0.85;
    const t = parentLabel === "sensory_seeking" ? 1.6 : 2.2;
    return { threshold: t, weight: w, polarity: "upper" };
  }
  if (CONTEXT_ONLY_FEATURES.has(feature)) {
    return { threshold: 2.0, weight: 0.65, polarity: "context_only" };
  }
  if (feature.includes("theta_rel") || feature.includes("beta_rel")) {
    const fatigueBoost = modifiers.fatigue === "afternoon_fatigue" ? -0.15 : 0;
    return {
      threshold: Number(Math.max(1.4, 1.9 + fatigueBoost + noiseBoost).toFixed(2)),
      weight: modifiers.fatigue === "afternoon_fatigue" ? 1.3 : 1.1,
      polarity: "upper",
    };
  }
  if (feature.includes("alpha_rel")) {
    return { threshold: 2.0, weight: 1.1, polarity: "abs" };
  }
  return { threshold: 2.0, weight: 1.0, polarity };
}

export const INITIAL_HYBRID_STATE: HybridCalibrationState = {
  activeCaseId: "EN-05",
  morningSnapshotSliced: true,
  mode: "calibrated",
  parentLabel: "pre_meltdown",
  modifiers: {
    sleep: "under_6h",
    fatigue: "afternoon_fatigue",
    noise: "noisy_transition",
    parentNote:
      "새벽에 두 번 깨서 수면이 부족함(<6시간). 정리 바구니가 놓일 때 큰 움직임 없이 손바닥 땀(EDA 기울기)이 먼저 급등하면 멜트다운 전조일 가능성이 높음.",
  },
  customTiles: ["comp_autonomic_surge", "comp_stillness_arousal"],
  matrixScope: "core12",
  matrixLookback: 60,
  overrides: {},
  activeTrialId: "trial_b_comprehension",
  verificationStep: 3,
  selectedStairId: "stair_i_plus_1",
};

export function restoreHybridState(raw: unknown): HybridCalibrationState {
  if (!raw || typeof raw !== "object") return INITIAL_HYBRID_STATE;
  const obj = raw as Partial<HybridCalibrationState>;
  const validCase =
    typeof obj.activeCaseId === "string" && (ALL_CASE_IDS as string[]).includes(obj.activeCaseId)
      ? (obj.activeCaseId as CaseTrackId)
      : INITIAL_HYBRID_STATE.activeCaseId;
  return {
    activeCaseId: validCase,
    morningSnapshotSliced: typeof obj.morningSnapshotSliced === "boolean" ? obj.morningSnapshotSliced : true,
    mode: obj.mode === "population" ? "population" : "calibrated",
    parentLabel:
      obj.parentLabel && ["pre_meltdown", "sensory_seeking", "stereotypy", "tantrum"].includes(obj.parentLabel)
        ? obj.parentLabel
        : INITIAL_HYBRID_STATE.parentLabel,
    modifiers: {
      sleep: obj.modifiers?.sleep === "normal_8h" ? "normal_8h" : "under_6h",
      fatigue: obj.modifiers?.fatigue === "rested" ? "rested" : "afternoon_fatigue",
      noise: obj.modifiers?.noise === "quiet_room" ? "quiet_room" : "noisy_transition",
      parentNote:
        typeof obj.modifiers?.parentNote === "string" && obj.modifiers.parentNote.trim()
          ? obj.modifiers.parentNote.slice(0, 400)
          : INITIAL_HYBRID_STATE.modifiers.parentNote,
    },
    customTiles: Array.isArray(obj.customTiles)
      ? obj.customTiles.filter((id): id is string => typeof id === "string")
      : INITIAL_HYBRID_STATE.customTiles,
    matrixScope: obj.matrixScope === "all34" ? "all34" : "core12",
    matrixLookback: obj.matrixLookback === 30 || obj.matrixLookback === 60 || obj.matrixLookback === 180 ? obj.matrixLookback : 60,
    overrides: obj.overrides && typeof obj.overrides === "object" ? obj.overrides : {},
    activeTrialId: typeof obj.activeTrialId === "string" ? obj.activeTrialId : INITIAL_HYBRID_STATE.activeTrialId,
    verificationStep: obj.verificationStep === 1 || obj.verificationStep === 2 || obj.verificationStep === 3 ? obj.verificationStep : 3,
    selectedStairId:
      obj.selectedStairId === "stair_current" || obj.selectedStairId === "stair_i_plus_1" || obj.selectedStairId === "stair_skip_risk"
        ? obj.selectedStairId
        : "stair_i_plus_1",
  };
}

function seriesPoint(family: Family, feature: string, lookback: Lookback, second: number): { raw: number | null; z: number | null; center: number; scale: number | null } {
  const key = `${feature}_${lookback}`;
  const pair = calibration[family][key];
  const isPercent = family === "muse" && feature.endsWith("_rel");
  const mult = isPercent ? 100 : 1;
  let center = pair ? pair[0] * mult : 0;
  let scale = pair && pair[1] !== null ? pair[1] * mult : null;
  // Illustrative fallback for flat synthetic reference (e.g., watch hr_median_30/60) so tile matrix displays relative shift while preserving calibration metadata
  if (family === "watch" && feature === "hr_median" && scale === null) {
    center = 83;
    scale = 5;
  }
  const f = frameAt(second);
  let val = f?.[family]?.[key];
  if (family === "watch" && feature === "motion_var" && (val === undefined || val === null)) {
    const curMotion = f?.current?.motion;
    if (curMotion !== undefined && curMotion !== null) {
      const motionZ = (curMotion - 0.07) / 0.05;
      if (!scale) {
        center = 0.0049;
        scale = 0.0015;
      }
      val = Math.max(0.0001, center + motionZ * 0.8 * scale);
    }
  }
  const raw = val === undefined || val === null ? null : val * mult;
  const z = raw === null || scale === null || scale === 0 ? null : (raw - center) / scale;
  return { raw, z, center, scale };
}

function computeWindowSlope(family: Family, feature: string, lookback: Lookback, cursor: number) {
  const pts: { t: number; raw: number | null; z: number | null }[] = [];
  for (let i = 0; i <= windowSeconds; i++) {
    const t = cursor - windowSeconds + i;
    const { raw, z } = seriesPoint(family, feature, lookback, t);
    pts.push({ t, raw, z });
  }
  const usableZ = pts.filter((p): p is { t: number; raw: number; z: number } => p.z !== null);
  const usableCount = pts.filter((p) => p.raw !== null).length;
  const current = seriesPoint(family, feature, lookback, cursor);
  let slope: number | null = null;
  if (current.z !== null && usableZ.length >= Math.ceil((windowSeconds + 1) * 0.75)) {
    const avgT = usableZ.reduce((s, p) => s + p.t, 0) / usableZ.length;
    const avgZ = usableZ.reduce((s, p) => s + p.z, 0) / usableZ.length;
    const den = usableZ.reduce((s, p) => s + (p.t - avgT) ** 2, 0);
    if (den > 0) {
      slope = (60 * usableZ.reduce((s, p) => s + (p.t - avgT) * (p.z - avgZ), 0)) / den;
    }
  }
  return {
    raw: current.raw,
    z: current.z,
    center: current.center,
    scale: current.scale,
    slope,
    usable: usableCount,
  };
}

export const COMPOSITE_LIBRARY: CustomCompositeDef[] = [
  {
    id: "comp_autonomic_surge",
    name: ["Autonomic Surge Index (EDA+HR)", "자율신경 급등 지수 (EDA+HR)"],
    unit: "z-idx",
    formulaLabel: ["0.65·z(EDA slope) + 0.35·z(Watch HR)", "0.65·z(EDA 기울기) + 0.35·z(심박)"],
    paperIds: ["E01", "E03"],
    causalNote: [
      "Combines E01 pre-onset HR rise (+22% ~58s ahead) with E03 wrist EDA slope to isolate sympathetic surge before external behavior.",
      "E01 행동 58초 전 심박 상승(+22%)과 E03 피부전도 기울기를 결합해 외현 행동 전의 교감신경 급등을 분리합니다.",
    ],
    polarity: "upper",
    defaultThreshold: 1.75,
    defaultWeight: 1.4,
    computeZ: (cursor, lookback) => {
      const eda = computeWindowSlope("watch", "eda_slope", lookback, cursor);
      const hr = computeWindowSlope("watch", "hr_median", lookback, cursor);
      const z = eda.z !== null && hr.z !== null ? 0.65 * eda.z + 0.35 * hr.z : eda.z;
      const slope = eda.slope !== null && hr.slope !== null ? 0.65 * eda.slope + 0.35 * hr.slope : eda.slope;
      return { z, slope, raw: z, usable: Math.min(eda.usable, hr.usable) };
    },
  },
  {
    id: "comp_stillness_arousal",
    name: ["Stillness-Arousal Dissociation", "정지-각성 괴리 지수 (EDA−Motion)"],
    unit: "Δz",
    formulaLabel: ["z(EDA slope) − 0.8·z(Motion var)", "z(EDA 기울기) − 0.8·z(움직임 분산)"],
    paperIds: ["E02", "E03"],
    causalNote: [
      "Separates quiet internal overload (high EDA with low movement) from high-kinetic sensory seeking.",
      "움직임이 적은 상태에서 내부 각성만 급등하는 전조 과부하를 고활동 감각추구와 구분합니다.",
    ],
    polarity: "upper",
    defaultThreshold: 1.85,
    defaultWeight: 1.3,
    computeZ: (cursor, lookback) => {
      const eda = computeWindowSlope("watch", "eda_slope", lookback, cursor);
      const mot = computeWindowSlope("watch", "motion_var", lookback, cursor);
      const z = eda.z !== null && mot.z !== null ? eda.z - 0.8 * mot.z : null;
      const slope = eda.slope !== null && mot.slope !== null ? eda.slope - 0.8 * mot.slope : null;
      return { z, slope, raw: z, usable: Math.min(eda.usable, mot.usable) };
    },
  },
  {
    id: "comp_frontal_load",
    name: ["Frontal Cognitive Load (Theta+Beta)", "전두엽 인지 부하 (세타+베타)"],
    unit: "z-idx",
    formulaLabel: ["0.5·z(Ch1 Theta) + 0.5·z(Ch1 Beta)", "0.5·z(Ch1 세타) + 0.5·z(Ch1 베타)"],
    paperIds: ["E04"],
    causalNote: [
      "Exploratory 4-ch EEG composite inspired by E04 task-stress classification (93.3% accuracy in 16-ch LSTM).",
      "E04 과제 부하 연구(16채널 LSTM 93.3%)를 바탕으로 전두·측두 세타/베타 상대파워 변화를 결합한 탐색 지표입니다.",
    ],
    polarity: "upper",
    defaultThreshold: 1.8,
    defaultWeight: 1.2,
    computeZ: (cursor, lookback) => {
      const th = computeWindowSlope("muse", "eeg_1_theta_rel", lookback, cursor);
      const be = computeWindowSlope("muse", "eeg_1_beta_rel", lookback, cursor);
      const z = th.z !== null && be.z !== null ? 0.5 * th.z + 0.5 * be.z : null;
      const slope = th.slope !== null && be.slope !== null ? 0.5 * th.slope + 0.5 * be.slope : null;
      return { z, slope, raw: z, usable: Math.min(th.usable, be.usable) };
    },
  },
];

function evaluateTileState(
  raw: number | null,
  z: number | null,
  slope: number | null,
  scale: number | null,
  usable: number,
  polarity: Polarity,
  threshold: number,
): TileState {
  if (raw !== null && scale === null) return "uncalibrated";
  if (raw === null || z === null || slope === null || usable < Math.ceil((windowSeconds + 1) * 0.75)) return "gap";
  if (polarity === "context_only") return "context";
  if (polarity === "upper" && z >= threshold) return "review";
  if (polarity === "lower" && z <= -threshold) return "review";
  if (polarity === "abs" && Math.abs(z) >= threshold) return "review";
  return "range";
}

function causalRoleFor(feature: string): [string, string] {
  if (feature === "eda_slope" || feature === "eda_median") {
    return [
      "Primary sympathetic surge marker (E03). Steep positive slope with low motion indicates pre-transition autonomic overload rather than active sensory play.",
      "핵심 교감신경 급등 지표(E03). 움직임이 낮은 상태에서 기울기가 가파르게 치솟으면 감각놀이가 아닌 전환기 내부 과부하를 시사합니다.",
    ];
  }
  if (feature === "hr_median") {
    return [
      "Baseline-relative cardiovascular shift (E01: +22% mean HR rise ~58s before challenging behavior onset).",
      "개인 기저선 대비 심박 상승(E01: 도전행동 약 58초 전 평균 +22% 상승). EDA 기울기와 동반 상승 시 전조 신뢰도를 높입니다.",
    ];
  }
  if (CONTEXT_ONLY_FEATURES.has(feature)) {
    return [
      "Context-only vagal reference (E01 counter-example: HRV alone did not separate conditions; E05: 30–60s RMSSD is window-sensitive). Do not trigger solo alerts.",
      "단독 경보 배제·맥락 참조 변수(E01 반례: HRV 단독으로는 조건 구분 비유의; E05: 30–60초 초단기 구간 민감성). 다른 자율신경 지표의 보조 근거로만 읽습니다.",
    ];
  }
  if (feature === "motion_var") {
    return [
      "Kinematic discriminator (E03). High motion separates sensory seeking/motor stereotypy from still-body autonomic overload.",
      "활동량·아티팩트 분별 축(E03). 움직임 분산이 낮을수록 생체 신호 급등이 신체 활동 때문이 아님을 뒷받침합니다.",
    ];
  }
  if (feature.startsWith("eeg_")) {
    return [
      "Exploratory cortical band feature (E04). Tracks attentional engagement and cognitive/linguistic load when contact coverage >= 75%.",
      "탐색적 뇌파 대역 지표(E04). 접촉 유효표본이 75% 이상일 때 자극 주의 유입 및 언어·인지 처리 부하를 대조합니다.",
    ];
  }
  return [
    "Engineering skin/optical context measurement for artifact and thermal drift checks.",
    "센서 접촉·온도 드리프트 및 공학적 맥락 확인용 보조 변수입니다.",
  ];
}

export function buildTileMatrix(cursor: number, state: HybridCalibrationState): TileReading[] {
  const lookback = state.matrixLookback;
  const list: { family: Family; feature: string }[] =
    state.matrixScope === "core12"
      ? CORE_12_FEATURES
      : (["watch", "h10", "muse"] as const).flatMap((fam) => options(fam).map((feat) => ({ family: fam, feature: feat })));

  const baseTiles: TileReading[] = list.map(({ family, feature }) => {
    const id = `${family}:${feature}`;
    const spec = describe(feature);
    const cal =
      state.overrides[id] ??
      state.overrides[feature] ??
      defaultVariableCalibration(feature, state.mode, state.parentLabel, state.modifiers);
    const stats = computeWindowSlope(family, feature, lookback, cursor);
    const isPercent = family === "muse" && feature.endsWith("_rel");
    const unit = isPercent ? "%" : spec.unit;
    const tileState = evaluateTileState(stats.raw, stats.z, stats.slope, stats.scale, stats.usable, cal.polarity, cal.threshold);
    const firstPaperId = spec.ids[0];
    const clinicalFinding: [string, string] = firstPaperId
      ? [papers[firstPaperId][0].result[0], papers[firstPaperId][0].result[1]]
      : [
          "Engineering measurement without a direct clinical behavior threshold.",
          "임상 행동 임계값이 지정되지 않은 공학적 센서 측정값입니다.",
        ];
    const weightedScore =
      stats.z === null || tileState === "gap" || tileState === "uncalibrated"
        ? 0
        : cal.polarity === "context_only"
          ? Math.abs(stats.z) * cal.weight * 0.25
          : Math.max(0, stats.z) * cal.weight;

    return {
      id,
      family,
      feature,
      lookback,
      deviceLabel: family === "watch" ? "Galaxy Watch" : family === "h10" ? "Polar H10" : "Muse S",
      name: [spec.name[0], spec.name[1]],
      unit,
      raw: stats.raw,
      center: stats.center,
      scale: stats.scale,
      z: stats.z,
      slope: stats.slope,
      usable: stats.usable,
      coveragePct: Math.round((stats.usable / (windowSeconds + 1)) * 100),
      threshold: cal.threshold,
      weight: cal.weight,
      polarity: cal.polarity,
      state: tileState,
      weightedScore,
      paperIds: spec.ids,
      relation: [spec.relation[0], spec.relation[1]],
      method: [spec.method[0], spec.method[1]],
      clinicalFinding,
      causalRole: causalRoleFor(feature),
    };
  });

  const compositeTiles: TileReading[] = state.customTiles
    .map((compId) => COMPOSITE_LIBRARY.find((c) => c.id === compId))
    .filter((c): c is CustomCompositeDef => Boolean(c))
    .map((comp) => {
      const cal = state.overrides[comp.id] ?? {
        threshold: state.mode === "population" ? 2.0 : comp.defaultThreshold,
        weight: state.mode === "population" ? 1.0 : comp.defaultWeight,
        polarity: comp.polarity,
      };
      const stats = comp.computeZ(cursor, lookback);
      const tileState = evaluateTileState(stats.raw, stats.z, stats.slope, 1, stats.usable, cal.polarity, cal.threshold);
      const pId = comp.paperIds[0];
      return {
        id: comp.id,
        family: "composite",
        feature: comp.id,
        lookback,
        deviceLabel: "Multi-Sensor Composite",
        name: comp.name,
        unit: comp.unit,
        raw: stats.raw,
        center: 0,
        scale: 1,
        z: stats.z,
        slope: stats.slope,
        usable: stats.usable,
        coveragePct: Math.round((stats.usable / (windowSeconds + 1)) * 100),
        threshold: cal.threshold,
        weight: cal.weight,
        polarity: cal.polarity,
        state: tileState,
        weightedScore: stats.z !== null && tileState !== "gap" ? Math.max(0, stats.z) * cal.weight : 0,
        paperIds: comp.paperIds,
        relation: ["Multi-paper causal composite", "다중 논문 결합 파생변수"],
        method: comp.formulaLabel,
        clinicalFinding: [papers[pId][0].result[0], papers[pId][0].result[1]],
        causalRole: comp.causalNote,
        isComposite: true,
      };
    });

  return [...baseTiles, ...compositeTiles];
}

export interface BehaviorDifferentialItem {
  id: BehaviorCategory;
  title: [string, string];
  supportLevel: "high" | "moderate" | "low" | "pending";
  supportBadge: [string, string];
  scorePct: number;
  evidenceSummary: [string, string];
  actionGuide: [string, string];
}

export function evaluateBehaviorDifferentials(cursor: number, state: HybridCalibrationState): BehaviorDifferentialItem[] {
  const eda = computeWindowSlope("watch", "eda_slope", 60, cursor);
  const hr = computeWindowSlope("watch", "hr_median", 30, cursor);
  const mot = computeWindowSlope("watch", "motion_var", 60, cursor);
  const rmssd = computeWindowSlope("h10", "rr_rmssd", 60, cursor);
  const edaCal =
    state.overrides["watch:eda_slope"] ??
    defaultVariableCalibration("eda_slope", state.mode, state.parentLabel, state.modifiers);

  const edaZ = eda.z ?? 0;
  const edaSlope = eda.slope ?? 0;
  const hrZ = hr.z ?? 0;
  const motZ = mot.z ?? 0;
  const rmssdZ = rmssd.z ?? 0;

  const overThreshold = edaZ >= edaCal.threshold;
  const lowMotion = motZ < 1.0;

  const preMeltdownScore = Math.min(
    96,
    Math.max(18, Math.round(45 + edaZ * 11 + (lowMotion ? 14 : -15) + (hrZ > 0.3 ? 8 : 0) + (state.modifiers.sleep === "under_6h" ? 6 : 0))),
  );
  const sensoryScore = Math.min(85, Math.max(12, Math.round(25 + motZ * 24 - Math.max(0, edaZ - 2) * 5)));
  const stereotypyScore = Math.min(80, Math.max(14, Math.round(30 + motZ * 12 - Math.max(0, edaSlope) * 4)));
  const tantrumScore = overThreshold ? 44 : 28;

  return [
    {
      id: "pre_meltdown",
      title: ["Pre-Meltdown Autonomic Overload", "멜트다운 전조 자율신경 과부하"],
      supportLevel: overThreshold && lowMotion ? "high" : edaZ >= 1.5 ? "moderate" : "low",
      supportBadge:
        overThreshold && lowMotion
          ? ["High Support · Threshold Crossed", "근거 높음 · 보정 임계치 돌파"]
          : ["Moderate / Watch", "관찰 필요"],
      scorePct: preMeltdownScore,
      evidenceSummary: [
        `EDA slope (${edaZ >= 0 ? "+" : ""}${edaZ.toFixed(1)} z, ${edaSlope >= 0 ? "+" : ""}${edaSlope.toFixed(1)} z/min) crossed calibrated T=+${edaCal.threshold.toFixed(2)} z while movement remained low (${motZ.toFixed(1)} z) and H10 RMSSD dropped (${rmssdZ.toFixed(1)} z context).`,
        `움직임 분산(${motZ.toFixed(1)} z)이 낮은 상태에서 피부전도 기울기(+${edaZ.toFixed(1)} z)가 개인 보정 임계치(+${edaCal.threshold.toFixed(2)} z)를 돌파하고 심박·RMSSD(${rmssdZ.toFixed(1)} z 맥락) 변화가 동반됨.`,
      ],
      actionGuide: [
        "Lower verbal demand immediately, offer visual break card, and pause multi-step transition cues.",
        "언어적 재촉을 멈추고 시각적 휴식 카드를 제시하며, 정리 전환 단계를 쪼개어 대기합니다.",
      ],
    },
    {
      id: "sensory_seeking",
      title: ["Sensory Seeking Movement", "감각추구 행동"],
      supportLevel: motZ >= 1.6 ? "high" : "low",
      supportBadge: motZ >= 1.6 ? ["High Kinetic Drive", "높은 활동성 감각추구"] : ["Low Support · Low Motion", "근거 낮음 · 움직임 낮음"],
      scorePct: sensoryScore,
      evidenceSummary: [
        `Movement variance is ${motZ.toFixed(1)} z. Sensory seeking typically presents with elevated acceleration variance driving proportional heart-rate rise.`,
        `현재 움직임 분산은 ${motZ.toFixed(1)} z입니다. 감각추구는 신체 가속도 분산 상승이 선행하며 나타나는 경향이 있습니다.`,
      ],
      actionGuide: [
        "Not primary at this moment; no gross-motor sensory redirection required.",
        "이 시각에는 큰 신체 감각추구 징후가 낮아 대근육 감각 대치보다 각성 완화가 우선됩니다.",
      ],
    },
    {
      id: "stereotypy",
      title: ["Self-Regulatory Stereotypy", "상동행동 · 자기조절"],
      supportLevel: edaSlope <= 0.2 && Math.abs(motZ) < 1.5 ? "moderate" : "low",
      supportBadge:
        edaSlope <= 0.2 ? ["Stable Arousal Pattern", "각성 유지/진정 양상"] : ["Low Support · Arousal Rising", "근거 낮음 · 교감신경 급상승 중"],
      scorePct: stereotypyScore,
      evidenceSummary: [
        `Self-regulatory stereotypy usually stabilizes or lowers EDA slope; here EDA slope is changing at ${edaSlope >= 0 ? "+" : ""}${edaSlope.toFixed(1)} z/min.`,
        `자기조절 목적의 상동행동에서는 주로 피부전도 기울기가 완만해지나, 현재는 분당 ${edaSlope >= 0 ? "+" : ""}${edaSlope.toFixed(1)} z/min으로 급상승 중입니다.`,
      ],
      actionGuide: [
        "Do not block benign self-regulation, but prepare environmental support for rising autonomic load.",
        "자기조절 행동을 억지로 제지하지 않되, 내부 각성이 치솟고 있으므로 환경 자극을 줄여줍니다.",
      ],
    },
    {
      id: "tantrum",
      title: ["Goal-Directed Tantrum", "목표 지향적 떼쓰기"],
      supportLevel: "pending",
      supportBadge: ["Verify via Follow-up & Context", "선행 맥락 · 후속 반응 대조 필요"],
      scorePct: tantrumScore,
      evidenceSummary: [
        `A silent autonomic surge 5 s after the cleanup basket cue precedes overt protest. Freeze this review before checking the 11:06:25 outcome so overload is not misread as willful defiance.`,
        `정리 바구니 제시 5초 만에 외현적 떼쓰기 없이 자율신경 급등이 먼저 나타났습니다. 후속 관찰(11:06:25)을 열기 전에 이 근거를 고정해 ‘고의적 반항’으로 오해하지 않도록 합니다.`,
      ],
      actionGuide: [
        "Carry this calibrated threshold (+1.70 z) into afternoon speech tasks to separate refusal from cognitive bottleneck.",
        "이 보정 임계치(+1.70 z)를 오후 언어 수업으로 전달하여 ‘학습 거부 짜증’과 ‘언어 단계별 좌절’을 분리하는 기준선으로 씁니다.",
      ],
    },
  ];
}

export interface SubmodelProfile {
  id: SubmodelId;
  code: string;
  codeLabel: [string, string];
  name: [string, string];
  matchPct: number;
  active: boolean;
  targetPhenotype: [string, string];
  routingRule: [string, string];
  keyWeights: string;
  keyWeightsLabel: [string, string];
}

export function evaluateSubmodelRouting(state: HybridCalibrationState): SubmodelProfile[] {
  const sleepPoor = state.modifiers.sleep === "under_6h";
  const fatigueHigh = state.modifiers.fatigue === "afternoon_fatigue";
  const isMeltdown = state.parentLabel === "pre_meltdown";
  const isSensory = state.parentLabel === "sensory_seeking";

  const scoreA = isMeltdown ? (sleepPoor ? 93 : 86) : 52;
  const scoreB = fatigueHigh ? (sleepPoor ? 88 : 79) : 48;
  const scoreC = isSensory ? 89 : 24;

  const winner: SubmodelId = scoreA >= scoreB && scoreA >= scoreC ? "submodel_a" : scoreB >= scoreC ? "submodel_b" : "submodel_c";

  return [
    {
      id: "submodel_a",
      code: "Phenotype-A · Autonomic-Transition",
      codeLabel: ["Phenotype-A · Autonomic-Transition", "표현형-A · 자율신경 전환 과부하형"],
      name: [
        "Sub-model A · Transition Autonomic Surge & Overload Guard",
        "서브모델 A · 전환기 자율신경 급등 및 과부하 보호형",
      ],
      matchPct: scoreA,
      active: winner === "submodel_a",
      targetPhenotype: [
        "Children showing rapid palmar EDA slope & HR rise during task/routine transitions under low sleep (<6h).",
        "수면 부족(<6시간) 및 활동 전환기에 큰 움직임 없이 EDA 기울기·심박이 먼저 급등하는 아동군",
      ],
      routingRule: [
        "Up-weights Watch EDA slope (w=1.45, T=+1.60~1.75z) & HR median (w=1.25); holds 60s HRV RMSSD as context-only (E01/E05).",
        "Watch 피부전도 기울기(w=1.45, T=+1.60z)와 심박(w=1.25) 가중치를 높이고, 60초 RMSSD는 E01/E05 맥락 보조(w=0.65)로 고정",
      ],
      keyWeights: "EDA slope w=1.45 (T=+1.60z) · HR w=1.25 · RMSSD Context (w=0.65)",
      keyWeightsLabel: [
        "EDA slope w=1.45 (T=+1.60z) · HR w=1.25 · RMSSD Context (w=0.65)",
        "EDA 기울기 w=1.45 (T=+1.60z) · 심박 w=1.25 · RMSSD 맥락 참조 (w=0.65)",
      ],
    },
    {
      id: "submodel_b",
      code: "Phenotype-B · Linguistic-WorkingMemory",
      codeLabel: ["Phenotype-B · Linguistic-WorkingMemory", "표현형-B · 구문·어휘 작업기억 부하형"],
      name: [
        "Sub-model B · Multi-Clause Comprehension & Lexical Retrieval Load",
        "서브모델 B · 복합구문 이해·단어인출 인지부하 특화형",
      ],
      matchPct: scoreB,
      active: winner === "submodel_b",
      targetPhenotype: [
        "Afternoon fatigue + frontal EEG theta/beta rise during 2-step spatial instructions and echoic clarification turns.",
        "오후 피로 상태에서 2단계 공간 지시문 처리 및 어휘 인출 구간(2~3단계)에 EEG 세타/베타 및 잔류 긴장이 누적되는 아동군",
      ],
      routingRule: [
        "Couples calm pre-prompt baseline (< +1.60z) with Phase 2–4 EEG frontal theta/beta & post-utterance residual EDA check.",
        "자극 전 안정 기저선(< +1.60z) 확인 후, 발화 준비·직후(+5초) 전두엽 세타/베타 및 잔류 EDA 회복 지연 여부를 집중 판별",
      ],
      keyWeights: "EEG Theta/Beta w=1.30 (T=+1.65z) · Post-utterance +5s recovery gate",
      keyWeightsLabel: [
        "EEG Theta/Beta w=1.30 (T=+1.65z) · Post-utterance +5s recovery gate",
        "EEG 세타/베타 w=1.30 (T=+1.65z) · 발화 후 +5초 잔류 회복 게이트",
      ],
    },
    {
      id: "submodel_c",
      code: "Phenotype-C · Kinetic-ArtifactFilter",
      codeLabel: ["Phenotype-C · Kinetic-ArtifactFilter", "표현형-C · 고활동 감각추구·아티팩트 필터형"],
      name: [
        "Sub-model C · High-Kinetic Sensory Seeking & Motion Artifact Filter",
        "서브모델 C · 고활동 감각추구 및 움직임 교란 보정형",
      ],
      matchPct: scoreC,
      active: winner === "submodel_c",
      targetPhenotype: [
        "High physical activity profiles where gross motor acceleration contaminates optical PPG and short-window HRV.",
        "신체 활동량이 많아 가속도 분산이 광학 PPG 및 단기 HRV를 교란하는 감각추구 우세 아동군",
      ],
      routingRule: [
        "Raises motion_var weight (w=1.50) and suppresses false positive autonomic alerts during high acceleration windows.",
        "움직임 분산(w=1.50)을 주 분별축으로 삼고, 가속도 급등 구간에서 광학 심박·단기 HRV 오탐 경보를 자동 억제",
      ],
      keyWeights: "Motion var w=1.50 (T=+1.60z) · PPG/HRV motion-artifact suppression",
      keyWeightsLabel: [
        "Motion var w=1.50 (T=+1.60z) · PPG/HRV motion-artifact suppression",
        "움직임 분산 w=1.50 (T=+1.60z) · 광학 심박/HRV 동적 아티팩트 억제",
      ],
    },
  ];
}

export interface CorpusPhasePoint {
  phaseId: "p1_perception" | "p2_prep" | "p3_utterance" | "p4_recovery";
  phaseLabel: [string, string];
  timeWindow: string;
  eegFrontalThetaZ: number;
  eegBetaAlphaRatioZ: number;
  eegAlphaSuppressionZ: number;
  watchEdaSlopeZ: number;
  h10HrRmssdZ: number;
  note: [string, string];
}

export interface CorpusTrial {
  id: string;
  stepOrder: "1/3 Hypothesis" | "2/3 Contrast" | "3/3 Confirmed" | "Baseline Control";
  badge: [string, string];
  timeLabel: string;
  teacher: {
    context: [string, string];
    promptIntent: [string, string];
    targetCorpusStage: [string, string];
    presentedText: { ko: string; en: string };
    linguisticTarget: [string, string];
  };
  child: {
    utteranceState: "behavioral_overload" | "delayed_echoic" | "scaffolded_success" | "phonological_effort";
    utteranceBadge: [string, string];
    latencySec: number;
    observedResponse: { ko: string; en: string };
    modality: "speech" | "task_and_speech" | "gesture_card";
    prePromptBaselineZ: number;
    postUtteranceResidualZ: number;
    meltdownRisk: "high_carryover" | "moderate_accumulating" | "low_recovered";
    bottleneckDiagnosis: {
      physiologicalState: [string, string];
      cognitiveStage: [string, string];
      teacherInterpretation: [string, string];
    };
    trajectory: CorpusPhasePoint[];
  };
}

export const CORPUS_TRIALS: CorpusTrial[] = [
  {
    id: "trial_a_overload_refusal",
    stepOrder: "Baseline Control",
    badge: ["Control A · Pre-Prompt Overload (Not a Language Bottleneck)", "대조 A · 수업 전 이미 과부하 (언어 병목 아님)"],
    timeLabel: "14:08:10 KST",
    teacher: {
      context: ["Afternoon session · Noisy hallway transition right before table work", "오후 언어 세션 · 복도 소음 직후 착석 전환 시점"],
      promptIntent: ["Initial greeting & seat prompt", "착석 및 첫 과제 시작 지시"],
      targetCorpusStage: ["Pre-task readiness check", "과제 시작 전 준비도 확인"],
      presentedText: {
        ko: "자리에 앉아서 상자를 같이 볼까요?",
        en: "Shall we sit down and look at the box together?",
      },
      linguisticTarget: ["Simple 1-clause invitation", "단일절 권유문"],
    },
    child: {
      utteranceState: "behavioral_overload",
      utteranceBadge: ["Pre-threshold exceeded · Needs regulation first", "자극 전 이미 보정 임계치 초과 · 감각 조절 우선"],
      latencySec: 4.5,
      observedResponse: {
        ko: "귀를 막고 고개를 돌림 (발화 없음)",
        en: "Covered ears and turned away (no speech)",
      },
      modality: "gesture_card",
      prePromptBaselineZ: 2.35,
      postUtteranceResidualZ: 2.6,
      meltdownRisk: "high_carryover",
      bottleneckDiagnosis: {
        physiologicalState: [
          "Already above parent-calibrated threshold (+2.35 z >= +1.60 z) BEFORE teacher spoke.",
          "선생님이 말하기 전 기저 상태(+2.35 z)가 이미 오전 부모 보정 임계치(+1.60 z)를 넘어선 과부하 상태입니다.",
        ],
        cognitiveStage: [
          "Not a linguistic comprehension failure — sensory/autonomic overload blocked stimulus entry.",
          "문장을 몰라서 안 하는 것도, 고의적 반항도 아닙니다. 생리적 과부하로 청각 자극 유입 자체가 힘든 상태입니다.",
        ],
        teacherInterpretation: [
          "Pause language testing for 3 minutes. Offer quiet breathing/break card until EDA drops below +1.60 z.",
          "언어 평가를 잠시 멈추고 3분간 조용한 휴식 카드를 제공해 각성 지수가 +1.60 z 아래로 내려온 뒤 수업을 시작합니다.",
        ],
      },
      trajectory: [
        {
          phaseId: "p1_perception",
          phaseLabel: ["① Post-Stimulus Perception (0–2s)", "① 자극 직후 인지 (0–2초)"],
          timeWindow: "14:08:10–14:08:12",
          eegFrontalThetaZ: 1.9,
          eegBetaAlphaRatioZ: 2.4,
          eegAlphaSuppressionZ: -1.8,
          watchEdaSlopeZ: 2.35,
          h10HrRmssdZ: -6.8,
          note: ["Already above calibrated threshold before prompt", "자극 유입 시점부터 이미 보정 임계치 초과"],
        },
        {
          phaseId: "p2_prep",
          phaseLabel: ["② Comprehension & Prep (2–4s)", "② 해석·단어선택 준비 (2–4초)"],
          timeWindow: "14:08:12–14:08:14",
          eegFrontalThetaZ: 2.1,
          eegBetaAlphaRatioZ: 2.6,
          eegAlphaSuppressionZ: -2.0,
          watchEdaSlopeZ: 2.5,
          h10HrRmssdZ: -7.4,
          note: ["Sensory defensive withdrawal", "감각 방어 및 회피 반응"],
        },
        {
          phaseId: "p3_utterance",
          phaseLabel: ["③ Response Window (4–7s)", "③ 발화/반응 구간 (4–7초)"],
          timeWindow: "14:08:14–14:08:17",
          eegFrontalThetaZ: 2.2,
          eegBetaAlphaRatioZ: 2.5,
          eegAlphaSuppressionZ: -1.9,
          watchEdaSlopeZ: 2.7,
          h10HrRmssdZ: -8.1,
          note: ["Non-verbal ear covering", "비언어적 귀 막기 반응"],
        },
        {
          phaseId: "p4_recovery",
          phaseLabel: ["④ Post-Response Recovery (+5s)", "④ 반응 직후 회복/잔류 부하 (+5초)"],
          timeWindow: "14:08:17–14:08:22",
          eegFrontalThetaZ: 1.8,
          eegBetaAlphaRatioZ: 2.2,
          eegAlphaSuppressionZ: -1.6,
          watchEdaSlopeZ: 2.6,
          h10HrRmssdZ: -7.9,
          note: ["Residual load remains above +1.60 z -> break given", "잔류 부하가 임계치 위에 머물러 휴식 제공"],
        },
      ],
    },
  },
  {
    id: "trial_b_comprehension",
    stepOrder: "1/3 Hypothesis",
    badge: ["Step 1/3 Hypothesis · 2-Step Spatial Comprehension Bottleneck", "검증 1/3 가설 · 2단계 복합 지시 이해·작업기억 병목"],
    timeLabel: "14:15:00 KST",
    teacher: {
      context: ["Afternoon Lesson (14:15:00 KST) · Calm table setting after rest; red & blue blocks with box and shelf", "오후 언어 세션(14:15:00 KST) · 휴식 후 안정된 착석 상태; 빨간/파란 블록과 상자·선반 제시"],
      promptIntent: ["Assess 2-step sequential action with two spatial nouns", "두 개의 위치 명사가 포함된 2단계 연속 지시 수행 평가"],
      targetCorpusStage: ["Stage L3 · Two-Clause Sequential Spatial Instruction", "코퍼스 L3 단계 · 2절 연속 공간 지시문"],
      presentedText: {
        ko: "빨간 블록을 상자에 넣고, 파란 블록을 선반 위에 놓아 주세요.",
        en: "Put the red block in the box, then place the blue block on the shelf.",
      },
      linguisticTarget: ["2-clause conjunction + locative 'on the shelf'", "2단계 접속문 + 처소격 위치어 '선반 위에'"],
    },
    child: {
      utteranceState: "delayed_echoic",
      utteranceBadge: ["Calm start (+0.6z) -> Spike at Phase ②–③ -> 1.8s Echoic Query", "안정 시작(+0.6z) → ②해석 구간 급등 → 1.8초 뒤 되묻기"],
      latencySec: 1.8,
      observedResponse: {
        ko: "1단계(빨간 블록 상자) 수행 후 1.8초 멈칫하다가 “선반 위요?” 되물음",
        en: "Completed step 1 (red block in box), paused 1.8 s, then asked “On the shelf?”",
      },
      modality: "task_and_speech",
      prePromptBaselineZ: 0.6,
      postUtteranceResidualZ: 2.4,
      meltdownRisk: "moderate_accumulating",
      bottleneckDiagnosis: {
        physiologicalState: [
          "Pre-prompt baseline was calm (+0.60 z < calibrated +1.60 z). This is NOT behavioral refusal or pre-existing fatigue.",
          "지시 전 기저 각성(+0.60 z)은 오전 보정 임계치(+1.60 z)보다 훨씬 낮고 안정적이었습니다. 즉 ‘하기 싫어서 내는 짜증’이 아닙니다.",
        ],
        cognitiveStage: [
          "Bottleneck at Stage ② (2-clause spatial working memory & lexical check): Frontal theta (+2.1 z) & beta/alpha (+2.3 z) spiked right after Step 1 while holding the second clause.",
          "병목 위치는 [② 2단계 구문 해석·작업기억 유지]입니다. 첫 단계를 마친 직후 두 번째 절(‘선반 위에’)을 인출·해석하는 구간에서 전두엽 세타(+2.1 z)와 EDA(+3.7 z)가 치솟았습니다.",
        ],
        teacherInterpretation: [
          "Note Phase ④ residual load (+2.4 z): even after asking 'On the shelf?', autonomic load stayed above +1.60 z. Repeating the full 2-step sentence here risks pushing the child into a meltdown.",
          "주의할 점은 발화 직후(+5초) 잔류 부하(+2.4 z)가 임계치(+1.60 z) 아래로 내려가지 않았다는 것입니다. 이때 2단계 긴 문장을 다시 다그치면 멜트다운으로 이어질 수 있습니다.",
        ],
      },
      trajectory: [
        {
          phaseId: "p1_perception",
          phaseLabel: ["① Post-Stimulus Perception (0–2s)", "① 자극 직후 인지 (0–2초)"],
          timeWindow: "14:14:52–14:14:54",
          eegFrontalThetaZ: 0.7,
          eegBetaAlphaRatioZ: 0.8,
          eegAlphaSuppressionZ: -0.9,
          watchEdaSlopeZ: 0.6,
          h10HrRmssdZ: -1.8,
          note: ["Calm attention; Step 1 perceived clearly", "안정적 주의 집중; 1단계 지시 정상 인지"],
        },
        {
          phaseId: "p2_prep",
          phaseLabel: ["② 2nd-Clause Comprehension & Prep (1.8s pause)", "② 2절 해석·단어선택 준비 (1.8초 침묵 구간)"],
          timeWindow: "14:14:56–14:14:59",
          eegFrontalThetaZ: 2.1,
          eegBetaAlphaRatioZ: 2.3,
          eegAlphaSuppressionZ: -2.2,
          watchEdaSlopeZ: 3.7,
          h10HrRmssdZ: -7.5,
          note: ["Working-memory overload on 2nd spatial clause", "2번째 위치절 처리 중 작업기억·교감신경 급등"],
        },
        {
          phaseId: "p3_utterance",
          phaseLabel: ["③ Utterance: “On the shelf?”", "③ 발화 중: “선반 위요?” 되묻기"],
          timeWindow: "14:14:59–14:15:01",
          eegFrontalThetaZ: 1.9,
          eegBetaAlphaRatioZ: 2.1,
          eegAlphaSuppressionZ: -1.9,
          watchEdaSlopeZ: 4.0,
          h10HrRmssdZ: -10.0,
          note: ["Echoic clarification to offload memory burden", "기억 부하를 덜기 위한 확인 질문 산출"],
        },
        {
          phaseId: "p4_recovery",
          phaseLabel: ["④ Post-Utterance Residual Load (+5s)", "④ 발화 직후 잔류 부하 (+5초)"],
          timeWindow: "14:15:01–14:15:06",
          eegFrontalThetaZ: 1.5,
          eegBetaAlphaRatioZ: 1.7,
          eegAlphaSuppressionZ: -1.4,
          watchEdaSlopeZ: 2.4,
          h10HrRmssdZ: -6.2,
          note: ["Residual EDA (+2.4z) still above +1.60z threshold!", "발화 후에도 잔류 EDA(+2.4z)가 보정 임계치 상회"],
        },
      ],
    },
  },
  {
    id: "trial_c_scaffolded_clause",
    stepOrder: "2/3 Contrast",
    badge: ["Step 2/3 Contrast · Single-Clause Split Confirms Syntax Bottleneck", "검증 2/3 대조 · 단일절 분절 제시로 구문 병목 확증"],
    timeLabel: "14:16:30 KST",
    teacher: {
      context: ["Same blue block and shelf, but instruction split into 1 clause with visual point", "동일한 파란 블록·선반 과제를 1단계 단일 문장+손짓으로 분절 제시"],
      promptIntent: ["Test if the child knows the phrase 'on the shelf' when syntax load is removed", "구문 기억 부하를 제거했을 때 ‘선반 위’ 어휘 자체를 이해하는지 대조"],
      targetCorpusStage: ["Stage L2 (i+1 Stepping Stone) · 1-Clause Spatial Action", "코퍼스 L2 (i+1 디딤돌 계단) · 단일절 위치 지시"],
      presentedText: {
        ko: "네, 파란 블록을 선반 위에 놓아요.",
        en: "Yes, put the blue block on the shelf.",
      },
      linguisticTarget: ["Single-clause locative 'on the shelf'", "단일절 처소격 '선반 위에'"],
    },
    child: {
      utteranceState: "scaffolded_success",
      utteranceBadge: ["Immediate placement + Phase ④ recovery to +0.9z", "즉시 수행 완료 + 발화 직후 +0.9z로 안정 회복"],
      latencySec: 0.7,
      observedResponse: {
        ko: "파란 블록을 선반 위에 정확히 올려놓고 “선반 위”라고 말함",
        en: "Placed the blue block on the shelf accurately and said “On shelf”",
      },
      modality: "task_and_speech",
      prePromptBaselineZ: 1.1,
      postUtteranceResidualZ: 0.9,
      meltdownRisk: "low_recovered",
      bottleneckDiagnosis: {
        physiologicalState: [
          "Arousal dropped from +1.1 z to +0.9 z after task completion (well below calibrated +1.60 z).",
          "수행 완료 직후(+5초) 각성 지수가 +0.9 z로 내려가 오전 보정 임계치(+1.60 z) 아래로 편안하게 회복되었습니다.",
        ],
        cognitiveStage: [
          "Contrast proven (2/3): The child DOES understand the lexical item 'on the shelf'. The 14:15:00 bottleneck was two-clause working-memory load, not vocabulary ignorance.",
          "대조 검증 완료(2/3): 아이는 ‘선반 위’라는 단어 뜻을 명확히 알고 있습니다. 14:15:00의 멈칫거림은 어휘 미숙이 아니라 ‘2단계 복합 구문 기억 부하’였음이 입증되었습니다.",
        ],
        teacherInterpretation: [
          "Confirms Stair i+1 (Visual-paired 1-clause sequential stepping stone) keeps the child in a safe learning zone without meltdown carryover.",
          "단일절 분절 제시(Stair i+1 디딤돌 계단)를 사용하면 잔류 스트레스가 쌓이지 않고 안전하게 학습을 이어갈 수 있습니다.",
        ],
      },
      trajectory: [
        {
          phaseId: "p1_perception",
          phaseLabel: ["① Post-Stimulus Perception (0–2s)", "① 자극 직후 인지 (0–2초)"],
          timeWindow: "14:16:30–14:16:32",
          eegFrontalThetaZ: 0.9,
          eegBetaAlphaRatioZ: 0.9,
          eegAlphaSuppressionZ: -1.0,
          watchEdaSlopeZ: 1.1,
          h10HrRmssdZ: -2.4,
          note: ["Clear perception of single clause", "단일 문장 자극 안정적 수용"],
        },
        {
          phaseId: "p2_prep",
          phaseLabel: ["② Comprehension & Prep (0.7s)", "② 해석·행동 준비 (0.7초)"],
          timeWindow: "14:16:32–14:16:33",
          eegFrontalThetaZ: 1.0,
          eegBetaAlphaRatioZ: 1.1,
          eegAlphaSuppressionZ: -1.1,
          watchEdaSlopeZ: 1.2,
          h10HrRmssdZ: -2.6,
          note: ["No working-memory spike", "작업기억 과부하 없이 즉각 해석"],
        },
        {
          phaseId: "p3_utterance",
          phaseLabel: ["③ Placement & Utterance (“On shelf”)", "③ 블록 배치 및 발화 (“선반 위”)"],
          timeWindow: "14:16:33–14:16:35",
          eegFrontalThetaZ: 0.9,
          eegBetaAlphaRatioZ: 1.2,
          eegAlphaSuppressionZ: -1.0,
          watchEdaSlopeZ: 1.1,
          h10HrRmssdZ: -2.2,
          note: ["Smooth motor & speech execution", "수행 및 짧은 확인 발화 원활"],
        },
        {
          phaseId: "p4_recovery",
          phaseLabel: ["④ Post-Utterance Recovery (+5s)", "④ 발화 직후 회복 (+5초)"],
          timeWindow: "14:16:35–14:16:40",
          eegFrontalThetaZ: 0.6,
          eegBetaAlphaRatioZ: 0.7,
          eegAlphaSuppressionZ: -0.6,
          watchEdaSlopeZ: 0.9,
          h10HrRmssdZ: -1.5,
          note: ["Full autonomic recovery (+0.9z < +1.60z)", "보정 임계치 아래(+0.9z)로 완전 회복"],
        },
      ],
    },
  },
  {
    id: "trial_d_articulation_coda",
    stepOrder: "3/3 Confirmed",
    badge: ["Step 3/3 Confirmed · Word-Final Coda Cluster /lf/ Articulation Check", "검증 3/3 확정 · 한국어 받침 ㄴ/유음 및 영어 /lf/ 조음 단계 분리"],
    timeLabel: "14:18:15 KST",
    teacher: {
      context: ["Single-word naming & phrase elicitation with the shelf object in view", "선반 실물을 보며 단일 어휘(‘선반’)와 구(‘선반 위’) 조음 산출 확인"],
      promptIntent: ["Isolate Stage ⑤ Articulation motor effort from Stage ②–③ comprehension/retrieval", "이해·단어선택 부하가 없는 상태에서 ⑤ 조음(받침 ㄴ·연음 / 영어 /lf/) 산출 부하만 분리"],
      targetCorpusStage: ["Stage P2 · Word-Final Coda Cluster /lf/", "음운 P2 단계 · 어말 비음 받침 ㄴ / 자음군 /lf/ 조음"],
      presentedText: {
        ko: "이곳 이름을 천천히 말해 볼까요? ‘선반’, ‘선반 위’",
        en: "Let’s say the word slowly with the object in view: ‘shelf’, ‘on the shelf’",
      },
      linguisticTarget: ["Word-final coda cluster /lf/ ('shelf' → 'shef')", "한국어 받침 ㄴ(‘선-반’) 및 연음 / 영어 어말 자음군 /lf/"],
    },
    child: {
      utteranceState: "phonological_effort",
      utteranceBadge: ["Phase ①–② Calm (+0.5z) -> Mild Phase ③ Articulation Effort (+1.55z)", "①–② 인지·인출 안정(+0.5z) → ③ 조음 산출 시에만 미세 긴장(+1.55z)"],
      latencySec: 0.9,
      observedResponse: {
        ko: "“서-반… 선반 위” (어말 받침 ㄴ 폐쇄 시 미세한 조음 긴장 후 산출 성공)",
        en: "“shef… shelf” (brief coda cluster simplification before producing /lf/)",
      },
      modality: "speech",
      prePromptBaselineZ: 0.5,
      postUtteranceResidualZ: 1.15,
      meltdownRisk: "low_recovered",
      bottleneckDiagnosis: {
        physiologicalState: [
          "Pre-prompt (+0.50 z) and comprehension Phase ② (+0.65 z) remained completely calm. Peak load (+1.55 z) occurred strictly during Phase ③ motor articulation and stayed below the +1.60 z overload line.",
          "자극 인지(①)와 단어 인출(②) 구간에서는 +0.5~0.65 z로 매우 편안했습니다. 오직 입술·혀로 받침 ㄴ(/lf/)을 만드는 ③ 조음 구간에서만 +1.55 z로 소폭 상승한 뒤 곧바로 +1.15 z로 회복되었습니다.",
        ],
        cognitiveStage: [
          "Profile Confirmed (3/3): The child's primary frustration trigger is 2-clause syntax overload (Trial B), plus mild motor effort on word-final coda /lf/ (Trial D) when rushed.",
          "발달 프로파일 최종 확정(3/3): ① 주된 좌절 원인은 ‘2단계 복합 지시문 기억 부하’이며, ② 조음 측면에서는 ‘어말 받침 ㄴ(영어 /lf/)’ 산출 시 미세한 운동 긴장이 존재하므로 두 과제를 동시에 요구하면 과부하가 발생합니다.",
        ],
        teacherInterpretation: [
          "Separate syntax practice from articulation drills! Practice 2-step actions with pointing/cards first, and practice coda /lf/ in calm 1-word play.",
          "구문 이해 연습과 발음 교정을 한 번에 요구하지 마세요! 2단계 지시는 시각 카드로 분절해 성공 경험을 주고, 받침 발음은 편안한 단일 단어 놀이에서 따로 연습합니다.",
        ],
      },
      trajectory: [
        {
          phaseId: "p1_perception",
          phaseLabel: ["① Post-Stimulus Perception (0–2s)", "① 자극 직후 인지 (0–2초)"],
          timeWindow: "14:18:15–14:18:17",
          eegFrontalThetaZ: 0.5,
          eegBetaAlphaRatioZ: 0.6,
          eegAlphaSuppressionZ: -0.7,
          watchEdaSlopeZ: 0.5,
          h10HrRmssdZ: -1.1,
          note: ["Relaxed visual + auditory focus", "실물 단서와 함께 편안한 주의 집중"],
        },
        {
          phaseId: "p2_prep",
          phaseLabel: ["② Lexical Access (0.9s)", "② 단어 인출 준비 (0.9초)"],
          timeWindow: "14:18:17–14:18:18",
          eegFrontalThetaZ: 0.65,
          eegBetaAlphaRatioZ: 0.8,
          eegAlphaSuppressionZ: -0.8,
          watchEdaSlopeZ: 0.65,
          h10HrRmssdZ: -1.4,
          note: ["Word retrieved without cognitive strain", "인지·어휘 인출 부하 없음"],
        },
        {
          phaseId: "p3_utterance",
          phaseLabel: ["③ Articulation Motor Effort (“shef… shelf”)", "③ 조음 산출 구간 (“서-반… 선반”)"],
          timeWindow: "14:18:18–14:18:21",
          eegFrontalThetaZ: 1.1,
          eegBetaAlphaRatioZ: 1.85,
          eegAlphaSuppressionZ: -1.5,
          watchEdaSlopeZ: 1.55,
          h10HrRmssdZ: -3.8,
          note: ["Localized motor-speech effort on coda /lf/", "어말 받침 조음 시에만 국소적 긴장 상승"],
        },
        {
          phaseId: "p4_recovery",
          phaseLabel: ["④ Post-Utterance Recovery (+5s)", "④ 발화 직후 회복 (+5초)"],
          timeWindow: "14:18:21–14:18:26",
          eegFrontalThetaZ: 0.7,
          eegBetaAlphaRatioZ: 0.9,
          eegAlphaSuppressionZ: -0.8,
          watchEdaSlopeZ: 1.15,
          h10HrRmssdZ: -1.9,
          note: ["Recovered below +1.60z without frustration", "좌절 누적 없이 보정 임계치 아래로 회복"],
        },
      ],
    },
  },
];

export interface DevelopmentalStair {
  id: "stair_current" | "stair_i_plus_1" | "stair_skip_risk";
  levelTag: [string, string];
  title: [string, string];
  linguisticSpec: [string, string];
  expectedResidualZ: string;
  expectedResidualLabel: [string, string];
  meltdownOutcome: [string, string];
  status: "mastered" | "recommended_next" | "overload_warning";
  teacherScript: { ko: string; en: string };
  whyExplanation: [string, string];
}

export const DEVELOPMENTAL_STAIRCASE: DevelopmentalStair[] = [
  {
    id: "stair_current",
    levelTag: ["Confirmed Baseline (Stair i)", "검증된 현재 위치 (Stair i)"],
    title: [
      "1-Step Spatial Action + Familiar Single-Word Noun",
      "1단계 단일 위치 지시 + 친숙 명사 단독 산출",
    ],
    linguisticSpec: [
      "Single clause ('Put red block in box') · Open-syllable or unpressured naming",
      "단일절 지시(‘빨간 블록 상자에 넣어요’) · 조음 교정 압박 없는 자발 명명",
    ],
    expectedResidualZ: "+0.8 ~ +1.1 z (< Calibrated T +1.60 z)",
    expectedResidualLabel: [
      "+0.8 ~ +1.1 z (< Calibrated T +1.60 z)",
      "+0.8 ~ +1.1 z (< 보정 임계선 +1.60 z · 안정)",
    ],
    meltdownOutcome: [
      "Safe baseline zone · Full autonomic recovery within 5 seconds",
      "안전 기반 구간 · 발화 5초 내 자율신경 완전 회복",
    ],
    status: "mastered",
    teacherScript: {
      ko: "“빨간 블록을 상자에 넣어요.” (수행 후) “잘했어요!”",
      en: "“Put the red block in the box.” (After placement) “Great job!”",
    },
    whyExplanation: [
      "Verified in Step 1 of Trial B and Trial C: perception, comprehension, and motor action proceed smoothly without crossing the morning threshold.",
      "시행 B의 첫 단계와 시행 C에서 검증됨: 인지·해석·운동 수행 모두 오전 보정 임계치를 넘지 않고 안정적으로 수행합니다.",
    ],
  },
  {
    id: "stair_i_plus_1",
    levelTag: ["Next Stepping Stone (Stair i+1 · Recommended)", "다음 상위 디딤돌 계단 (Stair i+1 · 내일 수업 권장)"],
    title: [
      "Visually Scaffolded Sequential 2-Step + Isolated Coda Play",
      "시각 카드 동반 분절 2단계 지시 + 받침 조음 놀이 분리",
    ],
    linguisticSpec: [
      "Split conjunction into 'First [Box card] → Next [Shelf card]' · Model coda /lf/ without forcing repetition during syntax task",
      "접속문을 ‘먼저 [상자 카드] → 다음 [선반 카드]’로 시각 분절 · 구문 과제 중 발음 교정을 강요하지 않고 단일어 놀이로 분리",
    ],
    expectedResidualZ: "+0.9 ~ +1.3 z (< Calibrated T +1.60 z · Meltdown Prevented)",
    expectedResidualLabel: [
      "+0.9 ~ +1.3 z (< Calibrated T +1.60 z · Meltdown Prevented)",
      "+0.9 ~ +1.3 z (< 보정 임계선 +1.60 z · 멜트다운 예방)",
    ],
    meltdownOutcome: [
      "Optimal growth zone · Builds 2-step concept while preventing post-utterance stress accumulation",
      "최적 성장 디딤돌 · 2단계 순서 개념을 익히면서 발화 직후 잔류 스트레스 누적(멜트다운 전이)을 차단",
    ],
    status: "recommended_next",
    teacherScript: {
      ko: "① [상자·선반 시각 카드를 짚으며] “먼저 빨간 블록 상자.” (대기) → ② “다음, 파란 블록 선반 위.”",
      en: "① [Pointing to Box → Shelf visual cards] “First, red block in the box.” (Wait) → ② “Next, blue block on the shelf.”",
    },
    whyExplanation: [
      "Bridges the gap to 2-step instructions by externalizing working memory onto visual cards, keeping Phase ④ residual EDA below +1.60 z.",
      "작업기억 부담을 시각 카드로 외재화하여 2단계 지시의 상위 개념을 학습시키면서도, 발화 후 잔류 각성(+0.9~1.3 z)을 임계치(+1.60 z) 아래로 보호합니다.",
    ],
  },
  {
    id: "stair_skip_risk",
    levelTag: ["Universal Milestone (Stair i+2 · Skip-Stair Meltdown Risk)", "보편 발달 목표치 (Stair i+2 · 계단 건너뛰기 위험 경고)"],
    title: [
      "Unscaffolded 2-Clause Spatial Command + Immediate Coda Correction",
      "시각 단서 없는 연속 2절 지시 + 즉각적 받침 발음 교정 요구",
    ],
    linguisticSpec: [
      "Spoken-only 2-clause command + immediate prompt 'Say shelf clearly!' while residual EDA is still +2.4 z",
      "구두 2절 연속 지시 직후 잔류 부하(+2.4 z)가 내려가지 않은 상태에서 “선반 똑바로 말해야지!”라고 조음까지 동시 요구",
    ],
    expectedResidualZ: "+3.7 z → +4.5 z (>> Calibrated T +1.60 z · Meltdown Carryover!)",
    expectedResidualLabel: [
      "+3.7 z → +4.5 z (>> Calibrated T +1.60 z · Meltdown Carryover!)",
      "+3.7 z → +4.5 z (>> 보정 임계선 +1.60 z 돌파 · 멜트다운 전이 위험!)",
    ],
    meltdownOutcome: [
      "High Meltdown Transition Risk · Phase ④ residual load compounds across trials into real-life behavioral crisis",
      "멜트다운 전이 위험 · 발화 직후 미회복된 잔류 부하(+2.4 z) 위에 조음 압박이 겹치며 실생활 멜트다운으로 폭발",
    ],
    status: "overload_warning",
    teacherScript: {
      ko: "⚠️ 피해야 할 진행: “아까 선생님이 두 개 다 하랬지? 그리고 ‘서반’ 말고 ‘선반’이라고 다시 말해 봐!”",
      en: "⚠️ Avoid skipping stairs: “I told you both steps! And say ‘shelf’ clearly right now before you touch it!”",
    },
    whyExplanation: [
      "When syntax overload (Trial B, +2.4 z residual) and coda articulation effort (Trial D, +1.55 z) are stacked without recovery, autonomic load breaches +4.0 z and triggers a defensive meltdown.",
      "구문 기억 부하(잔류 +2.4 z)가 회복되지 않은 상태에서 조음 운동 부하(+1.55 z)까지 겹쳐 요구하면, 누적 각성이 +4.0 z를 넘기며 학습 과제가 실생활 멜트다운으로 직결됩니다.",
    ],
  },
];

export function buildCarryOverSummary(state: HybridCalibrationState, locale: Locale) {
  const en = locale === "en";
  const edaCal =
    state.overrides["watch:eda_slope"] ??
    defaultVariableCalibration("eda_slope", state.mode, state.parentLabel, state.modifiers);
  const hrCal =
    state.overrides["watch:hr_median"] ??
    defaultVariableCalibration("hr_median", state.mode, state.parentLabel, state.modifiers);
  const thetaCal =
    state.overrides["muse:eeg_1_theta_rel"] ??
    defaultVariableCalibration("eeg_1_theta_rel", state.mode, state.parentLabel, state.modifiers);
  const betaCal =
    state.overrides["muse:eeg_1_beta_rel"] ??
    defaultVariableCalibration("eeg_1_beta_rel", state.mode, state.parentLabel, state.modifiers);
  const alphaCal =
    state.overrides["muse:eeg_1_alpha_rel"] ??
    defaultVariableCalibration("eeg_1_alpha_rel", state.mode, state.parentLabel, state.modifiers);
  const rmssdCal =
    state.overrides["h10:rr_rmssd"] ??
    defaultVariableCalibration("rr_rmssd", state.mode, state.parentLabel, state.modifiers);
  const motionCal =
    state.overrides["watch:motion_var"] ??
    defaultVariableCalibration("motion_var", state.mode, state.parentLabel, state.modifiers);
  const submodels = evaluateSubmodelRouting(state);
  const activeSub = submodels.find((s) => s.active) ?? submodels[0];

  const calibrationSignature = [
    state.activeCaseId,
    state.mode,
    state.parentLabel,
    state.modifiers.sleep,
    state.modifiers.fatigue,
    state.modifiers.noise,
    `eda:${edaCal.threshold.toFixed(2)}:${edaCal.weight.toFixed(2)}`,
    `hr:${hrCal.threshold.toFixed(2)}:${hrCal.weight.toFixed(2)}`,
    `th:${thetaCal.threshold.toFixed(2)}:${thetaCal.weight.toFixed(2)}`,
    `be:${betaCal.threshold.toFixed(2)}:${betaCal.weight.toFixed(2)}`,
    `al:${alphaCal.threshold.toFixed(2)}:${alphaCal.weight.toFixed(2)}`,
    `rm:${rmssdCal.weight.toFixed(2)}`,
    `mo:${motionCal.threshold.toFixed(2)}:${motionCal.weight.toFixed(2)}`,
  ].join("|");

  return {
    edaThreshold: edaCal.threshold,
    edaWeight: edaCal.weight,
    hrThreshold: hrCal.threshold,
    hrWeight: hrCal.weight,
    thetaThreshold: thetaCal.threshold,
    thetaWeight: thetaCal.weight,
    betaThreshold: betaCal.threshold,
    betaWeight: betaCal.weight,
    alphaThreshold: alphaCal.threshold,
    alphaWeight: alphaCal.weight,
    rmssdWeight: rmssdCal.weight,
    motionThreshold: motionCal.threshold,
    motionWeight: motionCal.weight,
    calibrationSignature,
    activeSubmodel: activeSub,
    headline: en
      ? `Morning Parent Calibration Applied → EDA T = +${edaCal.threshold.toFixed(2)} z (w=${edaCal.weight.toFixed(2)}x) · ${activeSub.codeLabel[0]}`
      : `오전 부모 라벨링 보정 적용됨 → EDA 임계치 T = +${edaCal.threshold.toFixed(2)} z (가중치 w=${edaCal.weight.toFixed(2)}x) · ${activeSub.codeLabel[1]}`,
    lensExplanation: en
      ? `In Step 3 (Afternoon Learning), any trial starting below +${edaCal.threshold.toFixed(2)} z is cleared of pre-existing behavioral overload; spikes occurring only during Phase ②–③ pinpoint linguistic or phonological bottlenecks.`
      : `오후 언어 수업(Step 3) 시작 시 기저 각성이 +${edaCal.threshold.toFixed(2)} z 미만이면 ‘학습 거부/컨디션 짜증’이 아님이 보장되며, 발화 준비·산출 구간(2~3단계)에서만 치솟는 신호를 순수 인지·조음 병목으로 명징하게 분리합니다.`,
  };
}
