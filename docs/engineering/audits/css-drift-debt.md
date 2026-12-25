# CSS Drift Debt

Generated: 2026-12-25T05:24:22.543Z

Run `node scripts/css-drift-report.mjs` to refresh this list. It includes each source stylesheet under `src/styles` once.

## Totals

- **Total WARN hits:** 333
- `spacing-px`: 12
- `raw-hex`: 22
- `shadow-rgba`: 0
- `rt-legacy`: 299

## Reviewing a change

1. Check [the closure audit](../standards/css-drift-debt.md) for the scope and rationale of each exception.
2. Remove retired entries from `scripts/audit/css-exceptions.mjs`. Document the reason for any new exception.
3. Rebuild and re-run `npm run css-drift -- --maintenance` to confirm the count dropped.
4. After verifying a reduction, run `npm run css-drift -- --maintenance --update-baseline`.

### Fix hints per rule

- `spacing-px` — check the fixed steps and their scopes in `src/styles/base.css`. Inside `.ert-ui`, check the density tokens in `src/styles/rt-ui.css` in normal and compact mode. Use Obsidian’s `--size-*` scale where the values match.
- `raw-hex` — use matching theme or plugin colors. Check SVG paint, print colors and fallbacks before changing them.
- `shadow-rgba` — replace raw `rgba(...)` in `box-shadow` with `color-mix(in srgb, var(--...) N%, transparent)` or an ERT shadow token.
- `rt-legacy` includes supported SVG renderer names. Check `css-namespace-policy.md` before changing them.

## `spacing-px` (12)


### src/styles/briefing.css (4)

```
src/styles/briefing.css:71: .ert-briefing-shell { padding: 26px var(--size-4-10) var(--size-4-18) }
src/styles/briefing.css:290: .ert-briefing-hero { padding: 68px 0 28px }
src/styles/briefing.css:328: .ert-briefing-meta { margin-top: 22px }
src/styles/briefing.css:790: .ert-briefing-shell { padding: 22px var(--size-4-5) 42px }
```

### src/styles/rt-ui.css (2)

```
src/styles/rt-ui.css:2354: .ert-ui.ert-scope--settings .ert-ai-local-models-country { padding: 0 var(--ert-pad-cozy) 0 9px }
src/styles/rt-ui.css:7524: .is-mobile .ert-story-navigator input.ert-story-navigator__slider { margin-block: -17px }
```

### src/styles/designer-panel.css (1)

```
src/styles/designer-panel.css:196: .ert-designer-filter-menu select { padding-inline: 26px }
```

### src/styles/inquiry.css (1)

```
src/styles/inquiry.css:3248: .ert-ui.ert-scope--settings .ert-settings-inquiry-root select.ert-settings-inquiry-classSelect { padding: 0 22px 0 var(--ert-pad-xs) }
```

### src/styles/scene-time-header.css (1)

```
src/styles/scene-time-header.css:54: .ert-scene-time__past { margin-inline-start: calc(3px - var(--size-4-2)) }
```

### src/styles/timeline.css (1)

```
src/styles/timeline.css:1469: .ert-timeline-search-panel { padding: var(--size-4-2) var(--ert-gap-cozy) 9px }
```

### src/styles/timetable.css (1)

```
src/styles/timetable.css:1695: .ert-panel-focus-vertical input[type="range"]::-webkit-slider-thumb, .ert-panel-focus-vertical input[type="range"]:is(:hover, :active)::-webkit-slider-thumb { margin-left: -7px }
```

### src/styles/writing-studio.css (1)

```
src/styles/writing-studio.css:362: .ert-studio__toc--children { margin-inline-start: 11px }
```

## `raw-hex` (22)


### src/styles/inquiry.css (10)

```
src/styles/inquiry.css:174: .ert-inquiry-debug-frame { stroke: #ff3cff }
src/styles/inquiry.css:288: .ert-inquiry-minimap[data-reuse-state="warm"] .ert-inquiry-minimap-tokencap-cached { fill: color-mix(in srgb, var(--ert-inquiry-ai-success) 96%, #f0fff4 4%) }
src/styles/inquiry.css:968: .inq-zone-segment-path { stroke: var(--ert-inquiry-zone-stroke, #d6c3ad) }
src/styles/inquiry.css:986: .ert-inquiry-svg.is-running .inq-zone-segment-path { fill: #8a8a8a }
src/styles/inquiry.css:1302: .ert-inquiry-svg text.ert-inquiry-scene-dossier-anchor { fill: color-mix(in srgb, var(--text-normal) 84%, #f1dcc2) }
src/styles/inquiry.css:1311: .ert-inquiry-scene-dossier-divider { stroke: color-mix(in srgb, var(--text-muted) 66%, #e8c9a6) }
src/styles/inquiry.css:1319: .ert-inquiry-svg text.ert-inquiry-scene-dossier-body--secondary { fill: color-mix(in srgb, var(--text-normal) 72%, #d9b489) }
src/styles/inquiry.css:1332: .ert-inquiry-svg text.ert-inquiry-scene-dossier-footer { fill: color-mix(in srgb, var(--text-muted) 72%, #d2ae87) }
src/styles/inquiry.css:1340: .ert-inquiry-svg text.ert-inquiry-scene-dossier-source { fill: color-mix(in srgb, var(--text-muted) 56%, #bf9b72) }
src/styles/inquiry.css:1582: .ert-inquiry-finding-section.is-citation-evidence-compromised, .ert-inquiry-finding-head.is-citation-evidence-compromised, .ert-inquiry-finding-meta.is-citation-evidence-compromised { fill: var(--text-error, #e06666) }
```

### src/styles/grid.css (6)

```
src/styles/grid.css:4: .center-key-text { fill: var(--text-normal, #333333) }
src/styles/grid.css:62: .rt-gossamer-range-segment.rt-in-range { stroke: #00AA00 }
src/styles/grid.css:63: .rt-gossamer-range-segment.rt-above-range { stroke: #CC00CC }
src/styles/grid.css:64: .rt-gossamer-range-segment.rt-below-range { stroke: #AA0000 }
src/styles/grid.css:186: .rt-scene-group:is(.beats, [data-item-type="Beat"]) .rt-scene-path { fill: #f5f5f5 }
src/styles/grid.css:267: .rt-grid-arrow { color: var(--text-muted, #666666) }
```

### src/styles/briefing.css (2)

```
src/styles/briefing.css:352: .ert-briefing-stale-badge { color: var(--ert-briefing-stale-fg, #9a3412) }
src/styles/briefing.css:360: [data-ert-briefing-theme="dark"] .ert-briefing-stale-badge { color: #fbbf24 }
```

### src/styles/pulse.css (2)

```
src/styles/pulse.css:818: .ert-pulse-progress-bar { background: linear-gradient(90deg, var(--ert-color-amber), #ff5e00) }
src/styles/pulse.css:824: .ert-pulse-progress-bar.ert-progress-complete { background: linear-gradient(90deg, #31d47b, #0fb069) }
```

### src/styles/chronologue-base.css (1)

```
src/styles/chronologue-base.css:75: .radial-timeline-container .rt-backdrop-segment { fill: #cccccc }
```

### src/styles/drag.css (1)

```
src/styles/drag.css:19: .rt-scene-path.rt-drop-target { stroke: var(--interactive-accent, #5e81ff) }
```

## `shadow-rgba` (0)

_No hits. 🎉_

## `rt-legacy` (299)


### src/styles/timeline.css (71)

```
src/styles/timeline.css:7: .radial-timeline-container :is(.rt-month-label, .rt-month-label-outer, .rt-act-label)
src/styles/timeline.css:12: .radial-timeline-container :is(.rt-month-label, .rt-month-label-outer)
src/styles/timeline.css:16: .radial-timeline-container .rt-month-label
src/styles/timeline.css:20: .radial-timeline-container .rt-month-label-outer
src/styles/timeline.css:24: .radial-timeline-svg:not([data-mode="chronologue"]) .rt-month-label-outer
src/styles/timeline.css:30: .radial-timeline-container .rt-month-label-outer.rt-date-boundary
src/styles/timeline.css:38: .radial-timeline-container .rt-month-label-outer.rt-date-away
src/styles/timeline.css:43: .radial-timeline-container .rt-month-label-outer.rt-date-first
src/styles/timeline.css:47: .radial-timeline-container .rt-month-label-outer.rt-date-last
src/styles/timeline.css:51: .radial-timeline-container .rt-chronological-tick
src/styles/timeline.css:56: .radial-timeline-container .rt-chronological-tick-major
src/styles/timeline.css:60: .radial-timeline-container .rt-chronological-tick-minor
src/styles/timeline.css:65: .radial-timeline-container .rt-chronological-tick.rt-date-first
src/styles/timeline.css:69: .radial-timeline-container .rt-chronological-tick.rt-date-last
src/styles/timeline.css:73: .radial-timeline-container .rt-act-label
src/styles/timeline.css:77: .radial-timeline-container .rt-act-label:not(.ert-timeline-act-label)
src/styles/timeline.css:97: .radial-timeline-container .radial-timeline-svg.rt-timetable-linked .rt-act-label
src/styles/timeline.css:104: .radial-timeline-container .rt-month-spoke-line
src/styles/timeline.css:111: .radial-timeline-container .rt-month-spoke-line.rt-act-boundary, .radial-timeline-container .act-border
src/styles/timeline.css:127: .radial-timeline-svg.scene-hover :is(.act-border, .rt-month-spoke-line)
src/styles/timeline.css:132: .radial-timeline-svg[data-shift-mode="active"] .act-border, .radial-timeline-svg[data-shift-mode="active"] .rt-month-spoke-line.rt-act-boundary
src/styles/timeline.css:138: .radial-timeline-svg[data-shift-mode="alien"] .act-border, .radial-timeline-svg[data-shift-mode="alien"] .rt-month-spoke-line.rt-act-boundary
src/styles/timeline.css:145: .radial-timeline-svg[data-chronologue-mode="true"] :is(.act-border, .rt-act-label), .radial-timeline-svg[data-chronologue-mode="true"] .rt-month-spoke-line.rt-act-boundary
src/styles/timeline.css:150: .rt-subplot-ring-label-text
src/styles/timeline.css:169: .rt-subplot-ring-label-text.rt-non-selected
src/styles/timeline.css:174: .radial-timeline-svg:is([data-gossamer-mode="true"], .scene-hover, .ert-scene-spotlight, [data-shift-mode="active"], [data-shift-mode="alien"], [data-runtime-view="true"]) .rt-subplot-ring-label-text
src/styles/timeline.css:185: .rt-mode-selector-grid
src/styles/timeline.css:189: .rt-mode-option
src/styles/timeline.css:193: .rt-mode-option .rt-document-bg
src/styles/timeline.css:202: .rt-mode-option:hover .rt-document-bg
src/styles/timeline.css:206: .rt-mode-option:hover .rt-mode-acronym-text
src/styles/timeline.css:210: .rt-mode-option .rt-mode-acronym-text
src/styles/timeline.css:225: .rt-mode-option .rt-active.rt-mode-acronym-text
src/styles/timeline.css:232: .rt-mode-option .rt-mode-number-label
src/styles/timeline.css:242: .rt-mode-option .rt-active
src/styles/timeline.css:248: .rt-mode-option .rt-active.rt-mode-number-label
src/styles/timeline.css:255: .rt-mode-title-text
src/styles/timeline.css:273: .rt-shift-mode-button
src/styles/timeline.css:278: .rt-shift-mode-button .rt-shift-button-bg
src/styles/timeline.css:285: .rt-shift-mode-button .rt-shift-button-text
src/styles/timeline.css:298: .rt-shift-mode-button:hover .rt-shift-button-bg, .rt-shift-mode-active:not(.rt-alt-button) .rt-shift-button-bg
src/styles/timeline.css:303: .rt-shift-mode-button:hover .rt-shift-button-text, .rt-shift-mode-active:not(.rt-alt-button) .rt-shift-button-text
src/styles/timeline.css:309: .rt-alt-button:hover .rt-shift-button-bg
src/styles/timeline.css:313: .rt-alt-button:is(:hover, :active, .rt-shift-mode-active) .rt-shift-button-text
src/styles/timeline.css:317: .rt-alt-button:is(:active, .rt-shift-mode-active) .rt-shift-button-bg
src/styles/timeline.css:321: .rt-shift-mode-active .rt-shift-button-text
src/styles/timeline.css:347: .radial-timeline-svg:is([data-shift-mode="active"], [data-shift-mode="alien"], [data-runtime-view="true"]) .rt-scene-group[data-item-type="Scene"]:is(:hover, .rt-shift-hover, .rt-shift-locked)
src/styles/timeline.css:352: .radial-timeline-svg:is([data-shift-mode="active"], [data-shift-mode="alien"], [data-runtime-view="true"]) .rt-scene-group[data-item-type="Scene"]:is(:hover, .rt-shift-hover) .rt-scene-path, .radial-timeline-svg:is([data-shift-mode="active"], [data-shift-mode="alien"], [data-runtime-view="true"]) .rt-scene-group[data-item-type="Scene"] .rt-scene-path.rt-shift-locked
src/styles/timeline.css:360: .radial-timeline-svg[data-shift-mode="active"] .rt-scene-group[data-item-type="Scene"], .radial-timeline-svg[data-shift-mode="active"] :is(.rt-scene-title-use, .rt-void-cell)
src/styles/timeline.css:365: .radial-timeline-svg[data-shift-mode="active"] .rt-scene-group[data-item-type="Scene"] .rt-scene-path, .radial-timeline-svg[data-shift-mode="active"] .rt-void-cell
src/styles/timeline.css:371: .radial-timeline-svg[data-shift-mode="active"] .rt-number-square, .radial-timeline-svg[data-shift-mode="active"] .rt-number-square:is(.rt-scene-is-open, .rt-has-edits):not(.rt-shift-active)
src/styles/timeline.css:377: .radial-timeline-svg[data-shift-mode="active"] .rt-number-text, .radial-timeline-svg[data-shift-mode="active"] .rt-number-text:is(.rt-scene-is-open, .rt-has-edits, .rt-grade-A, .rt-grade-B, .rt-grade-C):not(.rt-shift-active)
src/styles/timeline.css:384: .radial-timeline-svg[data-shift-mode="active"] .rt-scene-title-use.rt-shift-active
src/styles/timeline.css:395: .radial-timeline-svg[data-shift-mode="active"] .rt-number-square.rt-shift-active
src/styles/timeline.css:400: .radial-timeline-svg[data-shift-mode="active"] .rt-number-text.rt-shift-active, .radial-timeline-container .radial-timeline-svg[data-shift-mode="active"] .rt-number-text.rt-shift-active
src/styles/timeline.css:408: .rt-shift-selected
src/styles/timeline.css:414: :is(.rt-elapsed-endpoint-marker, .rt-elapsed-arc-path)
src/styles/timeline.css:420: .rt-elapsed-endpoint-marker
src/styles/timeline.css:429: .radial-timeline-svg[data-shift-mode="alien"] .rt-scene-group[data-item-type="Scene"] .rt-scene-path, .radial-timeline-svg[data-shift-mode="alien"] .rt-void-cell
src/styles/timeline.css:437: .radial-timeline-svg[data-shift-mode="alien"] .rt-number-square, .radial-timeline-svg[data-shift-mode="alien"] .rt-number-square:is(.rt-scene-is-open, .rt-has-edits):not(.rt-shift-active), .radial-timeline-svg[data-shift-mode="alien"].scene-hover .rt-number-square
src/styles/timeline.css:445: .radial-timeline-svg:is([data-shift-mode="alien"], [data-runtime-view="true"]) .rt-number-text, .radial-timeline-svg[data-runtime-view="true"] .rt-number-text:is(.rt-scene-is-open, .rt-has-edits, .rt-grade-A, .rt-grade-B, .rt-grade-C), .radial-timeline-svg[data-shift-mode="alien"] .rt-number-text:is(.rt-scene-is-open, .rt-has-edits, .rt-grade-A, .rt-grade-B, .rt-grade-C):not(.rt-shift-active), .radial-timeline-svg:is([data-shift-mode="alien"], [data-runtime-view="true"]).scene-hover .rt-number-text
src/styles/timeline.css:455: .radial-timeline-svg:is([data-shift-mode="alien"], [data-runtime-view="true"]) :is(.rt-month-spoke-line, .rt-chronological-tick)
src/styles/timeline.css:459: .radial-timeline-svg:is([data-shift-mode="alien"], [data-runtime-view="true"]) .rt-month-label, .radial-timeline-svg[data-shift-mode="alien"] .rt-act-label
src/styles/timeline.css:464: .radial-timeline-svg:is([data-shift-mode="alien"], [data-runtime-view="true"]) .rt-month-label-outer:not(.rt-date-boundary)
src/styles/timeline.css:470: .radial-timeline-svg[data-shift-mode="alien"] .rt-month-label-outer:not(.rt-date-boundary)
src/styles/timeline.css:475: .radial-timeline-svg[data-shift-mode="alien"] .rt-number-square.rt-shift-active
src/styles/timeline.css:482: .radial-timeline-svg[data-shift-mode="alien"] .rt-number-text.rt-shift-active
src/styles/timeline.css:495: .radial-timeline-svg[data-runtime-view="true"] .act-border, .radial-timeline-svg[data-runtime-view="true"] .rt-month-spoke-line.rt-act-boundary
src/styles/timeline.css:502: .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Scene"] .rt-scene-path, .radial-timeline-svg[data-runtime-view="true"] .rt-void-cell
src/styles/timeline.css:510: .radial-timeline-svg[data-runtime-view="true"] .rt-number-square, .radial-timeline-svg[data-runtime-view="true"] .rt-number-square:is(.rt-scene-is-open, .rt-has-edits), .radial-timeline-svg[data-runtime-view="true"].scene-hover .rt-number-square
src/styles/timeline.css:518: .radial-timeline-svg[data-runtime-view="true"] .rt-month-label-outer:not(.rt-date-boundary)
```

### src/styles/scenes.css (63)

```
src/styles/scenes.css:1: .radial-timeline-container .rt-storybeat-title
src/styles/scenes.css:13: .radial-timeline-svg:is(.scene-hover, .ert-scene-spotlight) .rt-storybeat-title
src/styles/scenes.css:17: .radial-timeline-svg.ert-scene-spotlight .rt-storybeat-title.rt-selected, .radial-timeline-container .rt-storybeat-title:hover, .radial-timeline-container .rt-scene-group.beats:hover .rt-storybeat-title, .rt-scene-group.rt-gossamer-hover .rt-storybeat-title, .radial-timeline-svg[data-gossamer-mode="true"] .rt-scene-group:is(.beats, [data-item-type="Beat"]):hover .rt-storybeat-title
src/styles/scenes.css:53: .rt-number-square, .rt-number-text, .rt-query-mark, .rt-subplot-dominance-flags, .rt-subplot-dominance-flag
src/styles/scenes.css:58: .rt-number-square
src/styles/scenes.css:68: .ert-spaced-number > :not(.rt-scene-is-open, .rt-search-result, .rt-selected, .rt-shift-active), .ert-number-thinned:not(.rt-scene-is-open, .rt-search-result, .rt-selected)
src/styles/scenes.css:114: .rt-drag-reorder-indicator
src/styles/scenes.css:120: .rt-drag-reorder-indicator.rt-visible
src/styles/scenes.css:124: .rt-drag-reorder-indicator path, .rt-drag-reorder-indicator line
src/styles/scenes.css:136: .radial-timeline-svg:is(.rt-dragging-outer, [data-shift-mode]) .rt-drag-reorder-indicator
src/styles/scenes.css:141: .rt-number-text
src/styles/scenes.css:147: .rt-number-text.rt-scene-is-open.rt-non-selected, .rt-number-text.rt-missing-when
src/styles/scenes.css:155: :is(.rt-number-square, .rt-number-text).rt-grade-A
src/styles/scenes.css:159: :is(.rt-number-square, .rt-number-text).rt-grade-B
src/styles/scenes.css:163: :is(.rt-number-square, .rt-number-text).rt-grade-C
src/styles/scenes.css:168: .rt-number-text:is(.rt-grade-A, .rt-grade-B, .rt-grade-C):where(:not(.rt-scene-is-open, .rt-search-result, .rt-has-edits, .rt-missing-when, .rt-non-selected))
src/styles/scenes.css:172: .rt-number-square:is(.rt-grade-A, .rt-grade-B, .rt-grade-C):where(:not(.rt-scene-is-open, .rt-search-result, .rt-has-edits, .rt-missing-when, .rt-non-selected, .rt-selected))
src/styles/scenes.css:177: .rt-number-square.rt-missing-when
src/styles/scenes.css:183: .rt-number-square.rt-selected, .rt-number-square.rt-scene-is-open.rt-selected
src/styles/scenes.css:190: .rt-number-square.rt-non-selected, .rt-number-square.rt-scene-is-open.rt-non-selected
src/styles/scenes.css:197: .rt-number-text.rt-scene-is-open
src/styles/scenes.css:201: .rt-number-text.rt-selected, .rt-number-text.rt-scene-is-open.rt-selected
src/styles/scenes.css:206: .rt-number-text.rt-non-selected, .rt-number-text.rt-scene-is-open, .rt-number-text.rt-scene-is-open.rt-selected, .rt-number-text.rt-scene-is-open.rt-search-result.rt-non-selected, .rt-number-text.rt-non-selected:is(.rt-search-result, .rt-grade-A, .rt-grade-B, .rt-grade-C)
src/styles/scenes.css:214: .rt-number-text.rt-scene-is-open.rt-search-result
src/styles/scenes.css:218: .rt-number-square.rt-has-edits
src/styles/scenes.css:222: .rt-number-square.rt-search-result, .rt-number-square.rt-search-result.rt-selected, .rt-number-square.rt-has-edits.rt-search-result
src/styles/scenes.css:228: .rt-number-square.rt-search-result.rt-selected
src/styles/scenes.css:233: .rt-number-square.rt-scene-is-open, .rt-number-square.rt-scene-is-open.rt-selected, .rt-number-square.rt-has-edits.rt-scene-is-open
src/styles/scenes.css:239: .rt-number-square:is(.rt-has-edits, .rt-search-result).rt-non-selected, .rt-number-square:is(.rt-has-edits, .rt-search-result).rt-scene-is-open.rt-non-selected
src/styles/scenes.css:254: .rt-subplot-dominance-flag path
src/styles/scenes.css:261: .rt-subplot-dominance-flag.is-shown path
src/styles/scenes.css:266: .radial-timeline-svg:is([data-mode="progress"], [data-gossamer-mode="true"], [data-shift-mode="active"], [data-shift-mode="alien"], [data-runtime-view="true"], .scene-hover) .rt-subplot-dominance-flag
src/styles/scenes.css:316: .radial-timeline-svg[data-mode="chronologue"][data-shift-mode] .rt-query-mark
src/styles/scenes.css:320: .rt-query-icon
src/styles/scenes.css:325: .rt-query-icon > path:first-child, .rt-query-dot
src/styles/scenes.css:329: .rt-query-dot
src/styles/scenes.css:1097: .radial-timeline-container[data-ert-preview="pinned"] .rt-scene-group:hover .rt-scene-title, .radial-timeline-container[data-ert-preview="pinned"] :is([data-mode=narrative], [data-mode=progress]) .rt-scene-title.rt-selected, .radial-timeline-container[data-ert-preview="pinned"] [data-mode=chronologue] .rt-scene-title-use.rt-selected
src/styles/scenes.css:1134: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-scene-path.rt-non-selected:not(.rt-backdrop-segment), .radial-timeline-svg.scene-hover .rt-void-cell, .radial-timeline-svg.scene-hover.rt-global-fade .rt-scene-path:not(.rt-selected):not(.rt-backdrop-segment), .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-backdrop-segment:not(:hover)
src/styles/scenes.css:1141: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-backdrop-ring-background
src/styles/scenes.css:1144: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-backdrop-overlap
src/styles/scenes.css:1147: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-backdrop-border
src/styles/scenes.css:1150: .radial-timeline-svg.scene-hover .rt-scene-title.rt-non-selected, .radial-timeline-svg.scene-hover .rt-number-text.rt-non-selected, .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-scene-group[data-item-type="Backdrop"]:not(:hover) .rt-backdrop-label
src/styles/scenes.css:1158: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-scene-title-use.rt-non-selected
src/styles/scenes.css:1166: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-scene-group[data-item-type="Backdrop"]:hover .rt-backdrop-label
src/styles/scenes.css:1169: .radial-timeline-svg:not([data-shift-mode="active"]):not([data-shift-mode="alien"]) .rt-number-square.rt-search-result:not(.rt-non-selected)
src/styles/scenes.css:1181: .radial-timeline-svg[data-search-active="true"]:not([data-shift-mode="active"], [data-shift-mode="alien"]) .rt-number-text.rt-search-result:not(.rt-non-selected)
src/styles/scenes.css:1185: .radial-timeline-svg[data-search-active="true"]:not([data-shift-mode="active"], [data-shift-mode="alien"]) .rt-number-square.rt-search-result:not(.rt-non-selected)
src/styles/scenes.css:1188: .radial-timeline-svg[data-search-active="true"]:not([data-shift-mode="active"], [data-shift-mode="alien"], .rt-dragging-outer, .rt-dragging-subplot) .rt-number-square.rt-search-result:not(.rt-non-selected, .rt-selected)
src/styles/scenes.css:1192: .radial-timeline-svg[data-search-active="true"]:not([data-shift-mode="active"], [data-shift-mode="alien"], .scene-hover, .rt-dragging-outer, .rt-dragging-subplot, .ert-has-reference-selection, [data-timetable-overlay]) :is(.rt-number-square, .rt-number-text):not(.rt-search-result)
src/styles/scenes.css:1196: .radial-timeline-svg.scene-hover .rt-number-square.rt-non-selected
src/styles/scenes.css:1304: .radial-timeline-svg .rt-scene-title-use.ert-quiet-title:not(.rt-search-result, [data-ert-preview-side="lens"], .rt-shift-active), .rt-scene-group[data-ert-detail]:not([data-ert-preview-side="lens"]) .rt-scene-title:not(.rt-selected, .rt-search-result, .rt-shift-active)
src/styles/scenes.css:1309: .rt-scene-group[data-ert-detail="compact"] .rt-scene-path
src/styles/scenes.css:1313: .radial-timeline-container .rt-scene-group[data-ert-detail="overview"]:not([data-ert-preview-side="lens"]) .rt-scene-path:not(.rt-selected, .rt-search-result, .rt-scene-is-open, .rt-shift-locked)
src/styles/scenes.css:1327: .radial-timeline-svg:not(.scene-hover, .ert-scene-spotlight, [data-shift-mode], [data-runtime-view="true"]) .rt-subplot-ring-label-text.ert-readable-ring:not(.rt-non-selected)
src/styles/scenes.css:1338: .radial-timeline-svg:is(.scene-hover, .ert-scene-spotlight, .ert-show-lane-names, [data-runtime-view="true"]) .ert-lane-runs, .ert-character-lane.rt-non-selected .ert-lane-runs
src/styles/scenes.css:1343: .radial-timeline-svg:not(.scene-hover, .ert-scene-spotlight, .ert-show-lane-names, [data-runtime-view="true"]) .ert-character-lane:not(.rt-non-selected) .ert-lane-detail:not(:hover)
src/styles/scenes.css:1352: .radial-timeline-svg:is(.scene-hover, .ert-scene-spotlight, [data-search-active="true"], [data-shift-mode], .rt-dragging-outer, .rt-dragging-subplot) .ert-density-rail, .ert-quiet-mark:not(.ert-mark-missing-when)
src/styles/scenes.css:1357: .radial-timeline-svg[data-ert-density="overview"]:not(.scene-hover, .ert-scene-spotlight, [data-search-active="true"], [data-shift-mode], .rt-dragging-outer, .rt-dragging-subplot) .ert-quiet-number[data-outer-ring="true"]
src/styles/scenes.css:1361: .radial-timeline-svg[data-ert-density] .ert-quiet-number:not(.ert-number-in-lens) .rt-number-text:not(.rt-scene-is-open, .rt-search-result, .rt-missing-when, .rt-selected, .rt-non-selected, .rt-shift-active)
src/styles/scenes.css:1368: .radial-timeline-svg[data-ert-density] .ert-quiet-number:not(.ert-number-in-lens) .rt-number-square:not(.rt-scene-is-open, .rt-search-result, .rt-missing-when, .rt-selected, .rt-non-selected, .rt-shift-active)
src/styles/scenes.css:1375: .radial-timeline-svg[data-ert-density]:not([data-shift-mode], [data-search-active="true"]) .ert-inner-number:not(.ert-number-in-lens) :is(.rt-number-square, .rt-number-text):not(.rt-scene-is-open, .rt-search-result, .rt-missing-when, .rt-selected, .rt-shift-active)
src/styles/scenes.css:1392: .radial-timeline-svg[data-shift-mode="active"] .ert-shift-gap-hidden, .radial-timeline-svg[data-chronologue-mode="true"][data-ert-density="overview"]:not([data-shift-mode="alien"]) .rt-chronological-tick-minor
src/styles/scenes.css:1397: .radial-timeline-svg[data-ert-density="overview"]:not([data-shift-mode="alien"]) :is(.rt-chronologue-duration-ticks, .rt-runtime-arcs) .rt-duration-arc:not(.rt-duration-arc-overlap, .rt-duration-arc-unparseable)
```

### src/styles/grid.css (37)

```
src/styles/grid.css:11: .rt-gossamer-layer
src/styles/grid.css:15: :is(.rt-gossamer-line, .rt-gossamer-spoke, .rt-gossamer-beat-outline)
src/styles/grid.css:19: :is(.rt-gossamer-line, .rt-gossamer-beat-outline)
src/styles/grid.css:24: .rt-gossamer-line
src/styles/grid.css:28: .rt-gossamer-line.rt-gossamer-overlay
src/styles/grid.css:33: .rt-gossamer-band
src/styles/grid.css:37: :is(.rt-gossamer-spoke, .rt-gossamer-beat-outline, .rt-gossamer-ideal-range, .rt-gossamer-range-segment, .rt-gossamer-range-value)
src/styles/grid.css:41: .rt-gossamer-spoke
src/styles/grid.css:46: .rt-gossamer-spoke.rt-gossamer-spoke-hover
src/styles/grid.css:51: .rt-gossamer-dot-historical.rt-hover, .rt-gossamer-beat-outline.rt-hover
src/styles/grid.css:58: :is(.rt-gossamer-ideal-range, .rt-gossamer-range-segment)
src/styles/grid.css:62: .rt-gossamer-range-segment.rt-in-range
src/styles/grid.css:63: .rt-gossamer-range-segment.rt-above-range
src/styles/grid.css:64: .rt-gossamer-range-segment.rt-below-range
src/styles/grid.css:67: :is(.rt-gossamer-score-text, .rt-gossamer-range-value)
src/styles/grid.css:75: .rt-gossamer-range-value
src/styles/grid.css:84: .rt-gossamer-range-value.ert-hidden
src/styles/grid.css:90: .rt-gossamer-score-text
src/styles/grid.css:98: .rt-gossamer-score-text:is(:hover, .rt-hover)
src/styles/grid.css:109: .rt-gossamer-score-text.rt-gossamer-missing-data, .rt-gossamer-missing-data + .ert-score-dot
src/styles/grid.css:114: .ert-score-point:is(:hover, .rt-hover) + .ert-score-dot, .ert-score-point:not(:hover, .rt-hover), .ert-beat-crowded:not(.rt-gossamer-hover) text
src/styles/grid.css:137: .radial-timeline-svg.gossamer-hover :is(.rt-gossamer-line, .rt-gossamer-band), .radial-timeline-svg.gossamer-hover .rt-gossamer-spoke:not(.rt-gossamer-spoke-hover), .radial-timeline-svg.gossamer-hover :is(.rt-gossamer-beat-outline, .rt-gossamer-range-segment, .rt-gossamer-ideal-range, .rt-gossamer-dot-historical, .rt-gossamer-score-text):not(.rt-hover), .radial-timeline-svg.gossamer-hover .rt-gossamer-range-value:not(.ert-hidden)
src/styles/grid.css:155: .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-scene-group:not([data-item-type="Beat"]), .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-void-cell, .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-number-squares, .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-act-label, .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .act-border, .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .subplot-labels-fixed, .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-subplot-dominance-flags, .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-month-spoke-line:not(.rt-inner-calendar-spoke)
src/styles/grid.css:165: .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-number-squares .rt-number-square
src/styles/grid.css:168: .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-scene-group[data-item-type="Beat"]:not(.rt-gossamer-hover)
src/styles/grid.css:174: .theme-light .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-scene-group.rt-gossamer-hover .rt-storybeat-title
src/styles/grid.css:177: .theme-light .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-gossamer-beat-outline.rt-hover
src/styles/grid.css:180: .theme-light .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-gossamer-spoke.rt-gossamer-spoke-hover
src/styles/grid.css:185: .rt-scene-group:is(.beats, [data-item-type="Beat"]) .rt-scene-path
src/styles/grid.css:189: .radial-timeline-svg[data-gossamer-mode="true"] .rt-scene-group:is(.beats, [data-item-type="Beat"]) .rt-scene-path
src/styles/grid.css:195: .radial-timeline-svg[data-gossamer-mode="true"] .rt-scene-group:is(.beats, [data-item-type="Beat"]) .rt-scene-path:hover, .radial-timeline-svg[data-gossamer-mode="true"] .rt-scene-group.rt-gossamer-hover .rt-scene-path
src/styles/grid.css:204: .radial-timeline-svg[data-gossamer-mode="true"] .rt-scene-group:not(.beats):not([data-item-type="Beat"]) .rt-scene-path
src/styles/grid.css:266: .rt-grid-arrow
src/styles/grid.css:271: .rt-grid-arrow-complete[data-stage="zero"]
src/styles/grid.css:275: .rt-grid-arrow-complete[data-stage="author"]
src/styles/grid.css:279: .rt-grid-arrow-complete[data-stage="house"]
src/styles/grid.css:283: .rt-grid-arrow-complete[data-stage="press"]
```

### src/styles/runtime-view.css (31)

```
src/styles/runtime-view.css:4: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] :is(.rt-backdrop-ring-background, .rt-backdrop-micro-ring-background, .rt-backdrop-border)
src/styles/runtime-view.css:8: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] :is(.rt-backdrop-ring-background, .rt-backdrop-micro-ring-background)
src/styles/runtime-view.css:12: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-backdrop-label
src/styles/runtime-view.css:17: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-backdrop-segment
src/styles/runtime-view.css:23: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Backdrop"], .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Backdrop"] *
src/styles/runtime-view.css:28: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] :is(.rt-backdrop-micro-ring, .rt-backdrop-micro-tick)
src/styles/runtime-view.css:36: .rt-runtime-icon-wrapper
src/styles/runtime-view.css:44: .rt-runtime-icon-wrapper .rt-runtime-lucide-icon
src/styles/runtime-view.css:52: .rt-runtime-button:is(:hover, .rt-runtime-mode-active) .rt-runtime-icon-bg
src/styles/runtime-view.css:56: .rt-runtime-button:is(:hover, .rt-runtime-mode-active) .rt-runtime-lucide-icon
src/styles/runtime-view.css:61: .rt-runtime-button.rt-runtime-no-data :is(.rt-runtime-icon-bg, .rt-runtime-lucide-icon)
src/styles/runtime-view.css:65: .rt-runtime-button.rt-runtime-no-data .rt-runtime-icon-bg
src/styles/runtime-view.css:69: .rt-runtime-button.rt-runtime-no-data:hover .rt-runtime-icon-bg
src/styles/runtime-view.css:74: .rt-runtime-missing .rt-runtime-total
src/styles/runtime-view.css:78: .rt-runtime-missing:hover .rt-runtime-total
src/styles/runtime-view.css:83: .rt-runtime-arcs .rt-duration-arc
src/styles/runtime-view.css:88: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-duration-arc
src/styles/runtime-view.css:93: :is(.rt-chronologue-duration-ticks, .rt-runtime-arcs) .rt-duration-arc-unparseable, .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-duration-arc-unparseable
src/styles/runtime-view.css:98: .radial-timeline-svg[data-runtime-view="true"] .rt-elapsed-arc-path
src/styles/runtime-view.css:102: .radial-timeline-svg[data-runtime-view="true"] .rt-elapsed-endpoint-marker, .radial-timeline-container .radial-timeline-svg .rt-runtime-tick-mark
src/styles/runtime-view.css:108: .radial-timeline-svg[data-runtime-view="true"] .rt-elapsed-time-label
src/styles/runtime-view.css:112: .rt-runtime-total, .rt-runtime-missing:hover .rt-runtime-total, .radial-timeline-svg[data-runtime-view="true"] .rt-elapsed-time-label, .rt-runtime-tick-label
src/styles/runtime-view.css:120: :is(.rt-runtime-tick-label, .rt-runtime-outer-label)
src/styles/runtime-view.css:127: .rt-runtime-tick-label
src/styles/runtime-view.css:133: .rt-runtime-outer-label
src/styles/runtime-view.css:139: :is(.rt-runtime-outer-label-first, .rt-runtime-outer-label-last)
src/styles/runtime-view.css:143: .rt-runtime-outer-label-first
src/styles/runtime-view.css:147: .rt-runtime-outer-label-last
src/styles/runtime-view.css:153: .radial-timeline-svg[data-runtime-view="true"] .rt-act-label
src/styles/runtime-view.css:159: .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Beat"], .radial-timeline-svg[data-runtime-view="true"] .rt-storybeat-title
src/styles/runtime-view.css:174: .rt-runtime-tick-label.ert-runtime-readout
```

### src/styles/indicators.css (27)

```
src/styles/indicators.css:26: .rt-apr-indicator, .rt-version-indicator, .radial-timeline-container .rt-target-tick-group
src/styles/indicators.css:32: .rt-apr-indicator, .radial-timeline-container .rt-target-tick-group
src/styles/indicators.css:37: .rt-apr-indicator:hover, .radial-timeline-container .rt-target-tick-group:hover
src/styles/indicators.css:42: .rt-version-hitarea
src/styles/indicators.css:46: :is(.rt-version-text, .rt-apr-indicator-text)
src/styles/indicators.css:56: .rt-version-text.rt-version-number, .rt-version-indicator:hover .rt-version-text.rt-version-action
src/styles/indicators.css:61: .rt-version-indicator:hover .rt-version-text.rt-version-number, .rt-version-text.rt-version-action
src/styles/indicators.css:67: .rt-update-none .rt-version-text
src/styles/indicators.css:71: .rt-update-none:hover .rt-version-text
src/styles/indicators.css:76: .rt-update-minor
src/styles/indicators.css:77: .rt-update-minor:hover
src/styles/indicators.css:78: .rt-update-major
src/styles/indicators.css:79: .rt-update-major:hover
src/styles/indicators.css:80: .rt-update-settings
src/styles/indicators.css:81: .rt-update-settings:hover
src/styles/indicators.css:83: :is(.rt-update-minor, .rt-update-major, .rt-update-settings) .rt-version-text
src/styles/indicators.css:88: .rt-version-bug-icon
src/styles/indicators.css:96: .rt-update-none:hover .rt-version-bug-icon
src/styles/indicators.css:101: .rt-version-alert-icon
src/styles/indicators.css:108: :is(.rt-update-minor, .rt-update-major) .rt-version-alert-icon, .rt-update-settings .rt-version-settings-icon
src/styles/indicators.css:113: :is(.rt-update-minor, .rt-update-major):hover .rt-version-alert-icon, .rt-apr-indicator:hover .rt-apr-alert-icon
src/styles/indicators.css:215: .radial-timeline-container .rt-estimate-tick-group
src/styles/indicators.css:221: .radial-timeline-container .rt-estimate-hotspot, .radial-timeline-container .rt-target-hotspot
src/styles/indicators.css:227: .radial-timeline-container .rt-estimate-tick-group:hover .estimated-date-tick, .radial-timeline-container .rt-estimate-tick-group:hover .estimated-date-dot
src/styles/indicators.css:299: .rt-apr-indicator
src/styles/indicators.css:304: .rt-apr-indicator-text
src/styles/indicators.css:310: .rt-apr-alert-icon
```

### src/styles/chronologue-base.css (25)

```
src/styles/chronologue-base.css:4: :is(.rt-chronologue-timeline-arc, .rt-chronologue-duration-ticks, .rt-backdrop-ring, .rt-backdrop-micro-ring-background, .rt-discontinuity-marker)
src/styles/chronologue-base.css:10: .rt-chronological-tick.rt-tick-hidden
src/styles/chronologue-base.css:16: :is(.rt-elapsed-time-label, .rt-discontinuity-marker)
src/styles/chronologue-base.css:22: .rt-elapsed-time-label
src/styles/chronologue-base.css:32: :is(.rt-chronologue-duration-ticks, .rt-runtime-arcs) .rt-duration-arc
src/styles/chronologue-base.css:37: .rt-chronologue-duration-ticks .rt-duration-arc-overlap
src/styles/chronologue-base.css:42: .rt-discontinuity-marker
src/styles/chronologue-base.css:53: .rt-compressed-gap-marker, .radial-timeline-svg[data-shift-mode="active"] .rt-discontinuity-marker
src/styles/chronologue-base.css:60: :is(.rt-backdrop-ring-background, .rt-backdrop-micro-ring-background)
src/styles/chronologue-base.css:66: .rt-backdrop-border
src/styles/chronologue-base.css:74: .radial-timeline-container .rt-backdrop-segment
src/styles/chronologue-base.css:83: .radial-timeline-container .rt-backdrop-segment:is(:hover, .rt-selected)
src/styles/chronologue-base.css:94: .radial-timeline-container .rt-backdrop-overlap
src/styles/chronologue-base.css:104: .radial-timeline-container .rt-backdrop-ring:hover .rt-backdrop-overlap
src/styles/chronologue-base.css:108: .rt-backdrop-label, .rt-backdrop-label textPath
src/styles/chronologue-base.css:114: .rt-backdrop-label
src/styles/chronologue-base.css:126: .rt-scene-group[data-item-type="Backdrop"] defs path
src/styles/chronologue-base.css:131: .rt-scene-group[data-item-type="Backdrop"]:hover .rt-backdrop-label
src/styles/chronologue-base.css:137: .rt-backdrop-micro-ring, .rt-backdrop-micro-tick
src/styles/chronologue-base.css:144: .rt-backdrop-micro-tick
src/styles/chronologue-base.css:148: .rt-backdrop-micro-ring
src/styles/chronologue-base.css:153: .rt-backdrop-micro-ring:is(:hover, .rt-tooltip-active)
src/styles/chronologue-base.css:158: .rt-backdrop-micro-outer
src/styles/chronologue-base.css:163: .rt-backdrop-micro-arc
src/styles/chronologue-base.css:170: .rt-backdrop-micro-outer:is(:hover, .rt-tooltip-active) .rt-backdrop-micro-arc
```

### src/styles/drag.css (15)

```
src/styles/drag.css:1: :is(.rt-drop-target-arc, .rt-drop-target-tick)
src/styles/drag.css:8: .rt-drop-target-arc
src/styles/drag.css:12: :is(.rt-drop-target-arc, .rt-drop-target-tick).ert-hidden
src/styles/drag.css:18: .rt-scene-path.rt-drop-target
src/styles/drag.css:24: .radial-timeline-svg[data-mode="narrative"] .rt-scene-group[data-draggable="true"] .rt-scene-path, .radial-timeline-svg .rt-scene-group[data-subplot-draggable="true"] .rt-scene-path
src/styles/drag.css:29: .radial-timeline-svg[data-mode="narrative"].rt-dragging-outer .rt-scene-group[data-draggable="true"] .rt-scene-path, .radial-timeline-svg.rt-dragging-subplot .rt-scene-group[data-subplot-draggable="true"] .rt-scene-path
src/styles/drag.css:35: .radial-timeline-svg[data-mode="narrative"].rt-dragging-outer .rt-void-cell[data-act]
src/styles/drag.css:40: .radial-timeline-svg.rt-dragging-subplot .rt-void-cell[data-ring]
src/styles/drag.css:44: .radial-timeline-svg[data-mode="narrative"] .rt-void-cell.rt-drop-target
src/styles/drag.css:51: .radial-timeline-svg[data-mode="narrative"] .rt-scene-group.rt-drag-source .rt-scene-path
src/styles/drag.css:57: .radial-timeline-svg.rt-dragging-subplot .rt-scene-group.rt-drag-source .rt-scene-path
src/styles/drag.css:63: .radial-timeline-svg .rt-membership-ring-outline, .ert-drag-membership-preview
src/styles/drag.css:68: .radial-timeline-svg .rt-membership-ring-outline path
src/styles/drag.css:72: .radial-timeline-svg .rt-membership-ring-halo
src/styles/drag.css:77: .radial-timeline-svg .rt-membership-ring-line
```

### src/styles/base.css (10)

```
src/styles/base.css:718: :is(.ert-recent-moves-fo, .rt-gossamer-runs-fo)
src/styles/base.css:999: .rt-measure-text
src/styles/base.css:1009: .radial-timeline-container .rt-scene-path:not(.rt-backdrop-segment), .radial-timeline-container .rt-void-cell
src/styles/base.css:1022: .radial-timeline-container .rt-void-cell
src/styles/base.css:1036: .radial-timeline-svg[data-subplot-alignment="sequence"] .rt-void-cell
src/styles/base.css:1043: .rt-global-fade .rt-scene-path:not(.rt-selected):not(.rt-backdrop-segment), .radial-timeline-container .rt-scene-path.rt-non-selected:not(.rt-backdrop-segment), .radial-timeline-container .rt-scene-path.rt-scene-is-open.rt-non-selected:not(.rt-backdrop-segment), .rt-global-fade .rt-number-square:not(.rt-selected)
src/styles/base.css:1051: .rt-global-fade .rt-number-square:not(.rt-selected), .radial-timeline-svg[data-mode="progress"] .rt-scene-title.rt-non-selected
src/styles/base.css:1057: .rt-global-fade .rt-number-text:not(.rt-selected)
src/styles/base.css:1062: .rt-scene-title
src/styles/base.css:1072: .rt-scene-title.rt-non-selected
```

### src/styles/chronologue-shift.css (7)

```
src/styles/chronologue-shift.css:3: .radial-timeline-svg[data-shift-mode="active"] .rt-backdrop-ring
src/styles/chronologue-shift.css:7: .radial-timeline-svg[data-shift-mode="active"] :is(.rt-backdrop-ring-background, .rt-backdrop-micro-ring-background)
src/styles/chronologue-shift.css:11: .radial-timeline-svg[data-shift-mode="active"] .rt-backdrop-border
src/styles/chronologue-shift.css:15: .radial-timeline-svg[data-shift-mode="active"] .rt-backdrop-label
src/styles/chronologue-shift.css:20: .radial-timeline-svg[data-shift-mode="active"] .rt-backdrop-segment
src/styles/chronologue-shift.css:27: .radial-timeline-svg:is([data-shift-mode="active"], [data-shift-mode="alien"]) .rt-scene-group[data-item-type="Backdrop"], .radial-timeline-svg:is([data-shift-mode="active"], [data-shift-mode="alien"]) .rt-scene-group[data-item-type="Backdrop"] *
src/styles/chronologue-shift.css:32: .radial-timeline-svg[data-shift-mode="active"] :is(.rt-backdrop-micro-ring, .rt-backdrop-micro-tick)
```

### src/styles/time-references.css (6)

```
src/styles/time-references.css:46: .ert-has-reference-selection :is(.rt-scene-group, .rt-number-square, .rt-number-text, .ert-scene-mark).ert-reference-other-scene
src/styles/time-references.css:47: .ert-has-reference-selection .rt-scene-group.ert-reference-source-scene .rt-scene-path
src/styles/time-references.css:50: .ert-has-reference-selection .rt-scene-group.ert-reference-destination-scene .rt-scene-path
src/styles/time-references.css:55: :is(.ert-time-reference-filtered, .ert-time-reference.rt-non-selected)
src/styles/time-references.css:56: .ert-time-reference-connector:is(.ert-time-reference-filtered, .rt-non-selected)
src/styles/time-references.css:57: :is(.ert-time-reference-filtered, .ert-time-reference.rt-non-selected) :is(.ert-time-reference-hit, .ert-time-reference-range)
```

### src/styles/chronologue-alt.css (5)

```
src/styles/chronologue-alt.css:4: .radial-timeline-svg[data-shift-mode="alien"] :is(.rt-backdrop-ring-background, .rt-backdrop-micro-ring-background)
src/styles/chronologue-alt.css:9: .radial-timeline-svg[data-shift-mode="alien"] .rt-backdrop-border
src/styles/chronologue-alt.css:13: .radial-timeline-svg[data-shift-mode="alien"] .rt-backdrop-label
src/styles/chronologue-alt.css:18: .radial-timeline-svg[data-shift-mode="alien"] .rt-backdrop-segment
src/styles/chronologue-alt.css:24: .radial-timeline-svg[data-shift-mode="alien"] :is(.rt-backdrop-micro-ring, .rt-backdrop-micro-tick)
```

### src/styles/character-lanes.css (2)

```
src/styles/character-lanes.css:56: .ert-character-lane.rt-non-selected .ert-character-lane-mark, .radial-timeline-svg[data-runtime-view="true"] .ert-character-lane-mark
src/styles/character-lanes.css:61: .ert-character-lane-name.rt-non-selected
```
