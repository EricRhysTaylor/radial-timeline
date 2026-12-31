import { captureDestination } from '../markers/markerFolder';
import { ButtonComponent, Component, FuzzySuggestModal, Notice, setIcon } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { getActiveBook, getSagaBooks } from '../utils/books';
import { assignSubplotColors, paintPalette, sharedOwnSubplotColors, subplotColorCss, type SubplotColor } from '../renderer/utils/subplotColors';
import { getConfiguredActCount } from '../utils/acts';
import { timelineSetup } from '../utils/bookSetup';
import { setAccessibleLabel, setTooltip } from '../utils/domTooltip';
import { isOpaqueSceneId } from '../utils/sceneIds';
import { ErtModal } from '../ui/ErtModal';
import { MarkerNoteModal } from '../markers/MarkersView';
import { createMarkerId } from '../markers/model';
import { SetupChecks, canMoveSetup, openSetupDialog, repairSetup } from './designerSetup';
import { describeError } from '../markers/sceneContext';
import { noteClasses, toggleConnection, type Idea, type NoteClass, type Thread } from './designerModel';
import { bookWheel, characterColors, characterFocus, focusColors, threadFocus, wheelIndex, wheelLocator, type CharacterFocus, type CharacterRole, type WheelFocus, type WheelRole } from './designerWheel';
import { designerCharacters, designerGroups, designerNotes, indexDesigner, relatedCharacters, type DesignerCharacter, type AppearanceRole, type Entry } from './designerIndex';
import { stripFrontmatter } from '../utils/frontmatterDocument';
import { continuityFile, type Note } from './DesignerStore';
import type { BookProfile } from '../types/settings';

import { designerSession, type Session } from './designerSession';
import { BookDesignerModal } from '../modals/BookDesignerModal';
import { OnboardingModal } from '../modals/OnboardingModal';

const msg = (key: string) => t('designer.' + key);
const bookName = (b: BookProfile) => b.title.trim() || b.sourceFolder;
const actName = (n: number) => msg('act') + ' ' + n;

function button(el: HTMLElement, label: string, click: () => void, icon?: string, active?: boolean) {
    const b = el.createEl('button', { attr: { type: 'button' } });
    if (icon) setIcon(b.createSpan({ cls: 'ert-designer-button-icon' }), icon);
    b.createSpan({ text: label });
    if (active !== undefined) b.setAttr('aria-pressed', String(active));
    b.onclick = click;
    return b;
}
function tool(el: HTMLElement, icon: string, label: string, click: () => void) {
    const control = el.createEl('button', { attr: { type: 'button' } });
    setIcon(control, icon);
    setAccessibleLabel(control, label);
    setTooltip(control, label);
    control.onclick = click;
    return control;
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
class NotePicker<T extends Note | DesignerCharacter = Note> extends FuzzySuggestModal<T> {
    constructor(plugin: RadialTimelinePlugin, private notes: T[], private books: BookProfile[], private chosen: (n: T, shift: boolean) => void, placeholder = msg('notes')) {
        super(plugin.app);
        this.setPlaceholder(placeholder);
    }
    getItems() { return this.notes; }
    getItemText(n: T) {
        if ('key' in n) return n.name + ' · ' + msg('character');
        const b = this.books.find(b => b.id === n.book);
        return (b ? bookName(b) + ' · ' : '') + n.file.basename + ' · ' + msg(n.kind.toLowerCase());
    }
    onChooseItem(item: T, event: MouseEvent | KeyboardEvent) { this.chosen(item, event.shiftKey); }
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
    private refreshOnBlur = false;
    private watchingBlur = false;
    private castFocus?: CharacterFocus;
    private people?: Map<string, DesignerCharacter>;
    private characters() {
        return this.people ??= designerCharacters(this.notes, (path, source) =>
            this.plugin.app.metadataCache.getFirstLinkpathDest(path, source)?.path, this.plugin.settings);
    }
    private palette = new Map<string, SubplotColor>();
    private checks = new SetupChecks();
    private searching = false;
    private get store() { return this.plugin.designerStore; }
    constructor(private plugin: RadialTimelinePlugin, private root: HTMLElement, private layout: 'outline'|'panels'|'table',
        private shown: string | undefined, private editing: () => boolean) {
        super();
        const leaf = plugin.app.workspace.getLeavesOfType('bases').find(l => l.view.containerEl.contains(root)) ?? root;
        this.state = designerSession(leaf);
    }
    mount(toolbar: HTMLElement) {
        const state = this.state;
        const toggle = button(toolbar, msg('title'), () => {
            if (this.editing()) return;
            state.open = !state.open;
            this.host.toggleClass('is-open', state.open);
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
                state.composing = state.focusIdea = false;
                this.searching = false;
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
        this.host.toggleClass('is-open', state.open);
        this.host.onclick = e => e.stopPropagation();
        this.host.tabIndex = -1;
        this.host.onkeydown = e => {
            e.stopPropagation();
            if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || state.pick || !state.selected) return;
            const target = e.target as Node | null;
            if (target?.instanceOf(Element) && target.closest('input, textarea, select, [contenteditable]')) return;
            this.select(undefined);
        };
        this.register(this.store.subscribe(() => this.schedule()));
        this.register(this.plugin.markerStore.subscribe(() => this.schedule()));
        this.registerEvent(this.plugin.app.vault.on('modify', file => {
            if (file.path === continuityFile) this.schedule();
        }));
        this.registerEvent(this.plugin.app.metadataCache.on('deleted', () => this.schedule()));
        this.registerEvent(this.plugin.app.metadataCache.on('changed', () => this.schedule()));
        this.registerDomEvent(this.root, 'click', (e: MouseEvent) => {
            const target = e.target as Node | null;
            if (!state.open || !target?.instanceOf(Element)) return;
            const character = target.closest<HTMLElement>('[data-ert-character]')?.dataset.ertCharacter;
            if (character && !state.pick && this.books.length > 1) {
                if (e.metaKey || e.ctrlKey || e.altKey || this.editing()) return;
                if (e.shiftKey && !this.castFocus) return;
                const key = 'character:' + character;
                if (this.characters().has(key)) {
                    // The enclosing panel or table row would open a scene and hide the wheels.
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    this.selectCharacter(key, e.shiftKey);
                    if (this.root.parentElement) this.root.parentElement.scrollTop = 0;
                    return;
                }
            }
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
        // Bases rebuilds the toolbar when saving the inbox changes the vault.
        const input = this.host?.querySelector('.ert-designer-actions input');
        if (input && input.ownerDocument.activeElement === input) this.state.focusIdea = true;
        ++this.epoch;
        window.clearTimeout(this.timer);
    }
    private schedule() {
        if (!this.state.open) return;
        window.clearTimeout(this.timer);
        this.timer = window.setTimeout(() => {
            const active = this.host.ownerDocument.activeElement;
            if (!active?.instanceOf(HTMLInputElement) || !this.host.contains(active)) {
                void this.refresh();
                return;
            }
            // Never redraw under the author's typing. Catch up once focus leaves the Designer: a redraw while
            // focus moves to one of its buttons would remove that button mid-click.
            this.refreshOnBlur = true;
            if (this.watchingBlur) return;
            this.watchingBlur = true;
            this.registerDomEvent(this.host, 'focusout', (event: FocusEvent) => {
                const next = event.relatedTarget as Node | null;
                if (this.refreshOnBlur && !(next && this.host.contains(next))) this.schedule();
            });
        }, 120);
    }
    private async refresh() {
        const stamp = ++this.epoch;
        this.refreshOnBlur = false;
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
            this.people = undefined;
            const markers = this.plugin.markerStore.list().filter(m => this.books.some(b => b.sourceFolder === m.bookFolder));
            this.index = indexDesigner(this.notes, markers, data);
            if (this.state.pick) {
                const picked = this.index.rows.get(this.state.pick);
                if (!picked || picked.copies || (this.state.reviewBook && !this.index.review(picked, this.state.reviewBook))) {
                    this.state.pick = undefined;
                }
            }
            this.draw();
            if (this.state.focusIdea) {
                this.state.focusIdea = false;
                this.host.querySelector<HTMLInputElement>('.ert-designer-actions input')?.focus();
            }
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
    private choose(chosen: Note) {
        // A picker keeps the notes it opened with; a refresh since then rebuilt them.
        const note = this.notes.find(n => n.file.path === chosen.file.path);
        if (!note) { new Notice(msg('changed')); return; }
        if (this.state.pick) {
            const entry = this.index.rows.get(this.state.pick);
            if (entry && !entry.targets.includes(note)) this.connect(entry, note);
            return;
        }
        this.state.selected = [...this.index.rows.values()].find(e => e.note === note || e.copies?.includes(note))?.key;
        this.draw();
    }
    private selectCharacter(key: string, shift: boolean) {
        const focus = this.castFocus;
        if (shift && focus) {
            const single = key === focus.first.key || key === focus.second?.key;
            this.select(focus.first.key, single ? undefined : key);
        } else {
            this.select(key === focus?.first.key && !focus.second ? undefined : key);
        }
    }
    private select(key: string | undefined, compare?: string) {
        this.state.selected = key;
        this.state.compare = compare;
        this.state.pick = undefined;
        this.draw();
        this.host.focus({ preventScroll: true });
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
        if (!s.pick) s.reviewBook = undefined;
        const multi = this.books.length > 1;
        const groups = designerGroups(this.index.threads, this.ideas);
        this.host.empty();
        const grid = this.host.createDiv({ cls: 'ert-designer-grid' });
        grid.toggleClass('is-compact', !s.matrix && !multi);
        const left = grid.createDiv();
        const entry = s.selected ? this.index.rows.get(s.selected) : undefined;
        const person = multi && s.selected?.startsWith('character:') ? this.characters().get(s.selected) : undefined;
        const second = person && s.compare ? this.characters().get(s.compare) : undefined;
        if (!second) s.compare = undefined;
        this.castFocus = person ? characterFocus(person, second) : undefined;
        this.controls(left, multi, groups);
        if (multi) {
            const strip = left.createDiv({ cls: 'ert-designer-strip' });
            strip.onscroll = () => this.syncColumns(strip);
            const title = strip.createDiv();
            title.createEl('small', { text: t('designer.count', { count: this.books.length }) });
            const prefix = bookName(this.books[0]).split(' — ')[0];
            const shared = prefix && this.books.every(b => bookName(b).startsWith(prefix + ' — ')) ? prefix : '';
            title.createEl('strong', { text: shared || msg('saga') });
            // Every book of the saga side by side: the active book's palette, as on the saga timeline.
            const palette = timelineSetup(this.plugin.settings).subplotColors;
            paintPalette(this.host, palette);
            this.palette = assignSubplotColors([...new Set(this.notes.flatMap(n => n.plots))], sharedOwnSubplotColors(this.books), palette);
            let focus: WheelFocus | undefined = this.castFocus;
            if (entry && this.index.threads.includes(entry)) {
                focus = threadFocus(entry, entry.plot ? [] : this.index.trail(entry).appearances, this.palette);
            }
            for (const [i, book] of this.books.entries()) {
                const label = shared ? bookName(book).slice(shared.length + 3) : bookName(book);
                const b = button(strip, label, () => this.switchBook(book.id), undefined, book.id === this.book);
                if (!shared) b.prepend(b.createEl('small', { text: t('designer.volume', { number: i + 1 }) }));
                this.drawWheel(b, book, this.notes.filter(n => n.book === book.id && n.kind !== 'Marker'), focus);
            }
        }
        this.body = left.createDiv({ cls: 'ert-designer-body' });
        if (s.pick) {
            this.body.createSpan({ text: msg('chooseLink') });
            button(this.body, msg('cancel'), () => { s.pick = undefined; this.draw(); });
        } else if (s.matrix) {
            this.body.createDiv({ cls: 'ert-designer-list' });
            this.renderList(groups);
        } else {
            if (!this.notes.some(n => n.book === this.book && n.kind !== 'Marker')) {
                const begin = this.body.createDiv({ cls:'ert-designer-begin' });
                begin.createEl('strong',{ text:t('sceneBuilder.begin') });
                const book = this.book;
                for (const kind of ['Sketch','Scene'] as const) {
                    const label = t('sceneBuilder.add' + kind);
                    button(begin,label,() => new MarkerNoteModal(this.plugin.app,'',async title => {
                        s.selected = await this.store.create(book,kind,title);
                        this.schedule();
                    },label,{ label:t('sceneBuilder.working'), submit:label }).open(),kind === 'Sketch' ? 'feather' : 'file-plus');
                }
                button(begin,t('sceneBuilder.build'),() => new BookDesignerModal(this.plugin.app,this.plugin,book).open(),'chart-pie');
                button(begin,t('sceneBuilder.import'),() => new OnboardingModal(this.plugin.app,this.plugin).open(),'import');
            }
            for (const e of this.index.threads) {
                if (e.copies?.some(n => n.book === this.book)) {
                    button(this.body, msg('chooseCopy') + ' · ' + e.title, () => this.select(e.key), 'files');
                }
            }
            const pending = this.index.threads.filter(e => this.index.review(e, this.book));
            if (pending.length) this.body.createSpan({ text: msg('here') });
            for (const e of pending) button(this.body, e.title, () => this.select(e.key), 'flag');
        }
        const idea = this.ideas.find(i => 'idea:' + i.id === s.selected);
        const inspector = grid.createDiv({ cls: 'ert-designer-inspector' });
        const browse = multi && !s.pick;
        button(inspector, msg(browse ? 'noteOrCharacter' : 'notes'), () => this.picker(), 'search');
        if (this.castFocus) this.inspectCharacters(inspector, this.castFocus);
        else if (idea) this.ideaDetail(inspector, idea);
        else if (entry) this.inspect(inspector, entry);
        else inspector.createEl('p', { text: msg('select') });
    }

    private castLabels(focus: CharacterFocus): Map<CharacterRole, string> {
        return focus.second ? new Map<CharacterRole, string>([
            ['first', t('designer.only', { name: focus.first.name })],
            ['second', t('designer.only', { name: focus.second.name })],
            ['together', msg('together')]
        ]) : new Map<CharacterRole, string>([['pov', msg('pov')], ['cast', msg('cast')]]);
    }

    private inspectCharacters(el: HTMLElement, focus: CharacterFocus) {
        el.createEl('strong', { text: focus.title });
        const counts = new Map<WheelRole, number>();
        for (const role of focus.hits.values()) counts.set(role, (counts.get(role) ?? 0) + 1);
        for (const [role, label] of this.castLabels(focus)) {
            const row = el.createDiv({ cls: 'ert-wheel-key' });
            row.setCssProps({ '--ert-wheel-key': characterColors[role] });
            row.createSpan({ text: label });
            row.createSpan({ text: String(counts.get(role) ?? 0) });
        }
        if (!focus.second) el.createEl('small', { text: msg('compareHint') });
        el.createEl('small', { text: msg('clearFocus') });
    }

    private drawWheel(b: HTMLButtonElement, book: BookProfile, entries: Note[], focus?: WheelFocus) {
        const ring = b.createDiv({ cls: 'ert-designer-ring' });
        const center = ring.createSpan({ text: String(entries.length) });
        const total = t('designer.entries', { count: entries.length });
        const caption = b.createEl('small', { text: total });
        const wheel = bookWheel(entries.map(n => n.plots[0]), this.palette, focus && focusColors(entries, focus));
        const unassigned = msg('noSubplot');
        const key = wheel.shares.map(({ plot, count }) => (plot ?? unassigned) + ' · ' + count).join('\n');
        if (focus) this.describeFocus(b, caption, book, entries, focus);
        else setAccessibleLabel(b, [bookName(book), total, key].filter(Boolean).join(' · '));
        if (!entries.length) return;

        const paint = (fill: string) => ring.setCssProps({ '--ert-designer-ring': fill });
        paint(wheel.manuscript);
        if (!focus) setTooltip(b, msg('byScene'));
        let last = -1, lastWidth = 0;
        const clearLocator = () => {
            last = -1;
            ring.removeClass('ert-designer-locating');
            center.textContent = String(entries.length);
        };
        ring.onpointerleave = clearLocator;
        center.onpointerenter = event => {
            if (event.pointerType === 'touch') return;
            clearLocator();
            paint(wheel.summary);
            // Anchor to the outer rim so the key never obscures the preview.
            setTooltip(ring, msg('byPlot') + '\n\n' + key);
        };
        center.onpointerleave = () => paint(wheel.manuscript);

        // Resolve the entry by angle so even contiguous slices of the same color can be read.
        const identify = (event: PointerEvent) => {
            if (event.target !== ring || event.pointerType === 'touch') return;
            const box = ring.getBoundingClientRect();
            const index = wheelIndex(event.clientX - box.left - box.width / 2,
                event.clientY - box.top - box.height / 2, entries.length);
            if (last === index && lastWidth === box.width) return;
            last = index;
            lastWidth = box.width;
            const locator = wheelLocator(box.width, entries.length);
            if (locator.opacity > 0) {
                ring.setCssProps({
                    '--ert-designer-angle': ((index + 0.5) * 360 / entries.length) + 'deg',
                    '--ert-locator-width': locator.degrees + 'deg',
                    '--ert-locator-opacity': String(locator.opacity),
                });
                ring.addClass('ert-designer-locating');
                center.textContent = String(index + 1);
            } else {
                ring.removeClass('ert-designer-locating');
                center.textContent = String(entries.length);
            }
            const note = entries[index];
            const role = focus?.hits.get(note);
            let context: string | undefined;
            if (this.castFocus) {
                const { first, second } = this.castFocus;
                const names: string[] = [];
                for (const person of [first, second]) {
                    if (person?.notes.has(note)) names.push(person.name + (person.pov.has(note) ? ' (' + msg('pov') + ')' : ''));
                }
                context = names.join(' · ') || msg('noAppearances');
            } else if (role === 'match') context = focus?.title;
            else if (role) context = msg(role === 'setup' ? b.dataset.setupStatus ?? role : role);
            setTooltip(ring, note.file.basename + ' · ' + (context ?? note.plots[0] ?? unassigned));
        };
        ring.onpointerover = identify;
        ring.onpointermove = identify;
    }

    private describeFocus(b: HTMLButtonElement, caption: HTMLElement, book: BookProfile,
        entries: Note[], focus: WheelFocus) {
        const counts = new Map<WheelRole, number>();
        for (const note of entries) {
            const role = focus.hits.get(note);
            if (role) counts.set(role, (counts.get(role) ?? 0) + 1);
        }
        if (this.castFocus) {
            const cast = this.castFocus;
            const count = (role: CharacterRole) => counts.get(role) ?? 0;
            const pov = count('pov');
            const total = pov + count('cast');
            const summary = cast.second ? t('designer.sharedTotal', { count: count('together') })
                : t('designer.characterTotal', { total, pov });
            const detail = cast.second ? [...this.castLabels(cast)].map(([role, label]) =>
                label + ' · ' + count(role)).join('\n') : summary;
            caption.setText(counts.size ? summary : '—');
            caption.toggleClass('ert-wheel-caption', !!counts.size);
            setAccessibleLabel(b, [bookName(book), t('designer.entries', { count: entries.length }), cast.title, detail].join(' · '));
            setTooltip(b, cast.title + '\n\n' + detail);
            return;
        }
        const marker = focus.marker;
        const missing = marker?.marker && !marker.source && marker.marker.bookFolder === book.sourceFolder;
        const describe = (setup: string) => {
            const parts: string[] = [];
            if (missing) parts.push(msg('setupMissing'));
            for (const [role, count] of counts) {
                if (role === 'match') parts.push(focus.title + ' · ' + count);
                else parts.push(msg(role === 'setup' ? setup : role) + (count > 1 ? ' ×' + count : ''));
            }
            const text = parts.join(' · ');
            caption.setText(text || '—');
            caption.toggleClass('ert-wheel-caption', !!text);
            const description = counts.has('match') ? text : focus.title + ' · ' + (text || msg('noAppearances'));
            setAccessibleLabel(b, [bookName(book), t('designer.entries', { count: entries.length }), description].join(' · '));
            setTooltip(b, description);
        };
        describe('setup');
        if (marker && counts.has('setup')) void this.checks.check(this.plugin.app, marker).then(status => {
            if (status === 'setup' || !b.isConnected) return;
            b.dataset.setupStatus = status;
            b.setCssProps({ '--ert-wheel-setup': 'var(--color-orange)' });
            describe(status);
        });
    }

    private controls(left: HTMLElement, multi: boolean, groups: ReturnType<typeof designerGroups>) {
        const s = this.state;
        const bar = left.createDiv({ cls: 'ert-designer-controls' });
        const views = bar.createDiv({ cls: 'ert-designer-views' });
        for (const matrix of [false, true]) {
            const name = matrix ? multi ? 'saga' : 'showThreads' : 'back';
            button(views, msg(name), () => {
                s.matrix = matrix;
                s.pick = undefined;
                this.draw();
            }, undefined, !s.pick && s.matrix === matrix);
        }
        if (s.pick) return;
        if (s.matrix) {
            const filters = bar.createDiv({ cls: 'ert-designer-filters' });
            const menu = filters.createDiv({ cls: 'ert-designer-filter-menu' });
            setIcon(menu.createSpan({ attr: { 'aria-hidden': 'true' } }), 'list-filter');
            const options: [string,string][] = groups.map(group => [group.key, msg(group.key) + ' (' + group.count + ')']);
            const filter = pick(menu, msg('filter'), options, s.filter, value => {
                s.filter = value;
                this.draw();
                this.host.querySelector<HTMLSelectElement>('.ert-designer-filters select')?.focus();
            });
            setIcon(menu.createSpan({ attr: { 'aria-hidden': 'true' } }), 'chevron-down');
            setTooltip(filter, msg('filter'));
            if (this.searching || s.query) {
                const input = setAccessibleLabel(filters.createEl('input', {
                    type: 'search', attr: { placeholder: msg('search') }, value: s.query,
                }), msg('search'));
                input.oninput = () => { s.query = input.value; this.renderList(groups); };
                const close = () => {
                    s.query = '';
                    this.searching = false;
                    this.draw();
                    this.host.querySelector<HTMLButtonElement>('.ert-designer-filters button')?.focus();
                };
                input.onkeydown = e => { if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); close(); } };
                tool(filters, 'x', msg('closeSearch'), close);
            } else tool(filters, 'search', msg('search'), () => {
                this.searching = true;
                this.draw();
                this.host.querySelector<HTMLInputElement>('.ert-designer-filters input')?.focus();
            });
        }
        const actions = bar.createDiv({ cls: 'ert-designer-actions' });
        if (!s.composing) {
            button(actions, msg(s.draft ? 'resumeIdea' : 'jot'), () => {
                s.composing = true;
                this.draw();
                this.host.querySelector<HTMLInputElement>('.ert-designer-actions input')?.focus();
            }, 'feather');
            button(actions, msg('add'), () => new MarkerNoteModal(this.plugin.app, '', async text => {
                s.selected = await this.store.create(this.book, 'Marker', text);
                s.matrix = true; s.filter = 'all'; s.query = ''; this.schedule();
            }, msg('add')).open(), 'flag');
            return;
        }
        const input = setAccessibleLabel(actions.createEl('input', { attr: { placeholder: msg('idea') }, value: s.draft }), msg('idea'));
        const capture = () => attempt(async () => {
            if (!s.draft.trim() || s.saving) return;
            s.saving = input.readOnly = true;
            try {
                const id = await this.store.capture(s.draft);
                s.selected = 'idea:' + id;
                s.focusIdea = s.composing;
                s.draft = ''; s.matrix = true; s.filter = 'ideas'; s.query = '';
                this.searching = false;
                if (this.host.isConnected) await this.refresh();
            } finally { s.saving = input.readOnly = false; }
        });
        const close = () => {
            s.composing = s.focusIdea = false;
            this.draw();
            this.host.querySelector<HTMLButtonElement>('.ert-designer-actions button')?.focus();
        };
        const save = tool(actions, 'corner-down-left', msg('capture'), capture);
        save.disabled = !s.draft.trim();
        tool(actions, 'x', msg('closeIdea'), close);
        input.oninput = () => { s.draft = input.value; save.disabled = !s.draft.trim(); };
        input.onkeydown = e => {
            if (e.isComposing) return;
            if (e.key === 'Enter') capture();
            if (e.key === 'Escape') close();
        };
    }

    private renderList(groups: ReturnType<typeof designerGroups>) {
        const s = this.state;
        const list = this.body.querySelector<HTMLElement>('.ert-designer-list');
        if (!list) return;
        list.empty();
        const group = groups.find(g => g.key === s.filter) ?? groups[0];
        const query = s.query.trim().toLowerCase();
        for (const idea of group.ideas) {
            if (!idea.text.toLowerCase().includes(query)) continue;
            button(list, idea.text, () => this.select('idea:' + idea.id), 'feather', s.selected === 'idea:' + idea.id);
        }
        for (const e of group.threads) {
            const text = [e.title, e.note?.synopsis, e.marker?.note, e.source?.file.basename,
                ...(e.copies?.map(n => n.file.basename) ?? [])].join(' ');
            if (text.toLowerCase().includes(query)) this.matrixRow(list, e);
        }
        if (!list.childElementCount) list.createSpan({ text: msg(query ? 'noMatches' : 'empty') });
        const header = this.host.querySelector<HTMLElement>('.ert-designer-strip');
        if (header) this.syncColumns(header);
    }

    private syncColumns(source: HTMLElement) {
        this.host.querySelectorAll<HTMLElement>('.ert-designer-strip').forEach(row => {
            if (row.scrollLeft !== source.scrollLeft) row.scrollLeft = source.scrollLeft;
        });
    }
    private matrixRow(list: HTMLElement, e: Entry) {
        const row = list.createDiv({ cls: 'ert-designer-strip ert-designer-thread' });
        row.onscroll = () => this.syncColumns(row);
        const title = e.copies ? msg('chooseCopy') + ' · ' + e.title : e.title;
        const name = button(row, title, () => this.select(this.state.selected === e.key ? undefined : e.key),
            e.copies ? 'files' : e.plot ? 'git-branch' : 'flag', this.state.selected === e.key);
        if (e.copies) name.setCssProps({ '--ert-designer-plot': 'var(--color-orange)' });
        if (e.plot) {
            const color = this.palette.get(e.plot);
            if (color) name.setCssProps({ '--ert-designer-plot': subplotColorCss(color) });
            for (const book of this.books) {
                const notes = e.targets.filter(n => n.book === book.id);
                if (this.index.review(e, book.id)) this.reviewButton(row, e, book);
                else if (notes.length) {
                    const cell = button(row, String(notes.length), () => {
                        this.state.selected = e.key;
                        if (notes.length === 1) this.choose(notes[0]);
                        else this.picker(notes);
                    });
                    cell.addClass('ert-designer-occurrence');
                    setAccessibleLabel(cell, bookName(book) + ' · ' + notes.length);
                } else row.createSpan();
            }
            return;
        }
        const { appearances } = this.index.trail(e);
        const cast = this.castFocus;
        if (cast && (e.marker || e.note?.kind === 'Marker') && appearances.some(({ note }) =>
            note.kind === 'Scene' && cast.first.notes.has(note) && (!cast.second || cast.second.notes.has(note)))) {
            name.setCssProps({ '--ert-designer-plot': cast.second ? characterColors.together : characterColors.pov });
        }
        const cells = this.books.map(book => {
            const roles = new Map<AppearanceRole, Note[]>();
            // Keep a missing setup in its original book.
            if (e.marker && !e.source && e.marker.bookFolder === book.sourceFolder) roles.set('setup', []);
            for (const { note, role } of appearances) {
                if (note.book !== book.id) continue;
                if (!roles.has(role)) roles.set(role, []);
                roles.get(role)?.push(note);
            }
            return { book, roles, review: this.index.review(e, book.id) };
        });
        const occupied = cells.filter(c => c.roles.size || c.review);
        const first = occupied[0];
        const last = occupied[occupied.length - 1];
        let connecting = false;
        for (const cell of cells) {
            const { book, roles, review } = cell;
            const slot = row.createDiv({ cls: 'ert-designer-stop' });
            if (connecting) slot.addClass('has-incoming');
            if (cell === first) connecting = true;
            if (cell === last) connecting = false;
            if (connecting) slot.addClass('has-outgoing');
            for (const [role, notes] of roles) {
                const label = msg(role) + (notes.length > 1 ? ' ×' + notes.length : '');
                const text = notes.length ? notes.map(n => n.file.basename).join(' · ') : msg('missingSetup');
                const control = button(slot, label, () => {
                    if (role === 'setup') this.select(e.key);
                    else if (notes.length === 1) this.choose(notes[0]);
                    else this.picker(notes);
                });
                control.addClass('ert-designer-role', 'is-' + role);
                setAccessibleLabel(control, [bookName(book), label, text].join(' · '));
                setTooltip(control, text);
                if (role === 'setup') void this.checks.check(this.plugin.app, e).then(status => {
                    if (status === 'setup' || !control.isConnected) return;
                    control.addClass('is-unavailable');
                    control.querySelector('span')?.setText(msg(status));
                    setAccessibleLabel(control, [bookName(book), msg(status), text].join(' · '));
                });
            }
            if (review) this.reviewButton(slot, e, book);
        }
    }
    private reviewButton(parent: HTMLElement, e: Entry, book: BookProfile) {
        const cell = button(parent, msg('reviewLink'), () => {
            this.state.selected = e.key;
            this.state.pick = e.key;
            this.state.reviewBook = book.id;
            this.switchBook(book.id);
        }, undefined, true);
        cell.addClass('ert-designer-occurrence');
        setAccessibleLabel(cell, bookName(book) + ' · ' + msg('reviewLink'));
    }
    private picker(notes?: Note[]) {
        if (notes || this.state.pick || this.books.length < 2) {
            new NotePicker(this.plugin, notes ?? this.notes, this.books, n => this.choose(n)).open();
            return;
        }
        const items = [...this.characters().values(), ...this.notes];
        new NotePicker(this.plugin, items, this.books, (item, shift) => {
            if ('key' in item) this.selectCharacter(item.key, shift);
            else this.choose(item);
        }, msg('noteOrCharacter')).open();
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
    private async chooseCopy(el: HTMLElement, key: string, notes: Note[]) {
        const review = await this.store.previewCopies(key, notes).catch(() => undefined);
        if (!el.isConnected) return;
        if (!review) {
            el.createEl('p', { text: msg('copiesChanged') });
            return;
        }
        el.createEl('p', { text: msg('copyHint') });
        const edited = review.copies.filter(c => c.raw !== review.original);
        const suggested = edited.length === 1 ? edited[0] : undefined;
        for (const copy of [...edited, ...review.copies.filter(c => c.raw === review.original)]) {
            const { note, path, raw } = copy;
            const book = this.books.find(b => b.id === note.book);
            const sameTitle = notes.some(n => n !== note && n.book === note.book && n.file.basename === note.file.basename);
            const label = sameTitle || !book ? path : bookName(book) + ' · ' + note.file.basename;
            button(el, label, () => attempt(() => this.plugin.app.workspace.openLinkText(path, '', 'tab')), 'file-text');
            const text = (stripFrontmatter(raw).trim() || note.synopsis).replace(/\s+/g, ' ');
            if (suggested && copy !== suggested) continue;
            if (text) el.createEl('blockquote', { text: text.length > 160 ? text.slice(0, 160) + '…' : text });
            const keep = button(el, msg(suggested ? 'keepEdited' : 'keepCopy'), () => attempt(async () => {
                el.querySelectorAll('button').forEach(b => b.disabled = true);
                try {
                    await this.store.keepCopy(review, copy);
                } finally {
                    el.querySelectorAll('button').forEach(b => b.disabled = false);
                }
            }), 'check');
            if (suggested) keep.addClass('ert-designer-keep');
        }
    }

    private inspect(el: HTMLElement, e: Entry) {
        const s = this.state;
        const { note, marker, thread } = e;
        const trail = e.plot ? undefined : this.index.trail(e);
        el.createEl('strong', { text: e.title });
        if (e.copies) {
            void this.chooseCopy(el, e.key, e.copies);
            return;
        }
        if (note?.synopsis && note.synopsis !== e.title) el.createEl('p', { text: note.synopsis });
        if (trail && (marker || note?.kind === 'Marker')) {
            const names = relatedCharacters(trail.appearances, this.characters().values()).map(person => person.name);
            if (names.length) el.createEl('small', { text: t('designer.inScenes', { names: names.join(', ') }) });
        }
        if (marker) {
            if (marker.note !== e.title && marker.note !== note?.synopsis) el.createEl('p', { text: marker.note });
            const source = e.source;
            if (source) {
                const origin = this.books.find(b => b.id === source.book);
                button(el, [msg('setup'), origin && bookName(origin), source.file.basename].filter(Boolean).join(' · '),
                    () => this.choose(source), 'corner-up-left');
            }
            if (marker.anchor) el.createEl('blockquote', { text: marker.anchor.excerpt });
            const repair = el.createDiv({ cls: 'ert-designer-repair' });
            void this.checks.check(this.plugin.app, e).then(status => {
                if (status === 'setup' || !repair.isConnected) return;
                if (status === 'setupUnreadable') { repair.createEl('small', { text: msg('cannotRead') }); return; }
                repair.createEl('small', { text: msg(source ? 'missing' : 'missingSetup') });
                const actions = repair.createDiv({ cls: 'ert-designer-bar' });
                const open = (n: Note) => attempt(() => openSetupDialog(this.plugin, e, n));
                if (source) button(actions, msg('reanchor'), () => open(source));
                button(actions, msg('moveSetup'), () => {
                    const scenes = this.notes.filter(n => canMoveSetup(e, n) && n.id && this.index.ids.get(n.id) === n);
                    if (!scenes.length) { new Notice(msg('noScene')); return; }
                    new NotePicker(this.plugin, scenes, this.books, open).open();
                });
                if (source) button(actions, msg('keepScene'), () => attempt(() => repairSetup(this.plugin, e, source)));
            });
        }
        const missing = e.missing.filter(id => id !== marker?.sourceSceneId);
        if (missing.length) el.createEl('small', { text: msg('unavailable') + ' · ' + missing.join(', ') });
        if (marker && e.legacy) {
            const adoption = this.index.adoptions.get(marker.id);
            if (adoption?.complete) el.createEl('p', { text: msg('missingMarkerNote') });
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
            const acts = Array.from({ length: getConfiguredActCount(this.plugin.settings, note.book) }, (_, i): [string,string] => [String(i+1), actName(i+1)]);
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
                    await this.plugin.markerStore.capture({ schemaVersion: 1, id: createMarkerId(), ...captureDestination(this.plugin, book.id), bookFolder: book.sourceFolder,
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
            value => change(this.index.track(e, value as Thread['tracking'])));
        if (thread.tracking === 'resolved' && trail) {
            if (thread.payoff && !trail.payoff) el.createEl('small', { text: msg('missingPayoff') });
            if (trail.candidates.length) {
                const row = el.createDiv({ cls: 'ert-designer-bar' });
                row.createSpan({ text: msg('payoff') });
                const scenes: [string, string][] = [['',msg('noPayoff')]];
                for (const scene of trail.candidates) {
                    const book = this.books.find(b => b.id === scene.book);
                    if (scene.id && book) scenes.push([scene.id, bookName(book) + ' · ' + scene.file.basename]);
                }
                pick(row, msg('payoff'), scenes, trail.payoff?.id ?? '', value => change({ payoff: value || null }));
            }
        }
        if (thread.tracking === 'open' && this.books.length > 1) {
            const review = el.createDiv({ cls: 'ert-designer-bar' });
            review.createSpan({ text: msg('review') });
            pick(review, msg('review'), [['',msg('none')],...this.choices], thread.review ?? '', value => change({ review: value || undefined }));
        }
        button(el, msg('link'), () => {
            s.pick = e.key;
            const book = this.books.find(b => b.id === thread.review);
            if (book && this.index.review(e, book.id)) {
                s.reviewBook = book.id;
                this.switchBook(book.id);
            }
            else { this.draw(); this.picker(this.notes.filter(n => n !== note && n !== e.source && !e.targets.includes(n))); }
        }, 'link');
        for (const n of [...new Set([...e.targets, ...e.inherited])]) {
            const row = el.createDiv({ cls: 'ert-designer-bar' });
            const b = this.books.find(b => b.id === n.book);
            const role = trail?.appearances.find(a => a.note === n)?.role;
            button(row, [role && msg(role), b && bookName(b), n.file.basename].filter(Boolean).join(' · '), () => this.choose(n));
            if (n.id) button(row, msg(e.targets.includes(n) ? 'remove' : 'restore'), () => this.connect(e, n));
        }
        if (note) {
            const mentions = this.index.threads.filter(x => x.source === note || x.targets.includes(note));
            if (mentions.length) el.createEl('small', { text: msg('related') });
            for (const x of mentions) button(el, x.title, () => this.select(x.key), 'git-branch');
        }
    }
}
