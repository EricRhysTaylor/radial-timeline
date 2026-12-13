import type { TimelineItem } from '../types';
import type { NarrationMode, PovMarkerLabel } from '../types/settings';
import { resolveScenePov } from '../utils/pov';
import { stripWikiLinks } from '../utils/text';

export interface ScenePerson {
    name: string;
    display: string;
    marker?: PovMarkerLabel;
    target?: string;
}

/** Partition the same saved entries that narration marks. A comma inside a name is not a new person. */
export function scenePeople(scene: Pick<TimelineItem, 'Character' | 'pov'>, narrationMode: NarrationMode | undefined,
    raw: unknown, matched: boolean) {
    const { syntheticEntries, characterMarkers } = resolveScenePov(scene, { narrationMode });
    const pov: ScenePerson[] = syntheticEntries.map(({ text, label }) => ({ name: text, display: text, marker: label }));
    const cast: ScenePerson[] = [];
    const markers = new Map(characterMarkers.map(({ index, label }) => [index, label]));
    const source: unknown[] = Array.isArray(raw) ? raw : [raw];
    const seen = new Set<string>();
    for (const [index, entry] of (scene.Character ?? []).entries()) {
        if (typeof entry !== 'string') continue;
        const name = stripWikiLinks(entry);
        if (!name) continue;
        const saved = source[index];
        const link = typeof saved === 'string' && stripWikiLinks(saved) === name ? saved : entry;
        const target = /^\[\[([^\]|]+)(?:\|[^\]]+)?\]\]$/.exec(link.trim())?.[1];
        const key = target ?? name;
        if (seen.has(key)) continue;
        seen.add(key);
        const marker = markers.get(index);
        (marker ? pov : cast).push({ name, display: name, marker, target });
    }

    // Keep full names for short lists, search results, titles and ambiguous first names.
    if (!matched && cast.length >= 3) {
        const first = (name: string) => name.split(/\s+/, 1)[0];
        const starts = [...pov, ...cast].map(person => first(person.name).toLowerCase());
        for (const person of cast) {
            const word = first(person.name);
            if (/[.,]/.test(person.name) || /^(?:mr|mrs|ms|miss|dr|prof|sir|lady|lord|captain|colonel|the)$/i.test(word)) continue;
            if (starts.indexOf(word.toLowerCase()) === starts.lastIndexOf(word.toLowerCase())) person.display = word;
        }
    }
    return { pov, cast };
}
