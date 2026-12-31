# Owner answers to roadmap decisions D1, D2 and D3 (2026-12-27)

| Decision | Question | Owner's answer |
|---|---|---|
| D1 (B116) | Should a general symptom entry pause targets for every exercise that day, or only some? | Not every exercise |
| D2 (B113) | Are pulldowns logged in kg or with bands? | Kg |
| D3 (B101, B123) | Should the old app at the repository root be retired? | Yes |

## D1: what a general symptom entry pauses

"Not every exercise" is read as the narrower option already written in the roadmap: only lower-body and PT-review lifts.
Merging the pull request that adds this file confirms that reading.

| Entry | Pauses targets for |
|---|---|
| For one exercise or one workout | That exercise or workout, as before |
| General, with any finding | Lower-body lifts, PT-review lifts and any lift that is not clearly upper-body |
| General, with weakness, a walking change or "unsure" | Every lift |
| General, and the two synced devices disagree about it | Every lift, until the owner chooses |

- "Clearly upper-body" means the muscle is chest, back, shoulders or arms, and the name is not a hinge, squat, carry or similar.
- When a target is shown despite a general entry, its reason names the entry and says to stop if the lift brings symptoms on.
- "Can I add a set?", the finish screen and the weekly review stay as careful as before: any general finding still counts there.
- Weakness and walking changes were tightened later the same day: see `2026-12-27-weakness-pause.md`.
- The PT-review and clearance rules do not change. This is an app rule, not medical advice.

## D2: pulldowns

Pulldowns are already entered and labelled in kg. No app change is needed.

## D3: the old root app

Approved by the owner on 2026-12-27, including the file list. The pull request stays unmerged until iPhone checks O1–O9 pass.

- Moved to `archive/root-app/`: `app.js`, `core.js`, `styles.css`, `ro-theme.css`, `ro-unified.css`, `ro-feedback.js`,
  `ro-sound-data.js`, and the old `index.html` as text so a second copy of the app cannot be opened.
- Replaced: `index.html`, `sw.js` and `manifest.webmanifest`. Added: `old-records.js`.
- Records saved by the old app (`fitnesspilot.web.v1`) stay untouched and can be downloaded from the root page.
- The current app's address, storage keys, offline cache and sync do not change.
