// Sets the app look before the page is drawn, so the other look never flashes. Without this file every page is dark and gold.
(() => {
  const KEY = 'fitnesspilot.preview.v101.ui.stats-views.v1', root = document.documentElement, dark = matchMedia('(prefers-color-scheme: dark)');
  const bar = document.querySelector('meta[name="theme-color"]'), old = bar?.content;
  function show() {
    let look = 'calm';
    try { if (JSON.parse(localStorage.getItem(KEY))?.app === 'classic') look = 'classic'; } catch { /* Missing or damaged: Calm. */ }
    root.dataset.appLook = look;
    if (bar) bar.content = look === 'classic' ? old : dark.matches ? '#101214' : '#f2f3f1'; // --wk-paper in tokens.css
  }
  show();
  dark.addEventListener('change', show);
  addEventListener('storage', show);
  document.addEventListener('app-look', show);
})();
