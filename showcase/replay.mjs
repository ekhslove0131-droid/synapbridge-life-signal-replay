const cases = Object.freeze({
  A: Object.freeze({ received:54, expected:60, preset:91, reference:83 }),
  B: Object.freeze({ received:17, expected:60, preset:null, reference:null })
});
export const reasons = Object.freeze({
  timing:'Check reference timing', coverage:'Revisit the coverage rule', repeat:'Evaluate on more cases'
});
export const targetMinutes = 5;
export const threshold = 75;

export function coverage(received, expected) {
  if (!Number.isSafeInteger(received) || !Number.isSafeInteger(expected) || expected <= 0 || received < 0 || received > expected) {
    throw new RangeError('Invalid sample counts.');
  }
  return Object.freeze({received, expected, percentage:100 * received / expected, eligible:100 * received >= threshold * expected});
}
export function lockCase(id) {
  if (!Object.hasOwn(cases,id)) throw new RangeError('Unknown case.');
  const fixture = cases[id];
  const quality = coverage(fixture.received,fixture.expected);
  return Object.freeze({id, quality, lockedAt:0, target:targetMinutes,
    forecast:quality.eligible ? fixture.preset : null, revealed:false, observedAt:null,
    reference:null, signedError:null, absoluteError:null});
}
export function reveal(locked) {
  if (locked.revealed) return locked;
  const reference = cases[locked.id].reference;
  const signedError = locked.forecast === null || reference === null ? null : locked.forecast - reference;
  return Object.freeze({...locked, revealed:true, observedAt:locked.target, reference, signedError,
    absoluteError:signedError === null ? null : Math.abs(signedError)});
}
export function percentage(value) { return String(Number(value.toFixed(1))) + '%'; }
export function signed(value) { return value > 0 ? '+' + value : String(value); }
export function summary(state) {
  if (!state.revealed) throw new Error('Reveal the target first.');
  const {id,quality:q,forecast,reference,signedError,absoluteError} = state;
  const bpm = value => value === null ? 'null' : value + ' bpm';
  return [
    'Synthetic case ' + id + '.',
    'Coverage ' + q.received + '/' + q.expected + ' (' + percentage(q.percentage) + '). Demo threshold 75%.',
    'Target +5 min. ' + (q.eligible ? 'Eligible.' : 'Decision withheld.'),
    'Preset forecast ' + bpm(forecast) + '. Later reference ' + bpm(reference) + '.',
    'Signed error (forecast minus reference) ' + bpm(signedError === null ? null : signed(signedError)) +
      '. Absolute error ' + bpm(absoluteError) + '.'
  ].join('\n');
}
export function candidate(state, reason) {
  if (!state.revealed || !Object.hasOwn(reasons,reason)) throw new Error('A reviewed target and listed feedback are required.');
  return Object.freeze({version:1, caseId:state.id, reason, status:'evaluation_candidate'});
}
