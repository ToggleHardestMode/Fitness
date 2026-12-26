// Which saved workouts the lists leave out. A display setting only: workouts, sets, history and backups are never changed here.
import { RECOVERY_UL_CSV, STARTER_CSV, UNIFIED_UL_CSV, parseWorkouts } from './core.js';
import { V101_CSV, V101_VERSION } from './v101-data.js';
import { V102_CSV, V102_VERSION } from './v102-data.js';
import { V103_CSV, V103_VERSION } from './v103-data.js';

export const ARCHIVE_KEY = 'fitnesspilot.preview.v101.ui.plan-archive.v1';
// "History only" marks workouts that exist just to hold recovered past sets.
const versions = new Set([V101_VERSION, V102_VERSION, V103_VERSION, 'History only']);
// Plans added from a file, and the two UL plans, carry no version, so they are known by name.
const names = new Set([V101_CSV, V102_CSV, V103_CSV, RECOVERY_UL_CSV, UNIFIED_UL_CSV].flatMap(csv => parseWorkouts(csv).map(w => w.name)));
// The first starter plan has everyday names such as "Upper A", so its exercises must match too.
const starters = new Map(parseWorkouts(STARTER_CSV).map(w => [w.name, w.exercises.map(e => e.name)]));
const isStarter = (name, list) => !!starters.get(name) && list.length > 0 && list.every(e => starters.get(name).includes(e.name));
// Return-to-training copies ("Return 25%", "Return 1 set") follow the plan they came from. Long names were cut to fit 60 characters.
export function isOlderPlan(t) {
  const source = /^Return (?:\d+%|1 set) of (.+)$/.exec(t.sourceVersion ?? '')?.[1];
  if (!source) return t.sourceVersion ? versions.has(t.sourceVersion) :
    names.has(t.name) || (isStarter(t.name, t.exercises) && t.exercises.length === starters.get(t.name).length);
  if (source !== 'Unversioned') return versions.has(source);
  const at = t.name.lastIndexOf(' · Return '), base = t.name.slice(0, at);
  return at > 0 && ([...names].some(name => name.slice(0, 60 - (t.name.length - at)) === base) || isStarter(base, t.exercises));
}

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
