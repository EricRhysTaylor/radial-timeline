import { describe, expect, it } from 'vitest';
import { Platform } from 'obsidian';
import { BONUS_VAULTS, ODYSSEY_OTHERWORLD } from './bonusVaults';
import { cleanWorldZones, parseWorldWhen, resolveWorldZone, worldClockMoment, worldWhenTextAt } from '../utils/worldClock';
import { WORLD_SCHEMA_VERSION } from '../utils/planetaryMars';
import { isPlanetLook } from '../utils/planetLook';
import { chooseSceneZone, homeZoneOf, readSceneTime } from '../utils/sceneClock';

describe('what a story promises', () => {
    it('names Inquiry on a computer and never on a tablet, which has no Inquiry', () => {
        const naming = () => BONUS_VAULTS.filter(vault => /Inquiry/.test(vault.description)).map(vault => vault.id);
        expect(naming()).toEqual(['pride-and-prejudice', 'odyssey']);
        Platform.isMobile = true;
        try { expect(naming()).toEqual([]); } finally { Platform.isMobile = false; }
    });
});

describe('The Odyssey\'s invented world', () => {
    const worlds = [ODYSSEY_OTHERWORLD];

    it('travels with the Odyssey and is a world the plugin loads as it is', () => {
        expect(BONUS_VAULTS.find(vault => vault.id === 'odyssey')?.worlds).toEqual([ODYSSEY_OTHERWORLD]);
        expect(BONUS_VAULTS.filter(vault => vault.id !== 'odyssey').every(vault => !vault.worlds)).toBe(true);
        // What loading the settings would keep or stamp: the same zones, the current schema, a look it draws.
        expect(cleanWorldZones(ODYSSEY_OTHERWORLD.zones)).toEqual(ODYSSEY_OTHERWORLD.zones);
        expect(ODYSSEY_OTHERWORLD.worldSchemaVersion).toBe(WORLD_SCHEMA_VERSION);
        expect(isPlanetLook(ODYSSEY_OTHERWORLD.looksLike)).toBe(true);
        expect(ODYSSEY_OTHERWORLD.monthNames).toHaveLength(ODYSSEY_OTHERWORLD.daysPerYear / 30);
        expect(ODYSSEY_OTHERWORLD.weekdayNames).toHaveLength(ODYSSEY_OTHERWORLD.daysPerWeek);
        for (const zone of ['Aeaea', 'Ogygia', 'House of Hades']) {
            expect(resolveWorldZone({ world: 'The Otherworld', zone }, worlds)).not.toHaveProperty('problem');
        }
    });

    it('keeps each moved chapter at the moment it had on Earth, to the minute', () => {
        const home = homeZoneOf('Europe/Athens', [])!;
        const moved = [
            // Every chapter the vault writes on the world's calendar.
            { when: '1192-10-13 08:00', from: 'Europe/Malta', zone: 'Ogygia', text: 'Myth Year 9, Myrtle 29, 08:00' },
            { when: '1192-10-13 15:00', from: 'Europe/Malta', zone: 'Ogygia', text: 'Myth Year 9, Myrtle 29, 15:00' },
            { when: '1184-08-30 09:00', from: 'Europe/Rome', zone: 'Aeaea', text: 'Myth Year 1, Poppy 3, 09:00' },
            { when: '1184-08-31 16:00', from: 'Europe/Rome', zone: 'Aeaea', text: 'Myth Year 1, Poppy 4, 16:00' },
            { when: '1185-08-31 18:00', from: 'Europe/Rome', zone: 'Aeaea', text: 'Myth Year 2, Poppy 9, 18:00' },
            { when: '1185-09-02 20:00', from: 'Europe/Rome', zone: 'Aeaea', text: 'Myth Year 2, Poppy 11, 20:00' },
        ];
        for (const chapter of moved) {
            const before = chooseSceneZone({ sceneZone: chapter.from, places: [], homeTimeZone: 'Europe/Athens', worlds: [] });
            const earth = readSceneTime(chapter.when, before as never, home, [])!.clock.moment;
            const clock = resolveWorldZone({ world: 'The Otherworld', zone: chapter.zone }, worlds) as never;
            expect(worldWhenTextAt(earth, clock, worlds)).toBe(chapter.text);
            const after = chooseSceneZone({ sceneZone: `The Otherworld / ${chapter.zone}`, places: [], homeTimeZone: 'Europe/Athens', worlds });
            const moment = readSceneTime(chapter.text, after as never, home, worlds)!.clock.moment;
            expect(Math.abs(moment - earth)).toBeLessThan(60_000);
            expect(moment).toBe(worldClockMoment(parseWorldWhen(chapter.text, ODYSSEY_OTHERWORLD)!, clock, ODYSSEY_OTHERWORLD));
        }
    });

    it('reads a House of Hades chapter\'s Earth date on Athens\'s clock, unchanged, with the Hades clock half a day on', () => {
        const home = homeZoneOf('Europe/Athens', [])!;
        const before = chooseSceneZone({ sceneZone: undefined, places: [], homeTimeZone: 'Europe/Athens', worlds: [] });
        const earth = readSceneTime('1185-09-01 08:00', before as never, home, [])!.clock.moment;
        const after = chooseSceneZone({ sceneZone: 'The Otherworld / House of Hades', places: [], homeTimeZone: 'Europe/Athens', worlds });
        const read = readSceneTime('1185-09-01 08:00', after as never, home, worlds)!;
        expect(read.clock.moment).toBe(earth);
        expect(worldWhenTextAt(read.clock.moment, read.clock.world!, worlds)).toBe('Myth Year 2, Poppy 10, 20:00');
    });
});

describe('Classic Collection page links', () => {
    it('go through registered, counted /go/ links rather than a site path that can move', () => {
        const links = BONUS_VAULTS.filter(vault => vault.status === 'available').map(vault => vault.pageUrl);
        expect(links).toEqual([
            'https://community.radialtimeline.com/go/rt-settings-classic-pride',
            'https://community.radialtimeline.com/go/rt-settings-classic-odyssey',
            'https://community.radialtimeline.com/go/rt-settings-classic-sherlock',
        ]);
    });
});
