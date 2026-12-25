// Optional screen wake lock (roadmap 3.5). Off by default; holds nothing outside an open workout.
export const KEEP_AWAKE_KEY = 'fitnesspilot.preview.v101.ui.keep-awake.v1';

export function createKeepAwake({ doc = document, win = window } = {}) {
  const api = win.navigator?.wakeLock;
  const row = doc.getElementById('fp-awake-row'), box = doc.getElementById('fp-awake');
  const note = doc.getElementById('fp-awake-note');
  if (!api?.request) return { setWorkout() {}, held: () => false }; // The row stays hidden.
  let enabled = false, workoutOpen = false, lock = null, pending = false, failed = false;
  try { enabled = win.localStorage.getItem(KEEP_AWAKE_KEY) === 'on'; } catch { /* Stays off. */ }
  row.hidden = false;
  box.checked = enabled;

  const wanted = () => enabled && workoutOpen && !doc.hidden;
  function show() {
    note.hidden = !enabled;
    note.textContent = lock ? 'On now. The screen stays on until you finish or leave this workout.'
      : failed ? 'Your phone refused. Low Power Mode can cause this. The screen may lock as usual.'
        : 'Starts when today’s workout is open in Train.';
  }
  function sync() {
    if (!wanted()) {
      const old = lock;
      lock = null;
      failed = false;
      if (old) Promise.resolve(old.release()).catch(() => {});
    } else if (!lock && !pending) {
      pending = true;
      Promise.resolve().then(() => api.request('screen')).then((next) => {
        pending = false;
        failed = false;
        lock = next;
        // The phone can take the lock back by itself, for example when the app is hidden.
        next.addEventListener('release', () => {
          if (lock !== next) return;
          lock = null;
          show();
        });
        if (next.released) lock = null;
        if (!wanted()) sync(); // The workout closed while the request was running.
        show();
      }).catch(() => {
        pending = false;
        failed = wanted();
        show();
      });
    }
    show();
  }
  box.addEventListener('change', () => {
    try {
      win.localStorage.setItem(KEEP_AWAKE_KEY, box.checked ? 'on' : 'off');
      enabled = box.checked;
    } catch {
      box.checked = enabled;
      note.hidden = false;
      note.textContent = 'Could not save this setting. Nothing changed.';
      return;
    }
    sync();
  });
  doc.addEventListener('visibilitychange', sync);
  win.addEventListener('pagehide', () => { workoutOpen = false; sync(); });
  // After a back/forward restore the page is not redrawn, so the caller's last answer is reused.
  let lastAnswer = false;
  win.addEventListener('pageshow', () => { workoutOpen = lastAnswer; sync(); });
  show();
  return {
    setWorkout(open) { workoutOpen = lastAnswer = open; sync(); },
    held: () => !!lock
  };
}
