import { beforeEach, describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../main';
import type { AIRunRequest } from '../ai/types';
import { checkPassages, chosen, Choices, remember, retainResults, type Completed, passages, suggestion } from './assistance';

const fake = vi.hoisted(() => ({ prepareRunEstimate: vi.fn(), run: vi.fn() }));
vi.mock('../ai/runtime/aiClient', () => ({ getAIClient: () => fake }));
const rows = ['At Netherfield on October 13, 1811.', 'private', 'Longbourn'].map((body, i) =>
    ({ body, title: 'Private title', flagged: i !== 2, id: String(i) }));
const inputs = passages(rows, 'whole', '', new Set(['1']));
const model = { provider: 'anthropic' as const, modelId: 'test', local: false, costUSD: null, identity: '', name: '', detail: '' };
const output = { dateQuote: rows[0].body, date: '1811-10-13', duration: '', durationQuote: '',
    place: 'Netherfield', placeQuote: 'At Netherfield' };
const plugin = { settings: { enableAiSceneAnalysis: true } } as RadialTimelinePlugin;

describe('Optional assistance', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        plugin.settings.enableAiSceneAnalysis = true;
        fake.prepareRunEstimate.mockResolvedValue({ ok: true, estimate: { provider: 'anthropic', model: { id: 'test' },
            tokenEstimateInput: 12, effectiveInputCeiling: 200 } });
        fake.run.mockResolvedValue({ aiStatus: 'success', content: JSON.stringify(output) });
    });
    it('sends only the highlighted passage while it is in its scene, and nothing once it is not', () => {
        const choices = new Choices();
        expect(chosen(rows, choices, '0')).toEqual([{ id: '0', text: rows[0].body }]);
        choices.portion = { id: '0', text: 'October 13' };
        expect(chosen(rows, choices, '0')).toEqual([{ id: '0', text: 'October 13' }]);
        expect(chosen([{ ...rows[0], body: 'At Netherfield\r\non October 13' }], Object.assign(new Choices(),
            { portion: { id: '0', text: 'Netherfield\non' } }), '0')).toEqual([{ id: '0', text: 'Netherfield\non' }]);
        expect(chosen([{ ...rows[0], body: 'At Netherfield in November.' }], choices, '0')).toEqual([]);
        expect(chosen(rows, choices, '2')).toEqual([]);
        choices.reset();
        expect(chosen(rows, choices, '2')).toEqual([{ id: '2', text: 'Longbourn' }]);
    });
    it('sends one selected passage, no neighbour, title or excluded outline, and stops between calls', async () => {
        expect(passages(rows, 'flagged', '', new Set(['1']))).toEqual(inputs.slice(0, 1));
        expect(passages(rows, 'single', '2', new Set())).toEqual(inputs.slice(1));
        const receive = vi.fn();
        await checkPassages(plugin, inputs, false, model, () => !receive.mock.calls.length, receive);
        expect(receive).toHaveBeenCalledTimes(1);
        expect(fake.run).toHaveBeenCalledTimes(1);
        const request: AIRunRequest = fake.run.mock.calls[0][0];
        expect(request.userInput).toEqual(rows[0].body);
        expect(JSON.stringify(request)).not.toMatch(/private|Longbourn/i);
        expect(request.singleAttempt && request.bypassProviderReuse && request.bypassRoleTemplate).toBe(true);
        expect(request.shouldAbort?.()).toBe(true);
    });
    it('never sends with AI off or invalidated scope and discards late responses', async () => {
        const receive = vi.fn();
        plugin.settings.enableAiSceneAnalysis = false;
        await checkPassages(plugin, inputs, false, model, () => true, receive);
        plugin.settings.enableAiSceneAnalysis = true;
        await checkPassages(plugin, inputs, false, model, () => false, receive);
        expect(fake.prepareRunEstimate).not.toHaveBeenCalled();
        await checkPassages(plugin, inputs, false, model, () => fake.run.mock.calls.length === 0, receive);
        expect(receive).not.toHaveBeenCalled();
        expect(fake.run).toHaveBeenCalledTimes(1);
    });
    it('cannot switch to cloud or another model after confirmation', async () => {
        for (const changed of [{ ...model, provider: 'ollama' as const, local: true }, { ...model, modelId: 'other' }]) {
            await expect(checkPassages(plugin, inputs, false, changed, () => true, vi.fn())).rejects.toThrow();
        }
        expect(fake.run).not.toHaveBeenCalled();
    });
    it('keeps supported fields, grouping only identical quotes, and hides a guessed date', () => {
        const passage = 'On October 14, 1911, the crossing at Eastport lasted thirty minutes.';
        const quote = 'the crossing at Eastport lasted thirty minutes';
        const data = { date: '2023-10-15', dateQuote: quote, duration: '30 min', durationQuote: quote,
            place: 'Eastport', placeQuote: quote };
        expect(suggestion(JSON.stringify(data), passage, false)).toEqual({
            evidence: [{ field: 'duration', quote, text: '30 min' }, { field: 'place', quote, text: 'Eastport' }], unsupported: ['date']
        });
        expect(suggestion(JSON.stringify({ ...data, date: '1911-10-14', dateQuote: passage }), passage, false)).toEqual({
            evidence: [{ field: 'date', quote: passage, text: '1911-10-14' }, { field: 'duration', quote, text: '30 min' }, { field: 'place', quote, text: 'Eastport' }], unsupported: []
        });
    });
    it('does not promote a postcard origin or a truncated place name to a scene setting', () => {
        for (const body of ['A postcard from Eastport.', 'They met at Eastportville.']) {
            const text = JSON.stringify({ date: '', dateQuote: '', duration: '', durationQuote: '',
                place: 'Eastport', placeQuote: body.slice(0, body.indexOf('Eastport') + 8) });
            expect(suggestion(text, body, false)).toEqual({ evidence: [], unsupported: ['place'] });
        }
    });
    it('requires independent exact evidence and never shows unverified values', () => {
        for (const extra of [{ date: '1812-10-13' }, { place: 'Bath' }, { dateQuote: 'different' },
            { duration: '3 h' }, { placeQuote: '' }, { duration: 3 }, { place: null }]) {
            expect(suggestion(JSON.stringify({ ...output, ...extra }), rows[0].body, false).unsupported).toHaveLength(1);
        }
        expect(suggestion(JSON.stringify({ ...output, approved: true }), rows[0].body, false).problem).toBe('invalidReply');
        expect(suggestion(JSON.stringify({ quote: 'invented', summary: 'A visit.' }), rows[0].body, true).problem).toBe('summaryQuote');
    });
    it('finishes the selection after bad evidence, malformed JSON and provider response rejection', async () => {
        fake.run.mockResolvedValueOnce({ aiStatus: 'success', content: JSON.stringify({ ...output, dateQuote: '' }) })
            .mockResolvedValueOnce({ aiStatus: 'success', content: '{' })
            .mockResolvedValueOnce({ aiStatus: 'rejected', aiReason: 'invalid_response' });
        const receive = vi.fn();
        const batch = ['1', '2', '3', '4'].map(id => ({ id, text: rows[0].body }));
        await checkPassages(plugin, batch, false, model, () => true, receive);
        expect(fake.run).toHaveBeenCalledTimes(4);
        expect(receive.mock.calls.map(([input]) => input.id)).toEqual(['1', '2', '3', '4']);
        expect(receive.mock.calls.map(([, result]) => result)).toMatchObject([
            { unsupported: ['date'], evidence: [{ text: 'Netherfield' }] },
            { problem: 'invalidReply', evidence: [] }, { problem: 'invalidReply', evidence: [] },
            { unsupported: [], evidence: [{ text: '1811-10-13' }, { text: 'Netherfield' }] }
        ]);
    });
    it('stops after three unreadable replies, ignoring unsent size skips', async () => {
        const ready = { ok: true, estimate: { provider: 'anthropic', model: { id: 'test' },
            tokenEstimateInput: 12, effectiveInputCeiling: 200 } };
        fake.prepareRunEstimate.mockResolvedValueOnce(ready).mockResolvedValueOnce({
            ...ready, estimate: { ...ready.estimate, tokenEstimateInput: 201 }
        });
        fake.run.mockResolvedValueOnce({ aiStatus: 'success', content: '{}' })
            .mockResolvedValueOnce({ aiStatus: 'rejected', aiReason: 'invalid_response' })
            .mockResolvedValueOnce({ aiStatus: 'success', content: '' });
        const receive = vi.fn();
        const batch = Array.from({ length: 6 }, (_, i) => ({ id: String(i), text: rows[0].body }));
        expect(await checkPassages(plugin, batch, false, model, () => true, receive)).toBe('repeated_failures');
        expect(fake.run).toHaveBeenCalledTimes(3);
        expect(receive.mock.calls.map(([, answer]) => answer.problem)).toEqual([
            'invalidReply', 'tooLong', 'invalidReply', 'invalidReply'
        ]);
    });
    it('resets the failure count after a readable reply', async () => {
        const broken = { aiStatus: 'success', content: '{' };
        const good = { aiStatus: 'success', content: JSON.stringify(output) };
        fake.run.mockResolvedValueOnce(broken).mockResolvedValueOnce(broken).mockResolvedValueOnce(good)
            .mockResolvedValueOnce(broken).mockResolvedValueOnce(broken);
        const batch = Array.from({ length: 6 }, (_, i) => ({ id: String(i), text: rows[0].body }));
        await checkPassages(plugin, batch, false, model, () => true, vi.fn());
        expect(fake.run).toHaveBeenCalledTimes(6);
    });
    it('skips oversized scenes before transport but stops on account or connection errors', async () => {
        fake.prepareRunEstimate.mockResolvedValueOnce({ ok: true, estimate: { provider: 'anthropic', model: { id: 'test' },
            tokenEstimateInput: 222, effectiveInputCeiling: 200 } });
        const receive = vi.fn();
        await checkPassages(plugin, inputs, false, model, () => true, receive);
        expect(receive.mock.calls[0][1].problem).toBe('tooLong');
        expect(fake.run).toHaveBeenCalledOnce();
        for (const failure of [{ aiStatus: 'auth' }, { aiStatus: 'timeout' },
            { aiStatus: 'rejected', aiReason: 'spend_cap' }, { aiStatus: 'rejected', aiReason: 'cancelled' }]) {
            fake.run.mockClear().mockResolvedValueOnce(failure);
            await expect(checkPassages(plugin, inputs, false, model, () => true, vi.fn())).rejects.toThrow();
            expect(fake.run).toHaveBeenCalledOnce();
        }
    });
    it('retains verified fields through failed retries only for unchanged input and scope', () => {
        const history = new Map<string, Completed>();
        const input = inputs[0];
        const save = (response: string, fingerprint = 'same', summary = false) => {
            remember(history, input, { id: input.id, summary, fingerprint, answer: suggestion(response, input.text, summary) });
            return [...history.values()].find(entry => entry.summary === summary)!;
        };
        const partial = save(JSON.stringify({ ...output, dateQuote: '' }));
        expect(partial.answer.unsupported).toEqual(['date']);
        const failed = save('{');
        expect(failed.answer.problem).toBe('invalidReply');
        expect(failed.earlier).toEqual(partial.answer.evidence);
        expect(save('{').earlier).toHaveLength(1);
        const reversed = save(JSON.stringify({ ...output, placeQuote: '' }));
        expect(reversed.answer.evidence[0].field).toBe('date');
        expect(reversed.earlier?.map(e => e.field)).toEqual(['place']);
        expect(save(JSON.stringify(output)).earlier).toEqual([]);
        expect(save('{').earlier).toHaveLength(2);
        const summary = save(JSON.stringify({ quote: 'Netherfield', summary: 'A visit.' }), 'same', true);
        expect(summary.earlier).toEqual([]);
        expect(save('{"quote":"invented","summary":"No."}', 'same', true).earlier).toEqual(summary.answer.evidence);
        expect(save('{', 'changed').earlier).toEqual([]);
    });
    it('keeps completed cards across navigation and retry, discarding only changed scenes', () => {
        const history = new Map<string, Completed>();
        const save = () => inputs.forEach(input => remember(history, input, {
            id: input.id, fingerprint: input.id, summary: true, answer: { evidence: [{ field: 'summary', quote: input.text, text: 'A visit.' }], unsupported: [] }
        }));
        save();
        expect(retainResults(history, id => id)).toBe(false);
        save();
        expect(history.size).toBe(2);
        expect(retainResults(history, id => id === '0' ? 'new draft' : id)).toBe(true);
        expect([...history.values()].map(r => r.id)).toEqual(['2']);
        retainResults(history, () => undefined);
        expect(history.size).toBe(0);
    });
    it('uses an independent local summary request with evidence', async () => {
        fake.prepareRunEstimate.mockResolvedValue({ ok: true, estimate: { provider: 'ollama', model: { id: 'test' },
            tokenEstimateInput: 12, effectiveInputCeiling: 200 } });
        fake.run.mockResolvedValue({ aiStatus: 'success', content: JSON.stringify({ quote: 'Netherfield', summary: 'A visit.' }) });
        const receive = vi.fn();
        await checkPassages(plugin, inputs.slice(0, 1), true, { ...model, provider: 'ollama', local: true }, () => true, receive);
        expect(fake.run.mock.calls[0][0].feature).toBe('SummaryRefresh');
        expect(receive).toHaveBeenCalledWith(inputs[0], { evidence: [{ field: 'summary', quote: 'Netherfield', text: 'A visit.' }], unsupported: [] });
    });
});
