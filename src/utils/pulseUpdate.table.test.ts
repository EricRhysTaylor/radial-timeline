/**
 * The whole Pulse Update rule in one table: each name the property can have,
 * with each kind of value, alone and in pairs, through everything that writes it.
 */
import { describe, expect, it, vi } from 'vitest';
import { parse, stringify } from 'yaml';
import type { App, TFile, Vault } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { getPulseUpdateFlag } from '../sceneAnalysis/data';
import { updateSceneAnalysis } from '../sceneAnalysis/FileUpdater';
import { purgePulseFields } from '../sceneAnalysis/Maintenance';
import { normalizeFrontmatterKeys } from './frontmatter';
import { isPulseStamp, readStampsFrom } from './pulseUpdate';
import { normalizeBooleanValue } from './sceneHelpers';
import { runYamlBackfill } from './yamlBackfill';
import { reorderFrontmatterContent } from './yamlManager';
import { flagSceneForPulse, showSceneContextMenu } from '../view/interactions/SceneContextMenu';

vi.mock('./logVaultOps', () => ({ snapshotFrontmatterFields: vi.fn(async () => null) }));

const notices: string[] = [];
const menuTitles: string[] = [];
vi.mock('../../tests/mocks/obsidian.ts', async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    Notice: class { constructor(message: string) { notices.push(message); } },
    Menu: class {
        addItem(build: (item: unknown) => void) {
            const item: unknown = new Proxy({}, { get: (_target, name) => (value: unknown) => { if (name === 'setTitle') menuTitles.push(String(value)); return item; } });
            build(item);
            return this;
        }
        addSeparator() { return this; }
        showAtMouseEvent() { return this; }
    },
}));

type Fields = Record<string, unknown>;
const MAPPINGS = { Progress: 'Pulse Update' };
const NAMES = { exact: 'Pulse Update', 'other letter case': 'pulse update', older: 'Beats Update', mapped: 'Progress' };
const VALUES: Record<string, unknown> = { empty: null, flag: 'Yes', stamp: 'Dec 12, 2026, 9:00 AM by Claude Opus 5.6 API', words: 'Redo by Friday' };
const WORDS = VALUES.words;

const singles = Object.entries(NAMES).flatMap(([kind, name]) => Object.entries(VALUES).map(([held, value]) => ({ what: `${kind}: ${held}`, name, fields: { [name]: value } as Fields })));
const pairs = singles.flatMap(a => singles.filter(b => b.name !== a.name).map(b => ({ what: `${a.what} + ${b.what}`, fields: { ...a.fields, ...b.fields } })));
const TABLE: Array<[string, Fields]> = [...singles, ...pairs].map(({ what, fields }) => [what, fields]);

const wordsIn = (fields: Fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value === WORDS));
const flagged = (fields: Fields) => normalizeBooleanValue(getPulseUpdateFlag(normalizeFrontmatterKeys(fields, MAPPINGS)));
const update = (fields: Fields) => Object.fromEntries(Object.entries(fields).filter(([key]) => Object.values(NAMES).includes(key)));
/** No two properties whose names differ only in letter case, unless the note came with them. */
const sameNames = (fields: Fields) => Object.keys(fields).length - new Set(Object.keys(fields).map(key => key.toLowerCase())).size;
const note = (fields: Fields) => `---\n${stringify(fields)}---\nBody`;
const read = (content: string) => parse(content.split('---\n')[1]) as Fields;

async function run(fields: Fields, mappings: Record<string, string> = MAPPINGS): Promise<Fields> {
    const plugin = {
        settings: { enableCustomMetadataMapping: true, frontmatterMappings: mappings },
        app: { fileManager: { processFrontMatter: async (_file: TFile, fn: (fm: Fields) => void) => fn(fields) } }
    } as unknown as RadialTimelinePlugin;
    const lines = { previousSceneAnalysis: [], currentSceneAnalysis: ['1 B / Tighten'], nextSceneAnalysis: [] };
    expect(await updateSceneAnalysis({} as Vault, { path: 'Book/1.md' } as TFile, lines, plugin, 'Claude Opus 5.6 API')).toBe(true);
    return fields;
}

const FLAGGED = 'Flagged 1 for triplet pulse.';
const IS_MAPPED = 'Pulse Update is mapped to another property, so the scene wasn’t flagged.';
const HOLDS_WORDS = 'Pulse Update in this scene holds your own words, so the scene wasn’t flagged.';

/** Flag Triplet Pulse in the scene menu: the note after it, whether it was written, and what the author is told. */
async function flag(before: Fields, mappings: Record<string, string> = MAPPINGS, settings: Record<string, unknown> = {}, saveSettings: () => Promise<void> = async () => undefined) {
    const fields = { ...before };
    let written = false;
    const file = { path: 'Book/1.md', basename: '1' } as TFile;
    const plugin = {
        settings: { enableCustomMetadataMapping: true, frontmatterMappings: mappings, ...settings },
        refreshTimelineIfNeeded: () => undefined,
        saveSettings: vi.fn(saveSettings),
        app: {
            metadataCache: { getFileCache: () => ({ frontmatter: before }) },
            fileManager: { processFrontMatter: async (_file: TFile, fn: (fm: Fields) => void) => { fn(fields); written = true; } },
        },
    };
    menuTitles.length = 0;
    showSceneContextMenu({ plugin } as never, { file, itemType: 'Backdrop' } as never, {} as never);
    const title = menuTitles.find(text => text.includes('Flag Triplet Pulse'));
    notices.length = 0;
    await flagSceneForPulse({ plugin } as never, file);
    return { after: fields, written, told: [...notices], ticked: title !== 'Flag Triplet Pulse', settings: plugin.settings as { pulseStamps?: string[] }, saves: plugin.saveSettings.mock.calls.length };
}

describe.each(TABLE)('Pulse Update, %s', (_what, before) => {
    it('a run stamps it, clears every flag and keeps the words', async () => {
        const after = update(await run({ ...before }));
        expect(after).toMatchObject(wordsIn(before));
        expect(flagged(after)).toBe(false);
        // What is left is the words and at most one stamp.
        const stamps = Object.entries(after).filter(([, value]) => value !== WORDS);
        expect(stamps.length).toBeLessThanOrEqual(1);
        for (const [, value] of stamps) expect(isPulseStamp(value)).toBe(true);
        // The author's own property gets it; it is left out only when Pulse Update itself holds words.
        const mappedIsFree = 'Progress' in before && before.Progress !== WORDS;
        const exactIsFree = 'Pulse Update' in before && before['Pulse Update'] !== WORDS;
        const wordsInPulseUpdate = before['Pulse Update'] === WORDS || before['pulse update'] === WORDS;
        if (mappedIsFree) expect(stamps[0]?.[0]).toBe('Progress');
        else if (exactIsFree) expect(stamps[0]?.[0]).toBe('Pulse Update');
        else expect(stamps).toHaveLength(wordsInPulseUpdate ? 0 : 1);
    });

    it('the author can flag it again after a run, and the next run clears that', async () => {
        const after = await run({ ...before });
        for (const key of Object.keys(update(after)).filter(name => after[name] !== WORDS)) {
            const again = { ...after, [key]: 'Yes' };
            expect(flagged(again)).toBe(true);
            const done = await run(again);
            expect(flagged(done)).toBe(false);
            expect(Object.keys(update(done)).sort()).toEqual(Object.keys(update(after)).sort());
        }
    });

    it('is read as flagged whichever property holds the flag', () => {
        expect(flagged(before)).toBe(Object.values(before).includes('Yes'));
    });

    it('Flag Triplet Pulse flags the property a run would stamp, and never replaces words', async () => {
        const { after, written, told, ticked } = await flag(before);
        expect(ticked).toBe(flagged(before));
        expect(after).toMatchObject(wordsIn(before));
        const ran = update(await run({ ...before }));
        const target = Object.keys(ran).find(key => ran[key] !== WORDS);
        if (flagged(before)) {
            expect({ after, written, told }).toEqual({ after: before, written: false, told: [FLAGGED] });
        } else if (target) {
            expect({ after, written, told }).toEqual({ after: { ...before, [target]: 'Yes' }, written: true, told: [FLAGGED] });
            expect(flagged(after)).toBe(true);
            expect(flagged(await run({ ...after }))).toBe(false);
        } else {
            expect({ after, written, told }).toEqual({ after: before, written: false, told: [HOLDS_WORDS] });
        }
    });

    it('a purge clears stamps, and keeps flags and words', () => {
        const after = { ...before };
        purgePulseFields(after, MAPPINGS);
        expect(after).toEqual(Object.fromEntries(Object.entries(before).map(([key, value]) => [key, isPulseStamp(value) ? null : value])));
    });

    it('Insert missing fields keeps every value, and never adds a name the note has', async () => {
        let content = note({ Class: 'Scene', ...before });
        const app = { vault: { process: async (_file: TFile, edit: (text: string) => string) => { content = edit(content); } } } as unknown as App;
        const result = await runYamlBackfill({ app, files: [{ path: 'Book/1.md', basename: '1' } as TFile], fieldsToInsert: { 'Pulse Update': '', Act: '' }, mappings: MAPPINGS });
        expect(result).toMatchObject({ updated: 1, failed: 0 });
        const after = read(content);
        expect(after).toMatchObject(wordsIn(before));
        expect('Act' in after).toBe(true);
        expect(flagged(after)).toBe(flagged(before));
        expect(sameNames(after)).toBe(sameNames(before));
        for (const value of Object.values(before)) expect(Object.values(after)).toContain(value);
    });

    it('Reorder keeps every value, and never renames onto a name the note has', () => {
        const source = note({ ...before, Class: 'Scene' });
        const free = Object.values(before).filter(value => value !== WORDS).length;
        const reorder = () => reorderFrontmatterContent(source, ['Class', 'Pulse Update'], () => false, MAPPINGS);
        // Two copies that both hold the plugin's own value: it won't choose between them. A run leaves one.
        if (free > 1 && !('pulse update' in before && 'Pulse Update' in before)) {
            expect(reorder).toThrow(/duplicate canonical aliases/);
            return;
        }
        const after = read(reorder());
        expect(after).toMatchObject(wordsIn(before));
        expect(flagged(after)).toBe(flagged(before));
        expect(sameNames(after)).toBe(sameNames(before));
        expect(Object.values(after).map(String).sort()).toEqual([...Object.values(before), 'Scene'].map(String).sort());
    });
});

/** The author gave one of the property's names, or several, to another field: it is that field, whatever it holds. */
describe.each<[string, Record<string, string>]>([
    ['Pulse Update', { 'Pulse Update': 'Status' }],
    ['Pulse Update, with another name for the Pulse', { 'Pulse Update': 'Status', Progress: 'Pulse Update' }],
    ['an older name', { 'Beats Update': 'Status' }],
    ['one name, mapped twice', { Progress: 'Pulse Update', progress: 'Status' }],
    ['one name, mapped twice the other way', { progress: 'Status', Progress: 'Pulse Update' }],
    ['Pulse Update, mapped twice', { 'Pulse Update': 'Pulse Update', 'pulse update': 'Status' }],
    ['every name in the note', { 'Pulse Update': 'Status', 'Beats Update': 'Due', Progress: 'Synopsis' }],
])('a name mapped to another field: %s', (_what, mappings) => {
    const compact = (key: string) => key.toLowerCase().replace(/ /g, '');
    const elsewhere = new Set(Object.entries(mappings).filter(([, field]) => field !== 'Pulse Update').map(([name]) => compact(name)));
    const other = (fields: Fields) => Object.fromEntries(Object.entries(fields).filter(([key]) => elsewhere.has(compact(key))));
    const missing = { 'Pulse Update': '', 'Summary Update': '', Act: '' };

    it.each<[string, (fields: Fields) => Promise<Fields>]>([
        ['a run', fields => run({ ...fields }, mappings)],
        ['Flag Triplet Pulse', async fields => (await flag(fields, mappings)).after],
        ['a purge', async fields => { const after = { ...fields }; purgePulseFields(after, mappings); return after; }],
        ['Insert missing fields', async fields => {
            let content = note({ Class: 'Scene', ...fields });
            const app = { vault: { process: async (_file: TFile, edit: (text: string) => string) => { content = edit(content); } } } as unknown as App;
            expect(await runYamlBackfill({ app, files: [{ path: 'Book/1.md', basename: '1' } as TFile], fieldsToInsert: missing, mappings })).toMatchObject({ updated: 1, failed: 0 });
            return read(content);
        }],
        ['Reorder', async fields => {
            const source = note({ ...fields, Class: 'Scene' });
            try {
                return read(reorderFrontmatterContent(source, ['Class', 'Pulse Update', 'Status', 'Due'], () => false, mappings));
            } catch (error) {
                // Two properties for one field: it changes nothing.
                expect(String(error)).toMatch(/duplicate canonical aliases/);
                return read(source);
            }
        }],
    ])('%s leaves it as it is, and never makes one', async (_op, change) => {
        for (const [what, before] of [['nothing', {}] as [string, Fields], ...TABLE]) {
            const after = await change(before);
            expect(other(after), what).toEqual(other(before));
            expect(after, what).toMatchObject(wordsIn(before));
        }
    });

    it('a run still stamps the names that are left, and clears their flags', async () => {
        for (const [what, before] of [['nothing', {}] as [string, Fields], ...TABLE]) {
            const after = await run({ ...before }, mappings);
            const pulse = Object.entries(update(after)).filter(([key, value]) => !elsewhere.has(compact(key)) && value !== WORDS);
            if (mappings.Progress === 'Pulse Update' && mappings['Pulse Update']) {
                // Progress is the name the author chose: it is used, and added when the note lacks it.
                if (before.Progress !== WORDS) expect(pulse.map(([key]) => key), what).toEqual(['Progress']);
                for (const [, value] of pulse) expect(isPulseStamp(value), what).toBe(true);
            }
        }
    });
});

it.each([[{ progress: 'Status', Progress: 'Pulse Update' }], [{ Progress: 'Pulse Update', progress: 'Status' }], [{ 'pulse update': 'Status', 'Pulse Update': 'Pulse Update' }], [{ 'review-update': 'Due', 'Review Update': 'Pulse Update' }]] as Array<[Record<string, string>]>)('a name mapped to Pulse Update and to another field is neither a flag nor written: %j', async mappings => {
    const reads = (fields: Fields) => normalizeBooleanValue(getPulseUpdateFlag(normalizeFrontmatterKeys(fields, mappings)));
    for (const name of Object.keys(mappings)) {
        const before = { [name]: 'Yes', Synopsis: 'Mine' };
        expect(reads(before), name).toBe(false);
        // Saved, read again and run again.
        const once = read(note(await run({ ...before }, mappings)));
        expect(once, name).toMatchObject(before);
        expect(reads(once), name).toBe(false);
        expect(read(note(await run({ ...once }, mappings))), name).toMatchObject(before);
    }
});

it('says why a scene can\'t be flagged: the author\'s words, or their mapping', async () => {
    const elsewhere = { 'Pulse Update': 'Status' };
    for (const before of [{}, { 'Pulse Update': 'Draft' }, { 'Review Update': WORDS }]) {
        expect(await flag(before, elsewhere)).toMatchObject({ after: before, written: false, told: [IS_MAPPED] });
    }
    const another = { 'Pulse Update': 'Status', Progress: 'Pulse Update' };
    expect(await flag({ 'Pulse Update': 'Draft' }, another)).toMatchObject({ after: { 'Pulse Update': 'Draft', Progress: 'Yes' }, written: true, told: [FLAGGED] });
    expect(await flag({ Progress: WORDS }, another)).toMatchObject({ after: { Progress: WORDS }, written: false, told: [HOLDS_WORDS] });
});

it('a spelling the author mapped is never respelled, and a rename never lands on a name they mapped', async () => {
    const reordered = (fields: Fields, mappings: Record<string, string>) => Object.keys(read(reorderFrontmatterContent(note(fields), ['Status', 'Iteration', 'Pulse Update'], () => false, mappings)));
    expect(reordered({ 'Review Update': 'Yes' }, { 'Review Update': 'Status' })).toEqual(['Review Update']);
    expect(reordered({ 'Review Update': 'Yes' }, { 'Pulse Update': 'Status' })).toEqual(['Review Update']);
    expect(reordered({ Revision: 2 }, { Iteration: 'Status' })).toEqual(['Revision']);
    // With nothing mapped, the old names are still brought up to date.
    expect(reordered({ 'Review Update': 'Yes', Revision: 2 }, {})).toEqual(['Iteration', 'Pulse Update']);
});

it.each(['Pulse_Update', 'pulse-update', 'PulseUpdate'])('words in Pulse Update spelled %s are words in Pulse Update', async name => {
    expect(await flag({ [name]: WORDS }, {})).toMatchObject({ after: { [name]: WORDS }, written: false, told: [HOLDS_WORDS] });
    expect(update(await run({ [name]: WORDS }, {}))).toEqual({});
});

it.each(['-redo', '_check'])('Flag Triplet Pulse leaves an old local model reminder intact (%s)', async suffix => {
    const fields = { 'Pulse Update': 'Dec 12, 2026, 9:00 AM by Local model my-novel-model' + suffix };
    const saved = { aiUpdateTimestamps: { 'Book/1.md': { pulseUpdated: new Date(2026, 11, 12, 9, 0, 20).toISOString() } } };
    readStampsFrom(() => saved);
    try {
        expect(await flag(fields, {}, saved)).toMatchObject({ written: false, after: fields, saves: 0, told: [HOLDS_WORDS] });
    } finally { readStampsFrom(() => ({})); }
});

it('Flag Triplet Pulse keeps the stamp it replaces, so a copy of the scene is still known by it', async () => {
    const stamp = 'Dec 12, 2026, 9:00 AM by Local model my-novel-model';
    const saved = { aiSettings: { localLlm: { defaultModelId: 'my-novel-model' } }, aiUpdateTimestamps: { 'Book/1.md': { pulseUpdated: new Date(2026, 11, 12, 9, 0, 20).toISOString() } } };
    readStampsFrom(() => saved);
    const after = await flag({ 'Pulse Update': stamp }, {}, saved);
    expect(after.after).toEqual({ 'Pulse Update': 'Yes' });
    expect([after.settings.pulseStamps, after.saves]).toEqual([[stamp], 1]);
    // The next run replaces the scene's time: only the text is left to know the copy by.
    readStampsFrom(() => ({ pulseStamps: after.settings.pulseStamps }));
    expect(isPulseStamp(stamp)).toBe(true);
    readStampsFrom(() => ({}));
    // Nothing replaced, nothing saved.
    expect((await flag({ 'Pulse Update': null }, {})).saves).toBe(0);
    expect((await flag({ 'Pulse Update': WORDS }, {})).saves).toBe(0);
});

it('Flag Triplet Pulse says the scene is flagged when only the settings could not be saved', async () => {
    vi.spyOn(console, 'warn').mockImplementationOnce(() => {});
    // saveSettings tells the author itself that the settings weren't saved.
    const after = await flag({ 'Pulse Update': VALUES.stamp }, {}, {}, () => Promise.reject(new Error('disk full')));
    expect(after).toMatchObject({ after: { 'Pulse Update': 'Yes' }, written: true, saves: 1 });
    expect(after.told).toEqual([expect.stringContaining('Flagged')]);
});
