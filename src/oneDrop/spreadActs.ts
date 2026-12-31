/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Scenes divided into acts. Community's drop page follows the same rules
 * (evenActs in its lib/drop/book.ts), so one book spreads the same in both.
 */

/** The same length in each act, the same number of scenes, or a first and last act half as long as the others. */
export type Spread = 'length' | 'scenes' | 'middle';
export const SPREADS: readonly Spread[] = ['length', 'scenes', 'middle'];

/** The act of each scene, in reading order. An act starts at a chapter where the book has enough chapters. */
export function spreadActs(scenes: ReadonlyArray<{ words: number; chapter: string }>, actCount: number, spread: Spread): number[] {
    const sizes = scenes.map(scene => spread === 'scenes' ? 1 : Math.max(scene.words, 1));
    const total = sizes.reduce((sum, size) => sum + size, 0);
    // The same title again carries on its chapter, as it does everywhere in the plugin.
    let chapter = '';
    const chapterStarts = scenes.flatMap((scene, index) => {
        if (!scene.chapter || scene.chapter === chapter) return [];
        chapter = scene.chapter;
        return index > 0 ? [index] : [];
    });
    const places = chapterStarts.length + 1 >= actCount ? chapterStarts : scenes.map((_, index) => index).slice(1);
    const before = sizes.map(() => 0);
    for (let index = 1; index < sizes.length; index++) before[index] = before[index - 1] + sizes[index - 1];

    const starts = new Set<number>();
    for (let act = 1; act < actCount; act++) {
        const goal = total * (spread === 'middle' && actCount > 2 ? (act - 0.5) / (actCount - 1) : act / actCount);
        let best: number | null = null;
        for (const place of places) {
            if (!starts.has(place) && (best === null || Math.abs(before[place] - goal) < Math.abs(before[best] - goal))) best = place;
        }
        if (best !== null) starts.add(best);
    }
    let act = 1;
    return scenes.map((_, index) => starts.has(index) ? ++act : act);
}
