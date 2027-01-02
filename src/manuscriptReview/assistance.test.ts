import { beforeEach, describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../main';
import type { AIRunRequest } from '../ai/types';
import { checkPassages, remember, retainResults, type Completed, passages, suggestion } from './assistance';

const fake = vi.hoisted(() => ({ prepareRunEstimate: vi.fn(), run: vi.fn() }));
vi.mock('../ai/runtime/aiClient', () => ({ getAIClient: () => fake }));
const rows = ['Netherfield on October 13, 1811.', 'private', 'Longbourn'].map((body, i) =>
    ({ body, title: 'Private title', flagged: i !== 2, id: String(i) }));
const inputs = passages(rows, 'whole', '', new Set(['1']));
const model = { provider: 'anthropic' as const, modelId: 'test', local: false, costUSD: null, identity: '', name: '', detail: '' };
const output = { quote: rows[0].body, date: '1811-10-13', duration: '', place: 'Netherfield' };
const plugin = { settings: { enableAiSceneAnalysis: true } } as RadialTimelinePlugin;

describe('Optional assistance', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        plugin.settings.enableAiSceneAnalysis = true;
        fake.prepareRunEstimate.mockResolvedValue({ ok: true, estimate: { provider: 'anthropic', model: { id: 'test' },
            tokenEstimateInput: 12, effectiveInputCeiling: 200 } });
        fake.run.mockResolvedValue({ aiStatus: 'success', content: JSON.stringify(output) });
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
    it('fails closed on unsupported evidence and malformed replies without retrying', async () => {
        for (const extra of [{ date: '1812-10-13' }, { place: 'Bath' }, { quote: 'different' }, { duration: '3 h' }, { approved: true }]) {
            expect(() => suggestion(JSON.stringify({ ...output, ...extra }), rows[0].body, false)).toThrow();
        }
        fake.run.mockResolvedValue({ aiStatus: 'success', content: '{}' });
        await expect(checkPassages(plugin, inputs, false, model, () => true, vi.fn())).rejects.toThrow();
        expect(fake.run).toHaveBeenCalledOnce();
    });
    it('keeps completed cards across navigation and retry, discarding only changed scenes', () => {
        const history = new Map<string, Completed>();
        const save = () => inputs.forEach(input => remember(history, input, {
            id: input.id, fingerprint: input.id, summary: true, answer: { quote: input.text, text: 'A visit.' }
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
        expect(receive).toHaveBeenCalledWith(inputs[0], { quote: 'Netherfield', text: 'A visit.' });
    });
});
