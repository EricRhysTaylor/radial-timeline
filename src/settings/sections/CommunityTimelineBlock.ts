/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/**
 * Settings → Community → Vault → Community, the active book: one compact wheel
 * focal card, one ongoing switch (Keep timeline updated), and collapsible
 * revealed-scene metadata checkboxes. The website holds the truth about the
 * share: whether it is live, whether readers can see it, and which details show.
 * Going live stays a click on the website.
 */

import { Notice, Setting, setIcon } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import {
    CommunityShareError,
    communityShareErrorText,
    fetchTimelineShareStatus,
    setTimelineShareDetails,
    startTimelineSharing,
    stopTimelineSharing,
    timelineHeldNote,
    type TimelineSceneDetail,
    type TimelineShareAnswer,
} from '../../communityShare/communityShareClient';
import { openBookMatchFor } from '../../communityShare/bookRecognition';
import { pluginBookTitle } from '../../communityShare/bookTitle';
import { openBookNameSettings } from '../../services/BookNameLinkService';
import { COMMUNITY_SITE_URL } from '../../communityShare/communityMailbox';
import {
    canShareSceneText,
    canShareTimelineToCommunity,
    normalizeCommunityShareSettings,
    timelineShareFor,
} from '../../communityShare/communityShareSettings';
import { confirmWithErtModal } from '../../modals/ErtConfirmModal';
import { ERT_CLASSES } from '../../ui/classes';
import type { BookProfile, CommunityTimelineShareRecord } from '../../types/settings';
import { t, tCount } from '../../i18n';
import { renderTimelinePreview } from '../../communityShare/timelinePreview';
import type { BookSharingState } from '../../communityShare/sharingState';
import { formatCommunityDate, sharingHistoryRows, updateHeldNote, vaultUpdatesPausedNote } from '../../communityShare/sharingWords';
import { setAccessibleLabel, setTooltip } from '../../utils/domTooltip';

export interface CommunityTimelineBlockProps {
    plugin: RadialTimelinePlugin;
    containerEl: HTMLElement;
    book: BookProfile | undefined;
    rerender: () => void;
    openCoreBooks?: () => void;
    releasedScenes?: number;
}

// The section rerenders on every save, so the website's answer lives here and
// refreshes at most once per TTL, like the website context beside it.
interface TimelineStatusCache {
    key: string;
    fetchedAt: number;
    answer?: TimelineShareAnswer;
    error?: string;
}
let statusCache: TimelineStatusCache | null = null;
let activeStatusRequest: { key: string; epoch: number } | null = null;
let activeMountedKey: string | null = null;
let refreshTimer: number | null = null;
// Bumped whenever a write clears the cache, so a status read that started
// before the write cannot cache its older answer as fresh.
let statusEpoch = 0;
const detailSaves = new Set<string>();
const STATUS_TTL_MS = 60 * 1000;
// Sharing history and scene metadata start folded; an opened panel stays open across rerenders.
let historyOpen = false;
let metadataOpen = false;

const getDetailLabels = (): Array<{ field: TimelineSceneDetail; label: string }> => [
    { field: 'title', label: t('ui.communityShareSection.timelineDetailTitle') },
    { field: 'synopsis', label: t('ui.communityShareSection.timelineDetailSynopsis') },
    { field: 'characters', label: t('ui.communityShareSection.timelineDetailCast') },
    { field: 'povMode', label: t('ui.communityShareSection.timelineDetailPov') },
    { field: 'when', label: t('ui.communityShareSection.timelineDetailWhen') },
];

/**
 * What stands on Community for this book, with who and when: vault updates
 * paused there (by the author or a restore), an update held, the timeline
 * taken offline. Read from `status.sharing`, so it shows before any send is
 * refused.
 */
export function standingBookNotes(sharing: BookSharingState | null | undefined): string[] {
    if (!sharing) return [];
    const notes: string[] = [];
    if (sharing.vaultUpdatesPaused) notes.push(vaultUpdatesPausedNote(sharing.vaultUpdatesPaused));
    if (sharing.updateHeld) notes.push(updateHeldNote(sharing.updateHeld.at));
    const timeline = sharing.timeline;
    if (timeline?.status === 'private' && timeline.changedAt && timeline.side === 'community') {
        notes.push(t('ui.communitySharing.takenOffline', { date: formatCommunityDate(timeline.changedAt) }));
    }
    return notes;
}

/** Sharing history, folded under one line: the newest change and when. */
function renderSharingHistory(block: HTMLElement, sharing: BookSharingState | null | undefined): HTMLDetailsElement | null {
    const rows = sharingHistoryRows(sharing?.history ?? []); // SAFE: an answer from before 2026-11-22 carries no history
    if (!rows.length) return null;
    const details = block.createEl('details', { cls: 'ert-communityPreviewDetails ert-community-history-details' });
    details.open = historyOpen;
    details.addEventListener('toggle', () => { historyOpen = details.open; });
    details.createEl('summary', { text: t('ui.communitySharing.historySummary', { what: rows[0].text, date: formatCommunityDate(rows[0].at) }) });
    const list = details.createEl('ul', { cls: 'ert-community-history' });
    for (const row of rows) list.createEl('li', { text: t('ui.communitySharing.historyRow', { date: formatCommunityDate(row.at), what: row.text }) });
    return details;
}

/** publicTitle: the name Community shows for this book (Publish Title, else the Books name). */
export function shareDescription(
    publicTitle: string,
    record: CommunityTimelineShareRecord | undefined,
    answer: TimelineShareAnswer | undefined
): string {
    if (!answer) return t('ui.communityShareSection.timelineShareChecking');
    if (!record?.enabled) {
        return answer.shared
            ? t('ui.communityShareSection.timelineShareOffExisting')
            : t('ui.communityShareSection.timelineShareOff', { book: publicTitle });
    }
    return answer.share?.status === 'active'
        ? t('ui.communityShareSection.timelineShareLive')
        : t('ui.communityShareSection.timelineSharePrivate');
}

function addNote(setting: Setting, text: string, kind: 'note' | 'sent' | 'warning' = 'note'): void {
    setting.descEl.createDiv({ cls: `${ERT_CLASSES.FIELD_NOTE} ert-community-timeline-${kind}`, text });
}

// The block on screen now. A status read redraws only this block when its
// answer arrives for the mounted book key, never the whole section, and never
// overwrites a newly selected book with a slow response from a previous book.
let mountedRender: { key: string; redraw: () => void } | null = null;

function clearRefreshTimer(): void {
    if (refreshTimer !== null) {
        window.clearTimeout?.(refreshTimer);
        refreshTimer = null;
    }
}

/**
 * Ask the website for this book's status. The block keeps showing the last
 * answer while the read is out, so the timeline and its metadata controls stay
 * on screen; the answer redraws the block alone if the book is still mounted.
 */
function refreshTimelineStatus(plugin: RadialTimelinePlugin, bookId: string, key: string): void {
    if (activeStatusRequest?.key === key && activeStatusRequest.epoch === statusEpoch) return;
    const request = { key, epoch: statusEpoch };
    activeStatusRequest = request;
    const requestedAt = Date.now();
    // A send, detail save, or book switch while this was out makes its answer out of date.
    const staleAnswer = () => activeStatusRequest !== request
        || statusEpoch !== request.epoch
        || (activeMountedKey !== null && activeMountedKey !== key)
        || (statusCache?.key === key && statusCache.fetchedAt >= requestedAt);
    void fetchTimelineShareStatus(plugin, bookId)
        .then(next => {
            if (!staleAnswer()) statusCache = { key, fetchedAt: Date.now(), answer: next };
        })
        .catch((error: unknown) => {
            if (staleAnswer()) return;
            statusCache = {
                key,
                fetchedAt: Date.now(),
                error: communityShareErrorText(error, t('ui.communityShareSection.timelineStatusFailed')),
            };
        })
        .finally(() => {
            if (activeStatusRequest !== request) return;
            activeStatusRequest = null;
            if (mountedRender?.key === key) mountedRender.redraw();
        });
}

// A confirmed match can change the Community project behind the same local book key.
export function forgetTimelineStatus(): void {
    clearRefreshTimer();
    statusCache = null;
    activeStatusRequest = null;
    statusEpoch++;
}

export function renderCommunityTimelineBlock(props: CommunityTimelineBlockProps): void {
    const settings = normalizeCommunityShareSettings(props.plugin.settings.communityShare);
    const mountedKey = props.book ? `${settings.connection.connectionId ?? ''}:${props.book.id}` : ''; // SAFE: before Community connects there is no connection id to key on
    clearRefreshTimer();
    activeMountedKey = mountedKey;
    const block = props.containerEl.createDiv({ cls: `${ERT_CLASSES.STACK} ert-community-timeline-block` });
    const draw = () => {
        clearRefreshTimer();
        block.empty();
        drawCommunityTimelineBlock(props, block);
    };
    mountedRender = {
        key: mountedKey,
        redraw: () => {
            if (block.isConnected && activeMountedKey === mountedKey) draw();
        },
    };
    draw();
}

function drawCommunityTimelineBlock({ plugin, book, rerender, openCoreBooks, releasedScenes }: CommunityTimelineBlockProps, block: HTMLElement): void {
    const settings = normalizeCommunityShareSettings(plugin.settings.communityShare);
    // No book yet: the next step, with no heading over it.
    if (!book) {
        new Setting(block).setDesc(t('ui.communityShareSection.timelineAddBook'));
        return;
    }

    // Active book heading acts as a shortcut to Core → Books (the sole book picker).
    const bookHeader = block.createDiv({ cls: 'ert-community-book-header' });
    bookHeader.createSpan({ cls: 'ert-community-book-header__kicker', text: t('ui.communityShareSection.activeBookKicker') });
    const bookTitle = book.title;
    const bookShortcut = bookHeader.createEl('button', {
        cls: 'ert-community-book-header__shortcut',
        attr: { type: 'button' },
    });
    const bookIcon = bookShortcut.createSpan({ cls: 'ert-community-book-header__icon', attr: { 'aria-hidden': 'true' } });
    setIcon(bookIcon, 'book-open-text');
    bookShortcut.createSpan({ cls: 'ert-community-book-header__title', text: bookTitle });
    const jumpIcon = bookShortcut.createSpan({ cls: 'ert-community-book-header__jump', attr: { 'aria-hidden': 'true' } });
    setIcon(jumpIcon, 'arrow-up-right');
    const switchTip = t('ui.communityShareSection.switchActiveBookTooltip');
    setTooltip(bookShortcut, switchTip);
    setAccessibleLabel(bookShortcut, `${bookTitle} — ${switchTip}`);
    bookShortcut.addEventListener('click', () => { openCoreBooks?.(); });

    if (!openBookMatchFor(plugin, book.id)) {
        // The public name is set in one place, Settings → Publish: this line says it and goes there.
        const name = bookHeader.createEl('button', {
            cls: 'ert-community-book-header__edit',
            attr: { type: 'button' },
            text: t('ui.communityShareSection.publicNameInPublish', { title: pluginBookTitle(plugin, book) }),
        });
        name.onclick = () => { void openBookNameSettings(plugin, book.id); };
    }

    // The section renders this block only while connected at a level that
    // shares timelines, or paused; the policy row says which.
    const canShare = canShareTimelineToCommunity(settings);
    if (!book.sourceFolder?.trim()) {
        new Setting(block).setDesc(t('ui.communityShareSection.timelineNoBook'));
        return;
    }

    const bookId = book.id;
    const record = timelineShareFor(settings, bookId);
    const paused = settings.sharingPaused;
    const key = `${settings.connection.connectionId ?? ''}:${bookId}`; // SAFE: before Community connects there is no connection id to key on
    const cached = statusCache?.key === key ? statusCache : null;
    const stale = !cached || Date.now() - cached.fetchedAt >= STATUS_TTL_MS;
    // A write clears the cache, so an answer kept here is never older than the
    // author's last change; "Website checked" in the focal card says when it was read.
    const answer = cached?.answer;
    const share = answer?.share;
    if (stale) refreshTimelineStatus(plugin, bookId, key);

    // One book, one wheel focal card (rendered above controls when a timeline share exists).
    if (answer?.shared && share) {
        if (!stale && cached) {
            const checkedAt = cached.fetchedAt;
            refreshTimer = window.setTimeout(() => {
                refreshTimer = null;
                if (block.isConnected && activeMountedKey === key && statusCache?.key === key && statusCache.fetchedAt === checkedAt) {
                    refreshTimelineStatus(plugin, bookId, key);
                }
            }, Math.max(1, STATUS_TTL_MS - (Date.now() - checkedAt) + 10));
        }

        const card = block.createDiv({ cls: 'ert-community-wheel-card' });
        const visual = card.createDiv({ cls: 'ert-community-wheel-card__image' });
        if (!answer.preview_document || !renderTimelinePreview(visual, answer.preview_document)) {
            visual.createDiv({ cls: ERT_CLASSES.FIELD_NOTE, text: t('ui.communityShareSection.timelinePreviewUnavailable') });
        }

        const info = card.createDiv({ cls: 'ert-community-wheel-card__text' });
        const available = answer.reader_access === 'available';
        const availability = info.createDiv({
            cls: available ? 'ert-community-availability is-available' : 'ert-community-availability',
        });
        availability.createSpan({ cls: 'ert-community-availability__dot', attr: { 'aria-hidden': 'true' } });
        const accessText = available
            ? t('ui.communityShareSection.timelineReaderAvailable')
            : answer.reader_access === 'unavailable'
                ? t('ui.communityShareSection.timelineReaderUnavailable')
                : t('ui.communityShareSection.timelineReaderUnknown');
        availability.createSpan({ text: accessText });

        info.createDiv({
            cls: 'ert-community-wheel-card__count',
            text: t('ui.communityShareSection.timelineRevealCount', { revealed: share.revealed_count, total: share.scene_count }),
        });

        if (releasedScenes) {
            info.createDiv({ cls: ERT_CLASSES.FIELD_NOTE, text: tCount('releasedScene', releasedScenes) });
        }

        const pubText = share.status === 'active'
            ? t('ui.communityShareSection.timelinePublished')
            : t('ui.communityShareSection.timelineSavedPrivately');
        const metaParts = [pubText];
        if (cached) metaParts.push(t('ui.communityShareSection.timelineCheckedAt', { date: formatCommunityDate(cached.fetchedAt) }));
        info.createDiv({ cls: `${ERT_CLASSES.FIELD_NOTE} ert-community-wheel-card__meta`, text: metaParts.join(' · ') });

        const preview = info.createEl('a', {
            cls: 'ert-community-timeline-preview',
            href: `${COMMUNITY_SITE_URL}/me/timeline/${encodeURIComponent(answer.project_id)}`,
            attr: { target: '_blank', rel: 'noopener' },
        });
        preview.createSpan({ text: t('ui.communityShareSection.timelineViewOnCommunity') });
        const previewIcon = preview.createSpan({ attr: { 'aria-hidden': 'true' } });
        setIcon(previewIcon, 'external-link');
    }

    // Ongoing behavior: the sole toggle switch in the Community workspace.
    const shareRow = new Setting(block)
        .setName(t('ui.communityShareSection.timelineShareName'))
        .setDesc(cached?.error && !answer
            ? t('ui.communityShareSection.timelineStatusUnknown')
            : paused
                ? t('ui.communityShareSection.timelineUpdatesPausedVault')
                : shareDescription(pluginBookTitle(plugin, book), record, answer))
        .addToggle(toggle => {
            toggle.setValue(record?.enabled === true).setDisabled(paused || (!canShare && !record?.enabled));
            toggle.onChange(async next => {
                if (!next) {
                    try {
                        await stopTimelineSharing(plugin, bookId);
                        new Notice(t('ui.communityShareSection.timelineStoppedNotice'));
                    } catch (error) {
                        console.error('Could not stop timeline sharing:', error);
                    }
                    rerender();
                    return;
                }
                const confirmed = await confirmWithErtModal(plugin.app, {
                    title: t('ui.communityShareSection.timelineConfirmTitle'),
                    message: t('ui.communityShareSection.timelineConfirmMessage'),
                    confirmText: t('ui.communityShareSection.timelineConfirmButton'),
                });
                if (!confirmed) {
                    rerender();
                    return;
                }
                toggle.setDisabled(true);
                try {
                    const sent = await startTimelineSharing(plugin, book);
                    statusCache = null; // Re-read the website's filtered preview after the send.
                    statusEpoch++;
                    new Notice(sent.share?.status === 'active'
                        ? t('ui.communityShareSection.timelineUpdatedNotice')
                        : t('ui.communityShareSection.timelineSentNotice'));
                } catch (error) {
                    if (error instanceof CommunityShareError && error.code === 'update_held') {
                        // The first send did not start updates. Re-read the
                        // standing warning immediately, even with the switch off.
                        statusCache = null;
                        statusEpoch++;
                        new Notice(t('ui.communityShareSection.reviewBeforeSync'), 12000);
                    } else {
                        new Notice(communityShareErrorText(error, t('ui.communityShareSection.timelineSendFailed')));
                    }
                }
                rerender();
            });
        });

    if (record?.enabled) addNote(shareRow, t('ui.communityShareSection.timelineStopNote'));
    if (record?.lastSentAt) {
        addNote(shareRow, t('ui.communityShareSection.timelineLastSent', { date: formatCommunityDate(record.lastSentAt) }), 'sent');
    }
    // Background updates skip a book they cannot read whole and record
    // nothing; the reason is read here, while it lasts.
    const held = record?.enabled && !paused ? timelineHeldNote(plugin, book) : null;
    if (held) addNote(shareRow, held, 'warning');
    // A refused send says what the standing note says, so each shows once.
    if (answer?.sharing?.updateHeld) {
        const resolve = new Setting(block).setName(t('ui.communityShareSection.reviewTimeline'))
            .setDesc(t('ui.communityShareSection.reviewBeforeSync'));
        resolve.controlEl.createEl('a', {
            text: t('ui.communityShareSection.reviewTimeline'),
            href: `${COMMUNITY_SITE_URL}/me/share/${encodeURIComponent(answer.project_id)}`,
            attr: { target: '_blank', rel: 'noopener' },
        });
    }
    if (answer?.shared && share && canShareSceneText(settings)) {
        new Setting(block).setName(t('ui.communityShareSection.manuscriptTitle'))
            .setDesc(t('ui.communityShareSection.manuscriptDesc'))
            .addButton(button => button.setButtonText(t('ui.communityShareSection.manuscriptReview')).setDisabled(paused)
                .onClick(async () => {
                    button.setDisabled(true);
                    try {
                        const { sendPrivateManuscript } = await import('../../communityShare/privateManuscript');
                        const count = await sendPrivateManuscript(plugin, book, answer.project_id);
                        if (count !== null) new Notice(t('ui.communityShareSection.manuscriptDone', { count }));
                    } catch (error) {
                        new Notice(communityShareErrorText(error, t('ui.communityShareSection.manuscriptMismatch')), 12000);
                    } finally {
                        button.setDisabled(paused);
                    }
                }));
    }
    const standing = standingBookNotes(answer?.sharing);
    for (const note of standing) addNote(shareRow, note, 'warning');
    if (record?.lastError && !standing.includes(record.lastError)) addNote(shareRow, record.lastError, 'warning');
    if (record?.enabled && cached?.error && cached.error !== record.lastError) addNote(shareRow, cached.error, 'warning');
    if (record?.droppedReveals?.length) {
        addNote(shareRow, t('ui.communityShareSection.timelineRevealsDropped', { scenes: record.droppedReveals.join(', ') }), 'warning');
    }
    if (record?.scenesWithoutStableId) {
        addNote(shareRow, t('ui.communityShareSection.timelineNoStableIds', { count: record.scenesWithoutStableId }), 'warning');
    }

    const historyDetails = renderSharingHistory(block, answer?.sharing);
    if (historyDetails) {
        const historyBtn = shareRow.controlEl.createEl('button', {
            cls: `${ERT_CLASSES.ICON_BTN} ert-community-history-btn`,
            attr: { type: 'button' },
        });
        setIcon(historyBtn, 'history');
        const historyLabel = t('ui.communityShareSection.sharingHistoryButton');
        setTooltip(historyBtn, historyLabel);
        setAccessibleLabel(historyBtn, historyLabel);
        historyBtn.addEventListener('click', () => {
            historyDetails.open = !historyDetails.open;
            historyOpen = historyDetails.open;
        });
        if (shareRow.controlEl.firstChild && shareRow.controlEl.firstChild !== historyBtn) {
            shareRow.controlEl.insertBefore(historyBtn, shareRow.controlEl.firstChild);
        }
    }

    if (!answer?.shared || !share) return;

    // Collapsible scene metadata: readable summary over 5 small checkboxes + separate generic rings checkbox.
    const detailCheckboxes: { input: HTMLInputElement; label: HTMLElement }[] = [];
    /** A checkbox and its label switch off together: the label dims through `is-disabled` (a class, not :has()). */
    const setCheckboxDisabled = ({ input, label }: { input: HTMLInputElement; label: HTMLElement }, disabled: boolean): void => {
        input.disabled = disabled;
        label.toggleClass('is-disabled', disabled);
    };
    const saveDetails = async (details: Parameters<typeof setTimelineShareDetails>[2]): Promise<void> => {
        if (detailSaves.has(key)) return;
        detailSaves.add(key);
        detailCheckboxes.forEach(checkbox => setCheckboxDisabled(checkbox, true));
        try {
            await setTimelineShareDetails(plugin, bookId, details);
            if (statusCache?.key === key) statusCache = null; // A detail change needs a new reader-facing preview.
            statusEpoch++;
        } catch (error) {
            // A lost response does not prove the website rejected the change.
            // Re-read its state before another privacy choice can be made.
            if (statusCache?.key === key) statusCache = null;
            statusEpoch++;
            new Notice(communityShareErrorText(error, t('ui.communityShareSection.timelineDetailsFailed')));
        } finally {
            detailSaves.delete(key);
            rerender();
        }
    };

    const hidden = new Set(share.hidden_scene_fields);
    const labels = getDetailLabels();
    const visibleLabels = labels.filter(({ field }) => !hidden.has(field)).map(({ label }) => label);
    const fieldsSummary = visibleLabels.length > 0
        ? visibleLabels.join(', ')
        : t('ui.communityShareSection.timelineAllDetailsHidden');
    const ringsSummary = share.generic_subplot_names
        ? t('ui.communityShareSection.timelineGenericRingsSummary')
        : t('ui.communityShareSection.timelineOriginalRingsSummary');

    const metadata = block.createEl('details', { cls: 'ert-community-metadata' });
    metadata.open = metadataOpen;
    metadata.addEventListener('toggle', () => { metadataOpen = metadata.open; });

    const summaryEl = metadata.createEl('summary', { cls: 'ert-community-metadata__summary' });
    summaryEl.createSpan({ cls: 'ert-community-metadata__label', text: t('ui.communityShareSection.timelineWhatReadersSee') });
    summaryEl.createSpan({ cls: 'ert-community-metadata__value', text: `${fieldsSummary} · ${ringsSummary}` });

    const body = metadata.createDiv({ cls: `${ERT_CLASSES.STACK} ert-community-metadata__body` });
    const grid = body.createDiv({ cls: 'ert-community-metadata__grid' });
    const controlsDisabled = paused || !canShare || detailSaves.has(key);

    for (const { field, label } of labels) {
        const item = grid.createEl('label', { cls: 'ert-community-checkbox' });
        const input = item.createEl('input', { type: 'checkbox' });
        input.checked = !hidden.has(field);
        item.createSpan({ text: label });
        const checkbox = { input, label: item };
        setCheckboxDisabled(checkbox, controlsDisabled);
        detailCheckboxes.push(checkbox);
        input.addEventListener('change', () => {
            const next = new Set(hidden);
            if (input.checked) next.delete(field);
            else next.add(field);
            void saveDetails({ hiddenSceneFields: [...next] });
        });
    }

    const ringsRow = body.createDiv({ cls: 'ert-community-metadata__rings' });
    const ringsLabel = ringsRow.createEl('label', { cls: 'ert-community-checkbox' });
    const ringsInput = ringsLabel.createEl('input', { type: 'checkbox' });
    ringsInput.checked = share.generic_subplot_names;
    ringsLabel.createSpan({ text: t('ui.communityShareSection.timelineUseGenericRings') });
    const ringsCheckbox = { input: ringsInput, label: ringsLabel };
    setCheckboxDisabled(ringsCheckbox, controlsDisabled);
    detailCheckboxes.push(ringsCheckbox);
    ringsInput.addEventListener('change', () => {
        void saveDetails({ genericSubplotNames: ringsInput.checked });
    });

    body.createDiv({
        cls: `${ERT_CLASSES.FIELD_NOTE} ert-community-metadata__note`,
        text: t('ui.communityShareSection.timelineMetadataNote'),
    });
}
