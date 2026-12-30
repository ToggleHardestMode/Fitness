import { requiresPtReview } from './exercise-clearance.js';
import { createActions } from './actions.js';
import { dateKey } from './core.js';
import { dailyView } from './daily-view.js';
import { dashboardView } from './dashboard-view.js';
import { esc } from './html.js';
import { finishView } from './finish-view.js';
import { homeView } from './home-view.js';
import { planView } from './plan-view.js';
import { initRoFeedback } from './ro-feedback.js';
import { statsView } from './stats-view.js';
import { toolsView } from './tools-view.js';
import { trainView } from './train-view.js';
import { watchForUpdates } from './update-ready.js';

const $ = (selector) => document.querySelector(selector);
const fmt = (n) => Number(n).toLocaleString('en-SG', { maximumFractionDigits: 1 });
const today = () => dateKey(new Date());
const nice = (date) =>
  new Date(`${date}T12:00:00`).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' });
const icons = {
  dashboard:
    '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
  train: '<path d="M6.5 6.5v11M17.5 6.5v11M3 9.5v5M21 9.5v5M6.5 12h11"/>',
  daily: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 13l2 2 4-4"/>',
  plan: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  stats: '<path d="M5 20v-6M12 20V9M19 20V4"/>',
  tools:
    '<circle cx="12" cy="12" r="3"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4' +
    'M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'
};
const svg = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[name]}</svg>`;
const navItems = [
  ['dashboard', 'Home'],
  ['train', 'Train'],
  ['daily', 'Daily'],
  ['plan', 'Plan'],
  ['stats', 'Stats'],
  ['tools', 'Tools']
];

function navMarkup(current) {
  const page = { report: 'stats', finish: 'train' }[current] ?? current; // Screens opened from another tab.
  return navItems
    .map(
      ([id, label]) =>
        `<button type="button" class="tab ${page === id ? 'active' : ''}" data-page="${id}" aria-label="${label}" ` +
        `aria-current="${page === id ? 'page' : 'false'}">${svg(id)}<span>${label}</span></button>`
    )
    .join('');
}
function heading(kicker, title, subtitle = '') {
  return `<div class="screen-intro"><div class="eyebrow">${esc(kicker)}</div>` +
    `<h1>${esc(title)}</h1><p>${esc(subtitle)}</p></div>`;
}
function shellHeading() {
  const date = new Date().toLocaleDateString('en-SG', { month: 'short', day: 'numeric', weekday: 'short' });
  return '<div class="header-row"><div class="wordmark"><img src="./assets/icon.svg" alt="">' +
    `<span>FitnessPilot</span></div><div class="date-pill">${date}</div></div>`;
}
function rangeSummary(exercise) {
  return exercise.setTargets
    ? exercise.setTargets.map((target) => `${target.min}–${target.max}`).join(' / ')
    : `${exercise.min}–${exercise.max}`;
}
function isPTReview(t) {
  return requiresPtReview(t);
}

const views = new Map([
  ['dashboard', homeView],
  ['report', (...args) => '<button type="button" class="btn ghost hm-back" data-page="stats">← Stats</button>' + dashboardView(...args)],
  ['train', trainView],
  ['daily', dailyView],
  ['finish', finishView],
  ['plan', planView],
  ['stats', statsView],
  ['tools', toolsView]
]);
const actions = createActions({ render, today, isPTReview });
const helpers = {
  today,
  fmt,
  nice,
  shellHeading,
  heading,
  rangeSummary,
  isPTReview,
  timerRemaining: actions.timerRemaining
};

function render() {
  const { page, state, storageError } = actions;
  const markup = navMarkup(page);
  $('.bottom-tabs').innerHTML = markup;
  $('.desktop-tabs').innerHTML = markup;
  const error = storageError ? `<div class="error-strip" role="alert">${esc(storageError)} <a href="./export.html">Download the stored records</a></div>` : '';
  const view = views.get(page) ?? toolsView;
  const options = actions.viewOptions();
  const storage = view === trainView || view === planView || view === statsView ? undefined : localStorage;
  $('#main').innerHTML = error + view(state, options, helpers, storage);
  // CSP blocks inline style attributes. Apply numeric chart values through CSS properties.
  for (const fill of document.querySelectorAll('#main [data-progress-percent]')) {
    fill.style.width = Number(fill.dataset.progressPercent) + '%';
  }
  for (const bar of document.querySelectorAll('#main .day-bars [data-bar-height]')) {
    bar.style.height = Number(bar.dataset.barHeight) + 'px';
  }
  actions.inspectWalkerDisplay();
  actions.refreshDuck();
  actions.updateTimerPage(page);
  if (page === 'tools') void actions.refreshPersistentStorageStatus();
}

render();
actions.restoreDraft();
// Going back from the Food Diary can show a frozen copy of Home or Daily, so read the totals again.
window.addEventListener('pageshow', (event) => {
  if (!event.persisted || actions.syncStored()) return;
  if (actions.page === 'dashboard') render();
  if (actions.page === 'daily') actions.redrawKeepingTyping(); // Going back and forward again must not lose a typed check-in.
});
// Another window saved, or this one was in the background while it did.
window.addEventListener('storage', () => { actions.syncStored(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { actions.syncStored(); actions.refreshDaily(); } });
if ('serviceWorker' in navigator && location.protocol !== 'file:')
  void watchForUpdates();
initRoFeedback();
