// Form-only shortcuts for Focus Mode; no storage writes or automatic progression.
export const QUICK_RPE = Object.freeze([6, 7, 8, 9]);

export function stepReps(raw, delta) {
  if (delta !== 1 && delta !== -1) throw Error('Repetition adjustment must be +1 or -1.');
  if (!/^\d+$/.test(String(raw))) throw Error('Enter whole-number reps before using +1 or -1.');
  const current = Number(raw);
  if (!Number.isSafeInteger(current) || current < 1 || current > 100)
    throw Error('Repetitions must be between 1 and 100.');
  const next = current + delta;
  if (next < 1 || next > 100) throw Error('Repetitions must stay between 1 and 100.');
  return String(next);
}

export function chooseRpe(value) {
  const candidate = Number(value);
  if (!QUICK_RPE.includes(candidate)) throw Error('Choose one of the displayed RPE values.');
  return String(candidate);
}

// A shortcut into the editable RPE input. Never infer effort from completed reps.
export const EFFORT_CHOICES = [
  { left: '4+', label: 'Easy', rpe: '6' },
  { left: '3', label: 'Moderate', rpe: '7' },
  { left: '2', label: 'Hard', rpe: '8' },
  { left: '1', label: 'Very hard', rpe: '9' },
  { left: '0', label: 'Max', rpe: '10' },
  { left: 'unsure', label: 'Unsure', rpe: '' }
];

export function rpeFromRir(value) {
  const choice = EFFORT_CHOICES.find(item => item.left === value);
  if (!choice) throw Error('Choose how many clean reps were left.');
  return choice.rpe;
}

// The fields can be scrolled out of view, so the button shows what it will save.
export function controlledSaveLabel(kg, reps, timed = false) {
  if (String(kg ?? '') === '' || String(reps ?? '') === '') return 'Save · controlled form';
  return `Save ${kg} kg × ${reps}${timed ? ' s per side' : ''} · controlled form`;
}

// For a paused exercise the button asks for a record of what was done, never for a set to do.
export function recordSaveLabel(kg, reps, timed = false) {
  const typed = String(kg ?? '') !== '' && String(reps ?? '') !== '';
  return `Record a set you did${typed ? ` · ${kg} kg × ${reps}${timed ? ' s per side' : ''}` : ''} · controlled form`;
}

export function effortSummary(score, unsure = false) {
  if (score == null || score === '') return unsure ? 'Unrated · Edit RPE' : 'Exact RPE (optional)';
  const choice = EFFORT_CHOICES.find(item => item.rpe === String(score));
  return choice ? `${choice.label} · RPE ${score}` : `RPE ${score}`;
}
