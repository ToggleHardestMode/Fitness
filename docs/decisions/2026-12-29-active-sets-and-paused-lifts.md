# Active sets and paused lifts on every screen (2026-12-29)

**Problem.** Focus Mode and Train ignored a reduced set count, and some screens still invited training during a symptom pause. All cases
were reproduced with synthetic records.

**Rules.**

- Focus Mode, Train, Home and the rest timer follow the active set count. A set above it can still be opened and saved. It is labelled
  as extra and never stands in for a skipped set.
- **Changed safety rule:** a lift with no earlier session is paused by the same symptoms as one with history, if they were logged on the
  workout date or in the 7 days before. Until now only weakness and walking changes paused it.
- **Changed display:** a paused lift, and a [PT Review] lift without a clearance, starts with empty boxes in Train. Earlier numbers
  are shown as text only. Nothing is offered next and no rest timer starts. Recording a set that was done always stays possible.
- Focus Mode opens lifts that are not paused first. Home says how many are paused, and offers no start button if all are.
- Milestones are hidden while anything is paused. The all-time total stays.
- A timed hold keeps its own answer. It counts as paused when a symptom pauses it, because weakness pauses every lift.

How a pause ends, clearances, the rule for increases, storage keys, record shapes, backups and sync do not change.

The changes come in two pull requests. Merging the one that adds this file confirms the rules.
