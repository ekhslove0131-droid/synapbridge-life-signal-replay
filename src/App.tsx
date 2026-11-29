import { useEffect, useReducer, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CalendarBlank,
  Check,
  ClockCounterClockwise,
  Cpu,
  CloudArrowUp,
  Eye,
  Flag,
  LinkSimple,
  LockKey,
  NotePencil,
  ShieldCheck,
  SlidersHorizontal,
  Sparkle,
  Stairs,
  Watch,
  WaveSine,
} from "@phosphor-icons/react";
import { SignalChart } from "./components/SignalChart";
import { WearableMonitor } from "./components/WearableMonitor";
import {
  CaseProfileSwitcherBar,
  CorpusBiosignalReplayer,
  MorningSnapshotSlicerPanel,
  SyntheticEvaluationBadgePanel,
} from "./components/CorpusBiosignalReplayer";
import { CASE_PROFILE_STORE, type CaseTrackId } from "./data/case-profile-schema";
import { SYNTHETIC_EVALUATION_SUMMARY } from "./data/synthetic-evaluation-summary";
import { initialReplay, replayReducer, restoreReplay } from "./data/replay-review";
import { cursorTime } from "./data/monitor";
import { describe, papers } from "./data/research";
import {
  buildCarryOverSummary,
  buildTileMatrix,
  CORPUS_TRIALS,
  defaultVariableCalibration,
  DEVELOPMENTAL_STAIRCASE,
  evaluateBehaviorDifferentials,
  evaluateSubmodelRouting,
  INITIAL_HYBRID_STATE,
  restoreHybridState,
  type BehaviorCategory,
  type HybridCalibrationState,
  type Polarity,
} from "./data/hybrid-model";
import { Dialog } from "./components/Dialog";
import {
  blank,
  change,
  data,
  events,
  moment,
  original,
  outgoing,
  pointAt,
  readRoute,
  sampleValue,
  timeAt,
  validAt,
  type Page,
  type Review,
} from "./model";
import type { Locale } from "./data/types";
import { clock } from "./ui";
import { interfaceLanguage, rememberLanguage } from "./language.mjs";
import {
  archiveCoachingSnapshotToFirestore,
  buildDomainSpecializedReports,
  buildSanitizedContextPacket,
  generateLocalNote,
  getAppCheckDiagnosticState,
  getRemoteConfigState,
  runContextualGeminiConsultation,
  runHybridLiveReport,
  syncRemoteConfigParameters,
  verifyAppCheckConnection,
  type AppCheckDiagnosticState,
  type FirestoreSnapshotSyncState,
  type GeminiConsultationResult,
  type HybridLiveReportResult,
  type RemoteConfigRuntimeState,
  type ReportDomainId,
} from "./local-ai";
import "./style.css";

const STORE = "synapbridge-design-2-tab";

// Sequential Daily Order: Step 1 (Monitor) -> Step 2 (Calibration) -> Step 3 (Speech & Staircase) -> Step 4 (Hybrid AI Reports)
const NAV_ORDER: Page[] = ["today", "personalization", "learning", "history"];
const stepBadges: Record<Page, [string, string]> = {
  today: ["Morning · 11:05:55 KST", "오전 일상 전환 · 11:05:55"],
  personalization: ["Morning T_i · 11:05:55", "오전 보정 · 11:05:55"],
  learning: ["Afternoon · 14:15:00 KST", "오후 언어 세션 · 14:15:00"],
  history: ["Step 1–3 → 4 Domains", "Step 1~3 → 4대 분야"],
};
const texts = {
  today: ["1. Daily Monitor", "1. 일상 관찰"],
  personalization: ["2. Calibrate Adapter", "2. 임계치 보정"],
  learning: ["3. Speech & Staircase", "3. 수업·발달계단"],
  history: ["4. Hybrid AI Reports", "4. 분야별 AI 리포트"],
} as const;
const icons = {
  today: CalendarBlank,
  personalization: SlidersHorizontal,
  learning: BookOpen,
  history: ClockCounterClockwise,
};

const demoLast = data.daySeries.points
  .filter((p) => p.estimate !== null && ["valid", "usable_with_caution"].includes(p.quality))
  .at(-1)!.at;
const fmt = (at: number) =>
  new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: "Asia/Seoul",
    hourCycle: "h23",
  }).format(at);
const nearest = (at: number) =>
  events.reduce((best, e) => (Math.abs(e.at - at) < Math.abs(best.at - at) ? e : best)).at;

function load() {
  try {
    const s = JSON.parse(sessionStorage.getItem(STORE) ?? "null");
    if (s && Number.isSafeInteger(s.review?.revision) && Array.isArray(s.review?.marks) && s.review.evidence)
      return {
        review: s.review as Review,
        replay: restoreReplay(s.replayV1),
        hybrid: restoreHybridState(s.hybridV2),
        locale: interfaceLanguage() as Locale,
      };
  } catch {}
  return {
    review: blank,
    replay: initialReplay,
    hybrid: INITIAL_HYBRID_STATE,
    locale: interfaceLanguage() as Locale,
  };
}

function Tag({ children, warm = false }: { children: ReactNode; warm?: boolean }) {
  return <span className={"tag" + (warm ? " warm" : "")}>{children}</span>;
}

const CALIBRATABLE_VARS: { id: string; family: "watch" | "h10" | "muse"; feature: string; label: [string, string] }[] = [
  { id: "watch:eda_slope", family: "watch", feature: "eda_slope", label: ["Watch · Conductance slope (E03)", "Watch · 피부전도 기울기 (E03)"] },
  { id: "watch:hr_median", family: "watch", feature: "hr_median", label: ["Watch · Heart rate median (E01)", "Watch · 중앙 심박 (E01)"] },
  { id: "h10:rr_rmssd", family: "h10", feature: "rr_rmssd", label: ["Polar H10 · ECG R–R RMSSD (E01/E05)", "Polar H10 · R–R RMSSD (E01/E05)"] },
  { id: "muse:eeg_1_theta_rel", family: "muse", feature: "eeg_1_theta_rel", label: ["Muse S · EEG Ch1 Frontal Theta (E04)", "Muse S · EEG Ch1 전두 세타 (E04)"] },
  { id: "muse:eeg_1_beta_rel", family: "muse", feature: "eeg_1_beta_rel", label: ["Muse S · EEG Ch1 Beta Share (E04)", "Muse S · EEG Ch1 베타 상대파워 (E04)"] },
  { id: "muse:eeg_1_alpha_rel", family: "muse", feature: "eeg_1_alpha_rel", label: ["Muse S · EEG Ch1 Alpha Share (E04)", "Muse S · EEG Ch1 알파 상대파워 (E04)"] },
  { id: "watch:motion_var", family: "watch", feature: "motion_var", label: ["Watch · Movement variance (E03)", "Watch · 움직임 분산 (E03)"] },
];

function App() {
  const [seed] = useState(load),
    [locale, updateLocale] = useState<Locale>(seed.locale),
    [review, setReview] = useState<Review>(seed.review),
    [hybrid, setHybrid] = useState<HybridCalibrationState>(seed.hybrid);
  const [replay, dispatchReplay] = useReducer(replayReducer, seed.replay);
  const [historyEntry, setHistoryEntry] = useState<{ at: number; revision: number | null } | null>(null);
  const historyMark =
    historyEntry && review.marks.find((mark) => mark.at === historyEntry.at && mark.revision === historyEntry.revision);
  const historyEvent = events.find((e) => e.at === historyEntry?.at);
  const [route, setRoute] = useState(readRoute),
    [dialog, setDialog] = useState<"context" | "response" | "share" | null>(null);
  const [draft, setDraft] = useState(""),
    [search, setSearch] = useState(""),
    [storageOK, setStorageOK] = useState(true);
  const [local, setLocal] = useState<{
    key: string;
    state: "working" | "done" | "failed";
    text?: string;
  } | null>(null);
  const [nanoSupported, setNanoSupported] = useState<"checking" | "available" | "fallback">("checking");
  const [hybridReportDomain, setHybridReportDomain] = useState<ReportDomainId>("slp_teacher");
  const [liveReport, setLiveReport] = useState<HybridLiveReportResult | null>(null);
  const [liveRunning, setLiveRunning] = useState(false);
  const [appCheckDiag, setAppCheckDiag] = useState<AppCheckDiagnosticState>(() => getAppCheckDiagnosticState());
  const [consultQuestion, setConsultQuestion] = useState<string>("");
  const [consultBusy, setConsultBusy] = useState<boolean>(false);
  const [consultResult, setConsultResult] = useState<GeminiConsultationResult | null>(null);
  const [customEditedCal, setCustomEditedCal] = useState<boolean>(false);
  const [remoteConfigState, setRemoteConfigState] = useState<RemoteConfigRuntimeState>(() => getRemoteConfigState());
  const [firestoreSyncState, setFirestoreSyncState] = useState<FirestoreSnapshotSyncState>(() => ({
    status: "synced_local_cache",
    collectionPath: "coaching_snapshots",
    docId: `snap_${seed.hybrid.activeCaseId.toLowerCase()}_${seed.hybrid.parentLabel}`,
    syncedAtKst: "11:06:00 KST",
    badgeLabel: [
      `Firestore Snapshot Synced (coaching_snapshots/snap_${seed.hybrid.activeCaseId.toLowerCase()}_${seed.hybrid.parentLabel})`,
      `Firestore 스냅샷 동기화됨 (coaching_snapshots/snap_${seed.hybrid.activeCaseId.toLowerCase()}_${seed.hybrid.parentLabel})`,
    ],
  }));
  const title = useRef<HTMLHeadingElement>(null);
  const en = locale === "en",
    t = (eng: string, ko: string) => (en ? eng : ko);

  function formatStepOrder(order: string) {
    if (order === "1/3 Hypothesis") return t("1/3 Hypothesis", "1/3 가설");
    if (order === "2/3 Contrast") return t("2/3 Contrast", "2/3 대조");
    if (order === "3/3 Confirmed") return t("3/3 Confirmed", "3/3 확정");
    return t("Baseline Control", "기저 대조군");
  }

  async function executeHybridRefresh() {
    setLiveRunning(true);
    try {
      const [rc, res] = await Promise.all([
        syncRemoteConfigParameters(),
        runHybridLiveReport(hybrid, locale),
      ]);
      setRemoteConfigState(rc);
      setFirestoreSyncState(res.firestoreSync);
      setAppCheckDiag(res.appCheckDiag);
      setLiveReport(res);
    } finally {
      setLiveRunning(false);
    }
  }

  async function handleVerifyAppCheck() {
    const diag = await verifyAppCheckConnection();
    setAppCheckDiag(diag);
  }

  async function handleRunConsultation(customPrompt?: string) {
    const defaultPrompts: Record<ReportDomainId, [string, string]> = {
      behavioral_coach: [
        `How should a behavioral coach de-escalate Case ${hybrid.activeCaseId} given today's cumulative stress and morning snapshot?`,
        `오늘 수집된 누적 스트레스와 오전 미검출 스냅샷을 바탕으로 케이스 ${hybrid.activeCaseId}의 각성 완화 코칭을 어떻게 진행해야 하나요?`,
      ],
      slp_teacher: [
        `Why is Case ${hybrid.activeCaseId} not willful refusal, and how should I apply Stair i+1 tomorrow?`,
        `케이스 ${hybrid.activeCaseId}의 반응이 왜 고의적 수업 거부가 아니며, 내일 수업에서 발달 계단 Stair i+1을 어떻게 적용해야 하나요?`,
      ],
      parent_home: [
        `How did today's sleep and transition condition affect my child, and what should I check at home tonight?`,
        `오늘 수면과 전환 컨디션이 아이에게 어떤 영향을 주었으며, 오늘 저녁 가정에서 어떻게 대응하고 내일 무엇을 기록하면 될까요?`,
      ],
      clinical_researcher: [
        `How do E01-E05 and the personalized adapter explain Case ${hybrid.activeCaseId} and Candidate Phenotype-D?`,
        `E01-E05 다중 논문과 개인화 어댑터 편차가 케이스 ${hybrid.activeCaseId} 및 신규 표현형-D 가설을 어떻게 설명하나요?`,
      ],
    };
    const q = (customPrompt ?? consultQuestion).trim() || defaultPrompts[hybridReportDomain][en ? 0 : 1];
    setConsultQuestion(q);
    setConsultBusy(true);
    try {
      const res = await runContextualGeminiConsultation(hybrid, hybridReportDomain, q, locale);
      setAppCheckDiag(getAppCheckDiagnosticState());
      setConsultResult(res);
    } finally {
      setConsultBusy(false);
    }
  }
  const { at, page, gap } = route,
    elapsed = clock(at),
    event = events.find((e) => e.at === at)!;
  const confirmed = review.confirmed === review.revision,
    bundle = review.evidence[String(at)],
    ready = bundle === review.revision;
  const iv = data.intervals.find((i) => i.kind === (gap ? "unassessed" : "difference"))!;
  const mid = (iv.start + iv.end) / 2,
    paired = pointAt(data.comparisonSeries, mid),
    linked = events.filter((e) => e.at >= iv.start && e.at <= iv.end);
  const currentNotes = review.marks.filter((n) => n.kind === "context" && n.at === at);
  const watch = pointAt(data.learningSeries, at);
  const updatedHeadline = review.marks.some((mark) => mark.at === timeAt(6) && mark.kind === "response");
  const key = at + ":" + review.revision;
  const note = local?.key === key ? local : null;

  const carryOver = buildCarryOverSummary(hybrid, locale);
  const submodels = evaluateSubmodelRouting(hybrid);
  const activeTrial = CORPUS_TRIALS.find((tr) => tr.id === hybrid.activeTrialId) ?? CORPUS_TRIALS[1];
  const activeStair = DEVELOPMENTAL_STAIRCASE.find((st) => st.id === hybrid.selectedStairId) ?? DEVELOPMENTAL_STAIRCASE[1];
  const activeCaseProfile = CASE_PROFILE_STORE[hybrid.activeCaseId] ?? CASE_PROFILE_STORE["EN-05"];
  const activeCumStress = activeCaseProfile.cumulativeStress;

  useEffect(() => {
    const modelApi = (globalThis as unknown as { LanguageModel?: { availability?: (o: unknown) => Promise<string> } }).LanguageModel;
    if (!modelApi?.availability) {
      setNanoSupported("fallback");
      return;
    }
    modelApi
      .availability({ expectedInputs: [{ type: "text", languages: ["en"] }], expectedOutputs: [{ type: "text", languages: ["en"] }] })
      .then((res) => setNanoSupported(res === "available" ? "available" : "fallback"))
      .catch(() => setNanoSupported("fallback"));
  }, []);

  function setLocale(next: Locale) {
    rememberLanguage(next);
    updateLocale(next);
  }
  async function explain() {
    setLocal({ key, state: "working" });
    try {
      const text = await generateLocalNote(outgoing(at, review));
      setLocal({ key, state: "done", text });
    } catch {
      setLocal({ key, state: "failed" });
    }
  }
  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = "SynapBridge Life · " + texts[page][en ? 0 : 1];
    try {
      sessionStorage.setItem(STORE, JSON.stringify({ review, locale, replayV1: replay, hybridV2: hybrid }));
    } catch {
      setStorageOK(false);
    }
  }, [locale, review, page, replay, hybrid]);

  useEffect(() => {
    const onHash = () => {
      setRoute(readRoute());
      setDialog(null);
      setHistoryEntry(null);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  function go(next: Page, time = at, isGap = gap) {
    const timestamp = validAt(time) ? time : timeAt(6);
    history.pushState(null, "", "#" + next + "?at=" + timestamp + "&ui=" + locale + (isGap ? "&window=gap" : ""));
    setRoute({ page: next, at: timestamp, gap: isGap });
    setDialog(null);
    setHistoryEntry(null);
    if (next !== page) {
      window.scrollTo(0, 0);
      requestAnimationFrame(() => title.current?.focus({ preventScroll: true }));
    }
  }

  function edit(type: "context" | "response") {
    setDraft(type === "response" ? original(at, locale, review) : "");
    setDialog(type);
  }
  function save() {
    if (!dialog || dialog === "share" || !draft.trim()) return;
    setReview(change(review, at, dialog, draft));
    setDialog(null);
  }
  function updateVarCal(id: string, feature: string, patch: Partial<{ threshold: number; weight: number; polarity: Polarity }>) {
    setCustomEditedCal(true);
    setHybrid((prev) => {
      const current = prev.overrides[id] ?? defaultVariableCalibration(feature, prev.mode, prev.parentLabel, prev.modifiers);
      return {
        ...prev,
        mode: "calibrated",
        overrides: {
          ...prev.overrides,
          [id]: { ...current, ...patch },
        },
      };
    });
  }

  useEffect(() => {
    setLiveReport(null);
    setConsultResult(null);
    setConsultQuestion("");
    const nextDocId = `snap_${hybrid.activeCaseId.toLowerCase()}_${hybrid.parentLabel}`;
    setFirestoreSyncState((prev) => ({
      ...prev,
      docId: nextDocId,
      badgeLabel:
        prev.status === "synced_cloud"
          ? [
              `Firestore Synced · coaching_snapshots/${nextDocId}`,
              `Firestore 클라우드 동기화 완료 · coaching_snapshots/${nextDocId}`,
            ]
          : [
              `Saved Locally on Device · coaching_snapshots/${nextDocId}`,
              `기기 로컬 저장됨 · coaching_snapshots/${nextDocId}`,
            ],
    }));
  }, [carryOver.calibrationSignature, hybrid.activeCaseId, hybrid.parentLabel]);

  function handleSelectCase(caseId: CaseTrackId) {
    const dm = (CASE_PROFILE_STORE[caseId] ?? CASE_PROFILE_STORE["EN-05"]).metadata.dailyModifiers;
    setCustomEditedCal(false);
    setLiveReport(null);
    setConsultResult(null);
    setConsultQuestion("");
    setHybrid((prev) => ({
      ...prev,
      activeCaseId: caseId,
      morningSnapshotSliced: true,
      mode: "calibrated",
      parentLabel: "pre_meltdown",
      modifiers: {
        ...prev.modifiers,
        sleep: dm.sleepTag,
        fatigue: dm.afternoonFatigue,
        noise: dm.sensoryLoad,
      },
      overrides: {},
    }));
  }

  function handleSliceMorningSnapshot() {
    const dm = (CASE_PROFILE_STORE[hybrid.activeCaseId] ?? CASE_PROFILE_STORE["EN-05"]).metadata.dailyModifiers;
    setCustomEditedCal(false);
    setLiveReport(null);
    setConsultResult(null);
    setConsultQuestion("");
    dispatchReplay({ type: "move", cursor: -5 });
    const nextHybrid: HybridCalibrationState = {
      ...hybrid,
      morningSnapshotSliced: true,
      mode: "calibrated",
      parentLabel: "pre_meltdown",
      modifiers: {
        ...hybrid.modifiers,
        sleep: dm.sleepTag,
        fatigue: dm.afternoonFatigue,
        noise: dm.sensoryLoad,
      },
      overrides: {},
    };
    setHybrid(nextHybrid);
    void archiveCoachingSnapshotToFirestore(nextHybrid).then(setFirestoreSyncState);
    void syncRemoteConfigParameters().then(setRemoteConfigState);
  }

  const noteTime = (tick: number) => clock(tick);
  const cta = (label: string, action: () => void, secondary = false) => (
    <button className={secondary ? "btn soft" : "btn primary"} onClick={action}>
      {label}
      <ArrowRight size={18} />
    </button>
  );
  const eventsNav = (
    <div className="events">
      {events.map((e) => (
        <button
          className={"event " + (at === e.at ? "chosen" : "")}
          key={e.id}
          aria-pressed={at === e.at}
          onClick={() => go("learning", e.at)}
        >
          <time>{clock(e.at)}</time>
          <span>{original(e.at, locale, review)}</span>
          <ArrowUpRight size={17} />
        </button>
      ))}
    </div>
  );
  const chartKey = (
    <div className="key">
      <i />
      {t("Watch estimate", "워치 기반 추정")}
      <b />
      {t("Personal baseline", "개인 기준 범위")}
    </div>
  );
  const output = outgoing(at, review);

  return (
    <div className={"shell" + (page === "today" ? " monitor-home" : "")}>
      <a
        className="wm-skip"
        href="#main-area"
        onClick={(e) => {
          e.preventDefault();
          title.current?.focus();
        }}
      >
        {t("Skip to content", "본문으로 이동")}
      </a>
      <aside className="rail">
        <div className="wordmark">
          <span className="logo">
            <svg width="28" height="20" viewBox="0 0 42 30" aria-hidden="true">
              <path fill="currentColor" d="M0 30v-8h9v-8h10V6h10V0h13v9H32v8H22v7H12v6z" />
            </svg>
          </span>
          <span className="wordmark-text">
            SynapBridge <em className="wordmark-life">Life</em>
          </span>
        </div>
        <nav aria-label={t("Main navigation", "주 메뉴")}>
          {NAV_ORDER.map((id) => {
            const Icon = icons[id];
            return (
              <button key={id} aria-current={page === id ? "page" : undefined} onClick={() => go(id)}>
                <Icon size={20} />
                <small className="nav-step-badge" aria-hidden="true">
                  {stepBadges[id][en ? 0 : 1]}
                </small>
                <span>{texts[id][en ? 0 : 1]}</span>
              </button>
            );
          })}
        </nav>
        <div className="rail-note">
          <Watch size={20} />
          <div>
            <strong>{t("One Child’s Daily Pipeline", "한 아이의 하루 일과 보정")}</strong>
            <small>{t("Step 1·2 Morning T_i → Step 3·4 Lesson Lens", "오전 행동 보정 → 오후 언어·발달계단")}</small>
          </div>
        </div>
      </aside>
      <main id="main-area">
        <header className="top">
          {/* Persistent Hybrid AI & Firebase Runtime Status Bar */}
          <div className="hybrid-statusbar" aria-label={t("Full Firebase Stack execution status", "Full Firebase Stack 실시간 연동 상태")}>
            <span className="hb-pill hb-ondevice" data-nano-status={nanoSupported}>
              <Cpu size={13} />
              {nanoSupported === "available"
                ? t("On-Device Privacy Gate · Gemini Nano Active", "온디바이스 보호 게이트 · Gemini Nano 활성")
                : t(
                    "On-Device Privacy Gate + Cloud AI Report",
                    "온디바이스 보호 게이트 + 클라우드 AI 리포트",
                  )}
            </span>
            <span className={"hb-pill hb-appcheck status-" + appCheckDiag.status} data-appcheck-status={appCheckDiag.status}>
              <ShieldCheck size={13} />
              {appCheckDiag.badgeLabel[en ? 0 : 1]}
            </span>
            <span className="hb-pill hb-firestore" data-firestore-status={firestoreSyncState.status}>
              <CloudArrowUp size={13} />
              {t(
                `Firestore: ● ${firestoreSyncState.status === "synced_cloud" ? "Synced" : "Cached"} (${firestoreSyncState.collectionPath}/${firestoreSyncState.docId})`,
                `Firestore: ● ${firestoreSyncState.status === "synced_cloud" ? "동기화됨" : "로컬캐시"} (${firestoreSyncState.collectionPath}/${firestoreSyncState.docId})`,
              )}
            </span>
            <span className="hb-pill hb-remoteconfig" data-rc-source={remoteConfigState.source}>
              <SlidersHorizontal size={13} />
              {t(
                `Remote Config: ● T_pop=+${remoteConfigState.populationThresholdZ.toFixed(1)}z, Crit=${remoteConfigState.cumulativeStressCritical}`,
                `Remote Config: ● T_pop=+${remoteConfigState.populationThresholdZ.toFixed(1)}z, Crit=${remoteConfigState.cumulativeStressCritical}`,
              )}
            </span>
          </div>
          <span>
            <span className="dot"></span>
            {page === "today" ? t("Synthetic replay", "합성 리플레이") : t("Demo · synthetic record", "데모 · 합성 기록")}
          </span>
          <div className="languages" role="group" aria-label="Language">
            <button aria-pressed={!en} onClick={() => setLocale("ko")}>
              한국어
            </button>
            <button aria-pressed={en} onClick={() => setLocale("en")}>
              EN
            </button>
          </div>
        </header>

        <CaseProfileSwitcherBar
          locale={locale}
          hybrid={hybrid}
          onSelectCase={handleSelectCase}
          darkTheme={false}
          compactMode={page !== "today"}
        />

        {page !== "today" && (
          <div className="pagehead">
            <div>
              <div className="day">
                {page === "personalization"
                  ? t("Morning Transition · 11:05:55 KST", "오전 일상 전환 · 11:05:55 KST")
                  : page === "learning"
                    ? t("Afternoon Lesson · 14:15:00 KST (14:08 ~ 14:18 KST)", "오후 언어 세션 · 14:15:00 KST (14:08 ~ 14:18 KST)")
                    : t("Morning 11:05:55 KST → Afternoon 14:15:00 KST", "오전 일상 전환 11:05:55 → 오후 언어 세션 14:15:00 KST")}{" "}
                · {t("Sunday, 22 November 2026", "2026년 11월 22일 · 일요일")} <span>KST</span>
              </div>
              <h1 tabIndex={-1} ref={title}>
                {texts[page][en ? 0 : 1]}
              </h1>
            </div>
            <div className="wm-step-switcher pagehead-step-switcher" role="navigation" aria-label={t("Daily 4-step pipeline", "하루 일과 4단계 바로가기")}>
              {NAV_ORDER.map((id) => (
                <button
                  key={id}
                  type="button"
                  className={"wm-step-pill" + (page === id ? " active" : "")}
                  aria-current={page === id ? "step" : undefined}
                  aria-label={t(`Step bar: ${texts[id][0]}`, `상단 스텝 바: ${texts[id][1]}`)}
                  onClick={() => go(id)}
                >
                  {texts[id][en ? 0 : 1]}
                </button>
              ))}
            </div>
            {page === "learning" && (
              <button
                className={"btn " + (confirmed ? "soft" : "primary")}
                disabled={confirmed}
                onClick={() => setReview({ ...review, confirmed: review.revision })}
              >
                <Check size={19} />
                {confirmed ? t("Observation confirmed", "관찰 확인됨") : t("Confirm observation", "장면 관찰 확인")}
              </button>
            )}
          </div>
        )}

        {!storageOK && (
          <p role="status">
            {t(
              "Browser storage is unavailable. Changes last until reload.",
              "브라우저 저장이 제한되어 이 화면에서만 기록을 유지합니다.",
            )}
          </p>
        )}

        {/* STEP 1: DAILY MONITOR */}
        {page === "today" && (
          <>
            <WearableMonitor
              locale={locale}
              headingRef={title}
              session={replay}
              dispatch={dispatchReplay}
              hybrid={hybrid}
              setHybrid={setHybrid}
              onGoStep={(next) => go(next)}
            />
            <MorningSnapshotSlicerPanel
              locale={locale}
              hybrid={hybrid}
              onSliceSnapshot={handleSliceMorningSnapshot}
              onJumpToStep2={() => go("personalization")}
              stepContext="step1"
              firestoreSync={firestoreSyncState}
              remoteConfig={remoteConfigState}
            />
            <div className="wm-daily-heading">
              <h2>{t("Daily Pipeline · Morning Baseline to Afternoon Classroom", "하루 일과 연결 · 오전 일상 보정에서 오후 언어 수업으로")}</h2>
              <button className="btn soft" onClick={() => edit("context")}>
                <NotePencil size={17} />
                {t("Add context", "상황 남기기")}
              </button>
            </div>
            <div className="cols">
              <section className="panel">
                <div className="between">
                  <div>
                    <div className="eyebrow">{t("Daily observation", "일상 관측")}</div>
                    <h2>{t("Today’s signal", "오늘의 흐름")}</h2>
                  </div>
                  <Watch size={23} />
                </div>
                {chartKey}
                <SignalChart series={data.daySeries} locale={locale} height={185} markers={[timeAt(6)]} />
                <div className="chartfoot">
                  <span>{t("10:05–10:25 · signal gap", "10:05–10:25 · 신호 없음")}</span>
                  <span>
                    {t("Last valid sample", "마지막 유효 기록")} {clock(demoLast)}
                  </span>
                </div>
              </section>
              <section className="panel">
                <div className="eyebrow">{t("Sequential daily handoff", "순차적 하루 일과 인계")}</div>
                <h2>{t("Three moments", "장면의 세 시각")}</h2>
                <p className="muted">
                  {t(
                    "Refine the morning threshold in Step 2 (Personalization), then inspect the 14:15 afternoon language session in Step 3.",
                    "Step 2(임계치 보정)에서 부모 라벨링으로 오전 행동 임계치를 정교화한 뒤, Step 3(수업·발달계단)의 오후 14:15 언어 세션 병목을 확인하세요.",
                  )}
                </p>
                {eventsNav}
                {updatedHeadline && (
                  <small>{t("The 11:06 observation has been revised.", "11:06의 관찰 기록이 수정됐어요.")}</small>
                )}
                <div className="step-cta-row">
                  {cta(t("Step 2: Refine Parent Calibration", "Step 2: 부모 라벨링 보정 열기"), () => go("personalization"), false)}
                  {cta(t("Review the 11:06 Korean record", "11:06 장면 열기"), () => go("learning", timeAt(6)), true)}
                </div>
                <p className="wm-classroom-link">
                  <a href={"speech-replay/SpeechReplay.html?ui=" + locale}>{t("Plan the next lesson", "다음 수업 준비")}</a>
                </p>
              </section>
            </div>
          </>
        )}

        {/* STEP 2: CALIBRATE ADAPTER (TOP-TO-BOTTOM WORKFLOW: ① SLICER & DIVERGENCE -> ② OBSERVATION + MODIFIERS + ADAPTER APPLY -> ③ BENCHMARK RECEIPT) */}
        {page === "personalization" && (
          <>
            {/* ① Top: Morning Missed 20s Slice Timeline & Base vs Adapter Divergence Chart */}
            <MorningSnapshotSlicerPanel
              locale={locale}
              hybrid={hybrid}
              onSliceSnapshot={handleSliceMorningSnapshot}
              stepContext="step2"
              firestoreSync={firestoreSyncState}
              remoteConfig={remoteConfigState}
            />

            {/* ② Middle: Parent/Coach Observation Selection + Sleep/Noise Modifiers + Adapter Output & Apply CTA */}
            <div className="cols">
              {/* Left Column: Parent Labeling + Daily Context Modifiers */}
              <section className="panel">
                <div className="eyebrow">
                  {t(
                    "② PARENT & BEHAVIOR COACH OBSERVATION (MORNING TRANSITION · 11:05:55 KST)",
                    "② 보호자·코칭 관찰 행동 선택 및 수면/소음 변인 (오전 일상 전환 · 11:05:55 KST)",
                  )}
                </div>
                <h2>{t("Differentiate the Real-Life Distress Pattern", "실생활 짜증·긴장 행동의 실제 의미 라벨링")}</h2>
                <p className="muted">
                  {t(
                    "Select what the parent or behavior therapist observed during the 11:05:55 KST play-to-cleanup transition, along with today’s sleep and environment modifiers.",
                    "놀이에서 정리로 넘어가는 오전 일상 전환(11:05:55 KST)에서 실제로 관찰한 행동 유형과 당일 수면·환경 변인을 선택하면 개인별 임계치(T_i)와 가중치(w_i)가 즉시 재보정됩니다.",
                  )}
                </p>

                <div className="label-grid" role="group" aria-label={t("Parent behavior label", "부모 행동 라벨")}>
                  {(
                    [
                      [
                        "pre_meltdown",
                        t("Pre-Meltdown Overload", "멜트다운 전조 감각·전환 과부하"),
                        t("Silent palmar EDA surge (+3.7z) with low motion; needs immediate demand reduction", "움직임 없이 손바닥 땀(EDA +3.7z) 급등 · 즉각적 자극 완화 필요"),
                      ],
                      [
                        "sensory_seeking",
                        t("Sensory Seeking", "감각추구 행동"),
                        t("High physical movement driving heart-rate rise; redirect with motor sensory play", "높은 신체 움직임 동반 · 대근육 감각 활동으로 유도"),
                      ],
                      [
                        "stereotypy",
                        t("Self-Regulatory Stereotypy", "상동행동 · 자기조절"),
                        t("Repetitive movement with stabilizing or falling EDA slope", "반복 움직임 속 교감신경 안정/하강 · 자기조절 허용"),
                      ],
                      [
                        "tantrum",
                        t("Goal-Directed Tantrum", "목표 지향적 떼쓰기"),
                        t("Overt protest tied to denied item; subsides rapidly when negotiated", "요구 거절 직후 외현적 항의 · 목표 조율 시 빠른 회복"),
                      ],
                    ] as [BehaviorCategory, string, string][]
                  ).map(([id, label, desc]) => (
                    <button
                      key={id}
                      type="button"
                      className={"label-choice" + (hybrid.parentLabel === id ? " chosen" : "")}
                      aria-pressed={hybrid.parentLabel === id}
                      onClick={() => {
                        setCustomEditedCal(true);
                        setHybrid((p) => ({ ...p, mode: "calibrated", parentLabel: id, overrides: {} }));
                      }}
                    >
                      <strong>{label}</strong>
                      <small>{desc}</small>
                    </button>
                  ))}
                </div>

                <h3>{t("Daily Context & Confounding Modifiers", "오늘의 컨디션 및 환경 영향 변수 (교란변인 보정)")}</h3>
                <div className="modifier-grid">
                  <div>
                    <span className="mod-label">{t("Overnight Sleep", "전날 수면 상태")}</span>
                    <div className="windows">
                      <button
                        type="button"
                        aria-pressed={hybrid.modifiers.sleep === "under_6h"}
                        onClick={() => {
                          setCustomEditedCal(true);
                          setHybrid((p) => ({ ...p, mode: "calibrated", modifiers: { ...p.modifiers, sleep: "under_6h" } }));
                        }}
                      >
                        {t("< 6h (Woke twice · lowers T by 0.15z)", "6시간 미만 (야간 각성 · 임계치 -0.15z 민감화)")}
                      </button>
                      <button
                        type="button"
                        aria-pressed={hybrid.modifiers.sleep === "normal_8h"}
                        onClick={() => {
                          setCustomEditedCal(true);
                          setHybrid((p) => ({ ...p, mode: "calibrated", modifiers: { ...p.modifiers, sleep: "normal_8h" } }));
                        }}
                      >
                        {t("Normal 8h Sleep", "평소 수면 (8시간)")}
                      </button>
                    </div>
                  </div>
                  <div>
                    <span className="mod-label">{t("Afternoon Energy / Fatigue", "오후 수업 전 피로도")}</span>
                    <div className="windows">
                      <button
                        type="button"
                        aria-pressed={hybrid.modifiers.fatigue === "afternoon_fatigue"}
                        onClick={() => {
                          setCustomEditedCal(true);
                          setHybrid((p) => ({
                            ...p,
                            mode: "calibrated",
                            modifiers: { ...p.modifiers, fatigue: "afternoon_fatigue" },
                          }));
                        }}
                      >
                        {t("High Afternoon Fatigue (EEG Theta w↑)", "오후 피로 누적 (EEG 세타/베타 가중치↑)")}
                      </button>
                      <button
                        type="button"
                        aria-pressed={hybrid.modifiers.fatigue === "rested"}
                        onClick={() => {
                          setCustomEditedCal(true);
                          setHybrid((p) => ({ ...p, mode: "calibrated", modifiers: { ...p.modifiers, fatigue: "rested" } }));
                        }}
                      >
                        {t("Rested / Alert", "컨디션 양호")}
                      </button>
                    </div>
                  </div>
                  <div>
                    <span className="mod-label">{t("Ambient Sensory Load", "주변 감각·소음 환경")}</span>
                    <div className="windows">
                      <button
                        type="button"
                        aria-pressed={hybrid.modifiers.noise === "noisy_transition"}
                        onClick={() => {
                          setCustomEditedCal(true);
                          setHybrid((p) => ({
                            ...p,
                            mode: "calibrated",
                            modifiers: { ...p.modifiers, noise: "noisy_transition" },
                          }));
                        }}
                      >
                        {t("Noisy Cleanup Transition", "정리 시간 주변 소음 있음")}
                      </button>
                      <button
                        type="button"
                        aria-pressed={hybrid.modifiers.noise === "quiet_room"}
                        onClick={() => {
                          setCustomEditedCal(true);
                          setHybrid((p) => ({ ...p, mode: "calibrated", modifiers: { ...p.modifiers, noise: "quiet_room" } }));
                        }}
                      >
                        {t("Quiet 1:1 Therapy Room", "조용한 1:1 치료실")}
                      </button>
                    </div>
                  </div>
                </div>
              </section>

              {/* Right Column: Weight & Threshold Calibration Table + Submodel Routing + Status Badge & Apply Button */}
              <section className="panel">
                <div className="between">
                  <div>
                    <div className="eyebrow">
                      {t("② ADAPTER PARAMETERS (ΔT_i / Δw_i) & SUBMODEL ROUTING", "② 개인 어댑터(ΔT_i / Δw_i) 미세 보정 및 오후 수업 기준 전달")}
                    </div>
                    <h2>{t("Population Model vs Child-Specific Profile", "표준 집단 모델 vs 아동 고유 보정 파라미터")}</h2>
                  </div>
                  <div className="cal-header-actions">
                    <span
                      className={"cal-status-badge " + (customEditedCal ? "is-custom" : "is-preset")}
                      data-cal-status={customEditedCal ? "custom" : "preset"}
                    >
                      {customEditedCal
                        ? t("★ Custom Edited", "★ 사용자 직접 보정됨 (Custom Edited)")
                        : t("● Preset Active", "● 예시 보정값 적용 중 (Preset Active)")}
                    </span>
                    <button
                      type="button"
                      className="btn soft"
                      onClick={() => {
                        const dm = (CASE_PROFILE_STORE[hybrid.activeCaseId] ?? CASE_PROFILE_STORE["EN-05"]).metadata.dailyModifiers;
                        setCustomEditedCal(false);
                        setHybrid((p) => ({
                          ...p,
                          mode: "calibrated",
                          parentLabel: "pre_meltdown",
                          modifiers: {
                            ...p.modifiers,
                            sleep: dm.sleepTag,
                            fatigue: dm.afternoonFatigue,
                            noise: dm.sensoryLoad,
                          },
                          overrides: {},
                        }));
                      }}
                    >
                      {t("Reset to Parent Preset", "부모 라벨 기본값 복원")}
                    </button>
                  </div>
                </div>

                <div className="cal-table">
                  {CALIBRATABLE_VARS.map((v) => {
                    const cal =
                      hybrid.overrides[v.id] ??
                      defaultVariableCalibration(v.feature, hybrid.mode, hybrid.parentLabel, hybrid.modifiers);
                    return (
                      <div key={v.id} className="cal-row">
                        <div className="cal-row-head">
                          <strong>{v.label[en ? 0 : 1]}</strong>
                          <span className={"cal-polarity-tag pol-" + cal.polarity}>
                            {cal.polarity === "context_only"
                              ? t("◇ Context Only (E01/E05)", "◇ 단독경보 배제 · 맥락 참조")
                              : t(`Threshold T = +${cal.threshold.toFixed(2)} z · w = ${cal.weight.toFixed(2)}x`, `임계치 T = +${cal.threshold.toFixed(2)} z · 가중치 w = ${cal.weight.toFixed(2)}x`)}
                          </span>
                        </div>
                        <div className="cal-sliders">
                          {cal.polarity !== "context_only" && (
                            <label>
                              <span>{t("Threshold (T)", "보정 임계치 (T)")}</span>
                              <input
                                type="range"
                                min="1.2"
                                max="2.8"
                                step="0.05"
                                value={cal.threshold}
                                onChange={(e) => updateVarCal(v.id, v.feature, { threshold: Number(e.target.value) })}
                              />
                              <output>+{cal.threshold.toFixed(2)}z</output>
                            </label>
                          )}
                          <label>
                            <span>{t("Weight (w)", "모델 가중치 (w)")}</span>
                            <input
                              type="range"
                              min="0.3"
                              max="1.8"
                              step="0.05"
                              value={cal.weight}
                              onChange={(e) => updateVarCal(v.id, v.feature, { weight: Number(e.target.value) })}
                            />
                            <output>{cal.weight.toFixed(2)}x</output>
                          </label>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <h3>{t("Specialized Phenotype Sub-model Routing", "필드 데이터 축적 기반 특화 ML 서브모델 라우팅")}</h3>
                <div className="submodel-list">
                  {submodels.map((sm) => (
                    <div key={sm.id} className={"submodel-card" + (sm.active ? " active" : "")}>
                      <div className="between">
                        <strong>{sm.name[en ? 0 : 1]}</strong>
                        <Tag warm={sm.active}>
                          {sm.active ? t(`★ Routed (${sm.matchPct}% match)`, `★ 활성 라우팅 (${sm.matchPct}% 부합)`) : `${sm.matchPct}%`}
                        </Tag>
                      </div>
                      <p className="small">{sm.targetPhenotype[en ? 0 : 1]}</p>
                      <small className="mono-note">{sm.keyWeightsLabel[en ? 0 : 1]}</small>
                    </div>
                  ))}
                </div>

                {/* Primary Step 2 -> Step 3 Action Handoff Box */}
                <div className="carryover-banner step2-apply-bar">
                  <div>
                    <span className="eyebrow">
                      {t(
                        "MORNING 11:05:55 KST ADAPTER READY → HANDOFF TO AFTERNOON 14:15:00 KST LESSON",
                        "오전 11:05:55 KST 개인 어댑터 산출 완료 → 오후 14:15:00 KST 언어 세션에 기준 적용",
                      )}
                    </span>
                    <h2>{carryOver.headline}</h2>
                    <p>{carryOver.lensExplanation}</p>
                  </div>
                  <div className="step2-apply-cta-group">
                    <span
                      className={"cal-status-badge " + (customEditedCal ? "is-custom" : "is-preset")}
                    >
                      {customEditedCal
                        ? t("★ Custom Edited", "★ 사용자 직접 보정됨 (Custom Edited)")
                        : t("● Preset Active", "● 예시 보정값 적용 중 (Preset Active)")}
                    </span>
                    <button type="button" className="btn primary" onClick={() => go("learning", timeAt(6))}>
                      {t("Apply Threshold to Afternoon Lesson (Step 3) →", "오후 수업 장면에 기준 적용 →")}
                      <ArrowRight size={18} />
                    </button>
                  </div>
                </div>
              </section>
            </div>

            {/* ③ Bottom: 75-Episode & 10-Case Quantitative Benchmark Receipt Table */}
            <SyntheticEvaluationBadgePanel locale={locale} />

            {/* Existing Paired EEG-Watch Comparison preserved below */}
            <div className="introline">
              {t(
                "Compare the EEG-derived reference feature with the current watch estimate of the same alpha-change target.",
                "함께 측정한 구간에서 같은 EEG 알파 변화 목표의 참고 피처와 워치 현재 추정을 비교합니다.",
              )}
            </div>
            <div className="cols">
              <section className="panel dark">
                <div className="eyebrow">{t("Paired observation · illustrative units", "함께 관측 · 예시 단위")}</div>
                <h2>{t("EEG alpha change", "EEG 알파 변화")}</h2>
                <div className="key darkkey">
                  <em />
                  {t("EEG reference feature", "EEG 파생 참고값")}
                  <i />
                  {t("Current watch estimate", "워치 현재 추정")}
                </div>
                <SignalChart
                  series={data.comparisonSeries}
                  locale={locale}
                  height={220}
                  dark
                  selected={iv}
                  onSelect={(v) => {
                    const found = data.intervals.find((i) => i.kind !== "observation" && v >= i.start && v <= i.end);
                    if (found) go(page, at, found.kind === "unassessed");
                  }}
                />
                <div className="windows">
                  <button aria-pressed={!gap} onClick={() => go(page, at, false)}>
                    {t("Difference", "차이가 난 구간")} · 11:06
                  </button>
                  <button aria-pressed={gap} onClick={() => go(page, at, true)}>
                    {t("Quality hold", "품질 보류")} · 11:04
                  </button>
                </div>
              </section>
              <section className="panel">
                <div className="eyebrow">
                  {fmt(iv.start)}–{fmt(iv.end)}
                </div>
                <h2>{iv.label[locale]}</h2>
                <p className="muted">{iv.reason[locale]}</p>
                <dl className="numbers">
                  <div>
                    <dt>{t("EEG reference", "EEG 참고값")}</dt>
                    <dd>{sampleValue(paired?.reference)}</dd>
                  </div>
                  <div>
                    <dt>{t("Watch estimate", "워치 추정")}</dt>
                    <dd>{sampleValue(paired?.estimate)}</dd>
                  </div>
                </dl>
                <p className="small">
                  {fmt(mid)} · {t("Same target and time · illustrative units", "같은 목표 · 같은 시각 · 예시 단위")}
                </p>
                <h3>{t("Responses in this interval", "구간 안의 반응")}</h3>
                {linked.length ? (
                  linked.map((e) => (
                    <button className="jump" key={e.id} onClick={() => go("learning", e.at)}>
                      <time>{clock(e.at)}</time>
                      {original(e.at, locale, review)}
                      <ArrowUpRight size={16} />
                    </button>
                  ))
                ) : (
                  <p className="muted">{t("No response was recorded in this interval.", "이 구간에 기록된 반응이 없습니다.")}</p>
                )}
              </section>
            </div>
            <section className="panel scope">
              <Eye size={25} />
              <div>
                <h3>{t("Scope for daily use", "일상에서 확인할 범위")}</h3>
                <p>
                  {t(
                    "This paired comparison is synthetic. Watch-only use in quiet tasks, active play and new tasks each needs its own validation.",
                    "이 비교는 합성 예시입니다. 조용한 과제, 활동적인 놀이, 새로운 과제에서 워치 단독 사용 범위는 각각 재확인이 필요합니다.",
                  )}
                </p>
              </div>
            </section>
          </>
        )}

        {/* STEP 3: SPEECH & STAIRCASE (AFTERNOON LESSON · 14:15:00 KST) */}
        {page === "learning" && (
          <>
            {/* Carry-over Reference Lens Banner from Morning 11:05:55 KST -> Afternoon 14:15:00 KST */}
            <div className="carryover-banner learning-lens">
              <div>
                <span className="eyebrow">
                  {t(
                    "MORNING TRANSITION (11:05:55 KST) ADAPTER LENS → AFTERNOON LESSON (14:15:00 KST · 14:08~14:18 KST)",
                    "오전 일상 전환(11:05:55 KST) 보정 임계선 전달 → 오후 언어 세션(14:15:00 KST · 14:08~14:18 대조 시행)",
                  )}
                </span>
                <h2>
                  {t(
                    `Reference Threshold: EDA T = +${carryOver.edaThreshold.toFixed(2)} z · Distinguishes Refusal from Linguistic Frustration`,
                    `참조 임계선: EDA T = +${carryOver.edaThreshold.toFixed(2)} z · ‘하기 싫어서 내는 행동 짜증’과 ‘언어·조음 단계별 좌절’을 분리`,
                  )}
                </h2>
                <p>{carryOver.lensExplanation}</p>
              </div>
              <button type="button" className="btn primary" onClick={() => go("history")}>
                {t("Step 4: Open 4-Domain Hybrid AI Reports", "Step 4: 4대 분야별 AI 리포트 열기")}
                <ArrowRight size={18} />
              </button>
            </div>

            {/* 1/3 Hypothesis -> 2/3 Contrast -> 3/3 Confirmed Verification Loop */}
            <section className="panel verification-loop-panel">
              <div className="between">
                <div>
                  <div className="eyebrow">
                    {t(
                      "TEACHER vs CHILD SEPARATED CORPUS · 3-STEP CONTRASTIVE VERIFICATION LOOP",
                      "교사(텍스트 의도)·아동(생체·발화) 분리 코퍼스 · 기본 검증 루프 (1/3 가설 → 2/3 대조 → 3/3 프로파일 확정)",
                    )}
                  </div>
                  <h2>
                    {t(
                      "4 Contrastive Trials & 4-Phase Biometric Trajectory",
                      "4대 대조 시행 및 5대 생체 파생변수 4구간 궤적 (①인지 → ②해석·준비 → ③발화 → ④+5초 잔류 부하)",
                    )}
                  </h2>
                </div>
                <Tag warm>{formatStepOrder(activeTrial.stepOrder)}</Tag>
              </div>

              <div className="trial-tabs" role="tablist" aria-label={t("Contrastive trials", "대조 시행 목록")}>
                {CORPUS_TRIALS.map((tr) => (
                  <button
                    key={tr.id}
                    type="button"
                    role="tab"
                    aria-selected={activeTrial.id === tr.id}
                    className={"trial-tab" + (activeTrial.id === tr.id ? " active" : "")}
                    onClick={() => setHybrid((p) => ({ ...p, activeTrialId: tr.id }))}
                  >
                    <small>{tr.timeLabel}</small>
                    <strong>{tr.badge[en ? 0 : 1]}</strong>
                  </button>
                ))}
              </div>

              <CorpusBiosignalReplayer
                locale={locale}
                hybrid={hybrid}
                onSelectCase={handleSelectCase}
                edaThreshold={carryOver.edaThreshold}
                edaWeight={carryOver.edaWeight}
              />

              <div className="corpus-split">
                {/* Teacher Box: Text, Intent & Corpus Stage ONLY (No Audio Waveform) */}
                <div className="corpus-card teacher-card">
                  <div className="eyebrow">
                    {t("TEACHER STIMULUS RECORD (TEXT & CORPUS INTENT ONLY · NO AUDIO WAVE)", "선생님 자극 기록 (음성 파형 없이 맥락·질의 의도·목표 코퍼스 단계·제시문만 분리 기록)")}
                  </div>
                  <h3>“{en ? activeTrial.teacher.presentedText.en : activeTrial.teacher.presentedText.ko}”</h3>
                  <dl className="corpus-meta-list">
                    <div>
                      <dt>{t("Setting Context", "제시 맥락")}</dt>
                      <dd>{activeTrial.teacher.context[en ? 0 : 1]}</dd>
                    </div>
                    <div>
                      <dt>{t("Prompt Intent", "질의 의도")}</dt>
                      <dd>{activeTrial.teacher.promptIntent[en ? 0 : 1]}</dd>
                    </div>
                    <div>
                      <dt>{t("Target Corpus Stage", "목표 코퍼스 단계")}</dt>
                      <dd>{activeTrial.teacher.targetCorpusStage[en ? 0 : 1]}</dd>
                    </div>
                    <div>
                      <dt>{t("Linguistic / Phonological Target", "구문·음운 목표")}</dt>
                      <dd>{activeTrial.teacher.linguisticTarget[en ? 0 : 1]}</dd>
                    </div>
                  </dl>
                </div>

                {/* Child Box: Utterance Status + Pre/Post Load + 2-Axis Bottleneck */}
                <div className="corpus-card child-card">
                  <div className="between">
                    <span className="eyebrow">
                      {t("CHILD RESPONSE & BIOMETRIC BOTTLENECK LENS", "아이 발화 반응 및 오전 보정 기준선 대조 판별")}
                    </span>
                    <span className={"risk-pill risk-" + activeTrial.child.meltdownRisk}>
                      {activeTrial.child.utteranceBadge[en ? 0 : 1]}
                    </span>
                  </div>
                  <h3>{en ? activeTrial.child.observedResponse.en : activeTrial.child.observedResponse.ko}</h3>
                  <div className="baseline-compare-strip">
                    <div>
                      <span>{t("Pre-Prompt Baseline", "자극 전 기저 각성")}</span>
                      <strong>
                        +{activeTrial.child.prePromptBaselineZ.toFixed(2)} z{" "}
                        {activeTrial.child.prePromptBaselineZ < carryOver.edaThreshold
                          ? t(`(< T +${carryOver.edaThreshold.toFixed(2)}z · Calm Start)`, `(< 임계치 +${carryOver.edaThreshold.toFixed(2)}z · 안정 출발)`)
                          : t(`(>= T +${carryOver.edaThreshold.toFixed(2)}z · Already Overloaded!)`, `(>= 임계치 +${carryOver.edaThreshold.toFixed(2)}z · 시작 전 과부하!)`)}
                      </strong>
                    </div>
                    <div>
                      <span>{t("Response Latency", "발화 개시 지연")}</span>
                      <strong>{activeTrial.child.latencySec.toFixed(1)} s</strong>
                    </div>
                    <div>
                      <span>{t("Phase ④ Residual Load (+5s)", "④ 발화 직후 잔류 부하 (+5초)")}</span>
                      <strong className={activeTrial.child.postUtteranceResidualZ >= carryOver.edaThreshold ? "warn-text" : "ok-text"}>
                        +{activeTrial.child.postUtteranceResidualZ.toFixed(2)} z{" "}
                        {activeTrial.child.postUtteranceResidualZ >= carryOver.edaThreshold
                          ? t("(Above T · Meltdown Accumulation Risk!)", "(임계치 상회 · 멜트다운 누적 위험!)")
                          : t("(Recovered Below T)", "(임계치 아래로 안정 회복)")}
                      </strong>
                    </div>
                  </div>
                  <div className="diagnosis-box">
                    <p>
                      <b>{t("1. Physiological Readiness vs Refusal:", "1. 생리 상태 판별 (하기 싫은 짜증 여부):")}</b>{" "}
                      {activeTrial.child.bottleneckDiagnosis.physiologicalState[en ? 0 : 1]}
                    </p>
                    <p>
                      <b>{t("2. Cognitive / Linguistic / Phonological Stage:", "2. 인지·어휘·조음 병목 위치:")}</b>{" "}
                      {activeTrial.child.bottleneckDiagnosis.cognitiveStage[en ? 0 : 1]}
                    </p>
                    <p className="teacher-guide-line">
                      <b>{t("3. Guidance for Teacher:", "3. 선생님을 위한 판단 가이드:")}</b>{" "}
                      {activeTrial.child.bottleneckDiagnosis.teacherInterpretation[en ? 0 : 1]}
                    </p>
                  </div>
                </div>
              </div>

              {/* 4-Phase Biometric Trajectory Table across 5 Key Derived Variables */}
              <div className="trajectory-table-wrap">
                <h3>
                  {t(
                    "Child’s 4-Phase Physiological Trajectory across 5 Key Derived Features (z-score vs Calibrated T)",
                    "아이의 시간 흐름에 따른 5대 생체 파생변수 4구간 궤적 (보정 임계치 T 대비 z-점수 변화)",
                  )}
                </h3>
                <table className="trajectory-table">
                  <thead>
                    <tr>
                      <th>{t("4-Phase Turn Window", "발화 4단계 시간 구간")}</th>
                      <th>{t("EEG Frontal Theta (E04)", "EEG 전두 세타 (작업기억)")}</th>
                      <th>{t("EEG Beta/Alpha Ratio", "EEG 베타/알파비 (인지긴장)")}</th>
                      <th>{t("EEG Alpha Suppression", "EEG 알파 억제 (주의유입)")}</th>
                      <th>{t(`Watch EDA Slope (T=+${carryOver.edaThreshold.toFixed(2)}z)`, `Watch EDA 기울기 (T=+${carryOver.edaThreshold.toFixed(2)}z)`)}</th>
                      <th>{t("H10 R–R RMSSD (Context)", "H10 RMSSD (E01/E05 맥락)")}</th>
                      <th>{t("Phase Interpretation", "구간 판독")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeTrial.child.trajectory.map((pt) => {
                      const edaCrossed = pt.watchEdaSlopeZ >= carryOver.edaThreshold;
                      return (
                        <tr key={pt.phaseId} className={edaCrossed ? "traj-row-flagged" : ""}>
                          <td>
                            <strong>{pt.phaseLabel[en ? 0 : 1]}</strong>
                            <small>{pt.timeWindow}</small>
                          </td>
                          <td>+{pt.eegFrontalThetaZ.toFixed(2)} z</td>
                          <td>+{pt.eegBetaAlphaRatioZ.toFixed(2)} z</td>
                          <td>{pt.eegAlphaSuppressionZ.toFixed(2)} z</td>
                          <td className={edaCrossed ? "cell-exceeded" : ""}>
                            +{pt.watchEdaSlopeZ.toFixed(2)} z {edaCrossed ? "△" : "○"}
                          </td>
                          <td className="cell-context">{pt.h10HrRmssdZ.toFixed(1)} z ◇</td>
                          <td>{pt.note[en ? 0 : 1]}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Developmental Staircase (i -> i+1 -> i+2) & Meltdown Prevention */}
            <section className="panel staircase-panel">
              <div className="between">
                <div>
                  <div className="eyebrow">
                    <Stairs size={16} />
                    {t(
                      "DEVELOPMENTAL STAIRCASE (i → i+1 → i+2) & MELTDOWN PREVENTION PATHWAY",
                      "발달 계단(Stair i → i+1 디딤돌 → i+2 보편 목표) 시각화 및 무리한 요구 시 멜트다운 전이 예방",
                    )}
                  </div>
                  <h2>
                    {t(
                      "Place the Right Stepping Stone So Learning Frustration Does Not Escalate into a Meltdown",
                      "검증된 현재 프로파일에서 바로 보편 목표를 강요하지 않고, 안전한 디딤돌 계단(i+1)을 놓아줍니다",
                    )}
                  </h2>
                </div>
              </div>
              <div className="staircase-grid">
                {DEVELOPMENTAL_STAIRCASE.map((stair, idx) => (
                  <div
                    key={stair.id}
                    className={`stair-card stair-${stair.status}${activeStair.id === stair.id ? " chosen" : ""}`}
                    onClick={() => setHybrid((p) => ({ ...p, selectedStairId: stair.id }))}
                  >
                    <div className="stair-step-num">
                      <span>{t(`Stair ${idx + 1}`, `계단 ${idx + 1}`)}</span>
                      <strong>{stair.levelTag[en ? 0 : 1]}</strong>
                    </div>
                    <h3>{stair.title[en ? 0 : 1]}</h3>
                    <p className="muted">{stair.linguisticSpec[en ? 0 : 1]}</p>
                    <div className="stair-metric">
                      <span>{t("Expected Phase ④ Residual Load:", "예상 발화 직후(④) 잔류 부하:")}</span>
                      <strong>{stair.expectedResidualLabel[en ? 0 : 1]}</strong>
                    </div>
                    <p className="stair-outcome">{stair.meltdownOutcome[en ? 0 : 1]}</p>
                    <div className="stair-script">
                      <small>{t("Classroom Script Example:", "교실 제시문 예시:")}</small>
                      <p>{en ? stair.teacherScript.en : stair.teacherScript.ko}</p>
                    </div>
                    <p className="small">{stair.whyExplanation[en ? 0 : 1]}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* Original Task & Local On-Device Evidence Card preserved for full compatibility */}
            <section className="task">
              <div className="eyebrow">{t("Classroom instruction · Korean source", "합성 과제 · 한국어 원문")}</div>
              <h2 lang={en ? "en" : "ko"}>“{en ? moment.instruction.translationEn : moment.instruction.original}”</h2>
              {en && (
                <details>
                  <summary>See the original Korean instruction</summary>
                  <p lang="ko">{moment.instruction.original}</p>
                </details>
              )}
              <p>
                <a href={"speech-replay/KoreanLesson.html?ui=" + locale}>
                  {t("Review the Korean audio example and plan a follow-up", "한국어 합성 발화와 수업 계획 열기")}
                </a>
              </p>
              <div className="tags">
                <Tag>{t("Two-step instruction", "두 단계 지시")}</Tag>
                <Tag>{t("Location words", "위치 표현")}</Tag>
                <span>14:08–14:18 KST · {t("Verified 3/3 Corpus Profile", "3/3 대조 코퍼스 검증 연결됨")}</span>
              </div>
            </section>
            <div className="cols">
              <section className="panel">
                <div className="between">
                  <h2>{t("Recorded responses", "기록된 반응")}</h2>
                  <Tag warm={!confirmed}>{confirmed ? t("Reviewed", "확인됨") : t("Awaiting review", "검토 대기")}</Tag>
                </div>
                {eventsNav}
                <div className="record">
                  <div className="between">
                    <span className="eyebrow">
                      {elapsed} ·{" "}
                      {review.marks.some((m) => m.at === at && m.kind === "response")
                        ? t("Revised observation", "수정한 관찰")
                        : t("Original observation", "관찰 원문")}
                    </span>
                    <button className="link" onClick={() => edit("response")}>
                      {t("Edit response", "반응 수정")}
                    </button>
                  </div>
                  <p lang={review.marks.some((m) => m.at === at && m.kind === "response") ? undefined : locale}>
                    {original(at, locale, review)}
                  </p>
                  {review.marks.some((m) => m.at === at && m.kind === "response") && (
                    <small>
                      {t("First recorded wording", "최초 원문")} · {event.text[locale]}
                    </small>
                  )}
                  {currentNotes.map((n) => (
                    <p className="noteline" key={n.revision}>
                      {n.text}
                    </p>
                  ))}
                  <button className="link" onClick={() => edit("context")}>
                    ＋ {t("Add context at this time", "이 시각에 상황 남기기")}
                  </button>
                </div>
                <h3>{t("Watch estimate at this time", "같은 시각의 워치 추정")}</h3>
                {chartKey}
                <SignalChart
                  series={data.learningSeries}
                  locale={locale}
                  markers={[at]}
                  onSelect={(v) => go("learning", nearest(v))}
                  height={135}
                />
              </section>
              <section className="panel bundle">
                <div className="eyebrow">
                  <LinkSimple size={16} />
                  {t("Selected evidence", "선택한 근거")} · {elapsed}
                </div>
                <h2>{t("Observation card", "관찰 카드")}</h2>
                <p className="muted">
                  {t("Collect the response and signal for the selected time.", "선택한 시각의 반응과 신호를 함께 묶습니다.")}
                </p>
                {ready ? (
                  <div className="fact">
                    <Tag>{t("Compiled from records", "기록에서 정리")}</Tag>
                    <h3>
                      {elapsed} · {t("Same time", "같은 시각")}
                    </h3>
                    <p>{original(at, locale, review)}</p>
                    <p>
                      {t("Watch estimate", "워치 추정")} <strong>{sampleValue(watch?.estimate)}</strong> ·{" "}
                      {t("illustrative baseline units", "개인 기준 대비 예시 단위")}
                    </p>
                    {currentNotes.map((n) => (
                      <p className="noteline" key={n.revision}>
                        {n.text}
                      </p>
                    ))}
                  </div>
                ) : (
                  <div className="fact empty">
                    <Flag size={22} />
                    <p>
                      {bundle !== undefined
                        ? t(
                            "The record changed. Rebuild this card from the current evidence.",
                            "기록이 수정됐어요. 최신 기록으로 카드를 다시 묶어 주세요.",
                          )
                        : t(
                            "Review the response and estimate, then build a card.",
                            "반응 기록과 추정값을 확인한 뒤 카드를 만들 수 있어요.",
                          )}
                    </p>
                  </div>
                )}
                {ready ? (
                  <>
                    <button className="btn primary" disabled={local?.state === "working"} onClick={explain}>
                      <WaveSine size={17} />
                      {note?.state === "working"
                        ? t("Writing…", "설명 작성 중…")
                        : t("Explain on this device", "이 기기에서 설명하기")}
                    </button>
                    {note?.state === "done" && (
                      <div className="fact" data-source="on_device">
                        <Tag>{t("Generated on this device · English", "기기에서 생성 · 영어 원문")}</Tag>
                        <p lang="en">{note.text}</p>
                        <small>
                          {t("Evidence", "근거")} · {elapsed}
                        </small>
                      </div>
                    )}
                    {note?.state === "failed" && (
                      <p role="status" className="muted">
                        {t(
                          "Local explanation is unavailable. Check Chrome support and the installed English model. Your observation card is still available.",
                          "기기 설명을 만들지 못했습니다. 영어 모델 준비 상태와 Chrome 지원을 확인해 주세요. 관찰 카드는 계속 사용할 수 있습니다.",
                        )}
                      </p>
                    )}
                    <div>
                      <button className="link" onClick={() => setDialog("share")}>
                        {t("Preview scope for an expanded explanation", "확장 설명에 보낼 범위 보기")}{" "}
                        <span aria-hidden="true">↗</span>
                      </button>
                    </div>
                  </>
                ) : (
                  cta(t("Build evidence card", "이 시각의 근거 묶기"), () =>
                    setReview({
                      ...review,
                      evidence: { ...review.evidence, [at]: review.revision },
                    }),
                  )
                )}
                <p className="small">
                  <LockKey size={15} />
                  {t("Reviewed on this device · no transmission", "기기에서 정리 · 외부 전송 없음")}
                </p>
              </section>
            </div>
          </>
        )}

        {/* STEP 4: CLEAR REPORT & HISTORY (4-DOMAIN SPECIALIZED REPORT & CONTEXTUAL GEMINI CONSULTATION) */}
        {page === "history" &&
          (() => {
            const matchedLive =
              liveReport && liveReport.calibrationSignature === carryOver.calibrationSignature ? liveReport : null;
            const matchedConsult =
              consultResult && consultResult.calibrationSignature === carryOver.calibrationSignature ? consultResult : null;
            const currentPacket = matchedLive
              ? matchedLive.contextPacket
              : buildSanitizedContextPacket(hybrid, {
                  firestoreSync: firestoreSyncState,
                  remoteConfig: remoteConfigState,
                });
            const domainReports = matchedLive
              ? matchedLive.domainReports
              : buildDomainSpecializedReports(hybrid);
            const st5 = currentPacket.afternoonVerification.fiveStageCaseTrajectory;
            const genStatusText = matchedLive
              ? matchedLive.cloudSource === "in_cloud"
                ? t("Cloud Gemini Generated", "Cloud Gemini 생성 완료")
                : matchedLive.onDeviceSource === "on_device"
                  ? t("On-Device Nano Generated", "온디바이스 Nano 생성 완료")
                  : t("Offline Default Template", "오프라인 기본 템플릿")
              : "";
            const storageStatusText = matchedLive
              ? matchedLive.firestoreSync.status === "synced_cloud"
                ? t("Firestore Synced", "Firestore 동기화됨")
                : t("Saved Locally on Device", "기기 로컬 저장됨")
              : "";

            return (
              <>
                <section className="panel clear-report-hub" data-active-domain={hybridReportDomain} data-report-case={hybrid.activeCaseId}>
                  <div className="between">
                    <div>
                      <div className="eyebrow">
                        <Sparkle size={16} />
                        {t(
                          "STEP 4 OF 4 · STEP 1–3 SANITIZED CONTEXT → 4-DOMAIN HYBRID AI FINAL REPORT & GEMINI CONSULTATION",
                          "STEP 4 / 4 · Step 1~3 비식별 핵심 맥락 수집 → 4대 전문 분야별 최종 리포트 및 맥락 기반 제미나이 상담",
                        )}
                      </div>
                      <h2>
                        {t(
                          "De-identified Step 1–3 Context Pipeline: 4-Domain Final Reports & Follow-up Consultation",
                          "원시 신호·음성·메모는 기기 내부에서 차단하고 Step 1~3 핵심 맥락만 모아 생성한 4대 분야별 맞춤 리포트",
                        )}
                      </h2>
                    </div>
                  </div>

                  {/* Step 1-3 Collected De-identified Context Packet Summary Bar */}
                  <div className="step1to3-context-banner" data-context-case={currentPacket.caseProfileId}>
                    <div className="ctx-pillar">
                      <small>{t("Collected from Step 1 (Daily Monitor)", "Step 1 수집 맥락 (일상 모니터)")}</small>
                      <strong>
                        {t(
                          `CumStress ${activeCumStress.score0to100}→${activeCumStress.postTurnScore0to100}/100 (∫${activeCumStress.netAccumulatedZMin}z·min vs B₀, ΔT_cum ${activeCumStress.deltaThresholdCumZ.toFixed(2)}z) · EDA +3.70z (+3.1z/min)`,
                          `누적 스트레스 ${activeCumStress.score0to100}→${activeCumStress.postTurnScore0to100}/100 (기저 B₀ 적분 ∫${activeCumStress.netAccumulatedZMin}z·min, ΔT_cum ${activeCumStress.deltaThresholdCumZ.toFixed(2)}z) · 돌파 파생변수 EDA +3.70z`,
                        )}
                      </strong>
                    </div>
                    <div className="ctx-pillar">
                      <small>{t("Collected from Step 2 (Parent Calibration)", "Step 2 수집 맥락 (부모 보정·스냅샷)")}</small>
                      <strong>
                        {t(
                          `Slice 11:05:40 (+1.78z → +2.94z) · Sleep=${hybrid.modifiers.sleep === "under_6h" ? "<6h" : "8h"} · Adapter EDA T=+${carryOver.edaThreshold.toFixed(2)}z (w=${carryOver.edaWeight.toFixed(2)}x) · θ T=+${carryOver.thetaThreshold.toFixed(2)}z (w=${carryOver.thetaWeight.toFixed(2)}x)`,
                          `미검출 스냅샷 11:05:40 (+1.78z → +2.94z) · 수면=${hybrid.modifiers.sleep === "under_6h" ? "6시간 미만" : "8시간"} · 개인화 어댑터 EDA T=+${carryOver.edaThreshold.toFixed(2)}z (w=${carryOver.edaWeight.toFixed(2)}x) · 세타 T=+${carryOver.thetaThreshold.toFixed(2)}z (w=${carryOver.thetaWeight.toFixed(2)}x)`,
                        )}
                      </strong>
                    </div>
                    <div className="ctx-pillar">
                      <small>{t("Collected from Step 3 (Corpus & Staircase)", "Step 3 수집 맥락 (코퍼스·발달계단)")}</small>
                      <strong>
                        {t(
                          `Case ${hybrid.activeCaseId} (${activeCaseProfile.metadata.archetypeBadge[0]}) · ①+${st5.stage1PrePromptEdaZ}z / ③θ+${st5.stage3SilenceThetaZ}z / ④β/α+${st5.stage4UtteranceBetaAlphaZ}z / ⑤+${st5.stage5ResidualEdaZ}z → Stair i+1`,
                          `케이스 ${hybrid.activeCaseId} (${activeCaseProfile.metadata.archetypeBadge[1]}) · ①+${st5.stage1PrePromptEdaZ}z / ③세타+${st5.stage3SilenceThetaZ}z / ④베타/알파+${st5.stage4UtteranceBetaAlphaZ}z / ⑤잔류+${st5.stage5ResidualEdaZ}z → Stair i+1`,
                        )}
                      </strong>
                    </div>
                  </div>

                  {/* Phase 4 Live Hybrid AI Execution & App Check Diagnostic Panel */}
                  <div
                    className="hybrid-exec-bar"
                    data-ondevice-source={matchedLive?.onDeviceSource ?? "ready"}
                    data-cloud-source={matchedLive?.cloudSource ?? "ready"}
                    data-appcheck-status={appCheckDiag.status}
                  >
                    <div className="hybrid-exec-info">
                      <strong>
                        {t(
                          "Hybrid AI Report Pipeline (On-Device Privacy Gate → Cloud AI Report) + App Check & Firestore",
                          "하이브리드 AI 리포트 파이프라인 (온디바이스 보호 게이트 → 클라우드 AI 리포트) + App Check 토큰 진단 & Firestore",
                        )}
                      </strong>
                      <span>
                        {matchedLive
                          ? t(
                              `Updated at ${matchedLive.generatedAt} · Stage 1: ${matchedLive.stage1SdkModeLabel[0]} · Stage 2: ${matchedLive.stage2SdkModeLabel[0]} → ${matchedLive.routedArchetypeLabel[0]}`,
                              `${matchedLive.generatedAt} 갱신 완료 · 1차: ${matchedLive.stage1SdkModeLabel[1]} · 2차: ${matchedLive.stage2SdkModeLabel[1]} → ${matchedLive.routedArchetypeLabel[1]}`,
                            )
                          : t(
                              `Active Context: Case ${hybrid.activeCaseId} · ${appCheckDiag.badgeLabel[0]} · ${firestoreSyncState.badgeLabel[0]}`,
                              `현재 연결 맥락: 케이스 ${hybrid.activeCaseId} · ${appCheckDiag.badgeLabel[1]} · ${firestoreSyncState.badgeLabel[1]}`,
                            )}
                      </span>
                      <small className="gate-verdict">
                        {matchedLive ? matchedLive.onDeviceGateNote[en ? 0 : 1] : appCheckDiag.detailNote[en ? 0 : 1]}
                      </small>
                    </div>
                    <div className="hybrid-exec-actions">
                      <span
                        className={
                          "report-exec-status-pill " +
                          (liveRunning ? "state-generating" : matchedLive ? "state-completed" : "state-preset")
                        }
                        data-report-exec-state={liveRunning ? "generating" : matchedLive ? "completed_saved" : "preset_preview"}
                      >
                        {liveRunning
                          ? t("⟳ Generating Live Report…", "⟳ 실시간 생성 중...")
                          : matchedLive
                            ? `✓ ${genStatusText} · ${storageStatusText}`
                            : t("● Preset Report Preview", "● 예시 리포트 표시 중")}
                      </span>
                      <button type="button" className="btn soft" onClick={handleVerifyAppCheck}>
                        <ShieldCheck size={16} />
                        {t("Check App Check Token", "App Check 토큰 점검")}
                      </button>
                      <button
                        type="button"
                        className="btn primary"
                        disabled={liveRunning}
                        onClick={executeHybridRefresh}
                      >
                        <Sparkle size={17} />
                        {liveRunning
                          ? t("Running Hybrid AI Pipeline…", "하이브리드 AI 라우팅 실행 중…")
                          : t("Refresh Hybrid AI Live Report", "하이브리드 AI 실시간 리포트 갱신")}
                      </button>
                    </div>
                  </div>

                  {/* 4 Domain-Specific Final Report Tabs */}
                  <div
                    className="domain-report-tabs"
                    role="tablist"
                    aria-label={t("4 Domain-Specific Final Reports", "4대 전문 분야별 맞춤 최종 리포트")}
                  >
                    {(
                      [
                        ["behavioral_coach", domainReports.behavioralCoach.tabTitle],
                        ["slp_teacher", domainReports.slpTeacher.tabTitle],
                        ["parent_home", domainReports.parentHome.tabTitle],
                        ["clinical_researcher", domainReports.clinicalResearcher.tabTitle],
                      ] as [ReportDomainId, [string, string]][]
                    ).map(([domId, titles]) => (
                      <button
                        key={domId}
                        type="button"
                        aria-pressed={hybridReportDomain === domId}
                        className={"domain-tab-btn" + (hybridReportDomain === domId ? " active" : "")}
                        data-domain-tab={domId}
                        onClick={() => setHybridReportDomain(domId)}
                      >
                        {titles[en ? 0 : 1]}
                      </button>
                    ))}
                  </div>

                  {/* TAB 1: BEHAVIORAL COACHING CENTER (Action-First Layout) */}
                  {hybridReportDomain === "behavioral_coach" && (
                    <div className="report-grid" data-domain-panel="behavioral_coach">
                      <div className="action-first-script-box">
                        <span className="eyebrow">
                          {t(
                            "ACTION-FIRST · IMMEDIATE FIELD COACHING PROTOCOL (CASE " + hybrid.activeCaseId + ")",
                            "현장 즉시 실행 코칭 스크립트 · 행동발달 코칭 센터 즉각 대응 가이드 (케이스 " + hybrid.activeCaseId + ")",
                          )}
                        </span>
                        <h3>
                          {t(
                            `Immediate De-escalation Guide: ① Stop verbal cleanup countdown when EDA crosses +${carryOver.edaThreshold.toFixed(2)}z → ② Offer 2-item visual choice card → ③ Resume after 90s quiet recovery`,
                            `즉시 실행 코칭 가이드: ① EDA가 보정 임계선(+${carryOver.edaThreshold.toFixed(2)}z) 돌파 시 구두 재촉 즉시 중단 → ② 2지선다 시각 정리 카드 제시 → ③ 90초 저자극 호흡 후 다음 활동 진입`,
                          )}
                        </h3>
                        <p>{domainReports.behavioralCoach.arousalCoachingStrategy[en ? 0 : 1]}</p>
                      </div>
                      <div className="report-card highlight">
                        <span className="eyebrow">{domainReports.behavioralCoach.kicker[en ? 0 : 1]}</span>
                        <h3>{domainReports.behavioralCoach.headline[en ? 0 : 1]}</h3>
                        <p className="live-callout">
                          <strong>{t("4-Behavior Differential Evidence:", "4대 행동 분별 핵심 근거:")}</strong>{" "}
                          {domainReports.behavioralCoach.differentialAnalysis[en ? 0 : 1]}
                        </p>
                        <p>
                          <strong>{t("Arousal De-escalation Coaching Strategy:", "누적 스트레스 각성 완화 코칭 전략:")}</strong>{" "}
                          {domainReports.behavioralCoach.arousalCoachingStrategy[en ? 0 : 1]}
                        </p>
                      </div>
                      <div className="report-card">
                        <span className="eyebrow">
                          {t("BEHAVIORAL COACH FIELD PROTOCOL CHECKLIST", "행동발달 코칭 센터 현장 실행 체크리스트")}
                        </span>
                        <h3>
                          {t(
                            `Action Protocol for Case ${hybrid.activeCaseId} (EDA T = +${carryOver.edaThreshold.toFixed(2)} z)`,
                            `케이스 ${hybrid.activeCaseId} 맞춤 코칭 프로토콜 (보정 임계선 T = +${carryOver.edaThreshold.toFixed(2)} z)`,
                          )}
                        </h3>
                        <ul className="report-action-list">
                          {domainReports.behavioralCoach.actionChecklist.map((item, idx) => (
                            <li key={idx}>{item[en ? 0 : 1]}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}

                  {/* TAB 2: SLP & CLASSROOM TEACHER (Action-First Layout) */}
                  {hybridReportDomain === "slp_teacher" && (
                    <div className="report-grid" data-domain-panel="slp_teacher">
                      <div className="action-first-script-box">
                        <span className="eyebrow">
                          {t(
                            "ACTION-FIRST · TOMORROW’S IMMEDIATE CLASSROOM SCRIPT (STAIR i+1 · CASE " + hybrid.activeCaseId + ")",
                            "현장 즉시 실행 스크립트 · 내일 수업 발화 가이드 (발달 계단 Stair i+1 · 케이스 " + hybrid.activeCaseId + ")",
                          )}
                        </span>
                        <h3>
                          {t(
                            `Tomorrow’s Lesson Script: ① Show [Box] card & prompt "Put the red block in the box" → ② Confirm 5s calm recovery (EDA < +${carryOver.edaThreshold.toFixed(2)}z) → ③ Show [Shelf] card & prompt "Put the blue block on the shelf"`,
                            `내일 수업 발화 가이드: ① [상자] 카드 제시 후 '빨간 블록 상자에 넣자' → ② 5초간 긴장 회복(EDA < +${carryOver.edaThreshold.toFixed(2)}z) 확인 → ③ [선반] 카드 제시 후 '파란 블록 선반에 놓자'`,
                          )}
                        </h3>
                        <p>{domainReports.slpTeacher.stairNextStepGuide[en ? 0 : 1]}</p>
                      </div>
                      <div className="report-card highlight">
                        <span className="eyebrow">{domainReports.slpTeacher.kicker[en ? 0 : 1]}</span>
                        <h3>{domainReports.slpTeacher.headline[en ? 0 : 1]}</h3>
                        <p className="live-callout">
                          <strong>{t("Refusal Exclusion Proof (Morning T_i Lens):", "수업 거부 배제 생체 근거 (오전 보정 임계선 대조):")}</strong>{" "}
                          {domainReports.slpTeacher.refusalExclusionProof[en ? 0 : 1]}
                        </p>
                        <p>
                          <strong>{t("5-Stage Linguistic & Phonological Bottleneck:", "5단계 구문·어휘·조음 병목 분석:")}</strong>{" "}
                          {domainReports.slpTeacher.bottleneckBreakdown[en ? 0 : 1]}
                        </p>
                      </div>
                      <div className="report-card">
                        <span className="eyebrow">
                          {t("TOMORROW’S ACTIONABLE STEPPING STONE (STAIR i+1)", "내일 수업에 바로 적용하는 발달 계단(Stair i+1) 수업 가이드")}
                        </span>
                        <h3>
                          {t(
                            "Separate 2-Step Syntax Scaffolding from Coda Articulation Drills",
                            "2단계 지시 분절 카드(구문 디딤돌)와 받침·유음 조음 놀이를 분리해 멜트다운 전이를 예방하세요",
                          )}
                        </h3>
                        <p className="live-callout">
                          <strong>{t("Stair i+1 Prescription:", "발달 계단 Stair i+1 처방:")}</strong>{" "}
                          {domainReports.slpTeacher.stairNextStepGuide[en ? 0 : 1]}
                        </p>
                        <ul className="report-action-list">
                          {domainReports.slpTeacher.actionChecklist.map((item, idx) => (
                            <li key={idx}>{item[en ? 0 : 1]}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}

                  {/* TAB 3: HOME & PARENT GUIDE (Action-First Layout) */}
                  {hybridReportDomain === "parent_home" && (
                    <div className="report-grid" data-domain-panel="parent_home">
                      <div className="action-first-script-box">
                        <span className="eyebrow">
                          {t(
                            "ACTION-FIRST · TONIGHT’S HOME CO-REGULATION & TOMORROW MORNING CHECK (CASE " + hybrid.activeCaseId + ")",
                            "현장 즉시 실행 스크립트 · 오늘 저녁 가정 대응 및 내일 아침 등원 체크 가이드 (케이스 " + hybrid.activeCaseId + ")",
                          )}
                        </span>
                        <h3>
                          {t(
                            "Tonight’s Home Routine: ① Give 15m low-sensory buffer after arrival → ② Use 1-step visual cleanup cards at bedtime → ③ Log sleep (<6h vs 8h) tomorrow morning",
                            "오늘 저녁 가정 실행 가이드: ① 귀가 직후 15분간 질문·과제 없는 저자극 이완 제공 → ② 정리 시간엔 1단계 그림 카드로 안내 → ③ 내일 아침 수면 시간(<6h 여부) 1클릭 공유",
                          )}
                        </h3>
                        <p>{domainReports.parentHome.homeResponseGuide[en ? 0 : 1]}</p>
                      </div>
                      <div className="report-card highlight">
                        <span className="eyebrow">{domainReports.parentHome.kicker[en ? 0 : 1]}</span>
                        <h3>{domainReports.parentHome.headline[en ? 0 : 1]}</h3>
                        <p className="live-callout">
                          <strong>{t("Today’s Sleep & Transition Condition Impact:", "당일 수면·전환 컨디션이 오후 수업에 미친 영향:")}</strong>{" "}
                          {domainReports.parentHome.sleepAndConditionImpact[en ? 0 : 1]}
                        </p>
                        <p>
                          <strong>{t("Evening Home Co-Regulation Guide:", "오늘 저녁 가정 내 대응 가이드:")}</strong>{" "}
                          {domainReports.parentHome.homeResponseGuide[en ? 0 : 1]}
                        </p>
                      </div>
                      <div className="report-card">
                        <span className="eyebrow">
                          {t("TOMORROW MORNING PARENT LABELING CHECKPOINTS", "내일 아침 등원 전 부모 라벨링 체크포인트 (Step 1→2 선순환)")}
                        </span>
                        <h3>
                          {t(
                            "3 Quick Morning Checks That Calibrate Tomorrow’s Classroom Lens",
                            "내일 오전 교실 임계선(T_i)을 정교화하는 3가지 가정 체크포인트",
                          )}
                        </h3>
                        <ul className="report-action-list">
                          {domainReports.parentHome.tomorrowLabelingChecklist.map((item, idx) => (
                            <li key={idx}>{item[en ? 0 : 1]}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}

                  {/* TAB 4: CLINICAL & PHENOTYPE RESEARCH (Action-First Layout) */}
                  {hybridReportDomain === "clinical_researcher" && (
                    <div className="report-grid" data-domain-panel="clinical_researcher">
                      <div className="action-first-script-box">
                        <span className="eyebrow">
                          {t(
                            "ACTION-FIRST · PHENOTYPE ROUTING & ADAPTER DEPLOYMENT VERDICT (CASE " + hybrid.activeCaseId + ")",
                            "현장 즉시 실행 스크립트 · 표현형 서브모델 라우팅 및 개인 어댑터 배포 판정 (케이스 " + hybrid.activeCaseId + ")",
                          )}
                        </span>
                        <h3>
                          {t(
                            `Deployment Action: ① Route Case ${hybrid.activeCaseId} to ${carryOver.activeSubmodel.codeLabel[0]} (+ Phenotype-D) → ② Lock EDA T=+${carryOver.edaThreshold.toFixed(2)}z (w=${carryOver.edaWeight.toFixed(2)}x) → ③ Hold H10 RMSSD as Context-Only (E01/E05)`,
                            `연구·모델 즉시 적용: ① 케이스 ${hybrid.activeCaseId}를 ${carryOver.activeSubmodel.codeLabel[1]}(+ 후보 표현형-D)로 라우팅 → ② EDA 임계선 T=+${carryOver.edaThreshold.toFixed(2)}z(w=${carryOver.edaWeight.toFixed(2)}x) 적용 → ③ H10 RMSSD는 맥락 전용(E01/E05) 고정`,
                          )}
                        </h3>
                        <p>{domainReports.clinicalResearcher.adapterDeviationReceipt[en ? 0 : 1]}</p>
                      </div>
                      <div className="report-card">
                        <span className="eyebrow">{domainReports.clinicalResearcher.kicker[en ? 0 : 1]}</span>
                        <h3>{domainReports.clinicalResearcher.headline[en ? 0 : 1]}</h3>
                        <p className="live-callout">
                          <strong>{t("Multi-Paper Causal Synthesis (E01–E05):", "다중 논문(E01–E05) 인과 합성:")}</strong>{" "}
                          {domainReports.clinicalResearcher.multiPaperCausalSynthesis[en ? 0 : 1]}
                        </p>
                        <p>
                          <strong>{t("Population Base vs Personalized Adapter Deviation:", "표준 집단 모델 대비 개인화 어댑터 편차 영수증:")}</strong>{" "}
                          {domainReports.clinicalResearcher.adapterDeviationReceipt[en ? 0 : 1]}
                        </p>
                        <div className="candidate-phenotype-box">
                          <span className="eyebrow">
                            {t("COHORT EXPANSION · CANDIDATE PHENOTYPE-D DISCOVERY", "표본·검증 라벨 축적에 따른 신규 후보 표현형 확장 근거 (Candidate Phenotype-D)")}
                          </span>
                          <h4>
                            {matchedLive
                              ? matchedLive.candidatePhenotypeD.title[en ? 0 : 1]
                              : t(
                                  "Candidate Phenotype-D · Dual Syntax Working-Memory + Coda Motor Accumulation (91% Cluster Separation)",
                                  "신규 후보 표현형 Phenotype-D · 2절 구문 작업기억 + 어말 받침 조음 이중 부하 누적형 (군집 분리도 91%)",
                                )}
                          </h4>
                          <p>
                            {matchedLive
                              ? matchedLive.candidatePhenotypeD.rationale[en ? 0 : 1]
                              : t(
                                  "As 3/3 verified trials accumulate across children with <6h sleep, a distinct cluster separates from pure Phenotype-A (transition surge) and pure Phenotype-B (syntax only): Phase ② 2-clause working memory (+2.10 z Theta) compounds with Phase ③ word-final coda /lf/ motor effort (+1.55 z EDA), delaying Phase ④ recovery (+2.40 z).",
                                  "수면 부족(<6시간) 조건과 3/3 대조 검증 라벨이 축적됨에 따라, 기존 서브모델 A(단순 전환 과부하)나 서브모델 B(단순 구문 부하)와 구별되는 신규 하위 군집(Phenotype-D)이 분리됩니다. [② 2절 구문 작업기억 부하(세타 +2.10 z)]와 [③ 어말 받침 조음 운동 긴장(EDA +1.55 z)]이 겹칠 때 발화 직후(④) 잔류 부하(+2.40 z)가 회복되지 않고 누적되는 특화 유형입니다.",
                                )}
                          </p>
                          <small className="mono-note">
                            {matchedLive
                              ? matchedLive.candidatePhenotypeD.routingCriterion[en ? 0 : 1]
                              : t(
                                  `Routing Rule -> Sub-model D: Pre-prompt EDA < +${carryOver.edaThreshold.toFixed(2)} z AND Phase ② Frontal Theta >= +1.80 z AND Phase ③ Coda Beta/Alpha >= +1.70 z`,
                                  `서브모델 D 라우팅 규칙: 자극 전 기저 EDA < +${carryOver.edaThreshold.toFixed(2)} z & ② 전두 세타 >= +1.80 z & ③ 받침 조음 베타/알파비 >= +1.70 z`,
                                )}
                          </small>
                        </div>
                      </div>

                      <div className="report-card">
                        <span className="eyebrow">
                          {t("STEP 1–3 SANITIZED CONTEXT PACKET & SUBMODEL ROUTING", "Step 1~3 비식별 맥락 패킷(SanitizedContextPacket) 및 서브모델 라우팅")}
                        </span>
                        <h3>
                          {t(
                            "Sanitized Hybrid Vector Routed to " + carryOver.activeSubmodel.codeLabel[0] + " (+ Candidate Phenotype-D)",
                            "익명화 맥락 패킷 기반 최적 서브모델 라우팅: " + carryOver.activeSubmodel.codeLabel[1] + " (+ 후보 표현형-D)",
                          )}
                        </h3>
                        <pre className="json-vector-preview">{JSON.stringify(currentPacket, null, 2)}</pre>
                      </div>
                    </div>
                  )}

                  {/* Contextual Gemini Follow-up Consultation Panel (Injects Step 1-3 SanitizedContextPacket) */}
                  <div className="gemini-consult-panel" data-consult-domain={hybridReportDomain} data-consult-case={hybrid.activeCaseId}>
                    <div className="between">
                      <div>
                        <span className="eyebrow">
                          <Sparkle size={14} />
                          {t(
                            "CONTEXTUAL GEMINI FOLLOW-UP CONSULTATION · AUTO-INJECTED STEP 1–3 SANITIZED PACKET",
                            "맥락 기반 제미나이 심층 상담 (Follow-up Consultation) · Step 1~3 비식별 맥락 패킷 자동 주입",
                          )}
                        </span>
                        <h3>
                          {t(
                            `Ask Gemini Specialist (${
                              hybridReportDomain === "behavioral_coach"
                                ? "Behavioral Coach"
                                : hybridReportDomain === "slp_teacher"
                                  ? "SLP & Teacher"
                                  : hybridReportDomain === "parent_home"
                                    ? "Home & Parent"
                                    : "Clinical Researcher"
                            }) with Case ${hybrid.activeCaseId} Context`,
                            `케이스 ${hybrid.activeCaseId} 맥락 기반 제미나이 전문 상담 (${
                              hybridReportDomain === "behavioral_coach"
                                ? "행동발달 코칭"
                                : hybridReportDomain === "slp_teacher"
                                  ? "언어치료·교실 수업"
                                  : hybridReportDomain === "parent_home"
                                    ? "가정·부모 연계"
                                    : "발달·AI 연구"
                            })`,
                          )}
                        </h3>
                      </div>
                      <span className="lit-synthetic-badge">
                        <LockKey size={13} />
                        {t("PII & Free-Text Stripped · App Check Protected", "원시신호·자유메모 차단됨 · App Check 보호")}
                      </span>
                    </div>

                    <div className="consult-preset-row">
                      {(
                        [
                          [
                            "behavioral_coach",
                            t(
                              `Why is Case ${hybrid.activeCaseId} pre-meltdown overload rather than sensory seeking?`,
                              `케이스 ${hybrid.activeCaseId}가 감각추구가 아닌 멜트다운 전조 과부하인 근거와 완화 전략은?`,
                            ),
                          ],
                          [
                            "slp_teacher",
                            t(
                              `How should I apply Stair i+1 visual cards for Case ${hybrid.activeCaseId} tomorrow?`,
                              `내일 수업에서 케이스 ${hybrid.activeCaseId}에게 발달 계단 Stair i+1 시각 카드를 어떻게 적용하나요?`,
                            ),
                          ],
                          [
                            "parent_home",
                            t(
                              `How did sleep (<6h) affect Case ${hybrid.activeCaseId} today and what should I do at home?`,
                              `수면 부족과 전환 컨디션이 케이스 ${hybrid.activeCaseId}에 미친 영향과 오늘 저녁 가정 대응법은?`,
                            ),
                          ],
                          [
                            "clinical_researcher",
                            t(
                              `Summarize E01–E05 causal synthesis and adapter gain for Case ${hybrid.activeCaseId}.`,
                              `케이스 ${hybrid.activeCaseId}의 E01–E05 인과 합성과 개인화 어댑터 성능 향상 근거를 요약해 줘.`,
                            ),
                          ],
                        ] as [ReportDomainId, string][]
                      ).map(([domId, presetText]) => (
                        <button
                          key={domId}
                          type="button"
                          className={"case-pill-btn" + (hybridReportDomain === domId ? " active" : "")}
                          onClick={() => {
                            setHybridReportDomain(domId);
                            void handleRunConsultation(presetText);
                          }}
                        >
                          {presetText}
                        </button>
                      ))}
                    </div>

                    <form
                      className="consult-input-row"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleRunConsultation();
                      }}
                    >
                      <input
                        type="text"
                        className="consult-input"
                        value={consultQuestion}
                        onChange={(e) => setConsultQuestion(e.target.value)}
                        placeholder={t(
                          `Ask without entering real child names or PII (Case ${hybrid.activeCaseId} Step 1–3 context attached automatically)…`,
                          `아동 실명 등 개인식별정보를 제외하고 질문해 주세요 (케이스 ${hybrid.activeCaseId} Step 1~3 비식별 맥락 자동 주입)…`,
                        )}
                        aria-label={t("Gemini follow-up consultation question", "제미나이 맥락 상담 질문 입력")}
                      />
                      <button
                        type="submit"
                        className="btn primary"
                        disabled={consultBusy}
                        data-testid="gemini-consult-submit"
                      >
                        <Sparkle size={16} />
                        {consultBusy
                          ? t("Consulting Gemini…", "제미나이 맥락 상담 중…")
                          : t("Ask Gemini with Step 1–3 Context", "Step 1~3 맥락으로 제미나이 상담 요청")}
                      </button>
                    </form>

                    {matchedConsult && (
                      <div
                        className="gemini-consult-result"
                        data-consult-source={matchedConsult.source}
                        data-consult-case={matchedConsult.caseId}
                      >
                        <div className="between">
                          <strong>{matchedConsult.sourceBadge[en ? 0 : 1]}</strong>
                          <small>{matchedConsult.answeredAt}</small>
                        </div>
                        <small className="consult-ctx-receipt">
                          {matchedConsult.injectedContextSummary[en ? 0 : 1]}
                        </small>
                        <p className="consult-answer-text">{matchedConsult.answer[en ? 0 : 1]}</p>
                      </div>
                    )}
                  </div>
                </section>

                <SyntheticEvaluationBadgePanel locale={locale} />

            <section className="panel">
              <div className="between">
                <h2>{t("Moments and revisions", "장면과 기록 이력")}</h2>
                <label className="search">
                  {t("Search", "검색")}{" "}
                  <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
                </label>
              </div>
              {(() => {
                const records = [
                  ...replay.records
                    .map((record, index) => {
                      const configuration =
                        record.window.view === "watch"
                          ? t("Watch signals", "워치 신호")
                          : (["watch", "h10", "muse"] as const)
                              .map((family) => {
                                const { feature, lookback } = record.window.choices[family];
                                return describe(feature).name[en ? 0 : 1] + " " + lookback + " s";
                              })
                              .join(" / ");
                      return {
                        time: cursorTime(record.window.cursor),
                        label: t("Frozen signal review", "고정된 신호 검토") + " #" + (index + 1),
                        caption:
                          configuration +
                          " · " +
                          (record.followupSeen ? t("Follow-up viewed", "후속 관찰 열람함") : t("Follow-up unopened", "후속 관찰 미열람")),
                        key: "signal-" + index,
                        open: () => {
                          dispatchReplay({ type: "restore", index });
                          go("today");
                        },
                      };
                    })
                    .reverse(),
                  ...[...review.marks].reverse().map((n) => ({
                    time: noteTime(n.at),
                    caption: n.text,
                    label: n.kind === "response" ? t("Response edit", "반응 수정") : t("Context note", "상황 기록"),
                    key: "m" + n.revision,
                    open: () => setHistoryEntry({ at: n.at, revision: n.revision }),
                  })),
                  ...events.map((e) => ({
                    time: noteTime(e.at),
                    caption: e.text[locale],
                    label: t("Initial observation", "최초 장면 기록"),
                    key: e.id,
                    open: () => setHistoryEntry({ at: e.at, revision: null }),
                  })),
                ];
                const found = records.filter((r) =>
                  (r.caption + " " + r.label + " " + r.time).toLowerCase().includes(search.toLowerCase()),
                );
                return found.length ? (
                  found.map((r) => (
                    <button className="historyrow" key={r.key} onClick={r.open}>
                      <time>{r.time}</time>
                      <div>
                        <small>{r.label}</small>
                        <strong>{r.caption}</strong>
                      </div>
                      <ArrowUpRight size={19} />
                    </button>
                  ))
                ) : (
                  <p role="status" className="empty">
                    {t("No matching records.", "일치하는 기록이 없습니다.")}
                  </p>
                );
              })()}
              <p className="small">
                {t("Synthetic moments and changes saved in this tab.", "합성 장면과 이 탭에서 작성한 기록입니다.")}
              </p>
            </section>
          </>
        );
      })()}
      </main>
      {page === "history" && historyEntry && historyEvent && (
        <Dialog locale={locale} title={t("Saved observation", "저장된 관찰 기록")} onClose={() => setHistoryEntry(null)}>
          <div className="record">
            <span className="eyebrow">
              {clock(historyEntry.at)} KST ·{" "}
              {historyMark
                ? t("Revision ", "판본 ") +
                  historyMark.revision +
                  " · " +
                  (historyMark.kind === "response" ? t("Response edit", "반응 수정") : t("Context note", "상황 기록"))
                : t("Initial observation", "최초 장면 기록")}
            </span>
            <p lang={historyMark ? undefined : locale}>{historyMark?.text ?? historyEvent.text[locale]}</p>
          </div>
          <button type="button" className="btn soft" onClick={() => go("learning", historyEntry.at)}>
            {t("Open current record", "현재 기록 열기")}
            <ArrowRight size={18} />
          </button>
        </Dialog>
      )}
      {dialog && (
        <Dialog
          locale={locale}
          title={
            dialog === "share"
              ? t("Preview sharing scope", "공유 범위 미리보기")
              : dialog === "context"
                ? t("Add context", "상황 남기기")
                : t("Edit recorded response", "반응 원문 수정")
          }
          onClose={() => setDialog(null)}
        >
          <div className="between">
            <span className="eyebrow">
              {elapsed} KST · {t("Synthetic learning moment", "합성 학습 장면")}
            </span>
            <button className="link" onClick={() => setLocale(en ? "ko" : "en")}>
              {en ? "한국어" : "English"}
            </button>
          </div>
          {dialog === "share" ? (
            <>
              <p>
                {t(
                  "These are the fields proposed for an expanded explanation. Written notes and signal arrays stay on the device.",
                  "확장 설명을 요청할 때 공유할 항목의 설계 예시입니다. 작성한 원문과 신호 배열은 기기에 남습니다.",
                )}
              </p>
              <dl className="sendlist">
                {[
                  [t("Origin", "자료"), t("Synthetic", "합성 기록")],
                  [t("From scene start", "장면 시작 이후"), output.minuteFromSceneStart + t(" min", "분")],
                  [t("Watch estimate · illustrative units", "워치 추정 · 예시 단위"), sampleValue(output.watchEstimate)],
                  [t("Quality", "품질"), output.quality],
                  [t("Modality", "반응 방식"), output.recordedModality],
                  [t("Record revision", "기록 판본"), output.revision],
                ].map(([k, v]) => (
                  <div key={String(k)}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="small">
                <LockKey size={15} />
                {t("Design preview · sending is disconnected", "설계 미리보기 · 전송 기능 미연결")}
              </p>
              <button className="btn primary" onClick={() => setDialog(null)}>
                {t("Back to record", "돌아가기")}
              </button>
            </>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                save();
              }}
            >
              <label>
                {t("Describe what you observed.", "관찰한 내용만 적어 주세요.")}
                <textarea
                  autoFocus
                  maxLength={500}
                  required
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={t("Use fictional details only.", "합성 예시만 입력하세요.")}
                />
              </label>
              <div className="between">
                <small>{draft.length}/500</small>
                <button className="btn primary" type="submit" disabled={!draft.trim()}>
                  {t("Save in this tab", "이 탭에 저장")}
                </button>
              </div>
            </form>
          )}
        </Dialog>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
