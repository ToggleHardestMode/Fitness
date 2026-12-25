// Rescue export. It must work when the app does not, so it imports nothing and only ever reads storage.
(() => {
  const KEYS = { workout: 'fitnesspilot.preview.v101.v1', food: 'fitnesspilot.preview.v101.foodDiary.v1' };
  const $ = id => document.getElementById(id);

  function describe(text, list, one) {
    if (text === null) return 'none found in this browser.';
    try {
      const count = JSON.parse(text)[list].length;
      if (Number.isInteger(count)) return `${count} ${one}${count === 1 ? '' : 's'}.`;
    } catch { /* Damaged records are still exported exactly as stored. */ }
    return 'found, but damaged. Download everything still includes them exactly as stored.';
  }
  const restorable = text => {
    try { return text !== null && typeof JSON.parse(text) === 'object'; } catch { return false; }
  };
  const read = () => ({ workout: localStorage.getItem(KEYS.workout), food: localStorage.getItem(KEYS.food) });

  function show() {
    try {
      const { workout, food } = read();
      $('found-workout').textContent = 'Workouts: ' + describe(workout, 'logs', 'saved set');
      $('found-food').textContent = 'Food Diary: ' + describe(food, 'entries', 'food');
      $('export-both').disabled = workout === null && food === null;
      $('export-workout').disabled = !restorable(workout);
      $('export-food').disabled = !restorable(food);
      if (workout === null && food === null) {
        $('export-status').textContent = 'Safari and the Home Screen app can keep separate records. Open this page where you normally log.';
      }
    } catch (error) {
      $('export-status').textContent = `This browser would not let the page read its records (${error.name}). Nothing was changed.`;
    }
  }

  function download(name, make) {
    try {
      const now = new Date(), two = n => String(n).padStart(2, '0');
      const file = `fitnesspilot-${name}-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.json`;
      const text = make(read(), now); // Read again now, in case another window saved since.
      if (text === null) throw Error('those records are no longer here');
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = file;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      $('export-status').textContent = `${file} is ready. Check that it is in Files before changing anything.`;
    } catch (error) {
      $('export-status').textContent = `Not downloaded: ${error.message}. Nothing was changed.`;
    }
  }

  $('export-both').addEventListener('click', () => download('rescue', (stored, now) =>
    JSON.stringify({ format: 'fitnesspilot-raw-v1', savedAt: now.toISOString(), keys: KEYS, ...stored }, null, 2)));
  $('export-workout').addEventListener('click', () => download('workouts', stored => stored.workout));
  $('export-food').addEventListener('click', () => download('food-diary', stored => stored.food));
  show();
  window.addEventListener('pageshow', show);
  window.addEventListener('storage', show);
})();
