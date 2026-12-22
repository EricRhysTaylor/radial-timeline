/*
 * Turning the plugin off and on (as a plugin update does) with Settings in its
 * own window left "Error rendering timeline" in place of the timeline: the
 * colors were read from the window in front, and Settings has none until
 * Obsidian loads the plugin's stylesheet.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./utils/FontMetricsCache', () => ({ estimateBeatLabelWidth: (title: string) => title.length * 8, getNumberSquareWidthFromCache: () => 20 }));

import { DEFAULT_SETTINGS } from '../settings/defaults';
import type { TimelineItem } from '../types';
import type { PluginRendererFacade } from '../utils/sceneHelpers';
import { createTimelineSVG } from './TimelineRenderer';

function fakeWindow(vars: Record<string, string>) {
    const style = { getPropertyValue: (name: string) => vars[name] ?? '' };
    return { documentElement: { vars }, body: { vars }, defaultView: { getComputedStyle: () => style } } as unknown as Document; // SAFE: drawing reads only computed variables from the document
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('createTimelineSVG with another window in front', () => {
    it("draws with the colors of the timeline's own window", () => {
        const palette = Object.fromEntries(DEFAULT_SETTINGS.subplotColors.map((color, i) => [`--rt-subplot-colors-${i}`, color]));
        const timelineWindow = fakeWindow({ ...palette, '--rt-subplot-colors-0': '#ff0000' });
        vi.stubGlobal('activeDocument', fakeWindow({}));
        vi.stubGlobal('getComputedStyle', (el: { vars: Record<string, string> }) => ({ getPropertyValue: (name: string) => el.vars[name] ?? '' }));
        vi.stubGlobal('createEl', () => ({ getContext: () => null }));
        const scenes = [1, 2, 3].map(n => ({
            itemType: 'Scene', title: `${n} Scene`, path: `Book/${n} Scene.md`, date: '', subplot: 'Main Plot', act: '1', actNumber: 1, status: 'Todo', 'Publish Stage': 'Zero', due: '2027-01-01',
        })) as unknown as TimelineItem[]; // SAFE: the fields a plain scene note yields
        const plugin = { app: { workspace: { getLeavesOfType: () => [] } }, settings: { ...DEFAULT_SETTINGS, currentMode: 'narrative' }, openScenePaths: new Set<string>(), searchState: { active: false, results: new Set<string>() }, lastSceneData: scenes, calculateCompletionEstimate: () => null, desaturateColor: (color: string) => color } as unknown as PluginRendererFacade; // SAFE: the facade members a plain narrative draw reads
        const { svgString } = createTimelineSVG(plugin, scenes, { doc: timelineWindow });
        expect(svgString).toContain('#ff0000');
        expect(svgString).toMatch(/class="rt-scene-title[^"]*"[^>]*color="var\(--ert-color-near-black\)"/);
    });
});
