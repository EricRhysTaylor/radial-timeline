import { t } from '../i18n';
import type { LegacyPersistedSettings, RadialTimelineSettings } from '../types';

// A positive list is intentional. New caches, connection details and device state must
// never start travelling with a copy just because a setting was added to data.json.
// Names are only added here. isNewerRecovery takes a name that is not here for a newer
// version's, so dropping one would leave every copy that holds it out of date for good.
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

function writtenRecovery(settings: Data): string {
    return JSON.stringify({ rtSettingsSnapshot: 1, ...sorted(settings) as Data }, null, 2) + '\n';
}

export function formatRecovery(data: Data): string {
    if (!Array.isArray(data.books)) invalid();
    const text = writtenRecovery(recoveryData(data));
    parseRecovery(text, true);
    return text;
}

export function sameProjectForRecovery(a: Data, b: Data): boolean {
    try { return formatRecovery(a) === formatRecovery(b); }
    catch { return true; } // SAFE: preserve the tracked file if comparison fails.
}

/**
 * Whether a newer version of the plugin wrote this current.json: it has a later format number, or it is exactly as the
 * plugin writes it but holds a setting this version doesn't know. A file with a merge conflict, a typing slip or
 * damaged books is neither, so it is still reported.
 */
export function isNewerRecovery(text: string): boolean {
    let data: Data;
    try { data = JSON.parse(text) as Data; } // SAFE: every field used is checked below
    catch { return false; } // SAFE: not JSON, so no version of the plugin wrote it
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
    const { rtSettingsSnapshot: format, ...settings } = data;
    if (typeof format !== 'number' || !Number.isInteger(format) || format < 1) return false;
    if (format > 1) return true;
    const known: readonly string[] = portable;
    if (Object.keys(settings).every(key => known.includes(key)) || text !== writtenRecovery(settings)) return false;
    try { parseRecovery(text, true); return true; }
    catch { return false; } // SAFE: its books are damaged, so refreshCurrentSettings reads it again and reports it
}

/** Everything `mine` says, `theirs` says too. It may say more: a newer version adds settings. */
function holds(theirs: unknown, mine: unknown): boolean {
    if (Array.isArray(mine)) return Array.isArray(theirs) && theirs.length === mine.length && mine.every((item, index) => holds(theirs[index], item));
    if (!mine || typeof mine !== 'object') return theirs === mine;
    return theirs !== null && typeof theirs === 'object' && !Array.isArray(theirs)
        && Object.entries(mine).every(([key, item]) => holds((theirs as Data)[key], item));
}

/** Whether a newer version's current.json (isNewerRecovery) has every project setting in `data` as it is here. */
export function newerRecoveryHolds(text: string, data: Data): boolean {
    const theirs = JSON.parse(text) as Data; // SAFE: isNewerRecovery read it
    const mine = JSON.parse(JSON.stringify(recoveryData(data))) as Data;
    const known: readonly string[] = portable;
    return holds(theirs, mine) && Object.keys(theirs).every(key => key in mine || !known.includes(key));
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
