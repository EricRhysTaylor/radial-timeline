import type { TimelineItem } from '../../types';
import { isSceneItem, sceneKey } from '../../utils/sceneHelpers';
import { FLOATING_ZONE, momentToWallClock, sceneMoment, utcWallClock, wallClockAsUtc, wallClockToMoment } from '../../utils/timeZones';
import type { PositionInfo } from '../../renderer/utils/SceneLayout';
import { parseReferenceDate, readTimeReferences, TIME_REFERENCES_KEY, type TimeReference } from './model';

export type ReferenceExtent = 'within' | 'earlier' | 'later' | 'unanchored';
export interface ReferenceDomain { start: number; end: number }
export interface ReferenceSlot {
    angle: number;
    extent: ReferenceExtent;
    seam: number;
    clipped: boolean;
    references: TimeReference[];
}
export interface ReferenceLayout { positions: Map<number, PositionInfo>; slots: ReferenceSlot[] }

/**
 * A date mark's proportions, in multiples of the ring's reference size: an arrowhead spans two sizes across the ring
 * and one and a half along it; a double arrowhead adds a second one a little more than a size further on.
 */
export const REFERENCE_MARK = { span: 2, length: 1.5, gap: 1.2 } as const;
/** How far a date mark reaches along the ring from its center: half a double arrowhead. */
export const referenceMarkReach = (size: number): number => size * (REFERENCE_MARK.length + REFERENCE_MARK.gap) / 2;
/** Half of a date mark's click target, along the ring and across it. */
export const referenceMarkHit = (size: number): number => Math.max(10, referenceMarkReach(size));
/**
 * The least distance between two date marks, center to center along the lane they sit in. Nearer than this their click
 * targets would overlap, so their dates share one mark with a count.
 */
export const referenceMarkSpacing = (size: number): number => 2 * referenceMarkHit(size) + 4;
/**
 * How far an upright count reaches across the ring from its own center, in multiples of its size: half its height at the
 * top and bottom of the ring, half its width (a digit is .64 wide) at the sides, both in between.
 */
export const referenceCountReach = (count: number, angle: number): number =>
    Math.abs(Math.cos(angle)) * String(count).length * .32 + Math.abs(Math.sin(angle)) * .36;
/** From a mark's center to its count's, across the ring: clear of a selected mark's 1.35 times growth. */
export const referenceCountLift = (size: number, countSize: number, reach: number): number => size * 1.35 + countSize * Math.max(.5, reach) + 2;
/**
 * The size of the number over a mark that holds several references. It follows the mark, so it reads at a glance on a
 * wide ring (Eric, 2026-12-22: 13 units was too small). `room` is what the scene titles leave free, from the ring's
 * inner edge out: on a thin ring the count shrinks to stay under them, down to 13 units.
 */
export function referenceCountSize(size: number, room: number, reach: number): number {
    // The mark's center is a size and a half in; the digits' outline is 2 units wide.
    const fits = (room - size * 1.5 - referenceCountLift(size, 0, reach) - 2) / (Math.max(.5, reach) + reach);
    return Math.max(13, Math.min(size * 2.2, fits));
}

/**
 * The way a date lies from its scene: back in time, forward, or both (around the scene's own time, or a mark whose
 * references point both ways). `beyond` is a date before the timeline's start or after its end.
 */
export type ReferenceDirection = 'back' | 'forward' | 'both';
export interface ReferenceMark { direction: ReferenceDirection; beyond: boolean }
/** The mark several references share: their own when they agree, otherwise a diamond. */
export function sharedReferenceMark(marks: ReferenceMark[]): ReferenceMark {
    return marks.every(mark => mark.direction === marks[0].direction) ? marks[0] : { direction: 'both', beyond: false };
}
/**
 * The outlines of a date's mark, as polygon points centered on (x, y), at `angle` on the ring: at the top (-π/2) back
 * points left and forward right. The timeline and the popover both draw from here, so their symbols match.
 */
export function referenceMarkShapes(x: number, y: number, angle: number, size: number, { direction, beyond }: ReferenceMark): string[] {
    const num = (value: number): number => Number(value.toFixed(2));
    // Along the ring clockwise on screen (forward in time), and across it, outward.
    const along = [-Math.sin(angle), Math.cos(angle)], across = [Math.cos(angle), Math.sin(angle)];
    const at = (t: number, r: number) => `${num(x + along[0] * t + across[0] * r)},${num(y + along[1] * t + across[1] * r)}`;
    const half = size * REFERENCE_MARK.span / 2, length = size * REFERENCE_MARK.length, gap = size * REFERENCE_MARK.gap;
    if (direction === 'both') return [[at(length / 2, 0), at(0, half), at(-length / 2, 0), at(0, -half)].join(' ')];
    const sign = direction === 'forward' ? 1 : -1;
    return (beyond ? [-gap / 2, gap / 2] : [0]).map(shift => {
        const center = shift * sign;
        return [at(center - sign * length / 2, half), at(center + sign * length / 2, 0), at(center - sign * length / 2, -half)].join(' ');
    });
}
/** A stretch of the marks' lane: a center angle and a half-width in SVG units along the ring. */
export interface LaneSpan { angle: number; half: number }
/** The shortest signed way round the ring from one angle to another. */
const turn = (from: number, to: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Shared ring geometry keeps routes, stacked markers and seam labels in the scene interior. */
export function referenceRingGeometry(innerR: number, outerR: number) {
    const thickness = outerR - innerR;
    const size = Math.min(10, thickness * .16);
    // A mark reaches one size to either side of its center across the ring; stacked marks keep a small gap.
    const pitch = size * REFERENCE_MARK.span + 4;
    // Half a size clear of the ring's inner edge, where the backdrop ring meets it, so the mark and its casing sit
    // wholly on the scene.
    const base = innerR + size * 1.5;
    return {
        track: innerR + thickness * .68,
        base, size, pitch,
        sourceSize: Math.min(16, thickness * .26),
        capacity: Math.max(1, Math.min(3, Math.floor((outerR - base - size) / pitch) + 1)),
        seamOffset: Math.PI / 45,
    };
}

function sceneRange(item: TimelineItem): ReferenceDomain | undefined {
    const moment = sceneMoment(item);
    if (moment === null) return undefined;
    const declared = parseReferenceDate(item.rawFrontmatter?.When);
    const zone = item.readsOn?.zone ?? item.clock?.zone ?? FLOATING_ZONE;
    if (!declared) {
        if (item.whenHasClock !== false) return { start: moment, end: moment + 1 };
        const wall = momentToWallClock(moment, zone);
        const midnight = { ...wall, hour: 0, minute: 0, second: 0 };
        return { start: wallClockToMoment(midnight, zone), end: wallClockToMoment(utcWallClock(wallClockAsUtc(midnight) + 86400000), zone) };
    }
    return {
        start: wallClockToMoment(utcWallClock(declared.start), zone),
        end: wallClockToMoment(utcWallClock(declared.end), zone),
    };
}

/** Precision bounds describe the primary When dates only, never reference dates. */
export function primaryReferenceDomain(items: TimelineItem[]): ReferenceDomain | undefined {
    const bounds = items.filter(isSceneItem).flatMap(item => sceneRange(item) ?? []);
    return bounds.length ? { start: Math.min(...bounds.map(b => b.start)), end: Math.max(...bounds.map(b => b.end)) } : undefined;
}

export function referenceDateIdentity(ref: TimeReference): string { return ref.end ? `${ref.when.text}/${ref.end.text}` : ref.when.text; }

/** Overlay dates onto the existing scene geometry. Primary positions are never reallocated. */
export function placeTimeReferences(items: TimelineItem[], primary: Map<number, PositionInfo>,
    innerR: number, outerR: number, startAngle: number, endAngle: number,
    domain = primaryReferenceDomain(items), compressedAngleAt?: (time: number) => number): ReferenceLayout {
    const seen = new Set<string>();
    const references = items.flatMap((item, index) => {
        const key = sceneKey(item);
        if (!isSceneItem(item) || !item.path || seen.has(key)) return [];
        seen.add(key);
        const zone = item.readsOn?.zone ?? item.clock?.zone ?? FLOATING_ZONE;
        const toMoment = (time: number) => wallClockToMoment(utcWallClock(time), zone);
        return readTimeReferences(item.rawFrontmatter?.[TIME_REFERENCES_KEY], item.path).references.map(ref => ({
            ref, start: toMoment(ref.when.start), finish: toMoment(ref.end?.end ?? ref.when.end), parent: primary.get(index),
        }));
    }).sort((a, b) => a.start - b.start || a.ref.path.localeCompare(b.ref.path) || a.ref.index - b.ref.index);
    const geometry = referenceRingGeometry(innerR, outerR);
    const radius = geometry.track;
    const inset = Math.min(18 / radius, (endAngle - startAngle) / 8);
    const anchors = items.flatMap((item, i) => {
        const position = primary.get(i);
        const range = isSceneItem(item) ? sceneRange(item) : undefined;
        return position && range
            ? [{ time: range.start, angle: position.endAngle - Math.min(inset, position.angularSize / 4) }] : [];
    }).sort((a, b) => a.time - b.time || a.angle - b.angle)
        .filter((anchor, i, all) => i === 0 || anchor.time !== all[i - 1].time);
    const angleAt = (time: number): number => {
        if (compressedAngleAt) return compressedAngleAt(time);
        const right = anchors.findIndex(a => a.time >= time);
        if (right === 0) return anchors[0].angle;
        if (right === -1) return anchors[anchors.length - 1].angle;
        const a = anchors[right - 1], b = anchors[right];
        return a.angle + (b.angle - a.angle) * (time - a.time) / (b.time - a.time);
    };
    const seamOffset = Math.min(geometry.seamOffset, (endAngle - startAngle) / 8);
    const seamOf = (extent: ReferenceExtent): number => extent === 'later' ? endAngle : startAngle;
    const groupAngle = { earlier: startAngle - seamOffset, later: endAngle + seamOffset };
    const dated = references.flatMap(({ ref, start, finish, parent }) => {
        let extent: ReferenceExtent = !domain ? 'unanchored' : finish <= domain.start ? 'earlier' : start >= domain.end ? 'later' : 'within';
        if (extent === 'within' && !anchors.length) extent = 'unanchored';
        return parent ? [{ ref, start, finish, parent, extent }] : [];
    });
    // Marks are spaced where they are drawn, on the reference baseline.
    const spacing = referenceMarkSpacing(geometry.size) / geometry.base;
    const groups = (['earlier', 'later'] as const).filter(side => dated.some(entry => entry.extent === side));
    /**
     * The stretch from an Earlier or Later group to the seam carries that group's route and its seam mark. A date in
     * the story's range that would sit there, or touch the group, steps to the group's far side.
     */
    const clearOfGroups = (angle: number): number => {
        for (const side of groups) {
            const towardSeam = turn(groupAngle[side], seamOf(side));
            const direction = Math.sign(towardSeam);
            const along = turn(groupAngle[side], angle) * direction;
            if (along > -spacing && along <= Math.abs(towardSeam) + 1e-9) angle -= (along + spacing) * direction;
        }
        return angle;
    };
    const slots: ReferenceSlot[] = [];
    for (const { ref, start, finish, parent, extent } of dated) {
        const angle = extent === 'earlier' || extent === 'later' ? groupAngle[extent]
            : clearOfGroups(extent === 'unanchored' ? parent.endAngle - Math.min(inset, parent.angularSize / 4)
                : angleAt(Math.max(domain!.start, start)));
        const clipped = extent === 'within' && (start < domain!.start || finish > domain!.end);
        // Dense dates and off-range dates remain explicit selectable clusters, never discarded. Dates arrive in time
        // order, so a date in range can sort between two Earlier dates: every slot is a candidate, not only the last.
        // The distance is the short way round: the first and last dates can meet across the seam.
        const apart = (slot: ReferenceSlot): number => Math.abs(turn(slot.angle, angle));
        const nearest = slots.filter(slot => slot.extent === extent && apart(slot) < spacing)
            .sort((a, b) => apart(a) - apart(b))[0];
        if (nearest) { nearest.references.push(ref); nearest.clipped ||= clipped; }
        else slots.push({ angle, extent, seam: seamOf(extent), clipped, references: [ref] });
    }
    return { positions: primary, slots };
}

function point(radius: number, angle: number): string { return `${radius * Math.cos(angle)} ${radius * Math.sin(angle)}`; }
function arc(radius: number, from: number, to: number): string {
    return `A ${radius} ${radius} 0 ${Math.abs(to - from) > Math.PI ? 1 : 0} ${to >= from ? 1 : 0} ${point(radius, to)}`;
}

/** Keep the master marker clear of date stacks without moving the dates or the scene. */
export function referenceSourceAnchor(innerR: number, outerR: number, source: PositionInfo, slots: ReferenceSlot[], labels: LaneSpan[] = []): { angle: number; radius: number } {
    const { track, base, size } = referenceRingGeometry(innerR, outerR);
    const center = source.startAngle + source.angularSize / 2;
    // The first two choices sit beside the center Question icon and inside this scene.
    const offset = Math.min(32 / track, source.angularSize / 4);
    const preferred = center + offset;
    const alternate = center - offset;
    // The source circle (one size in radius) beside a selected date mark, which grows to 1.35 times its reach, or
    // beside an Earlier or Later label.
    const taken = [...slots.map(slot => ({ angle: slot.angle, half: referenceMarkReach(size) * 1.35 })), ...labels];
    const room = (angle: number) => taken.reduce((least, span) =>
        Math.min(least, Math.abs(2 * base * Math.sin((angle - span.angle) / 2)) - span.half - size - 4), Infinity);
    // Then every other place on the baseline in this scene, nearest first: outside the icon's stretch, and a circle
    // and its casing clear of the scene's edges.
    const edge = (size + 4) / base, step = size / 2 / base;
    const others: number[] = [];
    for (let angle = source.startAngle + edge; angle <= source.endAngle - edge; angle += step) {
        if (Math.abs(angle - center) > offset) others.push(angle);
    }
    others.sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred));
    const choices = [preferred, alternate, ...others];
    // Keep the circle on the reference baseline; where the scene has no clear place, take the clearest.
    const angle = choices.find(choice => room(choice) >= 0) ?? choices.reduce((best, choice) => room(choice) > room(best) ? choice : best);
    return { angle, radius: base };
}

/**
 * The route runs along the ring at its date mark's own radius, the lane the marks sit in, so it never climbs away from
 * the marks and drops back (Eric, 2026-11-10). A real gap holds the Lucide Activity seam mark.
 */
export function referenceConnector(slot: ReferenceSlot, terminalRadius: number, source: { angle: number; radius: number }): { path: string; origin: { x: number; y: number }; discontinuity?: { x: number; y: number; rotation: number } } {
    const track = terminalRadius;
    const { angle: from, radius: sourceRadius } = source;
    let path = `M ${point(sourceRadius, from)} `;
    const offRange = slot.extent === 'earlier' || slot.extent === 'later';
    let discontinuity: { x: number; y: number; rotation: number } | undefined;
    if (offRange) {
        const direction = slot.extent === 'later' ? 1 : -1;
        const halfGap = Math.min(16 / track, Math.abs(slot.angle - slot.seam) / 3);
        path += `${arc(track, from, slot.seam - direction * halfGap)} M ${point(track, slot.seam + direction * halfGap)} ${arc(track, slot.seam + direction * halfGap, slot.angle)}`;
        discontinuity = { x: track * Math.cos(slot.seam), y: track * Math.sin(slot.seam), rotation: slot.seam * 180 / Math.PI + 90 };
    } else path += arc(track, from, slot.angle);
    return { path, origin: { x: sourceRadius * Math.cos(from), y: sourceRadius * Math.sin(from) }, discontinuity };
}
