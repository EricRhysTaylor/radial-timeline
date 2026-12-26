/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Timeline Auditor - Apply Adapter
 */

import type { FrontmatterUpdate } from '../timelineRepair/types';
import type { TimelineAuditFinding } from './types';

export interface TimelineAuditApplyPlan {
    whenUpdates: FrontmatterUpdate[];
}

/**
 * Only accepted When replacements touch files. Keep/mark-review decisions
 * are session state — the author's YAML carries no plugin bookkeeping.
 */
export function buildAuditApplyPlan(findings: TimelineAuditFinding[]): TimelineAuditApplyPlan {
    const whenUpdates: FrontmatterUpdate[] = [];

    for (const finding of findings) {
        if (finding.reviewAction === 'apply' && finding.suggestedWhen && finding.suggestedProvenance && !finding.worldCalendar) {
            whenUpdates.push({
                file: finding.file,
                when: new Date(finding.suggestedWhen),
                dateOnly: finding.suggestedDateOnly,
                whenSource: finding.suggestedProvenance,
                // The author accepted replacing the When the finding showed them.
                expectedWhenRaw: finding.currentWhenRaw
            });
        }
    }

    return { whenUpdates };
}
