/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * Timeline Auditor - Review decisions across an AI scan
 *
 * An AI scan replaces the audit result on screen. The author's decisions
 * (Apply, Keep, Mark for AI scan) are carried over to the new result by scene.
 * An Apply is consent to one proposed date, so it carries over only when the
 * new result proposes that same date.
 */

import type { TimelineAuditFinding } from './types';

export interface ReviewDecision {
    action: TimelineAuditFinding['reviewAction'];
    /** The suggestion the decision was made about, as a timestamp; null when there was none. */
    suggestedWhen: number | null;
    dateOnly: boolean;
}

/** Each scene's decision and the suggestion it was made about, keyed by scene path. */
export function captureReviewDecisions(findings: readonly TimelineAuditFinding[]): Map<string, ReviewDecision> {
    const decisions = new Map<string, ReviewDecision>();
    for (const finding of findings) {
        decisions.set(finding.path, {
            action: finding.reviewAction,
            suggestedWhen: finding.suggestedWhen ? finding.suggestedWhen.getTime() : null,
            dateOnly: finding.suggestedDateOnly === true
        });
    }
    return decisions;
}

/**
 * Put earlier decisions onto a new result's findings. A scene whose Apply was
 * for a date the new result no longer proposes keeps the new finding's own
 * undecided state, so nothing is written that the author has not seen.
 */
export function restoreReviewDecisions(
    findings: TimelineAuditFinding[],
    decisions: ReadonlyMap<string, ReviewDecision>
): void {
    for (const finding of findings) {
        const before = decisions.get(finding.path);
        if (!before) continue;

        if (before.action === 'apply') {
            const sameSuggestion = finding.suggestedWhen !== null
                && finding.suggestedWhen.getTime() === before.suggestedWhen
                && (finding.suggestedDateOnly === true) === before.dateOnly;
            if (!sameSuggestion) continue;
        }

        finding.reviewAction = before.action;
        const flagged = finding.status === 'warning' || finding.status === 'contradiction';
        finding.unresolved = before.action === 'apply' ? false : flagged || before.action === 'mark_review';
    }
}
