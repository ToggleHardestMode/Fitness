# Weakness and walking changes pause every lift until settled (2026-12-27)

**Problem.** An entry of new weakness, worse weakness or a walking change stopped pausing a lift after one newer session of it. An
entry attached to one workout never paused the others, although the form said it pauses every lift.

**Rule.** The latest such entry pauses every lift and "Can I add a set?", whichever workout or exercise it was logged for. It ends only
when the owner saves a **later General entry** with "No change noticed" and confirms that it was assessed or has resolved. The
confirmation is written into that entry's notes. Without it nothing ends the pause: not an ordinary check, not weakness added
after a newer check, and not a sync from the other device.

- After it is settled, the first session of each lift repeats the last one if the weakness came during or after that session. Pain,
  numbness or other findings in the same entry keep their own rule. "Can I add a set?" still waits its usual seven days.
- The record format, sync format and PT-review and clearance rules do not change. Other symptom findings keep their earlier rule.
- The app cannot check whether an assessment took place. This is an app rule, not medical advice.
- Saddle numbness and bladder or bowel changes still appear only as warning text. Recording them would change the record format.

Merging the pull request that adds this file confirms the rule.
