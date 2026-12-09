# Faint scene tiles in the light theme, 2026-12-07

> Later the same day the dark theme was fixed too: `../2026-12-07-faint-tiles-dark/`. The light theme kept every style shown here. The check now asks for 4.5:1 in both themes, and its snapshot pins the light theme instead of the dark.

In **Scene pulse analysis**, each scene has a tile with its number and title. In the light theme most of that text was too faint to read. Titles were near-white, and the grade colours were bright green, orange or red on a tile of the same colour. All tiles except the current one were then faded to 40% or 55%.

In the light theme:

- Tile text is now in Obsidian's text colour.
- Graded tiles and their A, B or C badges are a deep green, brown or red, mixed from Obsidian's own colours.
- Failed tiles use the same mix for their red, a little deeper than before.
- Tiles other than the current one fade less: 85% for scenes still to come, 92% for scenes passed. The current scene still stands out by its size, tint and edge.

The dark theme is unchanged.

## Before and after

Each picture shows the old build on top and the new build below, taken in Obsidian Test on *The Valley of Fear* (15 scenes).

- `graded-tiles-light.png`: the first four scenes, graded A, B and C, then a failed scene.
- `current-scene-light.png`: a passed scene graded A, the current scene, and scenes still to come.
- `summary-done-light.png` and `summary-waiting-light.png`: the same row when refreshing summaries.
- `graded-tiles-dark.png` and `current-scene-dark.png`: dark theme, the same before and after.

How the pictures were made: the run is **Reprocess ALL scenes** against a local model that was switched off, so every scene fails. The modal's own code then gave the tiles their grades and states (`markQueueStatus`, `updateQueueHighlightByIndex`), because grading needs a real AI run. The summary pictures switch the same modal to summary mode.

## What was measured

The lowest contrast of the text against its tile, as the author sees it after the fade, including where the text crosses the tile's icon. Measured in Obsidian's default colours. 4.5:1 is the usual bar for small text.

| Tile | Light, before | Light, after | Dark (unchanged) |
|---|---|---|---|
| Not yet run, still to come or passed | 1.0:1 to 1.2:1 | 9.9:1 or more | 2.8:1 to 4.3:1 |
| Current scene, not yet run | 1.1:1 | 14:1 | 8.5:1 or more |
| Current scene, failed | 5.1:1 | 6.3:1 | 5.0:1 |
| Graded A, B or C, with its badge | 1.4:1 to 2.3:1 | 5.5:1 to 6.7:1 | 2.2:1 to 3.6:1 |
| Graded, passed, with its badge | 1.2:1 to 1.6:1 | 4.7:1 to 5.5:1 | 1.6:1 to 2.2:1 |
| Failed, still to come | 1.8:1 | 5.1:1 | 2.5:1 |
| Failed, passed | 2.4:1 | 6.0:1 | 3.4:1 |
| Summary waiting | 1.0:1 to 1.2:1 | 8.5:1 or more | 3.3:1 or more |
| Summary done | 1.3:1 to 1.5:1 | 5.0:1 to 6.0:1 | 2.0:1 to 3.0:1 |

The dark figures use Obsidian's dark background as Obsidian Test 1.15.1 reported it today, `#1c1c1c`. The failed-tile report from earlier today used `#1e1e1e`.

The dark theme's faded and graded tiles are also below 4.5:1. They are left as they are here, for Eric to decide.

## The check

`src/styles/pulseTileText.css.test.ts` works out which style rule wins on each kind of tile, from the plugin's own style files. It measures every text: the number, the title and the grade badge. It covers seven kinds of tile (not yet run, graded A, B, C, failed, summary waiting, summary done) in three places (still to come, current, passed). In the light theme it asks for 4.5:1 as seen, after the fade and over the icon. It also checks that the current tile is never faded, whatever its kind, in either theme. In the dark theme, a snapshot taken from main's styles pins every colour, shadow and fade the test reads, and the failed tile still reads at 4.5:1 before the fade. On main's styles, 50 of its 56 tests fail. It replaces `failedTileText.css.test.ts`, which checked failed tiles only.
