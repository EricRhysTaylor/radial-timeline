/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/** Long enough to cross the gap between two rings, too short to notice when the pointer stops in one. */
const GAP_MS = 80;

/**
 * Lighting and fading the wheel restyles all of it, twice for every gap the
 * pointer crosses between two scenes. A leave into the wheel's own gaps waits
 * a moment for the next scene; any other leave runs at once.
 */
export class HoverLeave {
    private timer: number | null = null;

    constructor(private readonly svg: SVGSVGElement, private readonly leave: () => void) {}

    from(relatedTarget: Element | null): void {
        this.cancel();
        const win = this.svg.ownerDocument?.defaultView;
        if (!win || !relatedTarget || !this.svg.contains(relatedTarget)) {
            this.leave();
            return;
        }
        this.timer = win.setTimeout(() => {
            this.timer = null;
            this.leave();
        }, GAP_MS);
    }

    cancel(): void {
        if (this.timer === null) return;
        this.svg.ownerDocument.defaultView?.clearTimeout(this.timer);
        this.timer = null;
    }
}
