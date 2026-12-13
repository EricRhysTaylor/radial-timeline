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
    const slots: ReferenceSlot[] = [];
    for (const { ref, start, finish, parent } of references) {
        let extent: ReferenceExtent = !domain ? 'unanchored' : finish <= domain.start ? 'earlier' : start >= domain.end ? 'later' : 'within';
        if (extent === 'within' && !anchors.length) extent = 'unanchored';
        if (!parent) continue;
        const seamOffset = Math.min(geometry.seamOffset, (endAngle - startAngle) / 8);
        const angle = extent === 'earlier' ? startAngle - seamOffset : extent === 'later' ? endAngle + seamOffset
            : extent === 'unanchored' ? parent.endAngle - Math.min(inset, parent.angularSize / 4)
            : angleAt(Math.max(domain!.start, start));
        const clipped = extent === 'within' && (start < domain!.start || finish > domain!.end);
        const previous = slots.at(-1);
        // Dense dates and off-range dates remain explicit selectable clusters, never discarded.
        if (previous && previous.extent === extent && Math.abs(previous.angle - angle) < 14 / radius) {
            previous.references.push(ref); previous.clipped ||= clipped;
        } else slots.push({ angle, extent, seam: extent === 'later' ? endAngle : startAngle, clipped, references: [ref] });
    }
    return { positions: primary, slots };
}

function point(radius: number, angle: number): string { return `${radius * Math.cos(angle)} ${radius * Math.sin(angle)}`; }
function arc(radius: number, from: number, to: number): string {
    return `A ${radius} ${radius} 0 ${Math.abs(to - from) > Math.PI ? 1 : 0} ${to >= from ? 1 : 0} ${point(radius, to)}`;
}

/** Keep the master marker clear of date stacks without moving the dates or the scene. */
export function referenceSourceAnchor(innerR: number, outerR: number, source: PositionInfo, slots: ReferenceSlot[]): { angle: number; radius: number } {
    const { track, base, size } = referenceRingGeometry(innerR, outerR);
    const center = source.startAngle + source.angularSize / 2;
    // Both choices sit beside the center Question icon and inside this scene.
    const offset = Math.min(32 / track, source.angularSize / 4);
    const preferred = center + offset;
    const alternate = center - offset;
    const clearance = (angle: number) => slots.reduce((closest, slot) =>
        Math.min(closest, Math.abs(2 * base * Math.sin((angle - slot.angle) / 2))), Infinity);
    // The source circle (one size in radius) beside a selected date mark, which grows to 1.35 times its reach.
    const required = size + referenceMarkReach(size) * 1.35 + 4;
    const preferredClearance = clearance(preferred);
    if (preferredClearance >= required) return { angle: preferred, radius: base };
    // Keep the circle on the reference baseline, choosing the clearer side when space is tight.
    return { angle: clearance(alternate) > preferredClearance ? alternate : preferred, radius: base };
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
