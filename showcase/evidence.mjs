import {summary} from './replay.mjs';

export const papers = Object.freeze([
  Object.freeze({id:'PPG-MOTION',doi:'10.1038/s41597-025-05152-z',title:'Motion and filtering',note:'During some movements, filtered wrist PPG still differed from simultaneous ECG.'}),
  Object.freeze({id:'PPG-DEVICE',doi:'10.20463/pan.2026.0032',title:'Devices on a treadmill',note:'In controlled treadmill tests, measurement error varied across wearable devices and exercise conditions.'})
]);

// The models write the prose. A small, topic-specific vocabulary keeps returned claims qualitative.
const general = 'a across after against all also among an and are as at be been being between both but by can cannot case certain compared comparison could despite did different differently difference differences differed differs differing do does during each even exercise exercises exercising for from had has have in into is it its may measurement measurements measured more of on one only or other persisted persist persistent present rather remained remains remaining residual same selected several showed shown shows similar since so some specific still studies study such than that the their them these this those through to under varied varies vary varying variation variations was wearable wearables were when where which while with within without wrist';
const motionWords = 'activities activity afterwards agreement align aligned alignment completely consistent discrepancies discrepancy ecg filtering filtered filters filter fully gap gaps moderate motion motions movement movements moving optical ppg readings recording recordings recorded reduced reference signal signals simultaneous simultaneously matched match mismatches diverged diverge divergence closely entirely';
const deviceWords = 'accuracy agreement class classes condition conditions controlled device devices error errors exertion intensity intensities magnitudes across observed range setting settings test tested testing tests treadmill trial trials type types performance readings protocol protocols dependent depending amount levels level differed';
const dictionary = extra => new Set((general + ' neither findings result results condition conditions context contexts particular observed observations observation if its they them nevertheless reported showed found whether ' + extra).split(' '));
const vocab = {motion:dictionary(motionWords),device:dictionary(deviceWords + ' ppg optical ecg sensors')};

function checked(text,kind,maxSentences=1) {
  if (typeof text !== 'string') throw Error('The SDK returned an unreadable explanation.');
  const clean = text.trim().replace(/\s+/g,' ');
  const words = clean.toLowerCase().match(/[a-z]+/g) ?? [];
  if (clean.length > 320 || words.length < 4 || /[^a-z ,.-]/i.test(clean) ||
      clean.split(/[.]+/).filter(s => s.trim()).length > maxSentences || words.some(w => !vocab[kind].has(w))) {
    throw Error('Generated wording fell outside the approved ' + kind + ' scope.');
  }
  return clean;
}
const limits = {
  review:['Neither study establishes the cause of a signal change in this synthetic review.',
    'Measurement agreement cannot establish the cause of a later behavior.'],
  A:['Neither study can establish the cause of this synthetic forecast gap.',
    'Measurement studies cannot validate this preset or identify a single reason for its error.',
    'Differences in measurement agreement do not establish why this preset missed the later reference.'],
  B:['Neither study can validate the coverage threshold used by this demo.',
    'These studies cannot supply a missing reference or score a withheld forecast.',
    'Device comparisons do not establish the accuracy of a forecast that was withheld.']
};
export function cloudPrompt(state) {
  return comparisonPrompt(state.id, summary(state));
}
export function comparisonPrompt(id, reviewedSummary) {
  return [
    'Write a concise English comparison for a reviewer using only the two source notes below. Return JSON strings motion, device and limit. Compose each sentence in your own words.',
    'Motion: state that filtered PPG still differed from simultaneous ECG in some movements. Device: compare this with variation in error by device and exercise condition in controlled treadmill tests.',
    ...(id==='review' ? ['In motion, spell out BOTH signal identifiers literally as PPG and ECG, and use the words filtered, some movements, and differed. In device, include controlled treadmill, device, error, varied and conditions. Keep these identifiers even when you paraphrase.'] : []),
    'Limit: select the most relevant scope statement for this synthetic case: ' + JSON.stringify(limits[id]),
    'One short sentence per field. Use plain words from the corresponding vocabulary. No numbers, citations, diagnosis, attribution or new facts. App code supplies all values and source labels.',
    'Common words: ' + general, 'Motion words: ' + motionWords, 'Device words: ' + deviceWords,
    ...papers.map(p => p.id + ' | DOI ' + p.doi + ' | ' + p.note),
    'Synthetic summary shown to the sender:\n' + reviewedSummary
  ].join('\n');
}
export function comparisonSchema(id) {
  const motion=id==='review' ? {type:'string',description:'One sentence with the literal identifiers PPG and ECG and the words filtered, differed and some movements.'} : {type:'string'};
  const device=id==='review' ? {type:'string',description:'One sentence comparing error across devices and conditions in controlled treadmill tests.'} : {type:'string'};
  return {type:'object',properties:{motion,device,limit:{type:'string',format:'enum',enum:limits[id]}},required:['motion','device','limit']};
}
export function readComparison(text,id) {
  const value = JSON.parse(text);
  if (!value || Object.keys(value).length !== 3) throw Error('Unexpected comparison fields.');
  const motion = checked(value.motion,'motion'), device = checked(value.device,'device'), limit = value.limit;
  const hasAll = (line,patterns) => patterns.every(pattern => pattern.test(line.toLowerCase()));
  if (!hasAll(motion,[/ppg/,/ecg/,/filter/,/motion|movement|activit/,/some|certain|specific|selected/,/differ|discrepan|gap|diverg|mismatch/]) ||
      !hasAll(device,[/controlled/,/treadmill/,/device|wearable/,/error|accuracy|agreement/,/var[iy]|differ/,/condition|intensit/]) ||
      !limits[id].includes(limit)) {
    throw Error('The generated comparison did not support both source notes and their scope.');
  }
  return Object.freeze({motion,device,limit});
}
// Chrome enforces this grammar during token generation. The UI uses the SDK's actual returned text.
export function qualityConstraint(state) {
  const first = state.quality.eligible
    ? '(Enough|Sufficient) (expected |usable )?samples (arrived|were available) (to show|to display) the preset'
    : '(Too few|Insufficient) (expected |usable )?samples (arrived|were available) (to show|to display) the preset';
  const second = state.quality.eligible
    ? '(Some (expected )?samples (are|remain) missing|Coverage (alone |by itself )?cannot establish accuracy)'
    : '(The (demo|replay) (therefore )?withholds the forecast|The (sample window|input window) (remains|is) incomplete)';
  return new RegExp('^' + first + '\\. ' + second + '\\.$');
}
export function qualityPrompt(state) {
  const q = state.quality;
  return ['Compose two short English sentences about input quality using the supplied output grammar. Describe whether enough samples arrived for the preset, then explain the remaining limitation.',
    'The deterministic demo rule marked this input ' + (q.eligible ? 'eligible.' : 'insufficient; the forecast is withheld.'),
    'Window: ' + q.received + ' of ' + q.expected + ' expected samples. Demo threshold: 75%.'].join('\n');
}
export function readQuality(text,state) {
  const clean = text.trim().replace(/\s+/g,' ');
  if (!qualityConstraint(state).test(clean)) throw Error('The explanation did not match the synthetic coverage decision.');
  return clean;
}
