// Every place in the app, listed at the top of Tools. Links open a page; the rest open a screen and scroll to its part.
export const FEATURES = [
  { group: 'Food', items: [
    { label: 'Food Diary', href: './food-diary.html' },
    { label: 'Nutrition', href: './nutrition.html' },
    { label: 'Cheatsheet', href: './nutrition-cheatsheet.html' }] },
  { group: 'Train', items: [
    { id: 'workout', label: 'Log today’s workout', page: 'train' },
    { id: 'symptoms', label: 'Symptom checks', page: 'train', target: '#symptom-form' }] },
  { group: 'Daily', items: [
    { id: 'checkin', label: 'Weight, sleep, recovery', page: 'daily', target: '#metrics-form' },
    { id: 'days', label: 'Last 7 days', page: 'daily', target: '#daily-week' }] },
  { group: 'Stats', items: [
    { id: 'week', label: 'This week', page: 'stats', tab: 'week' },
    { id: 'muscles', label: 'Sets per muscle', page: 'stats', tab: 'muscles' },
    { id: 'overlap', label: 'Muscle overlap', page: 'stats', tab: 'overlap' },
    { id: 'body', label: 'Weight and waist', page: 'stats', tab: 'body' },
    { id: 'lifts', label: 'Lift progress', page: 'stats', tab: 'lifts' },
    { id: 'report', label: 'Full weekly report', page: 'report' }] },
  { group: 'Plan', items: [
    { id: 'schedule', label: 'Weekly schedule', page: 'plan', target: '#schedule-form' },
    { id: 'taper', label: 'V10.4 plan', page: 'plan', target: '#vt-plan' },
    { id: 'older', label: 'Archive', page: 'plan', target: '#plan-older' },
    { id: 'import', label: 'Import a workout', page: 'plan', target: '#plan-import' }] },
  { group: 'Tools', items: [
    { id: 'backup', label: 'Backup and restore', page: 'tools', target: '#tools-backup' },
    { label: 'Rescue export', href: './export.html' },
    { id: 'logbook', label: 'Workout logbook', page: 'tools', target: '#tools-logbook' },
    { id: 'look', label: 'App look', page: 'tools', target: '#tools-look' },
    { id: 'duck', label: 'Character themes', page: 'tools', target: '#tools-duck' },
    { id: 'roam', label: 'Wandering ducks', page: 'tools', target: '#tools-roam' },
    { id: 'sound', label: 'Button sound', page: 'tools', target: '#tools-sound' },
    { id: 'avatar', label: 'Walking avatar', page: 'tools', target: '#tools-avatar' },
    { id: 'rest', label: 'Rest clock', page: 'tools', target: '#tools-rest' },
    { id: 'reminders', label: 'Calendar reminders', page: 'tools', target: '#tools-reminders' }] }
];
export const findFeature = id => FEATURES.flatMap(group => group.items).find(item => item.id && item.id === id);

export const featureList = () => `<nav class="card feature-list" aria-label="All features"><h2>All features</h2>${FEATURES.map(({ group, items }) =>
  `<h3>${group}</h3><div>${items.map(item => item.href ? `<a class="btn ghost" href="${item.href}">${item.label}</a>` :
    `<button type="button" class="btn ghost" data-action="open-feature" data-value="${item.id}">${item.label}</button>`).join('')}</div>`).join('')}</nav>`;
