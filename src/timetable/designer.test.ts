import { describe, expect, it } from 'vitest';
import type { TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import type { TimelineItem } from '../types';
import { captureDestination } from '../markers/markerFolder';
import { repairSetup } from './designerSetup';
import { type ManuscriptMarker } from '../markers/model';
import { DesignerStore, continuityFile, ideasFile, type Note } from './DesignerStore';
import { bookWheel, characterFocus, focusColors, threadFocus } from './designerWheel';
import { designerCharacters, designerGroups, indexDesigner, relatedCharacters } from './designerIndex';
import { addIdea, emptyContinuity, inbox, noteClasses, noteFields, readContinuity, removeIdea, reviseNote, threadFor, toggleConnection } from './designerModel';
import { buildTableRow } from './timetableModel';
import { t } from '../i18n';
import { DEFAULT_SETTINGS } from '../settings/defaults';

const marker: ManuscriptMarker = {
    schemaVersion: 1, id: 'mrk_0123abcd', bookFolder: 'First', sourceSceneId: 'scn_12345678',
    linkedSceneId: 'scn_23456789', note: 'Remember the key', anchor: { excerpt: 'a key', prefix: '', suffix: '' },
    createdAt: '2026-12-08T12:00:00.000Z', updatedAt: '2026-12-08T12:00:00.000Z'
};
const sourcePath = 'Radial Timeline/Markers/mrk_0123abcd.json';
const source = JSON.stringify(marker, null, 2);
const file = (path: string) => ({ path, basename: path.slice(path.lastIndexOf('/')+1,-3) }) as TFile;
function fixture() {
    const files = new Map([[sourcePath, source]]);
    const handles = new Map<string, TFile>();
    function handle(path: string) {
        if (!handles.has(path)) handles.set(path, file(path));
        return handles.get(path)!;
    }
    let fail = '';
    const scenes: TimelineItem[] = [];
    const vault = {
        getFolderByPath: () => true,
        getFileByPath: (path: string) => files.has(path) ? handle(path) : null,
        getAllLoadedFiles: () => [...files.keys()].map(file),
        getMarkdownFiles: () => [...files.keys()].filter(path => path.endsWith('.md')).map(handle),
        read: async (f: TFile) => files.get(f.path),
        create: async (path: string, text: string) => {
            if (files.has(path) || fail === 'create' && path.endsWith('.md')) throw Error('interrupted');
            files.set(path,text);
        },
        process: async (f: TFile, change: (raw: string) => string) => {
            if (fail === 'complete' && f.path === continuityFile) throw Error('interrupted');
            files.set(f.path, change(files.get(f.path)!));
        }
    };
    const plugin = { settings: { books: [{ id: 'one', title: 'First', sourceFolder: 'First' }] },
        getSceneData: async () => scenes, markerStore: { pendingSketchLink: () => undefined }, app: {
            vault, metadataCache: { getFileCache: (f: TFile) => {
                const raw = files.get(f.path);
                return raw?.startsWith('---') ? { frontmatter: noteFields(raw) } : null;
            } },
            fileManager: { renameFile: async (f: TFile, path: string) => {
                if (files.has(path) || fail === 'move') throw Error('interrupted');
                files.set(path, files.get(f.path)!);
                files.delete(f.path);
                handles.delete(f.path);
                f.path = path;
                handles.set(path, f);
            } }
        }
    } as unknown as RadialTimelinePlugin;
    return { files, scenes, handle, plugin, vault, store: new DesignerStore(plugin), stop: (when: string) => { fail = when; }, reopen: () => new DesignerStore(plugin) };
}
describe('Add a scene', () => {
    it('writes a numbered scene with an act and every property, after the last scene of the book', async () => {
        const f = fixture();
        f.plugin.settings = { ...DEFAULT_SETTINGS, ...f.plugin.settings };
        const first = await f.store.create('one', 'Scene', 'The Arrival');
        const text = f.files.get('First/1 The Arrival.md') ?? '';
        expect(noteFields(text)).toMatchObject({ Class: 'Scene', Act: 1, Synopsis: 'The Arrival', Status: 'Todo' });
        expect(text).toContain(`${first}`);
        expect(text).toContain('Main Plot');
        f.scenes.push({ path: 'First/12 The Ball.md', title: '12 The Ball', date: '', itemType: 'Scene', act: '3', actNumber: 3 });
        await f.store.create('one', 'Scene', 'The Departure');
        expect(noteFields(f.files.get('First/13 The Departure.md') ?? '')).toMatchObject({ Act: 3 });
        await f.store.create('one', 'Sketch', 'An idea');
        expect(f.files.has('First/An idea.md')).toBe(true);
    });
});
describe('An idea made a scene of another book', () => {
    it('gets that book’s beats and main plot, and no number where its scenes have none', async () => {
        const f = fixture();
        const other = { id: 'two', title: 'Second', sourceFolder: 'Second', mainPlotName: 'The Escape' };
        f.plugin.settings = { ...DEFAULT_SETTINGS, ...f.plugin.settings, activeBookId: 'one' };
        f.plugin.settings.books = [{ ...f.plugin.settings.books[0], mainPlotName: 'The Heist' }, other];
        const asked: unknown[] = [];
        f.plugin.getSceneData = async options => { asked.push(options); return [{ path: 'Second/Arrival.md', title: 'Arrival', date: '', itemType: 'Scene', act: '1', actNumber: 1 }]; };
        await f.store.create('two', 'Scene', 'Departure');
        expect(asked).toEqual([{ sourcePath: 'Second', beatBook: other }]);
        expect(f.files.get('Second/Departure.md')).toContain('The Escape');
        expect(f.files.get('Second/Departure.md')).not.toContain('The Heist');
    });
});
describe('Per-book marker folders', () => {
    function setup() {
        const f = fixture();
        const folders = new Set(['First', 'First/Research', 'Second', 'Radial Timeline/Book Designer']);
        f.vault.getFolderByPath = (path?: string) => !!path && folders.has(path);
        Object.assign(f.vault, { createFolder: async (path: string) => { folders.add(path); } });
        const book = f.plugin.settings.books[0];
        book.markerFolder = 'Markers';
        f.plugin.settings.books.push({ id: 'two', title: 'Other', sourceFolder: 'Second' });
        return { ...f, book, folders };
    }

    it.each(['Who killed Jane?', 'Smith Jr.', 'The "Good" Son', 'Radial Timeline/First'])('preserves a registered book named %s', async root => {
        const f = setup();
        f.book.sourceFolder = root;
        f.folders.add(root);
        delete f.book.markerFolder;
        const existing = { ...marker, bookFolder: root };
        f.files.set(sourcePath, JSON.stringify(existing));
        await f.store.adopt(existing);
        expect(f.files.has(root + '/Remember the key.md')).toBe(true);
        f.book.markerFolder = 'Markers';
        await f.store.create('one', 'Marker', 'New key');
        expect(f.files.has(root + '/Markers/New key.md')).toBe(true);
    });

    it('creates Markers on the first write only, leaves other books and sketches alone and avoids collisions', async () => {
        const f = setup();
        expect(captureDestination(f.plugin, 'one')).toEqual({ markerFolder: 'Markers' });
        expect(f.folders.has('First/Markers')).toBe(false);
        await f.store.create('one', 'Marker', 'Bell');
        expect(f.folders.has('First/Markers')).toBe(true);
        await f.store.create('one', 'Marker', 'bell');
        await f.store.create('two', 'Marker', 'Bell');
        await f.store.create('one', 'Sketch', 'Aside');
        expect([...f.files.keys()].filter(path => path.endsWith('.md'))).toEqual([
            'First/Markers/Bell.md', 'First/Markers/bell 2.md', 'Second/Bell.md', 'First/Aside.md'
        ]);
    });

    it.each(['create', 'complete'])('resumes in the original capture folder after %s even with different settings', async stage => {
        const f = setup();
        const captured = { ...marker, markerFolder: 'Research' };
        f.files.set(sourcePath, JSON.stringify(captured));
        f.stop(stage);
        await expect(f.store.adopt(captured)).rejects.toThrow();
        f.book.markerFolder = '';
        f.stop('');
        await f.reopen().adopt(captured);
        expect([...f.files.keys()].filter(path => path.endsWith('.md'))).toEqual(['First/Research/Remember the key.md']);
        expect(f.folders.has('First/Markers')).toBe(false);
    });

    it('keeps a historical capture at the root and never moves an existing note', async () => {
        const f = setup();
        await f.store.adopt(marker);
        f.book.markerFolder = 'Research';
        await f.store.create('one', 'Marker', 'Second detail');
        await f.reopen().migrateMarkers([marker]);
        expect([...f.files.keys()].filter(path => path.endsWith('.md'))).toEqual(['First/Remember the key.md', 'First/Research/Second detail.md']);
    });

    it.each(['../Second', '/Second', 'Research/..', '.obsidian', 'A//B', 'Missing', 'x\\y', 'Markers/'])('rejects %s with the capture intact', async markerFolder => {
        const f = setup();
        const record = { ...marker, markerFolder };
        f.files.set(sourcePath, JSON.stringify(record));
        await expect(f.store.adopt(record)).rejects.toThrow();
        expect([...f.files.keys()]).toEqual([sourcePath]);
    });

    it('uses a folder already there under other capitals, and still refuses an unclear or shared one', async () => {
        const f = setup();
        f.vault.getAllLoadedFiles = () => [...f.files.keys(), ...f.folders].map(file);
        f.folders.add('First/markers');
        expect(captureDestination(f.plugin, 'one')).toEqual({ markerFolder: 'Markers' });
        await f.store.create('one', 'Marker', 'Bell');
        const record = { ...marker, markerFolder: 'Markers' };
        f.files.set(sourcePath, JSON.stringify(record));
        await f.store.adopt(record);
        expect([...f.files.keys()].filter(path => path.endsWith('.md'))).toEqual(['First/markers/Bell.md', 'First/markers/Remember the key.md']);
        expect(f.folders.has('First/Markers')).toBe(false);
        f.plugin.settings.books[1].sourceFolder = 'First/markers';
        expect(() => captureDestination(f.plugin, 'one')).toThrow();
        f.plugin.settings.books[1].sourceFolder = 'Second';
        f.folders.add('First/MARKERS');
        expect(() => captureDestination(f.plugin, 'one')).toThrow();
        f.folders.add('First/Markers');
        await f.store.create('one', 'Marker', 'Exact');
        expect(f.files.has('First/Markers/Exact.md')).toBe(true);
    });

    it('refuses nested books, missing directories and a file in place of the new folder', async () => {
        const f = setup();
        f.files.set('First/Markers', 'unrelated');
        expect(() => captureDestination(f.plugin, 'one')).toThrow();
        f.book.markerFolder = 'Research';
        f.plugin.settings.books[1].sourceFolder = 'First/Research';
        expect(() => captureDestination(f.plugin, 'one')).toThrow();
        f.plugin.settings.books[1].sourceFolder = 'Second';
        f.folders.delete('First/Research');
        expect(() => captureDestination(f.plugin, 'one')).toThrow();
    });

    it('rejects a missing Designer destination asynchronously', async () => {
        const f = setup();
        f.book.markerFolder = 'Missing';
        await expect(f.store.create('one', 'Marker', 'Key')).rejects.toThrow();
        expect([...f.files.keys()]).toEqual([sourcePath]);
    });

    it.each([null, '', ' ', 5])('does not send an invalid capture folder %j to the book root', async markerFolder => {
        const f = setup();
        const record = { ...marker, markerFolder } as ManuscriptMarker;
        f.files.set(sourcePath, JSON.stringify(record));
        await expect(f.store.adopt(record)).rejects.toThrow('Invalid marker data');
        expect([...f.files.keys()]).toEqual([sourcePath]);
    });

    it('leaves no empty folder when a conflicting identity prevents adoption', async () => {
        const f = setup();
        const record = { ...marker, markerFolder: 'Markers' };
        f.files.set(sourcePath, JSON.stringify(record));
        f.files.set('First/Other.md', '---\nClass: Marker\nID: scn_0123abcd\n---\n');
        await expect(f.store.adopt(record)).rejects.toThrow();
        expect(f.folders.has('First/Markers')).toBe(false);
        expect(f.files.has(continuityFile)).toBe(false);
    });

    it.each(['', 'Markers'])('uses the new book destination %j for a setup moved before adoption', async destination => {
        const f = setup();
        f.plugin.settings.books[1].markerFolder = destination;
        const captured = { ...marker, markerFolder: 'Research' };
        const path = 'Second/1 New setup.md';
        f.files.set(path, '---\nClass: Scene\nID: scn_34343434\n---\n');
        const note = { file: f.handle(path), id: 'scn_34343434', kind: 'Scene', book: 'two' } as Note;
        const entry = indexDesigner([], [captured], emptyContinuity()).threads[0];
        Object.assign(f.plugin, { designerStore: f.store, sketchPlacements: new Map() });
        Object.assign(f.plugin.markerStore, {
            update: async (m: ManuscriptMarker, change: Partial<ManuscriptMarker>) => {
                f.files.set(sourcePath, JSON.stringify({ ...m, ...change }));
            },
        });
        await repairSetup(f.plugin, entry, note);
        const moved = JSON.parse(f.files.get(sourcePath)!);
        expect(moved.markerFolder).toBe(destination || undefined);
        await f.store.adopt(moved);
        expect(f.files.has(['Second', destination, 'Remember the key.md'].filter(Boolean).join('/'))).toBe(true);
    });

    it('rejects a redirected pending note in the same folder', async () => {
        const f = setup();
        f.stop('create');
        await expect(f.store.adopt(marker)).rejects.toThrow();
        const data = (await f.store.load()).data;
        data.adoptions[0].path = 'First/Different title.md';
        f.files.set(continuityFile, JSON.stringify(data));
        f.stop('');
        await expect(f.reopen().adopt(marker)).rejects.toThrow();
        expect(f.files.has('First/Different title.md')).toBe(false);
    });
});

describe('Book Designer migration', () => {
    it('reads the index without triggering a write', async () => {
        const { files, store } = fixture();
        await store.load();
        expect([...files]).toEqual([[sourcePath,source]]);
    });
    it('creates no designer data without legacy markers or when unloading', async () => {
        const f = fixture();
        await f.store.migrateMarkers([]);
        await f.store.migrateMarkers([marker], () => true);
        expect([...f.files]).toEqual([[sourcePath, source]]);
    });
    it('migrates a mixed vault once and retains later edits and original annotations', async () => {
        const f = fixture();
        const second = { ...marker, id: 'mrk_'+'ab'.repeat(16) };
        const extra = sourcePath.replace(marker.id,second.id);
        f.files.set(extra,JSON.stringify(second));
        f.files.set('First/Remember the key.md','unrelated');
        expect(await f.store.migrateMarkers([second, marker])).toEqual([]);
        const rows = (await f.store.load()).data.adoptions;
        expect(rows).toHaveLength(2);
        expect(rows[0].marker.linkedSceneId).toBe(marker.linkedSceneId);
        expect(rows[0].marker.anchor).toEqual(marker.anchor);
        expect(rows[0].id).not.toBe(rows[1].id);
        expect(rows[0].path).not.toBe(rows[1].path);
        expect(f.files.get('First/Remember the key.md')).toBe('unrelated');
        expect(f.files.get(sourcePath)).toBe(source);
        f.files.set(rows[0].path, rows[0].markdown.replace('Class: Marker', 'Class: Scene')+'A new draft');
        f.files.delete(rows[1].path);
        const after = [...f.files];
        expect(await f.reopen().migrateMarkers([marker,second])).toEqual([]);
        expect([...f.files]).toEqual(after);
    });
    it('independent clients produce identical files even with opposite discovery orders', async () => {
        const a = fixture(), b = fixture();
        const other = { ...marker, id:'mrk_33445566' };
        for (const f of [a,b]) f.files.set(sourcePath.replace(marker.id,other.id),JSON.stringify(other));
        await a.store.migrateMarkers([marker,other]);
        await b.store.migrateMarkers([other,marker]);
        expect([...b.files]).toEqual([...a.files]);
        expect((await a.store.load()).data.adoptions).toHaveLength(2);
    });
    it('accepts an exact note synced before its receipt but never silently adopts edits', async () => {
        const a = fixture(), b = fixture(), c = fixture();
        await a.store.adopt(marker);
        const { path, markdown } = (await a.store.load()).data.adoptions[0];
        b.files.set(path,markdown);
        expect(await b.store.migrateMarkers([marker])).toEqual([]);
        expect(b.files).toEqual(a.files);
        c.files.set(path,markdown + 'My draft');
        const before = [...c.files];
        expect(await c.store.migrateMarkers([marker])).toEqual([marker.id]);
        expect([...c.files]).toEqual(before);
    });
    it('leaves a changed source alone while migrating other markers and retries after repair', async () => {
        const f = fixture();
        const late = {...marker,id:'mrk_789abcde',note:'Other detail'};
        const path = sourcePath.replace(marker.id,late.id);
        f.files.set(path,'broken');
        expect(await f.store.migrateMarkers([late,marker])).toEqual([late.id]);
        expect(f.files.get(path)).toBe('broken');
        expect((await f.store.load()).data.adoptions).toHaveLength(1);
        f.files.set(path,JSON.stringify(late));
        expect(await f.reopen().migrateMarkers([late,marker])).toEqual([]);
        expect((await f.store.load()).data.adoptions).toHaveLength(2);
    });
    it.each(['create','complete'])('automatically resumes a stopped migration at %s', async stage => {
        const f = fixture();
        f.stop(stage);
        expect(await f.store.migrateMarkers([marker])).toEqual([marker.id]);
        f.stop('');
        expect(await f.reopen().migrateMarkers([marker])).toEqual([]);
        expect((await f.store.load()).data.adoptions[0].complete).toBe(true);
        expect(f.files.size).toBe(3);
        expect(f.files.get(sourcePath)).toBe(source);
    });
    it.each(['create','complete'])('resumes once after failure at %s and keeps original JSON', async stage => {
        const f = fixture();
        f.stop(stage);
        await expect(f.store.adopt(marker)).rejects.toThrow();
        const pending = (await f.store.load()).data.adoptions[0];
        expect(pending.complete).toBe(false);
        f.stop('');
        const again = f.reopen();
        const result = await Promise.all([again.adopt(marker), again.adopt(marker)]);
        expect(result).toEqual([pending.id,pending.id]);
        expect(f.files.get(sourcePath)).toEqual(source);
        expect(f.files.size).toBe(3);
        expect(noteFields(f.files.get(pending.path)!)).toMatchObject({ ID: pending.id, Class: 'Marker', Synopsis: marker.note });
        expect((await again.load()).data.adoptions).toEqual([{...pending,complete:true}]);
    });
    it.each(['marker','note'])('blocks recovery if the %s changed', async changed => {
        const f = fixture();
        f.stop('complete');
        await expect(f.store.adopt(marker)).rejects.toThrow();
        const pending = (await f.store.load()).data.adoptions[0];
        f.stop('');
        if (changed === 'marker') f.files.set(sourcePath, JSON.stringify({...marker,note:'Another version'}));
        else f.files.set(pending.path, pending.markdown+'An external edit');
        const before = [...f.files];
        await expect(f.reopen().adopt(marker)).rejects.toThrow();
        expect([...f.files]).toEqual(before);
    });
    it('refuses stale tracking writes without touching unrelated links', async () => {
        const f = fixture();
        const old = threadFor(emptyContinuity(),marker.sourceSceneId);
        await f.store.change(old,{...old,tracking:'open'});
        await expect(f.store.change(old,{...old,tracking:'resolved'})).rejects.toThrow();
        expect((await f.store.load()).data.threads[0].tracking).toBe('open');
    });
    it('rejects invalid continuity instead of replacing it', async () => {
        const f = fixture();
        f.files.set(continuityFile,'{}');
        await expect(f.store.adopt(marker)).rejects.toThrow();
        expect(f.files.size).toBe(2);
        expect(f.files.get(continuityFile)).toBe('{}');
    });
    it('does not overwrite an unrelated note with the same title', async () => {
        const f = fixture();
        f.files.set('First/Remember the key.md','Unrelated');
        await f.store.adopt(marker);
        expect(f.files.get('First/Remember the key.md')).toBe('Unrelated');
        expect(f.files.get('First/Remember the key 2.md')).toContain('Class: Marker');
    });
    it('keeps forty captures in one inbox, preserving unrelated text', async () => {
        const f = fixture();
        f.files.set(ideasFile,'# My thoughts\r\n');
        const ids = await Promise.all(Array.from({length:40}, (_,i)=>f.store.capture('Idea '+i)));
        const raw = f.files.get(ideasFile)!;
        expect(f.files.size).toBe(2);
        expect(inbox(raw).map(i => i.id)).toEqual(ids);
        expect(removeIdea(raw,inbox(raw)[0])).toMatch(/^# My thoughts\r\n- Idea 1 /);
        expect(() => addIdea(raw,'Duplicate',inbox(raw)[0].id)).toThrow();
    });
});
describe('offline marker copies', () => {
    const recovery = 'Radial Timeline/Book Designer/Recovered copies/Remember the key (recovered)';
    const renamed = 'First/The hidden key.md';
    async function conflict() {
        const a = fixture(), b = fixture();
        await Promise.all([a.store.migrateMarkers([marker]), b.store.migrateMarkers([marker])]);
        const { id, path, markdown } = (await b.store.load()).data.adoptions[0];
        const draft = markdown.replace('Marker', 'Sketch') + 'Una hides the key.';
        b.files.delete(path);
        b.files.set(renamed, draft);
        b.files.set(path, a.files.get(path)!);
        const notes = [path, renamed].map((p,i): Note => ({ file: b.handle(p), book: 'one', id,
            kind: i ? 'Sketch' : 'Marker', act: null, synopsis: marker.note, plots: [] }));
        return { ...b, notes, path, id, draft, markdown };
    }
    it('keeps one thread and an ambiguous ID until the writer chooses, then survives reopening', async () => {
        const f = await conflict();
        const data = (await f.store.load()).data;
        const setup = { ...f.notes[0], id: marker.sourceSceneId, kind: 'Scene' as const };
        const echo = { ...setup, id: marker.linkedSceneId, book: 'two' };
        const saga = indexDesigner([...f.notes,setup,echo], [marker], data);
        expect(saga.ids.get(f.id)).toBeNull();
        expect(saga.threads).toHaveLength(1);
        expect(saga.threads[0]).toMatchObject({ key:f.id, copies:f.notes, source:setup, targets:[echo] });
        expect(saga.threads[0].note).toBeUndefined();
        f.files.set(recovery+'.md','prior recovery');
        const before = [...f.files];
        const review = await f.store.previewCopies(f.id, f.notes);
        expect([...f.files]).toEqual(before);
        await f.store.keepCopy(review, review.copies[1]);
        expect(f.files.get(renamed)).toBe(f.draft);
        expect(f.files.get(recovery+'.md')).toBe('prior recovery');
        expect(f.files.get(recovery+' 2.md')).toBe(f.markdown);
        expect(f.files.get(sourcePath)).toBe(source);
        const again = f.reopen();
        expect(await again.migrateMarkers([marker])).toEqual([]);
        expect(f.files.has(f.path)).toBe(false);
        expect((await again.load()).data).toEqual(data);
        const after = indexDesigner([f.notes[1],setup,echo], [marker], data);
        expect(after.threads).toHaveLength(1);
        expect(after.threads[0]).toMatchObject({ note:f.notes[1], source:setup, targets:[echo] });
    });
    it('allows either draft to survive when both changed and retries a failed move', async () => {
        const f = await conflict();
        f.files.set(f.path, f.markdown + 'Different ending');
        const review = await f.store.previewCopies(f.id, f.notes);
        f.stop('move');
        await expect(f.store.keepCopy(review,review.copies[0])).rejects.toThrow();
        expect(f.files.get(renamed)).toBe(f.draft);
        f.stop('');
        await f.store.keepCopy(review,review.copies[0]);
        expect(f.files.get(f.path)).toContain('Different ending');
        expect(f.files.get(recovery.replace('Remember the key','The hidden key')+'.md')).toBe(f.draft);
    });
    it.each(['kept','other','arrival','removed','receipt'])('stops if sync changes %s during review', async change => {
        const f = await conflict();
        const review = await f.store.previewCopies(f.id, f.notes);
        if (change === 'removed') f.files.delete(renamed);
        if (change === 'kept') f.files.set(renamed, f.draft+'!');
        if (change === 'other') f.files.set(f.path, f.markdown+'!');
        if (change === 'arrival') f.files.set('First/Third.md', f.markdown);
        if (change === 'receipt') f.files.delete(continuityFile);
        const before = [...f.files];
        await expect(f.store.keepCopy(review,review.copies[1])).rejects.toThrow();
        expect([...f.files]).toEqual(before);
    });
    it('does not offer migration repair for unrelated duplicates', async () => {
        const f = await conflict();
        f.files.delete(continuityFile);
        const saga = indexDesigner(f.notes, [], emptyContinuity());
        expect(saga.ids.get(f.id)).toBeNull();
        expect(saga.threads.some(e => e.copies)).toBe(false);
        await expect(f.store.previewCopies(f.id,f.notes)).rejects.toThrow();
    });
});
describe('reversible note identity', () => {
    const id = 'scn_0123abcd';
    for (const from of noteClasses) for (const to of noteClasses) if (from !== to) {
        it(from + ' to ' + to + ' preserves every other byte', () => {
            const raw = '---\r\nID: '+id+'\r\nClass: '+from+' # keep\r\nAct: 2\r\nCustom: [one, two]\r\n---\r\n'+'draft '.repeat(1200);
            const result = reviseNote(raw,'Class',from,id,id,{kind:to});
            expect(result).toEqual(raw.replace('Class: '+from,'Class: '+to));
            const row = buildTableRow('A.md','A',noteFields(result),{} as RadialTimelinePlugin['settings']);
            expect(row.kind).toBe(to === 'Marker' ? 'otherClass' : to.toLowerCase());
        });
    }
    it('preserves mapped keys and refuses stale or structured act properties', () => {
        const raw = '---\nScene ID: '+id+'\nType: Sketch\nPart: 2 # retained\n---\nDraft';
        const act = { key: 'Part', value: 3, before: 2 };
        expect(reviseNote(raw,'Type','Sketch',id,id,{act})).toBe(raw.replace('Part: 2','Part: 3'));
        expect(() => reviseNote(raw.replace('Part: 2','Part: 1'),'Type','Sketch',id,id,{act})).toThrow();
        expect(() => reviseNote(raw.replace('Part: 2','Part: [1, 2]'),'Type','Sketch',id,id,{act})).toThrow();
        expect(() => reviseNote(raw.replace('Type:', 'ID: '+id+'\nType:'),'Type','Sketch',id,id,{act})).toThrow();
    });
    it('shows one recoverable marker when a write is interrupted or its note disappears', () => {
        const data = emptyContinuity();
        data.adoptions.push({ marker,id,path:'First/key.md',markdown:'',complete:false });
        const draft: Note = {id, book:'one', file:file('First/key.md'), kind:'Marker', plots:[], synopsis:marker.note, act:null};
        const pending = indexDesigner([draft], [marker], data);
        expect(pending.threads).toHaveLength(1);
        expect(pending.threads[0].legacy).toBe(true);
        data.adoptions[0].complete = true;
        const missing = indexDesigner([], [marker], data);
        expect(missing.threads[0].marker?.anchor).toEqual(marker.anchor);
        expect(missing.threads[0].missing).toEqual([marker.sourceSceneId,marker.linkedSceneId]);
        expect(missing.adoptions.get(marker.id)?.complete).toBe(true);
    });
    it('refuses ambiguous IDs and stale class edits', () => {
        const raw = '---\nID: '+id+'\nClass: Sketch\n---\n';
        expect(() => reviseNote(raw,'Class','Marker',id,id,{kind:'Scene'})).toThrow();
        expect(() => reviseNote(raw,'Class','Sketch',undefined,id,{kind:'Scene'})).toThrow();
        expect(() => readContinuity(JSON.stringify({...emptyContinuity(),threads:[{},{}]}))).toThrow();
        // A hand-edited adoption without a marker gets the translated message, not a raw TypeError.
        const adoption = { ...emptyContinuity(), adoptions:[{ id, path:'First/key.md', markdown:'', complete:true }] };
        expect(() => readContinuity(JSON.stringify(adoption))).toThrow(t('designer.invalid'));
    });
    it('coalesces migration, preserves callback state and never guesses a duplicate', () => {
        const data = emptyContinuity();
        data.adoptions.push({ marker,id,path:'First/key.md',markdown:'',complete:true });
        const note = (key: string, book = 'one'): Note => ({id:key,book,file:file(book+'/'+key+'.md'),kind:'Scene',plots:['Mystery'],synopsis:'',act:1});
        const notes = [note(id),note(marker.sourceSceneId),note(marker.linkedSceneId!),note('scn_34567890','three')];
        const row = {...threadFor(data,id),tracking:'open' as const,review:'three'};
        data.threads.push(row);
        const before = indexDesigner(notes,[marker],data);
        expect(before.threads.filter(e=>e.marker)).toHaveLength(1);
        expect(before.review(before.rows.get(id)!,'three')).toBe(true);
        data.threads[0] = toggleConnection(row,notes[3].id!,false);
        const after = indexDesigner(notes,[marker],data);
        const entry = after.rows.get(id)!;
        expect(entry.thread.tracking).toBe('open');
        expect(after.review(entry,'three')).toBe(false);
        expect(entry.targets).toEqual([notes[2],notes[3]]);
        expect(after.rows.get('plot:Mystery')!.targets).toHaveLength(4);
        expect(indexDesigner([...notes,note(marker.sourceSceneId)],[marker],data).rows.get(id)?.source).toBeUndefined();
    });
});

describe('Saga marker roles', () => {
    const id = 'scn_34567890';
    const note = (id: string, book: string, kind: Note['kind'] = 'Scene'): Note =>
        ({ id, book, file: file(book+'/'+id+'.md'), kind, plots: [], synopsis: '', act: 1 });
    const setup = note(marker.sourceSceneId, 'one');
    const echo = note(marker.linkedSceneId!, 'two');
    const sketch = note(id, 'three', 'Sketch');
    const scene = note(id, 'three');
    function saga() {
        const data = emptyContinuity();
        data.adoptions.push({ marker, id, path: 'First/key.md', markdown: '', complete: true });
        data.threads.push({ ...threadFor(data,id), tracking: 'open', review: 'three' });
        function show(notes: Note[]) {
            const index = indexDesigner(notes,[marker],readContinuity(JSON.stringify(data)));
            const entry = index.rows.get(id)!;
            const trail = index.trail(entry);
            return { index, entry, trail, roles: trail.appearances.map(a => a.role), review: index.review(entry,'three') };
        }
        return { data, show };
    }
    it('paints only saga roles in manuscript order and keeps the original center preview', () => {
        const { data, show } = saga();
        const end = note('scn_98989898', 'five');
        const later = note('scn_98989897', 'five');
        const other = note('scn_90909090', 'four');
        const all = [setup, echo, sketch, other, end, later];
        Object.assign(data.threads[0], { tracking: 'resolved', links: [end.id, later.id], payoff: end.id });
        const { entry, trail } = show(all);
        const colors = focusColors(all, threadFocus(entry, trail.appearances, new Map()));
        expect(colors).toEqual(['var(--ert-wheel-setup)', 'var(--ert-wheel-echo)', 'var(--text-normal)',
            'var(--ert-wheel-muted)', 'var(--ert-wheel-payoff)', 'var(--ert-wheel-echo)']);
        const plots = all.map(n => n.plots[0]);
        const wheel = bookWheel(plots, new Map(), colors);
        expect(wheel.manuscript).toContain('var(--ert-wheel-payoff) 240deg 300deg');
        expect(wheel.summary).toBe(bookWheel(plots, new Map()).summary);
    });

    it('leaves duplicate setup IDs dim and never promotes an open echo to payoff', () => {
        const duplicate = note(marker.sourceSceneId, 'two');
        const all = [setup, duplicate, echo, scene];
        const { entry, trail } = saga().show(all);
        const focus = threadFocus(entry, trail.appearances, new Map());
        expect(focusColors(all, focus)).toEqual(['var(--ert-wheel-muted)', 'var(--ert-wheel-muted)',
            'var(--ert-wheel-echo)', 'var(--ert-wheel-echo)']);
    });

    it('matches secondary subplot appearances and manual links while respecting exclusions', () => {
        const data = emptyContinuity();
        const secondary = { ...setup, plots: ['First', 'Shield'] };
        const removed = { ...echo, plots: ['Shield'] };
        data.threads.push({ ...threadFor(data, 'plot:Shield'), excluded: [marker.linkedSceneId!], links: [id] });
        const all = [secondary, removed, sketch];
        const entry = indexDesigner(all, [], data).rows.get('plot:Shield')!;
        const focus = threadFocus(entry, [], new Map([['Shield', { kind: 'own', color: '#ffaa00' }]]));
        expect(focusColors(all, focus)).toEqual(['#ffaa00', 'var(--ert-wheel-muted)', '#ffaa00']);
    });

    it('deduplicates character aliases within entries and keeps namesakes in separate notes distinct', () => {
        const a = { ...setup, characters: ['[[Cast/Una|Queen]]', 'Una'] };
        const b = { ...sketch, characters: ['[[Cast/Una]]'] };
        const c = { ...echo, characters: ['[[Other/Una|Queen]]'] };
        const people = designerCharacters([a, b, c, { ...a, kind: 'Marker' }], path =>
            (path === 'Una' ? 'Cast/Una' : path) + '.md', { books: [] });
        expect(people.get('character:Cast/Una.md')?.notes).toEqual(new Set([a, b]));
        expect(people.get('character:Other/Una.md')?.notes).toEqual(new Set([c]));
    });

    it('follows each book’s narration, overrides, shared POV and aliases', () => {
        const a = { ...setup, characters: ['Una', 'Arthur'] };
        const b = { ...echo, characters: ['Arthur', 'Una'] };
        const c = { ...scene, characters: ['Arthur', '[[Una|Queen]]', 'Una'], narration: 'two' };
        const d = { ...sketch, characters: ['Una'], narration: 'objective' };
        const people = designerCharacters([a, b, c, d], path => path + '.md', { books: [
            { id: 'one', title: 'One', sourceFolder: 'First', narrationMode: 'third' },
            { id: 'two', title: 'Two', sourceFolder: 'Second', narrationMode: 'omni' }
        ] });
        const una = people.get('character:Una.md')!;
        const arthur = people.get('character:Arthur.md')!;
        expect(una.notes.size).toBe(4);
        expect(una.pov).toEqual(new Set([a, c]));
        expect(arthur.pov).toEqual(new Set([c]));
        expect(focusColors([a, b, c, d], characterFocus(una))).toEqual([
            'var(--color-purple)', 'var(--ert-wheel-cast)', 'var(--color-purple)', 'var(--ert-wheel-cast)'
        ]);
    });

    it('counts a shared entry once, even with a third person, and keeps all positions', () => {
        const all = [{ ...setup, characters: ['Una'] }, { ...echo, characters: ['Arthur'] },
            { ...scene, characters: ['Merlin', 'Arthur', 'Una'] }, { ...sketch, characters: ['Merlin'] }];
        const people = designerCharacters(all, () => undefined, { books: [] });
        const focus = characterFocus(people.get('character:Una')!, people.get('character:Arthur')!);
        expect([...focus.hits.values()].sort()).toEqual(['first', 'second', 'together']);
        const colors = focusColors(all, focus);
        expect(colors).toEqual(['var(--color-purple)', 'var(--color-blue)', 'var(--color-yellow)', 'var(--ert-wheel-muted)']);
        const wheel = bookWheel(all.map(() => 'Shield'), new Map(), colors);
        expect(wheel.manuscript).toContain('var(--color-yellow) 180deg 270deg');
        expect(wheel.summary).toBe('conic-gradient(var(--text-muted) 0deg 360deg)');
    });

    it('derives a marker’s cast from scene links without merging separate scenes or counting plans', () => {
        const a = { ...setup, characters: ['Una'] };
        const b = { ...echo, characters: ['Arthur'] };
        const c = { ...sketch, characters: ['Merlin'] };
        const all = [a, b, c];
        const { show, data } = saga();
        const before = JSON.stringify(data);
        const people = designerCharacters(all, () => undefined, { books: [] });
        const related = relatedCharacters(show(all).trail.appearances, people.values());
        expect(related.map(person => person.name)).toEqual(['Una', 'Arthur']);
        expect([...characterFocus(related[0], related[1]).hits.values()]).not.toContain('together');
        expect(relatedCharacters(show([b, c]).trail.appearances, people.values())).toEqual([related[1]]);
        expect(JSON.stringify(data)).toBe(before);
    });

    it('preserves the setup and clears only the matching review when developing the same file', () => {
        const { data, show } = saga();
        const before = JSON.stringify(data);
        const working = note(id,'three','Marker');
        expect(show([setup,echo,working]).review).toBe(true);
        const planned = show([setup,echo,sketch]);
        expect(planned.roles).toEqual(['setup','echo','planned']);
        expect(planned.entry.source).toBe(setup);
        expect(planned.entry.marker?.anchor).toEqual(marker.anchor);
        expect(planned.review).toBe(false);
        expect(planned.entry.thread.tracking).toBe('open');
        expect(show([setup,echo,scene]).review).toBe(false);
        expect(show([setup,echo,note(id,'four','Sketch')]).review).toBe(true);
        expect(show([setup,echo,working]).review).toBe(true);
        expect(JSON.stringify(data)).toBe(before);
    });
    it('keeps distinct roles in one book and chooses by manuscript order even when links were added backwards', () => {
        const { data, show } = saga();
        const next = note('scn_45678901','three');
        const last = note('scn_56789012','three');
        const notes = [setup,echo,scene,next,last];
        data.threads[0].links = [last.id!,next.id!];
        const open = show(notes);
        expect(open.roles).toEqual(['setup','echo','echo','echo','echo']);
        data.threads[0] = open.index.track(open.entry,'resolved');
        expect(data.threads[0].payoff).toBe(last.id);
        expect(show([setup,echo,scene,last,next]).roles).toEqual(['setup','echo','echo','payoff','echo']);
        data.threads[0].payoff = scene.id;
        const override = show(notes);
        expect(override.roles).toEqual(['setup','echo','payoff','echo','echo']);
        data.threads[0] = override.index.track(override.entry,'open');
        expect(show(notes).roles).toEqual(open.roles);
        expect(data.threads[0].payoff).toBeUndefined();
    });
    it('never resolves on the setup or a sketch and respects a resolution without a scene', () => {
        const { data, show } = saga();
        const open = show([setup,sketch]);
        data.threads[0] = open.index.track(open.entry,'resolved');
        expect(data.threads[0].payoff).toBeNull();
        expect(show([setup,sketch]).roles).toEqual(['setup','planned']);
        expect(show([setup,scene]).roles).toEqual(['setup','echo']);
    });
    it('does not silently substitute another scene for an unavailable or removed payoff', () => {
        const { data, show } = saga();
        data.threads[0].tracking = 'resolved';
        data.threads[0].payoff = echo.id;
        expect(show([setup,scene]).trail.payoff).toBeUndefined();
        expect(show([setup,echo,{...echo},scene]).trail.payoff).toBeUndefined();
        expect(show([setup,note(echo.id!,'two','Sketch'),scene]).roles).toEqual(['setup','planned','echo']);
        data.threads[0] = toggleConnection(data.threads[0],echo.id!,true);
        expect(show([setup,echo,scene]).roles).toEqual(['setup','echo']);
        expect(data.threads[0].payoff).toBeNull();
    });
    it('reads older resolutions without rewriting them and rejects malformed payoff IDs', () => {
        const { data, show } = saga();
        data.threads[0].tracking = 'resolved';
        expect(show([setup,echo,sketch]).roles).toEqual(['setup','payoff','planned']);
        expect(data.threads[0]).not.toHaveProperty('payoff');
        data.threads[0].payoff = 'draft.md';
        expect(() => show([setup,scene])).toThrow();
    });
    it('never invents a passage for a standalone marker', () => {
        const { data, show } = saga();
        data.adoptions = [];
        expect(show([sketch]).roles).toEqual(['planned']);
        expect(show([scene]).roles).toEqual(['scene']);
    });
});

describe('Book Designer filters', () => {
    it('counts each idea and thread once and keeps untracked items separate from open questions', () => {
        const data = emptyContinuity();
        const notes = ['scn_11111111','scn_22222222','scn_33333333'].map((id): Note =>
            ({ id, book:'one', kind:'Marker', file:file(id+'.md'), act:null, synopsis:'', plots:['Mystery'] }));
        data.threads.push({ ...threadFor(data,notes[0].id!), tracking:'open' },
            { ...threadFor(data,notes[1].id!), tracking:'resolved' });
        const { threads } = indexDesigner(notes,[],data);
        const ideas = inbox(addIdea(addIdea('', 'First', 'first'), 'Second', 'second'));
        const groups = designerGroups(threads,ideas);
        expect(groups.map(g => [g.key,g.count])).toEqual([
            ['all',6], ['ideas',2], ['untracked',2], ['open',1], ['resolved',1],
        ]);
        expect(groups[0].ideas.map(i => i.text)).toEqual(['Second','First']);
        expect(groups[2].threads.map(e => e.key)).toEqual([notes[2].id,'plot:Mystery']);
        expect(ideas[0].text).toBe('First');
    });
});
