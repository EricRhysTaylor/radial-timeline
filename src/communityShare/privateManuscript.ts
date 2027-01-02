import type RadialTimelinePlugin from '../main';
import type { BookProfile } from '../types/settings';
import { t } from '../i18n';
import { communityBookKeys } from './bookKeys';
import { pluginBookTitle } from './bookTitle';
import { COMMUNITY_UUID_RE, normalizeCommunityShareSettings, timelineShareFor } from './communityShareSettings';
import { assertSceneReleaseAllowed, assertStillSendable, CommunityShareError, postCommunityFunction, requireActiveConnection, timelineScanHold } from './communityShareClient';
import { hasAmbiguousSceneIdHolders, timelineChapterTitles, timelineSceneNotes } from './timelineSharePayload';
import { readSceneReleaseDraft } from './sceneReleaseVault';
import { confirmWithErtModal } from '../modals/ErtConfirmModal';

const purposes = { studio: 'Writing Studio', editions: 'Editions', report: 'Book Report' };
type Purpose = keyof typeof purposes;
type Request = { ok: true; project: string; request: string; uses: Purpose[]; ids: string[] };
type Row = { scene_id: string; body: string; chapter: string };

export function isManuscriptRequest(value: unknown): value is Request {
    const r = value as Partial<Request> | null;
    return r?.ok === true && typeof r.project === 'string' && COMMUNITY_UUID_RE.test(r.project)
        && typeof r.request === 'string' && COMMUNITY_UUID_RE.test(r.request)
        && Array.isArray(r.ids) && r.ids.length > 0 && r.ids.length <= 2000
        && r.ids.every(id => typeof id === 'string' && /^scn_[0-9a-f]{8,10}$/.test(id)) && new Set(r.ids).size === r.ids.length
        && Array.isArray(r.uses) && r.uses.length > 0 && r.uses.length <= 3 && new Set(r.uses).size === r.uses.length
        && r.uses.every(use => typeof use === 'string' && Object.prototype.hasOwnProperty.call(purposes, use));
}

// Manual only. Preflight has no prose. No retries, settings writes, reader
// releases or automatic uploads when the timeline or the sharing level changes.
export async function sendPrivateManuscript(plugin: RadialTimelinePlugin, selected: BookProfile, project: string): Promise<number | null> {
    const book = { ...selected };
    const title = pluginBookTitle(plugin, book);
    const settings = normalizeCommunityShareSettings(plugin.settings.communityShare);
    assertSceneReleaseAllowed(settings);
    const key = communityBookKeys(plugin).send(book.id);
    const failed = t('ui.communityShareSection.manuscriptMismatch');
    function guard(checkFolder = true) {
        const live = assertStillSendable(plugin, settings.connection);
        assertSceneReleaseAllowed(live);
        const now = plugin.settings.books?.find(b => b.id === book.id);
        if (!now || !book.sourceFolder || now.sourceFolder !== book.sourceFolder || pluginBookTitle(plugin, now) !== title
            || communityBookKeys(plugin).send(book.id) !== key || (checkFolder && timelineScanHold(plugin, now))) {
            throw new CommunityShareError('book_changed', failed);
        }
    }
    async function call<T>(fields: Record<string, unknown>, valid: (v: unknown) => v is T) {
        guard();
        const { connectionId, currentSecret } = await requireActiveConnection(plugin);
        guard();
        return postCommunityFunction(plugin, 'timeline-share-sync', {
            connection_id: connectionId, current_secret: currentSecret, plugin_book_key: key, ...fields
        }, valid, { code: 'manuscript_changed', message: failed }, failed);
    }
    const request = await call({ action: 'manuscript_check' }, isManuscriptRequest);
    if (request.project !== project) throw new CommunityShareError('book_changed', failed);
    guard();
    const { items } = await plugin.getSceneDataService().getSceneDataWithBookMeta({ sourcePath: book.sourceFolder });
    const paths = timelineShareFor(settings, book.id)?.sceneIdPaths;
    const notes = timelineSceneNotes(items, paths);
    if (hasAmbiguousSceneIdHolders(items, paths) || notes.length !== request.ids.length
        || notes.some((n, i) => n.sceneId !== request.ids[i])) throw new CommunityShareError('scene_mismatch', failed);
    const chapters = timelineChapterTitles(items, book);
    const scenes: Row[] = [];
    let words = 0;
    // Recheck the full folder at each network/confirmation boundary,
    // not once for every scene in a large vault.
    for (const note of notes) {
        guard(false);
        const draft = await readSceneReleaseDraft(plugin.app, note.path);
        const body = draft.blocks.map(block => block.kind === 'break' ? '* * *' :
            block.runs.map(run => typeof run === 'string' ? run : '*' + run.em + '*').join('')).join('\n\n');
        words += draft.words;
        scenes.push({ scene_id: note.sceneId!, body, chapter: chapters.get(note.path) ?? '' });
    }
    if (!words || new TextEncoder().encode(JSON.stringify(scenes)).length > 2 * 1024 * 1024 - 2048) {
        throw new CommunityShareError('manuscript_size', t('ui.communityShareSection.manuscriptSize'));
    }
    guard();
    const confirmed = await confirmWithErtModal(plugin.app, {
        title: t('ui.communityShareSection.manuscriptTitle'),
        message: t('ui.communityShareSection.manuscriptConfirm', {
            title, count: scenes.length, words, tools: request.uses.map(use => purposes[use]).join(', ')
        }),
        confirmText: t('ui.communityShareSection.manuscriptSend'),
    });
    if (!confirmed) return null;
    const receipt = await call({ action: 'manuscript_send', request: request.request, scenes }, (v): v is { count: number } => {
        const result = v as { ok?: boolean; project?: string; count?: number } | null;
        return result?.ok === true && result.project === project && result.count === scenes.length;
    });
    return receipt.count;
}
