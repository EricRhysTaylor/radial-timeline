import { makeFile } from '../../tests/helpers/obsidianFixtures';
import { describe, expect, it } from 'vitest';
import type { App, TFile } from 'obsidian';
import { applyAuditFindings, buildAuditApplyPlan } from './apply';
import { captureReviewDecisions, restoreReviewDecisions } from './reviewDecisions';
import type { TimelineAuditFinding } from './types';

function makeFinding(path: string, action: TimelineAuditFinding['reviewAction'], options: Partial<TimelineAuditFinding> = {}): TimelineAuditFinding {
    return {
        file: makeFile(path),
        sceneId: path,
        title: path,
        path,
        manuscriptOrderIndex: 0,
        currentWhenRaw: '2026-01-01 08:00',
        currentWhen: new Date('2026-01-01T08:00:00'),
        whenValid: true,
        whenParseIssue: null,
        expectedChronologyPosition: 1,
        inferredWrittenTimelinePosition: null,
        status: 'warning',
        issues: [],
        evidence: [],
        rationale: '',
        suggestedWhen: action === 'apply' ? new Date('2026-01-02T19:00:00') : null,
        suggestedConfidence: action === 'apply' ? 'high' : null,
        suggestedProvenance: action === 'apply' ? 'keyword' : null,
        allowedActions: ['apply', 'keep', 'mark_review'],
        reviewAction: action,
        unresolved: action !== 'apply',
        aiSuggested: false,
        safeApplyEligible: action === 'apply',
        ...options
    };
}

describe('timeline audit apply adapter', () => {
    it('writes accepted day-only evidence without adding a clock time and leaves an undated keep untouched', async () => {
        const docs: Record<string, Record<string, unknown>> = { 'day.md': { When: '2026-01-01' }, 'blank.md': { When: '' } };
        const touched: string[] = [];
        const app = {
            fileManager: { processFrontMatter: async (file: TFile, update: (fm: Record<string, unknown>) => void) => { touched.push(file.path); update(docs[file.path]); } },
            vault: { getAbstractFileByPath: () => null, createFolder: async () => undefined, create: async () => { throw new Error('log write not under test'); } }
        } as unknown as App;
        await applyAuditFindings(app, [
            makeFinding('day.md', 'apply', { currentWhenRaw: '2026-01-01', suggestedWhen: new Date(2026, 0, 2, 12), suggestedDateOnly: true }),
            makeFinding('blank.md', 'keep', { currentWhen: null, currentWhenRaw: null, status: 'undated', suggestedWhen: null })
        ]);
        expect(docs['day.md'].When).toBe('2026-01-02');
        expect(docs['blank.md'].When).toBe('');
        expect(touched).toEqual(['day.md']);
    });
    it('writes only accepted When changes and never touches plugin bookkeeping in YAML', async () => {
        const docs = new Map<string, Record<string, unknown>>([
            // Legacy field from an earlier plugin version — apply must not manage it.
            ['Story/1 Apply.md', { When: '2026-01-01 08:00', NeedsReview: true }],
            ['Story/2 Keep.md', { When: '2026-01-01 08:00' }],
            ['Story/3 Review.md', { When: '2026-01-01 08:00' }]
        ]);
        const touched: string[] = [];

        const app = {
            fileManager: {
                processFrontMatter: async (file: TFile, updater: (fm: Record<string, unknown>) => void) => {
                    const current = docs.get(file.path);
                    if (!current) throw new Error(`Missing doc: ${file.path}`);
                    touched.push(file.path);
                    updater(current);
                }
            },
            vault: {
                // No change log in this stub vault.
                getAbstractFileByPath: () => null,
                createFolder: async () => undefined,
                create: async () => { throw new Error('log write not under test'); }
            }
        } as unknown as App;

        await applyAuditFindings(app, [
            makeFinding('Story/1 Apply.md', 'apply'),
            makeFinding('Story/2 Keep.md', 'keep'),
            makeFinding('Story/3 Review.md', 'mark_review')
        ]);

        // Accepted suggestion writes the new When and nothing else.
        expect(docs.get('Story/1 Apply.md')?.When).toBe('2026-01-02 19:00');
        expect(docs.get('Story/1 Apply.md')?.WhenSource).toBeUndefined();
        expect(docs.get('Story/1 Apply.md')?.NeedsReview).toBe(true); // legacy field left alone

        // Keep / mark-review are session decisions — those files are never opened.
        expect(touched).toEqual(['Story/1 Apply.md']);
        expect(docs.get('Story/2 Keep.md')?.NeedsReview).toBeUndefined();
        expect(docs.get('Story/3 Review.md')?.NeedsReview).toBeUndefined();
    });

    it('writes an individually accepted AI date suggestion without treating it as bulk-safe', async () => {
        const docs = new Map<string, Record<string, unknown>>([
            ['Story/7 Flashback.md', { When: '2085-04-01 08:00' }]
        ]);
        const app = {
            fileManager: {
                processFrontMatter: async (file: TFile, updater: (fm: Record<string, unknown>) => void) => {
                    const current = docs.get(file.path);
                    if (!current) throw new Error(`Missing doc: ${file.path}`);
                    updater(current);
                }
            },
            vault: {
                getAbstractFileByPath: () => null,
                createFolder: async () => undefined,
                create: async () => { throw new Error('log write not under test'); }
            }
        } as unknown as App;

        await applyAuditFindings(app, [makeFinding('Story/7 Flashback.md', 'apply', {
            currentWhenRaw: '2085-04-01 08:00',
            suggestedWhen: new Date('2077-10-14T13:13:00'),
            suggestedConfidence: 'med',
            suggestedProvenance: 'ai',
            aiSuggested: true,
            safeApplyEligible: false
        })]);

        expect(docs.get('Story/7 Flashback.md')?.When).toBe('2077-10-14 13:13');
    });

    it('leaves a note alone when its When changed after the audit read it', async () => {
        // The audit showed the author 2026-01-01 08:00. Before Apply, the
        // author retyped the date in the note.
        const docs = new Map<string, Record<string, unknown>>([
            ['Story/1 Edited.md', { When: '2026-03-15 21:00' }],
            ['Story/2 Same.md', { When: '2026-01-01 08:00' }]
        ]);
        const app = {
            fileManager: {
                processFrontMatter: async (file: TFile, updater: (fm: Record<string, unknown>) => void) => {
                    const current = docs.get(file.path);
                    if (!current) throw new Error(`Missing doc: ${file.path}`);
                    updater(current);
                }
            },
            vault: {
                getAbstractFileByPath: () => null,
                createFolder: async () => undefined,
                create: async () => { throw new Error('log write not under test'); }
            }
        } as unknown as App;

        const result = await applyAuditFindings(app, [
            makeFinding('Story/1 Edited.md', 'apply'),
            makeFinding('Story/2 Same.md', 'apply')
        ]);

        expect(docs.get('Story/1 Edited.md')?.When).toBe('2026-03-15 21:00');
        expect(docs.get('Story/2 Same.md')?.When).toBe('2026-01-02 19:00');
        expect(result.success).toBe(1);
        expect(result.failed).toBe(0);
        expect(result.conflicts.map(file => file.path)).toEqual(['Story/1 Edited.md']);
    });
});

describe('review decisions across an AI scan', () => {
    it('carries Keep and Mark over, and an Apply only for the same proposed date', () => {
        const before = [
            makeFinding('Story/1 Same.md', 'apply'),
            makeFinding('Story/2 Replaced.md', 'apply'),
            makeFinding('Story/3 Marked.md', 'mark_review', { status: 'aligned' }),
            makeFinding('Story/4 Withdrawn.md', 'apply')
        ];
        const decisions = captureReviewDecisions(before);

        // The scan returns fresh findings, all undecided ("keep").
        const after = [
            makeFinding('Story/1 Same.md', 'keep', { suggestedWhen: new Date('2026-01-02T19:00:00'), suggestedProvenance: 'keyword' }),
            makeFinding('Story/2 Replaced.md', 'keep', { suggestedWhen: new Date('2031-06-01T09:00:00'), suggestedProvenance: 'ai', aiSuggested: true }),
            makeFinding('Story/3 Marked.md', 'keep', { status: 'aligned', unresolved: false }),
            makeFinding('Story/4 Withdrawn.md', 'keep')
        ];
        restoreReviewDecisions(after, decisions);

        expect(after.map(finding => finding.reviewAction)).toEqual(['apply', 'keep', 'mark_review', 'keep']);
        expect(after[0].unresolved).toBe(false);
        expect(after[2].unresolved).toBe(true);
        // The replaced date is offered, not accepted: Apply writes nothing for it.
        expect(buildAuditApplyPlan(after).whenUpdates.map(update => update.file.path)).toEqual(['Story/1 Same.md']);
    });
});
