import { isPathInFolderScope } from '../utils/pathScope';
import { Notice } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { postSceneRelease } from '../communityShare/communityShareClient';
import { communityBookKeys } from '../communityShare/bookKeys';
import { canShareSceneText, hasActiveCommunityConnection, normalizeCommunityShareSettings } from '../communityShare/communityShareSettings';
import { getActiveBook } from '../utils/books';
import { isOpaqueSceneId, readSceneId } from '../utils/sceneIds';
import type { StudioScene } from './studioModel';
import { action, dialogIntro, ReviewDialog } from './reviewDialogs';
import { editorialist, label } from './reviewStore';
import { keepBatch, selectedBatch, validList, type List, type Reply, type ReaderBridge } from './roundReplies';

export function roundReplyDialog(plugin: RadialTimelinePlugin, bookId: string, scene: StudioScene, inView: () => boolean) {
    const { app } = plugin;
    const profile = getActiveBook(plugin.settings);
    const sceneId = scene.sceneId;
    const settings = () => normalizeCommunityShareSettings(plugin.settings.communityShare);
    const connection = settings().connection;
    const key = communityBookKeys(plugin).send(bookId);
    const bridge: Partial<ReaderBridge> | undefined = editorialist(app) as Partial<ReaderBridge> | undefined;
    if (!bridge?.savedReaderFeedback || !bridge.importReaderFeedback) {
        new Notice(label('roundInstall'));
        return;
    }
    if (!profile || profile.id !== bookId || !sceneId || !isOpaqueSceneId(sceneId)) {
        new Notice(label('roundStale'));
        return;
    }
    const folder = profile.sourceFolder;
    const dialog = new ReviewDialog(app, 'roundReplies');
    const el = dialog.contentEl;
    const current = () => {
        const active = getActiveBook(plugin.settings);
        const state = settings();
        const file = app.vault.getFileByPath(scene.path);
        return el.isConnected && inView() && active?.id === bookId && active.sourceFolder === folder &&
            isPathInFolderScope(scene.path, folder) &&
            hasActiveCommunityConnection(state) && canShareSceneText(state) && !state.sharingPaused &&
            state.connection.secretId === connection.secretId && state.connection.profileId === connection.profileId && state.connection.connectionId === connection.connectionId &&
            communityBookKeys(plugin).send(bookId) === key && bridge === editorialist(app) &&
            !!file && readSceneId(app.metadataCache.getFileCache(file)?.frontmatter) === sceneId;
    };
    const fail = () => {
        if (!el.isConnected) return;
        el.empty();
        el.createEl('p', { text: label('roundStale'), attr: { role: 'alert' } });
        action(el, 'cancel', () => dialog.close());
    };
    const loading = () => {
        el.empty();
        el.createEl('p', { text: label('roundLoading'), attr: { role: 'status' } });
    };
    const version = (reply: Reply) => label('roundVersion', {
        title: reply.title, v: reply.version, date: new Date(reply.sentAt).toISOString().slice(0, 16).replace('T', ' '),
    });
    const context = (reply: Reply) => [version(reply), reply.question, reply.quote && '“' + reply.quote + '”',
        reply.pasted && label('roundPasted')].filter(Boolean).join(' · ');
    const preview = async (index: List, ids: string[]) => {
        loading();
        const fresh = async () => {
            if (!current()) return null;
            const result = await postSceneRelease(plugin, profile, {
                action: 'round_batch', scene_id: sceneId, reply_ids: ids,
            }, (data): data is List<Reply> => !!selectedBatch(index, ids, data));
            return current() ? selectedBatch(index, ids, result) : null;
        };
        const replies = await fresh();
        if (!replies) return fail();
        el.empty();
        dialogIntro(el, label('selectedCount', { count: replies.length }), replies[0].question ?? '');
        for (const reply of replies) {
            el.createEl('strong', { text: '@' + reply.handle + (reply.pasted ? ' · ' + label('roundPasted') : '') });
            el.createEl('small', { text: ' · ' + version(reply) });
            if (reply.quote) el.createEl('blockquote', { text: reply.quote });
            el.createEl('p', { text: reply.note });
        }
        el.createEl('p', { cls: 'ert-review-warning', text: label('roundPrivacy') });
        dialog.controls('roundKeep', async () => {
            const result = await keepBatch({ preview: replies, folder, path: scene.path, scene: sceneId,
                current, fresh, context, bridge: bridge as ReaderBridge }).catch(() => null);
            if (!result) throw Error(label('roundStale'));
            new Notice(label('roundSaved', { saved: result.saved, skipped: result.skipped, file: result.files.join(', ') }));
        });
    };
    dialog.open();
    loading();
    void postSceneReleaseIndex().catch(fail);
    async function postSceneReleaseIndex() {
        if (!current() || !profile || !sceneId) return fail();
        const index = await postSceneRelease(plugin, profile, {
            action: 'round_replies', scene_id: sceneId, reply_id: null,
        }, (result): result is List => validList(result, sceneId, null));
        if (!current()) return fail();
        el.empty();
        dialogIntro(el, scene.title, label(index.replies.length ? 'roundChoose' : 'roundEmpty'));
        const groups = new Map<string, List['replies']>();
        for (const row of index.replies) {
            const group = groups.get(row.item) ?? [];
            group.push(row);
            groups.set(row.item, group);
        }
        for (const rows of groups.values()) {
            const group = el.createEl('fieldset');
            const first = rows[0];
            group.createEl('legend', { text: 'v' + first.version + ' · ' + (first.question || first.title) });
            const chosen = new Set<string>();
            const boxes = rows.map(row => {
                const line = group.createEl('label');
                const box = line.createEl('input', { type: 'checkbox' });
                line.createSpan({ text: ' @' + row.handle + ' · ' + new Date(row.sentAt).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' });
                group.createEl('br');
                box.onchange = () => {
                    if (box.checked) chosen.add(row.id);
                    else chosen.delete(row.id);
                    update();
                };
                return box;
            });
            const footer = group.createDiv({ cls: 'ert-review-actions' });
            const count = footer.createSpan({ attr: { 'aria-live': 'polite' } });
            const button = action(footer, 'roundPreview', () => void preview(index, [...chosen]).catch(fail));
            function update() {
                for (const box of boxes) box.disabled = !box.checked && chosen.size >= 50;
                button.disabled = !chosen.size;
                count.setText(label('selectedCount', { count: chosen.size }));
            }
            update();
        }
        action(el, 'cancel', () => dialog.close());
    }
}
