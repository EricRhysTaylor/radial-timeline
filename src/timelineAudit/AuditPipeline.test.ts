import { makeFile } from '../../tests/helpers/obsidianFixtures';
import { describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../main';
import { getAIClient } from '../ai/runtime/aiClient';
import {
    buildTimelineAuditAiPrompt,
    getTimelineAuditAiRequiredCapabilities,
    parseAuditAiResponse,
    runTimelineAuditFromInputs,
    selectTimelineAuditAiInputs
} from './AuditPipeline';
import type { TimelineAuditSceneInput } from './types';
import { parseWhenField } from '../utils/date';
import { homeZoneOf } from '../utils/sceneClock';
import { readNoteTiming } from '../utils/sceneTiming';

vi.mock('../ai/runtime/aiClient', () => ({ getAIClient: vi.fn() }));

const NO_AI = { runAiInference: false };

function makeInput(params: Partial<TimelineAuditSceneInput> & { path: string; manuscriptOrderIndex: number }): TimelineAuditSceneInput {
    const rawWhen = params.rawWhen ?? null;
    const parsedWhen = rawWhen ? parseWhenField(rawWhen) : null;
    // A book with no Home time zone: every When on the floating clock, as written.
    const timing = readNoteTiming({ When: rawWhen ?? undefined }, [], { text: undefined, zone: homeZoneOf(undefined) });
    return {
        homeWhen: timing.when ?? null,
        clock: timing.clock ?? null,
        file: params.file ?? makeFile(params.path),
        sceneId: params.sceneId ?? params.path,
        title: params.title ?? params.path.split('/').pop()?.replace(/\.md$/i, '') ?? params.path,
        path: params.path,
        manuscriptOrderIndex: params.manuscriptOrderIndex,
        rawWhen,
        parsedWhen,
        whenParseIssue: rawWhen === null ? 'missing_when' : parsedWhen ? null : 'invalid_when',
        summary: params.summary ?? '',
        synopsis: params.synopsis ?? '',
        body: params.body ?? ''
    };
}

async function auditOne(input: TimelineAuditSceneInput) {
    const result = await runTimelineAuditFromInputs([input], NO_AI);
    return result.findings[0];
}

describe('audit without AI: a date that cannot be read', () => {
    it('leaves a scene with no When alone and flags a When it cannot read', async () => {
        const result = await runTimelineAuditFromInputs([
            makeInput({ path: 'Story/1 Missing.md', manuscriptOrderIndex: 0 }),
            makeInput({ path: 'Story/2 Invalid.md', manuscriptOrderIndex: 1, rawWhen: 'not-a-date' })
        ], NO_AI);

        const [undated, invalid] = result.findings;
        expect(undated.status).toBe('undated');
        expect(undated.issues).toEqual([]);
        expect(undated.suggestedWhen).toBeNull();
        expect(invalid.status).toBe('warning');
        expect(invalid.issues.map(issue => issue.type)).toEqual(['invalid_when']);
        expect(invalid.issues[0].summary).toContain('not-a-date');
        expect(result.stats).toMatchObject({ totalScenes: 2, missingWhen: 1, warnings: 1, aligned: 0 });
    });
});

describe('audit without AI: wording is not interpreted', () => {
    it.each([
        ['an evening in a morning scene', '2026-01-01 08:00', 'By evening the house was silent.'],
        ['later that night', '2026-01-01 08:00', 'Later that night, the carriage finally arrives.'],
        ['the next morning', '2026-01-01 09:00', 'The next morning, she returned to the station.'],
        ['a day name', '2026-01-01', 'On Tuesday they set out.'],
        ['a month and day with no year', '2026-01-01', 'It was the fourth of July, and June 3 before that.']
    ])('reports nothing for %s', async (_name, rawWhen, body) => {
        const finding = await auditOne(makeInput({ path: 'Story/1 Scene.md', manuscriptOrderIndex: 0, rawWhen, body }));
        expect(finding.status).toBe('aligned');
        expect(finding.issues).toEqual([]);
        expect(finding.suggestedWhen).toBeNull();
    });
});

describe('audit without AI: a different full date in the text', () => {
    it('flags the scene, quotes the words around the date, and suggests that day', async () => {
        const finding = await auditOne(makeInput({
            path: 'Story/1 Arrival.md',
            manuscriptOrderIndex: 0,
            rawWhen: '2026-01-01',
            body: 'The coach was late. On January 2, 2026 they arrived at the inn, tired and cold.'
        }));

        expect(finding.status).toBe('warning');
        expect(finding.issues.map(issue => issue.type)).toEqual(['date_in_text']);
        expect(finding.evidence).toHaveLength(1);
        expect(finding.evidence[0]).toMatchObject({ source: 'body', detectionSource: 'deterministic' });
        expect(finding.evidence[0].snippet).toContain('On January 2, 2026 they arrived');
        expect(finding.suggestedWhen?.getDate()).toBe(2);
        expect(finding.suggestedDateOnly).toBe(true);
        expect(finding.suggestedProvenance).toBe('keyword');
        // Offered, never pre-accepted.
        expect(finding.reviewAction).toBe('keep');
    });

    it('keeps the scene’s clock time in the suggestion', async () => {
        const finding = await auditOne(makeInput({
            path: 'Story/1 Arrival.md',
            manuscriptOrderIndex: 0,
            rawWhen: '2026-01-01 21:30',
            body: 'It was 2026-01-04 when the letter came.'
        }));

        expect(finding.suggestedDateOnly).toBe(false);
        expect(finding.suggestedWhen?.getDate()).toBe(4);
        expect(finding.suggestedWhen?.getHours()).toBe(21);
        expect(finding.suggestedWhen?.getMinutes()).toBe(30);
    });

    it('reports nothing when the text also names the scene’s own date', async () => {
        const finding = await auditOne(makeInput({
            path: 'Story/1 Letter.md',
            manuscriptOrderIndex: 0,
            rawWhen: '2026-01-01',
            body: 'On January 1, 2026 she reread his letter of March 3, 2019.'
        }));

        expect(finding.issues).toEqual([]);
        expect(finding.suggestedWhen).toBeNull();
    });

    it('reads the summary and the synopsis too, and names where the date was found', async () => {
        const fromSummary = await auditOne(makeInput({
            path: 'Story/1 A.md', manuscriptOrderIndex: 0, rawWhen: '2026-01-01', summary: 'Set on January 5, 2026.'
        }));
        const fromSynopsis = await auditOne(makeInput({
            path: 'Story/1 B.md', manuscriptOrderIndex: 0, rawWhen: '2026-01-01', synopsis: 'Set on January 6, 2026.'
        }));

        expect(fromSummary.evidence[0].source).toBe('summary');
        expect(fromSynopsis.evidence[0].source).toBe('synopsis');
    });

    it('does not check an undated scene against the dates in its text', async () => {
        const finding = await auditOne(makeInput({
            path: 'Story/1 Undated.md', manuscriptOrderIndex: 0, body: 'On January 2, 2026 they arrived.'
        }));
        expect(finding.status).toBe('undated');
        expect(finding.issues).toEqual([]);
    });

    it('reads a BCE date in the text as BCE, so it matches its own When', async () => {
        const finding = await auditOne(makeInput({
            path: 'Odyssey/1 Troy.md', manuscriptOrderIndex: 0, rawWhen: '1184-06-14 BCE', body: 'On June 14, 1184 BCE the city fell.'
        }));
        expect(finding.issues).toEqual([]);
    });

    it('suggests a BCE correction in BCE', async () => {
        const finding = await auditOne(makeInput({
            path: 'Odyssey/1 Troy.md', manuscriptOrderIndex: 0, rawWhen: '1184-06-14 BCE', body: 'On June 15, 1184 BCE the city fell.'
        }));
        expect(finding.suggestedWhen?.getFullYear()).toBe(-1183);
        expect(finding.suggestedWhen?.getDate()).toBe(15);
        expect(finding.suggestedDateOnly).toBe(true);
    });
});

describe('audit without AI: a scene dated before the one ahead of it in the book', () => {
    const order = async (whens: Array<string | null>) => {
        const result = await runTimelineAuditFromInputs(
            whens.map((rawWhen, index) => makeInput({ path: `Story/${index + 1} Scene.md`, manuscriptOrderIndex: index, rawWhen })),
            NO_AI
        );
        return result.findings.map(finding => finding.issues.map(issue => issue.type));
    };

    it('flags the later scene, and names the earlier one', async () => {
        const result = await runTimelineAuditFromInputs([
            makeInput({ path: 'Story/1 Ball.md', manuscriptOrderIndex: 0, rawWhen: '1811-11-26' }),
            makeInput({ path: 'Story/2 Letter.md', manuscriptOrderIndex: 1, rawWhen: '1811-11-20' })
        ], NO_AI);

        expect(result.findings[0].issues).toEqual([]);
        expect(result.findings[1].issues.map(issue => issue.type)).toEqual(['out_of_order']);
        expect(result.findings[1].issues[0].summary).toContain('1 Ball');
        expect(result.findings[1].issues[0].summary).toContain('1811-11-26');
        // A scene out of order has no date the audit could know to suggest.
        expect(result.findings[1].suggestedWhen).toBeNull();
    });

    it('steps over undated scenes', async () => {
        expect(await order(['2026-01-05', null, '2026-01-03'])).toEqual([[], [], ['out_of_order']]);
    });

    it('accepts two scenes on the same day when either has no clock time', async () => {
        // A date with no time is a day: 08:00 on that day is not before it.
        expect(await order(['2026-01-05', '2026-01-05 08:00'])).toEqual([[], []]);
        expect(await order(['2026-01-05 20:00', '2026-01-05'])).toEqual([[], []]);
    });

    it('compares clock times when both scenes have one', async () => {
        expect(await order(['2026-01-05 20:00', '2026-01-05 08:00'])).toEqual([[], ['out_of_order']]);
        expect(await order(['2026-01-05 08:00', '2026-01-05 08:00'])).toEqual([[], []]);
    });

    it('expects a flashback to jump back, and the scene after it to jump forward', async () => {
        expect(await order(['2026-01-01', '2026-01-02', '1990-06-01', '2026-01-03', '2026-01-04']))
            .toEqual([[], [], [], [], []]);
    });

    it('sorts by book order whatever order the scenes arrive in', async () => {
        const result = await runTimelineAuditFromInputs([
            makeInput({ path: 'Story/2 Later.md', manuscriptOrderIndex: 1, rawWhen: '2026-01-01' }),
            makeInput({ path: 'Story/1 Earlier.md', manuscriptOrderIndex: 0, rawWhen: '2026-01-09' })
        ], NO_AI);
        expect(result.findings.map(finding => finding.path)).toEqual(['Story/1 Earlier.md', 'Story/2 Later.md']);
        expect(result.findings[1].issues.map(issue => issue.type)).toEqual(['out_of_order']);
    });
});

describe('audit AI scan', () => {
    it('explains in the prompt that undated placement does not justify a date or clock time', () => {
        const input = makeInput({ path: 'Story/1 Undated.md', manuscriptOrderIndex: 0 });
        const prompt = buildTimelineAuditAiPrompt(input, null, null, [input]);
        expect(prompt).toContain('An unset When is valid');
        expect(prompt).toContain('Do not report a missing date alone as an issue');
        expect(prompt).toContain('do not invent a clock time for day-only evidence');
    });

    it('sends a day-only When as a day', () => {
        const input = makeInput({ path: 'Story/1 Day.md', manuscriptOrderIndex: 0, rawWhen: '2026-01-01' });
        const prompt = buildTimelineAuditAiPrompt(input, input, null, [input]);
        expect(prompt).toContain('provisional When: 2026-01-01');
        expect(prompt).not.toContain('2026-01-01 12:00');
    });

    it('asks the AI to keep BCE only in a book that has BCE dates', () => {
        const bce = makeInput({ path: 'Odyssey/1 Troy.md', manuscriptOrderIndex: 0, rawWhen: '1184-06-14 BCE' });
        expect(buildTimelineAuditAiPrompt(bce, null, null, [bce])).toContain('write BCE after any such date');
        const ce = makeInput({ path: 'Story/1 Day.md', manuscriptOrderIndex: 0, rawWhen: '2026-01-01' });
        expect(buildTimelineAuditAiPrompt(ce, null, null, [ce])).not.toContain('BCE');
    });

    it('gives the AI the scene’s text, its neighbors and the whole book’s order', () => {
        const previous = makeInput({ path: 'Story/1 Before.md', manuscriptOrderIndex: 0, rawWhen: '2085-04-01 08:00', synopsis: 'They leave for the tournament.' });
        const current = makeInput({ path: 'Story/2 Memory.md', manuscriptOrderIndex: 1, rawWhen: '2085-04-01 13:00', body: 'When he was six, the tower filled the whole sky.' });
        const next = makeInput({ path: 'Story/3 After.md', manuscriptOrderIndex: 2, rawWhen: '2085-04-01 19:00', summary: 'The tournament resumes.' });

        const prompt = buildTimelineAuditAiPrompt(current, previous, next, [previous, current, next]);
        expect(prompt).toContain('rough scaffold');
        expect(prompt).toContain('1. 1 Before | provisional When: 2085-04-01 08:00');
        expect(prompt).toContain('They leave for the tournament.');
        expect(prompt).toContain('The tournament resumes.');
        expect(prompt).toContain('When he was six');
        expect(prompt).toContain('2 of 3');
    });

    it('parses an AI response conservatively', () => {
        expect(parseAuditAiResponse('not json')).toBeNull();
        expect(parseAuditAiResponse('{"rationale":"Mixed signals","evidenceQuotes":["later that night"],"evidenceTier":"ambiguous"}')?.evidenceTier).toBe('ambiguous');
        expect(parseAuditAiResponse('{"rationale":"Maybe","evidenceQuotes":[],"issueType":"invented_issue","evidenceTier":"certain","timelineRole":"memory-ish","confidence":"certain"}')).toMatchObject({
            issueType: undefined,
            evidenceTier: 'ambiguous',
            timelineRole: 'unclear',
            confidence: 'low'
        });
        // The checks made without AI are not the AI's to report.
        expect(parseAuditAiResponse('{"rationale":"x","issueType":"out_of_order"}')?.issueType).toBeUndefined();
    });

    it('reads the whole book or exactly the flagged scenes, in book order', () => {
        const inputs = [
            makeInput({ path: 'Story/3.md', manuscriptOrderIndex: 2 }),
            makeInput({ path: 'Story/1.md', manuscriptOrderIndex: 0 }),
            makeInput({ path: 'Story/2.md', manuscriptOrderIndex: 1 })
        ];

        expect(selectTimelineAuditAiInputs(inputs, { mode: 'manuscript' }).map(input => input.path))
            .toEqual(['Story/1.md', 'Story/2.md', 'Story/3.md']);
        expect(selectTimelineAuditAiInputs(inputs, { mode: 'flagged', paths: ['Story/3.md', 'Story/2.md'] }).map(input => input.path))
            .toEqual(['Story/2.md', 'Story/3.md']);
        expect(selectTimelineAuditAiInputs(inputs, { mode: 'flagged' })).toEqual([]);
    });

    it('uses the Local LLM strict-JSON baseline while retaining stronger cloud-model routing', () => {
        expect(getTimelineAuditAiRequiredCapabilities('ollama')).toEqual(['jsonStrict']);
        expect(getTimelineAuditAiRequiredCapabilities('openai')).toEqual(['jsonStrict', 'reasoningStrong']);
    });

    const aiPlugin = { settings: { aiSettings: { provider: 'ollama' } } } as unknown as RadialTimelinePlugin;
    const mockAi = (response: Record<string, unknown>) => {
        const run = vi.fn(async () => ({ aiStatus: 'success', content: JSON.stringify(response) }));
        vi.mocked(getAIClient).mockReturnValue({ run } as unknown as ReturnType<typeof getAIClient>);
        return run;
    };

    it.each([
        [{ aiStatus: 'auth' }, 'auth', 1],
        [{ aiStatus: 'rejected', aiReason: 'spend_cap' }, 'spend_cap', 1],
        [{ aiStatus: 'rejected', aiReason: 'quota_exceeded' }, 'quota_exceeded', 1],
        [new Error('invalid api key'), 'auth', 1],
        [{ aiStatus: 'timeout' }, 'repeated_failures', 3],
        [{ aiStatus: 'success', content: 'bad json' }, 'repeated_failures', 3]
    ] as const)('stops a whole-book date scan on %j', async (failure, stopReason, calls) => {
        const run = vi.fn(async () => {
            if (failure instanceof Error) throw failure;
            return failure;
        });
        vi.mocked(getAIClient).mockReturnValue({ run } as unknown as ReturnType<typeof getAIClient>);
        const inputs = Array.from({ length: 5 }, (_, i) => makeInput({ path: 'Story/' + i + '.md', manuscriptOrderIndex: i }));
        const result = await runTimelineAuditFromInputs(inputs, { runAiInference: true }, aiPlugin, { activityJobId: 17 });
        expect(run).toHaveBeenCalledTimes(calls);
        expect(run).toHaveBeenCalledWith(expect.objectContaining({ activityJobId: 17, shouldAbort: expect.any(Function) }));
        expect(result.aiRunSummary).toMatchObject({ stopReason, requested: 5, checked: 0, failed: calls });
    });

    it('replaces the date found in the text with the AI’s differing suggestion', async () => {
        mockAi({
            rationale: 'The scene is explicitly a childhood flashback.',
            evidenceQuotes: ['When he was six'],
            issueType: 'relative_order_conflict',
            evidenceTier: 'direct',
            writtenTimelinePosition: 'Eight years before the mainline',
            timelineRole: 'flashback',
            suggestedWhen: '2077-10-14 13:13',
            confidence: 'high'
        });

        const result = await runTimelineAuditFromInputs([
            makeInput({
                path: 'Story/7 FB Red Rover.md',
                manuscriptOrderIndex: 0,
                rawWhen: '2085-04-01 08:00',
                body: 'On April 3, 2085 he remembered. When he was six, the tower filled the sky.'
            })
        ], { runAiInference: true, aiScope: { mode: 'manuscript' } }, aiPlugin);

        const finding = result.findings[0];
        expect(finding).toMatchObject({
            aiChecked: true,
            aiSuggested: true,
            aiTimelineRole: 'flashback',
            aiTimelinePosition: 'Eight years before the mainline',
            suggestedProvenance: 'ai',
            status: 'contradiction',
            reviewAction: 'keep'
        });
        expect(finding.suggestedWhen?.getFullYear()).toBe(2077);
        expect(finding.suggestedDateOnly).toBe(false);
        expect(finding.issues.map(issue => issue.type)).toEqual(['date_in_text', 'relative_order_conflict']);
        expect(finding.evidence.map(evidence => evidence.source)).toEqual(['body', 'ai']);
        expect(result.aiRunSummary).toEqual({ scopeMode: 'manuscript', requested: 1, checked: 1, suggestions: 1, failed: 0 });
    });

    it('makes no suggestion when the AI repeats the scene’s own date', async () => {
        mockAi({
            rationale: 'The provisional timestamp fits the scene.',
            evidenceQuotes: [],
            issueType: '',
            evidenceTier: 'ambiguous',
            writtenTimelinePosition: '',
            timelineRole: 'mainline',
            suggestedWhen: '2085-04-01 08:00',
            confidence: 'med'
        });

        const result = await runTimelineAuditFromInputs([
            makeInput({ path: 'Story/1 Mainline.md', manuscriptOrderIndex: 0, rawWhen: '2085-04-01 08:00', body: 'They cross the field.' })
        ], { runAiInference: true, aiScope: { mode: 'manuscript' } }, aiPlugin);

        expect(result.findings[0].suggestedWhen).toBeNull();
        expect(result.findings[0].status).toBe('aligned');
        expect(result.findings[0].aiChecked).toBe(true);
        expect(result.aiRunSummary?.suggestions).toBe(0);
    });

    it('reads only the flagged scenes when asked to', async () => {
        const run = mockAi({
            rationale: 'Fits.', evidenceQuotes: [], issueType: '', evidenceTier: 'ambiguous',
            writtenTimelinePosition: '', timelineRole: 'mainline', suggestedWhen: '', confidence: 'low'
        });

        const result = await runTimelineAuditFromInputs([
            makeInput({ path: 'Story/1 A.md', manuscriptOrderIndex: 0, rawWhen: '2026-01-05' }),
            makeInput({ path: 'Story/2 B.md', manuscriptOrderIndex: 1, rawWhen: '2026-01-01' })
        ], { runAiInference: true, aiScope: { mode: 'flagged', paths: ['Story/2 B.md'] } }, aiPlugin);

        expect(run).toHaveBeenCalledTimes(1);
        expect(result.findings.map(finding => finding.aiChecked)).toEqual([false, true]);
        expect(result.aiRunSummary).toMatchObject({ scopeMode: 'flagged', requested: 1, checked: 1 });
    });

    it('counts a scene the AI could not answer for as not read, and stops when told to', async () => {
        const run = vi.fn(async () => ({ aiStatus: 'success', content: 'not json' }));
        vi.mocked(getAIClient).mockReturnValue({ run } as unknown as ReturnType<typeof getAIClient>);
        const inputs = [
            makeInput({ path: 'Story/1 A.md', manuscriptOrderIndex: 0, rawWhen: '2026-01-01' }),
            makeInput({ path: 'Story/2 B.md', manuscriptOrderIndex: 1, rawWhen: '2026-01-02' })
        ];

        const failed = await runTimelineAuditFromInputs(inputs, { runAiInference: true }, aiPlugin);
        expect(failed.aiRunSummary).toMatchObject({ requested: 2, checked: 0, failed: 2 });

        const controller = new AbortController();
        const stopped = await runTimelineAuditFromInputs(inputs, { runAiInference: true }, aiPlugin, {
            abortSignal: controller.signal,
            onAiProgress: () => controller.abort()
        });
        // Stop in the progress callback precedes dispatch. Only the two calls from the first scan ran.
        expect(run).toHaveBeenCalledTimes(2);
        expect(stopped.aiRunSummary).toMatchObject({ requested: 2, checked: 0, failed: 0 });
    });
});
