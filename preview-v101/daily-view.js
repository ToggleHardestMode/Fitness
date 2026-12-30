// Daily: what you measured on one day, that day's food, and the last seven days. No scores and no streaks.
import { DAY_NAMES, addDays, weekdayOf } from './core.js';
import { foodCard } from './home-view.js';
import { esc } from './html.js';

const FIELDS = [
  ['weight', 'Body weight (kg)', '0.1'],
  ['waist', 'Waist (cm)', '0.1'],
  ['calories', 'Calories (kcal)', '1'],
  ['protein', 'Protein (g)', '1'],
  ['sleep', 'Sleep (hours)', '0.1'],
  ['recovery', 'Recovery (1–5)', '1']
];
const SHORT = [
  ['weight', 'Weight', ' kg'],
  ['waist', 'Waist', ' cm'],
  ['calories', 'Calories', ''],
  ['protein', 'Protein', ' g'],
  ['sleep', 'Sleep', ' h'],
  ['recovery', 'Recovery', ' of 5']
];

// data-date is the day on screen, so a save after midnight still belongs to the day that was filled in.
function checkinForm(metrics, date, today) {
  const inputs = FIELDS.map(([key, label, step]) =>
    `<label><span class="form-label">${label}</span><input class="field" type="number" inputmode="decimal" step="${step}" ` +
    `name="${key}" value="${esc(metrics[key] ?? '')}" placeholder="Not recorded"></label>`).join('');
  return `<section class="card"><form id="metrics-form" aria-label="Daily check-in" data-date="${esc(date)}" data-drawn="${esc(today)}">
    <div class="metrics-grid">${inputs}</div>` +
    '<div class="form-actions"><button class="btn" type="submit">Save daily check-in</button></div>' +
    '<p class="hint metrics-hint">Only enter values you measured. Blank fields are not guessed. ' +
    'Measure your waist at the same spot and time of day.</p></form></section>';
}

function dayRow(state, date, shown, { today, nice, fmt }) {
  const saved = state.metrics.find(m => m.date === date);
  const known = SHORT.some(([key]) => saved?.[key] != null);
  const values = known ? SHORT.map(([key, label, unit]) =>
    `<span>${label} <b>${saved[key] == null ? '–' : esc(key === 'calories' ? fmt(saved[key]) : saved[key]) + unit}</b></span>`).join('') : '<span>Nothing recorded</span>';
  return `<li><button type="button" class="dl-day" data-action="open-day" data-value="${date}" aria-pressed="${date === shown}">
    <strong>${date === today() ? 'Today' : DAY_NAMES[weekdayOf(date)]} · ${nice(date)}</strong><span class="dl-values">${values}</span></button></li>`;
}

export function dailyView(state, { dailyDate }, helpers, storage) {
  const today = helpers.today(), date = dailyDate ?? today;
  const days = Array.from({ length: 7 }, (_, back) => addDays(today, -back));
  const later = state.metrics.map(m => m.date).filter(d => d > today).sort();
  return `<div class="dl-head"><div><h1>Daily</h1><span>${date === today ? 'Today' : DAY_NAMES[weekdayOf(date)]} · ${helpers.nice(date)}</span></div>
    ${date === today ? '' : `<button type="button" class="btn secondary" data-action="open-day" data-value="${today}">Today</button>`}
    <input class="field" type="date" id="daily-date" aria-label="Check-in date" value="${date}" max="${date > today ? date : today}"></div>
    ${date > today ? '<p class="hint" id="daily-later-note">This day has not come yet. You can correct what is saved for it.</p>' : ''}
    ${checkinForm(state.metrics.find(m => m.date === date) || {}, date, today)}
    ${date > today ? '' : foodCard(storage, helpers, date)}
    <section class="card st-card" id="daily-week"><h2>Last 7 days</h2><p class="hint">Tap a day to fill it in or correct it.</p>
    <ul class="dl-days">${days.map(day => dayRow(state, day, date, helpers)).join('')}</ul></section>
    ${later.length ? `<section class="card st-card" id="daily-later"><h2>Dated after today</h2>
    <p class="hint">Saved for a day that has not come yet, perhaps by mistake. Tap one to correct it.</p>
    <ul class="dl-days">${later.map(day => dayRow(state, day, date, helpers)).join('')}</ul></section>` : ''}`;
}
