import type { App } from 'obsidian';
import { printedComment } from './wordNotes';
import { promptLabel } from './notePicker';
import { action, dialogFooter, ReviewDialog } from './reviewDialogs';
import { isClosed, type ReviewMark, type ReviewPass } from './reviewModel';
import { editorialist, label, report } from './reviewStore';

export function threadDialog(app: App, pass: ReviewPass, mark: ReviewMark, folder: string,
    key: string | undefined, follow: (id: string) => void, askReader: ((id: string) => Promise<void>) | undefined, active = true, aiEnabled = true) {
    const modal = new ReviewDialog(app, 'thread');
    const el = modal.contentEl;
    const exchange = el.createDiv({ cls: 'ert-review-exchange' });
    const header = exchange.createEl('header', { cls: 'ert-review-context' });
    header.createEl('small', { text: pass.title + ' · ' + pass.author });
    if (mark.quote) header.createEl('blockquote', { text: mark.quote });
    header.createEl('strong', { text: promptLabel(mark) });
    const list = exchange.createDiv({ cls: 'ert-review-scroll' });
    const turns = mark.thread ?? [];
    const bridge = editorialist(app);
    let target: HTMLElement | undefined;
    for (const [index, turn] of turns.entries()) {
        const row = list.createEl('article', { cls: 'ert-review-turn' });
        const linked = turn.kind !== 'word' ? turn.id : turn.key;
        if (key === linked || (key && turn.kind === 'word' && turn.relatedKeys?.includes(key)) || (!key && index === turns.length - 1)) target = row;
        const previous = turn.parent ? turns.findIndex(t => t.id === turn.parent) + 1 : 0;
        const date = new Date(turn.at).toLocaleString();
        const meta = row.createDiv({ cls: 'ert-review-inline' });
        meta.createEl('small', { text: [String(index + 1), previous && label('inReply', { number: previous }), date].filter(Boolean).join(' · ') });
        if (turn.kind !== 'reader' && (turn.quote !== mark.quote || turn.prompt !== (turn.kind === 'ai' ? promptLabel(mark) : printedComment(mark, label(mark.kind))))) {
            const original = row.createEl('details');
            original.createEl('summary', { text: label('threadOriginal') });
            if (turn.quote) original.createEl('blockquote', { text: turn.quote });
            original.createEl('p', { text: turn.prompt });
        }
        if (turn.kind === 'reader') {
            if (turn.quote !== mark.quote) row.createEl('blockquote', { text: turn.quote });
            row.createEl('p', { text: turn.prompt });
        }
        if (turn.kind === 'ai' && turn.question) row.createEl('p', { text: turn.question });
        row.createEl('strong', { text: turn.by });
        row.createEl('p', { text: turn.text });
        if (turn.kind === 'word' && turn.response) {
            row.createEl('strong', { text: label('wordDraft') });
            row.createEl('p', { text: turn.response });
        }
        const buttons = row.createDiv({ cls: 'ert-review-inline' });
        if (turn.kind === 'word') {
            action(buttons, 'replyWord', () => {
                if (!bridge?.replyToWord) return report(new Error(label('wordReplyInstall')));
                void bridge.replyToWord(folder, turn.batch, turn.key).then(() => modal.close()).catch(report);
            });
        } else {
            if (turn.kind === 'reader') {
                if (turn.followUp && !turns.some(t => t.parent === turn.id)) {
                    row.createEl('strong', { text: label('readerSent') });
                    row.createEl('p', { text: turn.followUp });
                } else if (askReader && active && !isClosed(mark) && mark.kind !== 'reference' && !turn.followUp) {
                    const followButton = action(buttons, 'readerFollow', () => {
                        followButton.disabled = true;
                        void askReader(turn.id).then(() => modal.close()).catch(error => {
                            followButton.disabled = false;
                            report(error);
                        });
                    });
                }
            }
            if (active && aiEnabled && turn.kind === 'ai' && !isClosed(mark) && mark.kind !== 'reference') action(buttons, 'followAI', () => {
                try { follow(turn.id); modal.close(); } catch (error) { report(error); }
            });
            action(meta, 'source', () => {
                if (!bridge) return report(new Error(label('install')));
                void bridge.open({ type: 'file', key: turn.file }, {
                    id: turn.id, kind: 'comment', path: mark.path, sceneId: mark.sceneId,
                    quote: turn.quote, note: turn.prompt, tags: [], replacement: '',
                }).then(() => modal.close()).catch(report);
            });
        }
    }
    if (!turns.length) el.createEl('p', { text: label('noThread') });
    action(dialogFooter(el), 'threadClose', () => modal.close());
    modal.open();
    if (target) {
        target.addClass('is-active');
        target.scrollIntoView({ block: 'nearest' });
    }
}
