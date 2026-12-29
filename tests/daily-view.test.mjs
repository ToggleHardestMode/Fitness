import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyState, saveMetrics } from '../preview-v101/core.js';
import { dailyView } from '../preview-v101/daily-view.js';
import { FOOD_KEY } from '../preview-v101/food-diary-core.js';
import { foodCard } from '../preview-v101/home-view.js';
import { trainView } from '../preview-v101/train-view.js';

const TODAY = '2026-12-29';
const helpers = { today: () => TODAY, nice: d => d, fmt: n => String(n), isPTReview: () => false, rangeSummary: () => '' };
const food = entries => ({ getItem: key => key === FOOD_KEY ? JSON.stringify({ version: 1, entries }) : null });
const view = (state, dailyDate = null, storage = food([])) => dailyView(state, { dailyDate }, helpers, storage);
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const values = html => Object.fromEntries([...html.matchAll(/name="(\w+)" value="([^"]*)"/g)].map(m => [m[1], m[2]]));
const blank = { weight: '', waist: '', calories: '', protein: '', sleep: '', recovery: '' };
const recorded = saveMetrics(emptyState(), '2026-12-27', { ...blank, weight: '71.25', recovery: '2' });

test('Daily shows one day, today unless another day was chosen, and offers no future day', () => {
  assert.match(view(recorded), /data-date="2026-12-29"[\s\S]*data-drawn="2026-12-29"/);
  assert.deepEqual(values(view(recorded)), blank, 'another day’s values never fill today');
  assert.deepEqual(values(view(recorded, '2026-12-27')), { ...blank, weight: '71.25', recovery: '2' });
  assert.match(view(recorded), /id="daily-date"[^>]*value="2026-12-29" max="2026-12-29"/);
  assert.ok(!view(recorded).includes('>Today</button>'));
  assert.match(view(recorded, '2026-12-27'), /data-value="2026-12-29">Today<\/button>/);
});

test('the last seven days end today and never fill a blank', () => {
  const html = view(recorded, '2026-12-20'), days = [...html.matchAll(/class="dl-day"[^>]*data-value="([\d-]+)"/g)].map(m => m[1]);
  assert.deepEqual(days, ['2026-12-29', '2026-12-28', '2026-12-27', '2026-12-26', '2026-12-25', '2026-12-24', '2026-12-23']);
  assert.match(text(html), /Sunday · 2026-12-27 Weight 71\.25 kg Waist – Calories – Protein – Sleep – Recovery 2 of 5/);
  assert.equal(text(html).match(/Nothing recorded/g).length, 6);
  const zero = saveMetrics(emptyState(), TODAY, { ...blank, calories: '0' });
  assert.match(text(view(zero)), /Weight – Waist – Calories 0 Protein –/, 'a recorded zero is not a blank');
});

test('food on Daily belongs to the day shown, stays separate, and a damaged diary never hides the check-in', () => {
  const entry = { id: 'synthetic-1', date: '2026-12-27', name: 'Synthetic', occasion: 'meal', servings: 2, kcal: 300, protein: null, carbs: null, fat: null };
  assert.match(text(view(recorded, '2026-12-27', food([entry]))), /Food on 2026-12-27 600 calories Unknown protein · 1 blank/);
  assert.equal(values(view(recorded, '2026-12-27', food([entry]))).calories, '');
  assert.match(text(view(recorded, null, food([entry]))), /Food today No Food Diary entries today/);
  const broken = view(recorded, null, { getItem: () => '{broken' });
  assert.match(broken, /could not be read/);
  assert.match(broken, /id="metrics-form"/);
  assert.match(foodCard(food([entry]), helpers), /Food today[\s\S]*nutrition-cheatsheet\.html/, 'Home keeps its links');
});

test('Train shows the recovery its targets use and opens Daily on that workout date', () => {
  const train = date => trainView(recorded, { workout: null, activeDate: date, selected: '', day: 0 }, helpers);
  assert.ok(!train('2026-12-27').includes('metrics-form'));
  assert.match(text(train('2026-12-27')), /Recovery on 2026-12-27 2 of 5/);
  assert.match(train('2026-12-27'), /data-action="open-checkin" data-field="recovery" data-date="2026-12-27"/);
  assert.match(text(train(TODAY)), /Recovery on 2026-12-29 Not recorded/);
});
