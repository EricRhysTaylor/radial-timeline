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
import { keepReply, selectedReply, validList, type List, type ReaderBridge } from './roundReplies';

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
    const read = async (selected: string | null) => {
        if (!current()) throw Error(label('roundStale'));
        const value = await postSceneRelease(plugin, profile, {
            action: 'round_replies', scene_id: sceneId, reply_id: selected,
        }, (result): result is List => validList(result, sceneId, selected));
        if (!current()) throw Error(label('roundStale'));
        return value;
    };
    const fail = () => {
        if (!el.isConnected) return;
        el.empty();
        el.createEl('p', { text: label('roundStale'), attr: { role: 'alert' } });
        action(el, 'cancel', () => dialog.close());
    };
    const preview = async (index: List, id: string) => {
        el.empty();
        const fresh = async () => selectedReply(index, id, await read(id));
        const reply = await fresh();
        if (!reply) return fail();
        const date = new Date(reply.sentAt).toISOString().slice(0, 10);
        const version = label('roundVersion', { title: reply.title, v: reply.version, date });
        const context = [version, reply.question, reply.quote && '“' + reply.quote + '”',
            reply.pasted && label('roundPasted')].filter(Boolean).join(' · ');
        dialogIntro(el, version, reply.question ?? '');
        if (reply.quote) el.createEl('blockquote', { text: reply.quote });
        el.createEl('strong', { text: '@' + reply.handle + (reply.pasted ? ' · ' + label('roundPasted') : '') });
        el.createEl('p', { text: reply.note });
        el.createEl('p', { cls: 'ert-review-warning', text: label('roundPrivacy') });
        dialog.controls('roundKeep', async () => {
            const result = await keepReply({ preview: reply, folder, path: scene.path, scene: sceneId,
                current, fresh, context, bridge: bridge as ReaderBridge }).catch(() => null);
            if (!result || result.type !== 'file') throw Error(label('roundStale'));
            new Notice(label('roundSaved', { file: result.key }));
        });
    };
    dialog.open();
    el.createEl('p', { text: label('roundLoading'), attr: { role: 'status' } });
    void read(null).then(index => {
        el.empty();
        dialogIntro(el, scene.title, label(index.replies.length ? 'roundChoose' : 'roundEmpty'));
        for (const row of index.replies) {
            if (row.question) el.createEl('strong', { text: row.question });
            const line = el.createDiv({ cls: 'ert-review-actions' });
            line.createSpan({ text: '@' + row.handle + ' · v' + row.version + ' · ' + new Date(row.sentAt).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' });
            action(line, 'roundPreview', () => void preview(index, row.id).catch(fail));
        }
        action(el, 'cancel', () => dialog.close());
    }).catch(fail);
}
