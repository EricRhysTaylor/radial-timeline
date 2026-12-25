import { describe, expect, it, vi } from 'vitest';
import { TFile, TFolder } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { legacyNotePlacement, parsePlacementFile, SKETCH_PLACEMENT_PATH, SketchPlacementStore } from './SketchPlacementStore';

type Handler = (...args: unknown[]) => void;

/** A vault of notes (frontmatter by path), an in-memory disk, and the vault events the store listens to. */
function fixture(notes: Record<string, Record<string, unknown>>, sidecar?: unknown) {
    const disk = new Map<string, string>();
    if (sidecar !== undefined) disk.set(SKETCH_PLACEMENT_PATH, JSON.stringify(sidecar));
    const handlers = new Map<string, Handler>();
    const cacheHandlers = new Map<string, Handler>();
    /** Notes Obsidian has not read yet: no cache at all. */
    const unindexed = new Set<string>();
    /** The vault's notes, the same objects each time, as Obsidian keeps one per note. */
    let noteFiles: TFile[] | null = null;
    const files = () => noteFiles ??= Object.keys(notes).map(path => new TFile(path));
    /** Notes whose file cannot be read at all. */
    const unreadable = new Set<string>();
    const cachedRead = vi.fn(async (file: TFile) => {
        if (unreadable.has(file.path)) throw new Error(`cannot read ${file.path}`);
        return `---\n${Object.entries(notes[file.path]).map(([key, value]) => `${key}: ${String(value)}`).join('\n')}\n---\nThe note's text.\n`;
    });
    let layoutReady: (() => void) | null = null;
    let duringWrite: (() => void) | null = null;
    const adapter = {
        exists: vi.fn(async (path: string) => disk.has(path)),
        read: vi.fn(async (path: string) => disk.get(path)!),
        mkdir: vi.fn(async (path: string) => { disk.set(path, ''); }),
        write: vi.fn(async (path: string, content: string) => {
            const act = duringWrite;
            duringWrite = null;
            act?.();
            await Promise.resolve();
            disk.set(path, content);
        }),
    };
    const processFrontMatter = vi.fn();
    const process = vi.fn();
    const plugin = {
        settings: { ...DEFAULT_SETTINGS, books: [{ id: 'b', title: 'Book', sourceFolder: 'Book' }] },
        app: {
            vault: {
                adapter, process, cachedRead,
                getMarkdownFiles: () => [...files()],
                getAbstractFileByPath: (path: string) => files().find(file => file.path === path) ?? null,
                on: (name: string, handler: Handler) => { handlers.set(name, handler); return {}; },
            },
            metadataCache: {
                getFileCache: (file: TFile) => unindexed.has(file.path) ? null : { frontmatter: notes[file.path] },
                on: (name: string, handler: Handler) => { cacheHandlers.set(name, handler); return { name }; },
                offref: (ref: { name: string }) => { cacheHandlers.delete(ref.name); },
            },
            workspace: { onLayoutReady: (callback: () => void) => { layoutReady = callback; } },
            fileManager: { processFrontMatter },
        },
    } as unknown as RadialTimelinePlugin; // SAFE: test double with only what the store reads
    const store = new SketchPlacementStore(plugin);
    const saved = () => JSON.parse(disk.get(SKETCH_PLACEMENT_PATH) ?? 'null') as { sketches: Record<string, unknown> } | null;
    /** Load as the plugin does, then wait for the one-time import. */
    const start = async () => {
        await store.initialize();
        store.load();
        layoutReady?.();
        await store.importFromNotes();
    };
    const fire = (name: string, ...args: unknown[]) => handlers.get(name)?.(...args);
    const settle = () => new Promise(resolve => setTimeout(resolve, 0));
    /** Obsidian's own signal. The store no longer listens for it; a test sends it as Obsidian does. */
    const fireCache = (name: string) => cacheHandlers.get(name)?.();
    const layout = () => layoutReady?.();
    const beforeNextWrite = (act: () => void) => { duringWrite = act; };
    /** The vault's own list, to delete, rename or add notes in. */
    const liveFiles = files;
    return { store, disk, saved, start, fire, fireCache, layout, files, liveFiles, beforeNextWrite, unindexed, unreadable, cachedRead, settle, processFrontMatter, process, notes };
}

describe('sketch placement sidecar', () => {
    it('writes placements to the sidecar file and never to a note', async () => {
        const f = fixture({ 'Book/Idea.md': { Class: 'Sketch', Act: 1 } });
        await f.start();
        expect(f.saved()).toBeNull();
        await f.store.set([['Book/Idea.md', { after: 'scn_1', order: 10 }]]);
        expect(f.saved()).toEqual({ schemaVersion: 1, sketches: { 'Book/Idea.md': { after: 'scn_1', order: 10 } } });
        expect(f.store.get('Book/Idea.md')).toEqual({ after: 'scn_1', order: 10 });
        expect(f.notes['Book/Idea.md']).toEqual({ Class: 'Sketch', Act: 1 });
        expect(f.processFrontMatter).not.toHaveBeenCalled();
        expect(f.process).not.toHaveBeenCalled();
        // Clearing a placement drops the entry.
        await f.store.set([['Book/Idea.md', null]]);
        expect(f.saved()?.sketches).toEqual({});
    });

    it('copies the old note lines into a new sidecar once, leaving the notes as they are', async () => {
        const notes = {
            'Book/A.md': { Class: 'Sketch', 'Place after scene': 'scn_1', 'Sketch order': 20 },
            'Book/B.md': { class: 'sketch', 'sketch order': 10 },
            'Book/Scene.md': { Class: 'Scene', 'Place after scene': 'scn_1' },
            'Book/Plain.md': { Class: 'Sketch' },
        };
        const before = JSON.stringify(notes);
        const f = fixture(notes);
        await f.start();
        expect(f.saved()?.sketches).toEqual({ 'Book/A.md': { after: 'scn_1', order: 20 }, 'Book/B.md': { order: 10 } });
        expect(JSON.stringify(notes)).toBe(before);
        expect(f.processFrontMatter).not.toHaveBeenCalled();
        expect(f.process).not.toHaveBeenCalled();
    });

    it('copies the position of a note Obsidian has not read yet, by reading the note itself', async () => {
        const f = fixture({
            'Book/A.md': { Class: 'Sketch', 'Sketch order': 20 },
            'Book/B.md': { Class: 'Sketch', 'Place after scene': 'scn_1', 'Sketch order': 10 },
            'Book/Scene.md': { Class: 'Scene', 'Sketch order': 30 },
        });
        f.unindexed.add('Book/B.md');
        f.unindexed.add('Book/Scene.md');
        await f.store.initialize();
        f.store.load();
        f.layout();
        // At startup with an empty cache Obsidian sends `resolved` after each note, long before the last.
        f.fireCache('resolved');
        await f.store.assertWritable();
        expect(f.saved()?.sketches).toEqual({ 'Book/A.md': { order: 20 }, 'Book/B.md': { after: 'scn_1', order: 10 } });
        // Only the notes Obsidian had not read were opened.
        expect(f.cachedRead.mock.calls.map(([file]) => file.path)).toEqual(['Book/B.md', 'Book/Scene.md']);
    });

    it('does not hold a change for a note that cannot be read, and copies the rest', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const f = fixture({ 'Book/A.md': { Class: 'Sketch', 'Sketch order': 20 }, 'Book/Broken.md': { Class: 'Sketch', 'Sketch order': 10 } });
        f.unindexed.add('Book/Broken.md');
        f.unreadable.add('Book/Broken.md');
        await f.store.initialize();
        f.store.load();
        f.layout();
        await f.store.set([['Book/New.md', { after: 'scn_1' }]]);
        expect(f.saved()?.sketches).toEqual({ 'Book/A.md': { order: 20 }, 'Book/New.md': { after: 'scn_1' } });
        expect(warn).toHaveBeenCalledWith(expect.any(String), 'Book/Broken.md', expect.any(Error));
        warn.mockRestore();
    });

    it('leaves a sidecar alone when another device syncs it in while the notes are being read', async () => {
        const f = fixture({ 'Book/A.md': { Class: 'Sketch', 'Sketch order': 20 }, 'Book/B.md': { Class: 'Sketch', 'Sketch order': 10 } });
        f.unindexed.add('Book/B.md');
        f.cachedRead.mockImplementationOnce(async () => {
            f.disk.set(SKETCH_PLACEMENT_PATH, JSON.stringify({ schemaVersion: 1, sketches: { 'Book/A.md': { order: 5 } } }));
            f.fire('create', new TFile(SKETCH_PLACEMENT_PATH));
            await f.settle();
            return '---\nClass: Sketch\nSketch order: 10\n---\n';
        });
        await f.store.initialize();
        f.store.load();
        f.layout();
        await f.store.assertWritable();
        // B has no place on the other device; its old line does not put it back.
        expect(f.saved()?.sketches).toEqual({ 'Book/A.md': { order: 5 } });
        expect(f.store.get('Book/B.md')).toBeUndefined();
    });

    it.each([
        ['a deletion', 'before', 'delete', { 'Book/A.md': { order: 5 } }],
        ['a rename', 'before', 'rename', { 'Book/A.md': { order: 5 } }],
        ['a deletion', 'after', 'delete', {}],
        ['a rename', 'after', 'rename', { 'Book/Moved.md': { order: 5 } }],
    ] as const)('%s %s a sidecar syncs in applies only to what was there then (%s)', async (_what, when, event, expected) => {
        const f = fixture({ 'Book/B.md': { Class: 'Sketch' } });
        f.unindexed.add('Book/B.md');
        const change = () => (event === 'delete' ? f.fire('delete', new TFile('Book/A.md')) : f.fire('rename', new TFile('Book/Moved.md'), 'Book/A.md'));
        f.cachedRead.mockImplementationOnce(async () => {
            if (when === 'before') change();
            // Another device made a new note at the path, and gave it its place.
            f.disk.set(SKETCH_PLACEMENT_PATH, JSON.stringify({ schemaVersion: 1, sketches: { 'Book/A.md': { order: 5 } } }));
            f.fire('create', new TFile(SKETCH_PLACEMENT_PATH));
            // Obsidian has said the file is here; the store may still be reading it.
            if (when === 'after') change();
            await f.settle();
            return '---\nClass: Sketch\n---\n';
        });
        await f.store.initialize();
        f.store.load();
        f.layout();
        await f.store.assertWritable();
        expect(f.saved()?.sketches).toEqual(expected);
        expect(f.store.get('Book/A.md')).toEqual((expected as Record<string, unknown>)['Book/A.md']);
    });

    it('saves a note renamed while the notes are being read under its new name', async () => {
        const f = fixture({ 'Book/A.md': { Class: 'Sketch', 'Sketch order': 20 }, 'Book/B.md': { Class: 'Sketch', 'Sketch order': 10 } });
        f.unindexed.add('Book/B.md');
        const files = f.files();
        f.cachedRead.mockImplementationOnce(async () => {
            // Obsidian renames A in place while B is being read.
            files[0].path = 'Book/Renamed.md';
            return '---\nClass: Sketch\nSketch order: 10\n---\n';
        });
        await f.store.initialize();
        f.store.load();
        f.layout();
        await f.store.assertWritable();
        expect(f.saved()?.sketches).toEqual({ 'Book/Renamed.md': { order: 20 }, 'Book/B.md': { order: 10 } });
    });

    describe('a deleted note whose path is used again', () => {
        /** Delete Book/A.md as Obsidian does, then give its path to Book/B.md or to a new note. */
        const reuse = (f: ReturnType<typeof fixture>, how: 'rename' | 'create' | 'nothing') => {
            const files = f.liveFiles();
            const a = files.find(file => file.path === 'Book/A.md')!;
            files.splice(files.indexOf(a), 1);
            f.fire('delete', a);
            if (how === 'rename') {
                files.find(file => file.path === 'Book/B.md')!.path = 'Book/A.md';
                f.fire('rename', files.find(file => file.path === 'Book/A.md'), 'Book/B.md');
            }
            if (how === 'create') files.push(new TFile('Book/A.md'));
        };
        const C = { order: 30 };

        it.each([
            ['nothing', { 'Book/B.md': { order: 20 }, 'Book/C.md': C }],
            ['rename', { 'Book/A.md': { order: 20 }, 'Book/C.md': C }],
            ['create', { 'Book/B.md': { order: 20 }, 'Book/C.md': C }],
        ] as const)('during the first copy (%s)', async (how, expected) => {
            const f = fixture({
                'Book/A.md': { Class: 'Sketch', 'Sketch order': 10 },
                'Book/B.md': { Class: 'Sketch', 'Sketch order': 20 },
                'Book/C.md': { Class: 'Sketch', 'Sketch order': 30 },
            });
            f.unindexed.add('Book/C.md');
            const read = f.cachedRead.getMockImplementation()!;
            f.cachedRead.mockImplementation(async file => { reuse(f, how); return read(file); });
            await f.start();
            await f.settle();
            expect(f.saved()?.sketches).toEqual(expected);
        });

        it.each([
            ['nothing', { 'Book/B.md': { order: 20 } }],
            ['rename', { 'Book/A.md': { order: 20 } }],
            ['create', { 'Book/A.md': { order: 99 }, 'Book/B.md': { order: 20 } }],
        ] as const)('during the save of the first copy (%s)', async (how, expected) => {
            const f = fixture({
                'Book/A.md': { Class: 'Sketch', 'Sketch order': 10 },
                'Book/B.md': { Class: 'Sketch', 'Sketch order': 20 },
            });
            let placed: Promise<void> | undefined;
            f.beforeNextWrite(() => {
                reuse(f, how);
                if (how === 'create') placed = f.store.set([['Book/A.md', { order: 99 }]]);
            });
            await f.start();
            await placed;
            await f.settle();
            expect(f.saved()?.sketches).toEqual(expected);
        });

        it.each([
            ['nothing', { 'Book/B.md': { order: 21 } }],
            ['rename', { 'Book/A.md': { order: 21 } }],
            ['create', { 'Book/A.md': { order: 99 }, 'Book/B.md': { order: 21 } }],
        ] as const)('during a running save (%s)', async (how, expected) => {
            const f = fixture({ 'Book/A.md': { Class: 'Sketch' }, 'Book/B.md': { Class: 'Sketch' } },
                { schemaVersion: 1, sketches: { 'Book/B.md': { order: 20 } } });
            await f.start();
            let placed: Promise<void> | undefined;
            f.beforeNextWrite(() => {
                reuse(f, how);
                if (how === 'create') placed = f.store.set([['Book/A.md', { order: 99 }]]);
            });
            // A gets its place in the very save that is running when it is deleted.
            await f.store.set([['Book/A.md', { order: 11 }], ['Book/B.md', { order: 21 }]]);
            await placed;
            await f.settle();
            expect(f.saved()?.sketches).toEqual(expected);
        });
    });

    it.each([
        ['then deletes it, and a new note takes its path', (f: ReturnType<typeof fixture>, a: TFile) => {
            f.liveFiles().splice(0, 1);
            f.fire('delete', a);
            f.liveFiles().push(new TFile('Book/A.md'));
        }, { 'Book/B.md': { order: 20 } }],
        ['then deletes it, and another sketch takes its path', (f: ReturnType<typeof fixture>, a: TFile) => {
            const [, b] = f.liveFiles();
            f.liveFiles().splice(0, 1);
            f.fire('delete', a);
            b.path = 'Book/A.md';
            f.fire('rename', b, 'Book/B.md');
        }, { 'Book/A.md': { order: 20 } }],
        ['then renames it', (f: ReturnType<typeof fixture>, a: TFile) => {
            a.path = 'Book/New.md';
            f.fire('rename', a, 'Book/A.md');
        }, { 'Book/New.md': { order: 99 }, 'Book/B.md': { order: 20 } }],
    ] as const)('follows a sketch the author places during the first copy, %s', async (_what, act, expected) => {
        const f = fixture({
            'Book/A.md': { Class: 'Sketch', 'Sketch order': 10 },
            'Book/B.md': { Class: 'Sketch', 'Sketch order': 20 },
            'Book/C.md': { Class: 'Scene' },
        });
        f.unindexed.add('Book/C.md');
        let placed: Promise<void> | undefined;
        const read = f.cachedRead.getMockImplementation()!;
        f.cachedRead.mockImplementation(async file => {
            placed = f.store.set([['Book/A.md', { order: 99 }]]);
            act(f, f.liveFiles()[0]);
            return read(file);
        });
        await f.start();
        await placed;
        await f.settle();
        expect(f.saved()?.sketches).toEqual(expected);
    });

    it('a sidecar that syncs in twice with the same places drops a deletion from between the two', async () => {
        const f = fixture({ 'Book/A.md': { Class: 'Sketch', 'Sketch order': 10 }, 'Book/C.md': { Class: 'Scene' } });
        f.unindexed.add('Book/C.md');
        const synced = JSON.stringify({ schemaVersion: 1, sketches: { 'Book/A.md': { order: 30 } } });
        const read = f.cachedRead.getMockImplementation()!;
        f.cachedRead.mockImplementation(async file => {
            const [a] = f.liveFiles();
            f.disk.set(SKETCH_PLACEMENT_PATH, synced);
            f.fire('modify', new TFile(SKETCH_PLACEMENT_PATH));
            await new Promise(resolve => setTimeout(resolve));
            f.liveFiles().splice(0, 1);
            f.fire('delete', a);
            // The other device's sketch takes the path, with the same place.
            f.liveFiles().push(new TFile('Book/A.md'));
            f.fire('modify', new TFile(SKETCH_PLACEMENT_PATH));
            return read(file);
        });
        await f.start();
        await f.settle();
        expect(f.store.get('Book/A.md')).toEqual({ order: 30 });
        expect(f.saved()?.sketches).toEqual({ 'Book/A.md': { order: 30 } });
    });

    it('keeps a place the author cleared during the first copy cleared', async () => {
        const f = fixture({ 'Book/A.md': { Class: 'Sketch', 'Sketch order': 10 }, 'Book/B.md': { Class: 'Sketch', 'Sketch order': 20 } });
        const cleared = f.store.set([['Book/A.md', null]]);
        await f.start();
        await cleared;
        expect(f.saved()?.sketches).toEqual({ 'Book/B.md': { order: 20 } });
    });

    it('saves that the only copied place was cleared during the first copy, so the next start does not copy it again', async () => {
        const notes = { 'Book/A.md': { Class: 'Sketch', 'Sketch order': 10 } };
        const f = fixture(notes);
        const cleared = f.store.set([['Book/A.md', null]]);
        await f.start();
        await cleared;
        expect(f.saved()).toEqual({ schemaVersion: 1, sketches: {} });
        const again = fixture(notes);
        f.disk.forEach((text, path) => again.disk.set(path, text));
        await again.start();
        expect(again.store.get('Book/A.md')).toBeUndefined();
    });

    it('writes nothing and shows no notice when a deleted note had no place', async () => {
        const f = fixture({ 'Book/Scene.md': { Class: 'Scene' } });
        await f.start();
        f.fire('delete', f.files()[0]);
        await f.settle();
        expect(f.saved()).toBeNull();
    });

    it('copies once when the import is asked for twice', async () => {
        const f = fixture({ 'Book/A.md': { Class: 'Sketch', 'Sketch order': 20 } });
        f.unindexed.add('Book/A.md');
        await f.start();
        expect(f.cachedRead).toHaveBeenCalledTimes(1);
        expect(f.saved()?.sketches).toEqual({ 'Book/A.md': { order: 20 } });
    });

    it('opens no note when a sidecar exists', async () => {
        const f = fixture({ 'Book/A.md': { Class: 'Sketch', 'Sketch order': 20 } }, { schemaVersion: 1, sketches: {} });
        f.unindexed.add('Book/A.md');
        await f.store.initialize();
        f.store.load();
        f.layout();
        await f.store.assertWritable();
        expect(f.cachedRead).not.toHaveBeenCalled();
        expect(f.saved()?.sketches).toEqual({});
    });

    it('imports at layout ready when every note is already read', async () => {
        const f = fixture({ 'Book/A.md': { Class: 'Sketch', 'Sketch order': 20 } });
        await f.store.initialize();
        f.store.load();
        f.layout();
        await f.store.assertWritable();
        expect(f.saved()?.sketches).toEqual({ 'Book/A.md': { order: 20 } });
    });

    it('never reads the old note lines again once a sidecar exists: the sidecar wins', async () => {
        const f = fixture({ 'Book/A.md': { Class: 'Sketch', 'Place after scene': 'scn_old', 'Sketch order': 99 } }, { schemaVersion: 1, sketches: { 'Book/A.md': { order: 5 } } });
        await f.start();
        expect(f.store.get('Book/A.md')).toEqual({ order: 5 });
        expect(f.saved()?.sketches).toEqual({ 'Book/A.md': { order: 5 } });
    });

    it('makes no file in a vault with nothing to import', async () => {
        const f = fixture({ 'Book/A.md': { Class: 'Sketch' } });
        await f.start();
        expect(f.disk.size).toBe(0);
    });

    it('keeps a sketch’s placement when the note is renamed or its folder is moved', async () => {
        const f = fixture({});
        await f.start();
        await f.store.set([['Book/Idea.md', { after: 'scn_1', order: 10 }], ['Book/Part/Other.md', { order: 20 }]]);
        f.fire('rename', new TFile('Book/Better name.md'), 'Book/Idea.md');
        await f.settle();
        expect(f.store.get('Book/Idea.md')).toBeUndefined();
        expect(f.store.get('Book/Better name.md')).toEqual({ after: 'scn_1', order: 10 });
        f.fire('rename', new TFolder('Book/Section'), 'Book/Part');
        await f.settle();
        expect(f.store.get('Book/Section/Other.md')).toEqual({ order: 20 });
        expect(f.saved()?.sketches).toEqual({ 'Book/Better name.md': { after: 'scn_1', order: 10 }, 'Book/Section/Other.md': { order: 20 } });
    });

    it('drops a deleted sketch’s entry', async () => {
        const f = fixture({});
        await f.start();
        await f.store.set([['Book/Idea.md', { order: 10 }], ['Book/Keep.md', { order: 20 }]]);
        f.fire('delete', new TFile('Book/Idea.md'));
        await f.settle();
        expect(f.saved()?.sketches).toEqual({ 'Book/Keep.md': { order: 20 } });
    });

    it('reads the sidecar again when another device syncs it, and tells listeners', async () => {
        const f = fixture({});
        await f.start();
        const listener = vi.fn();
        f.store.subscribe(listener);
        f.disk.set(SKETCH_PLACEMENT_PATH, JSON.stringify({ schemaVersion: 1, sketches: { 'Book/Synced.md': { after: 'scn_9' } } }));
        f.fire('modify', new TFile(SKETCH_PLACEMENT_PATH));
        await f.settle();
        expect(f.store.get('Book/Synced.md')).toEqual({ after: 'scn_9' });
        expect(listener).toHaveBeenCalled();
    });

    it('refuses to write over a sidecar it could not read', async () => {
        const f = fixture({}, { schemaVersion: 2 });
        await f.start();
        expect(f.store.error).toBeTruthy();
        await expect(f.store.set([['Book/Idea.md', { order: 10 }]])).rejects.toThrow();
        expect(f.saved()).toEqual({ schemaVersion: 2 });
    });
});

describe('placement values', () => {
    it('keeps only a scene ID and a finite order', () => {
        expect(parsePlacementFile(JSON.stringify({ schemaVersion: 1, sketches: { a: { after: ' scn_1 ', order: 'x' }, b: { after: '', order: null } } })))
            .toEqual({ schemaVersion: 1, sketches: { a: { after: 'scn_1' } } });
        expect(legacyNotePlacement({ 'PLACE AFTER SCENE': 'scn_2', 'Sketch order': 30 })).toEqual({ after: 'scn_2', order: 30 });
        expect(legacyNotePlacement({ Class: 'Sketch' })).toBeNull();
    });
});
