import { describe, expect, it, vi } from 'vitest';
import type { PlanetaryProfile, WorldLinkSetting } from '../types';
import { createMarsPlanetaryProfile } from './planetaryMars';
import { homeZoneOf, TIME_ZONE_KEY } from './sceneClock';
import { readNoteTiming, type BookHomeClock } from './sceneTiming';
import { worldWhenTextAt } from './worldClock';
import {
    checkWorldLink, cleanWorldLink, keptWorldLink, linkLeansOn, makeWorldLink, readOtherEnd, readWorldEnd,
    renameWorldLinkScenes, updatedWorldLink, worldIdsOf, worldLinkChoices, worldsToLinkThrough, type LinkSceneNote,
} from './worldLink';

const DAY = 86_400_000;
const HOUR = 3_600_000;

/** Mars before it is linked: Jezero Base on the main clock, Tharsis Gate 30 minutes behind. */
function mars(overrides: Partial<PlanetaryProfile> = {}): PlanetaryProfile {
    return {
        ...createMarsPlanetaryProfile(),
        zones: [{ name: 'Jezero Base', offsetMinutes: 0 }, { name: 'Tharsis Gate', offsetMinutes: -30 }],
        linkedToEarth: false,
        epochOffsetDays: 0,
        ...overrides,
    };
}

const home: BookHomeClock = { text: 'America/Chicago', zone: homeZoneOf('America/Chicago') };

function note(title: string, frontmatter: Record<string, unknown>): LinkSceneNote {
    return { path: `Book/${title}.md`, title, frontmatter, places: [], home };
}

// The Long Burn: a cruiser leaves Houston, and lands at Jezero 30 Earth days later.
const launch = note('4 Launch', { When: '2025-12-09 16:00', [TIME_ZONE_KEY]: 'America/Chicago' });
const landing = note('18 Landing at Jezero', { When: 'Sol Year 30, Aries 26, 16:00', [TIME_ZONE_KEY]: 'Mars / Jezero Base' });
const habCheck = note('12 Hab check', { When: 'Sol Year 30, Aries 2, 09:30', [TIME_ZONE_KEY]: 'Mars / Tharsis Gate' });
const launchMoment = Date.UTC(2025, 11, 9, 22, 0); // 4:00 PM in Chicago

/** The real moment a note is placed at, with `worlds` as Planetary time holds them. */
function momentOf(scene: LinkSceneNote, worlds: PlanetaryProfile[]): number | undefined {
    return readNoteTiming(scene.frontmatter, scene.places, { ...home, worlds }).clock?.moment;
}

/** Mars linked through Landing and Launch by the sentence, as Planetary time saves it. */
function linkMars(amount: number, unit: WorldLinkSetting['unit'], relation: WorldLinkSetting['relation'], profile = mars()): PlanetaryProfile {
    const world = readWorldEnd(landing, [profile], profile.id)!;
    const other = readOtherEnd(launch, [profile], profile.id)!;
    const made = makeWorldLink(world, other, amount, unit, relation);
    return { ...profile, linkedToEarth: true, epochOffsetDays: made.epochOffsetDays, link: made.link };
}

describe('linking a world through two scenes', () => {
    it('places the world’s scene N Earth days after the other scene', () => {
        const linked = linkMars(30, 'days', 'after');
        expect(momentOf(landing, [linked])! - launchMoment).toBeCloseTo(30 * DAY, -1);
    });

    it('places the world’s scene at the same moment as the other scene', () => {
        const linked = linkMars(0, 'days', 'same');
        expect(momentOf(landing, [linked])! - launchMoment).toBeCloseTo(0, -1);
        expect(linked.link?.amount).toBe(0);
    });

    it('places the world’s scene N hours before the other scene', () => {
        const linked = linkMars(6, 'hours', 'before');
        expect(momentOf(landing, [linked])! - launchMoment).toBeCloseTo(-6 * HOUR, -1);
    });

    it('moves every scene on the world by the same offset, in its own time zone', () => {
        const linked = linkMars(30, 'days', 'after');
        // Hab check is on Tharsis Gate, 30 minutes behind Jezero Base: still 24 sols and 6:00 earlier on the world’s clock.
        const unlinkedGap = readWorldEnd(landing, [mars()], 'mars-template')!.moment - readWorldEnd(habCheck, [mars()], 'mars-template')!.moment;
        expect(momentOf(landing, [linked])! - momentOf(habCheck, [linked])!).toBeCloseTo(unlinkedGap, -1);
    });

    it('reads each scene back as written: a round trip with no drift', () => {
        const linked = linkMars(30, 'days', 'after');
        const jezero = { worldId: linked.id, world: 'Mars', zone: 'Jezero Base', offsetMinutes: 0 };
        const tharsis = { ...jezero, zone: 'Tharsis Gate', offsetMinutes: -30 };
        expect(worldWhenTextAt(momentOf(landing, [linked])!, jezero, [linked])).toBe('Sol Year 30, Aries 26, 16:00');
        expect(worldWhenTextAt(momentOf(habCheck, [linked])!, tharsis, [linked])).toBe('Sol Year 30, Aries 2, 09:30');
        // Made again from the same scenes, the link sets the same offset.
        const again = makeWorldLink(readWorldEnd(landing, [linked], linked.id)!, readOtherEnd(launch, [linked], linked.id)!, 30, 'days', 'after');
        expect(again.epochOffsetDays).toBeCloseTo(linked.epochOffsetDays!, 9);
    });
});

describe('which scenes can be an end', () => {
    const earthDatedOnMars = note('9 Mission Control', { When: '2025-12-20 09:00', [TIME_ZONE_KEY]: 'Mars / Jezero Base' });
    const noWhen = note('21 Dust storm', { [TIME_ZONE_KEY]: 'Mars / Jezero Base' });

    it('lists only Mars scenes with a When on Mars’s calendar for the Mars end, and counts the others', () => {
        const choices = worldLinkChoices([launch, landing, habCheck, earthDatedOnMars, noWhen], [mars()], 'mars-template');
        expect(choices.world.map(scene => scene.title)).toEqual(['18 Landing at Jezero', '12 Hab check']);
        expect(choices.earthDated).toBe(1);
        expect(choices.other.map(scene => scene.title)).toEqual(['4 Launch']);
    });

    it('takes a scene on another linked world for the other end', () => {
        const linkedMars = mars({ linkedToEarth: true, epochOffsetDays: 12_345 });
        const titan: PlanetaryProfile = {
            id: 'titan', label: 'Titan', hoursPerDay: 30, daysPerWeek: 7, daysPerYear: 360, linkedToEarth: false,
            zones: [{ name: 'Kraken Port', offsetMinutes: 0 }],
        };
        expect(readOtherEnd(landing, [linkedMars, titan], 'titan')).toMatchObject({ title: '18 Landing at Jezero', worldId: 'mars-template' });
    });

    it('leaves out a scene on a world whose link leans on this one, so links never loop', () => {
        const titanScene = note('30 Kraken dawn', { When: 'Year 3, month 1, day 5, 10:00', [TIME_ZONE_KEY]: 'Titan / Kraken Port' });
        const titan: PlanetaryProfile = {
            id: 'titan', label: 'Titan', hoursPerDay: 30, daysPerWeek: 7, daysPerYear: 360, linkedToEarth: true, epochOffsetDays: 100,
            zones: [{ name: 'Kraken Port', offsetMinutes: 0 }],
            // Titan was linked through a Mars-calendar scene.
            link: { schema: 1, world: { path: 'Book/30 Kraken dawn.md', title: '30 Kraken dawn', when: '', moment: 0 },
                other: { path: 'Book/18 Landing at Jezero.md', title: '18 Landing at Jezero', when: '', moment: 0, worldId: 'mars-template' },
                amount: 1, unit: 'days', relation: 'after' },
        };
        expect(linkLeansOn([mars(), titan], 'titan', 'mars-template')).toBe(true);
        expect(readOtherEnd(titanScene, [mars(), titan], 'mars-template')).toBeNull();
        // A world whose link doesn't lean on Mars is fine.
        const freeTitan = { ...titan, link: undefined };
        expect(readOtherEnd(titanScene, [mars(), freeTitan], 'mars-template')).toMatchObject({ title: '30 Kraken dawn', worldId: 'titan' });
    });
});

describe('a link scene that changes later', () => {
    const linked = linkMars(30, 'days', 'after');
    const link = linked.link!;
    const launchMoved = note('4 Launch', { When: '2025-12-11 16:00', [TIME_ZONE_KEY]: 'America/Chicago' });

    it('says nothing while both scenes are where they were', () => {
        expect(checkWorldLink(link, readWorldEnd(landing, [linked], linked.id), readOtherEnd(launch, [linked], linked.id))).toEqual({ kind: 'ok' });
    });

    it('says how far a link scene has moved, and no Mars scene moves on its own', () => {
        const otherNow = readOtherEnd(launchMoved, [linked], linked.id)!;
        const check = checkWorldLink(link, readWorldEnd(landing, [linked], linked.id), otherNow);
        expect(check).toEqual({ kind: 'moved', moves: [{ scene: link.other, ms: 2 * DAY, sameWhen: false }] });
        expect(momentOf(landing, [linked])! - launchMoment).toBeCloseTo(30 * DAY, -1);
    });

    it('Update link keeps the sentence and follows the scene', () => {
        const worldNow = readWorldEnd(landing, [linked], linked.id)!;
        const updated = updatedWorldLink(link, worldNow, readOtherEnd(launchMoved, [linked], linked.id)!);
        const after = { ...linked, epochOffsetDays: updated.epochOffsetDays, link: updated.link };
        expect(momentOf(landing, [after])! - momentOf(launchMoved, [after])!).toBeCloseTo(30 * DAY, -1);
        expect(checkWorldLink(updated.link, readWorldEnd(landing, [after], after.id), readOtherEnd(launchMoved, [after], after.id))).toEqual({ kind: 'ok' });
    });

    it('Keep it keeps the offset and rewrites the sentence to match, so the question isn’t asked again', () => {
        const worldNow = readWorldEnd(landing, [linked], linked.id)!;
        const otherNow = readOtherEnd(launchMoved, [linked], linked.id)!;
        const kept = keptWorldLink(link, linked.epochOffsetDays!, worldNow, otherNow);
        expect(kept).toMatchObject({ amount: 28, unit: 'days', relation: 'after' });
        expect(checkWorldLink(kept, worldNow, otherNow)).toEqual({ kind: 'ok' });
    });

    it('Keep it says the new distance to the minute, in a smaller unit when two decimals can’t', () => {
        const inWeeks = linkMars(4, 'weeks', 'after');
        const worldNow = readWorldEnd(landing, [inWeeks], inWeeks.id)!;
        // Launch moves 3 hours: 3 weeks 6 days 21 hours is 3.98 weeks only to within 20 minutes.
        const launchLater = note('4 Launch', { When: '2025-12-09 19:00', [TIME_ZONE_KEY]: 'America/Chicago' });
        const otherNow = readOtherEnd(launchLater, [inWeeks], inWeeks.id)!;
        const kept = keptWorldLink(inWeeks.link!, inWeeks.epochOffsetDays!, worldNow, otherNow);
        expect(kept).toMatchObject({ amount: 669, unit: 'hours', relation: 'after' });
        // Made again from the kept sentence, the link puts Mars where it was.
        const again = makeWorldLink(worldNow, otherNow, kept.amount, kept.unit, kept.relation);
        expect(again.epochOffsetDays).toBeCloseTo(inWeeks.epochOffsetDays!, 6);
    });

    it('tells a calendar change from a moved When', () => {
        // Mars’s day is made longer: Landing’s When reads as before, but falls at another moment.
        const longerSols = { ...linked, hoursPerDay: linked.hoursPerDay + 0.01 };
        const check = checkWorldLink(link, readWorldEnd(landing, [longerSols], linked.id), readOtherEnd(launch, [longerSols], linked.id));
        expect(check.kind).toBe('moved');
        expect(check.kind === 'moved' && check.moves.map(move => [move.scene.title, move.sameWhen])).toEqual([['18 Landing at Jezero', true]]);
    });

    it('says a link scene is gone from the book, and keeps the link', () => {
        expect(checkWorldLink(link, readWorldEnd(landing, [linked], linked.id), null)).toEqual({ kind: 'lost', scenes: [{ scene: link.other, why: 'gone' }] });
        expect(checkWorldLink(link, 'unplaced', readOtherEnd(launch, [linked], linked.id))).toEqual({ kind: 'lost', scenes: [{ scene: link.world, why: 'unplaced' }] });
    });

    it('follows a link scene that is renamed', () => {
        const profiles = [structuredClone(linked)];
        expect(renameWorldLinkScenes(profiles, 'Book/4 Launch.md', 'Book/04 Launch.md', '04 Launch')).toBe(true);
        expect(profiles[0].link?.other).toMatchObject({ path: 'Book/04 Launch.md', title: '04 Launch' });
        expect(renameWorldLinkScenes(profiles, 'Book/Other.md', 'Book/Else.md', 'Else')).toBe(false);
    });
});

describe('a world with no link scenes', () => {
    it('keeps its place by the epoch offset number', () => {
        const byNumber = mars({ linkedToEarth: true, epochOffsetDays: 20_000 });
        expect(byNumber.link).toBeUndefined();
        const atZero = momentOf(landing, [mars({ linkedToEarth: true, epochOffsetDays: 0 })])!;
        expect(momentOf(landing, [byNumber])).toBeCloseTo(atZero - 20_000 * DAY, -1);
        expect(worldLinkChoices([launch], [byNumber], byNumber.id).world).toEqual([]);
    });

    it('reads a saved link only when it is well formed', () => {
        const link = linkMars(30, 'days', 'after').link!;
        expect(cleanWorldLink(structuredClone(link))).toEqual(link);
        expect(cleanWorldLink(undefined)).toBeUndefined();
        expect(cleanWorldLink({ ...link, schema: 2 })).toBeUndefined();
        expect(cleanWorldLink({ ...link, unit: 'sols' })).toBeUndefined();
        expect(cleanWorldLink({ ...link, amount: -1 })).toBeUndefined();
        expect(cleanWorldLink({ ...link, other: { ...link.other, moment: 'soon' } })).toBeUndefined();
    });
});

describe('the worlds the right-click menu offers to link (Eric, 2026-12-15: "Move to right-click")', () => {
    const titan: PlanetaryProfile = { ...mars(), id: 'titan', label: 'Titan', zones: [{ name: 'Kraken Port', offsetMinutes: 0 }] };
    const ids = (worlds: PlanetaryProfile[]) => worlds.map(world => world.id);
    /** The menu's question for a book of these scenes. */
    const offered = (scene: LinkSceneNote, book: LinkSceneNote[], profiles: PlanetaryProfile[]) =>
        worldsToLinkThrough(scene, () => worldIdsOf(book, profiles), profiles);

    it('offers a scene on Mars its own world, linked or not', () => {
        expect(ids(offered(landing, [launch, landing], [mars()]))).toEqual(['mars-template']);
        expect(ids(offered(habCheck, [launch, habCheck], [mars({ linkedToEarth: true })]))).toEqual(['mars-template']);
    });

    it('reads the book only for a scene on Earth', () => {
        const book = vi.fn(() => new Set<string>());
        worldsToLinkThrough(landing, book, [mars()]);
        expect(book).not.toHaveBeenCalled();
        worldsToLinkThrough(launch, book, [mars()]);
        expect(book).toHaveBeenCalledTimes(1);
    });

    it('offers an Earth scene each world its book uses', () => {
        const onTitan = note('30 Kraken', { When: '2026-01-02 09:00', [TIME_ZONE_KEY]: 'Titan / Kraken Port' });
        expect(ids(offered(launch, [launch, landing], [mars(), titan]))).toEqual(['mars-template']);
        expect(ids(offered(launch, [launch, landing, onTitan], [mars(), titan]))).toEqual(['mars-template', 'titan']);
    });

    it('offers nothing in a book set only on Earth, or with no world set up', () => {
        const other = note('5 Houston', { When: '2025-12-10 09:00', [TIME_ZONE_KEY]: 'America/Chicago' });
        expect(offered(launch, [launch, other], [mars()])).toEqual([]);
        expect(offered(landing, [launch, landing], [])).toEqual([]);
    });
});
