import assert from 'node:assert/strict';
import test from 'node:test';
import { FOOD_KEY } from '../preview-v101/food-diary-core.js';
import { FEATURES, featureList, findFeature } from '../preview-v101/features.js';
import { foodCard } from '../preview-v101/home-view.js';

const helpers = {today:() => '2026-12-25', fmt:n => Number(n).toLocaleString('en-SG', {maximumFractionDigits:1})};
const entry = (n, extra) => ({id:'synthetic-' + n, date:'2026-12-25', name:'<b>x', occasion:'meal', servings:1, kcal:100, protein:10, carbs:null, fat:null, ...extra});
const card = entries => foodCard({getItem:key => key === FOOD_KEY ? JSON.stringify({version:1, entries}) : null}, helpers).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('food card totals today and never guesses blanks', () => {
  assert.match(card([]), /No Food Diary entries today/);
  assert.match(card([entry(1, {date:'2026-12-24'})]), /No Food Diary entries today/);
  assert.match(card([entry(1, {servings:2.5}), entry(2, {kcal:1000, protein:0.1})]), /1,250 calories 25\.1 g protein/);
  assert.match(card([entry(1), entry(2, {kcal:null})]), /At least 100 calories · 1 blank 20 g protein/);
  assert.match(card([entry(1, {kcal:null, protein:0})]), /Unknown calories · 1 blank 0 g protein/);
  assert.match(foodCard({getItem:() => '{broken'}, helpers), /could not be read[\s\S]*food-diary\.html/);
  assert.match(foodCard({getItem() { throw Error('blocked'); }}, helpers), /could not be read/);
});

test('every feature has one unique way in', () => {
  const items = FEATURES.flatMap(g => g.items), ids = items.filter(i => i.id).map(i => i.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const item of items) assert.ok(item.href ? !item.id : findFeature(item.id).page, item.label);
  assert.equal(findFeature(undefined), undefined);
  for (const item of items) assert.ok(featureList().includes(item.label));
});
