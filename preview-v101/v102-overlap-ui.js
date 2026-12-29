import { isV102OverlapTemplate, weeklyV102Overlap, weeklyV103Overlap, V102_REGIONS } from './v102-overlap.js';
import { isV103OverlapTemplate } from './v103-data.js';

const value = number => Number(number.toFixed(1)).toLocaleString('en-SG', {maximumFractionDigits:1});

function overlapPanel(state, monday, matchesTemplate, label, summarize) {
  if (!(state.templates || []).some(matchesTemplate)) return '';
  const report = summarize(state, monday);
  // An older version shows only while it is scheduled or has sets logged that week.
  if (!report.physicalPlanned && !report.physicalLogged && !report.unmapped) return '';
  const rows = V102_REGIONS.map(region => {
    const p = report.planned[region], l = report.logged[region];
    return `<tr><th scope="row">${region}</th><td>${value(p.direct)}</td><td>${value(p.indirect)}</td><td>${value(p.equivalents)}</td><td>${value(l.direct)}</td><td>${value(l.indirect)}</td><td>${value(l.equivalents)}</td></tr>`;
  }).join('');
  return `<section class="card v102-overlap">
    <div class="section-label"><h2>${label} muscle overlap</h2><span>Estimated equivalents</span></div>
    <p class="hint">${report.physicalPlanned} physical sets planned · ${report.physicalLogged} distinct sets logged for ${label} workouts this week. Off-plan ${label} sets count as logged, not planned. Planned is the full programme, not the reduced set counts you chose in Train.</p>
    <div class="v102-overlap-scroll"><table><thead><tr><th rowspan="2" scope="col">Region</th><th colspan="3" scope="colgroup">Planned</th><th colspan="3" scope="colgroup">Logged</th></tr><tr><th>Direct</th><th>Indirect</th><th>Est.</th><th>Direct</th><th>Indirect</th><th>Est.</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="hint">One completed workout set is counted only once. Indirect equivalents are approximate coaching weights (0.5 for selected assisting regions), not additional physical sets, measured growth or clearance for lower-body exercise.${report.unmapped ? ` ${report.unmapped} unmapped set(s) were excluded rather than guessed.` : ''}</p>
  </section>`;
}

export function v102OverlapPanel(state, monday) {
  return overlapPanel(state, monday, isV102OverlapTemplate, 'V10.2', weeklyV102Overlap);
}

export function v103OverlapPanel(state, monday) {
  return overlapPanel(state, monday, isV103OverlapTemplate, 'V10.3', weeklyV103Overlap);
}
