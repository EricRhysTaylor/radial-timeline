/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/*
 * The Scene time popover (time zones, phase 1, mockup 1): a scene's date, time
 * and where it happens, the same moment around the book on a world map, and
 * Save, which writes When and Time zone into the scene's properties (a write
 * Eric approved on 2026-12-11). A scene on another world keeps an Earth-date When,
 * and the window shows that world's clock too.
 *
 * Design: Command Center/Agent Runs/2026-12-11 Time zones and worlds - design.md.
 */

import { AbstractInputSuggest, ButtonComponent, MarkdownView, Modal, Notice, TFile, type App } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import type { TimelineItem } from '../types';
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
import { resolveWorldZone, worldClockLine, type WorldClock } from '../utils/worldClock';
import { placeNotePlaces, searchZonePlaces, zoneSummary, type ZonePlace } from '../utils/zonePlaces';
import { globeOutlinePath, MAP_HEIGHT, MAP_WIDTH, nightPath, projectPoint, worldLandPath, zoneCoordinates } from '../utils/worldMap';
import { formatUpdateWhen, writeFrontmatterUpdates } from '../timelineRepair/frontmatterWriter';
import { setAccessibleLabel } from '../utils/domTooltip';
import type { FrontmatterUpdate } from '../timelineRepair/types';
import { getActiveFrontmatterMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';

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
    /** The world zone the scene happens in. Its Date and Time stay Earth time, read on `zone`. */
    private world: WorldClock | undefined;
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
    private closed = false;

    private dateInput!: HTMLInputElement;
    private timeInput!: HTMLInputElement;
    private whereInput!: HTMLInputElement;
    private dateHintEl!: HTMLElement;
    private zoneLineEl!: HTMLElement;
    private mapEl!: HTMLElement;
    private saveButton!: ButtonComponent;

    constructor(private plugin: RadialTimelinePlugin, private file: TFile) {
        super(plugin.app);
    }

    onOpen(): void {
        const { contentEl, modalEl } = this;
        modalEl.addClass('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-scene-when');
        contentEl.addClass('ert-modal-container', 'ert-stack');
        const header = contentEl.createDiv({ cls: 'ert-modal-header' });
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
        const { openBookDetails } = await import('../settings/sections/BookDetailsModal');
        const book = this.plugin.settings.books.find(item => item.id === this.bookId);
        if (!book || this.closed) return;
        openBookDetails(this.plugin, book, () => {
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

    private render(): void {
        if (this.closed) return;
        const { contentEl } = this;
        contentEl.querySelector('.ert-scene-when__loading')?.remove();
        const form = contentEl.createDiv({ cls: 'ert-scene-when__form' });

        const wall = this.originalWhen ? parseWhenClock(this.originalWhen) : null;
        const row = form.createDiv({ cls: 'ert-scene-when__row' });
        const dateLabel = row.createEl('label', { cls: 'ert-scene-when__field ert-scene-when__field--date', text: t('ui.sceneWhen.date') });
        this.dateInput = dateLabel.createEl('input', { type: 'text', cls: 'ert-input', attr: { placeholder: 'YYYY-MM-DD' } });
        this.dateInput.value = dateFieldText(this.originalWhen, wall);
        const timeLabel = row.createEl('label', { cls: 'ert-scene-when__field ert-scene-when__field--time', text: t('ui.sceneWhen.time') });
        this.timeInput = timeLabel.createEl('input', { type: 'text', cls: 'ert-input', attr: { placeholder: t('ui.sceneWhen.timePlaceholder') } });
        this.timeInput.value = wall && this.originalWhen && whenTextHasClock(this.originalWhen) ? timeFieldText(wall) : '';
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
        this.update();
        this.dateInput.focus();
    }

    /** What Where shows for the zone in use: its Place note or city; empty for no zone. */
    private whereLabel(): string {
        if (this.world) return this.zonePlaceName ?? `${this.world.world} / ${this.world.zone}`; // SAFE: a world zone not from a Place note is named as written
        return this.zone.kind === 'floating' ? '' : this.zonePlaceName ?? zoneCity(this.zone);
    }

    /** The clock reading the fields say, or why they can't be read. */
    private readFields(): { wall: WallClock; hasTime: boolean } | { error: string } {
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
        const partial = partialWhenToPreserve(this.dateInput.value, fields.hasTime);
        this.dateHintEl.setText(partial ?? (local ? formatStoryDate(local, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : ''));
        const moment = wallClockToMoment(fields.wall, this.zone);

        this.zoneLineEl.empty();
        const unresolvedClock = !this.whereInput.value.trim() ? this.fallbackProblem : null;
        if (unresolvedClock) this.saveButton.setDisabled(true);
        const problem = unresolvedClock ?? this.zoneProblem;
        if (problem && !this.whereInput.value.trim()) {
            // A world problem's message already says where to fix it.
            const hint = isWorldProblem(problem) ? ''
                : problem.source === 'place' ? t('ui.sceneWhen.zoneProblemPlaceHint') : t('ui.sceneWhen.zoneProblemHint');
            this.zoneLineEl.createDiv({ cls: 'ert-scene-when__zone-problem', text: hint ? `${zoneProblemMessage(problem)} ${hint}` : zoneProblemMessage(problem) });
        }
        if (this.world) {
            // Both clocks: the world's, in the scene's zone, then the Earth clock the When is written on.
            const line = worldClockLine(moment, this.world, this.plugin.settings.planetaryProfiles);
            if (line) this.zoneLineEl.createDiv({ cls: 'ert-scene-when__world', text: line });
            this.zoneLineEl.createDiv({ cls: 'ert-scene-when__zone-note', text: this.zone.kind === 'floating'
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

    /** The same moment around the book. Shown once the book uses more than one place. */
    private renderMap(moment: number): void {
        this.mapEl.empty();
        const places = bookPlaces(this.scenes, this.home, this.placeNotes);
        if (this.zone.kind !== 'floating' && !places.some(place => sameZone(place.zone, this.zone))) {
            places.push({ name: this.zonePlaceName ?? zoneCity(this.zone), zone: this.zone, home: false });
        }
        if (places.length < 2) return;

        this.mapEl.createDiv({ cls: 'ert-scene-when__map-title', text: t('ui.sceneWhen.mapTitle') });
        const locale = getFormattingLocale();
        const clocks = places.map(place => {
            const wall = momentToWallClock(moment, place.zone);
            const date = new Date(wallClockAsUtc(wall));
            const clock = `${date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })} ${date.toLocaleDateString(locale, { weekday: 'short', timeZone: 'UTC', calendar: 'gregory' })}`;
            return { place, clock, point: zoneCoordinates(place.zone) };
        });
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
        clocks.forEach((item, index) => {
            if (!item.point) return;
            const [x, y] = projectPoint(item.point.lon, item.point.lat);
            const cls = ['ert-scene-when__pin', item.place.home ? 'is-home' : 'is-away'];
            if (sameZone(item.place.zone, this.zone)) cls.push('is-current');
            const above = y < 68 ? false : y > MAP_HEIGHT - 68 ? true : index % 2 === 0;
            const anchor = x > MAP_WIDTH * 0.8 ? 'end' : x < MAP_WIDTH * 0.2 ? 'start' : 'middle';
            const labelY = Math.max(24, Math.min(MAP_HEIGHT - 28, above ? y - 38 : y + 30));
            const group = svg.createSvg('g', { cls });
            group.createSvg('text', { cls: 'ert-scene-when__pin-name', attr: { x: String(x), y: String(labelY), 'text-anchor': anchor } }).textContent = item.place.name;
            group.createSvg('text', { cls: 'ert-scene-when__pin-clock', attr: { x: String(x), y: String(labelY + 22), 'text-anchor': anchor } }).textContent = item.clock;
            group.createSvg('circle', { attr: { cx: String(x), cy: String(y), r: item.place.home ? '9' : '8' } });
        });
        this.mapEl.createDiv({ cls: 'ert-scene-when__map-note', text: t('ui.sceneWhen.mapNote') });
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
        const whenRaw = partialWhenToPreserve(this.dateInput.value, fields.hasTime);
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
        const result = await writeFrontmatterUpdates(this.app, [update], { logTool: 'scene-time', mappings: this.mappings });
        if (this.closed) return;
        if (result.conflicts.length > 0) {
            new Notice(t('ui.sceneWhen.changedSinceOpened'));
            this.saveButton.setDisabled(false);
            return;
        }
        if (result.success === 0) {
            new Notice(t('ui.sceneWhen.saveFailed', { detail: result.errors[0]?.error ?? '' }));
            this.saveButton.setDisabled(false);
            return;
        }
        new Notice(`${this.file.basename} → ${formatUpdateWhen(update)}${timeZone ? ` · ${timeZone}` : ''}`, 2500);
        this.close();
    }
}

/** Open the Scene time popover for a scene note. */
export function openSceneWhen(plugin: RadialTimelinePlugin, file: TFile): void {
    new SceneWhenModal(plugin, file).open();
}

/**
 * Where Scene time opens: a command for the active scene, and a clock in each scene
 * note's title bar. The Writing Studio adds its own Edit scene time button.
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
