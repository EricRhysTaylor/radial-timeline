import { App, Notice } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { INQUIRY_VIEW_TYPE } from './constants';
import { InquiryView } from './InquiryView';
import type { InquiryCurrentCorpusContext } from './types';

export class InquiryService {
    constructor(private app: App, private plugin: RadialTimelinePlugin) {}

    getInquiryViews(): InquiryView[] {
        return this.app.workspace
            .getLeavesOfType(INQUIRY_VIEW_TYPE)
            .map(leaf => leaf.view as unknown)
            .filter((view): view is InquiryView => view instanceof InquiryView);
    }

    getCurrentCorpusContext(): InquiryCurrentCorpusContext | null {
        const view = this.getInquiryViews()[0];
        return view?.getCurrentCorpusContext() ?? null;
    }

    /** Notify all open Inquiry views that AI settings changed. */
    notifyAiSettingsChanged(): void {
        for (const view of this.getInquiryViews()) {
            view.onAiSettingsChanged();
        }
    }

    /** Notify all open Inquiry views that prompt settings changed. */
    notifyPromptSettingsChanged(): void {
        for (const view of this.getInquiryViews()) {
            view.onPromptSettingsChanged();
        }
    }

    /** Notify all open Inquiry views that book settings or order changed. */
    notifyBookSettingsChanged(): void {
        for (const view of this.getInquiryViews()) {
            view.onBookSettingsChanged();
        }
    }

    /** Notify all open Inquiry views that material source/class settings changed. */
    notifySourcesSettingsChanged(): void {
        for (const view of this.getInquiryViews()) {
            view.onSourcesSettingsChanged();
        }
    }

    async activateView(): Promise<void> {
        const leaves = this.app.workspace.getLeavesOfType(INQUIRY_VIEW_TYPE);
        if (leaves.length > 0) {
            await this.app.workspace.revealLeaf(leaves[0]);
            await leaves[0].loadIfDeferred?.();
            return;
        }

        const leaf = this.app.workspace.getLeaf('tab');
        await leaf.setViewState({
            type: INQUIRY_VIEW_TYPE,
            active: true
        });
        await this.app.workspace.revealLeaf(leaf);
        await leaf.loadIfDeferred?.();
    }

    /**
     * Opens Inquiry (or brings it forward) and resolves once the view has
     * finished opening. Rejects if it could not open.
     */
    async openView(): Promise<InquiryView> {
        await this.activateView();
        return this.loadOpenView();
    }

    /**
     * The open Inquiry view, once it has finished opening. A tab Obsidian has
     * not loaded yet (after a restart) is loaded first.
     */
    private async loadOpenView(): Promise<InquiryView> {
        const leaf = this.app.workspace.getLeavesOfType(INQUIRY_VIEW_TYPE)[0];
        if (!leaf) throw new Error('The Inquiry view is not open.');
        await leaf.loadIfDeferred();
        const view = leaf.view;
        if (!(view instanceof InquiryView)) throw new Error('The Inquiry view could not be opened.');
        if (!await view.whenOpened()) throw new Error('The Inquiry view could not be opened.');
        return view;
    }

    /** Opens the Inquiry view with the Ask every question card under the glyph. */
    async openAskEveryQuestion(): Promise<void> {
        await this.activateView();
        let view: InquiryView;
        try {
            view = await this.loadOpenView();
        } catch {
            new Notice(t('inquiry.notice.inquiryViewFailed'));
            return;
        }
        try {
            await view.openAskEveryQuestion();
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            new Notice(t('inquiry.notice.askEveryQuestionFailed', { message }));
        }
    }

    async runOmnibusPass(): Promise<void> {
        if (!this.plugin.settings.enableAiSceneAnalysis) {
            new Notice(t('notices.aiTurnedOff'));
            return;
        }
        await this.activateView();
        let view: InquiryView;
        try {
            view = await this.loadOpenView();
        } catch {
            new Notice(t('inquiry.notice.omnibusViewFailed'));
            return;
        }
        // An error before the Omnibus window opens would otherwise end the
        // command with nothing on screen.
        try {
            await view.runOmnibusPass();
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            new Notice(t('inquiry.notice.omnibusFailed', { message }));
        }
    }
}
