import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HoverLeave } from './hoverLeave';

describe('HoverLeave', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    const gap = {} as Element; // SAFE: only compared by identity
    const leaving = () => {
        const leave = vi.fn();
        const svg = {
            contains: (node: unknown) => node === gap,
            ownerDocument: { defaultView: { setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms), clearTimeout: (id: number) => clearTimeout(id) } },
        } as unknown as SVGSVGElement; // SAFE: stub exposes only what HoverLeave reads
        return { leave, hover: new HoverLeave(svg, leave) };
    };

    it('leaves at once when the pointer leaves the wheel', () => {
        const { leave, hover } = leaving();
        hover.from(null);
        expect(leave).toHaveBeenCalledTimes(1);
    });

    it('waits in a gap between rings, and stays when the next scene is reached', () => {
        const { leave, hover } = leaving();
        hover.from(gap);
        vi.advanceTimersByTime(40);
        hover.cancel();
        vi.advanceTimersByTime(500);
        expect(leave).not.toHaveBeenCalled();
        hover.from(gap);
        vi.advanceTimersByTime(100);
        expect(leave).toHaveBeenCalledTimes(1);
    });
});
