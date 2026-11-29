import { channels, firstCursor, groupChannels, readChannel, type Family, type Lookback, type View } from "./monitor.ts";
import { options, traceDefinition } from "./research.ts";

type Choice = { feature: string; lookback: Lookback };
export type ReplayWindow = { cursor: number; view: View; choices: Record<Family, Choice> };
type Reading = ReturnType<typeof readChannel>;
type FrozenSignal = Pick<Reading, "raw" | "z" | "slope" | "state" | "usable">;
export type FrozenReview = { window: ReplayWindow; signals: FrozenSignal[]; followupSeen: boolean };
export type ReplaySession = {
  window: ReplayWindow;
  records: FrozenReview[];
  active: number | null;
  expanded: boolean;
};
export const initialReplay: ReplaySession = {
  window: {
    cursor: 0, view: "devices",
    choices: {
      watch: { feature: "eda_slope", lookback: 60 },
      h10: { feature: "rr_rmssd", lookback: 60 },
      muse: { feature: "eeg_1_alpha_rel", lookback: 60 },
    },
  },
  records: [], active: null, expanded: false,
};

export function windowReadings(window: ReplayWindow) {
  return groupChannels[window.view].map(id => {
    const base = channels[id];
    const choice = window.choices[base.family];
    // The default H10 and Muse chart definitions carry their display units (ms and %).
    const builtin = window.view === "watch" || (id !== "eda" && choice.feature === base.feature && choice.lookback === base.lookback);
    return readChannel(id, window.cursor, builtin ? undefined : traceDefinition(base.family, choice.feature, choice.lookback));
  });
}

export type ReplayAction =
  | { type: "move"; cursor: number }
  | { type: "switch"; view: View }
  | { type: "plot"; family: Family; choice: Choice }
  | { type: "advance" }
  | { type: "restore"; index: number };

export function replayReducer(session: ReplaySession, action: ReplayAction): ReplaySession {
  const { window, records, active } = session;
  switch (action.type) {
    case "move":
      if (action.cursor === window.cursor) return session;
      return { ...session, window: { ...window, cursor: action.cursor }, active: null, expanded: false };
    case "switch":
      if (action.view === window.view) return session;
      return { ...session, window: { ...window, view: action.view }, active: null, expanded: false };
    case "plot": {
      const current = window.choices[action.family];
      if (window.view === "devices" && current.feature === action.choice.feature && current.lookback === action.choice.lookback) return session;
      const choices = { ...window.choices, [action.family]: action.choice };
      return { ...session, window: { ...window, view: "devices", choices }, active: null, expanded: false };
    }
    case "advance": {
      if (active === null) {
        const signals = windowReadings(window).map(({ raw, z, slope, state, usable }) => ({ raw, z, slope, state, usable }));
        return { ...session, records: [...records, { window, signals, followupSeen: false }], active: records.length, expanded: false };
      }
      const updated = records[active].followupSeen ? records : records.map((record, index) =>
        index === active ? { ...record, followupSeen: true } : record);
      return { ...session, records: updated, expanded: !session.expanded };
    }
    case "restore": {
      const record = records[action.index];
      if (!record) return session;
      return { ...session, window: record.window, active: action.index, expanded: false };
    }
  }
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}
function validWindow(value: unknown): value is ReplayWindow {
  if (!object(value) || (value.view !== "watch" && value.view !== "devices") || typeof value.cursor !== "number"
      || !Number.isInteger(value.cursor) || value.cursor < firstCursor || value.cursor > 0) return false;
  const choices = value.choices;
  return object(choices) && (["watch", "h10", "muse"] as const).every(family => {
    const choice = choices[family];
    return object(choice) && typeof choice.feature === "string" && options(family).includes(choice.feature)
      && (choice.lookback === 30 || choice.lookback === 60 || choice.lookback === 180);
  });
}
function validRecord(value: unknown): value is FrozenReview {
  return object(value) && validWindow(value.window) && typeof value.followupSeen === "boolean"
    && Array.isArray(value.signals) && value.signals.length === 3 && value.signals.every(s =>
      object(s) && [s.raw, s.z, s.slope].every(n => n === null || (typeof n === "number" && Number.isFinite(n)))
      && typeof s.usable === "number" && Number.isInteger(s.usable) && s.usable >= 0 && s.usable <= 61
      && ["review", "range", "gap", "uncalibrated"].some(state => s.state === state));
}
export function restoreReplay(value: unknown): ReplaySession {
  if (!object(value) || !Array.isArray(value.records)) return initialReplay;
  const records: FrozenReview[] = [];
  let active: number | null = null;
  for (const [index, record] of value.records.entries()) {
    if (validRecord(record)) {
      if (index === value.active) active = records.length;
      records.push(record);
    }
  }
  // The frozen record owns its selection, including after a tab reload.
  const draft = validWindow(value.window) ? value.window : initialReplay.window;
  const window = active === null ? draft : records[active].window;
  return { window, records, active, expanded: active !== null && records[active].followupSeen && value.expanded === true };
}
