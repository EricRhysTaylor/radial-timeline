import { describe, expect, it, vi } from 'vitest';
import { drawComparisonArc, removeComparisonArc } from './sceneComparison';

describe('Runtime comparison drawing', () => {
    it('replaces only the arc and label, keeping the foreground layer mounted', () => {
        const children = new Map<string, { remove(): void }>();
        function createSvg() {
            const attrs: Record<string, string> = {};
            return {
                attrs,
                setAttribute(key: string, value: string) { attrs[key] = value; },
                appendChild() {},
                remove() { children.delete('.' + attrs.class.split(' ')[0]); }
            };
        }
        const win = { createSvg };
        const svg = {
            ownerDocument: { win },
            querySelector: (selector: string) => children.get(selector),
            querySelectorAll: () => []
        } as unknown as SVGSVGElement; // SAFE: minimal comparison drawing surface
        const remount = vi.fn();
        const layer = {
            parentElement: { appendChild: remount },
            nextElementSibling: null,
            appendChild(child: ReturnType<typeof createSvg>) {
                children.set('.' + child.attrs.class.split(' ')[0], child);
            }
        } as unknown as Element; // SAFE: last child of the Runtime overlay
        vi.stubGlobal('activeWindow', win);
        try {
            for (const endAngle of [1, 2]) {
                drawComparisonArc(svg, { startAngle: 0, endAngle, markerAngles: [0, endAngle], label: '6:00', layer });
                expect([...children.keys()]).toEqual(['.rt-elapsed-time-arc', '.rt-elapsed-time-group']);
            }
            removeComparisonArc(svg);
            expect(children.size).toBe(0);
            expect(remount).not.toHaveBeenCalled();
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
