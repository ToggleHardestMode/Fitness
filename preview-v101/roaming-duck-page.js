// The food pages load this on their own. It only reads the workout record, to match the duck to the week and any symptoms.
import { readEmotions } from './duck-emotions.js';
import { mountRoam, readRoam } from './roaming-duck.js';
import { loadWorkoutState } from './state.js';
import { duckMood } from './finish-summary.js';
import { dateKey } from './core.js';

const main = document.querySelector('main');
const count = readRoam(localStorage);
if (main && count) {
  let mood = { big: false, resting: false };
  try { mood = duckMood(loadWorkoutState().state, dateKey(new Date())); } catch { /* The small duck is fine. */ }
  mountRoam(main).set({ count, ...mood, emotions: readEmotions(localStorage) });
}
