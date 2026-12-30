// Unsaved entries outside the set form (symptoms, check-in, food), kept so a reload does not lose typing.
// Each stays on this device for a few hours. It is never a record, never counts for a pause and is never part of a backup.
import { SET_DRAFT_HOURS } from './set-draft.js';
export const formDraftKey = (name) => `fitnesspilot.preview.v101.ui.${name}-draft.v1`;
// An impossible date would stop the whole page from opening.
const realDay = (text) => /^\d{4}-\d{2}-\d{2}$/.test(text) && new Date(`${text}T12:00:00Z`).getTime() > 0 &&
  new Date(`${text}T12:00:00Z`).toISOString().slice(0, 10) === text;
const stored = (store, name) => { try { return store.getItem(formDraftKey(name)); } catch { return null; } };

export function formDrafts(name, stores) {
  let own = null, kept = '';
  const clear = (text) => {
    for (const store of stores) {
      if (text === null || stored(store, name) !== text) continue; // Another window may have stored its own since.
      try { store.removeItem(formDraftKey(name)); } catch { /* Nothing more can be done. */ }
    }
  };
  return {
    // data: null once nothing unsaved is left.
    keep(data, now = Date.now()) {
      const typed = data ? JSON.stringify(data) : '';
      if (typed === kept) return;
      const before = own;
      own = typed ? JSON.stringify({ data, at: now }) : null;
      kept = typed;
      if (!typed) return clear(before);
      for (const store of stores) {
        try { store.setItem(formDraftKey(name), own); } catch {
          try { if (stored(store, name) === before) store.removeItem(formDraftKey(name)); } catch { /* Nothing more can be done. */ }
        }
      }
    },
    // This tab's own copy first; the shared one is for when the phone closed the app completely.
    read(now = Date.now()) {
      for (const store of stores) {
        const text = stored(store, name);
        if (text === null) continue;
        try {
          const { data, at } = JSON.parse(text), age = now - at;
          if (age >= 0 && age <= SET_DRAFT_HOURS * 3600000 && realDay(data.date)) {
            own = text;
            kept = JSON.stringify(data);
            return data;
          }
        } catch { /* Unreadable: removed below. */ }
        clear(text);
      }
      return null;
    }
  };
}
