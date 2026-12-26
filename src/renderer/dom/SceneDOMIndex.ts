/**
 * Radial Timeline Plugin for Obsidian — Scene DOM Index
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/**
 * The scene cell a pointer target belongs to. A character-lane mark stands for
 * its scene's cell on the All Scenes ring, so hovering it hovers that scene.
 */
export function sceneGroupFor(svg: SVGSVGElement, target: Element | null): Element | null {
    if (!target) return null;
    const group = target.closest('.rt-scene-group');
    if (group) return group;
    const mark = target.closest('.ert-character-lane-mark[data-path]');
    const ring = mark?.closest('.ert-character-lanes')?.getAttribute('data-ring');
    const path = mark?.getAttribute('data-path');
    if (!ring || !path) return null;
    return svg.querySelector(`.rt-scene-group[data-ring="${ring}"][data-path="${path}"]`);
}

interface SceneCopy {
    group: Element;
    arc: Element | null;
    title: Element | null;
    numbers: Element[];
    /** The scene's grade mark, on a ring whose numbers are thinned. */
    mark: Element | null;
}

/** At overview density only the subplot copies replace their red tick with a full wedge. */
export function syncUndatedSlice(copy: SceneCopy, warning: boolean, timeRing: string | undefined): void {
    if (!copy.arc || !copy.mark) return;
    const show = warning && copy.group.getAttribute('data-ert-detail') === 'overview'
        && copy.group.getAttribute('data-ring') !== timeRing;
    copy.arc.classList.toggle('ert-undated-slice', show);
    copy.mark.classList.toggle('ert-undated-slice', show);
}

interface WheelIndex {
    byPath: Map<string, SceneCopy[]>;
    byId: Map<string, SceneCopy>;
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
        const arc = group.querySelector('.rt-scene-path');
        const copy: SceneCopy = { group, arc, title: group.querySelector('.rt-scene-title'), numbers: [], mark: null };
        if (arc?.id) byId.set(arc.id, copy);
        const encoded = group.getAttribute('data-path');
        if (!encoded) return;
        const path = decodeURIComponent(encoded);
        const copies = byPath.get(path);
        if (copies) copies.push(copy);
        else byPath.set(path, [copy]);
    });
    // Number squares, their text and the grade marks live in a separate SVG layer.
    svg.querySelectorAll('.rt-number-square, .rt-number-text').forEach(node => {
        const id = node.getAttribute('data-scene-id');
        if (id) byId.get(id)?.numbers.push(node);
    });
    svg.querySelectorAll('.ert-scene-mark').forEach(node => {
        const copy = byId.get(node.getAttribute('data-scene-id') ?? '');
        if (copy) copy.mark = node;
    });

    const index = { byPath, byId };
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
