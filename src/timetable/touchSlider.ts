import type { Component } from 'obsidian';
import { isTouch } from '../view/interactions/touchTap';

/** A finger this close to the tab's middle takes hold of it where it is. */
const GRAB_PX = 28;

type Track = { left: number; width: number; tab: number; max: number };

/** Where the middle of the tab sits for a value: it travels the track less its own width. */
export function sliderTabX({ left, width, tab, max }: Track, value: number): number {
    return left + tab / 2 + (max > 0 ? value / max : 0) * Math.max(0, width - tab);
}

/** The value for a tab whose middle is at x. */
export function sliderValueAt({ left, width, tab, max }: Track, x: number): number {
    const travel = width - tab;
    if (travel <= 0) return 0;
    return Math.round(Math.max(0, Math.min(1, (x - left - tab / 2) / travel)) * max);
}

/**
 * Lets a finger drag a range input. The iPad's own slider moves only when the
 * finger lands on its small tab, and Obsidian takes a sideways drag anywhere in
 * the workspace for the swipe that opens a sidebar, unless the element is
 * marked. Here a finger may land anywhere along the track, and each move sends
 * the input event a mouse drag would. A mouse keeps the built-in slider.
 */
export function wireTouchSlider(scope: Component, slider: HTMLInputElement, tabWidth: () => number): void {
    slider.dataset.ignoreSwipe = 'true';
    /** The finger's distance from the tab's middle while it holds the tab. */
    let hold: number | null = null;
    const track = (): Track => {
        const { left, width } = slider.getBoundingClientRect();
        return { left, width, tab: tabWidth(), max: Number(slider.max) };
    };
    const moveTo = (x: number): void => {
        const next = String(sliderValueAt(track(), x));
        if (next === slider.value) return;
        slider.value = next;
        slider.dispatchEvent(new Event('input', { bubbles: true }));
    };
    // The built-in slider would answer the same finger a second time.
    scope.registerDomEvent(slider, 'touchstart', (event: TouchEvent) => { if (event.cancelable) event.preventDefault(); }, { passive: false });
    scope.registerDomEvent(slider, 'pointerdown', (event: PointerEvent) => {
        if (!isTouch(event) || !event.isPrimary || slider.disabled) return;
        slider.setPointerCapture(event.pointerId);
        const offset = event.clientX - sliderTabX(track(), Number(slider.value));
        hold = Math.abs(offset) <= GRAB_PX ? offset : 0;
        moveTo(event.clientX - hold);
    });
    scope.registerDomEvent(slider, 'pointermove', (event: PointerEvent) => {
        if (hold !== null && isTouch(event) && event.isPrimary) moveTo(event.clientX - hold);
    });
    const release = (event: PointerEvent): void => { if (event.isPrimary) hold = null; };
    scope.registerDomEvent(slider, 'pointerup', release);
    scope.registerDomEvent(slider, 'pointercancel', release);
}
