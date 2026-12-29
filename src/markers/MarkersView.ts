import { App, FuzzySuggestModal, ItemView, Keymap, MarkdownView, Menu, Modal, normalizePath, Notice, setIcon, TFile, WorkspaceLeaf } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { sanitizeFileName } from '../onboarding/paths';
import { liveSceneSource } from '../sceneTime/SceneTimePopover';
import { openSettingsTab } from '../utils/obsidianInternals';
import { getActiveBook, getSagaBooks } from '../utils/books';
import { setAccessibleLabel, setTooltip } from '../utils/domTooltip';
import { openOrRevealFile, revealHighlight, type OpenMatchHighlight } from '../utils/fileUtils';
import { isPathInFolderScope } from '../utils/pathScope';
import { bookChapterContext } from '../utils/timelineChapters';
import { buildStudioBook, type StudioBook } from '../writingStudio/studioModel';
import { SVG_NS } from '../inquiry/minimap/svgUtils';
import { watchWheelScale } from '../renderer/utils/wheelPixels';
import { buildMarkerWheel, inBookOrder, markerColor, markerDot, type WheelMarker } from './markerWheel';
import { createMarkerSketch } from './createMarkerSketch';
import { privateTask, sameMarker, taskProvider } from './markerTask';
import { MarkerStore } from './MarkerStore';
import { formatMarkerExport, locatePassage, ManuscriptMarker, uniqueScene } from './model';
import { bookNotes, callbackScenes, booksForFile, describeError, findEditorView, MarkerScene, proseBody, selectedPassage } from './sceneContext';
import { createModalBar } from '../ui/modalBar';

export const MARKERS_VIEW_TYPE = 'radial-timeline-markers';

function button(parent: HTMLElement, text: string, act: () => void): HTMLButtonElement {
    const el = parent.createEl('button', { text, attr: { type: 'button' } });
    el.onClickEvent(act);
    return el;
}

function markerGlyph(parent: HTMLElement, icon: string): void {
    setIcon(parent.createSpan({ cls: 'ert-marker-glyph', attr: { 'aria-hidden': 'true' } }), icon);
}

function iconButton(
    parent: HTMLElement, icon: string, label: string, act: (control: HTMLButtonElement) => void,
): HTMLButtonElement {
    const control = parent.createEl('button', { cls: 'ert-marker-icon-button', attr: { type: 'button' } });
    setIcon(control, icon);
    setAccessibleLabel(control, label);
    setTooltip(control, label);
    control.onClickEvent(() => act(control));
    return control;
}

function menuButton(parent: HTMLElement, label: string, build: (menu: Menu) => void): void {
    const control = iconButton(parent, 'more-horizontal', label, trigger => {
        const menu = new Menu().setUseNativeMenu(false);
        build(menu);
        const doc = trigger.ownerDocument;
        const win = doc.defaultView;
        let usedPointer = false;
        if (win) menu.registerDomEvent(win, 'pointerdown', () => { usedPointer = true; }, true);
        trigger.setAttribute('aria-expanded', 'true');
        menu.onHide(() => {
            trigger.setAttribute('aria-expanded', 'false');
            if (!usedPointer) win?.requestAnimationFrame(() => {
                if (trigger.isConnected && !doc.activeElement?.closest('.modal-container, .prompt, .menu')) {
                    trigger.focus({ preventScroll: true });
                }
            });
        });
        const rect = trigger.getBoundingClientRect();
        menu.showAtPosition({ x: rect.right, y: rect.bottom, left: true }, doc);
    });
    control.setAttribute('aria-haspopup', 'menu');
    control.setAttribute('aria-expanded', 'false');
}

export class MarkerNoteModal extends Modal {
    constructor(
        app: App, private note: string, private save: (note: string) => Promise<void> | void,
        private heading = t('markers.edit'),
        private options: { label?: string; submit?: string; onSaved?: () => void } = {},
    ) { super(app); }

    onOpen(): void {
        this.titleEl.setText('');
        this.modalEl.addClass('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-modal-shell--sm');
        this.contentEl.addClass('ert-modal-container', 'ert-stack');
        const header = createModalBar(this.contentEl, 'ert-modal-header');
        header.createDiv({ cls: 'ert-modal-title', text: this.heading });

        const form = this.contentEl.createEl('form', { cls: 'ert-marker-note-form ert-stack' });
        const input = setAccessibleLabel(form.createEl('input', { cls: 'ert-input ert-input--full', attr: { type: 'text', ...(this.options.label ? { placeholder: this.options.label } : {}) }, value: this.note }), this.options.label ?? t('markers.prompt'));
        const actions = form.createDiv({ cls: 'ert-modal-actions' });
        const cancel = actions.createEl('button', { text: t('markers.cancel'), attr: { type: 'button' } });
        cancel.onclick = () => this.close();
        const submit = actions.createEl('button', { text: this.options.submit ?? t('markers.save'), cls: 'mod-cta ert-marker-submit', attr: { type: 'submit' } });
        form.onsubmit = async event => {
            event.preventDefault();
            const note = input.value.trim();
            if (!note || submit.disabled) return;
            submit.disabled = true;
            try {
                await this.save(note);
                this.close();
                this.options.onSaved?.();
            } catch (error) {
                new Notice(describeError(error));
                submit.disabled = false;
                if (input.isConnected) input.focus();
            }
        };
        input.focus();
        input.select();
    }
}

const CREATE_SKETCH = 'create-sketch';
type SceneChoice = MarkerScene | typeof CREATE_SKETCH;

class MarkerScenePicker extends FuzzySuggestModal<SceneChoice> {
    constructor(
        app: App, private scenes: MarkerScene[], private choose: (scene: MarkerScene) => void,
        prompt: string, private createSketch?: () => void,
    ) {
        super(app);
        this.setPlaceholder(prompt);
    }

    getItems(): SceneChoice[] {
        return this.createSketch ? [CREATE_SKETCH, ...this.scenes] : this.scenes;
    }

    getItemText(scene: SceneChoice): string {
        return scene === CREATE_SKETCH ? t('markers.createSketch') : scene.file.basename;
    }

    onChooseItem(scene: SceneChoice): void {
        if (scene === CREATE_SKETCH) this.createSketch?.();
        else this.choose(scene);
    }
}

export class MarkersView extends ItemView {
    private filter: 'scene' | 'book' = 'scene';
    private lastFile: TFile | null = null;
    private showingRecovery = false;
    private dispose: (() => void) | undefined;
    private timer: number | undefined;
    /** The book in manuscript order, as the timeline and Writing Studio read it. */
    private model: { folder: string; book: StudioBook } | null = null;
    private loadToken = 0;
    /** The book whose scenes failed to load, so the notice shows once, not on every save. */
    private failedFolder: string | null = null;
    private wheelObserver?: ResizeObserver;
    /** The marker lit on the wheel, by ID. */
    private selectedId: string | null = null;
    /** The next refresh reads the book's scenes again, not only redraws. */
    private needsReload = false;
    /** Each note's frontmatter as last seen: typing in a scene redraws without reading the whole book again. */
    private frontmatter = new Map<string, string>();

    constructor(
        leaf: WorkspaceLeaf, private plugin: RadialTimelinePlugin, private store: MarkerStore,
        private add: (file: TFile) => void,
    ) { super(leaf); }

    getViewType(): string { return MARKERS_VIEW_TYPE; }
    getDisplayText(): string { return t('markers.title'); }
    getIcon(): string { return 'bookmark'; }

    async onOpen(): Promise<void> {
        this.dispose = this.store.subscribe(() => this.refresh());
        this.registerEvent(this.app.workspace.on('file-open', file => {
            this.lastFile = file;
            this.refresh();
        }));
        this.registerEvent(this.app.metadataCache.on('changed', (file, _data, cache) => {
            // The wheel's scenes, acts and subplots come from frontmatter; a change to the prose only redraws.
            const signature = JSON.stringify(cache.frontmatter ?? null);
            const changed = this.frontmatter.get(file.path) !== signature;
            this.frontmatter.set(file.path, signature);
            this.refreshIfRelevant(file.path, changed);
        }));
        this.registerEvent(this.app.vault.on('create', file => this.refreshIfRelevant(file.path, true)));
        this.registerEvent(this.app.vault.on('rename', (file, oldPath) => {
            this.refreshIfRelevant(oldPath, true);
            this.refreshIfRelevant(file.path, true);
        }));
        this.registerEvent(this.app.vault.on('delete', file => this.refreshIfRelevant(file.path, true)));
        this.lastFile = this.app.workspace.getActiveFile();
        await this.reload();
    }

    async onClose(): Promise<void> {
        this.wheelObserver?.disconnect();
        this.dispose?.();
        window.clearTimeout(this.timer);
        // A load still running draws nothing into the closed pane.
        this.loadToken++;
    }

    revealRecovery(): void {
        this.showingRecovery = true;
        this.render();
    }

    private get currentFile(): TFile | null {
        return this.app.workspace.activeEditor?.file ?? this.lastFile;
    }

    private get book() {
        const file = this.currentFile;
        const books = file ? booksForFile(file.path, this.plugin.settings.books) : [];
        return books.length === 1 ? books[0] : getActiveBook(this.plugin.settings);
    }

    private refreshIfRelevant(path: string, scenesChanged: boolean): void {
        const book = this.book;
        if (!book) return;
        if (isPathInFolderScope(path, book.sourceFolder)) this.refresh(scenesChanged);
        else if (scenesChanged && this.store.list().some(m => m.linkedSceneId && m.bookFolder === normalizePath(book.sourceFolder))
            && booksForFile(path, getSagaBooks(this.plugin.settings)).length) this.refresh(false);
    }

    /** Redraw soon; read the book's scenes again first when they changed or another book is now showing. */
    refresh(scenesChanged = false): void {
        const book = this.book;
        const folder = book?.sourceFolder ? normalizePath(book.sourceFolder) : null;
        if (scenesChanged || (folder !== null && this.model?.folder !== folder && this.failedFolder !== folder)) this.needsReload = true;
        window.clearTimeout(this.timer);
        this.timer = window.setTimeout(() => {
            const reload = this.needsReload;
            this.needsReload = false;
            if (reload) void this.reload();
            else this.render();
        }, 80);
    }

    /** Read the book's scenes in manuscript order, then draw. */
    private async reload(): Promise<void> {
        const token = ++this.loadToken;
        const book = this.book;
        let model: MarkersView['model'] = null;
        if (book?.sourceFolder) {
            const folder = normalizePath(book.sourceFolder);
            try {
                const items = await this.plugin.getSceneData({ sourcePath: book.sourceFolder });
                model = { folder, book: buildStudioBook(items, bookChapterContext(book)) };
                if (token === this.loadToken) this.failedFolder = null;
            } catch (error) {
                if (token === this.loadToken && this.failedFolder !== folder) new Notice(describeError(error));
                if (token === this.loadToken) this.failedFolder = folder;
            }
        }
        if (token !== this.loadToken) return;
        this.model = model;
        this.render();
    }

    private select(id: string | null, focusBadge: boolean): void {
        this.selectedId = id;
        this.render();
        if (!id) return;
        const selector = `[data-marker-id="${CSS.escape(id)}"]`;
        this.contentEl.querySelector<HTMLElement>(`article${selector}`)?.scrollIntoView({ block: 'nearest' });
        if (focusBadge) this.contentEl.querySelector<HTMLElement>(`button${selector}`)?.focus({ preventScroll: true });
    }

    private perform(promise: Promise<unknown>): void {
        void promise.catch(error => new Notice(describeError(error)));
    }

    private render(): void {
        const body = this.contentEl;
        const priorScroll = body.scrollTop;
        // A refresh rebuilds the pane: keep keyboard focus on the marker number it was on.
        const focused = body.ownerDocument.activeElement;
        const focusedBadge = focused && body.contains(focused) && focused.matches('button.ert-marker-number')
            ? focused.getAttribute('data-marker-id') : null;
        this.wheelObserver?.disconnect();
        this.wheelObserver = undefined;
        body.empty();
        body.addClass('ert-marker-sidebar');
        const book = this.book;
        const folder = book ? normalizePath(book.sourceFolder) : '';
        const current = this.currentFile;
        const notes = folder ? bookNotes(this.plugin, folder) : [];
        const currentNote = notes.find(scene => scene.file === current);
        const currentId = currentNote?.id && uniqueScene(notes, currentNote.id) ? currentNote.id : undefined;
        // Manuscript order is the timeline's, never the file names'.
        const model = this.model?.folder === folder ? this.model.book : null;
        const placed = new Map(model ? model.scenes.map(scene => [scene.path, scene.index]) : []);
        const sceneFor = (id: string): MarkerScene | undefined => {
            const scene = uniqueScene(notes, id);
            return scene?.kind === 'Scene' || scene?.kind === 'Sketch' ? scene : undefined;
        };
        const indexOf = (id: string | null | undefined): number | undefined => {
            const scene = id ? sceneFor(id) : undefined;
            return scene ? placed.get(scene.file.path) : undefined;
        };
        const markers = inBookOrder(this.store.list().filter(marker => marker.bookFolder === folder),
            id => sceneFor(id) ? (indexOf(id) ?? 'unplaced') : 'missing', placed.size); // SAFE: a scene that is not on the timeline sorts after placed scenes
        if (this.selectedId && !markers.some(marker => marker.id === this.selectedId)) this.selectedId = null;
        const callbacks = callbackScenes(this.plugin, folder, notes,
            new Set(markers.flatMap(marker => marker.linkedSceneId ? [marker.linkedSceneId] : [])));
        const callbackIndex = (id: string | null) => {
            const target = id ? callbacks.get(id) : undefined;
            return target ? placed.get(target.file.path) ?? null : null;
        };
        const wheelMarkers: WheelMarker[] = markers.map((marker, position) => ({
            id: marker.id,
            number: position + 1,
            source: indexOf(marker.sourceSceneId) ?? null,
            linked: callbackIndex(marker.linkedSceneId),
        }));

        const header = body.createEl('header', { cls: 'ert-marker-header' });
        const title = header.createDiv({ cls: 'ert-marker-heading' });
        title.createEl('h2', { text: t('markers.title') });
        if (book?.title) title.createEl('p', { text: book.title, cls: 'ert-marker-book' });
        const tools = header.createDiv({ cls: 'ert-marker-tools' });
        iconButton(tools, 'plus', t('markers.add'), () => { if (current) this.add(current); })
            .disabled = currentNote?.kind !== 'Scene';
        menuButton(tools, t('markers.options'), menu => {
            menu.addItem(item => item.setTitle(t('markers.configureFolder')).setIcon('folder-cog')
                .setDisabled(!book?.sourceFolder).onClick(async () => {
                    if (!book || this.book?.id !== book.id) return;
                    if (this.plugin.settings.activeBookId !== book.id) await this.plugin.setActiveBookId(book.id);
                    if (getActiveBook(this.plugin.settings)?.id !== book.id) return;
                    this.plugin.settingsTab?.setActiveTab('advanced');
                    if (openSettingsTab(this.plugin.app)) {
                        this.plugin.settingsTab?.revealSettingsSection('advanced', 'marker-folder', { force: true });
                    }
                }));
            menu.addItem(item => item.setTitle(t('markers.export')).setIcon('download')
                .setDisabled(!markers.length).onClick(() => {
                    const bookTitle = book?.title || t('markers.title');
                    const stem = sanitizeFileName(bookTitle).slice(0, 100) || t('markers.title');
                    const snapshot = formatMarkerExport(bookTitle, t('markers.snapshot'), t('markers.linked'),
                        markers.map(marker => ({
                            marker, source: this.label(sceneFor(marker.sourceSceneId)),
                            linked: marker.linkedSceneId ? this.label(callbacks.get(marker.linkedSceneId)) : undefined,
                        })));
                    this.perform(this.store.export(stem + ' - Markers', snapshot)
                        .then(file => new Notice(t('markers.exported', { path: file.path }))));
                }));
        });
        this.renderRecovery(body, folder);
        if (this.store.errorCount()) body.createEl('p', { text: t('markers.filesSkipped', { count: this.store.errorCount() }), cls: 'ert-marker-muted' });

        const scopes = setAccessibleLabel(body.createDiv({ cls: 'ert-marker-scopes', attr: { role: 'group' } }), t('markers.scopeLabel'));
        for (const scope of ['scene', 'book'] as const) {
            const control = button(scopes, t(scope === 'scene' ? 'markers.thisScene' : 'markers.wholeBook'), () => {
                this.filter = scope;
                this.render();
                this.contentEl.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
            });
            control.addClass('ert-marker-scope');
            control.setAttribute('aria-pressed', String(scope === this.filter));
        }

        const wholeBook = this.filter === 'book';
        // Numbers only where they answer to circles on a wheel.
        const showsWheel = wholeBook && model !== null && model.scenes.length > 0 && markers.length > 0;
        // Cards scroll in below the wheel (a class, not :has(), which Obsidian's scanner flags).
        body.toggleClass('ert-marker-sidebar--wheel', showsWheel);
        if (showsWheel) this.renderWheel(body, model, wheelMarkers, book?.title ?? ''); // SAFE: a book with no title draws the wheel without a title
        const list = wholeBook ? markers : markers.filter(marker => marker.sourceSceneId === currentId || marker.linkedSceneId === currentId);
        if (!list.length) body.createEl('p', { text: t(this.filter === 'scene' && !currentId ? 'markers.openScene' : 'markers.empty'), cls: 'ert-marker-muted' });
        for (const marker of list) {
            const number = showsWheel ? markers.indexOf(marker) + 1 : undefined;
            this.renderMarker(body, marker, sceneFor(marker.sourceSceneId),
                marker.linkedSceneId ? callbacks.get(marker.linkedSceneId) : undefined, notes, number);
        }
        body.scrollTop = priorScroll;
        if (focusedBadge) body.querySelector<HTMLElement>(`button[data-marker-id="${CSS.escape(focusedBadge)}"]`)?.focus({ preventScroll: true });
    }

    private renderWheel(parent: HTMLElement, book: StudioBook, markers: WheelMarker[], title: string): void {
        const host = parent.createDiv({ cls: 'ert-marker-wheel' });
        const wheel = buildMarkerWheel(parent.ownerDocument, book, markers, this.selectedId);
        const { svg } = wheel;
        svg.setAttribute('role', 'img');
        setAccessibleLabel(svg, t('markers.wheelLabel', { book: title }));
        host.appendChild(svg);
        this.wheelObserver = watchWheelScale(svg, scale => wheel.layout(scale));
        svg.addEventListener('click', event => {
            const target = event.target as Element;
            const dot = target.closest<SVGGElement>('.ert-marker-wheel-dot');
            if (dot?.dataset.markerId) {
                // A second click on the selected marker clears it, as its number on the card does.
                this.select(dot.dataset.markerId === this.selectedId ? null : dot.dataset.markerId, false);
                return;
            }
            const wedge = target.closest<SVGPathElement>('.ert-studio-wedge');
            if (!wedge) return;
            // A scene with several markers: each click moves to the next one, and a click past the last clears.
            const index = Number(wedge.dataset.sceneIndex);
            const here = markers.filter(marker => marker.source === index || marker.linked === index);
            if (!here.length) return;
            const at = here.findIndex(marker => marker.id === this.selectedId);
            this.select(at === here.length - 1 ? null : here[at + 1].id, false);
        });
    }

    private renderRecovery(parent: HTMLElement, folder: string): void {
        const failures = this.store.failures();
        if (!this.showingRecovery && !failures.some(marker => marker.bookFolder === folder)) return;
        for (const failed of failures) {
            const bar = parent.createDiv({ cls: 'ert-marker-recovery', attr: { role: 'status' } });
            bar.createEl('p', { text: t('markers.unsaved'), cls: 'ert-marker-muted' });
            bar.createEl('p', { text: failed.note });
            const actions = bar.createDiv({ cls: 'ert-marker-actions' });
            button(actions, t('markers.retry'), () => this.perform(this.store.retry(failed))).addClass('ert-marker-text-action');
            menuButton(actions, t('markers.recoveryActions'), menu => {
                menu.addItem(item => item.setTitle(t('markers.edit')).setIcon('pencil').onClick(() => {
                    new MarkerNoteModal(this.app, failed.note, note => this.store.editFailure(failed, note)).open();
                }));
                menu.addItem(item => item.setTitle(t('markers.copy')).setIcon('copy').onClick(() => {
                    const clipboard = parent.ownerDocument.defaultView?.navigator.clipboard;
                    if (clipboard) this.perform(clipboard.writeText(failed.note).then(() => new Notice(t('markers.copied'))));
                }));
                menu.addItem(item => item.setTitle(t('markers.discard')).setIcon('trash-2').onClick(() => this.perform(this.store.discardFailure(failed))));
            });
        }
    }

    private label(scene: MarkerScene | undefined): string {
        if (!scene) return t('markers.missing');
        return scene.kind === 'Sketch' ? scene.file.basename + ' · ' + t('markers.sketch') : scene.file.basename;
    }

    private async highlight(marker: ManuscriptMarker, file: TFile): Promise<OpenMatchHighlight | undefined> {
        if (!marker.anchor) return;
        const saved = await this.app.vault.cachedRead(file);
        const source = liveSceneSource(this.app, file, () => saved)();
        const body = proseBody(source);
        const range = locatePassage(body, marker.anchor);
        if (!range) return;
        const offset = source.length - body.length;
        return { content: source, matches: [[range[0] + offset, range[1] + offset]] };
    }

    private sceneLink(
        parent: HTMLElement, scene: MarkerScene, sourceMarker?: ManuscriptMarker,
    ): void {
        const { file } = scene;
        const link = parent.createEl('a', {
            cls: 'internal-link ert-marker-scene-link', text: this.label(scene), // SAFE: Obsidian's native internal-link class.
            attr: { href: file.path, 'data-href': file.path },
        });
        const follow = async (event: MouseEvent) => {
            const newLeaf = Keymap.isModEvent(event);
            const highlight = sourceMarker ? await this.highlight(sourceMarker, file).catch(() => undefined) : undefined;
            if (!newLeaf) {
                await openOrRevealFile(this.app, file, false, highlight);
                return;
            }
            const workspace = this.app.workspace;
            const previousView = workspace.getActiveViewOfType(MarkdownView);
            await workspace.openLinkText(file.path, '', newLeaf, highlight ? { eState: { match: highlight } } : undefined);
            if (highlight && workspace.getActiveViewOfType(MarkdownView) !== previousView) {
                await revealHighlight(this.app, file, highlight);
            }
        };
        const activate = (event: MouseEvent) => {
            event.preventDefault();
            event.stopPropagation();
            this.perform(follow(event));
        };
        link.onclick = activate;
        link.onauxclick = event => { if (event.button === 1) activate(event); };
    }

    private draftFocus(): () => void {
        const workspace = this.app.workspace;
        // Sidebar clicks make activeEditor null while the draft is still open in the main split or a pop-out.
        const leaf = workspace.getActiveViewOfType(MarkdownView)?.leaf ?? workspace.getMostRecentLeaf();
        if (!(leaf?.view instanceof MarkdownView) || leaf.view.getMode() !== 'source') return () => undefined;
        const { file, editor } = leaf.view;
        const view = findEditorView(this.plugin, editor);
        if (!file || this.currentFile !== file || !view) return () => undefined;
        const { doc, selection } = view.state;
        const { scrollTop, scrollLeft } = view.scrollDOM;
        return () => view.dom.ownerDocument.defaultView?.requestAnimationFrame(() => {
            const active = workspace.getActiveViewOfType(ItemView)?.leaf;
            if (!view.dom.isConnected || !(leaf.view instanceof MarkdownView) || leaf.view.file !== file
                || (active !== leaf && (active !== this.leaf || workspace.getMostRecentLeaf() !== leaf))
                || view.state.doc !== doc || !view.state.selection.eq(selection)
                || view.dom.ownerDocument.activeElement?.closest('.modal-container, .menu')) return;
            workspace.setActiveLeaf(leaf, { focus: false });
            const targetWin = view.dom.ownerDocument.defaultView;
            if (targetWin && targetWin !== this.contentEl.ownerDocument.defaultView) {
                targetWin.focus();
            }
            view.contentDOM.focus({ preventScroll: true });
            view.scrollDOM.scrollTop = scrollTop;
            view.scrollDOM.scrollLeft = scrollLeft;
        });
    }

    private openCreateSketch(marker: ManuscriptMarker, returnFocus: () => void): void {
        const save = async (title: string) => {
            const result = await this.store.createLinkedSketch(marker, () => createMarkerSketch(this.plugin, marker, title));
            if (result === 'retry') new Notice(t('markers.sketchLinkFailed'));
            if (result === 'retry-this-session') new Notice(t('markers.sketchLinkRetryThisSession'), 12000);
        };
        new MarkerNoteModal(this.app, '', save, t('markers.createSketchTitle'), {
            label: t('markers.sketchTitle'),
            submit: t('markers.createSketchSave'),
            onSaved: returnFocus,
        }).open();
    }

    private renderSketchRetry(parent: HTMLElement, marker: ManuscriptMarker, sceneId: string, notes: MarkerScene[]): void {
        const row = parent.createDiv({ cls: 'ert-marker-sketch-retry' });
        row.createEl('p', { text: t('markers.sketchLinkPending'), cls: 'ert-marker-muted' });
        const sketch = uniqueScene(notes, sceneId);
        if (sketch && (sketch.kind === 'Sketch' || sketch.kind === 'Scene')) this.sceneLink(row, sketch);
        button(row, t('markers.retrySketchLink'), () => {
            const returnFocus = this.draftFocus();
            const canLink = (id: string) => {
                const target = uniqueScene(bookNotes(this.plugin, marker.bookFolder), id);
                return !!target && (target.kind === 'Sketch' || target.kind === 'Scene')
                    && booksForFile(target.file.path, this.plugin.settings.books).length === 1;
            };
            this.perform(this.store.retrySketchLink(marker, canLink).then(returnFocus));
        }).addClass('ert-marker-text-action');
    }

    private renderMarker(
        parent: HTMLElement, marker: ManuscriptMarker, source: MarkerScene | undefined,
        linked: MarkerScene | undefined, notes: MarkerScene[], number: number | undefined,
    ): void {
        const card = parent.createEl('article', { cls: 'ert-marker-entry', attr: { 'data-marker-id': marker.id } });
        const title = card.createDiv({ cls: 'ert-marker-entry-heading' });
        const note = title.createEl('h3', { cls: 'ert-marker-note' });
        if (number === undefined) {
            markerGlyph(note, 'bookmark');
        } else {
            // Whole book: the marker's numbered circle, as the wheel shows it.
            const selected = marker.id === this.selectedId;
            card.toggleClass('is-selected', selected);
            const hue = markerColor(number, selected, this.selectedId !== null);
            if (hue) card.style.setProperty('--ert-marker-hue', hue); // SAFE: CSS custom property carrying the marker's theme color to markers.css
            const badge = note.createEl('button', {
                cls: 'ert-marker-number',
                attr: { type: 'button', 'aria-pressed': String(selected), 'data-marker-id': marker.id },
            });
            const doc = card.ownerDocument;
            const icon = doc.createElementNS(SVG_NS, 'svg');
            icon.setAttribute('viewBox', '-10 -10 20 20');
            icon.setAttribute('aria-hidden', 'true');
            icon.appendChild(markerDot(doc, number, 0, 0, 'source'));
            badge.appendChild(icon);
            const label = t('markers.showOnWheel', { number: String(number) });
            setAccessibleLabel(badge, label);
            setTooltip(badge, label);
            badge.onClickEvent(() => this.select(selected ? null : marker.id, true));
        }
        note.createSpan({ text: marker.note });
        if (marker.anchor) card.createEl('blockquote', { text: marker.anchor.excerpt, cls: 'ert-marker-quote' });

        const route = card.createDiv({ cls: 'ert-marker-route' });
        route.toggleClass('is-unlinked', !marker.linkedSceneId);
        const endpoints = route.createEl('dl', { cls: 'ert-marker-endpoints' });
        const sourceRow = endpoints.createDiv({ cls: 'ert-marker-endpoint' });
        const sourceLabel = sourceRow.createEl('dt');
        markerGlyph(sourceLabel, 'map-pin');
        sourceLabel.createSpan({ text: t('markers.source') });
        const origin = sourceRow.createEl('dd');
        if (source) this.sceneLink(origin, source, marker);
        else origin.setText(t('markers.missing'));
        if (marker.linkedSceneId) {
            const linkedRow = endpoints.createDiv({ cls: 'ert-marker-endpoint' });
            const linkedLabel = linkedRow.createEl('dt');
            markerGlyph(linkedLabel, 'link-2');
            linkedLabel.createSpan({ text: t('markers.linkedShort') });
            const destination = linkedRow.createEl('dd');
            if (linked) this.sceneLink(destination, linked);
            else destination.setText(t('markers.missing'));
        }

        const detached = card.createEl('p', { text: t('markers.detached'), cls: 'ert-marker-muted' });
        detached.hidden = true;
        const quickActions = card.createDiv({ cls: 'ert-marker-quick-actions' });
        const reanchor = button(quickActions, t('markers.reanchor'), () => {
            const editor = this.app.workspace.activeEditor;
            let anchor = source && editor?.file === source.file && editor.editor ? selectedPassage(editor.editor) : undefined;
            if (!anchor && source?.file === this.currentFile) this.app.workspace.iterateAllLeaves(leaf => {
                if (!anchor && leaf.view instanceof MarkdownView && leaf.view.file === source?.file) {
                    anchor = selectedPassage(leaf.view.editor);
                }
            });
            if (anchor) this.perform(this.store.update(marker, { anchor }));
            else new Notice(t('markers.selectToReanchor'));
        });
        reanchor.addClass('ert-marker-text-action');
        reanchor.hidden = true;
        if (source && marker.anchor) {
            void this.highlight(marker, source.file).then(highlight => {
                detached.hidden = !!highlight;
                reanchor.hidden = !!highlight || this.currentFile !== source.file;
            }).catch(() => { detached.hidden = false; });
        }
        const retryId = this.store.pendingSketchLink(marker.id);
        const pick = (asSource: boolean) => {
            const returnFocus = this.draftFocus();
            const create = !asSource && source && !marker.linkedSceneId && !retryId
                ? () => this.openCreateSketch(marker, returnFocus) : undefined;
            const available = notes.filter(scene => scene.kind === 'Scene' && scene.id && scene.id !== marker.sourceSceneId
                && uniqueScene(notes, scene.id) && booksForFile(scene.file.path, this.plugin.settings.books).length === 1);
            if (!available.length && !create) { new Notice(t('markers.noTargets')); return; }
            new MarkerScenePicker(this.app, available, scene => {
                if (!scene.id) return;
                if (!asSource) {
                    const fresh = bookNotes(this.plugin, marker.bookFolder);
                    const target = callbackScenes(this.plugin, marker.bookFolder, fresh, new Set([scene.id])).get(scene.id);
                    if (target?.file !== scene.file || target.kind !== 'Scene') {
                        new Notice(t('markers.changed'));
                        return;
                    }
                }
                const changes = asSource
                    ? { sourceSceneId: scene.id, linkedSceneId: marker.linkedSceneId === scene.id ? null : marker.linkedSceneId }
                    : { linkedSceneId: scene.id };
                this.perform(this.store.update(marker, changes));
            }, t(asSource ? 'markers.reattach' : 'markers.link'), create).open();
        };
        if (!source) button(quickActions, t('markers.reattach'), () => pick(true)).addClass('ert-marker-text-action');
        if (retryId) this.renderSketchRetry(route, marker, retryId, notes);
        if (!marker.linkedSceneId && !retryId) {
            const pending = route.createDiv({ cls: 'ert-marker-link-action' });
            markerGlyph(pending, 'link-2');
            button(pending, t('markers.linkAction'), () => pick(false)).addClass('ert-marker-text-action');
        }
        menuButton(title, t('markers.markerActions'), menu => {
            const provider = taskProvider(this.app);
            const inActiveBook = () => {
                const book = getActiveBook(this.plugin.settings);
                return !!book && normalizePath(book.sourceFolder) === marker.bookFolder;
            };
            if (source && provider && inActiveBook()) {
                const openTask = async () => {
                    const link = { markerId: marker.id, bookFolder: marker.bookFolder };
                    const tasks = provider.markerTasksV1;
                    const check = () => {
                        if (taskProvider(this.app) !== provider || !sameMarker(this.store.list(), marker)
                            || !inActiveBook()) {
                            throw new Error(t('markers.taskChanged'));
                        }
                    };
                    const existing = await tasks.lookup(link);
                    check();
                    if (existing) {
                        if (existing.sceneId !== marker.sourceSceneId) throw new Error(t('markers.taskChanged'));
                        if (existing.status === 'completed') new Notice(t('markers.taskDone'));
                        else await provider.openPendingEditsPanel();
                        return;
                    }
                    new MarkerNoteModal(this.app, '', async text => {
                        check();
                        const input = privateTask(marker, text);
                        await tasks.create(input);
                        const saved = await tasks.lookup(link);
                        if (saved?.sceneId !== input.sceneId || saved.text !== input.text) throw new Error(t('markers.taskChanged'));
                        try { await provider.openPendingEditsPanel(); }
                        catch { new Notice(t('markers.taskSaved')); }
                    }, t('markers.privateTask'), { label: t('markers.taskPrompt'), submit: t('markers.taskCreate') }).open();
                };
                menu.addItem(item => item.setTitle(t('markers.privateTask')).setIcon('list-checks')
                    .onClick(() => this.perform(openTask())));
            }
            menu.addItem(item => item.setTitle(t('markers.edit')).setIcon('pencil').onClick(() => {
                new MarkerNoteModal(this.app, marker.note, note => this.store.update(marker, { note })).open();
            }));
            if (marker.linkedSceneId) {
                menu.addItem(item => item.setTitle(t('markers.changeLink')).setIcon('link').onClick(() => pick(false)));
                menu.addItem(item => item.setTitle(t('markers.unlink')).setIcon('unlink').onClick(() => {
                    this.perform(this.store.update(marker, { linkedSceneId: null }));
                }));
            }
            if (retryId) menu.addItem(item => item.setTitle(t('markers.keepSketchUnlinked')).setIcon('unlink')
                .onClick(() => this.perform(this.store.keepSketchUnlinked(marker.id))));
            menu.addSeparator();
            menu.addItem(item => item.setTitle(t('markers.delete')).setIcon('trash-2').setWarning(true).onClick(() => {
                const confirm = new Modal(this.app);
                confirm.titleEl.setText('');
                confirm.modalEl.addClass('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-modal-shell--sm');
                confirm.contentEl.addClass('ert-modal-container', 'ert-stack');
                const header = createModalBar(confirm.contentEl, 'ert-modal-header');
                header.createDiv({ cls: 'ert-modal-title', text: t('markers.delete') });
                confirm.contentEl.createEl('p', { text: marker.note, cls: 'ert-modal-subtitle' });
                const controls = confirm.contentEl.createDiv({ cls: 'ert-modal-actions ert-marker-actions' });
                button(controls, t('markers.cancel'), () => confirm.close());
                const delBtn = button(controls, t('markers.delete'), () => { confirm.close(); this.perform(this.store.delete(marker)); });
                delBtn.addClass('ert-btn--destructive');
                confirm.open();
            }));
        });
    }
}
