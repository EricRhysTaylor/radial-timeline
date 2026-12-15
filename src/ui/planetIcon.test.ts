import { describe, expect, it } from 'vitest';
import { drawPlanetIcon, lookClasses } from './planetIcon';

/** A stand-in for Obsidian's createSvg: it refuses a class name with a space in it, as Obsidian does. */
interface FakeNode { tag: string; cls: string[]; attr: Record<string, string>; children: FakeNode[]; createSvg(tag: string, o?: { cls?: string | string[]; attr?: Record<string, string> }): FakeNode }
function node(tag: string, o?: { cls?: string | string[]; attr?: Record<string, string> }): FakeNode {
    const cls = o?.cls === undefined ? [] : Array.isArray(o.cls) ? o.cls : [o.cls];
    for (const name of cls) if (/\s/.test(name)) throw new Error(`The token provided ('${name}') contains HTML space characters`);
    const made: FakeNode = {
        tag, cls, attr: o?.attr ?? {}, children: [],
        createSvg(childTag, childOptions) { const child = node(childTag, childOptions); made.children.push(child); return child; },
    };
    return made;
}
const all = (root: FakeNode): FakeNode[] => [root, ...root.children.flatMap(all)];

describe('the small planet beside a world’s name', () => {
    it('takes its look’s colours, and is hidden from screen readers', () => {
        const parent = node('span');
        drawPlanetIcon(parent as unknown as HTMLElement, 'desert');
        const svg = parent.children[0];
        expect(svg.cls).toEqual(['ert-planet-icon', 'ert-look', 'ert-look--desert']);
        expect(svg.attr['aria-hidden']).toBe('true');
        expect(all(svg).some(item => item.cls.includes('ert-look__cap'))).toBe(true);
    });

    it('draws a world with no look plain, and gives each drawing its own light', () => {
        expect(lookClasses(null)).toEqual(['ert-look', 'ert-look--plain']);
        const parent = node('span');
        drawPlanetIcon(parent as unknown as HTMLElement, null);
        drawPlanetIcon(parent as unknown as HTMLElement, 'water');
        const ids = parent.children.flatMap(svg => all(svg).filter(item => item.tag === 'radialGradient').map(item => item.attr.id));
        expect(new Set(ids).size).toBe(2);
        expect(all(parent.children[1]).filter(item => item.cls.includes('ert-look__ripple'))).toHaveLength(3);
    });
});
