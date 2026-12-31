/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/*
 * The Scene time popover (time zones, phase 1, mockup 1): a scene's date, time
 * and where it happens, the same moment around the book on a world map, and
 * Save, which writes When and Time zone into the scene's properties (a write
 * Eric approved on 2026-12-11). A scene on another world shows that world's clock
 * too, and an Earth / world switch puts Date and Time on either calendar; Save
 * writes the When in the form the switch shows.
 *
 * Design: Command Center/Agent Runs/2026-12-11 Time zones and worlds - design.md.
 */

import { AbstractInputSuggest, ButtonComponent, MarkdownView, Modal, Notice, Scope, TFile, type App } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import type { PlanetaryProfile, TimelineItem } from '../types';
import { getFormattingLocale, t } from '../i18n';
import { getBookIdForPath } from '../utils/books';
import { clockDate, formatStoryDate, formatWhenClock, parseWhenClock, toRawWhenValue } from '../utils/date';
import { whenTextHasClock, whenTextNamesDay } from '../utils/whenFormat';
import {
    chooseSceneZone, homeZoneOf, isWorldProblem, isZoneProblem, placeLinkTargets, TIME_ZONE_KEY,
    type PlaceZoneNote, type ZoneProblem, type ZoneSource,
} from '../utils/sceneClock';
import { zoneCity, zoneProblemMessage } from '../utils/sceneClockLabel';
import {
    FLOATING_ZONE, momentToWallClock, parseTimeZoneName, parseWorldZoneName, sameZone, wallClockAsUtc, wallClockToMoment, zoneName,
    type StoryZone, type WallClock,
} from '../utils/timeZones';
import {
    findWorld, formatWorldWhen, parseWorldWhen, resolveWorldZone, worldClockLine, worldProfile, worldWhenAt, worldWhenMoment, type WorldClock, type WorldWhen,
} from '../utils/worldClock';
import { askAboutLinksAfterSave, worldsLinkedThrough } from '../modals/WorldLinkModal';
import { renderWorldLinkCheck, saveWorldChange } from '../settings/sections/WorldLinkEditor';
import { linkSceneNote } from '../services/worldLinkScenes';
import { readWorldEnd } from '../utils/worldLink';
import { placeNotePlaces, searchZonePlaces, zoneSummary, type ZonePlace } from '../utils/zonePlaces';
import { globeOutlinePath, MAP_HEIGHT, MAP_WIDTH, nightPath, nightPathFor, projectPoint, worldLandPath, zoneCoordinates } from '../utils/worldMap';
import { isWorldNightAt, planetLookOf, worldMapShapes, worldSunAt, worldZoneLongitude, type PlanetLook } from '../utils/planetLook';
import { drawPlanetIcon, lookClasses } from '../ui/planetIcon';
import { estimateTextWidth, layoutPinLabels, PIN_CLOCK_SIZE, PIN_LINE, PIN_NAME_SIZE, pinHitAreas } from './pinLabels';
import { formatUpdateWhen, writeFrontmatterUpdates } from '../timelineRepair/frontmatterWriter';
import { setAccessibleLabel } from '../utils/domTooltip';
import type { FrontmatterUpdate } from '../timelineRepair/types';
import { getActiveFrontmatterMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';
import { createModalBar } from '../ui/modalBar';
import { registerWhenPropertyMenu } from './whenPropertyMenu';

/** A place the book uses, for a pin on the map. */
interface BookPlace {
    name: string;
    zone: StoryZone;
    home: boolean;
}

/** Read a time as an author types it: `9:00 PM`, `9pm`, `21:00`, `21:05:30`. Null for anything else. */
export function parseClockTime(text: string): { hour: number; minute: number; second: number } | null {
    const match = /^(\d{1,2})(?:[:.](\d{2}))?(?:[:.](\d{2}))?\s*([ap])\.?\s*m?\.?$/i.exec(text.trim())
        ?? /^(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?$/.exec(text.trim());
    if (!match) return null;
    let hour = Number(match[1]);
    const minute = match[2] ? Number(match[2]) : 0;
    const second = match[3] ? Number(match[3]) : 0;
    const period = match[4]?.toLowerCase();
    if (period) {
        if (hour < 1 || hour > 12) return null;
        if (period === 'p' && hour < 12) hour += 12;
        if (period === 'a' && hour === 12) hour = 0;
    }
    if (hour > 23 || minute > 59 || second > 59) return null;
    return { hour, minute, second };
}

/**
 * A clock time as the Time field shows it, always in a form `parseClockTime`
 * reads back: `3:00 PM` where the author's locale uses a 12-hour clock, `15:00`
 * where it uses 24 hours. Latin digits in every locale.
 */
export function timeFieldText(wall: Pick<WallClock, 'hour' | 'minute' | 'second'>, twelveHour = localeUsesTwelveHours()): string {
    const minutes = String(wall.minute).padStart(2, '0') + (wall.second ? `:${String(wall.second).padStart(2, '0')}` : '');
    if (!twelveHour) return `${String(wall.hour).padStart(2, '0')}:${minutes}`;
    const hour = wall.hour % 12 === 0 ? 12 : wall.hour % 12;
    return `${hour}:${minutes} ${wall.hour < 12 ? 'AM' : 'PM'}`;
}

function localeUsesTwelveHours(): boolean {
    // A day period (AM/PM, or the locale's own) in the formatted hour means a 12-hour clock.
    return new Intl.DateTimeFormat(getFormattingLocale(), { hour: 'numeric' }).formatToParts(new Date(2000, 0, 1, 15)).some(part => part.type === 'dayPeriod');
}

/**
 * What Save writes in the scene's Time zone: a zone name, '' to empty it, or
 * undefined to leave it alone. An empty Where empties the scene's own Time zone,
 * so it reads its Place note or the book's home again — unless `preserveOwnZone`
 * keeps a zone on another world the author did not replace with a place on Earth.
 * A scene on another world keeps its Time zone unless the author picks another
 * place; a world zone picked in Where is written as typed (`Mars / Tharsis Gate`).
 * Otherwise Time zone is written when the scene has one, or when the zone picked
 * is not the one the scene reads anyway.
 */
export function timeZoneToSave(input: {
    whereEmpty: boolean;
    ownTimeZone: string | null;
    zone: StoryZone;
    fallbackZone: StoryZone;
    preserveOwnZone?: boolean;
    /** The scene's world zone: kept as it is, unless `pickedWorld` names one the author picked. */
    world?: WorldClock;
    pickedWorld?: WorldClock;
}): string | undefined {
    if (input.whereEmpty) {
        if (input.preserveOwnZone) return undefined;
        return input.ownTimeZone !== null ? '' : undefined;
    }
    if (input.pickedWorld) return `${input.pickedWorld.world} / ${input.pickedWorld.zone}`;
    if (input.world) return undefined;
    if (input.ownTimeZone === null && sameZone(input.zone, input.fallbackZone)) return undefined;
    return zoneName(input.zone) ?? '';
}

/** Initial text for the Date field: keeps partial When precision (`2026-03`, `1184 BCE`) instead of inventing `-01`. */
export function dateFieldText(originalWhen: string | null, wall: WallClock | null): string {
    if (originalWhen && wall && !whenTextNamesDay(originalWhen)) return originalWhen;
    return wall ? formatWhenClock(wall, 'day') : '';
}

/** Partial When text to keep verbatim on Save when the author did not add a day or clock time. */
export function partialWhenToPreserve(dateText: string, hasTime: boolean): string | undefined {
    const trimmed = dateText.trim();
    if (!hasTime && trimmed && !whenTextNamesDay(trimmed) && parseWhenClock(trimmed)) {
        return trimmed;
    }
    return undefined;
}

/** The places the book uses: its home, then each zone its scenes are read in, named by Place note or city. */
export function bookPlaces(scenes: readonly TimelineItem[], home: StoryZone, placeNotes: readonly ZonePlace[]): BookPlace[] {
    const places: BookPlace[] = [];
    const nameFor = (zone: StoryZone, placeName?: string): string =>
        placeName ?? placeNotes.find(place => sameZone(place.zone, zone))?.name ?? zoneCity(zone);
    if (home.kind !== 'floating') places.push({ name: nameFor(home), zone: home, home: true });
    for (const scene of scenes) {
        const clock = scene.clock;
        if (!clock || clock.zone.kind === 'floating' || places.some(place => sameZone(place.zone, clock.zone))) continue;
        places.push({ name: nameFor(clock.zone, clock.placeName), zone: clock.zone, home: false });
    }
    return places;
}

/** A world the book has places on, for its map under Earth's. */
export interface BookWorld {
    profile: PlanetaryProfile;
    /** False for a world with no link to Earth: its clocks can't be read at an Earth moment. */
    linked: boolean;
    /** Its time zones the book uses, in the order scenes first use them. */
    places: Array<{ name: string; offsetMinutes: number }>;
}

/**
 * The worlds the book uses places on, other than Earth: each zone a scene's
 * Time zone names, on a linked world or one with no link yet. `current` adds the
 * zone this scene is being set to, so a new place shows before it is saved.
 */
export function bookWorlds(
    scenes: readonly TimelineItem[],
    profiles: readonly PlanetaryProfile[] | undefined,
    current?: { worldId: string; zone?: string },
): BookWorld[] {
    const worlds: BookWorld[] = [];
    const add = (profile: PlanetaryProfile | undefined, zoneText: string | undefined): void => {
        const wanted = zoneText?.trim().toLowerCase();
        // A zone the world doesn't have set up has no place on its map.
        const zone = profile && wanted ? profile.zones?.find(item => item.name.trim().toLowerCase() === wanted) : undefined;
        // A day with no length can't place a zone or a sun, as in Planet time.
        if (!profile || !zone || !(profile.hoursPerDay > 0)) return;
        let world = worlds.find(item => item.profile.id === profile.id);
        if (!world) {
            world = { profile, linked: profile.linkedToEarth !== false, places: [] };
            worlds.push(world);
        }
        const name = zone.name.trim();
        if (!world.places.some(place => place.name.toLowerCase() === name.toLowerCase())) world.places.push({ name, offsetMinutes: zone.offsetMinutes });
    };
    for (const scene of scenes) {
        const clock = scene.clock?.world;
        if (clock) add(worldProfile(profiles, clock), clock.zone);
        const problem = scene.timeZoneProblem;
        if (problem?.problem === 'unlinked-world' && problem.world) add(findWorld(profiles, problem.world), problem.worldZone);
    }
    if (current) add(worldProfile(profiles, current), current.zone);
    return worlds;
}

/** A world's name as Planetary time spells it, or what Scene details calls a world with none. */
function worldNameOf(profile: PlanetaryProfile): string {
    return profile.label?.trim() || t('ui.sceneDetails.planet'); // SAFE: a world with no name is called what Scene details calls it
}

/** A text's width on the map, measured once it is drawn; before the window is on screen, an estimate. */
function textWidth(el: SVGTextElement, size: number): number {
    const measured = el.isConnected ? el.getComputedTextLength() : 0;
    return measured > 0 ? measured : estimateTextWidth(el.textContent ?? '', size);
}

/**
 * How much larger than usual the map labels are drawn, so a name is still
 * about 10 px tall on a narrow map (a phone). 1 at the usual window width.
 */
export function pinLabelScale(mapWidthPx: number): number {
    if (!(mapWidthPx > 0)) return 1;
    return Math.min(1.8, Math.max(1, 455 / mapWidthPx));
}

/**
 * The pins on a map, each with its place's name and clock placed clear of the
 * others (pinLabels.ts). Every pin is drawn. Hovering a pin shows its name and
 * clock, and a tap or click shows them on the map until the next tap
 * elsewhere, which matters where there was no room to write them and on a
 * touch screen. On a narrow map the labels and pins are drawn larger
 * (pinLabelScale).
 */
export function drawPins(svg: SVGSVGElement, items: Array<{ x: number; y: number; name: string; clock: string; cls: string[]; large: boolean }>): void {
    const scale = pinLabelScale(svg.getBoundingClientRect().width);
    svg.parentElement?.setCssProps({ '--ert-pin-scale': String(scale) });
    const leaders = svg.createSvg('g', { cls: 'ert-scene-when__leaders' });
    const drawn = items.map(item => {
        const group = svg.createSvg('g', { cls: ['ert-scene-when__pin', ...item.cls] });
        // The written label answers a hover or tap too: in a crowd it is easier to reach than the pin.
        group.createSvg('title').textContent = item.clock ? `${item.name} · ${item.clock}` : item.name;
        const name = group.createSvg('text', { cls: 'ert-scene-when__pin-name' });
        name.textContent = item.name;
        const clock = item.clock ? group.createSvg('text', { cls: 'ert-scene-when__pin-clock' }) : null;
        if (clock) clock.textContent = item.clock;
        group.createSvg('circle', { cls: 'ert-scene-when__pin-dot', attr: { cx: String(item.x), cy: String(item.y), r: String((item.large ? 9 : 8) * scale) } });
        return { group, name, clock };
    });
    // One layer of hover areas over every pin. Each reaches no more than half way
    // to the nearest other pin, so the pin under the pointer is always the nearest
    // one. Pins on the same point share one area, which names them all.
    const hits = svg.createSvg('g', { cls: 'ert-scene-when__hits' });
    const callout = svg.createSvg('g', { cls: 'ert-scene-when__callout' });
    pinHitAreas(items, scale).forEach((area, a) => {
        const members = area.members.map(i => items[i]);
        const hit = hits.createSvg('circle', { cls: 'ert-scene-when__pin-hit', attr: { cx: String(area.x), cy: String(area.y), r: String(area.r) } });
        hit.createSvg('title').textContent = members.map(pinTitle).join('\n');
        const tap = (event: Event): void => {
            // Kept from the window's tap-elsewhere listener (watchPinCardTaps), which would hide the card again.
            event.stopPropagation();
            showPinCallout(callout, members, a, scale);
        };
        hit.addEventListener('click', tap);
        for (const i of area.members) drawn[i].group.addEventListener('click', tap);
    });
    const labels = layoutPinLabels(items.map((item, i) => {
        const { name, clock } = drawn[i];
        return { x: item.x, y: item.y, nameWidth: textWidth(name, PIN_NAME_SIZE * scale), clockWidth: clock ? textWidth(clock, PIN_CLOCK_SIZE * scale) : 0 };
    }), scale);
    labels.forEach((label, i) => {
        const { name, clock } = drawn[i];
        if (label.shows === 'none') name.remove();
        else name.setAttrs({ x: String(label.x), y: String(label.y), 'text-anchor': label.anchor });
        if (clock) {
            if (label.shows === 'full') clock.setAttrs({ x: String(label.x), y: String(label.y + PIN_LINE * scale), 'text-anchor': label.anchor });
            else clock.remove();
        }
        if (label.leader) {
            const { x1, y1, x2, y2 } = label.leader;
            leaders.createSvg('line', { cls: 'ert-scene-when__leader', attr: { x1: String(x1), y1: String(y1), x2: String(x2), y2: String(y2) } });
        }
    });
}

/** A pin's hover text: its name and clock. */
function pinTitle(item: { name: string; clock: string }): string {
    return item.clock ? `${item.name} · ${item.clock}` : item.name;
}

/**
 * A tapped pin's name and clock (every pin's, where pins share a point), on a
 * card over the map: above the pin, or below it near the top edge. Tapping the
 * same pin again hides it.
 */
function showPinCallout(callout: SVGGElement, members: ReadonlyArray<{ x: number; y: number; name: string; clock: string; cls: string[] }>, key: number, scale: number): void {
    const again = callout.dataset.pin === String(key);
    hidePinCallout(callout);
    if (again) return;
    const { x, y: pinY, cls } = members[0];
    callout.dataset.pin = String(key);
    callout.addClass('ert-scene-when__pin', ...cls, 'is-shown');
    const anchor = x > MAP_WIDTH * 0.8 ? 'end' : x < MAP_WIDTH * 0.2 ? 'start' : 'middle';
    const lines = members.flatMap(member => [
        { text: member.name, cls: 'ert-scene-when__pin-name' },
        ...(member.clock ? [{ text: member.clock, cls: 'ert-scene-when__pin-clock' }] : []),
    ]);
    // The last line sits just above the pin; near the top edge the card goes below it.
    const above = pinY - (16 + (lines.length - 1) * PIN_LINE) * scale - (lines.length === 1 ? 6 * scale : 0);
    const top = above - 18 * scale >= 4 ? above : pinY + 30 * scale;
    const card = callout.createSvg('rect', { cls: 'ert-scene-when__callout-card' });
    lines.forEach((line, n) => {
        callout.createSvg('text', { cls: line.cls, attr: { x: String(x), y: String(top + n * PIN_LINE * scale), 'text-anchor': anchor } }).textContent = line.text;
    });
    const box = callout.getBBox();
    const pad = 6 * scale;
    card.setAttrs({ x: String(box.x - pad), y: String(box.y - pad), width: String(box.width + 2 * pad), height: String(box.height + 2 * pad), rx: String(6 * scale) });
}

/** Hide a map's tapped-pin card. */
function hidePinCallout(callout: SVGGElement): void {
    delete callout.dataset.pin;
    callout.setAttribute('class', 'ert-scene-when__callout');
    callout.empty();
}

/** Hide any tapped-pin card inside `root`. True when one was showing. */
export function hidePinCards(root: Element): boolean {
    let hid = false;
    root.querySelectorAll<SVGGElement>('.ert-scene-when__callout').forEach(callout => {
        if (callout.dataset.pin === undefined) return;
        hidePinCallout(callout);
        hid = true;
    });
    return hid;
}

/** A tap anywhere in `root` but on a pin hides the tapped-pin card; the listener ends with `signal`. */
export function watchPinCardTaps(root: HTMLElement, signal: AbortSignal): void {
    root.addEventListener('click', () => { hidePinCards(root); }, { signal });
}

/** Place search for a Where field: Obsidian's own zone list and the book's Place notes; nothing leaves the vault. */
export class ZonePlaceSuggest extends AbstractInputSuggest<ZonePlace> {
    constructor(
        app: App,
        input: HTMLInputElement,
        private placeNotes: readonly ZonePlace[],
        private pick: (place: ZonePlace) => void,
        private valueFor: (place: ZonePlace) => string = place => place.name,
    ) {
        super(app, input);
    }

    getSuggestions(query: string): ZonePlace[] {
        return searchZonePlaces(query, this.placeNotes);
    }

    renderSuggestion(place: ZonePlace, el: HTMLElement): void {
        el.addClass('ert-scene-when__suggestion');
        el.createDiv({ text: place.name });
        el.createDiv({
            cls: 'ert-scene-when__suggestion-note',
            text: place.kind === 'place-note' ? t('ui.sceneWhen.placeNoteSuggestion', { zone: zoneName(place.zone) ?? '' }) : zoneName(place.zone) ?? '',
        });
    }

    selectSuggestion(place: ZonePlace): void {
        this.setValue(this.valueFor(place));
        this.pick(place);
        this.close();
    }
}

export class SceneWhenModal extends Modal {
    private scenes: TimelineItem[] = [];
    private home: StoryZone = FLOATING_ZONE;
    private homeText: string | undefined;
    private bookId?: string;
    private ownPlaces: PlaceZoneNote[] = [];
    private placeNotes: ZonePlace[] = [];
    /** What the scene reads without a Time zone of its own: its Place note's zone, else the home. */
    private fallback: { zone: StoryZone; source: ZoneSource; placeName?: string; world?: WorldClock } = { zone: FLOATING_ZONE, source: 'none' };
    private zone: StoryZone = FLOATING_ZONE;
    /** The world zone the scene happens in. Date and Time are Earth time read on `zone`, or the world's own calendar. */
    private world: WorldClock | undefined;
    /** Which calendar Date and Time are on, for a scene on another world. */
    private calendar: 'earth' | 'world' = 'earth';
    /** The world zone Date and Time were last read with, so a change of Where can carry them over. */
    private fieldsWorld: WorldClock | undefined;
    /** The calendar the author last picked: a change of Where back onto the world returns to it. */
    private wantsWorld = false;
    private calendarEl!: HTMLElement;
    private calendarButtons: { earth: HTMLButtonElement; world: HTMLButtonElement } | undefined;
    /** The last conversion, so switching straight back gives back the text as it was. */
    private lastConversion: { shown: [string, string]; before: [string, string]; target: string | undefined } | undefined;
    private zoneSource: ZoneSource | 'picked' = 'none';
    private zonePlaceName: string | undefined;
    private originalWhen: string | null = null;
    private originalClock: FrontmatterUpdate['expectedClock'];
    private mappings: Record<string, string> | undefined;
    private ownTimeZone: string | null = null;
    /** A Time zone this scene can't be read on (its own, or its Place note's): said in the window, never replaced quietly. */
    private zoneProblem: ZoneProblem | null = null;
    private fallbackProblem: ZoneProblem | null = null;
    /** Where holds text that is neither a picked place nor a zone name: Save waits for a pick. */
    private whereUnresolved = false;
    /** A place typed in Where on a world with no Earth link: it can't be saved as a clock, but its map shows it. */
    private typedUnlinked: { world: string; zone: string } | undefined;
    private closed = false;
    /** Listeners on the window's own elements, removed when it closes. */
    private readonly listeners = new AbortController();
    /** Escape for a tapped pin's card, above the window's own Escape (onOpen). */
    private cardScope: Scope | null = null;

    private dateInput!: HTMLInputElement;
    private timeInput!: HTMLInputElement;
    private whereInput!: HTMLInputElement;
    private dateHintEl!: HTMLElement;
    private zoneLineEl!: HTMLElement;
    private mapEl!: HTMLElement;
    private saveButton!: ButtonComponent;
    private unlinkedLineEl: HTMLElement | undefined;
    /** Date, Time and Where as the window opened, to tell whether the author typed anything. */
    private initialFields: { date: string; time: string; where: string } | undefined;
    /** What the author had typed, kept across a reopen after a link change. */
    private typed: { calendar: 'earth' | 'world'; date?: string; time?: string; where?: string } | undefined;

    constructor(private plugin: RadialTimelinePlugin, private file: TFile, typed?: { calendar: 'earth' | 'world'; date?: string; time?: string; where?: string }) {
        super(plugin.app);
        this.typed = typed;
    }

    onOpen(): void {
        const { contentEl, modalEl } = this;
        modalEl.addClass('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-scene-when');
        contentEl.addClass('ert-modal-container', 'ert-stack');
        // Escape hides a tapped pin's card first, so unsaved edits stay; with no card it
        // closes the window, as Escape always has. A scope of its own on top, because the
        // window's scope already handles Escape first; other keys pass down to it.
        this.cardScope = new Scope(this.scope);
        this.cardScope.register([], 'Escape', () => {
            if (!hidePinCards(contentEl)) this.close();
            return false;
        });
        this.app.keymap.pushScope(this.cardScope);
        const header = createModalBar(contentEl, 'ert-modal-header');
        header.createSpan({ cls: 'ert-modal-badge', text: t('ui.sceneWhen.badge') });
        header.createDiv({ cls: 'ert-modal-title', text: this.file.basename });
        contentEl.createDiv({ cls: 'ert-scene-when__loading', text: t('ui.sceneWhen.loading') });
        void this.load().then(() => this.render(), (error: unknown) => {
            if (this.closed) return;
            console.error('[Scene time] Could not read the book', error);
            new Notice(t('ui.sceneWhen.loadFailed', { detail: error instanceof Error ? error.message : String(error) }));
            this.close();
        });
    }

    onClose(): void {
        this.closed = true;
        if (this.cardScope) this.app.keymap.popScope(this.cardScope);
        this.cardScope = null;
        this.listeners.abort();
        this.contentEl.empty();
    }

    private async load(): Promise<void> {
        const settings = this.plugin.settings;
        const bookId = getBookIdForPath(settings.books, this.file.path);
        const book = settings.books.find(profile => profile.id === bookId);
        this.bookId = book?.id;
        this.homeText = book?.homeTimeZone;
        this.home = homeZoneOf(this.homeText, settings.planetaryProfiles) ?? FLOATING_ZONE;
        const items = await this.plugin.getSceneData(book ? { sourcePath: book.sourceFolder } : undefined);
        this.scenes = items.filter(item => item.itemType === 'Scene');

        const mappings = this.mappings = getActiveFrontmatterMappings(settings);
        const raw = this.app.metadataCache.getFileCache(this.file)?.frontmatter;
        const fm = raw ? normalizeFrontmatterKeys(raw, mappings) : {};
        this.originalWhen = toRawWhenValue(fm.When);
        const own = fm[TIME_ZONE_KEY];
        this.originalClock = { timeZone: own, place: fm.Place };
        this.ownTimeZone = typeof own === 'string' && own.trim() ? own.trim() : null;

        // Place notes this book's scenes name, for search and for the names on the map.
        const notes: PlaceZoneNote[] = [];
        const seen = new Set<string>();
        for (const item of [...this.scenes.map(scene => scene.path ?? ''), this.file.path]) {
            const file = this.app.vault.getAbstractFileByPath(item);
            if (!(file instanceof TFile)) continue;
            const sceneFm = this.app.metadataCache.getFileCache(file)?.frontmatter;
            for (const target of placeLinkTargets(sceneFm ? normalizeFrontmatterKeys(sceneFm, mappings).Place : undefined)) {
                const place = this.app.metadataCache.getFirstLinkpathDest(target, file.path);
                if (!place || seen.has(place.path)) continue;
                seen.add(place.path);
                const placeFm = this.app.metadataCache.getFileCache(place)?.frontmatter;
                const normalized = placeFm ? normalizeFrontmatterKeys(placeFm, mappings) : undefined;
                if (normalized?.Class !== 'Place') continue;
                const zone = normalized[TIME_ZONE_KEY];
                notes.push({ name: place.basename, path: place.path, zoneText: typeof zone === 'string' && zone.trim() ? zone.trim() : null });
            }
        }
        this.placeNotes = placeNotePlaces(notes);

        // This scene's own Place notes, in its order, for the zone it would read without a Time zone.
        const ownPlaces: PlaceZoneNote[] = placeLinkTargets(fm.Place).flatMap(target => {
            const place = this.app.metadataCache.getFirstLinkpathDest(target, this.file.path);
            const note = place ? notes.find(item => item.path === place.path) : undefined;
            return note ? [note] : [];
        });
        this.ownPlaces = ownPlaces;
        this.refreshFallback();
        const current = chooseSceneZone({ sceneZone: this.ownTimeZone, places: ownPlaces, homeTimeZone: this.homeText, worlds: settings.planetaryProfiles });
        if (isZoneProblem(current)) this.zoneProblem = current;
        const chosen = isZoneProblem(current) ? this.fallback : current;
        this.zone = chosen.zone;
        this.zoneSource = chosen.source;
        this.zonePlaceName = chosen.placeName;
        this.world = chosen.world;
        // A When written on the world's calendar opens on that calendar.
        const profile = this.world ? worldProfile(settings.planetaryProfiles, this.world) : undefined;
        if (this.originalWhen && profile && !parseWhenClock(this.originalWhen) && parseWorldWhen(this.originalWhen, profile)) this.calendar = 'world';
        this.fieldsWorld = this.world;
        this.wantsWorld = this.calendar === 'world';
    }

    private refreshFallback(): void {
        const fallback = chooseSceneZone({ sceneZone: null, places: this.ownPlaces, homeTimeZone: this.homeText, worlds: this.plugin.settings.planetaryProfiles });
        this.fallbackProblem = isZoneProblem(fallback) ? fallback : null;
        this.fallback = isZoneProblem(fallback) ? { zone: this.home, source: this.homeText ? 'home' : 'none' } : fallback;
    }

    private useFallback(): void {
        this.zone = this.fallback.zone;
        this.zoneSource = this.fallback.source;
        this.zonePlaceName = this.fallback.placeName;
        this.world = this.fallback.world;
    }

    private async editHome(): Promise<void> {
        const { openBookSetup } = await import('../settings/sections/BookSetupModal');
        const book = this.plugin.settings.books.find(item => item.id === this.bookId);
        if (!book || this.closed) return;
        openBookSetup(this.plugin, book, () => {
            if (this.closed) return;
            this.homeText = book.homeTimeZone;
            this.home = homeZoneOf(this.homeText, this.plugin.settings.planetaryProfiles) ?? FLOATING_ZONE;
            this.refreshFallback();
            if (this.zoneProblem?.source === 'home') this.zoneProblem = this.fallbackProblem;
            if (!this.whereInput.value.trim() || this.zoneSource === 'home') {
                // A zone that came from the home follows the new home, world or not.
                this.useFallback();
            } else if (this.world) {
                // A scene on another world reads its Earth date on the new home clock.
                this.zone = this.home;
            }
            this.update();
        });
    }

    /**
     * Link through this scene: Planet time's Link panel, the one place a world is
     * linked, with this scene picked. Scene time opens again once the link is saved.
     */
    private openLinkPanel(profileId: string, focusEnd?: 'world' | 'other'): void {
        // Loaded on demand: Planet time reads this module's place list.
        void import('../utils/openPlanetaryTime').then(({ openPlanetaryTime }) => openPlanetaryTime(this.plugin, {
            profileId, scenePath: this.file.path, focusEnd, onLinked: () => this.reopen(),
        }));
    }

    private render(): void {
        if (this.closed) return;
        const { contentEl } = this;
        contentEl.querySelector('.ert-scene-when__loading')?.remove();
        const form = contentEl.createDiv({ cls: 'ert-scene-when__form' });
        // A world linked through this scene whose link no longer matches it, or whose other scene is gone.
        for (const profile of worldsLinkedThrough(this.plugin, this.file.path)) {
            renderWorldLinkCheck(form, this.plugin, profile, {
                save: saveWorldChange(this.plugin, profile.id),
                onSaved: () => this.reopen(),
                onPick: end => this.openLinkPanel(profile.id, end),
            });
        }
        // A scene on a world with no link to Earth yet: link it through this scene (board 6).
        const unlinkedProblem = [this.zoneProblem, this.fallbackProblem].find(problem => problem?.problem === 'unlinked-world');
        const unlinked = unlinkedProblem ? findWorld(this.plugin.settings.planetaryProfiles, unlinkedProblem.world ?? '') : undefined; // SAFE: a world problem always names its world
        if (unlinked) {
            const world = unlinked.label.trim();
            this.unlinkedLineEl = form.createDiv({ cls: 'ert-scene-when__unlinked' });
            this.unlinkedLineEl.createDiv({ text: t('ui.worldLink.unlinked', { world }) });
            // The sentence starts with this scene only when its When is on the world's calendar.
            const note = linkSceneNote(this.plugin, this.file);
            const canLink = !!note && !!readWorldEnd(note, this.plugin.settings.planetaryProfiles ?? [], unlinked.id); // SAFE: a vault with no profiles has no worlds
            if (!canLink) {
                const example = worldWhenAt(Date.now(), { offsetMinutes: 0 }, unlinked);
                this.unlinkedLineEl.createDiv({ text: t('ui.worldLink.unlinkedNoWhen', { world, example: example ? formatWorldWhen(example, unlinked) : '' }) });
            }
            new ButtonComponent(this.unlinkedLineEl).setButtonText(canLink ? t('ui.worldLink.linkThrough') : t('ui.worldLink.link', { world })).setCta()
                .onClick(() => this.openLinkPanel(unlinked.id));
        }

        const wall = this.originalWhen ? parseWhenClock(this.originalWhen) : null;
        // Earth or the world's own calendar, for a scene on another world.
        this.calendarEl = form.createDiv({ cls: 'ert-scene-when__calendar' });
        const row = form.createDiv({ cls: 'ert-scene-when__row' });
        const dateLabel = row.createEl('label', { cls: 'ert-scene-when__field ert-scene-when__field--date', text: t('ui.sceneWhen.date') });
        this.dateInput = dateLabel.createEl('input', { type: 'text', cls: 'ert-input', attr: { placeholder: 'YYYY-MM-DD' } });
        const timeLabel = row.createEl('label', { cls: 'ert-scene-when__field ert-scene-when__field--time', text: t('ui.sceneWhen.time') });
        this.timeInput = timeLabel.createEl('input', { type: 'text', cls: 'ert-input', attr: { placeholder: t('ui.sceneWhen.timePlaceholder') } });
        const worldReading = this.calendar === 'world' && this.originalWhen ? this.worldReading(this.originalWhen, this.world) : null;
        const worldCalendar = this.world ? worldProfile(this.plugin.settings.planetaryProfiles, this.world) : undefined;
        if (worldReading && worldCalendar) {
            this.fillWorldFields(worldReading, worldCalendar);
        } else {
            this.dateInput.value = dateFieldText(this.originalWhen, wall);
            this.timeInput.value = wall && this.originalWhen && whenTextHasClock(this.originalWhen) ? timeFieldText(wall) : '';
        }
        this.dateHintEl = form.createDiv({ cls: 'ert-scene-when__hint' });

        const whereLabel = form.createEl('label', { cls: 'ert-scene-when__field', text: t('ui.sceneWhen.where') });
        this.whereInput = whereLabel.createEl('input', { type: 'text', cls: 'ert-input', attr: { placeholder: t('ui.sceneWhen.wherePlaceholder') } });
        // A Time zone that names no zone starts with Where empty, and the window says why.
        this.whereInput.value = this.zoneProblem ? '' : this.whereLabel();
        new ZonePlaceSuggest(this.app, this.whereInput, this.placeNotes, place => {
            this.zone = place.zone;
            this.zoneSource = 'picked';
            this.zonePlaceName = place.kind === 'place-note' ? place.name : undefined;
            this.world = undefined;
            this.whereUnresolved = false;
            this.typedUnlinked = undefined;
            this.update();
        });
        this.whereInput.addEventListener('input', () => {
            // A zone name typed in full counts too: `Europe/Rome`, or a world zone set up in
            // Planetary time, `Mars / Tharsis Gate`. An empty Where goes back to the zone the
            // scene reads without one. Any other text waits for a pick.
            const text = this.whereInput.value.trim();
            const typed = parseTimeZoneName(text);
            const worldName = typed ? null : parseWorldZoneName(text);
            const typedWorld = worldName ? resolveWorldZone(worldName, this.plugin.settings.planetaryProfiles) : null;
            this.typedUnlinked = worldName && typedWorld && 'problem' in typedWorld && typedWorld.problem === 'unlinked-world' ? worldName : undefined;
            if (!text) {
                this.useFallback();
                this.whereUnresolved = false;
            } else if (typed) {
                this.zone = typed;
                this.zoneSource = 'picked';
                this.zonePlaceName = undefined;
                this.world = undefined;
                this.whereUnresolved = false;
            } else if (typedWorld && !('problem' in typedWorld)) {
                this.zone = this.home;
                this.zoneSource = 'picked';
                this.zonePlaceName = undefined;
                this.world = typedWorld;
                this.whereUnresolved = false;
            } else {
                this.whereUnresolved = text !== this.whereLabel();
            }
            this.update();
        });
        this.zoneLineEl = form.createDiv({ cls: 'ert-scene-when__zone' });

        this.mapEl = form.createDiv({ cls: 'ert-scene-when__map' });
        // A tapped pin's card stays until the next tap anywhere but a pin.
        watchPinCardTaps(contentEl, this.listeners.signal);

        const footer = contentEl.createDiv({ cls: 'ert-scene-when__footer' });
        const note = footer.createDiv({ cls: 'ert-scene-when__saves' });
        note.appendText(t('ui.sceneWhen.savesLead'));
        note.createEl('strong', { text: 'When' });
        note.appendText(t('ui.sceneWhen.savesAnd'));
        note.createEl('strong', { text: TIME_ZONE_KEY });
        note.appendText(t('ui.sceneWhen.savesTail'));
        const actions = footer.createDiv({ cls: 'ert-modal-actions' });
        new ButtonComponent(actions).setButtonText(t('common.cancel')).onClick(() => this.close());
        this.saveButton = new ButtonComponent(actions).setButtonText(t('common.save')).setCta().onClick(() => { void this.save(); });

        this.dateInput.addEventListener('input', () => this.update());
        this.timeInput.addEventListener('input', () => this.update());
        this.initialFields = { date: this.dateInput.value, time: this.timeInput.value, where: this.whereInput.value };
        // Only the boxes the author changed: Where left alone reads the scene's zone as it now is.
        // A date typed on Earth's calendar isn't put in the world's boxes: the When the link was made through shows.
        const sameCalendar = this.typed?.calendar === this.calendar;
        if (sameCalendar && this.typed?.date !== undefined) this.dateInput.value = this.typed.date;
        if (sameCalendar && this.typed?.time !== undefined) this.timeInput.value = this.typed.time;
        if (this.typed?.where !== undefined && this.typed.where !== this.whereInput.value) {
            this.whereInput.value = this.typed.where;
            this.whereInput.dispatchEvent(new Event('input'));
        }
        this.update();
        this.dateInput.focus();
    }

    /** What Where shows for the zone in use: its Place note or city; empty for no zone. */
    private whereLabel(): string {
        if (this.world) return this.zonePlaceName ?? `${this.world.world} / ${this.world.zone}`; // SAFE: a world zone not from a Place note is named as written
        return this.zone.kind === 'floating' ? '' : this.zonePlaceName ?? zoneCity(this.zone);
    }

    /** A When on `world`'s calendar, or null when it isn't one. */
    private worldReading(text: string, world: WorldClock | undefined): WorldWhen | null {
        const profile = world ? worldProfile(this.plugin.settings.planetaryProfiles, world) : undefined;
        return profile ? parseWorldWhen(text, profile) : null;
    }

    /** Date and Time from a world-calendar reading: `Sol Year 30, Mesha 1` and `14:55`. */
    private fillWorldFields(reading: WorldWhen, profile: PlanetaryProfile): void {
        this.dateInput.value = formatWorldWhen({ ...reading, hasTime: false }, profile);
        const pad = (n: number) => String(n).padStart(2, '0');
        this.timeInput.value = reading.hasTime ? `${pad(reading.localHours)}:${pad(reading.localMinutes)}` : '';
    }

    /** The Earth / world calendar switch, shown only for a scene on another world. Built once; update() marks the active side. */
    private renderCalendar(): void {
        this.calendarEl.toggleClass('is-hidden', !this.world);
        if (!this.world) return;
        if (!this.calendarButtons) {
            setAccessibleLabel(this.calendarEl, t('ui.sceneWhen.calendarAria'));
            const option = (value: 'earth' | 'world') => {
                const button = this.calendarEl.createEl('button', { cls: 'ert-scene-when__calendar-option' });
                button.addEventListener('click', event => {
                    event.preventDefault();
                    this.switchCalendar(value);
                });
                return button;
            };
            this.calendarButtons = { earth: option('earth'), world: option('world') };
            this.calendarButtons.earth.setText(t('ui.sceneClock.earth'));
        }
        this.calendarButtons.world.setText(this.world.world);
        for (const value of ['earth', 'world'] as const) {
            const button = this.calendarButtons[value];
            button.toggleClass('is-active', this.calendar === value);
            button.setAttr('aria-pressed', String(this.calendar === value));
        }
    }

    /** The author picks a calendar: Date and Time move to it, at the same moment. */
    private switchCalendar(calendar: 'earth' | 'world'): void {
        this.wantsWorld = calendar === 'world';
        if (calendar === this.calendar) return;
        this.convertFields(this.world, calendar, this.world);
        this.update();
    }

    /**
     * Rewrite Date and Time from the calendar they show (read with `fromWorld`) onto
     * `calendar` (with `toWorld`), at the same moment. Switching back with no edit in
     * between gives back the text as it was. A date with no time is carried by the
     * middle of its day, so it stays the same day there and back.
     */
    private convertFields(fromWorld: WorldClock | undefined, calendar: 'earth' | 'world', toWorld: WorldClock | undefined): void {
        const shown: [string, string] = [this.dateInput.value, this.timeInput.value];
        const last = this.lastConversion;
        const target = calendar === 'world' ? toWorld?.worldId : 'earth';
        if (last && last.shown[0] === shown[0] && last.shown[1] === shown[1] && last.target === target) {
            [this.dateInput.value, this.timeInput.value] = last.before;
            this.calendar = calendar;
            this.lastConversion = undefined;
            return;
        }
        const fields = this.readFields(fromWorld);
        const from = this.calendar === 'world' ? fromWorld?.worldId : 'earth';
        this.calendar = calendar;
        if ('error' in fields) return;
        const profile = calendar === 'world' && toWorld ? worldProfile(this.plugin.settings.planetaryProfiles, toWorld) : undefined;
        if (calendar === 'world' && toWorld && profile) {
            const reading = worldWhenAt(fields.moment, toWorld, profile, fields.hasTime);
            if (!reading) return;
            this.fillWorldFields(reading, profile);
        } else if (calendar === 'earth') {
            const wall = momentToWallClock(fields.moment, this.zone);
            this.dateInput.value = formatWhenClock(wall, 'day');
            this.timeInput.value = fields.hasTime ? timeFieldText(wall) : '';
        }
        this.lastConversion = { shown: [this.dateInput.value, this.timeInput.value], before: shown, target: from };
    }

    /** The clock reading the fields say, or why they can't be read. */
    private readFields(world: WorldClock | undefined = this.world): { wall: WallClock; hasTime: boolean; moment: number; reading?: WorldWhen } | { error: string } {
        if (this.calendar === 'world' && world) return this.readWorldFields(world);
        const earth = this.readEarthFields();
        return 'error' in earth ? earth : { ...earth, moment: wallClockToMoment(earth.wall, this.zone) };
    }

    /** Date and Time on the world's calendar, at its zone, as the home clock reads that moment. */
    private readWorldFields(world: WorldClock): { wall: WallClock; hasTime: boolean; moment: number; reading: WorldWhen } | { error: string } {
        const profile = worldProfile(this.plugin.settings.planetaryProfiles, world);
        const dateText = this.dateInput.value.trim();
        const timeText = this.timeInput.value.trim();
        if (!dateText) return { error: t('ui.sceneWhen.dateMissing') };
        if (!profile) return { error: t('ui.sceneWhen.dateUnreadable') };
        const date = parseWorldWhen(dateText, profile);
        if (!date || date.hasTime) {
            const example = worldWhenAt(Date.now(), world, profile, false);
            return example ? { error: t('ui.sceneWhen.worldDateUnreadable', { example: formatWorldWhen(example, profile) }) } : { error: t('ui.sceneWhen.dateUnreadable') };
        }
        const reading = timeText ? parseWorldWhen(`${dateText}, ${timeText}`, profile) : date;
        if (!reading) return { error: t('ui.sceneWhen.timeUnreadable') };
        const moment = worldWhenMoment(reading, world, profile);
        if (moment === null) return { error: t('ui.sceneWhen.dateUnreadable') };
        return { wall: momentToWallClock(moment, this.zone), hasTime: reading.hasTime, moment, reading };
    }

    private readEarthFields(): { wall: WallClock; hasTime: boolean } | { error: string } {
        const date = parseWhenClock(this.dateInput.value.trim());
        if (!date) return { error: this.dateInput.value.trim() ? t('ui.sceneWhen.dateUnreadable') : t('ui.sceneWhen.dateMissing') };
        const timeText = this.timeInput.value.trim();
        if (!timeText) return { wall: { ...date, hour: 12, minute: 0, second: 0 }, hasTime: false };
        const time = parseClockTime(timeText);
        if (!time) return { error: t('ui.sceneWhen.timeUnreadable') };
        return { wall: { ...date, ...time }, hasTime: true };
    }

    private sourceLabel(): string {
        switch (this.zoneSource) {
            case 'scene': return t('ui.sceneWhen.sourceScene');
            case 'place': return t('ui.sceneWhen.sourcePlace', { place: this.zonePlaceName ?? '' });
            case 'home': return t('ui.sceneWhen.sourceHome');
            case 'picked': return this.zonePlaceName ? t('ui.sceneWhen.sourcePlace', { place: this.zonePlaceName }) : '';
            case 'none': return '';
        }
    }

    private update(): void {
        // The unlinked world's line is about the scene's own zone: a Where the author picks instead hides it.
        this.unlinkedLineEl?.toggleClass('is-hidden', !!this.whereInput.value.trim() && this.zoneSource === 'picked');
        if (this.fieldsWorld !== this.world) {
            const before = this.fieldsWorld;
            const now = this.world;
            this.fieldsWorld = now;
            // Another zone on the same world reads the fields as written there, as an Earth place does.
            // A move to Earth, or to another world, carries the same moment over to its calendar.
            if (this.calendar === 'world' && !now) this.convertFields(before, 'earth', undefined);
            else if (this.calendar === 'world' && now && before && now.worldId !== before.worldId) this.convertFields(before, 'world', now);
            // Back on a world after a pass through Earth: the calendar the author picked.
            else if (this.calendar === 'earth' && now && this.wantsWorld) this.convertFields(undefined, 'world', now);
        }
        this.renderCalendar();
        this.dateInput.placeholder = this.calendar === 'world' ? t('ui.sceneWhen.worldDatePlaceholder') : 'YYYY-MM-DD';
        this.timeInput.placeholder = this.calendar === 'world' ? t('ui.sceneWhen.worldTimePlaceholder') : t('ui.sceneWhen.timePlaceholder');
        const fields = this.readFields();
        this.saveButton.setDisabled('error' in fields);
        if ('error' in fields) {
            this.dateHintEl.setText(fields.error);
            this.dateHintEl.addClass('is-error');
            this.zoneLineEl.setText('');
            this.mapEl.empty();
            return;
        }
        this.dateHintEl.removeClass('is-error');
        if (this.whereUnresolved) {
            this.saveButton.setDisabled(true);
            this.zoneLineEl.setText(t('ui.sceneWhen.whereUnresolved'));
            this.mapEl.empty();
            return;
        }
        const local = clockDate(fields.wall);
        const moment = fields.moment;
        if (this.calendar === 'world') {
            // The same moment on Earth, on the clock the scene is placed by.
            const earth = local ? formatStoryDate(local, {
                weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', ...(fields.hasTime ? { hour: 'numeric', minute: '2-digit' } : {}),
            }) : '';
            this.dateHintEl.setText(earth ? t('ui.sceneWhen.worldOnEarth', { date: earth }) : '');
        } else {
            const partial = partialWhenToPreserve(this.dateInput.value, fields.hasTime);
            this.dateHintEl.setText(partial ?? (local ? formatStoryDate(local, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : ''));
        }

        this.zoneLineEl.empty();
        const unresolvedClock = !this.whereInput.value.trim() ? this.fallbackProblem : null;
        if (unresolvedClock) this.saveButton.setDisabled(true);
        const problem = unresolvedClock ?? this.zoneProblem;
        // A world with no link yet says so at the top of the window, with Link through this scene.
        if (problem && problem.problem !== 'unlinked-world' && !this.whereInput.value.trim()) {
            // A world problem's message already says where to fix it.
            const hint = isWorldProblem(problem) ? ''
                : problem.source === 'place' ? t('ui.sceneWhen.zoneProblemPlaceHint') : t('ui.sceneWhen.zoneProblemHint');
            this.zoneLineEl.createDiv({ cls: 'ert-scene-when__zone-problem', text: hint ? `${zoneProblemMessage(problem)} ${hint}` : zoneProblemMessage(problem) });
        }
        if (this.world) {
            // Both clocks: the world's, in the scene's zone, then the Earth clock the When is written on.
            const line = worldClockLine(moment, this.world, this.plugin.settings.planetaryProfiles);
            if (line) this.zoneLineEl.createDiv({ cls: 'ert-scene-when__world', text: line });
            this.zoneLineEl.createDiv({ cls: 'ert-scene-when__zone-note', text: this.calendar === 'world'
                ? t('ui.sceneWhen.worldCalendarTime', { world: this.world.world, zone: this.world.zone })
                : this.zone.kind === 'floating'
                    ? t('ui.sceneWhen.worldEarthTimeAsWritten')
                    : t('ui.sceneWhen.worldEarthTime', { place: zoneCity(this.zone) }) });
        } else if (this.zone.kind === 'floating') {
            this.zoneLineEl.appendText(t('ui.sceneWhen.floating'));
        } else {
            const parts = [zoneSummary(this.zone, moment)];
            // "this book's home" once: a zone read from the home already says so in its source.
            if (this.home.kind !== 'floating' && sameZone(this.zone, this.home) && this.zoneSource !== 'home') parts.push(t('ui.sceneWhen.isHome'));
            const source = this.sourceLabel();
            if (source) parts.push(source);
            this.zoneLineEl.appendText(parts.join(' · '));
            if (this.home.kind === 'floating') this.zoneLineEl.createDiv({ cls: 'ert-scene-when__zone-note', text: t('ui.sceneWhen.noHome') });
        }
        if (this.home.kind === 'floating' && this.bookId) {
            const action = this.zoneLineEl.createDiv({ cls: 'ert-scene-when__zone-note' });
            new ButtonComponent(action).setButtonText(t('modalSetup.home')).onClick(() => this.editHome());
        }
        this.renderMap(moment);
    }

    /** The same moment around the book: Earth's map, then a map for each other world it uses. Shown once the book uses more than one place. */
    private renderMap(moment: number): void {
        this.mapEl.empty();
        // This scene's place on another world: a place on a world with no link, typed in Where
        // or read from the scene's Time zone when Where is empty, else a linked world's clock.
        const profiles = this.plugin.settings.planetaryProfiles;
        const savedUnlinked = !this.whereInput.value.trim() && this.zoneProblem?.problem === 'unlinked-world' && this.zoneProblem.world
            ? { world: this.zoneProblem.world, zone: this.zoneProblem.worldZone } : undefined;
        const unlinkedOwn = this.typedUnlinked ? this.typedUnlinked : savedUnlinked;
        const unlinkedId = unlinkedOwn ? findWorld(profiles, unlinkedOwn.world)?.id : undefined;
        const current = unlinkedOwn && unlinkedId ? { worldId: unlinkedId, zone: unlinkedOwn.zone }
            : this.world ? { worldId: this.world.worldId, zone: this.world.zone } : undefined;
        // On another world, this scene's own place is on that world's map, not Earth's.
        const onEarth = !current;
        const places = bookPlaces(this.scenes, this.home, this.placeNotes);
        if (onEarth && this.zone.kind !== 'floating' && !places.some(place => sameZone(place.zone, this.zone))) {
            places.push({ name: this.zonePlaceName ?? zoneCity(this.zone), zone: this.zone, home: false });
        }
        const worlds = bookWorlds(this.scenes, profiles, current);
        const count = places.length + worlds.reduce((sum, world) => sum + world.places.length, 0);
        if (count < 2) return;

        this.mapEl.createDiv({ cls: 'ert-scene-when__map-title', text: t('ui.sceneWhen.mapTitle') });
        const withHeads = worlds.length > 0;
        let drawn = 0;
        if (places.length > 0) {
            this.drawEarthMap(places, moment, onEarth, withHeads);
            drawn++;
        }
        for (const world of worlds) {
            // Maps of worlds linked to Earth show one moment; a world with no link can't be set beside them.
            if (drawn > 0) {
                const divider = this.mapEl.createDiv({ cls: 'ert-scene-when__divider' });
                if (world.linked) divider.createSpan({ text: t('ui.sceneWhen.sameMoment') });
            }
            const isCurrent = (name: string): boolean => !!current && current.worldId === world.profile.id
                && !!current.zone && current.zone.trim().toLowerCase() === name.toLowerCase();
            this.drawWorldMap(world, moment, isCurrent);
            drawn++;
        }
        this.mapEl.createDiv({ cls: 'ert-scene-when__map-note', text: withHeads ? t('ui.sceneWhen.mapNoteWorlds') : t('ui.sceneWhen.mapNote') });
    }

    /** A map's small header: the planet, its name and the date on its own calendar. */
    private mapHead(look: PlanetLook | null, name: string, date: string): void {
        const head = this.mapEl.createDiv({ cls: 'ert-scene-when__map-head' });
        drawPlanetIcon(head, look);
        head.createSpan({ cls: 'ert-scene-when__map-world', text: name });
        if (date) head.createSpan({ cls: 'ert-scene-when__map-date', text: date });
    }

    private drawEarthMap(places: BookPlace[], moment: number, onEarth: boolean, withHead: boolean): void {
        const locale = getFormattingLocale();
        const clocks = places.map(place => {
            const wall = momentToWallClock(moment, place.zone);
            const date = new Date(wallClockAsUtc(wall));
            const clock = `${date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })} ${date.toLocaleDateString(locale, { weekday: 'short', timeZone: 'UTC', calendar: 'gregory' })}`;
            return { place, clock, point: zoneCoordinates(place.zone) };
        });
        const isCurrent = (place: BookPlace): boolean => onEarth && sameZone(place.zone, this.zone);
        if (withHead) {
            // The date where this scene is, else at home, else at the first place shown.
            const reference = places.find(isCurrent) ?? places.find(place => place.home) ?? places[0]; // SAFE: the date is read where this scene is, else at home, else at the first place shown
            const local = clockDate(momentToWallClock(moment, reference.zone));
            this.mapHead('earth-like', t('ui.planetTime.earth'), local ? formatStoryDate(local, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : '');
        }
        const svg = this.mapEl.createSvg('svg', {
            cls: 'ert-scene-when__svg',
            attr: { viewBox: `0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`, role: 'img' },
        });
        setAccessibleLabel(svg, t('ui.sceneWhen.mapAria', { clocks: clocks.map(item => `${item.place.name} ${item.clock}`).join(', ') }));
        const clipId = `ert-scene-when-globe-${Math.random().toString(36).slice(2)}`;
        const defs = svg.createSvg('defs');
        defs.createSvg('clipPath', { attr: { id: clipId } }).createSvg('path', { attr: { d: globeOutlinePath() } });
        svg.createSvg('path', { cls: 'ert-scene-when__sea', attr: { d: globeOutlinePath() } });
        svg.createSvg('path', { cls: 'ert-scene-when__land', attr: { d: worldLandPath() } });
        svg.createSvg('path', { cls: 'ert-scene-when__night', attr: { d: nightPath(moment), 'clip-path': `url(#${clipId})` } });
        drawPins(svg, clocks.flatMap(item => {
            if (!item.point) return [];
            const [x, y] = projectPoint(item.point.lon, item.point.lat);
            return [{ x, y, name: item.place.name, clock: item.clock, cls: [item.place.home ? 'is-home' : 'is-away', ...(isCurrent(item.place) ? ['is-current'] : [])], large: item.place.home }];
        }));
    }

    /**
     * Another world's map, drawn from its Looks like. Each place sits on the
     * equator at the longitude its zone gives it; night comes from that world's
     * sun at this moment. A world with no link to Earth shows its places alone.
     */
    private drawWorldMap(world: BookWorld, moment: number, isCurrent: (name: string) => boolean): void {
        const { profile, linked } = world;
        const look = planetLookOf(profile);
        const name = worldNameOf(profile);
        const reference = world.places.find(place => isCurrent(place.name)) ?? world.places[0]; // SAFE: with no current place here, the date is read at the first place shown
        const day = linked ? worldWhenAt(moment, { offsetMinutes: reference.offsetMinutes }, profile, false) : null;
        this.mapHead(look, name, day ? formatWorldWhen(day, profile) : '');
        if (!linked) this.mapEl.createDiv({ cls: 'ert-scene-when__map-unlinked', text: t('ui.sceneWhen.worldUnlinked', { world: name }) });

        const pad = (n: number) => String(n).padStart(2, '0');
        const clocks = world.places.map(place => {
            const lon = worldZoneLongitude(place.offsetMinutes, profile);
            const reading = linked ? worldWhenAt(moment, { offsetMinutes: place.offsetMinutes }, profile) : null;
            const time = reading ? `${pad(reading.localHours)}:${pad(reading.localMinutes)}` : '';
            const clock = time && isWorldNightAt(lon, moment, profile) ? t('ui.sceneWhen.worldClockNight', { time }) : time;
            return { place, lon, clock };
        });
        const svg = this.mapEl.createSvg('svg', {
            cls: ['ert-scene-when__svg', 'ert-scene-when__world-svg', ...lookClasses(look)],
            attr: { viewBox: `0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`, role: 'img' },
        });
        setAccessibleLabel(svg, linked
            ? t('ui.sceneWhen.worldMapAria', { world: name, clocks: clocks.map(item => `${item.place.name} ${item.clock}`).join(', ') })
            : t('ui.sceneWhen.worldMapUnlinkedAria', { world: name, places: clocks.map(item => item.place.name).join(', ') }));
        const clipId = `ert-scene-when-world-${Math.random().toString(36).slice(2)}`;
        const defs = svg.createSvg('defs');
        defs.createSvg('clipPath', { attr: { id: clipId } }).createSvg('path', { attr: { d: globeOutlinePath() } });
        svg.createSvg('path', { cls: ['ert-look__surface', 'ert-scene-when__world-edge'], attr: { d: globeOutlinePath() } });
        const surface = svg.createSvg('g', { attr: { 'clip-path': `url(#${clipId})` } });
        for (const shape of worldMapShapes(look, profile.id)) surface.createSvg('path', { cls: `ert-look__${shape.kind}`, attr: { d: shape.d } });
        if (linked) svg.createSvg('path', { cls: 'ert-scene-when__night', attr: { d: nightPathFor(worldSunAt(moment, profile)), 'clip-path': `url(#${clipId})` } });
        drawPins(svg, clocks.map(item => {
            const [x, y] = projectPoint(item.lon, 0);
            return { x, y, name: item.place.name, clock: item.clock, cls: ['is-away', 'is-world', ...(isCurrent(item.place.name) ? ['is-current'] : [])], large: false };
        }));
    }

    private async save(): Promise<void> {
        const fields = this.readFields();
        if ('error' in fields || this.whereUnresolved || (!this.whereInput.value.trim() && this.fallbackProblem)) return;
        const timeZone = timeZoneToSave({
            whereEmpty: !this.whereInput.value.trim(),
            ownTimeZone: this.ownTimeZone,
            zone: this.zone,
            fallbackZone: this.fallback.zone,
            preserveOwnZone: isWorldProblem(this.zoneProblem),
            world: this.zoneSource === 'picked' ? undefined : this.world,
            pickedWorld: this.zoneSource === 'picked' ? this.world : undefined,
        });
        // On the world's calendar, the When is written in that form, as read.
        const profile = this.world ? worldProfile(this.plugin.settings.planetaryProfiles, this.world) : undefined;
        const whenRaw = fields.reading && profile ? formatWorldWhen(fields.reading, profile)
            : partialWhenToPreserve(this.dateInput.value, fields.hasTime);
        this.saveButton.setDisabled(true);
        const update: FrontmatterUpdate = {
            file: this.file,
            when: fields.wall,
            ...(whenRaw !== undefined ? { whenRaw } : {}),
            includeSeconds: /[:.]\d{2}[:.]\d{2}/.test(this.timeInput.value),
            dateOnly: !fields.hasTime,
            whenSource: 'manual',
            expectedWhenRaw: this.originalWhen,
            expectedClock: this.originalClock,
            ...(timeZone !== undefined ? { timeZone } : {}),
        };
        // A world linked through this scene asks before its link follows the new When. It listens
        // before the write, so Obsidian reading the note again can't come first.
        const stopAsking = askAboutLinksAfterSave(this.plugin, this.file);
        const result = await writeFrontmatterUpdates(this.app, [update], { logTool: 'scene-time', mappings: this.mappings });
        if (this.closed) return;
        if (result.conflicts.length > 0) {
            stopAsking();
            new Notice(t('ui.sceneWhen.changedSinceOpened'));
            this.saveButton.setDisabled(false);
            return;
        }
        if (result.success === 0) {
            stopAsking();
            new Notice(t('ui.sceneWhen.saveFailed', { detail: result.errors[0]?.error ?? '' }));
            this.saveButton.setDisabled(false);
            return;
        }
        new Notice(`${this.file.basename} → ${formatUpdateWhen(update)}${timeZone ? ` · ${timeZone}` : ''}`, 2500);
        this.close();
    }

    /** Open again, after a link change: the scene may now be read on its world. Closed since, it stays closed. */
    private reopen(): void {
        if (this.closed) return;
        const start = this.initialFields;
        const typed = {
            calendar: this.calendar,
            ...(start && this.dateInput.value !== start.date ? { date: this.dateInput.value } : {}),
            ...(start && this.timeInput.value !== start.time ? { time: this.timeInput.value } : {}),
            ...(start && this.whereInput.value !== start.where ? { where: this.whereInput.value } : {}),
        };
        this.close();
        new SceneWhenModal(this.plugin, this.file, typed).open();
    }
}

/** Open the Scene time popover for a scene note. */
export function openSceneWhen(plugin: RadialTimelinePlugin, file: TFile): void {
    new SceneWhenModal(plugin, file).open();
}

/**
 * Where Scene time opens: a command for the active scene, the When property's
 * menu, and a clock in each scene note's title bar. The Writing Studio adds its own Edit scene time button.
 */
export function registerSceneWhen(plugin: RadialTimelinePlugin): void {
    const isScene = (file: TFile | null | undefined): file is TFile => !!file && file.extension === 'md' && plugin.isSceneFile(file.path);
    plugin.addCommand({
        id: 'edit-scene-time',
        name: t('ui.sceneWhen.command'),
        checkCallback: checking => {
            const file = plugin.app.workspace.getActiveFile();
            if (!isScene(file)) return false;
            if (!checking) openSceneWhen(plugin, file);
            return true;
        },
    });

    registerWhenPropertyMenu(plugin, file => openSceneWhen(plugin, file));

    // One clock per markdown view, shown only while that view holds a scene.
    const actions = new Map<MarkdownView, HTMLElement>();
    let running = true;
    const refresh = (): void => {
        if (!running) return;
        const open = new Set<MarkdownView>();
        plugin.app.workspace.iterateAllLeaves(leaf => {
            const view = leaf.view;
            if (!(view instanceof MarkdownView)) return;
            open.add(view);
            const scene = isScene(view.file);
            const existing = actions.get(view);
            if (existing && (!scene || !view.containerEl.contains(existing))) {
                existing.remove();
                actions.delete(view);
            }
            if (!scene || actions.has(view)) return;
            const action = view.addAction('clock', t('ui.sceneWhen.command'), () => {
                if (isScene(view.file)) openSceneWhen(plugin, view.file);
            });
            action.addClass('ert-scene-when-action');
            actions.set(view, action);
        });
        for (const [view, action] of actions) {
            if (!open.has(view)) { action.remove(); actions.delete(view); }
        }
    };
    const workspace = plugin.app.workspace;
    plugin.registerEvent(workspace.on('layout-change', refresh));
    plugin.registerEvent(workspace.on('active-leaf-change', refresh));
    plugin.registerEvent(workspace.on('file-open', refresh));
    plugin.registerEvent(plugin.app.metadataCache.on('changed', refresh));
    workspace.onLayoutReady(refresh);
    plugin.register(() => {
        running = false;
        for (const action of actions.values()) action.remove();
        actions.clear();
    });
}
