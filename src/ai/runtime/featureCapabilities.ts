/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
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

/** The name an author sees for a feature, or null when it has none on screen. */
export function featureName(feature: string): string | null {
    const key = FEATURE_NAME_KEYS[feature];
    return key ? t(key) : null;
}

/**
 * The author-facing reason a chosen model isn't used for a feature, by name:
 * "Claude Haiku 5.5 isn't certified for Summary yet. Choose a model that is,
 * such as Claude Sonnet 5.6, in AI settings." A model that is cleared for the
 * feature but too small for this request gets its own reason. Another model is
 * named only when one can run the request.
 */
export function describeModelCannotRun(error: PinnedModelCannotRunError, feature: string): string {
    const name = featureName(feature) ?? t('modalSetup.featureNames.fallback');
    const values = { model: error.pinned.label, feature: name };
    const alternative = error.capableModel?.label;
    if (error.tooSmall) {
        return alternative
            ? t('modalSetup.aiModelTooSmall', { ...values, alternative })
            : t('modalSetup.aiModelTooSmallNoAlternative', values);
    }
    return alternative
        ? t('modalSetup.aiModelNotCertified', { ...values, alternative })
        : t('modalSetup.aiModelNotCertifiedNoAlternative', values);
}
