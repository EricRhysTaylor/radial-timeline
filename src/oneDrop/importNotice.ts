import { ButtonComponent, Notice } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { currentBook, sameBook } from '../manuscriptReview/inspect';
import { openManuscriptReview } from '../manuscriptReview/Review';
import { noticeFragment } from '../utils/noticeFragment';

/** A shortcut in the existing confirmation. Never follow a stale notice into another book. */
export function importNotice(plugin: RadialTimelinePlugin, folder: string, message: string): void {
    const book = currentBook(plugin);
    if (!book || book.folder !== folder) {
        new Notice(message);
        return;
    }
    const fragment = noticeFragment();
    fragment.createDiv({ text: message });
    const button = new ButtonComponent(fragment.createDiv({ cls: 'ert-one-drop-notice' }))
        .setButtonText(t('ui.savedReview.openReview'));
    const notice = new Notice(fragment, 12000);
    button.onClick(() => {
        notice.hide();
        if (!sameBook(plugin, book)) {
            new Notice(t('ui.savedReview.switched'));
            return;
        }
        void openManuscriptReview(plugin);
    });
}
