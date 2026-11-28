import { makeFile } from '../../tests/helpers/obsidianFixtures';
import { describe, expect, it } from 'vitest';
import {
    formatAuditStatusLabel,
    getAuditFindingReason,
    needsALook
} from './presentation';
import type { TimelineAuditFinding, TimelineAuditIssue, TimelineAuditStatus } from './types';

function makeIssue(type: TimelineAuditIssue['type'], summary: string): TimelineAuditIssue {
    return { type, severity: 'warning', tier: 'direct', detectionSource: 'deterministic', summary };
}

function makeFinding(status: TimelineAuditStatus, issues: TimelineAuditIssue[] = []): TimelineAuditFinding {
    const path = 'Story/1 Scene.md';
    return {
        file: makeFile(path),
        sceneId: path,
        title: '1 Scene',
        path,
        manuscriptOrderIndex: 0,
        currentWhenRaw: null,
        currentWhen: null,
        whenParseIssue: null,
        aiTimelinePosition: null,
        status,
        issues,
        evidence: [],
        rationale: '',
        suggestedWhen: null,
        suggestedConfidence: null,
        suggestedProvenance: null,
        reviewAction: 'keep',
        aiSuggested: false
    };
}

describe('timeline audit presentation helpers', () => {
    it('names each status', () => {
        expect(formatAuditStatusLabel('aligned')).toBe('No problem');
        expect(formatAuditStatusLabel('undated')).toBe('No date');
        expect(formatAuditStatusLabel('warning')).toBe('Warning');
        expect(formatAuditStatusLabel('contradiction')).toBe('Contradiction');
    });

    it('asks the author to look at warnings and contradictions only', () => {
        expect(needsALook(makeFinding('warning'))).toBe(true);
        expect(needsALook(makeFinding('contradiction'))).toBe(true);
        expect(needsALook(makeFinding('aligned'))).toBe(false);
        // A scene does not need a date.
        expect(needsALook(makeFinding('undated'))).toBe(false);
    });

    it('gives the first thing found as the row’s one line, and none for a scene with nothing found', () => {
        const finding = makeFinding('warning', [
            makeIssue('out_of_order', 'Dated before the scene ahead of it.'),
            makeIssue('date_in_text', 'The text names another date.')
        ]);
        expect(getAuditFindingReason(finding)).toBe('Dated before the scene ahead of it.');
        expect(getAuditFindingReason(makeFinding('aligned'))).toBeNull();
    });
});
