import { wireCharts } from './week-chart.js';
import { addTaper, notInstalled, restoreTaper, taperCsv } from './v-taper.js';
import { addOneSet, checkAddSet } from './add-set.js';
import { muscleWeek } from './muscle-stats.js';
import { impactTable } from './v-taper-plan.js';
import { esc } from './html.js';
import { resetTrackingData } from './tracking-reset.js';
import { addSymptomEntry, canSettleWeakness, openWeakness, settledNote, SYMPTOM_NOTES_MAX } from './symptom-journal.js';
import { V101_CSV, V101_VERSION, V101_EQUIPMENT } from './v101-data.js';
import { V102_CSV, V102_VERSION, V102_EQUIPMENT } from './v102-data.js';
import { V103_CSV, v103Templates } from './v103-data.js';
import { focusEntries, nextFocusStep, nextPendingExercise, nextPendingSet, restAfterSave, resumeFocusStep } from './focus-mode.js';
import { findFeature } from './features.js';
import { mountDuck, readDuck, saveDuck } from './finish-duck.js';
import { readEmotions, saveEmotions } from './duck-emotions.js';
import { mountRoam, readRoam, roamAllowed, saveRoam } from './roaming-duck.js';
import { readViews, saveView } from './stats-charts.js';
import { isDesign } from './week-designs.js';
import { archivedIds, listedWorkouts, moveWorkouts, readArchive } from './plan-archive.js';
import { duckMood } from './finish-summary.js';
import { finishFacts } from './finish-view.js';
import { workoutProgress } from './home-view.js';
import { newlyRecordedSets } from './slime-hit.js';
import {
  savedSetChanges, lastSavedSet, undoSavedSet, describeUndo, untickedSets, removeSets, describeRemoval
} from './undo-set.js';
import { WALKER_KEY, validateWalkerFile, validateWalkerDataUrl } from './dashboard-walker.js';
import { applyWalkerFile, checkWalkerImage, readWalkerDataUrl } from './dashboard-walker-apply.js';
import { createWalkerStill } from './walker-still.js';
import { setExerciseStep } from './progression-steps.js';
import { stepReps, chooseRpe, rpeFromRir, effortSummary, controlledSaveLabel, recordSaveLabel } from './focus-quick-entry.js';
import { createFloatingRestTimer, restClock } from './floating-rest.js';
import { createKeepAwake } from './keep-awake.js';
import { repeatLastSessionSet } from './quick-repeat.js';
import { createExerciseVersion } from './template-version.js';
import { generateOneSetCoverage } from './return-coverage.js';
import { workoutLogbookCsv } from './workout-logbook.js';
import { mondayOf, shiftWeek, latestLoggedWeek, recordsUpTo } from './week-window.js';
import { FOOD_KEY } from './food-diary-core.js';
import { activeExercises, expectedSetCount, setActiveSets } from './active-sets.js';
import { recordExerciseClearance, revokeExerciseClearance } from './exercise-clearance.js';
import { addExerciseEquivalence, removeExerciseEquivalence, linkCandidates } from './exercise-equivalence.js';
import { laterDatesNote, readCsvBatch, previewWorkoutBatch } from './batch-import.js';
import { applyCompletedCsv, blankCompletedCsv } from './completed-workout-csv.js';
import { verifyLocalSnapshot, inspectBackupFileText } from './recovery-check.js';
import {
  markWorkoutBackupChecked,
  persistentStorageStatus,
  requestPersistentStorage
} from './backup-reminder.js';
import { SYNC_SERVER } from './sync-config.js';
import { carefulState, isPaused, nextExercise, offeredExercises, setSyncSafety } from './sync-safety.js';
import { createSync } from './sync-ui.js';
import { syncPanel, syncTime } from './sync-view.js';
import { loadWorkoutState, saveWorkoutState, storedElsewhere } from './state.js';
import { symptomExerciseOptions } from './symptom-ui.js';
import { drawClashes, mergeEdit, showClash } from './edit-clash.js';
import { formDrafts } from './form-draft.js';
import { clearSetDraft, fillForm, formFields, readSetDraft, saveSetDraft, storedSetDraft } from './set-draft.js';
import {
  DAYS,
  DAY_NAMES,
  STORAGE_KEY,
  emptyState,
  STARTER_CSV,
  parseWorkouts,
  addWorkouts,
  recordSets,
  saveMetrics,
  dateFromKey,
  weekdayOf,
  calendarICS,
  validateBackup,
  readBackupText,
  intRange,
  RECOVERY_UL_CSV,
  UNIFIED_UL_CSV
} from './core.js';

export function createActions({ render: draw, today, isPTReview, sync: startSync = SYNC_SERVER && createSync }) {
  const $ = (selector) => document.querySelector(selector);

  let resetBackupReady = false;
  let storagePersistenceStatusLabel = 'Checking browser storage…',
    storagePersistenceRequestPending = false;
  let walkerDataUrl = null,
    pendingWalkerFile = null;
  try {
    const savedWalker = localStorage.getItem(WALKER_KEY);
    if (savedWalker) walkerDataUrl = validateWalkerDataUrl(savedWalker);
  } catch {
    /* Cosmetic avatar falls back; workout records stay untouched. */
  }

  let { state, storageError } = loadWorkoutState();
  let page = 'dashboard',
    activeDate = today(),
    chosenTemplate = null,
    chosenExercise = 0,
    pendingWorkouts = null,
    pendingBackup = null;
  let focusMode = false,
    focusSet = 0,
    setHistory = [],
    focusMovedAt = -Infinity,
    customizing = null,
    pendingReturnStage = null,
    pendingV103 = null;
  // After a reload, go straight back to a set that was typed but not saved.
  // This tab's own copy survives a reload; the shared copy is for when the phone closed the app completely.
  const draftStores = [sessionStorage, localStorage];
  const draftStore = storageError ? null : draftStores.find((store) => readSetDraft(store, state));
  const reopened = draftStore ? readSetDraft(draftStore, state) : null;
  let ownDraft = reopened ? storedSetDraft(draftStore) : null, // Another tab's draft is never cleared from here.
    draftTyped = '';
  if (reopened) {
    page = 'train';
    activeDate = reopened.date;
    chosenTemplate = reopened.templateId;
    chosenExercise = reopened.exerciseIndex;
    focusMode = reopened.focusMode;
    focusSet = reopened.focusSet;
  }
  // Symptom entries and check-ins come back too: their screen opens, unless a set is waiting.
  const symptomDraft = formDrafts('symptom', draftStores), checkinDraft = formDrafts('checkin', draftStores);
  let waitingSymptom = storageError ? null : symptomDraft.read(), waitingCheckin = storageError ? null : checkinDraft.read();
  const cameBack = new Set(); // Forms whose entry is back after a reload and still unsaved.
  let dailyDate = null; // UI-only; null always means today.
  if (!reopened && waitingSymptom) {
    page = 'train';
    activeDate = waitingSymptom.date;
  } else if (!reopened && waitingCheckin) {
    page = 'daily';
    if (waitingCheckin.date !== today()) dailyDate = waitingCheckin.date;
  }
  let laterDay = null; // The later day the owner agreed to save sets to.
  let finishId = null, finishDate = null, finishOpenedAt = -Infinity, finishIsNew = false;
  let duck = null, duckChoice = readDuck(localStorage), roam = null, ducks = readRoam(localStorage), emotions = readEmotions(localStorage);
  let strengthJourneyIndex = 0;
  let statsTab = 'week', statsSort = 'az', statsViews = readViews(localStorage), statsMuscle = null, statsLift = null, weekLift = null; // UI-only.
  let day = today(), keptDay = null, drawnFood = null; // The day the screens follow, a started workout's day, and the food text last drawn.
  let selectedWeekStart = null; // UI-only; null always follows the current week.
  let strengthViewMetric = 'load',
    strengthHistoryFilter = 'all';
  let pendingCompletedCsv = null,
    pendingCompletedSnapshot = null;
  let completedRead = 0;
  let toastHandle = null;
  const SLIME_HIT_SETTING = 'fitnesspilot.preview.v101.ui.slime-hit.v1';
  let slimeHitEnabled = false,
    slimeHitTimer = null;
  try {
    slimeHitEnabled = localStorage.getItem(SLIME_HIT_SETTING) === 'on';
  } catch {
    /* optional visual feedback stays off */
  }
  function showSlimeHit() {
    if (!slimeHitEnabled) return;
    const host = $('#slime-hit-root');
    if (!host) return;
    const effect = document.createElement('div');
    effect.className = 'slime-hit-card';
    effect.innerHTML =
      '<img class="slime-hit-art" src="./slime-hit.svg" alt=""><span class="slime-hit-spark" aria-hidden="true">✦</span>' +
        '<span><strong class="slime-hit-title">Slime hit!</strong><small class="slime-hit-note">New working set saved</small></span>';
    clearTimeout(slimeHitTimer);
    host.replaceChildren(effect);
    slimeHitTimer = setTimeout(() => {
      if (effect.parentNode === host) effect.remove();
    }, 1500);
  }
  function toast(msg, error = false) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.toggle('error', error);
    el.classList.add('on');
    clearTimeout(toastHandle);
    toastHandle = setTimeout(() => el.classList.remove('on'), 3600);
  }
  // Every redraw goes through here, so an unfinished symptom entry stays until it is saved or given up.
  function render() {
    const entry = symptomEntry(), week = scheduleChoices();
    if (page === 'daily' && waitingCheckin) dailyDate = waitingCheckin.date === today() ? null : waitingCheckin.date;
    draw();
    returnSymptoms(entry);
    returnSchedule(week);
    returnWaiting();
  }
  // Only the days that were changed and not saved yet.
  const scheduleChoices = () => Array.from($('#schedule-form')?.querySelectorAll('select') ?? []).filter(isChanged)
    .map(({ name, value }) => ({ name, value }));
  function returnSchedule(choices) {
    for (const { name, value } of choices) {
      const field = $('#schedule-form')?.elements[name];
      if (field && Array.from(field.options).some((option) => option.value === value)) field.value = value;
    }
  }
  // Puts back an entry from before a reload, once its form for that day is on screen. Saving still needs the usual tap.
  function returnWaiting() {
    const symptoms = $('#symptom-form'), checkin = $('#metrics-form');
    try {
      if (symptoms && waitingSymptom?.date === symptoms.dataset.date) {
        const entry = waitingSymptom;
        waitingSymptom = null;
        returnSymptoms(entry);
        if (symptomsBegun()) cameBack.add('symptom-form');
      }
      if (checkin && waitingCheckin?.date === checkin.dataset.date) {
        const { fields } = waitingCheckin;
        waitingCheckin = null;
        for (const { name, value, started } of fields) {
          checkin.elements[name].value = value;
          checkin.elements[name].dataset.started = started;
        }
        askClashes(checkin);
        if (checkinEdited()) cameBack.add('metrics-form');
      }
    } catch { /* A damaged draft is left out. */ }
    for (const form of [symptoms, checkin]) {
      if (!form || !cameBack.has(form.id)) continue;
      const note = document.createElement('p'), discard = document.createElement('button');
      note.className = 'notice warn form-draft-note';
      note.setAttribute('role', 'status');
      note.textContent = `Not saved yet: your ${form === checkin ? 'check-in' : 'symptom entry'} for ${
        form.dataset.date === today() ? 'today' : form.dataset.date} is back after the app reloaded. Check it, then save. `;
      discard.type = 'button';
      discard.className = 'btn secondary';
      discard.dataset.action = 'form-draft-discard';
      discard.textContent = 'Discard entry';
      note.append(discard);
      form.prepend(note);
    }
  }
  function rememberForms() {
    if (storageError) return;
    const checkin = $('#metrics-form'), begun = { 'symptom-form': symptomsBegun(), 'metrics-form': checkinEdited() };
    if (!waitingSymptom) symptomDraft.keep(begun['symptom-form'] ? symptomEntry() : null);
    if (!waitingCheckin) checkinDraft.keep(begun['metrics-form'] ? { date: checkin.dataset.date,
      fields: Array.from(checkin.elements).filter((field) => field.name && field.value !== field.defaultValue)
        .map((field) => ({ name: field.name, value: field.value, started: field.dataset.started ?? field.defaultValue })) } : null);
    for (const id of cameBack) {
      if (begun[id]) continue;
      cameBack.delete(id);
      $(`#${id} .form-draft-note`)?.remove();
    }
  }
  // Leaving by a link keeps this page's forms on screen until the end, so a given-up entry is emptied here.
  function giveUpEntries() {
    for (const id of ['symptom-form', 'metrics-form']) $('#' + id)?.reset();
  }
  function isChanged(field) {
    if (field.type === 'checkbox' || field.type === 'radio') return field.checked !== field.defaultChecked;
    if (field.tagName !== 'SELECT') return field.value !== field.defaultValue;
    if (field.value === '?') return true; // Waiting to be chosen again.
    return field.selectedIndex !== Math.max(0, Array.from(field.options).findIndex((option) => option.defaultSelected));
  }
  const symptomFields = () => Array.from($('#symptom-form')?.elements ?? []).filter((field) => field.name);
  // A time or workout alone says nothing yet.
  const symptomsBegun = () => symptomFields().some((field) => isChanged(field) && !['timepoint', 'templateId'].includes(field.name));
  function symptomEntry() {
    const fields = symptomFields();
    if (!fields.some(isChanged)) return null;
    return { date: $('#symptom-form').dataset.date, exercise: $('#symptom-exercise').selectedOptions[0]?.textContent,
      fields: fields.map(({ name, value, checked }) => ({ name, value, checked })) };
  }
  // The form cannot be saved until something is chosen here.
  function chooseAgain(select, message) {
    if (select.value !== '?') {
      const option = new Option(message, '?');
      option.disabled = true;
      select.prepend(option);
      select.value = '?';
    }
    select.setCustomValidity(message);
  }
  function returnSymptoms(entry) {
    const form = $('#symptom-form');
    if (!entry || form?.dataset.date !== entry.date) return;
    const typed = Object.fromEntries(entry.fields.map((field) => [field.name, field]));
    for (const field of symptomFields()) {
      if (['templateId', 'exerciseIndex'].includes(field.name)) continue;
      if (field.type === 'checkbox') field.checked = typed[field.name].checked;
      else field.value = typed[field.name].value;
    }
    // The workout and exercise must still be the ones chosen, not whatever now has that place.
    const { templateId: workout, exerciseIndex: exercise } = form.elements, has = (select, value, text) =>
      Array.from(select.options).some((option) => option.value === value && (text === undefined || option.textContent === text));
    const sameWorkout = has(workout, typed.templateId.value);
    if (sameWorkout) workout.value = typed.templateId.value;
    else chooseAgain(workout, 'Workout changed. Choose it again.');
    exercise.innerHTML = symptomExerciseOptions(state.templates.find((t) => t.id === workout.value));
    if (sameWorkout && has(exercise, typed.exerciseIndex.value, entry.exercise)) exercise.value = typed.exerciseIndex.value;
    else if (typed.exerciseIndex.value) chooseAgain(exercise, 'Exercise changed. Choose it again.');
  }
  // The saved value behind a box. Set rows say it themselves, because an unsaved row shows last session's numbers.
  function savedValue(field) {
    if (field.dataset.saved !== undefined) return field.dataset.saved;
    if (field.tagName !== 'SELECT') return field.defaultValue;
    return (Array.from(field.options).find((option) => option.defaultSelected) ?? field.options[0]).value;
  }
  const setRow = (name) => /^(?:kg|reps|rpe)(\d+)$/.exec(name)?.[1];
  const CHECKIN_NAMES = { weight: 'Body weight', waist: 'Waist', calories: 'Calories', protein: 'Protein', sleep: 'Sleep', recovery: 'Recovery' };
  const SHARED_NAMES = { rest: 'Rest', tempo: 'Tempo', notes: 'Session note', difficulty: 'Target difficulty', technique: 'Technique quality' };
  // Asks about every box that was typed here and changed elsewhere to something else. One question per set.
  function askClashes(form) {
    if (!form) return;
    const begun = Array.from(form.elements).filter((field) => field.dataset.started !== undefined);
    const values = (read) => Object.fromEntries(begun.map((field) => [field.name, read(field)]));
    const { values: merged, clashes } = mergeEdit(values((field) => field.dataset.started), values((field) => field.value), values(savedValue));
    const text = (field, value) => field.tagName === 'SELECT' ? Array.from(field.options).find((option) => option.value === value)?.textContent ?? value : value;
    const settled = () => {
      askClashes(form);
      updateSaveLabel();
      if (!showClash(form)) form.querySelector('[type="submit"]').focus({ preventScroll: true });
    };
    const rows = new Set(clashes.map(setRow).filter(Boolean));
    // A box that is not in question holds what a save should store: also when it was typed back to where it started.
    for (const field of begun) {
      const row = setRow(field.name);
      if (row ? !rows.has(row) : !clashes.includes(field.name)) field.value = merged[field.name];
    }
    drawClashes(form, [...Array.from(rows, (i) => {
      const [kg, reps, rpe] = ['kg', 'reps', 'rpe'].map((name) => form.elements[name + i]), done = form.elements['done' + i];
      const line = (read) => `${read(kg) || 'blank'} kg × ${read(reps) || 'blank'}${read(rpe) ? ` · RPE ${read(rpe)}` : ''}`;
      return { label: `Set ${Number(i) + 1}`, saved: savedValue(kg) === '' ? null : line(savedValue), mine: line((field) => field.value),
        keep() {
          // Focus Mode has no tick, so a set kept removed must not leave last session's numbers ready to save.
          for (const field of [kg, reps, rpe]) { field.value = done ? field.defaultValue : savedValue(field); delete field.dataset.started; }
          if (done) done.checked = done.defaultChecked;
          updateEffort(rpe);
          settled();
        },
        use() {
          for (const field of [kg, reps, rpe]) field.dataset.started = savedValue(field);
          if (done) done.checked = true;
          settled();
        } };
    }), ...clashes.filter((name) => !setRow(name)).map((name) => {
      const field = form.elements[name];
      return { label: CHECKIN_NAMES[name] ?? SHARED_NAMES[name], saved: text(field, savedValue(field)), mine: text(field, field.value),
        keep() { field.value = savedValue(field); delete field.dataset.started; settled(); },
        use() { field.dataset.started = savedValue(field); settled(); } };
    })]);
  }
  // A non-logging action (e.g. changing the increment) must leave the current form intact.
  function renderKeepingSet() {
    const draft = $('#sets-form');
    render();
    const fresh = $('#sets-form');
    if (!draft || !fresh) return;
    // Preserve only input state. Recomputed targets and advice must remain current.
    // Numbers of a set nobody touched are not input: they follow the records, so a new pause empties them and its end fills them.
    const touched = new Set(Array.from(draft.elements).filter((field) => isChanged(field) || field.dataset.started !== undefined)
      .map((field) => /^(?:kg|reps|rpe|rir|done)(\d+)$/.exec(field.name)?.[1]));
    for (const field of draft.querySelectorAll('input,select')) {
      const next = field.type === 'radio'
        ? fresh.querySelector(`input[name="${field.name}"][value="${field.value}"]`)
        : fresh.elements[field.name];
      if (!next || (setRow(field.name) && !touched.has(setRow(field.name)))) continue;
      if (field.type === 'checkbox' || field.type === 'radio') next.checked = field.checked;
      else next.value = field.value;
      if (field.dataset.started !== undefined) next.dataset.started = field.dataset.started;
    }
    askClashes(fresh);
    updateSaveLabel();
    for (const details of fresh.querySelectorAll('details[data-effort]')) {
      details.open = draft.querySelector(`[data-effort="${details.dataset.effort}"]`).open;
      updateEffort(fresh.elements['rpe' + details.dataset.effort]);
    }
  }
  // Reads records another window saved, so this page never works from, or saves over, an older copy.
  function syncStored() {
    try { if (!storedElsewhere()) return false; } catch { return false; }
    const exerciseAt = (id, index) => JSON.stringify(state.templates.find((t) => t.id === id)?.exercises[index]);
    const training = () => [activeDate, chosenTemplate, chosenExercise, focusSet, exerciseAt(chosenTemplate, chosenExercise)].join();
    const place = training(), edited = customizing && exerciseAt(customizing.id, customizing.index);
    const fresh = loadWorkoutState();
    storageError = fresh.storageError;
    if (!storageError) state = fresh.state; // Unreadable data locks saving; the readable copy stays on screen.
    resetBackupReady = false;
    const workout = state.templates.find((t) => t.id === chosenTemplate);
    if (!workout?.exercises[chosenExercise] || focusSet >= workout.exercises[chosenExercise].sets) {
      if (!workout) chosenTemplate = null;
      chosenExercise = 0;
      focusSet = 0;
    }
    if (customizing && exerciseAt(customizing.id, customizing.index) !== edited) customizing = null;
    renderKeepingTyping(place === training()); // Typed sets belong to one exercise and never move to another.
    draftTyped = ''; // The kept entry belongs to the updated records, so store it again.
    rememberDraft();
    return true;
  }
  // Puts back only what was typed or picked, so saved values from the other window still show.
  function renderKeepingTyping(sameSet) {
    // Ticking a set, or typing in its row, accepts all the numbers shown there: they describe one set and are never mixed.
    const accepted = (field) => {
      const i = setRow(field.name), done = i && field.form.elements['done' + i];
      return i && ((done && done.checked && !done.defaultChecked) || ['kg', 'reps', 'rpe'].some((name) => isChanged(field.form.elements[name + i])));
    };
    const typed = Array.from(document.querySelectorAll('#main form[id]:not(#symptom-form) :is(input, select, textarea)'))
      .filter((field) => field.name && field.type !== 'file' && (isChanged(field) || accepted(field)))
      .map((field) => ({ form: field.form.id, name: field.name, type: field.type, value: field.value, checked: field.checked,
        started: field.dataset.started ?? (['checkbox', 'radio'].includes(field.type) ? undefined : savedValue(field)) }));
    const note = $('#draft-note'); // Entries that came back after a reload are still unsaved.
    render();
    if (note && sameSet && typed.some(({ form }) => form === 'sets-form')) $('#sets-form')?.prepend(note);
    for (const { form, name, type, value, checked, started } of typed) {
      if (form === 'sets-form' && !sameSet) continue;
      const field = Array.from(document.getElementById(form)?.elements ?? [])
        .find((next) => next.name === name && (type !== 'radio' || next.value === value));
      if (!field) continue;
      if (type === 'checkbox' || type === 'radio') field.checked = checked;
      else field.value = value;
      if (started !== undefined && ['metrics-form', 'sets-form'].includes(form)) field.dataset.started = started;
      const details = field.closest('details');
      if (details) details.open = true;
    }
    askClashes($('#metrics-form') ?? $('#sets-form'));
    for (const field of document.querySelectorAll('#sets-form input[name^="rpe"]')) updateEffort(field);
    updateSaveLabel();
  }
  function commit(next, message, { replaceSets = false, entered = null } = {}) {
    if (!storageError && syncStored()) {
      throw Error(storageError ? 'Not saved: the stored data changed and cannot be read. Nothing was overwritten.'
        : showClash($('#metrics-form') ?? $('#sets-form')) ? 'Not saved yet: the same entry was changed somewhere else. Choose which to keep.'
        : 'Not saved yet: your records changed in another window. This page is now up to date. Check your entry, then save again.');
    }
    state = saveWorkoutState(next, storageError);
    entered?.reset(); // Saved, so it is no longer an unfinished entry.
    resetBackupReady = false;
    pendingReturnStage = null;
    pendingV103 = null;
    if (replaceSets) render();
    else renderKeepingSet();
    if (message) toast(message);
    sync?.saved();
  }
  // A restore or reset stays on this device, so sync is disconnected before it is saved.
  function replaceRecords(apply) {
    if (sync) void sync.replaceRecords(() => tryAction(apply)).catch(() => toast('Nothing was replaced. Try again.', true));
    else apply();
  }
  function tryAction(fn) {
    try {
      fn();
    } catch (error) {
      toast(error.message || 'Operation failed.', true);
    }
  }
  function goto(next) {
    page = next;
    render();
    $('#main').focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  // celebrate: opened by saving the last set, so the duck runs once by itself.
  function openFinish(id, date, celebrate = false) {
    finishId = id;
    finishDate = date;
    finishIsNew = celebrate;
    finishOpenedAt = performance.now();
    $('#toast').classList.remove('on'); // The screen itself confirms the save, and the message would cover a button.
    goto('finish');
  }
  function refreshRoam() {
    const on = !storageError && roamAllowed({ count: ducks, page, focusMode });
    if (!roam && !on) return;
    roam ??= mountRoam($('#main'));
    roam.set({ count: on ? ducks : 0, ...duckMood(state, today()), emotions });
  }
  // Runs after every render, because render replaces the stage.
  function refreshDuck() {
    refreshRoam();
    duck?.stop();
    duck = null;
    const stage = $('#duck-stage');
    if (!stage || duckChoice === 'off') return;
    if (page === 'tools') {
      duck = mountDuck(stage, { theme: duckChoice, level: 4 });
      return;
    }
    const { now, before, share, resting } = finishFacts(state, finishId, finishDate, today());
    duck = mountDuck(stage, { theme: duckChoice, level: now.level, share, resting,
      levelUp: finishIsNew && now.level > before.level });
    if (finishIsNew) duck.run();
    finishIsNew = false;
  }
  // Shortcuts into Train always mean today, never the date Train last showed.
  function showToday() {
    if (activeDate === today()) return;
    activeDate = today();
    chosenTemplate = state.assignments[weekdayOf(activeDate)] || null;
    chosenExercise = 0;
    focusSet = 0;
    if (chosenTemplate) resumeFocus();
  }
  function openFeature(id) {
    const feature = findFeature(id);
    if (!feature) throw Error('Feature not found.');
    if (feature.page === 'train') showToday();
    if (feature.page === 'daily') dailyDate = null;
    if (feature.page === 'stats') selectedWeekStart = null;
    if (feature.tab) statsTab = feature.tab;
    goto(feature.page);
    const target = feature.target && $(feature.target);
    if (!target) return;
    if (target.tagName === 'DETAILS') target.open = true;
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'start', behavior: 'instant' });
  }
  function startWalkerApply() {
    if (!pendingWalkerFile) throw Error('Choose a WebP file first.');
    const file = validateWalkerFile(pendingWalkerFile);
    if (!confirm('Apply this character on this device?')) return;
    applyWalkerFile(file, localStorage, readWalkerDataUrl, checkWalkerImage)
      .then((data) => {
        walkerDataUrl = data;
        pendingWalkerFile = null;
        render();
        toast('Walking avatar applied.');
      })
      .catch((error) => toast(error.message, true));
  }

  const v101Templates = () =>
    parseWorkouts(V101_CSV).map((w) => ({
      ...w,
      sourceVersion: V101_VERSION,
      equipmentNote: V101_EQUIPMENT,
      requiresClinicalReview: !!w.requiresClinicalReview
    }));
  const V102_ARMS = {
    'Incline DB Supinating Curl (SS1)': 'Biceps',
    'Lying DB Triceps Extension (SS1)': 'Triceps',
    'DB Hammer Curl (SS1)': 'Biceps',
    'Supported DB Overhead Triceps Ext (SS1)': 'Triceps'
  };
  const v102Templates = () =>
    parseWorkouts(V102_CSV).map((t) => ({
      ...t,
      sourceVersion: V102_VERSION,
      equipmentNote: V102_EQUIPMENT,
      requiresClinicalReview: !!t.requiresClinicalReview,
      exercises: t.exercises.map((e) => ({
        ...e,
        ...(V102_ARMS[e.name] ? { muscleDetail: V102_ARMS[e.name] } : {}),
        ...(e.repUnit === 'seconds_per_side' && e.sourceNote
          ? {
              sourceNote: e.sourceNote.replace(
                'app cannot store timed holds',
                'record seconds per side; timed holds are excluded from lifting volume'
              )
            }
          : {})
      }))
    }));

  function selectFocusSet() {
    const exercise = state.templates.find((t) => t.id === chosenTemplate)?.exercises[chosenExercise];
    const next = exercise
      ? nextPendingSet(state.logs, activeDate, chosenTemplate, chosenExercise, expectedSetCount(state, chosenTemplate, chosenExercise))
      : -1;
    focusSet = next < 0 ? 0 : next;
  }
  // Reopening a workout partway through continues at its next unsaved set.
  function resumeFocus() {
    const workout = state.templates.find((t) => t.id === chosenTemplate);
    // Lifts that are not paused come first. A paused one opens only when nothing else is left.
    const resume = (exercises) => resumeFocusStep(state.logs, activeDate, chosenTemplate, exercises, chosenExercise);
    const step = focusMode && workout
      ? resume(offeredExercises(state, workout, activeDate)) ?? resume(activeExercises(state, workout)) : null;
    if (!step) return selectFocusSet();
    chosenExercise = step.exercise;
    focusSet = step.set;
  }
  const pausedHere = () => isPaused(nextExercise(state,
    { templateId: chosenTemplate, exerciseIndex: chosenExercise, date: activeDate }));
  function updateSaveLabel() {
    const form = $('#sets-form');
    const button = form?.querySelector('[data-action="save-controlled"]');
    if (!button) return;
    const exercise = state.templates.find((t) => t.id === chosenTemplate)?.exercises[chosenExercise];
    const label = button.dataset.record ? recordSaveLabel : controlledSaveLabel;
    button.textContent = label(form.elements[`kg${focusSet}`].value,
      form.elements[`reps${focusSet}`].value, exercise?.repUnit === 'seconds_per_side');
  }
  function setFormEdited() {
    const form = $('#sets-form');
    return !!form && Array.from(form.querySelectorAll('input,select')).some((input) =>
      input.type === 'checkbox' || input.type === 'radio'
        ? input.checked !== input.defaultChecked
        : input.tagName === 'SELECT'
          ? input.value !== (input.querySelector('option[selected]')?.value ?? input.options[0]?.value ?? '')
          : input.value !== input.defaultValue
    );
  }
  function rememberDraft() {
    if (storageError) return;
    if (setFormEdited()) {
      const place = { date: activeDate, templateId: chosenTemplate, exerciseIndex: chosenExercise, focusMode, focusSet };
      const started = Object.fromEntries(Array.from($('#sets-form').elements)
        .filter((field) => field.dataset.started !== undefined && field.dataset.started !== savedValue(field))
        .map((field) => [field.name, field.dataset.started]));
      const fields = formFields($('#sets-form')), typed = JSON.stringify([place, fields, started]), now = Date.now();
      if (ownDraft && typed === draftTyped) return; // Only a tap or a field losing focus; nothing new to keep.
      const written = draftStores.map((store) => {
        const text = saveSetDraft(store, state, place, fields, now, started);
        // Storage refused it: this tab's older draft must not come back in place of what is on screen.
        if (!text) clearSetDraft(store, ownDraft);
        return text;
      });
      ownDraft = written.find(Boolean) ?? null;
      draftTyped = typed;
    } else if (ownDraft) {
      for (const store of draftStores) clearSetDraft(store, ownDraft);
      ownDraft = null;
    }
  }
  // Runs once, after the first render. It only fills the form; saving still needs the usual tap.
  function restoreDraft() {
    const form = $('#sets-form');
    returnWaiting();
    if (!reopened) $('.form-draft-note')?.scrollIntoView({ block: 'center' });
    if (!reopened || !form) return;
    fillForm(form, reopened.fields);
    for (const field of form.elements) {
      const started = reopened.started?.[field.name];
      if (typeof started === 'string') field.dataset.started = started;
    }
    for (const field of form.querySelectorAll('input[name^="rpe"]')) updateEffort(field);
    updateSaveLabel();
    const day = reopened.date === today() ? 'today' : reopened.date;
    const note = document.createElement('p');
    note.className = 'notice warn';
    note.id = 'draft-note';
    note.setAttribute('role', 'status');
    note.textContent = `Not saved yet: your entries for ${day} are back after the app reloaded. Check them, then save. `;
    const discard = document.createElement('button');
    discard.type = 'button';
    discard.className = 'btn secondary';
    discard.dataset.action = 'draft-discard';
    discard.textContent = 'Discard entries';
    note.append(discard);
    form.prepend(note);
    note.scrollIntoView({ block: 'center' });
    askClashes(form);
  }
  function mayLeaveSet() {
    return (!setFormEdited() || confirm('Discard your unsaved set changes?')) &&
      (!checkinEdited() || confirm('Discard your unsaved check-in?'));
  }
  // Leaving Train, or its date, also gives up an unfinished symptom entry.
  function mayLeave() {
    return mayLeaveSet() && mayLeaveSymptoms() && mayLeavePlan();
  }
  function mayLeavePlan() {
    return (!scheduleChoices().length || confirm('Discard your unsaved weekly schedule?')) && mayLeaveEditor();
  }
  function mayLeaveEditor() {
    return !Array.from($('#template-version-form')?.elements ?? []).some((field) => field.name && isChanged(field)) ||
      confirm('Discard your unsaved custom exercise?');
  }
  // Sets for a day that has not come yet are asked about once for that day. Correcting saved ones is not.
  function mayAddLater(entries) {
    if (activeDate <= today() || laterDay === activeDate) return true;
    const saved = new Set(state.logs.filter((log) => log.date === activeDate && log.templateId === chosenTemplate &&
      log.exerciseIndex === chosenExercise).map((log) => log.set));
    if (!entries.some((entry, i) => entry.completed && !saved.has(i + 1))) return true;
    if (!confirm(`This is ${longDay(activeDate)}, not today. Save it there?`)) return false;
    laterDay = activeDate;
    return true;
  }
  const longDay = (date) => new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(dateFromKey(date));
  function mayLeaveSymptoms() {
    return !symptomsBegun() || confirm('Discard your unsaved symptom entry?');
  }
  function checkinEdited() {
    return Array.from($('#metrics-form')?.elements ?? []).some((field) => field.name && field.value !== field.defaultValue);
  }
  // Daily has its own date. It never changes the workout date in Train.
  function showDay(date) {
    dateFromKey(date);
    // A check-in that was already saved for a later day can be corrected; a new one cannot be made.
    if (date > today() && !state.metrics.some((m) => m.date === date)) throw Error('Choose today or an earlier day.');
    if (!mayLeave()) return false;
    dailyDate = date === today() ? null : date;
    goto('daily');
    return true;
  }
  function storedFood() {
    try { return localStorage.getItem(FOOD_KEY); } catch { return null; }
  }
  // The app can stay open past midnight, and food is saved from another page. Redraws only when one of them changed, and says if it did.
  // "Today" moves on, but a day that was picked, a check-in being typed and a workout that was started keep theirs.
  function refresh() {
    const now = today(), newDay = now !== day;
    const views = readViews(localStorage), newLook = JSON.stringify(views) !== JSON.stringify(statsViews);
    statsViews = views; // Another window may have saved a different look or view.
    if (!newDay && !(newLook && ['stats', 'tools'].includes(page)) && (!['dashboard', 'daily', 'report'].includes(page) || storedFood() === drawnFood)) return false;
    let sameSet = true;
    if (newDay) {
      const checkin = page === 'daily' && $('#metrics-form');
      if (checkin && checkinEdited()) dailyDate = checkin.dataset.date;
      else if (checkin && checkin.dataset.date === day) dailyDate = null;
      if (activeDate === day) {
        const typing = page === 'train' && (setFormEdited() || symptomsBegun());
        if (typing || state.logs.some((log) => log.date === day)) keptDay = day;
        else {
          showToday();
          sameSet = false;
        }
      }
      day = now;
      if (['plan', 'tools'].includes(page) && !newLook) return false; // Nothing there depends on the day until the next tap.
    }
    const { form, name } = document.activeElement ?? {};
    renderKeepingTyping(sameSet);
    if (sameSet && form?.id && name) document.getElementById(form.id)?.elements[name]?.focus?.({ preventScroll: true });
    return true;
  }
  // A double tap must not save the untouched set that just replaced the saved one.
  function isRepeatTap() {
    return focusMode && performance.now() - focusMovedAt < 700 && !setFormEdited();
  }

  function trainOptions() {
    const day = weekdayOf(activeDate);
    const selected =
      chosenTemplate && state.templates.some((t) => t.id === chosenTemplate)
        ? chosenTemplate
        : state.assignments[day] || '';
    chosenTemplate = selected;
    const workout = state.templates.find((t) => t.id === selected);
    if (workout) {
      chosenExercise = Math.min(chosenExercise, workout.exercises.length - 1);
      if (focusMode) {
        focusSet = Math.min(Math.max(0, focusSet), workout.exercises[chosenExercise].sets - 1);
      }
    }
    const undo = workout ? lastSavedSet(state, setHistory, { date: activeDate, templateId: selected }) : null;
    const undoLabel = undo ? describeUndo(state, undo).label : '';
    return {
      activeDate, day, kept: activeDate === keptDay && activeDate !== today(), selected, workout, chosenExercise, focusMode, focusSet, pendingCompletedCsv, undoLabel,
      listed: listedWorkouts(state, archivedIds(state, readArchive(localStorage)), activeDate, selected)
    };
  }

  // A plan the owner has just added is one they want to use, so it leaves the archive.
  function showAdded(workouts) {
    const wanted = new Set(workouts.map(w => w.name));
    try { moveWorkouts(localStorage, state, state.templates.filter(t => wanted.has(t.name)).map(t => t.id), false); }
    catch { return toast('The workouts are saved, but still sit in the Archive because this phone could not save the setting.', true); }
    render();
  }

  function viewOptions() {
    if (page === 'dashboard') return {};
    if (page === 'report') {
      return {
        selectedWeekStart,
        strengthJourneyIndex,
        strengthViewMetric,
        strengthHistoryFilter,
        walkerDataUrl
      };
    }
    if (page === 'stats') return { selectedWeekStart, statsTab, statsSort, statsViews, statsMuscle, statsLift, weekLift };
    if (page === 'train') return trainOptions();
    if (page === 'daily') return { dailyDate };
    if (page === 'finish') return { finishId, finishDate, duck: duckChoice };
    if (page === 'plan') {
      return { pendingWorkouts, pendingReturnStage, pendingV103, customizing,
        archived: archivedIds(state, readArchive(localStorage)), archiveOpen: $('#plan-older')?.open };
    }
    return { pendingBackup, resetBackupReady, storagePersistenceStatusLabel, walkerDataUrl, slimeHitEnabled,
      duck: duckChoice, ducks, emotions, sync: sync?.info ?? null, views: statsViews };
  }
  let drawnSync = {};
  function drawSync() {
    if (setSyncSafety(sync.info)) renderKeepingTyping(true);
    const banner = $('.preview-banner');
    banner.textContent = banner.textContent.replace(/NO DEVICE SYNC|SYNC ON/, sync.info.connected ? 'SYNC ON' : 'NO DEVICE SYNC');
    const panel = $('#sync-panel'), html = panel && syncPanel(state, sync.info, syncTime);
    if (panel && (panel !== drawnSync.panel || html !== drawnSync.html)) panel.innerHTML = html;
    drawnSync = { panel, html }; // Drawn only when it changed, so a half-typed sign-in is not lost.
  }

  function timerRemaining() {
    return restClock(floatingRest.getRemaining());
  }
  function inspectWalkerDisplay() {
    const image = $('.fp-walker-sprite');
    const status = $('#walker-render-status');
    if (!image || !status) return;
    const generic = './adventurer-idle.svg';
    const selected = walkerDataUrl;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    // Exactly one visible <img>. Preload replacement off-DOM; never stack a second body.
    function useAvatar(src, successLabel) {
      const probe = new Image();
      const current = () => image.isConnected && walkerDataUrl === selected;
      probe.onload = () => {
        if (!current()) return;
        image.onload = () => {
          if (current()) status.textContent = successLabel;
        };
        image.onerror = () => {
          if (!current()) return;
          image.onload = null;
          image.onerror = null;
          image.src = generic;
          status.textContent = 'Personal image could not be displayed; default character shown.';
        };
        image.src = src;
        if (image.complete && image.naturalWidth > 0) status.textContent = successLabel;
      };
      probe.onerror = () => {
        if (!current()) return;
        image.src = generic;
        status.textContent = 'Personal image could not be displayed; default character shown.';
      };
      probe.src = src;
    }
    if (!selected) {
      status.textContent = 'Default adventurer displayed';
      return;
    }
    if (reduced) {
      status.textContent = 'Reduce Motion: preparing one still frame of your character…';
      createWalkerStill(selected)
        .then((png) => {
          if (!image.isConnected || walkerDataUrl !== selected) return;
          useAvatar(png, 'Your character (still frame). Turn on animations to see walking.');
        })
        .catch(() => {
          if (!image.isConnected || walkerDataUrl !== selected) return;
          image.src = generic;
          status.textContent = 'Personal still could not be created; default character shown.';
        });
      return;
    }
    status.textContent = 'Loading one walking character…';
    useAvatar(selected, 'Personal walker loaded: walking in place toward the right.');
  }
  async function refreshPersistentStorageStatus() {
    const result = await persistentStorageStatus(navigator.storage);
    const labels = {
      granted: 'Persistent storage: Granted by this browser.',
      'not-granted': 'Persistent storage: Not granted.',
      unsupported: 'Persistent storage status: Not supported by this browser.',
      failed: 'Persistent storage status: Could not be checked.'
    };
    storagePersistenceStatusLabel = labels[result];
    const status = $('#storage-persistence-status');
    if (status) status.textContent = storagePersistenceStatusLabel;
  }

  function download(filename, content, mime) {
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  async function readCompletedCsv(files) {
    const read = ++completedRead;
    pendingCompletedCsv = null;
    pendingCompletedSnapshot = null;
    renderKeepingSet();
    try {
      if (storageError) throw Error('Saved workout history is locked; CSV import is disabled.');
      const original = localStorage.getItem(STORAGE_KEY);
      const baseline = original === null ? emptyState() : validateBackup(JSON.parse(original));
      if (JSON.stringify(baseline) !== JSON.stringify(state))
        throw Error('Workout history changed in another tab. Reload before importing.');
      const input = await readCsvBatch(files, 'workout');
      if (read !== completedRead) return;
      if (localStorage.getItem(STORAGE_KEY) !== original)
        throw Error('Workout history changed while reading files. Reload and choose them again.');
      pendingCompletedCsv = previewWorkoutBatch(baseline, input);
      pendingCompletedSnapshot = original;
      renderKeepingSet();
      toast('Completed workout review ready. Nothing saved yet.');
    } catch (error) {
      if (read !== completedRead) return;
      pendingCompletedCsv = null;
      pendingCompletedSnapshot = null;
      renderKeepingSet();
      toast(error.message, true);
    }
  }
  async function readCSV(file) {
    if (!file || file.size > 1_000_000) throw Error('Choose a CSV smaller than 1 MB.');
    if (!/\.csv$/i.test(file.name)) throw Error('Choose a .csv file exported from Excel.');
    pendingWorkouts = restoreTaper(parseWorkouts(await file.text()));
    render();
    toast(`Ready to review ${pendingWorkouts.length} workout(s).`);
  }
  async function readBackup(file) {
    if (!file || file.size > 8_000_000) throw Error('Choose a JSON backup smaller than 8 MB.');
    if (!/\.json$/i.test(file.name)) throw Error('Choose a .json FitnessPilot backup.');
    pendingBackup = null;
    pendingBackup = readBackupText(await file.text());
    render();
    toast('Backup preview ready. No records replaced.');
  }

  function handleClick(event) {
    const shownWeek = selectedWeekStart || mondayOf(day);
    // The timer normally gets here first. If not, a tap meant for yesterday's screen must not save or open anything on the new one.
    if (day !== today() && refresh() && !event.target.closest('[data-page],[data-action="week-prev"],[data-action="week-next"]')) {
      event.preventDefault();
      toast('It is a new day, so this screen was updated. Tap again.');
      return;
    }
    if (event.target.closest('a[href]:not([href^="#"], [target="_blank"], [download])') &&
      ((checkinEdited() && !mayLeaveSet()) || !mayLeaveSymptoms() || !mayLeavePlan())) return event.preventDefault();
    if (event.target.closest('a[href]:not([href^="#"], [target="_blank"], [download])')) giveUpEntries();
    const button = event.target.closest(
      '[data-page],[data-exercise],[data-action],[data-rest],[data-focus-set],[data-template-edit]'
    );
    if (!button) return;
    // The second tap of a double tap on the last Save must not press anything on the new screen.
    if (page === 'finish' && performance.now() - finishOpenedAt < 700) return;
    if (button.dataset.page) {
      if (button.dataset.page === page) return;
      if (!mayLeave()) return;
      if (button.dataset.page === 'daily') dailyDate = null;
      goto(button.dataset.page);
      return;
    }
    if (button.dataset.exercise !== undefined) {
      const next = Number(button.dataset.exercise);
      if (next === chosenExercise) return;
      if (!mayLeaveSet()) return;
      chosenExercise = next;
      selectFocusSet();
      render();
      return;
    }
    if (button.dataset.focusSet !== undefined) {
      const next = Number(button.dataset.focusSet);
      const ex = state.templates.find((t) => t.id === chosenTemplate)?.exercises[chosenExercise];
      if (Number.isInteger(next) && ex && next >= 0 && next < ex.sets) {
        if (next === focusSet) return;
        if (!mayLeaveSet()) return;
        focusSet = next;
        render();
      }
      return;
    }
    if (button.dataset.templateEdit !== undefined) {
      tryAction(() => {
        const id = button.dataset.templateEdit,
          index = Number(button.dataset.exerciseEdit);
        const template = state.templates.find((t) => t.id === id);
        if (!template || !Number.isInteger(index) || !template.exercises[index])
          throw Error('Choose a saved workout exercise.');
        if (!mayLeaveEditor()) return;
        customizing = { id, index };
        render();
        document
          .getElementById('template-version-form')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      return;
    }
    if (button.dataset.rest) {
      tryAction(() => {
        const seconds = intRange(button.dataset.rest, 'Rest', 1, 600);
        floatingRest.start(seconds);
        toast(`Rest timer started: ${seconds} seconds.`);
      });
      return;
    }
    const act = button.dataset.action;
    tryAction(() => {
      if (act === 'open-scheduled-workout' || act === 'open-today-workout') {
        if (!['dashboard', 'report'].includes(page) || !mayLeaveSet()) return;
        const scheduled = act === 'open-scheduled-workout';
        const date = scheduled ? button.dataset.workoutDate : today();
        dateFromKey(date);
        const id = scheduled ? button.dataset.workoutId : state.assignments[weekdayOf(date)] || '';
        if (scheduled && (date < today() || state.assignments[weekdayOf(date)] !== id ||
          !state.templates.some(t => t.id === id))) throw Error('Workout assignment changed. Open Home again.');
        activeDate = date;
        chosenTemplate = id || null;
        chosenExercise = 0;
        focusSet = 0;
        if (button.dataset.focus) focusMode = button.dataset.focus === 'true';
        if (chosenTemplate) resumeFocus();
        goto('train');
        if (!scheduled) $('#active-workout')?.focus();
        return;
      }
      if (act === 'train-today') {
        if (!mayLeave()) return;
        showToday();
        goto('train');
        return;
      }
      if (act === 'open-feature') {
        openFeature(button.dataset.value);
        return;
      }
      if (act === 'duck-run') {
        duck?.run();
        return;
      }
      if (act === 'open-finish') {
        const id = button.dataset.workoutId, date = button.dataset.workoutDate;
        dateFromKey(date);
        if (!state.templates.some((t) => t.id === id)) throw Error('Workout not found.');
        if (mayLeave()) openFinish(id, date);
        return;
      }
      if (act === 'finish-back' || act === 'finish-symptoms') {
        activeDate = finishDate;
        chosenTemplate = finishId;
        chosenExercise = 0;
        focusSet = 0;
        resumeFocus();
        goto('train');
        if (act === 'finish-back') return;
        const form = $('#symptom-form');
        form.elements.timepoint.value = 'after';
        form.scrollIntoView({ block: 'start' });
        form.elements.side.focus({ preventScroll: true });
        return;
      }
      if (act === 'finish-clear') {
        if (finishDate !== today()) throw Error('This check is only for today’s workout.');
        if (!confirm('Save “no symptoms” for right after this workout?\n\nThat means no pain, tingling, numbness, weakness or ' +
          'walking change. A saved check cannot be edited.')) return;
        commit(addSymptomEntry(state, {
          date: finishDate, timepoint: 'after', templateId: finishId, exerciseIndex: null, side: 'none', location: 'none',
          severity: 0, tingling: false, numbness: false, functionChange: 'none', notes: ''
        }), 'After check saved: no symptoms.');
        return;
      }
      if (act === 'open-checkin') {
        if (!showDay(button.dataset.date ?? today())) return;
        const field = $(`#metrics-form [name="${button.dataset.field}"]`);
        field?.scrollIntoView({ block: 'center' });
        field?.focus({ preventScroll: true });
        return;
      }
      if (act === 'open-day') {
        showDay(button.dataset.value);
        return;
      }
      if (act === 'open-stats') {
        statsTab = button.dataset.value;
        selectedWeekStart = null; // Home always describes the current week.
        goto('stats');
        return;
      }
      if (['stats-tab', 'stats-sort', 'stats-muscle'].includes(act)) {
        const value = button.dataset.value;
        if (act === 'stats-tab') statsTab = value;
        else if (act === 'stats-sort') statsSort = value;
        else statsMuscle = value;
        render();
        $(`[data-action="${act}"][data-value="${value}"]`)?.focus();
        return;
      }
      if (act === 'stats-see') { // "See all" keeps the chosen week.
        statsTab = button.dataset.value;
        render();
        $(`[data-action="stats-tab"][data-value="${statsTab}"]`)?.focus();
        return;
      }
      if (act === 'week-lift') {
        weekLift = button.dataset.value;
        render();
        [...document.querySelectorAll('[data-action="week-lift"]')].find(b => b.dataset.value === weekLift)?.focus({ preventScroll: true });
        return;
      }
      if (act === 'app-look') {
        statsViews = saveView(localStorage, statsViews, 'app', button.dataset.value);
        document.dispatchEvent(new Event('app-look'));
        render();
        $('.app-look [aria-pressed="true"]').focus({ preventScroll: true });
        return;
      }
      if (act === 'stats-view') {
        statsViews = saveView(localStorage, statsViews, button.dataset.tab, button.dataset.value);
        render();
        if (isDesign(button.dataset.tab)) { // Stays open, so designs can be compared.
          $('.wk-design').open = true;
          $(`.wk-design [data-tab="${button.dataset.tab}"][aria-pressed="true"]`)?.focus({ preventScroll: true });
        } else $('.st-view summary')?.focus();
        return;
      }
      if (['week-prev', 'week-next', 'week-current', 'week-latest'].includes(act)) {
        if (act === 'week-current') selectedWeekStart = null;
        else if (act === 'week-latest') {
          const recent = latestLoggedWeek(recordsUpTo(state, null, today()).state);
          if (!recent) throw Error('No saved working sets found in this app yet.');
          selectedWeekStart = recent;
        } else {
          const week = shiftWeek(shownWeek, act === 'week-prev' ? -1 : 1);
          selectedWeekStart = week === mondayOf(today()) ? null : week; // The current week keeps following the calendar.
        }
        render();
        // The keyboard stays where it was. "Current week" and "Back to today" disappear once used.
        ($(`[data-action="${act}"]`) ?? $('[data-action="week-prev"]') ?? $(`[data-action="stats-tab"][data-value="${statsTab}"]`))?.focus({ preventScroll: true });
        return;
      }
      if (act === 'return-stage-cancel') {
        pendingReturnStage = null;
        render();
        return;
      }
      if (act === 'return-stage-save') {
        if (storageError) throw Error('Saved data is locked; return-to-training templates cannot be added.');
        const pending = pendingReturnStage;
        if (!pending) throw Error('Preview a Coverage-First plan first.');
        if (localStorage.getItem(STORAGE_KEY) !== pending.snapshot) {
          pendingReturnStage = null;
          render();
          throw Error('Saved data changed since your preview. Review the stage again.');
        }
        const sources = pending.ids.filter(Boolean).map((id) => state.templates.find((t) => t.id === id));
        const selected = generateOneSetCoverage(sources);
        const out = addWorkouts(state, selected.workouts, false);
        if (!out.added) {
          toast('These return-to-training templates are already in your library. Nothing changed.');
          return;
        }
        const stageName = `Coverage-First, one set per upper exercise (${selected.percentage}% of eligible upper-body sets)`;
        if (
          !confirm(
            `Add ${out.added} NEW ${stageName} workout templates? The original workouts, schedule and completed sets remain unchanged. ` +
              `No stage or load advances automatically.`
          )
        )
          return;
        pendingReturnStage = null;
        commit(
          out.state,
          `Added ${out.added} return-to-training templates: ${stageName}. Assign days manually in Plan.`
        );
        showAdded(selected.workouts);
        return;
      }
      if (act === 'cancel-customize') {
        customizing = null;
        render();
        return;
      }
      if (act === 'equivalence-link') {
        const choice = $('#equivalence-candidate')?.value || '';
        const [tIndex, eIndex] = choice.split(':').map(Number);
        const earlier = state.templates[tIndex];
        if (!choice || !earlier || !Number.isInteger(eIndex) || !earlier.exercises[eIndex])
          throw Error('Choose an earlier exercise to link.');
        const here = state.templates.find((t) => t.id === chosenTemplate)?.exercises[chosenExercise];
        if (!here) throw Error('Choose an exercise first.');
        if (
          !linkCandidates(state, chosenTemplate, chosenExercise).some(
            (c) => c.templateId === earlier.id && c.exerciseIndex === eIndex
          )
        )
          throw Error('That exercise cannot be linked here.');
        if (
          !confirm(
            `Link "${earlier.exercises[eIndex].name}" (${earlier.name}) as earlier history of "${here.name}"? ` +
              `Its sets will appear on this exercise's Strength Journey chart and as a starting-weight reference only. ` +
              `Pain logged for one of them will also pause the other. ` +
              `Progression still uses only this exercise's own sessions. No saved sets are changed.`
          )
        )
          return;
        commit(
          addExerciseEquivalence(
            state,
            {
              from: { templateId: earlier.id, exerciseIndex: eIndex },
              to: { templateId: chosenTemplate, exerciseIndex: chosenExercise },
              approvedDate: today()
            },
            undefined,
            { confirmed: true }
          ),
          'Earlier history linked. No saved sets were changed.'
        );
        return;
      }
      if (act === 'active-sets-change') {
        const here = state.templates.find((t) => t.id === chosenTemplate)?.exercises[chosenExercise];
        if (!here) throw Error('Choose an exercise first.');
        const count = intRange($('#active-sets-count')?.value, 'Active sets', 1, here.sets);
        if (
          !confirm(
            `Do ${count} of ${here.sets} planned sets of "${here.name}" for now? ` +
              `You are setting this yourself; the app never changes it. ` +
              `Saved sets stay exactly as they are, and next-session targets will compare against ${count} set(s).`
          )
        )
          return;
        commit(
          setActiveSets(
            state,
            { templateId: chosenTemplate, exerciseIndex: chosenExercise, count },
            { confirmed: true }
          ),
          `Active sets saved: ${count} of ${here.sets}. No saved sets were changed.`
        );
        return;
      }
      if (act === 'clearance-record') {
        const here = state.templates.find((t) => t.id === chosenTemplate)?.exercises[chosenExercise];
        if (!here) throw Error('Choose an exercise first.');
        const clearedBy = $('#clearance-by')?.value ?? '',
          clearedDate = $('#clearance-date')?.value ?? '',
          note = $('#clearance-note')?.value ?? '';
        dateFromKey(clearedDate);
        if (clearedDate > today()) throw Error('Clearance date cannot be in the future.');
        if (!clearedBy.trim()) throw Error('Enter who gave the clearance.');
        if (
          !confirm(
            `You are recording a clearance that a clinician (${clearedBy.trim()}) gave you on ${clearedDate} ` +
              `for "${here.name}". FitnessPilot does not verify this and it is not medical advice. ` +
              `Progression suggestions for this exercise will then follow the normal symptom, recovery and effort checks. Record it?`
          )
        )
          return;
        commit(
          recordExerciseClearance(
            state,
            { templateId: chosenTemplate, exerciseIndex: chosenExercise, clearedDate, clearedBy, note },
            undefined,
            { confirmed: true }
          ),
          'Clearance recorded as given by a clinician. Not verified by the app. No saved sets were changed.'
        );
        return;
      }
      if (act === 'clearance-revoke') {
        const id = button.dataset.clearanceId;
        if (
          !confirm(
            'Revoke this clearance? The exercise returns to [PT Review] reference-only status. ' +
              'The record stays visible as revoked; no saved sets are changed.'
          )
        )
          return;
        commit(
          revokeExerciseClearance(state, id, today(), { confirmed: true }),
          'Clearance revoked. No saved sets were changed.'
        );
        return;
      }
      if (act === 'equivalence-unlink') {
        const id = button.dataset.linkId;
        if (!confirm('Remove this link? Only the link is removed; all saved sets stay exactly as they are.'))
          return;
        commit(
          removeExerciseEquivalence(state, id, { confirmed: true }),
          'Link removed. No saved sets were changed.'
        );
        return;
      }
      if (act === 'quick-reps-minus' || act === 'quick-reps-plus' || act === 'quick-rpe') {
        if (!focusMode) throw Error('Switch to Focus Mode for quick entry.');
        const form = $('#sets-form');
        if (!form) throw Error('The current set form is unavailable.');
        if (act === 'quick-rpe') {
          const input = form.elements[`rpe${focusSet}`];
          if (!input) throw Error('The current RPE field is unavailable.');
          input.value = chooseRpe(button.dataset.quickRpe);
          input.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
          const input = form.elements[`reps${focusSet}`];
          if (!input) throw Error('The current reps field is unavailable.');
          input.value = stepReps(input.value, act === 'quick-reps-plus' ? 1 : -1);
          updateSaveLabel();
        }
        return; // No commit; the existing Save this set is still required.
      }
      if (act === 'focus-repeat') {
        if (!focusMode) throw Error('Switch to Focus Mode first.');
        if (pausedHere()) throw Error('This lift is paused. Type what you did instead.');
        const choice = repeatLastSessionSet(state, {
          date: activeDate,
          templateId: chosenTemplate,
          exerciseIndex: chosenExercise,
          set: focusSet + 1
        });
        if (!choice) throw Error('No eligible earlier saved set to copy.');
        const form = $('#sets-form');
        if (!form) throw Error('The current set form is unavailable.');
        const kg = form.elements[`kg${focusSet}`],
          reps = form.elements[`reps${focusSet}`];
        if (!kg || !reps) throw Error('Weight/reps fields are unavailable.');
        const edited = kg.value !== kg.defaultValue || reps.value !== reps.defaultValue;
        if (edited && !confirm('Replace your unsaved weight and reps with the previously saved set?')) return;
        kg.value = String(choice.kg);
        reps.value = String(choice.reps);
        updateSaveLabel();
        toast(
          `Copied saved set ${choice.sourceSet}. Check weight and reps, rate today’s effort if known, then save.`
        );
        return;
      }
      if (act === 'undo-set') {
        const undo = lastSavedSet(state, setHistory, { date: activeDate, templateId: chosenTemplate });
        if (!undo) throw Error('No saved set to undo in this workout.');
        if (!mayLeaveSet()) return;
        const { question, done } = describeUndo(state, undo);
        if (!confirm(question)) return;
        const next = undoSavedSet(state, undo);
        commit(next, done, { replaceSets: true });
        setHistory = setHistory.filter((change) => change !== undo);
        if (!undo.before) floatingRest.afterSave(0);
        chosenExercise = undo.after.exerciseIndex;
        focusSet = undo.after.set - 1;
        render();
        return;
      }
      if (act === 'form-draft-discard') {
        const form = button.form;
        if (!confirm(form.id === 'metrics-form' ? 'Discard your unsaved check-in?' : 'Discard your unsaved symptom entry?')) return;
        form.reset();
        cameBack.delete(form.id);
        render();
        return;
      }
      if (act === 'draft-discard') {
        if (mayLeaveSet()) render();
        return;
      }
      if (act === 'focus-toggle') {
        if (!mayLeaveSet()) return;
        focusMode = !focusMode;
        if (focusMode) resumeFocus();
        render();
        return;
      }
      if (act === 'save-controlled') {
        const form = $('#sets-form');
        if (!focusMode || !form) throw Error('Switch to Focus Mode first.');
        if (isRepeatTap() || !form.reportValidity()) return;
        const technique = form.elements.technique;
        const chosen = technique.value;
        if (chosen === 'unstable') throw Error('Technique is set to Unstable. Use Save this set, or change it first.');
        technique.value = 'controlled';
        form.requestSubmit();
        if (form.isConnected) technique.value = chosen; // The save failed; keep the owner's choice.
        return;
      }
      if (act === 'vt-add') {
        if (storageError) throw Error('Saved data is locked. Cannot add workouts.');
        const out = addTaper(state);
        if (!out.added) return toast('V10.4 workouts already added.');
        if (!confirm(`Add ${out.added} V10.4 workouts? Days stay unassigned. Lower days require PT review.`)) return;
        if (syncStored()) {
          $('#vt-plan').open = true;
          throw Error('Your records changed in another window. This page is now up to date. Tap again to add the workouts.');
        }
        const choices = Array.from($('#schedule-form').querySelectorAll('select'), input => input.value);
        commit(out.state, 'V10.4 workouts added. Choose eligible days and save the schedule separately.');
        choices.forEach((id, i) => { $('#day' + i).value = id; });
        $('#vt-plan').open = true;
        return;
      }
      if (act === 'add-set') {
        const { key } = button.dataset, { week } = muscleWeek(state, mondayOf(today()), today());
        const { lift } = checkAddSet(state, week, today(), key);
        if (!lift) throw Error('That set can no longer be added. Check the answer again.');
        if (!confirm(`Do ${lift.now + 1} sets of "${lift.name}" from now on? Your saved sets stay exactly as they are.`)) return;
        commit(addOneSet(state, week, today(), key, { confirmed: true }), `Set ${lift.now + 1} added to Train.`);
        $('#st-add-lift')?.focus({ preventScroll: true });
        return;
      }
      if (act === 'vt-csv') {
        download('V10.4_V-taper_FitnessPilot_Import.csv', taperCsv(), 'text/csv;charset=utf-8');
        return;
      }
      if (act === 'archive-hide' || act === 'archive-show') {
        const hide = act === 'archive-hide', id = button.dataset.value, name = state.templates.find(t => t.id === id)?.name;
        const choices = Array.from($('#schedule-form').querySelectorAll('select'), input => input.value);
        if (hide && choices.includes(id)) throw Error('This workout is chosen for a day above. Change that day first.');
        moveWorkouts(localStorage, state, [id], hide);
        render();
        choices.forEach((value, i) => { $('#day' + i).value = value; });
        $('#plan-older > summary')?.focus({ preventScroll: true });
        toast(hide ? `${name} moved to the Archive. Its saved sets stay.` : `${name} is back in your lists.`);
        return;
      }
      if (act === 'v103-preview') {
        if (storageError) throw Error('Saved data is locked. V10.3 import preview cannot continue.');
        pendingV103 = { workouts: v103Templates(), snapshot: localStorage.getItem(STORAGE_KEY) };
        render();
        document.querySelector('#v103-import [role=status]')?.scrollIntoView({ behavior: 'instant', block: 'center' });
        return;
      }
      if (act === 'v103-apply') {
        if (storageError) throw Error('Saved data is locked. Cannot import V10.3.');
        const pending = pendingV103;
        if (!pending) throw Error('Preview the V10.3 import before confirming.');
        if (localStorage.getItem(STORAGE_KEY) !== pending.snapshot) {
          pendingV103 = null;
          render();
          throw Error('Saved workout data changed after your V10.3 preview. Preview it again.');
        }
        const out = addWorkouts(state, pending.workouts, false);
        if (!out.added) {
          pendingV103 = null;
          showAdded(pending.workouts);
          toast('V10.3 workouts were already saved. They now show in your lists.');
          return;
        }
        if (
          !confirm(
            `Add ${out.added} V10.3 workout templates and skip ${out.skipped} existing? ` +
              `This will NOT assign days, clear PT review or modify completed workouts.`
          )
        )
          return;
        commit(
          out.state,
          `Added ${out.added} V10.3 templates; skipped ${out.skipped} already present. Assign eligible days manually in Plan.`
        );
        showAdded(pending.workouts);
        return;
      }
      if (act === 'v103-cancel') {
        pendingV103 = null;
        render();
        return;
      }
      if (act === 'v103-csv') {
        download('V10.3_Home_FitnessPilot_Import.csv', V103_CSV, 'text/csv;charset=utf-8');
        return;
      }
      if (act === 'v102-add') {
        const result = addWorkouts(state, v102Templates(), false);
        if (result.added)
          commit(
            result.state,
            `Added ${result.added} V10.2 templates. Existing saved sets and schedule are unchanged.`
          );
        else toast('V10.2 workouts were already saved. They now show in your lists.');
        showAdded(v102Templates());
      }
      if (act === 'v102-csv')
        download('V10.2_Home_FitnessPilot_Import.csv', V102_CSV, 'text/csv;charset=utf-8');
      if (act === 'v101-add') {
        const out = addWorkouts(state, v101Templates(), false);
        if (out.added)
          commit(
            out.state,
            `Added ${out.added} V10.1 templates. Your schedule and workout history are unchanged.`
          );
        else toast('V10.1 workouts were already saved. They now show in your lists.');
        showAdded(v101Templates());
      }
      if (act === 'v101-csv')
        download('V10.1_Home_FitnessPilot_Import.csv', V101_CSV, 'text/csv;charset=utf-8');
      if (act === 'starter') {
        if (!confirm('Add the example four-day workout plan? Existing logs will not change.')) return;
        const out = addWorkouts(state, parseWorkouts(STARTER_CSV), true);
        commit(out.state, `Added ${out.added} workout templates.`);
      }
      if (act === 'completed-csv-blank') {
        if (!chosenTemplate) throw Error('Select a workout in Train first.');
        download(
          'FitnessPilot-completed-session-' + activeDate + '.csv',
          blankCompletedCsv(state, activeDate, chosenTemplate),
          'text/csv;charset=utf-8'
        );
        toast('Blank completed-session CSV downloaded. Fill actual kg/reps, then import it here.');
        return;
      }
      if (act === 'completed-csv-pick') {
        $('#completed-workout-file').click();
        return;
      }
      if (act === 'completed-csv-backup') {
        if (storageError) throw Error('Saved data is locked. Cannot back up before import.');
        download(
          'FitnessPilot-PREVIEW-before-session-import-' + today() + '.json',
          JSON.stringify(state, null, 2) + '\n',
          'application/json'
        );
        toast('Backup prepared. Verify it is saved before ticking confirmation.');
        return;
      }
      if (act === 'completed-csv-cancel') {
        completedRead++;
        pendingCompletedCsv = null;
        pendingCompletedSnapshot = null;
        renderKeepingSet();
        return;
      }
      if (act === 'completed-csv-apply') {
        if (storageError) throw Error('Saved data is locked. Import refused.');
        if (!pendingCompletedCsv || !pendingCompletedCsv.add.length)
          throw Error('Preview a CSV with new completed sets first.');
        if (!$('#completed-import-backup-ack')?.checked)
          throw Error('Save and acknowledge a current JSON backup before applying.');
        if (localStorage.getItem(STORAGE_KEY) !== pendingCompletedSnapshot) {
          pendingCompletedCsv = null;
          pendingCompletedSnapshot = null;
          renderKeepingSet();
          throw Error('Workout history changed since CSV preview. Choose the CSV again and recheck.');
        }
        const later = laterDatesNote(pendingCompletedCsv.add, today());
        if (
          !confirm(
            (later && later + '\n\n') +
              'Add ' +
              pendingCompletedCsv.add.length +
              ' actual completed sets to your saved history? No existing sets will be replaced.'
          )
        )
          return;
        if (!mayLeaveSet()) return;
        if (localStorage.getItem(STORAGE_KEY) !== pendingCompletedSnapshot) {
          pendingCompletedCsv = null;
          pendingCompletedSnapshot = null;
          renderKeepingSet();
          throw Error('Workout history changed during confirmation. Reload and review the files again.');
        }
        const count = pendingCompletedCsv.add.length;
        const baseline = pendingCompletedSnapshot === null ? emptyState() : validateBackup(JSON.parse(pendingCompletedSnapshot));
        const next = applyCompletedCsv(baseline, pendingCompletedCsv);
        commit(next, 'Imported ' + count + ' completed working sets; saved history preserved.', { replaceSets: true });
        pendingCompletedCsv = null;
        pendingCompletedSnapshot = null;
        render();
        return;
      }
      if (act === 'pick-csv') $('#csv-file').click();
      if (act === 'cancel-csv') {
        pendingWorkouts = null;
        render();
      }
      if (act === 'confirm-csv') {
        if (!pendingWorkouts) throw Error('Choose a CSV first.');
        const missing = notInstalled(state, pendingWorkouts), out = addWorkouts(state, missing);
        out.skipped += pendingWorkouts.length - missing.length;
        pendingWorkouts = null;
        commit(out.state, `Imported ${out.added}; skipped ${out.skipped} identical template(s).`);
      }
      if (act === 'latest-ul') {
        const result = addWorkouts(state, parseWorkouts(RECOVERY_UL_CSV));
        if (result.added)
          commit(
            result.state,
            `Added ${result.added} Recovery UL templates. Assign them in the schedule above.`
          );
        else toast('Recovery UL workouts were already saved. They now show in your lists.');
        showAdded(parseWorkouts(RECOVERY_UL_CSV));
      }
      if (act === 'latest-ul-csv')
        download('Recovery-Optimized-UL.csv', RECOVERY_UL_CSV + '\r\n', 'text/csv;charset=utf-8');
      if (act === 'unified-ul') {
        const result = addWorkouts(state, parseWorkouts(UNIFIED_UL_CSV));
        if (result.added)
          commit(result.state, `Added ${result.added} Unified UL templates. Assign them in Plan.`);
        else toast('Unified UL workouts were already saved. They now show in your lists.');
        showAdded(parseWorkouts(UNIFIED_UL_CSV));
      }
      if (act === 'unified-ul-csv')
        download('Recovery-Optimized-UL-Unified.csv', UNIFIED_UL_CSV + '\r\n', 'text/csv;charset=utf-8');
      if (act === 'example-csv')
        download('UpperLower-4-Day.csv', STARTER_CSV + '\r\n', 'text/csv;charset=utf-8');
      if (act === 'tracking-reset-apply') {
        if (storageError) throw Error('Stored data is locked; do not reset it.');
        if (!resetBackupReady) throw Error('First download and check a matching current backup in Tools.');
        if (!$('#tracking-reset-ack')?.checked) throw Error('Confirm that the backup was saved and checked.');
        if ($('#tracking-reset-word')?.value !== 'RESET LOGS')
          throw Error('Type RESET LOGS exactly to confirm.');
        if (localStorage.getItem(STORAGE_KEY) !== JSON.stringify(state))
          throw Error(
            'Saved data changed since it was loaded. Reload and verify another backup before resetting.'
          );
        const preview = resetTrackingData(state);
        if (
          !confirm(
            `Permanently remove ${preview.counts.setsRemoved} recorded sets, ${preview.counts.checkinsRemoved} daily check-ins and ` +
              `${preview.counts.symptomsRemoved} symptom entries` +
              `${preview.counts.restartDateCleared ? ' and clear the Strength Journey start date' : ''}? ` +
              `Keep ${preview.counts.templatesKept} workout templates and weekday assignments? This cannot be undone without a backup.`
          )
        )
          return;
        replaceRecords(() => {
          const applied = resetTrackingData(state, { apply: true });
          commit(
            applied.nextState,
            'Recorded training and check-in history reset. Workout templates and schedules kept.'
          );
          pendingBackup = null;
          render();
        });
        return;
      }
      if (act === 'walker-pick') {
        $('#walker-file').click();
        return;
      }
      if (act === 'walker-apply') {
        startWalkerApply();
        return;
      }
      if (act === 'walker-remove') {
        if (!walkerDataUrl) {
          toast('No private walking avatar to remove.');
          return;
        }
        if (!confirm('Remove the private walking picture? Saved workouts remain unchanged.')) return;
        try {
          localStorage.removeItem(WALKER_KEY);
        } catch {
          throw Error('Could not remove the avatar; no changes made.');
        }
        walkerDataUrl = null;
        pendingWalkerFile = null;
        render();
        toast('Private avatar removed.');
        return;
      }
      if (act === 'backup-verify') {
        const report = verifyLocalSnapshot(state, localStorage.getItem(STORAGE_KEY));
        toast(
          `Saved data checked: ${report.templates} templates, ${report.sets} sets, ${report.symptoms} symptom observations. ` +
            `No data changed.`
        );
      }
      if (act === 'logbook-export') {
        download(
          `FitnessPilot-workout-history-${today()}.csv`,
          workoutLogbookCsv(state),
          'text/csv;charset=utf-8'
        );
        toast('Workout logbook CSV prepared. Store this personal file privately.');
      }
      if (act === 'backup-export') {
        if (storageError) throw Error('Cannot export invalid records safely.');
        resetBackupReady = false;
        download(
          `FitnessPilot-PREVIEW-backup-${today()}.json`,
          JSON.stringify(state, null, 2) + '\n',
          'application/json'
        );
        render();
        toast('Workout JSON prepared. Save the file, then use Check downloaded backup (.json).');
        return;
      }
      if (act === 'storage-persist') {
        if (storagePersistenceRequestPending) return;
        storagePersistenceRequestPending = true;
        button.disabled = true;
        requestPersistentStorage(navigator.storage)
          .then(async (result) => {
            await refreshPersistentStorageStatus();
            const messages = {
              granted: 'Browser granted persistent storage. Keep downloading backups.',
              denied: 'Browser declined persistent storage. You can request again later.',
              unsupported:
                'This browser does not support persistent storage requests. Keep downloading backups.',
              failed: 'Browser storage request failed. You can request again later.'
            };
            toast(messages[result], result === 'failed');
          })
          .catch(() => toast('Persistent storage request could not be completed.', true))
          .finally(() => {
            storagePersistenceRequestPending = false;
            if (button.isConnected) button.disabled = false;
          });
        return;
      }
      if (act === 'backup-pick') $('#backup-file').click();
      if (act === 'backup-file-check') $('#backup-check-file').click();
      if (act === 'restore-cancel') {
        pendingBackup = null;
        render();
      }
      if (act === 'restore-confirm') {
        if (!pendingBackup) throw Error('Choose a backup file first.');
        if ($('#restore-word')?.value !== 'REPLACE') throw Error('Type REPLACE to confirm.');
        if (
          !confirm(
            'Replace ALL current local sets, workouts and check-ins with this backup? Export your existing backup first.'
          )
        )
          return;
        const next = pendingBackup;
        replaceRecords(() => {
          commit(next, 'Backup restored. Previous local data replaced.');
          pendingBackup = null;
          render();
        });
      }
      if (act === 'calendar') {
        download(
          `FitnessPilot-weekly-reminders-${today()}.ics`,
          calendarICS(state),
          'text/calendar;charset=utf-8'
        );
        toast('Calendar file prepared. Import events into your calendar.');
      }
      if (act === 'stop-timer') {
        floatingRest.stop();
        toast('Timer stopped.');
      }
    });
  }
  function updateEffort(field) {
    const details = field.closest('[data-effort]');
    const choice = field.form.querySelector(`input[name="rir${details.dataset.effort}"]:checked`);
    if (choice && rpeFromRir(choice.value) !== field.value) choice.checked = false;
    const unsure = choice?.checked && choice.value === 'unsure';
    details.querySelector('summary span').textContent = effortSummary(field.value, unsure);
  }

  function handleChange(event) {
    const target = event.target;
    if (target.id === 'st-add-lift') {
      statsLift = target.value;
      render();
      $('#st-add-lift')?.focus({ preventScroll: true });
      return;
    }
    if (target.id === 'vt-extra') {
      tryAction(() => { $('#vt-impact').innerHTML = impactTable(Number(target.value)); });
      return;
    }
    if (target.matches('#sets-form input[type="radio"][name^="rir"]')) {
      tryAction(() => {
        const field = target.form.elements['rpe' + target.name.slice(3)];
        field.value = rpeFromRir(target.value);
        updateEffort(field);
      });
      return;
    }
    if (target.id === 'walker-file') {
      const file = target.files?.[0];
      target.value = '';
      if (!file) return;
      try {
        pendingWalkerFile = validateWalkerFile(file);
        const status = $('#walker-status');
        if (status) status.textContent = 'Selected ' + file.name + '. Tap Apply selected avatar.';
      } catch (error) {
        pendingWalkerFile = null;
        toast(error.message, true);
      }
      return;
    }
    if (target.id === 'duck-theme') {
      tryAction(() => {
        try {
          saveDuck(localStorage, target.value);
          duckChoice = target.value;
        } finally {
          renderKeepingSet();
          $('#duck-theme')?.focus({ preventScroll: true });
        }
      });
      return;
    }
    if (target.id === 'duck-emotions') {
      tryAction(() => {
        try {
          saveEmotions(localStorage, target.value);
          emotions = target.value;
        } finally {
          target.value = emotions;
          refreshRoam();
        }
      });
      return;
    }
    if (target.id === 'duck-roam') {
      tryAction(() => {
        try {
          saveRoam(localStorage, Number(target.value));
          ducks = Number(target.value);
        } finally {
          target.value = String(ducks);
          refreshRoam();
        }
      });
      return;
    }
    if (target.id === 'slime-hit-enabled') {
      try {
        localStorage.setItem(SLIME_HIT_SETTING, target.checked ? 'on' : 'off');
        slimeHitEnabled = target.checked;
        toast(slimeHitEnabled ? 'Slime reaction enabled.' : 'Slime reaction disabled.');
      } catch {
        target.checked = slimeHitEnabled;
        toast('Could not save slime setting; no change made.', true);
      }
      return;
    }
    if (target.id === 'strength-metric') {
      if (!['load', 'volume'].includes(target.value)) {
        toast('Choose a valid chart measurement.', true);
        return;
      }
      strengthViewMetric = target.value;
      render();
      return;
    }
    if (target.id === 'strength-history-filter') {
      if (!['all', 'recent10', 'recent3'].includes(target.value)) {
        toast('Choose a valid history filter.', true);
        return;
      }
      strengthHistoryFilter = target.value;
      render();
      return;
    }
    if (target.id === 'strength-exercise') {
      const index = Number(target.value);
      if (!Number.isInteger(index) || index < 0) throw Error('Choose a valid strength exercise.');
      strengthJourneyIndex = index;
      render();
      return;
    }
    if (target.id === 'daily-date') {
      if (target.value === $('#metrics-form').dataset.date) return;
      let shown = false;
      tryAction(() => { shown = showDay(target.value); });
      if (!shown) target.value = $('#metrics-form').dataset.date;
      return;
    }
    if (target.id === 'active-date') {
      if (!mayLeave()) {
        target.value = activeDate;
        return;
      }
      tryAction(() => {
        activeDate = target.value;
        chosenExercise = 0;
        chosenTemplate = state.assignments[weekdayOf(activeDate)] || null;
        focusSet = 0;
        resumeFocus();
        render();
      });
    }
    if (target.id === 'active-workout') {
      if (!mayLeaveSet()) {
        target.value = chosenTemplate || state.assignments[weekdayOf(activeDate)] || '';
        return;
      }
      chosenTemplate = target.value;
      chosenExercise = 0;
      resumeFocus();
      render();
    }
    if (target.id === 'symptom-template') {
      const tmpl = state.templates.find((t) => t.id === target.value);
      const list = $('#symptom-exercise');
      if (list) {
        const lost = list.value === '?'; // Its exercise is gone, so "Whole workout" must be a choice, not a leftover.
        list.innerHTML = symptomExerciseOptions(tmpl);
        list.setCustomValidity('');
        if (lost && tmpl) chooseAgain(list, 'Choose the exercise again.');
      }
    }
    if (['symptom-template', 'symptom-exercise'].includes(target.id) && target.value !== '?') target.setCustomValidity('');
    if (target.id === 'completed-workout-file') {
      const files = Array.from(target.files || []);
      target.value = '';
      if (files.length) readCompletedCsv(files);
      return;
    }
    if (target.id === 'csv-file') {
      const file = target.files?.[0];
      target.value = '';
      if (file) readCSV(file).catch((e) => toast(e.message, true));
    }
    if (target.id === 'backup-file') {
      const file = target.files?.[0];
      target.value = '';
      if (file)
        readBackup(file).catch((e) => {
          pendingBackup = null;
          render();
          toast(e.message, true);
        });
    }
    if (target.id === 'backup-check-file') {
      const file = target.files?.[0];
      target.value = '';
      if (file)
        (async () => {
          resetBackupReady = false;
          if (file.size > 8_000_000 || !/\.json$/i.test(file.name))
            throw Error('Choose a .json backup smaller than 8 MB.');
          resetBackupReady = false;
          const raw = await file.text();
          const summary = inspectBackupFileText(raw);
          const current = JSON.stringify(state);
          const checked = JSON.stringify(validateBackup(JSON.parse(raw)));
          resetBackupReady =
            !storageError && checked === current && localStorage.getItem(STORAGE_KEY) === current;
          if (resetBackupReady) {
            try {
              markWorkoutBackupChecked(localStorage, today());
            } catch (error) {
              render();
              toast(`Backup matches, but ${error.message}`, true);
              return;
            }
          }
          render();
          toast(
            resetBackupReady
              ? `Matching workout backup verified: ${summary.templates} templates and ${summary.sets} recorded sets. ` +
                `Checked date recorded as today; nothing restored.`
              : 'Backup file valid but does not match current browser records. Nothing restored; a matching backup is required to reset.'
          );
        })().catch((error) => {
          resetBackupReady = false;
          render();
          toast(error.message, true);
        });
    }
  }
  function handleSubmit(event) {
    event.preventDefault();
    const form = event.target;
    tryAction(() => {
      if (form.id === 'strength-start-form') {
        const start = form.elements.start.value;
        if (start) {
          dateFromKey(start);
          if (start > today()) throw Error('Day 1 cannot be in the future.');
        }
        const next = structuredClone(state);
        if (start) next.strengthJourneyStartDate = start;
        else delete next.strengthJourneyStartDate;
        strengthJourneyIndex = 0;
        commit(
          next,
          start
            ? 'Journey start date saved. Your earlier workout history remains intact.'
            : 'Journey start reset to first saved session. History unchanged.'
        );
        return;
      }
      if (form.id === 'strength-step-form') {
        const raw = form.elements.step.value;
        const value = raw === '' ? null : Number(raw);
        const next = setExerciseStep(state, chosenTemplate, chosenExercise, value);
        commit(next, value === null ? 'Exercise override cleared.' : 'Exercise increment saved. Sets unchanged.');
        return;
      }
      if (form.id === 'return-stage-form') {
        if (storageError)
          throw Error('Saved data is locked. Return-to-training preview cannot use unreadable records.');
        const ids = DAYS.map((_, i) => form.elements[`returnDay${i}`].value);
        const sources = ids.filter(Boolean).map((id) => state.templates.find((t) => t.id === id));
        if (!sources.length) throw Error('Choose at least one source workout from your library.');
        if (sources.some((t) => !t || t.returnStagePercent))
          throw Error('Choose existing source workouts, not a generated return stage.');
        generateOneSetCoverage(sources); // Read-only validation before recording a preview.
        pendingReturnStage = { ids, snapshot: localStorage.getItem(STORAGE_KEY) };
        render();
        document.getElementById('return-stage-panel')?.scrollIntoView({ block: 'start' });
        return;
      }
      if (form.id === 'template-version-form') {
        if (!customizing) throw Error('Select a saved exercise to customize first.');
        const changes = Object.fromEntries(
          ['name', 'muscle', 'sets', 'min', 'max', 'rest', 'sourceNote'].map((key) => [
            key,
            form.elements[key].value
          ])
        );
        const out = createExerciseVersion(state, customizing.id, customizing.index, changes);
        if (
          !confirm(
            `Add "${out.template.name}" as a NEW workout? Your original, schedules, and logged sets remain unchanged.`
          )
        )
          return;
        // The form stays until the save went through: another window may have saved first, and then nothing typed may be lost.
        commit(out.state, `Custom workout "${out.template.name}" added. Assign it in Plan when ready.`);
        customizing = null;
        render();
        return;
      }
      if (form.id === 'schedule-form') {
        const next = structuredClone(state);
        const assignments = {};
        for (let i = 0; i < 7; i++) {
          const id = form.elements[`day${i}`].value;
          if (id) {
            if (!state.templates.some((t) => t.id === id))
              throw Error(`Unknown workout selected for ${DAY_NAMES[i]}.`);
            assignments[i] = id;
          }
        }
        const newlyAssignedPT = Object.entries(assignments).some(
          ([day, id]) => state.assignments[day] !== id && isPTReview(state.templates.find((t) => t.id === id))
        );
        if (
          newlyAssignedPT &&
          !confirm(
            'This workout is marked [PT Review] and is NOT clinically cleared. ' +
              'Assigning it is only scheduling, not medical approval. Continue?'
          )
        )
          return;
        next.assignments = assignments;
        commit(next, 'Weekly schedule saved. Existing logs preserved.');
      }
      if (form.id === 'sets-form') {
        if (isRepeatTap()) return;
        if (showClash(form)) throw Error('Choose which values to keep first. Nothing was saved.');
        if (!chosenTemplate) throw Error('Select a workout first.');
        const template = state.templates.find((t) => t.id === chosenTemplate);
        const exercise = template?.exercises[chosenExercise];
        if (!exercise) throw Error('Select a valid exercise.');
        const shared = {
          rest: form.elements.rest.value,
          notes: form.elements.notes.value,
          tempo: form.elements.tempo.value,
          difficulty: form.elements.difficulty.value,
          technique: form.elements.technique.value
        };
        // In standard mode do not copy set 1 feedback onto new or differently rated sets.
        const savedFeedback = (i, field) => shared[field] !== 'keep' ? shared[field] :
          state.logs.find(row => row.date === activeDate && row.templateId === chosenTemplate &&
            row.exerciseIndex === chosenExercise && row.set === i + 1)?.[field] ?? '';
        const entries = focusMode
          ? focusEntries(exercise.sets, focusSet, {
              ...shared,
              kg: form.elements[`kg${focusSet}`].value,
              reps: form.elements[`reps${focusSet}`].value,
              rpe: form.elements[`rpe${focusSet}`].value
            })
          : Array.from({ length: exercise.sets }, (_, i) => ({
              ...shared,
              technique: savedFeedback(i, 'technique'),
              difficulty: savedFeedback(i, 'difficulty'),
              completed: form.elements[`done${i}`].checked,
              kg: form.elements[`kg${i}`].value,
              reps: form.elements[`reps${i}`].value,
              rpe: form.elements[`rpe${i}`].value
            }));
        const where = { date: activeDate, templateId: chosenTemplate, exerciseIndex: chosenExercise };
        if (!mayAddLater(entries)) {
          toast('Nothing was saved.');
          return;
        }
        const removed = focusMode ? [] : untickedSets(state, where, entries.map((entry) => entry.completed));
        if (removed.length && !confirm(describeRemoval(state, removed))) {
          toast('Nothing was saved or removed.');
          return;
        }
        const base = removed.length ? removeSets(state, removed) : state;
        const out = removed.length && !entries.some((entry) => entry.completed)
          ? { state: base, saved: 0 }
          : recordSets(base, { ...where, entries });
        const freshSets = newlyRecordedSets(state, out.state, {
          date: activeDate,
          templateId: chosenTemplate,
          exerciseIndex: chosenExercise
        });
        // After a paused lift nothing is offered: no next set and no rest timer.
        const offered = offeredExercises(out.state, template, activeDate), paused = pausedHere();
        let following = null;
        if (focusMode && !paused) {
          following = nextFocusStep(
            out.state.logs, activeDate, chosenTemplate, offered, chosenExercise, focusSet);
        }
        // Navigate only after localStorage has accepted the saved record.
        const beforeSave = state;
        commit(
          out.state,
          `${out.saved} set(s) saved${removed.length ? `, ${removed.length} removed` : ''} for ${exercise.name}.` +
            (following ? ` Next: set ${following.set + 1} of ${template.exercises[following.exercise].name}.` : ''),
          { replaceSets: true }
        );
        const changes = savedSetChanges(beforeSave, state);
        setHistory.push(...changes);
        // One new set means the owner is training now. Edits keep the current rest; a whole table saved at once starts none.
        const added = changes.filter((change) => !change.before).map((change) => change.after);
        if (added.length) floatingRest.afterSave(added.length > 1 || paused ? 0 : restAfterSave({
          logs: state.logs, date: activeDate, today: today(), templateId: chosenTemplate,
          exercises: offered, exercise: chosenExercise, set: added[0].set - 1, rest: added[0].rest
        }));
        render();
        if (following) {
          chosenExercise = following.exercise;
          focusSet = following.set;
          focusMovedAt = performance.now();
          render();
        }
        const finished = (logs) => {
          const { done, expected } = workoutProgress(logs, template, activeDate);
          return done === expected;
        };
        if (activeDate === today() && !finished(beforeSave) && finished(state)) {
          floatingRest.stop(); // Nothing is left to rest for.
          if (!symptomsBegun()) return openFinish(chosenTemplate, activeDate, true); // "See results" stays in Train.
        }
        if (freshSets > 0) showSlimeHit();
      }
      if (form.id === 'symptom-form') {
        const draft = {
          date: activeDate,
          timepoint: form.elements.timepoint.value,
          templateId: form.elements.templateId.value || null,
          exerciseIndex:
            form.elements.exerciseIndex.value === '' ? null : Number(form.elements.exerciseIndex.value),
          side: form.elements.side.value,
          location: form.elements.location.value,
          severity: form.elements.severity.value,
          tingling: form.elements.tingling.checked,
          numbness: form.elements.numbness.checked,
          functionChange: form.elements.functionChange.value,
          notes: form.elements.notes.value
        };
        const weakness = openWeakness(carefulState(state), draft.date);
        const settles = weakness && canSettleWeakness(draft, weakness) && confirm(
          `Has the weakness or walking change you recorded on ${weakness} been assessed, or has it resolved?\n\n` +
            'OK: end the pause on your lifts. The app cannot check this, and a saved entry cannot be edited.\n\n' +
            'Cancel: save this entry and keep the pause.');
        if (settles) {
          const room = SYMPTOM_NOTES_MAX - settledNote(weakness).length - 1;
          if (draft.notes.trim().length > room) throw Error(`Not saved. Your confirmation is added to the notes, so shorten them to ${room} characters.`);
          draft.notes = [draft.notes.trim(), settledNote(weakness)].filter(Boolean).join(' ');
        }
        commit(
          addSymptomEntry(state, draft),
          'Symptom observation saved locally and included in full backups.',
          { entered: form }
        );
      }
      if (form.id === 'metrics-form') {
        if (showClash(form)) throw Error('Choose which values to keep first. Nothing was saved.');
        const data = Object.fromEntries(
          ['weight', 'waist', 'calories', 'protein', 'sleep', 'recovery'].map((k) => [k, form.elements[k].value])
        );
        commit(saveMetrics(state, form.dataset.date, data), 'Daily check-in saved.');
        if (dailyDate === today()) dailyDate = null;
      }
      if (form.id === 'reminder-form') {
        const time = form.elements.time.value;
        if (!/^\d{2}:\d{2}$/.test(time)) throw Error('Choose a valid workout time.');
        const [h, m] = time.split(':');
        const next = structuredClone(state);
        next.reminder = {
          hour: intRange(h, 'Hour', 0, 23),
          minute: intRange(m, 'Minute', 0, 59),
          lead: intRange(form.elements.lead.value, 'Alert lead', 0, 120)
        };
        commit(next, 'Reminder settings saved. Now export Calendar reminders.');
      }
    });
  }

  document.addEventListener('click', handleClick);
  wireCharts(document);
  document.addEventListener('input', ({ target }) => {
    if (target.form?.id === 'metrics-form') dailyDate = target.form.dataset.date; // Kept if the page redraws after midnight.
    if (target.matches('#sets-form input[name^="rpe"]')) updateEffort(target);
    if (target.matches('#sets-form input[name^="kg"], #sets-form input[name^="reps"]')) updateSaveLabel();
  });
  document.addEventListener('change', handleChange);
  document.addEventListener('submit', handleSubmit);
  // Registered last, so the form already shows the result of the tap or typing.
  for (const type of ['click', 'input', 'change', 'submit']) document.addEventListener(type, () => {
    rememberDraft();
    rememberForms();
  });
  const sync = startSync ? startSync({ config: SYNC_SERVER, onSaved: () => syncStored(), changed: () => drawSync(), message: toast }) : null;
  setSyncSafety(sync?.info ?? null); // Before the first drawing, so no target shows too early.
  const floatingRest = createFloatingRestTimer();
  const keepAwake = createKeepAwake();
  // Open means: today's workout is on screen in Train and still has an unsaved set.
  function workoutOpen() {
    const workout = page === 'train' && !storageError && activeDate === today() &&
      state.templates.find((t) => t.id === chosenTemplate);
    return !!workout && nextPendingExercise(state.logs, activeDate, chosenTemplate, activeExercises(state, workout)) >= 0;
  }

  return {
    get state() {
      return state;
    },
    get page() {
      return page;
    },
    get storageError() {
      return storageError;
    },
    syncStored,
    refresh,
    noteDrawn() {
      drawnFood = storedFood();
    },
    viewOptions,
    restoreDraft,
    inspectWalkerDisplay,
    refreshDuck,
    refreshPersistentStorageStatus,
    updateTimerPage(page) {
      floatingRest.updatePage(page);
      keepAwake.setWorkout(workoutOpen());
    },
    timerRemaining
  };
}
