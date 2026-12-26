/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import type { BeatKind } from '../../utils/beatsSystems';

/** An item on the timeline's outer ring, in book order. A beat carries its kind. */
export type RingItem =
    | { kind: 'Scene'; path: string }
    | { kind: 'Beat'; path: string; beatKind: BeatKind };

/**
 * The scenes a beat lights on hover. A beat's own scene is the one just before its note (a beat
 * is a moment in the scene it follows). Then, as on the Save the Cat beat sheet (Eric, 2026-11-28):
 * - a moment (one placement point, such as Catalyst at 10%) lights only its own scene;
 * - a run (a placement range, such as Debate at 10-20%) lights its own scene and every scene up
 *   to the next run's own scene. Moments inside it, such as Theme Stated inside Setup, don't end
 *   it, and neither do acts. The last run goes to the end of the book. A run with no scene before
 *   it starts with the scenes after it.
 */
export function beatStagePaths(ring: readonly RingItem[], beatPath: string): string[] {
    const start = ring.findIndex(item => item.kind === 'Beat' && item.path === beatPath);
    if (start < 0) return [];
    const beat = ring[start];
    const own = ring.slice(0, start).reverse().find(item => item.kind === 'Scene');
    if (beat.kind === 'Beat' && beat.beatKind === 'moment') return own ? [own.path] : [];

    const following: string[] = [];
    for (const item of ring.slice(start + 1)) {
        if (item.kind === 'Scene') {
            following.push(item.path);
        } else if (item.beatKind === 'run') {
            // The scene just before the next run is that run's own scene. This beat's own
            // scene is not in `following`, so it stays even when the next run shares it.
            following.pop();
            break;
        }
    }
    return own ? [own.path, ...following] : following;
}
