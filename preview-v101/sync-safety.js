// Safety rules for next-set targets while two devices sync. The target, symptom and [PT Review] rules themselves do not
// change: they get a more careful copy of the records, which is never saved, or their answer is held back.
// Decision: docs/decisions/2026-12-26-optional-two-way-sync.md. With sync off, nothing here has any effect.
import { activeExercises } from './active-sets.js';
import { esc } from './html.js';
import { isConcern, recommendNextExercise } from './strength-journey.js';

const SERIOUS = ['new_weakness', 'worse_weakness', 'walking_change'];
const scope = e => JSON.stringify([e.date, e.timepoint, e.templateId ?? null, e.exerciseIndex ?? null]);
const exerciseOf = c => c.templateId + '|' + c.exerciseIndex;
let sync = null; // Null when no sync server is set.

const disputes = kind => (sync?.conflicts ?? []).filter(c => c.kind === kind).map(c => [c.local, c.server].filter(Boolean));

// Why no target may be shown at all, or null.
export function syncPause() {
  if (!sync) return null;
  if (!sync.known) return 'Checking when this device last synced. If this stays, open Tools and tap Sync now.';
  if (!sync.connected) return null;
  if (!sync.lastSync) return 'This device has not finished its first sync, so symptom entries from your other device may be missing. Open Tools to sync.';
  if (sync.missing.length) return 'Sync stopped because records are missing on this device. Open Tools to settle it.';
  return null;
}

// The records as the safety rules must see them. If the devices disagree about a symptom entry it counts as a concern, and
// if they disagree about a clearance that exercise counts as not cleared, until the owner chooses. A disputed entry also
// counts as unsure, so a general one pauses every lift.
export function carefulState(state) {
  const symptoms = disputes('symptom'), clearances = new Set(disputes('clearance').flat().map(exerciseOf));
  if (!symptoms.length && !clearances.size) return state;
  const worst = versions => {
    const entry = versions.filter(isConcern).sort((a, b) =>
      SERIOUS.includes(b.functionChange) - SERIOUS.includes(a.functionChange) || b.severity - a.severity)[0] ?? versions[0];
    return SERIOUS.includes(entry.functionChange) ? entry : { ...entry, functionChange: 'unsure' };
  };
  const entries = new Map((state.symptomLogs ?? []).map(e => [scope(e), e]));
  for (const versions of symptoms) entries.set(scope(versions[0]), worst(versions));
  return { ...state, symptomLogs: [...entries.values()],
    exerciseClearances: (state.exerciseClearances ?? []).filter(c => c.revokedDate !== undefined || !clearances.has(exerciseOf(c))) };
}

// Every screen gets its targets here, never straight from recommendNextExercise.
export function nextExercise(state, selection) {
  const plan = recommendNextExercise(carefulState(state), selection), reason = syncPause();
  if (!reason || ['pt-review', 'symptom-review', 'timed'].includes(plan.status)) return plan;
  const { reference, ...rest } = plan; // A starting weight from linked history is held back too.
  return { ...rest, status: 'sync-wait', targets: [], reason };
}

// Paused in Train: symptoms, or [PT Review] without a clearance. Recording a set that was done stays possible.
export const isPaused = plan => Boolean(plan.symptomPause) || plan.status === 'symptom-review' || plan.status === 'pt-review';

// What Focus Mode may offer: the active sets, and none for a paused exercise. Positions stay the same.
export const offeredExercises = (state, template, date) => activeExercises(state, template).map((exercise, exerciseIndex) =>
  isPaused(nextExercise(state, { templateId: template.id, exerciseIndex, date })) ? { ...exercise, sets: 0 } : exercise);

// Shown beside targets: what this device may not know yet.
export function syncNotes(now = new Date()) {
  if (!sync?.connected || syncPause()) return [];
  const notes = [];
  if (new Date(sync.lastSync).toDateString() !== now.toDateString())
    notes.push('Not synced today. Newer symptom entries from your other device may be missing.');
  if (disputes('symptom').length) notes.push('Your devices disagree about a symptom entry. It counts as a concern until you choose in Tools.');
  if (disputes('clearance').length) notes.push('Your devices disagree about a clearance. That exercise counts as not cleared until you choose in Tools.');
  return notes;
}
export const syncNote = () => syncNotes().map(note => `<p class="notice warn sync-note">${esc(note)}</p>`).join('');

const shown = () => JSON.stringify([syncPause(), syncNotes(), disputes('symptom'), disputes('clearance')]);
let last = shown();
// True if targets on screen must be drawn again.
export function setSyncSafety(info) {
  sync = info;
  const before = last;
  last = shown();
  return last !== before;
}
