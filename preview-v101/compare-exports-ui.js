// Page for compare-exports.js. It reads the two chosen files and draws a report. It never touches saved records.
import { FILE_FORMAT, decryptBoth } from './encrypted-backup-core.js';
import { KINDS, compareExports, workoutPart } from './compare-exports.js';

const $ = id => document.getElementById(id);
const NAMES = { a: 'Phone', b: 'PC' }, LIMIT = 300;
const SECTIONS = [
  ['different', 'Different values', 'The same record, saved with different values.'],
  ['unclear', 'Needs a closer look', 'Several records could be the same one, so none were matched.'],
  ['otherId', 'Saved under another ID', 'These look like the same record, but each device has its own ID for it or its workout.'],
  ['onlyA', 'Only on the phone', ''],
  ['onlyB', 'Only on the PC', ''],
];
const FIELDS = { kg: 'kg', reps: 'reps', rpe: 'effort', rest: 'rest seconds', exerciseName: 'exercise name', value: 'value' };

function inform(message, error = false) {
  $('vault-status').textContent = message;
  $('vault-status').style.borderColor = error ? 'var(--look-low, #ef9b8d)' : 'var(--look-line, #75623f)';
}
function el(tag, text, ...children) {
  const node = document.createElement(tag);
  if (text) node.textContent = text; // Text only: a file can never add markup to this page.
  node.append(...children);
  return node;
}
const shown = value => value === undefined || value === null || value === '' ? 'blank'
  : typeof value === 'object' ? 'see the workout' : String(value);
const fieldName = field => FIELDS[field] ?? field.replace(/([A-Z])/g, ' $1').toLowerCase();
const explain = diff => typeof (diff.a ?? diff.b) === 'object' ? `${fieldName(diff.field)} differ`
  : `${fieldName(diff.field)}: phone ${shown(diff.a)}, PC ${shown(diff.b)}`;

async function readFile(side) {
  const file = $(`file-${side}`).files?.[0], secret = $(`pass-${side}`).value;
  if (!file) throw Error(`Choose the ${NAMES[side]} backup.`);
  try {
    if (file.size > 16_000_000) throw Error('The file is larger than 16 MB.');
    const text = await file.text();
    let doc;
    try { doc = JSON.parse(text); } catch { throw Error('The file is not readable JSON.'); }
    if (doc?.format === FILE_FORMAT) {
      if (!secret) throw Error('This file is encrypted. Enter its passphrase.');
      doc = (await decryptBoth(text, secret)).workout;
    }
    return { text, state: workoutPart(doc) };
  } catch (error) { throw Error(`${NAMES[side]} backup: ${error.message}`); }
}

function totalsTable(totals) {
  const head = el('tr', '', ...['Record', 'Phone', 'PC', 'Same', 'To check'].map(text => el('th', text)));
  const rows = Object.entries(totals).filter(([, t]) => t.a || t.b).map(([kind, t]) => el('tr', '',
    ...[KINDS[kind], t.a, t.b, t.same, t.different + t.otherId + t.unclear + t.onlyA + t.onlyB].map(text => el('td', String(text)))));
  const box = el('div', '', el('table', '', el('thead', '', head), el('tbody', '', ...rows)));
  box.className = 'table';
  return box;
}
function section(rows, [status, title, note]) {
  const mine = rows.filter(row => row.status === status);
  if (!mine.length) return null;
  const box = el('details', '', el('summary', `${title} (${mine.length})`));
  if (note) box.append(el('p', note));
  // One heading per workout session, or per type of record.
  const groups = new Map();
  for (const row of mine.slice(0, LIMIT)) {
    const names = row.sessionB && row.sessionB !== row.session ? `${row.session} / ${row.sessionB}` : row.session;
    const heading = row.kind === 'set' ? `${row.date} · ${names}` : KINDS[row.kind];
    if (!groups.has(heading)) groups.set(heading, el('ul'));
    const side = status === 'unclear' ? ` (${NAMES[row.side]})` : '';
    const detail = row.diffs.length ? ` · ${row.diffs.map(explain).join('; ')}` : status === 'otherId' ? ' · same values' : '';
    groups.get(heading).append(el('li', row.label + side + detail));
  }
  for (const [heading, items] of groups) box.append(el('h3', heading), items);
  if (mine.length > LIMIT) box.append(el('p', `Showing the first ${LIMIT} of ${mine.length}.`));
  box.open = status === 'different';
  return box;
}
function damage(result) {
  const items = ['a', 'b'].flatMap(side => [
    ...result[side].damaged.map(d => `${NAMES[side]}: ${KINDS[d.kind]}, ${d.where}. ${d.reason}`),
    ...(result[side].problem ? [`${NAMES[side]}: the records do not fit together. ${result[side].problem}`] : [])]);
  if (!items.length) return null;
  const box = el('details', '', el('summary', `Damaged records (${items.length})`),
    el('p', 'These were left out of the comparison, so the same record may appear below as being on one device only.'),
    el('ul', '', ...items.slice(0, LIMIT).map(text => el('li', text))));
  if (items.length > LIMIT) box.append(el('p', `Showing the first ${LIMIT} of ${items.length}.`));
  box.open = true;
  return box;
}

$('compare').addEventListener('click', async () => {
  $('compare').disabled = true;
  $('report').hidden = true;
  $('report').replaceChildren();
  inform('Comparing…');
  try {
    const a = await readFile('a'), b = await readFile('b');
    const result = compareExports(a.state, b.state);
    const left = result.rows.filter(row => row.status !== 'same').length;
    const bad = result.a.damaged.length + result.b.damaged.length;
    const verdict = a.text === b.text ? 'You chose two identical files.'
      : result.identical ? 'Every compared record matches.'
        : `${left} record${left === 1 ? '' : 's'} to check` + (bad ? `, and ${bad} damaged.` : '.');
    $('report').append(el('section', '', ...[el('h2', 'Result'), el('p', verdict), totalsTable(result.totals), damage(result),
      ...SECTIONS.map(part => section(result.rows, part))].filter(Boolean)));
    $('report').hidden = false;
    inform(`${verdict} Nothing was saved or changed.`);
    $('report').focus({ preventScroll: true });
  } catch (error) {
    inform(error.message || 'The files could not be compared.', true);
  } finally {
    $('pass-a').value = $('pass-b').value = '';
    $('compare').disabled = false;
  }
});
