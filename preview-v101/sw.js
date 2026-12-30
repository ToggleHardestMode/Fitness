// Offline shell, no background notification or network analytics.
const CACHE = 'fitnesspilot-preview-v1526126-daily';
const ASSETS = ['./', './index.html', './look.js', './tokens.css', './base.css', './app.js', './actions.js', './new-day.js', './dashboard-view.js', './train-view.js', './daily-view.js', './set-units.js', './undo-set.js', './stats-view.js', './week-view.js', './week-designs.js', './week-details.js', './week-chart.js', './week-summary.js', './assets/instrument-sans.woff2', './stats-charts.js', './plan-archive.js', './add-set.js', './home-view.js', './features.js', './update-ready.js', './assets/icon-180.png', './export.html', './export.js', './finish-summary.js', './finish-view.js', './finish-duck.js', './roaming-duck.js', './duck-emotions.js', './duck/brawl.png', './duck/babyFaces.png', './duck/babyIdleFaces.png', './duck/bigFaces.png', './duck/bigIdleFaces.png', './roaming-duck-page.js', './duck-sprites.js', './duck/ninja.png', './duck/ninjaIdle.png', './duck/tabi.png', './duck/smoke.png', './duck/smokering.png', './duck/swirl.png', './duck/swirlbig.png', './duck/wings.png', './duck/baby.png', './duck/babyIdle.png', './duck/beam.png', './duck/big.png', './duck/bigIdle.png', './duck/blink.png', './duck/bloom.png', './duck/bubble.png', './duck/burn.png', './duck/chill.png', './duck/circle.png', './duck/cloud.png', './duck/coin.png', './duck/dome.png', './duck/geyser.png', './duck/gflame.png', './duck/glint.png', './duck/level.png', './duck/pool.png', './duck/portal.png', './duck/power.png', './duck/regen.png', './duck/regen0.png', './duck/shock.png', './duck/spike.png', './duck/splash.png', './duck/star.png', './duck/stars.png', './duck/static.png', './duck/strike.png', './duck/teleport.png', './duck/tendril.png', './duck/vine.png', './duck/void.png', './muscle-stats.js', './plan-view.js', './v-taper.js', './v-taper-plan.js', './taper-review.js', './taper-review-ui.js', './tools-view.js', './state.js', './html.js', './backup-reminder.js', './encrypted-backup.html', './encrypted-backup.css', './encrypted-backup-ui.js', './encrypted-backup-core.js', './compare-exports.html', './compare-exports.css', './compare-exports-ui.js', './compare-exports.js', './sync-config.js', './sync-login.js', './sync-view.js', './sync-safety.js', './sync-ui.js', './sync-engine.js', './sync-store.js', './sync-server.js', './sync-merge.js', './focus-mode.js', './focus-quick-entry.js', './slime-hit.js', './slime-hit.svg', './adventurer-idle.svg', './pages.css', './dashboard-walker.js', './food-diary-chart.js', './components.css', './food-diary.html', './food-diary.css', './food-diary.js', './food-diary-core.js', './food-diary-csv.js', './food-staples.js', './sg-food-lookup.js', './sg-food-references.js', './vitamin-units.js', './vitamin-reference-ui.js', './nutrition.html', './nutrition-cheatsheet.html', './nutrition_targets.json', './nutrition.css', './nutrition-journey.js', './nutrition-reference-cards.js', './dashboard-walker-apply.js', './walker-still.js', './quick-repeat.js', './return-coverage.js', './return-training-ui.js', './template-version.js', './workout-logbook.js', './strength-journey.js', './week-window.js', './exercise-equivalence.js', './active-sets.js', './progression-steps.js', './exercise-clearance.js', './exercise-clearance-ui.js', './active-sets-ui.js', './exercise-equivalence-ui.js', './strength-journey-ui.js', './strength-journey-visual.js', './floating-rest.js', './keep-awake.js', './set-draft.js', './form-draft.js', './edit-clash.js', './completed-workout-csv.js', './batch-import.js', './recovery-check.js', './core.js', './tracking-reset.js', './v101-data.js', './v102-data.js', './v103-data.js', './v102-overlap.js', './v102-overlap-ui.js', './symptom-journal.js', './symptom-ui.js', './training-analytics.js', './metric-breakdown.js', './metric-selectors.js', './metric-dictionary.js', './dashboard-insights.js', './training-analytics-ui.js', './volume-bars.js', './ro-feedback.js', './ro-sound-data.js', './theme.css', './manifest.webmanifest', './qa.html', './qa.css', './qa-checklist.js', './assets/icon.svg'];
// Fetched past the browser's own cache, so one version is never saved with files from another.
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE)
  .then(c => c.addAll(ASSETS.map(path => new Request(path, { cache: 'reload' }))))));
// A new version waits until the owner taps "Update ready" or every window is closed.
self.addEventListener('message', event => { if (event.data === 'activate') self.skipWaiting(); });
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('fitnesspilot-preview-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(savedCopy(event.request).then(saved => saved ?? fromNetwork(event)));
});
// App files open from this version's saved copy, so a weak signal cannot hold the app up.
function savedCopy(request) {
  const url = new URL(request.url);
  url.search = url.hash = '';
  const ours = ASSETS.some(path => new URL(path, self.registration.scope).href === url.href);
  return ours ? caches.match(request, { cacheName: CACHE, ignoreSearch: true }) : Promise.resolve();
}
function fromNetwork(event) {
  return fetch(event.request).then(response => {
    if (response.ok) {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE).then(c => c.put(event.request, copy)));
    }
    return response;
  }).catch(async () => {
    const cached = await caches.match(event.request);
    if (cached) return cached;
    const url = new URL(event.request.url);
    // Versioned preview URLs (?v=24) use the cached shell while offline.
    if (event.request.mode === 'navigate' && url.pathname.startsWith(new URL('./', self.registration.scope).pathname)) {
      return caches.match(new URL('./index.html', self.registration.scope).href);
    }
    return Response.error();
  });
}
