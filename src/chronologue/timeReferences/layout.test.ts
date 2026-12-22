import { describe, expect, it } from 'vitest';
import type { TimelineItem } from '../../types';
import { computeChronologueLayout, computePositions } from '../../renderer/utils/SceneLayout';
import { placeTimeReferences, primaryReferenceDomain, referenceConnector, referenceMarkReach, referenceMarkSpacing, referenceRingGeometry, referenceSourceAnchor } from './layout';

const start = -Math.PI / 2, end = 3 * Math.PI / 2;
function scene(path: string, when: string, dates: string[] = []): TimelineItem {
    return { path, date: when, when: when ? new Date(`${when}T12:00:00`) : undefined, whenHasClock: false,
        rawFrontmatter: { When: when, 'Time References': dates.map((date, index) => ({ Label: `Memory ${index}`, When: date, Kind: 'recollection' })) } };
}
const week = (dates: string[]) => [scene('first.md', '2026-06-01'), scene('source.md', '2026-06-04', dates), scene('last.md', '2026-06-07')];
const layout = (items: TimelineItem[]) => computeChronologueLayout(700, 760, start, end, items);
describe('Chronologue reference overlays', () => {
    it('uses the compressed time mapping for an in-range reference', () => {
        const items = week(['2026-06-03']);
        const positions = computePositions(700, 760, start, end, items);
        const result = placeTimeReferences(items, positions, 700, 760, start, end, undefined, () => 0.25);
        expect(result.positions).toEqual(positions);
        expect(result.slots[0]).toMatchObject({ extent: 'within', angle: 0.25 });
    });
    it('counts two dates that meet across the seam as one mark, as it does anywhere else on the ring', () => {
        const items = week(['2026-06-02', '2026-06-06']);
        const positions = computePositions(700, 760, start, end, items);
        const spacing = referenceMarkSpacing(referenceRingGeometry(700, 760).size) / referenceRingGeometry(700, 760).base;
        // One date a quarter of the spacing after the seam, the other a quarter before it: almost a full turn apart as numbers.
        const first = Date.UTC(2026, 5, 2);
        const place = (gap: number) => placeTimeReferences(items, positions, 700, 760, start, end, undefined,
            time => (time < first + 86400000 ? start + gap : end - gap)).slots;
        expect(place(spacing / 4).map(slot => slot.references.length)).toEqual([2]);
        expect(place(spacing).map(slot => slot.references.length)).toEqual([1, 1]);
    });
    it.each([[], ['1952', '2040'], ['2026-06-03', '2026-06-04']].map(dates => [dates]))('preserves primary positions exactly for %j', dates => {
        const items = week(dates);
        expect(layout(items).positions).toEqual(computePositions(700, 760, start, end, items));
    });
    it('routes wholly off-range dates to opposite sides of the seam without changing the domain', () => {
        const items = week(['1952', '2040']), result = layout(items);
        expect(result.slots.map(s => s.extent)).toEqual(['earlier', 'later']);
        expect(result.slots[0].angle).toBeLessThan(start);
        expect(result.slots[1].angle).toBeGreaterThan(end);
        expect(primaryReferenceDomain(items)).toEqual(primaryReferenceDomain(week([])));
        for (const slot of result.slots) {
            const route = referenceConnector(slot, 709, referenceSourceAnchor(700, 760, result.positions.get(1)!, result.slots));
            const source = result.positions.get(1)!;
            const originAngle = source.startAngle + source.angularSize / 2 + Math.min(32 / 740.8, source.angularSize / 4);
            const { base } = referenceRingGeometry(700, 760);
            expect(base).toBeCloseTo(714.4);
            expect(route.origin.x).toBeCloseTo(base * Math.cos(originAngle));
            expect(route.origin.y).toBeCloseTo(base * Math.sin(originAngle));
            expect(route.path.match(/M /g)).toHaveLength(2);
            // The route runs at the date mark's radius (709 here), with no climb to a separate track and back.
            expect(route.discontinuity).toMatchObject({ x: expect.closeTo(0), y: expect.closeTo(-709) });
            expect(route.path).toContain('A 709 709');
            expect(route.path).not.toMatch(/NaN|Infinity/);
        }
    });
    it('separates the last master from the earlier seam stack in a 30-scene manuscript', () => {
        const items = Array.from({ length: 30 }, (_, i) => scene(`${i}.md`,
            i === 29 ? '2026-06-07' : '2026-06-01', i === 29 ? ['1952', '2040'] : []));
        const result = layout(items), source = result.positions.get(29)!;
        const { base, track, size, sourceSize } = referenceRingGeometry(700, 760);
        const earlier = result.slots.find(slot => slot.extent === 'earlier')!;
        const defaultAngle = source.startAngle + source.angularSize / 2 + Math.min(32 / track, source.angularSize / 4);
        const chosen = referenceSourceAnchor(700, 760, source, result.slots);
        const distance = (angle: number) => Math.abs(2 * base * Math.sin((angle - earlier.angle) / 2));
        expect(distance(defaultAngle)).toBeLessThan((sourceSize + size) / 2);
        expect(distance(chosen.angle)).toBeGreaterThan(size + referenceMarkReach(size) * 1.35 + 4);
        expect(chosen.angle).toBeGreaterThan(source.startAngle);
        expect(chosen.angle).toBeLessThan(source.endAngle);
        // Even in crowded scenes the source stays on the date marker baseline.
        expect(chosen.radius).toBeCloseTo(base);
        // Every date from this master must leave the same visible source square.
        const origins = result.slots.map(slot => referenceConnector(slot, base, chosen).origin);
        expect(origins[0]).toEqual(origins[1]);
        expect(result.positions).toEqual(computePositions(700, 760, start, end, items));
    });
    it('keeps an in-range date within the primary geometry, with no seam break', () => {
        const result = layout(week(['2026-06-04'])), slot = result.slots[0];
        expect(slot.extent).toBe('within');
        expect(slot.angle).toBeCloseTo(result.positions.get(1)!.endAngle - 18 / 740.8);
        expect(referenceConnector(slot, 709, referenceSourceAnchor(700, 760, result.positions.get(1)!, result.slots)).discontinuity).toBeUndefined();
    });
    it('does not invent January 1 precision for a year overlapping the manuscript week', () => {
        const result = layout(week(['2026']));
        expect(result.slots[0]).toMatchObject({ extent: 'within', clipped: true });
        expect(result.slots[0].references[0].when.text).toBe('2026');
    });
    it('uses the manuscript domain even when a Fill subplot has only one primary date', () => {
        const items = [scene('source.md', '2026-06-04', ['2026-06-01'])];
        expect(computeChronologueLayout(400, 460, start, end, items, primaryReferenceDomain(week([]))).slots[0].extent).toBe('within');
    });
    it('retains every dense declaration in bounded clusters with unchanged scene area', () => {
        const items = week(Array.from({ length: 500 }, (_, i) => String(1500 + i)));
        const result = computeChronologueLayout(70, 76, start, end, items);
        expect(result.slots.flatMap(slot => slot.references)).toHaveLength(500);
        expect(result.slots.length).toBeLessThan(10);
        expect(result.positions).toEqual(computePositions(70, 76, start, end, items));
    });
    it('labels an undated manuscript explicitly, without inventing an earlier or later relation', () => {
        expect(layout([scene('source.md', '', ['1952'])]).slots[0].extent).toBe('unanchored');
    });
    it('does not assign a made-up angle to an undated Fill ring within a dated manuscript', () => {
        const items = [scene('source.md', '', ['2026-06-04'])];
        const result = computeChronologueLayout(700, 760, start, end, items, primaryReferenceDomain(week([])));
        expect(result.slots[0].extent).toBe('unanchored');
        expect(result.slots[0].angle).toBeCloseTo(result.positions.get(0)!.endAngle - 18 / 740.8);
    });
    it('uses the same seam angle across ring radii while keeping terminals at the inner edge', () => {
        const offsets: number[] = [], horizontalOffsets: number[] = [];
        for (const [inner, outer] of [[400, 460], [500, 650], [700, 900]]) {
            const geometry = referenceRingGeometry(inner, outer);
            expect(outer - geometry.track).toBeGreaterThanOrEqual((outer - inner) * .30);
            // A mark reaches a size inward from its center: its inner tip sits half a size off the ring's edge.
            expect(geometry.base - geometry.size).toBeCloseTo(inner + geometry.size / 2);
            const result = computeChronologueLayout(inner, outer, start, end, week(['1952', '2040']));
            offsets.push(start - result.slots[0].angle, result.slots[1].angle - end);
            horizontalOffsets.push(Math.abs(geometry.base * Math.cos(result.slots[0].angle)));
        }
        offsets.forEach(offset => expect(offset).toBeCloseTo(Math.PI / 45));
        expect(horizontalOffsets[0]).toBeLessThan(horizontalOffsets[1]);
        expect(horizontalOffsets[1]).toBeLessThan(horizontalOffsets[2]);
    });
    it('keeps one Earlier group and one mark per place when a period in range sorts between earlier dates', () => {
        // A period that starts before the story and runs into it is in range. In time order it falls between the
        // earlier dates, so the groups used to split: two Earlier labels on one spot, and two marks on another.
        const items = week(['1952', '1992']);
        (items[1].rawFrontmatter!['Time References'] as unknown[]).push(
            { Label: 'Ten years of it', When: '1990', End: '2026-06-02', Kind: 'mention' },
            { Label: 'The last of it', When: '1995', End: '2026-06-02', Kind: 'mention' });
        const result = layout(items);
        expect(result.slots.map(slot => slot.extent)).toEqual(['earlier', 'within']);
        expect(result.slots[0].references.map(ref => ref.when.text)).toEqual(['1952', '1992']);
        expect(result.slots[1].references.map(ref => ref.when.text)).toEqual(['1990', '1995']);
        expect(result.slots[1].clipped).toBe(true);
    });
    it('never places two marks nearer than their click targets, and keeps the seam side of a group clear', () => {
        // Two dates an hour apart, the last scene's own day beside the Earlier group, and both off-range groups.
        const items = week(['1952', '2026-06-04 00:00', '2026-06-04 01:00', '2026-06-05', '2026-06-07', '2040']);
        const result = layout(items);
        const { base, size } = referenceRingGeometry(700, 760);
        expect(result.slots.flatMap(slot => slot.references)).toHaveLength(6);
        const hour = result.slots.find(slot => slot.references.some(ref => ref.when.text === '2026-06-04 00:00'))!;
        expect(hour.references.map(ref => ref.when.text)).toEqual(['2026-06-04 00:00', '2026-06-04 01:00']);
        const apart = (a: number, b: number) => base * Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
        for (const [index, slot] of result.slots.entries()) {
            for (const other of result.slots.slice(index + 1)) {
                expect(apart(slot.angle, other.angle)).toBeGreaterThanOrEqual(referenceMarkSpacing(size) - 1e-6);
            }
        }
        // The last day's mark steps to the far side of the Earlier group, off the stretch its route crosses.
        const earlier = result.slots.find(slot => slot.extent === 'earlier')!;
        const lastDay = result.slots.find(slot => slot.references.some(ref => ref.when.text === '2026-06-07'))!;
        expect(lastDay.angle - 2 * Math.PI).toBeCloseTo(earlier.angle - referenceMarkSpacing(size) / base);
        expect(result.positions).toEqual(computePositions(700, 760, start, end, items));
    });
    it('finds the source circle a clear place in its scene when marks sit on both first choices', () => {
        const items = week(['2026-06-04']), positions = computePositions(700, 760, start, end, items);
        const source = positions.get(1)!, center = source.startAngle + source.angularSize / 2;
        const { base, track, size } = referenceRingGeometry(700, 760);
        const [reference] = layout(items).slots[0].references;
        const slots = [32, -32].map(offset => ({ angle: center + offset / track, extent: 'within' as const, seam: start, clipped: false, references: [reference] }));
        // An Earlier label counts as taken too.
        const label = { angle: center + 100 / track, half: 40 };
        const chosen = referenceSourceAnchor(700, 760, source, slots, [label]);
        const apart = (angle: number) => Math.abs(2 * base * Math.sin((chosen.angle - angle) / 2));
        for (const slot of slots) expect(apart(slot.angle)).toBeGreaterThanOrEqual(size + referenceMarkReach(size) * 1.35 + 4);
        expect(apart(label.angle)).toBeGreaterThanOrEqual(label.half + size + 4);
        expect(chosen.angle).toBeGreaterThan(source.startAngle);
        expect(chosen.angle).toBeLessThan(source.endAngle);
        expect(chosen.radius).toBeCloseTo(base);
    });
    it('ignores non-scene dates and duplicate subplot declarations', () => {
        const source = scene('source.md', '2026-06-04', ['1952']);
        const items = [source, { ...source, subplot: 'History' }, { ...scene('beat.md', '1900'), itemType: 'Beat' }];
        expect(layout(items).slots.flatMap(s => s.references)).toHaveLength(1);
        expect(primaryReferenceDomain(items)).toEqual(primaryReferenceDomain([source]));
    });
});
