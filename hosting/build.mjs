import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir, copyFile, readFile, writeFile, readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
import {PROJECT, APP} from '../showcase/settings.mjs';

const channel=process.argv[2];
assert.match(channel,/^synap-review-[a-z0-9-]{1,20}$/);
const local='../.local/'+channel;
const json=async filename=>JSON.parse(await readFile(filename,'utf8'));
const preview=await json(local+'/preview.json');
const config=await json('../.local/firebase-config.json');
const provider=await json('../.local/app-check.json');
assert.equal(config.projectId,PROJECT); assert.equal(config.appId,APP);
assert.equal(preview.project,PROJECT); assert.equal(preview.app,APP); assert.equal(preview.channel,channel);
assert.equal(preview.enforcement,'ENFORCED'); assert.equal(preview.billingEnabled,false);
assert.ok(preview.host.startsWith(PROJECT+'--'+channel+'-') && preview.host.endsWith('.web.app'));
assert.ok(preview.allowedDomains.includes(preview.host) && preview.allowedDomains.includes(provider.hostname));
const cloud=process.argv.includes('--cloud');
if (cloud) {
  const proof=await json(local+'/preflight.json');
  assert.equal(proof.host,preview.host); assert.equal(proof.ok,true); assert.equal(proof.fresh,true);
  assert.equal(proof.debug,false); assert.ok(proof.exchanges.includes(200)); assert.equal(proof.generations,0);
}
await mkdir('dist/review-ai',{recursive:true}); await mkdir('dist/speech-replay',{recursive:true});
execFileSync(process.execPath,['../build.mjs','--hosting'],{stdio:'inherit'});
await build({entryPoints:['review.mjs'],outfile:'dist/review-ai/review.js',bundle:true,minify:true,format:'esm',
  target:'chrome139',legalComments:'none',define:{
    FIREBASE_CONFIG:JSON.stringify({projectId:PROJECT,appId:APP,apiKey:config.apiKey,messagingSenderId:config.messagingSenderId}),
    SITE_KEY:JSON.stringify(provider.siteKey),PREVIEW_HOST:JSON.stringify(preview.host),CLOUD_RELEASE:String(cloud)
  }});
await copyFile('review.html','dist/review-ai/index.html');
for (const name of ['SpeechReplay.html','KoreanLesson.html']) await copyFile('../speech-replay/'+name,'dist/speech-replay/'+name);
await writeFile('dist/connectivity.txt',PROJECT+'\n');
const files=['index.html','connectivity.txt','review-ai/index.html','review-ai/review.js','speech-replay/SpeechReplay.html','speech-replay/KoreanLesson.html'];
const entries=await readdir('dist',{recursive:true,withFileTypes:true});
const {relative,join} = await import('node:path');
assert.deepEqual(entries.filter(e=>!e.isDirectory()).map(e=>relative('dist',join(e.parentPath,e.name)).replaceAll('\\','/')).sort(),[...files].sort());
const hashes=Object.fromEntries(await Promise.all(files.map(async f=>[f,createHash('sha256').update(await readFile('dist/'+f)).digest('hex')])));
await writeFile(local+'/manifest-'+(cloud?'final':'locked')+'.json',JSON.stringify(hashes,null,2));
console.log(JSON.stringify({project:PROJECT,channel,cloud,files:files.length,monitorSha256:hashes['index.html']}));
