/*
 * Radial Timeline Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Subplot colors: the one place a subplot's color is decided.
 *
 * A subplot wears its own color when its book gives it one (a subplot created
 * from a Canvas card color keeps that card's color; see
 * utils/ownSubplotColors). Every other subplot wears a slot of its book's
 * palette (utils/bookSetup), painted through `--rt-subplot-colors-N`,
 * and the slots go, in ring order, to the subplots without a color of their
 * own. Everything that paints a subplot — rings, labels, the key, Timetable,
 * Panels, Outline, Canvas cards — reads its color from here.
 */

import type { BookProfile, RadialTimelineSettings } from '../../types/settings';
import { getActiveBook, getSagaBooks, getTimelineScope } from '../../utils/books';
import { getBookMainPlotName, getMainPlotName } from '../../utils/mainPlot';
import { normalizeOwnSubplotColor, ownSubplotColorEntries } from '../../utils/ownSubplotColors';
import { cssColorToHex } from '../../utils/colour';

export const SUBPLOT_COLOR_SLOTS = 16;

/** Dispatched on each open window when the palette or a subplot's own color changes; Canvas cards repaint. */
export const SUBPLOT_COLORS_CHANGED_EVENT = 'rt-subplot-colors-changed';

/** Wrap any integer onto the colour slots; non-finite input lands on slot 0. */
export function normalizeSubplotColorIndex(index: number): number {
    if (!Number.isFinite(index)) return 0;
    return ((Math.trunc(index) % SUBPLOT_COLOR_SLOTS) + SUBPLOT_COLOR_SLOTS) % SUBPLOT_COLOR_SLOTS;
}

/** A book's 16 subplot ring colors, slot by slot, as Settings shows them (utils/bookSetup). */
export type SubplotPalette = readonly string[];

/** One slot's color in a palette. */
export function paletteColor(palette: SubplotPalette, index: number): string {
    const color = palette[normalizeSubplotColorIndex(index)];
    if (!color) throw new Error(`Subplot ring color ${normalizeSubplotColorIndex(index) + 1} is missing from this palette.`);
    return color;
}

/**
 * Give a view its book's palette. The window wears the active book's
 * (ThemeService); a view that can show another book sets that book's on its
 * own root, and everything inside it that paints a slot follows.
 */
export function paintPalette(root: HTMLElement, palette: SubplotPalette): void {
    for (let slot = 0; slot < SUBPLOT_COLOR_SLOTS; slot++) root.style.setProperty(`--rt-subplot-colors-${slot}`, paletteColor(palette, slot));
}

/** The subplots on a set of rings that wear their own color: name → `#rrggbb`. */
export type OwnSubplotColors = ReadonlyMap<string, string>;

/** How one subplot is painted: its own color, or a palette slot. Both are ordinary states. */
export type SubplotColor =
    | { kind: 'own'; color: string }
    | { kind: 'slot'; slot: number };

/**
 * Every subplot's color, for subplots in ring order (outermost first). A
 * subplot with its own color wears it; the palette slots go, in ring order,
 * to the subplots without one. Giving a subplot its own color therefore never
 * repaints another subplot, and a slot whose color a subplot on these rings
 * wears as its own goes to no other subplot, so no two subplots share a
 * color while the palette has colors left. An own color kept for a subplot
 * with no scenes here holds nothing. The main plot of the rings drawn now (a
 * book's, or the saga's) always wears a palette slot, whatever color a book
 * gives a subplot of that name, and the first slot when it leads the rings.
 */
export function assignSubplotColors(order: readonly string[], own: OwnSubplotColors, palette: SubplotPalette): Map<string, SubplotColor> {
    const colors = new Map<string, SubplotColor>();
    const mainPlot = getMainPlotName();
    const worn = new Set(order.filter(subplot => subplot !== mainPlot && own.has(subplot)).map(subplot => own.get(subplot)!)); // SAFE: has() checked just before
    const wornSlot = (slot: number): boolean => { const hex = normalizeOwnSubplotColor(palette[slot]); return !!hex && worn.has(hex); };
    let next = 0;
    const takeSlot = (): number => {
        for (let tried = 0; tried < SUBPLOT_COLOR_SLOTS; tried++) {
            const slot = normalizeSubplotColorIndex(next++);
            if (!wornSlot(slot)) return slot;
        }
        // Every palette color is worn as an own color: rings repeat colors, as they do past sixteen.
        return normalizeSubplotColorIndex(next++);
    };
    for (const subplot of order) {
        if (colors.has(subplot)) continue;
        const color = subplot === mainPlot ? undefined : own.get(subplot);
        if (color !== undefined) { colors.set(subplot, { kind: 'own', color }); continue; }
        // Ring 1's main plot keeps the first slot.
        const slot = subplot === mainPlot && next === 0 ? normalizeSubplotColorIndex(next++) : takeSlot();
        colors.set(subplot, { kind: 'slot', slot });
    }
    return colors;
}

/**
 * The other subplots on these rings that wear this color (`#rrggbb`), in ring
 * order. Two own colors can match, and so can an own color and the first
 * palette color, which the main plot keeps whatever own colors match it. Both
 * are the author's choices, so they stand; Settings names the match beside
 * the own color instead.
 */
export function subplotsWearingColor(colors: ReadonlyMap<string, SubplotColor>, hex: string, except: string, palette: SubplotPalette): string[] {
    const target = normalizeOwnSubplotColor(hex);
    if (!target) return [];
    return [...colors].filter(([name, color]) => name !== except && normalizeOwnSubplotColor(subplotColorValue(color, palette)) === target).map(([name]) => name);
}

/**
 * CSS to paint with inside a view that wears its book's palette. A slot reads
 * the palette variable, so it follows palette edits live.
 */
export function subplotColorCss(color: SubplotColor): string {
    return color.kind === 'own' ? color.color : `var(--rt-subplot-colors-${color.slot})`;
}

/** The concrete color, for SVG attributes, exports, and surfaces that hold several books, such as a Canvas. */
export function subplotColorValue(color: SubplotColor, palette: SubplotPalette): string {
    return color.kind === 'own' ? color.color : paletteColor(palette, color.slot);
}

/**
 * The color as lower-case `#rrggbb`, the form Canvas cards store and colors
 * are compared in. A palette color that is not an opaque color is a setup
 * fault and throws.
 */
export function subplotColorHex(doc: Document, color: SubplotColor, palette: SubplotPalette): string {
    if (color.kind === 'own') return color.color;
    const value = paletteColor(palette, color.slot);
    const hex = cssColorToHex(doc, value);
    if (!hex) throw new Error(`Palette color ${color.slot + 1} ("${value}") is not an opaque color.`);
    return hex;
}

/**
 * The color a scene's subplot paints with on a timeline's rings. A scene with
 * no subplot belongs to the main plot; a name the rings don't hold (a
 * backdrop, or a book whose main plot has no scenes yet) paints as the main
 * plot does, which always holds the first palette slot.
 */
export function subplotColorOn(colors: ReadonlyMap<string, SubplotColor>, subplot: string | undefined): SubplotColor {
    const name = subplot && subplot.trim().length > 0 ? subplot : getMainPlotName();
    return colors.get(name) ?? colors.get(getMainPlotName()) ?? { kind: 'slot', slot: 0 }; // SAFE: the main plot owns ring 1 and palette slot 1 even before it has a scene
}

/**
 * A book's subplots that wear their own color. Its main plot never does: ring
 * 1 always wears the first palette slot.
 */
export function bookOwnSubplotColors(book: Pick<BookProfile, 'ownSubplotColors' | 'mainPlotName'> | null | undefined): Map<string, string> {
    const mainPlot = getBookMainPlotName(book);
    return new Map(ownSubplotColorEntries(book).filter(([name]) => name !== mainPlot));
}

/**
 * Several books drawn as one set of rings (the saga timeline, a Timetable
 * over several books): a subplot wears its own color when every book that
 * gives it one agrees on it. Books that disagree leave it on its palette slot.
 */
export function sharedOwnSubplotColors(books: readonly BookProfile[]): Map<string, string> {
    const shared = new Map<string, string>();
    const disputed = new Set<string>();
    for (const book of books) {
        for (const [name, color] of bookOwnSubplotColors(book)) {
            if (disputed.has(name)) continue;
            const agreed = shared.get(name);
            if (agreed === undefined) shared.set(name, color);
            else if (agreed !== color) { shared.delete(name); disputed.add(name); }
        }
    }
    return shared;
}

/** The own colors on the timeline as it is scoped now: the active book's, or the saga's shared ones. */
export function timelineOwnSubplotColors(settings: Pick<RadialTimelineSettings, 'books' | 'activeBookId' | 'timelineScope'>): Map<string, string> {
    if (getTimelineScope(settings) === 'saga') return sharedOwnSubplotColors(getSagaBooks(settings));
    return bookOwnSubplotColors(getActiveBook(settings));
}
