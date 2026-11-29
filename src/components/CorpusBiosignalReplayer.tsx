import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ChartBar,
  ChartLine,
  CheckCircle,
  Gauge,
  Play,
  Scissors,
  ShieldCheck,
  SpeakerHigh,
  Stop,
  WarningCircle,
  Waveform,
} from "@phosphor-icons/react";
import {
  ALL_CASE_IDS,
  CASE_PROFILE_STORE,
  interpolateSeriesAt,
  type BiometricTimeSlicePoint,
  type CaseProfileRecord,
  type CaseTrackId,
} from "../data/case-profile-schema";
import { CASE_AUDIO_WAV_B64 } from "../data/case-audio-b64";
import { SYNTHETIC_EVALUATION_SUMMARY } from "../data/synthetic-evaluation-summary";
import { buildCarryOverSummary, type HybridCalibrationState } from "../data/hybrid-model";
import type { FirestoreSnapshotSyncState, RemoteConfigRuntimeState } from "../local-ai";
import type { Locale } from "../data/types";

type Translate = (en: string, ko: string) => string;

const TRANSCRIPT_BY_LOCALE: Record<CaseTrackId, [string, string]> = {
  "EN-01": ["... uh-uh, no...", "... 으응, 안 해..."],
  "EN-02": ["... um ... blue one where?", "... 어 ... 파란 건 어디요?"],
  "EN-03": ["... put it on ... uh ... that thing", "... 저기 ... 어 ... 그거 위에요"],
  "EN-04": ["w-wabbit... rabbit", "노... 놀이터"],
  "EN-05": ["... um ... on the sh-shef?", "... 어 ... 서, 선반 위요?"],
  "KO-01": ["... eu-eung, an hae (no, won't do it)...", "... 으응, 안 해..."],
  "KO-02": ["... eo ... pa-ran geon eo-di-yo? (blue one where?)", "... 어 ... 파란 건 어디요?"],
  "KO-03": ["... jeo-gi ... eo ... geu-geo wi-e-yo (on that thing)", "... 저기 ... 어 ... 그거 위에요"],
  "KO-04": ["no... no-ri-teo (playground)", "노... 놀이터"],
  "KO-05": ["... eo ... seo, seon-ban wi-yo? (on the sh-shelf?)", "... 어 ... 서, 선반 위요?"],
};

function localizeTranscript(caseId: CaseTrackId, fallback: string, locale: Locale): string {
  const pair = TRANSCRIPT_BY_LOCALE[caseId];
  return pair ? pair[locale === "en" ? 0 : 1] : fallback;
}

function localizePhonetic(text: string, locale: Locale): string {
  if (locale === "en") {
    return text
      .replace(/과부하 한숨/g, "overload sigh")
      .replace(/한숨/g, "sigh")
      .replace(/침묵/g, "silence")
      .replace(/어휘탐색/g, "lexical search")
      .replace(/미세 휴지/g, "micro-pause")
      .replace(/휴지/g, "pause")
      .replace(/받침 ㄴ 전 끊김/g, "cutoff before coda /n/")
      .replace(/유음 ㄹ 진입 지연/g, "liquid /l/ onset delay")
      .replace(/치조 폐쇄 긴장/g, "alveolar closure tension")
      .replace(/의미 이해 완료/g, "comprehension intact")
      .replace(/'선반' 명사 대체/g, "noun 'shelf' bypassed")
      .replace(/전두 세타 단독/g, "Isolated Frontal Theta")
      .replace(/전두 세타/g, "Frontal Theta")
      .replace(/베타\/알파/g, "Beta/Alpha")
      .replace(/세타/g, "Theta")
      .replace(/베타/g, "Beta")
      .replace(/보정 임계치/g, "Calibrated T")
      .replace(/임계치/g, "T")
      .replace(/잔류 EDA/g, "Residual EDA")
      .replace(/국소 EDA/g, "Local EDA")
      .replace(/누적 스트레스/g, "CumStress")
      .replace(/누적/g, "CumStress")
      .replace(/준비/g, "onset")
      .replace(/안정/g, "stable");
  }
  return text
    .replace(/exhalation sigh/g, "과부하 한숨")
    .replace(/sigh/g, "한숨")
    .replace(/silence/g, "침묵")
    .replace(/micro-pause/g, "미세 휴지")
    .replace(/pause/g, "침묵")
    .replace(/coarticulated/g, "자연 연음")
    .replace(/cutoff/g, "절단")
    .replace(/search/g, "어휘 탐색")
    .replace(/syntax intact/g, "구문 이해 정상")
    .replace(/noun 'shelf' bypassed/g, "명사 우회 대체")
    .replace(/Isolated Theta/g, "전두 세타 단독")
    .replace(/Beta\/Alpha low/g, "베타/알파 안정")
    .replace(/Beta\/Alpha/g, "베타/알파")
    .replace(/Theta/g, "세타")
    .replace(/Beta/g, "베타")
    .replace(/Residual EDA/g, "잔류 EDA")
    .replace(/Pre-EDA/g, "자극 전 EDA")
    .replace(/Cumulative Stress/g, "누적 스트레스")
    .replace(/CumStress/g, "누적")
    .replace(/onset/g, "준비")
    .replace(/prep/g, "조음 준비");
}

function localizePrediction(pred: string, locale: Locale): string {
  const key = pred.replace(/^\d+_/, "");
  const map: Record<string, [string, string]> = {
    overload_refusal: ["Overload Refusal", "과부하 거부"],
    syntax_comprehension: ["2-Clause Syntax", "2절 구문 이해"],
    lexical_retrieval: ["Lexical Retrieval", "단어 선택·인출"],
    phonological_motor: ["Phoneme Motor", "특정 발음·조음"],
    dual_load_carryover: ["Dual Load + Carryover", "구문+조음 이중부하"],
  };
  return map[key] ? map[key][locale === "en" ? 0 : 1] : key;
}

function stageForTime(tSec: number): 1 | 2 | 3 | 4 | 5 {
  if (tSec < 0) return 1;
  if (tSec < 0.5) return 2;
  if (tSec < 1.8) return 3;
  if (tSec < 4.0) return 4;
  return 5;
}

function fmtSignedDelta(val: number): string {
  const rounded = Number(val.toFixed(2));
  if (rounded < 0) return `−${Math.abs(rounded).toFixed(2)}`;
  return `+${rounded.toFixed(2)}`;
}

function decodeBase64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

/**
 * 1. Top Pinned KPI: Cumulative Stress Load (Allostatic / Tonic Stress Load vs Personal Baseline B0)
 *    + 10-Case Profile Switcher (EN-01..05 & KO-01..05)
 */
export function CaseProfileSwitcherBar({
  locale,
  hybrid,
  onSelectCase,
  darkTheme = false,
  compactMode = false,
}: {
  locale: Locale;
  hybrid: HybridCalibrationState;
  onSelectCase: (caseId: CaseTrackId) => void;
  darkTheme?: boolean;
  compactMode?: boolean;
}) {
  const li = locale === "en" ? 0 : 1;
  const t: Translate = (en, ko) => (li === 0 ? en : ko);
  const profile: CaseProfileRecord = CASE_PROFILE_STORE[hybrid.activeCaseId] ?? CASE_PROFILE_STORE["EN-05"];
  const cs = profile.cumulativeStress;
  const carry = buildCarryOverSummary(hybrid, locale);

  if (compactMode) {
    return (
      <div
        className={"case-switcher-bar slim-context-bar" + (darkTheme ? " case-switcher-dark" : "")}
        role="region"
        aria-label={t(
          "Active Case Slim Context Bar (Steps 2–4)",
          "활성 케이스 1줄 슬림 컨텍스트 바 (Step 2~4)",
        )}
        data-active-case={profile.metadata.caseId}
        data-cumstress-tier={cs.tier}
        data-cumstress-score={cs.score0to100}
        data-hero-mode="slim"
      >
        <div className="slim-context-row">
          <label className="hero-case-select-label">
            <span>{t("Active Case:", "활성 케이스:")}</span>
            <select
              className="case-switcher-select"
              aria-label={t("Select corpus case profile", "코퍼스 케이스 프로필 선택")}
              value={hybrid.activeCaseId}
              onChange={(e) => onSelectCase(e.target.value as CaseTrackId)}
            >
              {ALL_CASE_IDS.map((id) => (
                <option key={id} value={id}>
                  {CASE_PROFILE_STORE[id].metadata.shortChipLabel[li]}
                </option>
              ))}
            </select>
          </label>
          <span className={"cumstress-tier-pill tier-" + cs.tier}>
            <Gauge size={13} />
            {t(
              `Cumulative Stress ${cs.score0to100}→${cs.postTurnScore0to100}/100 (ΔT_cum ${cs.deltaThresholdCumZ.toFixed(2)}z)`,
              `누적 스트레스 ${cs.score0to100}→${cs.postTurnScore0to100}/100 (ΔT_cum ${cs.deltaThresholdCumZ.toFixed(2)}z)`,
            )}
          </span>
          <span className="slim-carry-chip">
            {t(
              `Morning Carry-over (11:05:55 KST): EDA T=+${carry.edaThreshold.toFixed(2)}z (w=${carry.edaWeight.toFixed(2)}x)`,
              `오전 전달 기준 (11:05:55 KST): EDA T=+${carry.edaThreshold.toFixed(2)}z (w=${carry.edaWeight.toFixed(2)}x)`,
            )}
          </span>
          <span className="lit-synthetic-badge">
            <ShieldCheck size={13} />
            {profile.badge[li]}
          </span>
        </div>
      </div>
    );
  }

  // Build intraday sparkline SVG points (09:00 -> 11:06:09)
  const sparkW = 190;
  const sparkH = 34;
  const sparkPts = cs.intradaySparkline
    .map((pt, idx) => {
      const x = 6 + (idx / Math.max(1, cs.intradaySparkline.length - 1)) * (sparkW - 12);
      const y = sparkH - 4 - (pt.score0to100 / 100) * (sparkH - 8);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const evalA = SYNTHETIC_EVALUATION_SUMMARY.verificationA_DailyBehavior75;
  const evalB = SYNTHETIC_EVALUATION_SUMMARY.verificationB_SpeechBiosignal10;
  const pop = evalA.populationBaseModel;
  const adp = evalA.cumulativeStressAdapterModel;

  return (
    <div
      className={"case-switcher-bar hero-2col-strip" + (darkTheme ? " case-switcher-dark" : "")}
      role="region"
      aria-label={t(
        "Cumulative Stress Load KPI & 10-Case Corpus Profile Switcher",
        "현재 기준 누적 스트레스 부하 핵심 KPI 및 한·영 10종 케이스 스위처",
      )}
      data-active-case={profile.metadata.caseId}
      data-cumstress-tier={cs.tier}
      data-cumstress-score={cs.score0to100}
    >
      {/* LEFT COLUMN: Live Clinical KPI (Cumulative Stress Gauge + Sparkline + 1-Line Case Dropdown) */}
      <div className={"cumstress-kpi-banner tier-" + cs.tier}>
        <div className="cumstress-kpi-main">
          <div className="cumstress-title-row">
            <span className="cumstress-kicker">
              <Gauge size={14} />
              {t(
                "CORE KPI · CURRENT CUMULATIVE STRESS LOAD (vs B₀)",
                "핵심 임상 KPI · 현재 누적 스트레스 부하 (기저 B₀ 대비)",
              )}
            </span>
            <span className={"cumstress-tier-pill tier-" + cs.tier}>{cs.tierBadge[li]}</span>
          </div>

          <div className="cumstress-meter-row">
            <div className="cumstress-score-box">
              <strong>
                {cs.score0to100}
                <small>/100</small>
              </strong>
              <span>
                {cs.postTurnScore0to100 > cs.score0to100
                  ? t(`→ Post-Turn ${cs.postTurnScore0to100}/100 ▲`, `→ 발화 후 ${cs.postTurnScore0to100}/100 ▲`)
                  : t(`→ Post-Turn ${cs.postTurnScore0to100}/100 ▽`, `→ 발화 후 ${cs.postTurnScore0to100}/100 ▽`)}
              </span>
            </div>

            <div className="cumstress-bar-track" aria-hidden="true">
              <div className="cumstress-zones">
                <span className="zone-green">{t("0–39 Stable", "0–39 안정")}</span>
                <span className="zone-amber">{t("40–69 Caution", "40–69 주의")}</span>
                <span className="zone-red">{t("70–100 High Risk", "70–100 고위험")}</span>
              </div>
              <div className="cumstress-progress-bg">
                <div className={"cumstress-progress-fill tier-" + cs.tier} style={{ width: `${cs.score0to100}%` }} />
              </div>
            </div>

            <div className="cumstress-spark-box">
              <small>
                <ChartLine size={12} />
                {t("09:00 → 11:06", "09:00 → 11:06 궤적")}
              </small>
              <svg width={sparkW} height={sparkH} viewBox={`0 0 ${sparkW} ${sparkH}`} aria-hidden="true">
                <line x1="0" y1={sparkH - 4 - (70 / 100) * (sparkH - 8)} x2={sparkW} y2={sparkH - 4 - (70 / 100) * (sparkH - 8)} stroke="#dc2626" strokeWidth="0.8" strokeDasharray="2 2" />
                <line x1="0" y1={sparkH - 4 - (40 / 100) * (sparkH - 8)} x2={sparkW} y2={sparkH - 4 - (40 / 100) * (sparkH - 8)} stroke="#d97706" strokeWidth="0.8" strokeDasharray="2 2" />
                <polyline fill="none" stroke="currentColor" strokeWidth="2.2" points={sparkPts} />
              </svg>
            </div>
          </div>

          {/* 1-Line Compact Case Dropdown + Formula Chips + Collapsible Details */}
          <div className="hero-case-selector-row">
            <label className="hero-case-select-label">
              <span>{t("Case:", "케이스:")}</span>
              <select
                className="case-switcher-select"
                aria-label={t("Select corpus case profile", "코퍼스 케이스 프로필 선택")}
                value={hybrid.activeCaseId}
                onChange={(e) => onSelectCase(e.target.value as CaseTrackId)}
              >
                {ALL_CASE_IDS.map((id) => (
                  <option key={id} value={id}>
                    {CASE_PROFILE_STORE[id].metadata.shortChipLabel[li]}
                  </option>
                ))}
              </select>
            </label>
            <div className="cumstress-formula-chips">
              <span>
                <b>{t("B₀:", "기저 B₀:")}</b> {cs.personalBaselineB0.restingSclMicroS}µS · {cs.personalBaselineB0.restingHrBpm}bpm
              </span>
              <span>
                <b>{t("∫AUC:", "적분:")}</b> {cs.netAccumulatedZMin}z·min
              </span>
              <span>
                <b>ΔT_cum:</b> {cs.deltaThresholdCumZ.toFixed(2)}z ({t("Risk", "위험")} <b>{cs.meltdownRiskMultiplier}</b>)
              </span>
            </div>
            <details className="hero-kpi-details">
              <summary>{t("Case Summary & 10-Case Grid ▾", "케이스 요약 및 10종 버튼 펼치기 ▾")}</summary>
              <div className="hero-kpi-details-body">
                <p className="cumstress-clinical-note">{cs.clinicalNote[li]}</p>
                <div className="case-switcher-10grid" role="group" aria-label={t("10 EN/KO corpus test cases", "한·영 10종 코퍼스 테스트 케이스")}>
                  {ALL_CASE_IDS.map((id) => {
                    const item = CASE_PROFILE_STORE[id];
                    const active = hybrid.activeCaseId === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        className={"case-pill-btn tier-border-" + item.cumulativeStress.tier + (active ? " active" : "")}
                        aria-pressed={active}
                        onClick={() => onSelectCase(id)}
                      >
                        {item.metadata.shortChipLabel[li]}
                      </button>
                    );
                  })}
                </div>
              </div>
            </details>
          </div>
        </div>
      </div>

      {/* RIGHT COLUMN: Core Benchmark Outcome Headline + 3 Hero Metric Badges + Trust Shield */}
      <div className="hero-outcome-col">
        <div className="hero-outcome-top">
          <span className="lit-synthetic-badge prominent">
            <ShieldCheck size={14} />
            {profile.badge[li]}
          </span>
          <span className="case-switcher-adapter-tag">
            {t(
              `Adapter: EDA T=+${carry.edaThreshold.toFixed(2)}z (w=${carry.edaWeight.toFixed(2)}x)`,
              `개인 어댑터: EDA T=+${carry.edaThreshold.toFixed(2)}z (w=${carry.edaWeight.toFixed(2)}x)`,
            )}
          </span>
        </div>

        <p className="hero-story-headline">
          {t(
            "Morning 20s slice Personalized Adapter (+1.60z) captures silent pre-meltdown overload missed by the Standard Population Model (+2.0z)",
            "표준 모델(+2.0z)이 놓친 조용한 전조를 아침 20초 슬라이스 개인 어댑터(+1.60z)가 조기 포착",
          )}
        </p>

        <div className="hero-kpi-trio">
          <div className="hero-kpi-badge">
            <small>{t("5-Class Macro-F1 (75 Ep)", "75에피소드 5대 행동 분류")}</small>
            <strong>
              Macro-F1 {pop.macroF1Pct}% → <em>{adp.macroF1Pct}%</em>
            </strong>
          </div>
          <div className="hero-kpi-badge">
            <small>{t("Quiet Pre-Meltdown Missed", "조용한 전조 미탐률(FN)")}</small>
            <strong>
              {pop.quietPreMeltdownFnRatePct}% → <em>{adp.quietPreMeltdownFnRatePct}%</em>
            </strong>
          </div>
          <div className="hero-kpi-badge">
            <small>{t("EN/KO Speech Bottlenecks", "한/영 발화 병목 분리")}</small>
            <strong>
              {t("10/10 (100%)", "10/10 (100%)")}
            </strong>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Quantitative Benchmark Verification Summary Panel (75 Daily Episodes + 10 Speech-Biosignal Cases)
 */
export function SyntheticEvaluationBadgePanel({ locale }: { locale: Locale }) {
  const li = locale === "en" ? 0 : 1;
  const t: Translate = (en, ko) => (li === 0 ? en : ko);
  const evalA = SYNTHETIC_EVALUATION_SUMMARY.verificationA_DailyBehavior75;
  const evalB = SYNTHETIC_EVALUATION_SUMMARY.verificationB_SpeechBiosignal10;
  const pop = evalA.populationBaseModel;
  const adp = evalA.cumulativeStressAdapterModel;

  const classLabels: Record<string, [string, string]> = {
    pre_meltdown: ["Pre-Meltdown (15)", "멜트다운 전조 (15)"],
    sensory_seeking: ["Sensory Seeking (15)", "감각추구 (15)"],
    stereotypy: ["Stereotypy (15)", "상동행동 (15)"],
    goal_tantrum: ["Goal Tantrum (15)", "목표 떼쓰기 (15)"],
    calm_routine: ["Calm Routine (15)", "안정 일상 (15)"],
  };

  return (
    <section
      className="panel quant-eval-panel"
      aria-label={t(
        "Quantitative Evaluation Benchmark (75 Daily Episodes & 10 Speech Cases)",
        "정량 분류·판별 검증 리포트 (75개 일상 행동 에피소드 & 10개 한·영 음성 케이스)",
      )}
    >
      <div className="between">
        <div>
          <div className="eyebrow">
            <ChartBar size={15} />
            {t(
              "QUANTITATIVE BENCHMARK RECEIPT · 75 MULTI-SENSOR BEHAVIOR EPISODES + 10 EN/KO SPEECH-BIOSIGNAL CASES",
              "실제 분류·라우팅 정량 검증 영수증 (synthetic-evaluation-report.json) · 75개 일상 에피소드 + 10개 한·영 음성·생체 케이스",
            )}
          </div>
          <h2>
            {t(
              `Verification A (75 Daily Episodes): Macro-F1 ${pop.macroF1Pct}% → ${adp.macroF1Pct}% · Quiet Pre-Meltdown Missed ${pop.quietPreMeltdownFnRatePct}% → ${adp.quietPreMeltdownFnRatePct}%`,
              `검증 A (75개 일상 에피소드): Macro-F1 ${pop.macroF1Pct}% → ${adp.macroF1Pct}% (+47.2%p) · 조용한 전조 미탐률 ${pop.quietPreMeltdownFnRatePct}% → ${adp.quietPreMeltdownFnRatePct}%`,
            )}
          </h2>
        </div>
        <span className="lit-synthetic-badge">
          <CheckCircle size={14} />
          {t(`Verification B (10 EN/KO Speech): ${evalB.calibrated5StageAccuracyPct}% (10/10)`, `검증 B (10종 한·영 음성 병목): ${evalB.calibrated5StageAccuracyPct}% (10/10 정확 분별)`)}
        </span>
      </div>

      <div className="quant-kpi-grid">
        <div className="quant-kpi-card">
          <small>{t("5-Class Macro-F1 (75 Episodes)", "5대 행동 분류 Macro-F1 (75개 에피소드)")}</small>
          <strong>
            {pop.macroF1Pct}% → <em>{adp.macroF1Pct}%</em>
          </strong>
          <span>{t("Standard (+2.0z) vs CumStress + Personal Adapter", "표준 고정(+2.0z) vs 누적스트레스+개인화 어댑터")}</span>
        </div>
        <div className="quant-kpi-card">
          <small>{t("Quiet High-Stress Pre-Meltdown FN Rate", "고누적 스트레스 조용한 전조 미탐률(FN)")}</small>
          <strong>
            {pop.quietPreMeltdownFnRatePct}% ({pop.quietMissedCount}/9) → <em>{adp.quietPreMeltdownFnRatePct}% ({adp.quietMissedCount}/9)</em>
          </strong>
          <span>
            {t(
              `Overall Pre-Meltdown FN: ${pop.preMeltdownFnRatePct}% (9/15) → ${adp.preMeltdownFnRatePct}% (1/15)`,
              `전체 멜트다운 전조 미탐: ${pop.preMeltdownFnRatePct}% (9/15) → ${adp.preMeltdownFnRatePct}% (1/15)`,
            )}
          </span>
        </div>
        <div className="quant-kpi-card">
          <small>{t("Sensory / Stereotypy False Alarm Rate", "감각추구·상동행동 → 전조 오탐률(FP)")}</small>
          <strong>
            {pop.sensoryStereoFalseAlarmRatePct}% ({pop.sensoryStereoFalsePreMeltdownCount}/30) →{" "}
            <em>{adp.sensoryStereoFalseAlarmRatePct}% ({adp.sensoryStereoFalsePreMeltdownCount}/30)</em>
          </strong>
          <span>
            {t(
              "Kinematic filter + self-regulatory negative EDA slope",
              "가속도 분별축 + 상동행동 자기조절 음(-)의 EDA 기울기 반영",
            )}
          </span>
        </div>
        <div className="quant-kpi-card">
          <small>{t("10 EN/KO Speech Bottleneck Accuracy", "10종 한·영 음성 5대 학습 병목 판별 정확도")}</small>
          <strong>
            {evalB.uncalibratedHeuristicAccuracyPct}% (4/10) → <em>{evalB.calibrated5StageAccuracyPct}% (10/10)</em>
          </strong>
          <span>
            {t(
              "Separates Overload / Syntax / Lexical / Phoneme / Dual Load",
              "과부하거부 / 2절이해 / 단어선택 / 특정발음 / 이중부하 100% 분리",
            )}
          </span>
        </div>
      </div>

      <div className="quant-tables-split">
        <div>
          <h3>
            {t(
              "Verification A · Per-Class F1 & Recall Comparison (5 Classes × 15 Episodes = 75)",
              "검증 A · 5대 일상 행동 클래스별 재현율(Recall) 및 F1 비교 (각 15개 · 총 75개 에피소드)",
            )}
          </h3>
          <table className="trajectory-table quant-table">
            <thead>
              <tr>
                <th>{t("Behavior Class (n=15)", "행동 클래스 (각 15개)")}</th>
                <th>{t("Base Model TP / Recall / F1", "표준 고정 모델(+2.0z) TP / 재현율 / F1")}</th>
                <th>{t("CumStress+Adapter TP / Recall / F1", "누적스트레스+어댑터 모델 TP / 재현율 / F1")}</th>
              </tr>
            </thead>
            <tbody>
              {(Object.keys(classLabels) as (keyof typeof pop.perClass)[]).map((cls) => {
                const pRow = pop.perClass[cls];
                const aRow = adp.perClass[cls];
                return (
                  <tr key={cls}>
                    <td>
                      <strong>{classLabels[cls][li]}</strong>
                    </td>
                    <td>
                      {pRow.tp}/15 · {t("Recall", "재현율")} {pRow.recall}% · F1 {pRow.f1}%
                    </td>
                    <td className="cell-exceeded">
                      <b>
                        {aRow.tp}/15 · {t("Recall", "재현율")} {aRow.recall}% · F1 {aRow.f1}%
                      </b>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div>
          <h3>
            {t(
              "Verification B · 10 EN/KO Speech-Biosignal Cases (5 Bottleneck Archetypes)",
              "검증 B · 한·영 10종 합성 음성(.wav)+생체 시계열 5대 병목 판별 결과",
            )}
          </h3>
          <table className="trajectory-table quant-table">
            <thead>
              <tr>
                <th>{t("Case ID & Utterance", "케이스 및 아동 발화")}</th>
                <th>{t("CumStress", "누적부하")}</th>
                <th>{t("Stage ① / ③ / ④ / ⑤ Signature", "단계별 핵심 생체 시그니처")}</th>
                <th>{t("5-Stage Verdict", "판별 결과")}</th>
              </tr>
            </thead>
            <tbody>
              {evalB.cases.map((c) => (
                <tr key={c.caseId}>
                  <td>
                    <strong>{c.caseId}</strong> “{localizeTranscript(c.caseId as CaseTrackId, c.transcript, locale)}”
                  </td>
                  <td>
                    {c.cumulativeStressScore}→{c.postTurnCumulativeStressScore}
                  </td>
                  <td>
                    ①+{c.stage1PreEdaZ}z · ③θ+{c.stage3PeakThetaZ}z · ④β/α+{c.stage4PeakBetaAlphaZ}z · ⑤+{c.stage5ResidualEdaZ}z
                  </td>
                  <td className="ok-text">
                    <b>✓ {localizePrediction(c.calibrated5StagePrediction, locale)}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

/**
 * 2. Step 1 -> Step 2 Morning Missed-Window Snapshot Slicer Panel
 */
export function MorningSnapshotSlicerPanel({
  locale,
  hybrid,
  onSliceSnapshot,
  onJumpToStep2,
  stepContext,
  firestoreSync,
  remoteConfig,
}: {
  locale: Locale;
  hybrid: HybridCalibrationState;
  onSliceSnapshot: () => void;
  onJumpToStep2?: () => void;
  stepContext: "step1" | "step2";
  firestoreSync?: FirestoreSnapshotSyncState;
  remoteConfig?: RemoteConfigRuntimeState;
}) {
  const li = locale === "en" ? 0 : 1;
  const t: Translate = (en, ko) => (li === 0 ? en : ko);
  const profile = CASE_PROFILE_STORE[hybrid.activeCaseId] ?? CASE_PROFILE_STORE["EN-05"];
  const snap = profile.morningMissedWindowSnapshot;
  const adapter = profile.personalizedAdapter;
  const carry = buildCarryOverSummary(hybrid, locale);

  return (
    <section
      className={"panel morning-slicer-panel" + (stepContext === "step1" ? " slicer-step1" : " slicer-step2")}
      aria-label={t("Morning missed-window data snapshot slicer", "오전 표준 모델 미검출 구간 스냅샷 슬라이서")}
    >
      <div className="between slicer-head">
        <div>
          <div className="eyebrow">
            <Scissors size={15} />
            {stepContext === "step1"
              ? t(
                  "MORNING TRANSITION · 11:05:55 KST · BASE MODEL TIMELINE vs MISSED PRE-OVERLOAD SNAPSHOT SLICER (11:05:40–11:06:00)",
                  "오전 일상 전환 · 11:05:55 KST · 표준 베이스 모델 타임라인 및 미검출 전조 구간(11:05:40–11:06:00) 스냅샷 슬라이서",
                )
              : t(
                  "① MORNING TRANSITION · 11:05:55 KST · MISSED 20S SLICE (11:05:40–11:06:00) & BASE vs ADAPTER DIVERGENCE",
                  "① 오전 일상 전환 · 11:05:55 KST · 미검출 20초 슬라이스(11:05:40–11:06:00) 타임라인 및 표준 vs 어댑터 분기 차트",
                )}
          </div>
          <h2>
            {t(
              `Standard Population Model (+2.00 z) Separates Sensory Seeking & Overt Meltdown, But Missed 11:05:40 Silent Pre-Overload (+${adapter.beforeVsAfterSummary.populationCompositeZ.toFixed(2)} z)`,
              `표준 베이스 모델(+2.00 z)은 외현적 감각추구·급성 멜트다운은 구분하나, 11:05:40 무동작 전조 과부하(+${adapter.beforeVsAfterSummary.populationCompositeZ.toFixed(2)} z)를 놓침`,
            )}
          </h2>
        </div>
        <div className="slicer-actions">
          <button
            type="button"
            className="btn primary slicer-btn"
            onClick={onSliceSnapshot}
            data-sliced={hybrid.morningSnapshotSliced ? "true" : "false"}
          >
            <Scissors size={16} />
            {t("Slice Data Snapshot (11:05:40–11:06:00)", "미검출 구간 스냅샷 추출 (11:05:40–11:06:00)")}
          </button>
          {stepContext === "step1" && onJumpToStep2 && (
            <button type="button" className="btn soft" onClick={onJumpToStep2}>
              {t("Open Adapter in Step 2", "Step 2 어댑터 보정 확인")}
              <ArrowRight size={16} />
            </button>
          )}
        </div>
      </div>

      {/* 1) 3-Scene Horizontal Timeline Flow with Arrows */}
      <div className="morning-timeline-flow" role="list" aria-label={t("Morning 3-scene timeline", "오전 3장면 타임라인 흐름")}>
        {snap.comparisonWindows.map((w, idx) => {
          const isMissed = w.baseModelOutcome === "missed_false_negative";
          const isAmber = w.baseModelOutcome === "correct_meltdown";
          const toneClass = isMissed ? " win-missed-sliced win-node-red" : isAmber ? " win-node-amber" : " win-node-green";
          return (
            <div key={w.windowId} className="morning-timeline-step" role="listitem">
              <div className={"morning-win-card" + toneClass}>
                <div className="between">
                  <small className="win-time">{w.timeLabelKst}</small>
                  <span className={"win-outcome-pill " + w.baseModelOutcome}>{w.outcomeBadge[li]}</span>
                </div>
                <strong>{w.categoryLabel[li]}</strong>
                <div className="win-metrics">
                  <span>
                    {t("Motion", "움직임")}: {w.motionVarZ >= 0 ? "+" : ""}
                    {w.motionVarZ.toFixed(2)}z
                  </span>
                  <span>{t("EDA Slope", "EDA 기울기")}: +{w.edaSlopeZ.toFixed(2)}z</span>
                  <span>{t("Base", "표준")}: +{w.populationScoreZ.toFixed(2)}z</span>
                  <span className={isMissed ? "adapter-score-highlight" : ""}>
                    {t("Adapter", "개인 어댑터")}: +{w.calibratedScoreZ.toFixed(2)}z
                  </span>
                </div>
                <p>{w.summary[li]}</p>
              </div>
              {idx < snap.comparisonWindows.length - 1 && (
                <div className="timeline-arrow-connector" aria-hidden="true">
                  <span>──▶</span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* 2) 2-Column Visual Split: Base vs Adapter Divergence SVG Chart + Generated Adapter Artifact Card */}
      <div className="slicer-visual-split">
        {/* LEFT: Base vs Adapter Same-Chart Divergence Overlay (11:05:40 ~ 11:06:00) */}
        <div className="slicer-divergence-box">
          <div className="between">
            <strong>
              <ChartLine size={15} />
              {t(
                "11:05:40–11:06:00 Sliced Window: Standard Base (+1.78z, Missed) vs Personal Adapter (+2.94z, Captured)",
                "11:05:40–11:06:00 추출 구간 오버레이: 표준 모델(+1.78z, +2.0z 아래 미탐) vs 개인 어댑터(+2.94z, 선 돌파 포착)",
              )}
            </strong>
          </div>
          {(() => {
            const cw = 480;
            const ch = 152;
            const padL = 42;
            const padR = 24;
            const padT = 18;
            const padB = 24;
            const pw = cw - padL - padR;
            const ph = ch - padT - padB;
            const zMin = 0.5;
            const zMax = 3.5;
            const xAt = (idx: number) => padL + (idx / Math.max(1, snap.slicePoints.length - 1)) * pw;
            const yAt = (z: number) => padT + ph - ((Math.max(zMin, Math.min(zMax, z)) - zMin) / (zMax - zMin)) * ph;
            const yPop = yAt(2.0);
            const yAdp = yAt(carry.edaThreshold);
            const basePts = snap.slicePoints.map((pt, i) => `${xAt(i).toFixed(1)},${yAt(pt.populationCompositeZ).toFixed(1)}`).join(" ");
            const adpPts = snap.slicePoints.map((pt, i) => `${xAt(i).toFixed(1)},${yAt(pt.calibratedCompositeZ).toFixed(1)}`).join(" ");
            const areaPts = [
              ...snap.slicePoints.map((pt, i) => `${xAt(i).toFixed(1)},${yAt(pt.calibratedCompositeZ).toFixed(1)}`),
              ...[...snap.slicePoints].reverse().map((pt, revI) => {
                const i = snap.slicePoints.length - 1 - revI;
                return `${xAt(i).toFixed(1)},${yAt(pt.populationCompositeZ).toFixed(1)}`;
              }),
            ].join(" ");

            return (
              <svg
                className="slicer-divergence-svg"
                viewBox={`0 0 ${cw} ${ch}`}
                role="img"
                aria-label={t(
                  "Base vs Personalized Adapter divergence chart from 11:05:40 to 11:06:00",
                  "11:05:40~11:06:00 표준 베이스 모델 대비 개인화 어댑터 분기 비교 차트",
                )}
              >
                {/* Divergence Shaded Polygon */}
                <polygon points={areaPts} fill="rgba(220, 38, 38, 0.12)" />
                {/* Bold +2.00z Standard Population Cutoff Dashed Line */}
                <line x1={padL} y1={yPop} x2={cw - padR} y2={yPop} stroke="#334155" strokeWidth="2.2" strokeDasharray="6 4" />
                <text x={padL + 6} y={yPop - 5} fontSize="10" fontWeight="700" fill="#1e293b">
                  {t("Standard Cutoff +2.00 z (Base Missed Below Line)", "표준 임계선 +2.00 z (표준 모델은 선 아래에 머물러 미탐)")}
                </text>
                {/* Personal Adapter Threshold Dashed Line */}
                <line x1={padL} y1={yAdp} x2={cw - padR} y2={yAdp} stroke="#d97706" strokeWidth="1.6" strokeDasharray="3 3" />
                <text x={cw - padR - 4} y={yAdp + 11} textAnchor="end" fontSize="9.5" fontWeight="700" fill="#b45309">
                  {t(`Adapter T = +${carry.edaThreshold.toFixed(2)} z`, `개인 어댑터 T = +${carry.edaThreshold.toFixed(2)} z`)}
                </text>

                {/* Base Model Polyline (Gray-Slate, stays below +2.0z) */}
                <polyline fill="none" stroke="#64748b" strokeWidth="2.4" points={basePts} />
                {/* Personal Adapter Polyline (Red-Orange, surges above +2.0z) */}
                <polyline fill="none" stroke="#dc2626" strokeWidth="3.0" points={adpPts} />

                {snap.slicePoints.map((pt, i) => (
                  <g key={pt.timeKst}>
                    <circle cx={xAt(i)} cy={yAt(pt.populationCompositeZ)} r="3.5" fill="#64748b" stroke="#fff" strokeWidth="1" />
                    <circle cx={xAt(i)} cy={yAt(pt.calibratedCompositeZ)} r="4.2" fill="#dc2626" stroke="#fff" strokeWidth="1.2" />
                    {i === 3 && (
                      <>
                        <text x={xAt(i) - 6} y={yAt(pt.calibratedCompositeZ) - 8} textAnchor="end" fontSize="10" fontWeight="700" fill="#b91c1c">
                          {t("Adapter +2.94z ★", "어댑터 +2.94z ★")}
                        </text>
                        <text x={xAt(i) - 6} y={yAt(pt.populationCompositeZ) + 13} textAnchor="end" fontSize="9.5" fontWeight="600" fill="#475569">
                          {t("Base +1.78z (Missed)", "표준 +1.78z (미탐)")}
                        </text>
                      </>
                    )}
                    <text x={xAt(i)} y={ch - 6} textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#334155">
                      {pt.timeKst}
                    </text>
                  </g>
                ))}
              </svg>
            );
          })()}
          <div className="slicer-points-row">
            {snap.slicePoints.map((pt) => (
              <span key={pt.timeKst} className="slice-chip">
                <b>{pt.timeKst}</b> {t("Base", "표준")} +{pt.populationCompositeZ.toFixed(2)}z →{" "}
                <em>
                  {t("Adapter", "어댑터")} +{pt.calibratedCompositeZ.toFixed(2)}z
                </em>
              </span>
            ))}
          </div>
        </div>

        {/* RIGHT: Generated Personalized Adapter (ΔT / Δw) Output Artifact Card with 4 Signal Chips */}
        <div className="adapter-artifact-card">
          <div className="adapter-artifact-head">
            <span className="eyebrow">
              <CheckCircle size={14} />
              {t("HYBRID AI OUTPUT ARTIFACT · PERSONALIZED ADAPTER (ΔT / Δw)", "하이브리드 AI 산출물 카드 · 생성된 개인화 어댑터 (ΔT / Δw)")}
            </span>
            <h3>
              {t(
                "Morning 20s Slice Adapter Weights Carried Over to Step 3",
                "오전 20초 슬라이스에서 빚어내어 오후 Step 3로 전달되는 4대 신호 어댑터",
              )}
            </h3>
          </div>

          <div className="adapter-signal-grid">
            <div className="adapter-sig-chip chip-active-primary">
              <small>{t("Watch EDA Slope (Primary Trigger)", "Watch EDA 기울기 (주력 전조 센서)")}</small>
              <strong>
                T = +{carry.edaThreshold.toFixed(2)} z (ΔT {fmtSignedDelta(carry.edaThreshold - 2.0)}z) · w = {carry.edaWeight.toFixed(2)}x (Δw {fmtSignedDelta(carry.edaWeight - 1.0)})
              </strong>
            </div>
            <div className="adapter-sig-chip chip-active-secondary">
              <small>{t("Watch HR Median (E01 Pre-Onset)", "Watch 중앙 심박 (E01 선행 상승)")}</small>
              <strong>
                T = +{carry.hrThreshold.toFixed(2)} z (ΔT {fmtSignedDelta(carry.hrThreshold - 2.0)}z) · w = {carry.hrWeight.toFixed(2)}x (Δw {fmtSignedDelta(carry.hrWeight - 1.0)})
              </strong>
            </div>
            <div className="adapter-sig-chip chip-active-cortical">
              <small>{t("Muse Theta · Beta (E04 Task Load)", "Muse 전두 세타·베타 (E04 인지 부하)")}</small>
              <strong>
                T = +{carry.thetaThreshold.toFixed(2)} z (ΔT {fmtSignedDelta(carry.thetaThreshold - 2.0)}z) · w = {carry.thetaWeight.toFixed(2)}x (Δw {fmtSignedDelta(carry.thetaWeight - 1.0)})
              </strong>
            </div>
            <div className="adapter-sig-chip chip-context-muted">
              <small>{t("H10 R–R RMSSD (E01/E05 Solo Alert Off)", "H10 R–R RMSSD (E01/E05 단독경보 배제)")}</small>
              <strong>
                {t(
                  `◇ Context Only · w = ${carry.rmssdWeight.toFixed(2)}x`,
                  `◇ 맥락 참조 전용 · w = ${carry.rmssdWeight.toFixed(2)}x`,
                )}
              </strong>
            </div>
          </div>

          <p className="slicer-hypothesis">{snap.extractedHypothesisReport[li]}</p>

          <div className="slicer-adapter-deltas">
            {firestoreSync && (
              <span className="firestore-sync-badge" data-firestore-status={firestoreSync.status}>
                <CheckCircle size={13} />
                <strong>{firestoreSync.badgeLabel[li]}</strong>
              </span>
            )}
            {remoteConfig && (
              <span className="rc-sync-badge">
                <strong>
                  {t(
                    `Remote Config: population_threshold_z=+${remoteConfig.populationThresholdZ.toFixed(1)}z · cumulative_stress_critical=${remoteConfig.cumulativeStressCritical}`,
                    `Remote Config: 표준 임계치=+${remoteConfig.populationThresholdZ.toFixed(1)}z · 누적스트레스 고위험=${remoteConfig.cumulativeStressCritical}`,
                  )}
                </strong>
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * 3. Step 3 Real-Time Child Utterance (.wav · 10 Cases EN-01..05 & KO-01..05) + 5-Channel Biometric Synchronized Replayer
 */
export function CorpusBiosignalReplayer({
  locale,
  hybrid,
  onSelectCase,
  edaThreshold,
  edaWeight,
}: {
  locale: Locale;
  hybrid: HybridCalibrationState;
  onSelectCase: (caseId: CaseTrackId) => void;
  edaThreshold: number;
  edaWeight: number;
}) {
  const li = locale === "en" ? 0 : 1;
  const t: Translate = (en, ko) => (li === 0 ? en : ko);
  const profile = CASE_PROFILE_STORE[hybrid.activeCaseId] ?? CASE_PROFILE_STORE["EN-05"];
  const stream = profile.afternoonStream;
  const series = stream.series;
  const cs = profile.cumulativeStress;

  const [cursorSec, setCursorSec] = useState<number>(1.2);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [audioStatus, setAudioStatus] = useState<
    "idle" | "playing_preroll" | "playing_wav" | "playing_residual" | "done"
  >("idle");

  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const wavStartedRef = useRef<boolean>(false);
  const playbackGenRef = useRef<number>(0);

  const activeStage = stageForTime(cursorSec);
  const currentPoint = interpolateSeriesAt(series, cursorSec);
  const activeSubSegment =
    stream.subSegments.find((s) => cursorSec >= s.startSec && cursorSec <= s.endSec) ?? null;

  function stopPlayback() {
    playbackGenRef.current += 1;
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.onended = null;
        sourceNodeRef.current.stop(0);
        sourceNodeRef.current.disconnect();
      } catch {}
      sourceNodeRef.current = null;
    }
    wavStartedRef.current = false;
    setIsPlaying(false);
    setAudioStatus("idle");
  }

  async function triggerWavAudio(offsetSec = 0) {
    const gen = playbackGenRef.current;
    try {
      if (sourceNodeRef.current) {
        try {
          sourceNodeRef.current.onended = null;
          sourceNodeRef.current.stop(0);
          sourceNodeRef.current.disconnect();
        } catch {}
        sourceNodeRef.current = null;
      }
      const b64 = CASE_AUDIO_WAV_B64[profile.metadata.caseId];
      if (!b64) return;
      const AudioContextCtor =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextCtor) return;
      if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
        audioCtxRef.current = new AudioContextCtor();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") {
        await ctx.resume().catch(() => {});
      }
      if (gen !== playbackGenRef.current) return;
      const buf = decodeBase64ToArrayBuffer(b64);
      const audioBuffer = await ctx.decodeAudioData(buf.slice(0));
      if (gen !== playbackGenRef.current) return;
      const src = ctx.createBufferSource();
      src.buffer = audioBuffer;
      src.connect(ctx.destination);
      const safeOffset = Math.max(0, Math.min(audioBuffer.duration - 0.05, offsetSec));
      src.start(0, safeOffset);
      sourceNodeRef.current = src;
    } catch {}
  }

  function startPlaybackFrom(targetSec: number, holdInitialMs = 0) {
    stopPlayback();
    const clampedStart = Number(Math.max(-3.0, Math.min(9.0, targetSec)).toFixed(2));
    setCursorSec(clampedStart);
    if (clampedStart >= 9.0) {
      setAudioStatus("done");
      return;
    }
    setIsPlaying(true);
    const wavDur = stream.audioDurationSec;
    const preRollRate = 3.0 / 1.1;
    const postRollRate = (9.0 - wavDur) / 2.1;

    if (clampedStart < 0) {
      setAudioStatus("playing_preroll");
      wavStartedRef.current = false;
    } else if (clampedStart < wavDur) {
      setAudioStatus("playing_wav");
      wavStartedRef.current = true;
      void triggerWavAudio(clampedStart);
    } else {
      setAudioStatus("playing_residual");
      wavStartedRef.current = true;
    }

    const gen = playbackGenRef.current;
    let lastFrameMs = performance.now();
    const startWallMs = lastFrameMs;
    let currentT = clampedStart;

    const stepFrame = (nowMs: number) => {
      if (gen !== playbackGenRef.current) return;
      if (nowMs - startWallMs < holdInitialMs) {
        lastFrameMs = nowMs;
        rafRef.current = window.requestAnimationFrame(stepFrame);
        return;
      }
      const dtWall = Math.max(0, Math.min(0.1, (nowMs - lastFrameMs) / 1000));
      lastFrameMs = nowMs;

      if (currentT < 0) {
        currentT = Math.min(0, currentT + dtWall * preRollRate);
        setAudioStatus("playing_preroll");
        if (currentT >= 0 && !wavStartedRef.current) {
          wavStartedRef.current = true;
          setAudioStatus("playing_wav");
          void triggerWavAudio(0);
        }
      } else if (currentT < wavDur) {
        if (!wavStartedRef.current) {
          wavStartedRef.current = true;
          setAudioStatus("playing_wav");
          void triggerWavAudio(Math.max(0, currentT));
        }
        currentT += dtWall;
        if (currentT >= wavDur) {
          setAudioStatus("playing_residual");
        }
      } else {
        currentT += dtWall * postRollRate;
        setAudioStatus("playing_residual");
      }

      if (currentT >= 9.0) {
        setCursorSec(9.0);
        rafRef.current = null;
        setIsPlaying(false);
        setAudioStatus("done");
        return;
      }

      setCursorSec(Number(currentT.toFixed(2)));
      rafRef.current = window.requestAnimationFrame(stepFrame);
    };

    rafRef.current = window.requestAnimationFrame(stepFrame);
  }

  function startFullSynchronizedReplay() {
    startPlaybackFrom(-3.0, 0);
  }

  function seekToTime(targetSec: number, autoPlayAudioSnippet = true) {
    if (autoPlayAudioSnippet) {
      startPlaybackFrom(targetSec, 320);
    } else {
      stopPlayback();
      const clamped = Number(Math.max(-3.0, Math.min(9.0, targetSec)).toFixed(2));
      setCursorSec(clamped);
    }
  }

  function jumpToStage(stage: 1 | 2 | 3 | 4 | 5) {
    const stageStartTimes: Record<1 | 2 | 3 | 4 | 5, number> = {
      1: -3.0,
      2: 0.0,
      3: 0.5,
      4: 1.8,
      5: 4.0,
    };
    startPlaybackFrom(stageStartTimes[stage], 320);
  }

  useEffect(() => {
    stopPlayback();
    setCursorSec(1.2);
  }, [hybrid.activeCaseId, hybrid.activeTrialId]);

  useEffect(() => {
    const onNavStop = () => stopPlayback();
    window.addEventListener("hashchange", onNavStop);
    document.addEventListener("visibilitychange", onNavStop);
    return () => {
      window.removeEventListener("hashchange", onNavStop);
      document.removeEventListener("visibilitychange", onNavStop);
      stopPlayback();
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        void audioCtxRef.current.close().catch(() => {});
      }
      audioCtxRef.current = null;
    };
  }, []);

  const svgW = 860;
  const svgH = 215;
  const padL = 48;
  const padR = 18;
  const padT = 26;
  const padB = 26;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const xForT = (tVal: number) => padL + ((tVal - -3.0) / 12.0) * plotW;
  const zMin = -3.0;
  const zMax = 4.5;
  const yForZ = (zVal: number) => {
    const clamped = Math.max(zMin, Math.min(zMax, zVal));
    return padT + plotH - ((clamped - zMin) / (zMax - zMin)) * plotH;
  };

  const buildPath = (getter: (pt: BiometricTimeSlicePoint) => number) =>
    series
      .map((pt, idx) => `${idx === 0 ? "M" : "L"}${xForT(pt.tSec).toFixed(1)},${yForZ(getter(pt)).toFixed(1)}`)
      .join(" ");

  const cursorX = xForT(cursorSec);
  const threshY = yForZ(edaThreshold);
  const popThreshY = yForZ(2.0);

  const stageBands: {
    stage: 1 | 2 | 3 | 4 | 5;
    start: number;
    end: number;
    fill: string;
    label: string;
    labelOffsetX?: number;
  }[] = [
    { stage: 1, start: -3.0, end: 0.0, fill: "rgba(22, 101, 78, 0.06)", label: t("① Baseline (-3..0s)", "① 기저 (-3..0초)") },
    { stage: 2, start: 0.0, end: 0.5, fill: "rgba(13, 148, 136, 0.11)", label: t("② ERD", "② 주의유입"), labelOffsetX: -8 },
    { stage: 3, start: 0.5, end: 1.8, fill: "rgba(79, 70, 229, 0.10)", label: t("③ 1.8s Silence", "③ 1.8초 침묵"), labelOffsetX: 6 },
    { stage: 4, start: 1.8, end: 4.0, fill: "rgba(217, 119, 6, 0.14)", label: t("④ Utterance Window", "④ 발화 구간") },
    { stage: 5, start: 4.0, end: 9.0, fill: "rgba(185, 28, 28, 0.09)", label: t("⑤ +5s Residual EDA", "⑤ +5초 잔류 EDA") },
  ];

  return (
    <div
      className="corpus-replayer-box"
      data-active-case={profile.metadata.caseId}
      data-active-archetype={profile.metadata.bottleneckArchetype}
      data-active-stage={activeStage}
      data-replay-status={audioStatus}
      data-cursor-sec={cursorSec.toFixed(2)}
    >
      {/* Top Banner with Afternoon Timestamp, UI vs Corpus Track Distinction & Literature-Aligned Synthetic Badge */}
      <div className="replayer-top-bar">
        <div className="replayer-badge-row">
          <span className="afternoon-session-pill">
            {t(
              "Afternoon Lesson · 14:15:00 KST (Trials 14:08 ~ 14:18 KST)",
              "오후 언어 세션 · 14:15:00 KST (대조 시행 14:08 ~ 14:18 KST)",
            )}
          </span>
          <span className="lit-synthetic-badge prominent">
            <ShieldCheck size={15} />
            {profile.badge[li]}
          </span>
          <span className={"cumstress-tier-pill tier-" + cs.tier}>
            {t(
              `Cumulative Stress: ${cs.score0to100} → ${cs.postTurnScore0to100}/100 (Now @ t=${cursorSec >= 0 ? "+" : ""}${cursorSec.toFixed(1)}s: ${currentPoint.cumulativeStressScore}/100)`,
              `누적 스트레스: ${cs.score0to100} → ${cs.postTurnScore0to100}/100 (현재 t=${cursorSec >= 0 ? "+" : ""}${cursorSec.toFixed(1)}s: ${currentPoint.cumulativeStressScore}/100)`,
            )}
          </span>
          <span className="replayer-voice-tag">
            <SpeakerHigh size={14} />
            {stream.voiceEngineNote[li]}
          </span>
        </div>
        <div className="replayer-lang-meta-bar">
          <span className="lang-meta-chip">
            {t("UI Display Language: English (UI: EN)", "화면 표시 언어: 한국어 (UI: KO)")}
          </span>
          <span className="lang-meta-chip">
            {profile.metadata.caseId.startsWith("EN-")
              ? t(
                  `Active Speech Corpus Track: English Corpus (${profile.metadata.caseId} of EN-01..05)`,
                  `발화 코퍼스 트랙: 영어 코퍼스 (${profile.metadata.caseId} / EN-01..05 · 한국어 번역 자막 동기화)`,
                )
              : t(
                  `Active Speech Corpus Track: Korean Corpus (${profile.metadata.caseId} of KO-01..05)`,
                  `발화 코퍼스 트랙: 한국어 코퍼스 (${profile.metadata.caseId} / KO-01..05)`,
                )}
          </span>
        </div>
      </div>

      {/* 10-Case Corpus Selector inside Step 3 with Track Labels (EN-01..05 & KO-01..05) */}
      <div
        className="replayer-10case-grid"
        role="group"
        aria-label={t("Select 1 of 10 EN/KO speech-biosignal cases", "한·영 10종 음성·생체 케이스 선택")}
      >
        <div className="corpus-track-group-head">
          <span>
            {t(
              "English Speech Corpus Track (EN-01..05):",
              "영어 발화 코퍼스 트랙 (English Corpus EN-01..05):",
            )}
          </span>
          <span>
            {t(
              "Korean Speech Corpus Track (KO-01..05):",
              "한국어 발화 코퍼스 트랙 (한국어 코퍼스 KO-01..05):",
            )}
          </span>
        </div>
        {ALL_CASE_IDS.map((id) => {
          const item = CASE_PROFILE_STORE[id];
          const active = hybrid.activeCaseId === id;
          return (
            <button
              key={id}
              type="button"
              className={"case-pill-btn" + (active ? " active" : "")}
              aria-pressed={active}
              onClick={() => onSelectCase(id)}
            >
              {item.metadata.shortChipLabel[li]}
            </button>
          );
        })}
      </div>

      {/* Teacher Prompt vs Child Utterance Waveform Card & Play Button */}
      <div className="replayer-prompt-strip">
        <div className="replayer-prompt-col">
          <small>
            {t(
              "Teacher 2-Step Spatial Prompt (Text Only · Ends at t = 0.0s · 14:15:00 KST)",
              "선생님 2단계 공간 지시문 (텍스트 기록 · t = 0.0초 종료 · 14:15:00 KST)",
            )}
          </small>
          <strong>“{li === 0 ? stream.teacherPromptText.en : stream.teacherPromptText.ko}”</strong>
          <span className="archetype-line">{profile.metadata.archetypeBadge[li]}</span>
        </div>
        <div className="replayer-utterance-col" data-active-subseg={activeSubSegment?.id ?? `stage-${activeStage}`}>
          <small>
            {t("Child Synthetic Corpus Utterance (16kHz .wav)", "아이 합성 코퍼스 발화 (16kHz .wav)")} ·{" "}
            <code>{stream.audioFileRelativePath}</code> ({stream.audioDurationSec.toFixed(2)}s)
          </small>
          <strong>“{localizeTranscript(profile.metadata.caseId, stream.transcriptDisplay, locale)}”</strong>
          <span className="phonetic-line">{localizePhonetic(stream.phoneticRealization, locale)}</span>
          <span className="active-subseg-highlight">
            {activeSubSegment
              ? `${activeSubSegment.label[li]} (+${activeSubSegment.startSec.toFixed(2)}s~+${activeSubSegment.endSec.toFixed(2)}s · ${localizePhonetic(activeSubSegment.phoneticTarget, locale)})`
              : stream.stageAnnotations.find((s) => s.stage === activeStage)?.title[li]}
          </span>
        </div>
        <div className="replayer-play-col">
          <button
            type="button"
            className={"btn primary replayer-play-btn" + (isPlaying ? " playing" : "")}
            onClick={() => (isPlaying ? stopPlayback() : startFullSynchronizedReplay())}
          >
            {isPlaying ? <Stop size={18} weight="fill" /> : <Play size={18} weight="fill" />}
            {isPlaying
              ? t("Stop Replay", "동기화 재생 정지")
              : t("Play Child Utterance & Biosignals", "아동 발화(.wav) & 5채널 생체신호 동기화 재생")}
          </button>
          <small className="replayer-time-readout" data-seek-t={cursorSec.toFixed(2)}>
            <Waveform size={14} />
            t = {cursorSec >= 0 ? `+${cursorSec.toFixed(2)}s` : `${cursorSec.toFixed(2)}s`} / +9.00s ·{" "}
            <b>{t(`Stage ${activeStage} Active`, `${activeStage}단계 하이라이트`)}</b>
          </small>
        </div>
      </div>

      {/* Acoustic Sub-Segment Timeline Bar (Click seeks directly to seg.startSec) */}
      <div
        className="acoustic-subseg-bar"
        style={{ gridTemplateColumns: `repeat(${stream.subSegments.length}, minmax(0, 1fr))` }}
        aria-label={t("Audio waveform sub-segments", "오디오 파형 세부 음운 구간")}
      >
        {stream.subSegments.map((seg) => {
          const isCurrent =
            activeSubSegment?.id === seg.id || (!activeSubSegment && seg.linkedStage === activeStage);
          return (
            <button
              key={seg.id}
              type="button"
              className={"acoustic-seg-chip" + (isCurrent ? " active" : "")}
              data-seg-start={seg.startSec.toFixed(2)}
              onClick={() => seekToTime(seg.startSec, true)}
            >
              <small>
                +{seg.startSec.toFixed(2)}s ~ +{seg.endSec.toFixed(2)}s
              </small>
              <strong>{seg.label[li]}</strong>
              <code>{localizePhonetic(seg.phoneticTarget, locale)}</code>
            </button>
          );
        })}
      </div>

      {/* 5-Channel Synchronized Biometric Time-Series SVG (-3.0s to +9.0s) */}
      <div className="replayer-chart-wrap">
        <div className="replayer-chart-legend">
          <span className="leg-item leg-eda">
            <i />
            {t(
              `Watch EDA Slope: +${currentPoint.watchEdaSlopeZ.toFixed(2)} z (Adapter T = +${edaThreshold.toFixed(2)}z, w = ${edaWeight.toFixed(2)}x)`,
              `Watch EDA 기울기: +${currentPoint.watchEdaSlopeZ.toFixed(2)} z (보정 T = +${edaThreshold.toFixed(2)}z, w = ${edaWeight.toFixed(2)}x)`,
            )}
          </span>
          <span className="leg-item leg-alpha">
            <i />
            {t(
              `Muse Alpha ERD: ${currentPoint.museAlphaErdZ.toFixed(2)} z`,
              `Muse 알파 ERD(주의): ${currentPoint.museAlphaErdZ.toFixed(2)} z`,
            )}
          </span>
          <span className="leg-item leg-theta">
            <i />
            {t(
              `Muse Frontal Theta ERS: +${currentPoint.museFrontalThetaZ.toFixed(2)} z`,
              `Muse 전두 세타(2절 기억): +${currentPoint.museFrontalThetaZ.toFixed(2)} z`,
            )}
          </span>
          <span className="leg-item leg-beta">
            <i />
            {t(
              `Muse Beta/Alpha Ratio: +${currentPoint.museBetaAlphaRatioZ.toFixed(2)} z`,
              `Muse 베타/알파(조음 부하): +${currentPoint.museBetaAlphaRatioZ.toFixed(2)} z`,
            )}
          </span>
          <span className="leg-item leg-rmssd">
            <i />
            {t(
              `H10 R–R RMSSD (◇ Context): ${currentPoint.h10RmssdContextZ.toFixed(1)} z`,
              `H10 RMSSD (◇ 맥락 참조): ${currentPoint.h10RmssdContextZ.toFixed(1)} z`,
            )}
          </span>
        </div>

        <svg
          className="replayer-svg"
          viewBox={`0 0 ${svgW} ${svgH}`}
          role="img"
          aria-label={t(
            "Synchronized 5-channel biometric time-series from -3.0s to +9.0s",
            "-3.0초부터 +9.0초까지의 오디오 동기화 5채널 생체 시계열 그래프",
          )}
        >
          {stageBands.map((b) => {
            const x1 = xForT(b.start);
            const x2 = xForT(b.end);
            const isCurr = activeStage === b.stage;
            return (
              <g key={b.stage}>
                <rect
                  x={x1}
                  y={padT}
                  width={x2 - x1}
                  height={plotH}
                  fill={b.fill}
                  stroke={isCurr ? "#14533e" : "#cbd5e1"}
                  strokeWidth={isCurr ? "1.6" : "0.6"}
                />
                <text
                  x={(x1 + x2) / 2 + (b.labelOffsetX ?? 0)}
                  y={padT - 7}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight={isCurr ? "700" : "600"}
                  fill={isCurr ? "#0f3d2e" : "#475569"}
                >
                  {b.label}
                </text>
              </g>
            );
          })}

          {[-2, 0, 2, 4].map((zTick) => (
            <g key={zTick}>
              <line
                x1={padL}
                x2={svgW - padR}
                y1={yForZ(zTick)}
                y2={yForZ(zTick)}
                stroke={zTick === 0 ? "#64748b" : "#cbd5e1"}
                strokeWidth={zTick === 0 ? "1.1" : "0.7"}
                strokeDasharray={zTick === 0 ? undefined : "3 3"}
              />
              <text x={padL - 6} y={yForZ(zTick) + 3.5} textAnchor="end" fontSize="10" fill="#334155">
                {zTick > 0 ? `+${zTick}.0z` : `${zTick}.0z`}
              </text>
            </g>
          ))}

          <line
            x1={padL}
            x2={svgW - padR}
            y1={popThreshY}
            y2={popThreshY}
            stroke="#94a3b8"
            strokeWidth="1.2"
            strokeDasharray="2 4"
          />
          <line
            x1={padL}
            x2={svgW - padR}
            y1={threshY}
            y2={threshY}
            stroke="#b45309"
            strokeWidth="1.9"
            strokeDasharray="5 3"
          />
          <text x={padL + 8} y={threshY - 5} textAnchor="start" fontSize="10" fontWeight="700" fill="#92400e">
            {t(
              `Adapter T = +${edaThreshold.toFixed(2)} z (w=${edaWeight.toFixed(2)}x)`,
              `보정 임계선 T = +${edaThreshold.toFixed(2)} z (w=${edaWeight.toFixed(2)}x)`,
            )}
          </text>

          <path
            d={buildPath((p) => Math.max(-2.8, p.h10RmssdContextZ / 3.5))}
            fill="none"
            stroke="#0284c7"
            strokeWidth="1.7"
            strokeDasharray="3 3"
          />
          <path d={buildPath((p) => p.museAlphaErdZ)} fill="none" stroke="#0d9488" strokeWidth="2.2" />
          <path d={buildPath((p) => p.museFrontalThetaZ)} fill="none" stroke="#4f46e5" strokeWidth="2.4" />
          <path d={buildPath((p) => p.museBetaAlphaRatioZ)} fill="none" stroke="#dc2626" strokeWidth="2.3" />
          <path d={buildPath((p) => p.watchEdaSlopeZ)} fill="none" stroke="#d97706" strokeWidth="3.0" />

          <line x1={cursorX} x2={cursorX} y1={padT} y2={padT + plotH} stroke="#0f172a" strokeWidth="2.2" />
          <circle
            cx={cursorX}
            cy={yForZ(currentPoint.watchEdaSlopeZ)}
            r="4.5"
            fill="#d97706"
            stroke="#fff"
            strokeWidth="1.5"
          />
          <circle
            cx={cursorX}
            cy={yForZ(currentPoint.museFrontalThetaZ)}
            r="4"
            fill="#4f46e5"
            stroke="#fff"
            strokeWidth="1.2"
          />
          <circle
            cx={cursorX}
            cy={yForZ(currentPoint.museBetaAlphaRatioZ)}
            r="4"
            fill="#dc2626"
            stroke="#fff"
            strokeWidth="1.2"
          />
          <circle
            cx={cursorX}
            cy={yForZ(currentPoint.museAlphaErdZ)}
            r="4"
            fill="#0d9488"
            stroke="#fff"
            strokeWidth="1.2"
          />

          {[-3, -1.5, 0, 1.8, 3.0, 4.0, 6.5, 9.0].map((tTick) => (
            <text
              key={tTick}
              x={xForT(tTick)}
              y={svgH - 7}
              textAnchor="middle"
              fontSize="10"
              fill="#1e293b"
              fontWeight="600"
            >
              {tTick >= 0 ? `+${tTick.toFixed(1)}s` : `${tTick.toFixed(1)}s`}
            </text>
          ))}
        </svg>
      </div>

      {/* 5 Literature-Aligned Stage Cards (① -> ② -> ③ -> ④ -> ⑤) */}
      <div
        className="replayer-stages-grid"
        role="list"
        aria-label={t("5 synchronized physiological stages", "오디오 동기화 5단계 생체 판독")}
      >
        {stream.stageAnnotations.map((st) => {
          const isCurr = activeStage === st.stage;
          return (
            <button
              key={st.stage}
              type="button"
              role="listitem"
              className={"replayer-stage-card" + (isCurr ? " active-stage" : "")}
              aria-pressed={isCurr}
              onClick={() => jumpToStage(st.stage)}
            >
              <div className="between">
                <span className="stage-time-chip">{st.windowLabel}</span>
                {isCurr && (
                  <span className="stage-live-pill">
                    {st.stage === 5 ? <WarningCircle size={13} /> : <CheckCircle size={13} />}
                    {t("Active Window", "현재 구간")}
                  </span>
                )}
              </div>
              <strong>{st.title[li]}</strong>
              <code className="stage-metric-code">{st.metricHighlight[li]}</code>
              <p>{st.clinicalMeaning[li]}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}
