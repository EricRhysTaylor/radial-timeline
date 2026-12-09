# Faint scene tiles in the dark theme, 2026-12-07

In **Scene pulse analysis**, each scene has a tile with its number and title. In the dark theme much of that text was hard to read:

- Tiles other than the current one were faded to 40% (still to come), 50% (summary waiting) or 55% (passed).
- Graded tiles wrote their text and badge in a darker green, orange or red. The tile's tint, the big icon behind it and the badge's own tint all sat underneath, in the same colour.

This follows the light-theme fix (`../2026-12-07-faint-tiles-light/`), which Eric approved in PR 116.

In the dark theme now:

- Tiles other than the current one fade only a little: 85% for scenes still to come, 92% for scenes passed. These are the light theme's numbers, and both themes now share one rule. The current scene still stands out by its size, tint and edge.
- Graded and summary-done text and the A, B or C badge are a pale green, tan or pink. Each is Obsidian's own green, orange or red, one part in three, mixed into Obsidian's text colour. It's the same mix as the light theme, and both themes now share one rule.
- The coloured glow around grade text is gone. It blurred the pale letters.
- The big icon behind a graded or summary-done tile is fainter.
- The grade badge keeps its coloured outline but loses its fill.

The light theme is unchanged. In Obsidian Test, all four light pictures from PR 116 come out byte for byte the same with this build.

## Before and after

Each picture shows the old build (main after PR 116) on top and the new build below. Both were taken in Obsidian Test on *The Valley of Fear* (15 scenes), in Obsidian's default dark theme.

- `graded-tiles-dark.png`: the first four scenes, graded A, B and C, then a failed scene. All are passed.
- `current-scene-dark.png`: a passed scene graded A, the current scene, and scenes still to come.
- `summary-done-dark.png` and `summary-waiting-dark.png`: the same row when refreshing summaries.

How the pictures were made: the light report describes it. The run is **Reprocess ALL scenes** against a local model that was switched off. The modal's own code then gave the tiles their grades and states.

## What was measured

This is the lowest contrast of the text against its tile, as the author sees it after the fade. It includes the spots where the text crosses the tile's icon, and the grade badge. Colours are Obsidian's dark defaults; the background is `#1c1c1c`. 4.5:1 is the usual bar for small text.

| Tile | Dark, before | Dark, after |
|---|---|---|
| Not yet run, still to come or passed | 2.8:1 to 4.3:1 | 7.5:1 or more |
| Current scene, not yet run | 8.5:1 or more | 8.5:1 or more |
| Current scene, failed | 5.0:1 | 5.0:1 |
| Graded A, B or C, with its badge | 2.2:1 to 3.6:1 | 5.4:1 to 5.7:1 |
| Graded, passed, with its badge | 1.6:1 to 2.2:1 | 4.9:1 to 5.2:1 |
| Failed, still to come | 2.5:1 | 5.4:1 |
| Failed, passed | 3.4:1 | 5.8:1 |
| Summary waiting, not current | 3.3:1 to 3.9:1 | 6.5:1 or more |
| Summary done | 2.0:1 to 3.0:1 | 5.0:1 to 5.5:1 |

## The check

`src/styles/pulseTileText.css.test.ts` now asks for 4.5:1 as seen in both themes. It covers every kind of tile in every place: the number, the title and the grade badge. The light theme's snapshot was taken from main's styles before this change. It pins every colour, shadow and fade the test reads there, so the light theme can't drift. On main's styles, 45 of the test's 106 tests fail, all of them dark-theme checks.
