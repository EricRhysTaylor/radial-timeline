import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Component, type App } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import type { CompletionEstimate } from '../../services/TimelineMetricsService';
import type { WritingRangeStats } from '../../services/WritingSessionService';
import { FakeElement, resetFakeDom } from '../../../tests/mocks/fakeDom';
import { renderCompletionEstimatePreview } from './ProgressSection';
import { hasWritingActivity } from './GoalsSessionsSection';

// The fake DOM has no child nodes for the real helper to read; keep the label.
vi.mock('../../utils/domTooltip', async importOriginal => ({
    ...await importOriginal<Record<string, unknown>>(),
    setTooltip: (el: HTMLElement, text: string) => el.setAttribute('aria-label', text),
}));

beforeEach(() => resetFakeDom());

const scenes = [{ itemType: 'Scene', path: 'book/1.md' }];
function draw(estimate: CompletionEstimate | null, milestone?: string, read = vi.fn(async () => scenes)) {
    const plugin = {
        settings: { books: [{ id: 'a', title: 'A', sourceFolder: 'book' }], activeBookId: 'a' },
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

    it('shows the monthly bars without a fold to open', async () => {
        const { root } = draw(pace('fresh'));
        await vi.waitFor(() => expect(root.find('ert-completion-projection-bar').length).toBeGreaterThan(0));
        expect(root.all().some(el => el.tag === 'details')).toBe(false);
    });

    it('keeps each month to one line, with no heading or column titles', async () => {
        const { root } = draw(pace('fresh'));
        await vi.waitFor(() => expect(root.find('ert-completion-projection-bar').length).toBeGreaterThan(0));
        expect(root.find('ert-completion-projection-heading')).toHaveLength(0);
        expect(root.find('ert-completion-projection-header')).toHaveLength(0);
        expect(root.find('ert-completion-projection-cumulative')).toHaveLength(0);
        expect(root.content).not.toMatch(/Monthly progress projection|\+Scenes/);
        for (const row of root.find('ert-completion-projection-row')) expect(row.children).toHaveLength(3);
    });

    it('names the scenes and the running total behind each +N', async () => {
        const { root } = draw(pace('fresh'));
        await vi.waitFor(() => expect(root.find('ert-completion-projection-added').length).toBeGreaterThan(0));
        const last = root.find('ert-completion-projection-added').at(-1);
        expect(last?.attributes['aria-label']).toMatch(/^\d+ scenes this month · 67 of 67 by month end$/);
    });

    it('colours only the projected months at a fresh pace as fresh', async () => {
        const { root } = draw(pace('fresh'));
        await vi.waitFor(() => expect(root.find('ert-completion-projection-bar').length).toBeGreaterThan(0));
        expect(root.find('ert-completion-projection')[0]?.attributes['data-staleness']).toBe('fresh');
    });

    it.each(['warn', 'late', 'stalled'] as const)('colours every projected month %s, this month included', async state => {
        const { root } = draw({ ...pace(state), date: new Date(Date.now() + 120 * 86400000) });
        await vi.waitFor(() => expect(root.find('ert-completion-projection-bar').length).toBeGreaterThan(1));
        const table = root.find('ert-completion-projection')[0];
        expect(table.attributes['data-staleness']).toBe(state);
        const rows = table.find('ert-completion-projection-row');
        expect(rows.length).toBeGreaterThan(1);
        for (const row of rows) {
            expect(row.find('ert-completion-projection-bar')).toHaveLength(1);
            expect(row.find('ert-completion-projection-added')).toHaveLength(1);
        }
    });

    it("names this month's real completions in its tooltip, not in the projected +N", async () => {
        const { root } = draw({ ...pace('late'), completedThisMonth: 2, date: new Date(Date.now() + 120 * 86400000) });
        await vi.waitFor(() => expect(root.find('ert-completion-projection-added').length).toBeGreaterThan(1));
        const [first, second] = root.find('ert-completion-projection-added');
        expect(first?.attributes['aria-label']).toMatch(/ · 2 already complete this month$/);
        expect(second?.attributes['aria-label']).not.toContain('already complete');
    });

    it.each([
        ['stalled', pace('stalled')],
        ['single observation', { ...pace('fresh'), labelText: '?' }],
    ] as const)('still projects %s progress on the last known pace', async (_, estimate) => {
        const { root } = draw({ ...estimate, labelText: '?' });
        await vi.waitFor(() => expect(root.content).toContain('per week over 30 days · last known pace'));
        expect(root.content).toContain('Author stage · 63/67');
        expect(root.content).not.toContain('Estimated finish');
        expect(root.find('ert-completion-projection')).toHaveLength(1);
        expect(root.find('ert-completion-projection-bar').length).toBeGreaterThan(0);
    });

    it('draws the monthly bars on the last known pace after 30 quiet days', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(2026, 11, 15, 12));
        try {
            const { root } = draw({
                ...pace('stalled'), rate: 0.5, labelText: '?', completedThisMonth: 0,
                date: new Date(2027, 1, 13), lastKnownPaceEnd: new Date(2026, 8, 11),
            });
            await vi.waitFor(() => expect(root.find('ert-completion-projection-bar').length).toBeGreaterThan(1));
            expect(root.content).toContain('Author stage · 63/67');
            expect(root.content).toContain('Last completion');
            expect(root.content).toContain('4 left · 0.5 per week in the 30 days before Sep 11 · last known pace');
            expect(root.content).not.toMatch(/Estimated finish|over 30 days/);
            expect(root.find('ert-completion-projection-month')[0]?.content).toContain('Dec');
            expect(root.find('ert-completion-projection')[0]?.attributes['data-staleness']).toBe('stalled');
            expect(root.find('ert-completion-projection-added')[0]?.attributes['aria-label']).not.toContain('already complete');
            expect(root.find('ert-completion-projection-percent').at(-1)?.content).toBe('100%');
            for (const row of root.find('ert-completion-projection-row')) expect(row.children).toHaveLength(3);
        } finally { vi.useRealTimers(); }
    });

    it('names the year of a last completion from an earlier year', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(2027, 0, 20, 12));
        try {
            const { root } = draw({
                ...pace('stalled'), rate: 0.5, labelText: '?', date: new Date(2027, 3, 1), lastKnownPaceEnd: new Date(2026, 9, 2),
            });
            await vi.waitFor(() => expect(root.content).toContain('in the 30 days before Oct 2, 2026 · last known pace'));
        } finally { vi.useRealTimers(); }
    });

    // The horizon is 24 calendar months. Starting on Dec 31 leaves February 2027
    // without a whole new scene, so the table skips its row but ends in the same month.
    it.each([[15, 24], [31, 23]])('shows work beyond two years from December %i', async (day, rows) => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(2026, 11, day, 12));
        try {
            const { root } = draw({ ...pace('fresh'), remaining: 40, rate: 0.2, labelText: '?', date: new Date(2026, 11, day + 1200, 12) });
            await vi.waitFor(() => expect(root.find('ert-completion-projection-bar').length).toBeGreaterThan(0));
            expect(root.find('ert-completion-projection-row')).toHaveLength(rows);
            expect(root.content).toContain("17 more scenes after Nov '28 · estimated finish ");
        } finally { vi.useRealTimers(); }
    });

    it('adds no note when the table reaches the finish', async () => {
        const { root } = draw(pace('fresh'));
        await vi.waitFor(() => expect(root.find('ert-completion-projection-bar').length).toBeGreaterThan(0));
        expect(root.content).not.toContain('more scenes after');
    });

    it.each([
        ['outside the pace window', { ...pace('stalled'), date: null, rate: 0 }],
        ['undated', { ...pace('fresh'), lastProgressDate: null, date: null, rate: 0 }],
    ] as const)('keeps %s progress compact, with no pace to project', async (_, estimate) => {
        const { root } = draw(estimate);
        await vi.waitFor(() => expect(root.content).toContain('Author stage · 63/67'));
        expect(root.content).not.toMatch(/Estimated finish|last known pace|❌/);
        expect(root.find('ert-completion-projection-bar')).toHaveLength(0);
    });

    it.each([
        ['stage-zero-complete', 'Zero draft complete'],
        ['stage-author-complete', 'Author stage complete'],
        ['stage-house-complete', 'House stage complete'],
        ['stage-press-complete', 'Book complete'],
        ['book-complete', 'Book complete'],
    ])('does not save on %s', async (type, label) => {
        const { root, plugin } = draw(null, type);
        await vi.waitFor(() => expect(root.content).toContain(label));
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
