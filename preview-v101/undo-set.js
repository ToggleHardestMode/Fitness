// Undo for hand-saved working sets. History lives in memory only; saved records keep their existing shape.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// What one save changed: added sets have no earlier version, edited sets keep theirs.
export function savedSetChanges(previous, next) {
  const earlier = new Map(previous.logs.map(log => [log.id, log]));
  return next.logs
    .filter(log => !same(earlier.get(log.id), log))
    .sort((a, b) => a.set - b.set)
    .map(after => ({ before: earlier.get(after.id) ?? null, after }));
}

// The latest change that still matches the saved record. After a reload there is no history,
// so use the last set added to the workout on screen (records are stored in the order added).
export function lastSavedSet(state, history, { date, templateId }) {
  const shown = log => log.date === date && log.templateId === templateId;
  const change = history.findLast(({ after }) => shown(after) &&
    same(state.logs.find(log => log.id === after.id), after));
  if (change) return change;
  const after = state.logs.findLast(shown);
  return after ? { before: null, after } : null;
}

export function undoSavedSet(state, { before, after }) {
  const index = state.logs.findIndex(log => log.id === after.id);
  if (index < 0 || !same(state.logs[index], after)) throw Error('That set has changed since. Nothing was undone.');
  const next = structuredClone(state);
  if (before) next.logs[index] = structuredClone(before);
  else next.logs.splice(index, 1);
  return next;
}

export function describeUndo(state, { before, after }) {
  const exercise = state.templates.find(t => t.id === after.templateId)?.exercises[after.exerciseIndex];
  const unit = exercise?.repUnit === 'seconds_per_side' ? 'seconds per side' : 'reps';
  const values = log => `${log.kg} kg × ${log.reps} ${unit}`;
  const name = `set ${after.set} of ${after.exerciseName ?? exercise?.name}`;
  if (!before) {
    return {
      label: `Undo last set · ${name}`,
      question: `Remove ${name} (${values(after)}) saved for ${after.date}? Only this set is deleted.`,
      done: `Removed ${name}.`
    };
  }
  const change = values(before) === values(after)
    ? `${values(after)} stays. Effort, ratings, rest and notes return to the earlier save.`
    : `It returns from ${values(after)} to ${values(before)}, with its earlier effort and notes.`;
  return {
    label: `Undo last edit · ${name}`,
    question: `Undo your last edit to ${name}, saved for ${after.date}? ${change}`,
    done: `Restored the earlier version of ${name}.`
  };
}
