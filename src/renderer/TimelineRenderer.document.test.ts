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
import { PULSE_UNGRADED_FILL } from './utils/SceneFill';

function fakeWindow(vars: Record<string, string>) {
    const style = { getPropertyValue: (name: string) => vars[name] ?? '' };
    return { documentElement: { vars }, body: { vars }, defaultView: { getComputedStyle: () => style } } as unknown as Document; // SAFE: drawing reads only computed variables from the document
}

const palette = Object.fromEntries(DEFAULT_SETTINGS.subplotColors.map((color, i) => [`--rt-subplot-colors-${i}`, color]));

/** A three-scene book as the renderer reads it. */
function book(settings: Partial<typeof DEFAULT_SETTINGS>) {
    const scenes = [1, 2, 3].map(n => ({
        itemType: 'Scene', title: `${n} Scene`, path: `Book/${n} Scene.md`, date: '', subplot: 'Main Plot', act: '1', actNumber: 1, status: 'Todo', 'Publish Stage': 'Zero',
    })) as unknown as TimelineItem[]; // SAFE: the fields a plain scene note yields
    const plugin = { app: { workspace: { getLeavesOfType: () => [] } }, settings: { ...DEFAULT_SETTINGS, ...settings }, openScenePaths: new Set<string>(), searchState: { active: false, results: new Set<string>() }, lastSceneData: scenes, calculateCompletionEstimate: () => null, desaturateColor: (color: string) => color } as unknown as PluginRendererFacade; // SAFE: the facade members a plain narrative draw reads
    return { plugin, scenes };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('createTimelineSVG with another window in front', () => {
    it("draws the book's ring colors, with the inks of the timeline's own window", () => {
        const timelineWindow = fakeWindow({ ...palette, '--rt-subplot-colors-0': '#ffffff' });
        vi.stubGlobal('activeDocument', fakeWindow({}));
        vi.stubGlobal('getComputedStyle', (el: { vars: Record<string, string> }) => ({ getPropertyValue: (name: string) => el.vars[name] ?? '' }));
        vi.stubGlobal('createEl', () => ({ getContext: () => null }));
        const { plugin, scenes } = book({ currentMode: 'narrative', subplotColors: ['#ff0000', ...DEFAULT_SETTINGS.subplotColors.slice(1)] });
        const { svgString } = createTimelineSVG(plugin, scenes, { doc: timelineWindow, viewMode: 'narrative' });
        expect(svgString).toContain('#ff0000');
        expect(svgString).toMatch(/class="rt-scene-title[^"]*"[^>]*color="var\(--ert-color-near-black\)"/);
    });
});

describe('createTimelineSVG with the Heatmap on and two timelines open', () => {
    it.each([['narrative', 'progress', true], ['progress', 'narrative', false]])('draws a timeline in %s by its own mode when another was last put in %s', (viewMode, currentMode, graded) => {
        vi.stubGlobal('getComputedStyle', (el: { vars: Record<string, string> }) => ({ getPropertyValue: (name: string) => el.vars[name] ?? '' }));
        vi.stubGlobal('createEl', () => ({ getContext: () => null }));
        const { plugin, scenes } = book({ currentMode, pulseHeatmap: true });
        const { svgString } = createTimelineSVG(plugin, scenes, { doc: fakeWindow(palette), viewMode });
        expect(svgString.includes(PULSE_UNGRADED_FILL)).toBe(graded);
    });

    it.each(['Todo', 'Completed'])('fills a %s scene on a Progress timeline by its progress, whichever mode was chosen last', status => {
        vi.stubGlobal('getComputedStyle', (el: { vars: Record<string, string> }) => ({ getPropertyValue: (name: string) => el.vars[name] ?? '' }));
        vi.stubGlobal('createEl', () => ({ getContext: () => null }));
        const fills = (currentMode: string) => {
            const { plugin, scenes } = book({ currentMode, pulseHeatmap: true });
            for (const scene of scenes) scene.status = status;
            const { svgString } = createTimelineSVG(plugin, scenes, { doc: fakeWindow(palette), viewMode: 'progress' });
            return new Set([...svgString.matchAll(/<path[^>]*class="rt-scene-path[^>]*>/g)].map(match => /fill="([^"]+)"/.exec(match[0])?.[1]));
        };
        const progress = status === 'Todo' ? 'url(#plaidTodoZero)' : DEFAULT_SETTINGS.publishStageColors.Zero;
        for (const currentMode of ['progress', 'narrative', 'chronologue', 'gossamer']) expect([currentMode, ...fills(currentMode)]).toEqual([currentMode, progress]);
    });
});
