import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import os from "node:os";
import { openChrome } from "./showcase/tools/browser.mjs";
import { createDemoDataset, demoTime } from "./src/data/demo.ts";

const mode = process.argv[2] ?? "ui";
if (!["ui", "device"].includes(mode)) throw Error("Use ui or device");
await mkdir("evidence", { recursive: true });
const receipt = {
  mode,
  build: createHash("sha256")
    .update(await readFile("SynapBridge.html"))
    .digest("hex"),
  checks: [],
  errors: [],
  network: [],
  ok: false,
};
const chrome = await openChrome(
  mode === "device" ? "nano" : "design-ui",
  mode === "device" ? process.argv[3] : undefined,
);
receipt.chrome = chrome.browser.version();
try {
  if (mode === "ui") {
    const ref = await chrome.context.newPage();
    await ref.route(/^https?:/, (r) => r.abort());
    await ref.goto(
      pathToFileURL(
        path.join(os.homedir(), "Downloads", "SynapBridge_React_Preview.html"),
      ).href,
    );
    await ref.locator("canvas").first().waitFor();
    receipt.referenceTitle = await ref.title();
    await ref.close();
  }
  const p = await chrome.context.newPage();
  p.on("request", (r) => {
    if (/^https?:/.test(r.url()))
      receipt.network.push({
        method: r.method(),
        host: new URL(r.url()).hostname,
      });
  });
  p.on("pageerror", (e) => receipt.errors.push(e.message));
  await p.setViewportSize({ width: 1536, height: 1024 });
  const base = pathToFileURL(path.resolve("SynapBridge.html")).href;
  await p.goto(base + "?ui=en");
  const click = async (label) =>
    p.getByRole("button", { name: label, exact: true }).click();
  const shot = async (name) =>
    p.screenshot({ path: "evidence/" + name + ".png", fullPage: false });
  const fits = async () =>
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "Horizontal overflow",
    );
  await p.locator("canvas").first().waitFor();
  if (mode === "ui") {
    assert.equal(await p.locator("html").getAttribute("lang"), "en");
    await p
      .getByRole("link", { name: "Plan the next lesson", exact: true })
      .waitFor();
    await fits();
    await shot("today-en");
  }
  await click("한국어");
  if (mode === "ui") {
    await shot("today-ko");
  }
  await click("11:06 장면 열기");
  await click("이 시각의 근거 묶기");
  if (mode === "device") {
    const session = await chrome.context.newCDPSession(p);
    await session.send("Network.enable");
    await session.send("Network.emulateNetworkConditions", {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    receipt.online = await p.evaluate(() => navigator.onLine);
    assert.equal(receipt.online, false);
    await click("이 기기에서 설명하기");
    await p.waitForFunction(
      () =>
        document.querySelector("[data-source=on_device]") ||
        document.querySelector(".bundle [role=status]"),
      null,
      { timeout: 150000 },
    );
    const output = p.locator("[data-source=on_device]");
    assert.equal(await output.count(), 1, "Local SDK response unavailable");
    receipt.source = await output.getAttribute("data-source");
    receipt.text = await output.locator("p").innerText();
    await shot("moment-on-device");
    receipt.checks.push(
      "Offline English SDK response on the selected synthetic window",
    );
  } else {
    await p.addInitScript(() =>
      Object.defineProperty(window, "LanguageModel", {
        value: undefined,
        configurable: true,
      }),
    );
    await p.reload();
    await click("이 기기에서 설명하기");
    await p.locator(".bundle [role=status]").waitFor();
    await click("확장 설명에 보낼 범위 보기");
    assert.ok(
      (await p.getByRole("dialog").innerText()).includes("전송 기능 미연결"),
    );
    await p.keyboard.press("Escape");
    receipt.checks.push(
      "Unsupported local model retains evidence; no automatic transfer",
    );
    await click("반응 수정");
    await p.locator("textarea").fill("파란 블록을 가리킴 — 합성 메모");
    await p
      .getByRole("dialog")
      .getByRole("button", { name: "English", exact: true })
      .click();
    assert.equal(
      await p.locator("textarea").inputValue(),
      "파란 블록을 가리킴 — 합성 메모",
    );
    await click("Save in this tab");
    await p.getByText(/The record changed/).waitFor();
    await click("Build evidence card");
    assert.ok(
      (await p.locator(".bundle").innerText()).includes("파란 블록을 가리킴"),
    );
    await click("Preview scope for an expanded explanation");
    const consent = await p.getByRole("dialog").innerText();
    assert.ok(!consent.includes("파란 블록"));
    assert.ok(consent.includes("unverified"));
    await p.keyboard.press("Escape");
    assert.equal(
      await p.evaluate(() =>
        document.activeElement?.textContent?.includes("Preview scope"),
      ),
      true,
    );
    await click("Confirm observation");
    await p.reload();
    assert.ok(
      await p
        .getByRole("button", { name: "Observation confirmed" })
        .isDisabled(),
    );
    assert.ok(
      (await p.locator(".record").innerText()).includes("질문을 다시 물음"),
    );
    receipt.checks.push(
      "KO/EN draft preserved; edits invalidate the card; original and revision survive reload; native Escape returns focus",
    );
    await shot("learning-en");
    await click("Personalization");
    await click("Quality hold · 11:04");
    assert.deepEqual(await p.locator(".numbers dd").allTextContents(), [
      "—",
      "—",
    ]);
    assert.equal(await p.locator(".jump").count(), 0);
    await click("Difference · 11:06");
    const pair = createDemoDataset().comparisonSeries.points.find(
      (point) => point.at === demoTime("11:06:30"),
    );
    assert.deepEqual(await p.locator(".numbers dd").allTextContents(), [
      pair.reference.toFixed(3),
      pair.estimate.toFixed(3),
    ]);
    assert.equal(await p.locator(".jump").count(), 2);
    assert.ok(
      (await p.locator(".numbers dd").allTextContents()).every((v) =>
        /^\d\.\d{3}$/.test(v),
      ),
    );
    await p.setViewportSize({ width: 768, height: 1024 });
    await fits();
    await shot("personalization-tablet");
    await p.locator(".jump").first().click();
    assert.ok((await p.locator(".record").innerText()).includes("11:06"));
    await click("History");
    await p.getByRole("searchbox").fill("absent-string");
    await p.getByText("No matching records.").waitFor();
    await p.getByRole("searchbox").fill("파란 블록");
    await p.locator(".historyrow").first().click();
    assert.ok((await p.locator(".record").innerText()).includes("파란 블록"));
    await click("Open current record");
    await p.setViewportSize({ width: 390, height: 844 });
    await click("한국어");
    await fits();
    await p.evaluate(() => window.scrollTo(0, 0));
    await shot("learning-mobile");
    await p.getByRole("button", { name: /이 시각에 상황 남기기/ }).click();
    await p.locator("textarea").fill("합성메모".repeat(100));
    await click("이 탭에 저장");
    await fits();
    receipt.checks.push(
      "Paired difference and null gap; interval-bound links; history search; 1536/768/390 px; long note wrapping",
    );
  }
  assert.deepEqual(receipt.errors, []);
  assert.deepEqual(receipt.network, []);
  receipt.ok = true;
} catch (error) {
  receipt.failure = String(error.message).slice(0, 700);
  process.exitCode = 1;
} finally {
  await chrome.close();
  await writeFile(
    "evidence/" + mode + ".json",
    JSON.stringify(receipt, null, 2),
  );
  console.log(JSON.stringify(receipt));
}
