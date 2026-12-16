/*
 * A copied scene note gets its own Scene ID.
 *
 * Obsidian's "Make a copy" duplicates a note byte for byte, ID included, and
 * markers, Writing Studio and Community then cannot tell the two notes apart.
 * When a scene is copied inside a book, the copy gets a new ID and the
 * original keeps its own. Only a real copy is changed: a scene note made just
 * now, named the way Obsidian names a copy ("08 Rain 1" for "08 Rain"), whose
 * text matches the original byte for byte. Notes Obsidian finds at startup,
 * notes brought in from outside the vault, renamed notes, and notes that come
 * in together (a book arriving through Sync) are left alone.
 */
import { Notice, TAbstractFile, TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { bookNotes, booksForFile, type MarkerScene } from '../markers/sceneContext';
import { getActiveFrontmatterMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';
import { applyFrontmatterEdits, frontmatterValues, readFrontmatterText, replaceValueEdit, yamlScalar } from '../utils/frontmatterText';
import { isSceneClassFrontmatter, readSceneId, SCENE_ID_PREFIX, sceneIdKey } from '../utils/sceneIds';

/** A note written within this window counts as just made. */
export const JUST_MADE_MS = 30_000;

type Mappings = Record<string, string> | undefined;

/**
 * The note with its ID changed to `next`, or null when its ID is no longer
 * `expected`. Reads the ID through the author's property mappings. Every
 * other byte stays. Throws when the frontmatter can't be edited safely.
 */
export function withNewSceneId(content: string, expected: string, next: string, mappings?: Mappings): string | null {
    const text = readFrontmatterText(content);
    if (!text) return null;
    const normalized = normalizeFrontmatterKeys(frontmatterValues(text), mappings);
    const key = sceneIdKey(normalized);
    if (!key || readSceneId(normalized) !== expected) return null;
    const field = text.fields.find(entry => key in normalizeFrontmatterKeys({ [entry.key]: entry.value }, mappings));
    if (!field) return null;
    const updated = applyFrontmatterEdits(text, [replaceValueEdit(text, field, yamlScalar(next))]);
    const check = readFrontmatterText(updated);
    if (!check || readSceneId(normalizeFrontmatterKeys(frontmatterValues(check), mappings)) !== next) {
        throw new Error('The ID did not change as written.');
    }
    return updated;
}

/** 32-bit FNV-1a, as 8 hex digits. */
function fnv1a(input: string): string {
    let hash = 0x811c9dc5;
    for (let index = 0; index < input.length; index += 1) {
        hash ^= input.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, '0');
}

/**
 * The new ID for a copy. It comes from the shared ID and the copy's path, so
 * every device that fixes the same copy writes the same ID, and two devices
 * never leave two different IDs in one synced note.
 */
export function idForCopy(sharedId: string, copyPath: string, taken: ReadonlySet<string>): string {
    for (let attempt = 0; ; attempt += 1) {
        const id = SCENE_ID_PREFIX + fnv1a(`${sharedId}\n${copyPath}\n${attempt}`);
        if (!taken.has(id)) return id;
    }
}

/** Write a new ID into one note. Returns the new ID, or null when the note no longer had `expected`. Throws when the note can't be edited safely. */
export async function giveNoteNewSceneId(plugin: RadialTimelinePlugin, file: TFile, expected: string, taken: ReadonlySet<string>): Promise<string | null> {
    const next = idForCopy(expected, file.path, taken);
    const mappings = getActiveFrontmatterMappings(plugin.settings);
    let written = false;
    await plugin.app.vault.process(file, content => {
        const updated = withNewSceneId(content, expected, next, mappings);
        if (updated === null) return content;
        written = true;
        return updated;
    });
    return written ? next : null;
}

/** Obsidian names a copy after its original with a number: "08 Rain" becomes "08 Rain 1". */
/** A name ending in a space and a number, as Obsidian names a copy. */
const COPY_NAME = /\S \d+$/;

export function isNumberedCopy(copy: TFile, original: TFile): boolean {
    if (!copy.basename.startsWith(original.basename + ' ')) return false;
    return /^\d+$/.test(copy.basename.slice(original.basename.length + 1));
}

/**
 * Which scenes sharing `id` should get a new ID, so the original keeps its
 * own. The original is the scene the others are numbered after ("08 Rain"
 * and "08 Rain 1"). When the names don't tell, the scene the author is
 * marking gets the new ID: the button says so. Creation dates are not used:
 * a copy keeps its original's date on a Mac, and a synced vault has the
 * download dates.
 */
export function copiesOf(notes: readonly MarkerScene[], id: string, marked: TFile): TFile[] {
    const group = notes.filter(note => note.id === id && note.kind === 'Scene').map(note => note.file);
    if (group.length < 2 || !group.includes(marked)) return [];
    const originals = group.filter(file => !group.some(other => other !== file && isNumberedCopy(file, other)));
    if (originals.length === 1) return group.filter(file => file !== originals[0]);
    return [marked];
}

/** Give the copies of `id` in the book new IDs (see `copiesOf`). Returns the notes changed; the caller says when none could be. */
export async function renumberCopies(plugin: RadialTimelinePlugin, bookFolder: string, id: string, marked: TFile): Promise<TFile[]> {
    const notes = bookNotes(plugin, bookFolder);
    const taken = new Set(notes.map(note => note.id).filter((value): value is string => !!value));
    const changed: TFile[] = [];
    for (const copy of copiesOf(notes, id, marked)) {
        let next: string | null = null;
        try {
            next = await giveNoteNewSceneId(plugin, copy, id, taken);
        } catch (error) {
            console.warn('[Radial Timeline] Could not give a scene its own ID:', copy.path, error);
        }
        if (next) {
            taken.add(next);
            changed.push(copy);
        }
    }
    return changed;
}

/**
 * The original a newly made note was copied from, or null when the new note
 * is not a fresh copy of a scene. A copy is written just now, carries
 * Obsidian's copy name, and matches its original byte for byte. A note
 * brought in from elsewhere, or synced from another device, keeps its earlier
 * modified time. A renamed note keeps its own name.
 */
export async function originalOfCopy(
    plugin: RadialTimelinePlugin,
    file: TFile,
    madeAt: ReadonlyMap<string, number>,
    now: number
): Promise<{ original: TFile; id: string; folder: string } | null> {
    const books = booksForFile(file.path, plugin.settings.books);
    if (books.length !== 1) return null;
    if (Math.abs(now - file.stat.mtime) > JUST_MADE_MS) return null;
    // Only a name like Obsidian's copy name ("08 Rain 1") can be a copy: checked before the note is read.
    if (!COPY_NAME.test(file.basename)) return null;
    const content = await plugin.app.vault.read(file);
    let values: Record<string, unknown>;
    try {
        const text = readFrontmatterText(content);
        if (!text) return null;
        values = normalizeFrontmatterKeys(frontmatterValues(text), getActiveFrontmatterMappings(plugin.settings));
    } catch {
        return null; // Broken properties: not a scene this check can read.
    }
    if (!isSceneClassFrontmatter(values)) return null;
    const id = readSceneId(values);
    if (!id) return null;
    const folder = books[0].sourceFolder;
    const matches = bookNotes(plugin, folder).filter(note => note.file.path !== file.path && note.id === id);
    if (matches.length !== 1) return null;
    const original = matches[0].file;
    if (!isNumberedCopy(file, original)) return null;
    // Arrived together, as a synced book does: neither is known to be the copy.
    const originalMade = madeAt.get(original.path);
    if (originalMade !== undefined && now - originalMade <= JUST_MADE_MS) return null;
    if (await plugin.app.vault.read(original) !== content) return null;
    return { original, id, folder };
}

/** Watch for copied scenes. Call once the workspace layout is ready, so notes indexed at startup never count as new. */
export function registerSceneIdCopies(plugin: RadialTimelinePlugin): void {
    const madeAt = new Map<string, number>();
    const handle = async (file: TFile, now: number, earlier: ReadonlyMap<string, number>) => {
        const copy = await originalOfCopy(plugin, file, earlier, now);
        if (!copy) return;
        // The book was found before the awaits in originalOfCopy; a book setup
        // change since then must not leave this lookup reading [0] of nothing.
        const { original, id, folder } = copy;
        const taken = new Set(bookNotes(plugin, folder)
            .map(note => note.id).filter((value): value is string => !!value));
        let next: string | null = null;
        try {
            next = await giveNoteNewSceneId(plugin, file, id, taken);
        } catch (error) {
            console.warn('[Radial Timeline] Could not give a copied scene its own ID:', file.path, error);
        }
        new Notice(next
            ? t('ui.main.sceneCopyNewId', { note: file.basename, original: original.basename })
            : t('ui.main.sceneCopyNewIdFailed', { note: file.basename, original: original.basename }));
    };
    plugin.registerEvent(plugin.app.vault.on('create', (file: TAbstractFile) => {
        if (!(file instanceof TFile) || file.extension !== 'md') return;
        const now = Date.now();
        for (const [path, at] of madeAt) if (now - at > JUST_MADE_MS) madeAt.delete(path);
        const earlier = new Map(madeAt);
        madeAt.set(file.path, now);
        void handle(file, now, earlier)
            .catch(error => console.warn('[Radial Timeline] Could not check a new note for a copied Scene ID:', file.path, error));
    }));
}
