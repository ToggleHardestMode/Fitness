// Pure selectors: saved working sets only. No training records or targets are mutated.
export const STRENGTH_RULE_VERSION = "strength-v1";
import { linkedGroup, linkedSources } from "./exercise-equivalence.js";
import { exerciseStep } from "./progression-steps.js";
import { expectedSetCount } from "./active-sets.js";
import { activeClearance, requiresPtReview } from "./exercise-clearance.js";
import { openWeakness, SERIOUS_CHANGES } from "./symptom-journal.js";
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isWorking = row => row && row.isWarmup !== true && row.kind !== "warmup";
const isValid = row => isWorking(row) && DATE.test(row.date) &&
  Number.isFinite(row.kg) && row.kg >= 0 && row.kg <= 500 &&
  Number.isInteger(row.reps) && row.reps >= 1 && row.reps <= 100;
export const isConcern = row => row.severity !== 0 || row.tingling !== false ||
  row.numbness !== false || row.location !== "none" || row.functionChange !== "none";

// General entries can apply to every exercise; workout and exercise entries only to their own.
const inScope = (row, templateId, exerciseIndex) => row.templateId == null || (row.templateId === templateId &&
  (row.exerciseIndex == null || row.exerciseIndex === exerciseIndex));

// Owner decision 2026-12-27 (B116): a general entry pauses targets for lower-body and PT-review lifts, not for upper-body ones.
// Weakness, walking changes or an unsure answer still pause every lift, and so does any lift not clearly upper-body.
const WHOLE_BODY = ["new_weakness", "worse_weakness", "walking_change", "unsure"];
const UPPER = /^(chest|back|upper back|lats|shoulders|arms|biceps|triceps|forearms)$/i;
const NOT_UPPER = new RegExp("\\b(deadlifts?|rdls?|romanian|good mornings?|squats?|lunges?|step-?ups?|hips?|glutes?|legs?|calf|calves|" +
  "hamstrings?|back extensions?|hyperextensions?|rack pulls?|swings?|cleans?|snatch(es)?|carry|carries)\\b", "i");
const upperBody = exercise => UPPER.test(String(exercise.muscle ?? "").trim()) && !NOT_UPPER.test(String(exercise.name ?? ""));
const pauses = (row, template, exercise) => isConcern(row) && (row.templateId != null ||
  WHOLE_BODY.includes(row.functionChange) || requiresPtReview(template, exercise) || !upperBody(exercise));
// Used only once openWeakness finds nothing open: the settled weakness no longer counts, but anything else in the entry still does.
const settledRow = row => SERIOUS_CHANGES.includes(row.functionChange) ? {...row, functionChange:"none"} : row;
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
// Owner decision 2026-12-25: a longer break never leads to more weight or reps.
export const MAX_BREAK_DAYS = 21;

function responseDetails(state, date, templateId, exerciseIndex, concerns = isConcern) {
  const rows = (state.symptomLogs || []).filter(row => row.date === date && inScope(row, templateId, exerciseIndex));
  if (rows.some(concerns)) return {status:"concerning", reason:"Concerning symptoms were recorded."};
  const missing = ["before", "after", "next_day"].filter(timepoint =>
    !rows.some(row => row.timepoint === timepoint));
  if (!missing.length) return {status:"complete"};
  return {status:"unknown", reason:"Missing symptom checks for " + date + " · " +
    missing.map(name => name.replace("_", "-")).join(", ") + "."};
}

export function responseStatus(state, date, templateId, exerciseIndex) {
  return responseDetails(state, date, templateId, exerciseIndex).status;
}

export function getExerciseJourney(state, templateId, exerciseIndex) {
  const template = (state.templates || []).find(item => item.id === templateId);
  const exercise = template?.exercises?.[exerciseIndex];
  if (!exercise || !Number.isInteger(exerciseIndex))
    throw Error("Select an existing workout exercise to inspect.");
  const startDate = state.strengthJourneyStartDate || null;
  const allValid = (state.logs || []).filter(row => isValid(row) &&
    (!startDate || row.date >= startDate));
  const day1 = startDate || (allValid.length ? allValid.reduce((min, log) =>
    log.date < min ? log.date : min, allValid[0].date) : null);
  const sessionsOf = (tid, index, ex) => {
    const days = new Map();
    for (const row of allValid) {
      if (row.templateId !== tid || row.exerciseIndex !== index ||
          !Number.isInteger(row.set) || row.set < 1 || row.set > ex.sets) continue;
      if (!days.has(row.date)) days.set(row.date, new Map());
      // Existing validator disallows duplicates; first occurrence wins for defensive reads.
      if (!days.get(row.date).has(row.set)) days.get(row.date).set(row.set, row);
    }
    return [...days.entries()].sort(([a], [b]) => a.localeCompare(b))
      .map(([date, setMap]) => {
        const sets = [...setMap.values()].sort((a, b) => a.set - b.set)
          .map(row => ({set:row.set, kg:row.kg, reps:row.reps, rpe:row.rpe ?? null,
            difficulty:row.difficulty || "", technique:row.technique || "", id:row.id}));
        const top = sets.reduce((best, row) =>
          !best || row.kg > best.kg || (row.kg === best.kg && row.reps > best.reps) ? row : best, null);
        return {date, sets, kg:top.kg, reps:top.reps, rpe:top.rpe};
      });
  };
  const sessions = sessionsOf(templateId, exerciseIndex, exercise);
  // Sessions of owner-linked earlier exercises: display and starting-weight reference only.
  const linkedSessions = [];
  for (const source of linkedSources(state, templateId, exerciseIndex)) {
    const sourceExercise = (state.templates || []).find(item => item.id === source.templateId)?.exercises?.[source.exerciseIndex];
    if (!sourceExercise) continue;
    for (const session of sessionsOf(source.templateId, source.exerciseIndex, sourceExercise))
      linkedSessions.push({...session, linked:true, source:{templateId:source.templateId,
        exerciseIndex:source.exerciseIndex, exerciseName:sourceExercise.name}});
  }
  linkedSessions.sort((a, b) => a.date.localeCompare(b.date));
  const allSessions = linkedSessions.length ?
    [...linkedSessions, ...sessions].sort((a, b) => a.date.localeCompare(b.date)) : sessions;
  const latest = sessions.at(-1) || null;
  const first = sessions[0] || null;
  const rated = sessions.reduce((total, session) =>
    total + session.sets.filter(set => Number.isFinite(set.rpe)).length, 0);
  const total = sessions.reduce((count, session) => count + session.sets.length, 0);
  const calibrated = {
    sessions:sessions.length, ratedSets:rated, totalSets:total,
    firstLoad:first?.kg ?? null, latestLoad:latest?.kg ?? null,
    loadChange:first && latest ? Math.round((latest.kg - first.kg) * 100) / 100 : null,
    evidence:sessions.length >= 3 ? "Multiple sessions" :
      sessions.length === 2 ? "Two sessions" : sessions.length === 1 ? "Single session" : "No sessions"
  };
  return {template, exercise, day1, firstExerciseDay:first?.date || null, sessions, linkedSessions, allSessions, calibrated};
}

export function recommendNextExercise(state, selection) {
  const plan = nextPlan(state, selection), {templateId, exerciseIndex, date} = selection;
  if (!plan.targets.length) return plan;
  // Say so when a target is shown although a general symptom entry exists.
  const noted = (state.symptomLogs || []).filter(row => row.templateId == null && row.date >= plan.priorDate && row.date <= date &&
    inScope(row, templateId, exerciseIndex) && isConcern(settledRow(row))).map(row => row.date).sort().at(-1);
  return noted ? {...plan, reason:plan.reason + " You logged a general symptom on " + noted +
    ". It does not pause upper-body lifts. Stop if this lift brings symptoms on or makes them worse."} : plan;
}

// A lift without an earlier session has no session date to look from, so symptoms of this many days count.
const NO_HISTORY_DAYS = 7;

const latestOf = dates => dates.sort().at(-1) ?? null;
// The last day this exercise was really done before this date. A later "Day 1" does not hide it.
const lastDone = (state, {templateId, exerciseIndex}, date) => {
  const count = expectedSetCount(state, templateId, exerciseIndex);
  return latestOf((state.logs || []).filter(row => isValid(row) && row.templateId === templateId && row.exerciseIndex === exerciseIndex &&
    row.date < date && Number.isInteger(row.set) && row.set >= 1 && row.set <= count).map(row => row.date));
};
const exerciseAt = (state, ref) => (state.templates || []).find(item => item.id === ref.templateId)?.exercises?.[ref.exerciseIndex];

// Owner decision 2026-12-30: pain follows only the links the owner made. It lasts until a newer session of any exercise in the group.
function linkedPause(state, {templateId, exerciseIndex, date}) {
  const others = linkedGroup(state, templateId, exerciseIndex).filter(ref => exerciseAt(state, ref));
  if (!others.length) return null;
  const last = latestOf([{templateId, exerciseIndex}, ...others].map(ref => lastDone(state, ref, date)).filter(Boolean));
  const found = (state.symptomLogs || []).filter(row => row.templateId != null && row.date <= date && isConcern(settledRow(row)) &&
    (last ? row.date >= last : daysBetween(row.date, date) <= NO_HISTORY_DAYS))
    .map(row => ({row, ref:others.find(ref => inScope(row, ref.templateId, ref.exerciseIndex))})).filter(({ref}) => ref)
    .sort((a, b) => a.row.date.localeCompare(b.row.date)).at(-1);
  if (!found) return null;
  return "Concerning symptoms were recorded on " + found.row.date + " for a linked exercise: " + exerciseAt(state, found.ref).name + ", in " +
    state.templates.find(item => item.id === found.ref.templateId).name + ". No target is suggested.";
}

// The same exercise in another workout, not linked: a line of information, never a pause. Null when there is nothing to say.
const plainName = name => String(name ?? "").replace(/\[PT( Review)?\]|\(SS\d+\)/gi, " ").replace(/\s+/g, " ").trim().toLowerCase();
export function sameNameSymptom(state, {templateId, exerciseIndex, date}) {
  const name = plainName(exerciseAt(state, {templateId, exerciseIndex})?.name);
  if (!name) return null;
  const linked = linkedGroup(state, templateId, exerciseIndex);
  const same = state.templates.flatMap(item => item.exercises.map((exercise, index) => ({templateId:item.id, exerciseIndex:index, exercise})))
    .filter(ref => plainName(ref.exercise.name) === name);
  const others = same.filter(ref => ref.templateId !== templateId &&
    !linked.some(other => other.templateId === ref.templateId && other.exerciseIndex === ref.exerciseIndex));
  const last = latestOf(same.map(ref => lastDone(state, ref, date)).filter(Boolean));
  const row = (state.symptomLogs || []).filter(entry => entry.templateId != null && entry.date <= date && daysBetween(entry.date, date) <= MAX_BREAK_DAYS &&
    (!last || entry.date >= last) && isConcern(settledRow(entry)) && others.some(ref => inScope(entry, ref.templateId, ref.exerciseIndex)))
    .sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  return row ? {date:row.date, workout:state.templates.find(item => item.id === row.templateId).name, whole:row.exerciseIndex == null} : null;
}

// Why symptoms pause this exercise on this date, or null. The same answer for loaded, timed and [PT Review] exercises.
function symptomPause(state, {templateId, exerciseIndex, date, template, exercise, latest}) {
  const weakness = openWeakness(state, date);
  if (weakness) return "Weakness or a walking change was recorded on " + weakness + ". Every lift stays paused. New or worsening weakness " +
    "needs prompt medical assessment. Once it has been assessed or has resolved, save a General symptom entry with “No change noticed” and confirm.";
  const earlier = state.strengthJourneyStartDate ? lastDone(state, {templateId, exerciseIndex}, date) : null; // Hidden by "Day 1".
  return ownPause(state, {templateId, exerciseIndex, date, template, exercise, latest}) ??
    (earlier ? ownPause(state, {templateId, exerciseIndex, date, template, exercise, latest:{date:earlier}}) : null) ??
    linkedPause(state, {templateId, exerciseIndex, date});
}

function ownPause(state, {templateId, exerciseIndex, date, template, exercise, latest}) {
  const concerns = row => pauses(settledRow(row), template, exercise);
  if (latest && responseDetails(state, latest.date, templateId, exerciseIndex, concerns).status === "concerning")
    return "Concerning symptoms were recorded. No target is suggested.";
  const since = (state.symptomLogs || []).filter(row => row.date <= date &&
    (latest ? row.date > latest.date : daysBetween(row.date, date) <= NO_HISTORY_DAYS) &&
    inScope(row, templateId, exerciseIndex) && concerns(row)).map(row => row.date).sort().at(-1);
  if (!since) return null;
  const when = "Concerning symptoms were recorded " + (since === date ? "on this workout date" : "on " + since);
  return latest ? when + ", after your last session of this exercise. No target is suggested." :
    when + ". This exercise has no earlier session, so no starting weight is suggested.";
}

function nextPlan(state, {templateId, exerciseIndex, date}) {
  if (!DATE.test(date)) throw Error("Next workout date must be YYYY-MM-DD.");
  const journey = getExerciseJourney(state, templateId, exerciseIndex);
  const {template, exercise} = journey;
  // Only sets 1..expected count; sets above the owner's active count are ignored.
  const expected = expectedSetCount(state, templateId, exerciseIndex);
  const sessions = journey.sessions.filter(row => row.date < date)
    .map(row => row.sets.some(set => set.set > expected) ?
      {...row, sets:row.sets.filter(set => set.set <= expected)} : row)
    .filter(row => row.sets.length);
  const latest = sessions.at(-1) || null;
  const base = {version:STRENGTH_RULE_VERSION, status:"review", targets:[],
    reason:"", priorDate:latest?.date || null, sampleSessions:sessions.length};
  const symptoms = symptomPause(state, {templateId, exerciseIndex, date, template, exercise, latest});
  const noted = symptoms ? {symptomPause:symptoms} : {};
  if (requiresPtReview(template, exercise) && !activeClearance(state, templateId, exerciseIndex, date)) return {...base, ...noted, status:"pt-review",
    reason:"[PT Review]: previous sets are reference only. No loading recommendation."};
  if (exercise.repUnit === "seconds_per_side") return {...base, ...noted, status:"timed",
    reason:"Timed holds use seconds/side and cannot receive a kilogram progression target."};
  if (symptoms) return {...base, ...noted, status:"symptom-review", reason:symptoms};
  if (!latest) {
    const linked = journey.linkedSessions.filter(row => row.date < date).at(-1);
    if (!linked) return {...base, status:"no-history",
      reason:"No previous recorded workout before this date. Select a trial weight manually."};
    return {...base, status:"no-history",
      reference:{date:linked.date, kg:linked.kg, reps:linked.reps, exerciseName:linked.source.exerciseName},
      reason:"No previous recorded workout of this exercise before this date. Linked earlier history (" +
        linked.source.exerciseName + ", " + linked.date + ", " + linked.kg + " kg x " + linked.reps +
        " reps) is a reference for choosing a starting weight, not a target. Select a trial weight manually."};
  }
  const repeat = latest.sets.map(row => ({set:row.set, kg:row.kg, reps:row.reps}));
  const hold = reason => ({...base, status:"hold", targets:repeat, reason});
  const concerns = row => pauses(settledRow(row), template, exercise);
  const response = responseDetails(state, latest.date, templateId, exerciseIndex, concerns);
  const settled = (state.symptomLogs || []).filter(row => row.date >= latest.date && row.date <= date &&
    SERIOUS_CHANGES.includes(row.functionChange)).map(row => row.date).sort().at(-1);
  if (settled) return hold("You confirmed that the weakness or walking change of " + settled +
    " was assessed or has resolved. Your first session back repeats the last one, with no increase. Use less if you need to.");
  if (latest.sets.length !== expected)
    return hold("The previous workout has incomplete working sets (" + latest.sets.length + " of " + expected + "). Review the recorded loads manually.");
  const challenge = latest.sets.find(row => row.technique === "unstable" || row.difficulty === "too_hard");
  if (challenge)
    return hold("Set " + challenge.set + (challenge.technique === "unstable" ?
      " had unstable technique." : " was rated too hard.") + " Review the load before progressing.");
  const effort = latest.sets.find(row => !Number.isFinite(row.rpe) || row.rpe > 8);
  if (effort)
    return hold("Effort was missing or above RPE 8. Set " + effort.set +
      (Number.isFinite(effort.rpe) ? " was RPE " + effort.rpe + "." : " was unrated.") + " Do not increase the load.");
  if (response.status !== "complete") return hold(response.reason + " No increase suggested.");
  const currentRecovery = (state.metrics || []).find(row => row.date === date)?.recovery;
  if (!Number.isInteger(currentRecovery) || currentRecovery < 4)
    return hold((Number.isInteger(currentRecovery) ? "Recovery is " + currentRecovery + "/5." :
      "Recovery is missing from the daily check-in.") + " Progression requires 4–5 on the workout date.");
  const unrated = latest.sets.find(row => row.technique !== "controlled");
  if (unrated)
    return hold("Technique was not rated on set " + unrated.set + ". Record Controlled only when it matches your form.");
  const targets = latest.sets.map(row => exercise.setTargets?.[row.set - 1] ||
    {min:exercise.min, max:exercise.max});
  const outside = latest.sets.findIndex((row, index) => row.reps < targets[index].min ||
    (row.reps > targets[index].max && !(row.difficulty === "too_easy" && row.rpe <= 6)));
  if (outside !== -1)
    return hold("Set " + latest.sets[outside].set + " was outside its " + targets[outside].min +
      "–" + targets[outside].max + " rep range. Review the load.");
  const sameLoad = latest.sets.every(row => row.kg === latest.sets[0].kg);
  if (!sameLoad) return hold("Previous sets used different loads. Calibrate each working set manually.");
  const away = daysBetween(latest.date, date);
  if (away > MAX_BREAK_DAYS) return hold("It has been " + away + " days since this exercise. " +
    "Choose a manageable weight, which may be lighter than last time. No increase is suggested after more than " +
    MAX_BREAK_DAYS + " days.");
  if (latest.sets.some((row, index) => row.reps < targets[index].max)) {
    if (latest.sets.some(row => row.rpe > 7)) {
      // Prefer the least demanding unfinished set, then the earlier set for ties.
      const eligible = latest.sets.filter((row, index) => row.reps < targets[index].max);
      const chosen = eligible.reduce((best, row) => row.rpe < best.rpe ? row : best);
      return {...base, status:"rep", targets:repeat.map((row, index) =>
        ({...row, reps:Math.min(row.reps + Number(row.set === chosen.set), targets[index].max)})),
        reason:"The hardest set was RPE " + Math.max(...latest.sets.map(row => row.rpe)) +
          ". Try one more rep in total on set " + chosen.set + ". It had the lowest effort among sets below their limit."};
    }
    const easy = latest.sets.every(row => row.difficulty === "too_easy" && row.rpe <= 6);
    const extra = easy ? 2 : 1;
    return {...base, status:"rep", targets:latest.sets.map((row, index) =>
      ({set:row.set, kg:row.kg, reps:Math.min(row.reps + extra, targets[index].max)})),
      reason:easy ? "Every set was marked too easy at RPE 6 or lower. Try up to two more reps per set within range." :
        "All sets were controlled at RPE 7 or lower. Try one more rep on each set below its limit."};
  }
  const previous = sessions.at(-2);
  const needTwo = "One complete top-of-range session is not enough to increase load. ";
  if (!previous) return hold(needTwo + "Repeat the same weight with controlled form and complete observations.");
  const earlier = "On " + previous.date + ", ";
  if (previous.sets.length !== expected)
    return hold(needTwo + earlier + previous.sets.length + " of " + expected + " active sets were recorded.");
  const priorResponse = responseDetails(state, previous.date, templateId, exerciseIndex, concerns);
  if (priorResponse.status !== "complete")
    return hold(needTwo + (priorResponse.status === "concerning" ?
      earlier + "concerning symptoms were recorded." : priorResponse.reason));
  for (const [index, row] of previous.sets.entries()) {
    const set = needTwo + earlier + "set " + row.set;
    if (row.kg !== latest.sets[index].kg) return hold(set + " used a different weight.");
    if (row.reps < targets[index].max) return hold(set + " fell short of " + targets[index].max + " reps.");
    if (!Number.isFinite(row.rpe) || row.rpe > 8)
      return hold(set + (Number.isFinite(row.rpe) ? " exceeded RPE 8." : " had no effort rating."));
    if (row.technique !== "controlled") return hold(set + " lacked a controlled technique rating.");
    if (row.difficulty === "too_hard") return hold(set + " was rated too hard.");
  }
  const step = exerciseStep(state, templateId, exerciseIndex);
  if (step === null)
    return hold("Top of range twice. Choose your actual exercise increment before a kilogram suggestion.");
  if (latest.sets.some(row => row.kg + step > 500))
    return hold("The proposed increment exceeds the supported weight range.");
  return {...base, status:"load", targets:latest.sets.map((row, index) => ({
    set:row.set, kg:Math.round((row.kg + step) * 100) / 100,
    reps:targets[index].min})),
    reason:"Every active set reached its upper limit on " + previous.date + " and " + latest.date +
      " at the same weight with controlled form. Try adding " + step + " kg and start at the bottom of each rep range."};
}
