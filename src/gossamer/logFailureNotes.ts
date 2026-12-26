/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { CANONICAL_PROVIDER_LABELS } from '../ai/runtime/runtimeSelection';
import type { AIProviderId } from '../ai/types';
import { getModelDisplayName } from '../utils/modelResolver';
import { t } from '../i18n';

/**
 * What a Gossamer log says went wrong, and what to try. It names the
 * provider and model that ran, never a fixed one. A run the author stopped
 * says so, and suggests nothing: it did not fail.
 */
export function buildGossamerLogFailureNotes(input: {
    provider: Exclude<AIProviderId, 'none'>;
    modelId: string;
    error: string;
    stoppedByAuthor: boolean;
}): { errorReason: string; suggestedFixes?: string[] } {
    const provider = CANONICAL_PROVIDER_LABELS[input.provider];
    if (input.stoppedByAuthor) {
        return {
            errorReason: t('gossamer.notices.logStoppedByAuthor', {
                model: input.modelId ? getModelDisplayName(input.modelId) : provider,
                provider
            })
        };
    }
    return {
        errorReason: input.error || 'Unknown error.',
        suggestedFixes: [t('gossamer.notices.retryProvider', { provider })]
    };
}
