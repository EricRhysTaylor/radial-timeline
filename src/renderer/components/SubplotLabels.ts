import { formatNumber, escapeXml } from '../../utils/svg';
import { getSubplotLabelText } from '../modules/ModeRenderingHelpers';
import type { PluginRendererFacade } from '../../utils/sceneHelpers';

/**
 * Moves the name's baseline inward so its letters sit in the middle of the ring.
 * It is the central line of the Asimovian face: (ascent 1.0em - descent 0.3em) / 2.
 *
 * The name is drawn in a way both browser engines agree on (iPad runs on WebKit):
 * - `dy`, because WebKit ignores `dominant-baseline` on text that follows a path;
 * - from the start of the path, because WebKit drops letters when a stretched name
 *   (`textLength`) is anchored at the path's end.
 * The stretch fills the whole arc, so the name still ends at 12 o'clock.
 */
export const SUBPLOT_LABEL_BASELINE_SHIFT_EM = 0.35;

export function renderSubplotLabels(params: {
  NUM_RINGS: number;
  ringStartRadii: number[];
  ringWidths: number[];
  masterSubplotOrder: string[];
  /** The render's one subplot color lookup; the key and ring drag read each ring's color back from its label. */
  subplotColorFor: (subplot: string) => string;
  plugin: PluginRendererFacade;
}): string {
  const { NUM_RINGS, ringStartRadii, ringWidths, masterSubplotOrder, subplotColorFor, plugin } = params;
  const totalRings = NUM_RINGS;
  const subplotCount = masterSubplotOrder.length;
  const ringsToUse = Math.min(subplotCount, totalRings);
  let svg = '';
  for (let ringOffset = 0; ringOffset < ringsToUse; ringOffset++) {
    const ring = totalRings - ringOffset - 1;
    const subplot = masterSubplotOrder[ringOffset];
    if (!subplot || subplot === 'Backdrop' || subplot === 'MicroBackdrop') continue; // SKIP VIRTUAL BACKDROP LABELS
    const innerR = ringStartRadii[ring];
    const outerR = innerR + ringWidths[ring];
    const labelPathId = `subplot-label-path-${ring}`;
    const labelRadius = (innerR + outerR) / 2;
    const availableHeight = ringWidths[ring];
    const fontSize = Math.floor(availableHeight * 0.95);
    const arcLength = Math.PI / 2; // Act 3 span
    const endAngle = -Math.PI / 2; // 12 o'clock
    const startAngle = endAngle - arcLength;
    const arcPixelLength = labelRadius * arcLength;
    const d = `M ${formatNumber(labelRadius * Math.cos(startAngle))} ${formatNumber(labelRadius * Math.sin(startAngle))} A ${formatNumber(labelRadius)} ${formatNumber(labelRadius)} 0 0 1 ${formatNumber(labelRadius * Math.cos(endAngle))} ${formatNumber(labelRadius * Math.sin(endAngle))}`;
    const isOuterRing = ringOffset === 0;
    const labelRaw = getSubplotLabelText(plugin, subplot, isOuterRing);
    const color = subplotColorFor(subplot);
    svg += `
      <path id="${labelPathId}" d="${d}" fill="none" />
      <g class="subplot-label-group" data-font-size="${fontSize}">
        <text class="rt-subplot-ring-label-text" data-subplot-index="${ringOffset}" data-subplot-name="${escapeXml(subplot)}" data-ring="${ring}" data-subplot-color="${escapeXml(color)}" dy="${SUBPLOT_LABEL_BASELINE_SHIFT_EM}em">
          <textPath href="#${labelPathId}" textLength="${formatNumber(arcPixelLength)}" lengthAdjust="spacingAndGlyphs">${escapeXml(labelRaw)}</textPath>
        </text>
      </g>
    `;
  }
  return svg;
}
