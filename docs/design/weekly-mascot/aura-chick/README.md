# Weekly Aura chick

This folder preserves the round-faced chick as a standalone FitnessPilot design study. It uses a sample week of 51 sets. It has no connection to the workout or food diary stores. The weekly mascot selection and the [cosmetics decision](../../../decisions/2026-11-05-roadmap-owner-decisions.md) are unchanged.

![The chick progresses from a sleepy ball of fluff to a flexing golden bird in five stages](Aura-Faces.png)

## Try the mockup

Download [index.html](index.html) and open the saved file in a browser. The images, font, styles and JavaScript are embedded. No installation or build is needed.

Move the slider or choose a stage. **Classic** switches artwork. **Make it run** starts a single lap after the first set. **Symptoms logged** stops the lap and shows “Recovery first.” Reduce Motion also keeps the bird still.

| Stage | Sets in the example | Aura |
| --- | --- | --- |
| Resting | 0 | None |
| Spark | 1–17 | Blue |
| Rising | 18–35 | Teal |
| Blazing | 36–50 | Orange |
| Full power | 51 | Gold |

The example lights one pink feather each for lats, upper back and rear delts at 23, 32 and 41 sets. These thresholds illustrate coverage. The mockup saves the sample count locally when storage is available, caps power at the plan and resets on Monday in local time. Rest days keep progress.

## Edit the design

- [aura-chick-updated.zip](aura-chick-updated.zip) contains the [editable folder](editable/) contents. Extract the ZIP and keep its ten WebP files beside its own `index.html`.
- [editable/index.html](editable/index.html) contains the app logic, including the SVG runner. The numbered files are the five RPG cards. `chick.webp`, `head.webp` and the three `crest-*.webp` overlays support Classic.
- [art/](art/) contains the five full-resolution, AI-generated PNG illustrations in stage order. [Aura-Faces.png](Aura-Faces.png) is the comparison strip.

These files are a snapshot. Editing the unpacked version leaves the standalone download and ZIP unchanged. Both HTML files include the SIL Open Font License 1.1 for Barlow Condensed.
