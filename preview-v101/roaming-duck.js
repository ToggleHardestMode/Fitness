// Cosmetic only: a duck that wanders over the page. It never reads or writes a workout record.
import { sprite } from './finish-duck.js';
import { EMOTION_LIMIT, createReferee } from './duck-emotions.js';

export const ROAM_KEY = 'fitnesspilot.preview.v101.ui.duck-roam.v1';
// Measured on 2026-12-25 with the processor slowed four times: 30 stay smooth, 50 stutter, 100 freeze.
export const MAX_DUCKS = 30;
// How many ducks. The first version saved 'on' or 'off', so those still mean one and none.
export function readRoam(storage) {
  try {
    const saved = storage.getItem(ROAM_KEY);
    return saved === 'off' ? 0 : /^[1-9]\d?$/.test(saved) ? Math.min(MAX_DUCKS, Number(saved)) : 1;
  } catch { return 1; }
}
export function saveRoam(storage, count) {
  if (!Number.isInteger(count) || count < 0 || count > MAX_DUCKS) throw Error('Choose a listed number of ducks.');
  try { storage.setItem(ROAM_KEY, ['off', 'on'][count] || String(count)); }
  catch { throw Error('Could not save the wandering duck setting. Nothing changed.'); }
}
export const roamPicker = count => `<label class="duck-picker"><span class="form-label">Ducks</span><select class="field" id="duck-roam">${
  Array.from({ length: MAX_DUCKS + 1 }, (_, n) => `<option value="${n}" ${n === count ? 'selected' : ''}>${n || 'None'}</option>`).join('')}</select></label>`;
// It leaves for Focus Mode, where nothing should compete with the current set.
export const roamAllowed = ({ count, page, focusMode }) => count > 0 && !(page === 'train' && focusMode);

const SIZE = 5 / 3, HALF = 20, TALL = 44, SPEED = 34; // px, px, px, px per second
const CONTROLS = 'button,a,input,select,textarea,label,summary,img,svg,canvas';
const between = (low, high) => low + Math.random() * (high - low);
const pick = list => list[Math.floor(Math.random() * list.length)];

// The first duck grows with the week. The others stay ducklings.
export function mountRoam(main) {
  const flock = [], still = window.matchMedia('(prefers-reduced-motion: reduce)');
  flock.referee = createReferee(flock, typing);
  return {
    set({ count, big, resting, emotions = 'off' }) {
      const mode = !count || resting || still.matches ? 'off' : emotions;
      if (emotions !== 'off') count = Math.min(count, EMOTION_LIMIT);
      flock.referee.set(mode);
      while (flock.length < count) flock.push(addDuck(main, flock));
      flock.forEach((duck, i) => duck.set({ on: i < count, big: big && i === 0, resting, delay: 300 + Math.min(i * 450, 4000) + (i % 9) * 60 }));
    }
  };
}

const typing = () => document.activeElement?.matches?.('input:not([type=checkbox]):not([type=radio]):not([type=file]),select,textarea') === true;

function addDuck(main, flock) {
  const make = name => Object.assign(document.createElement('div'), { className: name });
  const layer = make('roam'), mover = make('roam-mover'), flip = make('roam-flip'), body = make('roam-body'), head = make('roam-head');
  layer.setAttribute('aria-hidden', 'true');
  layer.hidden = true;
  layer.append(mover);
  mover.append(flip, head);
  flip.append(body);
  document.body.append(layer);
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  let on = false, big = false, resting = false, perch = null, x = 0, y = 0, facing = 1, timer = 0, moving = null, scrollTimer = 0, look = '';
  // Emotions: busy while in a fight, rival to chase, bully to run from.
  let busy = false, rival = null, rivalUntil = 0, bully = null, cool = 0, faceTimer = 0, trip = null;

  const origin = () => layer.getBoundingClientRect();
  const wait = ms => { clearTimeout(timer); timer = setTimeout(step, ms); };
  function dress(walking) {
    const name = (big ? 'big' : 'baby') + (walking ? '' : 'Idle');
    if (look === name) return;
    look = name;
    const art = sprite(name, SIZE, { ms: walking ? 620 : 900 });
    art.style.left = -parseFloat(art.style.width) / 2 + 'px';
    art.style.bottom = '-2px';
    body.replaceChildren(art);
  }
  const face = way => { facing = way; flip.style.transform = `scaleX(${way})`; };
  const put = () => { mover.style.transform = `translate(${x}px,${y}px)`; };

  // Visible band between the banner and the bottom tabs.
  function band() {
    const banner = document.querySelector('.preview-banner')?.getBoundingClientRect(), tabs = document.querySelector('.bottom-tabs')?.getBoundingClientRect();
    return [Math.max(0, banner?.bottom || 0) + TALL, (tabs?.height && tabs.top > innerHeight / 2 ? tabs.top : innerHeight) - 6];
  }
  const inBand = (top, [low, high] = band()) => top >= low && top <= high;
  // A stopping place must not cover words or a control.
  function clear(cx, top, support) {
    for (const dy of [6, TALL / 2, TALL - 4]) for (const dx of [-HALF + 3, 0, HALF - 3]) {
      const el = document.elementFromPoint(cx + dx, top - dy);
      if (!el || !main.contains(el)) return false;
      const control = el.closest(CONTROLS);
      if (control && control !== support) return false;
      for (const node of el.childNodes) {
        if (node.nodeType !== 3 || !node.data.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const r of range.getClientRects())
          if (r.left < cx + HALF && r.right > cx - HALF && r.top < top - 4 && r.bottom > top - TALL) return false;
      }
    }
    return true;
  }
  function scan(el, edges) {
    const r = el.getBoundingClientRect(), found = [], left = Math.max(r.left, 0) + HALF + 2, right = Math.min(r.right, innerWidth) - HALF - 2;
    if (r.width < 80 || r.height < 20 || !inBand(r.top, edges)) return found;
    for (let cx = left; cx <= right; cx += 11) if (clear(cx, r.top, el)) found.push(cx);
    return found;
  }
  // Searching the page is the costly part, so the whole flock shares one search for a few seconds.
  function places() {
    const now = performance.now(), old = flock.found;
    if (!old || now - old.at > 3000 || old.scroll !== scrollY || old.list.some(([el, , top]) => !el.isConnected || Math.abs(el.getBoundingClientRect().top - top) > 2)) {
      const edges = band();
      flock.found = { at: now, scroll: scrollY, list: [...main.querySelectorAll('section, .card, .btn, article, details')]
        .map(el => [el, scan(el, edges), el.getBoundingClientRect().top]).filter(([, list]) => list.length) };
    }
    // Keep apart while there is room, then huddle, so that no duck goes missing.
    for (const gap of [34, 20, 10, 0]) {
      const free = flock.found.list.map(([el, list, top]) => [el, list.filter(cx => !flock.some(other => other !== self && other.near(cx, top, gap)))])
        .filter(([, list]) => list.length);
      if (free.length) return free;
    }
    return [];
  }
  const here = () => x + origin().left;
  const settled = () => {
    if (!perch?.isConnected) return false;
    const r = perch.getBoundingClientRect();
    return Math.abs(r.top - origin().top - y) < 3 && inBand(r.top) && here() > r.left && here() < r.right && clear(here(), r.top, perch);
  };

  function travel(tx, ty, hop, done, { ms, lift = 34, turn = true } = {}) {
    const fromX = x, fromY = y, distance = Math.hypot(tx - x, ty - y);
    if (turn && Math.abs(tx - x) > 1) face(tx > x ? 1 : -1);
    x = tx;
    y = ty;
    put();
    if (still.matches) { dress(false); done(); return; }
    dress(true);
    const at = (px, py) => ({ transform: `translate(${px}px,${py}px)` });
    const path = hop ? [at(fromX, fromY), { ...at((fromX + tx) / 2, Math.min(fromY, ty) - lift), easing: 'ease-in' }, at(tx, ty)] : [at(fromX, fromY), at(tx, ty)];
    moving?.cancel();
    const run = moving = mover.animate(path, { duration: ms || (hop ? Math.min(1100, 420 + distance) : distance / SPEED * 1000), easing: hop ? 'ease-out' : 'linear' });
    trip = { from: fromX, to: tx, hop };
    run.onfinish = () => { if (moving !== run) return; moving = null; dress(false); done(); };
  }
  function relocate() {
    const all = places();
    if (!all.length) { mover.classList.add('away'); wait(1500); return; }
    const others = all.filter(([el]) => el !== perch), o = origin();
    // Prefer somewhere near, so it hops around instead of crossing the whole screen.
    const near = (others.length ? others : all).sort((a, b) => Math.abs(a[0].getBoundingClientRect().top - o.top - y) - Math.abs(b[0].getBoundingClientRect().top - o.top - y)).slice(0, 3);
    const [el, list] = pick(near), tx = pick(list) - o.left, ty = el.getBoundingClientRect().top - o.top;
    // Out of sight or new here: come in from the nearest side.
    if (!perch || y + o.top < 0 || y + o.top > innerHeight + TALL) {
      x = tx + o.left < innerWidth / 2 ? -HALF - o.left : innerWidth - HALF - o.left;
      y = ty;
    }
    perch = el;
    mover.classList.remove('away');
    travel(tx, ty, true, () => wait(between(500, 1300)));
  }
  function peck(times) {
    const target = perch;
    body.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(54deg)', offset: 0.45 }, { transform: 'rotate(50deg)', offset: 0.6 }, { transform: 'rotate(0)' }], { duration: 300, easing: 'ease-in-out' })
      .onfinish = () => { if (on && times > 1) peck(times - 1); else wait(between(700, 1900)); };
    setTimeout(() => {
      if (!on || !target?.isConnected) return;
      target.animate([{ translate: '0 0' }, { translate: '0 2px' }, { translate: '0 0' }], { duration: 130 });
      for (let i = 0; i < 3; i++) {
        const crumb = make('roam-crumb');
        flip.append(crumb);
        crumb.animate([{ transform: 'translate(33px,-2px)', opacity: 1 }, { transform: `translate(${33 + between(-9, 13)}px,${-between(8, 17)}px)`, opacity: 1 },
          { transform: `translate(${33 + between(-15, 21)}px,0)`, opacity: 0 }], { duration: 420, easing: 'ease-out' }).onfinish = () => crumb.remove();
      }
    }, 140);
  }
  function step() {
    if (!on || moving || busy) return;
    if (document.hidden) { wait(2000); return; }
    if (typing()) { mover.classList.toggle('away', !settled()); wait(700); return; }
    mover.classList.remove('away');
    if (!settled()) { relocate(); return; }
    if (still.matches) { wait(3000); return; }
    if (resting) { wait(3000); return; }
    if (bully || rival) { if (follow()) return; }
    const roll = Math.random();
    if (roll < 0.4) { peck(Math.round(between(2, 4))); return; }
    if (roll < 0.76) {
      const list = (places().find(([el]) => el === perch)?.[1] || []).filter(cx => Math.abs(cx - here()) > 15 && Math.abs(cx - here()) < 170);
      if (list.length) { travel(pick(list) - origin().left, y, false, () => wait(between(300, 1200))); return; }
    } else if (roll < 0.88) { face(-facing); wait(between(600, 1500)); return; }
    relocate();
  }
  // Where it is now, part-way through a walk too.
  const live = () => moving && trip && !trip.hop ? trip.from + (trip.to - trip.from) * Math.min(1, (moving.currentTime || 0) / moving.effect.getTiming().duration) : x;
  function halt() {
    clearTimeout(timer);
    if (moving) {
      const now = new DOMMatrix(getComputedStyle(mover).transform);
      moving.cancel();
      moving = null;
      x = now.e;
      y = now.f;
      put();
    }
    body.getAnimations().forEach(a => a.cancel());
    dress(false);
  }
  function feel(kind, ms, then) {
    clearTimeout(faceTimer);
    head.replaceChildren();
    if (!kind) return;
    const art = sprite('face' + kind, 1 / 3);
    art.style.left = '-28.7px';
    art.style.bottom = '1.3px';
    head.append(art);
    head.animate([{ transform: 'scale(.3)' }, { transform: 'scale(1.22)', offset: 0.55 }, { transform: 'scale(.94)', offset: 0.78 }, { transform: 'scale(1)' }], { duration: 320, easing: 'ease-out' });
    faceTimer = setTimeout(() => { feel(null); then?.(); }, ms);
  }
  // Keep inside the card it stands on.
  const within = tx => {
    const r = perch.getBoundingClientRect(), o = origin().left;
    return Math.min(Math.max(tx, Math.max(r.left, 0) + HALF + 2 - o), Math.min(r.right, innerWidth) - HALF - 2 - o);
  };
  // Run from a bully, or go after a rival. False means there is nothing left to do.
  function follow() {
    const from = bully?.ground(), to = performance.now() < rivalUntil ? rival?.ground() : null;
    if (bully) {
      bully = null;
      if (from?.perch === perch) {
        // The farthest spot on its own side that covers no words.
        const way = x >= from.x ? 1 : -1, o = origin().left;
        const far = (places().find(([el]) => el === perch)?.[1] || []).map(cx => cx - o)
          .filter(tx => (tx - x) * way > 50 && (tx - x) * way < 220).sort((a, b) => (b - a) * way)[0];
        if (far !== undefined) { travel(far, y, false, () => wait(between(300, 900)), { ms: Math.abs(far - x) / 115 * 1000 }); return true; }
      }
      relocate();
      return true;
    }
    if (!to) { rival = null; return false; }
    if (to.perch === perch) {
      if (Math.abs(to.x - x) < 4) return false;
      travel(within(to.x), y, false, () => wait(200), { ms: Math.max(120, Math.abs(to.x - x) / 90 * 1000) });
      return true;
    }
    const list = places().find(([el]) => el === to.perch)?.[1];
    if (!list) { rival = null; return false; }
    const o = origin(), near = list.reduce((a, b) => Math.abs(b - o.left - to.x) < Math.abs(a - o.left - to.x) ? b : a);
    perch = to.perch;
    travel(near - o.left, to.y, true, () => wait(150));
    return true;
  }
  // The page changed or scrolled under it: finish quickly and find a new place if needed.
  function check() {
    if (!on || typing()) return;
    if (busy) {
      if (perch?.isConnected && Math.abs(perch.getBoundingClientRect().top - origin().top - y) < 3 && inBand(y + origin().top)) return;
      flock.referee.stop();
    }
    if (moving && perch?.isConnected && Math.abs(perch.getBoundingClientRect().top - origin().top - y) < 3 && inBand(y + origin().top)) return;
    if (!moving && settled()) return;
    moving?.cancel();
    moving = null;
    wait(120 + flock.indexOf(self) * 30); // One at a time, so a tab change stays smooth.
  }
  window.addEventListener('scroll', () => { clearTimeout(scrollTimer); scrollTimer = setTimeout(check, 260); }, { passive: true });
  window.addEventListener('resize', check);
  // Typing stops a walk or a peck at once. If that leaves it in the way or in the air, step() hides it.
  document.addEventListener('focusin', () => {
    if (!on || !typing()) return;
    flock.referee.stop();
    halt();
    feel(null);
    wait(0);
  });

  const self = {
    near: (cx, top, gap) => on && !!perch && Math.abs(here() - cx) < gap && Math.abs(y + origin().top - top) < TALL,
    // Null while it is hidden, in the air or in a fight, when nothing can bump it.
    ground: () => on && !busy && perch?.isConnected && !(moving && trip?.hop) && !mover.classList.contains('away')
      ? { perch, x: live(), y, way: moving ? Math.sign(trip.to - trip.from) : 0, cool: performance.now() < cool } : null,
    react(kind, foe) {
      halt();
      const other = foe.ground(), away = other && other.x > x ? -1 : 1;
      cool = performance.now() + 900;
      face(-away);
      rival = kind === 'Angry' ? foe : null;
      rivalUntil = performance.now() + 8000;
      bully = kind === 'Scared' ? foe : null;
      feel(kind, { Angry: 2300, Shock: 1700, Scared: 2300, Annoyed: 1200 }[kind]);
      travel(within(x + away * 13), y, false, () => wait({ Angry: 600, Shock: 1700, Scared: 120, Annoyed: 700 }[kind]), { ms: 170, turn: false });
    },
    squareUp(tx, way) {
      halt();
      busy = true;
      rival = bully = null;
      feel('Furious', 5000);
      travel(within(tx), y, false, () => face(way), { ms: 260, turn: false });
      face(way);
    },
    vanish(gone) { mover.classList.toggle('gone', gone); },
    stand(tx) { halt(); x = within(tx); put(); },
    watch(middle) { halt(); face(middle > x ? 1 : -1); feel('Shock', 2300); wait(2400); },
    release(kind, ms) {
      halt();
      busy = false;
      mover.classList.remove('gone');
      feel(kind, ms);
      cool = performance.now() + ms;
      if (on) wait(ms + 100);
    },
    // The loser is thrown to another card, then cries and sulks.
    fling() {
      const others = places().filter(([el]) => el !== perch), landing = others.length ? pick(others) : null;
      if (!landing) { self.release('Cry', 3600); return; }
      const o = origin();
      // Free from here on: if typing or a page change stops the flight, step() finds it a new place.
      busy = false;
      perch = landing[0];
      feel('Dizzy', 1300);
      travel(pick(landing[1]) - o.left, perch.getBoundingClientRect().top - o.top, true, () => {
        cool = performance.now() + 2500;
        feel('Cry', 3600, () => feel('Sulk', 2200));
        wait(5900);
      }, { ms: 1150, lift: 110 });
      const spin = turn => ({ transform: `translateY(-20px) rotate(${turn}deg) translateY(20px)` });
      body.animate([spin(0), spin(720)], { duration: 1150 });
    },
    set(next) {
      if (big !== next.big) { big = next.big; look = ''; dress(false); }
      resting = next.resting;
      if (on === next.on) { check(); return; }
      on = next.on;
      layer.hidden = !on;
      clearTimeout(timer);
      moving?.cancel();
      moving = null;
      perch = rival = bully = null;
      busy = false;
      mover.classList.remove('gone');
      feel(null);
      if (on) { dress(false); wait(next.delay); }
    }
  };
  return self;
}
