import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import type { PlanetaryProfile } from '../types';
import { PlanetaryTimeModal, type PlanetLinkRequest } from './PlanetaryTimeModal';

const panel = vi.hoisted(() => ({ options: null as null | { onLinked(): void; onCancel(): void } }));
vi.mock('../settings/sections/WorldLinkEditor', () => ({
    renderWorldLinkPanel: (_el: unknown, options: { onLinked(): void; onCancel(): void }) => { panel.options = options; },
}));
vi.mock('../services/worldLinkScenes', () => ({
    bookFolderOf: () => 'Book',
    bookLinkNotes: () => [],
    linkBookFolder: () => 'Book',
}));

const MARS: PlanetaryProfile = { id: 'mars-template', label: 'Mars', hoursPerDay: 25, daysPerWeek: 7, daysPerYear: 668 };

/** Planet time opened with the Link panel, and what happens when its Link button saves. */
function opened(request: PlanetLinkRequest) {
    const plugin = { settings: { planetaryProfiles: [MARS] } } as unknown as RadialTimelinePlugin;
    const modal = new PlanetaryTimeModal({} as App, plugin, request);
    const steps: string[] = [];
    vi.spyOn(modal, 'close').mockImplementation(() => { steps.push('Planet time closes'); });
    vi.spyOn(modal as unknown as { renderConverter(): void }, 'renderConverter').mockImplementation(() => { steps.push('bars redraw'); });
    panel.options = null;
    (modal as unknown as { renderLinkPanel(el: HTMLElement): void }).renderLinkPanel({} as HTMLElement);
    return { steps, link: () => panel.options?.onLinked() };
}

describe('Planet time after Link saves', () => {
    it('closes before Scene time opens again, so Scene time is not left on top of it', () => {
        const { steps, link } = opened({ profileId: 'mars-template', scenePath: 'Book/18 Morning Edition.md', onLinked: () => { steps.push('Scene time opens'); } });
        link();
        expect(steps).toEqual(['Planet time closes', 'Scene time opens']);
    });

    it('stays open from the right-click menu, with the bars drawing the saved link', () => {
        const { steps, link } = opened({ profileId: 'mars-template', scenePath: 'Book/18 Morning Edition.md' });
        link();
        expect(steps).toEqual(['bars redraw']);
    });
});
