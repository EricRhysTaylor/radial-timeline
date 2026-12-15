import type { AIProviderId } from '../types';

/**
 * One set of request limits per provider. A provider's real account tier
 * governs request RATE, which the provider enforces itself, not per-request
 * output size (and billing is per token generated, not per token requested).
 * Keep conservative request-rate limits while giving thinking-on models enough
 * output room for thinking plus full-book structured JSON on the first attempt.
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
        // Claude 5.x models expose 128k synchronous output and count adaptive
        // thinking against max_tokens. 64k gives Gossamer (~49k) and Inquiry
        // (~58k–64k) room for thinking plus structured JSON on attempt 1, while
        // truncation recovery can still lift to the 128k ceiling.
        providerMaxOutputTokens: 128000,
        defaultInputTokens: 200000,
        defaultOutputTokens: 8000,
        request: { maxOutputTokens: 64000, requestPerMinute: 20, retryAttempts: 2, safeUtilization: 0.7 }
    },
    openai: {
        providerMaxOutputTokens: 128000,
        defaultInputTokens: 1050000,
        defaultOutputTokens: 12000,
        request: { maxOutputTokens: 64000, requestPerMinute: 30, retryAttempts: 2, safeUtilization: 0.7 }
    },
    google: {
        // Gemini 4 Carbon and Hydrogen share maxOutputTokens across thinking
        // and the visible JSON reply; Google recommends at least 32,768 for
        // Carbon. 49,152 keeps Gossamer (~37.6k) and Inquiry (~36.9k–49.2k)
        // above that floor on attempt 1 while leaving 65,536 for ceiling retry.
        providerMaxOutputTokens: 65536,
        defaultInputTokens: 1048576,
        defaultOutputTokens: 12000,
        request: { maxOutputTokens: 49152, requestPerMinute: 30, retryAttempts: 2, safeUtilization: 0.7 }
    },
    ollama: {
        providerMaxOutputTokens: 4000,
        defaultInputTokens: 32000,
        defaultOutputTokens: 2000,
        request: { maxOutputTokens: 1500, requestPerMinute: 12, retryAttempts: 0, safeUtilization: 0.6 }
    }
};
