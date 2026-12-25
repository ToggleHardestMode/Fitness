import assert from 'node:assert/strict';
import test from 'node:test';
import { watchForUpdates } from '../preview-v101/update-ready.js';

function setup({ controller = {}, waiting = null } = {}) {
  const on = () => { const list = {}; return { list, addEventListener: (type, run) => { list[type] = run; } }; };
  const buttons = [], sent = [];
  let reloads = 0;
  const worker = { ...on(), state: 'installing', postMessage: text => sent.push(text) };
  const registration = { ...on(), waiting: waiting && worker, installing: worker, update: async () => {} };
  const workers = { ...on(), controller, register: async () => registration };
  const doc = { ...on(), hidden: false, createElement: () => ({ ...on() }),
    querySelector: s => s === '#update-ready' ? buttons[0] ?? null : { after: b => buttons.push(b) } };
  return { doc, buttons, sent, worker, registration, workers, reloads: () => reloads,
    ready: watchForUpdates({ nav: { serviceWorker: workers }, doc, reload: () => { reloads++; } }) };
}

test('an update is offered once and only a tap switches this window', async () => {
  const s = setup();
  await s.ready;
  s.registration.list.updatefound();
  assert.equal(s.buttons.length, 0);
  s.worker.state = 'installed';
  s.registration.waiting = s.worker;
  s.worker.list.statechange();
  s.worker.list.statechange();
  assert.equal(s.buttons.length, 1);
  s.workers.list.controllerchange();
  assert.equal(s.reloads(), 0, 'another window updating must not reload this one');
  s.buttons[0].list.click();
  assert.deepEqual([s.sent, s.reloads()], [['activate'], 0]);
  s.workers.list.controllerchange();
  assert.equal(s.reloads(), 1);
});

test('an update already downloading when the app opens is still offered', async () => {
  const s = setup();
  await s.ready;
  s.worker.state = 'installed';
  s.registration.waiting = s.worker;
  s.worker.list.statechange?.();
  assert.equal(s.buttons.length, 1);
});

test('returning to the app offers an update that finished unseen', async () => {
  const s = setup();
  s.registration.installing = null;
  await s.ready;
  s.registration.waiting = s.worker;
  s.doc.list.visibilitychange();
  assert.equal(s.buttons.length, 1);
});

test('a waiting update is offered on opening, a first visit is not, and a switched window just reloads', async () => {
  const waiting = setup({ waiting: true });
  await waiting.ready;
  assert.equal(waiting.buttons.length, 1);
  waiting.registration.waiting = null;
  waiting.buttons[0].list.click();
  assert.equal(waiting.reloads(), 1);
  const first = setup({ controller: null, waiting: true });
  await first.ready;
  assert.equal(first.buttons.length, 0);
});
