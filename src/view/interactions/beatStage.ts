/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/** An item on the timeline's outer ring, in book order. */
export interface RingItem {
    kind: 'Scene' | 'Beat';
    path: string;
    act: number;
}

/**
 * The scenes in a beat's stage. A beat is a moment in the scene just before its marker (its own
 * scene; Save the Cat: "a beat = moment"), and its stage runs from that scene up to, but not
 * including, the next beat's own scene. The last beat's stage runs to the end of the book.
 * A beat with no preceding scene in its act has no scene or stage of its own.
 */
export function beatStagePaths(ring: readonly RingItem[], beatPath: string): string[] {
    const start = ring.findIndex(item => item.kind === 'Beat' && item.path === beatPath);
    if (start < 0) return [];
    const own = ring.slice(0, start).reverse().find(item => item.kind === 'Scene');
    if (!own || own.act !== ring[start].act) return [];

    let scene = own;
    const following: string[] = [];
    for (const item of ring.slice(start + 1)) {
        if (item.kind === 'Scene') {
            scene = item;
            following.push(scene.path);
        } else if (scene.act === item.act) {
            // Keep this beat's own scene even if the next beat shares it.
            following.pop();
            break;
        }
    }
    return [own.path, ...following];
}
