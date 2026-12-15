import type { AIProviderId } from '../types';

/**
 * One set of request limits per provider. These were the "Tier 1" row of the
 * retired Access setting (removed 2026-12-14): every author who never changed
 * that setting already ran on them. A provider's real account tier governs
 * request RATE, which the provider enforces itself, not per-request size.
 */
export interface ProviderRequestCap {
    maxOutputTokens: number;
    requestPerMinute: number;
    retryAttempts: number;
    safeUtilization: number;
}

export interface ProviderCapsDefinition {
    providerMaxOutputTokens: number;
    defaultInputTokens: number;
    defaultOutputTokens: number;
    request: ProviderRequestCap;
}

export const PROVIDER_CAPS: Record<Exclude<AIProviderId, 'none'>, ProviderCapsDefinition> = {
    anthropic: {
        // Claude 4.x models RT serves expose 128k synchronous output without a
        // beta header. The request cap stays smaller as a per-request
        // blast-radius limit, but truncation recovery can request the
        // provider/model ceiling.
        providerMaxOutputTokens: 128000,
        defaultInputTokens: 200000,
        defaultOutputTokens: 8000,
        request: { maxOutputTokens: 16000, requestPerMinute: 20, retryAttempts: 1, safeUtilization: 0.7 }
    },
    openai: {
        providerMaxOutputTokens: 128000,
        defaultInputTokens: 1050000,
        defaultOutputTokens: 12000,
        request: { maxOutputTokens: 32000, requestPerMinute: 30, retryAttempts: 1, safeUtilization: 0.7 }
    },
    google: {
        // Output cap rescaled 2026-05-22 because Gemini 2.5+/3.x have thinking
        // enabled by default and thinking tokens count against
        // maxOutputTokens. The prior 8k cap starved Inquiry — thinking burned
        // most of it and the visible JSON response was truncated. 16k leaves
        // room for ~4-6k of thinking PLUS the structured output.
        providerMaxOutputTokens: 65536,
        defaultInputTokens: 1048576,
        defaultOutputTokens: 12000,
        request: { maxOutputTokens: 16384, requestPerMinute: 30, retryAttempts: 1, safeUtilization: 0.7 }
    },
    ollama: {
        providerMaxOutputTokens: 4000,
        defaultInputTokens: 32000,
        defaultOutputTokens: 2000,
        request: { maxOutputTokens: 1500, requestPerMinute: 12, retryAttempts: 0, safeUtilization: 0.6 }
    }
};
