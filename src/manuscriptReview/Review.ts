import { ButtonComponent, Component, Notice, setIcon } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import type { RadialTimelineView } from '../view/TimeLineView';
import { t } from '../i18n';
import { TimelineAuditModal } from '../modals/TimelineAuditModal';
import { renderSavedStructure } from '../oneDrop/structurePanel';
import { drawImportWheel } from '../oneDrop/importWheel';
import { showTimingGaps, timeButton } from '../oneDrop/timeReview';
import { paintPalette } from '../renderer/utils/subplotColors';
import { timelineSetup } from '../utils/bookSetup';
import { getBookMainPlotName } from '../utils/mainPlot';
import { setAccessibleLabel } from '../utils/domTooltip';
import { frontmatterValueToText } from '../utils/frontmatter';
import { whenTextHasClock } from '../utils/whenFormat';
import { mapSharedSceneNoteToTimelineItem } from '../timeline/sharedSceneNotes';
import { getSubplotNamesFromFM } from '../sceneAnalysis/data';
import { clockImpact, reviewText } from './clockImpact';
import { renderTools } from './reviewTools';
import { readFrontmatterText } from '../utils/frontmatterText';
import { durationKey, validDate, validSpan, type Selection } from './duration';
import { contextOf, editing, currentBook, inspect, matches, needsReview, reviewFindings, sameBook, selection, type Inspection, type Row, type Scope } from './inspect';
import { castField, linkFor, revise } from './cast';
import { Sections, inventory, renderCast, sectionPicker, words, type CastScene } from './castPanel';
import { commitReview, preview, restoreTarget, ReviewStore, type Outcome, type Target } from './journal';

const label = (key: string, vars?: Record<string, string | number>) => t('ui.savedReview.' + key, vars);
const active = new WeakMap<RadialTimelinePlugin, Review>();
const saving = new WeakSet<RadialTimelinePlugin>();

/** A temporary workspace in the timeline tab. The original view stays mounted underneath. */
export async function openManuscriptReview(plugin: RadialTimelinePlugin, from?: RadialTimelineView): Promise<void> {
    const book = currentBook(plugin);
    if (!book) { new Notice(label('choose')); return; }
    if (saving.has(plugin)) { new Notice(label('stopped')); return; }
    if (!from) await plugin.getTimelineService().activateView();
    const view = from ?? plugin.getTimelineViews()[0];
    if (!view || !sameBook(plugin, book)) return;
    const previous = active.get(plugin);
    if (previous?.view === view && previous.matchesBook()) return;
    previous?.close();
    const review = new Review(plugin, view, book);
    active.set(plugin, review);
    view.addChild(review);
}

class Review extends Component {
    private root!: HTMLElement;
    private panel!: HTMLElement;
    private events = new Component();
    private store?: ReviewStore;
    private book?: Inspection;
    private busy = false;
    private closed = false;
    private resume = false;
    private cast = new Sections();
    private mode: 'read' | 'preview' | 'undo' = 'read';
    private filter: 'need' | 'all' | 'selected' = 'need';
    private opened?: string;
    private clock = true;
    private hide = false;
    private results?: Outcome;
    private restored = false;
    private dirty = false;
    private lastFocus?: HTMLElement;
    private scroll = 0;
    /** Notes the author unchecked in the open preview. A redraw keeps them. */
    private readonly unchecked = new Set<string>();

    constructor(private plugin: RadialTimelinePlugin, readonly view: RadialTimelineView, private scope: Scope) { super(); }
    matchesBook(): boolean { return !this.closed && sameBook(this.plugin, this.scope); }
    close(): void { if (!this.closed) this.view.removeChild(this); }

    onload(): void {
        const { containerEl, contentEl } = this.view;
        const focus = containerEl.ownerDocument.activeElement;
        if (focus?.instanceOf(HTMLElement)) this.lastFocus = focus;
        this.root = containerEl.createDiv({ cls: 'ert-ui ert-one-drop ert-saved-review' });
        contentEl.addClass('ert-review-time--hidden');
        contentEl.inert = true;
        containerEl.addClass('ert-saved-review-open');
        this.hide = containerEl.clientWidth <= 820;
        this.events = this.addChild(new Component());
        // Obsidian clears these on the main window, also for a review in its own window.
        this.registerInterval(window.setInterval(() => {
            if (!this.closed && !this.matchesBook()) {
                this.close();
                new Notice(label('switched'));
            }
        }, 400));
        const changed = () => {
            if (this.busy || this.closed) return;
            this.dirty = true;
            this.root.querySelector('.ert-saved-review__updates')?.removeClass('ert-review-time--hidden');
        };
        const vault = this.plugin.app.vault;
        this.registerEvent(vault.on('modify', file => {
            if (file.path.startsWith(this.scope.folder + '/')) changed();
        }));
        this.registerEvent(vault.on('rename', (file, old) => {
            if ([file.path, old].some(p => p.startsWith(this.scope.folder + '/'))) changed();
        }));
        this.registerEvent(vault.on('delete', file => { if (file.path.startsWith(this.scope.folder + '/')) changed(); }));
        this.registerEvent(vault.on('create', file => { if (file.path.startsWith(this.scope.folder + '/')) changed(); }));
        void this.reload(true);
    }

    onunload(): void {
        this.closed = true;
        this.view.contentEl.removeClass('ert-review-time--hidden');
        this.view.contentEl.inert = false;
        this.view.containerEl.removeClass('ert-saved-review-open');
        this.root.remove();
        if (active.get(this.plugin) === this) active.delete(this.plugin);
        if (this.lastFocus?.isConnected) this.lastFocus.focus({ preventScroll: true });
    }

    private async reload(first = false): Promise<void> {
        if (this.busy || !this.matchesBook()) return;
        this.busy = true;
        this.root.empty();
        this.root.createDiv({ cls: 'ert-saved-review__message', text: label('checking') });
        try {
            this.book = await inspect(this.plugin, this.scope);
            if (!this.matchesBook()) return;
            try {
                const state = new ReviewStore(this.plugin.app, this.scope);
                state.reconcile(this.book.rows);
                if (first || !this.store) this.resume = state.pending.length > 0;
                this.store = state;
            } catch { this.store = undefined; }
            if (first && !this.book.rows.some(needsReview)) this.filter = 'all';
            this.mode = 'read';
            this.dirty = false;
            this.render();
        } catch {
            this.root.empty();
            this.root.createDiv({ cls: 'ert-saved-review__message', text: label('unavailable') });
            timeButton(this.root, label('back'), () => this.close());
        } finally { this.busy = false; }
    }

    private audit(): void {
        if (!this.matchesBook()) return;
        const refresh = () => { if (this.matchesBook()) void this.reload(); };
        class ReviewAudit extends TimelineAuditModal {
            onClose(): void { super.onClose(); refresh(); }
        }
        new ReviewAudit(this.plugin.app, this.plugin).open();
    }

    private choose(path: string, pick?: Selection): void {
        if (!this.store || !this.matchesBook()) return;
        try {
            const rest = this.store.pending.filter(p => p.path !== path);
            this.store.save(pick ? [...rest, pick] : rest);
            this.results = undefined;
            if (pick && this.filter === 'need') this.filter = 'selected';
            this.render();
            this.panel.querySelector<HTMLElement>('.is-open button')?.focus();
        } catch { new Notice(label('storage')); }
    }

    private render(): void {
        if (!this.book || !this.matchesBook()) return;
        this.removeChild(this.events);
        this.events = this.addChild(new Component());
        this.root.empty();
        const bar = this.root.createDiv({ cls: 'ert-one-drop__bar' });
        const heading = bar.createDiv({ cls: 'ert-saved-review__title' });
        setIcon(heading.createSpan(), 'book-check');
        heading.createSpan({ cls: 'ert-one-drop__title', text: label('title') });
        const tools = bar.createDiv({ cls: 'ert-review-time__tools' });
        for (const clock of [false, true]) {
            timeButton(tools, t(clock ? 'ui.dropTime.chrono' : 'ui.dropTime.narrative'), () => {
                this.clock = clock;
                this.render();
                this.root.querySelector<HTMLElement>('.ert-one-drop__bar [aria-pressed=true]')?.focus();
            }, this.clock === clock);
        }
        if (this.mode === 'read' && !this.resume) {
            const toggle = timeButton(tools, this.hide ? t('ui.dropTime.show') : '', () => {
                this.hide = !this.hide;
                this.render();
                this.root.querySelector<HTMLElement>('.ert-one-drop__bar button:last-child')?.focus();
            });
            if (!this.hide) {
                toggle.createSpan({ cls: 'ert-saved-review__hide-wheel', text: t('ui.dropTime.hide') });
                toggle.createSpan({ cls: 'ert-saved-review__show-review', text: label('showReview') });
            }
        }
        bar.createDiv({ cls: 'ert-one-drop__spacer' });
        bar.createSpan({ cls: 'ert-one-drop__tag', text: label('saved') });
        const body = this.root.createDiv({ cls: 'ert-one-drop__body ert-review-time' });
        body.toggleClass('ert-review-time--solo', this.hide);
        body.toggleClass('ert-saved-review--wheel', !this.hide);
        const stage = body.createDiv({ cls: 'ert-one-drop__stage' });
        this.panel = body.createDiv({ cls: 'ert-one-drop__panel' });
        const foot = this.root.createDiv({ cls: 'ert-one-drop__foot' });
        const { rows, failures } = this.book;
        body.toggleClass('ert-saved-review--preview', this.mode !== 'read' || this.resume);
        if (!this.hide && rows.length) this.draw(stage, body, rows);
        const head = this.panel.createDiv({ cls: 'ert-review-time__head' });
        head.createDiv({ cls: 'ert-one-drop__muted', text: this.scope.folder });
        const title = this.mode === 'read' ? this.plugin.getActiveBook()?.title :
            this.mode === 'undo' ? words('history') : label('preview');
        head.createDiv({ cls: 'ert-saved-review__book', text: title });
        if (this.mode === 'read') {
            head.createDiv({ text: label('coverage', { count: rows.length, dates: rows.filter(r => r.homeWhen).length,
                durations: rows.filter(r => validSpan(r.span)).length }) });
            if (this.cast.tab === 'time') showTimingGaps(head, rows.filter(r => !r.rawWhen).length, rows.filter(r => !r.span).length);
            if (rows.length) head.createDiv({ cls: 'ert-one-drop__muted', text: label('scope') });
        }
        if (failures.length) head.createDiv({ cls: 'ert-onb-warn', text: label('partial') + ' ' + failures.join(', ') });
        if (!this.store) head.createDiv({ cls: 'ert-onb-warn', text: label('storage') });
        head.createDiv({ cls: 'ert-saved-review__updates ert-onb-warn', text: label('staleList') })
            .toggleClass('ert-review-time--hidden', !this.dirty);
        if (this.mode !== 'read') {
            this.previewChanges(head, foot, this.book);
            foot.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
            return;
        }
        timeButton(foot, label('back'), () => this.close());
        foot.createDiv({ cls: 'ert-one-drop__spacer' });
        timeButton(foot, label('check'), () => { this.results = undefined; void this.reload(); });
        if (this.resume && this.store) {
            head.createEl('strong', { text: this.store.pending.some(p => p.cast) ? words('resume') : label('pendingTitle') });
            head.createDiv({ cls: 'ert-one-drop__muted', text: label('changes', { count: this.store.pending.length }) });
            const line = head.createDiv({ cls: 'ert-review-time__tools' });
            new ButtonComponent(line).setButtonText(label('resume')).setCta()
                .onClick(() => {
                    this.resume = false;
                    this.filter = 'selected';
                    const first = this.store?.pending[0];
                    this.cast.tab = first?.cast ? first.cast[0].place ? 'places' : 'cast' : 'time';
                    if (this.cast.tab !== 'time') this.cast[this.cast.tab].view = 'selected';
                    this.render();
                });
            timeButton(line, label('discard'), () => {
                try { this.store?.save([]); this.resume = false; this.render(); }
                catch { new Notice(label('storage')); }
            });
            return;
        }
        this.status(head);
        const pending = this.store?.pending ?? [];
        const count = pending.length;
        const book = this.book;
        const scenes = (place: boolean): CastScene[] => rows.map(row => {
            const pick = pending.find(p => p.path === row.path);
            return { id: row.path, path: row.path, title: row.title, body: row.body,
                field: castField(row.rawFields, book.mapping, false, place ? 'Place' : 'Character'),
                edits: !!pick?.cast?.[0].place === place ? pick?.cast ?? [] : [],
                locked: !this.store || !!failures.length || row.editing || row.duplicate || !row.castSafe ||
                    (!!pick && (!pick.cast || !!pick.cast[0].place !== place || !matches(row, pick, false, true))) };
        });
        const castScenes = scenes(false);
        const places = scenes(true);
        sectionPicker(head, this.cast, inventory(castScenes, this.plugin.app).length, inventory(places, this.plugin.app).length,
            () => { this.scroll = 0; this.render(); });
        if (this.cast.tab === 'structure') {
            renderSavedStructure(this.panel, this.plugin, this.events, rows, this.opened, path => {
                this.opened = path;
                this.scroll = 0;
                this.render();
            });
            return;
        }
        if (this.cast.tab === 'details' || this.cast.tab === 'ai') {
            renderTools(this.panel, this.plugin, this.events, this.cast, rows.map(r => ({ ...r, id: r.path, flagged: needsReview(r) })),
                id => (id !== undefined || (!this.dirty && !failures.length)) && this.matchesBook() &&
                    rows.every(r => (id !== undefined && r.path !== id) || (!r.editing &&
                        this.plugin.app.vault.getFileByPath(r.path) === r.file && r.file.stat.mtime === r.revision &&
                        !editing(this.plugin, r.file, r.content) && contextOf(this.plugin, r.file, r.frontmatter) === r.context)),
                (id, edit) => {
                    if (edit) { void this.plugin.app.workspace.openLinkText(id, '', 'tab'); return; }
                    this.cast.tab = 'time';
                    this.filter = 'all';
                    this.opened = id;
                    this.render();
                    this.panel.querySelector<HTMLElement>('.is-open')?.scrollIntoView({ block: 'nearest' });
                });
        } else if (this.cast.tab !== 'time') {
            const place = this.cast.tab === 'places';
            const impact = (scene: CastScene, entries: string[]) => {
                const index = places.indexOf(scene);
                return clockImpact(this.plugin, this.scope.folder, rows, index, { ...rows[index].frontmatter, Place: entries });
            };
            renderCast(this.panel, { state: this.cast[this.cast.tab], app: this.plugin.app, scope: this.events,
                scenes: place ? places : castScenes, impact: place ? impact : undefined,
                draft: false, settings: this.plugin.settings, mapping: book.mapping, redraw: () => this.render(),
                show: path => { this.opened = path; this.render(); },
                choose: (path, edits) => {
                    if (!edits.length) { this.choose(path); return; }
                    const row = rows.find(r => r.path === path);
                    if (!row) return;
                    const scene = places[rows.indexOf(row)];
                    const entries = place && scene.field && revise(scene.field.entries, edits);
                    const pick = { ...selection(row, linkFor(edits[edits.length - 1])), cast: edits,
                        impact: entries ? impact(scene, entries).stamp : undefined };
                    if (!preview(row, pick, book)) { new Notice(words('readOnly')); return; }
                    this.opened = path;
                    this.choose(path, pick);
                } });
        } else {
            const { flagged, timing, links, notes, overlap } = reviewFindings(rows);
            if (links || notes) {
                head.createDiv({ cls: 'ert-one-drop__muted', text: label('savedChecks') });
                const counts = [label('timingCount', { count: timing })];
                if (links) counts.push(label('linkCount', { count: links }));
                if (notes) counts.push(label('noteCount', { count: notes }));
                head.createDiv({ cls: 'ert-saved-review__counts', text: counts.join(' · ') });
                if (overlap) head.createDiv({ cls: 'ert-one-drop__muted', text: label('overlap') });
            }
            const controls = head.createDiv({ cls: 'ert-review-time__tools' });
            if (this.filter === 'selected' && !count) this.filter = 'all';
            const sets = { need: flagged, all: rows, selected: rows.filter(r => pending.some(p => p.path === r.path)) };
            for (const filter of ['need', 'all', 'selected'] as const) {
                if (filter === 'selected' && !count) continue;
                timeButton(controls, label(filter, { count: filter === 'selected' ? count : sets[filter].length }), () => {
                    this.filter = filter;
                    this.opened = undefined;
                    this.scroll = 0;
                    this.render();
                    this.panel.querySelector<HTMLElement>('button[aria-pressed=true]')?.focus();
                }, filter === this.filter);
            }
            timeButton(controls, label('date'), () => this.audit());

            if (!rows.length) this.panel.createDiv({ text: label('noScenes') });
            else if (this.filter === 'need' && !flagged.length) this.panel.createDiv({ text: label('noFindings') });
            for (const row of sets[this.filter]) this.card(row, pending.find(p => p.path === row.path));
            if (this.filter === 'selected') {
                for (const pick of pending.filter(p => !rows.some(row => row.path === p.path))) {
                    this.panel.createDiv({ text: pick.path + ' · ' + label('noteUnknown') });
                    timeButton(this.panel, label('remove'), () => this.choose(pick.path));
                }
            }
        }
        if (count) this.panel.createDiv({ cls: 'ert-one-drop__muted', text: label('selectedHint') });
        if (this.store?.history.length) timeButton(foot, label('previewUndo'), () => this.openPreview('undo'));
        new ButtonComponent(foot).setButtonText(label('preview')).setCta().setDisabled(!count)
            .onClick(() => this.openPreview('preview'));
        this.panel.scrollTop = this.scroll;
        this.events.registerDomEvent(this.panel, 'scroll', () => { this.scroll = this.panel.scrollTop; });
    }

    private draw(stage: HTMLElement, body: HTMLElement, rows: Row[]): void {
        const wheelHost = stage.createDiv({ cls: 'ert-one-drop__wheel' });
        const setup = timelineSetup(this.plugin.settings);
        const mainPlot = getBookMainPlotName(this.plugin.getActiveBook());
        const title = this.plugin.getActiveBook()?.title ?? this.scope.folder;
        const selected = rows.find(r => r.path === this.opened);
        const chronological = this.clock && rows.some(r => r.homeWhen);
        const items = rows.flatMap((row, i) => {
            const names = getSubplotNamesFromFM(row.frontmatter);
            const act = Math.min(setup.actCount, Math.max(1, Number.parseInt(String(row.frontmatter.Act), 10) || 1));
            return (names.length ? names : [mainPlot]).map(subplot => ({
                ...mapSharedSceneNoteToTimelineItem(row), path: 'import/' + i, actNumber: act, act: String(act), subplot,
                status: frontmatterValueToText(row.frontmatter.Status) || 'Complete', 'Publish Stage': frontmatterValueToText(row.frontmatter['Publish Stage']) || 'Zero',
                Duration: row.span, whenHasClock: whenTextHasClock(row.rawWhen ?? '')
            }));
        });
        paintPalette(body, setup.subplotColors);
        const wheel = drawImportWheel(this.plugin, wheelHost, null, {
            title, label: title, openScene: selected ? rows.indexOf(selected) : null, ringColors: setup.subplotColors,
            stage: '', saved: { items, acts: setup.actCount, mainPlot, chronological }
        });
        wheel.center.createDiv({ cls: 'ert-one-drop-hub__title', text: selected?.title ?? title });
        wheel.center.createDiv({ cls: 'ert-one-drop-hub__line', text: selected?.rawWhen ?? t('ui.oneDrop.acts', { count: setup.actCount }) });
        if (selected) wheel.center.createDiv({ cls: 'ert-one-drop-hub__line', text: selected.span || label('noSpan') });
        if (this.mode !== 'read') stage.createDiv({ cls: 'ert-one-drop__muted', text: label('savedWheel') });
        if (this.clock && !chronological) stage.createDiv({ text: label('noTime') });
        this.events.registerDomEvent(wheelHost, 'click', (event: MouseEvent) => {
            if (this.mode !== 'read' || this.resume) return;
            const id = wheel.sceneAt(event);
            if (id === null || !rows[id]) return;
            this.opened = rows[id].path;
            if (body.clientWidth <= 820) this.hide = true;
            this.filter = 'all';
            this.render();
            this.panel.querySelector<HTMLElement>('.is-open button')?.focus();
        });
    }

    private card(row: Row, pending?: Selection): void {
        const open = this.opened === row.path;
        const stale = !!pending && !matches(row, pending, false, !!pending.cast);
        const reason = row.duplicate ? 'duplicate' : row.editing ? 'editing' : !row.key ? 'ambiguous' :
            stale ? 'stalePick' : pending ? 'ready' : row.earlier ? 'earlier' : row.references.length ? 'reference' :
            row.timeZoneProblem || row.whenParseIssue === 'invalid_when' || (row.span && !validSpan(row.span)) ? 'issue' :
            needsReview(row) ? 'cue' : '';
        const item = this.panel.createDiv({ cls: 'ert-review-time__item' });
        item.toggleClass('is-open', open);
        const rowButton = timeButton(item, '', () => {
            this.opened = open ? undefined : row.path;
            this.render();
            this.panel.querySelector<HTMLElement>('[data-review-index="' + row.manuscriptOrderIndex + '"]')?.focus();
        });
        rowButton.addClass('ert-review-time__row');
        rowButton.dataset.reviewIndex = String(row.manuscriptOrderIndex);
        rowButton.setAttribute('aria-expanded', String(open));
        const title = rowButton.createSpan();
        title.createEl('strong', { text: row.title });
        title.createEl('small', { text: [row.rawWhen || label('noDate'), row.span || label('noSpan')].join(' · ') +
            (pending && !pending.cast ? ' → ' + pending.value : '') });
        if (reason) rowButton.createSpan({ cls: 'ert-review-time__flag', text: label(reason) });
        setIcon(rowButton.createSpan(), open ? 'chevron-down' : 'chevron-right');
        if (!open) return;
        const detail = item.createDiv({ cls: 'ert-review-time__detail' });
        if (pending?.cast) detail.createDiv({ text: pending.cast.map(linkFor).join(', ') });
        if (row.earlier) detail.createDiv({ cls: 'ert-onb-warn', text: t('ui.dropTime.before', { scene: row.earlier }) });
        if (row.references.length) detail.createDiv({ text: label('reference') + ' · ' + row.references.join(', ') });
        if (row.clue.clue) detail.createDiv({ cls: 'ert-one-drop__muted', text: t('ui.dropTime.clue', { clue: row.clue.clue }) });
        const index = row.clue.clue ? row.body.indexOf(row.clue.clue) : -1;
        const start = Math.max(0, index - 80);
        const quote = index < 0 && row.clue.passage ? row.clue.passage :
            (start > 0 ? '…' : '') + row.body.slice(start, start + 200) + (row.body.length > start + 200 ? '…' : '');
        if (quote) detail.createEl('blockquote', { text: quote });
        if (!row.identity) detail.createDiv({ cls: 'ert-one-drop__muted', text: label('noId') });
        if (stale) detail.createDiv({ cls: 'ert-onb-warn', text: pending?.cast ? words('stale') : label('stale') });
        if (pending) detail.createDiv({ cls: 'ert-one-drop__muted', text: reviewText('one') });
        if ((!pending || pending.when) && !row.readsOn?.world && !row.timeZoneProblem && row.castSafe && !row.duplicate && !row.editing && this.store && this.book) {
            const text = readFrontmatterText(row.content);
            const key = text && durationKey(text, this.book.mapping, 'When');
            if (key) this.dateEditor(detail, row, key, this.book, pending);
        }
        if (!pending?.when && !pending?.cast && row.key && !row.duplicate && !row.editing && this.store) {
            const key = row.key;
            detail.createEl('strong', { text: key });
            const line = detail.createDiv({ cls: 'ert-review-time__tools ert-review-time__field' });
            const input = line.createEl('input', { type: 'text', attr: { placeholder: t('ui.dropTime.durationHint') } });
            setAccessibleLabel(input, key);
            input.value = pending?.value ?? row.span;
            const suggestion = row.clue.duration;
            if (!row.span && !pending && suggestion && validSpan(suggestion)) input.value = suggestion;
            const select = timeButton(line, label(pending ? 'replace' : 'chooseSpan'), () => {
                if (!select.disabled) this.choose(row.path, selection(row, input.value.trim()));
            });
            select.addClass('ert-saved-review__select');
            const help = detail.createDiv({ cls: 'ert-one-drop__muted' });
            const validate = () => {
                const value = input.value.trim();
                const valid = validSpan(value);
                select.disabled = !valid || value === row.span || (!stale && value === pending?.value);
                help.setText(label(value && !valid ? 'invalid' : 'help'));
            };
            validate();
            this.events.registerDomEvent(input, 'input', validate);
            this.events.registerDomEvent(input, 'keydown', event => {
                if ('key' in event && event.key === 'Enter' && !select.disabled) {
                    event.preventDefault();
                    select.click();
                }
            });
        }
        const actions = detail.createDiv({ cls: 'ert-review-time__tools' });
        timeButton(actions, label('open'), () => { void this.plugin.app.workspace.openLinkText(row.path, '', 'tab'); });
        if (pending) timeButton(actions, pending.cast ? words('removeAll') : label('remove'), () => this.choose(row.path));
        actions.createSpan({ cls: 'ert-one-drop__muted', text: label('dateHelp') });
    }

    private dateEditor(detail: HTMLElement, row: Row, key: string, book: Inspection, pending?: Selection): void {
        detail.createEl('strong', { text: key });
        if (row.clue.passage && row.clue.clue) detail.createEl('blockquote', { text: row.clue.passage });
        const line = detail.createDiv({ cls: 'ert-review-time__tools ert-review-time__field' });
        const input = line.createEl('input', { type: 'text', placeholder: 'YYYY-MM-DD' });
        setAccessibleLabel(input, key);
        input.value = pending?.value ?? (row.rawWhen || row.clue.date || '');
        const help = detail.createDiv();
        let choice: Selection | undefined;
        const select = timeButton(line, pending ? label('replace') : reviewText('date'), () => {
            if (choice && !select.disabled) this.choose(row.path, choice);
        });
        select.addClass('ert-saved-review__select');
        const validate = () => {
            const value = input.value.trim();
            const effect = validDate(value) && clockImpact(this.plugin, this.scope.folder, book.rows, book.rows.indexOf(row),
                { ...row.frontmatter, When: value });
            choice = effect ? { ...selection(row, value), when: true, impact: effect.stamp } : undefined;
            select.disabled = !choice || value === row.rawWhen || (value === pending?.value && pending.impact === choice.impact)
                || !preview(row, choice, book);
            help.toggleClass('ert-onb-warn', !!effect && effect.warning);
            help.setText(effect && effect.text || reviewText('dateHelp'));
        };
        if (row.clue.date && row.clue.date !== row.rawWhen) {
            timeButton(line, t('ui.dropTime.suggestion', { value: row.clue.date }), () => {
                input.value = row.clue.date ?? '';
                validate();
            });
        }
        validate();
        this.events.registerDomEvent(input, 'input', validate);
    }

    private openPreview(mode: 'preview' | 'undo'): void {
        this.unchecked.clear();
        this.mode = mode;
        this.render();
    }

    private previewChanges(head: HTMLElement, foot: HTMLElement, book: Inspection): void {
        const store = this.store;
        const undo = this.mode === 'undo';
        timeButton(foot, label('edit'), () => { this.mode = 'read'; this.render(); });
        timeButton(foot, label('check'), () => { void this.reload(); });
        if (!store) return;
        head.createDiv({ text: words('preview') });
        head.createDiv({ cls: 'ert-one-drop__muted', text: label(undo ? 'undoNote' : 'applyNote') });
        const targets: Target[] = [];
        const selected = new Set<Target>();
        const skipped: string[] = [];
        const rows = new Map(book.rows.map(row => [row.path, row]));
        const show = (path: string, target: Target | null) => {
            const card = this.panel.createDiv({ cls: 'ert-review-time__item ert-saved-review__change' });
            const line = card.createEl('label', { cls: 'ert-review-time__tools' });
            const box = line.createEl('input', { type: 'checkbox' });
            line.createEl('strong', { text: path });
            if (!target) {
                box.disabled = true;
                skipped.push(path);
                card.createDiv({ cls: 'ert-onb-warn', text: undo ? label('later') : words('stale') });
                return;
            }
            targets.push(target);
            box.checked = !this.unchecked.has(path);
            if (box.checked) selected.add(target);
            this.events.registerDomEvent(box, 'change', () => {
                if (box.checked) { selected.add(target); this.unchecked.delete(path); }
                else { selected.delete(target); this.unchecked.add(path); }
                update();
            });
            const c = target.change;
            const old = c.absent ? label('absent') : c.original || label('empty');
            // A new cast property can contain several links. Its first entry may determine POV.
            const next = c.absent && !c.cast ? c.value : c.replacement.trim();
            const values = card.createDiv({ cls: 'ert-saved-review__values' });
            values.createEl('strong', { text: c.key });
            values.createEl('code', { text: undo ? next : old });
            setIcon(values.createSpan(), 'arrow-right');
            values.createEl('code', { text: undo ? old : next });
            if (c.cast && !c.cast[0].place && !undo && !castField(rows.get(path)?.rawFields ?? {}, book.mapping)?.entries.length) {
                card.createDiv({ cls: 'ert-one-drop__muted', text: words('first') });
            }
            if (target.impact) {
                const { text, warning } = target.impact;
                if (text) card.createDiv({ cls: warning ? 'ert-onb-warn' : 'ert-one-drop__muted', text });
                return;
            }
            const date = rows.get(path)?.rawWhen;
            card.createDiv({ cls: 'ert-one-drop__muted', text: c.cast ? words('dependency') : label('dependency', { date: date || label('noDate') }) });
        };
        if (undo) {
            const seen = new Set<string>();
            for (const item of [...store.history].reverse()) {
                if (!seen.has(item.path)) show(item.path, restoreTarget(rows.get(item.path), item, book));
                seen.add(item.path);
            }
        } else for (const pick of store.pending) show(pick.path, preview(rows.get(pick.path), pick, book));
        foot.createDiv({ cls: 'ert-one-drop__spacer' });
        const counter = foot.createDiv({ cls: 'ert-one-drop__muted' });
        const apply = new ButtonComponent(foot).setButtonText(undo ? words('restore') : label('apply')).setCta()
            .onClick(() => { void this.write(targets.filter(target => selected.has(target)), skipped, undo); });
        const update = () => {
            counter.setText(label('changes', { count: selected.size }));
            apply.setDisabled(!selected.size);
        };
        update();
    }

    private async write(targets: Target[], excluded: string[], undo: boolean): Promise<void> {
        if (!targets.length || !this.store || this.busy || !this.matchesBook() || saving.has(this.plugin)) return;
        saving.add(this.plugin);
        this.busy = true;
        this.root.empty();
        this.root.createDiv({ cls: 'ert-saved-review__message', text: undo ? words('restoreWait') : label('applying') });
        try {
            this.results = await commitReview(this.plugin, this.scope, this.store, targets, () => this.matchesBook());
            this.results.skipped.push(...excluded);
            if (!undo) {
                const acted = new Set([...this.results.applied, ...this.results.skipped, ...this.results.failed]);
                this.results.pending = this.store.pending.map(p => p.path).filter(path => !acted.has(path));
            }
            this.restored = undo;
            if (!this.store.pending.length) this.cast.cast.view = this.cast.places.view = 'list';
            this.filter = this.store.pending.length ? 'selected' : 'all';
            this.scroll = 0;
            this.plugin.refreshTimelineIfNeeded(null);
        } catch { new Notice(label('error')); }
        finally {
            saving.delete(this.plugin);
            this.busy = false;
            if (this.matchesBook()) await this.reload();
        }
    }

    private status(head: HTMLElement): void {
        const result = this.results;
        if (!result) return;
        const block = head.createDiv({ cls: 'ert-saved-review__result' });
        block.createEl('strong', { text: label(this.restored ? 'undoSummary' : 'summary', {
            applied: result.applied.length, skipped: result.skipped.length, failed: result.failed.length, pending: result.pending.length
        }) });
        for (const key of ['applied', 'skipped', 'failed', 'pending'] as const) {
            if (result[key].length) block.createDiv({ text: label(key === 'applied' ? this.restored ? 'undone' : 'done' : key) + ' · ' +
                result[key].map(path => path.split('/').pop()).join(', ') });
        }
    }
}
