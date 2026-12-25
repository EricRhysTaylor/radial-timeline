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
 *   - the row for an old Public label: use it as the Title, or keep the Title instead.
 */

import { ButtonComponent, Notice, Setting, type Component, type TFile } from 'obsidian';
import { bookPublishTitle, readBookDetails } from '../../../publishing/activeBookNotes';
import type RadialTimelinePlugin from '../../../main';
import { requestDescriptionChange } from '../../../communityShare/bookDescription';
import { bookWithLabel, forgetLabel, requestTitleChange, type LabelChoice } from '../../../communityShare/bookTitle';
import { sendPublicTitle } from '../../../communityShare/bookRecognition';
import { communityBookFor, communityShareErrorText, scheduleCommunityProjectSync, timelineHeldNote } from '../../../communityShare/communityShareClient';
import { communityBookPageUrl } from '../../../communityShare/communityMailbox';
import { expectsBookListSync, normalizeCommunityShareSettings } from '../../../communityShare/communityShareSettings';
import { t } from '../../../i18n';
import type { BookProfile } from '../../../types/settings';
import { confirmWithErtModal } from '../../../modals/ErtConfirmModal';
import { isPathInFolderScope } from '../../../utils/pathScope';
import { setAccessibleLabel } from '../../../utils/domTooltip';
import { labelUnsettled, labelWithoutTitle, ownPublicName, readerName, titleBehindLabel } from '../../../utils/publicBookTitle';

/** What the Community line under Title says. */
export type PublicNameLine =
    | { kind: 'none' }
    | { kind: 'same'; projectId: string }
    | { kind: 'differs'; projectId: string; communityTitle: string; /** Unset when this vault has no name of its own for the book: nothing to send. */ vaultTitle?: string };

/** Compare this vault's public name with the one Community showed at the last book-list sync. */
export function publicNameLine(book: Pick<BookProfile, 'title' | 'publicLabel'>, publishTitle: string | undefined, community: { projectId: string; title: string } | undefined): PublicNameLine {
    if (!community) return { kind: 'none' };
    const vaultTitle = ownPublicName(book, publishTitle);
    // Not chosen yet, the label may still be the name Community shows.
    const shown = vaultTitle ?? titleBehindLabel(book, publishTitle) ?? labelWithoutTitle(book, publishTitle);
    return community.title === shown
        ? { kind: 'same', projectId: community.projectId }
        : { kind: 'differs', projectId: community.projectId, communityTitle: community.title, ...(vaultTitle ? { vaultTitle } : {}) };
}

/**
 * The old Public label to offer as Title: while it differs from the Title and
 * Community (`shown`, if known) doesn't show that Title already. With no Title,
 * only a label that is a name, and not just the Books name Community has.
 */
export function legacyLabelToOffer(book: Pick<BookProfile, 'title' | 'publicLabel'>, publishTitle: string | undefined, shown?: string): string | undefined {
    const label = book.publicLabel?.trim();
    if (!label || !labelUnsettled(book, publishTitle)) return undefined;
    const title = titleBehindLabel(book, publishTitle);
    if (title) return title === shown ? undefined : label;
    if (!readerName(label)) return undefined;
    return labelWithoutTitle(book, publishTitle) && label === book.title && (shown === undefined || shown === label) ? undefined : label;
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
async function sendName(plugin: RadialTimelinePlugin, book: BookProfile, title: string, overLabel?: LabelChoice): Promise<boolean> {
    sendStates.set(book.id, { kind: 'sending', title });
    lineRedraws.get(book.id)?.();
    let sent = false;
    try {
        await sendPublicTitle(plugin, book.id, title, overLabel);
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
 * The Title is the book's public name, unless an old Public label differs from
 * it: then the author hasn't chosen, and nothing is sent. With neither, it is
 * the Books name (ownPublicName).
 *
 * Once Obsidian has read the note again, a book Community lists for this
 * connection gets its new name at once, as Send does: the author chose it.
 * Asked sooner, the name is not yet the book's, and the request is dropped as
 * stale (hasTitleChange). Any other book asks for the name at its next
 * book-list sync.
 *
 * `settleLabel` is Use as Title: it forgets the old label once the note is read
 * again, before anything is sent, and says whether it could.
 */
export async function publishTitleSaved(plugin: RadialTimelinePlugin, book: BookProfile, file: TFile, title: string | null, settleLabel?: () => Promise<boolean>): Promise<void> {
    const name = settleLabel ? readerName(title ?? undefined) : ownPublicName(book, title ?? undefined);
    if (!name) {
        await whenNoteReread(plugin, file.path);
        lineRedraws.get(book.id)?.();
        return;
    }
    const listed = communityBookFor(plugin, book.id) !== undefined;
    // A new save replaces whatever the last send left on the line.
    if (listed) sendStates.set(book.id, { kind: 'sending', title: name });
    else sendStates.delete(book.id);
    await whenNoteReread(plugin, file.path);
    if (settleLabel && !(await settleLabel())) {
        sendStates.delete(book.id);
        lineRedraws.get(book.id)?.();
        return;
    }
    if (listed && communityBookFor(plugin, book.id)) {
        await sendName(plugin, book, name);
        return;
    }
    sendStates.delete(book.id);
    requestTitleChange(plugin, book, name);
    void scheduleCommunityProjectSync(plugin);
    lineRedraws.get(book.id)?.();
}

/**
 * The author sends the Title an old Public label was kept in front of. The
 * label is forgotten once Community has that name, not before
 * (syncCommunityProjects), so a send that fails changes nothing.
 */
export function sendTitleBehindLabel(plugin: RadialTimelinePlugin, book: BookProfile, title: string, seen: LabelChoice): Promise<boolean> {
    return sendName(plugin, book, title, seen);
}

/**
 * The author keeps the Title of a book Community hasn't listed here: the label
 * is forgotten, and the name goes as any unlisted book's does, with the next
 * book list. Changes nothing if the book is no longer what the author saw.
 */
export async function keepTitleBehindLabel(plugin: RadialTimelinePlugin, seen: LabelChoice): Promise<void> {
    if (await forgetLabel(plugin, seen, readerName(seen.title))) void scheduleCommunityProjectSync(plugin);
    else new Notice(t('ui.communityShareSection.bookTitleChanged'));
}

/** Ask before the label replaces any Title text in the note, readable or not. True when there is none, or the author agrees. */
export async function mayReplaceTitle(plugin: RadialTimelinePlugin, { title, label }: LabelChoice): Promise<boolean> {
    if (!title) return true;
    return confirmWithErtModal(plugin.app, {
        title: t('ui.publishSection.replaceTitleHeading'),
        message: t('ui.publishSection.replaceTitleBody', { title, label }),
        confirmText: t('ui.publishSection.replaceTitleConfirm'),
        cancelText: t('ui.publishSection.replaceTitleCancel'),
    });
}

/**
 * Whether the label may still go into this note: called inside the write, with
 * the file's own properties. It must be this book's own Book Details note, with
 * the Title the author saw. A note made by this click has only the starter
 * Title, which is no name.
 */
export function labelStillReplaces(plugin: RadialTimelinePlugin, seen: LabelChoice, frontmatter: Record<string, unknown>, path: string): boolean {
    const book = bookWithLabel(plugin, seen);
    const details = readBookDetails(plugin, frontmatter, path);
    if (!book?.sourceFolder || !details || !isPathInFolderScope(path, book.sourceFolder)) return false;
    const { title } = details;
    return seen.path === undefined ? !readerName(title) : path === seen.path && title === seen.title;
}

/** One drawing of the Community line, into its own element. */
function drawPublicNameLine(slot: HTMLElement, plugin: RadialTimelinePlugin, book: BookProfile, publishTitle: string | undefined): void {
    slot.empty();
    const line = publicNameLine(book, publishTitle, communityBookFor(plugin, book.id));
    // The book list leaves this book out for now: the line says why, listed or not.
    const held = expectsBookListSync(normalizeCommunityShareSettings(plugin.settings.communityShare)) ? timelineHeldNote(plugin, book) : null;
    if (line.kind === 'none' && !held) return;
    const state = sendStates.get(book.id);
    const row = slot.createDiv({ cls: 'ert-bookmeta-community' });
    row.createSpan({
        cls: 'ert-bookmeta-community__text',
        text: state?.kind === 'sending'
            ? t('ui.publishSection.communitySending', { title: state.title })
            : state?.kind === 'failed'
                ? t('ui.publishSection.communitySendFailed', { reason: state.reason })
                : held ?? (line.kind === 'differs'
                    ? t('ui.publishSection.communityShowsOther', { title: line.communityTitle })
                    : t('ui.publishSection.communityShowsSame')),
    });
    if (line.kind === 'none') return;
    if (line.kind === 'differs' && line.vaultTitle && !held && state?.kind !== 'sending') {
        const { vaultTitle } = line;
        const send = new ButtonComponent(row).setButtonText(t('ui.publishSection.communitySendName', { title: vaultTitle }));
        send.buttonEl.addClass('ert-bookmeta-community__send');
        send.onClick(async () => {
            if (await sendName(plugin, book, vaultTitle)) {
                new Notice(t('ui.publishSection.communityNameSent', { title: vaultTitle }));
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
 * The row for an old Public label. `useAsTitle` writes the label to the Book
 * Details note; nothing is written until the author clicks, and a different
 * Title is replaced only after a question. When the label is kept in front of
 * a different Title, the author can keep that Title instead: Send for a book
 * Community lists, Keep the Title for any other. `redraw` then draws the panel
 * again. A label that is no name ("Untitled Manuscript") is not offered as Title.
 * Each button carries the label, Title and note drawn here (LabelChoice), and
 * changes nothing if any of them is no longer the same.
 */
export function renderLegacyLabelRow(host: HTMLElement, plugin: RadialTimelinePlugin, book: BookProfile, note: { title?: string; path?: string }, useAsTitle: (seen: LabelChoice) => Promise<void>, redraw: () => void): void {
    const publishTitle = note.title?.trim() || undefined;
    const label = legacyLabelToOffer(book, publishTitle, communityBookFor(plugin, book.id)?.title);
    if (!label) return;
    const seen: LabelChoice = { bookId: book.id, label, title: publishTitle, path: note.path };
    const row = new Setting(host)
        .setName(t('ui.publishSection.legacyLabelName', { label }))
        .setClass('ert-bookmeta-legacy-label');
    const title = titleBehindLabel(book, publishTitle);
    // The description says the label is no longer shown, so it is left out while the label is still the name.
    if (labelWithoutTitle(book, publishTitle)) row.setDesc(t('ui.publishSection.legacyLabelDesc', { label }));
    if (title && communityBookFor(plugin, book.id)) {
        row.addButton(button => button
            .setButtonText(t('ui.publishSection.communitySendName', { title }))
            .onClick(async () => {
                button.setDisabled(true);
                const sent = await sendTitleBehindLabel(plugin, book, title, seen);
                redraw();
                if (sent) new Notice(t('ui.publishSection.communityNameSent', { title }));
            }));
    } else if (title) {
        row.addButton(button => button
            .setButtonText(t('ui.publishSection.legacyLabelKeepTitle'))
            .onClick(async () => {
                button.setDisabled(true);
                await keepTitleBehindLabel(plugin, seen);
                redraw();
            }));
    }
    if (!readerName(label)) return;
    row.addButton(button => button
        .setButtonText(t('ui.publishSection.legacyLabelUse'))
        .setCta()
        .onClick(async () => {
            button.setDisabled(true);
            if (await mayReplaceTitle(plugin, seen)) await useAsTitle(seen);
            else redraw();
        }));
}
