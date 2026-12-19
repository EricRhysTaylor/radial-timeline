/// <reference lib="dom.iterable" />
import { App, Component, Menu, Notice, TFile, setIcon, getFrontMatterInfo } from 'obsidian';
import { isOpaqueSceneId } from '../utils/sceneIds';
import { stripEditorialistReviewBlocks } from '../utils/manuscriptSanitize';
import { setAccessibleLabel, setTooltip } from '../utils/domTooltip';
import { action, markDialog, passDialog, previewDialog, removeDialog } from './reviewDialogs';
import { isClosed, type ReviewMark, type StudioItem, type MarkKind, type Passage } from './reviewModel';
import { proseMap } from './reviewRanges';
import { editorialist, label, report, ReviewStore } from './reviewStore';
import type { StudioBook, StudioScene } from './studioModel';

interface ReviewHost {
    text: HTMLElement;
    head: HTMLElement;
    details: HTMLElement;
    book: () => StudioBook | null;
    folder: () => string;
    current: () => number;
    enabled: () => boolean;
    prose: (index: number) => HTMLElement | undefined;
    refresh: () => void;
    jump: (index: number) => void;
    panel: (open: boolean) => void;
}

const blank = { quote: '', prefix: '', suffix: '' };

export class StudioReview extends Component {
    private active = '';
    private tag = '';
    private local = false;
    private closed = false;
    private sending = false;
    private attaching = '';
    private toolbar?: HTMLElement;
    private highlights: Range[] = [];
    private pins: HTMLElement[] = [];
    private invalid = new Set<string>();
    private pendingFocus?: string;
    private syncing = false;
    private timer = 0;
    private revealActive = false;
    private store: ReviewStore;

    constructor(private app: App, private host: ReviewHost, id: string) {
        super();
        this.store = new ReviewStore(app, id);
    }

    onload() {
        const doc = this.host.text.ownerDocument;
        this.registerDomEvent(doc, 'selectionchange', () => {
            if (!this.host.enabled()) return;
            window.clearTimeout(this.timer);
            this.timer = window.setTimeout(() => this.selection(), 180);
        });
        this.registerDomEvent(doc, 'keydown', (event: KeyboardEvent) => {
            if (event.key === 'Escape') { this.dismiss(); this.attaching = ''; }
        });
        this.registerDomEvent(this.host.text.parentElement!, 'scroll', () => this.dismiss());
        this.registerEvent(this.app.workspace.on('active-leaf-change', () => {
            if (this.host.enabled() && this.host.text.closest('.workspace-leaf.mod-active')) void this.sync();
            else this.dismiss();
        }));
        this.register(() => { this.clear(); window.clearTimeout(this.timer); });
        void this.loadBook();
    }

    private async loadBook() {
        try {
            await this.store.load();
            this.host.refresh();
            await this.sync();
        } catch (error) { report(error); }
    }

    private dismiss() {
        this.toolbar?.remove();
        this.toolbar = undefined;
    }

    clear() {
        this.dismiss();
        this.clearMarks();
    }

    private clearMarks() {
        const registry = this.host.text.ownerDocument.defaultView?.CSS.highlights;
        const highlight = registry?.get('ert-studio-mark');
        for (const range of this.highlights) highlight?.delete(range);
        this.highlights = [];
        for (const pins of this.pins) pins.remove();
        this.pins = [];
    }

    private indexedBook?: StudioBook;
    private scenes = new Map<string, StudioScene | undefined>();

    private sceneFor(mark: ReviewMark) {
        const book = this.host.book();
        if (!book) return;
        if (this.indexedBook !== book) {
            this.indexedBook = book;
            this.scenes.clear();
            for (const scene of book.scenes) if (scene.sceneId) {
                this.scenes.set(scene.sceneId, this.scenes.has(scene.sceneId) ? undefined : scene);
            }
        }
        return this.scenes.get(mark.sceneId);
    }

    private ordered() {
        return [...(this.store.pass?.marks ?? [])].sort((a, b) => {
            const ai = this.sceneFor(a)?.index ?? Infinity;
            const bi = this.sceneFor(b)?.index ?? Infinity;
            return ai === bi ? a.position - b.position : ai - bi;
        });
    }

    paint() {
        this.clearMarks();
        if (!this.host.enabled()) return;
        const host = this.host;
        const win = host.text.ownerDocument.defaultView;
        if (!win) return;
        const marked = win.CSS.highlights.get('ert-studio-mark') ?? new win.Highlight();
        win.CSS.highlights.set('ert-studio-mark', marked);
        const open = this.ordered().filter(mark => !isClosed(mark));
        const scenes = host.book()?.scenes ?? [];
        const target = this.pendingFocus && this.store.pass?.marks.find(m => m.id === this.pendingFocus);
        if (target) {
            const scene = this.sceneFor(target);
            if (scene) this.scrollToMark(target, scene);
        }
        const current = host.current();
        for (const scene of scenes.slice(Math.max(0, current - 1), current + 2)) {
            const prose = host.prose(scene.index);
            const marks = open.filter(mark => this.sceneFor(mark) === scene && mark.quote);
            if (!prose || !marks.length) continue;
            const map = proseMap(prose);
            const origin = prose.getBoundingClientRect().top;
            const groups = new Map<number, ReviewMark[]>();
            let last = -Infinity;
            for (const mark of marks) {
                const range = map.rangeFor(mark);
                if (!range) { this.invalid.add(mark.id); continue; }
                this.invalid.delete(mark.id);
                this.highlights.push(range);
                marked.add(range);
                const y = (range.getClientRects()[0]?.top ?? origin) - origin;
                if (y - last >= 26) last = y;
                const group = groups.get(last) ?? [];
                group.push(mark);
                groups.set(last, group);
            }
            const pins = prose.createDiv({ cls: 'ert-review-pins' });
            this.pins.push(pins);
            groups.forEach((group, y) => {
                const mark = group[0];
                const num = open.indexOf(mark) + 1;
                const button = pins.createEl('button', { text: group.length > 2 ? num + ' +' + (group.length - 1) : group.length > 1 ? group.map(m => open.indexOf(m) + 1).join(' · ') : String(num) });
                button.style.setProperty('--ert-review-y', y + 'px'); // SAFE: measured position of the passage.
                const preview = group.map(m => label(m.kind) + ' · ' + (m.note || m.replacement || m.quote)).join('\n');
                setAccessibleLabel(button, preview);
                setTooltip(button, preview);
                button.toggleClass('is-active', group.some(m => m.id === this.active));
                button.onclick = () => {
                    const index = group.findIndex(m => m.id === this.active);
                    this.focus(group[(index + 1) % group.length], true);
                };
            });
        }
    }

    private selected() {
        const selection = this.host.text.ownerDocument.getSelection();
        if (!selection?.rangeCount || selection.isCollapsed) return;
        const range = selection.getRangeAt(0);
        const el = range.startContainer.instanceOf(HTMLElement) ? range.startContainer : range.startContainer.parentElement;
        const prose = el?.closest<HTMLElement>('.ert-studio__prose');
        if (!prose || !this.host.text.contains(prose) || !prose.contains(range.endContainer)) return;
        const scene = this.host.book()?.scenes[Number(prose.parentElement?.dataset.sceneIndex)];
        if (!scene) return;
        const map = proseMap(prose);
        const anchor = map.capture(range);
        if (!anchor) return;
        return { scene, anchor, range, position: map.text.indexOf(anchor.quote, Math.max(0, map.text.indexOf(anchor.prefix + anchor.quote))) };
    }

    private selection() {
        this.dismiss();
        if (!this.host.enabled() || !this.store.pass) return;
        const selected = this.selected();
        if (!selected) return;
        const { scene, anchor, range, position } = selected;
        const box = range.getClientRects()[range.getClientRects().length - 1];
        if (!box) return;
        const bar = setAccessibleLabel(this.host.text.ownerDocument.body.createDiv({ cls: 'ert-review-bar', attr: { role: 'toolbar' } }), label('selection'));
        this.toolbar = bar;
        bar.onmousedown = event => event.preventDefault();
        if (this.attaching) {
            action(bar, 'attach', () => {
                const id = this.attaching;
                this.dismiss();
                if (!this.validScene(scene)) return;
                void this.update(marks => {
                    const mark = marks.find(m => m.id === id);
                    if (mark && !mark.receipt) Object.assign(mark, anchor, { position, sceneId: scene.sceneId, path: scene.path });
                }).then(() => { this.attaching = ''; }).catch(report);
            }, true);
        } else {
            for (const kind of ['comment', 'question', 'edit', 'reference'] as const) {
                action(bar, kind, () => this.compose(scene, kind, anchor, position));
            }
        }
        action(bar, 'cancel', () => { this.dismiss(); this.attaching = ''; });
        const win = bar.win;
        const x = Math.max(8, Math.min(box.left, win.innerWidth - bar.offsetWidth - 8));
        const y = box.bottom + 8 + bar.offsetHeight < win.innerHeight ? box.bottom + 8 : box.top - bar.offsetHeight - 8;
        bar.style.setProperty('--ert-review-x', x + 'px'); // SAFE: place the toolbar beside the selection.
        bar.style.setProperty('--ert-review-y', Math.max(8, y) + 'px'); // SAFE: keep it in the viewport.
    }

    private validScene(scene: StudioScene): boolean {
        if (scene.sceneId && isOpaqueSceneId(scene.sceneId) && this.host.book()?.scenes.filter(s => s.sceneId === scene.sceneId).length === 1) return true;
        new Notice(label('invalid'));
        return false;
    }

    private compose(scene: StudioScene, kind: MarkKind, anchor: Passage = blank, position = 0) {
        this.dismiss();
        if (!this.validScene(scene) || !scene.sceneId) return;
        this.edit({ id: crypto.randomUUID(), sceneId: scene.sceneId, path: scene.path, kind, ...anchor,
            position, tags: [], note: '', replacement: '', resolved: false });
    }

    private edit(mark: ReviewMark) {
        this.host.text.ownerDocument.getSelection()?.removeAllRanges();
        const owner = this.store.pass?.id;
        markDialog(this.app, mark, async next => {
            if (owner !== this.store.pass?.id) throw new Error(label('conflict'));
            await this.update(marks => {
                const i = marks.findIndex(m => m.id === next.id);
                if (i < 0) marks.push(next);
                else marks[i] = next;
            });
            this.active = next.id;
            this.revealActive = true;
            this.closed = this.local = false;
            this.tag = '';
            this.host.refresh();
        });
    }

    private async update(edit: (marks: ReviewMark[]) => void) {
        if (this.sending) throw new Error(label('busy'));
        await this.store.change(pass => edit(pass.marks));
        this.host.refresh();
    }

    private focus(mark: ReviewMark, panel = false) {
        const scene = this.sceneFor(mark);
        if (!scene) { new Notice(label('missing')); return; }
        this.active = mark.id;
        this.pendingFocus = mark.id;
        this.revealActive = panel;
        if (panel) { this.closed = false; this.local = false; this.tag = ''; }
        this.host.panel(panel);
        this.host.jump(scene.index);
        this.host.refresh();
        this.scrollToMark(mark, scene);
    }

    private scrollToMark(mark: ReviewMark, scene: StudioScene) {
        this.host.text.win.requestAnimationFrame(() => {
            if (!this.host.enabled() || this.pendingFocus !== mark.id || this.host.current() !== scene.index) return;
            const prose = this.host.prose(scene.index);
            if (!prose) return;
            this.pendingFocus = undefined;
            if (!mark.quote) return;
            const range = proseMap(prose).rangeFor(mark);
            if (!range) { new Notice(label('missing')); return; }
            const main = this.host.text.parentElement!;
            main.scrollTop += range.getBoundingClientRect().top - this.host.head.getBoundingClientRect().bottom - main.clientHeight * 0.2;
        });
    }

    private async sync() {
        const bridge = editorialist(this.app);
        const pass = this.store.pass;
        if (!pass || !bridge || this.syncing || this.sending) return;
        const linked = pass.marks.filter(mark => mark.receipt);
        if (!linked.length) return;
        this.syncing = true;
        try {
            const decisions: Record<string, string> = {};
            for (const key of new Set(linked.map(m => m.receipt?.key))) {
                const group = linked.filter(m => m.receipt?.key === key);
                const receipt = group[0].receipt;
                if (receipt) Object.assign(decisions, await bridge.status(receipt, group.map(m => this.item(m))));
            }
            if (pass !== this.store.pass || !linked.some(m => decisions[m.id] !== m.decision && !(decisions[m.id] === 'unavailable' && isClosed(m)))) return;
            await this.update(marks => {
                for (const m of marks) if (decisions[m.id] && !(decisions[m.id] === 'unavailable' && isClosed(m))) m.decision = decisions[m.id];
            });
        } catch (error) { report(error); } finally { this.syncing = false; }
    }

    private item(mark: ReviewMark): StudioItem {
        const { id, kind, sceneId, path, note, quote, tags, replacement } = mark;
        if (kind === 'reference') throw new Error(label('private'));
        return { id, kind, sceneId, path: this.sceneFor(mark)?.path ?? path, note, quote, tags, replacement };
    }

    private preview() {
        const bridge = editorialist(this.app);
        if (!bridge) { new Notice(label('install')); return; }
        const pass = this.store.pass;
        if (!pass || this.sending) return;
        const items = this.ordered().filter(m => !m.receipt && !m.resolved && m.kind !== 'reference').map(m => this.item(m));
        const folder = this.host.folder();
        previewDialog(this.app, pass, items, async selected => {
            if (this.store.pass !== pass || this.sending || this.store.locked || this.host.folder() !== folder) throw new Error(label('conflict'));
            this.sending = true;
            try {
                for (const item of selected) {
                    const mark = pass.marks.find(m => m.id === item.id);
                    const scene = mark && this.sceneFor(mark);
                    const file = this.app.vault.getAbstractFileByPath(item.path);
                    if (!mark || !scene || !(file instanceof TFile)) throw new Error(label('missing'));
                    if (!item.quote) continue;
                    const raw = await this.app.vault.read(file);
                    const body = stripEditorialistReviewBlocks(raw.slice(getFrontMatterInfo(raw).contentStart));
                    const offset = body.indexOf(item.quote);
                    if (offset < 0 || body.indexOf(item.quote, offset + 1) >= 0 || this.invalid.has(item.id)) {
                        throw new Error(label('verify', { scene: scene.title }));
                    }
                }
                if (this.host.folder() !== folder) throw new Error(label('conflict'));
                await bridge.send({ title: pass.title, author: pass.author, items: selected, folder }, async (receipt, ids) => {
                    try {
                        await this.store.change(current => {
                            for (const m of current.marks) if (ids.includes(m.id)) m.receipt = receipt;
                        });
                        new Notice(label('sent') + ' · ' + label(receipt.type) + ' · ' + ids.length);
                    } catch { throw new Error(label('linkedFailure')); }
                });
            } finally {
                this.sending = false;
                this.host.refresh();
                void this.sync();
            }
        });
    }

    render(el: HTMLElement) {
        const pass = this.store.pass;
        const book = this.store.book;
        const current = this.host.book()?.scenes[this.host.current()];
        if (!pass || !book || !current) {
            action(el, 'retry', () => { void this.loadBook(); });
            return;
        }
        const line = (parent: HTMLElement) => parent.createDiv({ cls: 'ert-review-actions' });
        const select = (parent: HTMLElement, name: string, options: string[][], value: string, change: (s: string) => void) => {
            const dropdown = setAccessibleLabel(parent.createEl('select', { cls: 'dropdown ert-review-select' }), label(name));
            for (const [id, text] of options) dropdown.createEl('option', { value: id, text });
            dropdown.value = value;
            dropdown.onchange = () => change(dropdown.value);
        };
        const reset = () => {
            this.active = this.tag = this.attaching = '';
            this.pendingFocus = undefined;
            this.closed = this.local = false;
            this.host.refresh();
            void this.sync();
        };
        const settings = (create: boolean) => passDialog(this.app, pass, create, async (title, author) => {
            if (this.sending) throw new Error(label('busy'));
            await this.store.change((p, b) => {
                if (create) {
                    b.current = crypto.randomUUID();
                    b.passes.push({ id: b.current, title, author, marks: [] });
                } else Object.assign(p, { title, author });
            });
            reset();
        });
        const open = this.ordered().filter(m => !isClosed(m));
        el.createDiv({ cls: 'ert-studio__card-kicker', text: label('pass') + ' · ' + label('total', { count: open.length }) });
        const passRow = line(el);
        passRow.addClass('ert-review-pass');
        select(passRow, 'pass', book.passes.map(p => [p.id, p.title]), pass.id, id => {
            if (!this.sending) void this.store.change((_, b) => { b.current = id; }).then(reset).catch(report);
        });

        const menu = (parent: HTMLElement, entries: Array<[string, string, () => void]>) => {
            const more = action(parent, 'other', () => {
                const popup = new Menu();
                for (const [key, icon, run] of entries) popup.addItem(item => item.setTitle(label(key)).setIcon(icon).onClick(run));
                const rect = more.getBoundingClientRect();
                popup.showAtPosition({ x: rect.left, y: rect.bottom });
            });
            setIcon(more, 'ellipsis');
            setTooltip(more, label('other'));
        };
        for (const [key, icon] of [['rename', 'settings'], ['newPass', 'plus']]) {
            const button = action(passRow, key, () => settings(key === 'newPass'));
            setIcon(button, icon);
            setTooltip(button, label(key));
        }
        const capture = line(el);
        action(capture, 'add', () => {
            const selected = this.selected();
            if (selected) this.compose(selected.scene, 'comment', selected.anchor, selected.position);
            else this.compose(current, 'comment');
        }, true);
        if (open.length) action(capture, 'next', () => {
            const list = open.filter(m => (!this.local || this.sceneFor(m) === current) && (!this.tag || m.tags.includes(this.tag)));
            if (!list.length) return;
            this.closed = false;
            this.focus(list[(list.findIndex(m => m.id === this.active) + 1) % list.length]);
        });
        if (!pass.marks.length) { el.createEl('p', { text: label('empty') }); return; }
        const filters = line(el);
        select(filters, 'wholeBook', [['book', label('wholeBook')], ['scene', label('thisScene')]], this.local ? 'scene' : 'book', v => {
            this.local = v === 'scene'; this.host.refresh();
        });
        select(filters, 'resolved', [['open', label('open')], ['resolved', label('resolved')]], this.closed ? 'resolved' : 'open', v => {
            this.closed = v === 'resolved'; this.host.refresh();
        });
        const tags = [...new Set(pass.marks.flatMap(m => m.tags))].sort();
        if (!tags.includes(this.tag)) this.tag = '';
        if (tags.length) select(filters, 'allTags', [[ '', label('allTags') ], ...tags.map(tag => [tag, tag])], this.tag, v => {
            this.tag = v; this.host.refresh();
        });
        const send = line(el);
        if (open.some(m => !m.receipt && m.kind !== 'reference')) action(send, 'send', () => this.preview());
        if (pass.marks.some(m => m.receipt)) action(send, 'sync', () => {
            if (!editorialist(this.app)) new Notice(label('install'));
            else void this.sync();
        });
        const visible = this.ordered().filter(m => isClosed(m) === this.closed && (!this.local || this.sceneFor(m) === current) && (!this.tag || m.tags.includes(this.tag)));
        if (!visible.length) el.createEl('p', { text: label('noNotes') });
        for (const mark of visible) {
            const scene = this.sceneFor(mark);
            const card = el.createDiv({ cls: 'ert-review-card' });
            card.toggleClass('is-active', mark.id === this.active);
            const jump = action(card, 'jump', () => this.focus(mark));
            jump.addClass('ert-review-jump');
            jump.setText((this.closed ? '' : (open.indexOf(mark) + 1) + ' · ') + label(mark.kind) + ' · ' + (scene?.title ?? mark.path));
            if (!scene || this.invalid.has(mark.id)) card.createEl('strong', { text: label('missing') });
            if (mark.quote) card.createEl('blockquote', { text: mark.quote });
            if (mark.replacement) card.createDiv({ cls: 'ert-review-revised', text: mark.replacement });
            if (mark.note) card.createDiv({ text: mark.note });
            if (mark.tags.length) card.createEl('small', { text: mark.tags.join(' · ') });
            const row = line(card);
            if (mark.receipt) {
                const receipt = mark.receipt;
                row.createSpan({ text: label(mark.decision || 'linked') });
                action(row, 'source', () => {
                    const bridge = editorialist(this.app);
                    if (bridge) void bridge.open(receipt, this.item(mark)).catch(report);
                    else new Notice(label('install'));
                });
            } else {
                if (mark.kind === 'reference') action(row, 'jumpLink', () => {
                    const link = mark.note.replace(/^\[\[|\]\]$/g, '').split('|')[0];
                    if (this.app.metadataCache.getFirstLinkpathDest(link.split('#')[0], mark.path)) void this.app.workspace.openLinkText(link, mark.path, true);
                    else new Notice(label('unavailable'));
                });
                action(row, mark.resolved ? 'reopen' : 'resolve', () => {
                    void this.update(marks => {
                        const entry = marks.find(m => m.id === mark.id);
                        if (entry) entry.resolved = !entry.resolved;
                    }).catch(report);
                });
                action(row, 'revise', () => this.edit(mark));
                const entries: Array<[string, string, () => void]> = [];
                if (mark.quote) entries.push(['newLocation', 'link', () => {
                    this.attaching = mark.id;
                    this.host.panel(false);
                    new Notice(label('relink'));
                }]);
                entries.push(['remove', 'trash', () => removeDialog(this.app, () => this.update(marks => {
                    const i = marks.findIndex(m => m.id === mark.id);
                    if (i >= 0) marks.splice(i, 1);
                }))]);
                menu(row, entries);
            }
        }
        const active = el.querySelector<HTMLElement>('.ert-review-card.is-active');
        if (active && this.revealActive) active.scrollIntoView({ block: 'nearest' });
        this.revealActive = false;
    }
}
