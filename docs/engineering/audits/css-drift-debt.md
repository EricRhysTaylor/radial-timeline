# CSS Drift Debt

Generated: 2026-12-17T02:50:51.342Z

Run `node scripts/css-drift-report.mjs` to refresh this list. It includes each source stylesheet under `src/styles` once.

## Totals

- **Total WARN hits:** 599
- `spacing-px`: 48
- `raw-hex`: 83
- `shadow-rgba`: 0
- `rt-legacy`: 468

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

## `spacing-px` (48)


### src/styles/timetable.css (15)

```
src/styles/timetable.css:376: gap: 1px
src/styles/timetable.css:1492: gap: 7px
src/styles/timetable.css:1555: padding: 5px
src/styles/timetable.css:1565: padding: 5px
src/styles/timetable.css:1570: padding: 3px
src/styles/timetable.css:1574: padding: 1px 5px
src/styles/timetable.css:1661: padding: var(--size-4-4) 18px
src/styles/timetable.css:1670: gap: 7px
src/styles/timetable.css:1671: gap: 5px
src/styles/timetable.css:1674: padding: 3px
src/styles/timetable.css:1736: padding: var(--size-4-3) 14px
src/styles/timetable.css:1756: gap: 5px
src/styles/timetable.css:1871: padding: 3px
src/styles/timetable.css:1907: gap: 7px
src/styles/timetable.css:1909: padding: 5px
```

### src/styles/briefing.css (9)

```
src/styles/briefing.css:76: gap: 14px
src/styles/briefing.css:83: padding: 26px
src/styles/briefing.css:171: gap: 10px
src/styles/briefing.css:177: padding: 14px
src/styles/briefing.css:197: padding: var(--size-4-3) 14px
src/styles/briefing.css:308: padding: 68px 0 28px
src/styles/briefing.css:363: padding: 1px
src/styles/briefing.css:742: padding: 18px
src/styles/briefing.css:828: padding: 22px var(--size-4-5) 42px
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

### src/styles/timeline.css (4)

```
src/styles/timeline.css:1960: padding: var(--size-4-2) 10px 9px
src/styles/timeline.css:2011: gap: 1px 7px
src/styles/timeline.css:2417: gap: 1px
src/styles/timeline.css:2483: padding: 1px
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
src/styles/drag.css:89: padding: var(--size-2-3) 10px
```

### src/styles/features/onboarding.css (1)

```
src/styles/features/onboarding.css:519: padding: var(--ert-gap-xs) var(--ert-pad-cozy) var(--ert-pad-sm) calc(var(--ert-pad-cozy) + 28px
```

### src/styles/features/templates.css (1)

```
src/styles/features/templates.css:425: padding: 0 var(--ert-gap-xs) 0 7px
```

## `raw-hex` (83)


### src/styles/pulse.css (23)

```
src/styles/pulse.css:177: color: var(--text-success, var(--color-green, #22c55e));
src/styles/pulse.css:181: color: var(--text-warning, var(--color-orange, #f5a97a));
src/styles/pulse.css:685: background: #111;
src/styles/pulse.css:703: color: var(--text-warning, var(--color-orange, #f5a97a));
src/styles/pulse.css:1012: background: linear-gradient(90deg, var(--_progress-glow), #ff5e00);
src/styles/pulse.css:1020: background: linear-gradient(90deg, var(--_progress-glow), #0fb069);
src/styles/pulse.css:1026: background: linear-gradient(90deg, #ff5f6d, var(--_progress-glow));
src/styles/pulse.css:1359: color: var(--text-success, var(--color-green, #6ddccf));
src/styles/pulse.css:1377: color: var(--text-error, #ff5757);
src/styles/pulse.css:1381: background: color-mix(in srgb, var(--text-warning, #f5a97a) 12%, transparent);
src/styles/pulse.css:1382: border: 1px solid color-mix(in srgb, var(--text-warning, #f5a97a) 35%, transparent);
src/styles/pulse.css:1405: background: color-mix(in srgb, var(--text-warning, #f5a97a) 8%, var(--background-secondary));
src/styles/pulse.css:1406: border-color: color-mix(in srgb, var(--text-warning, #f5a97a) 38%, var(--background-modifier-border));
src/styles/pulse.css:1410: background: color-mix(in srgb, var(--text-error, #ff5757) 8%, var(--background-secondary));
src/styles/pulse.css:1411: border-color: color-mix(in srgb, var(--text-error, #ff5757) 38%, var(--background-modifier-border));
src/styles/pulse.css:1462: color: var(--text-warning, var(--color-orange, #f5a97a));
src/styles/pulse.css:1467: color: var(--text-error, var(--color-red, #ff5757));
src/styles/pulse.css:1502: color: var(--text-warning, var(--color-orange, #f5a97a));
src/styles/pulse.css:1506: color: var(--text-error, var(--color-red, #ff6b6b));
src/styles/pulse.css:1586: color: var(--text-success, var(--color-green, #6ddccf));
src/styles/pulse.css:1891: border: 1px solid color-mix(in srgb, var(--color-red, #E55353) 60%, var(--background-modifier-border));
src/styles/pulse.css:1909: background-color: var(--color-green, #6FB971);
src/styles/pulse.css:2278: box-shadow: 0 3px 10px #0002;
```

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

### src/styles/indicators.css (10)

```
src/styles/indicators.css:250: stroke: #ff0000;
src/styles/indicators.css:255: fill: #ff0000;
src/styles/indicators.css:270: stroke: var(--rt-publishStageColors-House, #6FB971);
src/styles/indicators.css:271: fill: var(--rt-publishStageColors-House, #6FB971);
src/styles/indicators.css:275: stroke: var(--rt-publishStageColors-Press, #E5A84B);
src/styles/indicators.css:276: fill: var(--rt-publishStageColors-Press, #E5A84B);
src/styles/indicators.css:303: stroke: #00cc00;
src/styles/indicators.css:359: fill: var(--text-error, #ef4444);
src/styles/indicators.css:366: color: var(--text-error, #ef4444);
src/styles/indicators.css:367: stroke: var(--text-error, #ef4444);
```

### src/styles/scenes.css (10)

```
src/styles/scenes.css:75: stroke: var(--rt-number-stroke-color, var(--scene-color, #705DCF));
src/styles/scenes.css:81: stroke: var(--rt-drag-stroke-color, var(--rt-number-stroke-color, var(--scene-color, #705DCF)));
src/styles/scenes.css:98: fill: var(--rt-drag-stroke-color, var(--interactive-accent, #705DCF));
src/styles/scenes.css:107: fill: var(--rt-drag-stroke-color, var(--interactive-accent, #705DCF));
src/styles/scenes.css:205: stroke: var(--rt-number-stroke-color, var(--scene-color, #705DCF));
src/styles/scenes.css:209: stroke: var(--rt-number-stroke-color, var(--scene-color, #705DCF));
src/styles/scenes.css:211: fill: var(--interactive-accent, #705DCF);
src/styles/scenes.css:233: fill: var(--interactive-accent, #705DCF);
src/styles/scenes.css:284: fill: var(--interactive-accent, #705DCF);
src/styles/scenes.css:309: fill: #FFE5E5;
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

### src/styles/briefing.css (5)

```
src/styles/briefing.css:368: color: var(--ert-briefing-stale-fg, #9a3412);
src/styles/briefing.css:376: color: #fbbf24;
src/styles/briefing.css:788: background: #fff;
src/styles/briefing.css:792: background: #fff;
src/styles/briefing.css:793: color: #111;
```

### src/styles/drag.css (5)

```
src/styles/drag.css:2: stroke: var(--rt-drag-stroke-color, var(--interactive-accent, #705DCF));
src/styles/drag.css:18: stroke: var(--rt-drag-stroke-color, var(--interactive-accent, #705DCF));
src/styles/drag.css:26: stroke: var(--interactive-accent, #5e81ff);
src/styles/drag.css:31: stroke: var(--interactive-accent, #5e81ff);
src/styles/drag.css:122: .ert-note-drop-scene-outline { fill: none; stroke: var(--interactive-accent, #705dcf); stroke-width: 3px; vector-effect: non-scaling-stroke; stroke-linejoin: round; pointer-events: none; }
```

### src/styles/chronologue-base.css (2)

```
src/styles/chronologue-base.css:55: stroke: #ff9900;
src/styles/chronologue-base.css:122: fill: #cccccc;
```

### src/styles/rt-ui.css (1)

```
src/styles/rt-ui.css:5686: box-shadow: 0 3px 9px #0002;
```

## `shadow-rgba` (0)

_No hits. 🎉_

## `rt-legacy` (468)


### src/styles/timeline.css (130)

```
src/styles/timeline.css:5: .radial-timeline-container .rt-month-label {
src/styles/timeline.css:13: .radial-timeline-container .rt-month-label-outer {
src/styles/timeline.css:23: .radial-timeline-svg:not([data-mode="chronologue"]) .rt-month-label-outer {
src/styles/timeline.css:29: .radial-timeline-container .rt-month-label-outer.rt-date-boundary {
src/styles/timeline.css:36: .radial-timeline-container .rt-month-label-outer.rt-date-away {
src/styles/timeline.css:41: .radial-timeline-container .rt-month-label-outer.rt-date-first {
src/styles/timeline.css:48: .radial-timeline-container .rt-month-label-outer.rt-date-last {
src/styles/timeline.css:54: .radial-timeline-container .rt-chronological-tick-major {
src/styles/timeline.css:60: .radial-timeline-container .rt-chronological-tick-minor {
src/styles/timeline.css:68: .radial-timeline-container .rt-chronological-tick.rt-date-first {
src/styles/timeline.css:73: .radial-timeline-container .rt-chronological-tick.rt-date-last {
src/styles/timeline.css:77: .radial-timeline-container .rt-act-label {
src/styles/timeline.css:84: .radial-timeline-container .rt-act-label:not(.ert-timeline-act-label) {
src/styles/timeline.css:104: .radial-timeline-container .radial-timeline-svg.rt-timetable-linked .rt-act-label {
src/styles/timeline.css:109: .radial-timeline-container .rt-month-spoke-line {
src/styles/timeline.css:116: .radial-timeline-container .rt-month-spoke-line.rt-month-spoke-intermediate {
src/styles/timeline.css:120: .radial-timeline-container .rt-month-spoke-line.rt-act-boundary {
src/styles/timeline.css:143: .radial-timeline-svg.scene-hover .rt-month-spoke-line {
src/styles/timeline.css:149: .radial-timeline-svg[data-shift-mode="active"] .rt-month-spoke-line.rt-act-boundary {
src/styles/timeline.css:155: .radial-timeline-svg[data-shift-mode="alien"] .rt-month-spoke-line.rt-act-boundary {
src/styles/timeline.css:163: .radial-timeline-svg[data-chronologue-mode="true"] .rt-act-label {
src/styles/timeline.css:167: .rt-subplot-ring-label-text {
src/styles/timeline.css:186: .rt-subplot-ring-label-text.rt-non-selected {
src/styles/timeline.css:192: .radial-timeline-svg[data-gossamer-mode="true"] .rt-subplot-ring-label-text {
src/styles/timeline.css:197: .radial-timeline-svg.ert-scene-spotlight .rt-subplot-ring-label-text {
src/styles/timeline.css:202: .radial-timeline-svg[data-shift-mode="active"] .rt-subplot-ring-label-text {
src/styles/timeline.css:207: .radial-timeline-svg[data-runtime-view="true"] .rt-subplot-ring-label-text {
src/styles/timeline.css:217: .rt-mode-selector-grid {
src/styles/timeline.css:221: .rt-mode-option {
src/styles/timeline.css:225: .rt-mode-option .rt-document-bg {
src/styles/timeline.css:234: .rt-mode-option:hover .rt-document-bg {
src/styles/timeline.css:240: .rt-mode-option:hover .rt-mode-acronym-text {
src/styles/timeline.css:244: .rt-mode-option .rt-mode-acronym-text {
src/styles/timeline.css:259: .rt-mode-option .rt-active.rt-mode-acronym-text {
src/styles/timeline.css:266: .rt-mode-option .rt-mode-number-label {
src/styles/timeline.css:276: .rt-mode-option .rt-active {
src/styles/timeline.css:282: .rt-mode-option .rt-active.rt-mode-number-label {
src/styles/timeline.css:293: .rt-mode-title-text {
src/styles/timeline.css:311: .rt-shift-mode-button {
src/styles/timeline.css:316: .rt-shift-mode-button .rt-shift-button-bg {
src/styles/timeline.css:323: .rt-shift-mode-button .rt-shift-button-text {
src/styles/timeline.css:336: .rt-shift-mode-button:hover .rt-shift-button-bg {
src/styles/timeline.css:342: .rt-shift-mode-button:hover .rt-shift-button-text {
src/styles/timeline.css:347: .rt-alt-button:hover .rt-shift-button-bg {
src/styles/timeline.css:353: .rt-alt-button:hover .rt-shift-button-text {
src/styles/timeline.css:357: .rt-alt-button:active .rt-shift-button-bg {
src/styles/timeline.css:363: .rt-alt-button:active .rt-shift-button-text {
src/styles/timeline.css:368: .rt-shift-mode-active:not(.rt-alt-button) .rt-shift-button-bg {
src/styles/timeline.css:374: .rt-shift-mode-active:not(.rt-alt-button) .rt-shift-button-text {
src/styles/timeline.css:383: .radial-timeline-svg[data-shift-mode="active"] .rt-scene-group[data-item-type="Scene"] {
src/styles/timeline.css:388: .radial-timeline-svg[data-shift-mode="active"] .rt-scene-group[data-item-type="Scene"] .rt-scene-path {
src/styles/timeline.css:397: .radial-timeline-svg[data-shift-mode="active"] .rt-void-cell {
src/styles/timeline.css:403: .radial-timeline-svg[data-shift-mode="active"] .rt-number-square {
src/styles/timeline.css:410: .radial-timeline-svg[data-shift-mode="active"] .rt-number-text {
src/styles/timeline.css:419: .radial-timeline-svg[data-shift-mode="active"] .rt-scene-title-use {
src/styles/timeline.css:423: .radial-timeline-svg[data-shift-mode="active"] .rt-scene-title-use.rt-shift-active {
src/styles/timeline.css:427: .radial-timeline-svg[data-shift-mode="active"] .rt-number-square.rt-scene-is-open:not(.rt-shift-active) {
src/styles/timeline.css:432: .radial-timeline-svg[data-shift-mode="active"] .rt-number-text.rt-scene-is-open:not(.rt-shift-active) {
src/styles/timeline.css:438: .radial-timeline-svg[data-shift-mode="active"] .rt-number-square.rt-has-edits:not(.rt-shift-active) {
src/styles/timeline.css:446: .radial-timeline-svg[data-shift-mode="active"] .rt-number-text.rt-grade-C:not(.rt-shift-active) {
src/styles/timeline.css:454: .radial-timeline-svg[data-shift-mode="active"] .rt-scene-group[data-item-type="Scene"].rt-shift-locked {
src/styles/timeline.css:463: .radial-timeline-svg[data-shift-mode="active"] .rt-scene-group[data-item-type="Scene"] .rt-scene-path.rt-shift-locked {
src/styles/timeline.css:471: .radial-timeline-svg[data-shift-mode="active"] .rt-number-square.rt-shift-active {
src/styles/timeline.css:475: .radial-timeline-svg[data-shift-mode="active"] .rt-number-text.rt-shift-active {
src/styles/timeline.css:483: .radial-timeline-container .radial-timeline-svg[data-shift-mode="active"] .rt-number-text.rt-shift-active {
src/styles/timeline.css:490: .rt-shift-selected {
src/styles/timeline.css:496: .rt-elapsed-time-arc {
src/styles/timeline.css:500: .rt-elapsed-arc-path {
src/styles/timeline.css:507: .rt-elapsed-endpoint-marker {
src/styles/timeline.css:516: .rt-when-field-warning {
src/styles/timeline.css:520: .rt-when-field-warning rect {
src/styles/timeline.css:526: .rt-when-field-warning text {
src/styles/timeline.css:542: .radial-timeline-svg[data-shift-mode="alien"] .rt-void-cell {
src/styles/timeline.css:549: .radial-timeline-svg[data-shift-mode="alien"] .rt-number-square {
src/styles/timeline.css:555: .radial-timeline-svg[data-shift-mode="alien"] .rt-number-text {
src/styles/timeline.css:562: .radial-timeline-svg[data-shift-mode="alien"] .rt-number-square.rt-has-edits:not(.rt-shift-active) {
src/styles/timeline.css:572: .radial-timeline-svg[data-shift-mode="alien"] .rt-number-text.rt-grade-C:not(.rt-shift-active) {
src/styles/timeline.css:584: .radial-timeline-svg[data-shift-mode="alien"] .rt-month-spoke-line {
src/styles/timeline.css:589: .radial-timeline-svg[data-shift-mode="alien"] .rt-act-label {
src/styles/timeline.css:594: .radial-timeline-svg[data-shift-mode="alien"] .rt-month-label-outer:not(.rt-date-boundary) {
src/styles/timeline.css:602: .radial-timeline-svg[data-shift-mode="alien"] .rt-chronological-tick-minor {
src/styles/timeline.css:607: .radial-timeline-svg[data-shift-mode="alien"] .rt-subplot-ring-label-text {
src/styles/timeline.css:614: .radial-timeline-svg[data-shift-mode="alien"] .rt-scene-group[data-item-type="Scene"].rt-shift-locked {
src/styles/timeline.css:621: .radial-timeline-svg[data-shift-mode="alien"] .rt-scene-group[data-item-type="Scene"] .rt-scene-path.rt-shift-locked {
src/styles/timeline.css:628: .radial-timeline-svg[data-shift-mode="alien"].scene-hover .rt-number-square {
src/styles/timeline.css:634: .radial-timeline-svg[data-shift-mode="alien"].scene-hover .rt-number-text {
src/styles/timeline.css:642: .radial-timeline-svg[data-shift-mode="alien"] .rt-scene-group[data-item-type="Scene"] .rt-number-square.rt-shift-locked {
src/styles/timeline.css:650: .radial-timeline-svg[data-shift-mode="alien"] .rt-scene-group[data-item-type="Scene"] .rt-number-text.rt-shift-locked {
src/styles/timeline.css:656: .radial-timeline-svg[data-shift-mode="alien"] .rt-number-square.rt-shift-active {
src/styles/timeline.css:662: .radial-timeline-svg[data-shift-mode="alien"] .rt-number-text.rt-shift-active {
src/styles/timeline.css:668: .rt-alt-button.rt-shift-mode-active .rt-shift-button-bg {
src/styles/timeline.css:674: .rt-alt-button.rt-shift-mode-active .rt-shift-button-text {
src/styles/timeline.css:689: .radial-timeline-svg[data-runtime-view="true"] .rt-month-spoke-line.rt-act-boundary {
src/styles/timeline.css:696: .radial-timeline-svg[data-runtime-view="true"] .rt-void-cell {
src/styles/timeline.css:703: .radial-timeline-svg[data-runtime-view="true"] .rt-number-square {
src/styles/timeline.css:709: .radial-timeline-svg[data-runtime-view="true"] .rt-number-text {
src/styles/timeline.css:716: .radial-timeline-svg[data-runtime-view="true"] .rt-number-square.rt-has-edits {
src/styles/timeline.css:726: .radial-timeline-svg[data-runtime-view="true"] .rt-number-text.rt-grade-C {
src/styles/timeline.css:738: .radial-timeline-svg[data-runtime-view="true"] .rt-month-spoke-line {
src/styles/timeline.css:742: .radial-timeline-svg[data-runtime-view="true"] .rt-month-label {
src/styles/timeline.css:748: .radial-timeline-svg[data-runtime-view="true"] .rt-month-label-outer:not(.rt-date-boundary) {
src/styles/timeline.css:759: .radial-timeline-svg[data-runtime-view="true"] .rt-chronological-tick-minor {
src/styles/timeline.css:766: .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Scene"].rt-shift-locked {
src/styles/timeline.css:773: .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Scene"] .rt-scene-path.rt-shift-locked {
src/styles/timeline.css:780: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-duration-arc {
src/styles/timeline.css:785: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-duration-arc.rt-duration-arc-unparseable {
src/styles/timeline.css:790: .rt-runtime-button {
src/styles/timeline.css:794: .rt-runtime-button .rt-runtime-lucide-icon {
src/styles/timeline.css:800: .rt-runtime-button:hover .rt-runtime-icon-bg {
src/styles/timeline.css:804: .rt-runtime-button:hover .rt-runtime-lucide-icon {
src/styles/timeline.css:809: .rt-runtime-button.rt-runtime-mode-active .rt-runtime-icon-bg {
src/styles/timeline.css:813: .rt-runtime-button.rt-runtime-mode-active .rt-runtime-lucide-icon {
src/styles/timeline.css:821: .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Scene"] .rt-number-square.rt-shift-locked {
src/styles/timeline.css:829: .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Scene"] .rt-number-text.rt-shift-locked {
src/styles/timeline.css:835: .radial-timeline-svg[data-runtime-view="true"].scene-hover .rt-number-square {
src/styles/timeline.css:841: .radial-timeline-svg[data-runtime-view="true"].scene-hover .rt-number-text {
src/styles/timeline.css:847: .rt-runtime-display .rt-runtime-total {
src/styles/timeline.css:852: .rt-runtime-display.rt-runtime-missing {
src/styles/timeline.css:856: .rt-runtime-display.rt-runtime-missing:hover .rt-runtime-total {
src/styles/timeline.css:862: .rt-book-switcher {
src/styles/timeline.css:870: .rt-book-switcher__select {
src/styles/timeline.css:888: .rt-book-switcher__select:hover {
src/styles/timeline.css:893: .rt-book-switcher__select:disabled {
src/styles/timeline.css:899: .rt-book-switcher__books {
src/styles/timeline.css:906: .rt-book-switcher__icon {
src/styles/timeline.css:914: .rt-book-switcher__icon svg {
src/styles/timeline.css:919: .rt-book-switcher__books:hover .rt-book-switcher__icon {
src/styles/timeline.css:2178: .view-header.ert-timeline-header .rt-book-switcher {
src/styles/timeline.css:2211: .view-header.ert-timeline-header--narrow .rt-book-switcher__select {
src/styles/timeline.css:2219: .view-header.ert-timeline-header--narrower .rt-book-switcher__select {
```

### src/styles/scenes.css (77)

```
src/styles/scenes.css:1: .radial-timeline-container .rt-storybeat-title {
src/styles/scenes.css:15: .radial-timeline-svg.ert-scene-spotlight .rt-storybeat-title {
src/styles/scenes.css:19: .radial-timeline-svg.ert-scene-spotlight .rt-storybeat-title.rt-selected {
src/styles/scenes.css:28: .radial-timeline-svg[data-gossamer-mode="true"] .rt-scene-group[data-item-type="Beat"]:hover .rt-storybeat-title {
src/styles/scenes.css:61: .rt-number-square {
src/styles/scenes.css:74: .number-square-group.rt-drag-source .rt-number-square {
src/styles/scenes.css:80: .number-square-group.rt-drop-target .rt-number-square {
src/styles/scenes.css:91: .radial-timeline-svg[data-mode="narrative"].rt-dragging-outer .rt-void-cell[data-act] {
src/styles/scenes.css:97: .radial-timeline-svg[data-mode="narrative"] .rt-void-cell.rt-drop-target {
src/styles/scenes.css:106: .radial-timeline-svg[data-mode="narrative"] .rt-scene-group.rt-drag-source .rt-scene-path {
src/styles/scenes.css:112: .radial-timeline-svg[data-mode="narrative"] .rt-scene-group[data-draggable="true"] .rt-scene-path {
src/styles/scenes.css:117: .radial-timeline-svg[data-mode="narrative"].rt-dragging-outer .rt-scene-group[data-draggable="true"] .rt-scene-path {
src/styles/scenes.css:126: .rt-drag-reorder-indicator {
src/styles/scenes.css:132: .rt-drag-reorder-indicator.rt-visible {
src/styles/scenes.css:137: .rt-drag-reorder-indicator line {
src/styles/scenes.css:151: .radial-timeline-svg[data-shift-mode] .rt-drag-reorder-indicator.rt-visible {
src/styles/scenes.css:156: .rt-subplot-dominance-flags {
src/styles/scenes.css:160: .rt-subplot-dominance-flag {
src/styles/scenes.css:164: .rt-subplot-dominance-flag path {
src/styles/scenes.css:170: .rt-number-text {
src/styles/scenes.css:181: .rt-number-square.rt-scene-is-open.rt-non-selected {
src/styles/scenes.css:187: .rt-number-text.rt-scene-is-open.rt-non-selected {
src/styles/scenes.css:192: .rt-number-square.rt-missing-when {
src/styles/scenes.css:198: .rt-number-text.rt-missing-when {
src/styles/scenes.css:203: .rt-number-square.rt-selected {
src/styles/scenes.css:208: .rt-number-square.rt-scene-is-open.rt-selected {
src/styles/scenes.css:214: .rt-number-square.rt-selected:not(.rt-scene-is-open) {
src/styles/scenes.css:218: .rt-number-square.rt-non-selected {
src/styles/scenes.css:224: .rt-number-text.rt-selected {
src/styles/scenes.css:228: .rt-number-text.rt-non-selected {
src/styles/scenes.css:232: .rt-number-square.rt-scene-is-open {
src/styles/scenes.css:236: .rt-number-text.rt-scene-is-open {
src/styles/scenes.css:241: .rt-number-text.rt-scene-is-open.rt-selected {
src/styles/scenes.css:246: .rt-number-square.rt-search-result {
src/styles/scenes.css:251: .rt-number-square.rt-search-result.rt-scene-is-open.rt-non-selected {
src/styles/scenes.css:255: .rt-number-text.rt-search-result.rt-non-selected {
src/styles/scenes.css:259: .rt-number-text.rt-scene-is-open.rt-search-result.rt-non-selected {
src/styles/scenes.css:263: .rt-number-text.rt-scene-is-open.rt-search-result {
src/styles/scenes.css:268: .rt-number-square.rt-search-result.rt-selected {
src/styles/scenes.css:274: .rt-number-square.rt-has-edits {
src/styles/scenes.css:279: .rt-number-square.rt-has-edits.rt-search-result {
src/styles/scenes.css:283: .rt-number-square.rt-has-edits.rt-scene-is-open {
src/styles/scenes.css:287: .rt-number-square.rt-has-edits.rt-non-selected {
src/styles/scenes.css:291: .rt-number-square.rt-has-edits.rt-scene-is-open.rt-non-selected {
src/styles/scenes.css:296: .rt-number-text.rt-has-edits.rt-search-result.rt-selected {
src/styles/scenes.css:300: .rt-clear-search-btn {
src/styles/scenes.css:304: .rt-clear-search-btn:hover {
src/styles/scenes.css:308: .rt-clear-search-btn:hover circle {
src/styles/scenes.css:325: .rt-subplot-dominance-flag.is-shown path {
src/styles/scenes.css:331: .rt-subplot-dominance-flag.is-hidden path {
src/styles/scenes.css:342: .radial-timeline-svg.scene-hover .rt-subplot-dominance-flag {
src/styles/scenes.css:348: .rt-number-text.rt-grade-A:where(:not(.rt-scene-is-open)) {
src/styles/scenes.css:352: .rt-number-text.rt-grade-B:where(:not(.rt-scene-is-open)) {
src/styles/scenes.css:356: .rt-number-text.rt-grade-C:where(:not(.rt-scene-is-open)) {
src/styles/scenes.css:363: .rt-number-text.rt-non-selected.rt-grade-C {
src/styles/scenes.css:372: .rt-number-square.rt-grade-A:where(:not(.rt-scene-is-open, .rt-search-result, .rt-has-edits, .rt-missing-when, .rt-non-selected)) {
src/styles/scenes.css:376: .rt-number-square.rt-grade-B:where(:not(.rt-scene-is-open, .rt-search-result, .rt-has-edits, .rt-missing-when, .rt-non-selected)) {
src/styles/scenes.css:380: .rt-number-square.rt-grade-C:where(:not(.rt-scene-is-open, .rt-search-result, .rt-has-edits, .rt-missing-when, .rt-non-selected)) {
src/styles/scenes.css:385: .rt-number-square:is(.rt-grade-A, .rt-grade-B, .rt-grade-C):where(:not(.rt-scene-is-open, .rt-search-result, .rt-has-edits, .rt-missing-when, .rt-non-selected, .rt-selected)) {
src/styles/scenes.css:390: .rt-number-text:is(.rt-grade-A, .rt-grade-B, .rt-grade-C):where(:not(.rt-scene-is-open, .rt-search-result, .rt-has-edits, .rt-missing-when, .rt-non-selected)) {
src/styles/scenes.css:440: .rt-query-mark {
src/styles/scenes.css:444: .radial-timeline-svg[data-mode="chronologue"][data-shift-mode] .rt-query-mark {
src/styles/scenes.css:448: .rt-query-icon {
src/styles/scenes.css:453: .rt-query-icon > path:first-child {
src/styles/scenes.css:457: .rt-query-dot {
src/styles/scenes.css:1163: .radial-timeline-container[data-ert-preview="pinned"] [data-mode=narrative] .rt-scene-title.rt-selected {
src/styles/scenes.css:1199: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-backdrop-segment:not(:hover) {
src/styles/scenes.css:1203: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-backdrop-ring-background {
src/styles/scenes.css:1206: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-backdrop-overlap {
src/styles/scenes.css:1209: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-backdrop-border {
src/styles/scenes.css:1213: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-scene-group[data-item-type="Backdrop"]:not(:hover) .rt-backdrop-label {
src/styles/scenes.css:1219: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-scene-title-use.rt-non-selected {
src/styles/scenes.css:1227: .radial-timeline-svg.scene-hover:not([data-shift-mode]) .rt-scene-group[data-item-type="Backdrop"]:hover .rt-backdrop-label {
src/styles/scenes.css:1230: .radial-timeline-svg:not([data-shift-mode="active"]):not([data-shift-mode="alien"]) .rt-number-square.rt-search-result:not(.rt-non-selected) {
src/styles/scenes.css:1234: .radial-timeline-svg.scene-hover .rt-void-cell {
src/styles/scenes.css:1238: .radial-timeline-svg.scene-hover .rt-number-square.rt-non-selected {
src/styles/scenes.css:1241: .radial-timeline-svg.scene-hover .rt-number-text.rt-non-selected {
```

### src/styles/base.css (66)

```
src/styles/base.css:18: .rt-welcome-view {
src/styles/base.css:150: .rt-welcome-bg-icon {
src/styles/base.css:165: .rt-welcome-bg-icon svg {
src/styles/base.css:171: .rt-welcome-title {
src/styles/base.css:188: .rt-welcome-body {
src/styles/base.css:200: .rt-welcome-body p {
src/styles/base.css:311: .rt-welcome-cards {
src/styles/base.css:319: .rt-welcome-card {
src/styles/base.css:349: .rt-welcome-card-hero {
src/styles/base.css:358: .rt-welcome-card-detected {
src/styles/base.css:366: .rt-welcome-card::after {
src/styles/base.css:380: .rt-welcome-card-bg-icon {
src/styles/base.css:393: .rt-welcome-card-bg-icon svg {
src/styles/base.css:400: .rt-welcome-card-icon {
src/styles/base.css:411: .rt-welcome-card-icon svg {
src/styles/base.css:417: .rt-welcome-card-title {
src/styles/base.css:426: .rt-welcome-card-desc {
src/styles/base.css:435: .rt-welcome-card-secondary-row {
src/styles/base.css:440: .rt-welcome-card-edition {
src/styles/base.css:445: .rt-welcome-card-cta {
src/styles/base.css:459: .rt-welcome-card:is(:hover, :focus-visible) .rt-welcome-card-cta {
src/styles/base.css:463: .rt-welcome-card-pending {
src/styles/base.css:468: .rt-welcome-card-pending:is(:hover, :focus-visible) .rt-welcome-card-cta {
src/styles/base.css:473: .rt-welcome-card-secondary {
src/styles/base.css:495: .rt-welcome-links-wrapper {
src/styles/base.css:501: .rt-welcome-links {
src/styles/base.css:515: .rt-welcome-link-row {
src/styles/base.css:521: .rt-welcome-link-row::before {
src/styles/base.css:525: .rt-welcome-backup-notice {
src/styles/base.css:538: .rt-welcome-backup-icon {
src/styles/base.css:546: .rt-welcome-backup-icon .svg-icon {
src/styles/base.css:552: .rt-welcome-backup-text {
src/styles/base.css:558: .rt-welcome-backup-text strong {
src/styles/base.css:606: body.rt-modal-open .radial-timeline-container {
src/styles/base.css:611: body.rt-modal-open .radial-timeline-container * {
src/styles/base.css:616: .rt-loading-message {
src/styles/base.css:628: .rt-error-message {
src/styles/base.css:788: .rt-gossamer-runs-fo {
src/styles/base.css:792: .rt-gossamer-runs {
src/styles/base.css:820: .rt-gossamer-runs__controls {
src/styles/base.css:827: .rt-gossamer-runs .rt-gossamer-runs__button {
src/styles/base.css:859: .rt-gossamer-runs .rt-gossamer-runs__button > span {
src/styles/base.css:865: .rt-gossamer-runs .rt-gossamer-runs__button:hover {
src/styles/base.css:870: .rt-gossamer-runs .rt-gossamer-runs__button[data-state="latest"] {
src/styles/base.css:903: .rt-gossamer-runs__signals {
src/styles/base.css:910: .rt-gossamer-runs__signal {
src/styles/base.css:946: .rt-gossamer-runs__signal:active {
src/styles/base.css:953: .rt-gossamer-runs__signal.is-active {
src/styles/base.css:973: .rt-gossamer-runs .rt-gossamer-runs__controls .rt-gossamer-runs__signals .rt-gossamer-runs__signal[data-signal] > svg.svg-icon {
src/styles/base.css:990: .rt-gossamer-runs__empty {
src/styles/base.css:997: .rt-gossamer-runs__list {
src/styles/base.css:1005: .rt-gossamer-runs__list--inline {
src/styles/base.css:1009: .rt-gossamer-runs__divider {
src/styles/base.css:1016: .rt-gossamer-runs__checkbox-row {
src/styles/base.css:1026: .rt-gossamer-runs__checkbox-row > span {
src/styles/base.css:1032: .rt-gossamer-runs__checkbox-row input[type="checkbox"] {
src/styles/base.css:1044: .rt-measure-text {
src/styles/base.css:1054: .radial-timeline-container .rt-scene-path:not(.rt-backdrop-segment) {
src/styles/base.css:1062: .radial-timeline-container .rt-void-cell {
src/styles/base.css:1079: .radial-timeline-svg[data-subplot-alignment="sequence"] .rt-void-cell {
src/styles/base.css:1086: .rt-global-fade .rt-scene-path:not(.rt-selected):not(.rt-backdrop-segment) {
src/styles/base.css:1090: .rt-global-fade .rt-number-square:not(.rt-selected) {
src/styles/base.css:1096: .rt-global-fade .rt-number-text:not(.rt-selected) {
src/styles/base.css:1100: .radial-timeline-container .rt-scene-path.rt-non-selected:not(.rt-backdrop-segment) {
src/styles/base.css:1104: .radial-timeline-container .rt-scene-path.rt-scene-is-open.rt-non-selected:not(.rt-backdrop-segment) {
src/styles/base.css:1112: .rt-scene-title {
```

### src/styles/grid.css (44)

```
src/styles/grid.css:10: .rt-gossamer-layer {
src/styles/grid.css:14: .rt-gossamer-line {
src/styles/grid.css:21: .rt-gossamer-line.rt-gossamer-overlay {
src/styles/grid.css:27: .rt-gossamer-dot {
src/styles/grid.css:34: .rt-gossamer-dot.rt-gossamer-missing-data {
src/styles/grid.css:39: .rt-gossamer-dot.rt-gossamer-missing-data:hover {
src/styles/grid.css:47: .rt-gossamer-dot-historical.rt-hover {
src/styles/grid.css:52: .rt-gossamer-dot-historical {
src/styles/grid.css:56: .rt-gossamer-band {
src/styles/grid.css:63: .rt-gossamer-spoke {
src/styles/grid.css:74: .rt-gossamer-ideal-range {
src/styles/grid.css:82: .rt-gossamer-range-value {
src/styles/grid.css:97: .rt-gossamer-range-value.ert-hidden {
src/styles/grid.css:102: .rt-gossamer-score-text {
src/styles/grid.css:116: .rt-gossamer-score-text.rt-hover {
src/styles/grid.css:123: .rt-gossamer-score-text.rt-gossamer-missing-data {
src/styles/grid.css:127: .rt-gossamer-score-text.rt-gossamer-missing-data:hover {
src/styles/grid.css:131: .rt-gossamer-range-segment {
src/styles/grid.css:138: .rt-gossamer-range-segment.rt-in-range {
src/styles/grid.css:144: .rt-gossamer-range-segment.rt-above-range {
src/styles/grid.css:150: .rt-gossamer-range-segment.rt-below-range {
src/styles/grid.css:156: .rt-gossamer-spoke.rt-gossamer-spoke-hover {
src/styles/grid.css:162: .rt-gossamer-grid-spoke {
src/styles/grid.css:171: .rt-gossamer-grid-spoke.rt-act-boundary {
src/styles/grid.css:182: .radial-timeline-svg.scene-hover .rt-gossamer-grid-spoke {
src/styles/grid.css:199: .radial-timeline-svg.gossamer-hover .rt-gossamer-range-value:not(.ert-hidden) {
src/styles/grid.css:221: .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-month-spoke-line:not(.rt-inner-calendar-spoke) {
src/styles/grid.css:224: .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-number-squares .rt-number-square {
src/styles/grid.css:227: .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-scene-group[data-item-type="Beat"]:not(.rt-gossamer-hover) {
src/styles/grid.css:233: .theme-light .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-scene-group.rt-gossamer-hover .rt-storybeat-title {
src/styles/grid.css:236: .theme-light .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-gossamer-beat-outline.rt-hover {
src/styles/grid.css:239: .theme-light .radial-timeline-svg[data-gossamer-mode="true"].gossamer-hover .rt-gossamer-spoke.rt-gossamer-spoke-hover {
src/styles/grid.css:242: .radial-timeline-svg[data-shift-mode="active"] .rt-gossamer-grid-spoke.rt-act-boundary {
src/styles/grid.css:247: .radial-timeline-svg[data-shift-mode="alien"] .rt-gossamer-grid-spoke.rt-act-boundary {
src/styles/grid.css:254: .rt-scene-group[data-item-type="Beat"] .rt-scene-path {
src/styles/grid.css:261: .radial-timeline-svg[data-gossamer-mode="true"] .rt-scene-group[data-item-type="Beat"] .rt-scene-path {
src/styles/grid.css:270: .radial-timeline-svg[data-gossamer-mode="true"] .rt-scene-group.rt-gossamer-hover .rt-scene-path {
src/styles/grid.css:278: .radial-timeline-svg[data-gossamer-mode="true"] .rt-scene-group:not(.beats):not([data-item-type="Beat"]) .rt-scene-path {
src/styles/grid.css:284: .rt-gossamer-beat-outline {
src/styles/grid.css:348: .rt-grid-arrow {
src/styles/grid.css:353: .rt-grid-arrow.rt-grid-arrow-complete[data-stage="zero"] {
src/styles/grid.css:357: .rt-grid-arrow.rt-grid-arrow-complete[data-stage="author"] {
src/styles/grid.css:361: .rt-grid-arrow.rt-grid-arrow-complete[data-stage="house"] {
src/styles/grid.css:365: .rt-grid-arrow.rt-grid-arrow-complete[data-stage="press"] {
```

### src/styles/indicators.css (35)

```
src/styles/indicators.css:27: .rt-version-indicator {
src/styles/indicators.css:32: .rt-version-indicator:hover {
src/styles/indicators.css:36: .rt-version-hitarea {
src/styles/indicators.css:40: .rt-version-text {
src/styles/indicators.css:51: .rt-version-text.rt-version-number {
src/styles/indicators.css:55: .rt-version-indicator:hover .rt-version-text.rt-version-number {
src/styles/indicators.css:59: .rt-version-text.rt-version-action {
src/styles/indicators.css:63: .rt-version-indicator:hover .rt-version-text.rt-version-action {
src/styles/indicators.css:68: .rt-update-none .rt-version-text {
src/styles/indicators.css:72: .rt-update-none:hover .rt-version-text {
src/styles/indicators.css:77: .rt-update-minor {
src/styles/indicators.css:78: .rt-update-minor:hover {
src/styles/indicators.css:79: .rt-update-major {
src/styles/indicators.css:80: .rt-update-major:hover {
src/styles/indicators.css:81: .rt-update-settings {
src/styles/indicators.css:82: .rt-update-settings:hover {
src/styles/indicators.css:84: :is(.rt-update-minor, .rt-update-major, .rt-update-settings) .rt-version-text {
src/styles/indicators.css:89: .rt-version-bug-icon {
src/styles/indicators.css:98: .rt-update-none:hover .rt-version-bug-icon {
src/styles/indicators.css:104: .rt-version-alert-icon {
src/styles/indicators.css:112: :is(.rt-update-minor, .rt-update-major) .rt-version-alert-icon {
src/styles/indicators.css:116: :is(.rt-update-minor, .rt-update-major):hover .rt-version-alert-icon {
src/styles/indicators.css:120: .rt-update-settings .rt-version-settings-icon {
src/styles/indicators.css:125: .rt-update-settings:hover .rt-version-settings-icon {
src/styles/indicators.css:226: .radial-timeline-container .rt-estimate-tick-group {
src/styles/indicators.css:231: .radial-timeline-container .rt-estimate-hotspot {
src/styles/indicators.css:237: .radial-timeline-container .rt-estimate-tick-group:hover .estimated-date-dot {
src/styles/indicators.css:243: .radial-timeline-container .rt-target-hotspot {
src/styles/indicators.css:307: .radial-timeline-container .rt-target-tick-group {
src/styles/indicators.css:312: .radial-timeline-container .rt-target-tick-group:hover {
src/styles/indicators.css:342: .rt-apr-indicator {
src/styles/indicators.css:347: .rt-apr-indicator:hover {
src/styles/indicators.css:352: .rt-apr-indicator-text {
src/styles/indicators.css:365: .rt-apr-alert-icon {
src/styles/indicators.css:370: .rt-apr-indicator:hover .rt-apr-alert-icon {
```

### src/styles/chronologue-base.css (33)

```
src/styles/chronologue-base.css:4: .rt-chronologue-timeline-arc {
src/styles/chronologue-base.css:8: .rt-chronologue-timeline-arc line:not(.rt-elapsed-endpoint-marker) {
src/styles/chronologue-base.css:16: .rt-chronologue-warning .rt-scene-path {
src/styles/chronologue-base.css:23: .rt-chronological-tick.rt-tick-hidden {
src/styles/chronologue-base.css:29: .rt-elapsed-time-group {
src/styles/chronologue-base.css:33: .rt-elapsed-time-label {
src/styles/chronologue-base.css:45: .rt-chronologue-duration-ticks {
src/styles/chronologue-base.css:49: .rt-chronologue-duration-ticks .rt-duration-arc {
src/styles/chronologue-base.css:54: .rt-chronologue-duration-ticks .rt-duration-arc-overlap {
src/styles/chronologue-base.css:59: .rt-chronologue-duration-ticks .rt-duration-arc-unparseable {
src/styles/chronologue-base.css:64: .rt-chronologue-duration-ticks .rt-duration-arc-ongoing:not(.rt-duration-arc-overlap) {
src/styles/chronologue-base.css:70: .rt-discontinuity-marker {
src/styles/chronologue-base.css:85: .rt-compressed-gap-marker {
src/styles/chronologue-base.css:90: .radial-timeline-svg[data-shift-mode="active"] .rt-discontinuity-marker {
src/styles/chronologue-base.css:96: .rt-backdrop-ring {
src/styles/chronologue-base.css:100: .rt-backdrop-ring-background {
src/styles/chronologue-base.css:106: .rt-backdrop-micro-ring-background {
src/styles/chronologue-base.css:113: .rt-backdrop-border {
src/styles/chronologue-base.css:121: .radial-timeline-container .rt-backdrop-segment {
src/styles/chronologue-base.css:131: .radial-timeline-container .rt-backdrop-segment.rt-selected {
src/styles/chronologue-base.css:143: .radial-timeline-container .rt-backdrop-overlap {
src/styles/chronologue-base.css:157: .radial-timeline-container .rt-backdrop-ring:hover .rt-backdrop-overlap {
src/styles/chronologue-base.css:162: .rt-backdrop-label {
src/styles/chronologue-base.css:176: .rt-backdrop-label textPath {
src/styles/chronologue-base.css:181: .rt-scene-group[data-item-type="Backdrop"] defs path {
src/styles/chronologue-base.css:186: .rt-scene-group[data-item-type="Backdrop"]:hover .rt-backdrop-label {
src/styles/chronologue-base.css:195: .rt-backdrop-micro-ring {
src/styles/chronologue-base.css:205: .rt-backdrop-micro-ring.rt-tooltip-active {
src/styles/chronologue-base.css:210: .rt-backdrop-micro-outer {
src/styles/chronologue-base.css:215: .rt-backdrop-micro-arc {
src/styles/chronologue-base.css:222: .rt-backdrop-micro-outer:hover .rt-backdrop-micro-arc {
src/styles/chronologue-base.css:226: .rt-backdrop-micro-outer.rt-tooltip-active .rt-backdrop-micro-arc {
src/styles/chronologue-base.css:230: .rt-backdrop-micro-tick {
```

### src/styles/runtime-view.css (26)

```
src/styles/runtime-view.css:4: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-backdrop-ring-background {
src/styles/runtime-view.css:9: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-backdrop-micro-ring-background {
src/styles/runtime-view.css:14: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-backdrop-border {
src/styles/runtime-view.css:19: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-backdrop-label {
src/styles/runtime-view.css:24: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-backdrop-segment {
src/styles/runtime-view.css:31: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-scene-group[data-item-type="Backdrop"] * {
src/styles/runtime-view.css:36: .radial-timeline-container .radial-timeline-svg[data-runtime-view="true"] .rt-backdrop-micro-tick {
src/styles/runtime-view.css:43: .radial-timeline-svg[data-runtime-view="true"] .rt-elapsed-arc-path {
src/styles/runtime-view.css:48: .radial-timeline-svg[data-runtime-view="true"] .rt-elapsed-endpoint-marker {
src/styles/runtime-view.css:53: .radial-timeline-svg[data-runtime-view="true"] .rt-elapsed-time-label {
src/styles/runtime-view.css:60: .rt-runtime-tick-label {
src/styles/runtime-view.css:72: .radial-timeline-container .radial-timeline-svg .rt-runtime-tick-mark {
src/styles/runtime-view.css:78: .rt-runtime-button.rt-runtime-no-data .rt-runtime-icon-bg {
src/styles/runtime-view.css:83: .rt-runtime-button.rt-runtime-no-data .rt-runtime-lucide-icon {
src/styles/runtime-view.css:87: .rt-runtime-button.rt-runtime-no-data:hover .rt-runtime-icon-bg {
src/styles/runtime-view.css:92: .rt-runtime-button.rt-runtime-no-data:hover .rt-runtime-lucide-icon {
src/styles/runtime-view.css:98: .rt-runtime-overlay {
src/styles/runtime-view.css:102: .rt-runtime-arcs .rt-duration-arc {
src/styles/runtime-view.css:109: .rt-runtime-arcs .rt-duration-arc.rt-duration-arc-unparseable {
src/styles/runtime-view.css:113: .rt-runtime-outer-label {
src/styles/runtime-view.css:123: .rt-runtime-outer-label-first {
src/styles/runtime-view.css:128: .rt-runtime-outer-label-last {
src/styles/runtime-view.css:135: .radial-timeline-svg[data-runtime-view="true"] .rt-act-label {
src/styles/runtime-view.css:142: .radial-timeline-svg[data-runtime-view="true"] .rt-storybeat-title {
src/styles/runtime-view.css:182: .rt-runtime-icon-wrapper {
src/styles/runtime-view.css:191: .rt-runtime-icon-wrapper .rt-runtime-lucide-icon {
```

### src/styles/drag.css (16)

```
src/styles/drag.css:1: .rt-drop-target-arc {
src/styles/drag.css:11: .rt-drop-target-tick.ert-hidden {
src/styles/drag.css:17: .rt-drop-target-tick {
src/styles/drag.css:25: .rt-number-square.rt-drop-target {
src/styles/drag.css:30: .rt-scene-path.rt-drop-target {
src/styles/drag.css:40: .radial-timeline-svg .rt-scene-group[data-subplot-draggable="true"] .rt-scene-path {
src/styles/drag.css:44: .radial-timeline-svg.rt-dragging-subplot .rt-scene-group[data-subplot-draggable="true"] .rt-scene-path {
src/styles/drag.css:49: .radial-timeline-svg.rt-dragging-subplot .rt-void-cell[data-ring] {
src/styles/drag.css:55: .radial-timeline-svg.rt-dragging-subplot .rt-scene-group.rt-drag-source .rt-scene-path {
src/styles/drag.css:63: .radial-timeline-svg .rt-membership-ring-outline {
src/styles/drag.css:67: .radial-timeline-svg .rt-membership-ring-outline path {
src/styles/drag.css:71: .radial-timeline-svg .rt-membership-ring-halo {
src/styles/drag.css:76: .radial-timeline-svg .rt-membership-ring-line {
src/styles/drag.css:82: .rt-drag-membership-preview {
src/styles/drag.css:98: .rt-drag-membership-preview-action {
src/styles/drag.css:103: .rt-drag-membership-preview-detail {
```

### src/styles/pulse.css (13)

```
src/styles/pulse.css:2: .rt-gossamer-beat-outline.rt-hover {
src/styles/pulse.css:359: .ert-ui.ert-scope--modal .ert-layout-visual-features {
src/styles/pulse.css:1612: .rt-tooltip {
src/styles/pulse.css:1642: .rt-tooltip.rt-visible {
src/styles/pulse.css:1647: .rt-tooltip.rt-tooltip--card {
src/styles/pulse.css:1654: .rt-tooltip__name {
src/styles/pulse.css:1660: .rt-tooltip__body {
src/styles/pulse.css:1664: .rt-tooltip.rt-tooltip-tone-empty {
src/styles/pulse.css:1669: .rt-tooltip::after {
src/styles/pulse.css:1678: .rt-tooltip.rt-placement-bottom::after {
src/styles/pulse.css:1686: .rt-tooltip.rt-placement-top::after {
src/styles/pulse.css:1694: .rt-tooltip.rt-placement-right::after {
src/styles/pulse.css:1702: .rt-tooltip.rt-placement-left::after {
```

### src/styles/chronologue-shift.css (10)

```
src/styles/chronologue-shift.css:3: .radial-timeline-svg[data-shift-mode="active"] .rt-backdrop-ring {
src/styles/chronologue-shift.css:7: .radial-timeline-svg[data-shift-mode="active"] .rt-backdrop-ring-background {
src/styles/chronologue-shift.css:11: .radial-timeline-svg[data-shift-mode="active"] .rt-backdrop-micro-ring-background {
src/styles/chronologue-shift.css:15: .radial-timeline-svg[data-shift-mode="active"] .rt-backdrop-border {
src/styles/chronologue-shift.css:19: .radial-timeline-svg[data-shift-mode="active"] .rt-backdrop-label {
src/styles/chronologue-shift.css:24: .radial-timeline-svg[data-shift-mode="active"] .rt-backdrop-segment {
src/styles/chronologue-shift.css:30: .radial-timeline-container .radial-timeline-svg[data-shift-mode="active"] .rt-backdrop-segment:hover {
src/styles/chronologue-shift.css:35: .radial-timeline-svg[data-shift-mode="active"] .rt-scene-group[data-item-type="Backdrop"]:hover .rt-backdrop-label {
src/styles/chronologue-shift.css:40: .radial-timeline-svg[data-shift-mode="active"] .rt-scene-group[data-item-type="Backdrop"] * {
src/styles/chronologue-shift.css:45: .radial-timeline-svg[data-shift-mode="active"] .rt-backdrop-micro-tick {
```

### src/styles/chronologue-alt.css (7)

```
src/styles/chronologue-alt.css:4: .radial-timeline-svg[data-shift-mode="alien"] .rt-backdrop-ring-background {
src/styles/chronologue-alt.css:9: .radial-timeline-svg[data-shift-mode="alien"] .rt-backdrop-micro-ring-background {
src/styles/chronologue-alt.css:14: .radial-timeline-svg[data-shift-mode="alien"] .rt-backdrop-border {
src/styles/chronologue-alt.css:19: .radial-timeline-svg[data-shift-mode="alien"] .rt-backdrop-label {
src/styles/chronologue-alt.css:24: .radial-timeline-svg[data-shift-mode="alien"] .rt-backdrop-segment {
src/styles/chronologue-alt.css:31: .radial-timeline-svg[data-shift-mode="alien"] .rt-scene-group[data-item-type="Backdrop"] * {
src/styles/chronologue-alt.css:36: .radial-timeline-svg[data-shift-mode="alien"] .rt-backdrop-micro-tick {
```

### src/styles/time-references.css (6)

```
src/styles/time-references.css:54: .ert-has-reference-selection :is(.rt-number-square, .rt-number-text).ert-reference-other-scene {
src/styles/time-references.css:55: .ert-has-reference-selection .rt-scene-group.ert-reference-source-scene .rt-scene-path {
src/styles/time-references.css:58: .ert-has-reference-selection .rt-scene-group.ert-reference-destination-scene .rt-scene-path {
src/styles/time-references.css:63: .ert-time-reference.rt-non-selected {
src/styles/time-references.css:65: .ert-time-reference-connector.rt-non-selected {
src/styles/time-references.css:69: .ert-time-reference.rt-non-selected .ert-time-reference-range {
```

### src/styles/character-lanes.css (2)

```
src/styles/character-lanes.css:52: .ert-character-lane.rt-non-selected .ert-character-lane-mark {
src/styles/character-lanes.css:56: .ert-character-lane-name.rt-non-selected {
```

### src/styles/features/onboarding.css (1)

```
src/styles/features/onboarding.css:52: .ert-ui .ert-onb-topbar {
```

### src/styles/features/templates.css (1)

```
src/styles/features/templates.css:419: .ert-ui.ert-scope--settings .ert-prop-row__icon button.ert-prop-row__iconBtn:not(.ert-pillBtn):not(.ert-iconBtn):not(.ert-swatch) {
```

### src/styles/inquiry.css (1)

```
src/styles/inquiry.css:1766: body.rt-modal-open .ert-inquiry-svg {
```
