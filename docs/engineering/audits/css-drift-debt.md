# CSS Drift Debt

Generated: 2026-12-17T04:08:30.635Z

Run `node scripts/css-drift-report.mjs` to refresh this list. It includes each source stylesheet under `src/styles` once.

## Totals

- **Total WARN hits:** 547
- `spacing-px`: 41
- `raw-hex`: 58
- `shadow-rgba`: 0
- `rt-legacy`: 448

## How to work a rule

1. Open the section below for the rule.
2. Fix one file's hits at a time (files are grouped together in line order).
3. Rebuild and re-run `npm run css-drift -- --maintenance` to confirm the count dropped.
4. When a batch is done, run `npm run css-drift -- --maintenance --update-baseline`.

### Fix hints per rule

- `spacing-px` — use the spacing tokens in `src/styles/rt-ui.css` inside `.ert-ui`. Check compact density separately. For controls outside that scope, use Obsidian’s `--size-*` scale when it matches.
- `raw-hex` — use matching theme or plugin colors. Check SVG paint, print colors and fallbacks before changing them.
- `shadow-rgba` — replace raw `rgba(...)` in `box-shadow` with `color-mix(in srgb, var(--...) N%, transparent)` or an ERT shadow token.
- `rt-legacy` includes supported SVG renderer names. Check `css-namespace-policy.md` before changing them.

## `spacing-px` (41)


### src/styles/timetable.css (13)

```
src/styles/timetable.css:376: gap: 1px
src/styles/timetable.css:1492: gap: 7px
src/styles/timetable.css:1559: padding: 5px
src/styles/timetable.css:1583: padding: 3px
src/styles/timetable.css:1587: padding: 1px 5px
src/styles/timetable.css:1674: padding: var(--size-4-4) 18px
src/styles/timetable.css:1683: gap: 7px
src/styles/timetable.css:1684: gap: 5px
src/styles/timetable.css:1687: padding: 3px
src/styles/timetable.css:1749: padding: var(--size-4-3) 14px
src/styles/timetable.css:1769: gap: 5px
src/styles/timetable.css:1884: padding: 3px
src/styles/timetable.css:1920: gap: 7px
```

### src/styles/base.css (6)

```
src/styles/base.css:315: gap: 10px
src/styles/base.css:325: gap: 7px
src/styles/base.css:326: padding: 14px
src/styles/base.css:455: padding: 7px 10px
src/styles/base.css:795: gap: 10px
src/styles/base.css:838: padding: var(--size-2-3) 14px
```

### src/styles/rt-ui.css (6)

```
src/styles/rt-ui.css:2291: padding: 0 var(--ert-pad-cozy) 0 9px
src/styles/rt-ui.css:4701: gap: 3px
src/styles/rt-ui.css:4727: padding: 0 5px
src/styles/rt-ui.css:8078: gap: 10px
src/styles/rt-ui.css:8078: padding: var(--size-4-2) 10px
src/styles/rt-ui.css:8276: padding: var(--ert-gap-3xs) 7px
```

### src/styles/briefing.css (4)

```
src/styles/briefing.css:74: padding: 26px
src/styles/briefing.css:293: padding: 68px 0 28px
src/styles/briefing.css:348: padding: 1px
src/styles/briefing.css:813: padding: 22px var(--size-4-5) 42px
```

### src/styles/timeline.css (4)

```
src/styles/timeline.css:1815: padding: var(--size-4-2) 10px 9px
src/styles/timeline.css:1866: gap: 1px 7px
src/styles/timeline.css:2272: gap: 1px
src/styles/timeline.css:2338: padding: 1px
```

### src/styles/scenes.css (3)

```
src/styles/scenes.css:670: gap: 3px
src/styles/scenes.css:675: padding: 3px
src/styles/scenes.css:699: gap: 7px
```

### src/styles/inquiry.css (2)

```
src/styles/inquiry.css:2287: padding: 3px
src/styles/inquiry.css:3368: padding: 0 22px
```

### src/styles/drag.css (1)

```
src/styles/drag.css:83: padding: var(--size-2-3) 10px
```

### src/styles/features/onboarding.css (1)

```
src/styles/features/onboarding.css:519: padding: var(--ert-gap-xs) var(--ert-pad-cozy) var(--ert-pad-sm) calc(var(--ert-pad-cozy) + 28px
```

### src/styles/features/templates.css (1)

```
src/styles/features/templates.css:425: padding: 0 var(--ert-gap-xs) 0 7px
```

## `raw-hex` (58)


### src/styles/inquiry.css (19)

```
src/styles/inquiry.css:169: stroke: #ff3cff;
src/styles/inquiry.css:176: stroke: #3cf0ff;
src/styles/inquiry.css:182: fill: #3cf0ff;
src/styles/inquiry.css:278: fill: color-mix(in srgb, var(--ert-inquiry-ai-success) 92%, #dfffe7 8%);
src/styles/inquiry.css:289: fill: color-mix(in srgb, var(--ert-inquiry-ai-success) 96%, #f0fff4 4%);
src/styles/inquiry.css:315: fill: color-mix(in srgb, var(--ert-inquiry-ai-success) 96%, #eaffef 4%);
src/styles/inquiry.css:669: fill: var(--background-primary, #1e1e1e);
src/styles/inquiry.css:1000: stroke: var(--ert-inquiry-zone-stroke, #d6c3ad);
src/styles/inquiry.css:1022: fill: #8a8a8a;
src/styles/inquiry.css:1333: fill: color-mix(in srgb, var(--text-muted) 72%, #f2dec6);
src/styles/inquiry.css:1342: fill: color-mix(in srgb, var(--text-normal) 90%, #f6dbc0);
src/styles/inquiry.css:1351: fill: color-mix(in srgb, var(--text-normal) 84%, #f1dcc2);
src/styles/inquiry.css:1358: fill: color-mix(in srgb, var(--text-normal) 90%, #efd9bd);
src/styles/inquiry.css:1362: stroke: color-mix(in srgb, var(--text-muted) 66%, #e8c9a6);
src/styles/inquiry.css:1372: fill: color-mix(in srgb, var(--text-normal) 72%, #d9b489);
src/styles/inquiry.css:1382: fill: color-mix(in srgb, var(--text-muted) 72%, #d2ae87);
src/styles/inquiry.css:1392: fill: color-mix(in srgb, var(--text-muted) 56%, #bf9b72);
src/styles/inquiry.css:1640: fill: var(--text-error, #e06666);
src/styles/inquiry.css:1694: fill: color-mix(in srgb, var(--ert-inquiry-ai-success) 92%, #dfffe7 8%);
```

### src/styles/pulse.css (14)

```
src/styles/pulse.css:177: color: var(--text-success, var(--color-green, #22c55e));
src/styles/pulse.css:181: color: var(--text-warning, var(--color-orange, #f5a97a));
src/styles/pulse.css:685: background: #111;
src/styles/pulse.css:703: color: var(--text-warning, var(--color-orange, #f5a97a));
src/styles/pulse.css:1012: background: linear-gradient(90deg, var(--_progress-glow), #ff5e00);
src/styles/pulse.css:1020: background: linear-gradient(90deg, var(--_progress-glow), #0fb069);
src/styles/pulse.css:1026: background: linear-gradient(90deg, #ff5f6d, var(--_progress-glow));
src/styles/pulse.css:1359: color: var(--text-success, var(--color-green, #6ddccf));
src/styles/pulse.css:1459: color: var(--text-warning, var(--color-orange, #f5a97a));
src/styles/pulse.css:1464: color: var(--text-error, var(--color-red, #ff5757));
src/styles/pulse.css:1499: color: var(--text-warning, var(--color-orange, #f5a97a));
src/styles/pulse.css:1503: color: var(--text-error, var(--color-red, #ff6b6b));
src/styles/pulse.css:1583: color: var(--text-success, var(--color-green, #6ddccf));
src/styles/pulse.css:2274: box-shadow: 0 3px 10px #0002;
```

### src/styles/grid.css (8)

```
src/styles/grid.css:4: fill: var(--text-normal, #333333);
src/styles/grid.css:41: fill: #ff6666;
src/styles/grid.css:139: stroke: #00AA00;
src/styles/grid.css:145: stroke: #CC00CC;
src/styles/grid.css:151: stroke: #AA0000;
src/styles/grid.css:163: stroke: #808080;
src/styles/grid.css:255: fill: #f5f5f5;
src/styles/grid.css:349: color: var(--text-muted, #666666);
```

### src/styles/indicators.css (7)

```
src/styles/indicators.css:252: stroke: #ff0000;
src/styles/indicators.css:257: fill: #ff0000;
src/styles/indicators.css:272: stroke: var(--rt-publishStageColors-House, #6FB971);
src/styles/indicators.css:273: fill: var(--rt-publishStageColors-House, #6FB971);
src/styles/indicators.css:277: stroke: var(--rt-publishStageColors-Press, #E5A84B);
src/styles/indicators.css:278: fill: var(--rt-publishStageColors-Press, #E5A84B);
src/styles/indicators.css:305: stroke: #00cc00;
```

### src/styles/briefing.css (5)

```
src/styles/briefing.css:353: color: var(--ert-briefing-stale-fg, #9a3412);
src/styles/briefing.css:361: color: #fbbf24;
src/styles/briefing.css:773: background: #fff;
src/styles/briefing.css:777: background: #fff;
src/styles/briefing.css:778: color: #111;
```

### src/styles/chronologue-base.css (2)

```
src/styles/chronologue-base.css:55: stroke: #ff9900;
src/styles/chronologue-base.css:122: fill: #cccccc;
```

### src/styles/drag.css (1)

```
src/styles/drag.css:21: stroke: var(--interactive-accent, #5e81ff);
```

### src/styles/rt-ui.css (1)

```
src/styles/rt-ui.css:5686: box-shadow: 0 3px 9px #0002;
```

### src/styles/scenes.css (1)

```
src/styles/scenes.css:309: fill: #FFE5E5;
```

## `shadow-rgba` (0)

_No hits. 🎉_

## `rt-legacy` (448)


### src/styles/timeline.css (106)

```
src/styles/timeline.css:5: .radial-timeline-container .rt-month-label
src/styles/timeline.css:13: .radial-timeline-container .rt-month-label-outer
src/styles/timeline.css:23: .radial-timeline-svg:not([data-mode="chronologue"]) .rt-month-label-outer
src/styles/timeline.css:29: .radial-timeline-container .rt-month-label-outer.rt-date-boundary
src/styles/timeline.css:36: .radial-timeline-container .rt-month-label-outer.rt-date-away
src/styles/timeline.css:41: .radial-timeline-container .rt-month-label-outer.rt-date-first
src/styles/timeline.css:48: .radial-timeline-container .rt-month-label-outer.rt-date-last
src/styles/timeline.css:54: .radial-timeline-container .rt-chronological-tick-major
src/styles/timeline.css:60: .radial-timeline-container .rt-chronological-tick-minor
src/styles/timeline.css:68: .radial-timeline-container .rt-chronological-tick.rt-date-first
src/styles/timeline.css:73: .radial-timeline-container .rt-chronological-tick.rt-date-last
src/styles/timeline.css:77: .radial-timeline-container .rt-act-label
src/styles/timeline.css:84: .radial-timeline-container .rt-act-label:not(.ert-timeline-act-label)
src/styles/timeline.css:104: .radial-timeline-container .radial-timeline-svg.rt-timetable-linked .rt-act-label
src/styles/timeline.css:109: .radial-timeline-container .rt-month-spoke-line
src/styles/timeline.css:116: .radial-timeline-container .rt-month-spoke-line.rt-month-spoke-intermediate
src/styles/timeline.css:120: .radial-timeline-container .rt-month-spoke-line.rt-act-boundary
src/styles/timeline.css:142: .radial-timeline-svg.scene-hover .act-border, .radial-timeline-svg.scene-hover .rt-month-spoke-line
src/styles/timeline.css:148: .radial-timeline-svg[data-shift-mode="active"] .act-border, .radial-timeline-svg[data-shift-mode="active"] .rt-month-spoke-line.rt-act-boundary
src/styles/timeline.css:154: .radial-timeline-svg[data-shift-mode="alien"] .act-border, .radial-timeline-svg[data-shift-mode="alien"] .rt-month-spoke-line.rt-act-boundary
src/styles/timeline.css:161: .radial-timeline-svg[data-chronologue-mode="true"] .act-border, .radial-timeline-svg[data-chronologue-mode="true"] .rt-month-spoke-line.rt-act-boundary, .radial-timeline-svg[data-chronologue-mode="true"] .rt-act-label
src/styles/timeline.css:167: .rt-subplot-ring-label-text
src/styles/timeline.css:186: .rt-subplot-ring-label-text.rt-non-selected
src/styles/timeline.css:191: .radial-timeline-svg:is([data-gossamer-mode="true"], .scene-hover, .ert-scene-spotlight, [data-shift-mode="active"], [data-shift-mode="alien"], [data-runtime-view="true"]) .rt-subplot-ring-label-text
src/styles/timeline.css:202: .rt-mode-selector-grid
src/styles/timeline.css:206: .rt-mode-option
src/styles/timeline.css:210: .rt-mode-option .rt-document-bg
src/styles/timeline.css:219: .rt-mode-option:hover .rt-document-bg
src/styles/timeline.css:225: .rt-mode-option:hover .rt-mode-acronym-text
src/styles/timeline.css:229: .rt-mode-option .rt-mode-acronym-text
src/styles/timeline.css:244: .rt-mode-option .rt-active.rt-mode-acronym-text
src/styles/timeline.css:251: .rt-mode-option .rt-mode-number-label
src/styles/timeline.css:261: .rt-mode-option .rt-active
src/styles/timeline.css:267: .rt-mode-option .rt-active.rt-mode-number-label
src/styles/timeline.css:278: .rt-mode-title-text
src/styles/timeline.css:296: .rt-shift-mode-button
src/styles/timeline.css:301: .rt-shift-mode-button .rt-shift-button-bg
src/styles/timeline.css:308: .rt-shift-mode-button .rt-shift-button-text
src/styles/timeline.css:321: .rt-shift-mode-button:hover .rt-shift-button-bg
src/styles/timeline.css:327: .rt-shift-mode-button:hover .rt-shift-button-text
src/styles/timeline.css:332: .rt-alt-button:hover .rt-shift-button-bg
src/styles/timeline.css:338: .rt-alt-button:hover .rt-shift-button-text
src/styles/timeline.css:342: .rt-alt-button:active .rt-shift-button-bg
src/styles/timeline.css:348: .rt-alt-button:active .rt-shift-button-text
src/styles/timeline.css:353: .rt-shift-mode-active:not(.rt-alt-button) .rt-shift-button-bg
src/styles/timeline.css:359: .rt-shift-mode-active:not(.rt-alt-button) .rt-shift-button-text
src/styles/timeline.css:368: .radial-timeline-svg[data-shift-mode="active"] .rt-scene-group[data-item-type="Scene"]
src/styles/timeline.css:373: .radial-timeline-svg[data-shift-mode="active"] .rt-scene-group[data-item-type="Scene"] .rt-scene-path
src/styles/timeline.css:382: .radial-timeline-svg[data-shift-mode="active"] .rt-void-cell
src/styles/timeline.css:388: .radial-timeline-svg[data-shift-mode="active"] .rt-number-square, .radial-timeline-svg[data-shift-mode="active"] .rt-number-square:is(.rt-scene-is-open, .rt-has-edits):not(.rt-shift-active)
src/styles/timeline.css:394: .radial-timeline-svg[data-shift-mode="active"] .rt-number-text, .radial-timeline-svg[data-shift-mode="active"] .rt-number-text:is(.rt-scene-is-open, .rt-has-edits, .rt-grade-A, .rt-grade-B, .rt-grade-C):not(.rt-shift-active)
src/styles/timeline.css:403: .radial-timeline-svg[data-shift-mode="active"] .rt-scene-title-use
src/styles/timeline.css:407: .radial-timeline-svg[data-shift-mode="active"] .rt-scene-title-use.rt-shift-active
src/styles/timeline.css:412: .radial-timeline-svg[data-shift-mode="active"] .rt-scene-group[data-item-type="Scene"]:hover, .radial-timeline-svg[data-shift-mode="active"] .rt-scene-group[data-item-type="Scene"].rt-shift-hover, .radial-timeline-svg[data-shift-mode="active"] .rt-scene-group[data-item-type="Scene"].rt-shift-locked
src/styles/timeline.css:421: .radial-timeline-svg[data-shift-mode="active"] .rt-scene-group[data-item-type="Scene"]:hover .rt-scene-path, .radial-timeline-svg[data-shift-mode="active"] .rt-scene-group[data-item-type="Scene"].rt-shift-hover .rt-scene-path, .radial-timeline-svg[data-shift-mode="active"] .rt-scene-group[data-item-type="Scene"] .rt-scene-path.rt-shift-locked
src/styles/timeline.css:431: .radial-timeline-svg[data-shift-mode="active"] .rt-number-square.rt-shift-active
src/styles/timeline.css:435: .radial-timeline-svg[data-shift-mode="active"] .rt-number-text.rt-shift-active
src/styles/timeline.css:443: .radial-timeline-container .radial-timeline-svg[data-shift-mode="active"] .rt-number-text.rt-shift-active
src/styles/timeline.css:450: .rt-shift-selected
src/styles/timeline.css:456: .rt-elapsed-time-arc
src/styles/timeline.css:460: .rt-elapsed-endpoint-marker, .rt-elapsed-arc-path
src/styles/timeline.css:468: .rt-elapsed-endpoint-marker
src/styles/timeline.css:473: .rt-when-field-warning
src/styles/timeline.css:477: .rt-when-field-warning rect
src/styles/timeline.css:483: .rt-when-field-warning text
src/styles/timeline.css:498: .radial-timeline-svg[data-shift-mode="alien"] .rt-scene-group[data-item-type="Scene"] .rt-scene-path, .radial-timeline-svg[data-shift-mode="alien"] .rt-void-cell
src/styles/timeline.css:506: .radial-timeline-svg[data-shift-mode="alien"] .rt-number-square, .radial-timeline-svg[data-shift-mode="alien"] .rt-number-square:is(.rt-scene-is-open, .rt-has-edits):not(.rt-shift-active), .radial-timeline-svg[data-shift-mode="alien"].scene-hover .rt-number-square, .radial-timeline-svg[data-shift-mode="alien"] .rt-scene-group[data-item-type="Scene"]:is(:hover, .rt-shift-hover) .rt-number-square, .radial-timeline-svg[data-shift-mode="alien"] .rt-scene-group[data-item-type="Scene"] .rt-number-square.rt-shift-locked
src/styles/timeline.css:516: .radial-timeline-svg[data-shift-mode="alien"] .rt-number-text, .radial-timeline-svg[data-shift-mode="alien"] .rt-number-text:is(.rt-scene-is-open, .rt-has-edits, .rt-grade-A, .rt-grade-B, .rt-grade-C):not(.rt-shift-active), .radial-timeline-svg[data-shift-mode="alien"].scene-hover .rt-number-text, .radial-timeline-svg[data-shift-mode="alien"] .rt-scene-group[data-item-type="Scene"]:is(:hover, .rt-shift-hover) .rt-number-text, .radial-timeline-svg[data-shift-mode="alien"] .rt-scene-group[data-item-type="Scene"] .rt-number-text.rt-shift-locked
src/styles/timeline.css:532: .radial-timeline-svg[data-shift-mode="alien"] :is(.rt-month-spoke-line, .rt-chronological-tick-major, .rt-chronological-tick-minor)
src/styles/timeline.css:536: .radial-timeline-svg[data-shift-mode="alien"] .rt-month-label, .radial-timeline-svg[data-shift-mode="alien"] .rt-act-label
src/styles/timeline.css:542: .radial-timeline-svg[data-shift-mode="alien"] .rt-month-label-outer:not(.rt-date-boundary)
src/styles/timeline.css:550: .radial-timeline-svg[data-shift-mode="alien"] .rt-scene-group[data-item-type="Scene"]:hover, .radial-timeline-svg[data-shift-mode="alien"] .rt-scene-group[data-item-type="Scene"].rt-shift-hover, .radial-timeline-svg[data-shift-mode="alien"] .rt-scene-group[data-item-type="Scene"].rt-shift-locked
src/styles/timeline.css:557: .radial-timeline-svg[data-shift-mode="alien"] .rt-scene-group[data-item-type="Scene"]:is(:hover, .rt-shift-hover) .rt-scene-path, .radial-timeline-svg[data-shift-mode="alien"] .rt-scene-group[data-item-type="Scene"] .rt-scene-path.rt-shift-locked
src/styles/timeline.css:565: .radial-timeline-svg[data-shift-mode="alien"] .rt-number-square.rt-shift-active
src/styles/timeline.css:571: .radial-timeline-svg[data-shift-mode="alien"] .rt-number-text.rt-shift-active
src/styles/timeline.css:577: .rt-alt-button.rt-shift-mode-active .rt-shift-button-bg
src/styles/timeline.css:583: .rt-alt-button.rt-shift-mode-active .rt-shift-button-text
src/styles/timeline.css:597: .radial-timeline-svg[data-runtime-view="true"] .act-border, .radial-timeline-svg[data-runtime-view="true"] .rt-month-spoke-line.rt-act-boundary
src/styles/timeline.css:604: .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Scene"] .rt-scene-path, .radial-timeline-svg[data-runtime-view="true"] .rt-void-cell
src/styles/timeline.css:612: .radial-timeline-svg[data-runtime-view="true"] .rt-number-square, .radial-timeline-svg[data-runtime-view="true"] .rt-number-square:is(.rt-scene-is-open, .rt-has-edits), .radial-timeline-svg[data-runtime-view="true"].scene-hover .rt-number-square, .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Scene"]:is(:hover, .rt-shift-hover) .rt-number-square, .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Scene"] .rt-number-square.rt-shift-locked
src/styles/timeline.css:622: .radial-timeline-svg[data-runtime-view="true"] .rt-number-text, .radial-timeline-svg[data-runtime-view="true"] .rt-number-text:is(.rt-scene-is-open, .rt-has-edits, .rt-grade-A, .rt-grade-B, .rt-grade-C), .radial-timeline-svg[data-runtime-view="true"].scene-hover .rt-number-text, .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Scene"]:is(:hover, .rt-shift-hover) .rt-number-text, .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Scene"] .rt-number-text.rt-shift-locked
src/styles/timeline.css:638: .radial-timeline-svg[data-runtime-view="true"] :is(.rt-month-spoke-line, .rt-chronological-tick-major, .rt-chronological-tick-minor)
src/styles/timeline.css:642: .radial-timeline-svg[data-runtime-view="true"] .rt-month-label
src/styles/timeline.css:648: .radial-timeline-svg[data-runtime-view="true"] .rt-month-label-outer:not(.rt-date-boundary)
src/styles/timeline.css:659: .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Scene"]:hover, .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Scene"].rt-shift-hover, .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Scene"].rt-shift-locked
src/styles/timeline.css:666: .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Scene"]:is(:hover, .rt-shift-hover) .rt-scene-path, .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Scene"] .rt-scene-path.rt-shift-locked
src/styles/timeline.css:674: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-duration-arc
src/styles/timeline.css:679: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-duration-arc.rt-duration-arc-unparseable
src/styles/timeline.css:684: .rt-runtime-button
src/styles/timeline.css:688: .rt-runtime-button .rt-runtime-lucide-icon
src/styles/timeline.css:693: .rt-runtime-button:is(:hover, .rt-runtime-mode-active) .rt-runtime-icon-bg
src/styles/timeline.css:697: .rt-runtime-button:is(:hover, .rt-runtime-mode-active) .rt-runtime-lucide-icon
src/styles/timeline.css:702: .rt-runtime-display .rt-runtime-total
src/styles/timeline.css:707: .rt-runtime-display.rt-runtime-missing
src/styles/timeline.css:711: .rt-runtime-display.rt-runtime-missing:hover .rt-runtime-total
src/styles/timeline.css:717: .rt-book-switcher
src/styles/timeline.css:725: .rt-book-switcher__select
src/styles/timeline.css:743: .rt-book-switcher__select:hover
src/styles/timeline.css:748: .rt-book-switcher__select:disabled
src/styles/timeline.css:754: .rt-book-switcher__books
src/styles/timeline.css:761: .rt-book-switcher__icon
src/styles/timeline.css:769: .rt-book-switcher__icon svg
src/styles/timeline.css:774: .rt-book-switcher__books:hover .rt-book-switcher__icon
src/styles/timeline.css:2033: .view-header.ert-timeline-header .rt-book-switcher
src/styles/timeline.css:2066: .view-header.ert-timeline-header--narrow .rt-book-switcher__select
src/styles/timeline.css:2074: .view-header.ert-timeline-header--narrower .rt-book-switcher__select
```

### src/styles/scenes.css (77)

```
src/styles/scenes.css:1: .radial-timeline-container .rt-storybeat-title
src/styles/scenes.css:14: .radial-timeline-svg.scene-hover .rt-storybeat-title, .radial-timeline-svg.ert-scene-spotlight .rt-storybeat-title
src/styles/scenes.css:19: .radial-timeline-svg.ert-scene-spotlight .rt-storybeat-title.rt-selected
src/styles/scenes.css:24: .radial-timeline-container .rt-storybeat-title:hover, .radial-timeline-container .rt-scene-group.beats:hover .rt-storybeat-title, .rt-scene-group.rt-gossamer-hover .rt-storybeat-title, .radial-timeline-svg[data-gossamer-mode="true"] .rt-scene-group.beats:hover .rt-storybeat-title, .radial-timeline-svg[data-gossamer-mode="true"] .rt-scene-group[data-item-type="Beat"]:hover .rt-storybeat-title
src/styles/scenes.css:61: .rt-number-square
src/styles/scenes.css:74: .number-square-group.rt-drag-source .rt-number-square
src/styles/scenes.css:80: .number-square-group.rt-drop-target .rt-number-square
src/styles/scenes.css:91: .radial-timeline-svg[data-mode="narrative"].rt-dragging-outer .rt-void-cell[data-act]
src/styles/scenes.css:97: .radial-timeline-svg[data-mode="narrative"] .rt-void-cell.rt-drop-target
src/styles/scenes.css:106: .radial-timeline-svg[data-mode="narrative"] .rt-scene-group.rt-drag-source .rt-scene-path
src/styles/scenes.css:112: .radial-timeline-svg[data-mode="narrative"] .rt-scene-group[data-draggable="true"] .rt-scene-path
src/styles/scenes.css:117: .radial-timeline-svg[data-mode="narrative"].rt-dragging-outer .rt-scene-group[data-draggable="true"] .rt-scene-path
src/styles/scenes.css:126: .rt-drag-reorder-indicator
src/styles/scenes.css:132: .rt-drag-reorder-indicator.rt-visible
src/styles/scenes.css:136: .rt-drag-reorder-indicator path, .rt-drag-reorder-indicator line
src/styles/scenes.css:148: .radial-timeline-svg.rt-dragging-outer .rt-drag-reorder-indicator, .radial-timeline-svg.rt-dragging-outer .rt-drag-reorder-indicator.rt-visible, .radial-timeline-svg[data-shift-mode] .rt-drag-reorder-indicator, .radial-timeline-svg[data-shift-mode] .rt-drag-reorder-indicator.rt-visible
src/styles/scenes.css:156: .rt-subplot-dominance-flags
src/styles/scenes.css:160: .rt-subplot-dominance-flag
src/styles/scenes.css:164: .rt-subplot-dominance-flag path
src/styles/scenes.css:170: .rt-number-text
src/styles/scenes.css:181: .rt-number-square.rt-scene-is-open.rt-non-selected
src/styles/scenes.css:187: .rt-number-text.rt-scene-is-open.rt-non-selected
src/styles/scenes.css:192: .rt-number-square.rt-missing-when
src/styles/scenes.css:198: .rt-number-text.rt-missing-when
src/styles/scenes.css:203: .rt-number-square.rt-selected
src/styles/scenes.css:208: .rt-number-square.rt-scene-is-open.rt-selected
src/styles/scenes.css:214: .rt-number-square.rt-selected:not(.rt-scene-is-open)
src/styles/scenes.css:218: .rt-number-square.rt-non-selected
src/styles/scenes.css:224: .rt-number-text.rt-selected
src/styles/scenes.css:228: .rt-number-text.rt-non-selected
src/styles/scenes.css:232: .rt-number-square.rt-scene-is-open
src/styles/scenes.css:236: .rt-number-text.rt-scene-is-open
src/styles/scenes.css:241: .rt-number-text.rt-scene-is-open.rt-selected
src/styles/scenes.css:246: .rt-number-square.rt-search-result
src/styles/scenes.css:250: .rt-number-square.rt-search-result.rt-non-selected, .rt-number-square.rt-search-result.rt-scene-is-open.rt-non-selected
src/styles/scenes.css:255: .rt-number-text.rt-search-result.rt-non-selected
src/styles/scenes.css:259: .rt-number-text.rt-scene-is-open.rt-search-result.rt-non-selected
src/styles/scenes.css:263: .rt-number-text.rt-scene-is-open.rt-search-result
src/styles/scenes.css:268: .rt-number-square.rt-search-result.rt-selected
src/styles/scenes.css:274: .rt-number-square.rt-has-edits
src/styles/scenes.css:279: .rt-number-square.rt-has-edits.rt-search-result
src/styles/scenes.css:283: .rt-number-square.rt-has-edits.rt-scene-is-open
src/styles/scenes.css:287: .rt-number-square.rt-has-edits.rt-non-selected
src/styles/scenes.css:291: .rt-number-square.rt-has-edits.rt-scene-is-open.rt-non-selected
src/styles/scenes.css:295: .rt-number-text.rt-has-edits.rt-selected, .rt-number-text.rt-has-edits.rt-search-result.rt-selected
src/styles/scenes.css:300: .rt-clear-search-btn
src/styles/scenes.css:304: .rt-clear-search-btn:hover
src/styles/scenes.css:308: .rt-clear-search-btn:hover circle
src/styles/scenes.css:325: .rt-subplot-dominance-flag.is-shown path
src/styles/scenes.css:331: .rt-subplot-dominance-flag.is-hidden path
src/styles/scenes.css:336: .radial-timeline-svg[data-mode="progress"] .rt-subplot-dominance-flag, .radial-timeline-svg[data-gossamer-mode="true"] .rt-subplot-dominance-flag, .radial-timeline-svg[data-shift-mode="active"] .rt-subplot-dominance-flag, .radial-timeline-svg[data-shift-mode="alien"] .rt-subplot-dominance-flag, .radial-timeline-svg[data-runtime-view="true"] .rt-subplot-dominance-flag, .radial-timeline-svg.scene-hover .rt-subplot-dominance-flag
src/styles/scenes.css:348: .rt-number-text.rt-grade-A:where(:not(.rt-scene-is-open))
src/styles/scenes.css:352: .rt-number-text.rt-grade-B:where(:not(.rt-scene-is-open))
src/styles/scenes.css:356: .rt-number-text.rt-grade-C:where(:not(.rt-scene-is-open))
src/styles/scenes.css:361: .rt-number-text.rt-non-selected.rt-grade-A, .rt-number-text.rt-non-selected.rt-grade-B, .rt-number-text.rt-non-selected.rt-grade-C
src/styles/scenes.css:372: .rt-number-square.rt-grade-A:where(:not(.rt-scene-is-open, .rt-search-result, .rt-has-edits, .rt-missing-when, .rt-non-selected))
src/styles/scenes.css:376: .rt-number-square.rt-grade-B:where(:not(.rt-scene-is-open, .rt-search-result, .rt-has-edits, .rt-missing-when, .rt-non-selected))
src/styles/scenes.css:380: .rt-number-square.rt-grade-C:where(:not(.rt-scene-is-open, .rt-search-result, .rt-has-edits, .rt-missing-when, .rt-non-selected))
src/styles/scenes.css:385: .rt-number-square:is(.rt-grade-A, .rt-grade-B, .rt-grade-C):where(:not(.rt-scene-is-open, .rt-search-result, .rt-has-edits, .rt-missing-when, .rt-non-selected, .rt-selected))
src/styles/scenes.css:390: .rt-number-text:is(.rt-grade-A, .rt-grade-B, .rt-grade-C):where(:not(.rt-scene-is-open, .rt-search-result, .rt-has-edits, .rt-missing-when, .rt-non-selected))
src/styles/scenes.css:440: .rt-query-mark
src/styles/scenes.css:444: .radial-timeline-svg[data-mode="chronologue"][data-shift-mode] .rt-query-mark
src/styles/scenes.css:448: .rt-query-icon
src/styles/scenes.css:453: .rt-query-icon > path:first-child
src/styles/scenes.css:457: .rt-query-dot
src/styles/scenes.css:1162: .radial-timeline-container[data-ert-preview="pinned"] .rt-scene-group:hover .rt-scene-title, .radial-timeline-container[data-ert-preview="pinned"] [data-mode=narrative] .rt-scene-title.rt-selected
src/styles/scenes.css:1197: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-scene-path.rt-non-selected:not(.rt-backdrop-segment), .radial-timeline-svg.scene-hover.rt-global-fade .rt-scene-path:not(.rt-selected):not(.rt-backdrop-segment), .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-backdrop-segment:not(:hover)
src/styles/scenes.css:1203: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-backdrop-ring-background
src/styles/scenes.css:1206: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-backdrop-overlap
src/styles/scenes.css:1209: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-backdrop-border
src/styles/scenes.css:1212: .radial-timeline-svg.scene-hover .rt-scene-title.rt-non-selected, .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-scene-group[data-item-type="Backdrop"]:not(:hover) .rt-backdrop-label
src/styles/scenes.css:1219: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-scene-title-use.rt-non-selected
src/styles/scenes.css:1227: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-scene-group[data-item-type="Backdrop"]:hover .rt-backdrop-label
src/styles/scenes.css:1230: .radial-timeline-svg:not([data-shift-mode="active"]):not([data-shift-mode="alien"]) .rt-number-square.rt-search-result:not(.rt-non-selected)
src/styles/scenes.css:1234: .radial-timeline-svg.scene-hover .rt-void-cell
src/styles/scenes.css:1238: .radial-timeline-svg.scene-hover .rt-number-square.rt-non-selected
src/styles/scenes.css:1241: .radial-timeline-svg.scene-hover .rt-number-text.rt-non-selected
```

### src/styles/base.css (72)

```
src/styles/base.css:2: .rt-font-scale-normal, .radial-timeline-svg[data-font-scale="normal"]
src/styles/base.css:8: .rt-font-scale-large, .radial-timeline-svg[data-font-scale="large"]
src/styles/base.css:18: .rt-welcome-view
src/styles/base.css:150: .rt-welcome-bg-icon
src/styles/base.css:165: .rt-welcome-bg-icon svg
src/styles/base.css:171: .rt-welcome-title
src/styles/base.css:188: .rt-welcome-body
src/styles/base.css:200: .rt-welcome-body p
src/styles/base.css:311: .rt-welcome-cards
src/styles/base.css:319: .rt-welcome-card
src/styles/base.css:341: .rt-welcome-card:is(:hover, :focus-visible)
src/styles/base.css:349: .rt-welcome-card-hero
src/styles/base.css:358: .rt-welcome-card-detected
src/styles/base.css:366: .rt-welcome-card::after
src/styles/base.css:380: .rt-welcome-card-bg-icon
src/styles/base.css:393: .rt-welcome-card-bg-icon svg
src/styles/base.css:400: .rt-welcome-card-icon
src/styles/base.css:411: .rt-welcome-card-icon svg
src/styles/base.css:417: .rt-welcome-card-title
src/styles/base.css:426: .rt-welcome-card-desc
src/styles/base.css:435: .rt-welcome-card-secondary-row
src/styles/base.css:440: .rt-welcome-card-edition
src/styles/base.css:445: .rt-welcome-card-cta
src/styles/base.css:459: .rt-welcome-card:is(:hover, :focus-visible) .rt-welcome-card-cta
src/styles/base.css:463: .rt-welcome-card-pending
src/styles/base.css:467: .rt-welcome-card-pending .rt-welcome-card-cta, .rt-welcome-card-pending:is(:hover, :focus-visible) .rt-welcome-card-cta
src/styles/base.css:473: .rt-welcome-card-secondary
src/styles/base.css:489: .rt-welcome-card-secondary:is(:hover, :focus-visible)
src/styles/base.css:495: .rt-welcome-links-wrapper
src/styles/base.css:501: .rt-welcome-links
src/styles/base.css:515: .rt-welcome-link-row
src/styles/base.css:521: .rt-welcome-link-row::before
src/styles/base.css:525: .rt-welcome-backup-notice
src/styles/base.css:538: .rt-welcome-backup-icon
src/styles/base.css:546: .rt-welcome-backup-icon .svg-icon
src/styles/base.css:552: .rt-welcome-backup-text
src/styles/base.css:558: .rt-welcome-backup-text strong
src/styles/base.css:606: body.rt-modal-open .radial-timeline-container
src/styles/base.css:611: body.rt-modal-open .radial-timeline-container *
src/styles/base.css:616: .rt-loading-message
src/styles/base.css:628: .rt-error-message
src/styles/base.css:788: .rt-gossamer-runs-fo
src/styles/base.css:792: .rt-gossamer-runs
src/styles/base.css:820: .rt-gossamer-runs__controls
src/styles/base.css:827: .rt-gossamer-runs .rt-gossamer-runs__button
src/styles/base.css:859: .rt-gossamer-runs .rt-gossamer-runs__button > span
src/styles/base.css:865: .rt-gossamer-runs .rt-gossamer-runs__button:hover
src/styles/base.css:870: .rt-gossamer-runs .rt-gossamer-runs__button[data-state="latest"]
src/styles/base.css:903: .rt-gossamer-runs__signals
src/styles/base.css:910: .rt-gossamer-runs__signal
src/styles/base.css:936: .rt-gossamer-runs__signal:is(:hover, :focus, :focus-visible)
src/styles/base.css:946: .rt-gossamer-runs__signal:active
src/styles/base.css:953: .rt-gossamer-runs__signal.is-active
src/styles/base.css:962: .rt-gossamer-runs__signal.is-active:is(:hover, :focus, :focus-visible)
src/styles/base.css:972: .rt-gossamer-runs .rt-gossamer-runs__controls .rt-gossamer-runs__signals .rt-gossamer-runs__signal[data-signal] > svg.rt-gossamer-runs__signal-icon, .rt-gossamer-runs .rt-gossamer-runs__controls .rt-gossamer-runs__signals .rt-gossamer-runs__signal[data-signal] > svg.svg-icon
src/styles/base.css:990: .rt-gossamer-runs__empty
src/styles/base.css:997: .rt-gossamer-runs__list
src/styles/base.css:1005: .rt-gossamer-runs__list--inline
src/styles/base.css:1009: .rt-gossamer-runs__divider
src/styles/base.css:1016: .rt-gossamer-runs__checkbox-row
src/styles/base.css:1026: .rt-gossamer-runs__checkbox-row > span
src/styles/base.css:1032: .rt-gossamer-runs__checkbox-row input[type="checkbox"]
src/styles/base.css:1044: .rt-measure-text
src/styles/base.css:1054: .radial-timeline-container .rt-scene-path:not(.rt-backdrop-segment)
src/styles/base.css:1062: .radial-timeline-container .rt-void-cell
src/styles/base.css:1079: .radial-timeline-svg[data-subplot-alignment="sequence"] .rt-void-cell
src/styles/base.css:1086: .rt-global-fade .rt-scene-path:not(.rt-selected):not(.rt-backdrop-segment)
src/styles/base.css:1090: .rt-global-fade .rt-number-square:not(.rt-selected)
src/styles/base.css:1096: .rt-global-fade .rt-number-text:not(.rt-selected)
src/styles/base.css:1100: .radial-timeline-container .rt-scene-path.rt-non-selected:not(.rt-backdrop-segment)
src/styles/base.css:1104: .radial-timeline-container .rt-scene-path.rt-scene-is-open.rt-non-selected:not(.rt-backdrop-segment)
src/styles/base.css:1112: .rt-scene-title
```

### src/styles/grid.css (44)

```
src/styles/grid.css:10: .rt-gossamer-layer
src/styles/grid.css:14: .rt-gossamer-line
src/styles/grid.css:21: .rt-gossamer-line.rt-gossamer-overlay
src/styles/grid.css:27: .rt-gossamer-dot
src/styles/grid.css:34: .rt-gossamer-dot.rt-gossamer-missing-data
src/styles/grid.css:39: .rt-gossamer-dot.rt-gossamer-missing-data:hover
src/styles/grid.css:45: .rt-gossamer-dot:hover, .rt-gossamer-dot.rt-hover, .rt-gossamer-dot-historical.rt-hover
src/styles/grid.css:52: .rt-gossamer-dot-historical
src/styles/grid.css:56: .rt-gossamer-band
src/styles/grid.css:63: .rt-gossamer-spoke
src/styles/grid.css:74: .rt-gossamer-ideal-range
src/styles/grid.css:82: .rt-gossamer-range-value
src/styles/grid.css:97: .rt-gossamer-range-value.ert-hidden
src/styles/grid.css:102: .rt-gossamer-score-text
src/styles/grid.css:115: .rt-gossamer-score-text:hover, .rt-gossamer-score-text.rt-hover
src/styles/grid.css:123: .rt-gossamer-score-text.rt-gossamer-missing-data
src/styles/grid.css:127: .rt-gossamer-score-text.rt-gossamer-missing-data:hover
src/styles/grid.css:131: .rt-gossamer-range-segment
src/styles/grid.css:138: .rt-gossamer-range-segment.rt-in-range
src/styles/grid.css:144: .rt-gossamer-range-segment.rt-above-range
src/styles/grid.css:150: .rt-gossamer-range-segment.rt-below-range
src/styles/grid.css:156: .rt-gossamer-spoke.rt-gossamer-spoke-hover
src/styles/grid.css:162: .rt-gossamer-grid-spoke
src/styles/grid.css:171: .rt-gossamer-grid-spoke.rt-act-boundary
src/styles/grid.css:182: .radial-timeline-svg.scene-hover .rt-gossamer-grid-spoke
src/styles/grid.css:188: .radial-timeline-svg.gossamer-hover .rt-gossamer-line:not(.rt-hover), .radial-timeline-svg.gossamer-hover .rt-gossamer-overlay:not(.rt-hover), .radial-timeline-svg.gossamer-hover .rt-gossamer-band:not(.rt-hover), .radial-timeline-svg.gossamer-hover .rt-gossamer-spoke:not(.rt-gossamer-spoke-hover), .radial-timeline-svg.gossamer-hover .rt-gossamer-beat-outline:not(.rt-hover), .radial-timeline-svg.gossamer-hover .rt-gossamer-range-segment:not(.rt-hover), .radial-timeline-svg.gossamer-hover .rt-gossamer-ideal-range:not(.rt-hover), .radial-timeline-svg.gossamer-hover .rt-gossamer-dot:not(.rt-hover), .radial-timeline-svg.gossamer-hover .rt-gossamer-dot-center:not(.rt-hover), .radial-timeline-svg.gossamer-hover .rt-gossamer-dot-historical:not(.rt-hover), .radial-timeline-svg.gossamer-hover .rt-gossamer-score-text:not(.rt-hover), .radial-timeline-svg.gossamer-hover .rt-gossamer-range-value:not(.ert-hidden)
src/styles/grid.css:214: .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-scene-group:not([data-item-type="Beat"]), .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-void-cell, .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-number-squares, .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-act-label, .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .act-border, .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .subplot-labels-fixed, .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-subplot-dominance-flags, .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-month-spoke-line:not(.rt-inner-calendar-spoke)
src/styles/grid.css:224: .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-number-squares .rt-number-square
src/styles/grid.css:227: .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-scene-group[data-item-type="Beat"]:not(.rt-gossamer-hover)
src/styles/grid.css:233: .theme-light .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-scene-group.rt-gossamer-hover .rt-storybeat-title
src/styles/grid.css:236: .theme-light .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-gossamer-beat-outline.rt-hover
src/styles/grid.css:239: .theme-light .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-gossamer-spoke.rt-gossamer-spoke-hover
src/styles/grid.css:242: .radial-timeline-svg[data-shift-mode="active"] .rt-gossamer-grid-spoke.rt-act-boundary
src/styles/grid.css:247: .radial-timeline-svg[data-shift-mode="alien"] .rt-gossamer-grid-spoke.rt-act-boundary
src/styles/grid.css:253: .rt-scene-group.beats .rt-scene-path, .rt-scene-group[data-item-type="Beat"] .rt-scene-path
src/styles/grid.css:260: .radial-timeline-svg[data-gossamer-mode="true"] .rt-scene-group.beats .rt-scene-path, .radial-timeline-svg[data-gossamer-mode="true"] .rt-scene-group[data-item-type="Beat"] .rt-scene-path
src/styles/grid.css:268: .radial-timeline-svg[data-gossamer-mode="true"] .rt-scene-group.beats .rt-scene-path:hover, .radial-timeline-svg[data-gossamer-mode="true"] .rt-scene-group[data-item-type="Beat"] .rt-scene-path:hover, .radial-timeline-svg[data-gossamer-mode="true"] .rt-scene-group.rt-gossamer-hover .rt-scene-path
src/styles/grid.css:278: .radial-timeline-svg[data-gossamer-mode="true"] .rt-scene-group:not(.beats):not([data-item-type="Beat"]) .rt-scene-path
src/styles/grid.css:284: .rt-gossamer-beat-outline
src/styles/grid.css:348: .rt-grid-arrow
src/styles/grid.css:353: .rt-grid-arrow.rt-grid-arrow-complete[data-stage="zero"]
src/styles/grid.css:357: .rt-grid-arrow.rt-grid-arrow-complete[data-stage="author"]
src/styles/grid.css:361: .rt-grid-arrow.rt-grid-arrow-complete[data-stage="house"]
src/styles/grid.css:365: .rt-grid-arrow.rt-grid-arrow-complete[data-stage="press"]
```

### src/styles/indicators.css (34)

```
src/styles/indicators.css:27: .rt-apr-indicator, .rt-version-indicator
src/styles/indicators.css:33: .rt-apr-indicator:hover, .rt-version-indicator:hover
src/styles/indicators.css:38: .rt-version-hitarea
src/styles/indicators.css:42: .rt-version-text
src/styles/indicators.css:53: .rt-version-text.rt-version-number
src/styles/indicators.css:57: .rt-version-indicator:hover .rt-version-text.rt-version-number
src/styles/indicators.css:61: .rt-version-text.rt-version-action
src/styles/indicators.css:65: .rt-version-indicator:hover .rt-version-text.rt-version-action
src/styles/indicators.css:70: .rt-update-none .rt-version-text
src/styles/indicators.css:74: .rt-update-none:hover .rt-version-text
src/styles/indicators.css:79: .rt-update-minor
src/styles/indicators.css:80: .rt-update-minor:hover
src/styles/indicators.css:81: .rt-update-major
src/styles/indicators.css:82: .rt-update-major:hover
src/styles/indicators.css:83: .rt-update-settings
src/styles/indicators.css:84: .rt-update-settings:hover
src/styles/indicators.css:86: :is(.rt-update-minor, .rt-update-major, .rt-update-settings) .rt-version-text
src/styles/indicators.css:91: .rt-version-bug-icon
src/styles/indicators.css:100: .rt-update-none:hover .rt-version-bug-icon
src/styles/indicators.css:106: .rt-version-alert-icon
src/styles/indicators.css:114: :is(.rt-update-minor, .rt-update-major) .rt-version-alert-icon
src/styles/indicators.css:118: :is(.rt-update-minor, .rt-update-major):hover .rt-version-alert-icon
src/styles/indicators.css:122: .rt-update-settings .rt-version-settings-icon
src/styles/indicators.css:127: .rt-update-settings:hover .rt-version-settings-icon
src/styles/indicators.css:228: .radial-timeline-container .rt-estimate-tick-group
src/styles/indicators.css:233: .radial-timeline-container .rt-estimate-hotspot
src/styles/indicators.css:238: .radial-timeline-container .rt-estimate-tick-group:hover .estimated-date-tick, .radial-timeline-container .rt-estimate-tick-group:hover .estimated-date-dot
src/styles/indicators.css:245: .radial-timeline-container .rt-target-hotspot
src/styles/indicators.css:309: .radial-timeline-container .rt-target-tick-group
src/styles/indicators.css:314: .radial-timeline-container .rt-target-tick-group:hover
src/styles/indicators.css:344: .rt-apr-indicator
src/styles/indicators.css:349: .rt-apr-indicator-text
src/styles/indicators.css:362: .rt-apr-alert-icon
src/styles/indicators.css:367: .rt-apr-indicator:hover .rt-apr-alert-icon
```

### src/styles/chronologue-base.css (33)

```
src/styles/chronologue-base.css:4: .rt-chronologue-timeline-arc
src/styles/chronologue-base.css:8: .rt-chronologue-timeline-arc line:not(.rt-elapsed-endpoint-marker)
src/styles/chronologue-base.css:16: .rt-chronologue-warning .rt-scene-path
src/styles/chronologue-base.css:23: .rt-chronological-tick.rt-tick-hidden
src/styles/chronologue-base.css:29: .rt-elapsed-time-group
src/styles/chronologue-base.css:33: .rt-elapsed-time-label
src/styles/chronologue-base.css:45: .rt-chronologue-duration-ticks
src/styles/chronologue-base.css:49: .rt-chronologue-duration-ticks .rt-duration-arc
src/styles/chronologue-base.css:54: .rt-chronologue-duration-ticks .rt-duration-arc-overlap
src/styles/chronologue-base.css:59: .rt-chronologue-duration-ticks .rt-duration-arc-unparseable
src/styles/chronologue-base.css:64: .rt-chronologue-duration-ticks .rt-duration-arc-ongoing:not(.rt-duration-arc-overlap)
src/styles/chronologue-base.css:70: .rt-discontinuity-marker
src/styles/chronologue-base.css:85: .rt-compressed-gap-marker
src/styles/chronologue-base.css:90: .radial-timeline-svg[data-shift-mode="active"] .rt-discontinuity-marker
src/styles/chronologue-base.css:96: .rt-backdrop-ring
src/styles/chronologue-base.css:100: .rt-backdrop-ring-background
src/styles/chronologue-base.css:106: .rt-backdrop-micro-ring-background
src/styles/chronologue-base.css:113: .rt-backdrop-border
src/styles/chronologue-base.css:121: .radial-timeline-container .rt-backdrop-segment
src/styles/chronologue-base.css:130: .radial-timeline-container .rt-backdrop-segment:hover, .radial-timeline-container .rt-backdrop-segment.rt-selected
src/styles/chronologue-base.css:143: .radial-timeline-container .rt-backdrop-overlap
src/styles/chronologue-base.css:155: .radial-timeline-container .rt-scene-group[data-item-type="Backdrop"]:hover ~ .rt-backdrop-overlap, .radial-timeline-container .rt-scene-group[data-item-type="Backdrop"].rt-selected ~ .rt-backdrop-overlap, .radial-timeline-container .rt-backdrop-ring:hover .rt-backdrop-overlap
src/styles/chronologue-base.css:162: .rt-backdrop-label
src/styles/chronologue-base.css:176: .rt-backdrop-label textPath
src/styles/chronologue-base.css:181: .rt-scene-group[data-item-type="Backdrop"] defs path
src/styles/chronologue-base.css:186: .rt-scene-group[data-item-type="Backdrop"]:hover .rt-backdrop-label
src/styles/chronologue-base.css:195: .rt-backdrop-micro-ring
src/styles/chronologue-base.css:204: .rt-backdrop-micro-ring:hover, .rt-backdrop-micro-ring.rt-tooltip-active
src/styles/chronologue-base.css:210: .rt-backdrop-micro-outer
src/styles/chronologue-base.css:215: .rt-backdrop-micro-arc
src/styles/chronologue-base.css:222: .rt-backdrop-micro-outer:hover .rt-backdrop-micro-arc
src/styles/chronologue-base.css:226: .rt-backdrop-micro-outer.rt-tooltip-active .rt-backdrop-micro-arc
src/styles/chronologue-base.css:230: .rt-backdrop-micro-tick
```

### src/styles/runtime-view.css (26)

```
src/styles/runtime-view.css:4: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-backdrop-ring-background
src/styles/runtime-view.css:9: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-backdrop-micro-ring-background
src/styles/runtime-view.css:14: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-backdrop-border
src/styles/runtime-view.css:19: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-backdrop-label
src/styles/runtime-view.css:24: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-backdrop-segment
src/styles/runtime-view.css:30: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Backdrop"], .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Backdrop"] *
src/styles/runtime-view.css:35: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-backdrop-micro-ring, .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-backdrop-micro-tick
src/styles/runtime-view.css:43: .radial-timeline-svg[data-runtime-view="true"] .rt-elapsed-arc-path
src/styles/runtime-view.css:48: .radial-timeline-svg[data-runtime-view="true"] .rt-elapsed-endpoint-marker
src/styles/runtime-view.css:53: .radial-timeline-svg[data-runtime-view="true"] .rt-elapsed-time-label
src/styles/runtime-view.css:60: .rt-runtime-tick-label
src/styles/runtime-view.css:72: .radial-timeline-container .radial-timeline-svg .rt-runtime-tick-mark
src/styles/runtime-view.css:78: .rt-runtime-button.rt-runtime-no-data .rt-runtime-icon-bg
src/styles/runtime-view.css:83: .rt-runtime-button.rt-runtime-no-data .rt-runtime-lucide-icon
src/styles/runtime-view.css:87: .rt-runtime-button.rt-runtime-no-data:hover .rt-runtime-icon-bg
src/styles/runtime-view.css:92: .rt-runtime-button.rt-runtime-no-data:hover .rt-runtime-lucide-icon
src/styles/runtime-view.css:98: .rt-runtime-overlay
src/styles/runtime-view.css:102: .rt-runtime-arcs .rt-duration-arc
src/styles/runtime-view.css:109: .rt-runtime-arcs .rt-duration-arc.rt-duration-arc-unparseable
src/styles/runtime-view.css:113: .rt-runtime-outer-label
src/styles/runtime-view.css:123: .rt-runtime-outer-label-first
src/styles/runtime-view.css:128: .rt-runtime-outer-label-last
src/styles/runtime-view.css:135: .radial-timeline-svg[data-runtime-view="true"] .rt-act-label
src/styles/runtime-view.css:141: .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Beat"], .radial-timeline-svg[data-runtime-view="true"] .rt-storybeat-title
src/styles/runtime-view.css:182: .rt-runtime-icon-wrapper
src/styles/runtime-view.css:191: .rt-runtime-icon-wrapper .rt-runtime-lucide-icon
```

### src/styles/drag.css (16)

```
src/styles/drag.css:1: :is(.rt-drop-target-arc, .rt-drop-target-tick)
src/styles/drag.css:8: .rt-drop-target-arc
src/styles/drag.css:12: :is(.rt-drop-target-arc, .rt-drop-target-tick).ert-hidden
src/styles/drag.css:18: .rt-drop-target .rt-number-square, .rt-scene-path.rt-drop-target, .rt-number-square.rt-drop-target
src/styles/drag.css:25: .rt-scene-path.rt-drop-target
src/styles/drag.css:34: .radial-timeline-svg .rt-scene-group[data-subplot-draggable="true"] .rt-scene-path
src/styles/drag.css:38: .radial-timeline-svg.rt-dragging-subplot .rt-scene-group[data-subplot-draggable="true"] .rt-scene-path
src/styles/drag.css:43: .radial-timeline-svg.rt-dragging-subplot .rt-void-cell[data-ring]
src/styles/drag.css:49: .radial-timeline-svg.rt-dragging-subplot .rt-scene-group.rt-drag-source .rt-scene-path
src/styles/drag.css:57: .radial-timeline-svg .rt-membership-ring-outline
src/styles/drag.css:61: .radial-timeline-svg .rt-membership-ring-outline path
src/styles/drag.css:65: .radial-timeline-svg .rt-membership-ring-halo
src/styles/drag.css:70: .radial-timeline-svg .rt-membership-ring-line
src/styles/drag.css:76: .rt-drag-membership-preview
src/styles/drag.css:92: .rt-drag-membership-preview-action
src/styles/drag.css:97: .rt-drag-membership-preview-detail
```

### src/styles/pulse.css (14)

```
src/styles/pulse.css:1: .rt-gossamer-beat-outline:hover, .rt-gossamer-beat-outline.rt-hover
src/styles/pulse.css:1609: .rt-tooltip
src/styles/pulse.css:1640: .rt-tooltip.rt-visible
src/styles/pulse.css:1645: .rt-tooltip.rt-tooltip--card
src/styles/pulse.css:1652: .rt-tooltip__name
src/styles/pulse.css:1658: .rt-tooltip__body
src/styles/pulse.css:1662: .rt-tooltip.rt-tooltip-tone-empty
src/styles/pulse.css:1667: .rt-tooltip::after
src/styles/pulse.css:1675: .rt-tooltip:is(.rt-placement-bottom, .rt-placement-top)::after
src/styles/pulse.css:1680: .rt-tooltip.rt-placement-bottom::after
src/styles/pulse.css:1685: .rt-tooltip.rt-placement-top::after
src/styles/pulse.css:1690: .rt-tooltip:is(.rt-placement-right, .rt-placement-left)::after
src/styles/pulse.css:1695: .rt-tooltip.rt-placement-right::after
src/styles/pulse.css:1700: .rt-tooltip.rt-placement-left::after
```

### src/styles/chronologue-shift.css (10)

```
src/styles/chronologue-shift.css:3: .radial-timeline-svg[data-shift-mode="active"] .rt-backdrop-ring
src/styles/chronologue-shift.css:7: .radial-timeline-svg[data-shift-mode="active"] .rt-backdrop-ring-background
src/styles/chronologue-shift.css:11: .radial-timeline-svg[data-shift-mode="active"] .rt-backdrop-micro-ring-background
src/styles/chronologue-shift.css:15: .radial-timeline-svg[data-shift-mode="active"] .rt-backdrop-border
src/styles/chronologue-shift.css:19: .radial-timeline-svg[data-shift-mode="active"] .rt-backdrop-label
src/styles/chronologue-shift.css:24: .radial-timeline-svg[data-shift-mode="active"] .rt-backdrop-segment
src/styles/chronologue-shift.css:30: .radial-timeline-container .radial-timeline-svg[data-shift-mode="active"] .rt-backdrop-segment:hover
src/styles/chronologue-shift.css:35: .radial-timeline-svg[data-shift-mode="active"] .rt-scene-group[data-item-type="Backdrop"]:hover .rt-backdrop-label
src/styles/chronologue-shift.css:39: .radial-timeline-svg[data-shift-mode="active"] .rt-scene-group[data-item-type="Backdrop"], .radial-timeline-svg[data-shift-mode="active"] .rt-scene-group[data-item-type="Backdrop"] *
src/styles/chronologue-shift.css:44: .radial-timeline-svg[data-shift-mode="active"] .rt-backdrop-micro-ring, .radial-timeline-svg[data-shift-mode="active"] .rt-backdrop-micro-tick
```

### src/styles/chronologue-alt.css (7)

```
src/styles/chronologue-alt.css:4: .radial-timeline-svg[data-shift-mode="alien"] .rt-backdrop-ring-background
src/styles/chronologue-alt.css:9: .radial-timeline-svg[data-shift-mode="alien"] .rt-backdrop-micro-ring-background
src/styles/chronologue-alt.css:14: .radial-timeline-svg[data-shift-mode="alien"] .rt-backdrop-border
src/styles/chronologue-alt.css:19: .radial-timeline-svg[data-shift-mode="alien"] .rt-backdrop-label
src/styles/chronologue-alt.css:24: .radial-timeline-svg[data-shift-mode="alien"] .rt-backdrop-segment
src/styles/chronologue-alt.css:30: .radial-timeline-svg[data-shift-mode="alien"] .rt-scene-group[data-item-type="Backdrop"], .radial-timeline-svg[data-shift-mode="alien"] .rt-scene-group[data-item-type="Backdrop"] *
src/styles/chronologue-alt.css:35: .radial-timeline-svg[data-shift-mode="alien"] .rt-backdrop-micro-ring, .radial-timeline-svg[data-shift-mode="alien"] .rt-backdrop-micro-tick
```

### src/styles/time-references.css (6)

```
src/styles/time-references.css:53: .ert-has-reference-selection .rt-scene-group.ert-reference-other-scene, .ert-has-reference-selection :is(.rt-number-square, .rt-number-text).ert-reference-other-scene
src/styles/time-references.css:55: .ert-has-reference-selection .rt-scene-group.ert-reference-source-scene .rt-scene-path
src/styles/time-references.css:58: .ert-has-reference-selection .rt-scene-group.ert-reference-destination-scene .rt-scene-path
src/styles/time-references.css:62: .ert-time-reference-filtered, .ert-time-reference.rt-non-selected
src/styles/time-references.css:64: .ert-time-reference-connector.ert-time-reference-filtered, .ert-time-reference-connector.rt-non-selected
src/styles/time-references.css:66: .ert-time-reference-filtered .ert-time-reference-hit, .ert-time-reference-filtered .ert-time-reference-range, .ert-time-reference.rt-non-selected .ert-time-reference-hit, .ert-time-reference.rt-non-selected .ert-time-reference-range
```

### src/styles/character-lanes.css (2)

```
src/styles/character-lanes.css:52: .ert-character-lane.rt-non-selected .ert-character-lane-mark
src/styles/character-lanes.css:56: .ert-character-lane-name.rt-non-selected
```

### src/styles/inquiry.css (1)

```
src/styles/inquiry.css:1765: body.rt-modal-open .ert-inquiry-root, body.rt-modal-open .ert-inquiry-svg
```
