import { TooltipElement } from '../../tests/mocks/tooltipDom';
import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import type { PlanetaryProfile } from '../types';
import { PlanetaryTimeModal } from './PlanetaryTimeModal';

// Only the host DOM is stubbed; exercise the modal's real field callbacks,
// conversion and YAML output without rebuilding its controls between edits.
vi.mock('../../tests/mocks/obsidian', async importOriginal => {
    const actual = await importOriginal<typeof import('obsidian')>();
    const element = () => Object.assign(new TooltipElement(), { addClass() {}, createDiv: () => element() });
    return {
        ...actual,
        Setting: class extends actual.Setting {
            constructor(parent: HTMLElement) {
                super(parent);
                this.settingEl = element() as unknown as HTMLElement;
                this.controlEl = element() as unknown as HTMLElement;
            }
        },
        ExtraButtonComponent: class {
            extraSettingsEl = element();
            setIcon() { return this; }
            setTooltip() { return this; }
            onClick() { return this; }
        },
    };
});

function converter() {
    const profile: PlanetaryProfile = {
        id: 'qa', label: 'QA Planet', hoursPerDay: 25, daysPerWeek: 5, daysPerYear: 13,
    };
    const plugin = {
        settings: {
            planetaryProfiles: [profile], activePlanetaryProfileId: profile.id,
            planetaryTimeLastDirection: 'planet-to-earth',
        },
    } as unknown as RadialTimelinePlugin;
    const modal = new PlanetaryTimeModal({} as App, plugin);
    const changes = new Map<string, (value: string) => void>();
    modal['inputEl'] = {} as HTMLElement;
    modal['resultEl'] = {} as HTMLElement;
    modal['resultTextEl'] = { setText() {} } as unknown as HTMLElement;
    modal['addPlanetarySelectField'] = (_parent, _icon, _label, _options, _value, onChange, cls) => {
        if (cls) changes.set(cls, onChange);
        return {} as HTMLSelectElement;
    };
    modal['renderPlanetInput']();
    return {
        modal,
        hour: changes.get('ert-planetary-field--hour')!,
        minute: changes.get('ert-planetary-field--minute')!,
    };
}

it('refreshes on calendar saves without focus changes and stops listening on close', () => {
    const listeners = new Set<() => void>();
    const plugin = {
        settings: {},
        settingsTab: {
            onCalendarChange(fn: () => void) {
                listeners.add(fn);
                return () => listeners.delete(fn);
            },
        },
    } as unknown as RadialTimelinePlugin;
    const modal = new PlanetaryTimeModal({} as App, plugin);
    const render = vi.spyOn(modal as unknown as { renderConverter(): void }, 'renderConverter').mockImplementation(() => {});
    modal.onOpen();
    expect(render).toHaveBeenCalledOnce();
    listeners.forEach(fn => fn());
    expect(render).toHaveBeenCalledTimes(2);
    modal.onClose();
    expect(listeners.size).toBe(0);
});

describe('planetary converter consecutive time edits', () => {
    it('preserves the selected hour when minutes change, including hours above 23', () => {
        const { modal, hour, minute } = converter();
        hour('24');
        minute('5');
        expect(modal['planetTimeValue']).toBe('24:05');
        expect(modal['lastYaml']).toContain('@ 24:05');
        minute('30');
        expect(modal['lastYaml']).toContain('@ 24:30');
    });

    it('preserves the selected minutes when hours change repeatedly', () => {
        const { modal, hour, minute } = converter();
        minute('45');
        hour('1');
        expect(modal['planetTimeValue']).toBe('01:45');
        expect(modal['lastYaml']).toContain('@ 01:45');
        hour('0');
        expect(modal['lastYaml']).toContain('@ 00:45');
    });
});

describe('the converter reads Earth dates on the book’s clock', () => {
    function earthConverter(homeTimeZone?: string) {
        const profile: PlanetaryProfile = { id: 'mars', label: 'Mars', hoursPerDay: 24.65, daysPerWeek: 7, daysPerYear: 668 };
        const plugin = {
            settings: {
                planetaryProfiles: [profile], activePlanetaryProfileId: profile.id, planetaryTimeLastDirection: 'earth-to-planet',
                books: [{ id: 'b', title: 'Book', sourceFolder: 'Book', ...(homeTimeZone ? { homeTimeZone } : {}) }], activeBookId: 'b',
            },
        } as unknown as RadialTimelinePlugin;
        const modal = new PlanetaryTimeModal({} as App, plugin);
        modal['resultEl'] = {} as HTMLElement;
        modal['resultTextEl'] = { setText() {} } as unknown as HTMLElement;
        modal['earthDateValue'] = '2025-12-09';
        modal['earthTimeValue'] = '16:00';
        modal['renderResult']();
        return modal;
    }

    it('reads the time in the book’s Setting time zone', () => {
        expect(earthConverter('Asia/Tokyo')['lastMoment']).toBe(Date.UTC(2025, 11, 9, 7, 0));
    });

    it('reads a book with no Setting time zone on the floating clock, as its Whens are read', () => {
        // On a computer in Chicago, the old converter read 16:00 as 22:00 UTC.
        vi.stubEnv('TZ', 'America/Chicago');
        try {
            expect(earthConverter()['lastMoment']).toBe(Date.UTC(2025, 11, 9, 16, 0));
        } finally {
            vi.unstubAllEnvs();
        }
    });

    it('says which clock the Earth fields read', () => {
        expect(earthConverter('Asia/Tokyo')['earthClockDesc']()).toContain('Tokyo');
        expect(earthConverter()['earthClockDesc']()).toContain('no Setting time zone');
    });

    it('converts nothing when the Setting time zone names no zone, and says so', () => {
        const modal = earthConverter('Atlantis/Central');
        expect(modal['lastMoment']).toBeNull();
        expect(modal['earthClockDesc']()).toContain('Atlantis/Central');
    });

    it('writes a year before 1 CE with its sign outside the padding', () => {
        expect(earthConverter()['formatDateInput'](Date.UTC(-44, 2, 15, 12, 0))).toBe('-0044-03-15');
    });
});
