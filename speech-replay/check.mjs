import assert from "node:assert/strict";
import { openChrome } from "../showcase/tools/browser.mjs";
import { writeFile } from "node:fs/promises";

const chrome = await openChrome("speech-design");
const result = {
  chrome: chrome.browser.version(),
  requests: 0,
  errors: [],
  checks: [],
};
const file = new URL("SpeechReplay.html", import.meta.url).href;
async function pageFor(locale) {
  const context = await chrome.browser.newContext({ locale });
  const page = await context.newPage();
  page.on("pageerror", (error) => result.errors.push(error.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) result.requests++;
  });
  return page;
}
try {
  const p = await pageFor("en-US");
  await p.setViewportSize({ width: 1240, height: 940 });
  await p.goto(file);
  const region = (id) => p.locator("#" + id);
  const text = (id) => region(id).innerText();
  const lang = () => p.locator("html").getAttribute("lang");
  await p.waitForFunction(
    () => document.querySelector("audio").readyState >= 2,
  );
  assert.equal(await lang(), "en");
  assert.equal(await region("audio").evaluate((a) => a.duration), 20);
  assert.match(await text("quote"), /On the shelf/);
  assert.match(await text("points"), /11:06:00 · 0.787/);
  assert.match(await text("pause"), /1.8 s/);
  for (const focus of ["sounds", "meaning", "choice", "unknown"]) {
    await region("focus").selectOption(focus);
    assert.ok(
      (await text("activity")).length > 30 &&
        (await text("outcome")).length > 30,
    );
  }
  await region("focus").selectOption("sounds");
  assert.match(await text("activity"), /final \/lf\//);
  await region("teacherNote").fill("Compare the same word in two contexts.");
  await region("mark").click();
  await region("clip").click();
  await p.waitForFunction(
    () => document.querySelector("audio").currentTime > 10.2,
  );
  await p.waitForFunction(() => document.querySelector("audio").paused);
  assert.ok(await region("audio").evaluate((a) => a.currentTime < 13.5));
  await region("ko").click();
  assert.equal(await lang(), "ko");
  assert.match(await text("quote"), /On the shelf/);
  assert.match(await text("activity"), /어말 \/lf\//);
  assert.equal(await region("mark").getAttribute("aria-pressed"), "true");
  assert.equal(
    await region("teacherNote").inputValue(),
    "Compare the same word in two contexts.",
  );
  await region("save").click();
  await p.reload();
  assert.equal(await lang(), "ko");
  assert.equal(await region("focus").inputValue(), "sounds");
  assert.match(await text("saved"), /저장했습니다/);
  const plan = await p.evaluate(() =>
    JSON.parse(
      localStorage.getItem(
        Object.keys(localStorage).find((k) =>
          k.startsWith("synapbridge-plan-v1-en"),
        ),
      ),
    ),
  );
  assert.equal(plan.turn.text, "On the shelf?");
  assert.match(plan.prompts.en[1], /final \/lf\//);
  assert.match(plan.prompts.ko[2], /끝소리/);
  assert.deepEqual(
    plan.watch.during.map((v) => v.value),
    [0.787],
  );
  assert.equal(plan.watch.before.t, 5);
  assert.equal(plan.watch.after.t, 15);
  await p.locator(".utterance").first().click();
  assert.match(await text("points"), /표본이 없습니다/);
  await region("play").click();
  await p.waitForFunction(
    () => document.querySelector("audio").currentTime > 0.1,
  );
  assert.ok(await region("audio").evaluate((a) => a.currentTime < 4));
  await region("play").click();
  await region("en").click();
  await p.locator(".utterance").nth(1).click();
  await region("focus").scrollIntoViewIfNeeded();
  await p.screenshot({ path: "speech-desktop.png", fullPage: true });
  await region("other").click();
  assert.equal(await lang(), "en");
  assert.match(await text("quote"), /선반 위요/);
  assert.equal(await region("focus").inputValue(), "unknown");
  assert.equal(await region("teacherNote").inputValue(), "");
  await region("focus").selectOption("sounds");
  assert.match(await text("activity"), /ㄴ/);
  await region("ko").click();
  assert.match(await text("activity"), /받침 ㄴ/);
  await region("save").click();
  await p.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await region("other").click();
  assert.equal(await lang(), "ko");
  assert.equal(await region("teacherNote").inputValue(), plan.note);
  result.checks.push(
    "English and Korean source recordings remain independent of interface language",
    "Four teacher-selected questions, their activities and observation criteria",
    "Saved original turn, before/during/after samples and separate plan per lesson",
    "20s playback, clipped replay, source sample gap, 390px layout",
  );
  for (const [browserLocale, expected] of [
    ["ko-KR", "ko"],
    ["fr-FR", "en"],
  ]) {
    const q = await pageFor(browserLocale);
    await q.goto(file);
    assert.equal(await q.locator("html").getAttribute("lang"), expected);
    assert.match(await q.locator("#quote").innerText(), /On the shelf/);
    await q.goto(new URL("../SynapBridge.html", import.meta.url).href);
    await q.locator("canvas").first().waitFor();
    assert.equal(await q.locator("html").getAttribute("lang"), expected);
    await q.locator("a[href*='SpeechReplay.html']").click();
    assert.equal(await q.locator("html").getAttribute("lang"), expected);
    await q.context().close();
  }
  result.checks.push(
    "Main app and review automatically select Korean for ko-KR and fall back to English for fr-FR; links preserve UI choice",
  );
  assert.equal(result.requests, 0);
  assert.deepEqual(result.errors, []);
  await writeFile("check.json", JSON.stringify(result, null, 2));
  console.log(result);
} finally {
  await chrome.close();
}
