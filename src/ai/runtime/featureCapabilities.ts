/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

import type { PinnedModelCannotRunError } from '../router/selectModel';
import type { Capability } from '../types';
import { t } from '../../i18n';

/**
 * What each feature needs from a cloud model. The run requests and the
 * pre-run check both read this, so a model the check lets through is one
 * the run can use, and a model the check stops is never swapped in silence.
 */
export const FEATURE_REQUIRED_CAPABILITIES = {
    Gossamer: ['jsonStrict', 'longContext', 'reasoningStrong', 'highOutputCap'],
    PulseAnalysis: ['jsonStrict', 'reasoningStrong'],
    SummaryRefresh: ['jsonStrict', 'reasoningStrong'],
    RuntimeAI: ['jsonStrict', 'reasoningStrong'],
    TimelineAuditAI: ['jsonStrict', 'reasoningStrong'],
    InquiryMode: ['longContext', 'jsonStrict', 'reasoningStrong', 'highOutputCap']
} as const satisfies Record<string, readonly Capability[]>;

export type CapabilityCheckedFeature = keyof typeof FEATURE_REQUIRED_CAPABILITIES;

export function featureRequiredCapabilities(feature: CapabilityCheckedFeature): Capability[] {
    return [...FEATURE_REQUIRED_CAPABILITIES[feature]];
}

const FEATURE_NAME_KEYS: Record<string, string> = {
    Gossamer: 'modalSetup.featureNames.gossamer',
    PulseAnalysis: 'modalSetup.featureNames.pulse',
    SummaryRefresh: 'modalSetup.featureNames.summary',
    RuntimeAI: 'modalSetup.featureNames.runtime',
    TimelineAuditAI: 'modalSetup.featureNames.timelineAudit',
    InquiryMode: 'modalSetup.featureNames.inquiry',
    Inquiry: 'modalSetup.featureNames.inquiry'
};

/**
 * The author-facing reason a chosen model can't run a feature, by name:
 * "Claude Haiku 5.5 can't run Gossamer. Choose a model that can, such as
 * Claude Opus 5.5, in AI settings."
 */
export function describeModelCannotRun(error: PinnedModelCannotRunError, feature: string): string {
    const featureName = t(FEATURE_NAME_KEYS[feature] ?? 'modalSetup.featureNames.fallback');
    return error.capableModel
        ? t('modalSetup.aiModelCannotRun', { model: error.pinned.label, feature: featureName, alternative: error.capableModel.label })
        : t('modalSetup.aiModelCannotRunNoAlternative', { model: error.pinned.label, feature: featureName });
}
