type Bounds = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

/** Prefer the space above the whole passage so the next line stays readable. */
export function passageBar(selection: Bounds, pane: Bounds, width: number, height: number) {
    const gap = 8;
    const center = (selection.left + selection.right - width) / 2;
    const x = Math.max(pane.left + gap, Math.min(center, pane.right - width - gap));
    const above = selection.top - height - gap;
    const below = selection.bottom + gap;
    const min = pane.top + gap;
    const max = pane.bottom - height - gap;
    // A long selection may fill the pane. Use the edge with more free space.
    const y = above >= min ? above : below <= max ? below : min - above < below - max ? min : max;
    return { x, y: Math.max(min, Math.min(y, max)) };
}
