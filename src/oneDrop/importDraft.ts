/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * The import as the author has it on screen: what the files said, plus every
 * change made in the review. Pure and in memory. The changes are one immutable
 * record, so Undo and Redo step between whole records.
 */

import { canonicalizeFrontmatterKey } from '../utils/frontmatter';
import { materialize, original, type Structure } from './structure';
import type { CastEdit } from '../manuscriptReview/cast';
import { applyMetadataMappingToModel, proposeScrivenerAutomap, type ScrivenerFieldTarget } from '../onboarding/adapters/scrivenerAdapter';
import { flattenScenes, type ManuscriptModel } from '../onboarding/adapters/manuscriptModel';
import type { SceneProposal, StructureOnlyImport } from '../onboarding/OnboardingService';
import type { Stage } from '../utils/constants';
import { parseActValue, resolveImportActs } from '../onboarding/extraction';
import { DEFAULT_MAIN_PLOT_NAME } from '../utils/mainPlot';
import { countWords } from '../utils/text';
import { sameChapterTitle } from '../utils/timelineChapters';
import { t } from '../i18n';
import type { DoubtfulText } from '../onboarding/adapters/oneFileReader';
import { spreadActs, SPREADS, type Spread } from './spreadActs';

/** What the author changed on one scene; an absent property is as the files had it. */
interface SceneEdit {
    cast?: CastEdit[];
    places?: CastEdit[];
    title?: string;
    synopsis?: string;
    subplots?: string[];
    /** The chapter that starts at this scene. Null is one the author hasn't named: it is numbered in book order. '' takes a chapter start away. */
    chapter?: string | null;
    act?: number;
    /** Retain the actual key so a mapped property is updated in place. */
    When?: { key: string; value: string };
    Duration?: { key: string; value: string };
}

export interface ImportEdits {
    structure?: Structure;
    title: string;
    stage: Stage;
    /** The timeline's number of acts when the review began. The author can open another book on the timeline meanwhile. */
    startingActs: number;
    /** Null until the author picks a number: the book has the acts its files name, or the starting number. */
    actCount: number | null;
    /** How scenes spread when the number of acts changes. */
    spread: Spread;
    mapping: Record<string, ScrivenerFieldTarget>;
    /** Scenes in reading order, each by its place in the files. The ones left out keep their places. */
    order: number[];
    /** Scenes that are not part of the book. */
    leftOut: number[];
    scenes: Record<number, SceneEdit>;
    /** Subplots the author added, kept while no scene is on them. */
    addedSubplots: string[];
    /** The book's 16 subplot ring colors, once the author picks them. Until then they are the open book's. */
    ringColors?: readonly string[];
    /** The author's own color set those came from, when they picked one. Another set can have the same colors. */
    ringColorSet?: string;
}

export interface DraftScene {
    /** Stable source index or a fresh ID allocated by a draft split. */
    id: number;
    number: number;
    title: string;
    synopsis: string;
    act: number;
    subplots: string[];
    chapter: string;
    words: number;
}

export interface DraftBook {
    scenes: DraftScene[];
    /** The scene notes as they stand, in reading order. */
    proposals: SceneProposal[];
    /** Every subplot with its scene count, the busiest first after the main plot. */
    subplots: Array<{ name: string; scenes: number }>;
    words: number;
    actCount: number;
    /** The number of acts the book came with. */
    fileActCount: number;
    /** The files say which act their scenes are in. */
    namesActs: boolean;
    /** They do, and the book no longer follows them. */
    canRestoreActs: boolean;
    /** How the scenes are spread now; null when an act start was set by hand or by the files. */
    spread: Spread | null;
}

export type Propose = (model: ManuscriptModel, options: { publishStage: Stage; startingActs: number }) => StructureOnlyImport;

const textOf = (value: unknown): string => typeof value === 'string' ? value : '';
const namesOf = (value: unknown): string[] => Array.isArray(value) ? value.filter((name): name is string => typeof name === 'string') : [];

/**
 * What each column becomes at first. An export's columns get their usual scene
 * fields. A note's properties are the author's own, so each keeps its name.
 */
export function startingMapping(model: ManuscriptModel, fromScrivener: boolean): ImportEdits['mapping'] {
    if (fromScrivener) return proposeScrivenerAutomap(model.customFields);
    return Object.fromEntries(model.customFields.map(field => [field, { target: 'custom' }]));
}

/** Anything that could be the author's prose starts in the book. */
export function startingEdits(model: ManuscriptModel, start: Pick<ImportEdits, 'title' | 'mapping' | 'startingActs'>, doubts: readonly DoubtfulText[] = []): ImportEdits {
    return {
        ...start, leftOut: doubts.filter(doubt => doubt.startsOut).flatMap(doubt => doubt.scenes),
        stage: 'Zero', actCount: null, spread: 'length', order: flattenScenes(model).map((_, id) => id), scenes: {}, addedSubplots: [],
    };
}

/** Counted once per manuscript: the prose never changes in the review. */
const wordCounts = new WeakMap<ManuscriptModel, number[]>();
function wordsOf(model: ManuscriptModel): number[] {
    let counts = wordCounts.get(model);
    if (!counts) wordCounts.set(model, counts = flattenScenes(model).map(scene => countWords(scene.rawText)));
    return counts;
}

/** The highest act a file can name, unless the vault has more or the book has that many scenes. A date in the Act column is no act, and a tab with millions of acts would never open. */
const MAX_NAMED_ACT = 99;

/** What the files say about acts, without numbers that can't be one. */
function scenesNamingActs(model: ManuscriptModel, highest: number): Array<{ knownMetadata: Record<string, string>; sourceAct?: number }> {
    return flattenScenes(model).map(({ knownMetadata, sourceAct }) => {
        const act = parseActValue(knownMetadata.Act);
        const named: Record<string, string> = act !== undefined && act <= highest ? { Act: knownMetadata.Act } : {};
        return { knownMetadata: named, sourceAct };
    });
}

/**
 * Each scene's chapter title. One the author hasn't typed gets the next number
 * no other title has: two chapters with one title would become one.
 */
function chapterTitles(chapters: Array<string | null>): string[] {
    const named = chapters.filter((chapter): chapter is string => !!chapter);
    let current = '';
    let count = 0;
    let last = 0;
    return chapters.map(chapter => {
        let title = chapter ?? ''; // SAFE: a chapter without a title gets its number below
        if (chapter === null) {
            last = Math.max(count, last) + 1;
            while (named.some(name => sameChapterTitle(name.trim(), t('ui.oneDrop.newChapter', { number: last })))) last++;
            title = t('ui.oneDrop.newChapter', { number: last });
        }
        if (title && !sameChapterTitle(title, current)) { count++; current = title; }
        return title;
    });
}

/** The book the import would make now. */
export function draftBook(model: ManuscriptModel, edits: ImportEdits, propose: Propose, mappings?: Record<string, string>): DraftBook {
    const mapped = applyMetadataMappingToModel(model, edits.mapping);
    const base = propose(mapped, { publishStage: edits.stage, startingActs: edits.startingActs });
    const input = flattenScenes(model);
    const words = [...wordsOf(model)];
    const sources = [...base.proposals];
    for (const [key, parts] of Object.entries(edits.structure?.parts ?? {})) {
        const id = Number(key);
        const body = materialize(parts, input);
        const source = base.proposals[parts[0].source];
        const frontmatter = { ...source.frontmatter };
        if (parts[0].from > 0) {
            // A scene start, summary or measured span belongs to the first part only.
            for (const name of Object.keys(frontmatter)) {
                if (['When', 'Duration', 'Synopsis', 'Summary', 'Chapter', 'ID'].includes(canonicalizeFrontmatterKey(name, mappings))) {
                    delete frontmatter[name];
                }
            }
        }
        sources[id] = { ...source, frontmatter, body };
        words[id] = countWords(body);
    }
    const included = edits.order.filter(id => !edits.leftOut.includes(id));
    const naming = scenesNamingActs(mapped, Math.max(MAX_NAMED_ACT, base.actCount, input.length));
    const fileActCount = Math.max(base.actCount, resolveImportActs(naming, base.actCount).highest);
    const actCount = edits.actCount ?? fileActCount; // SAFE: no number picked yet, so the book keeps the one it came with
    const named = resolveImportActs(naming, fileActCount);
    let fileActs = [...named.acts];
    for (const id of included) fileActs[id] = named.acts[original(edits, id)];
    if (named.source === 'position') {
        const spread = spreadActs(included.map(id => ({ words: words[id], chapter: textOf(sources[id].frontmatter?.Chapter) })), fileActCount, 'length');
        included.forEach((id, i) => { fileActs[id] = spread[i]; });
    }
    // A scene the author moved goes back beside its own act when its act comes from the file again.
    const isMoved = edits.order.some((id, index) => id !== index);
    const hasActEdits = Object.values(edits.scenes).some(edit => edit.act !== undefined);
    const order = isMoved && !hasActEdits ? [...included].sort((a, b) => fileActs[a] - fileActs[b]) : included;
    const chapters = chapterTitles(order.map(id => {
        const chapter = edits.scenes[id]?.chapter;
        return chapter === undefined ? textOf(sources[id].frontmatter?.Chapter) : chapter;
    }));
    const scenes: DraftScene[] = [];
    const proposals: SceneProposal[] = [];
    order.forEach((id, index) => {
        const source = sources[id];
        const edit = edits.scenes[id] ?? {}; // SAFE: a scene the author has not touched has no edits
        const fields = source.frontmatter ?? {}; // SAFE: structure-only proposals always carry properties; an empty set reads as an untouched scene
        const scene: DraftScene = {
            id, number: index + 1,
            title: edit.title ?? source.title,
            synopsis: edit.synopsis ?? textOf(fields.Synopsis),
            act: Math.min(edit.act ?? fileActs[id], actCount), // SAFE: a scene whose act the author left alone keeps the one it came with
            subplots: edit.subplots ?? namesOf(fields.Subplot),
            chapter: chapters[index],
            words: words[id],
        };
        scenes.push(scene);
        const frontmatter: Record<string, unknown> = { ...fields, Act: scene.act, Synopsis: scene.synopsis, Subplot: scene.subplots };
        for (const field of [edit.When, edit.Duration]) {
            if (field) frontmatter[field.key] = field.value;
        }
        if (scene.chapter) frontmatter.Chapter = scene.chapter;
        else delete frontmatter.Chapter;
        proposals.push({ ...source, title: scene.title, frontmatter });
    });

    const counts = new Map<string, number>(edits.addedSubplots.map(name => [name, 0]));
    for (const scene of scenes) for (const name of scene.subplots) counts.set(name, (counts.get(name) ?? 0) + 1); // SAFE: a subplot's first scene starts its count
    const subplots = [...counts].map(([name, count]) => ({ name, scenes: count }))
        .sort((a, b) => Number(b.name === DEFAULT_MAIN_PLOT_NAME) - Number(a.name === DEFAULT_MAIN_PLOT_NAME) || b.scenes - a.scenes || a.name.localeCompare(b.name));
    // A file that names Act 1 alone says nothing about where the others start.
    const namesActs = named.highest > 1;
    const isSpread = (spread: Spread): boolean => spreadActs(scenes, actCount, spread).every((act, index) => act === scenes[index].act);
    return {
        scenes, proposals, subplots, words: scenes.reduce((sum, scene) => sum + scene.words, 0),
        actCount, fileActCount, namesActs,
        canRestoreActs: namesActs && (actCount !== fileActCount || scenes.some(scene => scene.act !== fileActs[scene.id])),
        // Two ways can give the same acts. The one the author picked is the one shown.
        spread: [edits.spread, ...SPREADS].find(isSpread) ?? null,
    };
}

export function editScene(edits: ImportEdits, id: number, change: SceneEdit): ImportEdits {
    return { ...edits, scenes: { ...edits.scenes, [id]: { ...edits.scenes[id], ...change } } };
}

/** Start a chapter here, numbered until the author names it. */
export function startChapter(edits: ImportEdits, id: number): ImportEdits {
    return editScene(edits, id, { chapter: null });
}

/** Put a scene on a subplot, or take it off. A scene on none goes to the main plot. */
export function toggleSubplot(edits: ImportEdits, scene: DraftScene, name: string): ImportEdits {
    const next = scene.subplots.includes(name) ? scene.subplots.filter(other => other !== name) : [...scene.subplots, name];
    return editScene(edits, scene.id, { subplots: next.length > 0 ? next : [DEFAULT_MAIN_PLOT_NAME] });
}

/** The timeline keeps these names for the backdrop rings, and draws no scenes on them. */
const RESERVED_SUBPLOTS = ['backdrop', 'microbackdrop'];

/** Null when the name is empty, already a subplot here, or one the timeline keeps for itself. */
export function addSubplot(edits: ImportEdits, book: DraftBook, name: string): ImportEdits | null {
    // The Subplot property is a list, so a comma would split the name in two.
    const clean = name.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
    if (!clean || RESERVED_SUBPLOTS.includes(clean.toLowerCase()) || book.subplots.some(subplot => subplot.name.toLowerCase() === clean.toLowerCase())) return null;
    return { ...edits, addedSubplots: [...edits.addedSubplots, clean] };
}

/** Put the book's scenes in this order. The ones left out keep their places among them. */
function inOrder(edits: ImportEdits, ids: number[]): ImportEdits {
    let next = 0;
    return { ...edits, order: edits.order.map(id => edits.leftOut.includes(id) ? id : ids[next++]) };
}

/**
 * Put text in the book, or leave it out. Null when no scene would be left. When
 * acts are set by hand, text that comes back joins the act of the scene beside it.
 */
export function setIncluded(edits: ImportEdits, book: DraftBook, ids: number[], isIncluded: boolean): ImportEdits | null {
    if (edits.structure) ids = edits.order.filter(id => ids.includes(original(edits, id)));
    const leftOut = isIncluded ? edits.leftOut.filter(id => !ids.includes(id)) : [...new Set([...edits.leftOut, ...ids])];
    if (leftOut.length >= edits.order.length) return null;
    const next = { ...edits, leftOut };
    if (!isIncluded || !book.scenes.some(scene => edits.scenes[scene.id]?.act !== undefined)) return next;
    const acts = new Map(book.scenes.map(scene => [scene.id, scene.act]));
    const actAt = (place: number): number | undefined => acts.get(edits.order[place]);
    return ids.reduce((changed, id) => {
        const place = edits.order.indexOf(id);
        let before = place - 1;
        while (before >= 0 && actAt(before) === undefined) before--;
        return editScene(changed, id, { act: actAt(before) ?? book.scenes[0].act }); // SAFE: text above every scene joins the first one's act
    }, next);
}

/** Pin every scene's act and place as they stand on screen, so changing one act start leaves the rest alone. */
function withActs(edits: ImportEdits, book: DraftBook, act: (scene: DraftScene) => number): ImportEdits {
    const order = book.scenes.map(scene => scene.id);
    return book.scenes.reduce((next, scene) => editScene(next, scene.id, { act: act(scene) }), inOrder(edits, order));
}

/** This scene and the rest of its act go to the next act. */
export function startNextActAt(edits: ImportEdits, book: DraftBook, scene: DraftScene): ImportEdits {
    return withActs(edits, book, other => other.act === scene.act && other.number >= scene.number ? scene.act + 1 : other.act);
}

/**
 * Move a scene one place. At the edge of its act it crosses into the act next
 * door and keeps its place in the book, as the scene beside it does not move.
 */
export function moveScene(edits: ImportEdits, book: DraftBook, scene: DraftScene, step: -1 | 1): ImportEdits | null {
    const neighbour = book.scenes[scene.number - 1 + step];
    if (!neighbour || neighbour.act !== scene.act) {
        const act = scene.act + step;
        if (act < 1 || act > book.actCount || (neighbour && Math.sign(neighbour.act - scene.act) !== step)) return null;
        return withActs(edits, book, other => other.id === scene.id ? act : other.act);
    }
    const order = book.scenes.map(other => other.id);
    [order[scene.number - 1], order[scene.number - 1 + step]] = [order[scene.number - 1 + step], order[scene.number - 1]];
    return inOrder(withActs(edits, book, other => other.act), order);
}

/** Drop one kind of change from every scene, where a wider choice replaces it. Undo brings it back. */
function withoutSceneEdit(edits: ImportEdits, key: keyof SceneEdit): ImportEdits {
    const scenes = Object.fromEntries(Object.entries(edits.scenes).map(([id, edit]) => {
        const rest = { ...edit };
        delete rest[key];
        return [id, rest];
    }));
    return { ...edits, scenes };
}

/** Spread the scenes over this many acts. Acts set by hand go. */
export function spreadOver(edits: ImportEdits, book: DraftBook, actCount: number, spread: Spread): ImportEdits {
    const acts = spreadActs(book.scenes, actCount, spread);
    return withActs({ ...edits, actCount, spread }, book, scene => acts[scene.number - 1]);
}

/** Every scene goes back to the act its file names, so one moved into another act moves back too. */
export function restoreActs(edits: ImportEdits): ImportEdits {
    return withoutSceneEdit({ ...edits, actCount: null }, 'act');
}

const feeds = (target: ScrivenerFieldTarget | undefined, key: 'Act' | 'Subplot'): boolean =>
    target?.target === 'rt-key' && target.key === key || key === 'Subplot' && target?.target === 'subplot-flag';

/** Send a column somewhere else. Acts or subplots set by hand go when their column changes. */
export function setColumnTarget(edits: ImportEdits, field: string, target: ScrivenerFieldTarget): ImportEdits {
    const before = edits.mapping[field];
    let next: ImportEdits = { ...edits, mapping: { ...edits.mapping, [field]: target } };
    if (feeds(before, 'Act') || feeds(target, 'Act')) next = withoutSceneEdit({ ...next, actCount: null }, 'act');
    if (feeds(before, 'Subplot') || feeds(target, 'Subplot')) next = withoutSceneEdit(next, 'subplots');
    for (const key of ['When', 'Duration'] as const) {
        if (field.toLowerCase() === key.toLowerCase() || (before?.target === 'rt-key' && before.key === key) || (target.target === 'rt-key' && target.key === key)) {
            next = withoutSceneEdit(next, key);
        }
    }
    return next;
}

/** The one column that names subplots, or null when none does or several do. */
export function subplotColumn(mapping: Record<string, ScrivenerFieldTarget>): string | null {
    const columns = Object.keys(mapping).filter(field => feeds(mapping[field], 'Subplot'));
    const [only] = columns;
    return columns.length === 1 && mapping[only].target === 'rt-key' ? only : null;
}

/** Take subplots from this column alone. A column it replaces keeps its own name. */
export function setSubplotColumn(edits: ImportEdits, field: string): ImportEdits {
    let next = edits;
    for (const other of Object.keys(edits.mapping)) {
        if (feeds(edits.mapping[other], 'Subplot')) next = setColumnTarget(next, other, { target: 'custom' });
    }
    return setColumnTarget(next, field, { target: 'rt-key', key: 'Subplot' });
}

/** Undo and Redo. Typing in one box counts as one step. */
export class EditHistory {
    private past: ImportEdits[] = [];
    private future: ImportEdits[] = [];
    private typingIn: string | null = null;

    constructor(private present: ImportEdits) {}

    get current(): ImportEdits { return this.present; }
    get canUndo(): boolean { return this.past.length > 0; }
    get canRedo(): boolean { return this.future.length > 0; }

    commit(next: ImportEdits, typingIn: string | null = null): void {
        if (typingIn === null || typingIn !== this.typingIn) this.past.push(this.present);
        this.typingIn = typingIn;
        this.present = next;
        this.future = [];
    }

    /** The author left the box, so what they type next is a new step. */
    endTyping(): void { this.typingIn = null; }

    undo(): void { this.step(this.past, this.future); }
    redo(): void { this.step(this.future, this.past); }

    private step(from: ImportEdits[], to: ImportEdits[]): void {
        const next = from.pop();
        if (!next) return;
        to.push(this.present);
        this.present = next;
        this.typingIn = null;
    }
}
