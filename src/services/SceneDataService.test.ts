import { makeFile } from '../../tests/helpers/obsidianFixtures';
import { describe, expect, it } from 'vitest';
import type { App } from 'obsidian';
import { SceneDataService } from './SceneDataService';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { getBookMetaStatus } from '../publishing/activeBookNotes';
import type RadialTimelinePlugin from '../main';

describe('SceneDataService beat ingest', () => {
    it('loads legacy Description as canonical Purpose without carrying Description internally', async () => {
        const beatFile = makeFile('Story/1 Cold Open.md');
        const app = {
            vault: {
                getMarkdownFiles: () => [beatFile],
            },
            metadataCache: {
                getFileCache: () => ({
                    frontmatter: {
                        Class: 'Beat',
                        Description: 'Legacy purpose',
                        'Beat Model': 'Custom',
                        Act: 1,
                    }
                })
            }
        } as unknown as App;

        const service = new SceneDataService(app, {
            ...DEFAULT_SETTINGS,
            beatSystem: 'Custom',
            sourcePath: 'Story',
        });

        const items = await service.getSceneData();
        const beat = items.find((item) => item.itemType === 'Beat');

        expect(beat).toBeDefined();
        expect(beat?.Purpose).toBe('Legacy purpose');
        expect('Description' in (beat ?? {})).toBe(false);
    });

    it('keeps the beats of the beat system of the book it is asked to read', async () => {
        const beatFile = makeFile('Other/1.01 Call to Adventure.md');
        const app = {
            vault: { getMarkdownFiles: () => [beatFile] },
            metadataCache: {
                getFileCache: () => ({ frontmatter: { Class: 'Beat', 'Beat Model': "Hero's Journey", Act: 1 } })
            }
        } as unknown as App;
        const workspace = (name: string) => ({ loadedTabIds: ['tab'], activeTabId: 'tab', tabsById: { tab: { name } } });
        const activeBook = { id: 'active', title: 'Active', sourceFolder: 'Active', beatWorkspace: workspace('Save the Cat') };
        const otherBook = { id: 'other', title: 'Other', sourceFolder: 'Other', beatWorkspace: workspace("Hero's Journey") };
        const service = new SceneDataService(app, {
            ...DEFAULT_SETTINGS,
            books: [activeBook, otherBook],
            activeBookId: 'active',
            sourcePath: 'Active',
        } as never); // SAFE: test settings carry only the book fields the beat filter reads

        // Read with the active book's beat system, the other book's beats drop out.
        expect((await service.getSceneData({ sourcePath: 'Other' })).some(item => item.itemType === 'Beat')).toBe(false);
        const items = await service.getSceneData({ sourcePath: 'Other', beatBook: otherBook as never }); // SAFE: as above
        expect(items.some(item => item.itemType === 'Beat')).toBe(true);
    });
});

it.each(['previousSceneAnalysis', 'currentSceneAnalysis', 'nextSceneAnalysis'] as const)('the timeline never shows the author\'s words in %s as Pulse, once they mapped that name', async name => {
    const analysis = { previousSceneAnalysis: ['1 A / Old'], currentSceneAnalysis: ['1 B / Tighten'], nextSceneAnalysis: ['2 A / Good'] };
    const app = {
        vault: { getMarkdownFiles: () => [makeFile('Story/1 Opening.md')], getAbstractFileByPath: () => null },
        metadataCache: { getFileCache: () => ({ frontmatter: { Class: 'Scene', ...analysis, [name]: 'Redo by Friday' } }) },
    } as unknown as App;
    const read = async (frontmatterMappings: Record<string, string>) =>
        (await new SceneDataService(app, { ...DEFAULT_SETTINGS, sourcePath: 'Story', enableCustomMetadataMapping: true, frontmatterMappings }).getSceneData()).find(item => item.itemType === 'Scene');
    expect(await read({ [name]: 'Pulse Update' })).toMatchObject({ ...Object.fromEntries(Object.entries(analysis).map(([key, [line]]) => [key, line])), [name]: undefined });
    expect((await read({}))?.[name]).toBe('Redo by Friday');
});

describe('SceneDataService numeric YAML When', () => {
    it('treats an unquoted YAML year number as date-only, not a clock time', async () => {
        const sceneFile = makeFile('Story/1 Opening.md');
        const backdropFile = makeFile('Story/Backdrop 1811.md');
        const app = {
            vault: {
                getMarkdownFiles: () => [sceneFile, backdropFile],
                getAbstractFileByPath: () => null,
            },
            metadataCache: {
                getFileCache: (file: { path: string }) => ({
                    frontmatter: file.path === sceneFile.path
                        ? { Class: 'Scene', When: 1811, Act: 1 }
                        : { Class: 'Backdrop', When: 1811 }
                }),
                getFirstLinkpathDest: () => null,
            }
        } as unknown as App;

        const service = new SceneDataService(app, {
            ...DEFAULT_SETTINGS,
            sourcePath: 'Story',
        });

        const items = await service.getSceneData();
        const scene = items.find(item => item.itemType === 'Scene');
        const backdrop = items.find(item => item.itemType === 'Backdrop');

        expect(scene?.when).toBeInstanceOf(Date);
        expect(Number.isNaN(scene?.when?.getTime())).toBe(false);
        expect(scene?.whenHasClock).toBe(false);
        expect(backdrop?.when).toBeInstanceOf(Date);
        expect(Number.isNaN(backdrop?.when?.getTime())).toBe(false);
        expect(backdrop?.whenHasClock).toBe(false);
    });
});

describe('SceneDataService Book Details', () => {
    it.each([[['Story/A.md', 'Story/B.md']], [['Story/B.md', 'Story/A.md']]])('uses the first note by path, as Publish does (%s)', async paths => {
        const app = {
            vault: { getMarkdownFiles: () => paths.map(path => makeFile(path)) },
            metadataCache: { getFileCache: (file: { path: string }) => ({ frontmatter: { Class: 'BookMeta', Book: { title: file.path } } }) },
        } as unknown as App; // SAFE: the reader only lists the notes and reads their frontmatter
        const settings = { ...DEFAULT_SETTINGS, sourcePath: 'Story' };
        const { bookMeta } = await new SceneDataService(app, settings).getSceneDataWithBookMeta();
        const publish = getBookMetaStatus({ app, settings } as unknown as RadialTimelinePlugin, 'Story'); // SAFE: as above
        expect(bookMeta?.title).toBe('Story/A.md');
        expect(bookMeta).toEqual(publish.bookMeta);
    });
});
