import { createSketchNote } from './createSketchNote';
import { highlightReaderSentence, openScenePopout, readerOffset, readerSentence, renderReaderText, sceneBodyStart } from './sceneCardReader';
import { mountReaderRail } from './readerRail';
import { applySketchPlacement } from './applySketchPlacement';
import { getInquiryCorpusTier } from '../inquiry/corpus/inquiryCorpusStripSlotRenderer';
import { registerTextSketchCapture, type DraggedSelection } from './TextSketchCapture';
import { registerNoteDropCapture } from './NoteDropCapture';
import { layoutMemory, rememberLayout, resolveLayout, showCanvas, type TimetableLayout } from './timetableLayout';
import { CanvasWorkspacePicker } from './CanvasWorkspacePicker';
import { bookStoryMaps, preferredStoryMap } from './storyMapPaths';
import { setAccessibleLabel, setTooltip } from '../utils/domTooltip';
import { readTimeReferences, referenceDateLabel, TIME_REFERENCES_KEY, type TimeReference } from '../chronologue/timeReferences/model';
import { manageTimeReferences, openTimeReference } from '../chronologue/timeReferences/editor';
import { currentReferenceSelection, hoverTimeReference, onReferenceSelection, pinTimeReference, selectsReference } from '../chronologue/timeReferences/selection';
/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Timetable: the Bases view
 * -------------------------
 * One row per note, in the wheel's manuscript order, with the wheel's color
 * language: the scene number sits in a cell painted with the scene's status
 * fill, and the Rings column shows subplot membership as a strip of squares in
 * ring order. The Base's own filters choose the rows and its toolbar sets the
 * columns, sort and grouping. Every value shown is the note's own frontmatter,
 * so the wheel, this table and Obsidian's built-in Table never disagree.
 */

import {
    BasesView,
    Component,
    FuzzySuggestModal,
    Keymap,
    Menu,
    MarkdownView,
    Notice,
    Platform,
    TFile,
    getFrontMatterInfo,
    normalizePath,
    parsePropertyId,
    parseYaml,
    setIcon,
    stringifyYaml,
    type App,
    type BasesAllOptions,
    type BasesEntry,
    type BasesEntryGroup,
    type BasesPropertyId,
    type BasesSortConfig,
    type QueryController,
    type WorkspaceLeaf,
} from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { adoptOutlineReference, currentOutlineReference, openOutlineReference, rememberOutlineReference, rememberedOutlineReference } from './outlineWorkspace';
import { applyMainWorkspace } from './mainWorkspace';
import type { TimelineItem } from '../types';
import { getFormattingLocale, t, tCount } from '../i18n';
import { getActiveBook, getBookIdForPath, getSagaBooks, getTimelineScope } from '../utils/books';
import { actLabelAcross, getConfiguredActCount, parseActLabels, resolveActLabel } from '../utils/acts';
import { bookSetup } from '../utils/bookSetup';
import { canonicalizeFrontmatterKey, getActiveFrontmatterMappings, normalizeFrontmatterKeys, readBeatPurpose } from '../utils/frontmatter';
import { homeClockForFolder, placeZoneNotes, readNoteTiming, type NoteTiming } from '../utils/sceneTiming';
import type { StoryZone } from '../utils/timeZones';
import { listAuthorQueries } from '../utils/authorQueryComments';
import { datesSpanEras, formatElapsedTime, formatStoryYear, parseLocalDateKey, parseWhenField } from '../utils/date';
import { formatCompactDuration, formatDueLabel, formatLongDate, formatSceneWhen, formatTableWhen, whenTextHasClock } from '../utils/whenFormat';
import { normalizeStatus } from '../utils/text';
import { isOverdueDateString } from '../utils/date';
import { safeTitle, splitNumberPrefix } from '../utils/noteTitle';
import { confirmWithErtModal } from '../modals/ErtConfirmModal';
import { convertFromEarth, formatElapsedTimePlanetary, getActivePlanetaryProfile } from '../utils/planetaryTime';
import { formatChronologueGap } from './chronologueGap';
import { formatRuntimeValue } from '../utils/runtimeEstimator';
import { latestGossamerScore } from '../utils/gossamer';
import { parseRange, isScoreInRange } from '../utils/rangeValidation';
import { getToggleableModes } from '../modes/ModeRegistry';
import { tooltip } from '../utils/tooltip';
import { dayClockWhen, zoneProblemMessage } from '../utils/sceneClockLabel';
import { mountSvgMarkup } from '../utils/svgDom';
import { renderDefs } from '../renderer/components/Defs';
import { SHIPPED_STATUS_LOOKS, readStatusTile, statusBase, statusLooks } from '../renderer/utils/statusLook';
import { createSceneTitleInk } from '../renderer/utils/sceneTitleInk';
import { computeCacheableValues } from '../renderer/utils/Precompute';
import type { PluginRendererFacade } from '../utils/sceneHelpers';
import { runPromotion } from '../services/PromoteToSceneEntry';
import {
    belongsInTimetable,
    buildRingLayout,
    ringColorCss,
    buildTableRow,
    compareChronologicalRows,
    compareManuscriptRows,
    displayName,
    distinctColorSlots,
    dueStatus,
    dueStepNeedsConfirm,
    elapsedSincePrevious,
    filterSignature,
    groupProgress,
    medianOf,
    narrowColoring,
    planConfiguredColoring,
    activeMatch,
    coloringMatches,
    type SavedColoring,
    readRuntimeSeconds,
    readSavedColoring,
    readWhen,
    runningTotals,
    storyTime,
    dayZones,
    sceneNumberFill,
    sceneVitals,
    steppedDue,
    toggledPicks,
    withActDividers,
    withChapterHeadings,
    withDayDividers,
    wordBar,
    type DueStatus,
    type RingLayout,
    type TimetableChapterLine,
    type TimetableLine,
    type TimetableRow,
} from './timetableModel';
import { bookChapterContext, resolveChapters, type ChapterResolution } from '../utils/timelineChapters';
import { compareManuscriptTitles } from '../utils/sceneHelpers';
import { openWritingStudio } from '../writingStudio/openWritingStudio';
import { authorKeyFor, countColumnFill, tableColumns, TIMETABLE_VIEW_TYPE, withRecommendedColumns } from './timetableFiles';
import { SketchDrawer, type SketchDrawerHost } from './SketchDrawer';
import { synopsisKey, updateSynopsis } from './panelSynopsis';
import { selectedPortrait } from './panelPortrait';
import { panelPlaceImage } from './panelPlaceImage';
import { imageSubjectName } from './storyImageMatching';
import { storyCharacterSelections } from './storyImageSelection';
import { addMenuChoices } from './menuChoices';
import { addStoryImageMenuItems, describePlaceImage, explicitCardImage, showStoryImageMenu } from './storyImageMenu';
import { storyImageChoice } from './storyImageStore';
import { resolveStoryPortrait } from './storyPortrait';
import { coverPosition, type PanelFocus } from './panelFocus';
import {
    addStoryCardImageMenu, adoptViewImageSettings, backingChoices, cardImages, combinationChoices, fitChoices, notifyStoryImagesChanged,
    saveStoryCardImages, saveStoryImageFocus, saveStoryImageStrategy, shapeChoices, STORY_IMAGES_CHANGED_EVENT, storyCardImages,
    storyImageFocus, storyImageStrategy, strategyChoices,
} from './storyCardImages';
import { PanelFocusModal } from './PanelFocusModal';
import { showBeatOrderNotice } from './beatOrderNotice';
import { modeAllowsSceneDrag, sortNoticeHelpKeys, timetableModeColumns, timetableModeState, timetableNarrativeOrder, timetableBeatDropIndex, type TimetableBeatOrder } from './timetablePlacement';
import { orderSketches, planSketchActDrop, planSketchDrop, sketchAnchor, type PlacementItem, type PlacementProblem, type SketchDropPlan, type SketchPlacement } from './sketchPlacement';
import { designerSession } from './designerSession';
import { DesignerPanel } from './DesignerPanel';
import { bookPlacementItems } from './canvasBookCards';
import { readSceneId } from '../utils/sceneIds';
import { findFrontmatterKey, readFrontmatterProperty } from '../utils/frontmatterKeys';
import { OuterRingDragController } from '../view/interactions/OuterRingDragController';
import { ChronologueDragController } from '../view/interactions/ChronologueDragController';
import { resolveSelectedBeatModelFromSettings } from '../utils/beatSystemState';
import { coloringDateLabel } from './coloringDates';
import { TimetableColoringModal } from './TimetableColoringModal';
import { CellPeek } from './cellPeek';
import { elementOf, movesOutOf } from '../utils/eventTargets';
import { beatNamePeekAction } from '../view/interactions/BeatNameKeyController';
import { isTypingInField } from '../utils/domFocus';
import { basesViewFilters, internalDraggedFiles } from '../utils/obsidianInternals';
import { openInReadingPane } from './readingPane';
import { outlineDocumentPaths, outlineReferenceType, planOutlineReferences } from './outlineDocuments';
import { planOutlineActInsertion, planOutlineInsertion } from './outlineInspiration';
import { vaultDragPaths } from './outlineDrop';
import { OutlineImportModal } from './OutlineImportModal';
import { SubplotCanvasModal } from './SubplotCanvasModal';
import { placeKeyPanel, renderLegendSurface, wireLegendTrigger, type LegendSection } from '../view/interactions/LegendPanel';
import {
    markTimetableRows,
    clearTimelineColoring,
    clearTimelineLens,
    currentNotePath,
    currentTimelineColoring,
    currentTimelineLens,
    currentTimelineMode,
    setTimelineColoring,
    setTimelineLens,
    trackTimetable,
    timetableInElement,
    type TimelineModeState,
} from './timetableRegistry';
import {
    addPublishStageMenuItems,
    addStatusMenuItems,
    applyStageToFrontmatter,
    applyStatusToFrontmatter,
    PUBLISH_STAGE_OPTIONS,
    showSceneContextMenu,
    STATUS_OPTIONS,
} from '../view/interactions/SceneContextMenu';
import { applySubplotMembershipChangeToMany } from '../services/SubplotMembership';
import { paintPalette, sharedOwnSubplotColors, subplotColorCss, subplotColorOn, subplotColorValue, type SubplotPalette } from '../renderer/utils/subplotColors';
import type { BookProfile, PlanetaryProfile } from '../types/settings';
import { showWriteFailedNotice } from './writeFailedNotice';

const SVG_NS = 'http://www.w3.org/2000/svg';
const RINGS_PER_LINE_DEFAULT = 5;
const RINGS_REFRESH_DELAY_MS = 300;
const OUTLINE_TEXT_ROW_ATTRIBUTE = 'data-outline-text-row';
const OUTLINE_TEXT_ROW = `[${OUTLINE_TEXT_ROW_ATTRIBUTE}]`;

/**
 * Column widths (px). The number column fits what its rows hold (the number,
 * the vitals or a sketch's controls, query counts) once the table is laid out;
 * this is its width until then.
 */
const NUMBER_COLUMN_WIDTH = 150;
const OTHER_COLUMN_WIDTH = 140;
const MIN_COLUMN_WIDTH = 48;
/** A fitted column is never wider than this; the note holds the rest. */
const MAX_FITTED_WIDTH = 300;
const DEFAULT_COLUMN_WIDTHS: Record<string, number> = { When: 220, Duration: 100, Chapter: 150, Synopsis: 360, Act: 56 };
const NAME_COLUMN_WIDTH = 220;
/** Long text keeps its width: fitted, it would only grow to the cap or shrink to ellipses. */
const LONG_TEXT_COLUMNS = new Set(['Synopsis', 'Summary', 'Pending Edits']);

/** Lucide icons for the template's columns (canonical keys). The author's own fields have none. */
const COLUMN_ICONS: Record<string, string> = {
    When: 'calendar-clock',
    Duration: 'hourglass',
    Character: 'users',
    Place: 'map-pin',
    Narration: 'eye',
    Due: 'calendar-check',
    Words: 'pilcrow',
    Runtime: 'timer',
    Iteration: 'repeat',
    Chapter: 'book-open',
    Synopsis: 'align-left',
};

function clampFittedWidth(width: number): number {
    return Math.min(MAX_FITTED_WIDTH, Math.max(MIN_COLUMN_WIDTH, Math.ceil(width)));
}

/** The width of an element's laid-out contents, clipped or not. 0 when nothing is laid out. */
function contentWidth(element: HTMLElement): number {
    const range = element.doc.createRange();
    range.selectNodeContents(element);
    return range.getBoundingClientRect().width;
}

/** Widen a scene or sketch number chip so prefixes longer than three characters fit. */
function sizeNumberChip(svg: SVGSVGElement | null, prefix: string | null): void {
    const width = 46 + Math.max(0, (prefix?.length ?? 0) - 3) * 8; // SAFE: an unnumbered row keeps the base three-character chip
    svg?.setAttribute('viewBox', `0 0 ${width} 22`);
    svg?.setAttribute('width', String(width));
    svg?.querySelector('rect')?.setAttribute('width', String(width - 2));
    svg?.querySelector('text')?.setAttribute('x', String((width + 10) / 2));
}

function horizontalPadding(element: HTMLElement): number {
    const style = element.win.getComputedStyle(element);
    return (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
}

/** Rows a bulk edit can change: scenes, sketches and notes the timeline can't see yet. */
const SELECTABLE_KINDS = new Set(['scene', 'sketch', 'unclassed']);

/** Width of the columns a Chronologue micro-mode adds (Gap, Running time). */
const MICRO_COLUMN_WIDTH = 120;

/** The icon for each timeline mode on the Timetable's mode button. */
const MODE_ICONS: Record<string, string> = { narrative: 'list-ordered', progress: 'gauge', chronologue: 'clock', gossamer: 'activity' };

/** Properties with a fixed set of values: clicking their cell offers a quick pick. */
const PICKABLE_PROPERTIES = new Set(['Status', 'Publish Stage', 'Act']);

/** A column resize in progress. */
interface ColumnResize {
    property: BasesPropertyId;
    startX: number;
    startWidth: number;
    width: number;
    tableWidth: number;
    col: HTMLElement;
    table: HTMLElement;
    header: HTMLElement;
}

interface TableItem {
    entry: BasesEntry;
    row: TimetableRow;
    frontmatter: Record<string, unknown> | undefined;
}

interface TableGroup {
    /** Stable identity for collapsing. */
    id: string;
    /** Header text, or null when the table isn't grouped. */
    label: string | null;
    /** The act every row shares, when the group is an act (so + New sketch can prefill it). */
    act?: number | null;
    items: TableItem[];
}

class OutlineDocumentPicker extends FuzzySuggestModal<TFile> {
    constructor(app: App, private readonly chosen: (file: TFile) => void) { super(app); }
    getItems(): TFile[] { return this.app.vault.getMarkdownFiles(); }
    getItemText(file: TFile): string { return file.path; }
    onChooseItem(file: TFile): void { this.chosen(file); }
}

/** A table column: one of the Base's properties, or a column a micro-mode adds. */
type Column =
    | { kind: 'property'; property: BasesPropertyId }
    | { kind: 'gap' }
    | { kind: 'running' };

/** What Chronologue order computes for the rows: story order and gaps (Shift). */
interface ChronologueContext {
    group: TableGroup;
    lines: TimetableLine[];
    gap: Map<string, number | null>;
    /** Why each row under Can't place in time can't be placed, by path. */
    unplaced: Map<string, string>;
    /** A row on another clock than its day heading's: the same moment on both clocks, and whether it is on another world. */
    dayClock: Map<string, { text: string; world: boolean }>;
    /** The planetary calendar, when Alt is on and a profile is active. */
    profile: PlanetaryProfile | null;
}

/** The mode the table is drawn in, and what that mode computed. */
interface ModeContext {
    state: TimelineModeState;
    chronologue: ChronologueContext | null;
    /** Narrative's runtime view: the running time through each row, in the table's order. */
    running: Map<string, number> | null;
}

/** What the cells of one draw share. */
interface CellContext {
    mode: ModeContext;
    /** The year every When shares (`1811`, `1184 BCE`), shown once in the header; null when they span years, so each cell shows its own. */
    whenYear: string | null;
    /** The Whens run from BCE into CE, so CE years name their era too. */
    whenSpansEras: boolean;
    /** The When cell shows the Duration while the Duration column is hidden. */
    durationInWhen: boolean;
    /** The median Words of each book's scenes, by book id ('' outside every book). */
    wordMedians: Map<string, number>;
    today: Date;
}

interface WheelRings {
    key: string;
    order: string[];
    /** The own colors of the books in this table, agreed across them (renderer/utils/subplotColors). */
    own: Map<string, string>;
}

/** View options shown in the Bases toolbar's view menu. */
export function timetableViewOptions(): BasesAllOptions[] {
    return [
        { type: 'toggle', key: 'ringsColumn', displayName: t('ui.timetable.optionRings'), default: true },
        { type: 'slider', key: 'ringsPerLine', displayName: t('ui.timetable.optionRingsPerLine'), default: RINGS_PER_LINE_DEFAULT, min: 3, max: 8, step: 1 },
        { type: 'toggle', key: 'openAllSketches', displayName: t('ui.timetable.optionOpenSketches'), default: false },
        { type: 'toggle', key: 'lens', displayName: t('ui.timetable.optionLens'), default: false },
    ];
}

/**
 * Open a note from the table without covering the table: reveal it where it
 * is already open, otherwise use an editor tab or an empty tab in the main
 * area, otherwise split a pane beside the Timetable. Cmd/Ctrl-click always
 * opens a new tab.
 */
async function openFromTimetable(app: App, file: TFile, evt: MouseEvent | undefined, fromEl: HTMLElement): Promise<void> {
    const tableLeaf = app.workspace.getLeavesOfType('bases').find(leaf => leaf.view.containerEl.contains(fromEl));
    if (!tableLeaf) {
        await app.workspace.openLinkText(file.path, '', 'tab');
        return;
    }
    await openInReadingPane(app, file, tableLeaf, { evt });
}

/** A menu title with the wheel menu's check mark for the current value. */
function checkedTitle(label: string, current: boolean): string {
    return current ? `${label}  ✓` : label;
}

function modeName(mode: string): string {
    return t(`timeline.modes.${mode}.name`);
}

function modeIcon(mode: string): string {
    const icon = MODE_ICONS[mode];
    return typeof icon === 'string' ? icon : 'list-ordered';
}

/** The When header's shared year: the bare number for a CE year, as always; `1184 BCE` for a BCE one. */
function headerYear(when: Date): string {
    return when.getFullYear() > 0 ? String(when.getFullYear()) : formatStoryYear(when);
}

function firstText(value: unknown): string {
    const first: unknown = Array.isArray(value) ? value[0] : value;
    return typeof first === 'string' ? first.trim() : (typeof first === 'number' ? String(first) : '');
}

export class TimetableView extends BasesView {
    type = TIMETABLE_VIEW_TYPE;
    readonly rootEl: HTMLElement;
    private basesHeaderControls: HTMLElement[] = [];
    /** The ✱ key's button, made once and moved into each redrawn corner. */
    private keyButton: HTMLButtonElement | null = null;
    /** How this draw paints scene numbers; mountPatternDefs sets it with the tiles. */
    private numberPaint = { looks: SHIPPED_STATUS_LOOKS, ink: createSceneTitleInk() };
    private readonly patternPrefix = `ert-timetable-${Math.random().toString(36).slice(2, 9)}-`;
    private readonly collapsed = new Set<string>();
    /** Chapters folded in the Narrative outline, by chapter index; kept while the view is open. */
    private readonly foldedChapters = new Set<number>();
    private readonly outlineCollapsed = new Set<string>();
    private outlineWorkspacePane: WorkspaceLeaf | null = null;
    private outlineWorkspaceDirection: 'vertical' | 'horizontal' = 'vertical';
    private outlineInsertionPath: string | null = null;
    private outlineInsertionAct: { act: number; bookId: string } | null = null;
    private outlineItems: TableItem[] = [];
    private draggedSelection: () => DraggedSelection | null = () => null;
    private rings: WheelRings | null = null;
    private ringsTimer: number | null = null;
    private ringsGeneration = 0;
    /** Sketch drawers, kept across redraws so an open editor keeps its text. */
    private readonly drawers = new Map<string, SketchDrawer>();
    private readonly openDrawers = new Set<string>();
    /** Drawers the author closed while "Open every sketch" is on. */
    private readonly closedDrawers = new Set<string>();
    /** A sketch just created or renamed here: open its drawer and put the cursor in its title or its text. */
    private focusPath: string | null = null;
    private focusField: 'title' | 'text' = 'text';
    /** Widths fitted to columns the author hasn't sized. Not saved; while the table is open they only grow, so a column doesn't twitch during an edit. */
    private readonly autoWidths = new Map<BasesPropertyId, number>();
    /** The number column's fitted width, kept across redraws. */
    private numberWidth: number | null = null;
    /** Shift-hover: the full text of a cut-off cell. */
    private peek: CellPeek | null = null;
    /** The row and column under the pointer, so the peek finds its cell again after a redraw. */
    private peekKey: { path: string; column: string } | null = null;
    /** The Synopsis or Pending Edits icon under the pointer, so Shift can switch the Synopsis to the Summary. */
    private peekControl: HTMLElement | null = null;
    /** A redraw that waited for the author to stop typing in a drawer. */
    private renderDeferred = false;
    private panelEditing: { path: string; original: unknown } | null = null;
    private panelEvents: Component | null = null;
    private expandedPanelCharacters = new Set<string>();
    private flippedScenePath: string | null = null;
    private readonly sceneReaderScroll = new Map<string, number>();
    private draggedScene: string | null = null;
    /** `refusedAt`: the scene row the beat is over where its order forbids a drop. */
    private draggedBeat: { path: string; order: TimetableBeatOrder | null; refusedAt?: string } | null = null;
    private draggedSketch: string | null = null;
    private sketchProblems = new Map<string, PlacementProblem>();
    private scenePlacementInProgress = false;
    private decorateGeneration = 0;
    private readonly rowEls = new Map<string, HTMLElement>();
    private readonly synopsisFromBody = new Map<string, HTMLElement>();
    private hoveredPath: string | null = null;
    private resizing: ColumnResize | null = null;
    private linkedRow: HTMLElement | null = null;
    private currentRow: HTMLElement | null = null;
    /** A mode the author pinned the table to; null follows the timeline. Not saved. */
    private modePin: string | null = null;
    /** The ring the timeline's subplot key spotlights, if any. */
    private ringSpotlight: string | null = null;
    /** The lens toggle was just pressed here (or a filter set), so this table takes the lens from any other. */
    private claimLens = false;
    /** This view's own filter (signature), or null when it has none. Not saved. */
    private viewFilter: string | null = null;
    /** The filter the author turned the lens off for; the automatic lens stays off until the filter changes. */
    private lensDismissedFor: string | null = null;
    /** The column this table is coloring the timeline by right now, if any. The choice is saved with the view. */
    private coloringProperty: BasesPropertyId | null = null;
    private claimColoring = false;
    /** While names are picked in the timeline's color key, the scenes that list them all; null otherwise. */
    private pickedPaths: Set<string> | null = null;
    /** Rows picked for a bulk edit, by path. Not saved. */
    private readonly selected = new Set<string>();
    private lastToggled: string | null = null;
    private readonly rowItems = new Map<string, TableItem>();
    private readonly expandedReferences = new Set<string>();
    private readonly groupHeaderEls = new Map<string, HTMLElement>();
    private readonly groupIdForAct = new Map<number, string>();
    private readonly actDividerEls = new Map<number, HTMLElement>();
    private readonly drawerHost: SketchDrawerHost = {
        promote: file => { void runPromotion(this.plugin, [file]); },
        openNote: (file, evt) => { void this.openOutlineFile(file, evt); },
        close: path => this.closeDrawer(path),
        rename: (file, title) => { void this.renameSketch(file, title); },
        editingEnded: () => {
            if (this.renderDeferred) this.render();
        },
    };

    constructor(controller: QueryController, containerEl: HTMLElement, private readonly plugin: RadialTimelinePlugin) {
        super(controller);
        this.rootEl = containerEl.createDiv({ cls: 'ert-timetable' });
    }

    onload(): void {
        this.register(trackTimetable(this));
        this.draggedSelection = registerTextSketchCapture(this, this.rootEl, this.plugin, OUTLINE_TEXT_ROW);
        registerNoteDropCapture(this, this.rootEl, this.plugin, () => {
            const ids = this.bookIdsInView();
            return ids.length === 1 ? ids[0] : ids.length === 0 && getTimelineScope(this.plugin.settings) === 'book' ? getActiveBook(this.plugin.settings)?.id : undefined;
        }, {
            // The Outline documents tray attaches notes itself, leaving them as they are.
            ownDropPoint: event => this.rootEl.ownerDocument.elementsFromPoint(event.clientX, event.clientY)
                .some(element => this.rootEl.contains(element) && !!element.closest('.ert-outline-documents__tray')),
        });
        this.register(onReferenceSelection(selection => {
            if (selection?.reveal && this.rowEls.has(selection.path) && !this.expandedReferences.has(selection.path)) {
                this.expandedReferences.add(selection.path); this.render();
            }
            this.markLinkedRow(selection?.path ?? null, null, false);
            this.rootEl.querySelectorAll<HTMLElement>('.ert-time-reference-row').forEach(row =>
                row.toggleClass('is-reference-selected', selectsReference(selection, row.dataset.sourcePath, row.dataset.referenceKey)));
        }));
        this.setUpKey();
        // One set of delegated handlers: rows are redrawn on every data update.
        this.registerDomEvent(this.rootEl, 'click', (evt: MouseEvent) => this.handleClick(evt));
        this.registerDomEvent(this.rootEl.win, STORY_IMAGES_CHANGED_EVENT, () => this.render());
        this.registerDomEvent(this.rootEl, 'keydown', (evt: KeyboardEvent) => {
            if (evt.key !== 'Enter' && evt.key !== ' ') return;
            const toggle = evt.targetNode?.instanceOf(Element) ? evt.targetNode.closest<HTMLElement>('.ert-timetable__group-toggle') : null;
            if (!toggle) return;
            evt.preventDefault();
            this.toggleGroup(toggle.dataset.groupId);
        });
        // Esc clears picked rows wherever focus is (after a bulk menu or a row click it sits on the page).
        // On the app's scope, so an open menu or dialog takes Esc first.
        const escape = this.plugin.app.scope.register([], 'Escape', (evt: KeyboardEvent) => this.clearSelectionOnEscape(evt));
        this.register(() => this.plugin.app.scope.unregister(escape));
        this.registerDomEvent(this.rootEl, 'contextmenu', (evt: MouseEvent) => this.handleContextMenu(evt));
        // Column resizing: the handle captures the pointer, so its moves bubble here.
        this.registerDomEvent(this.rootEl, 'pointerdown', (evt: PointerEvent) => this.startResize(evt));
        this.registerDomEvent(this.rootEl, 'pointermove', (evt: PointerEvent) => this.moveResize(evt));
        this.registerDomEvent(this.rootEl, 'pointerup', () => this.endResize());
        this.registerDomEvent(this.rootEl, 'pointercancel', () => this.endResize());
        // Double-click a resize handle to fit its column to what it holds.
        this.registerDomEvent(this.rootEl, 'dblclick', (evt: MouseEvent) => {
            const handle = evt.targetNode?.instanceOf(Element) ? evt.targetNode.closest<HTMLElement>('.ert-timetable__resize') : null;
            const property = handle?.dataset.property as BasesPropertyId | undefined;
            if (!property || !this.isFittable(property)) return;
            evt.preventDefault();
            this.fitColumns([property]);
        });
        // A renamed note keeps its open drawer, its pick and its expanded references.
        this.registerEvent(this.plugin.app.vault.on('rename', (file, oldPath) => this.followRename(file.path, oldPath)));
        // Sketch positions live in the placement sidecar, not in the notes Bases watches.
        this.register(this.plugin.sketchPlacements.subscribe(() => this.refresh()));
        // Shift-hover: read a cut-off cell in full.
        this.peek = new CellPeek(this.rootEl.doc);
        this.register(() => this.peek?.destroy());
        this.registerDomEvent(this.rootEl, 'mouseover', (evt: MouseEvent) => this.hoverPeek(evt.target, evt.shiftKey));
        this.registerDomEvent(this.rootEl, 'mouseleave', () => this.hoverPeek(null, false));
        this.registerDomEvent(this.rootEl.win, 'keydown', (evt: KeyboardEvent) => this.peekKeyEvent(evt, 'down'));
        this.registerDomEvent(this.rootEl.win, 'keyup', (evt: KeyboardEvent) => this.peekKeyEvent(evt, 'up'));
        this.registerDomEvent(this.rootEl.win, 'blur', () => this.peek?.shift(false));
        // Scrolling moves the cell out from under the panel.
        this.registerDomEvent(this.rootEl.doc, 'scroll', () => this.peek?.hide(), { capture: true });
        // Hovering a scene's row lights it up on the wheel.
        this.registerDomEvent(this.rootEl, 'mouseover', (evt: MouseEvent) => {
            if (evt.targetNode?.instanceOf(Element) && evt.targetNode.closest('.ert-time-reference-row')) {
                if (this.hoveredPath !== null) {
                    this.hoveredPath = null;
                    this.plugin.highlightSceneOnTimeline(null);
                    this.markLinkedRow(null, null, false);
                }
                const reference = this.referenceAt(evt.targetNode);
                hoverTimeReference(reference ? { path: reference.path, key: reference.key } : null);
                return;
            }
            const row = evt.targetNode?.instanceOf(Element) ? evt.targetNode.closest<HTMLElement>('.ert-timetable__row.is-scene, .ert-timetable__row.is-sketch') : null;
            const path = row?.dataset.path ?? null;
            hoverTimeReference(null);
            if (path === this.hoveredPath && (!row || this.linkedRow === row)) return;
            this.hoveredPath = path;
            const color = this.plugin.highlightSceneOnTimeline(path);
            markTimetableRows(path, color, false);
        });
        this.registerDomEvent(this.rootEl, 'focusin', evt => {
            const reference = this.referenceAt(evt.target);
            if (reference) hoverTimeReference({ path: reference.path, key: reference.key });
        });
        this.registerDomEvent(this.rootEl, 'focusout', evt => {
            if (this.referenceAt(evt.target)) hoverTimeReference(null);
        });
        this.registerDomEvent(this.rootEl, 'mouseleave', () => {
            hoverTimeReference(null);
            if (this.hoveredPath === null) return;
            this.hoveredPath = null;
            this.plugin.highlightSceneOnTimeline(null);
            markTimetableRows(null, null, false);
        });
    }

    // ── Shift-hover ─────────────────────────────────────────────────────

    /**
     * The pointer moved: over a row's Synopsis or Pending Edits icon, the peek
     * shows that text at once (with Shift, the Synopsis icon shows the
     * Summary); elsewhere it follows the cell under the pointer for Shift
     * (number and Rings cells have no text to read).
     */
    private hoverPeek(target: EventTarget | null, shift: boolean): void {
        const held = shift && !isTypingInField(this.rootEl.doc);
        const element = elementOf(target);
        const control = element?.closest<HTMLElement>('.ert-timetable__text-control[data-peek]') ?? null;
        this.peekControl = control;
        this.peek?.showText(control, control ? this.controlText(control, held) : '');
        const cell = element?.closest<HTMLElement>('tr.ert-timetable__row > td[data-column]') ?? null;
        const path = cell?.closest<HTMLElement>('tr')?.dataset.path;
        const column = cell?.dataset.column;
        this.peekKey = cell && path && column ? { path, column } : null;
        this.peek?.hover(cell, held);
    }

    /**
     * A control's text: Pending Edits; the Synopsis, or with Shift the Summary.
     * An empty Synopsis or Summary says so rather than showing nothing.
     */
    private controlText(control: HTMLElement, shift: boolean): string {
        const path = control.closest<HTMLElement>('tr')?.dataset.path;
        if (!path) return '';
        const item = this.rowItems.get(path);
        if (!item) return '';
        const vitals = sceneVitals(item.frontmatter, this.plugin.settings, new Date());
        if (control.dataset.peek === 'pending') return vitals.pending ?? ''; // SAFE: No pending edits means there is no peek text.
        if (shift) return vitals.summary ?? t('ui.timetable.summaryEmpty');
        return vitals.synopsis ?? t('ui.timetable.synopsisEmpty');
    }

    /** Shift alone opens the peek. Shift in a chord (Cmd-Shift-P), or while typing in a field, doesn't. */
    private peekKeyEvent(evt: KeyboardEvent, phase: 'down' | 'up'): void {
        const peek = this.peek;
        const action = beatNamePeekAction(evt, phase);
        if (!peek || action === 'none') return;
        const held = action === 'show';
        if (held && isTypingInField(this.rootEl.doc)) return;
        const control = this.peekControl;
        if (control?.isConnected) {
            peek.showText(control, this.controlText(control, held));
            return;
        }
        if (peek.hoveredCell()) peek.shift(held);
    }

    /** After a redraw, the peek follows its row and column to the new cell (Chronologue's Shift adds a column, for one). */
    private refindPeekCell(): void {
        const peek = this.peek;
        if (!peek) return;
        const key = this.peekKey;
        const cell = key ? this.rowEls.get(key.path)?.querySelector<HTMLElement>(`td[data-column="${CSS.escape(key.column)}"]`) ?? null : null;
        peek.hover(cell, peek.isHeld());
    }

    // ── Column widths ───────────────────────────────────────────────────

    /** Saved widths, under the same `columnSize` key Obsidian's own table uses. */
    private columnSizes(): Record<string, number> {
        const raw: unknown = this.config.get('columnSize');
        const sizes: Record<string, number> = {};
        if (!raw || typeof raw !== 'object') return sizes;
        for (const [key, value] of Object.entries(raw)) {
            if (typeof value === 'number' && Number.isFinite(value)) sizes[key] = value;
        }
        return sizes;
    }

    private defaultColumnWidth(property: BasesPropertyId): number {
        const { type, name } = parsePropertyId(property);
        if (type === 'file' && name === 'name') return NAME_COLUMN_WIDTH;
        if (type !== 'note') return OTHER_COLUMN_WIDTH;
        const width = DEFAULT_COLUMN_WIDTHS[canonicalizeFrontmatterKey(name, getActiveFrontmatterMappings(this.plugin.settings))];
        return typeof width === 'number' ? width : OTHER_COLUMN_WIDTH;
    }

    private startResize(evt: PointerEvent): void {
        const handle = evt.targetNode?.instanceOf(Element) ? evt.targetNode.closest<HTMLElement>('.ert-timetable__resize') : null;
        const property = handle?.dataset.property as BasesPropertyId | undefined;
        const table = handle?.closest<HTMLElement>('.ert-timetable__table');
        const col = property ? table?.querySelector<HTMLElement>(`col[data-property="${CSS.escape(property)}"]`) : null;
        const header = handle?.parentElement;
        if (!handle || !property || !table || !col || !header) return;
        evt.preventDefault();
        handle.setPointerCapture(evt.pointerId);
        const startWidth = header.getBoundingClientRect().width;
        this.resizing = { property, startX: evt.clientX, startWidth, width: startWidth, tableWidth: table.getBoundingClientRect().width, col, table, header };
    }

    private moveResize(evt: PointerEvent): void {
        const resize = this.resizing;
        if (!resize) return;
        resize.width = Math.max(MIN_COLUMN_WIDTH, Math.round(resize.startWidth + evt.clientX - resize.startX));
        resize.col.setCssProps({ '--ert-timetable-col-width': `${resize.width}px` });
        resize.table.setCssProps({ '--ert-timetable-width': `${Math.round(resize.tableWidth + resize.width - resize.startWidth)}px` });
        this.fitHeaderLabel(resize.header);
    }

    /** Save the new width in the .base file, as Obsidian's table does. */
    private endResize(): void {
        const resize = this.resizing;
        if (!resize) return;
        this.resizing = null;
        if (resize.width === Math.round(resize.startWidth)) return;
        this.config.set('columnSize', { ...this.columnSizes(), [resize.property]: resize.width });
    }

    // ── Fitting columns to their content ────────────────────────────────

    /** Columns that fit to their content: every column but long text. */
    private isFittable(property: BasesPropertyId): boolean {
        const { type, name } = parsePropertyId(property);
        if (type !== 'note') return true;
        return !LONG_TEXT_COLUMNS.has(canonicalizeFrontmatterKey(name, getActiveFrontmatterMappings(this.plugin.settings)));
    }

    /** The width a column's content needs: its header or its widest drawn cell, clamped. 0 while the table isn't laid out. */
    private measureColumn(table: HTMLElement, property: BasesPropertyId): number {
        const header = table.querySelector<HTMLElement>(`th[data-property="${CSS.escape(property)}"]`);
        const inner = header?.querySelector<HTMLElement>('.ert-timetable__prop-head-inner');
        if (!header?.dataset.col || !inner || header.clientWidth === 0) return 0;
        let widest = contentWidth(inner) + horizontalPadding(header);
        const cells = table.querySelectorAll<HTMLElement>(`td[data-col="${CSS.escape(header.dataset.col)}"]`);
        const padding = cells.length > 0 ? horizontalPadding(cells[0]) : 0;
        cells.forEach(cell => { widest = Math.max(widest, contentWidth(cell) + padding); });
        return clampFittedWidth(widest + 1);
    }

    /** The number column's width: its corner controls or its widest row. 0 while the table isn't laid out. */
    private measureNumberColumn(table: HTMLElement): number {
        const head = table.querySelector<HTMLElement>('.ert-timetable__num-head');
        const corner = head?.querySelector<HTMLElement>('.ert-timetable__corner');
        if (!head || !corner || head.clientWidth === 0) return 0;
        let widest = contentWidth(corner) + horizontalPadding(head);
        const cells = table.querySelectorAll<HTMLElement>('td.ert-timetable__num');
        const padding = cells.length > 0 ? horizontalPadding(cells[0]) : 0;
        cells.forEach(cell => {
            const inner = cell.querySelector<HTMLElement>('.ert-timetable__num-inner');
            if (inner) widest = Math.max(widest, contentWidth(inner) + padding);
        });
        return Math.ceil(widest + 1);
    }

    /**
     * Once the table is laid out: fit the number column to what its rows hold,
     * and each column the author hasn't sized to its content (long text keeps
     * its width). Neither is saved, and while the table is open neither
     * shrinks, so nothing twitches during an edit. A hidden table is left as is.
     */
    private fitAfterRender(table: HTMLElement, sizes: Record<string, number>): void {
        if (table.clientWidth === 0) return;
        this.showHeaderLabels(table);
        const numberCol = table.querySelector<HTMLElement>('col[data-role="number"]');
        const numberWidth = this.measureNumberColumn(table);
        if (numberCol && numberWidth > 0) {
            this.numberWidth = this.numberWidth === null ? numberWidth : Math.max(this.numberWidth, numberWidth);
            numberCol.setCssProps({ '--ert-timetable-col-width': `${this.numberWidth}px` });
        }
        table.querySelectorAll<HTMLElement>('col[data-property]').forEach(col => {
            const property = col.dataset.property as BasesPropertyId;
            if (sizes[property] !== undefined || !this.isFittable(property)) return;
            const width = this.measureColumn(table, property);
            if (width === 0) return;
            const fitted = Math.max(width, this.autoWidths.get(property) ?? width);
            this.autoWidths.set(property, fitted);
            col.setCssProps({ '--ert-timetable-col-width': `${fitted}px` });
        });
        this.updateTableWidth(table);
        this.fitHeaderLabels(table);
    }

    /** The header menu's Fit items and a handle's double-click: fit these columns now and save their widths, as a drag would. */
    private fitColumns(properties: BasesPropertyId[]): void {
        const table = this.rootEl.querySelector<HTMLElement>('.ert-timetable__table');
        if (!table) return;
        this.showHeaderLabels(table);
        const sizes = this.columnSizes();
        let changed = false;
        for (const property of properties) {
            const width = this.measureColumn(table, property);
            if (width === 0 || sizes[property] === width) continue;
            sizes[property] = width;
            changed = true;
        }
        if (!changed) {
            this.fitHeaderLabels(table);
            return;
        }
        this.config.set('columnSize', sizes);
        this.render();
    }

    /** The table is as wide as its columns. */
    private updateTableWidth(table: HTMLElement): void {
        let width = 0;
        table.querySelectorAll<HTMLElement>('col').forEach(col => {
            width += parseFloat(col.style.getPropertyValue('--ert-timetable-col-width')) || 0;
        });
        table.setCssProps({ '--ert-timetable-width': `${Math.round(width)}px` });
    }

    /** Measuring needs every header label showing. */
    private showHeaderLabels(table: HTMLElement): void {
        table.querySelectorAll<HTMLElement>('.ert-timetable__prop-head.is-icon-only').forEach(header => header.removeClass('is-icon-only'));
    }

    private fitHeaderLabels(table: HTMLElement): void {
        table.querySelectorAll<HTMLElement>('.ert-timetable__prop-head[data-property]').forEach(header => this.fitHeaderLabel(header));
    }

    /** A header narrower than its label shows only its icon, with the column's name on hover. */
    private fitHeaderLabel(header: HTMLElement): void {
        const label = header.querySelector<HTMLElement>('.ert-timetable__prop-label');
        const icon = header.querySelector<HTMLElement>('.ert-timetable__prop-icon');
        if (!label || !icon) return;
        header.removeClass('is-icon-only');
        const iconOnly = label.scrollWidth > label.clientWidth + 1;
        header.toggleClass('is-icon-only', iconOnly);
        // On the icon: the header's own text still holds the hidden label, which would make the tooltip look redundant.
        setTooltip(icon, iconOnly ? label.getText() : '', { placement: 'bottom' });
    }

    // ── Resetting the columns ───────────────────────────────────────────

    /** The `.base` file this table shows, when it has a tab of its own (not an embed). */
    private tableFile(): TFile | null {
        const file = (this.tableLeaf()?.getViewState().state as { file?: unknown } | undefined)?.file;
        return typeof file === 'string' ? this.plugin.app.vault.getFileByPath(file) : null;
    }

    /** For the command: whether this table can be reset (it has a file of its own). */
    canResetColumns(): boolean {
        return this.tableFile() !== null;
    }

    resetColumns(): void {
        void this.confirmResetColumns();
    }

    /**
     * Give this view the columns a new Timetable would get from this table's
     * scenes now, after a confirm. Its saved widths go too. The file's other
     * views, its filters, sorts and grouping stay as they are.
     *
     * The whole-file YAML round-trip matches Obsidian's own Bases saves, which
     * re-serialize the file on every edit (checked in 1.15.0). The open file
     * view reloads on modify, so a later resize saves the reset columns.
     */
    private async confirmResetColumns(): Promise<void> {
        const file = this.tableFile();
        if (!file) return;
        const { app, settings } = this.plugin;
        const viewName = this.config.name;
        const confirmed = await confirmWithErtModal(app, {
            title: t('ui.timetable.resetColumnsTitle'),
            message: t('ui.timetable.resetColumnsMessage', { view: viewName }),
            confirmText: t('ui.timetable.resetColumnsButton'),
            cancelText: t('common.cancel'),
            badge: { text: t('ui.timetable.viewName'), icon: 'table-2' },
        });
        if (!confirmed) return;
        const frontmatters = this.tableEntries().map(entry => app.metadataCache.getFileCache(entry.file)?.frontmatter);
        const order = tableColumns(settings, countColumnFill(frontmatters, settings)).timetable;
        let found = false;
        try {
            await app.vault.process(file, content => {
                const parsed: unknown = parseYaml(content);
                const next = parsed && typeof parsed === 'object' ? withRecommendedColumns(parsed as Record<string, unknown>, viewName, order) : null;
                found = next !== null;
                return next ? stringifyYaml(next) : content;
            });
        } catch (error) {
            console.error('[Timetable] Could not reset the columns:', error);
            showWriteFailedNotice(error);
            return;
        }
        if (!found) {
            new Notice(t('ui.timetable.resetColumnsMissing', { view: viewName, file: file.basename }), 8000);
            return;
        }
        this.autoWidths.clear();
    }

    /**
     * Another view points at this scene: light up its row. With `reveal` (Shift on the timeline, a click on a Canvas
     * card) bring it into view too; a plain hover never scrolls.
     */
    markLinkedRow(path: string | null, color: string | null, reveal = true): void {
        if (this.linkedRow) {
            this.linkedRow.removeClass('is-linked');
            this.linkedRow.setCssProps({ '--ert-timetable-link-color': '' });
        }
        this.linkedRow = path ? this.rowEls.get(path) ?? null : null;
        if (!this.linkedRow) return;
        this.linkedRow.addClass('is-linked');
        if (color) this.linkedRow.setCssProps({ '--ert-timetable-link-color': color });
        if (reveal) this.revealRow(this.linkedRow);
    }

    /** A note was opened in an editor: mark its row (and bring it into view). */
    markCurrentNote(path: string | null): void {
        this.setCurrentRow(path);
        this.revealRow(this.currentRow);
    }

    /** Bring a row (or panel) into view, centred when it was out of sight (as after a wheel click); a visible row stays put. */
    private revealRow(row: HTMLElement | null): void {
        const scroller = row?.closest<HTMLElement>('.bases-view');
        if (!row || !scroller) {
            row?.scrollIntoView({ block: 'nearest' });
            return;
        }
        const box = row.getBoundingClientRect();
        const view = scroller.getBoundingClientRect();
        const header = (row.closest('table')?.querySelector('thead')?.getBoundingClientRect().height ?? 0) // SAFE: no sticky header = no top offset
            + (this.rootEl.querySelector<HTMLElement>('.ert-timetable-panels__toolbar')?.getBoundingClientRect().height ?? 0); // SAFE: no panel toolbar = no top offset
        if (box.top >= view.top + header && box.bottom <= view.bottom) return;
        row.scrollIntoView({ block: 'center' });
    }

    private setCurrentRow(path: string | null): void {
        this.currentRow?.removeClass('is-current');
        this.currentRow = path ? this.rowEls.get(path) ?? null : null;
        this.currentRow?.addClass('is-current');
    }

    /** The subplot key spotlights a ring: dim the rows outside it, as the wheel does. */
    markRing(subplot: string | null): void {
        this.ringSpotlight = subplot;
        for (const [path, element] of this.rowEls) {
            const item = this.rowItems.get(path);
            element.toggleClass('is-out-of-ring', subplot !== null && item !== undefined && !item.row.subplots.includes(subplot));
        }
    }

    /** An act label (a book label in saga scope) was clicked on the timeline: show that part of the table. */
    revealSegment(index: number): void {
        const saga = [...this.groupHeaderEls.keys()].some(id => id.startsWith('book:'));
        let groupId: string | undefined;
        if (saga) {
            const book = getSagaBooks(this.plugin.settings)[index];
            groupId = book ? `book:${book.id}` : undefined;
        } else {
            groupId = this.groupIdForAct.get(index + 1);
            if (!groupId) {
                this.actDividerEls.get(index + 1)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
                return;
            }
        }
        if (!groupId) return;
        if (this.collapsed.delete(groupId)) this.render();
        this.groupHeaderEls.get(groupId)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }

    // ── Following the timeline's mode ───────────────────────────────────

    /** The mode the table is drawn in: the timeline's, unless the author pinned another. */
    private modeState(): TimelineModeState {
        return timetableModeState(this.modePin, currentTimelineMode(), this.plugin.settings.currentMode);
    }

    private modeTooltip(state: TimelineModeState): string {
        const micro = [
            state.shift ? t('ui.timetable.microShift') : '',
            state.alt ? t('ui.timetable.microAlt') : '',
            state.runtime ? t('ui.timetable.microRuntime') : '',
        ].filter(part => part.length > 0);
        const label = [modeName(state.mode), ...micro].join(' · ');
        return this.modePin === null ? t('ui.timetable.modeFollowing', { mode: label }) : t('ui.timetable.modePinned', { mode: label });
    }

    /** Follow the timeline (the default), or pin the table to one mode. */
    private showModeMenu(anchor: HTMLElement): void {
        const menu = new Menu();
        const timeline = currentTimelineMode()?.mode ?? this.plugin.settings.currentMode ?? 'narrative'; // SAFE: New books open in narrative mode before a timeline has been shown.
        menu.addItem(item => item
            .setTitle(checkedTitle(t('ui.timetable.modeFollowItem', { mode: modeName(timeline) }), this.modePin === null))
            .setIcon('link')
            .onClick(() => {
                this.modePin = null;
                this.render();
            }));
        menu.addSeparator();
        for (const mode of getToggleableModes()) {
            menu.addItem(item => item
                .setTitle(checkedTitle(modeName(mode.id), this.modePin === mode.id))
                .setIcon(modeIcon(mode.id))
                .onClick(() => {
                    this.modePin = mode.id;
                    this.render();
                }));
        }
        const rect = anchor.getBoundingClientRect();
        menu.showAtPosition({ x: rect.left, y: rect.bottom }, anchor.ownerDocument);
    }

    /**
     * Chronologue order: the rows in story order (beats left out, as on the
     * wheel), with a divider for each new day and the gap since the previous
     * dated row (Shift). A sort the author set in the Bases toolbar still wins.
     */
    private chronologueContext(groups: TableGroup[], state: TimelineModeState): ChronologueContext {
        const { settings } = this.plugin;
        const authorSorted = this.config.getSort().length > 0;
        const keyed = groups
            .flatMap(group => group.items)
            .filter(item => item.row.kind !== 'beat')
            .map(item => ({ item, row: item.row, ...storyTime(this.noteTiming(item)) }));
        if (!authorSorted) keyed.sort(compareChronologicalRows);
        const gaps = elapsedSincePrevious(keyed.map(entry => entry.moment));
        const lines: TimetableLine[] = authorSorted ? keyed.map(entry => ({ type: 'row' as const, row: entry.row })) : withDayDividers(keyed);
        const profile = state.alt ? getActivePlanetaryProfile(settings) : null;
        // Alt shows every When on one planetary calendar, so no row needs a second clock.
        const zones = profile ? new Map<string, StoryZone>() : dayZones(lines);
        const dayClock = new Map<string, { text: string; world: boolean }>();
        for (const entry of keyed) {
            const zone = zones.get(entry.row.path);
            if (!zone || !entry.clock) continue;
            const raw = readFrontmatterProperty(entry.item.frontmatter, authorKeyFor('When', settings));
            const hasClock = entry.clock.worldWhen ? entry.clock.worldWhen.hasTime : whenTextHasClock(typeof raw === 'string' ? raw : '');
            const text = dayClockWhen(entry.clock, hasClock, zone, settings.planetaryProfiles);
            if (text) dayClock.set(entry.row.path, { text, world: !!entry.clock.world });
        }
        return {
            group: { id: 'chronologue', label: null, items: keyed.map(entry => entry.item) },
            lines,
            gap: new Map(keyed.map((entry, index) => [entry.row.path, gaps[index]])),
            unplaced: new Map(keyed.flatMap(entry => entry.problem ? [[entry.row.path, zoneProblemMessage(entry.problem)] as const] : [])),
            dayClock,
            profile,
        };
    }

    /**
     * Narrative's runtime view: the running time through each scene row in
     * manuscript order — the same totals the wheel shows — however the table is
     * grouped or sorted.
     */
    private narrativeRunning(groups: TableGroup[]): Map<string, number> {
        const { settings } = this.plugin;
        const items = groups.flatMap(group => group.items).sort((a, b) => compareManuscriptRows(a.row, b.row));
        const totals = runningTotals(items.map(item => item.row.kind === 'scene' ? readRuntimeSeconds(item.frontmatter, settings) : null));
        return new Map(items.map((item, index) => [item.row.path, totals[index]]));
    }

    /**
     * A row's When read the way the timeline reads it (utils/sceneTiming): on its
     * Time zone, its Place notes or its book's Home time zone, or on another world's calendar.
     */
    private noteTiming(item: TableItem): NoteTiming {
        const { app } = this;
        const { settings } = this.plugin;
        const metadata = item.frontmatter ? normalizeFrontmatterKeys(item.frontmatter, getActiveFrontmatterMappings(settings)) : {};
        const book = settings.books.find(profile => profile.id === getBookIdForPath(settings.books, item.row.path));
        const home = homeClockForFolder(settings, book?.sourceFolder ?? ''); // SAFE: a note in no book reads on the floating clock, as the wheel's own folder does
        return readNoteTiming(metadata, placeZoneNotes(app, settings, item.entry.file, metadata), home);
    }

    /** A day's heading. On the planetary calendar it reads its first row's real moment, so the two agree. */
    private dayHeading(line: Extract<TimetableLine, { type: 'day' }>, profile: PlanetaryProfile | null): string {
        return line.day ? this.formatWhen(line.day, false, profile, line.moment) : t('ui.timetable.noWhen');
    }

    /**
     * A When in the table: the shared When format, or the planetary calendar when Alt is on.
     * The calendar reads the real moment, as Scene details and the wheel do, never the wall clock.
     */
    private formatWhen(when: Date, hasClock: boolean, profile: PlanetaryProfile | null, moment: number | undefined): string {
        const planetary = profile && moment !== undefined ? convertFromEarth(new Date(moment), profile) : null;
        return planetary ? planetary.formatted : formatSceneWhen(when, hasClock);
    }

    // ── Lens ────────────────────────────────────────────────────────────

    /**
     * The lens is on when its toggle is, and on its own while this view has a
     * filter of its own: a filtered table is a question asked of the wheel.
     * Turning it off holds for that filter; a new or changed filter lights it
     * again, and removing the filter leaves the toggle as it was.
     */
    private lensWanted(): boolean {
        return this.config.get('lens') === true || (this.viewFilter !== null && this.viewFilter !== this.lensDismissedFor);
    }

    /** Notice the view's own filter changing. A new filter takes the lens from any other table. */
    private trackViewFilter(): void {
        const filter = filterSignature(basesViewFilters(this.config));
        if (filter === this.viewFilter) return;
        this.viewFilter = filter;
        if (filter === null) this.lensDismissedFor = null;
        else this.claimLens = true;
    }

    /** With its lens on, this table's rows light up on the timeline. */
    private syncLens(): void {
        this.trackViewFilter();
        if (!this.lensWanted()) {
            clearTimelineLens(this);
            return;
        }
        const active = currentTimelineLens();
        // Another table's lens stays until this one's toggle is pressed.
        if (active && active.owner !== this && !this.claimLens) return;
        this.claimLens = false;
        const { app, settings } = this.plugin;
        const bookFolders = settings.books.map(book => book.sourceFolder);
        const paths = new Set(this.tableEntries()
            .filter(entry => entry.file.extension === 'md')
            .filter(entry => belongsInTimetable(buildTableRow(entry.file.path, entry.file.basename, app.metadataCache.getFileCache(entry.file)?.frontmatter, settings), bookFolders))
            .map(entry => entry.file.path));
        setTimelineLens({ owner: this, paths, label: this.config.name, turnOff: () => this.turnLensOff() });
    }

    private toggleLens(): void {
        if (currentTimelineLens()?.owner === this) {
            this.turnLensOff();
            return;
        }
        this.claimLens = true;
        // A filtered view's lens follows its filter; an unfiltered one keeps the choice in the toggle.
        if (this.viewFilter !== null) this.lensDismissedFor = null;
        else this.config.set('lens', true);
        this.render();
    }

    /** The lens button or the timeline's pill: off, and off for the current filter too. */
    private turnLensOff(): void {
        this.config.set('lens', false);
        if (this.viewFilter !== null) this.lensDismissedFor = this.viewFilter;
        clearTimelineLens(this);
        this.render();
    }

    /**
     * Right-click a scene's row for the same menu as right-clicking it on the
     * wheel. Other rows get Obsidian's own file menu, which includes Promote
     * for notes that can become scenes.
     */
    /** Esc clears the picked rows while this table's pane is active and no text field has focus. False means handled. */
    private clearSelectionOnEscape(evt: KeyboardEvent): boolean {
        if (this.selected.size === 0) return true;
        if (!this.rootEl.closest('.workspace-leaf')?.hasClass('mod-active')) return true;
        if (evt.targetNode?.instanceOf(Element) && evt.targetNode.closest('input[type="text"], textarea, select, .cm-editor')) return true;
        this.selected.clear();
        this.render();
        return false;
    }

    /** The workspace tab this table shows in. */
    private tableLeaf(): WorkspaceLeaf | null {
        return this.plugin.app.workspace.getLeavesOfType('bases').find(leaf => leaf.view.containerEl.contains(this.rootEl)) ?? null;
    }

    private handleContextMenu(evt: MouseEvent): void {
        const header = evt.targetNode?.instanceOf(Element) ? evt.targetNode.closest<HTMLElement>('.ert-timetable__prop-head[data-property]') : null;
        if (header?.dataset.property) {
            evt.preventDefault();
            this.showColumnMenu(evt, header.dataset.property as BasesPropertyId);
            return;
        }
        const row = evt.targetNode?.instanceOf(Element) ? evt.targetNode.closest<HTMLElement>('.ert-timetable__row') : null;
        const file = row?.dataset.path ? this.plugin.app.vault.getFileByPath(row.dataset.path) : null;
        if (!row || !file) return;
        evt.preventDefault();
        if (!row.hasClass('is-scene')) {
            const menu = new Menu();
            this.plugin.app.workspace.trigger('file-menu', menu, file, TIMETABLE_VIEW_TYPE);
            menu.showAtMouseEvent(evt);
            return;
        }
        const rings = this.subplotNames();
        const frontmatter: Record<string, unknown> | undefined = this.plugin.app.metadataCache.getFileCache(file)?.frontmatter;
        const subplots = buildTableRow(file.path, file.basename, frontmatter, this.plugin.settings).subplots;
        const primary = subplots[0];
        const color = primary !== undefined && this.rings ? buildRingLayout(this.rings.order, this.rings.own, this.palette(), []).colors.get(primary) : undefined;
        showSceneContextMenu({ plugin: this.plugin, openNote: created => openFromTimetable(this.plugin.app, created, undefined, this.rootEl) }, {
            file,
            itemType: 'Scene',
            ringSubplot: null,
            knownSubplots: rings,
            primarySubplot: primary,
            subplotColor: color ? subplotColorValue(color, this.palette()) : undefined,
        }, evt);
    }

    private tableEntries(): BasesEntry[] {
        return this.data?.data ?? []; // SAFE: Bases can deliver its initial query after the view opens.
    }

    private subplotNames(): string[] {
        if (!this.rings) return [];
        return this.rings.order.filter(name => name !== 'Backdrop' && name !== 'MicroBackdrop');
    }

    private referenceAt(target: EventTarget | null): TimeReference | undefined {
        const row = elementOf(target)?.closest<HTMLElement>('.ert-time-reference-row[data-reference-key]') ?? null;
        if (!row?.dataset.sourcePath) return undefined;
        const item = this.rowItems.get(row.dataset.sourcePath);
        return item ? readTimeReferences(item.frontmatter?.[TIME_REFERENCES_KEY], item.row.path).references.find(ref => ref.key === row?.dataset.referenceKey) : undefined;
    }

    private handleClick(evt: MouseEvent): void {
        const node = evt.targetNode;
        const target = node?.instanceOf(Element) ? node : null;
        if (!target) return;
        const referenceToggle = target.closest<HTMLElement>('.ert-time-reference-toggle');
        if (referenceToggle) {
            evt.stopPropagation();
            const path = referenceToggle.closest<HTMLElement>('[data-path]')?.dataset.path;
            if (path) { if (!this.expandedReferences.delete(path)) this.expandedReferences.add(path); this.render(); }
            return;
        }
        const reference = this.referenceAt(target);
        if (reference && target.closest('.ert-time-reference-open')) {
            evt.stopPropagation(); pinTimeReference({ path: reference.path, key: reference.key });
            void openTimeReference(this.plugin, reference, this.rootEl); return;
        }
        const manage = target.closest<HTMLElement>('[data-time-reference-manage]');
        if (manage) {
            evt.stopPropagation();
            if (!manage.dataset.timeReferenceManage) return;
            const item = this.rowItems.get(manage.dataset.timeReferenceManage);
            if (item) manageTimeReferences(this.plugin, item.entry.file);
            return;
        }
        const toggle = target.closest<HTMLElement>('.ert-timetable__group-toggle');
        if (toggle) {
            this.toggleGroup(toggle.dataset.groupId);
            return;
        }
        const switchBook = target.closest<HTMLElement>('.ert-timetable__notice button');
        if (switchBook?.dataset.bookId) {
            void this.plugin.setActiveBookId(switchBook.dataset.bookId);
            return;
        }
        if (target.closest('.ert-timetable__lens-toggle')) {
            this.toggleLens();
            return;
        }
        const modeButton = target.closest<HTMLElement>('.ert-timetable__mode');
        if (modeButton) {
            this.showModeMenu(modeButton);
            return;
        }
        const bulk = target.closest<HTMLElement>('.ert-timetable__bulk [data-bulk]');
        if (bulk?.dataset.bulk) {
            this.handleBulk(bulk.dataset.bulk, bulk);
            return;
        }
        const newSketch = target.closest<HTMLElement>('.ert-timetable__new-sketch');
        if (newSketch) {
            const act = newSketch.dataset.act ? Number(newSketch.dataset.act) : null;
            void this.createSketch(act, newSketch.dataset.bookId);
            return;
        }
        // The drawer handles its own clicks.
        if (target.closest('.ert-timetable__drawer-row')) return;
        const row = target.closest<HTMLElement>('.ert-timetable__row');
        const path = row?.dataset.path;
        const file = path ? this.plugin.app.vault.getFileByPath(path) : null;
        if (!row || !path || !file) return;
        const step = target.closest<HTMLElement>('.ert-timetable__due-step');
        if (step?.dataset.days) {
            void this.stepDue(file, Number(step.dataset.days));
            return;
        }
        if (target.closest('.ert-timetable__promote')) {
            void runPromotion(this.plugin, [file], async promoted => {
                await this.openOutlineFile(promoted);
                this.markCurrentNote(promoted.path);
            });
            return;
        }
        if (target.closest('.ert-timetable__select')) {
            evt.preventDefault();
            this.toggleSelected(path, evt.shiftKey);
            return;
        }
        // A fixed-value cell, or a scene's number cell, opens a quick pick instead of the note.
        const pick = target.closest<HTMLElement>('.ert-timetable__pick');
        if (pick?.dataset.pick) {
            this.showQuickPick(pick, file, pick.dataset.pick, row.hasClass('is-scene'));
            return;
        }
        if (target.closest('.ert-timetable__drawer-toggle')) {
            this.toggleDrawer(path);
            return;
        }
        // Links, buttons and inputs inside a cell keep their own behavior.
        if (target.closest('a, button, input, textarea, select')) return;
        // Shift-click shows the scene on the timeline.
        if (evt.shiftKey && row.hasClass('is-scene')) {
            void this.plugin.revealSceneOnTimeline(path, this.tableLeaf() ?? undefined);
            return;
        }
        // A sketch's row opens its drawer; every other row opens the note.
        if (row.hasClass('is-sketch') && !Keymap.isModEvent(evt)) {
            this.toggleDrawer(path);
            return;
        }
        void this.openOutlineFile(file, evt);
    }

    // ── Bulk edits ──────────────────────────────────────────────────────

    /** Pick or unpick a row; Shift picks every row between it and the last one toggled. */
    private toggleSelected(path: string, range: boolean): void {
        const order = [...this.rowEls.keys()].filter(candidate => this.isSelectable(candidate));
        const from = this.lastToggled ? order.indexOf(this.lastToggled) : -1;
        const to = order.indexOf(path);
        if (range && from >= 0 && to >= 0) {
            const [start, end] = from < to ? [from, to] : [to, from];
            order.slice(start, end + 1).forEach(candidate => this.selected.add(candidate));
        } else if (this.selected.has(path)) {
            this.selected.delete(path);
        } else {
            this.selected.add(path);
        }
        this.lastToggled = path;
        this.render();
    }

    private isSelectable(path: string): boolean {
        const item = this.rowItems.get(path);
        return item !== undefined && SELECTABLE_KINDS.has(item.row.kind);
    }

    private selectedItems(): TableItem[] {
        return [...this.selected].map(path => this.rowItems.get(path)).filter((item): item is TableItem => item !== undefined);
    }

    /** The bar under the table while rows are picked: set Status, Stage, Act or rings on all of them at once. */
    private renderBulkBar(): void {
        const items = this.selectedItems();
        if (items.length === 0) return;
        const scenes = items.filter(item => item.row.kind === 'scene').length;
        const promotable = items.filter(item => item.row.kind !== 'scene').length;
        const bar = this.rootEl.createDiv({ cls: 'ert-timetable__bulk' });
        bar.createSpan({ cls: 'ert-timetable__bulk-count', text: t('ui.timetable.bulkSelected', { notes: tCount('note', items.length) }) });
        const button = (kind: string, label: string, icon: string, menu: boolean): void => {
            const el = bar.createEl('button', { cls: 'ert-timetable__bulk-action' });
            el.dataset.bulk = kind;
            setIcon(el.createSpan({ cls: 'ert-timetable__bulk-icon' }), icon);
            el.createSpan({ text: label });
            if (menu) setIcon(el.createSpan({ cls: 'ert-timetable__bulk-icon' }), 'chevron-down');
        };
        if (scenes > 0) {
            button('status', t('ui.timetable.bulkStatus'), 'circle-dot', true);
            button('stage', t('ui.timetable.bulkStage'), 'layers', true);
        }
        button('act', t('ui.timetable.bulkAct'), 'columns-3', true);
        if (scenes > 0 && this.rings) {
            button('ring-add', t('ui.timetable.bulkAddRing'), 'plus-circle', true);
            button('ring-remove', t('ui.timetable.bulkRemoveRing'), 'minus-circle', true);
        }
        if (promotable > 0) button('promote', t('ui.timetable.bulkPromote', { notes: tCount('note', promotable) }), 'file-up', false);
        const clear = bar.createEl('button', { cls: 'ert-timetable__bulk-clear clickable-icon' });
        clear.dataset.bulk = 'clear';
        setAccessibleLabel(clear, t('ui.timetable.bulkClear'));
        setIcon(clear, 'x');
    }

    private handleBulk(kind: string, anchor: HTMLElement): void {
        const items = this.selectedItems();
        const sceneFiles = items.filter(item => item.row.kind === 'scene').map(item => item.entry.file);
        if (kind === 'clear') {
            this.selected.clear();
            this.render();
            return;
        }
        if (kind === 'promote') {
            void runPromotion(this.plugin, items.filter(item => item.row.kind !== 'scene').map(item => item.entry.file));
            return;
        }
        const host = { plugin: this.plugin };
        const menu = new Menu();
        if (kind === 'status') {
            for (const option of STATUS_OPTIONS) {
                menu.addItem(item => item.setTitle(option.label).setIcon(option.icon).onClick(() => {
                    void this.bulkWrite(sceneFiles, fm => applyStatusToFrontmatter(host, fm, option.value),
                        t('ui.timetable.bulkStatusDone', { value: option.label, scenes: tCount('scene', sceneFiles.length) }));
                }));
            }
        } else if (kind === 'stage') {
            for (const option of PUBLISH_STAGE_OPTIONS) {
                menu.addItem(item => item.setTitle(option.label).setIcon(option.icon).onClick(() => {
                    void this.bulkWrite(sceneFiles, fm => applyStageToFrontmatter(host, fm, option.value),
                        t('ui.timetable.bulkStageDone', { value: option.label, scenes: tCount('scene', sceneFiles.length) }));
                }));
            }
        } else if (kind === 'act') {
            const { settings } = this.plugin;
            const mappings = getActiveFrontmatterMappings(settings);
            // Notes from several books are offered the acts every one of those books has.
            const bookIds = [...new Set(items.map(item => getBookIdForPath(settings.books, item.entry.file.path)))];
            const actCount = Math.min(...bookIds.map(id => getConfiguredActCount(settings, id)));
            const writeAct = (files: TFile[], act: number | null, label: string): void => {
                void this.bulkWrite(files, fm => {
                    const key = Object.keys(fm).find(candidate => canonicalizeFrontmatterKey(candidate, mappings) === 'Act') ?? authorKeyFor('Act', settings);
                    if (act === null) delete fm[key];
                    else fm[key] = act;
                }, t('ui.timetable.bulkActDone', { value: label, notes: tCount('note', files.length) }));
            };
            for (let act = 1; act <= actCount; act++) {
                const label = actLabelAcross(settings, bookIds, act);
                menu.addItem(item => item.setTitle(label).onClick(() => writeAct(items.map(entry => entry.entry.file), act, label)));
            }
            // A scene always sits in an act; No act applies only to the other notes picked.
            const others = items.filter(item => item.row.kind !== 'scene').map(item => item.entry.file);
            if (others.length > 0) {
                menu.addItem(item => item.setTitle(t('ui.timetable.noAct')).onClick(() => writeAct(others, null, t('ui.timetable.noAct'))));
            }
        } else if (kind === 'ring-add' || kind === 'ring-remove') {
            const rings = this.subplotNames();
            const inUse = new Set(items.filter(item => item.row.kind === 'scene').flatMap(item => item.row.subplots));
            const choices = kind === 'ring-add' ? rings : rings.filter(name => inUse.has(name));
            const mappings = getActiveFrontmatterMappings(this.plugin.settings);
            for (const ring of choices) {
                menu.addItem(item => item.setTitle(ring).onClick(() => {
                    const change = kind === 'ring-add' ? { kind: 'add' as const, to: ring } : { kind: 'remove' as const, from: ring };
                    void applySubplotMembershipChangeToMany(this.plugin.app, sceneFiles, change, {
                        mappings,
                        onChanged: () => this.plugin.refreshTimelineIfNeeded(null),
                    });
                }));
            }
        }
        const rect = anchor.getBoundingClientRect();
        menu.showAtPosition({ x: rect.left, y: rect.top }, anchor.ownerDocument);
    }

    /** One frontmatter change on every file, then one timeline refresh and one notice. */
    private async bulkWrite(files: TFile[], change: (fm: Record<string, unknown>) => void, done: string): Promise<void> {
        let failed = 0;
        for (const file of files) {
            try {
                await this.plugin.app.fileManager.processFrontMatter(file, change);
            } catch (error) {
                failed += 1;
                console.error(`[Timetable] Bulk edit failed for ${file.path}:`, error);
            }
        }
        this.plugin.refreshTimelineIfNeeded(null);
        new Notice(failed > 0 ? `${done} ${t('ui.timetable.bulkFailed', { notes: tCount('note', failed) })}` : done);
    }

    // ── Coloring the timeline by a column ───────────────────────────────

    /** Right-click a column header: color the timeline by it, fit it or every column, or reset the columns. */
    private showColumnMenu(evt: MouseEvent, property: BasesPropertyId): void {
        const name = this.config.getDisplayName(property);
        const menu = new Menu();
        const coloring = currentTimelineColoring();
        if (coloring?.owner === this && this.coloringProperty === property) {
            menu.addItem(item => item.setTitle(t('ui.timetable.coloringStop')).setIcon('palette').onClick(() => this.stopColoring()));
        } else {
            const initial = this.initialColoring(property);
            const plan = this.planColoringFor(property, initial);
            menu.addItem(item => {
                item.setIcon('palette');
                if (plan.kind === 'ok') {
                    item.setTitle(t('ui.timetable.coloringStart', { property: name })).onClick(() => this.saveColoring(initial));
                } else item.setTitle(t('ui.timetable.coloringNone', { property: name })).setDisabled(true);
            });
        }
        menu.addSeparator();
        if (this.isFittable(property)) {
            menu.addItem(item => item.setTitle(t('ui.timetable.fitColumn')).setIcon('move-horizontal').onClick(() => this.fitColumns([property])));
        }
        menu.addItem(item => item.setTitle(t('ui.timetable.fitAllColumns')).setIcon('unfold-horizontal').onClick(() => {
            this.fitColumns(this.config.getOrder().filter(candidate => this.isFittable(candidate)));
        }));
        if (this.canResetColumns()) {
            menu.addSeparator();
            menu.addItem(item => item.setTitle(t('ui.timetable.resetColumns')).setIcon('list-restart').onClick(() => this.resetColumns()));
        }
        menu.showAtMouseEvent(evt);
    }

    private initialColoring(property: BasesPropertyId): SavedColoring {
        const { name } = parsePropertyId(property);
        const canonical = canonicalizeFrontmatterKey(name, getActiveFrontmatterMappings(this.plugin.settings));
        const config: SavedColoring = { schemaVersion: 2, property, picks: [] };
        if (canonical === 'When') config.grouping = { kind: 'month' };
        if (canonical === 'Due') config.grouping = { kind: 'due' };
        // A scene is rarely in two places, so two places picked means either one.
        if (canonical === 'Place') config.match = 'any';
        return config;
    }

    /** Read the current view's scene property values once for each plan/editor snapshot. */
    private coloringRows(property: BasesPropertyId): Array<{ path: string; value: unknown; complete: boolean }> {
        const { type, name } = parsePropertyId(property);
        if (type !== 'note') return [];
        const { app, settings } = this.plugin;
        return this.tableEntries().filter(entry => entry.file.extension === 'md').map(entry => {
            const fm: Record<string, unknown> | undefined = app.metadataCache.getFileCache(entry.file)?.frontmatter;
            const row = buildTableRow(entry.file.path, entry.file.basename, fm, settings);
            return { path: row.path, kind: row.kind, value: readFrontmatterProperty(fm, name), complete: normalizeStatus(readFrontmatterProperty(fm, authorKeyFor('Status', settings))) === 'Completed' };
        }).filter(row => row.kind === 'scene');
    }

    private coloringSlots(): number[] {
        return distinctColorSlots([...this.palette()]);
    }

    private planColoringFor(property: BasesPropertyId, config: SavedColoring) {
        return planConfiguredColoring(this.coloringRows(property), config, this.coloringSlots(), new Date());
    }

    private saveColoring(config: SavedColoring): void {
        // Categories keep the eight shown today; date groups stay open (planConfiguredColoring).
        if (!config.palette && !config.grouping) {
            const plan = this.planColoringFor(config.property as BasesPropertyId, config);
            if (plan.kind !== 'ok' || plan.legend.length === 0) return;
            config = { ...config, palette: plan.legend.map(entry => entry.value) };
        }
        this.config.set('coloring', config);
        this.claimColoring = true;
        this.render();
    }

    private configureColoring(config: SavedColoring): void {
        const property = config.property as BasesPropertyId;
        new TimetableColoringModal(this.plugin.app, this.config.getDisplayName(property), this.coloringRows(property), this.coloringSlots(), config,
            next => this.saveColoring(next)).open();
    }

    /** The saved view owns coloring; the timeline key only sends edits back to it. */
    private syncColoring(): void {
        this.coloringProperty = null;
        this.pickedPaths = null;
        const saved = readSavedColoring(this.config.get('coloring'));
        if (!saved) { clearTimelineColoring(this); return; }
        const active = currentTimelineColoring();
        if (active && active.owner !== this && !this.claimColoring) return;
        this.claimColoring = false;
        const property = saved.property as BasesPropertyId;
        const plan = this.planColoringFor(property, saved);
        if (plan.kind !== 'ok' || plan.legend.length === 0) { clearTimelineColoring(this); return; }
        this.coloringProperty = property;
        const picks = saved.picks.filter(pick => plan.legend.some(entry => entry.value === pick));
        const chosen = saved.match ?? (plan.multiValue ? 'all' : 'any');
        const match = saved.grouping ? 'any' : activeMatch(chosen, picks.length, plan.multiValue);
        const values = picks.length > 0 ? narrowColoring(plan, picks, match) : plan.values;
        if (picks.length > 0) this.pickedPaths = new Set(values.keys());
        setTimelineColoring({
            owner: this,
            property: this.config.getDisplayName(property),
            values,
            legend: plan.legend.map(entry => ({ ...entry, label: coloringDateLabel(entry.value, saved.grouping) })),
            categoryCount: plan.categories.length,
            match,
            nextMatch: saved.grouping ? 'any' : activeMatch(chosen, picks.length + 1, plan.multiValue),
            // A scene sits in one date group, so periods only ever add up.
            matches: saved.grouping ? [] : coloringMatches(picks.length, plan.multiValue),
            setMatch: next => this.saveColoring({ ...saved, match: next }),
            grouping: saved.grouping?.kind ?? 'categories', // SAFE: Older views predate custom grouping and used categories.
            groupingLabel: saved.grouping?.kind === 'range' ? `${saved.grouping.start} – ${saved.grouping.end}` : saved.grouping ? t(`ui.timetable.colorKey.group.${saved.grouping.kind}`) : '',
            picks,
            togglePick: value => this.saveColoring({ ...saved, picks: toggledPicks(picks, value) }),
            clearPicks: () => this.saveColoring({ ...saved, picks: [] }),
            configure: () => this.configureColoring(saved),
            turnOff: () => this.stopColoring(),
        });
    }

    private stopColoring(): void {
        this.config.set('coloring', null);
        clearTimelineColoring(this);
        this.render();
    }

    /** Rows outside the color key's selected values fade, as on the wheel. */
    private markPicks(): void {
        for (const [path, element] of this.rowEls) {
            element.toggleClass('is-out-of-picks', this.pickedPaths !== null && !this.pickedPaths.has(path));
        }
    }

    // ── Quick picks ─────────────────────────────────────────────────────

    /**
     * The quick pick for a fixed-value property. Status and Publish Stage use
     * the wheel's own menu items (Complete also sets Due); the number cell
     * offers both. Act offers the book's acts, and No act for a note that
     * isn't a scene yet.
     */
    private showQuickPick(anchor: HTMLElement, file: TFile, property: string, isScene: boolean): void {
        const menu = new Menu();
        const host = { plugin: this.plugin };
        if (property === 'status') {
            addStatusMenuItems(menu, host, file);
            menu.addSeparator();
            addPublishStageMenuItems(menu, host, file);
        } else if (property === 'Status') {
            addStatusMenuItems(menu, host, file);
        } else if (property === 'Publish Stage') {
            addPublishStageMenuItems(menu, host, file);
        } else if (property === 'Act') {
            this.addActItems(menu, file, isScene);
        }
        const rect = anchor.getBoundingClientRect();
        menu.showAtPosition({ x: rect.left, y: rect.bottom }, anchor.ownerDocument);
    }

    private addActItems(menu: Menu, file: TFile, isScene: boolean): void {
        const { settings } = this.plugin;
        const mappings = getActiveFrontmatterMappings(settings);
        const frontmatter: Record<string, unknown> | undefined = this.plugin.app.metadataCache.getFileCache(file)?.frontmatter;
        const current = buildTableRow(file.path, file.basename, frontmatter, settings).act;
        const bookId = getBookIdForPath(settings.books, file.path);
        const labels = parseActLabels(settings, bookId);
        const write = (act: number | null): void => {
            void this.plugin.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
                const key = Object.keys(fm).find(candidate => canonicalizeFrontmatterKey(candidate, mappings) === 'Act') ?? authorKeyFor('Act', settings);
                if (act === null) delete fm[key];
                else fm[key] = act;
            }).then(() => this.plugin.refreshTimelineIfNeeded(file, 100));
        };
        for (let act = 1; act <= getConfiguredActCount(settings, bookId); act++) {
            menu.addItem(item => item
                .setTitle(checkedTitle(resolveActLabel(act - 1, labels), current === act))
                .onClick(() => write(act)));
        }
        // A scene always sits in an act on the wheel; only other notes can have none.
        if (!isScene) {
            menu.addItem(item => item
                .setTitle(checkedTitle(t('ui.timetable.noAct'), current === null))
                .onClick(() => write(null)));
        }
    }

    // ── Sketches ────────────────────────────────────────────────────────

    private drawerIsOpen(path: string): boolean {
        return this.config.get('openAllSketches') === true ? !this.closedDrawers.has(path) : this.openDrawers.has(path);
    }

    private toggleDrawer(path: string): void {
        if (this.drawerIsOpen(path)) {
            this.closeDrawer(path);
            return;
        }
        this.openDrawers.add(path);
        this.closedDrawers.delete(path);
        this.render();
    }

    private closeDrawer(path: string): void {
        this.openDrawers.delete(path);
        if (this.config.get('openAllSketches') === true) this.closedDrawers.add(path);
        const drawer = this.drawers.get(path);
        if (drawer) {
            this.drawers.delete(path);
            this.removeChild(drawer);
        }
        this.render();
    }

    private drawerFor(file: TFile): SketchDrawer {
        const existing = this.drawers.get(file.path);
        if (existing) return existing;
        const drawer = new SketchDrawer(this.plugin, file, this.drawerHost);
        this.drawers.set(file.path, drawer);
        this.addChild(drawer);
        return drawer;
    }

    /** The book a new sketch goes into: the given one, or the one book this table shows. */
    private sketchBook(bookId: string | undefined): BookProfile | null {
        const books = this.plugin.settings.books;
        if (bookId) return books.find(book => book.id === bookId) ?? null;
        const ids = this.bookIdsInView();
        if (ids.length === 1) return books.find(book => book.id === ids[0]) ?? null;
        // A table with no notes yet is the timeline's book's table, opened from the timeline.
        if (ids.length === 0 && getTimelineScope(this.plugin.settings) === 'book') return getActiveBook(this.plugin.settings);
        return null;
    }

    /**
     * + New sketch: a `Class: Sketch` note in the book's folder (never in
     * Obsidian's new-note location), with the act prefilled from where it was
     * asked for. Its drawer opens with the cursor in its Title.
     */
    private async createSketch(act: number | null, bookId: string | undefined): Promise<void> {
        const { app, settings } = this.plugin;
        const book = this.sketchBook(bookId);
        if (!book || !book.sourceFolder.trim()) {
            new Notice(t('ui.timetable.newSketchWhichBook'), 6000);
            return;
        }
        const folder = normalizePath(book.sourceFolder);
        const name = t('ui.timetable.newSketchName');
        let path = `${folder}/${name}.md`;
        for (let counter = 2; app.vault.getAbstractFileByPath(path); counter++) path = `${folder}/${name} ${counter}.md`;
        const frontmatter: Record<string, unknown> = { [authorKeyFor('Class', settings)]: 'Sketch' };
        let placement: SketchPlacement | null = null;
        if (act !== null) {
            frontmatter[authorKeyFor('Act', settings)] = act;
            // A new blank sketch can itself be an insertion point for later ideas.
            const planned = planOutlineActInsertion(this.sketchPlacementItems(book.id), act);
            if (planned) placement = { order: planned.rank };
        }
        this.openDrawers.add(path);
        this.focusPath = path;
        this.focusField = 'title';
        try {
            const placed = await createSketchNote(this.plugin, path, `---\n${stringifyYaml(frontmatter)}---\n\n`, placement);
            if (!placed) new Notice(t('ui.timetable.sketchCreatedWithoutPlacement', { path }), 0);
        } catch (error) {
            this.openDrawers.delete(path);
            this.focusPath = null;
            console.error('[Timetable] Could not create the sketch:', error);
            showWriteFailedNotice(error);
        }
    }

    /**
     * The drawer's Title: rename the sketch's file through Obsidian, so links
     * to it follow. A number prefix stays; a name already taken gets a counter.
     */
    private async renameSketch(file: TFile, title: string): Promise<void> {
        const stem = safeTitle(title);
        const { lead, title: current } = splitNumberPrefix(file.basename);
        if (!stem || stem === current) return;
        const folder = file.parent && !file.parent.isRoot() ? `${file.parent.path}/` : '';
        let path = `${folder}${lead}${stem}.md`;
        for (let counter = 2; this.plugin.app.vault.getAbstractFileByPath(path); counter++) path = `${folder}${lead}${stem} ${counter}.md`;
        try {
            await this.plugin.app.fileManager.renameFile(file, path);
        } catch (error) {
            console.error('[Timetable] Could not rename the sketch:', error);
            showWriteFailedNotice(error);
        }
    }

    /**
     * + and ++: the scene's Due a day or a week later, counting from today when
     * it is late. A late scene moves at once; any other asks first, showing
     * the new date, since its Due may be deliberate.
     */
    private async stepDue(file: TFile, days: number): Promise<void> {
        const { app, settings } = this.plugin;
        const mappings = getActiveFrontmatterMappings(settings);
        const today = new Date();
        const frontmatter: Record<string, unknown> | undefined = app.metadataCache.getFileCache(file)?.frontmatter;
        const { due } = sceneVitals(frontmatter, settings, today);
        if (dueStepNeedsConfirm(due)) {
            const nextKey = steppedDue(readFrontmatterProperty(frontmatter, authorKeyFor('Due', settings)), days, today);
            const next = formatLongDate(parseLocalDateKey(nextKey) ?? today);
            const scene = displayName(file.basename);
            const confirmed = await confirmWithErtModal(app, {
                title: t('ui.timetable.dueStepConfirmTitle'),
                message: due.kind === 'none'
                    ? t('ui.timetable.dueStepConfirmNone', { scene, next })
                    : t('ui.timetable.dueStepConfirmMessage', { scene, due: formatDueLabel(due, today), next }),
                confirmText: t('ui.timetable.dueStepConfirmButton'),
                cancelText: t('common.cancel'),
                badge: { text: t('ui.timetable.viewName'), icon: 'calendar-plus' },
            });
            if (!confirmed) return;
        }
        try {
            // Read inside the write, so quick clicks each build on the last one.
            await this.plugin.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
                const key = Object.keys(fm).find(candidate => canonicalizeFrontmatterKey(candidate, mappings) === 'Due') ?? authorKeyFor('Due', settings);
                fm[key] = steppedDue(fm[key], days, new Date());
            });
        } catch (error) {
            console.error('[Timetable] Could not change Due:', error);
            showWriteFailedNotice(error);
            return;
        }
        this.plugin.refreshTimelineIfNeeded(file, 100);
    }

    /**
     * A note was renamed: its drawer, pick and expanded references move with
     * it. Its row takes the new name at once, even while a redraw waits for
     * the author to finish typing in a drawer.
     */
    private followRename(path: string, oldPath: string): void {
        let moved = false;
        const row = this.rowEls.get(oldPath);
        if (row) {
            this.rowEls.delete(oldPath);
            this.rowEls.set(path, row);
            row.dataset.path = path;
            const basename = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/, '');
            row.querySelector('.ert-timetable__name')?.setText(displayName(basename));
        }
        const drawer = this.drawers.get(oldPath);
        if (drawer) {
            this.drawers.delete(oldPath);
            this.drawers.set(path, drawer);
            moved = true;
        }
        for (const paths of [this.openDrawers, this.closedDrawers, this.selected, this.expandedReferences]) {
            if (paths.delete(oldPath)) {
                paths.add(path);
                moved = true;
            }
        }
        if (this.lastToggled === oldPath) this.lastToggled = path;
        if (this.focusPath === oldPath) this.focusPath = path;
        if (moved) this.render();
    }

    private toggleGroup(id: string | undefined): void {
        if (!id) return;
        if (this.collapsed.has(id)) this.collapsed.delete(id);
        else this.collapsed.add(id);
        this.render();
    }

    onunload(): void {
        this.clearBasesHeaderControls();
        this.panelEvents?.unload();
        this.panelEvents = null;
        clearTimelineLens(this);
        clearTimelineColoring(this);
        if (this.hoveredPath !== null) this.plugin.highlightSceneOnTimeline(null);
        if (this.ringsTimer !== null) window.clearTimeout(this.ringsTimer);
        this.ringsGeneration += 1;
        this.rootEl.remove();
    }

    onDataUpdated(): void {
        // A Timetable that still carries its own image settings hands them to the shared card settings once.
        void adoptViewImageSettings(this.plugin, this.config).then(adopted => { if (adopted) notifyStoryImagesChanged(this.plugin); })
            .catch((error: unknown) => console.error('[Timetable] Could not adopt this view’s image settings', error));
        this.render();
        this.scheduleRingsRefresh();
    }

    /** Redraw from the current data, and re-read the wheel's ring order. */
    refresh(): void {
        this.render();
        this.scheduleRingsRefresh();
    }

    // ── Data ────────────────────────────────────────────────────────────

    private buildGroups(): TableGroup[] {
        const { app, settings } = this.plugin;
        const authorSorted = this.config.getSort().length > 0;
        const bookFolders = settings.books.map(book => book.sourceFolder);
        this.sketchProblems.clear();
        const positions = new Map<string, number>();
        for (const book of settings.books) {
            const ordered = orderSketches(this.sketchPlacementItems(book.id));
            ordered.items.forEach((item, index) => positions.set(item.row.path, index));
            ordered.problems.forEach((problem, path) => this.sketchProblems.set(path, problem));
        }
        const toItems = (entries: BasesEntry[]): TableItem[] => {
            const items = entries
                .filter(entry => entry.file.extension === 'md')
                .map(entry => {
                    const frontmatter: Record<string, unknown> | undefined = app.metadataCache.getFileCache(entry.file)?.frontmatter;
                    return { entry, frontmatter, row: buildTableRow(entry.file.path, entry.file.basename, frontmatter, settings) };
                })
                .filter(item => belongsInTimetable(item.row, bookFolders));
            // A sort the author sets in the Bases toolbar wins; otherwise wheel order.
            if (authorSorted) return items;
            // Order against the entire book, so a Bases filter hiding an anchor
            // does not make its sketches look orphaned or change their order.
            return items.sort((a, b) => {
                const bookA = getBookIdForPath(settings.books, a.row.path);
                const bookB = getBookIdForPath(settings.books, b.row.path);
                return bookA && bookA === bookB
                    ? (positions.get(a.row.path) ?? Number.MAX_SAFE_INTEGER) - (positions.get(b.row.path) ?? Number.MAX_SAFE_INTEGER)
                    : compareManuscriptRows(a.row, b.row);
            });
        };

        const grouped: BasesEntryGroup[] = this.data.groupedData;
        if (grouped.length === 1 && !grouped[0].hasKey()) {
            return this.splitByBook(toItems(grouped[0].entries));
        }
        return grouped.map((group, index) => {
            const items = toItems(group.entries);
            const act = this.groupAct(group, items);
            const label = act !== undefined ? this.actLabel(act) : (group.hasKey() && group.key ? group.key.toString() : t('ui.timetable.noValue'));
            return { id: `group:${index}:${group.key?.toString() ?? ''}`, label, act, items }; // SAFE: The index still identifies a group without a key.
        }).filter(group => group.items.length > 0);
    }

    /** Keep every configured act visible in the active book's act-based views. */
    private completeNarrativeActs(groups: TableGroup[], state: TimelineModeState): TableGroup[] {
        const book = getActiveBook(this.plugin.settings);
        if ((state.mode !== 'narrative' && state.mode !== 'progress') || state.runtime || state.shift || state.alt || this.config.getSort().length
            || getTimelineScope(this.plugin.settings) !== 'book' || !book) return groups;
        const items = groups.flatMap(group => group.items);
        if (items.some(item => getBookIdForPath(this.plugin.settings.books, item.row.path) !== book.id)) return groups;
        const ungrouped = groups.length === 1 && groups[0].label === null;
        if (!ungrouped && groups.some(group => group.act === undefined)) return groups;
        const actGroups: TableGroup[] = [];
        const actCount = getConfiguredActCount(this.plugin.settings, book.id);
        for (let act = 1; act <= actCount; act++) {
            const existing = groups.find(group => group.act === act);
            actGroups.push(existing ?? { id: `act:${act}`, label: this.actLabel(act), act, items: items.filter(item => item.row.act === act) });
        }
        if (ungrouped) {
            const extra = items.filter(item => item.row.act === null || item.row.act < 1 || item.row.act > actCount);
            if (extra.length) actGroups.push({ id: 'act:other', label: this.actLabel(null), act: null, items: extra });
        } else {
            actGroups.push(...groups.filter(group => group.act === null || (typeof group.act === 'number' && (group.act < 1 || group.act > actCount))));
        }
        return actGroups;
    }

    private sketchPlacementItems(bookId: string): PlacementItem[] {
        const folders = this.plugin.settings.books.map(book => book.sourceFolder);
        return bookPlacementItems(this.plugin, bookId).filter(item => belongsInTimetable(item.row, folders));
    }

    /** An ungrouped table that spans books (the saga table) groups by book, in saga order. */
    private splitByBook(items: TableItem[]): TableGroup[] {
        const books = this.plugin.settings.books;
        const bookOf = new Map(items.map(item => [item, getBookIdForPath(books, item.row.path)]));
        const ids = new Set([...bookOf.values()].filter((id): id is string => typeof id === 'string'));
        if (ids.size <= 1) return [{ id: 'all', label: null, items }];
        const order = [...getSagaBooks(this.plugin.settings), ...books];
        const groups: TableGroup[] = [];
        for (const book of order) {
            if (!ids.has(book.id) || groups.some(group => group.id === `book:${book.id}`)) continue;
            groups.push({ id: `book:${book.id}`, label: book.title, items: items.filter(item => bookOf.get(item) === book.id) });
        }
        const outside = items.filter(item => bookOf.get(item) === undefined);
        if (outside.length > 0) groups.push({ id: 'book:none', label: t('ui.timetable.outsideBooks'), items: outside });
        return groups;
    }

    /**
     * The act a group stands for, when it is grouped by Act: every row shares
     * the group's key as its act. Such a group is named the way the timeline
     * names the act. Undefined for any other grouping.
     */
    private groupAct(group: BasesEntryGroup, items: TableItem[]): number | null | undefined {
        if (items.length === 0) return undefined;
        if (!group.hasKey() || !group.key) return items.every(item => item.row.act === null) ? null : undefined;
        const act = Number(group.key.toString());
        return Number.isInteger(act) && items.every(item => item.row.act === act) ? act : undefined;
    }

    private actLabel(act: number | null): string {
        if (act === null) return t('ui.timetable.noAct');
        return actLabelAcross(this.plugin.settings, this.bookIdsInView(), act);
    }

    // ── Wheel ring order ────────────────────────────────────────────────

    private bookIdsInView(): string[] {
        const books = this.plugin.settings.books;
        const ids = new Set<string>();
        for (const entry of this.tableEntries()) {
            const id = getBookIdForPath(books, entry.file.path);
            if (id) ids.add(id);
        }
        return [...ids].sort();
    }

    private scheduleRingsRefresh(): void {
        if (this.ringsTimer !== null) window.clearTimeout(this.ringsTimer);
        const delay = this.rings ? RINGS_REFRESH_DELAY_MS : 0;
        this.ringsTimer = window.setTimeout(() => {
            this.ringsTimer = null;
            void this.loadRings();
        }, delay);
    }

    /** The ring colors of the book in this table. A table of several books wears the active book's, as the saga does. */
    private palette(): SubplotPalette {
        const ids = this.bookIdsInView();
        return bookSetup(this.plugin.settings, ids.length === 1 ? ids[0] : undefined).subplotColors;
    }

    /** Read the ring order and colors the wheel would draw for the books in this table. */
    private async loadRings(): Promise<void> {
        const generation = ++this.ringsGeneration;
        const ids = this.bookIdsInView();
        const books = this.plugin.settings.books.filter(book => ids.includes(book.id));
        const scenes: TimelineItem[] = [];
        for (const [bookIndex, book] of books.entries()) {
            const bookScenes = await this.plugin.getSceneData({ sourcePath: book.sourceFolder });
            scenes.push(...bookScenes.map(scene => ({ ...scene, bookId: book.id, bookIndex })));
        }
        if (generation !== this.ringsGeneration) return;
        const own = sharedOwnSubplotColors(books);
        const { masterSubplotOrder } = computeCacheableValues(this.plugin as unknown as PluginRendererFacade, scenes, { viewMode: 'narrative', ownSubplotColors: own, palette: this.palette() }); // SAFE: the plugin satisfies the renderer facade at runtime; the structural type is narrower than the class. Every mode has the same subplot order
        const next: WheelRings = { key: ids.join('|'), order: masterSubplotOrder, own };
        const changed = !this.rings
            || this.rings.key !== next.key
            || this.rings.order.join('\n') !== next.order.join('\n')
            || JSON.stringify([...this.rings.own]) !== JSON.stringify([...next.own]);
        this.rings = next;
        if (changed) this.render();
    }

    // ── Rendering ───────────────────────────────────────────────────────

    private render(): void {
        if (!this.data) return;
        // Never pull the editor out from under the author mid-sentence.
        if (this.panelEditing || [...this.drawers.values()].some(drawer => drawer.isEditing())) {
            this.renderDeferred = true;
            return;
        }
        this.renderDeferred = false;
        // This table can show another book than the timeline, so it wears its own book's palette.
        paintPalette(this.rootEl, this.palette());
        this.panelEvents?.unload();
        this.draggedBeat = null;
        this.panelEvents = new Component();
        this.panelEvents.load();
        this.rowEls.clear();
        this.rowItems.clear();
        this.groupHeaderEls.clear();
        this.groupIdForAct.clear();
        this.actDividerEls.clear();
        this.linkedRow = null;
        this.currentRow = null;
        this.synopsisFromBody.clear();
        this.syncLens();
        this.syncColoring();

        const outline = this.currentLayout() === 'outline';
        const state = outline ? { mode: 'narrative', shift: false, alt: false, runtime: false } : this.modeState();
        let groups = this.buildGroups();
        if (outline) groups = groups.map(group => ({ ...group, items: group.items.filter(item => ['scene', 'sketch', 'beat'].includes(item.row.kind)) })).filter(group => group.items.length > 0);
        groups = this.completeNarrativeActs(groups, state);
        const chronologue = state.mode === 'chronologue' ? this.chronologueContext(groups, state) : null;
        if (chronologue) groups = [chronologue.group];
        const running = state.mode === 'narrative' && state.runtime ? this.narrativeRunning(groups) : null;
        const mode: ModeContext = { state, chronologue, running };

        const scrollParent = this.rootEl.parentElement;
        const scrollTop = scrollParent?.scrollTop ?? 0; // SAFE: A new pane starts at the top.
        this.rootEl.empty();
        this.rootEl.toggleClass('is-outline-layout', outline);
        // The peek's cell is gone; refindPeekCell brings it back once the rows are drawn.
        this.peek?.hide();
        this.mountPatternDefs();
        this.renderBookNotice(groups);

        this.renderLayoutSwitch(this.modeState());

        const allItems = groups.flatMap(group => group.items);
        if (outline) this.renderOutlineDocuments(allItems);
        if (allItems.length === 0 && !groups.some(group => group.act !== undefined)) {
            this.renderNewSketchToolbar();
            this.rootEl.createDiv({ cls: 'ert-timetable__empty', text: t('ui.timetable.empty') });
            this.pruneDrawers(new Set());
            return;
        }

        if (outline || this.currentLayout() === 'panels') {
            this.renderPanels(groups, mode, allItems);
            if (scrollParent) scrollParent.scrollTop = scrollTop;
            return;
        }

        const showRings = this.config.get('ringsColumn') !== false && this.rings !== null;
        const perLine = Math.min(8, Math.max(3, Math.round(Number(this.config.get('ringsPerLine') ?? RINGS_PER_LINE_DEFAULT)) || RINGS_PER_LINE_DEFAULT));
        const layout = this.rings ? buildRingLayout(this.rings.order, this.rings.own, this.palette(), allItems.map(item => item.row)) : null;
        const columns = this.columnsFor(mode);
        const columnCount = 1 + (showRings ? 1 : 0) + columns.length;
        const cells = this.cellContext(mode, allItems, columns);

        const table = this.rootEl.createEl('table', { cls: 'ert-timetable__table' });
        table.toggleClass('is-gossamer', state.mode === 'gossamer');
        // Picked rows that have left the table (filtered out, renamed, deleted) are dropped.
        const present = new Set(allItems.map(item => item.row.path));
        for (const path of [...this.selected]) if (!present.has(path)) this.selected.delete(path);
        table.toggleClass('has-selection', this.selected.size > 0);
        // Fixed widths, like Obsidian's own table: the author's saved sizes, else fitted widths (fitAfterRender), else defaults.
        const sizes = this.columnSizes();
        const colgroup = table.createEl('colgroup');
        let tableWidth = 0;
        const addColumn = (width: number, property?: BasesPropertyId): HTMLElement => {
            const col = colgroup.createEl('col');
            col.setCssProps({ '--ert-timetable-col-width': `${width}px` });
            if (property) col.dataset.property = property;
            tableWidth += width;
            return col;
        };
        addColumn(this.numberWidth ?? NUMBER_COLUMN_WIDTH).dataset.role = 'number';
        if (showRings) addColumn(perLine * 12 + 18);
        for (const column of columns) {
            if (column.kind === 'property') addColumn(sizes[column.property] ?? this.autoWidths.get(column.property) ?? this.defaultColumnWidth(column.property), column.property);
            else addColumn(MICRO_COLUMN_WIDTH);
        }
        table.setCssProps({ '--ert-timetable-rings-per-line': String(perLine), '--ert-timetable-width': `${tableWidth}px` });

        const headRow = table.createEl('thead').createEl('tr');
        // The corner: + New sketch, the lens, and the mode the table follows. It stays in reach while scrolling.
        this.renderCorner(headRow.createEl('th', { cls: 'ert-timetable__num-head' }));
        if (showRings && layout) this.renderRingsHeader(headRow.createEl('th', { cls: 'ert-timetable__rings-head' }), layout);
        columns.forEach((column, index) => {
            const header = headRow.createEl('th', { cls: 'ert-timetable__prop-head' });
            header.dataset.col = String(index);
            if (column.kind === 'property') this.renderPropertyHeader(header, column.property, cells);
            else {
                header.addClass('is-micro');
                header.setText(column.kind === 'gap' ? t('ui.timetable.colGap') : t('ui.timetable.colRunningTime'));
            }
        });

        const isProgress = state.mode === 'progress';
        const showGroupHeaders = !chronologue && (groups.length > 1 || groups[0].label !== null || isProgress);
        const openDrawers = new Set<string>();
        // Narrative outline: chapter headings over their scenes, resolved once for the whole table.
        const chapters = state.mode === 'narrative' && !chronologue ? this.resolveTableChapters(groups) : null;
        for (const group of groups) {
            const body = table.createEl('tbody', { cls: 'ert-timetable__group' });
            const collapsed = this.collapsed.has(group.id);
            const groupBook = this.singleBook(group.items) ?? (group.items.length === 0 && group.act !== undefined ? getActiveBook(this.plugin.settings)?.id : undefined);
            if (showGroupHeaders) {
                this.renderGroupHeader(body, group, collapsed, columnCount, groupBook, isProgress);
                const heading = body.lastElementChild;
                if (heading?.instanceOf(HTMLElement) && group.act !== undefined) {
                    this.attachSketchActDrop(heading, group.act, groupBook, state);
                    this.attachSceneActDrop(heading, group.act, groupBook, state);
                }
            }
            if (collapsed) continue;
            const byPath = new Map(group.items.map(item => [item.row.path, item]));
            const baseLines = chronologue ? chronologue.lines : withActDividers(group.items.map(item => item.row));
            const lines = chapters ? withChapterHeadings(baseLines, chapters.chapterOf, chapters.chapters) : baseLines;
            for (const line of lines) {
                if (line.type === 'chapter') {
                    this.renderChapterHeading(body, line, columnCount);
                    continue;
                }
                // A folded chapter hides its rows.
                if (line.type === 'row' && line.chapter != null && this.foldedChapters.has(line.chapter)) continue;
                if (line.type === 'act') {
                    const divider = body.createEl('tr', { cls: 'ert-timetable__act' });
                    const cell = divider.createEl('td');
                    cell.colSpan = columnCount;
                    cell.createSpan({ text: this.actLabel(line.act) });
                    this.attachSketchActDrop(divider, line.act, groupBook, state);
                    this.renderNewSketchButton(cell, line.act, groupBook, this.actLabel(line.act));
                    if (line.act !== null) this.actDividerEls.set(line.act, divider);
                    continue;
                }
                if (line.type === 'day') {
                    const cell = body.createEl('tr', { cls: 'ert-timetable__act is-day' }).createEl('td');
                    cell.colSpan = columnCount;
                    if (line.unplaced && chronologue) {
                        // Each reason in the timeline's own words, such as a Time zone it can't read.
                        cell.setText(t('ui.timetable.unplaced'));
                        const reasons = [...chronologue.unplaced].map(([path, reason]) => t('ui.timetable.unplacedReason', { name: byPath.get(path)?.row.basename ?? path, reason })); // SAFE: every unplaced path is a row of this table
                        tooltip(cell, reasons.join('\n'), 'bottom');
                        continue;
                    }
                    cell.setText(this.dayHeading(line, chronologue?.profile ?? null));
                    continue;
                }
                const item = byPath.get(line.row.path);
                if (!item) continue;
                this.renderRow(body, item, columns, showRings ? layout : null, columnCount, cells);
                if (item.row.kind === 'scene') this.renderTimeReferences(body, item, columnCount);
                if (item.row.kind === 'sketch' && this.drawerIsOpen(item.row.path)) {
                    this.renderDrawer(body, item, layout, columnCount);
                    openDrawers.add(item.row.path);
                }
            }
            if (group.items.length === 0 && group.act !== undefined && state.mode === 'narrative') {
                const placeholder = body.createEl('tr', { cls: 'ert-timetable__empty-act' });
                const cell = placeholder.createEl('td', { text: t('ui.timetable.emptyActDrop') });
                cell.colSpan = columnCount;
                this.attachSketchActDrop(placeholder, group.act, groupBook, state);
                this.attachSceneActDrop(placeholder, group.act, groupBook, state);
            }
        }
        this.pruneDrawers(openDrawers);
        this.setCurrentRow(currentNotePath());
        this.markRing(this.ringSpotlight);
        this.markPicks();
        this.renderBulkBar();
        this.fitAfterRender(table, sizes);
        if (scrollParent) scrollParent.scrollTop = scrollTop;
        this.refindPeekCell();
        void this.decorateFromBodies(allItems).then(done => {
            // Query counts arrive after the first fit; the number column makes room for them.
            if (done && table.isConnected) this.fitAfterRender(table, sizes);
        });
    }

    /** What the cells of this draw share: the When year, whether When shows Duration, each book's median Words. */
    private cellContext(mode: ModeContext, items: TableItem[], columns: Column[]): CellContext {
        const { settings } = this.plugin;
        const mappings = getActiveFrontmatterMappings(settings);
        const shows = (canonical: string): boolean => columns.some(column => {
            if (column.kind !== 'property') return false;
            const { type, name } = parsePropertyId(column.property);
            return type === 'note' && canonicalizeFrontmatterKey(name, mappings) === canonical;
        });
        const years = new Map<number, Date>();
        const words = new Map<string, number[]>();
        const books = settings.books;
        for (const item of items) {
            const { when } = readWhen(item.frontmatter, settings);
            if (when && !years.has(when.getFullYear())) years.set(when.getFullYear(), when);
            if (item.row.kind !== 'scene') continue;
            const count = Number(readFrontmatterProperty(item.frontmatter, authorKeyFor('Words', settings)));
            if (!Number.isFinite(count) || count <= 0) continue;
            const book = getBookIdForPath(books, item.row.path) ?? ''; // SAFE: Unassigned scenes share their own median outside every book.
            const counts = words.get(book);
            if (counts) counts.push(count);
            else words.set(book, [count]);
        }
        const wordMedians = new Map<string, number>();
        for (const [book, counts] of words) {
            const median = medianOf(counts);
            if (median !== null) wordMedians.set(book, median);
        }
        return {
            mode,
            // Alt's planetary calendar has years of its own; each cell keeps them.
            whenYear: years.size === 1 && !mode.chronologue?.profile ? headerYear([...years.values()][0]) : null,
            whenSpansEras: datesSpanEras([...years.values()]),
            durationInWhen: !shows('Duration'),
            wordMedians,
            today: new Date(),
        };
    }

    /** A property's header: its icon (template fields), its name, and the When column's shared year. */
    private renderPropertyHeader(header: HTMLElement, property: BasesPropertyId, cells: CellContext): void {
        header.dataset.property = property;
        const inner = header.createSpan({ cls: 'ert-timetable__prop-head-inner' });
        if (this.coloringProperty === property) {
            header.addClass('is-coloring');
            setIcon(inner.createSpan({ cls: 'ert-timetable__coloring-icon' }), 'palette');
        }
        const { type, name } = parsePropertyId(property);
        const canonical = type === 'note' ? canonicalizeFrontmatterKey(name, getActiveFrontmatterMappings(this.plugin.settings)) : '';
        const icon = COLUMN_ICONS[canonical];
        if (icon) setIcon(inner.createSpan({ cls: 'ert-timetable__prop-icon' }), icon);
        inner.createSpan({ cls: 'ert-timetable__prop-label', text: this.config.getDisplayName(property) });
        if (canonical === 'When' && cells.whenYear !== null) inner.createSpan({ cls: 'ert-timetable__prop-year', text: `· ${cells.whenYear}` });
        const handle = header.createDiv({ cls: 'ert-timetable__resize' });
        handle.dataset.property = property;
    }

    /** The Base's columns, plus the columns a micro-mode adds just after When. */
    private columnsFor(mode: ModeContext): Column[] {
        const columns: Column[] = this.config.getOrder().map(property => ({ kind: 'property', property }));
        const wordsIndex = columns.findIndex(column => {
            if (column.kind !== 'property') return false;
            const { type, name } = parsePropertyId(column.property);
            return type === 'note' && canonicalizeFrontmatterKey(name, getActiveFrontmatterMappings(this.plugin.settings)) === 'Words';
        });
        const titleIndex = columns.findIndex(column => column.kind === 'property' && column.property === 'file.name');
        if (wordsIndex >= 0 && titleIndex >= 0 && wordsIndex !== titleIndex + 1) {
            const [words] = columns.splice(wordsIndex, 1);
            const title = columns.findIndex(column => column.kind === 'property' && column.property === 'file.name');
            columns.splice(title + 1, 0, words);
        }
        const added: Column[] = timetableModeColumns(mode.state).map(kind => ({ kind }));
        if (added.length === 0) return columns;
        const whenIndex = columns.findIndex(column => column.kind === 'property' && this.isWhenColumn(column.property));
        columns.splice(whenIndex + 1, 0, ...added);
        return columns;
    }

    private isWhenColumn(property: BasesPropertyId): boolean {
        const { type, name } = parsePropertyId(property);
        return type === 'note' && this.isWhenProperty(name);
    }

    /** The one book a set of rows belongs to, if there is exactly one. */
    private singleBook(items: TableItem[]): string | undefined {
        const books = this.plugin.settings.books;
        const ids = new Set(items.map(item => getBookIdForPath(books, item.row.path)));
        if (ids.size !== 1) return undefined;
        const [id] = [...ids];
        return id;
    }

    /** This Timetable view's panel size: layout, so it stays with the view, unlike the shared card image settings. */
    private panelSize(): 'small' | 'medium' | 'large' {
        const saved = this.config.get('panelSize');
        return saved === 'small' || saved === 'large' ? saved : 'medium';
    }

    private panelSizeChoices(): Array<['small' | 'medium' | 'large', string]> {
        return [['small', t('ui.timetable.panelSizeSmall')], ['medium', t('ui.timetable.panelSizeMedium')], ['large', t('ui.timetable.panelSizeLarge')]];
    }

    /** The table's control corner: + New sketch, the lens, and the mode the table follows. */
    private renderCorner(cell: HTMLElement): void {
        const corner = cell.createDiv({ cls: 'ert-timetable__corner' });
        const add = corner.createEl('button', { cls: 'ert-timetable__new-sketch clickable-icon' });
        setIcon(add, 'plus');
        setAccessibleLabel(add, t('ui.timetable.newSketch'));
        tooltip(add, t('ui.timetable.newSketch'), 'bottom');

        const lensOn = currentTimelineLens()?.owner === this;
        const lens = corner.createEl('button', { cls: 'ert-timetable__lens-toggle clickable-icon' });
        lens.toggleClass('is-active', lensOn);
        lens.setAttr('aria-pressed', String(lensOn));
        setAccessibleLabel(lens, t('ui.timetable.optionLens'));
        setIcon(lens, 'scan-eye');
        tooltip(lens, lensOn ? t('ui.timetable.lensOn') : t('ui.timetable.lensOff'), 'bottom');

        if (this.keyButton) corner.appendChild(this.keyButton);
    }

    /**
     * The ✱ key: the table's marks, clicks and corner buttons, as the timeline
     * has its own. The button moves into each redrawn corner; the panel hangs
     * from the window, so a short table pane never clips it.
     */
    private setUpKey(): void {
        const button = this.rootEl.createEl('button', {
            cls: 'ert-timeline-legend__trigger ert-timetable__key clickable-icon',
            // No aria-label: Obsidian would show it as a second tooltip over the key panel,
            // matching the timeline's own ✱ trigger.
            attr: { type: 'button', 'aria-expanded': 'false' },
        });
        button.detach();
        setIcon(button, 'asterisk');
        const panel = this.rootEl.doc.body.createDiv({ cls: 'ert-timeline-legend ert-timeline-legend--compact ert-timetable-key', attr: { role: 'tooltip' } });
        this.register(() => panel.remove());
        wireLegendTrigger(this, button, panel, () => this.fillKey(button, panel), this.app.workspace);
        this.keyButton = button;
    }

    private fillKey(button: HTMLElement, panel: HTMLElement): void {
        const state = this.modeState();
        paintPalette(panel, this.palette()); // The key hangs from the window, outside this table.
        renderLegendSurface(panel, { title: t('ui.timetable.keyTitle'), badge: modeName(state.mode), sections: this.keySections(state) });
        placeKeyPanel(button, panel);
    }

    private keySections(state: TimelineModeState): LegendSection[] {
        const stage = this.plugin.settings.publishStageColors;
        const modeSection = this.keyModeSection(state);
        return [
            ...(modeSection ? [modeSection] : []),
            {
                title: t('ui.timetable.keyRows'),
                rows: [
                    { swatch: { fill: stage.Press, stroke: stage.Press, text: '12', textColor: 'var(--rt-legacy-black)' }, label: t('ui.timetable.keyScene'), detail: t('ui.timetable.keySceneDetail') },
                    // The vitals beside a scene's number.
                    { swatch: { fill: 'transparent', stroke: 'transparent', text: 'A', textColor: stage.Author }, label: t('ui.timetable.keyStage'), detail: t('ui.timetable.keyStageDetail') },
                    { icon: 'pencil-line', label: t('ui.timetable.keyPending'), detail: t('ui.timetable.keyPendingDetail') },
                    { icon: 'align-left', label: t('ui.timetable.keySynopsis'), detail: t('ui.timetable.keySynopsisDetail') },
                    { dot: 'var(--color-red)', label: t('ui.timetable.keyDueDot'), detail: t('ui.timetable.keyDueDotDetail') },
                    { icon: 'calendar-plus', label: t('ui.timetable.keyDueStep'), detail: t('ui.timetable.keyDueStepDetail') },
                    { swatch: { fill: 'transparent', stroke: 'var(--text-muted)', text: '–', textColor: 'var(--text-muted)', dashed: true }, label: t('ui.timetable.keySketch'), detail: t('ui.timetable.keySketchDetail') },
                    { swatch: { fill: 'transparent', stroke: 'var(--text-faint)', text: '–', textColor: 'var(--text-faint)' }, label: t('ui.timetable.keyNote'), detail: t('ui.timetable.keyNoteDetail') },
                    { rings: ['var(--rt-subplot-colors-0)', 'var(--rt-subplot-colors-1)', null], label: t('ui.timetable.keyRings'), detail: t('ui.timetable.keyRingsDetail') },
                    { icon: 'pilcrow', label: t('ui.timetable.keyWordsBar'), detail: t('ui.timetable.keyWordsBarDetail') },
                    { icon: 'message-circle-question', label: t('ui.timetable.keyQueries'), detail: t('ui.timetable.keyQueriesDetail') },
                    { icon: 'file-up', label: t('ui.timetable.keyPromote'), detail: t('ui.timetable.keyPromoteDetail') },
                ],
            },
            {
                title: t('ui.timetable.keyClicks'),
                rows: [
                    { icon: 'mouse-pointer-click', label: t('ui.timetable.keyClick'), detail: t('ui.timetable.keyClickDetail') },
                    { icon: 'command', label: Platform.isMacOS ? t('ui.timetable.keyModClickMac') : t('ui.timetable.keyModClick'), detail: t('ui.timetable.keyModClickDetail') },
                    { icon: 'arrow-big-up', label: t('ui.timetable.keyShiftClick'), detail: t('ui.timetable.keyShiftClickDetail') },
                    { icon: 'mouse', label: t('ui.timetable.keyRightClick'), detail: t('ui.timetable.keyRightClickDetail') },
                    { icon: 'palette', label: t('ui.timetable.keyColorKey'), detail: t('ui.timetable.keyColorKeyDetail') },
                    { icon: 'chevron-down', label: t('ui.timetable.keyPick'), detail: t('ui.timetable.keyPickDetail') },
                    { icon: 'square-check', label: t('ui.timetable.keyCheckboxes'), detail: t('ui.timetable.keyCheckboxesDetail') },
                    { icon: 'square-mouse-pointer', label: t('ui.timetable.keyHover'), detail: t('ui.timetable.keyHoverDetail') },
                    { icon: 'text-select', label: t('ui.timetable.keyShiftHover'), detail: t('ui.timetable.keyShiftHoverDetail') },
                ],
            },
            {
                title: t('ui.timetable.keyCorner'),
                rows: [
                    { icon: 'plus', label: t('ui.timetable.keyNewSketch'), detail: t('ui.timetable.keyNewSketchDetail') },
                    { icon: 'scan-eye', label: t('ui.timetable.keyLens'), detail: t('ui.timetable.keyLensDetail') },
                    { icon: modeIcon(this.modeState().mode), label: t('ui.timetable.keyMode'), detail: t('ui.timetable.keyModeDetail') },
                ],
            },
        ];
    }

    /** What the mode the table follows changes in it; plain Narrative changes nothing to explain. */
    private keyModeSection(state: TimelineModeState): LegendSection | null {
        const title = modeName(state.mode);
        if (state.mode === 'narrative' && state.runtime) {
            return { title, rows: [{ icon: 'timer', label: t('ui.timetable.colRunningTime'), detail: t('ui.timetable.keyRunningDetail') }] };
        }
        if (state.mode === 'chronologue') {
            const rows = [{ icon: 'calendar-days', label: t('ui.timetable.keyDayDividers'), detail: t('ui.timetable.keyDayDividersDetail') }];
            if (state.shift) rows.push({ icon: 'arrow-left-right', label: t('ui.timetable.colGap'), detail: t('ui.timetable.keyGapDetail') });
            if (state.alt) rows.push({ icon: 'orbit', label: t('ui.timetable.keyAlt'), detail: t('ui.timetable.keyAltDetail') });
            return { title, rows };
        }
        if (state.mode === 'progress') {
            return {
                title,
                rows: [
                    { icon: 'gauge', label: t('ui.timetable.keyActHeader'), detail: t('ui.timetable.keyActHeaderDetail') },
                    { icon: 'calendar-x', label: t('ui.timetable.keyOverdue'), detail: t('ui.timetable.keyOverdueDetail') },
                ],
            };
        }
        if (state.mode === 'gossamer') {
            return {
                title,
                rows: [
                    { icon: 'activity', label: t('ui.timetable.keyBeatsForward'), detail: t('ui.timetable.keyBeatsForwardDetail') },
                    { swatch: { fill: 'var(--background-modifier-hover)', stroke: 'var(--background-modifier-border)', text: '72', textColor: 'var(--text-normal)' }, label: t('ui.timetable.keyScore'), detail: t('ui.timetable.keyScoreDetail') },
                ],
            };
        }
        return null;
    }

    /** An empty table has no header row, so + New sketch sits above the message. */
    private renderNewSketchToolbar(): void {
        const toolbar = this.rootEl.createDiv({ cls: 'ert-timetable__toolbar' });
        const button = toolbar.createEl('button', { cls: 'ert-timetable__new-sketch' });
        setIcon(button.createSpan({ cls: 'ert-timetable__new-sketch-icon' }), 'plus');
        button.createSpan({ text: t('ui.timetable.newSketch') });
    }

    private defaultLayout?: TimetableLayout;
    private currentLayout(): TimetableLayout {
        const leaf = this.tableLeaf();
        if (leaf) {
            const state = designerSession(leaf);
            if (state.outlinePath && state.outlinePath === this.tableFile()?.path) return 'outline';
        }
        return this.savedLayout();
    }

    /** The Base's own layout, without the Book Designer's temporary Outline. */
    private savedLayout(): TimetableLayout {
        this.defaultLayout ??= this.tableLeaf() ? layoutMemory(this.plugin.app).layout : 'table';
        return resolveLayout(this.config.get('outline'), this.config.get('panels'), this.defaultLayout);
    }

    /** Switch the presentation while retaining the same Bases view and filters. */
    public setLayout(layout: TimetableLayout): void {
        const leaf = this.tableLeaf();
        if (leaf) designerSession(leaf).outlinePath = undefined;
        this.config.set('outline', layout === 'outline');
        this.config.set('panels', layout === 'panels');
        this.render();
    }

    /**
     * A sort set in Bases takes over from the mode's order (buildGroups,
     * chronologueContext) and pauses the scene drag. Nothing else on screen
     * says so, so a line beside Mode names the sort and offers to clear it.
     */
    private renderSortNotice(parent: HTMLElement, sort: BasesSortConfig[], state: TimelineModeState): void {
        const fields = sort.map(entry => this.config.getDisplayName(entry.property)).join(', ');
        const notice = parent.createSpan({ cls: 'ert-timetable-panels__sort-notice' });
        setIcon(notice.createSpan({ attr: { 'aria-hidden': 'true' } }), 'arrow-down-up');
        const text = notice.createSpan({ text: t('ui.timetable.sortNotice', { fields, mode: modeName(state.mode) }) });
        tooltip(text, sortNoticeHelpKeys(state, getTimelineScope(this.plugin.settings)).map(key => t(key)).join(' '), 'bottom');
        const clear = notice.createEl('button', { cls: 'ert-timetable-panels__sort-clear', text: t('ui.timetable.clearSort'), attr: { type: 'button' } });
        tooltip(clear, t('ui.timetable.clearSortHelp', { mode: modeName(state.mode) }), 'bottom');
        this.panelEvents?.registerDomEvent(clear, 'click', () => this.clearSort(state));
    }

    /** Remove this view's sort, so its rows return to the mode's order. */
    private clearSort(state: TimelineModeState): void {
        if (this.panelEditing) return;
        this.config.set('sort', null);
        // Say so plainly if Obsidian kept the sort, rather than redraw as if it were gone.
        if (this.config.getSort().length > 0) {
            new Notice(t('ui.timetable.clearSortFailed'), 8000);
            return;
        }
        new Notice(t('ui.timetable.sortCleared', { mode: modeName(state.mode) }));
        this.render();
    }

    private showLayoutMenu(button: HTMLButtonElement, menu: Menu): void {
        const rect = button.getBoundingClientRect();
        button.setAttr('aria-expanded', 'true');
        menu.onHide(() => button.setAttr('aria-expanded', 'false'));
        menu.showAtPosition({ x: rect.left, y: rect.bottom }, button.ownerDocument);
    }

    private openCanvasMenu(button: HTMLButtonElement): void {
        if (this.panelEditing) return;
        const ids = this.bookIdsInView();
        const bookId = ids.length === 1 ? ids[0] : ids.length === 0 && getTimelineScope(this.plugin.settings) === 'book' ? getActiveBook(this.plugin.settings)?.id : undefined;
        const book = this.plugin.settings.books.find(candidate => candidate.id === bookId);
        const candidates = book ? bookStoryMaps(this.plugin.app.vault.getFiles(), book) : [];
        const openPaths = new Set(this.plugin.app.workspace.getLeavesOfType('canvas').map(leaf => (leaf.view as { file?: TFile }).file?.path));
        const match = book ? preferredStoryMap(candidates, openPaths, book) : undefined;
        const { app } = this.plugin;
        const source = this.tableFile()?.path;
        // The Book Designer's Outline is temporary; never make it the remembered layout.
        const layout = this.savedLayout();
        const show = async (file: TFile) => {
            await showCanvas(app, file);
            if (source) rememberLayout(app, { layout, source, canvas: file.path });
        };
        const open = (file: TFile | null): void => {
            if (file) void show(file).catch(error => new Notice(t('ui.timetable.outlineWorkspaceOpenFailed', { message: String(error) }), 8000));
            else new SubplotCanvasModal(app, this.plugin, bookId, show).open();
        };
        const menu = new Menu().setUseNativeMenu(false);
        menu.addItem(item => item.setTitle(t('ui.timetable.canvasMapOpen')).setIcon('folder-open').onClick(() => {
            if (match) open(match);
            else if (book && candidates.length === 0) open(null);
            else new CanvasWorkspacePicker(this.plugin.app, open, candidates.length ? candidates : undefined).open();
        }));
        menu.addItem(item => item.setTitle(t('ui.timetable.canvasMapChoose')).setIcon('files').onClick(() => new CanvasWorkspacePicker(this.plugin.app, open).open()));
        menu.addSeparator();
        menu.addItem(item => item.setTitle(t('ui.timetable.canvasMapCreateAnother')).setIcon('plus').onClick(() => open(null)));
        this.showLayoutMenu(button, menu);
    }

    private renderLayoutSwitch(state: TimelineModeState): void {
        const toolbar = this.rootEl.createDiv({ cls: 'ert-timetable-panels__toolbar' });
        const current = this.currentLayout();
        const layouts = [
            ['table', t('ui.timetable.layoutTable'), 'table-2'],
            ['panels', t('ui.timetable.layoutPanels'), 'layout-grid'],
            ['outline', t('ui.timetable.layoutOutline'), 'list-tree'],
        ] as const;
        const [, label, icon] = layouts.find(([layout]) => layout === current) ?? layouts[0];
        const button = toolbar.createEl('button', { cls: 'ert-timetable-panels__view-switch mod-cta',
            attr: { type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false' } });
        setIcon(button.createSpan({ attr: { 'aria-hidden': 'true' } }), icon);
        button.createSpan({ text: label });
        setIcon(button.createSpan({ attr: { 'aria-hidden': 'true' } }), 'chevron-down');
        setAccessibleLabel(button, t('ui.timetable.radialViewName') + ' · ' + label);
        setTooltip(button, t('ui.timetable.radialViewName'));
        this.panelEvents?.registerDomEvent(button, 'click', () => {
            if (this.panelEditing) return;
            const menu = new Menu().setUseNativeMenu(false);
            for (const [layout, title, glyph] of layouts) {
                menu.addItem(item => item.setTitle(title).setIcon(glyph).setChecked(current === layout).onClick(() => {
                    if (this.panelEditing) return;
                    this.setLayout(layout);
                    rememberLayout(this.plugin.app, { layout });
                    if (layout === 'outline') this.resetOutlineScroll();
                }));
            }
            menu.addSeparator();
            menu.addItem(item => item.setTitle(t('ui.subplotCanvas.toolbarLabel') + '…').setIcon('layout-dashboard')
                .onClick(() => this.openCanvasMenu(button)));
            this.showLayoutMenu(button, menu);
        });
        if (this.panelEvents && this.plugin.designerStore && this.plugin.markerStore) {
            const booksInTable = this.bookIdsInView();
            const panel = this.panelEvents.addChild(new DesignerPanel(this.plugin, this.rootEl,
                current,
                booksInTable.length === 1 ? booksInTable[0] : !booksInTable.length
                    ? Object.entries(this.plugin.settings.timetableFiles || {}).find(([,f]) => f.path === this.tableFile()?.path)?.[0]
                    : undefined,
                () => Boolean(this.panelEditing || [...this.drawers.values()].some(drawer => drawer.isEditing()))));
            panel.mount(toolbar);
        }
        this.clearBasesHeaderControls();
        const baseContainer = this.rootEl.closest('.bases-view')?.parentElement;
        const viewSelector = baseContainer?.querySelector<HTMLElement>(':scope > .bases-header .bases-toolbar-views-menu');
        const basesHelp = toolbar.createEl('button', { cls: 'ert-timetable__bases-help', attr: { type: 'button', 'aria-haspopup': 'menu' } });
        if (viewSelector?.parentElement) {
            const caption = viewSelector.parentElement.createSpan({ cls: 'ert-timetable__bases-caption', text: t('ui.timetable.basesSavedViews') });
            viewSelector.before(caption);
            viewSelector.after(basesHelp);
            this.basesHeaderControls = [caption, basesHelp];
        }
        setIcon(basesHelp, 'circle-help');
        setAccessibleLabel(basesHelp, t('ui.timetable.basesHelpTitle'));
        setTooltip(basesHelp, t('ui.timetable.basesHelp'));
        this.panelEvents?.registerDomEvent(basesHelp, 'click', () => {
            const menu = new Menu().setUseNativeMenu(false);
            menu.addItem(item => item.setTitle(t('ui.timetable.basesHelp')).setDisabled(true));
            const rect = basesHelp.getBoundingClientRect();
            menu.showAtPosition({ x: rect.left, y: rect.bottom }, basesHelp.ownerDocument);
        });
        const books = this.plugin.settings.books;
        if (books.length) {
            const ids = this.bookIdsInView();
            const shownBook = ids.length === 1 ? ids[0] : ids.length === 0 && getTimelineScope(this.plugin.settings) === 'book' ? getActiveBook(this.plugin.settings)?.id : undefined;
            const currentBook = books.find(book => book.id === shownBook);
            const bookName = currentBook ? currentBook.title?.trim() || currentBook.sourceFolder : '';
            const label = bookName ? t('ui.timetable.currentBook', { book: bookName }) : t('ui.timetable.chooseBook');
            const bookControl = toolbar.createEl('button', { cls: 'ert-timetable__book-selector', attr: { type: 'button', 'aria-haspopup': 'menu' } });
            setIcon(bookControl.createSpan({ attr: { 'aria-hidden': 'true' } }), 'book');
            if (!bookName) bookControl.createSpan({ text: t('ui.timetable.chooseBook') });
            setIcon(bookControl.createSpan({ attr: { 'aria-hidden': 'true' } }), 'chevron-down');
            setAccessibleLabel(bookControl, label);
            setTooltip(bookControl, label);
            this.panelEvents?.registerDomEvent(bookControl, 'click', () => {
                if (this.panelEditing) return;
                const menu = new Menu().setUseNativeMenu(false);
                menu.addItem(item => item.setTitle(label).setDisabled(true));
                menu.addSeparator();
                for (const book of books) menu.addItem(item => item.setTitle(book.title?.trim() || book.sourceFolder).setChecked(book.id === shownBook).onClick(() => {
                    bookControl.disabled = true;
                    void this.plugin.selectTimetableBook(book.id, this.rootEl, current, ids.length === 1 ? ids[0] : undefined).finally(() => {
                        if (this.rootEl.isConnected) this.render();
                    });
                }));
                const rect = bookControl.getBoundingClientRect();
                menu.showAtPosition({ x: rect.left, y: rect.bottom }, bookControl.ownerDocument);
            });
        }
        const workspace = toolbar.createEl('button', { cls: 'ert-outline-workspace-button', attr: { type: 'button', 'aria-haspopup': 'menu' } });
        toolbar.prepend(workspace);
        setIcon(workspace.createSpan(), 'panels-left-right');
        workspace.createSpan({ text: t('ui.timetable.outlineWorkspace') });
        setIcon(workspace.createSpan({ cls: 'ert-outline-workspace-button__caret', attr: { 'aria-hidden': 'true' } }), 'chevron-down');
        this.panelEvents?.registerDomEvent(workspace, 'click', () => {
            const menu = new Menu().setUseNativeMenu(false);
            for (const [direction, timeline, label, icon] of [['vertical', false, t('ui.timetable.outlineWorkspaceBeside'), 'columns-2'], ['horizontal', false, t('ui.timetable.outlineWorkspaceBelow'), 'rows-2'], ['horizontal', true, t('ui.timetable.outlineWorkspaceTimeline'), 'rt-workspace-timeline']] as const) {
                menu.addItem(item => item.setTitle(label).setIcon(icon).onClick(() => {
                    if (this.panelEditing) return;
                    void this.openMainReferenceWorkspace(direction, timeline);
                }));
            }
            menu.addItem(item => item.setTitle(t('ui.timetable.canvasWorkspaceBelow')).setIcon('rows-2').onClick(() => {
                if (this.panelEditing) return;
                const table = this.tableLeaf();
                if (!table) return;
                const open = async (file: TFile) => {
                    const reference = currentOutlineReference(this.plugin.app.workspace, table);
                    if (reference) rememberOutlineReference(this.plugin.app.workspace, reference);
                    this.setLayout('table');
                    await applyMainWorkspace(this.plugin.app.workspace, table, file, 'canvas');
                };
                const ids = this.bookIdsInView();
                const bookId = ids.length === 1 ? ids[0] : ids.length === 0 && getTimelineScope(this.plugin.settings) === 'book' ? getActiveBook(this.plugin.settings)?.id : undefined;
                const book = this.plugin.settings.books.find(candidate => candidate.id === bookId);
                const candidates = book ? bookStoryMaps(this.plugin.app.vault.getFiles(), book) : undefined;
                const openPaths = new Set(this.plugin.app.workspace.getLeavesOfType('canvas').map(leaf => (leaf.view as { file?: TFile }).file?.path));
                const match = book && candidates ? preferredStoryMap(candidates, openPaths, book) : undefined;
                const choose = (file: TFile | null) => {
                    if (file) void open(file).catch(error => new Notice(t('ui.timetable.outlineWorkspaceOpenFailed', { message: error instanceof Error ? error.message : String(error) }), 8000));
                    else new SubplotCanvasModal(this.plugin.app, this.plugin, bookId, open).open();
                };
                if (match) choose(match);
                else if (book && candidates?.length === 0) choose(null);
                else new CanvasWorkspacePicker(this.plugin.app, choose, candidates).open();
            }));
            const rect = workspace.getBoundingClientRect();
            menu.showAtPosition({ x: rect.left, y: rect.bottom }, workspace.ownerDocument);
        });
        const outlineMode = current === 'outline';
        const modeGroup = toolbar.createDiv({ cls: 'ert-timetable-panels__mode-group' });
        const modeLabel = modeGroup.createEl('button', { cls: 'ert-timetable-panels__mode-label ert-timetable__mode', attr: { type: 'button', 'aria-haspopup': 'menu' } });
        setIcon(modeLabel.createSpan({ attr: { 'aria-hidden': 'true' } }), this.modePin !== null ? 'lock' : 'rt-circle-letter-o');
        modeLabel.createSpan({ cls: 'ert-timetable-panels__mode-caption', text: t('ui.timetable.modeCaption') });
        modeLabel.createSpan({ text: modeName(state.mode) });
        setIcon(modeLabel.createSpan({ attr: { 'aria-hidden': 'true' } }), 'chevron-down');
        const modeHelp = outlineMode ? `${this.modeTooltip(state)}. ${t('ui.timetable.outlineNarrativeOrder')}` : this.modeTooltip(state);
        setAccessibleLabel(modeLabel, modeHelp);
        tooltip(modeLabel, modeHelp, 'bottom');
        if (outlineMode && state.mode !== 'narrative') {
            const order = modeGroup.createSpan({ cls: 'ert-timetable-panels__outline-order', text: `${t('ui.timetable.layoutOutline')}: ${modeName('narrative')}` });
            tooltip(order, t('ui.timetable.outlineNarrativeOrder'), 'bottom');
        }
        const sort = this.config.getSort();
        if (sort.length > 0) {
            this.renderSortNotice(modeGroup, sort, outlineMode ? { mode: 'narrative', shift: false, alt: false, runtime: false } : state);
        }
        if (current !== 'table') {
            this.renderCorner(toolbar);
        }
        if (current === 'panels') {
            // The card image settings are shared with Canvas (storyCardImages); only the panel size is this view's own.
            const panelOptions = toolbar.createDiv({ cls: 'ert-timetable-panels__options' });
            const images = storyCardImages(this.plugin.settings);
            const choice = <T extends string>(cls: string, text: string, label: string, choices: Array<[T, string]>, value: T, change: (value: T) => void) => {
                const select = panelOptions.createEl('label', { cls, text }).createEl('select');
                setAccessibleLabel(select, label);
                for (const [option, optionLabel] of choices) select.createEl('option', { value: option, text: optionLabel });
                select.value = value;
                this.panelEvents?.registerDomEvent(select, 'change', () => {
                    const picked = choices.find(([option]) => option === select.value);
                    if (picked) change(picked[0]);
                });
            };
            const save = (change: Parameters<typeof saveStoryCardImages>[1]) => { void saveStoryCardImages(this.plugin, change); };
            choice('ert-timetable-panels__image-choice', t('ui.timetable.panelImage'), t('ui.timetable.panelImageLabel'), combinationChoices(), images.combination, combination => save({ combination }));
            if (images.combination === 'layered') choice('ert-timetable-panels__image-choice', t('ui.timetable.placeTextBacking'), t('ui.timetable.placeTextBacking'), backingChoices(), images.backing, backing => save({ backing }));
            choice('ert-timetable-panels__image-choice', t('ui.timetable.storyImageStrategy'), t('ui.timetable.storyImageStrategy'), strategyChoices(), storyImageStrategy(this.plugin.settings), strategy => { void saveStoryImageStrategy(this.plugin, strategy); });
            choice('ert-timetable-panels__image-choice', t('ui.timetable.panelFit'), t('ui.timetable.panelFit'), fitChoices(), images.fit, fit => save({ fit }));
            choice('ert-timetable-panels__image-choice', t('ui.timetable.portraitShape'), t('ui.timetable.portraitShape'), shapeChoices(), images.portraitShape, portraitShape => save({ portraitShape }));
            choice('ert-timetable-panels__size', t('ui.timetable.panelSize'), t('ui.timetable.panelSize'), this.panelSizeChoices(), this.panelSize(), size => { this.config.set('panelSize', size); this.render(); });
        }
        const options = toolbar.querySelector<HTMLElement>('.ert-timetable-panels__options');
        if (options) {
            const button = toolbar.createEl('button', { cls: 'ert-timetable__panel-options-menu', attr: { type: 'button', 'aria-haspopup': 'menu' } });
            setIcon(button.createSpan(), 'image');
            setAccessibleLabel(button, t('ui.timetable.imageSettings'));
            setTooltip(button, t('ui.timetable.imageSettings'));
            this.panelEvents?.registerDomEvent(button, 'click', () => {
                // The same groups as the Canvas card menu, then this view's panel size.
                const menu = new Menu().setUseNativeMenu(false);
                addStoryCardImageMenu(menu, this.plugin);
                const size = this.panelSize();
                addMenuChoices(menu, t('ui.timetable.panelSize'), this.panelSizeChoices().map(([value, label]) => ({
                    label, checked: size === value, run: () => { this.config.set('panelSize', value); this.render(); },
                })));
                const rect = button.getBoundingClientRect();
                menu.showAtPosition({ x: rect.left, y: rect.bottom }, button.ownerDocument);
            });
        }
        const updateCompact = () => {
            const width = this.rootEl.clientWidth;
            this.rootEl.toggleClass('ert-timetable--compact', width > 0 && width < 1350);
            this.rootEl.toggleClass('ert-timetable--compact-options', width > 0 && width < 2100);
        };
        updateCompact();
        const compactObserver = new ResizeObserver(updateCompact);
        compactObserver.observe(this.rootEl);
        this.panelEvents?.register(() => compactObserver.disconnect());
        const updateHeight = () => this.rootEl.setCssProps({ '--ert-timetable-switch-height': `${toolbar.offsetHeight}px` });
        updateHeight();
        const observer = new ResizeObserver(updateHeight);
        observer.observe(toolbar);
        this.panelEvents?.register(() => observer.disconnect());
    }

    private clearBasesHeaderControls(): void {
        this.basesHeaderControls.forEach(element => element.remove());
        this.basesHeaderControls = [];
    }

    /** Discover book outlines and retain explicit links without changing their notes. */
    private renderOutlineDocuments(items: TableItem[]): void {
        const { app, settings } = this.plugin;
        this.outlineItems = items;
        const viewBookIds = this.bookIdsInView();
        const bookId = this.singleBook(items) ?? (viewBookIds.length === 1 ? viewBookIds[0] : viewBookIds.length === 0 && getTimelineScope(settings) === 'book' ? getActiveBook(settings)?.id : undefined);
        const book = settings.books.find(candidate => candidate.id === bookId);
        if (this.outlineInsertionAct && this.outlineInsertionAct.bookId !== bookId) this.outlineInsertionAct = null;
        const stored = this.config.get('outlineReferences');
        const references = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored as Record<string, unknown> : {};
        const attached = bookId && Array.isArray(references[bookId]) ? (references[bookId] as unknown[]).filter((path): path is string => typeof path === 'string') : [];
        const notes = book?.sourceFolder ? app.vault.getMarkdownFiles().filter(file => getBookIdForPath(settings.books, file.path) === bookId).map(file => ({
            path: file.path,
            bookId: getBookIdForPath(settings.books, file.path),
            className: readFrontmatterProperty(app.metadataCache.getFileCache(file)?.frontmatter, 'Class'),
        })) : [];
        const paths = outlineDocumentPaths(bookId, notes, attached);
        const files = paths.map(path => app.vault.getAbstractFileByPath(path)).filter((file): file is TFile => file instanceof TFile);
        const bar = this.rootEl.createDiv({ cls: 'ert-outline-documents' });
        const tray = bar.createDiv({ cls: 'ert-outline-documents__tray' });
        tray.toggleClass('is-empty', paths.length === 0);
        const picker = () => {
            if (!bookId) return;
            new OutlineDocumentPicker(app, file => {
                void this.attachOutlineReferences(bookId, [file], paths, []);
            }).open();
        };
        const content = tray.createDiv({ cls: 'ert-outline-documents__content' });
        const heading = content.createDiv({ cls: 'ert-outline-documents__heading' });
        setIcon(heading.createSpan({ cls: 'ert-outline-documents__drop-icon', attr: { 'aria-hidden': 'true' } }), 'folder-input');
        heading.createSpan({ cls: 'ert-outline-documents__label', text: t('ui.timetable.outlineDocuments') });
        if (bookId) {
            heading.createSpan({ cls: 'ert-outline-documents__drop-hint', text: t('ui.timetable.outlineDropOrBrowse') });
            tray.setAttr('role', 'group'); tray.setAttr('tabindex', '0');
            setAccessibleLabel(tray, t('ui.timetable.outlineDropOrBrowse'));
            this.panelEvents?.registerDomEvent(tray, 'click', (evt: MouseEvent) => { if (!evt.targetNode?.instanceOf(Element) || !evt.targetNode.closest('button')) picker(); });
            this.panelEvents?.registerDomEvent(tray, 'keydown', (evt: KeyboardEvent) => { if (evt.target === tray && (evt.key === 'Enter' || evt.key === ' ')) { evt.preventDefault(); picker(); } });
            this.attachOutlineDocumentDrop(tray, bookId, paths);
        }
        const shelf = content.createDiv({ cls: 'ert-outline-documents__shelf' });
        for (const file of files) {
            const card = shelf.createDiv({ cls: 'ert-outline-documents__card' });
            const open = card.createEl('button', { cls: 'ert-outline-documents__file' });
            const type = outlineReferenceType(readFrontmatterProperty(app.metadataCache.getFileCache(file)?.frontmatter, 'Class'));
            const types = {
                outline: { icon: 'list-tree', label: t('ui.timetable.layoutOutline') },
                scene: { icon: 'clapperboard', label: t('ui.timetable.outlineRefScene') },
                sketch: { icon: 'pencil', label: t('ui.timetable.panelSketch') },
                character: { icon: 'user-round', label: t('ui.timetable.panelImageCharacter') },
                place: { icon: 'map-pin', label: t('ui.timetable.panelImagePlace') },
                note: { icon: 'file-text', label: t('ui.timetable.outlineRefNote') },
            };
            setIcon(open.createSpan({ cls: 'ert-outline-documents__icon' }), types[type].icon);
            open.createSpan({ cls: 'ert-outline-documents__filename', text: file.basename });
            open.createSpan({ cls: 'ert-outline-documents__type', text: types[type].label });
            setTooltip(open, file.path);
            this.panelEvents?.registerDomEvent(open, 'click', () => { void this.openOutlineWorkspace(file); });
            if (book) {
                const convert = card.createEl('button', { cls: 'ert-outline-documents__convert clickable-icon', attr: { type: 'button' } });
                setIcon(convert, 'list-plus');
                setAccessibleLabel(convert, t('ui.timetable.outlineConvertLabel', { name: file.basename }));
                setTooltip(convert, t('ui.timetable.outlineConvertTooltip'));
                this.panelEvents?.registerDomEvent(convert, 'click', () => {
                    void app.vault.read(file).then(snapshot => new OutlineImportModal(app, this.plugin, book, file, snapshot).open())
                        .catch((error: unknown) => new Notice(t('ui.timetable.outlineSourceReadFailed', { message: error instanceof Error ? error.message : String(error) }), 8000));
                });
            }
            if (attached.includes(file.path)) {
                const remove = card.createEl('button', { cls: 'ert-outline-documents__remove clickable-icon' });
                setIcon(remove, 'x'); setTooltip(remove, t('ui.timetable.outlineUnlink'));
                this.panelEvents?.registerDomEvent(remove, 'click', () => {
                    if (!bookId) return;
                    this.config.set('outlineReferences', { ...references, [bookId]: attached.filter(path => path !== file.path) }); this.render();
                });
            }
        }
        for (const path of attached.filter(path => !app.vault.getAbstractFileByPath(path))) {
            shelf.createSpan({ cls: 'ert-outline-documents__label', text: t('ui.timetable.outlineMissing', { path }) });
            const remove = shelf.createEl('button', { cls: 'ert-outline-documents__remove clickable-icon' });
            setIcon(remove, 'x'); setTooltip(remove, t('ui.timetable.outlineUnlink'));
            this.panelEvents?.registerDomEvent(remove, 'click', () => {
                if (!bookId) return;
                this.config.set('outlineReferences', { ...references, [bookId]: attached.filter(item => item !== path) }); this.render();
            });
        }
        const tools = tray.createDiv({ cls: 'ert-outline-documents__tools' });
        if (bookId) {
            const add = tools.createEl('button', { cls: 'ert-outline-documents__tool clickable-icon', attr: { type: 'button' } });
            setIcon(add, 'file-plus-2'); setAccessibleLabel(add, t('ui.timetable.outlineAttach')); setTooltip(add, t('ui.timetable.outlineAttach'));
            this.panelEvents?.registerDomEvent(add, 'click', picker);
        }
        const target = items.find(item => item.row.path === this.outlineInsertionPath);
        const positionText = target
            ? t('ui.timetable.outlineInsertAfter', { name: displayName(target.row.basename) })
            : this.outlineInsertionAct
                ? t('ui.timetable.outlineInsertAtEnd', { act: this.actLabel(this.outlineInsertionAct.act) })
                : t('ui.timetable.outlineChooseInsertion');
        const position = bar.createDiv({ cls: 'ert-outline-documents__position', text: positionText });
        setIcon(position.createSpan({ cls: 'ert-outline-documents__position-icon' }), 'corner-down-right');
        const create = tools.createEl('button', { cls: 'ert-outline-documents__tool ert-outline-documents__create clickable-icon', attr: { type: 'button' } });
        setIcon(create, 'file-input'); setAccessibleLabel(create, t('ui.timetable.outlineAddSelection'));
        setTooltip(create, t('ui.timetable.outlineAddSelectionTooltip'));
        this.panelEvents?.registerDomEvent(create, 'mousedown', evt => evt.preventDefault());
        this.panelEvents?.registerDomEvent(create, 'click', () => { void this.createOutlineSelection(); });
        const beats = tools.createEl('button', { cls: 'ert-outline-documents__tool clickable-icon', attr: { type: 'button' } });
        const beatsLabel = this.config.get('outlineHideBeats') === true ? t('ui.timetable.outlineBeats') : t('ui.timetable.outlineHideBeats');
        setIcon(beats, 'list-music'); setAccessibleLabel(beats, beatsLabel); setTooltip(beats, beatsLabel);
        beats.setAttr('aria-pressed', String(this.config.get('outlineHideBeats') !== true));
        this.panelEvents?.registerDomEvent(beats, 'click', () => { this.config.set('outlineHideBeats', this.config.get('outlineHideBeats') !== true); this.render(); });
    }

    /** Accept only existing Markdown files from this vault, never import an external file. */
    private attachOutlineDocumentDrop(bar: HTMLElement, bookId: string, existing: string[]): void {
        const clear = () => bar.removeClass('is-drag-over');
        this.panelEvents?.registerDomEvent(bar, 'dragover', (event: DragEvent) => {
            if (this.draggedScene || this.draggedSketch || this.draggedBeat) return;
            event.preventDefault(); event.stopPropagation();
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
            bar.addClass('is-drag-over');
        });
        this.panelEvents?.registerDomEvent(bar, 'dragleave', (event: DragEvent) => {
            if (movesOutOf(bar, event)) clear();
        });
        this.panelEvents?.registerDomEvent(bar, 'drop', (event: DragEvent) => {
            if (this.draggedScene || this.draggedSketch || this.draggedBeat) return;
            event.preventDefault(); event.stopPropagation(); clear();
            const { app } = this.plugin;
            const files: TFile[] = [];
            const invalid = new Set<string>();
            const internal = internalDraggedFiles(app);
            for (const file of internal) {
                if (file instanceof TFile && file.extension.toLowerCase() === 'md' && app.vault.getAbstractFileByPath(file.path) === file) files.push(file);
                else if (file && typeof file === 'object' && 'path' in file && typeof file.path === 'string') invalid.add(file.path);
                else invalid.add('');
            }
            const transfer = event.dataTransfer;
            const links = `${transfer?.getData('text/plain') ?? ''}\n${transfer?.getData('text/uri-list') ?? ''}`; // SAFE: a drag without dataTransfer carries no link text
            for (const path of vaultDragPaths(links, app.vault.getName())) {
                const file = app.vault.getAbstractFileByPath(path) ?? app.vault.getAbstractFileByPath(`${path}.md`);
                if (file instanceof TFile && file.extension.toLowerCase() === 'md') files.push(file);
                else invalid.add(path);
            }
            if (!internal.length && transfer?.files.length) {
                for (const file of Array.from(transfer.files)) invalid.add(file.name);
            }
            if (!files.length && !invalid.size) invalid.add('');
            void this.attachOutlineReferences(bookId, files, existing, [...invalid]);
        });
    }

    private async attachOutlineReferences(bookId: string, files: TFile[], displayed: string[], invalid: string[]): Promise<void> {
        const { app } = this.plugin;
        const planned = planOutlineReferences(files.map(file => file.path), displayed);
        const scenes = planned.add.filter(path => this.outlineItems.some(item => item.row.path === path && item.row.kind === 'scene'));
        let add = planned.add;
        if (scenes.length) {
            const accepted = await confirmWithErtModal(app, {
                title: t('ui.timetable.outlineAlreadyListedTitle'),
                message: t('ui.timetable.outlineAlreadyListedMessage', { names: scenes.map(path => app.vault.getFileByPath(path)?.basename ?? path).join(', ') }),
                confirmText: t('ui.timetable.outlineAttachAnyway'), cancelText: t('ui.timetable.outlineSkip'),
            });
            if (!accepted) add = add.filter(path => !scenes.includes(path));
        }
        const stored = this.config.get('outlineReferences');
        const references = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored as Record<string, unknown> : {};
        const current = Array.isArray(references[bookId]) ? (references[bookId] as unknown[]).filter((path): path is string => typeof path === 'string') : [];
        const stillNew = add.filter(path => !current.includes(path) && !!app.vault.getFileByPath(path));
        if (stillNew.length) {
            this.config.set('outlineReferences', { ...references, [bookId]: [...current, ...stillNew] });
            this.render();
        }
        const named = (message: string, paths: string[]) => {
            const names = paths.filter(Boolean).map(path => app.vault.getFileByPath(path)?.basename ?? path);
            return names.length ? `${message} (${names.join(', ')})` : message;
        };
        const messages = [
            stillNew.length ? named(t('ui.timetable.outlineAddedCount', { count: stillNew.length }), stillNew) : '',
            planned.duplicates.length ? named(t('ui.timetable.outlineDuplicateCount', { count: planned.duplicates.length }), planned.duplicates) : '',
            invalid.length ? named(t('ui.timetable.outlineUnsupportedCount', { count: invalid.length }), invalid) : '',
        ].filter(Boolean);
        if (messages.length) new Notice(messages.join('\n'), 7000);
    }

    /** Open a dedicated adjacent pane without replacing an existing note. */
    public setWorkspaceReference(leaf: WorkspaceLeaf, direction: 'vertical' | 'horizontal'): void {
        this.outlineWorkspacePane = leaf;
        this.outlineWorkspaceDirection = direction;
    }

    private async openMainReferenceWorkspace(direction: 'vertical' | 'horizontal', timeline: boolean): Promise<void> {
        const workspace = this.plugin.app.workspace;
        const table = this.tableLeaf();
        if (!table) return;
        const previous = rememberedOutlineReference(workspace);
        const bookIds = this.bookIdsInView();
        const previousBookId = previous && getBookIdForPath(this.plugin.settings.books, previous.path);
        const saved = previous && (bookIds.length !== 1 || previousBookId === bookIds[0]) ? this.plugin.app.vault.getFileByPath(previous.path) : null;
        const file = currentOutlineReference(workspace, table) ?? saved ?? this.findWorkspaceTarget();
        if (!file) { new Notice(t('ui.timetable.outlineWorkspaceNeedsNote')); return; }
        try {
            const result = await applyMainWorkspace(workspace, table, file, timeline ? 'timeline' : direction === 'vertical' ? 'beside' : 'below');
            rememberOutlineReference(workspace, file);
            const wheel = timeline ? workspace.getLeavesOfType('radial-timeline').find(leaf => leaf.getRoot() === workspace.rootSplit) ?? null : null;
            adoptOutlineReference(result.table, result.reference, file, direction, wheel);
            timetableInElement(result.table.view.containerEl)?.setWorkspaceReference?.(result.reference, direction);
        } catch (error) {
            new Notice(t('ui.timetable.outlineWorkspaceOpenFailed', { message: error instanceof Error ? error.message : String(error) }), 8000);
        }
    }

    private async openOutlineWorkspace(selected?: TFile, direction = this.outlineWorkspaceDirection, timelineLayout?: boolean): Promise<void> {
        const table = this.plugin.app.workspace.getLeavesOfType('bases').find(leaf => leaf.view.containerEl.contains(this.rootEl));
        if (!table) return;
        const file = selected ?? currentOutlineReference(this.plugin.app.workspace, table) ?? this.findWorkspaceTarget();
        if (!file) { new Notice(t('ui.timetable.outlineWorkspaceNeedsNote')); return; }
        try {
            this.outlineWorkspacePane = await openOutlineReference(this.plugin.app.workspace, table, file, direction, timelineLayout);
            this.outlineWorkspaceDirection = direction;
            if (this.currentLayout() === 'outline') this.resetOutlineScroll();
        } catch (error) {
            new Notice(t('ui.timetable.outlineWorkspaceOpenFailed', { message: error instanceof Error ? error.message : String(error) }), 8000);
        }
    }

    private findWorkspaceTarget(): TFile | null {
        const { app, settings } = this.plugin;
        const items = this.buildGroups().flatMap(group => group.items);
        const viewBookIds = this.bookIdsInView();
        const bookId = this.singleBook(items) ?? (viewBookIds.length === 1 ? viewBookIds[0] : viewBookIds.length === 0 && getTimelineScope(settings) === 'book' ? getActiveBook(settings)?.id : undefined);
        const stored = this.config.get('outlineReferences');
        const refs = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored as Record<string, unknown> : {};
        const attached = bookId && Array.isArray(refs[bookId]) ? (refs[bookId] as unknown[]).filter((path): path is string => typeof path === 'string') : [];
        const notes = bookId ? app.vault.getMarkdownFiles().filter(file => getBookIdForPath(settings.books, file.path) === bookId).map(file => ({
            path: file.path, bookId, className: readFrontmatterProperty(app.metadataCache.getFileCache(file)?.frontmatter, 'Class'),
        })) : [];
        const firstReference = outlineDocumentPaths(bookId, notes, attached).map(path => app.vault.getAbstractFileByPath(path)).find((file): file is TFile => file instanceof TFile);
        return firstReference ?? items.find(item => item.row.kind === 'scene' || item.row.kind === 'sketch')?.entry.file ?? null;
    }

    private resetOutlineScroll(): void {
        const stop = this.tableLeaf()?.view.containerEl;
        let el: HTMLElement | null = this.rootEl.parentElement;
        while (el && el !== stop) { el.scrollLeft = 0; el = el.parentElement; }
    }

    private async openOutlineFile(file: TFile, evt?: MouseEvent): Promise<void> {
        await openFromTimetable(this.plugin.app, file, evt, this.rootEl);
    }

    private outlineSelectedText(view: MarkdownView): string {
        const selection = view.containerEl.ownerDocument.getSelection();
        const inPane = selection?.anchorNode && selection.focusNode && view.containerEl.contains(selection.anchorNode) && view.containerEl.contains(selection.focusNode);
        return view.getMode() === 'source' ? view.editor.getSelection() : inPane ? selection.toString() : '';
    }

    private async createOutlineSelection(): Promise<void> {
        const view = this.outlineWorkspacePane?.view;
        if (!(view instanceof MarkdownView) || !view.file) { new Notice(t('ui.timetable.outlineNeedsReference')); return; }
        const text = this.outlineSelectedText(view);
        if (!text.trim()) { new Notice(t('ui.timetable.outlineNeedsSelection')); return; }
        const destination = this.outlineInsertionPath ?? this.outlineInsertionAct;
        if (!destination) { new Notice(t('ui.timetable.outlineNeedsInsertion')); return; }
        await this.createOutlineSketch(text, view.file.path, destination);
    }

    private async createOutlineSketch(text: string, sourcePath: string, destination: string | { act: number; bookId: string }): Promise<void> {
        const target = typeof destination === 'string' ? this.outlineItems.find(item => item.row.path === destination) : null;
        if (typeof destination === 'string' && !target) { new Notice(t('ui.timetable.outlineNeedsInsertion')); return; }
        const bookId = typeof destination === 'string' ? getBookIdForPath(this.plugin.settings.books, destination) : destination.bookId;
        const book = this.sketchBook(bookId);
        // Placement must account for notes hidden by Bases filters, too.
        const allBookItems = bookId ? bookPlacementItems(this.plugin, bookId) : [];
        const plan = typeof destination === 'string' ? planOutlineInsertion(allBookItems, destination) : planOutlineActInsertion(allBookItems, destination.act);
        if (!book?.sourceFolder || !plan) {
            new Notice(typeof destination === 'string'
                ? t('ui.timetable.outlinePositionUnsafe')
                : t('ui.timetable.outlineActEndUnordered'), 8000);
            return;
        }
        const folder = normalizePath(book.sourceFolder);
        const name = t('ui.timetable.newSketchName');
        let path = `${folder}/${name}.md`;
        for (let counter = 2; this.plugin.app.vault.getAbstractFileByPath(path); counter++) path = `${folder}/${name} ${counter}.md`;
        const fm: Record<string, unknown> = { [authorKeyFor('Class', this.plugin.settings)]: 'Sketch', [authorKeyFor('Act', this.plugin.settings)]: plan.act, Source: `[[${sourcePath.replace(/\.md$/i, '')}]]` };
        try {
            const placed = await createSketchNote(this.plugin, path, `---\n${stringifyYaml(fm)}---\n\n${text}\n`, { after: plan.anchorId ?? undefined, order: plan.rank });
            new Notice(placed ? t('ui.timetable.outlineSketchAdded') : t('ui.timetable.sketchCreatedWithoutPlacement', { path }), placed ? 4000 : 0);
        } catch (error) {
            showWriteFailedNotice(error);
        }
    }

    private attachOutlineTextDrop(row: HTMLElement, target: string | { act: number; bookId: string }): void {
        row.setAttr(OUTLINE_TEXT_ROW_ATTRIBUTE, 'true');
        const clear = () => row.removeClass('ert-outline-text-drop');
        this.panelEvents?.registerDomEvent(row, 'dragover', (event: DragEvent) => {
            if (!this.draggedSelection() || this.draggedScene || this.draggedSketch || this.draggedBeat) return;
            event.preventDefault(); event.stopPropagation();
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
            row.addClass('ert-outline-text-drop');
        });
        this.panelEvents?.registerDomEvent(row, 'dragleave', (event: DragEvent) => {
            if (movesOutOf(row, event)) clear();
        });
        this.panelEvents?.registerDomEvent(row, 'drop', (event: DragEvent) => {
            const dragged = this.draggedSelection();
            if (!dragged || this.draggedScene || this.draggedSketch || this.draggedBeat) return;
            event.preventDefault(); event.stopPropagation(); clear();
            void this.createOutlineSketch(dragged.text, dragged.source.path, target);
        });
    }

    private renderPanels(groups: TableGroup[], mode: ModeContext, allItems: TableItem[]): void {
        const imageFiles = this.plugin.app.vault.getFiles();
        const imageSelections = storyCharacterSelections(this.plugin, imageFiles, this.plugin.settings.storyImageStrategy ?? 'distinctive'); // SAFE: Preserve the portrait selection used before this preference existed.
        const layout = this.rings ? buildRingLayout(this.rings.order, this.rings.own, this.palette(), allItems.map(item => item.row)) : null;
        const keep = new Set<string>();
        const list = this.rootEl.createDiv({ cls: 'ert-timetable-panels' });
        const outline = this.currentLayout() === 'outline';
        list.toggleClass('is-outline', outline);
        const size = this.config.get('panelSize');
        if (!outline && (size === 'small' || size === 'large')) list.addClass(`is-${size}`);
        for (const group of groups) {
            if (group.label) {
                const heading = list.createEl('h3', { cls: 'ert-timetable-panels__group' });
                heading.toggleClass('is-act', group.act !== undefined);
                if (outline) {
                    const toggle = heading.createEl('button', { text: `${this.outlineCollapsed.has(group.id) ? '▸' : '▾'} ${group.label}` });
                    toggle.setAttr('aria-expanded', String(!this.outlineCollapsed.has(group.id)));
                    this.panelEvents?.registerDomEvent(toggle, 'click', () => { if (this.outlineCollapsed.has(group.id)) this.outlineCollapsed.delete(group.id); else this.outlineCollapsed.add(group.id); this.render(); });
                } else heading.setText(group.label);
                if (group.act !== undefined) {
                    const viewBookIds = this.bookIdsInView();
                    const bookId = this.singleBook(group.items) ?? (group.items.length === 0 ? (viewBookIds.length === 1 ? viewBookIds[0] : viewBookIds.length === 0 ? getActiveBook(this.plugin.settings)?.id : undefined) : undefined);
                    this.attachSketchActDrop(heading, group.act, bookId, mode.state);
                    this.attachSceneActDrop(heading, group.act, bookId, mode.state);
                    if (outline && typeof group.act === 'number' && bookId) {
                        const act = group.act;
                        this.attachOutlineTextDrop(heading, { act, bookId });
                        const insert = heading.createEl('button', { cls: 'ert-outline-act-insert clickable-icon', attr: { type: 'button', 'aria-pressed': String(this.outlineInsertionAct?.act === act && this.outlineInsertionAct.bookId === bookId) } });
                        setIcon(insert, 'circle-plus');
                        const placeAtEnd = t('ui.timetable.outlinePlaceAtEnd', { group: group.label });
                        setAccessibleLabel(insert, placeAtEnd);
                        setTooltip(insert, placeAtEnd);
                        this.panelEvents?.registerDomEvent(insert, 'click', evt => { evt.stopPropagation(); this.outlineInsertionPath = null; this.outlineInsertionAct = { act, bookId }; this.render(); });
                    }
                    if (group.items.length === 0 && mode.state.mode === 'narrative') {
                        const placeholder = list.createDiv({ cls: 'ert-timetable-panels__empty-act', text: outline ? t('ui.timetable.outlineDropHere') : t('ui.timetable.emptyActDrop') });
                        this.attachSketchActDrop(placeholder, group.act, bookId, mode.state);
                        this.attachSceneActDrop(placeholder, group.act, bookId, mode.state);
                        if (outline && typeof group.act === 'number' && bookId) this.attachOutlineTextDrop(placeholder, { act: group.act, bookId });
                    }
                }
                if (typeof group.act === 'number') this.actDividerEls.set(group.act, heading);
                if (outline && this.outlineCollapsed.has(group.id)) continue;
            }
            const itemsByPath = new Map(group.items.map(item => [item.row.path, item]));
            const lines = mode.state.mode === 'chronologue'
                ? group.items.map(item => ({ type: 'row' as const, row: item.row }))
                : withActDividers(group.items.map(item => item.row));
            for (const line of lines) {
                if (line.type === 'act') {
                    const heading = list.createEl('h3', { cls: 'ert-timetable-panels__group is-act', text: this.actLabel(line.act) });
                    this.attachSketchActDrop(heading, line.act, this.singleBook(group.items), mode.state);
                    if (line.act !== null) this.actDividerEls.set(line.act, heading);
                    continue;
                }
                if (line.type !== 'row') continue;
                const item = itemsByPath.get(line.row.path);
                if (!item) continue;
                const { row, frontmatter, entry } = item;
                if (outline && !['scene', 'sketch', 'beat'].includes(row.kind)) continue;
                if (outline && row.kind === 'beat' && this.config.get('outlineHideBeats') === true) continue;
                const panel = list.createDiv({ cls: ['ert-timetable__row', 'ert-timetable-panels__panel', `is-${row.kind === 'otherClass' ? 'other-class' : row.kind}`] });
                if (!outline && row.kind !== 'scene') {
                    const noteClass = readFrontmatterProperty(frontmatter, 'Class');
                    const icon = row.kind === 'sketch' ? 'file-pen' : row.kind === 'beat' ? 'list-music' : typeof noteClass === 'string' && noteClass.toLowerCase() === 'outline' ? 'list-tree' : 'file-text';
                    setIcon(panel.createSpan({ cls: 'ert-timetable-panels__watermark', attr: { 'aria-hidden': 'true' } }), icon);
                }
                panel.dataset.path = row.path;
                this.rowEls.set(row.path, panel);
                this.rowItems.set(row.path, item);
                const characters = readFrontmatterProperty(frontmatter, authorKeyFor('Character', this.plugin.settings));
                const names = (Array.isArray(characters) ? characters : [characters]).filter((name): name is string => typeof name === 'string' && name.trim().length > 0);
                const people = this.characterDetails(row.path, names, imageFiles);
                const selectedSubject = storyImageChoice(this.plugin, row.path).character ?? imageSelections.get(row.path);
                const selectedIndex = selectedSubject ? names.findIndex(name => imageSubjectName(name) === selectedSubject) : -1;
                const selectedPerson = people[selectedIndex < 0 ? 0 : selectedIndex];
                const overrideImage = explicitCardImage(this.plugin, entry.file);
                const portrait = overrideImage ? this.plugin.app.vault.getResourcePath(overrideImage) : selectedPortrait(people, selectedIndex);
                const cardSettings = storyCardImages(this.plugin.settings);
                const imageMode = outline ? 'character' : cardSettings.combination;
                const location = (imageMode === 'place' || imageMode === 'combined' || imageMode === 'layered') && (row.kind === 'scene' || (row.kind === 'sketch' && !!storyImageChoice(this.plugin, row.path).placeImage)) ? panelPlaceImage(this.plugin.app, entry.file, frontmatter, authorKeyFor('Place', this.plugin.settings), imageFiles, storyImageChoice(this.plugin, row.path).placeImage) : null;
                const portraitPath = overrideImage?.path ?? selectedPerson?.imagePath;
                const shown = cardImages(imageMode, row.kind === 'sketch' ? 'sketch' : 'scene', {
                    character: portrait ? { url: portrait, path: portraitPath ?? undefined } : null,
                    place: location, hasCharacters: people.length > 0, chosen: !!overrideImage,
                });
                const panelImage = shown.cover?.url ?? null;
                const imagePath = shown.cover?.path;
                const imageFit = !outline && cardSettings.fit === 'fit' ? 'fit' : 'fill';
                const focus = storyImageFocus(this.plugin.settings, imagePath);
                // Center an image's focus point in its tile (a Fill crop); Fit shows the whole image.
                const frameImage = (image: HTMLImageElement, point: PanelFocus) => {
                    image.toggleClass('is-fit', imageFit === 'fit');
                    if (imageFit !== 'fill') return;
                    const position = () => {
                        const bounds = image.getBoundingClientRect();
                        const at = coverPosition(bounds.width, bounds.height, image.naturalWidth, image.naturalHeight, point);
                        image.setCssProps({ '--ert-image-x': `${at.x}px`, '--ert-image-y': `${at.y}px` });
                    };
                    this.panelEvents?.registerDomEvent(image, 'load', position);
                    const resize = new ResizeObserver(position);
                    resize.observe(image);
                    this.panelEvents?.register(() => resize.disconnect());
                    if (image.complete) position();
                };
                const editFocus = (url: string, path: string, point: PanelFocus) => new PanelFocusModal(this.plugin.app, url, point, value => { void saveStoryImageFocus(this.plugin, path, value); }).open();
                if (row.kind === 'scene') {
                    const fill = sceneNumberFill(frontmatter, this.plugin.settings, this.patternPrefix);
                    const stage = sceneVitals(frontmatter, this.plugin.settings, new Date()).stage;
                    const stageColors: Record<string, string> = this.plugin.settings.publishStageColors;
                    // Todo and Working portraits wear the stage color. Complete and Overdue wear their own, patterned or not.
                    const tile = readStatusTile(fill);
                    const color = !tile ? fill
                        : tile.status === 'Completed' || tile.status === 'Due' ? statusBase(tile.status, stageColors[stage], statusLooks(this.plugin.settings))
                            : stageColors[stage];
                    if (color) panel.setCssProps({ '--ert-timetable-portrait-color': color });
                }
                const sceneActions = !outline && row.kind === 'scene' ? panel.createDiv({ cls: 'ert-timetable-panels__scene-actions' }) : null;
                // A scene panel shows two buttons: Read scene, and a ⋯ menu that holds these image-focus actions.
                let frameCover: (() => void) | null = null;
                let framePlace: (() => void) | null = null;
                const backdropImage = sceneActions ? shown.backdrop : null;
                if (backdropImage) {
                    panel.addClass('has-place-background');
                    const backing = cardSettings.backing;
                    panel.setCssProps({ '--ert-place-text-opacity': backing === 'subtle' ? '68%' : backing === 'strong' ? '90%' : '78%' });
                    const backdrop = panel.createDiv({ cls: 'ert-timetable-panels__backdrop', attr: { 'aria-hidden': 'true' } });
                    const backdropEl = backdrop.createEl('img', { attr: { src: backdropImage.url, alt: '', draggable: 'false' } });
                    const placeFocus = storyImageFocus(this.plugin.settings, backdropImage.path);
                    backdropEl.setCssProps({ '--ert-place-focus-x': `${placeFocus.x * 100}%`, '--ert-place-focus-y': `${placeFocus.y * 100}%` });
                    this.panelEvents?.registerDomEvent(backdropEl, 'error', () => { backdrop.remove(); panel.removeClass('has-place-background'); });
                    const placePath = backdropImage.path;
                    if (placePath) framePlace = () => editFocus(backdropImage.url, placePath, placeFocus);
                }
                if (!outline && cardSettings.portraitShape === 'landscape') panel.addClass('has-landscape-portrait');
                const header = panel.createDiv({ cls: 'ert-timetable-panels__header' });
                let sceneNumberOnCover = false;
                if ((row.kind === 'scene' || row.kind === 'sketch') && (shown.showCover || (row.kind === 'scene' && !outline && size === 'small'))) {
                    const handle = row.kind === 'scene' ? this.attachSceneDrag(panel, header, row.path, mode.state) : null;
                    const cover = handle ?? header.createDiv();
                    cover.addClass('ert-timetable-panels__cover');
                    cover.toggleClass('is-missing', !panelImage);
                    const placeholder = cover.createSpan({ cls: 'ert-timetable-panels__cover-placeholder', attr: { 'aria-hidden': 'true' } });
                    setIcon(placeholder, shown.placeholderIcon);
                    if (panelImage) {
                        const image = cover.createEl('img', { cls: 'ert-timetable-panels__cover-image', attr: { alt: '', src: panelImage, draggable: 'false' } });
                        frameImage(image, focus);
                        if (location && shown.cover === location) setTooltip(image, describePlaceImage(location));
                        this.panelEvents?.registerDomEvent(image, 'error', () => cover.addClass('is-missing'));
                    }
                    if (!outline && size !== 'small' && row.kind === 'scene' && row.prefix) {
                        cover.createSpan({ cls: 'ert-timetable-panels__cover-number', text: row.prefix });
                        sceneNumberOnCover = true;
                    }
                    // Place + character: the character stands beside its place, a tile the same size as the cover.
                    const companion = !outline && size !== 'small' ? shown.companion : null;
                    if (companion) {
                        const tile = header.createEl('button', { cls: 'ert-timetable-panels__cover is-companion', attr: { type: 'button' } });
                        const caption = companion.path && imageFit === 'fill' ? `${t('ui.timetable.panelImageCharacter')}: ${t('ui.timetable.panelFocusTitle')}` : t('ui.timetable.panelImageCharacter');
                        setAccessibleLabel(tile, caption);
                        setTooltip(tile, caption);
                        const companionImage = tile.createEl('img', { cls: 'ert-timetable-panels__cover-image', attr: { alt: '', src: companion.url, draggable: 'false' } });
                        const companionFocus = storyImageFocus(this.plugin.settings, companion.path);
                        frameImage(companionImage, companionFocus);
                        this.panelEvents?.registerDomEvent(companionImage, 'error', () => tile.remove());
                        const companionPath = companion.path;
                        if (companionPath && imageFit === 'fill') this.panelEvents?.registerDomEvent(tile, 'click', evt => { evt.stopPropagation(); editFocus(companion.url, companionPath, companionFocus); });
                    }
                    // With no cover (None), the drag grip joins the scene's buttons, so the title starts at the edge.
                } else if (row.kind === 'scene') this.attachSceneDrag(panel, sceneActions ?? header, row.path, mode.state);
                if (row.kind === 'beat') this.attachBeatDrag(header, row.path, mode.state);
                if (row.kind === 'scene') this.attachBeatDrop(panel, row.path, mode.state);
                if (row.kind === 'sketch') this.attachSketchDrag(panel, header, row.path, mode.state);
                if (row.kind === 'sketch') this.attachSceneActDrop(panel, row.act, getBookIdForPath(this.plugin.settings.books, row.path), mode.state);
                if (row.kind === 'sketch') this.renderSketchProblem(header, item);
                if (row.kind === 'scene' || row.kind === 'sketch') this.attachSketchDrop(panel, row.path, mode.state);
                if (outline && (row.kind === 'scene' || row.kind === 'sketch')) this.attachOutlineTextDrop(panel, row.path);
                if (outline && (row.kind === 'scene' || row.kind === 'sketch')) {
                    panel.toggleClass('is-outline-target', this.outlineInsertionPath === row.path);
                    const insert = header.createEl('button', { cls: 'ert-outline-insert clickable-icon', attr: { type: 'button', 'aria-pressed': String(this.outlineInsertionPath === row.path) } });
                    setIcon(insert, 'circle-plus');
                    setTooltip(insert, t('ui.timetable.outlinePlaceAfter'));
                    setAccessibleLabel(insert, t('ui.timetable.outlinePlaceAfter'));
                    this.panelEvents?.registerDomEvent(insert, 'click', evt => { evt.stopPropagation(); this.outlineInsertionAct = null; this.outlineInsertionPath = row.path; this.render(); });
                }
                const heading = header.createDiv({ cls: 'ert-timetable-panels__heading' });
                if (!outline && row.kind === 'sketch') {
                    const imageOptions = panel.createEl('button', { cls: 'ert-timetable-panels__image-menu clickable-icon', attr: { type: 'button' } });
                    setIcon(imageOptions, 'image-plus');
                    setAccessibleLabel(imageOptions, t('ui.timetable.storyImageMenu'));
                    setTooltip(imageOptions, t('ui.timetable.storyImageMenu'));
                    this.panelEvents?.registerDomEvent(imageOptions, 'click', (event: MouseEvent) => { event.stopPropagation(); showStoryImageMenu(this.plugin, entry.file, frontmatter, imageFiles, event, () => this.render(), selectedSubject ?? undefined); });
                }
                const title = heading.createDiv({ cls: 'ert-timetable-panels__title-line' });
                if (row.prefix && !sceneNumberOnCover) title.createSpan({ cls: 'ert-timetable-panels__number', text: row.prefix });
                title.createEl('strong', { cls: 'ert-timetable-panels__title', text: displayName(row.basename) });
                if (row.kind === 'sketch' && outline) title.createSpan({ cls: 'ert-timetable-panels__kind', text: t('ui.timetable.panelSketch') });
                const sketchActions = row.kind === 'sketch' && !outline
                    ? heading.createDiv({ cls: 'ert-timetable-panels__sketch-actions' })
                    : null;
                if (sketchActions) {
                    header.addClass('has-sketch-actions');
                    sketchActions.createSpan({ cls: 'ert-timetable-panels__kind', text: t('ui.timetable.panelSketch') });
                }
                if (row.kind === 'sketch') {
                    const promote = panel.createEl('button', { cls: 'ert-timetable__promote ert-timetable-panels__promote clickable-icon', attr: { type: 'button' } });
                    setIcon(promote, 'file-up');
                    setAccessibleLabel(promote, t('ui.promoteToScene.menuItem'));
                    setTooltip(promote, t('ui.promoteToScene.menuItem'));
                }
                const when = readWhen(frontmatter, this.plugin.settings);
                const durationRaw = readFrontmatterProperty(frontmatter, authorKeyFor('Duration', this.plugin.settings));
                const duration = typeof durationRaw === 'string' ? formatCompactDuration(durationRaw) ?? durationRaw : null;
                // A When on another world's calendar shows as written, on the scene's own clock.
                const worldWhen = !when.when && this.noteTiming(item).clock?.worldWhen ? readFrontmatterProperty(frontmatter, authorKeyFor('When', this.plugin.settings)) : null;
                if (when.when || worldWhen) {
                    const date = when.when ? this.formatWhen(when.when, when.hasClock, mode.chronologue?.profile ?? null, this.noteTiming(item).clock?.moment) : String(worldWhen).trim();
                    const dateLine = heading.createDiv({ cls: 'ert-timetable-panels__date' });
                    setIcon(dateLine.createSpan({ cls: 'ert-timetable-panels__date-icon' }), 'calendar-days');
                    dateLine.createSpan({ text: duration ? `${date} · ${duration}` : date });
                }
                if (sceneActions && panelImage && imagePath && imageFit === 'fill') frameCover = () => editFocus(panelImage, imagePath, focus);
                // A small panel's cover fills it, so there the Place + character portrait rides as an inset instead.
                const insetImage = !outline && size === 'small' ? shown.companion : null;
                if (insetImage) {
                    panel.addClass('has-image-insets');
                    const inset = panel.createDiv({ cls: 'ert-timetable-panels__image-insets' }).createEl('button', { cls: 'ert-timetable-panels__inset', attr: { type: 'button' } });
                    const caption = insetImage.path && imageFit === 'fill' ? `${t('ui.timetable.panelImageCharacter')}: ${t('ui.timetable.panelFocusTitle')}` : t('ui.timetable.panelImageCharacter');
                    setAccessibleLabel(inset, caption);
                    setTooltip(inset, caption);
                    const img = inset.createEl('img', { attr: { alt: '', src: insetImage.url, draggable: 'false' } });
                    const insetFocus = storyImageFocus(this.plugin.settings, insetImage.path);
                    frameImage(img, insetFocus);
                    this.panelEvents?.registerDomEvent(img, 'error', () => { img.remove(); inset.addClass('is-missing'); setIcon(inset, 'user-round'); });
                    const insetPath = insetImage.path;
                    if (insetPath && imageFit === 'fill') this.panelEvents?.registerDomEvent(inset, 'click', evt => { evt.stopPropagation(); editFocus(insetImage.url, insetPath, insetFocus); });
                }
                if (!sceneActions) {
                    const open = (sketchActions ?? panel).createEl('button', { cls: 'ert-timetable-panels__open clickable-icon', attr: { type: 'button' } });
                    setIcon(open, !outline && row.kind !== 'scene' ? 'arrow-up-right' : 'file-text');
                    setAccessibleLabel(open, t('ui.timetable.panelOpen'));
                    setTooltip(open, t('ui.timetable.panelOpen'));
                    this.panelEvents?.registerDomEvent(open, 'click', (evt: MouseEvent) => { evt.stopPropagation(); void this.openOutlineFile(entry.file, evt); });
                }
                const meta = panel.createDiv({ cls: 'ert-timetable-panels__meta' });
                const extraSubplots: HTMLElement[] = [];
                for (const [index, name] of row.subplots.entries()) {
                    const chip = meta.createSpan({ cls: 'ert-timetable-panels__subplot', text: name });
                    const color = layout?.colors.get(name);
                    if (color) chip.setCssProps({ '--ert-timetable-panel-color': subplotColorCss(color) });
                    if (!outline && index >= 2) { chip.hidden = true; extraSubplots.push(chip); }
                }
                if (extraSubplots.length) {
                    const more = meta.createEl('button', { cls: 'ert-timetable-panels__characters-more ert-timetable-panels__subplots-more', attr: { type: 'button', 'aria-expanded': 'false' }, text: `+${extraSubplots.length}` });
                    setAccessibleLabel(more, t('ui.timetable.panelShowSubplots', { count: row.subplots.length }));
                    this.panelEvents?.registerDomEvent(more, 'click', event => {
                        event.stopPropagation();
                        const show = more.getAttribute('aria-expanded') !== 'true';
                        extraSubplots.forEach(chip => { chip.hidden = !show; });
                        meta.insertBefore(more, show ? meta.firstChild : extraSubplots[0]);
                        meta.scrollTop = 0;
                        meta.toggleClass('is-expanded', show);
                        more.setAttr('aria-expanded', String(show));
                        more.setText(show ? t('ui.timetable.panelHideCharacters') : `+${extraSubplots.length}`);
                        setAccessibleLabel(more, show ? t('ui.timetable.panelHideCharacters') : t('ui.timetable.panelShowSubplots', { count: row.subplots.length }));
                    });
                }
                if (mode.state.mode === 'chronologue' && row.act !== null) meta.createSpan({ cls: 'ert-timetable-panels__act', text: this.actLabel(row.act) });
                if (people.length) {
                    const peopleList = panel.createDiv({ cls: 'ert-timetable-panels__characters' });
                    const expanded = this.expandedPanelCharacters.has(row.path);
                    const extraCharacters: HTMLElement[] = [];
                    for (const [index, person] of people.entries()) {
                        const character = peopleList.createSpan({ cls: 'ert-timetable-panels__character' });
                        if (index >= 3) { character.hidden = !expanded; extraCharacters.push(character); }
                        if (index > 0) character.createSpan({ cls: 'ert-timetable__character-separator', text: '·', attr: { 'aria-hidden': 'true' } });
                        if (person.image && person.image !== portrait) {
                            const image = character.createEl('img', { cls: 'ert-timetable-panels__portrait', attr: { alt: '', src: person.image } });
                            this.panelEvents?.registerDomEvent(image, 'error', () => image.remove());
                        }
                        this.renderCharacterName(character, person, this.shortCharacterName(person.name));
                    }
                    if (people.length > 3) {
                        const more = peopleList.createEl('button', { cls: 'ert-timetable-panels__characters-more', attr: { type: 'button' } });
                        peopleList.insertBefore(more, extraCharacters[0]);
                        const update = (show: boolean) => {
                            for (const character of extraCharacters) character.hidden = !show;
                            peopleList.insertBefore(more, show ? peopleList.firstChild : extraCharacters[0]);
                            peopleList.scrollTop = 0;
                            more.setText(show ? t('ui.timetable.panelHideCharacters') : `+${people.length - 3}`);
                            more.setAttr('aria-expanded', String(show));
                            setAccessibleLabel(more, show ? t('ui.timetable.panelHideCharacters') : t('ui.timetable.panelShowCharacters', { count: people.length }));
                            if (show) this.expandedPanelCharacters.add(row.path); else this.expandedPanelCharacters.delete(row.path);
                        };
                        update(expanded);
                        this.panelEvents?.registerDomEvent(more, 'click', event => {
                            event.stopPropagation();
                            update(more.getAttribute('aria-expanded') !== 'true');
                        });
                    }
                }
                if (row.kind === 'beat') {
                    const purpose = readBeatPurpose(frontmatter ?? null);
                    if (purpose) panel.createDiv({ cls: 'ert-timetable-panels__purpose', text: purpose });
                } else if (row.kind === 'scene') {
                    // The Publish Stage is the portrait frame's color (see the Timetable key), never text beside the subplots.
                    const vitals = sceneVitals(frontmatter, this.plugin.settings, new Date());
                    const synopsis = panel.createEl('button', { cls: 'ert-timetable-panels__synopsis', text: vitals.synopsis ?? t('ui.timetable.panelAddSynopsis') });
                    synopsis.toggleClass('is-empty', vitals.synopsis === null);
                    this.panelEvents?.registerDomEvent(synopsis, 'click', evt => { evt.stopPropagation(); this.editPanelSynopsis(item, synopsis); });
                } else if (row.kind === 'sketch') {
                    const toggle = panel.createEl('button', { cls: 'ert-timetable__drawer-toggle', text: this.drawerIsOpen(row.path) ? t('ui.timetable.panelCloseSketch') : t('ui.timetable.panelExpandSketch') });
                    toggle.setAttr('aria-expanded', String(this.drawerIsOpen(row.path)));
                    if (this.drawerIsOpen(row.path)) {
                        panel.addClass('has-drawer');
                        const holder = panel.createDiv({ cls: 'ert-timetable__drawer-row' });
                        const drawer = this.drawerFor(entry.file);
                        holder.appendChild(drawer.el);
                        drawer.renderBar(row, frontmatter, layout);
                        keep.add(row.path);
                        if (this.focusPath === row.path) {
                            this.focusPath = null;
                            if (this.focusField === 'title') drawer.focusTitle(); else drawer.focusEditor();
                            this.focusField = 'text';
                        }
                    } else {
                        const preview = panel.createDiv({ cls: 'ert-timetable-panels__preview' });
                        void this.plugin.app.vault.cachedRead(entry.file).then(content => {
                            if (!preview.isConnected) return;
                            const info = getFrontMatterInfo(content);
                            preview.setText(content.slice(info.exists ? info.contentStart : 0).trim());
                        });
                    }
                }
                if (!outline && row.kind === 'scene' && sceneActions) {
                    const flip = sceneActions.createEl('button', { cls: 'ert-timetable-panels__flip clickable-icon', attr: { type: 'button' } });
                    setIcon(flip, 'book-open');
                    setAccessibleLabel(flip, t('ui.timetable.panelReadScene'));
                    setTooltip(flip, t('ui.timetable.panelReadScene'));
                    const back = panel.createDiv({ cls: 'ert-timetable-panels__reader' });
                    const bar = back.createDiv({ cls: 'ert-timetable-panels__reader-bar' });
                    const openScene = bar.createEl('button', { cls: 'ert-timetable-panels__reader-open clickable-icon', attr: { type: 'button' } });
                    setIcon(openScene, 'square-arrow-out-up-right');
                    setAccessibleLabel(openScene, t('ui.timetable.panelEditScene'));
                    setTooltip(openScene, t('ui.timetable.panelEditScene'));
                    const close = bar.createEl('button', { cls: 'ert-timetable-panels__reader-close clickable-icon', attr: { type: 'button' } });
                    setIcon(close, 'rotate-ccw');
                    setAccessibleLabel(close, t('ui.timetable.panelShowFront'));
                    setTooltip(close, t('ui.timetable.panelShowFront'));
                    const readerFrame = back.createDiv({ cls: 'ert-timetable-panels__reader-frame' });
                    const reader = readerFrame.createDiv({ cls: 'ert-timetable-panels__reader-text', attr: { tabindex: '0' } });
                    // Like the Writing Studio wheel: gray, with only the current place in the scene's subplot color.
                    const rail = this.panelEvents ? mountReaderRail(readerFrame, reader, subplotColorCss(subplotColorOn(layout?.colors ?? new Map(), row.subplots[0])), this.panelEvents) : null;
                    const observer = new ResizeObserver(() => rail?.measure());
                    observer.observe(reader);
                    this.panelEvents?.register(() => observer.disconnect());
                    let snapshot = '';
                    let ready = false;
                    const load = async () => {
                        snapshot = await this.plugin.app.vault.read(entry.file);
                        if (!reader.isConnected || this.flippedScenePath !== row.path) return;
                        renderReaderText(reader, snapshot.slice(sceneBodyStart(snapshot)), this.plugin.app, entry.file);
                        ready = true;
                        reader.scrollTop = this.sceneReaderScroll.get(row.path) ?? 0; // SAFE: The first visit starts at the beginning of the scene.
                        rail?.load(reader.textContent);
                    };
                    const show = (visible: boolean) => {
                        highlightReaderSentence(reader, null);
                        if (visible) {
                            this.rootEl.querySelectorAll('.ert-timetable-panels__panel.is-reader-open').forEach(other => other.removeClass('is-reader-open'));
                            this.flippedScenePath = row.path;
                            // The back lies over the card's box; a front scrolled within the card would offset it.
                            panel.scrollTop = 0;
                            panel.addClass('is-reader-open');
                            void load().catch((error: unknown) => console.error('[Timetable] Could not read this scene for the card reader', error));
                        } else {
                            this.sceneReaderScroll.set(row.path, reader.scrollTop);
                            panel.removeClass('is-reader-open');
                            if (this.flippedScenePath === row.path) this.flippedScenePath = null;
                        }
                    };
                    this.panelEvents?.registerDomEvent(flip, 'click', evt => { evt.stopPropagation(); show(true); });
                    this.panelEvents?.registerDomEvent(close, 'click', evt => { evt.stopPropagation(); show(false); flip.focus(); });
                    this.panelEvents?.registerDomEvent(openScene, 'click', evt => { evt.stopPropagation(); void openScenePopout(this.plugin.app, entry.file, panel.ownerDocument).catch((error: unknown) => console.error('[Timetable] Could not open this scene', error)); });
                    this.panelEvents?.registerDomEvent(reader, 'scroll', () => { this.sceneReaderScroll.set(row.path, reader.scrollTop); rail?.update(); });
                    this.panelEvents?.registerDomEvent(reader, 'pointermove', (evt: PointerEvent) => {
                        if (!ready || evt.pointerType === 'touch') return;
                        const offset = readerOffset(reader, evt.clientX, evt.clientY);
                        highlightReaderSentence(reader, offset === null ? null : readerSentence(reader.textContent, offset));
                    });
                    this.panelEvents?.registerDomEvent(reader, 'pointerleave', () => highlightReaderSentence(reader, null));
                    this.panelEvents?.register(() => highlightReaderSentence(reader, null));
                    this.panelEvents?.registerDomEvent(reader, 'click', (evt: MouseEvent) => {
                        evt.stopPropagation();
                        const selection = reader.ownerDocument.getSelection();
                        if (!ready || (selection?.anchorNode && reader.contains(selection.anchorNode) && selection.toString())) return;
                        const offset = readerOffset(reader, evt.clientX, evt.clientY);
                        if (offset === null) return;
                        const sentence = readerSentence(reader.textContent, offset);
                        const bodyStart = sceneBodyStart(snapshot);
                        void openScenePopout(this.plugin.app, entry.file, panel.ownerDocument, snapshot, bodyStart + (sentence?.start ?? offset), sentence ? bodyStart + sentence.end : undefined)
                            .then(opened => { if (!opened) return load(); })
                            .catch((error: unknown) => console.error('[Timetable] Could not open this scene at the sentence', error));
                    });
                    if (this.flippedScenePath === row.path) show(true);
                    const more = sceneActions.createEl('button', { cls: 'ert-timetable-panels__more clickable-icon', attr: { type: 'button' } });
                    setIcon(more, 'more-horizontal');
                    setAccessibleLabel(more, t('ui.timetable.panelMore'));
                    setTooltip(more, t('ui.timetable.panelMore'));
                    this.panelEvents?.registerDomEvent(more, 'click', (event: MouseEvent) => {
                        event.stopPropagation();
                        const menu = new Menu().setUseNativeMenu(false);
                        menu.addItem(item => item.setTitle(t('ui.timetable.panelOpen')).setIcon('file-text').onClick(evt => { void this.openOutlineFile(entry.file, evt instanceof MouseEvent ? evt : undefined); }));
                        const cover = frameCover;
                        const place = framePlace;
                        if (cover || place) menu.addSeparator();
                        if (cover) menu.addItem(item => item.setTitle(t('ui.timetable.panelFocusTitle')).setIcon('focus').onClick(cover));
                        if (place) menu.addItem(item => item.setTitle(t('ui.timetable.placeFocus')).setIcon('focus').onClick(place));
                        menu.addSeparator();
                        addStoryImageMenuItems(menu, this.plugin, entry.file, frontmatter, imageFiles, () => this.render(), selectedSubject ?? undefined);
                        menu.showAtMouseEvent(event);
                    });
                }
            }
        }
        this.pruneDrawers(keep);
        this.setCurrentRow(currentNotePath());
        this.markRing(this.ringSpotlight);
        this.markPicks();
    }

    /** Character notes may optionally name a vault image in their Image property. */
    private characterDetails(scenePath: string, names: string[], imageFiles?: readonly TFile[]): Array<{ name: string; image: string | null; imagePath: string | null; file: TFile | null }> {
        return names.map(raw => {
            const link = raw.trim().replace(/^!?\[\[/, '').replace(/\]\]$/, '');
            const [path, alias] = link.split('|');
            const character = this.plugin.app.metadataCache.getFirstLinkpathDest(path.trim(), scenePath);
            const image = resolveStoryPortrait(this.plugin.app, scenePath, raw, imageFiles ?? []); // SAFE: A vault without indexed images has no portrait candidates.
            const imageUrl = image ? this.plugin.app.vault.getResourcePath(image) : null;
            const imagePath = image?.path ?? null;
            return { name: (alias ?? path).trim(), image: imageUrl, imagePath, file: character };
        });
    }

    private renderCharacterName(host: HTMLElement, person: { name: string; file: TFile | null }, label: string): void {
        host.dataset.ertCharacter = person.file?.path ?? person.name;
        if (!person.file) {
            host.createSpan({ text: label });
            return;
        }
        const file = person.file;
        const link = host.createEl('a', { cls: 'ert-timetable__character-link', text: label, attr: { href: file.path } });
        this.panelEvents?.registerDomEvent(link, 'click', (evt: MouseEvent) => {
            evt.preventDefault();
            evt.stopPropagation();
            void openFromTimetable(this.plugin.app, file, evt, this.rootEl);
        });
    }

    private shortCharacterName(name: string): string {
        return Array.from(name).slice(0, 6).join('').trimEnd();
    }

    private editPanelSynopsis(item: TableItem, button: HTMLButtonElement): void {
        if (this.panelEditing) return;
        const fm = item.frontmatter ?? {}; // SAFE: a note without YAML has no frontmatter; empty = no synopsis yet
        const original = fm[synopsisKey(fm, this.plugin.settings)];
        if (original !== undefined && typeof original !== 'string') {
            new Notice(t('ui.timetable.panelSynopsisType'));
            return;
        }
        this.panelEditing = { path: item.row.path, original };
        const editor = button.parentElement?.createDiv({ cls: 'ert-timetable-panels__editor' });
        if (!editor) { this.panelEditing = null; return; }
        button.parentElement?.addClass('is-editing-synopsis');
        button.hide();
        const input = editor.createEl('textarea');
        input.value = original ?? ''; // SAFE: a note without a synopsis opens an empty editor
        setAccessibleLabel(input, t('ui.timetable.panelSynopsis'));
        const save = editor.createEl('button', { text: t('ui.timetable.panelSave'), cls: 'ert-timetable-panels__save' });
        const cancel = editor.createEl('button', { text: t('ui.timetable.panelCancel') });
        this.panelEvents?.registerDomEvent(cancel, 'click', evt => { evt.stopPropagation(); this.panelEditing = null; this.render(); });
        this.panelEvents?.registerDomEvent(save, 'click', evt => { evt.stopPropagation(); void (async () => {
            save.disabled = true;
            cancel.disabled = true;
            let updated = false;
            try {
                await this.plugin.app.fileManager.processFrontMatter(item.entry.file, (fmNow: Record<string, unknown>) => {
                    updated = updateSynopsis(fmNow, this.plugin.settings, original, input.value);
                });
                if (!updated) { new Notice(t('ui.timetable.panelConflict')); save.disabled = false; cancel.disabled = false; return; }
                this.panelEditing = null;
                this.render();
            } catch (error) {
                console.error('Synopsis save failed', error);
                new Notice(t('ui.timetable.panelSaveFailed'));
                save.disabled = false;
                cancel.disabled = false;
            }
        })(); });
        input.focus();
    }

    /** Drop immediately before a scene using the selected mode's placement operation. */
    private attachSceneDrag(row: HTMLElement, host: HTMLElement, path: string, state: TimelineModeState): HTMLButtonElement | null {
        const activeBook = getActiveBook(this.plugin.settings);
        const unavailable = !modeAllowsSceneDrag(state)
            || this.config.getSort().length > 0 || getTimelineScope(this.plugin.settings) !== 'book'
            || !activeBook || getBookIdForPath(this.plugin.settings.books, path) !== activeBook.id;
        const handle = host.createEl('button', { cls: 'ert-timetable__drag clickable-icon', attr: { draggable: String(!unavailable), type: 'button' } });
        const label = t(unavailable ? 'ui.timetable.panelDragHint' : 'ui.timetable.panelDrag');
        setAccessibleLabel(handle, label);
        setIcon(handle, 'grip-vertical');
        if (unavailable) {
            handle.addClass('is-unavailable');
            handle.setAttr('aria-disabled', 'true');
            setTooltip(handle, label);
            this.panelEvents?.registerDomEvent(handle, 'click', evt => { evt.preventDefault(); evt.stopPropagation(); new Notice(label); });
            return handle;
        }
        this.panelEvents?.registerDomEvent(handle, 'dragstart', (evt: DragEvent) => {
            if (!evt.dataTransfer) return;
            this.draggedScene = path;
            evt.dataTransfer.effectAllowed = 'move';
            evt.dataTransfer.setData('text/plain', path);
        });
        this.panelEvents?.registerDomEvent(handle, 'dragend', () => {
            this.draggedScene = null;
            this.rootEl.querySelectorAll('.ert-timetable__drop-before, .ert-timetable__drop-after').forEach(el => el.removeClass('ert-timetable__drop-before', 'ert-timetable__drop-after'));
        });
        this.panelEvents?.registerDomEvent(row, 'dragover', (evt: DragEvent) => {
            if (!this.draggedScene || this.draggedScene === path) return;
            const books = this.plugin.settings.books;
            const sourceBook = getBookIdForPath(books, this.draggedScene);
            if (!sourceBook || sourceBook !== getBookIdForPath(books, path)) return;
            evt.preventDefault();
            if (evt.dataTransfer) evt.dataTransfer.dropEffect = 'move';
            row.addClass('ert-timetable__drop-before');
        });
        this.panelEvents?.registerDomEvent(row, 'dragleave', (evt: DragEvent) => {
            if (movesOutOf(row, evt)) row.removeClass('ert-timetable__drop-before');
        });
        this.panelEvents?.registerDomEvent(row, 'drop', evt => {
            const source = this.draggedScene;
            if (!source || source === path || !row.hasClass('ert-timetable__drop-before')) return;
            evt.preventDefault();
            evt.stopPropagation();
            row.removeClass('ert-timetable__drop-before');
            this.draggedScene = null;
            void this.placeTimetableScene(state.mode, source, path).then(handled => {
                if (!handled) new Notice(t('ui.timetable.panelDragUnavailable'));
            }).catch(error => { console.error('Timetable scene placement failed', error); new Notice(t('ui.timetable.panelDragUnavailable')); });
        });
        return handle;
    }

    private beatDropBook(path: string, state = this.currentLayout() === 'outline'
        ? timetableModeState('narrative', null, 'narrative') : this.modeState()) {
        if (state.mode !== 'narrative' || !modeAllowsSceneDrag(state) || this.config.getSort().length > 0
            || getTimelineScope(this.plugin.settings) !== 'book') return null;
        const book = getActiveBook(this.plugin.settings);
        return book && getBookIdForPath(this.plugin.settings.books, path) === book.id ? book : null;
    }

    private async readBeatDropOrder(path: string, target?: string): Promise<TimetableBeatOrder | null> {
        const book = this.beatDropBook(path);
        if (!book || (target && getBookIdForPath(this.plugin.settings.books, target) !== book.id)) return null;
        const beatModel = resolveSelectedBeatModelFromSettings(this.plugin.settings);
        const items = await this.plugin.getSceneData({ sourcePath: book.sourceFolder, filterBeatsBySystem: false });
        const currentBook = this.beatDropBook(path);
        if (currentBook?.id !== book.id || currentBook.sourceFolder !== book.sourceFolder
            || beatModel !== resolveSelectedBeatModelFromSettings(this.plugin.settings)
            || (target && getBookIdForPath(this.plugin.settings.books, target) !== book.id)) return null;
        const bookItems = items.filter(item => item.path && getBookIdForPath(this.plugin.settings.books, item.path) === book.id);
        const all = timetableNarrativeOrder(bookItems);
        return { all, active: beatModel ? timetableNarrativeOrder(bookItems, beatModel) : all };
    }

    private attachBeatDrag(host: HTMLElement, path: string, state: TimelineModeState): HTMLButtonElement | null {
        if (state.mode !== 'narrative') return null;
        const enabled = this.beatDropBook(path, state) !== null;
        const grip = host.createEl('button', { cls: 'ert-timetable__drag clickable-icon', attr: { draggable: String(enabled), type: 'button' } });
        const label = t(enabled ? 'ui.timetable.beatDrag' : 'ui.timetable.beatDragHint');
        setAccessibleLabel(grip, label);
        setTooltip(grip, label);
        setIcon(grip, 'grip-vertical');
        if (!enabled) {
            grip.addClass('is-unavailable');
            grip.setAttr('aria-disabled', 'true');
            return grip;
        }
        this.panelEvents?.registerDomEvent(grip, 'dragstart', (event: DragEvent) => {
            if (!event.dataTransfer || this.scenePlacementInProgress || !this.beatDropBook(path)) {
                event.preventDefault();
                return;
            }
            const drag: NonNullable<TimetableView['draggedBeat']> = { path, order: null };
            this.draggedBeat = drag;
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('application/x-radial-timeline-beat', path);
            void this.readBeatDropOrder(path).then(order => {
                if (this.draggedBeat !== drag) return;
                if (order?.active.some(entry => entry.path === path && entry.itemType === 'Beat')) drag.order = order;
                else new Notice(t('ui.timetable.beatDragUnavailable'));
            }).catch(error => {
                console.error('Could not read the Timetable beat order', error);
                if (this.draggedBeat === drag) new Notice(t('ui.timetable.beatDragUnavailable'));
            });
        });
        this.panelEvents?.registerDomEvent(grip, 'dragend', () => {
            // Released over a row it may not go to: say why, and where the order is changed.
            if (this.draggedBeat?.refusedAt) showBeatOrderNotice(this.plugin, t('ui.timetable.beatDragRefused'));
            this.draggedBeat = null;
            this.rootEl.querySelectorAll('.ert-timetable__drop-before, .ert-timetable__drop-after')
                .forEach(el => el.removeClass('ert-timetable__drop-before', 'ert-timetable__drop-after'));
        });
        return grip;
    }

    private attachBeatDrop(row: HTMLElement, path: string, state: TimelineModeState): void {
        if (!this.beatDropBook(path, state)) return;
        const clear = () => row.removeClass('ert-timetable__drop-before', 'ert-timetable__drop-after');
        const side = (event: DragEvent): boolean | null => {
            const drag = this.draggedBeat;
            if (!drag?.order) return null;
            const bounds = row.getBoundingClientRect();
            const after = event.clientY >= bounds.top + bounds.height / 2;
            return timetableBeatDropIndex(drag.order.all, drag.path, path, after) === null ? null : after;
        };
        this.panelEvents?.registerDomEvent(row, 'dragover', (event: DragEvent) => {
            const drag = this.draggedBeat;
            if (!drag) return;
            clear();
            const after = side(event);
            if (drag.order) drag.refusedAt = after === null ? path : undefined;
            if (after === null) return;
            event.preventDefault();
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
            row.addClass(after ? 'ert-timetable__drop-after' : 'ert-timetable__drop-before');
        });
        this.panelEvents?.registerDomEvent(row, 'dragleave', (event: DragEvent) => {
            const drag = this.draggedBeat;
            if (!drag || !movesOutOf(row, event)) return;
            clear();
            if (drag.refusedAt === path) drag.refusedAt = undefined;
        });
        this.panelEvents?.registerDomEvent(row, 'drop', (event: DragEvent) => {
            if (!this.draggedBeat) return;
            const source = this.draggedBeat.path;
            const after = side(event);
            event.preventDefault();
            event.stopPropagation();
            clear();
            this.draggedBeat = null;
            if (after !== null) void this.placeTimetableBeat(source, path, after);
        });
    }

    private async placeTimetableBeat(source: string, target: string, after: boolean): Promise<void> {
        if (this.scenePlacementInProgress) return;
        this.scenePlacementInProgress = true;
        try {
            const svg = this.rootEl.doc.win.createSvg('svg');
            const renderScope = new Component();
            const onRefresh = () => { this.plugin.refreshTimelineIfNeeded(null, 100); this.refresh(); };
            const controller = new OuterRingDragController({ plugin: this.plugin, renderScope }, svg, { onRefresh, mode: 'narrative' });
            const handled = await controller.placeBeatFromTimetable(source, target, after, () => this.readBeatDropOrder(source, target));
            if (!handled) new Notice(t('ui.timetable.beatDragStale'));
        } catch (error) {
            console.error('Timetable beat placement failed', error);
            new Notice(t('ui.timetable.beatDragUnavailable'));
        } finally {
            this.scenePlacementInProgress = false;
        }
    }

    private attachSketchDrag(row: HTMLElement, host: HTMLElement, path: string, state: TimelineModeState): HTMLButtonElement {
        const book = getActiveBook(this.plugin.settings);
        const unavailable = state.mode !== 'narrative' || state.runtime || state.shift || state.alt
            || this.config.getSort().length > 0 || getTimelineScope(this.plugin.settings) !== 'book'
            || !book || getBookIdForPath(this.plugin.settings.books, path) !== book.id;
        const handle = host.createEl('button', { cls: 'ert-timetable__drag clickable-icon', attr: { draggable: String(!unavailable), type: 'button' } });
        const label = t(unavailable ? 'ui.timetable.sketchDragHint' : 'ui.timetable.sketchDrag');
        setAccessibleLabel(handle, label);
        setTooltip(handle, label);
        setIcon(handle, 'grip-vertical');
        if (unavailable) {
            handle.addClass('is-unavailable');
            handle.setAttr('aria-disabled', 'true');
            return handle;
        }
        this.panelEvents?.registerDomEvent(handle, 'dragstart', (event: DragEvent) => {
            if (!event.dataTransfer) return;
            this.draggedSketch = path;
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', path);
        });
        this.panelEvents?.registerDomEvent(handle, 'dragend', () => {
            this.draggedSketch = null;
            this.rootEl.querySelectorAll('.ert-timetable__drop-before, .ert-timetable__drop-after').forEach(el => {
                el.removeClass('ert-timetable__drop-before', 'ert-timetable__drop-after');
            });
        });
        return handle;
    }

    private attachSketchDrop(row: HTMLElement, path: string, state: TimelineModeState): void {
        const clear = () => row.removeClass('ert-timetable__drop-before', 'ert-timetable__drop-after');
        this.panelEvents?.registerDomEvent(row, 'dragover', (event: DragEvent) => {
            if (!this.draggedSketch || this.draggedSketch === path || state.mode !== 'narrative') return;
            const books = this.plugin.settings.books;
            if (getBookIdForPath(books, this.draggedSketch) !== getBookIdForPath(books, path)) return;
            event.preventDefault();
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
            const target = this.rowItems.get(path);
            const after = target?.row.kind === 'scene' || event.clientY >= row.getBoundingClientRect().top + row.offsetHeight / 2;
            clear();
            row.addClass(after ? 'ert-timetable__drop-after' : 'ert-timetable__drop-before');
        });
        this.panelEvents?.registerDomEvent(row, 'dragleave', (event: DragEvent) => {
            if (movesOutOf(row, event)) clear();
        });
        this.panelEvents?.registerDomEvent(row, 'drop', event => {
            const source = this.draggedSketch;
            if (!source || (!row.hasClass('ert-timetable__drop-before') && !row.hasClass('ert-timetable__drop-after'))) return;
            const after = row.hasClass('ert-timetable__drop-after');
            event.preventDefault();
            event.stopPropagation();
            clear();
            this.draggedSketch = null;
            void this.placeSketch(source, path, after);
        });
    }

    private async placeSketch(source: string, target: string, after: boolean): Promise<void> {
        const bookId = getBookIdForPath(this.plugin.settings.books, source);
        if (!bookId || bookId !== getActiveBook(this.plugin.settings)?.id || bookId !== getBookIdForPath(this.plugin.settings.books, target)) return;
        const plan = planSketchDrop(this.sketchPlacementItems(bookId), source, target, after);
        if (!plan) { new Notice(t('ui.timetable.sketchPlacementUnavailable'), 7000); return; }
        await this.applySketchPlan(plan);
    }

    private attachSketchActDrop(heading: HTMLElement, act: number | null, bookId: string | undefined, state: TimelineModeState): void {
        this.panelEvents?.registerDomEvent(heading, 'dragover', (event: DragEvent) => {
            if (!this.draggedSketch || !bookId || state.mode !== 'narrative'
                || getBookIdForPath(this.plugin.settings.books, this.draggedSketch) !== bookId) return;
            event.preventDefault();
            heading.addClass('ert-timetable__drop-after');
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
        });
        this.panelEvents?.registerDomEvent(heading, 'dragleave', (event: DragEvent) => {
            if (movesOutOf(heading, event)) heading.removeClass('ert-timetable__drop-after');
        });
        this.panelEvents?.registerDomEvent(heading, 'drop', event => {
            const source = this.draggedSketch;
            if (!source || !bookId || !heading.hasClass('ert-timetable__drop-after')) return;
            event.preventDefault(); event.stopPropagation();
            heading.removeClass('ert-timetable__drop-after');
            this.draggedSketch = null;
            const plan = planSketchActDrop(this.sketchPlacementItems(bookId), source, act);
            if (plan) void this.applySketchPlan(plan);
        });
    }

    /** A scene dropped on an act or its sketch goes at the end of that act. */
    private attachSceneActDrop(target: HTMLElement, act: number | null, bookId: string | undefined, state: TimelineModeState): void {
        this.panelEvents?.registerDomEvent(target, 'dragover', (event: DragEvent) => {
            if (!this.draggedScene || act === null || !bookId || state.mode !== 'narrative'
                || getBookIdForPath(this.plugin.settings.books, this.draggedScene) !== bookId) return;
            event.preventDefault();
            target.addClass('ert-timetable__drop-after');
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
        });
        this.panelEvents?.registerDomEvent(target, 'dragleave', (event: DragEvent) => {
            if (movesOutOf(target, event)) target.removeClass('ert-timetable__drop-after');
        });
        this.panelEvents?.registerDomEvent(target, 'drop', event => {
            const source = this.draggedScene;
            if (!source || act === null || !bookId || !target.hasClass('ert-timetable__drop-after')) return;
            event.preventDefault(); event.stopPropagation();
            target.removeClass('ert-timetable__drop-after');
            this.draggedScene = null;
            void this.placeTimetableAct(source, act, bookId).then(handled => {
                if (!handled) new Notice(t('ui.timetable.panelDragUnavailable'));
            }).catch(error => { console.error('Timetable act placement failed', error); new Notice(t('ui.timetable.panelDragUnavailable')); });
        });
    }

    private async applySketchPlan(plan: SketchDropPlan): Promise<void> {
        try {
            await applySketchPlacement(this.plugin, plan);
            this.refresh();
        } catch (error) {
            console.error('Sketch placement failed', error);
            new Notice(t('ui.timetable.sketchPlacementFailed'), 8000);
            this.refresh();
        }
    }

    private renderSketchProblem(host: HTMLElement, item: TableItem): void {
        const problem = this.sketchProblems.get(item.row.path);
        if (!problem) return;
        const label = t(problem === 'different-act' ? 'ui.timetable.sketchDifferentAct' : 'ui.timetable.sketchAnchorProblem');
        const button = host.createEl('button', { cls: 'ert-timetable__sketch-warning clickable-icon', attr: { type: 'button' } });
        setIcon(button, 'triangle-alert');
        setAccessibleLabel(button, label);
        setTooltip(button, label);
        this.panelEvents?.registerDomEvent(button, 'click', (event: MouseEvent) => {
            event.stopPropagation();
            const menu = new Menu();
            if (problem === 'different-act') {
                const book = getBookIdForPath(this.plugin.settings.books, item.row.path);
                const anchor = sketchAnchor(this.plugin.sketchPlacements.get(item.row.path));
                const scene = book ? this.sketchPlacementItems(book).find(candidate => candidate.row.kind === 'scene' && readSceneId(candidate.frontmatter) === anchor) : undefined;
                if (scene?.row.act != null) menu.addItem(option => option.setTitle(t('ui.timetable.sketchMoveFollow')).onClick(() => {
                    void this.plugin.app.fileManager.processFrontMatter(item.entry.file, (fm: Record<string, unknown>) => {
                        const actKey = authorKeyFor('Act', this.plugin.settings);
                        const key = findFrontmatterKey(fm, actKey) ?? actKey;
                        fm[key] = scene.row.act;
                    }).then(() => this.refresh());
                }));
            }
            menu.addItem(option => option.setTitle(t('ui.timetable.sketchMoveStay')).onClick(() => {
                void this.plugin.sketchPlacements.set([[item.row.path, null]]).then(() => this.refresh(), error => {
                    console.error('Sketch placement failed', error);
                    new Notice(t('ui.timetable.sketchPlacementFailed'), 8000);
                });
            }));
            menu.showAtMouseEvent(event);
        });
    }

    /** Use the same move dialogs and write paths even when no timeline is visible. */
    private async placeTimetableScene(mode: string, source: string, target: string): Promise<boolean> {
        if (this.scenePlacementInProgress || (mode !== 'narrative' && mode !== 'chronologue')) return false;
        const books = this.plugin.settings.books;
        const bookId = getBookIdForPath(books, source);
        const book = books.find(candidate => candidate.id === bookId);
        if (!book || book.id !== getActiveBook(this.plugin.settings)?.id || bookId !== getBookIdForPath(books, target)) return false;
        this.scenePlacementInProgress = true;
        try {
            const sceneData = await this.plugin.getSceneData({ sourcePath: book.sourceFolder });
            const svg = this.rootEl.doc.win.createSvg('svg');
            const renderScope = new Component();
            const onRefresh = () => { this.plugin.refreshTimelineIfNeeded(null, 100); this.refresh(); };
            if (mode === 'chronologue') {
                const controller = new ChronologueDragController({ plugin: this.plugin, sceneData, renderScope,
                    chronologueState: { shift: false, alien: false } }, svg, { onRefresh });
                return await controller.placeFromTimetable(source, target);
            }
            const controller = new OuterRingDragController({ plugin: this.plugin, renderScope }, svg, { onRefresh, mode });
            const order = timetableNarrativeOrder(sceneData, resolveSelectedBeatModelFromSettings(this.plugin.settings));
            return await controller.placeFromTimetableOrder(source, target, order);
        } finally {
            this.scenePlacementInProgress = false;
        }
    }

    private async placeTimetableAct(source: string, act: number, bookId: string): Promise<boolean> {
        const book = this.plugin.settings.books.find(candidate => candidate.id === bookId);
        if (this.scenePlacementInProgress || !book || book.id !== getActiveBook(this.plugin.settings)?.id
            || getBookIdForPath(this.plugin.settings.books, source) !== bookId) return false;
        this.scenePlacementInProgress = true;
        try {
            const sceneData = await this.plugin.getSceneData({ sourcePath: book.sourceFolder });
            const svg = this.rootEl.doc.win.createSvg('svg');
            const renderScope = new Component();
            const onRefresh = () => { this.plugin.refreshTimelineIfNeeded(null, 100); this.refresh(); };
            const controller = new OuterRingDragController({ plugin: this.plugin, renderScope }, svg, { onRefresh, mode: 'narrative' });
            return await controller.placeFromTimetableAct(source, act, timetableNarrativeOrder(sceneData, resolveSelectedBeatModelFromSettings(this.plugin.settings)));
        } finally {
            this.scenePlacementInProgress = false;
        }
    }

    /** A small + that creates a sketch in this act (and this book). */
    private renderNewSketchButton(container: HTMLElement, act: number | null | undefined, bookId: string | undefined, label: string): void {
        if (!bookId) return;
        const button = container.createEl('button', { cls: 'ert-timetable__new-sketch ert-timetable__new-sketch--inline clickable-icon' });
        if (act !== undefined && act !== null) button.dataset.act = String(act);
        button.dataset.bookId = bookId;
        setAccessibleLabel(button, t('ui.timetable.newSketchIn', { group: label }));
        setIcon(button, 'plus');
        setAccessibleLabel(button, t('ui.timetable.newSketchIn', { group: label }));
    }

    private renderDrawer(body: HTMLElement, item: TableItem, layout: RingLayout | null, columnCount: number): void {
        const drawer = this.drawerFor(item.entry.file);
        const cell = body.createEl('tr', { cls: 'ert-timetable__drawer-row' }).createEl('td');
        cell.colSpan = columnCount;
        cell.appendChild(drawer.el);
        drawer.renderBar(item.row, item.frontmatter, layout);
        if (this.focusPath === item.row.path) {
            this.focusPath = null;
            if (this.focusField === 'title') drawer.focusTitle();
            else drawer.focusEditor();
            this.focusField = 'text';
        }
    }

    /** Close drawers whose sketch has gone (promoted, deleted, filtered out) or been closed. */
    private pruneDrawers(keep: Set<string>): void {
        for (const [path, drawer] of [...this.drawers]) {
            if (keep.has(path)) continue;
            this.drawers.delete(path);
            this.removeChild(drawer);
        }
    }

    /**
     * Fill in what only the note text knows: each row's open author queries
     * (`%%query: …%%`), and a sketch's first line when its Synopsis is empty.
     * False when a newer draw took over before this one finished.
     */
    private async decorateFromBodies(items: TableItem[]): Promise<boolean> {
        const generation = ++this.decorateGeneration;
        for (const item of items) {
            if (item.row.kind === 'beat' || item.row.kind === 'otherClass') continue;
            const content = await this.plugin.app.vault.cachedRead(item.entry.file);
            if (generation !== this.decorateGeneration) return false;
            const info = getFrontMatterInfo(content);
            const body = content.slice(info.exists ? info.contentStart : 0);
            const queries = listAuthorQueries(body);
            const numberCell = this.rowEls.get(item.row.path)?.querySelector<HTMLElement>('.ert-timetable__num-inner');
            if (queries.length > 0 && numberCell) {
                const badge = numberCell.createSpan({ cls: 'ert-timetable__queries' });
                setIcon(badge.createSpan({ cls: 'ert-timetable__queries-icon' }), 'message-circle-question');
                badge.createSpan({ text: String(queries.length) });
                tooltip(badge, t('ui.timetable.queries', { count: queries.length, list: queries.slice(0, 3).join(' · ') }), 'right');
            }
            const synopsisCell = this.synopsisFromBody.get(item.row.path);
            const firstLine = body.split(/\r?\n/).map(line => line.trim()).find(line => line.length > 0);
            if (synopsisCell && firstLine) {
                synopsisCell.addClass('is-from-body');
                synopsisCell.setText(firstLine.replace(/^#+\s*/, ''));
            }
        }
        return true;
    }

    /** The wheel's status patterns, under this table's own ID prefix. */
    private mountPatternDefs(): void {
        const { settings } = this.plugin;
        const looks = statusLooks(settings);
        this.numberPaint = { looks, ink: createSceneTitleInk(this.rootEl.ownerDocument, undefined, { looks, stageColors: settings.publishStageColors }) };
        const defs = renderDefs(settings.publishStageColors, 0.5, false, looks, this.patternPrefix);
        const host = this.rootEl.createDiv({ cls: 'ert-timetable__defs' });
        mountSvgMarkup(host, `<svg xmlns="${SVG_NS}" width="0" height="0" aria-hidden="true"><defs>${defs}</defs></svg>`);
    }

    /** When this table shows one book and the timeline another, say so, with a way to line them up. */
    private renderBookNotice(groups: TableGroup[]): void {
        const { settings } = this.plugin;
        if (getTimelineScope(settings) !== 'book') return;
        const active = getActiveBook(settings);
        const ids = this.bookIdsInView();
        const showsOtherBook = active !== null && groups.length > 0 && ids.length === 1 && ids[0] !== active.id;
        if (!showsOtherBook) return;
        const shown = settings.books.find(book => book.id === ids[0]);
        if (!shown) return;
        const notice = this.rootEl.createDiv({ cls: 'ert-timetable__notice' });
        notice.createSpan({ text: t('ui.timetable.bookMismatch', { table: shown.title, timeline: active.title }) });
        const button = notice.createEl('button', { text: t('ui.timetable.showOnTimeline', { book: shown.title }) });
        button.dataset.bookId = shown.id;
    }

    /**
     * The table's chapters, from the one chapter resolver with the book's
     * Chapter source. Headings follow manuscript order, so a table sorted any
     * other way gets none (they would split a chapter into pieces).
     */
    private resolveTableChapters(groups: TableGroup[]): ChapterResolution | null {
        const items = groups.flatMap(group => group.items);
        const scenes = items.filter(item => item.row.kind === 'scene');
        if (scenes.length === 0) return null;
        const inManuscriptOrder = scenes.every((item, index) => index === 0 || compareManuscriptTitles(scenes[index - 1].row.basename, item.row.basename) <= 0);
        if (!inManuscriptOrder) return null;
        const bookId = this.singleBook(items);
        const book = bookId ? this.plugin.settings.books.find(candidate => candidate.id === bookId) ?? null : getActiveBook(this.plugin.settings);
        const resolution = resolveChapters(scenes.map(item => ({ path: item.row.path, rawFrontmatter: item.frontmatter })), bookChapterContext(book));
        return resolution.chapters.length > 0 ? resolution : null;
    }

    /** A chapter heading: fold its rows, or read it in Writing Studio. */
    private renderChapterHeading(body: HTMLElement, line: TimetableChapterLine, columnCount: number): void {
        const folded = this.foldedChapters.has(line.chapter);
        const row = body.createEl('tr', { cls: 'ert-timetable__chapter' });
        row.toggleClass('is-folded', folded);
        const cell = row.createEl('td');
        cell.colSpan = columnCount;
        const bar = cell.createDiv({ cls: 'ert-timetable__chapter-line' });
        const toggle = bar.createEl('button', { cls: 'ert-timetable__chapter-toggle', attr: { type: 'button', 'aria-expanded': String(!folded) } });
        setIcon(toggle.createSpan({ cls: 'ert-timetable__group-chevron' }), folded ? 'chevron-right' : 'chevron-down');
        setIcon(toggle.createSpan({ cls: 'ert-timetable__chapter-icon' }), 'bookmark');
        toggle.createSpan({ cls: 'ert-timetable__chapter-title', text: line.continued ? t('ui.timetable.chapterContinued', { title: line.title }) : line.title });
        toggle.createSpan({ cls: 'ert-timetable__group-count', text: String(line.sceneCount) });
        this.panelEvents?.registerDomEvent(toggle, 'click', () => {
            if (this.foldedChapters.has(line.chapter)) this.foldedChapters.delete(line.chapter);
            else this.foldedChapters.add(line.chapter);
            this.render();
        });
        const read = bar.createEl('button', { cls: 'ert-timetable__chapter-read', attr: { type: 'button' } });
        setIcon(read.createSpan({ cls: 'ert-timetable__chapter-read-icon' }), 'book-open-text');
        read.createSpan({ text: t('ui.timetable.readChapter') });
        this.panelEvents?.registerDomEvent(read, 'click', () => { void openWritingStudio(this.app, line.firstPath); });
    }

    private renderGroupHeader(body: HTMLElement, group: TableGroup, collapsed: boolean, columnCount: number, bookId: string | undefined, progress: boolean): void {
        const row = body.createEl('tr', { cls: 'ert-timetable__group-head' });
        this.groupHeaderEls.set(group.id, row);
        if (typeof group.act === 'number') this.groupIdForAct.set(group.act, group.id);
        const cell = row.createEl('td');
        cell.colSpan = columnCount;
        // One flex line, so the label, the progress numbers and + share a center line.
        const line = cell.createDiv({ cls: 'ert-timetable__group-line' });
        const toggle = line.createDiv({ cls: 'ert-timetable__group-toggle' });
        toggle.setAttr('role', 'button');
        toggle.setAttr('tabindex', '0');
        toggle.setAttr('aria-expanded', String(!collapsed));
        setIcon(toggle.createSpan({ cls: 'ert-timetable__group-chevron' }), collapsed ? 'chevron-right' : 'chevron-down');
        toggle.createSpan({ cls: 'ert-timetable__group-label', text: group.label ?? t('ui.timetable.allNotes') });
        toggle.createSpan({ cls: 'ert-timetable__group-count', text: String(group.items.length) });
        toggle.dataset.groupId = group.id;
        // Progress: the numbers the wheel shows only as color.
        if (progress) {
            const stats = groupProgress(group.items, this.plugin.settings);
            if (stats.scenes > 0) {
                const summary = line.createSpan({ cls: 'ert-timetable__progress' });
                summary.createSpan({
                    text: t('ui.timetable.progressStats', {
                        complete: stats.complete,
                        scenes: stats.scenes,
                        words: stats.words.toLocaleString(getFormattingLocale()),
                    }),
                });
                if (stats.overdue > 0) summary.createSpan({ cls: 'ert-timetable__progress-overdue', text: t('ui.timetable.progressOverdue', { count: stats.overdue }) });
            }
        }
        // An act group, or a book group in the saga table, can take a new sketch.
        if (group.act !== undefined || group.id.startsWith('book:')) this.renderNewSketchButton(line, group.act, bookId, group.label ?? '');
    }

    private renderRow(body: HTMLElement, item: TableItem, columns: Column[], layout: RingLayout | null, columnCount: number, cells: CellContext): void {
        const { row, frontmatter } = item;
        const { mode } = cells;
        const tr = body.createEl('tr', { cls: ['ert-timetable__row', `is-${row.kind === 'otherClass' ? 'other-class' : row.kind}`] });
        tr.setAttr('data-path', row.path);
        this.rowEls.set(row.path, tr);
        this.rowItems.set(row.path, item);
        // Gossamer: beats come forward, everything else recedes.
        const gossamer = mode.state.mode === 'gossamer';
        if (gossamer && row.kind !== 'beat') tr.addClass('is-receded');
        this.renderNumberCell(tr.createEl('td', { cls: 'ert-timetable__num' }).createDiv({ cls: 'ert-timetable__num-inner' }), item, cells.today);
        if (row.kind === 'sketch') {
            const wrap = tr.querySelector<HTMLElement>('.ert-timetable__chip-wrap');
            if (wrap) {
                const handle = this.attachSketchDrag(tr, wrap, row.path, mode.state);
                handle.addClass('ert-timetable__chip-drag');
                sizeNumberChip(wrap.querySelector<SVGSVGElement>('.ert-timetable__chip svg'), row.prefix);
                this.renderSketchProblem(wrap, item);
            }
        }
        if (row.kind === 'scene' || row.kind === 'sketch') this.attachSketchDrop(tr, row.path, mode.state);
        if (row.kind === 'sketch') this.attachSceneActDrop(tr, row.act, getBookIdForPath(this.plugin.settings.books, row.path), mode.state);
        if (row.kind === 'scene') {
            const wrap = tr.querySelector<HTMLElement>('.ert-timetable__chip-wrap');
            const handle = wrap ? this.attachSceneDrag(tr, wrap, row.path, mode.state) : null;
            if (handle && wrap) {
                wrap.addClass('has-drag');
                handle.addClass('ert-timetable__chip-drag');
                sizeNumberChip(wrap.querySelector<SVGSVGElement>('svg'), row.prefix);
            }
        }

        if (row.kind === 'scene') this.attachBeatDrop(tr, row.path, mode.state);
        if (row.kind === 'beat') {
            const wrap = tr.querySelector<HTMLElement>('.ert-timetable__chip-wrap');
            const grip = wrap ? this.attachBeatDrag(wrap, row.path, mode.state) : null;
            if (grip && wrap) {
                wrap.addClass('has-drag');
                grip.addClass('ert-timetable__chip-drag');
                sizeNumberChip(wrap.querySelector<SVGSVGElement>('svg'), row.prefix);
            }
            // Beats run across the table as quiet dividers, as on the wheel.
            const cell = tr.createEl('td', { cls: 'ert-timetable__beat' });
            cell.colSpan = columnCount - 1;
            cell.dataset.column = 'beat';
            cell.createSpan({ cls: 'ert-timetable__beat-title', text: displayName(row.basename) });
            const model = firstText(readFrontmatterProperty(frontmatter, 'Beat Model'));
            if (model) cell.createSpan({ cls: 'ert-timetable__beat-model', text: model });
            if (gossamer) this.renderGossamerScore(cell, frontmatter);
            const purpose = readBeatPurpose(frontmatter ?? null);
            if (purpose) cell.createSpan({ cls: 'ert-timetable__beat-purpose', text: purpose });
        } else {
            if (layout) this.renderRingsCell(tr.createEl('td', { cls: 'ert-timetable__rings' }), row, layout);
            columns.forEach((column, index) => {
                const cell = tr.createEl('td');
                cell.dataset.col = String(index);
                cell.dataset.column = column.kind === 'property' ? column.property : column.kind;
                if (column.kind === 'property') this.renderValueCell(cell, item, column.property, cells);
                else this.renderMicroCell(cell, row, column.kind, mode);
            });
        }
    }

    private renderTimeReferences(body: HTMLElement, item: TableItem, columnCount: number): void {
        if (!this.expandedReferences.has(item.row.path)) return;
        const snapshot = readTimeReferences(item.frontmatter?.[TIME_REFERENCES_KEY], item.row.path);
        const icons = { enacted: 'clapperboard', recollection: 'history', mention: 'scroll-text', possibility: 'telescope' };
        for (const reference of snapshot.references) {
            const row = body.createEl('tr', { cls: 'ert-time-reference-row' });
            row.dataset.referenceKey = reference.key;
            row.dataset.sourcePath = reference.path;
            row.toggleClass('is-reference-selected', selectsReference(currentReferenceSelection(), reference.path, reference.key));
            const cell = row.createEl('td'); cell.colSpan = columnCount;
            const button = cell.createEl('button', { cls: 'ert-time-reference-open' });
            setIcon(button.createSpan(), icons[reference.kind]);
            button.createSpan({ text: reference.label });
            button.createSpan({ cls: 'ert-time-reference-date', text: this.modeState().alt ? `${referenceDateLabel(reference)} · ${t('timeReferences.earthCalendar')}` : referenceDateLabel(reference) });
            button.createSpan({ text: t(`timeReferences.kinds.${reference.kind}`) });
            tooltip(button, [reference.passage, displayName(item.row.basename)].filter(Boolean).join(' · '));
        }
        const cell = body.createEl('tr', { cls: 'ert-time-reference-row' }).createEl('td'); cell.colSpan = columnCount;
        if (snapshot.problems.length) cell.createSpan({ text: snapshot.problems[0].index < 0
            ? t('timeReferences.invalidArray') : t('timeReferences.invalidEntry', { number: snapshot.problems[0].index + 1 }) });
        const manage = cell.createEl('button', { text: t('timeReferences.manage') });
        manage.dataset.timeReferenceManage = item.row.path;
    }

    /**
     * The number cell: the number on the scene's status fill, then the row's
     * control panel (see renderControls). Time references and query counts
     * follow on the rows that have them.
     */
    private renderNumberCell(cell: HTMLElement, item: TableItem, today: Date): void {
        const { row, frontmatter } = item;
        const chip = cell.createDiv({ cls: 'ert-timetable__chip-wrap' }).createDiv({ cls: 'ert-timetable__chip' });
        const svg = chip.createSvg('svg', { attr: { viewBox: '0 0 40 22', width: '40', height: '22', 'aria-hidden': 'true' } });
        const rect = svg.createSvg('rect', { cls: 'ert-timetable__chip-cell', attr: { x: '1', y: '1', width: '38', height: '20', rx: '3' } });
        if (row.kind === 'scene') {
            const { settings } = this.plugin;
            const fill = sceneNumberFill(frontmatter, settings, this.patternPrefix);
            const { looks, ink } = this.numberPaint;
            rect.setAttribute('fill', fill);
            svg.setCssProps({ '--ert-chip-ink': ink(fill) });
            const tile = readStatusTile(fill);
            if (tile && looks[tile.status].pattern) {
                svg.addClass('has-pattern');
                svg.setCssProps({ '--ert-chip-backing': statusBase(tile.status, settings.publishStageColors[tile.stage as keyof typeof settings.publishStageColors], looks) }); // SAFE: sceneNumberFill names one of these stages
            }
        }
        const label = svg.createSvg('text', {
            cls: 'ert-timetable__chip-text',
            attr: { x: '20', y: '11.5', 'text-anchor': 'middle', 'dominant-baseline': 'central' },
        });
        label.textContent = row.prefix ?? '–'; // SAFE: A dash marks an unnumbered row.
        tooltip(chip, this.chipTooltip(row, frontmatter, today), 'right');
        if (row.kind === 'scene') {
            chip.addClass('ert-timetable__pick');
            chip.dataset.pick = 'status';
            chip.setAttr('role', 'button');
            chip.setAttr('aria-haspopup', 'menu');
        }

        if (SELECTABLE_KINDS.has(row.kind)) this.renderControls(cell, item, today);
        if (row.kind === 'scene' && frontmatter?.[TIME_REFERENCES_KEY] !== undefined) {
            const toggle = cell.createEl('button', { cls: 'ert-time-reference-toggle clickable-icon' });
            const count = readTimeReferences(frontmatter[TIME_REFERENCES_KEY], row.path).references.length;
            toggle.setAttr('aria-expanded', String(this.expandedReferences.has(row.path)));
            setAccessibleLabel(toggle, t('timeReferences.references', { count }));
            setIcon(toggle, this.expandedReferences.has(row.path) ? 'chevron-down' : 'history');
        }
    }

    /**
     * A row's control panel beside its number, each control in its own place
     * so they line up down the table:
     * - the stage letter (a sketch's chevron), which the checkbox replaces on
     *   hover and while rows are picked;
     * - a pencil while Pending Edits holds text, and a Synopsis icon: hover
     *   either to read it in full without scrolling to its column;
     * - for a scene, the due dot, which + (a day later) and ++ (a week later)
     *   replace on hover until the scene is complete; for a sketch or an
     *   unclassed note, Promote.
     */
    private renderControls(cell: HTMLElement, item: TableItem, today: Date): void {
        const { row, frontmatter } = item;
        const { settings } = this.plugin;
        const vitals = sceneVitals(frontmatter, settings, today);

        const slot = cell.createSpan({ cls: 'ert-timetable__slot' });
        if (row.kind === 'scene') {
            const letter = slot.createSpan({ cls: 'ert-timetable__stage', text: vitals.stage.charAt(0).toUpperCase() });
            const colors: Record<string, string> = settings.publishStageColors;
            const color = colors[vitals.stage];
            if (color) letter.setCssProps({ '--ert-timetable-stage': color });
        }
        if (row.kind === 'sketch') {
            const open = this.drawerIsOpen(row.path);
            const toggle = slot.createEl('button', { cls: 'ert-timetable__drawer-toggle clickable-icon' });
            toggle.setAttr('aria-expanded', String(open));
            setAccessibleLabel(toggle, t('ui.timetable.toggleSketch'));
            setIcon(toggle, open ? 'chevron-down' : 'chevron-right');
        }
        const checkbox = slot.createEl('input', { cls: 'ert-timetable__select', type: 'checkbox' });
        checkbox.checked = this.selected.has(row.path);
        setAccessibleLabel(checkbox, t('ui.timetable.bulkPick', { name: displayName(row.basename) }));
        cell.closest('tr')?.toggleClass('is-selected', checkbox.checked);

        this.renderTextControl(cell, 'pending', 'pencil-line', vitals.pending === null ? null : t('ui.timetable.vitalsPending', { text: vitals.pending }));
        this.renderTextControl(cell, 'synopsis', 'align-left', t('ui.timetable.synopsisFull', { text: vitals.synopsis ?? t('ui.timetable.synopsisEmpty') }), vitals.synopsis === null);

        const last = cell.createSpan({ cls: 'ert-timetable__due-slot' });
        if (row.kind !== 'scene') {
            const promote = last.createEl('button', { cls: 'ert-timetable__promote clickable-icon' });
            setIcon(promote, 'file-up');
            setAccessibleLabel(promote, t('ui.timetable.promote'));
            return;
        }
        if (vitals.due.kind === 'late' || vitals.due.kind === 'soon') last.createSpan({ cls: ['ert-timetable__due-dot', `is-${vitals.due.kind}`] });
        if (vitals.complete) return;
        const steps = last.createSpan({ cls: 'ert-timetable__due-steps' });
        for (const [text, days, label] of [['+', 1, t('ui.timetable.dueStepDay')], ['++', 7, t('ui.timetable.dueStepWeek')]] as const) {
            const step = steps.createEl('button', { cls: 'ert-timetable__due-step', text });
            step.dataset.days = String(days);
            tooltip(step, label, 'bottom');
        }
    }

    /**
     * The pencil, only while Pending Edits holds text (otherwise its place
     * stays empty, so the icons line up), or the Synopsis icon, on every row
     * and fainter when the Synopsis is empty.
     */
    private renderTextControl(cell: HTMLElement, kind: 'pending' | 'synopsis', icon: string, label: string | null, empty = false): void {
        const control = cell.createSpan({ cls: ['ert-timetable__text-control', `is-${kind}`] });
        if (label === null) return;
        control.dataset.peek = kind;
        control.toggleClass('is-empty', empty);
        setIcon(control, icon);
        setAccessibleLabel(control, label);
    }

    private chipTooltip(row: TimetableRow, frontmatter: Record<string, unknown> | undefined, today: Date): string {
        switch (row.kind) {
            case 'scene': {
                const status = normalizeStatus(readFrontmatterProperty(frontmatter, 'Status'));
                const vitals = sceneVitals(frontmatter, this.plugin.settings, today);
                const overdue = vitals.due.kind === 'late';
                const label = overdue ? t('ui.timetable.statusOverdue') : (status === 'Completed' ? 'Complete' : (status || 'Todo'));
                const parts = [t('ui.timetable.sceneStatus', { status: label, stage: vitals.stage })];
                if (vitals.due.kind === 'late' || vitals.due.kind === 'soon') parts.push(t('ui.timetable.vitalsDue', { when: formatDueLabel(vitals.due, today) }));
                return parts.join(' · ');
            }
            case 'beat': return t('ui.timetable.beatRow');
            case 'sketch': return t('ui.timetable.sketchRow');
            case 'unclassed': return t('ui.timetable.unclassedRow');
            case 'otherClass': return t('ui.timetable.otherClassRow', { className: row.className ?? '' }); // SAFE: An unnamed class has no text to interpolate.
        }
    }

    private renderRingsHeader(cell: HTMLElement, layout: RingLayout): void {
        const grid = cell.createDiv({ cls: 'ert-timetable__ring-grid' });
        layout.order.forEach(name => {
            const square = grid.createSpan({ cls: 'ert-timetable__ring is-member' });
            square.setCssProps({ '--ert-timetable-ring': ringColorCss(layout, name) });
        });
        const names = layout.order.map((name, index) => layout.offWheel.has(name)
            ? t('ui.timetable.ringOffWheel', { number: index + 1, name })
            : `${index + 1}. ${name}`);
        tooltip(grid, t('ui.timetable.ringsHeader', { list: names.join(' · ') }), 'bottom');
    }

    private renderRingsCell(cell: HTMLElement, row: TimetableRow, layout: RingLayout): void {
        const grid = cell.createDiv({ cls: 'ert-timetable__ring-grid' });
        const members = new Set(row.subplots);
        // Scenes are in their rings; sketches and unclassed notes only plan to be.
        const memberClass = row.kind === 'scene' ? 'is-member' : 'is-planned';
        for (const name of layout.order) {
            const square = grid.createSpan({ cls: 'ert-timetable__ring' });
            if (!members.has(name)) continue;
            square.addClass(memberClass);
            square.setCssProps({ '--ert-timetable-ring': ringColorCss(layout, name) });
        }
        const list = layout.order.filter(name => members.has(name)).join(', ');
        const text = list.length === 0
            ? t('ui.timetable.ringsNone')
            : (row.kind === 'scene' ? t('ui.timetable.ringsIn', { list }) : t('ui.timetable.ringsPlanned', { list }));
        tooltip(grid, text, 'right');
    }

    /** Shift's gap since the previous dated row, or the runtime view's running time. */
    private renderMicroCell(cell: HTMLElement, row: TimetableRow, kind: 'gap' | 'running', mode: ModeContext): void {
        cell.addClass('ert-timetable__micro');
        const { chronologue } = mode;
        if (kind === 'gap') {
            if (!chronologue) return;
            const gap = chronologue.gap.get(row.path);
            if (typeof gap !== 'number') return;
            const text = chronologue.profile ? formatElapsedTimePlanetary(gap, chronologue.profile) : formatElapsedTime(gap);
            cell.setText(formatChronologueGap(gap, getFormattingLocale(), chronologue.profile));
            tooltip(cell, `${gap < 0 ? '−' : ''}${text}`, 'bottom');
            return;
        }
        const total = mode.running?.get(row.path);
        if (row.kind === 'scene' && typeof total === 'number' && total > 0) cell.setText(formatRuntimeValue(total));
    }

    /** Gossamer: a beat's latest score for the selected signal, its change, and its expected range. */
    private renderGossamerScore(cell: HTMLElement, frontmatter: Record<string, unknown> | undefined): void {
        const badge = cell.createSpan({ cls: 'ert-timetable__gossamer' });
        const latest = latestGossamerScore(frontmatter ?? {}, this.plugin.gossamerSelectedSignal); // SAFE: A note with no metadata has no saved score.
        if (!latest) {
            badge.addClass('is-empty');
            badge.setText(t('ui.timetable.gossamerNotScored'));
            return;
        }
        badge.createSpan({ cls: 'ert-timetable__gossamer-score', text: String(latest.score) });
        if (latest.previous !== undefined && latest.previous !== latest.score) {
            const delta = latest.score - latest.previous;
            badge.createSpan({ cls: ['ert-timetable__gossamer-delta', delta > 0 ? 'is-up' : 'is-down'], text: `${delta > 0 ? '+' : '−'}${Math.abs(delta)}` });
        }
        const range = parseRange(firstText(readFrontmatterProperty(frontmatter, 'Range')));
        if (range) {
            badge.createSpan({ cls: 'ert-timetable__gossamer-range', text: t('ui.timetable.gossamerRange', { min: range.min, max: range.max }) });
            badge.toggleClass('is-out-of-range', !isScoreInRange(latest.score, range));
        }
        if (latest.justification) tooltip(badge, t('ui.gossamerScoreModal.latestJustification', { justification: latest.justification }), 'bottom');
    }

    private renderValueCell(cell: HTMLElement, item: TableItem, property: BasesPropertyId, cells: CellContext): void {
        const { entry, frontmatter, row } = item;
        const { mode } = cells;
        const { type, name } = parsePropertyId(property);
        if (type === 'file' && name === 'name') {
            cell.addClass('ert-timetable__name');
            cell.setText(displayName(entry.file.basename));
            return;
        }
        if (type === 'note' && this.isWhenProperty(name)) {
            this.renderWhenCell(cell, item, name, cells);
            return;
        }
        const value = entry.getValue(property);
        const empty = !value || !value.isTruthy();
        const mappings = getActiveFrontmatterMappings(this.plugin.settings);
        const canonical = type === 'note' ? canonicalizeFrontmatterKey(name, mappings) : '';
        if (!empty && !this.renderReadout(cell, item, canonical, name, cells)) value.renderTo(cell, this.plugin.app.renderContext);
        if (!empty && canonical === 'Character') this.renderCompactCharacters(cell, item, name);
        // Status, Publish Stage and Act have fixed values: a click offers them. Beats and other classes are left alone.
        if (PICKABLE_PROPERTIES.has(canonical) && row.kind !== 'otherClass' && (canonical === 'Act' || row.kind === 'scene')) {
            cell.addClass('ert-timetable__pick');
            cell.dataset.pick = canonical;
            setIcon(cell.createSpan({ cls: 'ert-timetable__pick-icon' }), 'chevron-down');
        }
        // Progress: an overdue scene's Due stands out.
        if (mode.state.mode === 'progress' && canonical === 'Due' && row.kind === 'scene') {
            const due = readFrontmatterProperty(frontmatter, name);
            const complete = normalizeStatus(readFrontmatterProperty(frontmatter, 'Status')) === 'Completed';
            cell.toggleClass('is-overdue', !complete && typeof due === 'string' && isOverdueDateString(due));
        }
        // A sketch without a Synopsis shows its first line of text instead.
        if (empty && row.kind === 'sketch' && canonical === 'Synopsis') {
            this.synopsisFromBody.set(row.path, cell);
        }
    }

    /** Compact character names and open their notes in the timetable reading pane. */
    private renderCompactCharacters(cell: HTMLElement, item: TableItem, property: string): void {
        const raw = readFrontmatterProperty(item.frontmatter, property);
        const values = Array.isArray(raw) ? raw : [raw];
        if (!values.every((value): value is string => typeof value === 'string' && value.trim().length > 0)) return;
        const people = this.characterDetails(item.row.path, values);
        cell.empty();
        cell.addClass('ert-timetable__characters');
        setTooltip(cell, people.map(person => person.name).join(' · '));
        people.forEach((person, index) => {
            const character = cell.createSpan({ cls: 'ert-timetable__character' });
            if (index > 0) character.createSpan({ cls: 'ert-timetable__character-separator', text: '·', attr: { 'aria-hidden': 'true' } });
            if (person.image) {
                const image = character.createEl('img', { cls: 'ert-timetable__character-image', attr: { alt: '', src: person.image } });
                this.panelEvents?.registerDomEvent(image, 'error', () => image.remove());
            }
            const shortName = this.shortCharacterName(person.name);
            this.renderCharacterName(character, person, shortName);
        });
    }

    /**
     * When, short: "Fri Apr 6 · 7PM", the year left to the header when every
     * row shares it, and the Duration beside it while its own column is hidden.
     * Hover shows the long form and the Duration as written.
     */
    private renderWhenCell(cell: HTMLElement, item: TableItem, name: string, cells: CellContext): void {
        const raw = readFrontmatterProperty(item.frontmatter, name);
        const text = typeof raw === 'string' ? raw.trim() : '';
        const when = text ? parseWhenField(text) : null;
        cell.addClass('ert-timetable__when');
        // A row on another clock than its day heading: the icon Scene details uses for that clock, with both times.
        const other = cells.mode.chronologue?.dayClock.get(item.row.path);
        const otherClock = () => {
            if (!other) return;
            const icon = cell.createSpan({ cls: 'ert-timetable__when-clock' });
            setIcon(icon, other.world ? 'orbit' : 'globe');
            tooltip(icon, other.text, 'bottom');
        };
        if (!when) {
            // A When on another world's calendar, as written.
            cell.createSpan({ text });
            otherClock();
            return;
        }
        const hasClock = whenTextHasClock(text);
        const profile = cells.mode.chronologue?.profile ?? null;
        const full = this.formatWhen(when, hasClock, profile, this.noteTiming(item).clock?.moment);
        cell.createSpan({ text: profile ? full : formatTableWhen(when, hasClock, cells.whenYear === null, undefined, cells.whenSpansEras) });
        otherClock();
        const durationRaw = cells.durationInWhen ? readFrontmatterProperty(item.frontmatter, authorKeyFor('Duration', this.plugin.settings)) : undefined;
        const duration = typeof durationRaw === 'string' ? durationRaw.trim() : '';
        const compact = duration ? formatCompactDuration(duration) : null;
        if (compact) cell.createSpan({ cls: 'ert-timetable__duration', text: compact });
        tooltip(cell, compact ? `${full} · ${duration}` : full, 'bottom');
    }

    /**
     * Columns that read better drawn than written: Due as relative time, Words
     * with a bar against the book's median, Runtime and Iteration as badges.
     * False leaves the cell to Obsidian's own rendering.
     */
    private renderReadout(cell: HTMLElement, item: TableItem, canonical: string, name: string, cells: CellContext): boolean {
        const { settings } = this.plugin;
        const { frontmatter, row } = item;
        if (canonical === 'Due') {
            const complete = normalizeStatus(readFrontmatterProperty(frontmatter, authorKeyFor('Status', settings))) === 'Completed';
            const due = dueStatus(readFrontmatterProperty(frontmatter, name), complete, cells.today);
            if (due.kind === 'none') return false;
            this.renderDue(cell, due, cells.today);
            return true;
        }
        if (canonical === 'Words' && row.kind === 'scene') {
            const words = Number(readFrontmatterProperty(frontmatter, name));
            const bookId = getBookIdForPath(settings.books, row.path);
            const median = bookId ? cells.wordMedians.get(bookId) : undefined;
            if (!Number.isFinite(words) || words <= 0 || median === undefined) return false;
            this.renderWords(cell, words, median);
            return true;
        }
        if (canonical === 'Runtime') {
            const seconds = readRuntimeSeconds(frontmatter, settings);
            if (seconds === null || seconds <= 0) return false;
            this.renderBadge(cell, 'timer', formatRuntimeValue(seconds));
            return true;
        }
        if (canonical === 'Iteration') {
            const iteration = Number(firstText(readFrontmatterProperty(frontmatter, name)));
            if (!Number.isFinite(iteration)) return false;
            this.renderBadge(cell, 'repeat', iteration.toLocaleString(getFormattingLocale()));
            return true;
        }
        return false;
    }

    /** Due: "4 days ago" (late), "tomorrow" (within a week), the date further out, a check and the day for a complete scene. */
    private renderDue(cell: HTMLElement, due: Exclude<DueStatus, { kind: 'none' }>, today: Date): void {
        const label = cell.createSpan({ cls: ['ert-timetable__due', `is-${due.kind}`] });
        if (due.kind === 'done') setIcon(label.createSpan({ cls: 'ert-timetable__due-icon' }), 'check');
        label.createSpan({ text: formatDueLabel(due, today) });
        tooltip(label, formatLongDate(due.date), 'bottom');
    }

    /** Words: draft-length color and threshold, with the book's median marked separately. */
    private renderWords(cell: HTMLElement, words: number, median: number): void {
        const locale = getFormattingLocale();
        const bar = wordBar(words, median);
        const wrap = cell.createSpan({ cls: 'ert-timetable__words' });
        wrap.createSpan({ cls: 'ert-timetable__words-count', text: words.toLocaleString(locale) });
        const raw = this.plugin.settings.inquiryCorpusThresholds;
        const thresholds = {
            emptyMax: Number.isFinite(raw?.emptyMax) ? raw!.emptyMax : 10,
            sketchyMin: Number.isFinite(raw?.sketchyMin) ? raw!.sketchyMin : 100,
            mediumMin: Number.isFinite(raw?.mediumMin) ? raw!.mediumMin : 300,
            substantiveMin: Number.isFinite(raw?.substantiveMin) ? raw!.substantiveMin : 1000,
        };
        const tier = getInquiryCorpusTier(words, thresholds);
        const track = wrap.createSpan({ cls: `ert-timetable__words-bar is-tier-${tier}` });
        track.toggleClass('is-over', bar.over);
        const scale = Math.max(median * 2, thresholds.substantiveMin * 1.05);
        track.setCssProps({ '--ert-timetable-words-median': `${median / scale * 100}%` });
        track.createSpan({ cls: 'ert-timetable__words-fill' }).setCssProps({ '--ert-timetable-words-fill': `${Math.min(100, words / scale * 100)}%` });
        track.createSpan({ cls: 'ert-timetable__words-threshold' }).setCssProps({ '--ert-timetable-words-threshold': `${thresholds.substantiveMin / scale * 100}%` });
        const label = tier === 'empty' ? t('settings.inquiry.corpusTier.empty') : tier === 'sketchy' ? t('settings.inquiry.corpusTier.sketchy') : tier === 'medium' ? t('settings.inquiry.corpusTier.medium') : t('settings.inquiry.corpusTier.substantive');
        tooltip(wrap, `${label} · ${t('ui.timetable.wordsVsMedian', {
            words: words.toLocaleString(locale),
            ratio: new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(words / median),
            median: Math.round(median).toLocaleString(locale),
        })} · ${t('ui.timetable.wordsSubstantiveTick', { count: thresholds.substantiveMin.toLocaleString(locale) })}`, 'bottom');
    }

    private renderBadge(cell: HTMLElement, icon: string, text: string): void {
        const badge = cell.createSpan({ cls: 'ert-timetable__badge' });
        setIcon(badge.createSpan({ cls: 'ert-timetable__badge-icon' }), icon);
        badge.createSpan({ text });
    }

    /** The When column, under the author's own key name when they mapped one. */
    private isWhenProperty(name: string): boolean {
        if (name.toLowerCase() === 'when') return true;
        const mappings = getActiveFrontmatterMappings(this.plugin.settings);
        return mappings?.[name] === 'When';
    }
}
