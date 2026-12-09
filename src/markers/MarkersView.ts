import { App, FuzzySuggestModal, ItemView, Keymap, MarkdownView, Menu, Modal, normalizePath, Notice, setIcon, TFile, WorkspaceLeaf } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { sanitizeFileName } from '../onboarding/paths';
import { liveSceneSource } from '../sceneTime/SceneTimePopover';
import { getActiveBook } from '../utils/books';
import { setAccessibleLabel, setTooltip } from '../utils/domTooltip';
import { openOrRevealFile, revealHighlight, type OpenMatchHighlight } from '../utils/fileUtils';
import { isPathInFolderScope } from '../utils/pathScope';
import { MarkerStore } from './MarkerStore';
import { formatMarkerExport, locatePassage, ManuscriptMarker, uniqueScene } from './model';
import { bookNotes, booksForFile, describeError, MarkerScene, markerScene, proseBody, selectedPassage } from './sceneContext';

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
    constructor(app: App, private note: string, private save: (note: string) => Promise<void> | void, private heading = t('markers.edit')) { super(app); }

    onOpen(): void {
        this.setTitle(this.heading);
        const form = this.contentEl.createEl('form', { cls: 'ert-marker-note-form' });
        const input = setAccessibleLabel(form.createEl('input', { attr: { type: 'text' }, value: this.note }), t('markers.prompt'));
        const submit = form.createEl('button', { text: t('markers.save'), cls: 'ert-marker-submit', attr: { type: 'submit' } });
        form.onsubmit = async event => {
            event.preventDefault();
            const note = input.value.trim();
            if (!note || submit.disabled) return;
            submit.disabled = true;
            try {
                await this.save(note);
                this.close();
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

class MarkerScenePicker extends FuzzySuggestModal<MarkerScene> {
    constructor(app: App, private scenes: MarkerScene[], private choose: (scene: MarkerScene) => void, prompt: string) {
        super(app);
        this.setPlaceholder(prompt);
    }
    getItems(): MarkerScene[] { return this.scenes; }
    getItemText(scene: MarkerScene): string { return scene.file.basename; }
    onChooseItem(scene: MarkerScene): void { this.choose(scene); }
}

export class MarkersView extends ItemView {
    private filter: 'scene' | 'book' = 'scene';
    private lastFile: TFile | null = null;
    private showingRecovery = false;
    private dispose: (() => void) | undefined;
    private timer: number | undefined;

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
        this.registerEvent(this.app.metadataCache.on('changed', file => this.refreshIfRelevant(file.path)));
        this.registerEvent(this.app.vault.on('create', file => this.refreshIfRelevant(file.path)));
        this.registerEvent(this.app.vault.on('rename', (file, oldPath) => {
            this.refreshIfRelevant(oldPath);
            this.refreshIfRelevant(file.path);
        }));
        this.registerEvent(this.app.vault.on('delete', file => this.refreshIfRelevant(file.path)));
        this.lastFile = this.app.workspace.getActiveFile();
        this.render();
    }

    async onClose(): Promise<void> {
        this.dispose?.();
        window.clearTimeout(this.timer);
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
        const books = file ? booksForFile(file.path, this.plugin.settings.books ?? []) : [];
        return books.length === 1 ? books[0] : getActiveBook(this.plugin.settings);
    }

    private refreshIfRelevant(path: string): void {
        const book = this.book;
        if (book && isPathInFolderScope(path, book.sourceFolder)) this.refresh();
    }

    refresh(): void {
        window.clearTimeout(this.timer);
        this.timer = window.setTimeout(() => this.render(), 80);
    }

    private perform(promise: Promise<unknown>): void {
        void promise.catch(error => new Notice(describeError(error)));
    }

    private render(): void {
        const body = this.contentEl;
        const priorScroll = body.scrollTop;
        body.empty();
        body.addClass('ert-marker-sidebar');
        const book = this.book;
        const folder = book ? normalizePath(book.sourceFolder) : '';
        const current = this.currentFile;
        const notes = folder ? bookNotes(this.plugin, folder) : [];
        const currentNote = notes.find(scene => scene.file === current);
        const currentId = currentNote?.id && uniqueScene(notes, currentNote.id) ? currentNote.id : undefined;
        const markers = this.store.list().filter(marker => marker.bookFolder === folder);
        const rank = new Map(notes.filter(note => note.kind === 'Scene').map((note, index) => [note.file, index]));
        const sceneFor = (id: string): MarkerScene | undefined => {
            const scene = uniqueScene(notes, id);
            return scene?.kind === 'Scene' || scene?.kind === 'Sketch' ? scene : undefined;
        };
        const order = (marker: ManuscriptMarker) => {
            const scene = sceneFor(marker.sourceSceneId);
            return scene ? (rank.get(scene.file) ?? notes.length) : notes.length + 1;
        };
        markers.sort((a, b) => order(a) - order(b) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));

        const header = body.createEl('header', { cls: 'ert-marker-header' });
        const title = header.createDiv({ cls: 'ert-marker-heading' });
        title.createEl('h2', { text: t('markers.title') });
        if (book?.title) title.createEl('p', { text: book.title, cls: 'ert-marker-book' });
        const tools = header.createDiv({ cls: 'ert-marker-tools' });
        iconButton(tools, 'plus', t('markers.add'), () => { if (current) this.add(current); })
            .disabled = currentNote?.kind !== 'Scene';
        menuButton(tools, t('markers.options'), menu => {
            menu.addItem(item => item.setTitle(t('markers.export')).setIcon('download')
                .setDisabled(!markers.length).onClick(() => {
                    const bookTitle = book?.title || t('markers.title');
                    const stem = sanitizeFileName(bookTitle).slice(0, 100) || t('markers.title');
                    const snapshot = formatMarkerExport(bookTitle, t('markers.snapshot'), t('markers.linked'),
                        markers.map(marker => ({
                            marker, source: this.label(sceneFor(marker.sourceSceneId)),
                            linked: marker.linkedSceneId ? this.label(sceneFor(marker.linkedSceneId)) : undefined,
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

        const list = this.filter === 'book' ? markers : markers.filter(marker => marker.sourceSceneId === currentId || marker.linkedSceneId === currentId);
        if (!list.length) body.createEl('p', { text: t(this.filter === 'scene' && !currentId ? 'markers.openScene' : 'markers.empty'), cls: 'ert-marker-muted' });
        for (const marker of list) this.renderMarker(body, marker, sceneFor(marker.sourceSceneId),
            marker.linkedSceneId ? sceneFor(marker.linkedSceneId) : undefined, notes);
        body.scrollTop = priorScroll;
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

    private renderMarker(
        parent: HTMLElement, marker: ManuscriptMarker, source: MarkerScene | undefined,
        linked: MarkerScene | undefined, notes: MarkerScene[],
    ): void {
        const card = parent.createEl('article', { cls: 'ert-marker-entry' });
        const title = card.createDiv({ cls: 'ert-marker-entry-heading' });
        const note = title.createEl('h3', { cls: 'ert-marker-note' });
        markerGlyph(note, 'bookmark');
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
        const pick = (asSource: boolean) => {
            const available = notes.filter(scene => scene.kind === 'Scene' && scene.id && scene.id !== marker.sourceSceneId
                && uniqueScene(notes, scene.id) && booksForFile(scene.file.path, this.plugin.settings.books ?? []).length === 1);
            if (!available.length) { new Notice(t('markers.noTargets')); return; }
            new MarkerScenePicker(this.app, available, scene => {
                if (!scene.id) return;
                const changes = asSource
                    ? { sourceSceneId: scene.id, linkedSceneId: marker.linkedSceneId === scene.id ? null : marker.linkedSceneId }
                    : { linkedSceneId: scene.id };
                this.perform(this.store.update(marker, changes));
            }, t(asSource ? 'markers.reattach' : 'markers.link')).open();
        };
        if (!source) button(quickActions, t('markers.reattach'), () => pick(true)).addClass('ert-marker-text-action');
        if (!marker.linkedSceneId) {
            const pending = route.createDiv({ cls: 'ert-marker-link-action' });
            markerGlyph(pending, 'link-2');
            button(pending, t('markers.linkAction'), () => pick(false)).addClass('ert-marker-text-action');
        }
        menuButton(title, t('markers.markerActions'), menu => {
            menu.addItem(item => item.setTitle(t('markers.edit')).setIcon('pencil').onClick(() => {
                new MarkerNoteModal(this.app, marker.note, note => this.store.update(marker, { note })).open();
            }));
            if (marker.linkedSceneId) {
                menu.addItem(item => item.setTitle(t('markers.changeLink')).setIcon('link').onClick(() => pick(false)));
                menu.addItem(item => item.setTitle(t('markers.unlink')).setIcon('unlink').onClick(() => {
                    this.perform(this.store.update(marker, { linkedSceneId: null }));
                }));
            }
            menu.addSeparator();
            menu.addItem(item => item.setTitle(t('markers.delete')).setIcon('trash-2').setWarning(true).onClick(() => {
                const confirm = new Modal(this.app).setTitle(t('markers.delete'));
                confirm.contentEl.createEl('p', { text: marker.note });
                const controls = confirm.contentEl.createDiv({ cls: 'ert-marker-actions' });
                button(controls, t('markers.cancel'), () => confirm.close());
                button(controls, t('markers.delete'), () => { confirm.close(); this.perform(this.store.delete(marker)); });
                confirm.open();
            }));
        });
    }
}
