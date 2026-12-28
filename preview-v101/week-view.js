import { DAYS } from './core.js';
import { esc } from './html.js';
import { STATUS, muscleWeek } from './muscle-stats.js';
import { syncNote } from './sync-safety.js';
import { seeAll, weekDetails } from './week-details.js';
import { PT, weekAnswer, weekSummary } from './week-summary.js';
import { mondayOf } from './week-window.js';

const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

// Five to a group: four strokes and one across.
export function tallyMarks(done, all) {
  const groups = Array.from({length:Math.ceil(all / 5)}, (_, g) => {
    const marks = Array.from({length:Math.min(5, all - g * 5)}, (_, k) =>
      `<path class="${g * 5 + k < done ? 'done' : 'plan'}" d="${k < 4 ? `M${4 + k * 6} 4V30` : 'M1 26L27 8'}"/>`);
    return `<svg viewBox="0 0 28 34" aria-hidden="true">${marks.join('')}</svg>`;
  });
  return `<div class="wk-tally" role="img" aria-label="${done === all ? plural(done, 'set') + ' done' : `${done} of ${all} planned sets done`}">${groups.join('')}</div>`;
}

function dayStrip(w, today) {
  const days = w.dates.map((date, i) => {
    const {sets} = w.byDay.get(date);
    return `<li class="${[sets && 'on', date === today && 'now'].filter(Boolean).join(' ')}"${date === today ? ' aria-current="date"' : ''}>
      <span>${DAYS[i].slice(0, 3)}</span><b>${Number(date.slice(8))}</b><small>${sets ? plural(sets, 'set') : date === today ? 'Today' : '–'}</small></li>`;
  });
  const names = w.dates.map((date, i) => [DAYS[i].slice(0, 3), [...w.byDay.get(date).names]]).filter(([, list]) => list.length)
    .map(([day, list]) => `<li>${day} <b>${list.map(esc).join(', ')}</b></li>`);
  return `<ol class="wk-days">${days.join('')}</ol>${names.length ? `<ul class="wk-names">${names.join('')}</ul>` : ''}`;
}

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
  const w = weekSummary(state, monday, now), {rows, week} = muscleWeek(state, monday, now), shown = w.pause ? w.done : w.planned;
  const notes = [w.pause && esc(w.pause),
    !w.pause && !w.closed && w.review && `${plural(w.review, 'set')} marked ${PT} ${w.review === 1 ? 'is' : 'are'} not counted as to go. PT Review is not medical clearance.`,
    w.extra && `${plural(w.extra, 'extra set')} saved outside the plan.`,
    monday !== current && w.planned && 'Compared with the plan you have today.'].filter(Boolean);
  return `<div class="wk"><div class="st-week"><button type="button" class="btn secondary small-btn" data-action="week-prev" aria-label="Previous week">←</button>
    <strong>${nice(monday)} – ${nice(w.dates[6])}</strong>
    <button type="button" class="btn secondary small-btn" data-action="week-next" aria-label="Next week">→</button></div>
  ${monday === current ? '' : '<button type="button" class="btn ghost small-btn wk-current" data-action="week-current">Current week</button>'}${syncNote()}
  <section class="card wk-card"><h2 class="wk-answer">${weekAnswer(w)}</h2>
    ${shown ? `<p class="wk-big"><strong>${w.done}</strong> <span>${w.pause ? 'planned sets done' : `of ${w.planned} planned sets`}</span></p>${tallyMarks(w.done, shown)}` : ''}
    ${shown > w.done ? '<p class="wk-key" aria-hidden="true"><span>Done</span><span class="plan">Planned</span></p>' : ''}
    ${notes.map(note => `<p class="wk-note">${note}</p>`).join('')}
    ${w.workouts ? `<h3>${w.pause ? plural(w.finished, 'workout') : `${w.finished} of ${plural(w.workouts, 'workout')}`} finished</h3>` : ''}${dayStrip(w, now)}</section>
  ${musclesCard(rows, w, week.excludedPlan)}
  ${weekDetails(state, {asOf:w.closed ? w.dates[6] : now, past:w.closed, chosen:options.weekLift, nice})}</div>`;
}
