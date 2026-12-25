import { describe, expect, it } from 'vitest';
import { watchWheelScale, wheelDetail } from './wheelPixels';
import { beatLabels } from '../dom/BeatLabelAdjuster';

describe('Adaptive wheel detail', () => {
    it('fades through intermediate values between the two cutoffs', () => {
        expect([0, 2, 3, 4, 5, 6, 10].map(px => wheelDetail(px, 2, 6)))
            .toEqual([0, 0, 0.15625, 0.5, 0.84375, 1, 1]);
    });

    it('uses the fitted scale even when extra marker lanes make the wheel smaller', () => {
        let notify: ResizeObserverCallback;
        let scale = 0.6;
        const svg = {
            ownerDocument: { defaultView: { ResizeObserver: class {
                constructor(cb: ResizeObserverCallback) { notify = cb; }
                observe() { /* manual delivery */ }
            } } },
            getScreenCTM: () => ({ a: scale, b: 0 }),
        } as unknown as SVGSVGElement; // SAFE: only the transform and observer are read
        const seen: number[] = [];
        const observer = watchWheelScale(svg, px => seen.push(px))!;
        for (const width of [0, 240, 240, 120]) {
            if (width === 120) scale = 0.3;
            notify!([{ contentRect: { width, height: width } } as ResizeObserverEntry], observer);
        }
        expect(seen).toEqual([0.6, 0.3]);
    });

    it('keeps a five-pixel gap between beat names including the top seam', () => {
        const labels = [0, 0.12, 2, 2 * Math.PI - 0.12].map(angle => ({ angle, radius: 500, length: 0.1 }));
        expect(beatLabels(labels, 1)).toEqual([true, true, true, true]);
        expect(beatLabels(labels, 0.25)).toEqual([true, false, true, false]);
    });
});
