import type { PreviewTask } from './outputProfile';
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
    // Dec 21 Tidewater + Pride and Prejudice cases in docs/audits/feature-certification.
    // Similar input tokenization, different reply lengths. Keep 5.5 estimates for explicit pins.
    'claude-opus-5-6': {
        charsPerToken: 3, bookCharsPerToken: 3, inquiryFactor: 1.3, inquiryOutput: 6800, beatOutput: 100,
        pulse: { overhead: 3300, output: 1000 }
    },
    'claude-sonnet-5-6': {
        charsPerToken: 3, bookCharsPerToken: 3, inquiryFactor: 1.3, inquiryOutput: 7500, beatOutput: 145,
        pulse: { overhead: 3300, output: 1500 }
    },
    'claude-opus-5-5': {
        charsPerToken: 3, bookCharsPerToken: 3, inquiryFactor: 1.3, inquiryOutput: 10000, beatOutput: 150,
        pulse: { overhead: 3300, output: 1300 }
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
        summary: { overhead: 500, extraOutput: 1100 },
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
        // Summary + Synopsis varied from 3.7k to 8.3k tokens at the same
        // word targets. Keep the high-reasoning tail in the range below.
        summary: { overhead: 750, extraOutput: 2150 },
        date: { overhead: 1600, output: 3000 },
        runtime: { overhead: 500, output: 800 },
        import: { split: 800, survey: 1800, extraInput: 500 }
    }
};

export function previewProfile(modelId: string): PreviewProfile | undefined {
    return Object.prototype.hasOwnProperty.call(profiles, modelId) ? profiles[modelId] : undefined;
}

// Serialized prompt sizes also drift from provider counts. Vary only
// approximate inputs, never authoritative counts. Reprice each scenario
// through the provider table in case it crosses a long-context tier.
export function previewInputs(tokens: number, heuristic = true) {
    if (!heuristic) return { low: tokens, high: tokens };
    return { low: Math.max(1, Math.floor(tokens * 0.9)), high: Math.ceil(tokens * 1.1) };
}

export interface PriceRange { low: number; high: number }

/** Rounded planning scenarios from the two manuscripts. These are neither
 * confidence intervals nor request ceilings. Price inputs and caches separately. */
export function previewReplies(task: PreviewTask | 'InquiryMode', model: string, output: number,
    samples: number[] = [], limit = Number.MAX_SAFE_INTEGER) {
    if (samples.length >= 3) {
        // Sorted successful replies of comparable size. Keep some headroom
        // even when the few samples on hand happen to be almost identical.
        const typical = samples[Math.floor(samples.length / 2)];
        return {
            low: Math.floor(Math.min(typical * 0.8, samples[Math.floor(samples.length * 0.1)])),
            typical,
            high: Math.ceil(Math.max(typical * 1.2, samples[Math.floor(samples.length * 0.9)]))
        };
    }
    const hydrogen = model === 'gemini-4-hydrogen';
    const carbon = model === 'gemini-4-carbon';
    let low = 1, high = 1;
    if (task === 'InquiryMode') {
        low = 0.6;
        high = 1.5;
    } else if (task === 'PulseAnalysis' || task === 'Gossamer') {
        low = 0.6;
        high = 1.6;
    } else if (task === 'SummaryRefresh' || task === 'Synopsis') {
        low = carbon ? 0.35 : 0.7;
        high = hydrogen ? 2 : carbon ? 2.8 : 1.5;
    } else if (task === 'TimelineAuditAI') {
        low = 0.5;
        high = hydrogen ? 1.5 : 2;
    } else if (task === 'RuntimeAI' || task === 'PassageLookup') {
        low = 0.6;
        high = 1.5;
    }
    // Two incomplete Carbon answers consumed 32k tokens. For a manual pin,
    // show the full configured reply allowance, without learning from a failure.
    const incomplete = carbon && task === 'InquiryMode' ? Math.min(65536, limit) : 0;
    return {
        low: Math.max(1, Math.floor(output * low)),
        typical: output,
        high: Math.min(limit, Math.max(incomplete, Math.ceil(output * high)))
    };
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
    const replies = previewReplies('InquiryMode', modelId, prediction.outputTokens, [], maxOutput);
    const inputs = previewInputs(prediction.inputTokens, method === 'heuristic_chars');
    const price = (inputTokens: number, tokens: number) => estimateCorpusCost(provider, modelId, inputTokens, tokens, passes, {
        cacheWriteTtl: ANTHROPIC_REQUESTED_CACHE_TTL,
        cacheWriteRatio: previewWriteRatio(provider, modelId),
        cacheReuseRatio
    });
    const typical = price(prediction.inputTokens, replies.typical);
    const low = price(inputs.low, replies.low);
    const high = price(inputs.high, replies.high);
    return {
        ...typical,
        freshRange: { low: low.freshCostUSD, high: high.freshCostUSD },
        cachedRange: low.cachedCostUSD == null || high.cachedCostUSD == null
            ? undefined : { low: low.cachedCostUSD, high: high.cachedCostUSD }
    };
}
