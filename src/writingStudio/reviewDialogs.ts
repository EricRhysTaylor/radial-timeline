import { App, Modal, Notice } from 'obsidian';
import { destination, summarizePass, type MarkKind, type ReviewMark, type ReviewPass, type StudioItem } from './reviewModel';
import type { CheckedItem } from './reviewSource';
import { label, report, ReviewConflict } from './reviewStore';

export const kinds: MarkKind[] = ['comment', 'question', 'edit', 'cut', 'expand', 'condense', 'reference'];

export function action(el: HTMLElement, key: string, fn: () => void, primary = false) {
    const cls = key === 'removeConfirm' ? 'ert-review-action mod-warning' : primary ? 'ert-review-action mod-cta' : 'ert-review-action';
    const button = el.createEl('button', { cls, text: label(key), attr: { type: 'button' } });
    button.onclick = fn;
    return button;
}

function field(el: HTMLElement, key: string, initial: string, multiline = false) {
    const row = el.createEl('label', { cls: 'ert-review-field' });
    row.createSpan({ text: label(key) });
    const input = multiline ? row.createEl('textarea') : row.createEl('input', { type: 'text' });
    input.value = initial;
    return input;
}

/** One action row per dialog. Keep the running total apart from the buttons. */
export function dialogFooter(el: HTMLElement) {
    return el.createDiv({ cls: 'ert-review-actions ert-review-controls' });
}

export function selectionCount(button: HTMLButtonElement) {
    const footer = button.parentElement!;
    const total = footer.createSpan({ cls: 'ert-review-selected', attr: { 'aria-live': 'polite' } });
    footer.prepend(total);
    return (count: number) => total.setText(label('selectedCount', { count }));
}

export function dialogIntro(el: HTMLElement, title: string, text: string) {
    const head = el.createEl('header', { cls: 'ert-review-intro' });
    if (title) head.createEl('strong', { text: title });
    if (text) head.createEl('p', { text });
    return head;
}

export class ReviewDialog extends Modal {
    private working = false;
    /** While a paid reply is on its way: its Stop button, the only way to close. */
    waitingFor: HTMLButtonElement | null = null;
    constructor(app: App, key: string) {
        super(app);
        this.setTitle(label(key));
        this.contentEl.addClass('ert-review-dialog');
    }

    controls(key: string, submit: (retry: boolean) => Promise<void>, retryable = false) {
        const row = dialogFooter(this.contentEl);
        action(row, 'cancel', () => this.close());
        let retry = false;
        const button = action(row, key, () => {
            if (this.working) return;
            this.working = button.disabled = true;
            void submit(retry).then(() => this.close()).catch(error => {
                this.working = button.disabled = false;
                if (retryable && error instanceof ReviewConflict) {
                    if (!retry) row.before(this.contentEl.createEl('p', { cls: 'ert-review-warning', text: label('retryHelp') }));
                    retry = true;
                    button.setText(label('retrySave'));
                } else report(error);
            });
        }, true);
        return button;
    }

    /** Escape, the X and a click outside all come here. */
    close() {
        if (this.waitingFor) this.waitingFor.focus();
        else super.close();
    }

    onClose() { this.contentEl.empty(); }
}

export function passDialog(app: App, pass: ReviewPass, create: boolean, commit: (title: string, author: string) => Promise<void>) {
    const modal = new ReviewDialog(app, create ? 'newPass' : 'rename');
    const title = field(modal.contentEl, 'name', create ? '' : pass.title);
    const by = field(modal.contentEl, 'by', pass.author);
    title.maxLength = by.maxLength = 80;
    modal.controls(create ? 'start' : 'save', async () => {
        if (!title.value.trim() || !by.value.trim()) throw new Error(label('needsText'));
        await commit(title.value.trim(), by.value.trim());
    });
    modal.open();
    title.focus();
}

export function markDialog(app: App, mark: ReviewMark, commit: (next: ReviewMark, retry: boolean) => Promise<void>) {
    const modal = new ReviewDialog(app, mark.quote ? 'mark' : 'sceneNote');
    const el = modal.contentEl;
    const head = el.createEl('header', { cls: 'ert-review-context' });
    const kindField = head.createEl('label', { cls: 'ert-review-inline' });
    kindField.createSpan({ text: label('type') });
    const type = kindField.createEl('select', { cls: 'dropdown ert-review-select' });
    if (mark.quote) head.createEl('blockquote', { text: mark.quote });
    for (const kind of kinds) if (mark.quote || destination(kind) !== 'batch') {
        type.createEl('option', { text: label(kind), value: kind });
    }
    type.value = mark.kind;
    const replacement = field(el, 'replacement', mark.replacement, true);
    const note = field(el, 'note', mark.kind === 'reference' ? '' : mark.note, true);
    const link = field(el, 'link', mark.kind === 'reference' ? mark.note : '');
    link.placeholder = label('linkHint');
    const tags = field(el, 'tag', mark.tags.join(', '));
    tags.placeholder = label('tagHint');
    const sync = () => {
        replacement.parentElement?.toggleClass('is-hidden', type.value !== 'edit');
        link.parentElement?.toggleClass('is-hidden', type.value !== 'reference');
        note.parentElement?.toggleClass('is-hidden', type.value === 'reference');
    };
    type.onchange = sync;
    sync();
    modal.controls('save', async retry => {
        const kind = type.value as MarkKind;
        const text = (kind === 'reference' ? link : note).value.trim();
        const revised = kind === 'edit' ? replacement.value.trim() : '';
        if ((kind === 'edit' && (!revised || revised === mark.quote)) || (destination(kind) !== 'batch' && !text)) {
            throw new Error(label('needsText'));
        }
        await commit({ ...mark, kind, note: text, replacement: revised,
            tags: [...new Set(tags.value.split(',').map(x => x.trim()).filter(Boolean))] }, retry);
    }, true);
    modal.open();
    (mark.kind === 'edit' ? replacement : mark.kind === 'reference' ? link : note).focus();
}

export function removeDialog(app: App, commit: () => Promise<void>) {
    const modal = new ReviewDialog(app, 'confirmDelete');
    modal.controls('removeConfirm', commit);
    modal.open();
}

export function previewDialog(app: App, pass: ReviewPass, items: CheckedItem[], send: (selected: StudioItem[]) => Promise<void>) {
    if (!items.length) { new Notice(label('none')); return; }
    const modal = new ReviewDialog(app, 'preview');
    const el = modal.contentEl;
    dialogIntro(el, label('passLabel', { title: pass.title, author: pass.author }), label('info'));
    const choices = new Map<StudioItem, HTMLInputElement>();
    const list = el.createDiv({ cls: 'ert-review-preview ert-review-choices' });
    for (const group of ['file', 'batch']) {
        const rows = items.filter(({ item }) => destination(item.kind) === group);
        if (!rows.length) continue;
        list.createEl('h4', { text: label(group) + ' · ' + rows.length });
        for (const { item, blocked, formatted } of rows) {
            const row = list.createEl('label');
            const box = row.createEl('input', { type: 'checkbox' });
            box.disabled = !!blocked;
            box.checked = !blocked && !formatted;
            choices.set(item, box);
            const body = row.createDiv();
            body.createEl('strong', { text: label(item.kind) + ' · ' + item.path });
            if (blocked || formatted) body.createDiv({ cls: 'ert-review-warning', text: label(blocked ?? 'formatted') });
            if (item.quote) body.createEl('blockquote', { text: item.quote });
            if (item.replacement) body.createDiv({ text: item.replacement, cls: 'ert-review-revised' });
            if (item.note) body.createDiv({ text: item.note });
            if (item.tags.length) body.createEl('small', { text: item.tags.join(' · ') });
        }
    }
    const selected = () => items.filter(({ item }) => choices.get(item)?.checked).map(row => row.item);
    const button = modal.controls('send', async () => {
        try { await send(selected()); } finally { modal.close(); }
    });
    const showCount = selectionCount(button);
    const update = () => {
        const count = selected().length;
        showCount(count);
        button.disabled = !count;
    };
    choices.forEach(box => {
        const highlight = () => box.parentElement?.toggleClass('ert-review-choice-selected', box.checked);
        highlight();
        box.onchange = () => { highlight(); update(); };
    });
    update();
    modal.open();
}

export interface RevisionActions {
    word?: () => void;
    ai?: () => void;
    begin?: () => void;
    resume?: () => void;
}

export function summaryDialog(app: App, pass: ReviewPass, actions: RevisionActions, reopen: () => Promise<void>) {
    const modal = new ReviewDialog(app, 'finished');
    const el = modal.contentEl;
    const stats = summarizePass(pass.marks);
    const overview = el.createDiv({ cls: 'ert-review-overview' });
    const head = overview.createDiv({ cls: 'ert-review-inline' });
    head.createEl('strong', { text: label('passLabel', { title: pass.title, author: pass.author }) });
    const reopenButton = action(head, 'reopenPass', () => {
        reopenButton.disabled = true;
        void reopen().then(() => modal.close()).catch(error => {
            reopenButton.disabled = false;
            report(error);
        });
    });
    const counts = overview.createEl('dl', { cls: 'ert-review-summary' });
    for (const key of ['scenes', 'edits', 'comments', 'questions', 'references', 'resolved'] as const) {
        const pair = counts.createDiv();
        pair.createEl('dt', { text: label(key) });
        pair.createEl('dd', { text: String(stats[key]) });
    }
    const closeThen = (fn: () => void) => () => { modal.close(); fn(); };
    if (actions.ai || actions.word) {
        const feedback = el.createDiv({ cls: 'ert-review-inline ert-review-route' });
        feedback.createEl('strong', { text: label('getFeedback') });
        if (actions.ai) action(feedback, 'aiEditor', closeThen(actions.ai));
        if (actions.word) action(feedback, 'wordExport', closeThen(actions.word));
    }
    const progress = el.createDiv({ cls: 'ert-review-progress' });
    if (stats.unsent.length) progress.createEl('strong', { text: label('ready', { count: stats.unsent.length }) });
    if (stats.linked.length) {
        const linked = progress.createDiv({ cls: 'ert-review-inline' });
        linked.createSpan({ text: label('alreadySent', { count: stats.linked.length }) });
        if (actions.begin && actions.resume) action(linked, 'continueRevisions', closeThen(actions.resume));
    }
    if (!stats.unsent.length && !stats.linked.length) progress.createEl('p', { text: label('noWork') });
    else if (!actions.begin && !actions.resume) progress.createEl('p', { text: label('checkLinks') });
    else if (actions.begin) progress.createEl('p', { text: label('previewHint') });

    const row = dialogFooter(el);
    action(row, 'later', () => modal.close());
    if (actions.begin) action(row, 'begin', closeThen(actions.begin), true);
    else if (actions.resume) action(row, 'continueRevisions', closeThen(actions.resume), true);
    modal.open();
}
