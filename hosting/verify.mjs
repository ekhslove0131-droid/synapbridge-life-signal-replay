import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {openChrome} from '../showcase/tools/browser.mjs';
import {comparisonPrompt} from '../showcase/evidence.mjs';
import {CLOUD_MODEL,PROJECT} from '../showcase/settings.mjs';
import {initialReplay,windowReadings} from '../src/data/replay-review.ts';

const [channel,mode,profile]=process.argv.slice(2);
assert.match(channel,/^synap-review-[a-z0-9-]{1,20}$/);
assert.ok(['monitor','preflight','cloud','nano'].includes(mode));
const local='../.local/'+channel;
const json=async f=>JSON.parse(await readFile(local+'/'+f+'.json','utf8'));
const {host,project,enforcement}=await json('preview');
assert.equal(project,PROJECT); assert.equal(enforcement,'ENFORCED');
assert.ok(host.startsWith(PROJECT+'--'+channel+'-') && host.endsWith('.web.app'));
const origin='https://'+host, stage=mode==='preflight'?'locked':'final';
const manifest=await json('manifest-'+stage);
const release=await json('released-'+stage);
assert.equal(release.url,origin);
const proof={mode,host,release:release.version,fresh:!profile,ok:false,started:new Date().toISOString(),exchanges:[],generationHttp:[],generations:0,errors:[]};
const safe=s=>String(s).replace(/https?:\/\/[^\s)]+/g,u=>u.split('?')[0]).replace(/AIza[\w-]+|eyJ[\w.-]{24,}/g,'[redacted]').slice(0,450);
let chrome, expectedPrompt, approved=false, appCheckHeader=false, generatedFields;
const gen=u=>u.hostname.endsWith('.googleapis.com') && /:(?:generateContent|streamGenerateContent)$/.test(u.pathname);
const exchange=u=>/^(content-)?firebaseappcheck\.googleapis\.com$/.test(u.hostname) && u.pathname.endsWith(':exchangeRecaptchaEnterpriseToken');
try {
  chrome=await openChrome(mode,profile);
  const page=await chrome.context.newPage();
  proof.chrome=chrome.browser.version(); const external=[];
  page.on('pageerror',err=>proof.errors.push(safe(err.message)));
  page.on('request',req=>{
    const u=new URL(req.url());
    if (/^https?:$/.test(u.protocol) && u.origin!==origin) external.push(u.hostname);
    if (req.method()!=='POST'||!gen(u)) return;
    proof.generations++;
    const body=req.postDataJSON(), parts=body.contents?.[0]?.parts??[];
    approved=body.contents?.length===1 && parts.length===1 && Object.keys(parts[0]).join()==='text' && parts[0].text===expectedPrompt;
    proof.model=u.pathname.split('/models/').pop().split(':')[0];
    appCheckHeader=Boolean(req.headers()['x-firebase-appcheck']);
  });
  page.on('response',async res=>{
    if(res.request().method()!=='POST') return;
    const u=new URL(res.url());
    if(exchange(u)) proof.exchanges.push(res.status());
    if(gen(u)) {
      proof.generationHttp.push(res.status());
      if (mode==='cloud' && approved && res.ok()) {
        try {
          const candidate=(await res.json()).candidates?.[0]?.content?.parts?.findLast(part=>part.text&&!part.thought);
          const fields=JSON.parse(candidate.text);
          generatedFields=Object.fromEntries(['motion','device','limit'].filter(k=>typeof fields[k]==='string').map(k=>[k,safe(fields[k])]));
        } catch {}
      }
    }
  });
  const btn=name=>page.getByRole('button',{name,exact:true});
  const status=async(id,expected)=>{
    await page.waitForFunction(({id,expected})=>[expected,'error'].includes(document.getElementById(id).dataset.source),{id,expected},{timeout:180000});
    const target=page.locator('#'+id);
    const value=await target.innerText();
    assert.equal(await target.getAttribute('data-source'),expected,safe(value));
    return value;
  };
  const result=await page.goto(origin+'/?ui=en',{waitUntil:'load',timeout:90000});
  assert.equal(result.status(),200);
  proof.monitorHash=createHash('sha256').update(await result.body()).digest('hex');
  assert.equal(proof.monitorHash,manifest['index.html']);
  await page.getByRole('heading',{name:'Wearable signal monitor'}).waitFor();
  assert.deepEqual(await page.locator('.wm-source-name').allTextContents(),['Galaxy Watch','Polar H10','Muse S']);
  await btn('Back five seconds').click();
  await btn('Freeze signal review').click();
  const frozen=await page.locator('.wm-quote').innerText(), rows=await page.locator('.wm-signal').allInnerTexts();
  assert.match(frozen,/11:05:55.*Frozen review/);
  await btn('Reveal later observation').click();
  const later=await page.locator('#wm-later').innerText();
  assert.match(later,/30 seconds after/); assert.match(later,/Break requested/); assert.match(later,/Activity continued/);
  if(mode==='monitor') await page.locator('.wm-inspect > .wm-context').screenshot({path:local+'/followup.png'});
  await btn('4. Hybrid AI Reports').click();
  const record=page.locator('.historyrow').filter({hasText:'Frozen signal review'}).filter({hasText:'11:05:55'});
  assert.equal(await record.count(),1); assert.match(await record.innerText(),/Follow-up viewed/);
  if(mode==='monitor') await record.screenshot({path:local+'/history.png'});
  await record.click();
  assert.equal(await page.locator('.wm-quote').innerText(),frozen); assert.deepEqual(await page.locator('.wm-signal').allInnerTexts(),rows);
  await page.reload(); await page.locator('.wm-quote').waitFor();
  assert.equal(await page.locator('.wm-quote').innerText(),frozen); assert.deepEqual(await page.locator('.wm-signal').allInnerTexts(),rows);
  proof.monitor={devices:3,frozen,followup:'11:06:25',leadSeconds:30,twoAlternatives:true,restoredFromHistory:true,restoredAfterReload:true};
  if(mode==='monitor') {
    await page.locator('.wm-inspect > .wm-context').screenshot({path:local+'/restored.png'});
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.screenshot({path:local+'/monitor.png'});
  } else {
    await page.getByRole('link',{name:'Review this window with Gemini'}).click();
    await page.locator('#summary').waitFor();
    const summary=await page.locator('#summary').innerText();
    const readings=windowReadings({...initialReplay.window,cursor:-5});
    const expected=['Synthetic three-device review at 11:05:55 KST.',
      ...readings.map(r=>r.definition.device+' | '+r.definition.feature+' | '+r.definition.lookback+' s | '+r.usable+'/61 available | '+r.state),
      'Joint review: available for contextual review.'].join('\n');
    assert.equal(summary,expected);
    const asset=await chrome.context.request.get(origin+'/review-ai/review.js');
    assert.equal(asset.status(),200); proof.aiHash=createHash('sha256').update(await asset.body()).digest('hex');
    assert.equal(proof.aiHash,manifest['review-ai/review.js']);
    proof.debug=await page.evaluate(()=>typeof self.FIREBASE_APPCHECK_DEBUG_TOKEN!=='undefined');
    assert.equal(proof.debug,false);
    assert.equal(proof.generations,0); assert.equal(external.length,0); proof.externalBeforeAction=0;
    if(mode==='preflight'){
      await btn('Verify App Check').click(); await status('cloud-result','attested');
      assert.ok(proof.exchanges.includes(200));assert.equal(proof.generations,0);
    } else if(mode==='cloud'){
      expectedPrompt=comparisonPrompt('review',summary);
      await btn('Send summary to Gemini').click();
      proof.response=await status('cloud-result','in_cloud');
      assert.equal(proof.model,CLOUD_MODEL); assert.ok(proof.exchanges.includes(200));assert.deepEqual(proof.generationHttp,[200]);
      assert.equal(proof.generations,1);assert.ok(approved);assert.ok(appCheckHeader);
      proof.source='in_cloud';proof.approvedPayload=true;proof.appCheckHeaderPresent=true;
      // Also verify Step 4 [Refresh Hybrid AI Live Report], 4-domain tabs, and Gemini consultation real Cloud calls inside main React app
      await page.setViewportSize({width:1440,height:900});
      await page.goto(origin+'/#history?ui=ko',{waitUntil:'load',timeout:90000});
      await page.locator('.clear-report-hub').waitFor();
      await btn('하이브리드 AI 실시간 리포트 갱신').click();
      await page.waitForFunction(()=>document.querySelector('.hybrid-exec-bar')?.dataset.cloudSource==='in_cloud',{},{timeout:120000});
      assert.equal(await page.locator('.hybrid-exec-bar').getAttribute('data-appcheck-status'),'connected');
      await page.evaluate(()=>window.scrollTo(0,0));
      await page.screenshot({path:'../evidence/step4-live-cloud-educator-ko-1440.png'});
      const koDomains={};
      for (const [domId,tabName] of [
        ['behavioral_coach','1. 행동발달 코칭 센터용'],
        ['slp_teacher','2. 언어치료 · 학습 교사용'],
        ['parent_home','3. 가정 · 부모 연계용'],
        ['clinical_researcher','4. 발달·AI 연구단용'],
      ]) {
        await btn(tabName).click();
        koDomains[domId]=(await page.locator(`[data-domain-panel="${domId}"]`).innerText()).trim();
      }
      assert.ok(!/\b(?:Theta\s*ERS|Alpha\s*ERD|RMSSD|Beta\/Alpha)\b|세타|알파파|베타\/알파/i.test(koDomains.parent_home),'Live Cloud KO parent_home tab must not contain neurophysiological jargon');
      await page.locator('.candidate-phenotype-box').waitFor();
      const vecText=await page.locator('.json-vector-preview').innerText();
      assert.match(vecText,/in_cloud · gemini-3\.5-flash-lite/);
      assert.match(vecText,/"freeTextStrippedOnDevice": true/);
      assert.match(vecText,/"step1DailyMonitor"/);
      assert.match(vecText,/"verifiedClinicalFacts"/);
      assert.match(vecText,/"stage1Digest"/);
      assert.match(vecText,/prefer_on_device/i);
      assert.match(vecText,/only_in_cloud/i);
      assert.match(vecText,/coaching_snapshots/);
      assert.match(vecText,/population_threshold_z/);
      assert.ok(!vecText.includes('parentNote'));
      await btn('2. 언어치료 · 학습 교사용').click();
      await page.getByTestId('gemini-consult-submit').click();
      await page.locator('.gemini-consult-result').waitFor({timeout:60000});
      assert.equal(await page.locator('.gemini-consult-result').getAttribute('data-consult-source'),'in_cloud');
      const koConsultText=(await page.locator('.consult-answer-text').innerText()).trim();
      assert.match(koConsultText,/[가-힣]+/);
      await btn('4. 발달·AI 연구단용').click();
      await page.screenshot({path:'../evidence/step4-live-cloud-researcher-ko-1440.png'});
      await btn('EN').click();
      const enBody=await page.evaluate(()=>document.body.innerText.replace(/한국어/g,''));
      assert.equal(enBody.match(/[가-힣]+/g),null);
      assert.ok(!/Judge Default|Primary Judge|심사 기본값|#BuildHybridAI/i.test(enBody));
      const enConsultText=(await page.locator('.consult-answer-text').innerText()).trim();
      const enDomains={};
      for (const [domId,tabName] of [
        ['behavioral_coach','1. Behavioral Coaching Center'],
        ['slp_teacher','2. SLP & Classroom Teacher'],
        ['parent_home','3. Home & Parent Guide'],
        ['clinical_researcher','4. Clinical & AI Research'],
      ]) {
        await btn(tabName).click();
        enDomains[domId]=(await page.locator(`[data-domain-panel="${domId}"]`).innerText()).trim();
      }
      assert.ok(!/\b(?:Theta\s*ERS|Alpha\s*ERD|RMSSD|Beta\/Alpha)\b/i.test(enDomains.parent_home),'Live Cloud EN parent_home tab must not contain neurophysiological jargon');
      await page.screenshot({path:'../evidence/step4-live-cloud-researcher-en-1440.png'});
      // Verify KO-03 Stage 3 interval peak (+1.84z) & case switch consultation reset on live cloud
      await page.locator('.case-switcher-select').selectOption('KO-03');
      assert.equal(await page.locator('.gemini-consult-result').count(),0);
      assert.match(await page.locator('.json-vector-preview').innerText(),/"stage3SilenceThetaZ": 1\.84/);
      proof.step4LiveCloudVerified=true;
      proof.step4ConsultationSource='in_cloud';
      proof.liveCloudSamples={ko:{domains:koDomains,consultation:koConsultText},en:{domains:enDomains,consultation:enConsultText}};
    } else {
      await btn('Prepare Nano').click();proof.ready=await status('local-result','ready');
      const peer=await chrome.context.newPage(); await peer.goto(origin+'/connectivity.txt');await page.bringToFront();
      const cdp=await chrome.context.newCDPSession(page); await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});
      await cdp.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
      const probe=target=>target.evaluate(async url=>{try{return (await fetch(url+'?t='+Date.now(),{cache:'no-store'})).ok;}catch{return false;}},origin+'/connectivity.txt');
      proof.offline={targetOnline:await page.evaluate(()=>navigator.onLine),targetFetch:await probe(page),controlFetch:await probe(peer)};
      assert.deepEqual(proof.offline,{targetOnline:false,targetFetch:false,controlFetch:true});
      await btn('Explain quality offline').click();proof.response=await status('local-result','on_device');
      assert.equal(proof.generations,0);assert.equal(external.length,0);proof.source='on_device';
      await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
      // Also verify Step 4 On-Device Gemini Nano gate inside main React app while tab is offline
      await page.setViewportSize({width:1440,height:900});
      await page.goto(origin+'/#history?ui=en',{waitUntil:'load',timeout:90000});
      await page.locator('.clear-report-hub').waitFor();
      await cdp.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
      await btn('Refresh Hybrid AI Live Report').click();
      await page.waitForFunction(()=>document.querySelector('.hybrid-exec-bar')?.dataset.ondeviceSource==='on_device',{},{timeout:120000});
      await btn('2. Researcher Causal & Routing Report').click();
      await page.screenshot({path:'../evidence/step4-live-nano-en-1440.png'});
      await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
      proof.step4LiveNanoVerified=true;
    }
  }
  assert.deepEqual(proof.errors,[]);proof.ok=true;
} catch(e){proof.error=safe(e.message);if(generatedFields)proof.generatedFields=generatedFields;process.exitCode=1;}
finally {
  proof.finished=new Date().toISOString();
  await writeFile(local+'/'+mode+'-'+release.version+'-'+proof.started.replace(/[:.]/g,'-')+'.json',JSON.stringify(proof,null,2));
  await writeFile(local+'/'+mode+(proof.ok?'':'-failed')+'.json',JSON.stringify(proof,null,2));
  console.log(JSON.stringify(proof));if(chrome)await chrome.close();
}
