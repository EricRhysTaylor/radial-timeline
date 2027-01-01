/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * The timeline of a book that has no notes yet, drawn by the timeline's own
 * renderer: the starter timeline with its three empty rings before a drop, and
 * the book's real Narrative timeline in the author's colors after it. The
 * renderer gets settings of its own, so it neither reads nor marks the open book.
 */

import type RadialTimelinePlugin from '../main';
import { applySubplotLabelSizes } from '../renderer/dom/subplotLabelSizes';
import { ZERO_STATE_CENTER_HALF } from '../renderer/layout/LayoutConstants';
import { createTimelineSVG } from '../renderer/TimelineRenderer';
import { assignSubplotColors, subplotColorCss, subplotColorOn, type SubplotPalette } from '../renderer/utils/subplotColors';
import type { TimelineItem } from '../types';
import type { BookProfile, RadialTimelineSettings } from '../types/settings';
import { setAccessibleLabel } from '../utils/domTooltip';
import { timelineSetup } from '../utils/bookSetup';
import { DEFAULT_MAIN_PLOT_NAME, withMainPlotName } from '../utils/mainPlot';
import type { PluginRendererFacade } from '../utils/sceneHelpers';
import { ownWheelIds, renderSvgFromString } from '../utils/svgDom';
import type { DraftTiming } from './draftTiming';
import { whenTextHasClock } from '../utils/whenFormat';
import type { DraftBook, DraftScene } from './importDraft';

const pathOf = (scene: DraftScene): string => `import/${scene.id}`;

/** One item per scene per subplot, numbered as the notes will be: the timeline orders scenes by that number. */
export function timelineItems(book: DraftBook, stage: string, timings?: DraftTiming[]): TimelineItem[] {
    return book.scenes.flatMap((scene, index) => scene.subplots.map((subplot): TimelineItem => ({
        itemType: 'Scene', path: pathOf(scene), title: `${scene.number} ${scene.title}`, date: '', subplot,
        act: String(scene.act), actNumber: scene.act, synopsis: scene.synopsis, status: 'Complete', 'Publish Stage': stage,
        ...(timings && {
            when: timings[index].when, moment: timings[index].clock?.moment, clock: timings[index].clock,
            readsOn: timings[index].readsOn, timeZoneProblem: timings[index].problem,
            whenHasClock: whenTextHasClock(timings[index].When), Duration: timings[index].Duration,
        }),
        rawFrontmatter: scene.chapter ? { Chapter: scene.chapter } : {},
    })));
}

/** Each subplot's ring color, given out as the timeline gives them. */
export function draftSubplotColors(book: DraftBook, palette: SubplotPalette): (subplot: string) => string {
    return withMainPlotName(DEFAULT_MAIN_PLOT_NAME, () => {
        const colors = assignSubplotColors(book.subplots.filter(subplot => subplot.scenes > 0).map(subplot => subplot.name), new Map(), palette);
        return (subplot: string) => subplotColorCss(subplotColorOn(colors, subplot));
    });
}

/** The new book starts with the active book's act labels, and has its own acts and ring colors (utils/bookSetup). */
export function importWheelSettings(settings: RadialTimelineSettings, title: string, actCount: number, subplotColors: readonly string[] = timelineSetup(settings).subplotColors): RadialTimelineSettings {
    const book: BookProfile = { id: 'import', title, sourceFolder: '' };
    return {
        ...settings, books: [book], activeBookId: book.id, timelineScope: 'book', currentMode: 'narrative',
        ...timelineSetup(settings), actCount, subplotColors: [...subplotColors], bookSetups: undefined,
        sortByWhenDate: false, pulseHeatmap: false, showCharacterLanes: false, showCompletionEstimate: false,
        dominantSubplots: {}, timelapseYearSimulation: undefined,
    };
}

export interface ImportWheel {
    /** The hub's box, for the invitation or the book's title. */
    center: HTMLElement;
    /** Light one scene and quiet the rest; null lights them all. */
    light: (sceneId: number | null) => void;
    /** The scene under a pointer event, or null. */
    sceneAt: (event: UIEvent) => number | null;
}

/**
 * The import wheel's own names for the month ring's colors and the status patterns. The first of a name in the window
 * paints every wheel: a timeline in a hidden tab would leave the month ring blank, and a wheel drawn before a color
 * changed in Settings would keep the old pattern on the timeline.
 */
export const ownPaints = (svgMarkup: string): string => svgMarkup.replace(/(id="|url\(#)(linearColors\d+|plaid\w+)/g, '$1import-$2');

/** Draw the wheel in `host`, replacing what it held. With no book it is the starter timeline. */
export function drawImportWheel(plugin: RadialTimelinePlugin, host: HTMLElement, book: DraftBook | null, options: { title: string; stage: string; timings?: DraftTiming[]; openScene: number | null; label: string; ringColors?: readonly string[]; saved?: { items: TimelineItem[]; acts: number; mainPlot: string; chronological: boolean } }): ImportWheel {
    const doc = host.ownerDocument;
    const settings = importWheelSettings(plugin.settings, options.title, options.saved?.acts ?? book?.actCount ?? 3, options.ringColors);
    const mode = (options.saved?.chronological ?? options.timings?.some(row => row.when)) ? 'chronologue' : 'narrative';
    settings.currentMode = mode;
    settings.sortByWhenDate = mode === 'chronologue';
    const facade: PluginRendererFacade = {
        settings: settings as unknown as PluginRendererFacade['settings'], // SAFE: the renderer reads the plugin's settings through this narrower type, as RendererService passes them
        searchState: { ...plugin.searchState, active: false },
        openScenePaths: new Set(options.openScene === null ? [] : [`import/${options.openScene}`]),
        desaturateColor: (hex, amount) => plugin.desaturateColor(hex, amount),
        calculateCompletionEstimate: () => null,
    };
    const { svgString, maxStageColor } = withMainPlotName(options.saved?.mainPlot ?? DEFAULT_MAIN_PLOT_NAME, () =>
        createTimelineSVG(facade, options.saved?.items ?? (book ? timelineItems(book, options.stage, options.timings) : []), { doc, viewMode: mode, wheelOnly: true }));
    host.empty();
    const frame = host.createDiv({ cls: 'radial-timeline-container' });
    frame.setCssProps({ '--rt-max-publish-stage-color': maxStageColor });
    const svg = renderSvgFromString(ownPaints(ownWheelIds(svgString)), frame);
    if (!svg) throw new Error('The import timeline is not well-formed, so nothing could be drawn.');
    svg.setAttribute('data-mode', mode);
    svg.setAttribute('role', 'img');
    setAccessibleLabel(svg, options.label);
    applySubplotLabelSizes(svg);

    const size = 2 * ZERO_STATE_CENTER_HALF;
    const hub = doc.win.createSvg('foreignObject', {
        cls: 'ert-timeline-zero-host', attr: { x: -ZERO_STATE_CENTER_HALF, y: -ZERO_STATE_CENTER_HALF, width: size, height: size },
    });
    const center = doc.win.createDiv({ cls: 'ert-one-drop-hub' });
    hub.appendChild(center);
    svg.querySelector('#timeline-root')?.appendChild(hub);

    const groups = Array.from(svg.querySelectorAll('.rt-scene-group'));
    const idOf = (group: Element | null): number | null => {
        const path = decodeURIComponent(group?.getAttribute('data-path') ?? ''); // SAFE: not on a scene, so there is no path to read
        return path.startsWith('import/') ? Number(path.slice('import/'.length)) : null;
    };
    // Each scene's wedges, title and number square, found once per drawing.
    const parts = new Map<number, Element[]>();
    for (const group of groups) {
        const id = idOf(group);
        if (id === null) continue;
        const pathId = group.querySelector('.rt-scene-path')?.id ?? ''; // SAFE: a group without a wedge has no number square either
        const squares = pathId ? Array.from(svg.querySelectorAll(`[data-scene-id="${CSS.escape(pathId)}"]`)) : [];
        parts.set(id, [...(parts.get(id) ?? []), ...Array.from(group.querySelectorAll('.rt-scene-path, .rt-scene-title')), ...squares]); // SAFE: a scene's first ring starts its list
    }
    const all = Array.from(svg.querySelectorAll('.rt-scene-path, .rt-scene-title, .rt-number-square, .rt-number-text'));
    return {
        center,
        light: (sceneId) => {
            const lit = new Set(sceneId === null ? [] : parts.get(sceneId));
            svg.classList.toggle('scene-hover', sceneId !== null);
            for (const part of all) {
                part.classList.toggle('rt-selected', lit.has(part));
                part.classList.toggle('rt-non-selected', sceneId !== null && !lit.has(part));
            }
        },
        sceneAt: (event) => {
            const node = event.targetNode;
            return idOf(node?.instanceOf(Element) ? node.closest('.rt-scene-group') : null);
        },
    };
}
