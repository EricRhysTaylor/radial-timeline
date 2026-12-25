import { describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import type { TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { setSceneAnalysisReviewWarning, updateSceneAnalysis } from './FileUpdater';
import { purgeScenesBeats } from './Maintenance';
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
        expect((await warn({ 'pulse review warning': WARNING }, {})).after).toEqual({ 'Pulse Review Warning': WARNING });
    });

    it('go when they hold a stamp', async () => {
        const before = { Class: 'Scene', currentSceneAnalysis: ['1 B / Tighten'], 'Pulse Last Updated': STAMP };
        for (const change of [refresh, purge]) expect((await change(before, {})).after).not.toHaveProperty('Pulse Last Updated');
    });
});
