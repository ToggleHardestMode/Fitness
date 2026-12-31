import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';

const path = file => new URL('../' + file, import.meta.url);
const read = file => readFileSync(path(file), 'utf8');

function openPage(stored) {
  const items = {}, blobs = [], links = [], handlers = {};
  for (const id of ['old-found', 'old-download', 'old-status']) {
    items[id] = { textContent: '', disabled: true, addEventListener: (type, fn) => { handlers[id] = fn; } };
  }
  const localStorage = new Proxy({ getItem: key => stored[key] ?? null }, {
    get(target, name) {
      if (name !== 'getItem') throw Error('The page may only read records, not use ' + String(name));
      return target.getItem;
    },
  });
  vm.runInNewContext(read('old-records.js'), {
    localStorage, Date, Error, JSON, Number, String,
    window: { addEventListener() {} }, setTimeout() {},
    Blob: class { constructor(parts) { blobs.push(parts.join('')); } },
    URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
    document: {
      getElementById: id => items[id], body: { append() {} },
      createElement: () => { const link = { click() {}, remove() {} }; links.push(link); return link; },
    },
  });
  return { items, blobs, links, press: () => handlers['old-download']() };
}

test('the old address links to the app and loads only files that exist', () => {
  const page = read('index.html');
  assert.match(page, /<a href="\.\/preview-v101\/">/);
  const files = [...page.matchAll(/(?:href|src)="\.\/([^"]+)"/g)].map(m => m[1]);
  assert.ok(files.length >= 5);
  for (const file of files) assert.ok(existsSync(path(file)), file);
});

test('the retired app cannot be opened or started from the archive', () => {
  for (const file of ['app.js', 'core.js', 'styles.css', 'ro-feedback.js']) assert.equal(existsSync(path(file)), false, file);
  assert.equal(existsSync(path('archive/root-app/index.html')), false);
  assert.match(read('archive/root-app/index.html.txt'), /app\.js/);
});

test('old records download exactly as stored, even when damaged', () => {
  const good = '{"logs":[{"id":"a"},{"id":"b"}],  "extra": "ø"}';
  for (const [text, message] of [[good, /^2 saved sets found/], ['{"logs":[', /damaged/]]) {
    const page = openPage({ 'fitnesspilot.web.v1': text });
    assert.match(page.items['old-found'].textContent, message);
    assert.equal(page.items['old-download'].disabled, false);
    page.press();
    assert.deepEqual(page.blobs, [text]);
    assert.match(page.links[0].download, /^fitnesspilot-old-app-\d{4}-\d\d-\d\d\.json$/);
  }
});

test('current records are never mistaken for old ones', () => {
  const page = openPage({ 'fitnesspilot.preview.v101.v1': '{"logs":[{}]}' });
  assert.match(page.items['old-found'].textContent, /None found/);
  assert.equal(page.items['old-download'].disabled, true);
});

test('the last root worker removes only the old offline copy, then itself', async () => {
  const names = ['fitnesspilot-shell-unified-v7', 'fitnesspilot-shell-v1', 'fitnesspilot-preview-v1526102-x', 'something-else'];
  const deleted = [], handlers = {};
  let gone = 0, work;
  vm.runInNewContext(read('sw.js'), {
    caches: { keys: async () => names, delete: async name => deleted.push(name) },
    self: {
      addEventListener: (type, fn) => { handlers[type] = fn; }, skipWaiting() {},
      registration: { unregister: async () => { gone += 1; } },
    },
  });
  handlers.activate({ waitUntil: promise => { work = promise; } });
  await work;
  assert.deepEqual(deleted, names.slice(0, 2));
  assert.equal(gone, 1);
  assert.equal(handlers.fetch, undefined, 'must not answer requests for the current app');
});
