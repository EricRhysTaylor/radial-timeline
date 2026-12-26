import { describe, expect, it, vi } from 'vitest';
import { FakeElement } from '../../../tests/mocks/fakeDom';
import { GuidedRun } from './guidedRun';
import { GuidedRunPanel } from './guidedRunPanel';

vi.mock('../../../tests/mocks/obsidian', async importOriginal => ({
    ...await importOriginal<typeof import('obsidian')>(),
    ButtonComponent: (await import('../../../tests/mocks/fakeDom')).FakeButton,
    setIcon: vi.fn()
}));
vi.mock('../../utils/domTooltip', () => ({ setAccessibleLabel: vi.fn(), setTooltip: vi.fn() }));

it('offers only the pending questions, or Close when every answer is current', () => {
    const host = new FakeElement();
    // SAFE: the fake host implements the Obsidian element helpers used by this panel.
    const panel = new GuidedRunPanel(host as unknown as HTMLElement, {
        start: vi.fn(), close: vi.fn(), startNow: vi.fn(), skip: vi.fn(), stop: vi.fn(), resume: vi.fn(),
        openIndexNote: vi.fn(), openLog: vi.fn(), pointerEnter: vi.fn(), pointerLeave: vi.fn()
    });
    Object.assign(panel.el, { dataset: {}, ownerDocument: { activeElement: null } });
    const questions = ['a', 'b', 'c'].map(id => ({ id, label: id, zone: 'setup' as const, text: id }));
    const show = (current: string[]) => {
        const run = new GuidedRun({
            questions, currentIds: new Set(current), askQuestion: vi.fn(), cancelQuestion: vi.fn(),
            canAsk: () => true, checkCache: true, countdownMs: 8000, onChange: vi.fn(), onFinished: vi.fn()
        });
        panel.render(run.getState(), {
            modelLabel: 'Test', costKind: 'cached', currentCount: current.length, countdownSeconds: 8
        });
        return host.buttons.map(button => button.text);
    };
    expect(show([])).toEqual(['Cancel', 'Ask 3 questions']);
    expect(show(['b'])).toEqual(['Cancel', 'Ask 2 questions']);
    expect(show(['b', 'c'])).toEqual(['Cancel', 'Ask 1 question']);
    expect(show(['a', 'b', 'c'])).toEqual(['Close']);
});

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
