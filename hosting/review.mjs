import {getGenerativeModel, InferenceMode, InferenceSource} from 'firebase/ai';
import {attest, availability, prepareNano, firebaseAI, textOptions} from '../showcase/firebase-ai.mjs';
import {comparisonPrompt, comparisonSchema, papers, readComparison} from '../showcase/evidence.mjs';
import {CLOUD_MODEL} from '../showcase/settings.mjs';
import {cursorTime} from '../src/data/monitor.ts';
import {restoreReplay,windowReadings} from '../src/data/replay-review.ts';
import {buildCarryOverSummary,restoreHybridState} from '../src/data/hybrid-model.ts';

const el=id=>document.getElementById(id);
function output(id,text,source='') {
  const node=el(id); node.textContent=text; node.dataset.source=source;
}
function message(err) {
  return String(err?.message ?? err).replace(/https?:\/\/[^\s)]+/g,u=>u.split('?')[0])
    .replace(/AIza[\w-]+|eyJ[\w.-]{24,}/g,'[redacted]').slice(0,350);
}
function start() {
  const tab=JSON.parse(sessionStorage.getItem('synapbridge-design-2-tab') ?? 'null');
  const session=restoreReplay(tab?.replayV1);
  const frozen=session.records[session.active];
  if (!frozen || frozen.window.view!=='devices') throw Error('Freeze a three-device review on the monitor in this tab first.');
  const rows=windowReadings(frozen.window);
  if (!rows.every((row,i)=>['raw','z','slope','state','usable'].every(k=>row[k]===frozen.signals[i][k]))) throw Error('This review differs from the current synthetic replay. Freeze a new window.');
  const held=rows.some(row=>row.state==='gap'||row.state==='uncalibrated');
  const summary=['Synthetic three-device review at '+cursorTime(frozen.window.cursor)+' KST.',
    ...rows.map(row=>row.definition.device+' | '+row.definition.feature+' | '+row.definition.lookback+' s | '+row.usable+'/61 available | '+row.state),
    'Joint review: '+(held?'withheld for quality or calibration.':'available for contextual review.')].join('\n');
  el('summary').textContent=summary;
  const hybrid=restoreHybridState(tab?.hybridV2);
  const carry=buildCarryOverSummary(hybrid,'en');
  if (el('v2-hybrid-context')) {
    el('v2-hybrid-context').textContent=carry.headline+' · Candidate Expansion: Phenotype-D (Dual Syntax + Coda Motor Load)';
  }
  for (const p of papers) {
    const li=document.createElement('li'), a=document.createElement('a');
    a.href='https://doi.org/'+p.doi; a.textContent=p.id; a.target='_blank'; a.rel='noreferrer';
    li.append(a,' · '+p.note); el('papers').append(li);
  }
  document.querySelector('main').hidden=false;
  el('status').textContent='Synthetic replay · '+cursorTime(frozen.window.cursor)+' KST';
  el('send').disabled=false;
  el('send').textContent=CLOUD_RELEASE?'Send summary to Gemini':'Verify App Check';
  el('send').onclick=async()=>{
    el('send').disabled=true;
    try {
      output('cloud-result','Checking App Check…'); await attest();
      if (!CLOUD_RELEASE) {output('cloud-result','App Check verified.','attested'); return;}
      output('cloud-result','Requesting paper comparison…');
      const model=getGenerativeModel(firebaseAI(),{mode:InferenceMode.ONLY_IN_CLOUD,inCloudParams:{model:CLOUD_MODEL,
        generationConfig:{temperature:0,responseMimeType:'application/json',responseSchema:comparisonSchema('review')}}});
      const {response}=await model.generateContent(comparisonPrompt('review',summary));
      if(response.inferenceSource!==InferenceSource.IN_CLOUD) throw Error('Unconfirmed cloud source.');
      const report=readComparison(response.text(),'review');
      output('cloud-result',CLOUD_MODEL+' · '+response.inferenceSource+'\nPPG-MOTION · '+report.motion+'\nPPG-DEVICE · '+report.device+'\n'+report.limit,response.inferenceSource);
    } catch(err){output('cloud-result',message(err),'error');} finally{el('send').disabled=false;}
  };
  el('prepare').onclick=async()=>{
    el('prepare').disabled=true;
    try {
      output('local-result','Preparing Nano · '+await availability());
      await prepareNano(()=>{}); el('nano').disabled=false; output('local-result','Nano ready · '+await availability(),'ready');
    } catch(err){output('local-result',message(err),'error');el('prepare').disabled=false;}
  };
  el('nano').onclick=async()=>{
    el('nano').disabled=true;
    try {
      if(navigator.onLine) throw Error('Switch this tab offline before requesting a note.');
      output('local-result','Generating on this device…');
      const wording=held
        ? /^(The joint review is on hold|This window needs a quality check)\. (Check the missing signal or calibration|Review signal quality before interpreting this window)\.$/
        : /^(The three channels can be reviewed together|The signals can be compared in this window)\. (Coverage alone cannot explain behavior|Signal quality alone cannot establish a cause)\.$/;
      const model=getGenerativeModel(firebaseAI(),{mode:InferenceMode.ONLY_ON_DEVICE,onDeviceParams:{createOptions:textOptions,promptOptions:{responseConstraint:wording}}});
      const {response}=await model.generateContent('Write two English sentences about the input quality of this synthetic window using the given grammar.\n'+summary);
      const answer=response.text().trim();
      if(response.inferenceSource!==InferenceSource.ON_DEVICE || !wording.test(answer)) throw Error('Unconfirmed on-device quality note.');
      output('local-result',response.inferenceSource+'\n'+answer,response.inferenceSource);
    } catch(err){output('local-result',message(err),'error');} finally{el('nano').disabled=false;}
  };
}
try {start();} catch(err){el('status').textContent=message(err);}
