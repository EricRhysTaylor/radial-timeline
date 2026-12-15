import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompletionEstimate } from '../../services/TimelineMetricsService';
import { renderEstimatedDateElements } from './Progress';

const stalled: CompletionEstimate = {
    date: null, total: 67, remaining: 4, rate: 0, stage: 'Author', staleness: 'stalled',
    lastProgressDate: new Date(2026, 8, 11), windowDays: 30, labelText: '?',
};

function tick(estimate: CompletionEstimate) {
    const svg = renderEstimatedDateElements({ estimate, progressRadius: 200 });
    return {
        svg,
        tooltip: /data-tooltip="([^"]*)"/.exec(svg)?.[1],
        x: Number(/<line x1="([^"]*)"/.exec(svg)?.[1]),
    };
}

describe('estimated completion tick', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(2026, 11, 15, 12));
    });
    afterEach(() => vi.useRealTimers());

    it('sits on the last known pace date, the one the settings bars end on', () => {
        const { svg, tooltip, x } = tick({ ...stalled, rate: 0.5, date: new Date(2027, 1, 13), lastKnownPaceEnd: new Date(2026, 8, 11) });
        expect(tooltip).toBe('Estimated completion: Feb 13 &apos;27 · last known pace');
        expect(svg).toContain('estimate-stalled');
        // Mid-February is clockwise of 12 o'clock (January 1), not on it.
        expect(x).toBeGreaterThan(0);
    });

    it.each([
        ['one completion in the window', 'late'],
        ['a last completion 21 to 30 days ago', 'stalled'],
    ] as const)('names the old pace for %s, as the settings bars do', (_, staleness) => {
        const { tooltip } = tick({ ...stalled, staleness, rate: 0.2, date: new Date(2027, 1, 13) });
        expect(tooltip).toBe('Estimated completion: Feb 13 &apos;27 · last known pace');
    });

    it('says insufficient data only when there is no pace at all', () => {
        const { tooltip, x } = tick(stalled);
        expect(tooltip).toBe('Estimated completion: insufficient data');
        expect(x).toBeCloseTo(0);
    });
});
