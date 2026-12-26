import { setAccessibleLabel } from '../utils/domTooltip';
/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Chronologue Placement Modal
 *
 * Dropping a scene on the Chronologue ring asks a question the drop itself
 * cannot answer: WHEN does it now happen? This modal offers validated answers
 * and refuses to enable Place until the selected one, formatted exactly as it
 * will be stored, still sorts strictly between its two neighbours.
 */

import { App, ToggleComponent } from 'obsidian';
import { ErtModal } from '../ui/ErtModal';
import { formatElapsedTime, parseWhenClock, parseWhenField, parseWhenMoment } from '../utils/date';
import { formatSceneWhen } from '../utils/whenFormat';
import { FLOATING_ZONE, momentToWallClock } from '../utils/timeZones';
import { validatePlacement } from '../chronologue/placement/validatePlacement';
import { placementDateFromShown, shownPlacementDate, showsHomeClock, type ZoneReading } from '../utils/sceneClock';
import { worldClockLine } from '../utils/worldClock';
import type { PlanetaryProfile } from '../types';
import { t, tCount } from '../i18n';
import type {
    OverlapWarning,
    PlacementCandidate,
    PlacementInterval,
    SeamChoice
} from '../chronologue/placement/types';

/** One resolved interval the author can place into. */
export interface PlacementOption {
    id: 'default' | SeamChoice;
    label: string;
    interval: PlacementInterval;
    candidates: PlacementCandidate[];
}

export interface PlacementModalContext {
    sceneTitle: string;
    currentWhen: Date | null;
    draggedDurationMs: number | null;
    /** The undated scenes that move with this one (`findUndatedFollowers`). */
    undatedFollowers: UndatedFollowerSummary[];
    accent?: string;
    /** The dropped scene's clock: in a book with no home its times show, and are typed, on it. */
    sceneClock?: ZoneReading;
    /** The worlds in Planetary time: a scene on another world shows that world's clock under each time. */
    worlds?: readonly PlanetaryProfile[];
}

export interface UndatedFollowerSummary {
    title: string;
    /** Has a When Chronologue can't place in time: it moves, and is never pinned. */
    unplaced: boolean;
    /** For an unplaced scene: it still moves once the undated ones are kept where they are. */
    movesWhenKept: boolean;
    /** The When that keeps it where it stands, as stored; null when that cannot be stored exactly. */
    keepWhen: string | null;
}

/** Past this many, the follower warning names the first few and counts the rest. */
const MAX_NAMED_FOLLOWERS = 4;

export interface PlacementResult {
    when: Date;
    storedWhen: string;
    moment?: number;
    /** Date the undated followers where they stand, so only the dragged scene moves. */
    keepFollowers: boolean;
}

const CUSTOM_ROW_ID = '__custom__';

export class ChronologuePlacementModal extends ErtModal {
    private readonly options: PlacementOption[];
    private readonly context: PlacementModalContext;

    private activeOptionId: PlacementOption['id'];
    private selectedCandidateId: string | null = null;
    private customInputValue = '';
    private keepFollowers = false;

    private phase: 'choose' | 'running' | 'done' = 'choose';
    private closed = false;
    private resultResolver: ((value: PlacementResult | null) => void) | null = null;
    private dismissResolver: (() => void) | null = null;

    private bodyEl: HTMLElement | null = null;
    private placeButtonEl: HTMLButtonElement | null = null;
    private cancelButtonEl: HTMLButtonElement | null = null;
    private statusRowEl: HTMLElement | null = null;
    private statusTextEl: HTMLElement | null = null;
    private backdropGuard: ((evt: MouseEvent) => void) | null = null;

    constructor(app: App, options: PlacementOption[], context: PlacementModalContext) {
        super(app);
        this.options = options;
        this.context = context;
        this.activeOptionId = options[0].id;
        this.selectedCandidateId = options[0].candidates[0]?.id ?? null; // SAFE: null means nothing preselected; Place stays disabled until a valid pick
    }

    onOpen(): void {
        const { contentEl } = this;
        this.closed = false;
        contentEl.empty();
        this.applyShell({ width: 'min(660px, 90vw)', containerClasses: ['ert-place-modal'] });

        if (this.context.accent) {
            contentEl.style.setProperty('--ert-confirm-accent', this.context.accent);
        }

        this.scope.register([], 'Escape', () => {
            if (this.phase === 'choose') {
                this.resolveResult(null);
                this.close();
            }
            return false;
        });

        this.backdropGuard = (evt: MouseEvent) => {
            if (this.phase === 'choose') return;
            if (evt.target === this.containerEl) {
                evt.preventDefault();
                evt.stopPropagation();
                evt.stopImmediatePropagation();
            }
        };
        this.containerEl.addEventListener('mousedown', this.backdropGuard, true);
        this.containerEl.addEventListener('click', this.backdropGuard, true);

        this.mountHeader({
            badge: { text: t('timeline.modes.chronologue.name') },
            title: t('ui.chronologuePlacementModal.title'),
            subtitle: this.context.sceneTitle
        });

        this.bodyEl = contentEl.createDiv({ cls: 'ert-place-body' });

        const statusRow = contentEl.createDiv({ cls: 'ert-drag-confirm-row is-status-row is-hidden' });
        this.statusTextEl = statusRow.createDiv({ cls: 'ert-drag-confirm-row-text ert-drag-confirm-status-text' });
        this.statusRowEl = statusRow;

        const actions = this.mountActions();
        this.placeButtonEl = actions.createEl('button', { text: t('ui.chronologuePlacementModal.placeButton'), cls: 'ert-mod-cta' });
        this.cancelButtonEl = actions.createEl('button', { text: t('common.cancel') });

        this.placeButtonEl.addEventListener('click', () => this.onPrimaryClick());
        this.cancelButtonEl.addEventListener('click', () => {
            if (this.phase !== 'choose') return;
            this.resolveResult(null);
            this.close();
        });

        this.renderBody();
    }

    // ── rendering ──────────────────────────────────────────────────────────

    private get activeOption(): PlacementOption {
        const found = this.options.find(option => option.id === this.activeOptionId);
        if (!found) throw new Error('Chronologue placement: active option is not in the option list.');
        return found;
    }

    private renderBody(): void {
        const body = this.bodyEl;
        if (!body) return;
        body.empty();

        this.renderSeamSection(body);
        this.renderContextStrip(body);
        this.renderUndatedFollowers(body);
        this.renderCandidates(body);
        this.renderCustomRow(body);
        this.syncPlaceButton();
    }

    /**
     * The seam is the top of the circle, where the closing scene's trailing edge
     * and the opening scene's leading edge meet. A drop there is ambiguous, so
     * the author picks. When only one reading is possible — dragging the opening
     * scene itself, where "before the opening scene" is where it already sits —
     * the single reading is stated rather than silently applied.
     */
    private renderSeamSection(container: HTMLElement): void {
        const isSeam = this.options.some(option => option.id !== 'default');
        if (!isSeam) return;

        if (this.options.length === 1) {
            container
                .createDiv({ cls: 'ert-place-section' })
                .createDiv({ cls: 'ert-place-seam-note', text: t('ui.chronologuePlacementModal.placingNote', { option: this.options[0].label.toLowerCase() }) });
            return;
        }

        const section = container.createDiv({ cls: 'ert-place-section' });
        section.createDiv({
            cls: 'ert-drag-confirm-section-title',
            text: t('ui.chronologuePlacementModal.seamQuestion')
        });
        const group = section.createDiv({ cls: 'ert-place-seam-group' });
        this.options.forEach(option => {
            const button = group.createEl('button', {
                cls: 'ert-place-seam-button',
                text: option.label
            });
            button.toggleClass('is-active', option.id === this.activeOptionId);
            button.addEventListener('click', () => {
                if (this.activeOptionId === option.id) return;
                this.activeOptionId = option.id;
                this.selectedCandidateId = this.activeOption.candidates[0]?.id ?? null; // SAFE: null leaves Place disabled until the author picks
                this.renderBody();
            });
        });
    }

    private renderContextStrip(container: HTMLElement): void {
        const { interval } = this.activeOption;
        const section = container.createDiv({ cls: 'ert-place-section' });
        const strip = section.createDiv({ cls: 'ert-place-context' });

        strip.createDiv({
            cls: 'ert-place-context-cell',
            text: interval.lowerNeighbor
                ? `${interval.lowerNeighbor.title} · ${formatSceneWhen(interval.lowerNeighbor.shownWall ?? interval.lowerNeighbor.shownWhen ?? interval.lowerNeighbor.when, interval.lowerNeighbor.whenHasClock ?? true)}` // SAFE: a neighbor without the clock flag shows its time rather than hide an authored one; with no shown time of its own it shows `when`
                : t('ui.chronologuePlacementModal.nothingBefore')
        });
        strip.createDiv({ cls: 'ert-place-context-arrow', text: '→' });
        strip.createDiv({
            cls: 'ert-place-context-cell is-subject',
            text: this.context.sceneTitle
        });
        strip.createDiv({ cls: 'ert-place-context-arrow', text: '→' });
        strip.createDiv({
            cls: 'ert-place-context-cell',
            text: interval.upperNeighbor
                ? `${interval.upperNeighbor.title} · ${formatSceneWhen(interval.upperNeighbor.shownWall ?? interval.upperNeighbor.shownWhen ?? interval.upperNeighbor.when, interval.upperNeighbor.whenHasClock ?? true)}` // SAFE: a neighbor without the clock flag shows its time rather than hide an authored one; with no shown time of its own it shows `when`
                : t('ui.chronologuePlacementModal.nothingAfter')
        });

        section.createDiv({
            cls: 'ert-place-room',
            text: t('ui.chronologuePlacementModal.room', { elapsed: formatElapsedTime(interval.upperMs - interval.lowerMs) })
        });
    }

    /**
     * The scenes Chronologue shows beside this one move with it, though only one
     * When is written. Said up front, with the option to date them where they
     * stand so this scene moves alone. That option writes a When to each of
     * them, so the toggle names the value before anything is written.
     */
    private renderUndatedFollowers(container: HTMLElement): void {
        const followers = this.context.undatedFollowers.filter(follower => !follower.unplaced);
        // A scene whose When can't be placed is never said to have no When, and never pinned. Once the
        // undated ones are kept, one shown beside them stays too, so only those that still move are named.
        const unplaced = this.context.undatedFollowers.filter(follower => follower.unplaced
            && (!this.keepFollowers || follower.movesWhenKept));
        if (followers.length === 0 && unplaced.length === 0) return;

        const section = container.createDiv({ cls: 'ert-place-section' });
        if (unplaced.length > 0) {
            section.createDiv({
                cls: 'ert-place-followers',
                text: describeUnplacedFollowers(unplaced.map(follower => follower.title))
            });
        }
        if (followers.length === 0) return;

        const warning = section.createDiv({
            cls: 'ert-place-followers',
            text: describeUndatedFollowers(followers.map(follower => follower.title), this.keepFollowers)
        });
        warning.toggleClass('is-resolved', this.keepFollowers);

        const keepDates = followers
            .map(follower => follower.keepWhen)
            .filter((keepWhen): keepWhen is string => keepWhen !== null);
        if (keepDates.length < followers.length) {
            section.createDiv({
                cls: 'ert-place-followers-note',
                text: followers.length === 1
                    ? t('ui.chronologuePlacementModal.followerNeedsDateOne')
                    : t('ui.chronologuePlacementModal.followerNeedsDateMany')
            });
            return;
        }

        const row = section.createDiv({ cls: 'ert-place-keep' });
        const label = followers.length === 1 ? t('ui.chronologuePlacementModal.keepOne') : t('ui.chronologuePlacementModal.keepMany');
        new ToggleComponent(row)
            .setValue(this.keepFollowers)
            .then(toggle => setAccessibleLabel(toggle.toggleEl, label))
            .onChange(on => {
                this.keepFollowers = on;
                this.renderBody();
            });
        const text = row.createDiv({ cls: 'ert-place-keep-text' });
        text.createDiv({ cls: 'ert-place-row-label', text: label });
        text.createDiv({ cls: 'ert-place-row-elapsed', text: describeKeepWrite(keepDates) });
    }

    private renderCandidates(container: HTMLElement): void {
        const { candidates } = this.activeOption;
        const section = container.createDiv({ cls: 'ert-place-section' });
        section.createDiv({ cls: 'ert-drag-confirm-section-title', text: t('ui.chronologuePlacementModal.whenQuestion') });

        if (candidates.length === 0) {
            section.createDiv({
                cls: 'ert-place-empty',
                text: t('ui.chronologuePlacementModal.noSuggestion')
            });
            return;
        }

        const list = section.createDiv({ cls: 'ert-place-list' });
        candidates.forEach(candidate => this.renderCandidateRow(list, candidate));
    }

    private renderCandidateRow(list: HTMLElement, candidate: PlacementCandidate): void {
        const row = list.createDiv({
            cls: 'ert-place-row',
            attr: { role: 'radio', tabindex: '0', 'aria-checked': String(candidate.id === this.selectedCandidateId) }
        });
        row.toggleClass('is-selected', candidate.id === this.selectedCandidateId);

        const main = row.createDiv({ cls: 'ert-place-row-main' });
        main.createDiv({ cls: 'ert-place-row-label', text: candidate.label });
        const clock = this.context.sceneClock;
        const shownZone = (showsHomeClock(clock) ? clock?.home : clock?.zone) ?? FLOATING_ZONE;
        const shown = candidate.moment === undefined ? shownPlacementDate(candidate.when, clock) : momentToWallClock(candidate.moment, shownZone);
        main.createDiv({ cls: 'ert-place-row-when', text: formatSceneWhen(shown, true) });
        const world = clock?.world ? worldClockLine(candidate.moment ?? candidate.when.getTime(), clock.world, this.context.worlds) : null;
        if (world) main.createDiv({ cls: 'ert-place-row-world', text: world });
        main.createDiv({ cls: 'ert-place-row-elapsed', text: this.describeElapsed(candidate.moment ?? candidate.when.getTime()) });

        if (candidate.overlapWarning) {
            row.createDiv({
                cls: 'ert-place-row-warning',
                text: describeOverlap(candidate.overlapWarning)
            });
        }

        const select = () => {
            this.selectedCandidateId = candidate.id;
            this.renderBody();
        };
        row.addEventListener('click', select);
        row.addEventListener('keydown', (evt: KeyboardEvent) => {
            if (evt.key === 'Enter' || evt.key === ' ') {
                evt.preventDefault();
                select();
            }
        });
    }

    private renderCustomRow(container: HTMLElement): void {
        const section = container.createDiv({ cls: 'ert-place-section' });
        const row = section.createDiv({ cls: 'ert-place-row is-custom' });
        row.toggleClass('is-selected', this.selectedCandidateId === CUSTOM_ROW_ID);

        row.createDiv({ cls: 'ert-place-row-label', text: t('ui.chronologuePlacementModal.customRowLabel') });
        const input = row.createEl('input', {
            cls: 'ert-place-custom-input',
            attr: { type: 'text', placeholder: 'YYYY-MM-DD HH:MM', spellcheck: 'false' }
        });
        input.value = this.customInputValue;

        const feedback = row.createDiv({ cls: 'ert-place-row-elapsed' });

        const refresh = () => {
            this.customInputValue = input.value;
            this.selectedCandidateId = CUSTOM_ROW_ID;
            row.addClass('is-selected');
            // Typing here takes the selection off any candidate row. Done by hand
            // rather than by re-rendering so the caret keeps its position.
            this.bodyEl?.querySelectorAll('.ert-place-row:not(.is-custom)')
                .forEach(other => other.removeClass('is-selected'));

            const verdict = this.evaluateCustom();
            if (verdict === null) {
                feedback.setText('');
                row.removeClass('is-invalid');
            } else if (verdict.kind === 'ok') {
                feedback.setText(
                    verdict.overlapWarning
                        ? `${this.describeElapsed(verdict.moment ?? verdict.when.getTime())} — ${describeOverlap(verdict.overlapWarning)}`
                        : this.describeElapsed(verdict.moment ?? verdict.when.getTime())
                );
                row.removeClass('is-invalid');
            } else {
                feedback.setText(verdict.message);
                row.addClass('is-invalid');
            }
            this.syncPlaceButton();
        };

        input.addEventListener('input', refresh);
        input.addEventListener('focus', () => {
            if (this.selectedCandidateId === CUSTOM_ROW_ID) return;
            this.selectedCandidateId = CUSTOM_ROW_ID;
            this.renderBody();
        });

        if (this.selectedCandidateId === CUSTOM_ROW_ID) {
            refresh();
            window.setTimeout(() => input.focus(), 0);
        }
    }

    // ── selection state ────────────────────────────────────────────────────

    /** Null when the custom field is empty; otherwise the validator's verdict. */
    private evaluateCustom(): ReturnType<typeof validatePlacement> | null {
        const raw = this.customInputValue.trim();
        if (!raw) return null;
        const { interval } = this.activeOption;
        // Typed on the clock the window shows: the scene's own, in a book with no home.
        const clock = this.context.sceneClock;
        if (interval.usesMoments) {
            const shownZone = (showsHomeClock(clock) ? clock?.home : clock?.zone) ?? FLOATING_ZONE;
            return validatePlacement(parseWhenMoment(raw, shownZone), interval, this.context.draggedDurationMs, clock);
        }
        const typed = parseWhenField(raw);
        return validatePlacement(typed ? placementDateFromShown(typed, this.context.sceneClock) : null, interval, this.context.draggedDurationMs);
    }

    private resolveSelection(): PlacementResult | null {
        if (this.selectedCandidateId === CUSTOM_ROW_ID) {
            const verdict = this.evaluateCustom();
            if (verdict?.kind !== 'ok') return null;
            return { when: verdict.when, moment: verdict.moment, storedWhen: verdict.storedWhen, keepFollowers: this.keepFollowers };
        }

        const candidate = this.activeOption.candidates.find(item => item.id === this.selectedCandidateId);
        if (!candidate) return null;
        return { when: candidate.when, moment: candidate.moment, storedWhen: candidate.storedWhen, keepFollowers: this.keepFollowers };
    }

    private syncPlaceButton(): void {
        if (!this.placeButtonEl || this.phase !== 'choose') return;
        this.placeButtonEl.disabled = this.resolveSelection() === null;
    }

    private describeElapsed(moment: number): string {
        const { interval } = this.activeOption;
        const parts: string[] = [];
        if (interval.lowerNeighbor) {
            parts.push(t('ui.chronologuePlacementModal.elapsedAfter', { elapsed: formatElapsedTime(moment - interval.lowerMs), title: interval.lowerNeighbor.title }));
        }
        if (interval.upperNeighbor) {
            parts.push(t('ui.chronologuePlacementModal.elapsedBefore', { elapsed: formatElapsedTime(interval.upperMs - moment), title: interval.upperNeighbor.title }));
        }
        return parts.join(' · ');
    }

    // ── phases ─────────────────────────────────────────────────────────────

    private onPrimaryClick(): void {
        if (this.phase === 'choose') {
            const selection = this.resolveSelection();
            if (!selection) return;
            this.phase = 'running';
            this.bodyEl?.addClass('is-committing');
            this.showStatusRow('is-live');
            this.statusTextEl?.setText(t('ui.chronologuePlacementModal.writingStatus'));
            if (this.placeButtonEl) {
                this.placeButtonEl.disabled = true;
                this.placeButtonEl.textContent = t('ui.chronologuePlacementModal.workingButton');
            }
            this.cancelButtonEl?.classList.add('is-hidden-action');
            this.resolveResult(selection);
            return;
        }

        if (this.phase === 'done') {
            this.resolveDismiss();
            this.close();
        }
    }

    async waitForPlacement(): Promise<PlacementResult | null> {
        return await new Promise<PlacementResult | null>((resolve) => {
            this.resultResolver = resolve;
            this.open();
        });
    }

    updateProgress(message: string): void {
        if (this.closed || this.phase !== 'running') return;
        this.showStatusRow('is-live');
        this.statusTextEl?.setText(message);
    }

    async finishWithDismiss(message: string, isError = false): Promise<void> {
        if (this.closed) return;
        this.phase = 'done';
        this.showStatusRow(isError ? 'is-error' : 'is-complete');
        this.statusTextEl?.setText(message);
        this.cancelButtonEl?.classList.add('is-hidden-action');
        if (this.placeButtonEl) {
            this.placeButtonEl.disabled = false;
            this.placeButtonEl.textContent = t('ui.chronologuePlacementModal.dismissButton');
        }
        await new Promise<void>((resolve) => {
            this.dismissResolver = resolve;
        });
    }

    onClose(): void {
        if (this.backdropGuard) {
            this.containerEl.removeEventListener('mousedown', this.backdropGuard, true);
            this.containerEl.removeEventListener('click', this.backdropGuard, true);
            this.backdropGuard = null;
        }
        this.closed = true;
        this.resolveResult(null);
        this.resolveDismiss();
        this.contentEl.empty();
    }

    private showStatusRow(stateClass: 'is-live' | 'is-complete' | 'is-error'): void {
        if (!this.statusRowEl) return;
        this.statusRowEl.classList.remove('is-hidden', 'is-live', 'is-complete', 'is-error');
        this.statusRowEl.classList.add(stateClass);
    }

    private resolveResult(value: PlacementResult | null): void {
        const resolver = this.resultResolver;
        this.resultResolver = null;
        resolver?.(value);
    }

    private resolveDismiss(): void {
        const resolver = this.dismissResolver;
        this.dismissResolver = null;
        resolver?.();
    }
}

function describeUndatedFollowers(titles: string[], kept: boolean): string {
    if (titles.length === 1) {
        return kept
            ? t('ui.chronologuePlacementModal.followerOneKept', { title: titles[0] })
            : t('ui.chronologuePlacementModal.followerOneMoves', { title: titles[0] });
    }
    const scenes = tCount('scene', titles.length);
    const list = quotedTitleList(titles);
    return kept
        ? t('ui.chronologuePlacementModal.followersManyKept', { scenes, list })
        : t('ui.chronologuePlacementModal.followersManyMove', { scenes, list });
}

function describeUnplacedFollowers(titles: string[]): string {
    if (titles.length === 1) return t('ui.chronologuePlacementModal.unplacedOneMoves', { title: titles[0] });
    return t('ui.chronologuePlacementModal.unplacedManyMove', { scenes: tCount('scene', titles.length), list: quotedTitleList(titles) });
}

/** The first few titles in quotes, then a count of the rest. */
function quotedTitleList(titles: string[]): string {
    const named = titles.slice(0, MAX_NAMED_FOLLOWERS).map(title => t('ui.chronologuePlacementModal.quotedTitle', { title }));
    const unnamed = titles.length - named.length;
    return unnamed > 0
        ? t('ui.chronologuePlacementModal.namesAndMore', { names: named.join(', '), count: unnamed })
        : named.join(', ');
}

function describeKeepWrite(keepDates: string[]): string {
    const distinct = new Set(keepDates);
    if (distinct.size > 1) return t('ui.chronologuePlacementModal.keepWriteEachOwn');
    const [storedWhen] = distinct;
    const date = parseWhenClock(storedWhen);
    const when = date ? formatSceneWhen(date, true) : storedWhen;
    return keepDates.length === 1
        ? t('ui.chronologuePlacementModal.keepWriteOne', { when })
        : t('ui.chronologuePlacementModal.keepWriteMany', { when });
}

function describeOverlap(warning: OverlapWarning): string {
    const span = formatElapsedTime(warning.overlapMs);
    return warning.kind === 'previous_runs_past'
        ? t('ui.chronologuePlacementModal.overlapPreviousRunsPast', { title: warning.neighborTitle, span })
        : t('ui.chronologuePlacementModal.overlapRunsPastNext', { title: warning.neighborTitle, span });
}
