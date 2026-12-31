/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Reading a dropped manuscript, in memory. The files come from a folder in the
 * vault or straight from the computer; either way they become one
 * ManuscriptFiles and one readManuscript call. The file reader Community and
 * the plugin will share replaces readManuscript. Nothing here writes.
 */

import { getFrontMatterInfo, parseYaml, TFile, TFolder, type App } from 'obsidian';
import { DocxParseError, extractDocxText } from '../onboarding/adapters/docxAdapter';
import { flattenScenes, isListedInToc, type ManuscriptModel, type ManuscriptScene } from '../onboarding/adapters/manuscriptModel';
import { collectCustomFields, ingestMarkdownFolder, noteToScene, stripFrontmatter, type MarkdownNote } from '../onboarding/adapters/mdAdapter';
import {
    deriveSourceAct,
    findScrivenerOutline,
    ingestScrivenerFolder,
    isSnapshotFolderName,
    orderNumberedFiles,
    outlineRank,
    pickOutline,
    type OutlineFile,
    type OutlineLevel,
    type ScrivenerProblem,
} from '../onboarding/adapters/scrivenerAdapter';
import { allDivisions, divisionsToModel, extractPlainText } from '../onboarding/adapters/singleFileAdapter';
import { isScrivenerAuxiliaryFile } from '../onboarding/adapters/scrivenerAdapter';
import { detectFlow, fileExtension, isProseFileName } from '../onboarding/importFlow';
import { applySplitsToModel, planSceneSplit } from '../onboarding/sceneSplitting';
import { t } from '../i18n';
import { nameList } from '../modals/OnboardingScrivenerReview';
import { isSceneClassFrontmatter } from '../utils/sceneIds';
import { countWords } from '../utils/text';

export interface ManuscriptFile {
    /** Path as the author sees it: from the vault's root, or from the dropped folder. */
    path: string;
    text: () => Promise<string>;
    bytes: () => Promise<ArrayBuffer>;
}

export interface ManuscriptFiles {
    /** The folder or file the author chose, for the book's first title. */
    name: string;
    /** The folder in the vault, or '' for files from the computer. */
    vaultFolder: string;
    files: ManuscriptFile[];
    outline: () => Promise<OutlineFile | null>;
    /** A Scrivener project (.scriv) was among what was dropped. */
    scrivenerProject: boolean;
}

/** What the author chose, before its files are listed. A big folder takes a while to list. */
export interface ManuscriptChoice {
    name: string;
    load: () => Promise<ManuscriptFiles>;
    /** Loading again sees files added since. A file picker hands over a fixed list, so it can't. */
    canReload: boolean;
}

/** Text of one file that may not belong to the book. The review shows it, and the author keeps it or leaves it out. */
export interface DoubtfulText {
    kind: 'before' | 'first' | 'repeat' | 'contents' | 'properties';
    /** A guess, and only for the switch: it starts out of the book. The author sees it either way. */
    startsOut: boolean;
    /** The scenes it became, by their place in the files. */
    scenes: number[];
    /** The heading it is under, when it has one to show. */
    heading: string;
    text: string;
    words: number;
}

export type ManuscriptReading =
    | { kind: 'read'; model: ManuscriptModel; doubts: DoubtfulText[]; outlineName: string | null; warnings: string[]; fromScrivener: boolean }
    /** The parts of an export disagree; the author can go on anyway. */
    | { kind: 'problems'; problems: ScrivenerProblem[] }
    | { kind: 'stopped'; message: string; showExportHelp: boolean };

const fileName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
const isScrivenerProject = (path: string): boolean => /\.scriv(\/|$)/i.test(path);
const inSnapshots = (path: string): boolean => path.split('/').slice(0, -1).some(isSnapshotFolderName);

/** A file name without its extension or leading number, or a folder name as it is. */
export function titleFromSource(name: string): string {
    return name.replace(/\.(docx|md|txt|html?)$/i, '').trim();
}

function vaultManuscript(app: App, folder: TFolder): ManuscriptFiles {
    const files: ManuscriptFile[] = [];
    const walk = (current: TFolder): void => {
        for (const child of current.children) {
            if (child instanceof TFolder) walk(child);
            else if (child instanceof TFile) files.push({ path: child.path, text: () => app.vault.cachedRead(child), bytes: () => app.vault.readBinary(child) });
        }
    };
    walk(folder);
    return {
        name: folder.name, vaultFolder: folder.path, files: files.filter(file => !isScrivenerProject(file.path)),
        outline: () => findScrivenerOutline(app, folder.path), scrivenerProject: files.some(file => isScrivenerProject(file.path)),
    };
}

/** One document that sits in the vault. */
function vaultDocument(app: App, file: TFile): ManuscriptFiles {
    return {
        name: file.name, vaultFolder: file.parent?.isRoot() === false ? file.parent.path : '',
        files: [{ path: file.path, text: () => app.vault.cachedRead(file), bytes: () => app.vault.readBinary(file) }],
        outline: () => Promise.resolve(null), scrivenerProject: false,
    };
}

/** A folder or document in the vault. It is looked up again each time, so a new export put in its place is found. */
export function vaultChoice(app: App, item: TFolder | TFile): ManuscriptChoice {
    const load = (): Promise<ManuscriptFiles> => {
        const now = app.vault.getAbstractFileByPath(item.path);
        if (now instanceof TFolder) return Promise.resolve(vaultManuscript(app, now));
        if (now instanceof TFile) return Promise.resolve(vaultDocument(app, now));
        return Promise.reject(new Error(t('ui.oneDrop.notInVault')));
    };
    return { name: item.name, load, canReload: true };
}

/** The folder every one of these paths sits in, or null when they don't share one. */
function sharedFolder(paths: string[]): string | null {
    const tops = new Set(paths.map(path => path.includes('/') ? path.slice(0, path.indexOf('/')) : ''));
    const [only] = tops;
    return tops.size === 1 && only ? only : null;
}

/** Files from the computer. `scrivenerProject` is set when a .scriv was dropped, which is never walked. */
export function computerManuscript(entries: Array<{ path: string; file: File }>, scrivenerProject = false): ManuscriptFiles {
    const dropped = entries.filter(({ path }) => !isScrivenerProject(path));
    const own = dropped.filter(({ path }) => !inSnapshots(path));
    const isProse = ({ path }: { path: string }): boolean => isProseFileName(fileName(path));
    // The folder the text is in. An outline or a snapshot dropped with it has no say.
    const named = own.some(isProse) ? own.filter(isProse) : own.length > 0 ? own : dropped;
    const exportFolder = sharedFolder(named.map(({ path }) => path));
    const first = named.find(({ path }) => path.includes('/')) ?? named[0]; // SAFE: loose files carry no folder, so the first file names the book
    const firstName = first ? first.path.split('/')[0] : ''; // SAFE: nothing dropped has no name
    // Scenes that share no folder take the first one's name, but "ACT 1" would put them all in that act.
    const name = exportFolder ?? (deriveSourceAct(`${firstName}/`) === undefined ? firstName : t('ui.oneDrop.manyFolders'));
    // Loose files, or several folders, are read as one folder that holds them all.
    const files: ManuscriptFile[] = dropped.map(({ path, file }) =>
        ({ path: exportFolder ? path : `${name}/${path}`, text: () => file.text(), bytes: () => file.arrayBuffer() }));
    return {
        name, vaultFolder: '', files,
        outline: () => computerOutline(files.filter(file => !inSnapshots(file.path)), name, exportFolder),
        scrivenerProject: scrivenerProject || entries.some(({ path }) => isScrivenerProject(path)),
    };
}

/**
 * The export's outline among files from the computer. One that has the export's
 * name, or "outline" in its own, comes before other lists; one in the export
 * comes before one beside it, which has to list every scene; and one nearer the
 * top comes before one deeper down. When none fits, a named one beside the
 * export that lists most scenes is taken: the import then says which scenes it
 * misses, and the author decides.
 */
async function computerOutline(files: ManuscriptFile[], folder: string, exportFolder: string | null): Promise<OutlineFile | null> {
    const lists = files.filter(file => fileExtension(file.path) === 'csv');
    if (lists.length === 0) return null;
    // An outline has to list the files that become scenes, so an empty one doesn't count.
    const scenes: string[] = [];
    const inside = (file: ManuscriptFile): boolean => file.path.startsWith(`${folder}/`);
    for (const file of files.filter(inside)) {
        const name = fileName(file.path);
        if (isProseFileName(name) && /^(md|txt)$/.test(fileExtension(name)) && stripFrontmatter(await file.text()).trim()) scenes.push(name);
    }
    const isNamed = (file: ManuscriptFile): boolean => outlineRank(fileName(file.path), exportFolder ?? undefined) < 2; // SAFE: scenes that share no folder have no export name to match
    const level = (from: ManuscriptFile[], mustList: OutlineLevel['mustList']): OutlineLevel =>
        ({ files: from.map(file => ({ name: fileName(file.path), read: file.text })), mustList });
    const byDepth = (from: ManuscriptFile[], mustList: OutlineLevel['mustList']): OutlineLevel[] => {
        const depth = (file: ManuscriptFile): number => file.path.split('/').length;
        return [...new Set(from.map(depth))].sort((a, b) => a - b).map(at => level(from.filter(file => depth(file) === at), mustList));
    };
    const within = lists.filter(inside);
    const beside = lists.filter(file => !inside(file));
    const others = within.filter(file => !isNamed(file));
    return pickOutline([
        ...byDepth(within.filter(isNamed), 'any'),
        level(beside.filter(isNamed), 'all'),
        ...byDepth(others, 'all'),
        level(beside, 'all'),
        level(beside.filter(isNamed), 'most'),
        ...byDepth(others, 'any'),
    ], exportFolder ?? undefined, scenes); // SAFE: as above
}

function frontmatterOf(content: string): Record<string, unknown> | null {
    const info = getFrontMatterInfo(content);
    if (!info.exists) return null;
    try {
        const parsed: unknown = parseYaml(info.frontmatter);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null; // SAFE: checked to be a plain object
    } catch {
        return null; // Properties that are not valid YAML: the note's text still reads.
    }
}

/** Properties Obsidian can't read either, such as "Mood: calm: or not". */
function hasUnreadableProperties(content: string): boolean {
    return !!getFrontMatterInfo(content).frontmatter?.trim() && frontmatterOf(content) === null;
}

/** The properties of these notes that the scenes don't get: a list, or one of the timeline's own such as Status. */
function propertiesNotCarried(notes: MarkdownNote[], model: ManuscriptModel): string[] {
    const carried = new Set(['synopsis', ...model.customFields.map(field => field.toLowerCase())]);
    if (carried.has('narration')) carried.add('pov');
    const scenes = new Set(flattenScenes(model).map(scene => scene.sourceRef));
    const isFilled = (value: unknown): boolean => value !== null && value !== undefined && String(value).trim() !== '';
    return [...new Set(notes.filter(note => scenes.has(note.path)).flatMap(note => Object.entries(note.frontmatter ?? {}) // SAFE: a note without properties has none to miss
        .filter(([key, value]) => isFilled(value) && !carried.has(key.toLowerCase())).map(([key]) => key)))];
}

const stopped = (message: string, showExportHelp = false): ManuscriptReading => ({ kind: 'stopped', message, showExportHelp });

/** A line such as *** starts a new scene, as in today's import. */
function splitAtBreaks(model: ManuscriptModel): ManuscriptModel {
    const plans = flattenScenes(model).map(planSceneSplit).filter(plan => plan.breaks.length > 0);
    const split = applySplitsToModel(model, new Map(plans.map(plan => [plan.sourceRef, plan])));
    // Each part stays in the act of the note it came from.
    const acts = new Map(flattenScenes(model).map(scene => [scene.sourceRef, scene.sourceAct]));
    return {
        ...split,
        chapters: split.chapters.map(chapter => ({
            ...chapter, scenes: chapter.scenes.map(scene => ({ ...scene, sourceAct: scene.sourceAct ?? acts.get(scene.sourceRef.replace(/#\d+$/, '')) })), // SAFE: a split scene has no act of its own yet
        })),
    };
}

/** A contents list repeats the headings of several chapters, with next to nothing under each. */
const CONTENTS = { entries: 3, words: 12 };

/** A line that ends as a sentence does. A page number, a chapter's name or a property hardly ever does. */
const hasSentence = (text: string): boolean => /[.!?…]["'”’)*_]*\s*$/m.test(text);

const EMAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;
const PHONE = /\(?\b\d{2,4}\)?[\s.-]{1,2}\d{3,4}[\s.-]\d{3,4}\b/;

/** A title page or a submission page: short, with how to reach the author. Any doubt keeps it in the book. */
const isTitlePage = (text: string): boolean => countWords(text) <= 60 && (EMAIL.test(text) || PHONE.test(text) && !hasSentence(text));

/**
 * One file that holds the whole book. Every word of it is read: text that may
 * not belong to the book is a scene too, and is named for the author to decide.
 */
function readOneFile(sourceKind: ManuscriptModel['sourceKind'], name: string, content: string): Pick<Extract<ManuscriptReading, { kind: 'read' }>, 'model' | 'doubts'> {
    // Properties come off first, or a # among them would read as a heading. Any that can't be read stay in the text.
    const info = fileExtension(name) === 'md' ? getFrontMatterInfo(content) : null;
    const properties = info?.exists && !hasUnreadableProperties(content) ? info.frontmatter.trim() : null;
    const divisions = allDivisions(properties === null ? content : stripFrontmatter(content)).filter(({ body }) => body.trim());
    const pieces: Array<{ title: string | null; body: string; doubt: DoubtfulText['kind'] | null }> = [
        ...(properties ? [{ title: t('ui.oneDrop.fileProperties'), body: properties, doubt: 'properties' as const }] : []),
        ...divisions.map(piece => piece.doubt === 'before' ? { ...piece, title: t('ui.oneDrop.opening') } : piece),
    ];
    for (let start = 0; start < pieces.length; start++) {
        let end = start;
        while (pieces[end]?.doubt === 'repeat' && countWords(pieces[end].body) <= CONTENTS.words && !hasSentence(pieces[end].body)) end++;
        if (end - start >= CONTENTS.entries) for (const piece of pieces.slice(start, end)) piece.doubt = 'contents';
        start = Math.max(start, end - 1);
    }
    // The book's own title is often a heading, with the author's address under it.
    const first = pieces.find(piece => piece.doubt !== 'properties');
    if (first && first.doubt === null && first.title !== null && isTitlePage(first.body)) first.doubt = 'first';
    const isBook = pieces.some(piece => piece.doubt === null);
    const startsOut = ({ doubt, body }: typeof pieces[number]): boolean => doubt === 'contents' || doubt === 'properties' && !hasSentence(body)
        || isBook && (doubt === 'before' || doubt === 'first' || doubt === 'repeat') && isTitlePage(body);
    const whole = divisionsToModel(sourceKind, name, pieces);
    const refs = flattenScenes(whole).map(scene => scene.sourceRef);
    const model = splitAtBreaks(whole);
    const scenes = flattenScenes(model);
    const doubts: DoubtfulText[] = [];
    pieces.forEach((piece, index) => {
        if (!piece.doubt) return;
        const ids = scenes.flatMap((scene, id) => scene.sourceRef === refs[index] || scene.sourceRef.startsWith(`${refs[index]}#`) ? [id] : []);
        const words = countWords(piece.body);
        const list = doubts[doubts.length - 1];
        // A contents list is one thing to decide on.
        if (piece.doubt === 'contents' && pieces[index - 1]?.doubt === 'contents') {
            list.scenes.push(...ids);
            list.text += ` · ${piece.title}`;
            list.words += words;
            return;
        }
        doubts.push({ kind: piece.doubt, startsOut: startsOut(piece), scenes: ids, heading: piece.doubt === 'repeat' || piece.doubt === 'first' ? piece.title ?? '' : '', text: piece.doubt === 'contents' ? piece.title ?? '' : piece.body, words }); // SAFE: only a file without headings has a piece without a title, and nothing in it is in doubt
    });
    return { model, doubts };
}

/**
 * Notes in subfolders are read in number order, folders and all. Where numbers
 * don't settle it, TOC.md can. Failing both, the notes beside the subfolders are
 * the book when they are in order themselves, and the rest is named. Null when
 * that would leave out a note that belongs to the book.
 */
async function readNestedNotes(notes: MarkdownNote[], source: ManuscriptFiles): Promise<{ model: ManuscriptModel; leftOut: string[] } | null> {
    const folder = source.vaultFolder || source.name;
    const isNumbered = (note: MarkdownNote): boolean => /^\s*\d/.test(note.fileName);
    const hasText = (note: MarkdownNote): boolean => stripFrontmatter(note.content).trim() !== '';
    // Asked only of notes without text, so anything but the --- lines is a property.
    const hasProperties = (note: MarkdownNote): boolean => /[^\s-]/.test(note.content);
    // An empty note is no scene. One with properties alone needs a number to have a place.
    const placed = notes.filter(note => hasText(note) || (isNumbered(note) && hasProperties(note)));
    const unplaced = notes.filter(note => !placed.includes(note) && hasProperties(note));
    const modelOf = (scenes: ManuscriptScene[]): ManuscriptModel => ({
        sourceKind: 'md', chapters: [{ title: null, scenes: scenes.map(scene => ({ ...scene, sourceAct: deriveSourceAct(scene.sourceRef) })) }], customFields: collectCustomFields(scenes),
    });
    const namesOf = (left: MarkdownNote[]): string[] => left.map(note => note.fileName);

    const ordered = orderNumberedFiles(placed, folder);
    if (placed.length > 0 && ordered.kind === 'ok') return { model: modelOf(ordered.files.map(noteToScene)), leftOut: namesOf(unplaced) };
    const isBeside = (path: string): boolean => path === `${folder}/${fileName(path)}`;
    const nested = placed.filter(note => !isBeside(note.path));
    if (nested.some(isNumbered)) return null;
    const toc = await source.files.find(file => isBeside(file.path) && fileName(file.path).toLowerCase() === 'toc.md')?.text() ?? null; // SAFE: null means the folder has no TOC.md
    const inOrder = async (some: MarkdownNote[]): Promise<ManuscriptScene[] | null> => {
        const result = await ingestMarkdownFolder({ listNotes: () => Promise.resolve(some), readToc: () => Promise.resolve(toc) }, folder);
        return result.kind === 'ok' ? flattenScenes(result.model) : null;
    };
    const all = new Set(namesOf(placed)).size === placed.length ? await inOrder(placed) : null;
    if (all) return { model: modelOf(all), leftOut: namesOf(unplaced) };
    // TOC.md speaks of a note in a subfolder, so that note is part of the book.
    if (toc && nested.some(note => toc.toLowerCase().includes(titleFromSource(note.fileName).toLowerCase()))) return null;
    const beside = await inOrder(placed.filter(note => isBeside(note.path)));
    return beside ? { model: modelOf(beside), leftOut: namesOf([...nested, ...unplaced]) } : null;
}

/**
 * Scrivener exports a document's notes beside it: "1 Dawn Notes.txt" and "1 Dawn MetaData.txt" for "1 Dawn.txt".
 * Those are no part of the book, and an export of text files, or one with an outline, has no others. In a folder of
 * Markdown a chapter can have such a name too, so there each file is judged by itself:
 *   - A text file, or any MetaData, is Scrivener's.
 *   - A "… Notes.md" that TOC.md names is a chapter.
 *   - Beside its own scene, such as "1 Dawn.md", it is that scene's notes.
 *   - Otherwise it is a chapter when it has a place in the book: a number, or no other file to be the book.
 * A document the author chose by itself is the manuscript, whatever its name.
 */
async function splitOffNotes(source: ManuscriptFiles, hasOutline: boolean): Promise<{ scenes: ManuscriptFile[]; notes: string[] }> {
    const lower = (file: ManuscriptFile): string => file.path.toLowerCase();
    const isNotes = (file: ManuscriptFile): boolean => isScrivenerAuxiliaryFile(fileName(file.path));
    const files = source.files.filter(file => !inSnapshots(file.path) && (isProseFileName(fileName(file.path)) || isNotes(file)));
    if (files.length === 1 && source.name === fileName(files[0].path)) return { scenes: files, notes: [] };
    const others = files.filter(file => !isNotes(file));
    const noExtension = new Set(others.map(file => lower(file).replace(/\.[^./]*$/, '')));
    const isMarkdown = !hasOutline && others.every(file => fileExtension(file.path) === 'md');
    // TOC.md speaks for its own folder and those in it.
    const contents = await Promise.all(source.files.filter(file => fileName(file.path).toLowerCase() === 'toc.md')
        .map(async file => ({ folder: file.path.slice(0, file.path.lastIndexOf('/') + 1), text: await file.text() })));
    const isChapter = (file: ManuscriptFile): boolean => {
        const name = fileName(file.path);
        if (!isMarkdown || !/ notes\.md$/i.test(name)) return false;
        if (contents.some(toc => file.path.startsWith(toc.folder) && isListedInToc(name, toc.text))) return true;
        if (noExtension.has(lower(file).replace(/ notes\.md$/, ''))) return false;
        return /^\s*\d/.test(name) || others.length === 0;
    };
    const isLeftOut = (file: ManuscriptFile): boolean => isNotes(file) && !isChapter(file);
    return { scenes: files.filter(file => !isLeftOut(file)), notes: files.filter(isLeftOut).map(file => fileName(file.path)) };
}

/** Read the chosen files into a manuscript. */
export async function readManuscript(source: ManuscriptFiles, options: { importAnyway?: boolean } = {}): Promise<ManuscriptReading> {
    const outline = await source.outline();
    const { scenes: prose, notes: scrivenerNotes } = await splitOffNotes(source, !!outline);
    // One of them may be a scene, so every one is named.
    const leftOut = scrivenerNotes.length > 0 ? [t('ui.oneDrop.scrivenerNotesLeftOut', { names: scrivenerNotes.join(', ') })] : [];
    if (prose.length === 0) {
        return source.scrivenerProject ? stopped(t('ui.oneDrop.scrivenerProject'), true) : stopped([t('ui.oneDrop.nothingToRead'), ...leftOut].join(' '));
    }
    const flow = detectFlow(prose.map(file => fileName(file.path)), outline?.name ?? null)?.flow;
    if (flow === 'docx' || flow === 'single') {
        const [only] = prose;
        const name = fileName(only.path);
        try {
            const { model, doubts } = flow === 'docx' ? readOneFile('docx', name, extractDocxText(await only.bytes())) : readOneFile('md', name, extractPlainText(name, await only.text()));
            const notText = new Set(doubts.filter(doubt => doubt.kind === 'properties').flatMap(doubt => doubt.scenes));
            if (!flattenScenes(model).some((scene, id) => !notText.has(id) && scene.rawText.trim())) return stopped(t('ui.oneDrop.nothingToRead'));
            return { kind: 'read', model, doubts, outlineName: null, warnings: leftOut, fromScrivener: false };
        } catch (error) {
            if (error instanceof DocxParseError) return stopped(t('ui.oneDrop.wordUnreadable', { name }));
            throw error;
        }
    }

    const notes = prose.filter(file => /^(md|txt)$/.test(fileExtension(file.path)));
    if (notes.length === 0) return stopped(t('ui.oneDrop.oneWordFile'));
    const others = prose.filter(file => !notes.includes(file)).map(file => fileName(file.path));
    if (others.length > 0) leftOut.push(t('ui.oneDrop.leftOut', { names: nameList(others) }));
    const nested = new Set(notes.map(file => file.path.slice(0, file.path.lastIndexOf('/') + 1))).size > 1;
    const read = await Promise.all(notes.map(async file => ({ path: file.path, fileName: fileName(file.path), content: await file.text() })));
    if (read.some(file => isSceneClassFrontmatter(frontmatterOf(file.content) ?? undefined))) return stopped(t('ui.oneDrop.alreadyScenes'));
    const markdown = read.map(file => ({ ...file, frontmatter: frontmatterOf(file.content) }));
    const unreadable = read.filter(file => hasUnreadableProperties(file.content)).map(file => file.fileName);
    if (unreadable.length > 0) leftOut.push(t('ui.oneDrop.propertiesUnreadable', { names: nameList(unreadable) }));
    const sayNotCarried = (model: ManuscriptModel): void => {
        const names = propertiesNotCarried(markdown, model);
        if (names.length > 0) leftOut.push(t('ui.oneDrop.propertiesLeftOut', { names: nameList(names) }));
    };
    if (flow === 'folder' && nested) {
        const result = await readNestedNotes(markdown, source);
        if (!result) return stopped(t('ui.oneDrop.needsOrder'));
        sayNotCarried(result.model);
        if (result.leftOut.length > 0) leftOut.push(t('ui.oneDrop.leftOutNested', { names: nameList(result.leftOut) }));
        return { kind: 'read', model: splitAtBreaks(result.model), doubts: [], outlineName: null, warnings: leftOut, fromScrivener: false };
    }
    if (flow === 'folder') {
        const toc = source.files.find(file => fileName(file.path).toLowerCase() === 'toc.md');
        const result = await ingestMarkdownFolder({
            listNotes: () => Promise.resolve(markdown),
            readToc: () => toc ? toc.text() : Promise.resolve(null),
        }, source.vaultFolder);
        if (result.kind !== 'ok') return stopped(t('ui.oneDrop.needsOrder'));
        sayNotCarried(result.model);
        return { kind: 'read', model: splitAtBreaks(result.model), doubts: [], outlineName: null, warnings: leftOut, fromScrivener: false };
    }
    const result = await ingestScrivenerFolder({
        listSceneFiles: () => Promise.resolve(read),
        readSidecar: () => Promise.resolve(outline),
    }, source.vaultFolder || source.name, options);
    if (result.kind === 'empty') return stopped(t('ui.oneDrop.nothingToRead'), true);
    if (result.kind === 'problems') return result;
    return { kind: 'read', model: result.model, doubts: [], outlineName: result.outlineName, warnings: [...result.warnings, ...leftOut], fromScrivener: true };
}
