# Pulse heatmap: release review (6 December 2026)

A fresh `/code-review high` of the heatmap as merged (PR 104 on main). It found no bug that blocks the release, and nothing that writes to scene notes: the only write is the plugin's own settings.

## Fixed

- **A failed save left the Heatmap button out of step.** If the settings could not be saved, the button stayed as it was but the next redraw showed the new choice. Now the choice goes back to the saved one, and the button and every open timeline redraw to match.
- **No test covered the redraw on toggle.** `ChangeDetection.test.ts` now checks that turning Heatmap on or off redraws the whole timeline.
- **The grade test no longer read the grade function.** `sceneHelpers.grade.test.ts` now checks `readPulseGrade` as well as `extractGradeFromScene`.

## Looked at in Obsidian Test

The new muted grade colours show on the scene numbers in every mode, not only with Heatmap on. Eric chose this ("Retune both to muted").

| File | What it shows |
|---|---|
| `chronologue-grade-numbers-dark.png` | Chronologue, Pride and Prejudice copy, dark theme. The wedges keep their subplot colours; the scene numbers are sage, amber and crimson. |
| `chronologue-grade-numbers-light.png` | The same in the light theme. The numbers stay readable. |

## Noted, not changed

- An image exported with Heatmap on shows the grade colours, as the screen does.
- With Runtime on, the Heatmap button dims and the wheel stays in Runtime's blue.
- The two new button labels are in English only, like other new labels until translation.
