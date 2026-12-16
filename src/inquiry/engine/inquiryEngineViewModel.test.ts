import { describe, expect, it } from 'vitest';
import type { RTCorpusTokenEstimate } from '../../ai/types';
import { buildInquiryEngineCorpusSummary } from './inquiryEngineViewModel';

const empty = {
    sceneCount: 0, outlineCount: 0, referenceCount: 0, evidenceChars: 0, estimatedTokens: 0,
    method: 'rt_cleaned_corpus_exact',
    breakdown: { scenesTokens: 0, outlineTokens: 0, referenceTokens: 0 }
} as RTCorpusTokenEstimate;
const fmt = (value: number) => `~${value}`;

describe('buildInquiryEngineCorpusSummary', () => {
    it('says "Estimating…" only while an estimate is being built', () => {
        expect(buildInquiryEngineCorpusSummary(empty, 0, fmt)).toBe('Full request · Estimating…');
    });

    it('says "unavailable" when the estimate could not be built', () => {
        expect(buildInquiryEngineCorpusSummary(empty, 0, fmt, 'unavailable')).toBe('Full request · unavailable');
    });
});
