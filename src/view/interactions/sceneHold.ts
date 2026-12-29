/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * A finger or Pencil held on a scene does two things: it lifts the scene to
 * drag it, and it is the touch screen's right-click. Obsidian on a tablet sends
 * the right-click after 0.8 seconds of holding still, while the finger is still
 * down. A menu opened then lies under the finger and takes every drop. So the
 * menu waits for the finger: lifted where it pressed, the menu opens; moved, it
 * was a drag and no menu opens.
 */

import { hasDesktopFeatures } from '../../platform/nodeModules';
import { listenOnOwnerWindow } from '../../utils/pressListeners';

/** How far a pressed finger may drift and still count as holding still. The drags lift a scene at the same distance. */
const STILL_PX = 7;

interface Hold {
    pointerId: number;
    x: number;
    y: number;
    moved: boolean;
    /** Opens the menu the hold asked for, once the finger lifts. */
    menu: (() => void) | null;
    stop: () => void;
}

let hold: Hold | null = null;

function endHold(): void {
    hold?.stop();
    hold = null;
}

/** A finger or Pencil is down and has not left the spot it pressed: a drag has no drop target yet. */
export function isHoldingStill(): boolean {
    return hold !== null && !hold.moved;
}

export interface SceneHoldScope {
    register: (cb: () => void) => void;
    registerDomEvent: (el: HTMLElement, event: string, handler: (ev: Event) => void, options?: AddEventListenerOptions) => void;
}

/**
 * Obsidian on a tablet reads a quick finger move as the swipe that opens a
 * sidebar, and the sidebar then takes the drop. It leaves alone a touch that
 * starts on an element with this inline style; a style sheet rule or an
 * attribute on an SVG shape does not count. A computer has no such swipe.
 */
export function keepSwipeOffScene(group: SVGGElement): void {
    group.setCssProps({ 'touch-action': hasDesktopFeatures() ? '' : 'none' });
}

/** Follow every finger or Pencil press on the timeline, before the drags hear of it. */
export function followSceneHolds(scope: SceneHoldScope, svg: SVGSVGElement): void {
    scope.register(endHold);
    scope.registerDomEvent(svg as unknown as HTMLElement, 'pointerdown', (event: Event) => {
        const evt = event as PointerEvent;
        if (evt.pointerType === 'mouse' || evt.button !== 0) return;
        // A second finger is a pinch, or a palm during a drag: the hold asks for no menu.
        if (hold && !evt.isPrimary) {
            hold.moved = true;
            hold.menu = null;
            return;
        }
        endHold();
        const { pointerId } = evt;
        const mine = (e: PointerEvent): boolean => hold !== null && e.pointerId === pointerId;
        hold = {
            pointerId,
            x: evt.clientX,
            y: evt.clientY,
            moved: false,
            menu: null,
            stop: listenOnOwnerWindow(svg, {
                pointermove: (e) => {
                    if (!hold || !mine(e) || Math.hypot(e.clientX - hold.x, e.clientY - hold.y) < STILL_PX) return;
                    hold.moved = true;
                    hold.menu = null;
                },
                pointerup: (e) => {
                    if (!mine(e)) return;
                    const open = hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) < STILL_PX
                        ? hold.menu : null;
                    endHold();
                    open?.();
                },
                blur: endHold,
                pointercancel: (e) => { if (mine(e)) endHold(); },
            }),
        };
    }, { capture: true });
}

/**
 * Open a scene's menu now, or, while a finger holds the scene, when it lifts.
 * A finger that has already moved is dragging, and gets no menu.
 */
export function openMenuAfterHold(open: () => void): void {
    if (!hold) open();
    else if (!hold.moved) hold.menu = open;
}
