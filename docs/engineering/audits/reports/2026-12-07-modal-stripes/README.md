# Coloured stripes on modal cards (2026-12-07)

Found in the review of the light-theme modal edges (PR 112). Both stripes were missing in the dark and light themes.

## What was wrong

- **Scene time:** each cue card should have a coloured stripe on its left, in the cue's colour: orange for an uncertain cue, purple for a backward reference, green when confirmed, red for a conflict. Every cue showed the same thin card edge instead.
- **Scene pulse analysis:** the **Issues encountered** list should have a red stripe on its left. It showed the same thin card edge as the other cards.

In both, a card rule in a file that loads later outranked the stripe rule.

## What changed

- The Scene time stripe rule now names the cue's card classes too, so it outranks the card rules in Book designer's file and the light-theme edges.
- Scene pulse analysis gets a matching red stripe rule after its card rule. The Gossamer analysis error list already showed its stripe and is unchanged.
- A duplicate cue stripe rule was deleted.

## Pictures

Obsidian Test, on the test copy `Demo Vaults/Testing Vaults/2026-12-06 Seth LocalAI/Sherlock`. Each picture puts **before on the left** and **after on the right**. Both sides include the light-theme edges from PR 112, which ships first.

| File | What to look at |
|---|---|
| `scene-time-light.png`, `scene-time-dark.png` | Scene time for **15 Epilogue**: the orange stripe on "Two months" and "some minutes", the purple stripe on "three weeks ago" |
| `pulse-errors-light.png`, `pulse-errors-dark.png` | Scene pulse analysis after a failed run: the red stripe on **Issues encountered** |

How the error list was shown: the list appears only while a run is still going, and a run against the stopped local model fails in a moment. So after a real 15-scene run failed, the picture calls the modal's own code that adds an issue, with two made-up messages. The list, its classes and its CSS are the real ones.

## Checked

- `src/styles/modalStripes.css.test.ts` works out which rule wins each card's left edge across the whole style bundle. On the code before, 4 of its 9 tests fail. It also passes with PR 112 merged in. It fails on any card rule it can't work out, and checks that every cue state sets the stripe colour.
- Computed in Obsidian Test: before, every cue and the list had a 1px gray or white edge. After, a 3px stripe in the cue's colour or red, in both themes, with and without PR 112.
- The Scene pulse list has rounded corners, so its stripe curves at the top and bottom. The Gossamer error list has square corners, so its stripe is straight.
