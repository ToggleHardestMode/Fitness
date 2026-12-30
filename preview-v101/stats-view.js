import { esc } from './html.js';
import { addDays } from './core.js';
import { taperLabel } from './v-taper.js';
import { addSetView } from './add-set.js';
import { MUSCLE_VIEWS, OVERLAP_VIEWS, viewOf, viewPicker } from './stats-charts.js';
import { weekTab } from './week-view.js';
import { mondayOf } from './week-window.js';
import { STATUS, bodyTrend, changeText, lifetimeLifts, liftTrends, longDate, muscleWeek, overlapSummary } from './muscle-stats.js';

export const STATS_TABS = [['week','Week'], ['muscles','Muscles'], ['overlap','Overlap'], ['body','Body'], ['lifts','Lifts']];
const exact = n => Number(n).toLocaleString('en-SG', {maximumFractionDigits:3});
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
const legend = '<p class="st-key"><span class="st-direct">Trained directly</span>' +
  '<span class="st-assist">From other lifts · half sets</span></p>';

function bar({direct, indirect}, scale) {
  const width = n => scale ? n / scale * 100 : 0;
  return `<div class="st-bar" aria-hidden="true"><i class="st-direct" data-progress-percent="${width(direct)}"></i>` +
    `<i class="st-assist" data-progress-percent="${width(indirect)}"></i></div>`;
}

function muscleRow({region, planned, actual, status}) {
  const total = planned.total ? `<strong>${actual.total}</strong> of ${planned.total}` : `<strong>${actual.total}</strong>`;
  const of = key => planned.total ? actual[key] + ' of ' + planned[key] : actual[key];
  // With no assisting work, the total above already says it all.
  const parts = planned.indirect || actual.indirect ? `<p class="hint">${of('direct')} direct · ${of('indirect')} from other lifts</p>` : '';
  return `<li class="st-row" data-muscle="${region}"><div class="st-line"><strong>${region}</strong>
    <span>${total} sets</span><b class="st-status ${status}">${STATUS[status]}</b></div>
    ${bar(actual, Math.max(planned.total, actual.total))}${parts}</li>`;
}

function reconciliation(r) {
  const reasons = [[r.unmapped, 'without muscle details'], [r.future, 'dated after today'], [r.warmup, 'warm-up'],
    [r.duplicate, 'duplicate'], [r.invalid, 'not matching a saved exercise']].filter(([n]) => n);
  const left = r.saved - r.counted;
  return `<p class="${r.unmapped || r.invalid ? 'notice warn' : 'hint'}" id="st-reconcile">
    ${plural(r.saved, 'set')} saved this week · ${r.counted} counted here${left ? ` · ${left} not counted: ` +
      reasons.map(([n, why]) => n + ' ' + why).join(', ') : ''}.
    ${r.unmappedNames.length ? 'Muscle details are missing for ' + r.unmappedNames.map(esc).join(', ') + '.' : ''}</p>`;
}

function musclesTab(state, options, {nice, today}) {
  const monday = options.selectedWeekStart || mondayOf(today());
  const {week, closed, rows, reconcile} = muscleWeek(state, monday, today());
  const order = ['missed','none','started','extra','covered','off'];
  const shown = options.statsSort === 'gaps' ? [...rows].sort((a,b) => order.indexOf(a.status) - order.indexOf(b.status)) : rows;
  const tally = key => rows.filter(r => r.status === key).length;
  const gap = closed ? 'missed' : 'none', extra = tally('extra'), off = tally('off');
  const sort = (id, label) => `<button type="button" class="btn secondary small-btn" data-action="stats-sort" data-value="${id}"
    aria-pressed="${options.statsSort === id}">${label}</button>`;
  const view = viewOf('muscles', options.statsViews);
  return `${viewPicker('muscles', view)}<div class="st-week"><button type="button" class="btn secondary small-btn" data-action="week-prev" aria-label="Previous week">←</button>
    <strong>${nice(monday)} – ${nice(week.dates[6])}</strong>
    <button type="button" class="btn secondary small-btn" data-action="week-next" aria-label="Next week">→</button></div>
  ${monday === mondayOf(today()) ? '' : '<button type="button" class="btn ghost small-btn" data-action="week-current">Current week</button>'}
  <section class="card st-card"><div class="st-tally">${['covered','started',gap].map(key =>
    `<div><strong class="st-status ${key}">${tally(key)}</strong><span>${STATUS[key]}</span></div>`).join('')}</div>
    ${extra || off ? `<p class="hint">${[extra && extra + ' unscheduled', off && off + ' not scheduled'].filter(Boolean).join(' · ')}</p>` : ''}
    ${view === 'groups' ? '' : `<div class="st-sort" role="group" aria-label="Sort muscles">${sort('az','A–Z')}${sort('gaps','Gaps first')}</div>`}
    ${['table','body'].includes(view) ? '' : legend}${view === 'bars' ? `<ul class="st-list">${shown.map(muscleRow).join('')}</ul>` : MUSCLE_VIEWS[view](shown, STATUS)}
    ${reconciliation(reconcile)}
    ${week.excludedPlan ? `<p class="notice warn">${plural(week.excludedPlan, 'scheduled set')} without muscle details.
      Plan totals here are incomplete. Edited workouts lose their muscle details.</p>` : ''}
    <details><summary>How this is counted</summary><p class="hint">Each saved working set counts once for the muscle it trains
      directly and as half a set for each assisting muscle. Covered means you reached both the direct sets and the total in your
      plan. Plans use today’s assigned workouts and active sets, including for past weeks. Covered does not mean ideal or
      recovered.</p></details></section>`;
}

function overlapTab(state, options, {today}) {
  const {week} = muscleWeek(state, mondayOf(today()), today());
  if (!week.plannedCount) return '<section class="card"><p>No scheduled workouts with muscle details. Assign your workouts in Plan first.</p></section>';
  const o = overlapSummary(state, week), limited = o.priorities.every(p => p.limit !== null);
  const scale = Math.max(...o.shared.map(r => r.total), 1), view = viewOf('overlap', options.statsViews);
  const estimate = '<p class="hint">Assists are estimates. Research does not settle on one best number of weekly sets.</p>';
  const taper = `<section class="card st-card"><h2>${taperLabel(state)} muscles</h2><p class="hint">Weekly sets in your current plan.
      ${limited ? 'Keep the starting volume while progressing.' : 'Set limits show only when every assigned workout is an unedited V10.4 workout.'}</p>
    <table class="st-table"><thead><tr><th>Muscle</th><th>Sets</th>${limited ? '<th>Limit</th>' : ''}</tr></thead><tbody>${o.priorities.map(p =>
      `<tr><th scope="row">${p.region}</th><td>${p.planned}</td>${limited ? `<td>${p.limit}</td>` : ''}</tr>`).join('')}</tbody></table></section>`;
  const chart = view !== 'bars' ? `<section class="card st-card">${view === 'add' ? addSetView(state, week, today(), options.statsLift) :
    OVERLAP_VIEWS[view](week, options.statsMuscle)}${estimate}</section>` :
    `<section class="card st-card"><h2>Half or more from other lifts</h2><p class="hint">Check these before adding direct sets.</p>
    ${o.shared.length ? legend + '<ul class="st-list">' + o.shared.map(r => `<li class="st-row" data-muscle="${r.region}"><div class="st-line">
      <strong>${r.region}</strong><span>${r.indirect} of ${r.total} sets</span></div>${bar(r, scale)}</li>`).join('') + '</ul>' : '<p>None in your current plan.</p>'}
    ${estimate}</section>`;
  return `${viewPicker('overlap', view)}${view === 'bars' ? taper + chart : chart + taper}
  <section class="card st-card"><h2>Spacing</h2><p>${o.scheduledClose.length ? 'Scheduled on consecutive days: ' + o.scheduledClose.join(', ') + '.' :
      'No muscle is scheduled on consecutive days.'}</p>
    <p>${o.loggedClose.length ? 'Logged on consecutive days this week: ' + o.loggedClose.join(', ') + '.' : 'None logged on consecutive days this week.'}</p>
    ${week.excludedPlan ? `<p class="notice warn">${plural(week.excludedPlan, 'scheduled set')} without muscle details, so this page is incomplete.</p>` : ''}</section>`;
}

function trendChart(windows, label, unit, nice) {
  const points = windows.map((w,i) => ({...w, x:50 + i * 62})).filter(w => w.count);
  if (points.length < 2) return '';
  const values = points.map(p => p.average), low = Math.min(...values), span = Math.max(...values) - low;
  const y = v => span ? 90 - (v - low) / span * 70 : 55;
  const names = points.map(p => `${nice(p.end)} ${p.average} ${unit}`).join('; ');
  return `<svg class="st-chart" viewBox="0 0 320 120" role="img" aria-label="${label}, seven-day averages: ${names}">
    <polyline points="${points.map(p => p.x + ',' + y(p.average)).join(' ')}"/>${points.map(p =>
      `<circle cx="${p.x}" cy="${y(p.average)}" r="4"/><text x="${p.x}" y="${y(p.average) - 9}">${p.average}</text>`).join('')}
    ${windows.map((w,i) => `<text class="st-axis" x="${50 + i * 62}" y="116">${nice(w.end)}</text>`).join('')}</svg>`;
}

// A past week chosen in Week or the report shows Body and Lifts as they stood when it ended.
function asOfWeek(tab) {
  return (state, options, helpers) => {
    const end = options.selectedWeekStart && addDays(options.selectedWeekStart, 6);
    if (!end || end >= helpers.today()) return tab(state, options, helpers);
    return `<p class="notice" id="st-as-of"><strong>As of ${helpers.nice(end)}</strong>, the end of the week you chose.
      <button type="button" class="btn secondary" data-action="week-current">Back to today</button></p>` +
      tab(state, options, {...helpers, today:() => end, past:true});
  };
}

function bodyCard(state, field, label, unit, minimum, {nice, today, past}) {
  const t = bodyTrend(state, field, today(), minimum), change = t.change, days = past ? '7 days to ' + nice(t.now.end) : 'last 7 days';
  const summary = change === null ? `The 4-week change needs ${plural(minimum, 'reading')} in the ${days} and ${minimum} in the 7 days ending ${nice(t.before.end)}.
      You have ${t.now.count} and ${t.before.count}.` :
    `<strong>${changeText(change, unit)}</strong> in 4 weeks`;
  return `<section class="card st-card" data-body="${field}"><h2>${label}</h2>
    ${t.now.count ? `<p class="st-big">${t.now.average} ${unit}</p><p class="hint">Average of ${plural(t.now.count, 'reading')}, ${days}</p>` :
      t.latest ? `<p class="st-big">${exact(t.latest.value)} ${unit}</p><p class="hint">Last reading, ${nice(t.latest.date)}. None in the ${days}.</p>` :
        '<p>Not recorded yet.</p>'}
    ${t.latest ? `<p>${summary}</p>${trendChart(t.windows, label, unit, nice)}
      <p class="hint">Seven-day averages. Missing days are never guessed. The change is worked out before rounding.</p>` : ''}
    <button type="button" class="btn secondary small-btn" data-action="open-checkin" data-field="${field}">Add today’s reading</button></section>`;
}

const setText = (s, timed) => (s.kg ? exact(s.kg) + ' kg × ' : '') + s.reps + (timed ? ' s per side' : s.kg ? '' : ' reps');
function liftsTab(state, _options, {nice, today, past}) {
  const lifts = liftTrends(state, today());
  if (!lifts.length) return `<section class="card"><p>No saved lifts ${past ? 'by then' : 'yet'}.</p></section>`;
  const life = lifetimeLifts(state, today());
  const groups = lifts.reduce((m,l) => m.set(l.workoutId, [...(m.get(l.workoutId) || []), l]), new Map());
  const newest = list => list.reduce((date,l) => l.now.date > date ? l.now.date : date, '');
  const ordered = [...groups.values()].sort((a,b) => newest(b).localeCompare(newest(a)));
  const summary = list => ['Up','Same','Mixed','Down'].map(r => [list.filter(l => l.result === r).length, r.toLowerCase()])
    .filter(([n]) => n).map(([n,r]) => n + ' ' + r).join(' · ') || 'nothing to compare yet';
  return `<section class="card st-card"><h2>${past ? 'Then and about 4 weeks before' : 'Now and about 4 weeks ago'}</h2><p class="hint">Heaviest set, then most reps, for the same exercise in
    the same workout. Up means more weight or reps with neither lower. Mixed means one rose and the other fell.</p>
    ${life.compared ? `<p id="st-lifetime"><strong>All time: ${life.up} of ${life.compared} lifts up</strong> since their first saved session.</p>` : ''}
    ${ordered.map((list,i) => `<details${i ? '' : ' open'}><summary><span><strong>${esc(list[0].workout)}</strong><small>${summary(list)}</small></span></summary>
    <ul class="st-list">${list.map(l => `<li class="st-row"><div class="st-line"><strong>${esc(l.name)}</strong>
      ${l.result ? `<b class="st-status ${l.result.toLowerCase()}">${l.result}</b>` : ''}</div>
      <p>${nice(l.now.date)}: <strong>${setText(l.now, l.timed)}</strong>${l.now.rpe ? ' · RPE ' + l.now.rpe : ''}</p>
      <p class="hint">${l.before ? nice(l.before.date) + ': ' + setText(l.before, l.timed) + (l.before.rpe ? ' · RPE ' + l.before.rpe : '') :
        'No session 3 to 5 weeks earlier'}</p>
      ${l.start ? `<p class="hint">First, ${longDate(l.start.first.date)}: ${setText(l.start.first, l.timed)} · ${l.start.result} since</p>` : ''}</li>`).join('')}</ul></details>`).join('')}</section>`;
}

// Weight swings daily, so each week needs two readings. Waist is usually measured weekly, so one is enough.
const body = (state, _options, helpers) => bodyCard(state, 'weight', 'Body weight', 'kg', 2, helpers) +
  bodyCard(state, 'waist', 'Waist', 'cm', 1, helpers) +
  '<p class="hint">A small waist change can be measuring error. Look for the same direction over several weeks.</p>';
const TABS = {week:weekTab, muscles:musclesTab, overlap:overlapTab, body:asOfWeek(body), lifts:asOfWeek(liftsTab)};
export function statsView(state, options, helpers) {
  const tab = TABS[options.statsTab] ? options.statsTab : 'week';
  return `${helpers.shellHeading()}<h1 class="st-title">Stats</h1><div class="st-tabs" role="group" aria-label="Stats sections">${STATS_TABS.map(([id, label]) =>
    `<button type="button" data-action="stats-tab" data-value="${id}" aria-pressed="${id === tab}">${label}</button>`).join('')}</div>
    ${TABS[tab](state, options, helpers)}
    <button type="button" class="btn secondary st-report" data-page="report">Full weekly report</button>
    <p class="hint">V10.4 review, strength charts, symptom review, food and calculations.</p>`;
}
