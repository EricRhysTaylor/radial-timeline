import { estimateCorpusCost } from './estimateCorpusCost';
import { ANTHROPIC_REQUESTED_CACHE_TTL } from '../settings/aiSettings';
import type { AIProviderId, InputTokenEstimateMethod } from '../types';

// Planning assumptions for local price previews ONLY. Never feed these into
// context limits, request caps, dispatch, usage accounting or certification.
// Rounded from the December 2026 feature runs. Reply sizes include reasoning.
// Unknown models and unmeasured tasks retain the existing generic allowances.
interface PreviewProfile {
    charsPerToken: number;
    bookCharsPerToken: 3 | 4.5;
    // The Inquiry snapshot already includes Unicode and the request envelope.
    inquiryFactor: number;
    inquiryOutput?: number;
    beatOutput: number;
    pulse: { overhead: number; output: number };
    summary?: { overhead: number; extraOutput: number };
    date?: { overhead: number; output: number };
    runtime?: { overhead: number; output: number };
    import?: {
        split: number;
        survey: number;
        scene?: number;
        entity?: number;
        // Extra structured instructions, vocabulary and grounding beyond
        // the fixed envelope measured by the import window.
        extraInput: number;
    };
}

const profiles: Readonly<Partial<Record<string, PreviewProfile>>> = {
    'claude-opus-5-5': {
        charsPerToken: 3, bookCharsPerToken: 3, inquiryFactor: 1.3, inquiryOutput: 10000, beatOutput: 150,
        pulse: { overhead: 3300, output: 1000 }
    },
    'claude-haiku-5-5': {
        charsPerToken: 3, bookCharsPerToken: 3, inquiryFactor: 1.3, inquiryOutput: 11000, beatOutput: 100,
        pulse: { overhead: 4000, output: 1200 },
        summary: { overhead: 1400, extraOutput: 110 },
        date: { overhead: 2400, output: 850 },
        runtime: { overhead: 1500, output: 350 },
        import: { split: 300, survey: 200, scene: 400, entity: 550, extraInput: 1500 }
    },
    'gpt-6-luna': {
        charsPerToken: 4.25, bookCharsPerToken: 4.5, inquiryFactor: 0.9, inquiryOutput: 5000, beatOutput: 200,
        pulse: { overhead: 1800, output: 1150 },
        summary: { overhead: 500, extraOutput: 1050 },
        date: { overhead: 1000, output: 1100 },
        runtime: { overhead: 450, output: 210 }
    },
    'gpt-6.2-sol': {
        charsPerToken: 4.25, bookCharsPerToken: 4.5, inquiryFactor: 0.9, inquiryOutput: 6500, beatOutput: 100,
        pulse: { overhead: 1500, output: 1100 },
        summary: { overhead: 500, extraOutput: 0 },
        date: { overhead: 1000, output: 450 },
        runtime: { overhead: 450, output: 90 },
        import: { split: 100, survey: 100, scene: 180, entity: 300, extraInput: 600 }
    },
    'gemini-4-carbon': {
        // The rejected Inquiry answer is not a successful output sample.
        charsPerToken: 4.1, bookCharsPerToken: 4.5, inquiryFactor: 0.9, beatOutput: 1100,
        pulse: { overhead: 2000, output: 5500 },
        summary: { overhead: 650, extraOutput: 650 }
    },
    'gemini-4-hydrogen': {
        charsPerToken: 4.1, bookCharsPerToken: 4.5, inquiryFactor: 0.9, inquiryOutput: 14500, beatOutput: 180,
        pulse: { overhead: 2800, output: 2300 },
        summary: { overhead: 650, extraOutput: 1900 },
        runtime: { overhead: 500, output: 800 },
        import: { split: 800, survey: 1800, extraInput: 500 }
    }
};

export function previewProfile(modelId: string): PreviewProfile | undefined {
    return Object.prototype.hasOwnProperty.call(profiles, modelId) ? profiles[modelId] : undefined;
}

export function inquiryPreviewTokens(modelId: string, input: number, method: InputTokenEstimateMethod,
    learnedOutput: number | null, maxOutput: number) {
    const profile = previewProfile(modelId);
    return {
        inputTokens: method === 'heuristic_chars' ? Math.ceil(input * (profile?.inquiryFactor ?? 1)) : input,
        outputTokens: Math.min(maxOutput, learnedOutput ?? profile?.inquiryOutput ?? 4000)
    };
}

// A fresh prefix write and a subsequent read are independent price inputs.
// Sol reported a write on both whole-book features. Luna reported none.
export function previewWriteRatio(provider: string, modelId: string): number {
    return provider === 'anthropic' || (provider === 'openai' && modelId === 'gpt-6.2-sol') ? 1 : 0;
}

/** Inquiry and the model comparison table must price the same first request. */
export function inquiryPreviewCost(
    provider: AIProviderId, modelId: string, input: number, method: InputTokenEstimateMethod,
    learnedOutput: number | null, maxOutput: number, passes: number, cacheReuseRatio: number
) {
    const prediction = inquiryPreviewTokens(modelId, input, method, learnedOutput, maxOutput);
    return estimateCorpusCost(provider, modelId, prediction.inputTokens, prediction.outputTokens, passes, {
        cacheWriteTtl: ANTHROPIC_REQUESTED_CACHE_TTL,
        cacheWriteRatio: previewWriteRatio(provider, modelId),
        cacheReuseRatio
    });
}
