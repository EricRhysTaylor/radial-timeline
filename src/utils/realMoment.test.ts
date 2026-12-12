/*
 * The real-moment model, read the way an author's book is read: Devin Newby's
 * Minneapolis and Rome scenes (Community request 8deeb920), a spring-forward
 * night, and a Time zone that names no zone. Only calls that existed before
 * time zones, so each test runs, and fails, on the code from before.
 * Design: Command Center/Agent Runs/2026-12-11 Time zones and worlds - design.md.
 */
import { describe, expect, it } from 'vitest';
import type { App } from 'obsidian';
import { makeFile } from '../../tests/helpers/obsidianFixtures';
import { SceneDataService } from '../services/SceneDataService';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { sortScenesChronologically } from './sceneHelpers';
import { detectSceneOverlaps } from './date';

const HOUR = 3600000;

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

describe('Devin\'s example: scenes in Minneapolis and Rome', () => {
    it('orders 3:00 PM Minneapolis, 10:15 PM Rome, 3:30 PM Minneapolis as 13, 14, 15', async () => {
        const service = bookService({
            'Book/13 Lake call.md': scene({ When: '2025-12-09 15:00' }),
            'Book/14 The Villa.md': scene({ When: '2025-12-09 22:15', 'Time zone': 'Europe/Rome' }),
            'Book/15 The Call Back.md': scene({ When: '2025-12-09 15:30' }),
        }, 'America/Chicago');
        const scenes = (await service.getSceneData()).filter(item => item.itemType === 'Scene');

        expect(sortScenesChronologically(scenes).map(item => item.title)).toEqual(['13 Lake call', '14 The Villa', '15 The Call Back']);

        // The Rome scene's labels read the home clock (3:15 PM) unless the local clock is asked for (10:15 PM).
        const villa = scenes.find(item => item.title === '14 The Villa')!;
        expect([villa.when!.getHours(), villa.when!.getMinutes()]).toEqual([15, 15]);
        expect([villa.clock!.local.getHours(), villa.clock!.local.getMinutes()]).toEqual([22, 15]);
        expect(villa.clock).toMatchObject({ source: 'scene', away: true });
        expect(scenes.find(item => item.title === '13 Lake call')!.clock).toMatchObject({ source: 'home', away: false });
    });

    it('reads a scene\'s zone from its first Place note that has one', async () => {
        const service = bookService({
            'Book/13 Lake call.md': scene({ When: '2025-12-09 15:00' }),
            'Book/14 The Villa.md': scene({ When: '2025-12-09 22:15', Place: ['[[Cabin]]', '[[Rome]]'] }),
            'Book/15 The Call Back.md': scene({ When: '2025-12-09 15:30' }),
            'Places/Cabin.md': { Class: 'Place' },
            'Places/Rome.md': { Class: 'Place', 'Time zone': 'Europe/Rome' },
        }, 'America/Chicago');
        const scenes = (await service.getSceneData()).filter(item => item.itemType === 'Scene');

        expect(sortScenesChronologically(scenes).map(item => item.title)).toEqual(['13 Lake call', '14 The Villa', '15 The Call Back']);
        expect(scenes.find(item => item.title === '14 The Villa')!.clock).toMatchObject({ source: 'place', placeName: 'Rome', away: true });
    });

    it('leaves a scene unplaced, with the reason, when its Time zone names no zone', async () => {
        const service = bookService({ 'Book/14 The Villa.md': scene({ When: '2025-12-09 22:15', 'Time zone': 'CST' }) }, 'America/Chicago');
        const [villa] = (await service.getSceneData()).filter(item => item.itemType === 'Scene');

        expect(villa.when).toBeUndefined();
        expect(villa.timeZoneProblem).toEqual({ problem: 'unknown-zone', text: 'CST', source: 'scene' });
    });
});

describe('daylight saving', () => {
    // On 2024-03-10 US clocks jump from 2:00 to 3:00 AM.
    it('counts real time across a spring-forward night in the book\'s home zone', async () => {
        const service = bookService({
            'Book/1 Late.md': scene({ When: '2024-03-10 01:00', Duration: '3 hours' }),
            'Book/2 Dawn.md': scene({ When: '2024-03-10 04:00' }),
        }, 'America/Chicago');
        const [late, dawn] = sortScenesChronologically((await service.getSceneData()).filter(item => item.itemType === 'Scene'));

        // 1:00 AM to 4:00 AM on that night is two real hours, so a three-hour scene runs into the next.
        expect(dawn.moment! - late.moment!).toBe(2 * HOUR);
        expect(detectSceneOverlaps([late, dawn])).toEqual(new Set([0]));
    });

    it('never takes daylight saving from the author\'s computer in a book with no home zone', async () => {
        const service = bookService({
            'Book/1 Late.md': scene({ When: '2024-03-10 01:00', Duration: '3 hours' }),
            'Book/2 Dawn.md': scene({ When: '2024-03-10 04:00' }),
        });
        const [late, dawn] = sortScenesChronologically((await service.getSceneData()).filter(item => item.itemType === 'Scene'));

        // The clock as written: 1:00 AM to 4:00 AM is three hours on any computer,
        // so a three-hour scene ends as the next begins.
        expect(detectSceneOverlaps([late, dawn])).toEqual(new Set());
        expect(dawn.moment! - late.moment!).toBe(3 * HOUR);
    });
});
