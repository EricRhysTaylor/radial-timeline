/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Timetable: row model
 * -------------------------
 * Pure functions that turn a note's frontmatter into a table row, order rows
 * the way the wheel does, and lay out the Rings column. The Bases view
 * (`TimetableView`) does the rendering; nothing here touches the DOM.
 */

import type { RadialTimelineSettings, TimelineItem } from '../types';
import { classifyForPromotion } from '../services/PromoteToSceneService';
import { actCountForPath, clampActNumber } from '../utils/acts';
import { frontmatterValueToText, getActiveFrontmatterMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';
import { compareNatural, comparePrefixTokens, extractPrefixToken } from '../utils/prefixOrder';
import { isStoryBeat } from '../utils/sceneHelpers';
import { getFillForScene } from '../renderer/utils/SceneFill';
import { statusLooks } from '../renderer/utils/statusLook';
import { formatLocalDateKey, isOverdueDateString, parseWhenField } from '../utils/date';
import { normalizeStatus } from '../utils/text';
import { whenTextHasClock } from '../utils/whenFormat';
import { parseRuntimeField } from '../utils/runtimeEstimator';
import { formatHoverMetadataValue } from '../utils/hoverMetadata';
import { hexToRgb } from '../utils/colour';
import { compareDateCategories, dateColoringRows, fixedColoringGroups, readDateGrouping, type DateGrouping } from './coloringDates';
import { getMainPlotName } from '../utils/mainPlot';
import { assignSubplotColors, subplotColorCss, type OwnSubplotColors, type SubplotColor, type SubplotPalette } from '../renderer/utils/subplotColors';
import { readSceneId } from '../utils/sceneIds';
import { shownSceneWhen, shownSceneZone, type SceneClock, type ZoneProblem } from '../utils/sceneClock';
import type { StoryZone } from '../utils/timeZones';
import type { NoteTiming } from '../utils/sceneTiming';

/**
 * - `scene`: on the wheel.
 * - `beat`: a story beat, shown as a quiet divider row.
 * - `sketch`: `Class: Sketch`, shown only in the table.
 * - `unclassed`: no Class, so the timeline can't see it; Promote fixes it.
 * - `otherClass`: Backdrop, matter pages and every other class; never promoted.
 */
export type TimetableRowKind = 'scene' | 'beat' | 'sketch' | 'unclassed' | 'otherClass';

export interface TimetableRow {
    path: string;
    basename: string;
    kind: TimetableRowKind;
    /** The note's Class, for otherClass rows. */
    className: string | null;
    /** Numeric filename prefix ("67.4"), or null for an unnumbered note. */
    prefix: string | null;
    /** The act the row sits in. Scenes and beats default to Act 1 as on the wheel; other notes may have none. */
    act: number | null;
    /** Subplot memberships. Scenes always have at least Main Plot; sketches list planned rings. */
    subplots: string[];
    /** An unclassed note that still carries a scene ID: a scene taken off the timeline (right-click → Remove from timeline). */
    removedScene: boolean;
}

function readSubplots(value: unknown): string[] {
    const raw = Array.isArray(value) ? value : (value === undefined || value === null ? [] : [value]);
    return raw.map(item => frontmatterValueToText(item).trim()).filter(name => name.length > 0);
}

function readAct(value: unknown, actCount: number): number | null {
    if (value === undefined || value === null || value === '') return null;
    const n = Number(Array.isArray(value) ? value[0] : value);
    if (!Number.isFinite(n)) return null;
    return clampActNumber(n, actCount);
}

/** Build the row for one note from its raw frontmatter. */
export function buildTableRow(
    path: string,
    basename: string,
    rawFrontmatter: Record<string, unknown> | undefined,
    settings: RadialTimelineSettings
): TimetableRow {
    const actCount = actCountForPath(settings, path);
    const fm = rawFrontmatter ? normalizeFrontmatterKeys(rawFrontmatter, getActiveFrontmatterMappings(settings)) : {};
    const promotion = classifyForPromotion(fm);

    let kind: TimetableRowKind;
    let className: string | null = null;
    if (promotion.kind === 'alreadyScene') kind = 'scene';
    else if (promotion.kind === 'eligible') kind = promotion.fromSketch ? 'sketch' : 'unclassed';
    else if (isStoryBeat(promotion.className)) kind = 'beat';
    else {
        kind = 'otherClass';
        className = promotion.className;
    }

    const act = readAct(fm.Act, actCount);
    const subplots = readSubplots(fm.Subplot);
    return {
        path,
        basename,
        kind,
        className,
        prefix: extractPrefixToken(basename),
        act: act ?? (kind === 'scene' || kind === 'beat' ? 1 : null),
        subplots: kind === 'scene' && subplots.length === 0 ? [getMainPlotName()] : (kind === 'beat' || kind === 'otherClass' ? [] : subplots),
        removedScene: kind === 'unclassed' && readSceneId(rawFrontmatter) !== undefined,
    };
}

/**
 * Whether a note belongs in the Timetable view. Scenes, beats, sketches and
 * scenes taken off the timeline do wherever they sit in a book folder, as on
 * the wheel. Other notes (drafts
 * waiting for Promote, front matter) do at a book folder's top level, but not
 * in its subfolders, where a book keeps its feedback, cuts and publishing
 * material. A note outside every book folder (an author's own filter) does.
 */
export function belongsInTimetable(row: TimetableRow, bookFolders: string[]): boolean {
    if (row.kind === 'scene' || row.kind === 'beat' || row.kind === 'sketch' || row.removedScene) return true;
    const folder = row.path.includes('/') ? row.path.slice(0, row.path.lastIndexOf('/')) : '';
    // The deepest book folder holding the note decides, in case one book folder sits inside another.
    const book = bookFolders
        .map(entry => entry.trim().replace(/\/+$/, ''))
        .filter(entry => entry.length > 0 && row.path.startsWith(`${entry}/`))
        .sort((a, b) => b.length - a.length)[0];
    return book === undefined || folder === book;
}

/** A note's name as the table shows it: the number prefix lives in the number cell, so it isn't repeated. */
export function displayName(basename: string): string {
    return basename.replace(/^\s*\d+(?:\.\d+)?\s+/, '');
}

/**
 * Manuscript order, as on the wheel: act first, then the filename's number
 * prefix, then the name. Rows without an act come last.
 */
export function compareManuscriptRows(a: TimetableRow, b: TimetableRow): number {
    const actA = a.act ?? Number.POSITIVE_INFINITY;
    const actB = b.act ?? Number.POSITIVE_INFINITY;
    if (actA !== actB) return actA < actB ? -1 : 1;
    const prefixCmp = comparePrefixTokens(a.prefix, b.prefix);
    if (prefixCmp !== 0) return prefixCmp;
    return compareNatural(a.basename, b.basename);
}

/** A row, or a divider drawn before the first row of a new act (or, in Chronologue order, a new day). */
export type TimetableLine =
    /** `chapter`: the chapter the row sits under (Narrative outline), or null outside any. */
    | { type: 'row'; row: TimetableRow; chapter?: number | null }
    | { type: 'act'; act: number | null }
    /** `unplaced`: the rows whose When can't be placed in time (a Time zone the plugin can't read). */
    /** `zone`: the clock the day is counted on, the one its first row is labelled on. */
    | { type: 'day'; day: Date | null; unplaced?: boolean; zone?: StoryZone; /** The real moment of the row that opened the day. */ moment?: number }
    | TimetableChapterLine;

/** A chapter heading in the Narrative outline, above its first scene row in each act. */
export interface TimetableChapterLine {
    type: 'chapter';
    chapter: number;
    title: string;
    /** The chapter began before this act's divider and carries on here. */
    continued: boolean;
    /** The chapter's opening scene, where Read chapter starts. */
    firstPath: string;
    /** The scenes under this heading: the part of the chapter in this act, as Writing Studio's contents count it. */
    sceneCount: number;
}

/**
 * Add a chapter heading above the first scene row of each chapter (and again
 * after an act divider when a chapter runs into the next act). Each row is
 * tagged with the chapter it sits under, so a folded chapter can hide its
 * rows. A beat happens in the scene just before it, so it sits under that
 * scene's chapter, as in Writing Studio's contents. A sketch or note sits under
 * the open chapter only when the next scene in its act belongs to that chapter,
 * so one between two chapters stands between them. A scene in no chapter ends
 * the open one. Rows keep their order; headings only interleave.
 */
export function withChapterHeadings(
    lines: TimetableLine[],
    chapterOf: ReadonlyMap<string, number>,
    chapters: readonly { title: string; scenePaths: readonly string[] }[],
): TimetableLine[] {
    const result: TimetableLine[] = [];
    let open: number | null = null;
    let heading: TimetableChapterLine | null = null;
    /** The chapter of the next scene row before the next act divider, or null. */
    const nextSceneChapter = (from: number): number | null => {
        for (let i = from + 1; i < lines.length; i++) {
            const next = lines[i];
            if (next.type === 'act') return null;
            if (next.type === 'row' && next.row.kind === 'scene') return chapterOf.get(next.row.path) ?? null;
        }
        return null;
    };
    for (const [position, line] of lines.entries()) {
        if (line.type === 'act') { open = null; heading = null; result.push(line); continue; }
        if (line.type !== 'row') { result.push(line); continue; }
        if (line.row.kind === 'beat') {
            // `open` is the chapter of the scene just before the beat in this act, if any.
            result.push({ ...line, chapter: open });
            continue;
        }
        if (line.row.kind !== 'scene') {
            result.push({ ...line, chapter: open !== null && nextSceneChapter(position) === open ? open : null });
            continue;
        }
        const chapter = chapterOf.get(line.row.path) ?? null;
        if (chapter !== null && chapter !== open) {
            const resolved = chapters[chapter];
            heading = {
                // Continued: the chapter opened before this scene, in an earlier act
                // (the table may render each act's group on its own).
                type: 'chapter', chapter, title: resolved.title, continued: resolved.scenePaths[0] !== line.row.path,
                firstPath: resolved.scenePaths[0], sceneCount: 0,
            };
            result.push(heading);
        }
        if (chapter === null) heading = null;
        if (heading) heading.sceneCount += 1;
        open = chapter;
        result.push({ ...line, chapter: open });
    }
    return result;
}

/**
 * Insert act dividers between rows when a group spans more than one act.
 * A group that holds a single act (for example, a table grouped by Act) gets
 * none, because its header already names the act.
 */
export function withActDividers(rows: TimetableRow[]): TimetableLine[] {
    const acts = new Set(rows.map(row => row.act));
    if (acts.size <= 1) return rows.map(row => ({ type: 'row', row }));
    const lines: TimetableLine[] = [];
    let current: number | null | undefined;
    for (const row of rows) {
        if (row.act !== current) {
            lines.push({ type: 'act', act: row.act });
            current = row.act;
        }
        lines.push({ type: 'row', row });
    }
    return lines;
}

export interface RingLayout {
    /** Ring names in slot order: the wheel's ring order, then rings only sketches use. */
    order: string[];
    /** Each ring's color, as the wheel assigns it (renderer/utils/subplotColors). */
    colors: Map<string, SubplotColor>;
    /** Rings the wheel doesn't draw yet (only planned on sketches or unclassed notes). */
    offWheel: Set<string>;
}

/**
 * Lay out the Rings column. Slots follow the wheel's ring order
 * (`masterSubplotOrder`) so a plotline reads straight down the table. Rings
 * that only sketches or unclassed notes use go last, alphabetically. Colors
 * follow the same order through the one subplot color rule, so the wheel's
 * rings keep the wheel's colors and planned rings take the next ones.
 */
export function buildRingLayout(
    wheelOrder: string[],
    own: OwnSubplotColors,
    palette: SubplotPalette,
    rows: TimetableRow[]
): RingLayout {
    const wheel = wheelOrder.filter(name => name !== 'Backdrop' && name !== 'MicroBackdrop');
    const known = new Set(wheel);
    const extra = [...new Set(rows.flatMap(row => row.subplots))]
        .filter(name => !known.has(name))
        .sort((a, b) => a.localeCompare(b));
    const order = [...wheel, ...extra];
    return { order, colors: assignSubplotColors(order, own, palette), offWheel: new Set(extra) };
}

/** The CSS color a ring in the layout paints with. */
export function ringColorCss(layout: RingLayout, name: string): string {
    const color = layout.colors.get(name);
    if (!color) throw new Error(`Ring "${name}" is not in this ring layout.`);
    return subplotColorCss(color);
}

/**
 * The status fill for a scene's number cell: exactly what the wheel paints
 * that scene's cell (`getFillForScene`), with pattern references rewritten to
 * the table's own pattern defs.
 */
export function sceneNumberFill(
    rawFrontmatter: Record<string, unknown> | undefined,
    settings: RadialTimelineSettings,
    patternIdPrefix: string
): string {
    const fm = rawFrontmatter ? normalizeFrontmatterKeys(rawFrontmatter, getActiveFrontmatterMappings(settings)) : {};
    const item: TimelineItem = {
        date: '',
        itemType: 'Scene',
        status: fm.Status as string | string[] | undefined,
        'Publish Stage': fm['Publish Stage'] as string | undefined,
        due: typeof fm.Due === 'string' ? fm.Due : undefined,
    };
    return getFillForScene(item, settings.publishStageColors, undefined, undefined, undefined, false, false, statusLooks(settings)).replace(/url\(#plaid/g, `url(#${patternIdPrefix}plaid`);
}


// ── Chronologue ────────────────────────────────────────────────────────

/** A note's When, read the way the timeline reads it, and whether the YAML names a clock time. */
export function readWhen(
    rawFrontmatter: Record<string, unknown> | undefined,
    settings: RadialTimelineSettings
): { when: Date | null; hasClock: boolean } {
    const fm = rawFrontmatter ? normalizeFrontmatterKeys(rawFrontmatter, getActiveFrontmatterMappings(settings)) : {};
    const raw = fm.When;
    if (typeof raw !== 'string' || raw.trim() === '') return { when: null, hasClock: false };
    return { when: parseWhenField(raw.trim()), hasClock: whenTextHasClock(raw) };
}

/**
 * A row's place in story time, from the timeline's own reading of its When
 * (utils/sceneTiming): Earth time zones, Place notes, the Home time zone and
 * other worlds' calendars. `moment` is the real moment, which orders rows and
 * measures gaps; `when` is the day its divider names, on the clock Chronologue
 * labels it with. Both are null for a row with no When it can place.
 */
export interface StoryTime {
    /** The day and time a row is labelled with (`shownSceneWhen`). */
    when: Date | null;
    /** The real moment it sorts at. */
    moment: number | null;
    /** Why a row with a When has no moment: a Time zone that can't be read. */
    problem: ZoneProblem | null;
    /** The clock its When was read on. */
    clock: SceneClock | null;
}

/** A row's place in story order, from the timeline's own reading of its When (utils/sceneTiming). */
export function storyTime(timing: NoteTiming): StoryTime {
    if (timing.problem) return { when: null, moment: null, problem: timing.problem, clock: null };
    if (!timing.when || !timing.clock) return { when: null, moment: null, problem: null, clock: null };
    return { when: shownSceneWhen(timing) ?? timing.when, moment: timing.clock.moment, problem: null, clock: timing.clock }; // SAFE: shownSceneWhen is undefined only without a when, checked above
}

/** Story order: the real moment first, then rows that can't be placed, then rows with no When; ties in manuscript order. */
export function compareChronologicalRows(
    a: { row: TimetableRow; moment: number | null; problem?: ZoneProblem | null },
    b: { row: TimetableRow; moment: number | null; problem?: ZoneProblem | null }
): number {
    const rank = (item: { moment: number | null; problem?: ZoneProblem | null }) => item.moment !== null ? 0 : item.problem ? 1 : 2;
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    if (a.moment !== null && b.moment !== null && a.moment !== b.moment) return a.moment - b.moment;
    return compareManuscriptRows(a.row, b.row);
}

/**
 * Day dividers between rows in story order: one before the first row of each later
 * day, and one before the rows that can't be placed. A row labelled with an earlier
 * day stays under the divider above it, so no day appears twice: in a book with no
 * Home time zone each row is labelled on its own clock, and 12:30 AM Tuesday in Rome
 * comes before 6 PM Monday in Minneapolis. The row's own When still names its day.
 */
export function withDayDividers(items: Array<{ row: TimetableRow; when: Date | null; problem?: ZoneProblem | null; clock?: SceneClock | null }>): TimetableLine[] {
    const lines: TimetableLine[] = [];
    let group: 'dated' | 'unplaced' | 'none' | undefined;
    let lastDay = -Infinity;
    for (const item of items) {
        const kind = item.problem ? 'unplaced' : item.when ? 'dated' : 'none';
        const day = item.when ? item.when.getFullYear() * 10_000 + item.when.getMonth() * 100 + item.when.getDate() : null;
        if (kind !== group || (day !== null && day > lastDay)) {
            lines.push(kind === 'unplaced' ? { type: 'day', day: null, unplaced: true }
                : { type: 'day', day: item.when, ...(item.clock ? { zone: shownSceneZone(item.clock), moment: item.clock.moment } : {}) });
            group = kind;
            if (day !== null) lastDay = day;
        }
        lines.push({ type: 'row', row: item.row });
    }
    return lines;
}

/** The clock each row's day heading is counted on, by path: the heading above it. Rows under no dated heading have none. */
export function dayZones(lines: readonly TimetableLine[]): Map<string, StoryZone> {
    const zones = new Map<string, StoryZone>();
    let zone: StoryZone | undefined;
    for (const line of lines) {
        if (line.type === 'day') zone = line.zone;
        else if (line.type === 'row' && zone) zones.set(line.row.path, zone);
    }
    return zones;
}

/** Shift: milliseconds since the previous dated row's real moment, or null where either is unknown. */
export function elapsedSincePrevious(moments: Array<number | null>): Array<number | null> {
    let previous: number | null = null;
    return moments.map(moment => {
        const gap = moment !== null && previous !== null ? moment - previous : null;
        if (moment !== null) previous = moment;
        return gap;
    });
}

/** Runtime: a scene's Runtime in seconds, read the way the timeline's Runtime overlay reads it. */
export function readRuntimeSeconds(
    rawFrontmatter: Record<string, unknown> | undefined,
    settings: RadialTimelineSettings
): number | null {
    const fm = rawFrontmatter ? normalizeFrontmatterKeys(rawFrontmatter, getActiveFrontmatterMappings(settings)) : {};
    const raw = fm.Runtime;
    return typeof raw === 'string' || typeof raw === 'number' ? parseRuntimeField(raw) : null;
}

/** Runtime: the running total through each row (rows without a Runtime add nothing). */
export function runningTotals(seconds: Array<number | null>): number[] {
    let total = 0;
    return seconds.map(value => {
        total += value !== null && value > 0 ? value : 0;
        return total;
    });
}

// ── Progress ───────────────────────────────────────────────────────────

export interface GroupProgress {
    scenes: number;
    complete: number;
    words: number;
    overdue: number;
}

/** Progress: scenes, how many are complete, their words, and how many are overdue. Only scenes count. */
export function groupProgress(
    items: Array<{ row: TimetableRow; frontmatter: Record<string, unknown> | undefined }>,
    settings: RadialTimelineSettings
): GroupProgress {
    const progress: GroupProgress = { scenes: 0, complete: 0, words: 0, overdue: 0 };
    const mappings = getActiveFrontmatterMappings(settings);
    for (const { row, frontmatter } of items) {
        if (row.kind !== 'scene') continue;
        const fm = frontmatter ? normalizeFrontmatterKeys(frontmatter, mappings) : {};
        progress.scenes += 1;
        const status = normalizeStatus(fm.Status);
        if (status === 'Completed') progress.complete += 1;
        const words = Number(fm.Words);
        if (Number.isFinite(words) && words > 0) progress.words += words;
        if (status !== 'Completed' && typeof fm.Due === 'string' && isOverdueDateString(fm.Due)) progress.overdue += 1;
    }
    return progress;
}

// ── Readouts: Due, Words and the vitals beside the number ──────────────

/** Due within this many days (and not late) counts as soon. */
export const DUE_SOON_DAYS = 7;

/**
 * Where a Due date stands. A complete scene's Due is the day it was
 * completed; any other is late, soon (within a week) or later. `days` counts
 * calendar days from today (negative when late).
 */
export type DueStatus =
    | { kind: 'none' }
    | { kind: 'done'; date: Date }
    | { kind: 'late' | 'soon' | 'later'; date: Date; days: number };

const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})/;

export function dueStatus(raw: unknown, complete: boolean, today: Date): DueStatus {
    const match = typeof raw === 'string' ? DATE_KEY.exec(raw.trim()) : null;
    if (!match) return { kind: 'none' };
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    if (!Number.isFinite(date.getTime())) return { kind: 'none' };
    if (complete) return { kind: 'done', date };
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    // Calendar days, rounded so a daylight-saving change doesn't shift the count.
    const days = Math.round((date.getTime() - start.getTime()) / 86_400_000);
    return { kind: days < 0 ? 'late' : (days <= DUE_SOON_DAYS ? 'soon' : 'later'), date, days };
}

/**
 * + and ++ in a row's control panel: the Due a number of days later. A late
 * Due, or none, counts from today, so one click brings a late scene back
 * into the future.
 */
export function steppedDue(raw: unknown, days: number, today: Date): string {
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const match = typeof raw === 'string' ? DATE_KEY.exec(raw.trim()) : null;
    const due = match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
    const base = due && Number.isFinite(due.getTime()) && due.getTime() > start.getTime() ? due : start;
    return formatLocalDateKey(new Date(base.getFullYear(), base.getMonth(), base.getDate() + days));
}

export interface SceneVitals {
    /** The publish stage, as the stage colors name it (Zero when unset). */
    stage: string;
    /** Pending Edits in full, or null when it is empty. */
    pending: string | null;
    /** The Synopsis in full, or null when it is empty. */
    synopsis: string | null;
    /** The Summary in full, or null when it is empty (Shift on the Synopsis icon). */
    summary: string | null;
    complete: boolean;
    due: DueStatus;
}

/** + and ++ move a late Due at once; any other (soon, later, none) may be deliberate, so they ask first. */
export function dueStepNeedsConfirm(due: DueStatus): boolean {
    return due.kind !== 'late';
}

/** A property's text as the author wrote it (a list one item per line), or null when there is none. */
function fullText(value: unknown): string | null {
    const text = (Array.isArray(value) ? value : [value]).map(item => frontmatterValueToText(item)).join('\n').trim();
    return text.length > 0 ? text : null;
}

/** What a row's control panel shows beside its number: the stage, pending edits, Synopsis and Due. */
export function sceneVitals(rawFrontmatter: Record<string, unknown> | undefined, settings: RadialTimelineSettings, today: Date): SceneVitals {
    const fm = rawFrontmatter ? normalizeFrontmatterKeys(rawFrontmatter, getActiveFrontmatterMappings(settings)) : {};
    const stages = Object.keys(settings.publishStageColors);
    const rawStage = frontmatterValueToText(Array.isArray(fm['Publish Stage']) ? fm['Publish Stage'][0] : fm['Publish Stage']).trim().toLowerCase();
    const stage = stages.find(candidate => candidate.toLowerCase() === rawStage) ?? (stages.includes('Zero') ? 'Zero' : (stages[0] ?? 'Zero'));
    const complete = normalizeStatus(fm.Status) === 'Completed';
    return {
        stage,
        pending: fullText(fm['Pending Edits']),
        synopsis: fullText(fm.Synopsis),
        summary: fullText(fm.Summary),
        complete,
        due: dueStatus(fm.Due, complete, today),
    };
}

/** The median of some numbers, or null for none. */
export function medianOf(values: number[]): number | null {
    if (values.length === 0) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** A scene's Words bar: the median sits at the midpoint and a full bar is twice it; `over` past that. */
export function wordBar(words: number, median: number): { fill: number; over: boolean } {
    if (median <= 0) return { fill: 0, over: false };
    const ratio = words / (2 * median);
    return { fill: Math.min(1, Math.max(0, ratio)), over: ratio > 1 };
}

// ── Lens ───────────────────────────────────────────────────────────────

/**
 * A view filter's identity, so a change to it can be told from a redraw; null
 * when it holds no condition (none set, or only empty groups).
 */
export function filterSignature(filter: unknown): string | null {
    const hasCondition = (node: unknown): boolean => {
        if (typeof node === 'string') return node.trim().length > 0;
        if (!node || typeof node !== 'object') return false;
        return Object.values(node).some(value => Array.isArray(value) ? value.some(hasCondition) : hasCondition(value));
    };
    return hasCondition(filter) ? JSON.stringify(filter) : null;
}

// ── Coloring the timeline by a column ──────────────────────────────────

/** Maximum categories painted simultaneously; every category remains available in the chooser. */
export const MAX_COLOR_VALUES = 8;

/** A value that reads as a number (an act, a chapter): the legend lists these in order. */
const NUMBER_VALUE = /^-?\d+(\.\d+)?$/;

/** A template field nobody filled in, such as "{{Character}}": no value at all. */
const UNFILLED_PLACEHOLDER = /^\{\{[^{}]*\}\}$/;

export interface ColoringCategory { value: string; count: number }
export type ColoringMatch = 'all' | 'any' | 'none' | 'only';
const COLORING_MATCHES: readonly ColoringMatch[] = ['all', 'any', 'none', 'only'];
export const isColoringMatch = (value: unknown): value is ColoringMatch => COLORING_MATCHES.some(match => match === value);
export type ColoringPlan =
    | { kind: 'ok'; values: Map<string, string>; legend: Array<ColoringCategory & { colorIndex: number }>; members: Map<string, string[]>; categories: ColoringCategory[]; multiValue: boolean }
    | { kind: 'none' };

/** The rarest of a scene's values among `from`, the first listed on a tie, so a name in nearly every scene can't color the whole book. */
function rarestValue(items: readonly string[], from: readonly string[], counts: ReadonlyMap<string, number>): string | undefined {
    let lead: string | undefined;
    for (const item of items) {
        if (from.includes(item) && (lead === undefined || (counts.get(item) ?? 0) < (counts.get(lead) ?? 0))) lead = item; // SAFE: a name not counted yet counts zero
    }
    return lead;
}

/** Discover every list member and paint up to eight chosen categories, each scene in its rarest one. */
export function planColoring(
    rows: Array<{ path: string; value: unknown }>,
    max: number = MAX_COLOR_VALUES,
    slotOrder: number[] = [],
    palette?: readonly string[],
): ColoringPlan {
    const values = new Map<string, string>();
    const members = new Map<string, string[]>();
    const counts = new Map<string, number>();
    let multiValue = false;
    for (const { path, value } of rows) {
        const items = [...new Set((Array.isArray(value) ? value : [value])
            .map(item => formatHoverMetadataValue(item).trim())
            .filter(text => text !== '' && !UNFILLED_PLACEHOLDER.test(text)))];
        if (items.length === 0) continue;
        multiValue ||= Array.isArray(value);
        members.set(path, items);
        for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
    }
    if (counts.size === 0) return { kind: 'none' };
    const categories = [...counts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([value, count]) => ({ value, count }));
    const chosen = palette === undefined ? categories.slice(0, max).map(entry => entry.value)
        : [...new Set(palette)].filter(value => counts.has(value)).slice(0, max);
    const legend = chosen.map((value, index) => ({ value, count: counts.get(value)!, colorIndex: slotOrder[index] ?? index }));
    if (legend.every(entry => NUMBER_VALUE.test(entry.value))) legend.sort((a, b) => Number(a.value) - Number(b.value));
    for (const [path, items] of members) {
        const lead = rarestValue(items, chosen, counts);
        if (lead !== undefined) values.set(path, lead);
    }
    return { kind: 'ok', values, legend, members, categories, multiValue };
}

/** The search types the key offers: with one name, with or without it; a one-value column can't hold two picks at once. */
export function coloringMatches(pickCount: number, multiValue: boolean): ColoringMatch[] {
    if (pickCount < 2) return ['all', 'none'];
    return multiValue ? ['all', 'any', 'none', 'only'] : ['any', 'none'];
}

/** The saved search type, or the first one this many picks offers; the saved choice returns when picks allow it. */
export function activeMatch(match: ColoringMatch, pickCount: number, multiValue: boolean): ColoringMatch {
    const offered = coloringMatches(pickCount, multiValue);
    return offered.includes(match) ? match : offered[0];
}

/** Which label a search type wears: the words follow how many names are picked. */
export function matchLabelKey(match: ColoringMatch, pickCount: number): string {
    if (pickCount < 2) return match === 'none' ? 'without' : 'with';
    if (pickCount > 2) return match;
    return { all: 'both', any: 'either', none: 'neither', only: 'alone' }[match];
}

/**
 * Narrow to the scenes passing the search type: every pick (all), any pick,
 * no pick (none), or the picks and nobody else (only). A scene with nothing in
 * the column isn't a match for any of them. Scenes without the picks have no
 * pick's color to wear, so they all take the first pick's.
 */
export function narrowColoring(plan: { members: ReadonlyMap<string, string[]>; categories: ColoringCategory[] }, picks: readonly string[], match: ColoringMatch = 'all'): Map<string, string> {
    const counts = new Map(plan.categories.map(entry => [entry.value, entry.count]));
    const values = new Map<string, string>();
    for (const [path, items] of plan.members) {
        const listed = picks.filter(pick => items.includes(pick)).length;
        if (match === 'none') {
            if (listed === 0) values.set(path, picks[0]);
            continue;
        }
        const matches = match === 'any' ? listed > 0 : listed === picks.length && (match === 'all' || items.length === picks.length);
        const lead = matches ? rarestValue(items, picks, counts) : undefined;
        if (lead !== undefined) values.set(path, lead);
    }
    return values;
}

/**
 * View-owned coloring state. Unversioned and version 1 selections are read at
 * this boundary. With date groups, `palette` holds only groups the author
 * chose by hand; without it, every group colors as scenes reach it.
 */
export interface SavedColoring {
    schemaVersion: 2;
    property: string;
    picks: string[];
    palette?: string[];
    match?: ColoringMatch;
    grouping?: DateGrouping;
}

/** One planner serves the saved view and its draft editor. */
export function planConfiguredColoring(rows: Array<{ path: string; value: unknown; complete?: boolean }>, config: Pick<SavedColoring, 'palette' | 'grouping'> & { picks?: readonly string[] }, slots: number[], today: Date): ColoringPlan {
    const grouped = config.grouping ? dateColoringRows(rows, config.grouping, today) : rows;
    // Due and range groups each keep one color, so a group a scene reaches later (Overdue, Today) does not repaint the others.
    const fixed = fixedColoringGroups(config.grouping);
    const palette = config.palette ?? fixed;
    let plan = planColoring(grouped, MAX_COLOR_VALUES, slots, palette);
    // Preserve old saved picks when complete list discovery adds more than eight categories.
    if (plan.kind === 'ok' && palette === undefined && config.picks?.length) {
        const available = new Set(plan.categories.map(entry => entry.value));
        const chosen = [...new Set([...config.picks.filter(pick => available.has(pick)), ...plan.legend.map(entry => entry.value)])].slice(0, MAX_COLOR_VALUES);
        plan = planColoring(grouped, MAX_COLOR_VALUES, slots, chosen);
    }
    if (plan.kind === 'ok' && fixed) {
        for (const entry of plan.legend) {
            const index = fixed.indexOf(entry.value);
            entry.colorIndex = slots[index] ?? index;
        }
    }
    if (plan.kind === 'ok' && config.grouping) {
        plan.categories.sort((a, b) => compareDateCategories(a.value, b.value));
        plan.legend.sort((a, b) => compareDateCategories(a.value, b.value));
    }
    return plan;
}

export function readSavedColoring(raw: unknown): SavedColoring | null {
    if (!raw || typeof raw !== 'object' || !('property' in raw) || typeof raw.property !== 'string' || raw.property === '') return null;
    if ('schemaVersion' in raw && raw.schemaVersion !== 1 && raw.schemaVersion !== 2) return null;
    const names = (value: unknown) => Array.isArray(value) ? [...new Set(value.filter((pick): pick is string => typeof pick === 'string'))] : [];
    const result: SavedColoring = { schemaVersion: 2, property: raw.property, picks: names('picks' in raw ? raw.picks : undefined) };
    if ('palette' in raw) {
        if (!Array.isArray(raw.palette) || raw.palette.length === 0 || raw.palette.length > MAX_COLOR_VALUES) return null;
        result.palette = names(raw.palette);
        if (result.palette.length === 0) return null;
    }
    if ('match' in raw) {
        if (!isColoringMatch(raw.match)) return null;
        result.match = raw.match;
    }
    if ('grouping' in raw) {
        const grouping = readDateGrouping(raw.grouping);
        if (!grouping) return null;
        result.grouping = grouping;
    }
    // Version 1 saved the date groups present on the day it was applied, so a group reached later stayed grey.
    if (result.grouping && !('schemaVersion' in raw && raw.schemaVersion === 2)) delete result.palette;
    return result;
}

/**
 * The palette Apply saves. Due and range groups are a fixed set: the groups
 * the author kept, or none when all are kept, so a group no scene has reached
 * yet still colors when one does. Day, month and year keep a choice made by
 * hand; otherwise the most-used eight color each time the view draws.
 */
export function appliedPalette(grouping: DateGrouping | undefined, selected: ReadonlySet<string>, handPicked: boolean, saved: string[] | undefined): string[] | undefined {
    const fixed = fixedColoringGroups(grouping);
    if (fixed) {
        const kept = fixed.filter(value => selected.has(value));
        return kept.length === fixed.length ? undefined : kept;
    }
    return !grouping || handPicked ? [...selected] : saved;
}

/** Click a value in the key: pick it, or drop it when it is picked. */
export function toggledPicks(picks: readonly string[], value: string): string[] {
    return picks.includes(value) ? picks.filter(pick => pick !== value) : [...picks, value];
}

/** Below this chroma a ring color reads as grey, too close to an uncolored scene. */
const MIN_COLORING_CHROMA = 20;

/**
 * The ring palette's slots in the order coloring should use them, so a few
 * values get colors that are easy to tell apart: the most vivid color first,
 * then each time the color farthest from those already taken. Near-greys (and
 * anything unreadable) come last, in slot order.
 */
export function distinctColorSlots(palette: string[]): number[] {
    const colors = palette.map((color, slot) => ({ slot, lab: hexToLab(color) }));
    const pool = colors.filter((color): color is { slot: number; lab: Lab } => color.lab !== null && chroma(color.lab) >= MIN_COLORING_CHROMA);
    const order: Array<{ slot: number; lab: Lab }> = [];
    while (pool.length > 0) {
        let best = 0;
        let bestScore = -1;
        pool.forEach((color, index) => {
            const score = order.length === 0
                ? chroma(color.lab)
                : Math.min(...order.map(taken => labDistance(taken.lab, color.lab)));
            if (score > bestScore) { best = index; bestScore = score; }
        });
        order.push(...pool.splice(best, 1));
    }
    const taken = new Set(order.map(color => color.slot));
    return [...order.map(color => color.slot), ...colors.filter(color => !taken.has(color.slot)).map(color => color.slot)];
}

type Lab = { l: number; a: number; b: number };

/** CIE L*a*b* (D65) for a hex color, or null if it isn't one. */
function hexToLab(hex: string): Lab | null {
    const rgb = hexToRgb(hex.trim());
    if (!rgb) return null;
    const linear = (channel: number): number => {
        const c = channel / 255;
        return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    const r = linear(rgb.r);
    const g = linear(rgb.g);
    const b = linear(rgb.b);
    const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
    const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
    const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
    return { l: 116 * y - 16, a: 500 * (x - y), b: 200 * (y - z) };
}

function chroma(lab: Lab): number {
    return Math.hypot(lab.a, lab.b);
}

function labDistance(a: Lab, b: Lab): number {
    return Math.hypot(a.l - b.l, a.a - b.a, a.b - b.b);
}
