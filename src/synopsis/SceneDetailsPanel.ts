import { ItemView, MarkdownView, Notice, setIcon, type EventRef, type TFile, type WorkspaceLeaf } from 'obsidian';
import type { RadialTimelineView } from '../view/TimeLineView';
import type { TimelineItem } from '../types';
import { t } from '../i18n';
import { setAccessibleLabel, setTooltip } from '../utils/domTooltip';
import { scenePeople, type ScenePerson } from './scenePeople';
import { bookNarrationMode, getTimelineScope } from '../utils/books';
import { isPathInExplicitFolderScope } from '../utils/pathScope';
import { buildChronologueSceneSequence, buildStorySceneSequence, isBeatNote, usesWhenOrdering } from '../utils/sceneHelpers';
import { mountPassageLookup } from '../sceneAnalysis/PassageLinkModal';
import { activeLinks } from '../sceneAnalysis/PulsePassageStore';
import { getModelDisplayName } from '../utils/modelResolver';
import { pulseLinesFrom, sections, roles } from '../sceneAnalysis/passageLookup';
import { savedPulseLines } from '../sceneAnalysis/pulseLines';
import { getActivePlanetaryProfile } from '../utils/planetaryTime';
import { getSynopsisHoverWordLimit, truncateToWordLimit } from '../utils/synopsisLimits';
import { formatHoverMetadataValue, readFrontmatterFieldValue } from '../utils/hoverMetadata';
import { escapeRegExp } from '../utils/regex';
import { INNER_RADIUS } from '../renderer/layout/LayoutConstants';
import { getOuterRingIndex, resolveSubplotColorFromGroup } from '../view/interactions/dragGeometry';
import { shouldHighlightMetadataTerm } from '../services/searchState';
import { readPassages, type Passage } from '../services/searchHighlight';
import { openSceneNote } from '../view/interactions/openSceneNote';
import { isPen, isTouch } from '../view/interactions/touchTap';
import { maybeHandleZeroDraftClick } from '../view/interactions/ZeroDraftHandler';
import { visibleCompanion, exchangeCompanion } from '../timetable/readingPane';
import { sceneTimeNotice, type SceneTimeNotice } from '../SynopsisManager';
import { latestGossamerScore } from '../utils/gossamer';
import { pulseRow, selectSavedPulseBlocks, isOverdueAndIncomplete, type SavedPulseKey } from './SynopsisData';
import { formatSceneDetailDate, numericDateMatches, planetaryLineFor, planetaryParts, sceneFields, type DetailField } from './sceneDetails';
import { SCENE_PIN_SHAPE, badgeNow, pinBesideBadge, sceneNavigation, previewBox, previewHintArc, previewHintBacking, previewSection } from './sceneNavigation';
import { tracesHoveredScene, markChronologueSides, markSceneBorderHover } from './previewSides';
import { stripWikiLinks } from '../utils/text';
import { pendingEditLines } from './pendingEdits';

interface PulseReference { linker?: string; path: string; quote: string; context?: string; key?: string; verify?: (content: string) => Promise<boolean> }
type PulseReferences = Partial<Record<SavedPulseKey, Record<string, PulseReference[]>>>;
declare const __RT_PULSE_PASSAGES__: Record<string, PulseReferences> | undefined;

function button(parent: HTMLElement, icon: string, name: string, click: (event: MouseEvent) => void) {
    const el = parent.createEl('button', { cls: 'clickable-icon ert-reference-button', type: 'button' });
    setIcon(el, icon);
    setAccessibleLabel(el, name);
    setTooltip(el, name);
    el.onclick = click;
    return el;
}

/** The Scene details button in the timeline's header, and its picture in the finger hint. */
export const SCENE_DETAILS_ICON = 'panel-left-open';

// Each word is tangent to the rim. Keep the complete translated shortcut
// available to assistive technology even when the wheel only fits the icons.
// A finger has no P key and no right-click: it gets the button's own picture,
// and a tap on the hint pins too (`tap`).
function pinHint(root: HTMLElement, tap?: () => void) {
    const hint = root.createDiv({ cls: 'ert-reference-hint', attr: { role: tap ? 'button' : 'img' } });
    const mouse = t('ui.sceneDetails.rightClick');
    setAccessibleLabel(hint, tap
        ? t('ui.sceneDetails.hintTouch', { icon: t('ui.sceneDetails.toolbar') })
        : t('ui.sceneDetails.hint', { key: 'P', mouse }));
    const words = tap ? t('ui.sceneDetails.hintTouch') : t('ui.sceneDetails.hint');
    for (const part of words.split(/(\{\{key\}\}|\{\{mouse\}\}|\{\{icon\}\}|\s+)/)) {
        if (part === '{{key}}') {
            hint.createEl('kbd', { cls: 'ert-welcome-keycap', text: 'P' }).dataset.kind = 'symbol';
        } else if (part === '{{mouse}}') {
            hint.createSpan({ cls: 'ert-reference-mouse' }).dataset.kind = 'symbol';
            hint.createSpan({ text: mouse }).dataset.kind = 'label';
        } else if (part === '{{icon}}') {
            const icon = hint.createSpan({ cls: 'ert-reference-tap' });
            icon.dataset.kind = 'symbol';
            setIcon(icon, SCENE_DETAILS_ICON);
        } else if (part.trim()) hint.createSpan({ text: part });
    }
    // A visual echo only. Keep a single accessible instruction.
    const echo = hint.cloneNode(true) as HTMLElement;
    echo.addClass('is-echo');
    echo.removeAttribute('aria-labelledby');
    echo.setAttribute('aria-hidden', 'true');
    root.appendChild(echo);
    if (tap) {
        for (const el of [hint, echo]) {
            el.addClass('is-tap');
            el.onclick = tap;
        }
    }
    const doc = root.ownerDocument.win;
    const backing = doc.createSvg('svg', { cls: 'ert-reference-hint-backing', attr: { 'aria-hidden': 'true' } });
    backing.append(doc.createSvg('path'), doc.createSvg('path'));
    root.appendChild(backing);
    root.createDiv({ cls: 'ert-reference-more ert-preview-section' });
}

function pulsePages(parent: HTMLElement, key: SavedPulseKey) {
    const pages = parent.createSpan({ cls: 'ert-pulse-pages', attr: { role: 'img' } });
    const label = t(key === 'previousSceneAnalysis' ? 'ui.sceneDetails.previous'
        : key === 'nextSceneAnalysis' ? 'ui.sceneDetails.next' : 'ui.sceneDetails.currentScene');
    setAccessibleLabel(pages, label);
    setTooltip(pages, label);
    // Position is tied to the saved analysis, even when a neighbor is absent.
    for (const slot of ['previousSceneAnalysis', 'currentSceneAnalysis', 'nextSceneAnalysis']) {
        pages.createSpan().toggleClass('is-active', key === slot);
    }
}

function pulseSymbol(parent: HTMLElement, symbol: string) {
    if (symbol) parent.createSpan({ cls: 'ert-pulse-symbol', text: symbol, attr: { 'data-symbol': symbol } });
}

const TIME_ICONS: Record<SceneTimeNotice['kind'], string> = {
    undated: 'calendar-off', invalid: 'calendar-x', zone: 'globe', 'other-world': 'orbit'
};

/**
 * A special line: an icon (or a score badge), a bold label and its detail.
 * `fix` lines are orange: something the author can fix. The rest are information.
 */
function notice(parent: HTMLElement, kind: string, options: {
    icon?: string; badge?: string; fix?: boolean; label?: string; detail?: string; terms?: string[]; separator?: string
}) {
    const { icon, badge, fix, label, detail, terms = [], separator = ' · ' } = options;
    const line = parent.createDiv({ cls: 'ert-reference-notice' });
    line.dataset.notice = kind;
    line.toggleClass('is-fix', !!fix);
    if (badge) line.createSpan({ cls: 'ert-reference-score', text: badge });
    else if (icon) setIcon(line.createSpan({ cls: 'ert-reference-notice-icon' }), icon);
    const copy = line.createSpan({ cls: 'ert-reference-notice-copy' });
    if (label) highlight(copy.createEl('strong'), label, terms);
    if (detail) highlight(copy.createSpan(), (label ? separator : '') + detail, terms);
    return line;
}

/** Every copy's properties and subplot: what the panel draws from. */
export function drawnProperties(sceneData: TimelineItem[], path: string): string {
    return JSON.stringify(sceneData.filter(item => item.path === path).map(item => [item.subplot, item.rawFrontmatter ?? null]));
}

function highlight(parent: HTMLElement, text: string, terms: string[]) {
    const pattern = terms.filter(Boolean).map(escapeRegExp).join('|');
    if (!pattern) { parent.appendText(text); return; }
    let end = 0;
    for (const match of text.matchAll(new RegExp(pattern, 'giu'))) {
        parent.appendText(text.slice(end, match.index));
        parent.createEl('mark', { text: match[0] });
        end = match.index + match[0].length;
    }
    parent.appendText(text.slice(end));
}

/** During hover a covered wedge can be hidden on the group or just its path.
 * The separate foreground markers must follow both forms of suppression. */
function markerVisible(marker: Element, group: Element, path: Element | null): boolean {
    if (group.getAttribute('display') === 'none' || path?.getAttribute('display') === 'none') {
        marker.setAttribute('display', 'none');
        return false;
    }
    marker.removeAttribute('display');
    return true;
}

/** One controller per view. Only the mounted nodes and listeners belong to a render. */
export class SceneDetails {
    pinned?: TFile;
    private hoverPath?: string;
    private hovered?: Element;
    /** A finger, not a mouse, brought up the synopsis on show. */
    private byFinger = false;
    /** Chronologue's rim is measured once the wheel is on screen: at mount it has no size yet. */
    private rimMarked = false;
    private right = false;
    private hoverRight = false;
    private onlyHits = false;
    private scroll = 0;
    private expanded = new Set<string>();
    private root?: HTMLElement;
    private svg?: SVGSVGElement;
    private body?: HTMLElement;
    private groups = new Map<string, Element[]>();
    private narrative: string[] = [];
    private wheelRadius = 0;
    private revision = 0;
    private unwatchLookup?: () => void;

    private pinGeneration = 0;
    private activeQuote?: string;
    private readonly staleLinks = new Set<string>();
    private toolbar?: HTMLButtonElement;
    private swapButton?: HTMLButtonElement;
    private outlineObservers: MutationObserver[] = [];
    private markers?: { layer: Element; editor?: string; pin?: string };
    private watching?: { leaf: WorkspaceLeaf; event: EventRef };
    private resume?: { file: TFile; state: Record<string, unknown> };
    private swapping = false;
    /** The properties last drawn, so an edit the wheel doesn't show still redraws the panel. */
    private drawn?: string;
    private userScrolled = false;
    private pendingRename?: TFile;
    private modifyTimer: number | null = null;
    private keydownDoc?: Document;
    private keydownHandler?: (event: KeyboardEvent) => void;
    private previewHandler?: (side: 'left' | 'right' | 'pinned' | undefined) => void;

    get onPreviewChange() { return this.previewHandler; }

    // The shade can be installed after mount or replaced during a resize.
    // A new shade needs the current state even when the callback is reused.
    set onPreviewChange(handler: SceneDetails['previewHandler']) {
        this.previewHandler = handler;
        const host = this.root?.parentElement;
        if (handler && host) delete host.dataset.ertPreview;
        if (!handler) this.markRim();
        this.syncHost();
    }

    // A discarded wheel needs no new host state or rim measurements.
    releasePreviewHandler(handler: NonNullable<SceneDetails['previewHandler']>) {
        if (this.previewHandler === handler) this.previewHandler = undefined;
    }

    onPinStateChange?: (state: 'pinned' | 'unpinned' | 'stepped', hovered?: Element) => void;

    constructor(private view: RadialTimelineView) {}

    get target() {
        if (!this.hoverPath) return this.pinned;
        if (this.hovered?.getAttribute('data-item-type') === 'Scene') {
            return this.view.app.vault.getFileByPath(this.hoverPath);
        }
    }

    addToolbarButton(wrapper: HTMLElement) {
        this.toolbar = button(wrapper, SCENE_DETAILS_ICON, t('ui.sceneDetails.toolbar'), () => {
            const { app, leaf } = this.view;
            const editor = visibleCompanion(app, leaf);
            const first = this.ordered()[0];
            // After a finger's tap the scene on show is still there: that is the one to pin.
            const file = this.pinned ?? (this.byFinger ? this.target : undefined) ?? (editor && this.isScene(editor.file) ? editor.file :
                first && app.vault.getFileByPath(first));
            if (!file) return;
            app.workspace.setActiveLeaf(leaf, { focus: true });
            this.toggle(file);
        });
        this.toolbar.addClass('ert-scene-details-toggle');
        this.syncToolbar();
    }

    private syncToolbar() {
        if (!this.toolbar) return;
        this.toolbar.disabled = !this.root || (!this.pinned && !this.ordered().length);
        this.toolbar.setAttribute('aria-pressed', String(!!this.pinned));
    }

    private isScene(file: TFile) {
        return this.groups.get(file.path)?.some(group => group.getAttribute('data-item-type') === 'Scene');
    }

    mount(host: HTMLElement, svg: SVGSVGElement) {
        const { renderScope, app } = this.view;
        const root = host.createDiv({ cls: 'ert-scene-details' });
        root.hidden = true;
        this.root = root;
        this.svg = svg;
        markSceneBorderHover(svg, this.view.currentMode);
        this.rimMarked = false;
        const outer = getOuterRingIndex(svg);
        // Read the exact sequence produced by OuterRingSequence, including saga ordering.
        const narrative = new Set<string>();
        for (const group of Array.from(svg.querySelectorAll('.rt-scene-group[data-path]'))) {
            const path = decodeURIComponent(group.getAttribute('data-path') || '');
            if (!path) continue;
            const copies = this.groups.get(path) ?? [];
            copies.push(group);
            this.groups.set(path, copies);
            this.wheelRadius = Math.max(this.wheelRadius, Number(group.getAttribute('data-outer-r')));
            if (Number(group.getAttribute('data-ring')) === outer && group.getAttribute('data-item-type') === 'Scene') narrative.add(path);
        }
        this.narrative = [...narrative];
        const resize = new ResizeObserver(() => {
            // The rim now has a layout. Measure it before the first pointer
            // event, keeping refresh() as the fallback for a hidden view.
            if (this.svg === svg) this.markRim();
            this.layout();
        });
        const onKeyDown = (event: KeyboardEvent) => {
            if (app.workspace.getActiveViewOfType(ItemView) !== this.view || event.defaultPrevented || event.isComposing ||
                event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat) return;
            const el = event.target as HTMLElement | null;
            if (!el || typeof el.closest !== 'function') return;
            if (el.closest('input, textarea, select, [contenteditable=true], .modal, .menu, .prompt') ||
                host.ownerDocument.querySelector('.menu, .modal, .prompt, .suggestion-container')) return;
            const inside = root.contains(el);
            if (!this.view.containerEl?.contains(el) && !host.contains(el) && !this.toolbar?.contains(el) && el !== host.ownerDocument.body) return;
            if (event.key.toLowerCase() === 'p' && this.target) this.toggle(this.target);
            else if (event.key === 'Escape' && this.pinned) this.toggle(this.pinned);
            else if (inside && this.pinned && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
                this.step(event.key === 'ArrowLeft' ? 'previous' : 'next');
            } else return;
            event.preventDefault();
            event.stopPropagation();
        };
        const syncKeydownDoc = () => {
            const doc = host.ownerDocument;
            if (this.keydownDoc === doc && this.keydownHandler === onKeyDown) return;
            if (this.keydownDoc && this.keydownHandler) {
                this.keydownDoc.removeEventListener('keydown', this.keydownHandler, true);
            }
            renderScope.registerDomEvent(doc, 'keydown', onKeyDown, true);
            this.keydownDoc = doc;
            this.keydownHandler = onKeyDown;
        };
        syncKeydownDoc();
        renderScope.registerEvent(app.workspace.on('active-leaf-change', () => { syncKeydownDoc(); this.mark(); }));
        renderScope.registerEvent(app.workspace.on('file-open', () => this.mark()));
        renderScope.registerEvent(app.workspace.on('layout-change', () => { syncKeydownDoc(); this.mark(); }));
        resize.observe(host);
        resize.observe(svg);
        renderScope.registerEvent(app.vault.on('modify', file => {
            if (file === this.pinned || file.path === this.hoverPath) {
                // Debounce rapid autosaves while keeping excerpts current.
                if (this.modifyTimer !== null) window.clearTimeout(this.modifyTimer);
                this.modifyTimer = window.setTimeout(() => {
                    this.modifyTimer = null;
                    this.refresh();
                }, 200);
            }
        }));
        renderScope.registerEvent(app.vault.on('rename', file => {
            if (!this.pinned || file !== this.pinned) return;
            const sourcePath = (this.view.plugin.settings.sourcePath || '').trim();
            if (sourcePath && sourcePath !== '/' && sourcePath !== '.' && !isPathInExplicitFolderScope(file.path, sourcePath)) {
                this.close();
                return;
            }
            this.pendingRename = this.pinned;
        }));
        renderScope.registerEvent(app.vault.on('delete', file => {
            if (file === this.pinned) this.close();
        }));
        renderScope.register(() => {
            resize.disconnect();
            if (this.modifyTimer !== null) {
                window.clearTimeout(this.modifyTimer);
                this.modifyTimer = null;
            }
            if (this.keydownDoc && this.keydownHandler) {
                this.keydownDoc.removeEventListener('keydown', this.keydownHandler, true);
                this.keydownDoc = undefined;
                this.keydownHandler = undefined;
            }
            this.clearOutlines();
            this.resetDetails();
            this.scroll = this.body?.scrollTop ?? this.scroll;
            this.groups.clear();
            this.wheelRadius = 0;
            this.hoverPath = this.hovered = this.svg = this.body = this.root = undefined;
            this.swapButton = undefined;
            this.watchEditor();
            this.syncToolbar();
            if (root.parentElement) delete root.parentElement.dataset.ertPreview;
            root.remove();
        });
        this.syncToolbar();
        this.mark();
        this.refresh();
    }

    /** `light` marks the wheel: after the one read below, before the details lay out, so both share a restyle. */
    hover(group: Element, event?: MouseEvent, light?: () => void) {
        if (group === this.hovered) { light?.(); return; }
        this.hovered = group;
        this.byFinger = !!event && (isTouch(event) || isPen(event));
        this.hoverPath = decodeURIComponent(group.getAttribute('data-path') || '');
        const bounds = this.svg?.getBoundingClientRect();
        if (bounds && event) this.hoverRight = event.clientX < bounds.left + bounds.width / 2;
        light?.();
        if (this.pinned) return;
        this.right = this.hoverRight;
        this.refresh();
    }

    leave() {
        this.hoverPath = this.hovered = undefined;
        if (this.pinned) return;
        this.resetDetails();
        if (this.root) this.root.hidden = true;
        this.syncHost();
    }

    /** Tell the timeline container which panel is showing, so the wheel's CSS needs no :has(). */
    private syncHost() {
        const root = this.root;
        const host = root?.parentElement;
        if (!root || !host) return;
        const state = root.hidden ? undefined : this.pinned ? 'pinned' : this.right ? 'right' : 'left';
        if (this.onPreviewChange) {
            this.onPreviewChange(state);
            return;
        }
        if (host.dataset.ertPreview === state) return;
        if (state) host.dataset.ertPreview = state;
        else delete host.dataset.ertPreview;
    }

    toggle(file: TFile) {
        if (this.pinned === file) { this.close(); return; }
        if (!this.pinned && !this.hoverPath) {
            const group = this.groups.get(file.path)?.[0];
            const angle = (Number(group?.getAttribute('data-start-angle')) + Number(group?.getAttribute('data-end-angle'))) / 2;
            this.right = Math.cos(angle) < 0;
        }
        this.pinned = file;
        if (!tracesHoveredScene(this.view.currentMode)) this.hoverPath = undefined;
        this.svg?.classList.remove('rt-global-fade', 'scene-hover');
        // The dense calendar tracks the lit elements and clears them in
        // onPinStateChange. Other wheels still use per-scene fading.
        if (!this.onPreviewChange && this.view.currentMode !== 'gossamer') {
            this.svg?.querySelectorAll('.rt-non-selected, .rt-selected').forEach(el => el.classList.remove('rt-non-selected', 'rt-selected'));
        }
        this.onPinStateChange?.('pinned');
        this.changeScene();
    }

    private close() {
        // Read the path back from the scene still under the pointer: a pin
        // can outlive the hovered path (step() forgets it).
        const hoverPath = this.hovered && tracesHoveredScene(this.view.currentMode)
            ? decodeURIComponent(this.hovered.getAttribute('data-path') || '') : undefined;
        const hovered = hoverPath && this.view.sceneData.some(scene => scene.path === hoverPath) ? this.hovered : undefined;
        const group = hovered ?? (this.pinned && this.groups.get(this.pinned.path)?.[0]);
        const returnFocus = this.root?.contains(this.root.ownerDocument.activeElement);
        this.pinned = undefined;
        this.pendingRename = undefined;
        this.swapButton = undefined;
        this.resume = undefined;
        this.syncToolbar();
        this.onlyHits = false;
        if (hovered) {
            this.hoverPath = hoverPath;
            this.right = this.hoverRight;
            this.onPinStateChange?.('unpinned', hovered);
            this.refresh();
        } else this.leave();
        this.mark();
        if (group && returnFocus) {
            group.setAttribute('tabindex', '-1');
            (group as SVGElement).focus({ preventScroll: true });
        }
    }

    private ordered() {
        const { currentMode, sceneData, plugin } = this.view;
        const paths = (scenes: TimelineItem[]) => scenes.map(scene => scene.path).filter((path): path is string => !!path);
        if (currentMode === 'chronologue') return paths(buildChronologueSceneSequence(sceneData));
        // Progress spreads the scenes over the subplot rings, so its outer ring is not the whole book.
        if (currentMode === 'progress') {
            return paths(buildStorySceneSequence(sceneData, {
                sortByWhen: usesWhenOrdering(currentMode, plugin.settings),
                isSagaScope: getTimelineScope(plugin.settings) === 'saga'
            }));
        }
        return this.narrative;
    }

    private navigation() {
        const search = this.view.plugin.searchState;
        return sceneNavigation(this.ordered(), this.pinned?.path ?? '', search.active && this.onlyHits ? search.hits : undefined);
    }

    private step(direction: 'previous' | 'next') {
        const path = this.navigation()[direction];
        const file = path && this.view.app.vault.getFileByPath(path);
        if (!file) return;
        this.hoverPath = this.hovered = undefined;
        this.pinned = file;
        this.changeScene();
        this.onPinStateChange?.('stepped');
    }

    private changeScene(focus = true) {
        this.syncToolbar();
        this.activeQuote = undefined;
        this.pinGeneration++;
        this.staleLinks.clear();
        this.expanded.clear();
        this.scroll = 0;
        this.body = undefined;
        this.refresh();
        if (focus) this.root?.focus({ preventScroll: true });
    }

    private watchEditor(leaf?: WorkspaceLeaf) {
        if (leaf === this.watching?.leaf) return;
        this.watching?.leaf.offref(this.watching.event);
        this.watching = leaf ? { leaf, event: leaf.on('pinned-change', () => this.mark()) } : undefined;
    }

    private swapBlock(editor: ReturnType<typeof visibleCompanion>) {
        if (!editor || !this.isScene(editor.file)) return t('ui.sceneDetails.noScene');
        if (editor.file === this.pinned) return t('ui.sceneDetails.same');
        if (editor.pinned) return t('ui.sceneDetails.protected');
    }

    private async swap() {
        const { app, leaf, plugin } = this.view;
        const reference = this.pinned;
        const editor = visibleCompanion(app, leaf);
        if (!reference || !editor || this.swapping || this.swapBlock(editor)) return;
        const exchange = async () => {
            if (!this.root || this.pinned !== reference || this.swapping || !this.isScene(editor.file)) return;
            const win = this.root.ownerDocument.win;
            let frame: number | undefined;
            let generation = this.pinGeneration;
            let shown = false;
            const current = () => this.root && this.pinGeneration === generation &&
                this.pinned === (shown ? editor.file : reference);
            const showPrevious = () => {
                shown = true;
                this.pinned = editor.file;
                this.changeScene(false);
                generation = this.pinGeneration;
            };
            // Obsidian can paint the new note long before openFile resolves.
            // Follow the verified tab on that frame, without guessing whether
            // a protected or redirected open will actually change the file.
            const followEditor = () => {
                if (!current()) return;
                const view = editor.leaf.view;
                if (view instanceof MarkdownView && view.file === reference) showPrevious();
                else frame = win.requestAnimationFrame(followEditor);
            };
            this.swapping = true;
            this.mark();
            let success = false;
            try {
                const resume = this.resume?.file === reference ? this.resume.state : undefined;
                const opening = exchangeCompanion(app, leaf, editor, reference, resume);
                followEditor();
                const previous = await opening;
                success = !!previous;
                if (!previous || !current()) return;
                this.resume = previous;
                if (!shown) showPrevious();
            } catch {
                success = false;
            } finally {
                if (frame !== undefined) win.cancelAnimationFrame(frame);
                this.swapping = false;
                if (!success && current()) {
                    if (shown) {
                        this.pinned = reference;
                        this.changeScene(false);
                    }
                    new Notice(t('ui.sceneDetails.swapFailed'));
                }
                this.mark();
            }
        };
        if (!await maybeHandleZeroDraftClick({
            app, file: reference, settings: plugin.settings, sceneTitle: reference.basename, onOverrideOpen: exchange
        })) await exchange();
    }

    private clearOutlines() {
        for (const observer of this.outlineObservers) observer.disconnect();
        this.outlineObservers = [];
        this.markers?.layer.replaceChildren();
        this.markers = undefined;
    }

    mark() {
        const svg = this.svg;
        if (!svg) return;
        const editor = visibleCompanion(this.view.app, this.view.leaf);
        const editorPath = editor?.file.path;
        this.watchEditor(this.pinned ? editor?.leaf : undefined);
        if (this.swapButton) {
            const reason = this.swapBlock(editor);
            this.swapButton.setAttribute('aria-disabled', String(!!reason || this.swapping));
            const label = reason ? `${t('ui.sceneDetails.swap')} — ${reason}` : t('ui.sceneDetails.swap');
            setAccessibleLabel(this.swapButton, label);
            setTooltip(this.swapButton, reason ?? t('ui.sceneDetails.swap'));
        }
        // A swap can fire file-open, layout-change and active-leaf-change
        // together. The button can change even when both markers stay put.
        const pinPath = this.pinned?.path;
        if (editorPath === this.markers?.editor && pinPath === this.markers?.pin) return;
        const layer = this.markers?.layer ?? svg.querySelector('.ert-reference-markers');
        this.clearOutlines();
        if (!layer) return;
        this.markers = { layer, editor: editorPath, pin: pinPath };
        if (editorPath) this.groups.get(editorPath)?.forEach(group => {
            const path = group.querySelector('.rt-scene-path');
            if (!path) return;
            const outline = svg.ownerDocument.win.createSvg('path');
            outline.classList.add('ert-scene-companion');
            const sync = () => {
                if (!markerVisible(outline, group, path)) return;
                outline.setAttribute('d', path.getAttribute('data-ert-painted-d') ?? path.getAttribute('d') ?? '');
            };
            sync();
            layer.appendChild(outline);
            // Title expansion temporarily redistributes neighboring arcs.
            const observer = new MutationObserver(sync);
            observer.observe(path, { attributeFilter: ['d', 'display'] });
            observer.observe(group, { attributeFilter: ['display'] });
            this.outlineObservers.push(observer);
        });
        if (!this.pinned) return;
        for (const group of this.groups.get(this.pinned.path) ?? []) {
            const titleArc = group.querySelector<SVGPathElement>('path[id^="textPath-"]');
            if (!titleArc) continue;
            const inner = Number(group.getAttribute('data-inner-r'));
            const outer = Number(group.getAttribute('data-outer-r'));
            const thickness = outer - inner;
            if (!(thickness > 0)) continue;

            const pin = svg.ownerDocument.win.createSvg('path', {
                cls: 'ert-reference-pin', attr: { d: SCENE_PIN_SHAPE, 'aria-hidden': 'true' }
            });
            const place = (angle: number, radius: number, scale: number) => {
                pin.setAttribute('transform',
                    `translate(${radius * Math.cos(angle)} ${radius * Math.sin(angle)}) rotate(42) scale(${scale})`);
            };
            layer.appendChild(pin);
            const path = group.querySelector('.rt-scene-path');
            const id = path?.id;
            const badgeGroup = id ? this.view.getSquareGroupForSceneId(svg, id) : null;
            const badgeRect = badgeGroup?.querySelector('rect');
            const sync = () => {
                if (!markerVisible(pin, group, path)) return;
                // The wedge, its title arc and its number square all move while a hovered title takes room.
                const length = titleArc.getTotalLength();
                const point = titleArc.getPointAtLength(length / 2);
                const titleRadius = Math.hypot(point.x, point.y);
                // Every mode: beside the number square, on the square's own track.
                const badge = badgeGroup && badgeRect
                    ? badgeNow(badgeGroup.getAttribute('transform'), badgeRect.width.baseVal.value, badgeRect.height.baseVal.value)
                    : undefined;
                const start = badge ? badge.start : Number(group.getAttribute('data-start-angle-raw'));
                const beside = titleRadius > 0
                    ? pinBesideBadge(start, start + length / titleRadius, inner, outer, badge ? badge.width : 0, badge ? badge.height : 0) // SAFE: a scene with no number square keeps the pin on the leading spoke
                    : undefined;
                if (beside) {
                    place(beside.angle, beside.radius, beside.scale);
                    return;
                }
                // No room beside the square: under the middle of the title.
                const angle = Math.atan2(point.y, point.x);
                const radius = inner + Math.min(18, thickness * 0.42);
                const scale = Math.min(1.65, thickness / 22);
                place(angle, radius, scale);
            };
            sync();
            const observer = new MutationObserver(sync);
            observer.observe(titleArc, { attributeFilter: ['d'] });
            observer.observe(group, { attributeFilter: ['display'] });
            if (path) observer.observe(path, { attributeFilter: ['display'] });
            if (badgeGroup) observer.observe(badgeGroup, { attributeFilter: ['transform'] });
            this.outlineObservers.push(observer);
        }
    }

    private markRim() {
        if (!this.onPreviewChange && !this.rimMarked && this.svg?.isConnected && this.view.currentMode === 'chronologue') {
            this.rimMarked = markChronologueSides(this.svg);
        }
    }

    private layout() {
        const { svg, root } = this;
        const host = root?.parentElement;
        if (!host || !svg || !root || root.hidden || this.pinned) return;
        const matrix = svg.getScreenCTM();
        if (!matrix) return;
        const bounds = host.getBoundingClientRect();
        const radius = this.wheelRadius * matrix.a;
        const box = previewBox(radius, this.right);
        root.setCssProps({
            '--ert-preview-x': (matrix.e - bounds.left + box.x) + 'px',
            '--ert-preview-y': (matrix.f - bounds.top + box.y) + 'px',
            '--ert-preview-width': box.width + 'px', '--ert-preview-height': box.height + 'px',
            '--ert-preview-radius': radius + 'px',
            '--ert-preview-hub': (INNER_RADIUS * matrix.a) + 'px',
            '--ert-preview-left': (-radius - box.x) + 'px', '--ert-preview-top': (-radius - box.y) + 'px',
            '--ert-preview-column': box.column + 'px',
            '--ert-preview-font': Math.min(16, Math.max(11, radius * 0.03)) + 'px'
        });
        const body = this.body;
        const hints = root.querySelectorAll<HTMLElement>('.ert-reference-hint');
        if (!body) return;
        const sections = Array.from(body.querySelectorAll<HTMLElement>(':scope > .ert-preview-section'));
        // Batch measurements. The common column width keeps reflow off the
        // normal hover path. Only unusually tall sections need to narrow.
        for (const section of sections) section.setCssProps({ '--ert-section-width': box.column + 'px' });
        const end = box.y + box.height;
        const position = (section: HTMLElement) => {
            const rect = section.getBoundingClientRect();
            const top = Math.min(end, rect.top - matrix.f);
            const bottom = Math.min(end, rect.bottom - matrix.f);
            const { left, width } = previewSection(radius, INNER_RADIUS * matrix.a, this.right, top, bottom);
            return { '--ert-section-left': left + 'px', '--ert-section-width': width + 'px' };
        };
        const positions = sections.map(position);
        sections.forEach((section, i) => section.setCssProps(positions[i]));
        if (positions.some(pos => pos['--ert-section-width'] !== box.column + 'px')) {
            const adjusted = sections.map(position);
            sections.forEach((section, i) => section.setCssProps(adjusted[i]));
        }
        if (!hints.length) return;
        const parts = Array.from(hints[0].children) as HTMLElement[];
        const metricsByPart = parts.map(part => ({ width: part.offsetWidth, height: part.offsetHeight, kind: part.dataset.kind ?? 'word' }));
        const { track, angles, start, end: hintEnd } = previewHintArc(radius, this.right, metricsByPart);
        const backing = root.querySelectorAll('.ert-reference-hint-backing > path');
        const height = Math.max(0, ...metricsByPart.map((part, i) => angles[i] === null ? 0 : part.height));
        backing.forEach((path, i) => {
            path.setAttribute('d', height ? previewHintBacking(track, start, hintEnd, i > 0) : '');
            path.setAttribute('stroke-width', String(height + 9));
        });
        // Reverse both the radius and the tangent on the lower arc. The
        // words stay upright, at exactly the same x coordinates as above.
        hints.forEach(hint => {
            const direction = hint.hasClass('is-echo') ? -1 : 1;
            hint.setCssProps({ '--ert-hint-offset': -track * direction + 'px' });
            angles.forEach((angle, i) => {
                const part = hint.children[i] as HTMLElement;
                part.toggleClass('ert-preview-clipped', angle === null);
                part.setCssProps({ '--ert-hint-angle': (angle ?? 0) * direction + 'rad' });
            });
        });
        // Keep the count beside the content it describes. Reserve its height
        // before deciding which rows are fully visible.
        const rows = sections.flatMap(section => Array.from(section.children))
            .flatMap(child => child.hasClass('ert-reference-fields') || child.hasClass('ert-reference-notices') ? Array.from(child.children) : [child]);
        const metrics = rows.map(row => ({
            bottom: row.getBoundingClientRect().bottom,
            truncated: row.scrollHeight > row.clientHeight + 1 ||
                Array.from(row.children).some(child => child.scrollHeight > child.clientHeight + 1)
        }));
        const more = root.querySelector<HTMLElement>('.ert-reference-more');
        const updateCount = () => {
            const limit = body.getBoundingClientRect().bottom + 1;
            const count = metrics.filter(row => row.bottom > limit || row.truncated).length;
            more?.setText(count ? t('ui.sceneDetails.more', { count }) : '');
            return limit;
        };
        let limit = updateCount();
        if (Math.abs(body.getBoundingClientRect().bottom + 1 - limit) > 1) limit = updateCount();
        rows.forEach((row, i) => row.classList.toggle('ert-preview-clipped', metrics[i].bottom > limit));
        if (more?.textContent) more.setCssProps(position(more));
    }

    private groupPreview(body: HTMLElement) {
        let previous = '';
        let section: HTMLElement | undefined;
        for (const row of Array.from(body.children)) {
            const field = row.getAttribute('data-field') ?? '';
            const category = ['when', 'home', 'planet', 'duration', 'time-notice'].includes(field) ? 'time'
                : row.classList.contains('ert-reference-fields') ? 'properties'
                : row.classList.contains('ert-preview-pulse') ? 'pulse' : '';
            if (!section || !category || category !== previous) {
                section = body.createDiv({ cls: 'ert-preview-section' });
                if (category) section.dataset.section = category;
            }
            section.appendChild(row);
            previous = category;
        }
        // A wide panel puts a clock time beside the Duration. A class, not :has(), marks those sections.
        for (const time of Array.from(body.querySelectorAll<HTMLElement>(':scope > .ert-preview-section[data-section=time]'))) {
            time.toggleClass('is-clock-beside-duration',
                !!time.querySelector('[data-field=duration]') && !!time.querySelector('.ert-reference-clock'));
        }
    }

    private header(root: HTMLElement) {
        const bar = root.createDiv({ cls: 'ert-reference-bar' });
        const nav = this.navigation();
        const search = this.view.plugin.searchState;
        button(bar, 'chevron-left', t('ui.sceneDetails.previous'), () => this.step('previous')).disabled = !nav.previous;
        button(bar, 'chevron-right', t('ui.sceneDetails.next'), () => this.step('next')).disabled = !nav.next;
        bar.createSpan({ cls: 'ert-reference-mode', text: t(this.view.currentMode === 'chronologue' ? 'ui.sceneDetails.chrono' : 'ui.sceneDetails.narrative') });
        bar.createSpan({ cls: 'ert-reference-position', text: nav.index >= 0 ? t('ui.sceneDetails.position', { index: nav.index + 1, total: nav.total }) : t('ui.sceneDetails.outside') });
        const actions = bar.createDiv({ cls: 'ert-reference-actions' });
        this.swapButton = button(actions, 'arrow-left-right', t('ui.sceneDetails.swap'), () => { void this.swap(); });
        this.swapButton.addClass('ert-reference-swap');
        const move = button(actions, this.right ? 'panel-left' : 'panel-right', t(this.right ? 'ui.sceneDetails.left' : 'ui.sceneDetails.right'), () => {
            this.right = !this.right;
            root.classList.toggle('is-right', this.right);
            this.syncHost();
            setIcon(move, this.right ? 'panel-left' : 'panel-right');
            const label = t(this.right ? 'ui.sceneDetails.left' : 'ui.sceneDetails.right');
            setAccessibleLabel(move, label);
            setTooltip(move, label);
        });
        button(actions, 'x', t('ui.sceneDetails.close'), () => this.close());
        if (!search.active) return;
        const row = root.createDiv({ cls: 'ert-reference-search' });
        const filter = button(row, 'list-filter', t(this.onlyHits ? 'ui.sceneDetails.all' : 'ui.sceneDetails.matches'), () => {
            this.onlyHits = !this.onlyHits;
            this.refresh();
        });
        filter.setAttribute('aria-pressed', String(this.onlyHits));
        filter.createSpan({ text: t(this.onlyHits ? 'ui.sceneDetails.matches' : 'ui.sceneDetails.all') });
        const chip = row.createDiv({ cls: 'ert-reference-query' });
        const edit = button(chip, 'search', t('ui.sceneDetails.edit'), () => this.view.focusTimelineSearchInput());
        const count = this.ordered().filter(path => search.hits.has(path)).length;
        edit.createSpan({ text: search.term });
        edit.createSpan({ text: count === 1 ? t('ui.sceneDetails.single') : t('ui.sceneDetails.count', { count }) });
        button(chip, 'x', t('ui.sceneDetails.clear'), () => this.view.plugin.clearSearch());
    }

    private resetDetails() {
        this.revision++;
        this.unwatchLookup?.();
        this.unwatchLookup = undefined;
    }

    /** Redraw when the shown scene's properties changed, even if nothing on the wheel did. */
    refreshIfChanged() {
        const path = this.pinned?.path ?? this.hoverPath;
        if (this.root && path && drawnProperties(this.view.sceneData, path) !== this.drawn) this.refresh();
    }

    refresh() {
        const root = this.root;
        if (!root) return;
        const { plugin, sceneData } = this.view;
        const search = plugin.searchState;
        if (!search.active) this.onlyHits = false;
        const file = this.pinned;
        const path = file?.path ?? this.hoverPath;
        if (!path) return;
        const copies = sceneData.filter(item => item.path === path);
        const scene = copies[0];
        if (!scene) {
            // Only keep the pin transiently when Obsidian renamed the file inside the active book and sceneData has not rebuilt yet.
            const sourcePath = (plugin.settings.sourcePath || '').trim();
            const inBook = !sourcePath || sourcePath === '/' || sourcePath === '.' || isPathInExplicitFolderScope(file?.path ?? '', sourcePath);
            if (file && file === this.pendingRename && inBook && this.view.app.vault.getFileByPath(file.path) === file) return;
            this.close();
            return;
        }
        if (file && file === this.pendingRename) this.pendingRename = undefined;
        this.drawn = drawnProperties(sceneData, path);
        root.hidden = false;
        this.syncHost();
        const group = this.groups.get(path)?.[0];
        const color = group && resolveSubplotColorFromGroup(group);
        this.resetDetails();
        this.scroll = file ? this.body?.scrollTop ?? this.scroll : 0;
        this.userScrolled = false;
        const focused = root.contains(root.ownerDocument.activeElement);
        root.empty();
        this.markRim();
        root.toggleClass('is-right', this.right);
        root.toggleClass('is-pinned', !!file);
        root.toggleClass('ert-follow-obsidian', plugin.settings.readabilityScale === 'follow');
        root.setCssProps({ '--ert-reference-color': color || 'var(--text-accent)' });
        if (file) {
            root.tabIndex = -1;
            this.header(root);
            this.mark();
        } else root.removeAttribute('tabindex');
        const body = this.body = root.createDiv({ cls: 'ert-reference-body' });
        body.onscroll = () => { this.userScrolled = true; };
        const profile = getActivePlanetaryProfile(plugin.settings);
        const planet = planetaryParts(scene, profile, plugin.settings.planetaryProfiles);
        const fields = sceneFields(scene, plugin.settings, planetaryLineFor(scene, profile, plugin.settings.planetaryProfiles));
        const subplot = fields.find(row => row.id === 'subplot');
        if (subplot) subplot.text = [...new Set(copies.map(item => item.subplot).filter(Boolean))].join(', ');
        const hit = search.active ? search.hits.get(path) : undefined;
        const terms = shouldHighlightMetadataTerm(search) && hit && hit.source !== 'body'
            ? (hit.fieldEvidence?.length ? hit.fieldEvidence : [search.term]) : [];
        const matches = (row: DetailField) => row.searchable && terms.some(term => numericDateMatches(row, term) || row.text.toLowerCase().includes(term.toLowerCase()));
        const previewLimit = getSynopsisHoverWordLimit(plugin.settings);
        // Size the label column to its contents. A long custom label shouldn't widen POV and Cast.
        const propertyGroup = (kind: 'people' | 'custom') => {
            const previous = body.lastElementChild;
            if (previous?.getAttribute('data-group') === kind) return previous;
            const group = body.createDiv({ cls: 'ert-reference-fields' });
            group.dataset.group = kind;
            return group;
        };
        const render = (row: DetailField) => {
            const { id, raw } = row;
            if (id === 'planet' && planet) {
                const line = notice(body, 'planet', { icon: 'orbit', label: planet.label, detail: planet.date, terms });
                line.dataset.field = id;
                if (matches(row)) line.addClass('is-match');
                return;
            }
            const custom = id.startsWith('custom:');
            const line = (custom ? propertyGroup('custom') : body).createDiv({ cls: 'ert-reference-line' });
            line.dataset.field = id;
            const matched = matches(row);
            let text = row.text;
            if (!file && !matched && id === 'synopsis') text = truncateToWordLimit(text, previewLimit);
            if (!file && matched && text.length > 150) {
                const at = Math.min(...terms.map(term => text.toLowerCase().indexOf(term.toLowerCase())).filter(pos => pos >= 0));
                if (at > 70 && Number.isFinite(at)) text = '…' + text.slice(at - 50);
            }
            if (id === 'title' && file) {
                const title = line.createEl('button', { cls: 'ert-reference-title', type: 'button' });
                title.onclick = event => { void openSceneNote(this.view, file, root, event); };
                highlight(title, text, terms);
                setIcon(title.createSpan({ cls: 'ert-reference-open' }), 'arrow-up-right');
                setTooltip(title, t('ui.sceneDetails.open'));
                return;
            }
            if (custom) {
                line.addClass('ert-reference-prop');
                const label = line.createSpan();
                if (row.icon) setIcon(label.createSpan(), row.icon);
                label.appendText(row.label || '');
            }
            if (row.clock) {
                const { date, place, time } = row.clock;
                line.addClass('ert-reference-clock');
                const location = line.createSpan();
                if (id === 'home') {
                    const home = location.createSpan();
                    setIcon(home, 'map');
                    setAccessibleLabel(home, t('ui.sceneDetails.home'));
                    if (file) setTooltip(home, t('ui.sceneDetails.home'));
                    location.appendText(' ');
                }
                highlight(location, place, terms);
                const day = line.createSpan();
                if (terms.some(term => numericDateMatches(row, term))) day.createEl('mark', { text: date });
                else highlight(day, date, terms);
                highlight(line.createEl('strong'), time, terms);
                if (matched && !line.querySelector('mark')) line.addClass('is-clock-match');
                return;
            }
            if (id === 'duration') setIcon(line.createSpan(), 'clock-3');
            const content = line.createSpan();
            if (file && (Array.isArray(raw) || typeof raw === 'string') && /\[\[/.test(String(raw))) {
                this.links(content, raw, path, row.searchable ? terms : []);
            } else highlight(content, text, row.searchable ? terms : []);
            if (matched) line.addClass('is-match');
        };
        const primary = fields.filter(row => ['title', 'when', 'home', 'planet', 'duration', 'subplot'].includes(row.id));
        if (subplot) render(subplot);
        // What's wrong with the scene's time, and a backdrop's end, sit under its date.
        const timeNotes = () => {
            const problem = sceneTimeNotice(scene, sceneData);
            if (problem) {
                const line = notice(body, problem.kind, { icon: TIME_ICONS[problem.kind], fix: problem.fix, label: problem.label, detail: problem.detail });
                line.dataset.field = 'time-notice';
                line.setAttribute('role', 'note');
                setAccessibleLabel(line, problem.message);
                if (file) setTooltip(line, problem.message);
            }
            if (scene.itemType === 'Backdrop' && scene.End) {
                const end = t('ui.synopsisManager.backdropEnd', { end: formatSceneDetailDate(String(scene.End), true) });
                notice(body, 'end', { icon: 'arrow-right-to-line', detail: end }).dataset.field = 'time-notice';
            }
        };
        const shown = primary.filter(row => row !== subplot);
        const after = [...shown].reverse().find(row => row.id === 'home' || row.id === 'when') ?? shown.find(row => row.id === 'title');
        shown.forEach(row => { render(row); if (row === after) timeNotes(); });
        if (!after) timeNotes();
        const rest = fields.filter(row => !primary.includes(row));
        if (!file) rest.sort((a, b) => Number(matches(b)) - Number(matches(a)));
        const character = rest.find(row => row.id === 'character');
        const matched = !!character && matches(character);
        const { pov, cast } = scenePeople(scene, bookNarrationMode(scene, plugin.settings),
            readFrontmatterFieldValue(scene.rawFrontmatter, 'Character'), matched);
        const people = (id: string, label: string, names: ScenePerson[], icon?: string) => {
            if (!names.length) return;
            const line = propertyGroup('people').createDiv({ cls: 'ert-reference-prop ert-reference-people' });
            line.dataset.field = id;
            const key = line.createSpan();
            if (icon) setIcon(key.createSpan(), icon);
            key.appendText(label);
            const value = line.createSpan();
            names.forEach(({ name, display, marker, target }, i) => {
                if (i) value.appendText(', ');
                const item = file && target ? this.internalLink(value, target, path) : value.createSpan();
                highlight(item, display, terms);
                if (display !== name) {
                    setAccessibleLabel(item, name);
                    if (file) setTooltip(item, name);
                }
                if (marker) value.createEl('sup', { text: marker });
            });
            if (value.querySelector('mark')) line.addClass('is-match');
        };
        if (!character && pov.length && !isBeatNote(scene) && scene.itemType !== 'Backdrop') {
            rest.push({ id: 'character', text: '', searchable: false });
        }
        for (const row of rest) {
            if (row.id === 'character') {
                people('pov', t('ui.sceneDetails.pov'), pov);
                people('character', row.label || t('ui.sceneDetails.cast'), cast, row.icon);
            } else render(row);
        }
        if (hit && hit.source !== 'body' && !fields.some(matches)) {
            body.createDiv({ cls: 'ert-reference-reason', text: t('ui.sceneDetails.field') });
        }
        if (hit && hit.source !== 'timelineFields') {
            const item = body.createDiv({ cls: 'ert-reference-passage' });
            item.createEl('strong', { text: t('ui.sceneDetails.body') });
            const source = file ?? this.view.app.vault.getFileByPath(path);
            if (source && hit.evidence.length) void this.passages(item, source, hit.evidence);
        }
        if (hit?.reason) body.createDiv({ cls: 'ert-reference-reason', text: hit.reason });
        this.notes(body, scene, path, !!file);
        if (!file) this.groupPreview(body);
        if (!file && !isBeatNote(scene) && scene.itemType !== 'Backdrop') {
            pinHint(root, this.byFinger ? () => { if (this.target) this.toggle(this.target); } : undefined);
        }
        body.scrollTop = this.scroll;
        if (focused) root.focus({ preventScroll: true });
        this.layout();
    }

    private async passages(parent: HTMLElement, file: TFile, evidence: string[]) {
        const { app, plugin } = this.view;
        const search = plugin.searchState;
        const run = search.runId;
        const revision = this.revision;
        const path = file.path;
        const current = () => revision === this.revision && file.path === path && run === search.runId &&
            search.hits.get(path)?.evidence === evidence;
        const open = async (selected: Passage, event: MouseEvent) => {
            if (current()) await openSceneNote(this.view, file, parent, event, selected, current);
        };
        try {
            const { content, bodyStart, occurrences } = await readPassages(app, file, evidence);
            if (!current()) return;
            if (!occurrences.length) parent.createDiv({ text: t('ui.sceneDetails.stale') });
            for (const range of occurrences.slice(0, 50)) {
                const [a, b] = range;
                const row = parent.createDiv();
                const start = Math.max(bodyStart, content.lastIndexOf('\n', a - 1) + 1, a - 72);
                const newline = content.indexOf('\n', b);
                const end = Math.min(newline < 0 ? content.length : newline, b + 72);
                row.appendText((start === a - 72 ? '…' : '') + content.slice(start, a));
                row.createEl('mark', { text: content.slice(a, b) });
                row.appendText(content.slice(b, end) + (end === b + 72 ? '…' : ''));
                if (!this.pinned) break;
                const action = row.createEl('button', { cls: 'clickable-icon ert-reference-passage-open', text: t('ui.sceneDetails.passage') });
                action.onclick = event => { void open({ content, range }, event); };
            }
            if (this.body && !this.userScrolled) this.body.scrollTop = this.scroll;
            this.layout();
        } catch {
            if (current()) parent.createDiv({ text: t('ui.sceneDetails.stale') });
        }
    }

    private internalLink(parent: HTMLElement, target: string, path: string) {
        const link = parent.createEl('a', { cls: 'internal-link ert-reference-link', href: '#' });
        link.onclick = event => {
            event.preventDefault();
            void this.view.app.workspace.openLinkText(target, path, true);
        };
        return link;
    }

    private links(parent: HTMLElement, raw: unknown, path: string, terms: string[]) {
        const items = Array.isArray(raw) ? raw : [raw];
        items.forEach((item, i) => {
            if (i) parent.appendText(', ');
            const value = String(item);
            let end = 0;
            for (const match of value.matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)) {
                highlight(parent, value.slice(end, match.index), terms);
                highlight(this.internalLink(parent, match[1], path), formatHoverMetadataValue(match[0]), terms);
                end = match.index + match[0].length;
            }
            highlight(parent, value.slice(end), terms);
        });
    }

    private passageButtons(refs: PulseReference[] | undefined) {
        if (!Array.isArray(refs) || !refs.length) return;
        const { vault } = this.view.app;
        const revision = this.revision;
        const actions = createSpan({ cls: 'ert-pulse-passages' });
        for (const [index, ref] of refs.entries()) {
            const file = vault.getFileByPath(ref.path);
            const key = ref.key ?? ref.path + ref.quote;
            if (!file || this.staleLinks.has(key)) continue;
            const action = actions.createEl('button', { cls: 'clickable-icon ert-pulse-passage', type: 'button' });
            if (this.activeQuote === key) action.setAttribute('aria-current', 'location');
            setIcon(action, 'quote');
            const title = refs.length === 1 ? t('ui.sceneDetails.passage')
                : t('ui.sceneDetails.pulseTarget', { index: index + 1, total: refs.length });
            const quote = /^["“«「『]|["”»」』]$/u.test(ref.quote)
                ? ref.quote
                : t('ui.sceneDetails.quoted', { text: ref.quote });
            const method = ref.linker === 'script' ? t('settings.ai.config.textOnly') : ref.linker && getModelDisplayName(ref.linker);
            const tooltip = [title, '', file.basename, quote];
            if (method) tooltip.push('', t('sceneAnalysis.links.linkedBy', { method }));
            setTooltip(action, tooltip.join('\n'), { placement: 'top' });
            const current = () => revision === this.revision && action.isConnected &&
                !!this.pinned && vault.getFileByPath(ref.path) === file;
            const retire = () => {
                if (this.activeQuote === key) this.activeQuote = undefined;
                this.staleLinks.add(key);
                action.remove();
                if (!actions.childElementCount) actions.remove();
            };
            action.onclick = event => {
                if (!current()) {
                    retire();
                    new Notice(t('ui.sceneDetails.pulseChanged'));
                    return;
                }
                const select = () => {
                    this.activeQuote = key;
                    this.root?.querySelector('.ert-pulse-passage[aria-current]')?.removeAttribute('aria-current');
                    action.setAttribute('aria-current', 'location');
                };
                void openSceneNote(this.view, file, action, event, { quote: ref.quote, context: ref.context, verify: ref.verify, retire, select }, current);
            };
        }
        return actions.childElementCount ? actions : undefined;
    }

    private async savedPassages(heading: HTMLElement, scene: TimelineItem, file: TFile, full: boolean,
        slots: Map<string, HTMLElement>) {
        const { plugin } = this.view;
        const generation = this.pinGeneration;
        const revision = this.revision;
        const pinned = () => this.pinGeneration === generation && this.pinned === file && !!this.root &&
            (plugin.settings.showFullTripletAnalysis ?? true) === full;
        const lines = pulseLinesFrom(scene);
        const saved = await plugin.pulsePassages.load(file, lines, full);
        if (!pinned() || revision !== this.revision || !heading.isConnected) return;
        let linked = false;
        for (const finding of saved.findings) {
            const slot = slots.get(sections[roles.indexOf(finding.scene)] + finding.line);
            if (!slot) continue;
            const refs = activeLinks(saved, finding.key).flatMap(ref => {
                const target = saved.files[ref.scene];
                return target ? [{
                    path: target.path, quote: ref.quote, context: ref.context, linker: ref.linker,
                    key: [saved.version, finding.key, ref.scene, ref.context].join(':'),
                    verify: (content: string) => plugin.pulsePassages.verify(saved, ref.scene, target, content)
                }] : [];
            });
            const actions = this.passageButtons(refs);
            if (actions) {
                linked = true;
                slot.prepend(actions);
            }
        }
        this.unwatchLookup = mountPassageLookup(heading, plugin, file, lines, saved, linked, pinned);
    }

    private notes(body: HTMLElement, scene: TimelineItem, path: string, linked: boolean) {
        const notes = body.createDiv({ cls: 'ert-reference-notices' });
        const edits = pendingEditLines(scene.pendingEdits, path.split('/').pop()?.replace(/\.md$/i, ''));
        if (edits.length) {
            const line = notice(notes, 'pending', { icon: 'pencil', label: t('ui.sceneDetails.pending') });
            const copy = line.querySelector<HTMLElement>('.ert-reference-notice-copy');
            edits.forEach((edit, i) => {
                if (!copy) return;
                if (!i) copy.appendText(' ');
                const item = copy.createSpan({ cls: 'ert-pending-edit' });
                if (edit.brief) {
                    // A short tag says the line came from Inquiry; pinned, it opens the brief.
                    const tag = linked ? this.internalLink(item, edit.brief, path) : item.createSpan();
                    tag.addClass('ert-pending-source');
                    tag.setText(t('ui.sceneDetails.inquirySource'));
                    if (linked) setTooltip(tag, edit.brief);
                }
                item.appendText(stripWikiLinks(edit.text));
            });
        }
        if (scene.due && isOverdueAndIncomplete(scene)) {
            notice(notes, 'due', { icon: 'alarm-clock', fix: true, label: t('ui.sceneDetails.overdue'),
                detail: t('ui.sceneDetails.dueOn', { date: formatSceneDetailDate(String(scene.due), false) }) });
        }
        const warning = scene.rawFrontmatter?.['Pulse Review Warning'];
        if (warning) notice(notes, 'pulse-warning', { icon: 'alert-triangle', fix: true, detail: formatHoverMetadataValue(warning) });
        const latest = isBeatNote(scene) && latestGossamerScore(scene.rawFrontmatter ?? {}, this.view.plugin.gossamerSelectedSignal);
        if (latest) {
            notice(notes, 'gossamer', { badge: String(latest.score), label: t('ui.sceneDetails.gossamerRun', { run: latest.run }), detail: latest.justification });
        }
        if (!notes.childElementCount) notes.remove();
        const showTripletNeighbors = !!this.pinned && (this.view.plugin.settings.showFullTripletAnalysis ?? true);
        const blocks = selectSavedPulseBlocks(scene, showTripletNeighbors);
        if (!blocks.length) return;
        const pulse = body.createDiv({ cls: 'ert-reference-note ert-reference-pulse' });
        const heading = this.pinned ? pulse.createDiv({ cls: 'ert-pulse-title' }) : pulse;
        heading.createEl('strong', { cls: 'ert-pulse-heading', text: t('ui.sceneDetails.pulse') });
        const slots = new Map<string, HTMLElement>();
        const references = typeof __RT_PULSE_PASSAGES__ !== 'undefined' ? __RT_PULSE_PASSAGES__[path] : undefined;
        for (const block of blocks) {
            const [lead, ...lines] = savedPulseLines(block.text);
            if (!lead) continue;
            const headline = pulseRow(lead, block.key === 'currentSceneAnalysis');
            if (!this.pinned) {
                pulse.addClass('ert-preview-pulse');
                if (headline.graded) pulseSymbol(pulse, headline.symbol);
                const text = headline.graded ? headline.comment : lead;
                if (text) pulse.appendText(' ' + text);
                continue;
            }

            const findings = references?.[block.key];
            // A neighbor's first finding is the disclosure label. Keep its buttons outside
            // the summary so that opening a passage never toggles the remaining findings.
            const actions = !headline.graded && this.passageButtons(findings?.[lead]);
            const section = !headline.graded ? pulse.createDiv({ cls: 'ert-pulse-section' }) : pulse;
            if (!headline.graded) slots.set(block.key + 0, section);
            if (actions) section.appendChild(actions);
            const detail = lines.length ? section.createEl('details') : undefined;
            const title = detail ? detail.createEl('summary') : section.createDiv();
            title.addClass('ert-pulse-row');
            pulsePages(title, block.key);
            pulseSymbol(title, headline.symbol);
            const copy = title.createSpan({ cls: 'ert-pulse-copy' });
            const label = headline.graded ? scene.title : headline.label;
            if (label) copy.createEl('strong', { text: label });
            if (headline.comment) copy.createSpan({ text: headline.comment });
            if (!detail) continue;
            detail.open = this.expanded.has(block.key);
            detail.ontoggle = () => {
                if (!detail.isConnected) return;
                if (detail.open) this.expanded.add(block.key);
                else this.expanded.delete(block.key);
            };
            for (const [index, line] of lines.entries()) {
                const finding = pulseRow(line);
                const item = detail.createDiv({ cls: 'ert-pulse-row ert-pulse-finding' });
                pulseSymbol(item, finding.symbol);
                const bodyText = item.createSpan({ cls: 'ert-pulse-copy' });
                slots.set(block.key + (index + 1), bodyText);
                const links = this.passageButtons(findings?.[line]);
                if (links) bodyText.appendChild(links);
                if (finding.label) bodyText.createEl('strong', { text: finding.label });
                if (finding.comment) bodyText.appendText(' ' + finding.comment);
            }
        }
        if (this.pinned && !references && slots.size) {
            void this.savedPassages(heading, scene, this.pinned, showTripletNeighbors, slots).catch(() => {
                if (heading.isConnected) setTooltip(heading, t('ui.sceneDetails.locateUnavailable'));
            });
        }
    }
}
