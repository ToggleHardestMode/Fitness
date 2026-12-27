import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { verifyPreviewAssets } from '../scripts/verify-preview-assets.mjs';

function fixture(callback) {
  const root = mkdtempSync(join(tmpdir(), 'fitnesspilot-preview-check-'));
  const directory = join(root, 'preview-v101');
  mkdirSync(directory);
  const put = (file, contents) => writeFileSync(join(directory, file), contents);
  put('index.html', 'FITNESSPILOT V15.11<link href="./theme.css"><script src="./app.js"></script>');
  put('manifest.webmanifest', JSON.stringify({name: 'FitnessPilot V15.11'}));
  put('sw.js', "const CACHE = 'fitnesspilot-preview-v1511-test'; const ASSETS = ['./index.html', './theme.css', './app.js', './lib.js', './manifest.webmanifest', './core.js'];");
  put('app.js', "import { sum } from './lib.js'; console.log(sum(1, 1));");
  put('lib.js', 'export const sum = (a, b) => a + b;');
  put('core.js', "export const STORAGE_KEY = 'fitnesspilot.preview.v101.v1';");
  put('theme.css', 'body { font: inherit; }');
  try {callback({root, put});} finally {rmSync(root, {recursive:true, force:true});}
}

test('complete disposable preview asset graph passes', () => {
  fixture(({root}) => {
    const result = verifyPreviewAssets(root);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.equal(result.version, 'V15.11');
    assert.equal(result.checkedModules, 2);
  });
});

test('missing offline asset fails closed', () => {
  fixture(({root,put}) => {
    put('sw.js', "const CACHE = 'fitnesspilot-preview-v1511-test'; const ASSETS = ['./index.html', './missing.js'];");
    const result = verifyPreviewAssets(root);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some(s => s.includes('Missing precache asset: missing.js')));
  });
});

test('stale cache version is rejected', () => {
  fixture(({root,put}) => {
    put('sw.js', "const CACHE = 'fitnesspilot-preview-v1510-old'; const ASSETS = ['./index.html', './theme.css', './app.js', './lib.js', './manifest.webmanifest', './core.js'];");
    assert.ok(verifyPreviewAssets(root).errors.some(s => s.includes('cache version differs')));
  });
});

test('unprecached imported module is rejected', () => {
  fixture(({root,put}) => {
    put('sw.js', "const CACHE = 'fitnesspilot-preview-v1511-test'; const ASSETS = ['./index.html', './theme.css', './app.js', './manifest.webmanifest', './core.js'];");
    assert.ok(verifyPreviewAssets(root).errors.some(s => s.includes('App module not precached: lib.js')));
  });
});

test('manifest and banner disagreeing fails', () => {
  fixture(({root,put}) => {
    put('manifest.webmanifest', JSON.stringify({name:'FitnessPilot V15.10 Preview'}));
    assert.ok(verifyPreviewAssets(root).errors.some(s => s.includes('Manifest version differs')));
  });
});

test('three-part release banners and cache naming are accepted', () => {
  fixture(({root,put}) => {
    put('index.html', 'FITNESSPILOT V15.11.1<link href="./theme.css"><script src="./app.js"></script>');
    put('manifest.webmanifest', JSON.stringify({name:'FitnessPilot V15.11.1'}));
    put('sw.js', "const CACHE = 'fitnesspilot-preview-v15111-test'; const ASSETS = ['./index.html', './theme.css', './app.js', './lib.js', './manifest.webmanifest', './core.js'];");
    const result = verifyPreviewAssets(root);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.equal(result.version, 'V15.11.1');
  });
});

test('a page left behind on an older version is rejected', () => {
  fixture(({root,put}) => {
    put('food-diary.html', 'FITNESSPILOT V15.11 · DAILY FOOD DIARY');
    assert.equal(verifyPreviewAssets(root).ok, true);
    put('food-diary.html', 'FITNESSPILOT V15.10.3 · DAILY FOOD DIARY');
    assert.deepEqual(verifyPreviewAssets(root).errors, ['food-diary.html shows V15.10.3 instead of V15.11.']);
  });
});

test('an app name that still says preview is rejected', () => {
  for (const name of [{name:'FitnessPilot V15.11 Preview'}, {name:'FitnessPilot V15.11', short_name:'FP Preview'}]) {
    fixture(({root,put}) => {
      put('manifest.webmanifest', JSON.stringify(name));
      assert.ok(verifyPreviewAssets(root).errors.includes('The app name still says preview.'), JSON.stringify(name));
    });
  }
});
