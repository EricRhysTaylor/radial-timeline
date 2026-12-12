/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

import type { Triplet } from './TripletBuilder';
import type { PulseFinding, PulseLines, ScenePulse } from './types';

/** The scenes a Pulse was run on; prev or next is null at the manuscript's edges. */
export type PulseLineScenes = Triplet<{ sceneNumber: number | null }>;

/** A saved line is one line: a line break inside a title or comment becomes a space. */
function oneLine(text: string): string {
    return text.replace(/\s+/g, ' ').trim();
}

function pulseLine(lead: string[], comment: string): string {
    const head = lead.filter(Boolean).join(' ');
    const tail = oneLine(comment);
    return tail ? `${head} / ${tail}` : head;
}

/** "[Number] Title sign / Comment"; only a list's first line carries its scene's number. */
function findingLines(findings: PulseFinding[], sceneNumber: number | null): string[] {
    return findings.map((finding, index) => pulseLine(
        [index === 0 && sceneNumber !== null ? String(sceneNumber) : '', oneLine(finding.title), finding.sign],
        finding.comment
    ));
}

/**
 * A scene's Pulse as the lines saved in its note. The scene numbers are the
 * plugin's own, never the AI's: a scene with no number gets no number.
 * The current scene's first line is its grade, "[Number] Grade / Improvement",
 * which readPulseGrade reads back for the number squares and the heatmap.
 * A neighbor the triplet does not have gets no lines, whatever the AI sent.
 */
export function formatPulseLines(pulse: ScenePulse, scenes: PulseLineScenes): PulseLines {
    const currentNumber = scenes.current.sceneNumber;
    return {
        previousSceneAnalysis: scenes.prev ? findingLines(pulse.previousSceneAnalysis, scenes.prev.sceneNumber) : [],
        currentSceneAnalysis: [
            pulseLine([currentNumber !== null ? String(currentNumber) : '', pulse.sceneGrade], pulse.improvement),
            ...findingLines(pulse.currentSceneAnalysis, null)
        ],
        nextSceneAnalysis: scenes.next ? findingLines(pulse.nextSceneAnalysis, scenes.next.sceneNumber) : []
    };
}
