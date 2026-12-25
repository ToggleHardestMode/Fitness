import test from 'node:test';
import assert from 'node:assert/strict';
import { addWorkouts, emptyState } from '../preview-v101/core.js';
import { addTaper } from '../preview-v101/v-taper.js';
import { v103Templates } from '../preview-v101/v103-data.js';
import { sevenDayWeightMetric } from '../preview-v101/metric-selectors.js';
import { bodyTrend, compareSets, liftTrends, muscleStatus, muscleWeek, overlapSummary, planLimits } from '../preview-v101/muscle-stats.js';
import { statsView } from '../preview-v101/stats-view.js';

const monday = '2026-12-21', friday = '2026-12-25', sunday = '2026-12-27';
const build = () => {
  const {state} = addTaper(emptyState());
  for (const t of state.templates) state.assignments[t.day] = t.id;
  return state;
};
const row = (t, exerciseIndex, set, date, extra={}) => ({id:[t.id,exerciseIndex,set,date].join(), date, templateId:t.id, exerciseIndex, set,
  kg:20, reps:10, rpe:8, rest:90, ...extra});
const session = (t, date) => t.exercises.flatMap((e,i) => Array.from({length:e.sets}, (_,s) => row(t,i,s+1,date)));
const get = (report, region) => report.rows.find(r => r.region === region);

// Independent reference: hand-written attribution, counted in whole half-sets. It shares no counting code with the app.
const D = {La:'Lats',U:'Upper Back',R:'Rear Delts',S:'Side Delts',C:'Chest',F:'Front Delts',B:'Biceps',T:'Triceps',Q:'Quads',H:'Hamstrings',G:'Glutes',K:'Calves',O:'Core'};
const TABLE = {
  0:['La>U R B','C>F T','La>B','C>F T','U>R B','S>','R>U','B>','T>'],
  1:['Q>G','Q>G','G>','K>','O>'],
  3:['U>R B','C>F T','La>U R B','F>S T','La>B','S>','R>U','T>','B>'],
  4:['Q>G','G>','H>G','K>','O>']
};
const muscles = (day, index) => {
  const [direct, assists] = TABLE[day][index].split('>');
  return {direct:D[direct], assists:assists.split(' ').filter(Boolean).map(k => D[k])};
};
function reference(state, today) {
  const days = Array.from({length:7}, (_,i) => '2026-12-' + (21 + i));
  const blank = () => Object.fromEntries(Object.values(D).map(r => [r, [0,0]])), planned = blank(), actual = blank();
  const credit = (target, day, index, n) => {
    const m = muscles(day, index);
    target[m.direct][0] += 2 * n;
    m.assists.forEach(r => { target[r][1] += n; });
  };
  const mapped = t => t.sourceVersion === 'V10.4 V-taper' && !t.edited;
  for (let d=0; d<7; d++) {
    const t = state.templates.find(x => x.id === state.assignments[d]);
    if (t && mapped(t)) t.exercises.forEach((e,i) => credit(planned, t.day, i, state.activeSets?.[t.id + '|' + i] ?? e.sets));
  }
  const unique = {};
  for (const l of state.logs) {
    const t = state.templates.find(x => x.id === l.templateId), e = t?.exercises[l.exerciseIndex];
    if (!days.includes(l.date) || l.date > today || l.kind === 'warmup' || l.isWarmup || !e || !(l.set >= 1 && l.set <= e.sets)) continue;
    unique[l.date + l.templateId + '/' + l.exerciseIndex + '/' + l.set] = [t, l.exerciseIndex];
  }
  const used = Object.values(unique);
  for (const [t,i] of used) if (mapped(t)) credit(actual, t.day, i, 1);
  return {planned, actual, counted:used.filter(([t]) => mapped(t)).length, unmapped:used.filter(([t]) => !mapped(t)).length};
}
const random = seed => () => { seed = seed * 48271 % 2147483647; return seed / 2147483647; };

test('muscle totals match an independent count over 2,000 messy histories', () => {
  const next = random(20261225), pick = n => Math.floor(next() * n);
  for (let run=0; run<2000; run++) {
    const s = build();
    if (pick(3) === 0) { const t = s.templates[pick(4)]; t.exercises[0].rest += 5; t.edited = true; }
    for (let d=0; d<7; d++) if (pick(4) === 0) {
      if (pick(2)) delete s.assignments[d]; else s.assignments[d] = s.templates[pick(4)].id;
    }
    s.activeSets = {};
    for (let n=pick(5); n; n--) { const t = s.templates[pick(4)], i = pick(t.exercises.length); s.activeSets[t.id + '|' + i] = 1 + pick(t.exercises[i].sets); }
    for (let n=pick(90); n; n--) {
      const t = s.templates[pick(4)];
      s.logs.push(row(t, pick(t.exercises.length + 1), pick(5), '2026-12-' + (19 + pick(11)), pick(12) ? {} : pick(2) ? {kind:'warmup'} : {isWarmup:true}));
      if (!pick(10)) s.logs.push({...s.logs.at(-1), id:'copy' + n});
      if (!pick(20)) s.logs.at(-1).templateId = 'missing';
    }
    const today = '2026-12-' + (21 + pick(12)), before = structuredClone(s), r = muscleWeek(s, monday, today), expected = reference(s, today);
    for (const {region, planned, actual} of r.rows) {
      assert.deepEqual([planned.direct*2, planned.indirect*2, planned.total*2], [...expected.planned[region], expected.planned[region][0] + expected.planned[region][1]]);
      assert.deepEqual([actual.direct*2, actual.indirect*2, actual.total*2], [...expected.actual[region], expected.actual[region][0] + expected.actual[region][1]]);
    }
    const c = r.reconcile;
    assert.deepEqual([c.counted, c.unmapped], [expected.counted, expected.unmapped]);
    assert.deepEqual([c.counted, c.unmapped], [r.week.loggedCount, r.week.excludedLogs]);
    assert.equal(c.saved, c.counted + c.unmapped + c.warmup + c.duplicate + c.invalid + c.future);
    assert.deepEqual(s, before);
  }
});

test('a hand-checked week: Upper A, Lower A and Upper B done, Lower B still to come', () => {
  const s = build(), [a,b,c] = s.templates;
  s.logs = [...session(a,monday), ...session(b,'2026-12-22'), ...session(c,'2026-12-24')];
  const r = muscleWeek(s, monday, friday);
  assert.deepEqual(r.rows.map(x => [x.region, x.actual.total, x.planned.total, x.status]), [
    ['Biceps',8,8,'covered'],['Calves',2,4,'started'],['Chest',6,6,'covered'],['Core',2,3,'started'],
    ['Front Delts',5,5,'covered'],['Glutes',4,8,'started'],['Hamstrings',0,2,'none'],['Lats',8,8,'covered'],
    ['Quads',4,6,'started'],['Rear Delts',8,8,'covered'],['Side Delts',5,5,'covered'],['Triceps',6,6,'covered'],['Upper Back',8,8,'covered']]);
  assert.equal(get(muscleWeek(s, monday, '2026-12-28'), 'Hamstrings').status, 'missed');
  assert.equal(get(muscleWeek(s, monday, sunday), 'Hamstrings').status, 'none');
});

test('assisting work cannot cover skipped direct sets, and no plan is never Covered', () => {
  const s = build(), [a,,c] = s.templates;
  const noCurls = t => (r => r.filter(l => !/curl/i.test(t.exercises[l.exerciseIndex].name)));
  s.logs = [...noCurls(a)(session(a,monday)), ...noCurls(c)(session(c,'2026-12-24')), ...session(a,'2026-12-23').filter(l => l.exerciseIndex === 0 || l.exerciseIndex === 2)];
  const biceps = get(muscleWeek(s, monday, friday), 'Biceps');
  assert.deepEqual([biceps.actual.direct, biceps.actual.total, biceps.status], [0,8,'started']);
  s.assignments = {};
  const r = muscleWeek(s, monday, friday);
  assert.equal(get(r,'Biceps').status, 'extra');
  assert.equal(get(r,'Hamstrings').status, 'off');
  assert.equal(muscleStatus({direct:2,total:4}, {direct:2,total:3.5}, false), 'started');
});

test('limits need an unmixed, unedited V-taper schedule; overlap uses the assigned plan', () => {
  const s = build(), o = overlapSummary(s, muscleWeek(s, monday, friday).week);
  assert.deepEqual(o.priorities, [{region:'Lats',planned:8,limit:10},{region:'Upper Back',planned:8,limit:9},{region:'Rear Delts',planned:8,limit:9}]);
  assert.deepEqual(o.shared.map(r => [r.region, r.indirect, r.total]),
    [['Biceps',6,8],['Triceps',4,6],['Front Delts',3,5],['Glutes',4,8],['Rear Delts',4,8],['Upper Back',4,8]]);
  assert.deepEqual(o.scheduledClose, []);
  s.assignments[2] = s.templates[0].id;
  assert.ok(overlapSummary(s, muscleWeek(s, monday, friday).week).scheduledClose.includes('Lats'));
  const mixed = addWorkouts(build(), v103Templates()).state;
  mixed.assignments[0] = mixed.templates.find(t => t.day === 0 && t.name.startsWith('V10.3')).id;
  assert.equal(planLimits(mixed), null);
  assert.equal(planLimits(emptyState()), null);
});

test('lift results use dominance, exact exercises and a session 21 to 35 days earlier', () => {
  const set = (kg,reps) => ({kg,reps});
  for (const [now,before,expected] of [[set(20,12),set(20,10),'Up'],[set(24,10),set(20,10),'Up'],[set(20,10),set(20,10),'Same'],
    [set(22,8),set(20,12),'Mixed'],[set(18,12),set(20,12),'Down'],[set(0,12),set(0,15),'Down'],[set(18,9),set(20,8),'Mixed']])
    assert.equal(compareSets(now,before), expected);
  const s = build(), [a,,c] = s.templates;
  const high = t => t.exercises.findIndex(e => /high row/i.test(e.name));
  s.logs = [row(a,0,1,'2026-11-16',{kg:10}), row(a,0,1,'2026-11-22',{kg:18}), row(a,0,2,'2026-11-22',{kg:18,reps:11}), row(a,0,1,'2026-11-30',{kg:19}),
    row(a,0,1,monday,{kg:22.25}), row(a,0,2,monday,{kg:20,reps:15}), row(a,0,1,'2026-12-28',{kg:99}),
    row(a,high(a),1,monday), row(c,high(c),1,'2026-11-23',{kg:5})];
  const lifts = liftTrends(s, friday), lat = lifts.find(l => l.workout === a.name && l.now.kg === 22.25);
  assert.deepEqual([lat.before.date, lat.before.kg, lat.before.reps, lat.result], ['2026-11-22',18,11,'Mixed']);
  assert.equal(lifts.length, 3);
  assert.ok(lifts.filter(l => /high row/i.test(l.name)).every(l => l.before === null && l.result === null));
  s.logs = [row(a,0,1,'2026-11-15',{kg:1}), row(a,0,1,monday)];
  assert.equal(liftTrends(s, friday)[0].before, null, '36 days earlier is outside the window');
});

test('weight change is exact, needs two readings in each week and never fills gaps', () => {
  const next = random(7), day = n => new Date(Date.UTC(2026,11,25-n)).toISOString().slice(0,10);
  for (let run=0; run<500; run++) {
    const s = emptyState();
    for (let n=-2; n<40; n++) if (next() < .6) s.metrics.push({date:day(n), weight:Math.round((70 + next() * 5) * 10) / 10});
    const t = bodyTrend(s, 'weight', friday);
    const pick = (from,to) => s.metrics.filter(m => m.date >= day(from) && m.date <= day(to)).map(m => BigInt(m.weight.toFixed(1).replace('.','')));
    const now = pick(6,0), old = pick(34,28), sum = v => v.reduce((a,b) => a+b, 0n);
    assert.deepEqual([t.now.count, t.before.count], [now.length, old.length]);
    if (now.length) assert.ok(Math.abs(t.now.average - sevenDayWeightMetric(s, friday).value) <= .05 + 1e-9);
    if (now.length < 2 || old.length < 2) { assert.equal(t.change, null); continue; }
    const top = sum(now) * BigInt(old.length) - sum(old) * BigInt(now.length), bottom = BigInt(now.length * old.length);
    const size = ((top < 0n ? -top : top) * 2n + bottom) / (2n * bottom);
    assert.equal(t.change * 10 || 0, Number(top < 0n ? -size : size));
  }
  const s = {...emptyState(), metrics:[{date:'2026-12-24',weight:72.35},{date:'2026-12-25',weight:72.35},{date:'2026-12-26',weight:99}]};
  assert.equal(bodyTrend(s,'weight',friday).now.average, 72.4);
  assert.equal(bodyTrend({...s, metrics:[{date:'2026-12-01',weight:null}]},'weight',friday).latest, null);
});

test('the page explains uncounted sets, escapes names and stays readable with no data', () => {
  const helpers = {today:() => friday, nice:d => d, shellHeading:() => ''};
  const page = (s, statsTab, more={}) => statsView(s, {statsTab, statsSort:'az', selectedWeekStart:null, ...more}, helpers);
  for (const tab of ['muscles','overlap','body','lifts']) assert.doesNotMatch(page(emptyState(), tab), /NaN|undefined|null|Infinity/);
  const s = build(), a = s.templates[0];
  a.exercises[0].name = '<img src=x>';
  s.logs = [row(a,0,1,monday,{kg:22.25}), row(s.templates[1],0,1,monday,{kind:'warmup'}), row(s.templates[2],0,1,'2026-12-24')];
  const html = page(s, 'muscles');
  assert.match(html, /3 sets saved this week · 1 counted here · 2 not counted: 1 without muscle details, 1 warm-up/);
  assert.match(html, /16 scheduled sets without muscle details/);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.doesNotMatch(html, /<img/);
  assert.match(page(s,'lifts'), /22\.25 kg × 10/);
  assert.match(page(s,'muscles',{statsSort:'gaps'}), /data-muscle="(?:Calves|Chest|Core)"[\s\S]*data-muscle="Upper Back"/);
  assert.doesNotMatch(page(build(),'muscles',{selectedWeekStart:'2026-12-28'}), /NaN|undefined|null/);
});
