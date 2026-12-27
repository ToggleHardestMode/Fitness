// Shown after a workout: results, the after check, next targets and a backup in one place.
import { workoutBackupStatus } from './backup-reminder.js';
import { DAY_NAMES, weekdayOf } from './core.js';
import { duckPicker, duckStage } from './finish-duck.js';
import { syncNote, syncPause } from './sync-safety.js';
import { LEVELS, concerningSymptoms, conditionalTargets, liftResults, weekPower, workoutCheck } from './finish-summary.js';
import { workoutProgress } from './home-view.js';
import { esc } from './html.js';

const setText = (set, timed) => timed ? `${set.kg ? set.kg + ' kg · ' : ''}${set.reps} s/side` : set.kg ? `${set.kg} kg × ${set.reps}` : `${set.reps} reps`;
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const LABEL = {Up:'Up', Down:'Lower', Mixed:'Mixed'};

function liftsCard(lifts, nice) {
  const done = lifts.filter(l => l.now), changed = done.filter(l => l.result && l.result !== 'Same').sort((a,b) => (b.result === 'Up') - (a.result === 'Up'));
  const names = rows => rows.map(l => esc(l.name)).join(', ');
  const same = done.filter(l => l.result === 'Same'), first = done.filter(l => !l.before);
  const partial = done.filter(l => l.before && !l.result), skipped = lifts.filter(l => !l.now);
  const note = (label, rows) => rows.length ? `<p class="hint"><strong>${label}:</strong> ${names(rows)}</p>` : '';
  return `<section class="card st-card"><h2>Compared with last time</h2>
    ${changed.map(l => `<div class="fn-lift"><div><strong>${esc(l.name)}</strong><small>${setText(l.before, l.timed)} on ${nice(l.before.date)} → ${setText(l.now, l.timed)}</small>
      ${l.best ? `<small class="fn-best">★ ${l.best}</small>` : ''}</div><span class="st-status ${l.result.toLowerCase()}">${LABEL[l.result]}</span></div>`).join('')}
    ${note('Same top set', same)}${note('First time logged', first)}${note('Some sets not done, so not compared', partial)}${note('Not done', skipped)}
    <p class="hint">Uses your heaviest set, then its reps.</p></section>`;
}

function checkCard(state, id, date, today) {
  const after = workoutCheck(state, id, date, 'after');
  const paused = concerningSymptoms(state, id, date) ? `<section class="card st-card"><h2>Recovery first</h2>
    <p>Symptoms are logged for this day, so no increases are suggested here. Your sets still count.</p></section>` : '';
  if (paused && (after || (state.symptomLogs || []).some(row => row.date === date && row.templateId === id && row.timepoint === 'after'))) return paused;
  if (after) return '<section class="card st-card"><h2>After check saved</h2><p>No symptoms recorded right after this workout.</p></section>';
  if (date !== today) return paused;
  return `${paused}<section class="card st-card"><h2>Any symptoms right now?</h2>
    <p class="hint">Pain, tingling, numbness, weakness or a change in walking.</p>
    <div class="hm-actions"><button type="button" class="btn" data-action="finish-clear">No symptoms</button>
    <button type="button" class="btn secondary" data-action="finish-symptoms">Yes, log it</button></div></section>`;
}

function nextCard(state, id, date, today, nice) {
  const { next, targets, reviewOnly } = conditionalTargets(state, id, date);
  if (!next || next <= today || concerningSymptoms(state, id, date)) return '';
  const day = `${DAY_NAMES[weekdayOf(next)]} ${nice(next)}`;
  const wait = syncPause();
  if (wait) return `<section class="card st-card"><h2>Next time · ${day}</h2><p>Targets are paused. ${esc(wait)}</p></section>`;
  const missing = ['before', 'after'].filter(time => !workoutCheck(state, id, date, time));
  if (!targets.length) return `<section class="card st-card"><h2>Next time · ${day}</h2><p>${reviewOnly ?
    'This workout needs PT review, so the app never suggests increases for it.' : missing.length ?
    `No increases suggested. Not recorded for this workout: ${missing.map(time => `“${time}” check`).join(' and ')}.` :
    'No increases yet. Train shows the reason for each lift.'}</p></section>`;
  const list = sets => sets.every(s => s.kg === sets[0].kg) ? `${sets[0].kg} kg × ${sets.map(s => s.reps).join(', ')}` : sets.map(s => `${s.kg} kg × ${s.reps}`).join(', ');
  const rows = targets.map(t => `<div class="fn-lift"><div><strong>${esc(t.name)}</strong><small>${list(t.sets)}</small></div>
      <span class="st-status">${t.status === 'load' ? 'More weight' : 'More reps'}</span></div>`).join('');
  return `<section class="card st-card" id="fn-next"><h2>Next time · ${day}</h2>
    ${targets.length > 3 ? `<details><summary>${targets.length} lifts could go up · tap to see</summary>${rows}</details>` : rows}${syncNote()}
    <p class="notice">Only if tomorrow morning’s check is clear and your recovery is 4 or 5 on the day. To log that check, open Train, set the date to ${nice(date)} and choose “Next morning”.</p></section>`;
}

export function finishFacts(state, id, date, today) {
  const template = state.templates.find(t => t.id === id), p = workoutProgress(state, template, date);
  const now = weekPower(state, date, today), before = weekPower(state, date, today, {date, templateId:id});
  return {template, p, now, before, share:p.expected ? p.done / p.expected : 0, resting:concerningSymptoms(state, id, date)};
}

export function finishView(state, { finishId, finishDate, duck }, helpers, storage) {
  const { nice, today, shellHeading } = helpers;
  if (!state.templates.some(t => t.id === finishId)) return shellHeading() +
    '<section class="card st-card"><h2>Workout not found</h2><button type="button" class="btn" data-page="dashboard">Home</button></section>';
  const f = finishFacts(state, finishId, finishDate, today()), lifts = liftResults(state, finishId, finishDate);
  const up = lifts.filter(l => l.result === 'Up').length, finished = f.p.done === f.p.expected;
  const title = up ? plural(up, 'lift') + ' went up' : finished ? 'Workout finished' : plural(f.p.done, 'set') + ' saved';
  const week = f.now.total ? `${f.now.done} of ${f.now.total} planned sets this week` : 'No weekly plan set';
  const level = f.resting ? 'Recovery first' : f.now.level > f.before.level && f.before.level ? `${LEVELS[f.before.level]} → ${LEVELS[f.now.level]}` : LEVELS[f.now.level];
  const backup = workoutBackupStatus(storage, today());
  return `${shellHeading()}<div class="fn-head"><h1>${title}</h1><p>${esc(f.template.name)} · ${nice(finishDate)} · ${f.p.done} of ${f.p.expected} sets</p></div>
    <section class="card st-card fn-week">${duck === 'off' ? '' : duckStage}<p><strong>${level}</strong> · ${week}</p>${duck === 'off' ? '' : duckPicker(duck)}</section>
    ${checkCard(state, finishId, finishDate, today())}${liftsCard(lifts, nice)}${nextCard(state, finishId, finishDate, today(), nice)}
    <section class="card st-card fn-backup"><p>${esc(backup.label)} After downloading, check the file in Tools to update this date.</p><button type="button" class="btn secondary" data-action="backup-export">Download backup</button></section>
    <div class="hm-actions"><button type="button" class="btn ghost" data-action="finish-back">Back to workout</button>
    <button type="button" class="btn" data-page="dashboard">Done</button></div>`;
}
