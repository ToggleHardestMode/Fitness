// The lower half of the Week tab: lifts, body weight, all-time sets and recent sessions. Every number comes from the app's own
// read-only statistics. A past week shows them as they stood when that week ended.
import { DAYS, weekdayOf } from './core.js';
import { esc } from './html.js';
import { requiresPtReview } from './exercise-clearance.js';
import { bodyTrend, changeText, liftTrends } from './muscle-stats.js';
import { getExerciseJourney } from './strength-journey.js';
import { lifetimeTotals, setMilestoneProgress } from './training-analytics.js';
import { lineChart } from './week-chart.js';
import { PT, recentSessions } from './week-summary.js';

const whole = n => n.toLocaleString('en-SG');
const plural = (n, word) => whole(n) + ' ' + word + (n === 1 ? '' : 's');
const amount = (s, timed) => (s.kg ? s.kg + ' kg × ' : '') + s.reps + (timed ? ' s per side' : s.kg ? '' : ' reps');
const RESULTS = ['Up', 'Same', 'Mixed', 'Down'], FIRST = ['Down', 'Mixed', 'Same', 'Up'];
export const seeAll = (tab, label) => `<button type="button" class="btn ghost small-btn" data-action="stats-see" data-value="${tab}" aria-label="${label}">See all</button>`;

// Up to four: falling lifts first, then the most recently trained.
export const liftCards = lifts => lifts.filter(l => l.result).sort((a, b) =>
  FIRST.indexOf(a.result) - FIRST.indexOf(b.result) || b.now.date.localeCompare(a.now.date)).slice(0, 4);
const keyOf = l => l.workoutId + '|' + l.index;

function liftChart(state, lift, asOf, nice) {
  const sessions = getExerciseJourney({...state, strengthJourneyStartDate:null}, lift.workoutId, lift.index).sessions.filter(s => s.date <= asOf).slice(-8);
  const weighted = sessions.some(s => s.kg > 0);
  const points = sessions.map(s => ({date:s.date, value:weighted ? s.kg : s.reps, text:nice(s.date) + ': ' + amount(s, lift.timed)}));
  const what = weighted ? 'Heaviest set each session, in kg' : lift.timed ? 'Longest hold each session, in seconds' : 'Most reps each session';
  return `<div class="wk-lift"><h3>${esc(lift.name)}</h3><p class="wk-note">${what}</p>
    ${lineChart(points, {label:lift.name + '. ' + what, nice, down:lift.result === 'Down'})}</div>`;
}

function liftsCard(state, asOf, chosen, nice) {
  const lifts = liftTrends(state, asOf);
  if (!lifts.length) return '';
  const cards = liftCards(lifts), picked = cards.find(l => keyOf(l) === chosen) ?? cards[0];
  const counts = RESULTS.map(r => [lifts.filter(l => l.result === r).length, r.toLowerCase()]).filter(([n]) => n);
  const review = l => { const t = state.templates.find(t => t.id === l.workoutId); return requiresPtReview(t, t.exercises[l.index]); };
  return `<section class="card wk-card wk-wide"><div class="wk-head"><h2>Lifts</h2>${seeAll('lifts', 'See all lifts')}</div>
    ${cards.length ? `<p>${counts.map(([n, r]) => `<b class="${r}">${n} ${r}</b>`).join(' · ')} against about 4 weeks earlier</p>
    <div class="wk-lifts"><div class="wk-cards">${cards.map(l => `<button type="button" data-action="week-lift" data-value="${esc(keyOf(l))}" aria-pressed="${l === picked}">
      <strong>${esc(l.name)}</strong><span>${amount(l.now, l.timed)}</span><b class="${l.result.toLowerCase()}">${{Up:'↑ ', Down:'↓ '}[l.result] ?? ''}${l.result}</b>
      <small>was ${amount(l.before, l.timed)}${review(l) ? '<br>' + PT : ''}</small></button>`).join('')}</div>${liftChart(state, picked, asOf, nice)}</div>` :
      '<p>Nothing to compare yet. A lift needs a session about 4 weeks earlier.</p>'}</section>`;
}

function weightCard(state, asOf, nice) {
  const t = bodyTrend(state, 'weight', asOf, 2);
  const points = t.windows.map(w => ({date:w.end, value:w.average, text:`Week to ${nice(w.end)}: ` + (w.count ? w.average + ' kg' : 'no reading')}));
  const chart = lineChart(points, {label:'Body weight, seven-day averages', nice});
  return `<section class="card wk-card"><div class="wk-head"><h2>Body weight</h2>${seeAll('body', 'See all body readings')}</div>
    ${t.now.count ? `<p class="wk-num">${t.now.average} <span>kg</span></p><p>${t.change === null ? 'Not enough readings to compare with 4 weeks earlier.' : changeText(t.change, 'kg') + ' in 4 weeks'}</p>` :
      t.latest ? `<p class="wk-num">${t.latest.value} <span>kg</span></p><p>Last reading, ${nice(t.latest.date)}. None in these 7 days.</p>` : '<p>No weight saved yet.</p>'}
    ${chart}${chart ? '<p class="wk-note">Seven-day averages. Missing weeks stay blank and are never guessed.</p>' : ''}</section>`;
}

function historyCards(state, asOf, past, nice, paused) {
  const {sets} = lifetimeTotals(state, asOf), recent = recentSessions(state, asOf, 6);
  if (!sets) return '';
  const mile = setMilestoneProgress(sets);
  return `<div class="wk-stack"><section class="card wk-card"><h2>All-time sets</h2><p class="wk-num">${whole(sets)}</p>
    ${past || !paused ? `<p>${past ? 'Up to ' + nice(asOf) + '. ' : ''}${paused ? '' : `${plural(mile.next - sets, 'set')} until ${whole(mile.next)}`}</p>` : ''}
    ${paused ? '' : `<div class="wk-bar" aria-hidden="true"><i data-progress-percent="${mile.percent}"></i></div>`}</section>
  ${recent.length ? `<section class="card wk-card"><h2>Recent sessions</h2><table class="wk-table"><thead><tr><th scope="col">Date</th><th scope="col">Workout</th><th scope="col">Sets</th></tr></thead>
    <tbody>${recent.map(r => `<tr><td>${DAYS[weekdayOf(r.date)].slice(0, 3)} ${nice(r.date)}</td><td>${esc(r.workout)}</td><td>${r.sets}</td></tr>`).join('')}</tbody></table></section>` : ''}</div>`;
}

export function weekDetails(state, {asOf, past, chosen, nice, paused = false}) {
  return liftsCard(state, asOf, chosen, nice) + weightCard(state, asOf, nice) + historyCards(state, asOf, past, nice, paused);
}
