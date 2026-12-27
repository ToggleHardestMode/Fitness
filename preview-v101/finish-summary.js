// Read-only facts for the finish screen. Weights and reps are only ever suggested by recommendNextExercise, through sync-safety.js.
import { expectedSetCount } from './active-sets.js';
import { addDays, weekDates, weekdayOf } from './core.js';
import { compareSets } from './muscle-stats.js';
import { getExerciseJourney, isConcern } from './strength-journey.js';
import { carefulState, nextExercise } from './sync-safety.js';
import { mondayOf } from './week-window.js';

export const LEVELS = ['Resting', 'Spark', 'Rising', 'Blazing', 'Full power'];

// Share of this week's planned sets. Each planned set counts once, so extra sets add no power.
export function weekPower(state, date, today, without = null) {
  const planned = new Map(), done = new Map(), dates = new Set(weekDates(mondayOf(date)));
  for (const id of Object.values(state.assignments)) {
    state.templates.find(t => t.id === id)?.exercises.forEach((_, index) => {
      for (let set = 1; set <= expectedSetCount(state, id, index); set++) {
        const key = JSON.stringify([id, index, set]);
        planned.set(key, (planned.get(key) || 0) + 1);
      }
    });
  }
  let trained = false;
  for (const row of state.logs) {
    if (!dates.has(row.date) || row.date > today || row.isWarmup || row.kind === 'warmup' ||
      (without && row.date === without.date && row.templateId === without.templateId)) continue;
    trained = true;
    const key = JSON.stringify([row.templateId, row.exerciseIndex, row.set]);
    if (planned.has(key)) done.set(key, (done.get(key) || new Set()).add(row.date));
  }
  let total = 0, count = 0;
  for (const [key, times] of planned) {
    total += times;
    count += Math.min(times, done.get(key)?.size || 0);
  }
  const level = total && count === total ? 4 : count >= total * 0.7 && count ? 3 : count >= total * 0.35 && count ? 2 : trained ? 1 : 0;
  return {done:count, total, level};
}

// Today's top set against the previous session, and against every earlier one.
export function liftResults(state, templateId, date) {
  const template = state.templates.find(t => t.id === templateId);
  return template.exercises.map((exercise, index) => {
    const sessions = getExerciseJourney({...state, strengthJourneyStartDate:null}, templateId, index).sessions;
    const now = sessions.find(s => s.date === date), earlier = sessions.filter(s => s.date < date), before = earlier.at(-1) || null;
    const expected = expectedSetCount(state, templateId, index);
    const saved = now ? now.sets.filter(s => s.set <= expected).length : 0;
    const row = {name:exercise.name, timed:exercise.repUnit === 'seconds_per_side', expected, saved, now, before, result:null, best:''};
    if (!now || !before) return row;
    const result = compareSets(now, before);
    // With sets still missing, a lower top set says nothing about strength.
    row.result = saved < expected && result !== 'Up' && result !== 'Same' ? null : result;
    const kg = Math.max(...earlier.map(s => s.kg));
    const reps = Math.max(...earlier.filter(s => s.kg === kg).map(s => s.reps));
    if (now.kg > kg) row.best = 'Heaviest yet';
    else if (now.kg === kg && now.reps > reps) row.best = row.timed ? 'Longest yet' : kg ? 'Most reps yet at this weight' : 'Most reps yet';
    return row;
  });
}

const wholeWorkout = (row, templateId) => row.templateId == null || (row.templateId === templateId && row.exerciseIndex == null);
export const workoutCheck = (state, templateId, date, timepoint) =>
  (state.symptomLogs || []).find(row => row.date === date && row.timepoint === timepoint && wholeWorkout(row, templateId)) || null;
export const concerningSymptoms = (state, templateId, date) =>
  (carefulState(state).symptomLogs || []).some(row => row.date === date && (row.templateId == null || row.templateId === templateId) && isConcern(row));

export function nextDate(state, templateId, date) {
  for (let ahead = 1; ahead <= 7; ahead++) {
    const day = addDays(date, ahead);
    if (state.assignments[weekdayOf(day)] === templateId) return day;
  }
  return null;
}

// What the normal rules will say if the next-morning check is clear and recovery is 4 or 5.
// Only those two future facts are assumed, in a copy that is never saved. Missing before or after checks still block.
export function conditionalTargets(state, templateId, date) {
  const next = nextDate(state, templateId, date);
  if (!next) return {next:null, targets:[], reviewOnly:false};
  const symptomLogs = [...(state.symptomLogs || [])], metrics = state.metrics || [], known = metrics.find(m => m.date === next);
  if (!workoutCheck(state, templateId, date, 'next_day')) symptomLogs.push({date, timepoint:'next_day', templateId, exerciseIndex:null,
    side:'none', location:'none', severity:0, tingling:false, numbness:false, functionChange:'none', notes:''});
  const assumed = {...state, symptomLogs, metrics:[...metrics.filter(m => m !== known), {...known, date:next, recovery:known?.recovery ?? 4}]};
  const plans = state.templates.find(t => t.id === templateId).exercises.map((exercise, exerciseIndex) =>
    ({name:exercise.name, exerciseIndex, plan:nextExercise(assumed, {templateId, exerciseIndex, date:next})}));
  const targets = plans.filter(({plan}) => ['rep', 'load'].includes(plan.status) && plan.priorDate === date)
    .map(({name, exerciseIndex, plan}) => ({name, exerciseIndex, status:plan.status, sets:plan.targets}));
  return {next, targets, reviewOnly:plans.every(({plan}) => plan.status === 'pt-review')};
}

// The wandering duck: grown from Rising, and resting after symptoms in any workout today.
export const duckMood = (state, today) => ({ big: weekPower(state, today, today).level > 1,
  resting: state.templates.some(t => concerningSymptoms(state, t.id, today)) });
