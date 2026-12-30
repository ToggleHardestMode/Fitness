// Sets the app look before the page is drawn, so the other look never flashes. Without this file every page is dark and gold.
(() => {
  const KEY = 'fitnesspilot.preview.v101.ui.stats-views.v1', root = document.documentElement, dark = matchMedia('(prefers-color-scheme: dark)');
  const bar = document.querySelector('meta[name="theme-color"]'), old = bar?.content;
  // The browser bar in light and dark: --wk-paper in tokens.css.
  const PAPER = { calm: ['#f2f3f1', '#101214'], blend: ['#101827', '#101827'], bold: ['#000', '#000'], blue: ['#f3f4f6', '#0e1013'], gold: ['#e9ecef', '#1b2129'],
    orange: ['#f4f6f9', '#0a0d13'], green: ['#f3f4f1', '#101312'], lime: ['#f6f9fd', '#0b0f18'] };
  function show() {
    let app = 'calm';
    try {
      const saved = JSON.parse(localStorage.getItem(KEY))?.app;
      if (saved === 'classic' || (typeof saved === 'string' && Object.hasOwn(PAPER, saved))) app = saved;
    } catch { /* Missing or damaged: Calm. */ }
    // The other looks are Calm with their own colours, so they fill the same slots.
    root.dataset.appLook = app === 'classic' ? app : 'calm';
    root.dataset.appTheme = app;
    if (bar) bar.content = app === 'classic' ? old : PAPER[app][dark.matches ? 1 : 0];
  }
  show();
  dark.addEventListener('change', show);
  addEventListener('storage', show);
  document.addEventListener('app-look', show);
})();
