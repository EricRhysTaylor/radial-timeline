import { t } from '../i18n';
import { parseWhenClock } from '../utils/date';
import { whenTextHasClock } from '../utils/whenFormat';
import { momentToWallClock, parseTimeZoneName, utcWallClock, wallClockAsUtc, wallClockToMoment, zoneOffsetMs, type StoryZone } from '../utils/timeZones';
import { zoneCity } from '../utils/sceneClockLabel';
import type { TimeDecision } from './model';

const PREFIX = 'zone-start-v1:';
export const MINUTE_EPSILON = 1e-6;
const MINUTE = 60000;
const TOLERANCE = MINUTE_EPSILON * MINUTE;
const DAY = 1440 * MINUTE;

/** A separate anchor lets a paragraph change zones AND contain a normal cue. */
export type PlaceDecision = { action: 'zone'; minutes: 0; name: string; zone: string };
export class PlaceConflict extends Error {
    constructor() { super(t('sceneTime.travel.changed')); }
}
export interface ClockOrigin {
    zone: StoryZone;
    home: StoryZone;
    placeName?: string;
}
export interface ZoneChange {
    key: string;
    quote: string;
    name: string;
    zone: string;
    /** A missing or duplicated paragraph is never silently reassigned. */
    line: number | null;
    label?: string;
    setting?: string;
    estimated?: boolean;
}
export interface SceneJourney {
    changes: ZoneChange[];
    from: string;
    issue?: string;
}

export function zoneKey(quote: string): string {
    return PREFIX + JSON.stringify(quote);
}

export function zoneQuote(key: string): string | null {
    if (!key.startsWith(PREFIX)) return null;
    let quote: unknown;
    try { quote = JSON.parse(key.slice(PREFIX.length)); }
    catch { throw new Error(t('sceneTime.travel.invalidPlace')); }
    if (typeof quote !== 'string' || !quote.trim() || quote.length > 120 || /[\r\n]/.test(quote) || zoneKey(quote) !== key)
        throw new Error(t('sceneTime.travel.invalidPlace'));
    return quote;
}

/** Use the same prose mask as the clock scanner. Do not copy hidden comments or whole long paragraphs. */
export function zoneAnchors(prose: string): Map<string, number | null> {
    const lines = new Map<string, number | null>();
    prose.split('\n').forEach((line, index) => {
        if (line.trim().includes('\r')) return;
        const quote = line.trim().slice(0, 120).trimEnd();
        if (quote) lines.set(quote, lines.has(quote) ? null : index);
    });
    return lines;
}

/** Match whole paragraphs, never the first substring in an earlier paragraph.
 * Only offer a change when both the clipped anchor and the rendered match are unique.
 * More complex Markdown (links, soft line breaks) can be left out safely. */
export function renderedAnchors(prose: string, paragraphs: string[]): Map<string, number> {
    const anchors = zoneAnchors(prose);
    const normalize = (text: string): string => text.trim().replace(/\s+/g, ' ');
    const unique = (texts: string[]): Map<string, number | null> => {
        const index = new Map<string, number | null>();
        texts.forEach((text, pos) => index.set(text, index.has(text) ? null : pos));
        return index;
    };
    const rendered = unique(paragraphs.map(normalize));
    const lines = prose.split('\n').map(line => normalize(line.replace(/(\*{1,3}|_{1,3}|~~|==)(.+?)\1/g, '$2')));
    const source = unique(lines);
    const result = new Map<string, number>();
    for (const [quote, line] of anchors) {
        if (line === null || source.get(lines[line]) !== line) continue;
        const index = rendered.get(lines[line]);
        if (index != null) result.set(quote, index);
    }
    return result;
}

export function zoneChanges(prose: string, decisions: Record<string, TimeDecision>): ZoneChange[] {
    const lines = zoneAnchors(prose);
    return Object.entries(decisions).flatMap(([key, decision]) => {
        if (decision.action !== 'zone') return [];
        const quote = zoneQuote(key);
        if (!quote) return [];
        return [{ key, quote, name: decision.name, zone: decision.zone, line: lines.get(quote) ?? null }];
    }).sort((a, b) => (a.line ?? Infinity) - (b.line ?? Infinity));
}

/**
 * One unbroken axis, in elapsed minutes plus the starting minute of day.
 * Only the labels and the interpretation of a wall reading depend on the current place.
 */
export function journeyClock(when: unknown, origin: ClockOrigin | null, changes: ZoneChange[]) {
    const wall = typeof when === 'string' && whenTextHasClock(when) ? parseWhenClock(when) : null;
    const journey: SceneJourney = { changes, from: '' };
    if (!origin || !wall || origin.zone.kind !== 'earth' || origin.home.kind !== 'earth') {
        journey.issue = t('sceneTime.travel.needClock');
        return { journey };
    }
    const start = wall.hour * 60 + wall.minute;
    const zero = wallClockToMoment(wall, origin.zone) - start * MINUTE;
    const midnight = wallClockAsUtc({ ...wall, hour: 0, minute: 0, second: 0 });
    let active = origin.zone;
    journey.from = origin.placeName || zoneCity(active);
    if (changes.some(change => change.line === null)) journey.issue = t('sceneTime.travel.detached');
    else if (changes.some(change => !parseTimeZoneName(change.zone))) journey.issue = t('sceneTime.travel.unknown');
    if (journey.issue) return { journey };

    function local(axis: number, zone: StoryZone = active): number {
        const here = momentToWallClock(zero + axis * MINUTE, zone);
        return (wallClockAsUtc({ ...here, second: 0 }) - midnight) / MINUTE;
    }

    function next(axis: number, minuteOfDay: number): number {
        const now = zero + axis * MINUTE;
        const here = momentToWallClock(now, active);
        // A prose reading names the displayed minute. Before standard time two
        // places' offsets could differ by a few seconds as well as hours.
        if (here.hour * 60 + here.minute === minuteOfDay) return axis;
        const day = wallClockAsUtc({ ...here, hour: 0, minute: 0, second: wall!.second });
        const target = day + minuteOfDay * MINUTE;
        const first = wallClockToMoment(utcWallClock(target), active);
        // A missing hour moves forward through a spring gap only while its wall
        // reading is still ahead. After the jump, 1:30 means tomorrow's 1:30.
        if (first >= now - TOLERANCE && target >= wallClockAsUtc(here) - TOLERANCE)
            return Math.max(axis, (first - zero) / MINUTE);
        // During a repeated hour, the second occurrence today may still be ahead.
        const second = target - zoneOffsetMs(active, first + DAY);
        if (second >= now - TOLERANCE && wallClockAsUtc(momentToWallClock(second, active)) === target)
            return Math.max(axis, (second - zero) / MINUTE);
        return (wallClockToMoment(utcWallClock(target + DAY), active) - zero) / MINUTE;
    }

    return { journey, axis: {
        start, local, next,
        change(change: ZoneChange): void {
            const zone = parseTimeZoneName(change.zone);
            if (zone?.kind === 'earth') active = zone;
        },
    } };
}
