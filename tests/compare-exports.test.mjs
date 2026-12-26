import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { emptyState, validateBackup } from '../preview-v101/core.js';
import { KINDS, STATUSES, compareExports, readRecords, workoutPart } from '../preview-v101/compare-exports.js';

// All records here are made up.
const press = { name: 'Synthetic Press', muscle: 'Chest', sets: 3, min: 8, max: 12, rest: 90 };
const row = { name: 'Synthetic Row', muscle: 'Back', sets: 3, min: 8, max: 12, rest: 90 };
const workout = (id, name = 'Synthetic Upper', exercises = [press, row]) => ({ id, name, day: 0, exercises });
const set = (id, templateId, number, more = {}) => ({ id, date: '2026-12-01', templateId, exerciseIndex: 0,
  exerciseName: 'Synthetic Press', muscle: 'Chest', set: number, kg: 20, reps: 10, rpe: 7, rest: 90, notes: '', tempo: '', ...more });
const symptom = (id, templateId, severity) => ({ id, date: '2026-12-01', timepoint: 'after', templateId, exerciseIndex: null, side: 'none',
  location: 'none', severity, tingling: false, numbness: false, functionChange: 'none', notes: '' });
const state = more => ({ ...emptyState(), templates: [workout('w1')], ...more });
const only = (result, kind) => result.rows.filter(r => r.kind === kind).map(r => r.status);

test('a set saved the same on both devices matches, even with its own ID on each', () => {
  const result = compareExports(state({ logs: [set('phone', 'w1', 1)] }), state({ logs: [set('pc', 'w1', 1)] }));
  assert.deepEqual(only(result, 'set'), ['same']);
  assert.equal(result.identical, true);
});

test('empty and absent optional fields are not differences, but unknown effort is not a number', () => {
  const { notes, tempo, exerciseName, muscle, ...short } = set('pc', 'w1', 1);
  assert.deepEqual(only(compareExports(state({ logs: [set('phone', 'w1', 1)] }), state({ logs: [short] })), 'set'), ['same']);
  const blank = compareExports(state({ logs: [set('phone', 'w1', 1)] }), state({ logs: [set('pc', 'w1', 1, { rpe: null })] }));
  assert.deepEqual(blank.rows.find(r => r.kind === 'set').diffs, [{ field: 'rpe', a: 7, b: null }]);
});

test('one set with two values is reported once, with both values', () => {
  const result = compareExports(state({ logs: [set('phone', 'w1', 2, { reps: 11 })] }), state({ logs: [set('pc', 'w1', 2)] }));
  const sets = result.rows.filter(r => r.kind === 'set');
  assert.equal(sets.length, 1);
  assert.equal(sets[0].status, 'different');
  assert.deepEqual(sets[0].diffs, [{ field: 'reps', a: 11, b: 10 }]);
});

test('the same workout under another ID is matched with everything that points to it', () => {
  const side = id => state({ templates: [workout(id)], assignments: { 0: id }, logs: [set(`${id}-set`, id, 1)],
    activeSets: { [`${id}|0`]: 2 }, exerciseStepsKg: { [`${id}|0`]: 1.25 }, symptomLogs: [symptom(`${id}-s`, id, 0)],
    exerciseClearances: [{ id: `${id}-c`, templateId: id, exerciseIndex: 0, clearedDate: '2026-11-01', clearedBy: 'Synthetic clinician' }],
    exerciseEquivalences: [{ id: `${id}-l`, from: { templateId: id, exerciseIndex: 0 }, to: { templateId: id, exerciseIndex: 1 },
      approvedDate: '2026-11-01' }] });
  const result = compareExports(validateBackup(side('w1')), validateBackup(side('w2')));
  for (const kind of ['workout', 'schedule', 'set', 'active', 'step', 'symptom', 'clearance', 'link'])
    assert.deepEqual(result.rows.filter(r => r.kind === kind).map(r => [r.status, r.diffs]), [['otherId', []]], kind);
  assert.equal(result.identical, false);
});

test('the same exercise in a different workout is paired and its differing values are shown', () => {
  const other = state({ templates: [workout('w2', 'Synthetic Push', [row, press])],
    logs: [set('pc', 'w2', 1, { exerciseIndex: 1, kg: 22 })] });
  const result = compareExports(state({ logs: [set('phone', 'w1', 1)] }), other);
  const found = result.rows.find(r => r.kind === 'set');
  assert.equal(found.status, 'otherId');
  assert.deepEqual(found.diffs, [{ field: 'kg', a: 20, b: 22 }]);
  assert.deepEqual(only(result, 'workout').sort(), ['onlyA', 'onlyB']);
});

test('one clearance ID that clears different exercises on each device is a difference', () => {
  const side = (templateId, exerciseIndex) => validateBackup(state({ templates: [workout('w1'), workout('w2', 'Synthetic Push')],
    exerciseClearances: [{ id: 'c', templateId, exerciseIndex, clearedDate: '2026-11-01', clearedBy: 'Synthetic clinician' }] }));
  const other = compareExports(side('w1', 0), side('w2', 0));
  assert.equal(other.identical, false);
  assert.deepEqual(other.rows.find(r => r.kind === 'clearance').diffs, [{ field: 'workout', a: 'Synthetic Upper', b: 'Synthetic Push' }]);
  assert.deepEqual(only(compareExports(side('w1', 0), side('w1', 1)), 'clearance'), ['different']);
  assert.deepEqual(only(compareExports(side('w1', 0), side('w1', 0)), 'clearance'), ['same']);
});

test('two possible matches are never guessed', () => {
  const twice = state({ templates: [workout('w2', 'Synthetic Push', [press]), workout('w3', 'Synthetic Pull', [press])],
    logs: [set('b1', 'w2', 1), set('b2', 'w3', 1)] });
  assert.deepEqual(only(compareExports(state({ logs: [set('phone', 'w1', 1)] }), twice), 'set'), ['unclear', 'unclear', 'unclear']);
});

test('a differing symptom entry is reported, and one missing from a device is not filled in', () => {
  const phone = state({ symptomLogs: [symptom('a', 'w1', 0), { ...symptom('b', null, 4), date: '2026-12-02' }] });
  const result = compareExports(phone, state({ symptomLogs: [symptom('c', 'w1', 5)] }));
  assert.deepEqual(result.rows.filter(r => r.kind === 'symptom').map(r => [r.status, r.diffs]),
    [['onlyA', []], ['different', [{ field: 'severity', a: 0, b: 5 }]]]);
});

test('damaged records are named and the rest are still compared', () => {
  const broken = state({ logs: [set('ok', 'w1', 1), set('bad', 'w1', 2, { reps: 0 }), null, set('lost', 'gone', 1),
    set('again', 'w1', 1), set('extra', 'w1', 9)], metrics: [{ date: '2026-13-40' }], symptomLogs: 'broken' });
  const result = compareExports(broken, state({ logs: [set('pc', 'w1', 1)] }));
  assert.deepEqual(only(result, 'set'), ['same']);
  assert.deepEqual(result.a.damaged.map(d => d.kind), ['set', 'set', 'set', 'set', 'set', 'checkin', 'symptom']);
  assert.match(result.a.damaged[3].reason, /more than once/);
  assert.equal(result.identical, false);
});

test('records that are fine alone but not together are reported', () => {
  const link = (id, from, to) => ({ id, from: { templateId: 'w1', exerciseIndex: from }, to: { templateId: 'w1', exerciseIndex: to },
    approvedDate: '2026-11-01' });
  const loop = readRecords(state({ exerciseEquivalences: [link('l1', 0, 1), link('l2', 1, 0)] }));
  assert.equal(loop.damaged.length, 0);
  assert.match(loop.problem, /cycle/);
});

test('every readable record appears in the report exactly once and the inputs stay untouched', () => {
  let seed = 7;
  const random = n => (seed = seed * 48271 % 2147483647) % n;
  for (let round = 0; round < 200; round++) {
    const side = name => {
      const ids = ['w1', `${name}-own`], used = new Set(), logs = [];
      for (let i = 0; i < 12; i++) {
        const id = ids[random(2)], day = 1 + random(3), index = random(2), number = 1 + random(3);
        const key = [id, day, index, number].join();
        if (used.has(key)) continue;
        used.add(key);
        logs.push(set(`${name}${i}`, id, number, { date: `2026-12-0${day}`, exerciseIndex: index, reps: 8 + random(3),
          exerciseName: [press, row][index].name }));
      }
      return validateBackup(state({ templates: ids.map(id => workout(id)), logs,
        metrics: [{ date: `2026-12-0${1 + random(3)}`, weight: 80 }] }));
    };
    const a = side('phone'), b = side('pc'), before = JSON.stringify([a, b]), result = compareExports(a, b);
    assert.equal(JSON.stringify([a, b]), before);
    for (const [kind, t] of Object.entries(result.totals)) {
      const both = t.same + t.different + t.otherId, mine = result.rows.filter(r => r.kind === kind);
      const unclear = side => mine.filter(r => r.status === 'unclear' && r.side === side).length;
      assert.equal(both + t.onlyA + unclear('a'), t.a, kind);
      assert.equal(both + t.onlyB + unclear('b'), t.b, kind);
    }
    const back = compareExports(b, a); // Swapping the files changes only the side.
    for (const [status, mirror] of STATUSES.map(s => [s, { onlyA: 'onlyB', onlyB: 'onlyA' }[s] ?? s]))
      assert.equal(result.rows.filter(r => r.status === status).length, back.rows.filter(r => r.status === mirror).length);
  }
});

test('plain and rescue files are read, and other files are refused', () => {
  const plain = state({});
  assert.equal(workoutPart(plain), plain);
  assert.deepEqual(workoutPart({ format: 'fitnesspilot-raw-v1', workout: JSON.stringify(plain), food: null }), plain);
  assert.throws(() => workoutPart({ format: 'fitnesspilot-raw-v1', workout: null }), /no workout records/);
  assert.throws(() => workoutPart({ format: 'fitnesspilot-raw-v1', workout: '{' }), /damaged/);
  for (const other of [null, [], {}, { version: 1, entries: [] }, { ...plain, version: 2 }])
    assert.throws(() => workoutPart(other), /not a FitnessPilot/);
});

test('the report covers every record type in the sync decision', () => {
  assert.equal(Object.keys(KINDS).length, 10);
  const known = new Set(['version', 'reminder', 'templates', 'logs', 'assignments', 'activeSets', 'exerciseStepsKg', 'metrics',
    'symptomLogs', 'exerciseClearances', 'exerciseEquivalences', 'strengthJourneyStartDate', 'progressionStepKg']);
  // A new saved field must be added to the comparison, or listed here as local only.
  const core = readFileSync(new URL('../preview-v101/core.js', import.meta.url), 'utf8');
  const checked = core.slice(core.indexOf('export function validateBackup'), core.indexOf('function icsDate'));
  for (const [, field] of checked.matchAll(/\bvalue\.(\w+)/g)) assert.ok(known.has(field), field);
});

test('the page cannot write or connect, and works offline', () => {
  const read = name => readFileSync(new URL('../preview-v101/' + name, import.meta.url), 'utf8');
  const policy = read('compare-exports.html').match(/Content-Security-Policy" content="([^"]+)"/)[1];
  assert.match(policy, /default-src 'none'/);
  assert.match(policy, /connect-src 'none'/);
  for (const file of ['compare-exports.js', 'compare-exports-ui.js'])
    assert.doesNotMatch(read(file),
      /localStorage|sessionStorage|indexedDB|setItem|fetch\(|XMLHttpRequest|sendBeacon|innerHTML|restoreBoth/, file);
  for (const file of ['compare-exports.html', 'compare-exports.css', 'compare-exports.js', 'compare-exports-ui.js'])
    assert.ok(read('sw.js').includes(`'./${file}'`), file);
  assert.match(read('tools-view.js'), /href="\.\/compare-exports\.html"/);
});
