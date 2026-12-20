import { esc } from './html.js';
import { mappedMoves, regions, taperMoves, volume } from './v-taper.js';
import { volumeCell } from './v-taper-plan.js';
import { weeklyReview } from './taper-review.js';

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

export function taperReview(state, monday, today) {
  if (!state.templates.some(mappedMoves)) return '';
  if (monday > today) return '<p class="hint">V-taper monitoring starts when the selected week begins.</p>';
  const w = weeklyReview(state, monday, today);
  const stalled = w.trends.filter(t => t.status === 'flat');
  const short = regions.slice(0,3).filter(r => w.planned[r].direct < start[r].direct);
  const consecutive = regions.filter(r => w.spacing[r].adjacent);
  const rows = regions.map(r => {
    const p = w.planned[r], a = w.actual[r];
    return `<tr><th scope="row">${r}</th><td>${start[r].total}</td>${volumeCell(p)}${volumeCell(a)}</tr>`;
  }).join('');
  const recovery = regions.map(r => {
    const {last, age, shortest, flags} = w.spacing[r];
    const when = last ? `${last} · ${age}d ago` : 'No mapped sets';
    const gap = shortest == null ? '' : ` · shortest gap ${shortest}d`;
    return `<li><strong>${r}</strong> · ${when}${gap}
      <p class="hint">${flags.join(' · ') || (w.actual[r].total ? 'Observations recorded' : 'No exposure logged this week')}</p></li>`;
  }).join('');
  const priorities = regions.slice(0,3).map(r =>
    `<div><span>${r}</span><strong>${w.actual[r].total} / ${w.planned[r].total}</strong></div>`).join('');
  return `<details class="card vt" id="vt-week">
    <summary>V-taper review · ${w.loggedCount} logged · ${stalled.length} possible plateau${stalled.length === 1 ? '' : 's'}</summary>
    <p class="hint">${monday} to ${w.end} · Logged / scheduled equivalents</p>
    <div class="vt-priorities">${priorities}</div>
    <p>${w.plannedCount} active sets scheduled · ${w.loggedCount} mapped working sets logged.</p>
    ${short.length ? '<p>Direct work below the starter plan · ' + short.map(r => r + ' ' +
      w.planned[r].direct + '/' + start[r].direct).join(' · ') +
      '. Check Upper A and B assignments and active sets before adding work.</p>' : ''}
    ${consecutive.length ? '<p>Back-to-back days · ' + consecutive.join(', ') +
      '. Review the spacing of these sessions, including Sunday to Monday.</p>' : ''}
    ${stalled.length ? '<p>Review before adding sets · ' + stalled.map(t => esc(t.name)).join(', ') + '</p>' : ''}
    <p class="hint">Includes mapped V10.2, V10.3 and V-taper sets on any training day. The schedule uses current assignments.
      Excluded from muscle estimates · ${w.excludedPlan} scheduled and ${w.excludedLogs} logged sets without a mapping.</p>
    <details><summary>Volume and overlap · 13 muscle groups</summary>
      <p class="hint">Under each total, direct sets + estimated assists at half weight. Start is the four-day reference.
      The first three rows are V-taper priorities. A missed set does not need to be made up.</p>
      <div class="v102-overlap-scroll"><table aria-label="Weekly volume and overlap">
        <thead><tr><th>Muscle</th><th>Start</th><th>Plan</th><th>Log</th></tr></thead>
        <tbody>${rows}</tbody></table></div>
    </details>
    <details><summary>Recovery and training gaps</summary>
      <p>Whole-body recovery on ${w.end} · ${w.recovery == null ? 'unrated' : w.recovery + '/5'}.</p>
      <p class="hint">Days since the last mapped set as of ${w.end}, including assists.
      Gaps count calendar days between training dates, including the prior week.
      Symptoms and ratings refer to exercises that worked each muscle. These signals cannot establish recovery or clearance.</p>
      <ul>${recovery}</ul>
    </details>
    <details><summary>Check for plateaus · ${w.trends.length} lift${w.trends.length === 1 ? '' : 's'}</summary>${trendsMarkup(w.trends)}</details>
  </details>`;
}
