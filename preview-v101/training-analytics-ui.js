import { requiresPtReview } from './exercise-clearance.js';
import { carefulState } from './sync-safety.js';
import { weeklyTrainingAnalysis, recoveryReview } from './training-analytics.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[char]));
const DAY_NAMES = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const MUSCLES = ['Chest','Back','Shoulders','Biceps','Triceps','Quads','Hamstrings','Glutes','Calves','Core'];
const STATUS = {
  not_scheduled: 'Not scheduled', not_logged: 'No assigned sets recorded',
  partial: 'Some assigned sets logged', all_sets_logged: 'All assigned sets logged',
  off_plan_logged: 'Only off-plan sets logged'
};

export function trainingAnalyticsPanel(state, monday, today) {
  const report = weeklyTrainingAnalysis(state, monday);
  const categories = [...MUSCLES.map(name => [name, report.byMuscle[name] || { planned: 0, completed: 0 }]), ...Object.entries(report.byMuscle).filter(([name])=>!MUSCLES.includes(name)).sort(([a],[b])=>a.localeCompare(b))];
  const reviewDay = [...report.days].reverse().find(day => {
    if (day.date > today) return false;
    const assigned = state.templates.find(t => t.id === day.templateId);
    const flagged = t => t && requiresPtReview(t);
    return flagged(assigned) || (state.logs ?? []).some(log =>
      log.date === day.date && flagged(state.templates.find(t => t.id === log.templateId))) ||
      (state.symptomLogs ?? []).some(entry => entry.date === day.date);
  });
  // Include general observations as well as exercise-linked ones on the same workout date.
  const review = reviewDay && recoveryReview(carefulState(state), reviewDay.date, today);
  const note = review
    ? `<div class="notice warn"><strong>${esc(reviewDay.date)} · ${esc(review.level.replaceAll('_',' '))}</strong><p>${esc(review.message)}</p></div>`
    : '<p class="hint">No symptom entry or [PT Review] session identified this week. Recovery status is unknown, not medically cleared.</p>';
  return `<div class="section-label"><h2>Training accounting</h2><span>Logged does not mean cleared</span></div>
    <section class="card codex-progress"><div class="card-head"><div><div class="eyebrow">WEEKLY SETS</div><h2>Planned vs logged sets</h2>
    <p>Selected week: ${esc(report.days[0].date)} to ${esc(report.days[6].date)} · scheduled sets use today's saved weekday assignments, not a historical schedule snapshot</p></div></div>
    <div class="kpis grid">
      <div><div class="kpi-label">Scheduled sets</div><div class="kpi-value">${report.planned}</div></div>
      <div><div class="kpi-label">Recorded sets</div><div class="kpi-value">${report.completed}</div></div>
      <div><div class="kpi-label">On-schedule sets</div><div class="kpi-value">${report.assignedCompleted}</div></div>
      <div><div class="kpi-label">Off-plan sets</div><div class="kpi-value">${report.offPlan}</div></div>
    </div>
    <p class="hint">Scheduled sets follow the set counts you chose in Train. ${report.extra ? `${report.extra} saved ${report.extra === 1 ? 'set is' : 'sets are'} above them and shown as extra. ` : ''}` +
    `On-schedule sets were saved on their own weekday; the sentence at the top of this report accepts any day of the week.</p>
    <p class="hint">Counts are saved working sets, not finished workout sessions. Recorded includes off-plan sets. An imported template without assigned weekdays adds zero planned sets. Timed holds count as sets, not lifting repetitions.</p>
    ${report.planned===0?'<p class="hint">No weekdays are assigned in Plan. You can still record workouts; those saved sets appear under Off-plan until a matching day is assigned.</p>':''}
    <div class="section-label"><h2>Muscle sets this week</h2><span>Direct working sets logged</span></div>
    ${categories.length ? categories.map(([muscle,counts])=>
      `<div class="codex-muscle-row"><div class="codex-muscle-line"><strong>${esc(muscle)}</strong><span>${counts.completed} logged / ${counts.planned} planned</span></div><div class="progress-track"><div class="progress-fill" data-progress-percent="${counts.planned?Math.min(100,Math.round(counts.completed/counts.planned*100)):0}"></div></div></div>`).join('')
      : '<p class="hint">No planned or recorded sets for this week.</p>'}
    <p class="hint">Direct sets mean sets focused on the listed muscle: a bench press is counted for chest, not again for its assisting triceps. V10.1 biceps and triceps are separated; older ambiguous Arms exercises appear as unclassified. Unilateral work counts once.</p>
    <div class="section-label"><h2>Daily set status</h2></div>
    ${report.days.map(d => {
      const assigned = state.templates.find(t => t.id === d.templateId);
      const actual = `${d.completed} ${d.completed === 1 ? 'set' : 'sets'} logged`;
      const comparison = assigned
        ? `${esc(assigned.name)}: ${d.assignedCompleted} of ${d.planned} planned · ${esc(STATUS[d.status])}${d.offPlan ? ` · ${d.offPlan} off-plan` : ''}${d.extra ? ` · ${d.extra} extra` : ''}`
        : 'No workout scheduled';
      return `<div class="data-row"><strong>${DAY_NAMES[d.day]}</strong><div class="score">${actual} · ${comparison}</div></div>`;
    }).join('')}
    ${report.timedHolds.length?`<p class="hint">Timed holds: ${report.timedHolds.map(h=>`${esc(h.exercise)} ${h.secondsPerSide}s/side (${esc(h.date)})`).join('; ')}. Excluded from kg × repetitions.</p>`:''}
    </section>
    <div class="section-label"><h2>Recovery response</h2><span>Decision support, not medical approval</span></div>
    <section class="card codex-recovery"><div class="eyebrow">RECOVERY REVIEW</div>${note}<p class="hint">Do not increase lower-body loading automatically. A missing next-day journal entry is unknown, never a green signal. The original [PT Review] requirement remains.</p></section>`;
}