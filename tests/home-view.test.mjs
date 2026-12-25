import test from 'node:test';
import assert from 'node:assert/strict';
import { addWorkouts, emptyState, parseWorkouts, STARTER_CSV } from '../preview-v101/core.js';
import { addTaper } from '../preview-v101/v-taper.js';
import { homeView, nextWorkout, workoutProgress } from '../preview-v101/home-view.js';

const friday = '2026-12-25', monday = '2026-12-21';
const build = () => {
  const {state} = addTaper(emptyState());
  for (const t of state.templates) state.assignments[t.day] = t.id;
  return state;
};
const row = (t, exerciseIndex, set, date, extra={}) => ({id:[t.id,exerciseIndex,set,date].join(), date, templateId:t.id, exerciseIndex, set,
  kg:20, reps:10, rpe:8, rest:90, ...extra});
const session = (t, date) => t.exercises.flatMap((e,i) => Array.from({length:e.sets}, (_,s) => row(t,i,s+1,date)));
const home = (state, today=friday) => homeView(state, {}, {today:() => today, nice:d => d, fmt:n => String(n), shellHeading:() => '',
  isPTReview:t => !!t.requiresClinicalReview}, {getItem:() => null});

test('progress respects active sets, repeats, warm-ups and skipped exercises', () => {
  const s = build(), t = s.templates[0];
  assert.deepEqual(workoutProgress(s, t, monday), {expected:16, done:0});
  s.activeSets = {[t.id + '|0']:1};
  s.logs = [row(t,0,1,monday), row(t,0,2,monday), row(t,1,1,monday), row(t,1,1,monday), row(t,1,2,monday,{kind:'warmup'}), row(t,2,1,friday), row(t,2,9,monday)];
  assert.deepEqual(workoutProgress(s, t, monday), {expected:15, done:2});
  assert.match(home(s, monday), /2 of 15 sets saved[\s\S]*Continue in Focus Mode/);
  s.logs = session(t, monday);
  assert.match(home(s, monday), /Finished · 15 of 15 sets saved/);
});

test('a saved set above the active count never replaces a missing active set', () => {
  const s = build(), t = s.templates[0];
  s.activeSets = {[t.id + '|0']:1};
  s.logs = session(t, monday).filter(l => !(l.exerciseIndex === 0 && l.set === 1));
  assert.deepEqual(workoutProgress(s, t, monday), {expected:15, done:14});
  assert.doesNotMatch(home(s, monday), /Finished/);
});

test('today, rest days and an empty plan each show one honest next step', () => {
  const s = build();
  assert.match(home(s), /data-focus="true"[\s\S]*data-workout-date="2026-12-25"[\s\S]*Start in Focus Mode/);
  assert.match(home(s), /PT Review is not medical clearance/);
  assert.equal(nextWorkout(s, '2026-12-26').date, '2026-12-28');
  const rest = home(s, '2026-12-26');
  assert.match(rest, /No workout scheduled today · Next: Monday 2026-12-28/);
  assert.doesNotMatch(rest, /Start in Focus Mode/);
  assert.match(home(emptyState()), /Set up your first workout/);
  assert.match(home({...s, assignments:{}}), /No workout scheduled/);
  for (const state of [emptyState(), {...s, assignments:{}}, s]) assert.doesNotMatch(home(state), /NaN|undefined|null|Infinity/);
});

test('gaps only claim today trains them while that workout is unfinished and scheduled', () => {
  const s = build(), [a,b,c,d] = s.templates;
  s.logs = [...session(a,monday), ...session(b,'2026-12-22'), ...session(c,'2026-12-24')];
  assert.match(home(s), /Not yet:<\/strong> Hamstrings[\s\S]*Started:<\/strong> Calves, Core, Glutes, Quads[\s\S]*trains all of these/);
  s.logs = [...session(a,monday), ...session(c,'2026-12-24')];
  assert.match(home(s), /trains all of these/);
  s.logs = [...session(b,'2026-12-22')];
  assert.match(home(s), /trains 5 of these 13: Hamstrings, Calves, Core, Glutes, Quads/);
  s.logs = session(d, friday);
  assert.doesNotMatch(home(s), /Today’s workout trains/);
});

test('workouts without muscle details are never reported as gaps, and names are escaped', () => {
  const s = addWorkouts(emptyState(), parseWorkouts(STARTER_CSV), true).state;
  s.templates.forEach(t => { t.name = '<img src=x>'; });
  const html = home(s);
  assert.match(html, /no muscle details/);
  assert.doesNotMatch(html, /Not yet|<img/);
});

test('body tiles show single readings with their date and never invent a trend', () => {
  const s = build();
  s.metrics = [{date:'2026-12-01', weight:73.2}, {date:'2026-11-27', waist:82}, {date:friday, waist:81}];
  assert.match(home(s), /73\.2 kg<\/strong><small>Last reading 2026-12-01/);
  assert.match(home(s), /81 cm<\/strong><small>Down 1 cm in 4 weeks/);
});
