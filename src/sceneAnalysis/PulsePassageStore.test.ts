import { updateSceneAnalysis } from './FileUpdater';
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
    const stamp = 'Dec 12, 2026, 9:00 AM by Claude Opus 5.6 API';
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
    const run = (update: unknown = stamp) => store.recordRun(triplet, lines, update);
    const link = async () => {
        const plan = await store.prepare(await read());
        const answers = { F1: 'NONE', F2: 'N1', F2b: 'NONE' };
        const links = verifyPassages(plan.input, JSON.stringify(answers));
        expect(await plan.commit(links!, () => true)).toBe(true);
    };
    return { raw, add, handlers, current, next, lines, triplet, json, vault, plugin, store, read, run, link };
}

vi.mock('../utils/logVaultOps', async original => ({ ...await original<typeof import('../utils/logVaultOps')>(), snapshotFrontmatterFields: vi.fn(async () => null) }));

describe('Pulse passage sidecars', () => {
    it('scans the active book, reads the saved model and keeps legacy neighbor guesses out', async () => {
        const f = fixture();
        f.add('Book II/2.md', f.raw.get(f.current)!.replace('scn_a0000001', 'scn_b0000001'));
        const { saved, skipped } = await f.store.scanBook(() => true);
        expect(skipped).toBe(0);
        expect(saved).toHaveLength(1);
        expect(saved[0].analysisModel).toBe('Claude Opus 5.6 API');
        expect(saved[0].findings.map(point => point.scene)).toEqual(['current']);
        expect((await f.store.scanBook(() => false)).saved).toHaveLength(0);
        expect(f.json()).toHaveLength(0);
    });
    it('verifies a run saved beside the author\'s words under an older name', async () => {
        const f = fixture();
        f.raw.set(f.current, f.raw.get(f.current)!.replace('Pulse Update:', 'Review Update: Sam read it\nPulse Update:'));
        await f.run();
        const saved = await f.read();
        expect(saved.files.next).toBe(f.next);
        expect(saved.analysisModel).toBe('Claude Opus 5.6 API');
    });
    it('verifies a run saved while Pulse Update holds the author\'s words, and never takes them for a model', async () => {
        const f = fixture();
        f.raw.set(f.current, f.raw.get(f.current)!.replace(/Pulse Update: .*/, 'Pulse Update: Read by Sam'));
        await f.run('Read by Sam');
        const saved = await f.read();
        expect(saved.files.next).toBe(f.next);
        expect(saved.analysisModel).toBeUndefined();
    });
    it('reads the model from an older field only when that holds a stamp', async () => {
        const f = fixture();
        const note = f.raw.get(f.current)!;
        const model = async (fields: string) => {
            f.raw.set(f.current, note.replace(/Pulse Update: .*/, `Pulse Update: Redo by Friday\n${fields}`));
            return (await f.read()).analysisModel;
        };
        expect(await model('Pulse Last Updated: Read by Sam')).toBeUndefined();
        expect(await model('Beats Last Updated: Read by Sam')).toBeUndefined();
        expect(await model('Pulse Last Updated: Dec 12, 2026, 9:00 AM by Claude Opus 5.6 API')).toBe('Claude Opus 5.6 API');
        expect(await model('Pulse Last Updated: Read by Sam\nBeats Last Updated: Dec 12, 2026, 9:00 AM by Claude Opus 5.6 API')).toBe('Claude Opus 5.6 API');
        expect(await model('Beats Last Updated: Read by Sam\nPulse Last Updated: Dec 12, 2026, 9:00 AM by Claude Opus 5.6 API')).toBe('Claude Opus 5.6 API');
    });
    it.each(['Pulse Last Updated', 'Beats Last Updated'])('never credits a new run to the model of the run before it: %s', async name => {
        const f = fixture();
        Object.assign(f.plugin.app.fileManager, { processFrontMatter: async (file: TFile, update: (fm: Record<string, unknown>) => void) => {
            const fields = parseYaml(getFrontMatterInfo(f.raw.get(file)!).frontmatter) as Record<string, unknown>;
            update(fields);
            f.raw.set(file, f.raw.get(file)!.replace(/^---\n[\s\S]*?\n---/, `---\n${JSON.stringify(fields)}\n---`));
        } });
        const note = f.raw.get(f.current)!;
        const rerun = async (update: string, old: string) => {
            f.raw.set(f.current, note.replace(/Pulse Update: .*/, `Pulse Update: ${update}\n${name}: ${old}`));
            expect(await updateSceneAnalysis(f.vault as never, f.current, f.lines, f.plugin, 'Claude Opus 5.6 API', undefined, f.triplet as never)).toBe(true);
            return (await f.read()).analysisModel;
        };
        const earlier = 'Nov 2, 2026, 9:00 AM by Gemini 3.8 Flash API';
        // Words in Pulse Update leave the new run no place for its own stamp.
        expect(await rerun('Redo by Friday', earlier)).toBeUndefined();
        expect(await rerun('Yes', earlier)).toBe('Claude Opus 5.6 API');
        expect(await rerun('Redo by Friday', 'Read by Sam')).toBeUndefined();
        expect(f.raw.get(f.current)).toContain('Read by Sam');
    });
    it('takes a list whose name the author mapped for their words: no finding, and changing them changes no saved Pulse', async () => {
        const f = fixture();
        const mapped = (plugin: RadialTimelinePlugin, name?: string) => Object.assign(plugin.settings, { enableCustomMetadataMapping: true, frontmatterMappings: name ? { [name]: 'Pulse Update' } : {} });
        const words = (text: string) => { f.raw.set(f.current, f.raw.get(f.current)!.replace(/nextSceneAnalysis: .*/, `nextSceneAnalysis: ${text}`)); };
        const lines = { ...f.lines, nextSceneAnalysis: [] };
        mapped(f.plugin, 'nextSceneAnalysis');
        words('Redo by Friday');
        await f.store.recordRun(f.triplet as never, lines, 'Dec 12, 2026, 9:00 AM by Claude Opus 5.6 API');
        const { saved, skipped } = await f.store.scanBook(() => true);
        expect([saved.length, skipped]).toEqual([1, 0]);
        expect(saved[0].findings.map(finding => finding.scene)).toEqual(['current']);
        expect(saved[0].files.current).toBe(f.current);
        words('Done on Monday');
        expect((await f.store.load(f.current, lines, true)).files.current).toBe(f.current);
        // Nothing but their words: no saved Pulse at all.
        f.raw.set(f.current, f.raw.get(f.current)!.replace(/currentSceneAnalysis: .*\n/, ''));
        expect(await f.store.scanBook(() => true)).toEqual({ saved: [], skipped: 0 });
    });
    it('persists the linking model separately without modifying the old Pulse', async () => {
        const f = fixture();
        const raw = f.raw.get(f.current);
        const plan = await f.store.prepare(await f.read());
        const links = verifyPassages(plan.input, '{"F1":"C1"}')!;
        expect(await plan.commit(links, () => true, 'gpt-6-luna')).toBe(true);
        const saved = await f.read();
        expect(saved.record.links[saved.findings[0].key][0].linker).toBe('gpt-6-luna');
        expect(saved.analysisModel).toBe('Claude Opus 5.6 API');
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
        f.raw.set(f.current, f.raw.get(f.current)!.replace('Dec 12', 'Dec 13'));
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
    it('tracks live openable links separately from dead quotes and deleted or hidden companions while preserving a good second target', async () => {
        const f = fixture();
        const compareLines = pulseLinesFrom({
            currentSceneAnalysis: ['2 A / Keep it.', 'Continuity - / Compare pin and module.', 'Pin + / Notice it.'],
            nextSceneAnalysis: '9 Change - / Mismatch.'
        });
        const stamp = 'Dec 12, 2026, 9:00 AM by Claude Opus 5.6 API';
        const setCurrent = (body: string) => f.raw.set(f.current, '---\nClass: Scene\nID: scn_a0000001\nPulse Update: ' + stamp +
            '\ncurrentSceneAnalysis: ' + JSON.stringify(compareLines.currentSceneAnalysis) + '\nnextSceneAnalysis: ' +
            JSON.stringify(compareLines.nextSceneAnalysis) + '\n---\n' + body);
        setCurrent('His pin caught the light.');
        await f.store.recordRun(f.triplet, compareLines, stamp);
        const initial = await f.store.load(f.current, compareLines, true);
        const plan = await f.store.prepare(initial);
        const links = verifyPassages(plan.input, JSON.stringify({ F1: 'C1', F1b: 'N1', F2: 'C1', F3: 'N1', F3b: 'NONE' }))!;
        expect(await plan.commit(links, () => true, 'gpt-6-luna')).toBe(true);

        // Remove the quotation in next while keeping the same Pulse: F1 keeps its good current link, F3 has 0 live links.
        f.raw.set(f.next, '---\nClass: Scene\nID: scn_a0000009\n---\nCompletely different prose.');
        const afterNextEdit = await f.store.load(f.current, compareLines, true);
        expect(afterNextEdit.liveLinks?.[initial.findings[0].key]).toHaveLength(1);
        expect(afterNextEdit.liveLinks?.[initial.findings[0].key]?.[0].scene).toBe('current');
        expect(afterNextEdit.liveLinks?.[initial.findings[1].key]).toHaveLength(1);
        expect(afterNextEdit.liveLinks?.[initial.findings[2].key] ?? []).toHaveLength(0);

        // Remove the quotation in current too, while restoring next: F1 keeps its good next link, F2 has 0 live links.
        f.raw.set(f.next, '---\nClass: Scene\nID: scn_a0000009\n---\nThe module beeped.');
        setCurrent('Nothing glinted in the dark.');
        const afterCurrentEdit = await f.store.load(f.current, compareLines, true);
        expect(afterCurrentEdit.liveLinks?.[initial.findings[0].key]).toHaveLength(1);
        expect(afterCurrentEdit.liveLinks?.[initial.findings[0].key]?.[0].scene).toBe('next');
        expect(afterCurrentEdit.liveLinks?.[initial.findings[1].key] ?? []).toHaveLength(0);

        // Hide neighboring scenes: F1's only remaining live link was in next, so liveLinks drops to 0 without mutating the sidecar.
        const hiddenNeighbors = await f.store.load(f.current, compareLines, false);
        expect(hiddenNeighbors.liveLinks?.[initial.findings[0].key] ?? []).toHaveLength(0);
        expect(hiddenNeighbors.record.links[initial.findings[0].key]).toHaveLength(2);
    });
    it('recovers cleanly from invalid or malformed sidecar JSON without trusting damaged links or touching the manuscript', async () => {
        const f = fixture();
        const before = f.raw.get(f.current);
        await f.run();
        const sidecar = f.json()[0];
        f.raw.set(sidecar, '{not valid json');

        const loaded = await f.read();
        expect(loaded.files.next).toBeUndefined();
        expect(loaded.record.links).toEqual({});
        expect(loaded.findings.map(item => item.scene)).toEqual(['current']);

        // Also reject malformed schema variants (array sources, non-string updated).
        f.raw.set(sidecar, JSON.stringify({ schemaVersion: 1, run: 'x', fingerprint: 'y', updated: 42, sources: { current: { path: 'Book/2.md', created: 123 } }, links: {} }));
        expect((await f.read()).files.next).toBeUndefined();

        // Committing a verified link atomically replaces the damaged sidecar and preserves manuscript bytes.
        f.raw.set(sidecar, '{corrupt');
        const plan = await f.store.prepare(await f.read());
        const links = verifyPassages(plan.input, '{"F1":"C1"}')!;
        expect(await plan.commit(links, () => true, 'script')).toBe(true);
        expect((await f.read()).liveLinks?.[loaded.findings[0].key]).toHaveLength(1);
        expect(f.raw.get(f.current)).toBe(before);
    });
    it('does not treat a neighbor link as live when the neighbor file ID changed on disk before metadataCache refreshed', async () => {
        const f = fixture();
        await f.run();
        await f.link();
        const before = await f.read();
        const nextFinding = before.findings.find(item => item.scene === 'next')!;
        expect(before.liveLinks?.[nextFinding.key]).toHaveLength(1);
        const staleFrontmatter = parseYaml(getFrontMatterInfo(f.raw.get(f.next)!).frontmatter) as Record<string, unknown>;
        const originalGetCache = f.plugin.app.metadataCache.getFileCache;
        f.plugin.app.metadataCache.getFileCache = (file: TFile) => file === f.next ? { frontmatter: staleFrontmatter } : originalGetCache(file);
        // Replace next on disk with a different ID while metadataCache still holds the old ID.
        f.raw.set(f.next, f.raw.get(f.next)!.replace('scn_a0000009', 'scn_z9999999'));
        const loaded = await f.read();
        expect(loaded.liveLinks?.[nextFinding.key] ?? []).toHaveLength(0);
    });
});
