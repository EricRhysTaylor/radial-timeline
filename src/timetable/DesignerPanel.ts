import { ButtonComponent, Component, FuzzySuggestModal, Notice, setIcon, type WorkspaceLeaf } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { getActiveBook, getSagaBooks } from '../utils/books';
import { assignSubplotColors, sharedOwnSubplotColors, subplotColorCss } from '../renderer/utils/subplotColors';
import { getConfiguredActCount } from '../utils/acts';
import { setAccessibleLabel } from '../utils/domTooltip';
import { isOpaqueSceneId } from '../utils/sceneIds';
import { ErtModal } from '../ui/ErtModal';
import { MarkerNoteModal } from '../markers/MarkersView';
import { createMarkerId, locatePassage } from '../markers/model';
import { describeError, proseBody } from '../markers/sceneContext';
import { noteClasses, toggleConnection, type Idea, type NoteClass, type Thread } from './designerModel';
import { designerNotes, indexDesigner, type Entry } from './designerIndex';
import { continuityFile, type Note } from './DesignerStore';
import type { BookProfile } from '../types/settings';

interface Session {
    open: boolean;
    strip: boolean;
    matrix: boolean;
    filter: string;
    selected?: string;
    query: string;
    draft: string;
    pick?: string;
    scroll: Map<string, number>;
    returnTo?: { book?: string; top: number };
}
const sessions = new WeakMap<WorkspaceLeaf | HTMLElement, Session>();
const msg = (key: string) => t('designer.' + key);
const bookName = (b: BookProfile) => b.title.trim() || b.sourceFolder;
const actName = (n: number) => msg('act') + ' ' + n;

function button(el: HTMLElement, label: string, click: () => void, icon?: string, active?: boolean) {
    const b = el.createEl('button', { attr: { type: 'button' } });
    if (icon) setIcon(b.createSpan(), icon);
    b.createSpan({ text: label });
    if (active !== undefined) b.setAttr('aria-pressed', String(active));
    b.onclick = click;
    return b;
}
function pick(el: HTMLElement, label: string, choices: [string,string][], value: string, change?: (id: string) => void) {
    const s = setAccessibleLabel(el.createEl('select'), label);
    for (const [id,name] of choices) s.createEl('option', { value: id, text: name });
    s.value = value;
    if (change) s.onchange = () => change(s.value);
    return s;
}
function attempt(action: () => Promise<unknown>) {
    void action().catch(e => new Notice(describeError(e), 8000));
}
class NotePicker extends FuzzySuggestModal<Note> {
    constructor(plugin: RadialTimelinePlugin, private notes: Note[], private books: BookProfile[], private chosen: (n: Note) => void) {
        super(plugin.app);
        this.setPlaceholder(msg('notes'));
    }
    getItems() { return this.notes; }
    getItemText(n: Note) {
        const b = this.books.find(b => b.id === n.book);
        return (b ? bookName(b) + ' · ' : '') + n.file.basename + ' · ' + msg(n.kind.toLowerCase());
    }
    onChooseItem(item: Note) { this.chosen(item); }
}
class MoveDialog extends ErtModal {
    constructor(private plugin: RadialTimelinePlugin, private note: Note, private book: string, private path: string) { super(plugin.app); }
    onOpen() {
        this.applyShell({ size: 'sm' });
        this.mountHeader({ title: msg('place') });
        const folder = this.path.slice(0, this.path.lastIndexOf('/'));
        const body = this.createBody('ert-designer-move');
        const details = body.createEl('dl');
        details.createEl('dt', { text: msg('moveNote') });
        details.createEl('dd', { text: this.note.file.basename });
        details.createEl('dt', { text: msg('moveTo') });
        const target = details.createEl('dd');
        const title = target.createDiv({ cls: 'ert-designer-move-folder' });
        setIcon(title.createSpan({ attr: { 'aria-hidden': 'true' } }), 'folder');
        title.createEl('strong', { text: folder.slice(folder.lastIndexOf('/') + 1) });
        target.createEl('small', { text: this.path });
        body.createDiv({ cls: 'ert-designer-move-hint', text: msg('movePreserved') });
        const actions = this.mountActions();
        button(actions, msg('cancel'), () => this.close());
        const confirm = new ButtonComponent(actions).setButtonText(msg('confirm')).setCta();
        confirm.onClick(() => attempt(async () => {
            confirm.setDisabled(true);
            try { await this.plugin.designerStore.move(this.note, this.book, this.path); this.close(); }
            finally { confirm.setDisabled(false); }
        }));
    }
}

/** A transient Timetable companion. Bases continues to own the rows, filters and layout. */
export class DesignerPanel extends Component {
    private state: Session;
    private host!: HTMLElement;
    private body!: HTMLElement;
    private books: BookProfile[] = [];
    private notes: Note[] = [];
    private index!: ReturnType<typeof indexDesigner>;
    private ideas: Idea[] = [];
    private book = '';
    private epoch = 0;
    private timer?: number;
    private draftFocused = false;
    private get store() { return this.plugin.designerStore; }
    constructor(private plugin: RadialTimelinePlugin, private root: HTMLElement, private layout: 'outline'|'panels'|'table',
        private shown: string | undefined, private editing: () => boolean) {
        super();
        const leaf = plugin.app.workspace.getLeavesOfType('bases').find(l => l.view.containerEl.contains(root)) ?? root;
        this.state = sessions.get(leaf) ?? { open: false, strip: true, matrix: false, filter: 'all', query: '', draft: '', scroll: new Map() };
        sessions.set(leaf, this.state);
    }
    mount(toolbar: HTMLElement) {
        const state = this.state;
        const toggle = button(toolbar, msg('title'), () => {
            if (this.editing()) return;
            state.open = !state.open;
            toggle.setAttr('aria-pressed', String(state.open));
            const scroller = this.root.parentElement;
            if (state.open) {
                // The toolbar sticks while the manuscript scrolls. Bring the new controls into view.
                state.returnTo = { book: this.shown, top: scroller?.scrollTop ?? 0 };
                if (scroller) scroller.scrollTop = 0;
                this.host.show();
                void this.refresh();
            } else {
                state.pick = undefined;
                const restore = state.returnTo;
                const atTop = scroller && scroller.scrollTop < 1;
                this.host.hide();
                if (atTop && restore && restore.book === this.shown) scroller.scrollTop = restore.top;
                state.returnTo = undefined;
            }
        }, 'library-big', state.open);
        toggle.addClass('ert-designer-toggle');
        this.host = this.root.createDiv({ cls: 'ert-designer' });
        this.host.toggle(state.open);
        this.host.onclick = e => e.stopPropagation();
        this.host.onkeydown = e => e.stopPropagation();
        this.registerDomEvent(this.host, 'focusin', e => { this.draftFocused = Boolean((e.target as Node | null)?.instanceOf(HTMLInputElement)); });
        this.registerDomEvent(this.host, 'focusout', () => { this.draftFocused = false; });
        this.register(this.store.subscribe(() => this.schedule()));
        this.register(this.plugin.markerStore.subscribe(() => this.schedule()));
        this.registerEvent(this.plugin.app.vault.on('modify', file => {
            if (file.path === continuityFile) this.schedule();
        }));
        this.registerEvent(this.plugin.app.metadataCache.on('changed', () => this.schedule()));
        this.registerDomEvent(this.root, 'click', e => {
            const target = e.target as Node | null;
            if (!state.open || !target?.instanceOf(Element)) return;
            const path = target.closest<HTMLElement>('[data-path]')?.dataset.path;
            const note = path && this.notes.find(n => n.file.path === path);
            if (!note) return;
            if (state.pick) {
                e.preventDefault();
                e.stopImmediatePropagation();
            }
            this.choose(note);
        }, { capture: true });
        if (state.open) void this.refresh();
    }
    onunload() {
        ++this.epoch;
        window.clearTimeout(this.timer);
    }
    private schedule() {
        if (!this.state.open) return;
        window.clearTimeout(this.timer);
        this.timer = window.setTimeout(() => { if (!this.draftFocused) void this.refresh(); }, 120);
    }
    private async refresh() {
        const stamp = ++this.epoch;
        try {
            const { data, ideas } = await this.store.load();
            if (stamp !== this.epoch || !this.state.open) return;
            const { settings } = this.plugin;
            const active = settings.books.find(b => b.id === this.shown) ?? getActiveBook(settings);
            const saga = getSagaBooks(settings);
            if (active && !saga.some(b => b.id === active.id)) {
                this.host.setText(msg('excluded'));
                this.notes = [];
                return;
            }
            this.books = saga;
            if (!active || !this.books.length) { this.host.setText(msg('folder')); return; }
            this.book = active.id;
            this.ideas = ideas;
            this.notes = designerNotes(this.plugin, this.books);
            const markers = this.plugin.markerStore.list().filter(m => this.books.some(b => b.sourceFolder === m.bookFolder));
            this.index = indexDesigner(this.notes, markers, data);
            if (this.state.pick && !this.index.rows.has(this.state.pick)) this.state.pick = undefined;
            this.draw();
            const top = this.state.scroll.get(this.book);
            if (top !== undefined && this.root.parentElement) {
                this.root.parentElement.scrollTop = top;
                this.state.scroll.delete(this.book);
            }
        } catch (e) {
            if (stamp === this.epoch) this.host.setText(describeError(e));
        }
    }
    private get choices(): [string,string][] { return this.books.map(b => [b.id, bookName(b)]); }
    private choose(note: Note) {
        if (this.state.pick) {
            const entry = this.index.rows.get(this.state.pick);
            if (entry && !entry.targets.includes(note)) this.connect(entry, note);
            return;
        }
        this.state.selected = [...this.index.rows.values()].find(e => e.note === note)?.key;
        this.draw();
    }
    private select(key: string) {
        this.state.selected = key;
        this.state.pick = undefined;
        this.draw();
    }
    private switchBook(id: string) {
        if (this.editing()) return;
        const parent = this.root.parentElement;
        if (parent) this.state.scroll.set(this.book, parent.scrollTop);
        this.state.matrix = false;
        if (id === this.shown) { this.draw(); return; }
        attempt(() => this.plugin.selectTimetableBook(id, this.root, this.layout, this.shown));
    }
    private draw() {
        const s = this.state;
        const multi = this.books.length > 1;
        const threads = this.index.threads;
        const groups = {
            all: threads, saved: threads.filter(e => e.thread.tracking === 'off'),
            open: threads.filter(e => e.thread.tracking === 'open'), resolved: threads.filter(e => e.thread.tracking === 'resolved'),
        };
        this.host.empty();
        const grid = this.host.createDiv({ cls: 'ert-designer-grid' });
        grid.toggleClass('is-compact', !s.matrix && (!multi || !s.strip));
        const left = grid.createDiv();
        if (multi && s.strip) {
            const strip = left.createDiv({ cls: 'ert-designer-strip' });
            strip.onscroll = () => this.syncColumns(strip);
            const title = strip.createDiv();
            title.createEl('small', { text: t('designer.count', { count: this.books.length }) });
            const prefix = bookName(this.books[0]).split(' — ')[0];
            const shared = prefix && this.books.every(b => bookName(b).startsWith(prefix + ' — ')) ? prefix : '';
            title.createEl('strong', { text: shared || msg('saga') });
            const palette = assignSubplotColors([...new Set(this.notes.flatMap(n => n.plots))], sharedOwnSubplotColors(this.books));
            title.createSpan({ text: msg('open') + ' ' + groups.open.length + ' · ' + msg('resolved') + ' ' + groups.resolved.length });
            for (const [i, book] of this.books.entries()) {
                const label = shared ? bookName(book).slice(shared.length + 3) : bookName(book);
                const b = button(strip, label, () => this.switchBook(book.id), undefined, book.id === this.book);
                if (!shared) b.prepend(b.createEl('small', { text: t('designer.volume', { number: i + 1 }) }));
                setAccessibleLabel(b, bookName(book));
                const entries = this.notes.filter(n => n.book === book.id && n.kind !== 'Marker');
                const ring = b.createDiv({ cls: 'ert-designer-ring' });
                const colors = entries.map(n => {
                    const color = palette.get(n.plots[0]);
                    return color ? subplotColorCss(color) : 'var(--text-muted)';
                });
                const stops = colors.map((color,i) => {
                    const step = 360 / entries.length;
                    return color + ' ' + (i * step) + 'deg ' + ((i+0.94) * step) + 'deg, transparent 0 ' + ((i+1) * step) + 'deg';
                });
                if (stops.length) ring.setCssProps({ '--ert-designer-ring': 'conic-gradient(' + stops.join(',') + ')' });
                ring.createSpan({ text: String(entries.length) });
                b.createEl('small', { text: t('designer.entries', { count: entries.length }) });
            }
        }
        const bar = left.createDiv({ cls: 'ert-designer-bar' });
        if (multi) button(bar, msg(s.strip ? 'hide' : 'show'), () => { s.strip = !s.strip; this.draw(); }, s.strip ? 'chevron-up' : 'chevron-down');
        button(bar, msg(s.matrix ? 'back' : multi ? 'saga' : 'showThreads'), () => { s.matrix = !s.matrix; this.draw(); }, 'list-tree', s.matrix);
        const input = setAccessibleLabel(bar.createEl('input', { attr: { placeholder: msg('idea') }, value: s.draft }), msg('idea'));
        input.oninput = () => { s.draft = input.value; };
        const capture = () => attempt(async () => {
            if (!s.draft.trim() || input.disabled) return;
            input.disabled = true;
            try {
                await this.store.capture(s.draft);
                s.draft = ''; s.pick = undefined; s.matrix = true; s.filter = 'ideas'; s.query = '';
                await this.refresh();
                this.host.querySelector<HTMLInputElement>('.ert-designer-bar input')?.focus();
            } finally { input.disabled = false; }
        });
        input.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); capture(); } };
        button(bar, msg('capture'), capture, 'corner-down-left');
        button(bar, msg('add'), () => new MarkerNoteModal(this.plugin.app, '', async text => {
            s.selected = await this.store.create(this.book, 'Marker', text);
            s.pick = undefined; s.matrix = true; s.filter = 'all'; this.schedule();
        }, msg('add')).open(), 'flag');
        this.body = left.createDiv({ cls: 'ert-designer-body' });
        if (s.pick) {
            this.body.createSpan({ text: msg('chooseLink') });
            button(this.body, msg('cancel'), () => { s.pick = undefined; this.draw(); });
        } else if (s.matrix) {
            const tabs = this.body.createDiv({ cls: 'ert-designer-bar' });
            for (const [filter,list] of Object.entries({ all: groups.all, ideas: this.ideas, saved: groups.saved, open: groups.open, resolved: groups.resolved })) {
                button(tabs, msg(filter) + ' ' + (list.length + (filter === 'all' ? this.ideas.length : 0)), () => { s.filter = filter; this.draw(); }, undefined, s.filter === filter);
            }
            const search = setAccessibleLabel(tabs.createEl('input', { attr: { placeholder: msg('search') }, value: s.query }), msg('search'));
            const list = this.body.createDiv({ cls: 'ert-designer-list' });
            const render = () => {
                list.empty();
                const match = (text: string) => text.toLowerCase().includes(s.query.trim().toLowerCase());
                if (s.filter === 'all' || s.filter === 'ideas') {
                    for (const i of this.ideas.slice().reverse()) if (match(i.text)) button(list, i.text, () => this.select('idea:' + i.id), 'feather', s.selected === 'idea:' + i.id);
                }
                if (s.filter !== 'ideas') {
                    for (const entry of groups[s.filter as keyof typeof groups]) {
                        if (match(entry.title + ' ' + (entry.note?.synopsis ?? ''))) this.matrixRow(list, entry);
                    }
                }
                if (!list.childElementCount) list.createSpan({ text: msg('empty') });
            };
            search.oninput = () => { s.query = search.value; render(); };
            render();
        } else {
            const pending = groups.open.filter(e => this.index.review(e, this.book));
            if (pending.length) this.body.createSpan({ text: msg('here') });
            for (const e of pending) button(this.body, e.title, () => this.select(e.key), 'flag');
        }
        const entry = s.selected && this.index.rows.get(s.selected);
        const idea = this.ideas.find(i => 'idea:' + i.id === s.selected);
        const inspector = grid.createDiv({ cls: 'ert-designer-inspector' });
        button(inspector, msg('notes'), () => this.picker(), 'search');
        if (idea) this.ideaDetail(inspector, idea);
        else if (entry) this.inspect(inspector, entry);
        else inspector.createEl('p', { text: msg('select') });
    }

    private syncColumns(source: HTMLElement) {
        this.host.querySelectorAll<HTMLElement>('.ert-designer-strip').forEach(row => {
            if (row.scrollLeft !== source.scrollLeft) row.scrollLeft = source.scrollLeft;
        });
    }
    private matrixRow(list: HTMLElement, e: Entry) {
        const row = list.createDiv({ cls: 'ert-designer-strip ert-designer-thread' });
        row.onscroll = () => this.syncColumns(row);
        button(row, e.title, () => this.select(e.key), e.plot ? 'git-branch' : 'flag', this.state.selected === e.key);
        for (const b of this.books) {
            const notes = [...new Set([e.source, ...e.targets, e.note].filter((n): n is Note =>
                n?.book === b.id && (n !== e.note || !e.source || n.kind !== 'Marker')))];
            const review = this.index.review(e, b.id);
            const label = review ? msg('reviewLink') : notes.length === 1 && !e.plot ? notes[0].file.basename : String(notes.length);
            if (!notes.length && !review) { row.createSpan(); continue; }
            const cell = button(row, label, () => {
                this.state.selected = e.key;
                if (review) {
                    this.state.pick = e.key;
                    this.switchBook(b.id);
                } else if (notes.length === 1) this.choose(notes[0]);
                else this.picker(notes);
            }, undefined, review);
            cell.addClass('ert-designer-occurrence');
            setAccessibleLabel(cell, bookName(b) + ' · ' + label);
        }
    }
    private picker(notes = this.notes) {
        new NotePicker(this.plugin, notes, this.books, n => this.choose(n)).open();
    }
    private ideaDetail(el: HTMLElement, idea: Idea) {
        el.createEl('p', { text: idea.text });
        const book = pick(el, msg('folder'), this.choices, this.book);
        const kind = pick(el, msg('classLabel'), noteClasses.map(c => [c, msg(c.toLowerCase())]), 'Sketch');
        const label = el.createEl('label');
        const keep = label.createEl('input', { type: 'checkbox' });
        label.createSpan({ text: msg('keep') });
        const develop = button(el, msg('develop'), () => attempt(async () => {
            develop.disabled = true;
            try {
                this.state.selected = await this.store.create(book.value, kind.value as NoteClass, idea.text, idea, keep.checked);
                this.state.filter = 'all';
                this.schedule();
            } finally { develop.disabled = false; }
        }), 'plus');
    }
    private connect(e: Entry, note: Note) {
        const id = note.id;
        if (!id || !isOpaqueSceneId(id) || this.index.ids.get(id) !== note || note === e.note || note === e.source) {
            new Notice(msg('unavailable'));
            return;
        }
        const next = toggleConnection(e.thread, id, e.inherited.includes(note));
        attempt(async () => {
            await this.store.change(e.thread, next);
            this.state.pick = undefined;
            this.schedule();
        });
    }
    private inspect(el: HTMLElement, e: Entry) {
        const s = this.state;
        const { note, marker, thread } = e;
        el.createEl('strong', { text: e.title });
        if (note?.synopsis && note.synopsis !== e.title) el.createEl('p', { text: note.synopsis });
        if (marker) {
            if (marker.note !== e.title && marker.note !== note?.synopsis) el.createEl('p', { text: marker.note });
            const source = e.source;
            if (source) button(el, msg('original') + ' · ' + source.file.basename, () => this.choose(source), 'corner-up-left');
            const anchor = marker.anchor;
            if (anchor) {
                const excerpt = el.createEl('blockquote', { text: anchor.excerpt });
                if (source) {
                    attempt(async () => {
                        const body = proseBody(await this.plugin.app.vault.read(source.file));
                        if (!locatePassage(body, anchor) && excerpt.isConnected) excerpt.createEl('small', { text: msg('missing') });
                    });
                }
            }
        }
        if (e.missing.length) el.createEl('small', { text: msg('unavailable') + ' · ' + e.missing.join(', ') });
        if (marker && e.legacy) {
            const adoption = this.index.adoptions.get(marker.id);
            if (adoption?.complete) el.createEl('p', { text: msg('unavailable') + ' · ' + adoption.id });
            else el.createEl('p', { text: msg('waiting') });
            for (const n of e.targets) button(el, n.file.basename, () => this.choose(n), 'link');
            return;
        }
        if (note) {
            button(el, msg('edit'), () => attempt(() => this.plugin.app.workspace.openLinkText(note.file.path, '', 'tab')), 'file-text');
            if (note.id && (!isOpaqueSceneId(note.id) || this.index.ids.get(note.id) !== note)) {
                el.createEl('p', { text: msg('unavailable') }); return;
            }
            const revise = (kind: NoteClass, act?: number) => attempt(async () => {
                s.selected = await this.store.revise(note, kind, act);
                this.schedule();
            });
            const kinds = el.createDiv({ cls: 'ert-designer-bar' });
            for (const kind of noteClasses) {
                const control = button(kinds, msg(kind.toLowerCase()), () => revise(kind), undefined, note.kind === kind);
                control.disabled = note.kind === kind;
            }
            if (!note.id) { button(el, msg('useId'), () => revise(note.kind)); return; }
            const placement = el.createDiv({ cls: 'ert-designer-bar' });
            const acts = Array.from({ length: getConfiguredActCount(this.plugin.settings) }, (_, i): [string,string] => [String(i+1), actName(i+1)]);
            if (note.act === null) acts.unshift(['', msg('unplaced')]);
            pick(placement, msg('act'), acts, String(note.act ?? ''), value => { if (value) revise(note.kind, Number(value)); });
            if (this.books.length > 1) pick(placement, msg('place'), this.choices, note.book, id => {
                this.draw();
                attempt(async () => {
                    const path = this.store.destination(note, id);
                    new MoveDialog(this.plugin, note, id, path).open();
                });
            });
            if (note.kind === 'Scene' || note.kind === 'Sketch') button(el, msg('detail'), () => {
                new MarkerNoteModal(this.plugin.app, '', async text => {
                    const book = this.books.find(b => b.id === note.book);
                    if (!book || !note.id || this.index.ids.get(note.id) !== note) throw new Error(msg('changed'));
                    const now = new Date().toISOString();
                    await this.plugin.markerStore.capture({ schemaVersion: 1, id: createMarkerId(), bookFolder: book.sourceFolder,
                        sourceSceneId: note.id, note: text, createdAt: now, updatedAt: now, linkedSceneId: null });
                    s.pick = undefined; s.matrix = true; s.filter = 'all'; this.schedule();
                }, t('designer.newDetail', { title: note.file.basename })).open();
            }, 'flag');
        }
        const change = (changes: Partial<Thread>) => attempt(async () => {
            await this.store.change(thread, { ...thread, ...changes });
            s.filter = 'all';
            this.schedule();
        });
        const status = el.createDiv({ cls: 'ert-designer-bar' });
        status.createSpan({ text: msg('tracking') });
        pick(status, msg('tracking'), ['off','open','resolved'].map(key => [key,msg(key)]), thread.tracking,
            value => change({ tracking: value as Thread['tracking'] }));
        if (thread.tracking === 'open' && this.books.length > 1) {
            const review = el.createDiv({ cls: 'ert-designer-bar' });
            review.createSpan({ text: msg('review') });
            pick(review, msg('review'), [['',msg('none')],...this.choices], thread.review ?? '', value => change({ review: value || undefined }));
        }
        button(el, msg('link'), () => {
            s.pick = e.key;
            const book = this.books.find(b => b.id === thread.review);
            if (book && this.index.review(e, book.id)) this.switchBook(book.id);
            else { this.draw(); this.picker(this.notes.filter(n => n !== note && n !== e.source && !e.targets.includes(n))); }
        }, 'link');
        for (const n of [...new Set([...e.targets, ...e.inherited])]) {
            const row = el.createDiv({ cls: 'ert-designer-bar' });
            const b = this.books.find(b => b.id === n.book);
            button(row, (b ? bookName(b) + ' · ' : '') + n.file.basename, () => this.choose(n));
            if (n.id) button(row, msg(e.targets.includes(n) ? 'remove' : 'restore'), () => this.connect(e, n));
        }
        if (note) {
            const mentions = this.index.threads.filter(x => x.source === note || x.targets.includes(note));
            if (mentions.length) el.createEl('small', { text: msg('related') });
            for (const x of mentions) button(el, x.title, () => this.select(x.key), 'git-branch');
        }
    }
}
