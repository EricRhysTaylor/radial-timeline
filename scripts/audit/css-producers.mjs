// CSS without a literal TypeScript spelling. Keep variants finite and tied to a
// specific emitter. A template like is-${state} elsewhere proves nothing here.
// Paths are relative to src. Each tuple lists the emitter, prefix and suffixes.
const families = [
    ['ai/activity/HistoryPanel', 'is-', 'rest run'],
    ['renderer/apr/AprRenderer', 'apr-', 'small medium large'],
    ['renderer/components/VersionIndicator', 'rt-update-', 'none minor major settings'],
    ['renderer/components/Progress', 'estimate-stage-', 'Zero Author House Press'],
    ['renderer/components/Progress', 'estimate-', 'warn late stalled'],
    ['renderer/components/ProgressTicks', 'target-stage-', 'zero author house press'],
    ['renderer/components/NumberSquares', 'rt-grade-', 'A B C'],
    ['view/TimeLineView', 'is-progress-', Array.from({ length: 21 }, (_, i) => i * 5).join(' ')],
    ['communityShare/communityMailbox', 'is-', 'awaiting'],
    ['ui/planetIcon', 'ert-look--', 'earth-like desert airless-moon lava water ice gas-giant'],
    ['ui/ErtModal', 'ert-modal-tag--', 'warn ok'],
    ['sceneTime/timeStrip', 'ert-time-', 'detected manual confirmed uncertain backward excluded conflict'],
    ['timetable/TimetableView', 'is-', 'late soon unclassed other-class beat small large'],
    ['timetable/PanelFocusModal', 'ert-panel-focus-', 'horizontal vertical'],

    ['inquiry/briefing/InquiryBriefingArticle', 'ert-briefing-nav--', 'bottom'],
    ['inquiry/briefing/InquiryBriefingArticle', 'ert-briefing-nav-link--', 'next'],
    ['inquiry/briefing/InquiryBriefingArticle', 'is-', 'setup pressure payoff'],
    ['inquiry/briefing/InquiryBriefingArticle', 'ert-briefing-quote--', 'single double'],
    ['inquiry/briefing/inquiryBriefingRenderer', 'is-zone-', 'setup pressure payoff'],
    ['inquiry/briefing/inquiryBriefingRenderer', 'ert-inquiry-briefing-status--', 'saved unsaved error simulated'],
    ['inquiry/components/InquiryGlyph', 'inq-zone-segment-wrap--', 'setup pressure payoff'],
    ['inquiry/components/InquiryGlyph', 'inq-zone-dot--', 'setup pressure payoff'],
    ['inquiry/components/InquiryGlyph', 'ert-inquiry-ring--', 'depth flow'],
    ['inquiry/InquiryView', 'is-role-', 'target'],
    ['inquiry/engine/inquiryEngineRenderer', 'is-ttl-', 'soon expiring fresh'],
    ['inquiry/engine/inquiryEngineRenderer', 'is-', 'on-confirmed on-missing on-pending on-unavailable'],
    ['inquiry/dom/inquiryTitleBar', 'ert-inquiry-titlebar-', 'scope engine help ask-all briefing'],

    ['settings/sections/AiCredentialPanel', 'is-', 'not_configured rejected network_blocked'],
    ['settings/sections/AiLocalLlmModelPills', 'ert-ai-tier--', '0 1 2 3 4'],
    ['settings/sections/BeatPropertiesSection', 'ert-preview-status--', 'success warning muted'],
    ['settings/sections/BeatPropertiesSection', 'ert-beat-act-item--', 'success warning'],
    ['settings/sections/BeatPropertiesSection', 'ert-custom-beat-row--', 'synced misaligned out-of-sequence duplicate'],
    ['settings/propertyRows', 'ert-prop-row--', 'header'],
    ['settings/sections/scene/ScenePropertiesSection', 'ert-prop-row--', 'warning critical info'],
    ['settings/propertyRows', 'ert-migrate-btn--', 'warning critical info'],
    ['settings/sections/inquiry/questionLibrary', 'ert-settings-inquiry-', 'setup pressure payoff'],
    ['settings/sections/InquirySection', 'ert-settings-inquiry-tierCard--', 'empty sketchy medium substantive'],
    ['settings/coreNotifications', 'ert-notification__icon--', 'info warning critical'],
    ['settings/sections/scene/SceneNormalizerSection', 'ert-audit-health--', 'clean mixed needs-attention critical unsafe'],
    ['settings/sections/scene/SceneNormalizerSection', 'ert-audit-chip--', 'critical unsafe missing extra warning suspicious drift'],
    ['settings/sections/scene/SceneNormalizerSection', 'ert-audit-note-pill--', 'missing critical unsafe extra drift suspicious'],
    ['settings/sections/GoalsSessionsSection', 'ert-goals-stat-card--', 'met missed'],
    ['settings/sections/GoalsSessionsSection', 'ert-goals-stat--', 'accent interactive goal warning'],
    ['settings/sections/CommunityTimelineBlock', 'ert-community-timeline-', 'note sent'],

    ['modals/ManuscriptOptionsModal', 'is-status-', 'success'],
    ['modals/DesignedStyleWizardModal', 'ert-style-wizard__preset-page-tick--', 'top bottom left right'],
    ['modals/WritingSessionCompletionModal', 'is-', 'positive negative'],
    ['modals/ImportTemplateModal', 'ert-import-template-stepHero--', 'ready blocked'],
    ['modals/TimelineAuditModal', 'ert-timeline-audit-finding-shell--', 'contradiction warning'],
    ['modals/TimelineAuditModal', 'ert-timeline-audit-row-status--', 'contradiction warning aligned undated'],
    ['modals/TimelineScaffoldModal', 'ert-compliance-', 'new edited shifted flashback cant-read needs-review']
];

export const producers = new Map(families.flatMap(([file, prefix, variants]) =>
    variants.split(' ').map(value => [prefix + value, `src/${file}.ts`])));

// Obsidian supplies the device, theme, reading mode, hidden select used for sizing,
// settings, notices and window chrome. CodeMirror supplies the editor classes.
export const hostClasses = new Set([
    'is-mobile', 'is-tablet', 'is-phone', 'mod-root', 'workspace-leaf-content', 'theme-light', 'is-readable-line-width', 'is-measuring',
    'bases-toolbar-item', 'bases-toolbar-result-count', 'view-header-left', 'status-bar-item', 'view-content', 'setting-page', 'extra-setting-button',
    'mod-sidedock', 'side-dock-ribbon-action', 'mod-navigable', 'mod-action', 'mod-list',
    'modal-title', 'checkbox-container', 'modal-header', 'suggestion-item', 'menu-item-icon',
    // Native Canvas nodes and edges styled by Story Maps and Timetable.
    'canvas-node', 'canvas-node-container', 'canvas-node-content', 'canvas-node-label',
    'canvas-display-path', 'canvas-arrow',
    'cm-line', 'cm-gutter', 'cm-gutterElement'
]);
