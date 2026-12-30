// Compares three versions of a form: what it started from, what was typed and what is saved now. Nothing is saved from here.
export const sameValue = (a, b) => a === b || (a.trim() !== '' && b.trim() !== '' && Number(a) === Number(b));

// Boxes changed in only one place are kept. A box changed in both, to different values, is a clash the owner must settle.
export function mergeEdit(started, typed, saved) {
  const values = {}, clashes = [];
  for (const key of Object.keys(typed)) {
    const touched = !sameValue(typed[key], started[key]);
    values[key] = touched ? typed[key] : saved[key];
    if (touched && !sameValue(saved[key], started[key]) && !sameValue(saved[key], typed[key])) clashes.push(key);
  }
  return { values, clashes };
}

// One question per clash: { label, saved, mine, keep, use }. saved is null when the record was removed elsewhere.
export function drawClashes(form, clashes) {
  form.querySelector('.edit-clash')?.remove();
  if (!clashes.length) return;
  const box = document.createElement('div');
  box.className = 'notice warn edit-clash';
  box.tabIndex = -1;
  box.setAttribute('role', 'alert');
  const intro = document.createElement('p');
  intro.textContent = 'This was changed in another window or on another device while you were typing. Choose which to keep. Yours is not saved yet.';
  box.append(intro);
  for (const { label, saved, mine, keep, use } of clashes) {
    const row = document.createElement('div'), title = document.createElement('strong');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', label);
    title.textContent = label;
    const button = (text, choose) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'btn secondary small-btn';
      el.textContent = text;
      el.addEventListener('click', choose);
      return el;
    };
    row.append(title, button(saved === null ? 'Keep it removed' : `Keep saved: ${saved || 'blank'}`, keep), button(`Use mine: ${mine || 'blank'}`, use));
    box.append(row);
  }
  form.prepend(box);
}

export function showClash(form) {
  const box = form?.querySelector('.edit-clash');
  box?.focus({ preventScroll: true });
  box?.scrollIntoView({ block: 'center', behavior: 'instant' });
  return !!box;
}
