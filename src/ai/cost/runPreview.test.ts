import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { FakeElement } from '../../../tests/mocks/fakeDom';
import type RadialTimelinePlugin from '../../main';
import { buildDefaultAiSettings } from '../settings/aiSettings';
import { OutputProfileStore } from './outputProfile';
import { recordPreview } from './recordPreview';
import { inquiryPreviewCost } from './previewProfile';
import type { AIRunResult } from '../types';
import { estimateCorpusCost } from './estimateCorpusCost';
import { gossamerPlan, previewPrice, previewRun, sceneCalls, showRunPreview } from './runPreview';

vi.mock('../../utils/domTooltip', () => ({ setTooltip: vi.fn() }));

function fixture() {
    const aiSettings = buildDefaultAiSettings();
    aiSettings.provider = 'anthropic';
    aiSettings.modelPolicy = { type: 'latestStable' };
    // SAFE: a preview has no dependencies on the vault, credentials or transport.
    const plugin = { settings: { aiSettings } } as RadialTimelinePlugin;
    const el = new FakeElement();
    // SAFE: rendered through the same element helpers as the run windows.
    const render = (...rows: ReturnType<typeof previewRun>[]) => {
        showRunPreview(el as unknown as HTMLElement, rows);
        return el.textContent;
    };
    return { aiSettings, plugin, render };
}

describe('What the author approves before a run', () => {
    it('learns from comparable replies in this vault without changing Inquiry limits or retaining text', async () => {
        const { plugin } = fixture();
        let saved = '';
        const adapter = {
            exists: async () => !!saved, read: async () => saved,
            write: async (_: string, json: string) => { await Promise.resolve(); saved = json; }
        };
        const host = { app: { vault: { configDir: '.obsidian', adapter } }, manifest: { id: 'test' } };
        // SAFE: in-memory plugin storage and model counts only.
        const store = new OutputProfileStore(host as unknown as RadialTimelinePlugin);
        plugin.getOutputProfileStore = () => store;
        const run = {
            aiStatus: 'success', provider: 'anthropic', modelResolved: 'claude-opus-5-6',
            content: 'private answer', responseData: { usage: { input_tokens: 7000, output_tokens: 1800 } }
        } as AIRunResult;
        const plan = sceneCalls('PulseAnalysis', [11000], 0, run.modelResolved);
        const before = previewRun(plugin, 'PulseAnalysis', plan)!;
        const cap = store.getRequestMaxTokens('anthropic', run.modelResolved, 7000);
        const sample = () => store.previewReplies('anthropic', run.modelResolved, 'PulseAnalysis', 7000, 0);
        await store.ensureLoaded();
        recordPreview(plugin, 'PulseAnalysis', { ...run, aiStatus: 'rejected' });
        recordPreview(plugin, 'PulseAnalysis', { ...run, servedFromCache: true });
        recordPreview(plugin, 'PulseAnalysis', { ...run, retryCount: 1 });
        for (let i = 0; i < 2; i++) recordPreview(plugin, 'PulseAnalysis', run);
        await vi.waitFor(() => expect(JSON.parse(saved).previewSamples).toHaveLength(2));
        expect(sample()).toEqual([]);
        expect(previewRun(plugin, 'PulseAnalysis', plan)).toEqual(before);
        recordPreview(plugin, 'PulseAnalysis', run);
        await vi.waitFor(() => expect(sample()).toEqual([1800, 1800, 1800]));
        const after = previewRun(plugin, 'PulseAnalysis', plan)!;
        expect(after.costUSD).toBeGreaterThan(before.costUSD!);
        expect(after.range!.high - after.range!.low).toBeLessThan(before.range!.high - before.range!.low);
        expect(store.getRequestMaxTokens('anthropic', run.modelResolved, 7000)).toBe(cap);
        expect(store.predictExpectedOutput('anthropic', run.modelResolved, 7000)).toBeNull();
        expect(store.previewReplies('anthropic', run.modelResolved, 'PulseAnalysis', 90000, 0)).toEqual([]);
        expect(store.previewReplies('anthropic', run.modelResolved, 'SummaryRefresh', 7000, 0)).toEqual([]);
        expect(store.previewReplies('anthropic', 'claude-haiku-5-5', 'PulseAnalysis', 7000, 0)).toEqual([]);
        expect(saved).not.toContain('private answer');
        // SAFE: simulate reloading the same vault.
        const restored = new OutputProfileStore(host as unknown as RadialTimelinePlugin);
        await restored.ensureLoaded();
        expect(restored.previewReplies('anthropic', run.modelResolved, 'PulseAnalysis', 7000, 0)).toEqual(sample());
    });

    it('keeps Summary and Synopsis history apart and prices Hydrogen against both manuscripts', () => {
        const { plugin, aiSettings } = fixture();
        aiSettings.provider = 'google';
        const m = 'gemini-4-hydrogen';
        const history = vi.fn(() => []);
        // SAFE: only the local prediction hook is used.
        plugin.getOutputProfileStore = () => ({ previewReplies: history } as unknown as OutputProfileStore);
        for (const [size, inputTokens, outputTokens] of [[3590, 2603, 8331], [11312, 4376, 3696]]) {
            const calls = [...sceneCalls('SummaryRefresh', [size], 200, m),
                ...sceneCalls('SummaryRefresh', [1200], 30, m, true)];
            const row = previewRun(plugin, 'SummaryRefresh', calls)!;
            const usd = estimateCorpusCost('google', m, inputTokens, outputTokens, 1, { cacheReuseRatio: 0 }).freshCostUSD;
            expect(row.range!.low).toBeLessThan(usd);
            expect(row.range!.high).toBeGreaterThan(usd);
            expect(history).toHaveBeenCalledWith('google', m, 'SummaryRefresh', calls[0].inputTokens, 200);
            expect(history).toHaveBeenCalledWith('google', m, 'Synopsis', calls[1].inputTokens, 30);
        }
        const scan = previewRun(plugin, 'TimelineAuditAI', sceneCalls('TimelineAuditAI', [4988, 4927, 4677], 0, m))!;
        expect(Math.abs(scan.costUSD! / 0.0826605 - 1)).toBeLessThan(0.1);
    });

    it('prices fresh and warm Inquiry separately and leaves measured inputs and output ceilings intact', () => {
        const cost = inquiryPreviewCost('anthropic', 'claude-opus-5-5', 100000, 'anthropic_count', 5000, 5000, 1, 0.9);
        expect(cost.freshRange.high).toBeCloseTo(cost.freshCostUSD, 7);
        expect(cost.cachedRange!.high).toBeCloseTo(cost.cachedCostUSD!, 7);
        expect(cost.cachedRange!.high).toBeLessThan(cost.freshRange.low);
        expect(cost.freshRange.low).toBeCloseTo(0.86, 6);
    });

    it('keeps the Pulse labels bold without the removed number or a relational selector', () => {
        const css = readFileSync('src/styles/pulse.css', 'utf8');
        expect(css).not.toContain('.ert-pulse-number');
        expect(css).toMatch(/\.ert-pulse-mode-title,\s*\.ert-synopsis-control-label,\s*\.ert-synopsis-preview-label\s*\{[^}]*font-weight: 600;[^}]*color: var\(--text-normal\)/);
        expect(readFileSync('src/styles/modal.css', 'utf8')).not.toMatch(/\.ert-run-[^{]*:has\(/);
    });

    it('prices the separate link request and total, also when reusing the editorial model', () => {
        const { plugin, render } = fixture();
        const pulse = previewRun(plugin, 'PulseAnalysis', sceneCalls('PulseAnalysis', [2000]));
        const links = sceneCalls('PassageLookup', [2000]);
        const luna = previewRun(plugin, 'PassageLookup', links, 'luna');
        expect(luna?.modelId).toBe('gpt-6-luna');
        expect(luna?.identity).toBe(luna?.name);
        expect(pulse?.identity).toContain('High');
        const text = render(pulse, luna);
        expect(text).toContain('Links');
        expect(text).toContain(previewPrice(pulse!.costUSD! + luna!.costUSD!, {
            low: pulse!.range!.low + luna!.range!.low,
            high: pulse!.range!.high + luna!.range!.high
        }));
        expect(previewRun(plugin, 'PassageLookup', links, 'pulse')?.identity).toContain('Medium');
        expect(previewRun(plugin, 'PassageLookup', links, 'haiku')?.identity).toBe('Claude Haiku 5.5');
        expect(previewRun(plugin, 'PassageLookup', links, 'hydrogen')?.modelId).toBe('gemini-4-hydrogen');
        expect(previewRun(plugin, 'PassageLookup', links, 'script')).toBeNull();
        expect(render()).toBe('');
    });

    it.each([
        // Reproduce prompt sizes and UTF-8 costs without storing either manuscript.
        ['Pride and Prejudice', 698992, 4287, 7, 1.9458],
        ['The Tidewater Ledger', 52361, 29, 0, 0.1774]
    ] as const)('estimates a fresh Opus Gossamer run on %s within five percent', (_, chars, nonAscii, accents, billed) => {
        const { plugin } = fixture();
        const userPrompt = 'a'.repeat(chars - nonAscii) + '’'.repeat(nonAscii - accents) + 'é'.repeat(accents);
        const plan = gossamerPlan({ userPrompt }, 15);
        const preview = previewRun(plugin, 'Gossamer', plan)!;
        expect(preview.modelId).toBe('claude-opus-5-6');
        expect(preview.costUSD).toBeTypeOf('number');
        expect(Math.abs(preview.costUSD! / billed - 1)).toBeLessThan(0.05);
    });

    it.each([
        ['claude-opus-5-6', 0.1774],
        ['claude-sonnet-5-6', 0.0951],
        ['claude-opus-5-5', 0.193248]
    ] as const)('keeps the explicit %s price close to its Tidewater run', (pinnedAlias, billed) => {
        const { plugin, aiSettings } = fixture();
        aiSettings.modelPolicy = { type: 'pinned', pinnedAlias };
        const plan = gossamerPlan({ userPrompt: 'a'.repeat(52332) + '’'.repeat(29) }, 15);
        const preview = previewRun(plugin, 'Gossamer', plan)!;
        expect(preview.modelId).toBe(pinnedAlias);
        expect(Math.abs(preview.costUSD! / billed - 1)).toBeLessThan(0.05);
    });

    it('reprices the same Gossamer plan after a model change and keeps Unicode and schema overhead', () => {
        const { aiSettings, plugin } = fixture();
        const plan = gossamerPlan({ systemPrompt: 'abc', userPrompt: 'abc漢', jsonSchema: { type: 'string' } }, 15);
        expect(plan('claude-opus-5-6')).toEqual([{ inputTokens: 11, outputTokens: 1500, units: 15 }]);
        expect(plan('claude-sonnet-5-6')).toEqual([{ inputTokens: 11, outputTokens: 2175, units: 15 }]);
        expect(plan('claude-opus-5-5')).toEqual([{ inputTokens: 11, outputTokens: 2250, units: 15 }]);
        expect(plan('claude-haiku-5-5')).toEqual([{ inputTokens: 11, outputTokens: 1500, units: 15 }]);
        expect(plan('gemini-4-carbon')).toEqual([{ inputTokens: 9, outputTokens: 16500, units: 15 }]);
        aiSettings.modelPolicy = { type: 'pinned', pinnedAlias: 'claude-haiku-5-5' };
        expect(previewRun(plugin, 'Gossamer', plan)).toEqual(previewRun(plugin, 'Gossamer', plan('claude-haiku-5-5')));
    });

    it('includes the first one-hour manuscript write in the Opus Gossamer preview', () => {
        const { plugin } = fixture();
        const calls = [{ inputTokens: 239579, outputTokens: 2042 }];
        // Pride and Prejudice certification: all but 249 input tokens went to the cache.
        expect(previewRun(plugin, 'Gossamer', calls)?.costUSD).toBeCloseTo(1.956476, 2);
        expect(previewRun(plugin, 'PulseAnalysis', calls)?.costUSD).toBeCloseTo(0.999156, 4);
    });

    it('leaves the model name in the link picker and the billing note in hover help', () => {
        const { plugin } = fixture();
        const pulse = previewRun(plugin, 'PulseAnalysis', sceneCalls('PulseAnalysis', [2000]));
        const link = previewRun(plugin, 'PassageLookup', sceneCalls('PassageLookup', [2000]), 'haiku');
        // SAFE: the fake DOM implements the element methods used by the preview.
        const slot = () => new FakeElement() as unknown as HTMLElement;
        const main = slot(), linker = slot(), total = slot();
        showRunPreview(main, [pulse, link], { linker, total });
        expect(main.textContent?.match(/Opus/g)).toHaveLength(1);
        expect(main.textContent).not.toContain('retries');
        expect(linker.textContent).not.toContain('Haiku');
        expect(linker.textContent).toBe(previewPrice(link!.costUSD, link!.range));
        expect(total.textContent).toContain('total');
        expect(previewPrice(0.01)).toBe('≈$0.01');
    });

    it('keeps author choices and does not silently replace an unavailable pin', () => {
        const { plugin, aiSettings, render } = fixture();
        aiSettings.modelPolicy = { type: 'pinned', pinnedAlias: 'claude-haiku-5-5' };
        aiSettings.featureProfiles = { SummaryRefresh: {
            provider: 'openai', modelPolicy: { type: 'pinned', pinnedAlias: 'gpt-6.2-sol' }
        } };
        const prior = JSON.stringify(aiSettings);
        const pulse = previewRun(plugin, 'PulseAnalysis');
        expect(pulse?.identity).toContain('Haiku');
        expect(pulse?.identity).toBe('Claude Haiku 5.5');
        expect(previewRun(plugin, 'SummaryRefresh')?.modelId).toBe('gpt-6.2-sol');
        expect(JSON.stringify(aiSettings)).toBe(prior);
        aiSettings.modelPolicy = { type: 'pinned', pinnedAlias: 'unavailable' };
        expect(render(previewRun(plugin, 'InquiryMode'))).toContain('unavailable');
    });

    it('shows the resolved model and Auto alone when there is no named effort', () => {
        const { plugin, render } = fixture();
        const run = previewRun(plugin, 'Onboarding', [{ inputTokens: 1000, outputTokens: 300 }])!;
        expect(run.identity).toBe('Claude Haiku 5.5 · Auto');
        expect(render(run)).not.toMatch(/reasoning/i);
        expect(render(run)).toContain(previewPrice(run.costUSD));
    });

    it('recalculates scope, target length and optional Synopsis without rounding small bills to zero', () => {
        const { plugin, render } = fixture();
        const calls = sceneCalls('SummaryRefresh', [3000], 100);
        const single = previewRun(plugin, 'SummaryRefresh', calls)!;
        const larger = previewRun(plugin, 'SummaryRefresh', sceneCalls('SummaryRefresh', [3000], 250))!;
        expect(larger.costUSD).toBeGreaterThan(single.costUSD!);
        expect(render(single)).not.toMatch(/\$0\.00 USD/);
        const both = [...calls, ...sceneCalls('SummaryRefresh', [600], 40)];
        const expected = both.reduce((sum, c) => sum + estimateCorpusCost('anthropic', 'claude-haiku-5-5',
            c.inputTokens, c.outputTokens, 1, { cacheReuseRatio: 0 }).freshCostUSD, 0);
        expect(previewRun(plugin, 'SummaryRefresh', [...both, ...both])?.costUSD).toBeCloseTo(2 * expected, 10);
    });

    it('distinguishes unknown prices and local inference from zero-dollar cloud runs', () => {
        const { plugin, aiSettings, render } = fixture();
        const calls = sceneCalls('RuntimeAI', [Number.NaN]);
        expect(render(previewRun(plugin, 'RuntimeAI', calls))).toContain('Cost unavailable');
        aiSettings.provider = 'ollama';
        aiSettings.localLlm.defaultModelId = 'my-local-reader';
        const local = render(previewRun(plugin, 'RuntimeAI', calls));
        expect(local).toContain('my-local-reader');
        expect(local).toContain('No API charge');
        expect(local).not.toContain('$');
    });
});
