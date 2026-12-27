/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { NUMBER_SQUARE_HEIGHT_PX } from '../layout/LayoutConstants';

/**
 * Which scene numbers a crowded wheel shows at rest (Eric, 2026-12-22).
 *
 * An act is dense when its scenes are thinner than their number squares. Only
 * dense acts change:
 * - a ring whose numbers all fit keeps every number, and a ring decides once
 *   for all its dense acts, so Act 1's shorter numbers don't set it apart;
 * - otherwise the outer ring keeps every Nth number, and the rings inside it
 *   keep none.
 * Every scene on a thinned ring gets a small mark that carries its Pulse
 * grade. A hidden square stays in the wheel: opening, finding or pointing at
 * its scene shows it (scenes.css, `ert-number-thinned`).
 */

export interface DenseNumberInput {
    act: number;
    ringInner: number;
    /** The ring that keeps every Nth number: the outermost one. */
    outer: boolean;
    radius: number;
    /** Where the scene starts; its square is centred here. */
    angle: number;
    endAngle: number;
    /** The square's width before fitting. */
    width: number;
    number: string;
}

export interface DenseNumberResult {
    /** The square is hidden at rest. */
    thinned: boolean;
    /** The scene's grade mark, on a thinned ring only. */
    mark?: { radius: number; angle: number; width: number };
}

const TAU = 2 * Math.PI;
// Leave breathing room between badges. Cap only the extra gap so wider
// tabular digits don't change a thousand-scene wheel from 20s to 50s.
// The fit and collision checks still use the entire padded badge.
const NUMBER_GAP_LIMIT = 2.5 * NUMBER_SQUARE_HEIGHT_PX;
const MARK_SLICE_SHARE = 0.66;
const MARK_MAX_WIDTH = 6;
/** The outer ring's marks sit on their own track, clear of the numbers at mid-ring. */
const OUTER_MARK_INSET = 12;

/** The smallest of 2, 5, 10, 20, 50, 100... that is at least `needed`. */
export function numberStep(needed: number): number {
    for (let scale = 1; ; scale *= 10) {
        for (const base of [2, 5, 10]) if (base * scale >= needed) return base * scale;
    }
}

/** Turns a mark, drawn on the wheel's zero spoke, to `angle` (radians). */
export function sceneMarkTransform(angle: number): string {
    return `rotate(${Number((angle * 180 / Math.PI).toFixed(3))})`;
}

export function thinDenseNumbers(inputs: DenseNumberInput[], options: {
    /** The outer ring holds every scene, so its slices alone say how crowded an act is. */
    allScenesOuterRing: boolean;
    segments: number;
}): DenseNumberResult[] {
    const results: DenseNumberResult[] = inputs.map(() => ({ thinned: false }));
    const acts = new Map<number, Map<number, number[]>>();
    inputs.forEach((input, i) => {
        if (![input.radius, input.angle, input.endAngle, input.width].every(Number.isFinite)) return;
        const rings = acts.get(input.act) ?? new Map<number, number[]>();
        acts.set(input.act, rings);
        const ring = rings.get(input.ringInner);
        if (ring) ring.push(i);
        else rings.set(input.ringInner, [i]);
    });

    // The book's usual number width. The widest would let one "1000" thin the whole wheel further.
    const measured = inputs.filter(input => Number.isFinite(input.width) && Number.isFinite(input.radius));
    const onOuterRing = measured.filter(input => input.outer);
    const width = usualWidth(onOuterRing.length ? onOuterRing : measured);
    const wheelRadius = Math.max(...(onOuterRing.length ? onOuterRing.slice(0, 1) : measured).map(input => input.radius));
    const runs: number[][] = [];
    const crowdedRings = new Set<number>();
    acts.forEach(rings => {
        const members = [...rings.values()].flat();
        const outer = members.filter(i => inputs[i].outer);
        if (options.allScenesOuterRing && !outer.length) return;
        // In Progress an act may have no scene in the first subplot, so count every
        // ring's. Each ring also spreads its own scenes over the whole act, so a long
        // act is crowded only if its tightest ring, at that ring's own radius, is.
        const span = TAU / options.segments;
        const tightest = Math.min(...[...rings.values()].map(ring => inputs[ring[0]].radius / ring.length));
        const slice = options.allScenesOuterRing
            ? outer.reduce((sum, i) => sum + inputs[i].endAngle - inputs[i].angle, 0) * wheelRadius / outer.length
            : span * Math.max(wheelRadius / members.length, tightest);
        if (slice >= width) return;

        rings.forEach((ring, ringInner) => {
            const run = [...ring].sort((a, b) => inputs[a].angle - inputs[b].angle);
            runs.push(run);
            const fits = run.every((i, k) => k === 0
                || (inputs[i].angle - inputs[run[k - 1]].angle) * inputs[i].radius >= (inputs[i].width + inputs[run[k - 1]].width) / 2);
            if (!fits) crowdedRings.add(ringInner);
        });
    });

    const shown: number[] = [];
    runs.forEach(byAngle => {
        if (!crowdedRings.has(inputs[byAngle[0]].ringInner)) return;
        const isOuter = inputs[byAngle[0]].outer;
        const ringSlice = byAngle.reduce((sum, i) => sum + inputs[i].endAngle - inputs[i].angle, 0)
            * inputs[byAngle[0]].radius / byAngle.length;
        const gap = Math.min(1.5 * width, NUMBER_GAP_LIMIT);
        const step = numberStep((width + gap) / ringSlice);
        // Start on a round number where there is one: 20, 40, 60.
        const round = byAngle.slice(0, step).findIndex(i => Number(inputs[i].number) % step === 0);
        const first = round === -1 ? step - 1 : round;

        byAngle.forEach((i, k) => {
            const { angle, endAngle, radius: at, ringInner } = inputs[i];
            const markRadius = isOuter ? ringInner + OUTER_MARK_INSET : at;
            results[i] = {
                thinned: !isOuter || k % step !== first,
                mark: {
                    radius: markRadius,
                    angle: (angle + endAngle) / 2,
                    width: Math.min(MARK_MAX_WIDTH, (endAngle - angle) * markRadius * MARK_SLICE_SHARE),
                },
            };
            if (!results[i].thinned) shown.push(i);
        });
    });

    // Slices of uneven width (Chronologue's time scale) and the seams between
    // acts can still bring two shown numbers together: drop the second. An act
    // with room keeps all its numbers, so the crowded act beside it gives way.
    shown.sort((a, b) => inputs[a].angle - inputs[b].angle);
    const touch = (a: DenseNumberInput, b: DenseNumberInput): boolean => {
        const turn = Math.abs(a.angle - b.angle) % TAU;
        return Math.min(turn, TAU - turn) * a.radius < (a.width + b.width) / 2;
    };
    const kept = shown.length ? inputs.filter((input, i) => input.outer && Number.isFinite(input.angle) && !results[i].mark) : [];
    for (const i of shown) {
        if (kept.some(other => touch(inputs[i], other))) results[i].thinned = true;
        else kept.push(inputs[i]);
    }
    return results;
}

/** Nine numbers in ten are no wider than this. */
function usualWidth(inputs: DenseNumberInput[]): number {
    const widths = inputs.map(input => input.width).sort((a, b) => a - b);
    return widths[Math.floor((widths.length - 1) * 0.9)] ?? 0; // SAFE: no outer ring, nothing to thin
}
