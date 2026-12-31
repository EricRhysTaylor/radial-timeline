import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { BookProfile } from '../../types/settings';
import {
    assignSubplotColors,
    bookOwnSubplotColors,
    normalizeSubplotColorIndex,
    paintPalette,
    paletteColor,
    sharedOwnSubplotColors,
    SUBPLOT_COLOR_SLOTS,
    subplotColorCss,
    subplotColorOn,
    subplotsWearingColor,
    subplotColorValue,
    timelineOwnSubplotColors,
} from './subplotColors';
import { syncMainPlotName } from '../../utils/mainPlot';

/** Palette slot N paints #0000NN (1-based). */
const palette = Array.from({ length: SUBPLOT_COLOR_SLOTS }, (_, slot) => `#${String(slot + 1).padStart(6, '0')}`);

describe('normalizeSubplotColorIndex', () => {
    it('wraps onto the slot count in both directions and truncates fractions', () => {
        expect(normalizeSubplotColorIndex(0)).toBe(0);
        expect(normalizeSubplotColorIndex(SUBPLOT_COLOR_SLOTS)).toBe(0);
        expect(normalizeSubplotColorIndex(SUBPLOT_COLOR_SLOTS + 3)).toBe(3);
        expect(normalizeSubplotColorIndex(-1)).toBe(SUBPLOT_COLOR_SLOTS - 1);
        expect(normalizeSubplotColorIndex(5.9)).toBe(5);
    });

    it('lands non-finite input on slot 0', () => {
        expect(normalizeSubplotColorIndex(Number.NaN)).toBe(0);
        expect(normalizeSubplotColorIndex(Number.POSITIVE_INFINITY)).toBe(0);
    });
});

describe('a book’s palette', () => {
    it('gives a slot its color, wrapping past sixteen', () => {
        expect(paletteColor(palette, 2)).toBe('#000003');
        expect(paletteColor(palette, 2 + SUBPLOT_COLOR_SLOTS)).toBe('#000003');
    });

    it('throws instead of substituting a color when one is missing', () => {
        expect(() => paletteColor(palette.slice(0, 4), 4)).toThrow(/ring color 5/);
    });

    it('paints a view’s own root, so a view of another book leaves the window’s palette alone', () => {
        const set = new Map<string, string>();
        paintPalette({ style: { setProperty: (name: string, value: string) => set.set(name, value) } } as unknown as HTMLElement, palette); // SAFE: only the style is written
        expect(set.size).toBe(SUBPLOT_COLOR_SLOTS);
        expect(set.get('--rt-subplot-colors-15')).toBe('#000016');
    });
});

describe('the one subplot color rule', () => {
    const own = new Map([['Romance', '#e93147']]);

    it('gives a subplot with its own color that color, and the palette slots to the rest in ring order', () => {
        expect([...assignSubplotColors(['Main Plot', 'Romance', 'Family', 'Letters'], own, palette)]).toEqual([
            ['Main Plot', { kind: 'slot', slot: 0 }],
            ['Romance', { kind: 'own', color: '#e93147' }],
            ['Family', { kind: 'slot', slot: 1 }],
            ['Letters', { kind: 'slot', slot: 2 }],
        ]);
    });

    it('never moves another subplot off its slot when a subplot gains its own color', () => {
        const before = assignSubplotColors(['Main Plot', 'Family'], new Map(), palette);
        const after = assignSubplotColors(['Main Plot', 'Romance', 'Family'], own, palette);
        expect(after.get('Family')).toEqual(before.get('Family'));
    });

    it('never gives the main plot of the rings drawn now an own color, whatever a book calls its subplots', () => {
        // A saga whose books name their main plots differently draws ring 1 as "Main Plot"; a book's own subplot of that name keeps no color there.
        const sagaBooks = [
            { id: 'a', title: 'A', sourceFolder: 'A', mainPlotName: 'Shail', ownSubplotColors: { schemaVersion: 1 as const, colors: { 'Main Plot': '#123456', Romance: '#e93147' } } },
            { id: 'b', title: 'B', sourceFolder: 'B' },
        ];
        const settings = { books: sagaBooks, activeBookId: 'a', timelineScope: 'saga' as const };
        syncMainPlotName(settings);
        try {
            const colors = assignSubplotColors(['Main Plot', 'Romance', 'Shail'], timelineOwnSubplotColors(settings), palette);
            expect(colors.get('Main Plot')).toEqual({ kind: 'slot', slot: 0 });
            expect(colors.get('Romance')).toEqual({ kind: 'own', color: '#e93147' });
        } finally {
            syncMainPlotName({ books: [], activeBookId: undefined, timelineScope: 'book' });
        }
    });

    describe('with the palette in view', () => {
        it('never gives a ring a palette color another subplot wears as its own (the live test’s rename)', () => {
            // The Captain wears the fifth palette color as its own. After "The Assassin" became "The Killer"
            // in the scenes, The Killer and The Monk wear slots; The Monk would have landed on the fifth.
            const own = new Map([['The Assassin', '#ff8600'], ['The Captain', '#000005'], ['The Handmaid', '#f9e784'], ['The Prince', '#2ec4b6']]);
            const colors = assignSubplotColors(['Main Plot', 'The Captain', 'The Handmaid', 'The Prince', 'The Queen', 'The Jester', 'The Killer', 'The Monk'], own, palette);
            expect([...colors].filter(([, color]) => color.kind === 'slot')).toEqual([
                ['Main Plot', { kind: 'slot', slot: 0 }],
                ['The Queen', { kind: 'slot', slot: 1 }],
                ['The Jester', { kind: 'slot', slot: 2 }],
                ['The Killer', { kind: 'slot', slot: 3 }],
                // Not slot 4, The Captain's color.
                ['The Monk', { kind: 'slot', slot: 5 }],
            ]);
            const worn = [...colors.values()].map(color => color.kind === 'own' ? color.color : palette[color.slot]);
            expect(new Set(worn).size).toBe(worn.length);
        });

        it('lets an own color kept for a subplot with no scenes hold nothing', () => {
            // "The Assassin" was renamed in its scenes' properties; its color is still stored under the old name.
            const colors = assignSubplotColors(['Main Plot', 'The Killer', 'The Monk'], new Map([['The Assassin', '#000002']]), palette);
            expect(colors.get('The Killer')).toEqual({ kind: 'slot', slot: 1 });
            expect(colors.get('The Monk')).toEqual({ kind: 'slot', slot: 2 });
        });

        it('keeps the first slot for the main plot, and wraps over the free colors past them', () => {
            const own = new Map([['Romance', '#000001'], ['Letters', '#000003']]);
            const order = ['Main Plot', 'Romance', 'Letters', ...Array.from({ length: 15 }, (_, index) => `Ring ${index}`)];
            const colors = assignSubplotColors(order, own, palette);
            expect(colors.get('Main Plot')).toEqual({ kind: 'slot', slot: 0 });
            expect(colors.get('Ring 0')).toEqual({ kind: 'slot', slot: 1 });
            expect(colors.get('Ring 1')).toEqual({ kind: 'slot', slot: 3 });
            // Fourteen free slots (1, 3 to 15): the fifteenth ring wraps, still skipping the worn color.
            expect(colors.get('Ring 14')).toEqual({ kind: 'slot', slot: 1 });
        });

        it('names the subplots an own color matches: another own color, or the main plot’s first palette color', () => {
            // Romance was given the first palette color, and Letters and Storm the same color, in Settings.
            const own = new Map([['Romance', '#000001'], ['Letters', '#abcdef'], ['Storm', '#abcdef']]);
            const colors = assignSubplotColors(['Main Plot', 'Romance', 'Letters', 'Storm', 'Mara'], own, palette);
            expect(subplotsWearingColor(colors, '#000001', 'Romance', palette)).toEqual(['Main Plot']);
            expect(subplotsWearingColor(colors, '#ABCDEF', 'Letters', palette)).toEqual(['Storm']);
            // A ring on a palette slot is matched by its slot's color.
            expect(subplotsWearingColor(colors, '#000002', 'Romance', palette)).toEqual(['Mara']);
            expect(subplotsWearingColor(colors, '#123456', 'Romance', palette)).toEqual([]);
            expect(subplotsWearingColor(colors, 'red', 'Romance', palette)).toEqual([]);
        });
    });

    it('wraps the palette after sixteen slot-colored rings', () => {
        const order = Array.from({ length: 18 }, (_, i) => `Ring ${i}`);
        expect(assignSubplotColors(order, new Map(), palette).get('Ring 17')).toEqual({ kind: 'slot', slot: 1 });
    });

    it('paints an own color as it stands and a slot from its book’s palette', () => {
        expect(subplotColorCss({ kind: 'own', color: '#e93147' })).toBe('#e93147');
        expect(subplotColorCss({ kind: 'slot', slot: 3 })).toBe('var(--rt-subplot-colors-3)');
        expect(subplotColorValue({ kind: 'slot', slot: 3 }, palette)).toBe('#000004');
        expect(subplotColorValue({ kind: 'own', color: '#e93147' }, palette)).toBe('#e93147');
    });

    it('paints a scene with no subplot, or a name the rings lack, as the main plot', () => {
        const colors = assignSubplotColors(['Main Plot', 'Romance'], own, palette);
        expect(subplotColorOn(colors, undefined)).toEqual({ kind: 'slot', slot: 0 });
        expect(subplotColorOn(colors, '  ')).toEqual({ kind: 'slot', slot: 0 });
        expect(subplotColorOn(colors, 'Backdrop')).toEqual({ kind: 'slot', slot: 0 });
        expect(subplotColorOn(colors, 'Romance')).toEqual({ kind: 'own', color: '#e93147' });
    });
});

describe('which own colors a set of rings uses', () => {
    const book = (id: string, colors: Record<string, string>, mainPlotName?: string): BookProfile =>
        ({ id, title: id, sourceFolder: id, mainPlotName, ownSubplotColors: { schemaVersion: 1, colors } });

    it('reads a book’s own colors, never one for its main plot', () => {
        expect([...bookOwnSubplotColors(book('a', { Romance: '#e93147', Shail: '#123456' }, 'Shail'))]).toEqual([['Romance', '#e93147']]);
        expect(bookOwnSubplotColors(undefined).size).toBe(0);
    });

    it('keeps a color several books agree on, and leaves a disputed one on its palette slot', () => {
        const shared = sharedOwnSubplotColors([
            book('a', { Romance: '#e93147', Letters: '#00ff00' }),
            book('b', { Romance: '#e93147', Letters: '#0000ff' }),
            book('c', { Letters: '#00ff00' }),
        ]);
        expect([...shared]).toEqual([['Romance', '#e93147']]);
    });

    it('follows the timeline’s scope: the active book, or the saga’s shared colors', () => {
        const books = [book('a', { Romance: '#e93147' }), book('b', { Family: '#00ff00' })];
        expect([...timelineOwnSubplotColors({ books, activeBookId: 'b', timelineScope: 'book' })]).toEqual([['Family', '#00ff00']]);
        expect([...timelineOwnSubplotColors({ books, activeBookId: 'b', timelineScope: 'saga' })]).toEqual([['Romance', '#e93147'], ['Family', '#00ff00']]);
    });
});

describe('subplot color source guard', () => {
    const strip = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:])\/\/.*$/gm, '$1');
    const sources = (dir: string): string[] => readdirSync(resolve(process.cwd(), dir), { recursive: true, encoding: 'utf8' })
        .filter(file => file.endsWith('.ts') && !file.endsWith('.test.ts'))
        .map(file => `${dir}/${file}`);
    const files = sources('src');

    it('reads palette slots only through the resolver; the rest of the slot users color the category lens, not subplots', () => {
        // Time references draw in theme colors (2026-11-09), so the category lens no longer recolors them.
        const lens = ['src/view/TimeLineView.ts', 'src/view/interactions/TimetableLink.ts'];
        const slotUsers = files.filter(file => strip(file).includes('rt-subplot-colors-${'));
        expect(slotUsers.sort()).toEqual(['src/renderer/utils/subplotColors.ts', ...lens].sort());
        const directReads = files.filter(file => file !== 'src/renderer/utils/subplotColors.ts' && /\bpaletteColor\(/.test(strip(file)));
        expect(directReads).toEqual([]);
    });

    it('reads the act count, act labels and ring colors shared by older versions only where books get their own', () => {
        // Any other reader would show one book's acts or colors on another (issue #353).
        const shared = files.filter(file => /settings\??\.(actCount|actLabelsRaw|subplotColors)\b/.test(strip(file)));
        expect(shared).toEqual(['src/main.ts']);
        expect(strip('src/main.ts').match(/settings\.(actCount|actLabelsRaw|subplotColors)\b/g)).toEqual(['settings.subplotColors', 'settings.subplotColors']);
    });

    it('carries a subplot’s color in the rendered timeline, never a slot index readers would resolve again', () => {
        expect(files.filter(file => /data-subplot-color-index|data-color-index|data-subplot-idx|colorIndexBySubplot/.test(strip(file)))).toEqual([]);
    });
});
