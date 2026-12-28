// Made-up records only: eight weeks on the app's own test plan. Usage: node make-state.mjs APP_FOLDER > state.json
const app = process.argv[2];
const {emptyState, addDays} = await import(app + '/core.js');
const {addTaper} = await import(app + '/v-taper.js');
let n = 0;
const {state} = addTaper(emptyState(), () => 'made-up-' + (++n));
for (const t of state.templates) state.assignments[t.day] = t.id;
let id = 0;
for (let w = 0; w < 8; w++) for (const t of state.templates) {
  if (w === 7 && t === state.templates[3]) continue;            // this week: the last workout is still open
  const date = addDays('2026-11-02', w * 7 + Number(t.day));
  t.exercises.forEach((e, i) => {
    if (w === 7 && t === state.templates[1] && i === t.exercises.length - 1) return; // and one exercise was skipped
    const base = 10 + ((i * 7 + Number(t.day) * 5) % 9) * 2.5;
    let kg = base + Math.floor(w / (2 + i % 3)) * 2.5, reps = 8 + Math.floor(w / 3) + (i % 4 === 1 && w > 5 ? -3 : 0);
    if (t === state.templates[0] && i === 1) { kg = [46,46,47.5,47.5,46,45,45,44][w]; reps = 8; }  // a falling lift
    if (t === state.templates[2] && i === 3) { kg = base + (w > 4 ? 2.5 : 0); reps = w > 4 ? 7 : 11; } // mixed
    for (let s = 1; s <= e.sets; s++) state.logs.push({id:'s' + (++id), date, templateId:t.id, exerciseIndex:i, set:s, kg, reps, rpe:8, rest:90, notes:'', tempo:''});
  });
}
for (let d = 0; d < 56; d++) {
  const date = addDays('2026-11-02', d);
  if (d % 7 < 3 && !(d >= 28 && d < 35)) state.metrics.push({date, weight:Math.round((78.4 - d * 0.027 + (d % 3) * 0.15) * 10) / 10}); // one week without weigh-ins
}
process.stdout.write(JSON.stringify(state));
