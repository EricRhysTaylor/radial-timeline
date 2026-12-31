/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */
import { ERT_DATA } from '../ui/classes';

/** Long enough for the click that took the author out of the field to land on its button before the redraw. */
const AFTER_LEAVING_MS = 300;
const NOT_TEXT = new Set(['checkbox', 'radio', 'range', 'color', 'button', 'submit']);

/** Redraws that wait, by their first panel. A later one takes the earlier one's place. */
const waiting = new WeakMap<HTMLElement, () => void>();

function isTypingIn(panel: HTMLElement): boolean {
    const field = panel.ownerDocument.activeElement;
    if (!field || !panel.contains(field)) return false;
    return field.tagName === 'TEXTAREA' || (field.tagName === 'INPUT' && !NOT_TEXT.has((field as HTMLInputElement).type)); // SAFE: tagName says it is an input
}

/** Text a button beside the field saves (a new beat, a connection code) is still only in the field. */
function holdsDraft(panel: HTMLElement): boolean {
    return Array.from(panel.querySelectorAll<HTMLInputElement>(`[${ERT_DATA.DRAFT}]`)).some(field => field.value.trim() !== '');
}

/**
 * Draw Settings panels again, unless the author is typing in one of them: a redraw replaces the field, and the next
 * letters go nowhere. Then it waits until they have left the field. `hasUnsaved` names other text the panels hold.
 */
export function redrawAfterTyping(panels: readonly HTMLElement[], redraw: () => void, hasUnsaved: () => boolean = () => false): void {
    const [first] = panels;
    const busy = () => panels.some(panel => isTypingIn(panel) || holdsDraft(panel)) || hasUnsaved();
    if (!busy()) {
        waiting.delete(first);
        redraw();
        return;
    }
    const alreadyWaiting = waiting.has(first);
    waiting.set(first, redraw);
    if (alreadyWaiting) return;
    const left = (): void => {
        window.setTimeout(() => {
            const next = waiting.get(first);
            if (next && first.isConnected && busy()) return;
            panels.forEach(panel => panel.removeEventListener('focusout', left));
            waiting.delete(first);
            if (next && first.isConnected) next();
        }, AFTER_LEAVING_MS);
    };
    panels.forEach(panel => panel.addEventListener('focusout', left)); // SAFE: removed once the redraw runs or the panel is gone; it lives no longer than the panel
}
