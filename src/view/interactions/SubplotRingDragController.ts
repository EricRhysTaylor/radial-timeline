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
 * Only rings that stand for a subplot take part (see subplotRings). The outer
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

    private membershipOf(ring: number): string | null {
        return membershipOfRing(this.svg, ring, this.options.mode);
    }

    private ringOf(el: Element): number {
        return Number(el.getAttribute('data-ring') ?? -1);
    }

    attach(): void {
        const labelled = Array.from(this.svg.querySelectorAll('.rt-subplot-ring-label-text[data-ring]'))
            .filter(label => this.membershipOf(this.ringOf(label)) !== null);
        // A drop needs somewhere to go: at least two subplot rings.
        if (labelled.length < 2) return;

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
                this.view.renderScope.registerDomEvent(path as unknown as HTMLElement, 'pointerdown', (evt: PointerEvent) => this.startDrag(evt, group));
            }
        }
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
        if (evt.button !== 0 || evt.isPrimary === false || this.confirming || this.sourceGroup) return;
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
        if (evt.key === 'Shift') {
            this.shiftHeld = evt.type === 'keydown';
            if (this.dragging) this.updateFeedback();
        }
    }

    /** Another subplot ring under the pointer: a scene on it or one of its empty cells. */
    private findTarget(evt: PointerEvent): RingTarget | null {
        const el = this.svg.ownerDocument.elementFromPoint(evt.clientX, evt.clientY);
        const hit = el?.closest('.rt-void-cell[data-ring], .rt-scene-group[data-item-type="Scene"]');
        if (!hit) return null;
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
        const change = target ? this.changeFor(target.ring, this.shiftHeld) : null;
        const current = change ? this.readCurrent() : null;
        const after = change && current ? planSubplotMembership(current.before, change) : null;
        const destination = target && after ? target.ring : null;
        this.outline.show(destination, destination === null ? undefined : this.ringColor(destination));
        this.setSourceFill(this.ringColor(destination !== null && change?.kind === 'move' ? destination : this.sourceRing));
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

    private changeFor(ring: number, shift: boolean): MembershipDrop | null {
        const to = this.membershipOf(ring);
        if (!to || !this.sourceSubplot) return null;
        return shift ? { kind: 'add', to } : { kind: 'move', from: this.sourceSubplot, to };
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
        if (this.shiftHeld) return t('ui.subplotRingDragController.detailReleaseToMove', { subplots });
        // Already in the destination: there is nothing to add.
        if (!planSubplotMembership(before, { kind: 'add', to: change.to })) return t('ui.subplotRingDragController.detailSubplots', { subplots });
        return this.byTouch
            ? t('ui.subplotRingDragController.detailLetGo')
            : t('ui.subplotRingDragController.detailHoldToAdd', { subplots });
    }

    private async finishDrop(shift: boolean, actual?: string[]): Promise<void> {
        const target = this.target;
        const asked = target ? this.changeFor(target.ring, shift) : null;
        const current = asked ? this.readCurrent() : null;
        if (!target || !asked || !current || !planSubplotMembership(actual ?? current.before, asked)) {
            // Never turn a stale Add into a Move. Sync may already have done the work.
            if (actual) new Notice(t('ui.subplotRingDragController.changedMeanwhile'));
            this.reset();
            return;
        }
        const { file } = current;
        const before = actual ?? current.before;
        const itemLabel = describeSceneFile(file.basename);
        // The dialog wears the destination's colour: that is where the scene is going.
        const accent = this.ringColor(target.ring);
        this.label.hide();

        // Both things this drop can do. A scene already in the destination can only leave its ring.
        const drops = [this.changeFor(target.ring, false), this.changeFor(target.ring, true)].flatMap(change => {
            const after = change ? planSubplotMembership(before, change) : null;
            return change && after ? [this.describeDrop(file, itemLabel, before, change, after)] : [];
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
        const from = this.sourceSubplot ?? ''; // SAFE: changeFor returned a change, so the grabbed ring has a subplot
        const adds = change.kind === 'add';
        return {
            change,
            emptied,
            title: adds ? t('ui.subplotRingDragController.addChoice') : t('ui.subplotRingDragController.moveChoice'),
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
            this.sourceGroup.classList.remove('rt-drag-source');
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
export function setupSubplotRingDrag(
    view: SubplotRingViewAdapter & {
        currentMode: string;
        refreshTimeline: () => void;
        plugin: { settings: { timelineScope?: string; enableHoverDebugLogging?: boolean } };
    },
    svg: SVGSVGElement
): void {
    if (view.plugin.settings.timelineScope === 'saga') return;
    new SubplotRingDragController(view, svg, {
        mode: view.currentMode,
        onRefresh: () => view.refreshTimeline(),
        enableDebug: view.plugin.settings.enableHoverDebugLogging,
    }).attach();
}
