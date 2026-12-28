# Choosing a design for the Week tab (2026-12-28)

**Decision.** The owner asked to choose between the designs compared for the Week tab inside the app. **Change design** on the tab offers
four layouts of "This week": Full tally (the first design and the default), One-line answer, Week as a chart and What's left.
It also offers nine looks: Calm (the default), App, Blend, Bold, Blue, Ink and gold, Orange, Green and Lime. Near-identical test designs were
merged. App, Blend and Bold keep the app's own dark frame; the others follow the device's light or dark setting. A look changes no text or number.

**Same numbers.** Layouts only arrange what `week-summary.js` already counts. None of them decides what is paused or still to do. In every
layout [PT Review] sets keep their label and are never "to go", and while anything is paused only finished work is shown.

**Cosmetics freeze.** B089 to B091 (game-style features) stay frozen. This is a display choice for one data screen, at the owner's request.

**Storage.** The choice is kept per device with the other Stats views (`fitnesspilot.preview.v101.ui.stats-views.v1`). A missing or
damaged choice shows the default. Records, storage keys, backups and sync do not change.
