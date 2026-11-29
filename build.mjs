import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
const dir = path.dirname(fileURLToPath(import.meta.url));
const hosted = process.argv.includes("--hosting");
const resolve = (name) => {
  const req = createRequire(import.meta.url);
  return req.resolve(name + "/package.json", { paths: [dir] });
};
const esbuild = createRequire(import.meta.url)(
  path.dirname(resolve("esbuild")),
);
const alias = Object.fromEntries(
  ["react", "react-dom", "@phosphor-icons/react", "uplot"].map((name) => [
    name,
    path.dirname(resolve(name)),
  ]),
);
let config = null;
let siteKey = null;
for (const rel of [".local/firebase-config.json", "../.local/firebase-config.json"]) {
  try {
    const c = JSON.parse(await readFile(path.resolve(dir, rel), "utf8"));
    if (
      c.projectId === "signal-replay-demo" &&
      c.appId === "1:914774052964:web:5bc22eb8e43e792ea50f71" &&
      c.apiKey
    ) {
      config = {
        projectId: c.projectId,
        appId: c.appId,
        apiKey: c.apiKey,
        messagingSenderId: c.messagingSenderId,
      };
      break;
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
for (const rel of [".local/app-check.json", "../.local/app-check.json"]) {
  try {
    const ac = JSON.parse(await readFile(path.resolve(dir, rel), "utf8"));
    if (ac.project === "signal-replay-demo" && ac.siteKey) {
      siteKey = ac.siteKey;
      break;
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
const result = await esbuild.build({
  absWorkingDir: dir,
  entryPoints: ["src/App.tsx"],
  outdir: "out",
  bundle: true,
  write: false,
  format: "iife",
  jsx: "automatic",
  target: "chrome120",
  minify: true,
  legalComments: "inline",
  alias,
  define: {
    "process.env.NODE_ENV": '"production"',
    WEB_CONFIG: JSON.stringify(config),
    SITE_KEY: JSON.stringify(siteKey),
    HOSTED_REVIEW_AI: JSON.stringify(hosted),
    APP_CHECK_DEBUG_TOKEN: JSON.stringify(
      process.env.VITE_APPCHECK_DEBUG_TOKEN || process.env.APP_CHECK_DEBUG_TOKEN || null,
    ),
  },
});
const js = result.outputFiles
  .find((f) => f.path.endsWith(".js"))
  .text.replace(/<\/script/gi, "<\\/script");
const css = result.outputFiles.find((f) => f.path.endsWith(".css")).text;
const notices = await Promise.all(
  Object.values(alias).map(async (folder) => {
    const { readdir } = await import("node:fs/promises");
    const license = (await readdir(folder)).find((f) =>
      /^licen[sc]e(\.md|\.txt)?$/i.test(f),
    );
    if (!license) throw Error("License missing: " + path.basename(folder));
    return await readFile(path.join(folder, license), "utf8");
  }),
);
const cspMeta = hosted
  ? ""
  : '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data:; connect-src \'none\'">';
const faviconLink =
  '<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 42 30\'%3E%3Crect width=\'42\' height=\'30\' rx=\'6\' fill=\'%230f171a\'/%3E%3Cpath fill=\'%237be4c2\' d=\'M4 26v-6h8v-6h8V8h8V3h10v7h-8v6h-8v5h-8v5z\'/%3E%3C/svg%3E">';
if (hosted) await mkdir(path.join(dir, "hosting/dist"), { recursive: true });
await writeFile(
  path.join(dir, hosted ? "hosting/dist/index.html" : "SynapBridge.html"),
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">' +
    cspMeta +
    faviconLink +
    "<title>SynapBridge Life · Lesson review</title><style>" +
    css +
    '</style></head><body><div id="root"></div><script>' +
    js +
    "</script></body></html>\n<!-- Bundled dependency notices\n" +
    notices.join("\n").replaceAll("--", "–") +
    "\n-->\n",
);
console.log(hosted ? "Built Hosting monitor." : "Built self-contained SynapBridge.html.");
