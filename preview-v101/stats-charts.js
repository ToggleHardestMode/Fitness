// Ways to look at the same Stats numbers. Drawing only: counting stays in muscle-stats.js and nothing here changes a record.

export const VIEWS_KEY = 'fitnesspilot.preview.v101.ui.stats-views.v1';
// The first view is the original design, and the one shown until another is chosen.
export const STATS_VIEWS = {
  muscles:[['bars','Bars','One bar for each muscle'], ['blocks','Set blocks','One block for every set'], ['rings','Rings','One ring for each muscle'],
    ['groups','Push, pull, legs','Upright bars in three groups'], ['table','Numbers only','A plain table']]
};
const listed = (tab, id) => STATS_VIEWS[tab].some(([known]) => known === id);
export const viewOf = (tab, views) => listed(tab, views?.[tab]) ? views[tab] : STATS_VIEWS[tab][0][0];
export function readViews(storage) {
  let saved = null;
  try { saved = JSON.parse(storage.getItem(VIEWS_KEY)); } catch { /* Missing or damaged: use the original design. */ }
  return Object.fromEntries(Object.keys(STATS_VIEWS).map(tab => [tab, viewOf(tab, saved)]));
}
export function saveView(storage, views, tab, id) {
  if (!STATS_VIEWS[tab] || !listed(tab, id)) throw Error('Choose a listed view.');
  const next = {...views, [tab]:id};
  try { storage.setItem(VIEWS_KEY, JSON.stringify(next)); }
  catch { throw Error('Could not save the chosen view. Nothing changed.'); }
  return next;
}
export function viewPicker(tab, view) {
  const label = STATS_VIEWS[tab].find(([id]) => id === view)[1];
  return `<details class="st-view"><summary><span>View</span><strong>${label}</strong></summary>
    <div role="group" aria-label="Choose a view">${STATS_VIEWS[tab].map(([id, name, about]) =>
      `<button type="button" data-action="stats-view" data-tab="${tab}" data-value="${id}" aria-pressed="${id === view}"><strong>${name}</strong>
        <small>${about}</small></button>`).join('')}</div></details>`;
}

const exact = n => Number(n).toLocaleString('en-SG', {maximumFractionDigits:3});
const round = n => Math.round(n * 100) / 100;
const count = ({planned, actual}) => `<strong>${exact(actual.total)}</strong>` + (planned.total ? ' of ' + exact(planned.total) : '');
const MARKS = {covered:'<path d="M5 12l5 5 9-10"/>', started:'<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>', none:'<circle cx="12" cy="12" r="8"/>',
  missed:'<path d="M7 7l10 10M17 7L7 17"/>', extra:'<path d="M12 6v12M6 12h12"/>', off:'<path d="M6 12h12"/>'};
const mark = (status, label) => `<svg class="st-mark" viewBox="0 0 24 24" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}>${MARKS[status]}</svg>`;
// Where only the mark fits beside a muscle, this key spells out every mark on screen.
const markKey = (rows, STATUS) => '<p class="st-marks">' + Object.keys(MARKS).filter(s => rows.some(r => r.status === s))
  .map(s => `<span class="st-status ${s}">${mark(s)}${STATUS[s]}</span>`).join('') + '</p>';

// Ten blocks to a line. Half sets fill half a block, and sets beyond the plan get blocks of their own.
function blocks({planned, actual:{direct, total}}) {
  const n = Math.ceil(Math.max(planned.total, total));
  const part = (k, from, to, name) => {
    const start = Math.max(k, from), width = Math.min(k + 1, to) - start;
    return width > 0 ? `<rect class="${name}" x="${round(k % 10 * 14 + (start - k) * 11)}" y="${Math.floor(k / 10) * 14}" width="${round(width * 11)}" height="11" rx="2.5"/>` : '';
  };
  return `<svg class="st-blocks" viewBox="0 0 137 ${Math.max(1, Math.ceil(n / 10)) * 14 - 3}" aria-hidden="true">` + Array.from({length:n}, (_,k) =>
    `<rect class="st-empty" x="${k % 10 * 14 + .5}" y="${Math.floor(k / 10) * 14 + .5}" width="10" height="10" rx="2.5"/>` +
    part(k, 0, direct, 'st-direct') + part(k, direct, total, 'st-assist')).join('') + '</svg>';
}
const blocksView = (rows, STATUS) => `<p class="hint">One block is one set. Empty blocks are still to do.</p>
  <ul class="st-list">${rows.map(r => `<li class="st-row st-block-row" data-muscle="${r.region}"><strong>${r.region}</strong>${blocks(r)}
    <span>${count(r)}</span><b class="st-status ${r.status}">${mark(r.status, STATUS[r.status])}</b></li>`).join('')}</ul>${markKey(rows, STATUS)}`;

function ring({planned, actual:{direct, indirect, total}}) {
  const scale = Math.max(planned.total, total), size = n => scale ? round(n / scale * 100) : 0;
  const arc = (from, length, name) => length ? `<circle class="${name}" cx="33" cy="33" r="28" pathLength="100"
    stroke-dasharray="${length} ${round(100 - length)}" stroke-dashoffset="${-from}"/>` : '';
  return `<svg viewBox="0 0 66 66" aria-hidden="true"><circle cx="33" cy="33" r="28"/>${arc(0, size(direct), 'st-direct')}${arc(size(direct), size(indirect), 'st-assist')}</svg>`;
}
const ringsView = (rows, STATUS) => `<ul class="st-list st-rings">${rows.map(r => `<li data-muscle="${r.region}"><div>${ring(r)}<span>${count(r)}</span></div>
  <strong>${r.region}</strong><b class="st-status ${r.status}">${mark(r.status)}${STATUS[r.status]}</b></li>`).join('')}</ul>`;

const GROUPS = [['Push', ['Chest','Front Delts','Side Delts','Triceps']], ['Pull', ['Biceps','Lats','Rear Delts','Upper Back']],
  ['Legs and core', ['Calves','Core','Glutes','Hamstrings','Quads']]];
const TALL = 80;
function column({planned, actual:{direct, indirect, total}}, unit) {
  const box = (from, size, name) => size ? `<rect class="${name}" x="0" y="${round(TALL - (from + size) * unit)}" width="26" height="${round(size * unit)}"/>` : '';
  // A line marks the plan once the work goes past it.
  const goal = planned.total && total > planned.total ? `<path d="M0 ${round(TALL - planned.total * unit)}H26"/>` : '';
  return `<svg viewBox="0 0 26 ${TALL}" aria-hidden="true">${box(0, planned.total, 'st-track')}${box(0, direct, 'st-direct')}${box(direct, indirect, 'st-assist')}${goal}</svg>`;
}
function groupsView(rows, STATUS) {
  const unit = TALL / Math.max(8, ...rows.map(r => Math.max(r.planned.total, r.actual.total)));
  const past = rows.some(r => r.planned.total && r.actual.total > r.planned.total);
  return (past ? '<p class="hint">White line: your plan.</p>' : '') + GROUPS.map(([name, regions]) => {
    const list = regions.map(region => rows.find(r => r.region === region)), due = list.filter(r => r.planned.total);
    return `<section class="st-group"><div class="st-line"><h3>${name}</h3>${due.length ?
      `<span>${due.filter(r => r.status === 'covered').length} of ${due.length} covered</span>` : ''}</div>
      <ul class="st-list st-columns">${list.map(r => `<li data-muscle="${r.region}">${column(r, unit)}<strong>${r.region}</strong>
        <span><b class="st-status ${r.status}">${mark(r.status, STATUS[r.status])}</b> <span>${count(r)}</span></span></li>`).join('')}</ul></section>`;
  }).join('') + markKey(rows, STATUS);
}

const tableView = (rows, STATUS) => `<table class="st-table st-numbers"><thead><tr><th scope="col">Muscle</th><th scope="col">Direct</th><th scope="col">Other lifts</th>
  <th scope="col">Total</th><th scope="col">Goal</th><th scope="col">Done</th></tr></thead><tbody>${rows.map(r => `<tr data-muscle="${r.region}"><th scope="row">${r.region}</th>
    <td>${exact(r.actual.direct)}</td><td>${exact(r.actual.indirect)}</td><td><strong>${exact(r.actual.total)}</strong></td><td>${r.planned.total ? exact(r.planned.total) : '–'}</td>
    <td class="st-status ${r.status}">${mark(r.status, STATUS[r.status])}</td></tr>`).join('')}</tbody></table>${markKey(rows, STATUS)}`;

export const MUSCLE_VIEWS = {blocks:blocksView, rings:ringsView, groups:groupsView, table:tableView};
