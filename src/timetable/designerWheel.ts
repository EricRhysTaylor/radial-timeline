import { subplotColorCss, type SubplotColor } from '../renderer/utils/subplotColors';

// Measure the narrowest part of a slice. The inner circle is 72% of the diameter.
export function usePlotSections(count: number, diameter: number): boolean {
    return count > 0 && Math.PI * diameter * 0.72 / count < 5;
}

/** Each scene or sketch contributes once, using the same first subplot as the Timetable. */
export function bookWheelFill(plots: readonly (string | undefined)[], palette: ReadonlyMap<string, SubplotColor>, grouped: boolean) {
    if (!plots.length) return '';
    const color = (plot: string | undefined) => {
        const assigned = plot && palette.get(plot);
        return assigned ? subplotColorCss(assigned) : 'var(--text-muted)';
    };
    const step = 360 / plots.length;
    if (!grouped) {
        const slices = plots.map((plot, i) =>
            color(plot) + ' ' + i * step + 'deg ' + (i + 0.94) * step + 'deg, transparent 0 ' + (i + 1) * step + 'deg');
        return 'conic-gradient(' + slices.join(',') + ')';
    }

    // Keep the saga palette order across books. Unassigned sketches share one neutral section.
    const counts = new Map<string | undefined, number>();
    for (const plot of plots) {
        const key = plot && palette.has(plot) ? plot : undefined;
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const sections: string[] = [];
    let end = 0;
    for (const key of [...palette.keys(), undefined]) {
        const count = counts.get(key);
        if (!count) continue;
        const start = end;
        end += count;
        sections.push(color(key) + ' ' + start * 360 / plots.length + 'deg ' + end * 360 / plots.length + 'deg');
    }
    return 'conic-gradient(' + sections.join(',') + ')';
}
