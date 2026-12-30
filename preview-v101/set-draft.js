// One unsaved set form per tab, kept so a reload does not lose typing. It is never a workout record or part of a backup.
export const SET_DRAFT_KEY = 'fitnesspilot.preview.v101.ui.set-draft.v1';
export const SET_DRAFT_HOURS = 6;

// What the form was filled in against. If the exercise or its saved sets differ, the draft no longer applies.
function basis(state, { date, templateId, exerciseIndex }) {
  const exercise = state.templates.find((t) => t.id === templateId)?.exercises[exerciseIndex];
  return exercise ? JSON.stringify([exercise, state.logs.filter((row) => row.date === date &&
    row.templateId === templateId && row.exerciseIndex === exerciseIndex)]) : null;
}

// Returns the stored text, which identifies this draft, or null when storage refused it.
// started: for boxes whose record changed underneath, the saved value the typing began from.
export function saveSetDraft(storage, state, place, fields, now = Date.now(), started = {}) {
  const text = JSON.stringify({ ...place, fields, ...(Object.keys(started).length ? { started } : {}), basis: basis(state, place), at: now });
  try { storage.setItem(SET_DRAFT_KEY, text); } catch { return null; }
  return text;
}

export function storedSetDraft(storage) {
  try { return storage.getItem(SET_DRAFT_KEY); } catch { return null; }
}

// Removes only the draft this tab last wrote or restored. Another tab may have stored a newer one since.
export function clearSetDraft(storage, own) {
  if (!own || storedSetDraft(storage) !== own) return;
  try { storage.removeItem(SET_DRAFT_KEY); } catch { /* Nothing more can be done. */ }
}

export function readSetDraft(storage, state, now = Date.now()) {
  try {
    const draft = JSON.parse(storage.getItem(SET_DRAFT_KEY));
    const age = now - draft.at;
    const exercise = state.templates.find((t) => t.id === draft.templateId)?.exercises[draft.exerciseIndex];
    const usable = age >= 0 && age <= SET_DRAFT_HOURS * 3600000 && /^\d{4}-\d{2}-\d{2}$/.test(draft.date) &&
      typeof draft.focusMode === 'boolean' && Number.isInteger(draft.focusSet) && draft.focusSet >= 0 &&
      draft.focusSet < exercise.sets && draft.fields && typeof draft.fields === 'object' &&
      draft.basis === basis(state, draft);
    return usable ? draft : null;
  } catch {
    return null; // Missing or unreadable.
  }
}

const inputs = (form) => Array.from(form.querySelectorAll('input,select')).filter((field) => field.name);

export function formFields(form) {
  const out = {};
  for (const field of inputs(form)) {
    if (field.type === 'radio') { if (field.checked) out[field.name] = field.value; }
    else out[field.name] = field.type === 'checkbox' ? field.checked : field.value;
  }
  return out;
}

export function fillForm(form, fields) {
  for (const field of inputs(form)) {
    const value = Object.hasOwn(fields, field.name) ? fields[field.name] : undefined;
    if (field.type === 'radio') field.checked = field.value === value;
    else if (field.type === 'checkbox') { if (typeof value === 'boolean') field.checked = value; }
    else if (typeof value === 'string') field.value = value;
  }
}
