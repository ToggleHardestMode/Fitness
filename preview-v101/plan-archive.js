// Which saved workouts the lists leave out. A display setting only: workouts, sets, history and backups are never changed here.
import { RECOVERY_UL_CSV, UNIFIED_UL_CSV, parseWorkouts } from './core.js';
import { V101_CSV, V101_VERSION } from './v101-data.js';
import { V102_CSV, V102_VERSION } from './v102-data.js';
import { V103_CSV, V103_VERSION } from './v103-data.js';

export const ARCHIVE_KEY = 'fitnesspilot.preview.v101.ui.plan-archive.v1';
const versions = new Set([V101_VERSION, V102_VERSION, V103_VERSION].flatMap(v => [v, 'Return 1 set of ' + v]));
// Plans added from a file, and the two UL plans, carry no version, so they are known by name.
const names = new Set([V101_CSV, V102_CSV, V103_CSV, RECOVERY_UL_CSV, UNIFIED_UL_CSV].flatMap(csv => parseWorkouts(csv).map(w => w.name)));
// Coverage-First copies of those are renamed the way return-coverage.js names them.
const suffix = ' · Return 1 set';
const copies = new Set([...names].map(name => name.slice(0, 60 - suffix.length) + suffix));
export const isOlderPlan = t => !t.sourceVersion ? names.has(t.name) :
  versions.has(t.sourceVersion) || (t.sourceVersion === 'Return 1 set of Unversioned' && copies.has(t.name));

const ids = value => Array.isArray(value) ? value.filter(id => typeof id === 'string') : [];
export function readArchive(storage) {
  try {
    const saved = JSON.parse(storage.getItem(ARCHIVE_KEY));
    return {show:ids(saved?.show), hide:ids(saved?.hide)};
  } catch { return {show:[], hide:[]}; }
}
// A choice wins over the default. Choices for workouts that no longer exist are dropped.
export function moveWorkouts(storage, state, workoutIds, toArchive) {
  const {show, hide} = readArchive(storage), moved = new Set(workoutIds), known = new Set(state.templates.map(t => t.id));
  const keep = list => list.filter(id => known.has(id) && !moved.has(id)), add = [...moved].filter(id => known.has(id));
  const next = toArchive ? {show:keep(show), hide:[...keep(hide), ...add]} : {show:[...keep(show), ...add], hide:keep(hide)};
  try { storage.setItem(ARCHIVE_KEY, JSON.stringify(next)); }
  catch { throw Error('Could not save the archive setting. Nothing changed.'); }
  return next;
}
// A workout on the weekly schedule is in use, so it is never archived.
export function archivedIds(state, {show, hide}) {
  const scheduled = new Set(Object.values(state.assignments));
  return new Set(state.templates.filter(t => !scheduled.has(t.id) && !show.includes(t.id) && (hide.includes(t.id) || isOlderPlan(t))).map(t => t.id));
}
// Lists for one day also keep the open workout and anything already recorded that day.
export function listedWorkouts(state, archived, date, selected) {
  const used = new Set([...state.logs, ...(state.symptomLogs ?? [])].filter(l => l.date === date).map(l => l.templateId));
  return state.templates.filter(t => !archived.has(t.id) || t.id === selected || used.has(t.id));
}
