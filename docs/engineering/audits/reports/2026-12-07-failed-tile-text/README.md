# Failed scene tiles in the light theme, 2026-12-07

> Later the same day, every tile was fixed for the light theme: see `../2026-12-07-faint-tiles-light/`. The failed tile's red there is deeper, and the other tiles fade less in light than in dark. `src/styles/pulseTileText.css.test.ts` replaces the test named below.

In **Scene pulse analysis**, a scene that fails turns its tile pink. Its number and title were written in pale pink on top. In the light theme that text all but vanished on the pink tile.

The text on a failed tile is now a deep red in the light theme. It is mixed half and half from Obsidian's error colour and its text colour, so it follows the author's theme. The dark theme keeps its pale pink text.

## Before and after

Each picture shows the old build and the new build, taken in Obsidian Test. The run is **Reprocess ALL scenes** on *The Valley of Fear* (15 scenes) against a local model that was switched off, so every scene fails.

- `tiles-light.png`: light theme, before on the left, after on the right. Before, the titles on the pink tiles can't be read. After, they read in deep red.
- `tiles-closeup-light.png`: the first four tiles up close, before on top and after below.
- `tiles-dark.png`: dark theme, before on the left, after on the right. They are the same.

## What was measured

Contrast of the text against its tile, in Obsidian's default colours. 4.5:1 is the usual bar for small text.

| Tile | Light, before | Light, after | Dark |
|---|---|---|---|
| Current scene | 1.19:1 | 6.0:1 | 7.7:1 |
| Current scene, where the text crosses the x icon | — | 5.1:1 | 5.0:1 |
| Other scenes, before the fade | 1.01:1 | 7.3:1 | 10.5:1 |
| Scene still to come, as seen (faded to 40%) | about 1:1 | 1.95:1 | 3.0:1 |
| Scene already passed, as seen (faded to 55%) | about 1:1 | 2.6:1 | 4.4:1 |

The other tiles are faded to keep the eye on the current scene. They fade by the same amount in both themes. Fading toward white costs more than fading toward black, so the faded titles stay fainter in the light theme than in the dark one. Even black text on these tiles would reach only about 2:1 at this fade. Making them read as well as in dark means fading them less in the light theme. That is a design choice, left for Eric.

## The check

`src/styles/failedTileText.css.test.ts` works out which style rule wins on a failed tile, from the plugin's own style files. It measures the text against the tile, and against the tile's x icon, in Obsidian's default colours. It asks for 4.5:1 on the current tile and on the others before the fade, in both themes. On the old styles, 8 of its 16 tests fail, all in the light theme.

## Not changed here

Other tiles have the same problem in the light theme:

- Tiles that have not been run yet: their titles are near-white on a pale tile.
- Graded tiles (A, B, C) and tiles with a finished summary: their titles are in bright green, yellow or orange on a pale tile of the same colour, about 2:1 or less.

That is a separate fix.
