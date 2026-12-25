import { describe, expect, it, vi } from 'vitest';
import { TFile, type App } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import { forecastVaultFeatures, resolveGossamerProviderCount } from './vaultForecast';
import { InquiryCorpusSetupError } from '../../inquiry/corpusSetupError';

describe('Gossamer card total', () => {
    it('uses the real request count, the one the run checks, even though it is counted locally', () => {
        // The Odyssey: ~152.7k of scenes plus ~10k for the prompt, beats and schema.
        const count = resolveGossamerProviderCount(true, {
            providerExecutionEstimate: { estimatedTokens: 163_900, method: 'heuristic_chars', promptEnvelopeCharsAdded: 0 },
            providerExecutionIsCanonical: true
        });
        expect(count).toEqual({ source: 'local_estimate', tokens: 163_900 });
    });

    it('leaves the stand-in out, so the card sums its own lines before the book has beats', () => {
        const count = resolveGossamerProviderCount(true, {
            providerExecutionEstimate: { estimatedTokens: 155_000, method: 'heuristic_chars', promptEnvelopeCharsAdded: 8_000 },
            providerExecutionIsCanonical: false
        });
        expect(count).toEqual({ source: 'unavailable' });
    });

    it('has no total without an engine', () => {
        const count = resolveGossamerProviderCount(false, {
            providerExecutionEstimate: { estimatedTokens: 163_900, method: 'heuristic_chars', promptEnvelopeCharsAdded: 0 },
            providerExecutionIsCanonical: true
        });
        expect(count).toEqual({ source: 'unavailable' });
    });

    it('keeps Gossamer scene forecast healthy and records inquiry.error when an Inquiry summary is missing', async () => {
        const sceneFile = new TFile('Book 1 Shail + Trisan/8 Shail at Clinic.md');
        const app = {
            vault: {
                getMarkdownFiles: () => [sceneFile],
                getAbstractFileByPath: (p: string) => (p === sceneFile.path ? sceneFile : null),
                cachedRead: async () => 'x'.repeat(16_000),
                read: async () => 'x'.repeat(16_000),
            },
            metadataCache: {
                getFileCache: () => ({ frontmatter: { SceneNumber: 8 } }),
            },
        } as unknown as App;
        const plugin = {
            app,
            settings: { sourcePath: 'Book 1 Shail + Trisan', books: [], activeBookId: '' },
            getSceneData: async () => [{ itemType: 'Scene', path: sceneFile.path, title: '8 Shail at Clinic', sceneNumber: 8 }],
        } as unknown as RadialTimelinePlugin;

        const summaryError = 'Selected Inquiry Summary is missing: "Book 1 Shail + Trisan/8 Shail at Clinic.md". Choose Full explicitly or exclude this note.';
        const forecasts = await forecastVaultFeatures({
            plugin,
            app,
            corpus: {
                scope: 'book',
                activeBookId: 'b1',
                scopeLabel: 'Book 1 Shail + Trisan',
                manifestEntries: [{ path: sceneFile.path, mtime: 1, class: 'scene', mode: 'summary', isTarget: false }],
                requestTokens: 0,
                corpus: {
                    sceneCount: 1,
                    outlineCount: 0,
                    referenceCount: 0,
                    evidenceChars: 0,
                    estimatedTokens: 0,
                    method: 'rt_pending',
                    breakdown: { scenesTokens: 0, outlineTokens: 0, referenceTokens: 0 },
                },
            } as Parameters<typeof forecastVaultFeatures>[0]['corpus'],
            roleTemplatePrompt: 'Commercial editor.',
            engine: { provider: 'anthropic', modelId: 'claude-opus-5-5' },
            estimateInquiryExecution: async () => {
                throw new InquiryCorpusSetupError('summary-missing', summaryError);
            },
        });

        expect(forecasts.inquiry.error?.message).toBe(summaryError);
        expect(forecasts.inquiry.error?.reason).toBe('summary-missing');
        expect(forecasts.gossamer.available).toBe(true);
        expect(forecasts.gossamer.sceneCount).toBe(1);
        expect(forecasts.gossamer.corpusTokens).toBeGreaterThan(3_000);

        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        // Non-corpus estimator errors fall back to unavailable providerCount without misclassifying as Inquiry setup error.
        const nonSetupForecasts = await forecastVaultFeatures({
            plugin,
            app,
            corpus: {
                scope: 'book',
                activeBookId: 'b1',
                scopeLabel: 'Book 1 Shail + Trisan',
                manifestEntries: [{ path: sceneFile.path, mtime: 1, class: 'scene', mode: 'full', isTarget: false }],
                requestTokens: 4_000,
                corpus: {
                    sceneCount: 1,
                    outlineCount: 0,
                    referenceCount: 0,
                    evidenceChars: 16_000,
                    estimatedTokens: 4_000,
                    method: 'rt_cleaned_corpus_exact',
                    breakdown: { scenesTokens: 4_000, outlineTokens: 0, referenceTokens: 0 },
                },
            } as Parameters<typeof forecastVaultFeatures>[0]['corpus'],
            roleTemplatePrompt: 'Commercial editor.',
            engine: { provider: 'anthropic', modelId: 'claude-opus-5-5' },
            estimateInquiryExecution: async () => {
                throw new Error('Token estimate unavailable');
            },
        });
        expect(nonSetupForecasts.inquiry.error).toBeUndefined();
        expect(nonSetupForecasts.inquiry.providerCount).toEqual({ source: 'unavailable' });
        // The reason reaches the console, so "unavailable" can be looked into.
        expect(warn).toHaveBeenCalledWith('[Radial Timeline] Could not estimate the Inquiry request.', 'Token estimate unavailable');
        warn.mockRestore();
    });

    it('knows a setup problem by its type, not by words that look like one', async () => {
        const sceneFile = new TFile('Book 1/01 Scene.md');
        const app = {
            vault: {
                getMarkdownFiles: () => [sceneFile],
                getAbstractFileByPath: (p: string) => (p === sceneFile.path ? sceneFile : null),
                cachedRead: async () => 'x'.repeat(4_000),
                read: async () => 'x'.repeat(4_000),
            },
            metadataCache: { getFileCache: () => ({ frontmatter: { SceneNumber: 1 } }) },
        } as unknown as App;
        const plugin = {
            app,
            settings: { sourcePath: 'Book 1', books: [], activeBookId: '' },
            getSceneData: async () => [],
        } as unknown as RadialTimelinePlugin;
        // An error from somewhere else whose text reads like a setup problem.
        const lookalike = 'Selected Inquiry Summary is missing: "Book 1/01 Scene.md". Choose Full explicitly or exclude this note.';
        const forecasts = await forecastVaultFeatures({
            plugin,
            app,
            corpus: {
                scope: 'book',
                activeBookId: 'b1',
                scopeLabel: 'Book 1',
                manifestEntries: [{ path: sceneFile.path, mtime: 1, class: 'scene', mode: 'full', isTarget: false }],
                requestTokens: 1_000,
                corpus: {
                    sceneCount: 1,
                    outlineCount: 0,
                    referenceCount: 0,
                    evidenceChars: 4_000,
                    estimatedTokens: 1_000,
                    method: 'rt_cleaned_corpus_exact',
                    breakdown: { scenesTokens: 1_000, outlineTokens: 0, referenceTokens: 0 },
                },
            } as Parameters<typeof forecastVaultFeatures>[0]['corpus'],
            roleTemplatePrompt: 'Commercial editor.',
            engine: { provider: 'anthropic', modelId: 'claude-opus-5-5' },
            estimateInquiryExecution: async () => {
                throw new Error(lookalike);
            },
        });
        expect(forecasts.inquiry.error).toBeUndefined();
    });
});
