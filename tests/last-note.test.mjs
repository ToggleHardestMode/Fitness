import assert from 'node:assert/strict';
import test from 'node:test';
import { lastSessionNote } from '../preview-v101/train-view.js';

const log = (date, set, notes, exerciseName = 'Press') => ({ date, set, notes, exerciseName });

test('only the latest earlier session is shown, in set order and without repeats', () => {
  assert.deepEqual(lastSessionNote([log('2026-12-14', 1, 'old'), log('2026-12-21', 2, 'left shoulder tight'),
    log('2026-12-21', 1, ' easy '), log('2026-12-21', 3, 'easy')], 'Press'), { date: '2026-12-21', notes: ['easy', 'left shoulder tight'] });
});

test('nothing is shown when the latest session has no note, or the slot held another exercise', () => {
  assert.equal(lastSessionNote([], 'Press'), null);
  assert.equal(lastSessionNote([log('2026-12-14', 1, 'old'), log('2026-12-21', 1, ''), log('2026-12-21', 2, undefined)], 'Press'), null);
  assert.equal(lastSessionNote([log('2026-12-21', 1, 'grip slipped', 'Row')], 'Press'), null);
});

test('a restored set without a stored exercise name still shows its note', () => {
  assert.deepEqual(lastSessionNote([{ date: '2026-12-21', set: 1, notes: 'steady' }], 'Press'), { date: '2026-12-21', notes: ['steady'] });
});
