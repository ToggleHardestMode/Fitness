// "Can I add a set?" checks one V10.4 lift against the plan's own limits. It answers only: nothing here changes a plan or a record.
import { DAYS, addDays } from './core.js';
import { esc } from './html.js';
import { expectedSetCount } from './active-sets.js';
import { concerningSymptoms } from './finish-summary.js';
import { planLimits } from './muscle-stats.js';
import { mappedMoves, musclesOf } from './v-taper.js';

const exact = n => Number(n).toLocaleString('en-SG', {maximumFractionDigits:3});
const sets = n => exact(n) + (n === 1 ? ' set' : ' sets');
const days = list => list.map(day => DAYS[day]).join(' and ');

// Lifts marked for PT review are never offered, with or without a recorded clearance.
export function addSetLifts(state) {
  if (!planLimits(state)) return null;
  return state.templates.flatMap(t => {
    const on = Object.keys(state.assignments).filter(day => state.assignments[day] === t.id).map(Number);
    if (!on.length || t.requiresClinicalReview) return [];
    return mappedMoves(t).map((move, index) => ({key:t.id + '|' + index, templateId:t.id, name:move.name, move, days:on,
      now:expectedSetCount(state, t.id, index), saved:t.exercises[index].sets}));
  });
}

export function checkAddSet(state, week, today, key) {
  const lifts = addSetLifts(state);
  if (!lifts?.length) return {lifts};
  const lift = lifts.find(l => l.key === key) ?? lifts[0], limits = planLimits(state), {move, now} = lift;
  // The extra set is done every time the workout is scheduled.
  const effects = musclesOf(move).map((region, i) => {
    const each = (i ? .5 : 1) * lift.days.length, total = week.planned[region].total;
    return {region, main:!i, add:each, already:each * now, total, after:total + each, limit:limits[region].total};
  });
  // Any workout's symptoms pause every answer: this is about doing more, so it errs on the careful side.
  const recent = Array.from({length:7}, (_, back) => addDays(today, -back));
  const paused = state.templates.some(t => recent.some(day => concerningSymptoms(state, t.id, day)));
  const answer = paused ? 'wait' : now < move.ceiling && effects.every(e => e.after <= e.limit) ? 'yes' : 'no';
  return {lifts, lift, effects, answer};
}

const ICONS = {yes:'<path d="M5 12l5 5 9-10"/>', no:'<path d="M7 7l10 10M17 7L7 17"/>', wait:'<path d="M9 6v12M15 6v12"/>'};
export function addSetView(state, week, today, key) {
  const {lifts, lift, effects, answer} = checkAddSet(state, week, today, key), title = '<h2>Can I add a set?</h2>';
  if (!lifts) return title + '<p>Set limits come from V10.4. They work only when every workout on your weekly schedule is an unedited V10.4 workout.</p>' +
    '<button type="button" class="btn secondary" data-page="plan">Open Plan</button>';
  if (!lifts.length) return title + '<p>Your schedule has only workouts marked for PT review, so there is nothing to check here.</p>';
  const {move, now, saved} = lift, each = lift.days.length > 1 ? ' each time' : '';
  const groups = [...new Set(lifts.map(l => l.templateId))].map(id => {
    const own = lifts.filter(l => l.templateId === id);
    return `<optgroup label="${days(own[0].days)}">${own.map(l =>
      `<option value="${esc(l.key)}"${l === lift ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</optgroup>`;
  }).join('');
  const [head, why, tip] = {
    yes:['Yes, you can add 1 set', `You do ${sets(now)} on ${days(lift.days)}${each}. Your plan allows up to ${move.ceiling}.`,
      `Only add it if you have stopped improving. If you are still improving, stay at ${now}.`],
    no:[`No, keep it at ${sets(now)}`, `You do ${sets(now)} on ${days(lift.days)}${each}, and that is the most your plan allows.`,
      'To do more for this muscle, pick a lift that still has room.'],
    wait:['Not now', 'Symptoms of concern were logged in the last 7 days.', 'Follow your clinician’s advice before adding any work.']
  }[answer];
  const room = answer !== 'yes' ? '' : now < saved ? `<p class="hint">You chose ${now} of ${saved} sets for this lift. To do more, change that in Train.</p>` :
    `<p class="hint">Train holds ${sets(saved)} for this lift, so FitnessPilot can’t save or count an extra one yet.</p>`;
  const yes = answer === 'yes';
  const rows = effects.map(e => `<li data-muscle="${e.region}"><b class="${e.main ? 'main' : ''}">${yes ? '+' : ''}${exact(yes ? e.add : e.already)}</b>
    <div><strong>${e.region}</strong><small>${e.main ? 'Main muscle' : 'Also working'}</small>
    <p>${yes ? `${sets(e.total)} a week becomes <strong>${exact(e.after)}</strong>. Limit: ${exact(e.limit)}.` : `Part of its ${sets(e.total)} a week.`}</p></div></li>`).join('');
  return `${title}<label class="form-label" for="st-add-lift">Choose a lift</label><select class="field" id="st-add-lift">${groups}</select>
    <div class="st-answer ${answer}" role="status"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[answer]}</svg>
      <div><h3>${head}</h3><p>${why}</p><p class="hint">${tip}</p>${room}</div></div>
    ${answer === 'wait' ? '' : `<h3>${yes ? 'What 1 more set does' : `What your ${sets(now)} already ${now === 1 ? 'does' : 'do'}`}</h3>
      <p class="hint">Muscles that only help count as half a set.</p><ul class="st-list st-effects">${rows}</ul>`}
    <p class="hint">Lifts marked for PT review are left out. This page only gives an answer; it never changes your plan.</p>`;
}
