import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { createDemoDataset, demoTime } from "../src/data/demo.ts";
import { interfaceLanguage, rememberLanguage } from "../src/language.mjs";

const rate = 22050;
const duration = 20;

function readVoicedSamples(bytes) {
  assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
  for (let pos = 12; pos + 8 <= bytes.length;) {
    const name = bytes.toString("ascii", pos, pos + 4);
    const size = bytes.readUInt32LE(pos + 4);
    const chunk = bytes.subarray(pos + 8, pos + 8 + size);
    if (name === "fmt ") {
      assert.equal(chunk.readUInt16LE(0), 1);
      assert.equal(chunk.readUInt16LE(2), 1);
      assert.equal(chunk.readUInt32LE(4), rate);
      assert.equal(chunk.readUInt16LE(14), 16);
    }
    if (name === "data") {
      const values = new Int16Array(chunk.length / 2);
      for (let i = 0; i < values.length; i++)
        values[i] = chunk.readInt16LE(2 * i);
      const first = values.findIndex((v) => Math.abs(v) > 200);
      const last = values.findLastIndex((v) => Math.abs(v) > 200);
      assert.ok(first >= 0 && last > first);
      return values.subarray(
        Math.max(0, first - 220),
        Math.min(values.length, last + 221),
      );
    }
    pos += 8 + size + (size % 2);
  }
  throw Error("PCM data missing.");
}

async function buildLesson(language) {
  const audio = new Int16Array(rate * duration);
  const linesFile = language === "en" ? "english.json" : "lines.json";
  const lines = JSON.parse(
    await readFile(new URL(linesFile, import.meta.url), "utf8"),
  );
  const roles = [];
  for (const line of lines) {
    const prefix = language === "en" ? "en-" : "";
    const clip = readVoicedSamples(
      await readFile(new URL(prefix + line.id + ".wav", import.meta.url)),
    );
    const start =
      line.id === "instruction"
        ? Math.round(8.2 * rate) - clip.length
        : Math.round((line.id === "question" ? 10 : 13.5) * rate);
    audio.set(clip, start);
    roles.push({
      ...line,
      role: line.id === "question" ? "learner" : "teacher",
      start: start / rate,
      end: (start + clip.length) / rate,
    });
  }
  assert.ok(
    roles[0].start > 0 &&
      roles[1].end < roles[2].start &&
      roles[2].end < duration,
  );
  const startTime = demoTime("11:05:50");
  const samples = createDemoDataset()
    .learningSeries.points.filter(
      (p) => p.at >= startTime && p.at <= startTime + duration * 1000,
    )
    .map((p) => ({
      t: (p.at - startTime) / 1000,
      value: p.estimate,
      quality: p.quality,
    }));
  const peaks = Array.from({ length: 240 }, (_, i) => {
    let peak = 0;
    for (const sample of audio.subarray(
      (i * audio.length) / 240,
      ((i + 1) * audio.length) / 240,
    )) {
      peak = Math.max(peak, Math.abs(sample));
    }
    return peak / 32768;
  });

  const wav = Buffer.alloc(44 + audio.byteLength);
  wav.write("RIFF");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(audio.byteLength, 40);
  for (let i = 0; i < audio.length; i++) wav.writeInt16LE(audio[i], 44 + i * 2);
  const template = await readFile(
    new URL("template.html", import.meta.url),
    "utf8",
  );
  const script = await readFile(new URL("review.js", import.meta.url), "utf8");
  const filename =
    language === "en" ? "SpeechReplay.html" : "KoreanLesson.html";
  await writeFile(
    new URL(filename, import.meta.url),
    template
      .replace(
        "__LANGUAGE__",
        () => interfaceLanguage.toString() + "\n" + rememberLanguage.toString(),
      )
      .replace("__REVIEW__", () => script)
      .replace("__SCENE__", () =>
        JSON.stringify({
          language,
          duration,
          roles,
          samples,
          peaks,
          startTime,
        }),
      )
      .replace("__WAV__", wav.toString("base64")),
  );
  console.log(
    "Built " +
      filename +
      " with " +
      samples.length +
      " timestamped watch samples.",
  );
}
await buildLesson("en");
await buildLesson("ko");
