import { describe, expect, it, vi } from 'vitest';
import { App, TFile, TFolder } from 'obsidian';
import { MARKERS_FOLDER, MarkerStore } from './MarkerStore';
import { ManuscriptMarker } from './model';

const marker: ManuscriptMarker = {
    schemaVersion: 1, id: 'mrk_0123abcd', bookFolder: 'Books/First', sourceSceneId: 'scn_a',
    linkedSceneId: null, note: 'Remember the key', anchor: { excerpt: 'a key', prefix: '', suffix: '' },
    createdAt: '2026-12-08T12:00:00.000Z', updatedAt: '2026-12-08T12:00:00.000Z',
};

function fixture(initial: [string, string][] = [], storage = new Map<string, unknown>()) {
    const files = new Map(initial);
    const handlers = new Map<string, (file: TFile | TFolder, oldPath?: string) => void>();
    const fileFor = (path: string) => Object.assign(Object.create(TFile.prototype), {
        path, name: path.slice(path.lastIndexOf('/') + 1),
    }) as TFile;
    const folders = new Set(['Radial Timeline', MARKERS_FOLDER]);
    const create = vi.fn(async (path: string, raw: string) => {
        if (files.has(path)) throw new Error('File exists');
        files.set(path, raw);
        return fileFor(path);
    });
    const process = vi.fn(async (file: TFile, mutate: (raw: string) => string) => files.set(file.path, mutate(files.get(file.path)!)));
    const app = {
        vault: {
            on: (event: string, callback: (file: TFile | TFolder, oldPath?: string) => void) => handlers.set(event, callback),
            getFolderByPath: (path: string) => folders.has(path),
            getFileByPath: (path: string) => files.has(path) ? fileFor(path) : null,
            getFiles: () => [...files.keys()].map(fileFor),
            read: async (file: TFile) => files.get(file.path),
            process,
            create,
        },
        workspace: { onLayoutReady: (load: () => void) => load() },
        loadLocalStorage: (key: string) => storage.get(key) ?? null,
        saveLocalStorage: vi.fn((key: string, value: unknown) => {
            if (value === null) storage.delete(key);
            else storage.set(key, value);
        }),
    } as unknown as App;
    const failedNotices = vi.fn();
    const store = new MarkerStore(app, failedNotices);
    store.onload();
    return { create, files, store, handlers, fileFor, storage, failedNotices, process, saveLocalStorage: vi.mocked(app.saveLocalStorage) };
}

describe('vault marker files', () => {
    it('repairs the source without changing the callback or accepting a stale repair', async () => {
        const { store } = fixture();
        const original = { ...marker, linkedSceneId: 'scn_b' };
        await store.capture(original);
        const anchor = { excerpt: 'A new key', prefix: '', suffix: '' };
        await store.update(original,{ bookFolder: 'Books/Second', sourceSceneId: 'scn_c', anchor });
        await expect(store.update(original,{ anchor: undefined })).rejects.toThrow();
        const moved = store.list()[0];
        expect(moved).toMatchObject({ id: original.id, bookFolder: 'Books/Second', sourceSceneId: 'scn_c', linkedSceneId: 'scn_b', anchor });
        await store.update(moved,{ anchor: undefined });
        expect(store.list()[0]).not.toHaveProperty('anchor');
        expect(store.list()[0]).toMatchObject({ note: original.note, sourceSceneId: 'scn_c', linkedSceneId: 'scn_b' });
    });
    it('keeps a failed capture intact and retries with the same adjacent passage and ID', async () => {
        const { create, files, store } = fixture();
        create.mockRejectedValueOnce(new Error('disk full'));
        await store.capture(marker);
        expect(store.failures()).toEqual([marker]);
        expect(store.list()).toEqual([]);
        store.editFailure(marker, 'Remember the blue key');
        await store.retry(store.failures()[0]);
        expect(store.failures()).toEqual([]);
        const data = JSON.parse(files.get(MARKERS_FOLDER + '/' + marker.id + '.json')!);
        expect(data).toMatchObject({ id: marker.id, note: 'Remember the blue key', anchor: marker.anchor });
    });

    // Code review 2026-12-09 (CR-2026-12-09): an edit made while Retry was saving was lost.
    it('keeps a note edited while its retry is saving', async () => {
        const { create, files, store } = fixture();
        create.mockRejectedValueOnce(new Error('disk full'));
        await store.capture(marker);
        let release: () => void = () => undefined;
        create.mockImplementationOnce(async (path: string, raw: string) => {
            await new Promise<void>(resolve => { release = resolve; });
            files.set(path, raw);
            return Object.assign(Object.create(TFile.prototype), { path, name: path.slice(path.lastIndexOf('/') + 1) }) as TFile;
        });
        const retrying = store.retry(store.failures()[0]);
        await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(2));
        store.editFailure(store.failures()[0], 'Remember the blue key');
        release();
        await retrying;
        expect(store.failures()).toEqual([]);
        expect(JSON.parse(files.get(MARKERS_FOLDER + '/' + marker.id + '.json')!)).toMatchObject({ note: 'Remember the blue key' });
    });

    // Code fixes 2026-12-09 (CODEFIX-2026-12-09): a marker that failed to save lived only in memory.
    it('keeps an unsaved marker through a reload, until it saves', async () => {
        const storage = new Map<string, unknown>();
        const first = fixture([], storage);
        first.create.mockRejectedValueOnce(new Error('disk full'));
        await first.store.capture(marker);
        first.store.editFailure(marker, 'Remember the blue key');
        const reloaded = fixture([], storage);
        expect(reloaded.store.failures()).toMatchObject([{ id: marker.id, note: 'Remember the blue key' }]);
        await vi.waitFor(() => expect(reloaded.failedNotices).toHaveBeenCalled());
        await reloaded.store.retry(reloaded.store.failures()[0]);
        expect(reloaded.store.failures()).toEqual([]);
        expect(storage.size).toBe(0);
        expect(fixture([], new Map([['radial-timeline-unsaved-markers', [{ id: 'mrk_0123abcd', note: 'half' }]]])).store.failures()).toEqual([]);
    });

    it('keeps corrupt files while loading, capturing, and rebasing other markers', async () => {
        const bad = MARKERS_FOLDER + '/mrk_12345678.json';
        const { store, files, handlers } = fixture([[bad, '{broken']]);
        await store.capture(marker);
        expect(store.errorCount()).toBe(1);
        expect(files.get(bad)).toBe('{broken');
        const folder = Object.assign(Object.create(TFolder.prototype), { path: 'Drafts' }) as TFolder;
        handlers.get('rename')?.(folder, 'Books');
        await vi.waitFor(() => expect(store.list()[0].bookFolder).toBe('Drafts/First'));
        expect(files.get(bad)).toBe('{broken');
    });

    it('rebases the latest stored note when it changes outside the vault cache', async () => {
        const { store, files, handlers } = fixture();
        await store.capture(marker);
        const path = MARKERS_FOLDER + '/' + marker.id + '.json';
        files.set(path, JSON.stringify({ ...marker, note: 'Edited on disk' }));

        const folder = Object.assign(Object.create(TFolder.prototype), { path: 'Drafts' }) as TFolder;
        handlers.get('rename')?.(folder, 'Books');
        await vi.waitFor(() => expect(store.list()[0]).toMatchObject({
            note: 'Edited on disk', bookFolder: 'Drafts/First',
        }));
    });

    it('drops queued changes to marker files that move out of the system folder', async () => {
        const { store, files, handlers, fileFor } = fixture();
        await store.capture(marker);
        const path = MARKERS_FOLDER + '/' + marker.id + '.json';
        const file = fileFor(path);
        handlers.get('modify')?.(file);
        file.path = 'Archive/' + file.name;
        files.set(file.path, files.get(path)!);
        files.delete(path);
        handlers.get('rename')?.(file, path);

        const other = { ...marker, id: 'mrk_0123abce' };
        await store.capture(other);
        expect(store.list()).toEqual([other]);
    });

    it('keeps the current folder when saving a failed capture edited before a rename', async () => {
        const { create, handlers, store } = fixture();
        create.mockRejectedValueOnce(new Error('disk full'));
        await store.capture(marker);
        const folder = Object.assign(Object.create(TFolder.prototype), { path: 'Drafts' }) as TFolder;
        handlers.get('rename')?.(folder, 'Books');
        await vi.waitFor(() => expect(store.failures()[0].bookFolder).toBe('Drafts/First'));

        store.editFailure(marker, 'Still remember the key');
        expect(store.failures()[0]).toMatchObject({ note: 'Still remember the key', bookFolder: 'Drafts/First' });
    });

    it('rejects a save using a stale review row when the same marker changed externally', async () => {
        const { files, store } = fixture();
        await store.capture(marker);
        const path = MARKERS_FOLDER + '/' + marker.id + '.json';
        files.set(path, JSON.stringify({ ...marker, note: 'Edited on disk' }));
        await expect(store.update(marker, { note: 'Stale edit' })).rejects.toThrow('changed on disk');
        expect(JSON.parse(files.get(path)!).note).toBe('Edited on disk');
    });
});

describe('linked sketch recovery', () => {
    const path = MARKERS_FOLDER + '/' + marker.id + '.json';
    const sketchPath = 'Books/First/Payoff.md';
    const sceneId = 'scn_0123abcd';

    it('retries the same sketch after reopening the vault and preserves a newer marker note', async () => {
        const f = fixture([[path, JSON.stringify(marker)]]);
        const create = async () => {
            await f.create(sketchPath, 'Sketch');
            return sceneId;
        };
        f.process.mockRejectedValueOnce(new Error('disk full'));
        expect(await f.store.createLinkedSketch(marker, create)).toBe('retry');
        expect(f.store.pendingSketchLink(marker.id)).toBe(sceneId);
        await expect(f.store.createLinkedSketch(marker, create)).rejects.toThrow('changed on disk');
        expect(f.create).toHaveBeenCalledTimes(1);

        const reloaded = fixture([...f.files], f.storage);
        reloaded.files.set(path, JSON.stringify({ ...marker, note: 'Newer note' }));
        expect(reloaded.store.pendingSketchLink(marker.id)).toBe(sceneId);
        await reloaded.store.retrySketchLink(marker, id => id === sceneId);
        expect(reloaded.store.list()).toMatchObject([{ note: 'Newer note', linkedSceneId: sceneId }]);
        expect(reloaded.files.get(sketchPath)).toBe('Sketch');
        expect(reloaded.create).not.toHaveBeenCalled();
        expect(reloaded.store.pendingSketchLink(marker.id)).toBeUndefined();
        expect(f.storage.size).toBe(0);
    });

    it('keeps the sketch when another edit links a different destination', async () => {
        const f = fixture([[path, JSON.stringify(marker)]]);
        const create = async () => {
            await f.create(sketchPath, 'Sketch');
            f.files.set(path, JSON.stringify({ ...marker, linkedSceneId: 'another_scene' }));
            return sceneId;
        };
        expect(await f.store.createLinkedSketch(marker, create)).toBe('retry');
        await expect(f.store.retrySketchLink(marker, () => true)).rejects.toThrow('changed on disk');
        await f.store.keepSketchUnlinked(marker.id);
        expect(f.store.pendingSketchLink(marker.id)).toBeUndefined();
        expect(f.files.get(sketchPath)).toBe('Sketch');
        expect(JSON.parse(f.files.get(path)!).linkedSceneId).toBe('another_scene');
    });

    it('clears a persisted retry when the marker is already linked on startup', async () => {
        const f = fixture([[path, JSON.stringify({ ...marker, linkedSceneId: sceneId })]], new Map([
            ['radial-timeline-pending-sketch-links', { schemaVersion: 1, links: [[marker.id, sceneId]] }],
        ]));
        await vi.waitFor(() => expect(f.store.list()[0]?.linkedSceneId).toBe(sceneId));
        expect(f.store.pendingSketchLink(marker.id)).toBeUndefined();
        expect(f.storage.size).toBe(0);
        expect(f.process).not.toHaveBeenCalled();
    });

    it('clears the retry when another device links the marker to a different scene', async () => {
        const f = fixture([[path, JSON.stringify(marker)]]);
        f.process.mockRejectedValueOnce(new Error('disk full'));
        await f.store.createLinkedSketch(marker, async () => sceneId);
        f.files.set(path, JSON.stringify({ ...marker, linkedSceneId: 'another_scene' }));
        f.handlers.get('modify')!(f.fileFor(path));
        await vi.waitFor(() => expect(f.store.list()[0]?.linkedSceneId).toBe('another_scene'));
        expect(f.store.pendingSketchLink(marker.id)).toBeUndefined();
        expect(f.storage.size).toBe(0);
    });

    it('clears the retry when the marker is deleted on another device', async () => {
        const f = fixture([[path, JSON.stringify(marker)]]);
        f.process.mockRejectedValueOnce(new Error('disk full'));
        await f.store.createLinkedSketch(marker, async () => sceneId);
        const file = f.fileFor(path);
        f.files.delete(path);
        f.handlers.get('delete')!(file);
        await vi.waitFor(() => expect(f.store.pendingSketchLink(marker.id)).toBeUndefined());
        expect(f.storage.size).toBe(0);
    });

    it('attaches the sketch even when local recovery storage is unavailable', async () => {
        const f = fixture([[path, JSON.stringify(marker)]]);
        vi.spyOn(console, 'warn').mockImplementationOnce(() => undefined).mockImplementationOnce(() => undefined);
        f.saveLocalStorage.mockImplementation(() => { throw new Error('storage unavailable'); });

        expect(await f.store.createLinkedSketch(marker, async () => sceneId)).toBe('linked');
        expect(f.store.list()[0].linkedSceneId).toBe(sceneId);
        expect(f.store.pendingSketchLink(marker.id)).toBeUndefined();
        vi.mocked(console.warn).mockRestore();
    });

    it('keeps a retry in this session when neither local storage nor the link saves', async () => {
        const f = fixture([[path, JSON.stringify(marker)]]);
        vi.spyOn(console, 'warn').mockImplementationOnce(() => undefined);
        f.saveLocalStorage.mockImplementationOnce(() => { throw new Error('storage unavailable'); });
        f.process.mockRejectedValueOnce(new Error('disk full'));

        expect(await f.store.createLinkedSketch(marker, async () => sceneId)).toBe('retry-this-session');
        expect(f.store.pendingSketchLink(marker.id)).toBe(sceneId);
        expect(f.storage.size).toBe(0);
        await f.store.retrySketchLink(marker, () => true);
        expect(f.store.list()[0].linkedSceneId).toBe(sceneId);
        vi.mocked(console.warn).mockRestore();
    });

    it('can acknowledge a link that reached disk just before local recovery resumed', async () => {
        const f = fixture([[path, JSON.stringify(marker)]]);
        f.process.mockRejectedValueOnce(new Error('disk full'));
        await f.store.createLinkedSketch(marker, async () => sceneId);
        f.files.set(path, JSON.stringify({ ...marker, linkedSceneId: sceneId }));
        await f.store.retrySketchLink(marker, () => true);
        expect(f.store.pendingSketchLink(marker.id)).toBeUndefined();
        expect(f.store.list()[0].linkedSceneId).toBe(sceneId);
    });
});

describe('marker popover', () => {
    // Code fixes 2026-12-09 (CODEFIX-2026-12-09): a click outside threw away a typed note.
    it('stays open on an outside click while a note is typed', async () => {
        const { outsidePointerAction } = await import('./MarkerPopover');
        expect(outsidePointerAction('', false, false)).toBe('close');
        expect(outsidePointerAction('   ', false, true)).toBe('close');
        expect(outsidePointerAction('Check the key', false, false)).toBe('warn');
        // Release review 2026-12-11: the reason shows once per popover, and a click on a notice passes.
        expect(outsidePointerAction('Check the key', false, true)).toBe('hold');
        expect(outsidePointerAction('Check the key', true, false)).toBe('pass');
        const { OVERLAY_SELECTOR, mayReplacePopover } = await import('./MarkerPopover');
        // Release review 2026-12-11: "Add marker" from a menu or command never drops a typed note.
        expect(mayReplacePopover(undefined)).toBe(true);
        expect(mayReplacePopover({ holdsText: () => false })).toBe(true);
        expect(mayReplacePopover({ holdsText: () => true })).toBe(false);
        expect(OVERLAY_SELECTOR.split(', ')).toEqual(['.notice-container', '.menu', '.modal-container', '.suggestion-container']);
    });

    // Release check 2026-12-11 (Obsidian Test): Escape to close a right-click menu also cancelled a typed note,
    // because the menu doesn't take focus and the key came from the editor.
    it('leaves Escape to an open menu', async () => {
        const { escapeCancelsNote, ESCAPE_LAYER_SELECTOR } = await import('./MarkerPopover');
        expect(escapeCancelsNote(false, false)).toBe(true);
        expect(escapeCancelsNote(false, true)).toBe(false);
        expect(escapeCancelsNote(true, false)).toBe(false);
        expect(ESCAPE_LAYER_SELECTOR.split(', ')).toEqual(['.menu', '.modal-container', '.suggestion-container']);
    });

    // Release review 2026-12-11: a marker that can never save came back at every start with no way to drop it.
    it('discards an unsaved marker for good', async () => {
        const storage = new Map<string, unknown>();
        const first = fixture([], storage);
        first.create.mockRejectedValueOnce(new Error('disk full'));
        await first.store.capture(marker);
        await first.store.discardFailure(first.store.failures()[0]);
        expect(first.store.failures()).toEqual([]);
        // A Retry already running when Discard is chosen can neither save the marker nor put it back.
        const racing = fixture([], storage);
        racing.create.mockRejectedValueOnce(new Error('disk full'));
        await racing.store.capture(marker);
        const failed = racing.store.failures()[0];
        let fail: (error: Error) => void = () => undefined;
        racing.create.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
        const retry = racing.store.retry(failed);
        await vi.waitFor(() => expect(racing.create).toHaveBeenCalledTimes(2));
        const discard = racing.store.discardFailure(failed);
        fail(new Error('still full'));
        await Promise.all([retry, discard]);
        expect(racing.store.failures()).toEqual([]);
        expect(fixture([], storage).store.failures()).toEqual([]);
    });
});
