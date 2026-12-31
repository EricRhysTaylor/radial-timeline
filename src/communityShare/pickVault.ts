/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/**
 * Pick your vault (design: Command Center/Agent Runs/2026-12-01 Pick your
 * vault - design.md). A code from My Books is the author's login. Before it is
 * used, Radial Timeline looks at the vaults that login can join (read-only on
 * Community) and:
 *   - joins the vault these settings already name, when Community lists it;
 *   - otherwise asks "Which vault is this?" and joins the one picked;
 *   - or, for "A new vault" or an account with none, connects as before.
 * Joining gives this computer its own key; the vault's other computers keep
 * theirs.
 *
 * The scene IDs of this vault's notes go with the look, so Community can put
 * the vault that holds them first. They are random codes; no note text leaves.
 */

import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { isOpaqueSceneId } from '../utils/sceneIds';
import {
    CommunityShareError,
    connectedVaultConnectionId,
    postCommunityFunction,
    type ActivationConfirmSuccess,
    confirmCommunityShareActivation
} from './communityShareClient';
import { COMMUNITY_UUID_RE, normalizeCommunityShareSettings } from './communityShareSettings';
import { timelineSceneNotes } from './timelineSharePayload';

/** The most scene IDs Community takes in one request. */
export const MAX_VAULT_SCENE_IDS = 10_000;

export interface VaultChoice {
    connection_id: string;
    /** Up to five of the vault's book titles. */
    books: { title: string }[];
    book_count: number;
    computers: number;
    last_synced_at: string | null;
    /** How many of this vault's scene IDs that vault's timelines hold. */
    matched_scenes: number;
}

export interface VaultLook {
    vaults: VaultChoice[];
    suggested_connection_id: string | null;
    /** Set for a code from "Add a computer to this vault": the one vault it joins. */
    code_vault_connection_id: string | null;
}

function isVaultChoice(value: unknown): value is VaultChoice {
    const v = value as Partial<VaultChoice> | null;
    return Boolean(v)
        && typeof v!.connection_id === 'string' && COMMUNITY_UUID_RE.test(v!.connection_id)
        && Array.isArray(v!.books) && v!.books.every(b => typeof (b as { title?: unknown })?.title === 'string')
        && typeof v!.book_count === 'number'
        && typeof v!.computers === 'number'
        && (v!.last_synced_at === null || typeof v!.last_synced_at === 'string')
        && typeof v!.matched_scenes === 'number';
}

export function isVaultLook(value: unknown): value is VaultLook {
    const v = value as Partial<VaultLook> | null;
    const id = (x: unknown) => x === null || (typeof x === 'string' && COMMUNITY_UUID_RE.test(x));
    return Boolean(v) && Array.isArray(v!.vaults) && v!.vaults.every(isVaultChoice)
        && id(v!.suggested_connection_id) && id(v!.code_vault_connection_id);
}

/** The most books Community's book check takes in one request. */
export const MAX_BOOKS_PER_CHECK = 200;

/**
 * Books split into requests of at most `maxIds` scene IDs and `maxBooks` books, so every book is checked. A single
 * book with more scene IDs than one request takes sends its first `maxIds`.
 */
export function sceneIdBatches<T extends { scene_ids: string[] }>(books: T[], maxIds = MAX_VAULT_SCENE_IDS, maxBooks = MAX_BOOKS_PER_CHECK): T[][] {
    const batches: T[][] = [];
    let batch: T[] = [];
    let ids = 0;
    for (const whole of books) {
        const book = whole.scene_ids.length > maxIds ? { ...whole, scene_ids: whole.scene_ids.slice(0, maxIds) } : whole;
        if (batch.length && (ids + book.scene_ids.length > maxIds || batch.length >= maxBooks)) {
            batches.push(batch);
            batch = [];
            ids = 0;
        }
        batch.push(book);
        ids += book.scene_ids.length;
    }
    if (batch.length) batches.push(batch);
    return batches;
}

/**
 * The book check's requests. Community needs every book's key in each request (a card whose key the vault sends is
 * never offered), so each request lists its own batch (sceneIdBatches) with its scene IDs, then the other books' keys
 * without IDs, as many as Community's 200 books allow. Past 200 books a request can't name them all.
 */
export function bookCheckRequests<T extends { key: string; scene_ids: string[] }>(books: T[], maxBooks = MAX_BOOKS_PER_CHECK): Array<Array<{ key: string; scene_ids: string[] }>> {
    return sceneIdBatches(books, MAX_VAULT_SCENE_IDS, maxBooks).map(batch => {
        const own = new Set(batch.map(book => book.key));
        const others = books.filter(book => !own.has(book.key)).slice(0, maxBooks - batch.length);
        return [...batch.map(book => ({ key: book.key, scene_ids: book.scene_ids })), ...others.map(book => ({ key: book.key, scene_ids: [] }))];
    });
}

/** Community gives a card to the book that matches it best; across several requests the plugin does the same. */
export function bestMatchPerCard<T extends { project_id: string; matched: number }>(matches: T[]): T[] {
    const taken = new Set<string>();
    return [...matches].sort((a, b) => b.matched - a.matched)
        .filter(match => (taken.has(match.project_id) ? false : (taken.add(match.project_id), true)));
}

/** Each book's scene IDs, as the timeline reads them, at most `limit` in all (MAX_VAULT_SCENE_IDS unless given). */
export async function vaultBookSceneIds(plugin: RadialTimelinePlugin, limit = MAX_VAULT_SCENE_IDS): Promise<{ key: string; scene_ids: string[] }[]> {
    const books: { key: string; scene_ids: string[] }[] = [];
    let total = 0;
    for (const book of plugin.settings.books ?? []) { // SAFE: a vault with no books sends none
        if (!book.id || !book.sourceFolder) continue;
        const { items } = await plugin.getSceneDataService().getSceneDataWithBookMeta({ sourcePath: book.sourceFolder });
        const ids = [...new Set(timelineSceneNotes(items)
            .map(note => note.sceneId)
            .filter((id): id is string => typeof id === 'string' && isOpaqueSceneId(id)))].sort();
        const room = Math.max(0, limit - total);
        const kept = ids.slice(0, room);
        total += kept.length;
        books.push({ key: book.id, scene_ids: kept });
    }
    return books;
}

/** The vaults this code's account can join. Nothing is used up. */
export async function lookAtVaults(plugin: RadialTimelinePlugin, activationToken: string): Promise<VaultLook> {
    const token = activationToken.trim();
    if (token.length < 16) {
        throw new CommunityShareError('invalid_activation_token', t('ui.communityShareClient.pasteFullCode'));
    }
    const sceneIds = (await vaultBookSceneIds(plugin)).flatMap(book => book.scene_ids);
    // No installation hash: a Community from before Pick your vault refuses a
    // request without one, before it could take the look for a connection.
    return postCommunityFunction(
        plugin,
        'community-activation-confirm',
        { activation_token: token, supports_pick_vault: true, action: 'look', scene_ids: sceneIds },
        isVaultLook,
        { code: 'vault_look_failed', message: t('ui.communityShareSection.vaultLookFailed') },
        t('ui.communityShareSection.vaultLookFailed')
    );
}

export type VaultDecision =
    | { kind: 'join'; connectionId: string }
    | { kind: 'new' }
    | { kind: 'ask' };

/**
 * What a look leads to, before asking anyone: the vault these settings name,
 * when Community lists it; an add-computer code's own vault; a new connection
 * for an account with no vault yet; else the question.
 */
export function decideVault(look: VaultLook, vaultConnectionId: string | null): VaultDecision {
    const listed = (id: string | null) => id !== null && look.vaults.some(v => v.connection_id === id);
    if (listed(vaultConnectionId)) return { kind: 'join', connectionId: vaultConnectionId! }; // SAFE: listed() returned true only for a non-null id
    // An add-computer code joins its own vault; if that vault stopped,
    // Community refuses the join with the next step.
    if (look.code_vault_connection_id !== null) return { kind: 'join', connectionId: look.code_vault_connection_id };
    if (look.vaults.length === 0) return { kind: 'new' };
    return { kind: 'ask' };
}

/** The vault's name in the list: its books, never a computer or folder name. */
export function vaultChoiceLabel(choice: VaultChoice): string {
    const [first] = choice.books;
    if (!first) return t('ui.communityShareSection.vaultNoBooks');
    const others = choice.book_count - 1;
    if (others === 1) return t('ui.communityShareSection.vaultWithBookAndOne', { title: first.title });
    return others > 1
        ? t('ui.communityShareSection.vaultWithBooks', { title: first.title, count: String(others) })
        : t('ui.communityShareSection.vaultWithBook', { title: first.title });
}

/** The vaults in the order shown: the suggested one first, then newest sync. */
export function orderedVaults(look: VaultLook): VaultChoice[] {
    const suggested = look.vaults.filter(v => v.connection_id === look.suggested_connection_id);
    return [...suggested, ...look.vaults.filter(v => v.connection_id !== look.suggested_connection_id)];
}

/** The old server's refusal of a look: its own words, which start with the missing field's name. */
const OLD_SERVER_REFUSAL = 'plugin_installation_id_hash is required';

function isOldServerRefusal(error: unknown): boolean {
    return error instanceof CommunityShareError && error.code === 'invalid_request' && error.message.startsWith(OLD_SERVER_REFUSAL);
}

/** The author's answer to "Which vault is this?": a listed vault, or "A new vault". */
export type VaultPick = { kind: 'join'; connectionId: string } | { kind: 'new' };

/**
 * Connect this computer with a code: look, decide, ask when needed, then use
 * the code. `ask` shows the question and answers the author's pick, or null
 * when the author closed it (nothing used).
 */
export async function connectWithCode(
    plugin: RadialTimelinePlugin,
    activationToken: string,
    ask: (look: VaultLook) => Promise<VaultPick | null>
): Promise<ActivationConfirmSuccess | null> {
    let look: VaultLook;
    try {
        look = await lookAtVaults(plugin, activationToken);
    } catch (error) {
        // A Community from before Pick your vault has no look: it refuses the
        // request for its missing installation hash before touching the code.
        // The code then connects as it always has. Any other refusal is shown.
        // Remove once the platform change is live everywhere this plugin
        // version runs.
        if (isOldServerRefusal(error)) {
            return confirmCommunityShareActivation(plugin, activationToken);
        }
        throw error;
    }
    const named = connectedVaultConnectionId(normalizeCommunityShareSettings(plugin.settings.communityShare));
    const decision = decideVault(look, named);
    let join: string | undefined;
    // With no vault listed there is nothing to ask, and nothing says this is the vault its settings name: it may be
    // a copy of that vault's folder.
    let newVault = decision.kind === 'new';
    if (decision.kind === 'join') {
        join = decision.connectionId;
    } else if (decision.kind === 'ask') {
        const picked = await ask(look);
        if (picked === null) return null;
        if (picked.kind === 'join') join = picked.connectionId;
        else newVault = true;
    }
    return confirmCommunityShareActivation(plugin, activationToken, join ? { joinConnectionId: join } : newVault ? { newVault } : {});
}
