import { useId, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { ArrowRight, CaretLeft, CaretRight, ChartLine, Clock, Plus, SlidersHorizontal, Stack, Watch } from "@phosphor-icons/react";
import {
  channels,
  cursorTime,
  deviceChannels,
  firstCursor,
  followupTime,
  freezeTime,
  instructionTime,
  readChannel,
  reviewLevel,
  timestamp,
  windowSeconds,
  type Channel,
  type Family,
  type Lookback,
} from "../data/monitor";
import { windowReadings, type ReplayAction, type ReplaySession } from "../data/replay-review";
import type { Locale } from "../data/types";
import { ResearchPanel } from "./ResearchPanel";
import { describe, formatFeature, researchValue, papers } from "../data/research";
import {
  buildCarryOverSummary,
  buildTileMatrix,
  COMPOSITE_LIBRARY,
  defaultVariableCalibration,
  evaluateBehaviorDifferentials,
  type HybridCalibrationState,
  type Polarity,
  type TileReading,
  type TileState,
} from "../data/hybrid-model";
import type { Page } from "../model";
import { Dialog } from "./Dialog";
import "../monitor.css";

type Reading = ReturnType<typeof readChannel>;
declare const HOSTED_REVIEW_AI: boolean;
type Translate = (en: string, ko: string) => string;

const FIXED_EXTENT = 4;
const signed = (value: number | null) => (value === null ? "—" : (value >= 0 ? "+" : "−") + Math.abs(value).toFixed(1));

function stateLabel(state: Reading["state"] | TileState, t: Translate, polarity?: Polarity) {
  if (state === "uncalibrated") return t("No z scale", "척도 없음");
  if (state === "gap") return t("Quality hold", "품질 보류");
  if (state === "context" || polarity === "context_only") return t("Context only · E01/E05", "맥락 참조 · E01/E05");
  if (state === "review") return t("Review", "검토");
  return t("Below +2 z", "검토선 미만");
}

function tileBadgeText(tile: TileReading, t: Translate) {
  if (tile.state === "uncalibrated") return t("No z scale", "척도 없음");
  if (tile.state === "gap") return t("Quality hold (<75%)", "품질 보류 (<75%)");
  if (tile.state === "context" || tile.polarity === "context_only") return t("◇ Context · E01/E05", "◇ 맥락 참조 · E01/E05");
  if (tile.state === "review") return t(`△ Exceeded T (+${tile.threshold.toFixed(2)}z)`, `△ 임계 돌파 (+${tile.threshold.toFixed(2)}z)`);
  return t(`○ Within T (+${tile.threshold.toFixed(2)}z)`, `○ 임계 이내 (+${tile.threshold.toFixed(2)}z)`);
}

function Trace({
  reading,
  extent,
  threshold,
  isContextOnly,
}: {
  reading: Reading;
  extent: number;
  threshold: number;
  isContextOnly: boolean;
}) {
  const id = useId().replace(/:/g, "");
  const x = (i: number) => 3 + (i / windowSeconds) * 294;
  const clamp = (v: number) => Math.max(-extent, Math.min(extent, v));
  const y = (value: number) => 35 - (clamp(value) / extent) * 30;
  let path = "";
  let start = true;
  const gaps: number[] = [];
  reading.points.forEach(({ z }, i) => {
    if (z === null) {
      start = true;
      if (reading.points[i].value === null) gaps.push(i);
      return;
    }
    path += (start ? "M" : "L") + x(i).toFixed(2) + " " + y(z).toFixed(2) + " ";
    start = false;
  });
  const limit = y(threshold);
  const popLimit = y(2.0);
  const isFlagged = !isContextOnly && (reading.state === "review" || (reading.z !== null && reading.z >= threshold));
  return (
    <svg className="wm-trace" viewBox="0 0 300 70" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <pattern id={id + "g"} width="5" height="5" patternUnits="userSpaceOnUse">
          <path d="M-1 4l5-5 M2 7l5-5" stroke="#59756d" strokeWidth=".8" />
        </pattern>
        <clipPath id={id + "a"}>
          <rect width="300" height={limit} />
        </clipPath>
      </defs>
      {[-2, -1, 0, 1, 2].map((v) => (
        <path key={v} className="wm-gridline" d={`M3 ${y((v * extent) / 2)} h294`} />
      ))}
      {[0, 15, 30, 45, 60].map((i) => (
        <path className="wm-gridline" key={i} d={`M${x(i)} 3v64`} />
      ))}
      <path className="wm-baseline" d={`M0 ${y(0)}h300`} />
      {/* Bold +2.0z Standard Population Cutoff Dashed Line */}
      <path className="wm-pop-limit" d={`M0 ${popLimit}h300`} />
      {/* Personalized Adapter Threshold Line (+1.60z / calibrated T) */}
      {!isContextOnly && <path className="wm-limit" d={`M0 ${limit}h300`} />}
      {gaps.map((i) => (
        <rect key={i} x={x(i) - 2.45} y="3" width="4.91" height="64" fill={`url(#${id}g)`} />
      ))}
      <path className={"wm-path" + (isContextOnly ? " wm-cyan-path" : "")} d={path} />
      {!isContextOnly && <path className="wm-path wm-amber" d={path} clipPath={`url(#${id}a)`} />}
      {reading.z !== null && (
        <ellipse
          cx={x(60)}
          cy={y(reading.z)}
          rx="2.8"
          ry="2.8"
          fill={isContextOnly ? "#7fd4f5" : isFlagged ? "#ffc670" : "#8bf0cf"}
        />
      )}
    </svg>
  );
}

export function WearableMonitor({
  locale,
  headingRef,
  session,
  dispatch,
  hybrid,
  setHybrid,
  onGoStep,
}: {
  locale: Locale;
  headingRef: RefObject<HTMLHeadingElement | null>;
  session: ReplaySession;
  dispatch: Dispatch<ReplayAction>;
  hybrid: HybridCalibrationState;
  setHybrid: Dispatch<SetStateAction<HybridCalibrationState>>;
  onGoStep: (page: Page) => void;
}) {
  const { view, cursor } = session.window;
  const frozen = session.active === null ? undefined : session.records[session.active];
  const stage = !frozen ? "open" : session.expanded ? "revealed" : "frozen";
  const [detail, setDetail] = useState<Channel | "sources" | "research" | null>(null);
  const [researchFamily, setResearchFamily] = useState<"watch" | "h10" | "muse">("watch");
  const [inspectedTileId, setInspectedTileId] = useState<string>("watch:eda_slope");
  const li = locale === "en" ? 0 : 1;
  const t: Translate = (en, ko) => (li === 0 ? en : ko);

  const readings = windowReadings(session.window).map((reading, index) =>
    frozen ? { ...reading, ...frozen.signals[index] } : reading,
  );

  function plot(family: Family, key: string, window: Lookback) {
    dispatch({ type: "plot", family, choice: { feature: key, lookback: window } });
    setDetail(null);
  }

  const extent = FIXED_EXTENT;
  const shared = readings[0].points.filter((_, i) => readings.every((r) => r.points[i].value !== null)).length;
  const selected = detail && detail !== "sources" && detail !== "research" ? (readings.find((r) => r.id === detail) ?? null) : null;
  function move(next: number) {
    dispatch({ type: "move", cursor: next });
  }

  const available = readings.filter((r) => r.raw !== null).length;
  const flagged = readings.filter((r) => r.state === "review").map((r) => r.definition.name[li]);
  const held = readings.filter((r) => r.state === "gap" || r.state === "uncalibrated").map((r) => r.definition.name[li]);
  const reviewSummary = held.length
    ? t("Hold the joint review", "종합 판단 보류") + " · " + held.join(", ")
    : flagged.length
      ? t("Check the setting", "주변 상황 확인") + " · " + flagged.join(", ")
      : t("No channel reached the demo review line.", "데모 검토선에 도달한 채널이 없습니다.");

  const cutoffTime = freezeTime + cursor * 1000;
  const afterInstruction = cutoffTime >= instructionTime;
  const secondsToFollowup = (followupTime - cutoffTime) / 1000;
  const zLabel = view === "watch" ? t("Display z", "표시용 z") : t("Baseline z", "기준 대비 z");

  const tiles = buildTileMatrix(cursor, hybrid);
  const inspectedTile = tiles.find((tile) => tile.id === inspectedTileId) ?? tiles[0];
  const behaviorDiffs = evaluateBehaviorDifferentials(cursor, hybrid);
  const carryOver = buildCarryOverSummary(hybrid, locale);

  function handleTileClick(tile: TileReading) {
    setInspectedTileId(tile.id);
    if (tile.family !== "composite") {
      dispatch({ type: "plot", family: tile.family, choice: { feature: tile.feature, lookback: tile.lookback } });
    }
  }

  function cycleAddComposite() {
    const nextComp = COMPOSITE_LIBRARY.find((c) => !hybrid.customTiles.includes(c.id));
    if (nextComp) {
      setHybrid((prev) => ({ ...prev, customTiles: [...prev.customTiles, nextComp.id] }));
      setInspectedTileId(nextComp.id);
    } else {
      setHybrid((prev) => ({ ...prev, customTiles: [COMPOSITE_LIBRARY[0].id] }));
      setInspectedTileId(COMPOSITE_LIBRARY[0].id);
    }
  }

  return (
    <section className="wm" aria-label={t("Wearable replay", "웨어러블 리플레이")}>
      <div className="wm-heading">
        <div>
          <h1 ref={headingRef} tabIndex={-1}>
            {t("Wearable signal monitor", "웨어러블 신호 모니터")}
          </h1>
          <span>
            {t(
              "1. Daily Monitor · Morning Transition · 11:05:55 KST",
              "1. 일상 관찰 · 오전 일상 전환 · 11:05:55 KST",
            )}
          </span>
        </div>
        <div className="wm-step-switcher" role="navigation" aria-label={t("Daily 4-step pipeline", "하루 일과 4단계 바로가기")}>
          <button
            type="button"
            className="wm-step-pill active"
            aria-current="step"
            aria-label={t("Step bar: 1. Daily Monitor", "상단 스텝 바: 1. 일상 관찰")}
            onClick={() => onGoStep("today")}
          >
            {t("1. Daily Monitor", "1. 일상 관찰")}
          </button>
          <button
            type="button"
            className="wm-step-pill"
            aria-label={t("Step bar: 2. Calibrate Adapter", "상단 스텝 바: 2. 임계치 보정")}
            onClick={() => onGoStep("personalization")}
          >
            {t("2. Calibrate Adapter", "2. 임계치 보정")}
          </button>
          <button
            type="button"
            className="wm-step-pill"
            aria-label={t("Step bar: 3. Speech & Staircase", "상단 스텝 바: 3. 수업·발달계단")}
            onClick={() => onGoStep("learning")}
          >
            {t("3. Speech & Staircase", "3. 수업·발달계단")}
          </button>
          <button
            type="button"
            className="wm-step-pill"
            aria-label={t("Step bar: 4. Hybrid AI Reports", "상단 스텝 바: 4. 분야별 AI 리포트")}
            onClick={() => onGoStep("history")}
          >
            {t("4. Hybrid AI Reports", "4. 분야별 AI 리포트")}
          </button>
        </div>
        <div className="wm-heading-meta">
          <button
            type="button"
            className="wm-cal-pill"
            onClick={() => onGoStep("personalization")}
            title={t("Open Step 2 Calibration", "Step 2 임계치 보정 열기")}
          >
            <SlidersHorizontal size={14} />
            <span>{carryOver.headline}</span>
          </button>
          <strong>
            {t("Paused at", "선택 시각")} <time>{cursorTime(cursor)}</time>
          </strong>
        </div>
      </div>

      <div className="wm-toolbar">
        <div className="wm-switch" role="group" aria-label={t("Signal selection", "신호 조합")}>
          <button
            type="button"
            aria-pressed={view === "devices"}
            onClick={() => dispatch({ type: "switch", view: "devices" })}
          >
            <Stack size={16} />
            {t("Three devices", "세 기기")}
          </button>
          <button type="button" aria-pressed={view === "watch"} onClick={() => dispatch({ type: "switch", view: "watch" })}>
            <Watch size={16} />
            {t("Watch signals", "워치 신호")}
          </button>
        </div>

        <div className="wm-matrix-controls">
          <div className="wm-pill-group" role="group" aria-label={t("Matrix scope", "매트릭스 범위")}>
            <button
              type="button"
              aria-pressed={hybrid.matrixScope === "core12"}
              onClick={() => setHybrid((p) => ({ ...p, matrixScope: "core12" }))}
            >
              {t("Core 12 Tiles", "핵심 12 타일")}
            </button>
            <button
              type="button"
              aria-pressed={hybrid.matrixScope === "all34"}
              onClick={() => setHybrid((p) => ({ ...p, matrixScope: "all34" }))}
            >
              {t("All 34 Grid", "전체 34 격자")}
            </button>
          </div>
          <div className="wm-pill-group" role="group" aria-label={t("Window lookback", "계산 구간")}>
            {([30, 60, 180] as Lookback[]).map((win) => (
              <button
                key={win}
                type="button"
                aria-pressed={hybrid.matrixLookback === win}
                onClick={() => setHybrid((p) => ({ ...p, matrixLookback: win }))}
              >
                {win}s
              </button>
            ))}
          </div>
          <button type="button" className="wm-add-tile" onClick={cycleAddComposite}>
            <Plus size={14} />
            {t(
              `Composite Tile (${hybrid.customTiles.length}/${COMPOSITE_LIBRARY.length})`,
              `복합 파생변수 (${hybrid.customTiles.length}/${COMPOSITE_LIBRARY.length})`,
            )}
          </button>
        </div>

        <div className="wm-modal-triggers">
          <button type="button" className="wm-sources" onClick={() => setDetail("sources")}>
            <ChartLine size={16} />
            {t("All channels", "전체 채널")}
          </button>
          <button type="button" className="wm-sources" onClick={() => setDetail("research")}>
            {t("Research variables", "논문 파생변수")}
          </button>
        </div>
      </div>

      {/* Requirement A: Derived Variable Square Tile Matrix */}
      <div className="wm-matrix-wrap" aria-label={t("Derived variable tile matrix", "파생변수 사각형 타일 매트릭스")}>
        <div className="wm-matrix-header">
          <div>
            <strong>
              {t(
                `Derived Variable Square Tile Matrix (${tiles.length} active · ${hybrid.matrixLookback}s window)`,
                `파생변수 사각형 타일 매트릭스 (${tiles.length}개 활성 · ${hybrid.matrixLookback}초 구간)`,
              )}
            </strong>
            <span>
              {t(
                "Top: Baseline deviation (z) vs Calibrated Threshold (T) · Bottom: Rate of change (z/min) & native value · Click any tile to plot & inspect causal chain",
                "상단: 개인 기준 편차(z) 및 보정 임계치(T) · 하단: 변화율(z/min) 및 원시값 · 타일 클릭 시 파형 동기화 및 논문 인과 근거 표시",
              )}
            </span>
          </div>
          <div className="wm-mode-switch">
            <button
              type="button"
              aria-pressed={hybrid.mode === "calibrated"}
              onClick={() => setHybrid((p) => ({ ...p, mode: "calibrated" }))}
            >
              {t("Parent-Calibrated T_i / w_i", "부모 보정 임계치 T_i / w_i")}
            </button>
            <button
              type="button"
              aria-pressed={hybrid.mode === "population"}
              onClick={() => setHybrid((p) => ({ ...p, mode: "population" }))}
            >
              {t("Population (+2.0z)", "표준 모델 (+2.0z)")}
            </button>
          </div>
        </div>

        <div className={"wm-tile-grid" + (hybrid.matrixScope === "all34" ? " wm-tile-grid-dense" : "")}>
          {tiles.map((tile) => {
            const isSelected = tile.id === inspectedTile.id;
            const slopeArrow = tile.slope === null ? "" : tile.slope > 0.15 ? "▲ " : tile.slope < -0.15 ? "▼ " : "→ ";
            return (
              <button
                type="button"
                key={tile.id}
                onClick={() => handleTileClick(tile)}
                className={`wm-tile wm-tile-${tile.state}${isSelected ? " wm-tile-selected" : ""}${tile.isComposite ? " wm-tile-composite" : ""}`}
                aria-pressed={isSelected}
              >
                <div className="wm-tile-top">
                  <span className="wm-tile-device">
                    {tile.deviceLabel === "Multi-Sensor Composite"
                      ? t("Multi-Sensor Composite", "다중센서 복합변수")
                      : tile.deviceLabel}
                  </span>
                  <span className="wm-tile-meta">
                    <em>w={tile.weight.toFixed(2)}</em> · {tile.usable}/61
                  </span>
                </div>
                <div className="wm-tile-title">
                  <strong>{tile.name[li]}</strong>
                  <small>
                    {tile.paperIds.length ? tile.paperIds.join("/") : t("ENG", "공학")} · {tile.lookback}s
                  </small>
                </div>
                {/* Upper Box: Change Index (Deviation z) */}
                <div className="wm-tile-zbox">
                  <span className="wm-tile-zval">{signed(tile.z)} z</span>
                  <span className="wm-tile-thresh">
                    {tile.polarity === "context_only"
                      ? t("Context Ref", "맥락 참조")
                      : `T: +${tile.threshold.toFixed(2)}z`}
                  </span>
                </div>
                {/* Lower Box: Rate of Change (Slope z/min) & Native Value */}
                <div className="wm-tile-slopebox">
                  <span className="wm-tile-slopeval">
                    {slopeArrow}
                    {signed(tile.slope)} z/min
                  </span>
                  <span className="wm-tile-rawval">
                    {formatFeature(tile.raw)} {tile.unit}
                  </span>
                </div>
                <div className="wm-tile-status">{tileBadgeText(tile, t)}</div>
              </button>
            );
          })}
        </div>

        {/* Selected Tile Paper-to-Causal Strip (Compact 1-Line Summary + Collapsible Details) */}
        {inspectedTile && (
          <div className="wm-causal-strip">
            <div className="wm-causal-summary-row">
              <div className="wm-causal-badge">
                <strong>
                  {inspectedTile.deviceLabel === "Multi-Sensor Composite"
                    ? t("Multi-Sensor Composite", "다중센서 복합변수")
                    : inspectedTile.deviceLabel}{" "}
                  · {inspectedTile.name[li]} ({inspectedTile.lookback}s)
                </strong>
                <span>
                  [{inspectedTile.paperIds.length ? inspectedTile.paperIds.join(" / ") : t("Engineering", "공학적 측정")}] ·{" "}
                  {inspectedTile.relation[li]}
                </span>
              </div>
              <details className="wm-causal-details">
                <summary>{t("View Clinical Finding & Formula ▾", "임상 근거 및 산식 보기 ▾")}</summary>
                <div className="wm-causal-details-body">
                  <p className="wm-causal-chain">
                    <b>{t("Clinical Finding → Formula:", "논문 임상결과 → 산식:")}</b> {inspectedTile.clinicalFinding[li]}{" "}
                    <em>({inspectedTile.method[li]})</em>
                  </p>
                  <p className="wm-causal-role">
                    <b>{t("Causal Synthesis Role:", "다중논문 인과 결합 역할:")}</b> {inspectedTile.causalRole[li]}
                  </p>
                </div>
              </details>
            </div>
          </div>
        )}
      </div>

      {/* Synchronized 3-Device Trace (±4.0 z clamped) + Behavior Differential & Freeze Panel */}
      <div className="wm-layout">
        <div className="wm-instrument">
          {cursor >= -20 && cursor <= 0 && (
            <div className="wm-callout-110540" role="status" data-callout-active="true">
              <span className="callout-pulse" aria-hidden="true">⚡</span>
              <strong>
                {t(
                  "11:05:40–11:06:00 Auto-Callout: Missed by Standard Model (+1.78z < +2.00z dashed line) → Captured 20s Early by Personal Adapter (+2.94z ≥ +1.60z amber line)",
                  "11:05:40–11:06:00 자동 포착: 표준 모델(+2.0z 굵은 점선) 미탐 구간(+1.78z) → 개인 어댑터(+1.60z 황색 점선) 20초 조기 포착(+2.94z)",
                )}
              </strong>
            </div>
          )}
          <div className="wm-columns wm-row-grid" aria-hidden="true">
            <span>{t("Channel / current", "채널 / 현재값")}</span>
            <span>{t("Last 60 seconds (±4.0 z clamped)", "최근 60초 (±4.0 z 고정 축)")}</span>
            <span>{zLabel}</span>
            <span>{t("Slope (z/min)", "기울기 (z/min)")}</span>
            <span>{t("State", "상태")}</span>
          </div>
          {readings.map((r) => {
            const c = r.definition;
            const derived = researchValue(c.family, c.feature, c.lookback, cursor);
            const spec = describe(c.feature);
            const cal =
              hybrid.overrides[`${c.family}:${c.feature}`] ??
              defaultVariableCalibration(c.feature, hybrid.mode, hybrid.parentLabel, hybrid.modifiers);
            const isContextOnly = view === "devices" && cal.polarity === "context_only";
            const effectiveThreshold = view === "devices" ? cal.threshold : reviewLevel;
            const effectiveState: Reading["state"] | TileState =
              r.state === "gap" || r.state === "uncalibrated"
                ? r.state
                : isContextOnly
                  ? "context"
                  : r.z !== null && r.z >= effectiveThreshold
                    ? "review"
                    : "range";
            const stateText = stateLabel(effectiveState, t, isContextOnly ? "context_only" : cal.polarity);
            const researchChange =
              t("Research median", "연구 기준 중앙값") +
              " " +
              formatFeature(derived.center) +
              " bpm · " +
              formatFeature(derived.percent) +
              "%";
            const isClamped = r.z !== null && Math.abs(r.z) > extent;
            return (
              <button
                type="button"
                className={"wm-signal wm-row-grid wm-" + effectiveState}
                key={r.id}
                onClick={() => setDetail(r.id)}
                aria-label={
                  c.name[li] +
                  " · " +
                  c.device +
                  " · " +
                  (r.raw?.toFixed(c.digits) ?? "—") +
                  " " +
                  c.unit +
                  " · " +
                  zLabel +
                  " " +
                  signed(r.z) +
                  " · " +
                  (r.id === "heart" ? researchChange + " · " : "") +
                  stateText +
                  " · " +
                  t("Signal details", "신호 상세")
                }
              >
                <span className="wm-channel">
                  <span className="wm-channel-name">{c.name[li]}</span>
                  <span className="wm-value">
                    {r.raw === null ? "—" : r.raw.toFixed(c.digits)} <small>{c.unit}</small>
                  </span>
                  {view === "devices" && <span className="wm-source-name">{c.device}</span>}
                  <span className="wm-feature-preview">
                    {view === "devices" ? (
                      <>
                        {c.lookback} s · w={cal.weight.toFixed(2)} · {r.usable}/61
                        <span className="wm-relation"> · {spec.relation[li]}</span>
                      </>
                    ) : r.id === "heart" ? (
                      researchChange
                    ) : (
                      spec.name[li] + " " + formatFeature(derived.value) + " " + spec.unit
                    )}{" "}
                    <b>{spec.ids.join(" / ")}</b>
                  </span>
                </span>
                <span className="wm-plot">
                  <span className="wm-yaxis" aria-hidden="true">
                    {[2, 1, 0, -1, -2].map((v) => (
                      <span key={v}>{signed((v * extent) / 2)} z</span>
                    ))}
                  </span>
                  <span className="wm-linebox">
                    {!isContextOnly && effectiveState === "review" && (
                      <small
                        className="wm-cross"
                        style={{ top: `calc(${((35 - (effectiveThreshold / extent) * 30) / 70) * 100}% - 1.1em)` }}
                      >
                        +{effectiveThreshold.toFixed(1)} z
                      </small>
                    )}
                    {isClamped && (
                      <small className="wm-clamped-tag">
                        ▾ {t("Clamped", "클램프")} {signed(r.z)} z
                      </small>
                    )}
                    <Trace reading={r} extent={extent} threshold={effectiveThreshold} isContextOnly={isContextOnly} />
                  </span>
                </span>
                <span className="wm-stat wm-z">
                  <small>{view === "watch" ? t("Display", "표시용") : t("Deviation", "편차")}</small>
                  {signed(r.z)} <em>z</em>
                </span>
                <span className="wm-stat wm-slope">
                  <small>{t("Slope", "기울기")}</small>
                  {signed(r.slope)} <em>z/min</em>
                </span>
                <span className="wm-state">
                  <i aria-hidden="true" />
                  {stateText}
                </span>
              </button>
            );
          })}
          <div className="wm-axis wm-row-grid">
            <span />
            <div>
              <time>{cursorTime(cursor - 60)}</time>
              <time>{cursorTime(cursor - 30)}</time>
              <time>{cursorTime(cursor)}</time>
            </div>
          </div>
          <div className="wm-legend">
            <span className="wm-state">
              <i />
              {stateLabel("range", t)}
            </span>
            <span className="wm-review">
              <span className="wm-state">
                <i />
                {stateLabel("review", t)}
              </span>
            </span>
            <span className="wm-context">
              <span className="wm-state">
                <i />
                {t("◇ Context only · E01/E05", "◇ 맥락 참조 · E01/E05")}
              </span>
            </span>
            <span>
              <i className="wm-key-line" />
              {t("Calibrated / Demo line", "보정 / 데모 검토선")} +2.0 z
            </span>
            <span>
              <i className="wm-key-gap" />
              {t("Signal gap (<75% holds)", "신호 누락 (<75% 보류)")}
            </span>
          </div>

          <div className="wm-transport">
            <label htmlFor="wm-cursor">
              <Clock size={16} />
              {t("Replay time", "리플레이 시각")}
            </label>
            <div className="wm-player">
              <button
                type="button"
                aria-label={t("Back five seconds", "5초 전")}
                disabled={cursor === firstCursor}
                onClick={() => move(Math.max(firstCursor, cursor - 5))}
              >
                <CaretLeft />
              </button>
              <input
                id="wm-cursor"
                type="range"
                min={firstCursor}
                max="0"
                step="1"
                value={cursor}
                aria-valuetext={cursorTime(cursor)}
                onChange={(e) => move(Number(e.target.value))}
              />
              <button
                type="button"
                aria-label={t("Forward five seconds", "5초 후")}
                disabled={cursor === 0}
                onClick={() => move(Math.min(0, cursor + 5))}
              >
                <CaretRight />
              </button>
            </div>
            <output htmlFor="wm-cursor">{cursorTime(cursor)}</output>
          </div>
        </div>

        <aside className="wm-inspect" aria-label={t("Window details", "구간 상세")}>
          <div className="wm-context">
            <h2>{t("Early support review", "조기 지원 검토")}</h2>
            {afterInstruction ? (
              <p className="wm-byline">
                <time>{timestamp(instructionTime)}</time>
                {t("A caregiver set the cleanup basket beside the blocks.", "보호자가 블록 옆에 정리 바구니를 놓았습니다.")}
              </p>
            ) : (
              <p className="wm-pending">{t("The child is playing with blocks.", "아이가 블록을 가지고 놉니다.")}</p>
            )}
            <p className="wm-quote" aria-live="polite">
              <time>{cursorTime(cursor)}</time> · {stage === "open" ? t("Signal review", "신호 검토") : t("Frozen review", "고정된 검토")} ·{" "}
              {reviewSummary}
            </p>
            <p className="wm-rule-note">
              {t(
                "This rule marks signal changes for review. Meltdown probability has not been estimated.",
                "신호 변화가 관찰할 만한 구간인지 표시합니다. 멜트다운 발생 확률은 산출하지 않았습니다.",
              )}
            </p>
            <button
              type="button"
              className="wm-reveal"
              aria-expanded={stage === "revealed"}
              aria-controls="wm-later"
              onClick={() => dispatch({ type: "advance" })}
            >
              {stage === "open"
                ? t("Freeze signal review", "신호 검토 고정")
                : stage === "frozen"
                  ? t("Reveal later observation", "후속 관찰 열기")
                  : t("Hide later observation", "후속 관찰 접기")}
              <CaretRight size={15} />
            </button>
            <div id="wm-later" hidden={stage !== "revealed"}>
              {stage === "revealed" && (
                <>
                  <h3>{t("Two possible follow-ups", "두 가지 후속 관찰 예시")}</h3>
                  <p>
                    {t(
                      `Both scripted outcomes are recorded ${secondsToFollowup} seconds after the frozen review at ${cursorTime(cursor)}.`,
                      `두 합성 사례의 관찰 시각은 검토를 고정한 ${cursorTime(cursor)}에서 ${secondsToFollowup}초 뒤입니다.`,
                    )}
                  </p>
                  <dl className="wm-outcomes">
                    <div>
                      <dt>
                        <time>{timestamp(followupTime)}</time> · {t("Break requested", "휴식 요청")}
                      </dt>
                      <dd>
                        {t(
                          "The child covered their ears and held out a break card. The caregiver paused cleanup and sat nearby.",
                          "아이가 귀를 가리고 휴식 카드를 내밀었습니다. 보호자는 정리를 멈추고 곁에 앉았습니다.",
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>
                        <time>{timestamp(followupTime)}</time> · {t("Activity continued", "활동 지속")}
                      </dt>
                      <dd>
                        {t(
                          "The child placed the blocks in the basket and returned for another handful. The caregiver stayed nearby.",
                          "아이가 바구니에 블록을 담고 다음 블록을 가지러 갔습니다. 보호자는 곁에서 지켜봤습니다.",
                        )}
                      </dd>
                    </div>
                  </dl>
                </>
              )}
            </div>
            {HOSTED_REVIEW_AI && frozen && view === "devices" && (
              <a href="./review-ai/">{t("Review this window with Gemini", "이 구간을 Gemini와 검토")}</a>
            )}
          </div>

          {/* Requirement B.1: Real-Life 4-Behavior Differential Evidence Panel */}
          <div className="wm-behavior-panel">
            <div className="wm-behavior-head">
              <h2>
                {t(
                  "Real-Life 4-Behavior Differential Lens",
                  "실생활 4대 유사 행동 분별 근거 (감각추구 · 상동 · 떼쓰기 · 멜트다운)",
                )}
              </h2>
              <button type="button" className="wm-step-jump" onClick={() => onGoStep("personalization")}>
                {t("Step 2: Parent Calibration", "Step 2: 부모 라벨링 보정")}
                <ArrowRight size={14} />
              </button>
            </div>
            <div className="wm-behavior-list">
              {behaviorDiffs.map((item) => (
                <div key={item.id} className={`wm-behavior-card wm-b-${item.supportLevel}`}>
                  <div className="wm-behavior-top">
                    <strong>{item.title[li]}</strong>
                    <span className="wm-behavior-badge">
                      {item.supportBadge[li]} · {t("Pattern Fit", "패턴 부합도")} {item.scorePct}%
                    </span>
                  </div>
                  <p>{item.evidenceSummary[li]}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="wm-quality">
            <h2>{t("At this moment", "선택한 시각")}</h2>
            <p className="wm-inspect-time">
              {cursorTime(cursor)} <small>KST</small>
            </p>
            <p className="wm-reading-note">
              {flagged.length
                ? t("At or above the review line", "검토선 이상") + " · " + flagged.join(", ")
                : t("No valid channel crossed the review line at this time.", "이 시각에 검토선을 넘은 유효 채널은 없습니다.")}
              {held.length > 0 && (
                <span>
                  {t("Quality hold", "품질 보류")} · {held.join(", ")}
                </span>
              )}
            </p>
            <dl>
              <div>
                <dt>{t("Available now", "현재 유효 채널")}</dt>
                <dd>{available} / 3</dd>
              </div>
              <div>
                <dt>{t("Shared coverage", "함께 관찰한 표본")}</dt>
                <dd>{shared} / 61</dd>
              </div>
            </dl>
            <div className="wm-coverage" aria-hidden="true">
              {Array.from({ length: 61 }, (_, i) => (
                <i key={i} className={readings.every((r) => r.points[i].value !== null) ? "present" : ""} />
              ))}
            </div>
            <p className="wm-caption">
              {t("One sample per second across all three channels.", "초당 한 표본씩, 세 채널이 모두 유효한 구간입니다.")}
            </p>
          </div>
        </aside>
      </div>

      <details className="wm-replay-method">
        <summary>{t("Research method and timing", "연구 방법과 시각")}</summary>
        <p>
          {papers.E02[0].result[li]}{" "}
          <a href={"https://doi.org/" + papers.E02[0].doi} target="_blank" rel="noreferrer">
            E02 · Goodwin et al. (2018)
          </a>
        </p>
      </details>

      {detail && (
        <Dialog
          title={
            detail === "sources"
              ? t("All channels", "전체 채널")
              : detail === "research"
                ? t("Study evidence", "연구 근거")
                : (selected?.definition ?? channels[detail]).name[li]
          }
          locale={locale}
          onClose={() => setDetail(null)}
        >
          {detail === "research" ? (
            <div className="wm-detail">
              <div className="wm-selects">
                <label>
                  {t("Source device", "장비")}
                  <select value={researchFamily} onChange={(e) => setResearchFamily(e.target.value as typeof researchFamily)}>
                    <option value="watch">Galaxy Watch</option>
                    <option value="h10">Polar H10</option>
                    <option value="muse">Muse S</option>
                  </select>
                </label>
              </div>
              <ResearchPanel
                key={researchFamily}
                family={researchFamily}
                initial={{ watch: "hr_median", h10: "rr_rmssd", muse: "eeg_1_alpha_rel" }[researchFamily]}
                cursor={cursor}
                locale={locale}
                onPlot={(base, win) => plot(researchFamily, base, win)}
              />
            </div>
          ) : detail === "sources" ? (
            <div className="wm-inventory">
              <p>
                {t(
                  "These research features were computed offline from synthetic waveforms.",
                  "합성 파형에서 오프라인으로 계산한 연구 파생변수입니다.",
                )}
              </p>
              {deviceChannels.map((device) => (
                <section key={device.device}>
                  <h3>{device.device}</h3>
                  <dl>
                    <div>
                      <dt>{t("In this replay", "리플레이에 포함")}</dt>
                      <dd>{device.available.map((i) => channels[i].name[li]).join(", ")}</dd>
                    </div>
                    <div>
                      <dt>{t("Calculation inputs", "계산 입력")}</dt>
                      <dd>{device.inputs[li]}</dd>
                    </div>
                    <div>
                      <dt>{t("No sample", "표본 없음")}</dt>
                      <dd>{device.absent.map((n) => n[li]).join(", ")}</dd>
                    </div>
                  </dl>
                </section>
              ))}
            </div>
          ) : (
            selected && (
              <div className="wm-detail">
                <ResearchPanel
                  family={selected.definition.family}
                  initial={selected.definition.feature}
                  lookback={selected.definition.lookback}
                  cursor={cursor}
                  locale={locale}
                  onPlot={(base, win) => plot(selected.definition.family, base, win)}
                />
                <h4>{t("Displayed trace", "그래프 표시값")}</h4>
                <p>
                  {selected.definition.device} · {cursorTime(cursor)} KST · {t("Synthetic replay", "합성 리플레이")}
                </p>
                <dl>
                  {[
                    [
                      t("Current value", "현재값"),
                      (selected.raw?.toFixed(selected.definition.digits) ?? "—") + " " + selected.definition.unit,
                    ],
                    [
                      view === "watch"
                        ? t("Illustrative display center / scale", "화면 표시용 중심값 / 척도")
                        : t("Baseline center / scale", "기준 중심값 / 척도"),
                      selected.definition.center + " / " + (selected.definition.scale ?? "—") + " " + selected.definition.unit,
                    ],
                    [t("Deviation", "편차"), signed(selected.z) + " z"],
                    [t("60 s slope", "60초 기울기"), signed(selected.slope) + " z/min"],
                    [t("Valid samples", "유효 표본"), selected.usable + " / 61"],
                    [t("State", "상태"), stateLabel(selected.state, t)],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
                <p>
                  {t(
                    "Deviation uses the synthetic baseline center and scale. The slope fits valid samples over 60 seconds. The demo flags +2.0 z or higher; a missing current sample or less than 75% coverage holds the review.",
                    "편차는 합성 기준 중심값과 척도로 계산합니다. 기울기는 60초의 유효 표본에 직선을 맞춰 구합니다. 데모 검토선은 +2.0 z이며 현재값이 없거나 유효 표본이 75% 미만이면 판단을 보류합니다.",
                  )}
                </p>
              </div>
            )
          )}
        </Dialog>
      )}
    </section>
  );
}
