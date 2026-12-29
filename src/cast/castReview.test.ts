import { describe, expect, it } from 'vitest';
import { TFile, type App } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import type { RadialTimelineSettings } from '../types';
import { OnboardingService, type SceneProposal } from '../onboarding/OnboardingService';
import { buildSceneFrontmatter, deterministicExtraction, linkedCharacters } from '../onboarding/extraction';
import { ImportCast, possibleMatches, castLink } from './castReview';
import { auditCast } from './auditCast';

function scene(...characters: string[]): SceneProposal {
    return {
        sourceRef: 'chapter', title: 'At the ball', characters,
        body: 'Darcy danced.', flags: [], places: ['Hall'],
        frontmatter: { Character: characters.map(name => '[[' + name + ']]'), Place: ['[[Hall]]'] }
    };
}

describe('Cast review', () => {
    it('allows a later bulk choice after clearing a single-scene trial', () => {
        const cast = new ImportCast([scene('Mr. Darcy'), scene('Darcy'), scene('Darcy')]);
        const [target, source] = cast.members;
        const row = source.appearances[0];
        cast.choose(source, row, { mode: 'merge', target });
        cast.choose(source, row);
        expect(cast.chooseAll(source, { mode: 'alias', target })).toBe(true);
        expect(cast.preview(row)).toBe('[[Mr. Darcy|Darcy]]');
    });

    it('counts an alias and a differently cased target as one person', () => {
        const draft = scene('Darcy', 'mr. darcy');
        const cast = new ImportCast([scene('Mr. Darcy'), draft]);
        const [target, source] = cast.members;
        expect(cast.chooseAll(source, { mode: 'alias', target })).toBe(true);
        expect(cast.resolve(draft).characters).toEqual(['Mr. Darcy']);
        expect(cast.resolve(draft).frontmatter?.Character).toEqual(['[[Mr. Darcy|Darcy]]']);
    });

    it('suggests only exact title differences and never decides between family members', () => {
        const draft = scene('Darcy', 'Mr. Darcy', 'Miss Darcy', 'Georgiana Darcy', 'Darcey');
        const cast = new ImportCast([draft]);
        expect(possibleMatches(cast.members[0], cast.members).map(m => m.name)).toEqual(['Mr. Darcy', 'Miss Darcy']);
        expect(possibleMatches(cast.members[1], cast.members)).toEqual([]);
        expect(cast.resolve(draft)).toBe(draft);
    });

    it('stages all eligible links, keeps exclusions across changes, and resets just one name', () => {
        const drafts = [scene('Darcy', 'Lizzy'), scene('Darcy'), scene('Darcy', 'Mr. Darcy'), scene('Elizabeth')];
        const cast = new ImportCast(drafts);
        const [darcy, lizzy, target, elizabeth] = cast.members;
        const [first, excluded, third] = darcy.appearances;
        cast.choose(lizzy, lizzy.appearances[0], { mode: 'alias', target: elizabeth });
        expect(cast.chooseAll(darcy, { mode: 'alias', target })).toBe(true);
        expect(cast.aliasesFor('Mr. Darcy')).toEqual(['Darcy']);
        expect(cast.preview(first)).toBe('[[Mr. Darcy|Darcy]], [[Elizabeth|Lizzy]]');
        expect(cast.preview(third)).toBe('[[Mr. Darcy|Darcy]]');
        expect(cast.chooseAll(target, { mode: 'merge', target: darcy })).toBe(false);
        expect(cast.chooseAll(darcy, { mode: 'merge', target: lizzy })).toBe(false);
        cast.choose(darcy, excluded);
        expect(cast.aliasesFor('Mr. Darcy')).toEqual([]);
        expect(cast.resolve(drafts[1])).toBe(drafts[1]);
        cast.chooseAll(darcy, { mode: 'merge', target });
        expect(cast.preview(first)).toBe('[[Mr. Darcy]], [[Elizabeth|Lizzy]]');
        expect(cast.preview(excluded)).toBe('[[Darcy]]');
        expect(cast.preview(third)).toBe('[[Mr. Darcy]]');
        cast.editIndividually(darcy);
        expect(darcy.bulk).toBeUndefined();
        expect(cast.preview(third)).toBe('[[Mr. Darcy]]');
        cast.chooseAll(darcy);
        expect(cast.preview(first)).toBe('[[Darcy]], [[Elizabeth|Lizzy]]');
        expect(cast.resolve(drafts[2])).toBe(drafts[2]);
    });

    it('can assign the same word to different people by scene, clear it, and restrict bio aliases', () => {
        const drafts = [scene('Fox'), scene('Fox'), scene('Alice', 'Bob')];
        const cast = new ImportCast(drafts);
        const [fox, alice, bob] = cast.members;
        const [first, second] = fox.appearances;
        cast.choose(fox, first, { mode: 'alias', target: alice });
        expect(cast.preview(first)).toBe('[[Alice|Fox]]');
        expect(cast.resolve(drafts[1])).toBe(drafts[1]);
        expect(cast.aliasesFor('Alice')).toEqual([]);
        cast.choose(fox, second, { mode: 'alias', target: bob });
        expect(cast.aliasesFor('Alice')).toEqual([]);
        expect(cast.aliasesFor('Bob')).toEqual([]);
        cast.choose(fox, second, { mode: 'alias', target: alice });
        expect(cast.aliasesFor('Alice')).toEqual(['Fox']);
        expect(cast.choose(alice, alice.appearances[0], { mode: 'merge', target: bob })).toBe(false);
        expect(cast.choose(bob, bob.appearances[0], { mode: 'merge', target: fox })).toBe(false);
        cast.choose(fox, second);
        expect(cast.resolve(drafts[1])).toBe(drafts[1]);
        expect(cast.aliasesFor('Alice')).toEqual([]);
    });

    it('retains POV order, counts each scene once and leaves originals and other properties alone', async () => {
        const drafts = [scene('Darcy', 'Elizabeth', 'Mr. Darcy'), scene('Darcy')];
        const cast = new ImportCast(drafts);
        const [darcy, , target] = cast.members;
        cast.choose(darcy, darcy.appearances[0], { mode: 'alias', target });
        cast.choose(darcy, darcy.appearances[1], { mode: 'merge', target });
        const resolved = drafts.map(draft => cast.resolve(draft));
        expect(resolved[0].frontmatter).toEqual({ Character: ['[[Mr. Darcy|Darcy]]', '[[Elizabeth]]'], Place: ['[[Hall]]'] });
        expect(resolved[1].frontmatter?.Character).toEqual(['[[Mr. Darcy]]']);
        expect(drafts[0]).toEqual(scene('Darcy', 'Elizabeth', 'Mr. Darcy'));
        const service = new OnboardingService({} as RadialTimelinePlugin); // SAFE: no AI or file access
        const bios = await service.enrichEntities(resolved, { kinds: ['character'], generateSummaries: false });
        expect(bios.map(({ name, sceneCount }) => [name, sceneCount])).toEqual([['Mr. Darcy', 2], ['Elizabeth', 1]]);
    });

    it('keeps carried YAML targets, labels and punctuation without making a local bio from a path', () => {
        const carried = deterministicExtraction({
            knownSynopsis: null, knownMetadata: { Character: '[[People/Darcy|Darcy, Fitzwilliam]]; [[Elizabeth|Lizzy]], Jane' }
        });
        expect(buildSceneFrontmatter(carried, { actCount: 3 }).Character).toEqual([
            '[[People/Darcy|Darcy, Fitzwilliam]]', '[[Elizabeth|Lizzy]]', '[[Jane]]'
        ]);
        expect(linkedCharacters(carried)).toEqual(['Elizabeth', 'Jane']);
    });

    it('only records unclaimed aliases on newly created character notes', async () => {
        const created: string[] = [];
        const updates: Record<string, unknown>[] = [];
        const service = new OnboardingService({
            app: {
                vault: {
                    getMarkdownFiles: () => [{ path: 'Character/Darcy.md' }],
                    getAbstractFileByPath: (path: string) => path === 'Character/Darcy.md' ? {} : undefined,
                    createFolder: async () => {},
                    create: async (path: string) => {
                        created.push(path);
                        return Object.create(TFile.prototype);
                    }
                },
                fileManager: {
                    processFrontMatter: async (_file: TFile, change: (data: Record<string, unknown>) => void) => {
                        const fields = {};
                        change(fields);
                        updates.push(fields);
                    }
                }
            }
        } as unknown as RadialTimelinePlugin); // SAFE: this method only needs the in-memory vault and file manager
        const character = { kind: 'character' as const, sceneCount: 1, role: '', summary: '' };
        await service['createEntityNotes']('Draft', [
            { ...character, name: 'Darcy', summary: 'Must never be written.' },
            { ...character, name: 'Mr. Darcy', aliases: ['Darcy', 'Fitzwilliam'] }
        ], 'Draft');
        expect(created).toEqual(['Character/Mr. Darcy.md']);
        expect(updates).toEqual([{ aliases: ['Fitzwilliam'] }]);
    });

    it('reviewing one plain name leaves carried paths and unusual characters in place', () => {
        const extracted = deterministicExtraction({ knownSynopsis: null, knownMetadata: {
            Character: '[[People/Jane|Janey]]; Darcy; Jekyll/Hyde; Agent #7; Darcy [the elder]'
        } });
        const draft = scene(...linkedCharacters(extracted));
        draft.frontmatter = buildSceneFrontmatter(extracted, { actCount: 3 });
        expect(draft.characters).toEqual(['Darcy', 'Jekyll Hyde', 'Agent 7', 'Darcy the elder']);
        const cast = new ImportCast([draft, scene('Darcy'), scene('Mr. Darcy')]);
        const darcy = cast.members.find(m => m.name === 'Darcy')!;
        const target = cast.members.find(m => m.name === 'Mr. Darcy')!;
        expect(darcy.appearances).toHaveLength(2);
        cast.chooseAll(darcy, { mode: 'alias', target });
        const result = cast.resolve(draft);
        expect(result.frontmatter?.Character).toEqual([
            '[[People/Jane|Janey]]', '[[Mr. Darcy|Darcy]]', '[[Jekyll Hyde|Jekyll/Hyde]]', '[[Agent 7|Agent #7]]', '[[Darcy the elder]]'
        ]);
        expect(result.characters).toEqual(['Mr. Darcy', 'Jekyll Hyde', 'Agent 7', 'Darcy the elder']);
        cast.choose(darcy, darcy.appearances[1]);
        cast.editIndividually(darcy);
        cast.chooseAll(darcy, { mode: 'merge', target });
        expect(darcy.appearances[1].choice).toBeUndefined();
    });

    it('leaves unfamiliar YAML intact', () => {
        const draft = scene('Lizzy', 'Elizabeth');
        draft.frontmatter = { Character: ['[[People/Lizzy|L]]', '[[Elizabeth]]'] };
        expect(new ImportCast([draft]).members).toEqual([]);
    });
});

describe('Cast audit', () => {
    it('reads only the selected book, resolves labels relative to each scene and previews both notes without writing', () => {
        const settings = {
            books: [{ id: 'one', sourceFolder: 'Book/', title: 'First' }, { id: 'two', sourceFolder: 'Book/Other', title: 'Second' }],
            activeBookId: 'one', enableCustomMetadataMapping: true, frontmatterMappings: { Kind: 'Class' }
        } as unknown as RadialTimelineSettings; // SAFE: fixture only needs the book and mapping settings
        const notes: Record<string, unknown> = {
            'Book/1.md': { Kind: 'Scene', Character: ['[[Darcy|D]]', '[[People/Darcy]]'] },
            'Book/2.md': { Kind: 'Scene', Character: '[[Darcy#Early life|D]]' },
            'Book/Other/3.md': { Kind: 'Scene', Character: '[[Outside]]' },
            'Book/4.md': { Kind: 'Beat', Character: '[[Skipped]]' },
            'People/Darcy.md': { Class: 'Character', aliases: ['D'], Book: 'First' },
            'Elsewhere/Darcy.md': { Class: 'Character', Book: 'Second' }
        };
        const original = JSON.stringify(notes);
        const app = {
            vault: { getMarkdownFiles: () => Object.keys(notes).map(path => ({ path })) },
            metadataCache: {
                getFileCache: ({ path }: { path: string }) => ({ frontmatter: notes[path] }),
                getFirstLinkpathDest: (name: string, path: string) => name.includes('#') ? null : ({
                    basename: 'Darcy', path: path === 'Book/1.md' ? 'People/Darcy.md' : 'Elsewhere/Darcy.md'
                })
            }
        } as unknown as App; // SAFE: read-only fixture has no vault mutation APIs
        const audit = auditCast(app, settings)!;
        expect(audit.members).toHaveLength(2);
        const [source, target] = audit.members;
        expect(source.bio).toMatchObject({ aliases: ['D'], book: 'First', character: true });
        expect(source.appearances).toHaveLength(2);
        expect(source.appearances[0].title).toBe('1.md');
        expect(target.bio?.book).toBe('Second');
        expect(target.appearances[0]).toMatchObject({ original: '[[Darcy#Early life|D]]', display: 'D' });
        expect(castLink(source.appearances[0], { mode: 'alias', target })).toBe('[[Elsewhere/Darcy|D]]');
        expect(castLink(source.appearances[0], { mode: 'merge', target })).toBe('[[Elsewhere/Darcy|Darcy]]');
        expect(JSON.stringify(notes)).toBe(original);
    });

    it('suggests the links the importer writes: a note by its name, no folder path on show, none that is broken', () => {
        const notes: Record<string, unknown> = {
            'Book/1.md': { Class: 'Scene', Character: ['[[Lizzy]]', 'Agent #7', 'Jekyll/Hyde', 'Darcy, Jr', '[[Cast/Jane]]', '???'] },
            'Character/Elizabeth.md': { Class: 'Character' },
            'Character/Agent 7.md': { Class: 'Character' },
            'Book/2.md': { Class: 'Scene', Character: ['[[Elizabeth]]'] },
        };
        const file = (path: string) => path in notes ? { path, basename: path.slice(path.lastIndexOf('/') + 1, -3) } : null;
        const app = {
            vault: { getMarkdownFiles: () => Object.keys(notes).map(file), getFileByPath: file },
            metadataCache: {
                getFileCache: ({ path }: { path: string }) => ({ frontmatter: notes[path] }),
                getFirstLinkpathDest: (name: string) => file('Character/' + name + '.md'),
            }
        } as unknown as App; // SAFE: read-only fixture has no vault mutation APIs
        const settings = { books: [{ id: 'one', sourceFolder: 'Book', title: 'First' }], activeBookId: 'one' } as unknown as RadialTimelineSettings; // SAFE: only the book is read
        const { members } = auditCast(app, settings)!;
        const lizzy = members.find(person => person.name === 'Lizzy')!.appearances[0];
        const merged = members.map(target => castLink(lizzy, { mode: 'merge', target }));
        expect(merged).toEqual(['[[Lizzy]]', '[[Agent 7]]', '[[Jekyll Hyde|Jekyll/Hyde]]', '[[Darcy Jr]]', '[[Cast/Jane|Jane]]', '[[Elizabeth]]']);
        const extracted = deterministicExtraction({ knownSynopsis: null, knownMetadata: { Character: 'Agent #7; Jekyll/Hyde' } });
        const target = members.find(person => person.name === 'Elizabeth')!;
        const alias = (name: string) => castLink(members.find(person => person.appearances[0].original === name)!.appearances[0], { mode: 'alias', target });
        expect(alias('Agent #7')).toBe('[[Elizabeth|Agent #7]]');
        expect(buildSceneFrontmatter(extracted, { actCount: 3 }).Character).toEqual(['[[Agent 7|Agent #7]]', merged[2]]);
        expect(alias('[[Cast/Jane]]')).toBe('[[Elizabeth|Jane]]');
    });
});
