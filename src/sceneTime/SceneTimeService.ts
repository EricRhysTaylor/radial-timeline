import { Component, MarkdownView, Notice, TFile, normalizePath } from 'obsidian';
import { chooseSceneZone, homeZoneOf, isZoneProblem, placeLinkTargets, TIME_ZONE_KEY, type PlaceZoneNote } from '../utils/sceneClock';
import { parseTimeZoneName } from '../utils/timeZones';
import { journeyClock, PlaceConflict, zoneAnchors, zoneChanges, zoneKey, zoneQuote, type ClockOrigin, type ZoneChange } from './journeyClock';
import { attachManualTimes, manualTimeKey, manualTimeQuote } from './manualTime';
import type RadialTimelinePlugin from '../main';
import { getActiveFrontmatterMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';
import { maskNonProse, resolveSceneTime, savedDecisionKey, scanSceneTime, type SceneTimeSnapshot, type TimeDecision } from './model';
import { t } from '../i18n';
import { closeCuePopover } from './SceneTimePopover';
import { lineKinds } from './timeStrip';
import type { ReaderMark } from '../timetable/readerRail';
import { bookRingColors } from '../timetable/canvasBookCards';
import { buildTableRow } from '../timetable/timetableModel';
import { getBookIdForPath } from '../utils/books';
import { bookSetup } from '../utils/bookSetup';
import { SUBPLOT_COLORS_CHANGED_EVENT, subplotColorOn, subplotColorValue, type SubplotColor } from '../renderer/utils/subplotColors';

const STORE_DIR = 'Radial Timeline/Scene Time';
const STORE_PATH = `${STORE_DIR}/decisions.json`;
/** Where a vault keeps its time marks; a sample story ships its own at the same place inside its archive. */
export const SCENE_TIME_STORE_PATH = STORE_PATH;
export interface SavedPlace {
    path: string;
    key: string;
    quote: string;
    name: string;
    zone: string;
    missing: boolean;
}
type LegacyVersion = 1 | 2;
type DecisionMap = Record<string, TimeDecision>;
/** Each scene's time marks, by the scene's path. */
export type SceneTimeMarks = Record<string, DecisionMap>;
/**
 * Version 4 adds the `clock` decision ("Clock reads 3pm"). Version 3 files
 * carry the same keys and load unchanged. A file is stamped 4 only while it
 * holds a clock decision, so a computer still on 8.6.0 (which reads 3) can
 * read every file without one. Version 5 is used only while the vault contains
 * explicit changes of place. Older readers reject it instead of silently
 * treating destination readings as departure time.
 */
interface TimeStore { schemaVersion: LegacyVersion | 3 | 4 | 5; scenes: Record<string, DecisionMap> }

/** Snapshots kept, least recently used dropped first: room for every scene of a long book in Writing Studio. */
export const SNAPSHOT_CACHE_SIZE = 600;

/**
 * The notes whose Scene time may have changed since the last notice, by path;
 * null when every note's may have (a Scene time setting changed).
 */
export type SceneTimeChange = ReadonlySet<string> | null;

export function sceneTimeTouches(change: SceneTimeChange, path: string): boolean {
    return change === null || change.has(path);
}

interface CachedSnapshot {
    source: string;
    stamp: string;
    snapshot: SceneTimeSnapshot;
    /** Each prose line's tick kind, read from `source` the first time a ruler asks. */
    kinds: Map<number, ReaderMark['kind']> | null;
}

function hasChanges(decisions: DecisionMap | undefined): boolean {
    return !!decisions && Object.values(decisions).some(item => item.action === 'zone');
}

function currentVersion(scenes: Record<string, DecisionMap>): 3 | 4 | 5 {
    if (Object.values(scenes).some(hasChanges)) return 5;
    return Object.values(scenes).some(decisions => Object.values(decisions).some(decision => decision.action === 'clock')) ? 4 : 3;
}

/**
 * `next` is `before` with this computer's change; `disk` is the file as it is
 * now, which another computer may have written through Obsidian Sync. Each
 * scene and key this computer changed takes its new value (or goes); every
 * other one stays as the file has it.
 */
function mergeChanges(before: TimeStore, next: TimeStore, disk: TimeStore): TimeStore {
    const scenes: Record<string, DecisionMap> = Object.fromEntries(
        Object.entries(disk.scenes).map(([path, decisions]) => [path, { ...decisions }]));
    for (const path of new Set([...Object.keys(before.scenes), ...Object.keys(next.scenes)])) {
        const was = before.scenes[path] ?? {}; // SAFE: a scene with no saved choices compares as an empty record
        const now = next.scenes[path];
        for (const key of new Set([...Object.keys(was), ...Object.keys(now ?? {})])) { // SAFE: a scene removed since the last save has no choices left
            const value = now?.[key];
            if (JSON.stringify(was[key]) === JSON.stringify(value)) continue;
            if (value) scenes[path] = { ...scenes[path], [key]: value };
            else if (scenes[path]) delete scenes[path][key];
        }
        // A scene goes once nothing is kept for it: this computer renamed it, or removed its last mark.
        if (scenes[path] && Object.keys(scenes[path]).length === 0) delete scenes[path];
    }
    return { schemaVersion: currentVersion(scenes), scenes };
}

/** Only unambiguous matches move. Preserve every detached legacy record with its source schema. */
function migrateDecisionKeys(source: string | null, decisions: DecisionMap, version: LegacyVersion): DecisionMap {
    const matches = new Map<string, string | null>();
    if (source !== null) {
        for (const cue of scanSceneTime(source).cues) {
            const oldKey = version === 1 ? JSON.stringify([cue.context, cue.contextOffset, cue.quote]) : cue.lineKey;
            if (oldKey) matches.set(oldKey, matches.has(oldKey) ? null : cue.key);
        }
    }
    const destinationCounts = new Map<string, number>();
    for (const key of Object.keys(decisions)) {
        const target = matches.get(key);
        if (target) destinationCounts.set(target, (destinationCounts.get(target) ?? 0) + 1); // SAFE: counter; a first destination counts from zero
    }
    return Object.fromEntries(Object.entries(decisions).map(([key, decision]) => {
        if (manualTimeQuote(key) !== null) return [key, decision];
        const target = matches.get(key);
        const canMove = target && destinationCounts.get(target) === 1
            && (target === key || !Object.prototype.hasOwnProperty.call(decisions, target));
        return [canMove ? target : JSON.stringify(['legacy', version, key]), decision];
    }));
}

export function parseTimeStore(raw: string): TimeStore {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || !('schemaVersion' in value) || (value.schemaVersion !== 1 && value.schemaVersion !== 2 && value.schemaVersion !== 3 && value.schemaVersion !== 4 && value.schemaVersion !== 5)
        || !('scenes' in value) || !value.scenes || typeof value.scenes !== 'object' || Array.isArray(value.scenes)) {
        throw new Error(t('sceneTime.errors.unsupportedFile'));
    }
    const scenes = value.scenes as Record<string, unknown>; // SAFE: non-array object validated above.
    for (const decisions of Object.values(scenes)) {
        if (!decisions || typeof decisions !== 'object' || Array.isArray(decisions)) throw new Error(t('sceneTime.errors.invalidDecisions'));
        const entries = decisions as Record<string, unknown>; // SAFE: non-array object validated above.
        for (const [key, decision] of Object.entries(entries)) {
            manualTimeQuote(key);
            if (zoneQuote(key) !== null) {
                if (value.schemaVersion !== 5 || !decision || typeof decision !== 'object'
                    || !('action' in decision) || decision.action !== 'zone' || !('minutes' in decision) || decision.minutes !== 0
                    || !('zone' in decision) || typeof decision.zone !== 'string' || !decision.zone.trim()
                    || !('name' in decision) || typeof decision.name !== 'string' || !decision.name.trim())
                    throw new Error(t('sceneTime.errors.invalidContribution'));
                continue;
            }
            if (!decision || typeof decision !== 'object' || !('action' in decision) || typeof decision.action !== 'string'
                || !['add', 'checkpoint', 'clock', 'exclude'].includes(decision.action) || !('minutes' in decision)
                || typeof decision.minutes !== 'number' || !Number.isFinite(decision.minutes) || decision.minutes < 0
                || (decision.action === 'clock' && (value.schemaVersion < 4 || decision.minutes >= 1440))) {
                throw new Error(t('sceneTime.errors.invalidContribution'));
            }
        }
    }
    return value as TimeStore; // SAFE: schema and every nested decision validated above.
}

export class SceneTimeService extends Component {
    /** The file as this computer last read or wrote it. */
    private data: TimeStore = { schemaVersion: 3, scenes: {} };
    /** By note path; a Map keeps insertion order, so the first key is the least recently used. */
    private cache = new Map<string, CachedSnapshot>();
    /** Each book's ring colors, by book id; read again after a note's properties change or a note is deleted or moved. */
    private ringColors = new Map<string, Promise<Map<string, SubplotColor>>>();
    /** Each changed note's properties as last seen, so a prose-only save keeps the ring colors. A deleted or moved note's entry goes. */
    private propertiesSeen = new Map<string, string>();
    private originNotes = new Set<string>();
    private listeners = new Set<(change: SceneTimeChange) => void>();
    /** Notes changed since the last notice; null once every note has. */
    private pending: Set<string> | null = new Set();
    private pendingWrite: Promise<void> = Promise.resolve();
    private timer: number | undefined;
    error: string | null = null;

    constructor(readonly plugin: RadialTimelinePlugin) { super(); }

    private async backupStore(raw: string, version: number): Promise<void> {
        const io = this.plugin.app.vault.adapter; // SAFE: preserve the original sidecar bytes before upgrading its schema.
        const base = `${STORE_DIR}/decisions.schema-${version}`;
        let path = `${base}.backup.json`;
        for (let suffix = 2; await io.exists(path); suffix++) {
            if (await io.read(path) === raw) return;
            path = `${base}.${suffix}.backup.json`;
        }
        await io.write(path, raw);
    }

    async initialize(): Promise<void> {
        try {
            const io = this.plugin.app.vault.adapter; // SAFE: JSON sidecar loads before the Vault index is ready.
            if (!(await io.exists(STORE_PATH))) return;
            const raw = await io.read(STORE_PATH);
            const stored = parseTimeStore(raw);
            if (stored.schemaVersion === 3 || stored.schemaVersion === 4 || stored.schemaVersion === 5) {
                this.data = stored;
                this.error = null;
                return;
            }
            const scenes = new Map<string, DecisionMap>();
            const unreadable: string[] = [];
            for (const [path, decisions] of Object.entries(stored.scenes)) {
                let source: string | null = null;
                try {
                    if (await io.exists(path)) source = await io.read(path);
                } catch (error) {
                    unreadable.push(`${path} (${error instanceof Error ? error.message : String(error)})`);
                }
                scenes.set(path, migrateDecisionKeys(source, decisions, stored.schemaVersion));
            }

            // Keep good decisions usable even when a scene read or the migration write fails.
            const migrated: TimeStore = { schemaVersion: 3, scenes: Object.fromEntries(scenes) };
            this.data = migrated;
            if (unreadable.length) throw new Error(unreadable.join(', '));

            // Retain the original, including any records that cannot be safely attached.
            await this.backupStore(raw, stored.schemaVersion);
            await io.process(STORE_PATH, current => {
                if (current !== raw) throw new Error(t('sceneTime.errors.storeChanged'));
                return JSON.stringify(migrated, null, 2);
            });
            this.error = null;
        } catch (error) {
            this.error = t('sceneTime.errors.loadFailed', { detail: error instanceof Error ? error.message : String(error) });
            new Notice(this.error);
        }
    }

    onload(): void {
        this.registerEvent(this.plugin.app.workspace.on('file-open', file => { if (file) this.scheduleRefresh(file.path); }));
        this.registerEvent(this.plugin.app.metadataCache.on('changed', (file, _data, cache) => {
            // Ring colors come from scenes' properties. An autosave of typed prose leaves them as they were, and
            // reading them again scans the whole book on the next keystroke (code review 2026-12-06).
            const properties = JSON.stringify(cache.frontmatter ?? null);
            if (this.propertiesSeen.get(file.path) !== properties) {
                // A referenced Place can supply the scene's departure clock.
                if (this.originNotes.has(file.path)) this.scheduleRefreshAll();
                this.propertiesSeen.set(file.path, properties);
                this.ringColors.clear();
            }
            this.scheduleRefresh(file.path);
        }));
        // A subplot's own color or the palette changed: every strip's current paragraph follows it.
        this.registerDomEvent(window, SUBPLOT_COLORS_CHANGED_EVENT, () => { this.ringColors.clear(); this.scheduleRefreshAll(); });
        // A note deleted, or moved into or out of a book's folder, changes that book's subplot scene counts,
        // and so its ring colors. Neither sends 'changed' for the old path (fresh review 2026-12-06). Strips already
        // open redraw only for their own note, so every strip is told to read its color again.
        this.registerEvent(this.plugin.app.vault.on('delete', file => {
            this.propertiesSeen.delete(file.path);
            this.originNotes.delete(file.path);
            this.ringColors.clear();
            this.scheduleRefreshAll();
        }));
        this.registerEvent(this.plugin.app.vault.on('rename', (file, oldPath) => {
            this.propertiesSeen.delete(oldPath);
            this.originNotes.delete(oldPath);
            this.ringColors.clear();
            this.scheduleRefreshAll();
            if (!(file instanceof TFile) || !oldPath.toLowerCase().endsWith('.md')) return;
            const newPath = file.path;
            // This device's copy may not have the marks yet: another device saved them, or a rename just before is still being written.
            let marked = !!this.data.scenes[oldPath];
            // 9.5.0 and earlier left an empty record when a scene's last mark was removed. It holds nothing, so the name is free.
            const hasMarks = (data: TimeStore, path: string) => Object.keys(data.scenes[path] ?? {}).length > 0; // SAFE: a scene with no record has no marks
            void this.write(data => {
                // Another device already made this move, or removed the marks.
                if (!hasMarks(data, oldPath)) return false;
                marked = true;
                if (hasMarks(data, newPath)) throw new Error(t('sceneTime.errors.renameConflict'));
                data.scenes[newPath] = data.scenes[oldPath];
                delete data.scenes[oldPath];
            }, undefined, undefined, true).catch(error => {
                // A file that can't be read matters only to a scene known to have marks.
                if (marked) new Notice(String(error));
            });
        }));
        this.register(() => { if (this.timer !== undefined) window.clearTimeout(this.timer); this.listeners.clear(); this.cache.clear(); });
        // A time mark's popover lives on document.body: it goes with the plugin.
        this.register(() => closeCuePopover());
    }

    metadata(file: TFile): Record<string, unknown> | null {
        const raw = this.plugin.app.metadataCache.getFileCache(file)?.frontmatter;
        if (!raw) return null;
        const metadata = normalizeFrontmatterKeys(raw, getActiveFrontmatterMappings(this.plugin.settings));
        return metadata.Class === 'Scene' ? metadata : null;
    }

    /**
     * What a scene's Scene time depends on besides its text: its When, its Duration and its saved decisions.
     * A view that drew a strip from the same text can skip redrawing it while this stays the same.
     */
    stamp(file: TFile): string | null {
        const metadata = this.metadata(file);
        return metadata ? this.stampOf(file, metadata) : null;
    }

    private stampOf(file: TFile, metadata: Record<string, unknown>): string {
        const origin = hasChanges(this.data.scenes[file.path]) ? this.clockOrigin(file, metadata) : null;
        return JSON.stringify([metadata.When ?? null, metadata.Duration ?? null, origin, this.data.scenes[file.path] ?? {}]); // SAFE: missing When, Duration or choices hash as null or empty so the key stays stable
    }

    /** Match the scene's own Time zone, linked Place and book precedence in Edit scene time. */
    clockOrigin(file: TFile, metadata = this.metadata(file)): ClockOrigin | null {
        if (!metadata) return null;
        const { settings } = this.plugin;
        const bookId = getBookIdForPath(settings.books, file.path);
        const homeTimeZone = settings.books?.find(book => book.id === bookId)?.homeTimeZone;
        const home = homeZoneOf(homeTimeZone, settings.planetaryProfiles);
        if (!home || home.kind === 'floating') return null;
        const places = this.linkedPlaces(file, metadata);
        const choice = chooseSceneZone({ sceneZone: metadata[TIME_ZONE_KEY], places, homeTimeZone, worlds: settings.planetaryProfiles });
        if (isZoneProblem(choice) || choice.world || choice.zone.kind === 'floating') return null;
        return { zone: choice.zone, home, placeName: choice.placeName };
    }

    linkedPlaces(file: TFile, metadata = this.metadata(file)): PlaceZoneNote[] {
        if (!metadata) return [];
        const { settings, app } = this.plugin;
        const places: PlaceZoneNote[] = [];
        for (const link of placeLinkTargets(metadata.Place)) {
            const note = app.metadataCache.getFirstLinkpathDest(link, file.path);
            if (!note) continue;
            this.originNotes.add(note.path);
            const raw = app.metadataCache.getFileCache(note)?.frontmatter;
            if (!raw) continue;
            const fm = normalizeFrontmatterKeys(raw, getActiveFrontmatterMappings(settings));
            const zone = fm[TIME_ZONE_KEY];
            if (fm.Class === 'Place' && typeof zone === 'string' && zone.trim())
                places.push({ path: note.path, name: note.basename, zoneText: zone.trim() });
        }
        return places;
    }

    /**
     * The scene's subplot color, as its book's timeline paints it, for the strip's current paragraph
     * (Eric, 2026-12-03: never the theme accent). A scene outside any book takes the main plot's color.
     */
    async sceneColor(file: TFile): Promise<string | null> {
        if (!this.metadata(file)) return null;
        const { settings } = this.plugin;
        const subplot = buildTableRow(file.path, file.basename, this.plugin.app.metadataCache.getFileCache(file)?.frontmatter, settings).subplots[0];
        const book = settings.books.find(profile => profile.id === getBookIdForPath(settings.books, file.path));
        const palette = bookSetup(settings, book?.id).subplotColors;
        if (!book) return subplotColorValue(subplotColorOn(new Map(), subplot), palette);
        let colors = this.ringColors.get(book.id);
        if (!colors) {
            const read = bookRingColors(this.plugin, book);
            this.ringColors.set(book.id, read);
            // A failed read must not stay cached: the next call reads the book again.
            void read.catch(() => { if (this.ringColors.get(book.id) === read) this.ringColors.delete(book.id); });
            colors = read;
        }
        return subplotColorValue(subplotColorOn(await colors, subplot), palette);
    }

    snapshot(file: TFile, source: string): SceneTimeSnapshot | null {
        return this.cached(file, source)?.snapshot ?? null;
    }

    /** Each prose line's tick kind (narration, dialogue, a break after a rule), read once per snapshot. */
    paragraphKinds(file: TFile, source: string): ReadonlyMap<number, ReaderMark['kind']> | null {
        const entry = this.cached(file, source);
        if (!entry) return null;
        entry.kinds ??= lineKinds(source, entry.snapshot.proseLines);
        return entry.kinds;
    }

    private cached(file: TFile, source: string): CachedSnapshot | null {
        const metadata = this.metadata(file);
        if (!metadata) return null;
        const stamp = this.stampOf(file, metadata);
        const hit = this.cache.get(file.path);
        this.cache.delete(file.path);
        if (hit && hit.source === source && hit.stamp === stamp) {
            this.cache.set(file.path, hit);
            return hit;
        }
        const decisions = this.data.scenes[file.path] || {};
        const scan = scanSceneTime(source);
        attachManualTimes(source, scan, decisions);
        const travel = hasChanges(decisions) ? {
            origin: this.clockOrigin(file, metadata),
            changes: zoneChanges(maskNonProse(source), decisions),
        } : undefined;
        const entry: CachedSnapshot = { source, stamp, snapshot: resolveSceneTime(scan, decisions, metadata.When, metadata.Duration, travel), kinds: null };
        const oldest = this.cache.keys().next();
        if (this.cache.size >= SNAPSHOT_CACHE_SIZE && !oldest.done) this.cache.delete(oldest.value);
        this.cache.set(file.path, entry);
        return entry;
    }

    detachedManualTimes(file: TFile, source: string): Array<{ key: string; quote: string; minutes: number }> {
        const decisions = this.data.scenes[file.path] || {};
        return attachManualTimes(source, scanSceneTime(source), decisions)
            .map(key => ({ key, quote: manualTimeQuote(key)!, minutes: decisions[key].minutes }));
    }

    /** `add`: this much time passes at the selection. `clock`: the clock reads `minutes` after midnight from the selection on. */
    async assignSelection(file: TFile, source: string, quote: string, minutes: number, action: 'add' | 'clock' = 'add'): Promise<void> {
        if (!this.metadata(file)) throw new Error(t('sceneTime.errors.selectProse'));
        if (!quote.trim() || /[\r\n]/.test(quote) || !Number.isFinite(minutes) || (action === 'add' ? minutes <= 0 : minutes < 0 || minutes >= 1440))
            throw new Error(t('sceneTime.errors.selectOneLine'));
        let current = await this.plugin.app.vault.cachedRead(file);
        this.plugin.app.workspace.iterateAllLeaves(leaf => {
            if (leaf.view instanceof MarkdownView && leaf.view.file === file) current = leaf.view.getViewData();
        });
        if (current !== source) throw new Error(t('sceneTime.errors.noteChanged'));
        const key = manualTimeKey(quote);
        await this.write(data => {
            const decisions = data.scenes[file.path] || {};
            const next = { ...decisions, [key]: { action, minutes } };
            if (attachManualTimes(source, scanSceneTime(source), next).includes(key))
                throw new Error(t('sceneTime.errors.notUnique'));
            data.scenes[file.path] = next;
        });
    }

    /**
     * A story added from the library brings its reviewed time marks, keyed by its scenes' new paths
     * (Eric, 2026-12-16). Its folder does not exist yet, so marks already saved under it belong to a
     * deleted copy of the same story: those this computer has read are cleared, and the story's own replace
     * them. Every other scene's marks stay as they are.
     */
    async addStoryMarks(folder: string, scenes: SceneTimeMarks): Promise<void> {
        const prefix = `${folder}/`;
        if (Object.keys(scenes).some(path => !path.startsWith(prefix))) throw new Error(`Time marks outside ${folder}`);
        const leftovers = Object.keys(this.data.scenes).some(path => path.startsWith(prefix));
        if (Object.keys(scenes).length === 0 && !leftovers) return;
        await this.write(data => {
            for (const path of Object.keys(data.scenes)) if (path.startsWith(prefix)) delete data.scenes[path];
            for (const [path, marks] of Object.entries(scenes)) data.scenes[path] = { ...marks };
        });
    }

    get hasSavedPlaces(): boolean {
        return Object.values(this.data.scenes).some(hasChanges);
    }

    /** Keep missing notes here too. They might return from the trash or sync. */
    savedPlaces(): SavedPlace[] {
        const rows: SavedPlace[] = [];
        for (const [path, decisions] of Object.entries(this.data.scenes)) {
            for (const [key, decision] of Object.entries(decisions)) {
                if (decision.action !== 'zone') continue;
                const quote = zoneQuote(key);
                if (!quote) continue;
                rows.push({ path, key, quote, name: decision.name, zone: decision.zone,
                    missing: !this.plugin.app.vault.getAbstractFileByPath(path) });
            }
        }
        return rows.sort((a, b) => Number(b.missing) - Number(a.missing) || a.path.localeCompare(b.path));
    }

    /** Explicit removal even without a current scene. Never clear a restored note's mark by mistake. */
    async removeSavedPlace(place: SavedPlace): Promise<void> {
        const { path, key } = place;
        const previous = this.data.scenes[path] || {};
        const checkFile = (): void => {
            const missing = !this.plugin.app.vault.getAbstractFileByPath(path);
            if (place.missing !== missing) throw new PlaceConflict();
        };
        await this.write(data => {
            checkFile();
            const saved = data.scenes[path]?.[key];
            if (saved?.action !== 'zone' || saved.zone !== place.zone || saved.name !== place.name || zoneQuote(key) !== place.quote)
                throw new PlaceConflict();
            delete data.scenes[path][key];
        }, disk => {
            this.verifyPlaces(disk, path, previous, [key]);
            checkFile();
        }, checkFile);
    }

    private verifyPlaces(disk: TimeStore, path: string, previous: DecisionMap, keys: (string | null | undefined)[]): void {
        for (const target of keys) {
            if (target && JSON.stringify(previous[target]) !== JSON.stringify(disk.scenes[path]?.[target])) {
                this.adoptStore(disk);
                throw new PlaceConflict();
            }
        }
    }

    /** Saves only to the time-mark file. A location is independent of the paragraph's other decisions. */
    async setPlace(file: TFile, source: string, old: ZoneChange | null, place: { quote: string; name: string; zone: string } | null): Promise<void> {
        const path = file.path;
        const key = place ? zoneKey(place.quote) : null;
        if (key) zoneQuote(key);
        const previous = this.data.scenes[path] || {};
        if (old && (previous[old.key]?.action !== 'zone' || zoneQuote(old.key) !== old.quote)) throw new PlaceConflict();
        if (place) {
            const issue = journeyClock(this.metadata(file)?.When, this.clockOrigin(file), []).journey.issue;
            if (issue) throw new Error(issue);
            if (!place.name.trim() || !parseTimeZoneName(place.zone)) throw new Error(t('sceneTime.travel.unknown'));
            if (zoneAnchors(maskNonProse(source)).get(place.quote) == null) throw new Error(t('sceneTime.errors.notUnique'));
        }
        let current = await this.plugin.app.vault.cachedRead(file);
        this.plugin.app.workspace.iterateAllLeaves(leaf => {
            if (leaf.view instanceof MarkdownView && leaf.view.file === file) current = leaf.view.getViewData();
        });
        if (source !== current || path !== file.path) throw new Error(t('sceneTime.errors.noteChanged'));
        await this.write(data => {
            const decisions = data.scenes[path] || {};
            if (file.path !== path || !this.metadata(file)) throw new Error(t('sceneTime.errors.noteChanged'));
            if (old) {
                const saved = decisions[old.key];
                if (saved?.action !== 'zone' || saved.zone !== old.zone || saved.name !== old.name) throw new PlaceConflict();
                delete decisions[old.key];
            }
            if (place && key) {
                if (decisions[key]) throw new Error(t('sceneTime.travel.taken'));
                decisions[key] = { action: 'zone', name: place.name.trim(), zone: place.zone, minutes: 0 };
            }
            data.scenes[path] = decisions;
        }, disk => this.verifyPlaces(disk, path, previous, [old?.key, key]));
    }

    async removeManualTime(file: TFile, key: string): Promise<void> {
        if (manualTimeQuote(key) === null) throw new Error(t('sceneTime.errors.notManual'));
        await this.write(data => { if (data.scenes[file.path]) delete data.scenes[file.path][key]; });
    }

    /** Called 160 ms after the last change, with every note changed since the last call. */
    subscribe(listener: (change: SceneTimeChange) => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    /** This note's text, properties or decisions changed. */
    scheduleRefresh(path: string): void {
        this.pending?.add(path);
        this.notifySoon();
    }

    /** A Scene time setting changed: every note's strip and badge follows it. */
    scheduleRefreshAll(): void {
        this.pending = null;
        this.notifySoon();
    }

    private notifySoon(): void {
        if (this.timer !== undefined) window.clearTimeout(this.timer);
        this.timer = window.setTimeout(() => {
            this.timer = undefined;
            const change = this.pending;
            this.pending = new Set();
            this.listeners.forEach(listener => listener(change));
        }, 160);
    }

    async decide(file: TFile, key: string, decision: TimeDecision | null): Promise<void> {
        let openSource: string | null = null;
        this.plugin.app.workspace.iterateAllLeaves(leaf => {
            if (leaf.view instanceof MarkdownView && leaf.view.file === file) openSource = leaf.view.getViewData();
        });
        const source = openSource !== null ? openSource : await this.plugin.app.vault.cachedRead(file);
        const cue = this.snapshot(file, source)?.cues.find(item => item.key === key);
        if (!cue || decision?.action === 'zone') throw new Error(t('sceneTime.errors.markerChanged'));
        if (decision && (!Number.isFinite(decision.minutes) || decision.minutes < 0 || (decision.action === 'clock' && decision.minutes >= 1440))) throw new Error(t('sceneTime.errors.nonNegative'));
        await this.write(data => {
            const decisions = data.scenes[file.path] || {};
            const savedKey = savedDecisionKey(cue, decisions);
            // A choice saved on a part of the phrase in 8.9.0 or earlier gives way to the new one.
            for (const alias of [key, cue.occurrenceKey, cue.paragraphKey, ...(cue.partKeys?.hours ?? []).map(part => part.key), cue.partKeys?.minutes]) { // SAFE: a cue with no hour parts adds no aliases
                if (alias && alias !== savedKey) delete decisions[alias];
            }
            if (decision) decisions[savedKey] = decision;
            else delete decisions[savedKey];
            data.scenes[file.path] = decisions;
        });
    }

    async confirmAll(file: TFile, keys: string[]): Promise<void> {
        let source = await this.plugin.app.vault.cachedRead(file);
        this.plugin.app.workspace.iterateAllLeaves(leaf => {
            if (leaf.view instanceof MarkdownView && leaf.view.file === file) source = leaf.view.getViewData();
        });
        const snapshot = this.snapshot(file, source);
        if (!snapshot) throw new Error(t('sceneTime.errors.notScene'));
        const cues = keys.map(key => snapshot.cues.find(cue => cue.key === key));
        if (cues.some(cue => !cue || cue.decision || cue.suggestedMinutes === null
            || (cue.kind !== 'advance' && cue.kind !== 'checkpoint'))) {
            throw new Error(t('sceneTime.errors.cuesChanged'));
        }
        await this.write(data => {
            const decisions = data.scenes[file.path] || {};
            if (cues.some(cue => cue && decisions[savedDecisionKey(cue, decisions)])) {
                throw new Error(t('sceneTime.errors.alreadyConfirmed'));
            }
            for (const cue of cues) {
                if (!cue || cue.suggestedMinutes === null) continue;
                decisions[cue.key] = { action: cue.kind === 'checkpoint' ? 'checkpoint' : 'add', minutes: cue.suggestedMinutes };
            }
            data.scenes[file.path] = decisions;
        });
    }

    /** Also called when a stale edit is refused. The next attempt should see the other device's decisions. */
    private adoptStore(store: TimeStore): void {
        const before = this.data;
        this.data = store;
        for (const path of new Set([...Object.keys(before.scenes), ...Object.keys(store.scenes)])) {
            if (JSON.stringify(before.scenes[path] ?? {}) !== JSON.stringify(store.scenes[path] ?? {})) this.scheduleRefresh(path); // SAFE: a scene with no saved choices compares as an empty record
        }
    }

    /**
     * `update` returns false when there is nothing to save. With `fromDisk` it starts from the file as it is now,
     * so a rename moves the marks another device saved, not this device's older copy of them. If that device saves
     * once more before the file is replaced, `update` runs again on what it wrote.
     */
    private write(update: (data: TimeStore) => boolean | void, verify?: (disk: TimeStore) => void, beforeReplace?: () => void, fromDisk = false): Promise<void> {
        const operation = this.pendingWrite.then(async () => {
            if (this.error) throw new Error(this.error);
            const io = this.plugin.app.vault.adapter; // SAFE: serialized JSON sidecar writes avoid file-index races; no note content is modified.
            // Read again before writing: another computer may have saved its decisions since.
            const raw = (await io.exists(STORE_PATH)) ? await io.read(STORE_PATH) : null;
            const disk = raw !== null ? parseTimeStore(raw) : { schemaVersion: 3 as const, scenes: {} };
            if (disk.schemaVersion !== 3 && disk.schemaVersion !== 4 && disk.schemaVersion !== 5) throw new Error(t('sceneTime.errors.unsupportedFile'));
            if (fromDisk) this.adoptStore(disk);
            const next = parseTimeStore(JSON.stringify(this.data));
            if (update(next) === false) return;
            verify?.(disk);
            let merged = mergeChanges(this.data, next, disk);
            const root = normalizePath('Radial Timeline');
            if (!(await io.exists(root))) await io.mkdir(root);
            if (!(await io.exists(STORE_DIR))) await io.mkdir(STORE_DIR);
            const serialized = JSON.stringify(merged, null, 2);
            if (merged.schemaVersion === 5) parseTimeStore(serialized);
            if (raw !== null && (fromDisk || merged.schemaVersion === 5 || disk.schemaVersion === 5)) {
                if (merged.schemaVersion === 5 && disk.schemaVersion !== 5) await this.backupStore(raw, disk.schemaVersion);
                await io.process(STORE_PATH, current => {
                    if (current !== raw) {
                        const latest = parseTimeStore(current);
                        if (latest.schemaVersion === 3 || latest.schemaVersion === 4 || latest.schemaVersion === 5) {
                            verify?.(latest);
                            this.adoptStore(latest);
                            if (fromDisk) {
                                const again = parseTimeStore(current);
                                const changed = update(again) !== false;
                                merged = changed ? mergeChanges(latest, again, latest) : latest;
                                return changed ? JSON.stringify(merged, null, 2) : current;
                            }
                        }
                        throw new Error(t('sceneTime.errors.storeChanged'));
                    }
                    beforeReplace?.();
                    return serialized;
                });
            } else await io.write(STORE_PATH, serialized);
            this.adoptStore(merged);
        });
        // The caller receives the failure; release the queue so a later explicit retry can run.
        this.pendingWrite = operation.catch(() => {}); // SAFE: failure is returned to the caller for a visible Notice.
        return operation;
    }
}
