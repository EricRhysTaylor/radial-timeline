/**
 * Radial Timeline Plugin for Obsidian — Scene DOM Index
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

interface SceneCopy {
    group: Element;
    arc: Element | null;
    title: Element | null;
    numbers: Element[];
}

interface WheelIndex {
    byPath: Map<string, SceneCopy[]>;
    openPaths?: Set<string>;
}

// Geometry changes replace the entire SVG. The grid and progress layers can
// be replaced in place, so only retain nodes from the stable scene layers.
const wheels = new WeakMap<SVGSVGElement, WheelIndex>();

export function wheelIndex(svg: SVGSVGElement): WheelIndex {
    const cached = wheels.get(svg);
    if (cached) return cached;

    const byPath = new Map<string, SceneCopy[]>();
    const byId = new Map<string, SceneCopy>();
    svg.querySelectorAll('.rt-scene-group[data-path]').forEach(group => {
        const encoded = group.getAttribute('data-path');
        if (!encoded) return;
        const path = decodeURIComponent(encoded);
        const arc = group.querySelector('.rt-scene-path');
        const copy: SceneCopy = { group, arc, title: group.querySelector('.rt-scene-title'), numbers: [] };
        const copies = byPath.get(path);
        if (copies) copies.push(copy);
        else byPath.set(path, [copy]);
        if (arc?.id) byId.set(arc.id, copy);
    });
    // Number squares and their text live in a separate SVG layer.
    svg.querySelectorAll('.rt-number-square, .rt-number-text').forEach(node => {
        const id = node.getAttribute('data-scene-id');
        if (id) byId.get(id)?.numbers.push(node);
    });

    const index = { byPath };
    wheels.set(svg, index);
    return index;
}

export function updateOpenScenes(svg: SVGSVGElement, openPaths: ReadonlySet<string>): void {
    const index = wheelIndex(svg);
    const previous = index.openPaths;
    const mark = (path: string, open: boolean) => {
        for (const { group, arc, title, numbers } of index.byPath.get(path) ?? []) {
            group.classList.toggle('rt-scene-is-open', open);
            arc?.classList.toggle('rt-scene-is-open', open);
            title?.classList.toggle('rt-scene-is-open', open);
            for (const node of numbers) node.classList.toggle('rt-scene-is-open', open);
        }
    };

    if (!previous) {
        // Reconcile any marks supplied by the initial render, including partial groups.
        for (const path of index.byPath.keys()) mark(path, openPaths.has(path));
    } else {
        for (const path of previous) if (!openPaths.has(path)) mark(path, false);
        for (const path of openPaths) if (!previous.has(path)) mark(path, true);
    }
    index.openPaths = new Set(openPaths);
}
