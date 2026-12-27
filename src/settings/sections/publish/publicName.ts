/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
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
import { bookPublishTitle } from '../../../publishing/activeBookNotes';
import type RadialTimelinePlugin from '../../../main';
import { requestDescriptionChange } from '../../../communityShare/bookDescription';
import { requestTitleChange } from '../../../communityShare/bookTitle';
import { sendPublicTitle } from '../../../communityShare/bookRecognition';
import { communityBookFor, communityShareErrorText, scheduleCommunityProjectSync } from '../../../communityShare/communityShareClient';
import { communityBookPageUrl } from '../../../communityShare/communityMailbox';
import { t } from '../../../i18n';
import type { BookProfile } from '../../../types/settings';
import { setAccessibleLabel } from '../../../utils/domTooltip';
import { publicBookTitle } from '../../../utils/publicBookTitle';

/** What the Community line under Title says. */
export type PublicNameLine =
    | { kind: 'none' }
    | { kind: 'same'; projectId: string }
    | { kind: 'differs'; projectId: string; communityTitle: string; vaultTitle: string };

/** Compare this vault's public name with the one Community showed at the last book-list sync. */
export function publicNameLine(book: Pick<BookProfile, 'title' | 'publicLabel'>, publishTitle: string | undefined, community: { projectId: string; title: string } | undefined): PublicNameLine {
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

/** Per book: the name on its way to Community, or why the last send failed. */
export type NameSendState = { kind: 'sending'; title: string } | { kind: 'failed'; reason: string };

const sendStates = new Map<string, NameSendState>();
/** Per book: draw its Community line again in place. The latest render sets it. */
const lineRedraws = new Map<string, () => void>();

/** Where the latest send of this book's name stands, if one is on its way or failed. */
export function nameSendState(bookId: string): NameSendState | undefined {
    return sendStates.get(bookId);
}

/**
 * Send this name for the book now. Book-list syncs run one at a time
 * (syncCommunityProjects), so this one follows any sync before it. The line
 * says it is sending; then it is drawn from Community's answer, or says why
 * the send failed and offers Send again.
 */
async function sendName(plugin: RadialTimelinePlugin, book: BookProfile, title: string): Promise<boolean> {
    sendStates.set(book.id, { kind: 'sending', title });
    lineRedraws.get(book.id)?.();
    let sent = false;
    try {
        await sendPublicTitle(plugin, book.id, title);
        sendStates.delete(book.id);
        sent = true;
    } catch (error) {
        sendStates.set(book.id, { kind: 'failed', reason: communityShareErrorText(error, t('ui.communityShareSection.titleNotSynced')) });
    }
    lineRedraws.get(book.id)?.();
    return sent;
}

/**
 * A new Title was written to the book's Book Details note, or it was cleared.
 * The Title is the book's public name. With no Title, the name is an old Public
 * label, else the Books name (publicBookTitle).
 *
 * Once Obsidian has read the note again, a book Community lists for this
 * connection gets its new name at once, as Send does: the author chose it.
 * Asked sooner, the name is not yet the book's, and the request is dropped as
 * stale (hasTitleChange). Any other book asks for the name at its next
 * book-list sync.
 *
 * `onReread` runs once the note is read again, before anything is sent. Use as
 * Title forgets the old label there: dropped sooner, a sync in the gap would
 * name the book by its Books name.
 */
export async function publishTitleSaved(plugin: RadialTimelinePlugin, book: BookProfile, file: TFile, title: string | null, onReread?: () => Promise<void>): Promise<void> {
    const name = publicBookTitle(book, title ?? undefined);
    const listed = communityBookFor(plugin, book.id) !== undefined;
    // A new save replaces whatever the last send left on the line.
    if (listed) sendStates.set(book.id, { kind: 'sending', title: name });
    else sendStates.delete(book.id);
    await whenNoteReread(plugin, file.path);
    await onReread?.();
    if (listed && communityBookFor(plugin, book.id)) {
        await sendName(plugin, book, name);
        return;
    }
    sendStates.delete(book.id);
    requestTitleChange(plugin, book, name);
    void scheduleCommunityProjectSync(plugin);
    lineRedraws.get(book.id)?.();
}

/** One drawing of the Community line, into its own element. */
function drawPublicNameLine(slot: HTMLElement, plugin: RadialTimelinePlugin, book: BookProfile, publishTitle: string | undefined): void {
    slot.empty();
    const line = publicNameLine(book, publishTitle, communityBookFor(plugin, book.id));
    if (line.kind === 'none') return;
    const state = sendStates.get(book.id);
    const row = slot.createDiv({ cls: 'ert-bookmeta-community' });
    row.createSpan({
        cls: 'ert-bookmeta-community__text',
        text: state?.kind === 'sending'
            ? t('ui.publishSection.communitySending', { title: state.title })
            : state?.kind === 'failed'
                ? t('ui.publishSection.communitySendFailed', { reason: state.reason })
                : line.kind === 'same'
                    ? t('ui.publishSection.communityShowsSame')
                    : t('ui.publishSection.communityShowsOther', { title: line.communityTitle }),
    });
    if (line.kind === 'differs' && state?.kind !== 'sending') {
        const send = new ButtonComponent(row).setButtonText(t('ui.publishSection.communitySendName', { title: line.vaultTitle }));
        send.buttonEl.addClass('ert-bookmeta-community__send');
        send.onClick(async () => {
            if (await sendName(plugin, book, line.vaultTitle)) {
                new Notice(t('ui.publishSection.communityNameSent', { title: line.vaultTitle }));
            }
        });
    }
    const link = row.createEl('a', {
        cls: 'ert-bookmeta-community__link',
        text: t('ui.publishSection.communityOpenBook'),
        href: communityBookPageUrl(line.projectId),
        attr: { target: '_blank', rel: 'noopener' },
    });
    link.addEventListener('click', evt => evt.stopPropagation()); // SAFE: direct addEventListener; the link goes with its line when the line is drawn again
}

/**
 * The Community line under Title, in its own element. A send draws only this
 * element again, so the fields around it, and what the author is typing in
 * them, are left alone. Draws nothing for a book Community hasn't listed.
 */
export function renderPublicNameLine(host: HTMLElement, plugin: RadialTimelinePlugin, book: BookProfile, publishTitle: string | undefined): void {
    const slot = host.createDiv({ cls: 'ert-bookmeta-community-slot' });
    const redraw = () => {
        if (!slot.isConnected) {
            if (lineRedraws.get(book.id) === redraw) lineRedraws.delete(book.id);
            return;
        }
        // The note has been read again by now: its Title is current.
        drawPublicNameLine(slot, plugin, book, bookPublishTitle(plugin, book));
    };
    lineRedraws.set(book.id, redraw);
    drawPublicNameLine(slot, plugin, book, publishTitle);
}

/** Per book: where the cursor was when the Description was drawn again while the author typed. */
const descriptionCursors = new Map<string, { start: number; end: number; at: number }>();
/** A redraw puts the cursor back only this soon after; a later drawing is a new visit. */
const CURSOR_KEPT_MS = 2000;

/** Settings closed: the next visit starts with no box focused. */
export function forgetDescriptionCursors(): void {
    descriptionCursors.clear();
}

/**
 * The Description: saved on the book, sent with the book list. It saves when
 * the author leaves the box, and also when the panel around it goes away:
 * Publish drawn again (after a Title save, say) or Settings closed. If the
 * author was typing, the box drawn again takes focus back with the cursor
 * where it was. Only the book list reads the Description, so a save redraws
 * no panel: the box the author moved to keeps its focus.
 */
export function renderDescriptionField(host: HTMLElement, scope: Component, plugin: RadialTimelinePlugin, book: BookProfile): void {
    const label = t('ui.publishSection.descriptionName', { book: book.title });
    new Setting(host)
        .setName(label)
        .setDesc(t('ui.publishSection.descriptionDesc'))
        .setClass('ert-bookmeta-primary-field')
        .addTextArea(text => {
            const input = text.inputEl;
            setAccessibleLabel(input, label);
            const { id, sourceFolder } = book;
            let warned = false;
            let original = book.publicDescription?.trim() || undefined;
            text.setValue(original ?? '');
            input.addClass('ert-input--full', 'ert-bookmeta-description');
            input.rows = 3;
            const save = () => {
                const next = text.getValue().trim() || undefined;
                // A redraw or switching books can unload a field after the settings
                // object was replaced. Only save edits to the book shown here.
                if (next === original) return;
                const current = plugin.settings.books?.find(candidate => candidate.id === id);
                if (!current || current.sourceFolder !== sourceFolder || (current.publicDescription?.trim() || undefined) !== original) {
                    if (!warned) new Notice(t('ui.communityShareSection.bookTitleChanged'));
                    warned = true;
                    return;
                }
                original = next;
                current.publicDescription = next;
                requestDescriptionChange(plugin, current);
                void plugin.saveSettings().then(() => scheduleCommunityProjectSync(plugin));
            };
            scope.registerDomEvent(input, 'blur', save);
            scope.register(() => {
                if (input.ownerDocument.activeElement === input) {
                    descriptionCursors.set(book.id, { start: input.selectionStart, end: input.selectionEnd, at: Date.now() });
                }
                save();
            });
            const cursor = descriptionCursors.get(book.id);
            descriptionCursors.delete(book.id);
            if (cursor && Date.now() - cursor.at < CURSOR_KEPT_MS && input.isConnected) {
                input.focus();
                input.setSelectionRange(cursor.start, cursor.end);
            }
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
        .setDesc(t('ui.publishSection.legacyLabelDesc', { label }))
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
