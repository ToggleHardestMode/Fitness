import { STORAGE_KEY, emptyState, validateBackup } from './core.js';

// The exact text this page last read or wrote. Anything else in storage came from another window.
let known = null;

// Missing data is not a newer version: the copy in memory may be the only one left.
export function storedElsewhere() {
  const stored = localStorage.getItem(STORAGE_KEY);
  return stored !== null && stored !== known;
}

export function loadWorkoutState() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    known = saved;
    return { state: saved ? validateBackup(JSON.parse(saved)) : emptyState(), storageError: null };
  } catch (error) {
    return {
      state: emptyState(),
      storageError: `Existing saved data could not be read: ${error.message}. This app will not overwrite it. ` +
        "Keep this browser's website data intact while you investigate the problem.",
    };
  }
}

export function saveWorkoutState(next, storageError) {
  if (storageError) {
    throw Error('Saved data is locked because it could not be read. Do not overwrite your existing record.');
  }
  const clean = validateBackup(next);
  if (storedElsewhere()) throw Error('Your records changed in another window. Nothing was saved.');
  const text = JSON.stringify(clean);
  try {
    localStorage.setItem(STORAGE_KEY, text);
    known = text;
  } catch (error) {
    throw Error(`Could not save locally (${error.name}). Check available device storage; the old records were left untouched.`);
  }
  return clean;
}
