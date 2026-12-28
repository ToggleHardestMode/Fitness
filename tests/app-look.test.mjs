import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = name => readFileSync(new URL('../preview-v101/' + name, import.meta.url), 'utf8');
const SHEETS = ['tokens', 'base', 'theme', 'components', 'pages', 'encrypted-backup', 'compare-exports', 'food-diary', 'nutrition', 'qa'];
// Ducks, slime and the avatar keep their own colours. The Week tab and the looks set theirs with --wk- names.
const OWN = /roam|slime|walker|duck-stage|avatar|adventurer-art|\.wk|data-look|data-app-look|@font-face/;
const COLOUR = /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|\b(?:white|black)\b(?!-)/i;
// Removes var(--look-…, fallback) with its brackets, so only colours without a slot are left.
function withoutSlots(value) {
  for (let start; (start = value.indexOf('var(--look-')) >= 0;) {
    let end = start + 4, open = 1;
    while (open && end < value.length) { if (value[end] === '(') open++; if (value[end] === ')') open--; end++; }
    value = value.slice(0, start) + value.slice(end);
  }
  return value;
}

test('every fixed colour has a slot, so no look leaves a patch of another', () => {
  let slots = 0;
  for (const name of SHEETS) {
    const css = read(name + '.css').replace(/\/\*[^]*?\*\//g, '');
    assert.doesNotMatch(css, /var\(--look-[^;{}]*!important\s*\)/, name + '.css: !important inside a slot makes the browser drop the rule');
    slots += css.split('var(--look-').length - 1;
    for (const [, selector, body] of css.matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
      if (OWN.test(selector)) continue;
      for (const line of body.split(';')) if (!/^\s*--wk-/.test(line)) assert.doesNotMatch(withoutSlots(line), COLOUR, `${name}.css ${selector.trim()}: give this colour a slot, var(--look-name, colour)`);
    }
  }
  assert.ok(slots > 700, 'the slots are still there');
  for (const name of ['food-diary-chart', 'nutrition-journey', 'strength-journey-visual', 'encrypted-backup-ui', 'compare-exports-ui'])
    assert.doesNotMatch(withoutSlots(read(name + '.js')), /#[0-9a-f]{6}\b/i, name);
});
