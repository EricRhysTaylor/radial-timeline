/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import type { TFile } from 'obsidian';
import type { AIRunAdvancedContext } from '../ai/types';
import type { PulseGrade } from '../utils/sceneHelpers';

/**
 * Local representation of a manuscript scene.
 */
export interface SceneData {
    file: TFile;
    frontmatter: Record<string, unknown>;
    sceneNumber: number | null;
    /** Exact decimal scene label from the filename (e.g. "1.10" without trailing-zero truncation). */
    sceneNumberLabel?: string | null;
    body: string;
    /** Full source revision captured locally; never added to scene YAML or provider prompts. */
    sourceRevision?: string;
    sourcePath?: string;
}

/**
 * Response payload returned by AI providers (streamlined for callers).
 */
export interface AiProviderResponse {
    result: string | null;
    parsedAnalysis?: ScenePulse | null;
    /** Who produced the result, for the update stamp ("Claude Opus 5.5 API"). */
    attribution: string | null;
    providerUsed?: Exclude<'openai' | 'anthropic' | 'google' | 'ollama', 'none'> | null;
    advancedContext?: AIRunAdvancedContext;
}

/** One pulse point: "+" positive, "-" negative, "?" neutral. */
export interface PulseFinding {
    title: string;
    sign: '+' | '-' | '?';
    comment: string;
}

/**
 * A scene's Pulse as the AI returns it (the schema in
 * ai/prompts/sceneAnalysis.ts). It stays in this shape until it is saved.
 */
export interface ScenePulse {
    previousSceneAnalysis: PulseFinding[];
    currentSceneAnalysis: PulseFinding[];
    nextSceneAnalysis: PulseFinding[];
    sceneGrade: PulseGrade;
    improvement: string;
}

/** The lines saved in the scene note, one list per property. */
export interface PulseLines {
    previousSceneAnalysis: string[];
    currentSceneAnalysis: string[];
    nextSceneAnalysis: string[];
}
