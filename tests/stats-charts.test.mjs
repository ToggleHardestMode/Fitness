import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState } from '../preview-v101/core.js';
import { addTaper } from '../preview-v101/v-taper.js';
import { STATUS, muscleStatus, muscleWeek } from '../preview-v101/muscle-stats.js';
import { MUSCLE_VIEWS, STATS_VIEWS, VIEWS_KEY, flowLinks, liftGroup, readViews, saveView } from '../preview-v101/stats-charts.js';
import { statsView } from '../preview-v101/stats-view.js';

const REGIONS = ['Biceps','Calves','Chest','Core','Front Delts','Glutes','Hamstrings','Lats','Quads','Rear Delts','Side Delts','Triceps','Upper Back'];
const work = (direct, indirect) => ({direct, indirect, total:direct + indirect});
const entry = (region, planned, actual, closed=false) => ({region, planned, actual, status:muscleStatus(planned, actual, closed)});
const near = (a, b, message) => assert.ok(Math.abs(a - b) < .06, `${message}: ${a} is not ${b}`);
const sum = (html, pattern) => [...html.matchAll(pattern)].reduce((n,m) => n + Number(m[1]), 0);
const pieces = html => Object.fromEntries(html.split(/(?=<(?:li|tr)[^>]* data-muscle=")/).slice(1).map(p => [p.match(/data-muscle="([^"]+)"/)[1], p]));
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const helpers = {shellHeading:() => '', nice:d => d, today:() => '2026-12-25'};

test('every shape is drawn to the counted sets, with halves, extra work and 25-set weeks', () => {
  let seed = 11;
  const next = n => { seed = seed * 48271 % 2147483647; return seed % n; };
  const seen = new Set();
  for (let run=0; run<80; run++) {
    const rows = REGIONS.map(region => entry(region, next(6) ? work(next(16), next(18) / 2) : work(0,0), next(5) ? work(next(16), next(18) / 2) : work(0,0), next(2) === 0));
    const drawn = Object.fromEntries(Object.entries(MUSCLE_VIEWS).map(([id, view]) => [id, view(rows, STATUS)]));
    const unit = 80 / Math.max(8, ...rows.map(r => Math.max(r.planned.total, r.actual.total)));
    for (const [id, html] of Object.entries(drawn)) {
      assert.doesNotMatch(html, /NaN|undefined|null|Infinity|style=/, id);
      assert.deepEqual(Object.keys(pieces(html)).sort(), REGIONS, id);
    }
    for (const {region, planned, actual, status} of rows) {
      seen.add(status);
      const scale = Math.max(planned.total, actual.total), p = id => pieces(drawn[id])[region];
      for (const [name, value] of [['st-direct', actual.direct], ['st-assist', actual.indirect]]) {
        near(sum(p('blocks'), new RegExp(`class="${name}"[^>]*? width="([\\d.]+)"`, 'g')) / 11, value, 'blocks ' + region);
        near(sum(p('groups'), new RegExp(`class="${name}"[^>]*? height="([\\d.]+)"`, 'g')) / unit, value, 'columns ' + region);
        near(sum(p('rings'), new RegExp(`class="${name}"[^>]*?dasharray="([\\d.]+)`, 'g')) / 100 * scale, value, 'ring ' + region);
      }
      near(sum(p('ducks'), /class="st-duck" x="([\d.]+)"/g) / 120 * scale, actual.total, 'duck ' + region);
      const flag = p('ducks').match(/st-flag" transform="translate\(([\d.]+)/);
      assert.equal(Boolean(flag), planned.total > 0);
      if (flag) near((flag[1] - 20) / 120 * scale, planned.total, 'flag ' + region);
      assert.deepEqual([...drawn.body.matchAll(/st-part (\w+)" data-part="([^"]+)"/g)].filter(m => m[2] === region).map(m => m[1]), [status]);
      assert.ok(drawn.body.includes(`${region} ${STATUS[status].toLowerCase()}`), 'the figure says ' + region);
      assert.equal((p('blocks').match(/st-empty/g) || []).length, Math.ceil(scale));
      const total = actual.total + (planned.total ? ' of ' + planned.total : '');
      for (const id of ['blocks','rings','groups','body','ducks']) assert.ok(text(p(id)).includes(total), id + ' ' + text(p(id)));
      assert.ok(text(p('table')).startsWith([region, actual.direct, actual.indirect, actual.total, planned.total || '–'].join(' ')));
      for (const id of Object.keys(MUSCLE_VIEWS)) assert.ok(p(id).includes(`st-status ${status}`) && p(id).includes(STATUS[status]), id + ' names the status');
    }
  }
  assert.deepEqual([...seen].sort(), Object.keys(STATUS).sort());
});

test('all views keep the notes, sorting and records; the original design is the default', () => {
  const {state} = addTaper(emptyState());
  for (const t of state.templates) state.assignments[t.day] = t.id;
  const t = state.templates[0];
  state.logs = [{id:'a', date:'2026-12-21', templateId:t.id, exerciseIndex:0, set:1, kg:20, reps:10, rpe:8, rest:90}];
  const before = structuredClone(state), page = (view, sort='az', s=state) =>
    statsView(s, {statsTab:'muscles', statsSort:sort, selectedWeekStart:null, statsViews:view && {muscles:view}}, helpers);
  assert.equal(page(undefined), page('bars'));
  assert.equal(page('nonsense'), page('bars'));
  assert.match(page('bars'), /class="st-bar"/);
  for (const [id] of STATS_VIEWS.muscles) {
    const html = page(id);
    assert.match(html, new RegExp(`data-value="${id}" aria-pressed="true"`));
    assert.match(html, /1 set saved this week · 1 counted here/);
    assert.match(html, /How this is counted/);
    assert.equal(html.includes('data-action="stats-sort"'), id !== 'groups', 'groups have a fixed order');
    assert.doesNotMatch(page(id, 'az', emptyState()), /NaN|undefined|null|Infinity/);
    if (id !== 'groups') {
      const first = sort => page(id, sort).match(/data-muscle="([^"]+)"/)[1];
      const gap = muscleWeek(state, '2026-12-21', '2026-12-25').rows.find(r => r.status === 'none').region;
      assert.deepEqual([first('az'), first('gaps')], ['Biceps', gap]);
    }
  }
  assert.deepEqual(state, before);
});

const DESIGN = {week:'tally', look:'calm', app:'calm'}; // The Week tab's design is kept in the same place.
test('the chosen view is remembered apart from records, and bad values fall back', () => {
  const store = new Map(), storage = {getItem:k => store.get(k) ?? null, setItem:(k,v) => store.set(k,v)};
  assert.deepEqual(readViews(storage), {muscles:'bars', overlap:'bars', ...DESIGN});
  const chosen = saveView(storage, readViews(storage), 'muscles', 'rings');
  assert.deepEqual(chosen, {muscles:'rings', overlap:'bars', ...DESIGN});
  assert.deepEqual(readViews(storage), chosen);
  assert.deepEqual([...store.keys()], [VIEWS_KEY]);
  for (const bad of ['', '{', 'null', '[]', '5', '{"muscles":"gone"}', '{"muscles":{}}']) {
    store.set(VIEWS_KEY, bad);
    assert.deepEqual(readViews(storage), {muscles:'bars', overlap:'bars', ...DESIGN}, bad);
  }
  assert.throws(() => saveView(storage, chosen, 'muscles', 'gone'), /listed view/);
  assert.throws(() => saveView(storage, chosen, 'body', 'bars'), /listed view/);
  const full = {getItem() { throw Error('blocked'); }, setItem() { throw Error('full'); }};
  assert.deepEqual(readViews(full), {muscles:'bars', overlap:'bars', ...DESIGN});
  assert.throws(() => saveView(full, chosen, 'muscles', 'table'), /Nothing changed/);
});

test('every Overlap view shows the plan totals, limits and spacing, with safe names', () => {
  const {state} = addTaper(emptyState());
  for (const t of state.templates) state.assignments[t.day] = t.id;
  const page = (view, s=state, muscle) => statsView(s, {statsTab:'overlap', statsViews:{overlap:view}, statsMuscle:muscle}, helpers);
  const weekOf = s => muscleWeek(s, '2026-12-21', '2026-12-25').week;
  const before = structuredClone(state), week = weekOf(state), {links} = flowLinks(week);
  const into = (list, region) => list.filter(l => l.region === region).reduce((n,l) => n + l.sets, 0);
  for (const region of REGIONS) assert.equal(into(links, region), week.planned[region].indirect, 'flow into ' + region);
  assert.deepEqual(links.filter(l => l.region === 'Biceps').map(l => [l.lift, l.sets]).sort(), [['Pulldowns', 2], ['Rows', 4]]);
  assert.equal(page(undefined), page('bars'));
  for (const [id] of STATS_VIEWS.overlap) {
    const html = page(id);
    assert.doesNotMatch(html, /NaN|undefined|null|Infinity|style=/, id);
    assert.match(text(html), /Lats 8 10 Upper Back 8 9 Rear Delts 8 9/);
    assert.match(html, /No muscle is scheduled on consecutive days/);
    assert.match(html, /Assists are estimates/);
  }
  assert.match(text(page('flow')), /Biceps gets 6 of its 8 weekly sets from other lifts: Rows 4, Pulldowns 2\./);
  assert.match(text(page('flow', state, 'Triceps')), /Triceps gets 4 of its 6 weekly sets from other lifts: Chest presses 3, Shoulder press 1\./);
  assert.match(text(page('flow', state, 'Calves')), /Biceps gets 6/, 'a muscle without help falls back');
  const balance = pieces(page('balance')), body = pieces(page('body'));
  for (const region of REGIONS) {
    const {direct, indirect, total} = week.planned[region];
    assert.ok(text(balance[region]).startsWith(`${direct} ${region} ${indirect}`), text(balance[region]));
    const widths = ['st-direct','st-assist'].map(name => sum(balance[region], new RegExp(`class="${name}"[^>]*? width="([\\d.]+)"`, 'g')));
    near(widths[0] / 100 * 8, direct, 'direct ' + region);
    near(widths[1] / 100 * 8, indirect, 'borrowed ' + region);
    assert.ok(text(body[region]).startsWith(`${region} ${indirect} of ${total}`), text(body[region]));
    const share = indirect > direct ? 'most' : indirect === direct ? 'half' : 'direct';
    assert.ok(page('body').includes(`st-part ${share}" data-part="${region}"`), region);
  }
  // Lifts the app doesn't group keep their own name, written safely; a lift without muscle details still gives the warning.
  const own = structuredClone(state), names = own.templates[0].exercises;
  const links2 = {planned:week.planned, balance:structuredClone(week.balance)};
  links2.balance.Biceps.sources.find(s => !s.direct).name = '<b>Sled drag</b>';
  assert.ok(flowLinks(links2).lifts.includes('<b>Sled drag</b>'));
  assert.deepEqual(['Heel-elevated goblet squat [PT]','Partial slider hamstring curl [PT]','Incline DB press','Incline DB supinating curl','Leg press'].map(liftGroup),
    ['Squats','Leg curls','Chest presses','Incline DB supinating curl','Leg press']);
  names[0].name = 'My own lift';
  assert.ok(weekOf(own).excludedPlan > 0);
  for (const [id] of STATS_VIEWS.overlap) assert.match(page(id, own), /this page is incomplete/);
  for (const [id] of STATS_VIEWS.overlap) assert.match(page(id, emptyState()), /No scheduled workouts with muscle details/);
  assert.deepEqual(state, before);
});
