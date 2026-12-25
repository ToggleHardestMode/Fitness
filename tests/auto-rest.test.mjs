import test from 'node:test';
import assert from 'node:assert/strict';
import { restAfterSave } from '../preview-v101/focus-mode.js';
import { createFloatingRestTimer } from '../preview-v101/floating-rest.js';

const KEY = 'fitnesspilot.preview.v101.ui.auto-rest.v1';
const today = '2026-12-25';
const exercises = [{name:'Press', sets:2}, {name:'Curl (SS1)', sets:2}, {name:'Extension (SS1)', sets:2}];
const rows = list => list.map(([exerciseIndex, set]) => ({date:today, templateId:'t', exerciseIndex, set}));
const rest = (saved, more={}) => {
  const [exercise, set] = saved.at(-1);
  return restAfterSave({logs:rows(saved), date:today, today, templateId:'t', exercises, exercise, set:set-1, rest:90, ...more});
};

test('rest follows ordinary sets and whole superset rounds, never half a pair or the last set', () => {
  const plan = [[0,1],[0,2],[1,1],[2,1],[1,2],[2,2]];
  assert.deepEqual(plan.map((_, i) => rest(plan.slice(0, i + 1))), [90,90,0,90,0,0]);
  assert.equal(rest([[1,1],[2,1]].reverse()), 90, 'the pair may be done in the other order');
});

test('other days and unusable rest values start nothing', () => {
  assert.equal(rest([[0,1]], {today:'2026-12-26'}), 0);
  for (const value of [0, -5, 601, 1.5, null, undefined, '90', NaN]) assert.equal(rest([[0,1]], {rest:value}), 0, String(value));
});

function harness(setting, blocked = false) {
  let now = 0, vibrates = 0; const store = new Map(setting ? [[KEY, setting]] : []), ticks = new Map(), nodes = new Map();
  const node = () => ({listeners:{}, hidden:false, textContent:'', on:new Set(), focus(){}, setAttribute(){},
    classList:{toggle(name, on) { this.set ??= new Map(); this.set.set(name, on); }}, addEventListener(t, f) { this.listeners[t] = f; }});
  const root = {...node(), querySelector:s => nodes.get(s) ?? (nodes.set(s, node()), nodes.get(s))};
  const doc = {hidden:false, body:{appendChild(){}}, createElement:() => root, addEventListener(){}};
  const win = {localStorage:{getItem:k => store.get(k) ?? null, setItem:(k,v) => { if (blocked) throw Error('full'); store.set(k,v); }},
    setInterval:f => (ticks.set(1, f), 1), clearInterval:() => ticks.clear(), navigator:{vibrate:() => vibrates++}};
  const timer = createFloatingRestTimer({doc, win, now:() => now});
  return {timer, store, at:s => root.querySelector(s), vibrates:() => vibrates,
    advance:s => { now += s * 1000; for (const f of [...ticks.values()]) f(); }};
}

test('automatic rest is off until chosen, and the choice is stored separately', () => {
  const h = harness();
  h.timer.afterSave(90);
  assert.equal(h.timer.getRemaining(), 0);
  h.at('#fp-rest-auto').listeners.change({target:{checked:true}});
  assert.equal(h.store.get(KEY), 'on');
  h.timer.afterSave(90);
  assert.equal(h.timer.getRemaining(), 90);
  const full = harness(null, true), target = {checked:true};
  full.at('#fp-rest-auto').listeners.change({target});
  assert.equal(target.checked, false);
  full.timer.afterSave(90);
  assert.equal(full.timer.getRemaining(), 0);
});

test('an automatic rest keeps the persistent alert and restarts from the next set', () => {
  const h = harness('on');
  h.timer.afterSave(90); h.advance(30);
  h.timer.afterSave(60);
  assert.equal(h.timer.getRemaining(), 60);
  h.advance(60);
  assert.equal(h.at('#fp-rest-done').hidden, false, 'owner decision 3: the on-screen alert is the alarm');
  h.advance(600);
  assert.equal(h.at('#fp-rest-done').hidden, false);
  assert.equal(h.vibrates(), 1);
  h.timer.afterSave(90);
  assert.equal(h.at('#fp-rest-done').hidden, true);
  h.timer.afterSave(0);
  assert.equal(h.timer.getRemaining(), 0);
});

test('a timer started by hand keeps its pop-up and is not stopped by a save that needs no rest', () => {
  const h = harness('on');
  h.timer.start(60); h.timer.afterSave(0);
  assert.equal(h.timer.getRemaining(), 60);
  h.advance(60);
  assert.equal(h.at('#fp-rest-done').hidden, false);
});
