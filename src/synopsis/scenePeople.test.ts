import { describe, expect, it } from 'vitest';
import type { TimelineItem } from '../types';
import type { RadialTimelineSettings } from '../types/settings';
import { sceneFields } from './sceneDetails';
import { scenePeople } from './scenePeople';

describe('hover and pinned scene characters', () => {
    it('keeps the POV marker and just the other character in Cast', () => {
        const { pov, cast } = scenePeople({ Character: ['Elizabeth Bennet', 'Mr. Darcy'] }, 'third',
            ['[[Elizabeth Bennet]]', '[[Mr. Darcy]]'], false);
        expect(pov).toMatchObject([{ display: 'Elizabeth Bennet', marker: '3', target: 'Elizabeth Bennet' }]);
        expect(cast).toMatchObject([{ display: 'Mr. Darcy', target: 'Mr. Darcy' }]);
    });

    it('omits Cast for a solo POV, repeated name or all POVs', () => {
        expect(scenePeople({ Character: ['Alex'] }, 'first', undefined, false).cast).toEqual([]);
        expect(scenePeople({ Character: ['Alex', 'Alex'] }, 'third', undefined, false).cast).toEqual([]);
        const both = scenePeople({ Character: ['Alex', 'Kim'], pov: 'all' }, 'third', undefined, false);
        expect(both.pov.map(p => p.name)).toEqual(['Alex', 'Kim']);
        expect(both.cast).toEqual([]);
    });

    it('retains the cast under a synthetic narrator and preserves aliases and commas', () => {
        const { pov, cast } = scenePeople({ Character: ['Bennet, Jane'] }, 'omni', '[[People/Jane|Bennet, Jane]]', false);
        expect(pov).toMatchObject([{ display: 'Omni', marker: '3' }]);
        expect(cast).toMatchObject([{ display: 'Bennet, Jane', target: 'People/Jane' }]);
    });

    it('applies the configured icon once even when a link alias differs from the note name', () => {
        const scene = { Character: ['Lizzy', 'Mr. Darcy'], rawFrontmatter: { Character: ['[[Elizabeth Bennet|Lizzy]]', '[[Mr. Darcy]]'] } } as TimelineItem;
        const settings = { hoverMetadataFields: [{ key: 'Character', label: 'Cast', icon: 'users', enabled: true }] } as RadialTimelineSettings;
        const fields = sceneFields(scene, settings);
        expect(fields).toMatchObject([{ id: 'character', icon: 'users', text: 'Lizzy, Mr. Darcy', searchable: true }]);
    });

    it('shortens distinct cast names only and restores full labels for a search hit', () => {
        const Character = ['Elizabeth Bennet', 'Jane Bennet', 'Charles Bingley', 'Mr. Darcy', 'Elizabeth Lucas', 'Lady Catherine'];
        const scene = { Character };
        const { cast } = scenePeople(scene, 'third', undefined, false);
        expect(cast.map(p => p.display)).toEqual(['Jane', 'Charles', 'Mr. Darcy', 'Elizabeth Lucas', 'Lady Catherine']);
        expect(cast[0].name).toBe('Jane Bennet');
        expect(scenePeople(scene, 'third', undefined, true).cast.map(p => p.display)).toEqual(Character.slice(1));
    });
});
