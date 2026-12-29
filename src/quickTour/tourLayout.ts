/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

export interface Box { left: number; top: number; width: number; height: number }

function clamp(value: number, low: number, high: number): number {
    return Math.min(Math.max(low, value), Math.max(low, high));
}

export function intersection(a: Box, b: Box): Box {
    const left = Math.max(a.left, b.left);
    const top = Math.max(a.top, b.top);
    return {
        left, top,
        width: Math.max(0, Math.min(a.left + a.width, b.left + b.width) - left),
        height: Math.max(0, Math.min(a.top + a.height, b.top + b.height) - top)
    };
}

/** Reserve both the button and its open key when placing the tour card. */
export function enclosingBox(a: Box, b: Box): Box {
    const left = Math.min(a.left, b.left);
    const top = Math.min(a.top, b.top);
    return {
        left, top,
        width: Math.max(a.left + a.width, b.left + b.width) - left,
        height: Math.max(a.top + a.height, b.top + b.height) - top
    };
}

/** Favour a vertical arrow. With a tiny split, leave room for scrolling the card. */
export function placeCard(pane: Box, anchor: Box, width: number, height: number) {
    const right = pane.left + pane.width;
    const bottom = pane.top + pane.height;
    const cx = anchor.left + anchor.width / 2;
    const cy = anchor.top + anchor.height / 2;
    const gap = 21;
    const below = bottom - anchor.top - anchor.height - gap;
    const above = anchor.top - pane.top - gap;
    const horizontal = Math.max(below, above) < height;
    const leftRoom = anchor.left - pane.left - gap;
    const rightRoom = right - anchor.left - anchor.width - gap;
    if (horizontal && Math.max(leftRoom, rightRoom) >= width) {
        const top = clamp(cy - height / 2, pane.top, bottom - height);
        return {
            top, left: leftRoom > rightRoom ? anchor.left - gap - width : anchor.left + anchor.width + gap,
            edge: leftRoom > rightRoom ? 'right' : 'left',
            tip: clamp(cy - top, 15, height - 15), maxHeight: pane.height
        };
    }
    const left = clamp(cx - width / 2, pane.left, right - width);
    const under = below >= height || below >= above;
    const space = under ? below : above;
    // Very large targets can occupy the whole pane. Overlay one end in that case.
    const maxHeight = Math.min(pane.height, Math.max(154, space));
    const h = Math.min(height, maxHeight);
    return {
        top: clamp(under ? anchor.top + anchor.height + gap : anchor.top - gap - h, pane.top, bottom - h),
        left, edge: under ? 'top' : 'bottom', tip: clamp(cx - left, 15, width - 15), maxHeight
    };
}
