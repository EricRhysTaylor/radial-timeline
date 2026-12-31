import { describe, expect, it } from 'vitest';
import { dividerOpacity, setWheelDensity, spaceShiftGaps, titleCapacity, titleDetail, wheelScale } from './WheelDensity';
import { canGrowWindow, lensWidth, openLens } from './SceneLens';

describe('Title space within an act', () => {
    it('changes with glyph size and local space, without a manuscript count', () => {
        expect(titleDetail(10, 9)).toBe('overview');
        expect(titleDetail(24, 9)).toBe('compact');
        expect(titleDetail(45, 9)).toBe('normal');
        expect(titleDetail(45, 12)).toBe('compact');
    });

    it('uses rendered CSS pixels while respecting the actual lettering on large wheels', () => {
        const svg = { getScreenCTM: () => ({ a: 0.3, b: 0.4 }) } as unknown as SVGSVGElement;
        expect(wheelScale(svg)).toBeCloseTo(0.5);
        expect(titleDetail(50, 9, 1)).toBe('normal');
        expect(titleDetail(50, 9, wheelScale(svg))).toBe('normal');
        expect(titleDetail(50, 9, 0.13)).toBe('overview');
        expect(titleDetail(24, 9, 2)).toBe('compact');
        expect(titleDetail(10, 9, 2)).toBe('overview');
    });

    it('shows Odyssey titles across both Narrative acts and Chronologue at full tablet width', () => {
        for (const arc of [47, 43, 51]) {
            expect(titleDetail(arc, 8.9, 0.542)).toBe('normal');
            expect(titleDetail(arc, 8.9, 0.31)).toBe('compact');
        }
        expect(titleDetail(4.6, 8.9, 0.542)).toBe('overview');
    });

    it('gradually fades borders between 22 and 7 screen pixels', () => {
        const opacity = (px: number) => dividerOpacity(titleCapacity(60, 9, px / 60));
        expect(opacity(22)).toBe(1);
        expect(opacity(21)).toBeGreaterThan(opacity(14));
        expect(opacity(14)).toBeGreaterThan(0);
        expect(opacity(7)).toBe(0);
        expect(opacity(18.3) - opacity(18)).toBeLessThan(0.06);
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
                classList: { has: classes.has.bind(classes), add: classes.add.bind(classes), remove: (...names: string[]) => names.forEach(name => classes.delete(name)) },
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
        spaceShiftGaps(svg, 650, 750, 0.15);
        expect(markers[4].classList.has('ert-shift-gap-hidden')).toBe(true);
        spaceShiftGaps(svg, 650, 750, 1);
        expect(markers[4].classList.has('ert-shift-gap-hidden')).toBe(false);
    });
});

describe('Resizing a mounted wheel', () => {
    it('draws one Runtime edge when only later acts on the same ring need it', () => {
        const edges: number[] = [];
        const cells = [105, 105, 60, 60, 60, 60].map((arc, i) => ({
            dataset: { act: String(i >> 1), ring: String(i % 2), innerR: 560, outerR: 600,
                startAngleRaw: 0, endAngleRaw: arc / 600, titleInset: 0 },
            style: { setProperty: () => undefined },
            getAttribute: () => null, querySelector: () => null
        }));
        const svg = {
            dataset: {}, style: { getPropertyValue: () => '' }, hasAttribute: (name: string) => name === 'data-runtime-view', getAttribute: () => 'narrative',
            ownerDocument: { win: { createEl: () => ({ getContext: () => null }),
                createSvg: (_tag: string, opts: { attr: { r: number } }) => opts.attr.r } },
            querySelector: (sel: string) => sel === '.rt-runtime-overlay' ? { prepend: (r: number) => edges.push(r) } : null,
            querySelectorAll: (sel: string) => sel.startsWith('.rt-scene-group') ? cells : [],
        } as unknown as SVGSVGElement; // SAFE: three acts with two rings each
        setWheelDensity(svg, 3, 0.1);
        expect(edges).toEqual([600]);
    });

    it.each(['narrative', 'chronologue', 'gossamer'])('uses resting arcs and restores only the matching act in %s', mode => {
        const cells = [60, 125, 100, 105].map((arc, i) => ({
            dataset: { act: String(i >> 1), ring: i % 2 ? '0' : '1', innerR: 660, outerR: 700,
                startAngleRaw: 0, endAngleRaw: arc / 700, titleInset: 0 } as Record<string, string | number>,
            style: { setProperty: () => undefined, removeProperty: () => undefined },
            getAttribute: () => null,
            querySelector: () => null
        }));
        const svg = {
            dataset: {}, style: { getPropertyValue: () => '' }, hasAttribute: () => false, getAttribute: () => mode,
            ownerDocument: { win: { createEl: () => ({ getContext: () => null }) } },
            querySelector: () => null,
            querySelectorAll: (sel: string) => sel.startsWith('.rt-scene-group') || sel === '[data-ert-detail]' ? cells : [],
        } as unknown as SVGSVGElement; // SAFE: two acts, no number or label layers
        const resize = setWheelDensity(svg, 2, 1)!;
        const levels = () => cells.map(c => c.dataset.ertDetail);
        expect(levels()).toEqual([undefined, undefined, undefined, undefined]);
        cells[0].dataset.endAngleRaw = 1; // A displaced scene must not affect the measurements.
        expect(resize(0.36)).toBe(true);
        expect(levels()).toEqual(['compact', mode === 'gossamer' ? 'compact' : undefined, undefined, undefined]);
        expect(resize(0.35)).toBe(false);
        expect(resize(0.1)).toBe(true);
        expect(levels()).toEqual(['overview', 'overview', 'compact', 'compact']);
        expect(resize(1)).toBe(true);
        expect(levels()).toEqual([undefined, undefined, undefined, undefined]);
        expect(svg.dataset.ertDensity).toBeUndefined();
    });
});

describe('Larger titles and zoom', () => {
    // Two acts. Ring 1 is roomy in both. Ring 0 is roomy in one act and tight in the other.
    const wheel = (arcs: number[], drawn: string, zoom: number) => {
        const cells = arcs.map((arc, i) => {
            const title = { textContent: 'Scene', size: '', style: { setProperty: (_name: string, value: string) => { title.size = value; } } };
            return {
                title,
                dataset: { act: String(i >> 1), ring: i % 2 ? '0' : '1', innerR: 660, outerR: 700,
                    startAngleRaw: 0, endAngleRaw: arc / 700, titleInset: 0 } as Record<string, string | number>,
                style: { setProperty: () => undefined, removeProperty: () => undefined },
                getAttribute: () => null,
                querySelector: (sel: string) => sel === '.rt-scene-title' ? title : null,
            };
        });
        const svg = {
            dataset: {}, style: { getPropertyValue: () => drawn }, hasAttribute: () => false, getAttribute: () => 'narrative',
            ownerDocument: { win: { createEl: () => ({ getContext: () => null }),
                electronWindow: { webContents: { getZoomFactor: () => zoom } } } },
            querySelector: () => null,
            querySelectorAll: (sel: string) => sel.startsWith('.rt-scene-group') || sel === '[data-ert-detail]' ? cells : [],
        } as unknown as SVGSVGElement; // SAFE: two acts with two rings, no number or label layers
        // The same wheel on the screen has fewer CSS pixels at a higher zoom.
        return { cells, resize: setWheelDensity(svg, 2, 0.6 / zoom)! };
    };
    const shown = (cells: { dataset: Record<string, string | number> }[]) => cells.map(c => !c.dataset.ertDetail);

    it('grows each ring into the room of its tightest section that shows titles', () => {
        const { cells } = wheel([200, 200, 200, 46], '22.8px', 1);
        expect(shown(cells)).toEqual([true, true, true, true]);
        const sizes = cells.map(c => parseFloat(c.title.size));
        expect(sizes[0]).toBe(22.8);
        expect(sizes[2]).toBe(22.8);
        expect(sizes[1]).toBe(sizes[3]);
        expect(sizes[3]).toBeGreaterThanOrEqual(19);
        expect(sizes[3]).toBeLessThan(22.8);
    });

    it('lets a ring grow when its only tight section shows no titles anyway', () => {
        const { cells } = wheel([200, 200, 200, 20], '22.8px', 1);
        expect(shown(cells)).toEqual([true, true, true, false]);
        expect(cells[1].title.size).toBe('22.80px');
    });

    it('shows the same titles at every zoom and text size, and leaves Normal alone', () => {
        for (const arcs of [[200, 200, 200, 46], [60, 43, 100, 20], [24, 60, 12, 45]]) {
            const today = shown(wheel(arcs, '19px', 1).cells);
            for (const zoom of [1.2, 1.44, 1.728]) for (const drawn of ['19px', '20.4px', '22.8px']) {
                const { cells } = wheel(arcs, drawn, zoom);
                expect(shown(cells)).toEqual(today);
                if (drawn === '19px') expect(cells.every(c => c.title.size === '')).toBe(true);
            }
        }
    });

    it('still hides titles when the wheel really is small on the screen', () => {
        const { cells, resize } = wheel([60, 60, 60, 60], '22.8px', 1.728);
        expect(shown(cells)).toEqual([true, true, true, true]);
        expect(resize(0.36 / 1.728)).toBe(true);
        expect(shown(cells)).toEqual([false, false, false, false]);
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
            return {
                add: (name: string) => names.add(name), contains: (name: string) => names.has(name),
                toggle: (name: string, on: boolean) => on ? names.add(name) : names.delete(name),
            };
        };
        // One undated note drawn twice and a dated scene in the same subplot.
        const cells = ['a', 'a', 'b'].map((path, i) => {
            const arc = { id: 'arc' + i, classList: classes() };
            const outer = i === 0;
            const radius = outer ? 700 : 600;
            const group = {
                dataset: { ertDetail: undefined as string | undefined, act: '0', ring: outer ? '1' : '0', innerR: radius - 40, outerR: radius,
                    startAngleRaw: 0, endAngleRaw: (outer ? width : 24) / radius, titleInset: 0 },
                style: { setProperty: () => undefined },
                getAttribute(key: string): string | undefined {
                    if (key === 'data-ert-detail') return this.dataset.ertDetail;
                    if (key === 'data-ring') return this.dataset.ring;
                    return path;
                },
                querySelector: (sel: string) => sel === '.rt-scene-path' ? arc : null,
            };
            const mark = { getAttribute: () => arc.id, classList: classes(path === 'a' ? ['ert-mark-missing-when'] : []) };
            return { group, arc, mark };
        });
        const svg = {
            dataset: {}, style: { getPropertyValue: () => '' }, hasAttribute: () => false, getAttribute: () => mode,
            ownerDocument: { win: { createEl: () => ({ getContext: () => null }) } },
            querySelector: () => null,
            querySelectorAll: (sel: string) => {
                if (sel.startsWith('.rt-scene-group')) return cells.map(c => c.group);
                if (sel === '.ert-scene-mark') return cells.map(c => c.mark);
                return [];
            },
        } as unknown as SVGSVGElement; // SAFE: minimal wheel with separate mark and scene layers
        const resize = setWheelDensity(svg, 1);
        expect(resize?.(1)).toBe(false);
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
