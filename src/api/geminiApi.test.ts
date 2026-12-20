import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('obsidian', () => ({
    requestUrl: vi.fn()
}));

import { inquiryFailure } from '../ai/certification/inquiryFailure';
import { computeCaps } from '../ai/caps/computeCaps';
import { BUILTIN_MODELS } from '../ai/registry/builtinModels';
import * as obsidian from 'obsidian';

vi.mock('./providerTransport', async () => ({
    ...await vi.importActual('./providerTransport'),
    requestProvider: async (options: unknown) => {
        const response = await obsidian.requestUrl(options as never);
        return { ...response, headers: {}, retryCount: 0 };
    }
}));

import { callGeminiApi, createGeminiCache, extractGeminiGroundingCitations, listGeminiCaches } from './geminiApi';
import { ProviderTransportError } from './providerTransport';

const mockedRequestUrl = vi.spyOn(obsidian, 'requestUrl');

describe('a Gemini cache request the provider turns away', () => {
    // The AI activity panel reads the status to tell a refusal (free) from a
    // request cut off with no answer (cost not known).
    describe.each([
        { operation: 'create', send: () => createGeminiCache('fixture-key', 'gemini-3.8-flash', 'Synthetic fixture only') },
        { operation: 'list', send: () => listGeminiCaches('fixture-key') }
    ])('$operation', ({ send }) => {
        it.each([400, 403, 429])('rejects with the original status %i and message', async status => {
            const message = 'Cache request refused';
            mockedRequestUrl.mockResolvedValueOnce({ status, text: '', json: { error: { message } } } as never);
            const result = send();
            await expect(result).rejects.toBeInstanceOf(ProviderTransportError);
            await expect(result).rejects.toMatchObject({ status, message });
        });
    });
});

describe('Carbon Inquiry', () => {
    it('stops on CONTINUATION without accepting partial JSON or buying another reply', async () => {
        mockedRequestUrl.mockClear();
        const json = {
            candidates: [{ finishReason: 'CONTINUATION', content: { parts: [{ text: '{"partial":true}' }] } }],
            continuationToken: 'private-token', usageMetadata: { promptTokenCount: 14722, candidatesTokenCount: 32768 }
        };
        mockedRequestUrl.mockResolvedValueOnce({ status: 200, text: '', json } as never);
        const result = await callGeminiApi('fixture-key', 'gemini-4-carbon', null, 'fixture', 51200);
        expect(result).toMatchObject({ success: false, content: null });
        expect(result.responseData).toEqual({ candidates: [{ finishReason: 'CONTINUATION' }], usageMetadata: json.usageMetadata });
        expect(result.error).toContain('No follow-up');
        expect(mockedRequestUrl).toHaveBeenCalledTimes(1);
    });

    it('sends the full ceiling with HIGH and reports the actual stop reason separately from usage', async () => {
        const model = BUILTIN_MODELS.find(entry => entry.id === 'gemini-4-carbon')!;
        const caps = computeCaps({ provider: 'google', model, feature: 'InquiryMode',
            overrides: { forceMaxOutputCeiling: true, reasoningDepth: 'deep' } });
        mockedRequestUrl.mockResolvedValueOnce({ status: 200, text: '', json: {
            candidates: [{ finishReason: 'MAX_TOKENS' }], usageMetadata: { thoughtsTokenCount: 32768 }
        } } as never);
        const reply = await callGeminiApi('fixture-key', model.id, null, 'Private manuscript', caps.maxOutputTokens,
            undefined, { type: 'object' }, undefined, undefined, false, true, undefined, false, caps.reasoningEffort);
        expect(reply.requestPayload).toMatchObject({ generationConfig: {
            maxOutputTokens: 65536, thinkingConfig: { thinkingLevel: 'HIGH' }
        } });
        expect(inquiryFailure({ requestPayload: reply.requestPayload, response: {
            content: null, responseData: reply.responseData, error: 'Private detail'
        } }, '')).toBe('provider error, MAX_TOKENS, requested output limit 65536');
        expect(inquiryFailure({ response: null })).toBe('no validated findings');
    });
});

describe('gemini grounding citation extraction', () => {
    it('keeps the API key out of URLs and places it in the authorization header', async () => {
        mockedRequestUrl.mockResolvedValue({ status: 200, text: '', json: { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Fixture answer' }] } }] } } as never);
        await callGeminiApi('fixture-key', 'gemini-3.8-flash', null, 'Synthetic fixture only');
        const sent = mockedRequestUrl.mock.calls.at(-1)?.[0] as { url: string; headers: Record<string, string> };
        expect(sent.url).not.toContain('fixture-key');
        expect(sent.url).not.toContain('key=');
        expect(sent.headers['x-goog-api-key']).toBe('fixture-key');
    });
    beforeEach(() => {
        mockedRequestUrl.mockReset();
    });

    it('maps grounding supports and chunks into normalized citations', () => {
        const responseData = {
            candidates: [
                {
                    content: {
                        parts: [{ text: 'Grounded answer.' }]
                    },
                    groundingMetadata: {
                        groundingChunks: [
                            {
                                web: {
                                    uri: 'https://example.com/world-guide',
                                    title: 'World Guide'
                                }
                            }
                        ],
                        groundingSupports: [
                            {
                                segment: {
                                    text: 'the Contest of Standards',
                                    startIndex: 42,
                                    endIndex: 66
                                },
                                groundingChunkIndices: [0]
                            }
                        ]
                    }
                }
            ]
        };

        expect(extractGeminiGroundingCitations(responseData)).toEqual([
            {
                attributionType: 'grounded',
                sourceLabel: 'World Guide',
                sourceId: 'https://example.com/world-guide',
                url: 'https://example.com/world-guide',
                title: 'World Guide',
                citedText: 'the Contest of Standards',
                startCharIndex: 42,
                endCharIndex: 66
            }
        ]);
    });

    it('falls back to chunk-level grounded citations when support segments are absent', () => {
        const responseData = {
            candidates: [
                {
                    content: {
                        parts: [{ text: 'Grounded answer.' }]
                    },
                    groundingMetadata: {
                        groundingChunks: [
                            {
                                web: {
                                    uri: 'https://example.com/notes',
                                    title: 'Notes'
                                }
                            }
                        ]
                    }
                }
            ]
        };

        expect(extractGeminiGroundingCitations(responseData)).toEqual([
            {
                attributionType: 'grounded',
                sourceLabel: 'Notes',
                sourceId: 'https://example.com/notes',
                url: 'https://example.com/notes',
                title: 'Notes',
                citedText: undefined,
                startCharIndex: undefined,
                endCharIndex: undefined
            }
        ]);
    });

    it('requests google_search grounding when citations are enabled', async () => {
        mockedRequestUrl.mockResolvedValue({
            status: 200,
            text: '',
            json: {
                candidates: [
                    {
                        content: {
                            parts: [{ text: 'Grounded answer.' }]
                        }
                    }
                ]
            }
        } as never);

        const response = await callGeminiApi(
            'test-key',
            'gemini-4-carbon',
            null,
            'Summarize the manuscript.',
            1024,
            0.2,
            undefined,
            undefined,
            undefined,
            true,
            true
        );

        expect(response.success).toBe(true);
        expect(mockedRequestUrl).toHaveBeenCalledTimes(1);

        const request = mockedRequestUrl.mock.calls[0]?.[0] as { body?: string };
        const parsed = JSON.parse(request.body ?? '{}') as { tools?: Array<Record<string, unknown>> };

        expect(parsed.tools).toEqual([{ google_search: {} }]);
    });


    it('returns the exact Gemini request payload used for the run', async () => {
        mockedRequestUrl.mockResolvedValue({
            status: 200,
            text: '',
            json: {
                candidates: [
                    {
                        content: {
                            parts: [{ text: '{"ok":true}' }]
                        }
                    }
                ]
            }
        } as never);

        const response = await callGeminiApi(
            'test-key',
            'gemini-2.0-flash',
            'You are precise.',
            'Return JSON.',
            256,
            0.2,
            {
                type: 'object',
                properties: {
                    ok: { type: 'boolean' }
                },
                required: ['ok']
            },
            undefined,
            0.8,
            false,
            true
        );

        expect(response.success).toBe(true);
        expect(response.requestPayload).toEqual({
            contents: [
                {
                    role: 'user',
                    parts: [{ text: 'Return JSON.' }]
                }
            ],
            generationConfig: {
                maxOutputTokens: 256,
                temperature: 0.2,
                topP: 0.8,
                responseMimeType: 'application/json',
                responseSchema: {
                    type: 'object',
                    properties: {
                        ok: { type: 'boolean' }
                    },
                    required: ['ok']
                }
            },
            systemInstruction: {
                parts: [{ text: 'You are precise.' }]
            },
            store: false
        });
    });

    it('opts every request out of Google request storage, cached runs included', async () => {
        mockedRequestUrl.mockResolvedValue({ status: 200, text: '', json: { candidates: [{ content: { parts: [{ text: 'ok' }] } }] } } as never);
        await callGeminiApi('test-key', 'gemini-3.8-flash', 'System.', 'Manuscript.', 256, undefined, undefined, undefined, undefined, false, true);
        await callGeminiApi('test-key', 'gemini-3.8-flash', null, 'Question.', 256, undefined, undefined, 'cachedContents/abc', undefined, false, true);
        for (const [request] of mockedRequestUrl.mock.calls) {
            expect(JSON.parse((request as { body?: string }).body ?? '{}')).toMatchObject({ store: false });
        }
        expect(mockedRequestUrl).toHaveBeenCalledTimes(2);
    });

    // Gemini 4 bills an implicit cache write at 1.25× input from 2027-01-12.
    // cacheControl: { mode: 'OFF' } stops the write; the live API accepted it
    // on 2026-12-10 and rejects any other value or an unknown field (HTTP 400).
    it('sends cacheControl OFF only when asked to turn cache writes off', async () => {
        mockedRequestUrl.mockResolvedValue({ status: 200, text: '', json: { candidates: [{ content: { parts: [{ text: 'ok' }] } }] } } as never);
        const off = await callGeminiApi('test-key', 'gemini-4-hydrogen', 'System.', 'One scene.', 256, undefined, undefined, undefined, undefined, false, true, undefined, true);
        const on = await callGeminiApi('test-key', 'gemini-4-hydrogen', 'System.', 'Manuscript.', 256, undefined, undefined, undefined, undefined, false, true);
        const explicitlyOn = await callGeminiApi('test-key', 'gemini-4-hydrogen', 'System.', 'Manuscript.', 256, undefined, undefined, undefined, undefined, false, true, undefined, false);

        const bodies = mockedRequestUrl.mock.calls.map(([request]) => JSON.parse((request as { body?: string }).body ?? '{}'));
        expect(bodies[0].cacheControl).toEqual({ mode: 'OFF' });
        expect(bodies[1]).not.toHaveProperty('cacheControl');
        expect(bodies[2]).not.toHaveProperty('cacheControl');
        // The payload the logs show is the payload that was sent.
        expect(off.requestPayload).toMatchObject({ cacheControl: { mode: 'OFF' }, store: false });
        expect(on.requestPayload).not.toHaveProperty('cacheControl');
        expect(explicitlyOn.requestPayload).not.toHaveProperty('cacheControl');
    });
});
