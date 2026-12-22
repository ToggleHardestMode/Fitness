import {setExerciseStep, exerciseStep} from "../preview-v101/progression-steps.js";
import {resetTrackingData} from "../preview-v101/tracking-reset.js";
import test from "node:test";
import assert from "node:assert/strict";
import {getExerciseJourney, recommendNextExercise} from "../preview-v101/strength-journey.js";
import {recordSets, validateBackup} from "../preview-v101/core.js";
import {strengthDashboard, strengthNextSession} from "../preview-v101/strength-journey-ui.js";

const template = {id:"upper-a",name:"Upper A",day:0,exercises:[
  {name:"Flat DB Press",muscle:"Chest",sets:2,min:8,max:12,rest:90}
]};
const entry = (date,set,kg,reps,rpe=7,extra={}) => ({
  id:date+"-"+set, date,templateId:"upper-a",exerciseIndex:0,set,
  kg,reps,rpe,technique:"controlled",rest:90,notes:"",tempo:"",...extra
});
const observations = date => ["before","after","next_day"].map(timepoint => ({
  id:date+"-"+timepoint,date,timepoint,templateId:"upper-a",exerciseIndex:0,
  severity:0,tingling:false,numbness:false,functionChange:"none",location:"none",
  side:"none",notes:""
}));
const build = () => ({
  version:1,templates:[structuredClone(template)],assignments:{},
  logs:[
    entry("2026-10-30",1,12,12),entry("2026-10-30",2,12,12),
    entry("2026-11-01",1,12,12),entry("2026-11-01",2,12,12)
  ],symptomLogs:[...observations("2026-10-30"),...observations("2026-11-01")],
  metrics:[{date:"2026-11-03",recovery:5}],reminder:{hour:18,minute:30,lead:0},
  progressionStepKg:2
});
const choice = {date:"2026-11-03",templateId:"upper-a",exerciseIndex:0};

test("Day 1 counts only actual working sets; retains original workout identity",()=>{
  const data=build();
  data.logs.push({...entry("2026-10-29",1,25,5),kind:"warmup"});
  data.templates.push({...structuredClone(template),id:"new-version"});
  data.logs.push({...entry("2026-10-28",1,44,10),id:"other",templateId:"new-version"});
  const actual=getExerciseJourney(data,"upper-a",0);
  assert.equal(actual.day1,"2026-10-28");
  assert.deepEqual(actual.sessions.map(s=>s.date),["2026-10-30","2026-11-01"]);
  assert.equal(actual.calibrated.loadChange,0);
});

test("two full, recovered sessions and a confirmed increment suggest next load",()=>{
  const plan=recommendNextExercise(build(),choice);
  assert.equal(plan.status,"load");
  assert.deepEqual(plan.targets,[{set:1,kg:14,reps:8},{set:2,kg:14,reps:8}]);
});

test("one rep at a time before increasing kilograms",()=>{
  const data=build();
  for(const set of data.logs)if(set.date==="2026-11-01")set.reps=11;
  const plan=recommendNextExercise(data,choice);
  assert.equal(plan.status,"rep");
  assert.deepEqual(plan.targets,[{set:1,kg:12,reps:12},{set:2,kg:12,reps:12}]);
});

test("missing next-day feedback, current recovery or selected increment blocks increasing load",()=>{
  const noSymptoms=build();noSymptoms.symptomLogs=[];
  assert.equal(recommendNextExercise(noSymptoms,choice).status,"hold");
  const noRecovery=build();noRecovery.metrics=[];
  assert.equal(recommendNextExercise(noRecovery,choice).status,"hold");
  const noStep=build();delete noStep.progressionStepKg;
  assert.equal(recommendNextExercise(noStep,choice).status,"hold");
});

test("reported technique problems, high RPE and PT review never recommend escalation",()=>{
  const hard=build();
  hard.logs[3].technique="unstable";
  assert.equal(recommendNextExercise(hard,choice).status,"hold");
  const highRpe=build();
  highRpe.logs[3].rpe=9;
  assert.equal(recommendNextExercise(highRpe,choice).status,"hold");
  const pt=build();pt.templates[0].requiresClinicalReview=true;
  const plan=recommendNextExercise(pt,choice);
  assert.equal(plan.status,"pt-review");
  assert.deepEqual(plan.targets,[]);
});

test("saved feedback survives backup checks and invalid values are rejected",()=>{
  const data=build();
  const saved=recordSets(data,{
    date:"2026-11-03",templateId:"upper-a",exerciseIndex:0,
    entries:[
      {completed:true,kg:"14",reps:"8",rpe:"7",rest:"90",
        difficulty:"on_target",technique:"controlled"},
      {completed:false}
    ]
  },()=> "new-set");
  assert.equal(saved.state.logs.at(-1).technique,"controlled");
  assert.equal(validateBackup(saved.state).logs.at(-1).difficulty,"on_target");
  saved.state.logs.at(-1).technique="fabricated";
  assert.throws(()=>validateBackup(saved.state),/invalid technique/);
});

test("Dashboard displays saved-only graph; recommendations never appear as completed points",()=>{
  const html=strengthDashboard(build());
  assert.match(html,/Strength Journey/);
  assert.match(html,/2026-10-30/);
  assert.match(html,/12 kg/);
  const plotted=html.split('class="sj-next-panel"')[0];
  assert.doesNotMatch(plotted,/14 kg/);
  const proposed=strengthNextSession(build(),choice);
  assert.match(proposed,/14 kg/);
  assert.match(proposed,/Save increment/);
});

test("unsafe labels are escaped in graph choices",()=>{
  const data=build();
  data.templates[0].exercises[0].name='<img src=x onerror=alert(1)>';
  const html=strengthDashboard(data);
  assert.doesNotMatch(html,/<img src=x/);
  assert.match(html,/&lt;img/);
});

test("restart Day 1 filters prior records but does not delete them",()=>{
  const data=build();
  data.strengthJourneyStartDate="2026-11-01";
  const journey=getExerciseJourney(data,"upper-a",0);
  assert.equal(journey.day1,"2026-11-01");
  assert.equal(journey.sessions.length,1);
  assert.equal(data.logs.length,4);
  assert.equal(recommendNextExercise(data,choice).status,"hold");
  assert.equal(validateBackup(data).strengthJourneyStartDate,"2026-11-01");
});

test("clearly easy sets can progress two reps, capped by the prescribed maximum",()=>{
  const data=build();
  data.logs.filter(row=>row.date==="2026-11-01").forEach(row=>{
    row.reps=10;
    row.rpe=5;
    row.difficulty="too_easy";
  });
  const target=recommendNextExercise(data,choice);
  assert.equal(target.status,"rep");
  assert.deepEqual(target.targets,[{set:1,kg:12,reps:12},{set:2,kg:12,reps:12}]);
});

test("weight and repetitions graphs remain actual-record based",()=>{
  const data=build();
  const html=strengthDashboard(data);
  assert.match(html,/Repetition trend/);
  assert.match(html,/Restart journey Day 1/);
  assert.match(html,/strength-start-form/);
  assert.equal((html.match(/sj-svg-chart/g)||[]).length,2);
});

test("unknown technique keeps old records readable but blocks reps and both load qualifiers", () => {
  for (const index of [0, 3]) {
    const state = build();
    delete state.logs[index].technique;
    assert.deepEqual(validateBackup(state), state);
    assert.equal(recommendNextExercise(state, choice).status, "hold");
    if (index === 3) {
      state.logs[index].reps = 10;
      assert.match(recommendNextExercise(state, choice).reason, /Technique/);
    }
  }
});

test("two reps left means one total rep on an eligible set, with stable ties and per-set caps", () => {
  const state = build();
  const first = state.logs[2], second = state.logs[3];
  const targets = () => recommendNextExercise(state, choice).targets.map(row => row.reps);
  first.reps = second.reps = 10;
  first.rpe = 8;
  assert.deepEqual(targets(), [10,11]);
  second.rpe = 8;
  assert.deepEqual(targets(), [11,10]);
  state.templates[0].exercises[0].setTargets = [{min:8,max:10},{min:8,max:12}];
  second.rpe = 7.5;
  assert.deepEqual(targets(), [10,11]);
  first.rpe = 7;
  assert.deepEqual(targets(), [10,11]);
  second.rpe = null;
  assert.equal(recommendNextExercise(state, choice).status, "hold");
});

test("low effort requires every set marked too easy for the two-rep exception", () => {
  const state = build();
  const sets = state.logs.slice(2);
  for (const row of sets) Object.assign(row, {reps:9, rpe:6, difficulty:"too_easy"});
  const targets = () => recommendNextExercise(state, choice).targets.map(row => row.reps);
  assert.deepEqual(targets(), [11,11]);
  delete sets[1].difficulty;
  assert.deepEqual(targets(), [10,10]);
});

test("weight steps are scoped to the exercise, survive restore and reset, and never edit logs", () => {
  const state = build();
  state.templates[0].exercises.push({...template.exercises[0], name:"Row"});
  state.templates.push({...structuredClone(template), id:"upper|b", name:"Upper B"});
  const original = structuredClone(state);
  const next = setExerciseStep(state, "upper-a", 0, 2.27);
  assert.deepEqual(state, original);
  assert.deepEqual(next.logs, original.logs);
  assert.equal(exerciseStep(next, "upper-a", 1), 2);
  assert.equal(exerciseStep(next, "upper|b", 0), 2);
  const restored = validateBackup(JSON.parse(JSON.stringify(next)));
  assert.deepEqual(recommendNextExercise(restored, choice).targets,
    [{set:1,kg:14.27,reps:8},{set:2,kg:14.27,reps:8}]);
  assert.equal(exerciseStep(resetTrackingData(restored, {apply:true}).nextState, "upper-a", 0), 2.27);
  assert.deepEqual(setExerciseStep(restored, "upper-a", 0, null), original);
  delete restored.progressionStepKg;
  assert.equal(exerciseStep(restored, "upper-a", 1), null);
  assert.equal(recommendNextExercise(setExerciseStep(restored, "upper-a", 0, null), choice).status, "hold");
});

test("invalid exercise increments and unknown exercise keys fail backup validation", () => {
  for (const map of [null, [], 1, {"upper-a|1":2}, {"other|0":1}, {"upper-a|00":1},
    ...[0, -1, 4.01, 1.001, null, NaN, Infinity, "2"].map(kg => ({"upper-a|0":kg}))]) {
    assert.throws(() => validateBackup({...build(), exerciseStepsKg:map}), /increment/i);
  }
});

test("Train compares the selected date to counted prior sets and labels only actual changes", () => {
  const state = build();
  state.logs[2].reps = state.logs[3].reps = 10;
  state.logs[2].rpe = 8;
  state.logs.push(entry(choice.date, 1, 40, 5), entry("2026-11-04", 2, 45, 6));
  const before = structuredClone(state);
  const html = strengthNextSession(state, choice);
  assert.match(html, /Previous workout · 2026-11-01/);
  assert.match(html, /12 kg × 10<small>Same/);
  assert.match(html, /12 kg × 11<small>\+1 rep/);
  assert.match(html, /one more rep in total on set 2/);
  assert.match(html, /When to add weight/);
  assert.doesNotMatch(html, /40 kg|45 kg/);
  assert.deepEqual(state, before);
});

test("load changes show the configured step, both qualifying dates and per-set resets", () => {
  const state = build();
  state.exerciseStepsKg = {"upper-a|0":2.27};
  state.templates[0].exercises[0].setTargets = [{min:8,max:12},{min:9,max:12}];
  const html = strengthNextSession(state, choice);
  assert.match(html, /2026-10-30 and 2026-11-01/);
  assert.match(html, /14\.27 kg × 8<small>\+2\.27 kg/);
  assert.match(html, /14\.27 kg × 9<small>\+2\.27 kg/);
});

test("holds identify missing evidence and never present repeats as suggested work", () => {
  const state = build();
  state.logs[3].rpe = null;
  let html = strengthNextSession(state, choice);
  assert.match(html, /Set 2 was unrated/);
  assert.match(html, /Unrated/);
  assert.doesNotMatch(html, />Suggested<|When to add weight/);
  state.logs[3].rpe = 8;
  state.symptomLogs.pop();
  html = strengthNextSession(state, choice);
  assert.match(html, /Missing symptom checks for 2026-11-01 · next-day/);
  state.symptomLogs.push(...observations("2026-11-01").slice(-1));
  state.logs[0].reps = 11;
  assert.match(strengthNextSession(state, choice), /2026-10-30, set 1 fell short of 12 reps/);
});

test("comparison ignores inactive sets and hides numeric targets for restricted or timed work", () => {
  const state = build();
  state.activeSets = {"upper-a|0":1};
  state.logs[3].kg = 33;
  assert.doesNotMatch(strengthNextSession(state, choice), /33 kg|<th scope="row">2/);
  for (const prepare of [
    s => { s.templates[0].requiresClinicalReview = true; },
    s => { s.templates[0].exercises[0].repUnit = "seconds_per_side"; },
    s => { s.symptomLogs.at(-1).severity = 2; },
    s => { s.logs = []; }
  ]) {
    const copy = structuredClone(state);
    prepare(copy);
    assert.doesNotMatch(strengthNextSession(copy, choice), /strength-target-table|When to add weight|14 kg/);
  }
});
