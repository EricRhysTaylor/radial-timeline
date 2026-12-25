import { expect, it, vi } from 'vitest';
import { FakeElement } from '../../tests/mocks/fakeDom';
import { PREVIEW_PANEL_PADDING_Y, PREVIEW_RUNNING_CONTENT_OFFSET_Y } from './constants/inquiryLayout';
import { InquiryView } from './InquiryView';
import { createDefaultInquiryState } from './state';

const PANE = { width: 350, height: 780 };

/** A real InquiryView with only the parts that place the question and the run status. */
function makeView() {
    const leaf = { shown: true };
    const hero = new FakeElement('text');
    const drawAgain = vi.fn();
    const wrap = vi.fn(() => 3);
    const view = Object.assign(Object.create(InquiryView.prototype), {
        state: createDefaultInquiryState(),
        perfCounters: {},
        paneSize: PANE,
        paneLayout: { answerWidth: 800, textFloor: 11, minimapY: -520 },
        measurePane: () => leaf.shown ? PANE : null,
        minimap: { layoutLength: 900, labelDrop: 0 },
        previewGroup: new FakeElement('g'),
        previewHero: hero,
        previewRunningNote: new FakeElement('text'),
        previewRows: [],
        previewRowDefaultLabels: [],
        runningNoteText: '',
        runningNoteGrowth: 0,
        previewFit: 'drawn',
        drawnWhileHidden: false,
        drawnCorpus: {},
        hideSceneDossier: () => undefined,
        updateFindingsIndicators: () => undefined,
        positionGuidedPanel: () => undefined,
        drawMinimapAndCorpus: drawAgain,
        syncHistoryRowLabel: () => undefined,
        getPreviewPayloadRows: () => [],
        updatePreviewShimmerLayout: () => undefined,
        setBalancedHeroText: () => 1,
        setWrappedSvgText: wrap
    });
    return { view, leaf, hero, drawAgain, wrap };
}

it('puts the question below a wrapped status before the run is marked as running', () => {
    const { view, hero } = makeView();
    view.setPreviewRunningNoteText('Running now. Rough ETA 3-5 minutes. Pass 1 of 26.');
    view.updatePromptPreview('setup', 'flow', 'What must be true?', []);
    expect(view.state.isRunning).toBe(false);
    expect(view.runningNoteGrowth).toBeGreaterThan(0);
    expect(hero.getAttribute('y')).toBe(String(PREVIEW_PANEL_PADDING_Y + PREVIEW_RUNNING_CONTENT_OFFSET_Y + view.runningNoteGrowth));
});

it('leaves no room for a status when there is none', () => {
    const { view, hero } = makeView();
    view.updatePromptPreview('setup', 'flow', 'What must be true?', []);
    expect(hero.getAttribute('y')).toBe(String(PREVIEW_PANEL_PADDING_Y));
});

it('draws a status that changed in a hidden tab again once the tab is shown', () => {
    const { view, leaf, drawAgain, wrap } = makeView();
    view.fitPane();
    expect(drawAgain).not.toHaveBeenCalled();
    leaf.shown = false;
    view.setPreviewRunningNoteText('Running now. Pass 2 of 26.');
    expect(wrap).not.toHaveBeenCalled();
    view.fitPane();
    expect(drawAgain).not.toHaveBeenCalled();
    leaf.shown = true;
    view.fitPane();
    expect(drawAgain).toHaveBeenCalledOnce();
    expect(view.previewFit).toBe('');
});
