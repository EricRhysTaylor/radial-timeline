import { parseTimeZoneName } from '../../utils/timeZones';
import { parseWhenMoment } from '../../utils/date';
import { describe, it, expect } from 'vitest';
import { validatePlacement } from './validatePlacement';
import type { PlacementInterval, PlacementNeighbor } from './types';

function neighbor(title: string, iso: string, durationMs: number | null = null): PlacementNeighbor {
    return { path: `${title}.md`, title, when: new Date(iso), durationMs };
}

function interval(
    lowerIso: string,
    upperIso: string,
    lower: PlacementNeighbor | null = null,
    upper: PlacementNeighbor | null = null
): PlacementInterval {
    return {
        lowerMs: new Date(lowerIso).getTime(),
        upperMs: new Date(upperIso).getTime(),
        lowerNeighbor: lower ?? neighbor('Previous', lowerIso),
        upperNeighbor: upper ?? neighbor('Next', upperIso)
    };
}

describe('validatePlacement', () => {
    it('accepts a date strictly inside the interval', () => {
        const result = validatePlacement(
            new Date('2024-03-05T12:00:00'),
            interval('2024-03-05T08:00:00', '2024-03-05T18:00:00'),
            null
        );
        expect(result.kind).toBe('ok');
        if (result.kind !== 'ok') return;
        expect(result.storedWhen).toBe('2024-03-05 12:00');
        expect(result.when.getTime()).toBe(new Date('2024-03-05T12:00:00').getTime());
    });

    it('rejects a date equal to the lower bound', () => {
        const result = validatePlacement(
            new Date('2024-03-05T08:00:00'),
            interval('2024-03-05T08:00:00', '2024-03-05T18:00:00'),
            null
        );
        expect(result).toMatchObject({ kind: 'rejected', reason: 'outside_bounds' });
    });

    it('rejects a date equal to the upper bound', () => {
        const result = validatePlacement(
            new Date('2024-03-05T18:00:00'),
            interval('2024-03-05T08:00:00', '2024-03-05T18:00:00'),
            null
        );
        expect(result).toMatchObject({ kind: 'rejected', reason: 'outside_bounds' });
    });

    it('rejects a date outside the interval entirely', () => {
        const result = validatePlacement(
            new Date('2024-03-09T12:00:00'),
            interval('2024-03-05T08:00:00', '2024-03-05T18:00:00'),
            null
        );
        expect(result).toMatchObject({ kind: 'rejected', reason: 'outside_bounds' });
    });

    // The reason this validator exists at all.
    it('rejects a candidate that only clears a bound on its seconds', () => {
        // 45 seconds past the lower bound — stores as 08:00, which IS the bound.
        const result = validatePlacement(
            new Date('2024-03-05T08:00:45'),
            interval('2024-03-05T08:00:00', '2024-03-05T18:00:00'),
            null
        );
        expect(result).toMatchObject({ kind: 'rejected', reason: 'outside_bounds' });
        if (result.kind !== 'rejected') return;
        expect(result.message).toContain('Previous');
    });

    it('rejects a candidate that seconds-truncation pushes onto the upper bound', () => {
        const result = validatePlacement(
            new Date('2024-03-05T17:59:30'),
            interval('2024-03-05T08:00:00', '2024-03-05T18:00:00'),
            null
        );
        // 17:59:30 stores as 17:59, still inside — this one must pass.
        expect(result.kind).toBe('ok');
        if (result.kind !== 'ok') return;
        expect(result.storedWhen).toBe('2024-03-05 17:59');
    });

    it('rejects an interval narrower than two minutes', () => {
        const result = validatePlacement(
            new Date('2024-03-05T08:00:30'),
            interval('2024-03-05T08:00:00', '2024-03-05T08:01:00'),
            null
        );
        expect(result).toMatchObject({ kind: 'rejected', reason: 'no_room' });
    });

    it('rejects a null or invalid date', () => {
        const bounds = interval('2024-03-05T08:00:00', '2024-03-05T18:00:00');
        expect(validatePlacement(null, bounds, null)).toMatchObject({ reason: 'unparsable' });
        expect(validatePlacement(new Date('nonsense'), bounds, null)).toMatchObject({ reason: 'unparsable' });
    });

    it('works against an open lower bound with no neighbour', () => {
        const bounds: PlacementInterval = {
            lowerMs: new Date('2024-03-04T12:00:00').getTime(),
            upperMs: new Date('2024-03-05T12:00:00').getTime(),
            lowerNeighbor: null,
            upperNeighbor: neighbor('Opening', '2024-03-05T12:00:00')
        };
        expect(validatePlacement(new Date('2024-03-05T06:00:00'), bounds, null).kind).toBe('ok');
    });

    describe('overlap warnings', () => {
        it('warns when the previous scene runs past the candidate', () => {
            const bounds = interval(
                '2024-03-05T08:00:00',
                '2024-03-05T18:00:00',
                neighbor('Previous', '2024-03-05T08:00:00', 4 * 60 * 60 * 1000)
            );
            const result = validatePlacement(new Date('2024-03-05T10:00:00'), bounds, null);
            expect(result.kind).toBe('ok');
            if (result.kind !== 'ok') return;
            expect(result.overlapWarning).toMatchObject({
                kind: 'previous_runs_past',
                neighborTitle: 'Previous',
                overlapMs: 2 * 60 * 60 * 1000
            });
        });

        it('warns when the dragged scene runs past the next scene', () => {
            const bounds = interval('2024-03-05T08:00:00', '2024-03-05T12:00:00');
            const result = validatePlacement(
                new Date('2024-03-05T11:00:00'),
                bounds,
                3 * 60 * 60 * 1000
            );
            expect(result.kind).toBe('ok');
            if (result.kind !== 'ok') return;
            expect(result.overlapWarning).toMatchObject({
                kind: 'dragged_runs_past',
                neighborTitle: 'Next',
                overlapMs: 2 * 60 * 60 * 1000
            });
        });

        it('does not warn when durations fit', () => {
            const bounds = interval(
                '2024-03-05T08:00:00',
                '2024-03-05T18:00:00',
                neighbor('Previous', '2024-03-05T08:00:00', 30 * 60 * 1000)
            );
            const result = validatePlacement(new Date('2024-03-05T12:00:00'), bounds, 30 * 60 * 1000);
            expect(result.kind).toBe('ok');
            if (result.kind !== 'ok') return;
            expect(result.overlapWarning).toBeNull();
        });

        it('never blocks on an overlap', () => {
            const bounds = interval(
                '2024-03-05T08:00:00',
                '2024-03-05T18:00:00',
                neighbor('Previous', '2024-03-05T08:00:00', 9 * 60 * 60 * 1000)
            );
            expect(validatePlacement(new Date('2024-03-05T09:00:00'), bounds, null).kind).toBe('ok');
        });
    });
});

describe('placement across daylight-saving transitions', () => {
    const chicago = parseTimeZoneName('America/Chicago')!;
    const rome = parseTimeZoneName('Europe/Rome')!;

    it('places a Rome scene in real time between Chicago scenes across the fall-back hour', () => {
        const lowerMs = Date.parse('2026-11-01T06:50:00Z');
        const upperMs = Date.parse('2026-11-01T08:10:00Z');
        const interval = { lowerMs, upperMs, lowerNeighbor: null, upperNeighbor: null, usesMoments: true };
        const moment = Date.parse('2026-11-01T07:35:00Z');
        expect(validatePlacement(moment, interval, null, { zone: rome, home: chicago, away: true }))
            .toMatchObject({ kind: 'ok', storedWhen: '2026-11-01 08:35', moment });
    });

    // In 1875 New York's clock ran 4 h 56 min 2 s behind London's, so 12:56 AM in London is 7:59:58 PM there.
    it('stores the minute an author picks on the home clock for a scene odd seconds away', () => {
        const london = parseTimeZoneName('Europe/London')!;
        const newYork = parseTimeZoneName('America/New_York')!;
        const interval = {
            lowerMs: parseWhenMoment('1875-02-22 10:00', newYork)!,
            upperMs: parseWhenMoment('1875-05-01 18:30', newYork)!,
            lowerNeighbor: null, upperNeighbor: null, usesMoments: true,
        };
        const clock = { zone: newYork, home: london, away: true };
        const result = validatePlacement(parseWhenMoment('1875-02-23 00:56', london), interval, null, clock);
        expect(result).toMatchObject({ kind: 'ok', storedWhen: '1875-02-22 20:00' });
        if (result.kind !== 'ok') return;
        expect([result.when.getHours(), result.when.getMinutes()]).toEqual([0, 56]);
        // A minute after the scene before it reads on the home clock is a minute after it, not the same time.
        expect(validatePlacement(parseWhenMoment('1875-02-22 14:57', london), interval, null, clock))
            .toMatchObject({ kind: 'ok', storedWhen: '1875-02-22 10:01' });
        expect(validatePlacement(parseWhenMoment('1875-02-22 14:56', london), interval, null, clock))
            .toMatchObject({ kind: 'rejected', reason: 'outside_bounds' });
    });

    // On 1883-11-18 New York's clock went back from 12:03:58 to 12:00. 12:03 there is 16:59:02 in London, and a London
    // When of 16:59 or 17:00 reads 12:02 or 12:00 in New York: no When holds the picked minute.
    it('refuses a minute that a clock change makes impossible to store, instead of storing another one', () => {
        const london = parseTimeZoneName('Europe/London')!;
        const newYork = parseTimeZoneName('America/New_York')!;
        const interval = {
            lowerMs: parseWhenMoment('1883-11-18 16:00', london)!,
            upperMs: parseWhenMoment('1883-11-18 18:00', london)!,
            lowerNeighbor: null, upperNeighbor: null, usesMoments: true,
        };
        const clock = { zone: london, home: newYork, away: true };
        const place = (when: string) => validatePlacement(parseWhenMoment(when, newYork), interval, null, clock);
        expect(place('1883-11-18 12:03')).toMatchObject({ kind: 'rejected', reason: 'unparsable' });
        // The minutes around the change that a London When can hold still work.
        for (const when of ['1883-11-18 11:30', '1883-11-18 12:30']) {
            const result = place(when);
            expect(result.kind).toBe('ok');
            if (result.kind !== 'ok') return;
            expect(`${result.when.getHours()}:${result.when.getMinutes()}`).toBe(when.slice(11));
        }
    });

    it('drops the seconds of a moment on clocks whole minutes apart, as before', () => {
        const lowerMs = Date.parse('2024-03-05T08:00:00Z');
        const upperMs = Date.parse('2024-03-05T18:00:00Z');
        const interval = { lowerMs, upperMs, lowerNeighbor: null, upperNeighbor: null, usesMoments: true };
        expect(validatePlacement(Date.parse('2024-03-05T12:00:45Z'), interval, null, { zone: rome, home: chicago, away: true }))
            .toMatchObject({ kind: 'ok', storedWhen: '2024-03-05 13:00', moment: Date.parse('2024-03-05T12:00:00Z') });
    });

    it('rejects the second occurrence of a local time the When format cannot distinguish', () => {
        const lowerMs = Date.parse('2026-11-01T07:00:00Z');
        const upperMs = Date.parse('2026-11-01T08:30:00Z');
        const interval = { lowerMs, upperMs, lowerNeighbor: null, upperNeighbor: null, usesMoments: true };
        expect(validatePlacement(Date.parse('2026-11-01T07:30:00Z'), interval, null, { zone: chicago, home: chicago, away: false }))
            .toMatchObject({ kind: 'rejected', reason: 'unparsable' });
    });
});
