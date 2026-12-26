// Merge rules for the optional sync. Pure functions: no storage, no network, no screen, and not loaded by the app yet.
// Decision: docs/decisions/2026-12-26-optional-two-way-sync.md, step S2.
//
// Three copies of each record are compared: this device, the last synced copy, and the server.
// An entry is { kind, value, version }. value null means the record was removed. version 0 means the server never had it.
import { validateBackup } from './core.js';
import { stable } from './compare-exports.js';

const byLift = value => [value.templateId, value.exerciseIndex];
const liftKey = key => [key.slice(0, key.lastIndexOf('|')), Number(key.slice(key.lastIndexOf('|') + 1))];
// Where each kind lives in the saved state, what makes two of them the same record, and which workouts it needs.
// Workouts come first, because the others refer to them.
const LISTS = {
  workout: { field: 'templates', key: t => [t.id], uses: () => [] },
  set: { field: 'logs', key: l => [l.date, ...byLift(l), l.set], uses: l => [l.templateId], ownId: true },
  checkin: { field: 'metrics', key: m => [m.date], uses: () => [] },
  symptom: { field: 'symptomLogs', key: s => [s.date, s.timepoint, ...byLift(s)],
    uses: s => s.templateId ? [s.templateId] : [], ownId: true },
  clearance: { field: 'exerciseClearances', key: c => [c.id], uses: c => [c.templateId] },
  link: { field: 'exerciseEquivalences', key: e => byLift(e.from), uses: e => [e.from.templateId, e.to.templateId], ownId: true },
};
const MAPS = {
  schedule: { field: 'assignments', keep: true, uses: (key, value) => value ? [value] : [] },
  active: { field: 'activeSets', uses: key => [liftKey(key)[0]] },
  step: { field: 'exerciseStepsKg', uses: key => [liftKey(key)[0]] },
};
const SETTINGS = ['strengthJourneyStartDate', 'progressionStepKg'];
const ORDER = [...Object.keys(LISTS), ...Object.keys(MAPS), 'setting'];
const NONE = { value: null, version: 0 };

const nameOf = (kind, value) => JSON.stringify([kind, ...(LISTS[kind] ? LISTS[kind].key(value) : [value.key])]);
const workoutName = id => JSON.stringify(['workout', id]);
const uses = (kind, value) => LISTS[kind]?.uses(value) ?? MAPS[kind]?.uses(value.key, value.value) ?? [];
// Each device gives a set, symptom entry or link its own random ID, so that ID alone is not a difference.
const content = (kind, value) => {
  if (value === null) return null;
  if (!LISTS[kind]?.ownId) return stable(value);
  const { id, ...rest } = value;
  return stable(rest);
};
const same = (kind, a, b) => content(kind, a) === content(kind, b);

export const newMemory = () => ({ synced: new Map(), held: new Map() });

// Every synced record of a saved state, by name. Reminders and anything outside the workout store stay local.
export function splitRecords(state) {
  const records = new Map(), add = (kind, value) => records.set(nameOf(kind, value), { kind, value });
  for (const [kind, { field }] of Object.entries(LISTS)) for (const value of state[field] ?? []) add(kind, value);
  for (const [kind, { field }] of Object.entries(MAPS))
    for (const [key, value] of Object.entries(state[field] ?? {})) add(kind, { key, value });
  for (const key of SETTINGS) if (state[key] !== undefined) add('setting', { key, value: state[key] });
  return records;
}

// The state with some records replaced, added or (null) removed. Untouched records keep their place.
function applyRecords(state, changes) {
  const next = { ...state }, lists = new Map();
  for (const [name, { kind, value }] of changes) {
    if (LISTS[kind]) {
      const { field, key } = LISTS[kind];
      if (!lists.has(kind))
        lists.set(kind, { field, rows: new Map((state[field] ?? []).map(v => [JSON.stringify([kind, ...key(v)]), v])) });
      const { rows } = lists.get(kind);
      if (value === null) rows.delete(name); else rows.set(name, value);
      continue;
    }
    const key = JSON.parse(name)[1];
    if (kind === 'setting') {
      if (value === null) delete next[key]; else next[key] = value.value;
      continue;
    }
    const { field, keep } = MAPS[kind], map = { ...next[field] };
    if (value === null) delete map[key]; else map[key] = value.value;
    if (keep || Object.keys(map).length) next[field] = map; else delete next[field];
  }
  for (const { field, rows } of lists.values()) if (rows.size || state[field]) next[field] = [...rows.values()];
  return next;
}

// One record put into a state, or taken out with null. For showing it on screen; nothing is checked.
export const withRecord = (state, name, kind, value) => applyRecords(state, [[name, { kind, value }]]);

// Received records go in together. If the result breaks a rule, only the records that cause it are left out.
function receive(state, entries) {
  const refused = new Map();
  const attempt = (from, part) => {
    if (!part.length) return from;
    try { return validateBackup(applyRecords(from, part)); } catch (error) {
      if (part.length === 1) { refused.set(part[0][0], error.message); return from; }
      const half = part.length >> 1;
      return attempt(attempt(from, part.slice(0, half)), part.slice(half));
    }
  };
  // Changes to records already here go before new ones: a clearance is revoked before its successor arrives.
  const known = splitRecords(state);
  const rank = ([name, { kind }]) => ORDER.indexOf(kind) * 2 + (known.has(name) ? 0 : 1);
  const removals = entries.filter(([, e]) => e.value === null).sort((a, b) => rank(b) - rank(a));
  const others = entries.filter(([, e]) => e.value !== null).sort((a, b) => rank(a) - rank(b));
  return { state: attempt(state, [...others, ...removals]), refused };
}

function checkPulled(item, known) {
  const { name, kind, value, version } = item ?? {};
  let fits = false;
  try {
    const [named, key] = JSON.parse(name);
    fits = ORDER.includes(kind) && named === kind && (value === null || nameOf(kind, value) === name) &&
      (kind !== 'setting' || SETTINGS.includes(key)) &&
      (!!LISTS[kind] || (typeof key === 'string' && name === JSON.stringify([kind, key]) && (value === null || value.value !== undefined)));
  } catch { /* Not readable. */ }
  if (!fits || !Number.isInteger(version) || version < 1) throw Error('A record from the server cannot be read. Nothing was changed.');
  if (version < known.version || (version === known.version && !same(kind, value, known.value)))
    throw Error('The server has older records than this device already received. Nothing was changed.');
}

// One merge. Save the returned state first, then the memory, then push. Nothing passed in is altered.
// pulled: records changed on the server since the last merge, as { name, kind, value, version }.
// confirmed: names of missing records the owner agreed to remove everywhere.
export function mergeSync(state, memory, pulled = [], { confirmed = [] } = {}) {
  validateBackup(state);
  const local = splitRecords(state), synced = new Map(memory.synced), latest = new Map(memory.held), held = new Map();
  const server = name => latest.get(name) ?? synced.get(name) ?? NONE;
  for (const item of pulled) {
    checkPulled(item, server(item?.name));
    latest.set(item.name, { kind: item.kind, value: item.value, version: item.version });
  }

  // A damaged or reset store must not empty the other device.
  const missing = [...synced].filter(([name, e]) => e.value !== null && !local.has(name) && server(name).value !== null &&
    !memory.held.has(name)).map(([name, { kind, value }]) => ({ name, kind, value }));
  const noSets = missing.some(m => m.kind === 'set') && ![...local.values()].some(r => r.kind === 'set');
  if ((missing.length > 3 || noSets || missing.some(m => m.kind === 'workout')) && !missing.every(m => confirmed.includes(m.name)))
    return { stopped: missing };

  const incoming = [], conflicts = [], changed = [];
  const hold = (name, kind, entry, reason = null) => {
    held.set(name, entry);
    conflicts.push({ name, kind, original: synced.get(name)?.value ?? null, local: local.get(name)?.value ?? null,
      server: entry.value, reason });
  };
  for (const name of new Set([...local.keys(), ...synced.keys(), ...latest.keys()])) {
    const here = local.get(name)?.value ?? null, before = synced.get(name)?.value ?? null, there = server(name);
    const kind = local.get(name)?.kind ?? there.kind;
    if (same(kind, here, there.value)) {
      if (here?.id !== there.value?.id) incoming.push([name, there]);
      else if (there.version) synced.set(name, there);
    } else if (same(kind, here, before)) incoming.push([name, there]);
    else if (same(kind, there.value, before)) {
      if (there.version) synced.set(name, there);
      changed.push({ name, kind, value: here, expected: there.version });
    } else hold(name, kind, there);
  }
  const result = receive(state, incoming);
  for (const [name, entry] of incoming) {
    if (result.refused.has(name)) hold(name, entry.kind, entry, result.refused.get(name));
    else synced.set(name, entry);
  }

  // A record waits until the server has the same version of every workout it needs. A workout is removed last.
  const now = splitRecords(result.state);
  const settled = id => {
    const name = workoutName(id), entry = synced.get(name);
    return !held.has(name) && !!entry?.value && same('workout', now.get(name)?.value ?? null, entry.value);
  };
  const removing = changed.some(c => c.value === null && c.kind !== 'workout');
  const ready = c => c.value === null ? c.kind !== 'workout' || !removing : uses(c.kind, c.value).every(settled);
  return { state: result.state, memory: { synced, held }, conflicts, push: changed.filter(ready), waiting: changed.filter(c => !ready(c)),
    received: incoming.length - result.refused.size };
}

// The server took these pushed records and gave each a version. Refused ones need no call: pull and merge again.
export function markAccepted(memory, accepted) {
  const synced = new Map(memory.synced);
  for (const { name, kind, value, version } of accepted) synced.set(name, { kind, value, version });
  return { ...memory, synced };
}

// The owner settled a conflict. value is this device's, the server's or a corrected record, or null to remove it.
// If it differs from the server, the next merge sends it.
export function settleConflict(state, memory, name, value) {
  const entry = memory.held.get(name);
  if (!entry) throw Error('That conflict is already settled.');
  if (value !== null && nameOf(entry.kind, value) !== name) throw Error('The chosen values belong to another record.');
  const next = validateBackup(applyRecords(state, [[name, { kind: entry.kind, value }]]));
  const held = new Map(memory.held);
  held.delete(name);
  return { state: next, memory: { synced: new Map(memory.synced).set(name, entry), held } };
}
