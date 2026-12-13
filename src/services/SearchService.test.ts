import { describe, expect, it } from 'vitest';
import type { TimelineItem } from '../types';
import type { RadialTimelineSettings } from '../types/settings';
import { buildTimelineSearchTextFields, timelineSceneMatchesSearch } from './SearchService';

const field = (key: string, enabled = true) => ({ key, label: key, icon: '', enabled });

const settingsWith = (overrides: Partial<RadialTimelineSettings>): RadialTimelineSettings =>
    ({ ...overrides } as RadialTimelineSettings);

/** No custom hover fields configured — only the curated set is searchable. */
const bareSettings = settingsWith({});

const sceneWith = (overrides: Partial<TimelineItem>): TimelineItem =>
    ({ path: 'scene.md', title: 'Arrival', rawFrontmatter: {}, ...overrides } as TimelineItem);

describe('buildTimelineSearchTextFields', () => {
    it('covers the curated fields the timeline renders', () => {
        const scene = sceneWith({
            title: 'Arrival',
            synopsis: 'She reaches the coast.',
            subplot: 'Homecoming',
            Character: ['Ada']
        });
        expect(buildTimelineSearchTextFields(scene, { settings: bareSettings })).toEqual(
            expect.arrayContaining(['Arrival', 'She reaches the coast.', 'Homecoming', 'Ada'])
        );
    });

    it('includes custom hover fields the author enabled', () => {
        // The searchable set must equal the visible set: enabling a field in
        // hover metadata makes it searchable in the same action.
        const settings = settingsWith({ hoverMetadataFields: [field('Place')] });
        const scene = sceneWith({ rawFrontmatter: { Place: '[[Place/Diego]]' } });
        expect(buildTimelineSearchTextFields(scene, { settings })).toContain('Diego');
    });

    it('omits custom fields the author disabled', () => {
        const settings = settingsWith({ hoverMetadataFields: [field('Place', false)] });
        const scene = sceneWith({ rawFrontmatter: { Place: 'Diego' } });
        expect(buildTimelineSearchTextFields(scene, { settings })).not.toContain('Diego');
    });
});

describe('beat In This Book line', () => {
    const beat = sceneWith({
        path: 'Story/75 Break into Three.md',
        title: '75 Break into Three',
        itemType: 'Beat',
        'Beat Model': 'Save The Cat',
        Purpose: 'The protagonist has an epiphany or receives crucial information.',
        'In This Book': 'Shail starts the intercontinental tourney; Trisan is coming apart over exam prep.'
    });

    it('finds the beat by the author\'s own words', () => {
        expect(timelineSceneMatchesSearch(beat, 'tourney', { settings: bareSettings })).toBe(true);
    });

    it('does not match the generic Purpose boilerplate', () => {
        expect(timelineSceneMatchesSearch(beat, 'protagonist', { settings: bareSettings })).toBe(false);
    });
});

describe('AI Pulse analysis is not searchable', () => {
    // It is commentary *about* a scene — a grade and editorial notes — not
    // something the scene contains, and not reliably about that scene in
    // particular. Matching it would light a scene up because a critique of it
    // mentioned a meal.
    const scene = sceneWith({
        synopsis: 'She reaches the coast.',
        currentSceneAnalysis: 'B / Compelling lore expansion, but tighten the family dialogue'
    } as Partial<TimelineItem>);

    it('is absent from the searchable fields', () => {
        const fields = buildTimelineSearchTextFields(scene, { settings: bareSettings });
        expect(fields.join(' ')).not.toContain('Compelling lore expansion');
    });

    it('does not produce a match', () => {
        expect(timelineSceneMatchesSearch(scene, 'lore expansion', { settings: bareSettings })).toBe(false);
        // The scene's own text still matches, so this is a narrowing of the
        // corpus rather than a broken search.
        expect(timelineSceneMatchesSearch(scene, 'coast', { settings: bareSettings })).toBe(true);
    });
});

describe('timelineSceneMatchesSearch', () => {
    it('matches a custom hover field once it is enabled, and not before', () => {
        const scene = sceneWith({ rawFrontmatter: { Place: 'Diego' } });

        const disabled = settingsWith({ hoverMetadataFields: [field('Place', false)] });
        expect(timelineSceneMatchesSearch(scene, 'Diego', { settings: disabled })).toBe(false);

        const enabled = settingsWith({ hoverMetadataFields: [field('Place')] });
        expect(timelineSceneMatchesSearch(scene, 'Diego', { settings: enabled })).toBe(true);
    });

    it('matches the displayed string, not the raw wikilink path', () => {
        // Matching the raw value would let `Place/` light up a scene with
        // nothing highlighted on hover to explain why.
        const settings = settingsWith({ hoverMetadataFields: [field('Place')] });
        const scene = sceneWith({ rawFrontmatter: { Place: '[[Place/Diego]]' } });

        expect(timelineSceneMatchesSearch(scene, 'Diego', { settings })).toBe(true);
        expect(timelineSceneMatchesSearch(scene, 'Place/', { settings })).toBe(false);
    });

    it('is case-insensitive and matches substrings', () => {
        const scene = sceneWith({ synopsis: 'She reaches the coast.' });
        expect(timelineSceneMatchesSearch(scene, 'REACHES', { settings: bareSettings })).toBe(true);
        expect(timelineSceneMatchesSearch(scene, 'coast', { settings: bareSettings })).toBe(true);
    });

    it('matches the visible date string', () => {
        const scene = sceneWith({ when: new Date(1812, 7, 1, 8, 0) });
        expect(timelineSceneMatchesSearch(scene, 'Aug 1, 1812', { settings: bareSettings })).toBe(true);
    });

    it('survives a malformed When rather than aborting the run', () => {
        // formatDateForDisplay is strict by design; search sees whatever the
        // vault holds, so one bad date must not throw out the whole search.
        const scene = sceneWith({ synopsis: 'coast', when: new Date('nonsense') });
        expect(() => timelineSceneMatchesSearch(scene, 'coast', { settings: bareSettings })).not.toThrow();
        expect(timelineSceneMatchesSearch(scene, 'coast', { settings: bareSettings })).toBe(true);
    });

    it('does not match an unrelated phrase', () => {
        expect(timelineSceneMatchesSearch(sceneWith({ synopsis: 'coast' }), 'mountain', { settings: bareSettings })).toBe(false);
    });
});

describe('literal numeric dates do not interpret regular expressions', () => {
    it.each(['[', '(', '\\', '.*', '(a+)+', '?', '.', '|'])('treats %s literally', phrase => {
        const scene = sceneWith({ title: 'A', when: new Date(2020, 1, 2) });
        expect(timelineSceneMatchesSearch(scene, phrase, { settings: bareSettings })).toBe(false);
    });
    it('preserves numeric date matching', () => {
        expect(timelineSceneMatchesSearch(sceneWith({ when: new Date(2020, 1, 2) }), '2/2/2020', { settings: bareSettings })).toBe(true);
    });
});

describe('search uses the clocks a writer sees', () => {
    const scene = sceneWith({
        when: new Date(2085, 3, 1, 3),
        clock: { local: new Date(2085, 2, 31, 21), moment: Date.UTC(2085, 3, 1, 2),
            zone: { kind: 'earth', id: 'America/Chicago' }, away: true, source: 'place',
            placeName: 'Minneapolis', home: { kind: 'earth', id: 'Europe/London' } }
    });
    const options = { settings: bareSettings, includeDates: true };
    it('finds both dates across midnight in literal and concept inputs', () => {
        for (const term of ['Minneapolis', 'London', 'Mar 31, 2085', 'Apr 1, 2085']) {
            expect(timelineSceneMatchesSearch(scene, term, options)).toBe(true);
            expect(buildTimelineSearchTextFields(scene, options).join(' ')).toContain(term);
        }
    });
    it('never searches an internal date when the book has no home or the author wrote no time', () => {
        for (const local of [
            { ...scene, clock: { ...scene.clock!, home: { kind: 'floating' as const } } },
            { ...scene, whenHasClock: false }
        ]) {
            expect(timelineSceneMatchesSearch(local, 'Mar 31', options)).toBe(true);
            expect(timelineSceneMatchesSearch(local, 'Apr 1', options)).toBe(false);
            expect(buildTimelineSearchTextFields(local, options).join(' ')).not.toContain('Apr 1');
        }
    });
});

it('keeps full enabled values, including the tail of long properties and falsy values', () => {
    const settings = settingsWith({ hoverMetadataFields: ['Goal', 'Cost', 'Paid'].map(key => field(key)) });
    const scene = sceneWith({ rawFrontmatter: { Goal: 'long '.repeat(180) + 'destination', Cost: 0, Paid: false } });
    expect(timelineSceneMatchesSearch(scene, 'destination', { settings })).toBe(true);
    expect(buildTimelineSearchTextFields(scene, { settings })).toEqual(expect.arrayContaining(['0', 'false']));
});
