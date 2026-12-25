import { describe, expect, it } from 'vitest';
import { sceneTimeNotice } from './SynopsisManager';
import type { TimelineItem } from './types';

function item(title: string, overrides: Partial<TimelineItem> = {}): TimelineItem {
    return { title, date: '', path: `Book/${title}.md`, status: 'Complete', ...overrides };
}

const message = (scene: TimelineItem, context: TimelineItem[]) => sceneTimeNotice(scene, context)?.message;

describe('undated scene hover explanation', () => {
    it('names the preceding anchor across several undated scenes without recommending its date', () => {
        const anchor = item('1 Arrival', { when: new Date(2026, 0, 20) });
        const gap = item('2 Transition', { missingWhen: true });
        const target = item('3 Discovery', { missingWhen: true });
        const text = message(target, [target, gap, anchor]);
        expect(text).toContain('follows 1 Arrival in narrative order');
        expect(text).not.toContain('Try');
    });

    it('explains placement before the first narrative anchor', () => {
        const target = item('1 Opening', { missingWhen: true });
        expect(message(target, [target, item('2 Arrival', { when: new Date(2026, 0, 20) })])).toContain('precedes 2 Arrival');
    });

    it('leaves an entirely undated book in narrative order and keeps Todo quiet', () => {
        const target = item('1 Opening', { missingWhen: true });
        expect(message(target, [target])).toContain('shown in narrative order');
        expect(sceneTimeNotice({ ...target, status: 'Todo' }, [target])).toBeNull();
    });

    it('distinguishes invalid date text from a valid blank date', () => {
        const target = item('1 Opening', { missingWhen: true, rawFrontmatter: { When: 'not a date' } });
        expect(message(target, [target])).toContain('Invalid When');
    });
});

describe('scene details time notice', () => {
    it('gives each problem a short label and detail, and keeps the full sentence', () => {
        const anchor = item('1 The Warning', { when: new Date(1888, 0, 7) });
        const undated = item('2 Birlstone', { missingWhen: true });
        expect(sceneTimeNotice(undated, [anchor, undated])).toMatchObject({
            kind: 'undated', label: 'No date', detail: 'after 1 The Warning', fix: true,
            message: 'Undated · follows 1 The Warning in narrative order.'
        });
        const unreadable = item('3 Tragedy', { missingWhen: true, rawFrontmatter: { When: 'the night before' } });
        expect(sceneTimeNotice(unreadable, [unreadable])).toMatchObject({ kind: 'invalid', label: 'Can’t read When', detail: '“the night before”' });
    });

    it('names an unknown zone, and says in short why a scene on another world can’t be placed', () => {
        const zone = item('5 People', { timeZoneProblem: { problem: 'unknown-zone', text: 'Poseidonia', source: 'scene' } });
        expect(sceneTimeNotice(zone, [zone])).toMatchObject({ kind: 'zone', label: 'Unknown time zone', detail: '“Poseidonia”', fix: true });
        const place = item('6 Docks', { timeZoneProblem: { problem: 'unknown-zone', text: 'Poseidonia', source: 'place', placeName: 'Atlantis' } });
        expect(sceneTimeNotice(place, [place])?.detail).toBe('“Poseidonia” in Atlantis');
        const olympus = item('7 Olympus', { timeZoneProblem: { problem: 'unknown-world-zone', text: 'Mars/Olympus', source: 'scene', world: 'Mars', worldZone: 'Olympus' } });
        expect(sceneTimeNotice(olympus, [olympus])).toMatchObject({
            kind: 'other-world', label: 'Can’t be placed', detail: 'No time zone Olympus on Mars', fix: true,
            message: 'Can’t be placed: Mars has no time zone named Olympus. Add it in Planetary time.',
        });
        const ellar = item('8 Low Town', { timeZoneProblem: { problem: 'unlinked-world', text: 'Ellar / Low Town', source: 'scene', world: 'Ellar', worldZone: 'Low Town' } });
        expect(sceneTimeNotice(ellar, [ellar])).toMatchObject({ detail: 'Ellar has no link to Earth', message: 'Can’t be placed: Ellar has no link to Earth. Link it in Planet time.' });
    });
});
