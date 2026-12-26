import { DAYS } from './core.js';
import { esc } from './html.js';
import { taperDays, taperMoves, mappedMoves, regions, volume, musclesOf } from './v-taper.js';

const base = volume(taperMoves.map(move => ({move, count:move.sets})));
const ceiling = volume(taperMoves.map(move => ({move, count:move.ceiling})));

export function volumeCell(r) {
  return `<td><strong>${r.total}</strong><small>${r.direct} + ${r.indirect}</small></td>`;
}

export function impactTable(index = -1) {
  const extra = taperMoves[index];
  if (index !== -1 && (!extra || extra.sets >= extra.ceiling)) throw Error('Choose an exercise below its ceiling.');
  const after = volume(taperMoves.map((move, i) => ({move, count:move.sets + Number(i === index)})));
  const rows = regions.map(region => {
    const r = base[region], delta = after[region].total - r.total;
    return `<tr><th scope="row">${region}</th>${volumeCell(r)}
      <td>${delta ? '<strong>+' + delta + '</strong>' : '–'}</td><td>${ceiling[region].total}</td></tr>`;
  }).join('');
  const summary = extra ? '52 sets in preview · ' + musclesOf(extra).map(r => r + ' ' + base[r].total +
    ' → ' + after[r].total).join(' · ') : '51 starting sets · 65 if every optional set were included';
  return `<p class="hint">${summary}</p><div class="v102-overlap-scroll">
    <table aria-label="Weekly muscle estimates"><thead><tr><th>Muscle</th>
    <th>Start</th><th>Change</th><th>Limit</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function order({day, label, focus, moves, pt}) {
  let last;
  const items = moves.map(m => {
    const shared = last ? musclesOf(last).filter(r => musclesOf(m).includes(r)) : [];
    if (m.sets) last = m;
    const count = m.sets ? m.sets + ' × ' : 'Off at start · ';
    const unit = m.repUnit ? ' s per side' : ' reps';
    const cap = m.ceiling > m.sets ? ' · up to ' + m.ceiling + ' sets' : '';
    const overlap = shared.length && m.sets ? '<br>Also worked on the previous lift · ' + shared.join(', ') : '';
    return `<li>${esc(m.name)}<p class="hint">${count}${m.min}–${m.max}${unit} · rest ${m.rest} s${cap}${overlap}</p></li>`;
  }).join('');
  return `<details><summary>${DAYS[day]} · ${label} · ${moves.reduce((n,m) => n + m.sets, 0)} sets</summary>
    <p class="hint">${esc(focus)}${pt ? ' · [PT Review]' : ''}</p><ol>${items}</ol></details>`;
}

export function taperPlan(state) {
  const installed = new Set(state.templates.filter(mappedMoves).map(t => t.day)).size;
  const options = taperMoves.map((m, i) => m.sets < m.ceiling ?
    `<option value="${i}">${DAYS[taperDays.find(d => d.moves.includes(m)).day]} · ${esc(m.name)}</option>` : '').join('');
  return `<details class="card vt" id="vt-plan">
    <summary>V10.4 · V-taper · 4 days · 51 starting sets</summary>
    <p>Lead with a lat row on Monday and a high row on Thursday. Alternate pulls and presses before direct arm work.
    Rest Wednesday and the weekend. Finish both sides before resting.</p>
    <p class="notice warn">[PT Review] Both lower days require individual clearance. Tuesday’s slider curl starts at zero
    and stays out of Train. Omit painful movements.</p>
    ${taperDays.map(order).join('')}
    <details><summary>Compare weekly volume and overlap</summary>
      <p class="hint">Below each starting total, direct sets + estimated assists. Each assist counts as 0.5.
      Limits show all optional sets combined. Keep the starting volume while progressing.</p>
      <label class="form-label" for="vt-extra">Try adding one set · preview only</label>
      <select id="vt-extra" class="field"><option value="-1">Starting plan</option>${options}</select>
      <div id="vt-impact" aria-live="polite">${impactTable()}</div>
    </details>
    <p class="hint">Add the starting plan, then choose eligible days above and save the schedule.
    Existing workouts, logs and assignments stay as they are.</p>
    ${installed === 4 ? '<strong>All four workouts are in your library.</strong>' :
      '<button type="button" class="btn" data-action="vt-add">Add V10.4 workouts (' + (4 - installed) + ')</button>'}
    <button type="button" class="btn secondary" data-action="vt-csv">Download V10.4 CSV</button>
    <p class="hint">The file opens in a spreadsheet. If you edit it and import it here, it becomes your own workout, without muscle details or set limits.</p>
  </details>`;
}
