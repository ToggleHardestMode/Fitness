import test from 'node:test';
import assert from 'node:assert/strict';
import { QUICK_RPE, stepReps, chooseRpe, rpeFromRir, effortSummary } from '../preview-v101/focus-quick-entry.js';

test('repetition shortcuts adjust editable values by exactly one', () => {
  assert.equal(stepReps('10', 1), '11');
  assert.equal(stepReps('11', -1), '10');
  assert.equal(stepReps('1', 1), '2');
  assert.equal(stepReps('99', 1), '100');
  assert.deepEqual(QUICK_RPE, [6, 7, 8, 9]);
});

test('blank, invalid and out-of-bounds repetitions cannot be auto-filled', () => {
  for (const value of ['', '0', '101', '8.5', 'abc', '-2', 'NaN', 'Infinity']) {
    assert.throws(() => stepReps(value, 1));
  }
  assert.throws(() => stepReps('100', 1), /between 1 and 100/);
  assert.throws(() => stepReps('1', -1), /between 1 and 100/);
  assert.throws(() => stepReps('10', 2), /\+1 or -1/);
});

test('RPE quick choices allow only named presets; no automatic saving', () => {
  assert.equal(chooseRpe('6'), '6');
  assert.equal(chooseRpe(7), '7');
  assert.equal(chooseRpe('8'), '8');
  assert.equal(chooseRpe('9'), '9');
  for (const invalid of [0, 5, 10, '7.5', '', 'abc', null]) {
    assert.throws(() => chooseRpe(invalid));
  }
});

test('shortcuts do not require or mutate a log state object', () => {
  const old = Object.freeze({ logs: Object.freeze([{ id: 'test', reps: 8, rpe: 7 }]) });
  assert.equal(stepReps('8', 1), '9');
  assert.equal(chooseRpe(8), '8');
  assert.deepEqual(old.logs, [{ id: 'test', reps: 8, rpe: 7 }]);
});

test('clean reps left set only the effort value and unsure clears it', () => {
  assert.deepEqual(['0', '1', '2', '3', '4+', 'unsure'].map(rpeFromRir), ['10', '9', '8', '7', '6', '']);
  for (const invalid of ['', null, '1.5', '5', '-1']) assert.throws(() => rpeFromRir(invalid));
});

test('effort summaries preserve precise scores and distinguish missing effort from easy sets', () => {
  assert.equal(effortSummary(7.5), 'RPE 7.5');
  assert.equal(effortSummary('6'), 'Easy · RPE 6');
  assert.equal(effortSummary(10), 'Max · RPE 10');
  assert.match(effortSummary('', true), /Unrated/);
  assert.match(effortSummary(null), /optional/);
});

test('the quick save button names the values it will record', async () => {
  const { controlledSaveLabel } = await import('../preview-v101/focus-quick-entry.js');
  assert.equal(controlledSaveLabel('24', '9'), 'Save 24 kg × 9 · controlled form');
  assert.equal(controlledSaveLabel(0, 30, true), 'Save 0 kg × 30 s per side · controlled form');
  assert.equal(controlledSaveLabel('24', ''), 'Save · controlled form');
  assert.equal(controlledSaveLabel(undefined, undefined), 'Save · controlled form');
});
