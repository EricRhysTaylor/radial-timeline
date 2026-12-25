import { wheelDetail } from '../renderer/utils/wheelPixels';
import { subplotColorCss, type SubplotColor } from '../renderer/utils/subplotColors';
import type { Note } from './DesignerStore';
import type { Appearance, AppearanceRole, DesignerCharacter, Entry } from './designerIndex';

export const characterColors = {
    pov: 'var(--color-purple)',
    cast: 'var(--ert-wheel-cast)',
    first: 'var(--color-purple)',
    second: 'var(--color-blue)',
    together: 'var(--color-yellow)'
};
export type CharacterRole = keyof typeof characterColors;
export type WheelRole = AppearanceRole | 'match' | CharacterRole;
const castColors: Partial<Record<WheelRole, string>> = characterColors;
export interface WheelFocus {
    title: string;
    hits: Map<Note, WheelRole>;
    color?: string;
    marker?: Entry;
}

export interface CharacterFocus extends WheelFocus {
    first: DesignerCharacter;
    second?: DesignerCharacter;
}

export function characterFocus(first: DesignerCharacter, second?: DesignerCharacter): CharacterFocus {
    const hits = new Map<Note, WheelRole>();
    for (const note of first.notes) {
        hits.set(note, second ? 'first' : first.pov.has(note) ? 'pov' : 'cast');
    }
    if (second) {
        for (const note of second.notes) hits.set(note, first.notes.has(note) ? 'together' : 'second');
    }
    const title = second ? first.name + ' + ' + second.name : first.name;
    return { title, first, second, hits };
}

/** Use the same resolved notes as Saga. Never infer a payoff or invent a slot for a missing setup. */
export function threadFocus(entry: Entry, appearances: Appearance[], palette: ReadonlyMap<string, SubplotColor>): WheelFocus {
    const hits = new Map<Note, WheelRole>();
    if (entry.plot) {
        const assigned = palette.get(entry.plot);
        for (const note of entry.targets) hits.set(note, 'match');
        return { title: entry.title, hits, color: assigned && subplotColorCss(assigned) };
    }
    for (const { note, role } of appearances) {
        if (note.kind !== 'Marker') hits.set(note, role);
    }
    return { title: entry.title, hits, marker: entry.marker ? entry : undefined };
}

export function focusColors(entries: Note[], focus: WheelFocus) {
    return entries.map(note => {
        const role = focus.hits.get(note);
        if (!role) return 'var(--ert-wheel-muted)';
        if (castColors[role]) return castColors[role];
        if (role === 'match') return focus.color ?? 'var(--text-accent)';
        if (role === 'setup' || role === 'echo' || role === 'payoff') return 'var(--ert-wheel-' + role + ')';
        return 'var(--text-normal)';
    });
}

/** At the middle of the thumbnail ring, the radius is 43% of its width.
 * Restore the manuscript gradually as each entry approaches six pixels. */
export function wheelLocator(width: number, count: number) {
    const radius = width * 0.43;
    const pitch = radius * 2 * Math.PI / count;
    return {
        degrees: 5 * 180 / (Math.PI * radius),
        opacity: 1 - wheelDetail(pitch, 1, 6),
    };
}

/** Clockwise from twelve, matching the conic gradient. Offsets are relative to the center. */
export function wheelIndex(x: number, y: number, count: number): number {
    const turn = Math.atan2(x, -y) / (2 * Math.PI);
    // A tiny negative turn rounds up to exactly 1 turn; keep it on the last slice.
    return Math.min(count - 1, Math.floor((turn < 0 ? turn + 1 : turn) * count));
}

/** Both views keep equal shares. Selection colors only affect the manuscript view. */
export function bookWheel(plots: readonly (string | undefined)[], palette: ReadonlyMap<string, SubplotColor>, highlights?: readonly string[]) {
    const counts = new Map<string | undefined, number>();
    const section = (plot: string | undefined, start: number, end: number, highlight?: string) => {
        const assigned = plot && palette.get(plot);
        const color = assigned ? subplotColorCss(assigned) : 'var(--text-muted)';
        return (highlight ?? color) + ' ' + start * 360 / plots.length + 'deg ' + end * 360 / plots.length + 'deg';
    };
    const slices = plots.map((plot, i) => {
        const key = plot && palette.has(plot) ? plot : undefined;
        counts.set(key, (counts.get(key) ?? 0) + 1);
        return section(key, i, i + 1, highlights?.[i]);
    });

    // Keep the preview and its key in the same order across books, with unassigned sketches last.
    const shares: { plot: string | undefined; count: number }[] = [];
    const sections: string[] = [];
    let end = 0;
    for (const plot of [...palette.keys(), undefined]) {
        const count = counts.get(plot);
        if (!count) continue;
        shares.push({ plot, count });
        sections.push(section(plot, end, end + count));
        end += count;
    }
    const fill = (parts: string[]) => parts.length ? 'conic-gradient(' + parts.join(',') + ')' : '';
    return { manuscript: fill(slices), summary: fill(sections), shares };
}
