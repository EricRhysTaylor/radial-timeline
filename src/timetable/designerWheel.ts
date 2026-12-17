import { subplotColorCss, type SubplotColor } from '../renderer/utils/subplotColors';

/** Clockwise from twelve, matching the conic gradient. Offsets are relative to the center. */
export function wheelIndex(x: number, y: number, count: number): number {
    const turn = Math.atan2(x, -y) / (2 * Math.PI);
    return Math.floor((turn < 0 ? turn + 1 : turn) * count);
}

/** Both views use one equal share per scene or sketch, colored by its first subplot. */
export function bookWheel(plots: readonly (string | undefined)[], palette: ReadonlyMap<string, SubplotColor>) {
    const counts = new Map<string | undefined, number>();
    const section = (plot: string | undefined, start: number, end: number) => {
        const assigned = plot && palette.get(plot);
        const color = assigned ? subplotColorCss(assigned) : 'var(--text-muted)';
        return color + ' ' + start * 360 / plots.length + 'deg ' + end * 360 / plots.length + 'deg';
    };
    const slices = plots.map((plot, i) => {
        const key = plot && palette.has(plot) ? plot : undefined;
        counts.set(key, (counts.get(key) ?? 0) + 1);
        return section(key, i, i + 1);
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
