import { timelineSetup } from '../../utils/bookSetup';
import type { TimelineItem } from '../../types';
import type { PluginRendererFacade } from '../../utils/sceneHelpers';
import { renderGossamerMonthSpokes } from '../components/MonthSpokes';
import { renderGossamerLayer } from '../gossamerLayer';
import { skipDeletedBeats } from '../../utils/beatSystemState';

export type StageColorMap = Record<string, string> & { Zero: string };

type GossamerOverlayOptions = {
    plugin: PluginRendererFacade;
    /** The mode of the timeline being drawn. */
    viewMode: string;
    scenes: TimelineItem[];
    innerRadius: number;
    actualOuterRadius: number;
    ringStartRadii: number[];
    numRings: number;
    doc: Document;
};

export function renderGossamerOverlay({
    plugin,
    viewMode,
    scenes,
    innerRadius,
    actualOuterRadius,
    ringStartRadii,
    numRings,
    doc
}: GossamerOverlayOptions): string {
    if (numRings <= 0 || viewMode !== 'gossamer') {
        return '';
    }

    let svg = '';
    const polar = { innerRadius, outerRadius: actualOuterRadius };
    const outerRingInnerRadius = ringStartRadii[numRings - 1];
    // Render spokes before the gossamer traces so they sit beneath the data layer
    const numActs = timelineSetup(plugin.settings).actCount;
    svg += renderGossamerMonthSpokes({ innerRadius, outerRadius: actualOuterRadius, numActs });

    svg += renderGossamerLayer(doc, skipDeletedBeats(scenes, plugin.settings), plugin, polar, outerRingInnerRadius);
    return svg;
}
