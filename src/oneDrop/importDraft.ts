/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * The import as the author has it on screen: what the files said, plus every
 * change made in the review. Pure and in memory. The changes are one immutable
 * record, so Undo and Redo step between whole records.
 */

import { applyMetadataMappingToModel, type ScrivenerFieldTarget } from '../onboarding/adapters/scrivenerAdapter';
import { flattenScenes, type ManuscriptModel } from '../onboarding/adapters/manuscriptModel';
import type { SceneProposal, StructureOnlyImport } from '../onboarding/OnboardingService';
import type { Stage } from '../utils/constants';
import { DEFAULT_MAIN_PLOT_NAME } from '../utils/mainPlot';
import { countWords } from '../utils/text';

/** What the author changed on one scene; an absent property is as the files had it. */
interface SceneEdit {
    title?: string;
    synopsis?: string;
    subplots?: string[];
    /** The chapter that starts at this scene; '' takes a chapter start away. */
    chapter?: string;
    act?: number;
}

export interface ImportEdits {
    title: string;
    stage: Stage;
    actCount: number;
    mapping: Record<string, ScrivenerFieldTarget>;
    /** Scenes in reading order, each by its place in the files. */
    order: number[];
    scenes: Record<number, SceneEdit>;
    /** Subplots the author added, kept while no scene is on them. */
    addedSubplots: string[];
    createCharacterNotes: boolean;
    createPlaceNotes: boolean;
}

export interface DraftScene {
    /** The scene's place in the files. It never changes, wherever the scene moves. */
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
    /** The highest act the files name (0 when they name none). */
    highestSourceAct: number;
}

export type Propose = (model: ManuscriptModel, options: { publishStage: Stage; actCount: number }) => StructureOnlyImport;

const textOf = (value: unknown): string => typeof value === 'string' ? value : '';
const namesOf = (value: unknown): string[] => Array.isArray(value) ? value.filter((name): name is string => typeof name === 'string') : [];

export function startingEdits(model: ManuscriptModel, start: Pick<ImportEdits, 'title' | 'actCount' | 'mapping'>): ImportEdits {
    return {
        ...start, stage: 'Zero', order: flattenScenes(model).map((_, id) => id), scenes: {}, addedSubplots: [],
        createCharacterNotes: false, createPlaceNotes: false,
    };
}

/** Counted once per manuscript: the prose never changes in the review. */
const wordCounts = new WeakMap<ManuscriptModel, number[]>();
function wordsOf(model: ManuscriptModel): number[] {
    let counts = wordCounts.get(model);
    if (!counts) wordCounts.set(model, counts = flattenScenes(model).map(scene => countWords(scene.rawText)));
    return counts;
}

/** The book the import would make now. */
export function draftBook(model: ManuscriptModel, edits: ImportEdits, propose: Propose): DraftBook {
    const base = propose(applyMetadataMappingToModel(model, edits.mapping), { publishStage: edits.stage, actCount: edits.actCount });
    const words = wordsOf(model);
    const scenes: DraftScene[] = [];
    const proposals: SceneProposal[] = [];
    edits.order.forEach((id, index) => {
        const source = base.proposals[id];
        const edit = edits.scenes[id] ?? {}; // SAFE: a scene the author has not touched has no edits
        const fields = source.frontmatter ?? {}; // SAFE: structure-only proposals always carry properties; an empty set reads as an untouched scene
        const scene: DraftScene = {
            id, number: index + 1,
            title: edit.title ?? source.title,
            synopsis: edit.synopsis ?? textOf(fields.Synopsis),
            act: Math.min(edit.act ?? Number(fields.Act), base.actCount),
            subplots: edit.subplots ?? namesOf(fields.Subplot),
            chapter: edit.chapter ?? textOf(fields.Chapter),
            words: words[id],
        };
        scenes.push(scene);
        const frontmatter: Record<string, unknown> = { ...fields, Act: scene.act, Synopsis: scene.synopsis, Subplot: scene.subplots };
        if (scene.chapter) frontmatter.Chapter = scene.chapter;
        else delete frontmatter.Chapter;
        proposals.push({ ...source, title: scene.title, frontmatter });
    });

    const counts = new Map<string, number>(edits.addedSubplots.map(name => [name, 0]));
    for (const scene of scenes) for (const name of scene.subplots) counts.set(name, (counts.get(name) ?? 0) + 1); // SAFE: a subplot's first scene starts its count
    const subplots = [...counts].map(([name, count]) => ({ name, scenes: count }))
        .sort((a, b) => Number(b.name === DEFAULT_MAIN_PLOT_NAME) - Number(a.name === DEFAULT_MAIN_PLOT_NAME) || b.scenes - a.scenes || a.name.localeCompare(b.name));
    return { scenes, proposals, subplots, words: scenes.reduce((sum, scene) => sum + scene.words, 0), actCount: base.actCount, highestSourceAct: base.highestSourceAct };
}

export function editScene(edits: ImportEdits, id: number, change: SceneEdit): ImportEdits {
    return { ...edits, scenes: { ...edits.scenes, [id]: { ...edits.scenes[id], ...change } } };
}

/** Put a scene on a subplot, or take it off. A scene on none goes to the main plot. */
export function toggleSubplot(edits: ImportEdits, scene: DraftScene, name: string): ImportEdits {
    const next = scene.subplots.includes(name) ? scene.subplots.filter(other => other !== name) : [...scene.subplots, name];
    return editScene(edits, scene.id, { subplots: next.length > 0 ? next : [DEFAULT_MAIN_PLOT_NAME] });
}

/** Null when the name is empty or already a subplot here. */
export function addSubplot(edits: ImportEdits, book: DraftBook, name: string): ImportEdits | null {
    // The Subplot property is a list, so a comma would split the name in two.
    const clean = name.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
    if (!clean || book.subplots.some(subplot => subplot.name.toLowerCase() === clean.toLowerCase())) return null;
    return { ...edits, addedSubplots: [...edits.addedSubplots, clean] };
}

/** Pin every scene's act as it stands, so changing one act start leaves the rest alone. */
function withActs(edits: ImportEdits, book: DraftBook, act: (scene: DraftScene) => number): ImportEdits {
    return book.scenes.reduce((next, scene) => editScene(next, scene.id, { act: act(scene) }), edits);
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
    const order = [...edits.order];
    [order[scene.number - 1], order[scene.number - 1 + step]] = [order[scene.number - 1 + step], order[scene.number - 1]];
    return { ...withActs(edits, book, other => other.act), order };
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

/** A new number of acts divides the book again, so acts set by hand go. */
export function setActCount(edits: ImportEdits, actCount: number): ImportEdits {
    return withoutSceneEdit({ ...edits, actCount }, 'act');
}

const feeds = (target: ScrivenerFieldTarget | undefined, key: 'Act' | 'Subplot'): boolean =>
    target?.target === 'rt-key' && target.key === key || key === 'Subplot' && target?.target === 'subplot-flag';

/** Send a column somewhere else. Acts or subplots set by hand go when their column changes. */
export function setColumnTarget(edits: ImportEdits, field: string, target: ScrivenerFieldTarget): ImportEdits {
    const before = edits.mapping[field];
    let next: ImportEdits = { ...edits, mapping: { ...edits.mapping, [field]: target } };
    if (feeds(before, 'Act') || feeds(target, 'Act')) next = withoutSceneEdit(next, 'act');
    if (feeds(before, 'Subplot') || feeds(target, 'Subplot')) next = withoutSceneEdit(next, 'subplots');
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
