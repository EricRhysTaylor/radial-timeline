import { describe, expect, it, vi } from 'vitest';
import type { TFile, Vault } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import {
    clearPulseUpdated,
    hasBeenProcessedForBeats,
    getPulseUpdateFlag,
    recordPulseUpdated
} from './data';
import { isPulseStamp, pulseStamp } from '../utils/pulseUpdate';
import { normalizeFrontmatterKeys } from '../utils/frontmatter';
import { normalizeBooleanValue } from '../utils/sceneHelpers';
import { updateSceneAnalysis } from './FileUpdater';
import { purgePulseFields } from './Maintenance';
import { BUILTIN_MODELS } from '../ai/registry/builtinModels';
import LOCAL_MODELS from '../../scripts/models/local-models.json';

vi.mock('../utils/logVaultOps', () => ({ snapshotFrontmatterFields: vi.fn(async () => null) }));

const noon = new Date(2026, 11, 12, 12, 0, 0);

describe('Pulse update time', () => {
    it('is kept in the plugin settings as an ISO time, beside the Summary times', () => {
        const settings = { aiUpdateTimestamps: { 'a.md': { summaryUpdated: '2026-12-01T00:00:00.000Z' } } };
        recordPulseUpdated(settings, 'a.md', noon);
        expect(settings.aiUpdateTimestamps['a.md']).toEqual({
            summaryUpdated: '2026-12-01T00:00:00.000Z',
            pulseUpdated: noon.toISOString()
        });
    });

    it('is forgotten when the scene is purged, and the Summary time is kept', () => {
        const settings = { aiUpdateTimestamps: { 'a.md': { summaryUpdated: 'x', pulseUpdated: noon.toISOString() } } };
        clearPulseUpdated(settings, 'a.md');
        expect(settings.aiUpdateTimestamps['a.md']).toEqual({ summaryUpdated: 'x' });
    });
});

describe('a scene that has Pulse', () => {
    it('is one with saved analysis, whenever it was written', () => {
        expect(hasBeenProcessedForBeats({ currentSceneAnalysis: ['24 B / Tighten'] })).toBe(true);
        expect(hasBeenProcessedForBeats({ 'Pulse Update': 'Dec 1, 2026, 9:00 AM by Claude Opus 5.6 API' })).toBe(false);
        expect(hasBeenProcessedForBeats({})).toBe(false);
    });
});

describe('saving a Pulse', () => {
    function setup(frontmatter: Record<string, unknown>) {
        const plugin = {
            settings: {},
            app: { fileManager: { processFrontMatter: vi.fn(async (_file: TFile, fn: (fm: Record<string, unknown>) => void) => fn(frontmatter)) } }
        } as unknown as RadialTimelinePlugin;
        return { plugin, file: { path: 'Book/24 Scene.md' } as TFile };
    }
    const lines = {
        previousSceneAnalysis: ['23 Echo + / Sets up the rescue'],
        currentSceneAnalysis: ['24 B / Tighten pacing', 'Pressure + / Escalates'],
        nextSceneAnalysis: []
    };

    it('writes the lines as lists and replaces the flag with a stamp', async () => {
        const frontmatter: Record<string, unknown> = { 'Pulse Update': 'Yes', nextSceneAnalysis: ['old'], 'Pulse Review Warning': 'old' };
        const { plugin, file } = setup(frontmatter);
        expect(await updateSceneAnalysis({} as Vault, file, lines, plugin, 'Claude Opus 5.6 API')).toBe(true);
        expect(frontmatter.previousSceneAnalysis).toEqual(lines.previousSceneAnalysis);
        expect(frontmatter.currentSceneAnalysis).toEqual(lines.currentSceneAnalysis);
        expect(frontmatter).not.toHaveProperty('nextSceneAnalysis');
        expect(frontmatter).not.toHaveProperty('Pulse Review Warning');
        expect(isPulseStamp(frontmatter['Pulse Update'])).toBe(true);
        expect(String(frontmatter['Pulse Update']).endsWith(' by Claude Opus 5.6 API')).toBe(true);
    });

    it('leaves a similarly named property that holds the author\'s words, and stamps Pulse Update', async () => {
        const frontmatter: Record<string, unknown> = { 'Review Update': 'Sam read it, fix the ending', 'Beats Update': 'Yes' };
        const { plugin, file } = setup(frontmatter);
        expect(await updateSceneAnalysis({} as Vault, file, lines, plugin, 'Claude Opus 5.6 API')).toBe(true);
        expect(frontmatter['Review Update']).toBe('Sam read it, fix the ending');
        expect(isPulseStamp(frontmatter['Pulse Update'])).toBe(true);
        expect(frontmatter).not.toHaveProperty('Beats Update');
    });

    it.each([
        ['Pulse Update', { 'Pulse Update': 'Redo by Friday' }],
        ['pulse update', { 'pulse update': 'Redo by Friday' }],
        ['Pulse Update', { 'Pulse Update': ['Sam', 'Ana'] }],
    ])('leaves the author\'s words in %s itself: the lines are saved, with no stamp', async (_key, before) => {
        const frontmatter: Record<string, unknown> = { ...before };
        const { plugin, file } = setup(frontmatter);
        const recordRun = vi.fn(async (..._args: unknown[]) => undefined);
        Object.assign(plugin, { pulsePassages: { recordRun } });
        expect(await updateSceneAnalysis({} as Vault, file, lines, plugin, 'Claude Opus 5.6 API', undefined, {} as never)).toBe(true);
        expect(frontmatter).toEqual({ ...before, previousSceneAnalysis: lines.previousSceneAnalysis, currentSceneAnalysis: lines.currentSceneAnalysis });
        // The passage links are checked against what the note says.
        expect(recordRun.mock.calls[0][2]).toEqual(getPulseUpdateFlag(normalizeFrontmatterKeys(frontmatter)));
        // It has Pulse and is not flagged, so neither kind of run picks it again.
        expect(hasBeenProcessedForBeats(frontmatter)).toBe(true);
        expect(normalizeBooleanValue(getPulseUpdateFlag(normalizeFrontmatterKeys(frontmatter)))).toBe(false);
        expect(plugin.settings.aiUpdateTimestamps?.[file.path]?.pulseUpdated).toBeTruthy();
        // Purge takes the lines and leaves the words.
        purgePulseFields(frontmatter);
        expect(frontmatter).toEqual(before);
    });

    it('keeps the author\'s words beside an existing Pulse Update', async () => {
        const frontmatter: Record<string, unknown> = { 'Pulse Update': 'Yes', 'beats_update': 'Redo by Friday' };
        const { plugin, file } = setup(frontmatter);
        await updateSceneAnalysis({} as Vault, file, lines, plugin, 'Claude Opus 5.6 API');
        expect(frontmatter['beats_update']).toBe('Redo by Friday');
        expect(isPulseStamp(frontmatter['Pulse Update'])).toBe(true);
    });

    it('reads the stamp and a later flag, not the author\'s words under an older name', async () => {
        // The author's property comes first in the note, as it does once a run adds Pulse Update.
        const frontmatter: Record<string, unknown> = { 'Review Update': 'Sam read it, fix the ending', 'Beats Update': 'Yes' };
        const { plugin, file } = setup(frontmatter);
        expect(getPulseUpdateFlag(normalizeFrontmatterKeys(frontmatter))).toBe('Yes');
        await updateSceneAnalysis({} as Vault, file, lines, plugin, 'Claude Opus 5.6 API');
        expect(getPulseUpdateFlag(normalizeFrontmatterKeys(frontmatter))).toBe(frontmatter['Pulse Update']);
        // Flag Triplet Pulse writes this.
        frontmatter['Pulse Update'] = 'Yes';
        const normalized = normalizeFrontmatterKeys(frontmatter);
        expect(normalized['Pulse Update']).toBe('Yes');
        expect(getPulseUpdateFlag(normalized)).toBe('Yes');
        expect(normalized['Review Update']).toBe('Sam read it, fix the ending');
    });

    it('never reads words under an older name as Pulse Update', () => {
        const normalized = normalizeFrontmatterKeys({ 'beats_update': 'Redo by Friday' });
        expect(normalized).toEqual({ 'beats_update': 'Redo by Friday' });
        expect(getPulseUpdateFlag(normalized)).toBeUndefined();
        expect(normalizeFrontmatterKeys({ 'beats_update': 'Yes' })).toEqual({ 'Pulse Update': 'Yes' });
    });

    it('still replaces an old flag under its old name', async () => {
        const frontmatter: Record<string, unknown> = { 'Beats Update': 'Yes', 'Review Update': null };
        const { plugin, file } = setup(frontmatter);
        await updateSceneAnalysis({} as Vault, file, lines, plugin, 'Claude Opus 5.6 API');
        expect(isPulseStamp(frontmatter['Beats Update'])).toBe(true);
        expect(frontmatter).not.toHaveProperty('Pulse Update');
        expect(frontmatter).not.toHaveProperty('Review Update');
    });

    it('records the write time independently of the language of the stamp', async () => {
        const { plugin, file } = setup({});
        await updateSceneAnalysis({} as Vault, file, lines, plugin, 'Claude Opus 5.6 API');
        expect(Date.parse(plugin.settings.aiUpdateTimestamps?.[file.path]?.pulseUpdated ?? '')).toBeGreaterThan(0);
    });

    it('records no time when the note could not be written', async () => {
        const { plugin, file } = setup({});
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.mocked(plugin.app.fileManager.processFrontMatter).mockRejectedValue(new Error('disk full'));
        expect(await updateSceneAnalysis({} as Vault, file, lines, plugin, 'Claude Opus 5.6 API')).toBe(false);
        expect(plugin.settings.aiUpdateTimestamps?.[file.path]?.pulseUpdated).toBeUndefined();
    });
});

/** One of each form some version of the plugin has written after "by". */
const MODELS = [
    'Claude Opus 5.6 API', 'GPT-6.2 Astra API', 'GPT-6 (snapshot) API', 'Gemini 4 Carbon API', 'Gemini 3.1 Pro Preview (via latest) API',
    'Claude 3 5 Sonnet 20240620 API', 'Local model qwen3:80b', 'Local model muse-glimmer-1.5:30b', 'claude-sonnet-4-5-20250929', 'claude-opus-5', 'gpt-4.1', 'gpt-4o-mini',
    'o4-mini', 'gemini-2.5-pro', 'gemini-pro-latest', 'models/gemini-2.5-pro', 'llama3', 'qwen3:80b', 'qwen/qwen3-30b', 'local-model', 'Claude Sonnet 4.5',
    'GPT-5.4 Pro (2026-03-05)', 'Claude app · Opus 5.5', 'Codex app · GPT-6.1 Sol', 'local agent', null,
    'Local model /Users/ana/My Models/qwen3.gguf', 'Local model /Users/ana@home/models/Qwen 3', 'Local model C:\\AI Models\\llama 3', 'Local model my-novel-model:8b', 'Local model my-novel-model:latest', 'Local model qwen@q4_k_m'
];

describe('purging a scene\'s Pulse', () => {
    it('removes the analysis and clears the stamp a run left in Pulse Update', () => {
        const frontmatter: Record<string, unknown> = {
            Synopsis: 'Kept',
            previousSceneAnalysis: ['a'], currentSceneAnalysis: ['b'], nextSceneAnalysis: ['c'],
            'Pulse Last Updated': 'Nov 2, 2026, 9:00 AM by claude-opus-5', 'Pulse Update': 'Dec 12, 2026, 9:00 AM by Claude Opus 5.6 API'
        };
        expect(purgePulseFields(frontmatter)).toBe(true);
        expect(frontmatter).toEqual({ Synopsis: 'Kept', 'Pulse Update': null });
    });

    it.each(['Yes', true, false, null, ''])('leaves the author\'s own Pulse Update flag (%s) as it is', flag => {
        const frontmatter: Record<string, unknown> = { 'Pulse Update': flag, currentSceneAnalysis: ['b'] };
        expect(purgePulseFields(frontmatter)).toBe(true);
        expect(frontmatter).toEqual({ 'Pulse Update': flag });
    });

    it.each(['claude2@example.com', 'claude-2@example.com', 'gemini3@mail.com', 'gpt-5.example.com', 'sam/claude-3', 'Claude Monet 4', 'Local model sam@example.com', 'claude-3-sam', 'phi4 and me', 'o3-sam', 'Claude Sam · Opus 5.5'])('takes "%s" after "by" for the author\'s', name => {
        expect(isPulseStamp(`Dec 12, 2026, 9:00 AM by ${name}`)).toBe(false);
    });

    it.each(['claude-3-5-sonnet-20241022', 'claude-opus-4-5-20251101', 'claude-3-opus-latest', 'chatgpt-4o-latest', 'gpt-5.2-pro-2025-12-11', 'gemini-3-pro-preview', 'llama3.1:8b-instruct-q4_K_M', 'qwen2.5-coder:14b', 'mistral:latest', 'mlx-community/Qwen3-30B-A3B-4bit', 'gemma-3n-e4b-it', 'deepseek-r1:32b', 'gpt-oss:20b', 'phi3.5', 'command-r-plus:104b', 'o3-mini-2025-01-31', ...BUILTIN_MODELS.map(model => `${model.label} API`)])('knows the model %s', name => {
        expect(isPulseStamp(`Dec 12, 2026, 9:00 AM by ${name}`)).toBe(true);
    });

    it.each(['/Users/ana/My Models/qwen3.gguf', '~/My Models/Qwen3-30B', 'C:\\AI Models\\llama 3.gguf', 'Qwen3 30B Instruct', 'My qwen3.gguf'])('knows a local model whose ID an earlier version wrote with spaces: %s', id => {
        expect(isPulseStamp(`Dec 12, 2026, 9:00 AM by Local model ${id}`)).toBe(true);
    });

    it.each(['qwen3:80b redo the end', 'qwen3.gguf but redo', '/Users/ana/My Models/qwen3.gguf but redo', '/Users/ana/My Models/qwen3 redo the end', '/Users/ana/qwen3.gguf see /notes/2', '/Users/ana/My\u00a0Models/qwen3.gguf but redo', 'My\u00a0Model but redo',
        'qwen3:80b—redo', 'qwen3:80b-redo', 'qwen3:80b,redo', 'qwen3:80b;redo', 'qwen3:80b_redo', 'qwen3:80b/redo', 'qwen3:80b(redo)', 'qwen3:80b.Redo', 'qwen3:80b–see-notes-2', 'qwen3:80b,redo/gemma3', 'qwen3-redo', 'my-novel-model:8b-redo', 'qwen3.gguf—redo', 'qwen3.gguf-redo', 'qwen3:80b,like-gemma3.gguf', '/Users/ana/qwen3.gguf-redo', '/Users/ana/models/qwen3—redo',
        // A name that can't be told from words.
        'My Favourite Model', 'my-novel-model', 'C:\\AI Models\\My Model'])('leaves words the author added after a local model: %s', id => {
        expect(isPulseStamp(`Dec 12, 2026, 9:00 AM by Local model ${id}`)).toBe(false);
    });

    it('knows every local model the plugin recommends, by each of its names', () => {
        for (const { get } of LOCAL_MODELS.models as Array<{ get: Record<string, string> }>) for (const id of Object.values(get)) {
            expect(isPulseStamp(`Dec 12, 2026, 9:00 AM by Local model ${id}`), id).toBe(true);
        }
    });

    it('reads a model ID of 100,000 characters at once', () => {
        const digits = '1'.repeat(100_000);
        const started = performance.now();
        for (const id of [`gpt-${digits}!`, `gpt-${'1-'.repeat(50_000)}!`, `gpt-${'1.'.repeat(50_000)}!`, `qwen-q4${'_k'.repeat(50_000)}!`, `Local model ${digits}@!`, `Local model ${'a '.repeat(50_000)}`, `Local model /${'a/'.repeat(50_000)} `, `Claude Opus ${digits}!`, `GPT-5${' Pro'.repeat(25_000)}!`, `o3${'-mini'.repeat(20_000)}!`]) {
            expect(isPulseStamp(`Dec 12, 2026, 9:00 AM by ${id}`)).toBe(false);
        }
        expect(isPulseStamp(`Dec 12, 2026, 9:00 AM by gpt-${digits}`)).toBe(true);
        expect(performance.now() - started).toBeLessThan(1000);
    });

    it.each(['Redo by Friday', 'Rewritten by Sam in 2026', 'Read by Ana at 9:30', 'Moved 12.12.2026 by Sam', '2026-12-12 10:30 second rewrite by Sam', 'Revised 2026-12-12 10:30 by Sam', '2026-12-12 10:30 by Sam', 'Dec 12, 2026, 9:00 AM by Sam', 'Dec 12, 2026, 9:00 AM by Sam needs another rewrite', 'Dec 12, 2026, 9:00 AM by Claude', 'Dec 12, 2026, 9:00 AM by Claude Opus 5.6 needs another rewrite', 'Dec 12, 2026, 9:00 AM by GPT-5 Sam', 'Revised Dec 12, 2026, 9:00 AM by Sam', 'Dec 12, 2026, 9:00 AM, read by Sam', 'Dec 12, 2026, 9:00 AM by Claude Opus 5.6 API, redo the end', 'Dec 12, 2026, 9:00 AM by Claude Opus 5.6 API but redo'])('leaves the author\'s own words (%s)', words => {
        const frontmatter: Record<string, unknown> = { 'Pulse Update': words, 'Review Update': words, currentSceneAnalysis: ['b'] };
        expect(purgePulseFields(frontmatter)).toBe(true);
        expect(frontmatter).toEqual({ 'Pulse Update': words, 'Review Update': words });
    });

    it.each(['en-US', 'en-GB', 'fr', 'fr-CA', 'de', 'es', 'es-MX', 'pt-BR', 'it', 'fi', 'da', 'bg', 'cs', 'pl', 'ru', 'uk', 'tr', 'ja', 'zh-CN', 'zh-TW', 'ko', 'th', 'vi', 'hi', 'ar-EG', 'fa', 'he'])('knows the stamp a run writes in %s', locale => {
        for (let month = 0; month < 12; month++) for (const [day, hour] of [[1, 0], [9, 7], [30, 12], [18, 13], [27, 23]]) {
            for (const model of MODELS) {
                const stamp = pulseStamp(new Date(2026, month, day, hour, 45), model, locale);
                expect(isPulseStamp(stamp), stamp).toBe(true);
                expect(isPulseStamp(`Revised ${stamp}`), stamp).toBe(false);
            }
        }
    });

    it('reports nothing purged for a scene with no Pulse', () => {
        const frontmatter: Record<string, unknown> = { 'Pulse Update': 'Yes', Synopsis: 'Kept' };
        expect(purgePulseFields(frontmatter)).toBe(false);
        expect(frontmatter).toEqual({ 'Pulse Update': 'Yes', Synopsis: 'Kept' });
    });
});
