type Bounds = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

/**
 * On a tablet the system draws its own Copy menu against the selection, above
 * or below it, and over anything of ours. Dock at the foot of the pane, or at
 * its head when the passage and that menu need the foot.
 */
export function dockedBar(selection: Bounds, pane: Bounds, width: number, height: number) {
    const gap = 8;
    const systemMenu = 60;
    const x = Math.max(pane.left + gap, (pane.left + pane.right - width) / 2);
    const head = pane.top + gap;
    const foot = Math.max(head, pane.bottom - height - gap);
    const footIsClear = selection.bottom + systemMenu <= foot;
    const headIsClear = selection.top - systemMenu >= head + height;
    return { x, y: !footIsClear && headIsClear ? head : foot };
}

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
