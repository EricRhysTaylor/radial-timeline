import { App, FuzzySuggestModal, ItemView, MarkdownView, Modal, normalizePath, Notice, TFile, WorkspaceLeaf } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { sanitizeFileName } from '../onboarding/paths';
import { liveSceneSource } from '../sceneTime/SceneTimePopover';
import { getActiveBook } from '../utils/books';
import { setAccessibleLabel } from '../utils/domTooltip';
import { openOrRevealFile, type OpenMatchHighlight } from '../utils/fileUtils';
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

export class MarkerNoteModal extends Modal {
    constructor(app: App, private note: string, private save: (note: string) => void, private heading = t('markers.edit')) { super(app); }

    onOpen(): void {
        this.setTitle(this.heading);
        const form = this.contentEl.createEl('form', { cls: 'ert-marker-note-form' });
        const input = setAccessibleLabel(form.createEl('input', { attr: { type: 'text' }, value: this.note }), t('markers.prompt'));
        form.createEl('button', { text: t('markers.save'), cls: 'ert-marker-submit', attr: { type: 'submit' } });
        form.onsubmit = event => {
            event.preventDefault();
            const note = input.value.trim();
            if (!note) return;
            this.close();
            this.save(note);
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

    private refresh(): void {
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

        body.createEl('h4', { text: book?.title || t('markers.title') });
        this.renderRecovery(body, folder);
        if (this.store.errorCount()) body.createEl('p', { text: t('markers.filesSkipped', { count: this.store.errorCount() }), cls: 'ert-marker-muted' });
        const toolbar = body.createDiv({ cls: 'ert-marker-actions' });
        button(toolbar, t('markers.addSidebar'), () => { if (current) this.add(current); }).disabled = currentNote?.kind !== 'Scene';
        button(toolbar, t('markers.export'), () => {
            if (!book) return;
            const title = sanitizeFileName(book.title).slice(0, 100) || t('markers.title');
            const source = formatMarkerExport(book.title || t('markers.title'), t('markers.snapshot'), t('markers.linked'),
                markers.map(marker => ({
                    marker, source: this.label(sceneFor(marker.sourceSceneId)),
                    linked: marker.linkedSceneId ? this.label(sceneFor(marker.linkedSceneId)) : undefined,
                })));
            this.perform(this.store.export(title + ' - Markers', source)
                .then(file => new Notice(t('markers.exported', { path: file.path }))));
        }).disabled = !markers.length;

        const scopes = body.createDiv({ cls: 'ert-marker-actions' });
        for (const scope of ['scene', 'book'] as const) {
            const control = button(scopes, t(scope === 'scene' ? 'markers.thisScene' : 'markers.wholeBook'), () => {
                this.filter = scope;
                this.render();
                this.contentEl.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
            });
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
            const bar = parent.createDiv({ cls: 'ert-marker-card', attr: { role: 'status' } });
            bar.createEl('p', { text: t('markers.unsaved'), cls: 'ert-marker-muted' });
            bar.createEl('p', { text: failed.note });
            const actions = bar.createDiv({ cls: 'ert-marker-actions' });
            button(actions, t('markers.retry'), () => this.perform(this.store.retry(failed)));
            button(actions, t('markers.edit'), () => new MarkerNoteModal(this.app, failed.note,
                note => this.store.editFailure(failed, note)).open());
            button(actions, t('markers.copy'), () => {
                const clipboard = parent.ownerDocument.defaultView?.navigator.clipboard;
                if (clipboard) this.perform(clipboard.writeText(failed.note).then(() => new Notice(t('markers.copied'))));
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

    private renderMarker(
        parent: HTMLElement, marker: ManuscriptMarker, source: MarkerScene | undefined,
        linked: MarkerScene | undefined, notes: MarkerScene[],
    ): void {
        const card = parent.createDiv({ cls: 'ert-marker-card' });
        card.createEl('p', { text: marker.note, cls: 'ert-marker-note' });
        const endpoints = card.createDiv({ cls: 'ert-marker-endpoints' });
        const detached = card.createEl('p', { text: t('markers.detached'), cls: 'ert-marker-muted' });
        detached.hidden = true;
        const jump = async (file: TFile) => {
            let highlight: OpenMatchHighlight | undefined;
            try { highlight = await this.highlight(marker, file); } catch { /* The file open will report an error if it is unavailable. */ }
            if (marker.anchor) detached.hidden = !!highlight;
            await openOrRevealFile(this.app, file, false, highlight);
            if (marker.anchor) reanchor.hidden = !!highlight;
        };
        endpoints.createSpan({ text: t('markers.source'), cls: 'ert-marker-muted' });
        if (source) button(endpoints, this.label(source), () => this.perform(jump(source.file)));
        else endpoints.createSpan({ text: t('markers.missing'), cls: 'ert-marker-muted' });
        if (marker.linkedSceneId) {
            endpoints.createSpan({ text: t('markers.linked'), cls: 'ert-marker-muted' });
            if (linked) button(endpoints, this.label(linked), () => this.perform(openOrRevealFile(this.app, linked.file)));
            else endpoints.createSpan({ text: t('markers.missing'), cls: 'ert-marker-muted' });
        }
        if (marker.anchor) card.createEl('blockquote', { text: marker.anchor.excerpt, cls: 'ert-marker-quote' });
        const quickActions = card.createDiv({ cls: 'ert-marker-actions' });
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
        if (!source) button(quickActions, t('markers.reattach'), () => pick(true));
        if (!marker.linkedSceneId) button(quickActions, t('markers.link'), () => pick(false));
        const details = card.createEl('details', { cls: 'ert-marker-more' });
        details.createEl('summary', { text: t('markers.more') });
        const actions = details.createDiv({ cls: 'ert-marker-actions' });
        if (marker.linkedSceneId) button(actions, t('markers.changeLink'), () => pick(false));
        if (marker.linkedSceneId) button(actions, t('markers.unlink'), () => this.perform(this.store.update(marker, { linkedSceneId: null })));
        button(actions, t('markers.edit'), () => new MarkerNoteModal(this.app, marker.note,
            note => this.perform(this.store.update(marker, { note }))).open());
        button(actions, t('markers.delete'), () => {
            const confirm = new Modal(this.app).setTitle(t('markers.delete'));
            confirm.contentEl.createEl('p', { text: marker.note });
            const controls = confirm.contentEl.createDiv({ cls: 'ert-marker-actions' });
            button(controls, t('markers.cancel'), () => confirm.close());
            button(controls, t('markers.delete'), () => { confirm.close(); this.perform(this.store.delete(marker)); });
            confirm.open();
        });
    }
}
