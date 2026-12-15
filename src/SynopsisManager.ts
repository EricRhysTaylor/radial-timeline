import { shouldDisplayMissingWhenWarning, buildChronologicalPlacements, sceneKey } from './utils/sceneHelpers';
import { parseWhenField } from './utils/date';
import { zoneProblemMessage } from './utils/sceneClockLabel';
import { t } from './i18n';
import type { TimelineItem } from './types';

/**
 * Why a scene isn't placed in time: a short label and detail for the scene
 * details panel, and the full sentence that says what to do about it.
 * `fix` is true: each problem is one the author can fix.
 */
export interface SceneTimeNotice {
    kind: 'undated' | 'invalid' | 'zone' | 'other-world';
    label: string;
    detail: string;
    message: string;
    fix: boolean;
}

export function sceneTimeNotice(scene: TimelineItem, context: TimelineItem[]): SceneTimeNotice | null {
    // A Time zone that names no zone always says so: the When is written, but can't be placed.
    const problem = scene.timeZoneProblem;
    if (problem) {
        const message = zoneProblemMessage(problem);
        if (problem.problem !== 'unknown-zone') {
            const world = problem.world ?? ''; // SAFE: a world problem always names its world
            const detail = problem.problem === 'unlinked-world' ? t('ui.sceneDetails.unlinkedWorld', { world })
                : problem.problem === 'unknown-world' ? t('ui.sceneDetails.unknownWorld', { world })
                    : t('ui.sceneDetails.unknownWorldZone', { world, zone: problem.worldZone ?? '' }); // SAFE: a world problem always names its zone
            return { kind: 'other-world', label: t('ui.sceneDetails.otherWorld'), message, fix: true, detail };
        }
        return {
            kind: 'zone', message, fix: true,
            label: t(problem.source === 'home' ? 'ui.sceneDetails.badHomeZone' : 'ui.sceneDetails.badZone'),
            detail: problem.source === 'place'
                ? t('ui.sceneDetails.zoneInPlace', { zone: problem.text, place: problem.placeName ?? '' })
                : t('ui.sceneDetails.quoted', { text: problem.text })
        };
    }
    if (!shouldDisplayMissingWhenWarning(scene)) return null;
    const rawWhen = typeof scene.rawFrontmatter?.When === 'string' ? scene.rawFrontmatter.When.trim() : '';
    if (rawWhen && !parseWhenField(rawWhen)) {
        return { kind: 'invalid', label: t('ui.sceneDetails.badWhen'), detail: t('ui.sceneDetails.quoted', { text: rawWhen }),
            message: t('sceneTime.label.invalidWhen'), fix: true };
    }
    const anchor = buildChronologicalPlacements(context).get(sceneKey(scene));
    const label = t('ui.sceneDetails.noDate');
    if (!anchor?.anchor) {
        return { kind: 'undated', label, detail: t('ui.sceneDetails.narrativeOrder'), message: t('sceneTime.label.undatedNarrative'), fix: true };
    }
    const title = anchor.anchor.title || '';
    return {
        kind: 'undated', label, fix: true,
        detail: t(anchor.beforeAnchor ? 'ui.sceneDetails.before' : 'ui.sceneDetails.after', { scene: title }),
        message: t(anchor.beforeAnchor ? 'sceneTime.label.undatedBefore' : 'sceneTime.label.undatedAfter', { scene: title })
    };
}

export function buildMissingWhenMessage(scene: TimelineItem, context: TimelineItem[]): string | null {
    return sceneTimeNotice(scene, context)?.message ?? null;
}
