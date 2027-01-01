import { t } from '../i18n';
import type { LegacyPersistedSettings, RadialTimelineSettings } from '../types';

// A positive list is intentional. New caches, connection details and device state must
// never start travelling with a copy just because a setting was added to data.json.
const portable = [
    'books', 'canvasSubplotMemory', 'canvasPendingSubplots', 'narrationDefaultsMigration', 'globalPovMode',
    'pandocFolder', 'showSourcePathAsTitle', 'manuscriptOutputFolder',
    'storyMapProvenance', 'storyImageStrategy', 'storyImageChoices', 'storyCardImages', 'storyImageFocus',
    'inquirySources', 'inquiryProjectTarget', 'inquiryPromptConfig', 'inquiryQuestionSets',
    'inquiryCorpusThresholds', 'inquiryActionNotesAutoPopulate', 'briefingTheme',
    'bookSetups', 'actCount', 'actLabelsRaw', 'publishStageColors', 'subplotColors', 'savedColorSets', 'workingPatternId', 'customWorkingPatterns', 'statusPatterns', 'statusColors',
    'stageTargetDates', 'showCompletionEstimate', 'completionEstimateWindowDays', 'enableZeroDraftMode',
    'enableSceneTitleAutoExpand', 'sceneOpenDestination', 'showSceneTimeCueBar', 'sceneTimeShows',
    'pulseHeatmap', 'showChapterMarkers', 'showRecentMovesOverlay', 'enableManuscriptRippleRename', 'showFullTripletAnalysis',
    'pulsePassageDefault', 'sortByWhenDate', 'subplotAlignment', 'chronologueDurationCapSelection',
    'chronologueClock', 'chronologueCalendarDefault', 'discontinuityThreshold', 'dominantSubplots', 'timetableFiles',
    'showCharacterLanes', 'readabilityScale', 'synopsisTargetWords', 'synopsisWeakThreshold', 'alsoUpdateSynopsis',
    'synopsisGenerationMaxWords', 'synopsisGenerationMaxLines', 'enablePlanetaryTime', 'planetaryProfiles',
    'activePlanetaryProfileId', 'frontmatterMappings', 'enableCustomMetadataMapping', 'enableAdvancedYamlEditor',
    'sceneAdvancedPropertiesEnabled', 'sceneYamlTemplates', 'bookDesignerTemplates', 'exportProfiles', 'lastUsedExportProfileId',
    'sceneTimeZoneTemplateVersion', 'manuscriptExportTemplates', 'lastUsedManuscriptExportTemplateId',
    'lastUsedPandocLayoutByPreset', 'targetCompletionDate',
    'savedManuscriptSources', 'bookPublishingPreferences', 'backdropYamlTemplate', 'backdropYamlTemplates',
    'enableBackdropYamlEditor', 'backdropHoverMetadataFields', 'showBackdropRing', 'chronologueBackdropMicroRings',
    'hoverMetadataFields', 'enableBeatYamlEditor', 'beatSystemConfigs', 'beatYamlTemplates', 'savedBeatSystems',
    'runtimeRateProfiles', 'defaultRuntimeProfileId', 'runtimeContentType', 'runtimeDialogueWpm', 'runtimeActionWpm',
    'runtimeNarrationWpm', 'runtimeBeatSeconds', 'runtimePauseSeconds', 'runtimeLongPauseSeconds',
    'runtimeMomentSeconds', 'runtimeSilenceSeconds', 'pandocLayouts', 'pdfBindingGutter', 'customPandocMetadata',
    // Keep report schedules, destinations and sharing consent together on the live vault.
    'customLatexPreamble', 'pandocTemplates',
] as const satisfies readonly (keyof (RadialTimelineSettings & LegacyPersistedSettings))[];

type Data = Record<string, unknown>;
function invalid(): never { throw new Error(t('ui.main.settingsCopyNotSettings')); }

export function recoveryData(data: Data): Data {
    const result: Data = {};
    for (const key of portable) if (data[key] !== undefined) result[key] = data[key];
    return result;
}

export function restoreRecoveryData(data: Data, live: Data): Data {
    const result = { ...live };
    // Loading an in-memory cache as legacy settings would re-import deleted sessions.
    delete result.inquirySessionCache;
    for (const key of portable) delete result[key];
    return Object.assign(result, recoveryData(data));
}

function sorted(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(sorted);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
        .map(([key, item]) => [key, sorted(item)]));
}

export function formatRecovery(data: Data): string {
    if (!Array.isArray(data.books)) invalid();
    const text = JSON.stringify({ rtSettingsSnapshot: 1, ...sorted(recoveryData(data)) as Data }, null, 2) + '\n';
    parseRecovery(text, true);
    return text;
}

export function sameProjectForRecovery(a: Data, b: Data): boolean {
    try { return formatRecovery(a) === formatRecovery(b); }
    catch { return true; } // SAFE: preserve the tracked file if comparison fails.
}

export function parseRecovery(text: string, requireVersion = false): Data {
    let data: Data;
    try {
        data = JSON.parse(text, (key, value: unknown) => {
            if (key === '__proto__') invalid();
            return value;
        }) as Data;
    } catch { return invalid(); }
    if (!data || !Array.isArray(data.books)) invalid();
    if ((requireVersion || 'rtSettingsSnapshot' in data) && data.rtSettingsSnapshot !== 1) invalid();
    const ids = new Set<string>();
    for (const entry of data.books as unknown[]) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) invalid();
        const book = entry as Data;
        if (book.id !== undefined || data.rtSettingsSnapshot === 1) {
            if (typeof book.id !== 'string' || !book.id.trim() || ids.has(book.id)) invalid();
            ids.add(book.id);
        }
        if (book.title !== undefined && typeof book.title !== 'string') invalid();
        if (book.sourceFolder !== undefined && typeof book.sourceFolder !== 'string') invalid();
    }
    return recoveryData(data);
}
