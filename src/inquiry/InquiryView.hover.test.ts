import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { FakeElement } from '../../tests/mocks/fakeDom';
import { InquiryView } from './InquiryView';
import { createDefaultInquiryState } from './state';

/** SVG text in which every letter is 10 wide. */
class SvgText extends FakeElement {
    constructor(readonly nodeName: string) { super(nodeName); }
    get childNodes(): FakeElement[] { return this.children; }
    get lastChild(): FakeElement | undefined { return this.children[this.children.length - 1]; }
    getComputedTextLength(): number { return this.textContent.length * 10; }
    appendChild(child: FakeElement): FakeElement { return this.insertBefore(child, null); }
    removeChild(child: FakeElement): void { this.children = this.children.filter(el => el !== child); }
}

/** A real InquiryView whose question preview asks for the book's notes several times, as the pills and gauge do. */
function hoverQuestion() {
    const getMarkdownFiles = vi.fn(() => []);
    let handlers: { onPromptHover: (zone: string, id: string, text: string) => void } | undefined;
    const view = Object.assign(Object.create(InquiryView.prototype), {
        state: createDefaultInquiryState(),
        app: { vault: { getMarkdownFiles, getAbstractFileByPath: () => null, getAllLoadedFiles: () => [] } },
        plugin: { settings: { books: [] } },
        settingsAccessor: { getSources: () => ({}), getPromptConfig: () => ({ setup: [], pressure: [], payoff: [] }) },
        corpusEntryMemo: null,
        glyph: { updatePromptState: (props: typeof handlers) => { handlers = props; } },
        getCanonicalActiveBookId: () => undefined,
        getActiveTargetSceneIds: () => [],
        normalizeInquirySources: () => ({ classes: [] }),
        getClassScopeConfig: () => ({ allowAll: true, allowed: new Set() }),
        isContextRequiredForQuestion: () => false,
        isInquiryRunDisabled: () => false,
        getPromptOptions: () => [],
        computePromptCacheStates: () => ({ cachedIds: new Set(), priorIds: new Set(), staleIds: new Set() })
    });
    view.showPromptPreview = () => {
        for (let i = 0; i < 4; i += 1) view.buildCorpusEntryList('estimate-snapshot');
    };
    view.updateGlyphPromptState();
    handlers?.onPromptHover('setup', 'q1', 'What must be true?');
    return { view, getMarkdownFiles };
}

it('lists the vault once for a question hover, and forgets the list afterwards', () => {
    const { view, getMarkdownFiles } = hoverQuestion();
    expect(getMarkdownFiles).toHaveBeenCalledOnce();
    view.buildCorpusEntryList('estimate-snapshot');
    expect(getMarkdownFiles).toHaveBeenCalledTimes(2);
});

it('draws a new pane size from the notes already read, and writes to none', () => {
    const { view, getMarkdownFiles } = hoverQuestion();
    getMarkdownFiles.mockClear();
    const processFrontMatter = vi.fn();
    const layOut = vi.fn(() => view.buildCorpusEntryList('minimap-subset'));
    Object.assign(view, {
        app: { ...view.app, fileManager: { processFrontMatter } },
        drawnCorpus: null,
        paneSize: { width: 800, height: 600 },
        measurePane: () => ({ width: 900, height: 600 }),
        buildCorpusCcGroups: () => { view.buildCorpusEntryList('cc-preview'); return []; },
        layOutMinimapAndCorpus: layOut,
        hideSceneDossier: () => undefined,
        updateFindingsIndicators: () => undefined,
        positionGuidedPanel: () => undefined
    });
    view.renderMinimapTicks();
    expect(getMarkdownFiles).toHaveBeenCalledOnce();
    view.fitPane();
    view.fitPane();
    expect(layOut).toHaveBeenCalledTimes(3);
    expect(getMarkdownFiles).toHaveBeenCalledOnce();
    view.drawnCorpus = null;
    view.fitPane();
    expect(getMarkdownFiles).toHaveBeenCalledTimes(2);
    expect(processFrontMatter).not.toHaveBeenCalled();
});

it('shortens a status that needs more lines than it has, instead of one long line', () => {
    const view = Object.assign(Object.create(InquiryView.prototype), { perfCounters: {} });
    vi.stubGlobal('activeDocument', { createElementNS: (_: string, tag: string) => new SvgText(tag) });
    const text = new SvgText('text');
    const lines = view.setWrappedSvgText(text, 'Die Analyse deines Manuskripts dauert voraussichtlich noch drei Minuten', 160, 3, 12);
    vi.unstubAllGlobals();
    expect(lines).toBe(3);
    const spans = text.children;
    expect(spans).toHaveLength(3);
    for (const span of spans) expect(span.textContent.length * 10).toBeLessThanOrEqual(160);
    expect(spans[2].textContent).toMatch(/…$/);
});

it('changes hover states in the wheel, scenes and pages at once, without a transition', () => {
    const css = readFileSync('src/styles/inquiry.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const animated = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
        .filter(([, , body]) => /transition:(?!\s*none)/.test(body))
        .map(([, selector]) => selector.trim());
    const hovered = /inq-zone-control|inq-zone-dot-(circle|text)|minimap-tick|cc-page-glyph|scene-dossier|ert-inquiry-preview$/;
    expect(animated.filter(selector => hovered.test(selector))).toEqual([]);
});
