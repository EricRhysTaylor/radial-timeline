import { App, Notice } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { fetchSceneReleaseStatus, postSceneRelease } from '../communityShare/communityShareClient';
import { readSceneReleaseDraft } from '../communityShare/sceneReleaseVault';
import { action, ReviewDialog } from './reviewDialogs';
import { editorialist, label, report } from './reviewStore';
import { notePicker, promptLabel } from './notePicker';
import { isReaderList, questionOwner, readerAnchor, replyKey, type ReaderList } from './readerNotes';
import { isClosed, type ReviewMark, type StudioFeedback } from './reviewModel';
import type { StudioBook } from './studioModel';
import type { Turn } from './threadModel';

export function readerService(plugin: RadialTimelinePlugin, id: string) {
    const book = { id };
    return {
        status: () => fetchSceneReleaseStatus(plugin, book),
        list: () => postSceneRelease(plugin, book, { action: 'studio_list' }, isReaderList),
        write: (body: Record<string, unknown>) => postSceneRelease(plugin, book, body,
            (value): value is { ok: true } => (value as { ok?: boolean })?.ok === true),
    };
}

type Service = ReturnType<typeof readerService>;
type Guard = {
    current(): boolean;
    unchanged(): Promise<boolean>;
    record(edit: (marks: ReviewMark[]) => void): Promise<void>;
};

async function check(guard: Guard) {
    if (!await guard.unchanged() || !guard.current()) throw new Error(label('conflict'));
}

export async function readerDialog(app: App, book: StudioBook, marks: ReviewMark[], folder: string, service: Service, guard: Guard) {
    const [status, data] = await Promise.all([service.status(), service.list()]);
    if (!guard.current() || status.project_id !== data.project_id) throw new Error(label('sameBook'));
    const sceneFor = (mark: ReviewMark) => book.scenes.find(scene => scene.sceneId === mark.sceneId);
    function releaseFor(mark: ReviewMark) {
        const releases = status.releases.filter(r => r.scene_id === mark.sceneId && !r.hidden);
        const release = releases.length === 1 ? releases[0] : undefined;
        const audience = data.audiences.find(a => a.release_id === release?.id);
        return release && audience && audience.count === release.readers ? { release, audience } : null;
    }
    const eligible = marks.filter(mark => !isClosed(mark) && mark.quote && mark.kind !== 'reference' && releaseFor(mark) &&
        !data.questions.some(q => questionOwner(data.project_id, q, marks)?.mark === mark));
    const modal = new ReviewDialog(app, 'readers');
    const el = modal.contentEl;
    const count = data.questions.reduce((n, q) => n + q.replies.length, 0);
    const inbox = action(el.createDiv({ cls: 'ert-review-actions' }), 'readerInbox', () => {
        void answers(app, book, marks, folder, service, guard, data).then(() => modal.close()).catch(report);
    });
    inbox.setText(label('readerInbox', { count }));
    inbox.disabled = !data.questions.length;
    el.createEl('p', { text: label(eligible.length ? 'readerPick' : 'readerNone') });
    const picker = notePicker(el, book, eligible, true, n => { preview.disabled = !n || n > 10; }, false, true);

    async function prepare(mark: ReviewMark) {
        const pair = releaseFor(mark);
        const scene = sceneFor(mark);
        if (!scene || !pair) throw new Error(label('readerChanged'));
        const { release, audience } = pair;
        const draft = await readSceneReleaseDraft(app, scene.path);
        const anchor = draft.hash === release.text_hash && readerAnchor(draft.blocks, mark.quote);
        if (!anchor) throw new Error(label('readerChanged'));
        return { title: scene.title, count: audience.count, mark, wire: {
            release_id: release.id, scene_id: mark.sceneId, version: release.version,
            revision: audience.revision, ...anchor,
        } };
    }

    const preview = modal.controls('readerPreview', async () => {
        const selected = picker.chosen();
        if (!selected.length || selected.length > 10) throw new Error(label('readerLimit'));
        await check(guard);
        const ready = await Promise.all(selected.map(prepare));
        if (!guard.current() || !el.isConnected) return;
        const confirm = new ReviewDialog(app, 'readerPreview');
        confirm.contentEl.createEl('p', { text: label('readerInfo') });
        const list = confirm.contentEl.createDiv({ cls: 'ert-review-thread' });
        const fields = ready.map(({ mark, title, count, wire }) => {
            const row = list.createDiv();
            row.createEl('strong', { text: label('readerAudience', { title, count, version: wire.version }) });
            row.createEl('blockquote', { text: mark.quote });
            const field = row.createEl('label', { cls: 'ert-review-field' });
            field.createSpan({ text: label('readerWording') });
            const input = field.createEl('textarea');
            input.value = promptLabel(mark);
            return input;
        });
        confirm.controls('readerPost', async () => {
            const items = ready.map(({ wire }, i) => ({ ...wire, id: crypto.randomUUID(), prompt: fields[i].value.trim() }));
            if (items.some(item => !item.prompt || [...item.prompt].length > 500)) throw new Error(label('readerLimit'));
            const unlock = () => { for (const field of fields) field.disabled = false; };
            for (const field of fields) field.disabled = true;
            try {
                await Promise.all(selected.map(prepare));
                if (!confirm.contentEl.isConnected) return;
                await check(guard);
                // Keep the local correlation before posting. Even if the response
                // is lost, only the server list establishes that a question is live.
                await guard.record(all => {
                    items.forEach((item, i) => {
                        const owner = all.find(m => m.id === selected[i].id);
                        if (!owner) throw new Error(label('conflict'));
                        owner.readerShares ??= [];
                        owner.readerShares.push({ id: item.id, project: data.project_id, release: item.release_id,
                            version: item.version, prompt: item.prompt, quote: selected[i].quote });
                    });
                });
                await check(guard);
                if (!confirm.contentEl.isConnected) return;
                await service.write({ action: 'studio_share', project_id: data.project_id, items });
                new Notice(label('readerShared'));
            } finally { unlock(); }
        });
        confirm.open();
    });
    picker.update();
    modal.open();
}

async function answers(app: App, book: StudioBook, marks: ReviewMark[], folder: string, service: Service, guard: Guard, data: ReaderList) {
    const modal = new ReviewDialog(app, 'readers');
    const el = modal.contentEl;
    el.createEl('p', { text: label('readerHelp') });
    const list = el.createDiv({ cls: 'ert-review-thread' });
    const choices: { box: HTMLInputElement; mark: ReviewMark; item: StudioFeedback['items'][number]; turn: Extract<Turn, { kind: 'reader' }> }[] = [];
    for (const q of data.questions) {
        const row = list.createDiv();
        const owner = questionOwner(data.project_id, q, marks);
        const scenes = book.scenes.filter(s => s.sceneId === q.scene_id);
        const scene = scenes.length === 1 ? scenes[0] : undefined;
        row.createEl('small', { text: scene?.title ?? label('missing') });
        if (owner) row.createEl('blockquote', { text: owner.share.quote });
        row.createEl('strong', { text: q.prompt });
        if (!owner || !scene) row.createEl('p', { text: label('readerNoLink') });
        else if (!q.replies.length) row.createEl('p', { text: label('readerWait') });
        else for (const reply of q.replies) {
            const { mark, share } = owner;
            const id = await replyKey(q.id, reply);
            const saved = mark.thread?.some(t => t.id === id);
            const by = label('readerName', { number: reply.reader }) + (reply.pasted ? ' · ' + label('readerPasted') : '');
            const line = row.createEl('label', { cls: 'ert-review-field' });
            const name = line.createDiv();
            const box = name.createEl('input', { type: 'checkbox' });
            box.disabled = !!saved;
            name.createSpan({ text: by + (saved ? ' · ' + label('readerKept') : '') });
            line.createSpan({ text: reply.text });
            choices.push({ box, mark, item: {
                id, kind: 'comment', quote: share.quote, note: share.prompt, tags: [], replacement: '',
                path: scene.path, sceneId: q.scene_id, answer: by + ' · ' + reply.text,
            }, turn: {
                id, kind: 'reader', by, quote: share.quote, prompt: share.prompt, questionId: q.id, feedbackId: reply.id,
                pasted: reply.pasted, text: reply.text, at: Date.now(), file: '',
            } });
        }
        action(row.createDiv({ cls: 'ert-review-actions' }), 'readerRemove', () => {
            const confirm = new ReviewDialog(app, 'readerConfirm');
            confirm.contentEl.createEl('blockquote', { text: q.prompt });
            confirm.contentEl.createEl('p', { text: label('readerHelp') });
            confirm.controls('readerRemove', async () => {
                if (!guard.current()) throw new Error(label('conflict'));
                await service.write({ action: 'studio_remove', project_id: data.project_id, id: q.id });
                modal.close();
            });
            confirm.open();
        });
    }
    const selected = () => choices.filter(c => c.box.checked && !c.box.disabled);
    const submit = modal.controls('readerImport', async () => {
        const bridge = editorialist(app);
        if (!bridge?.importReaderFeedback) throw new Error(label('readerInstall'));
        const chosen = selected();
        const fresh = await service.list();
        if (!chosen.length || data.project_id !== fresh.project_id || chosen.some(({ mark, turn }) =>
            !fresh.questions.some(q => q.id === turn.questionId && questionOwner(data.project_id, q, marks)?.mark === mark &&
                q.replies.some(r => r.id === turn.feedbackId && r.text === turn.text && r.pasted === turn.pasted)))) {
            throw new Error(label('readerStale'));
        }
        await check(guard);
        const receipt = await bridge.importReaderFeedback({ folder, reviewer: 'Community readers', items: chosen.map(c => c.item) });
        await guard.record(all => {
            for (const { mark, turn } of chosen) {
                const owner = all.find(m => m.id === mark.id);
                if (!owner) throw new Error(label('conflict'));
                const thread = owner.thread ??= [];
                if (!thread.some(t => t.id === turn.id)) thread.push({ ...turn, file: receipt.key });
            }
        });
        new Notice(label('readerReceipt'));
    });
    submit.disabled = true;
    for (const { box } of choices) box.onchange = () => { submit.disabled = !selected().length; };
    if (!guard.current()) throw new Error(label('conflict'));
    modal.open();
}
