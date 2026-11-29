import { demoTime } from "./demo.ts";
import replay from "./research-replay.json" with { type: "json" };

export type Family = "watch" | "h10" | "muse";
export type Lookback = 30 | 60 | 180;
type Baseline = [center: number, scale: number | null];
function readBaselines(family: Family): Record<string, Baseline> {
  const result: Record<string, Baseline> = {};
  for (const [key, pair] of Object.entries(replay.calibration[family])) {
    const [center, scale] = pair;
    if (pair.length !== 2 || typeof center !== "number" || !Number.isFinite(center)
        || (scale !== null && (typeof scale !== "number" || !Number.isFinite(scale) || scale <= 0))) {
      throw Error("Invalid synthetic baseline for " + family + "/" + key);
    }
    result[key] = [center, scale];
  }
  return result;
}
export const calibration = { watch: readBaselines("watch"), h10: readBaselines("h10"), muse: readBaselines("muse") };
type Frame = Record<Family,Record<string,number>> & {current: Record<"heart"|"eda"|"motion",number|null>};
export const frameAt = (offset: number): Frame | undefined => replay.frames[offset - replay.firstSecond] as Frame | undefined;

// Independent, synthetic one-second teaching fixture. Baselines are fixed before the replay.
// No device, production model, personal records or network input is used.
export const freezeTime = demoTime("11:06:00");
export const instructionTime = demoTime("11:05:50");
export const followupTime = demoTime("11:06:25");
export const reviewLevel = 2;
export const windowSeconds = 60;
export const firstCursor = -30;
export type Channel = "heart" | "eda" | "motion" | "rr" | "alpha";
export type View = "watch" | "devices";
export const groupChannels: Record<View, Channel[]> = {
  watch: ["heart", "eda", "motion"],
  devices: ["eda", "rr", "alpha"],
};
export type Definition = { name: [string, string]; unit: string; device: string; center: number; scale: number | null; digits: number; family: Family; feature: string; lookback: Lookback };
const [rrCenter, rrScale] = calibration.h10.rr_rmssd_60;
const [alphaCenter, alphaScale] = calibration.muse.eeg_1_alpha_rel_60;
export const channels: Record<Channel, Definition> = {
  heart: {name:["Heart rate","심박"],unit:"bpm",device:"Galaxy Watch", center:83,scale:5,digits:0,family:"watch",feature:"hr_median",lookback:30},
  eda: {name:["Skin conductance","피부전도"],unit:"µS",device:"Galaxy Watch",center:2.15,scale:.5,digits:2,family:"watch",feature:"eda_slope",lookback:60},
  motion: {name:["Movement","움직임"],unit:"g",device:"Galaxy Watch",center:.07,scale:.05,digits:2,family:"watch",feature:"motion_var",lookback:60},
  rr: {name:["R–R RMSSD","R–R RMSSD"],unit:"ms",device:"Polar H10",center:rrCenter,scale:rrScale,digits:1,family:"h10",feature:"rr_rmssd",lookback:60},
  alpha: {name:["EEG alpha share","EEG 알파 상대파워"],unit:"%",device:"Muse S",center:100*alphaCenter,scale:alphaScale===null?null:100*alphaScale,digits:1,family:"muse",feature:"eeg_1_alpha_rel",lookback:60},
};
function atChannel(id: Channel, second: number) {
  const frame = frameAt(second);
  if (!frame) return null;
  if (id === "rr") return frame.h10.rr_rmssd_60 ?? null;
  if (id === "alpha") return frame.muse.eeg_1_alpha_rel_60 === undefined ? null : frame.muse.eeg_1_alpha_rel_60 * 100;
  return frame.current[id];
}
export const deviceChannels: { device: string; available: Channel[]; inputs:[string,string]; absent: [string, string][] }[] = [
  {device:"Galaxy Watch",available:["heart","eda","motion"],inputs:["Green PPG, conductance, skin temperature, acceleration","녹색 PPG·피부전도·피부온도·가속도"],absent:[["Red / IR PPG and ambient temperature","적색·적외선 PPG와 주변 온도"]]},
  {device:"Polar H10",available:["rr"],inputs:["ECG peaks and acceleration","ECG 피크·가속도"],absent:[["Independent device-reported heart rate","기기 자체 보고 심박"]]},
  {device:"Muse S",available:["alpha"],inputs:["Four EEG channels, contact quality and acceleration","EEG 4채널·접촉 품질·가속도"],absent:[["Optics, gyroscope, DRL/REF and thermistor","광학·자이로·DRL/REF·온도 센서"]]},
];
export type Sample = { t: number; value: number | null; z: number | null };
export function readChannel(id: Channel, cursor: number, derived?: Definition) {
  const channel = derived ?? channels[id];
  const key = channel.feature + "_" + channel.lookback;
  const read = (second:number) => derived ? frameAt(second)?.[channel.family][key] ?? null : atChannel(id,second);
  const points: Sample[] = Array.from({length: windowSeconds + 1}, (_, i) => {
    const t = cursor - windowSeconds + i;
    const value = read(t);
    return {t, value, z: value === null || channel.scale === null ? null : (value-channel.center)/channel.scale};
  });
  const usable = points.filter((p): p is Sample & {z:number} => p.z !== null);
  const z = points[windowSeconds].z;
  const raw = read(cursor);
  // Slope of the available normalized samples against their original time in minutes.
  let slope: number | null = null;
  if (z !== null && usable.length >= Math.ceil(points.length * .75)) {
    const avgT = usable.reduce((s, p) => s + p.t, 0) / usable.length;
    const avgZ = usable.reduce((s, p) => s + p.z, 0) / usable.length;
    slope = 60 * usable.reduce((s, p) => s + (p.t - avgT) * (p.z - avgZ), 0)
      / usable.reduce((s, p) => s + (p.t - avgT) ** 2, 0);
  }
  const state = raw !== null && channel.scale === null ? "uncalibrated" : z === null || slope === null ? "gap" : z >= reviewLevel ? "review" : "range";
  return {id, definition:channel, points, z, raw, slope, state, usable: points.filter(p=>p.value!==null).length};
}
const clockFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Seoul", hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
export const timestamp = (at: number) => clockFormat.format(at);
export const cursorTime = (offset: number) => timestamp(freezeTime + offset * 1000);
