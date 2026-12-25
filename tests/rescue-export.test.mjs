import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { STORAGE_KEY } from '../preview-v101/core.js';
import { FOOD_KEY } from '../preview-v101/food-diary-core.js';

const read = name => readFileSync(new URL('../preview-v101/' + name, import.meta.url), 'utf8');

test('rescue export stands alone, never writes and uses the live storage keys', () => {
  const script = read('export.js');
  assert.doesNotMatch(script, /\bimport\b|setItem|removeItem|\.clear\(|fetch\(/);
  assert.ok(script.includes(`'${STORAGE_KEY}'`) && script.includes(`'${FOOD_KEY}'`));
  assert.deepEqual([...read('export.html').matchAll(/<script[^>]*src="([^"]+)"/g)].map(m => m[1]), ['./export.js']);
  for (const file of ['export.html', 'export.js', 'encrypted-backup.css']) assert.ok(read('sw.js').includes(`'./${file}'`), file);
});
