/*
 * Alt in the Timetable shows each When on the planetary calendar. It names the
 * same date and time as Scene details, in any book's time zone.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../tests/mocks/obsidian.ts', async importOriginal => {
    const actual = await importOriginal<Record<string, unknown>>();
    const classes = ['BasesView', 'ButtonComponent', 'ColorComponent', 'DataAdapter', 'ExtraButtonComponent', 'Keymap', 'MarkdownRenderChild', 'MetadataCache', 'SliderComponent', 'TextAreaComponent', 'TextComponent', 'ToggleComponent', 'WorkspaceLeaf'];
    const functions = ['addIcon', 'arrayBufferToBase64', 'debounce', 'getIcon', 'getIconIds', 'parsePropertyId', 'requireApiVersion'];
    return {
        ...Object.fromEntries(classes.map(name => [name, class {}])),
        ...Object.fromEntries(functions.map(name => [name, () => undefined])),
        editorInfoField: {},
        ...actual,
    };
});
vi.mock('../utils/tooltip', async importOriginal => ({ ...await importOriginal<typeof import('../utils/tooltip')>(), tooltip: vi.fn() }));

import { TimetableView } from './TimetableView';
import { planetaryParts } from '../synopsis/sceneDetails';
import type { TimelineItem } from '../types';
import { createMarsPlanetaryProfile } from '../utils/planetaryMars';
import { convertFromEarth } from '../utils/planetaryTime';
import { storyTime, withDayDividers } from './timetableModel';
import { homeClockForFolder, readNoteTiming } from '../utils/sceneTiming';

const WHEN = '1977-07-20 14:15';

describe('Timetable on the planetary calendar', () => {
    // No Home time zone at all, and zones on both sides of any computer's own.
    it.each([undefined, 'Asia/Tokyo', 'America/Los_Angeles'])('shows the date and time Scene details shows (Home time zone: %s)', homeTimeZone => {
        const mars = createMarsPlanetaryProfile();
        const settings = { books: [{ id: 'b', title: 'Book', sourceFolder: 'Book', homeTimeZone }], planetaryProfiles: [mars] };
        const frontmatter = { Class: 'Scene', When: WHEN };
        const view = Object.assign(Object.create(TimetableView.prototype) as object, { plugin: { settings }, app: {} }) as unknown as {
            renderWhenCell(cell: unknown, item: unknown, name: string, cells: unknown): void;
        }; // SAFE: the real cell with only the settings it reads
        const shown: string[] = [];
        const cell = { addClass: () => undefined, createSpan: ({ text }: { text?: string }) => { if (text) shown.push(text); return {}; } };
        view.renderWhenCell(cell, { row: { path: 'Book/1 Landing.md' }, frontmatter, entry: { file: {} } }, 'When', {
            mode: { chronologue: { dayClock: new Map(), profile: mars } }, whenYear: null, durationInWhen: false,
        });

        const timing = readNoteTiming(frontmatter, [], homeClockForFolder(settings as never, 'Book')); // SAFE: only the book and the worlds are read
        const details = planetaryParts({ when: timing.when, moment: timing.clock?.moment, clock: timing.clock } as TimelineItem, mars);
        const clock = /\d{2}:\d{2}$/.exec(details!.date)![0];
        expect(shown).toHaveLength(1);
        expect(shown[0]).toContain(clock);
    });

    it('names the day by its first row\'s own moment when the clocks go back', () => {
        const mars = createMarsPlanetaryProfile();
        const settings = { books: [{ id: 'b', title: 'Book', sourceFolder: 'Book', homeTimeZone: 'America/Chicago' }] };
        const view = Object.create(TimetableView.prototype) as unknown as {
            dayHeading(line: unknown, profile: unknown): string;
        }; // SAFE: the heading reads only its arguments
        // The second 1:30 AM of that night in Chicago.
        const timing = storyTime(readNoteTiming({ Class: 'Scene', When: '2025-11-02 08:30', 'Time zone': 'Europe/Rome' }, [], homeClockForFolder(settings as never, 'Book'))); // SAFE: only the book is read
        const [heading] = withDayDividers([{ row: {} as never, ...timing }]); // SAFE: the divider never reads the row
        const shown = convertFromEarth(new Date(Date.UTC(2025, 10, 2, 7, 30)), mars)!.formatted;
        expect(view.dayHeading(heading, mars)).toBe(shown);
        expect(convertFromEarth(new Date(Date.UTC(2025, 10, 2, 6, 30)), mars)!.formatted).not.toBe(shown);
    });
});
