/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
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

import type { SubplotRingDragController } from './SubplotRingDragController';
import { sleep } from '../../utils/sleep';
import { t } from '../../i18n';
import { Notice, TFile } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import type { TimelineItem } from '../../types';
import { buildChronologueSceneSequence } from '../../utils/sceneHelpers';
import { dateClock, parseDuration, parseWhenClock, toRawWhenValue } from '../../utils/date';
import { FLOATING_ZONE, wallClockToMoment } from '../../utils/timeZones';
import { findWorld, worldProfile, worldWhenTextAt } from '../../utils/worldClock';
import type { WorldTime } from '../../chronologue/placement/generateCandidates';
import { homeDateToSceneWhen, isWorldProblem, TIME_ZONE_KEY, type ZoneProblem, type ZoneReading } from '../../utils/sceneClock';
import { getActiveFrontmatterMappings } from '../../utils/frontmatter';
import { zoneProblemMessage } from '../../utils/sceneClockLabel';
import { openPlanetaryTime, openPlanetaryTimeSettings } from '../../utils/openPlanetaryTime';
import { noticeFragment } from '../../utils/noticeFragment';
import { docsUrl } from '../../utils/docsUrl';
import { openSceneWhen } from '../../sceneTime/SceneWhenModal';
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
    DragLabel,
    DragOverlays,
    RingOutline,
    getOuterRingIndex,
    resolvePublishStageColorFromGroup,
    resolveSubplotColorFromGroup
} from './dragGeometry';
import { listenOnOwnerWindow } from '../../utils/pressListeners';
import { isHoldingStill, keepSwipeOffScene } from './sceneHold';
import { clearHoverForDrag } from './pressHold';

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
    private readonly outline: RingOutline;
    private readonly label: DragLabel;
    private outerRing = 0;

    private dragging = false;
    private sourceGroup: SVGGElement | null = null;
    private sourcePath: string | null = null;
    private sourceStartAngle: number | undefined;
    private accentColor: string | undefined;
    private modalAccent: string | undefined;
    private currentTarget: DropTarget | null = null;
    private holdTimer: number | null = null;
    /** This press tried to drag a scene Chronologue can't place; it never becomes a drag. */
    private refusedPress = false;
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
        this.outline = new RingOutline(svg);
        this.label = new DragLabel(svg);
    }

    private subplots?: SubplotRingDragController;

    attach(subplots?: SubplotRingDragController): void {
        this.outerRing = getOuterRingIndex(this.svg);
        const sources = Array.from(
            this.svg.querySelectorAll<SVGGElement>('.rt-scene-group[data-item-type="Scene"]')
        ).filter(group => this.isOnOuterRing(group));
        if (!sources.length || (sources.length < 2 && !subplots)) return;

        this.subplots = subplots;
        subplots?.connect(sources, (event, all, source) => this.startDrag(event, all, source));

        sources.forEach(group => {
            group.setAttribute('data-draggable', 'true');
            keepSwipeOffScene(group);
        });
        this.overlays.createIndicator();

        // A press's timer and window listeners must not outlive the SVG it was pressed on.
        this.view.renderScope.register(() => {
            if (this.holdTimer !== null) window.clearTimeout(this.holdTimer);
            this.holdTimer = null;
            this.stopPressListeners();
            this.subplots?.clear();
            this.label.hide();
        });

        sources.forEach(group => {
            const scenePath = group.querySelector('.rt-scene-path');
            if (!scenePath) return;
            this.view.renderScope.registerDomEvent(scenePath as unknown as HTMLElement, 'pointerdown', (evt: PointerEvent) => this.startDrag(evt, group));
        });

        // Shift / Alien hide the indicator in CSS (svg[data-shift-mode]),
        // so it vanishes the moment a sub-mode starts and returns when it ends.
        this.view.renderScope.registerDomEvent(this.svg as unknown as HTMLElement, 'pointerover', (evt: PointerEvent) => {
            if (this.dragging || this.refusedPress) return;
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

    private startDrag(evt: PointerEvent, group: SVGGElement, source = group): void {
        if (evt.isPrimary === false || this.endPress) return;
        if (evt.button !== 0 || this.subModeActive() || this.committing) return;

        const encodedPath = group.getAttribute('data-path');
        const path = encodedPath ? decodeURIComponent(encodedPath) : null;
        if (!path) return;

        this.sourceGroup = group;
        this.sourcePath = path;
        this.subplots?.prepare(source, path, evt);
        // A refused press whose release never reached this window must not refuse this one.
        this.refusedPress = false;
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
            pointermove: (e) => { if (e.pointerId === evt.pointerId) this.onPointerMove(e); },
            pointerup: (e) => { if (e.pointerId === evt.pointerId) void this.onPointerUp(e); },
            pointercancel: (e) => { if (e.pointerId === evt.pointerId && !this.committing) this.reset(); },
            keydown: (e) => { if (e.key === 'Escape' && !this.committing) this.reset(); },
        });
    }

    private stopPressListeners(): void {
        this.endPress?.();
        this.endPress = null;
    }

    private beginDrag(): void {
        if (this.dragging || this.refusedPress || !this.sourceGroup) return;
        // Refused as the drag starts, not on release. The press stays followed so its release opens no note.
        // With subplot destinations an unresolved date only blocks a date
        // drop. commitDrop checks it before offering any time change.
        if (!this.subplots && this.sourcePath && this.refuseUnplaced(this.sourcePath)) {
            this.refusedPress = true;
            this.overlays.hideIndicator();
            return;
        }
        this.dragging = true;
        lastInteractionTime = Date.now();
        this.svg.classList.add('rt-dragging-outer');
        clearHoverForDrag(this.svg);
        this.sourceGroup.classList.add('rt-drag-source');
        if (this.accentColor) {
            this.sourceGroup.style.setProperty('--rt-drag-stroke-color', this.accentColor);
        }
        this.overlays.hideIndicator();
    }

    private onPointerMove(evt: PointerEvent): void {
        if (this.committing || this.refusedPress || !this.sourceGroup) return;
        if (this.subModeActive()) { this.reset(); return; }

        if (!this.dragging) {
            const dx = evt.clientX - this.startX;
            const dy = evt.clientY - this.startY;
            if (Math.sqrt(dx * dx + dy * dy) < MOVE_THRESHOLD_PX) return;
            if (this.holdTimer !== null) {
                window.clearTimeout(this.holdTimer);
                this.holdTimer = null;
            }
            this.beginDrag();
            if (!this.dragging) return;
        }

        // A finger that only drifts where it pressed is not over a drop target yet.
        if (isHoldingStill()) return;
        const membership = this.subplots?.preview(evt);
        this.setHighlight(membership ? null : this.findDropTarget(evt));
        if (this.subplots) {
            if (this.currentTarget) this.subplots.showPlacement(evt);
            return;
        }
        this.showWhereToDrop(this.isOverInnerRing(evt) ? { x: evt.clientX, y: evt.clientY } : null);
    }

    private async onPointerUp(evt: PointerEvent): Promise<void> {
        if (this.committing) return;
        if (this.subplots && Math.hypot(evt.clientX - this.startX, evt.clientY - this.startY) < MOVE_THRESHOLD_PX) {
            this.reset();
            return;
        }
        if (this.subplots && !this.dragging) this.beginDrag();


        if (this.holdTimer !== null) {
            window.clearTimeout(this.holdTimer);
            this.holdTimer = null;
        }
        // The press is over: clicks in the placement dialog that may follow are not part of it.
        this.stopPressListeners();

        if (!this.dragging) {
            if (this.refusedPress) {
                // The author meant to drag, so the release opens no note.
                lastInteractionTime = Date.now();
            } else if (this.sourceGroup) {
                const dx = evt.clientX - this.startX;
                const dy = evt.clientY - this.startY;
                // Moved but never armed: swallow the click so no file opens.
                if (Math.sqrt(dx * dx + dy * dy) >= MOVE_THRESHOLD_PX) lastInteractionTime = Date.now();
            }
            this.reset();
            return;
        }

        if (this.subModeActive()) { this.reset(); return; }
        if (this.subplots) {
            if (this.subplots.preview(evt)) {
                this.setHighlight(null);
                try { await this.subplots.drop(evt.shiftKey); }
                finally { this.reset(); }
                return;
            }
            this.setHighlight(this.findDropTarget(evt));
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
        if (!group || !this.svg.contains(group) || !this.isOnOuterRing(group)) return null;

        const encodedPath = group.getAttribute('data-path');
        const path = encodedPath ? decodeURIComponent(encodedPath) : null;
        if (!path || path === this.sourcePath) return null;

        const startAngle = this.groupStartAngle(group);
        if (!Number.isFinite(startAngle)) return null;
        return { group, path, startAngle };
    }

    /** Over a scene or an empty cell of a ring that takes no drop from the outer ring. */
    private isOverInnerRing(evt: PointerEvent): boolean {
        const cell = this.svg.ownerDocument.elementFromPoint(evt.clientX, evt.clientY)?.closest('.rt-scene-group[data-ring], .rt-void-cell[data-ring]');
        return !!cell && this.svg.contains(cell) && Number(cell.getAttribute('data-ring')) !== this.outerRing;
    }

    /**
     * An inner ring takes no drop from this drag. While the pointer is over one,
     * the outer ring is outlined and a label says what each ring is for. The
     * subplot line shows only where scenes can be dragged between subplot rings.
     */
    private showWhereToDrop(pointer: { x: number; y: number } | null): void {
        if (!pointer) {
            this.outline.clear();
            this.label.hide();
            return;
        }
        this.outline.show(this.outerRing, this.accentColor);
        const movesSubplots = this.svg.querySelector('.rt-scene-group[data-subplot-draggable="true"]') !== null;
        this.label.show(
            t('ui.chronologueDragController.dropOnOuterRing'),
            movesSubplots ? t('ui.chronologueDragController.dragFromSubplotRing') : '',
            pointer
        );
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

    /**
     * A scene on Mars, or with a When Chronologue can't read, would get an Earth
     * time over the When its author wrote, or one it still can't be placed by.
     * Says why and returns true when the scene at `path` is one.
     */
    private refuseUnplaced(path: string): boolean {
        // Found the way the ring orders its scenes, so every item that can be dragged is checked.
        const scene = buildChronologueSceneSequence(this.view.sceneData).find(item => item.path === path);
        if (!scene || !isUnplacedScene(scene)) return false;
        const title = describeScene(scene);
        this.showUnplacedNotice(t('ui.chronologueDragController.cannotDragUnplaced', { title }), scene.path, scene.timeZoneProblem);
        return true;
    }

    /** Why a bounding scene stops the drop. False when no scene does. */
    private showBoundNotice(resolution: NeighborResolution): boolean {
        if (resolution.kind === 'undated') {
            new Notice(t('ui.chronologueDragController.undatedNeighborNotice', { title: resolution.sceneTitle }), 6000);
            return true;
        }
        if (resolution.kind !== 'unplaced') return false;
        const title = resolution.sceneTitle;
        this.showUnplacedNotice(t('ui.chronologueDragController.unplacedNeighborNotice', { title }), resolution.scenePath, resolution.problem);
        return true;
    }

    /**
     * A scene Chronologue can't place in time: what happened, why in one short
     * line, and links to fix it and to the docs. A world with no link to Earth
     * is linked in the Planet time window. A world or zone that isn't set up is
     * added in Settings → Planetary time. Anything else in the scene's Scene time.
     */
    private showUnplacedNotice(lead: string, path: string | undefined, problem: ZoneProblem | undefined): void {
        const { plugin } = this.view;
        const otherWorld = isWorldProblem(problem);
        // Only a world that exists but isn't linked can be fixed in the Planet time window.
        const unlinked = problem?.problem === 'unlinked-world' ? findWorld(plugin.settings.planetaryProfiles, problem.world ?? '') : undefined; // SAFE: a world problem always names its world
        const fragment = noticeFragment();
        fragment.createDiv({ cls: 'ert-notice-line', text: lead });
        fragment.createDiv({ cls: 'ert-notice-line', text: unplacedReason(problem) });
        // A world zone typed in the scene's own Time zone may be a typo, so Scene time stays a way to fix it.
        const file = path && (!otherWorld || problem?.source === 'scene') ? plugin.app.vault.getFileByPath(path) : null;
        const links = fragment.createDiv({ cls: 'ert-notice-links' });
        const sceneTime = file ? links.createEl('a', { text: t('ui.chronologueDragController.openSceneTime'), href: '#' }) : null;
        const planetary = otherWorld
            ? links.createEl('a', {
                text: unlinked ? t('ui.chronologueDragController.linkWorld', { world: unlinked.label }) : t('ui.chronologueDragController.openPlanetaryTime'),
                href: '#',
            })
            : null;
        // Other worlds, a Time zone it can't read, or a When it can't read.
        const [docsLabel, docsPage] = otherWorld
            ? [t('ui.chronologueDragController.readOtherWorlds'), 'Chronologue-Mode#scenes-on-other-worlds']
            : problem
                ? [t('ui.chronologueDragController.readSceneTimes'), 'Chronologue-Mode#scenes-in-different-time-zones']
                : [t('ui.chronologueDragController.readWhenDates'), 'Chronologue-Mode#core-workflow'];
        const docs = links.createEl('a', { text: docsLabel, href: docsUrl(docsPage), attr: { target: '_blank', rel: 'noopener' } });
        const notice = new Notice(fragment, 12000);
        docs.onClickEvent(() => notice.hide());
        if (sceneTime && file) sceneTime.onClickEvent(event => {
            event.preventDefault();
            notice.hide();
            openSceneWhen(plugin, file);
        });
        if (planetary) planetary.onClickEvent(event => {
            event.preventDefault();
            notice.hide();
            if (unlinked) openPlanetaryTime(plugin, { profileId: unlinked.id, scenePath: path });
            else openPlanetaryTimeSettings(plugin);
        });
    }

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
        // Timetable and wheel date drops share the same placement safeguards.
        if (this.refuseUnplaced(sourcePath)) {
            this.reset();
            return;
        }
        if (resolution.kind === 'undated' || resolution.kind === 'unplaced') {
            this.showBoundNotice(resolution);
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

        const reviewed = timingAtReview(draggedScene);
        const mappings = getActiveFrontmatterMappings(this.view.plugin.settings);
        const draggedDurationMs = parseDuration(draggedScene.Duration);
        const currentWhen = draggedScene.when instanceof Date ? draggedScene.when : null; // SAFE: an undated scene simply gets no keep-the-time candidate
        const placementOptions = this.buildOptions(resolution, sequence, sourcePath, currentWhen, draggedDurationMs, draggedScene.readsOn, draggedScene.moment, this.worldTimeOf(draggedScene));
        if (placementOptions.length === 0) {
            // A drop on the first scene can fail at either end of the ring: say which scene stopped it.
            const seams = resolution.kind === 'seam' ? resolveSeamIntervals(sequence, sourcePath) : null;
            const named = seams && (this.showBoundNotice(seams.beforeFirst) || this.showBoundNotice(seams.afterLast));
            if (!named) new Notice(t('ui.chronologueDragController.noRoom'), 6000);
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
            worlds: this.view.plugin.settings.planetaryProfiles,
        });

        const placement = await modal.waitForPlacement();
        if (!placement) {
            this.committing = false;
            this.reset();
            return;
        }

        try {
            if (placement.keepFollowers && typeof followerUpdates === 'string') {
                await modal.finishWithDismiss(t('ui.chronologueDragController.notMoved', {
                    error: followerUpdates, title: draggedScene.title || file.basename, // SAFE: filename identity again, same rule as the modal title
                }), true);
                return;
            }
            const pinned = placement.keepFollowers && Array.isArray(followerUpdates) ? followerUpdates : [];
            if (pinned.length) modal.updateProgress(t('ui.chronologueDragController.datingFollowers'));

            const candidate = placement.moment === undefined ? homeDateToSceneWhen(placement.when, draggedScene.readsOn)
                : parseWhenClock(placement.storedWhen);
            if (!candidate) throw new Error(t('ui.validatePlacement.cannotStore'));
            // A When written on its world's calendar is written back the same way, at the new moment.
            const world = draggedScene.clock?.worldWhen ? draggedScene.clock.world : undefined;
            const placedMoment = placement.moment ?? wallClockToMoment(dateClock(placement.when), draggedScene.readsOn?.home ?? FLOATING_ZONE); // SAFE: a scene with no reading is on the floating clock
            const worldWhen = world ? worldWhenTextAt(placedMoment, world, this.view.plugin.settings.planetaryProfiles) : null;
            if (world && !worldWhen) throw new Error(t('ui.validatePlacement.cannotStore'));
            const update: FrontmatterUpdate = { file, when: candidate, whenSource: 'manual', ...(worldWhen ? { whenRaw: worldWhen } : {}), ...reviewed };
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

    /** The world calendar a scene's When is written on, so "Same time" keeps its time of day there. */
    private worldTimeOf(scene: TimelineItem): WorldTime | undefined {
        const world = scene.clock?.worldWhen?.hasTime ? scene.clock.world : undefined;
        const profile = world ? worldProfile(this.view.plugin.settings.planetaryProfiles, world) : undefined;
        return world && profile ? { world, profile } : undefined;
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
        worldTime?: WorldTime,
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
                candidates: generateCandidates(candidate.interval, currentWhen, draggedDurationMs, sceneClock, currentMoment, worldTime)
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
        this.subplots?.clear();
        if (this.dragging) lastInteractionTime = Date.now();
        this.dragging = false;
        this.refusedPress = false;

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
        this.showWhereToDrop(null);
    }
}

/** The author-visible name of a scene: its Title, else its filename. */
function describeScene(scene: TimelineItem): string {
    return scene.title || fileStem(scene.path ?? ''); // SAFE: the filename is the author-visible identity when a note has no Title
}

/** Why a scene can't be placed in time: its Time zone's problem, else a When Chronologue can't read. */
function unplacedReason(problem: ZoneProblem | undefined): string {
    return problem ? zoneProblemMessage(problem) : t('sceneTime.label.invalidWhen');
}



function timingAtReview(scene: TimelineItem): Pick<FrontmatterUpdate, 'expectedWhenRaw' | 'expectedClock'> {
    const fm = scene.rawFrontmatter;
    return {
        expectedWhenRaw: toRawWhenValue(fm?.When),
        expectedClock: structuredClone({ timeZone: fm?.[TIME_ZONE_KEY], place: fm?.Place }),
    };
}
