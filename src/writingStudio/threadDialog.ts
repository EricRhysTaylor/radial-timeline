import type { App } from 'obsidian';
import { printedComment } from './wordNotes';
import { promptLabel } from './notePicker';
import { action, ReviewDialog } from './reviewDialogs';
import { isClosed, type ReviewMark, type ReviewPass } from './reviewModel';
import { editorialist, label, report } from './reviewStore';

export function threadDialog(app: App, pass: ReviewPass, mark: ReviewMark, folder: string,
    key: string | undefined, follow: (id: string) => void, askReader: (id: string) => Promise<void>) {
    const modal = new ReviewDialog(app, 'thread');
    const el = modal.contentEl;
    el.createEl('small', { text: pass.title + ' · ' + pass.author });
    if (mark.quote) el.createEl('blockquote', { text: mark.quote });
    el.createEl('strong', { text: promptLabel(mark) });
    const list = el.createDiv({ cls: 'ert-review-thread' });
    const turns = mark.thread ?? [];
    const bridge = editorialist(app);
    let target: HTMLElement | undefined;
    for (const [index, turn] of turns.entries()) {
        const row = list.createDiv();
        const linked = turn.kind !== 'word' ? turn.id : turn.key;
        if (key === linked || (key && turn.kind === 'word' && turn.relatedKeys?.includes(key)) || (!key && index === turns.length - 1)) target = row;
        const previous = turn.parent ? turns.findIndex(t => t.id === turn.parent) + 1 : 0;
        const date = new Date(turn.at).toLocaleString();
        row.createEl('small', { text: [String(index + 1), previous && label('inReply', { number: previous }), date].filter(Boolean).join(' · ') });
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
        const buttons = row.createDiv({ cls: 'ert-review-actions' });
        if (turn.kind === 'word') {
            action(buttons, 'replyWord', () => {
                if (!bridge?.replyToWord) return report(new Error(label('wordInstall')));
                void bridge.replyToWord(folder, turn.batch, turn.key).then(() => modal.close()).catch(report);
            }, true);
        } else {
            if (turn.kind === 'reader') {
                if (turn.followUp && !turns.some(t => t.parent === turn.id)) {
                    row.createEl('strong', { text: label('readerSent') });
                    row.createEl('p', { text: turn.followUp });
                    row.appendChild(buttons);
                } else if (!turn.followUp) {
                    const followButton = action(buttons, 'readerFollow', () => {
                        followButton.disabled = true;
                        void askReader(turn.id).then(() => modal.close()).catch(error => {
                            followButton.disabled = false;
                            report(error);
                        });
                    }, true);
                }
            }
            if (turn.kind === 'ai' && !isClosed(mark) && mark.kind !== 'reference') action(buttons, 'followAI', () => {
                try { follow(turn.id); modal.close(); } catch (error) { report(error); }
            }, true);
            action(buttons, 'source', () => {
                if (!bridge) return report(new Error(label('install')));
                void bridge.open({ type: 'file', key: turn.file }, {
                    id: turn.id, kind: 'comment', path: mark.path, sceneId: mark.sceneId,
                    quote: turn.quote, note: turn.prompt, tags: [], replacement: '',
                }).then(() => modal.close()).catch(report);
            });
        }
    }
    if (!turns.length) el.createEl('p', { text: label('noThread') });
    action(el.createDiv({ cls: 'ert-review-actions' }), 'threadClose', () => modal.close());
    modal.open();
    if (target) {
        target.addClass('is-active');
        target.scrollIntoView({ block: 'nearest' });
    }
}
