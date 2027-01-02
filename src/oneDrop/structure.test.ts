import { describe, it, expect } from 'vitest';
import type RadialTimelinePlugin from '../main';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { OnboardingService } from '../onboarding/OnboardingService';
import type { ManuscriptModel } from '../onboarding/adapters/manuscriptModel';
import { createMarsPlanetaryProfile } from '../utils/planetaryMars';
import { draftBook, editScene, EditHistory, moveScene, setColumnTarget, setIncluded, startingEdits, type ImportEdits } from './importDraft';
import { draftMatches, draftTimings } from './draftTiming';
import { joinDraft, paragraphs, splitDraft } from './structure';
import { planImport } from './importBook';
import { verifiedOpening } from './breakSuggestion';

const passage = 'The letter arrived.\r\n\r\nThe letter arrived.\r\n \r\nThe following morning, they left for Bath.\n\nThey waited.';
const plugin = { settings: { ...DEFAULT_SETTINGS } } as unknown as RadialTimelinePlugin; // SAFE: synthetic import, no vault
const service = new OnboardingService(plugin);
const fixture = (text = passage) => {
    const model: ManuscriptModel = { sourceKind: 'scrivener', customFields: ['Track', 'Colour'],
        chapters: [{ title: null, scenes: [text, 'Another scene.', 'The end.'].map((rawText, i) => ({
            title: 'S' + i, rawText, sourceRef: 'file' + i, knownSynopsis: i ? null : 'The news.',
            knownMetadata: { Track: 'Correspondence', Colour: 'Gold', Act: '1', ...(i === 0 && { When: '1811-01-01', Duration: '2 h' }) }
        })) }] };
    const initial = startingEdits(model, { title: 'Novel', startingActs: 3, mapping: { Track: { target: 'rt-key', key: 'Subplot' } } });
    const build = (edits: ImportEdits) => draftBook(model, edits, (input, options) => service.buildStructureOnlyProposals(input, options));
    return { model, initial, build };
};

describe('Structure in Manuscript Review', () => {
    it('splits at the selected occurrence, keeps the exact whitespace and writes separate scene IDs', () => {
        const { model, initial, build } = fixture();
        const ps = paragraphs(passage);
        expect(ps.map(p => p.suggest)).toEqual([false, false, true, false]);
        const changed = splitDraft(model, initial, build(initial), 0, ps[1].at)!;
        const book = build(changed);
        expect(book.scenes.map(s => s.id)).toEqual([0, 3, 1, 2]);
        expect(book.proposals[0].body).toBe('The letter arrived.\r\n\r\n');
        expect(book.proposals[0].body + book.proposals[1].body).toBe(passage);
        expect(book.proposals[0].frontmatter).toMatchObject({ Duration: '2 h', When: '1811-01-01' });
        expect(book.proposals[1].frontmatter?.When).toBeUndefined();
        expect(book.proposals[1].frontmatter?.Duration).toBeUndefined();
        expect(book.scenes[1].synopsis).toBe('');
        expect(draftMatches(model, changed, book)).toBe(true);
        const plan = planImport({ ...book, folder: 'Novel RT', title: 'Novel' }, plugin.settings, 'test');
        expect(new Set(plan.notes.map(note => note.sceneId)).size).toBe(4);
        for (const [i, note] of plan.notes.entries()) expect(note.content).toContain(book.proposals[i].body);
    });

    it('keeps manual exceptions on the intended pieces through split, reorder, remap, undo and redo', () => {
        const { model, initial, build } = fixture();
        const original = editScene(initial, 0, { chapter: 'News', subplots: ['The mystery'],
            When: { key: 'When', value: '1811-01-02' }, synopsis: 'A letter.', places: [{ name: 'Bath', target: 'Bath', proof: 'pending', mode: 'alias', place: true }] });
        const history = new EditHistory(original);
        const split = splitDraft(model, original, build(original), 0, paragraphs(passage)[2].at)!;
        history.commit(split);
        const note = editScene(split, 3, { title: 'A new day', Duration: { key: 'Duration', value: '1 h' } });
        history.commit(note);
        const book = build(note);
        expect(book.scenes[1].subplots).toEqual(['The mystery']);
        expect(book.scenes[1].chapter).toBe('');
        const moved = moveScene(note, book, book.scenes[1], 1)!;
        history.commit(moved);
        history.commit(setColumnTarget(moved, 'Colour', { target: 'custom' }));
        const next = build(history.current);
        expect(next.scenes.map(s => s.id)).toEqual([0, 1, 3, 2]);
        expect(next.proposals[2].frontmatter).toMatchObject({ Duration: '1 h', Colour: 'Gold' });
        expect(next.proposals[0].frontmatter).toMatchObject({ When: '1811-01-02', Chapter: 'News', Synopsis: 'A letter.' });
        expect(history.current.scenes[0].places).toEqual(original.scenes[0].places);
        expect(draftMatches(model, history.current, next)).toBe(true);
        for (let i = 0; i < 4; i++) history.undo();
        expect(history.current).toBe(original);
        for (let i = 0; i < 4; i++) history.redo();
        expect(build(history.current)).toEqual(next);
    });

    it('joins a split exactly and refuses a join that loses a separate assignment', () => {
        const { model, initial, build } = fixture();
        const split = splitDraft(model, initial, build(initial), 0, paragraphs(passage)[2].at)!;
        const joined = joinDraft(model, split, build(split), 0, [])!;
        expect(build(joined).proposals[0].body).toBe(passage);
        expect(draftMatches(model, joined, build(joined))).toBe(true);
        for (const edit of [{ title: 'New title' }, { subplots: ['Elsewhere'] }, { synopsis: 'New' }, { chapter: 'Next' },
            { When: { key: 'When', value: '1811-01-05' } }]) {
            const changed = editScene(split, 3, edit);
            expect(joinDraft(model, changed, build(changed), 0, [])).toBeNull();
        }
        expect(joinDraft(model, initial, build(initial), 0, [])).toBeNull();
        expect(joinDraft(model, initial, build(initial), 1, [{ scenes: [2] }])).toBeNull();
        const merged = joinDraft(model, initial, build(initial), 1, [])!;
        expect(build(merged).proposals[1].body).toBe('Another scene.\n\nThe end.');
        const again = splitDraft(model, merged, build(merged), 1, 'Another scene.\n\n'.length)!;
        expect(build(again).proposals.map(p => p.body)).toEqual([passage, 'Another scene.', 'The end.']);
    });

    it('accounts for exclusions and rejects gaps, overlap, duplicates and altered text even when lengths match', () => {
        const { model, initial, build } = fixture();
        const split = splitDraft(model, initial, build(initial), 0, paragraphs(passage)[2].at)!;
        const omitted = setIncluded(split, build(split), [0], false)!;
        expect(omitted.leftOut).toEqual([0, 3]);
        const partial = { ...omitted, leftOut: [0] };
        expect(draftMatches(model, partial, build(partial))).toBe(false);
        expect(draftMatches(model, omitted, build(omitted))).toBe(true);
        const restored = setIncluded(omitted, build(omitted), [0], true)!;
        expect(draftMatches(model, restored, build(restored))).toBe(true);
        for (const delta of [-1, 1]) {
            const wrong = structuredClone(split);
            wrong.structure!.parts[0][0].to += delta;
            expect(draftMatches(model, wrong, build(wrong))).toBe(false);
        }
        const book = build(split);
        book.proposals[0].body = book.proposals[0].body.replace('letter', 'litter');
        expect(draftMatches(model, split, book)).toBe(false);
        expect(draftMatches(model, { ...split, order: [0, 0, 1, 2] }, build(split))).toBe(false);
        expect(splitDraft(model, initial, build(initial), 0, 0)).toBeNull();
        expect(splitDraft(model, initial, build(initial), 0, 7)).toBeNull();
    });

    it('only previews unique, exact suggested openings from the approved text', () => {
        const match = (opening: string, sent = passage) => verifiedOpening(passage, sent, JSON.stringify({ opening }));
        expect(match('The following morning')).toBe(paragraphs(passage)[2].at);
        expect(match('The letter arrived.')).toBeNull();
        expect(match('They waited.', 'unrelated')).toBeNull();
        expect(match('made up')).toBeNull();
        expect(match('for Bath.')).toBeNull();
        expect(() => verifiedOpening(passage, passage, '{"offset":12}')).toThrow();
    });

    it('reads a linked world without turning the second half into another dated scene', () => {
        const { model, initial, build } = fixture();
        const attrs = model.chapters[0].scenes[0].knownMetadata;
        attrs.When = 'Sol Year 30, Aries 26, 16:00';
        attrs['Time zone'] = 'Mars / Jezero Base';
        const mars = { ...createMarsPlanetaryProfile(), linkedToEarth: true, zones: [{ name: 'Jezero Base', offsetMinutes: 0 }] };
        const reader = { settings: { ...DEFAULT_SETTINGS, planetaryProfiles: [mars] } } as unknown as RadialTimelinePlugin; // SAFE: isolated settings
        const changed = splitDraft(model, initial, build(initial), 0, paragraphs(passage)[1].at)!;
        const times = draftTimings(reader, build(changed), 'Novel RT');
        expect(times[0].clock?.worldWhen).toBeDefined();
        expect(times[1].readsOn?.world?.zone).toBe('Jezero Base');
        expect(times[1].when).toBeUndefined();
    });
});
