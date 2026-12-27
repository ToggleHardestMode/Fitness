// Records left by the retired root app. This only ever reads storage, and works without the app.
(() => {
  const KEY = 'fitnesspilot.web.v1';
  const $ = id => document.getElementById(id);

  function describe(text) {
    if (text === null) return 'None found in this browser.';
    try {
      const count = JSON.parse(text).logs.length;
      if (Number.isInteger(count)) return `${count} saved set${count === 1 ? '' : 's'} found.`;
    } catch { /* Damaged records are still downloaded exactly as stored. */ }
    return 'Found, but damaged. The download still includes them exactly as stored.';
  }

  function show() {
    try {
      const text = localStorage.getItem(KEY);
      $('old-found').textContent = describe(text);
      $('old-download').disabled = text === null;
    } catch (error) {
      $('old-found').textContent = `This browser would not let the page read its records (${error.name}). Nothing was changed.`;
    }
  }

  $('old-download').addEventListener('click', () => {
    try {
      const text = localStorage.getItem(KEY);
      if (text === null) throw Error('those records are no longer here');
      const now = new Date(), two = n => String(n).padStart(2, '0');
      const file = `fitnesspilot-old-app-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.json`;
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = file;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      $('old-status').textContent = `${file} is ready. Check that it is in your files.`;
    } catch (error) {
      $('old-status').textContent = `Not downloaded: ${error.message}. Nothing was changed.`;
    }
  });
  show();
  window.addEventListener('pageshow', show);
})();
