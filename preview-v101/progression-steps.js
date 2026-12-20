import { activeSetKey } from './active-sets.js';

const valid = kg => Number.isFinite(kg) && kg > 0 && kg <= 4 && Math.round(kg * 100) / 100 === kg;

export function validateExerciseSteps(state) {
  const map = state.exerciseStepsKg;
  if (map === undefined) return;
  if (!map || typeof map !== 'object' || Array.isArray(map))
    throw Error('Backup contains an invalid exercise increment list.');
  const keys = new Set(state.templates.flatMap(t => t.exercises.map((_, i) => activeSetKey(t.id, i))));
  for (const [key, kg] of Object.entries(map)) {
    if (!keys.has(key)) throw Error('Exercise increment refers to an unknown workout or exercise.');
    if (!valid(kg)) throw Error('Enter an increment of 0.01 to 4 kg with at most two decimal places.');
  }
}

export function exerciseStep(state, templateId, exerciseIndex) {
  const key = activeSetKey(templateId, exerciseIndex);
  if (Object.hasOwn(state.exerciseStepsKg ?? {}, key)) {
    const kg = state.exerciseStepsKg[key];
    return valid(kg) ? kg : null;
  }
  return [0.5, 1, 2, 2.5, 4].includes(state.progressionStepKg) ? state.progressionStepKg : null;
}

export function setExerciseStep(state, templateId, exerciseIndex, kg) {
  const key = activeSetKey(templateId, exerciseIndex);
  const map = { ...state.exerciseStepsKg };
  if (kg === null) delete map[key];
  else map[key] = kg;
  const next = { ...state, exerciseStepsKg: map };
  validateExerciseSteps(next);
  if (!Object.keys(map).length) delete next.exerciseStepsKg;
  return next;
}
