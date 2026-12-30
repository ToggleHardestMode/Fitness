# Safety release: labels, windows and unsaved entries (2026-12-29)

**Problem.** An outside review found seven ways to lose an entry, save it wrongly or miss a safety pause. All were reproduced with
synthetic records.

**Rules.**

- `[PT]` and `[PT Review]` mean the same, in a workout name or an exercise name, in capitals or not. One check decides it for the
  whole app. A labelled exercise gets no target until a clearance is recorded for it. No exercise becomes less protected.
- Removing or undoing a set touches only the set that was named, even if an edited backup holds the same ID twice. Such backups still load.
- When one window finds or settles a sync conflict, every open window shows the same pause. Windows tell each other only that
  something changed; no record is in the message.
- An unfinished symptom entry is never dropped without asking, and its exercise never changes by itself.
- A save never replaces a newer value of the same box without asking. Different boxes changed in two places are both kept.

Storage keys, record shapes, backups, the sync format, when a symptom pauses a lift and the rule for increases do not change.

The changes come in three pull requests. Merging the one that adds this file confirms the rules.
