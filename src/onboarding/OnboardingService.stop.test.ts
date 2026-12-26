/*
 * Every Onboarding AI stage honours Stop, and a stage that can only keep
 * failing stops itself instead of sending the rest of the book.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type RadialTimelinePlugin from '../main';
import type { AIRunRequest, AIRunResult } from '../ai/types';

const { run, notices } = vi.hoisted(() => ({
    run: vi.fn<(request: AIRunRequest) => Promise<AIRunResult>>(),
    notices: [] as string[]
}));
vi.mock('../ai/runtime/aiClient', () => ({ getAIClient: () => ({ run }) }));
vi.mock('../ai/runtime/batchGuard', async importOriginal => {
    const original = await importOriginal<typeof import('../ai/runtime/batchGuard')>();
    return {
        ...original,
        announceBatchStop: (reason: Parameters<typeof original.describeBatchStop>[0]) => {
            const message = original.describeBatchStop(reason);
            notices.push(message);
            return message;
        }
    };
});

import { OnboardingService } from './OnboardingService';
import type { ManuscriptModel } from './adapters/manuscriptModel';
import type { ScenePlan } from './sceneSplitting';
import { describeBatchStop } from '../ai/runtime/batchGuard';

const service = () => new OnboardingService({
    settings: { enableAiSceneAnalysis: true, actCount: 3, synopsisTargetWords: 200 }
} as unknown as RadialTimelinePlugin); // SAFE: these stages read only these settings

const scene = (n: number) => ({
    title: `Scene ${n}`, rawText: `The tide turned at dusk in scene ${n}.`, knownMetadata: {},
    knownSynopsis: null, sourceRef: `scene-${n}.md`
});
const model = (count: number): ManuscriptModel => ({
    sourceKind: 'markdown-folder', customFields: [],
    chapters: [{ title: null, scenes: Array.from({ length: count }, (_, i) => scene(i + 1)) }]
} as unknown as ManuscriptModel); // SAFE: fixture carries only the fields the stages read
const plan = (n: number): ScenePlan => ({
    sourceRef: `chapter-${n}.md`, baseTitle: `Chapter ${n}`, labels: [], breaks: [],
    knownMetadata: {}, knownSynopsis: null,
    paragraphs: Array.from({ length: 12 }, (_, i) => `Paragraph ${i + 1} of chapter ${n}. `.repeat(40))
});
const failed = (aiStatus: string, aiReason?: string) =>
    ({ aiStatus, aiReason, content: null, error: 'Provider said no.' } as unknown as AIRunResult); // SAFE: only the fields the stages read

describe('Onboarding AI stages and Stop', () => {
    beforeEach(() => { run.mockReset(); notices.length = 0; });

    it.each(['auth', 'spend_cap', 'quota_exceeded'] as const)('stops at a survey failure of %s', async reason => {
        run.mockResolvedValue(reason === 'auth' ? failed('auth') : failed('rejected', reason));
        const onBatchStop = vi.fn();
        expect(await service().survey(model(5), { onBatchStop })).toBeNull();
        expect(onBatchStop).toHaveBeenCalledWith({ reason, message: describeBatchStop(reason) });
        expect(notices).toEqual([describeBatchStop(reason)]);
    });

    it('keeps a missing survey optional on a transient error', async () => {
        run.mockResolvedValue(failed('timeout'));
        const onBatchStop = vi.fn();
        expect(await service().survey(model(5), { onBatchStop })).toBeNull();
        expect(onBatchStop).not.toHaveBeenCalled();
    });

    it('passes Stop to every AI call, the survey included', async () => {
        const controller = new AbortController();
        run.mockResolvedValue(failed('timeout'));
        await service().survey(model(1), { signal: controller.signal });
        await service().proposeSplits([plan(1)], { signal: controller.signal });
        await service().enrichEntities(
            [{ sourceRef: 's', title: 'S', frontmatter: {}, body: 'Ada walked.', flags: [], characters: ['Ada'], places: [] }],
            { kinds: ['character'], generateSummaries: true, signal: controller.signal }
        );
        expect(run).toHaveBeenCalledTimes(3);
        for (const [request] of run.mock.calls) {
            expect(request.shouldAbort?.()).toBe(false);
        }
        controller.abort();
        for (const [request] of run.mock.calls) {
            expect(request.shouldAbort?.()).toBe(true);
        }
    });

    it('stops reading scenes at a rejected key and lists the rest as failed, with the reason', async () => {
        run.mockResolvedValue(failed('auth'));
        const onBatchStop = vi.fn();
        const proposals = await service().extractScenes(model(5), null, { onBatchStop });
        expect(run).toHaveBeenCalledTimes(1);
        expect(proposals).toHaveLength(5);
        expect(proposals.every(proposal => !proposal.frontmatter)).toBe(true);
        expect(notices).toEqual([describeBatchStop('auth')]);
        // The window keeps the session resumable on this call, as it does for Stop.
        expect(onBatchStop).toHaveBeenCalledExactlyOnceWith({ reason: 'auth', message: describeBatchStop('auth') });
    });

    it('keeps subplot labels in the partial book when a batch stops itself', async () => {
        const first = { sourceRef: 'scene-1.md', frontmatter: { Subplot: ['Signal'] }, flags: [] };
        const reuse = new Map([[first.sourceRef, first as never]]); // SAFE: reused scene in a paused session
        run.mockResolvedValue(failed('auth'));
        const proposals = await service().extractScenes(model(3), null, { reuse });
        expect(proposals[0].frontmatter?.Subplot).toEqual(['Signal']);
    });

    it('retains later paid proposals when a resumed extraction is interrupted again', async () => {
        const controller = new AbortController();
        const prior = { sourceRef: 'scene-3.md', frontmatter: { Class: 'Scene' } };
        const reuse = new Map([[prior.sourceRef, prior as never]]); // SAFE: only the cache key and successful frontmatter matter
        run.mockImplementationOnce(async () => { controller.abort(); throw new Error('Stopped'); });
        const proposals = await service().extractScenes(model(3), null, { signal: controller.signal, reuse });
        expect(run).toHaveBeenCalledTimes(1);
        expect(proposals).toContain(prior);
    });

    it('after it stops itself, the window keeps the session to resume instead of opening Review', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/modals/OnboardingModal.ts'), 'utf8');
        // The branch that handles a stop, named by its own comment so no other check of the stop matches.
        const start = source.indexOf('// The run stopped itself. Like Stop, the scenes already read are kept');
        expect(start).toBeGreaterThan(0);
        const stopped = source.slice(start, source.indexOf("this.persistSession('review');", start));
        expect(stopped).toContain("this.persistSession('confirm');");
        expect(stopped).toContain('return;');
    });

    it('keeps the correct scene label when a nearby beat merges into the previous scene', async () => {
        const chapter = plan(1);
        chapter.paragraphs = ['A'.repeat(3200), 'They said goodbye.', 'The next day. ' + 'B'.repeat(3200)];
        run.mockResolvedValue({
            aiStatus: 'success',
            content: JSON.stringify({ scenes: [
                { startParagraph: 1, label: 'Visit', timeJump: false },
                { startParagraph: 2, label: 'Departure', timeJump: false },
                { startParagraph: 3, label: 'Morning', timeJump: true }
            ] })
        } as AIRunResult); // SAFE: the split service consumes only status and content
        await service().proposeSplits([chapter]);
        expect(chapter.breaks).toEqual([2]);
        expect(chapter.labels).toEqual(['Visit', 'Morning']);
    });

    it('stops splitting after three failures in a row and still splits the rest evenly', async () => {
        run.mockResolvedValue(failed('timeout'));
        const onBatchStop = vi.fn();
        const outcomes = await service().proposeSplits([plan(1), plan(2), plan(3), plan(4), plan(5)], { onBatchStop });
        expect(run).toHaveBeenCalledTimes(3);
        expect([...outcomes.values()]).toEqual(['fallback', 'fallback', 'fallback', 'fallback', 'fallback']);
        expect(notices).toEqual([describeBatchStop('repeated_failures')]);
        // The status bar icon is told why, as it is for the other stages.
        expect(onBatchStop).toHaveBeenCalledExactlyOnceWith({ reason: 'repeated_failures', message: describeBatchStop('repeated_failures') });
    });

    it('stops profile summaries at a spending cap and still makes every profile note', async () => {
        run.mockResolvedValue(failed('rejected', 'spend_cap'));
        const onBatchStop = vi.fn();
        const proposal = (name: string) => ({ sourceRef: name, title: name, frontmatter: {}, body: `${name} waited.`, flags: [], characters: [name], places: [] });
        const entities = await service().enrichEntities(
            [proposal('Ada'), proposal('Ben'), proposal('Cy')],
            { kinds: ['character'], generateSummaries: true, onBatchStop }
        );
        expect(run).toHaveBeenCalledTimes(1);
        expect(entities.map(entity => entity.name)).toEqual(['Ada', 'Ben', 'Cy']);
        expect(notices).toEqual([describeBatchStop('spend_cap')]);
        expect(onBatchStop).toHaveBeenCalledExactlyOnceWith({ reason: 'spend_cap', message: describeBatchStop('spend_cap') });
    });
});
