import { describe, expect, it, vi } from 'vitest';
import { parse, stringify } from 'yaml';
import type { TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { setSceneAnalysisReviewWarning, updateSceneAnalysis } from './FileUpdater';
import { purgeScenesBeats } from './Maintenance';
import { calculateFlaggedCount, pulseScenePaths } from './data';
import { readStampsFrom } from '../utils/pulseUpdate';
import type { SceneData } from './types';

type Fields = Record<string, unknown>;
const STAMP = 'Dec 12, 2026, 9:00 AM by Claude Opus 5.6 API';
const WARNING = 'Local LLM result needs review. See logs.';

/** Change one scene in a vault of files, and give back the note and its recovery copy. */
async function changeScene<T>(before: Fields, mappings: Record<string, string>, change: (plugin: RadialTimelinePlugin, file: TFile) => Promise<T>) {
    let note = `---\n${stringify(before)}---\nBody`;
    const read = () => parse(note.split('---\n')[1]) as Fields;
    const created: string[] = [];
    const file = { path: 'Book/1.md', basename: '1', extension: 'md' } as TFile;
    const app = {
        vault: {
            read: async () => note,
            getAbstractFileByPath: () => null,
            createFolder: async () => undefined,
            create: async (_path: string, content: string) => { created.push(content); },
        },
        fileManager: {
            processFrontMatter: async (_file: TFile, change: (fm: Fields) => void) => {
                const fm = read();
                change(fm);
                note = `---\n${stringify(fm)}---\nBody`;
            },
        },
    };
    const plugin = { app, settings: { enableCustomMetadataMapping: true, frontmatterMappings: mappings } } as unknown as RadialTimelinePlugin; // SAFE: only what a purge reads
    const result = await change(plugin, file);
    const copy = created[0] ? (JSON.parse(created[0]) as { entries: Array<{ path: string; fields: Fields }> }).entries[0] : undefined;
    return { after: read(), copy, result };
}

const purge = (before: Fields, mappings: Record<string, string>) =>
    changeScene(before, mappings, (plugin, file) => purgeScenesBeats(plugin, {} as never, [{ file } as SceneData])); // SAFE: a purge reads only the scene's file

describe('the recovery copy of a Pulse run', () => {
    it.each<[string, Fields, Record<string, string>]>([
        ['the usual name', { 'Pulse Update': 'Yes', 'Pulse Last Updated': STAMP, 'Pulse Review Warning': WARNING }, {}],
        ['a name the author mapped', { Progress: 'Yes' }, { Progress: 'Pulse Update' }],
        ['a mapped name and older ones', { Progress: STAMP, 'Beats Update': 'Yes', 'pulse update': '' }, { Progress: 'Pulse Update' }],
    ])('puts back everything it changed: %s', async (_what, fields, mappings) => {
        const before: Fields = { Class: 'Scene', Synopsis: 'Mine', previousSceneAnalysis: ['1 A / Old'], currentSceneAnalysis: ['1 B / Tighten'], ...fields };
        const lines = { previousSceneAnalysis: [], currentSceneAnalysis: ['1 C / New'], nextSceneAnalysis: [] };
        const { after, copy, result } = await changeScene(before, mappings, (plugin, file) => updateSceneAnalysis({} as never, file, lines, plugin, 'Claude Opus 5.6 API')); // SAFE: a run's write reads nothing from the vault itself
        expect(result).toBe(true);
        expect(after.currentSceneAnalysis).toEqual(['1 C / New']);
        expect({ ...after, ...copy?.fields }).toMatchObject(before);
        expect(copy?.fields).toMatchObject(fields);
        expect(copy?.fields).not.toHaveProperty('Synopsis');
    });
});

describe('the recovery copy of a Pulse purge', () => {
    it.each<[string, Fields, Record<string, string>]>([
        ['the usual names', { 'Pulse Update': STAMP, 'Pulse Last Updated': STAMP, 'Beats Last Updated': STAMP }, {}],
        ['a name the author mapped', { Progress: STAMP }, { Progress: 'Pulse Update' }],
        ['other spellings', { 'pulse update': STAMP, 'beats-update': STAMP, 'pulse review warning': WARNING, 'Pulse-Review-Warning': WARNING }, {}],
        ['a name mapped to another field, which stays', { 'Pulse Update': STAMP, 'Review Update': STAMP }, { 'Pulse Update': 'Status' }],
    ])('puts back everything it changed: %s', async (_what, fields, mappings) => {
        const before: Fields = { Class: 'Scene', Synopsis: 'Mine', currentSceneAnalysis: ['1 B / Tighten'], nextSceneAnalysis: ['2 A / Good'], ...fields };
        const { after, copy, result } = await purge(before, mappings);
        expect(result.purgedCount).toBe(1);
        expect(after).not.toEqual(before);
        expect(copy?.path).toBe('Book/1.md');
        // Restoring: each property in the copy goes back into the note.
        expect({ ...after, ...copy?.fields }).toEqual(before);
        expect(copy?.fields).not.toHaveProperty('Synopsis');
    });

    it('makes no copy when there is nothing to purge', async () => {
        const { after, copy, result } = await purge({ Class: 'Scene', 'Pulse Update': 'Yes' }, {});
        expect(after).toEqual({ Class: 'Scene', 'Pulse Update': 'Yes' });
        expect(copy).toBeUndefined();
        expect(result).toEqual({ purgedCount: 0, snapshotPath: null });
    });
});

describe('the old Pulse fields', () => {
    const OLD = ['Pulse Last Updated', 'Beats Last Updated', 'Pulse Review Warning', 'pulse-review-warning'];
    const refresh = (before: Fields, mappings: Record<string, string>) => changeScene(before, mappings, (plugin, file) =>
        updateSceneAnalysis({} as never, file, { previousSceneAnalysis: [], currentSceneAnalysis: ['1 C / New'], nextSceneAnalysis: [] }, plugin, 'Claude Opus 5.6 API')); // SAFE: a run's write reads nothing from the vault itself

    it.each(OLD)('stay when they hold the author\'s words, or a name the author mapped: %s', async name => {
        for (const change of [refresh, purge]) {
            const analysis = { Class: 'Scene', currentSceneAnalysis: ['1 B / Tighten'] };
            expect((await change({ ...analysis, [name]: 'Redo by Friday' }, {})).after).toMatchObject({ [name]: 'Redo by Friday' });
            expect((await change({ ...analysis, [name]: 'Redo by Friday' }, { [name]: 'Pulse Update' })).after).toMatchObject({ [name]: 'Redo by Friday' });
            for (const value of [STAMP, WARNING]) expect((await change({ ...analysis, [name]: value }, { [name]: 'Status' })).after).toMatchObject({ [name]: value });
        }
    });

    it('a review warning is never written over the author\'s words, nor in a name they mapped', async () => {
        const warn = (before: Fields, mappings: Record<string, string>) => changeScene(before, mappings, (plugin, file) => setSceneAnalysisReviewWarning({} as never, file, plugin, WARNING)); // SAFE: the warning reads nothing from the vault itself
        for (const [before, mappings] of [[{ 'Pulse Review Warning': 'Redo by Friday' }, {}], [{ Class: 'Scene' }, { 'Pulse Review Warning': 'Status' }]] as Array<[Fields, Record<string, string>]>) {
            expect((await warn(before, mappings)).after).toEqual(before);
        }
        const words = await warn({ 'pulse review warning': 'Redo by Friday' }, {});
        expect(words.after).toEqual({ 'pulse review warning': 'Redo by Friday' });
        expect(words.result).toBe(false);
        expect((await warn({ 'pulse review warning': WARNING }, {})).after).toEqual({ 'Pulse Review Warning': WARNING });
    });

    it.each(['Pulse Last Updated', 'Beats Last Updated', 'beats last updated'])('go when they hold a stamp, which the recovery copy keeps: %s', async name => {
        const before = { Class: 'Scene', currentSceneAnalysis: ['1 B / Tighten'], [name]: STAMP };
        for (const change of [refresh, purge]) {
            const { after, copy } = await change(before, {});
            expect(after).not.toHaveProperty(name);
            expect(copy?.fields).toMatchObject({ [name]: STAMP });
        }
    });
});

describe('an analysis field whose name the author mapped', () => {
    const LINES = { previousSceneAnalysis: ['1 A / Old'], currentSceneAnalysis: ['1 B / Tighten'], nextSceneAnalysis: ['2 A / Good'] };

    it.each(Object.keys(LINES))('%s holding the author\'s words is no saved Pulse: after a purge the scene is there to run again', async name => {
        const before: Fields = { Class: 'Scene', Status: 'Complete', Words: 900, ...LINES, [name]: 'Redo by Friday' };
        for (const mapped of [name, name.toUpperCase()]) {
            const mappings = { [mapped]: 'Pulse Update' };
            /** The scenes an unprocessed run takes, read from the note's file, and how many it says there are. */
            const waiting = async (note: Fields) => {
                const vault = { getMarkdownFiles: () => [{ path: 'Book/1.md', name: '1.md', basename: '1' }], read: async () => `---\n${stringify(note)}---\nBody` } as never; // SAFE: only what a count reads
                const plugin = { settings: { sourcePath: 'Book', enableCustomMetadataMapping: true, frontmatterMappings: mappings } } as never; // SAFE: only what a count reads
                return [await pulseScenePaths(plugin, vault, 'unprocessed'), await calculateFlaggedCount(plugin, vault, 'unprocessed')];
            };
            expect(await waiting(before)).toEqual([[], 0]);
            const { after } = await purge(before, mappings);
            expect(after[name]).toBe('Redo by Friday');
            expect(await waiting(after)).toEqual([['Book/1.md'], 1]);
        }
    });

    it.each(Object.keys(LINES) as Array<keyof typeof LINES>)('%s is not removed by a purge, nor written or removed by a run', async name => {
        for (const field of ['Pulse Update', 'Status']) {
            const before: Fields = { Class: 'Scene', ...LINES, [name]: 'Redo by Friday' };
            const { [name]: _taken, ...others } = LINES;
            const purged = (await purge(before, { [name]: field })).after;
            expect(purged[name]).toBe('Redo by Friday');
            for (const other of Object.keys(others)) expect(purged).not.toHaveProperty(other);

            const run = (lines: typeof LINES) => changeScene(before, { [name]: field }, (plugin, file) => updateSceneAnalysis({} as never, file, lines, plugin, 'Claude Opus 5.6 API')); // SAFE: a run's write reads nothing from the vault itself
            // Its lines have nowhere to go: nothing is written, and the scene is reported as failed.
            vi.spyOn(console, 'error').mockImplementationOnce(() => {});
            const failed = await run(LINES);
            expect([failed.result, failed.after, failed.copy]).toEqual([false, before, undefined]);
            const saved = await run({ ...LINES, [name]: [] });
            expect(saved.result).toBe(true);
            expect(saved.after).toMatchObject({ ...others, [name]: 'Redo by Friday' });
        }
    });
});

it.each(['', ' and the original was flagged again', ' and another model ran in that minute'])('purges a scene and its copy in either order, when the exact stamps are saved%s', async since => {
    const stamp = 'Dec 12, 2026, 9:00 AM by Local model my-novel-model';
    for (const order of [['a.md', 'b.md'], ['b.md', 'a.md']]) {
        const notes: Record<string, Fields> = { 'a.md': { 'Pulse Update': since.includes('flagged') ? 'Yes' : since ? stamp.replace('my-novel', 'another') : stamp }, 'b.md': { 'Pulse Update': stamp } };
        const plugin = {
            settings: { pulseStamps: [stamp, stamp.replace('my-novel', 'another')], aiUpdateTimestamps: { 'a.md': { pulseUpdated: new Date(2026, 11, 12, 9, 0, 20).toISOString() } } },
            app: { vault: { getAbstractFileByPath: () => null, getFileByPath: () => null, createFolder: async () => undefined, create: async () => undefined, adapter: { exists: async () => true } }, metadataCache: { getFileCache: (file: TFile) => ({ frontmatter: notes[file.path] }) },
                fileManager: { processFrontMatter: async (file: TFile, change: (fm: Fields) => void) => change(notes[file.path]) } },
        } as unknown as RadialTimelinePlugin; // SAFE: only what a purge reads
        readStampsFrom(() => plugin.settings);
        const { purgedCount } = await purgeScenesBeats(plugin, {} as never, order.map(path => ({ file: { path } } as SceneData))); // SAFE: a purge reads only the scene's file
        readStampsFrom(() => ({}));
        const flagged = since.includes('flagged');
        expect(purgedCount).toBe(flagged ? 1 : 2);
        expect(plugin.settings.aiUpdateTimestamps?.['a.md']?.pulseUpdated).toBeUndefined();
        expect(plugin.settings.pulseStamps).toContain(stamp);
        expect(notes).toEqual({ 'a.md': { 'Pulse Update': flagged ? 'Yes' : null }, 'b.md': { 'Pulse Update': null } });
    }
});
