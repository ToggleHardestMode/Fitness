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
// Where Focus Mode goes after a save. Exercises sharing an (SS1) label alternate until the group is finished.
export function nextFocusStep(logs, date, templateId, exercises, exercise, set) {
  const pending = i => nextPendingSet(logs, date, templateId, i, exercises[i].sets);
  const label = /\(SS\d+\)/.exec(exercises[exercise].name)?.[0];
  const group = label ? exercises.map((_, i) => i).filter(i => exercises[i].name.includes(label)) : [];
  if (group.length > 1) {
    const start = group.indexOf(exercise) + 1;
    const [next] = [...group.slice(start), ...group.slice(0, start)]
      .map(i => ({ exercise: i, set: pending(i) })).filter(step => step.set >= 0)
      .sort((a, b) => a.set - b.set);
    if (next) return next;
  }
  const same = nextPendingSet(logs, date, templateId, exercise, exercises[exercise].sets, set);
  if (same >= 0) return { exercise, set: same };
  const other = nextPendingExercise(logs, date, templateId, exercises, exercise);
  return other >= 0 ? { exercise: other, set: pending(other) } : null;
}
export function nextPendingExercise(logs, date, templateId, exercises, after = -1) {
  if (!Array.isArray(exercises) || !exercises.length) return -1;
  for (let n = 1; n <= exercises.length; n++) {
    const i = (after + n) % exercises.length;
    if (nextPendingSet(logs, date, templateId, i, exercises[i].sets) >= 0) return i;
  }
  return -1;
}
