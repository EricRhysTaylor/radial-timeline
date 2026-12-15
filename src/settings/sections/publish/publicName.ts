/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/**
 * Settings → Publish → Book details is where a book's public name and
 * Description are set (Decision 2026-12-14, "One home for a book's public
 * name"). This file holds what Publish adds for Community:
 *   - the line under Title that says what Community shows, with a way to send
 *     this vault's name and a link to the book on Community;
 *   - the Description;
 *   - the one-time row that offers an old Public label as the Title.
 */

import { ButtonComponent, Notice, Setting, type Component, type TFile } from 'obsidian';
import type RadialTimelinePlugin from '../../../main';
import { requestTitleChange } from '../../../communityShare/bookTitle';
import { sendPublicTitle } from '../../../communityShare/bookRecognition';
import { communityBookFor, communityShareErrorText, scheduleCommunityProjectSync, syncCommunityProjectsIfConnected } from '../../../communityShare/communityShareClient';
import { communityBookPageUrl } from '../../../communityShare/communityMailbox';
import { t } from '../../../i18n';
import type { BookProfile } from '../../../types/settings';
import { publicBookTitle } from '../../../utils/publicBookTitle';

/** What the Community line under Title says. */
export type PublicNameLine =
    | { kind: 'none' }
    | { kind: 'same'; projectId: string }
    | { kind: 'differs'; projectId: string; communityTitle: string; vaultTitle: string };

/** Compare this vault's public name with the one Community showed at the last book-list sync. */
export function publicNameLine(book: Pick<BookProfile, 'title'>, publishTitle: string | undefined, community: { projectId: string; title: string } | undefined): PublicNameLine {
    if (!community) return { kind: 'none' };
    const vaultTitle = publicBookTitle(book, publishTitle);
    return community.title === vaultTitle
        ? { kind: 'same', projectId: community.projectId }
        : { kind: 'differs', projectId: community.projectId, communityTitle: community.title, vaultTitle };
}

/** The old Public label to offer as Title: set, not the Books name, and no Title yet. */
export function legacyLabelToOffer(book: Pick<BookProfile, 'title' | 'publicLabel'>, publishTitle: string | undefined): string | undefined {
    const label = book.publicLabel?.trim();
    if (!label || publishTitle?.trim() || label === book.title) return undefined;
    return label;
}

/**
 * Resolve once Obsidian has read the Book Details note again after a write,
 * so the next book-list sync reads the new Title. Gives up after `ms`.
 */
function whenNoteReread(plugin: RadialTimelinePlugin, path: string, ms = 3000): Promise<void> {
    return new Promise(resolve => {
        const cache = plugin.app.metadataCache;
        let done = false;
        const finish = () => {
            if (done) return;
            done = true;
            cache.offref(ref);
            window.clearTimeout(timer);
            resolve();
        };
        const ref = cache.on('changed', file => { if (file.path === path) finish(); });
        const timer = window.setTimeout(finish, ms);
    });
}

/** Books whose new Title is on its way to Community: their line shows no Send. */
const titleSaves = new Set<string>();

/** Whether a Title saved for this book is still on its way to Community. */
export function titleSaveWaiting(bookId: string): boolean {
    return titleSaves.has(bookId);
}

/**
 * A new Title was written to the book's Book Details note. Once Obsidian has
 * read the note again, ask Community to take the new public name and send the
 * book list at once, as Send does: the author chose this name. Asked sooner,
 * the request names a title the book doesn't have yet, and is dropped as stale
 * (hasTitleChange). Until the sync ends the Community line says it is sending
 * and offers no Send; `redraw` then draws it from Community's answer.
 */
export async function publishTitleSaved(plugin: RadialTimelinePlugin, book: BookProfile, file: TFile, title: string | null, redraw?: () => void): Promise<void> {
    titleSaves.add(book.id);
    try {
        await whenNoteReread(plugin, file.path);
        requestTitleChange(plugin, book, publicBookTitle(book, title ?? undefined));
        await syncCommunityProjectsIfConnected(plugin);
    } finally {
        titleSaves.delete(book.id);
        redraw?.();
    }
}

/** The Community line under Title. Draws nothing for a book Community hasn't listed. */
export function renderPublicNameLine(host: HTMLElement, scope: Component, plugin: RadialTimelinePlugin, book: BookProfile, publishTitle: string | undefined, redraw: () => void): void {
    const line = publicNameLine(book, publishTitle, communityBookFor(plugin, book.id));
    if (line.kind === 'none') return;
    const row = host.createDiv({ cls: 'ert-bookmeta-community' });
    const sending = titleSaveWaiting(book.id);
    row.createSpan({
        cls: 'ert-bookmeta-community__text',
        text: sending
            ? t('ui.publishSection.communitySending', { title: publicBookTitle(book, publishTitle) })
            : line.kind === 'same'
                ? t('ui.publishSection.communityShowsSame')
                : t('ui.publishSection.communityShowsOther', { title: line.communityTitle }),
    });
    if (line.kind === 'differs' && !sending) {
        const send = new ButtonComponent(row).setButtonText(t('ui.publishSection.communitySendName', { title: line.vaultTitle }));
        send.buttonEl.addClass('ert-bookmeta-community__send');
        send.onClick(async () => {
            send.setDisabled(true);
            try {
                await sendPublicTitle(plugin, book.id, line.vaultTitle);
                new Notice(t('ui.publishSection.communityNameSent', { title: line.vaultTitle }));
            } catch (error) {
                new Notice(communityShareErrorText(error, t('ui.communityShareSection.titleNotSynced')));
            }
            redraw();
        });
    }
    const link = row.createEl('a', {
        cls: 'ert-bookmeta-community__link',
        text: t('ui.publishSection.communityOpenBook'),
        href: communityBookPageUrl(line.projectId),
        attr: { target: '_blank', rel: 'noopener' },
    });
    scope.registerDomEvent(link, 'click', evt => evt.stopPropagation());
}

/** The Description: saved on the book, sent with the book list. */
export function renderDescriptionField(host: HTMLElement, scope: Component, plugin: RadialTimelinePlugin, book: BookProfile): void {
    new Setting(host)
        .setName(t('ui.publishSection.descriptionName'))
        .setDesc(t('ui.publishSection.descriptionDesc'))
        .addTextArea(text => {
            text.setValue(book.publicDescription ?? ''); // SAFE: a book with no Description opens empty
            text.inputEl.addClass('ert-input--full', 'ert-bookmeta-description');
            text.inputEl.rows = 3;
            scope.registerDomEvent(text.inputEl, 'blur', () => {
                const next = text.getValue().trim() || undefined;
                if (next === book.publicDescription) return;
                book.publicDescription = next;
                void plugin.persistBookSettings().then(() => scheduleCommunityProjectSync(plugin));
            });
        });
}

/**
 * The one-time offer of an old Public label as Title. `useAsTitle` writes the
 * label to the Book Details note; nothing is written until the author clicks.
 */
export function renderLegacyLabelRow(host: HTMLElement, book: BookProfile, publishTitle: string | undefined, useAsTitle: (label: string) => Promise<void>): void {
    const label = legacyLabelToOffer(book, publishTitle);
    if (!label) return;
    new Setting(host)
        .setName(t('ui.publishSection.legacyLabelName', { label }))
        .setDesc(t('ui.publishSection.legacyLabelDesc', { book: book.title }))
        .setClass('ert-bookmeta-legacy-label')
        .addButton(button => button
            .setButtonText(t('ui.publishSection.legacyLabelUse'))
            .setCta()
            .onClick(async () => {
                button.setDisabled(true);
                await useAsTitle(label);
            }));
}

/** After the label became the Title: the label is no longer kept. */
export async function forgetLegacyLabel(plugin: RadialTimelinePlugin, book: BookProfile): Promise<void> {
    delete book.publicLabel;
    await plugin.persistBookSettings();
}
