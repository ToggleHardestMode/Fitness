// Focus Mode helpers. Existing recordSets validates and persists completed sets.
export function focusEntries(count, index, values) {
  if (!Number.isInteger(count) || count < 1 || !Number.isInteger(index) || index < 0 || index >= count) throw Error('Invalid Focus Mode set selection.');
  return Array.from({ length: count }, (_, i) => i === index ? { ...values, completed: true } : { completed: false });
}
export function nextPendingSet(logs, date, templateId, exerciseIndex, count, after = -1) {
  if (!Number.isInteger(count) || count < 1) return -1;
  const saved = new Set(logs.filter(l => l.date === date && l.templateId === templateId && l.exerciseIndex === exerciseIndex).map(l => l.set));
  for (let n = 1; n <= count; n++) {
    const i = (after + n) % count;
    if (!saved.has(i + 1)) return i;
  }
  return -1;
}
// Exercises sharing an (SS1) label alternate: the earliest unsaved round comes first, in the given order.
function supersetStep(logs, date, templateId, exercises, exercise, afterCurrent) {
  const label = /\(SS\d+\)/.exec(exercises[exercise].name)?.[0];
  const group = label ? exercises.map((_, i) => i).filter(i => exercises[i].name.includes(label)) : [];
  if (group.length < 2) return null;
  const start = group.indexOf(exercise) + Number(afterCurrent);
  return [...group.slice(start), ...group.slice(0, start)]
    .map(i => ({ exercise: i, set: nextPendingSet(logs, date, templateId, i, exercises[i].sets) }))
    .filter(step => step.set >= 0).sort((a, b) => a.set - b.set)[0] ?? null;
}
// Where to continue when a workout is opened, looking from the given exercise onward.
export function resumeFocusStep(logs, date, templateId, exercises, from = 0) {
  const exercise = nextPendingExercise(logs, date, templateId, exercises, from - 1);
  if (exercise < 0) return null;
  return supersetStep(logs, date, templateId, exercises, exercise, false) ??
    { exercise, set: nextPendingSet(logs, date, templateId, exercise, exercises[exercise].sets) };
}
// Where Focus Mode goes after a save.
export function nextFocusStep(logs, date, templateId, exercises, exercise, set) {
  const partner = supersetStep(logs, date, templateId, exercises, exercise, true);
  if (partner) return partner;
  const same = nextPendingSet(logs, date, templateId, exercise, exercises[exercise].sets, set);
  return same >= 0 ? { exercise, set: same }
    : resumeFocusStep(logs, date, templateId, exercises, exercise + 1);
}
// Seconds to rest after one newly saved set. None between superset partners, after the last set, or for another day.
export function restAfterSave({ logs, date, today, templateId, exercises, exercise, set, rest }) {
  if (date !== today || !Number.isInteger(rest) || rest < 1 || rest > 600) return 0;
  const next = nextFocusStep(logs, date, templateId, exercises, exercise, set);
  if (!next) return 0;
  const label = /\(SS\d+\)/.exec(exercises[exercise].name)?.[0];
  const midPair = label && next.exercise !== exercise && exercises[next.exercise].name.includes(label) && next.set <= set;
  return midPair ? 0 : rest;
}
export function nextPendingExercise(logs, date, templateId, exercises, after = -1) {
  if (!Array.isArray(exercises) || !exercises.length) return -1;
  for (let n = 1; n <= exercises.length; n++) {
    const i = (after + n) % exercises.length;
    if (nextPendingSet(logs, date, templateId, i, exercises[i].sets) >= 0) return i;
  }
  return -1;
}
