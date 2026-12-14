import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Component, type App } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import type { CompletionEstimate } from '../../services/TimelineMetricsService';
import type { WritingRangeStats } from '../../services/WritingSessionService';
import { FakeElement, resetFakeDom } from '../../../tests/mocks/fakeDom';
import { renderCompletionEstimatePreview } from './ProgressSection';
import { hasWritingActivity } from './GoalsSessionsSection';

beforeEach(() => resetFakeDom());

const scenes = [{ itemType: 'Scene', path: 'book/1.md' }];
function draw(estimate: CompletionEstimate | null, milestone?: string, read = vi.fn(async () => scenes)) {
    const plugin = {
        settings: { books: [{ id: 'a', title: 'A', sourceFolder: 'book' }], activeBookId: 'a', coreCompletionPreviewExpanded: false },
        lastSceneData: [{ itemType: 'Scene', path: 'other/1.md' }],
        getSceneData: read,
        calculateCompletionEstimate: vi.fn(() => estimate),
        milestonesService: { detectMilestone: () => milestone ? { type: milestone } : null },
        saveSettings: vi.fn(),
    };
    const root = new FakeElement();
    const scope = new Component();
    scope.load();
    renderCompletionEstimatePreview({
        app: {} as App, scope,
        plugin: plugin as unknown as RadialTimelinePlugin,
        containerEl: root as unknown as HTMLElement,
    });
    return { plugin, root, scope };
}

function pace(staleness: CompletionEstimate['staleness']): CompletionEstimate {
    return {
        date: new Date(Date.now() + 12 * 86400000), total: 67, remaining: 4, stage: 'Author',
        rate: 2.3, staleness, lastProgressDate: new Date(2026, 8, 11), windowDays: 30,
    };
}

describe('progress in Core settings', () => {
    it.each(['fresh', 'warn', 'late'] as const)('offers the monthly forecast at %s pace', async state => {
        const { root, plugin } = draw(pace(state));
        await vi.waitFor(() => expect(root.content).toContain('Estimated finish'));
        expect(root.content).toContain('63/67');
        expect(root.find('ert-completion-projection')).toHaveLength(1);
        expect(root.find('ert-completion-projection-percent').at(-1)?.content).toBe('100%');
        expect(root.content).not.toMatch(/slowing|behind|❌/);
        expect(plugin.saveSettings).not.toHaveBeenCalled();
        expect(plugin.getSceneData).toHaveBeenCalledWith({ sourcePath: 'book' });
        expect(plugin.calculateCompletionEstimate).toHaveBeenCalledWith(scenes);
    });

    it.each([
        ['stalled', pace('stalled')],
        ['single observation', { ...pace('fresh'), labelText: '?' }],
        ['outside the pace window', { ...pace('stalled'), date: null, rate: 0 }],
        ['undated', { ...pace('fresh'), lastProgressDate: null, date: null, rate: 0 }],
    ] as const)('keeps %s progress compact', async (_, estimate) => {
        const { root } = draw(estimate);
        await vi.waitFor(() => expect(root.content).toContain('Author stage · 63/67'));
        expect(root.content).not.toMatch(/Estimated finish|projection|\?|❌/);
        expect(root.all().some(el => el.tag === 'details')).toBe(false);
    });

    it.each([
        ['stage-zero-complete', 'Zero draft complete'],
        ['stage-author-complete', 'Author stage complete'],
        ['stage-house-complete', 'House stage complete'],
        ['stage-press-complete', 'Book complete'],
        ['book-complete', 'Book complete'],
    ])('does not save or force expansion on %s', async (type, label) => {
        const { root, plugin } = draw(null, type);
        await vi.waitFor(() => expect(root.content).toContain(label));
        expect(plugin.settings.coreCompletionPreviewExpanded).toBe(false);
        expect(plugin.saveSettings).not.toHaveBeenCalled();
    });

    it('shows one hint for an empty book', async () => {
        const { root } = draw(null, undefined, vi.fn(async () => [] as typeof scenes));
        expect(root.content).toContain('Loading');
        await vi.waitFor(() => expect(root.content).toContain('Create scenes'));
        expect(root.find('ert-stage-progress__row')).toHaveLength(1);
    });

    it('ignores a read that finishes after the active book changes', async () => {
        const { scope, plugin } = draw(pace('fresh'));
        scope.unload();
        await Promise.resolve();
        await Promise.resolve();
        expect(plugin.calculateCompletionEstimate).not.toHaveBeenCalled();
    });

    it('keeps actual errors distinct from inactivity', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            const { root } = draw(null, undefined, vi.fn(async () => { throw new Error('offline'); }));
            await vi.waitFor(() => expect(root.content).toContain('Error calculating estimate'));
            expect(root.find('ert-stage-progress__row')).toHaveLength(1);
        } finally { log.mockRestore(); }
    });
});

describe('writing stats', () => {
    it('keeps completed scenes without timers and sessions without words', () => {
        const empty = { minutesLogged: 0, sessionsCompleted: 0, wordsDrafted: 0, freshScenesCompleted: 0, revisionScenesCompleted: 0 } as WritingRangeStats;
        expect(hasWritingActivity(empty)).toBe(false);
        for (const key of Object.keys(empty)) expect(hasWritingActivity({ ...empty, [key]: 1 })).toBe(true);
    });
});
