import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { InquiryView } from './InquiryView';
import { createDefaultInquiryState } from './state';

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

it('changes hover states in the wheel, scenes and pages at once, without a transition', () => {
    const css = readFileSync('src/styles/inquiry.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const animated = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
        .filter(([, , body]) => /transition:(?!\s*none)/.test(body))
        .map(([, selector]) => selector.trim());
    const hovered = /inq-zone-control|inq-zone-dot-(circle|text)|minimap-tick|cc-page-glyph|scene-dossier|ert-inquiry-preview$/;
    expect(animated.filter(selector => hovered.test(selector))).toEqual([]);
});
