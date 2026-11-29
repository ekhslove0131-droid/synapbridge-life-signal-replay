import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createRequire} from "node:module";
import {mkdir, readFile, writeFile} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {channels, frameAt, groupChannels, readChannel, cursorTime} from "./src/data/monitor.ts";
import {formatFeature, researchValue, traceDefinition} from "./src/data/research.ts";
import {initialReplay, replayReducer, restoreReplay} from "./src/data/replay-review.ts";

const require = createRequire(import.meta.url);
const playwrightPath = process.env.PLAYWRIGHT_CORE || require.resolve("playwright-core", {
  paths: [path.dirname(process.execPath), path.dirname(path.dirname(process.execPath)), process.cwd()],
});
const {chromium} = require(playwrightPath);
const app = new URL("./SynapBridge.html", import.meta.url);
const evidence = fileURLToPath(new URL("./evidence/", import.meta.url));
// Recalculate the frozen 60 s OLS example independently from its input observations.
let cross=0,squares=0;
for (let offset=-59;offset<=0;offset++) {
  const centered=offset+29.5;
  cross+=centered*frameAt(offset).current.eda;
  squares+=centered**2;
}
assert.ok(Math.abs(cross/squares-frameAt(0).watch.eda_slope_60)<1e-7);
assert.equal(researchValue("watch","hr_median",30,0).z,null,"Flat reference must withhold z");
assert.equal(researchValue("muse","eeg_1_alpha_rel",60,-20).value,null,"Contact gap must hold EEG");
assert.deepEqual(restoreReplay(undefined),initialReplay,"Older tabs have no monitor field");
const heldWindow = replayReducer(initialReplay,{type:"move",cursor:-20});
const heldReview = replayReducer(heldWindow,{type:"advance"});
assert.equal(heldReview.records[0].signals[2].state,"gap");
const restoredHold = restoreReplay({ ...heldReview, records:[{},...heldReview.records], active:1 });
assert.deepEqual(restoredHold,heldReview,"One unreadable entry must not discard or misidentify the valid frozen review");
const result = {build: createHash("sha256").update(await readFile(app)).digest("hex"), viewports: [], checks: [], errors: [], requests: []};
await mkdir(evidence, {recursive:true});
const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe", headless:true});
result.chrome = browser.version();
try {
  const context = await browser.newContext({locale:"en-US", reducedMotion:"reduce", offline:true});
  const page = await context.newPage();
  page.on("pageerror", e => result.errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") result.errors.push(m.text()); });
  page.on("request", req => {if (/^https?:/.test(req.url())) result.requests.push(new URL(req.url()).hostname);});
  await page.goto(app.href+"?ui=en");
  const button = (name) => page.getByRole("button", {name,exact:true});
  const rows = page.locator(".wm-signal");
  const slider = page.getByRole("slider");
  const shot = async (name) => page.screenshot({path:path.join(evidence,"monitor-"+name+".png"),animations:"disabled"});
  async function assertButtonContrast(targetPage, label) {
    const failures = await targetPage.evaluate(() => {
      function parseRgb(str) {
        const m = str && str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
        if (!m) return null;
        return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
      }
      function lum({ r, g, b }) {
        const f = (c) => {
          const s = c / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      }
      function resolveBg(el) {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          const bg = parseRgb(getComputedStyle(cur).backgroundColor);
          if (bg && bg.a >= 0.5) return bg;
          cur = cur.parentElement;
        }
        return { r: 244, g: 247, b: 248, a: 1 };
      }
      const bad = [];
      for (const btn of document.querySelectorAll("button")) {
        const rect = btn.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0 || getComputedStyle(btn).visibility === "hidden") continue;
        const fg = parseRgb(getComputedStyle(btn).color);
        const bg = resolveBg(btn);
        if (!fg || !bg) continue;
        const l1 = lum(fg), l2 = lum(bg);
        const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        if (ratio < 4.5) {
          bad.push({ text: (btn.innerText || btn.getAttribute("aria-label") || "").trim().slice(0, 40), ratio: Number(ratio.toFixed(2)), fg: getComputedStyle(btn).color, bg: `rgb(${bg.r},${bg.g},${bg.b})` });
        }
      }
      return bad;
    });
    assert.deepEqual(failures, [], `WCAG AA button contrast failure on ${label}: ${JSON.stringify(failures)}`);
  }
  function snapshot() {
    const bbox = (selector) => {const r = document.querySelector(selector).getBoundingClientRect(); return {x:r.x,y:r.y,width:r.width,bottom:r.bottom};};
    return {width:innerWidth,client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,
      mainWidth:document.querySelector("main")?.clientWidth ?? innerWidth,
      matrix:bbox(".wm-matrix-wrap"),rack:bbox(".wm-instrument"),lastRow:bbox(".wm-signal:last-of-type"),side:bbox(".wm-inspect"),nav:bbox(".rail nav"),
      target:document.querySelector(".wm-reveal").getBoundingClientRect().bottom};
  }
  // Move to 11:05:55 (-5s) first for the primary 11:05:55 scene screenshots & layout verification across all viewports
  await button("Back five seconds").click();
  assert.equal(await slider.getAttribute("aria-valuetext"), "11:05:55");
  assert.match(await page.locator(".wordmark").innerText(), /SynapBridge\s+Life/);
  assert.match(await page.title(), /SynapBridge Life/);
  assert.equal(await page.locator(".wm-tile").count(), 14, "Core 12 + 2 Composite derived variable tiles rendered in 7x2 orphan-free grid");
  assert.equal(await page.locator(".wm-callout-110540").count(), 1, "11:05:40–11:06:00 auto-callout banner visible");
  assert.equal(await page.locator(".wm-pop-limit").count(), 3, "Standard +2.0z population dashed line rendered on all 3 traces");
  assert.match(await page.locator(".wm-signal.wm-context").innerText(), /Context only · E01\/E05/);
  assert.match(await page.locator(".wm-clamped-tag").innerText(), /Clamped −7\.5 z/);
  assert.equal(await page.locator(".wm-behavior-card").count(), 4);
  assert.match(await page.locator(".wm-behavior-card").first().innerText(), /Pattern Fit 96%/);
  assert.equal(await page.locator(".wm-step-switcher .wm-step-pill").count(), 4);
  assert.equal((await page.locator(".wm-add-tile").innerText()).includes("+ +"), false);
  assert.equal(await page.locator(".case-switcher-bar").getAttribute("data-active-case"), "EN-05");
  assert.equal(await page.locator(".case-switcher-bar").getAttribute("data-cumstress-tier"), "critical");
  assert.match(await page.locator(".cumstress-kpi-banner").innerText(), /CURRENT CUMULATIVE STRESS LOAD/);
  assert.equal(await page.locator(".case-switcher-select option").count(), 10);
  await page.locator(".hero-kpi-details summary").click();
  assert.equal(await page.locator(".case-switcher-10grid .case-pill-btn").count(), 10);
  assert.match(await page.locator(".case-switcher-10grid").innerText(), /EN-03.*33\/100/);
  assert.match(await page.locator(".case-switcher-10grid").innerText(), /EN-04.*29\/100/);
  assert.match(await page.locator(".case-switcher-10grid").innerText(), /EN-05.*78→93\/100 ★/);
  assert.match(await page.locator(".case-switcher-10grid").innerText(), /KO-05.*78→93\/100 ★/);
  await page.locator(".hero-kpi-details summary").click();
  assert.match(await page.locator(".case-switcher-bar").innerText(), /Literature-Aligned Synthetic Example \(No Real Child PII\)/);
  assert.match(await page.locator(".hero-outcome-col").innerText(), /Macro-F1 48\.8% → 96%/);
  assert.equal(await page.locator(".morning-slicer-panel .morning-win-card").count(), 3);
  assert.equal(await page.locator(".morning-slicer-panel .slicer-divergence-svg").count(), 1);
  assert.equal(await page.locator(".morning-slicer-panel .adapter-artifact-card").count(), 1);
  assert.match(await page.locator(".morning-slicer-panel").innerText(), /T = \+1\.60 z.*w = 1\.45x/);
  await assertButtonContrast(page, "Step 1 Monitor EN");
  for (const [width,height] of [[1536,1024],[1440,900],[1180,800],[1179,800],[901,800],[900,800],[768,1024],[691,800],[690,800],[390,844],[375,667],[320,568]]) {
    await page.setViewportSize({width,height});
    await page.getByRole("heading",{name:"Wearable signal monitor"}).waitFor();
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const layout=await page.evaluate(snapshot);
    if(layout.scroll>width) {
      result.overflow=await page.locator("body *").evaluateAll(els=>els.filter(el=>el.getBoundingClientRect().right>innerWidth+1).slice(0,15).map(el=>el.tagName+"."+el.className));
      await shot("layout-debug");
    }
    assert.equal(layout.client,width);
    assert.equal(layout.scroll,width,"Horizontal overflow at "+width);
    const wmCheck = await page.evaluate(() => {
      const wm = document.querySelector(".wordmark .wordmark-text")?.getBoundingClientRect();
      const pill = document.querySelector(".top > span")?.getBoundingClientRect();
      return {
        singleLine: wm ? wm.height < 36 : false,
        noHeaderCollision: wm && pill ? wm.right <= pill.left + 2 : true,
      };
    });
    assert.equal(wmCheck.singleLine, true, "SynapBridge Life wordmark must stay on a single line at " + width);
    if (width <= 690) {
      assert.equal(wmCheck.noHeaderCollision, true, "SynapBridge Life wordmark must not collide with header controls at " + width);
    }
    assert.equal(await rows.count(),3);
    if (width >= 691) { assert.ok(layout.matrix.width >= .86*layout.mainWidth,"Derived variable tile matrix spans full main width"); }
    if (width >= 1100) { assert.ok(layout.side.x >= layout.rack.x + layout.rack.width - 4,"Desktop split puts trace and behavior differential side by side"); }
    result.viewports.push({width,height,client:layout.client,sideBySide:layout.side.x >= layout.rack.x+layout.rack.width-4,thirdRowBottom:Math.round(layout.lastRow.bottom),revealBottom:Math.round(layout.target)});
    if ([1536,1440,768,375].includes(width)) await shot(String(width));
  }
  // Reset back to 11:06:00 (cursor 0) for the existing sequential test assertions
  await button("Forward five seconds").click();
  assert.equal(await slider.getAttribute("aria-valuetext"), "11:06:00");
  await page.setViewportSize({width:375,height:667});
  assert.equal(await button("Three devices").getAttribute("aria-pressed"),"true");
  assert.deepEqual(await page.locator(".wm-source-name").allTextContents(),["Galaxy Watch","Polar H10","Muse S"]);
  assert.equal(await page.locator(".wm-context a").count(),0);
  assert.equal(await page.getByText("Break requested",{exact:false}).count(),0);
  await button("Freeze signal review").click();
  const frozen=await page.locator(".wm-quote").innerText();
  assert.match(frozen,/11:06:00.*Frozen review/);
  assert.equal(await page.locator("#wm-later").isVisible(),false);
  await button("Reveal later observation").click();
  assert.equal(await page.locator(".wm-quote").innerText(),frozen);
  assert.match(await page.locator("#wm-later").innerText(),/Break requested/);
  assert.match(await page.locator("#wm-later").innerText(),/Activity continued/);
  await button("Watch signals").click();
  assert.equal(await page.locator("#wm-later").isVisible(),false);
  assert.equal(await page.locator(".wm-review .wm-channel-name").innerText(),"Skin conductance");
  for (const [i,id] of groupChannels.watch.entries()) {
    const expected=readChannel(id,0);
    assert.equal((await rows.nth(i).locator(".wm-value").innerText()).trim(),expected.raw.toFixed(channels[id].digits)+" "+channels[id].unit);
  }
  await rows.nth(1).focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  assert.match(await dialog.innerText(),/eda_slope_60/);
  assert.equal(await dialog.locator(".wm-research-value strong").innerText(),"0.01576");
  assert.equal(await dialog.getByRole("link",{name:/Imbiriba/}).getAttribute("href"),"https://doi.org/10.1001/jamanetworkopen.2023.48898");
  await dialog.getByLabel("Lookback").selectOption("30");
  assert.match(await dialog.innerText(),/eda_slope_30/);
  await page.keyboard.press("Escape");
  assert.equal(await rows.nth(1).evaluate(el => el===document.activeElement),true);
  await button("Freeze signal review").click();
  await button("Reveal later observation").click();
  assert.match(await page.locator("#wm-later").innerText(), /11:06:25/);
  await slider.focus();
  await page.keyboard.press("Home");
  assert.equal(await slider.getAttribute("aria-valuetext"),cursorTime(-30));
  assert.equal(await page.locator("#wm-later").isVisible(),false);
  assert.match(await page.locator(".wm-pending").innerText(), /playing with blocks/);
  assert.equal(await page.locator(".wm-signal.wm-review").count(),0);
  for (let i=0;i<2;i++) await button("Forward five seconds").click();
  assert.equal(await page.locator(".wm-gap .wm-value").innerText(),"— g");
  assert.ok((await page.locator(".wm-inspect dl").innerText()).includes("2 / 3"));
  await button("Three devices").click();
  assert.match(await page.locator(".wm-quote").innerText(),/Hold the joint review.*EEG alpha share/);
  assert.equal(await page.locator(".wm-gap .wm-channel-name").innerText(),"EEG alpha share");
  assert.deepEqual(await page.locator(".wm-source-name").allTextContents(),["Galaxy Watch","Polar H10","Muse S"]);
  const shared = groupChannels.devices.map(id=>readChannel(id,-20,id==="eda"?traceDefinition("watch","eda_slope",60):undefined));
  const valid=shared[0].points.filter((_,i)=>shared.every(r=>r.points[i].value!==null)).length;
  assert.match(await page.locator(".wm-inspect dl").innerText(),new RegExp(valid+" / 61"));
  await page.setViewportSize({width:1440,height:900});
  await page.evaluate(()=>window.scrollTo(0,0));
  await shot("quality-hold");
  await slider.focus();
  await page.keyboard.press("End");
  await button("한국어").click();
  assert.equal(await slider.getAttribute("aria-valuetext"),cursorTime(0));
  assert.deepEqual(await page.locator(".wm-channel-name").allTextContents(),["피부전도 기울기","R–R RMSSD","EEG 알파 상대파워"]);
  for (const width of [320,375,768,1440]) {
    await page.setViewportSize({width,height:width<768?667:900});
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const layout=await page.evaluate(snapshot);
    if(layout.scroll>width) {
      result.overflow=await page.locator("body *").evaluateAll(els=>els.filter(el=>el.getBoundingClientRect().right>innerWidth+1).slice(0,15).map(el=>el.tagName+"."+el.className));
      await shot("layout-debug");
    }
    assert.equal(layout.scroll,width);
    const overlap=await rows.evaluateAll(nodes=>nodes.some(node=>{
      const selector = s=>node.querySelector(s).getBoundingClientRect();
      const state=selector(".wm-state"), slope=selector(".wm-slope");
      return slope.x<state.right && slope.right>state.x+1 && slope.top<state.bottom && slope.bottom>state.top;
    }));
    assert.equal(overlap,false,"State and slope overlap at "+width);
    if (width===375 || width===1440) await shot("devices-ko-"+width);
  }
  await button("논문 파생변수").click();
  assert.match(await dialog.innerText(),/Nuske/);
  for (const [family,count] of [["watch",8],["h10",5],["muse",21]]) {
    await dialog.getByLabel("장비").selectOption(family);
    const select=dialog.getByLabel("파생변수",{exact:true});
    const keys=await select.locator("option").evaluateAll(opts=>opts.map(o=>o.value));
    assert.equal(keys.length,count);
    for(const k of keys) {
      await select.selectOption(k);
      for(const seconds of ["30","60","180"]) {
        await dialog.getByLabel("계산 구간").selectOption(seconds);
        assert.match(await dialog.locator(".wm-feature-id").innerText(),new RegExp(k+"_"+seconds));
        assert.equal(await dialog.locator(".wm-research-value strong").innerText(),formatFeature(researchValue(family,k,Number(seconds),0).value));
      }
    }
  }
  await dialog.getByLabel("장비").selectOption("h10");
  assert.match(await dialog.innerText(),/Wu et al/);
  await shot("clinical-research");
  await dialog.getByLabel("파생변수",{exact:true}).selectOption("rr_sdnn");
  await dialog.getByLabel("계산 구간").selectOption("180");
  await button("세 기기 화면에 그리기").click();
  assert.equal(await rows.nth(1).locator(".wm-channel-name").innerText(),"R–R 표준편차");
  const sdnn=researchValue("h10","rr_sdnn",180,0);
  assert.equal(await rows.nth(1).locator(".wm-value").innerText(),sdnn.value.toFixed(2)+" ms");
  await button("전체 채널").click();
  assert.equal(await dialog.locator("section").count(),3);
  assert.match(await dialog.innerText(),/표본 없음/);
  await page.keyboard.press("Escape");
  assert.equal(await button("전체 채널").evaluate(el=>el===document.activeElement),true);
  await page.setViewportSize({width:375,height:667});
  await button("신호 검토 고정").click();
  await button("후속 관찰 열기").click();
  assert.ok(await page.locator("#wm-later").isVisible());
  await page.locator("#wm-later").scrollIntoViewIfNeeded();
  await shot("follow-up-ko");
  assert.match(await page.locator("#wm-later").innerText(),/휴식 요청/);
  await page.getByRole("link",{name:"다음 수업 준비"}).click();
  await page.locator("#focus").waitFor();
  await page.goBack();
  await button("11:06 장면 열기").click();
  await button("이 시각의 근거 묶기").click();
  await page.locator(".bundle").waitFor();
  await button("2. 임계치 보정").click();
  await page.locator(".numbers dd").first().waitFor();
  await page.setViewportSize({width:1440,height:900});
  await page.evaluate(()=>window.scrollTo(0,0));
  await assertButtonContrast(page, "Step 2 Calibration KO");
  // Verify Step 2 slim context bar, top-to-bottom workflow order, and calibration status badge (Preset -> Custom -> Preset)
  assert.equal(await page.locator(".case-switcher-bar").getAttribute("data-hero-mode"), "slim");
  assert.equal(await page.locator(".cal-status-badge").first().getAttribute("data-cal-status"), "preset");
  await page.locator(".label-choice").nth(1).click();
  assert.equal(await page.locator(".cal-status-badge").first().getAttribute("data-cal-status"), "custom");
  await button("부모 라벨 기본값 복원").click();
  assert.equal(await page.locator(".cal-status-badge").first().getAttribute("data-cal-status"), "preset");
  const step2Order = await page.evaluate(() => ({
    slicerY: document.querySelector(".morning-slicer-panel")?.getBoundingClientRect().top ?? 0,
    colsY: document.querySelector(".cols")?.getBoundingClientRect().top ?? 0,
    quantY: document.querySelector(".quant-eval-panel")?.getBoundingClientRect().top ?? 0,
  }));
  assert.ok(step2Order.slicerY < step2Order.colsY && step2Order.colsY < step2Order.quantY, "Step 2 top-to-bottom order must place Slicer -> Observation/Sliders -> Quant Benchmark");
  assert.equal(await page.locator(".morning-slicer-panel .slice-chip").count(), 5);
  assert.match(await page.locator(".quant-eval-panel").innerText(), /48\.8% → 96%/);
  await shot("step2-calibration-1440");
  await button("3. 수업·발달계단").click();
  await page.locator(".verification-loop-panel").waitFor();
  await page.evaluate(()=>window.scrollTo(0,0));
  await assertButtonContrast(page, "Step 3 Learning KO");
  assert.equal(await page.locator(".case-switcher-bar").getAttribute("data-hero-mode"), "slim");
  assert.match(await page.locator(".verification-loop-panel").innerText(), /14:15:00 KST/);
  assert.match(await page.locator(".replayer-lang-meta-bar").innerText(), /화면 표시 언어: 한국어 \(UI: KO\)/);
  assert.match(await page.locator(".verification-loop-panel").innerText(), /1\/3 가설/);
  assert.match(await page.locator(".corpus-replayer-box").innerText(), /문헌 일치 합성 시계열 예시/);
  assert.equal(await page.locator(".replayer-10case-grid .case-pill-btn").count(), 10);
  assert.equal(await page.locator(".replayer-stage-card").count(), 5);
  await page.locator(".replayer-10case-grid").getByRole("button", { name: /KO-05/ }).click();
  assert.equal(await page.locator(".corpus-replayer-box").getAttribute("data-active-case"), "KO-05");
  assert.match(await page.locator(".corpus-replayer-box").innerText(), /서, 선반 위요\?/);
  // Verify Step 3 stage card click seeks directly to stage start tSec (Stage 4 -> 1.80s, Stage 1 -> -3.00s) and sub-segment chip seeks to seg.startSec
  await page.locator(".replayer-stage-card").nth(3).click();
  assert.equal(await page.locator(".corpus-replayer-box").getAttribute("data-active-stage"), "4");
  assert.equal(await page.locator(".corpus-replayer-box").getAttribute("data-cursor-sec"), "1.80");
  const firstSegStart = await page.locator(".acoustic-seg-chip").first().getAttribute("data-seg-start");
  await page.locator(".acoustic-seg-chip").first().click();
  assert.equal(await page.locator(".corpus-replayer-box").getAttribute("data-cursor-sec"), firstSegStart);
  await page.locator(".replayer-stage-card").nth(3).click();
  await button("동기화 재생 정지").click();
  assert.equal(await page.locator(".corpus-replayer-box").getAttribute("data-replay-status"), "idle");
  await page.evaluate(()=>document.querySelector(".corpus-replayer-box")?.scrollIntoView({block:"start"}));
  await shot("step3-learning-staircase-1440");
  await page.locator(".replayer-10case-grid").getByRole("button", { name: /EN-05/ }).click();
  assert.equal(await page.locator(".corpus-replayer-box").getAttribute("data-active-case"), "EN-05");
  await page.locator(".staircase-panel").scrollIntoViewIfNeeded();
  const stair3SpanHeight = await page.locator(".stair-step-num > span").nth(2).evaluate(el => el.getBoundingClientRect().height);
  assert.ok(stair3SpanHeight < 24, "Stair 3 header span must stay on a single line");
  await shot("step3-trajectory-staircase-1440");
  await button("4. 분야별 AI 리포트").click();
  await page.locator(".clear-report-hub").waitFor();
  await page.evaluate(()=>window.scrollTo(0,0));
  await assertButtonContrast(page, "Step 4 Clear Report Tab 2 SLP KO");
  assert.equal(await page.locator(".case-switcher-bar").getAttribute("data-hero-mode"), "slim");
  assert.equal(await page.locator(".action-first-script-box").count(), 1);
  assert.equal(await page.locator(".report-exec-status-pill").getAttribute("data-report-exec-state"), "preset_preview");
  // Verify Step 1-3 context packet banner reflects active case (EN-05)
  assert.equal(await page.locator(".step1to3-context-banner").getAttribute("data-context-case"), "EN-05");
  await button("하이브리드 AI 실시간 리포트 갱신").click();
  await page.locator('.report-exec-status-pill[data-report-exec-state="completed_saved"]').waitFor();
  assert.equal(await page.locator(".report-exec-status-pill").getAttribute("data-report-exec-state"), "completed_saved");
  assert.match(await page.locator(".report-exec-status-pill").innerText(), /오프라인 기본 템플릿 · 기기 로컬 저장됨/);
  await shot("step4-clear-report-1440");

  // (b) Verify all 4 Domain-Specific Report Tabs render in KO without English sentence mixing and meet domain clinical criteria
  for (const [domId, tabName] of [
    ["behavioral_coach", "1. 행동발달 코칭 센터용"],
    ["slp_teacher", "2. 언어치료 · 학습 교사용"],
    ["parent_home", "3. 가정 · 부모 연계용"],
    ["clinical_researcher", "4. 발달·AI 연구단용"],
  ]) {
    await button(tabName).click();
    assert.equal(await page.locator(".clear-report-hub").getAttribute("data-active-domain"), domId);
    const panelTextKo = await page.locator(`[data-domain-panel="${domId}"]`).innerText();
    assert.ok(!/Pre-prompt baseline|Applying Stair|Under <6h fragmented|Combining E01/.test(panelTextKo), `KO domain tab ${domId} must not mix English report sentences`);
    if (domId === "behavioral_coach") {
      assert.match(panelTextKo, /\+3\.1\s*z\/min/, "Behavioral coach tab must cite morning snapshot rate-of-change (+3.1 z/min)");
      assert.match(panelTextKo, /T_i\s*=\s*\+\d\.\d{2}\s*z[\s\S]*w_i\s*=\s*\d\.\d{2}x/, "Behavioral coach tab must cite calibrated adapter parameters T_i and w_i");
    } else if (domId === "slp_teacher") {
      assert.match(panelTextKo, /\[Box\(상자\)\]|\[Shelf\(선반\)\]/, "SLP teacher tab must cite case-specific visual cards");
      assert.match(panelTextKo, /\/lf\//, "SLP teacher tab must cite target phoneme /lf/ for EN-05");
      assert.match(panelTextKo, /5초/, "SLP teacher tab must specify 5-second post-turn recovery wait");
    } else if (domId === "parent_home") {
      assert.ok(
        !/\b(?:Theta\s*ERS|Alpha\s*ERD|RMSSD|Beta\/Alpha)\b|세타|알파파|베타\/알파/i.test(panelTextKo),
        "Parent home tab must never expose neurophysiological jargon (Theta ERS, Alpha ERD, RMSSD, Beta/Alpha)",
      );
    } else if (domId === "clinical_researcher") {
      assert.match(panelTextKo, /E01[\s\S]*E05/, "Clinical researcher tab must cite E01/E05 counter-example");
      assert.match(panelTextKo, /Candidate Phenotype-D/, "Clinical researcher tab must cite Candidate Phenotype-D hypothesis");
    }
  }

  // Test Contextual Gemini Consultation in KO mode (3-part actionable coaching structure)
  await page.getByTestId("gemini-consult-submit").click();
  await page.locator(".gemini-consult-result").waitFor();
  const consultKoText = await page.locator(".consult-answer-text").innerText();
  assert.ok(/[가-힣]/.test(consultKoText), "Gemini consultation in KO mode must respond in Korean");
  assert.ok(!/Based on Cumulative Stress|Pre-prompt baseline/.test(consultKoText), "Gemini consultation in KO mode must not mix English sentences");
  assert.match(consultKoText, /78→93\/100/, "Consultation must cite active case biometric/stress metrics");
  assert.match(consultKoText, /\[Box\(상자\)\]|\[Shelf\(선반\)\]/, "Consultation must include visual card protocol & script");
  assert.match(consultKoText, /지적하지 마세요|마세요/, "Consultation must include counter-productive pitfall to avoid");

  await page.locator(".candidate-phenotype-box").waitFor();
  const jsonTextKo = await page.locator(".json-vector-preview").innerText();
  assert.ok(jsonTextKo.includes('"schema": "synapbridge.life.hybrid.v2"'), "Sanitized vector must use synapbridge.life.hybrid.v2 schema");
  assert.ok(jsonTextKo.includes('"product": "SynapBridge Life"'), "Sanitized vector must include SynapBridge Life product field");
  assert.ok(jsonTextKo.includes('"freeTextStrippedOnDevice": true'), "Sanitized vector must mark freeTextStrippedOnDevice");
  assert.ok(jsonTextKo.includes('"step1DailyMonitor"'), "Sanitized vector must include step1DailyMonitor context");
  assert.ok(jsonTextKo.includes('"verifiedClinicalFacts"'), "Sanitized vector must include verifiedClinicalFacts block");
  assert.ok(jsonTextKo.includes('"morningSlice"'), "verifiedClinicalFacts must include morningSlice");
  assert.ok(jsonTextKo.includes('"refusalAndAttentionCheck"'), "verifiedClinicalFacts must include refusalAndAttentionCheck");
  assert.ok(jsonTextKo.includes('"isolatedBottleneck"'), "verifiedClinicalFacts must include isolatedBottleneck");
  assert.ok(jsonTextKo.includes('"prescribedStair"'), "verifiedClinicalFacts must include prescribedStair");
  assert.ok(jsonTextKo.includes('"verdict": "REFUSAL_RULED_OUT"'), "EN-05 verifiedClinicalFacts must rule out pre-prompt refusal");
  assert.ok(jsonTextKo.includes('"stage1Digest"'), "Sanitized vector must include stage1Digest pipeline link");
  assert.match(jsonTextKo, /prefer_on_device/i, "Sanitized vector must report PREFER_ON_DEVICE");
  assert.match(jsonTextKo, /only_in_cloud/i, "Sanitized vector must report ONLY_IN_CLOUD");
  assert.ok(jsonTextKo.includes("coaching_snapshots"), "Sanitized vector must report Firestore coaching_snapshots collection");
  assert.ok(jsonTextKo.includes("population_threshold_z"), "Sanitized vector must report Remote Config population_threshold_z");
  assert.ok(!jsonTextKo.includes("parentNote"), "Sanitized vector must not leak parentNote");
  await assertButtonContrast(page, "Step 4 Clear Report Tab 4 Researcher KO");
  await shot("step4-researcher-routing-1440");

  // (c) Verify changing case in top switcher dynamically updates Step 4 Context Packet & 4-Domain Reports
  await page.locator(".case-switcher-select").selectOption("KO-02");
  assert.equal(await page.locator(".step1to3-context-banner").getAttribute("data-context-case"), "KO-02");
  assert.ok((await page.locator(".json-vector-preview").innerText()).includes('"caseProfileId": "KO-02"'), "Step 4 context packet must dynamically update to KO-02");
  await page.locator(".case-switcher-select").selectOption("EN-05");
  assert.equal(await page.locator(".step1to3-context-banner").getAttribute("data-context-case"), "EN-05");

  // (a) Switch to EN mode and assert ZERO Hangul across all 4 domain tabs, consultation result, and Steps 1-3
  await button("EN").click();
  const assertZeroHangulInEnMode = async (stepLabel) => {
    const bodyTextEn = await page.evaluate(() => document.body.innerText.replace(/한국어/g, ""));
    const hangulMatch = bodyTextEn.match(/[가-힣]+/g);
    assert.equal(hangulMatch, null, `${stepLabel} in EN mode must not contain any Korean text, found: ${hangulMatch?.join(", ")}`);
  };
  const jsonTextEn = await page.locator(".json-vector-preview").innerText();
  assert.ok(!/[가-힣]/.test(jsonTextEn), "Sanitized English JSON vector must not contain Korean characters");
  await assertZeroHangulInEnMode("Step 4 Tab 4 Clinical Research");
  await button("1. Behavioral Coaching Center").click();
  await assertZeroHangulInEnMode("Step 4 Tab 1 Behavioral Coaching");
  await button("2. SLP & Classroom Teacher").click();
  await assertZeroHangulInEnMode("Step 4 Tab 2 SLP & Teacher");
  await button("3. Home & Parent Guide").click();
  await assertZeroHangulInEnMode("Step 4 Tab 3 Home & Parent");
  await button("4. Clinical & AI Research").click();
  await assertButtonContrast(page, "Step 4 Clear Report Tab 4 EN");
  await shot("step4-researcher-routing-en-1440");
  await button("3. Speech & Staircase").click();
  await page.evaluate(()=>window.scrollTo(0,0));
  await assertZeroHangulInEnMode("Step 3 Learning Moment");
  assert.equal(await page.locator(".record > p").first().innerText(), "Question repeated");
  assert.match(await page.locator(".corpus-replayer-box").innerText(), /Literature-Aligned Synthetic Example \(No Real Child PII\)/);
  assert.match(await page.locator(".corpus-replayer-box").innerText(), /Put the red block in the box, then place the blue block on the shelf\./);
  assert.match(await page.locator(".corpus-replayer-box").innerText(), /\.\.\. um \.\.\. on the sh-shef\?/);
  assert.match(await page.locator(".corpus-replayer-box").innerText(), /Background CumStress 78\/100/);
  assert.match(await page.locator(".corpus-replayer-box").innerText(), /CumStress Escalates 78→93/);
  assert.ok(!(await page.locator(".corpus-replayer-box").innerText()).includes("74/100"), "Stage 1 must not show 74/100");
  assert.ok(!(await page.locator(".corpus-replayer-box").innerText()).includes("86/100"), "Stage 5 must not show 86/100");
  await button("Play Child Utterance & Biosignals").click();
  await page.waitForTimeout(250);
  await button("Stop Replay").click();
  await page.locator(".replayer-stage-card").nth(2).click();
  assert.equal(await page.locator(".corpus-replayer-box").getAttribute("data-active-stage"), "3");
  assert.equal(await page.locator(".corpus-replayer-box").getAttribute("data-cursor-sec"), "0.50");
  await button("Stop Replay").click();
  assert.equal(await page.locator(".corpus-replayer-box").getAttribute("data-replay-status"), "idle");
  await assertButtonContrast(page, "Step 3 Learning EN");
  await page.evaluate(()=>document.querySelector(".corpus-replayer-box")?.scrollIntoView({block:"start"}));
  await shot("step3-replayer-en-1440");
  await page.locator(".staircase-panel").scrollIntoViewIfNeeded();
  await shot("step3-trajectory-staircase-en-1440");
  await updateStep5(page);
  async function updateStep5() {}
  await button("2. Calibrate Adapter").click();
  await page.evaluate(()=>window.scrollTo(0,0));
  await assertZeroHangulInEnMode("Step 2 Personalization");
  await assertButtonContrast(page, "Step 2 Calibration EN");
  await shot("step2-calibration-en-1440");
  await page.locator(".quant-eval-panel").scrollIntoViewIfNeeded();
  await shot("step2-quant-eval-en-1440");
  await button("1. Daily Monitor").click();
  await assertZeroHangulInEnMode("Step 1 Monitor");
  // Verify open-source product UI purification (zero contest/judge/internal enum prose leaked)
  const enFullText = await page.evaluate(() => document.body.innerText);
  assert.ok(!/Judge Default|Primary Judge|심사 기본값|#BuildHybridAI/i.test(enFullText), "UI must not expose contest/judge meta labels");
  await button("한국어").click();
  const koFullText = await page.evaluate(() => document.body.innerText);
  assert.ok(!/Judge Default|Primary Judge|심사 기본값|#BuildHybridAI/i.test(koFullText), "KO UI must not expose contest/judge meta labels");

  // Integrated E2E Scenario: KO-03 selection -> default 8h sleep -> custom calibration -> report & consultation -> same-case recalibration -> EN-01 switch cleanup -> mobile 320px control usability
  await page.locator(".case-switcher-select").selectOption("KO-03");
  await button("2. 임계치 보정").click();
  assert.equal(await button("평소 수면 (8시간)").getAttribute("aria-pressed"), "true", "KO-03 default sleep modifier must be normal_8h");
  // Custom calibrate KO-03: adjust Watch EDA threshold slider (nth 0) to 1.45 and Muse Theta threshold slider (nth 5) to 1.5
  const calSliders = page.locator('.cal-sliders input[type="range"]');
  const setRangeValue = async (sliderLoc, valStr) => {
    await sliderLoc.evaluate((el, v) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
      setter?.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }, valStr);
  };
  await setRangeValue(calSliders.nth(0), "1.45");
  await setRangeValue(calSliders.nth(5), "1.5");
  assert.equal(await page.locator(".cal-status-badge").first().getAttribute("data-cal-status"), "custom");
  assert.match(await page.locator(".slim-carry-chip").innerText(), /EDA T=\+1\.45z/);
  assert.match(await page.locator(".adapter-sig-chip.chip-active-primary").innerText(), /T = \+1\.45 z/);
  assert.match(await page.locator(".adapter-sig-chip.chip-active-cortical").innerText(), /T = \+1\.50 z/);

  // Move to Step 4: verify Stage 3 peak Theta for KO-03 (+1.84z, not +0.56z) and custom thresholds in banner & JSON packet
  await button("4. 분야별 AI 리포트").click();
  assert.match(await page.locator(".step1to3-context-banner").innerText(), /EDA T=\+1\.45z[\s\S]*세타 T=\+1\.50z/);
  assert.match(await page.locator(".step1to3-context-banner").innerText(), /③세타\+1\.84z/);
  await button("4. 발달·AI 연구단용").click();
  const ko03Vec1 = await page.locator(".json-vector-preview").innerText();
  assert.match(ko03Vec1, /"stage3SilenceThetaZ": 1\.84/);
  assert.match(ko03Vec1, /"edaThresholdZ": 1\.45/);
  assert.match(ko03Vec1, /"thetaThresholdZ": 1\.5/);

  // Generate report & consultation on KO-03
  await button("하이브리드 AI 실시간 리포트 갱신").click();
  await page.locator('.report-exec-status-pill[data-report-exec-state="completed_saved"]').waitFor();
  await page.getByTestId("gemini-consult-submit").click();
  await page.locator('.gemini-consult-result[data-consult-case="KO-03"]').waitFor();

  // Same-case recalibration on KO-03: go back to Step 2, change EDA threshold to 1.35, return to Step 4 -> stale report/consult cleared & new value propagated
  await button("2. 임계치 보정").click();
  await setRangeValue(calSliders.nth(0), "1.35");
  await button("4. 분야별 AI 리포트").click();
  assert.equal(await page.locator(".report-exec-status-pill").getAttribute("data-report-exec-state"), "preset_preview", "Recalibrating same case must invalidate stale liveReport cache");
  assert.equal(await page.locator(".gemini-consult-result").count(), 0, "Recalibrating same case must clear stale consultation card");
  assert.match(await page.locator(".step1to3-context-banner").innerText(), /EDA T=\+1\.35z/);
  assert.match(await page.locator(".json-vector-preview").innerText(), /"edaThresholdZ": 1\.35/);

  // Re-run consultation on KO-03, then switch case to EN-01 -> verify consultation result, input, and Firestore docId reset cleanly
  await page.getByTestId("gemini-consult-submit").click();
  await page.locator('.gemini-consult-result[data-consult-case="KO-03"]').waitFor();
  await page.locator(".case-switcher-select").selectOption("EN-01");
  assert.equal(await page.locator(".gemini-consult-result").count(), 0, "Switching to EN-01 must remove previous KO-03 consultation card");
  assert.equal(await page.locator(".consult-input").inputValue(), "", "Switching to EN-01 must clear consultation question input");
  assert.match(await page.locator(".hb-firestore").innerText(), /snap_en-01_pre_meltdown/);

  // Mobile 320px Step 2 control usability check (all range inputs >= 60px wide, CTA no horizontal overflow)
  await button("2. 임계치 보정").click();
  await page.setViewportSize({width:320,height:667});
  const mobileStep2Metrics = await page.evaluate(() => {
    const inputs = [...document.querySelectorAll('.cal-sliders input[type="range"]')];
    const minInputWidth = Math.min(...inputs.map((el) => el.getBoundingClientRect().width));
    const ctaBtn = document.querySelector(".step2-apply-bar .btn.primary");
    const ctaRight = ctaBtn ? ctaBtn.getBoundingClientRect().right : 0;
    return {
      inputCount: inputs.length,
      minInputWidth,
      ctaRight,
      docScrollWidth: document.documentElement.scrollWidth,
    };
  });
  assert.ok(mobileStep2Metrics.inputCount >= 11, "Step 2 must render all calibration sliders");
  assert.ok(mobileStep2Metrics.minInputWidth >= 60, `Step 2 sliders at 320px must be >= 60px wide, got ${mobileStep2Metrics.minInputWidth}`);
  assert.ok(mobileStep2Metrics.ctaRight <= 320.5, `Step 2 primary CTA at 320px must not overflow viewport, got right=${mobileStep2Metrics.ctaRight}`);
  assert.equal(mobileStep2Metrics.docScrollWidth, 320, "Step 2 at 320px must have zero horizontal document overflow");
  await page.locator(".case-switcher-select").selectOption("EN-05");

  await button("4. 분야별 AI 리포트").click();
  await page.setViewportSize({width:375,height:667});
  await page.getByRole("searchbox").fill("zz-demo-empty");
  await page.getByText("일치하는 기록이 없습니다.",{exact:true}).waitFor();
  await button("1. 일상 관찰").click();
  await page.getByRole("heading",{name:"웨어러블 신호 모니터"}).waitFor();
  const touchContext = await browser.newContext({locale:"en-US",offline:true,viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  const touch = await touchContext.newPage();
  touch.on("pageerror", e=>result.errors.push(e.message));
  touch.on("request",r=>{if (/^https?:/.test(r.url())) result.requests.push(new URL(r.url()).hostname);});
  await touch.goto(app.href+"?ui=en");
  await touch.getByRole("button",{name:"Three devices",exact:true}).tap();
  await touch.getByRole("button",{name:"Back five seconds",exact:true}).tap();
  assert.equal(await touch.getByRole("slider").getAttribute("aria-valuetext"),cursorTime(-5));
  await touch.getByRole("button",{name:"Freeze signal review",exact:true}).tap();
  await touch.getByRole("button",{name:"Reveal later observation",exact:true}).tap();
  assert.equal(await touch.locator("#wm-later").isVisible(),true);
  await touch.getByRole("button",{name:"All channels",exact:true}).tap();
  await touch.getByRole("dialog").waitFor();
  await touch.getByRole("button",{name:"Close",exact:true}).tap();
  assert.equal(await touch.getByRole("dialog").count(),0);
  assert.equal(await touch.evaluate(()=>document.documentElement.scrollWidth),390);
  await touchContext.close();
  // Reproduce the six reported regressions in a clean tab using the normal UI.
  const qa = await context.newPage();
  qa.on("pageerror",e=>result.errors.push(e.message));
  qa.on("request",r=>{if (/^https?:/.test(r.url())) result.requests.push(new URL(r.url()).hostname);});
  await qa.goto(app.href+"?ui=en");
  const press = name => qa.getByRole("button",{name,exact:true}).click();
  const qaRows = qa.locator(".wm-signal");
  const qaDialog = qa.getByRole("dialog");
  const qaCursor = qa.getByRole("slider");
  const reviewText = () => qa.locator(".wm-quote").innerText();
  const readingsText = () => qaRows.allInnerTexts();
  await qaRows.nth(1).click();
  assert.match(await qaDialog.locator(".wm-detail > dl").innerText(),/−10.0 z[\s\S]*State\s+Below \+2 z/);
  await press("Close");
  assert.match(await qa.locator(".wm-legend").innerText(),/Below \+2 z/);
  await press("Freeze signal review");
  const firstReview = await reviewText();
  const initialSignals = await readingsText();
  await qaRows.nth(2).click();
  await press("Plot in three-device view");
  assert.deepEqual(await readingsText(),initialSignals);
  assert.equal(await reviewText(),firstReview);
  await press("Reveal later observation");
  assert.match(await qa.locator("#wm-later").innerText(), /25 seconds after.*11:06:00/);
  await press("Back five seconds");
  await press("Freeze signal review");
  const secondReview = await reviewText();
  const secondSignals = await readingsText();
  await press("Reveal later observation");
  await press("4. Hybrid AI Reports");
  assert.equal(await qa.locator(".historyrow").filter({hasText:"Frozen signal review"}).count(),2);
  await press("1. Daily Monitor");
  assert.equal(await reviewText(),secondReview);
  assert.deepEqual(await readingsText(),secondSignals);
  assert.match(await qa.locator("#wm-later").innerText(),/30 seconds after.*11:05:55/);
  await qa.reload();
  await qa.getByRole("heading",{name:"Wearable signal monitor"}).waitFor();
  assert.equal(await reviewText(),secondReview);
  assert.deepEqual(await readingsText(),secondSignals);
  assert.equal(await qa.locator("#wm-later").isVisible(),true);
  await qaCursor.focus();
  await qa.keyboard.press("Home");
  await press("Freeze signal review");
  await press("Reveal later observation");
  assert.match(await qa.locator("#wm-later").innerText(),/55 seconds after.*11:05:30/);
  await press("4. Hybrid AI Reports");
  const firstRow = qa.locator(".historyrow").filter({hasText:"11:06:00"});
  assert.match(await firstRow.innerText(),/R–R RMSSD 60 s/);
  await firstRow.click();
  assert.equal(await reviewText(),firstReview);
  assert.deepEqual(await readingsText(),initialSignals);
  assert.equal(await qa.locator("#wm-later").isVisible(),false);
  await qaRows.nth(1).click();
  await qaDialog.getByLabel("Derived variable",{exact:true}).selectOption("rr_sdnn");
  await qaDialog.getByLabel("Lookback",{exact:true}).selectOption("180");
  await press("Plot in three-device view");
  await press("Freeze signal review");
  await press("4. Hybrid AI Reports");
  const sameTime = qa.locator(".historyrow").filter({hasText:"11:06:00"});
  assert.equal(await sameTime.count(),2);
  const sdnnRecord = sameTime.filter({hasText:"R–R standard deviation 180 s"});
  assert.match(await sdnnRecord.innerText(),/Follow-up unopened/);
  await sdnnRecord.click();
  assert.match(await qaRows.nth(1).innerText(),/R–R standard deviation/);
  await press("Watch signals");
  assert.match(await qaRows.first().innerText(),/Research median 82.19 bpm.*4.286%/);
  assert.match(await qa.locator(".wm-columns").innerText(),/Display z/);
  await qaRows.first().click();
  assert.match(await qaDialog.locator(".wm-facts").innerText(),/Robust deviation\s+— z/);
  assert.match(await qaDialog.locator(".wm-detail > dl").innerText(),/Illustrative display center \/ scale\s+83 \/ 5 bpm/);
  await press("Close");
  await press("Review the 11:06 Korean record");
  for (const value of ["Demo revision A","Demo revision B"]) {
    await press("Edit response");
    await qa.locator("textarea").fill(value);
    await press("Save in this tab");
  }
  await press("4. Hybrid AI Reports");
  await qa.locator(".historyrow").filter({hasText:"Demo revision A"}).click();
  assert.equal(await qaDialog.locator(".record p").innerText(),"Demo revision A");
  await press("Open current record");
  assert.equal(await qa.locator(".record > p").first().innerText(),"Demo revision B");
  await qa.close();
  // The reference and the actual screen are shown at the same scale. The original PNG stays untouched.
  const comparison=await context.newPage();
  const targets=[new URL("./wearable-monitor-concept-v1.png",import.meta.url),path.join(evidence,"monitor-1536.png")];
  const figures=await Promise.all(targets.map(async (target,index)=>{
    const bytes=await readFile(target);
    return '<figure><figcaption>'+["Approved reference","Implemented screen · Chrome"][index]+'</figcaption><img width="768" height="512" src="data:image/png;base64,'+bytes.toString("base64")+'"></figure>';
  }));
  await comparison.setViewportSize({width:1536,height:552});
  await comparison.setContent('<html lang="en"><style>*{box-sizing:border-box}body{margin:0;display:flex;background:#101416;color:#eee;font:600 17px system-ui}figure{width:50%;margin:0}figcaption{height:40px;padding:8px 16px}img{display:block;width:100%}</style>'+figures.join("")+'</html>');
  await comparison.locator("img").evaluateAll(images=>Promise.all(images.map(img=>img.decode())));
  await comparison.screenshot({path:path.join(evidence,"monitor-reference-comparison.png")}); await comparison.close();
  assert.deepEqual(result.errors,[]); assert.deepEqual(result.requests,[]);
  result.checks.push("Paper links, results, calculation windows and all 102 derived variables across three device families", "Verified responsive breakpoints, 3 simultaneous traces, cursor controls, review threshold crossing, data gaps and shared coverage",
    "Three devices open first. Freeze the signal review before revealing two synthetic outcomes. Switching view starts a new draft. Missing data holds the joint review.",
    "Six bug regressions: frozen history and reload, one-sided status, 25/30/55 s follow-up intervals, named heart-rate references, historical vs current revision, identical Muse plot preserves percent and freeze",
    "Channel details, later observation reveal/reset, three-source inventory, EN/KO switch, keyboard and dialog focus restoration",
    "Lesson planner, observation evidence, personalization, history and return to monitor all navigable offline",
    "390 x 844 touch emulation: device switch, rewind, reveal and channel dialog open/close");
  result.ok=true;
} catch(error) {
  result.ok=false; result.failure=String(error.stack).slice(0,1400); process.exitCode=1;
} finally {
  await browser.close(); await writeFile(path.join(evidence,"monitor-e2e.json"), JSON.stringify(result,null,2)+"\n");
  console.log(JSON.stringify(result));
}
