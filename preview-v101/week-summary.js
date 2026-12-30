// "Did I do what I planned this week?" Read-only: counts saved working sets against today's plan and changes nothing.
// Which lifts are paused or marked for PT review is never decided here; it comes from the app's existing safety rules.
import { addDays, weekDates } from './core.js';
import { expectedSetCount } from './active-sets.js';
import { requiresPtReview } from './exercise-clearance.js';
import { concerningSymptoms } from './finish-summary.js';
import { openWeakness } from './symptom-journal.js';
import { carefulState, nextExercise, syncPause } from './sync-safety.js';

const sets = n => n + (n === 1 ? ' set' : ' sets');
const workouts = n => n + (n === 1 ? ' workout' : ' workouts');
export const PT = '[PT Review]';

// The plan's own prefix is dropped to fit a phone. The PT label always stays.
export function workoutLabel(template) {
  const name = template.name.replace(/^V\d[\w.]* V-taper · /, '');
  if (name.includes(PT)) return name;
  if (template.requiresClinicalReview) return name + ' ' + PT;
  return template.exercises.some(exercise => requiresPtReview(template, exercise)) ? name + ' · includes ' + PT : name;
}

// Saved working sets that count: real exercises, no warm-ups, duplicates or future dates.
function countedSets(state, today) {
  const templates = new Map(state.templates.map(t => [t.id, t])), seen = new Set();
  return state.logs.flatMap(row => {
    const template = templates.get(row.templateId), exercise = template?.exercises[row.exerciseIndex];
    if (!exercise || row.date > today || row.isWarmup || row.kind === 'warmup') return [];
    if (!Number.isInteger(row.set) || row.set < 1 || row.set > exercise.sets) return [];
    const key = JSON.stringify([row.templateId, row.exerciseIndex, row.set]), id = row.date + key;
    if (seen.has(id)) return [];
    seen.add(id);
    return [{date:row.date, key, template}];
  });
}

// One line for each workout on each date, newest first.
export function recentSessions(state, today, limit) {
  const sessions = new Map();
  for (const {date, template} of countedSets(state, today)) {
    const id = date + template.id, session = sessions.get(id) ?? {date, workout:workoutLabel(template), sets:0};
    session.sets++;
    sessions.set(id, session);
  }
  return [...sessions.values()].sort((a, b) => b.date.localeCompare(a.date) || a.workout.localeCompare(b.workout)).slice(0, limit);
}

export function weekSummary(state, monday, today) {
  const dates = weekDates(monday), byDay = new Map(dates.map(date => [date, {sets:0, names:new Set()}])), savedOn = new Map();
  for (const {date, key, template} of countedSets(state, today)) {
    const day = byDay.get(date);
    if (!day) continue;
    savedOn.set(key, (savedOn.get(key) ?? new Set()).add(date));
    day.sets++;
    day.names.add(workoutLabel(template));
  }
  const w = {dates, closed:dates[6] < today, upcoming:dates[0] > today, lastDay:dates[6] === today, planned:0, done:0, open:0,
    review:0, workouts:0, finished:0, openWorkouts:0, byDay, saved:[...byDay.values()].reduce((n, d) => n + d.sets, 0)};
  let paused = false;
  for (const template of state.templates) {
    const times = dates.filter((_, day) => state.assignments[day] === template.id).length;
    if (!times || !template.exercises.length) continue;
    let least = times, leastOpen = times;
    template.exercises.forEach((exercise, exerciseIndex) => {
      let left = 0, fewest = times;
      // A set counts on whichever day it was done. More of one set never stands in for another.
      for (let set = 1; set <= expectedSetCount(state, template.id, exerciseIndex); set++) {
        const n = Math.min(times, savedOn.get(JSON.stringify([template.id, exerciseIndex, set]))?.size ?? 0);
        w.planned += times;
        w.done += n;
        left += times - n;
        fewest = Math.min(fewest, n);
      }
      least = Math.min(least, fewest);
      if (!left) return;
      const {status, symptomPause} = nextExercise(state, {templateId:template.id, exerciseIndex, date:today});
      if (symptomPause && status !== 'pt-review') paused = true;
      if (status === 'pt-review' || (status === 'sync-wait' && requiresPtReview(template, exercise))) w.review += left;
      else { w.open += left; leastOpen = Math.min(leastOpen, fewest); }
    });
    w.workouts += times;
    w.finished += least;
    w.openWorkouts += times - leastOpen;
  }
  w.extra = w.saved - w.done;
  // As careful as "Can I add a set?": any recent concern, an open weakness or an unfinished sync stops "to go".
  const recent = Array.from({length:7}, (_, back) => addDays(today, -back));
  w.pause = w.closed ? null : syncPause() ?? (paused || openWeakness(carefulState(state), today) ||
    state.templates.some(t => recent.some(day => concerningSymptoms(state, t.id, day))) ?
    'You logged a symptom, so nothing is shown as still to do. Open Train to see which lifts are paused.' : null);
  return w;
}

// What the opening sentence leaves out. Week and the weekly report say the same.
export const weekNotes = (w, isCurrent) => [w.pause,
  !w.pause && !w.closed && w.review && `${sets(w.review)} marked ${PT} ${w.review === 1 ? 'is' : 'are'} not counted as to go. PT Review is not medical clearance.`,
  w.extra && `${w.extra} extra ${w.extra === 1 ? 'set' : 'sets'} saved outside the plan.`,
  !isCurrent && w.planned && 'Compared with the plan you have today.'].filter(Boolean);

// The opening sentence. It never says "to go" for a paused lift or a [PT Review] set.
export function weekAnswer(w) {
  if (w.pause) return w.done ? `You did ${sets(w.done)} from your plan this week.` : 'No planned sets saved this week.';
  if (!w.planned) return 'No workouts are scheduled.';
  if (w.upcoming) return `${sets(w.planned)} planned in ${workouts(w.workouts)}.`;
  if (w.done === w.planned) return (w.closed ? '' : 'Yes. ') + 'You did everything you planned.';
  if (w.closed) return `You did ${w.done} of ${w.planned} planned sets.`;
  if (w.open) return `Not yet. ${sets(w.open)} to go in ${workouts(w.openWorkouts)}${w.lastDay ? ', and the week ends today' : ''}.`;
  return w.review < w.planned ? `Yes, apart from sets marked ${PT}.` : `All planned sets are marked ${PT}.`;
}
