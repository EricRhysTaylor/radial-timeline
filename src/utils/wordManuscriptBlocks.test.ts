import { makeFile } from '../../tests/helpers/obsidianFixtures';
import { describe, expect, it } from 'vitest';
import type { TFile, Vault } from 'obsidian';
import { assembleManuscript } from './manuscript';
import { buildWordSceneMarker, buildWordTitlePage, roundManuscriptWordCount } from './wordManuscriptBlocks';

function makeVault(contents: Record<string, string>): Vault {
    return { read: async (file: TFile) => contents[file.path] || '' } as unknown as Vault;
}

describe('buildWordSceneMarker', () => {
    it('writes a centered # with the scene ID hidden', () => {
        const marker = buildWordSceneMarker({ sceneBreak: true, sceneId: 'scn_ebbe96aa' });
        expect(marker).toContain('```{=openxml}');
        expect(marker).toContain('<w:pStyle w:val="SceneBreak"/>');
        expect(marker).toContain('<w:t xml:space="preserve">#</w:t>');
        expect(marker).toContain('<w:r><w:rPr><w:vanish/></w:rPr><w:t xml:space="preserve"> scn_ebbe96aa</w:t></w:r>');
    });

    it('hides the whole paragraph when a scene opens a chapter', () => {
        const marker = buildWordSceneMarker({ sceneBreak: false, sceneId: 'scn_ebbe96aa' });
        expect(marker).toContain('<w:pPr><w:pStyle w:val="SceneBreak"/><w:rPr><w:vanish/></w:rPr></w:pPr>');
        expect(marker).not.toContain('>#<');
    });

    it('writes only the # without an ID, and nothing at a chapter start', () => {
        expect(buildWordSceneMarker({ sceneBreak: true })).not.toContain('vanish');
        expect(buildWordSceneMarker({ sceneBreak: false })).toBe('');
    });
});

describe('roundManuscriptWordCount', () => {
    it.each([[116_637, 117_000], [116_300, 116_000], [15_499, 15_000], [640, 600], [30, 100], [0, 0]])('%i words → %i', (words, rounded) => {
        expect(roundManuscriptWordCount(words)).toBe(rounded);
    });
});

describe('buildWordTitlePage', () => {
    it('puts contact top left, word count top right, then title and byline', () => {
        const page = buildWordTitlePage({
            contactLines: ['Jane Author', '', '  jane@example.com  '],
            wordCount: 116_637,
            title: 'Shail & Trisan',
            author: 'Jane Author',
            pageBreak: true,
        });
        expect(page).toContain('<w:t xml:space="preserve">Jane Author</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t xml:space="preserve">About 117,000 words</w:t>');
        expect(page).toContain('<w:t xml:space="preserve">jane@example.com</w:t>');
        expect(page).toContain('Shail &amp; Trisan');
        expect(page).toContain('by Jane Author');
        expect(page).toContain('<w:type w:val="nextPage"/>');
        // Two contact lines (blank dropped), title, byline.
        expect(page.match(/<w:p>/g)).toHaveLength(4);
    });

    it('lets a following chapter heading start the next page', () => {
        const page = buildWordTitlePage({ contactLines: [], wordCount: 900, pageBreak: false });
        expect(page).toContain('<w:type w:val="continuous"/>');
        expect(page).toContain('About 900 words');
    });
});

describe('assembleManuscript word-scene-break', () => {
    const files = [
        makeFile('Scenes/1 Training at Academy Field.md'),
        makeFile('Scenes/2 Murder.md'),
        makeFile('Scenes/3 Epilogue.md'),
    ];
    const vault = makeVault({
        [files[0].path]: '---\nClass: Scene\nid: scn_aaaa1111\n---\n\nOne two three.',
        [files[1].path]: '---\nClass: Scene\nid: scn_bbbb2222\n---\n\nFour five.',
        [files[2].path]: '---\nClass: Scene\nid: scn_cccc3333\n---\n\nSix.',
    });
    const chapter = (file: TFile, title: string) => ({
        sourcePath: file.path, sourceType: 'Scene' as const, title, resolvedScenePath: file.path, resolvedTimelinePosition: 1,
    });
    const chapterMarkersByScenePath = {
        [files[0].path]: [chapter(files[0], 'Chapter 1')],
        [files[2].path]: [chapter(files[2], 'Epilogue')],
    };

    it('drops file names, breaks between scenes and hides every scene ID', async () => {
        const result = await assembleManuscript(files, vault, undefined, false, undefined, false,
            { title: 'Shail + Trisan', author: 'Jane Author' }, undefined, {
                sceneHeadingRenderMode: 'word-scene-break',
                includeSceneIdInHeading: true,
                chapterMarkersByScenePath,
                wordTitlePage: { contactLines: ['Jane Author'] },
            });
        expect(result.text).not.toMatch(/^## /m);
        expect(result.text).not.toContain('Training at Academy Field');
        expect(result.text).not.toContain('Murder');
        expect(result.text).toContain('# Chapter 1');
        expect(result.text).toContain('# Epilogue');
        // One visible break: between scenes 1 and 2. Scenes 1 and 3 open chapters.
        expect(result.text.match(/<w:t xml:space="preserve">#<\/w:t>/g)).toHaveLength(1);
        for (const id of ['scn_aaaa1111', 'scn_bbbb2222', 'scn_cccc3333']) expect(result.text).toContain(id);
        // Title page first; the chapter heading starts page 2, so no extra break.
        expect(result.text.startsWith('```{=openxml}')).toBe(true);
        expect(result.text).toContain('About 100 words');
        expect(result.text).toContain('<w:type w:val="continuous"/>');
    });

    it('writes plain # breaks and no IDs for a reading copy', async () => {
        const result = await assembleManuscript(files, vault, undefined, false, undefined, false, undefined, undefined, {
            sceneHeadingRenderMode: 'word-scene-break',
            includeSceneIdInHeading: false,
        });
        expect(result.text).not.toContain('scn_');
        expect(result.text.match(/<w:t xml:space="preserve">#<\/w:t>/g)).toHaveLength(2);
    });
});
