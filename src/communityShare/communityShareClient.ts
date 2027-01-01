import { isTimelinePreviewDocument, type TimelinePreviewDocument } from './timelinePreview';
import { SCENE_AUTHOR_AGREEMENT_VERSION } from './sceneAgreement';
import { apiVersion, normalizePath, Notice, Platform, requestUrl } from 'obsidian';
import { communityBookKeys } from './bookKeys';
import { finishDescriptionChange, pendingDescriptionChange } from './bookDescription';
import { bookIfUnchanged, clearTitleChange, connectionIdNow, hasTitleChange, nameToSend, needsCardName, pluginBookTitle, requestTitleChange, settleLabel, titleMayBeUnread, type LabelChoice } from './bookTitle';
import { hasOldLabel, labelUnsettled, readerName } from './publicLabel';
import { bookPublishTitle } from '../publishing/activeBookNotes';
import { checkBookRecognitionQuietly, recognitionHoldFor } from './bookRecognition';
import { clearKeyRefusedHere, recordKeyRefusedHere, warnIfCommunityNotConnectedHere } from './connectionHere';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { deleteSecret, getSecret, isSecretStorageAvailable, lookUpSecret, setSecret } from '../ai/credentials/secretStorage';
import { COMMUNITY_UUID_RE, canShareAprToCommunity, canShareSceneText, canShareTimelineToCommunity, deriveCommunityShareMode, expectsBookListSync, modeIncludesActivity, hasActiveCommunityConnection, hasCommunityConnection, isCommunityVaultId, normalizeCommunityShareSettings, timelineShareFor } from './communityShareSettings';
import { buildTimelineSharePayload, hasAmbiguousSceneIdHolders, sceneIdHolders, timelinePayloadFingerprint } from './timelineSharePayload';
import type { SceneTextProblem } from './sceneReleaseText';
import { readBookSharingState, readServerDisconnect, readVaultSharingState, type BookSharingState, type VaultSharingState } from './sharingState';
import { bookDisconnectedNote, refusalMessage } from './sharingWords';
import {
    readBookTransferDone,
    readBookTransferList,
    readBookTransferRead,
    readBookTransferState,
    type BookTransferDone,
    type BookTransferOffer,
    type BookTransferRead,
    type BookTransferState,
    type TransferDraftWritten,
} from './bookTransferDocument';
import { getActiveBook } from '../utils/books';
import { isPathInFolderScope } from '../utils/pathScope';
import { getConfiguredActCount } from '../utils/acts';
import {
    COMMUNITY_DAILY_BACKFILL_DAYS,
    COMMUNITY_DAILY_BACKFILL_VERSION,
    COMMUNITY_DAILY_WINDOW_DAYS,
    COMMUNITY_SHARE_REPORT_SCHEMA_VERSION,
    buildCommunityDailyEntries,
    buildCommunityHourModeMixEntries,
    buildCommunitySharePreview,
    cleanPublicString,
    communityDailyIncludesWords
} from './communitySharePreview';
import { isAnotherFoldersVaultId, rememberVaultFolder } from './vaultFolders';
import type { BookProfile, CommunityShareConnectionSettings, CommunityShareFieldKey, CommunitySharePublishHistoryEntry, CommunityShareSettings, CommunitySharingNoticeOwed, CommunityTimelineShareRecord, WritingSessionMode } from '../types/settings';
import type { SessionFeedPost } from '../services/WritingSessionLog';

// Only scripts/build-community-test.mjs may substitute the isolated test host.
const FUNCTIONS_BASE_URL = 'https://gjffqdfjcjdmqxuqlzsj.supabase.co/functions/v1';
const INSTALLATION_SECRET_ID = 'rt.community-share.installation-id';
const CONNECTION_SECRET_ID = 'rt.community-share.connection-secret';
/** This computer's copy of the vault's ID (settings.vaultId). See vaultIdToSend. */
const VAULT_ID_SECRET_ID = 'rt.community-share.vault-id';

export interface ActivationConfirmSuccess {
    connection_id: string;
    /**
     * True when Community added this computer to the vault's existing
     * connection: the vault's other computers stay connected. Absent from a
     * server older than 30 November 2026 (read as false).
     */
    added_computer?: boolean;
    connection_secret: string;
    secret_expires_at: string | null;
    profile_id: string;
    /** `null` for an activation issued without a book; the first project sync binds one. */
    project_id: string | null;
    profile_display?: string;
    project_title?: string | null;
}

interface CommunityErrorBody {
    error?: {
        code?: string;
        message?: string;
    };
}

interface PublishSuccess {
    ok: true;
    publish_id: string;
    version_id: string;
    public_slug: string;
    status: string;
    published_at: string;
    superseded_version_id?: string | null;
}

interface ReportActionSuccess {
    ok: true;
    publish_id?: string;
    connection_id?: string;
    status: string;
    revoked_at?: string;
    deleted_at?: string;
    disconnected_at?: string;
    mode?: string;
    affected_publishes?: number;
    tombstoned?: boolean;
}

export class CommunityShareError extends Error {
    code: string;
    /** The refusal body's fields beside `error` (a refusal's time and side), when it sent any. */
    details?: Record<string, unknown>;

    constructor(code: string, message: string, details?: Record<string, unknown>) {
        super(message);
        this.name = 'CommunityShareError';
        this.code = code;
        if (details) this.details = details;
    }
}

/** The server's message for a Community Share failure, or `fallback` for anything else. */
export function communityShareErrorText(error: unknown, fallback: string): string {
    return error instanceof CommunityShareError ? error.message : fallback;
}

/** A refusal body's fields beside `error`, or undefined when it has none. */
function refusalDetails(parsed: unknown): Record<string, unknown> | undefined {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
    const rest = Object.fromEntries(Object.entries(parsed as Record<string, unknown>).filter(([key]) => key !== 'error'));
    return Object.keys(rest).length > 0 ? rest : undefined;
}

function randomBase64Url(bytes: number): string {
    const buf = new Uint8Array(bytes);
    crypto.getRandomValues(buf);
    let bin = '';
    for (const b of buf) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function toHex(buf: ArrayBuffer): string {
    return [...new Uint8Array(buf)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(value: string): Promise<string> {
    return toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
}

function parseResponseJson(text: string): unknown {
    if (!text.trim()) return {};
    try {
        return JSON.parse(text);
    } catch {
        return {};
    }
}

interface OkResponse {
    ok: true;
}

function isOkResponse(value: unknown): value is OkResponse {
    return (value as Partial<OkResponse>)?.ok === true;
}

interface CommunityCallFailure {
    code: string;
    message: string;
}

/**
 * The client this installation runs, sent as ONE header on every community
 * call: `X-RT-Client: plugin=<manifest version>; obsidian=<apiVersion>;
 * platform=<macos|windows|linux|ios|android>`. The platform records it on the
 * connection (support reads it for bug reports; My Books shows it). Coarse by
 * design: versions and an OS family, never a hostname, user name, device name
 * or vault path.
 */
function communityClientHeaders(plugin: RadialTimelinePlugin): Record<string, string> {
    const parts = [`plugin=${plugin.manifest.version}`, `obsidian=${apiVersion}`];
    const platform = clientPlatform();
    if (platform) parts.push(`platform=${platform}`);
    return { 'X-RT-Client': parts.join('; ') };
}

function clientPlatform(): 'macos' | 'windows' | 'linux' | 'ios' | 'android' | null {
    if (Platform.isIosApp) return 'ios';
    if (Platform.isAndroidApp) return 'android';
    if (Platform.isMacOS) return 'macos';
    if (Platform.isWin) return 'windows';
    if (Platform.isLinux) return 'linux';
    return null;
}

/**
 * POST one community function and return its parsed success body. A non-2xx
 * answer becomes a CommunityShareError carrying the server's code and message
 * when it sent them and `failure` otherwise; a 2xx body that fails `isSuccess`
 * is an invalid_response. Callers check consent (assertStillSendable) first.
 */
export async function postCommunityFunction<T>(
    plugin: RadialTimelinePlugin,
    endpoint: string,
    body: Record<string, unknown>,
    isSuccess: (value: unknown) => value is T,
    failure: CommunityCallFailure,
    unexpectedMessage: string
): Promise<T> {
    const response = await requestUrl({
        url: `${FUNCTIONS_BASE_URL}/${endpoint}`,
        method: 'POST',
        contentType: 'application/json',
        headers: communityClientHeaders(plugin),
        body: JSON.stringify(body),
        throw: false
    });
    const parsed = parseResponseJson(response.text);
    if (response.status < 200 || response.status >= 300) {
        const error = (parsed as CommunityErrorBody).error;
        const code = error?.code || failure.code; // SAFE: non-2xx response carrying no structured code; the caller names the call that failed
        const details = refusalDetails(parsed);
        // Community says who disconnected this vault and when: the vault stops
        // calling itself connected (one place for every plugin call).
        if (code === 'connection_disconnected' && typeof body.connection_id === 'string') {
            await recordServerDisconnect(plugin, body.connection_id, details);
        }
        // This computer was removed on My Books: the key this request carried
        // opens nothing now, so it goes from this computer. The vault's
        // settings, shared with its other computers, stay as they are; this
        // computer then reads as not connected and offers to connect it again.
        if (code === 'computer_removed' && typeof body.connection_id === 'string' && typeof body.current_secret === 'string') {
            await forgetThisComputersKey(plugin, body.connection_id, body.current_secret);
        }
        // Community no longer accepts this key: recorded on this computer only
        // (its Community tab and launch notice say so), and said once now.
        if ((code === 'connection_secret_invalid' || code === 'connection_secret_expired') && typeof body.current_secret === 'string'
            && await recordKeyRefusedHere(plugin.app, body.current_secret)) {
            warnIfCommunityNotConnectedHere(plugin).catch((notShown: unknown) => console.warn('Community: the key notice could not be shown.', notShown));
        }
        throw new CommunityShareError(
            code,
            refusalMessage(code, details)
                ?? (error?.message || failure.message), // SAFE: user-facing text used only when the error body carries no message
            details
        );
    }
    // Clearing the refusal record is bookkeeping: a failure there must not turn
    // Community's successful answer into an error.
    if (typeof body.current_secret === 'string') {
        await clearKeyRefusedHere(plugin.app, body.current_secret)
            .catch((notCleared: unknown) => console.warn('Community: the key refusal record could not be cleared.', notCleared));
    }
    if (!isSuccess(parsed)) {
        throw new CommunityShareError('invalid_response', unexpectedMessage);
    }
    return parsed;
}

function isActivationConfirmSuccess(value: unknown): value is ActivationConfirmSuccess {
    const body = value as Partial<ActivationConfirmSuccess>;
    return typeof body?.connection_id === 'string'
        && typeof body.connection_secret === 'string'
        && typeof body.profile_id === 'string'
        && (typeof body.project_id === 'string' || body.project_id === null);
}

function isPublishSuccess(value: unknown): value is PublishSuccess {
    const body = value as Partial<PublishSuccess>;
    return body?.ok === true
        && typeof body.publish_id === 'string'
        && typeof body.version_id === 'string'
        && typeof body.public_slug === 'string'
        && typeof body.published_at === 'string';
}

function isReportActionSuccess(value: unknown): value is ReportActionSuccess {
    const body = value as Partial<ReportActionSuccess>;
    return body?.ok === true && typeof body.status === 'string';
}

let keysStoredHere = 0;

/**
 * How many connection keys this computer has stored since Obsidian started.
 * Adding this computer to a vault again leaves the vault's settings as they
 * are, so this is the only sign that a different key is in use.
 */
export function connectionKeysStoredHere(): number {
    return keysStoredHere;
}

function connectionSecretId(): string {
    return CONNECTION_SECRET_ID;
}

/** What Community shows of this vault's report, as its history tells it. */
export function latestReportState(settings: CommunityShareSettings): 'live' | 'revoked' | 'deleted' | 'none' {
    for (let index = settings.publishHistory.length - 1; index >= 0; index -= 1) {
        const entry = settings.publishHistory[index];
        if (entry.status !== 'success') continue;
        if (entry.action === 'publish' || entry.action === 'sync') return 'live';
        if (entry.action === 'revoke') return 'revoked';
        if (entry.action === 'delete') return 'deleted';
    }
    return 'none';
}

function latestPublishId(settings: CommunityShareSettings): string | null {
    for (let index = settings.publishHistory.length - 1; index >= 0; index--) {
        const entry = settings.publishHistory[index];
        if ((entry?.action === 'publish' || entry?.action === 'sync') && entry.status === 'success' && entry.publishId) {
            return entry.publishId;
        }
    }
    return null;
}

async function getConnectedSecret(plugin: RadialTimelinePlugin, settings: CommunityShareSettings): Promise<string> {
    if (!settings.connection.connectionId || !settings.connection.secretId) {
        throw new CommunityShareError('connection_required', t('ui.communityShareClient.connectFirst'));
    }
    const secret = await getSecret(plugin.app, settings.connection.secretId);
    if (!secret) {
        throw new CommunityShareError('connection_secret_missing', t('ui.communityShareClient.secretMissing'));
    }
    return secret;
}

function appendHistory(
    settings: CommunityShareSettings,
    entry: CommunitySharePublishHistoryEntry
): CommunitySharePublishHistoryEntry[] {
    return [...settings.publishHistory, entry]; // SAFE: normalizeCommunityShareSettings keeps the recent ones
}

/**
 * Write Community Share settings against the state that is live NOW, not a
 * snapshot taken before an await. Every mutator here awaits (secret storage,
 * preview build, the network) and the author can click Pause, Resume, or
 * Disconnect in that window; spreading a pre-await snapshot back over the
 * settings silently reverted those clicks. Callers keep their pre-await
 * snapshot for gating and for values they computed from it, and pass an
 * updater that layers only their own changes onto the live state.
 */
export function commitCommunityShare(
    plugin: RadialTimelinePlugin,
    update: (live: CommunityShareSettings) => CommunityShareSettings
): CommunityShareSettings {
    const live = normalizeCommunityShareSettings(plugin.settings.communityShare);
    const next = normalizeCommunityShareSettings(update(live));
    plugin.settings.communityShare = next;
    return next;
}

/**
 * Community answered that this connection was disconnected (on Community, in
 * another copy of this vault, or when another vault took the book). The vault
 * is disconnected here too, as a local Disconnect leaves it, and keeps who and
 * when for the badge. An answer for a connection this vault has since replaced
 * changes nothing.
 */
async function recordServerDisconnect(plugin: RadialTimelinePlugin, connectionId: string, details: Record<string, unknown> | undefined): Promise<void> {
    const before = normalizeCommunityShareSettings(plugin.settings.communityShare);
    if (before.connection.connectionId !== connectionId || before.connection.status !== 'connected') return;
    const disconnect = readServerDisconnect(details);
    const at = disconnect.at ?? new Date().toISOString();
    const secretId = before.connection.secretId;
    let recorded = false;
    commitCommunityShare(plugin, live => {
        if (live.connection.connectionId !== connectionId || live.connection.status !== 'connected') return live;
        recorded = true;
        return {
            ...live,
            scheduledPublishEnabled: false,
            sharingPaused: false,
            sharingPausedAt: undefined,
            sharingNoticeOwed: undefined,
            connection: {
                ...live.connection,
                status: 'disconnected',
                disconnectedAt: at,
                serverDisconnect: disconnect,
                lastSyncedPayloadHash: undefined,
                secretId: undefined,
                bookListSyncedAt: undefined,
                bookListSyncError: undefined,
                bookListSyncFailedAt: undefined
            },
            publishHistory: appendHistory(live, {
                id: `disconnect-${at}`,
                action: 'disconnect',
                status: 'success',
                at,
                message: 'Radial Timeline Community confirmed the disconnection.'
            }),
            lastError: undefined
        };
    });
    if (!recorded) return;
    // The key no longer opens anything on Community.
    if (secretId && !await deleteSecret(plugin.app, secretId)) {
        console.warn('Community Share: the disconnected connection secret could not be deleted.');
    }
    await plugin.saveSettings();
}

/**
 * Delete this computer's key for the vault's connection, only when it is still
 * the key Community refused: an answer that arrives after this computer was
 * connected again must not take its new key. Nothing in the vault's settings
 * changes.
 */
async function forgetThisComputersKey(plugin: RadialTimelinePlugin, connectionId: string, refusedSecret: string): Promise<void> {
    const live = normalizeCommunityShareSettings(plugin.settings.communityShare);
    if (live.connection.connectionId !== connectionId || !live.connection.secretId) return;
    if (await getSecret(plugin.app, live.connection.secretId) !== refusedSecret) return;
    if (!await deleteSecret(plugin.app, live.connection.secretId)) {
        console.warn('Community Share: the removed computer\'s connection key could not be deleted.');
    }
}

/**
 * The connection a connected vault's synced settings name, sent with a
 * connection code: Community uses a code from "Add a computer to this vault"
 * only when it names the vault the code was made for. Null when the vault is
 * not connected.
 */
export function connectedVaultConnectionId(settings: CommunityShareSettings): string | null {
    const id = settings.connection.connectionId;
    return settings.connection.status === 'connected' && typeof id === 'string' && COMMUNITY_UUID_RE.test(id) ? id : null;
}

/**
 * True when Community added this computer to the connection the vault already
 * had (`added_computer`), and that is the connection the vault's settings name.
 */
export function joinedVaultConnection(settings: CommunityShareSettings, confirmed: ActivationConfirmSuccess): boolean {
    return confirmed.added_computer === true
        && connectedVaultConnectionId(settings)?.toLowerCase() === confirmed.connection_id.toLowerCase();
}

async function getOrCreateInstallationId(plugin: RadialTimelinePlugin): Promise<string> {
    const existing = await getSecret(plugin.app, INSTALLATION_SECRET_ID);
    if (existing) return existing;

    const next = `rtpi_${randomBase64Url(24)}`;
    const stored = await setSecret(plugin.app, INSTALLATION_SECRET_ID, next);
    if (!stored) {
        throw new CommunityShareError('secret_storage_unavailable', t('ui.communityShareClient.secretStorageUnavailable'));
    }
    return next;
}

/**
 * The vault's ID, sent with its writing days so Community counts them once.
 * The settings decide: Sync gives the vault's computers the same ones. This
 * computer keeps a copy, for two cases:
 * - the settings were lost or started again: the vault gets its ID back;
 * - two computers each made an ID before their settings met: the one whose ID
 *   the settings don't hold names it once more as `former`, and Community puts
 *   what was sent under it together with the rest.
 * An ID that came with a copied folder is another vault's (vaultFolders.ts):
 * this one takes its own back, or makes one, and names nothing as given up.
 */
async function vaultIdToSend(plugin: RadialTimelinePlugin): Promise<{ id: string; former?: string } | null> {
    const { id: inSettings, copy: kept, copyUnreadable } = await vaultIdsHere(plugin);
    if (inSettings && !isAnotherFoldersVaultId(plugin, inSettings)) {
        if (!kept && !copyUnreadable) await keepVaultId(plugin, inSettings);
        rememberVaultFolder(plugin, inSettings);
        return { id: inSettings, former: kept === inSettings ? undefined : kept };
    }
    // The copy may be there: a new ID would take its place. The next sync tries again.
    if (copyUnreadable) return null;

    const id = ownVaultId(inSettings, kept);
    commitCommunityShare(plugin, live => ({ ...live, vaultId: id }));
    if (id !== kept) await keepVaultId(plugin, id);
    rememberVaultFolder(plugin, id);
    await plugin.saveSettings();
    return { id };
}

/** The ID of a vault whose settings hold none, or another vault's: its own from before, or a new one. */
function ownVaultId(inSettings: string | undefined, kept: string | undefined): string {
    return kept && kept !== inSettings ? kept : `rtv_${randomBase64Url(24)}`;
}

async function vaultIdsHere(plugin: RadialTimelinePlugin): Promise<{ id?: string; copy?: string; copyUnreadable: boolean }> {
    const { entry, failed } = await lookUpSecret(plugin.app, VAULT_ID_SECRET_ID);
    return {
        id: normalizeCommunityShareSettings(plugin.settings.communityShare).vaultId,
        copy: isCommunityVaultId(entry?.value) ? entry.value : undefined,
        copyUnreadable: failed
    };
}

/**
 * For a sync whose report is unchanged: does this vault's ID still have to be
 * settled with Community? A connected computer without a copy of the ID keeps
 * one now, because another computer may be the one that sends the reports.
 */
async function isVaultIdUnsettled(plugin: RadialTimelinePlugin, secretId: string): Promise<boolean> {
    const { id, copy, copyUnreadable } = await vaultIdsHere(plugin);
    if (!id) return false;
    if (isAnotherFoldersVaultId(plugin, id)) return true;
    if (!copy && !copyUnreadable && await getSecret(plugin.app, secretId)) {
        await keepVaultId(plugin, id);
        rememberVaultFolder(plugin, id);
    }
    return copy !== undefined && copy !== id;
}

async function keepVaultId(plugin: RadialTimelinePlugin, id: string): Promise<void> {
    if (!await setSecret(plugin.app, VAULT_ID_SECRET_ID, id)) {
        console.warn('Community Share: this computer could not keep its copy of the vault\'s ID.');
    }
}

async function cleanupUnstoredConnection(plugin: RadialTimelinePlugin, connectionId: string, currentSecret: string): Promise<void> {
    try {
        await requestUrl({
            url: `${FUNCTIONS_BASE_URL}/community-share-disconnect`,
            method: 'POST',
            contentType: 'application/json',
            headers: communityClientHeaders(plugin),
            body: JSON.stringify({
                connection_id: connectionId,
                current_secret: currentSecret,
                mode: 'disconnect_only'
            }),
            throw: false
        });
    } catch {
        // Best effort only. The user can generate a fresh website connection code.
    }
}

/**
 * Use a code from My Books. With `joinConnectionId` (Pick your vault: the
 * vault the author picked, or the one this vault's settings name), this
 * computer joins that vault with its own key and the vault's other computers
 * keep theirs. Without it, the code connects the vault as before; `newVault`
 * says that it is none of the vaults listed, if any are.
 */
export async function confirmCommunityShareActivation(
    plugin: RadialTimelinePlugin,
    activationToken: string,
    options: { joinConnectionId?: string; newVault?: boolean } = {}
): Promise<ActivationConfirmSuccess> {
    const token = activationToken.trim();
    if (token.length < 16) {
        throw new CommunityShareError('invalid_activation_token', t('ui.communityShareClient.pasteFullCode'));
    }
    if (!isSecretStorageAvailable(plugin.app)) {
        throw new CommunityShareError('secret_storage_unavailable', t('ui.communityShareClient.secretStorageUnavailable'));
    }

    // Read before the code is used: without this computer's copy of the ID there is no telling whether a new
    // vault has one of its own.
    const vaultIds = await vaultIdsHere(plugin);
    if (options.newVault && vaultIds.id && vaultIds.copyUnreadable) {
        throw new CommunityShareError('secret_storage_unavailable', t('ui.communityShareClient.secretStorageUnavailable'));
    }

    const installationId = await getOrCreateInstallationId(plugin);
    const pluginInstallationIdHash = await sha256Hex(installationId);
    // The connection this vault already belongs to, from its synced settings.
    // When the code is for that very connection, Community adds this computer
    // to the vault and the vault's other computers stay connected.
    const vaultConnectionId = connectedVaultConnectionId(normalizeCommunityShareSettings(plugin.settings.communityShare));
    const join = options.joinConnectionId;
    // Community refuses a join that names another vault than the one these
    // settings name. The vault's own connection is sent only when it is the
    // one joined; a picked vault replaces a connection Community no longer
    // lists as live.
    const namedVault = join ? (vaultConnectionId === join ? join : null) : vaultConnectionId;
    const parsed = await postCommunityFunction(
        plugin,
        'community-activation-confirm',
        {
            activation_token: token,
            plugin_installation_id_hash: pluginInstallationIdHash,
            // Declares that this client accepts a null-project confirm. The
            // server refuses a project-less token to clients that omit this
            // (409 plugin_update_required) instead of consuming the token.
            supports_projectless_activation: true,
            // This plugin can take a code from "Add a computer to this vault".
            // Community uses such a code only for the vault it was made for,
            // and refuses it (every key as it was) when this computer doesn't
            // have the vault's settings yet.
            supports_add_computer: true,
            ...(join ? { supports_pick_vault: true, join_connection_id: join } : {}),
            ...(namedVault ? { vault_connection_id: namedVault } : {})
        },
        isActivationConfirmSuccess,
        { code: 'activation_failed', message: t('ui.communityShareClient.activationFailed') },
        t('ui.communityShareClient.activationUnexpected')
    );

    const secretId = connectionSecretId();
    // The connection secret lives under a fixed key, so a reconnect/replace
    // overwrites whatever is already stored. Capture the prior value first and,
    // if the new write fails to verify, restore it (best effort) before we
    // clean up the new server-side connection — otherwise a failed replace
    // would destroy the still-referenced working secret of the old connection.
    const priorSecret = await getSecret(plugin.app, secretId);
    const storedSecret = await setSecret(plugin.app, secretId, parsed.connection_secret);
    const verifiedSecret = storedSecret ? await getSecret(plugin.app, secretId) : null;
    if (verifiedSecret !== parsed.connection_secret) {
        if (priorSecret && priorSecret !== parsed.connection_secret) {
            await setSecret(plugin.app, secretId, priorSecret);
        }
        // A computer added to the vault: disconnecting would stop the vault's
        // other computers too. The unused key stays on Community, where the
        // author removes it on My Books.
        if (parsed.added_computer === true) {
            throw new CommunityShareError(
                'secret_storage_failed',
                t('ui.communityShareClient.addedComputerSecretSaveFailed')
            );
        }
        await cleanupUnstoredConnection(plugin, parsed.connection_id, parsed.connection_secret);
        throw new CommunityShareError(
            'secret_storage_failed',
            t('ui.communityShareClient.secretSaveFailed')
        );
    }
    keysStoredHere++;

    const current = normalizeCommunityShareSettings(plugin.settings.communityShare);
    // This computer joined the vault's own connection: the vault's record
    // (shared with its other computers through Sync) stays as it is. Only the
    // key, kept on this computer, is new.
    if (joinedVaultConnection(current, parsed)) {
        plugin.settings.communityShare = normalizeCommunityShareSettings({
            ...current,
            connection: { ...current.connection, secretId },
            lastError: undefined
        });
        await plugin.saveSettings();
        return parsed;
    }
    // A new connection starts each book's timeline record afresh too: an error from the old
    // connection (a missing or rejected key, say) is not this one's, and the next send reports
    // anything still wrong.
    const timelineShares = current.timelineShares
        ? Object.fromEntries(Object.entries(current.timelineShares).map(([bookId, record]) => [bookId, { ...record, lastError: undefined }]))
        : undefined;
    // This is none of the vaults Community lists, or another folder on this
    // computer has the ID. A vault made by copying another's folder came
    // with that vault's ID, but without this computer's copy of it, which
    // Obsidian keeps per vault: it gets its own.
    const copied = vaultIds.id !== undefined && !vaultIds.copyUnreadable
        && (isAnotherFoldersVaultId(plugin, vaultIds.id) || (options.newVault === true && vaultIds.copy !== vaultIds.id));
    const vaultId = copied ? ownVaultId(vaultIds.id, vaultIds.copy) : current.vaultId;
    if (copied && vaultId) {
        await keepVaultId(plugin, vaultId);
        rememberVaultFolder(plugin, vaultId);
    }
    plugin.settings.communityShare = normalizeCommunityShareSettings({
        ...current,
        vaultId,
        enabled: true,
        sharingPaused: false,
        // Automatic sharing was agreed for the account it began on, not for another one.
        scheduledPublishEnabled: current.scheduledPublishEnabled && current.connection.profileId === parsed.profile_id,
        // A notice owed to the old connection is not this one's to tell.
        sharingNoticeOwed: undefined,
        timelineShares,
        connection: {
            ...current.connection,
            status: 'connected',
            connectionId: parsed.connection_id,
            profileId: parsed.profile_id,
            projectId: parsed.project_id,
            connectedAt: new Date().toISOString(),
            lastSyncedAt: new Date().toISOString(),
            secretId,
            // A new connection starts its own book-list sync record.
            bookListSyncedAt: undefined,
            bookListSyncError: undefined,
            bookListSyncFailedAt: undefined
        },
        preview: {
            ...current.preview,
            status: 'stale'
        },
        lastError: undefined
    });
    await plugin.saveSettings();
    return parsed;
}

function assertReportPublishAllowed(settings: CommunityShareSettings, mode: 'manual' | 'scheduled'): void {
    if (settings.audience !== 'public' || settings.tier < 1 || settings.tier > 4
        || !settings.manualPublishEnabled || (mode === 'scheduled' && !settings.scheduledPublishEnabled)) {
        throw new CommunityShareError('publish_locked', t('ui.communityShareClient.publishLocked'));
    }
}

export async function publishCommunityShareReport(
    plugin: RadialTimelinePlugin,
    mode: 'manual' | 'scheduled' = 'manual'
): Promise<PublishSuccess> {
    const current = normalizeCommunityShareSettings(plugin.settings.communityShare);
    // Re-read the paused flag at the moment of publish: a Pause clicked after a
    // sync path passed its own paused-check but before reaching this call must
    // still stop the payload from leaving. Resume clears the flag before it
    // syncs, so the explicit resume path is unaffected.
    if (current.sharingPaused) {
        throw new CommunityShareError('sharing_paused', t('ui.communityShareClient.pausedResumeFirst'));
    }
    if (!hasActiveCommunityConnection(current)) {
        throw new CommunityShareError('connection_required', t('ui.communityShareClient.connectBeforeSharing'));
    }
    assertReportPublishAllowed(current, mode);
    if (current.preview.status !== 'ready' || !current.preview.previewHash || !current.preview.payloadHash) {
        throw new CommunityShareError('preview_required', t('ui.communityShareClient.previewRequired'));
    }

    const currentSecret = await getSecret(plugin.app, current.connection.secretId);
    if (!currentSecret) {
        throw new CommunityShareError('connection_secret_missing', t('ui.communityShareClient.secretMissing'));
    }

    const preview = await buildCommunitySharePreview(plugin);
    if (preview.previewHash !== current.preview.previewHash || preview.payloadHash !== current.preview.payloadHash) {
        throw new CommunityShareError('preview_stale', t('ui.communityShareClient.previewOutOfDate'));
    }
    const live = assertStillSendable(plugin, current.connection);
    assertReportPublishAllowed(live, mode);
    const fieldsChanged = Object.entries(current.fieldPolicy).some(([key, enabled]) => live.fieldPolicy[key as CommunityShareFieldKey] !== enabled);
    if (fieldsChanged || live.tier !== current.tier || live.preview.status !== 'ready'
        || live.preview.previewHash !== preview.previewHash || live.preview.payloadHash !== preview.payloadHash) {
        throw new CommunityShareError('preview_stale', t('ui.communityShareClient.sharingChangedWhilePreparing'));
    }

    const parsed = await postCommunityFunction(
        plugin,
        'community-share-publish',
        {
            connection_id: current.connection.connectionId,
            current_secret: currentSecret,
            publish_mode: mode,
            audience: 'public',
            tier: current.tier,
            field_manifest: preview.fieldManifest,
            redaction_manifest: preview.redactionManifest,
            payload: preview.payload,
            schema_version: COMMUNITY_SHARE_REPORT_SCHEMA_VERSION,
            preview_hash: preview.previewHash,
            report_period: preview.reportPeriod,
            // Outside the hashes: Community refuses the report when its book is another one by now.
            ...(preview.bookId ? { plugin_book_key: communityBookKeys(plugin).send(preview.bookId) } : {})
        },
        isPublishSuccess,
        { code: 'publish_failed', message: t('ui.communityShareClient.publishFailed') },
        t('ui.communityShareClient.publishUnexpected')
    );

    // The payload has left; record that against the live state so a Pause or
    // Disconnect that landed while the request was in flight is kept.
    commitCommunityShare(plugin, live => ({
        ...live,
        connection: {
            ...live.connection,
            publicSlug: parsed.public_slug,
            lastSyncedAt: parsed.published_at,
            lastSyncedPayloadHash: preview.payloadHash
        },
        preview: {
            ...live.preview,
            status: 'stale'
        },
        publishHistory: [
            ...live.publishHistory,
            {
                id: parsed.version_id,
                action: mode === 'scheduled' ? 'sync' : 'publish',
                status: 'success',
                at: parsed.published_at,
                publishId: parsed.publish_id,
                versionId: parsed.version_id,
                publicSlug: parsed.public_slug,
                message: mode === 'scheduled' ? 'Shared data refreshed automatically.' : 'Sharing published to the community site.'
            }
        ],
        lastError: undefined
    }));
    // The report is out even when this save fails.
    try { await plugin.saveSettings(); } finally { await takeOfflineIfPrivate(plugin, current); }
    return parsed;
}

const takingOffline = new WeakMap<RadialTimelinePlugin, Promise<void>>();

/**
 * Private means no report on Community. A report can finish sending after the
 * author chose Private, so both ends look: the send once it is recorded, and
 * the level menu once Private is saved. Whichever is second sees the two and
 * takes the report offline. If that fails, the vault stays Private and sends
 * nothing, the error says so, and every regular sync tries again until the
 * report is down (runShareSync).
 */
export async function takeOfflineIfPrivate(plugin: RadialTimelinePlugin, sentAt: CommunityShareSettings): Promise<void> {
    const running = takingOffline.get(plugin);
    if (running) return running;
    const live = normalizeCommunityShareSettings(plugin.settings.communityShare);
    if (deriveCommunityShareMode(live) !== 'private' || latestReportState(live) !== 'live'
        || live.connection.status !== 'connected' || !isSameConnection(live.connection, sentAt.connection)) return;
    const work = (async () => {
        try {
            await revokeCommunityShareReport(plugin);
        } catch (error) {
            console.warn('The report could not be taken offline after Private was chosen:', error instanceof Error ? error.message : error);
            const message = t('ui.communityShareSection.takeOfflineLater');
            // On the page until the report is down.
            if (isSameConnection(normalizeCommunityShareSettings(plugin.settings.communityShare).connection, sentAt.connection)
                && plugin.settings.communityShare?.lastError !== message) {
                commitCommunityShare(plugin, now => ({ ...now, lastError: message }));
                await plugin.saveSettings();
            }
            throw new CommunityShareError('take_offline_failed', message);
        }
    })();
    takingOffline.set(plugin, work);
    try { await work; } finally { takingOffline.delete(plugin); }
}

interface AprUploadSuccess {
    ok: boolean;
    status: 'private' | 'active';
    teaser_level: string;
    public_url: string | null;
    updated_at: string;
}

interface ProjectSyncSuccess {
    description_edits_supported?: boolean;
    ok: boolean;
    created: number;
    updated: number;
    projects: Array<{ id: string; book_key: string; title: string; visibility: string }>;
    /** The connection's bound project after this sync (null while unbound); absent on servers that predate project-less activation. */
    connection_project_id?: string | null;
    /**
     * Books of this batch the author disconnected from this vault on Community
     * ("Disconnect this book from the vault"): the sync made nothing for them
     * and they are not in `projects`. Absent on servers before 2026-11-22.
     */
    disconnected?: ProjectSyncDisconnectedBook[];
    /**
     * Books whose Description Community refused to show (its content screen):
     * stored empty there, the rest of the book synced. Absent on servers before
     * 2026-12-11.
     */
    descriptions_refused?: Array<{ book_key: string; title: string; message: string }>;
}

interface ProjectSyncDisconnectedBook {
    book_key: string;
    at: string;
}

export interface CommunityShareContextProfile {
    handle: string | null;
    display_name: string | null;
    avatar_url: string | null;
    member_role: string | null;
}

export interface CommunityShareContextProject {
    id: string;
    plugin_book_key: string | null;
    title: string;
    logline: string | null;
    status: string | null;
    genre_l1: string | null;
    genre_l2: string | null;
    genre_l3: string | null;
    custom_genre_label: string | null;
    visibility: string;
}

export interface CommunityShareContext {
    ok: true;
    connected_project_id: string | null;
    profile: CommunityShareContextProfile | null;
    projects: CommunityShareContextProject[];
}

function isAprUploadSuccess(value: unknown): value is AprUploadSuccess {
    const v = value as AprUploadSuccess;
    return !!v && v.ok === true && (v.status === 'private' || v.status === 'active');
}

function isProjectSyncSuccess(value: unknown): value is ProjectSyncSuccess {
    const v = value as ProjectSyncSuccess;
    return !!v && v.ok === true && Array.isArray(v.projects)
        && (v.connection_project_id === undefined || v.connection_project_id === null || typeof v.connection_project_id === 'string')
        && (v.disconnected === undefined || (Array.isArray(v.disconnected) && v.disconnected.every(isProjectSyncDisconnectedBook)));
}

function isProjectSyncDisconnectedBook(value: unknown): value is ProjectSyncDisconnectedBook {
    const v = value as ProjectSyncDisconnectedBook;
    return !!v && typeof v.book_key === 'string' && typeof v.at === 'string' && !Number.isNaN(Date.parse(v.at));
}

function isCommunityShareContext(value: unknown): value is CommunityShareContext {
    const v = value as CommunityShareContext;
    return !!v && v.ok === true && Array.isArray(v.projects);
}

/**
 * Whether the LIVE settings still permit a request to leave. Every sender
 * awaits (secret storage, preview or aggregate builds) between its gate and
 * its send, and Pause or Disconnect can land in that window. A disconnect
 * clears local state even when the server call fails, so a secret fetched
 * before it must not be usable after it. Checked immediately before each
 * `requestUrl`; `allowPaused` is for author actions that must work while
 * paused (revoke) and for read-only lookups. `anyLevel` (assertStillSendable)
 * is for the two calls that work at every sharing level, Private included:
 * Desk Lamps (plan D12) and the Mailbox read. The captured connection
 * identity must still match: a replacement connection cannot authorize an
 * old secret.
 */
function isStillSendable(live: CommunityShareSettings, expected: CommunityShareConnectionSettings, allowPaused = false): boolean {
    if (!live.enabled || live.connection.status !== 'connected' || !live.connection.connectionId) return false;
    if (!allowPaused && live.sharingPaused) return false;
    return isSameConnection(live.connection, expected);
}

function isSameConnection(live: CommunityShareConnectionSettings, expected: CommunityShareConnectionSettings): boolean {
    return live.connectionId === expected.connectionId
        && live.secretId === expected.secretId
        && live.projectId === expected.projectId
        && live.profileId === expected.profileId;
}

export function assertStillSendable(plugin: RadialTimelinePlugin, expected: CommunityShareConnectionSettings, allowPaused = false, anyLevel = false): CommunityShareSettings {
    const live = normalizeCommunityShareSettings(plugin.settings.communityShare);
    if ((!live.enabled && !anyLevel) || live.connection.status !== 'connected' || !live.connection.connectionId) {
        throw new CommunityShareError('connection_required', t('ui.communityShareClient.disconnectedBeforeSend'));
    }
    if (!allowPaused && live.sharingPaused) {
        throw new CommunityShareError('sharing_paused', t('ui.communityShareClient.pausedBeforeSend'));
    }
    if (!isSameConnection(live.connection, expected)) {
        throw new CommunityShareError('connection_changed', t('ui.communityShareClient.connectionChangedBeforeSend'));
    }
    return live;
}

/**
 * An active connection with a stored secret. A bound project is NOT required
 * here: a connection activated without a book carries `projectId: null` until
 * the first project sync binds one, and context + sync must run in that state.
 * Callers that need a bound project check it themselves via
 * `requireBoundProject`. `anyLevel` (Desk Lamps and the Mailbox read) accepts
 * a connection at every sharing level, Private included.
 */
export async function requireActiveConnection(plugin: RadialTimelinePlugin, anyLevel = false): Promise<{
    connectionId: string;
    currentSecret: string;
    connection: CommunityShareConnectionSettings;
}> {
    const current = normalizeCommunityShareSettings(plugin.settings.communityShare);
    // hasActiveCommunityConnection is hasCommunityConnection plus Community on.
    if (!hasCommunityConnection(current) || (!anyLevel && !current.enabled)) {
        throw new CommunityShareError('connection_required', t('ui.communityShareClient.connectBeforeSync'));
    }
    const currentSecret = await getSecret(plugin.app, current.connection.secretId);
    if (!currentSecret) {
        throw new CommunityShareError('connection_secret_missing', t('ui.communityShareClient.secretMissing'));
    }
    return {
        connectionId: current.connection.connectionId,
        currentSecret,
        connection: current.connection
    };
}

/**
 * Calls that attach data to a project (APR upload, session posts) need the
 * connection bound to one. The server answers `409 project_required` for an
 * unbound connection; this is the same refusal raised before the request
 * leaves, so the author gets the fix rather than a failed upload.
 */
function requireBoundProject(connection: CommunityShareConnectionSettings): string {
    if (!connection.projectId) {
        throw new CommunityShareError('project_required', t('ui.communityShareClient.syncBookFirst'));
    }
    return connection.projectId;
}

/**
 * Send a campaign's rendered APR (portable SVG) to the community website.
 * The artifact arrives PRIVATE on the author's My Books page; activating
 * public display is a website-only action per the share-surfaces contract.
 */
export async function uploadAprToCommunity(
    plugin: RadialTimelinePlugin,
    args: {
        svg: string;
        width: number;
        height: number;
        teaserLevel: 'ring' | 'scenes' | 'colors' | 'full';
        updateFrequency: 'manual' | 'daily' | 'weekly' | 'monthly';
        bookKey: string;
        campaignLabel?: string;
    }
): Promise<AprUploadSuccess> {
    const current = normalizeCommunityShareSettings(plugin.settings.communityShare);
    if (!canShareAprToCommunity(current)) {
        throw new CommunityShareError(
            'sharing_level_required',
            t('ui.communityShareClient.aprLevelRequired')
        );
    }
    const { connectionId, currentSecret, connection } = await requireActiveConnection(plugin);
    requireBoundProject(connection);
    const bookKey = args.bookKey.trim();
    if (!bookKey) {
        throw new CommunityShareError('project_mapping_required', t('ui.communityShareClient.aprBookRequired'));
    }
    const live = assertStillSendable(plugin, connection);
    if (!canShareAprToCommunity(live)) {
        throw new CommunityShareError('sharing_level_required', t('ui.communityShareClient.aprLevelChanged'));
    }

    const parsed = await postCommunityFunction(
        plugin,
        'community-apr-upload',
        {
            connection_id: connectionId,
            current_secret: currentSecret,
            plugin_book_key: communityBookKeys(plugin).send(bookKey),
            teaser_level: args.teaserLevel,
            update_frequency: args.updateFrequency,
            svg: args.svg,
            width: args.width,
            height: args.height,
            campaign_label: args.campaignLabel?.slice(0, 60)
        },
        isAprUploadSuccess,
        { code: 'apr_upload_failed', message: t('ui.communityShareClient.aprUploadFailed') },
        t('ui.communityShareClient.aprUploadUnexpected')
    );
    return parsed;
}

/**
 * Read the canonical website-managed share identity a publish attaches to:
 * profile identity plus each project shell's public fields (title, logline,
 * status, genre path, custom genre label, visibility). READ-only — the
 * Complete Preview renders these as "From your website profile" instead of
 * plugin-local stand-ins.
 */
export async function fetchCommunityShareContext(plugin: RadialTimelinePlugin): Promise<CommunityShareContext> {
    const { connectionId, currentSecret, connection } = await requireActiveConnection(plugin);
    assertStillSendable(plugin, connection, true);

    const keys = communityBookKeys(plugin);
    const parsed = await postCommunityFunction(
        plugin,
        'community-share-context',
        {
            connection_id: connectionId,
            current_secret: currentSecret
        },
        isCommunityShareContext,
        { code: 'share_context_failed', message: t('ui.communityShareClient.shareContextFailed') },
        t('ui.communityShareClient.shareContextUnexpected')
    );
    for (const project of parsed.projects) {
        if (project.plugin_book_key) project.plugin_book_key = keys.local(project.plugin_book_key);
    }
    return parsed;
}

/** community-mailbox: the website account chip's mailbox facts for this member. */
export interface CommunityMailboxAnswer {
    ok: true;
    /** The member's requests with a team reply they have not seen. */
    support_unread: number;
    /** The member's questions with unread replies; latest_post_id is the newest (null when count is 0). */
    replies: { count: number; latest_post_id: string | null };
    /** Desk Lamp invites waiting on the member (answered on My Books). */
    desk_lamp_invites: number;
    studio?: { questions: number; followups: number; replies: number };
    /** Community admins only: unread requests and requests awaiting a reply. */
    admin: { unread: number; awaiting: number } | null;
}

function isCount(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export function isCommunityMailboxAnswer(value: unknown): value is CommunityMailboxAnswer {
    if (!value || typeof value !== 'object') return false;
    const answer = value as Partial<CommunityMailboxAnswer>;
    const replies = answer.replies;
    const admin = answer.admin;
    return answer.ok === true
        && isCount(answer.support_unread)
        && isCount(answer.desk_lamp_invites)
        && (answer.studio === undefined || !!answer.studio && isCount(answer.studio.questions)
            && isCount(answer.studio.followups) && isCount(answer.studio.replies))
        && !!replies && isCount(replies.count)
        // The question id becomes part of a link: only a UUID is accepted.
        && (replies.count === 0
            ? replies.latest_post_id === null
            : typeof replies.latest_post_id === 'string' && COMMUNITY_UUID_RE.test(replies.latest_post_id))
        && (admin === null || (!!admin && isCount(admin.unread) && isCount(admin.awaiting)));
}

/**
 * Read the connected member's Community mailbox for the timeline title bar.
 * READ-only: nothing is marked seen (reading happens on the website), and
 * nothing about the author's writing is sent. So it is allowed while sharing
 * is paused and at the Private level: pausing or choosing Private stops your
 * writing leaving, not reading your own replies (Eric, 2026-10-03).
 */
export async function fetchCommunityMailbox(plugin: RadialTimelinePlugin): Promise<CommunityMailboxAnswer> {
    const { connectionId, currentSecret, connection } = await requireActiveConnection(plugin, true);
    assertStillSendable(plugin, connection, true, true);
    return postCommunityFunction(
        plugin,
        'community-mailbox',
        {
            connection_id: connectionId,
            current_secret: currentSecret
        },
        isCommunityMailboxAnswer,
        { code: 'mailbox_failed', message: t('ui.communityShareClient.mailboxFailed') },
        t('ui.communityShareClient.mailboxUnexpected')
    );
}

/**
 * A Desk Lamp as it leaves the device: exactly these four keys, built only by
 * deskLamps.projectDeskLampLight (docs/engineering/standards/writing-session-privacy.md).
 */
export interface DeskLampLight {
    state: 'lit' | 'break';
    mode: WritingSessionMode;
    /** The session start floored to 5 minutes, ISO UTC. */
    lit_at: string;
    /** The Desk Lamp profile ids ticked for this session. */
    audience: string[];
}

export interface DeskLampFriend {
    profile_id: string;
    handle: string;
    display_name: string;
}

export interface LitDeskLamp extends DeskLampFriend {
    /** Short label of the friend's broad public place ("Portland"), or null. */
    place: string | null;
    state: 'lit' | 'break';
    mode: WritingSessionMode;
    /** The friend's session start floored to 5 minutes, ISO UTC to the second. */
    lit_at: string;
}

/** community-desk-lamps: this connection's lamp, the member's Desk Lamps, the lamps lit for them, invites waiting. */
export interface DeskLampsAnswer {
    ok: true;
    light: { state: 'lit' | 'break'; audience: string[] } | null;
    lamps: DeskLampFriend[];
    lit: LitDeskLamp[];
    invites_received: number;
}

const DESK_LAMP_STATES: ReadonlySet<unknown> = new Set(['lit', 'break']);
const DESK_LAMP_MODES: ReadonlySet<unknown> = new Set(['drafting', 'revising', 'editing', 'planning']);
const DESK_LAMP_LIT_AT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

function isDeskLampFriend(value: unknown): value is DeskLampFriend {
    if (!value || typeof value !== 'object') return false;
    const friend = value as Partial<DeskLampFriend>;
    return typeof friend.profile_id === 'string' && COMMUNITY_UUID_RE.test(friend.profile_id)
        // The handle becomes a profile link; deskLamps encodes it there.
        && typeof friend.handle === 'string' && friend.handle.length > 0
        && typeof friend.display_name === 'string';
}

function isLitDeskLamp(value: unknown): value is LitDeskLamp {
    if (!isDeskLampFriend(value)) return false;
    const lamp = value as Partial<LitDeskLamp>;
    return (lamp.place === null || typeof lamp.place === 'string')
        && DESK_LAMP_STATES.has(lamp.state)
        && DESK_LAMP_MODES.has(lamp.mode)
        && typeof lamp.lit_at === 'string' && DESK_LAMP_LIT_AT_RE.test(lamp.lit_at);
}

export function isDeskLampsAnswer(value: unknown): value is DeskLampsAnswer {
    if (!value || typeof value !== 'object') return false;
    const answer = value as Partial<DeskLampsAnswer>;
    const light = answer.light;
    return answer.ok === true
        && isCount(answer.invites_received)
        && (light === null || (!!light
            && DESK_LAMP_STATES.has(light.state)
            && Array.isArray(light.audience)
            && light.audience.every(id => typeof id === 'string' && COMMUNITY_UUID_RE.test(id))))
        && Array.isArray(answer.lamps) && answer.lamps.every(isDeskLampFriend)
        && Array.isArray(answer.lit) && answer.lit.every(isLitDeskLamp);
}

/**
 * The plugin's one Desk Lamps call (community-desk-lamps). `light` omitted
 * only reads; `null` turns this vault's lamp off; a DeskLampLight lights it.
 * Every call answers the member's Desk Lamps and the lamps lit for them.
 *
 * Works at every sharing level, Private included (plan D12). Lighting needs
 * sharing unpaused (a paused share sends no lamp); reading and turning the
 * lamp off are allowed while paused.
 */
export async function syncDeskLamps(plugin: RadialTimelinePlugin, light?: DeskLampLight | null): Promise<DeskLampsAnswer> {
    const { connectionId, currentSecret, connection } = await requireActiveConnection(plugin, true);
    assertStillSendable(plugin, connection, !light, true);
    const body: Record<string, unknown> = {
        connection_id: connectionId,
        current_secret: currentSecret
    };
    if (light !== undefined) body.light = light;
    return postCommunityFunction(
        plugin,
        'community-desk-lamps',
        body,
        isDeskLampsAnswer,
        { code: 'desk_lamps_failed', message: t('ui.communityShareClient.deskLampsFailed') },
        t('ui.communityShareClient.deskLampsUnexpected')
    );
}

export type CommunityBugReportView = 'timeline' | 'inquiry';

export interface CommunityBugReport {
    description: string;
    errorText: string;
    view: CommunityBugReportView;
    /** One screenshot, already PNG, JPEG or WebP and at most 5 MB (screenshotForCommunity). */
    screenshot: { type: string; base64: string } | null;
}

export interface CommunityBugReportFiled {
    requestId: string;
    screenshots: number;
}

function isBugReportAnswer(value: unknown): value is { request: { id: string }; screenshots: number } {
    const body = value as { request?: { id?: unknown }; screenshots?: unknown } | null;
    return typeof body?.request?.id === 'string' && typeof body.screenshots === 'number';
}

/**
 * Report a bug to Radial Timeline through Community (community-support-plugin):
 * it is filed for this vault's member, privately, and shows on their Requests
 * page and in the support inbox. Works at every sharing level, Private
 * included, and while sharing is paused: a bug report shares nothing.
 * Community records the plugin version, Obsidian version and platform from
 * the client header this call carries.
 */
export async function fileBugReportToCommunity(plugin: RadialTimelinePlugin, report: CommunityBugReport): Promise<CommunityBugReportFiled> {
    const { connectionId, currentSecret, connection } = await requireActiveConnection(plugin, true);
    assertStillSendable(plugin, connection, true, true);
    const body: Record<string, unknown> = {
        connection_id: connectionId,
        current_secret: currentSecret,
        description: report.description.trim(),
        view: report.view
    };
    if (report.errorText.trim()) body.error_text = report.errorText.trim();
    if (report.screenshot) body.screenshot = { type: report.screenshot.type, data: report.screenshot.base64 };
    const answer = await postCommunityFunction(
        plugin,
        'community-support-plugin',
        body,
        isBugReportAnswer,
        { code: 'bug_report_failed', message: t('ui.communityShareClient.bugReportFailed') },
        t('ui.communityShareClient.bugReportUnexpected')
    );
    return { requestId: answer.request.id, screenshots: answer.screenshots };
}

/**
 * Refusals raised because the vault stopped sharing, or changed connection,
 * before the send. The sync was no longer due, so they are not a failed sync
 * and are not recorded on the connection.
 */
const BOOK_LIST_SYNC_NOT_DUE = new Set(['connection_required', 'sharing_paused', 'connection_changed', 'book_changed']);

/**
 * Sync every Book Manager book to the community website as a project shell.
 * New shells arrive PRIVATE; the author chooses what to share on the website.
 * Sync never changes visibility and never deletes shells.
 *
 * Every attempt that reaches the website, or fails on the way, is recorded on
 * the connection (bookListSyncedAt, or bookListSyncError + bookListSyncFailedAt)
 * for the Mailbox's Community sync row. With no books nothing is sent and
 * nothing is recorded.
 *
 * A book the author disconnected from this vault on Community is not made
 * again by this sync: Community leaves it out and lists it in `disconnected`,
 * and its Keep timeline updated row says so, with when. `shareAsNewBookKey`
 * is the one exception, and only the author sets it: turning Keep timeline
 * updated on for that book (startTimelineSharing) sends it as a new private
 * book, the next step that row offers.
 *
 * Syncs run one at a time, in the order they were asked for. Each reads the
 * books when it starts and writes what Community shows when it ends, so two at
 * once could finish out of order and leave an older name (review 2026-12-15).
 * A sync Community doesn't answer within PROJECT_SYNC_TIMEOUT_MS fails, and
 * the next one goes: Obsidian's requestUrl has no time limit of its own.
 */
export function syncCommunityProjects(
    plugin: RadialTimelinePlugin,
    options: ProjectSyncOptions = {}
): Promise<ProjectSyncSuccess> {
    const run = projectSyncQueue.then(() => syncCommunityProjectsNow(plugin, options));
    projectSyncQueue = run.catch(() => undefined); // SAFE: each caller gets its own sync's failure; the queue only keeps the order
    return run;
}

interface ProjectSyncOptions {
    shareAsNewBookKey?: string;
    /** The author sends the Title an old Public label is kept in front of. The label stays until Community has the name. */
    titleOverLabel?: LabelChoice;
    /** The connection when the author clicked, null for none: the sync stops when it is another by the time it goes. */
    connectionId?: string | null;
}

/** Refuses a send the author clicked under another connection. */
function assertClickedConnection(plugin: RadialTimelinePlugin, clicked: ProjectSyncOptions['connectionId']): void {
    if (clicked === undefined || clicked === connectionIdNow(plugin)) return;
    throw new CommunityShareError('connection_changed', t('ui.communityShareClient.connectionChangedBeforeSend'));
}

let projectSyncQueue: Promise<unknown> = Promise.resolve();

export const PROJECT_SYNC_TIMEOUT_MS = 60 * 1000;

/** The book-list request, or a failure once Community has taken too long. A late answer is ignored. */
function postCommunityProjectsInTime(plugin: RadialTimelinePlugin, edits: Map<string, string>, options: ProjectSyncOptions): Promise<ProjectSyncSuccess | null> {
    let timer: number | undefined;
    let timedOut: CommunityShareError | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
        timer = window.setTimeout(() => {
            timedOut = new CommunityShareError('project_sync_timeout', t('ui.communityShareClient.projectSyncTimeout'));
            reject(timedOut);
        }, PROJECT_SYNC_TIMEOUT_MS);
    });
    // The next sync has gone by then, so an older one must not post after it.
    const assertInTime = () => { if (timedOut) throw timedOut; };
    return Promise.race([postCommunityProjects(plugin, edits, options, assertInTime), timeout])
        .finally(() => window.clearTimeout(timer));
}

/** Refuses the Title the author sent when the label, the Title or the note is no longer what they saw. */
async function assertChoiceHolds(plugin: RadialTimelinePlugin, chosen: LabelChoice, connectionId: ProjectSyncOptions['connectionId']): Promise<void> {
    const title = readerName(chosen.title);
    const book = title && await bookIfUnchanged(plugin, chosen);
    // Before anything is asked for: the request would be another account's.
    assertClickedConnection(plugin, connectionId);
    if (!title || !book) throw new CommunityShareError('book_changed', t('ui.communityShareSection.bookTitleChanged'));
    // Label and Title agree (Use as Title): asked for until Community has it, also when this send can't reach it.
    if (!labelUnsettled(book, chosen.title)) requestTitleChange(plugin, book, title);
}

async function syncCommunityProjectsNow(
    plugin: RadialTimelinePlugin,
    options: ProjectSyncOptions
): Promise<ProjectSyncSuccess> {
    const attemptConnectionId = normalizeCommunityShareSettings(plugin.settings.communityShare).connection.connectionId;
    const requestedAt = Date.now();
    const edits = new Map<string, string>();
    const chosen = options.titleOverLabel;
    // Checked now: the Title may have changed while this sync waited its turn.
    if (chosen) await assertChoiceHolds(plugin, chosen, options.connectionId);
    let parsed: ProjectSyncSuccess | null;
    try {
        parsed = await postCommunityProjectsInTime(plugin, edits, options);
    } catch (error) {
        // A problem with this computer's key stops this computer only: the
        // connection record travels to the vault's other computers, so it
        // isn't written there (this computer's Community tab says it isn't
        // connected, and its launch notice says so too).
        if (!(error instanceof CommunityShareError
            && (BOOK_LIST_SYNC_NOT_DUE.has(error.code) || isThisComputersKeyProblem(error.code)))) {
            await recordBookListSync(plugin, attemptConnectionId, { failed: error instanceof Error ? error.message : String(error) });
        }
        throw error;
    }
    if (!parsed) {
        // Every book is held, and Community answered for their cards: an older failure is over, but no list was synced.
        if (leftOut?.bookIds.size) await recordBookListSync(plugin, attemptConnectionId, 'held');
        return { ok: true, created: 0, updated: 0, projects: [] };
    }
    // The answer is this connection's: asked again after every wait below, as the vault can be connected elsewhere meanwhile.
    const stillConnected = () => plugin.settings.communityShare?.connection.connectionId === attemptConnectionId;
    if (stillConnected()) {
        communityBooks.clear();
        for (const project of parsed.projects) {
            // postCommunityProjects already names books by this vault's own ids.
            const bookId = project.book_key;
            if (parsed.description_edits_supported === true) finishDescriptionChange(plugin, bookId, edits.get(bookId));
            communityBooks.set(bookId, { connectionId: attemptConnectionId, projectId: project.id, title: project.title, visibility: project.visibility });
            const book = plugin.settings.books?.find(candidate => candidate.id === bookId);
            if (book) await settleLabel(plugin, book, project.title, stillConnected, chosen);
            if (!stillConnected()) return parsed;
            if (book && hasTitleChange(plugin, book) && pluginBookTitle(plugin, book) === project.title) {
                clearTitleChange(plugin, book.id);
            }
        }
        // A book disconnected from this vault on Community takes no rename:
        // drop its request rather than send it on every later sync.
        for (const disconnected of parsed.disconnected ?? []) { // SAFE: absent on servers before 2026-11-22, which list no disconnected books
            clearTitleChange(plugin, disconnected.book_key);
            finishDescriptionChange(plugin, disconnected.book_key, edits.get(disconnected.book_key));
        }
    }
    await recordBookListSync(plugin, attemptConnectionId, { synced: parsed, requestedAt });
    if (!stillConnected()) return parsed;
    // Tell the author about every refused edit. De-duplicate background notices only.
    for (const refused of parsed.descriptions_refused ?? []) { // SAFE: absent on servers before 2026-12-11, which refuse none
        if (!edits.has(refused.book_key) && refusedDescriptionsShown.has(refused.book_key)) continue;
        refusedDescriptionsShown.add(refused.book_key);
        new Notice(`“${refused.title}”: ${refused.message}`, 12000);
    }
    return parsed;
}

/**
 * Ask Community for the cards of books with an old Public label that this vault
 * can't name by itself, when the last book list didn't answer them. Only reads.
 * `askAgain` asks even when the last book list answered: a card can have
 * been made private since. Throws when they can't be had, so nothing goes
 * under a guessed name. Returns this request's own answers: null for a book
 * with no card, nothing for one it didn't ask about.
 */
export async function loadBookCards(plugin: RadialTimelinePlugin, books: BookProfile[], { beyondList = true, askAgain = false } = {}): Promise<Map<string, BookCard | null>> {
    const answers = new Map<string, BookCard | null>();
    if (!expectsBookListSync(normalizeCommunityShareSettings(plugin.settings.communityShare))) return answers; // SAFE: with no connection to send on there is no card to read; every sender checks that itself
    if (!books.some(book => needsCardName(plugin, book, beyondList) && (askAgain || !communityBookFor(plugin, book.id)))) return answers;
    const before = new Map(books.filter(book => askAgain || !communityBookFor(plugin, book.id)).map(book => [book.id, communityBooks.get(book.id)]));
    const { connectionId } = plugin.settings.communityShare!.connection; // SAFE: expectsBookListSync is false without a connection
    const { projects } = await fetchCommunityShareContext(plugin);
    if (plugin.settings.communityShare?.connection.connectionId !== connectionId) return answers;
    for (const [bookId, card] of before) {
        const project = projects.find(candidate => candidate.plugin_book_key === bookId);
        const answer = project ? { projectId: project.id, title: project.title, visibility: project.visibility } : null;
        answers.set(bookId, answer);
        // Another request answered meanwhile: it may be newer.
        if (communityBooks.get(bookId) !== card) continue;
        if (answer) communityBooks.set(bookId, { connectionId, ...answer });
        else communityBooks.delete(bookId);
    }
    return answers;
}

/**
 * The book in this vault that the report is about: the one Community saves it
 * under, whichever book is active. The last book-list sync knows it; before
 * one has answered, Community is asked. With no connection, or no book on it
 * yet, no report can go, and the preview is of the active book.
 */
export async function reportBook(plugin: RadialTimelinePlugin, settings: CommunityShareSettings): Promise<BookProfile | undefined> {
    const { connectionId, projectId } = settings.connection;
    if (!projectId || !hasActiveCommunityConnection(settings)) return getActiveBook(plugin.settings) ?? undefined;
    const synced = plugin.settings.books.find(book => {
        const card = communityBooks.get(book.id);
        return card?.connectionId === connectionId && card?.projectId === projectId;
    });
    if (synced) return synced;
    const before = new Map(communityBooks);
    const { projects } = await fetchCommunityShareContext(plugin);
    const project = projects.find(candidate => candidate.id === projectId);
    const book = project && plugin.settings.books.find(candidate => candidate.id === project.plugin_book_key);
    if (!book) throw new CommunityShareError('report_book_missing', t('ui.communityShareClient.reportBookMissing'));
    // Another request answered meanwhile: it may be newer.
    if (plugin.settings.communityShare?.connection.connectionId === connectionId && communityBooks.get(book.id) === before.get(book.id)) {
        communityBooks.set(book.id, { connectionId, projectId, title: project.title, visibility: project.visibility });
    }
    return book;
}

/** Whether Community last said this book is not public. A report can be read by anyone, so it never names such a book. */
export function isHiddenOnCommunity(bookId: string): boolean {
    const card = communityBooks.get(bookId);
    return card !== undefined && card.visibility !== 'public';
}

/** A book's card as Community answered it. */
export interface BookCard { projectId: string; title: string; visibility: string }

/** The books with an old Public label that the last book list left out, by connection. */
let leftOut: { connectionId: string | undefined; bookIds: Set<string> } | undefined;

/** Why a book with an old Public label has no name to send, with the next step. */
function noNameReason(plugin: RadialTimelinePlugin, book: BookProfile): string {
    return (titleMayBeUnread(plugin, book) && timelineHeldNote(plugin, book)) || t('ui.communityShareSection.choosePublicName');
}

/**
 * Why the last book list left out a book with an old Public label: this book,
 * or the first of them. Null when it left none out, or the book has a name now.
 */
export function heldBookNote(plugin: RadialTimelinePlugin, bookId?: string): string | null {
    if (!leftOut?.bookIds.size || leftOut.connectionId !== plugin.settings.communityShare?.connection.connectionId) return null;
    const { bookIds } = leftOut;
    const held = plugin.settings.books?.find(book => (bookId === undefined || book.id === bookId) && bookIds.has(book.id) && nameToSend(plugin, book) === undefined);
    return held ? noNameReason(plugin, held) : null;
}

/** Suppress repeated background notices after naming the book this session. */
const refusedDescriptionsShown = new Set<string>();

/**
 * Each vault book's Community card as the last book-list sync answered it,
 * by local book ID: the name Community shows and the card's ID. Memory only:
 * Settings → Publish reads it to say what Community shows.
 */
const communityBooks = new Map<string, { connectionId: string | undefined; projectId: string; title: string; visibility: string }>();

/**
 * The name Community showed for this book at the last book-list sync, and its
 * card. Nothing once the vault is disconnected, connected elsewhere or paused:
 * the card then may not be this vault's, and no name can be sent.
 */
export function communityBookFor(plugin: RadialTimelinePlugin, bookId: string): BookCard | undefined {
    const current = normalizeCommunityShareSettings(plugin.settings.communityShare);
    const card = communityBooks.get(bookId);
    if (!card || current.sharingPaused || !hasCommunityConnection(current) || current.connection.connectionId !== card.connectionId) return undefined;
    return { projectId: card.projectId, title: card.title, visibility: card.visibility };
}

/**
 * Store one book-list sync outcome on the live connection and save. An
 * outcome for a connection that changed while the sync was out is dropped:
 * it belongs to the old connection. `held` only clears an older failure.
 *
 * A success also stores the server's binding. The binding is authoritative
 * on every sync: a connection activated without a book is bound to the first
 * synced shell, and the website's "Change book" control
 * (community-connection-rebind) re-points a bound connection at another book;
 * either way the response carries the binding after this call as
 * connection_project_id. Servers that predate the field omit it. A changed
 * binding changes the report's project, so a ready preview goes stale and is
 * reviewed again before the next manual publish.
 *
 * A book Community lists as disconnected from this vault has Keep timeline
 * updated turned off here, with the dated note and its next step, the same as
 * the timeline sync's own book_disconnected refusal. A row turned on again
 * while the sync was out is left alone.
 */
async function recordBookListSync(
    plugin: RadialTimelinePlugin,
    attemptConnectionId: string | undefined,
    outcome: { synced: ProjectSyncSuccess; requestedAt: number } | { failed: string } | 'held'
): Promise<void> {
    const live = normalizeCommunityShareSettings(plugin.settings.communityShare);
    if (!attemptConnectionId || live.connection.connectionId !== attemptConnectionId) return;
    const at = new Date().toISOString();
    if (outcome === 'held') {
        if (!live.connection.bookListSyncError) return;
        commitCommunityShare(plugin, current => ({
            ...current,
            connection: { ...current.connection, bookListSyncError: undefined, bookListSyncFailedAt: undefined }
        }));
    } else if ('failed' in outcome) {
        commitCommunityShare(plugin, current => ({
            ...current,
            connection: { ...current.connection, bookListSyncError: outcome.failed, bookListSyncFailedAt: at }
        }));
    } else {
        const bound = outcome.synced.connection_project_id;
        const cached = live.connection.projectId ?? null; // SAFE: an absent cached id and null both mean unbound
        const projectId = bound === undefined ? live.connection.projectId : bound;
        const rebound = bound !== undefined && cached !== bound;
        const disconnected = outcome.synced.disconnected ?? []; // SAFE: absent on servers before 2026-11-22, which list no disconnected books
        commitCommunityShare(plugin, current => {
            const timelineShares = { ...current.timelineShares };
            for (const book of disconnected) {
                const record = timelineShares[book.book_key];
                if (!record || record.profileId !== current.connection.profileId || sentSince(record, outcome.requestedAt)) continue;
                timelineShares[book.book_key] = { ...record, enabled: false, lastError: bookDisconnectedNote(book.at) };
            }
            return {
                ...current,
                connection: {
                    ...current.connection,
                    projectId,
                    bookListSyncedAt: at,
                    bookListSyncError: undefined,
                    bookListSyncFailedAt: undefined
                },
                preview: rebound && current.preview.status === 'ready'
                    ? { ...current.preview, status: 'stale' }
                    : current.preview,
                timelineShares
            };
        });
    }
    await plugin.saveSettings();
}

/**
 * Send the Book Manager list; null when there are no books to send, so nothing
 * was. A book with an old Public label is left out while there is no name for
 * it (nameToSend). `shareAsNewBookKey` marks the one book the author chose to send as a
 * new book after it was disconnected on Community (syncCommunityProjects).
 */
async function postCommunityProjects(plugin: RadialTimelinePlugin, edits: Map<string, string>, options: ProjectSyncOptions, assertInTime: () => void): Promise<ProjectSyncSuccess | null> {
    const { shareAsNewBookKey, titleOverLabel } = options;
    const { connectionId, currentSecret, connection } = await requireActiveConnection(plugin);
    // From here on the connection is this one (assertStillSendable, before the request).
    assertClickedConnection(plugin, options.connectionId);

    const listNow = () => (plugin.settings.books ?? []).slice(0, 50); // SAFE: no books configured means nothing to sync; the empty-list branch below returns early
    const overLabel = (book: BookProfile) => (titleOverLabel?.bookId === book.id && book.publicLabel?.trim() === titleOverLabel.label ? readerName(titleOverLabel.title) : undefined);
    const noCards = await loadBookCards(plugin, listNow().filter(book => overLabel(book) === undefined), { beyondList: false })
        .then(() => undefined, (error: unknown) => (error instanceof Error ? error : new Error(String(error))));
    if (titleOverLabel) await assertChoiceHolds(plugin, titleOverLabel, options.connectionId);
    assertInTime();
    // Read again: another computer's settings can have replaced the books while Community was asked.
    const listed = listNow();
    // From here to the request nothing waits, so each name is the one the book has as it is sent.
    const books = listed.filter(book => (overLabel(book) ?? nameToSend(plugin, book)) !== undefined);
    // Without the cards, only the books that need one stay behind.
    if (noCards && !books.length) throw noCards;
    leftOut = { connectionId, bookIds: new Set(listed.filter(book => !books.includes(book)).map(book => book.id)) };
    if (!books.length) return null;

    // Publishing targets are per book (BookProfile.stageTargetDates): every
    // book sends its own four dates — value or null, so a cleared date clears
    // the server copy too. Zero-draft mode is still a vault-global working
    // mode, so it rides along on the active book only. All of it stays private
    // server-side until the author reveals it in My Books.
    const targetDate = (value?: string): string | null =>
        value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
    const activeBookId = plugin.settings.activeBookId;
    assertStillSendable(plugin, connection);

    const keys = communityBookKeys(plugin);
    for (const book of books) {
        const edit = pendingDescriptionChange(plugin, book);
        if (edit) edits.set(book.id, edit);
    }
    const answer = await postCommunityFunction(
        plugin,
        'community-project-sync',
        {
            connection_id: connectionId,
            current_secret: currentSecret,
            projects: books.map(book => ({
                book_key: keys.send(book.id),
                title: overLabel(book) ?? pluginBookTitle(plugin, book),
                rename_title: overLabel(book) !== undefined || hasTitleChange(plugin, book),
                // An initial value can fill a new book or an empty first claim. Only edits can clear.
                [edits.has(book.id) ? 'description_edit' : 'initial_description']: cleanPublicString(book.publicDescription, 500) ?? null,
                // Book Manager array order — the website renders books in this order.
                order_index: listed.indexOf(book),
                zero_target_date: targetDate(book.stageTargetDates?.Zero),
                author_target_date: targetDate(book.stageTargetDates?.Author),
                house_target_date: targetDate(book.stageTargetDates?.House),
                press_target_date: targetDate(book.stageTargetDates?.Press),
                ...(book.id === activeBookId ? {
                    zero_draft_mode: plugin.settings.enableZeroDraftMode === true
                } : {}),
                ...(book.id === shareAsNewBookKey ? { share_as_new_book: true } : {})
            }))
        },
        isProjectSyncSuccess,
        { code: 'project_sync_failed', message: t('ui.communityShareClient.projectSyncFailed') },
        t('ui.communityShareClient.projectSyncUnexpected')
    );
    for (const rows of [answer.projects, answer.disconnected, answer.descriptions_refused]) {
        if (rows) for (const row of rows) row.book_key = keys.local(row.book_key);
    }
    return answer;
}

/**
 * Fire-and-forget project sync for plugin load: silently no-ops when
 * Community Share is not connected, and never throws into the caller. A
 * failure is recorded on the connection by syncCommunityProjects, so the
 * Mailbox's Community sync row shows it.
 */
export async function syncCommunityProjectsIfConnected(plugin: RadialTimelinePlugin): Promise<void> {
    if (!expectsBookListSync(normalizeCommunityShareSettings(plugin.settings.communityShare))) return; // SAFE: load-time sync precondition — disabled, paused, or disconnected is the documented no-op for this fire-and-forget path
    try {
        await syncCommunityProjects(plugin);
    } catch (error) {
        console.warn('Community project sync skipped:', error instanceof Error ? error.message : error);
        return;
    }
    // A book Community holds under an older key is asked about before any
    // timeline goes (bookRecognition.ts).
    await checkBookRecognitionQuietly(plugin, text => new Notice(text, 12000));
    // The load-time sync runs before the vault is indexed, and a partial read
    // would drop the reveals of every scene it missed. The 20 s kickoff in
    // main.ts covers that first send.
    if (plugin.app.workspace?.layoutReady) await syncCommunityTimelinesIfDue(plugin);
}

// ── Throttled project sync ──────────────────────────────────────────────────
// Settings edits (target dates, Zero-draft mode) call this instead of syncing
// directly: the first call in a quiet stretch fires immediately, and any
// further calls inside the window coalesce into ONE trailing sync when the
// window closes. The website is never hit more than twice per window no
// matter how many fields the author touches, and the last edit always lands.
const PROJECT_SYNC_WINDOW_MS = 5 * 60 * 1000;
let lastProjectSyncAt = 0;
let pendingProjectSync: number | null = null;

export function scheduleCommunityProjectSync(plugin: RadialTimelinePlugin): Promise<void> {
    const elapsed = Date.now() - lastProjectSyncAt;
    if (elapsed >= PROJECT_SYNC_WINDOW_MS) {
        lastProjectSyncAt = Date.now();
        return syncCommunityProjectsIfConnected(plugin);
    }
    if (pendingProjectSync !== null) return Promise.resolve(); // trailing sync already queued
    pendingProjectSync = window.setTimeout(() => {
        pendingProjectSync = null;
        lastProjectSyncAt = Date.now();
        void syncCommunityProjectsIfConnected(plugin);
    }, PROJECT_SYNC_WINDOW_MS - elapsed);
    return Promise.resolve();
}

/** Drop a queued trailing project sync. Called on plugin unload so the timer never fires against a dead instance. */
export function cancelPendingCommunityProjectSync(): void {
    if (pendingProjectSync !== null) {
        window.clearTimeout(pendingProjectSync);
        pendingProjectSync = null;
    }
}

export async function beginCommunitySharing(plugin: RadialTimelinePlugin): Promise<PublishSuccess> {
    const begun = normalizeCommunityShareSettings(plugin.settings.communityShare);
    const agreed = (share: CommunityShareSettings) => JSON.stringify([share.audience, share.tier, share.fieldPolicy]);
    const result = await publishCommunityShareReport(plugin, 'manual');
    const current = normalizeCommunityShareSettings(plugin.settings.communityShare);
    // The author chose standing sharing of this much, on the connection the report went to. If they disconnected,
    // connected another account, paused or chose another level while it was on its way, that newer choice stands.
    if (!isStillSendable(current, begun.connection) || agreed(current) !== agreed(begun)) return result;
    plugin.settings.communityShare = normalizeCommunityShareSettings({
        ...current,
        scheduledPublishEnabled: true,
        sharingPaused: false
    });
    await plugin.saveSettings();
    // During that save another account can have finished connecting, or the author can have chosen another level. The
    // schedule was agreed for neither.
    const saved = normalizeCommunityShareSettings(plugin.settings.communityShare);
    if (!isSameConnection(saved.connection, begun.connection) || agreed(saved) !== agreed(begun)) {
        commitCommunityShare(plugin, live => ({ ...live, scheduledPublishEnabled: false }));
        await plugin.saveSettings();
        return result;
    }
    // Companion daily-aggregate sync rides along with the successful publish;
    // it never blocks or fails the publish itself.
    await syncCommunityDailyIfEligible(plugin);
    return result;
}

// -- Sharing notices: who paused, and when (Eric's decision, 2026-11-22) ------
//
// Pause and Resume each tell Community one content-free fact: that it happened,
// and for a resume, the time of a pause whose own notice never arrived. The
// vault acts first and tells Community after: a failed notice never blocks the
// author's choice. A pause Community did not hear is told with the next resume
// (`paused_at`); a resume it did not hear goes again before the next sync.

function isVaultSharingAnswer(value: unknown): value is { ok: true; sharing: VaultSharingState } {
    const body = value as { ok?: unknown; sharing?: unknown };
    return body?.ok === true && readVaultSharingState(body.sharing) !== null;
}

/** One sharing notice, or the history read, on `community-share-context`. Works at every level and while paused. */
async function postSharingNotice(plugin: RadialTimelinePlugin, action: 'pause' | 'resume' | 'history', pausedAt?: string): Promise<VaultSharingState> {
    const { connectionId, currentSecret, connection } = await requireActiveConnection(plugin, true);
    assertStillSendable(plugin, connection, true, true);
    const answer = await postCommunityFunction(
        plugin,
        'community-share-context',
        { action, connection_id: connectionId, current_secret: currentSecret, ...(pausedAt ? { paused_at: pausedAt } : {}) },
        isVaultSharingAnswer,
        { code: 'sharing_notice_failed', message: t('ui.communityShareClient.sharingNoticeFailed') },
        t('ui.communityShareClient.sharingNoticeUnexpected')
    );
    return readVaultSharingState(answer.sharing)!; // SAFE: isVaultSharingAnswer read it
}

/**
 * Tell Community the notice it is owed, and clear it once told. A notice made
 * stale by a newer Pause or Resume is left to that one. Never throws.
 */
async function tellOwedSharingNotice(plugin: RadialTimelinePlugin): Promise<void> {
    const owed = normalizeCommunityShareSettings(plugin.settings.communityShare).sharingNoticeOwed;
    if (!owed) return;
    let told = false;
    try {
        await postSharingNotice(plugin, owed.action, owed.action === 'resume' ? owed.pausedAt : undefined);
        told = true;
    } catch (error) {
        const code = error instanceof CommunityShareError ? error.code : 'sharing_notice_failed';
        // A time Community refuses (this computer's clock) is told no better by
        // waiting; the resume itself goes again without it.
        if (code === 'invalid_time' && owed.action === 'resume' && owed.pausedAt) {
            commitCommunityShare(plugin, live => (sameNotice(live.sharingNoticeOwed, owed) ? { ...live, sharingNoticeOwed: { action: 'resume' } } : live));
            await plugin.saveSettings();
            return tellOwedSharingNotice(plugin);
        }
        console.warn('Community sharing notice not sent yet:', error instanceof Error ? error.message : error);
    }
    if (!told) return;
    commitCommunityShare(plugin, live => (sameNotice(live.sharingNoticeOwed, owed) ? { ...live, sharingNoticeOwed: undefined } : live));
    await plugin.saveSettings();
}

function sameNotice(a: CommunitySharingNoticeOwed | undefined, b: CommunitySharingNoticeOwed): boolean {
    return !!a && a.action === b.action && a.pausedAt === b.pausedAt;
}

/** Before an outbound sync: a resume Community did not hear goes first. */
async function tellOwedResume(plugin: RadialTimelinePlugin): Promise<void> {
    const current = normalizeCommunityShareSettings(plugin.settings.communityShare);
    if (current.sharingPaused || current.sharingNoticeOwed?.action !== 'resume' || !hasCommunityConnection(current)) return;
    await tellOwedSharingNotice(plugin);
}

/** The vault's sharing state on Community: its pause, the account's standing, and recent events. Sends nothing about the books. */
export function fetchVaultSharingState(plugin: RadialTimelinePlugin): Promise<VaultSharingState> {
    return postSharingNotice(plugin, 'history');
}

export async function pauseCommunitySharing(plugin: RadialTimelinePlugin): Promise<void> {
    const current = normalizeCommunityShareSettings(plugin.settings.communityShare);
    const at = new Date().toISOString();
    plugin.settings.communityShare = normalizeCommunityShareSettings({
        ...current,
        scheduledPublishEnabled: false,
        // Hard freeze: block report sync, daily aggregates, project shell sync,
        // APR uploads, session feed posts and timeline updates until the author
        // resumes. The one exception is the notice below: that it paused, and when.
        sharingPaused: true,
        sharingPausedAt: at,
        sharingNoticeOwed: hasCommunityConnection(current) ? { action: 'pause', pausedAt: at } : undefined,
        publishHistory: appendHistory(current, {
            id: `pause-${at}`,
            action: 'pause',
            status: 'success',
            at,
            message: 'Sharing paused. Only the notice that it paused leaves this vault until resumed; already shared data stays visible.'
        })
    });
    await plugin.saveSettings();
    await tellOwedSharingNotice(plugin);
}

export async function resumeCommunitySharing(plugin: RadialTimelinePlugin): Promise<void> {
    const current = normalizeCommunityShareSettings(plugin.settings.communityShare);
    const at = new Date().toISOString();
    const untoldPause = current.sharingNoticeOwed?.action === 'pause' ? current.sharingNoticeOwed.pausedAt : undefined;
    plugin.settings.communityShare = normalizeCommunityShareSettings({
        ...current,
        sharingPaused: false,
        sharingPausedAt: undefined,
        sharingNoticeOwed: hasCommunityConnection(current) ? { action: 'resume', ...(untoldPause ? { pausedAt: untoldPause } : {}) } : undefined,
        scheduledPublishEnabled: true,
        publishHistory: appendHistory(current, {
            id: `resume-${at}`,
            action: 'resume',
            status: 'success',
            at,
            message: 'Sharing resumed.'
        })
    });
    await plugin.saveSettings();
    await tellOwedSharingNotice(plugin);
    // Push anything that changed while paused so the website catches up, then
    // refresh the daily aggregate companion. Both handle their own failures.
    // Not known which book they are about: the regular sync sends them later.
    if (await readConnectedBook(plugin)) {
        await syncCommunityShareIfDue(plugin);
        await syncCommunityDailyIfEligible(plugin);
    }
    await syncCommunityTimelinesIfDue(plugin);
}

/** The author can have chosen another book for this vault on Community while nothing was sent: what goes out next is about that one. False when Community did not say. */
async function readConnectedBook(plugin: RadialTimelinePlugin): Promise<boolean> {
    const { connection } = normalizeCommunityShareSettings(plugin.settings.communityShare);
    if (connection.status !== 'connected') return true;
    try {
        const { connected_project_id: projectId } = await fetchCommunityShareContext(plugin);
        const live = normalizeCommunityShareSettings(plugin.settings.communityShare);
        if (!projectId || projectId === live.connection.projectId || !isSameConnection(live.connection, connection)) return true;
        commitCommunityShare(plugin, now => ({ ...now, connection: { ...now.connection, projectId } }));
        await plugin.saveSettings();
        return true;
    } catch (error) {
        console.warn('Community could not say which book this vault is connected to:', error instanceof Error ? error.message : error);
        return false;
    }
}

/**
 * Problems with THIS computer's key. Each computer of a vault holds its own
 * key, and the vault's settings travel to its other computers through Sync,
 * so these stop this computer only: nothing is written into those settings
 * (no "Sharing stopped", no error, no schedule turned off), and the other
 * computers carry on. Settings → Community says this computer isn't
 * connected and offers to connect it.
 */
const THIS_COMPUTER_KEY_CODES: ReadonlySet<string> = new Set([
    'connection_secret_missing',
    'connection_secret_invalid',
    'connection_secret_expired',
    'computer_removed'
]);

export function isThisComputersKeyProblem(code: string): boolean {
    return THIS_COMPUTER_KEY_CODES.has(code);
}

// Error codes that mean the standing authorization itself is broken; continuing
// to retry syncs would violate the contract's auto-stop rule.
const SYNC_STOP_CODES = new Set([
    'connection_required',
    'connection_not_active',
    'connection_disconnected',
    'connection_secret_invalid',
    'connection_secret_expired',
    'connection_secret_missing',
    'scope_rejected',
    'publish_locked',
    'field_not_permitted',
    'tier_out_of_range',
    'sensitive_field_not_public'
]);


// Server refusals that mean "this server does not accept the backfill
// window" (an older community-daily-sync: 30 entries, 60-day lookback). The
// sync falls back to the normal window and leaves the backfill due.
const BACKFILL_WINDOW_REJECTED_CODES = new Set(['too_many_days', 'date_too_old']);

/**
 * The season backfill is due unless the live connection's recipient has
 * already confirmed one that covers what the current settings would send:
 * - no record (never confirmed, or a legacy vault-wide marker was dropped);
 * - a record from an older COMMUNITY_DAILY_BACKFILL_VERSION;
 * - a record for a different profile or connection (a newly activated
 *   connection gets its own backfill);
 * - a record without words while words are now included.
 */
function isDailyBackfillDue(settings: CommunityShareSettings): boolean {
    const record = settings.dailyBackfill;
    if (!record) return true;
    if (record.version < COMMUNITY_DAILY_BACKFILL_VERSION) return true;
    if (record.profileId !== settings.connection.profileId || record.connectionId !== settings.connection.connectionId) return true;
    return !record.wordsIncluded && communityDailyIncludesWords(settings);
}

/**
 * Fire-and-forget daily-activity sync: sends per-day aggregates
 * (community_daily) so the author page can show weekly stats, plus the
 * optional `hour_mode_mix` companion field — a trailing 28-day, undated
 * rollup of session minutes by local start hour and mode, for the community
 * "activity dial." Consent-consistent — runs only while the standing share
 * is active at the progress level (public, tier 4); private, paused, or
 * revoked shares never send either field.
 *
 * Window: the normal sync sends the trailing COMMUNITY_DAILY_WINDOW_DAYS.
 * While a season backfill is due (see isDailyBackfillDue), it sends
 * COMMUNITY_DAILY_BACKFILL_DAYS instead, under the identical gates, and
 * records `dailyBackfill` — the receiving profile and connection, the
 * backfill version, and whether the days actually carried words — only after
 * the server confirms and only if the live connection is still the one the
 * request went to. A server that rejects the backfill window gets the normal
 * window in the same sync; the backfill stays due for the next one.
 *
 * Silent by design: a standing-authorization failure stops scheduled sharing
 * (same auto-stop rule as the report sync); transient failures only log to
 * the console, never Notices, never repeated history entries.
 */
export async function syncCommunityDailyIfEligible(plugin: RadialTimelinePlugin, sentOn?: CommunityShareConnectionSettings): Promise<void> {
    const current = normalizeCommunityShareSettings(plugin.settings.communityShare);
    // It rides along with a report: another account connected meanwhile did not ask for it.
    if (sentOn && !isSameConnection(current.connection, sentOn)) return;
    if (!current.enabled || current.sharingPaused) return;
    if (current.connection.status !== 'connected' || !current.connection.connectionId || !current.connection.secretId) return;
    if (current.audience !== 'public' || current.tier !== 4) return;

    try {
        const currentSecret = await getSecret(plugin.app, current.connection.secretId);
        if (!currentSecret) return;

        const vault = await vaultIdToSend(plugin);
        if (!vault) return;
        // An ID this vault gave up needs no wider window: naming it is enough for Community to
        // join every day sent under it, and the sessions kept here may not reach back that far.
        const backfillDue = isDailyBackfillDue(current);
        // Resolves to what was delivered (null when nothing was sent).
        const sendDays = async (windowDays: number): Promise<{ wordsIncluded: boolean } | null> => {
            const days = await buildCommunityDailyEntries(plugin, windowDays);
            if (!days.length) return null;
            // Same tier-4 public gate as `days` above — hour_mode_mix is a
            // companion rollup of the identical session store, not a separately
            // gated field. Optional on the wire: the server accepts its absence.
            const hourModeMix = await buildCommunityHourModeMixEntries(plugin);
            // Pause is a hard freeze and a disconnect revokes the secret we hold:
            // honour either if it landed while the aggregates were building.
            const live = normalizeCommunityShareSettings(plugin.settings.communityShare);
            if (!isStillSendable(live, current.connection) || live.audience !== 'public' || live.tier !== 4) return null;

            await postCommunityFunction(
                plugin,
                'community-daily-sync',
                {
                    connection_id: current.connection.connectionId,
                    current_secret: currentSecret,
                    vault_id: vault.id,
                    ...(vault.former ? { former_vault_id: vault.former } : {}),
                    days,
                    hour_mode_mix: hourModeMix
                },
                isOkResponse,
                { code: 'daily_sync_failed', message: t('ui.communityShareClient.dailySyncFailed') },
                t('ui.communityShareClient.dailySyncUnexpected')
            );
            // Community has heard which ID was given up: from now on this computer goes by the one kept.
            if (vault.former) await keepVaultId(plugin, vault.id);
            // Truth from the payload itself, not from settings that may have
            // changed while the entries were building.
            return { wordsIncluded: days.every(day => day.words_added !== undefined && day.words_logged !== undefined) };
        };

        if (!backfillDue) {
            await sendDays(COMMUNITY_DAILY_WINDOW_DAYS);
            return;
        }

        let backfill: { wordsIncluded: boolean } | null = null;
        try {
            backfill = await sendDays(COMMUNITY_DAILY_BACKFILL_DAYS);
        } catch (error) {
            if (!(error instanceof CommunityShareError) || !BACKFILL_WINDOW_REJECTED_CODES.has(error.code)) throw error;
            console.warn(
                `Community daily activity backfill (${COMMUNITY_DAILY_BACKFILL_DAYS} days) was rejected by the server (${error.code}: ${error.message}). `
                + `Sending the normal ${COMMUNITY_DAILY_WINDOW_DAYS}-day window instead; the backfill will be retried on the next sync.`
            );
            await sendDays(COMMUNITY_DAILY_WINDOW_DAYS);
            return;
        }
        const sentConnectionId = current.connection.connectionId;
        const sentProfileId = current.connection.profileId;
        if (!backfill || !sentProfileId) return;
        // The response confirms delivery to the connection the request was
        // sent over. If a reconnect/activation replaced it while the request
        // was out, that completion must not be stamped onto the replacement.
        const live = normalizeCommunityShareSettings(plugin.settings.communityShare);
        if (live.connection.connectionId !== sentConnectionId || live.connection.profileId !== sentProfileId) return;
        const record = {
            version: COMMUNITY_DAILY_BACKFILL_VERSION,
            profileId: sentProfileId,
            connectionId: sentConnectionId,
            wordsIncluded: backfill.wordsIncluded
        };
        commitCommunityShare(plugin, state => ({ ...state, dailyBackfill: record }));
        await plugin.saveSettings();
    } catch (error) {
        const code = error instanceof CommunityShareError ? error.code : 'daily_sync_failed';
        const message = error instanceof Error ? error.message : t('ui.communityShareClient.dailySyncFailed');
        if (isThisComputersKeyProblem(code)) {
            console.warn('Community daily activity sync: this computer is not connected.', code);
        } else if (SYNC_STOP_CODES.has(code)) {
            const at = new Date().toISOString();
            commitCommunityShare(plugin, live => ({
                ...live,
                scheduledPublishEnabled: false,
                publishHistory: appendHistory(live, {
                    id: `daily-sync-${at}`,
                    action: 'sync',
                    status: 'failed',
                    at,
                    message: `${message} Sharing stopped.`
                }),
                lastError: message
            }));
            await plugin.saveSettings();
        } else {
            console.warn('Community daily activity sync failed:', message);
        }
    }
}

/**
 * Standing-share sync: while sharing is on, keep the live report current.
 * Silent by design (no Notices) — outcomes land in settings/history and the
 * sharing settings screen. Skips when nothing changed since the last sync.
 */
// The scheduled sync is reachable from the 20 s startup timer, the 6 h
// interval, Resume, and the settings preview builder. Two of those can
// overlap; a second run while one is in flight would publish the same
// payload twice and write two history entries. Callers share the in-flight
// promise instead.
let shareSyncInflight: Promise<'synced' | 'skipped' | 'failed'> | null = null;

export function syncCommunityShareIfDue(plugin: RadialTimelinePlugin): Promise<'synced' | 'skipped' | 'failed'> {
    if (shareSyncInflight) return shareSyncInflight;
    shareSyncInflight = runShareSync(plugin).finally(() => {
        shareSyncInflight = null;
    });
    return shareSyncInflight;
}

async function runShareSync(plugin: RadialTimelinePlugin): Promise<'synced' | 'skipped' | 'failed'> {
    const current = normalizeCommunityShareSettings(plugin.settings.communityShare);
    try {
        await takeOfflineIfPrivate(plugin, current);
    } catch {
        return 'failed'; // SAFE: takeOfflineIfPrivate has logged why, and the next sync tries again
    }
    if (!current.enabled || !current.scheduledPublishEnabled) return 'skipped';
    // Belt-and-braces alongside scheduledPublishEnabled: a paused vault never
    // pushes, even if some path left the schedule flag on.
    if (current.sharingPaused) return 'skipped';
    if (current.connection.status !== 'connected' || !current.connection.connectionId || !current.connection.secretId) return 'skipped';
    if (current.audience !== 'public' || current.tier < 1 || current.tier > 4) return 'skipped';
    await tellOwedResume(plugin);

    try {
        const preview = await buildCommunitySharePreview(plugin);
        if (preview.payloadHash === current.connection.lastSyncedPayloadHash) {
            // The report is unchanged, but a due one-time season backfill must
            // not wait for new writing (a paused author would never get it).
            // syncCommunityDailyIfEligible applies its own pause/tier/connection
            // gates and records the marker only on server success.
            // The same goes for the vault's ID while it isn't settled.
            if (await isVaultIdUnsettled(plugin, current.connection.secretId) || isDailyBackfillDue(current)) await syncCommunityDailyIfEligible(plugin, current.connection);
            return 'skipped';
        }
        // A Pause or Disconnect that landed while the preview was building is
        // a clean skip, not a failed sync with an error entry.
        const live = normalizeCommunityShareSettings(plugin.settings.communityShare);
        if (!isStillSendable(live, current.connection) || !live.scheduledPublishEnabled || !live.manualPublishEnabled
            || live.audience !== 'public' || live.tier !== current.tier) return 'skipped';

        commitCommunityShare(plugin, state => ({
            ...state,
            preview: {
                status: 'ready',
                generatedAt: new Date().toISOString(),
                previewHash: preview.previewHash,
                payloadHash: preview.payloadHash,
                reportPeriod: 'weekly',
                summary: preview.summary
            }
        }));
        await plugin.saveSettings();
        await publishCommunityShareReport(plugin, 'scheduled');
        // Companion daily-aggregate sync rides along with the successful
        // report sync; it handles its own failures and never throws.
        await syncCommunityDailyIfEligible(plugin, current.connection);
        return 'synced';
    } catch (error) {
        const code = error instanceof CommunityShareError ? error.code : 'sync_failed';
        const message = error instanceof Error ? error.message : t('ui.communityShareClient.shareSyncFailed');
        if (isThisComputersKeyProblem(code)) return 'failed';
        const stopped = SYNC_STOP_CODES.has(code);
        const at = new Date().toISOString();
        // A disconnect Community reported is already recorded, with its own note.
        const reported = code === 'connection_disconnected';
        commitCommunityShare(plugin, live => ({
            ...live,
            scheduledPublishEnabled: stopped ? false : live.scheduledPublishEnabled,
            publishHistory: appendHistory(live, {
                id: `sync-${at}`,
                action: 'sync',
                status: 'failed',
                at,
                message: stopped ? `${message} Sharing stopped.` : message
            }),
            lastError: reported ? live.lastError : message
        }));
        await plugin.saveSettings();
        return 'failed';
    }
}

// -- Timeline sharing (Settings → Community) ----------------------------------

/** A share as the website summarizes it. Never carries the document. */
export interface TimelineShareSummary {
    status: 'private' | 'active';
    scene_count: number;
    revealed_count: number;
    hidden_scene_fields: TimelineSceneDetail[];
    generic_subplot_names: boolean;
    /** Community's revision of the timeline; read only when it is a whole number. */
    document_revision?: number;
}

/** The revision a push answer reports, or undefined when it carries none. */
export function answeredRevision(answer: TimelineShareAnswer): number | undefined {
    const revision = answer.share?.document_revision;
    return Number.isInteger(revision) && (revision as number) >= 1 ? revision : undefined;
}

export type TimelineSceneDetail = 'title' | 'synopsis' | 'characters' | 'povMode' | 'when';

export interface TimelineShareAnswer {
    ok: true;
    shared: boolean;
    project_id: string;
    share?: TimelineShareSummary;
    summary?: { scenes_without_stable_id: number; reveals_dropped: number[] };
    preview_document?: TimelinePreviewDocument;
    reader_access?: "available" | "unavailable" | "unknown";
    /** Who paused or stopped what for this book, and when (`status` only); read by readBookSharingState. */
    sharing?: BookSharingState | null;
}

export function isTimelineShareAnswer(value: unknown): value is TimelineShareAnswer {
    if (!value || typeof value !== 'object') return false;
    const answer = value as Partial<TimelineShareAnswer>;
    const share = answer.share;
    return answer.ok === true
        && typeof answer.shared === 'boolean'
        && typeof answer.project_id === 'string' && COMMUNITY_UUID_RE.test(answer.project_id)
        && (answer.reader_access === undefined || ["available", "unavailable", "unknown"].includes(answer.reader_access))
        && (answer.shared === false || (!!share
            && (share.status === 'private' || share.status === 'active')
            && Array.isArray(share.hidden_scene_fields)
            && typeof share.generic_subplot_names === 'boolean'));
}

async function postTimelineShare(plugin: RadialTimelinePlugin, body: Record<string, unknown>): Promise<TimelineShareAnswer> {
    const answer = await postCommunityFunction(
        plugin,
        'timeline-share-sync',
        body,
        isTimelineShareAnswer,
        { code: 'timeline_share_failed', message: t('ui.communityShareClient.timelineShareFailed') },
        t('ui.communityShareClient.timelineShareUnexpected')
    );
    // The preview only draws the wheel in Settings: one that can't be read is left out, never failing the answer.
    const preview: unknown = answer.preview_document;
    return {
        ...answer,
        preview_document: isTimelinePreviewDocument(preview) ? preview : undefined,
        sharing: readBookSharingState((answer as { sharing?: unknown }).sharing),
    };
}

function isUpdatesNoticeAnswer(value: unknown): value is { ok: true; sharing: unknown } {
    const body = value as { ok?: unknown; sharing?: unknown };
    return body?.ok === true && readBookSharingState(body.sharing) !== null;
}

/**
 * Keep timeline updated turned off or on in this vault: one content-free
 * notice on `timeline-share-sync`, the book's key and, for a resume, the time
 * of a stop whose own notice never arrived. Cleared once told, or when the book
 * has no timeline on Community to tell about. Never throws.
 */
async function tellOwedUpdatesNotice(plugin: RadialTimelinePlugin, bookId: string): Promise<void> {
    const before = normalizeCommunityShareSettings(plugin.settings.communityShare);
    const record = timelineShareFor(before, bookId);
    const owed = record?.updatesNoticeOwed;
    const profileId = before.connection.profileId;
    if (!owed || !profileId) return;
    let settled = false;
    try {
        const { connectionId, currentSecret, connection } = await requireActiveConnection(plugin, true);
        assertStillSendable(plugin, connection, true, true);
        await postCommunityFunction(
            plugin,
            'timeline-share-sync',
            {
                action: owed.action === 'stop' ? 'stop_updates' : 'resume_updates',
                connection_id: connectionId,
                current_secret: currentSecret,
                plugin_book_key: communityBookKeys(plugin).send(bookId),
                ...(owed.action === 'resume' && owed.stoppedAt ? { stopped_at: owed.stoppedAt } : {}),
            },
            isUpdatesNoticeAnswer,
            { code: 'sharing_notice_failed', message: t('ui.communityShareClient.sharingNoticeFailed') },
            t('ui.communityShareClient.sharingNoticeUnexpected')
        );
        settled = true;
    } catch (error) {
        const code = error instanceof CommunityShareError ? error.code : 'sharing_notice_failed';
        // No timeline on Community, or none this vault sends to: nothing to tell.
        settled = code === 'timeline_not_shared' || code === 'book_disconnected' || code === 'book_deleted';
        if (!settled) console.warn('Community timeline notice not sent yet:', error instanceof Error ? error.message : error);
    }
    if (!settled) return;
    await saveTimelineRecord(plugin, bookId, profileId, current => (
        current.updatesNoticeOwed?.action === owed.action && current.updatesNoticeOwed.stoppedAt === owed.stoppedAt
            ? { ...current, updatesNoticeOwed: undefined }
            : current
    ));
}

/**
 * Keep timeline updated turned on again after this vault turned it off: the
 * record owes Community a resume, sent before the next push. A stop Community
 * never heard rides along as `stopped_at`.
 */
function resumeAfterStop(record: CommunityTimelineShareRecord | undefined): Pick<CommunityTimelineShareRecord, 'updatesNoticeOwed'> {
    if (!record?.updatesStoppedAt && !record?.updatesNoticeOwed) return {};
    if (record.updatesNoticeOwed?.action === 'resume') return { updatesNoticeOwed: record.updatesNoticeOwed };
    const untoldStop = record.updatesNoticeOwed?.action === 'stop' ? record.updatesNoticeOwed.stoppedAt : undefined;
    return { updatesNoticeOwed: { action: 'resume', ...(untoldStop ? { stoppedAt: untoldStop } : {}) } };
}

async function saveTimelineRecord(
    plugin: RadialTimelinePlugin,
    bookId: string,
    profileId: string,
    update: (record: CommunityTimelineShareRecord) => CommunityTimelineShareRecord
): Promise<void> {
    commitCommunityShare(plugin, live => {
        // The author may have reconnected as someone else while this was out.
        if (live.connection.profileId !== profileId) return live;
        const base = timelineShareFor(live, bookId) ?? { profileId, enabled: false };
        const next = update(base);
        // The revision this vault last saw stays until a newer one is known,
        // whatever else an update rebuilds (see documentRevision).
        const documentRevision = next.documentRevision ?? base.documentRevision;
        return {
            ...live,
            timelineShares: { ...live.timelineShares, [bookId]: { ...next, ...(documentRevision ? { documentRevision } : {}) } },
        };
    });
    await plugin.saveSettings();
}

/** The code of a send held in the vault because the book could not be read whole. Nothing was sent. */
const TIMELINE_SCAN_HELD = 'timeline_scan_held';

/**
 * Why this book's timeline cannot be read whole right now, or null when it
 * can. A timeline built from a partial read looks to the website like scenes
 * the author removed, so a send the plugin knows is incomplete is never made:
 *
 * - `layout`: Obsidian has not finished opening the vault.
 * - `folder`: the book's folder is not in the vault (not created yet on this
 *   device, or still on its way from a sync service).
 * - `unread`: a note in the folder (`notePath`, the first one found) has not
 *   been read into Obsidian's metadata cache yet, so the scene it may hold
 *   would be left out.
 *
 * A background update that meets a hold sends nothing and records nothing;
 * Settings → Community asks again when it draws the book (timelineHeldNote),
 * so a hold that lasts is on screen with its next step.
 */
export type TimelineScanHold =
    | { kind: 'layout' }
    | { kind: 'folder' }
    | { kind: 'unread'; notePath: string };

export function timelineScanHold(plugin: RadialTimelinePlugin, book: Pick<BookProfile, 'sourceFolder'>): TimelineScanHold | null {
    const { workspace, vault, metadataCache } = plugin.app;
    if (!workspace.layoutReady) return { kind: 'layout' };
    const folder = normalizePath(book.sourceFolder);
    if (!vault.getFolderByPath(folder)) return { kind: 'folder' };
    const unread = vault.getMarkdownFiles().find(file => isPathInFolderScope(file.path, folder) && metadataCache.getFileCache(file) === null);
    return unread ? { kind: 'unread', notePath: unread.path } : null;
}

/**
 * Why Keep timeline updated is holding this book's updates, with the next
 * step, or null when nothing holds them. For the book's row in Settings →
 * Community, which is drawn only once the vault has opened.
 */
export function timelineHeldNote(plugin: RadialTimelinePlugin, book: Pick<BookProfile, 'sourceFolder'>): string | null {
    const hold = timelineScanHold(plugin, book);
    if (!hold || hold.kind === 'layout') return null;
    return hold.kind === 'folder'
        ? t('ui.communityShareSection.timelineHeldFolder', { folder: normalizePath(book.sourceFolder) })
        : t('ui.communityShareSection.timelineHeldUnread', { note: hold.notePath });
}

/**
 * Send one book's timeline. Returns null when nothing changed since the last
 * send. `create` is the author turning Share timeline on; a background update
 * cannot create, so a timeline deleted on the website stays deleted.
 *
 * Checked again immediately before the request leaves: reading the book awaits,
 * and Pause or Disconnect can land in that window.
 */
/**
 * What this computer knows about its own standing on Community, per book:
 * `seen`, the timeline revision Community last answered to ITS key, and
 * `tried`, a revision it checked in for and was refused (the timeline changed
 * on Community, or is paused or edited there), so it doesn't ask again until
 * the revision moves. Kept in Obsidian's local storage for this vault, which
 * stays on this computer (data.json travels to the vault's other computers).
 * Named after the key, so a computer connected again starts afresh.
 */
interface StandingHere {
    seen: Record<string, number>;
    tried: Record<string, number>;
}

async function standingHereStorageKey(currentSecret: string): Promise<string> {
    return `rt-community-seen-${(await sha256Hex(currentSecret)).slice(0, 16)}`;
}

function revisionsIn(value: unknown): Record<string, number> {
    const revisions: Record<string, number> = {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) return revisions;
    for (const [bookId, revision] of Object.entries(value)) {
        if (typeof revision === 'number' && Number.isInteger(revision) && revision >= 1) revisions[bookId] = revision;
    }
    return revisions;
}

function readStandingHere(plugin: RadialTimelinePlugin, storageKey: string): StandingHere {
    const stored: unknown = plugin.app.loadLocalStorage(storageKey);
    const record = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored as Record<string, unknown> : {};
    return { seen: revisionsIn(record.seen), tried: revisionsIn(record.tried) };
}

function writeStandingHere(plugin: RadialTimelinePlugin, storageKey: string, part: keyof StandingHere, bookId: string, revision: number): void {
    const standing = readStandingHere(plugin, storageKey);
    plugin.app.saveLocalStorage(storageKey, { ...standing, [part]: { ...standing[part], [bookId]: revision } });
}

/**
 * True when this computer should check in for a book: the vault last saw
 * revision `revision` (synced settings), and this computer neither has that
 * revision on Community nor was refused a check-in for it. "Not equal", not
 * "below": a timeline shared again starts its revisions afresh.
 */
function needsCheckIn(standing: StandingHere, bookId: string, revision: number | undefined): boolean {
    return revision !== undefined && standing.seen[bookId] !== revision && standing.tried[bookId] !== revision;
}

/**
 * The one refusal that settles a check-in for its revision: Community's
 * timeline isn't this one, and asking again at that revision changes nothing.
 * A pause or an edit on Community is not settled: Resume, or the timeline
 * coming back to the vault, leaves the revision as it was, and the check-in
 * must go then.
 */
const CHECK_IN_SETTLED: ReadonlySet<string> = new Set(['timeline_check_in_differs']);

/**
 * While this computer is behind on a book (Obsidian Sync still bringing it),
 * the timeline sync runs every minute (main.ts) so it checks in as soon as
 * its scenes match, before the author's edits make that impossible. Thirty
 * tries for the same books, then it waits for the regular sync.
 */
const CATCH_UP_TRIES = 30;
let catchUp: { behind: string; triesLeft: number } | null = null;

function noteBehind(behind: string[]): void {
    const signature = behind.sort().join('|');
    if (!signature) {
        catchUp = null;
    } else if (catchUp?.behind === signature) {
        catchUp.triesLeft = Math.max(0, catchUp.triesLeft - 1);
    } else {
        catchUp = { behind: signature, triesLeft: CATCH_UP_TRIES };
    }
}

/** True while this computer should try its timeline sync again soon (see noteBehind). */
export function timelineCatchUpDue(): boolean {
    return (catchUp?.triesLeft ?? 0) > 0;
}

/** The book as it is now, or a refusal when it is gone or reads its scenes from another folder than `asked`. */
function bookStillThere(plugin: RadialTimelinePlugin, asked: Pick<BookProfile, 'id' | 'sourceFolder'>): BookProfile {
    const book = plugin.settings.books?.find(candidate => candidate.id === asked.id);
    if (book && book.sourceFolder === asked.sourceFolder) return book;
    throw new CommunityShareError('book_changed', t('ui.communityShareSection.bookTitleChanged'));
}

/** What the author named this book: in Books, in its old Public label, and in Publish. */
const nameChoice = (plugin: RadialTimelinePlugin, book: BookProfile): string =>
    JSON.stringify([book.title, book.publicLabel, bookPublishTitle(plugin, book)]);

async function pushTimeline(plugin: RadialTimelinePlugin, asked: Pick<BookProfile, 'id' | 'sourceFolder'>, create: boolean, clicked?: ProjectSyncOptions['connectionId']): Promise<TimelineShareAnswer | null> {
    // Copied: the settings may change this book while its scenes are read, and what is sent is checked against the copy.
    const book = { ...bookStillThere(plugin, asked) };
    const named = nameChoice(plugin, book);
    const { connectionId, currentSecret, connection } = await requireActiveConnection(plugin);
    // From here on the connection is this one (assertStillSendable, before the request).
    assertClickedConnection(plugin, clicked);
    const profileId = connection.profileId;
    if (!profileId) throw new CommunityShareError('connection_required', t('ui.communityShareClient.connectBeforeSync'));

    // Keep timeline updated turned back on: Community hears that first, since a
    // push does not end a stop. Turning it on (create) is the moment it is owed.
    const stopped = timelineShareFor(normalizeCommunityShareSettings(plugin.settings.communityShare), book.id);
    if (create && stopped && !stopped.enabled && resumeAfterStop(stopped).updatesNoticeOwed) {
        await saveTimelineRecord(plugin, book.id, profileId, record => ({ ...record, ...resumeAfterStop(record), updatesStoppedAt: undefined }));
    }

    const hold = timelineScanHold(plugin, book);
    if (hold) {
        throw new CommunityShareError(TIMELINE_SCAN_HELD, t(hold.kind === 'folder'
            ? 'ui.communityShareClient.timelineFolderMissing'
            : 'ui.communityShareClient.timelineStillReading'));
    }
    // "Is this <book> on Community?" is waiting, or no check has settled it
    // this session: a timeline now could give a new card a history, and
    // Community could no longer join it to the original (bookRecognition.ts).
    // Held like a book still being read.
    const recognition = await recognitionHoldFor(plugin, book.id, text => new Notice(text, 12000));
    if (recognition) {
        throw new CommunityShareError(TIMELINE_SCAN_HELD, recognition.kind === 'question'
            ? t('ui.communityShareSection.bookMatchHold', { title: recognition.match.title })
            : t('ui.communityShareSection.bookMatchUnchecked'));
    }

    await loadBookCards(plugin, [book]);

    // This book's metadata comes from the same read as its scenes: the plugin-wide
    // BookMeta follows whichever book was read last.
    const { items, bookMeta } = await plugin.getSceneDataService().getSceneDataWithBookMeta({ sourcePath: book.sourceFolder });
    const before = normalizeCommunityShareSettings(plugin.settings.communityShare);
    const previous = timelineShareFor(before, book.id);
    if (hasAmbiguousSceneIdHolders(items, previous?.sceneIdPaths)) {
        throw new CommunityShareError('ambiguous_scene_ids', t('ui.communityShareClient.timelineDuplicateSceneIds'));
    }
    const holders = sceneIdHolders(items, previous?.sceneIdPaths);
    // Named as it is built: the label or the Title may have changed while the scenes were read.
    const labelledTitle = hasOldLabel(book) ? nameToSend(plugin, book) : undefined;
    if (hasOldLabel(book) && !labelledTitle) throw new CommunityShareError(TIMELINE_SCAN_HELD, noNameReason(plugin, book));
    const payload = buildTimelineSharePayload({
        items,
        bookMeta,
        book,
        labelledTitle,
        actCount: getConfiguredActCount(plugin.settings, book.id),
        pluginVersion: plugin.manifest.version,
        exportId: crypto.randomUUID(),
        now: new Date(),
        sceneIdHolders: holders,
    });
    if (payload.items.length === 0) {
        throw new CommunityShareError('empty_timeline', t('ui.communityShareClient.timelineNoScenes'));
    }
    if (previous?.updatesNoticeOwed?.action === 'resume') await tellOwedUpdatesNotice(plugin, book.id);

    const hash = await sha256Hex(timelinePayloadFingerprint(payload));
    // Community holds a changed send from a computer it hasn't seen with the
    // timeline as it stands (another computer of this vault sent since). So a
    // computer whose scenes match what this vault last sent checks in once,
    // sending that same timeline: Community installs nothing and records this
    // computer as caught up. Scenes that haven't finished syncing don't match,
    // so a computer that is behind never checks in by mistake.
    // A check-in that isn't the timeline Community has is refused with nothing
    // stored, so it can never put an update on hold.
    const standingKey = await standingHereStorageKey(currentSecret);
    const checkIn = !create && previous?.lastSentHash === hash
        && needsCheckIn(readStandingHere(plugin, standingKey), book.id, previous.documentRevision);
    if (!create && previous?.lastSentHash === hash && !checkIn) {
        // Nothing the website reads changed, but a note that holds an id may have
        // been renamed: remember it under its new path, or a later duplicate could
        // take the id from it.
        if (JSON.stringify(previous.sceneIdPaths ?? {}) !== JSON.stringify(holders)) { // SAFE: a share record saved before sceneIdPaths existed holds none
            await saveTimelineRecord(plugin, book.id, profileId, record => ({ ...record, sceneIdPaths: holders }));
        }
        return null;
    }

    const live = assertStillSendable(plugin, connection);
    if (!canShareTimelineToCommunity(live)) {
        throw new CommunityShareError('sharing_level_required', t('ui.communityShareClient.timelineLevelRequired'));
    }
    // Nothing waits from here to the request: another computer's settings can have changed the book since its scenes were read.
    // Keep timeline updated was turned off meanwhile: nothing goes, and there is nothing to report.
    if (!create && !timelineShareFor(live, book.id)?.enabled) return null;
    const bookNow = bookStillThere(plugin, book);
    if (nameChoice(plugin, bookNow) !== named || (labelledTitle && nameToSend(plugin, bookNow) !== labelledTitle)) {
        throw new CommunityShareError('book_changed', t('ui.communityShareSection.bookTitleChanged'));
    }
    let answer: TimelineShareAnswer;
    try {
        answer = await postTimelineShare(plugin, {
            connection_id: connectionId,
            current_secret: currentSecret,
            action: 'push',
            plugin_book_key: communityBookKeys(plugin).send(book.id),
            export: payload,
            ...(create ? { create: true } : {}),
            ...(checkIn ? { check_in: true } : {}),
        });
    } catch (error) {
        if (checkIn && previous?.documentRevision !== undefined
            && error instanceof CommunityShareError && CHECK_IN_SETTLED.has(error.code)) {
            writeStandingHere(plugin, standingKey, 'tried', book.id, previous.documentRevision);
            // Nothing was sent that the author needs to know about.
            if (error.code === 'timeline_check_in_differs') return null;
        }
        throw error;
    }
    const revision = answeredRevision(answer);
    if (revision) writeStandingHere(plugin, standingKey, 'seen', book.id, revision);

    await saveTimelineRecord(plugin, book.id, profileId, record => ({
        profileId,
        enabled: create || record.enabled,
        lastSentHash: hash,
        lastSentAt: new Date().toISOString(),
        ...(revision ? { documentRevision: revision } : {}),
        droppedReveals: answer.summary?.reveals_dropped ?? [], // SAFE: the share summary is optional in the response; absent = nothing dropped
        scenesWithoutStableId: answer.summary?.scenes_without_stable_id ?? 0, // SAFE: the share summary is optional in the response; absent = none
        sceneIdPaths: holders,
        // A resume Community has not heard yet goes again before the next push.
        ...(record.updatesNoticeOwed ? { updatesNoticeOwed: record.updatesNoticeOwed } : {}),
    }));
    return answer;
}

/**
 * Share timeline, turned on. Sends the book, private: the website holds it until
 * the author reviews it and goes live there. Syncs the book list first, because
 * a timeline attaches to the book's project shell. Turning it on is the
 * author's choice to send this book, so a book disconnected from this vault on
 * Community goes as a new private book (the next step its row offers); the
 * disconnected book stays on Community, and the two are kept separate.
 */
export async function startTimelineSharing(plugin: RadialTimelinePlugin, book: BookProfile): Promise<TimelineShareAnswer> {
    const current = normalizeCommunityShareSettings(plugin.settings.communityShare);
    if (!canShareTimelineToCommunity(current)) {
        throw new CommunityShareError('sharing_level_required', t('ui.communityShareClient.timelineLevelRequired'));
    }
    const asked = { id: book.id, sourceFolder: book.sourceFolder };
    // Taken at the click: the book list may wait behind another sync, and the connection can change meanwhile.
    const connectionId = connectionIdNow(plugin);
    await syncCommunityProjects(plugin, { shareAsNewBookKey: book.id, connectionId });
    const answer = await pushTimeline(plugin, asked, true, connectionId);
    if (!answer) throw new CommunityShareError('invalid_response', t('ui.communityShareClient.timelineShareUnexpected'));
    return answer;
}

/**
 * Keep timeline updated, turned off. Stops updates, then tells Community only
 * that it stopped, and when: taking the timeline offline or deleting it stays
 * on the website.
 */
export async function stopTimelineSharing(plugin: RadialTimelinePlugin, bookId: string): Promise<void> {
    const current = normalizeCommunityShareSettings(plugin.settings.communityShare);
    const profileId = current.connection.profileId;
    if (!profileId) return;
    const wasOn = timelineShareFor(current, bookId)?.enabled === true;
    const at = new Date().toISOString();
    await saveTimelineRecord(plugin, bookId, profileId, record => ({
        profileId,
        enabled: false,
        ...(wasOn ? { updatesStoppedAt: at, updatesNoticeOwed: { action: 'stop' as const, stoppedAt: at } } : {}),
        ...(!wasOn && record.updatesStoppedAt ? { updatesStoppedAt: record.updatesStoppedAt } : {}),
        ...(!wasOn && record.updatesNoticeOwed ? { updatesNoticeOwed: record.updatesNoticeOwed } : {}),
    }));
    if (wasOn) await tellOwedUpdatesNotice(plugin, bookId);
}

/**
 * True when the book's timeline was sent after `requestedAt`. A "not shared"
 * answer to a request older than that send predates the share (Share timeline
 * turned on while the request was out), so it must not turn sharing off.
 * Turning sharing on always stamps `lastSentAt`.
 */
function sentSince(record: CommunityTimelineShareRecord, requestedAt: number): boolean {
    return !!record.lastSentAt && Date.parse(record.lastSentAt) > requestedAt;
}

/**
 * Read one book's share for the Timeline block. READ-only, so it works while
 * sharing is paused, like the website context. A timeline deleted on the website
 * turns Share timeline off here, so the block never claims a share that is gone.
 */
export async function fetchTimelineShareStatus(plugin: RadialTimelinePlugin, bookId: string): Promise<TimelineShareAnswer> {
    const { connectionId, currentSecret, connection } = await requireActiveConnection(plugin);
    assertStillSendable(plugin, connection, true);
    const requestedAt = Date.now();
    const profileId = connection.profileId;
    let answer: TimelineShareAnswer;
    try {
        answer = await postTimelineShare(plugin, {
            connection_id: connectionId,
            current_secret: currentSecret,
            action: 'status',
            include_preview: true,
            plugin_book_key: communityBookKeys(plugin).send(bookId),
        });
    } catch (error) {
        // Disconnected from this vault on Community: Keep timeline updated turns off here, with when.
        if (error instanceof CommunityShareError && error.code === 'book_disconnected' && profileId) {
            await saveTimelineRecord(plugin, bookId, profileId, record => (
                record.enabled && !sentSince(record, requestedAt) ? { ...record, enabled: false, lastError: error.message } : record
            ));
        }
        throw error;
    }
    const record = timelineShareFor(normalizeCommunityShareSettings(plugin.settings.communityShare), bookId);
    if (!answer.shared && record?.enabled && profileId && !sentSince(record, requestedAt)) {
        await saveTimelineRecord(plugin, bookId, profileId, () => ({
            profileId,
            enabled: false,
            lastError: t('ui.communityShareClient.timelineRemovedOnWebsite'),
        }));
    }
    return answer;
}

/**
 * The author's detail and ring-name choices. The website holds them and applies
 * them where it serves the timeline, so this is a write, never a local setting,
 * and it stops at Pause with everything else outbound.
 */
export async function setTimelineShareDetails(
    plugin: RadialTimelinePlugin,
    bookId: string,
    details: { hiddenSceneFields?: TimelineSceneDetail[]; genericSubplotNames?: boolean }
): Promise<TimelineShareAnswer> {
    const { connectionId, currentSecret, connection } = await requireActiveConnection(plugin);
    const live = assertStillSendable(plugin, connection);
    if (!canShareTimelineToCommunity(live)) {
        throw new CommunityShareError('sharing_level_required', t('ui.communityShareClient.timelineLevelRequired'));
    }
    return postTimelineShare(plugin, {
        connection_id: connectionId,
        current_secret: currentSecret,
        action: 'set_details',
        plugin_book_key: communityBookKeys(plugin).send(bookId),
        ...(details.hiddenSceneFields ? { hidden_scene_fields: details.hiddenSceneFields } : {}),
        ...(details.genericSubplotNames !== undefined ? { generic_subplot_names: details.genericSubplotNames } : {}),
    });
}

let timelineSyncInflight: Promise<void> | null = null;

/**
 * Standing timeline sync: every book with Share timeline on, when its timeline
 * changed. Silent by design, like the report sync: outcomes land on the book's
 * record for the Timeline block. Never throws, and overlapping callers share one
 * run.
 */
export function syncCommunityTimelinesIfDue(plugin: RadialTimelinePlugin): Promise<void> {
    if (timelineSyncInflight) return timelineSyncInflight;
    timelineSyncInflight = runTimelineSync(plugin).then(() => noteStandingHere(plugin)).finally(() => {
        timelineSyncInflight = null;
    });
    return timelineSyncInflight;
}

async function runTimelineSync(plugin: RadialTimelinePlugin): Promise<void> {
    const current = normalizeCommunityShareSettings(plugin.settings.communityShare);
    if (!canShareTimelineToCommunity(current) || !hasCommunityConnection(current)) return;
    const profileId = current.connection.profileId;
    if (!profileId) return;
    await tellOwedResume(plugin);

    for (const book of plugin.settings.books ?? []) { // SAFE: no books configured means nothing to send
        if (!timelineShareFor(current, book.id)?.enabled || !book.sourceFolder?.trim()) continue;
        const requestedAt = Date.now();
        try {
            await pushTimeline(plugin, book, false);
        } catch (error) {
            const code = error instanceof CommunityShareError ? error.code : 'timeline_share_failed';
            // Pause or Disconnect landing mid-run is a clean stop, not a failure;
            // a disconnect Community reported is recorded with its own note.
            if (code === 'sharing_paused' || code === 'connection_changed' || code === 'connection_disconnected') return;
            // This computer's key: the vault's other computers keep sending.
            if (isThisComputersKeyProblem(code)) return;
            // A book that cannot be read whole yet, or that changed while it was
            // read, is held here, with nothing sent and nothing recorded, and
            // tried again on the next cycle.
            if (code === TIMELINE_SCAN_HELD || code === 'book_changed') continue;
            const message = error instanceof Error ? error.message : t('ui.communityShareClient.timelineShareFailed');
            const removed = code === 'timeline_not_shared';
            // Disconnected from this vault on Community: updates stop here, with when.
            const ended = removed || code === 'book_disconnected';
            try {
                await saveTimelineRecord(plugin, book.id, profileId, record => {
                    // Share timeline was turned on again while this update was out.
                    if (ended && sentSince(record, requestedAt)) return record;
                    return {
                        ...record,
                        enabled: ended ? false : record.enabled,
                        lastError: removed ? t('ui.communityShareClient.timelineRemovedOnWebsite') : message,
                    };
                });
            } catch (saveError) {
                console.warn('Community timeline sync could not record its outcome:', saveError instanceof Error ? saveError.message : saveError);
            }
            if (SYNC_STOP_CODES.has(code)) return;
        }
    }
}

/**
 * After a timeline sync: which shared books this computer is still behind on
 * (it hasn't checked in at the revision the vault last saw). Drives the
 * minute-by-minute catch-up (timelineCatchUpDue). Never throws.
 */
async function noteStandingHere(plugin: RadialTimelinePlugin): Promise<void> {
    const behind: string[] = [];
    try {
        const current = normalizeCommunityShareSettings(plugin.settings.communityShare);
        const secret = canShareTimelineToCommunity(current) && hasCommunityConnection(current) && current.connection.secretId
            ? await getSecret(plugin.app, current.connection.secretId)
            : null;
        if (secret) {
            const standing = readStandingHere(plugin, await standingHereStorageKey(secret));
            for (const [bookId, record] of Object.entries(current.timelineShares ?? {})) { // SAFE: a vault with no timeline records shares no timeline
                if (record?.enabled && needsCheckIn(standing, bookId, record.documentRevision)) {
                    behind.push(`${bookId}:${record.documentRevision}`);
                }
            }
        }
    } catch (error) {
        console.warn('Community timeline sync could not read this computer\'s standing:', error instanceof Error ? error.message : error);
    }
    noteBehind(behind);
}

// -- Book from Community (Settings → Community) -------------------------------
//
// A book whose timeline was made on the website, brought into the vault as a
// new book. The one read the plugin gets: `read` answers the author's own
// stored timeline and, when they ticked it on the website, their own released
// scene text, and only while the website holds an open transfer for this
// connection. Nothing about the vault is sent but the new book's id and the
// scene ids it wrote. Contract: Command Center "Stage B contract"; the writer
// is communityShare/bookTransferWriter.ts.

/** The code of a call the website answered without a refusal code of its own. */
export const BOOK_TRANSFER_FAILED = 'book_transfer_failed';

/** Community no longer holds this transfer (deleted, or past keeping): it has ended, the same as cancelled. */
export function isBookTransferNotFound(error: unknown): boolean {
    return error instanceof CommunityShareError && error.code === 'transfer_not_found';
}

/**
 * One call to timeline-transfer-sync. The outcome is a book whose timeline is
 * kept updated from this vault, so the gate is the timeline's: connected, not
 * paused, and a level above Private. Checked before the secret is read and
 * again immediately before the request leaves, like every sender here.
 */
async function postBookTransfer<T>(
    plugin: RadialTimelinePlugin,
    action: Record<string, unknown>,
    read: (value: unknown) => T | null
): Promise<T> {
    const { connectionId, currentSecret, connection } = await requireActiveConnection(plugin);
    const live = assertStillSendable(plugin, connection);
    if (!canShareTimelineToCommunity(live)) {
        throw new CommunityShareError('sharing_level_required', t('ui.communityShareClient.timelineLevelRequired'));
    }
    const unexpected = t('ui.communityShareClient.bookTransferUnexpected');
    const raw = await postCommunityFunction(
        plugin,
        'timeline-transfer-sync',
        { connection_id: connectionId, current_secret: currentSecret, ...action },
        isOkResponse,
        { code: BOOK_TRANSFER_FAILED, message: t('ui.communityShareClient.bookTransferFailed') },
        unexpected
    );
    const answer = read(raw);
    if (answer === null) throw new CommunityShareError('invalid_response', unexpected);
    return answer;
}

/** The books Community is holding for this vault. Sends the connection's credentials and nothing else. */
export function listBookTransfers(plugin: RadialTimelinePlugin): Promise<BookTransferOffer[]> {
    return postBookTransfer(plugin, { action: 'list' }, readBookTransferList);
}

/**
 * One waiting book: its timeline, its Writing Studio drafts, and its released
 * text when the author ticked that on the website. Asks for the drafts: Community
 * refuses a book with drafts to a plugin that does not, so no note is written without its draft.
 */
export function readBookTransfer(plugin: RadialTimelinePlugin, transferId: string): Promise<BookTransferRead> {
    return postBookTransfer(plugin, { action: 'read', transfer_id: transferId, with_drafts: true }, value => readBookTransferRead(value, transferId));
}

/**
 * Tell Community the notes are written. Carries the new book's id, the scene
 * ids, and the drafts written (scene and revision), no text. A repeat gets the
 * same answer, so it is safe to send again.
 */
export function finishBookTransfer(
    plugin: RadialTimelinePlugin,
    transferId: string,
    done: { pluginBookKey: string; sceneIds: string[]; drafts: readonly TransferDraftWritten[] }
): Promise<BookTransferDone> {
    return postBookTransfer(
        plugin,
        {
            action: 'done', transfer_id: transferId, plugin_book_key: done.pluginBookKey, scene_ids: done.sceneIds,
            drafts: done.drafts.map(draft => ({ scene_id: draft.sceneId, revision: draft.revision })),
        },
        value => readBookTransferDone(value, done.pluginBookKey)
    );
}

/** Where a transfer stands on Community. Asked whenever the plugin is not sure: it never assumes. */
export function fetchBookTransferState(plugin: RadialTimelinePlugin, transferId: string): Promise<BookTransferState> {
    return postBookTransfer(plugin, { action: 'state', transfer_id: transferId }, readBookTransferState);
}

/**
 * Keep timeline updated, turned on for a book Community already follows from
 * this vault (a book just made from Community). Sends nothing itself: the next
 * timeline update goes out with the book sync, without `create`.
 */
export async function keepTimelineUpdated(plugin: RadialTimelinePlugin, bookId: string): Promise<void> {
    const profileId = normalizeCommunityShareSettings(plugin.settings.communityShare).connection.profileId;
    if (!profileId) throw new CommunityShareError('connection_required', t('ui.communityShareClient.connectBeforeSync'));
    await saveTimelineRecord(plugin, bookId, profileId, record => ({ profileId, enabled: true, ...resumeAfterStop(record) }));
}

// -- Scene text (Settings → Community → Vault → Community) --------------------
//
// The only path by which scene text leaves the vault. A scene is asked for on
// Community (contract 2026-11-22, "Scene text asked on Community, sent from
// the vault"); the vault answers: one call in sceneTextRequests.ts sends text,
// and it is called only from the Send button of the "Send scene to Community" dialog
// (SceneTextSendModal), after the author has seen the very blocks that
// go. A release or an update always names the request it answers. No sync,
// timer or startup hook calls it: status, requests, consent and decline carry
// no text, and nothing here runs on its own. Below Level 4 nothing here leaves.
// Request shapes: sceneTextRequests.ts. Doctrine:
// docs/engineering/standards/writing-session-privacy.md.

export type SceneReleaseRating = 'general' | 'mature';

/**
 * Why a person at Radial Timeline held a scene after a report. Reports never
 * hide a scene; only a hold does (decision 2026-11-22, "Scene text goes to
 * human review, not AI").
 */
export type SceneReleaseHold = 'privacy' | 'copyright';

/**
 * Whether readers can open a scene, from `hidden` and `hold`:
 *   hidden, with a hold     held after review (or this very text was held before)
 *   hidden, with no hold    an earlier version was held: waiting for review
 */
export interface SceneReleaseVisibility {
    hidden: boolean;
    hold: SceneReleaseHold | null;
}

/** One released scene as the website reports it. Never carries the text. */
export interface SceneReleaseSummary {
    id: string;
    /** The stable id of the timeline scene the release sits on now; null when it is detached. */
    scene_id: string | null;
    scene_title: string;
    version: number;
    rating: SceneReleaseRating;
    words: number;
    /** SHA-256 of the released text, as sceneReleaseText.sceneTextHash computes it. */
    text_hash: string;
    /** Hidden from readers: held after review, or waiting for review (SceneReleaseVisibility). */
    hidden: boolean;
    hold: SceneReleaseHold | null;
    released_at: string;
    updated_at: string;
    /** This status contains a count. The separate Studio picker receives reader IDs and handles.
     * Importing selected replies stores their handles in the review and Editorialism. */
    readers: number;
}

export interface SceneReleaseStatus {
    project_id: string;
    /** Whether the account has agreed to the release terms. */
    consent: boolean;
    standing: null | 'account_flagged' | 'account_deletion_pending';
    has_timeline: boolean;
    /** Released scenes allowed per book for this account. */
    limit: number;
    releases: SceneReleaseSummary[];
}

/** What the website answers to a release or an update: the fields the plugin reads. */
export interface SceneReleaseResult {
    release: {
        id: string;
        scene_title: string;
        version: number;
        rating: SceneReleaseRating;
        words: number;
        /** A scene can be hidden on arrival: SceneReleaseVisibility. */
        hidden: boolean;
        hold: SceneReleaseHold | null;
        released_at: string;
        updated_at: string;
    };
}

interface SceneReleaseConsentAnswer {
    ok: true;
    version: string;
}

const SCENE_TEXT_HASH_RE = /^[0-9a-f]{64}$/;
const SCENE_RELEASE_RATINGS: ReadonlySet<unknown> = new Set(['general', 'mature']);
const SCENE_RELEASE_STANDINGS: ReadonlySet<unknown> = new Set([null, 'account_flagged', 'account_deletion_pending']);
const SCENE_RELEASE_HOLDS: ReadonlySet<unknown> = new Set([null, 'privacy', 'copyright']);

function isVersion(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 1;
}

function isSceneReleaseSummary(value: unknown): value is SceneReleaseSummary {
    if (!value || typeof value !== 'object') return false;
    const release = value as Partial<SceneReleaseSummary>;
    return typeof release.id === 'string' && release.id.length > 0
        && (release.scene_id === null || typeof release.scene_id === 'string')
        && typeof release.scene_title === 'string'
        && isVersion(release.version)
        && SCENE_RELEASE_RATINGS.has(release.rating)
        && isCount(release.words)
        && typeof release.text_hash === 'string' && SCENE_TEXT_HASH_RE.test(release.text_hash)
        && typeof release.hidden === 'boolean'
        && SCENE_RELEASE_HOLDS.has(release.hold)
        && typeof release.released_at === 'string'
        && typeof release.updated_at === 'string'
        && isCount(release.readers);
}

export function isSceneReleaseStatus(value: unknown): value is SceneReleaseStatus {
    if (!value || typeof value !== 'object') return false;
    const status = value as Partial<SceneReleaseStatus>;
    // The project id becomes part of a link: only a UUID is accepted.
    return typeof status.project_id === 'string' && COMMUNITY_UUID_RE.test(status.project_id)
        && typeof status.consent === 'boolean'
        && SCENE_RELEASE_STANDINGS.has(status.standing)
        && typeof status.has_timeline === 'boolean'
        && isCount(status.limit)
        && Array.isArray(status.releases) && status.releases.every(isSceneReleaseSummary);
}

export function isSceneReleaseResult(value: unknown): value is SceneReleaseResult {
    if (!value || typeof value !== 'object') return false;
    const release = (value as Partial<SceneReleaseResult>).release;
    return !!release && typeof release === 'object'
        && typeof release.id === 'string' && release.id.length > 0
        && typeof release.scene_title === 'string'
        && isVersion(release.version)
        && SCENE_RELEASE_RATINGS.has(release.rating)
        && isCount(release.words)
        && typeof release.hidden === 'boolean'
        && SCENE_RELEASE_HOLDS.has(release.hold)
        && typeof release.released_at === 'string'
        && typeof release.updated_at === 'string';
}

/**
 * What the author is told about a hidden scene, or null when readers can
 * open it. A scene is hidden only by a person's hold, never by a report.
 */
export function hiddenSceneNote(release: SceneReleaseVisibility): string | null {
    if (!release.hidden) return null;
    if (!release.hold) return t('ui.sceneReleaseModal.stateWaiting');
    return t('ui.sceneReleaseModal.stateHeld', { reason: sceneHoldReason(release.hold) });
}

function sceneHoldReason(hold: SceneReleaseHold): string {
    return hold === 'privacy' ? t('ui.sceneReleaseModal.holdPrivacy') : t('ui.sceneReleaseModal.holdCopyright');
}

function isSceneReleaseConsentAnswer(value: unknown): value is SceneReleaseConsentAnswer {
    const answer = value as Partial<SceneReleaseConsentAnswer>;
    return answer?.ok === true && answer.version === SCENE_AUTHOR_AGREEMENT_VERSION;
}

/** Why a scene's cleaned text can't be released, in the author's words. */
export function sceneTextProblemMessage(problem: SceneTextProblem): string {
    if (problem === 'empty') return t('ui.communityShareClient.sceneReleaseEmpty');
    if (problem === 'too_many_words') return t('ui.communityShareClient.sceneReleaseTooLong');
    return t('ui.communityShareClient.sceneReleaseTooLarge');
}

/**
 * Whether a scene-text call may leave: a connected vault, sharing not paused
 * (Pause is a full outbound freeze, so even the status read stops), and Level
 * 4, the gate for scene text.
 */
function assertSceneReleaseAllowed(settings: CommunityShareSettings): void {
    if (!hasCommunityConnection(settings)) {
        throw new CommunityShareError('connection_required', t('ui.communityShareClient.connectBeforeSync'));
    }
    if (settings.sharingPaused) {
        throw new CommunityShareError('sharing_paused', t('ui.communityShareClient.sceneReleasePaused'));
    }
    if (!canShareSceneText(settings)) {
        throw new CommunityShareError('sharing_level_required', t('ui.communityShareClient.sceneReleaseLevelRequired'));
    }
}

/**
 * One call to scene-release-sync for one book. `action` holds the action name
 * and exactly that action's own keys: the website refuses any extra or missing
 * key. Gated before the secret is read and again immediately before the
 * request leaves, like every sender here.
 */
export async function postSceneRelease<T>(
    plugin: RadialTimelinePlugin,
    book: Pick<BookProfile, 'id'>,
    action: Record<string, unknown>,
    isSuccess: (value: unknown) => value is T
): Promise<T> {
    assertSceneReleaseAllowed(normalizeCommunityShareSettings(plugin.settings.communityShare));
    const { connectionId, currentSecret, connection } = await requireActiveConnection(plugin);
    const body = {
        connection_id: connectionId,
        current_secret: currentSecret,
        plugin_book_key: communityBookKeys(plugin).send(book.id),
        ...action,
    };
    assertSceneReleaseAllowed(assertStillSendable(plugin, connection));
    return postCommunityFunction(
        plugin,
        'scene-release-sync',
        body,
        isSuccess,
        { code: 'scene_release_failed', message: t('ui.communityShareClient.sceneReleaseFailed') },
        t('ui.communityShareClient.sceneReleaseUnexpected')
    );
}

/**
 * What the website holds for this book: its releases with their hashes, the
 * account's consent and standing, and the limit. The request names the book
 * and carries no text; the answer never carries any.
 */
export function fetchSceneReleaseStatus(plugin: RadialTimelinePlugin, book: Pick<BookProfile, 'id'>): Promise<SceneReleaseStatus> {
    return postSceneRelease(plugin, book, { action: 'status' }, isSceneReleaseStatus);
}

/** Record the author's agreement to the release terms, once per account. Carries no text. */
export async function acceptSceneReleaseTerms(plugin: RadialTimelinePlugin, book: Pick<BookProfile, 'id'>): Promise<void> {
    await postSceneRelease(plugin, book, { action: 'consent', terms_version: SCENE_AUTHOR_AGREEMENT_VERSION }, isSceneReleaseConsentAnswer);
}

async function callReportAction(
    plugin: RadialTimelinePlugin,
    endpoint: 'community-share-revoke' | 'community-share-delete' | 'community-share-disconnect',
    body: Record<string, unknown>
): Promise<ReportActionSuccess> {
    return postCommunityFunction(
        plugin,
        endpoint,
        body,
        isReportActionSuccess,
        { code: 'community_share_action_failed', message: t('ui.communityShareClient.actionFailed') },
        t('ui.communityShareClient.actionUnexpected')
    );
}

export async function revokeCommunityShareReport(plugin: RadialTimelinePlugin): Promise<ReportActionSuccess> {
    const current = normalizeCommunityShareSettings(plugin.settings.communityShare);
    const publishId = latestPublishId(current);
    if (!publishId) throw new CommunityShareError('publish_required', t('ui.communityShareClient.publishBeforeRevoke'));
    const secret = await getConnectedSecret(plugin, current);
    // At Private too: a report that finished sending after the author chose it (takeOfflineIfPrivate).
    assertStillSendable(plugin, current.connection, true, true);
    const result = await callReportAction(plugin, 'community-share-revoke', {
        publish_id: publishId,
        current_secret: secret
    });
    const at = result.revoked_at || new Date().toISOString();
    commitCommunityShare(plugin, live => ({
        ...live,
        scheduledPublishEnabled: false,
        connection: {
            ...live.connection,
            lastSyncedPayloadHash: undefined
        },
        publishHistory: appendHistory(live, {
            id: `revoke-${at}`,
            action: 'revoke',
            status: 'success',
            at,
            publishId,
            message: 'Sharing revoked and taken off the website.'
        }),
        lastError: undefined
    }));
    await plugin.saveSettings();
    return result;
}

export async function disconnectCommunityShare(plugin: RadialTimelinePlugin): Promise<ReportActionSuccess> {
    const current = normalizeCommunityShareSettings(plugin.settings.communityShare);
    // Read the local secret directly instead of via getConnectedSecret: a vault
    // that lost its secret must still be able to escape "Connected" rather than
    // being stranded forever. A missing secret skips the server call; an
    // existing secret keeps the normal disconnect_only behavior.
    const secret = current.connection.secretId
        ? await getSecret(plugin.app, current.connection.secretId)
        : null;
    // disconnect_only: stop updates and drop the local connection key, but
    // leave already-published content live. This matches the website's own
    // disconnect behavior — content management lives on the website. The server
    // call is best-effort: a missing secret, a network error, or a malformed
    // 2xx body must never strand local "Connected" state.
    let result: ReportActionSuccess | null = null;
    if (secret && current.connection.connectionId) {
        try {
            result = await callReportAction(plugin, 'community-share-disconnect', {
                connection_id: current.connection.connectionId,
                current_secret: secret,
                mode: 'disconnect_only'
            });
        } catch (error) {
            // Never log the secret — only the failure reason.
            console.warn(
                'Community Share disconnect server call failed; clearing local state anyway:',
                error instanceof Error ? error.message : error
            );
        }
    }
    const at = result?.disconnected_at || new Date().toISOString();
    if (current.connection.secretId) {
        const deleted = await deleteSecret(plugin.app, current.connection.secretId);
        if (!deleted) {
            console.warn('Community Share disconnect: local connection secret could not be deleted.');
        }
    }
    commitCommunityShare(plugin, live => ({
        ...live,
        enabled: false,
        scheduledPublishEnabled: false,
        sharingPaused: false,
        sharingNoticeOwed: undefined,
        connection: {
            ...live.connection,
            status: 'disconnected',
            disconnectedAt: at,
            serverDisconnect: undefined,
            lastSyncedPayloadHash: undefined,
            secretId: undefined,
            bookListSyncedAt: undefined,
            bookListSyncError: undefined,
            bookListSyncFailedAt: undefined
        },
        publishHistory: appendHistory(live, {
            id: `disconnect-${at}`,
            action: 'disconnect',
            status: 'success',
            at,
            message: 'Vault disconnected. Your books on Radial Timeline Community stay as they are.'
        }),
        preview: {
            status: 'not_generated'
        },
        lastError: undefined
    }));
    await plugin.saveSettings();
    // If the server call was skipped or failed, synthesize a local success so
    // callers still see a clean disconnect — local state is already cleared.
    return result ?? {
        ok: true,
        connection_id: current.connection.connectionId,
        status: 'disconnected',
        mode: 'disconnect_only',
        disconnected_at: at
    };
}

// -- Session feed posts (author-composed, per-save opt-in) --------------------

/**
 * True when the author's standing sharing state allows posting a session
 * summary to the community feed: connected, sharing on, public audience, and
 * a level that shares writing activity (Level 3, and Level 4 when it includes
 * it: modeIncludesActivity). UI gates the toggle on this;
 * the edge function re-verifies every gate server-side.
 */
export function canPostSessionsToFeed(plugin: RadialTimelinePlugin): boolean {
    const current = normalizeCommunityShareSettings(plugin.settings.communityShare);
    return !current.sharingPaused
        && current.connection.status === 'connected'
        && Boolean(current.connection.connectionId)
        && Boolean(current.connection.secretId)
        && current.audience === 'public'
        && modeIncludesActivity(deriveCommunityShareMode(current));
}

/**
 * Post one author-composed session summary to the public community feed.
 * Best-effort from the caller's perspective: saving the session must never
 * depend on this call — surface failures as a Notice and move on.
 */
export async function postSessionToCommunityFeed(
    plugin: RadialTimelinePlugin,
    post: SessionFeedPost
): Promise<void> {
    const current = normalizeCommunityShareSettings(plugin.settings.communityShare);
    if (!canPostSessionsToFeed(plugin)) {
        throw new CommunityShareError('sharing_level_required', t('ui.communityShareClient.feedLevelRequired'));
    }
    requireBoundProject(current.connection);
    const secret = await getConnectedSecret(plugin, current);
    assertStillSendable(plugin, current.connection);
    if (!canPostSessionsToFeed(plugin)) {
        throw new CommunityShareError('sharing_level_required', t('ui.communityShareClient.feedLevelChanged'));
    }
    await postCommunityFunction(
        plugin,
        'community-session-post',
        {
            connection_id: current.connection.connectionId,
            current_secret: secret,
            body: post.body,
            session: post.stats,
            // The book the session was written in; the server matches it only inside this author's books.
            ...(post.bookKey ? { plugin_book_key: communityBookKeys(plugin).send(post.bookKey) } : {})
        },
        isOkResponse,
        { code: 'post_failed', message: t('ui.communityShareClient.postFailed') },
        t('ui.communityShareClient.postUnexpected')
    );
}
