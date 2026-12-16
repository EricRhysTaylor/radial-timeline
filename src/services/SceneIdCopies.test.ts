import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { frontmatterValues, readFrontmatterText } from '../utils/frontmatterText';
import { readSceneId } from '../utils/sceneIds';
import { bookNotes, DuplicateSceneIdError, resolveCapture } from '../markers/sceneContext';
import { copiesOf, idForCopy, JUST_MADE_MS, registerSceneIdCopies, renumberCopies, withNewSceneId } from './SceneIdCopies';

const { notices } = vi.hoisted(() => ({ notices: [] as string[] }));
vi.mock('../../tests/mocks/obsidian.ts', async original => ({
    ...(await original<typeof import('obsidian')>()),
    Notice: class { constructor(message: string) { notices.push(message); } },
}));

const NOW = Date.parse('2026-12-14T12:00:00Z');
const scene = (id: string, body = 'She opens the door.') =>
    `---\nID: ${id}\nClass: Scene\n# The author's own comment\nSubplot: Main Plot\n---\n${body}\n`;

/** An in-memory vault with one book, enough for the copy check and the marker check. */
function vault() {
    const content = new Map<string, string>();
    const files = new Map<string, TFile>();
    const handlers: Array<(file: TFile) => void> = [];
    const writes: string[] = [];
    const add = (path: string, text: string, ctime: number, mtime = ctime) => {
        const file = Object.assign(new TFile(path), { stat: { ctime, mtime, size: text.length } });
        files.set(path, file);
        content.set(path, text);
        return file;
    };
    const plugin = {
        settings: { books: [{ id: 'book', sourceFolder: 'Book' }], enableCustomMetadataMapping: false },
        registerEvent: () => {},
        app: {
            vault: {
                getMarkdownFiles: () => [...files.values()],
                read: async (file: TFile) => content.get(file.path)!,
                process: async (file: TFile, edit: (text: string) => string) => {
                    const next = edit(content.get(file.path)!);
                    if (next !== content.get(file.path)) writes.push(file.path);
                    content.set(file.path, next);
                    return next;
                },
                on: (name: string, handler: (file: TFile) => void) => { if (name === 'create') handlers.push(handler); return {}; },
            },
            metadataCache: {
                getFileCache: (file: TFile) => {
                    const text = readFrontmatterText(content.get(file.path) ?? '');
                    return text ? { frontmatter: frontmatterValues(text) } : null;
                },
            },
        },
    } as unknown as RadialTimelinePlugin; // SAFE: in-memory vault test double
    /** Make a note the way Obsidian does, then let the plugin's check finish. */
    const create = async (path: string, text: string, ctime = Date.now(), mtime = Date.now()) => {
        const file = add(path, text, ctime, mtime);
        handlers.forEach(handler => handler(file));
        await new Promise(resolve => setTimeout(resolve, 0));
        await new Promise(resolve => setTimeout(resolve, 0));
        return file;
    };
    const idOf = (path: string) => readSceneId(frontmatterValues(readFrontmatterText(content.get(path)!)!));
    return { plugin, add, create, content, files, writes, idOf };
}

beforeEach(() => {
    notices.length = 0;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
});

describe('a copied scene gets its own ID', () => {
    it('gives the copy a new ID, keeps the original, and names the copy in a notice', async () => {
        const v = vault();
        const original = scene('scn_aaaaaaaa');
        v.add('Book/03 The door.md', original, NOW - 86_400_000);
        registerSceneIdCopies(v.plugin);
        // On a Mac, Obsidian's copy keeps the original's creation date; only its modified time is new.
        await v.create('Book/03 The door 1.md', original, NOW - 86_400_000, NOW);

        expect(v.content.get('Book/03 The door.md')).toBe(original);
        const copyId = v.idOf('Book/03 The door 1.md');
        expect(copyId).toMatch(/^scn_[0-9a-f]{8}$/);
        expect(copyId).not.toBe('scn_aaaaaaaa');
        // Only the ID line changed: the author's comment and body are as they were.
        expect(v.content.get('Book/03 The door 1.md')).toBe(original.replace('scn_aaaaaaaa', copyId!));
        expect(notices).toEqual(['“03 The door 1” is a copy of “03 The door”, so it now has its own ID.']);
    });

    it('leaves a renamed or moved note alone: Obsidian reports those as a rename, and the ID stays unique', async () => {
        const v = vault();
        registerSceneIdCopies(v.plugin);
        // A note moved into the book from another folder.
        await v.create('Book/04 Moved.md', scene('scn_bbbbbbbb'));
        expect(v.writes).toEqual([]);
        expect(v.idOf('Book/04 Moved.md')).toBe('scn_bbbbbbbb');
        expect(notices).toEqual([]);
    });

    it('does not read a new note or look through the book unless its name is a copy name', async () => {
        const v = vault();
        const read = vi.spyOn(v.plugin.app.vault, 'read');
        const scan = vi.spyOn(v.plugin.app.vault, 'getMarkdownFiles');
        registerSceneIdCopies(v.plugin);
        await v.create('Book/09 New scene.md', scene('scn_99999999'));
        expect(read).not.toHaveBeenCalled();
        expect(scan).not.toHaveBeenCalled();
    });

    it('leaves notes that arrive together alone, as a book coming in through Sync does', async () => {
        const v = vault();
        registerSceneIdCopies(v.plugin);
        const text = scene('scn_cccccccc');
        // Sync keeps each note's modified time from the other device.
        await v.create('Book/05 Arrival.md', text, NOW, NOW - 86_400_000);
        await v.create('Book/05 Arrival 1.md', text, NOW, NOW - 86_400_000);
        // Even two notes written just now are left alone when they come in together.
        await v.create('Book/05 Pair.md', scene('scn_c0c0c0c0'), NOW, NOW);
        await v.create('Book/05 Pair 1.md', scene('scn_c0c0c0c0'), NOW, NOW);
        expect(v.writes).toEqual([]);
        expect(notices).toEqual([]);
    });

    it('leaves notes from startup alone: only notes made after the plugin starts watching are checked', async () => {
        const v = vault();
        const text = scene('scn_dddddddd');
        v.add('Book/06 Old.md', text, NOW - 86_400_000);
        v.add('Book/06 Old 1.md', text, NOW - 1000);
        registerSceneIdCopies(v.plugin);
        expect(v.writes).toEqual([]);
    });

    it('leaves a note with an old modified time, text that differs, or its own name alone', async () => {
        const v = vault();
        const text = scene('scn_eeeeeeee');
        v.add('Book/07 Source.md', text, NOW - 86_400_000);
        registerSceneIdCopies(v.plugin);
        // Brought in from outside the vault with its old modified time.
        await v.create('Book/07 Source 1.md', text, NOW, NOW - JUST_MADE_MS - 1);
        // A different draft under the same ID.
        await v.create('Book/07 Source 2.md', scene('scn_eeeeeeee', 'A different draft.'));
        // A rename synced from another device can arrive as a new note before the old one goes.
        await v.create('Book/08 Source renamed.md', text);
        expect(v.writes).toEqual([]);
        expect(notices).toEqual([]);
    });

    it('changes only the ID value, wherever the note puts it, under the older Scene Id name too', () => {
        const note = '---\nTitle: A # kept\nid: "scn_12345678"\n---\nBody\n';
        expect(withNewSceneId(note, 'scn_12345678', 'scn_87654321')).toBe('---\nTitle: A # kept\nid: scn_87654321\n---\nBody\n');
        expect(withNewSceneId(note, 'scn_00000000', 'scn_87654321')).toBeNull();
        const legacy = '---\nScene Id: scn_12345678\nClass: Scene\n---\nBody\n';
        expect(withNewSceneId(legacy, 'scn_12345678', 'scn_87654321')).toBe('---\nScene Id: scn_87654321\nClass: Scene\n---\nBody\n');
    });

    it('gives one copy the same new ID on every device, so synced devices never disagree', () => {
        const first = idForCopy('scn_aaaaaaaa', 'Book/03 The door 1.md', new Set());
        expect(first).toMatch(/^scn_[0-9a-f]{8}$/);
        expect(idForCopy('scn_aaaaaaaa', 'Book/03 The door 1.md', new Set())).toBe(first);
        expect(idForCopy('scn_aaaaaaaa', 'Book/03 The door 2.md', new Set())).not.toBe(first);
        expect(idForCopy('scn_aaaaaaaa', 'Book/03 The door 1.md', new Set([first]))).not.toBe(first);
    });
});

describe('the marker error for a shared ID', () => {
    it('names the other note and gives only the copy a new ID, even when the author marks the original', async () => {
        const v = vault();
        const text = scene('scn_ffffffff');
        // A Mac copy: same creation date, named after the original with a number.
        const original = v.add('Book/08 Rain.md', text, NOW - 86_400_000);
        const copy = v.add('Book/08 Rain 1.md', text, NOW - 86_400_000, NOW - 3_600_000);

        let error: unknown;
        try { resolveCapture(v.plugin, original); } catch (caught) { error = caught; }
        expect(error).toBeInstanceOf(DuplicateSceneIdError);
        expect((error as Error).message).toBe('“08 Rain 1” has the same ID as this scene. Each note in a book needs its own ID.');
        expect(copiesOf(bookNotes(v.plugin, 'Book'), 'scn_ffffffff', original)).toEqual([copy]);

        expect(await renumberCopies(v.plugin, 'Book', 'scn_ffffffff', original)).toEqual([copy]);
        expect(v.content.get('Book/08 Rain.md')).toBe(text);
        expect(v.idOf('Book/08 Rain 1.md')).not.toBe('scn_ffffffff');
        expect(resolveCapture(v.plugin, original).sourceSceneId).toBe('scn_ffffffff');
        expect(resolveCapture(v.plugin, copy).sourceSceneId).toBe(v.idOf('Book/08 Rain 1.md'));
    });

    it('goes by the copy name, never by dates, and gives the marked scene the new ID when the names do not tell', () => {
        const v = vault();
        // A synced vault: the copy was downloaded first, so it looks older.
        const original = v.add('Book/09 Fog.md', scene('scn_99999999'), NOW - 3_600_000);
        const copy = v.add('Book/09 Fog 1.md', scene('scn_99999999'), NOW - 86_400_000);
        expect(copiesOf(bookNotes(v.plugin, 'Book'), 'scn_99999999', original)).toEqual([copy]);

        const a = v.add('Book/10 Wind.md', scene('scn_10101010'), NOW - 86_400_000);
        const b = v.add('Book/10 Wind rewrite.md', scene('scn_10101010'), NOW - 86_400_000);
        expect(copiesOf(bookNotes(v.plugin, 'Book'), 'scn_10101010', b)).toEqual([b]);
        expect(copiesOf(bookNotes(v.plugin, 'Book'), 'scn_10101010', a)).toEqual([a]);
    });

    it('never renumbers a note that is not a scene', () => {
        const v = vault();
        const sceneFile = v.add('Book/11 Tide.md', scene('scn_11111111'), NOW);
        v.add('Book/11 Tide 1.md', scene('scn_11111111').replace('Class: Scene', 'Class: Sketch'), NOW);
        expect(copiesOf(bookNotes(v.plugin, 'Book'), 'scn_11111111', sceneFile)).toEqual([]);
    });
});
