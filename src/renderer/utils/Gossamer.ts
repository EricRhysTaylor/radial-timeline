import type { TimelineItem } from '../../types';
import type { PluginRendererFacade } from '../../utils/sceneHelpers';
import { renderGossamerMonthSpokes } from '../components/MonthSpokes';
import { renderGossamerLayer } from '../gossamerLayer';
import { skipDeletedBeats } from '../../utils/beatSystemState';

export type StageColorMap = Record<string, string> & { Zero: string };

type GossamerOverlayOptions = {
    plugin: PluginRendererFacade;
    scenes: TimelineItem[];
    innerRadius: number;
    actualOuterRadius: number;
    ringStartRadii: number[];
    numRings: number;
    doc: Document;
};

export function renderGossamerOverlay({
    plugin,
    scenes,
    innerRadius,
    actualOuterRadius,
    ringStartRadii,
    numRings,
    doc
}: GossamerOverlayOptions): string {
    if (numRings <= 0) {
        return '';
    }

    // Detect whether any timeline view is in Gossamer mode
    const views = plugin.app.workspace.getLeavesOfType('radial-timeline');
    const isGossamerMode = views.some(leaf => leaf.view?.currentMode === 'gossamer');

    if (!isGossamerMode) {
        return '';
    }

    let svg = '';
    const polar = { innerRadius, outerRadius: actualOuterRadius };
    const outerRingInnerRadius = ringStartRadii[numRings - 1];
    // Render spokes before the gossamer traces so they sit beneath the data layer
    const numActs = Math.max(3, Math.floor(plugin.settings.actCount ?? 3));
    svg += renderGossamerMonthSpokes({ innerRadius, outerRadius: actualOuterRadius, numActs });

    svg += renderGossamerLayer(doc, skipDeletedBeats(scenes, plugin.settings), plugin, polar, outerRingInnerRadius);
    return svg;
}
