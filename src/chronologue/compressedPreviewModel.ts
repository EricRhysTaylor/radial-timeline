import type { TimelineItem } from '../types';
import { parseWhenClock, splitWhenEra } from '../utils/date';
import { FLOATING_ZONE, sceneMoment, utcWallClock, wallClockAsUtc, wallClockToMoment } from '../utils/timeZones';
import { whenTextNamesDay } from '../utils/whenFormat';
import type { TimeRange } from './compressedTimeScale';

/** Time scale's gap rule: a gap longer than the threshold takes the weight of this much time. */
export const PREVIEW_GAP_THRESHOLD_MS = 90 * 86400000;
export const PREVIEW_GAP_WEIGHT_MS = 14 * 86400000;

export function previewSceneRanges(scenes: TimelineItem[]): { ranges: TimeRange[]; titles: Map<string, string>; excluded: number } {
    const unique = new Map<string, TimelineItem>();
    for (const scene of scenes) if (scene.itemType === 'Scene' && scene.path && !unique.has(scene.path)) unique.set(scene.path, scene);
    const ranges: TimeRange[] = [];
    const titles = new Map<string, string>();
    let excluded = 0;
    for (const [id, scene] of unique) {
        const moment = sceneMoment(scene);
        const raw = scene.rawFrontmatter?.When;
        if (moment === null || (typeof raw !== 'string' && typeof raw !== 'number')) { excluded++; continue; }
        const text = String(raw);
        let startMs = moment;
        let endMs = moment;
        const wall = scene.whenHasClock ? null : parseWhenClock(text);
        if (wall) {
            const zone = scene.readsOn?.zone ?? FLOATING_ZONE;
            const yearOnly = /^\d{1,4}$/.test(splitWhenEra(text).body);
            const monthOnly = !yearOnly && !whenTextNamesDay(text);
            const start = new Date(wallClockAsUtc({ ...wall, hour: 0, minute: 0, second: 0 }));
            if (yearOnly) start.setUTCMonth(0, 1);
            else if (monthOnly) start.setUTCDate(1);
            startMs = wallClockToMoment(utcWallClock(start.getTime()), zone);
            if (yearOnly) start.setUTCFullYear(start.getUTCFullYear() + 1);
            else if (monthOnly) start.setUTCMonth(start.getUTCMonth() + 1);
            else start.setUTCDate(start.getUTCDate() + 1);
            endMs = wallClockToMoment(utcWallClock(start.getTime()), zone) - 1;
        }
        ranges.push({ id, startMs, endMs });
        titles.set(id, `${scene.title ?? id} · ${text}`);
    }
    return { ranges, titles, excluded };
}
