import { makeFile } from '../../tests/helpers/obsidianFixtures';
import { describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import type { App, TFile } from 'obsidian';
import { normalizeFrontmatterKeys } from './frontmatter';
import { reorderFrontmatterContent } from './yamlManager';
import { normalizeDefault, planDeprecatedFieldMigration, planFillEmptyValues, runBackdropSynopsisToContextMigration, runBeatDescriptionToPurposeMigration, runYamlBackfill, runYamlFillEmptyValues } from './yamlBackfill';

function makeApp(frontmatterByPath: Record<string, Record<string, unknown>>): App {
    return {
        vault: {
            process: async (file: TFile, cb: (content: string) => string) => {
                const next = cb(`---\n${stringify(frontmatterByPath[file.path] ?? {})}---\nBody`);
                frontmatterByPath[file.path] = parse(next.split('---')[1]) as Record<string, unknown>;
            }
        },
        fileManager: {
            processFrontMatter: async (file: TFile, cb: (fm: Record<string, unknown>) => void) => {
                const fm = frontmatterByPath[file.path] ?? {};
                frontmatterByPath[file.path] = fm;
                cb(fm);
            }
        }
    } as unknown as App;
}

describe('runBeatDescriptionToPurposeMigration', () => {
    it('moves Description to Purpose when Purpose is empty and removes Description', async () => {
        const file = makeFile('Story/10.01 Beat.md');
        const frontmatterByPath: Record<string, Record<string, unknown>> = {
            [file.path]: { Class: 'Beat', Description: 'Legacy value', Purpose: '' }
        };
        const app = makeApp(frontmatterByPath);

        const result = await runBeatDescriptionToPurposeMigration({ app, files: [file] });

        expect(result.updated).toBe(1);
        expect(result.movedToPurpose).toBe(1);
        expect(result.removedDescription).toBe(1);
        expect(frontmatterByPath[file.path].Purpose).toBe('Legacy value');
        expect(frontmatterByPath[file.path].Description).toBeUndefined();
    });

    it('removes empty Description without changing non-empty Purpose', async () => {
        const file = makeFile('Story/11.01 Beat.md');
        const frontmatterByPath: Record<string, Record<string, unknown>> = {
            [file.path]: { Class: 'Beat', Description: '   ', Purpose: 'Keep purpose' }
        };
        const app = makeApp(frontmatterByPath);

        const result = await runBeatDescriptionToPurposeMigration({ app, files: [file] });

        expect(result.updated).toBe(1);
        expect(result.movedToPurpose).toBe(0);
        expect(result.removedDescription).toBe(1);
        expect(frontmatterByPath[file.path].Purpose).toBe('Keep purpose');
        expect(frontmatterByPath[file.path].Description).toBeUndefined();
    });

    it('preserves non-empty Description when Purpose already has content', async () => {
        const file = makeFile('Story/12.01 Beat.md');
        const frontmatterByPath: Record<string, Record<string, unknown>> = {
            [file.path]: { Class: 'Beat', Description: 'Legacy note', Purpose: 'Existing purpose' }
        };
        const app = makeApp(frontmatterByPath);

        const result = await runBeatDescriptionToPurposeMigration({ app, files: [file] });

        expect(result.updated).toBe(0);
        expect(result.skipped).toBe(1);
        expect(result.movedToPurpose).toBe(0);
        expect(result.removedDescription).toBe(0);
        expect(frontmatterByPath[file.path].Purpose).toBe('Existing purpose');
        expect(frontmatterByPath[file.path].Description).toBe('Legacy note');
    });
});

describe('runBackdropSynopsisToContextMigration', () => {
    it('moves Synopsis to Context when Context is empty and removes Synopsis', async () => {
        const file = makeFile('Story/Backdrop.md');
        const frontmatterByPath: Record<string, Record<string, unknown>> = {
            [file.path]: { Class: 'Backdrop', Synopsis: 'Legacy context', Context: '' }
        };
        const app = makeApp(frontmatterByPath);

        const result = await runBackdropSynopsisToContextMigration({ app, files: [file] });

        expect(result.updated).toBe(1);
        expect(result.movedToContext).toBe(1);
        expect(result.removedSynopsis).toBe(1);
        expect(frontmatterByPath[file.path].Context).toBe('Legacy context');
        expect(frontmatterByPath[file.path].Synopsis).toBeUndefined();
    });
});

function makeCacheApp(frontmatterByPath: Record<string, Record<string, unknown> | undefined>): App {
    return {
        metadataCache: {
            getFileCache: (file: TFile) => (frontmatterByPath[file.path] ? { frontmatter: frontmatterByPath[file.path] } : null)
        }
    } as unknown as App;
}

describe('planFillEmptyValues', () => {
    const inScope = makeFile('Book/10 Beat.md');
    const outOfScope = makeFile('Other/10 Beat.md');

    it('counts only existing empty keys that have a template default, inside the book folder', () => {
        const app = makeCacheApp({
            [inScope.path]: { Class: 'Beat', Mood: '', Tags: [], Extra: '' },
            [outOfScope.path]: { Class: 'Beat', Mood: '' }
        });
        const plan = planFillEmptyValues({
            app,
            files: [inScope, outOfScope],
            sourcePath: 'Book',
            customKeys: ['Mood', 'Tags', 'Extra', 'Absent'],
            defaults: { Mood: 'calm', Tags: ['a'], Extra: '', Absent: 'x' }
        });
        expect(plan).not.toBeNull();
        expect(plan!.files).toEqual([inScope]);
        expect(plan!.entries[0].emptyKeys).toEqual(['Mood', 'Tags']);
        expect(plan!.filledFields).toBe(2);
        expect(plan!.touchedKeys).toEqual(['Mood', 'Tags']);
        expect(Object.keys(plan!.fieldsToInsert).sort()).toEqual(['Absent', 'Mood', 'Tags']);
        expect(plan!.sourcePath).toBe('Book');
    });

    it('is null without a source path, without custom keys, without defaults, or with nothing empty', () => {
        const app = makeCacheApp({ [inScope.path]: { Mood: 'set' } });
        const base = { app, files: [inScope], sourcePath: 'Book', customKeys: ['Mood'], defaults: { Mood: 'calm' } };
        expect(planFillEmptyValues({ ...base, sourcePath: '' })).toBeNull();
        expect(planFillEmptyValues({ ...base, customKeys: [] })).toBeNull();
        expect(planFillEmptyValues({ ...base, defaults: { Mood: '' } })).toBeNull();
        expect(planFillEmptyValues(base)).toBeNull();
    });
});

describe('planDeprecatedFieldMigration', () => {
    it('separates moves, empty removals, and preserved values for beats', () => {
        const move = makeFile('a.md'); const empty = makeFile('b.md'); const keep = makeFile('c.md'); const clean = makeFile('d.md');
        const app = makeCacheApp({
            [move.path]: { Description: 'legacy', Purpose: '' },
            [empty.path]: { Description: '  ' },
            [keep.path]: { Description: 'legacy', Purpose: 'already' },
            [clean.path]: { Purpose: 'fine' }
        });
        const plan = planDeprecatedFieldMigration({ app, files: [move, empty, keep, clean], noteType: 'Beat', mappings: null });
        expect(plan).toEqual({
            legacyKey: 'Description', canonicalKey: 'Purpose',
            files: [move, empty, keep], moveCount: 1, removeEmptyCount: 1, preservedCount: 1
        });
    });

    it('maps backdrops from Synopsis to Context and is null when only preserved notes remain', () => {
        const keep = makeFile('bd.md');
        const app = makeCacheApp({ [keep.path]: { Synopsis: 'legacy', Context: 'already' } });
        expect(planDeprecatedFieldMigration({ app, files: [keep], noteType: 'Backdrop', mappings: null })).toBeNull();
        const move = makeFile('bd2.md');
        const app2 = makeCacheApp({ [move.path]: { Synopsis: 'legacy' } });
        expect(planDeprecatedFieldMigration({ app: app2, files: [move], noteType: 'Backdrop', mappings: null })?.canonicalKey).toBe('Context');
    });
});

describe('template placeholders never reach a note', () => {
    it('normalizes {{Placeholder}} defaults to empty and drops placeholder list items', () => {
        expect(normalizeDefault('{{Character}}')).toBe('');
        expect(normalizeDefault(' {{Due}} ')).toBe('');
        expect(normalizeDefault(['{{Character}}', 'Chae Ban'])).toEqual(['Chae Ban']);
        expect(normalizeDefault('Zero')).toBe('Zero');
        expect(normalizeDefault('See {{Character}} notes')).toBe('');
        expect(normalizeDefault('[[{{Place}}]]')).toBe('');
        expect(normalizeDefault(['[[{{Place}}]]', '[[Rome]]'])).toEqual(['[[Rome]]']);
    });

    it('inserts a missing Character key as empty, not as {{Character}}', async () => {
        const file = makeFile('Book/36 Scene.md');
        const frontmatterByPath: Record<string, Record<string, unknown>> = {
            [file.path]: { Class: 'Scene', Sashaacter: ['[[Sasha]]'] }
        };
        const app = makeApp(frontmatterByPath);

        const result = await runYamlBackfill({
            app,
            files: [file],
            fieldsToInsert: { Character: '{{Character}}', Act: '{{Act}}', Duration: '1 hour' }
        });

        expect(result.updated).toBe(1);
        expect(frontmatterByPath[file.path].Character).toBeNull();
        expect(frontmatterByPath[file.path].Act).toBeNull();
        expect(frontmatterByPath[file.path].Duration).toBe('1 hour');
    });

    it('never fills an empty key with a placeholder default', async () => {
        const file = makeFile('Book/37 Scene.md');
        const frontmatterByPath: Record<string, Record<string, unknown>> = {
            [file.path]: { Class: 'Scene', Character: '', Due: '' }
        };
        const app = makeApp(frontmatterByPath);

        const result = await runYamlFillEmptyValues({
            app,
            files: [file],
            fieldsToInsert: { Character: '{{Character}}', Due: '{{Due}}' }
        });

        expect(result.filledFields).toBe(0);
        expect(frontmatterByPath[file.path].Character).toBe('');
        expect(frontmatterByPath[file.path].Due).toBe('');
    });
});

describe('backfill keeps the author\'s YAML', () => {
    const run = async (source: string, options: Partial<Parameters<typeof runYamlBackfill>[0]>) => {
        let content = source;
        const app = { vault: { process: async (_file: TFile, cb: (data: string) => string) => { content = cb(content); } } } as unknown as App;
        const result = await runYamlBackfill({ app, files: [makeFile('Book/1 Scene.md')], fieldsToInsert: {}, ...options });
        return { content, result };
    };

    it('does not duplicate a property under another case or mapped name', async () => {
        const source = '---\nClass: Scene\nsynopsis: Mine\nStory Act: 2\n---\nBody';
        const { content, result } = await run(source, { fieldsToInsert: { Synopsis: '', Act: '' }, mappings: { 'Story Act': 'Act' } });
        expect(content).toBe(source);
        expect(result.skipped).toBe(1);
    });

    it('adds fields in template order and keeps comments and custom fields', async () => {
        const { content } = await run('---\nClass: Scene # c\nSynopsis: Mine # s\nMine: 1\nDue: x\n---\nBody', {
            fieldsToInsert: { Act: '', Status: 'Todo' },
            order: ['Class', 'Act', 'Synopsis', 'Status', 'Due'],
        });
        expect(content).toBe('---\nClass: Scene # c\nAct:\nSynopsis: Mine # s\nMine: 1\nStatus: Todo\nDue: x\n---\nBody');
    });

    it('adds template fields above plugin-managed keys, below custom fields', async () => {
        const { content } = await run('---\nClass: Beat\nPurpose: Mine\nMy Note: kept\nGossamer1: 66\nGossamerStage1: Press\n---\nBody', {
            fieldsToInsert: { 'In This Book': '', Range: '' },
            order: ['Class', 'Purpose', 'In This Book', 'Range'],
            isDynamic: key => key.startsWith('Gossamer'),
        });
        expect(content).toBe('---\nClass: Beat\nPurpose: Mine\nMy Note: kept\nIn This Book:\nRange:\nGossamer1: 66\nGossamerStage1: Press\n---\nBody');
    });

    it('uses the name the author mapped', async () => {
        const { content } = await run('---\nClass: Scene\n---\nBody', { fieldsToInsert: { Synopsis: '' }, mappings: { 'Scene Blurb': 'Synopsis' } });
        expect(content).toBe('---\nClass: Scene\nScene Blurb:\n---\nBody');
    });

    it('renames a deprecated update key the audit asked for, rather than adding a second one', async () => {
        const { content, result } = await run('---\nClass: Scene\nBeats Update: Yes # old\n---\nBody', { fieldsToInsert: { 'Pulse Update': '' } });
        expect(content).toBe('---\nClass: Scene\nPulse Update: Yes # old\n---\nBody');
        expect(result.updated).toBe(1);
    });

    it.each([
        ['alone', 'Review Update: Sam read it', 'Review Update: Sam read it\nPulse Update:\nAct:'],
        ['beside a stamp', 'Review Update: Sam read it\nPulse Update: Dec 12, 2026, 9:00 AM by Claude Opus 5.6 API', 'Review Update: Sam read it\nPulse Update: Dec 12, 2026, 9:00 AM by Claude Opus 5.6 API\nAct:'],
        ['beside an old flag', 'Review Update: Sam read it\nBeats Update: Yes', 'Review Update: Sam read it\nPulse Update: Yes\nAct:'],
    ])('keeps the author\'s words under an old update name, %s, and still inserts', async (_where, fields, expected) => {
        const { content, result } = await run(`---\nClass: Scene\n${fields}\n---\nBody`, { fieldsToInsert: { 'Pulse Update': '', Act: '' } });
        expect(content).toBe(`---\nClass: Scene\n${expected}\n---\nBody`);
        expect(result.failed).toBe(0);
    });

    it('leaves out only the field whose mapped name the note already uses for the author\'s words', async () => {
        const { content, result } = await run('---\nClass: Scene\nReview Note: Sam read it\n---\nBody', {
            fieldsToInsert: { 'Pulse Update': '', Act: '' }, mappings: { 'Review Note': 'Pulse Update' },
        });
        expect(content).toBe('---\nClass: Scene\nReview Note: Sam read it\nAct:\n---\nBody');
        expect(result).toMatchObject({ updated: 1, failed: 0 });
    });

    it('adds a field under the author\'s name for it when its built-in name is another field in the note', async () => {
        const mappings = { 'Pulse Update': 'Status', Progress: 'Pulse Update' };
        const fieldsToInsert = { Status: '', 'Pulse Update': '', Act: '' };
        const { content } = await run('---\nClass: Scene\nPulse Update: Draft\n---\nBody', { fieldsToInsert, mappings });
        expect(content).toBe('---\nClass: Scene\nPulse Update: Draft\nProgress:\nAct:\n---\nBody');
        expect((await run(content, { fieldsToInsert, mappings })).content).toBe(content);
        // Each named after the other.
        const swapped = await run('---\nClass: Scene\nPulse Update: Draft\n---\nBody', { fieldsToInsert, mappings: { 'Pulse Update': 'Status', Status: 'Pulse Update' } });
        expect(swapped.content).toBe('---\nClass: Scene\nPulse Update: Draft\nStatus:\nAct:\n---\nBody');
    });

    it.each(['Status', 'status', 'STATUS'])('adds a field when two are named after each other and the note has only the other one, holding the author\'s words: %s', async name => {
        const mappings = { 'Pulse Update': 'Status', Status: 'Pulse Update' };
        const fieldsToInsert = { Status: 'Todo', 'Pulse Update': '', Act: '' };
        const { content } = await run(`---\nClass: Scene\n${name}: Redo by Friday\n---\nBody`, { fieldsToInsert, mappings });
        expect(content).toBe(`---\nClass: Scene\n${name}: Redo by Friday\nPulse Update: Todo\nAct:\n---\nBody`);
        // Once only, and the scene's Status is the new property, not the author's words.
        expect((await run(content, { fieldsToInsert, mappings })).content).toBe(content);
        const fields = { [name]: 'Redo by Friday', 'Pulse Update': 'Todo' };
        expect(normalizeFrontmatterKeys(fields, mappings)).toEqual({ Status: 'Todo' });
        // Reordering isn't refused, and keeps both.
        const reordered = reorderFrontmatterContent(content, ['Class', 'Act', 'Status', 'Pulse Update'], () => false, mappings);
        expect(reordered).not.toBe(content);
        expect(parse(reordered.split('---')[1])).toEqual({ Class: 'Scene', [name]: 'Redo by Friday', 'Pulse Update': 'Todo', Act: null });
    });

    // The timeline and Community read these fields too, so the author's own words must not stand in for them.
    it.each(['Chapter', 'Runtime', 'Status', 'Due'])('reads %s from the property mapped to it, never from the one with its name that holds the author\'s words', field => {
        const mappings = { [field]: 'Pulse Update', 'Pulse Update': field };
        expect(normalizeFrontmatterKeys({ Class: 'Scene', [field]: 'Redo by Friday', 'Pulse Update': 'Prologue' }, mappings)).toEqual({ Class: 'Scene', [field]: 'Prologue' });
        expect(normalizeFrontmatterKeys({ Class: 'Scene', [field]: 'Redo by Friday' }, mappings)).toEqual({ Class: 'Scene' });
    });

    it.each(['Scene', 'BookMeta'])('keeps a note\'s Class %s when Class is mapped and nothing else says what the note is', Class => {
        const mappings = { Class: 'Pulse Update', Kind: 'Class' };
        expect(normalizeFrontmatterKeys({ Class, Title: 'A' }, mappings)).toEqual({ Class, Title: 'A' });
        expect(normalizeFrontmatterKeys({ Class: 'Redo', Kind: Class }, mappings)).toEqual({ Class });
    });

    it('orders two properties named after each other by the field each one is, once', () => {
        const mappings = { 'Pulse Update': 'Status', Status: 'Pulse Update' };
        const order = ['Class', 'Act', 'Status', 'Due', 'Pulse Update'];
        const note = '---\nClass: Scene\nStatus: Redo by Friday\nDue: 2026-12-31\nPulse Update: Todo\nAct: 1\n---\nBody';
        const reordered = reorderFrontmatterContent(note, order, () => false, mappings);
        const names = Object.keys(normalizeFrontmatterKeys(parse(reordered.split('---')[1]) as Record<string, unknown>, mappings));
        expect(names).toEqual(['Class', 'Act', 'Status', 'Due']);
        expect(reorderFrontmatterContent(reordered, order, () => false, mappings)).toBe(reordered);
    });

    it('still reads a property mapped to Pulse Update whose own field has no other name', () => {
        const Book = { title: 'Original', author: 'A' };
        expect(normalizeFrontmatterKeys({ Class: 'BookMeta', Book }, { Book: 'Pulse Update', Class: 'Pulse Update' })).toEqual({ Class: 'BookMeta', Book });
    });

    it.each(['Review_Note', 'review-note', 'ReviewNote'])('counts the mapped name as used in another spelling: %s', async name => {
        const { content } = await run(`---\nClass: Scene\n${name}: Sam read it\n---\nBody`, {
            fieldsToInsert: { 'Pulse Update': '', Act: '' }, mappings: { 'Review Note': 'Pulse Update' },
        });
        expect(content).toBe(`---\nClass: Scene\n${name}: Sam read it\nAct:\n---\nBody`);
    });

    it('does not rename an old flag onto a name the note already has, in another letter case', async () => {
        const { content, result } = await run('---\nClass: Scene\npulse update: Redo by Friday\nBeats Update: Yes\n---\nBody', { fieldsToInsert: { 'Pulse Update': '', Act: '' } });
        expect(content).toBe('---\nClass: Scene\npulse update: Redo by Friday\nBeats Update: Yes\nAct:\n---\nBody');
        expect(result.failed).toBe(0);
    });
    it('fails on a broken note and leaves it alone', async () => {
        const source = '---\nClass: [\n---\nBody';
        const { content, result } = await run(source, { fieldsToInsert: { Act: '' } });
        expect(content).toBe(source);
        expect(result.failed).toBe(1);
    });

    it('fills an empty value in place and keeps its comment', async () => {
        let content = '---\nClass: Scene\nStatus: # pick one\nOther: kept\n---\nBody';
        const app = { vault: { process: async (_file: TFile, cb: (data: string) => string) => { content = cb(content); } } } as unknown as App;
        const result = await runYamlFillEmptyValues({ app, files: [makeFile('Book/1 Scene.md')], fieldsToInsert: { Status: 'Todo', Other: 'no' } });
        expect(content).toBe('---\nClass: Scene\nStatus: Todo # pick one\nOther: kept\n---\nBody');
        expect(result.filledFields).toBe(1);
    });
});
