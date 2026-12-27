# FitnessPilot — optional two-way sync (2026-12-26)

**Status:** DECIDED when merged to `main` by the owner. Until then it is a proposal and authorises nothing.

**Decision owner:** Product owner (user)
**Change type:** Documentation / product decision only. No app code, saved records, backups or deployments are changed by this note, and no server is created.

This replaces the sync part of decision 1 in the [2026-11-05 record](2026-11-05-roadmap-owner-decisions.md): "No two-way sync" and "The phone is the single logging device". The encrypted backup in that decision stays.

## Decisions

| # | Topic | Decision |
|---|---|---|
| 1 | Sync | Optional two-way sync between the owner's phone and PC. Off by default. The app keeps working fully without it, with no account and no network. |
| 2 | Service | One private Supabase project with one owner account and sign-ups turned off. Free plan only. |
| 3 | Encryption | HTTPS and database access rules. No extra app-level encryption, so Supabase, or anyone with the owner's login or Supabase account, could read the synced records. |
| 4 | What syncs | Saved sets, workouts, weekly schedule, active sets, check-ins, symptom entries, clearances, exercise links, kg increments, journey start date. Workout and symptom notes are included. |
| 5 | What stays local | Food Diary, reminders, timer, unfinished entries, display settings, archive list. Daily calorie and protein totals are part of a check-in, so they do sync. |
| 6 | Browser policy | From step S4, `preview-v101/index.html` may allow connections to the one exact Supabase project address. No wildcard and no other page. |
| 7 | Login | The login session may be stored in the browser. The project address and publishable key may appear in this public repository. A secret key, password or real record may not. |

## Rules

**Records**

- Saving stays local first and never waits for sync. Existing storage keys, record shapes and backups do not change. Sync data lives in its own separate store.
- Each record syncs on its own, with a version. If both devices changed the same record, the owner chooses. Neither device wins by default.
- A merged result must pass `validateBackup` before it is saved. If it fails, nothing is saved.
- A missing record is never sent as a deletion without a check. If more than three are missing at once, or all sets are, sync stops and asks.
- Restoring a backup or resetting tracking disconnects sync first. An empty or replaced server never deletes local records.

**Safety**

- A joining device shows no next-set targets and no "Can I add a set?" answer until its first full sync succeeds.
- A device that has not synced that day says so beside each target, because newer symptom entries may be missing.
- If two versions of a symptom entry differ, it counts as a concern until the owner settles it.
- If a clearance is revoked on either device, or opened on both, the exercise counts as not cleared until the owner settles it.
- Missing records stay unknown. The existing progression, symptom and `[PT Review]` rules do not change.

**Access**

- Row-level security on every table. Visitors have no access. The owner reads only their own rows and writes only through one checked function.
- Tests must show that a visitor and a second account are refused before any real record is uploaded.

## Steps

One or more small pull requests each. **A step starts only when the owner asks for it.**

| Step | Work | Done when |
|---|---|---|
| S1 | Read-only comparison of two exports. No writes, no network. | It reports exact duplicates, differing sets and symptom entries, the same exercise under another workout ID, and damaged records. |
| S2 | Merge logic only. No server, no screen. | Random synthetic edits on two sides end the same, and every conflict is reported. |
| S3 | Tables, write function and access rules in a disposable project. | A visitor, a second account and direct writes are refused. |
| S4 | Sign-in, pairing, status and conflict screens, off by default. | Offline, interrupted, conflict, mass-deletion, safety and iPhone tests pass with synthetic records. |
| S5 | Seven-day trial with real records. | No unexplained difference, and one restore and one disconnect rehearsed. |

S3 and S4 run on a separate test address, because the preview address holds the owner's real history.

## Not granted

- Creating a Supabase project, publishing a test address, or uploading any real record. Each needs the owner's separate yes.
- Any change to the production root app, or any new dependency or build step.
- Any change to existing storage keys, record shapes, backups, safety gates or progression rules.
- Merging the draft storage pull requests #139–#152.
- Roadmap decisions D1–D4, which remain open.

## Next review trigger

The end of S2, the end of the S5 trial, or any lost or duplicated record.

## Amendment · 2026-12-27 · two merge rules, approved when this change is merged

- **A received record that breaks a rule is held back by itself.** The owner sees it with the reason, and the other
  records are saved. This replaces "If it fails, nothing is saved" for received records. What is saved must still pass
  `validateBackup`, and the held record is tried again at the next sync.
- **One missing workout is enough to stop and ask,** in addition to more than three missing records or all sets. The app
  has no button that removes a workout.

## Amendment · 2026-12-27 · start of S5, approved when this change is merged

- **The app may connect to one address,** `https://qadfiookgtwnesmygfjl.supabase.co`, from `preview-v101/index.html` only.
  Sync stays off on each device, and nothing is sent, until the owner signs in there. That sign-in is the owner's yes to
  storing that device's records on the server.
- **S4 ended with the owner's own iPhone and PC,** at a separate test address: both ways, offline, one conflict, and closing
  the app after a save. Disconnecting, missing records and paused targets were checked by automated tests only.
- **Before the first device connects:** a fresh backup from both devices, a comparison of the two, and the test records
  cleared from the server. Clearing gives the server a new ID, so a device from the test stops instead of mixing in.
- **To stop at any time:** press "Disconnect this device", or set `SYNC_SERVER` to `null`. Records stay on each device.
- **One small mark is kept beside the records:** `fitnesspilot.preview.v101.sync.used.v1`, set while a device uses sync. A
  device without it does no sync work and behaves exactly as before. It holds no record and is not part of a backup.
