// Compares two workout exports and reports the differences. It only reads the two objects it is given:
// no storage, no network, no merge. Decision: docs/decisions/2026-12-26-optional-two-way-sync.md, step S1.
import { DAY_NAMES, emptyState, validateBackup } from './core.js';

export const KINDS = { set: 'Saved sets', workout: 'Workouts', schedule: 'Weekly schedule', active: 'Active sets',
  checkin: 'Check-ins', symptom: 'Symptom entries', clearance: 'Clearances', link: 'Exercise links',
  step: 'Weight increments', setting: 'Training settings' };
export const STATUSES = ['same', 'different', 'otherId', 'unclear', 'onlyA', 'onlyB'];

const plain = value => !!value && typeof value === 'object' && !Array.isArray(value);
const blank = value => value === undefined || value === null || value === '';
// Text that is equal for equal content: key order and empty optional fields do not count as differences.
export function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (!plain(value)) return JSON.stringify(value ?? null);
  const keys = Object.keys(value).filter(key => !blank(value[key])).sort();
  return `{${keys.map(key => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
}
const without = (value, ...keys) => Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));

// The workout part of a plain, rescue or already decrypted combined export.
export function workoutPart(doc) {
  if (!plain(doc)) throw Error('This is not a FitnessPilot workout export.');
  let state = doc;
  if (doc.format === 'fitnesspilot-raw-v1') {
    if (typeof doc.workout !== 'string') throw Error('This rescue file has no workout records.');
    try { state = JSON.parse(doc.workout); }
    catch { throw Error('The workout records in this rescue file are damaged and cannot be read.'); }
  } else if (doc.format !== undefined) throw Error('This file type cannot be compared.');
  if (!plain(state) || state.version !== 1 || !['templates', 'logs', 'metrics'].every(key => Array.isArray(state[key])))
    throw Error('This is not a FitnessPilot workout export.');
  return state;
}

// Every record on its own, checked by the app's own rules, so one damaged record cannot hide the others.
export function readRecords(state) {
  const records = [], damaged = [], workouts = new Map(), seen = new Set();
  function add(kind, where, part, describe) {
    try {
      validateBackup({ ...emptyState(), ...part });
      const record = { kind, ...describe() }, id = `${kind}|${record.key}`;
      if (seen.has(id)) throw Error('Recorded more than once in this file.');
      seen.add(id);
      records.push(record);
      return true;
    } catch (error) {
      damaged.push({ kind, where, reason: error instanceof TypeError ? 'This record cannot be read.' : error.message });
      return false;
    }
  }
  const list = (key, kind) => {
    if (state[key] === undefined || Array.isArray(state[key])) return state[key] ?? [];
    damaged.push({ kind, where: 'whole list', reason: 'This list cannot be read.' });
    return [];
  };
  const entries = (key, kind) => {
    if (state[key] === undefined || plain(state[key])) return Object.entries(state[key] ?? {});
    damaged.push({ kind, where: 'whole list', reason: 'This list cannot be read.' });
    return [];
  };
  const used = id => workouts.has(id) ? [workouts.get(id).template] : [];
  const same = id => blank(id) ? '' : workouts.get(id).content; // What a workout contains, whatever its ID.
  const exercise = (id, index) => workouts.get(id).template.exercises[index];
  const lift = (id, index) => `${exercise(id, index).name} · ${workouts.get(id).template.name}`;
  const split = key => [key.slice(0, key.lastIndexOf('|')), Number(key.slice(key.lastIndexOf('|') + 1))];

  state.templates.forEach((t, i) => {
    const content = () => stable({ name: t.name, exercises: t.exercises });
    if (add('workout', `number ${i + 1}`, { templates: [t] }, () => ({ key: t.id, alt: content(), label: t.name,
      value: without(t, 'id') }))) workouts.set(t.id, { template: t, content: content() });
  });
  state.logs.forEach((l, i) => add('set', `number ${i + 1}${typeof l?.date === 'string' ? `, ${l.date}` : ''}`,
    { templates: used(l?.templateId), logs: [l] }, () => {
      const ex = exercise(l.templateId, l.exerciseIndex), name = l.exerciseName ?? ex.name;
      return { key: `${l.date}|${l.templateId}|${l.exerciseIndex}|${l.set}`, date: l.date,
        session: workouts.get(l.templateId).template.name,
        alt: stable([l.date, name.trim().toLowerCase(), ex.repUnit, l.set]), label: `${name} · set ${l.set}`,
        value: { ...without(l, 'id', 'date', 'templateId', 'exerciseIndex', 'set'), exerciseName: name,
          muscle: l.muscle ?? ex.muscle } };
    }));
  for (const [day, id] of entries('assignments', 'schedule')) if (id !== null) {
    add('schedule', DAY_NAMES[day] ?? day, { templates: used(id), assignments: { [day]: id } }, () => ({ key: day,
      label: DAY_NAMES[day], value: { workout: id }, content: same(id), shown: { workout: workouts.get(id).template.name } }));
  }
  for (const [field, kind] of [['activeSets', 'active'], ['exerciseStepsKg', 'step']]) for (const [key, count] of entries(field, kind)) {
    const [id, index] = split(key);
    add(kind, key, { templates: used(id), [field]: { [key]: count } }, () => ({ key, alt: stable([same(id), index]),
      label: lift(id, index), value: kind === 'active' ? { sets: count } : { kg: count } }));
  }
  state.metrics.forEach((m, i) => add('checkin', `number ${i + 1}`, { metrics: [m] }, () =>
    ({ key: m.date, date: m.date, label: m.date, value: without(m, 'date') })));
  list('symptomLogs', 'symptom').forEach((s, i) => add('symptom', `number ${i + 1}`,
    { templates: used(s?.templateId), symptomLogs: [s] }, () => ({
    key: stable([s.date, s.timepoint, s.templateId, s.exerciseIndex]),
    alt: stable([s.date, s.timepoint, same(s.templateId), s.exerciseIndex]),
    date: s.date, label: `${s.date} · ${s.timepoint.replaceAll('_', ' ')}` + (blank(s.templateId) ? '' :
      ` · ${blank(s.exerciseIndex) ? workouts.get(s.templateId).template.name : lift(s.templateId, s.exerciseIndex)}`),
    value: without(s, 'id', 'date', 'timepoint', 'templateId', 'exerciseIndex') })));
  list('exerciseClearances', 'clearance').forEach((c, i) => add('clearance', `number ${i + 1}`,
    { templates: used(c?.templateId), exerciseClearances: [c] }, () => ({ key: c.id, date: c.clearedDate,
      alt: stable([same(c.templateId), c.exerciseIndex, c.clearedDate]), label: lift(c.templateId, c.exerciseIndex),
      value: { ...without(c, 'id', 'templateId'), workout: c.templateId }, content: same(c.templateId),
      shown: { workout: workouts.get(c.templateId).template.name } })));
  list('exerciseEquivalences', 'link').forEach((e, i) => add('link', `number ${i + 1}`,
    { templates: [...new Set([...used(e?.from?.templateId), ...used(e?.to?.templateId)])], exerciseEquivalences: [e] }, () => ({
      key: stable([e.from.templateId, e.from.exerciseIndex]), alt: stable([same(e.from.templateId), e.from.exerciseIndex]),
      label: lift(e.from.templateId, e.from.exerciseIndex), content: stable([same(e.to.templateId), e.to.exerciseIndex]),
      value: { ...without(e, 'id', 'from'), to: stable([e.to.templateId, e.to.exerciseIndex]) },
      shown: { to: lift(e.to.templateId, e.to.exerciseIndex) } })));
  for (const [key, label] of [['strengthJourneyStartDate', 'Journey start date'], ['progressionStepKg', 'General weight increment']])
    if (state[key] !== undefined) add('setting', label, { [key]: state[key] }, () => ({ key, label, value: { value: state[key] } }));

  // Some rules span several records, such as exercise links that form a loop.
  let problem = null;
  if (!damaged.length) try { validateBackup(state); } catch (error) { problem = error.message; }
  return { records, damaged, problem };
}

function differences(a, b) {
  return [...new Set([...Object.keys(a.value), ...Object.keys(b.value)])]
    .filter(field => stable(blank(a.value[field]) ? null : a.value[field]) !== stable(blank(b.value[field]) ? null : b.value[field]))
    .map(field => ({ field, a: a.shown?.[field] ?? a.value[field], b: b.shown?.[field] ?? b.value[field] }));
}
// Records that name a workout: a different ID for the same workout is not a different value.
function compare(a, b) {
  const all = differences(a, b), names = { schedule: 'workout', clearance: 'workout', link: 'to' }[a.kind];
  const diffs = a.content !== undefined && a.content === b.content ? all.filter(d => d.field !== names) : all;
  return { diffs, otherId: diffs.length < all.length };
}

export function compareExports(stateA, stateB) {
  const a = readRecords(stateA), b = readRecords(stateB), rows = [];
  const row = (status, one, two, diffs = []) => {
    const { kind, label, date, session } = one ?? two;
    rows.push({ kind, status, label, date, session, sessionB: two?.session, side: one ? (two ? null : 'a') : 'b', diffs });
  };
  // 1. The same record name on both sides.
  const inB = new Map(b.records.map(r => [`${r.kind}|${r.key}`, r])), restA = [];
  for (const one of a.records) {
    const id = `${one.kind}|${one.key}`, two = inB.get(id);
    if (!two) { restA.push(one); continue; }
    inB.delete(id);
    const { diffs, otherId } = compare(one, two);
    row(diffs.length ? 'different' : otherId ? 'otherId' : 'same', one, two, diffs);
  }
  // 2. What is left may be the same thing saved under another ID. Pair it only when there is exactly one candidate.
  const groups = new Map();
  const group = (r, side) => {
    const id = r.alt === undefined ? `${r.kind}|only|${side}|${r.key}` : `${r.kind}|${r.alt}`;
    if (!groups.has(id)) groups.set(id, { a: [], b: [] });
    groups.get(id)[side].push(r);
  };
  restA.forEach(r => group(r, 'a'));
  [...inB.values()].forEach(r => group(r, 'b'));
  for (const { a: left, b: right } of groups.values()) {
    if (left.length === 1 && right.length === 1) row('otherId', left[0], right[0], compare(left[0], right[0]).diffs);
    else {
      left.forEach(r => row(right.length ? 'unclear' : 'onlyA', r, null));
      right.forEach(r => row(left.length ? 'unclear' : 'onlyB', null, r));
    }
  }
  const zero = () => ({ a: 0, b: 0, ...Object.fromEntries(STATUSES.map(s => [s, 0])) });
  const totals = Object.fromEntries(Object.keys(KINDS).map(kind => [kind, zero()]));
  for (const [side, file] of [['a', a], ['b', b]]) for (const r of file.records) totals[r.kind][side]++;
  for (const r of rows) totals[r.kind][r.status]++;
  const summary = file => ({ damaged: file.damaged, problem: file.problem });
  return { a: summary(a), b: summary(b), totals, rows: rows.sort((x, y) => (y.date ?? '').localeCompare(x.date ?? '')),
    identical: rows.every(r => r.status === 'same') && ![a, b].some(f => f.damaged.length || f.problem) };
}
