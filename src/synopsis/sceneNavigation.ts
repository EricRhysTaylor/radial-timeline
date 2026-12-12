/** Preserve the reference even when the latest batch doesn't contain it. */
export function sceneNavigation(paths: string[], path: string, hits?: ReadonlyMap<string, unknown>) {
    const index = paths.indexOf(path);
    const visible = hits ? paths.filter(item => hits.has(item)) : paths;
    const before = paths.slice(0, index).reverse();
    const after = paths.slice(index + 1);
    const eligible = (item: string) => !hits || hits.has(item);
    return {
        index: visible.indexOf(path), total: visible.length,
        previous: index < 0 ? undefined : before.find(eligible),
        next: index < 0 ? undefined : after.find(eligible)
    };
}

// The preview occupies the half-wheel opposite the pointer. Its individual
// sections follow the rim while the text within each section stays aligned.
export function previewBox(radius: number, right: boolean) {
    return {
        x: right ? 0 : -radius, y: -0.72 * radius,
        width: radius, height: 1.29 * radius, column: 0.59 * radius
    };
}

/** Distances are relative to the wheel center. The corner furthest from the
 * equator governs the outer edge. The closest one governs hub clearance. */
export function previewSection(radius: number, hub: number, right: boolean, top: number, bottom: number) {
    const box = previewBox(radius, right);
    const pad = radius * 0.04;
    const chord = (r: number, y: number) => Math.sqrt(Math.max(0, r * r - y * y));
    const far = Math.max(Math.abs(top), Math.abs(bottom));
    const near = Math.max(0, top, -bottom);
    const outer = chord(radius - pad, far);
    const inner = Math.max(pad, chord(hub + pad, near));
    const width = Math.max(0, Math.min(box.column, outer - inner));
    return { left: right ? outer - width : radius - outer, width };
}
