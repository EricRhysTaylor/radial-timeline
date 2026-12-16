/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/*
 * The top of the Planet time window (PlanetaryTimeModal): the book's span on Earth's
 * bar and a world's bar, one day at the cursor with a lane for each time zone the
 * book uses, and every clock at the cursor. Dragging the cursor reads any moment.
 * It reads the book's scenes and writes nothing.
 */

import type RadialTimelinePlugin from '../main';
import { Notice } from 'obsidian';
import type { PlanetaryProfile, TimelineItem, WorldLinkSetting } from '../types';
import { t } from '../i18n';
import { getActiveBook } from '../utils/books';
import { setAccessibleLabel, setTooltip } from '../utils/domTooltip';
import { homeZoneOf } from '../utils/sceneClock';
import { FLOATING_ZONE, sameZone, zoneOffsetMs, type StoryZone } from '../utils/timeZones';
import {
    bookSpan, dayAt, dayLengthDifferenceMinutes, earthDateText, earthMarks, laneClock, laneMarks, laneReading, nightSpans, nowOn, spanFraction,
    worldMarks, type Mark, type PlanetLane, type Span,
} from '../utils/planetTime';
import { bookPlaces } from '../sceneTime/SceneWhenModal';
import { planetLookOf, type PlanetLook } from '../utils/planetLook';
import { drawPlanetIcon } from '../ui/planetIcon';
import { linkRelationWord, linkUnitWord, type WorldLinkPreview } from '../settings/sections/WorldLinkEditor';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** The span stage's rows, top to bottom, in pixels: the CSS grid of `.ert-planet-time__stage` uses the same. */
const STAGE = { earthMarks: 18, earthBar: 32, middle: 40, worldBar: 32 } as const;
const EARTH_BAR_MIDDLE = STAGE.earthMarks + STAGE.earthBar / 2;
const WORLD_BAR_MIDDLE = STAGE.earthMarks + STAGE.earthBar + STAGE.middle + STAGE.worldBar / 2;

function worldName(profile: PlanetaryProfile): string {
    return profile.label?.trim() || t('ui.sceneDetails.planet'); // SAFE: a world with no name is called what Scene details calls it
}

/** The book's scenes once each: the reader returns a scene once for each of its subplots. */
function uniqueScenes(items: TimelineItem[]): TimelineItem[] {
    const seen = new Set<string>();
    return items.filter(item => {
        if (item.itemType !== 'Scene') return false;
        if (!item.path) return true;
        if (seen.has(item.path)) return false;
        seen.add(item.path);
        return true;
    });
}

/** The book's scenes that have a moment, once each. */
export function scenesInTime(items: TimelineItem[]): TimelineItem[] {
    return uniqueScenes(items).filter(item => typeof item.moment === 'number');
}

/**
 * The scenes the bars draw while the Link panel proposes a link: each scene on the
 * world with a When on its calendar at its moment under the new link, every other
 * scene where it is. A scene the saved link can't place yet (a world not linked to
 * Earth) is placed by the proposal too.
 */
export function previewScenes(items: TimelineItem[], preview: WorldLinkPreview): TimelineItem[] {
    const moved = new Map(preview.worldScenes.map(scene => [scene.path, scene.moment - preview.epochOffsetDays * DAY_MS]));
    return uniqueScenes(items).flatMap(item => {
        const at = item.path ? moved.get(item.path) : undefined;
        if (at !== undefined) return [{ ...item, moment: at }];
        return typeof item.moment === 'number' ? [item] : [];
    });
}

/** The farthest moment from 1970 a JavaScript date can hold, either way. */
const LATEST_DATE_MS = 8.64e15;

/** A day length difference in words: `40 minutes`, or `6 hours` from two hours on. */
function differenceText(minutes: number): string {
    if (minutes < 120) return minutes === 1 ? t('ui.worldLink.minute') : t('ui.worldLink.minutes', { count: String(minutes) });
    const hours = Math.round(minutes / 6) / 10;
    return t('ui.worldLink.hours', { count: String(hours) });
}

function clamp(value: number, low: number, high: number): number {
    return Math.min(high, Math.max(low, value));
}

/** Where a pointer is across an element, from 0 at its left edge to 1 at its right. */
function pointerFraction(event: PointerEvent, el: HTMLElement): number {
    const box = el.getBoundingClientRect();
    return box.width > 0 ? clamp((event.clientX - box.left) / box.width, 0, 1) : 0;
}

function percent(fraction: number): string {
    return `${(clamp(fraction, 0, 1) * 100).toFixed(3)}%`;
}

/** Put a label at a point across its parent: centred on it, or starting or ending there near an edge, so it stays inside. */
function placeLabel(el: HTMLElement, fraction: number): void {
    el.style.setProperty('left', percent(fraction));
    el.toggleClass('is-start', fraction < 0.12);
    el.toggleClass('is-end', fraction > 0.88);
}

/**
 * Hide each date mark that overlaps the last one shown, a lane's time tag, or
 * its row's edges. A time tag that would run past its lane's right edge sits on
 * the time bar's left side instead.
 */
function hideCrowded(row: HTMLElement): void {
    const edge = row.getBoundingClientRect();
    const tag = row.querySelector<HTMLElement>(':scope > .ert-planet-time__tag');
    let tagBox: DOMRect | null = null;
    if (tag && tag.isShown()) {
        tag.removeClass('is-left');
        if (tag.getBoundingClientRect().right > edge.right) tag.addClass('is-left');
        tagBox = tag.getBoundingClientRect();
    }
    let lastRight = -Infinity;
    row.querySelectorAll<HTMLElement>(':scope > .ert-planet-time__mark').forEach(label => {
        label.removeClass('is-crowded');
        const box = label.getBoundingClientRect();
        const underTag = tagBox !== null && box.right > tagBox.left - 8 && box.left < tagBox.right + 8;
        const crowded = underTag || box.left < lastRight + 6 || box.left < edge.left - 1 || box.right > edge.right + 1;
        label.toggleClass('is-crowded', crowded);
        if (!crowded) lastRight = box.right;
    });
    // A scene's name that would run past the lane's right edge ends at its point instead.
    row.querySelectorAll<HTMLElement>(':scope > .ert-planet-time__scene').forEach(scene => {
        scene.removeClass('is-end');
        scene.toggleClass('is-end', scene.getBoundingClientRect().right > edge.right);
    });
}

/** Fit every row's marks and scene names to the width they have now. */
function fitRows(root: HTMLElement): void {
    root.querySelectorAll<HTMLElement>('.ert-planet-time__marks, .ert-planet-time__lane').forEach(hideCrowded);
}

/** A muted left-right arrow above the time bar: it can be dragged either way. */
function timeBarArrows(cursor: HTMLElement): void {
    const svg = cursor.createSvg('svg', { cls: 'ert-planet-time__cursor-arrows', attr: { viewBox: '0 0 22 10', 'aria-hidden': 'true', focusable: 'false' } });
    svg.createSvg('path', { attr: { d: 'M1 5H21M5 1L1 5L5 9M17 1L21 5L17 9' } });
}

/** Drag on `el` to move the cursor: a press jumps to the pointer, a drag follows it. */
function dragAcross(el: HTMLElement, move: (fraction: number) => void): void {
    el.addEventListener('pointerdown', event => { // SAFE: on an element this window makes and empties on each redraw; the listener goes with it (a modal has no registerDomEvent)
        if (event.button !== 0) return;
        el.setPointerCapture(event.pointerId);
        el.addClass('is-dragging');
        move(pointerFraction(event, el));
        const follow = (next: PointerEvent) => move(pointerFraction(next, el));
        const stop = () => {
            el.removeClass('is-dragging');
            el.removeEventListener('pointermove', follow);
            el.removeEventListener('pointerup', stop);
            el.removeEventListener('pointercancel', stop);
        };
        el.addEventListener('pointermove', follow); // SAFE: removed by stop on pointerup or pointercancel
        el.addEventListener('pointerup', stop); // SAFE: removed by stop itself
        el.addEventListener('pointercancel', stop); // SAFE: removed by stop itself
    });
}

/** The lanes of "One day at the cursor": the book's Earth zones, home first, then this world's zones its scenes use. */
export function planetLanes(scenes: readonly TimelineItem[], home: StoryZone, profile: PlanetaryProfile): PlanetLane[] {
    const earth: PlanetLane[] = bookPlaces(scenes.filter(scene => !scene.clock?.world), home, [])
        .map(place => ({ kind: 'earth', name: place.name, zone: place.zone, home: place.home }));
    if (home.kind === 'floating') earth.unshift({ kind: 'earth', name: t('ui.planetTime.bookClock'), zone: FLOATING_ZONE, home: true });
    const used = new Set(scenes.flatMap(scene => scene.clock?.world?.worldId === profile.id ? [scene.clock.world.zone.toLowerCase()] : []));
    const zones = profile.zones ?? []; // SAFE: a world with no zones reads on its calendar alone
    const lanesZones = zones.filter(zone => used.has(zone.name.trim().toLowerCase()));
    const shown = lanesZones.length ? lanesZones : zones.slice(0, 1);
    const world: PlanetLane[] = shown.length
        ? shown.map(zone => ({ kind: 'world', name: zone.name.trim(), profile, clock: { zone: zone.name.trim(), offsetMinutes: zone.offsetMinutes } }))
        : [{ kind: 'world', name: worldName(profile), profile, clock: { zone: worldName(profile), offsetMinutes: 0 } }];
    return [...earth, ...world];
}

/**
 * A scene's lane in the day, or null when it is in none (a scene on another world, or with no moment).
 * `onWorld`: scenes the Link panel puts on the world that the saved link can't place: on its first lane.
 */
function laneOf(scene: TimelineItem, lanes: readonly PlanetLane[], profile: PlanetaryProfile, onWorld: ReadonlySet<string>): PlanetLane | null {
    const clock = scene.clock;
    if (typeof scene.moment !== 'number') return null;
    if (!clock?.world && scene.path && onWorld.has(scene.path)) return lanes.find(lane => lane.kind === 'world') ?? null; // SAFE: every world has a lane
    if (clock?.world) {
        if (clock.world.worldId !== profile.id) return null;
        const name = clock.world.zone.toLowerCase();
        return lanes.find(lane => lane.kind === 'world' && lane.clock.zone.toLowerCase() === name) ?? null; // SAFE: a scene in a zone not drawn has no lane
    }
    const zone = clock?.zone ?? FLOATING_ZONE; // SAFE: a scene read without zones is on the floating clock, as the timeline reads it
    return lanes.find(lane => lane.kind === 'earth' && sameZone(lane.zone, zone)) ?? null; // SAFE: a scene in a zone not drawn has no lane
}

/**
 * The clocks at the time bar. Each lane's tag gives its time, and its day only
 * when that differs from the date line. The date line gives one full date for
 * Earth and one for the world, read on each one's first lane.
 */
export function timeBarClocks(lanes: readonly PlanetLane[], moment: number): {
    tags: Array<{ time: string; day: string | null } | null>;
    dates: Array<{ look: PlanetLook | null; date: string; world: string }>;
} {
    const clocks = lanes.map(lane => laneClock(lane, moment));
    const shown = new Map<string, string>();
    const dates: Array<{ look: PlanetLook | null; date: string; world: string }> = [];
    lanes.forEach((lane, index) => {
        const clock = clocks[index];
        const key = lane.kind === 'earth' ? 'earth' : `world:${lane.profile.id}`;
        if (!clock || shown.has(key)) return;
        shown.set(key, clock.date);
        dates.push(lane.kind === 'earth'
            ? { look: 'earth-like', date: clock.date, world: t('ui.planetTime.earth') }
            : { look: planetLookOf(lane.profile), date: clock.date, world: worldName(lane.profile) });
    });
    const tags = lanes.map((lane, index) => {
        const clock = clocks[index];
        if (!clock) return null;
        const key = lane.kind === 'earth' ? 'earth' : `world:${lane.profile.id}`;
        return { time: clock.time, day: shown.get(key) === clock.date ? null : clock.day };
    });
    return { tags, dates };
}

export class PlanetTimeView {
    /** Every scene of the book once, placed or not, as read. */
    private items: TimelineItem[] = [];
    /** The scenes the bars draw: placed by the saved link, or by the Link panel's proposal. */
    private scenes: TimelineItem[] = [];
    /** The link the Link panel proposes, drawn until it is saved or cancelled. */
    private preview: WorldLinkPreview | null = null;
    /** The scenes the proposal puts on the world. */
    private previewPaths: ReadonlySet<string> = new Set();
    private loaded = false;
    private home: StoryZone = FLOATING_ZONE;
    private profile: PlanetaryProfile | null = null;
    private lanes: PlanetLane[] = [];
    private span: Span = bookSpan([], Date.now());
    private day: Span = dayAt(Date.now());
    private cursor = Date.now();
    /** A moment the converter showed outside the book's scenes: the span widens to hold it. */
    private held: number | null = null;
    private spanCursorEl: HTMLElement | null = null;
    private dayEl: HTMLElement | null = null;
    private datesEl: HTMLElement | null = null;
    /** The dates the date line shows now: it is redrawn only when they change. */
    private datesShown = '';
    /** Each lane's time tag, in lane order. */
    private tagEls: HTMLElement[] = [];
    private dayCursorEl: HTMLElement | null = null;
    private frame: number | null = null;
    private recenter = false;
    /** The Home time zone as written when it names no zone; null when it is fine. */
    private homeProblem: string | null = null;

    private resize: ResizeObserver;

    constructor(private plugin: RadialTimelinePlugin, private containerEl: HTMLElement) {
        // Marks that would overlap are hidden for the width the window has now.
        this.resize = new ResizeObserver(() => fitRows(containerEl));
        this.resize.observe(containerEl);
    }

    /** Stop following the window's width: the window has closed. */
    destroy(): void {
        this.resize.disconnect();
        // The frame belongs to this window, even after another window took focus.
        if (this.frame !== null) this.containerEl.win.cancelAnimationFrame(this.frame);
        this.frame = null;
    }

    /** Read the active book's scenes once, then draw it for the world picked by then. */
    async load(profile: PlanetaryProfile | null): Promise<void> {
        this.profile = profile;
        const settings = this.plugin.settings;
        const book = getActiveBook(settings);
        const home = homeZoneOf(book?.homeTimeZone, settings.planetaryProfiles);
        // A Home time zone that names no zone places no scene: say so, as the timeline does.
        this.homeProblem = home ? null : book?.homeTimeZone ?? ''; // SAFE: a book with no Home time zone gets the floating clock from homeZoneOf, never null
        this.home = home ?? FLOATING_ZONE; // SAFE: unused while homeProblem is set: show draws the problem alone
        let items: TimelineItem[];
        try {
            items = await this.plugin.getSceneData();
        } catch {
            new Notice(t('ui.planetTime.loadFailed'));
            return;
        }
        this.items = items;
        this.loaded = true;
        // The world picked while the scenes were read, not the one asked for at the start.
        this.show(this.profile, true);
    }

    /** Draw the link the Link panel proposes, or the saved one again for null. Nothing is saved. */
    setPreview(preview: WorldLinkPreview | null): void {
        this.preview = preview;
        if (this.loaded) this.show(this.profile, true);
    }

    /** Draw for another world, keeping the scenes already read. `fromLink` puts the cursor on the world's link scene. */
    show(profile: PlanetaryProfile | null, fromLink = false): void {
        this.profile = profile;
        this.containerEl.empty();
        if (!profile) return;
        if (this.homeProblem !== null) {
            this.containerEl.createDiv({ cls: 'ert-planet-time__note', text: t('ui.sceneClock.unknownHomeZone', { zone: this.homeProblem }) });
            return;
        }
        if (fromLink) this.held = null;
        const preview = this.preview?.worldId === profile.id ? this.preview : null;
        this.scenes = preview ? previewScenes(this.items, preview) : scenesInTime(this.items);
        this.previewPaths = new Set(preview?.worldScenes.map(scene => scene.path));
        const isOnWorld = (scene: TimelineItem) => scene.clock?.world?.worldId === profile.id || (!!scene.path && this.previewPaths.has(scene.path));
        const onWorld = this.scenes.filter(isOnWorld);
        const onEarth = this.scenes.filter(scene => !scene.clock?.world && !isOnWorld(scene));
        const link = preview?.link ?? profile.link;
        this.span = bookSpan([...onEarth, ...onWorld].map(scene => scene.moment as number).concat(this.held ?? []), nowOn(this.home)); // SAFE: no moment held adds none
        this.lanes = planetLanes(this.scenes, this.home, profile);
        if (fromLink) {
            const linked = link ? onWorld.find(scene => scene.path === link.world.path) : undefined;
            const first = [...onEarth, ...onWorld].sort((a, b) => (a.moment as number) - (b.moment as number))[0];
            this.cursor = (linked ?? first)?.moment ?? (this.span.start + this.span.end) / 2; // SAFE: a book with no scene in time puts the cursor mid-span
        }
        this.cursor = clamp(this.cursor, this.span.start, this.span.end);
        this.day = dayAt(this.cursor);
        this.drawSpan(profile, onEarth, onWorld, link, !!preview);
        this.dayEl = this.containerEl.createDiv({ cls: 'ert-planet-time__panel' });
        this.drawDay();
    }

    /** Move the cursor to a moment, as the converter does. The span widens to hold it. */
    showMoment(moment: number): void {
        if (!this.profile || this.homeProblem !== null) return;
        if (!Number.isFinite(moment)) {
            new Notice(t('ui.planetTime.tooFar'));
            return;
        }
        if (moment < this.span.start || moment > this.span.end) {
            // The widened span's edges must stay dates the window can name: about 270,000 years from 1970.
            const profile = this.profile;
            const moments = this.scenes.filter(scene => !scene.clock?.world || scene.clock.world.worldId === profile.id || (!!scene.path && this.previewPaths.has(scene.path))).map(scene => scene.moment as number);
            const wider = bookSpan([...moments, moment], nowOn(this.home));
            if (!(Math.abs(wider.start) <= LATEST_DATE_MS && Math.abs(wider.end) <= LATEST_DATE_MS)) {
                new Notice(t('ui.planetTime.tooFar'));
                return;
            }
            this.cursor = moment;
            this.held = moment;
            this.show(profile);
            return;
        }
        this.moveCursor(moment, true);
    }

    private moveCursor(moment: number, recenter: boolean): void {
        this.cursor = moment;
        // Several moves in one frame draw once; any of them that recenters the day recenters it.
        this.recenter = this.recenter || recenter;
        if (this.frame !== null) return;
        this.frame = this.containerEl.win.requestAnimationFrame(() => {
            this.frame = null;
            const recenterDay = this.recenter;
            this.recenter = false;
            this.spanCursorEl?.style.setProperty('left', percent(spanFraction(this.span, this.cursor)));
            this.setSliderValue();
            if (recenterDay) {
                this.day = dayAt(this.cursor);
                this.drawDay();
            } else {
                this.dayCursorEl?.style.setProperty('left', percent(spanFraction(this.day, this.cursor)));
                this.drawClocks();
            }
        });
    }

    /** The cursor as a slider reads it: how far across the span, and every clock at it. */
    private setSliderValue(): void {
        const el = this.spanCursorEl;
        if (!el) return;
        el.setAttribute('aria-valuenow', String(Math.round(spanFraction(this.span, this.cursor) * 100)));
        el.setAttribute('aria-valuetext', this.readoutText());
    }

    private homeLane(): PlanetLane {
        return this.lanes[0];
    }

    /** `link`: the saved link, or the one the Link panel proposes (`proposed`). */
    private drawSpan(profile: PlanetaryProfile, onEarth: TimelineItem[], onWorld: TimelineItem[], link: WorldLinkSetting | undefined, proposed: boolean): void {
        const panel = this.containerEl.createDiv({ cls: 'ert-planet-time__panel' });
        const head = panel.createDiv({ cls: 'ert-planet-time__head' });
        head.createDiv({ cls: 'ert-planet-time__title', text: t('ui.planetTime.spanTitle') });
        const zone = this.home;
        head.createDiv({
            cls: 'ert-planet-time__aside',
            text: t('ui.planetTime.spanDates', { start: earthDateText(this.span.start, zone), end: earthDateText(this.span.end, zone) }),
        });

        const grid = panel.createDiv({ cls: 'ert-planet-time__span' });
        const labels = grid.createDiv({ cls: 'ert-planet-time__span-labels' });
        const home = this.homeLane();
        this.label(labels, t('ui.planetTime.earth'), home.kind === 'earth' && home.zone.kind !== 'floating' ? t('ui.planetTime.homeIn', { place: home.name }) : t('ui.planetTime.bookClock'), 'is-earth');
        const unlinked = profile.linkedToEarth === false && !proposed;
        this.label(labels, worldName(profile), unlinked ? t('ui.planetTime.notLinked') : '', 'is-world');

        const stage = grid.createDiv({ cls: 'ert-planet-time__stage' });
        const firstWorldZone = this.lanes.find((lane): lane is Extract<PlanetLane, { kind: 'world' }> => lane.kind === 'world');
        this.marks(stage.createDiv({ cls: 'ert-planet-time__marks is-earth' }), earthMarks(this.span, zone), this.span);
        const earthBar = stage.createDiv({ cls: 'ert-planet-time__bar is-earth' });
        const middle = stage.createDiv({ cls: 'ert-planet-time__middle' });
        const worldBar = stage.createDiv({ cls: 'ert-planet-time__bar is-world' });
        if (firstWorldZone) this.marks(stage.createDiv({ cls: 'ert-planet-time__marks is-world' }), worldMarks(this.span, profile, firstWorldZone.clock), this.span);
        const below = stage.createDiv({ cls: 'ert-planet-time__below' });

        const linkEarth = link ? onEarth.find(scene => scene.path === link.other.path) : undefined;
        const linkWorld = link ? onWorld.find(scene => scene.path === link.world.path) : undefined;
        for (const scene of onEarth) this.dot(earthBar, scene, scene === linkEarth);
        for (const scene of onWorld) this.dot(worldBar, scene, scene === linkWorld);
        if (linkEarth) this.dotLabel(middle, linkEarth, 'is-earth');
        if (linkWorld) this.dotLabel(below, linkWorld, 'is-world');
        if (link && linkEarth && linkWorld) {
            const svg = stage.createSvg('svg', { cls: 'ert-planet-time__link', attr: { viewBox: `0 0 100 ${WORLD_BAR_MIDDLE + STAGE.worldBar / 2}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' } });
            const x1 = spanFraction(this.span, linkEarth.moment as number) * 100;
            const x2 = spanFraction(this.span, linkWorld.moment as number) * 100;
            svg.createSvg('line', { attr: { x1, y1: EARTH_BAR_MIDDLE, x2, y2: WORLD_BAR_MIDDLE, 'vector-effect': 'non-scaling-stroke' } });
            const distance = link.relation === 'same'
                ? t('ui.planetTime.linkSame')
                : t('ui.planetTime.linkDistance', { amount: String(link.amount), unit: linkUnitWord(link.unit), relation: linkRelationWord(link.relation) });
            const pill = middle.createDiv({ cls: 'ert-planet-time__pill', text: distance });
            placeLabel(pill, (x1 + x2) / 200);
        }
        if (!onEarth.length && !onWorld.length && this.held === null) {
            panel.createDiv({ cls: 'ert-planet-time__note', text: t('ui.planetTime.noScenes') });
        } else if (unlinked) {
            panel.createDiv({ cls: 'ert-planet-time__note', text: t('ui.planetTime.unlinkedNote', { world: worldName(profile) }) });
        } else if (!onWorld.length) {
            panel.createDiv({ cls: 'ert-planet-time__note', text: t('ui.planetTime.noWorldScenes', { world: worldName(profile) }) });
        }

        const cursor = this.spanCursorEl = stage.createDiv({
            cls: 'ert-planet-time__cursor', attr: { role: 'slider', tabindex: '0', 'aria-valuemin': '0', 'aria-valuemax': '100' },
        });
        setAccessibleLabel(cursor, t('ui.planetTime.cursorLabel'));
        timeBarArrows(cursor);
        cursor.style.setProperty('left', percent(spanFraction(this.span, this.cursor)));
        this.setSliderValue();
        // Standard slider keys on the focused cursor: an hour, or a day with Page Up and Page Down.
        cursor.addEventListener('keydown', event => { // SAFE: on an element this window makes and empties on each redraw; the listener goes with it (a modal has no registerDomEvent)
            const step = event.key === 'ArrowRight' ? HOUR_MS : event.key === 'ArrowLeft' ? -HOUR_MS
                : event.key === 'PageUp' ? 24 * HOUR_MS : event.key === 'PageDown' ? -24 * HOUR_MS : 0;
            if (!step) return;
            event.preventDefault();
            this.moveCursor(clamp(this.cursor + step, this.span.start, this.span.end), true);
        });
        dragAcross(stage, fraction => this.moveCursor(this.span.start + fraction * (this.span.end - this.span.start), true));
        // Under the bars, where the time bar is: what it does.
        const hint = grid.createDiv({ cls: 'ert-planet-time__drag-hint' });
        hint.createSpan({ cls: 'ert-planet-time__cursor-mark', attr: { 'aria-hidden': 'true' } });
        hint.createSpan({ text: t('ui.planetTime.dragHint') });
    }

    private label(parent: HTMLElement, name: string, note: string, cls: string): void {
        const el = parent.createDiv({ cls: `ert-planet-time__label ${cls}` });
        el.createDiv({ cls: 'ert-planet-time__label-name', text: name });
        if (note) el.createDiv({ cls: 'ert-planet-time__label-note', text: note });
    }

    private marks(parent: HTMLElement, marks: Mark[], span: Span): void {
        for (const mark of marks) {
            const el = parent.createDiv({ cls: 'ert-planet-time__mark', text: mark.label });
            el.toggleClass('is-major', !!mark.major);
            placeLabel(el, spanFraction(span, mark.at));
        }
    }

    private dot(bar: HTMLElement, scene: TimelineItem, isLink: boolean): void {
        const dot = bar.createDiv({ cls: 'ert-planet-time__dot' });
        dot.toggleClass('is-link', isLink);
        dot.style.setProperty('left', percent(spanFraction(this.span, scene.moment as number)));
        setTooltip(dot, scene.title ?? ''); // SAFE: a scene with no title has no tooltip text
        dot.addEventListener('pointerdown', event => { // SAFE: on an element this window makes and empties on each redraw; the listener goes with it (a modal has no registerDomEvent)
            event.stopPropagation();
            this.moveCursor(scene.moment as number, true);
        });
    }

    private dotLabel(parent: HTMLElement, scene: TimelineItem, cls: string): void {
        const el = parent.createDiv({ cls: `ert-planet-time__dot-label ${cls}`, text: scene.title ?? '' }); // SAFE: a scene with no title shows an empty label
        placeLabel(el, spanFraction(this.span, scene.moment as number));
    }

    private drawDay(): void {
        const panel = this.dayEl;
        const profile = this.profile;
        if (!panel || !profile) return;
        panel.empty();
        const head = panel.createDiv({ cls: 'ert-planet-time__head' });
        head.createDiv({ cls: 'ert-planet-time__title', text: t('ui.planetTime.dayTitle') });
        head.createDiv({ cls: 'ert-planet-time__aside', text: t('ui.planetTime.dayAside') });

        const grid = panel.createDiv({ cls: 'ert-planet-time__lanes' });
        const labels = grid.createDiv({ cls: 'ert-planet-time__lane-labels' });
        const stage = grid.createDiv({ cls: 'ert-planet-time__lane-stage' });
        const home = this.homeLane();
        this.tagEls = [];
        for (const lane of this.lanes) {
            this.label(labels, lane.name, this.laneNote(lane, home), lane.kind === 'earth' ? 'is-earth' : 'is-world');
            const track = stage.createDiv({ cls: `ert-planet-time__lane ${lane.kind === 'earth' ? 'is-earth' : 'is-world'}` });
            for (const night of nightSpans(lane, this.day)) {
                const el = track.createDiv({ cls: 'ert-planet-time__night' });
                el.style.setProperty('left', percent(spanFraction(this.day, night.start)));
                el.style.setProperty('width', percent(spanFraction(this.day, night.end) - spanFraction(this.day, night.start)));
            }
            this.marks(track, laneMarks(lane, this.day), this.day);
            this.tagEls.push(track.createDiv({ cls: 'ert-planet-time__tag', attr: { 'aria-hidden': 'true' } }));
            for (const scene of this.scenes) {
                const moment = scene.moment as number;
                if (moment < this.day.start || moment >= this.day.end || laneOf(scene, this.lanes, profile, this.previewPaths) !== lane) continue;
                const el = track.createDiv({ cls: 'ert-planet-time__scene', text: scene.title ?? '' }); // SAFE: a scene with no title shows an empty label
                placeLabel(el, spanFraction(this.day, moment));
                el.addEventListener('pointerdown', event => { // SAFE: on an element this window makes and empties on each redraw; the listener goes with it (a modal has no registerDomEvent)
                    event.stopPropagation();
                    this.moveCursor(moment, false);
                });
            }
        }
        const cursor = this.dayCursorEl = stage.createDiv({ cls: 'ert-planet-time__cursor is-day', attr: { 'aria-hidden': 'true' } });
        timeBarArrows(cursor);
        cursor.style.setProperty('left', percent(spanFraction(this.day, this.cursor)));
        dragAcross(stage, fraction => this.moveCursor(this.day.start + fraction * (this.day.end - this.day.start), false));

        // Not a live region: the time bar's slider value reads the same clocks as it moves.
        this.datesEl = panel.createDiv({ cls: 'ert-planet-time__dates', attr: { role: 'group' } });
        this.datesShown = '';
        setAccessibleLabel(this.datesEl, t('ui.planetTime.datesLabel'));
        const difference = dayLengthDifferenceMinutes(profile);
        panel.createDiv({
            cls: 'ert-planet-time__note',
            text: [
                difference === 0 ? '' : t(difference > 0 ? 'ui.planetTime.dayLonger' : 'ui.planetTime.dayShorter', { world: worldName(profile), amount: differenceText(Math.abs(difference)) }),
                t('ui.planetTime.worldNight', { world: worldName(profile) }),
            ].filter(Boolean).join(' '),
        });
        this.drawClocks();
        fitRows(this.containerEl);
    }

    /** The line under a lane's name: home, or how far its clock is from home's at the cursor. */
    private laneNote(lane: PlanetLane, home: PlanetLane): string {
        if (lane.kind === 'world') return worldName(lane.profile);
        if (lane.home) return lane.zone.kind === 'floating' ? t('ui.planetTime.noTimeZone') : t('ui.planetTime.home');
        if (home.kind !== 'earth' || home.zone.kind === 'floating') return '';
        const hours = (zoneOffsetMs(lane.zone, this.cursor) - zoneOffsetMs(home.zone, this.cursor)) / HOUR_MS;
        if (hours === 0) return t('ui.planetTime.sameTime');
        const amount = Number.isInteger(hours) ? String(Math.abs(hours)) : Math.abs(hours).toFixed(1);
        return t(hours > 0 ? 'ui.planetTime.ahead' : 'ui.planetTime.behind', { hours: amount });
    }

    private readoutText(): string {
        return this.lanes.map(lane => `${lane.name} ${laneReading(lane, this.cursor) ?? ''}`).join(' · '); // SAFE: a calendar that can't read the moment gives the place alone
    }

    /** Each lane's time on its tag at the time bar, and the date line under the lanes. */
    private drawClocks(): void {
        const clocks = timeBarClocks(this.lanes, this.cursor);
        const left = percent(spanFraction(this.day, this.cursor));
        this.tagEls.forEach((tag, index) => {
            const reading = clocks.tags[index];
            tag.empty();
            tag.toggle(reading !== null);
            if (reading) {
                tag.style.setProperty('left', left);
                tag.createSpan({ cls: 'ert-planet-time__tag-time', text: reading.time });
                if (reading.day) tag.createSpan({ cls: 'ert-planet-time__tag-day', text: reading.day });
            }
        });
        // Measured after every tag is written, so no lane is measured before the next tag moves.
        for (const tag of this.tagEls) if (tag.parentElement) hideCrowded(tag.parentElement);
        const el = this.datesEl;
        const shown = clocks.dates.map(entry => `${entry.world} ${entry.date}`).join(' | ');
        if (!el || shown === this.datesShown) return;
        this.datesShown = shown;
        el.empty();
        el.createSpan({ cls: 'ert-planet-time__cursor-mark', attr: { 'aria-hidden': 'true' } });
        clocks.dates.forEach((entry, index) => {
            if (index > 0) el.createSpan({ cls: 'ert-planet-time__dates-gap', text: '·', attr: { 'aria-hidden': 'true' } });
            const item = el.createSpan({ cls: 'ert-planet-time__dates-entry' });
            drawPlanetIcon(item, entry.look);
            item.createSpan({ cls: 'ert-planet-time__dates-date', text: entry.date });
            item.createSpan({ cls: 'ert-planet-time__dates-world', text: t('ui.planetTime.onWorld', { world: entry.world }) });
        });
    }

}
