/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/**
 * Settings → Community → Vault → Community, the active book at Level 4: the
 * scenes asked for on Community, each with Review scene (the Send scene to
 * Community dialog), and the scenes released folded under a disclosure row,
 * each saying when the vault's text has changed since (contract 2026-11-22,
 * "Scene text asked on Community, sent from the vault").
 *
 * Reading these sends no text: a status read and a requests read, each naming
 * the book only. Text leaves only from the dialog's Send scene button.
 */

import { Setting, setIcon } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import { CommunityShareError, fetchSceneReleaseStatus, hiddenSceneNote } from '../../communityShare/communityShareClient';
import { COMMUNITY_SITE_URL } from '../../communityShare/communityMailbox';
import { canShareSceneText, normalizeCommunityShareSettings, timelineShareFor } from '../../communityShare/communityShareSettings';
import { loadSceneTextState, requestedSceneNote, type SceneTextState } from '../../communityShare/sceneReleaseVault';
import type { SceneTextRequest } from '../../communityShare/sceneTextRequests';
import { SceneTextSendModal } from '../../modals/SceneTextSendModal';
import { ERT_CLASSES, ERT_DATA } from '../../ui/classes';
import type { BookProfile, CommunityShareSettings } from '../../types/settings';
import { COMMUNITY_PRIVATE_SCENES_SECTION_KEY } from '../settingsAnchors';
import { formatCommunityDate } from '../../communityShare/sharingWords';
import { t, tCount } from '../../i18n';

export interface CommunitySceneTextBlockProps {
    plugin: RadialTimelinePlugin;
    containerEl: HTMLElement;
    book: BookProfile;
    rerender: () => void;
}

// The section rerenders on every save, so the website's answer lives here and
// refreshes at most once per TTL, like the Timeline block's.
interface SceneTextCache {
    key: string;
    fetchedAt: number;
    state?: SceneTextState;
    error?: string;
}
let stateCache: SceneTextCache | null = null;
let activeRequest: { key: string; epoch: number } | null = null;
let mountedBlock: { key: string; el: HTMLElement; rerender: () => void } | null = null;
// Bumped by forgetSceneTextState: a read that was out when the state was
// forgotten (a Send or Decline landed meanwhile) may hold the request just
// answered, so its answer is dropped rather than cached for a minute.
let stateEpoch = 0;
let releasedOpen = false;
const STATE_TTL_MS = 60 * 1000;

function cacheKey(settings: CommunityShareSettings, book: Pick<BookProfile, 'id'>): string {
    const mode = timelineShareFor(settings, book.id)?.enabled ? 'requests' : 'status';
    return `${settings.connection.connectionId ?? ''}:${book.id}:${mode}`; // SAFE: before Community connects there is no connection id, and nothing is fetched
}

/** Forget the website's answer, so the next render reads it again (after a Send, a Decline, or a link). */
export function forgetSceneTextState(): void {
    stateCache = null;
    stateEpoch += 1;
    activeRequest = null;
}

/** Clear the mounted scene-text block pointer when leaving the active-book workspace. */
export function clearMountedSceneTextBlock(): void {
    mountedBlock = null;
}

/** What Vault → Community's badge and summary count for the active book: known only after the website answered. */
export function knownSceneTextCounts(settings: CommunityShareSettings, book: BookProfile | undefined): { asked?: number; released?: number } {
    if (!book || !canShareSceneText(settings)) return {};
    const state = stateCache?.key === cacheKey(settings, book) ? stateCache.state : undefined;
    if (!state) return {};
    return {
        ...(timelineShareFor(settings, book.id)?.enabled ? { asked: state.requests.length } : {}),
        released: state.status.releases.length,
    };
}

/** Open the Send dialog for one request. Shared with the obsidian://radial-timeline-release link. */
export function openSceneTextRequest(plugin: RadialTimelinePlugin, book: BookProfile, state: SceneTextState, request: SceneTextRequest, onDone: () => void): void {
    new SceneTextSendModal(plugin.app, {
        plugin,
        book,
        request,
        scenePath: requestedSceneNote(state.rows, request)?.path,
        status: state.status,
        onDone,
    }).open();
}

async function loadReleasedScenes(plugin: RadialTimelinePlugin, book: BookProfile): Promise<SceneTextState> {
    const status = await fetchSceneReleaseStatus(plugin, book);
    return {
        status,
        requests: [],
        rows: status.releases.map(release => ({
            state: release.hidden ? 'hidden' : 'released',
            title: release.scene_title,
            release,
        })),
    };
}

export function renderCommunitySceneTextBlock({ plugin, containerEl, book, rerender }: CommunitySceneTextBlockProps): void {
    const settings = normalizeCommunityShareSettings(plugin.settings.communityShare);
    // The section renders this block only at Level 4; while paused nothing is read, and the policy row says so.
    if (!canShareSceneText(settings)) {
        mountedBlock = null;
        return;
    }
    // Keyed so the obsidian://radial-timeline-release link can open Settings here.
    const block = containerEl.createDiv({
        cls: `${ERT_CLASSES.STACK} ert-community-scene-text`,
        attr: { [ERT_DATA.SECTION]: COMMUNITY_PRIVATE_SCENES_SECTION_KEY },
    });
    const updatesEnabled = Boolean(timelineShareFor(settings, book.id)?.enabled);

    const key = cacheKey(settings, book);
    mountedBlock = { key, el: block, rerender };
    const cached = stateCache?.key === key ? stateCache : null;
    const state = cached?.state;
    const sameInflight = activeRequest?.key === key && activeRequest.epoch === stateEpoch;
    if ((!cached || Date.now() - cached.fetchedAt >= STATE_TTL_MS) && !sameInflight) {
        const request = { key, epoch: stateEpoch };
        activeRequest = request;
        const isCurrentMount = () => activeRequest === request
            && request.epoch === stateEpoch
            && mountedBlock?.key === key
            && mountedBlock.el.isConnected !== false;
        // A reconnected vault can have releases on Community with no local update switch.
        // Read only their status until the author enables updates. No vault scan or requests.
        const read = updatesEnabled ? loadSceneTextState(plugin, book) : loadReleasedScenes(plugin, book);
        void read
            .then(next => {
                if (isCurrentMount()) {
                    stateCache = { key, fetchedAt: Date.now(), state: next };
                }
            })
            .catch((error: unknown) => {
                if (!isCurrentMount()) return;
                // With updates off, a book with no card on Community has no releases
                // to show: the advice to turn updates on is the whole answer.
                const noCard = !updatesEnabled && error instanceof CommunityShareError && error.code === 'project_mapping_required';
                stateCache = {
                    key,
                    fetchedAt: Date.now(),
                    error: noCard
                        ? undefined
                        : error instanceof CommunityShareError ? error.message : t('ui.communityShareSection.sceneBodyStatusFailed'),
                };
            })
            .finally(() => {
                // Only the active request for the still-mounted book clears its token and redraws.
                if (activeRequest !== request) return;
                const liveMount = mountedBlock;
                const shouldRedraw = isCurrentMount();
                activeRequest = null;
                if (shouldRedraw && liveMount) liveMount.rerender();
            });
    }
    const changed = (): void => {
        forgetSceneTextState();
        rerender();
    };

    const requests = state?.requests ?? []; // SAFE: before Community has answered, no scenes have been asked for
    const header = block.createDiv({ cls: 'ert-community-scene-text__header' });
    header.createSpan({ cls: 'ert-community-scene-text__title', text: t('ui.communityShareSection.sceneTextHeading') });
    if (requests.length > 0) {
        header.createSpan({ cls: 'ert-community-badge--warn', text: t('ui.communityShareSection.sceneTextAwaitingReview') });
    }

    // Scenes asked for on Community: each opens the Send scene dialog.
    const asked = new Setting(block)
        .setName(t('ui.communityShareSection.requestsName'))
        .setDesc(!updatesEnabled
            ? t('ui.communityShareSection.sceneTextTimelineFirst')
            : state
                ? requests.length ? tCount('sceneAsked', requests.length) : t('ui.communityShareSection.requestsNone')
                : cached?.error ?? t('ui.communityShareSection.timelineShareChecking'));
    asked.settingEl.addClass('ert-community-scene-text__summary');
    // With updates off the advice stays; a failed read of the releases shows under it.
    if (!updatesEnabled && cached?.error) {
        asked.descEl.createDiv({ cls: ERT_CLASSES.FIELD_NOTE, text: cached.error });
    }
    if (state?.status.standing) {
        asked.descEl.createDiv({ cls: ERT_CLASSES.FIELD_NOTE, text: t('ui.communityShareSection.sceneBodyStandingNote') });
    }
    for (const request of requests) {
        const requestRow = new Setting(block)
            .setName(request.scene_title)
            .setDesc(t('ui.communityShareSection.requestAsked', {
                kind: t(request.kind === 'update' ? 'ui.communityShareSection.requestKindUpdate' : 'ui.communityShareSection.requestKindRelease'),
                date: formatCommunityDate(request.asked_at),
            }))
            .addButton(button => button
                .setButtonText(t('ui.communityShareSection.requestReview'))
                .setCta()
                .setDisabled(Boolean(state?.status.standing))
                .onClick(() => {
                    if (!state) return;
                    openSceneTextRequest(plugin, book, state, request, changed);
                }));
        requestRow.settingEl.addClass('ert-community-request');
    }

    if (!state || (!updatesEnabled && !state.status.releases.length)) return;
    // Released scenes: folded disclosure showing count, readers, and whether vault text changed since.
    const released = state.rows.filter(row => row.release);
    const releasedDetails = block.createEl('details', { cls: 'ert-community-released' });
    releasedDetails.open = releasedOpen;
    releasedDetails.addEventListener('toggle', () => { releasedOpen = releasedDetails.open; });

    const releasedSummary = releasedDetails.createEl('summary', { cls: 'ert-community-released__summary' });
    releasedSummary.createSpan({ cls: 'ert-community-released__title', text: t('ui.communityShareSection.releasedName') });
    releasedSummary.createSpan({
        cls: 'ert-community-released__count',
        text: t('ui.communityShareSection.releasedCountShort', { count: state.status.releases.length, limit: state.status.limit }),
    });

    // A reader can be on more than one scene. Only show a book-wide number when it is exact.
    const withReaders = state.status.releases.filter(release => release.readers > 0);
    if (withReaders.length === 1) {
        releasedSummary.createSpan({ cls: ERT_CLASSES.FIELD_NOTE, text: tCount('privateReader', withReaders[0].readers) });
    }

    const releasedBody = releasedDetails.createDiv({ cls: `${ERT_CLASSES.STACK} ert-community-released__body` });
    const releasedRow = new Setting(releasedBody)
        .setName(t('ui.communityShareSection.releasedName'))
        .setDesc(t('ui.communityShareSection.releasedCount', { count: state.status.releases.length, limit: state.status.limit }));
    releasedRow.settingEl.addClass('ert-community-released__header');
    // Without updates nothing in the vault is read, so no release is marked changed or missing.
    if (!updatesEnabled) {
        releasedRow.descEl.createDiv({ cls: ERT_CLASSES.FIELD_NOTE, text: t('ui.communityShareSection.releasedNotCompared') });
    }
    const readersLink = releasedRow.controlEl.createEl('a', {
        cls: 'ert-community-released__link',
        href: `${COMMUNITY_SITE_URL}/me/scenes/${encodeURIComponent(state.status.project_id)}`,
        attr: { target: '_blank', rel: 'noopener' },
    });
    readersLink.createSpan({ text: t('ui.communityShareSection.sceneBodyReadersLink') });
    const linkIcon = readersLink.createSpan({ attr: { 'aria-hidden': 'true' } });
    setIcon(linkIcon, 'external-link');

    for (const row of released) {
        const release = row.release!; // SAFE: filtered to rows with a release above
        const item = new Setting(releasedBody)
            .setName(row.title)
            .setDesc([
                ...(release.readers ? [tCount('privateReader', release.readers)] : []),
                t('ui.communityShareSection.releasedDate', { date: formatCommunityDate(release.updated_at) }),
            ].join(' · '));
        item.settingEl.addClass('ert-community-released__item');
        const note = row.state === 'changed' ? t('ui.communityShareSection.releasedChanged')
            : row.state === 'hidden' ? hiddenSceneNote(release)
                : row.state === 'website' ? t('ui.communityShareSection.releasedNotInVault') : null;
        if (note) item.descEl.createDiv({ cls: `${ERT_CLASSES.FIELD_NOTE} ert-community-timeline-warning`, text: note });
    }
}
