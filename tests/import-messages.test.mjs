import test from 'node:test';
import assert from 'node:assert/strict';
import { addWorkouts, emptyState, readBackupText, validateBackup } from '../preview-v101/core.js';
import { blankCompletedCsv, previewCompletedCsv } from '../preview-v101/completed-workout-csv.js';
import { laterDatesNote } from '../preview-v101/batch-import.js';
import { readDiaryText } from '../preview-v101/food-diary-core.js';

const plan = (name, ...exercises) => addWorkouts(emptyState(), [{ day: 0, name, exercises: exercises.map((exercise) => ({ name: exercise, muscle: 'Back', sets: 1, min: 8, max: 12, rest: 90 })) }]).state;
// The app's own blank file with 20 kg x 10 filled in on every row.
const filled = (state, change = (text) => text) => change(blankCompletedCsv(state, '2026-12-28', state.templates[0].id)
  .replace(/\r\n$/, '').split('\r\n').map((line, i) => i ? line.replace(/^((?:"(?:[^"]|"")*",){4})"","",/, '$1"20","10",') : line).join('\r\n'));

test("the app's own blank workout CSV comes back whatever the names start with", () => {
  for (const name of ['Upper A', '-Deload', '+5 week', '=Sum', '@home', "'quoted", '"Quoted", day', 'Lång · naïve']) {
    for (const exercise of ['Row', '-45° raise', '+Weighted dip', '=x', '@x', "'x", 'a,b']) {
      const state = plan(name, exercise), out = previewCompletedCsv(state, filled(state));
      assert.deepEqual([out.add.length, out.add[0].workoutName, out.add[0].exerciseName], [1, name, exercise]);
    }
  }
});

test('the guard is only accepted where the app writes it, and still never guesses', () => {
  const state = plan('-Deload', '-45° raise');
  assert.match(blankCompletedCsv(state, '2026-12-28', state.templates[0].id), /"'-Deload","'-45° raise"/, 'spreadsheets still see text, not a formula');
  const ordinary = plan('Upper', 'Row');
  assert.throws(() => previewCompletedCsv(ordinary, "date,workout,exercise,set,kg,reps\n2026-12-28,'Upper,Row,1,20,10"), /not in your library/);
  assert.throws(() => previewCompletedCsv(state, "date,workout,exercise,set,kg,reps\n2026-12-28,-Deload,45° raise,1,20,10"), /not in this workout/);
  const both = plan('Upper', '-x', "'-x");
  assert.throws(() => previewCompletedCsv(both, "date,workout,exercise,set,kg,reps\n2026-12-28,Upper,'-x,1,20,10"), /ambiguous/);
  assert.deepEqual(previewCompletedCsv(both, filled(both)).add.map((row) => row.exerciseName), ['-x', "'-x"], 'its own file has the exercise number');
});

test('dates after today are named before an import', () => {
  const rows = (...dates) => dates.map((date) => ({ date }));
  assert.equal(laterDatesNote(rows('2026-12-29', '2026-12-30'), '2026-12-30'), '');
  assert.equal(laterDatesNote([], '2026-12-30'), '');
  assert.equal(laterDatesNote(rows('2027-01-01', '2026-12-30', '2027-01-01'), '2026-12-30'), '1 date is after today: 2027-01-01. Check it before you import.');
  assert.equal(laterDatesNote(rows('2027-01-05', '2027-01-04', '2027-01-03', '2027-01-02', '2027-01-01'), '2026-12-30'),
    '5 dates are after today: 2027-01-01, 2027-01-02, 2027-01-03 and 2 more. Check them before you import.');
});

const records = () => ({ ...plan('Upper', 'Row'), logs: [{ id: 'l', date: '2026-12-21', templateId: '', exerciseIndex: 0, exerciseName: 'Row', muscle: 'Back', set: 1, kg: 20, reps: 10, rpe: 7, rest: 90 }],
  metrics: [{ date: '2026-12-21', weight: 80.5, calories: null, protein: null, sleep: 7, recovery: 4 }] });
const make = (change = () => {}) => { const s = records(); s.logs[0].templateId = s.templates[0].id; change(s); return s; };
const read = (change) => readBackupText(JSON.stringify(make(change)));

test('a damaged backup says what is wrong in plain words', () => {
  const plain = (run, pattern) => assert.throws(run, (error) => pattern.test(error.message) && !/JSON|undefined|null|properties|position/.test(error.message), pattern);
  for (const text of ['', '  ', '{oops', JSON.stringify(make()).slice(0, 300)]) plain(() => readBackupText(text), /empty, damaged or not a FitnessPilot backup\. Nothing was restored/);
  for (const bad of [null, 7, 'x', []]) {
    plain(() => read((s) => { s.logs.push(bad); }), /unreadable set \(number 2\)/);
    plain(() => read((s) => { s.metrics[0] = bad; }), /unreadable check-in \(number 1\)/);
    plain(() => read((s) => { s.templates.push(bad); }), /unreadable workout \(number 2\)/);
    plain(() => read((s) => { s.templates[0].exercises.push(bad); }), /unreadable exercise \(number 2\)/);
  }
  for (const text of ['', '{oops', '[]', '{"version":1,"entries":[null]}']) plain(() => readDiaryText(text), /Food Diary|food entry/);
  assert.equal(readDiaryText('{"version":1,"entries":[]}').entries.length, 0);
});

test('numbers written as text become numbers, and nothing else is guessed', () => {
  const clean = make();
  const text = read((s) => {
    Object.assign(s, { templates: structuredClone(clean.templates), logs: structuredClone(clean.logs), assignments: { 0: clean.templates[0].id } });
    Object.assign(s.logs[0], { kg: '20', reps: '10', rpe: '7', rest: '90', set: '1', exerciseIndex: '0' });
    Object.assign(s.metrics[0], { weight: '80.5', sleep: '7', recovery: '4' });
    Object.assign(s.templates[0].exercises[0], { sets: '1', min: '8', max: '12', rest: '90' });
    s.templates[0].day = '0';
    s.reminder = { hour: '18', minute: '30', lead: '0' };
  });
  assert.deepEqual(text, { ...clean, assignments: { 0: clean.templates[0].id } });
  assert.equal(read((s) => { s.logs[0].notes = '7'; }).logs[0].notes, '7', 'text stays text');
  const own = make();
  assert.equal(JSON.stringify(readBackupText(JSON.stringify(own))), JSON.stringify(own), 'an ordinary backup is not changed at all');
  for (const kg of [null, '', ' ', '20 kg', '0x14', '2e1', true, [20]]) assert.throws(() => read((s) => { s.logs[0].kg = kg; }), Error, String(kg));
  for (const weight of ['', ' ', '0x50', true, [80]]) assert.throws(() => read((s) => { s.metrics[0].weight = weight; }), Error, String(weight));
  assert.throws(() => read((s) => { s.templates[0].exercises[0].sets = 2; s.logs.push({ ...s.logs[0], id: 'm', set: '1' }); }), /duplicate sets/);
  assert.throws(() => read((s) => { s.logs[0].kg = '900'; }), /between 0 and 500/);
});

test('records already in the app open exactly as before', () => {
  const odd = make((s) => { s.logs[0].kg = null; s.metrics[0].weight = '80'; });
  assert.deepEqual(validateBackup(odd), odd);
});
