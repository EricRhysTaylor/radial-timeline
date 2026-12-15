import { describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../main';
import { openPlanetaryTime } from './openPlanetaryTime';

const opened = vi.hoisted(() => [] as Array<{ plugin: unknown; link: unknown }>);
vi.mock('../modals/PlanetaryTimeModal', () => ({
    PlanetaryTimeModal: class {
        constructor(_app: unknown, private plugin: unknown, private link?: unknown) {}
        open(): void { opened.push({ plugin: this.plugin, link: this.link }); }
    },
}));
vi.mock('./obsidianInternals', () => ({ openSettingsTab: () => { throw new Error('Settings opened'); } }));

describe('Open Planet time (Chronologue’s notice, Settings, Scene time and the right-click menu)', () => {
    it('opens the Planet time window, not Settings', () => {
        const settingsTab = { setActiveTab: vi.fn(), revealSettingsSection: vi.fn() };
        const plugin = { app: {}, settingsTab } as unknown as RadialTimelinePlugin;
        opened.length = 0;
        openPlanetaryTime(plugin);
        expect(opened).toEqual([{ plugin, link: undefined }]);
        expect(settingsTab.setActiveTab).not.toHaveBeenCalled();
    });

    it('opens the Link panel for a world, with a scene picked', () => {
        const plugin = { app: {} } as unknown as RadialTimelinePlugin;
        opened.length = 0;
        openPlanetaryTime(plugin, { profileId: 'mars-template', scenePath: 'Book/18 Morning Edition.md' });
        expect(opened).toEqual([{ plugin, link: { profileId: 'mars-template', scenePath: 'Book/18 Morning Edition.md' } }]);
    });
});
