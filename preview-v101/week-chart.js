// A small line chart for the Week tab. Tap, hover or use the arrow keys to read each point. Missing values stay blank.
import { esc } from './html.js';

const W = 340, H = 170, LEFT = 40, RIGHT = 14, TOP = 12, BOTTOM = 28;
const STEPS = [.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200];

// points: [{date, value (null when missing), text}], oldest first. Needs two values to draw a line.
export function lineChart(points, {label, nice, down = false}) {
  const values = points.map(p => p.value).filter(v => v !== null);
  if (values.length < 2) return '';
  const low = Math.min(...values), high = Math.max(...values), step = STEPS.find(s => (high - low) / s <= 3) ?? STEPS.at(-1);
  const from = Math.floor(low / step) * step, to = Math.max(Math.ceil(high / step) * step, from + step), last = points.length - 1;
  const x = i => Number((LEFT + i * (W - LEFT - RIGHT) / last).toFixed(1));
  const y = v => Number((TOP + (to - v) / (to - from) * (H - TOP - BOTTOM)).toFixed(1));
  const lines = Array.from({length:Math.round((to - from) / step) + 1}, (_, i) => from + i * step);
  const runs = points.reduce((all, p, i) => {
    if (p.value === null) all.push([]); else all.at(-1).push(x(i) + ' ' + y(p.value));
    return all;
  }, [[]]).filter(run => run.length > 1);
  const marks = points.map((p, i) => ({x:x(i), y:p.value === null ? null : y(p.value), text:p.text}));
  const shown = points.findLastIndex(p => p.value !== null);
  const dates = points.length <= 5 ? points.map((_, i) => i) : [0, Math.round(last / 2), last];
  return `<div class="wk-plot${down ? ' falling' : ''}" role="slider" tabindex="0" aria-label="${esc(label)}" aria-valuemin="1" aria-valuemax="${points.length}"
    aria-valuenow="${shown + 1}" aria-valuetext="${esc(marks[shown].text)}" data-marks="${esc(JSON.stringify(marks))}">
    <p class="wk-read">${esc(marks[shown].text)}</p><svg viewBox="0 0 ${W} ${H}" aria-hidden="true">
    ${lines.map(v => `<path class="grid" d="M${LEFT} ${y(v)}H${W - RIGHT}"/><text x="${LEFT - 7}" y="${y(v) + 4}" text-anchor="end">${Number(v.toFixed(1))}</text>`).join('')}
    ${dates.map(i => `<text x="${x(i)}" y="${H - 7}" text-anchor="${i === last ? 'end' : 'middle'}">${nice(points[i].date)}</text>`).join('')}
    ${runs.map(run => `<path class="line" d="M${run.join('L')}"/>`).join('')}
    ${marks.filter(m => m.y !== null).map(m => `<circle cx="${m.x}" cy="${m.y}" r="3.5"/>`).join('')}
    <circle class="picked" cx="${marks[shown].x}" cy="${marks[shown].y}" r="6"/></svg></div>`;
}

export const nearest = (marks, at) => marks.reduce((best, m, i) => Math.abs(m.x - at) < Math.abs(marks[best].x - at) ? i : best, 0);

function pick(plot, choose) {
  const marks = JSON.parse(plot.dataset.marks), now = Number(plot.getAttribute('aria-valuenow')) - 1;
  const i = Math.min(marks.length - 1, Math.max(0, choose(marks, now))), {x, y, text} = marks[i], dot = plot.querySelector('.picked');
  plot.setAttribute('aria-valuenow', i + 1);
  plot.setAttribute('aria-valuetext', text);
  plot.querySelector('.wk-read').textContent = text;
  dot.setAttribute('cx', x);
  dot.setAttribute('cy', y ?? 0);
  dot.classList.toggle('none', y === null);
}

const KEYS = {ArrowLeft:(_, i) => i - 1, ArrowDown:(_, i) => i - 1, ArrowRight:(_, i) => i + 1, ArrowUp:(_, i) => i + 1,
  Home:() => 0, End:marks => marks.length - 1};
export function wireCharts(root) {
  const point = event => {
    const plot = event.target.closest?.('.wk-plot');
    if (!plot || (event.type === 'pointermove' && event.pointerType !== 'mouse' && !event.buttons)) return;
    const box = plot.querySelector('svg').getBoundingClientRect();
    pick(plot, marks => nearest(marks, (event.clientX - box.left) / box.width * W));
  };
  root.addEventListener('pointerdown', point);
  root.addEventListener('pointermove', point);
  root.addEventListener('keydown', event => {
    const plot = event.target.closest?.('.wk-plot');
    if (!plot || !Object.hasOwn(KEYS, event.key)) return;
    event.preventDefault();
    pick(plot, KEYS[event.key]);
  });
}
