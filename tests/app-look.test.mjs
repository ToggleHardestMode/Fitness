import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { emptyState } from '../preview-v101/core.js';
import { STATS_VIEWS, VIEWS_KEY, readViews, saveView } from '../preview-v101/stats-charts.js';
import { toolsView } from '../preview-v101/tools-view.js';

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

test('Calm fills every slot, once, and dark and gold fills none', () => {
  const used = new Set(SHEETS.flatMap(name => [...read(name + '.css').replace(/\/\*[^]*?\*\//g, '').matchAll(/var\(--look-([a-z-]+)/g)].map(m => m[1])));
  const filled = [...read('tokens.css').matchAll(/--look-([a-z-]+):/g)].map(m => m[1]);
  assert.deepEqual([...used].filter(name => !filled.includes(name)), []);
  assert.equal(new Set(filled).size, filled.length);
  for (const name of SHEETS.filter(name => name !== 'tokens')) assert.doesNotMatch(read(name + '.css'), /--look-[a-z-]+:/, name);
});

test('every page sets the look before its styles, and still opens without it', () => {
  const pages = readdirSync(new URL('../preview-v101/', import.meta.url)).filter(name => name.endsWith('.html') && name !== 'export.html');
  assert.equal(pages.length, 7);
  assert.doesNotMatch(read('export.html'), /look\.js|tokens\.css/, 'the rescue page stands alone, in dark and gold');
  for (const page of pages) {
    const html = read(page);
    assert.ok(html.indexOf('<script src="./look.js"></script>') > 0 && html.indexOf('./look.js') < html.indexOf('stylesheet'), page);
    assert.ok(html.includes('href="./tokens.css"'), page);
    assert.doesNotMatch(html, /data-app-look/, page + ' is dark and gold until look.js runs');
  }
  assert.ok(read('sw.js').includes("'./look.js'"));
});

test('look.js reads the saved choice, and shows Calm when it is missing or damaged', () => {
  const run = (saved, dark = false) => {
    const root = {dataset:{}}, bar = {content:'#101827'}, heard = {};
    const listen = (name, act) => { heard[name] = act; };
    const store = {getItem:key => { assert.equal(key, VIEWS_KEY); if (saved === Error) throw Error('blocked'); return saved; }};
    runInNewContext(read('look.js'), {document:{documentElement:root, querySelector:() => bar, addEventListener:listen}, localStorage:store,
      matchMedia:() => ({matches:dark, addEventListener:listen}), addEventListener:listen});
    assert.deepEqual(Object.keys(heard).sort(), ['app-look', 'change', 'storage']);
    return [root.dataset.appLook, bar.content];
  };
  for (const bad of [null, '', '{', 'null', '[]', '{"app":"gone"}', '{"app":{}}', Error]) assert.deepEqual(run(bad), ['calm', '#f2f3f1']);
  assert.deepEqual(run('{"app":"calm"}', true), ['calm', '#101214']);
  assert.deepEqual(run('{"app":"classic"}', true), ['classic', '#101827']);
  assert.deepEqual(run('{"app":"toString"}'), ['calm', '#f2f3f1']);
  // Each other look fills Calm's slots with its own colours, and the browser bar matches the page behind it.
  const css = read('tokens.css'), [light, night] = [css.replace(/@media[^{]*dark[^]*?\n\}/g, ''), [...css.matchAll(/@media[^{]*dark[^]*?\n\}/g)].join('')];
  const paper = (sheet, id) => [...sheet.matchAll(/([^{};]+)\{([^{}]*)\}/g)].filter(([, selector, body]) => selector.includes(`[data-app-theme="${id}"]`) && body.includes('--wk-paper'))
    .map(([, , body]) => body.match(/--wk-paper: (#\w+)/)[1]).at(-1);
  for (const [id] of STATS_VIEWS.app.filter(([id]) => id !== 'calm' && id !== 'classic')) {
    const saved = JSON.stringify({ app: id });
    assert.ok(paper(light, id), id + ' has colours of its own');
    assert.deepEqual(run(saved), ['calm', paper(light, id)], id);
    assert.deepEqual(run(saved, true), ['calm', paper(night, id) ?? paper(light, id)], id + ' in the dark');
  }
});

// WCAG contrast of the colours that carry words, warnings and results.
test('every look is readable in light and dark', () => {
  const css = read('tokens.css').replace(/\/\*[^]*?\*\//g, ''), night = [...css.matchAll(/@media[^{]*dark[^]*?\n\}/g)].join(''), light = css.replace(/@media[^{]*dark[^]*?\n\}/g, '');
  const rules = (sheet, id) => Object.assign({}, ...[...sheet.matchAll(/([^{};]+)\{([^{}]*)\}/g)]
    .filter(([, selector]) => id === 'calm' ? selector.includes('.wk-page), :root[data-app-look') : selector.trim().split(' ').length < 9 && selector.includes(`[data-app-theme="${id}"]`) && !/\)\) [:.]/.test(selector))
    .map(([, , body]) => Object.fromEntries([...body.matchAll(/--wk-([a-z-]+): (#[0-9a-f]{3,6})/g)].map(([, name, colour]) => [name, colour]))));
  const level = hex => { const h = hex.length === 4 ? [...hex.slice(1)].map(c => c + c).join('') : hex.slice(1);
    const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
  const contrast = (a, b) => { const [x, y] = [level(a), level(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
  for (const [id] of STATS_VIEWS.app.filter(([id]) => id !== 'classic')) for (const isDark of [false, true]) {
    const c = { ...rules(light, 'calm'), ...(isDark ? rules(night, 'calm') : {}), ...rules(light, id), ...(isDark ? rules(night, id) : {}) };
    for (const [ink, on] of [['ink', 'paper'], ['ink', 'surface'], ['muted', 'paper'], ['muted', 'surface'], ['mark', 'surface'], ['on', 'mark'], ['good', 'surface'], ['mid', 'surface'], ['low', 'surface'], ...(c.gold ? [['on-gold', 'gold']] : [])])
      assert.ok(contrast(c[ink], c[on]) >= 4.5, `${id} ${isDark ? 'dark' : 'light'}: ${ink} on ${on} is ${contrast(c[ink], c[on]).toFixed(2)}`);
  }
});

test('Tools offers every look and the choice is kept with the other views', () => {
  const store = new Map(), storage = {getItem:key => store.get(key) ?? null, setItem:(key, value) => store.set(key, value)};
  const page = views => toolsView(emptyState(), {views}, {shellHeading:() => '', heading:() => '', today:() => '2026-12-24', timerRemaining:() => ''}, storage);
  const pressed = html => html.match(/data-action="app-look" data-value="(\w+)" aria-pressed="true"/g);
  assert.deepEqual(pressed(page(readViews(storage))), ['data-action="app-look" data-value="calm" aria-pressed="true"']);
  saveView(storage, {...readViews(storage), week:'chart'}, 'app', 'classic');
  assert.equal(readViews(storage).week, 'chart');
  assert.deepEqual(pressed(page(readViews(storage))), ['data-action="app-look" data-value="classic" aria-pressed="true"']);
  for (const [id, name] of STATS_VIEWS.app) {
    const html = page(saveView(storage, readViews(storage), 'app', id));
    assert.deepEqual(pressed(html), [`data-action="app-look" data-value="${id}" aria-pressed="true"`]);
    assert.ok(html.includes(`aria-pressed="true">${name}</button>`), name);
  }
  assert.equal(readViews(storage).week, 'chart');
  assert.deepEqual([...store.keys()], [VIEWS_KEY]);
});
