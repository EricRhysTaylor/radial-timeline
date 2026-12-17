import { describe, expect, it, vi } from 'vitest';
import { TFile, getFrontMatterInfo, parseYaml } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { PulsePassageStore } from './PulsePassageStore';
import { pulseLinesFrom, verifyPassages } from './passageLookup';
import { updateSceneAnalysis } from './FileUpdater';

vi.mock('../utils/logVaultOps', () => ({ snapshotFrontmatterFields: vi.fn() }));

function fixture() {
    const raw = new Map<TFile, string>();
    const handlers = new Map<string, (file: TFile, old?: string) => void>();
    function add(path: string, text: string) {
        const file = Object.assign(Object.create(TFile.prototype) as TFile, { path, name: path.split('/').pop(), stat: { ctime: 123, mtime: 456 } });
        raw.set(file, text);
        return file;
    }
    const lines = pulseLinesFrom({ currentSceneAnalysis: ['2 A / Keep it.', 'A pin + / Notice it.'], nextSceneAnalysis: '9 Change - / Mismatch.' });
    const stamp = 'Yesterday by Test';
    const current = add('Book/2.md', '---\nClass: Scene\nID: scn_a0000001\nPulse Update: ' + stamp +
        '\ncurrentSceneAnalysis: ' + JSON.stringify(lines.currentSceneAnalysis) + '\nnextSceneAnalysis: ' +
        JSON.stringify(lines.nextSceneAnalysis) + '\n---\nHis pin caught the light.');
    add('Book/3.md', '---\nClass: Scene\nID: scn_a0000003\n---\nUnrelated text.');
    const next = add('Book/9.md', '---\nClass: Scene\nID: scn_a0000009\n---\nThe module beeped.');
    const frontmatter = (file: TFile) => parseYaml(getFrontMatterInfo(raw.get(file)!).frontmatter) as Record<string, unknown>;
    const scene = (file: TFile) => ({ file, frontmatter: frontmatter(file), sceneNumber: null, body: raw.get(file)! });
    const triplet = { prev: null, current: scene(current), next: scene(next) };
    const files = () => [...raw.keys()];
    const json = () => files().filter(file => file.path.endsWith('.json'));
    const vault = {
        on: (event: string, callback: (file: TFile, old?: string) => void) => handlers.set(event, callback),
        getFileByPath: (path: string) => files().find(file => file.path === path),
        getMarkdownFiles: () => files().filter(file => file.path.endsWith('.md')),
        getFolderByPath: () => ({ children: json() }),
        read: async (file: TFile) => raw.get(file),
        create: vi.fn(async (path: string, text: string) => add(path, text)),
        process: async (file: TFile, fn: (text: string) => string) => raw.set(file, fn(raw.get(file)!))
    };
    const plugin = {
        settings: { sourcePath: 'Book' }, registerEvent: vi.fn(),
        app: { vault, metadataCache: { getFileCache: (file: TFile) => ({ frontmatter: frontmatter(file) }) },
            fileManager: { trashFile: async (file: TFile) => raw.delete(file),
                processFrontMatter: async (file: TFile, update: (fm: Record<string, unknown>) => void) => update(frontmatter(file)) } }
    } as unknown as RadialTimelinePlugin;
    const store = plugin.pulsePassages = new PulsePassageStore(plugin);
    const read = (full = true) => store.load(current, lines, full);
    const run = () => store.recordRun(triplet, lines, stamp);
    const link = async () => {
        const plan = await store.prepare(await read());
        const answers = { F1: 'NONE', F2: 'N1', F2b: 'NONE' };
        const links = verifyPassages(plan.input, JSON.stringify(answers));
        expect(await plan.commit(links!, () => true)).toBe(true);
    };
    return { raw, add, handlers, current, next, lines, triplet, json, vault, plugin, store, read, run, link };
}

describe('Pulse passage sidecars', () => {
    it('scans the active book, reads the saved model and keeps legacy neighbor guesses out', async () => {
        const f = fixture();
        f.add('Book II/2.md', f.raw.get(f.current)!.replace('scn_a0000001', 'scn_b0000001'));
        const { saved, skipped } = await f.store.scanBook(() => true);
        expect(skipped).toBe(0);
        expect(saved).toHaveLength(1);
        expect(saved[0].analysisModel).toBe('Test');
        expect(saved[0].findings.map(point => point.scene)).toEqual(['current']);
        expect((await f.store.scanBook(() => false)).saved).toHaveLength(0);
        expect(f.json()).toHaveLength(0);
    });
    it('persists the linking model separately without modifying the old Pulse', async () => {
        const f = fixture();
        const raw = f.raw.get(f.current);
        const plan = await f.store.prepare(await f.read());
        const links = verifyPassages(plan.input, '{"F1":"C1"}')!;
        expect(await plan.commit(links, () => true, 'gpt-6-luna')).toBe(true);
        const saved = await f.read();
        expect(saved.record.links[saved.findings[0].key][0].linker).toBe('gpt-6-luna');
        expect(saved.analysisModel).toBe('Test');
        expect(f.raw.get(f.current)).toBe(raw);
    });
    it('limits an old Pulse or a hidden triplet to current prose and findings', async () => {
        const f = fixture();
        const old = await f.store.prepare(await f.read());
        expect(old.input.scenes.map(s => s.scene)).toEqual(['current']);
        expect(old.input.findings).toHaveLength(1);
        expect(f.json()).toHaveLength(0);
        await f.run();
        expect((await f.read(false)).files.next).toBeUndefined();
        expect((await f.read()).files.next).toBe(f.next);
    });
    it('saves short quotes separately and verifies them after reload without editing any scene', async () => {
        const f = fixture();
        const before = [...f.raw];
        await f.run();
        await f.link();
        for (const [file, text] of before) expect(f.raw.get(file)).toBe(text);
        expect(f.json()).toHaveLength(1);
        expect(f.raw.get(f.json()[0])).not.toMatch(/Keep it|Mismatch|caught the light/);
        const store = new PulsePassageStore(f.plugin);
        const saved = await store.load(f.current, f.lines, true);
        expect(await store.verify(saved, 'next', f.next, f.raw.get(f.next)!)).toBe(true);
        await f.run();
        expect(await f.store.verify(saved, 'next', f.next, f.raw.get(f.next)!)).toBe(false);
        expect((await f.read()).record.links).toEqual({});
        await f.store.clear(f.current.path);
        expect(f.json()).toHaveLength(0);
    });
    it('adds AI links to local links without enabling another plan to write stale results', async () => {
        const f = fixture();
        await f.run();
        const snapshot = await f.read();
        const plan = await f.store.prepare(snapshot);
        const old = await f.store.prepare(snapshot);
        const local = verifyPassages(plan.input, '{"F1":"C1","F2":"NONE","F2b":"NONE"}')!;
        const extra = verifyPassages(plan.input, '{"F1":"NONE","F2":"N1","F2b":"NONE"}')!;
        expect(await plan.commit(local, () => true)).toBe(true);
        expect(await old.commit(extra, () => true)).toBe(false);
        expect(await plan.guard()).toBe(true);
        expect(await plan.commit(extra, () => true)).toBe(true);
        expect(Object.values((await f.read()).record.links).flat().map(r => r.scene)).toEqual(['current', 'next']);
        await f.run();
        expect(await plan.guard()).toBe(false);
    });

    it('rejects a changed note, withdrawn permission or superseding run before commit', async () => {
        const f = fixture();
        await f.run();
        const plan = await f.store.prepare(await f.read());
        expect(await plan.commit({}, () => false)).toBe(false);
        const text = f.raw.get(f.next)!;
        f.raw.set(f.next, text + ' Changed.');
        expect(await plan.commit({}, () => true)).toBe(false);
        f.raw.set(f.next, text);
        await f.run();
        expect(await plan.commit({}, () => true)).toBe(false);
        f.raw.set(f.current, f.raw.get(f.current)!.replace('Yesterday', 'Today'));
        expect((await f.read()).files.next).toBeUndefined();
    });
    it('does not use a duplicate ID or a replacement at the same path', async () => {
        const f = fixture();
        await f.run();
        const copy = f.add('Book/copy.md', f.raw.get(f.next)!);
        expect((await f.read()).files.next).toBeUndefined();
        f.raw.delete(copy);
        f.raw.set(f.next, f.raw.get(f.next)!.replace('a0000009', 'b0000009'));
        expect((await f.read()).files.next).toBeUndefined();
        f.add('Book/copy.md', f.raw.get(f.current)!);
        await expect(f.read()).rejects.toThrow('Ambiguous');
    });
    it('tracks renamed sources, prunes deleted destinations and retires a deleted source', async () => {
        const f = fixture();
        await f.run();
        await f.link();
        const path = f.current.path;
        f.current.path = 'Book/renamed.md';
        f.handlers.get('rename')!(f.current, path);
        expect(Object.values((await f.read()).record.links).flat()).toHaveLength(1);
        f.raw.delete(f.next);
        f.handlers.get('delete')!(f.next);
        expect(Object.values((await f.read()).record.links).flat()).toHaveLength(0);
        f.handlers.get('delete')!(f.current);
        await f.read();
        expect(f.json()).toHaveLength(0);
    });
    it('does not fail an ordinary Pulse write if the annotations cannot be stored', async () => {
        const f = fixture();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        f.vault.create.mockRejectedValueOnce(new Error('test'));
        expect(await updateSceneAnalysis(f.plugin.app.vault, f.current, f.lines, f.plugin, 'test', undefined, f.triplet)).toBe(true);
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
        expect(f.json()).toHaveLength(0);
    });
});
