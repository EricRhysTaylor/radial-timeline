import { Component, Notice, setIcon, TFile, type ItemView } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { buildTableRow, compareManuscriptRows } from './timetableModel';
import { setAccessibleLabel, setTooltip } from '../utils/domTooltip';
import { isStoryActHeading, selectedCanvasBounds, storyActHeadingLabel, storyAxis, storyKeyStep, storyPosition, storyProgress } from './canvasNavigation';
import { placeKeyPanel, renderLegendSurface, wireLegendTrigger, type LegendSection } from '../view/interactions/LegendPanel';
import { isStoryMapPath } from './storyMapPaths';
import { transposeStoryCanvas } from './canvasOrientation';
import type { StoryCanvasData } from './canvasSketches';
import { StoryMapReviewModal, mapScenes } from './StoryMapReviewModal';
import { diffStoryMap } from './storyMapDiff';
import { isStoryMapProvenance } from './storyMapProvenance';
import { hydrateStoryMap } from './storyMapPortable';
import { wireTouchSlider } from './touchSlider';

type NodeData = { id?: string; type?: string; file?: string; text?: string; x?: number; y?: number; width?: number; height?: number };
type Canvas = { nodes?: Map<string, { nodeEl?: HTMLElement; getData?: () => NodeData }>; selection?: Set<{ getData?: () => NodeData }>; x?: number; y?: number; zoom?: number; getData?: () => StoryCanvasData; setData?: (data: StoryCanvasData) => void; requestSave?: (pushHistory?: boolean) => void; setViewport?: (x: number, y: number, zoom: number) => void; zoomToFit?: () => void; zoomToBbox?: (bounds: { minX: number; minY: number; maxX: number; maxY: number }) => void };

/**
 * The Radial Timeline bar on a Canvas. Generated story maps get the scene
 * slider; the bar shows the key to how a map becomes a timeline on a story
 * map, on a Canvas with book notes, and while idea cards are selected.
 * Cards are given subplots from their right-click menu
 * (timetable/CanvasSubplotMenu).
 */
export class CanvasStoryNavigator {
    private root: HTMLElement | null = null;
    private path = '';
    private storyMap = false;
    private hasBookCards = false;
    private events = new Component();
    private readonly actLabels = new Map<HTMLElement, HTMLElement>();
    constructor(private readonly plugin: RadialTimelinePlugin, private readonly view: ItemView) {}

    private canvas(): Canvas | undefined { return (this.view as unknown as { canvas?: Canvas }).canvas; }

    /** Whether idea cards are selected: text cards, never Act cards or linked notes. */
    private ideasSelected(): boolean {
        const selected = this.canvas()?.selection;
        return selected instanceof Set && [...selected].some(node => {
            const data = node.getData?.();
            return data?.type === 'text' && !(typeof data.text === 'string' && isStoryActHeading(data.text)); // SAFE: a card with no text is no heading
        });
    }

    private updateBar(): void {
        if (!this.root) return;
        this.root.toggle(this.plugin.settings.books.some(book => book.sourceFolder.trim()) && (this.storyMap || this.hasBookCards || this.ideasSelected()));
    }

    private keySections(): LegendSection[] {
        return [
            {
                title: t('ui.canvasSketch.keyWorkflow'),
                rows: [
                    { icon: 'square-dashed', label: t('ui.canvasSketch.keySelect'), detail: t('ui.canvasSketch.keySelectDetail') },
                    { icon: 'palette', label: t('ui.canvasSketch.keyColor'), detail: t('ui.canvasSketch.keyColorDetail') },
                    { icon: 'book-open', label: t('ui.canvasSketch.keyActs'), detail: t('ui.canvasSketch.keyActsDetail') },
                    { icon: 'replace', label: t('ui.canvasSketch.keyConvert'), detail: t('ui.canvasSketch.keyConvertDetail') },
                ],
            },
            {
                title: t('ui.canvasSketch.keyMap'),
                rows: [
                    { dot: 'var(--rt-subplot-colors-1)', label: t('ui.canvasSketch.keyEdge'), detail: t('ui.canvasSketch.keyEdgeDetail') },
                    { icon: 'image', label: t('ui.canvasSketch.cardViews'), detail: t('ui.canvasSketch.keyCardViewDetail') },
                    { icon: 'arrow-big-up', label: t('ui.canvasSketch.keyHover'), detail: t('ui.canvasSketch.keyHoverDetail') },
                    ...(this.storyMap ? [
                        { icon: 'zoom-to-selection', label: t('ui.subplotCanvas.navigatorSelection') },
                        { icon: 'maximize', label: t('ui.subplotCanvas.navigatorFit') },
                    ] : []),
                ],
            },
        ];
    }

    private mountKey(root: HTMLElement): void {
        const button = root.createEl('button', {
            cls: 'ert-timeline-legend__trigger ert-story-navigator__key clickable-icon',
            // No aria-label: Obsidian would show it as a second tooltip over the key panel.
            attr: { type: 'button', 'aria-expanded': 'false' },
        });
        setIcon(button, 'asterisk');
        const panel = root.doc.body.createDiv({ cls: 'ert-timeline-legend ert-timeline-legend--compact ert-timetable-key', attr: { role: 'tooltip' } });
        this.events.register(() => panel.remove());
        wireLegendTrigger(this.events, button, panel, () => {
            renderLegendSurface(panel, { title: t('ui.canvasSketch.keyTitle'), badge: t('ui.canvasSketch.badge'), sections: this.keySections() });
            placeKeyPanel(button, panel);
        }, this.plugin.app.workspace);
    }

    refresh(hasBookCards: boolean): void {
        this.hasBookCards = hasBookCards;
        const file = (this.view as unknown as { file?: TFile | null }).file;
        const path = file?.path ?? ''; // SAFE: a canvas view without a file is never a Story Map
        const isStoryMap = isStoryMapPath(path);
        const canvasView = (this.view as unknown as { canvas?: Canvas }).canvas;
        const visibleActNodes = new Set<HTMLElement>();
        for (const node of canvasView?.nodes?.values() ?? []) { // SAFE: Canvas internals are undocumented; no canvas or node map = nothing to mark
            const data = node.getData?.();
            const el = node.nodeEl;
            if (!el) continue;
            const label = isStoryMap && data?.type === 'text' && typeof data.text === 'string' ? storyActHeadingLabel(data.text) : null;
            el.toggleClass('ert-story-act-heading', !!label);
            el.toggleClass('ert-story-act-heading--bold', !!label && typeof data?.text === 'string' && data.text.trimStart().startsWith('**'));
            if (!label) continue;
            visibleActNodes.add(el);
            let overlay = this.actLabels.get(el);
            if (!overlay || !el.contains(overlay)) {
                overlay = el.createDiv({ cls: 'ert-story-act-label', attr: { 'aria-hidden': 'true' } });
                const heading = overlay.createDiv({ cls: 'ert-story-act-label__heading' });
                setIcon(heading.createSpan({ cls: 'ert-story-act-label__icon' }), 'book-open');
                heading.createSpan({ cls: 'ert-story-act-label__text' });
                overlay.createDiv({ cls: 'ert-story-act-label__description' });
                this.actLabels.set(el, overlay);
            }
            const text = overlay.querySelector('.ert-story-act-label__text');
            if (text && text.textContent !== label) text.textContent = label;
            const description = overlay.querySelector('.ert-story-act-label__description');
            const remainder = typeof data?.text === 'string' ? data.text.split('\n').slice(1).join('\n').trim() : '';
            if (description && description.textContent !== remainder) description.textContent = remainder;
        }
        for (const [el, overlay] of this.actLabels) {
            if (visibleActNodes.has(el)) continue;
            overlay.remove(); this.actLabels.delete(el);
        }
        if (path !== this.path) {
            this.events.unload(); this.events = new Component(); this.events.load();
            this.root?.remove(); this.path = path; this.storyMap = isStoryMap;
            const root = this.view.contentEl.createDiv({ cls: 'ert-story-navigator' });
            root.toggleClass('is-story-map', isStoryMap);
            this.root = root;
            if (isStoryMap) this.mountNavigation(root);
            this.mountKey(root);
            this.events.registerInterval(window.setInterval(() => this.updateBar(), 250));
        }
        this.updateBar();
    }

    /** The scene slider and zoom buttons of a generated story map. */
    private mountNavigation(root: HTMLElement): void {
        const label = root.createDiv({ cls: 'ert-story-navigator__label', text: t('ui.subplotCanvas.navigator') });
        const slider = root.createEl('input', { cls: 'ert-story-navigator__slider', attr: { type: 'range', min: '0', max: '0', value: '0' } });
        const selection = root.createEl('button', { cls: 'clickable-icon ert-story-navigator__fit' });
        selection.disabled = true;
        const fit = root.createEl('button', { cls: 'clickable-icon ert-story-navigator__fit' });
        const orientation = root.createEl('button', { cls: 'clickable-icon ert-story-navigator__fit', attr: { type: 'button' } });
        const review = root.createEl('button', { cls: 'clickable-icon ert-story-navigator__fit ert-story-navigator__review', attr: { type: 'button' } });
        setIcon(review, 'clipboard-list');
        const reviewText = review.createSpan({ cls: 'ert-story-navigator__review-text', text: t('ui.storyMapReview.outOfDate') });
        reviewText.hide();
        const reviewStatus = async (): Promise<void> => {
            const path = this.path;
            await hydrateStoryMap(this.plugin, path);
            if (path !== this.path) return;
            const record = this.plugin.settings.storyMapProvenance?.[this.path];
            let stale = false;
            if (isStoryMapProvenance(record) && this.plugin.settings.books.some(book => book.id === record.bookId)) {
                const changes = diffStoryMap(record.scenes, mapScenes(this.plugin, record));
                stale = !!(changes.added.length || changes.removed.length || changes.actChanged.length || changes.subplotsChanged.length || changes.orderChanged);
            }
            const label = t(stale ? 'ui.storyMapReview.outOfDate' : 'ui.storyMapReview.details');
            review.toggleClass('is-out-of-date', stale);
            reviewText.toggle(stale);
            setTooltip(review, label); setAccessibleLabel(review, label);
        };
        this.events.registerDomEvent(review, 'click', () => {
            const file = (this.view as unknown as { file?: TFile | null }).file;
            const view = this.canvas();
            if (file && view) new StoryMapReviewModal(this.plugin.app, this.plugin, file, view).open();
        });
        let statusTimer = 0;
        const scheduleStatus = (): void => {
            window.clearTimeout(statusTimer);
            statusTimer = window.setTimeout(() => { void reviewStatus(); }, 500);
        };
        this.events.register(() => window.clearTimeout(statusTimer));
        this.events.registerEvent(this.plugin.app.metadataCache.on('changed', scheduleStatus));
        this.events.registerEvent(this.plugin.app.vault.on('create', scheduleStatus));
        this.events.registerEvent(this.plugin.app.vault.on('delete', scheduleStatus));
        this.events.registerEvent(this.plugin.app.vault.on('rename', scheduleStatus));
        scheduleStatus();
        setAccessibleLabel(slider, t('ui.subplotCanvas.navigator'));
        setTooltip(selection, t('ui.subplotCanvas.navigatorSelection'));
        setIcon(selection, 'zoom-to-selection');
        setTooltip(fit, t('ui.subplotCanvas.navigatorFit'));
        setIcon(fit, 'maximize');
        const canvas = (): Canvas | undefined => this.canvas();
        const items = (): Array<{ data: NodeData; title: string }> => {
            const unique = new Map<string, NodeData>();
            for (const node of canvas()?.nodes?.values() ?? []) { // SAFE: Canvas internals are undocumented; no canvas or node map = no cards to list
                const data = node.getData?.();
                if (data?.type === 'file' && data.file && !unique.has(data.file)) unique.set(data.file, data);
            }
            return [...unique].flatMap(([path, data]) => {
                const scene = this.plugin.app.vault.getAbstractFileByPath(path);
                if (!(scene instanceof TFile)) return [];
                const row = buildTableRow(path, scene.basename, this.plugin.app.metadataCache.getFileCache(scene)?.frontmatter, this.plugin.settings);
                return row.kind === 'scene' ? [{ row, data, title: scene.basename }] : [];
            }).sort((a, b) => compareManuscriptRows(a.row, b.row));
        };
        let scenes: Array<{ data: NodeData; title: string }> = [];
        let cards: NodeData[] = [];
        let axis: ReturnType<typeof storyAxis> = null;
        let dragViewport: { x: number; y: number; zoom: number } | null = null;
        let lastLabel = '';
        let lastViewportCoordinate: number | null = null;
        const update = (navigate: boolean, rescan = false): void => {
            if (rescan || !scenes.length) {
                scenes = items(); cards = scenes.map(scene => scene.data); axis = storyAxis(cards);
                const vertical = axis?.axis === 'y';
                const orientationLabel = t(vertical ? 'ui.subplotCanvas.flipToHorizontal' : 'ui.subplotCanvas.flipToVertical');
                setIcon(orientation, vertical ? 'rotate-ccw-square' : 'rotate-cw-square');
                setAccessibleLabel(orientation, orientationLabel);
                setTooltip(orientation, orientationLabel);
                lastViewportCoordinate = null;
                slider.max = String(Math.max(0, (scenes.length - 1) * 100));
                slider.disabled = scenes.length === 0;
            }
            const point = storyPosition(cards, Number(slider.value) / 100);
            if (!point) return;
            const index = point.index;
            const scene = scenes[index];
            const nextLabel = `${t('ui.subplotCanvas.navigatorPosition', { current: index + 1, total: scenes.length })} · ${scene.title}`;
            if (nextLabel !== lastLabel) {
                label.setText(nextLabel);
                slider.setAttribute('aria-valuetext', scene.title);
                lastLabel = nextLabel;
            }
            if (!navigate) return;
            const view = canvas();
            if (!axis || !view?.setViewport || !Number.isFinite(view.x) || !Number.isFinite(view.y) || !Number.isFinite(view.zoom)) return;
            const viewport = dragViewport ?? { x: view.x!, y: view.y!, zoom: view.zoom! };
            const coordinate = point[axis.axis];
            view.setViewport(axis.axis === 'x' ? coordinate : viewport.x, axis.axis === 'y' ? coordinate : viewport.y, viewport.zoom);
        };
        const followViewport = (): void => {
            const selected = canvas()?.selection;
            selection.disabled = !(selected instanceof Set && selectedCanvasBounds([...selected].flatMap(node => node.getData?.() ?? []))); // SAFE: a node without the undocumented getData adds no bounds
            if (dragViewport || !axis) return;
            const view = canvas();
            const coordinate = view?.[axis.axis];
            if (typeof coordinate !== 'number' || !Number.isFinite(coordinate) || coordinate === lastViewportCoordinate) return;
            lastViewportCoordinate = coordinate;
            const position = storyProgress(cards, axis.axis, coordinate);
            if (position === null) return;
            const next = String(Math.round(position * 100));
            if (slider.value !== next) { slider.value = next; update(false); }
        };
        this.events.registerDomEvent(slider, 'pointerdown', () => {
            update(false, true);
            const view = canvas();
            dragViewport = view && Number.isFinite(view.x) && Number.isFinite(view.y) && Number.isFinite(view.zoom)
                ? { x: view.x!, y: view.y!, zoom: view.zoom! } : null;
        });
        this.events.registerDomEvent(slider, 'pointerup', () => { if (dragViewport) update(true); dragViewport = null; });
        this.events.registerDomEvent(slider, 'pointercancel', () => { dragViewport = null; });
        this.events.registerDomEvent(slider, 'focus', () => { if (!dragViewport) update(false, true); });
        this.events.registerDomEvent(slider, 'input', () => update(true));
        // After the listeners above: a finger's first touch must find the scene list fresh and the viewport held.
        wireTouchSlider(this.events, slider, () => parseFloat(getComputedStyle(slider).getPropertyValue('--ert-story-tab-width')));
        this.events.registerDomEvent(slider, 'keydown', (event: KeyboardEvent) => {
            const next = storyKeyStep(Number(slider.value), Number(slider.max), event.key);
            if (next === null) return;
            event.preventDefault();
            slider.value = String(next);
            update(true);
        });
        this.events.registerDomEvent(selection, 'click', () => {
            const view = canvas();
            const selected = view?.selection;
            const bounds = selected instanceof Set ? selectedCanvasBounds([...selected].flatMap(node => node.getData?.() ?? [])) : null; // SAFE: a node without the undocumented getData adds no bounds
            if (bounds) view?.zoomToBbox?.(bounds);
        });
        this.events.registerDomEvent(fit, 'click', () => canvas()?.zoomToFit?.());
        this.events.registerDomEvent(orientation, 'click', () => {
            const view = canvas();
            if (!view?.getData || !view.setData || !view.requestSave) { new Notice(t('ui.subplotCanvas.flipUnavailable')); return; }
            const flipped = transposeStoryCanvas(view.getData());
            if (!flipped) { new Notice(t('ui.subplotCanvas.flipUnavailable')); return; }
            const viewport = { x: view.x, y: view.y, zoom: view.zoom };
            view.setData(flipped);
            view.requestSave();
            if (typeof viewport.x === 'number' && typeof viewport.y === 'number' && typeof viewport.zoom === 'number') view.setViewport?.(viewport.y, viewport.x, viewport.zoom);
            window.setTimeout(() => { if (this.root === root) { dragViewport = null; update(false, true); followViewport(); } }, 250);
        });
        this.events.registerInterval(window.setInterval(followViewport, 250));
        // The Canvas can still be loading when its view is first attached.
        window.setTimeout(() => { if (this.root === root) { update(false); followViewport(); } }, 500);
    }
    destroy(): void {
        this.events.unload(); this.root?.remove(); this.root = null;
        for (const [el, overlay] of this.actLabels) {
            overlay.remove(); el.removeClass('ert-story-act-heading', 'ert-story-act-heading--bold');
        }
        this.actLabels.clear();
    }
}
