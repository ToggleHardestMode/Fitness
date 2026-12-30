import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const folder = new URL('../preview-v101/', import.meta.url);

test('no page uses inline styles, which its own security policy would block', () => {
  const pages = readdirSync(folder).filter(name => name.endsWith('.html'));
  assert.ok(pages.length > 5);
  for (const name of pages) {
    const html = readFileSync(new URL(name, folder), 'utf8');
    assert.doesNotMatch(html, /\sstyle\s*=|<style\b/i, name);
  }
});
