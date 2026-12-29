// Undo for hand-saved working sets. History lives in memory only; saved records keep their existing shape.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// An ID alone is not enough: an edited backup can hold the same ID twice.
const place = log => JSON.stringify([log.id, log.date, log.templateId, log.exerciseIndex, log.set]);

// What one save changed: added sets have no earlier version, edited sets keep theirs.
export function savedSetChanges(previous, next) {
  const earlier = new Map(previous.logs.map(log => [place(log), log]));
  return next.logs
    .filter(log => !same(earlier.get(place(log)), log))
    .sort((a, b) => a.set - b.set)
    .map(after => ({ before: earlier.get(place(after)) ?? null, after }));
}

// The latest change that still matches the saved record. After a reload there is no history,
// so use the last set added to the workout on screen (records are stored in the order added).
export function lastSavedSet(state, history, { date, templateId }) {
  const shown = log => log.date === date && log.templateId === templateId;
  const change = history.findLast(({ after }) => shown(after) &&
    same(state.logs.find(log => place(log) === place(after)), after));
  if (change) return change;
  const after = state.logs.findLast(shown);
  return after ? { before: null, after } : null;
}

export function undoSavedSet(state, { before, after }) {
  const index = state.logs.findIndex(log => place(log) === place(after));
  if (index < 0 || !same(state.logs[index], after)) throw Error('That set has changed since. Nothing was undone.');
  const next = structuredClone(state);
  if (before) next.logs[index] = structuredClone(before);
  else next.logs.splice(index, 1);
  return next;
}

const exerciseOf = (state, log) => state.templates.find(t => t.id === log.templateId)?.exercises[log.exerciseIndex];
const describeValues = (state, log) => `${log.kg} kg × ${log.reps} ` +
  (exerciseOf(state, log)?.repUnit === 'seconds_per_side' ? 'seconds per side' : 'reps');

// Saved sets of one exercise that are no longer ticked in the standard form.
export function untickedSets(state, { date, templateId, exerciseIndex }, ticked) {
  return state.logs.filter(log => log.date === date && log.templateId === templateId &&
    log.exerciseIndex === exerciseIndex && !ticked[log.set - 1]);
}
export function removeSets(state, logs) {
  const gone = new Set(logs.map(place));
  return { ...structuredClone(state), logs: state.logs.filter(log => !gone.has(place(log))) };
}
export function describeRemoval(state, logs) {
  const list = logs.map(log => `set ${log.set} (${describeValues(state, log)})`).join(', ');
  return `You unticked ${list}, already saved for ${logs[0].date}. Remove ${logs.length === 1 ? 'it' : 'them'}?`;
}

export function describeUndo(state, { before, after }) {
  const values = log => describeValues(state, log);
  const name = `set ${after.set} of ${after.exerciseName ?? exerciseOf(state, after)?.name}`;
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
