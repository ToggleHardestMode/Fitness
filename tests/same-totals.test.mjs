import assert from 'node:assert/strict';
import test from 'node:test';
import { setActiveSets } from '../preview-v101/active-sets.js';
import { addDays, emptyState } from '../preview-v101/core.js';
import { dashboardView } from '../preview-v101/dashboard-view.js';
import { FOOD_KEY } from '../preview-v101/food-diary-core.js';
import { weeklyTrainingAnalysis } from '../preview-v101/training-analytics.js';
import { trainingAnalyticsPanel } from '../preview-v101/training-analytics-ui.js';
import { weekAnswer, weekSummary } from '../preview-v101/week-summary.js';
import { latestLoggedWeek, recordsUpTo } from '../preview-v101/week-window.js';

const MONDAY = '2026-12-28', TODAY = '2026-12-29';
const helpers = { today: () => TODAY, nice: d => d, fmt: n => String(Math.round(n * 10) / 10), isPTReview: () => false, shellHeading: () => '' };
const exercise = (name, sets) => ({ name, muscle: 'Back', sets, min: 8, max: 12, rest: 90 });
const row = (date, set, exerciseIndex = 0, templateId = 'a', more = {}) => ({ id: [date, set, exerciseIndex, templateId].join('-'), date, templateId, exerciseIndex,
  exerciseName: 'Synthetic', muscle: 'Back', set, kg: 10, reps: 10, rpe: 7, rest: 90, notes: '', tempo: '', technique: 'controlled', ...more });
const metric = (date, weight, more = {}) => ({ date, weight, waist: null, calories: null, protein: null, sleep: null, recovery: null, ...more });
const plan = () => ({ ...emptyState(), templates: [{ id: 'a', name: 'Upper A', day: 0, exercises: [exercise('Row', 3), exercise('Curl', 2)] },
  { id: 'b', name: 'Upper B', day: 2, exercises: [exercise('Pulldown', 2)] }], assignments: { ...emptyState().assignments, 0: 'a', 2: 'b' } });
const reduce = (state, count) => setActiveSets(state, { templateId: 'a', exerciseIndex: 0, count }, { confirmed: true });
const diary = entries => ({ getItem: key => key === FOOD_KEY ? JSON.stringify({ version: 1, entries }) : null });
const food = (id, date, kcal) => ({ id: 'synthetic-' + id, date, name: 'Rice', occasion: 'meal', servings: 1, kcal, protein: 20, carbs: null, fat: null });
const report = (state, storage = diary([]), selectedWeekStart = null) =>
  dashboardView(state, { selectedWeekStart, strengthJourneyIndex: 0, strengthViewMetric: 'load', strengthHistoryFilter: 'all' }, helpers, storage);

test('the report counts nothing dated after today, and says what it left out', () => {
  const state = { ...plan(), logs: [row(MONDAY, 1), row('2026-12-31', 1)], metrics: [metric(MONDAY, 81), metric(TODAY, 80), metric('2026-12-31', 98, { sleep: 3 })] };
  const html = report(state, diary([food('a', MONDAY, 500), food('b', '2027-01-01', 4000)]));
  assert.match(html, /<strong>80\.5<\/strong>|80\.5 <small>kg/);
  assert.match(html, /Logged sets<\/div><div class="kpi-value">1</);
  assert.match(html, /1 saved set, 1 check-in, 1 Food Diary entry are dated after 2026-12-29\. They stay saved/);
  assert.match(html, /Average of recorded days, 2026-12-28 – today/);
  assert.doesNotMatch(html, /4,?500|4,?000 kcal|86\.3|98 kg/);
  assert.match(html, /<strong>1<\/strong>\s*<small>All-time saved/);
  assert.match(report({ ...state, logs: [], metrics: [metric('2026-12-31', 98)] }), /1 check-in is dated after 2026-12-29\. It stays saved/);
  assert.doesNotMatch(report({ ...plan(), logs: [row(MONDAY, 1)] }), /report-later/);
  assert.deepEqual([state.logs.length, state.metrics.length], [2, 3], 'nothing is removed from the records');
});

test('the latest logged week is never one that has not come', () => {
  const state = { ...plan(), logs: [row('2026-12-22', 1), row('2027-01-06', 1)] };
  assert.equal(latestLoggedWeek(recordsUpTo(state, null, TODAY).state), '2026-12-21');
  assert.equal(recordsUpTo(state, null, TODAY).diary, null, 'an unreadable diary stays unreadable');
});

test('scheduled sets follow the reduced count, and a set above it is extra', () => {
  const state = reduce({ ...plan(), logs: [1, 2].map(set => row(MONDAY, set)) }, 1), r = weeklyTrainingAnalysis(state, MONDAY);
  assert.deepEqual([r.planned, r.completed, r.assignedCompleted, r.extra, r.offPlan], [5, 2, 1, 1, 0]);
  assert.equal(r.days[0].status, 'partial');
  assert.equal(r.byMuscle.Back.planned, 5);
  assert.match(trainingAnalyticsPanel(state, MONDAY, TODAY), /Upper A: 1 of 3 planned · Some assigned sets logged · 1 extra/);
  assert.match(trainingAnalyticsPanel(state, MONDAY, TODAY), /1 saved set is above them and shown as extra/);
});

test('the report opens with the sentence Week shows, also during a pause', () => {
  const state = reduce({ ...plan(), logs: [row(MONDAY, 1), row(MONDAY, 1, 1), row(MONDAY, 2, 1)] }, 1);
  assert.ok(report(state).includes(weekAnswer(weekSummary(state, MONDAY, TODAY))));
  assert.match(report(state), /Not yet\. 2 sets to go in 1 workout\./);
  state.symptomLogs = [{ id: 's', date: TODAY, timepoint: 'before', templateId: null, exerciseIndex: null, severity: 0, side: 'none', location: 'none', tingling: false, numbness: false, functionChange: 'new_weakness', notes: '' }];
  const card = report(state).match(/id="report-week"[\s\S]*?<\/section>/)[0];
  assert.match(card, /You did 3 sets from your plan this week\.[\s\S]*You logged a symptom/);
  assert.doesNotMatch(card, /to go/);
});

test('Week and the report agree over thousands of made-up weeks', () => {
  let seed = 7;
  const pick = n => (seed = seed * 48271 % 2147483647) % n;
  for (let i = 0; i < 3000; i++) {
    let state = plan();
    if (pick(2)) state = reduce(state, 1 + pick(3));
    state.logs = Array.from({ length: pick(14) }, () => {
      const b = pick(3) === 0;
      return row(addDays(MONDAY, pick(10) - 1), 1 + pick(4), b ? 0 : pick(2), b ? 'b' : 'a', pick(8) ? {} : { isWarmup: true });
    });
    const today = addDays(MONDAY, pick(8)), r = weeklyTrainingAnalysis(recordsUpTo(state, null, today).state, MONDAY), w = weekSummary(state, MONDAY, today);
    assert.deepEqual([r.planned, r.completed], [w.planned, w.saved], JSON.stringify([today, state.logs, state.activeSets]));
    assert.equal(r.completed, r.assignedCompleted + r.offPlan + r.extra);
    assert.ok(r.days.every(d => d.assignedCompleted <= d.planned));
    assert.ok(r.assignedCompleted <= w.done, 'on schedule is never more than done');
  }
});
