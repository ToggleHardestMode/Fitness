import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState } from '../preview-v101/core.js';
import { addTaper } from '../preview-v101/v-taper.js';
import { homeView } from '../preview-v101/home-view.js';
import { lifetimeLifts, liftTrends } from '../preview-v101/muscle-stats.js';
import { statsView } from '../preview-v101/stats-view.js';
import { lifetimeTotals, lifetimeTrainingSets } from '../preview-v101/training-analytics.js';

const today = '2026-12-25';
const helpers = {today:() => today, nice:d => d, fmt:n => String(n), shellHeading:() => '', isPTReview:() => false};
const build = () => addTaper(emptyState()).state;
const row = (t, exerciseIndex, set, date, extra={}) => ({id:Math.random().toString(36), date, templateId:t.id, exerciseIndex, set,
  kg:20, reps:10, rpe:8, rest:90, ...extra});

test('totals match an independent recount over random histories', () => {
  let seed = 11; const next = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let run = 0; run < 500; run++) {
    const s = build();
    for (let n = 0; n < 60; n++) {
      const t = s.templates[Math.floor(next() * s.templates.length)], date = new Date(Date.UTC(2026,11,30 - Math.floor(next() * 400))).toISOString().slice(0,10);
      s.logs.push(row(t, Math.floor(next() * t.exercises.length), 1 + Math.floor(next() * 4), date,
        {kg:Math.floor(next() * 5) * 2, reps:8 + Math.floor(next() * 4), ...(next() < .1 ? {isWarmup:true} : {})}));
    }
    const valid = s.logs.filter(l => !l.isWarmup && l.date <= today && l.set <= s.templates.find(t => t.id === l.templateId).exercises[l.exerciseIndex].sets);
    const unique = [...new Set(valid.map(l => [l.date,l.templateId,l.exerciseIndex,l.set].join()))];
    const days = [...new Set(valid.map(l => l.date))].sort();
    assert.deepEqual(lifetimeTotals(s, today), {sets:unique.length, days:days.length, since:days[0] ?? null});
    // Lifts: group by exercise, first saved copy of a set wins, compare the best set of the first and last dates.
    const lifts = new Map();
    for (const l of valid) {
      const id = l.templateId + '|' + l.exerciseIndex; if (!lifts.has(id)) lifts.set(id, new Map());
      const byDate = lifts.get(id); if (!byDate.has(l.date)) byDate.set(l.date, new Map());
      if (!byDate.get(l.date).has(l.set)) byDate.get(l.date).set(l.set, l);
    }
    let compared = 0, up = 0;
    for (const byDate of lifts.values()) {
      const dates = [...byDate.keys()].sort(); if (dates.length < 2) continue;
      const best = d => [...byDate.get(d).values()].sort((a,b) => b.kg - a.kg || b.reps - a.reps)[0];
      const a = best(dates[0]), b = best(dates.at(-1)); compared++;
      if (b.kg >= a.kg && b.reps >= a.reps && (b.kg > a.kg || b.reps > a.reps)) up++;
    }
    assert.deepEqual(lifetimeLifts(s, today), {compared, up});
  }
});

test('a Strength Journey start date never shortens lifetime results', () => {
  const s = build(), t = s.templates[0];
  s.logs = [row(t,0,1,'2025-01-06',{kg:10}), row(t,0,1,'2026-12-21',{kg:20})];
  s.strengthJourneyStartDate = '2026-12-01';
  assert.deepEqual(lifetimeLifts(s, today), {compared:1, up:1});
  assert.equal(liftTrends(s, today)[0].start.first.date, '2025-01-06');
  assert.equal(lifetimeTotals(s, today).since, '2025-01-06');
  // Even when every session predates it, Stats lists each lift Home counts.
  s.logs = [row(t,0,1,'2025-01-06',{kg:10}), row(t,0,1,'2025-02-03',{kg:20})];
  assert.deepEqual(lifetimeLifts(s, today), {compared:1, up:1});
  const [lift] = liftTrends(s, today);
  assert.deepEqual([lift.start.result, lift.before], ['Up', null]);
  assert.match(statsView(s, {statsTab:'lifts'}, helpers), /All time: 1 of 1 lifts up[\s\S]*First, 6 Jan 2025: 10 kg × 10 · Up since/);
});

test('Home and Stats show the same all-time result with the year, and nothing before the first set', () => {
  const s = build(), t = s.templates[0], home = () => homeView(s, {}, helpers, {getItem:() => null});
  assert.doesNotMatch(home(), /All time/);
  s.logs = [row(t,0,1,'2025-01-06')];
  assert.match(home(), /Since 6 Jan 2025[\s\S]*<strong>1<\/strong><span>training day<[\s\S]*<strong>1<\/strong><span>set<[\s\S]*needs 2 sessions/);
  s.logs.push(row(t,0,1,'2026-12-21',{reps:12}), row(t,1,1,'2025-01-06'), row(t,1,1,'2026-12-21',{kg:22,reps:8}));
  assert.match(home(), /1 of 2<\/strong><span>lifts up/);
  const lifts = statsView(s, {statsTab:'lifts'}, helpers);
  assert.match(lifts, /All time: 1 of 2 lifts up/);
  assert.match(lifts, /First, 6 Jan 2025: 20 kg × 10 · Up since/);
  assert.match(lifts, /First, 6 Jan 2025: 20 kg × 10 · Mixed since/);
  assert.equal(lifetimeTrainingSets(s), 4);
});
