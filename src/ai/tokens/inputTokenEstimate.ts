import type {
    EvidenceDocument,
    InputTokenEstimateMethod
} from '../types';
import { estimateTokensFromChars, DEFAULT_CHARS_PER_TOKEN } from '../estimates';

export { DEFAULT_CHARS_PER_TOKEN };

export type TokenEstimateMethod = InputTokenEstimateMethod;

export interface InputTokenEstimate {
    inputTokens: number;
    method: TokenEstimateMethod;
    uncertaintyTokens: number;
    error?: string;
}

export interface EstimateInputTokensRequest {
    systemPrompt?: string | null;
    userPrompt: string;
    evidenceDocuments?: EvidenceDocument[];
    jsonSchema?: Record<string, unknown>;
    safeInputBudget?: number;
    charsPerToken?: number;
}

const HEURISTIC_UNCERTAINTY_RATIO = 0.04;
const HEURISTIC_UNCERTAINTY_MIN = 3000;
// Retained only to interpret estimates stored by older plugin versions.
const PROVIDER_COUNT_UNCERTAINTY_RATIO = 0.005;
const PROVIDER_COUNT_UNCERTAINTY_MIN = 256;

export function describeTokenEstimateMethod(method: TokenEstimateMethod): string {
    if (method === 'anthropic_count') return 'Anthropic provider count';
    if (method === 'google_count') return 'Gemini provider count';
    if (method === 'unavailable') return 'Provider count unavailable';
    return 'Local estimate (no provider request)';
}

// Canonical implementation lives in ai/estimates/tokenEstimate.ts — a pure
// module with no plugin/API dependencies, so it can be shared downward without
// dragging this file's provider clients along. Re-exported, never re-written.
export { estimateTokensFromChars };

/**
 * Tokens reserved for one non-ASCII code point: its UTF-8 byte count.
 * ASCII (0 here) is counted separately, four characters a token.
 * A lone surrogate counts as U+FFFD (3 bytes), as TextEncoder writes it.
 */
export function nonAsciiTokenCost(codePoint: number): number {
    if (codePoint <= 0x7f) return 0;
    return codePoint <= 0x7ff ? 2 : codePoint <= 0xffff ? 3 : 4;
}

/**
 * Local execution estimate, separate from the UI corpus chars/4 metric.
 * Non-ASCII text reserves its UTF-8 byte count: chars/4 badly undercounts
 * CJK and other scripts. No provider tokenizer or network request is used.
 */
function estimateExecutionTextTokens(text: string, charsPerToken = DEFAULT_CHARS_PER_TOKEN): number {
    let asciiChars = 0;
    let unicodeBytes = 0;
    for (const char of text) {
        const codePoint = char.codePointAt(0) ?? 0;
        if (codePoint <= 0x7f) asciiChars += 1;
        else unicodeBytes += nonAsciiTokenCost(codePoint);
    }
    return estimateTokensFromChars(asciiChars, charsPerToken) + unicodeBytes;
}

export function estimateHeuristicInputTokens(params: {
    systemPrompt?: string | null;
    userPrompt?: string | null;
    evidenceDocuments?: ReadonlyArray<{ title?: string; content?: string }>;
    jsonSchema?: Record<string, unknown>;
    charsPerToken?: number;
}): number {
    const parts = [params.systemPrompt, params.userPrompt];
    for (const doc of params.evidenceDocuments ?? []) { // SAFE: no documents means only system/user content contributes
        parts.push(doc.title, '    ', doc.content);
    }
    if (params.jsonSchema) parts.push(JSON.stringify(params.jsonSchema));
    return estimateExecutionTextTokens(parts.filter((part): part is string => typeof part === 'string').join(''), params.charsPerToken);
}

export function estimateUncertaintyTokens(method: TokenEstimateMethod, safeInputBudget?: number): number {
    const budget = Number.isFinite(safeInputBudget) ? Math.max(0, Math.floor(safeInputBudget as number)) : 0;
    if (method === 'anthropic_count' || method === 'google_count') {
        return Math.max(PROVIDER_COUNT_UNCERTAINTY_MIN, Math.floor(budget * PROVIDER_COUNT_UNCERTAINTY_RATIO));
    }
    return Math.max(HEURISTIC_UNCERTAINTY_MIN, Math.floor(budget * HEURISTIC_UNCERTAINTY_RATIO));
}

/** All estimates are local. This module must never import credentials or a transport. */
export function estimateInputTokens(request: EstimateInputTokensRequest): InputTokenEstimate {
    return {
        inputTokens: estimateHeuristicInputTokens(request),
        method: 'heuristic_chars',
        uncertaintyTokens: estimateUncertaintyTokens('heuristic_chars', request.safeInputBudget)
    };
}
