import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { emptyState, validateBackup, validateImport } from '../preview-v101/core.js';
import { FOOD_LIMIT, emptyOnlyRestore, saveEntry, validateDiary, EMPTY_DIARY } from '../preview-v101/food-diary-core.js';
import { applyDailyFoodCsv, previewDailyFoodCsv } from '../preview-v101/food-diary-csv.js';
import { previewFoodBatch } from '../preview-v101/batch-import.js';
import { formDraftKey, formDrafts } from '../preview-v101/form-draft.js';
import { trainView } from '../preview-v101/train-view.js';

const memory = (full = false) => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => { if (full) throw Error('QuotaExceededError'); map.set(k, String(v)); }, removeItem: (k) => map.delete(k), map };
};
const HOUR = 3600000, NOW = 1e12, entry = { date: '2026-12-28', fields: ['x'] };

test('an unsaved entry comes back for six hours and then goes away', () => {
  const store = memory();
  formDrafts('symptom', [store]).keep(entry, NOW);
  assert.deepEqual(formDrafts('symptom', [store]).read(NOW + 6 * HOUR), entry);
  assert.equal(formDrafts('checkin', [store]).read(NOW), null, 'each form has its own');
  assert.equal(formDrafts('symptom', [store]).read(NOW + 6 * HOUR + 1), null);
  assert.equal(store.map.size, 0, 'an old one is removed');
});

test('saving or giving up removes the entry, but never one from another window', () => {
  const tabA = memory(), tabB = memory(), shared = memory();
  const a = formDrafts('food', [tabA, shared]), b = formDrafts('food', [tabB, shared]);
  a.keep(entry, NOW);
  b.keep({ ...entry, fields: ['b'] }, NOW + 1);
  a.keep(null);
  assert.equal(tabA.map.size, 0);
  assert.deepEqual(formDrafts('food', [memory(), shared]).read(NOW + 2), { ...entry, fields: ['b'] });
  b.keep(null);
  assert.equal(shared.map.size, 0);
  const again = memory();
  formDrafts('food', [again]).keep(entry, NOW);
  const reopened = formDrafts('food', [again]);
  reopened.read(NOW);
  reopened.keep(null);
  assert.equal(again.map.size, 0, 'a restored one can be given up');
});

test('damaged, future or blocked storage is ignored', () => {
  for (const text of ['{', 'null', '{"data":null,"at":1}', JSON.stringify({ data: { date: 'soon' }, at: NOW }), JSON.stringify({ data: { date: '2026-99-99' }, at: NOW }), JSON.stringify({ data: { date: '2026-02-31' }, at: NOW }), JSON.stringify({ data: entry, at: NOW + 5 })]) {
    const store = memory();
    store.map.set(formDraftKey('food'), text);
    assert.equal(formDrafts('food', [store]).read(NOW), null, text);
  }
  assert.doesNotThrow(() => formDrafts('food', [memory(true)]).keep(entry, NOW));
  const broken = { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); }, removeItem() { throw Error('blocked'); } };
  assert.equal(formDrafts('food', [broken]).read(), null);
  assert.doesNotThrow(() => { const d = formDrafts('food', [broken]); d.keep(entry); d.keep(null); });
});

test('a backup with an empty weight is refused, but records in the app still open', () => {
  const state = { ...emptyState(), templates: [{ id: 't', day: 0, name: 'Upper', exercises: [{ name: 'Row', muscle: 'Back', sets: 3, min: 8, max: 12, rest: 90 }] }] };
  const log = (more) => ({ ...state, logs: [{ id: 'l', date: '2026-12-21', templateId: 't', exerciseIndex: 0, exerciseName: 'Row', muscle: 'Back', set: 2, kg: 20, reps: 10, ...more }] });
  assert.deepEqual(validateImport(log()), validateBackup(log()));
  assert.ok(validateImport(log({ kg: 0 })), 'zero is a real weight');
  for (const kg of [null]) {
    assert.throws(() => validateImport(log({ kg })), /without a valid weight: 2026-12-21, set 2\. Nothing was restored/);
  }
  assert.ok(validateBackup(log({ kg: null })));
  assert.deepEqual(validateImport(log({ kg: '20', reps: '10' })), validateBackup(log()), 'a number written as text is read as that number');
});

const foods = (count, name = 'x') => Array.from({ length: count }, (_, i) => ({ id: `synthetic-${i}`, date: '2026-01-01', name, occasion: 'meal', servings: 1.25, kcal: 1234.5, protein: 123.4, carbs: 123.4, fat: 123.4 }));

test('the Food Diary holds 6,000 foods everywhere, and its largest backup can be restored', () => {
  const doc = { version: 1, entries: foods(FOOD_LIMIT - 1, 'x'.repeat(80)) }, extra = { ...foods(1)[0], id: 'synthetic-extra' };
  assert.equal(FOOD_LIMIT, 6000);
  const full = saveEntry(doc, extra);
  assert.throws(() => saveEntry(full, { ...extra, id: 'synthetic-over' }), /full/);
  assert.ok(saveEntry(full, { ...extra, name: 'Corrected' }), 'a full diary can still be corrected');
  assert.throws(() => validateDiary({ version: 1, entries: foods(FOOD_LIMIT + 1) }), /6,000/);
  assert.equal(emptyOnlyRestore(EMPTY_DIARY(), full).entries.length, FOOD_LIMIT);
  assert.ok(JSON.stringify(full, null, 2).length < 4000000);
  const csv = 'date,name,occasion,servings,kcal,protein,carbs,fat\n2026-12-28,Rice,meal,1,200,4,40,1';
  assert.equal(applyDailyFoodCsv(doc, previewDailyFoodCsv(doc, csv), { apply: true, confirmed: true }).diary.entries.length, FOOD_LIMIT);
  assert.equal(previewFoodBatch(doc, [{ name: 'a.csv', text: csv }]).add.length, 1);
  assert.throws(() => previewFoodBatch(full, [{ name: 'a.csv', text: csv }]), /6,000/);
  assert.throws(() => applyDailyFoodCsv(full, previewDailyFoodCsv(full, csv), { apply: true, confirmed: true }), /6,000/);
});

test('Train says when the workout is for a day that has not come', () => {
  const helpers = { today: () => '2026-12-30', nice: (d) => d, fmt: String };
  const train = (activeDate) => trainView(emptyState(), { activeDate, day: 3, selected: '' }, helpers);
  assert.match(train('2026-12-31'), /id="train-later"[^>]*>This is Thursday 2026-12-31, not today\.[\s\S]*data-action="train-today"/);
  for (const day of ['2026-12-30', '2026-12-29']) assert.doesNotMatch(train(day), /train-later/);
});

test('the drafts work offline', () => {
  assert.match(readFileSync(new URL('../preview-v101/sw.js', import.meta.url), 'utf8'), /'\.\/form-draft\.js'/);
});
