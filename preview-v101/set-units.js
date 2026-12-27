// Display labels for one exercise's weight and count, read from its saved definition.
// Nothing is stored: the weight basis comes from the optional equipment note or a DB/Dumbbell name,
// and the count from the existing repUnit field.
const DUMBBELL = /\bdumbbells?\b|\bDBs?\b/i;

export const isTimed = exercise => exercise?.repUnit === 'seconds_per_side';

export const isPerDumbbell = exercise =>
  DUMBBELL.test(String(exercise?.equipment ?? '')) || DUMBBELL.test(String(exercise?.name ?? ''));

export const weightLabel = exercise => isPerDumbbell(exercise) ? 'kg per dumbbell' : 'kg total';

export const countLabel = exercise => isTimed(exercise) ? 'seconds per side' : 'reps';
