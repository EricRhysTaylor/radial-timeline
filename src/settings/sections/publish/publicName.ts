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
 *   - the one-time row for an old Public label: use it as the Title, or, when
 *     the book has a different Title, pick which of the two readers see.
 */

import { ButtonComponent, Notice, Setting, type Component, type TFile } from 'obsidian';
import { bookPublishTitle } from '../../../publishing/activeBookNotes';
import type RadialTimelinePlugin from '../../../main';
import { requestTitleChange } from '../../../communityShare/bookTitle';
import { sendPublicTitle } from '../../../communityShare/bookRecognition';
import { communityBookFor, communityShareErrorText, scheduleCommunityProjectSync } from '../../../communityShare/communityShareClient';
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
export function publicNameLine(book: Pick<BookProfile, 'title' | 'publicLabel'>, publishTitle: string | undefined, community: { projectId: string; title: string } | undefined): PublicNameLine {
    if (!community) return { kind: 'none' };
    const vaultTitle = publicBookTitle(book, publishTitle);
    return community.title === vaultTitle
        ? { kind: 'same', projectId: community.projectId }
        : { kind: 'differs', projectId: community.projectId, communityTitle: community.title, vaultTitle };
}

/**
 * What Publish offers for an old Public label, which names the book until the
 * author picks. With no Title: use the label as Title (nothing to offer for a
 * label that is the Books name). With a different Title: pick one of the two.
 * A label that matches the Title offers nothing: the name is the same.
 */
export type LegacyLabelOffer =
    | { kind: 'use'; label: string }
    | { kind: 'choose'; label: string; title: string };

export function legacyLabelToOffer(book: Pick<BookProfile, 'title' | 'publicLabel'>, publishTitle: string | undefined): LegacyLabelOffer | undefined {
    const label = book.publicLabel?.trim();
    if (!label) return undefined;
    const title = publishTitle?.trim();
    if (title) return label === title ? undefined : { kind: 'choose', label, title };
    return label === book.title ? undefined : { kind: 'use', label };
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
 * The public name is then the Title, else an old Public label, else the Books
 * name (publicBookTitle): clearing a Title never sends a private Books name
 * while a label waits for Use as Title.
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
    new Setting(host)
        .setName(t('ui.publishSection.descriptionName'))
        .setDesc(t('ui.publishSection.descriptionDesc'))
        .addTextArea(text => {
            const input = text.inputEl;
            text.setValue(book.publicDescription ?? ''); // SAFE: a book with no Description opens empty
            input.addClass('ert-input--full', 'ert-bookmeta-description');
            input.rows = 3;
            const save = () => {
                const next = text.getValue().trim() || undefined;
                if (next === book.publicDescription) return;
                book.publicDescription = next;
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
 * The one-time offer for an old Public label. `useAsTitle` writes the label to
 * the Book Details note; `showTitle` forgets the label so the Title is the
 * public name. Nothing is written until the author clicks.
 */
export function renderLegacyLabelRow(
    host: HTMLElement,
    book: BookProfile,
    publishTitle: string | undefined,
    useAsTitle: (label: string) => Promise<void>,
    showTitle: () => Promise<void>,
): void {
    const offer = legacyLabelToOffer(book, publishTitle);
    if (!offer) return;
    const row = new Setting(host).setClass('ert-bookmeta-legacy-label');
    const buttons: ButtonComponent[] = [];
    const add = (text: string, act: () => Promise<void>, cta = false) => row.addButton(button => {
        buttons.push(button);
        button.setButtonText(text).onClick(async () => {
            for (const each of buttons) each.setDisabled(true);
            await act();
        });
        if (cta) button.setCta();
    });
    if (offer.kind === 'use') {
        row.setName(t('ui.publishSection.legacyLabelName', { label: offer.label }))
            .setDesc(t('ui.publishSection.legacyLabelDesc'));
        add(t('ui.publishSection.legacyLabelUse'), () => useAsTitle(offer.label), true);
        return;
    }
    // Two names: neither is the default, so neither button is the call to action.
    row.setName(t('ui.publishSection.legacyLabelChoiceName'))
        .setDesc(t('ui.publishSection.legacyLabelChoiceDesc', { label: offer.label, title: offer.title }));
    add(t('ui.publishSection.legacyLabelChoiceLabel', { label: offer.label }), () => useAsTitle(offer.label));
    add(t('ui.publishSection.legacyLabelChoiceTitle', { title: offer.title }), showTitle);
}

/** After the label became the Title, or the author chose the Title: the label is no longer kept. */
export async function forgetLegacyLabel(plugin: RadialTimelinePlugin, book: BookProfile): Promise<void> {
    delete book.publicLabel;
    await plugin.persistBookSettings();
}

/**
 * The author chose the Title over an old Public label: forget the label, then
 * send the Title as Save does, at once to a book Community lists, else at the
 * next book-list sync.
 */
export async function showTitleOverLabel(plugin: RadialTimelinePlugin, book: BookProfile, title: string): Promise<void> {
    await forgetLegacyLabel(plugin, book);
    const name = publicBookTitle(book, title);
    if (communityBookFor(plugin, book.id)) {
        await sendName(plugin, book, name);
        return;
    }
    requestTitleChange(plugin, book, name);
    void scheduleCommunityProjectSync(plugin);
}
