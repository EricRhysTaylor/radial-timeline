/* The review's edits: each one changes the book as the author asked, and Undo takes it back. */
import { describe, expect, it } from 'vitest';
import { ingestScrivenerFolder, proposeScrivenerAutomap } from '../onboarding/adapters/scrivenerAdapter';
import type { ManuscriptModel } from '../onboarding/adapters/manuscriptModel';
import { OnboardingService } from '../onboarding/OnboardingService';
import type { DoubtfulText } from '../onboarding/adapters/oneFileReader';
import type RadialTimelinePlugin from '../main';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { resolveChapters } from '../utils/timelineChapters';
import {
    addSubplot, draftBook, editScene, EditHistory, moveScene, restoreActs, setColumnTarget, setIncluded, setSubplotColumn, spreadOver, startChapter, startingEdits, startingMapping, startNextActAt, subplotColumn, toggleSubplot,
    type ImportEdits, type Propose,
} from './importDraft';

const service = new OnboardingService({ settings: { ...DEFAULT_SETTINGS } } as unknown as RadialTimelinePlugin); // SAFE: structure-only proposals read the settings alone
const propose: Propose = (model, options) => service.buildStructureOnlyProposals(model, options);
const book = (model: ManuscriptModel, edits: ImportEdits) => draftBook(model, edits, propose);

const TITLES = ['Bingley Arrives', 'First Ball', 'Refusal', 'Pemberley', 'The Letter', 'Happy Marriages'];

async function read(outline = true, acts?: number[], settings?: string[]): Promise<{ model: ManuscriptModel; edits: ImportEdits }> {
    const result = await ingestScrivenerFolder({
        listSceneFiles: () => Promise.resolve(TITLES.map((title, i) => ({ path: `Draft/${acts ? `ACT ${acts[i]}/` : ''}${i + 1} ${title}.txt`, fileName: `${i + 1} ${title}.txt`, content: 'one two three' }))),
        readSidecar: () => Promise.resolve(outline ? {
            name: 'Outline.csv',
            text: ['Title,Synopsis,Keywords,Setting', ...TITLES.map((title, i) => `${title},About ${title},${i % 2 ? 'Courtship' : 'Main Plot'},${settings ? settings[i] : i < 3 ? 'Hertfordshire' : 'Derbyshire'}`)].join('\n'),
        } : null),
    }, 'Draft');
    if (result.kind !== 'ok') throw new Error(result.kind);
    return { model: result.model, edits: startingEdits(result.model, { title: 'Pride and Prejudice', mapping: proposeScrivenerAutomap(result.model.customFields), startingActs: 3 }) };
}

describe('text left out of the book', () => {
    const doubt = (kind: DoubtfulText['kind'], scenes: number[], startsOut = false): DoubtfulText => ({ kind, startsOut, scenes, heading: '', text: '', words: 3 });

    it('starts out only when nothing in it reads as prose', async () => {
        const { model } = await read(false);
        // No colors until the author picks some, so the book follows the open one until the import.
        expect(startingEdits(model, { title: 'Book', mapping: {}, startingActs: 3 }).ringColors).toBeUndefined();
        const edits = startingEdits(model, { title: 'Book', mapping: {}, startingActs: 3 }, [doubt('properties', [0], true), doubt('before', [1]), doubt('contents', [2, 3], true), doubt('repeat', [4])]);
        const draft = book(model, edits);
        expect(draft.scenes.map(scene => [scene.number, scene.id])).toEqual([[1, 1], [2, 4], [3, 5]]);
        expect(draft.words).toBe(9);
        expect(draft.scenes.map(scene => scene.act)).toEqual([1, 2, 3]);
        expect(draft.proposals).toHaveLength(3);
    });

    it('comes back where it was, in the act of its neighbor, after scenes moved and acts were set', async () => {
        const { model, edits } = await read(false);
        const change = (from: ImportEdits, to: (draft: ReturnType<typeof book>) => ImportEdits | null): ImportEdits => {
            const next = to(book(model, from));
            if (!next) throw new Error('refused');
            return next;
        };
        const out = change(edits, draft => setIncluded(edits, draft, [2], false));
        const moved = change(out, draft => moveScene(out, draft, draft.scenes[0], 1));
        const spread = change(moved, draft => spreadOver(moved, draft, 5, 'scenes'));
        expect(book(model, spread).scenes.map(scene => scene.id)).toEqual([1, 0, 3, 4, 5]);
        const back = change(spread, draft => setIncluded(spread, draft, [2], true));
        const draft = book(model, back);
        expect(draft.scenes.map(scene => scene.id)).toEqual([1, 0, 2, 3, 4, 5]);
        expect(draft.scenes.map(scene => scene.act)).toEqual([1, 2, 2, 3, 4, 5]);
    });

    it('never empties the book', async () => {
        const { model, edits } = await read(false);
        expect(setIncluded(edits, book(model, edits), [0, 1, 2, 3, 4, 5], false)).toBeNull();
    });
});

describe('the import draft', () => {
    it('starts as the files have it, in thirds when they name no acts', async () => {
        const { model, edits } = await read(false);
        const draft = book(model, edits);
        expect(draft.scenes.map(scene => [scene.number, scene.title, scene.act])).toEqual(TITLES.map((title, i) => [i + 1, title, Math.floor(i / 2) + 1]));
        expect(draft.subplots).toEqual([{ name: 'Main Plot', scenes: 6 }]);
        expect(draft.words).toBe(18);
    });

    it('carries a title, synopsis, subplot and chapter into the scene note', async () => {
        const { model, edits } = await read(false);
        let next = editScene(edits, 1, { title: 'The Assembly', synopsis: 'They dance.', chapter: 'Two' });
        next = toggleSubplot(next, book(model, next).scenes[1], 'Courtship');
        const { proposals, scenes } = book(model, next);
        expect(proposals[1].title).toBe('The Assembly');
        expect(proposals[1].frontmatter).toMatchObject({ Synopsis: 'They dance.', Chapter: 'Two', Subplot: ['Main Plot', 'Courtship'], Act: 1 });
        expect(proposals[0].title).toBe('Bingley Arrives');
        expect(scenes[1].subplots).toEqual(['Main Plot', 'Courtship']);
    });

    it('puts a scene taken off its last subplot on the main plot', async () => {
        const { model, edits } = await read(false);
        const on = editScene(edits, 0, { subplots: ['Courtship'] });
        expect(toggleSubplot(on, book(model, on).scenes[0], 'Courtship').scenes[0].subplots).toEqual(['Main Plot']);
    });

    it('moves a scene past its neighbor, and across an act without changing places', async () => {
        const { model, edits } = await read(false);
        const swapped = moveScene(edits, book(model, edits), book(model, edits).scenes[0], 1);
        if (!swapped) throw new Error('did not move');
        expect(book(model, swapped).scenes.slice(0, 2).map(scene => [scene.title, scene.act])).toEqual([['First Ball', 1], ['Bingley Arrives', 1]]);
        const across = moveScene(swapped, book(model, swapped), book(model, swapped).scenes[1], 1);
        if (!across) throw new Error('did not cross');
        expect(book(model, across).scenes.slice(0, 3).map(scene => [scene.title, scene.act])).toEqual([['First Ball', 1], ['Bingley Arrives', 2], ['Refusal', 2]]);
    });

    it('keeps the first scene of the first act and the last of the last where they are', async () => {
        const { model, edits } = await read(false);
        const { scenes } = book(model, edits);
        expect(moveScene(edits, book(model, edits), scenes[0], -1)).toBeNull();
        expect(moveScene(edits, book(model, edits), scenes[5], 1)).toBeNull();
    });

    it('starts the next act at a scene, and never leaves acts out of order', async () => {
        const { model, edits } = await read(false);
        const next = startNextActAt(edits, book(model, edits), book(model, edits).scenes[1]);
        expect(book(model, next).scenes.map(scene => scene.act)).toEqual([1, 2, 2, 2, 3, 3]);
    });

    const actsOf = (model: ManuscriptModel, edits: ImportEdits) => book(model, edits).scenes.map(scene => scene.act);

    it('divides the book again for a new number of acts, and one Undo step brings the old acts back', async () => {
        const { model, edits } = await read(false);
        const byHand = startNextActAt(edits, book(model, edits), book(model, edits).scenes[3]);
        expect(book(model, byHand).spread).toBeNull();
        const history = new EditHistory(byHand);
        history.commit(spreadOver(byHand, book(model, byHand), 6, 'length'));
        expect(actsOf(model, history.current)).toEqual([1, 2, 3, 4, 5, 6]);
        expect(book(model, history.current)).toMatchObject({ actCount: 6, spread: 'length' });
        history.undo();
        expect(actsOf(model, history.current)).toEqual([1, 1, 2, 3, 3, 3]);
    });

    it('leaves the acts where they are when a chapter starts later', async () => {
        const { model, edits } = await read(false);
        const five = spreadOver(edits, book(model, edits), 5, 'scenes');
        const before = actsOf(model, five);
        expect(actsOf(model, [1, 2, 3, 5].reduce((next, id) => editScene(next, id, { chapter: `Chapter ${id}` }), five))).toEqual(before);
    });

    describe('a chapter the author starts', () => {
        const chaptersOf = (model: ManuscriptModel, edits: ImportEdits) => book(model, edits).proposals.map(proposal => proposal.frontmatter?.Chapter ?? '');

        it('is numbered in book order, whichever is started first', async () => {
            const { model, edits } = await read(false);
            const started = startChapter(startChapter(edits, 2), 0);
            expect(chaptersOf(model, started)).toEqual(['Chapter 1', '', 'Chapter 2', '', '', '']);
            const { chapters } = resolveChapters(book(model, started).proposals.map(({ title, frontmatter }) => ({ path: title, rawFrontmatter: frontmatter })), { source: { kind: 'property' }, bookFolder: '' });
            expect(chapters.map(chapter => chapter.scenePaths.length)).toEqual([2, 4]);
        });

        it('is numbered again when one is taken away or a scene moves', async () => {
            const { model, edits } = await read(false);
            const three = [0, 2, 4].reduce(startChapter, edits);
            expect(chaptersOf(model, editScene(three, 0, { chapter: '' }))).toEqual(['', '', 'Chapter 1', '', 'Chapter 2', '']);
            const named = editScene(three, 0, { chapter: 'Arrivals' });
            const moved = moveScene(named, book(model, named), book(model, named).scenes[2], 1);
            if (!moved) throw new Error('did not move');
            expect(chaptersOf(model, moved)).toEqual(['Arrivals', '', '', 'Chapter 2', 'Chapter 3', '']);
        });

        it('leaves a title the author typed or the file gave, and never takes the same one', async () => {
            const { model, edits } = await read(false);
            const typed = editScene(editScene(edits, 0, { chapter: 'chapter 1' }), 4, { chapter: 'Chapter 2' });
            const started = [2, 3, 5].reduce(startChapter, typed);
            const titles = chaptersOf(model, started);
            expect([titles[0], titles[4]]).toEqual(['chapter 1', 'Chapter 2']);
            expect(new Set(titles.filter(Boolean).map(title => String(title).toLowerCase())).size).toBe(5);
        });
    });

    it('keeps the acts it started with when the timeline goes to a book with fewer', async () => {
        const settings = { ...DEFAULT_SETTINGS, actCount: 5 };
        const five = new OnboardingService({ settings } as unknown as RadialTimelinePlugin); // SAFE: as above
        const draft = (from: ImportEdits) => draftBook(model, from, (source, options) => five.buildStructureOnlyProposals(source, options));
        const { model, edits: start } = await read(false);
        const edits = { ...start, startingActs: 5 };
        const moved = startNextActAt(edits, draft(edits), draft(edits).scenes[4]);
        const before = draft(moved);
        expect(Math.max(...before.scenes.map(scene => scene.act))).toBe(5);
        settings.actCount = 3;
        expect(draft({ ...moved, title: 'Another title' })).toEqual(before);
    });

    it('keeps the acts the file names, all five of them, until the author picks a number', async () => {
        const { model, edits } = await read(false, [1, 1, 2, 3, 4, 5]);
        const start = book(model, edits);
        expect(actsOf(model, edits)).toEqual([1, 1, 2, 3, 4, 5]);
        expect(start).toMatchObject({ actCount: 5, fileActCount: 5, namesActs: true, canRestoreActs: false });
        const three = spreadOver(edits, start, 3, 'length');
        expect(actsOf(model, three)).toEqual([1, 1, 2, 2, 3, 3]);
        expect(book(model, three).canRestoreActs).toBe(true);
        const back = book(model, restoreActs(three));
        expect(back.scenes.map(scene => scene.act)).toEqual([1, 1, 2, 3, 4, 5]);
        expect(back).toMatchObject({ actCount: 5, canRestoreActs: false });
    });

    it('brings a scene moved into another act back to the act its file names', async () => {
        const { model, edits } = await read(false, [1, 1, 2, 2, 3, 3]);
        let moved = edits;
        for (let step = 0; step < 2; step++) {
            const now = book(model, moved);
            moved = moveScene(moved, now, now.scenes[1 + step], 1) ?? moved;
            if (step === 0) moved = moveScene(moved, book(model, moved), book(model, moved).scenes[1], 1) ?? moved;
        }
        expect(book(model, moved).scenes.find(scene => scene.id === 1)).toMatchObject({ act: 2, number: 4 });
        const back = book(model, restoreActs(moved));
        expect(back.scenes.map(scene => [scene.id, scene.act])).toEqual([[0, 1], [1, 1], [2, 2], [3, 2], [4, 3], [5, 3]]);
        // The next change starts from the order on screen, not from where the scene had been moved.
        const six = book(model, spreadOver(restoreActs(moved), back, 6, 'length'));
        expect(six.scenes.map(scene => [scene.id, scene.act])).toEqual([[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6]]);
        expect(book(model, startNextActAt(restoreActs(moved), back, back.scenes[3])).scenes.map(scene => [scene.id, scene.act])).toEqual([[0, 1], [1, 1], [2, 2], [3, 3], [4, 3], [5, 3]]);
    });

    it('does not take a date in the Act column for an act', async () => {
        const { model, edits } = await read(true, undefined, ['1', '1', '20261015 - Act 2', '2', '3', '4']);
        const setting = model.customFields.find(field => field.includes('Setting')) ?? '';
        const draft = book(model, setColumnTarget(edits, setting, { target: 'rt-key', key: 'Act' }));
        expect(draft.scenes.map(scene => scene.act)).toEqual([1, 1, 1, 2, 3, 4]);
        expect(draft.fileActCount).toBe(4);
        // A vault set to more acts than that can have them all named.
        const many = new OnboardingService({ settings: { ...DEFAULT_SETTINGS, actCount: 120 } } as unknown as RadialTimelinePlugin); // SAFE: as above
        const high = await read(true, undefined, ['1', '2', '3', '99', '100', '101']);
        expect(draftBook(high.model, setColumnTarget(high.edits, setting, { target: 'rt-key', key: 'Act' }), (from, options) => many.buildStructureOnlyProposals(from, { ...options, startingActs: undefined })).scenes.map(scene => scene.act)).toEqual([1, 2, 3, 99, 100, 101]);
    });

    it('keeps every act of a book that names a hundred, in a vault with three', async () => {
        const acts = Array.from({ length: 100 }, (_, index) => index + 1);
        const model: ManuscriptModel = { sourceKind: 'txt', customFields: ['Part'], chapters: [{ title: null, scenes: acts.map(act => ({
            title: `Day ${act}`, rawText: 'one', knownMetadata: { Part: String(act) }, knownSynopsis: null, sourceRef: `Draft/${act} Day.txt`,
        })) }] };
        const book = draftBook(model, startingEdits(model, { title: 'Days', mapping: { Part: { target: 'rt-key', key: 'Act' } }, startingActs: 3 }), propose);
        expect(book.actCount).toBe(100);
        expect(book.scenes.at(-1)?.act).toBe(100);
    });

    it('keeps every property of a note under its own name, and sends an export’s columns to scene fields', () => {
        const model: ManuscriptModel = { sourceKind: 'md', chapters: [{ title: null, scenes: [{ title: 'One', rawText: 'a', knownSynopsis: null, sourceRef: 'One.md',
            knownMetadata: { Date: 'May 1', 'Story Date': 'May 2', Theme: 'Pride', Target: '900' } }] }], customFields: ['Date', 'Story Date', 'Target', 'Theme'] };
        const [note] = book(model, startingEdits(model, { title: 'Book', mapping: startingMapping(model, false), startingActs: 3 })).proposals;
        expect(note.frontmatter).toMatchObject({ Date: 'May 1', 'Story Date': 'May 2', Theme: 'Pride', Target: '900', Subplot: ['Main Plot'] });
        expect(startingMapping(model, true)).toMatchObject({ Date: { key: 'When' }, Theme: { key: 'Subplot' }, Target: { target: 'ignore' } });
    });

    it('numbers the acts by the new order after a scene has moved', async () => {
        const { model, edits } = await read(false);
        const swapped = moveScene(edits, book(model, edits), book(model, edits).scenes[0], 1);
        if (!swapped) throw new Error('did not move');
        const six = book(model, spreadOver(swapped, book(model, swapped), 6, 'length'));
        expect(six.scenes.map(scene => [scene.id, scene.act])).toEqual([[1, 1], [0, 2], [2, 3], [3, 4], [4, 5], [5, 6]]);
    });

    it('takes acts from a column once the author points it at Act', async () => {
        const { model, edits } = await read();
        const setting = model.customFields.find(field => field.includes('Setting')) ?? '';
        const four = spreadOver(edits, book(model, edits), 4, 'length');
        expect(book(model, setColumnTarget(four, setting, { target: 'rt-key', key: 'Act' })).actCount).toBe(3);
    });

    it('takes subplots from one column, and keeps the one it replaces under its own name', async () => {
        const { model, edits } = await read();
        const [keywords, setting] = ['Keywords', 'Setting'].map(name => model.customFields.find(field => field.includes(name)) ?? '');
        const first = setSubplotColumn(edits, keywords);
        expect(subplotColumn(first.mapping)).toBe(keywords);
        const byHand = toggleSubplot(first, book(model, first).scenes[0], 'Courtship');
        const second = setSubplotColumn(byHand, setting);
        expect(subplotColumn(second.mapping)).toBe(setting);
        expect(second.mapping[keywords]).toEqual({ target: 'custom' });
        expect(book(model, second).subplots).toEqual([{ name: 'Derbyshire', scenes: 3 }, { name: 'Hertfordshire', scenes: 3 }]);
    });

    it('adds a subplot once, without the comma that would split it', async () => {
        const { model, edits } = await read(false);
        const next = addSubplot(edits, book(model, edits), ' Money, marriage ');
        if (!next) throw new Error('not added');
        expect(book(model, next).subplots).toEqual([{ name: 'Main Plot', scenes: 6 }, { name: 'Money marriage', scenes: 0 }]);
        expect(addSubplot(next, book(model, next), 'money marriage')).toBeNull();
        expect(addSubplot(next, book(model, next), '  ')).toBeNull();
        expect(addSubplot(next, book(model, next), 'Backdrop')).toBeNull();
    });
});

describe('Undo and Redo', () => {
    it('takes back typing in one box as one step, and the next box as another', async () => {
        const { edits } = await read(false);
        const history = new EditHistory(edits);
        for (const title of ['P', 'Pr', 'Pri']) history.commit({ ...history.current, title }, 'title');
        history.commit(editScene(history.current, 0, { title: 'A' }), 'title-0');
        history.undo();
        expect(history.current.title).toBe('Pri');
        expect(history.current.scenes).toEqual({});
        history.undo();
        expect(history.current).toBe(edits);
        expect(history.canUndo).toBe(false);
        history.redo();
        expect(history.current.title).toBe('Pri');
    });

    it('starts a new step after the author leaves the box, and drops what was undone once they change something', async () => {
        const { edits } = await read(false);
        const history = new EditHistory(edits);
        history.commit({ ...history.current, title: 'One' }, 'title');
        history.endTyping();
        history.commit({ ...history.current, title: 'Two' }, 'title');
        history.undo();
        expect(history.current.title).toBe('One');
        history.commit({ ...history.current, stage: 'Author' });
        expect(history.canRedo).toBe(false);
    });
});
