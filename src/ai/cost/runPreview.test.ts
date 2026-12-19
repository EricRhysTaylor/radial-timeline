import { describe, expect, it, vi } from 'vitest';
import { FakeElement } from '../../../tests/mocks/fakeDom';
import type RadialTimelinePlugin from '../../main';
import { buildDefaultAiSettings } from '../settings/aiSettings';
import { estimateCorpusCost, formatExactUsdCost } from './estimateCorpusCost';
import { previewRun, sceneCalls, showRunPreview } from './runPreview';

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
    it('prices the separate link request and total, also when reusing the editorial model', () => {
        const { plugin, render } = fixture();
        const pulse = previewRun(plugin, 'PulseAnalysis', sceneCalls('PulseAnalysis', [2000]));
        const links = sceneCalls('PassageLookup', [2000]);
        const luna = previewRun(plugin, 'PassageLookup', links, 'luna');
        expect(luna?.modelId).toBe('gpt-6-luna');
        expect(luna?.identity).toContain('Provider default');
        expect(pulse?.identity).toContain('High');
        const text = render(pulse, luna);
        expect(text).toContain('Passage linking');
        expect(text).toContain(formatExactUsdCost(pulse!.costUSD! + luna!.costUSD!));
        expect(previewRun(plugin, 'PassageLookup', links, 'pulse')?.identity).toContain('Medium');
        expect(previewRun(plugin, 'PassageLookup', links, 'haiku')?.identity).toContain('Off');
        expect(previewRun(plugin, 'PassageLookup', links, 'hydrogen')?.modelId).toBe('gemini-4-hydrogen');
        expect(previewRun(plugin, 'PassageLookup', links, 'script')).toBeNull();
        expect(render()).toBe('');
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
        expect(pulse?.identity).not.toMatch(/Auto|High/);
        expect(previewRun(plugin, 'SummaryRefresh')?.modelId).toBe('gpt-6.2-sol');
        expect(JSON.stringify(aiSettings)).toBe(prior);
        aiSettings.modelPolicy = { type: 'pinned', pinnedAlias: 'unavailable' };
        expect(render(previewRun(plugin, 'InquiryMode'))).toContain('unavailable');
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
