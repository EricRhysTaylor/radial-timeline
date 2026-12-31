/*
 * Precompute reusable values for timeline rendering.
 * Extracted from TimelineRenderer to keep that file focused on orchestration.
 */

import type { TimelineItem } from '../../types';
import { placeholderRingCount, resolveSubplotOuterRadius, shouldRenderStoryBeats } from '../modules/ModeRenderingHelpers';
import { isBeatNote, isMatterNote, sortScenes, usesWhenOrdering, type PluginRendererFacade } from '../../utils/sceneHelpers';
import {
    SVG_SIZE,
    INNER_RADIUS,
    MONTH_LABEL_RADIUS,
    BACKDROP_RING_HEIGHT,
    MICRO_RING_GAP,
    MICRO_RING_WIDTH
} from '../layout/LayoutConstants';
import { computeRingGeometry } from '../layout/Rings';
import { buildBackdropMicroRingLayout, type BackdropMicroRingLayout } from '../components/BackdropMicroRings';
import { buildBackdropRingLayout, type BackdropRingLayout } from '../components/BackdropRing';
import { getMostAdvancedStageColor } from '../../utils/colour';
import { startPerfSegment } from '../utils/Performance';
import { computeSubplotDominanceStates, type SubplotDominanceState } from '../components/SubplotDominanceIndicators';
import { getTimelineScope } from '../../utils/books';
import { getTimelineSegmentCount } from './TimelineSegments';
import { getMainPlotName } from '../../utils/mainPlot';
import { characterLaneBandWidth, characterLanesActive, chooseLaneCharacters, laneScenes, characterLaneCast, type SceneCharacters } from './CharacterLanes';
import { assignSubplotColors, type OwnSubplotColors, type SubplotColor, type SubplotPalette } from './subplotColors';

/** One subplot's aggregated scene count, the unit {@link compareSubplotOrder} orders. */
export interface SubplotCountEntry {
    subplot: string;
    count: number;
}

/**
 * Strict total order for ring placement (outermost first). The single
 * canonical definition — `computeCacheableValues`, the APR renderer and the
 * scene-analysis subplot list all sort with this directly, and tests exercise
 * it directly, so there is exactly one place the rule can be stated or broken.
 *
 *   1. The main plot is pinned first — it is the spine and always reads
 *      first. Its name is "Main Plot" unless the author renamed it (see
 *      utils/mainPlot).
 *   2. Otherwise, higher scene count sorts first (busiest subplot gets the
 *      longest/outermost ring).
 *   3. Ties break by subplot name, ascending, via localeCompare — the
 *      plugin runs in a single Obsidian/Electron process per vault, so the
 *      same machine always produces the same collation; this matches the
 *      display-locale sort used elsewhere in the plugin's UI. (The web
 *      timeline engine's port of this rule, `timeline-layout/subplots.ts`,
 *      deliberately swaps in a locale-free code-point compare instead,
 *      because that package must produce byte-identical output across
 *      machines; the plugin has no such constraint.)
 *
 * Pinning is on exact name match to the main plot's name only, computed once per side
 * as a rank rather than as two independent `return -1` / `return 1` branches.
 * An earlier version used `if (a.subplot === 'Main Plot' || !a.subplot)
 * return -1;` / the mirrored check for `b` — a defensive fallback for a
 * falsy `subplot` that every caller already normalizes to a non-empty
 * string before it reaches this comparator, so the fallback was unreachable
 * in practice. It was also a genuine comparator-contract bug in its own
 * right: given one entry with a falsy subplot and one literally named
 * 'Main Plot', both `compareSubplotOrder(a, b)` and `compareSubplotOrder(b,
 * a)` returned -1 — each claiming to sort before the other — which
 * violates antisymmetry (`a <CF b` must imply `NOT b <CF a`, ECMA-262
 * "consistent comparator" note). It also failed reflexivity (`a =CF a` must
 * hold for every value): comparing the one real 'Main Plot' entry to
 * itself returned -1, not 0. A comparator that isn't consistent leaves
 * `Array.prototype.sort`'s result implementation-defined — engines (and
 * different V8 versions) are free to produce different orderings once the
 * contract breaks, even though V8's actual TimSort has never been observed
 * to exploit this specific inconsistency.
 *
 * The rank formulation here satisfies both properties for *any* input, not
 * just the shape production happens to pass: two same-ranked entries only
 * short-circuit to a tie when both `subplot` and `count` are literally
 * equal (true whenever `a` and `b` are the same conceptual entry — in
 * production, `subplotCounts` is Map-built, so two distinct entries can
 * never share a subplot name, and a name match therefore implies a count
 * match too). A test generator that invents entries sharing a name but
 * disagreeing on count (impossible from real data, but a fair thing for a
 * property test to try) is deliberately routed through the ordinary count
 * comparison rather than force-tied, which is what keeps the relation
 * transitive for that case as well.
 */
export function compareSubplotOrder(a: SubplotCountEntry, b: SubplotCountEntry): number {
    const mainPlot = getMainPlotName();
    const rankA = a.subplot === mainPlot ? 0 : 1;
    const rankB = b.subplot === mainPlot ? 0 : 1;
    if (rankA !== rankB) return rankA - rankB;
    if (rankA === 0) return 0; // both are the (at most one) main plot entry
    if (a.count !== b.count) return b.count - a.count;
    return a.subplot.localeCompare(b.subplot);
}

export interface PrecomputedRenderValues {
    scenesByActAndSubplot: { [act: number]: { [subplot: string]: TimelineItem[] } };
    masterSubplotOrder: string[];
    /** Each subplot's color, from {@link assignSubplotColors}. Backdrop lanes are not subplots and have none. */
    subplotColors: Map<string, SubplotColor>;
    totalPlotNotes: number;
    plotIndexByKey: Map<string, number>;
    plotsBySubplot: Map<string, TimelineItem[]>;
    showChapterMarkers: boolean;
    subplotOuterRadius: number;
    ringWidths: number[];
    ringStartRadii: number[];
    /**
     * Placeholder rings inside the real ones, innermost first (see
     * placeholderRingCount): display only, never scenes, cells or targets.
     */
    placeholderRings: Array<{ innerR: number; outerR: number }>;
    lineInnerRadius: number;
    maxStageColor: string;
    subplotDominanceStates: Map<string, SubplotDominanceState>;
    microRingLayout?: BackdropMicroRingLayout;
    backdropLayout?: BackdropRingLayout;
    /** Characters with a lane under the All Scenes ring, outermost first (Narrative); empty when off. */
    characterLanes: string[];
    laneCast: Map<TimelineItem, SceneCharacters>;
}

export function computeCacheableValues(
    plugin: PluginRendererFacade,
    scenes: TimelineItem[],
    options: {
        /** The mode of the timeline the values are for. */
        viewMode: string;
        runtimeView?: boolean;
        compressedAngleAt?: (time: number) => number;
        /** The own colors of the books these scenes come from (see renderer/utils/subplotColors). */
        ownSubplotColors: OwnSubplotColors;
        /** The 16 ring colors of the book these scenes come from; a saga's are the active book's (utils/bookSetup). */
        palette: SubplotPalette;
    }
): PrecomputedRenderValues {
    const stopPrecompute = startPerfSegment(plugin, 'timeline.precompute');

    const currentMode = options.viewMode;
    const isChronologueMode = currentMode === 'chronologue';
    const isSagaScope = getTimelineScope(plugin.settings) === 'saga';
    const segmentCount = getTimelineSegmentCount(plugin.settings);
    const sortByWhen = usesWhenOrdering(currentMode, plugin.settings);
    const forceChronological = isChronologueMode;

    const hasBackdrops = scenes.some(scene => scene.itemType === 'Backdrop');

    // Add virtual 'Backdrop' subplot for Chronologue mode to reserve space
    const showBackdropRing = plugin.settings.showBackdropRing ?? true;
    const shouldIncludeBackdrop = isChronologueMode && hasBackdrops && showBackdropRing;
    const microRingConfigs = Array.isArray(plugin.settings.chronologueBackdropMicroRings)
        ? plugin.settings.chronologueBackdropMicroRings
        : [];
    const microRingLayout = (shouldIncludeBackdrop && microRingConfigs.length > 0)
        ? buildBackdropMicroRingLayout({ scenes, configs: microRingConfigs, compressedAngleAt: options.compressedAngleAt })
        : undefined;
    const microRingLaneCount = microRingLayout?.laneCount ?? 0;
    const shouldIncludeMicroBackdrop = shouldIncludeBackdrop && microRingLaneCount > 0;

    // Compute the backdrop ring layout up front so we can reserve the right
    // amount of radial space for it in fixedRings below. Lane count > 1
    // means overlapping backdrops will be stacked into concentric lanes;
    // the subplot rings inside must shift inward accordingly.
    let backdropLayout: BackdropRingLayout | undefined;
    if (shouldIncludeBackdrop) {
        try {
            backdropLayout = buildBackdropRingLayout(scenes, options.compressedAngleAt);
        } catch (err) {
             
            console.error(
                '[radial-timeline] buildBackdropRingLayout failed in precompute; backdrop ring will be skipped.',
                err
            );
            backdropLayout = undefined;
        }
    }
    const backdropLaneCount = backdropLayout?.laneCount ?? 0;

    const shouldShowBeats = shouldRenderStoryBeats(currentMode, plugin);
    const allScenesPlotNotes = shouldShowBeats ? scenes.filter(s => isBeatNote(s)) : [];
    const totalPlotNotes = allScenesPlotNotes.length;
    const plotIndexByKey = new Map<string, number>();
    allScenesPlotNotes.forEach((p, i) => plotIndexByKey.set(`${String(p.title || '')}::${String(p.actNumber ?? '')}`, i));
    const plotsBySubplot = new Map<string, TimelineItem[]>();
    allScenesPlotNotes.forEach(p => {
        const key = String(p.subplot || '');
        const arr = plotsBySubplot.get(key) || [];
        arr.push(p);
        plotsBySubplot.set(key, arr);
    });

    const scenesByActAndSubplot: { [act: number]: { [subplot: string]: TimelineItem[] } } = {};

    if (sortByWhen) {
        scenesByActAndSubplot[0] = {};
        scenes.forEach(scene => {
            if (scene.itemType === 'Backdrop' || isMatterNote(scene)) return;
            const subplot = scene.subplot && scene.subplot.trim().length > 0 ? scene.subplot : getMainPlotName();
            if (!scenesByActAndSubplot[0][subplot]) {
                scenesByActAndSubplot[0][subplot] = [];
            }
            scenesByActAndSubplot[0][subplot].push(scene);
        });
        Object.keys(scenesByActAndSubplot[0]).forEach(subplot => {
            scenesByActAndSubplot[0][subplot] = sortScenes(scenesByActAndSubplot[0][subplot], true, forceChronological, scenes);
        });
    } else {
        const numActs = segmentCount;
        for (let act = 0; act < numActs; act++) {
            scenesByActAndSubplot[act] = {};
        }
        scenes.forEach(scene => {
            if (scene.itemType === 'Backdrop' || isMatterNote(scene)) return;
            const act = isSagaScope
                ? (typeof scene.bookIndex === 'number' ? scene.bookIndex : 0)
                : (scene.actNumber !== undefined ? scene.actNumber - 1 : 0);
            // Clamp to the nearest valid quadrant instead of resetting to 0 — an
            // out-of-range act (e.g. stale actNumber cached from a since-lowered
            // actCount) must not collapse into Act 1's quadrant. Mirrors the
            // clamping already used for the same case in AprRenderer.ts.
            const validAct = Math.min(Math.max(act, 0), numActs - 1);
            const subplot = scene.subplot && scene.subplot.trim().length > 0 ? scene.subplot : getMainPlotName();
            if (!scenesByActAndSubplot[validAct][subplot]) {
                scenesByActAndSubplot[validAct][subplot] = [];
            }
            scenesByActAndSubplot[validAct][subplot].push(scene);
        });
        for (let act = 0; act < numActs; act++) {
            Object.keys(scenesByActAndSubplot[act] || {}).forEach(subplot => {
                scenesByActAndSubplot[act][subplot] = sortScenes(scenesByActAndSubplot[act][subplot], false, false);
            });
        }
    }

    const allSubplotsMap = new Map<string, number>();
    const actsToCheck = sortByWhen ? 1 : segmentCount;

    for (let actIndex = 0; actIndex < actsToCheck; actIndex++) {
        Object.entries(scenesByActAndSubplot[actIndex] || {}).forEach(([subplot, scenes]) => {
            allSubplotsMap.set(subplot, (allSubplotsMap.get(subplot) || 0) + scenes.length);
        });
    }

    const subplotCounts = Array.from(allSubplotsMap.entries()).map(([subplot, count]) => ({
        subplot,
        count
    }));

    subplotCounts.sort(compareSubplotOrder);

    const baseSubplotOrder = subplotCounts.map(item => item.subplot);

    // Colors follow the ring order before the backdrop lanes are inserted, so they stay the same across modes.
    const subplotColors = assignSubplotColors(baseSubplotOrder, options.ownSubplotColors, options.palette);

    let masterSubplotOrder = [...baseSubplotOrder];

    // For Chronologue mode, ensure 'Backdrop' is the second ring from the outside
    // Outer Ring (ringOffset=0) is typically Main Plot or All Scenes.
    // Backdrop (ringOffset=1) should be next.
    if (shouldIncludeBackdrop) {
        masterSubplotOrder = masterSubplotOrder.filter(s => s !== 'Backdrop' && s !== 'MicroBackdrop');
        const insertIndex = masterSubplotOrder.length > 0 ? 1 : 0;
        masterSubplotOrder.splice(insertIndex, 0, 'Backdrop');
        if (shouldIncludeMicroBackdrop) {
            masterSubplotOrder.splice(insertIndex + 1, 0, 'MicroBackdrop');
        }
    }

    // Single source of truth for ring count: masterSubplotOrder is the
    // authoritative list of rings (every renderer that needs a ring count —
    // RingRenderer, TimelineRenderer, NumberSquareRenderer — derives it the
    // same way, from this array's length). Previously this function computed
    // its own NUM_RINGS earlier from a separately-built `allSubplots` set
    // that walked every scene (including Frontmatter/Backmatter notes) and
    // excluded only itemType 'Backdrop'; masterSubplotOrder is built from
    // scenesByActAndSubplot, which excludes Frontmatter/Backmatter via
    // isMatterNote(). A book with front/back matter notes and no scene ever
    // falling back to the default 'Main Plot' subplot could make the two
    // counts diverge by one, sizing the ring geometry below (ringGeo) for
    // one more ring than masterSubplotOrder actually has entries for and
    // silently compressing every real ring's width.
    const NUM_RINGS = masterSubplotOrder.length;

    const subplotDominanceStates = computeSubplotDominanceStates({
        scenes,
        masterSubplotOrder,
        dominantSubplots: plugin.settings.dominantSubplots
    });

    // Runtime uses the chapter lane for running totals.
    const showChapterMarkers = currentMode === 'narrative' && !options.runtimeView && !sortByWhen && plugin.settings.showChapterMarkers === true;
    const subplotOuterRadius = resolveSubplotOuterRadius(currentMode, options.runtimeView === true, showChapterMarkers);

    const fixedRings: Array<{ index: number; width: number }> = [];
    const backdropSubplotIndex = masterSubplotOrder.indexOf('Backdrop');
    if (shouldIncludeBackdrop && backdropSubplotIndex !== -1) {
        // Width scales with the number of backdrop lanes — when overlapping
        // backdrops force stacking into multiple lanes (e.g. lane 0 +
        // lane 1), the Backdrop subplot's allocation must grow so the
        // subplot rings inside push inward correctly. Fall back to a
        // single-lane allocation if the layout couldn't be built.
        const laneCount = backdropLaneCount > 0 ? backdropLaneCount : 1;
        fixedRings.push({
            index: NUM_RINGS - 1 - backdropSubplotIndex,
            width: laneCount * BACKDROP_RING_HEIGHT
        });
    }
    const microBackdropSubplotIndex = masterSubplotOrder.indexOf('MicroBackdrop');
    if (shouldIncludeMicroBackdrop && microBackdropSubplotIndex !== -1) {
        const microRingWidth = microRingLaneCount > 0
            ? (microRingLaneCount * MICRO_RING_WIDTH) + ((microRingLaneCount - 1) * MICRO_RING_GAP)
            : 0;
        if (microRingWidth > 0) {
            fixedRings.push({
                index: NUM_RINGS - 1 - microBackdropSubplotIndex,
                width: microRingWidth
            });
        }
    }

    // Chosen in the order the wheel presents the book, which breaks ties.
    const ordered = characterLanesActive(currentMode, plugin.settings)
        ? sortScenes(laneScenes(scenes), sortByWhen, forceChronological, scenes) : [];
    const laneCast = characterLaneCast(ordered, plugin.settings,
        (target, source) => plugin.app?.metadataCache?.getFirstLinkpathDest(target, source)?.path);
    const characterLanes = chooseLaneCharacters([...laneCast.values()]);

    // Placeholder rings take the innermost bands, so the real rings keep their
    // indices (ring 0 innermost) and every renderer reading ringStartRadii and
    // ringWidths is unchanged; the placeholders' own bands are returned apart.
    // Chronologue's backdrop bands hold no scenes, so they don't count toward
    // the three-ring minimum. Count the bands this function inserted, not
    // entries by name: an author's own subplot may be called "Backdrop".
    const sceneRingCount = NUM_RINGS - Number(shouldIncludeBackdrop) - Number(shouldIncludeMicroBackdrop);
    const placeholderCount = placeholderRingCount(currentMode, sceneRingCount);
    const ringGeo = computeRingGeometry({
        size: SVG_SIZE,
        innerRadius: INNER_RADIUS,
        subplotOuterRadius,
        outerRadius: MONTH_LABEL_RADIUS,
        numRings: NUM_RINGS + placeholderCount,
        monthTickTerminal: 0,
        monthTextInset: 0,
        fixedRings: fixedRings.map(entry => ({ ...entry, index: entry.index + placeholderCount })),
        outerRingInset: characterLaneBandWidth(characterLanes.length)
    });
    const placeholderRings = ringGeo.ringStartRadii.slice(0, placeholderCount)
        .map((innerR, i) => ({ innerR, outerR: innerR + ringGeo.ringWidths[i] }));

    const maxStageColor = getMostAdvancedStageColor(scenes, plugin.settings.publishStageColors);

    stopPrecompute();

    return {
        scenesByActAndSubplot,
        masterSubplotOrder,
        subplotColors,
        totalPlotNotes,
        plotIndexByKey,
        plotsBySubplot,
        showChapterMarkers,
        subplotOuterRadius,
        ringWidths: ringGeo.ringWidths.slice(placeholderCount),
        ringStartRadii: ringGeo.ringStartRadii.slice(placeholderCount),
        placeholderRings,
        lineInnerRadius: ringGeo.lineInnerRadius,
        maxStageColor,
        subplotDominanceStates,
        microRingLayout,
        backdropLayout,
        characterLanes, laneCast
    };
}
