import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyState } from '../preview-v101/core.js';
import { dailyView } from '../preview-v101/daily-view.js';
import { readViews, saveView, VIEWS_KEY } from '../preview-v101/stats-charts.js';

const TODAY = '2026-12-30';
const store = (value = null) => ({ value, getItem: () => value, setItem(key, next) { assert.equal(key, VIEWS_KEY); value = next; this.value = next; } });
const helpers = { today: () => TODAY, nice: d => d, fmt: String };
const checkin = (date, recovery) => ({ date, weight: null, waist: null, calories: null, protein: null, sleep: null, recovery });
const daily = (metrics, dailyDate = null) => dailyView({ ...emptyState(), metrics }, { dailyDate }, helpers, { getItem: () => null });

test('choosing a layout keeps the look another window saved meanwhile', () => {
  const storage = store(JSON.stringify({ app: 'classic' })), here = readViews(storage);
  saveView(storage, readViews(storage), 'app', 'calm');
  const next = saveView(storage, here, 'week', 'chart');
  assert.deepEqual([next.app, next.week], ['calm', 'chart']);
  assert.deepEqual(readViews(storage), next);
});

test('a damaged saved choice falls back to what this window shows', () => {
  for (const bad of ['{bad', 'null', '[]', '{"app":"gone"}'])
    assert.deepEqual(saveView(store(bad), { ...readViews(store()), app: 'classic' }, 'week', 'line'), { ...readViews(store()), app: 'classic', week: 'line' });
});

test('a check-in saved for a later day is listed and can be opened, without that day\'s food', () => {
  const metrics = [checkin('2027-01-02', 4), checkin('2026-12-31', 5), checkin(TODAY, 3)], html = daily(metrics);
  const later = html.match(/id="daily-later"[\s\S]*?<\/section>/)[0];
  assert.deepEqual([...later.matchAll(/data-value="([^"]+)"/g)].map(m => m[1]), ['2026-12-31', '2027-01-02']);
  assert.doesNotMatch(html, /daily-later-note/);
  const open = daily(metrics, '2026-12-31');
  assert.match(open, /id="metrics-form"[^>]*data-date="2026-12-31"/);
  assert.match(open, /name="recovery" value="5"/);
  assert.match(open, /max="2026-12-31"/);
  assert.match(open, /This day has not come yet/);
  assert.doesNotMatch(open, /food-diary\.html/);
  assert.match(html, /food-diary\.html/);
});

test('without later check-ins Daily looks as before', () => {
  const html = daily([checkin(TODAY, 3)]);
  assert.doesNotMatch(html, /daily-later/);
  assert.match(html, /max="2026-12-30"/);
});
