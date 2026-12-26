import { esc } from './html.js';
import { mappedMoves, priorities as priorityRegions, regions, taperLabel, taperMoves, volume } from './v-taper.js';
import { volumeCell } from './v-taper-plan.js';
import { weeklyGrade, weeklyReview } from './taper-review.js';

const start = volume(taperMoves.map(move => ({move, count:move.sets})));
const labels = {
  flat:'Possible plateau', decline:'Rep total fell', progress:'Reps or effort improved',
  top:'At the rep ceiling', different:'Check sets, load, rest, form or effort',
  variable:'Performance varied', review:'Review symptoms or PT status', history:'Need three comparable dates'
};

function trendsMarkup(trends) {
  const list = trends.map(row => {
    const basis = row.basis ? `<br>${row.basis.sets} sets · ${row.basis.kg} kg · ${row.basis.rest} s rest` : '';
    const evidence = row.recent.map((date,i) => date + ' · ' + row.totals[i] + ' reps').join(' / ');
    return `<li><strong>${labels[row.status]}</strong> · ${esc(row.name)}
      <p class="hint">${esc(row.workout)}${basis}<br>${evidence}</p></li>`;
  }).join('');
  return `<p class="hint">For lifts logged this week, compare the last three sessions on the same exercise and version.
    They must span at least 14 days with no gap over 21 days. Check equal sets, weight and logged rest,
    controlled form and rated effort up to RPE 8. Timed holds are excluded.</p>
    <p>Flat rep totals below the ceiling trigger a review unless effort has fallen.
    Check technique, rest and recovery before changing the plan. Train still controls progression.</p>
    ${list ? '<ol>' + list + '</ol>' : '<p>No rep-based sessions in the selected week.</p>'}`;
}

function gradeLabel(grade, separator = ' · ') {
  const tone = grade.label === 'Excellent' ? ' met' : grade.label === 'Review' ? ' review' : '';
  return `<b class="vt-grade${tone}">${grade.label}${grade.score ? separator + grade.score : ''}</b>`;
}

function gradeDetails(grade) {
  if (grade.reason) return `<p class="hint">${esc(grade.reason)}</p>`;
  return '<dl class="vt-checks">' + grade.checks.map(check => {
    const result = check.pass === null ? 'Unknown' : check.pass ? 'Met' : 'Review';
    return `<dt>${check.name}</dt><dd>${result}</dd>` +
      (check.detail ? `<dd class="hint">${esc(check.detail)}</dd>` : '');
  }).join('') + '</dl>';
}

function muscleDetails(w, region, grade) {
  const {last, age, shortest, closest, flags, weekdays, plannedGap} = w.spacing[region];
  const {due, status, sources} = w.balance[region];
  const actual = w.actual[region], plan = w.planned[region];
  const note = {
    below:`${actual.direct} of ${due} direct sets scheduled through ${w.through}`,
    above:`${actual.direct - plan.direct} above weekly plan`,
    unscheduled:'Unscheduled direct work', assists:'Assists only', within:''
  }[status];
  const rest = gap => gap === 1 ? 'consecutive days' : (gap - 1) + ' full ' + (gap === 2 ? 'day' : 'days') + ' between';
  const schedule = weekdays.length ? weekdays.join(' · ') + ' · ' + rest(plannedGap) : 'No mapped days assigned';
  const interval = closest ? closest.map(esc).join(' → ') + ' · ' + rest(shortest) : 'Need two dates to compare';
  const list = entries => entries.map(e => e.day + ' × ' + e.count).join(', ') || '—';
  const items = sources.map(source =>
    `<li><strong>${source.direct ? 'Direct' : 'Assist'}</strong> · ${esc(source.name)}
      <span>${esc(source.workout)}</span>
      <span>Plan · ${list(source.planned)}</span><span>Logged · ${list(source.logged)}</span></li>`).join('');
  return `<details class="vt-muscle"><summary>${region} ${gradeLabel(grade)}
      <span>${actual.direct} / ${plan.direct} direct · ${actual.indirect} from assists</span>
      ${note ? '<em>' + note + '</em>' : ''}</summary>
    ${gradeDetails(grade)}
    <p>${actual.direct} direct + ${actual.indirect} from assists = ${actual.total} logged equivalents.</p>
    <p class="hint">Weekly direct sets · ${plan.direct} planned vs ${start[region].direct} in the starter.</p>
    <p>Plan · ${schedule}<br>Closest logged dates · ${interval}</p>
    <p class="hint">${last ? 'Last mapped set · ' + esc(last) + ' (' + age + 'd ago as of ' + w.end + ')' : 'No mapped sets'}
      <br>${flags.filter(flag => flag !== 'Trained on consecutive days').join(' · ') ||
        (actual.total ? 'Observations recorded' : 'No exposure logged this week')}</p>
    ${items ? '<ul>' + items + '</ul>' : ''}</details>`;
}

export function taperReview(state, monday, today) {
  if (!state.templates.some(mappedMoves)) return '';
  if (monday > today) return '<p class="hint">V10.4 monitoring starts when the selected week begins.</p>';
  const w = weeklyReview(state, monday, today);
  const grades = Object.fromEntries(regions.map(r => [r, weeklyGrade(w, r)]));
  const stalled = w.trends.filter(t => t.status === 'flat');
  const short = priorityRegions.filter(r => w.plannedCount && w.planned[r].direct < start[r].direct);
  const consecutive = regions.filter(r => w.spacing[r].adjacent);
  const loggedClose = regions.filter(r => w.spacing[r].shortest === 1);
  const gaps = regions.filter(r => w.balance[r].status === 'below');
  const extra = regions.filter(r => ['above', 'unscheduled'].includes(w.balance[r].status));
  function summary(list, count) {
    const names = list.filter(r => priorityRegions.includes(r)).map(r => r + ' ' + w.actual[r].direct + '/' + count(r));
    const others = list.length - names.length;
    if (others) names.push(others + (names.length ? ' other' : '') + (others === 1 ? ' muscle group' : ' muscle groups'));
    return names.join(' · ');
  }
  const rows = regions.map(r => {
    const p = w.planned[r], a = w.actual[r];
    return `<tr><th scope="row">${r}</th><td>${start[r].total}</td>${volumeCell(p)}${volumeCell(a)}</tr>`;
  }).join('');
  const priorities = priorityRegions.map(r =>
    `<div><span>${r}</span><strong>${w.actual[r].total} / ${w.planned[r].total}</strong>
      <small>${w.actual[r].direct} / ${w.planned[r].direct} direct</small>
      ${gradeLabel(grades[r], '<br>')}</div>`).join('');
  return `<details class="card vt" id="vt-week">
    <summary>${taperLabel(state)} review · ${w.loggedCount} logged · ${stalled.length} possible plateau${stalled.length === 1 ? '' : 's'}</summary>
    <p class="hint">${monday} to ${w.end} · Logged / scheduled equivalents</p>
    <div class="vt-priorities">${priorities}</div>
    <p class="hint">Plan grades · ${w.through !== w.end ? 'This week closes after Sunday.' :
      'Open Muscle balance and recovery for the checks behind each grade.'}</p>
    <p>${w.plannedCount} active sets scheduled · ${w.loggedCount} mapped working sets logged.</p>
    ${short.length ? '<p>Direct work below the starter plan · ' + short.map(r => r + ' ' +
      w.planned[r].direct + '/' + start[r].direct).join(' · ') +
      '. Check Upper A and B assignments and active sets before adding work.</p>' : ''}
    ${!w.plannedCount ? '<p>No mapped schedule. Assign workouts in Plan to compare direct sets.</p>' : ''}
    ${gaps.length ? `<p><strong>Below plan through ${w.through}</strong><br>
      ${summary(gaps, r => w.balance[r].due)}
      <br><span class="hint">Direct sets only. Assists count separately. No catch-up sets needed.</span></p>` : ''}
    ${extra.length && w.plannedCount ? `<p>Above the weekly direct plan · ${summary(extra, r => w.planned[r].direct)}</p>` : ''}
    ${consecutive.length ? '<p>Scheduled on consecutive days · ' + consecutive.join(', ') + '.</p>' : ''}
    ${loggedClose.length ? '<p>Logged on consecutive days · ' + loggedClose.join(', ') + '.</p>' : ''}
    ${stalled.length ? '<p>Review before adding sets · ' + stalled.map(t => esc(t.name)).join(', ') + '</p>' : ''}
    <p class="hint">Current assignments · mapped V10.4, V10.3 and V10.2 sets on any training day.
      ${w.excludedPlan || w.excludedLogs ? 'Partial coverage. Excluded from muscle estimates · ' +
        w.excludedPlan + ' scheduled and ' + w.excludedLogs + ' logged sets without a mapping.' : ''}</p>
    <details><summary>Volume and overlap · ${regions.length} muscle groups</summary>
      <p class="hint">Under each total, direct sets + estimated assists at half weight. Start is the V10.4 starting plan.
      The first three rows are V-taper priorities. A missed set does not need to be made up.</p>
      <div class="v102-overlap-scroll"><table aria-label="Weekly volume and overlap">
        <thead><tr><th>Muscle</th><th>Start</th><th>Plan</th><th>Log</th></tr></thead>
        <tbody>${rows}</tbody></table></div>
    </details>
    <details class="vt-balance"><summary>Muscle balance and recovery</summary>
      <p>Whole-body recovery on ${w.end} · ${w.recovery == null ? 'unrated' : w.recovery + '/5'}.</p>
      <p class="hint">Open a muscle for its exercises and closest gaps. Each assist counts as 0.5.
        The comparison counts direct sets scheduled before today and all mapped sets logged for the selected week.</p>
      <p class="hint">Gaps include assists and cross week boundaries. The schedule repeats weekly.
        Calendar days alone cannot establish recovery or clearance.</p>
      <details class="vt-rubric"><summary>How grades work</summary>
        <p>Grades compare a completed week with your current assignments and active sets.
        They cannot measure muscle growth or determine readiness to increase weight.</p>
        <ul>
          <li>Direct work and assists each earn one point when every exercise matches its set count. Extra sets cannot replace missed sets. We skip the assist check if there were no scheduled or logged assists.</li>
          <li>Spacing earns one point for matching the number of training days with gaps at least as long as planned and no consecutive days.</li>
          <li>Set execution earns one point when all sets stay in range with controlled technique, RPE 8 or less and no “too hard” ratings.</li>
        </ul>
        <p>Excellent means every check passed. Good means only spacing or assists missed.
        Other scored weeks show Review. Missing effort, technique or symptom entries leave the grade incomplete.
        PT or symptom flags take priority. There is no score without a direct plan, mapped logs and full coverage.</p>
      </details>
      ${regions.map(r => muscleDetails(w, r, grades[r])).join('')}
    </details>
    <details><summary>Check for plateaus · ${w.trends.length} lift${w.trends.length === 1 ? '' : 's'}</summary>${trendsMarkup(w.trends)}</details>
  </details>`;
}
