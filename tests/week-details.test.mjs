import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, emptyState } from '../preview-v101/core.js';
import { addTaper } from '../preview-v101/v-taper.js';
import { requiresPtReview } from '../preview-v101/exercise-clearance.js';
import { liftTrends } from '../preview-v101/muscle-stats.js';
import { statsView } from '../preview-v101/stats-view.js';
import { lineChart, nearest } from '../preview-v101/week-chart.js';
import { liftCards } from '../preview-v101/week-details.js';
import { recentSessions } from '../preview-v101/week-summary.js';

const TODAY = '2026-12-25', nice = d => d;
const plan = () => { const {state} = addTaper(emptyState()); for (const t of state.templates) state.assignments[t.day] = t.id; return state; };
const row = (t, x, set, date, more = {}) => ({id:[t.id, x, set, date, Math.random()].join(), date, templateId:t.id, exerciseIndex:x, set, kg:10, reps:10, rpe:8, rest:90, notes:'', tempo:'', ...more});
const page = (state, options = {}, today = TODAY) => statsView(state, {statsTab:'week', ...options}, {shellHeading:() => '', nice, today:() => today});
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const marks = html => JSON.parse(html.match(/data-marks="([^"]+)"/)[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
const metric = (date, weight) => ({date, weight, calories:null, protein:null, sleep:null, recovery:null, waist:null});

test('falling lifts come first, at most four, and choosing one changes only the chart', () => {
  const state = plan(), [a] = state.templates.filter(t => !requiresPtReview(t));
  const change = [[10, 10], [12, 10], [10, 8], [12, 8], [8, 10], [11, 11]]; // Same, up, down, mixed, down, up.
  change.forEach(([kg, reps], x) => state.logs.push(row(a, x, 1, addDays(TODAY, -28)), row(a, x, 1, TODAY, {kg, reps})));
  assert.deepEqual(liftCards(liftTrends(state, TODAY)).map(l => l.result), ['Down', 'Down', 'Mixed', 'Same']);
  const first = page(state), pressed = html => html.match(/data-value="([^"]+)" aria-pressed="true">\s*<strong>/)[1];
  assert.match(text(first), /2 up · 1 same · 1 mixed · 2 down against about 4 weeks earlier/);
  assert.match(pressed(first), /\|[24]$/);
  const other = page(state, {weekLift:a.id + '|3'});
  assert.equal(pressed(other), a.id + '|3');
  assert.deepEqual(marks(other).map(m => m.text), [addDays(TODAY, -28) + ': 10 kg × 10', TODAY + ': 12 kg × 8']);
  assert.equal(pressed(page(state, {weekLift:'gone|9'})), pressed(first), 'a removed lift falls back to the first');
});

test('a lift under PT review keeps its label', () => {
  const state = plan(), t = state.templates.find(t => requiresPtReview(t));
  state.logs.push(row(t, 0, 1, addDays(TODAY, -28)), row(t, 0, 1, TODAY));
  assert.match(page(state), /was 10 kg × 10<br>\[PT Review\]/);
});

test('charts keep gaps, scale every size of number and read the nearest point', () => {
  let seed = 5;
  const next = n => { seed = seed * 48271 % 2147483647; return seed % n; };
  for (let run = 0; run < 500; run++) {
    const points = Array.from({length:1 + next(8)}, (_, i) => ({date:addDays(TODAY, i), value:next(5) ? next(2) ? next(500) : next(20) / 2 : null, text:'<' + i}));
    const html = lineChart(points, {label:'"Row" & press', nice}), real = points.filter(p => p.value !== null);
    if (real.length < 2) { assert.equal(html, ''); continue; }
    assert.doesNotMatch(html, /NaN|undefined|Infinity|style=|"Row"/);
    const all = marks(html);
    assert.equal(all.length, points.length);
    all.forEach((m, i) => assert.equal(m.y === null, points[i].value === null));
    const drawn = all.map((m, i) => ({y:m.y, value:points[i].value})).filter(m => m.y !== null);
    for (const p of drawn) { assert.ok(p.y >= 12 && p.y <= 142); for (const q of drawn) if (p.value > q.value) assert.ok(p.y <= q.y); }
    all.forEach((m, i) => assert.equal(nearest(all, m.x + 1), i));
  }
});

test('a missing value breaks the line instead of being joined up', () => {
  const lines = values => (lineChart(values.map((value, i) => ({date:addDays(TODAY, i), value, text:''})), {label:'', nice}).match(/class="line"/g) ?? []).length;
  assert.deepEqual([lines([1, 2, 3]), lines([1, 2, null, 3, 4]), lines([1, null, 2])], [1, 2, 0]);
});

test('recent sessions and all-time sets match the saved sets', () => {
  const state = plan(), [a, b] = state.templates;
  for (let back = 0; back < 9; back++) for (let s = 1; s <= 2; s++) state.logs.push(row(back % 2 ? a : b, 0, s, addDays(TODAY, -back * 3)));
  state.logs.push(row(a, 1, 1, TODAY), row(a, 1, 1, TODAY), row(a, 2, 1, TODAY, {isWarmup:true}), row(a, 2, 1, addDays(TODAY, 1)));
  const recent = recentSessions(state, TODAY, 6);
  assert.equal(recent.length, 6);
  assert.deepEqual(recent.slice(0, 2).map(r => [r.date, r.sets]).sort(), [[TODAY, 1], [TODAY, 2]].sort());
  assert.match(text(page(state)), /All-time sets 19 6 sets until 25/);
  assert.match(text(page(state, {selectedWeekStart:'2026-12-07'})), /All-time sets 10 Up to 2026-12-13\. 15 sets until 25/);
});

test('body weight never guesses a missing week', () => {
  const state = plan();
  assert.match(text(page(state)), /No weight saved yet/);
  for (const [back, kg] of [[0, 77], [1, 77.4], [14, 78], [28, 78.6], [29, 78.2]]) state.metrics.push(metric(addDays(TODAY, -back), kg));
  assert.match(text(page(state)), /77\.2 kg Down 1\.2 kg in 4 weeks/);
  assert.deepEqual(marks(page(state)).map(m => m.y === null), [false, true, false, true, false]);
  assert.match(page(state), /Week to 2026-12-18: no reading/);
  state.metrics = state.metrics.slice(2, 3);
  assert.match(text(page(state)), /78 kg Last reading, 2026-12-11\. None in these 7 days\./);
});

test('names are escaped and drawing changes nothing', () => {
  const state = plan(), [a] = state.templates;
  a.name = '<img src=x>'; a.exercises[0].name = '"><img src=y>';
  state.logs.push(row(a, 0, 1, addDays(TODAY, -28)), row(a, 0, 1, TODAY));
  const before = JSON.stringify(state);
  assert.doesNotMatch(page(state), /<img/);
  assert.equal(JSON.stringify(state), before);
});
