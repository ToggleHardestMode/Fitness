// Cosmetic only: shows weekly progress and never reads or writes a workout record.
import { SPRITES } from './duck-sprites.js';

export const DUCK_KEY = 'fitnesspilot.preview.v101.ui.duck.v1';
// Per level: aura layers [sprite, pixel size, x, y, in front], then the footprint, then the level-up burst.
// hero replaces the ducks. It stays one size, so only its aura shows the level. edge keeps a wide aura off screen at each turn.
const THEMES = {
  ninja: { name: 'Ninja · Dark matter', hero: 'ninja', edge: 150, colors: ['#6d4bd8', '#8450ee', '#a45cff', '#c78bff'],
    aura: [[['smoke', 0.8, 0, 28]], [['smokering', 1.1, 0, 32]],
      [['smoke', 1.3, 0, 36], ['swirl', 1.2, 0, 36], ['wings', 0.8, 0, 46]],
      [['smokering', 1.75, 0, 44], ['smoke', 1.3, 0, 40], ['swirlbig', 1.65, 0, 44], ['wings', 1.25, 0, 54]]],
    step: [['tabi', 1.5], ['tabi', 2], ['tabi', 2.5], ['tabi', 3]], up: ['teleport', 3] },
  elements: { name: 'Duck · Elements', colors: ['#55a8ff', '#2fd6b8', '#ff8b3d', '#ffc63d'],
    aura: [[['chill', 3]], [['regen', 3]], [['burn', 3]], [['power', 3], ['glint', 2, 0, 70, 1]]],
    step: [['spike', 1], ['bubble', 1], ['gflame', 1], ['gflame', 1]], up: ['level', 2] },
  shadow: { name: 'Duck · Shadow', colors: ['#8f6bff', '#8f6bff', '#a45cff', '#c07bff'],
    aura: [[['tendril', 2]], [['tendril', 3]], [['circle', 2], ['tendril', 3]], [['portal', 2], ['circle', 3], ['tendril', 3]]],
    step: [['blink', 1], ['blink', 1], ['void', 1], ['void', 1]], up: ['teleport', 3] },
  storm: { name: 'Duck · Storm', colors: ['#4aa3ff', '#4aa3ff', '#69c3ff', '#a7e4ff'],
    aura: [[['shock', 2]], [['shock', 3]], [['shock', 3], ['cloud', 2, 0, 30]], [['static', 2, 0, 26], ['shock', 3], ['cloud', 3, 0, -8]]],
    step: [['static', 0.5], ['static', 0.5], ['static', 0.75], ['static', 1]], up: ['strike', 2] },
  ocean: { name: 'Duck · Ocean', colors: ['#36b5e8', '#36b5e8', '#2fa0e8', '#59d0ff'],
    aura: [[['splash', 1]], [['pool', 2]], [['pool', 2], ['geyser', 2]], [['pool', 3], ['geyser', 3], ['dome', 2]]],
    step: [['splash', 0.5], ['splash', 0.5], ['bubble', 1], ['splash', 0.75]], up: ['geyser', 3] },
  garden: { name: 'Duck · Garden', colors: ['#7ccf5a', '#7ccf5a', '#8fd35f', '#ff9dc4'],
    aura: [[], [['vine', 2]], [['regen0', 3], ['vine', 2]], [['regen0', 3], ['vine', 3], ['glint', 2, 0, 70, 1]]],
    step: [['bloom', 0.75], ['bloom', 0.75], ['bloom', 1], ['bloom', 1.25]], up: ['bloom', 3] },
  champion: { name: 'Duck · Champion', colors: ['#ffc63d', '#ffc63d', '#ffd25e', '#ffe08a'],
    aura: [[['stars', 2, 0, 82, 1]], [['glint', 2, 0, 40], ['stars', 2, 0, 82, 1]], [['power', 3], ['stars', 2, 0, 82, 1]],
      [['beam', 3], ['power', 3], ['stars', 3, 0, 82, 1]]],
    step: [['coin', 1], ['coin', 1], ['star', 1], ['star', 1]], up: ['level', 2] }
};
export const DUCK_CHOICES = [...Object.entries(THEMES).map(([id, theme]) => [id, theme.name]), ['off', 'No character']];

const DEFAULT = 'ninja'; // Only when nothing is saved: a saved choice always wins.

export function readDuck(storage) {
  try {
    const saved = storage.getItem(DUCK_KEY);
    return DUCK_CHOICES.some(([id]) => id === saved) ? saved : DEFAULT;
  } catch { return DEFAULT; }
}
export function saveDuck(storage, value) {
  if (!DUCK_CHOICES.some(([id]) => id === value)) throw Error('Choose a listed character.');
  try { storage.setItem(DUCK_KEY, value); }
  catch { throw Error('Could not save the character. Nothing changed.'); }
}
export const duckPicker = chosen => `<label class="duck-picker"><span class="form-label">Character</span><select class="field" id="duck-theme">${
  DUCK_CHOICES.map(([id, name]) => `<option value="${id}" ${id === chosen ? 'selected' : ''}>${name}</option>`).join('')}</select></label>`;
export const duckStage = '<button type="button" class="duck-stage" id="duck-stage" data-action="duck-run" aria-label="Make your character run"></button>';

// Seconds for one lap: 5.2 with no sets today, 2.6 with every planned set done.
export const lapSeconds = share => 5.2 - 2.6 * Math.min(1, Math.max(0, share));

export function sprite(name, size, { ms, once = false, row = 0 } = {}) {
  const s = SPRITES[name], el = document.createElement('span');
  el.className = 'duck-sprite' + (s.soft ? ' soft' : '') + (s.soft && s.n === 1 ? ' spin' : '');
  Object.assign(el.style, { width: s.w * size + 'px', height: s.h * size + 'px', backgroundImage: `url(./duck/${name}.png)`,
    backgroundSize: `${s.w * s.n * size}px ${s.h * (s.rows || 1) * size}px`, backgroundPositionY: -row * s.h * size + 'px', animationDuration: (ms || s.ms) + 'ms' });
  el.style.setProperty('--frames', s.n);
  el.style.setProperty('--end', -s.w * s.n * size + 'px');
  if (once) {
    el.style.animationIterationCount = '1';
    el.style.animationFillMode = 'forwards';
    el.addEventListener('animationend', () => el.remove());
  }
  return el;
}
function effect(name, size, x = 0, y = 0, options) {
  const s = SPRITES[name], el = sprite(name, size, options);
  el.style.left = x - s.px * size + 'px';
  el.style.bottom = y - (s.h - s.py) * size + 'px';
  return el;
}

export function mountDuck(stage, { theme, level, share = 1, resting = false, levelUp = false }) {
  const look = THEMES[theme], reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  const power = resting ? 0 : level, index = power - 1;
  const prints = document.createElement('span'), duck = document.createElement('span');
  const burst = document.createElement('span'); // Its own layer: a run redraws the duck.
  prints.className = duck.className = burst.className = 'duck-anchor';
  stage.replaceChildren(prints, duck, burst);
  stage.classList.toggle('resting', !power);
  if (power) stage.style.setProperty('--glow', look.colors[index]);
  const middle = () => stage.clientWidth / 2;
  const place = x => { duck.style.transform = burst.style.transform = `translateX(${x}px)`; };
  let frame = 0, running = false;

  function dress(moving) {
    const layers = power ? look.aura[index] : [], name = (look.hero || (level > 1 ? 'big' : 'baby')) + (moving ? '' : 'Idle');
    const s = SPRITES[name], body = sprite(name, 3, { ms: s.n * (moving ? 85 : 200) });
    body.style.left = -(look.hero ? s.px : s.w / 2) * 3 + 'px';
    body.style.bottom = '-3px';
    duck.replaceChildren(...layers.filter(l => !l[4]).map(l => effect(...l.slice(0, 4))), body,
      ...layers.filter(l => l[4]).map(l => effect(...l.slice(0, 4))));
  }
  function run() {
    if (running || reduced || !power) return;
    running = true;
    dress(true);
    const width = stage.clientWidth, edge = look.edge || 90, distance = width + edge * 2, start = performance.now();
    const lap = lapSeconds(share) * 1000;
    let last = -Infinity, side = 1;
    const tick = now => {
      const part = Math.min(1, Math.max(0, now - start) / lap), travelled = middle() + part * distance;
      const x = travelled > width + edge ? travelled - distance : travelled;
      place(x);
      if (x < last) last = -Infinity;
      if (x - last > 38 && part < 1) {
        last = x;
        side = -side;
        const [name, size] = look.step[index];
        prints.append(effect(name, size, x - 12, side > 0 ? 2 : -6, { once: true, ms: 2500 }));
      }
      if (part < 1) { frame = requestAnimationFrame(tick); return; }
      running = false;
      dress(false);
      place(middle());
    };
    frame = requestAnimationFrame(tick);
  }
  const recentre = () => { if (!running) place(middle()); };
  window.addEventListener('resize', recentre);
  dress(false);
  place(middle());
  if (levelUp && power && !reduced) burst.append(effect(look.up[0], look.up[1], 0, 0, { once: true }));
  return { run, stop() { cancelAnimationFrame(frame); window.removeEventListener('resize', recentre); } };
}
