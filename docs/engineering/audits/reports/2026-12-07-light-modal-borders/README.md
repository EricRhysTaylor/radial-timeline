# Light theme: edges in modals (2026-12-07)

Eric's words: "i'm noticing the light theme section borders are gone. everything is floating without the section borders that are a light gray in dark mode. can we improve that light mode view for the modals?"

## Why the edges were gone

Modal sections, badges, pills, chips and inputs draw their edge in white at 6 to 15 percent, often over a white fill at 2 to 10 percent. On a dark background that is a light gray line. On a light background both are white on white, so they disappear.

## What changed

In the light theme, each of these edges now uses Obsidian's own border colour (`--background-modifier-border`). A hovered or chosen card or pill uses Obsidian's hover border, and a focused search box uses Obsidian's focus border. The dark theme is unchanged.

The badge and meta pills at the top of a modal come from one shared style, so every modal with a badge gains its outline, including modals not pictured here (for example Create note, Import template and the Inquiry purge confirmation).

Four rules for classes no code creates any more were deleted: the Gossamer progress box, the Author progress report status line, the three-column grid and the APR identity rows.

## Pictures

Obsidian Test, on the test copy `Demo Vaults/Testing Vaults/2026-12-06 Seth LocalAI/Sherlock`. Each picture puts **before on the left** and **after on the right**, cropped to the modal. Every picture also shows the badge at the top gaining its outline.

| File | Modal | What gained an edge |
|---|---|---|
| `pulse-run-details-light.png` | Scene pulse analysis, after a failed run | The progress card, the line above **Scene queue**, the cost line, **Processing details** |
| `pulse-start-light.png` | Scene pulse analysis, opening | The four run options, the **Scenes to process** box |
| `summary-refresh-light.png` | Summary scene refresh | The settings card and its dividers, the four options |
| `pulse-by-subplot-light.png` | Scene pulse analysis (subplot order) | The subplot stats boxes |
| `gossamer-analysis-light.png` | Gossamer analysis | The stat boxes |
| `gossamer-scores-light.png` | Gossamer score manager | **Signal: Momentum** and **Beats detected**, each beat's card, the side lines around its summary, the score history card |
| `book-designer-light.png`, `book-designer-lower-light.png` | Book designer | **Location & Structure**, **Content Configuration**, the inner blocks, the act boxes, the line between the two settings |
| `export-light.png`, `export-lower-light.png` | Export to PDF, Word, Markdown | **Manage books…** and **Recent exports**, each section card, the three scene range cards, the scene range slider |
| `scene-time-light.png` | Scene time (from the time line in a note's header) | Its summary and cue cards |
| `subplot-manager-light.png` | Subplot manager | Each subplot row |
| `planetary-time-light.png` | Planetary time | Only the badge: this test vault has no planetary profile, so the result box never appears |
| `pulse-run-details-dark.png` | Scene pulse analysis, dark theme | Nothing: dark is unchanged |

## How dark was checked

- Every element's computed border colour, in nine modals, before and after: 1,102 elements, no difference.
- Three dark screenshots compared pixel by pixel: Book designer, Export and the failed scene pulse run. All three are identical.

## Not changed

- The scene range slider's knob keeps its white ring. It is a near-black circle, so it shows in both themes.
- Unprocessed scene tiles in Scene pulse analysis are drawn at 40 to 50 percent opacity, so their new edge is faint. Processed tiles show their grade colour as before.
- The failed scene tile's "15 Epilogue" in the light theme is near-white text on pink. Its cause is related, a colour chosen for the dark theme, but it is the tile's text colour, not an edge. It was like this in 8.6.4 and is left for a separate change.
- These get the same light edges but were not seen in Obsidian Test: the planetary time result box, the drag confirmation history, the Inquiry omnibus groups, the Inquiry purge list, the date and time boxes in modals, and the subplot search box.

## Found in review, not fixed here

Both happen in the dark theme too, and were there before this change.

- In **Scene time**, each cue card should have a coloured stripe on its left (accent, green, warning, red for a conflict). A Book designer card rule outranks it, so every cue looks the same.
- In **Scene pulse analysis**, the error list after a failed run should have a red stripe on its left. The scene pulse card rule outranks it, so it shows a plain edge.
