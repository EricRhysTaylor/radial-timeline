import { strFromU8, unzipSync } from 'fflate';
import { Platform } from 'obsidian';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../main';
import { runPandocOnContent } from '../utils/exportFormats';
import type { ReviewMark } from './reviewModel';
import type { StudioBook } from './studioModel';
import { addWordNotes } from './wordNotes';
import { openWithDeviceApp } from '../utils/obsidianInternals';
import { notices } from '../../tests/mocks/fakeDom';
import { t } from '../i18n';
import { offerToWord, writeCopy } from './wordReview';

vi.mock('../../tests/mocks/obsidian', async original => {
    const dom = await import('../../tests/mocks/fakeDom');
    return { ...await original(), Notice: dom.FakeNotice };
});
vi.mock('../utils/obsidianInternals', async importOriginal => ({
    ...await importOriginal<typeof import('../utils/obsidianInternals')>(),
    openWithDeviceApp: vi.fn(),
}));

vi.mock('../utils/exportFormats', async importOriginal => ({
    ...await importOriginal<typeof import('../utils/exportFormats')>(),
    runPandocOnContent: vi.fn(),
}));
// Placing comments needs the browser's XML parser; the real one is checked on an iPad.
vi.mock('./wordNotes', async importOriginal => ({
    ...await importOriginal<typeof import('./wordNotes')>(),
    addWordNotes: vi.fn((bytes: Uint8Array) => bytes),
}));

const SCENE = '---\nClass: Scene\nid: scn_aaaabbbb\n---\nShe said *no*. %%private%%';
const mark: ReviewMark = {
    id: 'm', path: 'Book/1 First.md', sceneId: 'scn_aaaabbbb', quote: 'no', kind: 'question', note: 'Clear?',
    tags: [], replacement: '', prefix: '', suffix: '', position: 0, resolved: false,
};
const book = { scenes: [{ sceneId: 'scn_aaaabbbb', path: 'Book/1 First.md', title: 'First', index: 0 }] } as unknown as StudioBook;

function setup(existing: string[], onLook = () => {}) {
    const saved = new Map<string, ArrayBuffer>();
    const plugin = {
        settings: { manuscriptOutputFolder: 'Exports' },
        app: { vault: {
            getFileByPath: (path: string) => ({ path }),
            read: async () => SCENE,
            createFolder: async () => undefined,
            createBinary: async (path: string, bytes: ArrayBuffer) => { saved.set(path, bytes); },
            adapter: { exists: async (path: string) => { onLook(); return existing.includes(path) || saved.has(path); } },
        } },
    } as unknown as RadialTimelinePlugin;
    const write = (current = () => true) => writeCopy(plugin, book, 'Writer', [{ mark, text: 'Studio · Question · Clear?' }], false, current);
    return { saved, write, plugin };
}

describe('the Word copy of Studio notes on a tablet', () => {
    beforeEach(() => { vi.clearAllMocks(); Platform.isMobile = true; });
    afterEach(() => { Platform.isMobile = false; });

    it('writes the file without Pandoc, beside earlier copies', async () => {
        const { saved, write } = setup(['Exports/Studio review.docx']);
        expect(await write()).toBe('Exports/Studio review (2).docx');
        expect(await write()).toBe('Exports/Studio review (3).docx');
        expect(runPandocOnContent).not.toHaveBeenCalled();
        const xml = strFromU8(unzipSync(new Uint8Array(saved.get('Exports/Studio review (2).docx')!))['word/document.xml']);
        expect(xml).toContain('Scene 1 · scn_aaaabbbb');
        expect(xml).toContain('<w:i/></w:rPr><w:t xml:space="preserve">no</w:t>');
        expect(xml).not.toContain('private');
        expect(addWordNotes).toHaveBeenCalledWith(expect.anything(), [expect.objectContaining({ heading: 'Scene 1 · scn_aaaabbbb' })], 'Writer', expect.any(Function));
    });

    it('saves nothing when a comment can’t be placed or the review has moved on', async () => {
        const { saved, write } = setup([]);
        vi.mocked(addWordNotes).mockImplementationOnce(() => { throw new Error('Cannot place'); });
        await expect(write()).rejects.toThrow('Cannot place');
        await expect(write(() => false)).rejects.toThrow();
        expect(saved.size).toBe(0);
    });

    it('saves nothing when the review moves on while the file name is chosen', async () => {
        let current = true;
        const { saved, write } = setup([], () => { current = false; });
        await expect(write(() => current)).rejects.toThrow();
        expect(saved.size).toBe(0);
    });

    it.each([
        ['the iPad refuses it', () => vi.mocked(openWithDeviceApp).mockRejectedValueOnce(new Error('No app')), 1],
        ['Obsidian has no way to open it', () => vi.mocked(openWithDeviceApp).mockResolvedValueOnce(false), 1],
        ['it opens', () => vi.mocked(openWithDeviceApp).mockResolvedValueOnce(true), 0],
    ])('counts a saved copy as done when %s, and speaks only if it stayed shut', async (_, answer, said) => {
        const { plugin } = setup([]);
        notices.length = 0;
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        answer();
        await expect(offerToWord(plugin.app, 'Exports/Studio review.docx')).resolves.toBeUndefined();
        expect(notices).toEqual(Array(said).fill(t('ui.exportDeliveryReviewModal.fileNotOpened')));
    });
});
