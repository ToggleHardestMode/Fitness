import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { SPRITES } from '../preview-v101/duck-sprites.js';
import { MAX_DUCKS, readRoam, roamAllowed, saveRoam } from '../preview-v101/roaming-duck.js';
import { EMOTIONS, FACES, ODDS, readEmotions, rollEmotion, saveEmotions } from '../preview-v101/duck-emotions.js';
import { DUCK_CHOICES, lapSeconds, readDuck, saveDuck } from '../preview-v101/finish-duck.js';
import { conditionalTargets, duckMood, liftResults, nextDate, weekPower } from '../preview-v101/finish-summary.js';
import { finishView } from '../preview-v101/finish-view.js';
import { recommendNextExercise } from '../preview-v101/strength-journey.js';

const MON = '2026-12-21', NEXT = '2026-12-28', LAST = '2026-12-14';
const lift = (name, sets = 2, extra = {}) => ({name, sets, min:8, max:12, rest:90, ...extra});
const base = () => ({
  templates:[{id:'a', name:'Upper A', exercises:[lift('Bench'), lift('Row')]}, {id:'b', name:'Lower A [PT Review]', exercises:[lift('Squat', 3)]}],
  assignments:{0:'a', 1:'b'}, logs:[], metrics:[], symptomLogs:[]
});
const log = (date, set, kg, reps, extra = {}) => ({id:[date, extra.templateId || 'a', extra.exerciseIndex || 0, set].join(), date, templateId:'a', exerciseIndex:0,
  set, kg, reps, rpe:7, technique:'controlled', ...extra});
const check = (timepoint, date = MON, extra = {}) => ({id:timepoint + date + (extra.templateId ?? ''), date, timepoint, templateId:'a', exerciseIndex:null, side:'none',
  location:'none', severity:0, tingling:false, numbness:false, functionChange:'none', notes:'', ...extra});
const helpers = {nice:d => d, today:() => MON, shellHeading:() => ''};
const storage = {getItem:() => null};
const view = (state, options = {}) => finishView(state, {finishId:'a', finishDate:MON, duck:'elements', ...options}, helpers, storage);

test('week power counts each planned set once', () => {
  const s = base(); // 7 planned sets
  assert.deepEqual(weekPower(s, MON, MON), {done:0, total:7, level:0});
  s.logs = [log(MON, 1, 20, 10), log(MON, 1, 20, 10), log(MON, 3, 20, 10), log(MON, 2, 20, 10, {isWarmup:true}), log('2026-12-23', 2, 20, 10)];
  assert.deepEqual(weekPower(s, MON, MON), {done:1, total:7, level:1}, 'extra, warm-up and future sets add nothing');
  s.logs.push(log('2026-12-22', 1, 20, 10));
  assert.equal(weekPower(s, MON, '2026-12-22').done, 1, 'repeating a workout adds nothing');
  s.logs.push(log(MON, 2, 20, 10), log(MON, 1, 20, 10, {exerciseIndex:1}));
  assert.deepEqual(weekPower(s, MON, MON), {done:3, total:7, level:2});
  s.logs.push(log(MON, 2, 20, 10, {exerciseIndex:1}), log(MON, 1, 0, 10, {templateId:'b'}));
  assert.equal(weekPower(s, MON, MON).level, 3);
  s.logs.push(log(MON, 2, 0, 10, {templateId:'b'}), log(MON, 3, 0, 10, {templateId:'b'}));
  assert.deepEqual(weekPower(s, MON, MON), {done:7, total:7, level:4});
  assert.equal(weekPower(s, MON, MON, {date:MON, templateId:'a'}).done, 3);
  assert.equal(weekPower({...s, assignments:{}}, MON, MON).level, 1, 'training without a schedule is still Spark');
});

test('lifts compare with the previous session and every earlier one', () => {
  const s = base();
  s.logs = [log(LAST, 1, 20, 10), log(LAST, 2, 20, 9), log(MON, 1, 20, 11), log(MON, 2, 20, 9)];
  const [bench, row] = liftResults(s, 'a', MON);
  assert.deepEqual([bench.result, bench.best, row.now], ['Up', 'Most reps yet at this weight', undefined]);
  s.logs.push(log('2026-11-02', 1, 24, 8));
  assert.equal(liftResults(s, 'a', MON)[0].best, '', 'an older heavier session is still the best');
  s.logs = [log(MON, 1, 50, 10)];
  assert.deepEqual([liftResults(s, 'a', MON)[0].result, liftResults(s, 'a', MON)[0].best], [null, ''], 'a first session is not a best');
  s.logs = [log(LAST, 1, 20, 10), log(LAST, 2, 20, 10), log(MON, 1, 18, 10)];
  assert.equal(liftResults(s, 'a', MON)[0].result, null, 'an unfinished lift is never called lower');
  s.logs.push(log(MON, 2, 18, 10));
  assert.equal(liftResults(s, 'a', MON)[0].result, 'Down');
  s.strengthJourneyStartDate = MON;
  assert.equal(liftResults(s, 'a', MON)[0].before.date, LAST);
});

test('conditional targets equal the real rules once the assumed facts are saved', () => {
  let seed = 7, shown = 0, blocked = 0, loads = 0;
  const pick = n => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 4000; i++) {
    const s = base();
    if (pick(2)) s.exerciseStepsKg = {'a|0':2, 'a|1':2};
    for (const date of [LAST, MON]) {
      const kg = 20, reps = pick(3) ? 12 : 8 + pick(5);
      for (const exerciseIndex of [0, 1]) for (const set of [1, 2])
        if (pick(20)) s.logs.push(log(date, set, kg, reps, {exerciseIndex, rpe:pick(8) ? 7 : 9, technique:pick(9) ? 'controlled' : 'unstable'}));
      for (const time of ['before', 'after', 'next_day']) if (pick(9) && !(date === MON && time === 'next_day'))
        s.symptomLogs.push(check(time, date, pick(12) ? {} : {severity:3, location:'foot'}));
    }
    if (!s.logs.some(l => l.date === MON)) continue;
    const copy = JSON.stringify(s), out = conditionalTargets(s, 'a', MON);
    assert.equal(JSON.stringify(s), copy, 'nothing assumed is ever saved');
    const real = {...s, symptomLogs:[...s.symptomLogs, check('next_day')], metrics:[{date:NEXT, recovery:4}]};
    [0, 1].forEach(exerciseIndex => {
      const plan = recommendNextExercise(real, {templateId:'a', exerciseIndex, date:NEXT}), target = out.targets.find(t => t.exerciseIndex === exerciseIndex);
      const expected = ['rep', 'load'].includes(plan.status) && plan.priorDate === MON;
      assert.equal(!!target, expected);
      if (target) { assert.deepEqual(target.sets, plan.targets); shown++; loads += plan.status === 'load'; } else blocked++;
    });
    const has = time => s.symptomLogs.some(r => r.date === MON && r.timepoint === time);
    if (!has('before') || !has('after') || s.symptomLogs.some(r => r.date === MON && r.severity)) assert.deepEqual(out.targets, []);
  }
  assert.ok(shown > 500 && blocked > 500 && loads > 100, `${shown} shown, ${blocked} blocked, ${loads} loads`);
});

test('PT review and a poor or concerning known future fact give no target', () => {
  const s = base();
  s.logs = [1, 2, 3].map(set => log(MON, set, 20, 8, {templateId:'b'}));
  s.symptomLogs = ['before', 'after'].map(t => check(t, MON, {templateId:'b'}));
  assert.deepEqual(conditionalTargets(s, 'b', MON), {next:'2026-12-22', targets:[], reviewOnly:true});
  const lower = view(s, {finishId:'b'});
  assert.match(lower, /needs PT review/);
  assert.doesNotMatch(lower, /could go up|Not recorded/);
  const a = base();
  a.logs = [1, 2].map(set => log(MON, set, 20, 8));
  a.symptomLogs = ['before', 'after'].map(t => check(t));
  assert.equal(conditionalTargets(a, 'a', MON).targets.length, 1);
  assert.equal(conditionalTargets({...a, metrics:[{date:NEXT, recovery:2}]}, 'a', MON).targets.length, 0);
  assert.equal(conditionalTargets({...a, symptomLogs:[...a.symptomLogs, check('next_day', MON, {severity:2, location:'calf'})]}, 'a', MON).targets.length, 0);
  assert.equal(nextDate({...a, assignments:{}}, 'a', MON), null);
});

test('the screen asks once, and never on a later day', () => {
  const s = base();
  s.logs = [1, 2].map(set => log(MON, set, 20, 8));
  assert.match(view(s), /data-action="finish-clear"/);
  assert.match(view(s), /2 sets saved/);
  assert.match(view(s), /Not recorded for this workout: “before” check and “after” check\./);
  assert.match(view({...s, symptomLogs:[check('after')]}), /Not recorded for this workout: “before” check\./);
  assert.doesNotMatch(finishView(s, {finishId:'a', finishDate:MON, duck:'off'}, {...helpers, today:() => NEXT}, storage), /finish-clear|duck-stage/);
  const clear = {...s, symptomLogs:[check('before'), check('after')]};
  assert.match(view(clear), /After check saved/);
  assert.match(view(clear), /Only if tomorrow morning/);
  const sore = view({...s, symptomLogs:[check('before'), check('after', MON, {severity:4, location:'foot'})]});
  assert.match(sore, /Recovery first/);
  assert.doesNotMatch(sore, /finish-clear|fn-next|No symptoms recorded/);
  assert.match(view({...s, symptomLogs:[check('before', MON, {severity:4, location:'foot'})]}), /Recovery first[\s\S]*finish-clear/);
  s.templates[0].name = '<img src=x>'; s.templates[0].exercises[0].name = '<b>x';
  assert.doesNotMatch(view(s), /<img src=x>|<b>x/);
  assert.match(view(s, {finishId:'gone'}), /Workout not found/);
});

test('duck choice is separate from records and every picture exists', () => {
  assert.equal(DUCK_CHOICES.length, 8);
  assert.equal(readDuck({getItem:() => 'nonsense'}), 'ninja');
  assert.equal(readDuck({getItem() { throw Error('blocked'); }}), 'ninja');
  for (const [id] of DUCK_CHOICES) assert.equal(readDuck({getItem:() => id}), id, 'a saved choice is kept');
  assert.ok(SPRITES.ninja && SPRITES.ninjaIdle);
  const offline = readFileSync(new URL('../preview-v101/sw.js', import.meta.url), 'utf8');
  for (const name of Object.keys(SPRITES)) assert.ok(offline.includes(`'./duck/${name}.png'`), `${name} loads offline`);
  assert.throws(() => saveDuck({setItem() {}}, 'nonsense'));
  assert.throws(() => saveDuck({setItem() { throw Error('full'); }}, 'storm'), /Nothing changed/);
  assert.deepEqual([lapSeconds(0), lapSeconds(1), lapSeconds(5)], [5.2, 2.6, 2.6]);
  const dir = new URL('../preview-v101/duck/', import.meta.url);
  assert.deepEqual(readdirSync(dir).filter(f => f.endsWith('.png')).sort(), Object.keys(SPRITES).map(k => k + '.png').sort());
  for (const [name, s] of Object.entries(SPRITES)) {
    const png = readFileSync(new URL(name + '.png', dir));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [s.w * s.n, s.h * (s.rows || 1)], name);
  }
  const used = [...readFileSync(new URL('../preview-v101/finish-duck.js', import.meta.url), 'utf8').matchAll(/\['([a-z0-9]+)', [\d.]+/g)].map(m => m[1]);
  for (const name of used) assert.ok(SPRITES[name], name);
});

test('the wandering duck is on by default, leaves in Focus Mode and can be turned off', () => {
  for (const [saved, count] of [[null, 1], ['on', 1], ['off', 0], ['7', 7], ['99', MAX_DUCKS], ['0', 1], ['-3', 1], ['junk', 1], ['1e9', 1]])
    assert.equal(readRoam({getItem:() => saved}), count, String(saved));
  assert.equal(readRoam({getItem() { throw Error('blocked'); }}), 1);
  for (let n = 0; n <= MAX_DUCKS; n++) {
    let kept;
    saveRoam({setItem:(_, value) => { kept = value; }}, n);
    assert.equal(readRoam({getItem:() => kept}), n);
  }
  for (const bad of [-1, 1.5, MAX_DUCKS + 1, NaN]) assert.throws(() => saveRoam({setItem() {}}, bad), /listed number/);
  assert.throws(() => saveRoam({setItem() { throw Error('full'); }}, 0), /Nothing changed/);
  const on = {count:1, page:'train', focusMode:false};
  assert.equal(roamAllowed(on), true);
  assert.equal(roamAllowed({...on, focusMode:true}), false);
  assert.equal(roamAllowed({...on, page:'stats', focusMode:true}), true);
  assert.equal(roamAllowed({...on, count:0}), false);
});

test('duck emotions: saved choice, clear failure and exact odds', () => {
  for (const [saved, mode] of [[null, 'fights'], ['fights', 'fights'], ['faces', 'faces'], ['off', 'off'], ['junk', 'fights']])
    assert.equal(readEmotions({getItem:() => saved}), mode);
  assert.equal(readEmotions({getItem() { throw Error('blocked'); }}), 'fights');
  for (const [id] of EMOTIONS) {
    let kept;
    saveEmotions({setItem:(_, value) => { kept = value; }}, id);
    assert.equal(readEmotions({getItem:() => kept}), id);
  }
  assert.throws(() => saveEmotions({setItem() {}}, 'rage'), /listed/);
  assert.throws(() => saveEmotions({setItem() { throw Error('full'); }}, 'off'), /Nothing changed/);
  assert.equal(ODDS.reduce((sum, [, share]) => sum + share, 0), 100);
  const seen = {};
  for (let i = 0; i < 1000; i++) { const kind = rollEmotion((i + 0.5) / 1000); seen[kind] = (seen[kind] || 0) + 1; assert.ok(FACES.includes(kind)); }
  for (const base of ['baby', 'babyIdle', 'big', 'bigIdle']) {
    const plain = SPRITES[base], faces = SPRITES[base + 'Faces'];
    assert.deepEqual([faces.w, faces.h, faces.n, faces.rows], [plain.w, plain.h, plain.n, FACES.length], 'a face never changes the size of the duck');
  }
  assert.deepEqual(seen, {Angry:400, Shock:250, Scared:200, Annoyed:150});
});

test('the wandering duck rests after symptoms in any workout today, scheduled or not', () => {
  const s = base();
  assert.deepEqual(duckMood(s, MON), {big:false, resting:false});
  s.symptomLogs = [check('after')];
  assert.equal(duckMood(s, MON).resting, false, 'a clear check is not a symptom');
  for (const templateId of ['a', 'b', null]) {
    s.symptomLogs = [check('after', MON, {templateId, severity:3, location:'foot'})];
    assert.equal(duckMood(s, MON).resting, true, String(templateId));
    assert.equal(duckMood(s, NEXT).resting, false);
  }
  s.logs = [1, 2].flatMap(set => [0, 1].map(exerciseIndex => log(MON, set, 20, 10, {exerciseIndex})));
  assert.equal(duckMood(s, MON).big, true);
});
