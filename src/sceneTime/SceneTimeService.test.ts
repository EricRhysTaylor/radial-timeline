import { describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { zoneKey } from './journeyClock';
import { cueMarkerLabel, cueState } from './model';
import { SceneTimeService, parseTimeStore } from './SceneTimeService';

function fixture(initial?: string) {
    const files = new Map<string, string>();
    if (initial !== undefined) files.set('Radial Timeline/Scene Time/decisions.json', initial);
    let source = 'Two hours later, she arrives.\nShe sleeps for six hours.';
    const adapter = { exists: vi.fn(async (path: string) => files.has(path)),
        read: vi.fn(async (path: string) => files.get(path)!),
        mkdir: vi.fn(async (path: string) => { files.set(path, ''); }),
        write: vi.fn(async (path: string, content: string) => { files.set(path, content); }),
        process: vi.fn(async (path: string, transform: (raw: string) => string) => {
            const next = transform(files.get(path)!);
            files.set(path, next);
            return next;
        }) };
    const plugin = { settings: {}, app: { vault: { adapter, cachedRead: vi.fn(async () => source) },
        metadataCache: { getFileCache: () => ({ frontmatter: { Class: 'Scene' } }) },
        workspace: { iterateAllLeaves: () => {} } } } as unknown as RadialTimelinePlugin;
    const file = Object.assign(Object.create(TFile.prototype), { path: 'Scenes/Test.md' }) as TFile;
    return { service: new SceneTimeService(plugin), plugin, file, adapter, files, source: () => source, setSource: (value: string) => { source = value; } };
}

const testScene = 'Scenes/Test.md';

describe('scene time decision persistence', () => {
    it('protects the scene, existing marks and edits by another device when changing place', async () => {
        const f = fixture();
        f.plugin.settings.books = [{ id: 'test', sourceFolder: 'Scenes', homeTimeZone: 'America/Chicago' }] as typeof f.plugin.settings.books;
        f.plugin.app.metadataCache.getFileCache = () => ({ frontmatter: { Class: 'Scene', When: '2026-01-13T21:00:00' } });
        const source = 'Two hours later, she arrives.\nThe plane lands. %%Private text%%';
        f.setSource(source);
        const cue = f.service.snapshot(f.file, source)!.cues[0];
        await f.service.decide(f.file, cue.key, { action: 'add', minutes: 120 });
        const path = 'Radial Timeline/Scene Time/decisions.json';
        const original = f.files.get(path);
        const other = new SceneTimeService(f.plugin);
        await other.initialize();
        const place = { quote: 'The plane lands.', zone: 'Europe/London', name: 'London' };
        await f.service.setPlace(f.file, source, null, place);
        expect(f.source()).toBe(source);
        const backup = 'Radial Timeline/Scene Time/decisions.schema-3.backup.json';
        expect(f.files.get(backup)).toBe(original);
        const raw = f.files.get(path)!;
        expect(raw).not.toContain('Private text');
        expect(parseTimeStore(raw).schemaVersion).toBe(5);
        expect(f.adapter.write.mock.calls.every(([file]) => file === path || file === backup)).toBe(true);
        await expect(other.setPlace(f.file, source, null, { ...place, zone: 'Asia/Tokyo' })).rejects.toThrow();
        expect(f.files.get(path)).toBe(raw);
        const result = other.snapshot(f.file, source)!;
        const stop = result.journey!.changes[0];
        expect(result.clock.endLabel).toBe('Wed 5a');
        expect(result.elapsed).toBe(120);
        f.plugin.settings.books[0].homeTimeZone = 'America/New_York';
        expect(other.snapshot(f.file, source)?.clock.endLabel).toBe('Wed 4a');
        f.setSource('Changed.');
        await expect(other.setPlace(f.file, source, stop, null)).rejects.toThrow();
        await other.setPlace(f.file, f.source(), stop, null);
        expect(parseTimeStore(f.files.get(path)!).schemaVersion).toBe(3);
        expect(other.snapshot(f.file, source)?.cues[0].decision).toEqual({ action: 'add', minutes: 120 });
    });

    it('refreshes a changed, moved or removed place on a second device and accepts a fresh retry', async () => {
        const f = fixture();
        f.plugin.settings.books = [{ id: 'test', sourceFolder: 'Scenes', homeTimeZone: 'America/Chicago' }] as typeof f.plugin.settings.books;
        f.plugin.app.metadataCache.getFileCache = () => ({ frontmatter: { Class: 'Scene', When: '2026-01-13T21:00:00' } });
        const path = 'Radial Timeline/Scene Time/decisions.json';
        const source = 'Landing.\nTaxi.';
        f.setSource(source);
        const london = { quote: 'Landing.', zone: 'Europe/London', name: 'London' };
        const tokyo = { ...london, zone: 'Asia/Tokyo', name: 'Tokyo' };
        await f.service.setPlace(f.file, source, null, london);
        const phone = new SceneTimeService(f.plugin);
        await phone.initialize();
        const refresh = vi.spyOn(phone, 'scheduleRefresh');
        const stop = (service: SceneTimeService) => service.snapshot(f.file, source)?.journey?.changes[0];
        const saved = stop(phone)!;
        await f.service.setPlace(f.file, source, stop(f.service)!, tokyo);
        const disk = f.files.get(path);
        await expect(phone.setPlace(f.file, source, saved, null)).rejects.toThrow('updated or removed');
        expect(f.files.get(path)).toBe(disk);
        expect(refresh).toHaveBeenCalledWith(f.file.path);
        expect(stop(phone)?.name).toBe('Tokyo');
        await phone.setPlace(f.file, source, stop(phone)!, { ...london, quote: 'Taxi.' });
        await expect(f.service.setPlace(f.file, source, stop(f.service)!, null)).rejects.toThrow('updated or removed');
        expect(stop(f.service)?.quote).toBe('Taxi.');
        await f.service.setPlace(f.file, source, stop(f.service)!, null);
        await expect(phone.setPlace(f.file, source, stop(phone)!, tokyo)).rejects.toThrow('updated or removed');
        expect(stop(phone)).toBeUndefined();
        await phone.setPlace(f.file, source, null, london);
        expect(stop(phone)?.name).toBe('London');
        expect(f.source()).toBe(source);
    });

    it.each([3, 4])('removes only the selected missing scene marker and unlocks schema %i', async version => {
        const path = 'Radial Timeline/Scene Time/decisions.json';
        const key = zoneKey('The plane lands.');
        const mark = { action: 'zone', minutes: 0, name: 'London', zone: 'Europe/London' };
        const choice = { action: version === 4 ? 'clock' : 'add', minutes: 120 };
        const f = fixture(JSON.stringify({ schemaVersion: 5, scenes: {
            'Scenes/Test.md': { [key]: mark, existing: choice },
            'Demo/Old.md': { [key]: mark },
        } }));
        let present = true;
        f.plugin.app.vault.getAbstractFileByPath = p => p === f.file.path && present ? f.file : null;
        await f.service.initialize();
        expect(f.service.savedPlaces().map(item => item.missing)).toEqual([true, false]);
        present = false;
        expect(f.service.hasSavedPlaces).toBe(true);
        const selected = f.service.savedPlaces().find(row => row.path === f.file.path)!;
        expect(selected.missing).toBe(true);
        present = true;
        await expect(f.service.removeSavedPlace(selected)).rejects.toThrow('updated or removed');
        expect(f.adapter.process).not.toHaveBeenCalled();
        present = false;
        f.adapter.process.mockImplementationOnce(async (name, transform) => {
            present = true; // The note returned from sync after the author confirmed.
            return transform(f.files.get(name)!);
        });
        await expect(f.service.removeSavedPlace(selected)).rejects.toThrow('updated or removed');
        expect(f.service.savedPlaces()).toHaveLength(2);
        present = false;
        await f.service.removeSavedPlace(selected);
        expect(f.service.savedPlaces()).toMatchObject([{ path: 'Demo/Old.md' }]);
        expect(parseTimeStore(f.files.get(path)!).schemaVersion).toBe(5);
        await f.service.removeSavedPlace(f.service.savedPlaces()[0]);
        const final = parseTimeStore(f.files.get(path)!);
        expect(f.service.hasSavedPlaces).toBe(false);
        expect(final.schemaVersion).toBe(version);
        expect(final.scenes[f.file.path]).toEqual({ existing: choice });
        expect(f.files.get(path)).not.toContain('The plane lands.');
    });

    it('does not remove a missing-scene marker changed through sync while the list was open', async () => {
        const path = 'Radial Timeline/Scene Time/decisions.json';
        const original = JSON.stringify({ schemaVersion: 5, scenes: { 'Demo/Old.md': {
            [zoneKey('Landing.')]: { action: 'zone', minutes: 0, name: 'London', zone: 'Europe/London' },
        } } });
        const f = fixture(original);
        f.plugin.app.vault.getAbstractFileByPath = () => null;
        await f.service.initialize();
        const stale = f.service.savedPlaces()[0];
        const newVersion = original.replaceAll('London', 'Paris');
        f.files.set(path, newVersion);
        await expect(f.service.removeSavedPlace(stale)).rejects.toThrow('updated or removed');
        expect(f.files.get(path)).toBe(newVersion);
        const fresh = f.service.savedPlaces()[0];
        expect(fresh.name).toBe('Paris');
        await f.service.removeSavedPlace(fresh);
        expect(f.service.hasSavedPlaces).toBe(false);
    });
    it.each([false, true])('renames a scene to a deleted scene\'s name once its last place is removed (empty record saved by 9.5.0: %s)', async savedEmpty => {
        const storePath = 'Radial Timeline/Scene Time/decisions.json';
        const key = zoneKey('She lands.');
        const zone = { action: 'zone', minutes: 0, name: 'London', zone: 'Europe/London' };
        const marks = { Bell: { action: 'add', minutes: 5 } };
        const f = fixture(JSON.stringify(savedEmpty
            ? { schemaVersion: 3, scenes: { 'Scenes/Gone.md': {}, [testScene]: marks } }
            : { schemaVersion: 5, scenes: { 'Scenes/Gone.md': { [key]: zone }, [testScene]: marks } }));
        const renames: ((file: TFile, oldPath: string) => void)[] = [];
        Object.assign(f.plugin.app.vault, {
            getAbstractFileByPath: (path: string) => path === f.file.path ? f.file : null,
            on: (name: string, run: (file: TFile, oldPath: string) => void) => { if (name === 'rename') renames.push(run); return {}; },
        });
        Object.assign(f.plugin.app.workspace, { on: () => ({}) });
        Object.assign(f.plugin.app.metadataCache, { on: () => ({}) });
        await f.service.initialize();
        if (!savedEmpty) {
            await f.service.removeSavedPlace(f.service.savedPlaces()[0]);
            expect(parseTimeStore(f.files.get(storePath)!).scenes).toEqual({ [testScene]: marks });
        }
        f.service.onload();
        f.file.path = 'Scenes/Gone.md';
        renames[0](f.file, testScene);
        await vi.waitFor(() => expect(parseTimeStore(f.files.get(storePath)!).scenes).toEqual({ 'Scenes/Gone.md': marks }));
        // A record that still holds marks is never overwritten.
        await f.service.addStoryMarks('Scenes/Other', { 'Scenes/Other/Kept.md': { Bell: { action: 'add', minutes: 9 } } });
        const before = f.files.get(storePath);
        f.file.path = 'Scenes/Other/Kept.md';
        renames[0](f.file, 'Scenes/Gone.md');
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(f.files.get(storePath)).toBe(before);
        f.service.unload();
    });

    it('keeps both records when another device has marked the new name since, and accepts a rename synced from there', async () => {
        const storePath = 'Radial Timeline/Scene Time/decisions.json';
        const marks = { Bell: { action: 'add', minutes: 5 } };
        const file = (scenes: object) => JSON.stringify({ schemaVersion: 3, scenes });
        const f = fixture(file({ [testScene]: { ...marks, Tea: { action: 'add', minutes: 3 } }, 'Scenes/Gone.md': {} }));
        const renames: ((file: TFile, oldPath: string) => void)[] = [];
        Object.assign(f.plugin.app.vault, { on: (name: string, run: (file: TFile, oldPath: string) => void) => { if (name === 'rename') renames.push(run); return {}; } });
        Object.assign(f.plugin.app.workspace, { on: () => ({}) });
        Object.assign(f.plugin.app.metadataCache, { on: () => ({}) });
        await f.service.initialize();
        f.service.onload();
        const both = file({ [testScene]: marks, 'Scenes/Gone.md': { Bell: { action: 'add', minutes: 9 } } });
        f.files.set(storePath, both);
        f.adapter.write.mockClear();
        f.file.path = 'Scenes/Gone.md';
        renames[0](f.file, testScene);
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(f.files.get(storePath)).toBe(both);
        expect(f.adapter.write).not.toHaveBeenCalled();
        // The other device renamed the scene itself, then changed one mark and removed another: its newer marks win.
        const newer = file({ 'Scenes/Gone.md': { Bell: { action: 'add', minutes: 7 } } });
        f.files.set(storePath, newer);
        renames[0](f.file, testScene);
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(f.files.get(storePath)).toBe(newer);
        // It renamed the scene, then removed every mark: they do not come back.
        f.service.unload();
        f.files.set(storePath, file({ [testScene]: marks }));
        const second = new SceneTimeService(f.plugin);
        await second.initialize();
        second.onload();
        f.files.set(storePath, file({}));
        renames[1](f.file, testScene);
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(parseTimeStore(f.files.get(storePath)!).scenes).toEqual({});
        second.unload();
        // It only edited the marks: the rename here moves them as they are now.
        f.files.set(storePath, file({ [testScene]: marks }));
        const third = new SceneTimeService(f.plugin);
        await third.initialize();
        third.onload();
        f.files.set(storePath, file({ [testScene]: { Bell: { action: 'add', minutes: 9 }, Tea: marks.Bell } }));
        renames[2](f.file, testScene);
        await vi.waitFor(() => expect(parseTimeStore(f.files.get(storePath)!).scenes)
            .toEqual({ 'Scenes/Gone.md': { Bell: { action: 'add', minutes: 9 }, Tea: marks.Bell } }));
        third.unload();
        // The next save here starts from what that device wrote.
        f.files.set(storePath, newer);
        await f.service.addStoryMarks('Scenes/Other', { 'Scenes/Other/Kept.md': marks });
        expect(parseTimeStore(f.files.get(storePath)!).scenes).toEqual({
            'Scenes/Gone.md': { Bell: { action: 'add', minutes: 7 } }, 'Scenes/Other/Kept.md': marks });
        f.service.unload();
    });

    /** A service that is running, with its file, and a way to rename a note. */
    async function running(scenes: object) {
        const storePath = 'Radial Timeline/Scene Time/decisions.json';
        const text = (saved: object) => JSON.stringify({ schemaVersion: 3, scenes: saved });
        const f = fixture(text(scenes));
        let renamed: ((file: TFile, oldPath: string) => void) | undefined;
        Object.assign(f.plugin.app.vault, { on: (name: string, run: (file: TFile, oldPath: string) => void) => { if (name === 'rename') renamed = run; return {}; } });
        Object.assign(f.plugin.app.workspace, { on: () => ({}) });
        Object.assign(f.plugin.app.metadataCache, { on: () => ({}) });
        await f.service.initialize();
        f.service.onload();
        const rename = (from: string, to: string) => renamed!(Object.assign(Object.create(TFile.prototype), { path: to }) as TFile, from);
        return { ...f, rename, sync: (saved: object) => { f.files.set(storePath, text(saved)); }, saved: () => parseTimeStore(f.files.get(storePath)!).scenes };
    }
    const bell = (minutes: number) => ({ Bell: { action: 'add', minutes } });

    it('moves the first marks another device saved, and follows two quick renames', async () => {
        const f = await running({});
        f.sync({ [testScene]: bell(5) });
        f.rename(testScene, 'Scenes/B.md');
        await vi.waitFor(() => expect(f.saved()).toEqual({ 'Scenes/B.md': bell(5) }));
        f.rename('Scenes/B.md', 'Scenes/C.md');
        f.rename('Scenes/C.md', 'Scenes/D.md');
        await vi.waitFor(() => expect(f.saved()).toEqual({ 'Scenes/D.md': bell(5) }));
        // A note without marks, and a file that isn't a note, change nothing.
        f.adapter.process.mockClear();
        f.adapter.read.mockClear();
        f.rename('Notes/Map.png', 'Notes/Atlas.png');
        f.rename('Notes/Old.md', 'Notes/New.md');
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(f.adapter.read).toHaveBeenCalledTimes(1);
        expect(f.adapter.process).not.toHaveBeenCalled();
        f.service.unload();
    });

    it.each([
        ['changed the mark', { [testScene]: bell(9) }, { 'Scenes/B.md': bell(9) }],
        ['removed every mark', {}, {}],
        ['marked the new name', { [testScene]: bell(5), 'Scenes/B.md': bell(9) }, { [testScene]: bell(5), 'Scenes/B.md': bell(9) }],
    ])('keeps what another device saved while a rename was being written: it %s', async (_what, theirs, expected) => {
        const f = await running({ [testScene]: bell(5) });
        // The other device's file arrives after this device read it and before it replaces it.
        f.adapter.exists.mockImplementation(async path => {
            if (path === 'Radial Timeline/Scene Time') f.sync(theirs);
            return true;
        });
        f.rename(testScene, 'Scenes/B.md');
        await vi.waitFor(() => expect(f.adapter.exists).toHaveBeenCalledWith('Radial Timeline/Scene Time'));
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(f.saved()).toEqual(expected);
        f.service.unload();
    });

    it('never writes a malformed paragraph key to the shared store', async () => {
        const f = fixture();
        const quote = 'Left.\rArrived.';
        f.setSource(quote);
        await expect(f.service.setPlace(f.file, quote, null, { quote, zone: 'Europe/London', name: 'London' })).rejects.toThrow('Invalid place marker');
        expect(f.adapter.write).not.toHaveBeenCalled();
        expect(f.adapter.process).not.toHaveBeenCalled();
    });
    it('does not replace an earlier clock file when its backup fails or another device changes it', async () => {
        const path = 'Radial Timeline/Scene Time/decisions.json';
        const original = JSON.stringify({ schemaVersion: 4, scenes: { 'Other.md': { at: { action: 'clock', minutes: 720 } } } });
        const f = fixture(original);
        f.plugin.settings.books = [{ id: 'test', sourceFolder: 'Scenes', homeTimeZone: 'America/Chicago' }] as typeof f.plugin.settings.books;
        f.plugin.app.metadataCache.getFileCache = () => ({ frontmatter: { Class: 'Scene', When: '2026-01-13T21:00:00' } });
        await f.service.initialize();
        const place = { quote: 'Two hours later, she arrives.', zone: 'Europe/London', name: 'London' };
        f.adapter.write.mockRejectedValueOnce(new Error('Disk full'));
        const save = () => f.service.setPlace(f.file, f.source(), null, place);
        await expect(save()).rejects.toThrow('Disk full');
        expect(f.files.get(path)).toBe(original);
        expect(f.service.snapshot(f.file, f.source())?.journey).toBeUndefined();
        const changed = original.replace('720', '600');
        f.adapter.write.mockImplementationOnce(async (name, raw) => {
            f.files.set(name, raw);
            f.files.set(path, changed);
        });
        await expect(save()).rejects.toThrow();
        expect(f.files.get(path)).toBe(changed);
        expect(f.files.get('Radial Timeline/Scene Time/decisions.schema-4.backup.json')).toBe(original);
        await save();
        expect(f.files.get('Radial Timeline/Scene Time/decisions.schema-4.2.backup.json')).toBe(changed);
        expect(parseTimeStore(f.files.get(path)!).scenes['Other.md'].at.minutes).toBe(600);
    });

    it('drops a cached scene snapshot when its class changes, regardless of timing fields', () => {
        const f = fixture();
        expect(f.service.snapshot(f.file, f.source())).not.toBeNull();
        for (const Class of ['Beat', 'Character', '', undefined]) {
            f.plugin.app.metadataCache.getFileCache = () => ({ frontmatter: { Class, When: '2085-04-21T17:00:00', Duration: '2 hours' } });
            expect(f.service.metadata(f.file)).toBeNull();
            expect(f.service.snapshot(f.file, f.source())).toBeNull();
        }
    });
    it('refreshes the duration line when only the declared Duration changes', () => {
        const f = fixture();
        f.plugin.app.metadataCache.getFileCache = () => ({ frontmatter: { Class: 'Scene', Duration: '1 hour' } });
        expect(f.service.snapshot(f.file, f.source())!.duration?.status).toBe('over');
        f.plugin.app.metadataCache.getFileCache = () => ({ frontmatter: { Class: 'Scene', Duration: '1 day' } });
        expect(f.service.snapshot(f.file, f.source())!.duration?.status).toBe('short');
    });
    it('confirms quantified forward cues in one write and preserves checkpoint accounting', async () => {
        const f = fixture(); await f.service.initialize();
        f.setSource('Two hours later, she arrives.\nShe sleeps for six hours.\nEight hours had passed since departure.\nA few minutes later, she leaves.');
        const cues = f.service.snapshot(f.file, f.source())!.cues;
        await f.service.confirmAll(f.file, cues.filter(cue => cue.kind === 'advance' || cue.kind === 'checkpoint').map(cue => cue.key));
        expect(f.adapter.write).toHaveBeenCalledTimes(1);
        const result = f.service.snapshot(f.file, f.source())!;
        expect(result.elapsed).toBe(480);
        expect(result.pending).toBe(1);
    });
    it('rejects a stale bulk confirmation without saving a partial batch', async () => {
        const f = fixture(); await f.service.initialize();
        const keys = f.service.snapshot(f.file, f.source())!.cues.map(cue => cue.key);
        f.setSource('Three hours later, she arrives.\nShe sleeps for six hours.');
        await expect(f.service.confirmAll(f.file, keys)).rejects.toThrow('changed');
        expect(f.adapter.write).not.toHaveBeenCalled();
    });
    it('retains an exclusion on reload but does not attach it to an edited paragraph', async () => {
        const f = fixture(); await f.service.initialize();
        f.setSource('Her ears hurt, the price of three days underwater.');
        const key = f.service.snapshot(f.file, f.source())!.cues[0].key;
        await f.service.decide(f.file, key, { action: 'exclude', minutes: 0 });
        const reloaded = new SceneTimeService(f.plugin); await reloaded.initialize();
        expect(reloaded.snapshot(f.file, f.source())!.cues[0].decision?.action).toBe('exclude');
        f.setSource('Her ears still hurt, the price of three days underwater and a climb.');
        expect(reloaded.snapshot(f.file, f.source())!.cues[0].decision).toBeUndefined();
        const stored = parseTimeStore(f.files.get('Radial Timeline/Scene Time/decisions.json')!);
        expect(stored.scenes[f.file.path][key].action).toBe('exclude');
    });
    it('keeps a decision while the writer types on another line of the same block (Devin, 8.3.0)', async () => {
        const f = fixture(); await f.service.initialize();
        const cues = f.service.snapshot(f.file, f.source())!.cues;
        await f.service.decide(f.file, cues[0].key, { action: 'add', minutes: 120 });
        await f.service.decide(f.file, cues[1].key, { action: 'exclude', minutes: 0 });
        // A single Enter starts the next paragraph: no blank line, so the block grows.
        f.setSource(`${f.source()}\nShe writes on, a new paragraph.`);
        const after = f.service.snapshot(f.file, f.source())!;
        expect(after.cues[0].decision).toEqual({ action: 'add', minutes: 120 });
        expect(after.cues[1].decision?.action).toBe('exclude');
        expect(after.elapsed).toBe(120);
    });
    it('upgrades schema-1 decisions once, retaining a copy of the original store', async () => {
        const source = 'Two hours later, she arrives.\nShe sleeps for six hours.';
        const oldKey = (quote: string) => JSON.stringify([source, source.indexOf(quote), quote]);
        const manual = 'manual-selection-v1:"She arrives."';
        const f = fixture(JSON.stringify({ schemaVersion: 1, scenes: {
            'Scenes/Test.md': { [oldKey('Two hours later')]: { action: 'add', minutes: 120 }, [manual]: { action: 'add', minutes: 5 } },
            'Scenes/Gone.md': { [oldKey('six hours')]: { action: 'exclude', minutes: 0 } },
        } }));
        f.files.set('Scenes/Test.md', source);
        await f.service.initialize();
        const stored = parseTimeStore(f.files.get('Radial Timeline/Scene Time/decisions.json')!);
        // No clock decision, so a computer still on 8.6.0 can read it.
        expect(stored.schemaVersion).toBe(3);
        expect(stored.scenes['Scenes/Test.md'][JSON.stringify(['Two hours later, she arrives.', 0, 'Two hours later'])]).toEqual({ action: 'add', minutes: 120 });
        expect(stored.scenes['Scenes/Test.md'][manual]).toEqual({ action: 'add', minutes: 5 });
        expect(stored.scenes['Scenes/Gone.md']).toEqual({
            [JSON.stringify(['legacy', 1, oldKey('six hours')])]: { action: 'exclude', minutes: 0 },
        });
        expect(f.service.snapshot(f.file, source)!.cues[0].decision).toEqual({ action: 'add', minutes: 120 });
        f.adapter.write.mockClear();
        f.adapter.process.mockClear();
        await new SceneTimeService(f.plugin).initialize();
        expect(f.adapter.write).not.toHaveBeenCalled();
        expect(f.adapter.process).not.toHaveBeenCalled();
    });
    it('saves independent choices on the audit’s repeated prose through insertions and deletion', async () => {
        const f = fixture();
        const repeated = 'Two hours later, she returns.';
        const divider = 'They search the abandoned station.';
        const source = [repeated, divider, repeated].join('\n\n');
        f.setSource(source);
        await f.service.initialize();
        const [first, second] = f.service.snapshot(f.file, source)!.cues;
        expect(first.key).not.toBe(second.key);
        await f.service.decide(f.file, first.key, { action: 'add', minutes: 120 });
        await f.service.decide(f.file, second.key, { action: 'exclude', minutes: 0 });
        const reloaded = new SceneTimeService(f.plugin);
        await reloaded.initialize();
        const actions = (prose: string) => reloaded.snapshot(f.file, prose)!.cues.map(cue => cue.decision?.action);
        expect(actions(`The lights come on.\n\n${source}`)).toEqual(['add', 'exclude']);
        expect(actions(`${repeated}\n\n${divider}`)).toEqual(['add']);
        expect(actions(`${divider}\n\n${repeated}`)).toEqual(['exclude']);
    });

    it('keeps repeated cues distinct across a single-Enter paragraph edit', async () => {
        const f = fixture();
        const repeated = 'Two hours later, she returns.';
        const divider = 'They search the abandoned station.';
        f.setSource(`${repeated}\n${divider}\n${repeated}`);
        const cues = f.service.snapshot(f.file, f.source())!.cues;
        await f.service.decide(f.file, cues[0].key, { action: 'exclude', minutes: 0 });
        await f.service.decide(f.file, cues[1].key, { action: 'add', minutes: 120 });
        f.setSource(`The lights come on.\n${f.source()}`);
        expect(f.service.snapshot(f.file, f.source())!.cues.map(cue => cue.decision?.action)).toEqual(['exclude', 'add']);
    });

    it('keeps decisions with distinguishable paragraphs when the paragraphs trade places', async () => {
        const f = fixture();
        const first = 'They reach the station.\nTwo hours later, she returns.\nThe door closes.';
        const second = 'He waits in the shelter.\nTwo hours later, she returns.\nThe door closes.';
        f.setSource(`${first}\n\n${second}`);
        const cues = f.service.snapshot(f.file, f.source())!.cues;
        await f.service.decide(f.file, cues[0].key, { action: 'add', minutes: 120 });
        await f.service.decide(f.file, cues[1].key, { action: 'exclude', minutes: 0 });
        f.setSource(`${second}\n\n${first}`);
        expect(f.service.snapshot(f.file, f.source())!.cues.map(cue => cue.decision?.action)).toEqual(['exclude', 'add']);
    });

    it('preserves distinct schema-1 choices whose lines collide', async () => {
        const first = 'She enters.\nTwo hours later, she returns.';
        const second = 'He waits.\nTwo hours later, she returns.';
        const oldKey = (block: string) => JSON.stringify([block, block.indexOf('Two hours later'), 'Two hours later']);
        const original = JSON.stringify({ schemaVersion: 1, scenes: { 'Scenes/Test.md': {
            [oldKey(first)]: { action: 'add', minutes: 120 }, [oldKey(second)]: { action: 'exclude', minutes: 0 },
        } } });
        const f = fixture(original);
        f.setSource(`${first}\n\n${second}`);
        f.files.set(f.file.path, f.source());
        await f.service.initialize();
        expect(f.service.snapshot(f.file, f.source())!.cues.map(cue => cue.decision?.action)).toEqual(['add', 'exclude']);
        expect([...f.files.values()]).toContain(original);
    });

    it('keeps other scenes readable after one migration read fails and retries on reload', async () => {
        const source = 'Two hours later, she arrives.\nShe sleeps for six hours.';
        const key = JSON.stringify([source, 0, 'Two hours later']);
        const decision = { action: 'add', minutes: 120 } as const;
        const original = JSON.stringify({ schemaVersion: 1, scenes: { 'Scenes/Syncing.md': { [key]: decision },
            'Scenes/Test.md': { [key]: decision } } });
        const f = fixture(original);
        f.files.set(f.file.path, source);
        f.files.set('Scenes/Syncing.md', source);
        f.adapter.read.mockImplementation(async path => {
            if (path === 'Scenes/Syncing.md') throw new Error('sync error');
            return f.files.get(path)!;
        });
        await f.service.initialize();
        expect(f.service.snapshot(f.file, source)!.elapsed).toBe(120);
        expect(f.files.get('Radial Timeline/Scene Time/decisions.json')).toBe(original);
        f.adapter.read.mockImplementation(async path => f.files.get(path)!);
        const retry = new SceneTimeService(f.plugin);
        await retry.initialize();
        expect(retry.error).toBeNull();
        expect(retry.snapshot(f.file, source)!.elapsed).toBe(120);
    });

    it('does not attach a shared schema-2 decision to either repeat or a remaining copy', async () => {
        const repeated = 'Two hours later, she returns.';
        const source = `${repeated}\n\n${repeated}`;
        const key = JSON.stringify([repeated, 0, 'Two hours later']);
        const f = fixture(JSON.stringify({ schemaVersion: 2, scenes: { 'Scenes/Test.md': { [key]: { action: 'exclude', minutes: 0 } } } }));
        f.files.set(f.file.path, source);
        await f.service.initialize();
        expect(f.service.snapshot(f.file, source)!.pending).toBe(2);
        expect(f.service.snapshot(f.file, repeated)!.pending).toBe(1);
        const stored = parseTimeStore(f.files.get('Radial Timeline/Scene Time/decisions.json')!);
        expect(stored.scenes[f.file.path][JSON.stringify(['legacy', 2, key])]).toEqual({ action: 'exclude', minutes: 0 });
    });

    it('preserves both records when a migration destination is already present', async () => {
        const source = 'She rests here.\nTwo hours later, she returns.';
        const oldKey = JSON.stringify([source, source.indexOf('Two hours later'), 'Two hours later']);
        const existingKey = JSON.stringify(['Two hours later, she returns.', 0, 'Two hours later']);
        const original = JSON.stringify({ schemaVersion: 1, scenes: { 'Scenes/Test.md': {
            [oldKey]: { action: 'add', minutes: 120 }, [existingKey]: { action: 'exclude', minutes: 0 },
        } } });
        const f = fixture(original);
        f.files.set(f.file.path, source);
        await f.service.initialize();
        const stored = parseTimeStore(f.files.get('Radial Timeline/Scene Time/decisions.json')!);
        expect(Object.values(stored.scenes[f.file.path])).toEqual([{ action: 'add', minutes: 120 }, { action: 'exclude', minutes: 0 }]);
        expect(f.service.snapshot(f.file, source)!.pending).toBe(1);
    });

    it('keeps readable decisions and the original file after migration replacement fails', async () => {
        const source = 'Two hours later, she arrives.\nShe sleeps for six hours.';
        const decision = { action: 'add', minutes: 120 } as const;
        const original = JSON.stringify({ schemaVersion: 1, scenes: { 'Scenes/Test.md': {
            [JSON.stringify([source, 0, 'Two hours later'])]: decision,
        } } });
        const storePath = 'Radial Timeline/Scene Time/decisions.json';
        const f = fixture(original);
        f.files.set(f.file.path, source);
        f.adapter.process.mockRejectedValueOnce(new Error('write interrupted'));
        await f.service.initialize();
        const first = f.service.snapshot(f.file, source)!.cues[0];
        expect(first.decision).toEqual(decision);
        await expect(f.service.decide(f.file, first.key, null)).rejects.toThrow('write interrupted');
        expect(f.files.get(storePath)).toBe(original);
        expect(f.files.get('Radial Timeline/Scene Time/decisions.schema-1.backup.json')).toBe(original);
        const reloaded = new SceneTimeService(f.plugin);
        await reloaded.initialize();
        expect(reloaded.error).toBeNull();
        expect(parseTimeStore(f.files.get(storePath)!).schemaVersion).toBe(3);
        expect(reloaded.snapshot(f.file, source)!.elapsed).toBe(120);
    });

    it('validates versioned data and rejects invalid contributions', () => {
        expect(parseTimeStore('{"schemaVersion":1,"scenes":{}}')).toEqual({ schemaVersion: 1, scenes: {} });
        expect(parseTimeStore('{"schemaVersion":2,"scenes":{}}')).toEqual({ schemaVersion: 2, scenes: {} });
        expect(parseTimeStore('{"schemaVersion":3,"scenes":{}}')).toEqual({ schemaVersion: 3, scenes: {} });
        expect(parseTimeStore('{"schemaVersion":4,"scenes":{"a":{"b":{"action":"clock","minutes":900}}}}').scenes.a.b).toEqual({ action: 'clock', minutes: 900 });
        for (const raw of ['{}', '{"schemaVersion":6,"scenes":{}}', '{"schemaVersion":1,"scenes":[]}',
            '{"schemaVersion":1,"scenes":{"a":{"b":{"action":"add","minutes":-1}}}}',
            '{"schemaVersion":1,"scenes":{"a":{"b":{"action":"guess","minutes":3}}}}',
            // A clock reading needs version 4 and a time of day.
            '{"schemaVersion":3,"scenes":{"a":{"b":{"action":"clock","minutes":900}}}}',
            '{"schemaVersion":4,"scenes":{"a":{"b":{"action":"clock","minutes":1440}}}}']) {
            expect(() => parseTimeStore(raw)).toThrow();
        }
    });
    it('serializes simultaneous decisions without dropping either and restores on reload', async () => {
        const f = fixture(); await f.service.initialize();
        const cues = f.service.snapshot(f.file, f.source())!.cues;
        await Promise.all([
            f.service.decide(f.file, cues[0].key, { action: 'add', minutes: 120 }),
            f.service.decide(f.file, cues[1].key, { action: 'add', minutes: 360 })
        ]);
        const reloaded = new SceneTimeService(f.plugin); await reloaded.initialize();
        expect(reloaded.snapshot(f.file, f.source())!.elapsed).toBe(480);
        expect(f.adapter.write).toHaveBeenCalledTimes(2);
        expect(f.source()).toBe('Two hours later, she arrives.\nShe sleeps for six hours.');
    });
    it('does not overwrite corrupt sidecar data', async () => {
        const f = fixture('not JSON'); await f.service.initialize();
        const cue = f.service.snapshot(f.file, f.source())!.cues[0];
        await expect(f.service.decide(f.file, cue.key, { action: 'add', minutes: 120 })).rejects.toThrow('could not be loaded');
        expect(f.adapter.write).not.toHaveBeenCalled();
        expect(f.files.get('Radial Timeline/Scene Time/decisions.json')).toBe('not JSON');
    });
    it('surfaces failed writes and does not show unsaved confirmation', async () => {
        const f = fixture(); await f.service.initialize();
        const cue = f.service.snapshot(f.file, f.source())!.cues[0];
        f.adapter.write.mockRejectedValueOnce(new Error('Disk full'));
        await expect(f.service.decide(f.file, cue.key, { action: 'add', minutes: 120 })).rejects.toThrow('Disk full');
        expect(f.service.snapshot(f.file, f.source())!.elapsed).toBe(0);
        await f.service.decide(f.file, cue.key, { action: 'add', minutes: 120 });
        expect(f.service.snapshot(f.file, f.source())!.elapsed).toBe(120);
    });
    it('checks the latest prose at save time and rejects a stale modal decision', async () => {
        const f = fixture(); await f.service.initialize();
        const cue = f.service.snapshot(f.file, f.source())!.cues[0];
        f.setSource('Three hours later, she arrives.');
        await expect(f.service.decide(f.file, cue.key, { action: 'add', minutes: 120 })).rejects.toThrow('changed');
        expect(f.adapter.write).not.toHaveBeenCalled();
    });
});

describe('decisions from two computers (Obsidian Sync)', () => {
    const storePath = 'Radial Timeline/Scene Time/decisions.json';
    const stored = (f: ReturnType<typeof fixture>) => parseTimeStore(f.files.get(storePath)!);

    it('keeps the other computer\'s decisions, and changes only what this one changed', async () => {
        const f = fixture(); await f.service.initialize();
        const [first, second] = f.service.snapshot(f.file, f.source())!.cues;
        await f.service.decide(f.file, second.key, { action: 'add', minutes: 300 });
        // The other computer, through Sync: its own answer for the second cue, and another scene.
        const other = stored(f);
        other.scenes['Scenes/Test.md'][second.key] = { action: 'add', minutes: 360 };
        other.scenes['Scenes/Other.md'] = { [first.key]: { action: 'exclude', minutes: 0 } };
        f.files.set(storePath, JSON.stringify(other));

        await f.service.decide(f.file, first.key, { action: 'add', minutes: 120 });

        const after = stored(f);
        expect(after.scenes['Scenes/Test.md'][first.key]).toEqual({ action: 'add', minutes: 120 });
        expect(after.scenes['Scenes/Test.md'][second.key]).toEqual({ action: 'add', minutes: 360 });
        expect(after.scenes['Scenes/Other.md']).toEqual({ [first.key]: { action: 'exclude', minutes: 0 } });
        expect(f.service.snapshot(f.file, f.source())!.elapsed).toBe(480);
    });

    it('a removal here removes only that key', async () => {
        const f = fixture(); await f.service.initialize();
        const [first] = f.service.snapshot(f.file, f.source())!.cues;
        await f.service.decide(f.file, first.key, { action: 'add', minutes: 120 });
        const other = stored(f);
        other.scenes['Scenes/Test.md']['manual-selection-v1:"She sleeps"'] = { action: 'add', minutes: 5 };
        f.files.set(storePath, JSON.stringify(other));
        await f.service.decide(f.file, first.key, null);
        expect(stored(f).scenes['Scenes/Test.md']).toEqual({ 'manual-selection-v1:"She sleeps"': { action: 'add', minutes: 5 } });
    });

    it('replaces a choice saved on "past six" in 8.9.0 or earlier with the new choice on the whole phrase', async () => {
        const line = 'The bell rang at a quarter past six.';
        const partKey = JSON.stringify([line, line.indexOf('past six'), 'past six']);
        const f = fixture(JSON.stringify({ schemaVersion: 4, scenes: { 'Scenes/Test.md': { [partKey]: { action: 'clock', minutes: 18 * 60 } } } }));
        await f.service.initialize();
        f.setSource(line);
        const [cue] = f.service.snapshot(f.file, f.source())!.cues;
        expect(cue.decision).toEqual({ action: 'clock', minutes: 18 * 60 + 15 });
        await f.service.decide(f.file, cue.key, { action: 'exclude', minutes: 0 });
        expect(stored(f).scenes['Scenes/Test.md']).toEqual({ [cue.key]: { action: 'exclude', minutes: 0 } });
        await f.service.decide(f.file, cue.key, null);
        expect(f.service.snapshot(f.file, f.source())!.cues[0].decision).toBeUndefined();
    });

    it('adds a story\'s marks to the vault\'s file, clearing only leftovers under its folder', async () => {
        const f = fixture(JSON.stringify({ schemaVersion: 3, scenes: {
            'Scenes/Test.md': { mine: { action: 'add', minutes: 30 } },
            'Demo Projects/Test/Book/1 Start.md': { leftover: { action: 'add', minutes: 999 } },
            'Demo Projects/Test/Book/3 Unmarked.md': { leftover: { action: 'add', minutes: 5 } },
            'Demo Projects/Test Two/Book/1 Start.md': { otherStory: { action: 'add', minutes: 10 } }
        } }));
        await f.service.initialize();
        // Another computer, through Sync, saves a mark on the author's other scene after this one loaded.
        const synced = stored(f);
        synced.scenes['Scenes/Other.md'] = { theirs: { action: 'exclude', minutes: 0 } };
        f.files.set(storePath, JSON.stringify(synced));
        await f.service.addStoryMarks('Demo Projects/Test', {
            'Demo Projects/Test/Book/1 Start.md': { morning: { action: 'clock', minutes: 540 } },
            'Demo Projects/Test/Book/2 End.md': { simile: { action: 'exclude', minutes: 0 } }
        });
        expect(stored(f)).toEqual({ schemaVersion: 4, scenes: {
            'Scenes/Test.md': { mine: { action: 'add', minutes: 30 } },
            'Scenes/Other.md': { theirs: { action: 'exclude', minutes: 0 } },
            'Demo Projects/Test Two/Book/1 Start.md': { otherStory: { action: 'add', minutes: 10 } },
            'Demo Projects/Test/Book/1 Start.md': { morning: { action: 'clock', minutes: 540 } },
            'Demo Projects/Test/Book/2 End.md': { simile: { action: 'exclude', minutes: 0 } }
        } });
    });

    it('refuses a story mark outside the story\'s folder, saving nothing', async () => {
        const original = JSON.stringify({ schemaVersion: 3, scenes: { 'Scenes/Test.md': { mine: { action: 'add', minutes: 30 } } } });
        const f = fixture(original); await f.service.initialize();
        await expect(f.service.addStoryMarks('Demo Projects/Test', { 'Scenes/Test.md': { k: { action: 'exclude', minutes: 0 } } })).rejects.toThrow('outside');
        expect(f.files.get(storePath)).toBe(original);
    });

    it('stamps the file version 4 only while it holds a clock decision', async () => {
        const f = fixture(JSON.stringify({ schemaVersion: 3, scenes: {} })); await f.service.initialize();
        f.setSource('She arrives.');
        await f.service.assignSelection(f.file, f.source(), 'She arrives.', 30);
        expect(stored(f).schemaVersion).toBe(3);
        await f.service.assignSelection(f.file, f.source(), 'She arrives.', 900, 'clock');
        expect(stored(f).schemaVersion).toBe(4);
        const [cue] = f.service.snapshot(f.file, f.source())!.cues;
        await f.service.removeManualTime(f.file, cue.key);
        expect(stored(f).schemaVersion).toBe(3);
    });
});

describe('manual selected prose time', () => {
    it('counts a selection, survives reload and surrounding edits, and can be removed', async () => {
        const f = fixture(); await f.service.initialize();
        f.setSource('She crosses the country. She arrives exhausted.');
        await f.service.assignSelection(f.file, f.source(), 'She crosses the country.', 600);
        const reloaded = new SceneTimeService(f.plugin); await reloaded.initialize();
        f.setSource('At last, She crosses the country. She arrives happy.');
        const result = reloaded.snapshot(f.file, f.source())!;
        expect(result.elapsed).toBe(600);
        expect(result.cues[0].kind).toBe('manual');
        expect(cueMarkerLabel(result.cues[0])).toBe('[10h]');
        expect(cueState(result.cues[0])).toBe('manual');
        await reloaded.removeManualTime(f.file, result.cues[0].key);
        expect(reloaded.snapshot(f.file, f.source())!.elapsed).toBe(0);
    });
    it('retains but stops counting deleted or ambiguous selections', async () => {
        const f = fixture(); await f.service.initialize(); f.setSource('She travels.');
        await f.service.assignSelection(f.file, f.source(), 'She travels.', 600);
        for (const source of ['She rests.', 'She travels. She travels.']) {
            f.setSource(source);
            expect(f.service.snapshot(f.file, source)!.elapsed).toBe(0);
            expect(f.service.detachedManualTimes(f.file, source)).toHaveLength(1);
        }
    });
    it('rejects detected cue overlap, metadata, stale source and multi-line selections', async () => {
        const f = fixture(); await f.service.initialize();
        await expect(f.service.assignSelection(f.file, f.source(), 'Two hours later', 600)).rejects.toThrow('overlapping');
        await expect(f.service.assignSelection(f.file, 'old source', 'She travels.', 600)).rejects.toThrow('changed');
        f.setSource('---\nClass: Scene\n---\nShe travels.');
        await expect(f.service.assignSelection(f.file, f.source(), 'Class: Scene', 600)).rejects.toThrow('unique');
        await expect(f.service.assignSelection(f.file, f.source(), 'She\ntravels.', 600)).rejects.toThrow('one line');
        expect(f.adapter.write).not.toHaveBeenCalled();
    });
});
