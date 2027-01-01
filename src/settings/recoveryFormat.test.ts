import { expect, it } from 'vitest';
import { recoveryData } from './recoveryFormat';

// Every setting 9.6.0, the first version with this format, puts in current.json. Add new ones as they ship.
// A name dropped here would make copies that hold it look like a newer version's, and leave them out of date.
const WRITTEN_BY_9_6_0 = [
    'books', 'canvasSubplotMemory', 'canvasPendingSubplots', 'narrationDefaultsMigration', 'globalPovMode',
    'pandocFolder', 'showSourcePathAsTitle', 'manuscriptOutputFolder', 'storyMapProvenance', 'storyImageStrategy',
    'storyImageChoices', 'storyCardImages', 'storyImageFocus', 'inquirySources', 'inquiryProjectTarget',
    'inquiryPromptConfig', 'inquiryQuestionSets', 'inquiryCorpusThresholds', 'inquiryActionNotesAutoPopulate',
    'briefingTheme', 'actCount', 'actLabelsRaw', 'publishStageColors', 'subplotColors', 'workingPatternId',
    'customWorkingPatterns', 'stageTargetDates', 'showCompletionEstimate', 'completionEstimateWindowDays',
    'enableZeroDraftMode', 'enableSceneTitleAutoExpand', 'sceneOpenDestination', 'showSceneTimeCueBar',
    'sceneTimeShows', 'pulseHeatmap', 'showChapterMarkers', 'showRecentMovesOverlay',
    'enableManuscriptRippleRename', 'showFullTripletAnalysis', 'pulsePassageDefault', 'sortByWhenDate',
    'subplotAlignment', 'chronologueDurationCapSelection', 'chronologueClock', 'chronologueCalendarDefault',
    'discontinuityThreshold', 'dominantSubplots', 'timetableFiles', 'showCharacterLanes', 'readabilityScale',
    'synopsisTargetWords', 'synopsisWeakThreshold', 'alsoUpdateSynopsis', 'synopsisGenerationMaxWords',
    'synopsisGenerationMaxLines', 'enablePlanetaryTime', 'planetaryProfiles', 'activePlanetaryProfileId',
    'frontmatterMappings', 'enableCustomMetadataMapping', 'enableAdvancedYamlEditor',
    'sceneAdvancedPropertiesEnabled', 'sceneYamlTemplates', 'bookDesignerTemplates', 'exportProfiles',
    'lastUsedExportProfileId', 'sceneTimeZoneTemplateVersion', 'manuscriptExportTemplates',
    'lastUsedManuscriptExportTemplateId', 'lastUsedPandocLayoutByPreset', 'targetCompletionDate',
    'savedManuscriptSources', 'bookPublishingPreferences', 'backdropYamlTemplate', 'backdropYamlTemplates',
    'enableBackdropYamlEditor', 'backdropHoverMetadataFields', 'showBackdropRing', 'chronologueBackdropMicroRings',
    'hoverMetadataFields', 'enableBeatYamlEditor', 'beatSystemConfigs', 'beatYamlTemplates', 'savedBeatSystems',
    'runtimeRateProfiles', 'defaultRuntimeProfileId', 'runtimeContentType', 'runtimeDialogueWpm',
    'runtimeActionWpm', 'runtimeNarrationWpm', 'runtimeBeatSeconds', 'runtimePauseSeconds',
    'runtimeLongPauseSeconds', 'runtimeMomentSeconds', 'runtimeSilenceSeconds', 'pandocLayouts', 'pdfBindingGutter',
    'customPandocMetadata', 'customLatexPreamble', 'pandocTemplates',
];

it('still knows every setting 9.6.0 wrote, so its copies are never taken for a newer version\'s', () => {
    const all = Object.fromEntries(WRITTEN_BY_9_6_0.map(key => [key, key]));
    expect(Object.keys(recoveryData(all)).sort()).toEqual([...WRITTEN_BY_9_6_0].sort());
});
