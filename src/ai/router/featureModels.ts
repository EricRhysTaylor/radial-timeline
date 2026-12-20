import type { AIProviderId } from '../types';

/** Auto stays with the selected provider. Passage linking has its own picker. */
export const FEATURE_MODELS = {
    anthropic: { editorial: 'claude-opus-5-5', utility: 'claude-haiku-5-5', import: 'claude-haiku-5-5' },
    openai: { editorial: 'gpt-6.2-sol', utility: 'gpt-6-luna', import: 'gpt-6.2-sol' },
    google: { editorial: 'gemini-4-carbon', utility: 'gemini-4-hydrogen', import: 'gemini-4-hydrogen' }
} as const;

export function featurePurpose(feature?: string) {
    switch (feature) {
        case 'PulseAnalysis':
        case 'Gossamer':
        case 'Inquiry':
        case 'InquiryMode':
            return 'editorial';
        case 'SummaryRefresh':
        case 'RuntimeAI':
        case 'TimelineAuditAI':
            return 'utility';
        case 'Onboarding':
            return 'import';
    }
}

export function recommendedAlias(provider: AIProviderId, feature?: string): string | undefined {
    const purpose = featurePurpose(feature);
    if (!purpose || provider === 'none' || provider === 'ollama') return undefined;
    // Carbon can return CONTINUATION before completing Inquiry. Keep other
    // editorial routes and explicit pins independent of this Auto hold.
    if (provider === 'google' && (feature === 'Inquiry' || feature === 'InquiryMode')) return 'gemini-4-hydrogen';
    return FEATURE_MODELS[provider][purpose];
}
