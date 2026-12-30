// Home answers two questions: what do I log now, and how is this week going? Details live in Stats.
import { expectedSetCount } from './active-sets.js';
import { DAY_NAMES, addDays, weekdayOf } from './core.js';
import { workoutBackupStatus } from './backup-reminder.js';
import { readFoodDiaryInput } from './food-diary-chart.js';
import { totalsForDate } from './food-diary-core.js';
import { esc } from './html.js';
import { STATUS, bodyTrend, changeText, lifetimeLifts, longDate, muscleWeek } from './muscle-stats.js';
import { nextExercise } from './sync-safety.js';
import { movesFor } from './taper-review.js';
import { lifetimeTotals } from './training-analytics.js';
import { musclesOf, priorities, taperLabel } from './v-taper.js';
import { mondayOf } from './week-window.js';

export function nextWorkout(state, date) {
  for (let ahead = 0; ahead < 7; ahead++) {
    const day = addDays(date, ahead), template = state.templates.find(t => t.id === state.assignments[weekdayOf(day)]);
    if (template) return {date:day, template};
  }
  return null;
}

const savedActive = (state, template, index, date) => new Set(state.logs.filter(l => l.date === date && l.templateId === template.id &&
  l.exerciseIndex === index && !l.isWarmup && l.kind !== 'warmup' && Number.isInteger(l.set) && l.set >= 1 &&
  l.set <= expectedSetCount(state, template.id, index)).map(l => l.set)).size;

// Counts only sets still expected, so extra sets in one exercise never hide a skipped exercise.
export function workoutProgress(state, template, date) {
  let expected = 0, done = 0;
  template.exercises.forEach((_, index) => {
    expected += expectedSetCount(state, template.id, index);
    done += savedActive(state, template, index, date);
  });
  return {expected, done};
}

// Lifts with sets left, and how many of them a symptom entry pauses. [PT Review] alone keeps its own warning.
export function pausedLifts(state, template, date) {
  const left = template.exercises.map((_, index) => index).filter(index => savedActive(state, template, index, date) < expectedSetCount(state, template.id, index));
  return {left:left.length, paused:left.filter(exerciseIndex =>
    nextExercise(state, {templateId:template.id, exerciseIndex, date}).symptomPause).length};
}

function workoutCard(state, next, { today, nice, isPTReview }) {
  const open = '<section class="card st-card hm-today" aria-label="Today’s workout">';
  if (!state.templates.length) return open + '<h2>Set up your first workout</h2><button class="btn" data-page="plan">Open Plan</button></section>';
  const choose = '<button type="button" class="btn ghost" data-action="open-today-workout">Choose another workout</button>';
  if (!next) return open + '<h2>No workout scheduled</h2><p>Assign your training days in Plan.</p>' +
    '<button class="btn" data-page="plan">Open Plan</button>' + choose + '</section>';
  const { template:t, date } = next, isToday = date === today(), p = workoutProgress(state, t, date);
  const button = (focus, style, label) => `<button type="button" class="btn ${style}" data-action="open-scheduled-workout" data-focus="${focus}"
    data-workout-date="${esc(date)}" data-workout-id="${esc(t.id)}">${label}</button>`;
  const caution = isPTReview(t) ? '<p class="hint">PT review required. PT Review is not medical clearance.</p>' : '';
  const size = `${t.exercises.length} exercises · ${p.expected} sets`;
  if (!isToday) return open + `<p class="hint">No workout scheduled today · Next: ${DAY_NAMES[weekdayOf(date)]} ${nice(date)}</p>
    <h2>${esc(t.name)}</h2><p>${size}</p>${caution}
    <div class="hm-actions">${choose.replace('another workout', 'a workout for today')}${button(false, 'ghost', 'Open next workout')}</div></section>`;
  const finished = p.done === p.expected, {left, paused} = pausedLifts(state, t, date), hold = paused > 0 && paused === left;
  const pause = !paused ? '' : `<p class="notice warn">${hold ? `Every lift${p.done ? ' left' : ''} today is paused because of a symptom you logged. Open the workout to see why, or to record sets you already did.` :
    `${paused} of ${left} lifts${p.done ? ' left' : ''} ${paused === 1 ? 'is' : 'are'} paused because of a symptom you logged. Train shows which.`}</p>`;
  return open + `<p class="hint">Today</p><h2>${esc(t.name)}</h2><p>${finished ? 'Finished · ' : ''}${p.done ? `${p.done} of ${p.expected} sets saved` : size}</p>${caution}${pause}
    ${finished ? `<button type="button" class="btn hm-start" data-action="open-finish" data-workout-id="${esc(t.id)}" data-workout-date="${esc(date)}">See results</button>` : ''}
    ${hold ? button(false, 'hm-start', 'Open workout') : button(true, finished ? 'ghost' : 'hm-start', finished ? 'Open in Focus Mode' : p.done ? 'Continue in Focus Mode' : 'Start in Focus Mode')}
    <div class="hm-actions">${hold ? '' : button(false, 'ghost', 'Standard logging')}${choose}</div></section>`;
}

const statsLink = (tab, label) => `<button type="button" class="btn ghost" data-action="open-stats" data-value="${tab}">${label}</button>`;
function muscleCard(state, next, { today }) {
  const { week, rows } = muscleWeek(state, mondayOf(today()), today());
  if (!week.plannedCount && !week.loggedCount) return `<section class="card st-card"><h2>Muscles this week</h2>
    <p>${week.excludedPlan ? 'Your scheduled workouts have no muscle details.' : 'Schedule a workout in Plan to see what is covered.'}</p></section>`;
  const names = key => rows.filter(r => r.status === key).map(r => r.region);
  const gaps = [...names('none'), ...names('started')];
  const line = key => names(key).length ? `<p><strong class="st-status ${key}">${STATUS[key]}:</strong> ${names(key).join(', ')}</p>` : '';
  let help = '';
  if (gaps.length && next?.date === today()) {
    const p = workoutProgress(state, next.template, next.date);
    const trained = new Set((movesFor(next.template) || []).filter(Boolean).flatMap(musclesOf));
    const hit = gaps.filter(r => trained.has(r));
    if (p.done < p.expected && hit.length && !pausedLifts(state, next.template, next.date).paused) help = `<p class="hint">Today’s workout trains ${hit.length === gaps.length ?
      'all of these' : hit.length + ' of these ' + gaps.length + ': ' + hit.join(', ')}.</p>`;
  }
  const focus = priorities.map(region => rows.find(r => r.region === region));
  return `<section class="card st-card" id="hm-muscles"><div class="hm-head"><h2>Muscles this week</h2>${statsLink('muscles', 'See A–Z')}</div>
    <div class="st-tally">${['covered','started','none'].map(key =>
      `<div><strong class="st-status ${key}">${names(key).length}</strong><span>${STATUS[key]}</span></div>`).join('')}</div>
    ${line('none')}${line('started')}${help}
    ${week.excludedPlan || week.excludedLogs ? '<p class="notice warn">Some sets have no muscle details, so this is incomplete. See Stats.</p>' : ''}</section>
  ${focus.some(r => r.planned.total) ? `<section class="card st-card"><div class="hm-head"><h2>${taperLabel(state)} muscles</h2>${statsLink('overlap', 'Overlap')}</div>
    <div class="st-tally hm-focus">${focus.map(r => `<div><strong>${r.actual.total} of ${r.planned.total}</strong><span>${r.region}</span></div>`).join('')}</div>
    </section>` : ''}`;
}

function bodyTile(state, field, label, unit, minimum, { today, nice }) {
  const t = bodyTrend(state, field, today(), minimum), value = t.now.average ?? t.latest?.value;
  const note = t.change !== null ? changeText(t.change, unit) + ' in 4 weeks' : t.now.count ? 'Not enough readings to compare' :
    t.latest ? 'Last reading ' + nice(t.latest.date) : 'Tap to add';
  return `<button type="button" class="card hm-tile" data-action="open-stats" data-value="body"><span>${label}</span>
    <strong>${value == null ? 'Not recorded' : value + ' ' + unit}</strong><small>${note}</small></button>`;
}

function lifetimeCard(state, { today, fmt }) {
  const total = lifetimeTotals(state, today()), lifts = lifetimeLifts(state, today());
  if (!total.sets) return '';
  const cell = (value, label) => `<span><strong>${value}</strong><span>${label}</span></span>`;
  return `<button type="button" class="card hm-life" data-action="open-stats" data-value="lifts">
    <span class="hm-life-head"><b>All time</b><small>Since ${longDate(total.since)}</small></span>
    <span class="hm-life-row">${cell(fmt(total.days), total.days === 1 ? 'training day' : 'training days')}
    ${cell(fmt(total.sets), total.sets === 1 ? 'set' : 'sets')}
    ${lifts.compared ? cell(`${lifts.up} of ${lifts.compared}`, 'lifts up') : cell('–', 'lifts up · needs 2 sessions')}</span></button>`;
}

// One day's saved entries only. A blank nutrient stays unknown, so its total is a minimum. Daily passes the day it shows.
export function foodCard(storage, { today, nice, fmt }, day = null) {
  const date = day ?? today(), isToday = date === today();
  const { diary } = readFoodDiaryInput(storage);
  let body = '<p>Your Food Diary could not be read. Nothing was changed. Open it for details.</p>';
  if (diary) {
    const { count, nutrients } = totalsForDate(diary, date);
    const cell = (key, label, unit) => {
      const { value, unknown } = nutrients[key];
      const text = unknown === count ? 'Unknown' : (unknown ? 'At least ' : '') + fmt(key === 'kcal' ? Math.round(value) : value) + unit;
      return `<div><strong>${text}</strong><span>${label}${unknown ? ` · ${unknown} blank` : ''}</span></div>`;
    };
    body = count ? `<div class="hm-food-totals">${cell('kcal', 'calories', '')}${cell('protein', 'protein', ' g')}</div>` : `<p>No Food Diary entries ${isToday ? 'today' : 'on this day'}.</p>`;
  }
  if (day) return `<section class="card st-card hm-food"><h2>${isToday ? 'Food today' : 'Food on ' + nice(date)}</h2>${body}
    <p class="hint">From your Food Diary. It is never copied into the check-in above.</p>
    <div class="hm-actions"><a class="btn secondary hm-log-food" href="./food-diary.html${isToday ? '' : '#' + date}">${isToday ? 'Log food' : 'Open Food Diary'}</a></div></section>`;
  return `<section class="card st-card hm-food"><h2>Food today</h2>${body}
    <nav class="hm-actions" aria-label="Nutrition quick links"><a class="btn hm-log-food" href="./food-diary.html">Log food</a>
    <a class="btn ghost" href="./nutrition.html">Nutrition</a><a class="btn ghost" href="./nutrition-cheatsheet.html">Cheatsheet</a></nav></section>`;
}

function backupLine(storage, today) {
  const backup = workoutBackupStatus(storage, today());
  return `<div class="hm-backup${backup.due ? ' due' : ''}" role="group" aria-label="Workout backup status"><span>${backup.due ? '<strong>Backup due.</strong> ' : ''}${esc(backup.label)} Food Diary backs up separately.</span>
    <button type="button" class="btn ghost" data-action="open-feature" data-value="backup">Back up</button></div>`;
}

export function homeView(state, _options, helpers, storage) {
  const next = nextWorkout(state, helpers.today());
  return `${helpers.shellHeading()}${workoutCard(state, next, helpers)}${foodCard(storage, helpers)}${muscleCard(state, next, helpers)}
    <div class="hm-tiles">${bodyTile(state, 'weight', 'Body weight', 'kg', 2, helpers)}${bodyTile(state, 'waist', 'Waist', 'cm', 1, helpers)}</div>
    ${lifetimeCard(state, helpers)}
    ${backupLine(storage, helpers.today)}`;
}
