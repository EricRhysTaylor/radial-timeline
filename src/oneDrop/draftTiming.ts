import type RadialTimelinePlugin from '../main';
import { authorKeyFromMappings, canonicalizeFrontmatterKey, getActiveFrontmatterMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';
import { formatWhenDate, parseDuration, toRawWhenValue } from '../utils/date';
import { homeClockForFolder, placeZoneNotes, readNoteTiming, type NoteTiming } from '../utils/sceneTiming';
import { thisComputerZoneName } from '../utils/timeZones';
import { findWrittenDates } from '../timelineAudit/AuditPipeline';
import { scanSceneTime } from '../sceneTime/model';
import { flattenScenes, type ManuscriptModel } from '../onboarding/adapters/manuscriptModel';
import type { DraftBook, ImportEdits } from './importDraft';

export type TimeField = 'When' | 'Duration';
export interface DraftTiming extends NoteTiming {
    When: string;
    Duration: string;
    keys: Record<TimeField, string | null>;
    invalid: boolean;
    earlierThan?: string;
}

/** Compare each included passage by position. Identical passages at different positions are valid. */
export function draftMatches(model: ManuscriptModel, edits: ImportEdits, book: DraftBook): boolean {
    const input = flattenScenes(model);
    const included = new Set(input.map((_, id) => id));
    for (const id of edits.leftOut) if (!included.delete(id)) return false;
    return included.size > 0 && book.proposals.length === included.size && book.scenes.length === included.size &&
        book.scenes.every(({ id }, i) => included.delete(id) && input[id].sourceRef === book.proposals[i].sourceRef && input[id].rawText === book.proposals[i].body);
}

export function draftTimings(plugin: RadialTimelinePlugin, book: DraftBook, destination: string): DraftTiming[] {
    const mappings = getActiveFrontmatterMappings(plugin.settings);
    const home = draftHome(plugin, destination);
    return readTimings(plugin, book, destination, home, mappings);
}

export function draftHome(plugin: RadialTimelinePlugin, destination: string) {
    const home = homeClockForFolder({
        planetaryProfiles: plugin.settings.planetaryProfiles,
        books: [{ id: 'import', sourceFolder: destination, title: '', homeTimeZone: thisComputerZoneName() }]
    }, destination);
    home.draft = true;
    return home;
}

function readTimings(plugin: RadialTimelinePlugin, book: DraftBook, destination: string, home: ReturnType<typeof draftHome>,
    mappings: ReturnType<typeof getActiveFrontmatterMappings>): DraftTiming[] {
    let prior: { moment: number; title: string } | undefined;
    return book.proposals.map((scene, index) => {
        const fields = scene.frontmatter ?? {}; // SAFE: a scene with no metadata is undated
        const key = (name: TimeField): string | null => {
            const keys = Object.keys(fields).filter(k => canonicalizeFrontmatterKey(k, mappings) === name);
            const chosen = keys[0] ?? authorKeyFromMappings(name, mappings);
            if (keys.length > 1 || canonicalizeFrontmatterKey(chosen, mappings) !== name ||
                (fields[chosen] != null && typeof fields[chosen] !== 'string')) return null;
            return chosen;
        };
        const keys = { When: key('When'), Duration: key('Duration') };
        const fm = normalizeFrontmatterKeys(fields, mappings);
        const When = toRawWhenValue(fm.When) ?? '';
        const Duration = typeof fm.Duration === 'string' ? fm.Duration.trim() : '';
        const places = placeZoneNotes(plugin.app, plugin.settings, { path: destination + '/' + index + '.md' }, fm);
        const timing = readNoteTiming(fm, places, home);
        const invalid = !!(timing.problem || !keys.When || !keys.Duration || (When && !timing.when) ||
            (Duration && !parseDuration(Duration)));
        const moment = timing.clock?.moment;
        const earlierThan = prior && moment !== undefined && moment < prior.moment ? prior.title : undefined;
        if (moment !== undefined) prior = { moment, title: (index + 1) + ' ' + scene.title };
        return { ...timing, When, Duration, keys, invalid, earlierThan };
    });
}

/** Scan only when the writer asks. Never turn a gap between scenes into an elapsed time. */
export function timeEvidence(body: string) {
    const dates = findWrittenDates(body, 'body', true);
    const days = new Set(dates.map(date => formatWhenDate(date.when)));
    const cues = scanSceneTime(body).cues.filter(item => !item.dialogue);
    const measured = cues.filter(item => /^(?:lasts?|lasted|took|takes?)\s/i.test(item.quote));
    const cue = measured.length === 1 ? measured[0] : cues[0];
    const relative = /\b(?:one|two|three|four|five|six|seven|\d+)\s+(?:mornings?|evenings?|days?|nights?)\s+later\b/i.exec(body);
    const gap = /\b(?:later|after|next|following|before)\b/i;
    const duration = cue && measured.length === 1 && cue.suggestedMinutes && cue.suggestedMinutes > 0 && !gap.test(cue.context)
        ? cue.suggestedMinutes % 60 === 0 ? cue.suggestedMinutes / 60 + ' h' : cue.suggestedMinutes + ' min' : undefined;
    return {
        date: days.size === 1 ? [...days][0] : undefined,
        passage: dates[0]?.snippet,
        duration,
        clue: relative?.[0] ?? cue?.quote
    };
}
