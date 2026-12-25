import { describe, expect, it, vi } from 'vitest';
import type { MetadataCache, Vault } from 'obsidian';
import { TFile } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import * as aiClientModule from '../runtime/aiClient';
import { cleanEvidenceBody } from '../../inquiry/utils/evidenceCleaning';
import {
    FORECAST_CHARS_PER_TOKEN,
    buildCanonicalGossamerExecutionEstimate,
    estimateGossamerTokens,
    estimateInquiryTokens
} from './estimateTokensFromVault';

describe('estimateInquiryTokens', () => {
    const file = new TFile('Book 1/01 Scene.md');
    const bookProfiles = [{ id: 'book-1', title: 'Book 1', sourceFolder: 'Book 1' }];

    const makeVault = (rawByPath: Record<string, string>): Vault => ({
        getMarkdownFiles: () => [file],
        read: async (target: TFile) => rawByPath[target.path] || '',
    } as unknown as Vault);

    const makeMetadataCache = (frontmatterByPath: Record<string, Record<string, unknown>>): MetadataCache => ({
        getFileCache: (target: TFile) => ({ frontmatter: frontmatterByPath[target.path] || {} }),
    } as unknown as MetadataCache);

    it('applies cleanEvidenceBody before counting body evidence', async () => {
        const raw = `---
Class: Scene
Summary: A short summary
---
Before.
<!-- hidden -->
%% remove %%
After.`;
        const cleaned = cleanEvidenceBody(raw);
        const label = `scene: ${file.path}`;
        const expectedChars = label.length + cleaned.length + 6;
        const expectedTokens = Math.ceil(expectedChars / FORECAST_CHARS_PER_TOKEN);

        const result = await estimateInquiryTokens({
            vault: makeVault({ [file.path]: raw }),
            metadataCache: makeMetadataCache({
                [file.path]: { Class: 'scene', Summary: 'A short summary' }
            }),
            bookProfiles,
            inquirySources: {
                scanRoots: ['/Book 1/'],
                resolvedScanRoots: ['/Book 1/'],
                classScope: ['/'],
                classes: [{
                    className: 'scene',
                    enabled: true,
                    bookScope: 'full',
                    sagaScope: 'none',
                    referenceScope: 'none'
                }]
            }
        });

        expect(result.evidenceLabel).toBe('Bodies');
        expect(result.corpus.evidenceChars).toBe(expectedChars);
        expect(result.corpus.estimatedTokens).toBe(expectedTokens);
        expect(result.corpus.sceneCount).toBe(1);
        expect(result.corpus.outlineCount).toBe(0);
        expect(result.corpus.method).toBe('rt_chars_heuristic');
    });

    it('counts only Summary field content when summaries mode is active', async () => {
        const raw = `---
Class: Scene
Summary: Summary only evidence.
---
This very long body should not be counted when summary mode is selected.`;
        const summary = 'Summary only evidence.';
        const label = `scene: ${file.path}`;
        const expectedChars = label.length + summary.length + 6;
        const expectedTokens = Math.ceil(expectedChars / FORECAST_CHARS_PER_TOKEN);

        const result = await estimateInquiryTokens({
            vault: makeVault({ [file.path]: raw }),
            metadataCache: makeMetadataCache({
                [file.path]: { Class: 'scene', Summary: summary }
            }),
            bookProfiles,
            inquirySources: {
                scanRoots: ['/Book 1/'],
                resolvedScanRoots: ['/Book 1/'],
                classScope: ['/'],
                classes: [{
                    className: 'scene',
                    enabled: true,
                    bookScope: 'summary',
                    sagaScope: 'none',
                    referenceScope: 'none'
                }]
            }
        });

        expect(result.evidenceLabel).toBe('Summaries');
        expect(result.corpus.evidenceChars).toBe(expectedChars);
        expect(result.corpus.estimatedTokens).toBe(expectedTokens);
        expect(result.corpus.sceneCount).toBe(1);
        expect(result.corpus.outlineCount).toBe(0);
        expect(result.corpus.method).toBe('rt_chars_heuristic');
    });

    it('passes bypassRoleTemplate: true when preparing the canonical Gossamer execution estimate', async () => {
        const prepareRunEstimate = vi.fn(async () => ({
            ok: true as const,
            estimate: {
                estimatedInputTokens: 4200,
                tokenEstimateMethod: 'provider_count' as const,
                promptEnvelopeCharsAdded: 800,
                maxOutputTokens: 4000,
            },
        }));
        const spy = vi.spyOn(aiClientModule, 'getAIClient').mockReturnValue({
            prepareRunEstimate,
        } as unknown as ReturnType<typeof aiClientModule.getAIClient>);
        try {
            await buildCanonicalGossamerExecutionEstimate({
                plugin: {} as RadialTimelinePlugin,
                provider: 'anthropic',
                modelId: 'claude-opus-5-5',
                promptText: 'Scene 1 text',
            });
            expect(prepareRunEstimate).toHaveBeenCalledWith(expect.objectContaining({
                feature: 'Gossamer',
                bypassRoleTemplate: true,
            }));
        } finally {
            spy.mockRestore();
        }
    });

    it('logs why the Gossamer request could not be estimated', async () => {
        const spy = vi.spyOn(aiClientModule, 'getAIClient').mockReturnValue({
            prepareRunEstimate: async () => { throw new Error('No such model. Authorization: Bearer abcdefgh12345678'); },
        } as unknown as ReturnType<typeof aiClientModule.getAIClient>); // SAFE: the estimate calls only this method
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const vault = makeVault({ [file.path]: 'Scene text.' });
        const metadataCache = makeMetadataCache({ [file.path]: { Class: 'Scene' } });
        try {
            const result = await estimateGossamerTokens({
                plugin: {
                    app: { vault: { ...vault, getAbstractFileByPath: () => file }, metadataCache },
                    settings: { sourcePath: 'Book 1', books: [], activeBookId: '' },
                    getSceneData: async () => [{ itemType: 'Scene', path: file.path, title: '01 Scene' }],
                } as unknown as RadialTimelinePlugin, // SAFE: the forecast reads only the scenes and their notes
                vault, metadataCache, provider: 'anthropic', modelId: 'claude-opus-5-5',
                beatSystem: 'Save The Cat', beats: [{ beatName: 'Opening Image', beatNumber: 1, idealRange: '0-1' }],
            });
            expect(result.providerExecutionEstimate.method).toBe('unavailable');
            const logged = warn.mock.calls.find(call => String(call[0]).includes('Could not estimate the Gossamer request'));
            expect(logged?.[1]).toMatch(/^No such model\./);
            expect(logged?.[1]).not.toContain('abcdefgh12345678');
        } finally {
            spy.mockRestore();
            warn.mockRestore();
        }
    });
});
