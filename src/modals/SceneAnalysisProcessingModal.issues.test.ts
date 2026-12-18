import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { FakeElement } from '../../tests/mocks/fakeDom';
import { renderIssueText, SceneAnalysisProcessingModal, splitIssueMessage } from './SceneAnalysisProcessingModal';
import { t } from '../i18n';
import { buildDefaultAiSettings } from '../ai/settings/aiSettings';

const SCENE_PATH = '04 The Valley of Fear/15 Epilogue.md';
const TIME_LIMIT_DETAIL = 'The Local model did not answer within Time limit per answer. A large or reasoning model can take many minutes. Raise Time limit per answer in Settings → AI → Local LLM Configuration, or try a smaller model.';
const fatalMessage = (): string => t('sceneAnalysis.pipeline.errors.fatalScene', { num: '15', path: SCENE_PATH, detail: TIME_LIMIT_DETAIL });

/** The live error list needs the two class helpers Obsidian adds to elements. */
class ListElement extends FakeElement {
    hasClass(name: string): boolean { return this.classList.contains(name); }
    removeClass(name: string): void { this.classList.remove(name); }
}

/** The modal's content: the summary looks for old boxes to remove before it draws. */
class ContentElement extends FakeElement {
    querySelectorAll(): FakeElement[] { return []; }
}

/** A processing modal with the parts the error list and the end-of-run box draw into. */
function openModal(provider: 'anthropic' | 'ollama' = 'anthropic', localSummary = false): { modal: SceneAnalysisProcessingModal; list: ListElement; content: ContentElement } {
    const aiSettings = buildDefaultAiSettings();
    aiSettings.provider = provider;
    if (localSummary) aiSettings.featureProfiles = { SummaryRefresh: { provider: 'ollama' } };
    const plugin = { settings: { logApiInteractions: false, aiSettings } } as unknown as RadialTimelinePlugin;
    const modal = new SceneAnalysisProcessingModal({} as App, plugin, async () => 1, vi.fn());
    const list = new ListElement();
    list.classList.add('ert-pulse-error-list', 'ert-hidden');
    const content = new ContentElement();
    Object.assign(modal, { errorListEl: list, contentEl: content, titleEl: new FakeElement() });
    return { modal, list, content };
}

describe('Processing details: an issue shows its scene apart from what went wrong', () => {
    it('splits a fatal error at its first line break, words unchanged', () => {
        const message = fatalMessage();
        const { title, detail } = splitIssueMessage(message);
        expect(title).toBe(`Fatal error while processing scene 15: ${SCENE_PATH}`);
        expect(detail).toBe(TIME_LIMIT_DETAIL);
        expect(`${title}\n${detail}`).toBe(message);
    });

    it('keeps a one-line issue whole', () => {
        const message = t('sceneAnalysis.pipeline.errors.aiProcessingFailed', { num: '15', path: SCENE_PATH });
        expect(splitIssueMessage(message)).toEqual({ title: message, detail: null });
    });

    it('writes the scene line and the detail as two parts', () => {
        const item = new FakeElement();
        renderIssueText(item as unknown as HTMLElement, fatalMessage());
        expect(item.children.map(child => child.cls)).toEqual(['ert-pulse-issue-title', 'ert-pulse-issue-detail']);
        expect(item.children[0].text).toBe(`Fatal error while processing scene 15: ${SCENE_PATH}`);
        expect(item.children[1].text).toBe(TIME_LIMIT_DETAIL);
    });

    it.each(['Timed out.', 'Connection refused.'])('keeps server instructions specific to local runs for %s', message => {
        const cloud = openModal('anthropic');
        const local = openModal('ollama');
        cloud.modal.addError(message);
        local.modal.addError(message);
        expect(cloud.list.find('ert-pulse-error-hint')[0].text).toContain('internet connection');
        expect(local.list.find('ert-pulse-error-hint')[0].text).toContain('local server');
    });

    it('respects a local Summary override while Pulse uses the cloud', () => {
        const { modal, list } = openModal('anthropic', true);
        Object.assign(modal, { taskType: 'synopsis' });
        modal.addError('Timed out.');
        expect(list.find('ert-pulse-error-hint')[0].text).toContain('local server');
    });

    it('the live list under the queue shows the same two parts', () => {
        const { modal, list } = openModal();
        modal.addError(fatalMessage());

        const [item] = list.find('ert-pulse-error-item');
        expect(item.find('ert-pulse-issue-title')[0].text).toBe(`Fatal error while processing scene 15: ${SCENE_PATH}`);
        expect(item.find('ert-pulse-issue-detail')[0].text).toBe(TIME_LIMIT_DETAIL);
    });

    it('a warning in the live list shows its two parts too', () => {
        const { modal, list } = openModal();
        modal.addWarning(`${SCENE_PATH}\nThe summary was empty, so the scene kept its old one.`);

        const [item] = list.find('ert-pulse-warning-item');
        expect(item.find('ert-pulse-issue-title')[0].text).toBe(SCENE_PATH);
        expect(item.find('ert-pulse-issue-detail')[0].text).toBe('The summary was empty, so the scene kept its old one.');
    });

    it('the Processing details box writes each error and warning the same way, with an icon on its count', () => {
        const { modal, content } = openModal();
        modal.addError(fatalMessage());
        modal.addWarning(`${SCENE_PATH}\nThe summary was empty, so the scene kept its old one.`);

        (modal as unknown as { showCompletionSummary(status: string): void }).showCompletionSummary('Done');

        const [box] = content.find('ert-pulse-summary');
        expect(box.find('ert-pulse-summary-title')[0].text).toBe('Processing details');
        const [errorRow] = box.find('ert-pulse-summary-error');
        const [warningRow] = box.find('ert-pulse-summary-warning');
        expect(errorRow.children[0].cls).toBe('ert-pulse-summary-icon');
        expect(warningRow.children[0].cls).toBe('ert-pulse-summary-icon');

        const [errorItem] = box.find('ert-pulse-summary-item-error');
        expect(errorItem.find('ert-pulse-issue-title')[0].text).toBe(`Fatal error while processing scene 15: ${SCENE_PATH}`);
        expect(errorItem.find('ert-pulse-issue-detail')[0].text).toBe(TIME_LIMIT_DETAIL);
        const [warningItem] = box.find('ert-pulse-summary-item-warning');
        expect(warningItem.find('ert-pulse-issue-title')[0].text).toBe(SCENE_PATH);
        expect(warningItem.find('ert-pulse-issue-detail')[0].text).toBe('The summary was empty, so the scene kept its old one.');
    });

    it('the box has padding and space between its parts, in the plugin\'s own colors', () => {
        const css = readFileSync(resolve(__dirname, '../styles/modal.css'), 'utf8');
        const rule = (selector: string): string => {
            const start = css.indexOf(`${selector} {`);
            expect(start, `${selector} has a rule`).toBeGreaterThanOrEqual(0);
            return css.slice(start, css.indexOf('}', start));
        };
        expect(rule('.ert-scene-analysis-modal .ert-pulse-summary')).toMatch(/padding: var\(--ert-pad-md\) var\(--ert-pad-lg\)/);
        expect(rule('.ert-scene-analysis-modal .ert-pulse-summary')).toMatch(/gap: var\(--ert-gap-md\)/);
        expect(rule('.ert-scene-analysis-modal .ert-pulse-summary-item')).toMatch(/border-left: 3px solid var\(--ert-alert-critical-color\)/);
        expect(rule('.ert-scene-analysis-modal .ert-pulse-issue-title')).toMatch(/font-weight: 600/);
        expect(css).toMatch(/\.ert-pulse-warning-item \.ert-pulse-issue-detail \{\s*color: var\(--ert-alert-warning-color\)/);
        const start = css.indexOf('.ert-scene-analysis-modal .ert-pulse-summary {');
        const end = css.indexOf('.ert-pulse-warning-item .ert-pulse-issue-detail {', start);
        expect(end).toBeGreaterThan(start);
        expect(css.slice(start, css.indexOf('}', end))).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    });
});
