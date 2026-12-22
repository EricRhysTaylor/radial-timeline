import { compressedRingLayout } from '../../chronologue/compressedRingLayout';
import { computePositions } from './SceneLayout';
/*
 * Helper to generate outer label data for Chronologue mode.
 */

import type { TimelineItem } from '../../types';
import { buildChronologueSceneSequence, type PluginRendererFacade } from '../../utils/sceneHelpers';
import { calculateTimeSpan, dateClock, generateChronologicalTicks, durationSelectionToMs, parseDurationDetail } from '../../utils/date';
import { escapeXml, formatNumber } from '../../utils/svg';
import { startPerfSegment } from '../utils/Performance';
import {
    renderChronologueTimelineArc,
    renderChronologicalBackboneArc,
    type ChronologueSceneEntry
} from '../components/ChronologueTimeline';
import { renderBackdropRing, type BackdropRingLayout } from '../components/BackdropRing';
import { outerLabelArc } from '../components/Months';
import { BACKDROP_RING_HEIGHT, CHRONOLOGUE_BOUNDARY_LINES, PATH_TEXT_MIDDLE_DY_EM, chronologueBoundaryLineDy } from '../layout/LayoutConstants';
import { whenTextNamesDay } from '../../utils/whenFormat';
import { splitWhenEra } from '../../utils/date';
import { FLOATING_ZONE, momentToWallClock, periodMoments, sceneMoment, type WallClock } from '../../utils/timeZones';
import { showsHomeClock } from '../../utils/sceneClock';
import { contextualChronologueLabels } from '../../chronologue/chronologueLabelText';
import {
    renderBackdropMicroRings,
    type BackdropMicroRingLayout,
    type MicroRingSegment,
    type MicroRingTick
} from '../components/BackdropMicroRings';
import { MICRO_RING_GAP, MICRO_RING_WIDTH } from '../layout/LayoutConstants';

export type ChronologueLabel = {
    name: string;
    shortName: string;
    angle: number;
    isMajor?: boolean;
    isFirst?: boolean;
    isLast?: boolean;
    earthDate?: string;
    /** For a year, month or day: when that period starts and ends on the label's clock, in real moments. */
    earthPeriod?: { start: number; end: number };
    /** The clock printed on the rim, independent of the computer's time zone. */
    wall?: WallClock;
    moment?: number;
    precision?: 'year' | 'month' | 'day' | 'time';
    labelKind?: 'year' | 'month' | 'day' | 'time' | 'datetime';
    boundaryAtSeam?: boolean;
    /** The label's scene happens away from its book's home clock. Dates between the start and end wear the away color; the start and end keep their stage colors. */
    away?: boolean;
    /** The label's scene happens on another world: the planetary view shows that world's clock, in the scene's zone. */
    world?: { worldId: string; offsetMinutes: number };
};

/** Reserve room for the range at the seam and prefer changes of year/month. */
export function fitChronologueLabels(labels: ChronologueLabel[], radius: number, labelScale = 1): ChronologueLabel[] {
    const circle = 2 * Math.PI;
    const angle = (value: number) => ((value + Math.PI / 2) % circle + circle) % circle;
    const boundary = labels.filter(label => label.isFirst || label.isLast);
    const reserved = boundary.map(label => {
        const length = Math.min(Math.PI / 4, (Math.max(12, ...label.shortName.split('\n').map(line => [...line].length)) * 10 + 20) / radius);
        if (label.boundaryAtSeam === false) {
            const start = angle(label.angle);
            return { start, end: Math.min(circle, start + length) };
        }
        return label.isFirst ? { start: 0, end: length } : { start: circle - length, end: circle };
    });
    const major = labels.filter(label => label.isMajor && !label.isFirst && !label.isLast);
    const ordered = [...major, ...boundary.filter(label => label.isFirst)]
        .filter(label => label.earthDate).sort((a, b) => (a.moment ?? Date.parse(a.earthDate!)) - (b.moment ?? Date.parse(b.earthDate!)));
    const ranked = major.map((label, index) => {
        const dateIndex = ordered.indexOf(label);
        const previous = dateIndex > 0 ? ordered[dateIndex - 1] : undefined;
        const date = label.wall ?? (label.earthDate ? dateClock(new Date(label.earthDate)) : null);
        const before = previous?.wall ?? (previous?.earthDate ? dateClock(new Date(previous.earthDate)) : null);
        const priority = date && before && date.year !== before.year ? 2 : date && before && date.monthIndex !== before.monthIndex ? 1 : 0;
        return { label, index, priority };
    }).sort((a, b) => b.priority - a.priority || a.index - b.index);
    const selected = new Set<ChronologueLabel>(boundary);
    for (const { label } of ranked) {
        const start = angle(label.angle);
        const length = Math.min(Math.PI / 6, (Math.max(1, ...label.shortName.split('\n').map(line => [...line].length)) * 11 * labelScale + 16) / radius);
        const end = start + length;
        if (end > circle || reserved.some(item => start < item.end && end > item.start)) continue;
        reserved.push({ start, end });
        selected.add(label);
    }
    return labels.map(label => label.isMajor && !selected.has(label)
        ? { ...label, name: '', shortName: '', isMajor: false, earthDate: undefined }
        : label);
}

export function buildChronologueOuterLabels(
    plugin: PluginRendererFacade,
    scenes: TimelineItem[],
    innerR: number,
    outerR: number,
    compressedTime = false,
    labelScale = 1
): ChronologueLabel[] {
    const stopChronoLabels = startPerfSegment(plugin, 'timeline.chronologue-labels');
    const startAngle = -Math.PI / 2;
    const endAngle = (3 * Math.PI) / 2;

    const sortedScenes = buildChronologueSceneSequence(scenes);

    const validDates = sortedScenes
        .map(sceneMoment)
        .filter((moment): moment is number => moment !== null)
        .map(moment => new Date(moment));
    const timeSpan = validDates.length > 0 ? calculateTimeSpan(validDates) : undefined;

    const compressed = compressedTime ? compressedRingLayout(sortedScenes, startAngle, endAngle) : null;
    const positions = compressed?.positions ?? computePositions(innerR, outerR, startAngle, endAngle, sortedScenes);
    const sceneStartAngles = sortedScenes.map((scene, idx) => {
        const range = compressed?.scale.ranges.find(item => item.id === scene.path);
        return range ? compressed!.mapAngle((range.startAngle + range.endAngle) / 2) : positions.get(idx)!.startAngle;
    });
    const sceneAngularSize = compressed ? undefined : positions.get(0)?.angularSize ?? 0; // SAFE: with no first scene there is no width to draw

    // The Local clock labels a scene away from home with its own clock; order stays the real moment.
    // A book with no Home time zone has only local clocks.
    const localClock = plugin.settings.chronologueClock === 'local';
    const datedScenes = sortedScenes.map(scene => {
        const clocked = scene.clock?.away && (localClock || !showsHomeClock(scene.clock)) ? { ...scene, when: scene.clock.local } : scene;
        const raw = scene.rawFrontmatter?.When;
        if (typeof raw !== 'string' && typeof raw !== 'number') return clocked;
        const text = String(raw);
        const body = splitWhenEra(text).body;
        const whenPrecision = scene.whenHasClock ? 'time' : /^\d{1,4}$/.test(body) ? 'year' : whenTextNamesDay(text) ? 'day' : 'month';
        return { ...clocked, whenPrecision } as typeof scene & { whenPrecision: 'year' | 'month' | 'day' | 'time' };
    });
    const chronoTicks = generateChronologicalTicks(datedScenes, sceneStartAngles, sceneAngularSize, timeSpan);
    const outerLabels = chronoTicks.map(tick => {
        const scene = tick.sceneIndex === undefined ? undefined : sortedScenes[tick.sceneIndex];
        const clock = scene?.clock;
        // Partial/date-only Whens (year, month, or day with no clock time) stay on the scene's own calendar day.
        const useLocal = clock && (localClock || !showsHomeClock(clock) || !scene?.whenHasClock);
        const wall = clock && (useLocal ? clock.localWall ?? dateClock(clock.local) : momentToWallClock(clock.moment, clock.home));
        const moment = scene ? sceneMoment(scene) ?? undefined : undefined;
        const realEarthDate = tick.earthDate && scene?.moment !== undefined && Number.isFinite(scene.moment)
            ? new Date(scene.moment).toISOString()
            : tick.earthDate;
        // A year, month or day spans that whole period on the clock the label prints, in real moments.
        const period = tick.precision === 'year' || tick.precision === 'month' || tick.precision === 'day';
        const periodWall = wall ?? (scene?.when instanceof Date ? dateClock(scene.when) : undefined);
        const periodZone = clock ? (useLocal ? clock.zone : clock.home) : FLOATING_ZONE;
        const earthPeriod = period && periodWall ? periodMoments(periodWall, periodZone, tick.precision as 'year' | 'month' | 'day') : undefined;
        return {
            name: tick.name,
            shortName: tick.shortName,
            angle: tick.angle,
            isMajor: tick.isMajor,
            isFirst: tick.isFirst,
            isLast: tick.isLast,
            earthDate: realEarthDate,
            earthPeriod,
            wall,
            moment,
            precision: tick.precision,
            labelKind: tick.labelKind,
            boundaryAtSeam: (!compressed || compressed.undatedCount === 0) && !!(tick.isFirst || tick.isLast),
            // A scene on another world is away from home too.
            away: showsHomeClock(clock) || !!clock?.world,
            world: clock?.world ? { worldId: clock.world.worldId, offsetMinutes: clock.world.offsetMinutes } : undefined,
        };
    });
    // Reference dates live on their overlay tooltip and Timetable subrow.
    stopChronoLabels();
    const spacedLabels = outerLabels;
    // Fitting can hide a context-setting label. Reformat the surviving labels
    // and fit again until their text and selection agree.
    let fitted = fitChronologueLabels(contextualChronologueLabels(spacedLabels), outerR, labelScale);
    for (let i = 0; i < outerLabels.length; i++) {
        const contextual = contextualChronologueLabels(fitted);
        const next = fitChronologueLabels(contextual, outerR, labelScale);
        if (next.filter(label => label.isMajor).length === fitted.filter(label => label.isMajor).length) return next;
        fitted = next;
    }
    return contextualChronologueLabels(fitted);
}

export type ChronologueOverlayOptions = {
    plugin: PluginRendererFacade;
    scenes: TimelineItem[];
    subplotOuterRadius: number;
    manuscriptOrderPositions?: Map<string, { startAngle: number; endAngle: number }>;
    ringStartRadii: number[];
    ringWidths: number[];
    masterSubplotOrder?: string[];
    chronologueSceneEntries?: ChronologueSceneEntry[];
    durationArcRadius?: number;
    microRingLayout?: BackdropMicroRingLayout;
    microRingBaseRadius?: number;
    backdropLayout?: BackdropRingLayout;
    compressedGaps?: Array<{ startMs: number; endMs: number; angle: number; scenePath?: string }>;
};

export function renderChronologueOverlays({
    plugin,
    scenes,
    subplotOuterRadius,
    manuscriptOrderPositions,
    ringStartRadii,
    ringWidths,
    masterSubplotOrder = [],
    chronologueSceneEntries,
    durationArcRadius = 0,
    microRingLayout,
    microRingBaseRadius,
    backdropLayout,
    compressedGaps
}: ChronologueOverlayOptions): string {
    const stopChronoOverlays = startPerfSegment(plugin, 'timeline.chronologue-overlays');
    let svg = '';

    const durationCapMs = durationSelectionToMs(plugin.settings.chronologueDurationCapSelection);
    const chronologueTimelineArc = renderChronologueTimelineArc(
        scenes,
        subplotOuterRadius,
        manuscriptOrderPositions,
        durationCapMs,
        durationArcRadius,
        chronologueSceneEntries
    );
    if (chronologueTimelineArc) {
        svg += chronologueTimelineArc;
    }

    // The backdrop layout was pre-built by Precompute so the layout engine
    // could reserve the correct radial width for it (lanes × ring height).
    // With that reservation in place, the subplot rings inside have already
    // been pushed inward correctly — and microRingBaseRadius already reflects
    // the post-allocation geometry, so no extra shift is needed here.
    const backdropSubplotIndex = masterSubplotOrder.indexOf('Backdrop');

    if (microRingLayout?.segments.length && Number.isFinite(microRingBaseRadius)) {
        svg += renderBackdropMicroRings({
            layout: microRingLayout,
            baseRadius: microRingBaseRadius as number,
            laneGap: MICRO_RING_WIDTH + MICRO_RING_GAP
        });
    }

    const outerRingIndex = ringStartRadii.length - 1;
    const outerRingInnerR = ringStartRadii[outerRingIndex];
    const outerRingOuterR = outerRingInnerR + ringWidths[outerRingIndex];

    let customThresholdMs: number | undefined = undefined;
    if (plugin.settings.discontinuityThreshold) {
        const parsed = parseDurationDetail(plugin.settings.discontinuityThreshold);
        if (parsed) {
            customThresholdMs = parsed.ms;
        }
    }

    svg += renderChronologicalBackboneArc(
        scenes,
        outerRingInnerR,
        outerRingOuterR,
        3,
        manuscriptOrderPositions,
        chronologueSceneEntries,
        customThresholdMs,
        compressedGaps
    );

    // Render the Backdrop ring using the layout precomputed above.
    // The layout engine allocated `laneCount * BACKDROP_RING_HEIGHT` of
    // radial space for the Backdrop slot, so lane 0 sits at the outer
    // edge of that allocation and inner lanes stack inward into the
    // remaining space — without colliding with the next subplot ring.
    if (backdropLayout && backdropLayout.segments.length > 0 && backdropSubplotIndex !== -1) {
        const numRings = ringStartRadii.length;
        const ringIndex = numRings - 1 - backdropSubplotIndex;
        if (ringIndex >= 0 && ringIndex < numRings) {
            // Outer edge of the allocated Backdrop slot, minus half a lane
            // height — i.e. the center of lane 0 (the outermost lane).
            const slotOuterEdge = ringStartRadii[ringIndex] + ringWidths[ringIndex];
            const backdropRadius = slotOuterEdge - (BACKDROP_RING_HEIGHT / 2);

            try {
                svg += renderBackdropRing({
                    layout: backdropLayout,
                    availableRadius: backdropRadius,
                });
            } catch (err) {
                 
                console.error('[radial-timeline] renderBackdropRing failed; backdrop ring skipped this render.', err);
            }
        }
    }

    stopChronoOverlays();
    return svg;
}

type OuterLabelRenderParams = {
    outerLabels: ChronologueLabel[];
    isChronologueMode: boolean;
    currentMonthIndex: number;
};

export function renderOuterLabelTexts({
    outerLabels,
    isChronologueMode,
    currentMonthIndex
}: OuterLabelRenderParams): { labelsSvg: string; boundaryLabelsHtml: string } {
    let labelsSvg = '';
    let boundaryLabelsHtml = '';

    outerLabels.forEach((label, index) => {
        const { shortName, isFirst, isLast, earthDate, earthPeriod, precision, labelKind, away, world } = label;
        const pathId = `monthLabelPath-${index}`;
        // A flipped label's path runs back toward its tick, so it ends there
        const anchor = outerLabelArc(label).flipped || (label.boundaryAtSeam && isLast) ? 'startOffset="100%" text-anchor="end"' : 'startOffset="0" text-anchor="start"';

        // Only apply past month dimming in non-chronologue modes
        const isPastMonth = !isChronologueMode && index < currentMonthIndex;

        let labelClass = 'rt-month-label-outer';
        if (isFirst) {
            labelClass = 'rt-month-label-outer rt-date-boundary rt-date-first';
        } else if (isLast) {
            labelClass = 'rt-month-label-outer rt-date-boundary rt-date-last';
        }
        // The start and end dates always wear their stage colors; only the dates between them show away.
        if (away && !isFirst && !isLast) labelClass += ' rt-date-away';

        // Add data-earth-date so alien (planetary) mode can swap labels
        const earthDateAttr = earthDate
            ? ` data-earth-date="${escapeXml(earthDate)}"${earthPeriod ? ` data-earth-period-start="${earthPeriod.start}" data-earth-period-end="${earthPeriod.end}"` : ''}`
            : '';
        const precisionAttr = precision ? ` data-date-precision="${precision}" data-label-kind="${labelKind ?? precision}"` : '';
        const worldAttr = world && earthDate ? ` data-world-id="${escapeXml(world.worldId)}" data-world-offset="${world.offsetMinutes}"` : '';

        // Centered on its path by dy, which every engine applies (see PATH_TEXT_MIDDLE_DY_EM).
        // Planet calendars carry the author's own month names.
        const textOnPath = (dy: string, line: string, lineAttr = ''): string => `
            <text class="${labelClass}"${earthDateAttr}${precisionAttr}${worldAttr}${lineAttr} dy="${dy}" ${isPastMonth ? 'opacity="0.5"' : ''}>
                <textPath href="#${pathId}" ${anchor}>${escapeXml(line)}</textPath>
            </text>
        `;
        // Start and end dates are one or two lines, each its own label on the same path. The first
        // line's shift keeps them off the top edge.
        const boundaryLines = shortName.split('\n');
        const labelHtml = isFirst || isLast
            ? Array.from({ length: Math.max(CHRONOLOGUE_BOUNDARY_LINES, boundaryLines.length) }, (_, i) =>
                textOnPath(chronologueBoundaryLineDy(i), boundaryLines[i] ?? '', ` data-date-line="${i}"`)).join('') // SAFE: a one-line date draws an empty second line for a calendar swap to fill
            : textOnPath(`${PATH_TEXT_MIDDLE_DY_EM}em`, shortName);

        if (isChronologueMode && (isFirst || isLast)) {
            boundaryLabelsHtml += labelHtml;
        } else {
            labelsSvg += labelHtml;
        }
    });

    return { labelsSvg, boundaryLabelsHtml };
}

type ChronoTickParams = {
    outerLabels: ChronologueLabel[];
    monthTickStart: number;
    monthTickEnd: number;
    microRingSegments?: MicroRingSegment[];
    microRingTicks?: MicroRingTick[];
};

function tooltipKeyForTitle(title: string): string {
    return encodeURIComponent(title.trim().toLowerCase());
}

export function renderChronologueOuterTicks({
    outerLabels,
    monthTickStart,
    monthTickEnd,
    microRingSegments,
    microRingTicks
}: ChronoTickParams): string {
    if (!outerLabels.length) {
        return '';
    }

    let svg = '<g class="rt-chronological-outer-ticks">';
    outerLabels.forEach(({ angle: sceneAngle, isMajor, shortName, isFirst, isLast, boundaryAtSeam }) => {
        const angle = boundaryAtSeam && (isFirst || isLast) ? -Math.PI / 2 : sceneAngle;
        const tickStart = monthTickStart;

        if (isMajor) {
            const tickEnd = monthTickEnd;
            const x1 = formatNumber(tickStart * Math.cos(angle));
            const y1 = formatNumber(tickStart * Math.sin(angle));
            const x2 = formatNumber(tickEnd * Math.cos(angle));
            const y2 = formatNumber(tickEnd * Math.sin(angle));
            const boundaryClass = isFirst ? ' rt-date-first' : (isLast ? ' rt-date-last' : '');

            svg += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" 
                class="rt-chronological-tick rt-chronological-tick-major${boundaryClass}"/>`;
        } else if (shortName === '') {
            const tickEnd = (monthTickStart + monthTickEnd) / 2;
            const x1 = formatNumber(tickStart * Math.cos(angle));
            const y1 = formatNumber(tickStart * Math.sin(angle));
            const x2 = formatNumber(tickEnd * Math.cos(angle));
            const y2 = formatNumber(tickEnd * Math.sin(angle));

            svg += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" 
                class="rt-chronological-tick rt-chronological-tick-minor"/>`;
        }
    });

    if (microRingSegments?.length) {
        const arcRadius = monthTickEnd - 2.5;
        microRingSegments.forEach(segment => {
            const largeArcFlag = (segment.endAngle - segment.startAngle) > Math.PI ? 1 : 0;
            const safeTitle = escapeXml(segment.title);
            const tooltipKey = escapeXml(tooltipKeyForTitle(segment.title));

            const arcX1 = formatNumber(arcRadius * Math.cos(segment.startAngle));
            const arcY1 = formatNumber(arcRadius * Math.sin(segment.startAngle));
            const arcX2 = formatNumber(arcRadius * Math.cos(segment.endAngle));
            const arcY2 = formatNumber(arcRadius * Math.sin(segment.endAngle));

            const startX1 = formatNumber(monthTickStart * Math.cos(segment.startAngle));
            const startY1 = formatNumber(monthTickStart * Math.sin(segment.startAngle));
            const startX2 = formatNumber(monthTickEnd * Math.cos(segment.startAngle));
            const startY2 = formatNumber(monthTickEnd * Math.sin(segment.startAngle));

            const endX1 = formatNumber(monthTickStart * Math.cos(segment.endAngle));
            const endY1 = formatNumber(monthTickStart * Math.sin(segment.endAngle));
            const endX2 = formatNumber(monthTickEnd * Math.cos(segment.endAngle));
            const endY2 = formatNumber(monthTickEnd * Math.sin(segment.endAngle));

            svg += `<g class="rt-backdrop-micro-outer rt-tooltip-target"
                data-tooltip="${safeTitle}"
                data-tooltip-placement="top"
                data-tooltip-key="${tooltipKey}">
                <path
                    d="M ${arcX1} ${arcY1} A ${formatNumber(arcRadius)} ${formatNumber(arcRadius)} 0 ${largeArcFlag} 1 ${arcX2} ${arcY2}"
                    class="rt-backdrop-micro-arc"
                    stroke="${segment.color}"
                    stroke-width="5"
                    stroke-linecap="round"
                    fill="none"
                />
                <line x1="${startX1}" y1="${startY1}" x2="${startX2}" y2="${startY2}"
                    class="rt-backdrop-micro-tick"
                    stroke="${segment.color}"
                />
                <line x1="${endX1}" y1="${endY1}" x2="${endX2}" y2="${endY2}"
                    class="rt-backdrop-micro-tick"
                    stroke="${segment.color}"
                />
            </g>`;
        });
    } else if (microRingTicks?.length) {
        microRingTicks.forEach(tick => {
            const x1 = formatNumber(monthTickStart * Math.cos(tick.angle));
            const y1 = formatNumber(monthTickStart * Math.sin(tick.angle));
            const x2 = formatNumber(monthTickEnd * Math.cos(tick.angle));
            const y2 = formatNumber(monthTickEnd * Math.sin(tick.angle));
            const safeTitle = escapeXml(tick.title);
            const tooltipKey = escapeXml(tooltipKeyForTitle(tick.title));

            svg += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" 
                class="rt-backdrop-micro-tick rt-tooltip-target"
                stroke="${tick.color}"
                data-tooltip="${safeTitle}"
                data-tooltip-placement="top"
                data-tooltip-key="${tooltipKey}"
            />`;
        });
    }
    svg += '</g>';
    return svg;
}
