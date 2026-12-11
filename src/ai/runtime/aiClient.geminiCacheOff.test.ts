/*
 * From 2027-01-12 every Gemini 4 request goes out with the provider cache
 * switched off (Eric, 2026-12-10). A run sent that way arms no cache for the
 * next one, so its record, and the Inquiry log's "Cache:" line that reads it,
 * must not call the cache eligible.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import type { AIProvider, AIProviderId, AIRunRequest } from '../types';
import { AIClient } from './aiClient';
import { buildDefaultAiSettings } from '../settings/aiSettings';
import { resetPricingToBuiltin } from '../cost/providerPricing';
import { DEFAULT_SETTINGS } from '../../settings/defaults';

vi.mock('../../api/providerTransport', () => ({
    requestProvider: vi.fn(() => { throw new Error('Unexpected network request'); })
}));

const LAST_FREE_SECOND = new Date('2027-01-11T23:59:59Z');
const FIRST_PAID_INSTANT = new Date('2027-01-12T00:00:00Z');

function makeGooglePlugin() {
    const file = new TFile('Book/1 Fixture.md');
    const aiSettings = buildDefaultAiSettings();
    aiSettings.provider = 'google';
    aiSettings.modelPolicy = { type: 'pinned', pinnedAlias: 'gemini-4-carbon' };
    const plugin = {
        settings: { ...DEFAULT_SETTINGS, enableAiSceneAnalysis: true, aiSettings },
        app: {
            vault: { getAbstractFileByPath: () => file, read: async () => 'Prose.', cachedRead: async () => 'Prose.' },
            metadataCache: { getFileCache: () => ({ frontmatter: { Class: 'Scene' } }) },
            secretStorage: { getSecret: async () => 'fixture-key', setSecret: async () => undefined }
        },
        getActiveBookTitle: () => 'Fixture', saveSettings: async () => undefined
    } as unknown as RadialTimelinePlugin; // SAFE: fixture implements only what an AI run reads
    return plugin;
}

function injectGoogleProvider(client: AIClient, cachedTokens = 0) {
    const answer = vi.fn(async () => ({
        success: true, content: '{"ok":true}', aiStatus: 'success' as const,
        responseData: { usageMetadata: { promptTokenCount: 9_000, candidatesTokenCount: 10, totalTokenCount: 9_010, cachedContentTokenCount: cachedTokens } },
        aiProvider: 'google' as const, aiModelRequested: 'gemini-4-carbon', aiModelResolved: 'gemini-4-carbon',
        cacheUsed: cachedTokens > 0, cacheStatus: cachedTokens > 0 ? 'hit' as const : undefined
    }));
    const internal = client as unknown as { providers: Record<AIProviderId, AIProvider> }; // SAFE: a provider double observes dispatch without a network
    internal.providers.google = { id: 'google', supports: () => true, generateText: answer, generateJson: answer };
    return answer;
}

// An Inquiry question: the book first, the question last, a cache break between.
const inquiryQuestion: AIRunRequest = {
    feature: 'InquiryMode', task: 'Fixture', requiredCapabilities: ['jsonStrict'], returnType: 'json',
    responseSchema: { type: 'object', properties: { ok: { type: 'boolean' } } },
    userInput: `Scene text. ${'word '.repeat(6_000)}`,
    userQuestion: 'Where does the pacing drag?'
};

describe('a Gemini 4 run sent with the cache off', () => {
    afterEach(() => {
        vi.useRealTimers();
        resetPricingToBuiltin();
    });

    it('is recorded as cache eligible until 2027-01-12, as today', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(LAST_FREE_SECOND);
        const client = new AIClient(makeGooglePlugin());
        const answer = injectGoogleProvider(client);

        const result = await client.run(inquiryQuestion);

        expect(answer).toHaveBeenCalledTimes(1);
        expect(result.aiStatus).toBe('success');
        expect(result.modelResolved).toBe('gemini-4-carbon');
        expect(result.advancedContext?.reuseState).toBe('eligible');
    });

    it('is recorded as arming no cache from 2027-01-12', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(FIRST_PAID_INSTANT);
        const client = new AIClient(makeGooglePlugin());
        const answer = injectGoogleProvider(client);

        const result = await client.run(inquiryQuestion);

        expect(answer).toHaveBeenCalledTimes(1);
        expect(result.aiStatus).toBe('success');
        expect(result.advancedContext?.reuseState).toBe('idle');
    });

    it('still records a cached read the provider reports', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(FIRST_PAID_INSTANT);
        const client = new AIClient(makeGooglePlugin());
        injectGoogleProvider(client, 8_000);

        const result = await client.run(inquiryQuestion);

        expect(result.advancedContext?.reuseState).toBe('warm');
    });
});
