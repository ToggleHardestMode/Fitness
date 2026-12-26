// Optional starter. Planning metadata stays outside stored exercises and backups.
import { DAYS, addWorkouts, parseWorkouts } from './core.js';

const version = 'V10.4 V-taper';
const move = (name, muscle, sets, ceiling, min, max, rest, assists = []) =>
  ({ name, muscle, sets, ceiling, min, max, rest, assists });
const press = ['Front Delts', 'Triceps'];
const row = ['Upper Back', 'Rear Delts', 'Biceps'];
const highRow = move('Chest-supported DB high row · upper ribs', 'Upper Back', 2, 2, 10, 15, 120, ['Rear Delts', 'Biceps']);
const reverseFly = move('Chest-supported DB reverse fly', 'Rear Delts', 2, 2, 12, 20, 90, ['Upper Back']);
const lateral = move('Lean-in DB lateral raise · per arm', 'Side Delts', 2, 3, 12, 20, 90);
const slider = move('Partial slider hamstring curl', 'Hamstrings', 2, 3, 8, 12, 120, ['Glutes']);

export const taperDays = [
  {day:0, label:'Upper A', focus:'Lat width', moves:[
    move('Chest-supported DB row · pull toward hips', 'Lats', 2, 3, 8, 12, 150, row),
    move('Flat DB bench press', 'Chest', 2, 3, 8, 12, 180, press),
    move('Neutral close-grip lat pulldown', 'Lats', 2, 2, 8, 12, 120, ['Biceps']),
    move('Low-incline DB press · 15–20°', 'Chest', 2, 2, 8, 12, 150, press),
    highRow, lateral, reverseFly,
    move('Incline DB supinating curl', 'Biceps', 1, 1, 10, 15, 120),
    move('Lying DB triceps extension', 'Triceps', 1, 2, 10, 15, 120)
  ]},
  {day:1, label:'Lower A', focus:'Quads & control', pt:true, moves:[
    move('Heel-elevated goblet squat', 'Quads', 2, 2, 8, 12, 150, ['Glutes']),
    move('Front-foot-elevated DB split squat · per leg', 'Quads', 2, 2, 8, 10, 180, ['Glutes']),
    move('DB hip thrust', 'Glutes', 2, 2, 10, 15, 120),
    {...slider, sets:0},
    move('Standing DB calf raise', 'Calves', 2, 3, 12, 20, 90),
    move('Bird dog · per side', 'Core', 2, 2, 5, 8, 60)
  ]},
  {day:3, label:'Upper B', focus:'Upper back & shoulders', moves:[
    highRow,
    move('Incline DB press · 25–30°', 'Chest', 2, 3, 8, 12, 180, press),
    move('Bench-supported DB lat row · per arm', 'Lats', 2, 3, 8, 12, 150, row),
    move('Back-supported DB shoulder press', 'Front Delts', 2, 2, 8, 12, 150, ['Side Delts', 'Triceps']),
    move('Half-kneeling lat pulldown · per arm', 'Lats', 2, 2, 10, 12, 120, ['Biceps']),
    {...lateral, ceiling:4}, reverseFly,
    move('Back-supported overhead DB triceps extension', 'Triceps', 1, 1, 10, 15, 120),
    move('DB preacher hammer curl · per arm', 'Biceps', 1, 1, 10, 15, 120)
  ]},
  {day:4, label:'Lower B', focus:'Glutes & hamstrings', pt:true, moves:[
    move('Bulgarian split squat · per leg', 'Quads', 2, 2, 8, 10, 180, ['Glutes']),
    move('Single-leg DB hip thrust · per leg', 'Glutes', 2, 2, 10, 15, 120),
    slider, move('Supported standing DB calf raise', 'Calves', 2, 3, 12, 20, 90),
    {...move('Modified side plank · per side', 'Core', 1, 1, 15, 30, 60), repUnit:'seconds_per_side'}
  ]}
];

export const taperMoves = taperDays.flatMap(d => d.moves);
export const regions = ['Lats', 'Upper Back', 'Rear Delts', 'Side Delts', 'Chest', 'Front Delts',
  'Biceps', 'Triceps', 'Quads', 'Hamstrings', 'Glutes', 'Calves', 'Core'];
export const priorities = regions.slice(0, 3);
export const musclesOf = m => [m.muscle, ...m.assists];

export function volume(rows) {
  const result = Object.fromEntries(regions.map(r => [r, {direct:0, indirect:0, total:0}]));
  for (const {move, count} of rows) {
    result[move.muscle].direct += count;
    for (const region of move.assists) result[region].indirect += count / 2;
  }
  for (const r of Object.values(result)) r.total = r.direct + r.indirect;
  return result;
}

const starters = taperDays.map(({day, label, pt, moves}) => ({
  day, name:version + ' · ' + label + (pt ? ' [PT Review]' : ''), sourceVersion:version,
  requiresClinicalReview:!!pt,
  equipmentNote:'Record kg per dumbbell or the cable stack reading. Count both sides as one set. Use 0 kg for bodyweight.',
  exercises:moves.filter(m => m.sets).map(({assists, ceiling, ...e}) => ({
    ...e, name:e.name + (pt ? ' [PT]' : ''),
    sourceNote:(pt ? 'Use only individually cleared movements and doses. ' : '') +
      (e.repUnit ? 'Record seconds per side.' : 'Finish with 2–3 clean reps left.') +
      (ceiling > e.sets ? ' Optional ceiling ' + ceiling + ' sets.' : '')
  }))
}));

// An edited copy never inherits the reference plan's overlap weights.
const signature = t => JSON.stringify([t.name, t.day, t.sourceVersion, t.requiresClinicalReview,
  t.exercises.map(e => [e.name, e.muscle, e.sets, e.min, e.max, e.rest, e.repUnit, e.setTargets, e.sourceNote])]);
const originals = new Map(starters.map((t, i) => [signature(t), taperDays[i].moves.filter(m => m.sets)]));
// Extra sets up to a lift's own limit keep the plan's details. PT-review workouts must match exactly.
export function mappedMoves(t) {
  if (t?.sourceVersion !== version) return undefined;
  const start = starters.find(s => s.name === t.name), moves = taperDays[starters.indexOf(start)]?.moves.filter(m => m.sets);
  if (!start || t.exercises.length !== moves.length) return undefined;
  const within = !start.requiresClinicalReview && t.exercises.every((e, i) =>
    Number.isInteger(e.sets) && e.sets >= moves[i].sets && e.sets <= moves[i].ceiling);
  return originals.get(signature(within ? {...t, exercises:t.exercises.map((e, i) => ({...e, sets:moves[i].sets}))} : t));
}

// A V10.4 workout already in the library, with or without extra sets, is never added twice.
export const notInstalled = (state, workouts) => workouts.filter(w => !mappedMoves(w) ||
  !state.templates.some(t => t.name === w.name && mappedMoves(t)));

// Names the version only while the weekly schedule uses it.
export const taperLabel = state =>
  state.templates.some(t => mappedMoves(t) && Object.values(state.assignments).includes(t.id)) ? version : 'V-taper';

// The same plan as a spreadsheet. The import reads units from the exercise name, so timed holds carry them there.
export const taperCsv = () => [['day','workout','exercise','muscle','sets','rep_min','rep_max','rest_seconds','equipment','source_note'],
  ...starters.flatMap(t => t.exercises.map(e => [DAYS[t.day], t.name, e.name + (e.repUnit ? ' (seconds/side)' : ''), e.muscle, e.sets, e.min, e.max,
    e.rest, t.equipmentNote, e.sourceNote]))
].map(row => row.map(value => /[",\n]/.test(value) ? '"' + String(value).replaceAll('"', '""') + '"' : value).join(',')).join('\r\n') + '\r\n';

// An unedited V10.4 file is the same plan, so it comes back with its muscle details. Any edit keeps it an ordinary workout.
export function restoreTaper(workouts) {
  const files = parseWorkouts(taperCsv()).map(w => JSON.stringify(w));
  return workouts.map(w => { const i = files.indexOf(JSON.stringify(w)); return i < 0 ? w : structuredClone(starters[i]); });
}

export function addTaper(state, makeId) {
  const missing = notInstalled(state, starters), result = addWorkouts(state, missing, false, makeId);
  result.skipped += starters.length - missing.length;
  if (!starters.every(t => result.state.templates.some(saved => saved.day === t.day && mappedMoves(saved))))
    throw Error('A matching workout has different metadata. Check your saved versions before importing.');
  return result;
}
