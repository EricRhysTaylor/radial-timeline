import { makeFile } from '../../tests/helpers/obsidianFixtures';
import { describe, expect, it } from 'vitest';
import type { App, TFile } from 'obsidian';
import { buildAuditApplyPlan } from './apply';
import { writeFrontmatterUpdates } from '../timelineRepair/frontmatterWriter';
import { createInMemoryApp } from '../../tests/helpers/inMemoryObsidian';
import { captureAcceptedSuggestions, restoreAcceptedSuggestions } from './reviewDecisions';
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
        whenParseIssue: null,
        aiTimelinePosition: null,
        status: 'warning',
        issues: [],
        evidence: [],
        rationale: '',
        suggestedWhen: action === 'apply' ? new Date('2026-01-02T19:00:00') : null,
        suggestedConfidence: action === 'apply' ? 'med' : null,
        suggestedProvenance: action === 'apply' ? 'keyword' : null,
        reviewAction: action,
        aiSuggested: false,
        ...options
    };
}

function applyAuditFindings(app: App, findings: TimelineAuditFinding[]) {
    const { whenUpdates } = buildAuditApplyPlan(findings);
    return writeFrontmatterUpdates(app, whenUpdates, { logTool: 'audit' });
}

describe('timeline audit apply adapter', () => {
    it('never writes an Earth date over a When written on another world’s calendar', () => {
        const mars = makeFinding('Mars.md', 'apply', { currentWhenRaw: 'Sol Year 30, Aries 26, 16:00', suggestedWhen: new Date('2026-01-02T19:00:00'), worldCalendar: true });
        expect(buildAuditApplyPlan([mars]).whenUpdates).toEqual([]);
    });

    it('keeps the same approved dates when findings change while Apply is pending', async () => {
        const path1 = 'First.md';
        const path2 = 'Second.md';
        const note = '---\nWhen: 2026-01-01 08:00\n---\nA scene.';
        const app = createInMemoryApp({ [path1]: note, [path2]: note });
        const suggestion = new Date('2026-01-02T19:00:00');
        const first = makeFinding(path1, 'apply', { suggestedWhen: suggestion });
        const second = makeFinding(path2, 'keep', { suggestedWhen: suggestion, suggestedProvenance: 'keyword' });
        const { whenUpdates } = buildAuditApplyPlan([first, second]);

        // New approval and an edited suggestion cannot change the plan already being saved.
        first.reviewAction = 'keep';
        second.reviewAction = 'apply';
        suggestion.setDate(12);
        const result = await writeFrontmatterUpdates(app as never, whenUpdates, { logTool: 'audit' });

        expect(result.success).toBe(1);
        expect(await app.vault.read(first.file)).toContain('When: 2026-01-02 19:00');
        expect(await app.vault.read(second.file)).toBe(note);
    });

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
            ['Story/3 Offered.md', { When: '2026-01-01 08:00' }]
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
            // A suggestion the author has not accepted is never written.
            makeFinding('Story/3 Offered.md', 'keep', { suggestedWhen: new Date('2026-01-02T19:00:00'), suggestedProvenance: 'keyword' })
        ]);

        // Accepted suggestion writes the new When and nothing else.
        expect(docs.get('Story/1 Apply.md')?.When).toBe('2026-01-02 19:00');
        expect(docs.get('Story/1 Apply.md')?.WhenSource).toBeUndefined();
        expect(docs.get('Story/1 Apply.md')?.NeedsReview).toBe(true); // legacy field left alone

        // The other notes are never opened.
        expect(touched).toEqual(['Story/1 Apply.md']);
        expect(docs.get('Story/3 Offered.md')?.When).toBe('2026-01-01 08:00');
    });

    it('writes an individually accepted AI date suggestion', async () => {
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
            aiSuggested: true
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

describe('accepted dates across an AI scan', () => {
    it('keeps a date accepted only when the scan suggests that same date', () => {
        const sameDate = new Date('2026-01-02T19:00:00');
        const before = [
            makeFinding('Story/1 Same.md', 'apply'),
            makeFinding('Story/2 Replaced.md', 'apply'),
            makeFinding('Story/3 Day.md', 'apply', { suggestedDateOnly: true }),
            makeFinding('Story/4 Withdrawn.md', 'apply'),
            makeFinding('Story/5 Never.md', 'keep', { suggestedWhen: sameDate, suggestedProvenance: 'keyword' })
        ];
        const accepted = captureAcceptedSuggestions(before);
        expect([...accepted.keys()]).toEqual(['Story/1 Same.md', 'Story/2 Replaced.md', 'Story/3 Day.md', 'Story/4 Withdrawn.md']);

        // The scan returns fresh findings, none accepted.
        const after = [
            makeFinding('Story/1 Same.md', 'keep', { suggestedWhen: sameDate, suggestedProvenance: 'keyword' }),
            makeFinding('Story/2 Replaced.md', 'keep', { suggestedWhen: new Date('2031-06-01T09:00:00'), suggestedProvenance: 'ai', aiSuggested: true }),
            // The same moment, but now with a clock time: not the date the author accepted.
            makeFinding('Story/3 Day.md', 'keep', { suggestedWhen: sameDate, suggestedProvenance: 'ai', suggestedDateOnly: false }),
            makeFinding('Story/4 Withdrawn.md', 'keep'),
            makeFinding('Story/5 Never.md', 'keep', { suggestedWhen: sameDate, suggestedProvenance: 'keyword' })
        ];
        restoreAcceptedSuggestions(after, accepted);

        expect(after.map(finding => finding.reviewAction)).toEqual(['apply', 'keep', 'keep', 'keep', 'keep']);
        // Apply writes nothing the author has not seen.
        expect(buildAuditApplyPlan(after).whenUpdates.map(update => update.file.path)).toEqual(['Story/1 Same.md']);
    });
});
