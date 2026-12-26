import { App, Notice } from 'obsidian';
import { setAccessibleLabel } from '../utils/domTooltip';
import type RadialTimelinePlugin from '../main';
import { fetchSceneReleaseStatus, postSceneRelease } from '../communityShare/communityShareClient';
import { readSceneReleaseDraft } from '../communityShare/sceneReleaseVault';
import { action, dialogFooter, dialogIntro, ReviewDialog, selectionCount } from './reviewDialogs';
import { editorialist, label, report } from './reviewStore';
import { notePicker } from './notePicker';
import { chosenReaders, followRequest, isReaderList, linkAnswers, questionOwner, readerAnchor, readReceipt, replyKey, type ReaderList } from './readerNotes';
import { isClosed, type ReviewMark, type StudioFeedback } from './reviewModel';
import type { StudioBook } from './studioModel';
import type { Turn } from './threadModel';

export function readerService(plugin: RadialTimelinePlugin, id: string) {
    const book = { id };
    return {
        updates: () => postSceneRelease(plugin, book, { action: 'studio_updates' },
            (value): value is { unread: number } => {
                const count = (value as { unread?: number })?.unread;
                return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0;
            }),
        status: () => fetchSceneReleaseStatus(plugin, book),
        list: () => postSceneRelease(plugin, book, { action: 'studio_pick' }, isReaderList),
        write: (body: Record<string, unknown>) => postSceneRelease(plugin, book, body,
            (value): value is { ok: true } => (value as { ok?: boolean })?.ok === true),
    };
}

type Service = ReturnType<typeof readerService>;
export type Guard = {
    current(): boolean;
    refresh(count?: number): void;
    unchanged(): Promise<boolean>;
    record(edit: (marks: ReviewMark[]) => void): Promise<void>;
};

async function check(guard: Guard) {
    if (!await guard.unchanged() || !guard.current()) throw new Error(label('conflict'));
}

export async function readerDialog(app: App, book: StudioBook, marks: ReviewMark[], folder: string, service: Service, guard: Guard, openInbox = false) {
    const [status, data] = await Promise.all([openInbox ? undefined : service.status(), service.list()]);
    if (!guard.current() || (status && status.project_id !== data.project_id)) throw new Error(label('sameBook'));
    const unread = data.questions.reduce((n, q) => n + q.replies.filter(r => r.unread).length, 0);
    guard.refresh(unread);
    if (openInbox) {
        if (data.questions.length) await answers(app, book, marks, folder, service, guard, data);
        return;
    }
    const sceneFor = (mark: ReviewMark) => book.scenes.find(scene => scene.sceneId === mark.sceneId);
    function releaseFor(mark: ReviewMark) {
        if (!status) return null;
        const releases = status.releases.filter(r => r.scene_id === mark.sceneId && !r.hidden);
        const release = releases.length === 1 ? releases[0] : undefined;
        const audience = data.audiences.find(a => a.release_id === release?.id);
        return release && audience && audience.people.length > 0 && audience.people.length === release.readers ? { release, audience } : null;
    }
    const eligible = marks.filter(mark => !isClosed(mark) && mark.quote && mark.kind !== 'reference' && releaseFor(mark) &&
        !data.questions.some(q => questionOwner(data.project_id, q, marks)?.mark === mark));
    const modal = new ReviewDialog(app, 'readers');
    const el = modal.contentEl;
    const count = data.questions.reduce((n, q) => n + q.replies.length, 0);
    const head = el.createDiv({ cls: 'ert-review-inline ert-review-route' });
    head.createEl('strong', { text: label('readerExisting') });
    const inbox = action(head, 'readerInbox', () => {
        void answers(app, book, marks, folder, service, guard, data).then(() => modal.close()).catch(report);
    });
    inbox.setText(unread ? label('readerNewInbox', { count: unread }) : label('readerInbox', { count }));
    if (!data.questions.length) head.remove();
    dialogIntro(el, '', label(eligible.length ? 'readerPick' : 'readerNone'));
    if (!eligible.length) {
        action(dialogFooter(el), 'threadClose', () => modal.close());
        modal.open();
        return;
    }
    const picker = notePicker(el, book, eligible, true, n => { preview.disabled = !n || n > 10; }, false, true);

    async function prepare(mark: ReviewMark) {
        const pair = releaseFor(mark);
        const scene = sceneFor(mark);
        if (!scene || !pair) throw new Error(label('readerChanged'));
        const { release, audience } = pair;
        const draft = await readSceneReleaseDraft(app, scene.path);
        const anchor = draft.hash === release.text_hash && readerAnchor(draft.blocks, mark.quote);
        if (!anchor) throw new Error(label('readerChanged'));
        return { title: scene.title, people: audience.people, mark, wire: {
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
        dialogIntro(confirm.contentEl, '', label('readerInfo'));
        const list = confirm.contentEl.createDiv({ cls: 'ert-review-scroll' });
        const fields = ready.map(({ mark, title, people, wire }) => {
            const row = list.createEl('section', { cls: 'ert-review-delivery' });
            const header = row.createEl('header', { cls: 'ert-review-context' });
            header.createEl('strong', { text: label('readerAudience', { title, count: people.length, version: wire.version }) });
            header.createEl('blockquote', { text: mark.quote });
            const field = row.createEl('label', { cls: 'ert-review-field' });
            field.createSpan({ text: label('readerWording') });
            const input = field.createEl('textarea');
            const id = crypto.randomUUID();
            const recipients = row.createDiv({ cls: 'ert-review-recipients' });
            recipients.createEl('strong', { text: label('readerChoose') });
            const choices = people.map(person => {
                const choice = recipients.createEl('label');
                const box = choice.createEl('input', { type: 'checkbox' });
                choice.createSpan({ text: '@' + person.handle });
                return { box, person };
            });
            const selectedPeople = () => choices.filter(c => c.box.checked).map(c => c.person);
            return { input, choices, selectedPeople, id };
        });
        const summary = confirm.contentEl.createDiv({ cls: 'ert-review-readiness', attr: { 'aria-live': 'polite' } });
        const post = confirm.controls('readerPost', async () => {
            const items = ready.map(({ wire, people }, i) => {
                const keys = chosenReaders(people, fields[i].selectedPeople().map(p => p.id));
                if (!keys) throw new Error(label('readerChoose'));
                return { ...wire, id: fields[i].id, prompt: fields[i].input.value.trim(), recipient_ids: keys };
            });
            if (items.some(item => !item.prompt || [...item.prompt].length > 500)) throw new Error(label('readerLimit'));
            const inputs = fields.flatMap(f => [f.input, ...f.choices.map(c => c.box)]);
            const unlock = () => { for (const field of inputs) field.disabled = false; };
            for (const field of inputs) field.disabled = true;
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
                        const existing = owner.readerShares.find(share => share.id === item.id);
                        if (existing) {
                            if (existing.prompt !== item.prompt) throw new Error(label('readerStale'));
                            return;
                        }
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
        const refresh = () => {
            const missing = fields.filter(f => !f.selectedPeople().length).length;
            post.disabled = missing > 0 || fields.some(f => !f.input.value.trim() || [...f.input.value.trim()].length > 500);
            summary.setText(missing ? label('readerMissing', { count: missing }) :
                label('readerReady', { count: new Set(fields.flatMap(f => f.selectedPeople().map(p => p.id))).size }));
        };
        for (const field of fields) {
            field.input.oninput = refresh;
            for (const { box } of field.choices) box.onchange = refresh;
        }
        refresh();
        confirm.open();
    });
    picker.update();
    modal.open();
}

export async function followDialog(app: App, marks: ReviewMark[], mark: ReviewMark, id: string, service: Service, guard: Guard) {
    const turn = mark.thread?.find(t => t.id === id);
    if (isClosed(mark) || mark.kind === 'reference' || turn?.kind !== 'reader' || turn.followUp) throw new Error(label('readerStale'));
    await check(guard);
    const data = await service.list();
    const q = data.questions.find(entry => entry.id === turn.questionId);
    const reply = q?.replies.find(entry => entry.id === turn.feedbackId);
    if (!q || !reply || !q.recipients.includes(reply.handle) || questionOwner(data.project_id, q, marks)?.mark !== mark ||
        await replyKey(q.id, reply) !== turn.id || !guard.current()) {
        throw new Error(label('readerUnavailable'));
    }
    const record = (prompt: string, pending: boolean) => guard.record(all => {
        const saved = all.find(m => m.id === mark.id)?.thread?.find(t => t.id === turn.id);
        if (saved?.kind !== 'reader' || saved.followUp) throw new Error(label('readerStale'));
        if (pending) saved.pendingFollowUp = prompt;
        else {
            saved.followUp = prompt;
            delete saved.pendingFollowUp;
        }
    });
    const posted = reply.waiting ?? q.replies.find(r => r.parent_id === reply.id)?.prompt;
    if (posted) {
        await record(posted, false);
        new Notice(label('readerPosted'));
        return;
    }
    if (!reply.revision) throw new Error(label('readerUnavailable'));
    const modal = new ReviewDialog(app, 'readerFollow');
    const el = modal.contentEl;
    dialogIntro(el, label('readerOnly', { name: '@' + reply.handle }), label('readerPrivacy'));
    const exchange = el.createDiv({ cls: 'ert-review-exchange ert-review-scroll' });
    const context = exchange.createEl('header', { cls: 'ert-review-context' });
    context.createEl('blockquote', { text: turn.quote });
    context.createEl('strong', { text: reply.prompt });
    const answer = exchange.createDiv({ cls: 'ert-review-turn' });
    answer.createEl('strong', { text: '@' + reply.handle });
    answer.createEl('p', { text: reply.text });
    const field = el.createEl('label', { cls: 'ert-review-field' });
    field.createSpan({ text: label('readerPrivate') });
    const input = field.createEl('textarea');
    const send = modal.controls('readerSend', async () => {
        const request = followRequest(data.project_id, q, reply, input.value);
        if (!request) throw new Error(label('readerUnavailable'));
        input.disabled = true;
        try {
            await check(guard);
            if (!el.isConnected) return;
            // Revoked readers can still have historical answers with an unchanged revision.
            const latest = await service.list();
            const question = latest.questions.find(entry => entry.id === q.id);
            const current = question?.replies.find(r => r.id === reply.id);
            if (!question || !current || latest.project_id !== data.project_id || current.handle !== reply.handle ||
                current.revision !== request.revision || questionOwner(latest.project_id, question, marks)?.mark !== mark ||
                current.prompt !== reply.prompt || question.replies.some(r => r.parent_id === current.id) ||
                current.text !== reply.text || current.pasted !== reply.pasted) throw new Error(label('readerUnavailable'));
            const verified = followRequest(latest.project_id, question, current, request.prompt);
            if (!verified) throw new Error(label('readerUnavailable'));
            await check(guard);
            if (!el.isConnected) return;
            await record(verified.prompt, true);
            await check(guard);
            if (!el.isConnected) return;
            await service.write(verified);
            guard.refresh();
            try { await record(request.prompt, false); }
            catch { new Notice(label('readerLinkFailed')); return; }
            new Notice(label('readerPosted'));
        } finally { input.disabled = false; }
    });
    input.value = turn.pendingFollowUp ?? '';
    send.disabled = !input.value;
    input.oninput = () => { send.disabled = !input.value.trim() || [...input.value.trim()].length > 500; };
    modal.open();
}

async function answers(app: App, book: StudioBook, marks: ReviewMark[], folder: string, service: Service, guard: Guard, data: ReaderList) {
    const modal = new ReviewDialog(app, 'readerFeedback');
    const el = modal.contentEl;
    el.addClass('ert-reader-inbox');
    el.createDiv({ cls: 'ert-reader-intro', text: label('readerHelp') });
    const list = el.createDiv({ cls: 'ert-reader-questions' });
    type Receipt = ReturnType<typeof readReceipt>;
    async function acknowledge(items: Receipt[]) {
        for (let i = 0; i < items.length; i += 100) {
            if (!guard.current()) throw new Error(label('conflict'));
            await service.write({ action: 'studio_seen', project_id: data.project_id, items: items.slice(i, i + 100) });
            guard.refresh();
        }
    }
    const choices: { seen?: Receipt; box: HTMLInputElement; mark: ReviewMark; item: StudioFeedback['items'][number]; turn: Extract<Turn, { kind: 'reader' }> }[] = [];
    const hasNew = (q: ReaderList['questions'][number]) => Number(q.replies.some(r => r.unread));
    for (const q of [...data.questions].sort((a, b) => hasNew(b) - hasNew(a))) {
        const row = list.createEl('section', { cls: 'ert-reader-question' });
        const owner = questionOwner(data.project_id, q, marks);
        const scenes = book.scenes.filter(s => s.sceneId === q.scene_id);
        const scene = scenes.length === 1 ? scenes[0] : undefined;
        const context = row.createEl('header');
        const heading = context.createDiv({ cls: 'ert-reader-heading' });
        heading.createSpan({ text: scene?.title ?? label('missing') });
        let unimported = 0;
        const withdraw = () => {
            const confirm = new ReviewDialog(app, 'readerConfirm');
            confirm.contentEl.createEl('blockquote', { text: q.prompt });
            confirm.contentEl.createEl('p', { text: label('readerWithdrawHelp') });
            if (unimported) confirm.contentEl.createEl('p', { text: label('readerUnimported', { count: unimported }) });
            confirm.controls('readerRemove', async () => {
                if (!guard.current()) throw new Error(label('conflict'));
                await service.write({ action: 'studio_remove', project_id: data.project_id, id: q.id });
                guard.refresh();
                modal.close();
            });
            confirm.open();
        };
        action(heading, 'readerRemove', withdraw);
        if (owner) context.createEl('blockquote', { text: owner.share.quote });
        context.createEl('strong', { text: q.prompt });
        context.createEl('small', { text: q.recipients.length ? label('readerVisible', {
            names: q.recipients.map(name => '@' + name).join(', '),
        }) : label('readerRevoked') });
        if (!owner || !scene) row.createEl('p', { text: label('readerNoLink') });
        else if (!q.replies.length) row.createEl('p', { text: label('readerWait') });
        for (const reply of q.replies) {
            const id = await replyKey(q.id, reply);
            const saved = owner?.mark.thread?.some(t => t.id === id);
            const by = '@' + reply.handle + (reply.pasted ? ' · ' + label('readerPasted') : '');
            const line = row.createDiv({ cls: 'ert-reader-reply' });
            const heading = line.createDiv({ cls: 'ert-reader-heading' });
            const name = heading.createEl('label');
            const box = name.createEl('input', { type: 'checkbox' });
            name.createEl('strong', { text: by });
            if (saved) name.createEl('small', { text: label('readerKept') });
            if (!saved) unimported++;
            box.id = crypto.randomUUID();
            box.disabled = !!saved || !owner || !scene;
            const seen = reply.unread ? readReceipt(q, reply) : undefined;
            if (seen) {
                const badge = name.createSpan({ cls: 'ert-reader-new', text: label('readerNew') });
                const read = action(heading, 'readerSeen', () => {
                    read.disabled = true;
                    void acknowledge([seen]).then(() => {
                        badge.remove();
                        read.remove();
                        reply.unread = false;
                    }).catch(error => { read.disabled = false; report(error); });
                });
                setAccessibleLabel(read, label('readerSeenBy', { name: by }));
            }
            if (reply.parent_id) line.createEl('strong', { text: reply.prompt });
            line.createEl('label', { cls: 'ert-reader-text', text: reply.text, attr: { for: box.id } });
            if (reply.waiting) line.createEl('small', { text: label('readerSent') + ' · ' + reply.waiting });
            if (!owner || !scene) continue;
            const { mark, share } = owner;
            const child = q.replies.find(r => r.parent_id === reply.id);
            choices.push({ seen, box, mark, item: {
                id, kind: 'comment', quote: share.quote, note: reply.prompt, tags: [], replacement: '',
                path: scene.path, sceneId: q.scene_id, answer: by + ' · ' + reply.text,
            }, turn: {
                id, kind: 'reader', by, quote: share.quote, prompt: reply.prompt, parentFeedbackId: reply.parent_id ?? undefined, questionId: q.id, feedbackId: reply.id,
                followUp: child?.prompt ?? reply.waiting ?? undefined, pasted: reply.pasted, text: reply.text, at: Date.now(), file: '',
            } });
        }
    }
    const selected = () => choices.filter(c => c.box.checked && !c.box.disabled);
    const submit = modal.controls('readerImport', async () => {
        const bridge = editorialist(app);
        if (!bridge?.importReaderFeedback) throw new Error(label('readerInstall'));
        const chosen = selected();
        const fresh = await service.list();
        if (!chosen.length || data.project_id !== fresh.project_id || chosen.some(({ mark, turn }) =>
            !fresh.questions.some(q => q.id === turn.questionId && questionOwner(data.project_id, q, marks)?.mark === mark &&
                q.replies.some(r => r.id === turn.feedbackId && r.text === turn.text && r.pasted === turn.pasted &&
                    r.prompt === turn.prompt && (r.parent_id ?? undefined) === turn.parentFeedbackId &&
                    (q.replies.find(c => c.parent_id === r.id)?.prompt ?? r.waiting ?? undefined) === turn.followUp && ('@' + r.handle + (r.pasted ? ' · ' + label('readerPasted') : '')) === turn.by)))) {
            throw new Error(label('readerStale'));
        }
        await check(guard);
        const feedback = { folder, reviewer: 'Community readers', items: chosen.map(c => c.item) };
        const saved = await bridge.savedReaderFeedback?.(feedback) ?? {};
        const pending = feedback.items.filter(item => !saved[item.id]);
        const apply = (all: ReviewMark[], file: string) => {
            for (const mark of new Set(chosen.map(c => c.mark))) {
                const owner = all.find(m => m.id === mark.id && m.sceneId === mark.sceneId);
                if (!owner) throw new Error(label('conflict'));
                const thread = linkAnswers(owner, chosen.filter(c => c.mark === mark)
                    .map(({ turn }) => ({ ...turn, file: saved[turn.id] ?? file })));
                if (!thread) throw new Error(label('readerStale'));
                owner.thread = thread;
            }
        };
        apply(structuredClone(marks), 'preview');
        await check(guard);
        if (!el.isConnected) return;
        const receipt = pending.length ? await bridge.importReaderFeedback({ ...feedback, items: pending }) : undefined;
        try { await guard.record(all => apply(all, receipt?.key ?? '')); }
        catch { new Notice(label('feedbackSaved')); return; }
        try {
            await acknowledge(chosen.flatMap(choice => choice.seen ? [choice.seen] : []));
            new Notice(label('readerReceipt'));
        } catch {
            new Notice(label('readerSeenFailed'));
        }
    });
    const showCount = selectionCount(submit);
    const syncSelection = () => {
        const count = selected().length;
        showCount(count);
        submit.disabled = count === 0;
    };
    for (const { box } of choices) box.onchange = syncSelection;
    syncSelection();
    if (!guard.current()) throw new Error(label('conflict'));
    modal.open();
}
