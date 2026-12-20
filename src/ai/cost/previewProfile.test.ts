import { describe, expect, it } from 'vitest';
import type { AIProviderId } from '../types';
import { forecastOnboardingTokens } from '../../onboarding/costForecast';
import { estimateCorpusCost, estimateUsageCost } from './estimateCorpusCost';
import { inquiryPreviewCost, inquiryPreviewTokens, previewWriteRatio } from './previewProfile';
import { gossamerPlan, sceneCalls, type PreviewCall } from './runPreview';

// Token counts only, from feature certification a2a35f707 on Pride & Prejudice.
// Compare both sides at the same rates (Carbon Summary predates a rate change).
// This is a calibration regression, not independent evidence of future accuracy.
type Sample = [input: number, output: number, written?: number];
const cases: { model: string; provider: AIProviderId; samples: Record<string, Sample[]> }[] = [
    { model: 'claude-opus-5-5', provider: 'anthropic', samples: {
        'pulse': [[15537, 869], [13236, 972], [20266, 949]],
        'gossamer': [[239579, 2042, 239330]],
        'inquiry': [[244866, 9522, 244824]]
    } },
    { model: 'claude-haiku-5-5', provider: 'anthropic', samples: {
        'pulse': [[16265, 1166], [13959, 1172], [20995, 1190]],
        'summary': [[7211, 588], [7928, 651]],
        'gossamer': [[239579, 1279, 239330]],
        'inquiry': [[244857, 10616, 244824]],
        'date-audit': [[11656, 889], [8069, 727], [10208, 865]],
        'runtime': [[5256, 337], [5896, 343]],
        'OnboardingSplit': [[5238, 262], [6141, 337]],
        'OnboardingSurvey': [[3937, 146]],
        'OnboardingScene': [[7097, 372], [7429, 363], [12704, 382], [9225, 368]],
        'OnboardingEntity': [[5540, 546], [5718, 512]]
    } },
    { model: 'gpt-6-luna', provider: 'openai', samples: {
        'pulse': [[10628, 1150], [8854, 1026], [13885, 1188]],
        'summary': [[3934, 2699], [4389, 2259]],
        'gossamer': [[165093, 2984]],
        'inquiry': [[168196, 4924]],
        'date-audit': [[7300, 675], [4789, 1996], [6439, 625]],
        'runtime': [[3070, 207], [3501, 210]]
    } },
    { model: 'gpt-6.2-sol', provider: 'openai', samples: {
        'pulse': [[10214, 889], [8444, 1066], [13475, 1208]],
        'summary': [[3951, 359], [4398, 318]],
        'gossamer': [[165142, 1444, 164990]],
        'inquiry': [[168281, 6324, 168259]],
        'date-audit': [[7335, 228], [4824, 472], [6474, 561]],
        'runtime': [[3084, 71], [3515, 84]],
        'OnboardingSplit': [[3244, 92], [3844, 81]],
        'OnboardingSurvey': [[2176, 80]],
        'OnboardingScene': [[4313, 148], [4553, 134], [8199, 167], [5789, 243]],
        'OnboardingEntity': [[3411, 277], [3450, 282]]
    } },
    { model: 'gemini-4-carbon', provider: 'google', samples: {
        'pulse': [[10802, 5159], [9099, 5130], [13973, 5862]],
        'summary': [[4382, 2587], [4819, 661]],
        'gossamer': [[166595, 16745]]
    } },
    { model: 'gemini-4-hydrogen', provider: 'google', samples: {
        'pulse': [[11438, 2161], [10439, 2476], [14613, 2158]],
        'summary': [[4376, 3696], [4798, 4575]],
        'gossamer': [[166592, 2624]],
        'inquiry': [[170302, 14120]],
        'runtime': [[3275, 892], [3699, 631]],
        'OnboardingSplit': [[3567, 628], [4090, 921]],
        'OnboardingSurvey': [[2383, 1734]]
    } }
];

// Only lengths from the certification vault. The synthetic prompt reproduces
// the same ASCII, two-byte and three-byte character counts, without any prose.
function previewCalls(model: string, feature: string): PreviewCall[] {
    const stage = (manuscriptChars: number, splitChars = 0, count = 1) => forecastOnboardingTokens({
        modelId: model, manuscriptChars, chapterCount: count, sceneCount: count, entityCount: 1,
        splitInputs: { chars: splitChars, calls: 1 }, generateSummaries: true,
        promptChars: { split: 2937, scene: 5129, survey: 2215, entity: 2006 }
    }).stages;
    switch (feature) {
        case 'pulse': return sceneCalls('PulseAnalysis', [36198, 29554, 51054], 0, model);
        case 'summary': return [
            ...sceneCalls('SummaryRefresh', [11312, 13039], 200, model),
            ...sceneCalls('SummaryRefresh', [1200, 1200], 30, model, true)
        ];
        case 'date-audit': return sceneCalls('TimelineAuditAI', [26992, 16692, 23172], 0, model);
        case 'runtime': return sceneCalls('RuntimeAI', [11312, 13039], 0, model);
        case 'gossamer': return gossamerPlan({
            userPrompt: 'a'.repeat(697284) + 'é'.repeat(14) + '’'.repeat(4274)
        }, 15)(model);
        case 'OnboardingSplit': return [stage(8796, 9179).splitting, stage(28996, 12969).splitting];
        case 'OnboardingSurvey': return [stage(686647, 0, 61).survey];
        case 'OnboardingScene': return [10671, 12012, 27522, 16941].map(chars => stage(chars).extraction);
        case 'OnboardingEntity': return [stage(1).entities, stage(1).entities];
        default: throw new Error('Unexpected certification feature ' + feature);
    }
}

describe('Offline price preview regression by model and feature', () => {
    for (const { model, provider, samples } of cases) {
        for (const [feature, rows] of Object.entries(samples)) {
            it(model + ' ' + feature + ' total stays within 15% of measured usage', () => {
                const measured = rows.reduce((sum, [inputTokens, outputTokens, written = 0]) => {
                    const cost = estimateUsageCost(provider, model, {
                        inputTokens, outputTokens, cacheCreationInputTokens: written,
                        rawInputTokens: inputTokens - written
                    }, written ? 'created' : undefined, '1h');
                    return sum + (cost?.totalCostUSD ?? Number.NaN);
                }, 0);
                const preview = feature === 'inquiry'
                    ? inquiryPreviewCost(provider, model, provider === 'anthropic' ? 189808 : 189827,
                        'heuristic_chars', null, 65536, 1, 0).freshCostUSD
                    : previewCalls(model, feature).reduce((sum, call) => sum + estimateCorpusCost(
                        provider, model, call.inputTokens, call.outputTokens, 1, {
                            cacheWriteRatio: feature === 'gossamer' ? previewWriteRatio(provider, model) : 0,
                            cacheReuseRatio: 0, cacheWriteTtl: '1h'
                        }).freshCostUSD, 0);
                expect(measured).toBeGreaterThan(0);
                expect(Math.abs(preview / measured - 1)).toBeLessThan(0.15);
            });
        }
    }

    it('prices the first one-hour write independently of the read window', () => {
        const price = (share: number) => inquiryPreviewCost('anthropic', 'claude-opus-5-5',
            100000, 'anthropic_count', 2000, 128000, 1, share);
        expect(price(0).freshCostUSD).toBeCloseTo(0.84, 6);
        expect(price(0.9).freshCostUSD).toBe(price(0).freshCostUSD);
        expect(price(0.9).cachedCostUSD).toBeCloseTo(0.098, 6);
    });

    it('preserves measured counts, personal history, limits and generic defaults', () => {
        expect(inquiryPreviewTokens('claude-opus-5-5', 45000, 'anthropic_count', 5300, 5000))
            .toEqual({ inputTokens: 45000, outputTokens: 5000 });
        expect(inquiryPreviewTokens('unknown', 10000, 'heuristic_chars', null, 8000))
            .toEqual({ inputTokens: 10000, outputTokens: 4000 });
        // Both failed Carbon requests used 32768 tokens. Do not learn from it.
        const pinned = inquiryPreviewCost('google', 'gemini-4-carbon', 14396, 'heuristic_chars', null, 65536, 1, 0);
        expect(pinned.freshRange.high).toBeGreaterThanOrEqual(0.714248);
        expect(inquiryPreviewTokens('gemini-4-carbon', 189827, 'heuristic_chars', null, 65536).outputTokens)
            .toBe(4000);
    });
});
