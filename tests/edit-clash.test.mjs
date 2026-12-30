import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyState } from '../preview-v101/core.js';
import { mergeEdit } from '../preview-v101/edit-clash.js';
import { SET_DRAFT_KEY, readSetDraft, saveSetDraft } from '../preview-v101/set-draft.js';

const merge = (started, typed, saved) => { const { values, clashes } = mergeEdit({ a: started }, { a: typed }, { a: saved }); return [values.a, clashes.length]; };

test('only a box changed in both places, to different values, is a clash', () => {
  assert.deepEqual(merge('3', '5', '3'), ['5', 0], 'only here');
  assert.deepEqual(merge('3', '3', '1'), ['1', 0], 'only elsewhere');
  assert.deepEqual(merge('3', '5', '1'), ['5', 1], 'both');
  assert.deepEqual(merge('3', '5', '5'), ['5', 0], 'the same change twice');
  assert.deepEqual(merge('3', '5.0', '5'), ['5.0', 0], 'the same number written differently');
  assert.deepEqual(merge('', '5', '1'), ['5', 1], 'recorded for the first time in both');
  assert.deepEqual(merge('3', '', '1'), ['', 1], 'cleared here');
  assert.deepEqual(merge('3', '5', ''), ['5', 1], 'removed elsewhere');
  assert.deepEqual(merge('0', '', '0'), ['', 0], 'blank is not zero');
  assert.deepEqual(mergeEdit({ a: '1', b: '2' }, { a: '9', b: '2' }, { a: '1', b: '8' }), { values: { a: '9', b: '8' }, clashes: [] });
});

test('a stored draft keeps what it started from, and older drafts still open', () => {
  const kept = new Map(), storage = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, v); } }, now = Date.now();
  const state = { ...emptyState(), templates: [{ id: 't', name: 'Upper', day: 0, exercises: [{ name: 'Row', muscle: 'Back', sets: 2, min: 8, max: 12, rest: 90 }] }] };
  const place = { date: '2026-12-28', templateId: 't', exerciseIndex: 0, focusMode: true, focusSet: 0 };
  saveSetDraft(storage, state, place, { kg0: '12' }, now, { kg0: '' });
  assert.deepEqual(readSetDraft(storage, state, now).started, { kg0: '' });
  saveSetDraft(storage, state, place, { kg0: '12' }, now);
  assert.equal(Object.hasOwn(JSON.parse(kept.get(SET_DRAFT_KEY)), 'started'), false);
  assert.deepEqual(readSetDraft(storage, state, now).fields, { kg0: '12' });
});
