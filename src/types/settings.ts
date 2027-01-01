import type { InquiryScope, InquiryZone } from '../inquiry/state';
import type { AiSettingsV1, AIRoleTemplate } from '../ai/types';
import type { DesignedStyleSpec } from '../publishing/designedStyle';
import type { ImportedTemplateCheckRecord } from '../publishing/importedTemplateCheck';
import type { GossamerRunTiming } from '../gossamer/runTiming';
import type { StoryMapProvenance } from '../timetable/storyMapProvenance';
import type { PassageChoice } from '../sceneAnalysis/passageModels';
import type { PlanetLook } from '../utils/planetLook';

export type AiContextTemplate = AIRoleTemplate;

/** Export identity and author-reviewed note membership; never stored in scene YAML. */
export type ManuscriptSource =
    | { kind: 'book'; bookId: string }
    | { kind: 'folder' | 'file'; path: string; paths: string[]; title: string; author: string };

export interface SavedManuscriptSource {
    schemaVersion: 1;
    id: string;
    name: string;
    source: Exclude<ManuscriptSource, { kind: 'book' }>;
    candidatePaths: string[];
}

export interface BookDesignerSceneAssignment {
    sceneNumber: number;
    act: number;
    subplotIndex: number;
}

export interface BookDesignerTemplate {
    /** Layouts saved before Scene Builder always created scenes. */
    entryKind?: 'Sketch' | 'Scene';
    /** Older layouts may intentionally assign a low scene number to a later act. */
    numberByAct?: boolean;
    /** Zero-based scene offsets. Titles and destination folders belong to the book. */
    chapterStarts?: number[];
    id: string;
    name: string;
    templateType: 'base' | 'advanced';
    createdAt: string;
    scenesToGenerate: number;
    targetRangeMax: number;
    timeIncrement: string;
    selectedActs: number[];
    subplots: string[];
    characters: string[];
    generateBeats: boolean;
    assignments: BookDesignerSceneAssignment[];
    targetBookId?: string;
    targetPath?: string;
}

export type ManuscriptSceneHeadingMode = 'scene-number' | 'scene-number-title' | 'title-only';
export type UsageContext = 'novel' | 'screenplay' | 'podcast';
/**
 * Closed enumeration of book-meta fields that profiles may declare as
 * required/recommended. Adding a new field forces an exhaustive case in
 * `collectMissingBookMetaFields` (compile-time error via assertNever).
 */
export type BookMetaFieldKey =
    | 'Book.title'
    | 'Book.author'
    | 'Rights.year'
    | 'Rights.copyright_holder'
    | 'Publisher.name'
    | 'Identifiers.isbn_paperback';
export type OutputIntent = 'print-book' | 'submission-manuscript' | 'screenplay-pdf' | 'podcast-script' | 'epub' | 'web';
export type TemplateSource = 'bundled' | 'vault' | 'imported';
export type ValidationLevel = 'info' | 'warning' | 'error';
export type ProfileOrigin = 'built-in' | 'duplicated' | 'imported' | 'legacy-custom' | 'designed';
export type HealthState = 'ready' | 'warning' | 'blocked';

export interface ManuscriptExportCleanupOptions {
    stripComments: boolean;
    // Editorialist author queries (%%query: …%%, or the legacy %%ai: …%%) are a
    // distinct comment category: the generic stripComments pass spares them so
    // they survive an export bound for review. They are removed only when
    // stripAiComments is on (the field keeps its pre-rename name so saved
    // export settings carry over).
    stripAiComments: boolean;
    stripLinks: boolean;
    stripCallouts: boolean;
    stripBlockIds: boolean;
}

/**
 * Legacy persisted preset shape (pre-ExportProfile). Read once on load by
 * migratePublishingModelState, which converts it into exportProfiles and the
 * key is removed from settings.
 */
export interface ManuscriptExportTemplate {
    id: string;
    name: string;
    createdAt: string;
    exportType: 'manuscript' | 'outline';
    manuscriptPreset: 'novel' | 'screenplay' | 'podcast';
    outlinePreset: 'beat-sheet' | 'episode-rundown' | 'shooting-schedule' | 'index-cards-csv' | 'index-cards-json';
    outputFormat: 'markdown' | 'pdf' | 'docx' | 'csv' | 'json';
    tocMode: 'markdown' | 'plain' | 'none' | 'document';
    tocDepth?: number;
    /** Append each scene's SceneId to its TOC entry. Useful when sending exports to AI reviewers. */
    includeSceneIdInToc?: boolean;
    /** Append each scene's SceneId to its body heading. Useful when AI may crop the TOC out of context. */
    includeSceneIdInHeading?: boolean;
    sceneHeadingMode?: ManuscriptSceneHeadingMode;
    order: 'narrative' | 'chronological' | 'reverse-narrative' | 'reverse-chronological';
    subplot: string;
    updateWordCounts: boolean;
    includeSynopsis: boolean;
    includeMatter: boolean;
    saveMarkdownArtifact: boolean;
    /** Word/PDF: every source line break starts a new paragraph. */
    lineBreaksAsParagraphs?: boolean;
    exportCleanup: ManuscriptExportCleanupOptions;
    splitMode: 'single' | 'parts';
    splitParts: number;
    selectedLayoutId?: string;
}

export interface ValidationIssue {
    code: string;
    level: ValidationLevel;
    message: string;
    detail?: string;
    scope: 'asset' | 'profile' | 'book-meta' | 'matter' | 'export';
    field?: string;
    actionable?: boolean;
}

export interface ValidationSummary {
    state: HealthState;
    errorCount: number;
    warningCount: number;
    topMessage?: string;
}

export interface TemplateAsset {
    id: string;
    source: TemplateSource;
    engine: 'pandoc-latex';
    path: string;
    bundled?: boolean;
    checksum?: string;
    installed: boolean;
}

export interface TemplateCapability {
    key: 'sceneHeadingMode' | 'partEpigraphs' | 'modernClassicStructure' | 'semanticMatter';
    label: string;
}

export type TemplateTier = 'free' | 'pro';
export type TemplateKind = 'book' | 'screenplay' | 'podcast' | 'custom';

export interface TemplateProfile {
    id: string;
    assetId: string;
    legacyLayoutId: string;
    origin: ProfileOrigin;
    name: string;
    description: string;
    usageContexts: UsageContext[];
    outputIntent: OutputIntent;
    tier: TemplateTier;
    templateKind: TemplateKind;
    recommendedUse?: string;
    styleKey: string;
    summary: string;
    guidance?: string;
    previewMode: 'static' | 'generated';
    capabilities: TemplateCapability[];
    requiredBookMetaFields: BookMetaFieldKey[];
    recommendedBookMetaFields: BookMetaFieldKey[];
    supportedMatterRoles: string[];
    status: 'ready' | 'draft' | 'invalid';
}

export interface ExportProfile {
    id: string;
    name: string;
    templateProfileId: string;
    usageContext: UsageContext;
    outputFormat: 'pdf' | 'markdown' | 'docx' | 'csv' | 'json';
    exportType: 'manuscript' | 'outline';
    manuscriptPreset?: 'novel' | 'screenplay' | 'podcast';
    outlinePreset?: 'beat-sheet' | 'episode-rundown' | 'shooting-schedule' | 'index-cards-csv' | 'index-cards-json';
    tocMode?: 'markdown' | 'plain' | 'none' | 'document';
    tocDepth?: number;
    /** Append each scene's SceneId to its TOC entry. */
    includeSceneIdInToc?: boolean;
    /** Append each scene's SceneId to its body heading. */
    includeSceneIdInHeading?: boolean;
    order?: 'narrative' | 'chronological' | 'reverse-narrative' | 'reverse-chronological';
    subplot?: string;
    includeMatter: boolean;
    includeSynopsis: boolean;
    updateWordCounts: boolean;
    saveMarkdownArtifact: boolean;
    /**
     * Word/PDF: every source line break starts a new paragraph, for scenes
     * written with single returns. Off for hard-wrapped text.
     */
    lineBreaksAsParagraphs: boolean;
    cleanup: ManuscriptExportCleanupOptions;
    splitMode: 'single' | 'parts';
    splitParts: number;
    selectionPolicy: 'full-book' | 'manual-range';
    /** 1-based scene range start (inclusive). Restored on next modal open; clamped to current scene count. */
    rangeStart?: number;
    /** 1-based scene range end (inclusive). Restored on next modal open; clamped to current scene count. Absent with a start: the range runs to the last scene. */
    rangeEnd?: number;
}

export interface BookPublishingPreferences {
    bookId: string;
    defaultExportProfileId?: string;
    lastUsedExportProfileId?: string;
    /** Snapshot of modal state from the last close, including ad-hoc tweaks made on top of any selected preset. */
    lastUsedExportProfileSnapshot?: ExportProfile;
    preferredTemplateProfileIdByContext?: Partial<Record<UsageContext, string>>;
    profileOverrides?: Record<string, {
        sceneHeadingMode?: ManuscriptSceneHeadingMode;
        partEpigraphs?: string[];
        partEpigraphAttributions?: string[];
    }>;
}

export interface PublishingValidationSnapshot {
    assetIssues: Record<string, ValidationIssue[]>;
    profileIssues: Record<string, ValidationIssue[]>;
    exportProfileIssues: Record<string, ValidationIssue[]>;
    activeBookMetaIssues: ValidationIssue[];
    matterIssues: ValidationIssue[];
    preflightIssues: ValidationIssue[];
    templateCompatibilityIssues: ValidationIssue[];
    templateCompatibility?: {
        templateName: string;
        templateId: string;
        level: 'invalid' | 'legacy' | 'compatible';
        variables: {
            hasBody: boolean;
            hasTitle: boolean;
            hasAuthor: boolean;
            hooks: Record<string, boolean>;
        };
        declaredCapabilities: string[];
        detectedCapabilities: string[];
    };
}

export interface BeatSystemConfig {
    beatYamlAdvanced: string;
    beatHoverMetadataFields: HoverMetadataField[];
}

export interface BeatDefinition {
    name: string;
    act: number;
    purpose?: string;
    id?: string;
    range?: string;
}

export interface SavedBeatSystem {
    id: string;
    name: string;
    description?: string;
    beats: BeatDefinition[];
    createdAt: string;
}

export type BeatSourceKind = 'builtin' | 'starter' | 'saved' | 'blank' | 'detected';

export type BeatLibraryCategory = 'narrative' | 'engine' | 'format' | 'saved' | 'blank';

export interface BeatLibraryItem {
    id: string;
    kind: BeatSourceKind;
    category: BeatLibraryCategory;
    icon?: string;
    name: string;
    description?: string;
    beats: BeatDefinition[];
    config: BeatSystemConfig;
    linkedSavedSystemId?: string;
}

export interface LoadedBeatTab {
    tabId: string;
    sourceKind: BeatSourceKind;
    sourceId?: string;
    name: string;
    description?: string;
    beats: BeatDefinition[];
    config: BeatSystemConfig;
    linkedSavedSystemId?: string;
    dirty: boolean;
    /** Deletes and renames made in Design that the vault's beat notes don't show. */
    beatEdits?: BeatSetEdits;
}

/**
 * What the author changed in a beat set's Design tab that the beat notes don't
 * show yet. Kept per tab, so it belongs to one beat set in one book.
 */
export interface BeatSetEdits {
    schema: 1;
    /** Match keys of beat notes whose beat was deleted from the set. Gossamer skips these notes. */
    deletedNoteKeys: string[];
    /** A renamed beat's match key, to the path of the note it matched before the first rename. */
    renamedFrom: Record<string, string>;
}

export interface BeatWorkspaceState {
    loadedTabIds: string[];
    tabsById: Record<string, LoadedBeatTab>;
    activeTabId?: string;
}

/**
 * How a book is narrated. A book's default lives on its BookProfile; a scene
 * narrated differently says so in its `Narration:` field. 'off' means not set:
 * the first listed character is marked ¹.
 */
export type NarrationMode = 'off' | 'first' | 'second' | 'third' | 'omni' | 'objective';
export type ReadabilityScale = 'normal' | 'follow';
export type RuntimeContentType = 'novel' | 'screenplay' | 'audiobook';
/**
 * Subplot ring layout against the all-scenes outer ring.
 * 'fill' — a subplot's scenes spread evenly across the whole segment.
 * 'sequence' — each scene sits at its outer-ring angle; gaps are real.
 */
export type SubplotAlignment = 'fill' | 'sequence';

export type ChronologueCalendarDefault = 'earth' | 'planetary' | 'remember';
export type ChronologueCalendarView = 'earth' | 'planetary';
export type PlanetaryTimeConversionDirection = 'earth-to-planet' | 'planet-to-earth';
export type PovMarkerLabel = '0' | '1' | '2' | '3';

export interface RuntimeRateProfile {
    id: string;
    label: string;
    contentType: RuntimeContentType;
    dialogueWpm: number;
    actionWpm: number;
    narrationWpm: number;
    beatSeconds: number;
    pauseSeconds: number;
    longPauseSeconds: number;
    momentSeconds: number;
    silenceSeconds: number;
    sessionPlanning?: {
        draftingWpm?: number;
        recordingWpm?: number;
        editingWpm?: number;
        dailyMinutes?: number;
        dailyWords?: number;
    };
}

export type WritingSessionMode = 'drafting' | 'revising' | 'editing' | 'planning';
export type WritingSessionStage = 'Zero' | 'Author' | 'House' | 'Press' | 'Mixed';
export type WritingSessionStagePreference = WritingSessionStage | 'auto';
export type WritingSessionTargetMode = 'time' | 'words' | 'both';

export interface WritingSessionDefaults {
    defaultMode: WritingSessionMode;
    defaultStage?: WritingSessionStagePreference;
    targetMode?: WritingSessionTargetMode;
    /**
     * Remembered state of the "Countdown sprint" toggle in the start panel:
     * ON counts a time target down to zero, OFF counts up with no bell.
     * Default ON.
     */
    countdownSprint?: boolean;
    weeklyGoalDays?: number;
    writingStatsOpen?: boolean;
    /**
     * Auto-track is always on: a session the author has begun pauses, resumes,
     * and banks time from real editing activity (typing, cursor moves,
     * scrolling, scene switches) instead of the author driving the pause
     * button. It never starts a session — the author always presses Begin. The
     * pause/resume buttons remain a manual override.
     *
     * Gap (ms) with no activity after which a running session is
     * paused, freezing elapsed time at the last activity. Resumes silently on
     * the next activity. Default 2 minutes.
     */
    idleTimeoutMs?: number;
    /**
     * Remembered default for the per-save "post to community feed" toggle in
     * the completion modal. Only meaningful at the top sharing level with an
     * active Community Share connection; the author still sees and can flip
     * the toggle at every save. Default OFF (sharing is opt-in at every layer).
     */
    postSessionsToFeed?: boolean;
}

export interface ActiveWritingSession {
    id: string;
    bookId?: string;
    bookTitle?: string;
    mode: WritingSessionMode;
    stage?: WritingSessionStage;
    stagePreference?: WritingSessionStagePreference;
    startedAt: string;
    lastResumedAt: string;
    pausedAt?: string;
    elapsedMsBeforePause: number;
    goalMinutes?: number;
    /**
     * Total elapsed milliseconds at the start of the current countdown sprint.
     * Allows a completed countdown to continue as the same saved session while
     * restarting the visible countdown interval.
     */
    countdownSegmentStartElapsedMs?: number;
    /**
     * Heartbeat timestamp written while the session is actively running. Used
     * to detect sessions abandoned by an app crash/quit: if the gap since the
     * last heartbeat exceeds the stale threshold, elapsed time is frozen at
     * this point instead of counting the dead time.
     */
    lastSeenAt?: string;
    /**
     * Auto-track: ISO timestamp of the last *real* writing activity (keystroke,
     * cursor move, scroll, or scene switch while focused on a scene). Distinct
     * from `lastSeenAt`, which is the crash heartbeat that ticks every second
     * regardless of activity. Drives idle auto-pause/finalize.
     */
    lastActivityAt?: string;
    /**
     * ISO timestamp of the last words counted, in a scene or any other note.
     * Of two computers' copies of a session, the one with the latest activity
     * or typing stands (settings/settingsMerge.ts). Idle detection ignores it.
     */
    lastTypedAt?: string;
    /**
     * True when the session is currently paused by idle auto-detection — it
     * resumes silently on the next activity. Distinguishes an idle pause from a
     * manual pause (the author's explicit hold), which auto-track never touches.
     */
    idleAuto?: boolean;
    targetMode?: WritingSessionTargetMode;
    goalWords?: number;
    typedWords?: number;
    wordSnapshot?: {
        startedWords: number;
        paths: string[];
    };
    /**
     * Per-scene attribution accumulated during the session: active milliseconds
     * and typed words, keyed by scene path. A memory aid surfaced at save time —
     * the active-ms values sum to roughly the session elapsed. PRIVATE (contains
     * scene paths); never emitted to non-private audiences.
     */
    sceneActivity?: Record<string, SceneActivityTotals>;
    /**
     * Scene path currently credited the in-progress activity window. The gap to
     * the next activity is attributed here, then this advances to the
     * newly-focused scene. Transient; not part of the saved record.
     */
    currentScenePath?: string;
}

export interface SceneActivityTotals {
    activeMs: number;
    typedWords: number;
}

export interface WritingSessionRecord {
    id: string;
    bookId?: string;
    bookTitle?: string;
    mode: WritingSessionMode;
    stage?: WritingSessionStage;
    stagePreference?: WritingSessionStagePreference;
    startedAt: string;
    endedAt: string;
    /**
     * Local writing day credited by stats. Defaults to the session start day
     * for recovered/stale sessions while `endedAt` remains the actual save time.
     */
    sessionDate?: string;
    elapsedMs: number;
    wordsAdded?: number;
    typedWords?: number;
    netWordDelta?: number;
    scenesCompleted?: number;
    /** Vault paths of scenes touched during the session. PRIVATE — never emitted to non-private audiences. */
    scenePaths?: string[];
    /**
     * Vault paths of scenes that transitioned to Complete during the session.
     * PRIVATE — never emitted to non-private audiences. Captured at stop()
     * time so completion attribution is durable on the record even if the
     * scene's stage later moves.
     */
    scenesCompletedPaths?: string[];
    pagesEdited?: number;
    note?: string;
    source: 'timer' | 'manual';
    /**
     * Per-scene time + typed-word breakdown for the session. PRIVATE — contains
     * scene paths; never emitted to non-private audiences. Day views aggregate
     * these across the day's records.
     */
    scenesActivity?: SceneActivityRecord[];
}

export interface SceneActivityRecord {
    path: string;
    activeMs: number;
    typedWords: number;
}

export interface WritingSessionsSettings {
    /**
     * Persisted data-shape version. Stamped by `normalizeWritingSessionsSettings`.
     * Lets future plugin releases (and the planned companion website) migrate
     * older exported session data deterministically. Absent = pre-versioned (v0).
     */
    schemaVersion?: number;
    defaults: WritingSessionDefaults;
    active?: ActiveWritingSession;
    records: WritingSessionRecord[];
}

export interface LlmTimingStats {
    averageTokenPerSec: number;
    lastJobTokenCount: number;
    lastJobDurationMs: number;
    sampleSize: number;
    recentSamples: number[];
    sampleCount: number;
}

/**
 * Persisted form of the timeline-search scope options.
 *
 * A view preference, deliberately stored in plugin settings and never in scene
 * frontmatter — scene YAML belongs to the author.
 */
export interface PersistedTimelineSearchOptions {
    schemaVersion: 1 | 2;
    timelineFields: boolean;
    body: boolean;
    llmAssist: boolean;
    semanticIndex?: boolean;
}

export interface HoverMetadataField {
    key: string;           // Frontmatter key
    label: string;         // Display label
    icon: string;          // Lucide icon name
    enabled: boolean;      // Show in hover synopsis
}

export interface StructuralMoveHistoryEntry {
    timestamp: string;
    itemType: 'Scene' | 'Beat';
    itemId: string;
    itemLabel: string;
    sourceContext?: string;
    destinationContext?: string;
    summary: string;
    renameCount?: number;
    crossedActs?: boolean;
    rippleRename?: boolean;
}

/** A book's subplots that wear their own ring color: subplot name → lower-case `#rrggbb`. */
export interface OwnSubplotColorsRecord {
    schemaVersion: 1;
    colors: Record<string, string>;
}

/** What each book sets for its own timeline (see utils/bookSetup). */
export interface BookSetup {
    actCount: number;
    /** The act labels as typed, separated by commas. */
    actLabelsRaw: string;
    /** The 16 subplot ring colors, in ring order. */
    subplotColors: string[];
}

/** Each book's setup, by book id. */
export interface BookSetupsRecord {
    schemaVersion: 1;
    books: Record<string, BookSetup>;
    /** Those of removed books: a book can come back. */
    removed?: Record<string, BookSetup>;
    /** Only while there is no book: what the next one starts with. */
    next?: BookSetup;
    /** What `next` was when the last book went. A difference is what the author changed since. */
    nextWas?: BookSetup;
    /** What a book started with that was added while there was none. A part that is still so follows a change made in an older version. */
    started?: Record<string, BookSetup>;
    /** The shared acts and colors as they were at the last save. A difference means an older version changed them since. */
    shared?: BookSetup;
}

/**
 * A persisted record stamped with a schema version newer than this build
 * reads. It is kept exactly as found, so a newer Radial Timeline still has it
 * after this one saves settings, and it is never read or rewritten here.
 */
export interface NewerSchemaRecord {
    schemaVersion: number;
    [field: string]: unknown;
}

/** One of the author's own color sets. */
export interface ColorSet {
    id: string;
    name: string;
    /** The four stage colors, Zero to Press, or the 16 ring colors, outermost first. */
    colors: string[];
}

/** The author's own color sets, those for the stages and those for a book's rings (see utils/colorThemes). */
export interface SavedColorSetsRecord {
    schemaVersion: 1;
    stages: ColorSet[];
    rings: ColorSet[];
}

/** The narration defaults migration, done (see migrateVaultNarrationDefault). */
export interface NarrationDefaultsMigration {
    schemaVersion: 1;
    /** Books whose narration came from the vault value and that the writer has not set since. */
    inheritedBookIds: string[];
    /**
     * Each book's narration as of the last save, by book id. A device still on
     * 7.x drops `narrationMode` from the books when it saves but keeps this
     * record, so the repair gives a narration set in 8.0 back to its book.
     * Absent on a record saved before it existed.
     */
    bookNarrations?: Record<string, Exclude<NarrationMode, 'off'>>;
}

/** Cards on one Canvas that the Canvas card menu gave a subplot. */
export interface CanvasSubplotChoice {
    bookId: string;
    /** The subplot, which may not have scenes yet (a new subplot named from the menu). */
    subplot: string;
    /** The color the cards were given, lower-case `#rrggbb`. */
    color: string;
    /**
     * The cards, by Canvas node id. Absent only on a choice carried over from
     * the first record (canvasPendingSubplots), which named no cards: it
     * stands for the idea cards on that Canvas wearing `color`.
     */
    cards?: string[];
    /**
     * Cards given this subplot that are still on the Canvas but wear another
     * color for now, say after an undo. Coloring one back (a redo) gives it
     * this subplot again; the next time the Canvas opens, they are dropped.
     */
    dormant?: string[];
    /**
     * Named with New subplot… (or given a subplot named that way) before the
     * subplot had scenes. Only such a choice makes a subplot the book lacks
     * a new one; any other choice whose subplot is gone (renamed, removed)
     * no longer counts, and its cards are matched by color.
     */
    created?: true;
    /**
     * When the menu last gave cards this choice (ms since the epoch). The
     * Canvas saves its file seconds after a recolor, so a file saved before
     * this time cannot yet show the color, and is not read against the choice.
     */
    at?: number;
}

/** What the Canvas card menu gave each card, by Canvas file path. */
export interface CanvasSubplotMemoryRecord {
    schemaVersion: 1;
    canvases: Record<string, CanvasSubplotChoice[]>;
}

/** Per-stage publishing target dates (YYYY-MM-DD strings). Scoped per book. */
export interface StageTargetDates {
    Zero?: string;
    Author?: string;
    House?: string;
    Press?: string;
}

export interface BookProfile {
    /** Ambiguous or impossible imported dates, held only while the same scene still has that value. */
    unresolvedImportDates?: Record<string, string>;
    /** Relative to this book. Empty or absent keeps new marker notes beside scenes. */
    markerFolder?: string;
    id: string;
    title: string;
    sourceFolder: string;
    /** Versioned copy provenance. Scene IDs remain lineage IDs across copies. */
    copy?: {
        schemaVersion: 1;
        kind: 'submission-snapshot' | 'working-draft';
        sourceBookId: string;
        createdAt: string;
    };
    /** Originals default to included; copies default to excluded. */
    includeInSaga?: boolean;
    fileStem?: string;
    /**
     * Retired 2026-12-14: the book's public name is its Title in Settings →
     * Publish. While a label from before then differs from the Title, the
     * name Community shows stays, until the author answers its row in Publish:
     * "Use as Title" or Send. It goes once Community has that name.
     */
    publicLabel?: string;
    /** Shows on the book's Community page. Edited in Settings → Publish → Book details. */
    publicDescription?: string;
    /** Publishing target dates for THIS book (Progress & status panel). */
    stageTargetDates?: StageTargetDates;
    /**
     * The zone of THIS book's home clock, a standard name such as
     * `America/Chicago`, set in its book details. A scene with no Time zone of
     * its own, and no Place note with one, is read on it. Absent means no home:
     * every When is read as written, with no daylight saving (utils/sceneClock).
     * Plugin data, never scene YAML.
     */
    homeTimeZone?: string;
    /** Name of THIS book's main plot, the subplot that owns ring 1 (see utils/mainPlot). Absent means "Main Plot". Renamed in the Subplot Manager. */
    mainPlotName?: string;
    /**
     * How THIS book is narrated, set in its book details. A scene's own
     * `Narration:` overrides it. Absent means not set ('off' is never stored).
     */
    narrationMode?: Exclude<NarrationMode, 'off'>;
    /**
     * Subplots in THIS book that wear their own ring color instead of a palette
     * slot, such as a subplot created from a Canvas card color (see
     * utils/ownSubplotColors). Plugin data, never scene YAML.
     */
    ownSubplotColors?: OwnSubplotColorsRecord | NewerSchemaRecord;
    lastUsedPandocLayoutByPreset?: Partial<Record<'novel' | 'screenplay' | 'podcast', string>>;
    layoutOptions?: Record<string, BookLayoutOptions>;
    beatWorkspace?: BeatWorkspaceState;
    recentStructuralMoves?: StructuralMoveHistoryEntry[];
    /**
     * User-defined Book Pages preview order. Each entry is a `ResolvedPage.id`
     * (e.g. `note:Books/X/0.2 Title Page.md` or `bookmeta:copyright`). Applied
     * via `applyBookPageOrder`. Empty/undefined → canonical order. The export
     * pipeline consumes this field when assembling front/back matter.
     */
    bookPageOrder?: string[];
    /** Generated page IDs omitted from this book. Custom notes use Enabled. */
    omittedGeneratedPages?: string[];
    /**
     * Where this book's chapters come from (utils/timelineChapters). Absent
     * means the `Chapter` scene property, the long-standing behavior.
     */
    chapterSource?: ChapterSource;
    /**
     * What marks each scene in THIS book's Word export, chosen in the export
     * window. Absent means automatic: a `#` between scenes when the book has
     * chapters, a "Scene 12" heading when it has none (see wordManuscriptBlocks).
     */
    wordSceneDivider?: WordSceneDivider;
    /**
     * True when THIS book's Word export leaves out chapter and part headings,
     * chosen in the export window (for chapters set up only to try things).
     * Absent means the headings are exported.
     */
    wordOmitChapters?: true;
}

/** A `#` between scenes, or a heading on each scene with this text. */
export type WordSceneDivider = 'scene-break' | ManuscriptSceneHeadingMode;

/**
 * Where a book's chapters come from.
 * - property: the `Chapter` field on a scene opens a chapter; the scenes after
 *   it continue in that chapter until the next marker.
 * - folder: the folder `depth` levels under the book's manuscript folder is
 *   the chapter (1 = folders directly in it, 2 = folders inside those, as
 *   with Act/Chapter folders); its name is the chapter's title.
 */
export type ChapterSource = { kind: 'property' } | { kind: 'folder'; depth: number };

export interface BookLayoutOptions {
    partEpigraphs?: string[];
    partEpigraphAttributions?: string[];
    sceneHeadingMode?: ManuscriptSceneHeadingMode;
}

export type AuthorProgressFrequency = 'manual' | 'daily' | 'weekly' | 'monthly';
export type AprExportFormat = 'png' | 'svg';
export type AprExportQuality = 'standard' | 'ultra' | 'print';

/**
 * What every Author Progress report shares: who wrote the book and how
 * progress is measured. Per-report choices live on the report itself, and
 * colors and fonts live in the style a report points to.
 */
export interface AuthorProgressDefaults {
    aprProgressMode?: 'stage' | 'date' | 'full';
    aprTrackedStage?: AprTrackedStage;
    aprProgressDateStart?: string;
    aprProgressDateTarget?: string;
    aprTargetSceneCount?: number; // Author-estimated total scenes — APR denominator when current scene count is smaller
    aprStylingExpanded?: boolean; // Collapse state for the style designer

    // Custom background presets (user-saved colors with names)
    aprCustomBgPresets?: Array<{ label: string; color: string }>;

    // Identity
    authorName?: string;
}

/**
 * Schema 2: the Default report is the first entry in `campaigns` (id
 * `default`) and every report names a saved style. Schema 1 kept the Default
 * report and its colors loose inside `defaults`.
 */
export interface AuthorProgressSettings {
    schemaVersion: 2;
    defaults: AuthorProgressDefaults;
    styleProfiles: AprStyleProfile[];
    campaigns: AuthorProgressCampaign[];
}

export type AprTrackedStage = 'Zero' | 'Author' | 'House' | 'Press';

export interface AprStyleSettings {
    aprBackgroundColor?: string;
    aprCenterTransparent?: boolean;
    aprBookAuthorColor?: string;
    aprAuthorColor?: string;
    aprEngineColor?: string;
    aprPercentNumberColor?: string;
    aprTheme?: 'dark' | 'light' | 'none';
    aprSpokeColorMode?: 'dark' | 'light' | 'none' | 'custom' | 'sync';
    aprSpokeColor?: string;
    aprBookTitleFontFamily?: string;
    aprBookTitleFontWeight?: number;
    aprBookTitleFontItalic?: boolean;
    aprBookTitleFontSize?: number;
    aprAuthorNameFontFamily?: string;
    aprAuthorNameFontWeight?: number;
    aprAuthorNameFontItalic?: boolean;
    aprAuthorNameFontSize?: number;
    aprPercentNumberFontSize1Digit?: number;
    aprPercentNumberFontSize2Digit?: number;
    aprPercentNumberFontSize3Digit?: number;
    aprRtBadgeFontFamily?: string;
    aprRtBadgeFontWeight?: number;
    aprRtBadgeFontItalic?: boolean;
    aprRtBadgeFontSize?: number;
    aprShowRtAttribution?: boolean;
}

/** A named style. The one with id `default` always exists and cannot be deleted. */
export interface AprStyleProfile {
    id: string;
    name: string;
    createdAt: string;
    style: AprStyleSettings;
}

/**
 * Teaser Reveal stages for progressive reveal (4 stages)
 * Each level unlocks more visual detail as progress increases
 *
 * ring    = Progress ring only, no scenes (formerly called 'bar' internally)
 * scenes  = Scene cells + acts rendered in grayscale with patterns, completed = gray
 * colors  = Full publish stage colors revealed (status + stage)
 * full    = All subplot rings visible
 */
export type TeaserRevealLevel = 'ring' | 'scenes' | 'colors' | 'full';

/**
 * Teaser Reveal preset configurations
 */
export type TeaserPreset = 'slow' | 'standard' | 'fast' | 'custom';

/**
 * Teaser Reveal thresholds - percentage at which each level unlocks
 * Order: ring (0%) → scenes → colors → full
 */
export interface TeaserThresholds {
    scenes: number;    // When to show scene cells + acts (e.g., 10%)
    colors: number;    // When to show full publish stage colors (e.g., 30%)
    full: number;      // When to show subplot rings / complete view (e.g., 60%)
}

/**
 * Disabled stages for Teaser Reveal
 * Authors can skip middle stages by clicking on preview cards
 */
export interface TeaserDisabledStages {
    scenes?: boolean;  // Skip SCENES stage
    colors?: boolean;  // Skip COLORS stage
}

/**
 * Teaser Reveal settings for progressive reveal
 */
export interface TeaserRevealSettings {
    enabled: boolean;
    preset: TeaserPreset;
    customThresholds?: TeaserThresholds;
    disabledStages?: TeaserDisabledStages;
}

/**
 * One Author Progress report: the Default report (id `default`) or a campaign
 * the author added. Each publishes its own image on its own schedule. The file
 * path is derived from these fields (see `buildReportEmbedPath`), never stored.
 */
export interface AuthorProgressCampaign {
    id: string;
    name: string;                    // "Kickstarter", "Newsletter", "Website", etc.
    isActive: boolean;               // Paused reports are skipped by the schedule

    // Update Schedule
    updateFrequency: AuthorProgressFrequency;
    refreshThresholdDays: number;    // Days before reminder appears (for manual mode)
    lastPublishedDate?: string;      // ISO string - when last updated
    lastPublishedFingerprint?: string; // Local output and destination at the last successful write

    // Community share surface: also send this report to the author's
    // My Books page on the community website. It arrives private there; the
    // author activates public display on the website (never from the plugin).
    sendToCommunity?: boolean;
    lastCommunityUploadAttemptAt?: string;
    lastCommunityUploadedAt?: string;
    lastCommunityUploadStatus?: 'private' | 'active';
    lastCommunityUploadError?: string;

    // Output
    exportFormat: AprExportFormat;
    aprExportQuality: AprExportQuality;

    // Book targeting: a chosen book, or undefined to follow the active book
    targetBookId?: string;

    // The saved style this report is drawn with
    styleProfileId: string;

    // Teaser reveal shows more of the timeline as progress grows. When it is
    // off the report always shows `viewMode`.
    teaserReveal: TeaserRevealSettings;
    viewMode: TeaserRevealLevel;
}

export type SceneInclusion = 'excluded' | 'summary' | 'full';

export type InquirySourcesPreset = 'default' | 'light' | 'deep';
export type BriefingThemePreference = 'auto' | 'light' | 'dark';

export interface InquiryClassConfig {
    className: string;
    enabled: boolean;
    bookScope: SceneInclusion;
    sagaScope: SceneInclusion;
    referenceScope: SceneInclusion;
}

export interface InquirySourcesSettings {
    preset?: InquirySourcesPreset;
    scanRoots?: string[];
    resolvedScanRoots?: string[];
    bookInclusion?: Record<string, boolean>;
    classScope?: string[];
    classes?: InquiryClassConfig[];
    classCounts?: Record<string, number>;
    lastScanAt?: string;
}

export interface InquiryTimingHistoryEntry {
    /**
     * 3: time per provider pass on one named model. 2 named no model and 1
     * scaled by input size; both are ignored.
     */
    schemaVersion: 3;
    /** Wall time of one provider pass in the latest completed Inquiry question. */
    passDurationMs: number;
    /**
     * The model that ran it ("provider::modelId"). A question on another model
     * starts from the default: a Local pass can take minutes where a cloud
     * pass takes seconds.
     */
    modelKey: string;
    updatedAt: string;
}

/** Only `latest` is read; older vaults may still hold obsolete keyed entries beside it. */
export interface InquiryTimingHistory {
    latest?: InquiryTimingHistoryEntry;
}

export type InquiryCanonicalPromptState = 'loaded' | 'customized';

/** Older vaults may still store a `tier` ('core' | 'signature') here; it is never read and is dropped on load. */
export interface InquiryCanonicalPromptRef {
    id: string;
    version: number;
    zone: InquiryZone;
    state?: InquiryCanonicalPromptState;
}

export interface InquiryPromptSlot {
    id: string;
    label?: string;
    question: string;
    enabled: boolean;
    builtIn?: boolean;
    requiresContext?: boolean;
    canonical?: InquiryCanonicalPromptRef;
}

export type InquiryPromptConfig = Record<InquiryZone, InquiryPromptSlot[]>;

export type InquiryBuiltInQuestionSetId = 'starter' | 'full';
export type InquiryQuestionSetId = InquiryBuiltInQuestionSetId | 'custom';

/**
 * Settings → Inquiry → Question set (schema 1). `inquiryPromptConfig` is always the list Inquiry asks.
 * While Custom is active that list is the Custom set, and `savedCustom` is absent. While Starter or Full
 * is active, `savedCustom` keeps the author's Custom set until Custom is pressed again.
 * Absent in vaults from before 2026-12-15: `resolveInquiryQuestionSets` reads the set from the list.
 */
export interface InquiryQuestionSetState {
    schemaVersion: 1;
    active: InquiryQuestionSetId;
    savedCustom?: InquiryPromptConfig;
}

export interface InquiryTargetCache {
    lastBookId?: string;
    lastTargetSceneIdsByBookId?: Record<string, string[]>;
}

export interface InquiryCorpusThresholds {
    emptyMax: number;
    sketchyMin: number;
    mediumMin: number;
    substantiveMin: number;
}

export interface OmnibusProgressState {
    totalQuestions: number;
    completedQuestionIds: string[];
    scope: InquiryScope;
    questionIds: string[];
    useOmnibus: boolean;
    corpusSettingsFingerprint: string;
    indexNotePath?: string;
    abortedAt?: string;
}

export interface InquirySessionCacheRecord {
    sessions: {
        key: string;
        baseKey: string;
        result: unknown;
        createdAt: number;
        lastAccessed: number;
        stale?: boolean;
        status?: 'saved' | 'unsaved' | 'error' | 'simulated';
        briefPath?: string;
        targetSceneIds: string[];
        focusBookId?: string;
        scope?: InquiryScope;
        questionZone?: InquiryZone;
        pendingEditsApplied?: boolean;
        pendingEditsEmpty?: boolean;
        logPath?: string;
        cacheWindowExpiresAt?: number;
        cacheReuseFingerprint?: string;
        cacheReuseState?: 'idle' | 'eligible' | 'warm';
        providerCacheStatus?: 'hit' | 'created';
        cachedStableRatio?: number;
        cachedStableTokens?: number;
        totalInputTokens?: number;
    }[];
    max: number;
}

export interface GossamerRunFilterSettings {
    latestOnly: boolean;
    visibleRunIds: string[];
    beatSystemKey: string;
    /**
     * Signal the timeline is currently plotting (momentum, tension, activity, interiority).
     * Only runs matching this signal are shown in the runs panel and plotted.
     * Defaults to 'momentum' — legacy runs without a stored signal read as momentum.
     */
    signal?: string;
}

/** A Pandoc LaTeX layout template scoped to a manuscript preset. */
export interface PandocLayoutTemplate {
    id: string;                // unique, e.g. "bundled-fiction-signature-literary"
    name: string;              // display name, e.g. "Signature Literary"
    preset: 'novel' | 'screenplay' | 'podcast';
    path: string;              // vault-relative or absolute path to .tex file
    description?: string;      // optional user-editable description shown in Pro settings
    bundled?: boolean;         // true for RT-generated sample templates
    origin?: ProfileOrigin;    // provenance for newly imported templates
    tier?: TemplateTier;
    templateKind?: TemplateKind;
    recommendedUse?: string;
    draft?: boolean;           // staged import that should not be treated as activated yet
    /**
     * Imported layouts only: the template text that last built a test PDF, by
     * hash, and what that PDF measured. An imported layout whose file no
     * longer matches cannot export until it is checked again
     * (publishing/importedTemplateState.ts).
     */
    importCheck?: ImportedTemplateCheckRecord;
    usesModernClassicStructure?: boolean; // emit rtPart/rtSceneSep markers and chapter headings in PDF compilation
    hasEpigraphs?: boolean;
    hasSceneOpenerHeadingOptions?: boolean;
    /**
     * Spec for layouts authored via the Designed Style wizard (origin === 'designed').
     * The .tex file at `path` is regenerated from this spec on save; this field is the source of truth.
     */
    designedSpec?: DesignedStyleSpec;
}

export type SettingsTabId = 'core' | 'social' | 'community' | 'inquiry' | 'publishing' | 'ai' | 'advanced' | 'resources';

export type CommunityShareConnectionStatus = 'disconnected' | 'pending' | 'connected' | 'paused' | 'revoked';
export type CommunityShareAudience = 'private_draft' | 'public' | 'followers' | 'trusted_authors' | 'private_link';
export type CommunityShareTier = 0 | 1 | 2 | 3 | 4 | 5;
export type CommunityShareReportPeriod = 'weekly' | 'monthly' | 'manual';
export type CommunityShareFieldKey =
    | 'project.title'
    | 'project.alias'
    | 'project.status'
    | 'project.genre'
    | 'project.custom_genre_label'
    | 'activity.report_period'
    | 'activity.writing_days'
    | 'activity.minutes_total'
    | 'activity.words_added'
    | 'activity.session_count'
    | 'activity.mode_mix'
    | 'activity.scenes_completed_by_stage'
    | 'activity.stage_mix'
    | 'activity.completed_scene_count'
    | 'activity.revised_scene_count'
    | 'activity.streak'
    | 'structure.real_scene_titles'
    | 'activity.exact_session_timestamps';

export type CommunityShareFieldPolicy = Record<CommunityShareFieldKey, boolean>;

export interface CommunityShareConnectionSettings {
    status: CommunityShareConnectionStatus;
    connectionId?: string;
    activationTokenId?: string;
    profileId?: string;
    /**
     * Bound website project. `null` for a connection activated without a book
     * (decision 2026-09-23): the server binds it on the first successful
     * project sync. Every project sync stores the server's
     * `connection_project_id` here when it differs, so a book changed on the
     * website (My Books "Change book") reaches the plugin on the next sync.
     */
    projectId?: string | null;
    publicSlug?: string;
    connectedAt?: string;
    lastSyncedAt?: string;
    /** Payload hash of the last successful publish/sync; automatic syncs skip when unchanged. */
    lastSyncedPayloadHash?: string;
    disconnectedAt?: string;
    /**
     * Set when Community answered that this connection was disconnected
     * (409 `connection_disconnected`): who and when, for the badge and its
     * note. Cleared by a new connection or a local Disconnect.
     */
    serverDisconnect?: CommunityServerDisconnect;
    secretId?: string;
    /**
     * Book-list sync health for this connection (community-project-sync),
     * shown in the Mailbox's Community sync row. ISO time of the last
     * successful sync; a new connection starts without one.
     */
    bookListSyncedAt?: string;
    /** Why the latest book-list sync failed. Cleared by the next success. */
    bookListSyncError?: string;
    /** ISO time of that failed attempt. Cleared with the error. */
    bookListSyncFailedAt?: string;
}

/** A disconnect Community reported, with its side; `at` and `by` are null for one from before 2026-11-22. */
export interface CommunityServerDisconnect {
    at: string | null;
    by: 'vault' | 'community' | 'system' | null;
    cause: 'disconnect' | 'new_connection';
}

/**
 * A pause or resume Community has not heard yet (its content-free notice
 * failed). A pause is told with the next resume, as `paused_at`; a resume is
 * sent again before the next outbound sync.
 */
export interface CommunitySharingNoticeOwed {
    action: 'pause' | 'resume';
    /** This vault's time of a pause whose own notice never arrived. */
    pausedAt?: string;
}

export interface CommunitySharePreviewState {
    status: 'not_generated' | 'ready' | 'stale' | 'blocked';
    generatedAt?: string;
    previewHash?: string;
    payloadHash?: string;
    reportPeriod?: CommunityShareReportPeriod;
    summary?: string;
}

export interface CommunitySharePublishHistoryEntry {
    id: string;
    action: 'preview_generated' | 'publish' | 'sync' | 'revoke' | 'delete' | 'disconnect' | 'pause' | 'resume';
    status: 'success' | 'failed' | 'blocked';
    at: string;
    message?: string;
    publishId?: string;
    versionId?: string;
    publicSlug?: string;
}

export interface CommunityShareSettings {
    /**
     * Original Community keys returned by an author-confirmed book match, per
     * Community profile (a reconnect with a new code keeps them).
     */
    recognizedBookKeys?: Array<{ profileId: string; bookId: string; key: string }>;
    schemaVersion: 1;
    enabled: boolean;
    tier: CommunityShareTier;
    audience: CommunityShareAudience;
    manualPublishEnabled: boolean;
    scheduledPublishEnabled: boolean;
    /**
     * True while the author has paused sharing. A hard freeze: no outbound
     * community traffic (report sync, daily aggregates, project shell sync,
     * APR uploads, session feed posts) leaves the vault. Distinct from
     * scheduledPublishEnabled=false, which alone still allowed those side
     * channels. Cleared on resume, begin sharing, connection activation, and
     * disconnect.
     */
    sharingPaused: boolean;
    /** When this vault paused sharing; kept only while paused. */
    sharingPausedAt?: string;
    /** The Pause or Resume notice Community has not heard yet. */
    sharingNoticeOwed?: CommunitySharingNoticeOwed;
    workingNowEnabled: boolean;
    fieldPolicy: CommunityShareFieldPolicy;
    redactionPolicy: Record<string, boolean>;
    connection: CommunityShareConnectionSettings;
    /**
     * This vault's own ID on Community: random, made with the first writing
     * days it sends, and kept through every disconnect and reconnect. It is
     * in the settings so that Sync gives it to the vault's other computers.
     * Community counts a vault's days once by it.
     */
    vaultId?: string;
    preview: CommunitySharePreviewState;
    publishHistory: CommunitySharePublishHistoryEntry[];
    lastError?: string;
    /**
     * What the website has confirmed receiving from the one-time daily-activity
     * season backfill. Scoped to the recipient: a backfill delivered to one
     * profile/connection says nothing about another, so activating a different
     * connection makes the backfill due again. Set only after a backfill sync
     * succeeds AND the live connection is still the one it was sent over;
     * never cleared by pause or disconnect. See isDailyBackfillDue in
     * communityShareClient.ts for when it is due.
     */
    dailyBackfill?: CommunityDailyBackfillRecord;
    /**
     * Desk Lamps choices for the connected profile (plan
     * docs/engineering/plans/desk-lamps-plan.md). Scoped like dailyBackfill:
     * a record made for another profile is ignored. See deskLampChoices.
     */
    deskLamps?: CommunityDeskLampsRecord;
    /**
     * Timeline sharing per Book Manager book, keyed by book id. Scoped like
     * deskLamps: a record made for another profile is ignored, so connecting a
     * different account never starts sending to it. Which details show and
     * whether the timeline is live belong to the website, not to this record.
     */
    timelineShares?: Record<string, CommunityTimelineShareRecord>;
    /**
     * Level 4, "Everything above, plus scene text you release": the gate for
     * scene text (contract 2026-11-22, "Scene text asked on Community, sent
     * from the vault"). Below it the plugin lists no request and sends no
     * text. Choosing it sends nothing: a scene leaves only when the author
     * presses Send on a request made on Community.
     */
    sceneTextLevel?: boolean;
    /**
     * The scene-sharing terms version the author agreed to in this vault when
     * choosing Level 4. Recorded on the website with the first Send when the
     * website has no agreement on record.
     */
    sceneTextTermsVersion?: string;
    /**
     * Books from Community being made into vault books, keyed by the website's
     * transfer id (communityShare/bookTransferWriter.ts). A record is written
     * before the first note and removed once its book is in Book Manager, so a
     * restart continues and never writes a note twice. Scoped like
     * timelineShares: a record made for another profile or connection is ignored.
     */
    bookTransfers?: Record<string, CommunityBookTransferRecord>;
}

/**
 * One Community book on its way into the vault (plugin data, never frontmatter).
 * It holds where the notes go and which were written: never the timeline or
 * any scene text.
 */
export interface CommunityBookTransferRecord {
    schemaVersion: 1;
    /** Website profile and connection the book was offered to. */
    profileId: string;
    connectionId: string;
    /** The new book's Book Manager id, made before the first note is written. */
    bookId: string;
    /** The folder this run creates. Every note is written inside it and nowhere else. */
    folder: string;
    title: string;
    /** The new book's act count. Absent on a record from before each book had its own. */
    actCount?: number;
    /** True once this run created the folder: an existing folder is never written into. */
    folderCreated: boolean;
    /** Each note written so far, scene id → vault path. A scene listed here is never written again. */
    notes: Record<string, string>;
    /**
     * The Writing Studio drafts the notes carry, scene and revision, as the
     * plan made them. Named back to Community when the notes are done; empty
     * for a book with no drafts (and for a record from before drafts, whose
     * book had none: Community refused such a plugin a book with drafts).
     */
    drafts: Array<{ sceneId: string; revision: number }>;
    /**
     * `writing` until every note is written and checked on disk; `written`
     * until Community answers; `cancelled` when Community cancelled it after
     * notes were written, kept until the author has been told.
     */
    phase: 'writing' | 'written' | 'cancelled';
    startedAt: string;
}

/** One book's timeline sharing state (plugin data, never frontmatter). */
export interface CommunityTimelineShareRecord {
    /** Website profile the author turned this on for. */
    profileId: string;
    /** Share timeline: updates go out with the book sync. */
    enabled: boolean;
    /** Fingerprint hash of the last timeline the website accepted. */
    lastSentHash?: string;
    lastSentAt?: string;
    /**
     * Community's revision of this timeline after the last send it took from
     * this vault. Travels with the vault, so a second computer sends it back
     * as `base_revision`: a computer whose vault had not caught up is held on
     * Community instead of replacing a newer timeline.
     */
    documentRevision?: number;
    /** Why the last send failed. Cleared by the next success. */
    lastError?: string;
    /** Old scene numbers whose reveal could not follow its scene in the last send. */
    droppedReveals?: number[];
    /** Scenes in the last send with no scene id, whose reveals cannot follow them. */
    scenesWithoutStableId?: number;
    /**
     * Which note sent each scene id last, id → note path, so a duplicated note
     * cannot take the id from the scene the website knows. Stays in plugin data.
     */
    sceneIdPaths?: Record<string, string>;
    /** When Keep timeline updated was turned off in this vault; kept while it is off. */
    updatesStoppedAt?: string;
    /**
     * The off or on notice Community has not heard yet. A stop is told with
     * the next resume, as `stopped_at`; a resume goes out before the next push.
     */
    updatesNoticeOwed?: { action: 'stop' | 'resume'; stoppedAt?: string };
}

/** Desk Lamps choices for one Community profile (plugin data, never frontmatter). */
export interface CommunityDeskLampsRecord {
    /** Website profile these choices were made for. */
    profileId: string;
    /** Desk Lamp profile ids ticked for the latest session; pre-ticks the next Begin Session panel. */
    audience: string[];
    /** The open writing session the author chose to share; absent means the lamp stays off. */
    activeSessionId?: string;
}

/** Record of a confirmed daily-activity season backfill (plugin data, never frontmatter). */
export interface CommunityDailyBackfillRecord {
    /** COMMUNITY_DAILY_BACKFILL_VERSION the backfill was sent under. */
    version: number;
    /** Website profile that received the backfill. */
    profileId: string;
    /** Connection the backfill was sent over. */
    connectionId: string;
    /** True when the backfilled days carried words_added/words_logged. */
    wordsIncluded: boolean;
}

export type InquiryProjectTarget = 'auto' | 'saga' | { bookId: string };

export interface RadialTimelineSettings {
    /** Generation baselines for story maps, keyed by Canvas path. */
    storyMapProvenance?: Record<string, StoryMapProvenance>;
    /** How scene cards choose a character portrait across the manuscript. */
    storyImageStrategy?: 'first' | 'second' | 'distinctive' | 'pov' | 'balanced';
    storyImageChoices?: Record<string, { character?: string; image?: string; placeImage?: string; canvasBackgroundShade?: 'original' | 'light' | 'medium' | 'strong' }>;
    /**
     * How story cards show images, in Timetable Panels and on a Canvas alike: the image combination, the text backing
     * over a place background, Fill or Fit, and the portrait shape. Read through timetable/storyCardImages, which
     * supplies the defaults and checks each value.
     */
    storyCardImages?: { combination?: string; backing?: string; fit?: string; portraitShape?: string };
    /** Where each image's crop centers, by image path, in every card view (0–1 across and down). */
    storyImageFocus?: Record<string, { x: number; y: number }>;
    /**
     * The subplot the Canvas card menu gave each idea card, including new
     * subplots that have no scenes yet (see timetable/canvasSubplotMemory).
     * Plugin data, never scene YAML or the Canvas file.
     */
    canvasSubplotMemory?: CanvasSubplotMemoryRecord | NewerSchemaRecord;
    books: BookProfile[];
    activeBookId?: string;
    timelineScope?: 'book' | 'saga';
    /**
     * Last tab the user had open in Settings. Restored on next Settings open
     * so users who live on (e.g.) the Publish tab don't have to re-navigate
     * from Core every time. Persists across reloads.
     */
    lastSettingsTab?: SettingsTabId;
    sourcePath: string;
    /** @deprecated Legacy toggle. Book title now comes from BookProfile. Kept for migration. */
    showSourcePathAsTitle?: boolean;
    validFolderPaths: string[];
    validProjectPaths?: string[];  // Autocomplete history for Social Project Path field
    /** Export destination for manuscript, outline, and cue-card exports. Defaults to `Radial Timeline/Export`. */
    manuscriptOutputFolder?: string;
    /**
     * Internal one-time flag: the author has been told that timeline exports
     * moved out of the old top-level `Radial Timeline Exports` folder into the
     * canonical system folder. Set after the first successful export in a vault
     * that still contains the old folder.
     */
    timelineExportRelocationNoticed?: boolean;
    inquirySources?: InquirySourcesSettings;
    /** A Book Manager profile ID pins one book. Unset follows the timeline. */
    inquiryProjectTarget?: InquiryProjectTarget;
    inquiryPromptConfig?: InquiryPromptConfig;
    /** Never in DEFAULT_SETTINGS: a vault without it has its set read from `inquiryPromptConfig`. */
    inquiryQuestionSets?: InquiryQuestionSetState;
    inquirySessionCache?: InquirySessionCacheRecord;
    inquiryTargetCache?: InquiryTargetCache;
    inquiryLastMode?: 'flow' | 'depth';
    inquiryCorpusThresholds?: InquiryCorpusThresholds;
    inquiryPromptZoneExpanded?: Record<InquiryZone, boolean>;
    inquiryActionNotesAutoPopulate?: boolean;
    briefingTheme?: BriefingThemePreference;
    inquiryOmnibusProgress?: OmnibusProgressState;
    inquiryTimingHistory?: InquiryTimingHistory;
    /** Each book's Act count, Act labels and Subplot ring colors. Read through utils/bookSetup. */
    bookSetups?: BookSetupsRecord | NewerSchemaRecord;
    /** Shared by every book until 9.6; kept for older versions and as the first book's start (utils/bookSetup). */
    actCount?: number;
    actLabelsRaw?: string;
    gossamerRunFilter?: GossamerRunFilterSettings;
    /** Last observed Gossamer request duration and manuscript size, shared across all signals. */
    gossamerLastRunTiming?: GossamerRunTiming;
    publishStageColors: {
        Zero: string;
        Author: string;
        House: string;
        Press: string;
    };
    /** Shared by every book until 9.6, as actCount was. */
    subplotColors: string[];
    /** The author's own color sets, beside the themes that ship (utils/colorThemes). */
    savedColorSets?: SavedColorSetsRecord | NewerSchemaRecord;
    /** Hero Patterns motif id used for Working-status scene fills; 'none' for a plain fill. */
    workingPatternId?: string;
    /** Motif ids for the other statuses, which have no pattern until the author picks one (renderer/utils/statusLook). */
    statusPatterns?: Partial<Record<'Todo' | 'Completed' | 'Due', string>>;
    /** The author's own status colors. A status without one keeps the shipped color, and a completed scene its stage's. */
    statusColors?: Partial<Record<'Todo' | 'Working' | 'Completed' | 'Due', string>>;
    /**
     * The author's custom patterns, offered for every status. Each entry is the
     * result of running pasted SVG markup through {@link validateSvgPattern}
     * and is stored as structured shape data — never as raw markup.
     */
    customWorkingPatterns?: Array<{
        id: string;
        name: string;
        tileW: number;
        tileH: number;
        fillOpacity: number;
        fillRule?: 'evenodd' | 'nonzero';
        shapes: Array<{ tag: 'path' | 'circle'; attrs: Record<string, string> }>;
    }>;
    currentMode?: string;
    logApiInteractions: boolean;
    /**
     * Schema stamp for the one-time AI content logging reset
     * (see migrations/contentLogging.ts). Absent on installs that predate it;
     * never seeded by DEFAULT_SETTINGS, so the reset runs exactly once.
     */
    contentLoggingResetVersion?: number;
    /**
     * Stamp for the one-time step that adds an empty Time zone line after When
     * in a saved scene template (migrations/sceneTimeZoneTemplate.ts). Never
     * seeded by DEFAULT_SETTINGS, so it runs once per install.
     */
    sceneTimeZoneTemplateVersion?: number;
    /**
     * @deprecated Legacy vault-global target dates. Migrated into per-book
     * `BookProfile.stageTargetDates` on load (see loadSettings) and cleared;
     * never read at runtime.
     */
    stageTargetDates?: StageTargetDates;
    showCompletionEstimate?: boolean;
    timelapseYearSimulation?: {
        enabled?: boolean;
        startDate?: string;
        finishDate?: string;
        totalScenes?: number;
    };
    completionEstimateWindowDays?: number;
    povPreviewExpanded?: boolean;
    aiSettings?: AiSettingsV1;
    aiProviderSnapshotCacheJson?: string;
    aiPricingCacheJson?: string;
    /** Last local-models.json downloaded from `main` (see aiClient.refreshLocalModels). */
    aiLocalModelsCacheJson?: string;
    /**
     * Last canonical onboarding prompt adopted from Supabase (the plugin's
     * bundled snapshot is the offline fallback). Adopted only when
     * schemaVersion matches the plugin's pinned ONBOARDING_SCHEMA_VERSION.
     */
    onboardingPromptCache?: {
        promptText: string;
        schemaVersion: number;
        updatedAt: string;
        fetchedAt: string;
    };
    enableAiSceneAnalysis: boolean;
    enableZeroDraftMode?: boolean;
    enableSceneTitleAutoExpand?: boolean;
    sceneOpenDestination?: 'beside' | 'current';
    /** Show the scene-note time margin notation ticks; header timing remains visible. */
    showSceneTimeCueBar?: boolean;
    /** What sits beside each paragraph tick: the prose's time key, the story clock, or both. Default both. */
    sceneTimeShows?: 'both' | 'time' | 'clock';
    showChapterMarkers?: boolean;
    showRecentMovesOverlay?: boolean;
    enableManuscriptRippleRename?: boolean;
    enableHoverDebugLogging?: boolean;
    showFullTripletAnalysis?: boolean;
    /** Initial passage choice in the Pulse run dialog. Text search is the default and backs up failed AI lookups. */
    pulsePassageDefault?: PassageChoice;
    sortByWhenDate?: boolean;
    /**
     * How subplot rings lay their scenes out against the all-scenes outer ring.
     * 'fill' spreads a subplot's scenes across the whole segment for
     * readability; 'sequence' draws each scene at the same angle as its
     * counterpart in the outer ring, so a subplot's scenes show where they
     * actually fall in the manuscript. Only meaningful in modes that render an
     * all-scenes outer ring to align against.
     */
    subplotAlignment?: SubplotAlignment;
    /**
     * Narrative mode's Heatmap: each scene wedge takes its Pulse grade colour
     * (A sage, B amber, C crimson, ungraded grey) instead of its status and
     * subplot colours. A view preference only; nothing is written to scenes.
     */
    pulseHeatmap?: boolean;
    chronologueDurationCapSelection?: string;
    /**
     * Which clock the Chronologue's rim labels read: the book's home clock, or
     * each scene's own (local) clock. Order is the real moment either way.
     * The switch shows once the book has a scene away from home. Absent means home.
     */
    chronologueClock?: 'home' | 'local';
    chronologueCalendarDefault?: ChronologueCalendarDefault;
    chronologueLastCalendarView?: ChronologueCalendarView;
    discontinuityThreshold?: string;
    shouldRestoreTimelineOnLoad?: boolean;
    /** Internal one-time migration flag for per-book beat system selection bootstrap. */
    beatSelectionMigrationComplete?: boolean;
    dominantSubplots?: Record<string, string>;
    /** Timetable `.base` files RT wrote, by book ID (or 'saga'), with the folders their filter names. Plugin data, not a setting. */
    timetableFiles?: Record<string, { path: string; folders: string[] }>;
    /**
     * Schema-stamped record of the move from the vault-wide narration default
     * (legacy `globalPovMode`) to each book's own (see migrateVaultNarrationDefault).
     * `inheritedBookIds` are the books whose narration came from the vault
     * value and that the writer has not set since. Plugin data, not a setting.
     */
    narrationDefaultsMigration?: NarrationDefaultsMigration | NewerSchemaRecord;
    /** Narrative mode: draw lanes for the four characters who hold POV most often. */
    showCharacterLanes?: boolean;
    readabilityScale?: ReadabilityScale;
    lastSeenReleaseNotesVersion?: string;
    // Synopsis generation settings (legacy names — now control Summary generation)
    synopsisTargetWords?: number; // Target word count for AI-generated summaries (default: 200)
    synopsisWeakThreshold?: number; // Word count below which a summary is considered "weak" (default: 75)

    // Summary & Synopsis generation settings
    alsoUpdateSynopsis?: boolean; // When running Summary refresh, also generate Synopsis (default: false)
    synopsisGenerationMaxWords?: number; // Max words for AI-generated Synopsis (default: 30)
    synopsisGenerationMaxLines?: number; // @deprecated Legacy line-based synopsis limiter

    // Internal AI update timestamps (per-scene, keyed by file path)
    aiUpdateTimestamps?: Record<string, { synopsisUpdated?: string; summaryUpdated?: string; pulseUpdated?: string }>
    /** The exact text of every stamp a Pulse run wrote or replaced, so the plugin knows its own (isPulseStamp). Nothing is taken out. */
    pulseStamps?: string[];
    cachedReleaseNotes?: EmbeddedReleaseNotesBundle | null;
    releaseNotesLastFetched?: string;
    enablePlanetaryTime?: boolean;
    planetarySectionExpanded?: boolean;
    planetaryProfiles?: PlanetaryProfile[];
    activePlanetaryProfileId?: string
    planetaryTimeLastDirection?: PlanetaryTimeConversionDirection;
    frontmatterMappings?: Record<string, string>;
    enableCustomMetadataMapping?: boolean;
    enableAdvancedYamlEditor?: boolean;
    sceneAdvancedPropertiesEnabled?: boolean;
    sceneYamlTemplates?: {
        base: string;
        advanced: string;
    };
    bookDesignerTemplates?: BookDesignerTemplate[];
    exportProfiles?: ExportProfile[];
    savedManuscriptSources?: SavedManuscriptSource[];
    lastUsedManuscriptSourceId?: string;
    lastExportDeliveryReceiptPath?: string;
    /** Recent receipt pointers only; full export records remain beside the files. */
    recentExportDeliveryReceiptPaths?: string[];
    bookPublishingPreferences?: BookPublishingPreferences[];
    lastUsedExportProfileId?: string;
    /** @deprecated Use backdropYamlTemplates instead. Kept for migration. */
    backdropYamlTemplate?: string;
    backdropYamlTemplates?: {
        base: string;
        advanced: string;
    };
    enableBackdropYamlEditor?: boolean;
    backdropHoverMetadataFields?: HoverMetadataField[];
    showBackdropRing?: boolean;
    chronologueBackdropMicroRings?: ChronologueBackdropMicroRing[];
    hoverMetadataFields?: HoverMetadataField[];

    /**
     * Persisted timeline-search scope options. Schema-stamped so a future shape
     * change is detectable rather than silently misread; anything malformed
     * falls back to defaults on load (see `readTimelineSearchSettings`).
     */
    timelineSearch?: PersistedTimelineSearchOptions;

    enableBeatYamlEditor?: boolean;
    // Per-system beat YAML + hover configs (keyed by system name or custom:<id>)
    beatSystemConfigs?: Record<string, BeatSystemConfig>;
    beatYamlTemplates?: {
        base: string;
    };
    savedBeatSystems?: SavedBeatSystem[];

    /** IDs of bonus (Website Exclusive) vaults the user has activated/installed. */
    installedBonusVaults?: string[];

    // Runtime Estimation Settings (Pro feature)
    runtimeRateProfiles?: RuntimeRateProfile[];
    defaultRuntimeProfileId?: string;
    runtimeContentType?: RuntimeContentType;
    runtimeDialogueWpm?: number;
    runtimeActionWpm?: number;
    runtimeNarrationWpm?: number;
    runtimeBeatSeconds?: number;
    runtimePauseSeconds?: number;
    runtimeLongPauseSeconds?: number;
    runtimeMomentSeconds?: number;
    runtimeSilenceSeconds?: number;

    // Local writing sessions and accountability stats
    writingSessions?: WritingSessionsSettings;

    /** The number of each computer's last save that is in this file (settings/settingsFileHistory.ts). */
    savedBy?: Record<string, number>;

    // LLM Timing Calibration (for progress bar animation)
    pulseTimingStats?: LlmTimingStats;

    /**
     * Version of the latest release note the user explicitly collapsed in the "What's New"
     * settings panel. When set and it matches the current featured release, the panel stays
     * closed on subsequent renders. Cleared automatically when a newer release ships.
     */
    dismissedLatestReleaseVersion?: string;

    /**
     * True once the author closes the welcome screen in this vault (plugin data
     * is per vault). A vault with no scenes then opens on the empty timeline;
     * the Welcome link there, or the Welcome screen command, shows it again.
     */
    welcomeScreenClosed?: boolean;

    // Export / Pandoc (Pro)
    pandocPath?: string;
    pandocFolder: string;  // Vault path for Pandoc templates and compile scripts (always populated via DEFAULT_SETTINGS merge)
    pandocLayouts?: PandocLayoutTemplate[];
    /**
     * Opt-in print binding gutter for PDF export. When true, exports inject
     * `\geometry{bindingoffset=0.25in}` via --include-in-header so the inner
     * margin compensates for paperback spine loss. Off by default because it
     * changes page geometry — screen PDFs and print PDFs are different outputs.
     */
    pdfBindingGutter?: boolean;
    /**
     * Pro: extra Pandoc `--metadata key=value` pairs, one `key: value` per line.
     * Serves authors migrating an existing Pandoc setup whose custom templates
     * read variables beyond title/author (fontsize, geometry, documentclass…).
     */
    customPandocMetadata?: string;
    /**
     * The author's contact details for the Word title page, one line each
     * (name, address, phone, email). Printed top left, as typed.
     */
    wordTitlePageContact?: string;
    /**
     * Pro: raw LaTeX injected into the PDF preamble via --include-in-header.
     * The escape hatch for migrated setups (custom macros, packages). Injected
     * after the generated preamble so user definitions win.
     */
    customLatexPreamble?: string;
    /** @deprecated Migrated to BookProfile.lastUsedPandocLayoutByPreset. Kept for one migration cycle. */
    lastUsedPandocLayoutByPreset?: Record<string, string>;

    /** @deprecated Migrated to pandocLayouts on load. Kept for one release cycle. */
    pandocTemplates?: {
        screenplay?: string;
        podcast?: string;
        novel?: string;
    };

    // Social / authorProgress settings
    authorProgress?: AuthorProgressSettings;

    // Community Share settings
    communityShare?: CommunityShareSettings;

    // Pro experience (visual/hero activation)

    // Refactor Alerts System
    dismissedAlerts?: string[];

    /** The notice that the Large text size is gone was shown, or an earlier settings copy says it isn't owed (settings/largeTextNotice.ts). */
    largeTextNoticeSettled?: boolean;

    // Snapshot of refactor-alert IDs that existed when the plugin was first
    // installed into this vault. Set once, on a brand-new install, so the
    // backlog of upgrade/migration notices never shows to a fresh user (they
    // have nothing to migrate). `undefined` for existing users — they keep
    // seeing alerts as normal. Future updates add IDs not in this baseline, so
    // genuine upgrade alerts still surface once this user becomes an upgrader.
    installAlertBaseline?: string[];

    // Bundled .tex template auto-hotfix history. Each entry records an
    // (layoutId, hotfixId) pair that ran during plugin load. The synthetic
    // The template and matter update refactor alert reads from this list — it appears
    // while any entry has `acknowledged: false` and clears when the user
    // dismisses the Core notification.
    templateHotfixHistory?: HotfixHistoryEntry[];
}

/**
 * Non-deprecated view of the legacy persisted fields on RadialTimelineSettings.
 * Old data.json files may still carry these; the migration / fallback code reads
 * them through this shape so the boundary access doesn't trip no-deprecated while
 * the deprecation tags stay on RadialTimelineSettings for everyone else.
 */
export interface LegacyPersistedSettings {
    /** Pre-book completion date, migrated into book targets. */
    targetCompletionDate?: string;
    /** The first Canvas card menu record (new subplots by Canvas, no cards), carried into canvasSubplotMemory and then removed. */
    canvasPendingSubplots?: unknown;
    showSourcePathAsTitle?: boolean;
    backdropYamlTemplate?: string;
    pandocTemplates?: {
        screenplay?: string;
        podcast?: string;
        novel?: string;
    };
    lastUsedPandocLayoutByPreset?: Record<string, string>;
    /** Legacy preset list, converted into exportProfiles once and then removed. */
    manuscriptExportTemplates?: ManuscriptExportTemplate[];
    /** Legacy last-used preset id, folded into lastUsedExportProfileId and then removed. */
    lastUsedManuscriptExportTemplateId?: string;
    /**
     * The vault-wide narration default from 7.x, copied onto every book
     * without its own by the narration defaults migration. It stays on disk
     * through 8.0 so a device still on 7.x keeps reading it, and so a book an
     * older device stripped can be given it again. TODO(8.1): delete it with
     * the repair branch of migrateVaultNarrationDefault.
     */
    globalPovMode?: unknown;
}

export interface HotfixHistoryEntry {
    layoutId: string;        // e.g. 'bundled-fiction-classic-manuscript'
    hotfixId: string;        // e.g. 'scene-opener-macro-v1', 'symmetric-margins-v1'
    appliedAt: number;       // Date.now() when the normalize* fn returned changed: true
    acknowledged: boolean;   // user dismissed the synthetic Core notification
}

export interface ChronologueBackdropMicroRing {
    title: string;
    range: string;
    color: string;
}

export interface PlanetaryProfile {
    id: string;
    label: string;
    hoursPerDay: number;
    daysPerWeek: number;
    daysPerYear: number;
    epochOffsetDays?: number;
    epochLabel?: string;
    monthNames?: string[];
    weekdayNames?: string[];
    customFormat?: string;
    /**
     * The world's time zones, each ahead of or behind its main clock (Tharsis Gate
     * 30 minutes behind). A scene names one as `Mars / Tharsis Gate`.
     */
    zones?: WorldZoneSetting[];
    /**
     * False for a world on its own, with no link to Earth: its scenes can't be
     * placed among Earth scenes. Missing means linked, through the epoch offset.
     */
    linkedToEarth?: boolean;
    /**
     * The two scenes that set the epoch offset ("18 Landing at Jezero happens 30 Earth
     * days after 4 Launch"). The offset is fixed when the link is made: a link scene
     * that moves later asks before the link follows it. Missing for a world set by number.
     */
    link?: WorldLinkSetting;
    /**
     * How the world is drawn on maps and beside its name (`desert` for Mars).
     * Missing means no look picked: the world is drawn plain.
     */
    looksLike?: PlanetLook;
    /** `WORLD_SCHEMA_VERSION`: stamped when zones, the Earth link or the look are saved, and once on load. */
    worldSchemaVersion?: number;
}

/** How far apart the two link scenes are. */
export type WorldLinkUnit = 'minutes' | 'hours' | 'days' | 'weeks';
/** The world's scene happens after, before, or at the same moment as the other scene. */
export type WorldLinkRelation = 'after' | 'before' | 'same';

/** One of the two scenes a link was made through, as it was when the link was made or last confirmed. */
export interface WorldLinkScene {
    path: string;
    /** The note's name then, for the line that says it is gone. */
    title: string;
    /** The When as written then. */
    when: string;
    /**
     * The real moment then (ms since 1970 UTC). For the scene on the linked world, its
     * moment with an epoch offset of 0: the When on the world's calendar alone.
     */
    moment: number;
    /** Set when this scene's When is on another world's calendar: the link leans on that world's link. */
    worldId?: string;
}

/** A world's link to Earth through two scenes (schema 1). */
export interface WorldLinkSetting {
    schema: 1;
    /** The scene on this world, with a When on this world's calendar. */
    world: WorldLinkScene;
    /** A scene placed in real time that isn't on this world: on Earth, or on a world already linked. */
    other: WorldLinkScene;
    amount: number;
    unit: WorldLinkUnit;
    relation: WorldLinkRelation;
}

/** A time zone on another world. `offsetMinutes` is ahead (+) or behind (−) the world's main clock. */
export interface WorldZoneSetting {
    name: string;
    offsetMinutes: number;
}

export interface EmbeddedReleaseNotesBundle {
    version: string;
    entries: EmbeddedReleaseNotesEntry[];
    // Properties used by ReleaseNotesService logic
    majorVersion?: string;
    major?: EmbeddedReleaseNotesEntry;
    latest?: EmbeddedReleaseNotesEntry;
    patches?: EmbeddedReleaseNotesEntry[];
}

export interface EmbeddedReleaseNotesEntry {
    version: string;
    title: string;
    sections: {
        type: 'feature' | 'improvement' | 'fix';
        items: string[];
    }[];
    publishedAt?: string;
    body?: string;
    url?: string;
}
