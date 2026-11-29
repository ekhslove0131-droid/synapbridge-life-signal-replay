import {spawn} from 'node:child_process';
import {readFile,mkdtemp,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {setTimeout as delay} from 'node:timers/promises';

export async function openChrome(mode,reuse) {
  if (reuse && (mode !== 'nano' || !/^signal-replay-nano-[A-Za-z0-9]{6}$/.test(reuse))) throw Error('Expected a dedicated Nano verification profile.');
  const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
  const profile = reuse ? path.join(tmpdir(),reuse) : await mkdtemp(path.join(tmpdir(),'signal-showcase-' + mode + '-'));
  const args = ['--user-data-dir=' + profile,'--remote-debugging-port=0','--no-first-run','--no-default-browser-check','--window-size=1440,960'];
  if (mode === 'nano') args.push('--enable-features=AIPromptAPIMultimodalInput');
  const started = Date.now();
  const child = spawn(process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',[...args,'about:blank'],{windowsHide:true,stdio:'ignore'});
  const portFile = path.join(profile,'DevToolsActivePort');
  let browser;
  try {
    for (let i=0;i<120 && !browser;i++) {
      try {
        if ((await stat(portFile)).mtimeMs >= started-100) {
          const port = Number((await readFile(portFile,'utf8')).split('\n')[0]);
          if (port) browser = await chromium.connectOverCDP('http://127.0.0.1:' + port,{timeout:1200});
        }
      } catch { /* The port file may precede the listener. */ }
      if (!browser) await delay(250);
    }
    if (!browser) throw Error('Dedicated Chrome startup timed out.');
    return {browser, context:browser.contexts()[0], close:async () => {
      try { await (await browser.newBrowserCDPSession()).send('Browser.close'); } catch {}
      await browser.close().catch(() => {});
    }};
  } catch (error) { child.kill(); throw error; }
}
