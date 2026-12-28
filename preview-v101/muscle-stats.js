// Read-only statistics. Counting comes from weeklyReview; nothing here changes a record or a plan.
import { addDays, weekDates } from './core.js';
import { getExerciseJourney } from './strength-journey.js';
import { movesFor, weeklyReview } from './taper-review.js';
import { mappedMoves, priorities, regions, volume } from './v-taper.js';

export const STATUS = {covered:'Covered', started:'Started', none:'Not yet', missed:'Missed', off:'Not scheduled', extra:'Unscheduled'};

// Assisting work never stands in for skipped direct sets: both the direct sets and the total must be reached.
export function muscleStatus(planned, actual, closed) {
  if (!planned.total) return actual.total ? 'extra' : 'off';
  if (!actual.total) return closed ? 'missed' : 'none';
  return actual.direct >= planned.direct && actual.total >= planned.total ? 'covered' : 'started';
}

// Every saved row dated in the week lands in exactly one group.
export function reconcileWeek(state, monday, today) {
  const dates = new Set(weekDates(monday)), seen = new Set(), names = new Set();
  const templates = new Map(state.templates.map(t => [t.id, {t, moves:movesFor(t)}]));
  const count = {saved:0, counted:0, unmapped:0, warmup:0, duplicate:0, invalid:0, future:0};
  for (const row of state.logs) {
    if (!dates.has(row.date)) continue;
    count.saved++;
    const entry = templates.get(row.templateId), exercise = entry?.t.exercises[row.exerciseIndex];
    const key = JSON.stringify([row.date, row.templateId, row.exerciseIndex, row.set]);
    if (row.isWarmup || row.kind === 'warmup') count.warmup++;
    else if (row.date > today) count.future++;
    else if (!exercise || !Number.isInteger(row.set) || row.set < 1 || row.set > exercise.sets) count.invalid++;
    else if (seen.has(key)) count.duplicate++;
    else {
      seen.add(key);
      if (entry.moves?.[row.exerciseIndex]) count.counted++;
      else { count.unmapped++; names.add(exercise.name); }
    }
  }
  return {...count, unmappedNames:[...names].sort()};
}

export function muscleWeek(state, monday, today) {
  const week = weeklyReview(state, monday, today), closed = weekDates(monday)[6] < today;
  const rows = [...regions].sort().map(region => ({region, planned:week.planned[region], actual:week.actual[region],
    status:muscleStatus(week.planned[region], week.actual[region], closed)}));
  return {week, closed, rows, reconcile:reconcileWeek(state, monday, today)};
}

// Limits exist only in the V-taper plan, so a mixed or edited schedule has none.
export function planLimits(state) {
  const assigned = Object.values(state.assignments).map(id => state.templates.find(t => t.id === id)).filter(Boolean);
  if (!assigned.length || !assigned.every(mappedMoves)) return null;
  return volume(assigned.flatMap(t => mappedMoves(t).map(move => ({move, count:move.ceiling}))));
}

export function overlapSummary(state, week) {
  const limits = planLimits(state);
  return {
    priorities:priorities.map(region => ({region, planned:week.planned[region].total, limit:limits?.[region].total ?? null})),
    shared:regions.map(region => ({region, ...week.planned[region]})).filter(r => r.total && r.indirect >= r.direct)
      .sort((a,b) => b.indirect * a.total - a.indirect * b.total || a.region.localeCompare(b.region)),
    scheduledClose:regions.filter(r => week.spacing[r].adjacent),
    loggedClose:regions.filter(r => week.spacing[r].shortest === 1)
  };
}

// Dominance only: estimated one-rep maxes would add model error, especially at high reps.
export function compareSets(now, before) {
  const kg = Math.sign(now.kg - before.kg), reps = Math.sign(now.reps - before.reps);
  if (!kg && !reps) return 'Same';
  if (kg >= 0 && reps >= 0) return 'Up';
  return kg <= 0 && reps <= 0 ? 'Down' : 'Mixed';
}

export const changeText = (change, unit) =>
  change ? (change > 0 ? 'Up ' : 'Down ') + Math.abs(change) + ' ' + unit : 'No change';

const daysBetween = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;
export const longDate = date => new Date(date + 'T12:00:00Z')
  .toLocaleDateString('en-SG', {day:'numeric', month:'short', year:'numeric', timeZone:'UTC'});

// Latest session against the first one ever saved, whatever start date Strength Journey uses.
function sinceFirst(state, templateId, index, today) {
  const sessions = getExerciseJourney({...state, strengthJourneyStartDate:null}, templateId, index).sessions.filter(s => s.date <= today);
  return sessions.length < 2 ? null : {first:sessions[0], result:compareSets(sessions.at(-1), sessions[0])};
}
export function lifetimeLifts(state, today) {
  const results = state.templates.flatMap(t => t.exercises.map((_, index) => sinceFirst(state, t.id, index, today))).filter(Boolean);
  return {compared:results.length, up:results.filter(r => r.result === 'Up').length};
}

// The heaviest set, then most reps, on the same saved exercise about four weeks (21 to 35 days) apart.
export function liftTrends(state, today) {
  const rows = [];
  for (const template of state.templates) template.exercises.forEach((exercise, index) => {
    // Every lift stays listed; a Strength Journey start date only limits the four-week comparison.
    const sessions = getExerciseJourney({...state, strengthJourneyStartDate:null}, template.id, index).sessions.filter(s => s.date <= today);
    const now = sessions.at(-1);
    if (!now) return;
    const distance = s => Math.abs(daysBetween(s.date, now.date) - 28);
    const before = sessions.filter(s => distance(s) <= 7 && s.date >= (state.strengthJourneyStartDate || ''))
      .reduce((best, s) => !best || distance(s) < distance(best) ? s : best, null);
    rows.push({name:exercise.name, workout:template.name, workoutId:template.id, index, timed:exercise.repUnit === 'seconds_per_side',
      now, before, result:before ? compareSets(now, before) : null, start:sinceFirst(state, template.id, index, today)});
  });
  return rows.sort((a,b) => a.name.localeCompare(b.name) || a.workout.localeCompare(b.workout));
}

// Whole thousandths avoid binary fractions. Halves round away from zero.
const tenths = (numerator, count) =>
  Math.sign(numerator) * Math.floor((2 * Math.abs(numerator) + 100 * count) / (200 * count)) / 10;
export function bodyTrend(state, field, today, minimum = 2) {
  const windowEnding = end => {
    const start = addDays(end, -6);
    const records = state.metrics.filter(m => m.date >= start && m.date <= end && Number.isFinite(m[field]))
      .map(m => ({date:m.date, value:m[field]})).sort((a,b) => a.date.localeCompare(b.date));
    const sum = records.reduce((n,r) => n + Math.round(r.value * 1000), 0);
    return {start, end, records, sum, count:records.length, average:records.length ? tenths(sum, records.length) : null};
  };
  const windows = [28,21,14,7,0].map(back => windowEnding(addDays(today, -back)));
  const now = windows[4], before = windows[0];
  const latest = state.metrics.filter(m => m.date <= today && Number.isFinite(m[field]))
    .reduce((best, m) => !best || m.date > best.date ? m : best, null);
  const change = now.count >= minimum && before.count >= minimum ?
    tenths(now.sum * before.count - before.sum * now.count, now.count * before.count) : null;
  return {windows, now, before, minimum, change, latest:latest && {date:latest.date, value:latest[field]}};
}
