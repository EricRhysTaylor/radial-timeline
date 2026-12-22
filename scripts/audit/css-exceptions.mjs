// Reviewed by file and full declaration. Keep the reason with the entry.
// New literals need a design reason even if another warning disappears.
export const reviewedLiterals = {
    // The standalone article and print view share page margins, vertical rhythm and light/dark stale badges.
    "briefing.css": [
        ".ert-briefing-shell { padding: 26px var(--size-4-10) var(--size-4-18) }",
        ".ert-briefing-modal .ert-briefing-header { margin-inline: -20px }",
        ".ert-briefing-hero { padding: 68px 0 28px }",
        ".ert-briefing-meta { margin-top: 22px }",
        ".ert-briefing-stale-badge { color: var(--ert-briefing-stale-fg, #9a3412) }",
        "[data-ert-briefing-theme=\"dark\"] .ert-briefing-stale-badge { color: #fbbf24 }",
        ".ert-briefing-section { padding-top: 36px }",
        ".ert-briefing-section + .ert-briefing-section { margin-top: 40px }",
        ".ert-briefing-summary-label { margin-bottom: 12px }",
        ".ert-briefing-paragraph + .ert-briefing-paragraph { margin-top: 16px }",
        ".ert-briefing-group { margin-top: 20px }",
        ".ert-briefing-group + .ert-briefing-group { margin-top: 30px }",
        ".ert-briefing-finding-meta + .ert-briefing-paragraph { margin-top: 16px }",
        ".ert-briefing-source-meta { margin-top: 8px }",
        ".ert-briefing-note-label-row { margin-bottom: 12px }",
        ".ert-briefing-shell { padding: 22px var(--size-4-5) 42px }",
    ],
    // Neutral SVG backdrop before the renderer supplies a subplot color.
    "chronologue-base.css": [
        ".radial-timeline-container .rt-backdrop-segment { fill: #cccccc }",
    ],
    // Room for the native select arrow on both sides.
    "designer-panel.css": [
        ".ert-designer-filter-menu select { padding-inline: 26px }",
    ],
    // Original path accent when the host supplies no interactive accent.
    "drag.css": [
        ".rt-scene-path.rt-drop-target { stroke: var(--interactive-accent, #5e81ff) }",
    ],
    // One-pixel tab seams and the legacy banner fallback when padding is unavailable.
    "features/beat-system.css": [
        ".ert-ui.ert-scope--settings .ert-mini-tabs { margin-bottom: -1px }",
        ".ert-ui.ert-scope--settings button.ert-mini-tab:not(.ert-pillBtn):not(.ert-iconBtn):not(.ert-swatch) + button.ert-mini-tab:not(.ert-pillBtn):not(.ert-iconBtn):not(.ert-swatch) { margin-left: -1px }",
        ".ert-ui.ert-scope--settings .ert-beat-tier-banner { padding-bottom: var(--ert-pad-sm, 6px) }",
    ],
    // Topbar close button and scene status icon clearance.
    "features/onboarding.css": [
        ".ert-ui .ert-onb-topbar { padding-right: 28px }",
        ".ert-ui .ert-onb-scene__status { padding: var(--ert-gap-xs) var(--ert-pad-cozy) var(--ert-pad-sm) calc(var(--ert-pad-cozy) + 28px) }",
    ],
    // Chart ink fallbacks, Gossamer range colors and the neutral beat fill preserve the plotted scale.
    "grid.css": [
        ".center-key-text { fill: var(--text-normal, #333333) }",
        ".rt-gossamer-range-segment.rt-in-range { stroke: #00AA00 }",
        ".rt-gossamer-range-segment.rt-above-range { stroke: #CC00CC }",
        ".rt-gossamer-range-segment.rt-below-range { stroke: #AA0000 }",
        ".rt-scene-group:is(.beats, [data-item-type=\"Beat\"]) .rt-scene-path { fill: #f5f5f5 }",
        ".rt-grid-arrow { color: var(--text-muted, #666666) }",
    ],
    // Debug stroke, cache tint, zone fallbacks, warm dossier inks, error fallback and select-arrow clearance.
    "inquiry.css": [
        ".ert-inquiry-debug-frame { stroke: #ff3cff }",
        ".ert-inquiry-minimap[data-reuse-state=\"warm\"] .ert-inquiry-minimap-tokencap-cached { fill: color-mix(in srgb, var(--ert-inquiry-ai-success) 96%, #f0fff4 4%) }",
        ".ert-inquiry-cc-legend-bg { fill: var(--background-primary, #1e1e1e) }",
        ".inq-zone-segment-path { stroke: var(--ert-inquiry-zone-stroke, #d6c3ad) }",
        ".ert-inquiry-svg.is-running .inq-zone-segment-path { fill: #8a8a8a }",
        ".ert-inquiry-svg text.ert-inquiry-scene-dossier-anchor { fill: color-mix(in srgb, var(--text-normal) 84%, #f1dcc2) }",
        ".ert-inquiry-scene-dossier-divider { stroke: color-mix(in srgb, var(--text-muted) 66%, #e8c9a6) }",
        ".ert-inquiry-svg text.ert-inquiry-scene-dossier-body--secondary { fill: color-mix(in srgb, var(--text-normal) 72%, #d9b489) }",
        ".ert-inquiry-svg text.ert-inquiry-scene-dossier-footer { fill: color-mix(in srgb, var(--text-muted) 72%, #d2ae87) }",
        ".ert-inquiry-svg text.ert-inquiry-scene-dossier-source { fill: color-mix(in srgb, var(--text-muted) 56%, #bf9b72) }",
        ".ert-inquiry-finding-section.is-citation-evidence-compromised, .ert-inquiry-finding-head.is-citation-evidence-compromised, .ert-inquiry-finding-meta.is-citation-evidence-compromised { fill: var(--text-error, #e06666) }",
        ".ert-ui.ert-scope--settings .ert-settings-inquiry-root select.ert-settings-inquiry-classSelect { padding: 0 22px 0 var(--ert-pad-xs) }",
    ],
    // Mirrored tag offsets on opposite sides of the planetary clock.
    "planet-time.css": [
        ".ert-planet-time__tag { margin-left: 5px }",
        ".ert-planet-time__tag.is-left { margin-left: -5px }",
    ],
    // Pulse progress gradient endpoints and nested success and error fallbacks for export controls.
    "pulse.css": [
        ".ert-pulse-progress-bar { background: linear-gradient(90deg, var(--ert-color-amber), #ff5e00) }",
        ".ert-pulse-progress-bar.ert-progress-complete { background: linear-gradient(90deg, #31d47b, #0fb069) }",
        ".ert-error-text { color: var(--text-error, var(--color-red, #ff6b6b)) }",
        ".ert-manuscript-template-warning.ert-warning-info .ert-warning-icon, .ert-success-text { color: var(--text-success, var(--color-green, #6ddccf)) }",
    ],
    // Flag alignment, legend correction and Canvas labels rendered outside the panel token scope.
    "rt-ui.css": [
        // The 44px mobile touch target occupies 10px in the bar, with 17px overhang on each side.
        ".is-mobile .ert-story-navigator input.ert-story-navigator__slider { margin-block: -17px }",
        ".ert-ui.ert-scope--settings .ert-ai-local-models-country { padding: 0 var(--ert-pad-cozy) 0 9px }",
        ".ert-ui.ert-scope--settings .ert-ai-local-llm-model-legend { margin-top: -2px }",
        ".ert-story-act-label__description { margin-top: 2px }",
        ".ert-story-act-heading .markdown-rendered h1::before, .ert-story-act-heading--bold .markdown-rendered p:first-child::before { margin-right: 12px }",
    ],
    // Offset aligns the past marker with the clock.
    "scene-time-header.css": [
        ".ert-scene-time__past { margin-inline-start: calc(3px - var(--size-4-2)) }",
    ],
    // The reading rail also renders outside the editor gutter token scope.
    "scene-time-ruler.css": [
        ".ert-time-key-tick { margin-left: 6px }",
    ],
    // Search panel bottom inset aligns with the header control.
    "timeline.css": [
        ".ert-timeline-search-panel { padding: var(--size-4-2) var(--ert-gap-cozy) 9px }",
    ],
    // Header button clearances, Outline indentation, overlapping portraits and slider thumb centering.
    "timetable.css": [
        ".ert-timetable-panels__header { padding-right: 24px }",
        ".ert-timetable .ert-timetable-panels:not(.is-outline):not(.is-small) .is-scene .ert-timetable-panels__header { padding-right: 40px }",
        ".ert-canvas-story-card__art + .ert-canvas-story-card__art { margin-inline-start: -8px }",
        ".ert-timetable .is-outline .ert-timetable-panels__header { padding-inline-start: 40px }",
        ".ert-timetable .is-outline :is(.ert-timetable-panels__synopsis, .ert-timetable-panels__preview, .ert-timetable-panels__purpose, .ert-timetable__drawer-toggle, .ert-timetable__drawer-row) { margin-inline-start: 40px }",
        ".ert-panel-focus-vertical input[type=\"range\"]::-webkit-slider-thumb, .ert-panel-focus-vertical input[type=\"range\"]:is(:hover, :active)::-webkit-slider-thumb { margin-left: -7px }",
    ],
    // Child indentation follows the contents tree connector.
    "writing-studio.css": [
        ".ert-studio__toc--children { margin-inline-start: 11px }",
    ],
};

// Existing renderer hooks and older UI names. Do not grant a whole prefix.
export const legacyHooks = {
    "base.css": `rt-backdrop-segment rt-drag-membership-preview rt-error-message rt-font-scale-large
        rt-font-scale-normal rt-global-fade rt-gossamer-runs rt-gossamer-runs-fo rt-gossamer-runs__button
        rt-gossamer-runs__checkbox-row rt-gossamer-runs__controls rt-gossamer-runs__divider
        rt-gossamer-runs__empty rt-gossamer-runs__list rt-gossamer-runs__signal rt-gossamer-runs__signal-icon
        rt-gossamer-runs__signals rt-loading-message rt-measure-text rt-modal-open rt-non-selected
        rt-number-square rt-number-text rt-scene-is-open rt-scene-path rt-scene-title rt-selected rt-tooltip
        rt-void-cell rt-welcome-backup-icon rt-welcome-backup-notice rt-welcome-backup-text
        rt-welcome-bg-icon rt-welcome-body rt-welcome-card rt-welcome-card-bg-icon rt-welcome-card-cta
        rt-welcome-card-desc rt-welcome-card-detected rt-welcome-card-edition rt-welcome-card-hero
        rt-welcome-card-icon rt-welcome-card-pending rt-welcome-card-secondary rt-welcome-card-secondary-row
        rt-welcome-card-title rt-welcome-cards rt-welcome-link-row rt-welcome-links rt-welcome-links-wrapper
        rt-welcome-title rt-welcome-view`,
    "character-lanes.css": `rt-non-selected`,
    "chronologue-alt.css": `rt-backdrop-border rt-backdrop-label rt-backdrop-micro-ring rt-backdrop-micro-ring-background
        rt-backdrop-micro-tick rt-backdrop-ring-background rt-backdrop-segment`,
    "chronologue-base.css": `rt-backdrop-border rt-backdrop-label rt-backdrop-micro-arc rt-backdrop-micro-outer
        rt-backdrop-micro-ring rt-backdrop-micro-ring-background rt-backdrop-micro-tick rt-backdrop-overlap
        rt-backdrop-ring rt-backdrop-ring-background rt-backdrop-segment rt-chronological-tick
        rt-chronologue-duration-ticks rt-chronologue-timeline-arc rt-compressed-gap-marker
        rt-discontinuity-marker rt-duration-arc rt-duration-arc-overlap rt-elapsed-time-label rt-runtime-arcs
        rt-scene-group rt-selected rt-tick-hidden rt-tooltip-active`,
    "chronologue-shift.css": `rt-backdrop-border rt-backdrop-label rt-backdrop-micro-ring rt-backdrop-micro-ring-background
        rt-backdrop-micro-tick rt-backdrop-ring rt-backdrop-ring-background rt-backdrop-segment
        rt-scene-group`,
    "drag.css": `rt-drag-membership-preview rt-drag-membership-preview-action rt-drag-membership-preview-detail
        rt-drag-source rt-dragging-outer rt-dragging-subplot rt-drop-target rt-drop-target-arc
        rt-drop-target-tick rt-membership-ring-halo rt-membership-ring-line rt-membership-ring-outline
        rt-scene-group rt-scene-path rt-void-cell`,
    "grid.css": `rt-above-range rt-act-label rt-below-range rt-gossamer-band rt-gossamer-beat-outline
        rt-gossamer-dot-historical rt-gossamer-hover rt-gossamer-ideal-range rt-gossamer-layer
        rt-gossamer-line rt-gossamer-missing-data rt-gossamer-overlay rt-gossamer-range-segment
        rt-gossamer-range-value rt-gossamer-score-text rt-gossamer-spoke rt-gossamer-spoke-hover
        rt-grid-arrow rt-grid-arrow-complete rt-hover rt-in-range rt-inner-calendar-spoke rt-month-spoke-line
        rt-number-square rt-number-squares rt-scene-group rt-scene-path rt-storybeat-title
        rt-subplot-dominance-flags rt-void-cell`,
    "indicators.css": `rt-apr-alert-icon rt-apr-indicator rt-apr-indicator-text rt-estimate-hotspot rt-estimate-tick-group
        rt-target-hotspot rt-target-tick-group rt-update-major rt-update-minor rt-update-none
        rt-update-settings rt-version-action rt-version-alert-icon rt-version-bug-icon rt-version-hitarea
        rt-version-indicator rt-version-number rt-version-settings-icon rt-version-text`,
    "inquiry.css": `rt-modal-open`,
    "pulse.css": `rt-placement-bottom rt-placement-left rt-placement-right rt-placement-top rt-tooltip rt-tooltip--card
        rt-tooltip-tone-empty rt-tooltip__name rt-visible`,
    "runtime-view.css": `rt-act-label rt-backdrop-border rt-backdrop-label rt-backdrop-micro-ring
        rt-backdrop-micro-ring-background rt-backdrop-micro-tick rt-backdrop-ring-background
        rt-backdrop-segment rt-chronologue-duration-ticks rt-duration-arc rt-duration-arc-unparseable
        rt-elapsed-arc-path rt-elapsed-endpoint-marker rt-elapsed-time-label rt-runtime-arcs
        rt-runtime-button rt-runtime-icon-bg rt-runtime-icon-wrapper
        rt-runtime-lucide-icon rt-runtime-missing rt-runtime-mode-active rt-runtime-no-data
        rt-runtime-outer-label rt-runtime-outer-label-first rt-runtime-outer-label-last rt-runtime-tick-label
        rt-runtime-tick-mark rt-runtime-total rt-scene-group rt-storybeat-title`,
    "scenes.css": `rt-backdrop-border rt-backdrop-label rt-backdrop-overlap rt-backdrop-ring-background
        rt-backdrop-segment rt-drag-reorder-indicator rt-dragging-outer rt-dragging-subplot rt-global-fade
        rt-gossamer-hover rt-grade-A rt-grade-B rt-grade-C rt-has-edits rt-missing-when rt-non-selected
        rt-number-square rt-number-text rt-query-dot rt-query-icon rt-query-mark rt-scene-group
        rt-scene-is-open rt-scene-path rt-scene-title rt-scene-title-use rt-search-result rt-selected
        rt-storybeat-title rt-subplot-dominance-flag rt-subplot-dominance-flags rt-visible rt-void-cell`,
    "time-references.css": `rt-non-selected rt-number-square rt-number-text rt-scene-group rt-scene-path`,
    "timeline.css": `rt-act-boundary rt-act-label rt-active rt-alt-button rt-chronological-tick
        rt-chronological-tick-major rt-chronological-tick-minor rt-date-away rt-date-boundary rt-date-first
        rt-date-last rt-document-bg rt-elapsed-arc-path rt-elapsed-endpoint-marker rt-grade-A rt-grade-B
        rt-grade-C rt-has-edits rt-mode-acronym-text rt-mode-number-label rt-mode-option
        rt-mode-selector-grid rt-mode-title-text rt-month-label rt-month-label-outer rt-month-spoke-line
        rt-non-selected rt-number-square rt-number-text rt-scene-group rt-scene-is-open rt-scene-path
        rt-scene-title-use rt-shift-active rt-shift-button-bg rt-shift-button-text rt-shift-hover
        rt-shift-locked rt-shift-mode-active rt-shift-mode-button rt-shift-selected
        rt-subplot-ring-label-text rt-timetable-linked rt-void-cell`,
};
