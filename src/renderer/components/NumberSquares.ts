import type { TimelineItem } from '../../types';
import { escapeXml, formatNumber } from '../../utils/svg';
import { getSceneState, buildSquareClasses, buildTextClasses, extractGradeFromScene, isBeatNote, type PluginRendererFacade, sceneKey, shouldFillMissingWhenSquare, usesWhenOrdering } from '../../utils/sceneHelpers';
import { getScenePrefixNumber, getNumberSquareSize } from '../../utils/text';
import { fitNumberSquareScales, generateNumberSquareGroup, makeSceneId } from '../../utils/numberSquareHelpers';
import { sceneMarkTransform, thinDenseNumbers } from '../utils/DenseNumbers';
import { getTimelineScope } from '../../utils/books';
import { getTimelineSegmentCount } from '../utils/TimelineSegments';
import { type PositionInfo } from '../utils/SceneLayout';
import { getMainPlotName } from '../../utils/mainPlot';

interface SubplotRingPlacement {
  ring: number;
  segment: number;
  sceneIndex: number;
  startAngle: number;
  endAngle: number;
  radius: number;
}

/**
 * Where a scene's number square sits on its subplot ring.
 *
 * Both number-square passes (standard mode, and the inner rings under All
 * Scenes mode) place squares the same way; this is that placement, once.
 * Returns null when the scene has no place on a ring — a square drawn at a
 * derived-but-wrong angle is worse than no square.
 */
function resolveSubplotRingPlacement(params: {
  scene: TimelineItem;
  masterSubplotOrder: string[];
  NUM_RINGS: number;
  ringStartRadii: number[];
  ringWidths: number[];
  scenesByActAndSubplot: Record<number, Record<string, TimelineItem[]>>;
  sortByWhen: boolean;
  isSagaScope: boolean;
  totalSegments: number;
  /** Sequence alignment: outer-ring angles keyed by scene. Absent in Fill. */
  outerPositionByKey?: Map<string, PositionInfo>;
}): SubplotRingPlacement | null {
  const {
    scene, masterSubplotOrder, NUM_RINGS, ringStartRadii, ringWidths,
    scenesByActAndSubplot, sortByWhen, isSagaScope, totalSegments, outerPositionByKey
  } = params;

  const subplot = scene.subplot && scene.subplot.trim().length > 0 ? scene.subplot : getMainPlotName();
  const subplotIndex = masterSubplotOrder.indexOf(subplot);
  if (subplotIndex === -1) return null;
  const ring = NUM_RINGS - 1 - subplotIndex;
  if (ring < 0 || ring >= NUM_RINGS) return null;

  // When date sorting collapses every scene into one full-circle segment.
  const rawSegment = sortByWhen
    ? 0
    : (isSagaScope
      ? (typeof scene.bookIndex === 'number' ? scene.bookIndex : 0)
      : ((scene.actNumber !== undefined ? scene.actNumber : 1) - 1));
  // Clamp to the nearest valid segment so this lookup agrees with how
  // Precompute.ts bucketed the scene — an unclamped index misses the scene
  // entirely and re-derives a wrapped-around angle.
  const segment = Math.min(Math.max(rawSegment, 0), totalSegments - 1);

  const ringScenes = ((scenesByActAndSubplot[segment] && scenesByActAndSubplot[segment][subplot]) || [])
    .filter(s => !isBeatNote(s));
  // Match by canonical key, not object identity: the scene handed to this
  // function is often a different instance than the one in the bucket.
  const key = sceneKey(scene);
  const sceneIndex = ringScenes.findIndex(s => sceneKey(s) === key);
  if (sceneIndex === -1) return null;

  // Sequence alignment: the square follows its arc to the outer-ring angle.
  // No counterpart means the arc was not drawn either, so neither is the square.
  let startAngle: number;
  let endAngle: number;
  if (outerPositionByKey) {
    const aligned = outerPositionByKey.get(key);
    if (!aligned) return null;
    startAngle = aligned.startAngle;
    endAngle = aligned.endAngle;
  } else {
    const segmentSpan = sortByWhen ? 2 * Math.PI : (2 * Math.PI) / totalSegments;
    const segmentStart = sortByWhen ? -Math.PI / 2 : (segment * 2 * Math.PI) / totalSegments - Math.PI / 2;
    startAngle = segmentStart + (sceneIndex * (segmentSpan / ringScenes.length));
    endAngle = startAngle + segmentSpan / ringScenes.length;
  }

  const innerR = ringStartRadii[ring];
  return {
    ring,
    segment,
    sceneIndex,
    startAngle,
    endAngle,
    radius: innerR + (ringWidths[ring] / 2)
  };
}


/**
 * One number square, placed and classed but not yet sized to its ring.
 * The passes below collect these; renderNumberSquareSpecs fits every square
 * on a ring to one size, then draws them.
 */
export interface NumberSquareSpec {
  x: number;
  y: number;
  angle: number;
  endAngle: number;
  /** The act (or book) the square sits in, and whether its ring is the outermost. */
  act: number;
  outer: boolean;
  radius: number;
  /** The ring band the square sits on. */
  ringInner: number;
  ringWidth: number;
  /** Today's size, before fitting. */
  size: { width: number; height: number };
  squareClasses: string;
  textClasses: string;
  sceneId: string;
  number: string;
  grade?: string;
  subplotColor?: string;
  dataAttrs?: Record<string, string | number | boolean | null | undefined>;
  /** Standard mode records each square in sceneNumbersMap. */
  recordInMap: boolean;
}

/**
 * State classes for a square and its number. A graded square carries its
 * grade on both: the square takes the grade fill, the number turns white.
 */
function squareStateClasses(scene: TimelineItem, plugin: PluginRendererFacade, viewMode: string, grade: string | undefined): { squareClasses: string; textClasses: string } {
  const { isSceneOpen, isSearchMatch, hasEdits } = getSceneState(scene, plugin);
  let squareClasses = buildSquareClasses(isSceneOpen, isSearchMatch, hasEdits);
  let textClasses = buildTextClasses(isSceneOpen, isSearchMatch, hasEdits);
  if (grade) {
    squareClasses += ` rt-grade-${grade}`;
    textClasses += ` rt-grade-${grade}`;
  }
  if (shouldFillMissingWhenSquare(scene, viewMode)) {
    squareClasses += ' rt-missing-when';
    textClasses += ' rt-missing-when';
  }
  return { squareClasses, textClasses };
}

/** The outer all-scenes ring, one segment (act or book) at a time. */
export function collectOuterRingNumberSquares(params: {
  plugin: PluginRendererFacade;
  /** The mode of the timeline being drawn. */
  viewMode: string;
  act: number;
  ringOuter: number;
  ringInner: number;
  ringWidth: number;
  positions: Map<number, { startAngle: number; endAngle: number }>;
  combined: TimelineItem[];
  sceneGrades: Map<string, string>;
  enableSubplotColors?: boolean;
  resolveSubplotVisual?: (scene: TimelineItem) => { subplotColor: string } | null;
}): NumberSquareSpec[] {
  const { plugin, viewMode, act, ringOuter, ringInner, ringWidth, positions, combined, sceneGrades, enableSubplotColors = false, resolveSubplotVisual } = params;
  const radius = ringInner + ringWidth / 2;
  const specs: NumberSquareSpec[] = [];

  combined.forEach((scene, idx) => {
    if (isBeatNote(scene) || scene.itemType === 'Backdrop') return;
    const number = getScenePrefixNumber(scene.title, scene.number);
    if (!number) return;
    const pos = positions.get(idx);
    if (!pos) return;

    const sceneId = makeSceneId(act, ringOuter, idx, true, true, sceneKey(scene));
    const grade = sceneGrades.get(sceneId);
    const subplotVisual = enableSubplotColors && resolveSubplotVisual ? resolveSubplotVisual(scene) : null;
    specs.push({
      x: radius * Math.cos(pos.startAngle),
      y: radius * Math.sin(pos.startAngle),
      angle: pos.startAngle,
      endAngle: pos.endAngle,
      act,
      outer: true,
      radius,
      ringInner,
      ringWidth,
      size: getNumberSquareSize(number),
      ...squareStateClasses(scene, plugin, viewMode, grade),
      sceneId,
      number,
      grade,
      subplotColor: subplotVisual?.subplotColor,
      dataAttrs: {
        'data-outer-ring': 'true',
        'data-scene-order': idx,
        'data-act': act,
        'data-ring': ringOuter,
        'data-start-angle': formatNumber(pos.startAngle),
        'data-end-angle': formatNumber(pos.endAngle)
      },
      recordInMap: false,
    });
  });
  return specs;
}

function collectSubplotRingNumberSquares(params: {
  plugin: PluginRendererFacade;
  /** The mode of the timeline being drawn. */
  viewMode: string;
  NUM_RINGS: number;
  masterSubplotOrder: string[];
  ringStartRadii: number[];
  ringWidths: number[];
  scenesByActAndSubplot: Record<number, Record<string, TimelineItem[]>>;
  scenes: TimelineItem[];
  sceneGrades: Map<string, string>;
  enableSubplotColors?: boolean;
  resolveSubplotVisual?: (scene: TimelineItem) => { subplotColor: string } | null;
  outerPositionByKey?: Map<string, PositionInfo>;
  /** All Scenes mode: the outer ring is squared by the outer pass. */
  skipOuterRing: boolean;
  /** All Scenes mode reads each scene's grade here; standard mode's grades are already in sceneGrades. */
  readGrades: boolean;
  recordInMap: boolean;
}): NumberSquareSpec[] {
  const { plugin, viewMode, NUM_RINGS, masterSubplotOrder, ringStartRadii, ringWidths, scenesByActAndSubplot, scenes, sceneGrades, enableSubplotColors = false, resolveSubplotVisual, outerPositionByKey, skipOuterRing, readGrades, recordInMap } = params;
  const isSagaScope = getTimelineScope(plugin.settings) === 'saga';
  const totalSegments = getTimelineSegmentCount(plugin.settings);
  const sortByWhen = usesWhenOrdering(viewMode, plugin.settings);
  const specs: NumberSquareSpec[] = [];

  scenes.forEach((scene) => {
    if (isBeatNote(scene) || scene.itemType === 'Backdrop') return;
    const number = getScenePrefixNumber(scene.title, scene.number);
    if (!number) return;

    const placement = resolveSubplotRingPlacement({
      scene,
      masterSubplotOrder,
      NUM_RINGS,
      ringStartRadii,
      ringWidths,
      scenesByActAndSubplot,
      sortByWhen,
      isSagaScope,
      totalSegments,
      outerPositionByKey
    });
    if (!placement) return;
    // The outermost subplot (masterSubplotOrder[0], whatever its name) owns
    // the ring that shows every scene in All Scenes mode, and the outer-ring
    // pass already squared those scenes. Drawing them again here, at this
    // subplot's own spacing, interleaves duplicate numbers on the outer ring.
    if (skipOuterRing && placement.ring === NUM_RINGS - 1) return;

    const sceneId = makeSceneId(placement.segment, placement.ring, placement.sceneIndex, false, false, sceneKey(scene));
    if (readGrades) extractGradeFromScene(scene, sceneId, sceneGrades, plugin);
    const grade = sceneGrades.get(sceneId);
    const subplotVisual = enableSubplotColors && resolveSubplotVisual ? resolveSubplotVisual(scene) : null;
    specs.push({
      x: placement.radius * Math.cos(placement.startAngle),
      y: placement.radius * Math.sin(placement.startAngle),
      angle: placement.startAngle,
      endAngle: placement.endAngle,
      act: placement.segment,
      outer: placement.ring === NUM_RINGS - 1,
      radius: placement.radius,
      ringInner: ringStartRadii[placement.ring],
      ringWidth: ringWidths[placement.ring],
      size: getNumberSquareSize(number),
      ...squareStateClasses(scene, plugin, viewMode, grade),
      sceneId,
      number,
      grade,
      subplotColor: subplotVisual?.subplotColor,
      recordInMap,
    });
  });
  return specs;
}

/** The subplot rings inside the outer all-scenes ring (All Scenes mode). */
export function collectInnerRingsNumberSquaresAllScenes(params: {
  plugin: PluginRendererFacade;
  /** The mode of the timeline being drawn. */
  viewMode: string;
  NUM_RINGS: number;
  masterSubplotOrder: string[];
  ringStartRadii: number[];
  ringWidths: number[];
  scenesByActAndSubplot: Record<number, Record<string, TimelineItem[]>>;
  scenes: TimelineItem[];
  sceneGrades: Map<string, string>;
  enableSubplotColors?: boolean;
  resolveSubplotVisual?: (scene: TimelineItem) => { subplotColor: string } | null;
  outerPositionByKey?: Map<string, PositionInfo>;
}): NumberSquareSpec[] {
  return collectSubplotRingNumberSquares({ ...params, skipOuterRing: true, readGrades: true, recordInMap: false });
}

/** Every subplot ring, each scene on its own subplot's ring (standard mode). */
export function collectNumberSquaresStandard(params: {
  plugin: PluginRendererFacade;
  /** The mode of the timeline being drawn. */
  viewMode: string;
  NUM_RINGS: number;
  masterSubplotOrder: string[];
  ringStartRadii: number[];
  ringWidths: number[];
  scenesByActAndSubplot: Record<number, Record<string, TimelineItem[]>>;
  scenes: TimelineItem[];
  sceneGrades: Map<string, string>;
  enableSubplotColors?: boolean;
  resolveSubplotVisual?: (scene: TimelineItem) => { subplotColor: string } | null;
}): NumberSquareSpec[] {
  return collectSubplotRingNumberSquares({ ...params, skipOuterRing: false, readGrades: false, recordInMap: true });
}

/** Half of a mark's length along the spoke. */
const MARK_HALF_LENGTH = 6.5;

/**
 * A scene's grade mark on a thinned ring: a short bar along its spoke, in the
 * colour its number square would have. Turning the group moves it with its
 * scene (SceneInteractionManager).
 */
function renderSceneMark(spec: NumberSquareSpec, mark: { radius: number; angle: number; width: number }): string {
  const states = spec.squareClasses.split(' ');
  const classes = ['ert-scene-mark'];
  if (states.includes('rt-missing-when')) classes.push('ert-mark-missing-when');
  if (states.includes('rt-has-edits')) classes.push('ert-mark-has-edits');
  const grade = states.find(name => name.startsWith('rt-grade-'))?.slice('rt-grade-'.length);
  const w = formatNumber(mark.width);
  return `<rect class="${classes.join(' ')}"${grade ? ` data-grade="${escapeXml(grade)}"` : ''} data-scene-id="${escapeXml(spec.sceneId)}"`
    + ` x="${formatNumber(mark.radius - MARK_HALF_LENGTH)}" y="${formatNumber(-mark.width / 2)}" width="${MARK_HALF_LENGTH * 2}" height="${w}"`
    + ` rx="${formatNumber(mark.width * 0.35)}" transform="${sceneMarkTransform(mark.angle)}" />`;
}

/**
 * Fit every square to its ring (fitNumberSquareScales), then draw them in one
 * group. `titleClearance` is how far in from a ring's outer edge the scene
 * titles reach. `dense` thins the numbers of a crowded act (DenseNumbers.ts);
 * hidden squares are drawn last, so one that shows sits above its neighbours.
 */
export function renderNumberSquareSpecs(
  specs: NumberSquareSpec[],
  titleClearance: number,
  sceneNumbersMap?: Map<string, { number: string; x: number; y: number; width: number; height: number }>,
  labelScale = 1,
  dense?: { allScenesOuterRing: boolean; segments: number }
): string {
  const scales = fitNumberSquareScales(specs.map(spec => ({
    ringInner: spec.ringInner,
    ringWidth: spec.ringWidth,
    radius: spec.radius,
    angle: spec.angle,
    width: spec.size.width,
    height: spec.size.height,
  })), titleClearance, labelScale);

  const density = dense ? thinDenseNumbers(specs.map(spec => ({ ...spec, width: spec.size.width })), dense) : [];
  const marks = specs.map((spec, i) => {
    const mark = density[i]?.mark;
    return mark ? renderSceneMark(spec, mark) : '';
  }).join('');
  const order = specs.map((_, i) => i).sort((a, b) => Number(!!density[a]?.thinned) - Number(!!density[b]?.thinned));

  let svg = '<g class="rt-number-squares">';
  if (marks) svg += `<g class="ert-scene-marks">${marks}</g>`;
  order.forEach(i => {
    const spec = specs[i];
    const thinned = density[i]?.thinned ? ' ert-number-thinned' : '';
    const scale = scales[i];
    const size = { width: spec.size.width * scale, height: spec.size.height * scale };
    if (spec.recordInMap && sceneNumbersMap) {
      sceneNumbersMap.set(spec.sceneId, { number: spec.number, x: spec.x, y: spec.y, width: size.width, height: size.height });
    }
    svg += generateNumberSquareGroup(
      spec.x,
      spec.y,
      size,
      spec.squareClasses + thinned,
      spec.sceneId,
      spec.number,
      spec.textClasses + thinned,
      spec.grade,
      {
        cornerRadius: 4,
        subplotColor: spec.subplotColor,
        dataAttrs: spec.dataAttrs,
        scale,
      }
    );
  });
  svg += '</g>';
  return svg;
}
