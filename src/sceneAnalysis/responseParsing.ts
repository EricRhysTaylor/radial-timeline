/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { getSceneAnalysisJsonSchema } from '../ai/prompts/sceneAnalysis';
import { validateJsonResponse } from '../ai/runtime/jsonValidator';
import type { ScenePulse } from './types';

/**
 * The AI's Pulse answer as typed data, checked against the Pulse schema by
 * the same validator the AI client uses. An answer that does not match is an
 * error: a grade or sign is never rewritten into a valid one.
 */
export function parsePulseAnalysisResponse(content: string): ScenePulse {
    const validation = validateJsonResponse<ScenePulse>(content, getSceneAnalysisJsonSchema());
    if (!validation.ok || !validation.parsed) {
        throw validation.error ?? new Error('Pulse analysis response failed schema validation.');
    }
    return validation.parsed;
}
