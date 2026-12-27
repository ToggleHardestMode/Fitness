# FitnessPilot Roadmap — Owner Decisions 1–8 (2026-11-05)

**Status:** DECIDED — recorded for planning. **Implementation pending for every item unless marked Done.**

**Decision owner:** Product owner (user)
**Decision captured:** 2026-11-05 (Asia/Singapore)
**Change type:** Documentation / product decision only. No app code, templates, saved records, backups, PRs or deployments were changed by this note.

## Decisions

| # | Topic | Decision | Roadmap items | State |
|---|---|---|---|---|
| 1 | Sync | No two-way sync. Build a local, passphrase-encrypted backup file covering both the workout store and the separate Food Diary store. The phone is the single logging device; the PC stores verified backups only. | B054–B065, new B110 | Encrypted backup **not implemented** — current exports are plain JSON |
| 2 | V10.3 | V10.3 is the target program and becomes the default for new sessions once imported. V10.1/V10.2 stay archived but selectable. Later changes become V10.4; V10.3 is never edited in place. | B015, B038, B039 | V10.3 **not yet in source** |
| 3 | Locked-screen alarm | No native wrapper. The persistent on-screen alert (B032) is the rest alarm. Web sound when locked/backgrounded is not guaranteed and must not be described as guaranteed. | B002, B032, B035, B036 | Countdown already timestamp-based; device test pending |
| 4 | Open PRs | Close superseded PRs; keep #59 (test fixtures) and #61 (missing-vs-zero food logic) for rebase and review. Implement a new tracking-reset fix for the current `strengthJourneyStartDate` field, preserving templates and assignments. Park `device-merge.js`. | B093, B094, new B111 | **Done:** #6–#9, #57, #60, #62 closed unmerged, branches kept |
| 5 | Keep screen awake | Optional toggle, on only during an active workout, released on finish or leaving the app. Drop if unreliable on the owner's iPhone. | B034 | Pending |
| 6 | RPG / cosmetics | Freeze expansion. Keep existing cosmetic features optional. Measure for 4 weeks (adherence, logging completeness, logging time) before investing further. | B089–B091 | Measurement pending |
| 7 | Exercise matching | Owner-approved equivalence map for same-movement renames only. Genuinely new movements get new exercise IDs. No automatic matching; historical records never rewritten. | B042, B073 | Requires new code: `strength-journey.js` currently keys on `templateId` + `exerciseIndex` |
| 8 | Preview → production | Adopt the release gates below. | B101 | Gates defined; none executed |

## V10.3 programme summary

- Four days: Upper A, Lower A, Upper B, Lower B.
- Upper target: **37 working sets/week** (Upper A 17, Upper B 20), reached gradually. This supersedes the earlier 33-set and 26-set drafts, which remain historical evidence only.
- Changes from the draft: restored lateral-raise and arm sets; lean-in DB lateral raise; DB preacher hammer curl; neutral close-grip pulldown (Upper A) and one-arm pulldown (Upper B), each optionally supersetted with a 2-set press.
- Fallback if sessions run long: remove one set from Upper A's chest-supported lat-bias row and one from Upper B's one-arm DB row (35 sets).
- Lower days: new exercise list is a **future target under [PT Review]**. Current lower sessions continue until each new loaded movement is individually cleared; introduce one at a time. A symptom-free period is not clearance.
- Progression: each function's existing rules stay **unchanged** unless explicitly revised. The two implementations differ:
  - **`manualProgression`** (`manual-progression.js`, per set): no suggestion for PT-review or timed-hold exercises; requires a recorded recovery score ≥ 4 for the day, no concerning symptoms and complete before/after/next-day observations; prior reps within the target range with RPE recorded and ≤ 8. Below the top of the range it offers a same-weight +1 rep candidate; a load review is flagged only after two top-of-range sessions at the same weight with complete observations, and the owner chooses the increment manually.
  - **`recommendNextExercise`** (`strength-journey.js`, whole exercise): no suggestion for PT-review or timed-hold exercises, or when concerning symptoms are recorded; holds if working sets are incomplete, any set has unstable technique or `too_hard` difficulty, RPE is missing or > 8, observations are incomplete, the day's recovery score is missing or < 4, reps fall outside the range without verified low-effort feedback, or sets used different loads. Below the top of the range it suggests +1 rep per set, or up to +2 when every set was marked `too_easy` at RPE ≤ 6. A kilogram target requires two complete, comparable top-of-range sessions and a selected increment (0.5, 1, 2, 2.5 or 4 kg).
  - Neither function fills or saves a set automatically.
- Volume increases only when performance, recovery and symptoms support it — no fixed weekly schedule.

## Release gates (B101)

Feature-specific gates (marked *if*) apply only to releases that contain that feature.

**Baseline — before any logging-UI change (once):**
1. Run B103 (30 synthetic set entries) and record completion time, taps, corrections and missed sets.

**Pre-release — every promotion candidate:**
2. Run native regressions on the exact commit (B095).
3. *If V10.3 is included:* validate imported set totals, exercise identities, units and PT-review flags.
4. *If exercise matching is included:* test renamed-exercise history continuity without altering original records.
5. *If encrypted backup is included:* clean-profile restore with the passphrase typed from memory; wrong-passphrase and corrupted-file rejection; restored records match for both workout and Food Diary stores.
6. *If tracking reset is touched:* verify the journey start date is cleared and templates/assignments survive.
7. *If timer, wake lock, storage or backup code is touched:* verify on a real iPhone.
8. Export a backup of real data (both stores) and confirm it restores in a clean browser profile.
9. Confirm the rollback path and get explicit owner approval.

**Post-release — after promotion:**
10. Confirm the live app shows the new version label on the owner's iPhone (B004) and that a backup export still works.

Rebase and review of the two retained implementation PRs, #59 and #61 (B094), is tracked separately and is not a per-release gate.

## Out of scope

- Two-way sync or automatic cross-device merging (revisit only on explicit request).
- Native app wrapper or guaranteed locked-screen alarm.
- New RPG/cosmetic features before the 4-week measurement.
- Any automatic clearance of lower-body loading.

## Next review trigger

V10.3 import, B110 encrypted-backup design, or the end of the 4-week cosmetic measurement — whichever comes first. Update this note with commit IDs and evidence when implemented.

### Amendment · 2026-12-20 · owner-approved preview progression

For `recommendNextExercise`, require controlled technique on every counted set
before suggesting more reps, and in both qualifying sessions for a load increase.
Missing feedback stays unknown. Keep the existing exclusions, active-set scope,
recovery, observations, RPE ceiling and comparable-session rules.

- If the hardest working set is above RPE 7 through 8, suggest one additional
  rep **in total**, within range. At RPE 7 or lower keep the per-set rule,
  including the existing low-effort exception.
- Accept clean reps left (RIR) as a shortcut to the editable RPE field.
  Unknown effort stays blank. Only an explicit workout save records a set.
- Allow a separate kg increment for each template and exercise. Keep a previously
  selected global increment as a visible fallback. Retain the 4 kg ceiling
  and support hundredths for converted equipment. No increment means hold.

The dormant per-set manual progression implementation remains unchanged.

### Amendment · 2026-12-25 · owner-approved safety limits

For `recommendNextExercise`, two additions. Both only make suggestions more cautious.

- **Symptoms since the last session:** a concerning entry dated after the last session
  of the exercise, up to and including the workout date, gives no target. Entry scope is
  unchanged (general, workout or exercise), so D1 stays open.
- **Breaks:** more than 21 days since the last session of the exercise holds progression.
  Day 21 still allows a suggestion. The app never calculates a lighter weight.

### Amendment · 2026-12-25 · owner-approved exception to the cosmetics freeze

The owner approved one cosmetic feature: the pixel duck (Ducky and Ducky 2) that shows
weekly progress. The rest of the freeze stays in place.

- **Where:** the finish screen, with a preview in Tools. Home is also approved but not built.
- **Themes:** all six stay available, and "No duck" turns it off. No sounds.
- **Limits:** it never affects records, targets or safety rules. Extra sets add no power,
  rest days never lower it, and logged symptoms put it to rest.
- **Storage:** one display setting, `fitnesspilot.preview.v101.ui.duck.v1`. It is not in backups.

**Added the same day, approved when this change is merged:** a ninja with a violet "Dark matter" aura, under the same
limits and the same setting. It is the default when no choice is saved. A saved choice is kept, and all six duck
themes stay available.

**Wandering duck, asked for by the owner on 2026-12-25, approved when this change is merged:** a small duck walks along
and pecks at the cards and buttons on every tab and food page. It leaves in Focus Mode, never blocks a tap, stops only
where it covers no words or controls, holds still while the owner types and when symptoms are logged, and does not move
with Reduce Motion. One display setting, `fitnesspilot.preview.v101.ui.duck-roam.v1`, turns it off in Tools.
The owner then asked for more ducks. The same setting now holds a number from none to 30. The first duck grows with the week
and the rest stay ducklings.

**Duck emotions, asked for by the owner on 2026-12-25 and approved with an off choice:** ducks bump into each other and
each rolls a reaction: angry 40%, shocked 25%, scared 20%, unbothered 15%. Two angry ducks may fight, one fight at a time.
A second display setting, `fitnesspilot.preview.v101.ui.duck-emotions.v1`, holds `fights`, `faces` or `off`, and is changed in
Tools. With emotions on, at most 12 ducks come out. Focus Mode, typing, logged symptoms and Reduce Motion stop them.
No workout or food record is read or written by them. Faces change only the duck's own eye, brow and beak,
at its normal size, as the owner asked on 2026-12-26.

**Stats views, asked for by the owner on 2026-12-26, approved when this change is merged:** a View button on Stats → Muscles
and Stats → Overlap offers other drawings of the same counts. Bars stays the default. Duck race uses the existing duck,
standing still, as a marker for sets done. One display setting, `fitnesspilot.preview.v101.ui.stats-views.v1`, holds the
chosen view for each tab. "Can I add a set?" joined them the same day: it answers from V10.4's own limits, leaves out
PT-review lifts, says "Not now" for 7 days after symptoms of concern, and changes a plan only through the owner's confirmed
"Add set" tap (V15.26.94), one set at a time up to V10.4's limit for that lift. Such a workout still counts as V10.4. It is not in backups. No workout or food record is read differently or written.

**V10.4 is the current plan, asked for by the owner on 2026-12-26, approved when this change is merged:** this replaces V10.3
in decision 2. V10.4 here means the V-taper plan in `v-taper.js`, not draft pull request #95. V10.3 and older stay
unedited and can still be added, from a closed Archive at the bottom of Plan. Saved copies of them leave the workout lists
unless they are on the weekly schedule, open, or used on the chosen date. The owner's own workouts are archived only by hand.
One display setting, `fitnesspilot.preview.v101.ui.plan-archive.v1`, holds the choices. It is not in backups, and no
workout, set, schedule or food record is changed by it.

The finish screen shows next targets only from `recommendNextExercise`, assuming a clear
next-morning check and recovery of 4, and says so. The assumption is never saved.

### Amendment · 2026-12-26 · optional two-way sync, approved when this change is merged

In decision 1, "No two-way sync" and "The phone is the single logging device" are replaced by the
[optional two-way sync record](2026-12-26-optional-two-way-sync.md). So is the "Two-way sync or automatic
cross-device merging" line under "Out of scope". The encrypted backup stays. Nothing is built yet, and sync is off by default.
