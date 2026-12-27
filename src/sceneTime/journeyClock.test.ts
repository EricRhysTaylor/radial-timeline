import { describe, expect, it } from 'vitest';
import { clockBefore, cueDescription, resolveSceneTime, scanSceneTime, type TimeDecision } from './model';
import { journeyClock, renderedAnchors, zoneAnchors, zoneChanges, zoneKey, zoneQuote, type ZoneChange } from './journeyClock';
import { sceneTimeBadge } from '../services/SceneTimeHeader';
import { sceneTimeLabel } from '../utils/sceneTimeLabel';
import { sceneEnd, storyTimeSpan } from './timeStrip';
import { parseTimeZoneName } from '../utils/timeZones';

const home = parseTimeZoneName('America/Chicago')!;
const origin = { zone: home, home, placeName: 'Minneapolis' };
const start = '2026-01-13T21:00:00';
function london(line: number): ZoneChange {
    return { key: zoneKey('Landed.'), quote: 'Landed.', name: 'London', zone: 'Europe/London', line };
}

describe('changing place in the middle of a scene', () => {
    it('spends 13 hours from Minneapolis to the hotel, including no time for changing zones', () => {
        const scan = scanSceneTime('At 9:30 pm she left.\n500 minutes later the plane landed.\nAt 11:50 am she turned her phone on.\nAt 2:50 pm she left customs.\nAt 4 pm she checked in.');
        const readings = [1290, 500, 710, 890, 960];
        const decisions: Record<string, TimeDecision> = {};
        scan.cues.forEach((cue, i) => { decisions[cue.key] = { action: i === 1 ? 'add' : 'clock', minutes: readings[i] }; });
        const saved = JSON.stringify(decisions);
        const scene = resolveSceneTime(scan, decisions, start, '13 hours', { origin, changes: [london(2)] });
        expect(scene.cues.map(cue => cue.elapsed)).toEqual([30, 530, 530, 710, 780]);
        expect(scene.journey?.changes[0]).toMatchObject({ label: 'Wed 11:50a', setting: 'Wed 5:50a' });
        expect(scene.clock.endLabel).toBe('Wed 4p');
        expect(scene.cues[4].settingLabel).toBe('Wed 10a');
        expect(scene.duration?.status).toBe('match');
        expect(scene.elapsed).toBe(780);
        expect(clockBefore(scene, 2)?.label).toBe('Wed 11:50a');
        expect(JSON.stringify(decisions)).toBe(saved);
        expect(resolveSceneTime(scan, decisions, start).elapsed).toBe(1140);
    });
    it('converts earlier calendar days west of the date line and a return without shifting time', () => {
        const auckland = parseTimeZoneName('Pacific/Auckland')!;
        const line = { ...london(0), zone: 'Pacific/Honolulu', name: 'Honolulu' };
        const trip = { origin: { zone: auckland, home: auckland }, changes: [line] };
        const scene = resolveSceneTime(scanSceneTime('Here.'), {}, '2026-01-14T08:00:00', undefined, trip);
        expect(scene.clock.endTimeLabel).toBe('9a');
        expect(scene.clock.endLabel).toBe('Tue 9a');
        expect(scene.clock.endDateLabel).toContain('13');
        expect(clockBefore(scene, 1)?.label).toBe('Tue 9a');
        expect(scene.elapsed).toBe(0);
        trip.changes.push({ ...london(1), zone: 'Pacific/Auckland', name: 'Auckland' });
        const homeAgain = resolveSceneTime(scanSceneTime('Here.\nGone.'), {}, '2026-01-14T08:00:00', undefined, trip);
        expect(homeAgain.clock.endLabel).toBe('8a');
        expect(homeAgain.elapsed).toBe(0);
    });
    it('keeps the instant when an 1875 arrival and the next reading show the same minute', () => {
        const newYork = parseTimeZoneName('America/New_York')!;
        const scan = scanSceneTime('Landing.\nAt 1:56 pm she arrived.');
        const trip = { origin: { zone: newYork, home: newYork }, changes: [london(0)] };
        const when = '1875-01-13T09:00:00';
        const scene = resolveSceneTime(scan, { [scan.cues[0].key]: { action: 'clock', minutes: 836 } }, when, undefined, trip);
        expect(scene.journey?.changes[0].label).toBe('1:56p');
        expect(scene.clock.endLabel).toBe('1:56p');
        expect(scene.elapsed).toBe(0);
        expect(resolveSceneTime(scan, {}, when, undefined, trip).estimated).toBe(0);
    });
    it('uses real elapsed minutes over the spring-forward gap and a repeated hour', () => {
        const utc = parseTimeZoneName('UTC')!;
        const at = (when: string, reading: number) => {
            const { axis } = journeyClock(when, { zone: utc, home: utc }, [london(0)]);
            axis!.change(london(0));
            const next = axis!.next(axis!.start, reading);
            return [next - axis!.start, axis!.local(next)];
        };
        expect(at('2026-03-29T00:30:00', 150)).toEqual([60, 150]);
        expect(at('2026-03-29T00:30:00', 90)).toEqual([60, 150]);
        expect(at('2026-03-29T01:15:00', 90)).toEqual([1395, 1530]);
        const { axis } = journeyClock(start, origin, [london(0)]);
        const drift = axis!.start + 1e-8;
        expect(axis!.next(drift, axis!.start)).toBe(drift);
        expect(at('2026-10-25T00:45:00', 75)).toEqual([30, 75]);
        expect(at('2026-10-25T00:15:00', 90)).toEqual([15, 90]);
    });
    it('does not invent an instant for an unknown starting clock, a missing place or another world', () => {
        expect(journeyClock('2026-01-13', origin, [london(0)]).journey.issue).toBeTruthy();
        expect(journeyClock(start, null, [london(0)]).journey.issue).toBeTruthy();
        for (const zone of ['Mars / Tharsis Gate', 'Europe/Londn']) {
            const scene = resolveSceneTime(scanSceneTime('At 4 pm she checked in.'), {}, start, undefined, { origin, changes: [{ ...london(0), zone }] });
            expect(scene.journey?.issue).toBeTruthy();
            expect(scene.clock.endLabel).toBeNull();
            expect(scene.elapsed).toBe(0);
        }
    });
    it('carries an unconfirmed clock into the new place without inventing confirmed time', () => {
        const scene = resolveSceneTime(scanSceneTime('Two hours later they left.\nLanded.\nAt 7 am she called.'), {}, start, undefined, { origin, changes: [london(1)] });
        expect(scene.journey?.changes[0]).toMatchObject({ label: 'Wed 5a', estimated: true });
        expect(scene.clock.endLabel).toBe('Wed 7a');
        expect(scene.estimated).toBe(240);
        expect(scene.cues[scene.cues.length - 1].estimated).toBe(240);
        expect(sceneTimeBadge(sceneTimeLabel(start, undefined), scene).figure).toBe('Elapsed ~4h');
        expect(storyTimeSpan(scene)).toBe('9p → ~Wed 7a');
        expect(scene.elapsed).toBe(0);
    });
    it.each([
        { follow: '', minutes: 180, end: 'Wed 6a', status: 'short', approximate: false },
        { follow: 'One hour had passed since departure.', minutes: 180, end: 'Wed 6a', status: 'short', approximate: false },
        { follow: 'Four hours had passed since departure.', minutes: 240, end: 'Wed 7a', status: 'match', approximate: true },
        { follow: 'At 10 am she left.', minutes: 420, end: 'Wed 10a', status: 'over', approximate: true },
    ])('a confirmed checkpoint replaces guesses before a change of place ($follow)', ({ follow, minutes, end, status, approximate }) => {
        const scan = scanSceneTime('At 8 am she called.\nThree hours had passed since departure.\nLanding.\n' + follow);
        const scene = resolveSceneTime(scan, { [scan.cues[1].key]: { action: 'checkpoint', minutes: 180 } }, start, '4 hours', { origin, changes: [london(2)] });
        expect(scene.cues[0]).toMatchObject({ estimated: 660, elapsed: 0, clockMinutes: 1920 });
        expect(scene.cues[1]).toMatchObject({ estimated: 180, elapsed: 180, clockMinutes: 1440, clockEstimated: false });
        expect(scene.journey?.changes[0]).toMatchObject({ label: 'Wed 6a', estimated: false });
        expect(scene.elapsed).toBe(180);
        expect(scene.estimated).toBe(minutes);
        expect(scene.clock).toMatchObject({ end: 1260 + minutes + 360, endLabel: end, endEstimated: approximate });
        expect(scene.duration?.status).toBe(status);
        expect(scene.duration?.stop?.line).toBe(status === 'over' ? 3 : undefined);
    });
    it('keeps the previous non-travel treatment of an estimate before an accepted checkpoint', () => {
        const scan = scanSceneTime('Eleven hours later she called.\nThree hours had passed since departure.');
        const decisions = { [scan.cues[1].key]: { action: 'checkpoint' as const, minutes: 180 } };
        expect(resolveSceneTime(scan, decisions, start).estimated).toBe(660);
        const trip = resolveSceneTime(scan, decisions, start, undefined, { origin, changes: [london(1)] });
        expect(trip.estimated).toBe(180);
        expect(trip.clock.endEstimated).toBe(false);
        expect(sceneTimeBadge(sceneTimeLabel(start, undefined), trip).figure).toBe('Elapsed 3h');
    });
    it('keeps an estimated calendar day when the next wall reading is confirmed', () => {
        const scan = scanSceneTime('Twenty hours later they left.\nAt 4 pm she called.\nLanding.');
        const decisions = { [scan.cues[1].key]: { action: 'clock' as const, minutes: 960 } };
        const scene = resolveSceneTime(scan, decisions, start, undefined, { origin, changes: [london(2)] });
        expect(scene.cues[1]).toMatchObject({ clockLabel: 'Thu 4p', clockEstimated: true });
        expect(scene.journey?.changes[0]).toMatchObject({ label: 'Thu 10p', estimated: true });
        expect(scene.clock.endEstimated).toBe(true);
        expect(storyTimeSpan(scene)).toBe('9p → ~Thu 10p');
        expect(sceneEnd(scene).estimated).toBe(true);
        expect(sceneTimeBadge(sceneTimeLabel(start, undefined), scene).detail).toContain('Written to ~Thu 10p');
        const confirmed = resolveSceneTime(scan, { ...decisions, [scan.cues[0].key]: { action: 'add', minutes: 1200 } },
            start, undefined, { origin, changes: [london(2)] });
        expect(confirmed.clock).toMatchObject({ endLabel: 'Thu 10p', endEstimated: false });
        expect(confirmed.estimated).toBe(confirmed.elapsed);
    });
    it('does not rewind confirmed time for an earlier unconfirmed checkpoint', () => {
        const scan = scanSceneTime('Five hours later they arrived.\nOne hour had passed since departure.');
        const scene = resolveSceneTime(scan, { [scan.cues[0].key]: { action: 'add', minutes: 300 } }, start, '4 hours', { origin, changes: [london(1)] });
        expect(scan.cues[1].kind).toBe('checkpoint');
        expect(scene.cues.map(cue => cue.estimated)).toEqual([300, 300]);
        expect(scene.estimated).toBe(scene.elapsed);
        expect(scene.clock.endLabel).toBe('Wed 8a');
        expect(scene.duration).toMatchObject({ status: 'over', confirmed: true });
    });
    it('keeps the real instant when a confirmed checkpoint conflicts with the journey', () => {
        const scan = scanSceneTime('Three hours later they arrived.\nOne hour had passed since departure.\nAt 7 am she left.');
        const scene = resolveSceneTime(scan, {
            [scan.cues[0].key]: { action: 'add', minutes: 180 },
            [scan.cues[1].key]: { action: 'checkpoint', minutes: 60 },
            [scan.cues[2].key]: { action: 'clock', minutes: 420 },
        }, start, '2 hours', { origin, changes: [london(1)] });
        expect(scene.cues[1].conflict).toBe(true);
        expect(scene.cues.map(cue => cue.estimated)).toEqual([180, 180, 240]);
        expect(scene.elapsed).toBe(240);
        expect(scene.duration).toMatchObject({ status: 'over', confirmed: true });
    });
    it('keeps an exact confirmed advance in seconds out of the estimated total label', () => {
        const scan = scanSceneTime('Twenty seconds later they arrived.');
        const scene = resolveSceneTime(scan, { [scan.cues[0].key]: { action: 'add', minutes: 1 / 3 } }, start, undefined, { origin, changes: [london(0)] });
        expect(scene.estimated).toBe(scene.elapsed);
        expect(scene.clock.endEstimated).toBe(false);
        expect(sceneTimeBadge(sceneTimeLabel(start, undefined), scene).figure).toBe('Elapsed 20s');
    });
    it('explains an unresolved earlier vague reading instead of claiming a backwards checkpoint', () => {
        const scan = scanSceneTime('Dawn.\nLanding.\nAt 7 am she called.');
        const scene = resolveSceneTime(scan, { [scan.cues[1].key]: { action: 'clock', minutes: 420 } }, start, undefined, { origin, changes: [london(1)] });
        expect(scene.conflict).toBe(true);
        expect(scene.journey?.issue).toContain('dawn');
        expect(cueDescription(scene.cues[1])).toBe(scene.journey?.issue);
    });
    it('rejects broken anchor records and skips bare carriage returns without losing CRLF support', () => {
        expect(() => zoneQuote('zone-start-v1:broken')).toThrow('Invalid place marker');
        expect(zoneAnchors('Taxi.\rLanding.').size).toBe(0);
        expect(zoneAnchors('Taxi.\r\nLanding.').get('Landing.')).toBe(1);
    });
    it('keeps both clocks when five elapsed hours leave the same local reading', () => {
        const when = '2026-01-13T09:00:00';
        const londonZone = parseTimeZoneName('Europe/London')!;
        const scan = scanSceneTime('Five hours later she arrived.\nLanding.');
        const scene = resolveSceneTime(scan, { [scan.cues[0].key]: { action: 'add', minutes: 300 } }, when, undefined, {
            origin: { zone: londonZone, home: londonZone },
            changes: [{ ...london(1), zone: 'America/New_York', name: 'New York' }],
        });
        expect(scene.elapsed).toBe(300);
        expect(storyTimeSpan(scene)).toBe('9a → 9a');
        expect(sceneTimeBadge(sceneTimeLabel(when, undefined), scene).detail).toBe('Written to 9a');
    });
    it('uses unique rendered paragraphs, including emphasis, never an earlier substring', () => {
        const blocks = ['Earlier: We landed.', 'We landed.', 'On the runway.'];
        const source = 'Earlier: We landed.\n\nWe landed.\n\nOn the **runway**.';
        const positions = renderedAnchors(source, blocks);
        expect(positions.get('We landed.')).toBe(1);
        expect(positions.get('On the **runway**.')).toBe(2);
        expect(renderedAnchors(source, blocks.slice(0, 1)).has('We landed.')).toBe(false);
        expect(renderedAnchors(source, [...blocks, blocks[1]]).has('We landed.')).toBe(false);
        expect(renderedAnchors(source + '\n\n*We landed.*', blocks).has('We landed.')).toBe(false);
        const long = 'a'.repeat(120);
        expect(renderedAnchors(long + ' B.', [long + ' A.', long + ' B.']).get(long)).toBe(1);
    });
    it('anchors only once and follows a unique line when prose moves', () => {
        const marks: Record<string, TimeDecision> = { [zoneKey('Landed.')]: { name: 'London', zone: 'Europe/London', action: 'zone', minutes: 0 } };
        expect(zoneChanges('Taxi.\nLanded.', marks)[0].line).toBe(1);
        expect(zoneChanges('Landed.\nTaxi.', marks)[0].line).toBe(0);
        expect(zoneChanges('Landed.\nLanded.', marks)[0].line).toBeNull();
        expect(zoneChanges('Landing.', marks)[0].line).toBeNull();
        expect([...zoneAnchors('L'.repeat(200)).keys()][0].length).toBe(120);
    });
});
