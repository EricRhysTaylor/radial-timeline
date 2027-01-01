import type { TimelineItem } from '../../types';
import { isBeatNote, readPulseGrade, type PulseGrade } from '../../utils/sceneHelpers';
import { normalizeStatus } from '../../utils/text';
import { isOverdueDateString } from '../../utils/date';
import { PULSE_GRADE_HEX } from '../../utils/constants';
import { getMainPlotName } from '../../utils/mainPlot';
import { modeHasAllScenesOuterRing } from '../modules/ModeRenderingHelpers';
import { SHIPPED_STATUS_LOOKS, statusFill, type StatusLooks } from './statusLook';

/**
 * Narrative heatmap fills. The same muted sage, amber and crimson the scene
 * number wears (variables.css), so a wedge and its number always match. The hex
 * fallback lets a title pick its ink before Obsidian has added styles.css: after a
 * plugin update an open timeline draws first.
 */
export const PULSE_GRADE_FILLS: Record<PulseGrade, string> = {
    A: `var(--rt-grade-a-color, ${PULSE_GRADE_HEX.A})`,
    B: `var(--rt-grade-b-color, ${PULSE_GRADE_HEX.B})`,
    C: `var(--rt-grade-c-color, ${PULSE_GRADE_HEX.C})`,
};
export const PULSE_UNGRADED_FILL = `var(--rt-grade-none-color, ${PULSE_GRADE_HEX.None})`;

/**
 * The heatmap is a Narrative-mode view, saved in the plugin's settings. `mode` is
 * the mode of the timeline being drawn: with two open, `settings.currentMode` is
 * whichever was chosen last.
 */
export function isPulseHeatmapOn(mode: string, settings: { pulseHeatmap?: boolean }): boolean {
    return mode === 'narrative' && settings.pulseHeatmap === true;
}

/**
 * How a timeline colors its scenes, from its own mode. The full draw and the
 * quick update both ask here, so they cannot color a scene differently.
 */
export function sceneFillRules(mode: string, settings: { pulseHeatmap?: boolean }): { bySubplot: boolean; completedBySubplot: boolean; pulseHeatmap: boolean } {
    return {
        bySubplot: mode === 'narrative' || mode === 'chronologue',
        completedBySubplot: modeHasAllScenesOuterRing(mode),
        pulseHeatmap: isPulseHeatmapOn(mode, settings),
    };
}

export function getFillForScene(
    scene: TimelineItem,
    publishStageColors: Record<string, string>,
    subplotColorResolver?: (subplot: string) => string,
    isOuterAllScenes?: boolean,
    forceSubplotColor?: boolean,
    portableSvg?: boolean,
    pulseHeatmap?: boolean,
    looks: StatusLooks = SHIPPED_STATUS_LOOKS
): string {
    const stageKeys = Object.keys(publishStageColors);
    const fallbackStage = stageKeys.includes('Zero') ? 'Zero' : (stageKeys[0] || 'Zero');
    const resolveStageKey = (raw: unknown): string => {
        const candidate: unknown = Array.isArray(raw) ? raw[0] : raw;
        const value = (typeof candidate === 'string' ? candidate : fallbackStage).trim();
        if (!value) return fallbackStage;
        const match = stageKeys.find(stage => stage.toLowerCase() === value.toLowerCase());
        return match ?? fallbackStage;
    };

    if (isBeatNote(scene)) {
        return '#FFFFFF';
    }

    if (pulseHeatmap) {
        const grade = readPulseGrade(scene);
        return grade ? PULSE_GRADE_FILLS[grade] : PULSE_UNGRADED_FILL;
    }

    const subplotName = scene.subplot && scene.subplot.trim().length > 0 ? scene.subplot : getMainPlotName();
    if (forceSubplotColor && subplotColorResolver) {
        return subplotColorResolver(subplotName);
    }

    const norm = normalizeStatus(scene.status);
    // Where completed scenes wear their subplot's color, that color stays as it is.
    if (norm === 'Completed' && isOuterAllScenes && subplotColorResolver) return subplotColorResolver(subplotName);
    const publishStage = resolveStageKey(scene['Publish Stage']);
    // A status the plugin doesn't know draws as Todo.
    const status = norm && norm !== 'Completed' && scene.due && isOverdueDateString(scene.due) ? 'Due' : norm ?? 'Todo';
    return statusFill(status, publishStage, publishStageColors[publishStage] || publishStageColors[fallbackStage], looks, portableSvg);
}
