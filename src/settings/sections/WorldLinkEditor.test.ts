import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, FakeButton, FakeDropdown, FakeSetting, resetFakeDom } from '../../../tests/mocks/fakeDom';
import { TFile } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import type { PlanetaryProfile } from '../../types';
import { createMarsPlanetaryProfile } from '../../utils/planetaryMars';
import { homeZoneOf, TIME_ZONE_KEY } from '../../utils/sceneClock';
import { makeWorldLink, readOtherEnd, readWorldEnd, type LinkSceneNote } from '../../utils/worldLink';
import { renderWorldLinkPanel, saveWorldChange, type WorldLinkPreview } from './WorldLinkEditor';
import { renderWorldLinkLine } from './PlanetaryTimeSection';

// The panel's menus in the order they are made: Mars scene, unit, before or after, other scene.
const made = vi.hoisted(() => ({ dropdowns: [] as unknown[], amounts: [] as unknown[] }));
vi.mock('../../../tests/mocks/obsidian', async importOriginal => {
    const dom = await import('../../../tests/mocks/fakeDom');
    class Dropdown extends dom.FakeDropdown {
        constructor() {
            super();
            made.dropdowns.push(this);
        }
    }
    class Amount {
        inputEl = new dom.FakeElement('input');
        private value = '';
        constructor() { made.amounts.push(this); }
        setValue(value: string) { this.value = value; return this; }
        getValue() { return this.value; }
        /** Type a number and leave the box, as the author does. */
        type(value: string) { this.value = value; this.inputEl.toggle(); }
    }
    return {
        ...await importOriginal<typeof import('obsidian')>(),
        ButtonComponent: dom.FakeButton, Setting: dom.FakeSetting, DropdownComponent: Dropdown, TextComponent: Amount,
    };
});
vi.mock('../../utils/domTooltip', async importOriginal => ({
    ...await importOriginal<typeof import('../../utils/domTooltip')>(),
    setAccessibleLabel: () => undefined, setTooltip: () => undefined,
}));
const opened = vi.hoisted(() => vi.fn());
vi.mock('../../utils/openPlanetaryTime', () => ({ openPlanetaryTime: opened }));

type Amount = { inputEl: FakeElement; type(value: string): void };

const home = { text: 'America/Chicago', zone: homeZoneOf('America/Chicago') };
function note(title: string, frontmatter: Record<string, unknown>): LinkSceneNote {
    return { path: `Book/${title}.md`, title, frontmatter: { Class: 'Scene', ...frontmatter }, places: [], home };
}
// Winter Letters, with Mars.
const letter = note('12 The Letter', { When: '2025-12-09 06:00', [TIME_ZONE_KEY]: 'America/Chicago' });
const edition = note('18 Morning Edition', { When: 'Sol Year 30, Aries 26, 16:00', [TIME_ZONE_KEY]: 'Mars / Tharsis Gate' });
const hab = note('20 Hab check', { When: 'Sol Year 30, Aries 27, 09:30', [TIME_ZONE_KEY]: 'Mars / Tharsis Gate' });
const notes = [letter, edition, hab];

function mars(): PlanetaryProfile {
    return {
        ...createMarsPlanetaryProfile(), linkedToEarth: true, epochOffsetDays: 0,
        zones: [{ name: 'Jezero Base', offsetMinutes: 0 }, { name: 'Tharsis Gate', offsetMinutes: -30 }],
    };
}

/** Mars linked: 18 Morning Edition happens 12 hours before 12 The Letter. */
function linkedMars(): PlanetaryProfile {
    const profile = mars();
    const link = makeWorldLink(readWorldEnd(edition, [profile], profile.id)!, readOtherEnd(letter, [profile], profile.id)!, 12, 'hours', 'before');
    return { ...profile, link: link.link, epochOffsetDays: link.epochOffsetDays };
}

function pluginWith(profile: PlanetaryProfile) {
    const files = notes.map(item => new TFile(item.path));
    const byPath = new Map(notes.map(item => [item.path, item.frontmatter]));
    return {
        settings: { planetaryProfiles: [profile], books: [], sourcePath: 'Book', enableCustomMetadataMapping: false },
        saveSettings: vi.fn(async () => undefined),
        onSettingChanged: vi.fn(),
        app: {
            vault: { getAbstractFileByPath: (path: string) => files.find(file => file.path === path) ?? null },
            metadataCache: { getFileCache: (file: TFile) => ({ frontmatter: byPath.get(file.path) }) },
        },
    };
}

function openPanel(profile: PlanetaryProfile, scenePath?: string) {
    made.dropdowns = [];
    made.amounts = [];
    const plugin = pluginWith(profile);
    const root = new FakeElement();
    const previews: Array<WorldLinkPreview | null> = [];
    const onLinked = vi.fn();
    const onCancel = vi.fn();
    renderWorldLinkPanel(root as unknown as HTMLElement, {
        plugin: plugin as unknown as RadialTimelinePlugin, profile, notes, scenePath,
        onPreview: preview => previews.push(preview), onLinked, onCancel,
    });
    const [world, unit, relation, other] = made.dropdowns as FakeDropdown[];
    return { root, plugin, previews, onLinked, onCancel, world, unit, relation, other, amount: made.amounts[0] as Amount };
}

beforeEach(() => {
    resetFakeDom();
    opened.mockReset();
});

describe('the Link panel in Planet time', () => {
    it('opens with the clicked scene picked: a Mars scene in the first menu, an Earth scene in the last', () => {
        const fromMars = openPanel(mars(), edition.path);
        expect(fromMars.root.content).toContain('Link Mars to Earth');
        expect([fromMars.world.value, fromMars.other.value]).toEqual([edition.path, '']);
        const fromEarth = openPanel(mars(), letter.path);
        expect([fromEarth.world.value, fromEarth.other.value]).toEqual(['', letter.path]);
    });

    it('saves nothing until Link Mars, while the bars preview the link', async () => {
        const profile = mars();
        const panel = openPanel(profile, edition.path);
        await expect(panel.root.buttonNamed('Link Mars').click()).rejects.toThrow('disabled');
        await panel.other.choose(letter.path);
        panel.amount.type('12');
        await panel.unit.choose('hours');
        await panel.relation.choose('before');
        expect(panel.plugin.saveSettings).not.toHaveBeenCalled();
        expect(profile.link).toBeUndefined();
        const preview = panel.previews.at(-1);
        expect(preview?.link).toMatchObject({ amount: 12, unit: 'hours', relation: 'before', world: { path: edition.path }, other: { path: letter.path } });
        expect(preview?.worldScenes.map(scene => scene.path)).toEqual([edition.path, hab.path]);

        await panel.root.buttonNamed('Link Mars').click();
        expect(panel.plugin.saveSettings).toHaveBeenCalledOnce();
        expect(profile.link).toMatchObject({ amount: 12, unit: 'hours', relation: 'before', world: { path: edition.path }, other: { path: letter.path } });
        expect(profile.epochOffsetDays).toBeCloseTo(preview!.epochOffsetDays, 9);
        expect(panel.onLinked).toHaveBeenCalledOnce();
    });

    it('settings that cannot be written keep the old link and leave Link Mars to press again', async () => {
        const profile = linkedMars();
        const before = structuredClone({ link: profile.link, offset: profile.epochOffsetDays, linked: profile.linkedToEarth, schema: profile.worldSchemaVersion });
        const panel = openPanel(profile, hab.path);
        await panel.relation.choose('after');
        panel.plugin.saveSettings.mockRejectedValueOnce(new Error('disk full'));
        await panel.root.buttonNamed('Link Mars').click();
        expect({ link: profile.link, offset: profile.epochOffsetDays, linked: profile.linkedToEarth, schema: profile.worldSchemaVersion }).toEqual(before);
        expect(panel.plugin.onSettingChanged).not.toHaveBeenCalled();
        expect(panel.onLinked).not.toHaveBeenCalled();

        await panel.root.buttonNamed('Link Mars').click();
        expect(profile.link?.world.path).toBe(hab.path);
        expect(panel.onLinked).toHaveBeenCalledOnce();
    });

    it('Update link or Keep it that cannot be saved leaves the world as it was', async () => {
        const profile = linkedMars();
        const before = structuredClone(profile);
        const plugin = pluginWith(profile);
        plugin.saveSettings.mockRejectedValueOnce(new Error('disk full'));
        const save = saveWorldChange(plugin as unknown as RadialTimelinePlugin, profile.id);
        await expect(save(world => {
            world.link = undefined;
            world.epochOffsetDays = 3;
            (world as PlanetaryProfile & { extra?: number }).extra = 1;
        })).rejects.toThrow('disk full');
        expect(profile).toEqual(before);
        expect('extra' in profile).toBe(false);
        expect(plugin.onSettingChanged).not.toHaveBeenCalled();
    });

    it('Cancel keeps the old link', async () => {
        const profile = linkedMars();
        const before = structuredClone({ link: profile.link, offset: profile.epochOffsetDays });
        const panel = openPanel(profile, hab.path);
        expect([panel.world.value, panel.other.value]).toEqual([hab.path, letter.path]);
        await panel.relation.choose('after');
        expect(panel.previews.at(-1)?.link.world.path).toBe(hab.path);
        await panel.root.buttonNamed('Cancel').click();
        expect({ link: profile.link, offset: profile.epochOffsetDays }).toEqual(before);
        expect(panel.plugin.saveSettings).not.toHaveBeenCalled();
        expect(panel.previews.at(-1)).toBeNull();
        expect(panel.onCancel).toHaveBeenCalledOnce();
    });
});

describe('Settings, Planetary time: the link as one read-only line', () => {
    function line(profile: PlanetaryProfile) {
        const root = new FakeElement();
        const plugin = pluginWith(profile);
        const onChanged = vi.fn();
        const save = vi.fn(async (change: (world: PlanetaryProfile) => void) => {
            change(profile);
            return true;
        });
        renderWorldLinkLine(root as unknown as HTMLElement, {
            plugin: plugin as unknown as RadialTimelinePlugin, profile, save, onChanged,
            addEpochOffset: parent => { parent.createDiv({ text: 'Epoch offset (Earth days)' }); },
        });
        const setting = root.settings.find(item => item.name === 'The link') as FakeSetting;
        return { root, setting, save, onChanged, plugin };
    }

    it('shows a linked world as a sentence, with Change in Planet time and Remove link', async () => {
        const profile = linkedMars();
        const offset = profile.epochOffsetDays;
        const { root, setting, onChanged, plugin } = line(profile);
        // What Remove link does is said on the line, where a phone shows it.
        expect(setting.desc).toContain('18 Morning Edition happens 12 hours before 12 The Letter.');
        expect(setting.desc).toContain('Remove link keeps Mars where it is now, as Epoch offset (Earth days).');
        expect(setting.buttons.map(button => button.text)).toEqual(['Change in Planet time', 'Remove link']);
        expect(root.find('ert-world-link__scene')).toHaveLength(0);

        await root.buttonNamed('Change in Planet time').click();
        expect(opened).toHaveBeenCalledWith(plugin, expect.objectContaining({ profileId: 'mars-template' }));

        await root.buttonNamed('Remove link').click();
        expect(profile.link).toBeUndefined();
        expect(profile.epochOffsetDays).toBe(offset);
        expect(onChanged).toHaveBeenCalled();
    });

    it('says how to link a world that isn’t linked yet, and offers Set by number', async () => {
        const { root, setting } = line(mars());
        expect(setting.desc).toBe('Not linked through a scene yet. Right-click a scene on Mars in the timeline and choose Link Mars through this scene. Or set it by number.');
        expect(setting.buttons.map((button: FakeButton) => button.text)).toEqual(['Set by number']);
        const byNumber = root.find('ert-world-link__by-number')[0];
        expect(byNumber.hasClass('ert-settings-hidden')).toBe(true);
        await root.buttonNamed('Set by number').click();
        expect(byNumber.hasClass('ert-settings-hidden')).toBe(false);
        expect(byNumber.content).toContain('Epoch offset (Earth days)');
    });
});
