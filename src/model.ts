import { createDemoDataset, demoTime } from "./data/demo";
import { maskPoint } from "./data/selectors";
import type { Locale, Series } from "./data/types";
export const data = createDemoDataset();
export const pages = [
  "today",
  "learning",
  "personalization",
  "history",
] as const;
export type Page = (typeof pages)[number];
export type Mark = {
  at: number;
  text: string;
  kind: "context" | "response";
  revision: number;
};
export type Review = {
  revision: number;
  marks: Mark[];
  confirmed: number | null;
  evidence: Record<string, number>;
};
export const blank: Review = {
  revision: 1,
  marks: [],
  confirmed: null,
  evidence: {},
};
export const moment = data.moment;
export const events = moment.responses;
export const timeAt = (n: number) => demoTime("11:0" + n + ":00");
export const validAt = (n: number) => events.some((e) => e.at === n);
export function readRoute() {
  const [path, query] = location.hash.slice(1).split("?");
  const at = Number(new URLSearchParams(query).get("at"));
  return {
    page: pages.includes(path as Page) ? (path as Page) : ("today" as Page),
    at: validAt(at) ? at : timeAt(6),
    gap: new URLSearchParams(query).get("window") === "gap",
  };
}
export function pointAt(series: Series, at: number) {
  const found = series.points.find((p) => p.at === at);
  return found ? maskPoint(found) : null;
}
export function original(at: number, locale: Locale, review: Review) {
  const changed = review.marks
    .filter((m) => m.kind === "response" && m.at === at)
    .at(-1);
  return changed?.text ?? events.find((e) => e.at === at)?.text[locale] ?? "";
}
export function change(
  review: Review,
  at: number,
  kind: Mark["kind"],
  input: string,
): Review {
  const text = input.trim();
  if (!validAt(at) || !text || text.length > 500)
    throw Error("Invalid observation");
  const revision = review.revision + 1;
  return {
    ...review,
    revision,
    confirmed: null,
    marks: [...review.marks, { at, kind, text, revision }],
  };
}
export const sampleValue = (n: number | null | undefined) =>
  n == null ? "—" : n.toFixed(3);
export function outgoing(at: number, review: Review) {
  const p = pointAt(data.learningSeries, at);
  const response = events.find((e) => e.at === at);
  if (!response) throw Error("Unknown moment");
  return {
    origin: "synthetic",
    minuteFromSceneStart: (at - moment.start) / 60000,
    revision: review.revision,
    target: "watch_relative_to_baseline",
    unit: "illustrative",
    watchEstimate: p?.estimate ?? null,
    quality: p?.quality ?? "missing",
    recordedModality: review.marks.some(
      (mark) => mark.at === at && mark.kind === "response",
    )
      ? "unverified"
      : response.modality,
  };
}
