# Instrument Panel CSS closure audit

Reviewed on December 21, 2026 against the branch at `402534e26`. This review covers the 46 stylesheets under `src/styles` in the plugin. The generated bundle is checked separately for structural problems. It contributes no extra warnings.

## Decision

Close the general pruning round. Keep the reviewed exceptions below. Reopen a specific family when its renderer, layout, host contract or design changes. Small identical declarations across unrelated components do not justify linking their styles.

| Measure | Before closure | After closure |
| --- | ---: | ---: |
| Production CSS bytes, including comments and embedded assets | 1,358,369 | 1,355,217 |
| Rules outside keyframes | 6,034 | 6,000 |
| Selector entries outside keyframes | 7,031 | 7,026 |
| Declarations outside keyframes | 17,767 | 17,637 |
| Repeated declaration blocks of at least three properties | 82 | 61 |
| Pixel spacing declarations, expanded coverage | 122 | 37 |
| Hex color declarations outside custom properties | 25 | 25 |
| Raw RGB or RGBA box shadows | 0 | 0 |
| Rules with a legacy class | 370 | 370 |
| Maintenance total, expanded coverage | 517 | 432 |

The earlier check counted seven spacing warnings. It missed 115 longhands such as `margin-top` and `padding-inline`. The new check reads CSS declarations, including nested rules and nonzero dimensions alongside zero values. The old baseline of 402 becomes 517 on unchanged input. Reusing fixed Instrument Panel steps removed 85 declarations from that count. The updated budget of 432 includes 30 longhands that were previously invisible.

## Resting wheel opacity

The December 22 follow-up lowered the maintenance budget to 430 warnings, including 367 legacy rules and 38 spacing declarations. The mobile Story Map slider reserves a 44px touch target with a 17px overhang on each side to keep the bar the same height. The counts above record the original closure. The breakdown below records the same December 21 snapshot.

Use solid colors at rest for empty cells, status tile backgrounds, runtime totals, range marks, micro rings and control icons. Check the SVG pattern and ancestor groups too. Their opacity can mute a fully opaque scene path or icon.

Gossamer keeps white scene titles on its pale wheel to emphasize beats. Other modes choose scene title contrast from the displayed background. Titles outside a spotlight or ring selection stay white when their cells fade. Keep the subplot headings subdued and distinguish elapsed months, missing values, disabled actions and history. Working motifs, overlapping ranges, character guides, comparison modes and interaction fades still need independent control of their opacity. Test the normal and highlighted states together.

## Interface follow-up on December 22

**Closed December 22, 2026 at `884c9ac3f` after #270 and #271.** The final check found 319 reviewed warnings, zero failures and zero unverified classes across 4,076 distinct classes. The inventory includes 186 reviewed dynamic classes and 23 host classes. Keep the maintenance and unused-class checks active. The [SVG redraw profile](../audits/2026-12-22-svg-redraw-profile.md) tracks the remaining performance work separately.

This pass started at `c3c63ee5e` with 430 warnings. It retired 111 and tightened the maintenance budget to 319. The chart above describes the earlier closure.

The December 24 dense-timeline round raised the budget to 333, with 299 legacy rules. It adds 14 rules that quiet, hide or restyle existing renderer marks on crowded wheels, so they select existing `rt-*` SVG classes. `scenes.css` now lists nine renderer hooks that other stylesheets already used: the Shift comparison marks, the subplot ring label, Chronologue's minor ticks and the duration arcs. The table below records the December 22 snapshot.

| Warning group | Before | After | What remains |
| --- | ---: | ---: | --- |
| Legacy selector rules | 367 | 285 | 144 distinct SVG and interaction names, including the Gossamer foreign object used in export checks |
| Pixel spacing | 38 | 12 | Four Briefing page and hero dimensions, two select clearances, flag and search insets, slider geometry, a clock offset and the Studio tree indent |
| Hex colors | 25 | 22 | Chart colors and fallbacks, Inquiry inks and states, Briefing badges and Pulse progress gradients |
| Raw RGBA shadows | 0 | 0 | None |

Welcome cards, tooltip boxes, Gossamer run controls, loading and error messages, drag previews and modal state now use `ert-*` names. Custom CSS targeting their former `rt-*` names needs the new selectors. Tooltip placement uses `data-ert-side` and loading and error messages share `.ert-timeline-message`, with `.is-error` for the error state. The SVG tooltip targets, active marks, fade variables, Welcome links and gradient IDs remain unchanged. Pulse and Inquiry now reject any new legacy selector.

The spacing changes reuse Instrument Panel dimensions and the Obsidian size scale. The Briefing pane shares the modal's fixed 30px step. Alert colors come from the common modal tokens. Scene Analysis only adds warning and error classes, so the unused success style and its cleanup call were removed. The closure test now rejects stale literal approvals, renderer exceptions and dynamic class entries.

The copied Obsidian Test vault showed matching computed styles for 137 reachable samples in both themes at both densities, and 28 live Gossamer elements in each theme. A synthetic sample forcing the retired success class was the only difference. All four tooltip sides were also checked with the pointer. These comparisons cover the default themes. Custom snippets may need updating.

## December 21 exception snapshot

The current [line-by-line report](../audits/css-drift-debt.md) gives the location of every warning. The [reviewed exceptions](../../../scripts/audit/css-exceptions.mjs) identify each allowed literal by stylesheet, selector, property and value, with reasons alongside the entries. Each reviewed occurrence can be used once.

- **37 spacing declarations.** Briefing uses print and reading margins on a standalone surface. Some controls reserve a fixed area for an arrow, close icon or slider thumb. Negative offsets align tab seams, portrait overlaps, clock tags and gutters. Canvas labels and the reading rail can render outside the panel token scope. Keep these dimensions until a replacement works in each host and density.
- **25 hex declarations.** These include the three Gossamer range colors, SVG and theme fallbacks, Inquiry dossier blends, debug and running states, Briefing stale badges, Pulse progress gradients and export status fallbacks. None had an exact shared token with the same purpose and scope. The check counts declarations, so a gradient with two endpoints is one entry.
- **370 legacy rules, 194 distinct names.** A grouped selector counts once. The [namespace policy](css-namespace-policy.md) preserves the renderer's SVG contract. New interface code uses `ert-*`.

| Legacy use | Rules | Treatment |
| --- | ---: | --- |
| Wheel, scene, mode, timing, plot, drag and indicator rendering | 278 | Preserve renderer and interaction hooks, including the tooltip-active state on backdrop arcs. |
| Character lanes and time references | 8 | Reuse the scene selection and dimming hooks shared with the renderer. |
| Existing interface and shared host rules | 84 | 68 in base, 11 in Pulse, 4 in drag, 1 in Inquiry. Includes Welcome, Gossamer runs, tooltip placement, drag previews and modal state. Keep existing integrations. Migrate only with their producers. |

A mixed rule with a Welcome, tooltip, runs, drag-preview, loading, error or modal-open hook is counted in the interface row. The maintenance check rejects new legacy names per stylesheet even when the global count stays flat.

## Class reachability

Of 4,067 selector classes, 3,853 have a literal string match in production TypeScript, 193 have a [reviewed builder](../../../scripts/audit/css-producers.mjs) and 21 belong to Obsidian or CodeMirror. No unverified classes remain.

The former dynamic list contained 196 names. Obsidian supplies `theme-light`, `is-readable-line-width` and `is-measuring`. The last is the native select measurement state. The other 193 were traced to variant families in their emitting files. The new scanner also recognizes string concatenation in the AI history bar and ignores comments. This moved `view-header-left` from a comment-only match to the host list.

A source match is static evidence. It does not prove that every runtime combination occurs. In particular, a template with an unrestricted value can still match more states than a renderer emits. Check the owner and its allowed values before deleting a variant.

## Cascade and visual checks

The review grouped identical ordered declarations, compared repeated properties on individual selectors and checked compound state combinations against their emitters. Chapters and parts now share list styles. Modal and Settings pills share icons and labels. Other consolidations cover Briefing typography, Omnibus notices, status icons, timeline filters, loading and error surfaces, and the designer toolbar.

The 61 remaining repeated groups with three or more declarations are small layout, truncation and control patterns. None contains more than four declarations. Combining them across independent surfaces would tie unrelated layouts together. Twelve differing property overrides remain on repeated top-level selectors. They distinguish AI history spacing and alignment, error color, synopsis clamping, Timetable backing padding and Studio typography or minimum height. Browser-specific progress pseudo-elements stay separate because a browser can discard an entire selector list when one entry is unsupported.

Obsidian Test used a copied vault. Switching the before and after bundles on 188 selector fixtures in light and dark themes at normal and compact density produced 752 matching computed-style comparisons. Two representative panel screenshot pairs matched byte for byte. Coverage is limited to the fixtures, themes and host used for this comparison.

## Keeping the audit closed

The pull-request workflow and local push gates run the checks. To reproduce them in a task worktree, run the following commands.

```sh
CI=true npm run build
node check-css-duplicates.mjs
node scripts/css-drift-check.mjs --maintenance
node scripts/audit/unused-css.mjs --check
npm run test:quiet
```

- Keep new styles on the shared tokens available in their actual host. A literal change at the same warning count still needs review. Retire obsolete entries when removing a rule.
- For a new dynamic variant, record its owner and finite suffixes. Add host classes only with evidence that the editor or Obsidian supplies them.
- The build checks duplicate selector lists within a scope, empty rules, repeated declarations, adjacent identical multi-declaration blocks and direct token self-references. Tests ensure each source stylesheet is bundled once.
- After a verified reduction, run `npm run css-drift -- --maintenance --update-baseline` and `node scripts/css-drift-report.mjs`. Review both diffs. Updating the counts cannot approve new literals or legacy names.
