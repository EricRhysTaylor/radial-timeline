import { describe, expect, it, vi } from 'vitest';
import { requestProvider } from '../api/providerTransport';
import { buildDefaultAiSettings } from '../ai/settings/aiSettings';
import { AIClient } from '../ai/runtime/aiClient';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import type RadialTimelinePlugin from '../main';
import { editorRequest, matchReplies } from './aiNotes';
import type { ReviewMark } from './reviewModel';

vi.mock('../api/providerTransport', async original => ({
    ...await original<typeof import('../api/providerTransport')>(), requestProvider: vi.fn(),
}));

const mark: ReviewMark = {
    id: 'PRIVATE_ID', sceneId: 'PRIVATE_SCENE', path: 'PRIVATE_FILE', quote: 'Jane smiled.',
    kind: 'question', note: 'Is this earned?', replacement: 'PRIVATE_DRAFT', tags: ['PRIVATE_TAG'],
    sourceQuote: 'PRIVATE_MARKDOWN', prefix: 'PRIVATE_BEFORE', suffix: 'PRIVATE_AFTER', position: 0, resolved: false
};
const edit: ReviewMark = { ...mark, id: 'PRIVATE_SECOND', kind: 'edit', replacement: 'Jane laughed.' };

describe('Studio author feedback', () => {
    it('uses only selected note fields with temporary IDs and optional context once per scene', () => {
        const notes = [mark, edit];
        const minimal = editorRequest(notes, 'Challenge my interpretation.');
        expect(minimal.userInput).toContain('Jane laughed.');
        expect(minimal.userInput).toContain('Challenge my interpretation.');
        expect(minimal.userInput).not.toContain('PRIVATE');
        expect(minimal.userInput).not.toContain('context');
        const full = editorRequest(notes, '', new Map([[mark.sceneId, 'Shared prose'], ['Other', 'PRIVATE_SCENE']]));
        expect(full.userInput?.match(/Shared prose/g)).toHaveLength(1);
        expect(full.userInput).not.toContain('PRIVATE');
    });
    it('refuses private, closed, empty and duplicate selections even if the picker is bypassed', () => {
        expect(() => editorRequest([{ ...mark, kind: 'reference' }], '')).toThrow();
        expect(() => editorRequest([{ ...mark, decision: 'done' }], '')).toThrow();
        expect(() => editorRequest([], '')).toThrow();
        expect(() => editorRequest([mark, mark], '')).toThrow();
    });
    it('matches out of order and refuses missing, extra, blank, duplicated and misrouted replies', () => {
        const a = { id: 'N1', answer: 'First.' };
        const b = { id: 'N2', answer: 'Second.' };
        const match = (replies: unknown[]) => matchReplies(JSON.stringify({ replies }), [mark, edit]);
        expect(match([b, a])).toEqual(['First.', 'Second.']);
        for (const bad of [[a], [a, b, b], [a, a], [a, { ...b, id: 'N3' }], [a, { ...b, answer: ' ' }], [a, { ...b, path: 'Other.md' }]]) {
            expect(match(bad)).toBeNull();
        }
        expect(matchReplies('truncated', [mark])).toBeNull();
    });
    it('prepares locally, then sends the previewed model and text once to a mocked provider', async () => {
        const aiSettings = buildDefaultAiSettings();
        aiSettings.provider = 'anthropic';
        aiSettings.privacy.allowProviderSnapshot = false;
        const plugin = {
            settings: { ...DEFAULT_SETTINGS, enableAiSceneAnalysis: true, aiSettings },
            app: { secretStorage: { getSecret: () => 'fixture', setSecret: vi.fn() } },
            getActiveBookTitle: () => 'PRIVATE_BOOK'
        } as unknown as RadialTimelinePlugin; // SAFE: local test with a mocked transport
        const send = vi.mocked(requestProvider);
        const client = new AIClient(plugin);
        const request = editorRequest([mark], 'Second opinion');
        const plan = await client.prepareRunEstimate(request);
        if (!plan.ok) throw new Error(plan.result.error);
        const { estimate } = plan;
        expect(send).not.toHaveBeenCalled();
        expect(estimate.finalPrompt).not.toContain('PRIVATE');
        const reply = JSON.stringify({ replies: [{ id: 'N1', answer: 'Yes.' }] });
        send.mockResolvedValue({ status: 200, json: { content: [{type: 'text', text: reply}], stop_reason: 'end_turn' }, text: '', headers: {}, retryCount: 0 });
        const run = await client.run({ ...request, preparedEstimate: estimate });
        expect(send).toHaveBeenCalledOnce();
        const sent = String(send.mock.calls[0][0].body);
        expect(sent).not.toContain('PRIVATE');
        expect(sent).toContain(JSON.stringify(estimate.userPrompt));
        expect(sent).toContain(JSON.stringify(estimate.systemPrompt));
        expect(sent).toContain(estimate.model.id);
        expect(run.aiStatus).toBe('success');
        expect(matchReplies(run.content ?? '', [mark])).toEqual(['Yes.']);
    });
});
