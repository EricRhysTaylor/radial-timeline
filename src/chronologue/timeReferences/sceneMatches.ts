import type { TimelineItem } from '../../types';
import { isSceneItem } from '../../utils/sceneHelpers';
import { FLOATING_ZONE, sceneMoment, utcWallClock, wallClockToMoment } from '../../utils/timeZones';
import type { TimeReference } from './model';

/** Only highlight dated scenes when the reference itself identifies a day or a clock time.
 * A year, month or explicit span is useful context but does not identify a particular scene. */
export function referenceSceneMatches(references: TimeReference[], scenes: TimelineItem[]): Set<string> {
    const matches = new Set<string>();
    const byPath = new Map(scenes.map(scene => [scene.path, scene]));
    for (const reference of references) {
        const date = reference.when;
        if (reference.end || date.precision === 'year' || date.precision === 'month') continue;
        const source = byPath.get(reference.path);
        const zone = source?.readsOn?.zone ?? source?.clock?.zone ?? FLOATING_ZONE;
        const start = wallClockToMoment(utcWallClock(date.start), zone);
        const end = wallClockToMoment(utcWallClock(date.end), zone);
        for (const scene of scenes) {
            if (!isSceneItem(scene) || !scene.path || !(scene.when instanceof Date) || !Number.isFinite(scene.when.getTime())) continue;
            // An undated clock cannot establish that a scene occurred at an exact reference time.
            if ((date.precision === 'minute' || date.precision === 'second') && scene.whenHasClock !== true) continue;
            const when = sceneMoment(scene);
            if (when !== null && when >= start && when < end) matches.add(scene.path);
        }
    }
    return matches;
}
