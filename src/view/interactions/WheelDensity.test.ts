import { describe, expect, it } from 'vitest';
import { setWheelDensity, spaceShiftGaps, titleDetail } from './WheelDensity';
import { canGrowWindow, lensWidth, openLens } from './SceneLens';

describe('Title space within an act', () => {
    it('changes with glyph size and local space, without a manuscript count', () => {
        expect(titleDetail(10, 9)).toBe('overview');
        expect(titleDetail(24, 9)).toBe('compact');
        expect(titleDetail(45, 9)).toBe('normal');
        expect(titleDetail(45, 12)).toBe('compact');
    });

    it('reserves the title start offset before counting letters', () => {
        expect(titleDetail(14, 10)).toBe('overview');
        expect(titleDetail(15, 10)).toBe('compact');
        expect(titleDetail(45, 10)).toBe('normal');
    });
});

describe('Dense Shift gap labels', () => {
    it('spaces actual gap positions around the entire circle, including across the angular seam', () => {
        const markers = [0.01, Math.PI - 0.01, 0, -Math.PI + 0.01, 0.1].map(angle => {
            const classes = new Set<string>();
            const properties = new Map<string, string>();
            return {
                getAttribute: (key: string) => String(700 * (key === 'x' ? Math.cos(angle) : Math.sin(angle))),
                classList: classes,
                style: { setProperty: properties.set.bind(properties) },
                properties,
            };
        });
        const svg = { querySelectorAll: () => markers } as unknown as SVGSVGElement; // SAFE: gap layer only
        spaceShiftGaps(svg, 650, 750);
        expect(markers.map(m => m.classList.has('ert-shift-gap-hidden'))).toEqual([true, true, false, false, false]);
        for (const m of markers.filter(m => m.classList.has('ert-shift-gap'))) {
            expect(Number(m.properties.get('--ert-shift-gap-scale')) * 700).toBeCloseTo(736);
        }
    });
});

describe('Missing dates in crowded subplot rings', () => {
    it.each([
        ['chronologue', 4, true],
        ['chronologue', 24, false],
        ['narrative', 4, false],
        ['progress', 4, false],
    ] as const)('checks %s with %i units of outer title space', (mode, width, showSlice) => {
        const classes = (initial: string[] = []) => {
            const names = new Set(initial);
            return { add: (name: string) => names.add(name), contains: (name: string) => names.has(name) };
        };
        // One undated note drawn twice and a dated scene in the same subplot.
        const cells = ['a', 'a', 'b'].map((path, i) => {
            const arc = { id: 'arc' + i, classList: classes() };
            const outer = i === 0;
            const radius = outer ? 700 : 600;
            const group = {
                dataset: { act: '0', ring: outer ? '1' : '0', innerR: radius - 40, outerR: radius,
                    startAngleRaw: 0, endAngleRaw: (outer ? width : 24) / radius, titleInset: 0 },
                getAttribute: () => path,
                querySelector: (sel: string) => sel === '.rt-scene-path' ? arc : null,
            };
            const mark = { getAttribute: () => arc.id, classList: classes(path === 'a' ? ['ert-mark-missing-when'] : []) };
            return { group, arc, mark };
        });
        const svg = {
            dataset: {}, hasAttribute: () => false, getAttribute: () => mode,
            ownerDocument: { createElement: () => ({ getContext: () => null }) },
            querySelector: () => null,
            querySelectorAll: (sel: string) => {
                if (sel.startsWith('.rt-scene-group')) return cells.map(c => c.group);
                if (sel === '.ert-scene-mark') return cells.map(c => c.mark);
                return [];
            },
        } as unknown as SVGSVGElement; // SAFE: minimal wheel with separate mark and scene layers
        setWheelDensity(svg, 1);
        for (const { arc, mark } of cells) {
            const expected = showSlice && arc === cells[1].arc;
            expect(arc.classList.contains('ert-undated-slice')).toBe(expected);
            expect(mark.classList.contains('ert-undated-slice')).toBe(expected);
        }
    });
});

const ring = (n: number) => Array.from({ length: n }, (_, i) => ({
    startAngle: i * 2 * Math.PI / n, endAngle: (i + 1) * 2 * Math.PI / n,
}));

describe('Linked scene windows', () => {
    it('stops each copy independently when 996 ends its subplot before All Scenes', () => {
        const outer = ring(1000).slice(666);
        const inner = ring(200).slice(134);
        const last = inner.length - 1;
        const main = openLens(outer, outer.length - 5, undefined, 0.23);
        const subplot = openLens(inner, last, inner[last].endAngle - 0.01, 0.36);
        expect(main.slices.map(s => s.index + 667)).toEqual([994, 995, 996, 997, 998]);
        expect(subplot.slices.map(s => 996 - (last - s.index) * 5)).toEqual([976, 981, 986, 991, 996]);
        expect(subplot.slices[4].endAngle).toBe(inner[last].endAngle);
        expect(main.slices[4].endAngle).toBeLessThanOrEqual(outer[outer.length - 1].endAngle);
    });

    it('keeps the neighbors readable when opening a single clipped title', () => {
        const items = ring(45);
        const width = lensWidth(items[0], 0.16);
        const window = openLens(items, 0, 0.07, width);
        expect(window.slices.every(s => s.endAngle - s.startAngle >= items[0].endAngle)).toBe(true);
        expect(canGrowWindow(items[0])).toBe(true);
        expect(canGrowWindow(ring(12)[0])).toBe(false);
    });
});
