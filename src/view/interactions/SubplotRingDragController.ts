import { Notice, TFile } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import type { TimelineItem } from '../../types';
import { DragConfirmModal, type DragConfirmChoices } from '../../modals/DragConfirmModal';
import {
    applySubplotMembershipChange,
    describeSubplotMembershipChange,
    formatMemberships,
    planSubplotMembership,
    readSubplotMemberships,
    subplotLosingLastScene,
    SubplotsChangedError,
    type SubplotMembershipChange,
} from '../../services/SubplotMembership';
import { getActiveFrontmatterMappings } from '../../utils/frontmatter';
import { sleep } from '../../utils/sleep';
import { DragLabel, RingOutline } from './dragGeometry';
import { membershipOfRing } from './subplotRings';
import { getMainPlotName } from '../../utils/mainPlot';
import { t } from '../../i18n';
import { listenOnOwnerWindow } from '../../utils/pressListeners';
import { isHoldingStill, keepSwipeOffScene } from './sceneHold';
import { clearHoverForDrag } from './pressHold';

/**
 * Drag a scene from one subplot ring to another to change its subplots
 * (docs/engineering/plans/welcome-scrivener-and-subplot-ring-drag-plan.md,
 * Phase 3). The grabbed ring is the source membership: a drag moves it to the
 * destination ring, Shift at the drop adds the destination instead, and the
 * confirmation offers both, so a finger can add too. Only the scene's Subplot
 * field changes — no renames, reorder, Act or When.
 *
 * Only rings that stand for a subplot are destinations here. The outer
 * ring does in Progress mode, where it is Main Plot; in Narrative and
 * Chronologue it lists every scene and keeps its own drag (reorder, re-date).
 */

let subplotDragActive = false;
let lastSubplotDragTime = 0;

/** True while a subplot drag is armed or running; hover effects should wait. */
export function isSubplotDragActive(): boolean {
    return subplotDragActive;
}

/** True just after a subplot drag, so the click that ends it does not open the note. */
export function wasRecentlyHandledBySubplotDrag(): boolean {
    return Date.now() - lastSubplotDragTime < 100;
}

export interface SubplotRingViewAdapter {
    plugin: RadialTimelinePlugin;
    /** The scenes the timeline on screen was drawn from. */
    sceneData: TimelineItem[];
    renderScope: {
        register: (cb: () => void) => void;
        registerDomEvent: (el: HTMLElement, event: string, handler: (ev: Event) => void) => void;
    };
}

export interface SubplotRingDragOptions {
    mode: string;
    onRefresh: () => void;
    enableDebug?: boolean;
}

type RingTarget = { ring: number; element: Element };
type MembershipDrop = Exclude<SubplotMembershipChange, { kind: 'remove' }>;

const HOLD_MS = 500;
const MOVE_THRESHOLD_PX = 7;

/** "14 Scene" → "Scene 14"; "3 The Wreck" → "Scene 3 The Wreck". */
export function describeSceneFile(basename: string): string {
    const match = basename.match(/^\s*(\d+(?:\.\d+)?)\s+(.*)$/);
    if (!match) return basename;
    const label = match[2].trim();
    return label && label !== 'Scene'
        ? t('ui.subplotRingDragController.sceneNumberLabel', { number: match[1], label })
        : t('ui.subplotRingDragController.sceneNumber', { number: match[1] });
}

export class SubplotRingDragController {
    private sourceGroup: SVGGElement | null = null;
    private sourcePath: string | null = null;
    private sourceRing = -1;
    private sourceSubplot: string | null = null;
    private dragging = false;
    private confirming = false;
    private holdTimer: number | null = null;
    private startX = 0;
    private startY = 0;
    private shiftHeld = false;
    /** A finger or Pencil has no Shift key: its label says where the choice is made. */
    private byTouch = false;
    private lastPointer: { x: number; y: number } | null = null;
    private target: RingTarget | null = null;
    private readonly outline: RingOutline;
    private readonly label: DragLabel;
    private ringColors = new Map<number, string | undefined>();
    /** Stops the current press's listeners on its own window (see listenOnOwnerWindow). */
    private endPress: (() => void) | null = null;

    constructor(
        private readonly view: SubplotRingViewAdapter,
        private readonly svg: SVGSVGElement,
        private readonly options: SubplotRingDragOptions
    ) {
        this.outline = new RingOutline(svg);
        this.label = new DragLabel(svg);
    }

    // Ring labels and order are fixed for this render.
    private readonly names = new Map<number, string | null>();
    private membershipOf(ring: number): string | null {
        if (!this.names.has(ring)) this.names.set(ring, membershipOfRing(this.svg, ring, this.options.mode));
        return this.names.get(ring) ?? null;
    }

    private ringOf(el: Element): number {
        return Number(el.getAttribute('data-ring') ?? -1);
    }

    // In Narrative and Chronologue one controller follows the pointer for
    // both gestures. The outer copy supplies order/time, the pressed copy
    // identifies the membership. Progress owns its presses directly.
    hasDestinations(): boolean {
        return Array.from(this.svg.querySelectorAll('.rt-subplot-ring-label-text[data-ring]'))
            .some(label => this.membershipOf(this.ringOf(label)) !== null);
    }

    attach(route?: (event: PointerEvent, group: SVGGElement) => void): void {
        const labelled = Array.from(this.svg.querySelectorAll('.rt-subplot-ring-label-text[data-ring]'))
            .filter(label => this.membershipOf(this.ringOf(label)) !== null);
        if (labelled.length < (route ? 1 : 2)) return;

        const groups = Array.from(this.svg.querySelectorAll<SVGGElement>('.rt-scene-group[data-item-type="Scene"]'))
            .filter(group => this.membershipOf(this.ringOf(group)) !== null);
        if (!groups.length) return;

        this.view.renderScope.register(() => {
            if (this.holdTimer !== null) window.clearTimeout(this.holdTimer);
            this.holdTimer = null;
            this.stopPressListeners();
            this.label.hide();
            subplotDragActive = false;
        });
        for (const group of groups) {
            group.setAttribute('data-subplot-draggable', 'true');
            keepSwipeOffScene(group);
            const path = group.querySelector('.rt-scene-path');
            if (path) {
                this.view.renderScope.registerDomEvent(path as unknown as HTMLElement, 'pointerdown', (evt: PointerEvent) => {
                    if (route) route(evt, group);
                    else this.startDrag(evt, group);
                });
            }
        }
    }

    /** Pair inner copies by vault path, never by title, scene number or angle. */
    connect(outer: SVGGElement[], start: (event: PointerEvent, all: SVGGElement, source: SVGGElement) => void): void {
        const copies = new Map(outer.filter(g => g.getAttribute('data-item-type') === 'Scene')
            .map(g => [g.getAttribute('data-path'), g]));
        this.attach((event, source) => {
            const all = copies.get(source.getAttribute('data-path'));
            if (all) start(event, all, source);
        });
    }

    prepare(source: SVGGElement, path: string, evt: PointerEvent): void {
        this.sourceGroup = source;
        this.sourcePath = path;
        this.sourceRing = this.ringOf(source);
        this.sourceSubplot = this.membershipOf(this.sourceRing);
        this.byTouch = evt.pointerType === 'touch' || evt.pointerType === 'pen';
        subplotDragActive = true;
    }

    preview(evt: PointerEvent): boolean {
        if (!this.sourceGroup) return false;
        this.lastPointer = { x: evt.clientX, y: evt.clientY };
        this.shiftHeld = this.options.mode !== 'chronologue' && evt.shiftKey;
        this.target = this.findTarget(evt);
        this.svg.classList.toggle('rt-dragging-subplot', !!this.target);
        this.sourceGroup.classList.toggle('ert-subplot-source', !!this.target);
        this.updateFeedback();
        return !!this.target;
    }

    showPlacement(event: PointerEvent): void {
        if (!this.sourceGroup) return;
        const date = this.options.mode === 'chronologue';
        this.label.show(t(date ? 'ui.quickTour.dateDrop' : 'ui.quickTour.orderDrop'), '',
            { x: event.clientX, y: event.clientY });
    }

    drop(shift: boolean): Promise<void> {
        lastSubplotDragTime = Date.now();
        return this.finishDrop(this.options.mode !== 'chronologue' && shift);
    }

    clear(): void {
        if (this.sourceGroup && !this.confirming) this.reset();
    }

    private stopPressListeners(): void {
        this.endPress?.();
        this.endPress = null;
    }

    private log(msg: string, data?: Record<string, unknown>): void {
        if (!this.options.enableDebug) return;
        const pluginAny = this.view.plugin as { log?: (message: string, meta?: Record<string, unknown>) => void };
        pluginAny.log?.(`Subplot ring drag · ${msg}`, data);
    }

    private startDrag(evt: PointerEvent, group: SVGGElement): void {
        if (evt.button !== 0 || evt.isPrimary === false || this.confirming) return;
        if (this.endPress) this.reset();
        const encodedPath = group.getAttribute('data-path');
        const ring = this.ringOf(group);
        const subplot = this.membershipOf(ring);
        if (!encodedPath || !subplot) return;

        // No preventDefault: a quick click still opens the scene.
        this.sourceGroup = group;
        this.sourcePath = decodeURIComponent(encodedPath);
        this.sourceRing = ring;
        this.sourceSubplot = subplot;
        this.startX = evt.clientX;
        this.startY = evt.clientY;
        this.byTouch = evt.pointerType === 'touch' || evt.pointerType === 'pen';
        subplotDragActive = true;
        if (this.holdTimer !== null) window.clearTimeout(this.holdTimer);
        this.holdTimer = window.setTimeout(() => {
            this.holdTimer = null;
            this.beginDrag();
        }, HOLD_MS);

        // Follow the press on the timeline's own window, a popout's included.
        this.stopPressListeners();
        this.endPress = listenOnOwnerWindow(group, {
            pointermove: (e) => { if (e.pointerId === evt.pointerId) this.onPointerMove(e); },
            pointerup: (e) => { if (e.pointerId === evt.pointerId) void this.onPointerUp(e); },
            pointercancel: (e) => { if (e.pointerId === evt.pointerId && !this.confirming) this.reset(); },
            blur: () => this.clear(),
            keydown: (e) => this.onKey(e),
            keyup: (e) => this.onKey(e),
        });
    }

    private beginDrag(): void {
        if (this.dragging || !this.sourceGroup) return;
        this.dragging = true;
        lastSubplotDragTime = Date.now();
        this.svg.classList.add('rt-dragging-subplot');
        clearHoverForDrag(this.svg);
        this.sourceGroup.classList.add('rt-drag-source');
        this.setSourceFill(this.ringColor(this.sourceRing));
        this.log('begin', { path: this.sourcePath, subplot: this.sourceSubplot });
    }

    private onPointerMove(evt: PointerEvent): void {
        if (this.confirming || !this.sourceGroup) return;
        this.lastPointer = { x: evt.clientX, y: evt.clientY };
        this.shiftHeld = evt.shiftKey;
        if (!this.dragging && Math.hypot(evt.clientX - this.startX, evt.clientY - this.startY) >= MOVE_THRESHOLD_PX) {
            if (this.holdTimer !== null) window.clearTimeout(this.holdTimer);
            this.holdTimer = null;
            this.beginDrag();
        }
        // A finger that only drifts where it pressed is not over a drop target yet.
        if (!this.dragging || isHoldingStill()) return;
        this.target = this.findTarget(evt);
        this.updateFeedback();
    }

    private async onPointerUp(evt: PointerEvent): Promise<void> {
        if (this.confirming || !this.sourceGroup) return;
        if (this.holdTimer !== null) window.clearTimeout(this.holdTimer);
        this.holdTimer = null;
        // The press is over: a release on the confirmation that may follow is not part of it.
        this.stopPressListeners();
        // A finger can cross the ring boundary between the last move and
        // lift. Resolve the actual drop, including lifting off the timeline.
        if (this.byTouch) {
            const moved = Math.hypot(evt.clientX - this.startX, evt.clientY - this.startY) >= MOVE_THRESHOLD_PX;
            if (moved && !this.dragging) this.beginDrag();
            this.target = moved ? this.findTarget(evt) : null;
        }
        if (this.dragging) {
            lastSubplotDragTime = Date.now();
            // Shift is read at the drop: releasing it first makes the drop a move.
            await this.finishDrop(evt.shiftKey);
            return;
        }
        if (Math.hypot(evt.clientX - this.startX, evt.clientY - this.startY) >= MOVE_THRESHOLD_PX) {
            lastSubplotDragTime = Date.now();
        }
        this.reset();
    }

    private onKey(evt: KeyboardEvent): void {
        if (!this.sourceGroup || this.confirming) return;
        if (evt.key === 'Escape' && evt.type === 'keydown') {
            if (this.dragging) lastSubplotDragTime = Date.now();
            this.reset();
            return;
        }
        if (evt.key === 'Shift') this.updateShift(evt.type === 'keydown');
    }

    /** A stationary pointer won't produce a move when the modifier changes. */
    updateShift(held: boolean): void {
        if (this.confirming || !this.sourceGroup || !this.target || this.shiftHeld === held) return;
        this.shiftHeld = held;
        this.updateFeedback();
    }

    /** Another subplot ring under the pointer: a scene on it or one of its empty cells. */
    private findTarget(evt: PointerEvent): RingTarget | null {
        const el = this.svg.ownerDocument.elementFromPoint(evt.clientX, evt.clientY);
        const hit = el?.closest('.rt-void-cell[data-ring], .rt-scene-group[data-item-type="Scene"]');
        if (!hit || !this.svg.contains(hit)) return null;
        const ring = this.ringOf(hit);
        if (ring === this.sourceRing || this.membershipOf(ring) === null) return null;
        return { ring, element: hit };
    }

    // ── Feedback. The destination ring is outlined in its own colour. On a
    // move the grabbed scene takes that colour too, since it is leaving its
    // ring for that one; on an add (Shift) it keeps its own, since it stays.
    // A drop that would change nothing outlines nothing. A label by the
    // pointer says what the drop will do ("Move A → D", "Add D").

    private updateFeedback(): void {
        const target = this.target;
        const current = target ? this.readCurrent() : null;
        const change = target && current ? this.changeFor(target.ring, this.shiftHeld, current.before) : null;
        const after = change && current ? planSubplotMembership(current.before, change) : null;
        const destination = target && after ? target.ring : null;
        this.outline.show(destination, destination === null ? undefined : this.ringColor(destination));
        this.setSourceFill(destination !== null && change?.kind === 'move' ? this.ringColor(destination) : this.sourceSubplot ? this.ringColor(this.sourceRing) : undefined);
        // No preview when the scene's note cannot be read.
        this.updatePreview(current ? change : null, after, current?.before ?? []);
    }

    /** The colour a subplot ring is painted in, as its label carries it. */
    private ringColor(ring: number): string | undefined {
        if (!this.ringColors.has(ring)) {
            const color = this.svg.querySelector(`.rt-subplot-ring-label-text[data-ring="${ring}"]`)?.getAttribute('data-subplot-color');
            this.ringColors.set(ring, color ?? undefined);
        }
        return this.ringColors.get(ring);
    }

    private setSourceFill(color: string | undefined): void {
        if (!this.sourceGroup) return;
        if (color) this.sourceGroup.style.setProperty('--rt-membership-color', color);
        else this.sourceGroup.style.removeProperty('--rt-membership-color');
    }

    private changeFor(ring: number, shift: boolean, before: string[]): MembershipDrop | null {
        const to = this.membershipOf(ring);
        if (!to) return null;
        // All Scenes never identifies a membership to discard. With multiple
        // memberships, or an existing destination, prefer a non-destructive add.
        if (shift || (!this.sourceSubplot && (before.length > 1 || before.includes(to)))) return { kind: 'add', to };
        return { kind: 'move', from: this.sourceSubplot ?? before[0] ?? getMainPlotName(), to };
    }

    private readCurrent(): { file: TFile; before: string[] } | null {
        const file = this.sourcePath ? this.view.plugin.app.vault.getAbstractFileByPath(this.sourcePath) : null;
        if (!(file instanceof TFile)) return null;
        return { file, before: readSubplotMemberships(this.view.plugin.app, file, getActiveFrontmatterMappings(this.view.plugin.settings)) };
    }

    private updatePreview(change: MembershipDrop | null, after: string[] | null, before: string[]): void {
        if (!change) {
            this.label.hide();
            return;
        }
        const action = after ? describeSubplotMembershipChange(change) : t('ui.subplotRingDragController.alreadyIn', { subplot: change.to });
        const detail = after ? this.previewDetail(change, after, before) : t('ui.subplotRingDragController.noChange');
        this.label.show(action, detail, this.lastPointer);
    }

    private previewDetail(change: MembershipDrop, after: string[], before: string[]): string {
        const subplots = formatMemberships(after);
        if (change.kind === 'add' && !this.sourceSubplot && before.length > 1) return t('ui.subplotRingDragController.chooseReplacement');
        if (this.shiftHeld) return t('ui.subplotRingDragController.detailReleaseToMove', { subplots });
        // Already in the destination: there is nothing to add.
        if (!planSubplotMembership(before, { kind: 'add', to: change.to })) return t('ui.subplotRingDragController.detailSubplots', { subplots });
        return this.byTouch || this.options.mode === 'chronologue'
            ? t('ui.subplotRingDragController.detailLetGo')
            : t('ui.subplotRingDragController.detailHoldToAdd', { subplots });
    }

    private async finishDrop(shift: boolean, actual?: string[]): Promise<void> {
        const target = this.target;
        const current = target ? this.readCurrent() : null;
        const before = actual ?? current?.before ?? [];
        const asked = target ? this.changeFor(target.ring, shift, before) : null;
        if (!target || !asked || !current || !planSubplotMembership(before, asked)) {
            if (actual) new Notice(t('ui.subplotRingDragController.changedMeanwhile'));
            this.reset();
            return;
        }
        const { file } = current;
        const itemLabel = describeSceneFile(file.basename);
        const accent = this.ringColor(target.ring);
        this.label.hide();

        const fromNames = this.sourceSubplot ? [this.sourceSubplot] : before.length ? before : [getMainPlotName()];
        const moves = fromNames.map((from): MembershipDrop => ({ kind: 'move', from, to: asked.to }));
        const add: MembershipDrop = { kind: 'add', to: asked.to };
        const options = fromNames.length > 1 ? [add, ...moves] : [...moves, add];
        const drops = options.flatMap(change => {
            const after = planSubplotMembership(before, change);
            return after ? [this.describeDrop(file, itemLabel, before, change, after)] : [];
        });
        let picked = Math.max(0, drops.findIndex(drop => drop.change.kind === asked.kind));
        const choices: DragConfirmChoices | undefined = drops.length > 1
            ? { label: t('ui.subplotRingDragController.confirmTitle'), options: drops, chosen: picked, onChoose: index => { picked = index; } }
            : undefined;
        this.confirming = true;
        let askAgain: string[] | undefined;
        const modal = new DragConfirmModal(this.view.plugin.app, drops[picked].move, [], undefined, accent, 'scene', choices);
        try {
            if (!(await modal.waitForBegin())) return;
            const { change, emptied } = drops[picked];
            this.log('apply', { path: file.path, change });
            await applySubplotMembershipChange(this.view.plugin.app, file, change, {
                mappings: getActiveFrontmatterMappings(this.view.plugin.settings),
                itemLabel,
                expected: before,
                note: emptied ? t('ui.subplotMembership.lastSceneNote', { subplot: emptied }) : undefined,
                onChanged: () => {
                    // Let the metadata cache catch up before the timeline redraws.
                    void sleep(100).then(() => this.options.onRefresh());
                },
            });
            // The Undo notice carries the result; no Dismiss step for a subplot change.
            modal.close();
        } catch (error) {
            if (error instanceof SubplotsChangedError) {
                modal.close();
                // Use the live values read inside processFrontMatter. Sync may
                // be ahead of the metadata cache for an arbitrary length of time.
                askAgain = error.actual;
            } else {
                console.error('Subplot membership change failed:', error);
                await modal.finishWithDismiss(t('ui.subplotRingDragController.changeFailed'), true);
            }
        } finally {
            this.confirming = false;
            if (!askAgain) this.reset();
        }
        // The same drop, worked out from the subplots the scene has now.
        if (askAgain) await this.finishDrop(drops[picked].change.kind === 'add', askAgain);
    }

    /** One thing a drop can do: its card and the summary the confirmation shows for it. */
    private describeDrop(file: TFile, itemLabel: string, before: string[], change: MembershipDrop, after: string[]) {
        // A subplot is its scenes: moving the last one out ends the subplot and
        // its ring, so the confirmation says so before Begin. Read from the
        // scenes these rings were drawn from.
        const emptied = subplotLosingLastScene(this.view.sceneData, file.path, before, change);
        const from = change.kind === 'move' ? change.from : formatMemberships(before);
        const adds = change.kind === 'add';
        return {
            change,
            emptied,
            title: adds ? t('ui.subplotRingDragController.addChoice')
                : !this.sourceSubplot && before.length > 1 ? t('ui.subplotRingDragController.replaceChoice', { from })
                    : t('ui.subplotRingDragController.moveChoice'),
            detail: adds
                ? t('ui.subplotRingDragController.addChoiceDetail', { from, to: change.to })
                : t('ui.subplotRingDragController.moveChoiceDetail', { from, to: change.to }),
            move: {
                actionSummary: `${itemLabel}: ${describeSubplotMembershipChange(change)}`,
                renameCount: 0,
                showRenameImpact: false,
                contextLabel: t('ui.subplotRingDragController.contextLabel'),
                contextChange: `${formatMemberships(before)} → ${formatMemberships(after)}`,
                badge: adds ? t('ui.subplotRingDragController.badgeAdd') : t('ui.subplotRingDragController.badgeMove'),
                title: t('ui.subplotRingDragController.confirmTitle'),
                warning: emptied ? t('ui.subplotMembership.lastSceneWarning', { subplot: emptied }) : undefined,
            },
        };
    }

    private reset(): void {
        if (this.holdTimer !== null) window.clearTimeout(this.holdTimer);
        this.holdTimer = null;
        this.stopPressListeners();
        this.label.hide();
        this.outline.clear();
        this.svg.classList.remove('rt-dragging-subplot');
        if (this.sourceGroup) {
            this.sourceGroup.classList.remove('rt-drag-source', 'ert-subplot-source');
            this.sourceGroup.style.removeProperty('--rt-membership-color');
        }
        this.sourceGroup = null;
        this.sourcePath = null;
        this.sourceRing = -1;
        this.sourceSubplot = null;
        this.target = null;
        this.ringColors.clear();
        this.dragging = false;
        this.shiftHeld = false;
        this.byTouch = false;
        this.lastPointer = null;
        subplotDragActive = false;
    }
}

/**
 * Subplot drag for the modes that show subplot rings: Narrative, Chronologue
 * and Progress. Saga scope spans books and is left out, as for the other drags.
 */
export function createSubplotRingDrag(
    view: SubplotRingViewAdapter & {
        currentMode: string;
        refreshTimeline: () => void;
        plugin: { settings: { timelineScope?: string; enableHoverDebugLogging?: boolean } };
    },
    svg: SVGSVGElement
): SubplotRingDragController | undefined {
    if (view.plugin.settings.timelineScope === 'saga') return;
    return new SubplotRingDragController(view, svg, {
        mode: view.currentMode,
        onRefresh: () => view.refreshTimeline(),
        enableDebug: view.plugin.settings.enableHoverDebugLogging,
    });
}
