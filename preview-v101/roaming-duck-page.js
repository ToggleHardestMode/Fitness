// The food pages load this on their own. It only reads the workout record, to match the duck's size to the week.
import { mountRoam, readRoam } from './roaming-duck.js';
import { loadWorkoutState } from './state.js';
import { weekPower } from './finish-summary.js';
import { dateKey } from './core.js';

const main = document.querySelector('main');
if (main && readRoam(localStorage)) {
  let big = false;
  const today = dateKey(new Date());
  try { big = weekPower(loadWorkoutState().state, today, today).level > 1; } catch { /* The small duck is fine. */ }
  mountRoam(main).set({ on: true, big, resting: false });
}
