// Display labels for one exercise's weight and count, read from its saved definition.
// Nothing is stored: the weight basis comes from the optional equipment note or the name,
// and the count from the existing repUnit field. When the definition does not say, the label is plain "kg".
const DUMBBELL = /\bdumbbells?\b|\bDBs?\b/i;
const ONE_LOAD = /\bcable\b|\bstack\b|\bmachine\b|\bbarbell\b|\bsmith\b|\bpulldown\b|\bleg press\b/i;

const said = (exercise, pattern) =>
  pattern.test(String(exercise?.equipment ?? '')) || pattern.test(String(exercise?.name ?? ''));

// 'kg per dumbbell', 'kg total', or '' when the definition does not say (or says both).
export function weightBasis(exercise) {
  const perDumbbell = said(exercise, DUMBBELL), total = said(exercise, ONE_LOAD);
  if (perDumbbell === total) return '';
  return perDumbbell ? 'kg per dumbbell' : 'kg total';
}

export const weightLabel = exercise => weightBasis(exercise) || 'kg';

export const isTimed = exercise => exercise?.repUnit === 'seconds_per_side';

export const countLabel = exercise => isTimed(exercise) ? 'seconds per side' : 'reps';
