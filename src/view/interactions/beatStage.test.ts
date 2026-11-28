import { describe, expect, it } from 'vitest';
import { beatStagePaths, type RingItem } from './beatStage';

const scene = (path: string): RingItem => ({ kind: 'Scene', path });
const moment = (path: string): RingItem => ({ kind: 'Beat', path, beatKind: 'moment' });
const run = (path: string): RingItem => ({ kind: 'Beat', path, beatKind: 'run' });

// Save the Cat, each beat after the scene it happens in: Setup (run) in 1, Theme Stated (moment)
// in 2, Catalyst (moment) and Debate (run) both in 4, Break into Two (moment) in 6, then
// Fun and Games (run) in 6 too, running to the end.
const ring: RingItem[] = [
    scene('1'), run('setup'), scene('2'), moment('theme'), scene('3'),
    scene('4'), moment('catalyst'), run('debate'), scene('5'),
    scene('6'), moment('break'), run('fun'), scene('7'), scene('8'),
];

describe('the scenes a beat lights', () => {
    it('lights only its own scene for a moment', () => {
        expect(beatStagePaths(ring, 'theme')).toEqual(['2']);
        expect(beatStagePaths(ring, 'catalyst')).toEqual(['4']);
        expect(beatStagePaths(ring, 'break')).toEqual(['6']);
    });
    it('runs a run past the moments inside it, up to the next run\'s scene', () => {
        expect(beatStagePaths(ring, 'setup')).toEqual(['1', '2', '3']);
        expect(beatStagePaths(ring, 'debate')).toEqual(['4', '5']);
    });
    it('runs the last run to the end of the book', () => {
        expect(beatStagePaths(ring, 'fun')).toEqual(['6', '7', '8']);
    });
    it('keeps a run\'s own scene when the next run shares it', () => {
        const shared = [scene('1'), run('a'), run('b'), scene('2')];
        expect(beatStagePaths(shared, 'a')).toEqual(['1']);
        expect(beatStagePaths(shared, 'b')).toEqual(['1', '2']);
    });
    it('starts a run with the scenes after it when no scene comes before', () => {
        const opening = [run('opening'), scene('1'), scene('2'), run('setup'), scene('3')];
        expect(beatStagePaths(opening, 'opening')).toEqual(['1']);
        expect(beatStagePaths([moment('first'), scene('1')], 'first')).toEqual([]);
    });
    it('is empty for a beat that is not on the ring', () => {
        expect(beatStagePaths(ring, 'missing')).toEqual([]);
    });
});
