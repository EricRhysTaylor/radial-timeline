/*
 * One Drop's advanced folder review, on one file that holds a whole book:
 * every chapter comes in, and the author decides about the rest before any of
 * it can go to AI. The window and the reader are the real ones.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { TFile, TFolder, type App } from 'obsidian';
import { FakeElement } from '../../tests/mocks/fakeDom';
import type RadialTimelinePlugin from '../main';
import type { SceneProposal } from '../onboarding/OnboardingService';
import { flattenScenes, type ManuscriptModel } from '../onboarding/adapters/manuscriptModel';
import type { ScenePlan } from '../onboarding/sceneSplitting';

interface Switch { isOn: boolean; isDisabled: boolean; flip: () => void }
const switches = vi.hoisted((): Switch[] => []);
const menus = vi.hoisted((): Array<(value: string) => void> => []);
vi.mock('../../tests/mocks/obsidian', async original => {
    const dom = await import('../../tests/mocks/fakeDom');
    class Button extends dom.FakeButton { setDestructive() { return this; } }
    class Control {
        selectEl = new dom.FakeElement();
        addOptions() { return this; } setValue() { return this; }
        onChange(run: (value: string) => void) { menus.push(run); return this; }
        then(run: (control: Control) => void) { run(this); return this; }
    }
    class ToggleComponent {
        toggleEl = new dom.FakeElement();
        private made: Switch = { isOn: false, isDisabled: false, flip: () => undefined };
        constructor() { switches.push(this.made); }
        setValue(on: boolean) { this.made.isOn = on; return this; }
        setDisabled(off: boolean) { this.made.isDisabled = off; return this; }
        onChange(run: () => void) { this.made.flip = run; return this; }
    }
    return { ...await original<typeof import('obsidian')>(), DropdownComponent: Control, ButtonComponent: Button, ToggleComponent, setIcon: vi.fn() };
});
vi.mock('../utils/domTooltip', () => ({ setAccessibleLabel: (el: unknown) => el, withAccessibleLabel: (el: unknown) => el, setTooltip: vi.fn() }));
vi.mock('../settings/FolderSuggest', () => ({ ModalFolderSuggest: class {} }));
vi.mock('../modals/BookDesignerModal', () => ({ BookDesignerModal: class {} }));
import { FolderReview } from './FolderReview';

// SAFE: the window's private steps, called in the order its buttons call them.
interface Window {
    app: App;
    contentEl: FakeElement;
    book: { title: string; sourceFolder: string };
    aiAvailable: boolean;
    manuscriptChars: number;
    proposals: SceneProposal[];
    recovered: Set<string>;
    survey: object | null;
    publishStage: string;
    splitPlans: Map<string, ScenePlan>;
    service: {
        proposeSplits: (plans: ScenePlan[]) => Promise<Map<string, 'split'>>;
        survey: (model: ManuscriptModel) => Promise<object>;
        extractScenes: (model: ManuscriptModel, survey: object | null, options: { reuse: Map<string, SceneProposal> }) => Promise<SceneProposal[]>;
    };
    plugin: { aiActivity: object };
    showPreflight(): Promise<void>;
    showSplitCheckpoint(): void;
    runExtraction(): Promise<void>;
    keepSource(): void;
    runSplitProposal(): Promise<void>;
    showReviewCheckpoint(): void;
    model: ManuscriptModel;
    onOpen(): void;
    onClose(): void;
    renderBusy(): void;
    renderStageHeader(): void;
    renderStatusRow(): void;
    refreshSpendLabel(): void;
    engineStillCurrent(): boolean;
}

/** The window, opened on a folder with this one file, at **Confirm scenes**. */
async function confirmScenes(name: string, content: string | Uint8Array<ArrayBuffer>): Promise<Window> {
    const folder = Object.assign(Object.create(TFolder.prototype) as TFolder, { path: 'Draft', name: 'Draft' });
    const file = Object.assign(Object.create(TFile.prototype) as TFile, { path: `Draft/${name}`, name, extension: name.slice(name.lastIndexOf('.') + 1), parent: folder });
    folder.children = [file];
    const app = {
        vault: {
            getAbstractFileByPath: (path: string) => path === 'Draft' ? folder : path === file.path ? file : null, getRoot: () => folder, getFiles: () => [file],
            read: () => Promise.resolve(content), readBinary: () => Promise.resolve(content),
        },
        metadataCache: { getFileCache: () => null },
    } as unknown as App; // SAFE: reading one file uses only these vault methods
    const modal = new FolderReview(app, { app, settings: {} } as RadialTimelinePlugin, { folder: 'another book', contentEl: new FakeElement() as unknown as HTMLElement, back: vi.fn(), onBookShown: vi.fn() }) as unknown as Window; // SAFE: as above
    Object.assign(modal, { contentEl: new FakeElement(), selectSourceFolder: vi.fn() });
    modal.onOpen();
    Object.assign(modal, {
        book: { title: 'Draft', sourceFolder: 'Draft' },
        renderBusy: vi.fn(), renderStageHeader: vi.fn(), renderStatusRow: vi.fn(), refreshSpendLabel: vi.fn(), showReviewCheckpoint: vi.fn(),
    });
    await modal.showPreflight();
    switches.length = 0;
    modal.showSplitCheckpoint();
    return modal;
}

const flip = (index: number): void => { const now = switches.slice(); switches.length = 0; now[index].flip(); };
const all = (el: FakeElement, name: string): FakeElement[] => el.children.flatMap(child => [...child.classList.contains(name) ? [child] : [], ...all(child, name)]);
const listed = (modal: Window): string[] => all(modal.contentEl, 'ert-onb-scene__title').map(el => el.text);
async function imported(modal: Window): Promise<Array<[string, string]>> {
    await modal.runExtraction();
    return modal.proposals.map(({ title, body }) => [title, body]);
}

/** AI is on, and its activity list is a stand-in. */
function ai(modal: Window): void {
    modal.aiAvailable = true;
    modal.plugin.aiActivity = { begin: () => ({ id: 1, end: vi.fn(), markStopping: vi.fn(), setProgress: vi.fn() }) };
    modal.engineStillCurrent = () => true;
}

/** The command again, after the window was closed. */
function reopen(closed: Window): Window {
    switches.length = 0;
    const modal = new FolderReview(closed.app, closed.plugin as unknown as RadialTimelinePlugin, { contentEl: new FakeElement() as unknown as HTMLElement, back: vi.fn(), onBookShown: vi.fn() }) as unknown as Window; // SAFE: as in confirmScenes
    Object.assign(modal, { contentEl: new FakeElement(), renderStageHeader: vi.fn(), refreshSpendLabel: vi.fn(), showReviewCheckpoint: vi.fn(), engineStillCurrent: () => true });
    modal.onOpen();
    return modal;
}

const CONTACT = 'Ann Author, 12 Rose Lane, Portland, OR 97201 | ann@example.com';
const BOOK = `# My Novel\n\n${CONTACT}\n\n# My Novel\n\nIt was dark.\n\n# Jo\n\nFirst Jo.\n\n# Ann\n\nAnn slept.\n\n# Jo\n\nSecond Jo.`;

describe('one big file in Manuscript import', () => {
    beforeEach(() => { switches.length = 0; });

    it('brings in every chapter that shares a heading, from a text file and from Word', async () => {
        const chapters: Array<[string, string]> = [['Jo', 'First Jo.'], ['Ann', 'Ann slept.'], ['Jo', 'Second Jo.']];
        const text = chapters.map(([title, body]) => `# ${title}\n\n${body}`).join('\n\n');
        const word = zipSync({ 'word/document.xml': strToU8(`<w:document><w:body>${chapters.map(([title, body]) =>
            `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${title}</w:t></w:r></w:p><w:p><w:r><w:t>${body}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`) });
        for (const [name, content] of [['Book.md', text], ['Book.txt', text], ['Book.docx', word]] as const) {
            const modal = await confirmScenes(name, content);
            expect(listed(modal)).toEqual(['Jo', 'Ann', 'Jo']);
            expect(await imported(modal)).toEqual(chapters);
        }
    });

    it('keeps an address and a file’s properties out until the author switches them on', async () => {
        const modal = await confirmScenes('Book.md', `---\n# Jo\nprivate: family notes\n---\n\n${BOOK}`);
        // The properties, the address, and the first Jo. Only the last is in the book.
        expect(switches.map(({ isOn }) => isOn)).toEqual([false, false, true]);
        expect(modal.contentEl.content).toContain('2 pieces left out');
        const scenes = await imported(modal);
        expect(scenes.map(([title]) => title)).toEqual(['My Novel', 'Jo', 'Ann', 'Jo']);
        expect(JSON.stringify(scenes)).not.toMatch(/ann@example|family notes/);
    });

    it('takes text out and puts it back in its place, with the breaks the author made', async () => {
        const modal = await confirmScenes('Book.txt', BOOK.replace('First Jo.', 'First Jo.\n\nShe ran.'));
        all(modal.contentEl, 'ert-onb-scene__head')[1].click();
        modal.contentEl.querySelector('.ert-onb-break__btn')?.click();
        const whole = modal.manuscriptChars;
        flip(1);
        expect(listed(modal)).toEqual(['My Novel', 'Ann', 'Jo']);
        expect(modal.manuscriptChars).toBeLessThan(whole);
        flip(1);
        expect([listed(modal), modal.manuscriptChars]).toEqual([['My Novel', 'Jo', 'Ann', 'Jo'], whole]);
        expect((await imported(modal)).map(([, body]) => body)).toEqual(['It was dark.', 'First Jo.', 'She ran.', 'Ann slept.', 'Second Jo.']);
    });

    it('opens again as the author left it, also when the window closed before is still stopping', async () => {
        const modal = await confirmScenes('Book.txt', BOOK);
        ai(modal);
        let stop = (): void => undefined;
        modal.service.survey = () => new Promise(resolve => { stop = () => resolve({ subplots: [] }); });
        const reading = modal.runExtraction();
        modal.onClose();
        const second = reopen(modal);
        flip(1);
        expect(listed(second)).toEqual(['My Novel', 'Ann', 'Jo']);
        stop();
        await reading;
        switches.length = 0;
        const third = reopen(modal);
        expect(switches.map(({ isOn }) => isOn)).toEqual([false, false]);
        expect(listed(third)).toEqual(['My Novel', 'Ann', 'Jo']);
        third.aiAvailable = false;
        expect((await imported(third)).map(([, body]) => body)).toEqual(['It was dark.', 'Ann slept.', 'Second Jo.']);
    });

    /** AI has read one scene of this book and is on the next when the window closes. Returns what lets it stop. */
    async function closedWhileReading(): Promise<{ modal: Window; stop: () => Promise<void> }> {
        const modal = await confirmScenes('Book.txt', BOOK);
        ai(modal);
        const scene = flattenScenes(modal.model).find(({ rawText }) => rawText === 'Ann slept.');
        const read = { sourceRef: scene?.sourceRef ?? '', title: 'Read', frontmatter: {}, body: 'Ann slept.', flags: [], characters: [], places: [] };
        let answer = (): void => undefined;
        modal.survey = { subplots: [] };
        menus.at(-1)?.('Press'); // the Publish stage menu is the last one drawn
        modal.service.extractScenes = () => new Promise(resolve => { answer = () => resolve([read]); });
        const reading = modal.runExtraction();
        modal.onClose();
        return { modal, stop: () => { answer(); return reading; } };
    }

    /** The scenes the next AI run would not read again. */
    async function reused(modal: Window): Promise<string[]> {
        let bodies: string[] = [];
        modal.service.survey = () => Promise.resolve({ subplots: [] });
        modal.service.extractScenes = (_model, _survey, { reuse }) => { bodies = [...reuse.values()].map(({ body }) => body); return Promise.resolve([]); };
        await modal.runExtraction();
        return bodies;
    }

    it('keeps the scenes AI has read when the window is opened and closed again before it has stopped', async () => {
        const { modal, stop } = await closedWhileReading();
        reopen(modal).onClose();
        await stop();
        const last = reopen(modal);
        expect(last).toMatchObject({ survey: { subplots: [] }, publishStage: 'Press' });
        expect(await reused(last)).toEqual(['Ann slept.']);
    });

    it('keeps them too when text was switched in the window opened in between', async () => {
        const { modal, stop } = await closedWhileReading();
        const second = reopen(modal);
        flip(0);
        flip(0);
        await stop();
        second.onClose();
        const last = reopen(modal);
        expect(last.publishStage).toBe('Press');
        expect(listed(last)).toEqual(['My Novel', 'Jo', 'Ann', 'Jo']);
        expect(await reused(last)).toEqual(['Ann slept.']);
    });

    it('does not bring back an import that was replaced by a new one of the same file', async () => {
        const { modal, stop } = await closedWhileReading();
        const again = await confirmScenes('Book.txt', BOOK);
        flip(1);
        await stop();
        again.onClose();
        const last = reopen(modal);
        expect(listed(last)).toEqual(['My Novel', 'Ann', 'Jo']);
        expect(await reused(last)).toEqual([]);
    });

    it('surveys the book again after a switch, so nothing learned from left-out text goes to AI', async () => {
        const modal = await confirmScenes('Book.txt', BOOK);
        ai(modal);
        const surveyed: string[][] = [];
        modal.service.survey = model => { surveyed.push(flattenScenes(model).map(scene => scene.rawText)); return Promise.resolve({ subplots: [] }); };
        modal.service.extractScenes = () => Promise.resolve([]);
        modal.survey = { subplots: [{ name: 'The first Jo' }] };
        flip(1);
        expect(modal.survey).toBeNull();
        await modal.runExtraction();
        expect(surveyed).toEqual([['It was dark.', 'Ann slept.', 'Second Jo.']]);
    });

    it('resumes a partial read and keeps missing scenes without sending another request', async () => {
        const review = await confirmScenes('Book.txt', 'Chapter One\n\nFirst.\n\nChapter Two\n\nSecond.');
        ai(review);
        review.survey = { subplots: [] };
        const read = vi.fn(async (model: ManuscriptModel) => flattenScenes(model).map((scene, i) => ({
            sourceRef: scene.sourceRef, title: 'Read scene', frontmatter: i ? null : { Synopsis: 'A beginning.' },
            body: scene.rawText, flags: [], characters: [], places: [],
        })));
        review.service.extractScenes = read;
        await review.runExtraction();
        expect(review.showReviewCheckpoint).not.toHaveBeenCalled();
        review.onClose();
        const resumed = reopen(review);
        expect(resumed.contentEl.content).toContain('Continue without more AI');
        resumed.keepSource();
        expect(resumed.proposals.map(row => row.body)).toEqual(['First.', 'Second.']);
        expect(resumed.proposals[0].frontmatter?.Synopsis).toBe('A beginning.');
        expect(resumed.proposals[1].frontmatter?.Class).toBe('Scene');
        expect([...resumed.recovered]).toEqual([resumed.proposals[1].sourceRef]);
        resumed.onClose();
        expect([...reopen(resumed).recovered]).toEqual([resumed.proposals[1].sourceRef]);
        expect(resumed.aiAvailable).toBe(false);
        expect(read).toHaveBeenCalledOnce();
    });

    it('assigns the whole book after stopping in act three and keeps the selected stage', async () => {
        const text = Array.from({ length: 12 }, (_, i) => 'Chapter ' + (i + 1) + '\n\nPassage ' + (i + 1) + '.').join('\n\n');
        const review = await confirmScenes('Book.txt', text);
        ai(review);
        review.survey = { subplots: [] };
        review.service.extractScenes = async model => {
            review.onClose();
            return flattenScenes(model).slice(0, 10).map(scene => ({
                sourceRef: scene.sourceRef, body: scene.rawText, title: 'Read',
                frontmatter: { Act: 1, Synopsis: 'Kept', 'Publish Stage': 'Zero' }, flags: ['Act'], characters: [], places: [],
            }));
        };
        await review.runExtraction();
        const resumed = reopen(review);
        resumed.publishStage = 'Press';
        resumed.keepSource();
        expect(resumed.proposals.map(row => row.frontmatter?.Act)).toEqual([1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3]);
        expect(resumed.proposals.every(row => row.frontmatter?.['Publish Stage'] === 'Press')).toBe(true);
        expect(resumed.proposals.filter(row => row.frontmatter?.Synopsis === 'Kept')).toHaveLength(10);
        expect(resumed.proposals.flatMap(row => row.flags)).not.toContain('Act');
    });

    it('retries a failed scene with the completed one available for reuse', async () => {
        const review = await confirmScenes('Book.txt', 'Chapter One\n\nFirst.\n\nChapter Two\n\nSecond.');
        ai(review);
        review.survey = { subplots: [] };
        const requests: string[] = [];
        review.service.extractScenes = async (model, _survey, { reuse }) => flattenScenes(model).map(scene => {
            const prior = reuse.get(scene.sourceRef);
            if (prior) return prior;
            requests.push(scene.rawText);
            return { sourceRef: scene.sourceRef, title: 'Checked', frontmatter: requests.length === 2 ? null : { Class: 'Scene' },
                body: scene.rawText, flags: [], characters: [], places: [] };
        });
        await review.runExtraction();
        expect(review.showReviewCheckpoint).not.toHaveBeenCalled();
        await review.runExtraction();
        expect(requests).toEqual(['First.', 'Second.', 'Second.']);
        expect(review.showReviewCheckpoint).toHaveBeenCalledOnce();
        expect(review.proposals.every(p => p.frontmatter)).toBe(true);
    });

    it('reads a scene again when its break has moved, and keeps the ones that are the same', async () => {
        const modal = await confirmScenes('Book.txt', 'Chapter One\n\nA\n\nB\n\nC\n\nChapter Two\n\nD');
        ai(modal);
        const plan = [...modal.splitPlans.values()][0];
        const reused: string[][] = [];
        modal.service.extractScenes = (model, _survey, { reuse }) => {
            reused.push([...reuse.values()].map(({ body }) => body));
            return Promise.resolve(flattenScenes(model).map(scene => ({ sourceRef: scene.sourceRef, title: '', frontmatter: {}, body: scene.rawText, flags: [], characters: [], places: [] })));
        };
        modal.survey = { subplots: [] };
        plan.breaks = [1];
        await modal.runExtraction();
        plan.breaks = [2];
        await modal.runExtraction();
        expect(reused).toEqual([[], ['D']]);
        expect(modal.proposals.map(({ body }) => body)).toEqual(['A\n\nB', 'C', 'D']);
    });

    it('sends AI only the text that is in the book', async () => {
        const modal = await confirmScenes('Book.txt', BOOK);
        const sent: string[] = [];
        modal.service.proposeSplits = plans => { sent.push(...plans.flatMap(plan => plan.paragraphs)); return Promise.resolve(new Map()); };
        ai(modal);
        await modal.runSplitProposal();
        expect(sent).toEqual(['It was dark.', 'First Jo.', 'Ann slept.', 'Second Jo.']);
    });

    it('shows no switches for a book with nothing to decide, and never lets the last text go', async () => {
        expect((await confirmScenes('Book.txt', 'Chapter One\n\nRain.')).contentEl.content).not.toContain('Check this text');
        expect(switches).toEqual([]);
        await confirmScenes('Book.txt', `${CONTACT}\n\nChapter One`);
        expect(switches).toMatchObject([{ isOn: true, isDisabled: true }]);
    });
});
