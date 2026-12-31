/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Writing Studio: Reading View
 * ----------------------------
 * The active book as one continuous manuscript, read straight from its scene
 * notes, with the book's wheel and contents on the left and the scene being
 * read on the right. The layout follows the Community book reader:
 * - Left rail: the compact wheel, a caption naming a scene, the contents.
 *   Choosing a wedge or an entry scrolls the manuscript to that scene.
 * - Center: the manuscript, with the current location and previous/next by
 *   the reading header. Scope (whole book, chapter, scene) and step unit
 *   (scene, chapter) are independent.
 * - Right rail: the scene being read, and Open source note.
 * Narrow panes fold the navigator into a strip above the manuscript and the
 * scene details behind a header button (container queries, writing-studio.css).
 *
 * The prose is rendered with Obsidian's own Markdown renderer from each scene
 * note's body. An edit to a scene note re-renders that scene in place; a
 * change to the book's order, chapters or acts rebuilds the manuscript at the
 * scene being read. Nothing is exported and nothing is written to the notes.
 */

import { Component, ItemView, Keymap, MarkdownRenderer, MarkdownView, TFile, getFrontMatterInfo, setIcon, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { clearPlaceChanges, placeChanges, placeControls } from '../sceneTime/ChangePlaceModal';
import { openSceneWhen } from '../sceneTime/SceneWhenModal';
import { getActiveBook } from '../utils/books';
import { bookSetup } from '../utils/bookSetup';
import { bookChapterContext } from '../utils/timelineChapters';
import { isPathInFolderScope } from '../utils/pathScope';
import { stripEditorialistReviewBlocks } from '../utils/manuscriptSanitize';
import { extractCountableBodyText, formatExportWhen } from '../utils/manuscript';
import { countWords } from '../utils/text';
import { toRomanNumeral } from '../utils/romanNumerals';
import { setAccessibleLabel, setTooltip } from '../utils/domTooltip';
import { assignSubplotColors, bookOwnSubplotColors, paintPalette, SUBPLOT_COLORS_CHANGED_EVENT, subplotColorCss, subplotColorOn } from '../renderer/utils/subplotColors';
import { createSceneTitleInk } from '../renderer/utils/sceneTitleInk';
import { WRITING_STUDIO_VIEW_TYPE } from './constants';
import { actStarts, beatAt, beatsInScene, buildOutline, buildStudioBook, chapterAt, chapterIsSceneLabel, chapterTitleIsNumber, scopeRange, stepTarget, type OutlineLeaf, type StudioBook, type StudioScene, type StudioScope, type StudioUnit } from './studioModel';
import { buildStudioWheel, wheelSubplotOrder, type StudioWheelHandle } from './studioWheel';
import { closeCuePopover, liveSceneSource, openCuePopover } from '../sceneTime/SceneTimePopover';
import { quoteRange } from '../sceneTime/readingRuler';
import { createRenderedStrip, drawRenderedStrip, followReading, sceneEnd, storyTimeSpan, stripClasses, type StripBlock } from '../sceneTime/timeStrip';
import { paragraphMarkKind } from '../timetable/readerRail';
import type { SceneTimeChange } from '../sceneTime/SceneTimeService';

import { StudioReview } from './StudioReview';
import { inMarginWindow, type MarginMode } from './reviewModel';
import { roundReplyDialog } from './roundReplyDialog';
declare const __RT_ROUND_IMPORT__: boolean;
import { label as reviewLabel } from './reviewStore';

interface StudioState {
    scenePath?: string;
    scope?: StudioScope;
}

/** How far down the reading column a scene must reach to be the one being read. */
const READING_LINE = 0.3;
/** How long the reading position must rest before the source split follows it, in ms. */
const FOLLOW_DELAY_MS = 300;
/** After a keystroke in the source split, how long it holds its scene, in ms. */
const TYPING_HOLD_MS = 2000;
const MODEL_REFRESH_MS = 500;
const PROSE_REFRESH_MS = 250;

/** "Act II". Acts in the studio model are always 1 or more. */
function actLabel(act: number): string {
    return t('ui.writingStudio.act', { n: toRomanNumeral(act) ?? String(act) });
}

interface RenderedScene {
    section: HTMLElement;
    prose: HTMLElement;
    component: Component | null;
    words: number | null;
    /** The scene note's text as rendered, for its Scene time strip; null until read. */
    source: string | null;
    strip: HTMLElement | null;
    /** The When, Duration and decisions its strip was drawn from (SceneTimeService.stamp); null until drawn. */
    stamp: string | null;
    revision?: number;
    load?: number;
}

export class WritingStudioView extends ItemView {
    navigation = true;

    private book: StudioBook | null = null;
    private bookTitle = '';
    private mode: MarginMode = 'read';
    private review?: StudioReview;
    private reviewBook = '';
    private showFacts = false;
    private marginWidth = 0;
    private readonly visibleScenes = new Set<number>();
    private sceneObserver?: IntersectionObserver;
    private marginRevision = 0;
    private sourceFolder = '';
    private current = 0;
    private readingScope: StudioScope = 'book';
    private pendingScenePath: string | null = null;
    private loadToken = 0;
    private rendered = new Map<number, RenderedScene>();
    /** Re-marks the Scene time ticks read, current or unread after the strips change. */
    private timeFollow: () => void = () => {};
    /** Listeners on controls inside a region that is rebuilt; replaced with the region. */
    private regionEvents = new Map<'head' | 'details' | 'text', Component>();
    private range = { first: 0, last: -1 };

    private rootEl!: HTMLElement;
    private navEl!: HTMLElement;
    private stripKickerEl!: HTMLElement;
    private stripTitleEl!: HTMLElement;
    private stripActionEl!: HTMLElement;
    private wheelHostEl!: HTMLElement;
    private captionEl!: HTMLElement;
    private contentsEl!: HTMLElement;
    private mainEl!: HTMLElement;
    private headEl!: HTMLElement;
    private textEl!: HTMLElement;
    private detailsEl!: HTMLElement;
    private wheel: StudioWheelHandle | null = null;
    private hovered: number | null = null;
    /** A scene's wedge color: its primary subplot's timeline color. Set with the wheel. */
    private chipInk = createSceneTitleInk();
    private sceneColor: (scene: StudioScene) => string = () => {
        throw new Error('Writing Studio: a scene color was read before the wheel was built.');
    };
    /** Chapters folded in the contents; kept while the view is open. */
    private foldedChapters = new Set<number>();

    /** Set by a jump: the scene stays current until the author scrolls themselves. */
    private pinned: number | null = null;
    private scrollFrame = 0;
    private modelTimer: number | null = null;
    private proseTimers = new Map<string, number>();
    /**
     * The split beside the studio that Open source note opened. It follows the
     * scene being read until the author closes it or opens another note in it.
     */
    private sourceLeaf: WorkspaceLeaf | null = null;
    private followTimer: number | null = null;
    /** The last keystroke in the source split (Date.now()). */
    private sourceTypedAt = 0;

    constructor(leaf: WorkspaceLeaf, private plugin: RadialTimelinePlugin) {
        super(leaf);
    }

    getViewType(): string {
        return WRITING_STUDIO_VIEW_TYPE;
    }

    getDisplayText(): string {
        return this.bookTitle ? t('ui.writingStudio.tabTitle', { book: this.bookTitle }) : t('ui.writingStudio.title');
    }

    getIcon(): string {
        return 'book-open-text';
    }

    getState(): Record<string, unknown> {
        const scene = this.book?.scenes[this.current];
        return { scenePath: scene?.path ?? this.pendingScenePath ?? undefined, scope: this.readingScope };
    }

    async setState(state: unknown, result: ViewStateResult): Promise<void> {
        const next = (state ?? {}) as StudioState; // SAFE: a fresh tab has no saved state; each field is checked below
        if (next.scope === 'book' || next.scope === 'chapter' || next.scope === 'scene') this.readingScope = next.scope;
        if (typeof next.scenePath === 'string' && next.scenePath.length > 0) {
            this.pendingScenePath = next.scenePath;
            if (this.book) {
                const index = this.book.scenes.findIndex(scene => scene.path === next.scenePath);
                if (index >= 0) this.goTo(index);
            }
        }
        await super.setState(state, result);
    }

    /** Re-read the book and its chapters, staying at the scene being read. */
    refreshBook(): void {
        void this.reload();
    }

    /** Open at a scene of the book being read (from the timeline or Timetable). */
    showScene(path: string): void {
        this.pendingScenePath = path;
        if (!this.book) return;
        const index = this.book.scenes.findIndex(scene => scene.path === path);
        if (index >= 0) this.goTo(index);
        else void this.reload();
    }

    async onOpen(): Promise<void> {
        this.contentEl.empty();
        this.contentEl.addClass('ert-studio-host');
        this.buildShell();
        this.registerLiveUpdates();
        this.app.workspace.onLayoutReady(() => { void this.reload(); });
    }

    async onClose(): Promise<void> {
        // A time mark's popover lives on document.body: it closes with the view whose mark opened it.
        closeCuePopover(this.containerEl);
        this.loadToken++;
        this.unloadRendered();
        if (this.modelTimer !== null) window.clearTimeout(this.modelTimer);
        for (const timer of this.proseTimers.values()) window.clearTimeout(timer);
        this.proseTimers.clear();
        if (this.scrollFrame) window.cancelAnimationFrame(this.scrollFrame);
        if (this.followTimer !== null) window.clearTimeout(this.followTimer);
    }

    // ── Shell ────────────────────────────────────────────────────────────

    private buildShell(): void {
        this.rootEl = this.contentEl.createDiv({ cls: 'ert-studio' });

        this.navEl = setAccessibleLabel(this.rootEl.createEl('nav', { cls: 'ert-studio__nav' }), t('ui.writingStudio.navLabel'));
        const strip = this.navEl.createEl('button', { cls: 'ert-studio__strip', attr: { type: 'button', 'aria-expanded': 'false' } });
        const stripText = strip.createSpan({ cls: 'ert-studio__strip-text' });
        this.stripKickerEl = stripText.createSpan({ cls: 'ert-studio__strip-kicker' });
        this.stripTitleEl = stripText.createSpan({ cls: 'ert-studio__strip-title' });
        this.stripActionEl = strip.createSpan({ cls: 'ert-studio__strip-action', text: t('ui.writingStudio.stripTimeline') });
        setIcon(strip.createSpan({ cls: 'ert-studio__strip-arrow' }), 'chevron-down');
        this.registerDomEvent(strip, 'click', () => this.setNavOpen(this.rootEl.dataset.navOpen !== 'true'));

        const panel = this.navEl.createDiv({ cls: 'ert-studio__nav-panel' });
        this.wheelHostEl = panel.createDiv({ cls: 'ert-studio__wheel' });
        this.registerDomEvent(this.wheelHostEl, 'pointerover', event => {
            if ((event as PointerEvent).pointerType !== 'touch') this.wheel?.previewScene(event.target as Element);
            const index = Number((event.target as Element).closest('[data-scene-index]')?.getAttribute('data-scene-index'));
            const hovered = Number.isInteger(index) ? index : null;
            if (hovered === this.hovered) return;
            this.hovered = hovered;
            this.renderCaption();
        });
        this.registerDomEvent(this.wheelHostEl, 'pointermove', () => this.wheel?.continueCrossing());
        this.registerDomEvent(this.wheelHostEl, 'pointerleave', () => {
            this.wheel?.previewScene(null);
            this.hovered = null;
            this.renderCaption();
        });
        this.registerDomEvent(this.wheelHostEl, 'click', (event: MouseEvent) => {
            const index = Number((event.target as Element).closest('[data-scene-index]')?.getAttribute('data-scene-index'));
            if (!Number.isInteger(index)) return;
            this.setNavOpen(false);
            this.goTo(index);
        });
        this.captionEl = panel.createDiv({ cls: 'ert-studio__caption' });
        this.contentsEl = panel.createDiv({ cls: 'ert-studio__contents' });

        this.mainEl = this.rootEl.createDiv({ cls: 'ert-studio__main' });
        this.headEl = this.mainEl.createEl('header', { cls: 'ert-studio__head' });
        this.textEl = this.mainEl.createEl('article', { cls: 'ert-studio__text' });
        this.registerDomEvent(this.textEl, 'click', (event: MouseEvent) => this.followLink(event));

        this.detailsEl = setAccessibleLabel(this.rootEl.createEl('aside', { cls: 'ert-studio__details' }), t('ui.writingStudio.details'));
        // In a narrow pane the details float over the text: a click anywhere else, or Escape, puts them away.
        this.registerDomEvent(this.rootEl, 'pointerdown', (event: PointerEvent) => {
            const target = event.target as Element;
            if (this.rootEl.dataset.navOpen === 'true' && !this.navEl.contains(target)) this.setNavOpen(false);
            if (this.rootEl.dataset.detailsOpen !== 'true') return;
            if (this.detailsEl.contains(target) || target.closest('.ert-studio__details-toggle')) return;
            this.setDetailsOpen(false);
        });
        this.registerDomEvent(this.rootEl, 'keydown', (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented ||
                this.detailsEl.querySelector('[aria-haspopup="menu"][aria-expanded="true"]')) return;
            if (this.rootEl.dataset.navOpen === 'true') {
                this.setNavOpen(false);
                this.navEl.querySelector<HTMLButtonElement>('.ert-studio__strip')?.focus({ preventScroll: true });
            } else if (this.rootEl.dataset.detailsOpen === 'true') {
                this.setDetailsOpen(false);
                this.headEl.querySelector<HTMLButtonElement>('.ert-studio__details-toggle')?.focus({ preventScroll: true });
            }
        });

        this.registerDomEvent(this.mainEl, 'scroll', () => this.scheduleSpy(), { passive: true });
        // Any reading gesture of the author's own releases a jump's pin.
        for (const type of ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const) {
            this.registerDomEvent(this.mainEl, type, () => { this.pinned = null; }, { passive: true });
        }
    }

    private setNavOpen(open: boolean): void {
        if (open) {
            if (this.rootEl.dataset.detailsOpen === 'true') this.setDetailsOpen(false);
            this.rootEl.dataset.navOpen = 'true';
        } else delete this.rootEl.dataset.navOpen;
        this.navEl.querySelector('.ert-studio__strip')?.setAttribute('aria-expanded', String(open));
        this.stripActionEl.setText(open ? t('ui.writingStudio.stripClose') : t('ui.writingStudio.stripTimeline'));
    }

    private setDetailsOpen(open: boolean): void {
        if (open) {
            if (this.rootEl.dataset.navOpen === 'true') this.setNavOpen(false);
            this.rootEl.dataset.detailsOpen = 'true';
        } else delete this.rootEl.dataset.detailsOpen;
        this.headEl.querySelector('.ert-studio__details-toggle')?.setAttribute('aria-expanded', String(open));
    }

    private showMessage(text: string): void {
        this.unloadRendered();
        this.book = null;
        this.wheel = null;
        this.wheelHostEl.empty();
        this.captionEl.empty();
        this.contentsEl.empty();
        this.headEl.empty();
        this.detailsEl.empty();
        this.textEl.empty();
        this.textEl.createDiv({ cls: 'ert-studio__message', text });
        this.stripKickerEl.setText('');
        this.stripTitleEl.setText(t('ui.writingStudio.title'));
    }

    // ── Loading ──────────────────────────────────────────────────────────

    /** Read the active book and render it at the scene being read. */
    private async reload(): Promise<void> {
        const token = ++this.loadToken;
        const profile = getActiveBook(this.plugin.settings);
        if (!profile || !profile.sourceFolder) {
            this.bookTitle = '';
            this.showMessage(t('ui.writingStudio.noBook'));
            return;
        }
        const keepPath = this.pendingScenePath ?? this.book?.scenes[this.current]?.path ?? null;
        const items = await this.plugin.getSceneData({ sourcePath: profile.sourceFolder });
        if (token !== this.loadToken) return;
        const book = buildStudioBook(items, bookChapterContext(profile));
        this.bookTitle = profile.title;
        this.sourceFolder = profile.sourceFolder;
        // The tab title names the book.
        (this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.(); // SAFE: Obsidian's untyped leaf header refresh, as InquiryView and TimeLineView use it.
        if (book.scenes.length === 0) {
            this.showMessage(t('ui.writingStudio.noScenes'));
            return;
        }
        this.book = book;
        if (this.reviewBook !== profile.id) {
            if (this.review) this.removeChild(this.review);
            this.review = undefined;
            this.reviewBook = profile.id;
            const saved: unknown = this.app.loadLocalStorage('ert-studio-mode-' + profile.id);
            this.mode = saved === 'read' || saved === 'review' || saved === 'time' ? saved :
                this.plugin.settings.showSceneTimeCueBar === false ? 'read' : 'time';
            this.showFacts = false;
            if (this.mode === 'review') this.startReview();
        }
        const found = keepPath ? book.scenes.findIndex(scene => scene.path === keepPath) : -1;
        this.current = found >= 0 ? found : Math.min(this.current, book.scenes.length - 1);
        this.pendingScenePath = null;
        this.renderNavigator(profile);
        await this.renderManuscript(token);
    }

    private registerLiveUpdates(): void {
        // Scene time ticks: read above the header's line, the paragraph under it current, unread below.
        const follow = followReading(this.mainEl, () => this.headEl.getBoundingClientRect().bottom);
        this.timeFollow = follow.update;
        this.register(follow.release);
        // Scene time strips follow the author's decisions and the column's width.
        if (this.plugin.sceneTime) this.register(this.plugin.sceneTime.subscribe(change => this.sceneTimeChanged(change)));
        const win = this.contentEl.ownerDocument.defaultView;
        if (win) {
            // Very short scenes can put several more passages in the same viewport.
            const visible = this.visibleScenes;
            this.sceneObserver = new win.IntersectionObserver(entries => {
                let changed = false;
                for (const entry of entries) {
                    const index = Number(entry.target.getAttribute('data-scene-index'));
                    if (this.rendered.get(index)?.section !== entry.target || visible.has(index) === entry.isIntersecting) continue;
                    if (entry.isIntersecting) visible.add(index);
                    else visible.delete(index);
                    if (Math.abs(index - this.current) > 1) changed = true;
                }
                if (changed && this.mode === 'time') this.updateWindow();
                if (changed && this.mode === 'review') this.review?.paint();
            }, { root: this.mainEl });
            this.register(() => this.sceneObserver?.disconnect());
            const observer = new win.ResizeObserver(entries => {
                const next = Math.round(entries[0]?.contentRect.width ?? 0); // SAFE: no resize entry means no width to measure yet
                if (next !== this.marginWidth) {
                    this.marginWidth = next;
                    this.redrawTimeStrips();
                    this.review?.paint();
                }
            });
            observer.observe(this.contentEl);
            // The wheel follows panel height as well as width. Observe its
            // actual CSS size, including when a folded navigator reopens.
            const wheelObserver = new win.ResizeObserver(entries => {
                const width = entries[0]?.contentRect.width;
                if (width && this.wheel?.resize(width) && this.hovered !== null) {
                    this.hovered = null;
                    this.renderCaption();
                }
            });
            wheelObserver.observe(this.wheelHostEl);
            this.register(() => wheelObserver.disconnect());
            const contentsObserver = new win.ResizeObserver(() => this.keepCurrentInContents());
            contentsObserver.observe(this.contentsEl);
            this.register(() => contentsObserver.disconnect());
            this.register(() => observer.disconnect());
        }
        // Typing in the source split holds it on its scene: a pending switch is dropped.
        this.registerEvent(this.app.workspace.on('editor-change', (_editor, info) => {
            if (!(info instanceof MarkdownView) || info.leaf !== this.sourceLeaf) return;
            this.sourceTypedAt = Date.now();
            if (this.followTimer !== null) window.clearTimeout(this.followTimer);
            this.followTimer = null;
        }));
        const inBook = (path: string): boolean => !!this.sourceFolder && isPathInFolderScope(path, this.sourceFolder);
        this.registerEvent(this.app.metadataCache.on('changed', file => {
            if (!inBook(file.path)) return;
            this.scheduleProse(file.path);
            this.scheduleModel();
        }));
        this.registerEvent(this.app.vault.on('create', file => { if (inBook(file.path)) this.scheduleModel(); }));
        this.registerEvent(this.app.vault.on('delete', file => { if (inBook(file.path)) this.scheduleModel(); }));
        this.registerEvent(this.app.vault.on('rename', (file, oldPath) => {
            if (inBook(file.path) || inBook(oldPath)) this.scheduleModel();
        }));
        // Ring colors changed in Settings.
        this.registerDomEvent(window, SUBPLOT_COLORS_CHANGED_EVENT, () => this.scheduleModel());
        // Another book chosen in Settings → Books.
        this.registerEvent(this.app.workspace.on('layout-change', () => {
            const profile = getActiveBook(this.plugin.settings);
            if (profile && profile.sourceFolder !== this.sourceFolder) void this.reload();
        }));
    }

    private scheduleModel(): void {
        if (this.modelTimer !== null) window.clearTimeout(this.modelTimer);
        this.modelTimer = window.setTimeout(() => { this.modelTimer = null; void this.refreshModel(); }, MODEL_REFRESH_MS);
    }

    private scheduleProse(path: string): void {
        const pending = this.proseTimers.get(path);
        if (pending !== undefined) window.clearTimeout(pending);
        this.proseTimers.set(path, window.setTimeout(() => {
            this.proseTimers.delete(path);
            void this.refreshProse(path);
        }, PROSE_REFRESH_MS));
    }

    /** The book's shape as the manuscript shows it; a change means the manuscript is rebuilt. */
    private structureKey(book: StudioBook): string {
        return book.scenes.map(scene => `${scene.path}|${scene.title}|${scene.act}|${scene.chapter ?? ''}`).join('\n') // SAFE: a scene in no chapter contributes an empty field to the key
            + '\n#' + book.chapters.map(chapter => chapter.title).join('\n');
    }

    private async refreshModel(): Promise<void> {
        const profile = getActiveBook(this.plugin.settings);
        if (!this.book || !profile || profile.sourceFolder !== this.sourceFolder) { await this.reload(); return; }
        const token = this.loadToken;
        const items = await this.plugin.getSceneData({ sourcePath: profile.sourceFolder });
        if (token !== this.loadToken || !this.book) return;
        const book = buildStudioBook(items, bookChapterContext(profile));
        if (book.scenes.length === 0 || this.structureKey(book) !== this.structureKey(this.book)) {
            await this.reload();
            return;
        }
        // Same manuscript; details (synopsis, status, subplots) may have changed.
        this.book = book;
        this.renderNavigator(profile);
        this.renderHeader();
        this.renderDetails();
    }

    private async refreshProse(path: string): Promise<void> {
        if (!this.book) return;
        const index = this.book.scenes.findIndex(scene => scene.path === path);
        const entry = this.rendered.get(index);
        if (!entry) return;
        await this.keepingPlace(() => this.renderProse(this.book!.scenes[index], entry)); // SAFE: checked non-null above; the callback runs before any await
        if (index === this.current) this.renderDetails();
    }

    // ── Navigator ────────────────────────────────────────────────────────

    private renderNavigator(profile: NonNullable<ReturnType<typeof getActiveBook>>): void {
        const book = this.book;
        if (!book) return;
        // The studio shows its own book until it reloads, so it wears that book's palette itself.
        const palette = bookSetup(this.plugin.settings, profile.id).subplotColors;
        paintPalette(this.contentEl, palette);
        const colors = assignSubplotColors(wheelSubplotOrder(book), bookOwnSubplotColors(profile), palette);
        const colorFor = (subplot: string): string => subplotColorCss(subplotColorOn(colors, subplot));
        this.chipInk = createSceneTitleInk(this.contentEl.ownerDocument);
        this.sceneColor = (scene: StudioScene): string => colorFor(scene.subplots[0]);
        this.paintSceneColor();

        this.wheelHostEl.empty();
        this.wheel = buildStudioWheel(this.contentEl.ownerDocument, book, colorFor, this.wheelHostEl.getBoundingClientRect().width || 275);
        this.wheel.svg.setAttribute('role', 'img');
        setAccessibleLabel(this.wheel.svg, t('ui.writingStudio.wheelLabel', { book: this.bookTitle }));
        this.wheelHostEl.appendChild(this.wheel.svg);
        this.wheel.setCurrent(this.current);

        this.renderContents(book);
        this.contentsEl.onclick = event => {
            const fold = (event.target as Element).closest<HTMLElement>('.ert-studio__toc-fold');
            if (fold) {
                this.toggleChapterFold(Number(fold.dataset.chapterIndex));
                return;
            }
            const link = (event.target as Element).closest<HTMLElement>('[data-scene-index]');
            if (!link) return;
            this.setNavOpen(false);
            this.goTo(Number(link.dataset.sceneIndex));
        };
        this.markContents();
        this.renderCaption();
    }

    /**
     * The contents as an outline (buildOutline): act headings; chapters with
     * a book-mark icon, their scene count and a fold control, their scenes and
     * beats indented on a guide line; scenes outside a chapter and story beats
     * between chapters at act level. Beats have no prose, so they are quiet
     * markers rather than links.
     */
    private renderContents(book: StudioBook): void {
        this.contentsEl.empty();
        this.contentsEl.createEl('h2', { cls: 'ert-studio__contents-heading', text: t('ui.writingStudio.contents') });
        const leaf = (list: HTMLElement, entry: OutlineLeaf): void => {
            if (entry.kind === 'beat') {
                const beat = book.beats[entry.beat];
                const item = list.createEl('li', { cls: 'ert-studio__toc-beat' });
                setIcon(item.createSpan({ cls: 'ert-studio__toc-icon' }), 'milestone');
                item.createSpan({ cls: 'ert-studio__toc-beat-name', text: beat.name });
                return;
            }
            const scene = book.scenes[entry.scene];
            const link = list.createEl('li').createEl('button', { cls: 'ert-studio__contents-link', attr: { type: 'button' } });
            link.dataset.sceneIndex = String(scene.index);
            link.createSpan({ cls: 'ert-studio__contents-num', text: scene.prefix ?? String(scene.index + 1) });
            const chapter = chapterAt(book, scene.index);
            link.createSpan({ cls: 'ert-studio__contents-name', text: chapter && chapterIsSceneLabel(chapter, scene) ? chapter.title : scene.name });
        };
        for (const act of buildOutline(book)) {
            const section = this.contentsEl.createEl('section', { cls: 'ert-studio__toc-act' });
            section.createDiv({ cls: 'ert-studio__toc-act-head', text: actLabel(act.act) });
            const list = section.createEl('ol', { cls: 'ert-studio__toc' });
            for (const entry of act.entries) {
                if (entry.kind !== 'chapter') { leaf(list, entry); continue; }
                const chapter = book.chapters[entry.chapter];
                if (chapterIsSceneLabel(chapter, book.scenes[chapter.firstScene])) {
                    for (const child of entry.children) leaf(list, child);
                    continue;
                }
                const item = list.createEl('li', { cls: 'ert-studio__toc-chapter' });
                item.dataset.chapterIndex = String(chapter.index);
                item.toggleClass('is-folded', this.foldedChapters.has(chapter.index));
                const row = item.createDiv({ cls: 'ert-studio__toc-chapter-row' });
                const fold = row.createEl('button', { cls: 'clickable-icon ert-studio__toc-fold', attr: { type: 'button' } });
                fold.dataset.chapterIndex = String(chapter.index);
                setIcon(fold, 'chevron-down');
                fold.setAttribute('aria-expanded', String(!this.foldedChapters.has(chapter.index)));
                setTooltip(fold, this.foldedChapters.has(chapter.index) ? t('ui.writingStudio.unfoldChapter') : t('ui.writingStudio.foldChapter'));
                const firstScene = entry.children.find(child => child.kind === 'scene');
                const link = row.createEl('button', { cls: 'ert-studio__contents-link ert-studio__contents-link--chapter', attr: { type: 'button' } });
                link.dataset.sceneIndex = String(firstScene && firstScene.kind === 'scene' ? firstScene.scene : chapter.firstScene);
                link.dataset.chapterIndex = String(chapter.index);
                setIcon(link.createSpan({ cls: 'ert-studio__toc-icon' }), 'bookmark');
                link.createSpan({ cls: 'ert-studio__contents-name', text: entry.continued ? t('ui.writingStudio.chapterContinued', { title: chapter.title }) : chapter.title });
                link.createSpan({ cls: 'ert-studio__toc-count', text: String(entry.children.filter(child => child.kind === 'scene').length) });
                const children = item.createEl('ol', { cls: 'ert-studio__toc ert-studio__toc--children' });
                for (const child of entry.children) leaf(children, child);
            }
        }
    }

    private toggleChapterFold(chapter: number): void {
        if (this.foldedChapters.has(chapter)) this.foldedChapters.delete(chapter);
        else this.foldedChapters.add(chapter);
        const folded = this.foldedChapters.has(chapter);
        this.contentsEl.querySelectorAll<HTMLElement>(`.ert-studio__toc-chapter[data-chapter-index="${chapter}"]`).forEach(item => {
            item.toggleClass('is-folded', folded);
            const fold = item.querySelector<HTMLElement>('.ert-studio__toc-fold');
            if (fold) {
                fold.setAttribute('aria-expanded', String(!folded));
                setTooltip(fold, folded ? t('ui.writingStudio.unfoldChapter') : t('ui.writingStudio.foldChapter'));
            }
        });
    }

    private markContents(): void {
        const chapter = this.book ? chapterAt(this.book, this.current) : null;
        this.contentsEl.querySelectorAll<HTMLElement>('.ert-studio__contents-link').forEach(link => {
            const isChapter = link.dataset.chapterIndex !== undefined;
            const active = isChapter
                ? chapter !== null && Number(link.dataset.chapterIndex) === chapter.index
                : Number(link.dataset.sceneIndex) === this.current;
            link.toggleClass('is-current', active);
            if (active && !isChapter) link.setAttribute('aria-current', 'location');
            else link.removeAttribute('aria-current');
        });
        this.keepCurrentInContents();
    }

    /**
     * The contents scroll on their own beside the fixed wheel: keep the scene being read
     * in sight, below the sticky heading. The list moves only when the scene has left it,
     * and then brings the scene to the middle, with the scenes around it showing.
     */
    private keepCurrentInContents(): void {
        const list = this.contentsEl;
        if (!list.clientHeight || list.scrollHeight <= list.clientHeight) return;
        const scene = list.querySelector<HTMLElement>('[aria-current="location"]');
        const folded = scene?.closest('.ert-studio__toc-chapter.is-folded');
        const link = folded ? folded.querySelector<HTMLElement>('.ert-studio__contents-link--chapter') : scene;
        if (!link) return;
        const headingEl = list.querySelector<HTMLElement>('.ert-studio__contents-heading');
        if (!headingEl) return;
        const heading = headingEl.offsetHeight;
        const box = list.getBoundingClientRect();
        const row = link.getBoundingClientRect();
        const fade = parseFloat(list.win.getComputedStyle(list).paddingBottom);
        const available = box.height - heading - fade;
        if (row.top >= box.top + heading && row.bottom <= box.bottom - fade) return;
        const middle = box.top + heading + Math.max(0, (available - row.height) / 2);
        list.scrollTop += row.top - middle;
    }

    /** The line under the wheel: the scene being read, or the one under the pointer. */
    private renderCaption(): void {
        this.captionEl.empty();
        const book = this.book;
        if (!book) return;
        const target = this.hovered !== null && this.hovered !== this.current;
        const scene = book.scenes[target ? this.hovered! : this.current]; // SAFE: target implies hovered is non-null
        if (!scene) return;
        this.captionEl.toggleClass('is-target', target);
        const color = this.sceneColor(scene);
        this.captionEl.setCssProps({
            '--ert-studio-chip-color': target ? `color-mix(in srgb, ${color} 40%, var(--text-normal))` : color,
            '--ert-studio-chip-ink': this.chipInk(color)
        });
        this.captionEl.createSpan({ cls: 'ert-studio__caption-num', text: scene.prefix ?? String(scene.index + 1) });
        const body = this.captionEl.createSpan({ cls: 'ert-studio__caption-body' });
        const chapter = chapterAt(book, scene.index);
        body.createSpan({ cls: 'ert-studio__caption-title', text: chapter && chapterIsSceneLabel(chapter, scene) ? chapter.title : scene.name });
        const when = [actLabel(scene.act), scene.when ? formatExportWhen(scene.when) : ''].filter(Boolean).join(' · ');
        body.createSpan({ cls: 'ert-studio__caption-quiet', text: when });
        body.createSpan({ cls: 'ert-studio__caption-quiet', text: scene.subplots.join(', ') });
    }

    // ── Manuscript ───────────────────────────────────────────────────────

    private unloadRendered(): void {
        for (const entry of this.rendered.values()) if (entry.component) this.removeChild(entry.component);
        this.review?.clear();
        this.sceneObserver?.disconnect();
        this.visibleScenes.clear();
        this.rendered.clear();
    }

    /** A fresh owner for a region's listeners, dropping the ones on its old controls. */
    private regionEventsFor(region: 'head' | 'details' | 'text'): Component {
        const old = this.regionEvents.get(region);
        if (old) this.removeChild(old);
        const events = this.addChild(new Component());
        this.regionEvents.set(region, events);
        return events;
    }

    private async renderManuscript(token: number): Promise<void> {
        const book = this.book;
        if (!book) return;
        this.unloadRendered();
        this.textEl.empty();
        const textEvents = this.regionEventsFor('text');
        const isCurrentRender = () => token === this.loadToken && this.regionEvents.get('text') === textEvents;
        this.range = scopeRange(book, this.readingScope, this.current);
        this.marginWidth = this.contentEl.clientWidth;
        this.markTimeStrips();
        this.renderHeader();
        this.renderDetails();
        this.rootEl.dataset.scope = this.readingScope;

        for (let index = this.range.first; index <= this.range.last; index++) {
            const scene = book.scenes[index];
            const chapter = chapterAt(book, index);
            const section = this.textEl.createEl('section', { cls: 'ert-studio__scene' });
            section.id = `ert-studio-scene-${index}`;
            section.dataset.sceneIndex = String(index);
            if (book.acts.length > 1 && (index === 0 || book.scenes[index - 1].act !== scene.act)) {
                section.createDiv({ cls: 'ert-studio__act', text: actLabel(scene.act) });
            }
            if (chapter && chapter.firstScene === index) {
                const heading = section.createEl('h2', { cls: 'ert-studio__chapter' });
                if (!chapterTitleIsNumber(chapter.title)) heading.createSpan({ cls: 'ert-studio__chapter-kicker', text: t('ui.writingStudio.chapterNumber', { n: String(chapter.index + 1) }) });
                heading.createSpan({ cls: 'ert-studio__chapter-title', text: chapter.title });
            } else if (index !== this.range.first) {
                section.createDiv({ cls: 'ert-studio__break', attr: { 'aria-hidden': 'true' } });
            }
            if (!chapterIsSceneLabel(chapter, scene)) {
                const label = section.createDiv({ cls: 'ert-studio__scene-label' });
                label.setText(scene.prefix ? `${scene.prefix} · ${scene.name}` : scene.name);
            }
            const prose = section.createDiv({ cls: 'ert-studio__prose markdown-rendered' });
            this.rendered.set(index, { section, prose, component: null, words: null, source: null, strip: null, stamp: null });
        }
        if (this.range.last < book.scenes.length - 1 || this.range.first > 0) {
            this.renderScopeEnd(textEvents);
        }

        // The scene being read first, so the author can start at once; then the rest in order.
        const nearby = [this.current, this.current + 1, this.current - 1].filter(index => this.rendered.has(index));
        let scrolled = false;
        let started = performance.now();
        const pending = new Set([...nearby, ...this.rendered.keys()]);
        while (pending.size) {
            const next = pending.values().next();
            if (next.done) break;
            const index = pending.has(this.current) ? this.current : next.value;
            pending.delete(index);
            if (!isCurrentRender()) return;
            const entry = this.rendered.get(index);
            if (!entry) continue;
            if (scrolled && index < this.current) {
                await this.keepingPlace(() => this.renderProse(book.scenes[index], entry));
            } else {
                await this.renderProse(book.scenes[index], entry);
            }
            if (!isCurrentRender()) return;
            if (!scrolled || performance.now() - started >= 10) {
                if (!scrolled) {
                    this.scrollToScene(this.current);
                    this.renderDetails();
                    scrolled = true;
                }
                // Yield a browser task between slices, even with fully cached Markdown.
                await new Promise<void>(resolve => window.setTimeout(resolve, 0));
                started = performance.now();
            }
        }
        this.renderDetails();
    }

    /** At the end of a narrowed scope: a way back to the whole book. */
    private renderScopeEnd(events: Component): void {
        const end = this.textEl.createDiv({ cls: 'ert-studio__scope-end' });
        const button = end.createEl('button', { cls: 'mod-cta ert-studio__whole-book', text: t('ui.writingStudio.readWholeBook'), attr: { type: 'button' } });
        events.registerDomEvent(button, 'click', () => this.setScope('book'));
    }

    private async renderProse(scene: StudioScene, entry: RenderedScene): Promise<void> {
        const file = this.app.vault.getAbstractFileByPath(scene.path);
        const load = entry.load = (entry.load ?? 0) + 1;
        entry.source = null;
        entry.strip = null;
        entry.revision = undefined;
        if (entry.component) this.removeChild(entry.component);
        entry.component = null;
        entry.prose.empty();
        if (!(file instanceof TFile)) {
            entry.prose.createDiv({ cls: 'ert-studio__prose-missing', text: t('ui.writingStudio.readFailed', { name: scene.title }) });
            return;
        }
        let raw: string;
        try {
            raw = await this.app.vault.cachedRead(file);
        } catch {
            entry.prose.createDiv({ cls: 'ert-studio__prose-missing', text: t('ui.writingStudio.readFailed', { name: scene.title }) });
            return;
        }
        if (this.rendered.get(scene.index) !== entry || load !== entry.load) return;
        const info = getFrontMatterInfo(raw);
        const body = stripEditorialistReviewBlocks(info.exists ? raw.slice(info.contentStart) : raw).trim();
        entry.words = countWords(extractCountableBodyText(raw));
        if (body.length === 0) {
            entry.prose.createDiv({ cls: 'ert-studio__prose-empty', text: t('ui.writingStudio.emptyScene') });
            return;
        }
        const component = this.addChild(new Component());
        entry.component = component;
        await MarkdownRenderer.render(this.app, body, entry.prose, scene.path, component);
        if (this.rendered.get(scene.index) !== entry || load !== entry.load) return;
        entry.source = raw;
        this.sceneObserver?.observe(entry.section);
        if (this.inTimeWindow(scene.index)) this.drawTimeStrip(file, entry);
        if (this.mode === 'review' && Math.abs(scene.index - this.current) <= 1) this.review?.paint();
    }

    /** Location markers fit inline even when the margin itself is hidden. */
    private inTimeWindow(index: number): boolean {
        return this.mode === 'time' && (this.visibleScenes.has(index) || Math.abs(index - this.current) <= 1);
    }

    /**
     * The Scene time strip beside a scene's prose: a tick per paragraph, the time each phrase names on the
     * left and the story clock on the right, as in the scene note. Clicking a time opens its review.
     */
    private drawTimeStrip(file: TFile, entry: RenderedScene): void {
        const index = Number(entry.section.dataset.sceneIndex);
        if (!this.inTimeWindow(index)) return;
        entry.revision = this.marginRevision;
        const service = this.plugin.sceneTime;
        const snapshot = entry.source !== null && service ? service.snapshot(file, entry.source) : null;
        entry.stamp = service?.stamp(file) ?? null;
        clearPlaceChanges(entry.prose);
        if (!snapshot || !snapshot.proseLines.size || this.plugin.settings.showSceneTimeCueBar === false
            || !inMarginWindow(index, this.current, this.marginWidth, this.visibleScenes.has(index))) {
            entry.strip?.remove();
            entry.strip = null;
            if (snapshot?.journey && service && entry.source !== null) placeChanges(entry.prose, [], snapshot, service, file, entry.source);
            return;
        }
        if (!entry.strip) entry.strip = createRenderedStrip(entry.prose);
        entry.strip.className = ['ert-studio__time-strip', ...stripClasses(this.plugin.settings.sceneTimeShows)].join(' ');
        const blocks: StripBlock[] = [];
        let afterRule = false;
        for (const child of Array.from(entry.prose.children)) {
            if (!child.instanceOf(HTMLElement) || child === entry.strip) continue;
            if (child.matches('hr') || child.querySelector(':scope > hr')) { afterRule = true; continue; }
            const text = child.textContent?.trim() ?? ''; // SAFE: an element with no text reads as empty
            if (!text) continue;
            const heading = child.matches('h1, h2, h3, h4, h5, h6') || !!child.querySelector(':scope > :is(h1, h2, h3, h4, h5, h6)');
            blocks.push({ el: child, kind: heading ? 'break' : paragraphMarkKind(text, afterRule) });
            afterRule = false;
        }
        const source = liveSceneSource(this.app, file, () => entry.source ?? '');
        if (service && entry.source !== null) placeChanges(entry.prose, blocks, snapshot, service, file, entry.source);
        drawRenderedStrip(entry.strip, {
            blocks,
            cues: snapshot.cues,
            carry: snapshot.clock.startLabel === null ? null : { label: snapshot.clock.startLabel, estimated: false },
            capFirst: true,
            end: sceneEnd(snapshot),
            startDate: snapshot.clock.startDateLabel,
            place: (cue, occurrence) => quoteRange(entry.prose, cue.quote, occurrence),
            open: (cue, anchor) => openCuePopover(service, file, source, cue.key, anchor),
        });
        this.timeFollow();
    }

    /** Room beside the reading column for the strips, sized by the "Time notation shows" setting. */
    private markTimeStrips(): void {
        this.rootEl.dataset.mode = this.mode;
        const on = this.mode === 'time' && this.plugin.settings.showSceneTimeCueBar !== false && !!this.plugin.sceneTime;
        this.rootEl.removeClass('has-time-strip', 'ert-time-shows-both', 'ert-time-shows-time', 'ert-time-shows-clock');
        if (on) this.rootEl.addClass('has-time-strip', stripClasses(this.plugin.settings.sceneTimeShows)[1]);
    }

    /**
     * Scene time changed for some notes, or with null for every note (a setting). A scene's strip is redrawn only
     * when its When, Duration or decisions changed: its text changing re-renders the scene (refreshProse), and a
     * keystroke in its note leaves the text shown here, the last saved, as it is.
     */
    private sceneTimeChanged(change: SceneTimeChange): void {
        if (change === null) { this.redrawTimeStrips(); this.renderDetails(); return; }
        const book = this.book;
        const service = this.plugin.sceneTime;
        if (!book || !service) return;
        let current = false;
        for (const [index, entry] of this.rendered) {
            const path = book.scenes[index]?.path;
            if (!path || !change.has(path) || this.proseTimers.has(path) || entry.source === null) continue;
            const file = this.app.vault.getAbstractFileByPath(path);
            if (!(file instanceof TFile) || service.stamp(file) === entry.stamp) continue;
            this.drawTimeStrip(file, entry);
            if (index === this.current) current = true;
        }
        if (current) this.renderDetails();
    }

    /** Redraw every strip, after a setting or a resize moves the prose. */
    private redrawTimeStrips(): void {
        this.markTimeStrips();
        this.marginRevision++;
        this.updateWindow();
    }

    private updateWindow(): void {
        if (!this.book) return;
        // Inline markers can enter or leave the flow above the reading point.
        // Allow the browser to anchor first, then compensate only if it didn't.
        const anchor = this.mode === 'time' && this.current > 0 ? this.rendered.get(this.current)?.section : undefined;
        const before = anchor?.getBoundingClientRect().top;
        const scrollTop = this.mainEl.scrollTop;
        for (const [index, entry] of this.rendered) {
            if (!this.inTimeWindow(index)) {
                if (entry.revision !== undefined) clearPlaceChanges(entry.prose);
                entry.strip?.remove();
                entry.strip = null;
                entry.revision = undefined;
                continue;
            }
            if (entry.revision === this.marginRevision) continue;
            const file = this.app.vault.getAbstractFileByPath(this.book.scenes[index]?.path ?? '');
            if (file instanceof TFile && entry.source !== null) this.drawTimeStrip(file, entry);
        }
        if (anchor?.isConnected && before !== undefined) {
            const shift = anchor.getBoundingClientRect().top - before;
            if (shift && this.mainEl.scrollTop === scrollTop) this.mainEl.scrollTop = scrollTop + shift;
        }
    }

    /** Run a change above or in the reading position without moving the text under the author's eyes. */
    private async keepingPlace(change: () => Promise<void>): Promise<void> {
        const anchor = this.rendered.get(this.current)?.section;
        const before = anchor ? anchor.getBoundingClientRect().top : null;
        const scrollTop = this.mainEl.scrollTop;
        await change();
        if (anchor && before !== null && anchor.isConnected && this.mainEl.scrollTop === scrollTop) {
            this.mainEl.scrollTop += anchor.getBoundingClientRect().top - before;
        }
    }

    private followLink(event: MouseEvent): void {
        const link = (event.target as Element).closest<HTMLAnchorElement>('a.internal-link');
        if (!link) return;
        event.preventDefault();
        const section = link.closest<HTMLElement>('[data-scene-index]');
        const scene = section && this.book ? this.book.scenes[Number(section.dataset.sceneIndex)] : undefined;
        const target = link.getAttribute('data-href') ?? link.getAttribute('href');
        if (!target) return;
        void this.app.workspace.openLinkText(target, scene?.path ?? '', Keymap.isModEvent(event)); // SAFE: '' resolves the link from the vault root, Obsidian's meaning for no source note
    }

    // ── Header and details ───────────────────────────────────────────────

    threadReview(id: string) {
        return this.reviewBook === id ? this.review : undefined;
    }

    async openThread(id: string, key: string) {
        if (!this.book || this.reviewBook !== id) await this.reload();
        if (!this.book || this.reviewBook !== id) throw new Error(reviewLabel('sameBook'));
        this.changeMode('review');
        await this.review?.openThread(key);
    }

    private startReview(): void {
        if (this.review) return;
        const id = this.reviewBook;
        this.review = this.addChild(new StudioReview(this.app, {
            plugin: this.plugin,
            text: this.textEl, head: this.headEl, details: this.detailsEl,
            visible: () => this.visibleScenes,
            current: () => this.current, book: () => this.book, folder: () => this.sourceFolder,
            prose: index => {
                const entry = this.rendered.get(index);
                return entry?.source ? entry.prose : undefined;
            },
            enabled: () => this.mode === 'review' && this.reviewBook === id,
            jump: index => this.goTo(index),
            panel: open => this.setDetailsOpen(open),
            refresh: () => {
                if (this.mode !== 'review' || this.reviewBook !== id || !this.rootEl.isConnected) return;
                this.review?.paint();
                this.renderDetails();
            },
        }, id));
    }

    private changeMode(mode: MarginMode) {
        const anchor = this.rendered.get(this.current)?.section;
        const line = this.headEl.getBoundingClientRect().bottom;
        const paragraph = Array.from(anchor?.querySelectorAll('p') ?? []).find(p => p.getBoundingClientRect().bottom > line);
        const offset = paragraph ? paragraph.getBoundingClientRect().top - line : null;
        this.mode = mode;
        this.app.saveLocalStorage('ert-studio-mode-' + this.reviewBook, mode);
        this.showFacts = false;
        this.review?.clear();
        if (mode === 'review') this.startReview();
        this.renderHeader();
        this.redrawTimeStrips();
        this.review?.paint();
        this.renderDetails();
        if (paragraph && offset !== null) {
            this.mainEl.scrollTop += paragraph.getBoundingClientRect().top - this.headEl.getBoundingClientRect().bottom - offset;
        }
    }

    private renderHeader(): void {
        const book = this.book;
        const active = this.headEl.ownerDocument.activeElement?.closest<HTMLElement>('[data-studio-control]');
        const focusedControl = active && this.headEl.contains(active) ? active.dataset.studioControl : undefined;
        this.headEl.empty();
        const events = this.regionEventsFor('head');
        if (!book) return;
        const scene = book.scenes[this.current];
        const chapter = chapterAt(book, this.current);

        const top = this.headEl.createDiv({ cls: 'ert-studio__head-row' });
        const identity = top.createDiv({ cls: 'ert-studio__identity' });
        const location = identity.createDiv({ cls: 'ert-studio__location' });
        location.createSpan({ cls: 'ert-studio__crumb', text: this.bookTitle });
        if (chapter && !chapterTitleIsNumber(chapter.title)) {
            location.createSpan({ cls: 'ert-studio__kicker-quiet', text: t('ui.writingStudio.chapterNumber', { n: String(chapter.index + 1) }) });
        }
        const singleLabel = chapterIsSceneLabel(chapter, scene);
        if (!singleLabel) {
            location.createSpan({ cls: 'ert-studio__kicker', text: t('ui.writingStudio.sceneOf', { n: String(this.current + 1), total: String(book.scenes.length) }) });
        }
        identity.createDiv({ cls: 'ert-studio__title', text: chapter ? chapter.title : scene.name });

        const tools = top.createDiv({ cls: 'ert-studio__tools' });
        const modes = setAccessibleLabel(tools.createDiv({ cls: 'ert-studio__modes', attr: { role: 'group' } }), reviewLabel('mode'));
        for (const key of ['read', 'review', 'time'] as const) {
            if (key === 'time' && this.plugin.settings.showSceneTimeCueBar === false && this.mode !== key) continue;
            const button = modes.createEl('button', {
                text: reviewLabel(key),
                attr: { type: 'button', 'aria-pressed': String(this.mode === key), 'data-studio-control': `mode-${key}` },
            });
            events.registerDomEvent(button, 'click', () => { if (this.mode !== key) this.changeMode(key); });
        }
        if (this.mode === 'review') this.review?.readerAlert(tools);
        const toggle = tools.createEl('button', { cls: 'clickable-icon ert-studio__details-toggle', attr: { type: 'button', 'aria-expanded': String(this.rootEl.dataset.detailsOpen === 'true'), 'data-studio-control': 'details' } });
        setIcon(toggle, 'panel-right');
        const details = this.mode === 'review' ? reviewLabel('reviewPanel') : t('ui.writingStudio.details');
        setTooltip(toggle, details);
        setAccessibleLabel(toggle, details);
        events.registerDomEvent(toggle, 'click', () => this.setDetailsOpen(this.rootEl.dataset.detailsOpen !== 'true'));

        const controls = this.headEl.createDiv({ cls: 'ert-studio__controls' });
        const selectors = controls.createDiv({ cls: 'ert-studio__selectors' });
        const scope = setAccessibleLabel(selectors.createEl('select', {
            cls: 'dropdown ert-studio__scope', attr: { 'data-studio-control': 'scope' },
        }), t('ui.writingStudio.scopeLabel'));
        for (const [value, label] of [['book', t('ui.writingStudio.scopeBook')], ['chapter', t('ui.writingStudio.scopeChapter')], ['scene', t('ui.writingStudio.scopeScene')]] as const) {
            scope.createEl('option', { value, text: label });
        }
        scope.value = this.readingScope;
        events.registerDomEvent(scope, 'change', () => this.setScope(scope.value as StudioScope));

        // The act being read; choosing another goes to its first scene.
        const starts = actStarts(book);
        if (starts.length > 1) {
            selectors.addClass('ert-studio__paired');
            const acts = setAccessibleLabel(selectors.createEl('select', { cls: 'dropdown ert-studio__acts', attr: { 'data-studio-control': 'act' } }), t('ui.writingStudio.actJump'));
            for (const start of starts) acts.createEl('option', { value: String(start.scene), text: actLabel(start.act) });
            const currentStart = [...starts].reverse().find(start => start.scene <= this.current) ?? starts[0];
            acts.value = String(currentStart.scene);
            events.registerDomEvent(acts, 'change', () => this.goTo(Number(acts.value)));
        }

        const steps = controls.createDiv({ cls: 'ert-studio__steps' });
        this.renderStepper(steps, 'scene', t('ui.writingStudio.unitScene'), events);
        if (book.chapters.length > 0) {
            controls.addClass('ert-studio__with-chapters');
            steps.addClass('ert-studio__paired');
            this.renderStepper(steps, 'chapter', t('ui.writingStudio.unitChapter'), events);
        }

        // The folded navigator already sits above the location. Keep the scene name
        // there only when a chapter occupies the main heading.
        this.stripKickerEl.setText(chapter && !singleLabel ? this.bookTitle : '');
        this.stripTitleEl.setText(chapter && !singleLabel ? scene.name : this.bookTitle);
        if (focusedControl) this.headEl.querySelector<HTMLElement>(`[data-studio-control="${focusedControl}"]`)?.focus({ preventScroll: true });
    }

    /** ‹ Scene › or ‹ Chapter ›: arrows on either side of the unit they move by. */
    private renderStepper(parent: HTMLElement, unit: StudioUnit, label: string, events: Component): void {
        const stepper = setAccessibleLabel(parent.createDiv({ cls: 'ert-studio__stepper', attr: { role: 'group' } }), label);
        this.stepButton(stepper, unit, -1, events);
        stepper.createSpan({ cls: 'ert-studio__stepper-label', text: label });
        this.stepButton(stepper, unit, 1, events);
    }

    private stepButton(parent: HTMLElement, unit: StudioUnit, direction: -1 | 1, events: Component): void {
        const book = this.book;
        if (!book) return;
        const target = stepTarget(book, unit, this.current, direction);
        const button = parent.createEl('button', {
            cls: 'clickable-icon ert-studio__stepper-button',
            attr: { type: 'button', 'data-studio-control': `${unit}-${direction}`, 'aria-disabled': String(target === null) },
        });
        setIcon(button, direction < 0 ? 'chevron-left' : 'chevron-right');
        const key = unit === 'chapter'
            ? (direction < 0 ? 'ui.writingStudio.previousChapter' : 'ui.writingStudio.nextChapter')
            : (direction < 0 ? 'ui.writingStudio.previousScene' : 'ui.writingStudio.nextScene');
        const chapter = target === null ? null : chapterAt(book, target);
        const name = target === null ? null
            : unit === 'chapter' && chapter?.firstScene === target ? chapter.title : book.scenes[target].name;
        setAccessibleLabel(button, t(key, { name: name ?? '' }).replace(/:\s*$/, '').trim());
        if (target !== null && name !== null) {
            setTooltip(button, t(key, { name }));
            events.registerDomEvent(button, 'click', () => this.goTo(target));
        }
    }

    private renderDetails(): void {
        const book = this.book;
        this.detailsEl.empty();
        const events = this.regionEventsFor('details');
        if (!book) return;
        const scene = book.scenes[this.current];
        if (!scene) return;
        const chapter = chapterAt(book, this.current);
        const card = this.detailsEl.createDiv({ cls: 'ert-studio__card' });
        const close = setAccessibleLabel(card.createEl('button', { cls: 'clickable-icon ert-studio__details-close', attr: { type: 'button' } }), t('ui.writingStudio.stripClose'));
        setIcon(close, 'x');
        events.registerDomEvent(close, 'click', () => this.setDetailsOpen(false));
        if (this.mode === 'review' && this.review) {
            const tabs = card.createDiv({ cls: 'ert-review-tabs' });
            for (const key of ['review', 'side']) {
                const button = tabs.createEl('button', { text: reviewLabel(key), attr: { 'aria-pressed': String(this.showFacts === (key === 'side')) } });
                events.registerDomEvent(button, 'click', () => {
                    this.showFacts = key === 'side';
                    this.detailsEl.scrollTop = 0;
                    this.renderDetails();
                    this.detailsEl.querySelector<HTMLButtonElement>('.ert-review-tabs button[aria-pressed="true"]')?.focus({ preventScroll: true });
                });
            }
            tabs.appendChild(close);
            if (typeof __RT_ROUND_IMPORT__ !== 'undefined' && __RT_ROUND_IMPORT__ && !this.showFacts && scene.sceneId) {
                const replies = card.createEl('button', { cls: 'ert-review-action', text: reviewLabel('roundReplies') });
                events.registerDomEvent(replies, 'click', () => roundReplyDialog(this.plugin, this.reviewBook, scene, () =>
                    this.rootEl.isConnected && this.mode === 'review' && this.book?.scenes[this.current] === scene &&
                    book.scenes.filter(s => s.sceneId === scene.sceneId).length === 1));
            }
            if (!this.showFacts) { this.review.render(card); return; }
        }
        card.addClass('ert-studio__scene-details');
        const heading = card.createDiv({ cls: 'ert-studio__scene-heading' });
        heading.createDiv({ cls: 'ert-studio__card-kicker', text: t('ui.writingStudio.sceneOf', { n: String(this.current + 1), total: String(book.scenes.length) }) });
        if (this.mode !== 'review') heading.appendChild(close);
        card.createDiv({ cls: 'ert-studio__card-title', text: scene.name });

        const fact = (facts: HTMLElement, label: string, value: string | null): void => {
            if (!value) return;
            facts.createEl('dt', { text: label });
            facts.createEl('dd', { text: value });
        };
        const story = card.createEl('dl', { cls: 'ert-studio__facts' });
        fact(story, t('ui.writingStudio.detailsAct'), toRomanNumeral(scene.act));
        fact(story, t('ui.writingStudio.detailsChapter'), chapter ? (chapterTitleIsNumber(chapter.title) ? chapter.title : `${chapter.index + 1} · ${chapter.title}`) : null);
        const beats = beatsInScene(book, this.current);
        if (beats.length > 0) fact(story, t('ui.writingStudio.detailsBeat'), beats.map(beat => beat.name).join(' · '));
        // The run the scene is in, unless the Story beats line already names it.
        const stage = beatAt(book, this.current);
        if (stage && !beats.includes(stage)) fact(story, t('ui.writingStudio.detailsBeatStage'), stage.name);
        fact(story, t('ui.writingStudio.detailsSubplots'), scene.subplots.join(', '));

        const time = card.createDiv({ cls: 'ert-studio__timing' });
        const timeHeading = time.createDiv({ cls: 'ert-studio__scene-heading' });
        timeHeading.createSpan({ cls: 'ert-studio__card-label', text: t('ui.writingStudio.detailsTiming') });
        const clock = time.createEl('dl', { cls: 'ert-studio__facts' });
        fact(clock, t('ui.writingStudio.detailsWhen'), scene.when ? formatExportWhen(scene.when) : null);
        // The story clock from the scene's start to where its prose has reached.
        const rendered = this.rendered.get(this.current);
        const sceneFile = this.app.vault.getAbstractFileByPath(scene.path);
        const timing = rendered?.source != null && sceneFile instanceof TFile ? this.plugin.sceneTime?.snapshot(sceneFile, rendered.source) : null;
        fact(clock, t('ui.writingStudio.detailsStoryTime'), timing ? storyTimeSpan(timing) : null);
        if (sceneFile instanceof TFile) {
            const editTime = timeHeading.createEl('button', { cls: 'ert-studio__edit-time', attr: { type: 'button' } });
            setIcon(editTime.createSpan({ cls: 'ert-studio__open-icon' }), 'clock');
            editTime.createSpan({ text: t('ui.sceneWhen.command') });
            events.registerDomEvent(editTime, 'click', () => openSceneWhen(this.plugin, sceneFile));
            if (this.mode === 'time' && timing && this.plugin.sceneTime && rendered?.source != null) {
                placeControls(time, rendered.prose, timing, this.plugin.sceneTime, sceneFile, rendered.source);
            }
        }

        if (!clock.childElementCount && !(sceneFile instanceof TFile)) time.remove();

        const progress = card.createEl('dl', { cls: 'ert-studio__facts' });
        fact(progress, t('ui.writingStudio.detailsStatus'), scene.status);
        fact(progress, t('ui.writingStudio.detailsStage'), scene.stage);
        const words = this.rendered.get(this.current)?.words;
        fact(progress, t('ui.writingStudio.detailsWords'), words !== null && words !== undefined ? words.toLocaleString() : null);

        if (scene.synopsis) {
            card.createDiv({ cls: 'ert-studio__card-label', text: t('ui.writingStudio.detailsSynopsis') });
            card.createEl('p', { cls: 'ert-studio__synopsis', text: scene.synopsis });
        }

        const footer = card.createDiv({ cls: 'ert-studio__source-footer' });
        const open = footer.createEl('button', { cls: 'mod-cta ert-studio__open', attr: { type: 'button' } });
        const icon = open.createSpan({ cls: 'ert-studio__open-icon' });
        setIcon(icon, 'file-pen-line');
        open.createSpan({ text: t('ui.writingStudio.openSource') });
        events.registerDomEvent(open, 'click', (event: MouseEvent) => { void this.openSource(scene, Keymap.isModEvent(event) !== false); });
    }

    /**
     * Open the scene's note for editing. A note already open is revealed. The
     * first note opens in a split beside the studio, which then follows the
     * scene being read (followSource), so the studio stays in view; Cmd/Ctrl-
     * click opens a new tab instead, which does not follow.
     */
    private async openSource(scene: StudioScene, newTab: boolean): Promise<void> {
        const file = this.app.vault.getAbstractFileByPath(scene.path);
        if (!(file instanceof TFile)) return;
        const open = this.app.workspace.getLeavesOfType('markdown').find(leaf => leaf.view instanceof MarkdownView && leaf.view.file?.path === file.path);
        if (open) {
            this.app.workspace.setActiveLeaf(open, { focus: true });
            return;
        }
        let leaf: WorkspaceLeaf;
        if (newTab) leaf = this.app.workspace.getLeaf('tab');
        else if (this.sourceLeaf && this.app.workspace.getLeavesOfType('markdown').includes(this.sourceLeaf)) leaf = this.sourceLeaf;
        else leaf = this.app.workspace.createLeafBySplit(this.leaf, 'vertical');
        if (!newTab) this.sourceLeaf = leaf;
        await leaf.openFile(file, { active: true }); // SAFE: openFile used to keep source notes in one split beside the studio; an already-open note is revealed above
    }

    // ── Moving through the book ──────────────────────────────────────────

    private setScope(scope: StudioScope): void {
        if (scope === this.readingScope) return;
        this.readingScope = scope;
        this.app.workspace.requestSaveLayout();
        void this.renderManuscript(this.loadToken);
    }

    /** Make a scene the one being read and bring its prose into view. */
    private goTo(index: number): void {
        const book = this.book;
        if (!book || index < 0 || index >= book.scenes.length) return;
        const nextRange = scopeRange(book, this.readingScope, index);
        const inRange = nextRange.first === this.range.first && nextRange.last === this.range.last;
        this.setCurrent(index);
        if (inRange) {
            this.scrollToScene(index);
            return;
        }
        // Outside a narrowed scope: the scope moves with the reader.
        void this.renderManuscript(this.loadToken);
    }

    private scrollToScene(index: number): void {
        const section = this.rendered.get(index)?.section;
        if (!section) return;
        this.pinned = index;
        const top = section.offsetTop - this.headEl.offsetHeight;
        this.mainEl.scrollTop = index === this.range.first ? 0 : Math.max(0, top);
    }

    /** The scene being read, in its own wedge color, for the contents highlight. */
    private paintSceneColor(): void {
        const scene = this.book?.scenes[this.current];
        if (scene) this.rootEl.style.setProperty('--ert-studio-scene-color', this.sceneColor(scene)); // SAFE: CSS custom property carrying the scene's timeline color into writing-studio.css
    }

    private setCurrent(index: number): void {
        if (!this.book) return;
        const changed = index !== this.current;
        this.current = index;
        this.wheel?.setCurrent(index);
        this.paintSceneColor();
        this.markContents();
        this.renderCaption();
        this.renderHeader();
        if (changed) {
            this.updateWindow();
            this.review?.paint();
            this.app.workspace.requestSaveLayout();
            this.scheduleFollow();
        }
        this.renderDetails();
    }

    /** Bring the source split to the scene being read once the reading settles. */
    private scheduleFollow(): void {
        if (!this.sourceLeaf) return;
        if (this.followTimer !== null) window.clearTimeout(this.followTimer);
        this.followTimer = window.setTimeout(() => {
            this.followTimer = null;
            void this.followSource().catch((error: unknown) => console.error('[Writing Studio] Could not open the scene beside the studio', error));
        }, FOLLOW_DELAY_MS);
    }

    /**
     * Show the scene being read in the source split, without moving focus.
     * Reading on in the studio moves it even when the cursor was left in the
     * split; typing there holds it (TYPING_HOLD_MS) until the next scene
     * change in the studio. Following ends when the split is closed or shows
     * a note outside this book.
     */
    private async followSource(): Promise<void> {
        const leaf = this.sourceLeaf;
        const book = this.book;
        if (!leaf || !book) return;
        const view = leaf.view;
        const shown = view instanceof MarkdownView ? view.file?.path : undefined;
        if (!this.app.workspace.getLeavesOfType('markdown').includes(leaf) || !shown || !book.scenes.some(scene => scene.path === shown)) {
            this.sourceLeaf = null;
            return;
        }
        if (Date.now() - this.sourceTypedAt < TYPING_HOLD_MS) return;
        const scene = book.scenes[this.current];
        if (!scene || scene.path === shown) return;
        const file = this.app.vault.getAbstractFileByPath(scene.path);
        if (file instanceof TFile) await leaf.openFile(file, { active: false });
    }

    private scheduleSpy(): void {
        if (this.scrollFrame) return;
        this.scrollFrame = window.requestAnimationFrame(() => {
            this.scrollFrame = 0;
            if (this.pinned !== null) return;
            const index = this.sceneAtReadingLine();
            if (index !== null && index !== this.current) this.setCurrent(index);
        });
    }

    /** The last scene whose start has passed the reading line. */
    private sceneAtReadingLine(): number | null {
        const box = this.mainEl.getBoundingClientRect();
        const line = box.top + this.headEl.offsetHeight + (box.height - this.headEl.offsetHeight) * READING_LINE;
        let found: number | null = null;
        for (const [index, entry] of this.rendered) {
            if (entry.section.getBoundingClientRect().top <= line) found = index;
            else break;
        }
        return found ?? (this.rendered.size > 0 ? this.range.first : null);
    }
}
