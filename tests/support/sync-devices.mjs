// Two made-up devices and an in-memory server for the sync merge tests.
import assert from 'node:assert/strict';
import { emptyState, validateBackup } from '../../preview-v101/core.js';
import { compareExports } from '../../preview-v101/compare-exports.js';
import { markAccepted, mergeSync, newMemory, settleConflict, splitRecords } from '../../preview-v101/sync-merge.js';

// All records here are made up. The server is an in-memory stand-in for step S3.
const lift = (name, sets = 3) => ({ name, muscle: 'Chest', sets, min: 8, max: 12, rest: 90 });
export const workout = (id, name = `Synthetic ${id}`, sets = 3) => ({ id, name, day: 0, exercises: [lift('Press', sets), lift('Row', sets)] });
let made = 0;
export const set = (number, more = {}) => ({ id: `set-${made++}`, date: '2026-12-01', templateId: 'w1', exerciseIndex: 0, exerciseName: 'Press',
  muscle: 'Chest', set: number, kg: 20, reps: 10, rpe: 7, rest: 90, notes: '', tempo: '', ...more });
export const symptom = (severity, more = {}) => ({ id: `sym-${made++}`, date: '2026-12-01', timepoint: 'after', templateId: null, exerciseIndex: null,
  side: 'none', location: 'none', severity, tingling: false, numbness: false, functionChange: 'none', notes: '', ...more });
export const clearance = (id, more = {}) => ({ id, templateId: 'w1', exerciseIndex: 0, clearedDate: '2026-11-01', clearedBy: 'Synthetic', ...more });
export const start = more => ({ ...emptyState(), templates: [workout('w1')], ...more });

export class Server {
  records = new Map(); changes = 0;
  since(cursor) { return [...this.records.values()].filter(r => r.change > cursor).sort((a, b) => a.change - b.change); }
  push({ name, kind, value, expected }) {
    if ((this.records.get(name)?.version ?? 0) !== expected) return null;
    this.records.set(name, structuredClone({ name, kind, value, version: expected + 1, change: ++this.changes }));
    return expected + 1;
  }
}
export const device = state => ({ state: validateBackup(state), memory: newMemory(), cursor: 0, conflicts: [] });
// fail(step) may stop a sync at any point, as a closed app or lost connection would.
export function sync(d, server, { fail = () => false, confirmed, watch } = {}) {
  for (let round = 0; round < 6; round++) {
    const pulled = server.since(d.cursor), cursor = server.changes, before = JSON.stringify(d.state);
    const result = mergeSync(d.state, d.memory, pulled, { confirmed });
    assert.equal(JSON.stringify(d.state), before, 'the state passed in is never altered');
    if (result.stopped) return result;
    validateBackup(result.state);
    watch?.(d, pulled, result);
    d.state = result.state;
    if (fail('saved')) return result;
    Object.assign(d, { memory: result.memory, cursor, conflicts: result.conflicts });
    let refused = false;
    for (const item of result.push) {
      if (fail('before push')) return result;
      const version = server.push(item);
      if (fail('reply lost')) return result;
      if (version) d.memory = markAccepted(d.memory, [{ ...item, version }]); else refused = true;
    }
    if (!refused && !result.push.length) return result;
  }
  return assert.fail('sync did not settle');
}
export const pair = (more, after) => {
  const server = new Server(), phone = device(start(more)), pc = device(emptyState());
  sync(phone, server); sync(pc, server);
  after?.(phone, pc);
  return { server, phone, pc };
};
export const equal = (a, b) => {
  const report = compareExports(a.state, b.state);
  assert.deepEqual(report.rows.filter(r => r.status !== 'same'), []);
  assert.equal(report.identical, true);
  assert.deepEqual(a.state.assignments, b.state.assignments);
};

// Random edits, interruptions and choices. Each seed is its own history.
function play(seed) {
  const random = n => (seed = seed * 48271 % 2147483647) % n, pick = list => list[random(list.length)], server = new Server();
  const phone = device(start({ logs: [set(1), set(2)] })), pc = device(emptyState()), both = [phone, pc];
  let asked = 0;
  // Worked out here separately from the merge: whatever both sides changed must be asked about, and no unsent edit may vanish.
  const watch = (d, pulled, result) => {
    const plain = v => v == null ? null : JSON.stringify(Object.entries(v).filter(([k, x]) => x !== '' && x !== null &&
      (k !== 'id' || !('reps' in v || 'severity' in v || 'from' in v))).sort());
    const mine = splitRecords(d.state), after = splitRecords(result.state), got = new Map(pulled.map(p => [p.name, p]));
    for (const name of new Set([...mine.keys(), ...d.memory.synced.keys(), ...got.keys()])) {
      const [here, before, end] = [mine.get(name), d.memory.synced.get(name), after.get(name)].map(e => plain(e?.value));
      const there = plain((got.get(name) ?? d.memory.held.get(name) ?? d.memory.synced.get(name))?.value);
      if (here !== before && here !== there) assert.equal(end, here, `unsent edit kept: ${name}`);
      if (here !== before && there !== before && here !== there) {
        asked++;
        assert.ok(result.conflicts.some(c => c.name === name), `conflict asked: ${name}`);
      }
    }
  };
  const edit = d => {
    const s = structuredClone(d.state), w = pick(s.templates), i = random(2), n = 1 + random(w.exercises[i].sets), date = `2026-12-0${1 + random(3)}`;
    const at = s.logs.findIndex(l => l.date === date && l.templateId === w.id && l.exerciseIndex === i && l.set === n);
    const symptoms = s.symptomLogs ??= [], cleared = s.exerciseClearances ??= [], links = s.exerciseEquivalences ??= [];
    [() => { const next = set(n, { date, templateId: w.id, exerciseIndex: i, reps: 8 + random(3) });
      if (at < 0) s.logs.push(next); else s.logs[at] = { ...next, id: s.logs[at].id }; },
      () => { if (s.logs.length > 2) s.logs.splice(random(s.logs.length), 1); },
      () => { if (s.templates.length < 5) s.templates.push(workout(`w${made++}`)); },
      () => { if (w.exercises[i].sets < 6) w.exercises[i].sets++; },
      () => { s.assignments[random(7)] = random(3) ? w.id : null; },
      () => { (s.activeSets ??= {})[`${w.id}|${i}`] = 1 + random(2); },
      () => { (s.exerciseStepsKg ??= {})[`${w.id}|${i}`] = 1 + random(3); },
      () => { s.metrics = [...s.metrics.filter(m => m.date !== date), { date, weight: 80 + random(3) }]; },
      () => { if (!symptoms.some(x => x.date === date)) symptoms.push(symptom(random(4), { date })); },
      () => { const open = cleared.find(c => c.templateId === w.id && c.exerciseIndex === i && !c.revokedDate);
        if (open) open.revokedDate = '2026-12-03'; else cleared.push(clearance(`c${made++}`, { templateId: w.id, exerciseIndex: i })); },
      () => { const to = pick(s.templates); links.push({ id: `l${made++}`, from: { templateId: w.id, exerciseIndex: i },
        to: { templateId: to.id, exerciseIndex: random(2) }, approvedDate: '2026-11-01' }); },
      () => { s.progressionStepKg = pick([1, 2, 4]); }][random(12)]();
    try { d.state = validateBackup(s); } catch { /* The app would refuse this edit too. */ }
  };
  const settle = d => {
    for (const c of d.conflicts) {
      // An owner can pick either version. A version the rules refuse is not available, so the other one is kept.
      for (const value of random(2) ? [c.local, c.server] : [c.server, c.local]) {
        try { Object.assign(d, settleConflict(d.state, d.memory, c.name, value)); break; } catch { /* Try the other. */ }
      }
    }
    d.conflicts = [];
  };
  const agree = (d, options) => {
    const { stopped } = sync(d, server, options);
    if (stopped) sync(d, server, { ...options, confirmed: stopped.map(m => m.name) });
  };
  sync(phone, server); sync(pc, server);
  for (let step = 0; step < 40; step++) {
    const d = pick(both);
    if (random(3)) edit(d);
    else { agree(d, { watch, fail: () => random(12) === 0 }); if (random(2)) settle(d); }
  }
  for (let round = 0; ; round++) {
    assert.ok(round < 30, 'the devices never agree');
    for (const d of both) { agree(d, { watch }); settle(d); agree(d, { watch }); }
    if (both.every(d => !d.conflicts.length && !mergeSync(d.state, d.memory, server.since(d.cursor)).push?.length)) break;
  }
  for (const d of both) { const last = sync(d, server); assert.deepEqual([last.conflicts, last.push, last.waiting], [[], [], []]); }
  equal(phone, pc);
  return asked;
}
// The histories are split over files, because the test runner runs files side by side.
export function playMany(part, count = 500) {
  let asked = 0;
  for (let i = 0; i < count; i++) {
    const seed = part * 100000 + i * 7 + 1;
    try { asked += play(seed); } catch (error) { error.message = `seed ${seed}: ${error.message}`; throw error; }
  }
  assert.ok(asked > count / 5, `only ${asked} conflicts were tried`);
}
