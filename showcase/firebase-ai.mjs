import {initializeApp} from 'firebase/app';
import {initializeAppCheck, ReCaptchaEnterpriseProvider, getToken} from 'firebase/app-check';
import {getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, InferenceSource} from 'firebase/ai';
import {cloudPrompt, comparisonSchema, qualityConstraint, qualityPrompt, readComparison, readQuality} from './evidence.mjs';
import {CLOUD_MODEL} from './settings.mjs';

const textOptions = {expectedInputs:[{type:'text',languages:['en']}], expectedOutputs:[{type:'text',languages:['en']}]};
let app, ai, appCheck, nano;
const firebaseApp = () => app ??= initializeApp(FIREBASE_CONFIG);
const service = () => ai ??= getAI(firebaseApp(), {backend:new GoogleAIBackend(), useLimitedUseAppCheckTokens:true});
export { service as firebaseAI, textOptions };
export async function attest() {
  if (location.hostname !== PREVIEW_HOST || !window.isSecureContext) throw new Error('App Check requires the registered HTTPS preview.');
  appCheck ??= initializeAppCheck(firebaseApp(),{provider:new ReCaptchaEnterpriseProvider(SITE_KEY),isTokenAutoRefreshEnabled:false});
  if (!(await getToken(appCheck,true)).token) throw new Error('App Check returned an empty token.');
}
export async function compare(state) {
  if (!CLOUD_RELEASE) throw new Error('Cloud generation is locked during host verification.');
  const model = getGenerativeModel(service(),{mode:InferenceMode.ONLY_IN_CLOUD, inCloudParams:{model:CLOUD_MODEL,
    generationConfig:{responseMimeType:'application/json',responseSchema:comparisonSchema(state.id)}}});
  const {response} = await model.generateContent(cloudPrompt(state));
  if (response.inferenceSource !== InferenceSource.IN_CLOUD) throw new Error('Unconfirmed cloud response source.');
  return {source:response.inferenceSource, report:readComparison(response.text(),state.id)};
}
export async function availability() {
  if (!globalThis.LanguageModel) return 'unsupported';
  return globalThis.LanguageModel.availability(textOptions);
}
export async function prepareNano(progress) {
  if (!globalThis.LanguageModel) throw new Error('This browser does not expose the Chrome Prompt API.');
  nano ??= getGenerativeModel(service(), {mode:InferenceMode.ONLY_ON_DEVICE,onDeviceParams:{createOptions:textOptions}});
  await nano.initializeDeviceModel(progress);
  if (await availability() !== 'available') throw new Error('The local model is unavailable on this device.');
}
export async function explain(state) {
  if (!nano || navigator.onLine) throw new Error('Prepare Nano first, then switch this tab offline.');
  const model = getGenerativeModel(service(),{mode:InferenceMode.ONLY_ON_DEVICE,onDeviceParams:{createOptions:textOptions,
    promptOptions:{responseConstraint:qualityConstraint(state)}}});
  const {response} = await model.generateContent(qualityPrompt(state));
  if (response.inferenceSource !== InferenceSource.ON_DEVICE) throw new Error('Unconfirmed on-device response source.');
  return {source:response.inferenceSource, text:readQuality(response.text(),state)};
}
