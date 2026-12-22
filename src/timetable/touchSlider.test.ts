import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { sliderTabX, sliderValueAt, wireTouchSlider } from './touchSlider';

const track = { left: 600, width: 240, tab: 36, max: 1400 };

function mount(value = '600') {
    const handlers: Record<string, (event: unknown) => void> = {};
    const options: Record<string, unknown> = {};
    const scope = { registerDomEvent: (_el: unknown, type: string, run: (event: unknown) => void, opts?: unknown) => { handlers[type] = run; options[type] = opts; } };
    const seen: string[] = [];
    const slider = {
        dataset: {} as Record<string, string>, value, max: '1400', disabled: false,
        getBoundingClientRect: () => ({ left: track.left, width: track.width }),
        setPointerCapture: vi.fn(),
        dispatchEvent: (event: Event) => { if (event.type === 'input') seen.push(slider.value); return true; }
    };
    wireTouchSlider(scope as never, slider as unknown as HTMLInputElement, () => track.tab);
    const send = (type: string, clientX: number, pointerType = 'touch') => handlers[type]({ pointerType, clientX, isPrimary: true, pointerId: 3 });
    return { slider, seen, send, handlers, options };
}

describe('dragging the Story Map slider with a finger', () => {
    it('a value and the tab that shows it agree, end to end', () => {
        for (const value of [0, 350, 700, 1400]) expect(sliderValueAt(track, sliderTabX(track, value))).toBe(value);
        expect(sliderValueAt(track, 0)).toBe(0);
        expect(sliderValueAt(track, 5000)).toBe(1400);
    });

    it('tells Obsidian the drag is not the swipe that opens a sidebar', () => {
        expect(mount().slider.dataset.ignoreSwipe).toBe('true');
    });

    it('takes hold of the tab off-centre without making it jump, then follows the finger', () => {
        const { slider, seen, send } = mount('700');
        const middle = sliderTabX(track, 700);
        send('pointerdown', middle + 15);
        expect(seen).toEqual([]);
        send('pointermove', middle + 15 + 51);
        expect(slider.value).toBe('1050');
        send('pointermove', middle + 15);
        expect(slider.value).toBe('700');
        expect(slider.setPointerCapture).toHaveBeenCalledWith(3);
    });

    it('moves the tab to a finger that lands elsewhere on the track', () => {
        const { slider, send } = mount('0');
        send('pointerdown', sliderTabX(track, 1050));
        expect(slider.value).toBe('1050');
    });

    it('stops at the lift, and leaves a mouse to the built-in slider', () => {
        const { seen, send, slider } = mount('700');
        send('pointerdown', sliderTabX(track, 700));
        send('pointerup', sliderTabX(track, 700));
        send('pointermove', 800);
        send('pointerdown', 620, 'mouse');
        send('pointermove', 800, 'mouse');
        expect(seen).toEqual([]);
        expect(slider.value).toBe('700');
    });

    it('keeps the built-in slider from answering the same finger', () => {
        const { handlers, options } = mount();
        const preventDefault = vi.fn();
        handlers.touchstart({ cancelable: true, preventDefault });
        expect(preventDefault).toHaveBeenCalled();
        expect(options.touchstart).toEqual({ passive: false });
    });
});

describe('the tab sits on its track', () => {
    const css = readFileSync(resolve(__dirname, '../styles/rt-ui.css'), 'utf8');

    it('is lifted by its own height, not by the offset Obsidian gives a taller tab', () => {
        const thumb = /\.ert-story-navigator__slider:is\(:hover, :active\)::-webkit-slider-thumb \{([^}]*)\}/.exec(css)?.[1] ?? '';
        expect(thumb).toContain('top: calc((6px - var(--ert-story-tab-height)) / 2)');
        expect(thumb).not.toContain('--slider-thumb-y');
    });
});
