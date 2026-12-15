/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

import { App, ButtonComponent, Notice, Setting, setIcon } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import {
    COMMUNITY_SHARE_FIELD_KEYS,
    buildCommunityShareModeUpdate,
    canShareTimelineToCommunity,
    deriveCommunityShareMode,
    modeIncludesActivity,
    normalizeCommunityShareSettings,
    sendsDailyActivity,
    type CommunityShareMode
} from '../../communityShare/communityShareSettings';
import {
    CommunityShareError,
    beginCommunitySharing,
    commitCommunityShare,
    syncCommunityProjectsIfConnected,
    disconnectCommunityShare,
    fetchCommunityShareContext,
    fetchVaultSharingState,
    pauseCommunitySharing,
    resumeCommunitySharing,
    revokeCommunityShareReport,
    syncCommunityShareIfDue,
    type CommunityShareContext,
    type CommunityShareContextProject
} from '../../communityShare/communityShareClient';
import { buildCommunitySharePreview } from '../../communityShare/communitySharePreview';
import { COMMUNITY_MY_BOOKS_URL, COMMUNITY_PLUGIN_CONNECTION_URL } from '../../communityShare/communityMailbox';
import type { CommunityShareFieldKey, CommunityShareSettings } from '../../types/settings';
import { ERT_CLASSES } from '../../ui/classes';
import { renderInstrumentHeader, type ErtModalHeaderOptions } from '../../ui/ErtModal';
import { confirmWithErtModal } from '../../modals/ErtConfirmModal';
import { addVideoLinkToElement } from '../wikiLink';
import { forgetTimelineStatus, renderCommunityTimelineBlock } from './CommunityTimelineBlock';
import { accountPausedNote, formatCommunityDate, serverDisconnectNote } from '../../communityShare/sharingWords';
import type { VaultSharingState } from '../../communityShare/sharingState';
import { clearMountedSceneTextBlock, forgetSceneTextState, knownSceneTextCounts, renderCommunitySceneTextBlock } from './CommunitySceneTextBlock';
import { agreeToSceneTextTerms } from '../../modals/SceneReleaseConsentModal';
import {
    refreshAndCountBookTransfers,
    renderCommunityBookFromCommunityBlock
} from './CommunityBookFromCommunityBlock';
import { fitSelectToSelectedLabel } from '../selectSizing';
import { t, tCount } from '../../i18n';
import { docsUrl } from '../../utils/docsUrl';
import { getSecret } from '../../ai/credentials/secretStorage';
import { isKeyRefusedHere } from '../../communityShare/connectionHere';
import { connectWithCode } from '../../communityShare/pickVault';
import { pickVaultWithModal } from '../../modals/VaultPickerModal';
import { answerSameBook, declineBookMatch, openBookMatches } from '../../communityShare/bookRecognition';
import { setAccessibleLabel, setTooltip } from '../../utils/domTooltip';

export type CommunityWorkspace = 'send' | 'import';

export interface CommunityShareSectionProps {
    app: App;
    plugin: RadialTimelinePlugin;
    containerEl: HTMLElement;
    /** Jump to Core → Books when the author clicks the active book heading shortcut. */
    openCoreBooks?: () => void;
}

interface CommunityViewState {
    workspace: CommunityWorkspace;
    connectionDrawerOpen: boolean;
    focusActiveTab?: boolean;
    /** The connection status had keyboard focus when the section was drawn again. */
    focusConnectionStatus?: boolean;
}

const hasFocus = (el: HTMLElement | undefined): boolean => Boolean(el && el.ownerDocument.activeElement === el);

const viewStates = new WeakMap<HTMLElement, CommunityViewState>();
let pendingWorkspaceOverride: CommunityWorkspace | null = null;

/** Select a Community workspace tab ('send' = Vault → Community, 'import' = Community → Vault). */
export function setSelectedCommunityWorkspace(workspace: CommunityWorkspace, view?: HTMLElement): void {
    if (view && viewStates.has(view)) {
        viewStates.get(view)!.workspace = workspace;
        return;
    }
    if (view) {
        viewStates.set(view, { workspace, connectionDrawerOpen: false });
    }
    pendingWorkspaceOverride = workspace;
}

function getViewState(containerEl: HTMLElement): CommunityViewState {
    let state = viewStates.get(containerEl);
    if (!state) {
        state = { workspace: pendingWorkspaceOverride ?? 'send', connectionDrawerOpen: false };
        viewStates.set(containerEl, state);
        pendingWorkspaceOverride = null;
    } else if (pendingWorkspaceOverride !== null) {
        state.workspace = pendingWorkspaceOverride;
        pendingWorkspaceOverride = null;
    }
    return state;
}

// Labels for the Complete Preview field listing. The field manifest itself is
// wire-level machinery; authors choose a sharing mode, not individual fields.
const getFieldLabels = (): Record<CommunityShareFieldKey, string> => ({
    'project.title': t('ui.communityShareSection.fieldProjectTitle'),
    'project.alias': t('ui.communityShareSection.fieldProjectAlias'),
    'project.status': t('ui.communityShareSection.fieldProjectStatus'),
    'project.genre': t('ui.communityShareSection.fieldGenre'),
    'project.custom_genre_label': t('ui.communityShareSection.fieldCustomGenreNote'),
    'activity.report_period': t('ui.communityShareSection.fieldReportPeriod'),
    'activity.writing_days': t('ui.communityShareSection.fieldWritingDays'),
    'activity.minutes_total': t('ui.communityShareSection.fieldMinutesThisWeek'),
    'activity.words_added': t('ui.communityShareSection.fieldWordsThisWeek'),
    'activity.session_count': t('ui.communityShareSection.fieldSessionCount'),
    'activity.mode_mix': t('ui.communityShareSection.fieldModeMix'),
    'activity.scenes_completed_by_stage': t('ui.communityShareSection.fieldCompletedByStage'),
    'activity.stage_mix': t('ui.communityShareSection.fieldStageMix'),
    'activity.completed_scene_count': t('ui.communityShareSection.fieldCompletedSceneCount'),
    'activity.revised_scene_count': t('ui.communityShareSection.fieldRevisedSceneCount'),
    'activity.streak': t('ui.communityShareSection.fieldStreak'),
    'structure.real_scene_titles': t('ui.communityShareSection.fieldRealSceneTitles'),
    'activity.exact_session_timestamps': t('ui.communityShareSection.fieldExactTimestamps')
});

const getModeLabels = (): Record<CommunityShareMode, string> => ({
    private: t('ui.communityShareSection.modeLabelPrivate'),
    profile_books: t('ui.communityShareSection.modeLabelProfileBooks'),
    progress: t('ui.communityShareSection.modeLabelProgress'),
    scene_text: t('ui.communityShareSection.modeLabelSceneText')
});

const getModeNotes = (): Record<CommunityShareMode, string> => ({
    private: t('ui.communityShareSection.modeNotePrivate'),
    profile_books: t('ui.communityShareSection.modeNoteProfileBooks'),
    progress: t('ui.communityShareSection.modeNoteProgress'),
    scene_text: t(modeIncludesActivity('scene_text') ? 'ui.communityShareSection.modeNoteSceneText' : 'ui.communityShareSection.modeNoteSceneTextBooks')
});

// Canonical website context for the Complete Preview. Profile and project
// shell fields (title, status, genre, description) are managed on the
// website; the preview must show those server-side values, never
// plugin-local stand-ins. The section rerenders on every save, so the
// fetch result lives module-side and refreshes at most once per TTL.
interface WebsiteContextCache {
    connectionId: string;
    /** The cached book binding at fetch time; a website rebind (seen by project sync) changes it and forces a refetch. */
    projectId: string | null;
    fetchedAt: number;
    context?: CommunityShareContext;
    error?: string;
}

/**
 * One read at a time, shared by every draw of this section that waits for it.
 * Each draw that waits leaves its own redraw, and the last one runs when the
 * read finishes. Settings may have been closed and opened again meanwhile: the
 * window that started the read is gone, and the open one must still be drawn
 * with the answer, not left on "Checking…".
 */
export function createSharedRead(): (read: () => Promise<void>, redraw: () => void) => void {
    let inflight = false;
    let latestRedraw: (() => void) | null = null;
    return (read, redraw) => {
        latestRedraw = redraw;
        if (inflight) return;
        inflight = true;
        void read().finally(() => {
            inflight = false;
            const next = latestRedraw;
            latestRedraw = null;
            next?.();
        });
    };
}

let websiteContextCache: WebsiteContextCache | null = null;
const readWebsiteContext = createSharedRead();
let sharingDetailsOpen = false;
const WEBSITE_CONTEXT_TTL_MS = 5 * 60 * 1000;

// Community's word on this vault's connection and the account's standing
// (community-share-context `history`), refreshed at most once per TTL like the
// website context. A failed read leaves the keychain's answer standing.
interface VaultStateCache {
    connectionId: string;
    fetchedAt: number;
    state?: VaultSharingState;
    error?: string;
}
let vaultStateCache: VaultStateCache | null = null;
const readVaultState = createSharedRead();

function knownVaultSharingState(connectionId: string): VaultStateCache | null {
    return vaultStateCache?.connectionId === connectionId && Date.now() - vaultStateCache.fetchedAt < WEBSITE_CONTEXT_TTL_MS
        ? vaultStateCache
        : null;
}

function getCachedWebsiteContext(settings: CommunityShareSettings): WebsiteContextCache | null {
    const connectionId = settings.connection.connectionId;
    if (!connectionId || !websiteContextCache || websiteContextCache.connectionId !== connectionId
        || websiteContextCache.projectId !== (settings.connection.projectId ?? null)) return null; // SAFE: an absent cached id and null both mean unbound
    return websiteContextCache;
}

function getConnectedWebsiteProject(settings: CommunityShareSettings, context?: CommunityShareContext): CommunityShareContextProject | null {
    if (!context) return null;
    const projectId = context.connected_project_id ?? settings.connection.projectId;
    return context.projects.find(project => project.id === projectId) ?? null;
}

// Preview card title: the active project's title, plus a "& others (N)"
// suffix when the website connection carries more than one shared project.
// Only `public` projects count — project sync creates an initially-private
// shell for every local book, and those must not inflate the tally.
function formatPreviewTitle(baseTitle: string, context?: CommunityShareContext): string {
    const sharedCount = context?.projects.filter(project => project.visibility === 'public').length ?? 0; // SAFE: no share context loaded yet, so nothing is known to be public
    return sharedCount > 1 ? t('ui.communityShareSection.previewTitleWithOthers', { title: baseTitle, count: sharedCount }) : baseTitle;
}

const getProjectStatusLabels = (): Record<string, string> => ({
    drafting: t('ui.communityShareSection.projectStatusDrafting'),
    revising: t('ui.communityShareSection.projectStatusRevising'),
    querying: t('ui.communityShareSection.projectStatusQuerying'),
    published: t('ui.communityShareSection.projectStatusPublished'),
    hiatus: t('ui.communityShareSection.projectStatusHiatus')
});

function formatWebsiteGenre(project: CommunityShareContextProject | null): string | undefined {
    if (!project) return undefined;
    const path = [project.genre_l1, project.genre_l2, project.genre_l3].filter(Boolean).join(' › ');
    return path || undefined;
}

function getCommunitySettings(plugin: RadialTimelinePlugin): CommunityShareSettings {
    const normalized = normalizeCommunityShareSettings(plugin.settings.communityShare);
    if (JSON.stringify(plugin.settings.communityShare ?? null) !== JSON.stringify(normalized)) {
        plugin.settings.communityShare = normalized;
        void plugin.saveSettings();
    }
    return normalized;
}

function getActiveBook(plugin: RadialTimelinePlugin) {
    return plugin.settings.books.find(book => book.id === plugin.settings.activeBookId) ?? plugin.settings.books[0];
}

function hasReadyPreview(settings: CommunityShareSettings): boolean {
    return settings.preview.status === 'ready' && Boolean(settings.preview.previewHash && settings.preview.payloadHash);
}

function latestReportState(settings: CommunityShareSettings): 'live' | 'revoked' | 'deleted' | 'none' {
    for (let index = settings.publishHistory.length - 1; index >= 0; index -= 1) {
        const entry = settings.publishHistory[index];
        if (entry.status !== 'success') continue;
        if (entry.action === 'publish' || entry.action === 'sync') return 'live';
        if (entry.action === 'revoke') return 'revoked';
        if (entry.action === 'delete') return 'deleted';
    }
    return 'none';
}

function getSelectedFieldLabels(settings: CommunityShareSettings): string[] {
    return COMMUNITY_SHARE_FIELD_KEYS
        .filter(key => settings.fieldPolicy[key])
        .map(key => getFieldLabels()[key]);
}

function formatGeneratedAt(value?: string): string {
    return value ? formatCommunityDate(value) : t('ui.communityShareSection.timeNotRecorded');
}

const getModeShortLabels = (): Record<CommunityShareMode, string> => ({
    private: t('ui.communityShareSection.modeShortPrivate'),
    profile_books: t('ui.communityShareSection.modeShortProfileBooks'),
    progress: t('ui.communityShareSection.modeShortProgress'),
    scene_text: t('ui.communityShareSection.modeShortSceneText')
});

/** The row under the level picker: what the website shows now, and the one action that changes it. */
export interface CommunitySharingState {
    /** What the website shows, or that the chosen level is not sent yet; null before the vault connects. */
    name: string | null;
    desc: string;
    action: 'begin' | 'pause' | 'resume';
    /** Begin sharing can be pressed. */
    canBegin: boolean;
}

/**
 * The website's sharing level changes only when the author begins sharing:
 * choosing a level in the picker sends nothing. So a chosen level that has not
 * been sent says so, and names what the website shows meanwhile.
 */
export function describeCommunitySharingState(settings: CommunityShareSettings): CommunitySharingState {
    const mode = deriveCommunityShareMode(settings);
    const level = getModeShortLabels()[mode];
    if (settings.sharingPaused) {
        const pausedAt = settings.sharingPausedAt;
        // Who paused and when; until Community has heard, the line says when it will.
        const desc = !pausedAt
            ? t('ui.communityShareSection.pausedDesc')
            : settings.sharingNoticeOwed?.action === 'pause'
                ? t('ui.communitySharing.pausedHereUntold', { date: formatCommunityDate(pausedAt) })
                : t('ui.communitySharing.pausedHere', { date: formatCommunityDate(pausedAt) });
        return { name: t('ui.communityShareSection.websiteLevelPausedName'), desc, action: 'resume', canBegin: false };
    }
    if (settings.scheduledPublishEnabled) {
        const lastSynced = settings.connection.lastSyncedAt;
        return {
            name: t('ui.communityShareSection.websiteLevelName', { level }),
            desc: lastSynced
                ? t('ui.communityShareSection.sharingOnSynced', { date: formatCommunityDate(lastSynced) })
                : t('ui.communityShareSection.sharingOn'),
            action: 'pause',
            canBegin: false
        };
    }
    if (settings.connection.status !== 'connected') {
        return { name: null, desc: t('ui.communityShareSection.nextSteps'), action: 'begin', canBegin: false };
    }
    if (mode === 'private') {
        return { name: t('ui.communityShareSection.websiteLevelName', { level }), desc: t('ui.communityShareSection.privateNextStep'), action: 'begin', canBegin: false };
    }
    const canBegin = settings.audience === 'public'
        && settings.tier >= 1
        && settings.tier <= 4
        && hasReadyPreview(settings)
        && getSelectedFieldLabels(settings).length > 0;
    return {
        name: t('ui.communityShareSection.notSentName', { level }),
        desc: t(latestReportState(settings) === 'live'
            ? 'ui.communityShareSection.notSentLiveDesc'
            : 'ui.communityShareSection.notSentPrivateDesc', { level }),
        action: 'begin',
        canBegin
    };
}

/** What is on Community now, counted; a count is left out until it is known. */
export interface CommunitySharedCounts {
    books?: number;
    timelines?: number;
    releasedScenes?: number;
    /** Scenes asked for on Community, waiting for Send or Decline here. */
    askedScenes?: number;
}

/**
 * The Vault → Community summary line: the sharing level, what is on Community
 * now (only counts that are known and above zero), and whether updates are
 * going out.
 */
export function describeVaultToCommunity(settings: CommunityShareSettings, counts: CommunitySharedCounts): string {
    const shared = [
        counts.books ? tCount('sharedBook', counts.books) : null,
        counts.timelines ? tCount('sharedTimeline', counts.timelines) : null,
        counts.releasedScenes ? tCount('releasedScene', counts.releasedScenes) : null,
        counts.askedScenes ? tCount('sceneAsked', counts.askedScenes) : null,
    ].filter((part): part is string => part !== null);
    const lastSent = settings.connection.lastSyncedAt;
    const sync = settings.sharingPaused
        ? t('ui.communityShareSection.summaryPaused')
        : settings.scheduledPublishEnabled
            ? lastSent ? t('ui.communityShareSection.summaryLastSent', { date: formatCommunityDate(lastSent) }) : t('ui.communityShareSection.summarySending')
            : t('ui.communityShareSection.summaryNotStarted');
    return [
        getModeShortLabels()[deriveCommunityShareMode(settings)],
        ...(shared.length ? shared : [t('ui.communityShareSection.summaryNothingShared')]),
        sync,
    ].join(' · ');
}

/** What a sharing button needs: Obsidian's ButtonComponent, or a stand-in in tests. */
interface SharingButton { setDisabled(disabled: boolean): unknown; setButtonText(text: string): unknown; }

/**
 * Run a sharing button's work (Begin, Pause or Resume). While it runs the button is disabled; if it fails, the
 * reason is kept as the section's last error and shown, and the button works again.
 */
export async function runSharingButton(plugin: RadialTimelinePlugin, button: SharingButton, options: {
    idleText: string; busyText?: string; enabled: boolean; failed: string; work: () => Promise<unknown>; done: () => void;
}): Promise<void> {
    button.setDisabled(true);
    if (options.busyText) button.setButtonText(options.busyText);
    try {
        await options.work();
    } catch (error) {
        const message = error instanceof CommunityShareError ? error.message : options.failed;
        const current = normalizeCommunityShareSettings(plugin.settings.communityShare);
        plugin.settings.communityShare = normalizeCommunityShareSettings({ ...current, lastError: message });
        void plugin.saveSettings();
        new Notice(message);
        button.setButtonText(options.idleText);
        button.setDisabled(!options.enabled);
        return;
    }
    options.done();
}

/** Begin, pause or resume sharing: the vault policy row's action button. */
function renderSharingAction(
    plugin: RadialTimelinePlugin,
    row: Setting,
    state: CommunitySharingState,
    canBegin: boolean,
    redraw: () => void
): void {
    row.addButton(button => {
        if (state.action === 'resume') {
            const idleText = t('ui.communityShareSection.resumeButton');
            button.setButtonText(idleText).setCta().onClick(() => runSharingButton(plugin, button, {
                idleText, busyText: t('ui.communityShareSection.resumingButton'), enabled: true,
                failed: t('ui.communityShareSection.resumeFailed'),
                work: () => resumeCommunitySharing(plugin),
                done: () => { new Notice(t('ui.communityShareSection.resumedNotice')); redraw(); },
            }));
        } else if (state.action === 'pause') {
            const idleText = t('ui.communityShareSection.pauseButton');
            button.setButtonText(idleText).onClick(() => runSharingButton(plugin, button, {
                idleText, enabled: true, failed: t('ui.communityShareSection.pauseFailed'),
                work: () => pauseCommunitySharing(plugin),
                done: () => { new Notice(t('ui.communityShareSection.pausedNotice')); redraw(); },
            }));
        } else {
            const idleText = t('ui.communityShareSection.beginButton');
            button.setButtonText(idleText).setCta().setDisabled(!canBegin).onClick(() => runSharingButton(plugin, button, {
                idleText, busyText: t('ui.communityShareSection.startingButton'), enabled: canBegin,
                failed: t('ui.communityShareSection.beginFailed'),
                work: () => beginCommunitySharing(plugin),
                done: () => { new Notice(t('ui.communityShareSection.sharingOnNotice')); redraw(); },
            }));
        }
    });
}

function initialHeaderTag(settings: CommunityShareSettings): ErtModalHeaderOptions['tag'] {
    if (settings.connection.status === 'connected') {
        return { text: t('ui.communityShareSection.badgeChecking'), tone: 'neutral' };
    }
    if (settings.connection.serverDisconnect) {
        return { text: t('ui.communitySharing.statusDisconnected'), tone: 'warn' };
    }
    if (settings.connection.status === 'paused') {
        return { text: t('ui.communityShareSection.statusPaused'), tone: 'warn' };
    }
    if (settings.connection.status === 'revoked') {
        return { text: t('ui.communityShareSection.statusRevoked'), tone: 'warn' };
    }
    if (settings.connection.status === 'pending') {
        return { text: t('ui.communityShareSection.statusPending'), tone: 'neutral' };
    }
    // Fresh "Not connected" state omits the status tag to keep the title bar quiet.
    return undefined;
}

export function renderCommunityShareSection({ app, plugin, containerEl, openCoreBooks }: CommunityShareSectionProps): () => void {
    const settings = getCommunitySettings(plugin);
    const activeBook = getActiveBook(plugin);
    const isConnected = settings.connection.status === 'connected';
    const mode = deriveCommunityShareMode(settings);
    const selectedFields = getSelectedFieldLabels(settings);
    const communityAprCampaigns = (plugin.settings.authorProgress?.campaigns ?? []) // SAFE: no campaigns configured means none of them are community-bound
        .filter(campaign => campaign.sendToCommunity);
    const reportState = latestReportState(settings);
    const hasLiveReport = reportState === 'live';
    const viewState = getViewState(containerEl);

    const redraw = () => {
        if (!containerEl.isConnected) return;
        // Ask the page, not this render: an older render's read can call redraw too.
        viewState.focusConnectionStatus = viewState.focusConnectionStatus === true
            || hasFocus(containerEl.querySelector<HTMLElement>('.ert-community-header-manage') ?? undefined);
        containerEl.empty();
        renderCommunityShareSection({ app, plugin, containerEl, openCoreBooks });
    };

    const section = containerEl.createDiv({
        cls: `${ERT_CLASSES.ROOT} ${ERT_CLASSES.STACK} ert-community-section`
    });

    const save = async (next: Partial<CommunityShareSettings>) => {
        const currentSettings = normalizeCommunityShareSettings(plugin.settings.communityShare);
        const invalidatesPreview = next.fieldPolicy !== undefined
            || next.audience !== undefined
            || next.tier !== undefined;
        plugin.settings.communityShare = normalizeCommunityShareSettings({
            ...currentSettings,
            ...next,
            fieldPolicy: next.fieldPolicy ?? currentSettings.fieldPolicy,
            connection: next.connection ?? currentSettings.connection,
            preview: next.preview ?? (invalidatesPreview
                ? {
                    ...currentSettings.preview,
                    status: currentSettings.preview.status === 'not_generated' ? 'not_generated' : 'stale',
                    previewHash: undefined,
                    payloadHash: undefined
                }
                : currentSettings.preview)
        });
        await plugin.saveSettings();
        redraw();
    };

    // ─────────────────────────────────────────────────────────────────────────
    // INSTRUMENT HEADER + CONNECTION DRAWER
    // ─────────────────────────────────────────────────────────────────────────
    const headerHost = section.createDiv({ cls: 'ert-community-header-host' });
    const pendingMatches = isConnected ? openBookMatches(plugin) : [];
    const hasVisibleLastError = Boolean(
        settings.lastError && (!isConnected || settings.lastError !== t('ui.communityShareClient.secretMissing'))
    );
    let connectionUnhealthy = false;
    let accountPausedActive = false;
    let manageControl: { button: HTMLButtonElement; chevron: HTMLElement } | undefined;

    const activationSection = section.createDiv({ cls: `${ERT_CLASSES.STACK} ert-community-connection` });
    activationSection.id = `ert-community-connection-${crypto.randomUUID()}`;

    const isConnectionDrawerForced = (): boolean => (
        !isConnected
        || pendingMatches.length > 0
        || Boolean(settings.connection.serverDisconnect)
        || hasVisibleLastError
        || connectionUnhealthy
        || accountPausedActive
    );

    const isConnectionDrawerVisible = (): boolean => (
        isConnectionDrawerForced() || viewState.connectionDrawerOpen
    );

    const syncConnectionSurface = (): void => {
        const visible = isConnectionDrawerVisible();
        activationSection.toggleClass('ert-hidden', !visible);
        if (visible) activationSection.removeAttribute('hidden');
        else activationSection.setAttribute('hidden', '');
        if (manageControl) {
            manageControl.button.setAttribute('aria-expanded', String(visible));
            setIcon(manageControl.chevron, visible ? 'chevron-up' : 'chevron-down');
        }
    };

    const drawHeader = (tag: ErtModalHeaderOptions['tag']): void => {
        // The status is drawn again when the connection check finishes; keep keyboard focus on it.
        // If it becomes a plain readout, the flag stays set until the drawer's first control takes focus.
        viewState.focusConnectionStatus = hasFocus(manageControl?.button) || viewState.focusConnectionStatus === true;
        headerHost.empty();
        const bar = renderInstrumentHeader(headerHost, {
            title: t('ui.settingsTab.communityHeaderTitle'),
            tag,
            context: plugin.getActiveBookTitle(),
            wikiUrl: docsUrl('Settings-Community'),
            wikiIcon: 'circle-help',
            wikiLabel: t('ui.communityShareSection.wikiAriaLabel'),
        });
        const right = bar.querySelector<HTMLElement>('.ert-modal-header__right');
        if (right) addVideoLinkToElement(right, 'community-share', 'ert-modal-badge__wikiLink');

        // A connection requiring attention stays open, so its status is just a readout.
        manageControl = undefined;
        const badge = bar.querySelector<HTMLElement>('.ert-modal-tag');
        if (tag && badge?.parentElement && !isConnectionDrawerForced()) {
            const button = badge.parentElement.createEl('button', {
                cls: 'ert-community-header-manage',
                attr: { type: 'button', 'aria-controls': activationSection.id },
            });
            button.appendChild(badge);
            const chevron = badge.createSpan({ cls: 'ert-modal-tag__icon', attr: { 'aria-hidden': 'true' } });
            const manageLabel = t('ui.communityShareSection.manageConnection');
            setTooltip(button, manageLabel);
            setAccessibleLabel(button, t('ui.communityShareSection.manageConnectionStatusLabel', { status: tag.text }));
            button.addEventListener('click', () => {
                viewState.connectionDrawerOpen = !viewState.connectionDrawerOpen;
                syncConnectionSurface();
            });
            manageControl = { button, chevron };
            if (viewState.focusConnectionStatus) {
                viewState.focusConnectionStatus = false;
                button.focus();
            }
        }
        syncConnectionSurface();
    };

    // The status lost its button while it had focus: the drawer is forced open, so focus moves into it.
    const focusDrawerIfPending = (): void => {
        if (!viewState.focusConnectionStatus) return;
        viewState.focusConnectionStatus = false;
        const first = Array.from(activationSection.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea'))
            .find(el => !(el as HTMLButtonElement).disabled);
        first?.focus();
    };

    drawHeader(initialHeaderTag(settings));

    const renderConnectionCodeSetting = (targetEl: HTMLElement): Setting => {
        let tokenValue = '';
        let connectButton: ButtonComponent | null = null;
        let connecting = false;
        const refreshButton = () => {
            const label = connecting
                ? t('ui.communityShareSection.connectingButton')
                : tokenValue
                    ? t('ui.communityShareSection.connectButton')
                    : t('ui.communityShareSection.getCodeButton');
            connectButton?.setButtonText(label).setDisabled(connecting || (tokenValue.length > 0 && tokenValue.length < 16));
        };
        return new Setting(targetEl)
            .setName(t('ui.communityShareSection.connectionCodeName'))
            .addText(text => {
                text.setPlaceholder(t('ui.communityShareSection.connectionCodePlaceholder'));
                text.onChange(value => {
                    tokenValue = value.trim();
                    refreshButton();
                });
            })
            .addButton(button => {
                connectButton = button;
                refreshButton();
                button.onClick(async () => {
                    if (connecting) return;
                    if (!tokenValue) {
                        window.open(COMMUNITY_PLUGIN_CONNECTION_URL, '_blank', 'noopener');
                        return;
                    }
                    connecting = true;
                    refreshButton();
                    try {
                        // Pick your vault: join the vault these settings
                        // name, or ask which one this is.
                        const result = await connectWithCode(plugin, tokenValue, look => pickVaultWithModal(plugin.app, look));
                        if (!result) return;
                        new Notice(result.added_computer === true
                            ? t('ui.communityShareSection.joinedVaultNotice')
                            : result.project_id === null
                                ? t('ui.communityShareSection.connectedProfileNotice')
                                : t('ui.communityShareSection.connectedProjectNotice', { project: result.project_title || t('ui.communityShareSection.yourWebsiteProject') })); // SAFE: UX label for a bound project whose title the server left blank
                        // Sync the vault's books right away so a connection
                        // activated without a book binds now, not on the next
                        // plugin load. Fire-and-forget: failures only log.
                        // The section is drawn again once the books have
                        // synced, so a "Same book?" question shows at once.
                        void syncCommunityProjectsIfConnected(plugin).finally(() => {
                            redraw();
                        });
                        redraw();
                    } catch (error) {
                        const message = error instanceof CommunityShareError
                            ? error.message
                            : t('ui.communityShareSection.connectFailed');
                        const current = normalizeCommunityShareSettings(plugin.settings.communityShare);
                        plugin.settings.communityShare = normalizeCommunityShareSettings({
                            ...current,
                            lastError: message
                        });
                        void plugin.saveSettings();
                        new Notice(message);
                    } finally {
                        connecting = false;
                        refreshButton();
                    }
                });
            });
    };

    if (isConnected) {
        renderBookMatchQuestions(activationSection, plugin, redraw);
        const connectedAt = settings.connection.connectedAt ? formatCommunityDate(settings.connection.connectedAt) : '';
        // Connection drawer: linked status, neutral Replace connection, and Disconnect.
        const statusRow = new Setting(activationSection)
            .setName(t('ui.communityShareSection.connectedHeading'))
            .setDesc(connectedAt
                ? t('ui.communityShareSection.linkedSince', { date: connectedAt })
                : t('ui.communityShareSection.linked'));
        statusRow.descEl.createDiv({ cls: ERT_CLASSES.FIELD_NOTE, text: t('ui.communityShareSection.websiteContentNote') });
        const replacementContainer = activationSection.createDiv({ cls: 'ert-hidden' });
        replacementContainer.setAttribute('hidden', '');
        statusRow.addButton(button => {
            let connectionHealthy = false;
            let checked = false;
            let reconnectLink: HTMLAnchorElement | undefined;
            const renderState = (replacing: boolean) => {
                // Get Code opens the same page while the code row is visible.
                reconnectLink?.classList.toggle('ert-hidden', replacing);
                button.buttonEl.empty();
                if (replacing) {
                    const iconEl = button.buttonEl.createSpan();
                    setIcon(iconEl, 'x');
                }
                button.buttonEl.createSpan({
                    text: replacing
                        ? t('ui.communityShareSection.cancelReplace')
                        : !checked
                            ? t('ui.communityShareSection.connectionChecking')
                            : connectionHealthy
                                ? t('ui.communityShareSection.activeConnection')
                                : t('ui.communityShareSection.reconnectButton'),
                });
                button.setDisabled(!checked);
            };
            button.buttonEl.addClass('ert-btn--icon-left');
            renderState(false);
            const secretId = settings.connection.secretId;
            const connectionId = settings.connection.connectionId;
            void (secretId && connectionId ? getSecret(plugin.app, secretId) : Promise.resolve(null)).then(async secret => {
                // Community no longer accepts this computer's key (recorded on this computer only).
                const refused = secret ? await isKeyRefusedHere(plugin.app, secret) : false;
                // This render may have been replaced while the keychain was being read.
                if (!section.isConnected) return;
                // A key in the keychain is not proof the connection stands: Community
                // says so, or answers who disconnected it and when (recorded by the
                // client, which turns this vault Disconnected).
                const known = secret && connectionId ? knownVaultSharingState(connectionId) : null;
                if (secret && connectionId && !known) {
                    // Whichever window is open when the read finishes is drawn again.
                    readVaultState(
                        () => fetchVaultSharingState(plugin)
                            .then(state => { vaultStateCache = { connectionId, fetchedAt: Date.now(), state }; })
                            .catch((error: unknown) => {
                                vaultStateCache = { connectionId, fetchedAt: Date.now(), error: error instanceof Error ? error.message : String(error) };
                            }),
                        redraw);
                    return;
                }
                const accountPaused = known?.state?.accountPaused;
                if (accountPaused) {
                    accountPausedActive = true;
                    statusRow.descEl.createDiv({ cls: [ERT_CLASSES.FIELD_NOTE, 'ert-field-note--paragraph'], text: accountPausedNote(accountPaused) });
                }
                checked = true;
                connectionHealthy = Boolean(secret) && !refused;
                connectionUnhealthy = !connectionHealthy;
                const nextTag: ErtModalHeaderOptions['tag'] = !connectionHealthy
                    ? { text: t('ui.communityShareSection.badgeReconnect'), tone: 'warn' }
                    : settings.sharingPaused || accountPaused
                        ? { text: t('ui.communityShareSection.statusPaused'), tone: 'warn' }
                        : { text: t('ui.communityShareSection.statusConnected'), tone: 'ok' };
                drawHeader(nextTag);
                renderState(!replacementContainer.classList.contains('ert-hidden'));
                focusDrawerIfPending();
                if (!connectionHealthy) {
                    const help = statusRow.descEl.createDiv({
                        cls: [ERT_CLASSES.FIELD_NOTE, 'ert-field-note--paragraph'],
                        text: t(refused ? 'ui.communityShareSection.keyRefusedHelp' : 'ui.communityShareSection.reconnectHelp')
                    });
                    help.appendText(' ');
                    reconnectLink = help.createEl('a', { text: t('ui.communityShareSection.reconnectWebsite'), href: COMMUNITY_PLUGIN_CONNECTION_URL, attr: { target: '_blank', rel: 'noopener' } });
                }
            });
            button.onClick(() => {
                const willShow = replacementContainer.classList.contains('ert-hidden');
                replacementContainer.classList.toggle('ert-hidden', !willShow);
                if (willShow) replacementContainer.removeAttribute('hidden');
                else replacementContainer.setAttribute('hidden', '');
                renderState(willShow);
            });
        });
        statusRow.addButton(button => button
            .setButtonText(t('ui.communityShareSection.disconnectButton'))
            .onClick(async () => {
                const confirmed = await confirmWithErtModal(plugin.app, {
                    title: t('ui.communityShareSection.disconnectTitle'),
                    message: t('ui.communityShareSection.disconnectMessage'),
                    confirmText: t('ui.communityShareSection.disconnectButton'),
                });
                if (!confirmed) return;
                button.setDisabled(true);
                button.setButtonText(t('ui.communityShareSection.disconnectingButton'));
                try {
                    await disconnectCommunityShare(plugin);
                    new Notice(t('ui.communityShareSection.disconnectedNotice'));
                    redraw();
                } catch (error) {
                    const message = error instanceof CommunityShareError ? error.message : t('ui.communityShareSection.disconnectFailed');
                    const current = normalizeCommunityShareSettings(plugin.settings.communityShare);
                    plugin.settings.communityShare = normalizeCommunityShareSettings({ ...current, lastError: message });
                    void plugin.saveSettings();
                    new Notice(message);
                    button.setButtonText(t('ui.communityShareSection.disconnectButton'));
                    button.setDisabled(false);
                }
            }));
        renderConnectionCodeSetting(replacementContainer);
        if (hasVisibleLastError && settings.lastError) {
            statusRow.descEl.createDiv({ cls: [ERT_CLASSES.FIELD_NOTE, 'ert-field-note--paragraph'], text: settings.lastError });
        }
    } else {
        const connectIntro = activationSection.createDiv({ cls: 'ert-community-connection__intro' });
        connectIntro.createDiv({ cls: 'ert-community-connection__title', text: t('ui.communityShareSection.connectHeading') });
        connectIntro.createDiv({ cls: ERT_CLASSES.FIELD_NOTE, text: t('ui.communityShareSection.connectDesc') });
        const codeRow = renderConnectionCodeSetting(activationSection);
        // Community said who disconnected this vault and when; the code row is the next step.
        if (settings.connection.serverDisconnect) {
            codeRow.descEl.createDiv({ cls: [ERT_CLASSES.FIELD_NOTE, 'ert-field-note--paragraph'], text: serverDisconnectNote(settings.connection.serverDisconnect) });
        }
        if (settings.lastError) {
            codeRow.descEl.createDiv({ cls: ERT_CLASSES.FIELD_NOTE, text: settings.lastError });
        }
    }

    // Verbatim approved Pricing Anchor from Brand/messaging-canon.md §5.
    activationSection.createEl('p', {
        cls: `${ERT_CLASSES.FIELD_NOTE} ert-community-pricing-anchor`,
        text: t('ui.communityShareSection.pricingPromise'),
    });
    syncConnectionSurface();
    // A connected vault waits for its check, which enables Reconnect first.
    if (!isConnected) focusDrawerIfPending();

    // ─────────────────────────────────────────────────────────────────────────
    // TWO DISTINCT WORKSPACES: Vault → Community | Community → Vault
    // ─────────────────────────────────────────────────────────────────────────
    const transferState = refreshAndCountBookTransfers(plugin, containerEl, redraw);
    const sceneTextCounts = isConnected && mode !== 'private' ? knownSceneTextCounts(settings, activeBook) : {};
    const askedCount = sceneTextCounts.asked ?? 0;
    const incomingCount = transferState.waiting;

    const sendTabId = 'ert-community-tab-send';
    const importTabId = 'ert-community-tab-import';
    const panelId = 'ert-community-workspace-panel';
    const navigation = section.createDiv({ cls: 'ert-community-navigation' });
    const tabs = navigation.createDiv({
        cls: 'ert-mini-tabs ert-community-tabs',
        attr: { role: 'tablist' },
    });
    setAccessibleLabel(tabs, t('ui.settingsTab.communityHeaderTitle'));
    const switchWorkspace = (next: CommunityWorkspace, restoreFocus: boolean): void => {
        if (viewState.workspace === next) return;
        viewState.workspace = next;
        viewState.focusActiveTab = restoreFocus;
        redraw();
    };
    const handleTabKey = (evt: KeyboardEvent, current: CommunityWorkspace): void => {
        if (evt.key === 'ArrowRight' || evt.key === 'ArrowLeft') {
            evt.preventDefault();
            switchWorkspace(current === 'send' ? 'import' : 'send', true);
        }
    };

    const sendTab = tabs.createEl('button', {
        cls: viewState.workspace === 'send' ? 'ert-mini-tab is-active' : 'ert-mini-tab',
        attr: {
            id: sendTabId,
            type: 'button',
            role: 'tab',
            'aria-selected': String(viewState.workspace === 'send'),
            'aria-controls': panelId,
        },
    });
    sendTab.createSpan({ text: t('ui.communityShareSection.sendTitle') });
    if (askedCount > 0) {
        sendTab.createSpan({ cls: 'ert-community-tab-count', text: tCount('sceneRequest', askedCount) });
    }
    sendTab.addEventListener('click', () => switchWorkspace('send', true));
    sendTab.addEventListener('keydown', evt => handleTabKey(evt, 'send'));

    const importTab = tabs.createEl('button', {
        cls: viewState.workspace === 'import' ? 'ert-mini-tab is-active' : 'ert-mini-tab',
        attr: {
            id: importTabId,
            type: 'button',
            role: 'tab',
            'aria-selected': String(viewState.workspace === 'import'),
            'aria-controls': panelId,
        },
    });
    importTab.createSpan({ text: t('ui.bookFromCommunity.importName') });
    if (incomingCount > 0) {
        importTab.createSpan({ cls: 'ert-community-tab-count', text: tCount('book', incomingCount) });
    }
    importTab.addEventListener('click', () => switchWorkspace('import', true));
    importTab.addEventListener('keydown', evt => handleTabKey(evt, 'import'));

    // My Books leaves the plugin, so keep it outside the two-tab keyboard group.
    if (isConnected) {
        const myBooks = navigation.createEl('a', {
            cls: 'ert-community-my-books',
            text: t('ui.communityShareSection.myShareLink'),
            href: COMMUNITY_MY_BOOKS_URL,
            attr: { target: '_blank', rel: 'noopener' },
        });
        setIcon(myBooks.createSpan({ attr: { 'aria-hidden': 'true' } }), 'external-link');
    }

    if (viewState.focusActiveTab) {
        viewState.focusActiveTab = false;
        (viewState.workspace === 'send' ? sendTab : importTab).focus();
    }

    const workspaceBody = section.createDiv({
        cls: `${ERT_CLASSES.STACK} ert-community-workspace`,
        attr: {
            id: panelId,
            role: 'tabpanel',
            'aria-labelledby': viewState.workspace === 'send' ? sendTabId : importTabId,
        },
    });

    // Background refreshes for website context and signed preview stay active on
    // Vault → Community, so the Complete Preview and Begin sharing stay current.
    const cachedWebsiteContext = getCachedWebsiteContext(settings);
    const websiteContext = cachedWebsiteContext?.context;
    const websiteProject = getConnectedWebsiteProject(settings, websiteContext);

    const contextConnectionId = settings.connection.connectionId;
    const contextProjectId = settings.connection.projectId ?? null; // SAFE: an absent cached id and null both mean unbound
    const contextFresh = websiteContextCache
        && websiteContextCache.connectionId === contextConnectionId
        && websiteContextCache.projectId === contextProjectId
        && Date.now() - websiteContextCache.fetchedAt < WEBSITE_CONTEXT_TTL_MS;
    if (mode !== 'private' && isConnected && contextConnectionId && !contextFresh) {
        // Whichever window is open when the read finishes is drawn again.
        readWebsiteContext(
            () => fetchCommunityShareContext(plugin)
                .then(context => {
                    websiteContextCache = { connectionId: contextConnectionId, projectId: contextProjectId, fetchedAt: Date.now(), context };
                })
                .catch(error => {
                    websiteContextCache = {
                        connectionId: contextConnectionId,
                        projectId: contextProjectId,
                        fetchedAt: Date.now(),
                        error: error instanceof Error ? error.message : t('ui.communityShareSection.profileLoadFailed')
                    };
                }),
            redraw);
    }

    if (viewState.workspace === 'import') {
        clearMountedSceneTextBlock();
        renderCommunityBookFromCommunityBlock({
            plugin,
            viewEl: containerEl,
            containerEl: workspaceBody,
            rerender: redraw,
        });
        return redraw;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // WORKSPACE 1: VAULT → COMMUNITY
    // ─────────────────────────────────────────────────────────────────────────
    const policyZone = workspaceBody.createDiv({ cls: `${ERT_CLASSES.STACK} ert-community-policy` });
    const sharingState = describeCommunitySharingState(settings);
    const policyDescParts = [sharingState.name, sharingState.desc].filter((part): part is string => Boolean(part));
    const policyRow = new Setting(policyZone)
        .setName(t('ui.communityShareSection.vaultSharingName'))
        .setDesc(policyDescParts.join(' — '))
        .addDropdown(dropdown => {
            dropdown.selectEl.addClass('ert-input', 'ert-input--fit-selected');
            const modeLabels = getModeLabels();
            dropdown.addOption('private', modeLabels.private);
            dropdown.addOption('profile_books', modeLabels.profile_books);
            dropdown.addOption('progress', modeLabels.progress);
            dropdown.addOption('scene_text', modeLabels.scene_text);
            dropdown.setValue(mode);
            dropdown.onChange(async value => {
                const nextMode = value as CommunityShareMode;
                const update = buildCommunityShareModeUpdate(nextMode);
                // Level 4: the scene-sharing terms, once, before the level is saved. Choosing it sends nothing.
                if (nextMode === 'scene_text' && !await agreeToSceneTextTerms(plugin)) {
                    dropdown.setValue(mode);
                    fitSelectToSelectedLabel(dropdown.selectEl, { minPx: 112, maxPx: 460, extraPx: 18 });
                    return;
                }
                if (nextMode === 'private' && hasLiveReport) {
                    const confirmed = await confirmWithErtModal(plugin.app, {
                        title: t('ui.communityShareSection.makePrivateTitle'),
                        message: t('ui.communityShareSection.makePrivateMessage'),
                        confirmText: t('ui.communityShareSection.makePrivateConfirm'),
                    });
                    if (!confirmed) {
                        dropdown.setValue(mode);
                        fitSelectToSelectedLabel(dropdown.selectEl, { minPx: 112, maxPx: 460, extraPx: 18 });
                        return;
                    }
                    dropdown.setDisabled(true);
                    try {
                        await revokeCommunityShareReport(plugin);
                    } catch (error) {
                        const message = error instanceof CommunityShareError ? error.message : t('ui.communityShareSection.takeOfflineFailed');
                        new Notice(message);
                        dropdown.setValue(mode);
                        dropdown.setDisabled(false);
                        return;
                    }
                }
                // Scope changes re-arm the explicit consent step: sharing pauses
                // until the author begins sharing again at the new level. Level 4
                // sends the report of the level it includes, so moving between
                // the two changes nothing the report sends.
                const reportChanges = update.tier !== settings.tier
                    || JSON.stringify(update.fieldPolicy) !== JSON.stringify(settings.fieldPolicy);
                if (settings.scheduledPublishEnabled && nextMode !== mode && reportChanges) {
                    update.scheduledPublishEnabled = false;
                    new Notice(nextMode === 'private'
                        ? t('ui.communityShareSection.privateOfflineNotice')
                        : t('ui.communityShareSection.levelChangedNotice'));
                }
                await save(update);
            });
            fitSelectToSelectedLabel(dropdown.selectEl, { minPx: 112, maxPx: 460, extraPx: 18 });
        });
    policyRow.settingEl.addClass('ert-community-policy__row');
    renderSharingAction(plugin, policyRow, sharingState, sharingState.canBegin, redraw);

    const details = policyZone.createEl('details', { cls: 'ert-communityPreviewDetails' });
    details.open = sharingDetailsOpen;
    details.addEventListener('toggle', () => { sharingDetailsOpen = details.open; });
    details.createEl('summary', { text: t('ui.communityShareSection.reviewSharingDetails') });
    const previewFrame = details.createDiv({ cls: `${ERT_CLASSES.PREVIEW_FRAME} ${ERT_CLASSES.STACK} ert-previewFrame--flush ert-communityPreview` });
    const addDivider = () => previewFrame.createDiv({ cls: `${ERT_CLASSES.DIVIDER} ert-divider--previewFrame ert-communityPreview__divider` });
    const addChip = (parent: HTMLElement, label: string, value?: string) => {
        const chip = parent.createSpan({ cls: ERT_CLASSES.CHIP });
        if (value !== undefined) {
            chip.createSpan({ cls: 'ert-communityPreview__chipLabel', text: label });
            chip.createSpan({ text: value });
        } else {
            chip.setText(label);
        }
    };

    const previewTitleBase = websiteProject?.title || activeBook?.publicLabel || activeBook?.title;
    previewFrame.createDiv({
        cls: 'ert-communityPreview__title',
        text: previewTitleBase ? formatPreviewTitle(previewTitleBase, websiteContext) : t('ui.communityShareSection.noActiveProject')
    });
    previewFrame.createDiv({ cls: 'ert-kicker', text: t('ui.communityShareSection.sharingKicker', { mode: getModeLabels()[mode] }) });

    if (mode === 'private') {
        addDivider();
        previewFrame.createDiv({ cls: 'ert-communityPreview__note', text: getModeNotes().private });
    } else {
        // One publish, two origins. Profile and project shell fields are
        // managed on the website and shown here with their canonical
        // server-side values; only activity summaries come from this vault.
        addDivider();
        previewFrame.createDiv({ cls: 'ert-kicker', text: t('ui.communityShareSection.fromWebsiteKicker') });
        if (!isConnected) {
            previewFrame.createDiv({
                cls: 'ert-communityPreview__note',
                text: t('ui.communityShareSection.connectToLoadNote')
            });
        } else if (cachedWebsiteContext?.error) {
            previewFrame.createDiv({
                cls: 'ert-communityPreview__note',
                text: t('ui.communityShareSection.websiteLoadError', { error: cachedWebsiteContext.error })
            });
        } else if (!websiteContext) {
            previewFrame.createDiv({ cls: 'ert-communityPreview__note', text: t('ui.communityShareSection.loadingProfile') });
        } else {
            const profile = websiteContext.profile;
            const websitePills = previewFrame.createDiv({ cls: 'ert-communityPreview__pills' });
            const authorLabel = profile?.display_name && profile.handle
                ? `${profile.display_name} @${profile.handle}`
                : profile?.display_name || (profile?.handle ? `@${profile.handle}` : undefined);
            addChip(websitePills, t('ui.communityShareSection.chipAuthor'), authorLabel || t('ui.communityShareSection.notSet')); // SAFE: chip label — tells the author the website author name is still empty
            if (websiteProject) {
                addChip(websitePills, t('ui.communityShareSection.chipTitle'), websiteProject.title || t('ui.communityShareSection.notSet')); // SAFE: chip label — tells the author the website project title is still empty
                addChip(websitePills, t('ui.communityShareSection.chipStatus'), websiteProject.status
                    ? getProjectStatusLabels()[websiteProject.status] ?? websiteProject.status
                    : t('ui.communityShareSection.notSet'));
                addChip(websitePills, t('ui.communityShareSection.chipGenre'), formatWebsiteGenre(websiteProject) || t('ui.communityShareSection.notSet')); // SAFE: chip label — tells the author no website genre has been chosen
                if (websiteProject.custom_genre_label) {
                    addChip(websitePills, t('ui.communityShareSection.chipCustomGenre'), websiteProject.custom_genre_label);
                }
                addChip(websitePills, t('ui.communityShareSection.chipDescription'), websiteProject.logline || t('ui.communityShareSection.notSet')); // SAFE: chip label — tells the author the website logline is still empty
            } else {
                previewFrame.createDiv({
                    cls: 'ert-communityPreview__note',
                    text: t('ui.communityShareSection.projectNotFound')
                });
            }
        }
        const editOnWebsiteNote = previewFrame.createDiv({ cls: 'ert-communityPreview__note' });
        editOnWebsiteNote.appendText(t('ui.communityShareSection.editOnWebsite'));
        editOnWebsiteNote.createEl('a', {
            text: t('ui.communityShareSection.myShareLink'),
            href: COMMUNITY_MY_BOOKS_URL,
            attr: { target: '_blank', rel: 'noopener' }
        });

        addDivider();
        previewFrame.createDiv({ cls: 'ert-kicker', text: t('ui.communityShareSection.fromVaultKicker') });
        // Publishing targets ride along with project sync (active book), but
        // stay hidden on the website until revealed in My Books.
        previewFrame.createDiv({
            cls: 'ert-communityPreview__note',
            text: t('ui.communityShareSection.targetDatesNote')
        });
        if (communityAprCampaigns.length > 0) {
            const aprPills = previewFrame.createDiv({ cls: 'ert-communityPreview__pills' });
            communityAprCampaigns.forEach(campaign => {
                const targetBook = campaign.targetBookId
                    ? plugin.settings.books.find(book => book.id === campaign.targetBookId)
                    : activeBook;
                const frequency = campaign.updateFrequency ?? 'manual'; // SAFE: mirrors the fail-closed cadence default in AuthorProgressCampaignService
                addChip(aprPills, t('ui.communityShareSection.chipApr'), `${campaign.name} · ${targetBook?.title ?? t('ui.communityShareSection.noBook')} · ${frequency}`); // SAFE: chip label — states plainly that the campaign has no book attached
            });
            previewFrame.createDiv({
                cls: 'ert-communityPreview__note',
                text: t('ui.communityShareSection.aprLandsNote')
            });
        } else {
            previewFrame.createDiv({
                cls: 'ert-communityPreview__note',
                text: t('ui.communityShareSection.noAprNote')
            });
        }
        const PREVIEW_FIELD_LABELS: Partial<Record<CommunityShareFieldKey, string>> = {
            'activity.minutes_total': t('ui.communityShareSection.previewSessionLength'),
            'activity.words_added': t('ui.communityShareSection.previewWordsWritten'),
            'activity.session_count': t('ui.communityShareSection.previewSessions'),
            'activity.scenes_completed_by_stage': t('ui.communityShareSection.previewScenesByStage'),
            'activity.stage_mix': t('ui.communityShareSection.previewStageMix'),
            'activity.completed_scene_count': t('ui.communityShareSection.previewScenesCompleted'),
            'activity.revised_scene_count': t('ui.communityShareSection.previewScenesRevised')
        };
        const activityFieldLabels = COMMUNITY_SHARE_FIELD_KEYS
            .filter(key => settings.fieldPolicy[key] && key.startsWith('activity.'))
            .map(key => PREVIEW_FIELD_LABELS[key] ?? getFieldLabels()[key]);
        if (activityFieldLabels.length) {
            const fieldPills = previewFrame.createDiv({ cls: 'ert-communityPreview__pills' });
            activityFieldLabels.forEach(label => addChip(fieldPills, label));
            if (sendsDailyActivity(settings)) {
                addChip(fieldPills, t('ui.communityShareSection.chipPerDayTotals'));
                if (settings.fieldPolicy['activity.words_added']) {
                    addChip(fieldPills, t('ui.communityShareSection.chipWordsPerDay'));
                    previewFrame.createDiv({
                        cls: 'ert-communityPreview__note',
                        text: t('ui.communityShareSection.wordsPerDayNote')
                    });
                }
                addChip(fieldPills, t('ui.communityShareSection.chipWritingTimePattern'));
                previewFrame.createDiv({
                    cls: 'ert-communityPreview__note',
                    text: t('ui.communityShareSection.writingTimePatternNote')
                });
            }
        } else {
            previewFrame.createDiv({
                cls: 'ert-communityPreview__note',
                text: t('ui.communityShareSection.noActivityNote')
            });
        }

        addDivider();
        previewFrame.createDiv({ cls: 'ert-kicker', text: t('ui.communityShareSection.staysKicker') });
        previewFrame.createDiv({
            cls: 'ert-communityPreview__note',
            text: t('ui.communityShareSection.staysNote')
        });

        addDivider();
        previewFrame.createDiv({
            cls: 'ert-communityPreview__status',
            text: hasReadyPreview(settings)
                ? t('ui.communityShareSection.previewReady', { date: formatGeneratedAt(settings.preview.generatedAt) })
                : settings.preview.status === 'blocked'
                    ? t('ui.communityShareSection.previewUnavailable')
                    : t('ui.communityShareSection.updatingPreview')
        });
        if (settings.preview.summary) {
            previewFrame.createDiv({ cls: 'ert-communityPreview__note', text: settings.preview.summary });
        }
        if (settings.preview.previewHash) {
            const hashPills = previewFrame.createDiv({ cls: 'ert-communityPreview__pills' });
            addChip(hashPills, t('ui.communityShareSection.chipPreviewHash'), `${settings.preview.previewHash.slice(0, 12)}...`);
        }
    }

    // Regenerate the signed preview so the drawer and hash always match the chosen policy.
    void (async () => {
        const current = normalizeCommunityShareSettings(plugin.settings.communityShare);
        if (mode === 'private' || selectedFields.length === 0) {
            if (current.preview.status === 'not_generated' && !current.preview.previewHash && !current.preview.payloadHash) return;
            plugin.settings.communityShare = normalizeCommunityShareSettings({
                ...current,
                preview: {
                    status: 'not_generated',
                    generatedAt: undefined,
                    previewHash: undefined,
                    payloadHash: undefined,
                    reportPeriod: undefined,
                    summary: undefined
                }
            });
            await plugin.saveSettings();
            redraw();
            return;
        }
        try {
            const preview = await buildCommunitySharePreview(plugin);
            const live = normalizeCommunityShareSettings(plugin.settings.communityShare);
            const upToDate = live.preview.status === 'ready'
                && live.preview.previewHash === preview.previewHash
                && live.preview.payloadHash === preview.payloadHash;
            if (upToDate) return;
            const committed = commitCommunityShare(plugin, state => ({
                ...state,
                preview: {
                    status: 'ready',
                    generatedAt: new Date().toISOString(),
                    previewHash: preview.previewHash,
                    payloadHash: preview.payloadHash,
                    reportPeriod: 'weekly',
                    summary: preview.summary
                },
                lastError: state.preview.status === 'blocked' ? undefined : state.lastError
            }));
            await plugin.saveSettings();
            if (committed.scheduledPublishEnabled) {
                await syncCommunityShareIfDue(plugin);
            }
            redraw();
        } catch (error) {
            const message = error instanceof Error ? error.message : t('ui.communityShareSection.previewBuildFailed');
            const live = normalizeCommunityShareSettings(plugin.settings.communityShare);
            if (live.preview.status === 'blocked' && live.lastError === message) return;
            commitCommunityShare(plugin, state => ({
                ...state,
                preview: {
                    ...state.preview,
                    status: 'blocked',
                    previewHash: undefined,
                    payloadHash: undefined
                },
                lastError: message
            }));
            await plugin.saveSettings();
            redraw();
        }
    })();

    // The active book's focal wheel and Level 4 scene text live directly below the policy row.
    if (!isConnected) {
        clearMountedSceneTextBlock();
        workspaceBody.createDiv({
            cls: `${ERT_CLASSES.FIELD_NOTE} ert-community-disconnected-note`,
            text: t('ui.communityShareSection.workspaceDisconnectedNote'),
        });
    } else if (settings.sharingPaused || canShareTimelineToCommunity(settings)) {
        renderCommunityTimelineBlock({
            plugin,
            containerEl: workspaceBody,
            book: activeBook,
            rerender: redraw,
            releasedScenes: sceneTextCounts.released,
            openCoreBooks,
        });
        // A scene is released onto the book's shared timeline; without a source folder the Timeline block says what to do.
        if (activeBook?.sourceFolder?.trim()) {
            renderCommunitySceneTextBlock({
                plugin,
                containerEl: workspaceBody,
                book: activeBook,
                rerender: redraw,
            });
        } else {
            clearMountedSceneTextBlock();
        }
    } else {
        clearMountedSceneTextBlock();
    }

    return redraw;
}

/**
 * "Is this <book> on Community?" for each book Community holds under an older
 * key (bookRecognition.ts). Yes joins the two; No keeps them apart.
 */
function renderBookMatchQuestions(targetEl: HTMLElement, plugin: RadialTimelinePlugin, redraw: () => void): void {
    for (const match of openBookMatches(plugin)) {
        const local = (plugin.settings.books ?? []).find(book => book.id === match.key); // SAFE: no books configured means no question to show
        const row = new Setting(targetEl)
            .setName(t('ui.communityShareSection.bookMatchQuestion', { title: match.title }))
            .setDesc(t('ui.communityShareSection.bookMatchDesc', {
                matched: String(match.matched),
                total: String(match.total),
                book: local?.title || match.title
            }));
        row.settingEl.addClass('ert-book-match', 'ert-setting-two-row');
        row.addButton(button => button
            .setButtonText(t('ui.communityShareSection.bookMatchNo'))
            .onClick(() => {
                declineBookMatch(plugin, match);
                redraw();
            }));
        row.addButton(button => button
            .setButtonText(t('ui.communityShareSection.bookMatchYes'))
            .setCta()
            .onClick(async () => {
                button.setDisabled(true);
                try {
                    const { title, syncError } = await answerSameBook(plugin, match);
                    new Notice(t('ui.communityShareSection.bookMatchJoined', { title }));
                    // The books are joined. What stopped the closing book-list sync (the book was
                    // deleted, Community was disconnected, or the sync failed) is said after it.
                    if (syncError) {
                        new Notice(syncError instanceof CommunityShareError ? syncError.message : t('ui.communityShareClient.projectSyncFailed'));
                    }
                } catch (error) {
                    new Notice(error instanceof CommunityShareError ? error.message : t('ui.communityShareSection.bookJoinFailed'));
                } finally {
                    // A join can land even when a later step fails: the discarded card's website answers go either way.
                    websiteContextCache = null;
                    forgetTimelineStatus();
                    forgetSceneTextState();
                }
                redraw();
            }));
    }
}
