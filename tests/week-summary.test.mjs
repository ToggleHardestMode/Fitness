import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, emptyState } from '../preview-v101/core.js';
import { addTaper } from '../preview-v101/v-taper.js';
import { expectedSetCount, setActiveSets } from '../preview-v101/active-sets.js';
import { requiresPtReview } from '../preview-v101/exercise-clearance.js';
import { settledNote } from '../preview-v101/symptom-journal.js';
import { statsView } from '../preview-v101/stats-view.js';
import { weekAnswer, weekSummary, workoutLabel } from '../preview-v101/week-summary.js';

const MONDAY = '2026-12-21', FRIDAY = '2026-12-25', SUNDAY = '2026-12-27';
const plan = () => { const {state} = addTaper(emptyState()); for (const t of state.templates) state.assignments[t.day] = t.id; return state; };
const row = (t, x, set, date, more = {}) => ({id:[t.id, x, set, date, Math.random()].join(), date, templateId:t.id, exerciseIndex:x, set, kg:10, reps:10, rpe:8, rest:90, notes:'', tempo:'', ...more});
const doAll = (state, t, date) => t.exercises.forEach((e, x) => { for (let s = 1; s <= e.sets; s++) state.logs.push(row(t, x, s, date)); });
const symptom = (more = {}) => ({id:'s' + Math.random(), date:FRIDAY, timepoint:'before', templateId:null, exerciseIndex:null, side:'none', location:'none', severity:0,
  tingling:false, numbness:false, functionChange:'none', notes:'', ...more});
const uppers = state => state.templates.filter(t => !requiresPtReview(t));
const say = (state, today = FRIDAY, monday = MONDAY) => weekAnswer(weekSummary(state, monday, today));
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const page = (state, today = FRIDAY, options = {}) => statsView(state, {statsTab:'week', ...options}, {shellHeading:() => '', nice:d => d, today:() => today});

test('the count matches ticking planned sets off a list, over thousands of made-up weeks', () => {
  let seed = 7;
  const next = n => { seed = seed * 48271 % 2147483647; return seed % n; };
  for (let run = 0; run < 3000; run++) {
    let state = plan();
    for (let d = 0; d < 7; d++) state.assignments[d] = next(3) ? state.templates[next(4)].id : null;
    if (next(2)) { const t = state.templates[next(4)]; state = setActiveSets(state, {templateId:t.id, exerciseIndex:0, count:1}, {confirmed:true}); }
    const today = addDays(MONDAY, next(9));
    for (let n = next(70); n > 0; n--) {
      const t = state.templates[next(4)], more = next(9) ? {} : next(2) ? {isWarmup:true} : {kind:'warmup'};
      state.logs.push(row(t, next(t.exercises.length + 1), next(5), addDays(MONDAY, next(10) - 1), more));
    }
    // A paper checklist: one line per planned set, crossed off by the first saved set that fits.
    const list = [], seen = new Set();
    for (let d = 0; d < 7; d++) state.templates.find(t => t.id === state.assignments[d])?.exercises.forEach((_, x) => {
      for (let s = 1; s <= expectedSetCount(state, state.assignments[d], x); s++) list.push(state.assignments[d] + x + '/' + s); });
    const planned = list.length;
    let saved = 0;
    for (const l of state.logs) {
      const line = l.templateId + l.exerciseIndex + '/' + l.set, max = state.templates.find(t => t.id === l.templateId).exercises[l.exerciseIndex]?.sets ?? 0;
      if (l.isWarmup || l.kind || l.date < MONDAY || l.date > SUNDAY || l.date > today || l.set < 1 || l.set > max || seen.has(line + l.date)) continue;
      seen.add(line + l.date); saved++;
      if (list.includes(line)) list.splice(list.indexOf(line), 1);
    }
    const before = JSON.stringify(state), w = weekSummary(state, MONDAY, today);
    assert.deepEqual([w.planned, w.done, w.saved, w.extra, w.open + w.review], [planned, planned - list.length, saved, saved - planned + list.length, list.length]);
    assert.ok(w.finished <= w.workouts && w.openWorkouts <= w.workouts && w.finished >= 0);
    assert.doesNotMatch(page(state, today), /NaN|undefined|Infinity|style=/);
    assert.equal(JSON.stringify(state), before, 'nothing is changed');
  }
});

test('the sentence is right when the plan is unmet, met, passed or moved to another day', () => {
  const state = plan(), [a, b] = uppers(state), size = t => t.exercises.reduce((n, e) => n + e.sets, 0);
  assert.equal(say(state), `Not yet. ${size(a) + size(b)} sets to go in 2 workouts.`);
  doAll(state, a, MONDAY);
  assert.equal(say(state, SUNDAY), `Not yet. ${size(b)} sets to go in 1 workout, and the week ends today.`);
  doAll(state, b, addDays(MONDAY, 5)); // Not its planned day.
  assert.equal(say(state, SUNDAY), 'Yes, apart from sets marked [PT Review].');
  for (const t of state.templates.filter(t => requiresPtReview(t))) doAll(state, t, addDays(MONDAY, 2));
  assert.equal(say(state, SUNDAY), 'Yes. You did everything you planned.');
  assert.equal(say(state, '2027-01-05'), 'You did everything you planned.');
  doAll(state, a, SUNDAY);
  assert.equal(weekSummary(state, MONDAY, SUNDAY).extra, size(a));
  assert.equal(say(state, SUNDAY), 'Yes. You did everything you planned.');
});

test('extra sets of one lift never hide a skipped one', () => {
  const state = plan(), [a] = uppers(state);
  doAll(state, a, MONDAY);
  state.logs = state.logs.filter(l => l.exerciseIndex !== 1);
  for (let d = 1; d < 5; d++) state.logs.push(row(a, 0, 1, addDays(MONDAY, d)));
  const w = weekSummary(state, MONDAY, FRIDAY);
  assert.deepEqual([w.finished, w.extra], [0, 4]);
  assert.equal(w.planned - w.done, w.open + w.review);
});

test('an empty plan, a past week and a coming week are stated plainly', () => {
  assert.equal(say(emptyState()), 'No workouts are scheduled.');
  const state = plan(), all = weekSummary(state, MONDAY, FRIDAY).planned;
  doAll(state, uppers(state)[0], MONDAY);
  assert.equal(say(state, '2027-01-05'), `You did ${state.logs.length} of ${all} planned sets.`);
  assert.equal(say(state, FRIDAY, '2026-12-28'), `${all} sets planned in 4 workouts.`);
  assert.match(page(state, FRIDAY, {selectedWeekStart:'2026-12-14'}), /Compared with the plan you have today/);
});

test('[PT Review] sets are never "to go", and the label always shows', () => {
  const state = plan(), lower = state.templates.find(t => requiresPtReview(t));
  doAll(state, lower, MONDAY);
  state.logs.pop();
  assert.match(text(page(state)), /sets marked \[PT Review\] are not counted as to go\. PT Review is not medical clearance\./);
  assert.match(page(state), /Mon <b>Lower [AB] \[PT Review\]<\/b>/);
  assert.equal(workoutLabel({name:'Legs', requiresClinicalReview:true, exercises:[]}), 'Legs [PT Review]');
  // One marked exercise in an ordinary workout keeps its label after every set is saved.
  const mixed = plan(), [upper] = uppers(mixed);
  upper.exercises[0].name += ' [PT]';
  doAll(mixed, upper, MONDAY);
  assert.match(page(mixed), /Mon <b>Upper [AB] · includes \[PT Review\]<\/b>/);
  for (const day of Object.keys(state.assignments)) if (state.assignments[day] !== lower.id) state.assignments[day] = null;
  state.logs = [];
  assert.equal(say(state), 'All planned sets are marked [PT Review].');
});

test('while a symptom pauses anything, the tab shows only what was done', () => {
  const cases = {weakness:{date:'2026-11-20', functionChange:'new_weakness'}, walking:{functionChange:'walking_change'}, pain:{severity:4, location:'back'},
    numbness:{numbness:true, date:addDays(FRIDAY, -6)}};
  for (const [name, entry] of Object.entries(cases)) for (const some of [false, true]) {
    const state = plan();
    if (some) doAll(state, uppers(state)[0], MONDAY);
    state.symptomLogs = [symptom(entry)];
    const shown = text(page(state));
    assert.doesNotMatch(shown, /to go|Not yet|below plan|of \d+ planned|of \d+ workouts/i, name);
    assert.doesNotMatch(page(state), /class="plan"/, name);
    assert.match(shown, /nothing is shown as still to do/, name);
    assert.equal(say(state), some ? `You did ${state.logs.length} sets from your plan this week.` : 'No planned sets saved this week.');
  }
  const rest = plan(); // Only [PT Review] sets are left, and the weakness is weeks old.
  for (const t of uppers(rest)) doAll(rest, t, MONDAY);
  rest.symptomLogs = [symptom({date:'2026-11-20', functionChange:'new_weakness'})];
  assert.match(text(page(rest)), /nothing is shown as still to do/);
  const state = plan();
  state.symptomLogs = [symptom({date:'2026-11-20', functionChange:'new_weakness'}), symptom({date:'2026-11-22', notes:settledNote('2026-11-20')})];
  assert.match(say(state), /^Not yet\./, 'a settled weakness no longer pauses it');
});

test('workout names from the owner are escaped', () => {
  const state = plan();
  uppers(state)[0].name = '<img src=x>';
  doAll(state, state.templates.find(t => t.name.startsWith('<')), MONDAY);
  assert.doesNotMatch(page(state), /<img/);
});
