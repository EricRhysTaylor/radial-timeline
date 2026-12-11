import { describe, expect, it } from 'vitest';
import { GuidedRunPanel } from './guidedRunPanel';

function rect(left: number, width: number, top = 0, height = 0): DOMRect {
    return { left, width, top, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
}

/** Places a 440-wide card under a glyph whose box is lopsided: it reaches further right than left. */
function place(originX: number, box: DOMRect, container: DOMRect): Record<string, string> {
    const props: Record<string, string> = {};
    const fakePanel = {
        el: { offsetWidth: 440, offsetHeight: 200, style: { setProperty: (name: string, value: string) => { props[name] = value; } } }
    };
    const anchor = {
        getBoundingClientRect: () => box,
        getScreenCTM: () => ({ e: originX })
    } as unknown as SVGGraphicsElement;
    const host = { getBoundingClientRect: () => container } as unknown as HTMLElement;
    GuidedRunPanel.prototype.position.call(fakePanel as unknown as GuidedRunPanel, anchor, host);
    return props;
}

describe('GuidedRunPanel.position', () => {
    it('centres the card on the glyph, not on its lopsided box', () => {
        // Glyph centre at 1085; its box runs 944–1268 (centre 1106). Container starts at 417.
        const props = place(1085, rect(944, 324, 300, 340), rect(417, 1336, 0, 1200));
        expect(props['--ert-guided-left']).toBe(`${1085 - 417 - 220}px`);
    });

    it('keeps the card inside a narrow view', () => {
        const props = place(150, rect(40, 240, 300, 340), rect(0, 300, 0, 1200));
        expect(props['--ert-guided-left']).toBe('8px');
    });

    it('leaves the card where it was when the glyph is hidden', () => {
        const props = place(1085, rect(0, 0), rect(417, 1336, 0, 1200));
        expect(props).toEqual({});
    });
});
