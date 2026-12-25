import test from 'node:test';
import assert from 'node:assert/strict';
import { clearSetDraft, fillForm, formFields, readSetDraft, saveSetDraft, SET_DRAFT_KEY } from '../preview-v101/set-draft.js';

const HOUR = 3600000, NOW = Date.UTC(2026, 11, 25, 10);
const memory = () => { const map = new Map(); return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) }; };
const row = (exerciseIndex, set, date = '2026-12-25') => ({ id: `${date}${exerciseIndex}${set}`, date, templateId: 'a', exerciseIndex, set, kg: 20, reps: 10 });
const state = (logs = [row(0, 1)]) => ({ templates: [{ id: 'a', exercises: [{ name: 'Press', sets: 3 }, { name: 'Row', sets: 2 }] }], logs });
const place = { date: '2026-12-25', templateId: 'a', exerciseIndex: 0, focusMode: true, focusSet: 1 };
const fields = { kg1: '22.5', reps1: '', rir1: '2', notes: 'felt "good"' };
const saved = () => { const storage = memory(); saveSetDraft(storage, state(), place, fields, NOW); return storage; };

test('a draft returns exactly what was typed, in its own storage entry', () => {
  const storage = saved();
  assert.deepEqual([...storage.map.keys()], [SET_DRAFT_KEY]);
  const draft = readSetDraft(storage, state(), NOW + HOUR);
  assert.deepEqual(draft.fields, fields);
  assert.deepEqual({ ...place }, Object.fromEntries(Object.keys(place).map((key) => [key, draft[key]])));
  clearSetDraft(storage, storage.getItem(SET_DRAFT_KEY));
  assert.equal(readSetDraft(storage, state(), NOW), null);
});

test('a tab removes only the draft it wrote, never a newer one from another tab', () => {
  const storage = memory();
  const first = saveSetDraft(storage, state(), place, { kg1: '20' }, NOW);
  const second = saveSetDraft(storage, state(), place, { kg1: '30' }, NOW + 1);
  for (const own of [first, null, undefined]) clearSetDraft(storage, own);
  assert.equal(readSetDraft(storage, state(), NOW + 1).fields.kg1, '30');
  clearSetDraft(storage, second);
  assert.equal(storage.map.size, 0);
});

test('a draft older than six hours, or from a clock that moved back, is not used', () => {
  assert.ok(readSetDraft(saved(), state(), NOW + 6 * HOUR));
  assert.equal(readSetDraft(saved(), state(), NOW + 6 * HOUR + 1), null);
  assert.equal(readSetDraft(saved(), state(), NOW - 1), null);
});

test('a draft is dropped once its exercise or that day\'s saved sets change, but not for other changes', () => {
  assert.equal(readSetDraft(saved(), state([row(0, 1), row(0, 2)]), NOW), null, 'the set was saved');
  assert.equal(readSetDraft(saved(), state([]), NOW), null, 'the records were erased');
  assert.equal(readSetDraft(saved(), state([{ ...row(0, 1), kg: 25 }]), NOW), null, 'a saved set was edited');
  assert.ok(readSetDraft(saved(), state([row(0, 1), row(1, 1), row(0, 2, '2026-12-24')]), NOW));
  const renamed = state(); renamed.templates[0].exercises[0].name = 'Other';
  assert.equal(readSetDraft(saved(), renamed, NOW), null);
  assert.equal(readSetDraft(saved(), { templates: [], logs: [] }, NOW), null);
});

test('damaged drafts are ignored', () => {
  const good = JSON.parse(saved().map.get(SET_DRAFT_KEY));
  for (const bad of ['', '{', 'null', '[]', '"x"', ...[{ focusSet: 3 }, { focusSet: -1 }, { focusSet: '1' }, { focusMode: 1 }, { date: 'x' },
    { fields: null }, { at: 'x' }, { templateId: 'zz' }, { exerciseIndex: 9 }].map((change) => JSON.stringify({ ...good, ...change }))]) {
    const storage = memory(); storage.setItem(SET_DRAFT_KEY, bad);
    assert.equal(readSetDraft(storage, state(), NOW), null, bad);
  }
});

test('when storage is full, an older draft does not return in place of newer typing', () => {
  const storage = saved();
  storage.setItem = () => { throw Error('full'); };
  const own = storage.getItem(SET_DRAFT_KEY);
  assert.equal(saveSetDraft(storage, state(), place, { kg1: '30' }, NOW), null);
  clearSetDraft(storage, own);
  assert.equal(readSetDraft(storage, state(), NOW), null);
});

test('form values survive the round trip, including ticks, radios and blanks', () => {
  const form = (values) => { const list = [
    { name: 'kg0', type: 'number', value: '20' }, { name: 'done0', type: 'checkbox', checked: false }, { name: 'technique', type: 'select-one', value: '' },
    { name: 'rir0', type: 'radio', value: '2', checked: false }, { name: 'rir0', type: 'radio', value: '1', checked: true }, { name: '', type: 'text', value: 'x' }
  ].map((field, i) => ({ ...field, ...values?.[i] })); return { list, querySelectorAll: () => list }; };
  const typed = form([{ value: '' }, { checked: true }, { value: 'controlled' }, { checked: true }, { checked: false }]);
  const target = form();
  fillForm(target, JSON.parse(JSON.stringify(formFields(typed))));
  assert.deepEqual(target.list, typed.list);
  const none = form([{}, {}, {}, {}, { checked: false }]), fresh = form();
  fillForm(fresh, formFields(none));
  assert.equal(fresh.list[4].checked, false, 'no choice stays no choice');
  fillForm(fresh, { kg0: 5, done0: 'yes', __proto__: { technique: 'unstable' } });
  assert.equal(fresh.list[0].value, '20');
});
