// Ways to look at the same Stats numbers. Drawing only: counting stays in muscle-stats.js and nothing here changes a record.

export const VIEWS_KEY = 'fitnesspilot.preview.v101.ui.stats-views.v1';
// The first view is the original design, and the one shown until another is chosen.
export const STATS_VIEWS = {
  muscles:[['bars','Bars','One bar for each muscle'], ['blocks','Set blocks','One block for every set'], ['rings','Rings','One ring for each muscle'],
    ['groups','Push, pull, legs','Upright bars in three groups'], ['body','Body map','Front and back, coloured by status'],
    ['ducks','Duck race','Each duck walks to its flag'], ['table','Numbers only','A plain table']]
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

// Each muscle's place on the figure: centre (from the middle of the body), radii and tilt. Paths and boxes sit on the middle line.
const BODY = {
  Front:{'Side Delts':[40,58,6,11,-14], 'Front Delts':[26,55,7,9,0], Chest:[12,72,12,10,0], Biceps:[40,82,6,13,-8],
    Core:'<rect x="54" y="88" width="22" height="42" rx="8"/>', Quads:[14,172,9,28,0]},
  Back:{'Upper Back':'<path d="M49 48H81L74 78H56Z"/>', 'Rear Delts':[34,54,9,8,0], Lats:[16,98,9,17,14], Triceps:[40,82,6,13,-8],
    Glutes:[13,142,12,11,0], Hamstrings:[14,180,9,22,0], Calves:[13,225,7,18,0]}
};
const LIMBS = [1, -1].map(side => `<g transform="translate(${65 * (1 - side)} 0) scale(${side} 1)">
  <rect x="93" y="48" width="18" height="54" rx="9" transform="rotate(-8 102 50)"/><rect x="101" y="95" width="14" height="50" rx="7" transform="rotate(-8 108 97)"/>
  <rect x="67" y="132" width="25" height="76" rx="12"/><rect x="69" y="198" width="19" height="68" rx="9"/></g>`).join('');
const OUTLINE = `<g class="st-figure"><circle cx="65" cy="20" r="15"/><rect x="58" y="32" width="14" height="14"/>
  <path d="M36 46Q65 38 94 46Q99 80 86 112L90 142H40L44 112Q31 80 36 46Z"/>${LIMBS}</g>`;
// look(region) gives a class for the colour and words for people who can't see it.
function bodyMap(look) {
  const place = shape => typeof shape === 'string' ? shape : [-1, 1].map(side => {
    const [x, y, rx, ry, tilt] = shape, cx = 65 + side * x;
    return `<ellipse cx="${cx}" cy="${y}" rx="${rx}" ry="${ry}" transform="rotate(${side * tilt} ${cx} ${y})"/>`;
  }).join('');
  return '<div class="st-body">' + Object.entries(BODY).map(([side, parts]) => {
    const words = Object.keys(parts).map(region => region + ' ' + look(region)[1].toLowerCase()).join(', ');
    return `<figure><svg viewBox="0 0 130 272" role="img" aria-label="${side} of the body: ${words}">${OUTLINE}${Object.entries(parts).map(([region, shape]) =>
      `<g class="st-part ${look(region)[0]}" data-part="${region}">${place(shape)}</g>`).join('')}</svg><figcaption>${side}</figcaption></figure>`;
  }).join('') + '</div>';
}
const bodyView = (rows, STATUS) => bodyMap(region => {
  const {status} = rows.find(r => r.region === region);
  return [status, STATUS[status]];
}) + `<ul class="st-list st-pairs">${rows.map(r => `<li data-muscle="${r.region}"><b class="st-status ${r.status}">${mark(r.status, STATUS[r.status])}</b>
  <strong>${r.region}</strong><span>${count(r)}</span></li>`).join('')}</ul>${markKey(rows, STATUS)}`;

// The duck stands at the sets done, and the flag a beak's length past the plan, so a duck past its flag did more than planned.
const LANE = 120;
function lane({planned, actual:{direct, indirect, total}}) {
  const scale = Math.max(planned.total, total), at = n => scale ? round(n / scale * LANE) : 0;
  const line = (from, size, name) => size ? `<rect class="${name}" x="${round(11 + at(from))}" y="25" width="${at(size)}" height="4"/>` : '';
  const flag = planned.total ? `<path class="st-flag" transform="translate(${round(20 + at(planned.total))} 0)" d="M0 27V5L10 9L0 13"/>` : '';
  return `<svg class="st-lane" viewBox="0 0 152 30" aria-hidden="true"><rect class="st-track" x="11" y="25" width="${LANE + 9}" height="4"/>
    ${line(0, direct, 'st-direct')}${line(direct, indirect, 'st-assist')}${flag}<svg class="st-duck" x="${at(total)}" y="0" width="21" height="25" viewBox="0 0 21 25">
    <image href="./duck/bigIdle.png" width="44" height="25"/></svg></svg>`;
}
const ducksView = (rows, STATUS) => `<p class="hint">Each duck walks to its flag, which marks your plan.</p>
  <ul class="st-list">${rows.map(r => `<li class="st-row st-block-row" data-muscle="${r.region}"><strong>${r.region}</strong>${lane(r)}
    <span>${count(r)}</span><b class="st-status ${r.status}">${mark(r.status, STATUS[r.status])}</b></li>`).join('')}</ul>${markKey(rows, STATUS)}`;

export const MUSCLE_VIEWS = {blocks:blocksView, rings:ringsView, groups:groupsView, body:bodyView, ducks:ducksView, table:tableView};
