import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, emptyState } from '../preview-v101/core.js';
import { addTaper } from '../preview-v101/v-taper.js';
import { requiresPtReview } from '../preview-v101/exercise-clearance.js';
import { STATS_VIEWS, VIEWS_KEY, readViews, saveView } from '../preview-v101/stats-charts.js';
import { statsView } from '../preview-v101/stats-view.js';
import { weekAnswer, weekSummary } from '../preview-v101/week-summary.js';

const MONDAY = '2026-12-21', FRIDAY = '2026-12-25', SUNDAY = '2026-12-27', LATER = '2027-01-05';
const IDS = STATS_VIEWS.week.map(([id]) => id);
const plan = () => { const {state} = addTaper(emptyState()); for (const t of state.templates) state.assignments[t.day] = t.id; return state; };
let n = 0;
const doAll = (state, t, date) => { t.exercises.forEach((e, x) => { for (let set = 1; set <= e.sets; set++)
  state.logs.push({id:'m' + ++n, date, templateId:t.id, exerciseIndex:x, set, kg:10, reps:10, rpe:8, rest:90, notes:'', tempo:''}); }); };
const page = (state, week, today = FRIDAY, more = {}) => statsView(state, {statsTab:'week', statsViews:{week}, ...more}, {shellHeading:() => '', nice:d => d, today:() => today});
// Only the "This week" card: the picker and the cards below are the same in every design.
const card = html => html.split('</details>')[1].split('</section>')[0];
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const count = (html, kind) => html.split(`class="${kind}"`).length - 1;
const uppers = state => state.templates.filter(t => !requiresPtReview(t)), lowers = state => state.templates.filter(t => requiresPtReview(t));
const symptom = {id:'s1', date:FRIDAY, timepoint:'before', templateId:null, exerciseIndex:null, side:'none', location:'back', severity:4, tingling:false, numbness:false, functionChange:'none', notes:''};

const made = build => { const state = plan(); build(state); return state; };
const weeks = {
  'nothing planned':[emptyState()],
  'nothing saved':[plan()],
  unmet:[made(s => doAll(s, uppers(s)[0], MONDAY))],
  'only PT sets left':[made(s => uppers(s).forEach(t => doAll(s, t, MONDAY))), SUNDAY],
  met:[made(s => s.templates.forEach(t => doAll(s, t, addDays(MONDAY, 2)))), SUNDAY],
  passed:[made(s => [...s.templates, s.templates[0]].forEach((t, i) => doAll(s, t, addDays(MONDAY, i)))), SUNDAY],
  'every day trained, sets missing':[made(s => { s.templates.forEach((t, i) => doAll(s, t, addDays(MONDAY, i))); s.logs = s.logs.filter(l => l.set === 1); }), SUNDAY],
  'past, unmet':[made(s => doAll(s, uppers(s)[0], MONDAY)), LATER],
  'last day':[plan(), SUNDAY],
  'coming week':[plan(), '2026-12-18'],
  paused:[made(s => { doAll(s, uppers(s)[0], MONDAY); s.symptomLogs = [symptom]; })]
};

test('every layout shows the counted numbers for every kind of week', () => {
  for (const [name, [state, today = FRIDAY]] of Object.entries(weeks)) for (const id of IDS) {
    const at = `${name}, ${id}`, before = JSON.stringify(state), html = card(page(state, id, today, {selectedWeekStart:MONDAY})), said = text(html), w = weekSummary(state, MONDAY, today);
    assert.doesNotMatch(html, /NaN|undefined|Infinity|null|style=|-\d+ (sets?|workouts?)/, at);
    if (w.planned && !w.upcoming && !w.pause) {
      assert.match(said, new RegExp(`\\b${w.done} of ${w.planned} planned sets`), at);
      assert.match(said, new RegExp(`\\b${w.finished} of ${w.workouts} workouts`), at);
    }
    for (const day of w.byDay.values()) for (const workout of day.names) assert.ok(html.includes(`<b>${workout}`) || html.includes(workout), at);
    const gapFirst = id === 'left' && w.open && !w.pause && !w.closed && !w.upcoming;
    assert.ok(said.startsWith(gapFirst ? 'Not yet' + (w.lastDay ? ', and the week ends today.' : '.') : weekAnswer(w)), at + ': opens with the answer');
    const toGo = said.match(/(\d+) sets? to go/);
    assert.equal(toGo ? Number(toGo[1]) : 0, w.pause || w.closed || w.upcoming ? 0 : w.open, at + ': only open sets are to go');
    if (id === 'chart') {
      assert.equal(count(html, 'done'), w.saved, at + ': one mark for each saved set');
      assert.equal(count(html, 'plan'), w.pause ? 0 : w.closed ? w.planned - w.done : w.open, at);
    }
    assert.equal(JSON.stringify(state), before, 'nothing is changed');
  }
});

test('a pause and [PT Review] sets are as careful in every layout', () => {
  for (const id of IDS) {
    const paused = text(page(weeks.paused[0], id));
    assert.doesNotMatch(paused, /to go|Not yet|still planned|so far|below plan|of \d+ (planned|workouts)/i, id);
    assert.match(paused, /nothing is shown as still to do/, id);
    assert.doesNotMatch(card(page(weeks.paused[0], id)), /class="plan"|data-progress-percent/, id);
    const [state, today] = weeks['only PT sets left'], rest = text(page(state, id, today));
    assert.match(rest, /Yes, apart from sets marked \[PT Review\]\./, id);
    assert.doesNotMatch(rest, /to go in|\d+ sets? to go|Still planned/, id);
    assert.match(rest, /not counted as to go\. PT Review is not medical clearance\./, id);
    const lower = plan();
    doAll(lower, lowers(lower)[0], MONDAY);
    assert.match(card(page(lower, id)), /Mon <b>Lower [AB] \[PT Review\]<\/b>/, id);
  }
});

test('the design is remembered with the other views, and a damaged choice shows the first design', () => {
  const store = new Map(), storage = {getItem:k => store.get(k) ?? null, setItem:(k, v) => store.set(k, v)};
  assert.equal(readViews(storage).week, 'tally');
  const chosen = saveView(storage, readViews(storage), 'week', 'chart');
  assert.equal(readViews(storage).week, 'chart');
  assert.equal(chosen.muscles, 'bars');
  assert.deepEqual([...store.keys()], [VIEWS_KEY]);
  assert.throws(() => saveView(storage, chosen, 'week', 'gone'), /listed view/);
  for (const bad of [undefined, 'gone', {}, '<img>']) assert.equal(page(plan(), bad), page(plan(), 'tally'));
  const html = page(plan(), 'left');
  assert.equal(html.split('aria-pressed="true"').length - 1, 3, 'one tab, one look and one layout are pressed');
  assert.match(html, /data-tab="week" data-value="left" aria-pressed="true"/);
});

test('a look changes only the styling, never a word or number', () => {
  const plain = html => html.replace(/<div class="wk[^>]*>/, '').replace(/ aria-pressed="(true|false)"/g, '');
  for (const week of IDS) for (const [state, today = FRIDAY] of [weeks.unmet, weeks.paused]) {
    const show = look => statsView(state, {statsTab:'week', statsViews:{week, look}}, {shellHeading:() => '', nice:d => d, today:() => today});
    const calm = show('calm');
    assert.match(calm, /<div class="wk wk-page" data-look="calm">/);
    for (const [look] of STATS_VIEWS.look) assert.equal(plain(show(look)), plain(calm), look);
    for (const bad of ['gone', '"><img>', {}]) assert.equal(show(bad), calm);
  }
  for (const look of ['app', 'blend', 'bold']) assert.match(statsView(plan(), {statsTab:'week', statsViews:{look}}, {shellHeading:() => '', nice:d => d, today:() => FRIDAY}),
    new RegExp(`<div class="wk" data-look="${look}">`), 'keeps the app frame');
});
