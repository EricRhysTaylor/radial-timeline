import { renderTimeReferenceMarkers } from '../../chronologue/timeReferences/render';
import type { TimelineItem } from '../../types';
import { formatNumber, escapeXml } from '../../utils/svg';
import { parseSceneTitle } from '../../utils/text';
import {
    isBeatNote,
    type PluginRendererFacade,
    sceneKey
} from '../../utils/sceneHelpers';
import { sceneMoment } from '../../utils/timeZones';
import { makeSceneId } from '../../utils/numberSquareHelpers';
import {
    TEXTPATH_START_OFFSET_PX,
    BEAT_TEXT_RADIUS,
    PADDING_RENDER_PX,
    sceneTitleInset
} from '../layout/LayoutConstants';
import { alignPositionsToOuterRing, computePositions, computeVoidSpans, type PositionInfo } from '../utils/SceneLayout';
import { buildOuterRingSequence } from '../utils/OuterRingSequence';
import { createSceneTitleInk } from '../utils/sceneTitleInk';
import { getFillForScene, sceneFillRules } from '../utils/SceneFill';
import { statusLooks } from '../utils/statusLook';
import { toBeatRingLabel } from '../utils/LabelMetrics';
import { estimateBeatLabelWidth } from '../utils/FontMetricsCache';
import { sceneArcPath, renderVoidCellPath } from '../components/SceneArcs';
import { buildTextPath, FLIPPED_TITLE_DY, isTitleFlipped } from '../components/SceneTitlePath';
import { renderSceneGroup } from '../components/Scenes';
import { modeHasAllScenesOuterRing, shouldRenderStoryBeats, usesSequenceAlignment } from '../modules/ModeRenderingHelpers';
import type { StageColorMap } from '../utils/Gossamer';
import { timelineTextSizes } from '../../utils/readability';
import type { OuterRingChapterBoundaryGeometry } from '../components/ChapterMarkers';
import { getTimelineScope } from '../../utils/books';
import { getMainPlotName } from '../../utils/mainPlot';

export interface RingRenderContext {
    plugin: PluginRendererFacade;
    /** The mode of the timeline being drawn. */
    viewMode: string;
    document?: Document;
    compressedTime?: boolean;
    scenes: TimelineItem[];
    actsToRender: number;
    sortByWhen: boolean;
    isChronologueMode: boolean;
    forceChronological: boolean;
    masterSubplotOrder: string[];
    /** The render's one subplot color lookup (TimelineRenderer); a scene with no subplot paints as the main plot. */
    subplotColorFor: (subplot: string | undefined) => string;
    ringStartRadii: number[];
    ringWidths: number[];
    scenesByActAndSubplot: Record<number, Record<string, TimelineItem[]>>;
    PUBLISH_STAGE_COLORS: StageColorMap;
    beatLabelFontSize: number;
    beatTextRadius?: number;
    sizes?: ReturnType<typeof timelineTextSizes>;
    /** Chronologue titles, painted above the fixed subplot headlines. */
    foregroundElements: string[];
    /** Time references, painted above the Chronologue overlays (backdrops, micro-backdrops, seam dates). */
    referenceElements: string[];
    /**
     * Filled by this renderer: where each scene sits on the all-scenes outer
     * ring. Chronologue's duration and backbone arcs read it afterwards.
     */
    outerRingPositionByKey?: Map<string, PositionInfo>;
    outerRingChapterBoundaryGeometry?: Map<string, OuterRingChapterBoundaryGeometry>;
    maxStageColor?: string; // Shared project stage color for Gossamer beat strokes.
}

/** A scene narrower than this at its outer edge gets a fainter outline, or the lines hide its color. */
const THIN_SCENE_PX = 12;

export function renderRings(ctx: RingRenderContext): string {
    const {
        plugin,
        scenes,
        actsToRender,
        sortByWhen,
        isChronologueMode,
        forceChronological,
        masterSubplotOrder,
        subplotColorFor,
        ringStartRadii,
        ringWidths,
        scenesByActAndSubplot,
        PUBLISH_STAGE_COLORS,
        outerRingPositionByKey,
        outerRingChapterBoundaryGeometry
    } = ctx;

    let svg = '';
    const looks = statusLooks(plugin.settings);
    const titleInk = createSceneTitleInk(ctx.document, ctx.viewMode, { looks, stageColors: PUBLISH_STAGE_COLORS });
    // Keep the live title in its scene group for hover, clipping and updates.
    // A single SVG use paints that same title above the fixed subplot headlines.
    const renderTitle = (sceneId: string, pathId: string, text: string, fill: string, isOpen: boolean, flipped: boolean): string => {
        const id = `scene-title-${sceneId}`;
        const clip = `clip-path="url(#clip-${sceneId})"`;
        const dy = flipped ? ` dy="${FLIPPED_TITLE_DY}"` : '';
        const title = `<text id="${id}" class="rt-scene-title${isOpen ? ' rt-scene-is-open' : ''}" ${isChronologueMode ? '' : clip}${dy} data-scene-id="${sceneId}" color="${titleInk(fill)}"><textPath href="#${pathId}" startOffset="${TEXTPATH_START_OFFSET_PX}">${text}</textPath></text>`;
        if (!isChronologueMode) return title;
        ctx.foregroundElements.push(`<use href="#${id}" ${clip} class="rt-scene-title-use" data-scene-id="${sceneId}" pointer-events="none" />`);
        return `<defs>${title}</defs>`;
    };
    const sizes = ctx.sizes ?? timelineTextSizes();
    const NUM_RINGS = masterSubplotOrder.length;
    const beatTextRadius = ctx.beatTextRadius ?? BEAT_TEXT_RADIUS;

    const fillRules = sceneFillRules(ctx.viewMode, plugin.settings);
    const isSagaScope = getTimelineScope(plugin.settings) === 'saga';
    const isSequenceAlignment = usesSequenceAlignment(ctx.viewMode, plugin);

    // Loop through Acts
    for (let act = 0; act < actsToRender; act++) {
        // Populated by this act's outer ring (drawn first, at ringOffset 0) and
        // read by its subplot rings. Stays undefined when there is no
        // all-scenes outer ring to align against.
        let outerPositionByKey: Map<string, PositionInfo> | undefined;
        const totalRings = NUM_RINGS;
        const subplotCount = masterSubplotOrder.length;
        const ringsToUse = Math.min(subplotCount, totalRings);
        const maxRingOffset = ringsToUse;
        
        for (let ringOffset = 0; ringOffset < maxRingOffset; ringOffset++) {
            const ring = totalRings - ringOffset - 1; // Start from outermost

            const innerR = ringStartRadii[ring];
            const outerR = innerR + ringWidths[ring];

            // Calculate angles
            let startAngle: number;
            let endAngle: number;

            if (sortByWhen) {
                startAngle = -Math.PI / 2;
                endAngle = (3 * Math.PI) / 2;
            } else {
                // Manuscript mode: divide full circle by configured acts
                startAngle = (act * 2 * Math.PI) / actsToRender - Math.PI / 2;
                endAngle = ((act + 1) * 2 * Math.PI) / actsToRender - Math.PI / 2;
            }

            const subplot = masterSubplotOrder[ringOffset];
            if (subplot === 'Backdrop' || subplot === 'MicroBackdrop') continue; // SKIP VIRTUAL BACKDROP SUBPLOTS

            const isOuterRing = ringOffset === 0;

            // --- Outer Ring Special Handling ---
            if (isOuterRing && modeHasAllScenesOuterRing(ctx.viewMode)) {
                const sequence = buildOuterRingSequence({
                    scenes,
                    segment: act,
                    isSagaScope,
                    sortByWhen,
                    forceChronological,
                    compressedTime: ctx.compressedTime,
                    includeBeats: !isChronologueMode && shouldRenderStoryBeats(ctx.viewMode, plugin),
                    masterSubplotOrder,
                    dominantSubplots: plugin.settings.dominantSubplots,
                    innerR,
                    outerR,
                    startAngle,
                    endAngle
                });
                const { items: sortedCombined, positions } = sequence;
                outerPositionByKey = sequence.positionByKey;

                // A stored preference that matches no candidate is stale — drop it.
                const dominantSubplots = plugin.settings.dominantSubplots;
                if (dominantSubplots) {
                    sequence.staleDominantPaths.forEach(path => { delete dominantSubplots[path]; });
                }

                // Publish this act's outer-ring angles for later passes
                // (Chronologue's duration and backbone arcs).
                if (outerRingPositionByKey) {
                    sequence.positionByKey.forEach((position, key) => outerRingPositionByKey.set(key, position));
                }

                // Render
                let ringScenesSvg = '';
                sortedCombined.forEach((scene, idx) => {
                    const { text } = parseSceneTitle(scene.title || '', scene.number);
                    const position = positions.get(idx)!;
                    const sceneStartAngle = position.startAngle;
                    const sceneEndAngle = position.endAngle;

                    const effectiveOuterR = isBeatNote(scene) ? (outerR + 2) : outerR;

                    // Capture beat angles for Gossamer. A timeline in another mode has its own
                    // rings, so it leaves the Gossamer timeline's angles alone.
                    if (ctx.viewMode === 'gossamer' && isBeatNote(scene) && scene.title) {
                        const titleWithoutNumber = scene.title.replace(/^\s*\d+(?:\.\d+)?\s+/, '').trim();
                        const center = (sceneStartAngle + sceneEndAngle) / 2;
                        plugin._beatAngles?.set(titleWithoutNumber, center);
                        if (!plugin._beatSlices) plugin._beatSlices = new Map();
                        plugin._beatSlices.set(titleWithoutNumber, {
                            startAngle: sceneStartAngle,
                            endAngle: sceneEndAngle,
                            innerR: innerR,
                            outerR: effectiveOuterR
                        });
                    }

                    const titleInset = sceneTitleInset(sizes.title);
                    const textPathRadius = Math.max(innerR, outerR - titleInset);
                    const titleFlipped = isTitleFlipped(sceneStartAngle, sceneEndAngle);

                    const color = getFillForScene(scene, PUBLISH_STAGE_COLORS, subplotColorFor, fillRules.completedBySubplot, fillRules.bySubplot, false, fillRules.pulseHeatmap, looks);
                    const arcPathStr = sceneArcPath(innerR, effectiveOuterR, sceneStartAngle, sceneEndAngle);
                    const sceneUniqueKey = sceneKey(scene);
                    const sceneId = makeSceneId(act, ring, idx, true, true, sceneUniqueKey);

                    if (!isBeatNote(scene) && scene.path) {
                        outerRingChapterBoundaryGeometry?.set(scene.path, {
                            startAngle: sceneStartAngle,
                            outerR: effectiveOuterR
                        });
                    }


                    let sceneClasses = 'rt-scene-path';
                    if (scene.path && plugin.openScenePaths.has(scene.path)) sceneClasses += ' rt-scene-is-open';
                    if ((sceneEndAngle - sceneStartAngle) * outerR < THIN_SCENE_PX) sceneClasses += ' ert-scene-thin';

                    // Beat title estimation
                    const rawTitleFull = (() => {
                        const full = scene.title || '';
                        const m = full.match(/^(?:\s*\d+(?:\.\d+)?\s+)?(.+)/);
                        return m ? m[1] : full;
                    })();

                    const estimatedWidth = isBeatNote(scene)
                        ? estimateBeatLabelWidth(rawTitleFull, ctx.beatLabelFontSize, PADDING_RENDER_PX * sizes.labelScale)
                        : 0;
                    // Holding Shift swaps every ring label to its In This Book name
                    // (BeatNameKeyController → showBeatLabels); both names ride here.
                    const inThisBook = isBeatNote(scene) ? scene['In This Book'] : undefined;
                    const beatLabelNameAttrs = inThisBook
                        ? ` data-beat-label-canonical="${escapeXml(rawTitleFull)}" data-beat-label-in-book="${escapeXml(toBeatRingLabel(inThisBook))}"`
                        : '';
                    const labelStartAngle = sceneStartAngle;
                    const labelEndAngle = sceneStartAngle + (estimatedWidth / beatTextRadius);
                    const desiredAngleArc = labelEndAngle - labelStartAngle;
                    const largeArcFlag = desiredAngleArc > Math.PI ? 1 : 0;

                    const subplotIdxAttr = (() => {
                        const name = scene.subplot && scene.subplot.trim().length > 0 ? scene.subplot : getMainPlotName();
                        return Math.max(0, masterSubplotOrder.indexOf(name));
                    })();
                    const subplotColor = subplotColorFor(scene.subplot);

                    const plotStrokeAttr = (() => {
                        if (isBeatNote(scene)) {
                            // In Gossamer mode, use the same project stage color as the rest of the timeline.
                            const isGossamerMode = ctx.viewMode === 'gossamer';
                            if (isGossamerMode && ctx.maxStageColor) {
                                return `stroke="${ctx.maxStageColor}" stroke-width="2"`;
                            }
                            // Otherwise use the beat's own publish stage
                            const publishStage = scene['Publish Stage'] || 'Zero';
                            const stageColor = PUBLISH_STAGE_COLORS[publishStage] || PUBLISH_STAGE_COLORS.Zero;
                            return `stroke="${stageColor}" stroke-width="2"`;
                        }
                        return '';
                    })();

                    ringScenesSvg += `
                        ${renderSceneGroup({
                            scene,
                            act,
                            ring,
                            idx,
                            innerR,
                            outerR: effectiveOuterR,
                            startAngle: sceneStartAngle,
                            endAngle: sceneEndAngle,
                            subplotIdxAttr,
                            subplotColor,
                            titleInset
                        })}
                            <path id="${sceneId}"
                                  d="${arcPathStr}" 
                                  fill="${color}" 
                                  ${plotStrokeAttr}${isChronologueMode && sceneMoment(scene) === null ? ' data-undated="true"' : ''}
                                  class="${sceneClasses}"/>
                            ${!isBeatNote(scene) ? `
                            <path id="textPath-${act}-${ring}-outer-${idx}" 
                                  d="${buildTextPath(textPathRadius, sceneStartAngle, sceneEndAngle, titleFlipped)}" 
                                  fill="none"/>
                            <clipPath id="clip-${sceneId}"><use href="#${sceneId}"/></clipPath>
                            ${renderTitle(sceneId, `textPath-${act}-${ring}-outer-${idx}`, text, color, !!scene.path && plugin.openScenePaths.has(scene.path), titleFlipped)}` : isBeatNote(scene) ? `
                            <g class="ert-beat-label">
                                <path id="plot-label-arc-${act}-${ring}-outer-${idx}"
                                      d="M ${formatNumber(beatTextRadius * Math.cos(labelStartAngle))} ${formatNumber(beatTextRadius * Math.sin(labelStartAngle))}
                                         A ${formatNumber(beatTextRadius)} ${formatNumber(beatTextRadius)} 0 ${largeArcFlag} 1 ${formatNumber(beatTextRadius * Math.cos(labelEndAngle))} ${formatNumber(beatTextRadius * Math.sin(labelEndAngle))}"
                                      data-slice-start="${formatNumber(sceneStartAngle)}" data-radius="${formatNumber(beatTextRadius)}" fill="none"/>
                                <text class="rt-storybeat-title" dy="-3" font-size="${ctx.beatLabelFontSize}"${beatLabelNameAttrs}>
                                    <textPath href="#plot-label-arc-${act}-${ring}-outer-${idx}" startOffset="2">
                                        ${escapeXml(rawTitleFull)}
                                    </textPath>
                                </text>
                            </g>
                            ` : ``}
                        </g>`;
                });

                // Void cells are emitted before the ring's scenes so a scene that
                // grows on hover (Sequence expands into its gap) is not buried
                // under the void fill — SVG paints later siblings on top. Note
                // this order is why scene titles carry an explicit clip: with
                // voids on top they used to mask overflowing titles by accident.
                computeVoidSpans(positions.values(), startAngle, endAngle).forEach(span => {
                    svg += renderVoidCellPath(innerR, outerR, span.startAngle, span.endAngle, {
                        act,
                        ring,
                        isOuterRing: true
                    });
                });
                svg += ringScenesSvg;
                ctx.referenceElements.push(renderTimeReferenceMarkers(sortedCombined, positions, sequence.referenceSlots, innerR, outerR, ring));

                continue; // Continue to next ring loop (which iterates rings for this act)
            }

            // --- Inner Rings (or Outer when toggle off) ---
            const currentScenes = subplot ? (scenesByActAndSubplot[act][subplot] || []) : [];

            if (currentScenes && currentScenes.length > 0) {
                const effectiveScenes = currentScenes.filter(scene => !isBeatNote(scene));

                // Sequence: each scene sits at its outer-ring angle, leaving real
                // gaps where this subplot is absent. Fill: spread across the segment.
                const isAlignedRing = isSequenceAlignment && outerPositionByKey !== undefined;
                const scenePositions = (isAlignedRing && outerPositionByKey)
                    ? alignPositionsToOuterRing(effectiveScenes, outerPositionByKey)
                    : computePositions(innerR, outerR, startAngle, endAngle, effectiveScenes);

                let ringScenesSvg = '';
                effectiveScenes.forEach((scene, idx) => {
                    const { text } = parseSceneTitle(scene.title || '', scene.number);
                    const position = scenePositions.get(idx);
                    if (!position) return;

                    const sceneStartAngle = position.startAngle;
                    const sceneEndAngle = position.endAngle;
                    const titleInset = sceneTitleInset(sizes.title);
                    const textPathRadius = Math.max(innerR, outerR - titleInset);
                    const titleFlipped = isTitleFlipped(sceneStartAngle, sceneEndAngle);

                    const color = getFillForScene(
                        scene,
                        PUBLISH_STAGE_COLORS,
                        subplotColorFor,
                        fillRules.completedBySubplot,
                        fillRules.bySubplot,
                        false,
                        fillRules.pulseHeatmap,
                        looks
                    );

                    const arcPathStr = sceneArcPath(innerR, outerR, sceneStartAngle, sceneEndAngle);
                    const sceneUniqueKey = sceneKey(scene);
                    const sceneId = makeSceneId(act, ring, idx, false, false, sceneUniqueKey);

                    const subplotIdxAttr = (() => {
                        const name = scene.subplot && scene.subplot.trim().length > 0 ? scene.subplot : getMainPlotName();
                        return Math.max(0, masterSubplotOrder.indexOf(name));
                    })();
                    const subplotColor = subplotColorFor(scene.subplot);

                    let sceneClasses = 'rt-scene-path';
                    if (scene.path && plugin.openScenePaths.has(scene.path)) sceneClasses += " rt-scene-is-open";
                    if ((sceneEndAngle - sceneStartAngle) * outerR < THIN_SCENE_PX) sceneClasses += ' ert-scene-thin';


                    ringScenesSvg += `
                        ${renderSceneGroup({
                            scene,
                            act,
                            ring,
                            idx,
                            innerR,
                            outerR,
                            startAngle: sceneStartAngle,
                            endAngle: sceneEndAngle,
                            subplotIdxAttr,
                            subplotColor,
                            titleInset,
                            aligned: isAlignedRing
                        })}
                            <path id="${sceneId}"
                                  d="${arcPathStr}" 
                                  fill="${color}" 
                                  class="${sceneClasses}"/>

                            ${!isBeatNote(scene) ? `
                            <path id="textPath-${act}-${ring}-${idx}" 
                                  d="${buildTextPath(textPathRadius, sceneStartAngle, sceneEndAngle, titleFlipped)}" 
                                  fill="none"/>
                            <clipPath id="clip-${sceneId}"><use href="#${sceneId}"/></clipPath>
                            ${renderTitle(sceneId, `textPath-${act}-${ring}-${idx}`, text, color, !!scene.path && plugin.openScenePaths.has(scene.path), titleFlipped)}` : ``}
                        </g>`;
                });

                // Void cells are emitted before the ring's scenes so a scene that
                // grows on hover (Sequence expands into its gap) is not buried
                // under the void fill — SVG paints later siblings on top. Note
                // this order is why scene titles carry an explicit clip: with
                // voids on top they used to mask overflowing titles by accident.
                computeVoidSpans(scenePositions.values(), startAngle, endAngle).forEach(span => {
                    svg += renderVoidCellPath(innerR, outerR, span.startAngle, span.endAngle, {
                        act,
                        ring,
                        isOuterRing: isOuterRing
                    });
                });
                svg += ringScenesSvg;
            } else {
                // No scenes, render empty void ring
                svg += renderVoidCellPath(innerR, outerR, startAngle, endAngle, {
                    act,
                    ring,
                    isOuterRing: isOuterRing
                });
            }
        }
    }

    return svg;
}
