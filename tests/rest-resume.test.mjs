import assert from 'node:assert/strict';
import test from 'node:test';
import { createFloatingRestTimer, REST_END_KEY } from '../preview-v101/floating-rest.js';

// Each open() is a fresh page load over the same storage and clock.
function phone() {
  const store = new Map();
  let now = 1e12;
  const open = ({ blocked = false } = {}) => {
    const ticks = new Map(), nodes = new Map();
    const node = () => ({ hidden: false, textContent: '', listeners: {}, focus() {}, setAttribute() {}, classList: { toggle() {} },
      addEventListener(type, run) { this.listeners[type] = run; } });
    const root = { ...node(), querySelector: s => nodes.get(s) ?? (nodes.set(s, node()), nodes.get(s)) };
    const doc = { hidden: false, body: { appendChild() {} }, createElement: () => root, addEventListener() {} };
    const localStorage = { getItem: k => store.get(k) ?? null, removeItem: k => store.delete(k),
      setItem: (k, v) => { if (blocked) throw Error('full'); store.set(k, v); } };
    const win = { localStorage, setInterval: f => (ticks.set(1, f), 1), clearInterval: () => ticks.clear(), navigator: {} };
    const timer = createFloatingRestTimer({ doc, win, now: () => now });
    return { timer, done: () => !root.querySelector('#fp-rest-done').hidden, tick: () => { for (const f of [...ticks.values()]) f(); } };
  };
  return { store, open, wait: s => { now += s * 1000; } };
}

test('a reload keeps the same finish time, and the alert still comes', () => {
  const p = phone();
  p.open().timer.start(90);
  p.wait(30);
  const again = p.open();
  assert.equal(again.timer.getRemaining(), 60);
  p.wait(60);
  again.tick();
  assert.equal(again.done(), true);
  assert.equal(p.store.size, 0);
});

test('a rest that ended during a reload alerts once; an old one is dropped', () => {
  const p = phone();
  p.open().timer.start(90);
  p.wait(120);
  assert.equal(p.open().done(), true);
  assert.equal(p.open().done(), false);
  p.open().timer.start(90);
  p.wait(3600);
  assert.equal(p.open().done(), false);
  assert.equal(p.store.size, 0);
});

test('stopped, damaged or impossible rests never come back', () => {
  const p = phone();
  const first = p.open();
  first.timer.start(90);
  first.timer.stop();
  assert.equal(p.store.size, 0);
  for (const text of ['{broken', 'null', '{}', '{"end":"5"}', JSON.stringify({ end: 1e12 + 601000 })]) {
    p.store.set(REST_END_KEY, text);
    const opened = p.open();
    assert.deepEqual([opened.timer.getRemaining(), opened.done()], [0, false], text);
  }
});

test('one window never clears a newer rest from another, and a full phone still counts down', () => {
  const p = phone();
  const one = p.open(), two = p.open();
  one.timer.start(60);
  two.timer.start(120);
  one.timer.stop();
  assert.equal(p.open().timer.getRemaining(), 120);
  const full = phone().open({ blocked: true });
  full.timer.start(60);
  assert.equal(full.timer.getRemaining(), 60);
});

test('an automatic rest is still replaced by the next save after a reload', () => {
  const p = phone();
  p.store.set('fitnesspilot.preview.v101.ui.auto-rest.v1', 'on');
  p.open().timer.afterSave(90);
  const again = p.open();
  again.timer.afterSave(0);
  assert.equal(again.timer.getRemaining(), 0);
});
