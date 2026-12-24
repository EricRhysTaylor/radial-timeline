# SVG redraw profile for large manuscripts

December 22, 2026 · Plugin `884c9ac3f` · Obsidian Test 1.15.1 on macOS, Electron 43.8.9

**Start with search.** A single hit on a 1,000-scene wheel spent 1,281 ms updating number squares and 2.5 ms applying search highlights. The two passes overlap. Next, route text edits to Scene Details and index scene elements for open-file and status updates. These are measurements and proposed changes. The production renderer is unchanged.

## What scales poorly

Median elapsed milliseconds across seven warm Narrative trials. Each cell gives **refresh work / time to the second animation frame** from the same start. The second number includes the first. It approximates visual latency and does not measure GPU paint or completion of every deferred callback.

| Action | Wheel root | 100 scenes | 500 scenes | 1,000 scenes |
| --- | --- | ---: | ---: | ---: |
| Force full render | Replaced | 39.9 / 139.6 | 180.0 / 802.4 | 340.0 / 2,129.9 |
| Edit one synopsis | Replaced | 39.1 / 137.3 | 154.3 / 773.8 | 359.9 / 2,107.6 |
| Change one status | Kept | 12.1 / 58.4 | 116.6 / 321.5 | 399.7 / 880.9 |
| Set one search hit | Kept | 17.5 / 41.5 | 313.0 / 367.4 | 1,305.6 / 1,480.2 |
| Clear search | Kept | 17.7 / 33.2 | 315.7 / 381.3 | 1,312.4 / 1,430.1 |
| Update open classes directly | Kept | 5.9 / 16.6 | 108.9 / 126.6 | 436.6 / 512.3 |
| Edit previous scene analysis | Kept | 2.9 / 16.5 | 16.6 / 24.6 | 25.7 / 33.2 |
| Refresh unchanged data | Kept | 3.0 / 16.7 | 23.9 / 24.9 | 44.0 / 48.9 |

Doubling the book from 500 to 1,000 scenes roughly quadrupled search and open-class work. Keeping the SVG root alone does little when each row still triggers several searches through the whole tree. A full render took less JavaScript time than those updates at 1,000 scenes, but much longer to reach the second frame.

### Full render breakdown

| Scenes | SVG descendants | SVG characters | Generate (ms) | Rings within generation (ms) | Parse XML (ms) | Import tree (ms) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 2,826 | 642,784 | 13.5 | 2.5 | 8.2 | 2.9 |
| 500 | 12,295 | 3,022,573 | 49.1 | 8.1 | 36.7 | 12.9 |
| 1,000 | 24,125 | 5,999,077 | 100.4 | 14.1 | 73.7 | 23.7 |

The [renderer](../../../src/renderer/TimelineRenderer.ts) measures generation internally. [Parsing and importing](../../../src/utils/svgDom.ts), mounting, listener setup and subsequent browser work extend beyond that timer. Medians are independent. The gap to the second frame needs a browser trace before assigning it to style, layout, rasterization or other work. The [view](../../../src/view/TimeLineView.ts) also processes open flags in chunks of 20 groups. At 2,000 groups the first batch runs immediately and 99 more are scheduled across frames. Avoid a second open-state pass when mounting already reflects the current set.

## Paired experiments

Each experiment used its own baseline in the same run to account for timing variation. Temporary probes ran only in the copied demo. All numbers below are medians in milliseconds at 1,000 scenes, including construction of any lookup tables.

| Update | Existing work | Experiment work | Existing second frame | Experiment second frame |
| --- | ---: | ---: | ---: | ---: |
| Search hit, highlight pass alone | 1,845.0 | 35.1 | 2,041.8 | 213.1 |
| Clear, highlight pass alone | 1,860.4 | 28.2 | 2,012.5 | 155.2 |
| Status, groups indexed by path | 385.6 | 43.7 | 831.7 | 478.8 |
| Open, numbers indexed by scene element ID | 418.3 | 7.4 | 461.5 | 39.4 |

1. **Search.** [TimeLineView](../../../src/view/TimeLineView.ts) calls the [number-square updater](../../../src/renderer/dom/NumberSquareDOMUpdater.ts) before [search highlighting](../../../src/view/interactions/SearchInteractions.ts). Each of 2,000 memberships looks up both groups for its path, then searches the root twice per group. That implies 10,000 root queries before highlighting. In seven paired hit and clear cycles, bypassing the first pass matched all 4,000 sorted square and text class sets, the active flag and all four marked nodes per hit, with zero left on clear. Restrict the shortcut to search-only changes. Make highlight failure observable and preserve Scene Details updates. Test many hits, no hits, beats, open scenes, saved grades, missing dates, pending edits and book switches before shipping.
2. **Status and open files.** The probes redirected exact root selectors to temporary maps, leaving the update loops intact. Each action ran ten times per variant, alternating two states. All 4,000 path and title fill/color pairs and all 10,000 open flags matched. The status path issued 2,000 group lookups and the open path issued 4,000 number lookups. Building maps took 1.6 and 3.3 ms respectively. Implement typed indexes scoped to each mounted SVG in [RendererService](../../../src/services/RendererService.ts). Invalidate on replacement, detach or a structural edit. Keep every membership for a path. Patch only paths that opened, closed or changed. Never derive the book's dominant stage from the changed subset. [SceneDOMUpdater](../../../src/renderer/dom/SceneDOMUpdater.ts) currently uses its input for both local fills and global stage color. Preserve title contrast, the grid, progress and act labels. Trace the remaining 479 ms to the second frame separately.

## Which edits can keep the wheel?

A separate 500-scene run used three warm trials in each mode. Every action below replaced the SVG root on every trial. Times are median refresh work / second frame in milliseconds. One additional comparison per mode held the clock fixed during generation and normalized the random APR prefix. Identical means the generated SVG string matched the immediately preceding string. The test excludes post-mount overlays, panel content and event handlers.

| Change | Narrative | Chronologue | Controlled SVG comparison |
| --- | ---: | ---: | --- |
| Repeat full render | 153.3 / 777.7 | 382.0 / 1,502.6 | Identical in both |
| Synopsis | 172.7 / 789.3 | 395.8 / 1,502.6 | Identical in both |
| Purpose | 177.8 / 832.2 | 386.0 / 1,476.9 | Identical in both |
| Toggle Recent Moves | 173.2 / 785.0 | 382.2 / 1,508.5 | Identical in both |
| Toggle Pending Edits | 176.0 / 826.1 | 395.8 / 1,477.1 | Square class changed in both |

- **Synopsis and Purpose.** [Change detection](../../../src/renderer/ChangeDetection.ts) puts both in the structural scene hash. Route verified scene-only text changes through the existing details refresh used for previous/next analysis. Keep fresh scene data available to hover handlers, pinned details, search and previews. Test those consumers and mixed edits before narrowing the hash.
- **Recent Moves.** The view mounts this panel separately and only in Narrative. Update or remove the panel and its listeners alone. Skip work outside Narrative. Still redraw for an actual reorder or changed ring membership.
- **Pending Edits.** Patch the affected number pairs across all memberships. The control changed `rt-has-edits`. Preserve grade, open, missing-date and search states. A grade change needs fresh grade data because the existing updater copies the displayed grade.
- **Chronologue.** Full generation took 242.4 ms at 500 scenes, including 54.7 ms for [Chronologue labels](../../../src/renderer/utils/Chronologue.ts). Profile label placement separately before caching. Changes to time, order, scale, font or available space can affect neighboring labels.

## Follow-up and regression checks

- Measure snapshot construction separately. The unchanged refresh still cost 44 ms at 1,000 scenes. The scene hash reads 30 Gossamer score and 30 justification keys per membership, or 120,000 field probes here. That is a code count. The refresh also includes filtering, tracking and details checks. Assess per-note revisions before caching mutable data.
- Audit Gossamer separately on a beat-heavy fixture. The view has a selective Gossamer handler, but the change detector omits that type from its selective list and some run controls clear the snapshot. Verify run metadata, spokes, masks, dots, hover handlers and controls together before enabling the handler. No Gossamer timing is inferred here.
- Keep full renders for initial load, geometry, ordering, mode changes, mixed structural changes and missing or invalid indexes. Test SVG identity, affected node counts, current panel text and parity with a fresh render. Assert bounded selector counts in automated tests. Compare timings on the same machine without hard CI millisecond thresholds.

## Reproduction and scope

Build with `CI=true npm run build`. Use the isolated Obsidian Test launcher and a copied Pride and Prejudice demo only. The test used dark mode, a 1,752 × 986 CSS pixel viewport, device pixel ratio 2.19 and sequence alignment. Cycle through the demo's 61 distinct scene records, assigning unique synthetic IDs and paths, three acts, dates six hours apart and two memberships per scene, Main Plot and one of five alternating subplots. Exclude non-scenes. Verify actual mode, distinct paths and twice as many groups and squares as paths.

Supply the prepared rows through a resolved in-memory `getTimelineSceneData` promise. Warm the wheel and discard one cycle. For each size repeat the first table's actions in order, starting with a forced render, then unchanged data, previous analysis, status, hit, clear, open classes and synopsis. Mutate both memberships of the middle scene and alternate adjacent paths for hit and open. Force full by clearing the last snapshot. For the paired trials run the experimental variant first, then its control. Compare attributes outside the timing window.

Time `refreshTimeline()` through its resolved data callback with `performance.now()` and two microtask turns. For open classes call the service directly. Confirm the snapshot exists and compare root identity. Record the second animation frame from the same start, then allow the open-state batches to drain. Instrument generation, large SVG XML parse, import and individual updater calls separately. Restore all hooks, data and view settings after each case.

These are warm, synthetic measurements on one host. They exclude vault reads, debounce, search computation and cold startup. The fixed order, background scheduling and demo metadata limit generalization. Repeat with real workload distributions and a browser trace before setting user-facing latency targets.
