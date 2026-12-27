import {activeSetKey} from "./active-sets.js";
import {getExerciseJourney} from "./strength-journey.js";
import {nextExercise, syncNote} from "./sync-safety.js";
import {renderStrengthJourney} from "./strength-journey-visual.js";

const esc = value => String(value ?? "").replace(/[&<>"']/g,
  mark => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[mark]));
const fmt = value => Number(value).toLocaleString("en-SG",{maximumFractionDigits:2});

// Dashboard layout is isolated from the existing Train target workflow.
export function strengthDashboard(state, selectedIndex = 0, options = {}) {
  return renderStrengthJourney(state, selectedIndex, options);
}

function targetComparison(plan, journey) {
  const prior = journey.sessions.find(session => session.date === plan.priorDate);
  const suggest = plan.status === "rep" || plan.status === "load";
  if (!prior || !plan.targets.length || (!suggest && plan.status !== "hold")) return "";
  // Holds carry repeat values internally. Show only the saved evidence in that case.
  const rows = plan.targets.map(target => {
    const saved = prior.sets.find(row => row.set === target.set);
    if (!saved) return "";
    const effort = Number.isFinite(saved.rpe) ? "RPE " + fmt(saved.rpe) : "Unrated";
    const previous = fmt(saved.kg) + " kg × " + saved.reps;
    const start = '<tr><th scope="row">' + saved.set + '</th><td>' + previous;
    if (!suggest) return start + '</td><td>' + effort + '</td></tr>';
    const reps = target.reps - saved.reps;
    const change = plan.status === "load" ? "+" + fmt(target.kg - saved.kg) + " kg" :
      reps === 0 ? "Same" : (reps > 0 ? "+" : "−") + Math.abs(reps) + (Math.abs(reps) === 1 ? " rep" : " reps");
    return start + '<small>' + effort + '</small></td><td>' + fmt(target.kg) + ' kg × ' +
      target.reps + '<small>' + change + '</small></td></tr>';
  }).join("");
  return '<table class="strength-target-table"><caption>Previous workout · ' + esc(prior.date) +
    '</caption><thead><tr><th scope="col">Set</th><th scope="col">Previous</th><th scope="col">' +
    (suggest ? 'Suggested' : 'Effort') + '</th></tr></thead><tbody>' + rows + '</tbody></table>';
}

export function strengthNextSession(state, selection, plan = nextExercise(state,selection)) {
  const journey = getExerciseJourney(state,selection.templateId,selection.exerciseIndex);
  const key = activeSetKey(selection.templateId, selection.exerciseIndex);
  const step = state.exerciseStepsKg?.[key] ?? "";
  const fallback = state.progressionStepKg == null ? "hold weight" :
    "use your previous default of " + fmt(state.progressionStepKg) + " kg";
  const title = plan.status === "rep" ? "Add reps at the same weight" :
    plan.status === "load" ? "Increase weight and reset reps" :
    plan.status === "hold" ? "Hold progression" :
    plan.status === "sync-wait" ? "Targets are paused" : "No suggested increase";
  return '<section id="strength-target" class="strength-target" aria-label="Next session targets" tabindex="-1">' +
    '<h3>' + title + '</h3><p class="hint">For ' + esc(selection.date) +
    ' · ' + plan.sampleSessions + ' earlier session' + (plan.sampleSessions === 1 ? '' : 's') + '</p>' + syncNote() +
    (plan.reference ? '' : '<p class="strength-reason">' + esc(plan.reason) + '</p>') +
    targetComparison(plan, journey) +
    (plan.status === "rep" ? '<details class="strength-rule"><summary>When to add weight</summary>' +
      '<p>Reach the top of each active set’s range at the same weight in two consecutive sessions. ' +
      'Both need controlled form, RPE 8 or lower, no “too hard” ratings and clear symptom checks. ' +
      'Recovery must be 4–5 on the workout date and an increment must be set. ' +
      'Symptoms since your last session, or a break of more than 21 days, stop any increase.</p></details>' : '') +
    (plan.status === "rep" || plan.status === "load" ?
      '<p class="hint">Only saved sets count. <a href="#sets-form">Back to logging</a></p>' : '') +
    (plan.reference ? '<p class="hint"><strong>Linked earlier history (reference only):</strong> ' +
      esc(plan.reference.exerciseName) + ' · ' + esc(plan.reference.date) + ' · ' + fmt(plan.reference.kg) +
      ' kg × ' + plan.reference.reps + ' reps. Choose a trial weight manually.</p>' : '') +
    '<div class="strength-calibration">All history · ' + journey.calibrated.sessions +
    ' saved session' + (journey.calibrated.sessions === 1 ? '' : 's') + ' · ' + journey.calibrated.ratedSets + '/' +
    journey.calibrated.totalSets + ' sets rated for effort</div>' +
    '<form id="strength-step-form"><label class="form-label" for="strength-step">Smallest increment for ' +
    esc(journey.exercise.name) + ' (kg)</label>' +
    '<p class="hint">Enter 0.01–4 kg in the same units as your set. Leave blank to ' + fallback + '.</p>' +
    '<div class="strength-step-row"><input class="field" type="number" min="0.01" max="4" step="0.01" ' +
    'inputmode="decimal" id="strength-step" name="step" value="' + esc(step) + '">' +
    '<button class="btn secondary" type="submit">Save increment</button></div>' +
    '</form><p class="hint">The increment only informs a suggested load, never pre-fills or saves your workout. ' +
    'Progression requires completed before/after/next-day observations, current recovery and appropriate effort. ' +
    '[PT Review] restrictions remain unchanged.</p></section>';
}


// Entire selected workout, not just the currently focused exercise.
// A suggested target is read-only and never becomes a saved workout set.
export function strengthWorkoutDay(state, {templateId, date}) {
  const template = (state.templates || []).find(item => item.id === templateId);
  if (!template) return '';
  const rows = template.exercises.map((exercise, exerciseIndex) => {
    const plan = nextExercise(state, {templateId, exerciseIndex, date});
    const safeTarget = plan.status === 'rep' || plan.status === 'load';
    const target = safeTarget
      ? plan.targets.map(set => 'Set ' + set.set + ': ' + fmt(set.kg) + ' kg × ' +
          set.reps + ' reps').join(' · ')
      : plan.status === 'timed' ? 'Record actual seconds per side'
      : plan.status === 'sync-wait' ? 'No target until this device has synced'
      : plan.status === 'pt-review' || plan.status === 'symptom-review'
        ? 'On hold — review first'
        : plan.status === 'hold' ? 'Repeat or adjust manually; no increase'
        : 'Choose a trial load manually';
    const outcome = plan.status === 'load' ? 'Possible weight increase' :
      plan.status === 'rep' ? 'Possible rep increase' :
      plan.status === 'pt-review' ? 'PT review required' :
      plan.status === 'symptom-review' ? 'Symptom review required' :
      plan.status === 'sync-wait' ? 'Targets are paused' :
      plan.status === 'hold' ? 'Hold / repeat' :
      plan.status === 'timed' ? 'Timed exercise' : 'No comparable history';
    return '<tr><th scope="row">' + esc(exercise.name) +
      '</th><td><strong>' + esc(outcome) + '</strong><small>' +
      esc(target) + '</small></td><td><details><summary>Why?</summary><p>' +
      esc(plan.reason) + '</p></details></td></tr>';
  }).join('');
  return '<details class="card fp-workout-next" aria-label="Full workout next-session guide">' +
    '<summary><strong>Next-session guide · all exercises</strong><span>' +
    template.exercises.length + ' exercises · ' + esc(template.name) + '</span></summary>' +
    '<p class="hint">For ' + esc(date) + ' · Nothing here is automatically saved or counted as completed.</p>' + syncNote() +
    '<div class="fp-workout-next-scroll"><table><thead><tr><th>Exercise</th>' +
    '<th>Next attempt</th><th>Reason</th></tr></thead><tbody>' + rows +
    '</tbody></table></div>' +
    '<p class="hint">Suggestions use this plan’s completed comparable sets and recorded recovery. ' +
    'Only explicitly owner-linked earlier exercise history is shown as a reference, ' +
    'not automatic permission to increase weight. If you did not complete a movement, skip it.</p></details>';
}
