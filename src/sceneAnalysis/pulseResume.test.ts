import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TFile, Vault } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import {
    clearPulseUpdated,
    hasBeenProcessedForBeats,
    getPulseUpdateFlag,
    recordPulseUpdated
} from './data';
import { flagPulseUpdate, isPulseStamp, pulseStamp, readStampsFrom } from '../utils/pulseUpdate';
import { normalizeFrontmatterKeys } from '../utils/frontmatter';
import { normalizeBooleanValue } from '../utils/sceneHelpers';
import { updateSceneAnalysis } from './FileUpdater';
import { LOCAL_LLM_REVIEW_WARNING } from './safeWritePolicy';
import { purgePulseFields } from './Maintenance';
import { BUILTIN_MODELS } from '../ai/registry/builtinModels';
import LOCAL_MODELS from '../../scripts/models/local-models.json';

vi.mock('../utils/logVaultOps', () => ({ snapshotFrontmatterFields: vi.fn(async () => null) }));

afterEach(() => readStampsFrom(() => ({})));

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
        for (const name of ['Pulse Last Updated', 'Beats Last Updated']) {
            expect(hasBeenProcessedForBeats({ [name]: 'Nov 2, 2026, 9:00 AM by claude-opus-5-5' })).toBe(true);
            expect(hasBeenProcessedForBeats({ [name]: 'Yes' })).toBe(true);
            for (const words of ['Redo by Friday', ['Sam', 'Ana'], null]) expect(hasBeenProcessedForBeats({ [name]: words })).toBe(false);
        }
        expect(hasBeenProcessedForBeats({ 'Pulse Last Updated': 'Redo by Friday', 'Beats Last Updated': 'Nov 2, 2026, 9:00 AM by claude-opus-5-5' })).toBe(true);
        // Read from a note with both old names, the stamp counts whichever comes first, and a flag before words.
        for (const real of ['Nov 2, 2026, 9:00 AM by claude-opus-5-5', 'Yes']) for (const words of ['Redo by Friday', null]) {
            for (const note of [{ 'Pulse Last Updated': words, 'Beats Last Updated': real }, { 'Beats Last Updated': words, 'Pulse Last Updated': real }]) {
                const read = normalizeFrontmatterKeys(note);
                expect(read).toEqual({ 'Pulse Last Updated': real });
                expect(hasBeenProcessedForBeats(read)).toBe(true);
            }
        }
        // A name the author mapped is read as their field.
        for (const name of ['currentSceneAnalysis', 'Pulse Last Updated']) {
            const read = normalizeFrontmatterKeys({ [name]: 'Yes' }, { [name]: 'Status' });
            expect(hasBeenProcessedForBeats(read)).toBe(false);
        }
    });
});

describe('saving a Pulse', () => {
    function setup(frontmatter: Record<string, unknown>) {
        const plugin = {
            settings: {},
            app: { fileManager: { processFrontMatter: vi.fn(async (_file: TFile, fn: (fm: Record<string, unknown>) => void) => fn(frontmatter)) } }
        } as unknown as RadialTimelinePlugin;
        readStampsFrom(() => plugin.settings);
        return { plugin, file: { path: 'Book/24 Scene.md' } as TFile };
    }
    const lines = {
        previousSceneAnalysis: ['23 Echo + / Sets up the rescue'],
        currentSceneAnalysis: ['24 B / Tighten pacing', 'Pressure + / Escalates'],
        nextSceneAnalysis: []
    };

    it('writes the lines as lists and replaces the flag with a stamp', async () => {
        const frontmatter: Record<string, unknown> = { 'Pulse Update': 'Yes', nextSceneAnalysis: ['old'], 'Pulse Review Warning': LOCAL_LLM_REVIEW_WARNING };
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

    it.each(['Pulse Update', 'Beats Update'])('knows its own stamp in %s from any model: run, flag again, run, purge', async name => {
        for (const model of ['ibm/granite-4-h-tiny', 'my-novel-model', 'My Favourite Model', 'mistral']) {
            const frontmatter: Record<string, unknown> = { [name]: 'Yes' };
            const { plugin, file } = setup(frontmatter);
            const recordRun = vi.fn(async (..._args: unknown[]) => undefined);
            Object.assign(plugin, { pulsePassages: { recordRun } });
            const run = () => updateSceneAnalysis({} as Vault, file, lines, plugin, `Local model ${model}`, undefined, {} as never);
            await run();
            const stamp = String(frontmatter[name]);
            expect(stamp.endsWith(` by Local model ${model}`)).toBe(true);
            expect(plugin.settings.pulseStamps).toEqual([stamp]);
            expect(recordRun.mock.calls[0][2]).toBe(stamp);
            expect(flagPulseUpdate(frontmatter)).toBe('flagged');
            expect(frontmatter[name]).toBe('Yes');
            await run();
            expect(isPulseStamp(frontmatter[name])).toBe(true);
            // A run over a stamp, with no flag between.
            await run();
            expect(isPulseStamp(frontmatter[name])).toBe(true);
            purgePulseFields(frontmatter);
            expect(frontmatter).toEqual({ [name]: null });
        }
    });

    it('knows a stamp in a copy or a renamed scene after the original ran again or was purged', async () => {
        const frontmatter: Record<string, unknown> = {};
        const { plugin, file } = setup(frontmatter);
        vi.useFakeTimers({ now: noon });
        try {
            await updateSceneAnalysis({} as Vault, file, lines, plugin, 'Local model my-novel-model');
            const copy = { ...frontmatter };
            vi.setSystemTime(new Date(2026, 11, 13, 9, 0));
            await updateSceneAnalysis({} as Vault, file, lines, plugin, 'Local model another-model');
            clearPulseUpdated(plugin.settings, file.path);
            expect(plugin.settings.pulseStamps).toHaveLength(2);
            for (const note of [copy, frontmatter]) {
                purgePulseFields(note);
                expect(note).toEqual({ 'Pulse Update': null });
            }
        } finally { vi.useRealTimers(); }
    });

    describe('a stamp from before the texts were saved, by a local model the plugin doesn\'t know', () => {
        const at = new Date(2026, 11, 12, 9, 0, 30);
        const before = (pulseUpdated = at) => ({ aiUpdateTimestamps: { 'Book/1.md': { pulseUpdated: pulseUpdated.toISOString() } }, pulseStamps: undefined as string[] | undefined });

        it.each(['en-US', 'de', 'ja', 'ar-EG'])('is the plugin\'s when a run wrote at its date and minute (%s)', locale => {
            const stamp = pulseStamp(at, 'Local model my-novel-model', locale);
            readStampsFrom(() => before());
            expect(isPulseStamp(stamp)).toBe(true);
            readStampsFrom(() => before(new Date(2026, 11, 12, 9, 1, 0)));
            expect(isPulseStamp(stamp)).toBe(false);
        });

        it.each(['my-novel-model redo the end', 'my-novel-model, redo', 'my-novel-model\u2014redo'])('is the author\'s with words after it: %s', model => {
            readStampsFrom(() => before());
            expect(isPulseStamp(pulseStamp(at, `Local model ${model}`))).toBe(false);
            expect(isPulseStamp(pulseStamp(at, 'Sam'))).toBe(false);
        });

        const PATHS = ['/Users/ana/My Models/qwen3.gguf', '~/My Models/qwen3 8b.Q4_K_M.gguf', 'C:\\Models\\My qwen3.gguf', 'd:/models/llama.bin', '/m/Qwen3.gguf/model-00001-of-00002.safetensors'];
        it.each(PATHS)('may name the model by its file: %s', path => {
            const stamp = pulseStamp(at, `Local model ${path}`);
            readStampsFrom(() => ({ ...before(), ...ANOTHER_MODEL }));
            expect(isPulseStamp(stamp)).toBe(true);
            for (const added of [' redo', ', redo', ' redo.gguf', '-redo', '\nredo']) expect(isPulseStamp(`${stamp}${added}`), added).toBe(false);
            readStampsFrom(() => ({ ...before(new Date(2026, 11, 12, 9, 1, 0)), ...ANOTHER_MODEL }));
            expect(isPulseStamp(stamp)).toBe(false);
        });

        it.each(['My Models/qwen3.gguf', '/Users/ana/redo the end', '/Users/ana/My notes.md', 'see /Models/qwen3.gguf'])('is the author\'s when that is no model file\'s path: %s', path => {
            readStampsFrom(() => before());
            expect(isPulseStamp(pulseStamp(at, `Local model ${path}`))).toBe(false);
        });

        it('counts only by its exact text once that is saved', () => {
            const stamp = pulseStamp(at, 'Local model my-novel-model');
            readStampsFrom(() => ({ ...before(), pulseStamps: [stamp] }));
            expect(isPulseStamp(stamp)).toBe(true);
            expect(isPulseStamp(`${stamp}-redo`)).toBe(false);
        });

        it('is replaced by a run, and its text kept for a copy', async () => {
            const stamp = pulseStamp(at, 'Local model my-novel-model');
            const frontmatter: Record<string, unknown> = { 'Pulse Update': stamp };
            const { plugin, file } = setup(frontmatter);
            plugin.settings.aiUpdateTimestamps = { [file.path]: { pulseUpdated: at.toISOString() } };
            await updateSceneAnalysis({} as Vault, file, lines, plugin, 'Claude Opus 5.6 API');
            expect(plugin.settings.pulseStamps).toEqual([stamp, frontmatter['Pulse Update']]);
            expect(isPulseStamp(stamp)).toBe(true);
        });
    });

    it('formats each run\'s time once per language, however many scenes are checked', () => {
        const runs = Object.fromEntries(Array.from({ length: 1000 }, (_v, i) => [`${i}.md`, { pulseUpdated: new Date(2026, 11, 12, 9, i).toISOString() }]));
        readStampsFrom(() => ({ aiUpdateTimestamps: runs }));
        const format = vi.spyOn(Date.prototype, 'toLocaleString');
        const check = () => { for (let i = 0; i < 100; i++) expect(isPulseStamp(`Dec 12, 2025, 9:00 AM by Local model my-model-${i}`)).toBe(false); };
        check();
        expect(format).toHaveBeenCalled();
        format.mockClear();
        check();
        expect(format).not.toHaveBeenCalled();
        format.mockRestore();
    });

    it.each(['Claude Opus 5.6 API', 'Local model my-novel-model', 'Local model qwen3.8:27b'])('keeps a stamp the author added a word to (%s)', async model => {
        for (const added of [' redo', '-redo', ', redo', '@q4_k_m_redo', '\u2014redo']) {
            const frontmatter: Record<string, unknown> = {};
            const { plugin, file } = setup(frontmatter);
            await updateSceneAnalysis({} as Vault, file, lines, plugin, model);
            const words = frontmatter['Pulse Update'] = `${frontmatter['Pulse Update']}${added}`;
            expect(flagPulseUpdate(frontmatter)).toBe('words');
            await updateSceneAnalysis({} as Vault, file, lines, plugin, model);
            purgePulseFields(frontmatter);
            expect(frontmatter).toEqual({ 'Pulse Update': words });
        }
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

/** What a stamp from before the plugin saved its text may have after "by": every model the plugin knows by name. */
const MODELS = ['Claude Opus 5.6 API', 'Claude Opus 5.6', 'claude-opus-5-6', 'GPT-6.2 Astra API', 'gpt-5.5', 'gemini-pro-latest', 'Claude Sonnet 5.5 API', 'Claude Haiku 4.5 API', 'Claude Opus 4.8 API', 'Gemini 3.8 Flash API', 'Gemini 3.1 Pro Preview (via latest) API', 'claude-3-7-sonnet-20250219', 'gpt-4.1', 'Local model qwen3.8:27b', 'qwen3.8:27b', 'Local model my-novel-model'];
const ANOTHER_MODEL = { aiSettings: { localLlm: { defaultModelId: 'another-model' } } } as unknown as RadialTimelinePlugin['settings']; // SAFE: only what the stamp check reads
const AUTHORS_MODEL = { aiSettings: { localLlm: { defaultModelId: 'my-novel-model' } } } as unknown as RadialTimelinePlugin['settings']; // SAFE: only what the stamp check reads

describe('purging a scene\'s Pulse', () => {
    it('removes the analysis and clears the stamp a run left in Pulse Update', () => {
        const frontmatter: Record<string, unknown> = {
            Synopsis: 'Kept',
            previousSceneAnalysis: ['a'], currentSceneAnalysis: ['b'], nextSceneAnalysis: ['c'],
            'Pulse Last Updated': 'Nov 2, 2026, 9:00 AM by claude-opus-5-5', 'Pulse Update': 'Dec 12, 2026, 9:00 AM by Claude Opus 5.6 API'
        };
        expect(purgePulseFields(frontmatter)).toBe(true);
        expect(frontmatter).toEqual({ Synopsis: 'Kept', 'Pulse Update': null });
    });

    it.each(['Yes', true, false, null, ''])('leaves the author\'s own Pulse Update flag (%s) as it is', flag => {
        const frontmatter: Record<string, unknown> = { 'Pulse Update': flag, currentSceneAnalysis: ['b'] };
        expect(purgePulseFields(frontmatter)).toBe(true);
        expect(frontmatter).toEqual({ 'Pulse Update': flag });
    });

    // With no saved text, a name the plugin doesn't know may be the author's, so it stays.
    it.each(['claude2@example.com', 'Claude Monet 4', 'claude-3-sam', 'Claude Sonnet 5.5 API redo', 'None', 'Unknown Model redo', 'Unknown model', 'Unknown', 'Local model ibm/granite-4-h-tiny', 'Local model my-novel-model', 'Local model qwen3.8:27b redo', 'Local model qwen3.8:27b-redo', 'qwen3.8:27b@q4_k_m_redo_the_end'])('takes "%s" after "by" for the author\'s', name => {
        expect(isPulseStamp(`Dec 12, 2026, 9:00 AM by ${name}`)).toBe(false);
    });

    it('knows the stamp of a run that did not know its model, but only as the plugin writes it', () => {
        const stamp = pulseStamp(noon, null);
        expect(stamp).toMatch(/ by Unknown Model$/);
        expect(isPulseStamp(stamp)).toBe(true);
        for (const words of [`${stamp}, redo`, `Revised ${stamp}`, 'Friday by Unknown Model']) expect(isPulseStamp(words), words).toBe(false);
        const note: Record<string, unknown> = { 'Pulse Update': stamp, currentSceneAnalysis: ['b'] };
        expect(flagPulseUpdate({ ...note })).toBe('flagged');
        expect(purgePulseFields(note)).toBe(true);
        expect(note).toEqual({ 'Pulse Update': null });
    });

    // What the AI jobs beta (7.6.3 to 8.10.0) wrote after "by": what the author's Claude app called itself, or this when it gave no name.
    it.each(['Claude app · Opus 5.5', 'local agent'])('knows a stamp the AI jobs beta wrote "by %s", with nothing added', client => {
        const stamp = `Oct 2, 2026, 9:00 AM by ${client}`;
        const note: Record<string, unknown> = { 'Pulse Update': stamp, currentSceneAnalysis: ['b'] };
        expect(flagPulseUpdate({ ...note })).toBe('flagged');
        expect(purgePulseFields(note)).toBe(true);
        expect(note).toEqual({ 'Pulse Update': null });
        for (const words of [`${stamp}, redo`, `${stamp} redo`, `Redo ${stamp}`, `${stamp}\nredo`, `Friday by ${client}`, `Oct 2, 2026 by ${client}`, client]) {
            expect(isPulseStamp(words), words).toBe(false);
            const own: Record<string, unknown> = { 'Pulse Update': words };
            expect(flagPulseUpdate(own), words).toBe('words');
            purgePulseFields(own);
            expect(own).toEqual({ 'Pulse Update': words });
        }
    });

    it.each(['Claude app', 'Claude app · Sam', 'Claude app · Opus', 'Claude app · Opus 5.5 and me', 'Claude app · Opus 99', 'Claude app · Opus 5.5 API', 'Sam · Opus 5.5', 'Local agent', 'my local agent', 'local agents'])('takes "%s" after "by" for the author\'s, as the AI jobs beta did not write it', name => {
        expect(isPulseStamp(`Oct 2, 2026, 9:00 AM by ${name}`)).toBe(false);
    });

    it('knows every cloud model it offers, by its name and its ID', () => {
        for (const { id, label } of BUILTIN_MODELS.filter(model => model.provider !== 'none' && model.provider !== 'ollama')) for (const name of [id, label, `${label} API`]) {
            expect(isPulseStamp(`Dec 12, 2026, 9:00 AM by ${name}`), name).toBe(true);
        }
    });

    it('knows every local model the plugin recommends, by each of its names', () => {
        for (const { get } of LOCAL_MODELS.models as Array<{ get: Record<string, string> }>) for (const id of Object.values(get)) {
            expect(isPulseStamp(`Dec 12, 2026, 9:00 AM by Local model ${id}`), id).toBe(true);
        }
    });

    it.each(['Redo by Friday', 'Rewritten by Sam in 2026', 'Read by Ana at 9:30', 'Moved 12.12.2026 by Sam', '2026-12-12 10:30 second rewrite by Sam', 'Revised 2026-12-12 10:30 by Sam', '2026-12-12 10:30 by Sam', 'Dec 12, 2026, 9:00 AM by Sam', 'Dec 12, 2026, 9:00 AM by Sam needs another rewrite', 'Dec 12, 2026, 9:00 AM by Claude', 'Dec 12, 2026, 9:00 AM by Claude Opus 5.6 needs another rewrite', 'Dec 12, 2026, 9:00 AM by GPT-5 Sam', 'Revised Dec 12, 2026, 9:00 AM by Sam', 'Dec 12, 2026, 9:00 AM, read by Sam', 'Dec 12, 2026, 9:00 AM by Claude Opus 5.6 API, redo the end', 'Dec 12, 2026, 9:00 AM by Claude Opus 5.6 API but redo'])('leaves the author\'s own words (%s)', words => {
        const frontmatter: Record<string, unknown> = { 'Pulse Update': words, 'Review Update': words, currentSceneAnalysis: ['b'] };
        expect(purgePulseFields(frontmatter)).toBe(true);
        expect(frontmatter).toEqual({ 'Pulse Update': words, 'Review Update': words });
    });

    it.each(['en-US', 'en-GB', 'fr', 'fr-CA', 'de', 'es', 'es-MX', 'pt-BR', 'it', 'fi', 'da', 'bg', 'cs', 'pl', 'ru', 'uk', 'tr', 'ja', 'zh-CN', 'zh-TW', 'ko', 'th', 'vi', 'hi', 'ar-EG', 'fa', 'he'])('knows the stamp a run writes in %s', locale => {
        readStampsFrom(() => AUTHORS_MODEL);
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
