import { describe, it, expect } from 'vitest';
import type { TimelineItem } from '../../types';
import { buildChronologueSceneSequence } from '../../utils/sceneHelpers';
import type { ZoneProblem } from '../../utils/sceneClock';
import { findUndatedFollowers, isUnplacedScene } from './undatedFollowers';

function scene(manuscriptNumber: number, iso: string | null): TimelineItem {
    const title = `${String(manuscriptNumber).padStart(2, '0')} Scene ${manuscriptNumber}`;
    return {
        path: `Book/${title}.md`,
        title,
        number: manuscriptNumber,
        date: iso ?? '',
        when: iso ? new Date(iso) : undefined,
        itemType: 'Scene'
    };
}

/** The scene as SceneDataService reads it when its properties carry this When text. */
function written(item: TimelineItem, whenText: string, timeZoneProblem?: ZoneProblem): TimelineItem {
    return { ...item, rawFrontmatter: { When: whenText }, ...(timeZoneProblem ? { timeZoneProblem } : {}) };
}

function followersOf(scenes: TimelineItem[], manuscriptNumber: number): number[] {
    const sequence = buildChronologueSceneSequence(scenes);
    const dragged = scenes.find(item => item.number === manuscriptNumber)!;
    return findUndatedFollowers(sequence, dragged.path!).map(follower => follower.scene.number!).sort((a, b) => a - b);
}

describe('findUndatedFollowers', () => {
    it('names the undated scenes that come after the dragged scene in the manuscript', () => {
        const scenes = [
            scene(1, '2024-03-01T09:00:00'),
            scene(2, null),
            scene(3, null),
            scene(4, '2024-03-05T09:00:00')
        ];
        expect(followersOf(scenes, 1)).toEqual([2, 3]);
    });

    it('stops at the next dated scene', () => {
        const scenes = [
            scene(1, '2024-03-01T09:00:00'),
            scene(2, '2024-03-02T09:00:00'),
            scene(3, null)
        ];
        expect(followersOf(scenes, 1)).toEqual([]);
        expect(followersOf(scenes, 2)).toEqual([3]);
    });

    it('carries the undated scenes that open the manuscript with the first dated scene', () => {
        // Nothing dated precedes them, so they are shown just before the first
        // dated scene — and travel with it.
        const scenes = [
            scene(1, null),
            scene(2, '2024-03-02T09:00:00'),
            scene(3, '2024-03-03T09:00:00')
        ];
        expect(followersOf(scenes, 2)).toEqual([1]);
    });

    it('judges the arrangement after the write, when an undated scene gains a date', () => {
        // Today 3 rides with 1. Placing 2 dates it, and 3 then rides with 2.
        const scenes = [
            scene(1, '2024-03-01T09:00:00'),
            scene(2, null),
            scene(3, null),
            scene(4, '2024-03-05T09:00:00')
        ];
        expect(followersOf(scenes, 2)).toEqual([3]);
    });

    it('lets an undated opening scene take over the leaders once it is dated', () => {
        const scenes = [
            scene(1, null),
            scene(2, null),
            scene(3, null),
            scene(4, '2024-03-04T09:00:00')
        ];
        expect(followersOf(scenes, 2)).toEqual([1, 3]);
    });

    it('keeps each follower at the time it is shown at now', () => {
        const scenes = [
            scene(1, '2024-03-01T09:00:00'),
            scene(2, null),
            scene(3, '2024-03-05T09:00:00')
        ];
        const [follower] = findUndatedFollowers(buildChronologueSceneSequence(scenes), scenes[0].path!);
        expect(follower.keepWhen?.storedWhen).toBe('2024-03-01 09:00');
    });

    it('keeps a new follower where it stands today, not beside the scene it will follow', () => {
        // 3 rides with 1 now; dating 2 hands it to 2. Kept in place, it stays at 1's time.
        const scenes = [
            scene(1, '2024-03-01T09:00:00'),
            scene(2, null),
            scene(3, null),
            scene(4, '2024-03-05T09:00:00')
        ];
        const [follower] = findUndatedFollowers(buildChronologueSceneSequence(scenes), scenes[1].path!);
        expect(follower.keepWhen?.storedWhen).toBe('2024-03-01 09:00');
    });

    it('refuses to keep a follower whose time cannot be stored exactly', () => {
        // Stored at minute precision, 09:00:30 would be pinned at 09:00.
        const scenes = [
            scene(1, '2024-03-01T09:00:30'),
            scene(2, null)
        ];
        const [follower] = findUndatedFollowers(buildChronologueSceneSequence(scenes), scenes[0].path!);
        expect(follower.keepWhen).toBeNull();
    });

    it('never pins a follower that has a When Chronologue cannot place: on another world, on a zone that names no zone, or unreadable', () => {
        // Found by hand on 2026-12-12: "Keep them where they are" wrote 2025-12-09 22:40 over
        // Morning Edition's own When, 2025-12-11 08:00, written for Tharsis Gate on Mars.
        const mars = written(scene(2, null), '2025-12-11 08:00', { problem: 'unlinked-world', text: 'Mars / Tharsis Gate', source: 'place', placeName: 'Tharsis Gate', world: 'Mars' });
        const cst = written(scene(3, null), '2025-12-11 09:00', { problem: 'unknown-zone', text: 'CST', source: 'scene' });
        const unreadable = written(scene(4, null), 'the morning after');
        const scenes = [scene(1, '2025-12-09T22:40:00'), mars, cst, unreadable, scene(5, null)];
        const followers = findUndatedFollowers(buildChronologueSceneSequence(scenes), scenes[0].path!);

        expect(followers.map(follower => [follower.scene.number, follower.unplaced, follower.keepWhen?.storedWhen ?? null])).toEqual([
            [2, true, null],
            [3, true, null],
            [4, true, null],
            [5, false, '2025-12-09 22:40']
        ]);
    });

    it('says which unplaced followers still move once the undated ones are kept where they are', () => {
        // Kept, 2 gets a When, and 3 is then shown beside 2: it stays. 4 comes before any pin, so it still moves.
        const marsAfterPin = written(scene(3, null), '2025-12-11 08:00', { problem: 'unlinked-world', text: 'Mars / Tharsis Gate', source: 'place', world: 'Mars' });
        const scenes = [
            scene(1, '2025-12-09T22:40:00'),
            scene(2, null),
            marsAfterPin,
            scene(5, '2025-12-12T09:00:00')
        ];
        const leading = written(scene(0, null), '2025-12-11 08:00', { problem: 'unlinked-world', text: 'Mars / Tharsis Gate', source: 'place', world: 'Mars' });
        const followers = findUndatedFollowers(buildChronologueSceneSequence([leading, ...scenes]), scenes[0].path!);

        expect(followers.map(follower => [follower.scene.number, follower.unplaced, follower.movesWhenKept])).toEqual([
            [0, true, true],
            [2, false, false],
            [3, true, false]
        ]);
    });

    it('marks a scene unplaced only when its properties carry a When that Chronologue cannot place', () => {
        expect(isUnplacedScene(written(scene(1, null), '2025-12-11 08:00', { problem: 'unlinked-world', text: 'Mars / Tharsis Gate', source: 'place', world: 'Mars' }))).toBe(true);
        expect(isUnplacedScene(written(scene(1, null), 'the morning after'))).toBe(true);
        expect(isUnplacedScene({ ...scene(1, null), rawFrontmatter: { When: ['2025-12-11', 'morning'] } })).toBe(true);
        expect(isUnplacedScene({ ...scene(1, null), rawFrontmatter: { When: '  ' } })).toBe(false);
        expect(isUnplacedScene({ ...scene(1, null), rawFrontmatter: { When: null } })).toBe(false);
        // No When at all: undated, and a drag may date it.
        expect(isUnplacedScene({ ...scene(1, null), timeZoneProblem: { problem: 'unknown-zone', text: 'CST', source: 'scene' } })).toBe(true);
        expect(isUnplacedScene(scene(1, null))).toBe(false);
        expect(isUnplacedScene(written(scene(1, '2025-12-09T22:40:00'), '2025-12-09 22:40'))).toBe(false);
    });

    it('returns nothing for a scene that is not in the sequence', () => {
        const sequence = buildChronologueSceneSequence([scene(1, '2024-03-01T09:00:00'), scene(2, null)]);
        expect(findUndatedFollowers(sequence, 'Book/missing.md')).toEqual([]);
    });
});
