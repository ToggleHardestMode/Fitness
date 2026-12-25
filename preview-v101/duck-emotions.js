// Cosmetic only: wandering ducks bump, react and sometimes fight. Nothing here reads or writes a workout record.
import { sprite } from './finish-duck.js';

export const EMOTION_KEY = 'fitnesspilot.preview.v101.ui.duck-emotions.v1';
export const EMOTIONS = [['fights', 'Faces and fights'], ['faces', 'Faces, no fights'], ['off', 'Off']];
export const EMOTION_LIMIT = 12; // Faces and collisions cost more than walking, so fewer ducks come out.
export function readEmotions(storage) {
  try {
    const saved = storage.getItem(EMOTION_KEY);
    return EMOTIONS.some(([id]) => id === saved) ? saved : 'fights';
  } catch { return 'fights'; }
}
export function saveEmotions(storage, value) {
  if (!EMOTIONS.some(([id]) => id === value)) throw Error('Choose a listed duck emotion setting.');
  try { storage.setItem(EMOTION_KEY, value); }
  catch { throw Error('Could not save the duck emotions setting. Nothing changed.'); }
}
export const emotionPicker = value => `<label class="duck-picker"><span class="form-label">Emotions</span><select class="field" id="duck-emotions">${
  EMOTIONS.map(([id, name]) => `<option value="${id}" ${id === value ? 'selected' : ''}>${name}</option>`).join('')}</select></label>`;

// Each duck rolls once per bump. Percentages; the last one takes whatever is left.
export const ODDS = [['Angry', 40], ['Shock', 25], ['Scared', 20], ['Annoyed', 15]];
export function rollEmotion(random = Math.random()) {
  let left = random * 100;
  for (const [kind, share] of ODDS) {
    if (left < share) return kind;
    left -= share;
  }
  return 'Annoyed';
}

// Rows of the face sheets. Only the eye, brow and beak change; the duck keeps its size.
export const FACES = ['Annoyed', 'Angry', 'Furious', 'Shock', 'Scared', 'Dizzy', 'Cry', 'Smug', 'Sulk', 'Love'];

const REACH = 26, HUGS = 0.18;

// Watches the flock for bumps and runs one fight at a time.
export function createReferee(flock, busyPage) {
  let mode = 'off', ticker = 0, fight = null;
  const cloudLayer = Object.assign(document.createElement('div'), { className: 'roam-top' });
  cloudLayer.setAttribute('aria-hidden', 'true');

  function stop() {
    if (!fight) return;
    const { pair, timers } = fight;
    fight = null;
    timers.forEach(clearTimeout);
    cloudLayer.replaceChildren();
    pair.forEach(duck => duck.release(null, 200));
  }
  function start(a, b) {
    const at = a.ground(), other = b.ground();
    if (!at || !other) return;
    const middle = Math.min(innerWidth - 88, Math.max(88, (at.x + other.x) / 2)), pair = at.x <= other.x ? [a, b] : [b, a];
    const later = (ms, act) => fight.timers.push(setTimeout(act, ms));
    fight = { pair, timers: [] };
    pair[0].squareUp(middle - 20, 1);
    pair[1].squareUp(middle + 20, -1);
    later(1200, () => {
      pair.forEach(duck => duck.vanish(true));
      const cloud = sprite('brawl', 5 / 3);
      cloud.style.left = middle - 85 + 'px';
      cloud.style.top = at.y - 108 + 'px';
      cloudLayer.replaceChildren(cloud);
      for (const duck of flock) {
        const spot = pair.includes(duck) ? null : duck.ground();
        if (spot && Math.abs(spot.x - middle) < 170 && Math.abs(spot.y - at.y) < 150) duck.watch(middle);
      }
    });
    later(3400, () => {
      const [winner, loser] = Math.random() < 0.5 ? pair : [...pair].reverse(), friends = Math.random() < HUGS;
      fight = null;
      cloudLayer.replaceChildren();
      pair.forEach((duck, i) => { duck.vanish(false); duck.stand(middle + (friends ? (i ? 16 : -16) : 0)); });
      if (friends) pair.forEach(duck => duck.release('Love', 2600));
      else { winner.release('Smug', 2600); loser.fling(); }
    });
  }
  function bump(a, b) {
    const kinds = [rollEmotion(), rollEmotion()];
    a.react(kinds[0], b);
    b.react(kinds[1], a);
    if (mode === 'fights' && !fight && kinds[0] === 'Angry' && kinds[1] === 'Angry') start(a, b);
  }
  function tick() {
    if (document.hidden || busyPage()) return;
    const spots = flock.map(duck => [duck, duck.ground()]).filter(([, spot]) => spot && !spot.cool);
    if (!spots.some(([, spot]) => spot.way)) return;
    const done = new Set();
    for (const [a, p] of spots) for (const [b, q] of spots) {
      if (a === b || !p.way || p.perch !== q.perch || done.has(a) || done.has(b)) continue;
      const gap = q.x - p.x;
      if (Math.abs(gap) < REACH && Math.sign(gap) === p.way) { done.add(a).add(b); bump(a, b); }
    }
  }
  return {
    stop,
    set(next) {
      if (next === mode) return;
      stop();
      mode = next;
      clearInterval(ticker);
      if (mode === 'off') { cloudLayer.remove(); return; }
      document.body.append(cloudLayer);
      ticker = setInterval(tick, 90);
    }
  };
}
