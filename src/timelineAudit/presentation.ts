/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Timeline Date Audit - Presentation Helpers
 */

import { t } from '../i18n';
import type { TimelineAuditFinding, TimelineAuditStatus } from './types';

export function formatAuditStatusLabel(status: TimelineAuditStatus): string {
    switch (status) {
        case 'aligned': return t('timelineAuditModal.status.aligned');
        case 'undated': return t('timelineAuditModal.status.undated');
        case 'warning': return t('timelineAuditModal.status.warning');
        case 'contradiction': return t('timelineAuditModal.status.contradiction');
    }
}

/** True for a scene the audit asks the author to look at. */
export function needsALook(finding: TimelineAuditFinding): boolean {
    return finding.status === 'warning' || finding.status === 'contradiction';
}

/**
 * The one line under a scene's title: what the audit found, in a sentence.
 * A scene with nothing found has none.
 */
export function getAuditFindingReason(finding: TimelineAuditFinding): string | null {
    return finding.issues[0]?.summary ?? null; // SAFE: a scene with no issue has no reason to show
}
