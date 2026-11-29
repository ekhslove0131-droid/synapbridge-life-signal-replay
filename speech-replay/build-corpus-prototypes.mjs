import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const tmpDir = path.join(dir, ".tmp-voice-10");
mkdirSync(tmpDir, { recursive: true });

// 16 kHz Mono 16-bit PCM WAV for optimal bundle footprint across 10 neural clips
const SAMPLE_RATE = 16000;
const UVX_BIN = existsSync("/home/vital/.local/bin/uvx") ? "/home/vital/.local/bin/uvx" : "uvx";

const wshScript = `
var args = WScript.Arguments;
var outPath = args.Item(0);
var ssml = args.Item(1);
var lang = args.Item(2);
var prefName = args.Length >= 4 ? args.Item(3) : "";

var category = new ActiveXObject("SAPI.SpObjectTokenCategory");
category.SetId("HKEY_LOCAL_MACHINE\\\\SOFTWARE\\\\Microsoft\\\\Speech_OneCore\\\\Voices", false);
var tokens = category.EnumerateTokens(lang === "en" ? "Language=409" : "Language=412", "");
if (!tokens.Count) throw new Error("No OneCore voice for " + lang);

var chosen = tokens.Item(0);
for (var i = 0; i < tokens.Count; i++) {
  var desc = tokens.Item(i).GetDescription();
  if (prefName && desc.indexOf(prefName) !== -1) {
    chosen = tokens.Item(i);
    break;
  }
}

var voice = new ActiveXObject("SAPI.SpVoice");
voice.Voice = chosen;
var file = new ActiveXObject("SAPI.SpFileStream");
file.Format.Type = 18; // SAFT16kHz16BitMono = 18
file.Open(outPath, 3, false);
try {
  voice.AudioOutputStream = file;
  voice.Speak(ssml, 8);
} finally {
  file.Close();
}
`;

const wshPath = path.join(tmpDir, "speak-ssml.js");
writeFileSync(wshPath, wshScript, "utf8");

const activeVoiceEngine = {
  en: "en-US-AnaNeural (Microsoft Edge Neural Child Voice · 16kHz PCM)",
  ko: "ko-KR-SunHiNeural (Microsoft Edge Neural Voice · Child Prosody +28Hz · 16kHz PCM)",
};

function readPcm16(wavPath) {
  const bytes = readFileSync(wavPath);
  for (let pos = 12; pos + 8 <= bytes.length; ) {
    const name = bytes.toString("ascii", pos, pos + 4);
    const size = bytes.readUInt32LE(pos + 4);
    const chunk = bytes.subarray(pos + 8, pos + 8 + size);
    if (name === "data") {
      const out = new Int16Array(chunk.length / 2);
      for (let i = 0; i < out.length; i++) out[i] = chunk.readInt16LE(2 * i);
      return out;
    }
    pos += 8 + size + (size % 2);
  }
  throw new Error("No PCM data chunk in " + wavPath);
}

function snapZeroCrossing(samples, targetIdx, searchRadius = 160) {
  const lo = Math.max(1, targetIdx - searchRadius);
  const hi = Math.min(samples.length - 1, targetIdx + searchRadius);
  let best = targetIdx;
  let bestDist = Infinity;
  for (let i = lo; i < hi; i++) {
    if ((samples[i - 1] <= 0 && samples[i] >= 0) || (samples[i - 1] >= 0 && samples[i] <= 0)) {
      const dist = Math.abs(i - targetIdx);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
  }
  return best;
}

function applyFade(samples, fadeInMs = 12, fadeOutMs = 18, gain = 1.0) {
  const nIn = Math.min(samples.length, Math.round((fadeInMs / 1000) * SAMPLE_RATE));
  const nOut = Math.min(samples.length, Math.round((fadeOutMs / 1000) * SAMPLE_RATE));
  for (let i = 0; i < samples.length; i++) {
    let w = gain;
    if (i < nIn) w *= 0.5 * (1 - Math.cos((Math.PI * i) / nIn));
    if (i >= samples.length - nOut) {
      const k = samples.length - 1 - i;
      w *= 0.5 * (1 - Math.cos((Math.PI * k) / nOut));
    }
    const v = Math.round(samples[i] * w);
    samples[i] = Math.max(-32767, Math.min(32767, v));
  }
  return samples;
}

function trimVoiced(samples, threshold = 150, padBeforeMs = 16, padAfterMs = 26) {
  const first = samples.findIndex((v) => Math.abs(v) > threshold);
  const last = samples.findLastIndex((v) => Math.abs(v) > threshold);
  if (first < 0 || last <= first) return new Int16Array(0);
  const padBefore = Math.round((padBeforeMs / 1000) * SAMPLE_RATE);
  const padAfter = Math.round((padAfterMs / 1000) * SAMPLE_RATE);
  const startIdx = snapZeroCrossing(samples, Math.max(0, first - padBefore));
  const endIdx = snapZeroCrossing(samples, Math.min(samples.length - 1, last + padAfter));
  const slice = samples.slice(startIdx, endIdx);
  applyFade(slice, 10, 16);
  return slice;
}

function makeRoomAndBreath(durationSec, breathMode = "none") {
  const len = Math.round(durationSec * SAMPLE_RATE);
  const out = new Int16Array(len);
  let seed = 1337 + Math.round(durationSec * 100);
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff - 0.5;
  };
  let lp = 0;
  const breathStart =
    breathMode === "sigh"
      ? Math.round(0.12 * SAMPLE_RATE)
      : Math.round(Math.max(0.05, durationSec - 0.24) * SAMPLE_RATE);
  const breathEnd =
    breathMode === "sigh"
      ? Math.round(Math.min(durationSec - 0.04, 0.48) * SAMPLE_RATE)
      : Math.round(Math.max(0.08, durationSec - 0.05) * SAMPLE_RATE);

  for (let i = 0; i < len; i++) {
    const white = rand();
    lp = 0.86 * lp + 0.14 * white;
    let amp = 32; // quiet room floor
    if (breathMode !== "none" && i >= breathStart && i <= breathEnd && breathEnd > breathStart) {
      const p = (i - breathStart) / (breathEnd - breathStart);
      const env = Math.sin(Math.PI * p);
      amp += (breathMode === "sigh" ? 420 : 210) * env;
    }
    out[i] = Math.round(lp * amp);
  }
  return out;
}

function synthSegment({
  id,
  text,
  lang,
  neuralVoice = lang === "en" ? "en-US-AnaNeural" : "ko-KR-SunHiNeural",
  neuralPitch = lang === "en" ? "+0Hz" : "+28Hz",
  neuralRate = "-12%",
  trimThresh = 120,
  padBeforeMs = 16,
  padAfterMs = 32,
}) {
  const outMp3 = path.join(tmpDir, `${id}.mp3`);
  const outWav = path.join(tmpDir, `${id}.wav`);
  try {
    execFileSync(
      UVX_BIN,
      [
        "edge-tts",
        "--voice",
        neuralVoice,
        `--pitch=${neuralPitch}`,
        `--rate=${neuralRate}`,
        "--text",
        text,
        "--write-media",
        outMp3,
      ],
      { stdio: "pipe" },
    );
    execFileSync("ffmpeg", ["-y", "-i", outMp3, "-ar", String(SAMPLE_RATE), "-ac", "1", "-sample_fmt", "s16", outWav], {
      stdio: "pipe",
    });
    return trimVoiced(readPcm16(outWav), trimThresh, padBeforeMs, padAfterMs);
  } catch {
    const sapiVoice = lang === "en" ? "Zira" : "Heami";
    activeVoiceEngine[lang] = `Windows OneCore SAPI Fallback (${sapiVoice} · 16kHz PCM)`;
    const xmlLang = lang === "en" ? "en-US" : "ko-KR";
    const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${xmlLang}"><prosody pitch="+16%" rate="-14%" volume="94">${text}</prosody></speak>`;
    execFileSync("cscript.exe", ["//NoLogo", wshPath, outWav, ssml, lang, sapiVoice], { stdio: "pipe" });
    return trimVoiced(readPcm16(outWav), trimThresh, padBeforeMs, padAfterMs);
  }
}

function sliceCoarticulatedOnTheFromFullPhrase(fullPhraseSamples) {
  const winLen = Math.round(0.014 * SAMPLE_RATE);
  const searchStart = Math.round(fullPhraseSamples.length * 0.16);
  const searchEnd = Math.round(fullPhraseSamples.length * 0.68);

  let fricativeOnsetIdx = Math.round(fullPhraseSamples.length * 0.32);
  for (let i = searchStart; i + winLen < searchEnd; i += Math.round(0.002 * SAMPLE_RATE)) {
    let zc = 0;
    let sumSq = 0;
    for (let j = 1; j < winLen; j++) {
      const cur = fullPhraseSamples[i + j];
      const prev = fullPhraseSamples[i + j - 1];
      if ((cur >= 0) !== (prev >= 0)) zc++;
      const norm = cur / 32768;
      sumSq += norm * norm;
    }
    const zcrHz = (zc / winLen) * SAMPLE_RATE;
    const rms = Math.sqrt(sumSq / winLen);
    if (zcrHz > 3000 && rms > 0.003) {
      fricativeOnsetIdx = i;
      break;
    }
  }

  const cutIdx = snapZeroCrossing(
    fullPhraseSamples,
    Math.max(Math.round(0.18 * SAMPLE_RATE), fricativeOnsetIdx - Math.round(0.018 * SAMPLE_RATE)),
  );
  const onTheSlice = fullPhraseSamples.slice(0, cutIdx);
  applyFade(onTheSlice, 12, 22, 0.98);

  const shStartIdx = snapZeroCrossing(fullPhraseSamples, Math.max(0, fricativeOnsetIdx - Math.round(0.004 * SAMPLE_RATE)));
  const shLen = Math.round(0.145 * SAMPLE_RATE);
  const shFalseStart = applyFade(
    fullPhraseSamples.slice(shStartIdx, Math.min(fullPhraseSamples.length, shStartIdx + shLen)),
    10,
    40,
    0.88,
  );
  const shefTarget = applyFade(fullPhraseSamples.slice(shStartIdx), 12, 26, 1.0);

  return {
    onTheSlice,
    shFalseStart,
    shefTarget,
    detectedFricativeOnsetSec: Number((fricativeOnsetIdx / SAMPLE_RATE).toFixed(3)),
  };
}

function writeWav(filepath, samples) {
  const buf = Buffer.alloc(44 + samples.byteLength);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(buf.length - 8, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(samples.byteLength, 40);
  for (let i = 0; i < samples.length; i++) {
    buf.writeInt16LE(samples[i], 44 + i * 2);
  }
  writeFileSync(filepath, buf);
  return buf;
}

function concatSegments(timeline) {
  const totalLen = timeline.reduce((acc, s) => acc + s.samples.length, 0);
  const full = new Int16Array(totalLen);
  const segmentsMeta = [];
  let cursor = 0;
  for (const seg of timeline) {
    full.set(seg.samples, cursor);
    const startSec = Number((cursor / SAMPLE_RATE).toFixed(3));
    const endSec = Number(((cursor + seg.samples.length) / SAMPLE_RATE).toFixed(3));
    let sumSq = 0;
    let peak = 0;
    let zc = 0;
    for (let i = 0; i < seg.samples.length; i++) {
      const v = seg.samples[i] / 32768;
      sumSq += v * v;
      if (Math.abs(v) > peak) peak = Math.abs(v);
      if (i > 0 && (seg.samples[i] >= 0) !== (seg.samples[i - 1] >= 0)) zc++;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, seg.samples.length));
    const rmsDb = rms > 1e-6 ? Number((20 * Math.log10(rms)).toFixed(1)) : -96.0;
    const zcrHz = Number(((zc / Math.max(1, seg.samples.length)) * SAMPLE_RATE).toFixed(0));
    segmentsMeta.push({
      id: seg.id,
      label: seg.label,
      phoneticTarget: seg.phoneticTarget,
      startSec,
      endSec,
      durationSec: Number((endSec - startSec).toFixed(3)),
      rmsDb,
      peakNorm: Number(peak.toFixed(3)),
      zeroCrossingRateHz: zcrHz,
    });
    cursor += seg.samples.length;
  }
  return { full, totalDurationSec: Number((totalLen / SAMPLE_RATE).toFixed(3)), segmentsMeta };
}

// ============================================================================
// Synthesize All 10 Corpus Prototypes (EN-01..05, KO-01..05)
// ============================================================================

// --- EN-01: High Cumulative Stress Overload Refusal ("... uh-uh, no...") ---
const en01UhUh = applyFade(
  synthSegment({ id: "en01_uhuh", text: "uh-uh...", lang: "en", neuralPitch: "-12Hz", neuralRate: "-22%" }),
  15,
  30,
  0.86,
);
const en01No = applyFade(
  synthSegment({ id: "en01_no", text: "no...", lang: "en", neuralPitch: "-16Hz", neuralRate: "-24%" }),
  15,
  40,
  0.84,
);
const en01Timeline = [
  {
    id: "p1_overload_sigh",
    label: "Pre-Prompt Overload Latency + Exhalation Sigh (0.75s)",
    phoneticTarget: "[0.75s sigh · Cumulative Stress 84/100]",
    samples: makeRoomAndBreath(0.75, "sigh"),
  },
  {
    id: "p2_vocal_refusal_1",
    label: "Low-Energy Withdrawal Vocalization ('uh-uh...')",
    phoneticTarget: "[ʔʌ.ʔʌː]",
    samples: en01UhUh,
  },
  {
    id: "p3_micro_gap",
    label: "Sensory Avoidance Pause (0.28s)",
    phoneticTarget: "[0.28s pause]",
    samples: makeRoomAndBreath(0.28, "none"),
  },
  {
    id: "p4_vocal_refusal_2",
    label: "Defensive Refusal ('no...')",
    phoneticTarget: "[noʊ↘]",
    samples: en01No,
  },
  {
    id: "p5_tail",
    label: "Post-Refusal Acoustic Tail (0.30s)",
    phoneticTarget: "[0.30s tail]",
    samples: makeRoomAndBreath(0.30, "none"),
  },
];

// --- KO-01: High Cumulative Stress Overload Refusal ("... 으응, 안 해...") ---
const ko01EuEung = applyFade(
  synthSegment({ id: "ko01_eueung", text: "으응,", lang: "ko", neuralPitch: "+14Hz", neuralRate: "-22%" }),
  15,
  30,
  0.86,
);
const ko01AnHae = applyFade(
  synthSegment({ id: "ko01_anhae", text: "안 해...", lang: "ko", neuralPitch: "+10Hz", neuralRate: "-20%" }),
  15,
  40,
  0.85,
);
const ko01Timeline = [
  {
    id: "p1_overload_sigh",
    label: "자극 전 과부하 한숨 및 회피 지연 (0.75s)",
    phoneticTarget: "[0.75s 한숨 · 누적 스트레스 84/100]",
    samples: makeRoomAndBreath(0.75, "sigh"),
  },
  {
    id: "p2_vocal_refusal_1",
    label: "감각 방어 거부 발성 ('으응,')",
    phoneticTarget: "[ɯ.ɯŋ↘]",
    samples: ko01EuEung,
  },
  {
    id: "p3_micro_gap",
    label: "회피 휴지 (0.26s)",
    phoneticTarget: "[0.26s 휴지]",
    samples: makeRoomAndBreath(0.26, "none"),
  },
  {
    id: "p4_vocal_refusal_2",
    label: "과제 거부 발화 ('안 해...')",
    phoneticTarget: "[an hɛ↘]",
    samples: ko01AnHae,
  },
  {
    id: "p5_tail",
    label: "발화 후 잔향 (0.30s)",
    phoneticTarget: "[0.30s 잔향]",
    samples: makeRoomAndBreath(0.30, "none"),
  },
];

// --- EN-02: 2-Clause Syntax Comprehension Bottleneck ("... um ... blue one where?") ---
const en02Um = applyFade(
  synthSegment({ id: "en02_um", text: "um...", lang: "en", neuralPitch: "-2Hz", neuralRate: "-18%" }),
  16,
  32,
  0.88,
);
const en02BlueWhere = applyFade(
  synthSegment({ id: "en02_blue_where", text: "blue one, where?", lang: "en", neuralPitch: "+4Hz", neuralRate: "-10%" }),
  14,
  28,
  1.0,
);
const en02Timeline = [
  {
    id: "p1_syntax_silence",
    label: "1.80s 2-Clause Working-Memory Latency + Breath",
    phoneticTarget: "[1.80s silence · Frontal Theta +2.25z]",
    samples: makeRoomAndBreath(1.80, "pre"),
  },
  {
    id: "p2_filler",
    label: "Comprehension Check Filler ('um...')",
    phoneticTarget: "[ɐmː]",
    samples: en02Um,
  },
  {
    id: "p3_clause_pause",
    label: "Clause Reconstruction Pause (0.32s)",
    phoneticTarget: "[0.32s pause]",
    samples: makeRoomAndBreath(0.32, "none"),
  },
  {
    id: "p4_clarification_query",
    label: "Intact-Phonology Locative Query ('blue one where?')",
    phoneticTarget: "[bluː wʌn wɛɹ↗] (clear articulation, syntax overload)",
    samples: en02BlueWhere,
  },
  {
    id: "p5_tail",
    label: "Post-Utterance Tail (0.30s)",
    phoneticTarget: "[0.30s tail]",
    samples: makeRoomAndBreath(0.30, "none"),
  },
];

// --- KO-02: 2-Clause Syntax Comprehension Bottleneck ("... 어 ... 파란 건 어디요?") ---
const ko02Eo = applyFade(
  synthSegment({ id: "ko02_eo", text: "어...", lang: "ko", neuralPitch: "+24Hz", neuralRate: "-20%" }),
  16,
  32,
  0.88,
);
const ko02BlueWhere = applyFade(
  synthSegment({ id: "ko02_blue_where", text: "파란 건 어디요?", lang: "ko", neuralPitch: "+28Hz", neuralRate: "-10%" }),
  14,
  28,
  1.0,
);
const ko02Timeline = [
  {
    id: "p1_syntax_silence",
    label: "1.80s 2절 구문 해석 침묵 지연 + 흡기",
    phoneticTarget: "[1.80s 침묵 · 전두 세타 +2.25z]",
    samples: makeRoomAndBreath(1.80, "pre"),
  },
  {
    id: "p2_filler",
    label: "구문 확인 머뭇거림 ('어...')",
    phoneticTarget: "[ʌː]",
    samples: ko02Eo,
  },
  {
    id: "p3_clause_pause",
    label: "2절 처소격 재구성 휴지 (0.32s)",
    phoneticTarget: "[0.32s 휴지]",
    samples: makeRoomAndBreath(0.32, "none"),
  },
  {
    id: "p4_clarification_query",
    label: "조음 정상·의미 확인 질문 ('파란 건 어디요?')",
    phoneticTarget: "[pʰa.ɾan gʌn ʌ.di.jo↗] (발음 명료, 2절 위치 망각)",
    samples: ko02BlueWhere,
  },
  {
    id: "p5_tail",
    label: "발화 후 잔향 (0.30s)",
    phoneticTarget: "[0.30s 잔향]",
    samples: makeRoomAndBreath(0.30, "none"),
  },
];

// --- EN-03: Lexical Retrieval & Word-Finding Bottleneck ("... put it on ... uh ... that thing") ---
const en03PutItOn = applyFade(
  synthSegment({ id: "en03_putiton", text: "put it on...", lang: "en", neuralPitch: "+2Hz", neuralRate: "-12%" }),
  14,
  28,
  0.95,
);
const en03Uh = applyFade(
  synthSegment({ id: "en03_uh", text: "uh...", lang: "en", neuralPitch: "-4Hz", neuralRate: "-22%" }),
  16,
  34,
  0.86,
);
const en03ThatThing = applyFade(
  synthSegment({ id: "en03_thatthing", text: "that thing.", lang: "en", neuralPitch: "+0Hz", neuralRate: "-12%" }),
  14,
  28,
  0.96,
);
const en03Timeline = [
  {
    id: "p1_initial_pause",
    label: "Initial Readiness Pause (0.55s)",
    phoneticTarget: "[0.55s pause · syntax understood]",
    samples: makeRoomAndBreath(0.55, "pre"),
  },
  {
    id: "p2_verb_carrier",
    label: "Intact Verb + Preposition Frame ('put it on...')",
    phoneticTarget: "[pʊt ɪt ɑn]",
    samples: en03PutItOn,
  },
  {
    id: "p3_lexical_search_gap1",
    label: "Noun Retrieval Block Pause 1 (0.65s)",
    phoneticTarget: "[0.65s lexical search · Theta/Beta sustained]",
    samples: makeRoomAndBreath(0.65, "none"),
  },
  {
    id: "p4_search_filler",
    label: "Word-Finding Filler ('uh...')",
    phoneticTarget: "[ʌː]",
    samples: en03Uh,
  },
  {
    id: "p5_lexical_search_gap2",
    label: "Noun Retrieval Block Pause 2 (0.48s)",
    phoneticTarget: "[0.48s lexical search]",
    samples: makeRoomAndBreath(0.48, "none"),
  },
  {
    id: "p6_deictic_circumlocution",
    label: "Deictic Pronoun Substitution ('that thing')",
    phoneticTarget: "[ðæt θɪŋ] (target noun 'shelf' Circumlocuted)",
    samples: en03ThatThing,
  },
  {
    id: "p7_tail",
    label: "Post-Utterance Tail (0.30s)",
    phoneticTarget: "[0.30s tail]",
    samples: makeRoomAndBreath(0.30, "none"),
  },
];

// --- KO-03: Lexical Retrieval & Word-Finding Bottleneck ("... 저기 ... 어 ... 그거 위에요") ---
const ko03Jeogi = applyFade(
  synthSegment({ id: "ko03_jeogi", text: "저기...", lang: "ko", neuralPitch: "+26Hz", neuralRate: "-14%" }),
  14,
  28,
  0.94,
);
const ko03Eo = applyFade(
  synthSegment({ id: "ko03_eo", text: "어...", lang: "ko", neuralPitch: "+22Hz", neuralRate: "-22%" }),
  16,
  34,
  0.86,
);
const ko03Geugeo = applyFade(
  synthSegment({ id: "ko03_geugeo", text: "그거 위에요.", lang: "ko", neuralPitch: "+26Hz", neuralRate: "-12%" }),
  14,
  28,
  0.98,
);
const ko03Timeline = [
  {
    id: "p1_initial_pause",
    label: "초기 발화 준비 휴지 (0.55s)",
    phoneticTarget: "[0.55s 휴지 · 지시 의미 이해 완료]",
    samples: makeRoomAndBreath(0.55, "pre"),
  },
  {
    id: "p2_deictic_starter",
    label: "지시 대명사 탐색 시작 ('저기...')",
    phoneticTarget: "[tɕʌ.giː]",
    samples: ko03Jeogi,
  },
  {
    id: "p3_lexical_search_gap1",
    label: "명사('선반') 어휘 인출 막힘 휴지 1 (0.65s)",
    phoneticTarget: "[0.65s 어휘 인출 탐색 · 세타/베타 지속]",
    samples: makeRoomAndBreath(0.65, "none"),
  },
  {
    id: "p4_search_filler",
    label: "단어 탐색 간투사 ('어...')",
    phoneticTarget: "[ʌː]",
    samples: ko03Eo,
  },
  {
    id: "p5_lexical_search_gap2",
    label: "어휘 인출 막힘 휴지 2 (0.48s)",
    phoneticTarget: "[0.48s 어휘 탐색 휴지]",
    samples: makeRoomAndBreath(0.48, "none"),
  },
  {
    id: "p6_deictic_circumlocution",
    label: "대명사 우회 대체 발화 ('그거 위에요')",
    phoneticTarget: "[kɯ.gʌ wi.e.jo] ('선반' 명사 인출 실패 → 대명사 대체)",
    samples: ko03Geugeo,
  },
  {
    id: "p7_tail",
    label: "발화 후 잔향 (0.30s)",
    phoneticTarget: "[0.30s 잔향]",
    samples: makeRoomAndBreath(0.30, "none"),
  },
];

// --- EN-04: Specific Phoneme Articulatory Motor Bottleneck ("w-wabbit... rabbit") ---
const en04Wabbit = synthSegment({
  id: "en04_wabbit",
  text: "wabbit",
  lang: "en",
  neuralPitch: "+4Hz",
  neuralRate: "-14%",
});
const en04WaCut = snapZeroCrossing(en04Wabbit, Math.min(en04Wabbit.length - 1, Math.round(0.15 * SAMPLE_RATE)));
const en04WaFalseStart = applyFade(en04Wabbit.slice(0, en04WaCut), 10, 38, 0.86);
const en04WabbitFull = applyFade(en04Wabbit, 12, 26, 0.96);
const en04Rabbit = applyFade(
  synthSegment({ id: "en04_rabbit", text: "rabbit!", lang: "en", neuralPitch: "+6Hz", neuralRate: "-12%" }),
  14,
  28,
  1.0,
);
const en04Timeline = [
  {
    id: "p1_fast_onset",
    label: "Immediate Naming Latency (0.45s · No Syntax Load)",
    phoneticTarget: "[0.45s prompt onset · Theta low +0.65z]",
    samples: makeRoomAndBreath(0.45, "pre"),
  },
  {
    id: "p2_glide_false_start",
    label: "Labial-Velar Glide Onset Block ('w-')",
    phoneticTarget: "[wəʔ] (150ms /r/ → [w] onset hesitation)",
    samples: en04WaFalseStart,
  },
  {
    id: "p3_micro_reset",
    label: "Articulatory Reset Gap (0.13s)",
    phoneticTarget: "[0.13s gap]",
    samples: makeRoomAndBreath(0.13, "none"),
  },
  {
    id: "p4_glided_attempt",
    label: "Liquid Gliding Substitution ('wabbit')",
    phoneticTarget: "[ˈwæb.ɪt] (/r/ → [w] gliding · Beta/Alpha +2.18z)",
    samples: en04WabbitFull,
  },
  {
    id: "p5_self_repair_gap",
    label: "Tongue Retroflexion Prep Pause (0.36s)",
    phoneticTarget: "[0.36s articulatory repair prep]",
    samples: makeRoomAndBreath(0.36, "none"),
  },
  {
    id: "p6_repaired_target",
    label: "Self-Repaired Alveolar Approximant ('rabbit')",
    phoneticTarget: "[ˈɹæb.ɪt] (successful /r/ target -> rapid EDA recovery)",
    samples: en04Rabbit,
  },
  {
    id: "p7_tail",
    label: "Post-Utterance Tail (0.30s)",
    phoneticTarget: "[0.30s tail]",
    samples: makeRoomAndBreath(0.30, "none"),
  },
];

// --- KO-04: Specific Phoneme Articulatory Motor Bottleneck ("노... 놀이터") ---
const ko04NoriteoRaw = synthSegment({
  id: "ko04_noriteo",
  text: "놀이터",
  lang: "ko",
  neuralPitch: "+28Hz",
  neuralRate: "-14%",
});
const ko04NoCut = snapZeroCrossing(ko04NoriteoRaw, Math.min(ko04NoriteoRaw.length - 1, Math.round(0.22 * SAMPLE_RATE)));
const ko04NoFalseStart = applyFade(ko04NoriteoRaw.slice(0, ko04NoCut), 12, 44, 0.92);
const ko04NoriteoFull = applyFade(ko04NoriteoRaw, 14, 28, 1.0);
const ko04Timeline = [
  {
    id: "p1_fast_onset",
    label: "단일 어휘 즉각 반응 (0.45s · 이해·인출 부하 없음)",
    phoneticTarget: "[0.45s 준비 · 전두 세타 안정 +0.65z]",
    samples: makeRoomAndBreath(0.45, "pre"),
  },
  {
    id: "p2_liquid_omitted_false_start",
    label: "유음 받침 ㄹ 진입 전 개음절 멈칫거림 ('노...')",
    phoneticTarget: "[noː] (220ms · 설측 유음 ㄹ 연음 전 막힘)",
    samples: ko04NoFalseStart,
  },
  {
    id: "p3_tongue_flap_prep",
    label: "치조 탄음/설측음 조음 준비 휴지 (0.28s)",
    phoneticTarget: "[0.28s 혀끝 치조 접촉 준비 · 베타/알파 +2.15z]",
    samples: makeRoomAndBreath(0.28, "none"),
  },
  {
    id: "p4_repaired_target",
    label: "유음 연음 조음 성공 ('놀이터')",
    phoneticTarget: "[no.ɾi.tʰʌ] (조음 성공 후 잔류 EDA +1.05z 즉시 회복)",
    samples: ko04NoriteoFull,
  },
  {
    id: "p5_tail",
    label: "발화 후 잔향 (0.30s)",
    phoneticTarget: "[0.30s 잔향]",
    samples: makeRoomAndBreath(0.30, "none"),
  },
];

// --- EN-05: Dual Syntax + /lf/ Coda Load + High Cumulative Stress ("... um ... on the sh-shef?") ---
const en05Filler = applyFade(
  synthSegment({ id: "en05_um", text: "um...", lang: "en", neuralPitch: "-4Hz", neuralRate: "-18%" }),
  16,
  32,
  0.86,
);
const en05FullOnTheChef = synthSegment({
  id: "en05_on_the_chef_full",
  text: "on the chef?",
  lang: "en",
  neuralPitch: "+2Hz",
  neuralRate: "-12%",
  trimThresh: 100,
});
const coarticulatedEn05 = sliceCoarticulatedOnTheFromFullPhrase(en05FullOnTheChef);
const en05Timeline = [
  {
    id: "p1_cognitive_silence",
    label: "1.80s Pre-Utterance Cognitive Latency + Pre-phonatory Breath",
    phoneticTarget: "[1.80s silence · Stage ③ 2nd-clause working-memory load]",
    samples: makeRoomAndBreath(1.80, "pre"),
  },
  {
    id: "p2_hesitation_filler",
    label: "Hesitation Filler ('um...')",
    phoneticTarget: "[ɐmː]",
    samples: en05Filler,
  },
  {
    id: "p3_retrieval_pause",
    label: "Lexical Retrieval Micro-Pause (0.34s)",
    phoneticTarget: "[0.34s pause]",
    samples: makeRoomAndBreath(0.34, "none"),
  },
  {
    id: "p4_prepositional_carrier",
    label: "Coarticulated Prepositional Carrier ('on the' sliced before /ʃ/)",
    phoneticTarget: "[ɑn ðə] (coarticulated from 'on the chef?')",
    samples: coarticulatedEn05.onTheSlice,
  },
  {
    id: "p5_interword_gap",
    label: "Pre-Target Articulatory Prep (0.08s)",
    phoneticTarget: "[0.08s gap]",
    samples: makeRoomAndBreath(0.08, "none"),
  },
  {
    id: "p6_fricative_false_start",
    label: "Initial Fricative False Start ('sh-')",
    phoneticTarget: "[ʃːʔ] (145ms onset prolongation before cutoff)",
    samples: coarticulatedEn05.shFalseStart,
  },
  {
    id: "p7_glottal_reset_gap",
    label: "Articulatory Reset Micro-Gap (0.14s)",
    phoneticTarget: "[0.14s glottal reset]",
    samples: makeRoomAndBreath(0.14, "none"),
  },
  {
    id: "p8_cluster_reduced_target",
    label: "Coda Cluster Reduction Target ('shef?' · /lf/ -> /f/)",
    phoneticTarget: "[ʃɛf↗] (lateral /l/ omitted in final /lf/ cluster)",
    samples: coarticulatedEn05.shefTarget,
  },
  {
    id: "p9_post_utterance_tail",
    label: "Post-Utterance Acoustic Tail (0.35s)",
    phoneticTarget: "[0.35s tail -> Stage ⑤ +5s residual EDA non-recovery]",
    samples: makeRoomAndBreath(0.35, "none"),
  },
];

// --- KO-05: Dual Syntax + Coda ㄴ Load + High Cumulative Stress ("... 어 ... 서, 선반 위요?") ---
const ko05Filler = applyFade(
  synthSegment({ id: "ko05_eo", text: "어...", lang: "ko", neuralPitch: "+24Hz", neuralRate: "-20%" }),
  16,
  32,
  0.85,
);
const ko05SeoRaw = synthSegment({
  id: "ko05_seo",
  text: "서,",
  lang: "ko",
  neuralPitch: "+26Hz",
  neuralRate: "-14%",
});
const ko05SeoCut = snapZeroCrossing(ko05SeoRaw, Math.min(ko05SeoRaw.length - 1, Math.round(0.275 * SAMPLE_RATE)));
const ko05SeoFalseStart = applyFade(ko05SeoRaw.slice(0, ko05SeoCut), 12, 48, 0.98);
const ko05Target = applyFade(
  synthSegment({ id: "ko05_seonban", text: "선반 위요?", lang: "ko", neuralPitch: "+28Hz", neuralRate: "-10%" }),
  14,
  28,
  1.0,
);
const ko05Timeline = [
  {
    id: "p1_cognitive_silence",
    label: "1.80s Pre-Utterance Cognitive Latency + Pre-phonatory Breath",
    phoneticTarget: "[1.80s 침묵 · Stage ③ 2절 위치어 구문 처리 부하]",
    samples: makeRoomAndBreath(1.80, "pre"),
  },
  {
    id: "p2_hesitation_filler",
    label: "Hesitation Filler ('어...')",
    phoneticTarget: "[ʌː]",
    samples: ko05Filler,
  },
  {
    id: "p3_retrieval_pause",
    label: "Lexical Retrieval Micro-Pause (0.32s)",
    phoneticTarget: "[0.32s 어휘 인출 멈칫거림]",
    samples: makeRoomAndBreath(0.32, "none"),
  },
  {
    id: "p4_coda_omitted_false_start",
    label: "Open-Syllable False Start ('서,' · Coda ㄴ Delay)",
    phoneticTarget: "[sʌ] (어말 비음 받침 ㄴ 치조 폐쇄 전 모음 끊김)",
    samples: ko05SeoFalseStart,
  },
  {
    id: "p5_alveolar_closure_gap",
    label: "Alveolar Nasal Closure Tension Gap (0.17s)",
    phoneticTarget: "[0.17s 혀끝 치조 폐쇄 준비 구간]",
    samples: makeRoomAndBreath(0.17, "none"),
  },
  {
    id: "p6_repaired_target_utterance",
    label: "Repaired Target with Coda ㄴ & Locative ('선반 위요?')",
    phoneticTarget: "[sʌn.ban wi.jo↗] (받침 ㄴ 산출 및 확인 억양)",
    samples: ko05Target,
  },
  {
    id: "p7_post_utterance_tail",
    label: "Post-Utterance Acoustic Tail (0.35s)",
    phoneticTarget: "[0.35s 잔향 -> Stage ⑤ +5초 잔류 EDA 미회복 구간]",
    samples: makeRoomAndBreath(0.35, "none"),
  },
];

const CASES_SPEC = [
  {
    id: "EN-01",
    filename: "case-en-01-child.wav",
    lang: "en",
    bottleneckClass: "01_overload_refusal",
    cumulativeStressScore: 84,
    transcriptDisplay: "... uh-uh, no...",
    phoneticRealization: "[0.75s exhalation sigh] → [ʔʌ.ʔʌː] → [0.28s] → [noʊ↘]",
    timeline: en01Timeline,
  },
  {
    id: "EN-02",
    filename: "case-en-02-child.wav",
    lang: "en",
    bottleneckClass: "02_syntax_comprehension",
    cumulativeStressScore: 28,
    transcriptDisplay: "... um ... blue one where?",
    phoneticRealization: "[1.80s pause] → [ɐmː] → [0.32s] → [bluː wʌn wɛɹ↗]",
    timeline: en02Timeline,
  },
  {
    id: "EN-03",
    filename: "case-en-03-child.wav",
    lang: "en",
    bottleneckClass: "03_lexical_retrieval",
    cumulativeStressScore: 36,
    transcriptDisplay: "... put it on ... uh ... that thing",
    phoneticRealization: "[0.55s] → [pʊt ɪt ɑn] → [0.65s search] → [ʌː] → [0.48s] → [ðæt θɪŋ]",
    timeline: en03Timeline,
  },
  {
    id: "EN-04",
    filename: "case-en-04-child.wav",
    lang: "en",
    bottleneckClass: "04_phonological_motor",
    cumulativeStressScore: 31,
    transcriptDisplay: "w-wabbit... rabbit",
    phoneticRealization: "[0.45s] → [wəʔ] (150ms) → [ˈwæb.ɪt] (/r/→[w]) → [0.36s] → [ˈɹæb.ɪt]",
    timeline: en04Timeline,
  },
  {
    id: "EN-05",
    filename: "case-en-05-child.wav",
    lang: "en",
    bottleneckClass: "05_dual_load_carryover",
    cumulativeStressScore: 78,
    transcriptDisplay: "... um ... on the sh-shef?",
    phoneticRealization: "[1.80s pause] → [ɐmː] → [0.34s] → [ɑn ðə] (coarticulated) → [ʃːʔ] → [0.14s] → [ʃɛf↗]",
    timeline: en05Timeline,
  },
  {
    id: "KO-01",
    filename: "case-ko-01-child.wav",
    lang: "ko",
    bottleneckClass: "01_overload_refusal",
    cumulativeStressScore: 84,
    transcriptDisplay: "... 으응, 안 해...",
    phoneticRealization: "[0.75s 과부하 한숨] → [ɯ.ɯŋ↘] → [0.26s] → [an hɛ↘]",
    timeline: ko01Timeline,
  },
  {
    id: "KO-02",
    filename: "case-ko-02-child.wav",
    lang: "ko",
    bottleneckClass: "02_syntax_comprehension",
    cumulativeStressScore: 28,
    transcriptDisplay: "... 어 ... 파란 건 어디요?",
    phoneticRealization: "[1.80s 침묵] → [ʌː] → [0.32s] → [pʰa.ɾan gʌn ʌ.di.jo↗]",
    timeline: ko02Timeline,
  },
  {
    id: "KO-03",
    filename: "case-ko-03-child.wav",
    lang: "ko",
    bottleneckClass: "03_lexical_retrieval",
    cumulativeStressScore: 36,
    transcriptDisplay: "... 저기 ... 어 ... 그거 위에요",
    phoneticRealization: "[0.55s] → [tɕʌ.giː] → [0.65s 어휘탐색] → [ʌː] → [0.48s] → [kɯ.gʌ wi.e.jo]",
    timeline: ko03Timeline,
  },
  {
    id: "KO-04",
    filename: "case-ko-04-child.wav",
    lang: "ko",
    bottleneckClass: "04_phonological_motor",
    cumulativeStressScore: 31,
    transcriptDisplay: "노... 놀이터",
    phoneticRealization: "[0.45s] → [noː] (220ms 유음 ㄹ 진입 지연) → [0.28s] → [no.ɾi.tʰʌ]",
    timeline: ko04Timeline,
  },
  {
    id: "KO-05",
    filename: "case-ko-05-child.wav",
    lang: "ko",
    bottleneckClass: "05_dual_load_carryover",
    cumulativeStressScore: 78,
    transcriptDisplay: "... 어 ... 서, 선반 위요?",
    phoneticRealization: "[1.80s 침묵] → [ʌː] → [0.32s] → [sʌ] → [0.17s] → [sʌn.ban wi.jo↗]",
    timeline: ko05Timeline,
  },
];

const casesResult = {};
const b64Entries = [];
let totalWavBytes = 0;

for (const spec of CASES_SPEC) {
  const built = concatSegments(spec.timeline);
  const outPath = path.join(dir, spec.filename);
  const wavBuf = writeWav(outPath, built.full);
  totalWavBytes += wavBuf.byteLength;
  casesResult[spec.id] = {
    file: outPath,
    relativePath: `speech-replay/${spec.filename}`,
    voice: activeVoiceEngine[spec.lang],
    bottleneckClass: spec.bottleneckClass,
    cumulativeStressScore: spec.cumulativeStressScore,
    transcriptDisplay: spec.transcriptDisplay,
    phoneticRealization: spec.phoneticRealization,
    totalDurationSec: built.totalDurationSec,
    byteLength: wavBuf.byteLength,
    segments: built.segmentsMeta,
  };
  b64Entries.push(`  "${spec.id}": "${wavBuf.toString("base64")}"`);
}

const diagnostics = {
  generatedAt: new Date().toISOString(),
  sampleRateHz: SAMPLE_RATE,
  format: "16-bit mono PCM WAV (16 kHz bundle-optimized)",
  totalCases: CASES_SPEC.length,
  totalWavBytes,
  voiceEngines: activeVoiceEngine,
  coarticulationSplicing: {
    phraseSynthesized: "on the chef?",
    detectedFricativeOnsetSec: coarticulatedEn05.detectedFricativeOnsetSec,
    method:
      "Detected /ʃ/ onset via 14ms sliding-window Zero-Crossing Rate jump (>3000 Hz), snapped cut to zero-crossing 18ms prior, and spliced with 145ms 'sh-' false start + full 'shef?' target.",
  },
  ethicsNote:
    "100% synthetic neural speech waveforms modeling published clinical/corpus error patterns (PhonBank/ASDBank). Zero real child audio used.",
  cases: casesResult,
};

const diagPath = path.join(dir, "case-audio-diagnostics.json");
writeFileSync(diagPath, JSON.stringify(diagnostics, null, 2), "utf8");

const b64ModulePath = path.resolve(dir, "../src/data/case-audio-b64.ts");
const b64Source = `// Auto-generated by speech-replay/build-corpus-prototypes.mjs (10 cases · 16kHz Mono PCM)
import type { CaseTrackId } from "./case-profile-schema.ts";

export const CASE_AUDIO_WAV_B64: Record<CaseTrackId, string> = {
${b64Entries.join(",\n")}
};
`;
writeFileSync(b64ModulePath, b64Source, "utf8");

rmSync(tmpDir, { recursive: true, force: true });
console.log(
  JSON.stringify(
    {
      totalCases: diagnostics.totalCases,
      sampleRateHz: diagnostics.sampleRateHz,
      totalWavKB: Number((totalWavBytes / 1024).toFixed(1)),
      cases: Object.fromEntries(
        Object.entries(casesResult).map(([k, v]) => [
          k,
          {
            transcript: v.transcriptDisplay,
            durationSec: v.totalDurationSec,
            kb: Number((v.byteLength / 1024).toFixed(1)),
            segments: v.segments.length,
          },
        ]),
      ),
    },
    null,
    2,
  ),
);
