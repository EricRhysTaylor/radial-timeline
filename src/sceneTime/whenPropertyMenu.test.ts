import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { registerWhenPropertyMenu } from './whenPropertyMenu';

vi.stubGlobal('Element', class {});

type Handler = (...args: unknown[]) => void;

/** A clicked spot in a note's properties, and whether it sits in an embed. */
const spot = (where: { properties?: boolean; embed?: boolean } = {}) => {
    const node = {
        instanceOf: () => true,
        closest: (selector: string) => (selector === '.metadata-container' ? where.properties ?? true : where.embed ?? false) ? node : null,
    };
    return node;
};

function setup(settings: Partial<typeof DEFAULT_SETTINGS> = {}, letterProperties: Record<string, unknown> = { Class: 'Scene', When: '1811-09-23 10:00', Duration: '30 minutes' }) {
    const handlers = new Map<string, Handler>();
    const listeners = new Map<string, Handler>();
    const doc = { addEventListener: (type: string, handler: Handler) => { listeners.set(type, handler); }, removeEventListener: vi.fn() };
    const letter = spot(), villa = spot(), notes = spot(), embed = spot({ embed: true }), popover = spot(), prose = spot({ properties: false });
    const leaf = (path: string, ...targets: unknown[]) => ({ view: { file: new TFile(path), containerEl: { ownerDocument: doc, contains: (node: unknown) => targets.includes(node) } } });
    const leaves = [leaf('Book/12 The Letter.md', letter, embed, prose), leaf('Book/14 The Villa.md', villa), leaf('Notes/Plan.md', notes)];
    const open = vi.fn();
    registerWhenPropertyMenu({
        settings: { ...DEFAULT_SETTINGS, ...settings },
        registerEvent: () => undefined,
        register: () => undefined,
        app: {
            vault: {},
            metadataCache: { getFileCache: (file: TFile) => ({
                frontmatter: file.path === 'Book/12 The Letter.md' ? letterProperties
                    : { Class: file.path.startsWith('Book/') ? 'Scene' : 'Note', When: '1811-10-09 19:30' },
            }) },
            workspace: {
                rootSplit: { doc },
                onLayoutReady: (run: () => void) => run(),
                iterateAllLeaves: (each: (item: unknown) => void) => leaves.forEach(each),
                on: (name: string, handler: Handler) => { handlers.set(name, handler); return {}; },
            },
        },
    } as unknown as RadialTimelinePlugin, open);

    const menuFor = (properties: string[], source = 'property-editor') => {
        const items: Array<{ title: string; click: () => void }> = [];
        const menu = { addItem: (build: (item: unknown) => void) => {
            const made = { title: '', click: () => undefined as void };
            const item = {
                setTitle: (title: string) => { made.title = title; return item; },
                setSection: () => item, setIcon: () => item,
                onClick: (run: () => void) => { made.click = run; return item; },
            };
            build(item);
            items.push(made);
        } };
        handlers.get('property-menu')!(menu, properties, source);
        return items;
    };
    const use = (type: string, target: unknown) => listeners.get(type)!({ targetNode: target });
    const rightClick = (target: unknown, properties: string[], source?: string) => {
        use('contextmenu', target);
        return menuFor(properties, source);
    };
    return { use, rightClick, menuFor, open, letter, villa, notes, embed, popover, prose };
}

describe('Edit scene time in the When property’s menu', () => {
    let vault: ReturnType<typeof setup>;
    beforeEach(() => { vault = setup(); });

    it('opens Scene time for the scene whose When was clicked, whichever pane it is in', () => {
        for (const [target, path] of [[vault.letter, 'Book/12 The Letter.md'], [vault.villa, 'Book/14 The Villa.md']] as const) {
            const items = vault.rightClick(target, ['When']);
            expect(items.map(item => item.title)).toEqual(['Edit scene time']);
            items[0].click();
            expect((vault.open.mock.lastCall![0] as TFile).path).toBe(path);
        }
    });

    const mapping = { enableCustomMetadataMapping: true, frontmatterMappings: { StoryDate: 'When', Kind: 'Class' } };

    it('knows When and Class in any letter case and under the author’s own names for them', () => {
        const lower = setup({}, { class: 'Scene', when: '1811-09-23 10:00' });
        expect(lower.rightClick(lower.letter, ['when'])).toHaveLength(1);
        const mapped = setup(mapping, { Kind: 'Scene', StoryDate: '1811-09-23 10:00' });
        expect(mapped.rightClick(mapped.letter, ['StoryDate'])).toHaveLength(1);
    });

    it('shows only on the property Scene time saves, when two stand for When', () => {
        for (const [first, second] of [['When', 'StoryDate'], ['StoryDate', 'When']]) {
            const both = setup(mapping, { Class: 'Scene', [first]: '1811-09-23 10:00', [second]: '1811-09-24 10:00' });
            expect(both.rightClick(both.letter, [first])).toHaveLength(1);
            expect(both.rightClick(both.letter, [second])).toEqual([]);
        }
    });

    it('stays off other properties, a selection of several, other notes and tables', () => {
        expect(vault.rightClick(vault.letter, ['Duration'])).toEqual([]);
        expect(vault.rightClick(vault.letter, ['When', 'Duration'])).toEqual([]);
        expect(vault.rightClick(vault.notes, ['When'])).toEqual([]);
        expect(vault.rightClick(vault.letter, ['When'], 'bases-table-header')).toEqual([]);
    });

    it('offers nothing when it can’t tell which note the property belongs to', () => {
        expect(vault.rightClick(vault.embed, ['When'])).toEqual([]);
        expect(vault.rightClick(vault.popover, ['When'])).toEqual([]);
        expect(vault.rightClick(vault.prose, ['When'])).toEqual([]);
    });

    it('follows a click or a key on the icon, even after a right-click in another scene', () => {
        for (const type of ['click', 'keydown']) {
            vault.use('contextmenu', vault.letter); // on the property's name: Obsidian opens its text menu, not this one
            vault.use(type, vault.villa);
            vault.menuFor(['When'])[0].click();
            expect((vault.open.mock.lastCall![0] as TFile).path).toBe('Book/14 The Villa.md');
        }
    });

    it('never reuses an earlier click', () => {
        expect(vault.rightClick(vault.letter, ['When'])).toHaveLength(1);
        expect(vault.menuFor(['When'])).toEqual([]);
    });
});
