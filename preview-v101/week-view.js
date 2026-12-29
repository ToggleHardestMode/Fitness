import { esc } from './html.js';
import { STATUS, muscleWeek } from './muscle-stats.js';
import { syncNote } from './sync-safety.js';
import { viewOf } from './stats-charts.js';
import { designPicker, lookAttributes, plural, weekLayout } from './week-designs.js';
import { seeAll, weekDetails } from './week-details.js';
import { PT, weekSummary } from './week-summary.js';
import { mondayOf } from './week-window.js';

function musclesCard(rows, w, excluded) {
  const of = (...keys) => rows.filter(r => keys.includes(r.status)), below = [...of('missed', 'none'), ...of('started')], met = of('covered');
  const head = title => `<div class="wk-head"><h2>${title}</h2>${seeAll('muscles', 'See all muscles')}</div>`;
  if (w.pause) return `<section class="card wk-card">${head('Muscles')}<p>Not compared with your plan while this is paused.</p></section>`;
  if (!below.length && !met.length) return '';
  return `<section class="card wk-card">${head(below.length ? 'Muscles below plan' : 'Muscles')}
    ${below.length ? `<ul class="wk-list">${below.map(({region, planned, actual, status}) => `<li data-week-muscle="${region}"><div class="wk-line"><strong>${region}</strong>
      <span>${actual.total} of ${planned.total} sets</span><b class="${status}">${STATUS[status]}</b></div>
      <div class="wk-bar" aria-hidden="true"><i data-progress-percent="${Math.min(100, actual.direct / planned.total * 100)}"></i>
        <i class="half" data-progress-percent="${Math.min(100, actual.indirect / planned.total * 100)}"></i></div></li>`).join('')}</ul>` : ''}
    ${met.length ? `<p class="wk-note"><b class="covered">✓ ${met.length} covered:</b> ${met.map(r => r.region).join(', ')}</p>` : ''}
    ${below.length ? '<p class="wk-note">The lighter part of a bar is work from other lifts, counted as half sets.</p>' : ''}
    ${excluded ? `<p class="wk-note">${plural(excluded, 'scheduled set')} without muscle details ${excluded === 1 ? 'is' : 'are'} not included.</p>` : ''}</section>`;
}

export function weekTab(state, options, {nice, today}) {
  const now = today(), current = mondayOf(now), monday = options.selectedWeekStart || current;
  const w = weekSummary(state, monday, now), {rows, week} = muscleWeek(state, monday, now), layout = viewOf('week', options.statsViews), look = viewOf('look', options.statsViews);
  const notes = [w.pause && esc(w.pause),
    !w.pause && !w.closed && w.review && `${plural(w.review, 'set')} marked ${PT} ${w.review === 1 ? 'is' : 'are'} not counted as to go. PT Review is not medical clearance.`,
    w.extra && `${plural(w.extra, 'extra set')} saved outside the plan.`,
    monday !== current && w.planned && 'Compared with the plan you have today.'].filter(Boolean);
  return `<div ${lookAttributes(look)}><div class="st-week"><button type="button" class="btn secondary small-btn" data-action="week-prev" aria-label="Previous week">←</button>
    <strong>${nice(monday)} – ${nice(w.dates[6])}</strong>
    <button type="button" class="btn secondary small-btn" data-action="week-next" aria-label="Next week">→</button></div>
  ${monday === current ? '' : '<button type="button" class="btn ghost small-btn wk-current" data-action="week-current">Current week</button>'}${syncNote()}
  ${designPicker({look, week:layout})}
  <section class="card wk-card">${weekLayout(layout, w, now, notes.map(note => `<p class="wk-note">${note}</p>`).join(''))}</section>
  ${musclesCard(rows, w, week.excludedPlan)}
  ${weekDetails(state, {asOf:w.closed ? w.dates[6] : now, past:w.closed, chosen:options.weekLift, nice,
    paused:Boolean((monday === current ? w : weekSummary(state, current, now)).pause)})}</div>`;
}
