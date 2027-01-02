import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { formatWhenForYaml } from '../utils/date';
import { homeClockForFolder, placeZoneNotes, readNoteTiming, type NoteTiming } from '../utils/sceneTiming';
import { zoneName } from '../utils/timeZones';
import { sha256Hex } from '../utils/sha256';
import { draftHome } from '../oneDrop/draftTiming';

export interface ClockRow { title: string; path: string; frontmatter: Record<string, unknown> }
export interface Impact { text: string; stamp: string; warning: boolean }
export const reviewText = (key: string, vars?: Record<string, number | string>) => t('ui.reviewTools.' + key, vars);

/** Resolve the proposed scene and its nearest dated neighbours on the timeline's own clocks. */
export function clockImpact(plugin: RadialTimelinePlugin, folder: string, rows: ClockRow[], index: number,
    next: Record<string, unknown>, draft = false): Impact {
    const home = draft ? draftHome(plugin, folder) : homeClockForFolder(plugin.settings, folder);
    const read = (row: ClockRow) => readNoteTiming(row.frontmatter,
        placeZoneNotes(plugin.app, plugin.settings, row, row.frontmatter), home);
    const before = read(rows[index]);
    const after = read({ ...rows[index], frontmatter: next });
    const named = (value: NoteTiming) => value.readsOn && zoneName(value.readsOn.zone);
    const zone = (value: NoteTiming) => named(value) || reviewText('unknown');
    const time = (value: NoteTiming) => value.when ? formatWhenForYaml(value.when) : t('ui.savedReview.noDate');
    const compare = (show: typeof time) => show(before) === show(after) ? show(after) : show(before) + ' → ' + show(after);
    // Without a Home time zone, name a clock only when the scene's place has one.
    const clocks = home.text ? [reviewText('clock', { change: compare(zone), time: compare(time), home: home.text })]
        : named(before) || named(after) ? [reviewText('sceneClock', { change: compare(zone) })] : [];
    const lines: string[] = [];
    const evidence: unknown[] = [home.text, before, after];
    const moment = after.clock?.moment;
    if (after.problem || (next.When && !after.when)) lines.push(reviewText('checkClock'));
    if (moment !== undefined) for (const step of [-1, 1]) {
        for (let i = index + step; rows[i]; i += step) {
            const other = read(rows[i]).clock?.moment;
            if (other === undefined) continue;
            // A neighbouring selection can fill a gap without changing the preview.
            // A new or changed conflict always requires another look.
            if (step * (other - moment) < 0) {
                evidence.push([step, rows[i].path, other]);
                lines.push(reviewText(step < 0 ? 'earlier' : 'later', { scene: rows[i].title }));
            }
            break;
        }
    }
    return { stamp: sha256Hex(JSON.stringify(evidence)), warning: lines.length > 0, text: [...clocks, ...lines].join(' · ') };
}
