import { beforeEach, describe, expect, it, vi } from 'vitest';

const notices = vi.hoisted(() => [] as string[]);
vi.mock('../../tests/mocks/obsidian.ts', async importOriginal => ({
    ...await importOriginal<typeof import('../../tests/mocks/obsidian')>(),
    Notice: class { constructor(message: string) { notices.push(message); } }
}));
vi.mock('../api/providerTransport', async importOriginal => ({
    ...await importOriginal<typeof import('../api/providerTransport')>(),
    requestProvider: vi.fn()
}));

import type RadialTimelinePlugin from '../main';
import { getAIClient } from '../ai/runtime/aiClient';
import { buildDefaultAiSettings } from '../ai/settings/aiSettings';
import type { AIRunRequest } from '../ai/types';
import { requestProvider } from '../api/providerTransport';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { sendSummaryRefreshRequest } from './summaryRefresh';

/** From a refused request (HTTP 400, faked) to the words an author reads. Nothing is sent. */
const refused = 'This request was refused.';
const send = vi.mocked(requestProvider);

function makePlugin(pinnedAlias: string) {
    const aiSettings = buildDefaultAiSettings();
    aiSettings.provider = 'anthropic';
    aiSettings.modelPolicy = { type: 'pinned', pinnedAlias };
    return {
        settings: { ...DEFAULT_SETTINGS, aiSettings, enableAiSceneAnalysis: true },
        app: { secretStorage: { getSecret: () => 'fixture-secret', setSecret: () => {} } },
        getActiveBookTitle: () => 'Fixture'
    } as unknown as RadialTimelinePlugin; // SAFE: transport is mocked, no vault or network
}

const request = (feature: string): AIRunRequest => ({
    feature, task: 'RetentionMessage',
    requiredCapabilities: ['jsonStrict'],
    userInput: 'Fixture scene.', returnType: 'json',
    responseSchema: { type: 'object', properties: { summary: { type: 'string' } }, required: ['summary'], additionalProperties: false },
    bypassInMemoryCache: true, bypassRoleTemplate: true
});

const HINT = ' — If your Anthropic organization is configured for zero data retention, claude-opus-5-6 returns 400 on every request regardless of payload: it requires 30-day data retention. Verify the organization\'s retention setting if the request itself looks correct. Claude Opus 5.5 works with zero data retention.';

describe.each([['claude-opus-5-6', refused + HINT], ['claude-sonnet-5-6', refused]])('a request refused with HTTP 400 on %s', (alias, message) => {
    beforeEach(() => {
        notices.length = 0;
        send.mockReset();
        send.mockResolvedValue({
            status: 400, text: '', headers: {}, retryCount: 0,
            json: { type: 'error', error: { type: 'invalid_request_error', message: refused } }
        });
    });

    it('shows its message in the Summary refresh notice', async () => {
        await expect(sendSummaryRefreshRequest(makePlugin(alias), request('SummaryRefresh'))).rejects.toThrow(message);
        expect(notices).toEqual([`Error calling anthropic API:\n${message}`]);
        expect(JSON.parse(String(send.mock.calls[0][0].body)).model).toBe(alias);
    });

    it.each(['PulseAnalysis', 'GossamerAnalysis'])('gives %s the same message to show', async feature => {
        const result = await getAIClient(makePlugin(alias)).run(request(feature));
        expect(result.aiStatus).toBe('rejected');
        expect(result.error).toBe(message);
    });
});
