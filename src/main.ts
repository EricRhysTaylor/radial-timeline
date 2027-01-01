import { DesignerStore } from './timetable/DesignerStore';
import type { MarkerStore } from './markers/MarkerStore';
import { registerMarkers } from './markers/registerMarkers';
import { MARKERS_VIEW_TYPE, MarkersView } from './markers/MarkersView';
import { registerTimeReferences } from './chronologue/timeReferences/editor';
import { registerManualTime } from './sceneTime/ManualTimeModal';
import { registerSceneWhen } from './sceneTime/SceneWhenModal';
import { registerWorldLinkRenames } from './services/worldLinkScenes';
/* global __RT_DEV__ -- build-time flags injected by esbuild define; see esbuild.config.mjs */
/*
 * Radial Timeline Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import type { StageTargetDates } from './types/settings';
import { ButtonComponent, Plugin, Notice, TAbstractFile, WorkspaceLeaf, addIcon } from "obsidian";
import { EditorView, type ViewUpdate } from '@codemirror/view';
import { getEmbeddedAssetText } from './utils/embeddedAssets';
import { hasDesktopFeatures } from './platform/nodeModules';
import { isPhoneScreen, startOnPhone } from './platform/phone';
import { TimelineService } from './services/TimelineService';
import { PulsePassageStore } from './sceneAnalysis/PulsePassageStore';
import { SceneDataService, type GetSceneDataOptions } from './services/SceneDataService';
import { SceneTimeHeader } from './services/SceneTimeHeader';
import { SceneTimeService } from './sceneTime/SceneTimeService';
import { SketchPlacementStore } from './timetable/SketchPlacementStore';
import { sceneTimeEditorExtension } from './sceneTime/editorRuler';
import { renderReadingTime } from './sceneTime/readingRuler';
import { createSearchState, readTimelineSearchSettings, type TimelineSearchState } from './services/searchState';
import { hexToRgb, rgbToHsl, hslToRgb, rgbToHex } from './utils/colour';
import { RadialTimelineView } from './view/TimeLineView';
import { InquiryView } from './inquiry/InquiryView';
import { migrateInquirySidecarToVisible, readInquirySessionsFromVault, writeInquirySessionsToVault } from './inquiry/InquiryArtifactStore';
import { DEFAULT_INQUIRY_HISTORY_LIMIT } from './inquiry/constants';
import type { InquirySession } from './inquiry/sessionTypes';
import { InquiryService } from './inquiry/InquiryService';
import { InquiryEstimateService } from './inquiry/services/inquiryEstimateService';
import { OutputProfileStore } from './ai/cost/outputProfile';
import { INQUIRY_BRIEFING_VIEW_TYPE, INQUIRY_VIEW_TYPE } from './inquiry/constants';
import { openOneDrop, registerOneDrop } from './oneDrop/registerOneDrop';
import { WRITING_STUDIO_VIEW_TYPE } from './writingStudio/constants';
import { studioThreads } from './writingStudio/studioThreads';
import { WritingStudioView } from './writingStudio/WritingStudioView';
import { InquiryBriefingPaneView } from './inquiry/briefing/InquiryBriefingPaneView';
import { RendererService } from './services/RendererService';
import { RadialTimelineSettingsTab } from './settings/SettingsTab';
import { listenForHoverHelp, startHoverHelp, stopHoverHelp, stopHoverHelpForDocument } from './utils/hoverHelp';
import type { RadialTimelineSettings, LegacyPersistedSettings, TimelineItem, BookMeta, EmbeddedReleaseNotesBundle, EmbeddedReleaseNotesEntry, GossamerRunFilterSettings } from './types';
import { ReleaseNotesService } from './services/ReleaseNotesService';
import { getAllRefactorAlertIds } from './settings/refactorAlerts';
import { autoAdoptDetectedBeatsIfEmpty } from './storyBeats/workspaceState';
import releaseNotesBundle from './data/releaseNotesBundle.json';
import { CommandRegistrar } from './services/CommandRegistrar';
import { registerSceneReleaseLink } from './services/SceneReleaseLinkService';
import { registerBookFromCommunityLink } from './services/BookFromCommunityLinkService';
import { registerBookNameLink } from './services/BookNameLinkService';
import { HoverHighlighter } from './services/HoverHighlighter';
import { SceneHighlighter } from './services/SceneHighlighter';
import { GossamerScoreService } from './services/GossamerScoreService';
import { SceneAnalysisService } from './services/SceneAnalysisService';
import { AiActivity } from './ai/activity/aiActivity';
import { AiHistory } from './ai/activity/aiHistory';
import { vaultSpendStore } from './ai/activity/aiSpend';
import { AiActivityStatusBar } from './ai/activity/AiActivityStatusBar';
import { ThemeService } from './services/ThemeService';
import type { SceneAnalysisProcessingModal } from './modals/SceneAnalysisProcessingModal';
import { TimelineMetricsService } from './services/TimelineMetricsService';
import { migrateSceneFrontmatterIds } from './migrations/sceneIds';
import { registerSceneIdCopies } from './services/SceneIdCopies';
import { normalizeTimelineMode } from './migrations/timelineMode';
import { resetContentLoggingOnce } from './migrations/contentLogging';
import { addTimeZoneToSceneTemplateOnce } from './migrations/sceneTimeZoneTemplate';
import { keepDeskLampsOffFromSwitch } from './migrations/deskLampsOff';
import { ensureBeatInThisBookTemplateField } from './utils/beatsTemplates';
import { SettingsService } from './services/SettingsService';
import { parseSettingsText, writeOverKnownSettings, type PersistedSettingsRead } from './settings/verifiedSave';
import { asStored, mergeSettings, sameRunningSession, savedByOf } from './settings/settingsMerge';
import { sameHeld, SettingsFileHistory } from './settings/settingsFileHistory';
import { DEFAULT_SETTINGS } from './settings/defaults';
import { normalizeReadability } from './utils/readability';
import { readStampsFrom } from './utils/pulseUpdate';
import { owesLargeTextNotice } from './settings/largeTextNotice';
import { migrateSceneTemplates } from './utils/yamlTemplateNormalize';
import { LEGACY_KEY_FIELDS, LOCAL_KEY_SERVER_FIELD, localKeyOf, migrateAiSettings, stripLegacyAiSettings } from './ai/settings/migrateAiSettings';
import { validateAiSettings } from './ai/settings/validateAiSettings';
import { buildDefaultAiSettings } from './ai/settings/aiSettings';
import { getAIClient, disposeAIClient } from './ai/runtime/aiClient';
import { bindAiNetworkGate } from './ai/runtime/aiNetworkGate';
import { migrateLegacyKeysToSecretStorage, needsLegacyKeyMigration } from './ai/credentials/credentials';
import { hasSecret } from './ai/credentials/secretStorage';
import type { AIProviderId } from './ai/types';
import { migrateAuthorProgressSettings } from './authorProgress/authorProgressConfig';
import { sanitizePublishStageColors, sanitizeSubplotColors } from './utils/cssColorSafety';
import { normalizeSavedColorSets } from './utils/colorThemes';
import { sanitizeStoredHeroPatterns } from './renderer/components/heroPatternValidator';
import { scheduleCommunityProjectSync, cancelPendingCommunityProjectSync } from './communityShare/communityShareClient';
import { COMMUNITY_AUTO_SYNC_INTERVAL_MS, CommunityMailbox } from './communityShare/communityMailbox';
import { DeskLamps } from './communityShare/deskLamps';
import { TimetableService } from './timetable/TimetableService';
import { markTimetableRows, refreshTimetableViews } from './timetable/timetableRegistry';
import { bindToAllDocuments, getOpenDocuments, listenOn } from './utils/documents';
import { SUBPLOT_COLORS_CHANGED_EVENT } from './renderer/utils/subplotColors';
import { loadBookSetups, syncBookSetups, withBookSetups, withSetupsWorthSaving } from './utils/bookSetup';
import { normalizeCanvasSubplotMemory } from './timetable/canvasSubplotMemory';
import { DEFAULT_BOOK_TITLE, createBookId, deriveBookTitleFromSourcePath, getActiveBook, getSagaBooks, getTimelineScope, isSagaScopeAvailable, migrateVaultNarrationDefault, normalizeBookProfile, recordBookNarrations, shouldSeedBookProfileFromLegacySettings } from './utils/books';
import { adaptPandocLayoutsToPublishingModel } from './utils/publishingModel';
import { migratePublishingModelState, RENAMED_PANDOC_LAYOUT_IDS } from './utils/publishingMigration';
import { initVersionCheckService } from './services/VersionCheckService';
import { AuthorProgressService } from './services/AuthorProgressService';
import { PublishingValidationService } from './services/PublishingValidationService';
import { TimelineAuditAiService } from './services/TimelineAuditAiService';
import { WritingSessionService } from './services/WritingSessionService';
import { ensureBundledPandocLayoutsRegistered, ensureSpecDrivenBundledFictionTemplatesCurrent, setPandocFontPathsForVault } from './utils/pandocBundledLayouts';
import { DARIAN_MARS_MONTH_NAMES, MARS_TEMPLATE_ID, matchesLegacyMarsMonthNames, upgradeWorldSchema } from './utils/planetaryMars';
import { cleanWorldZones } from './utils/worldClock';
import { isPlanetLook } from './utils/planetLook';
import { cleanWorldLink } from './utils/worldLink';
import type { GossamerHistoricalRunOverlay, GossamerRun, GossamerRunRecord } from './utils/gossamer';
import { coerceGossamerSignal, DEFAULT_GOSSAMER_SIGNAL, type GossamerSignalType } from './types/gossamerSignals';
import type { GossamerCacheEntry } from './gossamer/cacheWindow';
import { detectBetaFeatures } from './settings/featureGate';
import { judgeAbsentSettings, type SettingsHold } from './settings/missingSettingsGuard';
import { warnIfCommunityNotConnectedHere } from './communityShare/connectionHere';
import { claimVaultFolder } from './communityShare/vaultFolders';
import { executeCommandById } from './utils/obsidianInternals';
import { noticeFragment } from './utils/noticeFragment';
import { changesAuthorSettings, isSameAsLastPersisted, persistedJson, replaceSettingsInPlace, sceneTimeSettingsKey, withViewStateOf } from './settings/externalSettingsChange';
import { sameProjectForRecovery } from './settings/recoveryFormat';
import { restoreLiveFile, CURRENT_SETTINGS, refreshCurrentSettings, cleanOldSnapshots, listSnapshots, readSnapshot, restoredSettings, snapshotDay, takeDailySnapshot, takeSnapshot, takeSyncSnapshot, type SettingsSnapshot, type SnapshotFiles } from './settings/settingsSnapshots';
import { useSystemTrash } from './utils/logVaultOps';
import { DisposableRegistry } from './core/disposable';
import { systemFolderPath } from './utils/systemFolder';
import { syncMainPlotName, toSagaMainPlot } from './utils/mainPlot';
import { t, tCount } from './i18n';

// Import the new scene analysis function <<< UPDATED IMPORT

// Constants for the view

export const TIMELINE_VIEW_TYPE = "radial-timeline";

const DEV_PLAINTEXT_KEY_PATTERNS: Array<{ label: string; regex: RegExp }> = [
    { label: 'OpenAI key signature', regex: /sk-[A-Za-z0-9_-]{10,}/ },
    { label: 'Anthropic key signature', regex: /sk-ant-[A-Za-z0-9_-]{10,}/ },
    { label: 'Google API key signature', regex: /AIza[0-9A-Za-z_-]{16,}/ },
    { label: 'Bearer header token', regex: /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/i },
    { label: 'Header-like high-entropy secret', regex: /(authorization|x-api-key|apiKey|token|secret)["']?\s*[:=]\s*["'][A-Za-z0-9+/_=-]{40,}/i }
];
function detectPlaintextCredentialPattern(serialized: string): string | null {
    for (const pattern of DEV_PLAINTEXT_KEY_PATTERNS) {
        if (pattern.regex.test(serialized)) {
            return pattern.label;
        }
    }
    return null;
}

const WORD_START_PATTERN = /[\p{L}\p{N}]/u;

type ButtonComponentPrototype = typeof ButtonComponent.prototype & {
    setDestructive?: () => ButtonComponent;
};

function ensureButtonComponentCompatibility(): void {
    const prototype = ButtonComponent.prototype as ButtonComponentPrototype;
    if (typeof prototype.setDestructive === 'function') return;

    prototype.setDestructive = function setDestructiveCompat(this: ButtonComponent): ButtonComponent {
        this.buttonEl.addClass('ert-btn', 'ert-btn--destructive');
        return this;
    };
}

const waitForSettingsFile = (): Promise<void> => new Promise(resolve => window.setTimeout(resolve, 250));

/** A copy that shares nothing with the settings in memory. */
function plainCopy(settings: unknown): Record<string, unknown> {
    return JSON.parse(JSON.stringify(settings)) as Record<string, unknown>; // SAFE: settings are plain JSON
}

function isWordCharacter(value: string): boolean {
    return WORD_START_PATTERN.test(value);
}

function countTypedWordStarts(previousChar: string, inserted: string): number {
    let count = 0;
    let previousIsWord = isWordCharacter(previousChar);
    for (const char of inserted) {
        const currentIsWord = isWordCharacter(char);
        if (currentIsWord && !previousIsWord) count += 1;
        previousIsWord = currentIsWord;
    }
    return count;
}

// Search highlighting is centralized in TimeLineView.addHighlightRectangles() after SVG render.

export type { GetSceneDataOptions } from './services/SceneDataService';

/** Settings keys with no reader left. loadSettings deletes them from the persisted file. */
const FINISHED_DEPRECATION_KEYS = [
    'targetCompletionDate',
    'synopsisHoverMaxLines',
    'aiOutputFolder',
    'outlineOutputFolder',
    'beatSystem',
    'activeCustomBeatSystemId',
    // Pro access ended 2026-11-19: every feature is open, nothing reads these.
    'proLicenseKey',
    'proAccessEnabled',
    // Mailbox and desk lamps follow the Community connection, with no switch (Eric, 2026-12-14).
    'showCommunityMailbox',
    'showDeskLamps',
    // Removed in 9.0.0 with the Progress preview fold and the old resume flags.
    'coreCompletionPreviewExpanded',
    '_isResuming',
    '_resumingMode'
] as const;

/** A settings file's text with each book's acts and ring colors worked out, as loading does. */
const withSetupsAsText = (json: string): string => persistedJson(withBookSetups(JSON.parse(json) as Record<string, unknown>)); // SAFE: persistedJson wrote this text from a settings object

export default class RadialTimelinePlugin extends Plugin {
    settings: RadialTimelineSettings;
    public inquiryFreshLaunchPending = true;

    // Do not store persistent references to views (per Obsidian guidelines)

    // Track open scene paths
    openScenePaths: Set<string> = new Set<string>();
    // Ensure settings tab is only added once per load
    private _settingsTabAdded: boolean = false;
    /** Set once on load from the development-build marker; see detectBetaFeatures. */
    public betaFeatures = false;
    // Reference to settings tab for programmatic tab switching
    public settingsTab?: RadialTimelineSettingsTab;

    // Timeline search — one state object owned by SearchService. Readers treat
    // it as immutable; see src/services/searchState.ts.
    searchState: TimelineSearchState = createSearchState();

    // Transient (not persisted): an Inquiry run currently in flight.
    // Lives on the plugin so it survives InquiryView close/reopen — the run
    // promise is owned by the (possibly orphaned) view instance, but this
    // marker lets a freshly reopened view observe that a run is still
    // running and pick up its persisted result without starting a new one.
    public _inquiryRunInFlight: { sessionKey: string; question: string; startedAt: number } | null = null;

    /**
     * Per-provider "a REAL key is actually stored" flags, resolved async via
     * hasSecret() on load and whenever a key changes. The engine resolver reads
     * THIS — not the always-present secret-ID alias — so a keyless vault honestly
     * reports no credential (and Demo Mode / "Not configured" states fire).
     */
    public credentialPresence: Partial<Record<AIProviderId, boolean>> = {};

    /**
     * Recompute credentialPresence from secret storage, then notify Inquiry views
     * so they re-resolve the engine. Fire-and-forget on load; awaited after a key
     * is saved/removed. Cheap (a few hasSecret lookups).
     */
    public async refreshCredentialPresence(): Promise<void> {
        const creds = this.settings.aiSettings?.credentials;
        const next: Partial<Record<AIProviderId, boolean>> = {};
        const entries: Array<[AIProviderId, string | undefined]> = [
            ['openai', creds?.openaiSecretId],
            ['anthropic', creds?.anthropicSecretId],
            ['google', creds?.googleSecretId]
        ];
        for (const [provider, secretId] of entries) {
            next[provider] = secretId ? await hasSecret(this.app, secretId) : false;
        }
        this.credentialPresence = next;
        this.inquiryService?.notifyAiSettingsChanged();
    }

    private readonly eventBus = new EventTarget();
    private readonly disposables = new DisposableRegistry();
    // Serialized settings persistence: a single in-flight save drain plus a
    // coalescing request flag. Concurrent saveSettings() callers never run
    // saveData() in parallel (no last-writer-wins clobbering); every caller's
    // mutation is guaranteed to be covered by a save that starts after its call.
    private saveInFlight: Promise<void> | null = null;
    private saveRequested = false;
    // Why saving is held this session (settings/missingSettingsGuard.ts):
    // 'unreadable' when data.json exists but could not be parsed;
    // 'missing_from_used_vault' when data.json is absent from a vault that has
    // used Radial Timeline before (its settings are still on their way through
    // Sync, or on another computer). While held, every save path is suppressed:
    // the in-memory settings are defaults, and writing them would replace the
    // author's real settings.
    private settingsHold: SettingsHold = null;
    private settingsBlockedNoticeShown = false;
    /**
     * On iPad and iPhone AI is off, whatever this vault's settings say. The
     * author's choice from a Mac or PC is kept here and written back unchanged,
     * so a synced settings file never turns AI off on the desktop.
     */
    private desktopAiChoice: boolean | undefined;
    /** The persistent "no settings in this vault" Notice, closed when the author chooses or the file arrives. */
    private missingSettingsNotice: Notice | null = null;
    /** The one "settings arrived, reload" Notice, replaced when Sync writes data.json again. */
    private settingsArrivedNotice: Notice | null = null;
    /** data.json as this computer last wrote or loaded it (settings/externalSettingsChange.ts). */
    private lastPersistedJson: string | null = null;
    // While another computer's data.json is being loaded (onExternalSettingsChange),
    // a save waits until it is in, then runs once.
    private settingsReloading = false;
    /** A restored copy is loaded, but can still be stopped: nothing moves to secret storage, which can't be undone. */
    private restoreUndecided = false;
    private saveDeferredByReload = false;
    /** The same hold while a save takes in a file it found on disk (takeInFoundSettings). */
    private saveTakingInFile = false;
    /** An arriving data.json that would not load. The author was told a change made here replaces it, so a save may. */
    private unloadableJson: string | null = null;
    /** A save the disk had not taken when it was read back. */
    private unconfirmedJson: string | null = null;
    /** What data.json held lately, for a file another computer made before it saw this one's last save. */
    private readonly settingsFileHistory = new SettingsFileHistory();
    /** The settings here when each change was last saved: written, loaded, or as they were after a file was taken in. */
    private settingsSettled: string | null = null;
    /** The settings as they were just after loading, and the file they were loaded from. Null once saved: they are the same then. */
    private settingsAsLoaded: { loaded: string; stored: string } | null = null;
    /** The date data.json had when it was last looked at (lookAtSettingsFile). */
    private settingsFileSeen: number | null = null;
    /** Saves made only to put a change kept from here back in an arriving file, since the last ordinary save. */
    private mergeSaves = 0;
    /** A change kept from here is not in data.json yet, and no save is on its way: the next look saves it. */
    private saveOwed = false;
    private savingOwed = false;
    /** The author has a Notice that saving failed, and no save has worked since. */
    private saveFailureTold = false;
    /** The arriving data.json being taken in, so a second one waits for it. */
    private externalSettingsChange: Promise<void> | null = null;
    /** The day this session took, or tried, today's daily copy of data.json (settings/settingsSnapshots.ts). */
    private settingsSnapshotDay: string | null = null;
    private settingsSnapshotFailureShown = false;
    private currentCopyFailureShown = false;
    // Rate limiter for the centralized save-failure Notice. A burst of failing
    // saves (rapid toggling against a read-only vault or a full disk) must
    // produce one Notice, not one per attempt.
    private static readonly SAVE_FAILURE_NOTICE_WINDOW_MS = 60_000;
    /** How many arriving files one save takes in before it gives up and says so; also the most merge saves in a row. */
    private static readonly SAVE_MERGE_TRIES = 5;
    private static readonly SETTINGS_FILE_LOOK_MS = 30_000;
    /** Where this computer keeps its own name for `savedBy`: a random word, in this vault's local storage, never synced. */
    private static readonly SETTINGS_COMPUTER_STORAGE = 'radial-timeline-settings-computer';
    /** Beside it, how many saves it has counted, so an earlier data.json put back never makes it use a number twice. */
    private static readonly SETTINGS_SAVES_STORAGE = 'radial-timeline-settings-saves';
    private lastSaveFailureNoticeAt = 0;

    // Services
    private timelineService!: TimelineService;
    private inquiryService!: InquiryService;
    private inquiryEstimateService!: InquiryEstimateService;
    private outputProfileStore!: OutputProfileStore;
    pulsePassages!: PulsePassageStore;
    private sceneDataService!: SceneDataService;
    private sceneTimeHeader!: SceneTimeHeader;
    /** The active book at the last save: what a book added since starts its acts and ring colors from. */
    private bookSetupsFrom: string | undefined;
    /** The Scene time settings the strips were last redrawn for (sceneTimeSettingsKey). */
    private sceneTimeSettingsDrawn: string | null = null;
    /** Scene time: time phrases, the author's decisions and the story clock. Writing Studio draws its strip from it. */
    sceneTime!: SceneTimeService;
    designerStore!: DesignerStore;
    markerStore!: MarkerStore;
    /** Where each sketch sits among the scenes (the placement sidecar). */
    sketchPlacements!: SketchPlacementStore;
    private searchService!: import('./services/SearchService').SearchService;
    private fileTrackingService!: import('./services/FileTrackingService').FileTrackingService;
    private rendererService!: RendererService;
    private releaseNotesService!: ReleaseNotesService;
    private commandRegistrar!: CommandRegistrar;
    private timetableService!: TimetableService;
    private sceneHighlighter!: SceneHighlighter;
    private gossamerScoreService!: GossamerScoreService;
    private sceneAnalysisService!: SceneAnalysisService;
    /** The one record of running AI jobs; the status bar icon and its panel read it. */
    public readonly aiActivity = new AiActivity(undefined, vaultSpendStore(this.app), new AiHistory(this.app));
    private aiActivityStatusBar!: AiActivityStatusBar;
    private themeService!: ThemeService;
    private timelineMetricsService!: TimelineMetricsService;
    private writingSessionService!: WritingSessionService;
    /** Title-bar Community mailbox; timeline views subscribe to paint their button. */
    public communityMailbox!: CommunityMailbox;
    /**
     * When the 6-hour community sync interval was registered (layout-ready),
     * so the Mailbox's Community sync row can say when the next automatic
     * book-list sync is due. Null until then. Runtime only, never saved.
     */
    public communitySyncIntervalStartedAt: number | null = null;
    /** Desk Lamps: the title-bar lamp, the session's lamp, and friends' lamps (communityShare/deskLamps.ts). */
    public deskLamps!: DeskLamps;
    private lastWritingActivitySignalMs = 0;
    private settingsService!: SettingsService;
    private publishingValidationService!: PublishingValidationService;
    private timelineAuditAiService!: TimelineAuditAiService;
    public milestonesService!: import('./services/MilestonesService').MilestonesService;
    public lastSceneData?: TimelineItem[];
    public gossamerLatestOnly = false;
    public gossamerVisibleRunIds: string[] = [];
    public gossamerRunInventory: GossamerRunRecord[] = [];
    public gossamerVisibleRunInventory: GossamerRunRecord[] = [];
    public gossamerFilterBeatSystemKey = '';
    public gossamerSelectedSignal: GossamerSignalType = DEFAULT_GOSSAMER_SIGNAL;
    /** Most recent Gossamer scoring run (in-memory only; written by GossamerCommands). */
    public _gossamerLastRun?: GossamerRun;
    /** Historical Gossamer runs for overlay rendering (in-memory only; written by GossamerCommands). */
    public _gossamerHistoricalRuns?: GossamerHistoricalRunOverlay[];
    /** Whether any Gossamer scores exist for the active signal (in-memory only; written by GossamerCommands). */
    public _gossamerHasAnyScores?: boolean;
    /** Beat label angles captured during ring rendering (in-memory only; written by the renderer). */
    public _beatAngles?: Map<string, number>;
    /** Beat slice geometry captured during ring rendering (in-memory only; written by the renderer). */
    public _beatSlices?: Map<string, { startAngle: number; endAngle: number; innerR: number; outerR: number }>;
    /** Provider-confirmed cache windows, isolated by book and model; session-only. */
    public gossamerCacheWindows = new Map<string, GossamerCacheEntry>();

    // APR Service
    private authorProgressService!: AuthorProgressService;

    // Completion estimate stats
    latestTotalScenes: number = 0;
    latestRemainingScenes: number = 0;
    latestScenesPerWeek: number = 0;


    // Add property to store the latest status counts for completion estimate
    public latestStatusCounts?: Record<string, number>;


    // Track active scene analysis processing modal and status bar item
    public activeBeatsModal: SceneAnalysisProcessingModal | null = null;

    // Helper: get all currently open timeline views
    public getTimelineViews(): RadialTimelineView[] { return this.timelineService.getTimelineViews(); }

    // Helper: expose the scene data service to consumers (modals, services)
    public getSceneDataService(): SceneDataService { return this.sceneDataService; }

    private normalizeGossamerRunFilterSettings(input: unknown): GossamerRunFilterSettings {
        const current = (input && typeof input === 'object') ? input as Partial<GossamerRunFilterSettings> : {};
        return {
            latestOnly: current.latestOnly === true,
            visibleRunIds: Array.isArray(current.visibleRunIds)
                ? current.visibleRunIds.filter((value): value is string => typeof value === 'string')
                : [],
            beatSystemKey: typeof current.beatSystemKey === 'string' ? current.beatSystemKey : '',
            signal: coerceGossamerSignal(current.signal),
        };
    }

    private syncGossamerRunFilterSettings(): boolean {
        const next = this.normalizeGossamerRunFilterSettings({
            latestOnly: this.gossamerLatestOnly,
            visibleRunIds: this.gossamerVisibleRunIds,
            beatSystemKey: this.gossamerFilterBeatSystemKey,
            signal: this.gossamerSelectedSignal,
        });
        const current = this.normalizeGossamerRunFilterSettings(this.settings.gossamerRunFilter);
        if (JSON.stringify(current) === JSON.stringify(next)) {
            return false;
        }
        this.settings.gossamerRunFilter = next;
        return true;
    }

    private handleWritingSessionEditorUpdate(update: ViewUpdate): void {
        const service = this.writingSessionService;
        if (!service?.getActiveSession()) return;
        const docChanged = update.docChanged;
        if (!docChanged && !update.selectionSet) return;
        const path = this.app.workspace.getActiveFile()?.path;
        const scenePath = path && this.isSceneFile(path) ? path : undefined;
        // Editor activity in a scene keeps the session alive and resumes it if it
        // idle-paused. Routed straight through onActivity (not the throttled
        // signalWritingActivity used for scroll/leaf bursts) so the resume happens
        // synchronously BEFORE we count the words below — a paused session would
        // otherwise drop them. onActivity throttles its own persistence.
        if (scenePath) {
            void service.onActivity(scenePath);
        }
        if (!docChanged) return;
        let typedWords = 0;
        for (const transaction of update.transactions) {
            if (!transaction.docChanged) continue;
            if (!transaction.isUserEvent('input.type') && !transaction.isUserEvent('input.type.compose')) continue;
            transaction.changes.iterChanges((fromA, _toA, _fromB, _toB, inserted) => {
                const insertedText = inserted.toString();
                if (!insertedText.trim()) return;
                const previousChar = fromA > 0 ? transaction.startState.doc.sliceString(fromA - 1, fromA) : '';
                typedWords += countTypedWordStarts(previousChar, insertedText);
            }, true);
        }
        if (typedWords > 0) {
            // Total counts regardless of file; per-scene bucketing only for scenes.
            this.writingSessionService.registerTypedWords(typedWords, scenePath);
        }
    }

    /**
     * Gate for auto-track: keeps a session the author has begun alive while they
     * write. Only runs when a session is active (auto-track never starts one),
     * the app is focused, and the active file is a scene. Throttled so
     * per-keystroke and scroll bursts stay cheap; the service throttles
     * persistence separately.
     */
    private signalWritingActivity(immediate = false): void {
        const service = this.writingSessionService;
        if (!service?.getActiveSession()) return;
        const now = Date.now();
        // The window the author is in, a popout window included.
        if (!activeDocument.hasFocus()) return;
        const file = this.app.workspace.getActiveFile();
        if (!file || !this.isSceneFile(file.path)) return;
        // Navigation must survive scroll bursts and a preceding non-scene leaf event.
        if (!immediate && now - this.lastWritingActivitySignalMs < 1000) return;
        this.lastWritingActivitySignalMs = now;
        void service.onActivity(file.path);
    }

    public async saveGossamerRunFilterState(): Promise<void> {
        if (!this.syncGossamerRunFilterSettings()) return;
        await this.saveSettings();
    }

    readonly studioThreadsV1 = studioThreads(this);

    public getActiveBook() {
        return getActiveBook(this.settings);
    }

    public getActiveBookTitle(): string {
        const active = getActiveBook(this.settings);
        return active?.title?.trim() || DEFAULT_BOOK_TITLE;
    }

    private syncLegacySourcePathFromActiveBook(): void {
        const active = getActiveBook(this.settings);
        this.settings.sourcePath = active?.sourceFolder?.trim() || '';
    }

    private syncPublishingModelState(): boolean {
        const templateProfiles = adaptPandocLayoutsToPublishingModel(this.settings.pandocLayouts || []).profiles;
        const migration = migratePublishingModelState(this.settings, templateProfiles);
        let changed = false;

        if (JSON.stringify(this.settings.exportProfiles || []) !== JSON.stringify(migration.exportProfiles)) {
            this.settings.exportProfiles = migration.exportProfiles;
            changed = true;
        }
        if (JSON.stringify(this.settings.bookPublishingPreferences || []) !== JSON.stringify(migration.bookPublishingPreferences)) {
            this.settings.bookPublishingPreferences = migration.bookPublishingPreferences;
            changed = true;
        }
        if ((this.settings.lastUsedExportProfileId || '') !== (migration.lastUsedExportProfileId || '')) {
            this.settings.lastUsedExportProfileId = migration.lastUsedExportProfileId;
            changed = true;
        }
        // The legacy preset list and its last-used id were just converted by
        // the migration; they leave the settings file for good.
        const legacy = this.settings as LegacyPersistedSettings;
        if ('manuscriptExportTemplates' in legacy || 'lastUsedManuscriptExportTemplateId' in legacy) {
            delete legacy.manuscriptExportTemplates;
            delete legacy.lastUsedManuscriptExportTemplateId;
            changed = true;
        }

        return changed;
    }

    public updateTimelineBookHeaders(): void {
        this.getTimelineViews().forEach(view => {
            view.syncBookHeader();
        });
        for (const leaf of this.app.workspace.getLeavesOfType(MARKERS_VIEW_TYPE)) {
            if (leaf.view instanceof MarkersView) leaf.view.refresh();
        }
    }

    /** Show a book, and take the open Timetable along, which may first ask to make its file. */
    public async setActiveBookId(bookId: string): Promise<void> {
        if (await this.switchToBook(bookId)) await this.timetableService?.followTimeline();
    }

    /** Show a new book. The Timetable's question about its file stays open meanwhile, so nothing waits for the answer. */
    public async showNewBook(bookId: string): Promise<void> {
        if (!await this.switchToBook(bookId)) return;
        this.timetableService?.followTimeline().catch((error: unknown) => console.error('The Timetable could not follow the timeline to the new book:', error));
    }

    private async switchToBook(bookId: string): Promise<boolean> {
        if (!bookId) return false;
        const scopeChanged = this.settings.timelineScope === 'saga';
        if (this.settings.activeBookId === bookId && !scopeChanged) return false;
        this.settings.activeBookId = bookId;
        this.settings.timelineScope = 'book';
        this.syncLegacySourcePathFromActiveBook();
        this.searchService?.restartForScopeChange();
        await this.saveSettings();
        this.setCSSColorVariables(); // This book's ring colors.
        this.maybeAutoAdoptBeatSystems();
        this.refreshTimelineIfNeeded(null);
        this.updateTimelineBookHeaders();
        this.inquiryService?.notifyBookSettingsChanged();
        this.settingsTab?.refreshActiveBookSections();
        return true;
    }

    public openBookDesigner(bookId?: string, selection?: string): Promise<boolean> {
        return this.timetableService.openDesigner(bookId, selection);
    }

    /**
     * Every way into importing a manuscript. `path` is a folder or document in
     * the vault to read at once; `onImported` runs when that one is a book.
     */
    public openImport(path?: string, onImported?: () => void): Promise<void> {
        return openOneDrop(this, path, onImported);
    }

    /** Open (or focus) the Timetable for the timeline's current book or saga. */
    public openTimetable(destination: 'resume' | 'manuscript' = 'resume'): Promise<void> {
        return this.timetableService.open(destination);
    }

    public selectTimetableBook(bookId: string, fromEl: HTMLElement, layout: 'table' | 'panels' | 'outline', sourceBookId?: string): Promise<void> {
        return this.timetableService.selectBook(bookId, fromEl, layout, sourceBookId);
    }

    /** Light up a scene on every open timeline (a Timetable row is hovered); null clears it. */
    public highlightSceneOnTimeline(path: string | null): string | null {
        return this.sceneHighlighter.spotlight(path);
    }

    /**
     * Light a scene up everywhere Radial Timeline shows it, as hovering it on
     * the wheel does: the wheel, its row in every open Timetable and its card
     * on every open canvas. Nothing scrolls. Another plugin points at a scene
     * this way (Editorialist's edit grid, with Shift held over a dot); null
     * clears it.
     */
    public spotlightScene(path: string | null): void {
        const color = this.sceneHighlighter.spotlight(path);
        markTimetableRows(path, color, false);
    }

    /**
     * Bring the timeline forward and light up a scene on it (Shift-click in the
     * Timetable). With no timeline open, one opens to the left of `beside`
     * (the Timetable's tab), so it never covers the table.
     */
    public async revealSceneOnTimeline(path: string, beside?: WorkspaceLeaf): Promise<void> {
        const view = this.getTimelineViews()[0];
        if (view) {
            await this.app.workspace.revealLeaf(view.leaf);
        } else if (beside) {
            await this.app.workspace.createLeafBySplit(beside, 'vertical', true).setViewState({ type: TIMELINE_VIEW_TYPE, active: true });
        } else {
            await this.timelineService.activateView();
        }
        this.sceneHighlighter.spotlight(path);
    }

    /**
     * Fresh-vault beat adoption. If the active book has no loaded beat tabs but
     * the manuscript already contains `Class: Beat` notes, load each detected
     * system and activate the dominant one. Runs only while the workspace is
     * empty, so it fires once on first open and never overrides manual choices.
     * Must be called after the metadata cache is populated (layout-ready).
     * Returns true when it adopted, so callers can refresh the timeline.
     */
    private maybeAutoAdoptBeatSystems(): boolean {
        const result = autoAdoptDetectedBeatsIfEmpty(this.app, this.settings);
        if (!result.changed) return false;
        void this.saveSettings();
        if (result.activatedName) {
            new Notice(t('ui.main.adoptedBeats', { name: result.activatedName }));
        }
        return true;
    }

    public async setTimelineScope(scope: 'book' | 'saga'): Promise<void> {
        const previousScope = this.settings.timelineScope;
        if (scope === 'saga') {
            if (!isSagaScopeAvailable(this.settings)) {
                new Notice(t('ui.main.sagaNeedsTwoBooks'));
                return;
            }
            this.settings.timelineScope = 'saga';
            this.settings.currentMode = 'narrative';
        } else {
            this.settings.timelineScope = 'book';
        }

        if (previousScope !== this.settings.timelineScope) this.searchService?.restartForScopeChange();
        await this.saveSettings();
        this.refreshTimelineIfNeeded(null);
        this.updateTimelineBookHeaders();
        if (previousScope !== this.settings.timelineScope) this.inquiryService?.notifyBookSettingsChanged();
        void this.timetableService?.followTimeline();
    }

    public async persistBookSettings(): Promise<void> {
        this.syncLegacySourcePathFromActiveBook();
        // Pointing a freshly-created book at its manuscript folder is the moment
        // its beat notes first become discoverable — adopt them now so a new user
        // doesn't have to manually load the detected set.
        this.maybeAutoAdoptBeatSystems();
        await this.saveSettings();
        this.setCSSColorVariables(); // Removing the active book makes another one active.
        this.refreshTimelineIfNeeded(null);
        this.updateTimelineBookHeaders();
        this.inquiryService?.notifyBookSettingsChanged();
        // Keep the open settings panels that read the active book in sync
        // (title, target dates, source folder, auto-adopted beat systems).
        this.settingsTab?.refreshActiveBookSections();
    }

    /**
     * Position and curve the text elements in the SVG
     * @param container The container element with the SVG
     */




    public getReleaseNotesBundle(): EmbeddedReleaseNotesBundle | null {
        return this.releaseNotesService?.getBundle() ?? null;
    }

    public getReleaseNotesEntries(): EmbeddedReleaseNotesEntry[] {
        return this.releaseNotesService?.getEntries() ?? [];
    }

    public getReleaseNotesMajorVersion(): string | null {
        return this.releaseNotesService?.getMajorVersion() ?? null;
    }

    public async markReleaseNotesSeen(version: string): Promise<void> {
        await this.releaseNotesService?.markReleaseNotesSeen(version);
    }

    public async maybeShowReleaseNotesModal(): Promise<void> {
        await this.releaseNotesService?.maybeShowReleaseNotesModal(this.app, this);
    }

    public openReleaseNotesModal(): void {
        this.releaseNotesService?.openReleaseNotesModal(this.app, this);
    }

    /** Decided once, as the plugin loads: on a phone nothing else of it runs. */
    private onPhone = false;

    async onload() {
        this.onPhone = isPhoneScreen();
        if (this.onPhone) {
            startOnPhone(this);
            return;
        }
        // First, so everything drawn while the plugin loads gets its hover help.
        startHoverHelp();
        ensureButtonComponentCompatibility();
        this.settingsService = new SettingsService(this);
        await this.loadSettings();
        claimVaultFolder(this);
        readStampsFrom(() => this.settings);
        this.registerInterval(window.setInterval(() => void this.lookAtSettingsFile(), RadialTimelinePlugin.SETTINGS_FILE_LOOK_MS));
        // Every AI request (cloud, key check, local server, model data)
        // asserts this gate first: while AI is off, nothing leaves.
        this.register(bindAiNetworkGate(() => this.settings.enableAiSceneAnalysis === true));
        this.betaFeatures = await detectBetaFeatures(this);

        // Restore the author's search scope. Validated on read, so a malformed
        // or future-schema value yields known-good defaults rather than a
        // half-applied mixture.
        this.searchState.options = readTimelineSearchSettings(this.settings.timelineSearch);

        addIcon('rt-logo', '<g transform="translate(-56.82,-75.59) scale(0.12030)"><path fill="currentColor" d="M604.11,1274.16l-131.83.12,36.57-162.23c12.42-55.12,57.45-94.1,114.42-94.09h122.98c10.22.01,20-1.99,28.72-6.65,14.3-7.63,20.82-22.45,19.24-38.15-2.34-23.35-20.29-34.12-42.51-35.41l-201.37-.06,29.2-125.03,185.04.12c69.83,3.45,127.94,44.91,151.99,110.3,18.56,53.7,7.91,111.98-27.6,156.25-17.24,21.5-39.41,37.45-64.95,49.11l71.96,144.34c.9,1.81,1.8,2.59-1.12,1.42l-142.07.04-64.96-128.49-53.36-.13-30.34,128.56Z"/><path fill="currentColor" d="M937.3,1274.25l17.69-77.78,60.02-258.56-45.47-.23c-9.55-54.08-42.3-98.13-90.97-124.96l425-.04-28.48,125.02-129.43.05-78.44,336.43-129.93.06Z"/></g>');
        // Embed the canonical SVG so the RI mark also ships with community installs.
        // Register the SVG body, like RT: nested SVGs compound Obsidian's icon opacity.
        const inquiryIconBody = getEmbeddedAssetText('icons/radial-inquiry.svg')
            .replace(/^\s*<svg\b[^>]*>|<\/svg>\s*$/g, '');
        addIcon('ri-logo', inquiryIconBody);
        /*! Lucide circle-letter-o: Copyright (c) 2026 Lucide Icons and Contributors.
         * Permission to use, copy, modify, and/or distribute this software for any purpose
         * with or without fee is hereby granted, provided that the above copyright notice
         * and this permission notice appear in all copies.
         * THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
         * REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
         * FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT,
         * OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE,
         * DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS
         * ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE. */
        addIcon('rt-circle-letter-o', '<g fill="none" stroke="currentColor" stroke-width="8.333"><circle cx="50" cy="50" r="16.667"/><circle cx="50" cy="50" r="41.667"/></g>');
        addIcon('rt-workspace-timeline', '<g fill="none" stroke="currentColor" stroke-width="8.333" stroke-linecap="round" stroke-linejoin="round"><rect x="8.333" y="12.5" width="83.334" height="75" rx="8.333"/><path d="M50 12.5v75M50 50h41.667"/></g>');
        // Workflow video links: YouTube's play button (Obsidian's icon set has no YouTube logo). The rounded rectangle
        // takes currentColor (YouTube red, .ert-video-link); the triangle is white through its class.
        addIcon('rt-video-play', '<path fill="currentColor" stroke="none" d="M22 18H78A18 18 0 0 1 96 36V64A18 18 0 0 1 78 82H22A18 18 0 0 1 4 64V36A18 18 0 0 1 22 18Z"/><path class="ert-video-play__triangle" stroke="none" d="M41 35L68 50L41 65Z"/>');

        // Resolve the vault-local Pandoc font destination. Bundled templates
        // point at Radial Timeline/Pandoc/fonts, not MacTeX, Font Book, or
        // Google URLs. The font bytes themselves are embedded in main.js
        // (src/utils/embeddedAssets.ts) — there is no plugin-folder source
        // path to resolve, because Obsidian never installs one.
        try {
            const adapter = this.app.vault.adapter as { getBasePath?: () => string };
            const basePath = typeof adapter.getBasePath === 'function' ? adapter.getBasePath() : undefined;
            if (basePath) {
                setPandocFontPathsForVault(this);
            }
        } catch {
            // Non-fatal: export checks will report missing bundled font files.
        }
        // Publish and AI need a Mac or PC. On iPad and iPhone the PDF templates
        // are left as they are in the vault, and no AI model list is fetched.
        if (hasDesktopFeatures()) {
            try {
                const templateSync = await ensureSpecDrivenBundledFictionTemplatesCurrent(this);
                if (templateSync.failed.length > 0) {
                    console.warn(`[Radial Timeline] Failed to sync bundled PDF templates: ${templateSync.failed.join(', ')}.`);
                }
            } catch (error) {
                console.warn('[Radial Timeline] Failed to sync bundled fiction PDF templates.', error);
            }
            void getAIClient(this).refreshModelDataIfStale();
        }
        this.releaseNotesService = new ReleaseNotesService(this.settings, () => this.saveSettings());
        this.releaseNotesService.initializeFromEmbedded();
        void this.releaseNotesService.ensureReleaseNotesFresh(); // Removed argument

        // Scene ID migration deferred until vault is fully indexed
        this.app.workspace.onLayoutReady(() => {
            // After layout ready, so the notes Obsidian indexes at startup never count as copies.
            registerSceneIdCopies(this);
            void this.cleanOldSettingsCopiesOnce();
            void (async () => {
                await this.addMissingSceneIds();
                // Fresh-vault beat adoption: load+activate beats already present in
                // the manuscript. Safe here — metadata cache is populated at layout-ready.
                if (this.maybeAutoAdoptBeatSystems()) {
                    this.refreshTimelineIfNeeded(null);
                }
            })();

            // Standing community share: while sharing is on, keep the live
            // report current. Delayed so startup stays snappy; the sync is a
            // no-op when sharing is off or nothing changed.
            const runCommunitySync = (): void => {
                void import('./communityShare/communityShareClient')
                    .then(async ({ syncCommunityShareIfDue, syncCommunityTimelinesIfDue }) => {
                        await syncCommunityShareIfDue(this);
                        await syncCommunityTimelinesIfDue(this);
                    });
            };
            // A vault connected to Community on another computer arrives with its
            // record and no key: say so once per launch, rather than letting
            // every sync stop without a word. Not while saving is held: those
            // settings are defaults, not the vault's own.
            if (this.settingsHold === null) void warnIfCommunityNotConnectedHere(this);
            const communitySyncKickoff = window.setTimeout(runCommunitySync, 20_000);
            this.register(() => window.clearTimeout(communitySyncKickoff));
            // Every 6 hours the book list goes too (throttled, a no-op when not
            // syncing), so a vault left open keeps its Community last-synced
            // time fresh: the website and the Mailbox's Community sync row flag
            // a vault with no book-list sync for more than 7 days. The 20 s
            // kickoff leaves it out: the load-time sync in onload already sent
            // it, and a second call inside the 5-minute throttle window would
            // queue a trailing re-send.
            this.registerInterval(window.setInterval(() => {
                void scheduleCommunityProjectSync(this).finally(runCommunitySync);
            }, COMMUNITY_AUTO_SYNC_INTERVAL_MS));
            // A computer behind on a shared timeline (Obsidian Sync still
            // bringing the vault from another computer) tries again every
            // minute, for a while, so it checks in with Community as soon as its
            // scenes match. Does nothing otherwise (timelineCatchUpDue).
            this.registerInterval(window.setInterval(() => {
                void import('./communityShare/communityShareClient')
                    .then(({ timelineCatchUpDue, syncCommunityTimelinesIfDue }) => {
                        if (timelineCatchUpDue()) void syncCommunityTimelinesIfDue(this);
                    });
            }, 60_000));
            this.communitySyncIntervalStartedAt = Date.now();
        });

        // Load embedded fonts (no external requests per Obsidian guidelines)
        // Embedded font injection removed to avoid inserting <style> tags at runtime.
        // All styles should live in styles.css so Obsidian can manage load/unload.

        // Initialize services and managers
        this.timelineService = new TimelineService(this.app);
        this.disposables.add(this.timelineService);
        this.inquiryService = new InquiryService(this.app, this);
        // Resolve real key presence (async) now that secret storage + Inquiry
        // service exist; refreshes any open Inquiry view when it lands.
        void this.refreshCredentialPresence();
        this.inquiryEstimateService = new InquiryEstimateService();
        this.outputProfileStore = new OutputProfileStore(this);
        void this.outputProfileStore.ensureLoaded();
        this.sceneDataService = new SceneDataService(this.app, this.settings);
        this.pulsePassages = new PulsePassageStore(this);
        registerTimeReferences(this);
        this.designerStore = new DesignerStore(this);
        this.markerStore = registerMarkers(this);
        const sceneTimeService = this.addChild(new SceneTimeService(this));
        this.sceneTime = sceneTimeService;
        await sceneTimeService.initialize();
        registerManualTime(sceneTimeService);
        registerSceneWhen(this);
        registerWorldLinkRenames(this);
        this.sceneTimeHeader = this.addChild(new SceneTimeHeader(this, sceneTimeService));
        this.registerEditorExtension(sceneTimeEditorExtension(sceneTimeService));
        this.registerMarkdownPostProcessor((el, ctx) => renderReadingTime(sceneTimeService, el, ctx));
        this.sketchPlacements = new SketchPlacementStore(this);
        await this.sketchPlacements.initialize();
        this.addChild(this.sketchPlacements);
        const { SearchService } = await import('./services/SearchService');
        const { FileTrackingService } = await import('./services/FileTrackingService');
        this.searchService = new SearchService(this.app, this);
        this.fileTrackingService = new FileTrackingService(this);
        this.rendererService = new RendererService(this);
        this.commandRegistrar = new CommandRegistrar(this, this.app);
        this.sceneHighlighter = new SceneHighlighter(this);
        this.gossamerScoreService = new GossamerScoreService(this.app, this);
        this.sceneAnalysisService = new SceneAnalysisService(this);
        this.aiActivityStatusBar = new AiActivityStatusBar(this, this.aiActivity);
        this.aiActivityStatusBar.load();
        this.themeService = new ThemeService(this);
        // Before any view is registered: a timeline tab that is already open draws as soon as its view is.
        this.themeService.register();
        // A view moved to its own window keeps the elements it had, so nothing writes hover help there: start it now.
        this.registerEvent(this.app.workspace.on('window-open', (win) => listenForHoverHelp(win.doc)));
        this.registerEvent(this.app.workspace.on('window-close', (win) => stopHoverHelpForDocument(win.doc)));
        this.timelineMetricsService = new TimelineMetricsService(this);
        this.writingSessionService = new WritingSessionService(this);
        // Normalize session settings once and reconcile any session abandoned
        // by a previous crash/quit before the UI starts ticking.
        await this.writingSessionService.hydrate();
        this.registerEditorExtension(EditorView.updateListener.of((update) => this.handleWritingSessionEditorUpdate(update)));
        // Auto-track activity signals beyond typing: switching scenes and
        // scrolling/reading a scene both keep a session alive (revision time).
        this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.signalWritingActivity(true)));
        this.registerEvent(this.app.workspace.on('file-open', () => this.signalWritingActivity(true)));
        this.registerDomEvent(window, 'focus', () => this.signalWritingActivity(true));
        // Each window has its own document: scrolling a scene in a popout window counts too.
        const onScroll = () => this.signalWritingActivity();
        // bindToAllDocuments also covers popouts already open when the plugin (re)loads.
        bindToAllDocuments(this, (doc) => listenOn(doc, 'scroll', onScroll, { capture: true }));
        this.publishingValidationService = new PublishingValidationService(this);
        this.timelineAuditAiService = new TimelineAuditAiService(this);
        
        // Milestones Service (single source of truth for stage completion milestones)
        // Separate from TimelineMetricsService (estimation/tick tracking)
        const { MilestonesService } = await import('./services/MilestonesService');
        this.milestonesService = new MilestonesService(this);
        
        // APR Service
        this.authorProgressService = new AuthorProgressService(this, this.app);

        // CSS variables for publish stage colors are set once on layout ready

        this.communityMailbox = new CommunityMailbox(this);
        this.register(() => this.communityMailbox.destroy());
        // After the writing-session service: the lamp projects the open session.
        this.deskLamps = new DeskLamps(this);
        this.register(() => this.deskLamps.destroy());

        // Register the view
        this.registerView(
            TIMELINE_VIEW_TYPE,
            (leaf: WorkspaceLeaf) => {
                return new RadialTimelineView(leaf, this);
            }
        );
        // Inquiry needs a Mac or PC (AI and the local file checks): not offered on iPad or iPhone.
        if (hasDesktopFeatures()) {
            this.registerView(
                INQUIRY_VIEW_TYPE,
                (leaf: WorkspaceLeaf) => {
                    return new InquiryView(leaf, this);
                }
            );
            // The Inquiry briefing article, docked beside the Inquiry view.
            this.registerView(
                INQUIRY_BRIEFING_VIEW_TYPE,
                (leaf: WorkspaceLeaf) => new InquiryBriefingPaneView(leaf)
            );
        }
        // Writing Studio: the book as one continuous manuscript, read from its scene notes.
        this.registerView(
            WRITING_STUDIO_VIEW_TYPE,
            (leaf: WorkspaceLeaf) => new WritingStudioView(leaf, this)
        );
        registerOneDrop(this);
        // Timetable: a Bases view of the book, beside the timeline.
        this.timetableService = new TimetableService(this);
        this.timetableService.register();

        // Register ribbon + commands (single orchestration point)
        this.commandRegistrar.registerAll(this.sceneAnalysisService);
        // The Community website's Release scenes link.
        registerSceneReleaseLink(this);
        // The Community website's Open in Obsidian link for a book being added to the vault.
        registerBookFromCommunityLink(this);
        // Community's My Books link to where a book's public name is set.
        registerBookNameLink(this);

        // Add settings tab (only once)
        if (!this._settingsTabAdded) {
            this.settingsTab = new RadialTimelineSettingsTab(this.app, this);
            this.addSettingTab(this.settingsTab);
            this._settingsTabAdded = true;
        }

        // Frontmatter detection is centralized in TimelineView debouncing; avoid duplicate listeners here.

        // Listen for tab changes and file manager interactions using Obsidian's events
        // This is more reliable than DOM events
        // (file-open listener consolidated below at line ~941)

        // Track workspace layout changes to update our view
        // (layout-change listener consolidated below at line ~949)

        this.fileTrackingService.registerWorkspaceListeners();

        // Setup hover listeners
        new HoverHighlighter(this.app, this, this.sceneHighlighter).register();

        // Initialize version check service and check for updates in background
        const versionService = initVersionCheckService(this.manifest.version);
        
        // Check for updates asynchronously (don't block plugin load)
        versionService.checkForUpdates().then(hasUpdate => {
            if (hasUpdate) {
                // Refresh timeline to show update indicator
                this.refreshTimelineIfNeeded(null);
            }
        }).catch((err) => {
            console.warn('[RadialTimeline] Version check failed on startup:', err);
        });

        // Sync private Book Manager shells before APR catch-up so a campaign
        // targeting a newly added book has a server-side project mapping. Use
        // finally so a failed sync still runs the catch-up (best effort — an
        // unmapped campaign simply retries on the hourly tick).
        void scheduleCommunityProjectSync(this).finally(() => this.authorProgressService.checkAutoUpdate());
        // APR campaigns are client-scheduled: startup catches up after a closed
        // vault, then an hourly due check keeps daily/weekly/monthly campaigns
        // current while Obsidian remains open.
        this.registerInterval(window.setInterval(() => {
            void this.authorProgressService.checkAutoUpdate();
        }, 60 * 60 * 1000));

        // Dev-only debug infrastructure (tree-shaken in production)
        if (__RT_DEV__) {
            void import('./debug/index').then(m => m.installDebug(this));
        }
    }
    public getRendererService(): RendererService { return this.rendererService; }
    public getTimelineService(): TimelineService { return this.timelineService; }
    public getInquiryService(): InquiryService { return this.inquiryService; }
    public getInquiryEstimateService(): InquiryEstimateService { return this.inquiryEstimateService; }
    public getOutputProfileStore(): OutputProfileStore { return this.outputProfileStore; }
    public getPublishingValidationService(): PublishingValidationService { return this.publishingValidationService; }
    public getWritingSessionService(): WritingSessionService { return this.writingSessionService; }
    public openManuscriptExportModal(start?: import('./utils/publishingProgress').PublishStart): void {
        this.commandRegistrar.openManuscriptExportModal(undefined, start);
    }

    public consumeInquiryFreshLaunchPending(): boolean {
        const pending = this.inquiryFreshLaunchPending;
        this.inquiryFreshLaunchPending = false;
        return pending;
    }

    /** Whether a vault path is a scene note (Class: Scene), whether or not a timeline is open. */
    public isSceneFile(path: string): boolean {
        return this.sceneDataService.isSceneFile(path);
    }

    public async processSceneAnalysisByManuscriptOrder(): Promise<void> {
        await this.sceneAnalysisService.processByManuscriptOrder();
    }

    public async processSceneAnalysisBySubplotName(subplotName: string): Promise<void> {
        await this.sceneAnalysisService.processBySubplotName(subplotName);
    }

    public async processEntireSubplot(subplotName: string): Promise<void> {
        await this.sceneAnalysisService.processEntireSubplot(subplotName);
    }



    async getSceneData(options?: GetSceneDataOptions): Promise<TimelineItem[]> {
        return this.sceneDataService.getSceneData(options);
    }

    async getTimelineSceneData(options?: GetSceneDataOptions): Promise<TimelineItem[]> {
        if (getTimelineScope(this.settings) !== 'saga') {
            return this.getSceneData(options);
        }

        const books = getSagaBooks(this.settings);
        const allScenes: TimelineItem[] = [];
        for (const [bookIndex, book] of books.entries()) {
            const bookScenes = toSagaMainPlot(await this.getSceneData({ ...options, sourcePath: book.sourceFolder }), book);
            allScenes.push(...bookScenes.map(scene => ({
                ...scene,
                bookId: book.id,
                bookTitle: book.title,
                bookIndex,
                bookSourceFolder: book.sourceFolder
            })));
        }
        return allScenes;
    }

    /**
     * Get the BookMeta for the active manuscript.
     * Populated during getSceneData() — returns null if no BookMeta note exists.
     */
    getBookMeta(): BookMeta | null {
        return this.sceneDataService.getBookMeta();
    }

    /**
     * Inquiry sessions are persisted to a visible vault sidecar
     * (`Radial Timeline/Inquiry/Sessions/sessions.json`), not `data.json` — the vault is
     * the single source of truth for brief content, so briefs ship with the
     * vault and rehydrate on a fresh plugin install.
     *
     * Hydrates the in-memory working set from the vault. Any sessions that exist
     * only in a legacy `data.json` cache (pre-upgrade) are migrated into the
     * sidecar once; thereafter `performSave` strips the field from `data.json`.
     * The vault wins on key collisions.
     */
    private async hydrateInquirySessionsFromVault(settings: RadialTimelineSettings): Promise<void> {
        // Move the sidecar out of the hidden .radial-timeline/ dotfolder into the
        // visible Radial Timeline/Inquiry/Sessions/ folder before reading it.
        await migrateInquirySidecarToVisible(this.app);
        const vaultSessions = await readInquirySessionsFromVault(this.app);
        const legacySessions = (settings.inquirySessionCache?.sessions ?? []) as unknown as InquirySession[]; // SAFE: migration reads the pre-store session shape, which the settings type no longer describes

        const byKey = new Map<string, InquirySession>();
        for (const session of legacySessions) byKey.set(session.key, session);
        for (const session of vaultSessions) byKey.set(session.key, session);
        const merged = Array.from(byKey.values());

        settings.inquirySessionCache = {
            sessions: merged,
            max: DEFAULT_INQUIRY_HISTORY_LIMIT
        };

        const legacyOnly = legacySessions.some(
            legacy => !vaultSessions.some(vaultSession => vaultSession.key === legacy.key)
        );
        if (legacyOnly) {
            const activeBook = getActiveBook(settings);
            const vaultIdentity = activeBook
                ? { displayName: activeBook.title, bookFolder: activeBook.sourceFolder }
                : undefined;
            await writeInquirySessionsToVault(this.app, merged, vaultIdentity);
        }
    }

    /** Absolute vault-relative path of this plugin's data.json. */
    /** The folder Obsidian loaded this plugin from, where data.json is. */
    pluginFolder(): string {
        // manifest.dir is optional in the Obsidian API surface; the config-dir
        // plugin folder is the only location Obsidian ever loads a plugin from,
        // so it is the correct reconstruction rather than a guess.
        return this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`; // SAFE: manifest.dir is typed optional; this is the canonical plugin folder Obsidian loaded us from
    }

    private getSettingsFilePath(): string {
        return `${this.pluginFolder()}/data.json`;
    }

    /**
     * Read data.json explicitly instead of via loadData().
     *
     * Obsidian's loadData() → vault.readJson() returns null for a missing file
     * and undefined for a file it could not JSON.parse — a distinction that a
     * loose `== null` check erases, turning "your settings are damaged" into
     * "brand-new vault" and then overwriting the damaged file with defaults.
     * This reader keeps the three states apart.
     */
    async readPersistedSettings(): Promise<PersistedSettingsRead> {
        const path = this.getSettingsFilePath();
        const adapter = this.app.vault.adapter; // SAFE: data.json lives under .obsidian/, outside the Vault file index — the adapter is the only API that can reach it
        let raw: string;
        try {
            if (!(await adapter.exists(path))) return { kind: 'absent' };
            raw = await adapter.read(path);
        } catch (error) {
            return { kind: 'unreadable', error };
        }
        return parseSettingsText(raw);
    }

    /**
     * Load settings from data.json. `fromSync` is a file another computer
     * wrote, already read by onExternalSettingsChange: it is loaded the same
     * way, but what loading changes in it is not saved, so two computers on
     * different plugin versions never rewrite each other's file through Sync
     * in a loop. (A change made here that the file lacks is: takeExternalSettings.)
     */
    async loadSettings(fromSync?: { kind: 'loaded'; data: Record<string, unknown> }) {
        const live = this.settings;
        // While a step waits, a control can change `this.settings`. In a reload that must be the settings the author
        // sees, not the half-loaded ones, where the change would pass for part of the file. loadSettingsFromAnotherComputer
        // merges it in.
        const waitFor = async (step: (loading: RadialTimelineSettings) => Promise<void>): Promise<void> => {
            const loading = this.settings;
            if (fromSync) this.settings = live;
            try {
                await step(loading);
            } finally {
                this.settings = loading;
            }
        };
        const read = fromSync ?? await this.readPersistedSettings();
        if (read.kind === 'loaded') this.lastPersistedJson = persistedJson(read.data);
        if (!fromSync && this.lastPersistedJson !== null) {
            this.settingsFileHistory.holds(this.lastPersistedJson);
            this.settingsSettled = withSetupsAsText(this.lastPersistedJson);
        }
        if (read.kind === 'unreadable') {
            // Blocked state: run on defaults so the UI is usable, but never
            // persist them. saveSettings() is latched off for this session so
            // the damaged file keeps the user's only copy of their settings.
            this.settingsHold = 'unreadable';
            this.settings = Object.assign({}, DEFAULT_SETTINGS);
            console.error('[Radial Timeline] Could not parse settings file:', read.error);
            new Notice(
                t('ui.main.settingsUnreadable', { path: this.getSettingsFilePath() }),
                0
            );
            return;
        }
        // isFreshInstall means exactly "no data.json on disk" — used below to
        // suppress the backlog of upgrade alerts for brand-new vaults.
        const isFreshInstall = read.kind === 'absent';
        // No data.json in a vault that has used Radial Timeline before: its
        // settings are still on their way through Sync, or on another
        // computer. Load defaults in memory as a fresh install would, but hold
        // every save, so a default file never replaces the real one, and say
        // so. onExternalSettingsChange and "Start with new settings" end it.
        // SAFE: the vault's file list is not ready in onload, so only the adapter sees the Radial Timeline folder and scene notes (missingSettingsGuard.ts)
        const absent = isFreshInstall ? await judgeAbsentSettings(this.app.vault.adapter, this.app.vault.configDir) : null;
        if (absent === 'missing_from_used_vault' || absent === 'not_checked') {
            this.settingsHold = 'missing_from_used_vault';
            this.showMissingSettingsNotice(absent);
        }
        const loadedSettings = read.kind === 'loaded' ? { ...read.data } : {};
        // A clone's restore marker belongs to the disk record only.
        delete loadedSettings.pendingTrackedRestore;
        this.settings = Object.assign({}, DEFAULT_SETTINGS, loadedSettings);
        if (!hasDesktopFeatures()) {
            this.desktopAiChoice = this.settings.enableAiSceneAnalysis;
            this.settings.enableAiSceneAnalysis = false;
        }
        this.settings.readabilityScale = normalizeReadability(loadedSettings.readabilityScale);
        const storedSceneTemplates = this.settings.sceneYamlTemplates ?? DEFAULT_SETTINGS.sceneYamlTemplates!;
        const sceneTemplates = migrateSceneTemplates(storedSceneTemplates);
        const sceneTemplatesMigrated = sceneTemplates.base !== storedSceneTemplates.base || sceneTemplates.advanced !== storedSceneTemplates.advanced;
        this.settings.sceneYamlTemplates = sceneTemplates;
        syncMainPlotName(this.settings);
        // Colours and custom patterns from data.json are written into SVG
        // markup, so a synced or shared vault's edited copy is checked here
        // before anything renders: unsafe colours take their defaults and a
        // custom pattern that breaks the paste rules is dropped.
        this.settings.publishStageColors = sanitizePublishStageColors(this.settings.publishStageColors, DEFAULT_SETTINGS.publishStageColors);
        this.settings.subplotColors = sanitizeSubplotColors(this.settings.subplotColors, DEFAULT_SETTINGS.subplotColors);
        this.settings.savedColorSets = normalizeSavedColorSets(this.settings.savedColorSets);
        this.settings.customWorkingPatterns = sanitizeStoredHeroPatterns(this.settings.customWorkingPatterns);
        await waitFor(loading => this.hydrateInquirySessionsFromVault(loading));
        if (this.settings.publishStageColors?.House === '#DA7847') {
            this.settings.publishStageColors.House = '#F2863C';
        }
        const normalizedGossamerRunFilter = this.normalizeGossamerRunFilterSettings(this.settings.gossamerRunFilter);
        const gossamerRunFilterMigrated = JSON.stringify(this.settings.gossamerRunFilter ?? null) !== JSON.stringify(normalizedGossamerRunFilter);
        this.settings.gossamerRunFilter = normalizedGossamerRunFilter;
        this.gossamerLatestOnly = normalizedGossamerRunFilter.latestOnly;
        this.gossamerVisibleRunIds = [...normalizedGossamerRunFilter.visibleRunIds];
        this.gossamerFilterBeatSystemKey = normalizedGossamerRunFilter.beatSystemKey;
        this.gossamerSelectedSignal = coerceGossamerSignal(normalizedGossamerRunFilter.signal);
        this.settings.aiSettings = (loadedSettings as Partial<RadialTimelineSettings>).aiSettings;
        this.settings.authorProgress = migrateAuthorProgressSettings((loadedSettings as Partial<RadialTimelineSettings>).authorProgress);
        let modeMigrated = false;
        const modeNormalization = normalizeTimelineMode(this.settings.currentMode);
        if (modeNormalization.mode) {
            if (modeNormalization.mode !== this.settings.currentMode) {
                this.settings.currentMode = modeNormalization.mode;
                modeMigrated = true;
            }
        } else if (this.settings.currentMode) {
            this.settings.currentMode = DEFAULT_SETTINGS.currentMode || 'narrative';
            modeMigrated = true;
        }
        let planetarySelectionMigrated = false;
        const planetaryProfiles = Array.isArray(this.settings.planetaryProfiles) ? this.settings.planetaryProfiles : [];
        this.settings.planetaryProfiles = planetaryProfiles;
        for (const profile of planetaryProfiles) {
            if (profile?.id === MARS_TEMPLATE_ID && matchesLegacyMarsMonthNames(profile.monthNames)) {
                profile.monthNames = [...DARIAN_MARS_MONTH_NAMES];
                planetarySelectionMigrated = true;
            }
            // World zones and the Earth link (schema 1): keep only well-formed zones; a missing link means linked.
            // A link that isn't true or false is read as no link, so no scene is placed by a setting nobody chose.
            if (profile && (profile.zones !== undefined || profile.linkedToEarth !== undefined || profile.link !== undefined || profile.looksLike !== undefined)) {
                const zones = cleanWorldZones(profile.zones);
                if (JSON.stringify(zones) !== JSON.stringify(profile.zones)) {
                    profile.zones = zones;
                    planetarySelectionMigrated = true;
                }
                // A link through two scenes (schema 1) that isn't well formed is dropped: the epoch offset it set stays.
                const link = cleanWorldLink(profile.link);
                if (JSON.stringify(link) !== JSON.stringify(profile.link)) {
                    profile.link = link;
                    planetarySelectionMigrated = true;
                }
                // A look the plugin doesn't draw is dropped: the world is drawn plain until the author picks one.
                if (profile.looksLike !== undefined && !isPlanetLook(profile.looksLike)) {
                    delete profile.looksLike;
                    planetarySelectionMigrated = true;
                }
                if (profile.linkedToEarth !== undefined && typeof profile.linkedToEarth !== 'boolean') {
                    profile.linkedToEarth = false;
                    planetarySelectionMigrated = true;
                }
            }
            // Schema 2, once per world: an old Mars template world with no look is drawn as Desert.
            if (profile && typeof profile === 'object' && upgradeWorldSchema(profile)) planetarySelectionMigrated = true;
        }

        if (typeof this.settings.activePlanetaryProfileId !== 'string') {
            this.settings.activePlanetaryProfileId = '';
            planetarySelectionMigrated = true;
        }

        if (
            this.settings.activePlanetaryProfileId
            && !planetaryProfiles.some(profile => profile.id === this.settings.activePlanetaryProfileId)
        ) {
            this.settings.activePlanetaryProfileId = '';
            planetarySelectionMigrated = true;
        }

        if (
            this.settings.planetaryTimeLastDirection !== 'earth-to-planet'
            && this.settings.planetaryTimeLastDirection !== 'planet-to-earth'
        ) {
            this.settings.planetaryTimeLastDirection = DEFAULT_SETTINGS.planetaryTimeLastDirection;
            planetarySelectionMigrated = true;
        }

        let booksMigrated = false;
        const settingsAny = this.settings as unknown as Record<string, unknown>; // SAFE: migration sweeps settings by key name to drop fields the type no longer carries
        const hasBooks = Array.isArray(this.settings.books) && this.settings.books.length > 0;

        if (!hasBooks) {
            const legacySourcePath = (this.settings.sourcePath || '').trim();
            const legacyTitle = typeof settingsAny.bookTitle === 'string' ? (settingsAny.bookTitle).trim() : '';
            if (shouldSeedBookProfileFromLegacySettings({
                sourcePath: legacySourcePath,
                legacyTitle
            })) {
                const derivedTitle = (this.settings as LegacyPersistedSettings).showSourcePathAsTitle !== false
                    ? deriveBookTitleFromSourcePath(legacySourcePath)
                    : null;
                const title = legacyTitle || derivedTitle || DEFAULT_BOOK_TITLE;

                this.settings.books = [
                    normalizeBookProfile({
                        id: createBookId(),
                        title,
                        sourceFolder: legacySourcePath
                    })
                ];
                this.settings.activeBookId = this.settings.books[0].id;
                booksMigrated = true;
            } else {
                this.settings.books = [];
                this.settings.activeBookId = undefined;
            }
        } else {
            const normalized = this.settings.books.map(b => normalizeBookProfile(b));
            if (JSON.stringify(normalized) !== JSON.stringify(this.settings.books)) {
                this.settings.books = normalized;
                booksMigrated = true;
            }
            const activeExists = this.settings.activeBookId
                ? this.settings.books.some(b => b.id === this.settings.activeBookId)
                : false;
            if (!activeExists) {
                this.settings.activeBookId = this.settings.books[0]?.id;
                booksMigrated = true;
            }
        }

        if (this.settings.books.length > 0) {
            const active = getActiveBook(this.settings);
            const activeSource = active?.sourceFolder?.trim() || '';
            if (this.settings.sourcePath !== activeSource) {
                this.settings.sourcePath = activeSource;
                booksMigrated = true;
            }

            // ─── Migrate global lastUsedPandocLayoutByPreset into active book ───
            const globalLayoutPrefs = (this.settings as LegacyPersistedSettings).lastUsedPandocLayoutByPreset;
            if (active && globalLayoutPrefs && Object.keys(globalLayoutPrefs).length > 0 && !active.lastUsedPandocLayoutByPreset) {
                const validPresets = new Set(['novel', 'screenplay', 'podcast']);
                const filtered: Record<string, string> = {};
                for (const [key, val] of Object.entries(globalLayoutPrefs)) {
                    if (validPresets.has(key) && typeof val === 'string') {
                        filtered[key] = val;
                    }
                }
                if (Object.keys(filtered).length > 0) {
                    active.lastUsedPandocLayoutByPreset = filtered;
                }
                (this.settings as LegacyPersistedSettings).lastUsedPandocLayoutByPreset = {};
                booksMigrated = true;
            }
        }

        // The subplots the Canvas card menu gave cards: checked like every
        // schema-stamped record, with the first record carried in and removed.
        let canvasSubplotMemoryMigrated = false;
        const legacyCanvasPending = (this.settings as LegacyPersistedSettings).canvasPendingSubplots;
        const canvasSubplotMemory = normalizeCanvasSubplotMemory(this.settings.canvasSubplotMemory, legacyCanvasPending, new Set(this.settings.books.map(book => book.id)));
        if (JSON.stringify(canvasSubplotMemory.record) !== JSON.stringify(this.settings.canvasSubplotMemory)) {
            if (canvasSubplotMemory.record) this.settings.canvasSubplotMemory = canvasSubplotMemory.record;
            else delete this.settings.canvasSubplotMemory;
            canvasSubplotMemoryMigrated = true;
        }
        // The first record goes only once it is carried in; a newer record leaves it for the newer build.
        if (legacyCanvasPending !== undefined && canvasSubplotMemory.legacyMerged) {
            delete (this.settings as LegacyPersistedSettings).canvasPendingSubplots;
            canvasSubplotMemoryMigrated = true;
        }

        // Each book's acts and ring colors. The first time, every book takes the ones they shared.
        // A book without its own came from an older version, which showed it with the shared ones. This alone saves
        // nothing: every load works out the same, and a save made only for it could write over another computer's change.
        loadBookSetups(this.settings);
        this.bookSetupsFrom = this.settings.activeBookId;

        let timelineScopeMigrated = false;
        if (this.settings.timelineScope !== 'book' && this.settings.timelineScope !== 'saga') {
            this.settings.timelineScope = 'book';
            timelineScopeMigrated = true;
        }
        if (this.settings.timelineScope === 'saga' && !isSagaScopeAvailable(this.settings)) {
            this.settings.timelineScope = 'book';
            timelineScopeMigrated = true;
        }

        // Before anything changes the server: a Local key still in the old field was given for this one.
        const localKey = localKeyOf(this.settings);
        if (localKey) Object.assign(this.settings, { [LOCAL_KEY_SERVER_FIELD]: localKey[1] });

        // Canonical AI settings migration/validation.
        const aiMigration = migrateAiSettings(this.settings);
        this.settings.aiSettings = aiMigration.aiSettings;
        const aiValidation = validateAiSettings(this.settings.aiSettings);
        this.settings.aiSettings = aiValidation.value;
        const aiSettingsMigrated = aiMigration.changed || aiValidation.warnings.length > 0;
        if (aiMigration.retiredPinSwap) {
            new Notice(t('notices.retiredPinSwapped', {
                from: aiMigration.retiredPinSwap.from,
                to: aiMigration.retiredPinSwap.toLabel
            }), 12000);
        }
        if (aiValidation.warnings.length) {
            const prior = new Set(this.settings.aiSettings.migrationWarnings || []);
            aiValidation.warnings.forEach(warning => prior.add(warning));
            this.settings.aiSettings.migrationWarnings = Array.from(prior);
            this.settings.aiSettings.upgradedBannerPending = true;
        }

        if (!this.restoreUndecided) await waitFor(loading => this.moveWaitingKeys(loading));
        stripLegacyAiSettings(this.settings);

        if (typeof this.settings.lastSeenReleaseNotesVersion !== 'string') {
            this.settings.lastSeenReleaseNotesVersion = DEFAULT_SETTINGS.lastSeenReleaseNotesVersion;
        }
        if (this.settings.cachedReleaseNotes === undefined) {
            this.settings.cachedReleaseNotes = DEFAULT_SETTINGS.cachedReleaseNotes;
        }

        // Fresh first-time install: the upgrade/migration alerts and the
        // release-notes modal target existing users moving up from an earlier
        // version — a brand-new vault has nothing to migrate. Snapshot the
        // current alert IDs as a "pre-acknowledged at install" baseline and mark
        // the latest release notes as already seen, so a new user starts clean.
        // Future updates introduce alert IDs not in this baseline, so genuine
        // upgrade notices still surface once this user becomes an upgrader.
        let freshInstallSeeded = false;
        if (isFreshInstall && this.settings.installAlertBaseline === undefined) {
            this.settings.installAlertBaseline = getAllRefactorAlertIds();
            const latestReleaseVersion = (releaseNotesBundle as { entries?: Array<{ version?: string }> }).entries?.[0]?.version;
            if (typeof latestReleaseVersion === 'string') {
                this.settings.lastSeenReleaseNotesVersion = latestReleaseVersion;
            }
            freshInstallSeeded = true;
        }
        if (this.settings.releaseNotesLastFetched !== undefined) {
            const parsed = Date.parse(this.settings.releaseNotesLastFetched);
            if (Number.isNaN(parsed)) {
                this.settings.releaseNotesLastFetched = undefined;
            }
        }

        const legacyManuscriptFolder = systemFolderPath('Manuscript');
        const exportFolderDefault = DEFAULT_SETTINGS.manuscriptOutputFolder || systemFolderPath('Export');
        const manuscriptFolder = (this.settings.manuscriptOutputFolder || '').trim();
        let exportFolderMigrated = false;

        if (!manuscriptFolder || manuscriptFolder === legacyManuscriptFolder) {
            this.settings.manuscriptOutputFolder = exportFolderDefault;
            exportFolderMigrated = true;
        }

        if (!this.settingsService) {
            this.settingsService = new SettingsService(this);
        }

        // ─── Migrate legacy backdropYamlTemplate → backdropYamlTemplates ────
        let backdropTemplateMigrated = false;
        if (!this.settings.backdropYamlTemplates) {
            const knownBaseKeys = ['Class', 'When', 'End', 'Context', 'Synopsis'];
            const legacyBackdropTemplate = (this.settings as LegacyPersistedSettings).backdropYamlTemplate ?? '';
            if (legacyBackdropTemplate.trim()) {
                // Parse all keys from the legacy template
                const allKeys: string[] = [];
                for (const line of legacyBackdropTemplate.split('\n')) {
                    const m = line.match(/^([A-Za-z0-9 _'-]+):/);
                    if (m) {
                        const k = m[1].trim();
                        if (k && !allKeys.includes(k)) allKeys.push(k);
                    }
                }
                // Base = known base keys in canonical order; Advanced = everything else in original order
                const advancedKeys = allKeys.filter(k => !knownBaseKeys.includes(k));
                if (advancedKeys.length > 0) {
                    // Build advanced YAML string from extra keys (strip comments, use empty values)
                    const advLines = advancedKeys.map(k => `${k}:`);
                    this.settings.backdropYamlTemplates = {
                        base: `Class: Backdrop\nWhen: {{When}}\nEnd: {{End}}\nContext:`,
                        advanced: advLines.join('\n'),
                    };
                } else {
                    this.settings.backdropYamlTemplates = {
                        base: `Class: Backdrop\nWhen: {{When}}\nEnd: {{End}}\nContext:`,
                        advanced: '',
                    };
                }
                backdropTemplateMigrated = true;
            }
        }
        if (this.settings.backdropYamlTemplates?.base?.includes('Synopsis:')) {
            this.settings.backdropYamlTemplates.base = this.settings.backdropYamlTemplates.base.replace(/^Synopsis:/gm, 'Context:');
            backdropTemplateMigrated = true;
        }
        if (this.settings.backdropHoverMetadataFields === undefined) {
            this.settings.backdropHoverMetadataFields = [];
            backdropTemplateMigrated = true;
        }
        if (this.settings.enableBackdropYamlEditor === undefined) {
            this.settings.enableBackdropYamlEditor = false;
            backdropTemplateMigrated = true;
        }

        // ─── Beat base template gains In This Book (author's in-novel line) ─
        let beatTemplateMigrated = false;
        const storedBeatBase = this.settings.beatYamlTemplates?.base;
        if (storedBeatBase) {
            const withInThisBook = ensureBeatInThisBookTemplateField(storedBeatBase);
            if (withInThisBook !== storedBeatBase) {
                this.settings.beatYamlTemplates = { ...this.settings.beatYamlTemplates, base: withInThisBook };
                beatTemplateMigrated = true;
            }
        }

        // ─── Migrate legacy pandocTemplates → pandocLayouts ─────────────────
        let pandocLayoutsMigrated = false;
        const legacyTemplates = (this.settings as LegacyPersistedSettings).pandocTemplates;
        if (legacyTemplates && (!this.settings.pandocLayouts || this.settings.pandocLayouts.length === 0)) {
            const migrated: import('./types').PandocLayoutTemplate[] = [];
            const presets = ['screenplay', 'podcast', 'novel'] as const;
            const nameMap: Record<string, string> = { screenplay: 'Screenplay Template', podcast: 'Podcast Template', novel: 'Novel Template' };
            for (const preset of presets) {
                const p = legacyTemplates[preset];
                if (p && p.trim()) {
                    migrated.push({
                        id: `${preset}-migrated`,
                        name: nameMap[preset],
                        preset,
                        path: p.trim(),
                        bundled: false
                    });
                }
            }
            if (migrated.length > 0) {
                this.settings.pandocLayouts = migrated;
                (this.settings as LegacyPersistedSettings).pandocTemplates = undefined;
                pandocLayoutsMigrated = true;
            }
        }
        const bundledPandocLayoutsRegistered = ensureBundledPandocLayoutsRegistered(this);
        const publishingModelMigrated = this.syncPublishingModelState();
        let pandocLayoutReferenceMigrated = false;
        if (Array.isArray(this.settings.books)) {
            for (const book of this.settings.books) {
                const lastUsed = book.lastUsedPandocLayoutByPreset;
                if (!lastUsed) continue;
                const novelLayout = lastUsed.novel;
                if (novelLayout && RENAMED_PANDOC_LAYOUT_IDS[novelLayout]) {
                    lastUsed.novel = RENAMED_PANDOC_LAYOUT_IDS[novelLayout];
                    pandocLayoutReferenceMigrated = true;
                }
            }
        }
        const globalLastUsed = (this.settings as LegacyPersistedSettings).lastUsedPandocLayoutByPreset;
        if (globalLastUsed?.novel && RENAMED_PANDOC_LAYOUT_IDS[globalLastUsed.novel]) {
            globalLastUsed.novel = RENAMED_PANDOC_LAYOUT_IDS[globalLastUsed.novel];
            pandocLayoutReferenceMigrated = true;
        }

        // ─── Migrate vault-global stage target dates → per-book (active book) ───
        // Target dates described "the book being worked on"; they now live on
        // BookProfile.stageTargetDates. The legacy field is copied onto the
        // active book (unless it already has its own) and cleared for good.
        let stageTargetsMigrated = false;
        // The migration is the one reader the deprecated field still has; view it without the marker.
        const legacyStageTargets = (this.settings as { stageTargetDates?: StageTargetDates }).stageTargetDates;
        if (legacyStageTargets !== undefined) {
            const hasLegacyValues = Object.values(legacyStageTargets ?? {}).some(v => typeof v === 'string' && v); // SAFE: migration probe — an absent legacy object simply has no values to carry forward
            if (hasLegacyValues) {
                const activeBook = getActiveBook(this.settings);
                if (activeBook && !activeBook.stageTargetDates) {
                    activeBook.stageTargetDates = { ...legacyStageTargets };
                }
            }
            (this.settings as { stageTargetDates?: StageTargetDates }).stageTargetDates = undefined;
            stageTargetsMigrated = true;
        }
        // The single "target completion" date predates per-stage targets. It
        // meant the finished book, so it lands on Press when the active book
        // has no stage targets of its own (the only case the old tick rendered).
        const legacyCompletion = (this.settings as { targetCompletionDate?: string }).targetCompletionDate;
        if (legacyCompletion !== undefined) {
            if (legacyCompletion) {
                const activeBook = getActiveBook(this.settings);
                if (activeBook && !activeBook.stageTargetDates) {
                    activeBook.stageTargetDates = { Press: legacyCompletion };
                }
            }
            stageTargetsMigrated = true;
        }

        // ─── Migrate the vault-wide narration default → per-book ───
        // Every book without its own narration takes the vault value, so no
        // timeline changes. globalPovMode itself stays on disk through 8.0 so
        // books a 7.x device saved can be repaired (migrateVaultNarrationDefault, TODO(8.1)).
        const narrationDefaultsMigrated = migrateVaultNarrationDefault(this.settings);

        // ─── One-time reset: AI content logging off for existing installs ───
        const contentLoggingReset = resetContentLoggingOnce(this.settings);

        // ─── One-time: an empty Time zone line after When in a saved scene template ───
        const timeZoneTemplateAdded = addTimeZoneToSceneTemplateOnce(this.settings);

        // ─── One-time: a Desk Lamps switch left off in 8.11.0 keeps the lamp off ───
        // Before the stripping below deletes `showDeskLamps`.
        const deskLampsKeptOff = keepDeskLampsOffFromSwitch(this.settings);

        // Fields whose deprecation is finished: no reader remains, so the key
        // leaves the settings file rather than riding along forever.
        let legacyKeysStripped = false;
        for (const key of FINISHED_DEPRECATION_KEYS) {
            if (key in settingsAny) {
                delete settingsAny[key];
                legacyKeysStripped = true;
            }
        }
        // The settings tab that holds Resources was stored as 'pro'.
        if (settingsAny.lastSettingsTab === 'pro') {
            this.settings.lastSettingsTab = 'resources';
            legacyKeysStripped = true;
        }

        if (!fromSync) this.rememberAsLoaded(this.lastPersistedJson);
        // After what was loaded is remembered: its record is a change made here, so a merge with a file Sync brings keeps it.
        const largeTextNoticeShown = !fromSync && await this.settleLargeTextNotice(loadedSettings);
        if (!fromSync && (sceneTemplatesMigrated || freshInstallSeeded || gossamerRunFilterMigrated || aiSettingsMigrated || exportFolderMigrated || legacyKeysStripped || backdropTemplateMigrated || beatTemplateMigrated || pandocLayoutsMigrated || bundledPandocLayoutsRegistered || publishingModelMigrated || pandocLayoutReferenceMigrated || booksMigrated || canvasSubplotMemoryMigrated || timelineScopeMigrated || planetarySelectionMigrated || modeMigrated || stageTargetsMigrated || narrationDefaultsMigrated || contentLoggingReset || timeZoneTemplateAdded || deskLampsKeptOff || largeTextNoticeShown)) {
            await this.saveSettings();
        }
    }

    /**
     * Tell an author who had the Large text size, once, that it is gone. The
     * record goes in data.json, so Sync carries it and another computer stays
     * quiet. Returns whether the notice was shown, which is saved at once. That
     * none is owed goes with the next save the author's own change makes.
     */
    private async settleLargeTextNotice(saved: Record<string, unknown>): Promise<boolean> {
        if (this.settingsHold !== null) return false;
        let owed: boolean | null;
        try {
            owed = await owesLargeTextNotice(saved, this.snapshotFiles());
        } catch (error) {
            // A settings copy couldn't be read, as while Sync is writing it: the next launch looks again.
            console.warn('[Radial Timeline] Could not check the settings copies for the Large text size:', error);
            return false;
        }
        // Another computer's file may have come in while the copies were read, with the record in it.
        if (owed === null || this.settings.largeTextNoticeSettled === true) return false;
        this.settings.largeTextNoticeSettled = true;
        if (owed) new Notice(t('ui.main.largeTextGone'), 0);
        return owed;
    }

    /** True while saving is held: data.json was unreadable, or is missing from a vault that has used Radial Timeline. */
    isSettingsPersistenceBlocked(): boolean {
        return this.settingsHold !== null;
    }

    /**
     * The persistent Notice for a vault whose settings file is missing: what
     * happened, and one way out, "Start with new settings". Waiting needs no
     * button: onExternalSettingsChange picks the file up when Sync delivers it.
     */
    private showMissingSettingsNotice(verdict: 'missing_from_used_vault' | 'not_checked'): void {
        const fragment = noticeFragment();
        fragment.createDiv({ text: t('ui.main.settingsMissingTitle') });
        fragment.createDiv({ text: t(verdict === 'not_checked' ? 'ui.main.settingsUncheckedBody' : 'ui.main.settingsMissingBody') });
        const startNew = fragment.createEl('a', { text: t('ui.main.settingsMissingStartNew'), href: '#' });
        this.missingSettingsNotice = new Notice(fragment, 0);
        startNew.onClickEvent(event => {
            event.preventDefault();
            void this.startWithNewSettings();
        });
    }

    /** The author chose new settings for a vault whose old ones are missing: save the defaults now in use. */
    private async startWithNewSettings(): Promise<void> {
        if (this.settingsHold !== 'missing_from_used_vault') return;
        // The file may have arrived since the Notice opened: never write over it.
        if ((await this.readPersistedSettings()).kind !== 'absent') {
            await this.onExternalSettingsChange();
            return;
        }
        this.settingsHold = null;
        this.missingSettingsNotice?.hide();
        this.missingSettingsNotice = null;
        await this.saveSettings();
        new Notice(t('ui.main.settingsStartedNew'));
    }

    /** What copies of data.json are written with (settings/settingsSnapshots.ts). */
    private snapshotFiles(): SnapshotFiles {
        const app = this.app;
        const adapter = app.vault.adapter; // SAFE: a copy can be taken in onload, before the vault's file list is ready; only the adapter reaches the folder then
        return {
            exists: path => adapter.exists(path),
            list: path => adapter.list(path),
            read: path => adapter.read(path),
            create: async (path, text) => {
                // The parent can be missing from the index during startup, or
                // immediately after mkdir. Never retry over an arriving file.
                if (await adapter.exists(path)) throw new Error(t('ui.main.settingsWriteNotConfirmed'));
                if (app.vault.getFolderByPath(path.slice(0, path.lastIndexOf('/')))) {
                    await app.vault.create(path, text);
                } else {
                    await adapter.write(path, text);
                }
            },
            process: (path, change) => adapter.process(path, change),
            write: (path, data) => adapter.write(path, data),
            mkdir: path => adapter.mkdir(path),
            // An old daily copy goes where the author's Obsidian sends deleted files.
            trash: async path => {
                // Another computer may have removed it already, and Sync removed it here.
                if (!(await adapter.exists(path))) return;
                const file = app.vault.getFileByPath(path);
                if (file) {
                    await app.fileManager.trashFile(file);
                    return;
                }
                if (useSystemTrash(app) && await adapter.trashSystem(path)) return;
                await adapter.trashLocal(path);
            },
        };
    }

    /**
     * Today's daily copy of data.json, read from disk before today's first change to it. Never while saving is held:
     * the settings in memory are defaults then, and nothing will be written over the file.
     */
    private async snapshotSettingsIfDue(): Promise<void> {
        const now = new Date();
        const day = snapshotDay(now);
        if (this.settingsSnapshotDay === day || this.settingsHold !== null) return;
        // One try a day: a copy that fails is not tried again on every save.
        this.settingsSnapshotDay = day;
        try {
            const read = await this.readPersistedSettings();
            // No file to copy yet (a vault's first save), or one Sync is writing just now: the next save tries again.
            if (read.kind !== 'loaded') {
                this.settingsSnapshotDay = null;
                return;
            }
            await takeDailySnapshot(this.snapshotFiles(), read.data, now);
        } catch (error) {
            // The copy is extra: the save itself goes ahead.
            console.error('[Radial Timeline] Could not save a copy of the settings:', error);
            if (this.settingsSnapshotFailureShown) return;
            this.settingsSnapshotFailureShown = true;
            const reason = error instanceof Error ? error.message : String(error);
            new Notice(t('ui.main.settingsSnapshotFailed', { reason }), 0);
        }
    }

    /**
     * Settings copies made before 9.2.0 held the Community connection and writing sessions. Rewrite them without,
     * once per vault on this computer. A pass that could not finish is tried again next launch.
     */
    private async cleanOldSettingsCopiesOnce(): Promise<void> {
        // While data.json cannot be read, these copies may be the only record of the writing sessions: leave them
        // until a launch where the settings load.
        if (this.settingsHold !== null) return;
        const done = 'rt.settings-copies-cleaned.v1';
        if (this.app.loadLocalStorage(done)) return;
        try {
            const { complete } = await cleanOldSnapshots(this.snapshotFiles());
            if (complete) this.app.saveLocalStorage(done, true);
        } catch (error) {
            console.error('[Radial Timeline] Could not clean older settings copies:', error);
        }
    }

    /** A copy of this computer's settings from just before another computer's arrived. Never while saving is held. */
    private async snapshotSettingsBeforeSync(data: Record<string, unknown>): Promise<void> {
        if (this.settingsHold !== null) return;
        try {
            await takeSyncSnapshot(this.snapshotFiles(), data, new Date());
        } catch (error) {
            // The copy is extra: the other computer's settings still load.
            console.error('[Radial Timeline] Could not save a copy of the settings:', error);
            if (this.settingsSnapshotFailureShown) return;
            this.settingsSnapshotFailureShown = true;
            const reason = error instanceof Error ? error.message : String(error);
            new Notice(t('ui.main.settingsSnapshotFailed', { reason }), 0);
        }
    }

    /** The copies of data.json in the vault, newest first, for Restore settings. */
    async listSettingsSnapshots(): Promise<SettingsSnapshot[]> {
        const files = this.snapshotFiles();
        const history = await listSnapshots(files);
        if (await files.exists(CURRENT_SETTINGS)) history.unshift({ path: CURRENT_SETTINGS, kind: 'current', day: '', time: null });
        return history;
    }

    async previewSettingsSnapshot(path: string) {
        return readSnapshot(this.snapshotFiles(), path);
    }

    /** Back up settings: a copy of data.json as it is now. Returns the copy's path. */
    async backUpSettingsNow(): Promise<string> {
        if (this.settingsHold !== null) throw new Error(t('ui.main.settingsSnapshotHeld'));
        await this.saveInFlight?.catch(() => undefined); // SAFE: a failed save already raised its own Notice (notifySaveFailure)
        const read = await this.readPersistedSettings();
        if (read.kind !== 'loaded') throw new Error(t('ui.main.settingsSnapshotNoFile'));
        return takeSnapshot(this.snapshotFiles(), 'by-hand', read.data, new Date());
    }

    /**
     * Restore settings: the copy at `path` replaces the settings. This vault's Community settings and writing
     * sessions stay as they are (settingsSnapshots.restoredSettings). A copy of the settings as they are now is
     * taken first; its path is returned. The restored file reaches the other computers through Sync.
     *
     * Throws, with the settings as they were, when the copy can't be restored. `saved` is false when the copy is
     * loaded here but data.json couldn't be written (notifySaveFailure has said why); the next save writes it.
     */
    async restoreSettingsSnapshot(path: string, preview?: Record<string, unknown>): Promise<{ before: string; saved: boolean }> {
        if (this.settingsHold !== null) throw new Error(t('ui.main.settingsSnapshotHeld'));
        const files = this.snapshotFiles();
        const snapshot = await readSnapshot(files, path);
        if (preview && JSON.stringify(snapshot) !== JSON.stringify(preview)) throw new Error(t('ui.main.settingsCopyChanged'));
        // Another computer's file that Obsidian said nothing about is taken in first. Else the restore would write over
        // what that file brought.
        await this.onExternalSettingsChange();
        let before = '';
        let saved = false;
        // One change of the whole settings at a time: a file arriving from another computer waits for the
        // restore, and the restore waits for one being taken in (onExternalSettingsChange).
        const previous = this.externalSettingsChange;
        const run = (async () => {
            await previous?.catch(() => undefined); // SAFE: the earlier run raised its own Notice
            if (this.settingsHold !== null) throw new Error(t('ui.main.settingsSnapshotHeld'));
            // As when another computer's file arrives: a save asked for meanwhile waits until the copy is in.
            this.settingsReloading = true;
            let loaded = false;
            let keptOwn = false;
            try {
                await this.saveInFlight?.catch(() => undefined); // SAFE: a failed save already raised its own Notice (notifySaveFailure)
                const read = await this.readPersistedSettings();
                if (read.kind !== 'loaded') throw new Error(t('ui.main.settingsSnapshotNoFile'));
                if (!this.isKnownSettingsFile(read.data)) {
                    // One more arrived just now.
                    keptOwn = await this.loadSettingsFromAnotherComputer(read, 'another-computer') === 'kept-own';
                    throw new Error(t('ui.main.settingsRestoreChanged'));
                }
                // One that would not load is not in the settings here, so it gets a copy of its own.
                if (isSameAsLastPersisted(this.unloadableJson, read.data)) await takeSnapshot(files, 'before-restore', read.data, new Date());
                await this.snapshotSettingsIfDue();
                let held = plainCopy(this.settingsForFile());
                const guard = async (applied: boolean) => {
                    const latest = await this.readPersistedSettings();
                    if (latest.kind === 'loaded' && isSameAsLastPersisted(persistedJson(read.data), latest.data)) return;
                    const asked = this.saveDeferredByReload;
                    this.saveDeferredByReload = false;
                    if (applied) {
                        // Loading the copy can change these, and a restore that stops puts them back.
                        const waitingKeys = Object.fromEntries([...LEGACY_KEY_FIELDS, LOCAL_KEY_SERVER_FIELD].map(key => [key, held[key]]));
                        const rollback = restoreLiveFile(held, { ...plainCopy(this.settings), ...waitingKeys });
                        await this.loadSettingsFromAnotherComputer({ kind: 'loaded', data: rollback }, 'restore');
                        this.lastPersistedJson = persistedJson(read.data);
                    }
                    this.restoreUndecided = false;
                    // The restore stops here, but a change this computer had saved, and the file lacks, is written again.
                    if (latest.kind === 'loaded') keptOwn = await this.loadSettingsFromAnotherComputer(latest, 'another-computer') === 'kept-own';
                    // No other file was taken in, so a save asked for meanwhile still has to run.
                    this.saveDeferredByReload = asked && latest.kind !== 'loaded';
                    throw new Error(t('ui.main.settingsRestoreChanged'));
                };
                // Made from memory: a change can wait there for its save. One made while the copy is written needs a new
                // copy. Sync can replace data.json meanwhile, so the file is looked at again after each.
                for (let copied = false; !copied || changesAuthorSettings(persistedJson(held), plainCopy(this.settingsForFile()));) {
                    held = plainCopy(this.settingsForFile());
                    before = await takeSnapshot(files, 'before-restore', held, new Date());
                    copied = true;
                    await guard(false);
                }
                this.restoreUndecided = true;
                // Kept as they are in memory, not in data.json: a running writing session saves its words only
                // every 30 seconds.
                const live = plainCopy(this.settings);
                // Tablets disable AI in memory only. Restore must preserve the desktop preference.
                if (!hasDesktopFeatures() && this.desktopAiChoice !== undefined) live.enableAiSceneAnalysis = this.desktopAiChoice;
                await this.loadSettingsFromAnotherComputer({ kind: 'loaded', data: restoredSettings(snapshot, live) }, 'restore');
                await guard(true);
                this.restoreUndecided = false;
                loaded = true;
                await this.moveWaitingKeys(this.settings);
                // The copy is only in memory: data.json still holds what was read above, and the save replaces that.
                this.lastPersistedJson = persistedJson(read.data);
                this.settingsReloading = false;
                this.saveDeferredByReload = false;
                // Keep callbacks queued until the verified write finishes.
                saved = await this.saveSettings().then(() => true, () => false); // SAFE: notifySaveFailure explains the failure
            } finally {
                this.restoreUndecided = false;
                this.settingsReloading = false;
                const deferred = this.saveDeferredByReload;
                this.saveDeferredByReload = false;
                // A failed restore still saves a change made meanwhile unless Sync superseded it.
                if (!loaded && (deferred || keptOwn)) await this.saveSettings().catch(() => undefined); // SAFE: notifySaveFailure already told the author
            }
        })();
        this.externalSettingsChange = run;
        try {
            await run;
        } finally {
            if (this.externalSettingsChange === run) this.externalSettingsChange = null;
        }
        return { before, saved };
    }

    /**
     * Obsidian calls this when data.json changes on disk from outside Obsidian,
     * usually Obsidian Sync bringing another computer's settings.
     *
     * While saving works, the arriving file is loaded here at once, so this
     * computer's next save can't write over the other computer's changes
     * (settings/externalSettingsChange.ts). A file that matches what this
     * computer last wrote is its own, coming back: nothing to do.
     *
     * While saving is held (the file was missing or unreadable), the settings
     * the vault was waiting for have arrived. Nothing in memory is worth
     * keeping, so the plugin asks for a reload, which runs the whole start-up
     * with them.
     */
    async onExternalSettingsChange(): Promise<void> {
        if (this.onPhone) return;
        // One arriving file at a time: Sync can write data.json twice in quick succession.
        const previous = this.externalSettingsChange;
        const run = (async () => {
            await previous?.catch(() => undefined); // SAFE: the earlier run raised its own Notice; this one reads the file afresh
            await this.takeExternalSettings();
        })();
        this.externalSettingsChange = run;
        try {
            await run;
        } finally {
            if (this.externalSettingsChange === run) this.externalSettingsChange = null;
        }
    }

    private async takeExternalSettings(): Promise<void> {
        // From before the read: a save asked for meanwhile waits until the
        // arriving file is in, so it can't write over it. A save of our own
        // already on its way finishes first, so it is not taken for the other
        // computer's.
        this.settingsReloading = true;
        const mergeSaves = this.mergeSaves;
        let keptOwn = false;
        try {
            await this.saveInFlight?.catch(() => undefined); // SAFE: a failed save already raised its own Notice (notifySaveFailure)
            const read = await this.readPersistedSettings();
            // A file still arriving (empty or half written), or one that can't be read just now, is left alone and
            // looked at again (lookAtSettingsFile).
            if (read.kind !== 'loaded') {
                this.settingsFileSeen = null;
                return;
            }
            if (this.settingsHold === null) {
                if (this.isKnownSettingsFile(read.data)) return;
                const loaded = await this.loadSettingsFromAnotherComputer(read, 'another-computer');
                // The file on disk lacks a change this computer had already saved: write the two together. Counted,
                // so two computers that never agree answer each other only now and then (lookAtSettingsFile).
                keptOwn = loaded === 'kept-own' && mergeSaves < RadialTimelinePlugin.SAVE_MERGE_TRIES;
                if (loaded === 'kept-own' && !keptOwn) this.saveOwed = true;
                return;
            }
            this.showSettingsArrivedNotice();
        } finally {
            this.settingsReloading = false;
            const asked = this.saveDeferredByReload;
            if (asked || keptOwn) {
                this.saveDeferredByReload = false;
                // A failed save already raised its own Notice (notifySaveFailure); a throw here would
                // replace this read's own error and reject Obsidian's un-awaited onExternalSettingsChange.
                await this.saveSettings().catch(() => undefined); // SAFE: notifySaveFailure already told the author
                if (!asked) this.mergeSaves = mergeSaves + 1;
            }
        }
    }

    /** data.json as this computer last wrote or read it, not one that arrived since. */
    private isKnownSettingsFile(data: Record<string, unknown>): boolean {
        return [this.lastPersistedJson, this.unconfirmedJson, this.unloadableJson].some(known => isSameAsLastPersisted(known, data));
    }

    /** The settings a held vault was waiting for have arrived: one Notice asks for a reload. */
    private showSettingsArrivedNotice(): void {
        this.missingSettingsNotice?.hide();
        this.missingSettingsNotice = null;
        const fragment = noticeFragment();
        fragment.createDiv({ text: t('ui.main.settingsArrived') });
        const reload = fragment.createEl('a', { text: t('ui.main.settingsArrivedReload'), href: '#' });
        // Sync can write data.json several times: keep one Notice, not a stack of them.
        this.settingsArrivedNotice?.hide();
        const notice = new Notice(fragment, 0);
        this.settingsArrivedNotice = notice;
        reload.onClickEvent(event => {
            event.preventDefault();
            notice.hide();
            executeCommandById(this.app, 'app:reload');
        });
    }

    /**
     * Load the data.json another computer wrote into the settings this plugin
     * already holds (same object), keeping this computer's own view (its
     * timeline mode and book). When a setting the author would notice changed,
     * redraw what shows them and say so in a short Notice; send stamps and sync
     * times load quietly. Runs while saves are held (takeExternalSettings,
     * takeInFoundSettings): a save asked for meanwhile runs once the new
     * settings are in.
     *
     * A change made here that is not in data.json yet is kept beside the other
     * computer's (settings/settingsMerge.ts), and so is one the other computer
     * had not seen (settings/settingsFileHistory.ts). A restore replaces
     * everything. Returns 'failed' when the file could not be loaded (the
     * author has been told), and 'kept-own' when a setting was kept that the
     * file does not hold.
     */
    private async loadSettingsFromAnotherComputer(
        read: { kind: 'loaded'; data: Record<string, unknown> },
        source: 'another-computer' | 'restore'
    ): Promise<'loaded' | 'kept-own' | 'failed'> {
        const live = this.settings;
        const ownPersisted = this.lastPersistedJson;
        const ownAiChoice = this.desktopAiChoice;
        // Loading changes the object it is given, so it gets a copy: `read.data` stays as the file holds it.
        const arrivedJson = persistedJson(read.data);
        const ownAsLoaded = this.settingsAsLoaded;
        let arriving = plainCopy(read.data);
        let noticeable = true;
        let putBack = false;
        let settled = false;
        if (source === 'another-computer') {
            const base = this.settingsFileHistory.baseOf(read.data);
            // From a backup or Sync's version history. Compared with itself it would seem to change nothing.
            putBack = this.settingsFileHistory.held(arrivedJson);
            // Sync has already written the other computer's file over this one's. A copy before sync keeps this
            // computer's settings, in case both changed the same setting. The daily copy can't: it holds only the
            // settings from before the day's first change. One changed while the copy is written needs a new copy.
            for (let copied: string | null = null; ;) {
                const own = this.settingsChangedHere();
                arriving = putBack ? withBookSetups(restoreLiveFile(plainCopy(read.data), own)) : mergeSettings(base, own, plainCopy(read.data));
                noticeable = changesAuthorSettings(persistedJson(own), arriving);
                settled = !putBack && this.settingsSettled !== null && sameHeld(this.settingsSettled, own);
                if (!noticeable || ownPersisted === null || (copied !== null && !changesAuthorSettings(copied, own))) break;
                await this.snapshotSettingsBeforeSync(this.settingsForFile());
                copied = persistedJson(own);
            }
        }
        // A session kept here counts too: nothing else may save it before Obsidian closes.
        const keptOwn = source === 'another-computer'
            && (putBack || changesAuthorSettings(persistedJson(withSetupsWorthSaving(plainCopy(read.data))), withSetupsWorthSaving(arriving)) || !sameRunningSession(plainCopy(JSON.parse(arrivedJson)), arriving)
                || this.settingsFileHistory.lacksOlderSave(plainCopy(JSON.parse(arrivedJson)), arriving, this.settingsComputer()));
        const liveBefore = JSON.stringify(live);
        const stored = persistedJson(arriving);
        let changedMeanwhile: Record<string, unknown> | null = null;
        try {
            const incoming = withViewStateOf(live, arriving);
            // This computer's view folder would otherwise seed a new book where there are none.
            if (Array.isArray(arriving.books) && !arriving.books.length) {
                incoming.sourcePath = '';
                delete incoming.activeBookId;
            }
            await this.loadSettings({ kind: 'loaded', data: incoming });
            // What this computer last read is the other computer's file, as it arrived. A restored copy is not in
            // data.json yet.
            this.lastPersistedJson = source === 'restore' ? ownPersisted : arrivedJson;
            this.rememberAsLoaded(stored);
            // A setting changed here while the file loaded is still only in the old object.
            if (JSON.stringify(live) !== liveBefore) {
                changedMeanwhile = plainCopy(live);
                delete changedMeanwhile.inquirySessionCache; // Never in a settings file (settingsForFile).
                if (ownAiChoice !== undefined && !hasDesktopFeatures()) changedMeanwhile.enableAiSceneAnalysis = ownAiChoice;
            }
            const before = plainCopy(JSON.parse(liveBefore));
            const loaded = changedMeanwhile
                ? mergeSettings({ here: before, there: before, thereToo: before }, plainCopy(live), plainCopy(this.settings))
                : this.settings;
            this.settings = replaceSettingsInPlace(live, loaded as unknown as RadialTimelineSettings); // SAFE: a merge of two settings objects
        } catch (error) {
            // A half-loaded object must not be saved over the other computer's file.
            this.settings = live;
            this.lastPersistedJson = ownPersisted;
            this.settingsAsLoaded = ownAsLoaded;
            this.desktopAiChoice = ownAiChoice;
            // Restore settings says why itself. data.json is still this computer's own, so a change made meanwhile is
            // saved (restoreSettingsSnapshot).
            if (source === 'restore') throw error;
            this.saveDeferredByReload = false;
            this.unloadableJson = arrivedJson;
            // The author was told. Their next change writes over that file, never this computer by itself.
            this.saveOwed = false;
            console.error('[Radial Timeline] Could not load settings changed on another computer:', error);
            new Notice(t('ui.main.settingsChangedElsewhereFailed'), 0);
            return 'failed';
        }
        // A file that lacked a change of this computer's was never the settings here, so one like it is merged again.
        if (source === 'another-computer') this.settingsFileHistory.holds(arrivedJson, !keptOwn);
        if (settled) {
            this.settingsSettled = stored;
            this.settingsFileHistory.took(stored);
        }
        // The same setting may have changed here while the file loaded, after the copy above.
        if (changedMeanwhile && noticeable && changesAuthorSettings(liveBefore, changedMeanwhile)) await this.snapshotSettingsBeforeSync(changedMeanwhile);
        const result = keptOwn ? 'kept-own' : 'loaded';
        this.communityMailbox?.settingsChanged();
        this.deskLamps?.settingsChanged();
        this.aiActivityStatusBar?.settingsChanged();
        if (!noticeable) {
            // The books and other settings are new objects: an open page has to show, and save to, these.
            this.settingsTab?.redrawIfOpen();
            return result;
        }
        this.searchState.options = readTimelineSearchSettings(this.settings.timelineSearch);
        // A file can arrive while onload still loads the settings: it draws everything later, with these.
        if (this.themeService) this.redrawForSettings();
        if (source === 'another-computer') new Notice(t('ui.main.settingsChangedElsewhere'), 8000);
        return result;
    }

    private redrawForSettings(): void {
        this.setCSSColorVariables();
        this.sceneTimeHeader?.settingsChanged();
        this.refreshTimelineIfNeeded(null);
        this.settingsTab?.redrawIfOpen();
    }

    async saveSettings(): Promise<void> {
        // A book added since the last save starts from the book that was active then. Before a wait for an arriving
        // file: that file is merged with these settings.
        syncBookSetups(this.settings, this.bookSetupsFrom);
        this.bookSetupsFrom = this.settings.activeBookId;
        if (this.settingsReloading || this.saveTakingInFile) {
            this.saveDeferredByReload = true;
            return;
        }
        this.mergeSaves = 0;
        syncMainPlotName(this.settings);
        // Redraw the Scene time strips only when a setting they draw from changed, not on every writing-session save.
        const sceneTimeKey = sceneTimeSettingsKey(this.settings);
        if (sceneTimeKey !== this.sceneTimeSettingsDrawn) {
            this.sceneTimeSettingsDrawn = sceneTimeKey;
            this.sceneTimeHeader?.settingsChanged();
        }
        this.communityMailbox?.settingsChanged();
        this.deskLamps?.settingsChanged();
        this.aiActivityStatusBar?.settingsChanged();
        // Single chokepoint for the blocked state. Every save path in the
        // plugin — including the fire-and-forget `void plugin.saveSettings()`
        // sites — funnels through here, so latching it off here is what makes
        // "we did not overwrite your damaged settings file" actually true.
        if (this.settingsHold !== null) {
            // A missing settings file already has its own Notice, with the way out.
            if (this.settingsHold === 'unreadable' && !this.settingsBlockedNoticeShown) {
                this.settingsBlockedNoticeShown = true;
                new Notice(
                    t('ui.main.settingsSaveBlocked'),
                    0
                );
            }
            return;
        }
        this.saveRequested = true;
        if (!this.saveInFlight) {
            this.saveInFlight = (async () => {
                try {
                    while (this.saveRequested) {
                        this.saveRequested = false;
                        await this.performSave();
                    }
                } finally {
                    this.saveInFlight = null;
                }
            })();
        }
        try {
            await this.saveInFlight;
        } catch (error) {
            this.notifySaveFailure(error);
            throw error;
        }
    }

    /**
     * Surface a settings-write failure once, centrally.
     *
     * ~150 call sites either fire `void plugin.saveSettings()` or sit inside an
     * `onChange` handler whose returned promise Obsidian discards, so without
     * this a disk-full / read-only-vault / sync-lock write failure is invisible:
     * the toggle stays flipped, the section re-renders from the in-memory
     * object, and the user's only symptom is that settings "randomly reset" on
     * the next launch. saveSettings() is the single chokepoint, so one catch
     * here covers every one of those sites.
     *
     * Rate-limited to one Notice per window so a burst of failing saves cannot
     * stack dozens of dialogs; suppressed attempts still reach the console.
     */
    private notifySaveFailure(error: unknown): void {
        // While saving keeps failing, a Notice every half minute would help nobody.
        if (this.savingOwed && this.saveFailureTold) {
            console.error('[Radial Timeline] Settings save failed again:', error);
            return;
        }
        const now = Date.now();
        const withinWindow = now - this.lastSaveFailureNoticeAt < RadialTimelinePlugin.SAVE_FAILURE_NOTICE_WINDOW_MS;
        if (withinWindow && this.lastSaveFailureNoticeAt !== 0) {
            console.error('[Radial Timeline] Settings save failed (Notice suppressed — repeat within rate-limit window):', error);
            return;
        }
        this.lastSaveFailureNoticeAt = now;
        this.saveFailureTold = true;
        console.error('[Radial Timeline] Settings save failed:', error);
        const reason = error instanceof Error ? error.message : String(error);
        new Notice(
            t('ui.main.settingsSaveFailed', { reason }),
            0
        );
    }

    /**
     * Older settings fields whose value belongs in secret storage move there. Not on iPad or iPhone: AI is off there,
     * and those values belong on the Mac or PC that uses them.
     */
    private async moveWaitingKeys(settings: RadialTimelineSettings): Promise<void> {
        if (!hasDesktopFeatures() || !needsLegacyKeyMigration({ settings })) return;
        const { warnings } = await migrateLegacyKeysToSecretStorage({ app: this.app, settings, saveSettings: () => this.saveSettings() });
        if (!warnings.length) return;
        const canonical = settings.aiSettings ?? buildDefaultAiSettings();
        canonical.migrationWarnings = [...new Set([...(canonical.migrationWarnings ?? []), ...warnings])];
        settings.aiSettings = canonical;
    }

    /** The settings in memory, as data.json holds them. */
    private settingsForFile(): Record<string, unknown> {
        this.syncGossamerRunFilterSettings();
        this.syncLegacySourcePathFromActiveBook();
        this.syncPublishingModelState();
        recordBookNarrations(this.settings);
        stripLegacyAiSettings(this.settings);
        // Inquiry sessions live in the vault sidecar (single source of truth),
        // never in data.json. Strip the in-memory mirror before writing so the
        // brief store has exactly one persisted home.
        const persistedSettings = { ...this.settings };
        delete persistedSettings.inquirySessionCache;
        if (!hasDesktopFeatures() && this.desktopAiChoice !== undefined) persistedSettings.enableAiSceneAnalysis = this.desktopAiChoice;
        return persistedSettings;
    }

    /**
     * Write the settings to data.json. A file Sync brought since this computer
     * last wrote or loaded it is taken in first, then the two are written
     * together, so neither side's change is lost.
     */
    private async performSave(): Promise<void> {
        // The first save of the day keeps a copy of the file it is about to replace.
        await this.snapshotSettingsIfDue();
        for (let tries = 0; tries < RadialTimelinePlugin.SAVE_MERGE_TRIES; tries++) {
            const found = await this.writeSettingsFile(this.settingsForFile()).catch((error: unknown) => {
                this.saveOwed = true;
                throw error;
            });
            if (!found) return;
            await this.takeInFoundSettings(found);
        }
        this.saveOwed = true;
        throw new Error(t('ui.main.settingsWriteNotConfirmed'));
    }

    /** Returns null once data.json holds `settings`, or another computer's settings found there. */
    private async writeSettingsFile(settings: Record<string, unknown>): Promise<Record<string, unknown> | null> {
        // The text is fixed before anything is awaited: a setting changed meanwhile goes in the next save.
        const own = JSON.stringify(settings);
        let written = persistedJson(settings);
        if (__RT_DEV__) {
            const match = detectPlaintextCredentialPattern(written);
            if (match) {
                console.error(
                    `[AI][credentials] Plaintext credential detected in settings serialization: ${match}. `
                    + 'Use saved keys and clear older key fields.'
                );
            }
        }
        // One more save of this computer's, unless the file holds the same: then the same text is written again. Over a
        // damaged file the same settings count too, or they would look like an earlier file someone put back.
        const textOver = (data: Record<string, unknown> | null): string => {
            const next = JSON.parse(own) as Record<string, unknown>; // SAFE: the settings object written just above
            // This marker lives only in data.json. Keep it across restarts and
            // local preferences, but never propagate it into a project copy.
            delete next.pendingTrackedRestore;
            if (protectTracked || (data?.pendingTrackedRestore === true && sameProjectForRecovery(data, next))) {
                next.pendingTrackedRestore = true;
            }
            written = persistedJson(next);
            if (!data || !isSameAsLastPersisted(written, data)) {
                const saved = savedByOf(next);
                const computer = this.settingsComputer();
                const counted = Number(this.app.loadLocalStorage(RadialTimelinePlugin.SETTINGS_SAVES_STORAGE)) || 0;
                const count = Math.max(counted, saved[computer] ?? 0) + 1;
                this.app.saveLocalStorage(RadialTimelinePlugin.SETTINGS_SAVES_STORAGE, count);
                this.settings.savedBy = next.savedBy = { ...saved, [computer]: count };
                written = persistedJson(next);
            }
            return JSON.stringify(next, null, 2);
        };
        const path = this.getSettingsFilePath();
        const adapter = this.app.vault.adapter; // SAFE: only this plugin's own settings file, which the Vault API can't reach
        // `process` needs a file. Adding nothing to it makes one, and leaves a file Sync brings meanwhile as it is.
        const isNew = !(await adapter.exists(path));
        // If the recovery folder cannot be checked, do not replace a possible
        // tracked project and do not prevent the live settings from being saved.
        const protectTracked = this.lastPersistedJson === null
            && await adapter.exists(CURRENT_SETTINGS).catch(() => true);
        if (isNew) await adapter.append(path, '');
        const found = await writeOverKnownSettings(textOver, {
            process: change => adapter.process(path, change),
            isKnown: data => this.isKnownSettingsFile(data),
            wait: waitForSettingsFile,
        }, isNew);
        if (found) return found;
        const before = this.lastPersistedJson;
        this.settingsFileHistory.holds(written, false);
        this.settingsSettled = written;
        this.lastPersistedJson = written;
        this.settingsAsLoaded = null;
        this.unloadableJson = null;
        this.saveOwed = false;
        // Reading the file back tells Obsidian this write was ours. If Obsidian looks before that, it asks about our own
        // write: `isKnownSettingsFile` answers, and an open Settings page stays as it is (`update` in SettingsTab). The
        // read also marks a file Sync wrote just after as seen, so that one is handed back here.
        for (let tries = 0; tries < 3; tries++) {
            if (tries) await waitForSettingsFile();
            const now = parseSettingsText(JSON.stringify(await this.loadData().catch(() => null) ?? null)); // SAFE: a file that can't be read is looked at again, then the save fails
            // The file from before is a write that did nothing, not an earlier file someone put back.
            const notWritten = now.kind === 'loaded' && before !== written && isSameAsLastPersisted(before, now.data);
            if (now.kind !== 'loaded' || notWritten) continue;
            if (!isSameAsLastPersisted(written, now.data)) return now.data;
            this.settingsFileHistory.holds(written);
            this.unconfirmedJson = null;
            // Only the verified disk value can advance the recovery copy. A failed
            // backup never turns a successful settings save into a failed one.
            try {
                const files = this.snapshotFiles();
                // A clone may contain only the tracked recovery file. Creating
                // data.json must leave it available for Restore settings.
                if (now.data.pendingTrackedRestore !== true || !(await files.exists(CURRENT_SETTINGS))) {
                    await refreshCurrentSettings(files, now.data, before);
                }
                this.currentCopyFailureShown = false;
            } catch (error) {
                console.warn('[Radial Timeline] Could not refresh the settings recovery copy.', error);
                if (!this.currentCopyFailureShown) {
                    this.currentCopyFailureShown = true;
                    new Notice(t('ui.main.currentCopyFailed'), 0);
                }
            }
            this.saveFailureTold = false;
            return null;
        }
        // The disk may still hold the file from before, or take this one later: both are this computer's own.
        this.unconfirmedJson = written;
        this.lastPersistedJson = before;
        // It wasn't written, or something removed or damaged it since.
        throw new Error(t('ui.main.settingsWriteNotConfirmed'));
    }

    /**
     * Obsidian says nothing about a file dated before this computer's last save, and Sync keeps the date a file had on
     * the computer that wrote it. So the plugin looks for itself now and then, and reads the file when its date changed.
     * It also makes the save that `saveOwed` stands for.
     */
    private async lookAtSettingsFile(): Promise<void> {
        if (this.saveOwed) {
            this.saveOwed = false;
            this.savingOwed = true;
            // A save that fails is owed still, and tried again at the next look.
            await this.saveSettings().catch(() => undefined); // SAFE: notifySaveFailure already told the author
            this.savingOwed = false;
            this.mergeSaves = RadialTimelinePlugin.SAVE_MERGE_TRIES - 1;
        }
        try {
            const adapter = this.app.vault.adapter; // SAFE: only this plugin's own settings file, which the Vault API can't reach
            const date = (await adapter.stat(this.getSettingsFilePath()))?.mtime ?? null;
            if (date === null || date === this.settingsFileSeen) return;
            this.settingsFileSeen = date;
            await this.onExternalSettingsChange();
        } catch (error) {
            this.settingsFileSeen = null;
            console.error('[Radial Timeline] Could not look at the settings file:', error);
        }
    }

    /**
     * Give the active book's scenes without an ID one, as the plugin starts. A tablet leaves this to the vault's other
     * device: a scene that hasn't synced yet would get a different ID on each. If the tablet is the only device, it
     * adds them. While saving is held the settings are defaults, so whether another device exists is unknown.
     */
    private async addMissingSceneIds(): Promise<void> {
        if (!hasDesktopFeatures()) {
            if (this.settingsHold !== null) return;
            const here = this.settingsComputer();
            if (Object.keys(savedByOf({ savedBy: this.settings.savedBy })).some(device => device !== here)) return;
        }
        const added = await migrateSceneFrontmatterIds(this);
        if (added > 0) new Notice(t('ui.main.sceneIdsAdded', { scenes: tCount('scene', added) }));
    }

    /** This computer's name in `savedBy`. */
    settingsComputer(): string {
        const stored: unknown = this.app.loadLocalStorage(RadialTimelinePlugin.SETTINGS_COMPUTER_STORAGE);
        if (typeof stored === 'string' && stored) return stored;
        const name = window.crypto.randomUUID().slice(0, 8);
        this.app.saveLocalStorage(RadialTimelinePlugin.SETTINGS_COMPUTER_STORAGE, name);
        return name;
    }

    /** `stored` is the file, or the settings, that memory was just loaded from. */
    private rememberAsLoaded(stored: string | null): void {
        this.settingsAsLoaded = stored === null ? null : { loaded: persistedJson(this.settingsForFile()), stored: withSetupsAsText(stored) };
    }

    /** This computer's settings for a merge: what loading tidied counts as unchanged. */
    private settingsChangedHere(): Record<string, unknown> {
        const current = plainCopy(this.settingsForFile());
        if (!this.settingsAsLoaded) return current;
        const { loaded, stored } = this.settingsAsLoaded;
        const here = asStored(JSON.parse(loaded), current, JSON.parse(stored)) as Record<string, unknown>; // SAFE: three settings objects give one
        // Loading notes which server a waiting Local key is for. The server may have been changed here since.
        const localKey = localKeyOf(here) && (localKeyOf(current) ?? localKeyOf(plainCopy(JSON.parse(stored))));
        return localKey ? { ...here, localApiKey: localKey[0], [LOCAL_KEY_SERVER_FIELD]: localKey[1] } : here;
    }

    /** Load the settings a save found in data.json. Another save asked for meanwhile follows this one. */
    private async takeInFoundSettings(data: Record<string, unknown>): Promise<void> {
        this.saveTakingInFile = true;
        try {
            // The author was told the file didn't load; saving now would replace it without their next change.
            const loaded = await this.loadSettingsFromAnotherComputer({ kind: 'loaded', data }, 'another-computer');
            if (loaded === 'failed') throw new Error(t('ui.main.settingsWriteNotConfirmed'));
        } finally {
            this.saveTakingInFile = false;
            // A reload in progress runs its own deferred save when it ends.
            if (this.saveDeferredByReload && !this.settingsReloading) {
                this.saveDeferredByReload = false;
                this.saveRequested = true;
            }
        }
    }

    // Helper method to validate and remember folder paths
    async validateAndRememberPath(path: string): Promise<boolean> {
        return this.settingsService.validateAndRememberPath(path);
    }

    // ── Settings-aware refresh (tiered impact model) ─────────────────
    // Settings UI calls this instead of refreshTimelineIfNeeded(null) so
    // that only settings with a real visual effect trigger a render.
    //
    //   Tier 1 ("none")       — no-op; just save.
    //   Tier 2 ("selective")  — selective DOM-mutation path (no container.empty()).
    //   Tier 3 ("full")       — full SVG rebuild (same as the legacy path).

    onSettingChanged(impact: import('./settings/SettingImpact').SettingImpact): void {
        if (impact.kind === 'none') return;

        if (impact.kind === 'selective') {
            // Route through the batched scheduler so rapid changes are coalesced.
            // Debounce 50 ms — fast enough to feel live, slow enough to batch.
            this.timelineService.scheduleRender(impact.changeTypes, 50);
            return;
        }

        // impact.kind === 'full' — debounce 100 ms to avoid flicker cascades
        this.refreshTimelineIfNeeded(null, 100);
    }

    // Method to refresh the timeline if the active view exists (with debouncing)
    refreshTimelineIfNeeded(file: TAbstractFile | null | undefined, delayMs?: number) {
        // For settings changes (file=null), use 0ms delay for immediate feedback
        // For file changes, use provided delay or default 400ms
        const effectiveDelay = file === null && delayMs === undefined ? 0 : (delayMs ?? 400);
        this.timelineService.refreshTimelineIfNeeded(file, effectiveDelay);
    }

    // Search related methods
    public openSearchPrompt(): void { this.searchService.openSearchPrompt(); }

    public performSearch(term: string): void { this.searchService.performSearch(term); }

    public clearSearch(): void { this.searchService.clearSearch(); }

    /** Clear search on view close: invalidates the in-flight run, no re-render. */
    public abandonSearch(): void { this.searchService.abandonSearch(); }

    /** Stop an in-flight concept run at the next chunk boundary. */
    public cancelSearch(): void { this.searchService.cancelSearch(); }

    public setCSSColorVariables(): void {
        this.themeService.applyCssVariables();
        // Status patterns in Timetable number cells are drawn from these colors.
        refreshTimetableViews();
        // Canvas cards repaint subplots that wear their own color.
        getOpenDocuments(this.app.workspace).forEach(doc => doc.defaultView?.dispatchEvent(new Event(SUBPLOT_COLORS_CHANGED_EVENT)));
    }

    // Add helper method to highlight search terms

    // Helper method to convert DocumentFragment to string for backward compatibility


    // --- START: Color Conversion & Desaturation Helpers ---
    // Ensure these are PUBLIC
    public desaturateColor(hexColor: string, amount: number): string {
        const rgb = hexToRgb(hexColor);
        if (!rgb) return hexColor;
        const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
        hsl.s = Math.max(0, hsl.s * (1 - amount));
        const desat = hslToRgb(hsl.h, hsl.s, hsl.l);
        return rgbToHex(desat.r, desat.g, desat.b);
    }
    // --- END: Color Conversion & Desaturation Helpers ---

    // Add this function inside the RadialTimelinePlugin class
    public calculateCompletionEstimate(scenes: TimelineItem[]) {
        return this.timelineMetricsService.calculateCompletionEstimate(scenes);
    }

    /** Opens the AI activity panel: what is running, and the last run. */
    showAiActivity(): void {
        this.aiActivityStatusBar.openPanel();
    }

    async saveGossamerScores(
        scores: Map<string, number>,
        signal: GossamerSignalType = DEFAULT_GOSSAMER_SIGNAL,
        justifications?: Map<string, string>,
        source: 'manual-entry' | 'clipboard-paste' = 'manual-entry'
    ): Promise<void> {
        await this.gossamerScoreService.saveScores(scores, signal, justifications, source);
    }

    onunload() {
        if (this.onPhone) return;
        disposeAIClient(this);
        // Settings can own a live local-model generation even when Obsidian
        // reloads the plugin without first calling PluginSettingTab.hide().
        // Dispose its UI timers before the old instance loses those hooks; the
        // client-owned diagnostic itself is allowed to settle normally.
        this.settingsTab?.disposeAsyncWork();
        // disposeAsyncWork runs on every Settings draw, so it leaves a running
        // section reveal alone; an unload ends it (its timer and listeners).
        this.settingsTab?.endSectionReveal();
        // A throttled project sync queued by a settings edit must not fire
        // against this unloaded instance.
        cancelPendingCommunityProjectSync();
        // Tear down registered services first; failures are caught per-item
        // so one bad cleanup cannot leak the rest.
        this.disposables.disposeAll();
        // Clean up any other resources
        this.aiActivityStatusBar?.unload();
        // Clean up tooltip anchors appended to document.body
        stopHoverHelp();
        // Do not detach leaves here; Obsidian owns leaf teardown.
    }

    public dispatch<T>(type: string, detail: T): void {
        this.eventBus.dispatchEvent(new CustomEvent(type, { detail }));
    }

    public subscribe<T>(type: string, listener: (detail: T) => void): () => void {
        const wrapped: EventListener = (event) => {
            listener((event as CustomEvent<T>).detail);
        };
        this.eventBus.addEventListener(type, wrapped);
        return () => this.eventBus.removeEventListener(type, wrapped);
    }

    public getTimelineAuditAiService(): TimelineAuditAiService {
        return this.timelineAuditAiService;
    }

} // End of RadialTimelinePlugin class
