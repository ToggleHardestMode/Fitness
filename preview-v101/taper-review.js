import { DAYS, weekDates } from './core.js';
import { activeSetKey, expectedSetCount } from './active-sets.js';
import { activeClearance } from './exercise-clearance.js';
import { carefulState } from './sync-safety.js';
import { responseStatus } from './strength-journey.js';
import { isV103OverlapTemplate } from './v103-data.js';
import { isV102OverlapTemplate, parseV102Coefficients, parseV103Coefficients } from './v102-overlap.js';
import { mappedMoves, regions, musclesOf, volume } from './v-taper.js';

const v102 = parseV102Coefficients(), v103 = parseV103Coefficients();
const gap = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;

// Mixed weeks can include earlier programs. Credit only their own mapped exercises.
export function movesFor(t) {
  const table = isV103OverlapTemplate(t) ? v103 : isV102OverlapTemplate(t) ? v102 : null;
  if (!table) return mappedMoves(t);
  return t.exercises.map(e => {
    const entry = table.get(DAYS[t.day] + '\u0000' + e.name);
    if (!entry || entry.sets !== e.sets) return null;
    return {muscle:regions.find(r => entry.weights[r] === 1), assists:regions.filter(r => entry.weights[r] === 0.5)};
  });
}

// A comparison of logged work only. This never proposes a change in load or sets.
function trend(state, group, recent) {
  const {template:t, index, sessions, pt} = group;
  const e = t.exercises[index], count = expectedSetCount(state, t.id, index);
  if (e.repUnit || recent.length < 3 || gap(recent[0], recent[2]) < 14 ||
      recent.some((d,i) => i && gap(recent[i-1], d) > 21)) return 'history';
  const rows = recent.map(d => [...sessions.get(d).values()].sort((a,b) => a.set - b.set));
  const {kg, rest} = rows[0][0];
  if (recent.some(d => (pt && !activeClearance(state, t.id, index, d)) ||
      responseStatus(state, d, t.id, index) === 'concerning')) return 'review';
  if (rows.some(sets => sets.length !== count || sets.some((s,i) => {
    const range = e.setTargets?.[i] ?? e;
    return s.set !== i + 1 || !Number.isFinite(kg) || s.kg !== kg || !Number.isFinite(rest) || s.rest !== rest ||
      s.technique !== 'controlled' || s.difficulty === 'too_hard' || !Number.isFinite(s.rpe) || s.rpe > 8 ||
      !Number.isInteger(s.reps) || s.reps < range.min || s.reps > range.max;
  }))) return 'different';
  const totals = rows.map(sets => sets.reduce((n,s) => n + s.reps, 0));
  const effort = rows.map(sets => sets.reduce((n,s) => n + s.rpe, 0));
  if (rows[2].every((s,i) => s.reps === (e.setTargets?.[i] ?? e).max)) return 'top';
  if (totals[2] < totals[0]) return 'decline';
  if (totals[2] > totals[0] || effort[2] < effort[0]) return 'progress';
  if (totals[1] !== totals[0] || effort[1] < effort[0]) return 'variable';
  return 'flat';
}

export function weeklyReview(saved, monday, today) {
  const state = carefulState(saved);
  const dates = weekDates(monday);
  if (monday !== dates[0]) throw Error('Choose a Monday for the weekly review.');
  const end = dates[6] < today ? dates[6] : today;
  const groups = new Map(), scheduled = [], logged = [], trends = [];
  const info = Object.fromEntries(regions.map(r => [r, {
    days:new Set(), dates:new Set(), flags:new Set(), sources:[], outside:[]
  }]));
  let excludedPlan = 0, excludedLogs = 0;
  for (const template of state.templates) {
    const moves = movesFor(template);
    template.exercises.forEach((exercise, index) => {
      const pt = template.requiresClinicalReview || template.name.includes('[PT Review]') || /\[PT\]/i.test(exercise.name);
      const move = moves?.[index];
      const source = {workout:template.name, name:exercise.name, planned:[], logged:[]};
      groups.set(activeSetKey(template.id, index), {template, index, move, pt, sessions:new Map(), source});
      dates.forEach((date, day) => {
        if (state.assignments[day] !== template.id) return;
        const count = expectedSetCount(state, template.id, index);
        if (!move) { excludedPlan += count; return; }
        scheduled.push({move, count, date});
        source.planned.push({day:DAYS[day], count});
        for (const r of musclesOf(move)) info[r].days.add(day);
      });
    });
  }
  for (const s of state.logs) {
    if (s.isWarmup || s.kind === 'warmup' || s.date > end) continue;
    const group = groups.get(activeSetKey(s.templateId, s.exerciseIndex));
    if (!group || !Number.isInteger(s.set) || s.set < 1 || s.set > group.template.exercises[group.index].sets) continue;
    const sessions = group.sessions;
    if (!sessions.has(s.date)) sessions.set(s.date, new Map());
    const sets = sessions.get(s.date);
    if (!sets.has(s.set)) sets.set(s.set, s);
  }
  for (const group of groups.values()) {
    const {template:t, index, sessions, move, pt, source} = group;
    const history = [...sessions.keys()].sort();
    if (move) {
      dates.forEach((date, day) => {
        if (sessions.has(date)) source.logged.push({day:DAYS[day], count:sessions.get(date).size});
      });
      if (source.planned.length || source.logged.length) {
        for (const r of musclesOf(move)) info[r].sources.push({...source, direct:move.muscle === r});
      }
    }
    if (!history.length) continue;
    if (history.at(-1) >= monday && !t.exercises[index].repUnit) {
      const recent = history.filter(d => !state.strengthJourneyStartDate || d >= state.strengthJourneyStartDate).slice(-3);
      const status = trend(state, group, recent);
      const totals = recent.map(d => [...sessions.get(d).values()].reduce((n,s) => n + Number(s.reps), 0));
      const lastSets = [...sessions.get(history.at(-1)).values()];
      const basis = status === 'flat' ? {kg:lastSets[0].kg, rest:lastSets[0].rest, sets:lastSets.length} : null;
      if (recent.length) trends.push({workout:t.name, name:t.exercises[index].name, status, recent, totals, basis});
    }
    for (const [date, sets] of sessions) {
      if (!move) { if (date >= monday) excludedLogs += sets.size; continue; }
      for (const r of musclesOf(move)) info[r].dates.add(date);
      if (date < monday) continue;
      logged.push({move, count:sets.size});
      const response = responseStatus(state, date, t.id, index);
      const rows = [...sets.values()], exercise = t.exercises[index];
      const hard = rows.some(s => s.rpe > 8 || s.technique === 'unstable' || s.difficulty === 'too_hard');
      const missing = rows.some(s => !Number.isFinite(s.rpe) || !s.technique);
      const outside = rows.find(s => {
        const range = exercise.setTargets?.[s.set - 1] ?? exercise;
        return !Number.isInteger(s.reps) || s.reps < range.min || s.reps > range.max;
      });
      for (const r of musclesOf(move)) {
        const flags = info[r].flags;
        if (pt && !activeClearance(state, t.id, index, date)) flags.add('PT review');
        if (response === 'concerning') flags.add('Review symptoms');
        if (response === 'unknown') flags.add('Journal incomplete');
        if (hard) flags.add('High effort or form issue');
        if (missing) flags.add('Rating missing');
        if (outside) info[r].outside.push(exercise.name + ' · ' + date + ' · set ' + outside.set);
      }
    }
  }
  const spacing = {}, balance = {};
  const planned = volume(scheduled), actual = volume(logged);
  // Compare with elapsed dates only. Work logged early or on another day still counts.
  const through = dates.filter(date => date < today).at(-1) ?? null;
  const elapsed = volume(scheduled.filter(row => row.date < today));
  for (const region of regions) {
    const {days, dates:seen, flags, sources} = info[region];
    const history = [...seen].sort(), last = history.at(-1);
    let shortest = null, closest = null;
    for (let i = 1; i < history.length; i++) {
      if (history[i] < monday) continue;
      const distance = gap(history[i-1], history[i]);
      if (shortest === null || distance <= shortest) {
        shortest = distance;
        closest = [history[i-1], history[i]];
      }
    }
    const weekdays = [...days].sort((a,b) => a - b);
    // A repeating schedule wraps from the last weekday to the first day next week.
    const plannedGap = weekdays.length ? Math.min(...weekdays.map((day, i) =>
      (weekdays[i+1] ?? weekdays[0] + 7) - day)) : null;
    if (shortest === 1) flags.add('Trained on consecutive days');
    spacing[region] = {adjacent:plannedGap === 1, last, age:last ? gap(last, end) : null,
      shortest, closest, plannedGap, weekdays:weekdays.map(day => DAYS[day]), flags:[...flags]};
    const due = elapsed[region].direct, done = actual[region].direct;
    const status = done < due ? 'below' :
      done && !planned[region].direct ? 'unscheduled' :
      done > planned[region].direct ? 'above' :
      !done && actual[region].indirect > 0 ? 'assists' : 'within';
    balance[region] = {due, status, sources, outside:info[region].outside};
  }
  return {dates, end, through, recovery:state.metrics.find(m => m.date === end)?.recovery ?? null,
    planned, actual, balance, spacing, trends, excludedPlan, excludedLogs,
    plannedCount:scheduled.reduce((n,r) => n + r.count, 0), loggedCount:logged.reduce((n,r) => n + r.count, 0)};
}

// A read-only comparison to the current schedule. Never feed grades into Train.
export function weeklyGrade(week, region) {
  const {sources, outside} = week.balance[region];
  const {weekdays, shortest, plannedGap, flags} = week.spacing[region];
  const pending = (label, reason) => ({label, reason, score:null, checks:[]});
  if (flags.includes('PT review') || flags.includes('Review symptoms'))
    return pending('Review', 'Check the PT or symptom flags below before interpreting this week.');
  if (week.through !== week.end)
    return pending('In progress', 'The grade appears after Sunday.');
  if (week.excludedPlan || week.excludedLogs)
    return pending('Partial data', 'Unmapped exercises could change the comparison.');
  if (!week.planned[region].direct)
    return pending('No target', 'No direct sets scheduled for this muscle.');
  if (!week.actual[region].total)
    return pending('No logs', 'No mapped working sets recorded for this muscle.');

  // Match each exercise within its workout. Moved days count, substitutions do not.
  const count = entries => entries.reduce((sum, row) => sum + row.count, 0);
  function work(direct) {
    const lifts = sources.filter(s => s.direct === direct);
    if (!lifts.length) return null;
    const miss = lifts.find(s => count(s.logged) !== count(s.planned));
    return {name:direct ? 'Direct work' : 'Assists', pass:!miss,
      detail:miss ? miss.workout + ' · ' + miss.name + ' · ' + count(miss.logged) + ' of ' + count(miss.planned) + ' sets' : ''};
  }
  const direct = work(true), assists = work(false);
  const days = new Set(sources.flatMap(s => s.logged.map(row => row.day))).size;
  const interval = shortest !== null && (shortest < plannedGap || shortest === 1);
  const spacing = {name:'Spacing', pass:days === weekdays.length && !interval,
    detail:days !== weekdays.length ? days + ' training days vs ' + weekdays.length + ' planned' :
      shortest === 1 ? 'Consecutive training days' : interval ? 'Shorter gap than scheduled' : ''};
  const issues = [];
  if (outside.length) issues.push('Outside the prescribed range · ' + outside[0]);
  if (flags.includes('High effort or form issue')) issues.push('RPE above 8, unstable form or rated too hard');
  if (flags.includes('Rating missing')) issues.push('Effort or technique missing');
  if (flags.includes('Journal incomplete')) issues.push('Symptom journal incomplete');
  const incomplete = flags.includes('Rating missing') || flags.includes('Journal incomplete');
  const execution = {name:'Set execution', pass:incomplete ? null : !issues.length, detail:issues.join(' · ')};
  const checks = [direct, assists, spacing, execution].filter(Boolean);
  const passed = checks.filter(c => c.pass).length;
  const label = incomplete ? 'Incomplete' : passed === checks.length ? 'Excellent' :
    direct.pass && execution.pass && passed === checks.length - 1 ? 'Good' : 'Review';
  return {label, score:incomplete ? null : passed + '/' + checks.length, checks};
}
