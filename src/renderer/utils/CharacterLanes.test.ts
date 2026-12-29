import { describe, expect, it } from 'vitest';
import type { TimelineItem } from '../../types';
import {
    characterLaneCast,
    characterLaneBandWidth,
    characterLaneRadii,
    characterLanesActive,
    chooseLaneCharacters,
    collectCharacterLaneEntries,
    readSceneCharacters,
    type SceneCharacters
} from './CharacterLanes';
import { renderCharacterLanes } from '../components/CharacterLanes';
import { computeRingGeometry } from '../layout/Rings';
import { CHARACTER_LANE_HEIGHT, CHARACTER_LANE_PADDING } from '../layout/LayoutConstants';

const scene = (present: string[], pov: string[] = present.slice(0, 1)): SceneCharacters => ({ present, pov: new Set(pov) });
/** One active book narrated in `mode`; omitted means the book sets none. */
const narratedBy = (mode?: 'first' | 'third' | 'omni') => ({
    books: [{ id: 'book', title: 'Book', sourceFolder: 'Book', ...(mode ? { narrationMode: mode } : {}) }],
    activeBookId: 'book',
});

describe('readSceneCharacters', () => {
    it('uses note identity for paths and aliases, and distinguishes two notes named Darcy', () => {
        const linked = (link: string, label: string, path: string) => ({
            Character: [label], rawFrontmatter: { Character: [link] }, path
        } as TimelineItem);
        const a = linked('[[Characters/Darcy|D]]', 'D', 'Book/a.md');
        const b = linked('[[Darcy]]', 'Darcy', 'Book/b.md');
        const c = linked('[[Darcy]]', 'Darcy', 'Other/c.md');
        const resolve = (_: string, source: string) => source.startsWith('Other/') ? 'Other/Darcy.md' : 'Characters/Darcy.md';
        expect(readSceneCharacters(a, narratedBy()).present).toEqual(['Darcy']);
        const plain = linked('Darcy', 'Darcy', 'Book/c.md');
        const same = characterLaneCast([a, b, plain], narratedBy(), resolve);
        expect(chooseLaneCharacters([...same.values()])).toEqual(['Darcy']);
        expect([...same.get(a)!.pov]).toEqual(['Darcy']);
        const split = characterLaneCast([a, b, c], narratedBy(), resolve);
        expect(chooseLaneCharacters([...split.values()])).toEqual(['Characters/Darcy', 'Other/Darcy']);
    });

    it('keeps an unresolved slash in a plain name separate from a linked surname', () => {
        const plain = { Character: ['Jekyll/Hyde'], rawFrontmatter: { Character: 'Jekyll/Hyde' } } as TimelineItem;
        const linked = { Character: ['Hyde'], rawFrontmatter: { Character: '[[People/Hyde#Story|Hyde]]' } } as TimelineItem;
        expect(readSceneCharacters(plain, narratedBy()).present).toEqual(['Jekyll/Hyde']);
        const cast = characterLaneCast([plain, linked], narratedBy(), () => undefined);
        expect(cast.get(plain)!.present).toEqual(['Jekyll/Hyde']);
        expect(cast.get(linked)!.present).toEqual(['Hyde']);
    });

    it('tracks one lane for a saved alias and its target without trusting stale labels', () => {
        const read = readSceneCharacters({
            Character: ['Lizzy', 'Elizabeth', 'Jane'],
            rawFrontmatter: { Character: ['[[Elizabeth|Lizzy]]', '[[Elizabeth]]', '[[Other|Kate]]'] }
        }, narratedBy());
        expect(read.present).toEqual(['Elizabeth', 'Jane']);
        expect([...read.pov]).toEqual(['Elizabeth']);
    });


    it('makes the first character POV by default and keeps the list order', () => {
        const read = readSceneCharacters({ Character: ['Elizabeth', 'Darcy'] }, narratedBy());
        expect(read.present).toEqual(['Elizabeth', 'Darcy']);
        expect([...read.pov]).toEqual(['Elizabeth']);
    });

    it('follows a scene count override', () => {
        const read = readSceneCharacters({ Character: ['Elizabeth', 'Darcy', 'Jane'], pov: 'two' }, narratedBy('third'));
        expect([...read.pov]).toEqual(['Elizabeth', 'Darcy']);
    });

    it('marks no POV character in omniscient mode', () => {
        expect(readSceneCharacters({ Character: ['Elizabeth'] }, narratedBy('omni')).pov.size).toBe(0);
    });

    it('reads each saga scene by its own book narration', () => {
        const saga = {
            books: [
                { id: 'one', title: 'One', sourceFolder: 'One', narrationMode: 'omni' as const },
                { id: 'two', title: 'Two', sourceFolder: 'Two', narrationMode: 'third' as const },
            ],
            activeBookId: 'one',
        };
        expect(readSceneCharacters({ Character: ['Ana'], bookId: 'one' }, saga).pov.size).toBe(0);
        expect([...readSceneCharacters({ Character: ['Ben'], bookId: 'two' }, saga).pov]).toEqual(['Ben']);
    });

    it('trims names and drops blanks and repeats', () => {
        expect(readSceneCharacters({ Character: [' Jane ', '', 'Jane'] }, narratedBy()).present).toEqual(['Jane']);
    });
});

describe('chooseLaneCharacters', () => {
    it('ranks POV holders by POV scenes, ahead of characters who only appear', () => {
        const scenes = [
            scene(['Darcy', 'Elizabeth']),
            scene(['Elizabeth', 'Darcy']),
            scene(['Elizabeth', 'Collins']),
            scene(['Collins', 'Charlotte']),
        ];
        // Elizabeth: 2 POV; Darcy and Collins: 1 POV each, Darcy first; Charlotte only appears.
        expect(chooseLaneCharacters(scenes)).toEqual(['Elizabeth', 'Darcy', 'Collins', 'Charlotte']);
    });

    it('fills from appearances when fewer than four ever hold POV', () => {
        const scenes = [
            scene(['Narrator', 'Ana', 'Ben']),
            scene(['Narrator', 'Ben', 'Cy']),
            scene(['Narrator', 'Ben', 'Dee', 'Eve']),
        ];
        // Ben appears 3 times; Ana, Cy, Dee and Eve once each, so the earliest (Ana, Cy) win.
        expect(chooseLaneCharacters(scenes)).toEqual(['Narrator', 'Ben', 'Ana', 'Cy']);
    });

    it('caps at four lanes and returns none for a book without characters', () => {
        expect(chooseLaneCharacters([scene(['A', 'B', 'C', 'D', 'E'], ['A', 'B', 'C', 'D', 'E'])])).toHaveLength(4);
        expect(chooseLaneCharacters([scene([])])).toEqual([]);
    });
});

describe('collectCharacterLaneEntries', () => {
    it('keeps each scene once, in wheel order, and leaves out beats', () => {
        const a = { path: 'a.md', itemType: 'Scene', Character: ['Ana'] } as TimelineItem;
        const b = { path: 'b.md', itemType: 'Scene', Character: ['Ben'] } as TimelineItem;
        const beat = { path: 'beat.md', itemType: 'Beat' } as TimelineItem;
        const positions = new Map([
            ['a.md', { startAngle: 1, endAngle: 2 }],
            ['b.md', { startAngle: 0, endAngle: 1 }],
            ['beat.md', { startAngle: 2, endAngle: 3 }],
        ]);
        const entries = collectCharacterLaneEntries([a, b, a, beat], positions, narratedBy());
        expect(entries.map(entry => entry.scene.path)).toEqual(['b.md', 'a.md']);
    });
});

describe('characterLanesActive', () => {
    it('applies only in Narrative mode, once turned on', () => {
        expect(characterLanesActive('narrative', { showCharacterLanes: true })).toBe(true);
        expect(characterLanesActive('chronologue', { showCharacterLanes: true })).toBe(false);
        expect(characterLanesActive('progress', { showCharacterLanes: true })).toBe(false);
        expect(characterLanesActive('narrative', {})).toBe(false);
    });
});

describe('character lane geometry', () => {
    it('reserves the band just inside the outermost ring and keeps the core where it was', () => {
        const base = { size: 1600, innerRadius: 200, subplotOuterRadius: 766, outerRadius: 800, numRings: 7, monthTickTerminal: 0, monthTextInset: 0, outerRingInset: 0 };
        const band = characterLaneBandWidth(4);
        const plain = computeRingGeometry(base);
        const inset = computeRingGeometry({ ...base, outerRingInset: band });

        expect(inset.lineInnerRadius).toBe(plain.lineInnerRadius);
        expect(inset.ringStartRadii[0]).toBe(200);
        const last = base.numRings - 1;
        expect(inset.ringStartRadii[last] + inset.ringWidths[last]).toBeCloseTo(766, 6);
        const gap = inset.ringStartRadii[last] - (inset.ringStartRadii[last - 1] + inset.ringWidths[last - 1]);
        expect(gap).toBeCloseTo(band, 6);

        // Lanes fit the gap: the outermost below the ring, the innermost above the next ring.
        const outerRingInner = inset.ringStartRadii[last];
        expect(characterLaneRadii(outerRingInner, 0).outer).toBe(outerRingInner - CHARACTER_LANE_PADDING);
        expect(characterLaneRadii(outerRingInner, 3).inner).toBeCloseTo(outerRingInner - band + CHARACTER_LANE_PADDING, 6);
        expect(characterLaneRadii(outerRingInner, 3).outer - characterLaneRadii(outerRingInner, 3).inner).toBe(CHARACTER_LANE_HEIGHT);
    });

    it('takes no space without lanes', () => {
        expect(characterLaneBandWidth(0)).toBe(0);
    });
});

it('draws a lane mark for every scene at 1,000 scenes', () => {
    const slice = 2 * Math.PI / 1000;
    const svg = renderCharacterLanes({
        entries: Array.from({ length: 1000 }, (_, i) => ({
            scene: { path: `Book/${i + 1}.md` } as TimelineItem,
            characters: scene(['Mara']), startAngle: i * slice, endAngle: (i + 1) * slice,
        })),
        characters: ['Mara'], ringInnerRadius: 420, outerRing: 5,
    });
    expect(svg.match(/class="ert-character-lane-mark /g)).toHaveLength(1000);
});
