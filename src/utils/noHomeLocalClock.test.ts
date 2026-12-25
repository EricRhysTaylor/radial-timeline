/*
 * A book with no Home time zone shows each scene on its own clock (Eric,
 * 2026-12-11: "local only"). Devin Newby's Minneapolis and Rome scenes, read
 * with and without a home. The hover, the Writing Studio and the placement
 * window are checked through calls that existed before, so they fail on the
 * code from before, when a Rome scene in a book with no home showed a UTC
 * "home" time.
 */
import { describe, expect, it } from 'vitest';
import type { App } from 'obsidian';
import { makeFile } from '../../tests/helpers/obsidianFixtures';
import { SceneDataService } from '../services/SceneDataService';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { sortScenesChronologically } from './sceneHelpers';
import { sceneClocks } from '../synopsis/sceneDetails';
import { buildStudioBook } from '../writingStudio/studioModel';
import { resolvePlacementNeighbors } from '../chronologue/placement/resolveNeighbors';
import { homeDateToSceneWhen, placementDateFromShown, shownPlacementDate, showsHomeClock } from './sceneClock';
import { generateCandidates } from '../chronologue/placement/generateCandidates';
import type { PlacementInterval } from '../chronologue/placement/types';
import type { TimelineItem } from '../types';

/** A book in `Book/` whose notes are the given frontmatter, keyed by path. */
function bookService(notes: Record<string, Record<string, unknown>>, homeTimeZone?: string): SceneDataService {
    const files = Object.keys(notes).map(path => makeFile(path));
    const app = {
        vault: { getMarkdownFiles: () => files },
        metadataCache: {
            getFileCache: (file: { path: string }) => ({ frontmatter: notes[file.path] }),
            getFirstLinkpathDest: (link: string) => files.find(file => file.basename === link) ?? null,
        },
    } as unknown as App; // SAFE: the reader uses only these vault and metadata calls
    return new SceneDataService(app, {
        ...DEFAULT_SETTINGS,
        sourcePath: 'Book',
        books: [{ id: 'book', title: 'Book', sourceFolder: 'Book', ...(homeTimeZone ? { homeTimeZone } : {}) }],
        activeBookId: 'book',
    });
}

const scene = (fields: Record<string, unknown>) => ({ Class: 'Scene', Act: 1, Subplot: 'Main Plot', ...fields });

const DEVIN = {
    'Book/13 Lake call.md': scene({ When: '2025-12-09 15:00' }),
    'Book/14 The Villa.md': scene({ When: '2025-12-09 22:15', 'Time zone': 'Europe/Rome' }),
    'Book/15 The Call Back.md': scene({ When: '2025-12-09 15:30' }),
};

async function scenesOf(homeTimeZone?: string): Promise<TimelineItem[]> {
    const items = await bookService(DEVIN, homeTimeZone).getSceneData();
    return sortScenesChronologically(items.filter(item => item.itemType === 'Scene'));
}

const villaOf = (scenes: TimelineItem[]) => scenes.find(item => item.title === '14 The Villa')!;
const clockOf = (date: Date | null | undefined) => date ? [date.getHours(), date.getMinutes()] : null;

describe('a book with no Setting time zone: scene clocks only', () => {
    it('hovers The Villa on its own clock alone, with no Setting time', async () => {
        const villa = villaOf(await scenesOf());
        expect(sceneClocks(villa).map(row => row.text)).toEqual(['Tue Dec 9, 2025 @ 10:15PM · Rome']);
    });

    it('shows The Villa at 10:15 PM in the Writing Studio', async () => {
        const book = buildStudioBook(await scenesOf());
        const villa = book.scenes.find(item => item.title === '14 The Villa')!;
        expect(clockOf(villa.when)).toEqual([22, 15]);
    });

    it('names a neighbour by its own clock when placing a scene beside it', async () => {
        const scenes = await scenesOf();
        // Scenes 13 and 15 are on the floating clock and The Villa reads 21:15 UTC: order 13, 15, 14.
        expect(scenes.map(item => item.title)).toEqual(['13 Lake call', '15 The Call Back', '14 The Villa']);
        const result = resolvePlacementNeighbors(scenes, 'Book/13 Lake call.md', 'Book/14 The Villa.md');
        if (result.kind !== 'ok') throw new Error(`expected an interval, got ${result.kind}`);
        expect(result.interval.upperNeighbor?.title).toBe('14 The Villa');
        expect(clockOf(result.interval.upperNeighbor?.shownWhen)).toEqual([22, 15]);
    });

    it('hides the TZ control: no scene has a Setting clock to compare', async () => {
        const scenes = await scenesOf();
        expect(villaOf(scenes).clock?.away).toBe(true);
        expect(scenes.some(item => showsHomeClock(item.clock))).toBe(false);
    });

    it('shows and reads placement times on the dropped scene\'s own clock', async () => {
        const villa = villaOf(await scenesOf());
        const ringTime = villa.when!; // 21:15 on the floating clock the ring is spaced on
        const shown = shownPlacementDate(ringTime, villa.readsOn);
        expect(clockOf(shown)).toEqual([22, 15]);
        expect(placementDateFromShown(shown, villa.readsOn).getTime()).toBe(ringTime.getTime());
    });
});

describe('dragging The Villa into July in a book with no Setting time zone', () => {
    it('offers "same time" at 10:15 PM in Rome, the time the author sees', async () => {
        const villa = villaOf(await scenesOf());
        const july: PlacementInterval = {
            lowerMs: new Date(2025, 6, 1, 0, 0).getTime(),
            upperMs: new Date(2025, 6, 8, 0, 0).getTime(),
            lowerNeighbor: null,
            upperNeighbor: null,
        };
        const keep = generateCandidates(july, villa.when!, null, villa.readsOn).find(c => c.id === 'keep-time')!;
        // What the drag writes into the scene: Rome is UTC+2 in July, so the ring time differs from December's.
        expect(clockOf(homeDateToSceneWhen(keep.when, villa.readsOn))).toEqual([22, 15]);
    });
});

describe('a book with a Setting time zone keeps both clocks', () => {
    it('hovers The Villa with Rome and the setting, shows the Setting time in the Studio, and shows TZ', async () => {
        const scenes = await scenesOf('America/Chicago');
        const villa = villaOf(scenes);
        expect(sceneClocks(villa).map(row => row.text)).toEqual(['Tue Dec 9, 2025 @ 10:15PM · Rome', 'Tue Dec 9, 2025 @ 3:15PM · Chicago']);
        const studio = buildStudioBook(scenes).scenes.find(item => item.title === '14 The Villa')!;
        expect(clockOf(studio.when)).toEqual([15, 15]);
        expect(scenes.some(item => showsHomeClock(item.clock))).toBe(true);
        expect(clockOf(shownPlacementDate(villa.when!, villa.readsOn))).toEqual([15, 15]);
    });
});
