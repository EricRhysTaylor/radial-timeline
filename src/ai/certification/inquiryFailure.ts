import type { InquiryRunTrace } from '../../inquiry/runner/types';

// Keep provider response bodies and manuscript excerpts out of the report.
// Usage alone cannot distinguish a cutoff from a rejected, complete answer.
export function inquiryFailure(trace: Pick<InquiryRunTrace, 'requestPayload' | 'response' | 'failureStage'>,
    reason?: string): string {
    const data = trace.response?.responseData as { candidates?: { finishReason?: string }[] } | undefined;
    const request = trace.requestPayload as { generationConfig?: { maxOutputTokens?: number } } | undefined;
    const finish = data?.candidates?.[0]?.finishReason;
    const limit = request?.generationConfig?.maxOutputTokens;
    const cause = reason?.trim() || trace.response?.aiReason?.trim() || trace.failureStage
        || (trace.response?.error ? 'provider error' : 'no validated findings');
    const details = [
        cause,
        typeof finish === 'string' && /^[A-Z_]{1,64}$/.test(finish) ? finish : undefined,
        typeof limit === 'number' ? `requested output limit ${limit}` : undefined
    ];
    return details.filter(Boolean).join(', ');
}
