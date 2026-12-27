import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { migrateSceneFrontmatterIds } from '../migrations/sceneIds';
import { confirmWithErtModal } from '../modals/ErtConfirmModal';
import { TFile } from 'obsidian';
import { FakeElement, FakeWindow } from '../../tests/mocks/fakeDom';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { de } from '../i18n/locales/de';
import { en } from '../i18n/locales/en';
import { es } from '../i18n/locales/es';
import { fr } from '../i18n/locales/fr';
import { ja } from '../i18n/locales/ja';
import { ko } from '../i18n/locales/ko';
import { th } from '../i18n/locales/th';
import { vi as vietnamese } from '../i18n/locales/vi';
import { zh } from '../i18n/locales/zh';
import { CC_PAGE_BASE_SIZE, PREVIEW_RESULTS_FOOTER_OFFSET } from './constants/inquiryLayout';
import { CORPUS_COLUMN_STEP } from './corpus/inquiryCorpusPacking';
import { UPPER_ZONES_TOP } from './inquiryPaneLayout';
import { AiActivity } from '../ai/activity/aiActivity';
import { InquiryView } from './InquiryView';
import { ALL_CANONICAL_QUESTIONS } from './questions/canonicalQuestions';

/** An element that also answers what the view asks of SVG. Every letter is `letterWidth` wide. */
class Node extends FakeElement {
    get nodeName(): string { return this.tag; }
    get childNodes(): FakeElement[] { return this.children; }
    get lastChild(): FakeElement | undefined { return this.children[this.children.length - 1]; }
    get parentElement(): FakeElement | null { return this.parent; }
    dataset: Record<string, string> = {};
    style = Object.assign(Object.create({
        setProperty(this: Record<string, string>, name: string, value: string) { this[name] = value; },
        removeProperty(this: Record<string, string>, name: string) { delete this[name]; },
        getPropertyValue(this: Record<string, string>, name: string) { return this[name] ?? ''; }
    }) as Record<string, string>);
    ownerDocument = Object.assign(this.ownerDocument, { createElementNS: (_: string, tag: string) => new Node(tag), win: Object.assign(new FakeWindow(), {
        createDiv: (options?: string) => new Node('div').createDiv(options),
        createSpan: (options?: string) => new Node('div').createSpan(options)
    }) });
    private make(tag: string, options: { cls?: string | string[]; text?: string; attr?: Record<string, string> } | string = {}): Node {
        const o = typeof options === 'string' ? { cls: options } : options;
        const el = new Node(tag);
        el.cls = [o.cls ?? []].flat().join(' ');
        el.text = o.text ?? '';
        Object.assign(el.attributes, o.attr);
        this.appendChild(el);
        return el;
    }
    createDiv(options?: string): Node { return this.make('div', options); }
    createSpan(options?: string): Node { return this.make('span', options); }
    createEl(tag: string, options?: string): Node { return this.make(tag, options); }
    createSvg(tag: string, options?: string): Node { return this.make(tag, options); }
    appendChild(child: FakeElement): FakeElement { child.remove(); return this.insertBefore(child, null); }
    append(...children: FakeElement[]): void { children.forEach(child => this.appendChild(child)); }
    removeChild(child: FakeElement): FakeElement { child.remove(); return child; }
    replaceChildren(...children: FakeElement[]): void { this.empty(); this.append(...children); }
    setAttributeNS(_: string | null, name: string, value: string): void { this.setAttribute(name, value); }
    cloneNode(): Node {
        const copy = Object.assign(new Node(this.tag), { text: this.text });
        copy.cls = this.cls;
        Object.assign(copy.attributes, this.attributes);
        copy.append(...this.children.map(child => (child as Node).cloneNode()));
        return copy;
    }
    hasAttribute(name: string): boolean { return name in this.attributes; }
    get width() { return { baseVal: { value: Number(this.getAttribute('width')) } }; }
    get height() { return { baseVal: { value: Number(this.getAttribute('height')) } }; }
    getComputedTextLength(): number { return this.textContent.length * letterWidth; }
    getBBox() { return { x: 0, y: 0, width: this.getComputedTextLength(), height: 10 }; }
    getBoundingClientRect() { return { left: 0, top: 0, right: pane.width, bottom: pane.height, ...pane }; }
    closest(selector: string): FakeElement | null {
        const names = selector.split(',').map(name => name.trim().slice(1));
        let node: FakeElement | null = this;
        while (node && !names.some(name => node?.hasClass(name))) node = node.parent;
        return node;
    }
    querySelector(selector: string): FakeElement | null {
        return selector.startsWith('#') ? this.all().find(el => el.getAttribute('id') === selector.slice(1)) ?? null : super.querySelector(selector);
    }
    querySelectorAll(selector: string): FakeElement[] {
        return selector.split(',').flatMap(name => this.find(name.trim().slice(1)));
    }
}

vi.mock('../migrations/sceneIds', () => ({ migrateSceneFrontmatterIds: vi.fn(async () => 0) }));
vi.mock('../modals/ErtConfirmModal', () => ({ confirmWithErtModal: vi.fn() }));

const pane = { width: 1200, height: 800 };
let letterWidth = 10;
beforeEach(() => {
    vi.mocked(confirmWithErtModal).mockReset().mockResolvedValue(true);
    letterWidth = 10;
    const doc = {
        createElementNS: (_: string, tag: string) => new Node(tag),
        createElement: (tag: string) => new Node(tag),
        documentElement: new Node('html'),
        body: new Node('body')
    };
    vi.stubGlobal('activeDocument', doc);
    vi.stubGlobal('document', doc);
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('requestAnimationFrame', (draw: () => void) => { draw(); });
});
afterEach(() => vi.unstubAllGlobals());

/** A real InquiryView opened on a book of 400 scenes, with a spy on every way to write a note. */
async function openInquiry(isRead: (file: TFile) => boolean = () => true) {
    const files = Array.from({ length: 400 }, (_, i) => Object.assign(new TFile(`Book/${i + 1} Scene.md`), { basename: `${i + 1} Scene`, stat: { mtime: 1 } }));
    const readNote = vi.fn((file: TFile) => isRead(file) ? { frontmatter: { Class: 'Scene', ID: file.path, Words: 1200, Summary: 'Penelope waits.' } } : null);
    const write = vi.fn();
    let noteChanged = (): void => undefined;
    let notesResolved = (): void => undefined;
    const app = {
        vault: {
            getMarkdownFiles: () => files,
            getAllLoadedFiles: () => files,
            getAbstractFileByPath: (path: string) => files.find(file => file.path === path) ?? null,
            on: () => ({}),
            adapter: { exists: async () => false, mkdir: async () => undefined, write }, modify: write, process: write, append: write, create: write
        },
        fileManager: { processFrontMatter: write },
        metadataCache: { getFileCache: readNote, on: (type: string, run: () => void) => { if (type === 'changed') noteChanged = run; if (type === 'resolved') notesResolved = run; }, offref: () => undefined },
        workspace: { on: () => ({}), getActiveViewOfType: () => null, getLeavesOfType: () => [] }
    };
    const plugin = {
        app,
        settings: { ...structuredClone(DEFAULT_SETTINGS), activeBookId: 'book', books: [{ id: 'book', title: 'Book', sourceFolder: 'Book' }],
            inquirySources: { classScope: ['scene'], scanRoots: [], classes: [{ className: 'scene', enabled: true, bookScope: 'full', sagaScope: 'full', referenceScope: 'excluded' }] }
        },
        saveSettings: async () => undefined,
        aiActivity: new AiActivity(),
        consumeInquiryFreshLaunchPending: () => false,
        getInquiryEstimateService: () => ({ getSnapshot: () => null, getFailureMessage: () => null, requestSnapshot: async () => null, isPending: () => false, invalidate: () => undefined })
    };
    Object.assign(InquiryView.prototype, { addAction: () => new Node('a') });
    const view = new InquiryView({ app } as never, plugin as never) as any; // SAFE: the test reads the view's private drawing.
    const root = new Node('div');
    Object.assign(view, {
        contentEl: root,
        containerEl: Object.assign(new Node('div'), { isConnected: true }),
        getResolvedEngine: () => ({ provider: 'anthropic', modelId: 'claude', modelLabel: 'Claude', hasCredential: true, blocked: false })
    });
    view.onload();
    await view.openView();
    await new Promise(settled => window.setTimeout(settled));
    readNote.mockClear();
    const resize = (width: number): void => { pane.width = width; view.onResize(); };
    return { view, root, files, readNote, write, resize, changeNote: () => noteChanged(), finishReading: () => notesResolved() };
}

const finding = (refId: string) => ({
    refId, kind: 'loose_end', status: 'introduced', impact: 'high', assessmentConfidence: 'high',
    headline: 'Who told Penelope?', bullets: [], related: [], evidenceType: 'scene', lens: 'both', role: 'target'
});
const answer = (findings: unknown[], extra = {}) => ({
    runId: 'run', scope: 'book', scopeLabel: 'B1', mode: 'flow', questionId: 'q', questionZone: 'setup', summary: 'One thread is loose.',
    verdict: { flow: 60, depth: 60, impact: 'high', assessmentConfidence: 'high' }, findings, corpusFingerprint: 'print', ...extra
});
const ticks = (root: Node) => root.find('ert-inquiry-minimap-tick');
const marked = (root: Node) => root.find('ert-inquiry-minimap-tick').filter(tick => tick.hasClass('is-finding')).length;

const nextPage = (root: Node) => root.find('ert-inquiry-minimap-pager-frame')[0].all().filter(el => el.tag === 'button')[1];
const errorBar = (root: Node) => Number(root.find('ert-inquiry-minimap-backbone-glow')[0].getAttribute('width'));

it('hovers, resizes and turns pages without reading the notes again or writing to one', async () => {
    Object.assign(pane, { width: 420, height: 800 });
    const { view, root, files, readNote, write, resize, changeNote } = await openInquiry();
    const drawn = ticks(root).length;
    expect(drawn).toBeGreaterThan(100);
    expect(drawn).toBeLessThan(files.length);

    // With an answer on screen, a scene with a finding opens its card.
    view.state.activeResult = answer([finding(files[3].path)]);
    const scenes = ticks(root)[0].parent as Node;
    scenes.dispatch('pointerover', { target: ticks(root)[3], relatedTarget: null });
    await vi.waitFor(() => expect(root.find('ert-inquiry-scene-dossier')[0].content).toContain('Who told Penelope?'));
    scenes.dispatch('pointerout', { target: ticks(root)[3], relatedTarget: null });
    view.state.activeResult = null;
    for (const dot of root.find('inq-zone-dot')) {
        dot.dispatch('pointerenter');
        expect(root.find('ert-inquiry-preview-hero')[0].content).not.toBe('');
        dot.dispatch('pointerleave');
    }
    readNote.mockClear();
    resize(900);
    expect(ticks(root).length).toBeGreaterThan(drawn);
    resize(420);
    nextPage(root).click();
    await new Promise(settled => window.setTimeout(settled));
    expect(readNote).not.toHaveBeenCalled();

    changeNote();
    resize(500);
    expect(readNote).toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
});

it('marks the scenes with findings again on another page', async () => {
    Object.assign(pane, { width: 420, height: 800 });
    const { view, root, files, resize } = await openInquiry();
    const pageSize = ticks(root).length;
    view.state.activeResult = answer([0, 5, pageSize + 1].map(index => finding(files[index].path)));
    resize(421);
    expect(marked(root)).toBe(2);
    nextPage(root).click();
    expect(marked(root)).toBe(1);
});

it('keeps the red bar of a failed run after a resize and on another page', async () => {
    Object.assign(pane, { width: 420, height: 800 });
    const { view, root, resize } = await openInquiry();
    expect(errorBar(root)).toBe(0);
    view.state.activeResult = answer([], { aiStatus: 'timeout' });
    view.showErrorPreview(view.state.activeResult);
    const full = errorBar(root);
    expect(full).toBeGreaterThan(0);
    resize(500);
    expect(errorBar(root)).toBeGreaterThan(full);
    nextPage(root).click();
    expect(errorBar(root)).toBeGreaterThan(full);
});

it('shows every built-in question to its last word in a sidebar-sized pane', async () => {
    Object.assign(pane, { width: 352, height: 778 });
    const { view, root } = await openInquiry();
    letterWidth = view.paneLayout.textFloor * 0.55;
    for (const { standardPrompt, focusedPrompt } of ALL_CANONICAL_QUESTIONS) {
        for (const question of [standardPrompt, focusedPrompt]) {
            if (!question) continue;
            view.updatePromptPreview('pressure', 'flow', question, []);
            const lines = (root.find('ert-inquiry-preview-hero')[0].children).map(line => line.textContent);
            expect(lines.join(' ')).toBe(question);
        }
    }
});

it('lists the corpus again when a page is turned after a note changed', async () => {
    Object.assign(pane, { width: 420, height: 800 });
    const { root, files, changeNote } = await openInquiry();
    const [previous, , next] = root.find('ert-inquiry-cc-pager-frame')[0].find('ert-inquiry-pager')[0].children;
    const count = () => root.find('ert-inquiry-cc-class-label')[0].content;
    expect(count()).toContain('400');
    files.length = 390;
    changeNote();
    next.click();
    expect(count()).toContain('390');
    previous.click();
    expect(count()).toContain('390');
});

it.each([
    ['a page is turned', (root: Node) => nextPage(root).click()],
    ['the pane is resized', (_: Node, resize: (width: number) => void) => resize(421)]
])('takes a deleted scene off the minimap and the corpus when %s', async (_, redraw) => {
    Object.assign(pane, { width: 420, height: 800 });
    const { view, root, files, resize, changeNote } = await openInquiry();
    files.length = 390;
    changeNote();
    redraw(root, resize);
    expect(view.corpus.scenes).toHaveLength(390);
    expect(root.find('ert-inquiry-cc-class-label')[0].content).toContain('390');
});

it('takes a deleted scene off both when an answer is dismissed', async () => {
    Object.assign(pane, { width: 420, height: 800 });
    const { view, root, files, changeNote } = await openInquiry();
    view.state.activeResult = answer([]);
    files.length = 390;
    changeNote();
    view.dismissResults();
    expect(view.corpus.scenes).toHaveLength(390);
    expect(root.find('ert-inquiry-cc-class-label')[0].content).toContain('390');
});

it('keeps the scenes a run sent, and reads them again when it ends', async () => {
    Object.assign(pane, { width: 420, height: 800 });
    const { view, root, files, resize, changeNote } = await openInquiry();
    view.startRunningAnimations = () => undefined;
    view.state.isRunning = true;
    files.length = 390;
    changeNote();
    resize(421);
    view.refreshUI({ skipCorpus: true });
    expect(view.corpus.scenes).toHaveLength(400);
    expect(root.find('ert-inquiry-cc-class-label')[0].content).toContain('400');
    view.applySession({ result: answer([]) }, 'fresh');
    expect(view.corpus.scenes).toHaveLength(390);
    nextPage(root).click();
    expect(root.find('ert-inquiry-cc-class-label')[0].content).toContain('390');
});

it('never starts a single paid run when the price preview is cancelled', async () => {
    const { view, readNote, changeNote } = await openInquiry();
    readNote.mockImplementation(() => ({ frontmatter: { Class: 'Scene', ID: '', Words: 1200, Summary: 'Penelope waits.' } }));
    changeNote();
    vi.mocked(migrateSceneFrontmatterIds).mockClear();
    const runWithTrace = vi.fn();
    Object.assign(view, {
        isInquiryReadOnly: () => false, isInquiryRunDisabled: () => false,
        runner: { runWithTrace }
    });
    vi.mocked(confirmWithErtModal).mockResolvedValueOnce(false);
    await view.runInquiry(view.getPromptOptions('setup')[0], { bypassTokenGuard: true });
    expect(confirmWithErtModal).toHaveBeenCalledOnce();
    expect(migrateSceneFrontmatterIds).not.toHaveBeenCalled();
    expect(runWithTrace).not.toHaveBeenCalled();
});

it('continues after adding an ID when another scene could not be migrated', async () => {
    const { view, readNote, files, changeNote } = await openInquiry();
    files.length = 2;
    let assigned = false;
    readNote.mockImplementation((file: TFile) => ({ frontmatter: { Class: 'Scene',
        ID: assigned && file === files[0] ? 'scn_aaaabbbb' : '', Words: 1200, Summary: 'Penelope waits.' } }));
    changeNote();
    vi.mocked(migrateSceneFrontmatterIds).mockImplementationOnce(async (_, changed) => {
        changed?.add(files[0].path);
        assigned = true;
        changeNote();
        return 1;
    });
    const runWithTrace = vi.fn(async () => {
        view.cancelledByTest = true;
        return { result: answer([]), trace: { notes: [] } };
    });
    Object.assign(view, { isInquiryReadOnly: () => false, isInquiryRunDisabled: () => false,
        startRunningAnimations: () => undefined, runner: { runWithTrace },
        shouldDiscardInquiryRunOutcome: () => view.cancelledByTest === true });
    vi.mocked(confirmWithErtModal).mockResolvedValueOnce(true);
    await view.runInquiry(view.getPromptOptions('setup')[0], { bypassTokenGuard: true });
    expect(assigned).toBe(true);
    expect(runWithTrace).toHaveBeenCalledOnce();
});

it('shows the scenes a run sends when a note changed just before it', async () => {
    Object.assign(pane, { width: 420, height: 800 });
    const { view, root, files, changeNote } = await openInquiry();
    const question = view.getPromptOptions('setup')[0];
    const shown: unknown[] = [];
    Object.assign(view, {
        startRunningAnimations: () => undefined,
        isInquiryReadOnly: () => false,
        isInquiryRunDisabled: () => false,
        runner: { runWithTrace: async (sent: { corpus: { entries: unknown[] } }) => {
            shown.push(sent.corpus.entries.length, view.corpus.scenes.length, root.find('ert-inquiry-cc-class-label')[0].content);
            view.cancelledByTest = true;
            return { result: answer([]), trace: { notes: [] } };
        } },
        shouldDiscardInquiryRunOutcome: () => view.cancelledByTest === true
    });
    const listed: unknown[] = [];
    const build = view.buildCorpusCcGroups.bind(view);
    view.buildCorpusCcGroups = () => { listed.push(view.state.activeQuestionId); return build(); };
    // A new estimate request clears the last estimate, and a run without one is refused.
    let estimated = true;
    view.requestEstimateSnapshot = async () => { estimated = false; };
    const readiness = view.buildReadinessUiState.bind(view);
    view.buildReadinessUiState = () => {
        const state = readiness();
        return { ...state, readiness: { ...state.readiness, state: estimated ? 'ready' : 'blocked' } };
    };
    files.length = 390;
    changeNote();
    await view.runInquiry(question);
    expect(shown.slice(0, 2)).toEqual([390, 390]);
    expect(shown[2]).toContain('390');
    // Listed for the question being asked, which can add characters, places and powers.
    expect(listed[listed.length - 1]).toBe(question.id);
});

it('keeps the scenes a run sent marked as sent when one is deleted and the pane is resized', async () => {
    Object.assign(pane, { width: 420, height: 800 });
    const { view, root, files, resize, changeNote } = await openInquiry();
    view.startRunningAnimations = () => undefined;
    const excluded = () => ticks(root).filter(tick => tick.hasClass('is-excluded')).length;
    const before = ticks(root).length;
    expect(excluded()).toBe(0);
    view.plugin.aiActivity.begin = () => ({ end: () => undefined });
    view.setRunning(true);
    view.refreshUI({ skipCorpus: true });
    files.splice(3, 5);
    changeNote();
    resize(421);
    view.refreshUI({ skipCorpus: true });
    expect(ticks(root)).toHaveLength(before);
    expect(excluded()).toBe(0);
});

/** Letter widths as measured in Obsidian. Marks above and below a letter take none. */
const textWidth = (text: string, size: number): number =>
    [...text.normalize('NFD').replace(/\p{Mn}/gu, '').normalize('NFC')].reduce((sum, letter) => sum + (letter > '\u2e80' ? 1 : /[\u0e00-\u0e7f]/.test(letter) ? 0.58 : 0.47) * size, 0);

it.each([[352, 352], [352, 520], [352, 778], [700, 700]])('keeps the dismiss line clear of the countdown in every language, in a short book at %i by %i', async (width, height) => {
    Object.assign(pane, { width, height });
    const { view, root, files, resize, changeNote } = await openInquiry();
    files.length = 12;
    changeNote();
    resize(width + 1);
    const { textFloor, scale } = view.paneLayout;
    const hudX = Number(/translate\((\S+)/.exec(root.find('ert-inquiry-hud')[0].getAttribute('transform') ?? '')?.[1]);
    const countdownRight = hudX + 29 + 2.65 * Math.max(18, textFloor);
    for (const { inquiry, settings } of [en, de, es, fr, ja, ko, th, vietnamese, zh]) {
        for (const [type, label] of [[settings?.inquiry?.classTable?.book, 'B1'], [settings?.inquiry?.classTable?.saga, 'Σ']]) {
            const line = (inquiry?.findings?.previewFooterDismiss ?? '').replace('{{scopeTypeLabel}}', type ?? '').replace('{{resultScopeLabel}}', label ?? '');
            expect(line.length).toBeGreaterThan(5);
            const gap = -textWidth(line, Math.max(14, textFloor)) / 2 - countdownRight;
            expect(gap * scale).toBeGreaterThan(10);
        }
    }
});

it('reads new source settings when the run ends, not during it', async () => {
    Object.assign(pane, { width: 420, height: 800 });
    const { view, root, files } = await openInquiry();
    view.startRunningAnimations = () => undefined;
    view.state.isRunning = true;
    files.length = 390;
    vi.useFakeTimers();
    try {
        view.onSourcesSettingsChanged();
        await vi.advanceTimersByTimeAsync(300);
    } finally {
        vi.useRealTimers();
    }
    expect(view.corpus.scenes).toHaveLength(400);
    expect(root.find('ert-inquiry-cc-class-label')[0].content).toContain('400');
    view.applySession({ result: answer([]) }, 'fresh');
    expect(view.corpus.scenes).toHaveLength(390);
    expect(root.find('ert-inquiry-cc-class-label')[0].content).toContain('390');
});

it('keeps the scenes a run sent when a demo is added, and reads them when it ends', async () => {
    Object.assign(pane, { width: 420, height: 800 });
    const { view, root, files } = await openInquiry();
    view.startRunningAnimations = () => undefined;
    view.sessionStore.hydrate = async () => undefined;
    view.plugin.aiActivity.begin = () => ({ end: () => undefined });
    view.setRunning(true);
    files.length = 390;
    await view.onDemoProjectsChanged();
    expect(view.corpus.scenes).toHaveLength(400);
    expect(root.find('ert-inquiry-cc-class-label')[0].content).toContain('400');
    view.setRunning(false);
    view.refreshUI({ skipCorpus: true });
    expect(view.corpus.scenes).toHaveLength(390);
    expect(root.find('ert-inquiry-cc-class-label')[0].content).toContain('390');
});

it('explains a corrected scene reference, and dismisses an answer, wherever its text is', async () => {
    Object.assign(pane, { width: 1400, height: 900 });
    const { view } = await openInquiry();
    const area = view.previewClickTarget;
    const tooltip = () => area.children.filter((part: Node) => part.tag === 'title').length;
    view.previewHero.getBBox = () => ({ x: -600, y: 0, width: 1200, height: 90 });
    view.showResultsPreview({ ...answer([]), refNormalizationCount: 2 });
    expect(tooltip()).toBe(1);
    expect(Number(area.getAttribute('x'))).toBeLessThanOrEqual(-600);
    expect(Number(area.getAttribute('width'))).toBeGreaterThanOrEqual(1200);
    view.showResultsPreview(answer([]));
    expect(tooltip()).toBe(0);
});

it.each([[352, 352], [352, 778], [600, 600], [1400, 900]])('gives the page arrows and their counter room for the text at %i by %i', async (width, height) => {
    Object.assign(pane, { width, height });
    const { view, root, files, resize, changeNote } = await openInquiry();
    for (let i = files.length; i < 1200; i++) files.push(Object.assign(new TFile(`Book/${i + 1} Scene.md`), { basename: `${i + 1} Scene`, stat: { mtime: 1 } }));
    changeNote();
    resize(width + 1);
    const { viewBox, textFloor, corpus } = view.paneLayout;
    const text = Math.max(17, textFloor);
    const shown = root.find('ert-inquiry-pager-frame').filter(frame => !frame.hasClass('ert-hidden'));
    expect(shown.length).toBeGreaterThan(0);
    for (const frame of shown) {
        const at = (name: string) => Number(frame.getAttribute(name));
        // Two arrows and "10 / 12", with a gap on each side of the counter.
        expect(at('width')).toBeGreaterThan(2 * Math.max(38, 1.6 * textFloor) + 3.4 * text);
        expect(at('height')).toBeGreaterThanOrEqual(1.4 * textFloor);
    }
    for (const frame of root.find('ert-inquiry-cc-pager-frame').filter(frame => !frame.hasClass('ert-hidden'))) {
        const y = Number(frame.getAttribute('y'));
        expect(y).toBeGreaterThanOrEqual(corpus.top + (corpus.rows - 1) * CORPUS_COLUMN_STEP + CC_PAGE_BASE_SIZE);
        expect(y + Number(frame.getAttribute('height'))).toBeLessThanOrEqual(viewBox.y + viewBox.height);
    }
});

it.each([200, 260, 339])('puts the dismiss line under the countdown in a pane %i wide', async width => {
    Object.assign(pane, { width, height: 600 });
    const { view, root } = await openInquiry();
    view.showResultsPreview(answer([]));
    const { textFloor, minimapY } = view.paneLayout;
    const y = (cls: string) => Number(root.find(cls)[0].getAttribute('y'));
    const besideCountdown = minimapY + view.minimap.backboneBottomEdge + PREVIEW_RESULTS_FOOTER_OFFSET - view.minimap.getPreviewPanelTargetY();
    expect(y('ert-inquiry-preview-footer') - besideCountdown).toBeGreaterThan(textFloor);
    expect(y('ert-inquiry-preview-hero')).toBeGreaterThan(y('ert-inquiry-preview-footer') + textFloor);
});

it.each([[352, 352], [352, 778], [1400, 900]])('leaves the zone buttons clickable under a long answer at %i by %i', async (width, height) => {
    Object.assign(pane, { width, height });
    const { view } = await openInquiry();
    view.showResultsPreview(answer([]));
    view.previewPanelHeight = 2000;
    view.updateResultsFooterPosition();
    const area = view.previewClickTarget;
    const bottom = view.minimap.getPreviewPanelTargetY() + Number(area.getAttribute('y')) + Number(area.getAttribute('height'));
    expect(bottom).toBeCloseTo(UPPER_ZONES_TOP, 1);
});

it.each([[352, 352], [352, 520], [420, 800]])('keeps the countdown at the left end of a short book clear of the dismiss line at %i by %i', async (width, height) => {
    Object.assign(pane, { width, height });
    const { view, files, resize, changeNote } = await openInquiry();
    files.length = 12;
    changeNote();
    resize(width + 1);
    // The minimap spans the pane, as a longer book's does.
    expect(view.minimap.layoutLength).toBe(view.paneLayout.minimap.maxLength);
});

it('keeps a selected scene that is deleted during a run until the run ends', async () => {
    Object.assign(pane, { width: 420, height: 800 });
    const { view, root, files, resize, changeNote } = await openInquiry();
    view.startRunningAnimations = () => undefined;
    const selected = view.corpus.scenes[3].sceneId;
    view.state.targetSceneIds = [selected];
    view.state.isRunning = true;
    files.splice(3, 1);
    changeNote();
    resize(421);
    await new Promise(settled => window.setTimeout(settled, 20));
    expect(view.state.targetSceneIds).toEqual([selected]);
    expect(view.corpus.scenes).toHaveLength(400);
    expect(root.find('ert-inquiry-cc-class-label')[0].content).toContain('400');
    view.applySession({ result: answer([]) }, 'fresh');
    await new Promise(settled => window.setTimeout(settled, 20));
    expect(view.state.targetSceneIds).toEqual([]);
    expect(view.corpus.scenes).toHaveLength(399);
});

it.each([[352, 352], [352, 520], [1400, 900]])('starts an answer below the line that dismisses it in a pane of %i by %i', async (width, height) => {
    Object.assign(pane, { width, height });
    const { view, root } = await openInquiry();
    view.showResultsPreview(answer([]));
    const y = (cls: string) => Number(root.find(cls)[0].getAttribute('y'));
    // Both lines hang from their y.
    const footerBottom = y('ert-inquiry-preview-footer') + Math.max(14, view.paneLayout.textFloor);
    expect(y('ert-inquiry-preview-hero')).toBeGreaterThan(footerBottom);
});

it('wraps the line under an answer in a sidebar-sized pane', async () => {
    Object.assign(pane, { width: 352, height: 778 });
    const { view, root } = await openInquiry();
    letterWidth = view.paneLayout.textFloor * 0.8;
    const line = 'PRESSURE · DISCOVER · FLOW 100 · DEPTH 100';
    view.updatePromptPreview('pressure', 'flow', 'Yes.', [], line);
    const lines = (root.find('ert-inquiry-preview-meta')[0] as Node).children.map(part => part.textContent);
    expect(lines).toEqual(['PRESSURE · DISCOVER ·', 'FLOW 100 · DEPTH 100']);
    for (const part of lines) expect(part.length * letterWidth).toBeLessThanOrEqual(view.paneLayout.answerWidth);
});

it.each([
    ['writes Pending Edits when the setting is on and the author asks', true, undefined, 1],
    ['writes to no scene when the setting is off', false, undefined, 0],
    ['writes to no scene in an unattended run, even with the setting on', true, { skipAutoPopulate: true }, 0]
])('%s', async (_, settingOn, options, writes) => {
    const { view, files } = await openInquiry();
    const writeProperties = vi.fn(async (_file: TFile, change: (properties: Record<string, unknown>) => void) => change({}));
    view.app.fileManager.processFrontMatter = writeProperties;
    view.app.vault.read = async () => '---\nClass: Scene\n---\nPenelope waits.';
    view.plugin.settings.inquiryActionNotesAutoPopulate = settingOn;
    const question = view.getPromptOptions('setup')[0];
    const result = answer([{ ...finding(files[3].path), recommendedAction: 'Say who told Penelope.' }], { questionId: question.id, aiStatus: 'success' });
    Object.assign(view, {
        runner: { runWithTrace: async () => ({ result, trace: { notes: [] } }) },
        startRunningAnimations: () => undefined,
        isInquiryReadOnly: () => false,
        isInquiryRunDisabled: () => false,
        saveInquiryLog: async () => undefined,
        saveBrief: async () => undefined
    });
    vi.useFakeTimers();
    try {
        const run = view.runInquiry(question, { bypassTokenGuard: true, ...options });
        await vi.advanceTimersByTimeAsync(6000);
        expect((await run).kind).toBe('answered');
    } finally {
        vi.useRealTimers();
    }
    expect(writeProperties).toHaveBeenCalledTimes(writes);
    if (writes) expect(writeProperties.mock.calls[0][0].path).toBe(files[3].path);
});

it('counts summaries under a new metadata mapping in the first refresh', async () => {
    const { view, readNote } = await openInquiry();
    readNote.mockImplementation((file: TFile) => ({ frontmatter: { Class: 'Scene', ID: file.path, Words: 1200, Gist: 'Penelope waits.' } }));
    view.refreshUI();
    const path = view.corpus.scenes[0].filePath;
    expect(view.getEntrySummary(path)).toBe('');
    view.plugin.settings.enableCustomMetadataMapping = true;
    view.plugin.settings.frontmatterMappings = { Gist: 'Summary' };
    const counted: string[] = [];
    const refreshPayloadStats = view.refreshPayloadStats.bind(view);
    view.refreshPayloadStats = () => { counted.push(view.getEntrySummary(path)); refreshPayloadStats(); };
    view.refreshUI();
    expect(counted[0]).toBe('Penelope waits.');
});

it('draws the cache countdown over the click area of an answer', async () => {
    const { root } = await openInquiry();
    const layers = root.find('ert-inquiry-svg')[0].children.map(layer => layer.cls);
    expect(layers.indexOf('ert-inquiry-hud')).toBeGreaterThan(layers.indexOf('ert-inquiry-canvas'));
});

it('shortens the cache countdown to its clock in a narrow pane', async () => {
    Object.assign(pane, { width: 1400, height: 900 });
    const { view, root, resize } = await openInquiry();
    view.getLatestCacheSessionForResolvedEngine = () => ({ cacheWindowExpiresAt: Date.now() + 3_630_000 });
    view.updateRunningHud();
    const countdown = () => root.find('ert-inquiry-engine-timer')[0].textContent;
    expect(countdown()).toBe('01:00 remaining');
    resize(352);
    expect(countdown()).toBe('01:00');
});

it('opens the corpus on its first page when Obsidian reads late scenes first', async () => {
    Object.assign(pane, { width: 420, height: 800 });
    let allRead = false;
    const { view, root, finishReading, resize } = await openInquiry(file => allRead || /^(390|391|392) /.test(file.basename));
    expect(view.ccEntries).toHaveLength(3);
    allRead = true;
    finishReading();
    expect(view.ccEntries).toHaveLength(400);
    expect(view.ccPage).toBe(0);

    // A page the author turned to is still kept through a resize.
    root.find('ert-inquiry-cc-pager-frame')[0].find('ert-inquiry-pager')[0].children[2].click();
    expect(view.ccPage).toBe(1);
    resize(421);
    expect(view.ccPage).toBe(1);
});
