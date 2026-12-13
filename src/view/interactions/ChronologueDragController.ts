/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 *
 * Chronologue Drag Controller
 *
 * Dragging on the Chronologue ring re-dates a scene. Dropping on scene B means
 * "place immediately before B"; the modal resolves that intent to a timestamp.
 *
 * This never renumbers or renames anything. Manuscript order and chronological
 * order are independent axes — the gap between them is what Chronologue exists
 * to show — so the only thing written is `When`.
 */

import { sleep } from '../../utils/sleep';
import { t } from '../../i18n';
import { Notice, TFile } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import type { TimelineItem } from '../../types';
import { buildChronologueSceneSequence } from '../../utils/sceneHelpers';
import { parseDuration, parseWhenClock, toRawWhenValue } from '../../utils/date';
import { homeDateToSceneWhen, TIME_ZONE_KEY, type ZoneReading } from '../../utils/sceneClock';
import { getActiveFrontmatterMappings } from '../../utils/frontmatter';
import { zoneProblemMessage } from '../../utils/sceneClockLabel';
import { formatUpdateWhen, writeFrontmatterUpdates } from '../../timelineRepair/frontmatterWriter';
import {
    ChronologuePlacementModal,
    type PlacementOption
} from '../../modals/ChronologuePlacementModal';
import { generateCandidates } from '../../chronologue/placement/generateCandidates';
import {
    resolvePlacementNeighbors,
    resolveSeamIntervals,
    type NeighborResolution
} from '../../chronologue/placement/resolveNeighbors';
import { findUndatedFollowers, isUnplacedScene, type UndatedFollower } from '../../chronologue/placement/undatedFollowers';
import type { SeamChoice } from '../../chronologue/placement/types';
import type { FrontmatterUpdate } from '../../timelineRepair/types';
import { fileStem } from '../../utils/paths';
import { ELAPSED_ARC_RADIUS } from '../../renderer/layout/LayoutConstants';
import {
    DragOverlays,
    getOuterRingIndex,
    resolvePublishStageColorFromGroup,
    resolveSubplotColorFromGroup
} from './dragGeometry';
import { listenOnOwnerWindow } from '../../utils/pressListeners';

export interface ChronologueDragViewAdapter {
    chronologueState: { shift: boolean; alien: boolean };
    isCompressedTimeActive?: () => boolean;
    plugin: RadialTimelinePlugin;
    sceneData: TimelineItem[];
    renderScope: {
        register: (cb: () => void) => void;
        registerDomEvent: (el: HTMLElement, event: string, handler: (ev: Event) => void) => void;
    };
}

export interface ChronologueDragOptions {
    onRefresh: () => void;
}

/** Click-vs-drag discrimination, matched to narrative drag so the ring feels the same. */
const CLICK_THRESHOLD_MS = 500;
const MOVE_THRESHOLD_PX = 7;

let lastInteractionTime = 0;

/** Guards the click handler from opening a file at the end of a drag. */
export function wasRecentlyHandledByChronologueDrag(): boolean {
    return Date.now() - lastInteractionTime < 100;
}

interface DropTarget {
    group: SVGGElement;
    path: string;
    startAngle: number;
}

export class ChronologueDragController {
    private readonly overlays: DragOverlays;
    private outerRing = 0;

    private dragging = false;
    private sourceGroup: SVGGElement | null = null;
    private sourcePath: string | null = null;
    private sourceStartAngle: number | undefined;
    private accentColor: string | undefined;
    private modalAccent: string | undefined;
    private currentTarget: DropTarget | null = null;
    private holdTimer: number | null = null;
    private startX = 0;
    private startY = 0;
    private committing = false;
    /** Stops the current press's listeners on its own window (see listenOnOwnerWindow). */
    private endPress: (() => void) | null = null;

    /** Use exactly the wheel's date-placement dialog for a Timetable drop. */
    async placeFromTimetable(source: string, target: string): Promise<boolean> {
        if (this.committing || this.dragging || this.subModeActive() || source === target) return false;
        const paths = new Set(this.view.sceneData.filter(item => item.itemType === 'Scene').map(item => item.path));
        if (!paths.has(source) || !paths.has(target)) return false;
        await this.commitDrop(source, target);
        return true;
    }

    constructor(
        private readonly view: ChronologueDragViewAdapter,
        private readonly svg: SVGSVGElement,
        private readonly options: ChronologueDragOptions
    ) {
        // The Shift elapsed-time lane: clear of the month and date labels.
        this.overlays = new DragOverlays(svg, ELAPSED_ARC_RADIUS);
    }

    attach(): void {
        this.outerRing = getOuterRingIndex(this.svg);
        const sources = Array.from(
            this.svg.querySelectorAll<SVGGElement>('.rt-scene-group[data-item-type="Scene"]')
        ).filter(group => this.isOnOuterRing(group));
        if (sources.length < 2) return;

        sources.forEach(group => group.setAttribute('data-draggable', 'true'));
        this.overlays.createIndicator();

        // A press's timer and window listeners must not outlive the SVG it was pressed on.
        this.view.renderScope.register(() => {
            if (this.holdTimer !== null) window.clearTimeout(this.holdTimer);
            this.holdTimer = null;
            this.stopPressListeners();
        });

        sources.forEach(group => {
            const scenePath = group.querySelector('.rt-scene-path');
            if (!scenePath) return;
            this.view.renderScope.registerDomEvent(scenePath as unknown as HTMLElement, 'pointerdown', (evt: PointerEvent) => this.startDrag(evt, group));
        });

        // Shift / Alien hide the indicator in CSS (svg[data-shift-mode]),
        // so it vanishes the moment a sub-mode starts and returns when it ends.
        this.view.renderScope.registerDomEvent(this.svg as unknown as HTMLElement, 'pointerover', (evt: PointerEvent) => {
            if (this.dragging) return;
            const group = (evt.target as Element).closest<SVGGElement>('.rt-scene-group[data-draggable="true"]');
            if (group) {
                this.overlays.showIndicator(group, resolveSubplotColorFromGroup(group));
            }
        });
        this.view.renderScope.registerDomEvent(this.svg as unknown as HTMLElement, 'pointerout', (evt: PointerEvent) => {
            const toEl = evt.relatedTarget as Element | null;
            const group = (evt.target as Element).closest('.rt-scene-group');
            if (group && toEl && group.contains(toEl)) return;
            this.overlays.hideIndicator();
        });
    }

    /**
     * Shift / Alien own the pointer and rewrite the date labels while
     * active. A drag underneath them would be incoherent, so it is suppressed.
     */
    private subModeActive(): boolean {
        return this.view.chronologueState.shift || this.view.chronologueState.alien;
    }

    // ── gesture ────────────────────────────────────────────────────────────

    private startDrag(evt: PointerEvent, group: SVGGElement): void {
        if (evt.button !== 0 || this.subModeActive() || this.committing) return;

        const encodedPath = group.getAttribute('data-path');
        const path = encodedPath ? decodeURIComponent(encodedPath) : null;
        if (!path) return;

        this.sourceGroup = group;
        this.sourcePath = path;
        this.startX = evt.clientX;
        this.startY = evt.clientY;

        const startAngle = this.groupStartAngle(group);
        this.sourceStartAngle = Number.isFinite(startAngle) ? startAngle : undefined;
        this.accentColor = resolvePublishStageColorFromGroup(this.view.plugin.app, group);
        this.modalAccent = resolveSubplotColorFromGroup(group);

        if (this.holdTimer !== null) window.clearTimeout(this.holdTimer);
        this.holdTimer = window.setTimeout(() => {
            this.holdTimer = null;
            this.beginDrag();
        }, CLICK_THRESHOLD_MS);

        // Follow the press on the timeline's own window, a popout's included.
        this.stopPressListeners();
        this.endPress = listenOnOwnerWindow(group, {
            pointermove: (e) => this.onPointerMove(e),
            pointerup: (e) => { void this.onPointerUp(e); },
            pointercancel: () => { if (!this.committing) this.reset(); },
        });
    }

    private stopPressListeners(): void {
        this.endPress?.();
        this.endPress = null;
    }

    private beginDrag(): void {
        if (this.dragging || !this.sourceGroup) return;
        this.dragging = true;
        lastInteractionTime = Date.now();
        this.svg.classList.add('rt-dragging-outer');
        this.sourceGroup.classList.add('rt-drag-source');
        if (this.accentColor) {
            this.sourceGroup.style.setProperty('--rt-drag-stroke-color', this.accentColor);
        }
        this.overlays.hideIndicator();
    }

    private onPointerMove(evt: PointerEvent): void {
        if (this.committing || !this.sourceGroup) return;

        if (!this.dragging) {
            const dx = evt.clientX - this.startX;
            const dy = evt.clientY - this.startY;
            if (Math.sqrt(dx * dx + dy * dy) < MOVE_THRESHOLD_PX) return;
            if (this.holdTimer !== null) {
                window.clearTimeout(this.holdTimer);
                this.holdTimer = null;
            }
            this.beginDrag();
        }

        this.setHighlight(this.findDropTarget(evt));
    }

    private async onPointerUp(evt: PointerEvent): Promise<void> {
        // A release while the placement dialog is open never opens another for the pending drop.
        if (this.committing) return;

        if (this.holdTimer !== null) {
            window.clearTimeout(this.holdTimer);
            this.holdTimer = null;
        }
        // The press is over: clicks in the placement dialog that may follow are not part of it.
        this.stopPressListeners();

        if (!this.dragging) {
            if (this.sourceGroup) {
                const dx = evt.clientX - this.startX;
                const dy = evt.clientY - this.startY;
                // Moved but never armed: swallow the click so no file opens.
                if (Math.sqrt(dx * dx + dy * dy) >= MOVE_THRESHOLD_PX) lastInteractionTime = Date.now();
            }
            this.reset();
            return;
        }

        const target = this.currentTarget;
        const sourcePath = this.sourcePath;
        if (!target || !sourcePath) {
            this.reset();
            return;
        }

        await this.commitDrop(sourcePath, target.path);
    }

    /**
     * Only the outer ring places. A subplot ring lays its scenes out on its own
     * angles, so a tick and arc drawn from an inner cell would point at a spot
     * the scene does not land on — and subplot rings carry their own drag.
     */
    private isOnOuterRing(group: SVGGElement): boolean {
        return Number(group.getAttribute('data-ring') ?? -1) === this.outerRing; // SAFE: -1 never equals a real ring index, so ringless groups are skipped
    }

    private findDropTarget(evt: PointerEvent): DropTarget | null {
        const fromPoint = this.svg.ownerDocument.elementFromPoint(evt.clientX, evt.clientY);
        const group = fromPoint?.closest<SVGGElement>('.rt-scene-group[data-item-type="Scene"]');
        if (!group || !this.isOnOuterRing(group)) return null;

        const encodedPath = group.getAttribute('data-path');
        const path = encodedPath ? decodeURIComponent(encodedPath) : null;
        if (!path || path === this.sourcePath) return null;

        const startAngle = this.groupStartAngle(group);
        if (!Number.isFinite(startAngle)) return null;
        return { group, path, startAngle };
    }

    private setHighlight(target: DropTarget | null): void {
        if (this.currentTarget?.group === target?.group) return;

        if (this.currentTarget) {
            this.currentTarget.group.classList.remove('rt-drop-target');
            this.currentTarget.group.style.removeProperty('--rt-drag-stroke-color');
        }
        this.currentTarget = target;
        this.overlays.clear();
        if (!target) return;

        target.group.classList.add('rt-drop-target');
        if (this.accentColor) {
            target.group.style.setProperty('--rt-drag-stroke-color', this.accentColor);
        }
        this.overlays.showTick(target.startAngle, this.accentColor);
        if (this.sourceStartAngle !== undefined) {
            this.overlays.showArc(this.sourceStartAngle, target.startAngle, this.accentColor);
        }
    }

    /** A scene's start angle on the wheel: the raw angle when time is compressed, else the drawn one; NaN when it has neither. */
    private groupStartAngle(group: Element): number {
        const raw = group.getAttribute('data-start-angle-raw') ?? group.getAttribute('data-start-angle');
        return raw === null ? NaN : Number(raw);
    }

    // ── commit ─────────────────────────────────────────────────────────────

    private async commitDrop(sourcePath: string, targetPath: string): Promise<void> {
        let sequence = buildChronologueSceneSequence(this.view.sceneData);
        if (this.view.isCompressedTimeActive?.()) {
            const byPath = new Map(sequence.map(scene => [scene.path, scene]));
            const displayed = Array.from(this.svg.querySelectorAll<SVGGElement>('.rt-scene-group[data-item-type="Scene"]'))
                .filter(group => this.isOnOuterRing(group))
                .sort((a, b) => this.groupStartAngle(a) - this.groupStartAngle(b))
                .map(group => {
                    const path = group.getAttribute('data-path');
                    return path === null ? undefined : byPath.get(decodeURIComponent(path));
                })
                .filter((scene): scene is typeof sequence[number] => !!scene);
            if (displayed.length === sequence.length) sequence = displayed;
        }
        const resolution = resolvePlacementNeighbors(sequence, sourcePath, targetPath);

        if (resolution.kind === 'noop' || resolution.kind === 'not_found') {
            this.reset();
            return;
        }
        if (resolution.kind === 'undated') {
            new Notice(t('ui.chronologueDragController.undatedNeighborNotice', { title: resolution.sceneTitle }), 6000);
            this.reset();
            return;
        }

        const draggedScene = sequence.find(scene => scene.path === sourcePath);
        const file = this.view.plugin.app.vault.getAbstractFileByPath(sourcePath);
        if (!draggedScene || !(file instanceof TFile)) {
            new Notice(t('ui.chronologueDragController.sceneNotFound'), 6000);
            this.reset();
            return;
        }

        // A scene on Mars, or with a When Chronologue can't read, would get an Earth time over the When its author wrote.
        if (isUnplacedScene(draggedScene)) {
            new Notice(draggedScene.timeZoneProblem ? zoneProblemMessage(draggedScene.timeZoneProblem)
                : t('ui.chronologueDragController.unplacedScene', { title: draggedScene.title || file.basename }), 6000); // SAFE: the filename is the author-visible identity when a note has no Title
            this.reset();
            return;
        }

        const reviewed = timingAtReview(draggedScene);
        const mappings = getActiveFrontmatterMappings(this.view.plugin.settings);
        const draggedDurationMs = parseDuration(draggedScene.Duration);
        const currentWhen = draggedScene.when instanceof Date ? draggedScene.when : null; // SAFE: an undated scene simply gets no keep-the-time candidate
        const placementOptions = this.buildOptions(resolution, sequence, sourcePath, currentWhen, draggedDurationMs, draggedScene.readsOn, draggedScene.moment);
        if (placementOptions.length === 0) {
            new Notice(t('ui.chronologueDragController.noRoom'), 6000);
            this.reset();
            return;
        }

        const followers = findUndatedFollowers(sequence, sourcePath);
        const followerUpdates = this.prepareFollowerUpdates(followers.filter(follower => !follower.unplaced));

        this.committing = true;
        const modal = new ChronologuePlacementModal(this.view.plugin.app, placementOptions, {
            sceneTitle: draggedScene.title || file.basename, // SAFE: the filename is the author-visible identity when a note has no Title
            currentWhen,
            draggedDurationMs,
            undatedFollowers: followers.map(follower => ({
                title: describeScene(follower.scene),
                unplaced: follower.unplaced,
                movesWhenKept: follower.movesWhenKept,
                // Shown on the follower's own clock in a book with no home (Eric, 2026-12-11: "local only").
                keepWhen: follower.keepWhen?.shownWhen ?? null
            })),
            accent: this.modalAccent ?? this.accentColor, // SAFE: publish-stage colour is the documented accent when a scene has no subplot colour
            sceneClock: draggedScene.readsOn,
        });

        const placement = await modal.waitForPlacement();
        if (!placement) {
            this.committing = false;
            this.reset();
            return;
        }

        try {
            if (placement.keepFollowers && typeof followerUpdates === 'string') {
                await modal.finishWithDismiss(followerUpdates, true);
                return;
            }
            const pinned = placement.keepFollowers && Array.isArray(followerUpdates) ? followerUpdates : [];
            if (pinned.length) modal.updateProgress(t('ui.chronologueDragController.datingFollowers'));

            const candidate = placement.moment === undefined ? homeDateToSceneWhen(placement.when, draggedScene.readsOn)
                : parseWhenClock(placement.storedWhen);
            if (!candidate) throw new Error(t('ui.validatePlacement.cannotStore'));
            const update: FrontmatterUpdate = { file, when: candidate, whenSource: 'manual', ...reviewed };
            const writeResult = await writeFrontmatterUpdates(
                this.view.plugin.app,
                [...pinned, update],
                { logTool: 'chronologue', mappings, preflight: true }
            );
            if (writeResult.success > 0 && writeResult.success < pinned.length + 1) this.options.onRefresh();
            if (writeResult.conflicts.length > 0) {
                await modal.finishWithDismiss(t('ui.chronologueDragController.whenChangedDuringReview', { title: writeResult.conflicts[0].basename }), true);
                return;
            }
            if (writeResult.success !== pinned.length + 1) {
                const detail = writeResult.errors[0]?.error ?? t('ui.chronologueDragController.noteNotUpdatedDetail'); // SAFE: a zero-success write with no recorded error still needs author-facing wording
                console.error('Chronologue placement write failed:', writeResult.errors);
                await modal.finishWithDismiss(t('ui.chronologueDragController.writeWhenFailed', { detail }), true);
                return;
            }
            new Notice(`${draggedScene.title || file.basename} → ${formatUpdateWhen(update)}`, 2000); // SAFE: filename identity again, same rule as the modal title
            modal.updateProgress(t('ui.chronologueDragController.refreshing'));
            // Let Obsidian's metadata cache catch up before the re-render reads it.
            await sleep(100);
            this.options.onRefresh();
            await modal.finishWithDismiss(t('ui.chronologueDragController.placed'));
        } catch (error) {
            console.error('Chronologue placement failed:', error);
            await modal.finishWithDismiss(
                t('ui.chronologueDragController.writeWhenFailed', { detail: error instanceof Error ? error.message : String(error) }),
                true
            );
        } finally {
            this.committing = false;
            this.reset();
        }
    }

    /** Capture each follower's reviewed date and clock before opening the placement dialog. */
    private prepareFollowerUpdates(followers: UndatedFollower[]): FrontmatterUpdate[] | string {
        const updates: FrontmatterUpdate[] = [];
        for (const follower of followers) {
            const file = this.view.plugin.app.vault.getAbstractFileByPath(follower.scene.path ?? '');
            const when = follower.keepWhen ? parseWhenClock(follower.keepWhen.storedWhen) : null;
            if (!(file instanceof TFile) || !when) {
                return t('ui.chronologueDragController.keepFailed', { title: describeScene(follower.scene) });
            }
            updates.push({ file, when, whenSource: 'manual', ...timingAtReview(follower.scene) });
        }
        return updates;
    }

    /**
     * One option normally; two at the circular seam, where "before the opening
     * scene" and "after the closing scene" are the same arc and only the author
     * knows which was meant.
     */
    private buildOptions(
        resolution: Extract<NeighborResolution, { kind: 'ok' } | { kind: 'seam' }>,
        sequence: TimelineItem[],
        sourcePath: string,
        currentWhen: Date | null,
        draggedDurationMs: number | null,
        sceneClock: ZoneReading | undefined,
        currentMoment?: number,
    ): PlacementOption[] {
        const toOption = (
            id: PlacementOption['id'],
            label: string,
            candidate: NeighborResolution
        ): PlacementOption | null => {
            if (candidate.kind !== 'ok') return null;
            return {
                id,
                label,
                interval: candidate.interval,
                candidates: generateCandidates(candidate.interval, currentWhen, draggedDurationMs, sceneClock, currentMoment)
            };
        };

        if (resolution.kind === 'ok') {
            const option = toOption('default', t('ui.chronologueDragController.placementLabel'), resolution);
            return option ? [option] : [];
        }

        const seams = resolveSeamIntervals(sequence, sourcePath);
        const labels: Record<SeamChoice, string> = {
            'before-first': t('ui.chronologueDragController.beforeOpening'),
            'after-last': t('ui.chronologueDragController.afterClosing')
        };
        return [
            toOption('before-first', labels['before-first'], seams.beforeFirst),
            toOption('after-last', labels['after-last'], seams.afterLast)
        ].filter((option): option is PlacementOption => option !== null);
    }

    private reset(): void {
        if (this.dragging) lastInteractionTime = Date.now();
        this.dragging = false;

        if (this.sourceGroup) {
            this.sourceGroup.classList.remove('rt-drag-source');
            this.sourceGroup.style.removeProperty('--rt-drag-stroke-color');
        }
        this.sourceGroup = null;
        this.sourcePath = null;
        this.sourceStartAngle = undefined;

        if (this.currentTarget) {
            this.currentTarget.group.classList.remove('rt-drop-target');
            this.currentTarget.group.style.removeProperty('--rt-drag-stroke-color');
            this.currentTarget = null;
        }

        if (this.holdTimer !== null) {
            window.clearTimeout(this.holdTimer);
            this.holdTimer = null;
        }
        this.stopPressListeners();

        this.svg.classList.remove('rt-dragging-outer');
        this.overlays.clear();
    }
}

/** The author-visible name of a scene: its Title, else its filename. */
function describeScene(scene: TimelineItem): string {
    return scene.title || fileStem(scene.path ?? ''); // SAFE: the filename is the author-visible identity when a note has no Title
}


function timingAtReview(scene: TimelineItem): Pick<FrontmatterUpdate, 'expectedWhenRaw' | 'expectedClock'> {
    const fm = scene.rawFrontmatter;
    return {
        expectedWhenRaw: toRawWhenValue(fm?.When),
        expectedClock: structuredClone({ timeZone: fm?.[TIME_ZONE_KEY], place: fm?.Place }),
    };
}
