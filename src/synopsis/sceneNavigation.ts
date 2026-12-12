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

/** A single inscribed rectangle on the side opposite the scene. */
export function previewBox(radius: number, hub: number, right: boolean) {
    const edge = radius * 0.82;
    const inside = Math.min(edge, hub + 8);
    const halfHeight = Math.sqrt(radius ** 2 - edge ** 2);
    return { x: right ? inside : -edge, y: -halfHeight, width: edge - inside, height: 2 * halfHeight };
}
