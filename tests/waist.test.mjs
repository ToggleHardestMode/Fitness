import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, saveMetrics, validateBackup } from '../preview-v101/core.js';
import { bodyTrend } from '../preview-v101/muscle-stats.js';
import { statsView } from '../preview-v101/stats-view.js';

const date = '2026-12-25', blank = {weight:'', calories:'', protein:'', sleep:'', recovery:''};
const save = (state, values, day=date) => saveMetrics(state, day, {...blank, ...values});

test('records without a waist keep their exact earlier shape', () => {
  const old = {date, weight:72.9, calories:null, protein:null, sleep:null, recovery:4};
  assert.equal(JSON.stringify(save(emptyState(), {weight:'72.9', recovery:'4', waist:''}).metrics), JSON.stringify([old]));
  const backup = {...emptyState(), metrics:[old]}, text = JSON.stringify(backup);
  assert.equal(JSON.stringify(validateBackup(JSON.parse(text)).metrics), JSON.stringify([old]));
});

test('waist saves alone, survives a backup, can be cleared and leaves other fields alone', () => {
  const s = save(emptyState(), {waist:'81.5'});
  assert.equal(s.metrics[0].waist, 81.5);
  assert.equal(validateBackup(JSON.parse(JSON.stringify(s))).metrics[0].waist, 81.5);
  assert.equal(saveMetrics(s, date, {...blank, weight:'73'}).metrics[0].waist, 81.5, 'a caller that does not know waist keeps it');
  const cleared = save(s, {weight:'73', waist:''}).metrics;
  assert.deepEqual(cleared, [{date, weight:73, calories:null, protein:null, sleep:null, recovery:null}]);
  assert.throws(() => save(emptyState(), {}), /at least one/);
});

test('likely inches, impossible values and damaged backups are refused', () => {
  for (const waist of ['32', '39.9', '251', '-80', 'abc']) assert.throws(() => save(emptyState(), {waist}), /Waist \(cm\)/);
  const s = save(emptyState(), {waist:'81'});
  s.metrics[0].waist = 32;
  assert.throws(() => validateBackup(s), /waist/);
});

test('one weekly reading gives a dated comparison; a missing week gives none', () => {
  let s = save(emptyState(), {waist:'82'}, '2026-11-27');
  s = save(s, {waist:'81'});
  assert.equal(bodyTrend(s, 'waist', date, 1).change, -1);
  const helpers = {today:() => date, nice:d => d, shellHeading:() => ''};
  const html = state => statsView(state, {statsTab:'body'}, helpers).split('data-body="waist"')[1];
  assert.match(html(s), /<strong>Down 1 cm<\/strong> in 4 weeks/);
  s = save(emptyState(), {waist:'81'}, '2026-12-01');
  assert.equal(bodyTrend(s, 'waist', date, 1).change, null);
  assert.match(html(s), /81 cm[\s\S]*Last reading, 2026-12-01/);
  assert.match(html(emptyState()), /Not recorded yet/);
});
