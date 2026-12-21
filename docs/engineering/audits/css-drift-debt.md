# CSS Drift Debt

Generated: 2026-12-21T17:32:46.291Z

Run `node scripts/css-drift-report.mjs` to refresh this list. It includes each source stylesheet under `src/styles` once.

## Totals

- **Total WARN hits:** 432
- `spacing-px`: 37
- `raw-hex`: 25
- `shadow-rgba`: 0
- `rt-legacy`: 370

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

## `spacing-px` (37)


### src/styles/briefing.css (14)

```
src/styles/briefing.css:71: .ert-briefing-shell { padding: 26px var(--size-4-10) var(--size-4-18) }
src/styles/briefing.css:98: .ert-briefing-modal .ert-briefing-header { margin-inline: -20px }
src/styles/briefing.css:290: .ert-briefing-hero { padding: 68px 0 28px }
src/styles/briefing.css:328: .ert-briefing-meta { margin-top: 22px }
src/styles/briefing.css:368: .ert-briefing-section { padding-top: 36px }
src/styles/briefing.css:373: .ert-briefing-section + .ert-briefing-section { margin-top: 40px }
src/styles/briefing.css:397: .ert-briefing-summary-label { margin-bottom: 12px }
src/styles/briefing.css:419: .ert-briefing-paragraph + .ert-briefing-paragraph { margin-top: 16px }
src/styles/briefing.css:521: .ert-briefing-group { margin-top: 20px }
src/styles/briefing.css:525: .ert-briefing-group + .ert-briefing-group { margin-top: 30px }
src/styles/briefing.css:559: .ert-briefing-finding-meta + .ert-briefing-paragraph { margin-top: 16px }
src/styles/briefing.css:602: .ert-briefing-source-meta { margin-top: 8px }
src/styles/briefing.css:619: .ert-briefing-note-label-row { margin-bottom: 12px }
src/styles/briefing.css:794: .ert-briefing-shell { padding: 22px var(--size-4-5) 42px }
```

### src/styles/timetable.css (6)

```
src/styles/timetable.css:1406: .ert-timetable-panels__header { padding-right: 24px }
src/styles/timetable.css:1442: .ert-timetable .ert-timetable-panels:not(.is-outline):not(.is-small) .is-scene .ert-timetable-panels__header { padding-right: 40px }
src/styles/timetable.css:1549: .ert-canvas-story-card__art + .ert-canvas-story-card__art { margin-inline-start: -8px }
src/styles/timetable.css:1579: .ert-timetable .is-outline .ert-timetable-panels__header { padding-inline-start: 40px }
src/styles/timetable.css:1587: .ert-timetable .is-outline :is(.ert-timetable-panels__synopsis, .ert-timetable-panels__preview, .ert-timetable-panels__purpose, .ert-timetable__drawer-toggle, .ert-timetable__drawer-row) { margin-inline-start: 40px }
src/styles/timetable.css:1693: .ert-panel-focus-vertical input[type="range"]::-webkit-slider-thumb, .ert-panel-focus-vertical input[type="range"]:is(:hover, :active)::-webkit-slider-thumb { margin-left: -7px }
```

### src/styles/rt-ui.css (4)

```
src/styles/rt-ui.css:2354: .ert-ui.ert-scope--settings .ert-ai-local-models-country { padding: 0 var(--ert-pad-cozy) 0 9px }
src/styles/rt-ui.css:2516: .ert-ui.ert-scope--settings .ert-ai-local-llm-model-legend { margin-top: -2px }
src/styles/rt-ui.css:7530: .ert-story-act-label__description { margin-top: 2px }
src/styles/rt-ui.css:7536: .ert-story-act-heading .markdown-rendered h1::before, .ert-story-act-heading--bold .markdown-rendered p:first-child::before { margin-right: 12px }
```

### src/styles/features/beat-system.css (3)

```
src/styles/features/beat-system.css:14: .ert-ui.ert-scope--settings .ert-mini-tabs { margin-bottom: -1px }
src/styles/features/beat-system.css:75: .ert-ui.ert-scope--settings button.ert-mini-tab:not(.ert-pillBtn):not(.ert-iconBtn):not(.ert-swatch) + button.ert-mini-tab:not(.ert-pillBtn):not(.ert-iconBtn):not(.ert-swatch) { margin-left: -1px }
src/styles/features/beat-system.css:99: .ert-ui.ert-scope--settings .ert-beat-tier-banner { padding-bottom: var(--ert-pad-sm, 6px) }
```

### src/styles/features/onboarding.css (2)

```
src/styles/features/onboarding.css:57: .ert-ui .ert-onb-topbar { padding-right: 28px }
src/styles/features/onboarding.css:519: .ert-ui .ert-onb-scene__status { padding: var(--ert-gap-xs) var(--ert-pad-cozy) var(--ert-pad-sm) calc(var(--ert-pad-cozy) + 28px) }
```

### src/styles/planet-time.css (2)

```
src/styles/planet-time.css:396: .ert-planet-time__tag { margin-left: 5px }
src/styles/planet-time.css:409: .ert-planet-time__tag.is-left { margin-left: -5px }
```

### src/styles/designer-panel.css (1)

```
src/styles/designer-panel.css:187: .ert-designer-filter-menu select { padding-inline: 26px }
```

### src/styles/inquiry.css (1)

```
src/styles/inquiry.css:3251: .ert-ui.ert-scope--settings .ert-settings-inquiry-root select.ert-settings-inquiry-classSelect { padding: 0 22px 0 var(--ert-pad-xs) }
```

### src/styles/scene-time-header.css (1)

```
src/styles/scene-time-header.css:54: .ert-scene-time__past { margin-inline-start: calc(3px - var(--size-4-2)) }
```

### src/styles/scene-time-ruler.css (1)

```
src/styles/scene-time-ruler.css:105: .ert-time-key-tick { margin-left: 6px }
```

### src/styles/timeline.css (1)

```
src/styles/timeline.css:1457: .ert-timeline-search-panel { padding: var(--size-4-2) var(--ert-gap-cozy) 9px }
```

### src/styles/writing-studio.css (1)

```
src/styles/writing-studio.css:291: .ert-studio__toc--children { margin-inline-start: 11px }
```

## `raw-hex` (25)


### src/styles/inquiry.css (11)

```
src/styles/inquiry.css:173: .ert-inquiry-debug-frame { stroke: #ff3cff }
src/styles/inquiry.css:287: .ert-inquiry-minimap[data-reuse-state="warm"] .ert-inquiry-minimap-tokencap-cached { fill: color-mix(in srgb, var(--ert-inquiry-ai-success) 96%, #f0fff4 4%) }
src/styles/inquiry.css:655: .ert-inquiry-cc-legend-bg { fill: var(--background-primary, #1e1e1e) }
src/styles/inquiry.css:971: .inq-zone-segment-path { stroke: var(--ert-inquiry-zone-stroke, #d6c3ad) }
src/styles/inquiry.css:989: .ert-inquiry-svg.is-running .inq-zone-segment-path { fill: #8a8a8a }
src/styles/inquiry.css:1305: .ert-inquiry-svg text.ert-inquiry-scene-dossier-anchor { fill: color-mix(in srgb, var(--text-normal) 84%, #f1dcc2) }
src/styles/inquiry.css:1314: .ert-inquiry-scene-dossier-divider { stroke: color-mix(in srgb, var(--text-muted) 66%, #e8c9a6) }
src/styles/inquiry.css:1322: .ert-inquiry-svg text.ert-inquiry-scene-dossier-body--secondary { fill: color-mix(in srgb, var(--text-normal) 72%, #d9b489) }
src/styles/inquiry.css:1335: .ert-inquiry-svg text.ert-inquiry-scene-dossier-footer { fill: color-mix(in srgb, var(--text-muted) 72%, #d2ae87) }
src/styles/inquiry.css:1343: .ert-inquiry-svg text.ert-inquiry-scene-dossier-source { fill: color-mix(in srgb, var(--text-muted) 56%, #bf9b72) }
src/styles/inquiry.css:1585: .ert-inquiry-finding-section.is-citation-evidence-compromised, .ert-inquiry-finding-head.is-citation-evidence-compromised, .ert-inquiry-finding-meta.is-citation-evidence-compromised { fill: var(--text-error, #e06666) }
```

### src/styles/grid.css (6)

```
src/styles/grid.css:4: .center-key-text { fill: var(--text-normal, #333333) }
src/styles/grid.css:65: .rt-gossamer-range-segment.rt-in-range { stroke: #00AA00 }
src/styles/grid.css:66: .rt-gossamer-range-segment.rt-above-range { stroke: #CC00CC }
src/styles/grid.css:67: .rt-gossamer-range-segment.rt-below-range { stroke: #AA0000 }
src/styles/grid.css:155: .rt-scene-group:is(.beats, [data-item-type="Beat"]) .rt-scene-path { fill: #f5f5f5 }
src/styles/grid.css:236: .rt-grid-arrow { color: var(--text-muted, #666666) }
```

### src/styles/pulse.css (4)

```
src/styles/pulse.css:828: .ert-pulse-progress-bar { background: linear-gradient(90deg, var(--ert-color-amber), #ff5e00) }
src/styles/pulse.css:834: .ert-pulse-progress-bar.ert-progress-complete { background: linear-gradient(90deg, #31d47b, #0fb069) }
src/styles/pulse.css:1228: .ert-error-text { color: var(--text-error, var(--color-red, #ff6b6b)) }
src/styles/pulse.css:1292: .ert-manuscript-template-warning.ert-warning-info .ert-warning-icon, .ert-success-text { color: var(--text-success, var(--color-green, #6ddccf)) }
```

### src/styles/briefing.css (2)

```
src/styles/briefing.css:352: .ert-briefing-stale-badge { color: var(--ert-briefing-stale-fg, #9a3412) }
src/styles/briefing.css:360: [data-ert-briefing-theme="dark"] .ert-briefing-stale-badge { color: #fbbf24 }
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

## `rt-legacy` (370)


### src/styles/base.css (79)

```
src/styles/base.css:3: :is(.ert-ui, .rt-welcome-view, .rt-welcome-cards, .ert-timeline-tools, .rt-tooltip, .rt-gossamer-runs, .ert-story-navigator, .ert-timetable, .ert-canvas-story-card, .ert-briefing-theme-root, .rt-drag-membership-preview, .ert-scene-details, .ert-timeline-legend, .ert-timeline-search)
src/styles/base.css:27: :is(.ert-ui, .rt-welcome-view, .ert-timeline-legend, .ert-timetable__bases-help, .rt-gossamer-runs, .ert-timetable, .ert-canvas-story-card)
src/styles/base.css:35: :is(.ert-ui, .ert-scene-details, .ert-timeline-subplot-key, .ert-timeline-session-panel, .ert-timeline-search, .ert-story-navigator, .ert-timetable, .ert-canvas-story-card, .ert-timeline-lens, .ert-time-reference-popover, .ert-studio, .ert-marker-sidebar, .ert-marker-popover, .rt-gossamer-runs, .rt-drag-membership-preview)
src/styles/base.css:41: :is(.ert-ui, .ert-timeline-session-panel, .ert-scene-details, .ert-timeline-search, .ert-timetable, .ert-timetable__bases-caption, .ert-timeline-lens, .ert-time-reference-popover, .ert-studio, .ert-marker-sidebar, .rt-drag-membership-preview)
src/styles/base.css:51: :is(.ert-ui, .ert-timeline-header, .ert-timeline-session-panel, .ert-timeline-subplot-key, .ert-timetable__bases-help, .ert-timetable, .ert-timeline-lens, .ert-marker-sidebar, .rt-gossamer-runs)
src/styles/base.css:58: .ert-scene-details.is-pinned, :is(.ert-timeline-session-panel, .ert-timeline-subplot-key__surface, .ert-story-navigator, .ert-marker-popover, .rt-drag-membership-preview)
src/styles/base.css:65: .rt-font-scale-normal, .radial-timeline-svg[data-font-scale="normal"]
src/styles/base.css:71: .rt-font-scale-large, .radial-timeline-svg[data-font-scale="large"]
src/styles/base.css:81: .rt-welcome-view
src/styles/base.css:209: .rt-welcome-bg-icon
src/styles/base.css:223: :is(.rt-welcome-bg-icon, .rt-welcome-card-bg-icon, .rt-welcome-card-icon) svg
src/styles/base.css:228: .rt-welcome-bg-icon svg
src/styles/base.css:233: :is(.rt-welcome-title, .rt-welcome-body, .rt-welcome-card-icon, .rt-welcome-card-title, .rt-welcome-card-desc, .rt-welcome-card-cta, .rt-welcome-card-secondary)
src/styles/base.css:239: .rt-welcome-title
src/styles/base.css:254: .rt-welcome-body
src/styles/base.css:264: .rt-welcome-body p
src/styles/base.css:327: :is(.ert-welcome-workflow-icon, .rt-welcome-card-icon, .rt-welcome-backup-icon)
src/styles/base.css:344: .rt-welcome-body p, .ert-welcome-workflow-text
src/styles/base.css:376: .rt-welcome-cards
src/styles/base.css:384: .rt-welcome-card
src/styles/base.css:406: .rt-welcome-card:is(:hover, :focus-visible)
src/styles/base.css:414: .rt-welcome-card-hero
src/styles/base.css:423: .rt-welcome-card-detected
src/styles/base.css:431: .rt-welcome-card::after
src/styles/base.css:445: .rt-welcome-card-bg-icon
src/styles/base.css:456: .rt-welcome-card-bg-icon svg
src/styles/base.css:460: .rt-welcome-card-icon
src/styles/base.css:465: .rt-welcome-card-icon svg
src/styles/base.css:469: .rt-welcome-card-title
src/styles/base.css:476: .rt-welcome-card-desc
src/styles/base.css:483: :is(.rt-welcome-card-secondary-row, .rt-welcome-card-edition)
src/styles/base.css:487: :is(.rt-welcome-card-edition, .rt-welcome-card-secondary)
src/styles/base.css:491: .rt-welcome-card-cta
src/styles/base.css:503: .rt-welcome-card:not(.rt-welcome-card-pending):is(:hover, :focus-visible) .rt-welcome-card-cta
src/styles/base.css:507: .rt-welcome-card-pending
src/styles/base.css:511: .rt-welcome-card-pending .rt-welcome-card-cta
src/styles/base.css:516: .rt-welcome-card-secondary
src/styles/base.css:526: .rt-welcome-card-secondary:is(:hover, :focus-visible)
src/styles/base.css:532: .rt-welcome-links-wrapper
src/styles/base.css:538: .rt-welcome-links
src/styles/base.css:551: .rt-welcome-link-row
src/styles/base.css:557: .rt-welcome-link-row::before
src/styles/base.css:561: .rt-welcome-backup-notice
src/styles/base.css:574: .rt-welcome-backup-icon
src/styles/base.css:579: .rt-welcome-backup-icon .svg-icon
src/styles/base.css:585: .rt-welcome-backup-text
src/styles/base.css:591: .rt-welcome-backup-text strong
src/styles/base.css:639: body.rt-modal-open .radial-timeline-container
src/styles/base.css:644: body.rt-modal-open .radial-timeline-container *
src/styles/base.css:649: .rt-loading-message, .rt-error-message
src/styles/base.css:662: .rt-error-message
src/styles/base.css:718: :is(.ert-recent-moves-fo, .rt-gossamer-runs-fo)
src/styles/base.css:723: :is(.ert-recent-moves, .rt-gossamer-runs)
src/styles/base.css:828: .rt-gossamer-runs
src/styles/base.css:838: :is(.rt-gossamer-runs__controls, .rt-gossamer-runs__signals)
src/styles/base.css:845: .rt-gossamer-runs .rt-gossamer-runs__button, .rt-gossamer-runs__signal, .ert-gossamer-cache-pill
src/styles/base.css:854: .rt-gossamer-runs .rt-gossamer-runs__button, .rt-gossamer-runs__signal
src/styles/base.css:864: .rt-gossamer-runs .rt-gossamer-runs__button, .ert-gossamer-cache-pill
src/styles/base.css:871: .rt-gossamer-runs .rt-gossamer-runs__button
src/styles/base.css:885: .rt-gossamer-runs .rt-gossamer-runs__button[data-state="latest"]
src/styles/base.css:906: .rt-gossamer-runs__signal
src/styles/base.css:918: .rt-gossamer-runs .rt-gossamer-runs__button:hover, .rt-gossamer-runs__signal:is(:hover, :focus)
src/styles/base.css:927: .rt-gossamer-runs__signal.is-active
src/styles/base.css:935: .rt-gossamer-runs .rt-gossamer-runs__controls .rt-gossamer-runs__signals .rt-gossamer-runs__signal[data-signal] > svg:is(.rt-gossamer-runs__signal-icon, .svg-icon)
src/styles/base.css:952: .rt-gossamer-runs__empty
src/styles/base.css:959: .rt-gossamer-runs__list
src/styles/base.css:968: .rt-gossamer-runs__divider
src/styles/base.css:975: .rt-gossamer-runs__checkbox-row
src/styles/base.css:985: .rt-gossamer-runs__checkbox-row > span
src/styles/base.css:991: .rt-gossamer-runs__checkbox-row input[type="checkbox"]
src/styles/base.css:1003: .rt-measure-text
src/styles/base.css:1013: .radial-timeline-container .rt-scene-path:not(.rt-backdrop-segment), .radial-timeline-container .rt-void-cell
src/styles/base.css:1019: .radial-timeline-container .rt-scene-path:not(.rt-backdrop-segment)
src/styles/base.css:1024: .radial-timeline-container .rt-void-cell
src/styles/base.css:1039: .radial-timeline-svg[data-subplot-alignment="sequence"] .rt-void-cell
src/styles/base.css:1046: .rt-global-fade .rt-scene-path:not(.rt-selected):not(.rt-backdrop-segment), .radial-timeline-container .rt-scene-path.rt-non-selected:not(.rt-backdrop-segment), .radial-timeline-container .rt-scene-path.rt-scene-is-open.rt-non-selected:not(.rt-backdrop-segment), .rt-global-fade .rt-number-square:not(.rt-selected)
src/styles/base.css:1053: .rt-global-fade .rt-number-square:not(.rt-selected)
src/styles/base.css:1058: .rt-global-fade .rt-number-text:not(.rt-selected)
src/styles/base.css:1063: .rt-scene-title
```

### src/styles/timeline.css (71)

```
src/styles/timeline.css:5: .radial-timeline-container :is(.rt-month-label, .rt-month-label-outer, .rt-act-label)
src/styles/timeline.css:11: .radial-timeline-container :is(.rt-month-label, .rt-month-label-outer)
src/styles/timeline.css:15: .radial-timeline-container .rt-month-label
src/styles/timeline.css:19: .radial-timeline-container .rt-month-label-outer
src/styles/timeline.css:23: .radial-timeline-svg:not([data-mode="chronologue"]) .rt-month-label-outer
src/styles/timeline.css:29: .radial-timeline-container .rt-month-label-outer.rt-date-boundary
src/styles/timeline.css:37: .radial-timeline-container .rt-month-label-outer.rt-date-away
src/styles/timeline.css:42: .radial-timeline-container .rt-month-label-outer.rt-date-first
src/styles/timeline.css:46: .radial-timeline-container .rt-month-label-outer.rt-date-last
src/styles/timeline.css:50: .radial-timeline-container .rt-chronological-tick
src/styles/timeline.css:55: .radial-timeline-container .rt-chronological-tick-major
src/styles/timeline.css:59: .radial-timeline-container .rt-chronological-tick-minor
src/styles/timeline.css:64: .radial-timeline-container .rt-chronological-tick.rt-date-first
src/styles/timeline.css:68: .radial-timeline-container .rt-chronological-tick.rt-date-last
src/styles/timeline.css:72: .radial-timeline-container .rt-act-label
src/styles/timeline.css:76: .radial-timeline-container .rt-act-label:not(.ert-timeline-act-label)
src/styles/timeline.css:96: .radial-timeline-container .radial-timeline-svg.rt-timetable-linked .rt-act-label
src/styles/timeline.css:103: .radial-timeline-container .rt-month-spoke-line
src/styles/timeline.css:110: .radial-timeline-container .rt-month-spoke-line.rt-act-boundary, .radial-timeline-container .act-border
src/styles/timeline.css:126: .radial-timeline-svg.scene-hover :is(.act-border, .rt-month-spoke-line)
src/styles/timeline.css:131: .radial-timeline-svg[data-shift-mode="active"] .act-border, .radial-timeline-svg[data-shift-mode="active"] .rt-month-spoke-line.rt-act-boundary
src/styles/timeline.css:137: .radial-timeline-svg[data-shift-mode="alien"] .act-border, .radial-timeline-svg[data-shift-mode="alien"] .rt-month-spoke-line.rt-act-boundary
src/styles/timeline.css:144: .radial-timeline-svg[data-chronologue-mode="true"] :is(.act-border, .rt-act-label), .radial-timeline-svg[data-chronologue-mode="true"] .rt-month-spoke-line.rt-act-boundary
src/styles/timeline.css:149: .rt-subplot-ring-label-text
src/styles/timeline.css:168: .rt-subplot-ring-label-text.rt-non-selected
src/styles/timeline.css:173: .radial-timeline-svg:is([data-gossamer-mode="true"], .scene-hover, .ert-scene-spotlight, [data-shift-mode="active"], [data-shift-mode="alien"], [data-runtime-view="true"]) .rt-subplot-ring-label-text
src/styles/timeline.css:184: .rt-mode-selector-grid
src/styles/timeline.css:188: .rt-mode-option
src/styles/timeline.css:192: .rt-mode-option .rt-document-bg
src/styles/timeline.css:201: .rt-mode-option:hover .rt-document-bg
src/styles/timeline.css:205: .rt-mode-option:hover .rt-mode-acronym-text
src/styles/timeline.css:209: .rt-mode-option .rt-mode-acronym-text
src/styles/timeline.css:224: .rt-mode-option .rt-active.rt-mode-acronym-text
src/styles/timeline.css:231: .rt-mode-option .rt-mode-number-label
src/styles/timeline.css:241: .rt-mode-option .rt-active
src/styles/timeline.css:247: .rt-mode-option .rt-active.rt-mode-number-label
src/styles/timeline.css:254: .rt-mode-title-text
src/styles/timeline.css:272: .rt-shift-mode-button
src/styles/timeline.css:277: .rt-shift-mode-button .rt-shift-button-bg
src/styles/timeline.css:284: .rt-shift-mode-button .rt-shift-button-text
src/styles/timeline.css:297: .rt-shift-mode-button:hover .rt-shift-button-bg, .rt-shift-mode-active:not(.rt-alt-button) .rt-shift-button-bg
src/styles/timeline.css:302: .rt-shift-mode-button:hover .rt-shift-button-text, .rt-shift-mode-active:not(.rt-alt-button) .rt-shift-button-text
src/styles/timeline.css:308: .rt-alt-button:hover .rt-shift-button-bg
src/styles/timeline.css:312: .rt-alt-button:is(:hover, :active, .rt-shift-mode-active) .rt-shift-button-text
src/styles/timeline.css:316: .rt-alt-button:is(:active, .rt-shift-mode-active) .rt-shift-button-bg
src/styles/timeline.css:320: .rt-shift-mode-active .rt-shift-button-text
src/styles/timeline.css:345: .radial-timeline-svg:is([data-shift-mode="active"], [data-shift-mode="alien"], [data-runtime-view="true"]) .rt-scene-group[data-item-type="Scene"]:is(:hover, .rt-shift-hover, .rt-shift-locked)
src/styles/timeline.css:350: .radial-timeline-svg:is([data-shift-mode="active"], [data-shift-mode="alien"], [data-runtime-view="true"]) .rt-scene-group[data-item-type="Scene"]:is(:hover, .rt-shift-hover) .rt-scene-path, .radial-timeline-svg:is([data-shift-mode="active"], [data-shift-mode="alien"], [data-runtime-view="true"]) .rt-scene-group[data-item-type="Scene"] .rt-scene-path.rt-shift-locked
src/styles/timeline.css:358: .radial-timeline-svg[data-shift-mode="active"] .rt-scene-group[data-item-type="Scene"], .radial-timeline-svg[data-shift-mode="active"] :is(.rt-scene-title-use, .rt-void-cell)
src/styles/timeline.css:363: .radial-timeline-svg[data-shift-mode="active"] .rt-scene-group[data-item-type="Scene"] .rt-scene-path, .radial-timeline-svg[data-shift-mode="active"] .rt-void-cell
src/styles/timeline.css:369: .radial-timeline-svg[data-shift-mode="active"] .rt-number-square, .radial-timeline-svg[data-shift-mode="active"] .rt-number-square:is(.rt-scene-is-open, .rt-has-edits):not(.rt-shift-active)
src/styles/timeline.css:375: .radial-timeline-svg[data-shift-mode="active"] .rt-number-text, .radial-timeline-svg[data-shift-mode="active"] .rt-number-text:is(.rt-scene-is-open, .rt-has-edits, .rt-grade-A, .rt-grade-B, .rt-grade-C):not(.rt-shift-active)
src/styles/timeline.css:382: .radial-timeline-svg[data-shift-mode="active"] .rt-scene-title-use.rt-shift-active
src/styles/timeline.css:387: .radial-timeline-svg[data-shift-mode="active"] .rt-number-square.rt-shift-active
src/styles/timeline.css:391: .radial-timeline-svg[data-shift-mode="active"] .rt-number-text.rt-shift-active, .radial-timeline-container .radial-timeline-svg[data-shift-mode="active"] .rt-number-text.rt-shift-active
src/styles/timeline.css:398: .rt-shift-selected
src/styles/timeline.css:404: :is(.rt-elapsed-endpoint-marker, .rt-elapsed-arc-path)
src/styles/timeline.css:410: .rt-elapsed-endpoint-marker
src/styles/timeline.css:419: .radial-timeline-svg[data-shift-mode="alien"] .rt-scene-group[data-item-type="Scene"] .rt-scene-path, .radial-timeline-svg[data-shift-mode="alien"] .rt-void-cell
src/styles/timeline.css:427: .radial-timeline-svg[data-shift-mode="alien"] .rt-number-square, .radial-timeline-svg[data-shift-mode="alien"] .rt-number-square:is(.rt-scene-is-open, .rt-has-edits):not(.rt-shift-active), .radial-timeline-svg[data-shift-mode="alien"].scene-hover .rt-number-square
src/styles/timeline.css:435: .radial-timeline-svg:is([data-shift-mode="alien"], [data-runtime-view="true"]) .rt-number-text, .radial-timeline-svg[data-runtime-view="true"] .rt-number-text:is(.rt-scene-is-open, .rt-has-edits, .rt-grade-A, .rt-grade-B, .rt-grade-C), .radial-timeline-svg[data-shift-mode="alien"] .rt-number-text:is(.rt-scene-is-open, .rt-has-edits, .rt-grade-A, .rt-grade-B, .rt-grade-C):not(.rt-shift-active), .radial-timeline-svg:is([data-shift-mode="alien"], [data-runtime-view="true"]).scene-hover .rt-number-text
src/styles/timeline.css:445: .radial-timeline-svg:is([data-shift-mode="alien"], [data-runtime-view="true"]) :is(.rt-month-spoke-line, .rt-chronological-tick)
src/styles/timeline.css:449: .radial-timeline-svg:is([data-shift-mode="alien"], [data-runtime-view="true"]) .rt-month-label, .radial-timeline-svg[data-shift-mode="alien"] .rt-act-label
src/styles/timeline.css:454: .radial-timeline-svg:is([data-shift-mode="alien"], [data-runtime-view="true"]) .rt-month-label-outer:not(.rt-date-boundary)
src/styles/timeline.css:460: .radial-timeline-svg[data-shift-mode="alien"] .rt-month-label-outer:not(.rt-date-boundary)
src/styles/timeline.css:465: .radial-timeline-svg[data-shift-mode="alien"] .rt-number-square.rt-shift-active
src/styles/timeline.css:471: .radial-timeline-svg[data-shift-mode="alien"] .rt-number-text.rt-shift-active
src/styles/timeline.css:483: .radial-timeline-svg[data-runtime-view="true"] .act-border, .radial-timeline-svg[data-runtime-view="true"] .rt-month-spoke-line.rt-act-boundary
src/styles/timeline.css:490: .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Scene"] .rt-scene-path, .radial-timeline-svg[data-runtime-view="true"] .rt-void-cell
src/styles/timeline.css:498: .radial-timeline-svg[data-runtime-view="true"] .rt-number-square, .radial-timeline-svg[data-runtime-view="true"] .rt-number-square:is(.rt-scene-is-open, .rt-has-edits), .radial-timeline-svg[data-runtime-view="true"].scene-hover .rt-number-square
src/styles/timeline.css:506: .radial-timeline-svg[data-runtime-view="true"] .rt-month-label-outer:not(.rt-date-boundary)
```

### src/styles/scenes.css (49)

```
src/styles/scenes.css:1: .radial-timeline-container .rt-storybeat-title
src/styles/scenes.css:13: .radial-timeline-svg:is(.scene-hover, .ert-scene-spotlight) .rt-storybeat-title
src/styles/scenes.css:17: .radial-timeline-svg.ert-scene-spotlight .rt-storybeat-title.rt-selected, .radial-timeline-container .rt-storybeat-title:hover, .radial-timeline-container .rt-scene-group.beats:hover .rt-storybeat-title, .rt-scene-group.rt-gossamer-hover .rt-storybeat-title, .radial-timeline-svg[data-gossamer-mode="true"] .rt-scene-group:is(.beats, [data-item-type="Beat"]):hover .rt-storybeat-title
src/styles/scenes.css:53: .rt-number-square, .rt-number-text, .rt-query-mark, .rt-subplot-dominance-flags, .rt-subplot-dominance-flag
src/styles/scenes.css:58: .rt-number-square
src/styles/scenes.css:71: .rt-drag-reorder-indicator
src/styles/scenes.css:77: .rt-drag-reorder-indicator.rt-visible
src/styles/scenes.css:81: .rt-drag-reorder-indicator path, .rt-drag-reorder-indicator line
src/styles/scenes.css:93: .radial-timeline-svg:is(.rt-dragging-outer, [data-shift-mode]) .rt-drag-reorder-indicator
src/styles/scenes.css:98: .rt-number-text
src/styles/scenes.css:104: .rt-number-text.rt-scene-is-open.rt-non-selected, .rt-number-text.rt-missing-when
src/styles/scenes.css:112: :is(.rt-number-square, .rt-number-text).rt-grade-A
src/styles/scenes.css:116: :is(.rt-number-square, .rt-number-text).rt-grade-B
src/styles/scenes.css:120: :is(.rt-number-square, .rt-number-text).rt-grade-C
src/styles/scenes.css:125: .rt-number-text:is(.rt-grade-A, .rt-grade-B, .rt-grade-C):where(:not(.rt-scene-is-open, .rt-search-result, .rt-has-edits, .rt-missing-when, .rt-non-selected))
src/styles/scenes.css:129: .rt-number-square:is(.rt-grade-A, .rt-grade-B, .rt-grade-C):where(:not(.rt-scene-is-open, .rt-search-result, .rt-has-edits, .rt-missing-when, .rt-non-selected, .rt-selected))
src/styles/scenes.css:134: .rt-number-square.rt-missing-when
src/styles/scenes.css:140: .rt-number-square.rt-selected, .rt-number-square.rt-scene-is-open.rt-selected
src/styles/scenes.css:147: .rt-number-square.rt-non-selected, .rt-number-square.rt-scene-is-open.rt-non-selected
src/styles/scenes.css:154: .rt-number-text.rt-scene-is-open
src/styles/scenes.css:158: .rt-number-text.rt-selected, .rt-number-text.rt-scene-is-open.rt-selected
src/styles/scenes.css:163: .rt-number-text.rt-non-selected, .rt-number-text.rt-scene-is-open, .rt-number-text.rt-scene-is-open.rt-selected, .rt-number-text.rt-scene-is-open.rt-search-result.rt-non-selected, .rt-number-text.rt-non-selected:is(.rt-search-result, .rt-grade-A, .rt-grade-B, .rt-grade-C)
src/styles/scenes.css:171: .rt-number-text.rt-scene-is-open.rt-search-result
src/styles/scenes.css:175: .rt-number-square.rt-has-edits
src/styles/scenes.css:179: .rt-number-square.rt-search-result, .rt-number-square.rt-search-result.rt-selected, .rt-number-square.rt-has-edits.rt-search-result
src/styles/scenes.css:185: .rt-number-square.rt-search-result.rt-selected
src/styles/scenes.css:190: .rt-number-square.rt-scene-is-open, .rt-number-square.rt-scene-is-open.rt-selected, .rt-number-square.rt-has-edits.rt-scene-is-open
src/styles/scenes.css:196: .rt-number-square:is(.rt-has-edits, .rt-search-result).rt-non-selected, .rt-number-square:is(.rt-has-edits, .rt-search-result).rt-scene-is-open.rt-non-selected
src/styles/scenes.css:211: .rt-subplot-dominance-flag path
src/styles/scenes.css:218: .rt-subplot-dominance-flag.is-shown path
src/styles/scenes.css:223: .radial-timeline-svg:is([data-mode="progress"], [data-gossamer-mode="true"], [data-shift-mode="active"], [data-shift-mode="alien"], [data-runtime-view="true"], .scene-hover) .rt-subplot-dominance-flag
src/styles/scenes.css:267: .radial-timeline-svg[data-mode="chronologue"][data-shift-mode] .rt-query-mark
src/styles/scenes.css:271: .rt-query-icon
src/styles/scenes.css:276: .rt-query-icon > path:first-child, .rt-query-dot
src/styles/scenes.css:280: .rt-query-dot
src/styles/scenes.css:1019: .radial-timeline-container[data-ert-preview="pinned"] .rt-scene-group:hover .rt-scene-title, .radial-timeline-container[data-ert-preview="pinned"] :is([data-mode=narrative], [data-mode=progress]) .rt-scene-title.rt-selected, .radial-timeline-container[data-ert-preview="pinned"] [data-mode=chronologue] .rt-scene-title-use.rt-selected
src/styles/scenes.css:1053: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-scene-path.rt-non-selected:not(.rt-backdrop-segment), .radial-timeline-svg.scene-hover .rt-void-cell, .radial-timeline-svg.scene-hover.rt-global-fade .rt-scene-path:not(.rt-selected):not(.rt-backdrop-segment), .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-backdrop-segment:not(:hover)
src/styles/scenes.css:1060: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-backdrop-ring-background
src/styles/scenes.css:1063: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-backdrop-overlap
src/styles/scenes.css:1066: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-backdrop-border
src/styles/scenes.css:1069: .radial-timeline-svg.scene-hover .rt-scene-title.rt-non-selected, .radial-timeline-svg.scene-hover .rt-number-text.rt-non-selected, .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-scene-group[data-item-type="Backdrop"]:not(:hover) .rt-backdrop-label
src/styles/scenes.css:1077: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-scene-title-use.rt-non-selected
src/styles/scenes.css:1085: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-scene-group[data-item-type="Backdrop"]:hover .rt-backdrop-label
src/styles/scenes.css:1088: .radial-timeline-svg:not([data-shift-mode="active"]):not([data-shift-mode="alien"]) .rt-number-square.rt-search-result:not(.rt-non-selected)
src/styles/scenes.css:1100: .radial-timeline-svg[data-search-active="true"]:not([data-shift-mode="active"], [data-shift-mode="alien"]) .rt-number-text.rt-search-result:not(.rt-non-selected)
src/styles/scenes.css:1104: .radial-timeline-svg[data-search-active="true"]:not([data-shift-mode="active"], [data-shift-mode="alien"]) .rt-number-square.rt-search-result:not(.rt-non-selected)
src/styles/scenes.css:1107: .radial-timeline-svg[data-search-active="true"]:not([data-shift-mode="active"], [data-shift-mode="alien"], .rt-dragging-outer, .rt-dragging-subplot) .rt-number-square.rt-search-result:not(.rt-non-selected, .rt-selected)
src/styles/scenes.css:1111: .radial-timeline-svg[data-search-active="true"]:not([data-shift-mode="active"], [data-shift-mode="alien"], .scene-hover, .rt-dragging-outer, .rt-dragging-subplot, .ert-has-reference-selection, [data-timetable-overlay]) :is(.rt-number-square, .rt-number-text):not(.rt-search-result)
src/styles/scenes.css:1115: .radial-timeline-svg.scene-hover .rt-number-square.rt-non-selected
```

### src/styles/grid.css (38)

```
src/styles/grid.css:11: .rt-gossamer-layer
src/styles/grid.css:15: :is(.rt-gossamer-line, .rt-gossamer-spoke, .rt-gossamer-beat-outline)
src/styles/grid.css:19: :is(.rt-gossamer-line, .rt-gossamer-beat-outline)
src/styles/grid.css:23: .rt-gossamer-line
src/styles/grid.css:27: .rt-gossamer-line.rt-gossamer-overlay
src/styles/grid.css:32: .rt-gossamer-band
src/styles/grid.css:36: :is(.rt-gossamer-spoke, .rt-gossamer-beat-outline, .rt-gossamer-ideal-range, .rt-gossamer-range-segment, .rt-gossamer-range-value)
src/styles/grid.css:40: .rt-gossamer-spoke
src/styles/grid.css:45: .rt-gossamer-beat-outline, .rt-gossamer-spoke.rt-gossamer-spoke-hover
src/styles/grid.css:50: .rt-gossamer-spoke.rt-gossamer-spoke-hover
src/styles/grid.css:54: .rt-gossamer-dot-historical.rt-hover, .rt-gossamer-beat-outline.rt-hover
src/styles/grid.css:60: :is(.rt-gossamer-ideal-range, .rt-gossamer-range-segment)
src/styles/grid.css:64: .rt-gossamer-range-segment
src/styles/grid.css:65: .rt-gossamer-range-segment.rt-in-range
src/styles/grid.css:66: .rt-gossamer-range-segment.rt-above-range
src/styles/grid.css:67: .rt-gossamer-range-segment.rt-below-range
src/styles/grid.css:70: :is(.rt-gossamer-score-text, .rt-gossamer-range-value)
src/styles/grid.css:78: .rt-gossamer-range-value
src/styles/grid.css:85: .rt-gossamer-range-value.ert-hidden
src/styles/grid.css:89: .rt-gossamer-score-text
src/styles/grid.css:97: .rt-gossamer-score-text:is(:hover, .rt-hover)
src/styles/grid.css:101: .rt-gossamer-score-text.rt-gossamer-missing-data
src/styles/grid.css:106: .radial-timeline-svg.gossamer-hover :is(.rt-gossamer-line, .rt-gossamer-band), .radial-timeline-svg.gossamer-hover .rt-gossamer-spoke:not(.rt-gossamer-spoke-hover), .radial-timeline-svg.gossamer-hover :is(.rt-gossamer-beat-outline, .rt-gossamer-range-segment, .rt-gossamer-ideal-range, .rt-gossamer-dot-historical, .rt-gossamer-score-text):not(.rt-hover), .radial-timeline-svg.gossamer-hover .rt-gossamer-range-value:not(.ert-hidden)
src/styles/grid.css:124: .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-scene-group:not([data-item-type="Beat"]), .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-void-cell, .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-number-squares, .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-act-label, .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .act-border, .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .subplot-labels-fixed, .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-subplot-dominance-flags, .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-month-spoke-line:not(.rt-inner-calendar-spoke)
src/styles/grid.css:134: .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-number-squares .rt-number-square
src/styles/grid.css:137: .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-scene-group[data-item-type="Beat"]:not(.rt-gossamer-hover)
src/styles/grid.css:143: .theme-light .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-scene-group.rt-gossamer-hover .rt-storybeat-title
src/styles/grid.css:146: .theme-light .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-gossamer-beat-outline.rt-hover
src/styles/grid.css:149: .theme-light .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-gossamer-spoke.rt-gossamer-spoke-hover
src/styles/grid.css:154: .rt-scene-group:is(.beats, [data-item-type="Beat"]) .rt-scene-path
src/styles/grid.css:158: .radial-timeline-svg[data-gossamer-mode="true"] .rt-scene-group:is(.beats, [data-item-type="Beat"]) .rt-scene-path
src/styles/grid.css:164: .radial-timeline-svg[data-gossamer-mode="true"] .rt-scene-group:is(.beats, [data-item-type="Beat"]) .rt-scene-path:hover, .radial-timeline-svg[data-gossamer-mode="true"] .rt-scene-group.rt-gossamer-hover .rt-scene-path
src/styles/grid.css:173: .radial-timeline-svg[data-gossamer-mode="true"] .rt-scene-group:not(.beats):not([data-item-type="Beat"]) .rt-scene-path
src/styles/grid.css:235: .rt-grid-arrow
src/styles/grid.css:240: .rt-grid-arrow-complete[data-stage="zero"]
src/styles/grid.css:244: .rt-grid-arrow-complete[data-stage="author"]
src/styles/grid.css:248: .rt-grid-arrow-complete[data-stage="house"]
src/styles/grid.css:252: .rt-grid-arrow-complete[data-stage="press"]
```

### src/styles/runtime-view.css (30)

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
src/styles/runtime-view.css:74: .rt-runtime-display .rt-runtime-total
src/styles/runtime-view.css:78: .rt-runtime-missing:hover .rt-runtime-total
src/styles/runtime-view.css:83: .rt-runtime-arcs .rt-duration-arc
src/styles/runtime-view.css:88: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-duration-arc
src/styles/runtime-view.css:93: :is(.rt-chronologue-duration-ticks, .rt-runtime-arcs) .rt-duration-arc-unparseable, .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-duration-arc-unparseable
src/styles/runtime-view.css:98: .radial-timeline-svg[data-runtime-view="true"] .rt-elapsed-arc-path
src/styles/runtime-view.css:102: .radial-timeline-svg[data-runtime-view="true"] .rt-elapsed-endpoint-marker, .radial-timeline-container .radial-timeline-svg .rt-runtime-tick-mark
src/styles/runtime-view.css:108: .radial-timeline-svg[data-runtime-view="true"] .rt-elapsed-time-label
src/styles/runtime-view.css:112: .rt-runtime-missing:hover .rt-runtime-total, .radial-timeline-svg[data-runtime-view="true"] .rt-elapsed-time-label, .rt-runtime-tick-label
src/styles/runtime-view.css:119: :is(.rt-runtime-tick-label, .rt-runtime-outer-label)
src/styles/runtime-view.css:126: .rt-runtime-tick-label
src/styles/runtime-view.css:132: .rt-runtime-outer-label
src/styles/runtime-view.css:138: :is(.rt-runtime-outer-label-first, .rt-runtime-outer-label-last)
src/styles/runtime-view.css:142: .rt-runtime-outer-label-first
src/styles/runtime-view.css:146: .rt-runtime-outer-label-last
src/styles/runtime-view.css:152: .radial-timeline-svg[data-runtime-view="true"] .rt-act-label
src/styles/runtime-view.css:158: .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Beat"], .radial-timeline-svg[data-runtime-view="true"] .rt-storybeat-title
```

### src/styles/indicators.css (28)

```
src/styles/indicators.css:26: .rt-apr-indicator, .rt-version-indicator, .radial-timeline-container .rt-target-tick-group
src/styles/indicators.css:33: .rt-apr-indicator:hover, .rt-version-indicator:hover, .radial-timeline-container .rt-target-tick-group:hover
src/styles/indicators.css:39: .rt-version-hitarea
src/styles/indicators.css:43: :is(.rt-version-text, .rt-apr-indicator-text)
src/styles/indicators.css:53: .rt-version-text.rt-version-number, .rt-version-indicator:hover .rt-version-text.rt-version-action
src/styles/indicators.css:58: .rt-version-indicator:hover .rt-version-text.rt-version-number, .rt-version-text.rt-version-action
src/styles/indicators.css:64: .rt-update-none .rt-version-text
src/styles/indicators.css:68: .rt-update-none:hover .rt-version-text
src/styles/indicators.css:73: .rt-update-minor
src/styles/indicators.css:74: .rt-update-minor:hover
src/styles/indicators.css:75: .rt-update-major
src/styles/indicators.css:76: .rt-update-major:hover
src/styles/indicators.css:77: .rt-update-settings
src/styles/indicators.css:78: .rt-update-settings:hover
src/styles/indicators.css:80: :is(.rt-update-minor, .rt-update-major, .rt-update-settings) .rt-version-text
src/styles/indicators.css:85: .rt-version-bug-icon
src/styles/indicators.css:94: .rt-update-none:hover .rt-version-bug-icon
src/styles/indicators.css:100: .rt-version-alert-icon
src/styles/indicators.css:108: :is(.rt-update-minor, .rt-update-major) .rt-version-alert-icon
src/styles/indicators.css:112: :is(.rt-update-minor, .rt-update-major):hover .rt-version-alert-icon, .rt-apr-indicator:hover .rt-apr-alert-icon
src/styles/indicators.css:117: .rt-update-settings .rt-version-settings-icon
src/styles/indicators.css:122: .rt-update-settings:hover .rt-version-settings-icon
src/styles/indicators.css:223: .radial-timeline-container .rt-estimate-tick-group
src/styles/indicators.css:229: .radial-timeline-container .rt-estimate-hotspot, .radial-timeline-container .rt-target-hotspot
src/styles/indicators.css:235: .radial-timeline-container .rt-estimate-tick-group:hover .estimated-date-tick, .radial-timeline-container .rt-estimate-tick-group:hover .estimated-date-dot
src/styles/indicators.css:307: .rt-apr-indicator
src/styles/indicators.css:312: .rt-apr-indicator-text
src/styles/indicators.css:318: .rt-apr-alert-icon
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
src/styles/chronologue-base.css:145: .rt-backdrop-micro-tick
src/styles/chronologue-base.css:149: .rt-backdrop-micro-ring
src/styles/chronologue-base.css:154: .rt-backdrop-micro-ring:is(:hover, .rt-tooltip-active)
src/styles/chronologue-base.css:159: .rt-backdrop-micro-outer
src/styles/chronologue-base.css:164: .rt-backdrop-micro-arc
src/styles/chronologue-base.css:171: .rt-backdrop-micro-outer:is(:hover, .rt-tooltip-active) .rt-backdrop-micro-arc
```

### src/styles/drag.css (18)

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
src/styles/drag.css:63: .radial-timeline-svg .rt-membership-ring-outline, .rt-drag-membership-preview
src/styles/drag.css:68: .radial-timeline-svg .rt-membership-ring-outline path
src/styles/drag.css:72: .radial-timeline-svg .rt-membership-ring-halo
src/styles/drag.css:77: .radial-timeline-svg .rt-membership-ring-line
src/styles/drag.css:83: .rt-drag-membership-preview
src/styles/drag.css:96: .rt-drag-membership-preview-action
src/styles/drag.css:101: .rt-drag-membership-preview-detail
```

### src/styles/pulse.css (11)

```
src/styles/pulse.css:1318: .rt-tooltip
src/styles/pulse.css:1349: .rt-tooltip.rt-visible
src/styles/pulse.css:1354: .rt-tooltip.rt-tooltip--card
src/styles/pulse.css:1361: .rt-tooltip__name
src/styles/pulse.css:1366: .rt-tooltip.rt-tooltip-tone-empty
src/styles/pulse.css:1371: .rt-tooltip::after
src/styles/pulse.css:1381: .rt-tooltip.rt-placement-bottom::after
src/styles/pulse.css:1386: .rt-tooltip.rt-placement-top::after
src/styles/pulse.css:1391: .rt-tooltip:is(.rt-placement-right, .rt-placement-left)::after
src/styles/pulse.css:1397: .rt-tooltip.rt-placement-right::after
src/styles/pulse.css:1402: .rt-tooltip.rt-placement-left::after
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
src/styles/time-references.css:46: .ert-has-reference-selection :is(.rt-scene-group, .rt-number-square, .rt-number-text).ert-reference-other-scene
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

### src/styles/inquiry.css (1)

```
src/styles/inquiry.css:1700: body.rt-modal-open .ert-inquiry-root, body.rt-modal-open .ert-inquiry-svg
```
