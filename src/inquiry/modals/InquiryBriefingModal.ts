import { App, Modal } from 'obsidian';
import { InquiryBriefingArticle, type InquiryBriefingPayload } from '../briefing/InquiryBriefingArticle';
import { t } from '../../i18n';

/** The full-window briefing article. `onDock` moves the brief it shows into the side panel beside Inquiry. */
export class InquiryBriefingModal extends Modal {
    private article?: InquiryBriefingArticle;

    constructor(
        app: App,
        private payload: InquiryBriefingPayload,
        private readonly onDock: (payload: InquiryBriefingPayload) => void
    ) {
        super(app);
    }

    onOpen(): void {
        const { titleEl, modalEl } = this;
        titleEl.setText('');
        modalEl.addClass('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-briefing-modal', 'ert-briefing-theme-root');
        this.showArticle();
    }

    onClose(): void {
        this.article?.unload();
        this.article = undefined;
    }

    /** Previous and Next swap the article in place and start the new brief at its top. */
    private showArticle(): InquiryBriefingArticle {
        this.article?.unload();
        const { contentEl, modalEl } = this;
        this.article = new InquiryBriefingArticle(this.app, contentEl, this.payload, {
            themeRoot: modalEl,
            afterNavigate: () => this.close(),
            layoutAction: {
                icon: 'panel-right',
                label: t('ui.inquiryBriefingModal.dockBesideInquiry'),
                run: () => {
                    this.close();
                    this.onDock(this.payload);
                }
            },
            showPayload: payload => {
                this.payload = payload;
                const article = this.showArticle();
                modalEl.scrollTop = 0;
                contentEl.scrollTop = 0;
                return article;
            }
        });
        this.article.load();
        return this.article;
    }
}
