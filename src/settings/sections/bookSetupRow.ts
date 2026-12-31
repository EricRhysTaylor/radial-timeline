import { Setting as Settings } from 'obsidian';
import { t } from '../../i18n';
import type RadialTimelinePlugin from '../../main';
import { confirmWithErtModal } from '../../modals/ErtConfirmModal';
import type { BookProfile, BookSetup } from '../../types/settings';
import { setupSameInAllBooks, useSetupInAllBooks } from '../../utils/bookSetup';
import { IMPACT_FULL } from '../SettingImpact';

/**
 * Names the book that the acts or ring colors below belong to, and copies them
 * to every other book after a question. Shown only in a vault with two books or
 * more. Returns the step that brings it up to date after a change below it.
 */
export function renderBookSetupRow(
    container: HTMLElement,
    plugin: RadialTimelinePlugin,
    book: BookProfile | null | undefined,
    kind: 'acts' | 'colors'
): () => void {
    if (!book || plugin.settings.books.length < 2) return () => {};
    const parts: Array<keyof BookSetup> = kind === 'acts' ? ['actCount', 'actLabelsRaw'] : ['subplotColors'];
    const same = (): boolean => setupSameInAllBooks(plugin.settings, book.id, parts);
    const row = new Settings(container).setName(t('ui.bookSetup.forBook', { book: book.title }));
    let useButton: HTMLElement | undefined;
    row.addButton(button => {
        useButton = button.buttonEl;
        button.setButtonText(t('ui.bookSetup.useInAll')).onClick(async () => {
            const confirmed = await confirmWithErtModal(plugin.app, {
                title: t(kind === 'acts' ? 'ui.bookSetup.actsTitle' : 'ui.bookSetup.colorsTitle'),
                message: t(kind === 'acts' ? 'ui.bookSetup.actsMessage' : 'ui.bookSetup.colorsMessage', { book: book.title }),
                confirmText: t('ui.bookSetup.useInAll'),
                cancelText: t('common.cancel'),
            });
            if (!confirmed) return;
            useSetupInAllBooks(plugin.settings, book.id, parts);
            await plugin.saveSettings();
            plugin.setCSSColorVariables();
            plugin.onSettingChanged(IMPACT_FULL);
            update();
        });
    });
    const update = (): void => {
        const matches = same();
        row.setDesc(t(kind === 'acts'
            ? matches ? 'ui.bookSetup.actsSame' : 'ui.bookSetup.actsOwn'
            : matches ? 'ui.bookSetup.colorsSame' : 'ui.bookSetup.colorsOwn'));
        useButton?.toggleClass('ert-hidden', matches);
    };
    update();
    return update;
}
