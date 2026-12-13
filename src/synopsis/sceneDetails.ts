import type { TimelineItem } from '../types';
import type { RadialTimelineSettings } from '../types/settings';
import { formatHoverMetadataValue, readFrontmatterFieldValue, hoverMetadataRows } from '../utils/hoverMetadata';
import { sceneClockPlace, zoneCity } from '../utils/sceneClockLabel';
import { showsHomeClock } from '../utils/sceneClock';
import { momentToWallClock, type WallClock } from '../utils/timeZones';
import { parseWhenClock } from '../utils/date';
import { formatSceneWhen, formatTableWhen, whenTextHasClock, whenTextNamesDay } from '../utils/whenFormat';
import { convertFromEarth, planetaryWeekdayToken, type getActivePlanetaryProfile } from '../utils/planetaryTime';
import { escapeRegExp } from '../utils/regex';
import { t } from '../i18n';

export interface DetailField {
    id: string;
    text: string;
    searchable: boolean;
    raw?: unknown;
    label?: string;
    icon?: string;
    numericDate?: string;
    clock?: { place: string; date: string; time: string };
}

/** Keep authored precision and wall time when showing an End or Due property. */
export function formatSceneDetailDate(raw: string, withYear: boolean): string {
    if (!whenTextNamesDay(raw)) return raw;
    const wall = parseWhenClock(raw);
    if (!wall) return raw;
    return formatTableWhen(wall, whenTextHasClock(raw), withYear || wall.year !== new Date().getFullYear());
}

export function sceneClocks(scene: TimelineItem): DetailField[] {
    const { clock, when } = scene;
    if (!(when instanceof Date) || !Number.isFinite(when.getTime())) return [];
    const hasTime = scene.whenHasClock ?? true;
    const raw = readFrontmatterFieldValue(scene.rawFrontmatter, 'When');
    const partial = !hasTime && typeof raw === 'string' && raw.trim() && !whenTextNamesDay(raw);
    function clockRow(id: string, date: Date, place: string, wall?: WallClock): DetailField {
        const label = partial ? String(raw).trim() : formatSceneWhen(wall ?? date, hasTime);
        const [day, time = ''] = label.split(' @ ');
        return {
            clock: { place, date: day, time },
            id, text: place ? label + ' · ' + place : label,
            searchable: true, numericDate: partial ? undefined : date.toLocaleDateString()
        };
    }
    const rows = [clockRow('when', clock?.away ? clock.local : when, sceneClockPlace(scene), clock?.localWall)];
    if (clock && hasTime && showsHomeClock(clock)) rows.push(clockRow('home', when, zoneCity(clock.home), momentToWallClock(clock.moment, clock.home)));
    return rows;
}

/**
 * The scene's moment on the active planet: the planet's name, then a date
 * anyone can read. A calendar without month names spells out month and day.
 */
export function planetaryParts(scene: TimelineItem, profile: ReturnType<typeof getActivePlanetaryProfile>) {
    if (!profile || !scene.when) return;
    const earth = scene.moment !== undefined && Number.isFinite(scene.moment) ? new Date(scene.moment) : scene.when;
    const c = convertFromEarth(earth, profile);
    if (!c) return;
    const pad = (n: number) => String(n).padStart(2, '0');
    const month = profile.monthNames?.[c.localMonthIndex]?.trim();
    const weekday = planetaryWeekdayToken(profile, c.localWeekdayIndex);
    const day = month ? `${month} ${c.localDayOfMonth}`
        : t('ui.sceneDetails.planetMonthDay', { month: c.localMonthIndex + 1, day: c.localDayOfMonth });
    const year = [profile.epochLabel?.trim(), t('ui.sceneDetails.planetYear', { year: c.localYear })].filter(Boolean).join(' ');
    return {
        label: profile.label?.trim() || t('ui.sceneDetails.planet'),
        date: t('ui.sceneDetails.planetDate', { year, date: weekday ? `${weekday} ${day}` : day, time: `${pad(c.localHours)}:${pad(c.localMinutes)}` })
    };
}

/** The planet line as one searchable string. */
export function planetaryLineFor(scene: TimelineItem, profile: ReturnType<typeof getActivePlanetaryProfile>) {
    const parts = planetaryParts(scene, profile);
    if (parts) return `${parts.label} · ${parts.date}`;
}

/** One ordered set of full values. Only the passive preview may truncate them. */
export function sceneFields(scene: TimelineItem, settings: RadialTimelineSettings, planetaryLine?: string): DetailField[] {
    const rows: DetailField[] = [];
    function add(id: string, raw: unknown, searchable = true) {
        const text = formatHoverMetadataValue(raw);
        if (text) rows.push({ id, text, raw, searchable });
    }
    add('title', scene.title);
    rows.push(...sceneClocks(scene));
    add('planet', planetaryLine);
    add('duration', scene.Duration);
    add('book', scene['In This Book']);
    if (scene.itemType === 'Beat' || scene.itemType === 'Plot') add('purpose', scene.Purpose, false);
    // Backdrop ingest also exposes Context as the searchable synopsis.
    const sharedContext = scene.itemType === 'Backdrop' && scene.Context === scene.synopsis;
    if (scene.itemType === 'Backdrop' && !sharedContext) add('context', scene.Context, false);
    add('synopsis', scene.synopsis);
    add('subplot', scene.subplot);
    add('character', scene.Character);
    for (const { field, raw, text } of hoverMetadataRows(settings, scene)) {
        const key = field.key.toLowerCase().replace(/[\s_-]/g, '');
        if (key === 'when' && rows.some(row => row.id === 'when')) continue;
        if (/^(?:previous|current|next)sceneanalysis$/.test(key) || key === 'pendingedits') continue;
        const fieldId = key === 'inthisbook' ? 'book' : sharedContext && key === 'context' ? 'synopsis' : key;
        // Character ingest resolves aliases. A configured icon still belongs on the same cast row.
        const builtIn = rows.find(row => row.id === fieldId && (fieldId === 'character' || row.text === text));
        if (builtIn) {
            builtIn.icon = field.icon;
            builtIn.label = field.label;
            continue;
        }
        rows.push({ id: 'custom:' + field.key, label: field.label || field.key, icon: field.icon, raw, text,
            searchable: true });
    }
    return rows;
}

export function numericDateMatches(row: DetailField, phrase: string): boolean {
    const date = row.numericDate;
    return !!date && !!phrase && new RegExp(escapeRegExp(phrase) + (date.includes('/') ? '(?:/|$)' : ''), 'iu').test(date);
}
