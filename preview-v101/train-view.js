import { expectedSetCount } from './active-sets.js';
import { activeSetsLabel, activeSetsPanel } from './active-sets-ui.js';
import { DAY_NAMES } from './core.js';
import { clearancePanel } from './exercise-clearance-ui.js';
import { equivalencePanel } from './exercise-equivalence-ui.js';
import { effortHint, effortQuickLabel } from './floating-rest.js';
import { controlledSaveLabel, EFFORT_CHOICES, effortSummary, QUICK_RPE, recordSaveLabel } from './focus-quick-entry.js';
import { workoutProgress } from './home-view.js';
import { laterDatesNote } from './batch-import.js';
import { esc } from './html.js';
import { countLabel, weightLabel } from './set-units.js';
import { repeatLastSessionSet } from './quick-repeat.js';
import { carefulState, isPaused, nextExercise } from './sync-safety.js';
import { sameNameSymptom } from './strength-journey.js';
import { strengthNextSession, strengthWorkoutDay } from './strength-journey-ui.js';
import { symptomPanel } from './symptom-ui.js';

function completedCsvPanel(pending, selected, fmt, today) {
  const later = pending ? laterDatesNote(pending.add, today) : '';
  const preview = pending
    ? '<div class="completed-csv-preview" role="status"><strong>Completed-session import preview</strong>' +
      '<p>' + pending.add.length + ' new working set(s) to add · ' + pending.skipped.length +
      ' identical set(s) already saved · dates: ' + pending.days.map(esc).join(', ') + '</p>' +
      (later ? '<p class="notice warn" id="csv-later">' + later + '</p>' : '') +
      (pending.files ? '<details class="volume-explanation" open><summary>' + pending.files.length +
        ' file(s) reviewed</summary>' + pending.files.map(file =>
        '<p>' + esc(file.name) + ' · ' + file.added + ' new · ' + file.skipped +
        ' already saved · ' + file.duplicates + ' batch duplicates</p>').join('') + '</details>' : '') +
      '<div class="completed-csv-list">' + pending.add.slice(0, 12).map(row =>
        '<div><strong>' + esc(row.date) + '</strong> · ' + esc(row.exerciseName) + ' · set ' + row.set +
        ' · ' + fmt(row.kg) + ' kg × ' + row.reps + ' reps' +
        (row.rpe == null ? '' : ' · RPE ' + fmt(row.rpe)) + '</div>').join('') + '</div>' +
      (pending.add.length > 12 ? '<p class="hint">Showing the first 12 new sets; all validated rows will be added together.</p>' : '') +
      (pending.add.length
        ? '<div class="completed-csv-review"><button class="btn secondary small-btn" type="button" ' +
          'data-action="completed-csv-backup">Download pre-import JSON backup</button>' +
          '<label><input type="checkbox" id="completed-import-backup-ack"> I saved a backup of my current workout history.</label></div>' +
          '<div class="quick-actions"><button class="btn" type="button" data-action="completed-csv-apply">Import ' +
          pending.add.length + ' completed set(s)</button>' +
          '<button class="btn secondary" type="button" data-action="completed-csv-cancel">Cancel</button></div>'
        : '<p class="hint">All completed rows already exist; no changes required.</p>' +
          '<button class="btn secondary small-btn" type="button" data-action="completed-csv-cancel">Close</button>') + '</div>'
    : '';
  return '<section class="card completed-csv-card" aria-label="Import completed workout CSV">' +
    '<div class="card-head"><div><h2>Import completed workout CSV</h2><p>Record sets you actually did on a specific date. ' +
    'This is separate from importing a workout template in Plan.</p></div></div>' +
    '<div class="quick-actions"><button class="btn secondary" type="button" data-action="completed-csv-blank" ' +
    (selected ? '' : 'disabled') + '>Download blank session CSV</button>' +
    '<button class="btn" type="button" data-action="completed-csv-pick">Choose completed CSV files</button></div>' +
    '<p class="hint">Choose a workout above to download a dated, exercise-matched worksheet. Fill kg and reps for completed sets, ' +
    'leave unperformed sets blank, then upload up to 20 CSV files here. Conflicts block the whole batch. Existing sets are never overwritten.</p>' +
    preview + '</section>';
}

function effortControls(i, score, timed, focusMode) {
  const prompt = timed ? 'How hard was the hold?' : 'How many more clean reps?';
  const choices = EFFORT_CHOICES.map(({ left, label, rpe }) => {
    const text = timed || !rpe ? label : left;
    const description = timed || !rpe ? label : `${left} left · ${label}`;
    const checked = rpe && rpe === String(score) ? ' checked' : '';
    return `<label><input type="radio" name="rir${i}" value="${left}" aria-label="${description}"${checked}>` +
      `<span>${text}</span></label>`;
  }).join('');
  const effortButtons = focusMode ? QUICK_RPE.map(value =>
    `<button class="btn secondary small-btn" type="button" data-action="quick-rpe" data-quick-rpe="${value}" ` +
    `aria-label="Set effort to ${effortQuickLabel(value)}">${effortQuickLabel(value)}</button>`).join('') : '';
  return `<fieldset class="set-effort"><legend>Set ${i + 1} · ${prompt}</legend>
    ${!timed && (focusMode || i === 0) ?
      '<p class="fp-effort-help">Two more with good form? Choose <strong>2</strong>. Unsure leaves the score blank.</p>' : ''}
    <div class="effort-options${timed ? ' timed' : ''}">${choices}</div>
    <details data-effort="${i}"><summary><span aria-live="polite">${esc(effortSummary(score))}</span></summary>
      <label class="form-label">Effort score (RPE), 1–10
        <input class="field" inputmode="decimal" type="number" min="1" max="10" step="0.5" name="rpe${i}"
          data-saved="${esc(score ?? '')}" aria-label="Set ${i + 1} effort score 1 to 10 (RPE)" value="${esc(score ?? '')}"></label>
      ${focusMode ? `<div class="v1512-quick-row">${effortButtons}</div>` : ''}
      <p class="fp-effort-help">${timed ? 'Rate the effort of the hold. Leave blank if unsure.' : esc(effortHint)}</p>
    </details></fieldset>`;
}

function setFieldsMarkup(ex, current, previous, focusMode, focusSet, plan, active) {
  const visibleSetIndices = focusMode ? [focusSet] : Array.from({ length: ex.sets }, (_, i) => i);
  return visibleSetIndices.map(i => {
    const old = current.find(l => l.set === i + 1);
    const prior = previous.find(l => l.set === i + 1);
    // Earlier numbers in the boxes of a paused lift would read as advice. They stay as text only.
    const start = old ?? (isPaused(plan) ? null : prior);
    const target = ex.setTargets?.[i] ?? { min: ex.min, max: ex.max };
    const unit = countLabel(ex), weight = weightLabel(ex);
    const goal = plan.targets.find(row => row.set === i + 1);
    const reference = !focusMode && !old && prior ? `Last · ${esc(prior.kg)} ${weight} × ${esc(prior.reps)} ${unit}` : '';
    const suggestion = goal && !old && ['rep', 'load'].includes(plan.status)
      ? `Suggested · ${esc(goal.kg)} ${weight} × ${esc(goal.reps)} reps <a href="#strength-target">Why?</a>` : '';
    const extra = !focusMode && i >= active ? 'Extra set · not one of your active sets' : '';
    const context = [extra, reference, suggestion].filter(Boolean).join(' · ');
    const completion = focusMode
      ? `<span class="v152-set-status">${old ? 'Saved' : 'New'}</span>`
      : `<input class="tick" type="checkbox" name="done${i}" aria-label="Mark set ${i + 1} complete" ${old ? 'checked' : ''}>`;
    return `<div class="log-grid set-row ${focusMode ? 'v152-focused-row' : ''}">` +
      `<strong class="tiny set-target-label">${i + 1}<small>${target.min}–${target.max}</small></strong>` +
      `<input class="field" inputmode="decimal" type="number" min="0" max="500" step="0.01" name="kg${i}" ` +
      `data-saved="${esc(old?.kg ?? '')}" aria-label="Set ${i + 1} ${weight}" value="${esc(start?.kg ?? '')}">` +
      `<input class="field" inputmode="numeric" type="number" min="1" max="100" step="1" name="reps${i}" ` +
      `data-saved="${esc(old?.reps ?? '')}" aria-label="Set ${i + 1} ${unit}" value="${esc(start?.reps ?? '')}">` +
      `${completion}</div>` +
      (context ? `<p class="set-reference">${context}</p>` : '') +
      effortControls(i, old?.rpe, ex.repUnit === 'seconds_per_side', focusMode);
  }).join('');
}

function focusControls(state, selection, ex, current, previous, paused) {
  const { activeDate, selected, chosenExercise, focusSet } = selection;
  const repeat = paused ? null : repeatLastSessionSet(state, { date: activeDate, templateId: selected, exerciseIndex: chosenExercise, set: focusSet + 1 });
  const repeatButton = repeat
    ? '<div class="v156-repeat"><button class="btn secondary small-btn" type="button" data-action="focus-repeat">' +
      `↻ Copy saved set ${repeat.sourceSet}</button><span class="hint">${esc(repeat.kg)} kg × ${esc(repeat.reps)} reps. ` +
      'Copies only weight and reps. Rate this set separately.</span></div>'
    : '';
  const quickControls = `<div class="v1512-quick" aria-label="Optional form-only quick entry">
       <div class="v1512-quick-row"><span>Reps</span>` +
    '<button class="btn secondary small-btn" type="button" data-action="quick-reps-minus" aria-label="Decrease reps by one">−1</button>' +
    `<button class="btn secondary small-btn" type="button" data-action="quick-reps-plus" aria-label="Increase reps by one">+1</button></div>
       <p class="hint">Shortcuts only edit these fields. ` +
    `Review values and press Save this set to record; nothing saves automatically.</p>
     </div>`;
  const selectedOld = current.find(l => l.set === focusSet + 1);
  const selectedPrior = previous.find(l => l.set === focusSet + 1);
  const unit = countLabel(ex), active = expectedSetCount(state, selected, chosenExercise);
  const history = selectedOld
    ? 'Saved today — values below are editable.'
    : selectedPrior
      ? `Previous: ${esc(selectedPrior.kg)} ${weightLabel(ex)} × ${esc(selectedPrior.reps)} ${unit} (${esc(selectedPrior.date)}). ${paused ? 'For reference only.' : 'Review before saving.'}`
      : '';
  const intro = `<div class="v152-focus-header"><strong>${focusSet < active ? `Set ${focusSet + 1} of ${active}` : `Extra set · ${focusSet + 1} of ${ex.sets} planned`}</strong>` +
    `<span>${selectedOld ? 'Editing a saved set' : 'Not logged yet'}</span></div>` +
    (history ? `<p class="v152-history">${history}</p>` : '');
  const navigation = '<div class="v152-set-navigation">' +
    `<button class="btn secondary small-btn" data-focus-set="${focusSet - 1}" type="button" ` +
    `${focusSet === 0 ? 'disabled' : ''}>← Previous set</button>` +
    `<button class="btn secondary small-btn" data-focus-set="${focusSet + 1}" type="button" ` +
    `${focusSet === ex.sets - 1 ? 'disabled' : ''}>${focusSet + 1 >= active && focusSet + 1 < ex.sets ? 'Extra set' : 'Next set'} →</button></div>` +
    '<p class="hint">Only the displayed set will be saved. Change the values to match what you actually completed; ' +
    'no weights are increased automatically.</p>';
  const record = paused && !selectedOld, shown = selectedOld ?? (paused ? null : selectedPrior);
  const saveLabel = (record ? recordSaveLabel : controlledSaveLabel)(shown?.kg, shown?.reps, ex.repUnit === 'seconds_per_side');
  return { record, repeatButton, quickControls, intro, navigation, selectedOld, saveLabel };
}

function logForm(ex, current, fields, focus) {
  const feedback = focus?.selectedOld;
  const keep = !focus && current.length
    ? '<option value="keep" selected>Keep saved ratings · new sets unrated</option>' : '';
  const headers = '<div class="log-grid"><span class="micro">SET</span>' +
    `<span class="micro">${weightLabel(ex).toUpperCase()}</span><span class="micro">${countLabel(ex).toUpperCase()}</span>` +
    `<span class="micro">${focus ? 'STATE' : 'DONE'}</span></div>`;
  const standardHint = '<p class="hint">Check the sets you completed. ' +
    'Saving updates existing checked sets for this day, not historical sets. Untick a saved set to remove it. Use 0 kg for unweighted movements.</p>';
  return `<form id="sets-form">${focus?.intro ?? ''}${headers}${fields}` +
    `${focus?.repeatButton ?? ''}${focus?.quickControls ?? ''}<div class="divider"></div>` +
    '<div class="metrics-grid"><label><span class="form-label">Target difficulty</span>' +
    '<select class="field" name="difficulty">' + keep + '<option value="">Not rated</option>' +
    `<option value="too_easy" ${feedback?.difficulty === 'too_easy' ? 'selected' : ''}>Too easy</option>` +
    `<option value="on_target" ${feedback?.difficulty === 'on_target' ? 'selected' : ''}>On target</option>` +
    `<option value="too_hard" ${feedback?.difficulty === 'too_hard' ? 'selected' : ''}>Too hard</option></select></label>` +
    '<label><span class="form-label">Technique quality</span><select class="field" name="technique">' + keep +
    '<option value="">Not rated</option>' +
    `<option value="controlled" ${feedback?.technique === 'controlled' ? 'selected' : ''}>Controlled</option>` +
    `<option value="unstable" ${feedback?.technique === 'unstable' ? 'selected' : ''}>Unstable</option></select></label></div>` +
    '<p class="hint">These ratings apply to the sets you save now. Increases require controlled technique.</p>' +
    '<details class="train-details"><summary>Rest, tempo and session note</summary>' +
    '<div class="metrics-grid"><label><span class="form-label">Rest (seconds)</span>' +
    '<input class="field" type="number" min="0" max="600" inputmode="numeric" name="rest" ' +
    `value="${current[0]?.rest ?? ex.rest}"></label><label><span class="form-label">Tempo (optional)</span>` +
    `<input class="field" name="tempo" maxlength="40" placeholder="e.g. 3-1-1" value="${esc(current[0]?.tempo ?? '')}"></label></div>` +
    '<label><span class="form-label">Session note (optional)</span>' +
    '<input class="field" name="notes" maxlength="250" placeholder="How did this movement feel?" ' +
    `value="${esc(current[0]?.notes ?? '')}"></label></details><div class="form-actions">` +
    (focus ? '<button class="btn" type="button" data-action="save-controlled"' + (focus.record ? ' data-record="true"' : '') + '>' +
      `${esc(focus.saveLabel)}</button>` : '') +
    `<button class="btn${focus ? ' secondary' : ''}" type="submit">${focus ? 'Save this set' : 'Save checked sets'}</button>` +
    `<button class="btn secondary" data-rest="${ex.rest}" type="button">Rest ${ex.rest}s · floating timer</button></div>` +
    `${focus ? focus.navigation : standardHint}</form>`;
}

// Only the latest earlier session counts, so an old remark never looks current. Its sets can hold different notes.
export function lastSessionNote(earlier, exerciseName) {
  const date = earlier.reduce((latest, log) => (log.date > latest ? log.date : latest), '');
  const sets = earlier.filter(log => log.date === date && (log.exerciseName ?? exerciseName) === exerciseName).sort((a, b) => a.set - b.set);
  const notes = [...new Set(sets.map(log => (log.notes ?? '').trim()).filter(Boolean))];
  return notes.length ? { date, notes } : null;
}

function exerciseMarkup(state, selection, { rangeSummary, isPTReview, today, nice }) {
  const { workout, activeDate, selected, chosenExercise, focusMode, focusSet } = selection;
  const ex = workout.exercises[chosenExercise];
  const matchingExercise = l => l.templateId === selected && l.exerciseIndex === chosenExercise;
  const current = state.logs.filter(l => l.date === activeDate && matchingExercise(l));
  const previous = state.logs.filter(l => l.date < activeDate && matchingExercise(l)).sort((a, b) => b.date.localeCompare(a.date));
  const exerciseSelection = { templateId: selected, exerciseIndex: chosenExercise };
  const choice = { date: activeDate, ...exerciseSelection };
  const plan = nextExercise(state, choice);
  const fields = setFieldsMarkup(ex, current, previous, focusMode, focusSet, plan, expectedSetCount(state, selected, chosenExercise));
  const focus = focusMode ? focusControls(state, selection, ex, current, previous, isPaused(plan)) : null;
  const exList = workout.exercises.map((e, i) => {
    const count = expectedSetCount(state, selected, i), active = activeSetsLabel(state, selected, i);
    const done = state.logs.filter(l => l.date === activeDate && l.templateId === selected && l.exerciseIndex === i && l.set <= count).length;
    return `<button class="exercise-choice ${i === chosenExercise ? 'active' : ''}" type="button" data-exercise="${i}">` +
      `<div><strong>${i + 1}. ${esc(e.name)}</strong><span>${esc(e.muscle)} · ${e.sets} sets · ${esc(rangeSummary(e))}` +
      `${active ? ' · ' + active : ''}</span></div><b>${done}/${count}</b></button>`;
  }).join('');
  const picker = focusMode
    ? '<details class="v152-exercise-picker">' +
      `<summary>Exercise ${chosenExercise + 1} of ${workout.exercises.length} · Change exercise</summary>${exList}</details>`
    : exList;
  const review = isPTReview(workout)
    ? '<div class="notice warn"><strong>[PT Review] — Not clinically cleared.</strong> ' +
      'Do not treat this template as approval to train or progress loaded lower-body movements. ' +
      'Seek the recommended professional review.</div>'
    : '';
  const displayUnit = ex.repUnit === 'seconds_per_side' ? 'seconds/side' : 'reps';
  const caution = ['pt-review', 'symptom-review', 'hold', 'sync-wait'].includes(plan.status)
    ? `<p class="notice warn">${esc(plan.reason)}</p>` : '';
  // A timed or [PT Review] lift has its own reason, so a symptom pause is named separately.
  const symptoms = plan.symptomPause && plan.symptomPause !== plan.reason ? `<p class="notice warn">${esc(plan.symptomPause)}</p>` : '';
  const elsewhere = plan.symptomPause ? null : sameNameSymptom(carefulState(state), { templateId: selected, exerciseIndex: chosenExercise, date: activeDate });
  const active = activeSetsLabel(state, selected, chosenExercise);
  const last = lastSessionNote(previous, ex.name);
  return '<div class="exercise-layout"><div class="stack codex-exercises" aria-label="Choose exercise">' +
    `${picker}</div><div class="card codex-log-panel"><div class="card-head"><div>` +
    `<h2>${esc(ex.name)}</h2><p>${ex.sets} sets · ${esc(rangeSummary(ex))} ${displayUnit} · ${ex.rest}s rest</p>` +
    `</div><span class="badge">${esc(ex.muscle).toUpperCase()}</span></div>
    ${review}
    ${clearancePanel(state, { ...choice, today: today() })}
    ${caution}${symptoms}
    ${elsewhere ? `<p class="hint" id="same-name-symptom">You logged a symptom for ${elsewhere.whole ? 'a workout with this exercise' : 'this exercise'} on ${
    esc(nice(elsewhere.date))}, in ${esc(elsewhere.workout)}. This one is not paused, because the two are not linked.</p>` : ''}
    ${active ? `<p class="notice">${esc(active)}</p>` : ''}
    ${workout.equipmentNote ? `<p class="train-equipment">${esc(workout.equipmentNote)}</p>` : ''}
    ${ex.sourceNote ? `<p class="train-cue">${esc(ex.sourceNote)}</p>` : ''}
    ${last ? `<p class="last-note"><strong>Last session’s note · ${esc(nice(last.date))}</strong>${last.notes.map(esc).join('<br>')}</p>` : ''}
    ${logForm(ex, current, fields, focus)}
    ${activeSetsPanel(state, exerciseSelection)}
    ${strengthNextSession(state, choice, plan)}
    ${equivalencePanel(state, exerciseSelection)}
    ${workout.sourceVersion ? `<p class="hint">Source: ${esc(workout.sourceVersion)}</p>` : ''}</div></div>`;
}

function workoutSummary(state, { workout, activeDate, selected, focusMode, undoLabel }) {
  const logged = state.logs.filter(l => l.date === activeDate && l.templateId === selected).length;
  const { done, expected } = workoutProgress(state, workout, activeDate), extra = logged - done;
  const progress = Math.round(done / expected * 100);
  return `<section class="codex-session train-progress" aria-label="Current workout">
    <div class="train-session-line"><strong>${done} / ${expected} sets logged${extra > 0 ? ` · ${extra} extra` : ''}</strong>
    <button type="button" class="btn secondary" data-action="focus-toggle" aria-pressed="${focusMode}">
    ${focusMode ? 'Use standard logging' : 'Try Focus Mode'}</button></div>
    <div class="progress-track"><div class="progress-fill" data-progress-percent="${progress}"></div></div>
    ${undoLabel ? `<button type="button" class="btn secondary undo-set" data-action="undo-set">${esc(undoLabel)}</button>` : ''}
    ${logged ? `<button type="button" class="btn secondary train-finish" data-action="open-finish" data-workout-id="${esc(selected)}"
      data-workout-date="${esc(activeDate)}">${done < expected ? 'Finish workout' : 'See results'}</button>` : ''}
    </section>`;
}

// Targets read recovery on the workout date, so Train still shows it and says where to add it.
function recoveryLine(metrics, activeDate, nice) {
  return `<section class="card st-card" id="train-recovery"><h2>Recovery on ${nice(activeDate)}</h2>
    <p><strong>${metrics.recovery == null ? 'Not recorded' : esc(metrics.recovery) + ' of 5'}</strong></p>
    <p class="hint">A heavier weight is only suggested when recovery is 4 or 5 on the workout date.</p>
    <button type="button" class="btn secondary" data-action="open-checkin" data-field="recovery" data-date="${esc(activeDate)}">` +
    'Open this day in Daily</button></section>';
}

export function trainView(state, selection, helpers) {
  const { workout, activeDate, selected, day, kept, pendingCompletedCsv, listed = state.templates } = selection;
  const { fmt, nice, today } = helpers;
  const options = '<option value="">Select a workout</option>' + listed.map(t =>
    `<option value="${esc(t.id)}" ${t.id === selected ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
  const metrics = state.metrics.find(m => m.date === activeDate) || {};
  const exercises = workout ? exerciseMarkup(state, selection, helpers)
    : `<div class="card empty"><strong>${state.templates.length ? 'No workout selected' : 'No templates yet'}</strong>
      <p>${listed.length ? 'Choose a workout above or assign a day in Plan.' : state.templates.length ?
        'Your saved workouts are in the Archive, at the bottom of Plan.' :
        'Add a workout in Plan, then return here to log your first set.'}</p>
      <button class="btn" type="button" data-page="plan">Open Plan →</button></div>`;
  const daySets = state.logs.filter(l => l.date === activeDate).length;
  return `<div class="train-selectors">
    <div><h1>Train</h1><span>${DAY_NAMES[day]} · ${daySets} ${daySets === 1 ? 'set' : 'sets'} saved</span></div>
    <input class="field" type="date" id="active-date" aria-label="Workout date" value="${activeDate}">
    <select class="field" id="active-workout" aria-label="Workout for this date">${options}</select></div>
    ${kept ? `<p class="notice warn" id="train-kept" role="status">It is now ${nice(today())}. Train stays on ${nice(activeDate)} because you had started, so sets are saved to that day.
      <button type="button" class="btn secondary" data-action="train-today">Switch to today</button></p>` : ''}
    ${activeDate > today() ? `<p class="notice warn" id="train-later" role="status">This is ${DAY_NAMES[day]} ${nice(activeDate)}, not today. Sets you save here belong to that day.
      <button type="button" class="btn secondary" data-action="train-today">Switch to today</button></p>` : ''}
    ${workout ? workoutSummary(state, selection) : ''}
    ${exercises}
    ${workout ? '<p class="hint">Saved working sets only. No clinical clearance is implied.</p>' : ''}
    ${workout ? strengthWorkoutDay(state, { templateId: selected, date: activeDate }) : ''}
    ${completedCsvPanel(pendingCompletedCsv, selected, fmt, today())}
    ${recoveryLine(metrics, activeDate, nice)}${symptomPanel(activeDate, state, selected, listed)}`;
}
