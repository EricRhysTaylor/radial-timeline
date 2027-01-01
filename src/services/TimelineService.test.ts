import { afterEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { TimelineService } from './TimelineService';
import { RadialTimelineView } from '../view/TimeLineView';

describe('Holding timeline refreshes while a batch of notes is written', () => {
    afterEach(() => vi.useRealTimers());

    function service() {
        const app = { workspace: { getLeavesOfType: () => [], getActiveViewOfType: () => null } } as unknown as App;
        const timeline = new TimelineService(app);
        const scheduled = vi.spyOn(timeline, 'scheduleRender');
        return { timeline, scheduled };
    }

    it('lets refreshes through when nothing is held', () => {
        const { timeline } = service();
        expect(timeline.deferRefresh()).toBe(false);
    });

    it('defers every refresh asked for during the batch, then refreshes once', async () => {
        const { timeline, scheduled } = service();
        let finish!: () => void;
        const batch = timeline.holdRefreshes(() => new Promise<void>(resolve => { finish = resolve; }));
        // Obsidian reads the new notes one by one; each would redraw the open timeline.
        expect(timeline.deferRefresh()).toBe(true);
        expect(timeline.deferRefresh()).toBe(true);
        expect(scheduled).not.toHaveBeenCalled();
        finish();
        await batch;
        expect(scheduled).toHaveBeenCalledOnce();
        expect(timeline.deferRefresh()).toBe(false);
        timeline.cancelPendingRender();
    });

    it('refreshes once even when the batch fails, and not at all when nothing asked to', async () => {
        const { timeline, scheduled } = service();
        await expect(timeline.holdRefreshes(async () => { timeline.deferRefresh(); throw new Error('Disk full'); })).rejects.toThrow('Disk full');
        expect(scheduled).toHaveBeenCalledOnce();
        scheduled.mockClear();
        await timeline.holdRefreshes(async () => {});
        expect(scheduled).not.toHaveBeenCalled();
        timeline.cancelPendingRender();
    });
});

describe('A refresh with several timelines open', () => {
    afterEach(() => vi.useRealTimers());

    const open = (active: number | null) => {
        const views = [0, 1].map(() => Object.assign(Object.create(RadialTimelineView.prototype) as RadialTimelineView, { refreshTimeline: vi.fn() }));
        const app = { workspace: {
            getLeavesOfType: () => views.map(view => ({ view })),
            getActiveViewOfType: () => active === null ? null : views[active],
        } } as unknown as App;
        return { views, timeline: new TimelineService(app) };
    };

    it.each([['the first is in front', 0], ['the second is in front', 1], ['a note is in front', null]])('reaches every one when %s, so a moved scene shows in each', (_what, active) => {
        vi.useFakeTimers();
        const { views, timeline } = open(active);
        timeline.refreshTimelineIfNeeded(null, 0);
        vi.runAllTimers();
        for (const view of views) expect(view.refreshTimeline).toHaveBeenCalledOnce();
    });
});
