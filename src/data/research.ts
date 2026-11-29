import { calibration, frameAt, type Definition, type Family, type Lookback } from "./monitor.ts";

type Pair = readonly [string,string];
export const papers = {
  E01: [{author:"Nuske et al. · 2019", doi:"10.1080/10253890.2019.1572744",
    result:["Among 13 preschoolers with observed challenging behavior, heart rate rose by 22% on average (SD 16%) about 58 s before onset. HRV change did not distinguish the conditions.","도전행동이 관찰된 유아 13명에서 행동 시작 약 58초 전 심박이 개인 기준 대비 평균 22%(표준편차 16%) 상승했습니다. HRV 변화는 조건을 유의하게 구별하지 못했습니다."]}],
  E02: [{author:"Goodwin et al. · 2018", doi:"10.1145/3240925.3240980",
    result:["Three preceding minutes of physiology were used to forecast the following minute. This motivates keeping later observations separate.","앞선 3분의 생체신호로 다음 1분을 예측했습니다. 후속 행동 관찰을 계산 구간에서 분리하는 근거입니다."]}],
  E03: [{author:"Goodwin et al. · 2019",doi:"10.1002/aur.2151",
    result:["With wrist physiology and motion, the group model achieved AUROC 0.71 and person-dependent models averaged 0.84 for aggression toward others.","손목 생체신호와 움직임으로 타인에 대한 공격행동을 분석했을 때 집단 모델 AUROC는 0.71, 개인별 모델 평균은 0.84였습니다."]},
    {author:"Imbiriba et al. · 2023",doi:"10.1001/jamanetworkopen.2023.48898",
    result:["Across 70 autistic youths in four inpatient facilities, multimodal prediction three minutes ahead reached mean AUROC 0.80. An EDA-only cutoff was not established.","4개 입원 기관의 자폐 아동·청소년 70명에서 여러 신호로 3분 앞을 예측한 평균 AUROC가 0.80이었습니다. 피부전도 단독 경계값은 제시되지 않았습니다."]}],
  E04: [{author:"Sundaresan et al. · 2021",doi:"10.1186/s40708-021-00133-5",
    result:["A 16-channel EEG study of 8 autistic and 5 neurotypical participants reported 93.27% accuracy for its individual LSTM models across arithmetic and breathing tasks. Our four-channel band features are exploratory.","자폐 참여자 8명과 일반 발달 참여자 5명의 16채널 EEG에서 개인별 LSTM의 산술·호흡 과제 분류 정확도는 93.27%였습니다. 이 화면의 4채널 대역 변수는 프로젝트의 탐색 변수입니다."]}],
  E05: [{author:"Wu et al. · 2020",doi:"10.1016/j.jelectrocard.2020.10.002",
    result:["In this study, 30–60 s estimates were useful at rest, while post-exercise SDNN and RMSSD needed recordings longer than two minutes for reliable agreement.","이 연구에서는 휴식 시 30~60초 구간이 유용했지만, 운동 후 SDNN·RMSSD는 긴 기록과 신뢰할 만한 일치를 얻는 데 2분 초과가 필요했습니다."]}],
} as const;
type Evidence = keyof typeof papers;
type Description = {name:Pair; unit:string; method:Pair; relation:Pair; ids:Evidence[]};
const hr:Pair=["Baseline-relative method","개인 기준 변화 방법"];
const hrv:Pair=["Window-dependent HRV","구간 의존 HRV"];
const wrist:Pair=["Signal studied; project calculation","연구된 신호 · 프로젝트 산식"];
const eeg:Pair=["Exploratory EEG feature","탐색적 EEG 변수"];
const context:Pair=["Activity context","활동 맥락"];
const engineering:Pair=["Engineering observation","공학적 관찰"];
function item(name:Pair,unit:string,method:Pair,relation:Pair,ids:Evidence[]):Description {return {name,unit,method,relation,ids};}
const descriptors:Record<string,Description>={
  hr_median:item(["Median heart rate","중앙 심박"],"bpm",["60,000 / median beat interval in ms. Watch uses PPG peaks; H10 uses ECG peaks.","60,000 ÷ 박동 간격 중앙값(ms). 워치는 PPG, H10은 ECG의 피크를 사용합니다."],hr,["E01"]),
  ibi_rmssd:item(["Pulse interval RMSSD","맥박 간격 RMSSD"],"ms",["Square root of mean squared successive PPG interval differences.","연속한 PPG 맥박 간격 차이를 제곱해 평균한 뒤 제곱근을 취합니다."],hrv,["E01","E05"]),
  rr_rmssd:item(["R–R RMSSD","R–R RMSSD"],"ms",["Square root of mean squared differences between successive ECG R–R intervals.","인접 ECG R–R 간격 차이의 제곱 평균에 제곱근을 취합니다."],hrv,["E01","E05"]),
  rr_sdnn:item(["R–R standard deviation","R–R 표준편차"],"ms",["Sample standard deviation of accepted R–R intervals.","유효한 R–R 간격의 표본 표준편차입니다."],hrv,["E01","E05"]),
  rr_change:item(["R–R change rate","R–R 변화율"],"ms/s",["Last minus first accepted interval, divided by elapsed interval time.","마지막과 첫 유효 간격 차이를 경과시간으로 나눕니다."],hrv,["E01","E05"]),
  eda_median:item(["Median conductance","피부전도 중앙값"],"µS",["Median of valid conductance samples in the selected window.","선택 구간의 유효한 피부전도 표본 중앙값입니다."],wrist,["E03"]),
  eda_slope:item(["Conductance slope","피부전도 기울기"],"µS/s",["Least-squares slope of conductance against sample time in seconds.","표본 시각(초)에 대해 피부전도를 최소제곱 회귀한 기울기입니다."],wrist,["E03"]),
  motion_var:item(["Movement variance","움직임 분산"],"g²",["Variance of the magnitude of triaxial acceleration. Used to interpret activity and motion contamination.","3축 가속도 크기의 분산. 활동량과 움직임에 의한 신호 교란을 검토합니다."],context,["E03"]),
  ppg_amp:item(["PPG amplitude","PPG 진폭"],"a.u.",["95th minus 5th percentile of green PPG.","녹색 PPG의 95백분위와 5백분위의 차이입니다."],engineering,[]),
  temp_median:item(["Median skin temperature","피부온도 중앙값"],"°C",["Median of valid skin temperature samples.","유효 피부온도 표본 중앙값입니다."],engineering,[]),
  temp_change:item(["Skin temperature slope","피부온도 기울기"],"°C/s",["Least-squares temperature slope per second.","표본 시각에 대한 피부온도의 초당 최소제곱 기울기입니다."],engineering,[]),
  log_power:item(["Log power","로그 파워"],"log µV²",["Natural log of summed Welch power from 1 to below 40 Hz.","1 Hz 이상 40 Hz 미만의 Welch 파워 합에 자연로그를 취합니다."],eeg,["E04"]),
  power_change:item(["Power change","파워 변화율"],"log µV²/s",["Second-half minus first-half log power divided by half-window duration.","후반과 전반의 로그 파워 차이를 구간의 절반 길이로 나눕니다."],eeg,["E04"]),
};
for(const [key,band] of [["theta","4–8"],["alpha","8–13"],["beta","13–30"]] as const) {
  descriptors[key+"_rel"]=item([key+" power share",({theta:"세타",alpha:"알파",beta:"베타"}[key])+" 상대파워"],"ratio",
    [`Welch power in ${band} Hz (upper bound excluded) / power in 1–40 Hz, channel by channel.`,`채널별 ${band} Hz 대역 파워 ÷ 1–40 Hz 파워. Welch 방법, 대역 상한 미포함.`],eeg,["E04"]);
}
export function describe(key:string) {
  const match=/^eeg_(\d)_(.+)$/.exec(key);
  const d=descriptors[match?match[2]:key];
  if(!d) throw Error("Unknown research feature: "+key);
  return {...d,name: d.name.map(n=>match?`EEG ${match[1]} · ${n}`:n)};
}
export function options(family:Family) {
  return Object.keys(calibration[family]).filter(key=>key.endsWith("_60")).map(key=>key.slice(0,-3));
}
export function researchValue(family:Family, base:string, window:Lookback, time:number) {
  const key=base+"_"+window;
  const value=frameAt(time)?.[family][key] ?? null;
  const [center,scale]=calibration[family][key];
  const delta=value===null?null:value-center;
  const prior=frameAt(time-10)?.[family][key];
  const contiguous = prior!==undefined && value!==null && Array.from({length:9},(_,i)=>frameAt(time-9+i)?.[family][key]).every(v=>v!==undefined);
  const changePerMinute = contiguous && value!==null && prior!==undefined ? (value-prior)*6 : null;
  return {key,value,center,scale,delta,changePerMinute,percent:delta===null||center===0?null:100*delta/Math.abs(center),z:delta===null||scale===null?null:delta/scale};
}
export function formatFeature(value:number|null) {
  if(value===null) return "—";
  return Number(value.toPrecision(4)).toLocaleString("en-US",{maximumSignificantDigits:4,useGrouping:false});
}
export function traceDefinition(family:Family, feature:string, lookback:Lookback):Definition {
  const d=describe(feature);
  const [center,scale]=calibration[family][feature+"_"+lookback];
  const digits = d.unit.endsWith("/s") || d.unit==="g²" ? 4 : d.unit==="ratio" ? 3 : d.unit==="bpm" ? 0 : 2;
  return {name:[d.name[0],d.name[1]],unit:d.unit,device:{watch:"Galaxy Watch",h10:"Polar H10",muse:"Muse S"}[family],center,scale,digits,family,feature,lookback};
}
