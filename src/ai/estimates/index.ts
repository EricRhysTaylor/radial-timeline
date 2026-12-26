/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/**
 * Canonical AI estimate contracts — shared across every AI-facing UI
 * surface. See doctrine in `./tokenEstimate.ts`.
 */

export {
    type TokenEstimate,
    TOKEN_ESTIMATE_SOURCE_LABEL,
    TOKEN_ESTIMATE_DISCLOSURE,
    pickBestTokenEstimate,
    tokenEstimateFromMethod,
    formatTokenShorthand,
    formatTokenHeadline,
    estimateTokensFromChars,
    DEFAULT_CHARS_PER_TOKEN
} from './tokenEstimate';
