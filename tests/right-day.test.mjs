import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyState, saveMetrics } from '../preview-v101/core.js';
import { foodCard } from '../preview-v101/home-view.js';
import { bodyTrend } from '../preview-v101/muscle-stats.js';
import { untilNextLook } from '../preview-v101/new-day.js';
import { statsView } from '../preview-v101/stats-view.js';
import { trainView } from '../preview-v101/train-view.js';

const helpers = { today: () => '2026-12-29', nice: d => d, fmt: String, isPTReview: () => false, rangeSummary: () => '', shellHeading: () => '' };
const none = { getItem: () => null };
const weigh = (state, date, weight) => saveMetrics(state, date, { weight, waist: '', calories: '', protein: '', sleep: '', recovery: '' });
const records = [['2026-12-24', '75'], ['2026-12-26', '76'], ['2026-12-28', '81'], ['2026-12-29', '80']].reduce((s, [d, w]) => weigh(s, d, w), emptyState());
records.templates = [{ id: 't', name: 'Upper', day: 0, exercises: [{ name: 'Row', muscle: 'Back', sets: 1, min: 8, max: 12, rest: 90 }] }];
records.logs = [['2026-12-21', 15], ['2026-12-28', 20]].map(([date, kg]) => ({ id: date, date, templateId: 't', exerciseIndex: 0,
  exerciseName: 'Row', muscle: 'Back', set: 1, kg, reps: 10, rpe: 7, rest: 90, notes: '', tempo: '', technique: 'controlled' }));
const stats = (statsTab, selectedWeekStart) => statsView(records, { statsTab, selectedWeekStart, statsViews: {} }, helpers);

test('Body and Lifts show a chosen past week as it stood when it ended', () => {
  const body = stats('body', '2026-12-21'), lifts = stats('lifts', '2026-12-21');
  for (const html of [body, lifts]) assert.match(html, /As of 2026-12-27[\s\S]*data-action="week-current">Back to today/);
  assert.match(body, new RegExp(`${bodyTrend(records, 'weight', '2026-12-27', 2).now.average} kg[\\s\\S]*2 readings, 7 days to 2026-12-27`));
  assert.doesNotMatch(body, /last 7 days|78 kg/);
  assert.match(lifts, /15 kg × 10/);
  assert.doesNotMatch(lifts, /20 kg/);
  assert.match(stats('lifts', '2026-12-14'), /No saved lifts by then/);
});

test('the current or a later week shows today, without a label', () => {
  for (const week of [null, '2026-12-28', '2027-01-04']) for (const tab of ['body', 'lifts']) assert.doesNotMatch(stats(tab, week), /As of/, tab + week);
  assert.match(stats('body', null), /last 7 days/);
  assert.match(stats('lifts', '2026-12-28'), /20 kg/);
  assert.doesNotMatch(stats('overlap', '2026-12-21') + stats('muscles', '2026-12-21'), /As of/);
});

test('Daily opens the Food Diary on the day it shows', () => {
  assert.match(foodCard(none, helpers, '2026-12-28'), /href="\.\/food-diary\.html#2026-12-28"/);
  assert.match(foodCard(none, helpers, '2026-12-29'), /href="\.\/food-diary\.html"/);
  assert.doesNotMatch(foodCard(none, helpers), /food-diary\.html#/);
});

test('Train says when it stays on a started day', () => {
  const train = kept => trainView(emptyState(), { activeDate: '2026-12-28', day: 0, selected: '', kept }, helpers);
  assert.match(train(true), /It is now 2026-12-29\. Train stays on 2026-12-28[\s\S]*data-action="train-today">Switch to today/);
  assert.doesNotMatch(train(false), /train-today/);
});

test('the next look is just after midnight and never more than a minute away', () => {
  assert.equal(untilNextLook(new Date(2026, 11, 31, 10)), 60000);
  assert.equal(untilNextLook(new Date(2026, 11, 31, 23, 59, 50)), 10050);
  assert.equal(untilNextLook(new Date(2027, 0, 1)), 60000);
});
