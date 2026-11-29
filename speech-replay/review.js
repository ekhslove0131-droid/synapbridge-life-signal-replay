const byId = (id) => document.getElementById(id);
const audio = byId("audio"),
  canvas = byId("wave");
let ui = interfaceLanguage();
const t = (english, korean) => (ui === "ko" ? korean : english);
const englishLesson = scene.language === "en";
const reply = scene.roles.find((turn) => turn.role === "learner");
const replyIndex = scene.roles.indexOf(reply);
const clockFormat = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
  timeZone: "Asia/Seoul",
});
function stamp(seconds, decimals = false) {
  const tenths = Math.round(seconds * 10);
  return (
    clockFormat.format(scene.startTime + tenths * 100) +
    (decimals ? "." + (tenths % 10) : "")
  );
}
const usable = scene.samples.filter(
  (p) => p.quality === "valid" && p.value !== null,
);
const inTurn = (turn) =>
  usable.filter((p) => p.t >= turn.start && p.t < turn.end);
const before = usable.filter((p) => p.t < reply.start).at(-1);
const during = inTurn(reply);
const after = usable.find((p) => p.t >= reply.end);
const storageKey =
  "synapbridge-plan-v1-" +
  scene.language +
  "-" +
  scene.startTime +
  "-" +
  reply.id;
const choices = ["unknown", "sounds", "meaning", "choice"];
let saved = null,
  temporary = false;
try {
  const previous = JSON.parse(localStorage.getItem(storageKey));
  if (
    previous?.sourceLanguage === scene.language &&
    choices.includes(previous.focus) &&
    typeof previous.note === "string"
  )
    saved = previous;
} catch {}
let focus = saved?.focus ?? "unknown";
byId("teacherNote").value = saved?.note ?? "";
let selected = replyIndex,
  cursor = reply.start,
  stopAt = null,
  mode = "idle",
  frame = 0,
  lastPanel = null;
const marked = new Set();
const captions = [...document.querySelectorAll("[data-ko]")].map((el) => [
  el,
  el.textContent,
]);
const accessible = [...document.querySelectorAll("[data-aria-ko]")].map(
  (el) => [el, el.ariaLabel],
);

function lessonQuestions(language = ui) {
  const t = (english, korean) => language === "ko" ? korean : english;
  return {
    unknown: [
      t("What evidence is missing?", "어떤 근거가 더 필요한가?"),
      t(
        "Repeat the same short instruction in a quiet moment. Capture who spoke, the exact prompt and the learner’s response.",
        "조용한 때에 같은 짧은 지시를 다시 제시하세요. 화자, 지시 원문, 학습자의 반응을 기록하세요.",
      ),
      t(
        "Note any overlapping speech, pointing or AAC. Mark inaudible or missing portions as unknown.",
        "겹친 말, 가리키기, 보완대체의사소통(AAC)을 함께 적고 들리지 않은 부분은 미확인으로 남기세요.",
      ),
    ],
    sounds: [
      t("How does the target word sound?", "목표 낱말을 어떻게 발음하는가?"),
      englishLesson
        ? t(
            "Keep the shelf in view. Invite the learner to say “shelf” on its own, then in “on the shelf.” Listen for the final /lf/ in each recording.",
            "선반을 보면서 영어 ‘shelf’를 단독으로, 이어서 ‘on the shelf’ 안에서 말해 보게 하세요. 두 녹음에서 어말 /lf/를 들어 보세요.",
          )
        : t(
            "Keep the shelf in view. Invite the learner to say 선반 on its own, then in 선반 위. Listen to the final ㄴ (받침) in context.",
            "선반을 보면서 ‘선반’을 단독으로, 이어서 ‘선반 위’ 안에서 말해 보게 하세요. ‘반’의 받침 ㄴ이 각각 어떻게 들리는지 확인하세요.",
          ),
      t(
        "Keep both original clips and mark what you could hear at the word ending. Record the language variety and any prompting.",
        "두 원음을 남기고 끝소리에서 실제로 들은 부분에 표시하세요. 사용한 언어 변이와 제공한 도움도 함께 기록하세요.",
      ),
    ],
    meaning: [
      t("Was the instruction understood?", "지시의 뜻을 이해했는가?"),
      t(
        "Use the same block, box and shelf. Give one location instruction at a time and let the learner respond by moving the block.",
        "같은 블록·상자·선반을 두고 위치 지시를 한 번에 하나씩 주세요. 블록을 옮기는 행동으로 답할 수 있게 하세요.",
      ),
      t(
        "Record the spoken instruction, placement, and whether a repetition or gesture was needed. Keep the learner’s wording separately.",
        "지시 원문, 실제로 놓은 위치, 반복이나 몸짓 단서가 필요했는지를 기록하세요. 학습자가 한 말은 별도로 남기세요.",
      ),
    ],
    choice: [
      t(
        "What happens when a choice is needed?",
        "선택해야 할 때 어떤 반응이 나타나는가?",
      ),
      t(
        "First check whether the learner can identify each location. Then offer both with the same prompt and enough time to choose by pointing, speaking or using AAC.",
        "먼저 각 위치를 알아보는지 확인하세요. 두 위치를 같은 문구로 제시한 뒤 가리키기, 말, AAC로 선택할 시간을 주세요.",
      ),
      t(
        "Record the available choices, response mode, time to first response, any clarification and whether a choice was observed.",
        "제시한 선택지, 응답 방식, 첫 반응까지의 시간, 되묻기, 실제 선택이 관찰되었는지를 기록하세요.",
      ),
    ],
  };
}
function formatSample(p) {
  return p
    ? stamp(p.t) + " · " + p.value.toFixed(3)
    : t("no sample", "표본 없음");
}
function renderPlan() {
  const options = lessonQuestions();
  if (saved?.focus === focus && Array.isArray(saved.prompts?.[ui])) {
    options[focus] = saved.prompts[ui];
  }
  byId("focus").replaceChildren(
    ...choices.map((key) => new Option(options[key][0], key)),
  );
  byId("focus").value = focus;
  byId("activity").textContent = options[focus][1];
  byId("outcome").textContent = options[focus][2];
  byId("learnerLine").textContent =
    stamp(reply.start) + " · “" + reply.text + "”";
  byId("learnerLine").lang = scene.language;
  byId("watchContext").textContent =
    t(
      "Nearest watch estimates (illustrative units)",
      "가까운 워치 추정 (예시 단위)",
    ) +
    " · " +
    t("Before ", "발화 전 ") +
    formatSample(before) +
    " / " +
    t("During ", "발화 중 ") +
    (during.map(formatSample).join(", ") || formatSample(null)) +
    " / " +
    t("After ", "발화 후 ") +
    formatSample(after);
  const current =
    saved &&
    saved.focus === focus &&
    saved.note === byId("teacherNote").value.trim();
  byId("saved").textContent = current
    ? temporary
      ? t(
          "Plan kept for this visit. Browser storage is unavailable.",
          "저장 공간을 사용할 수 없어 현재 화면에서 계획을 유지합니다.",
        )
      : t(
          "Plan saved on this device with the original turn and watch readings.",
          "원 발화와 당시 워치 표본을 이 기기에 수업 계획과 함께 저장했습니다.",
        )
    : saved
      ? t(
          "Changes have not been saved.",
          "변경 사항을 아직 저장하지 않았습니다.",
        )
      : "";
}
function savePlan() {
  saved = {
    sourceLanguage: scene.language,
    origin: "synthetic",
    sceneStart: scene.startTime,
    turn: {
      id: reply.id,
      start: reply.start,
      end: reply.end,
      text: reply.text,
    },
    watch: { unit: "illustrative", before, during, after },
    focus,
    prompts: { en: lessonQuestions("en")[focus], ko: lessonQuestions("ko")[focus] },
    note: byId("teacherNote").value.trim(),
    savedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(storageKey, JSON.stringify(saved));
    temporary = false;
  } catch {
    temporary = true;
  }
  renderPlan();
}
function draw() {
  const width = canvas.clientWidth,
    height = 120,
    density = devicePixelRatio || 1;
  if (!width) return;
  if (
    canvas.width !== Math.round(width * density) ||
    canvas.height !== Math.round(height * density)
  ) {
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(density, 0, 0, density, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const x = (t) => 4 + ((width - 8) * t) / scene.duration;
  if (selected >= 0) {
    const seg = scene.roles[selected];
    ctx.fillStyle = "rgba(108,217,196,.16)";
    ctx.fillRect(x(seg.start), 0, x(seg.end) - x(seg.start), height);
  }
  ctx.strokeStyle = "#42606b";
  ctx.lineWidth = 1;
  for (const y of [29, 92]) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  ctx.lineWidth = Math.max(1, ((width - 8) / scene.peaks.length) * 0.67);
  ctx.strokeStyle = "#7ce1cd";
  scene.peaks.forEach((peak, i) => {
    if (peak < 0.003) return;
    const h = Math.min(25, Math.max(1, peak * 55)),
      pos = x(((i + 0.5) * scene.duration) / scene.peaks.length);
    ctx.beginPath();
    ctx.moveTo(pos, 29 - h);
    ctx.lineTo(pos, 29 + h);
    ctx.stroke();
  });
  for (const sample of scene.samples) {
    if (sample.quality !== "valid" || sample.value === null) continue;
    ctx.beginPath();
    ctx.arc(x(sample.t), 109 - 29 * sample.value, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = "#a9d4ff";
    ctx.fill();
  }
  ctx.strokeStyle = "#ffc775";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x(cursor), 0);
  ctx.lineTo(x(cursor), height);
  ctx.stroke();
}
function render() {
  byId("clock").textContent = stamp(cursor, true) + " KST";
  byId("seek").value = cursor;
  byId("seek").setAttribute("aria-valuetext", stamp(cursor, true));
  byId("play").textContent =
    mode === "idle"
      ? t("Play from the start", "장면 처음부터 듣기")
      : t("Pause", "일시정지");
  const key = [ui, selected, marked.has(selected)].join("/");
  if (key !== lastPanel) {
    lastPanel = key;
    const seg = scene.roles[selected];
    [...byId("list").children].forEach((btn, i) =>
      btn.setAttribute("aria-pressed", i === selected),
    );
    byId("quote").textContent = seg
      ? "“" + seg.text + "”"
      : t("No scripted speech here", "대본에 발화가 없는 구간");
    byId("quote").lang = seg ? scene.language : ui;
    byId("interval").textContent = seg
      ? stamp(seg.start, true) + "–" + stamp(seg.end, true)
      : "";
    const points = seg ? inTurn(seg) : [];
    byId("points").textContent = !seg
      ? t(
          "Choose a turn to see its readings.",
          "발화를 고르면 그 구간의 표본이 표시됩니다.",
        )
      : points.length
        ? t("Watch estimate · ", "워치 추정 · ") +
          points.map(formatSample).join(" / ") +
          t(" · illustrative units", " · 예시 단위")
        : t(
            "No watch sample fell within this turn.",
            "이 발화 안에는 워치 표본이 없습니다.",
          );
    byId("clip").disabled = byId("mark").disabled = !seg;
    byId("mark").setAttribute("aria-pressed", marked.has(selected));
    byId("mark").textContent = marked.has(selected)
      ? t("Remove bookmark", "다시 듣기 표시 해제")
      : t("Bookmark turn", "다시 들을 곳 표시");
    byId("markstate").textContent = marked.has(selected)
      ? t(
          "Bookmarked for this visit.",
          "이 발화를 다시 듣기 대상으로 표시했습니다.",
        )
      : "";
  }
  draw();
}
function halt() {
  cancelAnimationFrame(frame);
  audio.pause();
  mode = "idle";
  stopAt = null;
}
function seekTo(time) {
  cursor = time;
  audio.currentTime = time;
  selected = scene.roles.findIndex((s) => time >= s.start && time < s.end);
  render();
}
function follow() {
  if (mode === "idle") return;
  cursor = audio.currentTime;
  if (stopAt !== null && cursor >= stopAt) {
    const end = stopAt;
    halt();
    cursor = end;
    audio.currentTime = end;
    render();
    return;
  }
  if (mode === "all")
    selected = scene.roles.findIndex(
      (s) => cursor >= s.start && cursor < s.end,
    );
  render();
  frame = requestAnimationFrame(follow);
}
async function play(from, to, scope) {
  halt();
  seekTo(from);
  mode = scope;
  stopAt = to;
  render();
  try {
    await audio.play();
    cancelAnimationFrame(frame);
    follow();
  } catch (error) {
    if (error.name === "AbortError") return;
    halt();
    render();
    byId("markstate").textContent = t(
      "Playback is unavailable. The script and readings are still available.",
      "음성을 재생할 수 없습니다. 대본과 워치 표본은 선택할 수 있습니다.",
    );
  }
}
function localize() {
  document.documentElement.lang = ui;
  document.title = t(
    "SynapBridge · Plan the next lesson",
    "SynapBridge · 다음 수업 준비",
  );
  captions.forEach(([el, en]) => {
    el.textContent = t(en, el.dataset.ko);
  });
  accessible.forEach(([el, en]) => {
    el.ariaLabel = t(en, el.dataset.ariaKo);
  });
  byId("teacherNote").placeholder = t(
    "Use fictional details only.",
    byId("teacherNote").dataset.placeholderKo,
  );
  for (const lang of ["en", "ko"])
    byId(lang).setAttribute("aria-pressed", ui === lang);
  byId("source").textContent = englishLesson
    ? t("English lesson · Synthetic recording", "영어 수업 · 합성 녹음")
    : t("Korean lesson · Synthetic recording", "한국어 수업 · 합성 녹음");
  byId("other").textContent = englishLesson
    ? t("Open the Korean lesson", "한국어 수업 사례 열기")
    : t("Open the English lesson", "영어 수업 사례 열기");
  byId("other").href =
    (englishLesson ? "KoreanLesson.html" : "SpeechReplay.html") + "?ui=" + ui;
  byId("list").replaceChildren(
    ...scene.roles.map((seg, i) => {
      const button = document.createElement("button");
      button.className = "utterance";
      const time = document.createElement("time");
      time.textContent = stamp(seg.start, true);
      const phrase = document.createElement("strong");
      phrase.lang = scene.language;
      phrase.textContent = seg.text;
      const role = document.createElement("small");
      role.textContent =
        seg.role === "teacher" ? t("Teacher", "교사") : t("Learner", "학습자");
      button.append(time, phrase, role);
      button.onclick = () => {
        halt();
        seekTo(seg.start);
      };
      return button;
    }),
  );
  const delay = (reply.start - scene.roles[0].end).toFixed(1);
  byId("pause").textContent = t(
    "Scripted pause before the learner’s question · " + delay + " s",
    "교사 지시가 끝나고 되묻기까지 · " + delay + "초 (대본에 배치한 간격)",
  );
  lastPanel = null;
  renderPlan();
  render();
}
for (const lang of ["en", "ko"])
  byId(lang).onclick = () => {
    ui = lang;
    rememberLanguage(lang);
    localize();
  };
byId("focus").onchange = (e) => {
  focus = e.target.value;
  renderPlan();
};
byId("teacherNote").oninput = () => {
  if (saved) renderPlan();
};
byId("save").onclick = savePlan;
byId("jump").onclick = () => play(reply.start, reply.end, "clip");
byId("clip").onclick = () => {
  const seg = scene.roles[selected];
  if (seg) play(seg.start, seg.end, "clip");
};
byId("play").onclick = () => {
  if (mode === "idle") play(0, null, "all");
  else {
    halt();
    render();
  }
};
byId("seek").oninput = (e) => {
  halt();
  seekTo(Number(e.target.value));
};
byId("mark").onclick = () => {
  if (selected < 0) return;
  if (marked.has(selected)) marked.delete(selected);
  else marked.add(selected);
  render();
};
audio.onended = () => {
  halt();
  cursor = scene.duration;
  selected = -1;
  render();
};
new ResizeObserver(draw).observe(canvas);
localize();
