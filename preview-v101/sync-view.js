// The sync section in Tools. Pure markup: everything from a record is escaped.
import { KINDS, compareExports } from './compare-exports.js';
import { emptyState } from './core.js';
import { esc } from './html.js';
import { withRecord } from './sync-merge.js';

const FIELDS = { kg: 'kg', reps: 'reps', rpe: 'effort', rest: 'rest seconds', exerciseName: 'exercise name' };
const LIMIT = 20;
const capital = text => text.charAt(0).toUpperCase() + text.slice(1);
const fieldName = field => capital(FIELDS[field] ?? field.replace(/([A-Z])/g, ' $1').toLowerCase());
const blank = value => value === undefined || value === null || value === '';
const words = value => blank(value) ? 'blank' : value === true ? 'yes' : value === false ? 'no' : typeof value === 'object' ? 'different'
  : String(value).replaceAll('_', ' ');
const exerciseWords = e => e ? `${e.name} · ${e.sets} sets · ${e.min}–${e.max} · ${e.rest}s rest` : 'none';
function exerciseLines(a = [], b = []) {
  return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => i).filter(i => JSON.stringify(a[i]) !== JSON.stringify(b[i])).map(i => {
    const [one, two] = [exerciseWords(a[i]), exerciseWords(b[i])];
    return [`Exercise ${i + 1}`, one, one === two ? `${two}, other details differ` : two];
  });
}

// What a record is called, and how its two versions differ. Uses the same rules as "Compare two backups".
// extra: workouts that are gone from this device but still needed for a name.
export function describe(state, { name, kind, local, server }, extra = []) {
  const known = new Set(state.templates.map(t => t.id)), templates = [...state.templates, ...extra.filter(t => !known.has(t.id))];
  const side = value => withRecord({ ...emptyState(), templates: kind === 'workout' ? [] : templates }, name, kind, value);
  let row = null;
  try { row = compareExports(side(local), side(server)).rows.find(r => r.kind === kind && r.status !== 'same'); } catch { /* Named by type only. */ }
  const label = !row ? KINDS[kind] : kind === 'set' ? `${row.label} · ${row.date}` : row.label;
  if (kind === 'schedule' && local && server) {
    const workout = ({ value }) => value === null ? 'Rest day' : templates.find(t => t.id === value)?.name ?? 'Unknown workout';
    return { label, lines: [['Workout', workout(local), workout(server)]] };
  }
  return { label, lines: (row?.diffs ?? []).flatMap(({ field, a, b }) => field === 'exercises' ? exerciseLines(a, b)
    : [[fieldName(field), words(a), words(b)]]) };
}

function conflictCard(state, conflict, index) {
  const { label, lines } = describe(state, conflict), { local, server, reason, kind } = conflict;
  const head = `<h3>${esc(label)}</h3>`;
  if (reason) return `<li>${head}<p>The other device’s version cannot be saved here yet: ${esc(reason)}</p>` +
    '<p class="hint">Correct the record on either device, then sync again. Until then this device keeps its own version.</p></li>';
  const rows = local === null || server === null ? ''
    : '<table><thead><tr><th>What</th><th>This device</th><th>Other device</th></tr></thead><tbody>' +
    lines.map(([field, a, b]) => `<tr><th scope="row">${esc(field)}</th><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join('') + '</tbody></table>';
  const removed = local === null ? '<p>Removed on this device, but changed on the other one.</p>'
    : server === null ? '<p>Changed on this device, but removed on the other one.</p>' : '';
  const button = (side, text) => `<button type="button" class="btn secondary" data-sync="${side}" data-index="${index}">${text}</button>`;
  return `<li>${head}<p class="hint">${esc(KINDS[kind])}</p>${removed}${rows}<div class="form-actions">` +
    button('mine', local === null ? 'Keep it removed' : 'Keep this device’s') +
    button('theirs', server === null ? 'Remove it here too' : 'Use the other one') + '</div></li>';
}
const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

function missingCard(state, missing) {
  const gone = missing.filter(m => m.kind === 'workout').map(m => m.value);
  const items = missing.slice(0, LIMIT).map(m => `<li>${esc(describe(state, { ...m, local: null, server: m.value }, gone).label)}</li>`).join('');
  return `<div class="notice danger" role="alert"><strong>Sync stopped: ${count(missing.length, 'record is', 'records are')} missing on this device.</strong> ` +
    'Nothing was removed from the other device.</div>' +
    `<ul class="sync-missing">${items}${missing.length > LIMIT ? `<li>and ${missing.length - LIMIT} more</li>` : ''}</ul>` +
    '<div class="form-actions"><button type="button" class="btn" data-sync="bring-back">Bring them back</button>' +
    '<button type="button" class="btn danger" data-sync="remove-all">Remove them from both devices</button></div>';
}
const loginForm = (button, busy) => '<form id="sync-login-form"><label><span class="form-label">Email</span>' +
  '<input class="field" type="email" name="email" required autocomplete="username"></label><label><span class="form-label">Password</span>' +
  '<input class="field" type="password" name="password" required autocomplete="current-password"></label>' +
  `<div class="form-actions"><button class="btn" type="submit" ${busy ? 'disabled' : ''}>${busy ? 'Connecting…' : button}</button></div></form>`;

export const syncTime = (iso, now = new Date()) => {
  const at = new Date(iso), time = at.toLocaleTimeString('en-SG', { hour: 'numeric', minute: '2-digit' });
  const day = at.toDateString() === now.toDateString() ? 'today' : at.toLocaleDateString('en-SG', { day: 'numeric', month: 'short' });
  return `${day}, ${time}`;
};

// info comes from sync-ui.js. null means no sync server is set, and nothing is shown.
export function syncPanel(state, info, when) {
  if (!info) return '';
  const { connected, busy, error, lastSync, conflicts, missing, problems } = info;
  const trouble = error ? `<p class="notice warn" role="alert">${esc(error.message)}</p>` : '';
  if (!connected) return '<p>Keep your workouts, check-ins and symptom entries the same on your phone and PC. Sync is off on this device.</p>' +
    '<p class="hint">Synced records, including notes and symptoms, are stored on your private server, and anyone with your login could read them. ' +
    `The Food Diary, reminders and display settings stay on this device. Download a full backup before you connect.</p>${trouble}${loginForm('Connect this device', busy)}`;
  const status = busy ? 'Syncing…' : lastSync ? `Last synced ${esc(when(lastSync))}` : 'The first sync has not finished.';
  const stuck = problems.length ? `<p class="notice warn">${count(problems.length, 'record')} could not be sent: ` +
    `${problems.slice(0, 3).map(p => esc(describe(state, { ...p, server: null }).label)).join(', ')}${problems.length > 3 ? ' and more' : ''}. ` +
    'It stays on this device. Remove unusual symbols from its notes, then sync again.</p>' : '';
  const choose = conflicts.length ? `<h3>${count(conflicts.length, 'record needs', 'records need')} your choice</h3>` +
    '<p class="hint">Both devices changed these. This device keeps its own version until you choose.</p>' +
    `<ul class="sync-conflicts">${conflicts.slice(0, LIMIT).map((c, i) => conflictCard(state, c, i)).join('')}</ul>` : '';
  return `<p role="status"><strong>${status}</strong></p>${trouble}${error?.code === 'signin' ? loginForm('Sign in again', busy) : ''}` +
    `${missing.length ? missingCard(state, missing) : ''}${choose}${stuck}<div class="form-actions">` +
    `<button type="button" class="btn" data-sync="now" ${busy ? 'disabled' : ''}>Sync now</button>` +
    '<button type="button" class="btn ghost" data-sync="disconnect">Disconnect this device</button></div>' +
    '<p class="hint">Sets are saved on this device first and sync when you are online. Sync is not a backup: a mistake syncs too.</p>';
}
