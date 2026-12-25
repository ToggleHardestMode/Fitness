import test from 'node:test';
import assert from 'node:assert/strict';
import { createKeepAwake, KEEP_AWAKE_KEY } from '../preview-v101/keep-awake.js';

const settle = () => new Promise((resolve) => setImmediate(resolve));
const target = (extra = {}) => ({ listeners: {}, addEventListener(type, f) { this.listeners[type] = f; }, ...extra });

function harness({ setting = 'on', api = true, refuse = false, full = false } = {}) {
  const store = new Map(setting ? [[KEEP_AWAKE_KEY, setting]] : []);
  const nodes = { 'fp-awake-row': target({ hidden: true }), 'fp-awake': target({ checked: false }), 'fp-awake-note': target({ hidden: true }) };
  const locks = [], h = { refuse, store, nodes, locks, requests: 0 };
  const request = async (type) => {
    h.requests++;
    assert.equal(type, 'screen');
    if (h.refuse) throw Error('NotAllowedError');
    const lock = target({ released: false, async release() { this.released = true; this.listeners.release?.(); } });
    locks.push(lock);
    return lock;
  };
  h.doc = target({ hidden: false, getElementById: (id) => nodes[id] });
  h.win = target({ navigator: api ? { wakeLock: { request } } : {}, localStorage: { getItem: (k) => store.get(k) ?? null,
    setItem(k, v) { if (full) throw Error('full'); store.set(k, v); } } });
  h.awake = createKeepAwake({ doc: h.doc, win: h.win });
  h.live = () => locks.filter((lock) => !lock.released).length;
  h.hide = (hidden) => { h.doc.hidden = hidden; h.doc.listeners.visibilitychange(); return settle(); };
  h.open = (open) => { h.awake.setWorkout(open); return settle(); };
  h.tick = (checked) => { nodes['fp-awake'].checked = checked; nodes['fp-awake'].listeners.change(); return settle(); };
  return h;
}

test('off by default, and the choice is stored on its own', async () => {
  const h = harness({ setting: null });
  await h.open(true);
  assert.equal(h.requests, 0);
  await h.tick(true);
  assert.equal(h.store.get(KEEP_AWAKE_KEY), 'on');
  assert.equal(h.live(), 1);
  assert.match(h.nodes['fp-awake-note'].textContent, /^On now/);
  await h.tick(false);
  assert.equal(h.live(), 0);
});

test('held once while a workout is open, then released on finish or leaving', async () => {
  const h = harness();
  assert.equal(h.requests, 0, 'nothing is held before a workout opens');
  await h.open(true); await h.open(true);
  assert.equal(h.requests, 1, 'redrawing the page does not ask again');
  await h.open(false);
  assert.equal(h.live(), 0);
  await h.open(true);
  h.win.listeners.pagehide(); await settle();
  assert.equal(h.live(), 0);
  h.win.listeners.pageshow(); await settle();
  assert.equal(h.live(), 1);
});

test('released when hidden and taken again on return', async () => {
  const h = harness();
  await h.open(true);
  await h.hide(true);
  assert.equal(h.live(), 0);
  await h.open(true);
  assert.equal(h.requests, 1, 'never requested while hidden');
  await h.hide(false);
  assert.equal(h.live(), 1);
});

test('a lock the phone takes back is requested again at the next screen update', async () => {
  const h = harness();
  await h.open(true);
  await h.locks[0].release();
  assert.equal(h.awake.held(), false);
  assert.doesNotMatch(h.nodes['fp-awake-note'].textContent, /^On now/);
  await h.open(true);
  assert.equal(h.live(), 1);
});

test('closing the workout during a request leaves nothing held', async () => {
  const h = harness();
  h.awake.setWorkout(true); h.awake.setWorkout(false);
  await settle();
  assert.equal(h.live(), 0);
  h.awake.setWorkout(true); h.awake.setWorkout(false); h.awake.setWorkout(true);
  await settle();
  assert.equal(h.live(), 1);
});

test('a refusal is shown, and a missing API or full storage changes nothing', async () => {
  const refused = harness({ refuse: true });
  await refused.open(true);
  assert.match(refused.nodes['fp-awake-note'].textContent, /refused/);
  refused.refuse = false;
  await refused.open(true);
  assert.equal(refused.live(), 1);
  const missing = harness({ api: false });
  await missing.open(true);
  assert.equal(missing.nodes['fp-awake-row'].hidden, true);
  const full = harness({ setting: null, full: true });
  await full.open(true); await full.tick(true);
  assert.equal(full.nodes['fp-awake'].checked, false);
  assert.equal(full.requests, 0);
});
