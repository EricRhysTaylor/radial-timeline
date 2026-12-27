/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Timeline Date Audit - Accepted dates across an AI scan
 *
 * An AI scan replaces the audit result on screen. A date the author accepted
 * before the scan stays accepted only when the new result suggests that same
 * date for the scene: accepting is consent to one date, not to whatever the
 * scan proposes next.
 */

import type { TimelineAuditFinding } from './types';

/** The suggestion an author accepted for one scene. */
export interface AcceptedSuggestion {
    suggestedWhen: number;
    dateOnly: boolean;
}

/** Every accepted suggestion, keyed by scene path. */
export function captureAcceptedSuggestions(findings: readonly TimelineAuditFinding[]): Map<string, AcceptedSuggestion> {
    const accepted = new Map<string, AcceptedSuggestion>();
    for (const finding of findings) {
        if (finding.reviewAction !== 'apply' || !finding.suggestedWhen) continue;
        accepted.set(finding.path, {
            suggestedWhen: finding.suggestedWhen.getTime(),
            dateOnly: finding.suggestedDateOnly === true
        });
    }
    return accepted;
}

/**
 * Mark as accepted each finding that suggests the date its scene's author
 * accepted before. A scene given a different suggestion stays undecided, so
 * nothing is written that the author has not seen.
 */
export function restoreAcceptedSuggestions(
    findings: TimelineAuditFinding[],
    accepted: ReadonlyMap<string, AcceptedSuggestion>
): void {
    for (const finding of findings) {
        const before = accepted.get(finding.path);
        if (!before || !finding.suggestedWhen) continue;
        if (finding.suggestedWhen.getTime() !== before.suggestedWhen) continue;
        if ((finding.suggestedDateOnly === true) !== before.dateOnly) continue;
        finding.reviewAction = 'apply';
    }
}
