/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

import type { ModelInfo } from '../types';
import { FEATURE_CERTIFICATION_RESULTS } from './certifiedFeatures.generated';

/** The features a certification run checks (featureCertification.test.ts). */
export type CertifiedFeature = 'pulse' | 'summary' | 'gossamer' | 'inquiry' | 'date-audit';

export interface CertificationResult {
    book: string;
    certifiedOn: string;
    /** Features where every case passed the production validators. */
    passed: readonly CertifiedFeature[];
}

/** Run feature names (AIRunRequest.feature) to the feature their certification checks. */
const RUN_FEATURE_TO_CERTIFIED: Record<string, CertifiedFeature> = {
    PulseAnalysis: 'pulse',
    SummaryRefresh: 'summary',
    Gossamer: 'gossamer',
    InquiryMode: 'inquiry',
    Inquiry: 'inquiry',
    TimelineAuditAI: 'date-audit'
};

/**
 * Whether this model passed this feature's certification. A model whose
 * capability tags would refuse a feature may still run it when the author
 * chose it and it passed: Claude Haiku 5.5 passed Pulse, Gossamer and
 * Inquiry on Pride & Prejudice (2026-10-12) without the tags those need.
 * Date audit has its own scan cases. Runtime has no certification yet.
 */
export function isModelCertifiedFor(model: Pick<ModelInfo, 'provider' | 'id'>, feature: string | undefined): boolean {
    const certified = feature ? RUN_FEATURE_TO_CERTIFIED[feature] : undefined;
    if (!certified) return false;
    return FEATURE_CERTIFICATION_RESULTS[`${model.provider}/${model.id}`]?.passed.includes(certified) ?? false;
}
