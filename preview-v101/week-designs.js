// Ways to lay out "This week". Drawing only: every number comes from weekSummary, and none of these decides what is paused or still to do.
import { DAYS } from './core.js';
import { esc } from './html.js';
import { STATS_VIEWS } from './stats-charts.js';
import { weekAnswer } from './week-summary.js';

export const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
const short = i => DAYS[i].slice(0, 3);

// Five to a group: four strokes and one across.
const strokes = (done, all) => Array.from({length:Math.ceil(all / 5)}, (_, g) => {
  const marks = Array.from({length:Math.min(5, all - g * 5)}, (_, k) =>
    `<path class="${g * 5 + k < done ? 'done' : 'plan'}" d="${k < 4 ? `M${4 + k * 6} 4V30` : 'M1 26L27 8'}"/>`);
  return `<svg viewBox="0 0 28 34" aria-hidden="true">${marks.join('')}</svg>`;
}).join('');
export function tallyMarks(done, all) {
  return `<div class="wk-tally" role="img" aria-label="${done === all ? plural(done, 'set') + ' done' : `${done} of ${all} planned sets done`}">${strokes(done, all)}</div>`;
}

function names(w, withSets) {
  const list = w.dates.map((date, i) => [short(i), [...w.byDay.get(date).names], w.byDay.get(date).sets]).filter(([, workouts]) => workouts.length)
    .map(([day, workouts, sets]) => `<li>${day} <b>${workouts.map(esc).join(', ')}</b>${withSets ? ', ' + plural(sets, 'set') : ''}</li>`);
  return list.length ? `<ul class="wk-names">${list.join('')}</ul>` : '';
}
const dayItem = (w, i, today, inside) => `<li class="${[w.byDay.get(w.dates[i]).sets && 'on', w.dates[i] === today && 'now'].filter(Boolean).join(' ')}"${w.dates[i] === today ? ' aria-current="date"' : ''}>${inside}</li>`;
function dayStrip(w, today) {
  const days = w.dates.map((date, i) => {
    const {sets} = w.byDay.get(date);
    return dayItem(w, i, today, `
      <span>${short(i)}</span><b>${Number(date.slice(8))}</b><small>${sets ? plural(sets, 'set') : date === today ? 'Today' : '–'}</small>`);
  });
  return `<ol class="wk-days">${days.join('')}</ol>${names(w)}`;
}

const answer = w => `<h2 class="wk-answer">${weekAnswer(w)}</h2>`;
// While something is paused, only finished work is named: no plan totals.
const progress = w => w.pause || !w.planned || w.upcoming ? '' :
  (w.closed && w.done < w.planned ? '' : `${w.done} of ${plural(w.planned, 'planned set')} and `) + `${w.finished} of ${plural(w.workouts, 'workout')} finished.`;

const LAYOUTS = {
  tally(w, today, notes) {
    const shown = w.pause ? w.done : w.planned;
    return `${answer(w)}
    ${shown ? `<p class="wk-big"><strong>${w.done}</strong> <span>${w.pause ? 'planned sets done' : `of ${w.planned} planned sets`}</span></p>${tallyMarks(w.done, shown)}` : ''}
    ${shown > w.done ? '<p class="wk-key" aria-hidden="true"><span>Done</span><span class="plan">Planned</span></p>' : ''}
    ${notes}
    ${w.workouts ? `<h3>${w.pause ? plural(w.finished, 'workout') : `${w.finished} of ${plural(w.workouts, 'workout')}`} finished</h3>` : ''}${dayStrip(w, today)}`;
  },
  line(w, today, notes) {
    return `${answer(w)}${progress(w) ? `<p class="wk-progress">${progress(w)}</p>` : ''}
    <ol class="wk-days wk-slim">${w.dates.map((_, i) => dayItem(w, i, today, `<span>${short(i)}</span>`)).join('')}</ol>${names(w, true)}${notes}`;
  },
  chart(w, today, notes) {
    const left = w.pause ? 0 : w.closed ? w.planned - w.done : w.open;
    const column = (date, i) => {
      const {sets} = w.byDay.get(date);
      return dayItem(w, i, today, `<b>${sets || '–'}</b><div class="wk-tally" aria-hidden="true">${strokes(sets, sets)}</div><span>${short(i)}</span>`);
    };
    return `${answer(w)}${progress(w) ? `<p class="wk-progress">${progress(w)}</p>` : ''}
    <h3>Sets saved each day</h3><ol class="wk-columns">${w.dates.map(column).join('')}</ol>${names(w)}
    ${left ? `<div class="wk-rest"><p><b>${w.closed ? 'Not done' : 'Still planned'}: ${plural(left, 'set')}</b><small>Not tied to a day</small></p>
      <div class="wk-tally" aria-hidden="true">${strokes(0, left)}</div></div>` : ''}${notes}`;
  },
  left(w, today, notes) {
    const todo = !w.pause && !w.closed && !w.upcoming && w.open;
    return `${todo ? `<h2 class="wk-answer">Not yet${w.lastDay ? ', and the week ends today' : ''}.</h2>
    <p class="wk-left"><span><strong>${w.open}</strong> ${w.open === 1 ? 'set' : 'sets'} to go</span><span><strong>${w.openWorkouts}</strong> ${w.openWorkouts === 1 ? 'workout' : 'workouts'} to go</span></p>` : answer(w)}
    ${notes}
    ${w.upcoming ? '' : `<h3>${w.closed || !todo ? 'Done' : 'Done so far'}</h3>${progress(w) ? `<p class="wk-progress">${progress(w)}</p>
    <div class="wk-bar" aria-hidden="true"><i data-progress-percent="${w.done / w.planned * 100}"></i></div>` : ''}`}${dayStrip(w, today)}`;
  }
};
export const weekLayout = (layout, w, today, notes) => LAYOUTS[layout](w, today, notes);

// Choosing keeps this open, so several designs can be tried one after another.
const GROUPS = [['look', 'Look'], ['week', 'Layout']], FRAMED = ['app', 'blend', 'bold']; // These keep the app's own dark frame.
export function designPicker(chosen) {
  return `<details class="wk-design"><summary>Change design</summary>${GROUPS.map(([tab, label]) =>
    `<div role="group" aria-label="${label}"><p aria-hidden="true">${label}</p>${STATS_VIEWS[tab].map(([id, name]) =>
      `<button type="button" data-action="stats-view" data-tab="${tab}" data-value="${id}" aria-pressed="${id === chosen[tab]}">${name}</button>`).join('')}</div>`).join('')}</details>`;
}
export const lookAttributes = look => `class="wk${FRAMED.includes(look) ? '' : ' wk-page'}" data-look="${look}"`;
export const isDesign = tab => GROUPS.some(([known]) => known === tab);
