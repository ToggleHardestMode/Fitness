import test from 'node:test';
import assert from 'node:assert/strict';
import { addWorkouts, emptyState, parseWorkouts, validateBackup, RECOVERY_UL_CSV, STARTER_CSV, UNIFIED_UL_CSV } from '../preview-v101/core.js';
import { addTaper } from '../preview-v101/v-taper.js';
import { v103Templates } from '../preview-v101/v103-data.js';
import { V101_CSV, V101_VERSION } from '../preview-v101/v101-data.js';
import { V102_CSV, V102_VERSION } from '../preview-v101/v102-data.js';
import { generateOneSetCoverage } from '../preview-v101/return-coverage.js';
import { createExerciseVersion } from '../preview-v101/template-version.js';
import { ARCHIVE_KEY, archivedIds, isOlderPlan, listedWorkouts, moveWorkouts, readArchive } from '../preview-v101/plan-archive.js';

const none = {show:[], hide:[]};
const memory = () => { const store = new Map(); return {store, getItem:k => store.get(k) ?? null, setItem:(k,v) => store.set(k,v)}; };
let n = 0;
const build = () => addWorkouts(addTaper(emptyState(), () => 'v' + n++).state, v103Templates(), false, () => 'o' + n++).state;

test('only the older plans are archived by default, however they were added', () => {
  const older = [...v103Templates(), ...parseWorkouts(V102_CSV).map(t => ({...t, sourceVersion:V102_VERSION})),
    ...parseWorkouts(V101_CSV).map(t => ({...t, sourceVersion:V101_VERSION})),
    ...[V101_CSV, V102_CSV, RECOVERY_UL_CSV, UNIFIED_UL_CSV].flatMap(csv => parseWorkouts(csv))];
  for (const t of older) assert.ok(isOlderPlan(t), t.name);
  for (const t of generateOneSetCoverage(v103Templates()).workouts) assert.ok(isOlderPlan(t), t.name);
  for (const csv of [RECOVERY_UL_CSV, UNIFIED_UL_CSV, V101_CSV]) for (const t of generateOneSetCoverage(parseWorkouts(csv)).workouts) assert.ok(isOlderPlan(t), t.name);
  assert.ok(!isOlderPlan({name:'My day · Return 1 set', sourceVersion:'Return 1 set of Unversioned'}));
  for (const t of addTaper(emptyState()).state.templates) assert.ok(!isOlderPlan(t), t.name);
  for (const t of generateOneSetCoverage(addTaper(emptyState()).state.templates).workouts) assert.ok(!isOlderPlan(t), t.name);
  for (const t of parseWorkouts(STARTER_CSV)) assert.ok(!isOlderPlan({...t, name:'My ' + t.name}), t.name);
  assert.ok(!isOlderPlan({name:'V10.3 Home — Upper A · Custom 1', sourceVersion:'Custom'}), 'the owner’s edited copy');
});

test('scheduled, open and used workouts stay listed; records are never touched', () => {
  const s = build(), old = s.templates.filter(isOlderPlan);
  assert.equal(archivedIds(s, none).size, 4);
  s.assignments[3] = old[0].id;
  s.logs = [{id:'a', date:'2026-10-22', templateId:old[1].id, exerciseIndex:0, set:1, kg:20, reps:10, rpe:8, rest:90}];
  s.symptomLogs = [{date:'2026-10-23', templateId:old[2].id}];
  const before = structuredClone(s), hidden = archivedIds(s, {show:[], hide:[old[0].id]});
  assert.deepEqual([...hidden], old.slice(1).map(t => t.id), 'a scheduled workout cannot be archived');
  const extra = (date, selected) => listedWorkouts(s, hidden, date, selected).filter(t => hidden.has(t.id)).map(t => t.id);
  assert.deepEqual(extra('2026-10-30', ''), []);
  assert.deepEqual(extra('2026-10-22', ''), [old[1].id]);
  assert.deepEqual(extra('2026-10-23', ''), [old[2].id]);
  assert.deepEqual(extra('2026-10-30', old[3].id), [old[3].id]);
  assert.deepEqual(s, before);
});

test('choices are saved apart from records, win over the default and survive bad data', () => {
  const s = build(), storage = memory(), before = JSON.stringify(s), old = s.templates.find(isOlderPlan), mine = s.templates[0];
  assert.deepEqual(readArchive(storage), none);
  moveWorkouts(storage, s, [old.id], false);
  moveWorkouts(storage, s, [mine.id], true);
  let ids = archivedIds(s, readArchive(storage));
  assert.ok(!ids.has(old.id) && ids.has(mine.id));
  moveWorkouts(storage, s, [old.id], true);
  moveWorkouts(storage, s, [mine.id, 'gone'], false);
  assert.deepEqual(readArchive(storage), {show:[mine.id], hide:[old.id]});
  assert.deepEqual([...storage.store.keys()], [ARCHIVE_KEY]);
  assert.equal(JSON.stringify(s), before);
  for (const bad of ['', '{', 'null', '[]', '7', '{"show":3,"hide":[4,null]}']) {
    storage.store.set(ARCHIVE_KEY, bad);
    assert.deepEqual(readArchive(storage), none, bad);
  }
  assert.throws(() => moveWorkouts({getItem:() => null, setItem() { throw Error('full'); }}, s, [old.id], true), /Nothing changed/);
  assert.doesNotThrow(() => validateBackup(structuredClone(s)));
});

test('an edited copy of an older workout stays in the lists', () => {
  const s = build(), old = s.templates.find(isOlderPlan), e = old.exercises[0];
  const out = createExerciseVersion(s, old.id, 0, {...e, rest:e.rest + 5});
  assert.ok(!archivedIds(out.state, none).has(out.template.id));
});

test('starter workouts, percentage copies and record holders are older; the owner’s own workouts are not', () => {
  const starter = parseWorkouts(STARTER_CSV), copy = (t, exercises = t.exercises) =>
    ({...t, exercises, name:t.name + ' · Return 25%', sourceVersion:'Return 25% of Unversioned'});
  for (const t of starter) {
    assert.ok(isOlderPlan(t), t.name);
    assert.ok(isOlderPlan(copy(t, t.exercises.slice(1))), 'a copy can leave exercises out');
    const own = {...t, exercises:[...t.exercises, {...t.exercises[0], name:'My lift'}]};
    assert.ok(!isOlderPlan(own) && !isOlderPlan(copy(own)), 'same name, own exercises');
    assert.ok(!isOlderPlan({...t, exercises:t.exercises.slice(1)}), 'an edited starter');
  }
  assert.ok(isOlderPlan({name:'Archive · Upper A', sourceVersion:'History only', exercises:[]}));
  assert.ok(isOlderPlan({name:'V10.1 Home — Upper A · Return 50%', sourceVersion:'Return 50% of V10.1 Home', exercises:[]}));
  for (const source of ['V10.4 V-taper', 'Custom', 'Unversioned'])
    assert.ok(!isOlderPlan({name:'My day · Return 25%', sourceVersion:'Return 25% of ' + source, exercises:[{name:'Row'}]}), source);
});
