/** Shared silhouette for the pinned scene and its Timeline Key entry. */
export const SCENE_PIN_SHAPE = 'M -4.2 -9 H 4.2 A 1.1 1.1 0 0 1 4.5 -6.8 L 3 -6.3 V -2.6 L 5.2 -0.4 Q 6 0.5 5.4 1.7 H 1.2 V 5.3 L 0 9 L -1.2 5.3 V 1.7 H -5.4 Q -6 0.5 -5.2 -0.4 L -3 -2.6 V -6.3 L -4.5 -6.8 A 1.1 1.1 0 0 1 -4.2 -9 Z';

/**
 * A scene's number square is upright, centered on the leading spoke, in every mode.
 * Project its half-width onto the tangent to leave the same gap all the way around the wheel.
 * Keep the pin on the badge track, clear of Chronologue's inner date-reference arrows.
 */
export function pinBesideBadge(start: number, end: number, inner: number, outer: number, width: number, height: number) {
    const radius = (inner + outer) / 2;
    const halfArc = (end - start) * radius / 2;
    if (!(halfArc > 0)) return undefined;
    const sin = Math.abs(Math.sin(start)), cos = Math.abs(Math.cos(start));
    const halfBadge = (sin * width + cos * height) / 2;
    const scale = Math.min(1, (outer - inner) / 40, (halfArc - halfBadge - 2) / 10);
    if (scale < 1) {
        // Let the pin span adjacent slivers. Keep its centre on this scene
        // and leave room for the upright badge and inner date references.
        const reach = (cos * width + sin * height) / 2;
        const pinScale = Math.min(1.65, (outer - radius - reach - 2) / 20);
        if (pinScale < 1) return undefined;
        return { angle: (start + end) / 2, radius: radius + reach + 2 + 10 * pinScale, scale: pinScale };
    }
    const offset = Math.min(halfArc, halfBadge + 4 + 10 * scale);
    return { angle: start + offset / radius, radius, scale };
}

/**
 * Where a number square sits now and how big it is drawn, read from its group's
 * transform (`translate(x, y)`, with `scale(s)` while a hovered title squeezes its act).
 */
export function badgeNow(transform: string | null, width: number, height: number) {
    const move = transform?.match(/translate\(\s*([^,\s)]+)[,\s]+([^)\s]+)\s*\)/);
    if (!move) return undefined;
    const x = Number(move[1]), y = Number(move[2]);
    if (!Number.isFinite(x) || !Number.isFinite(y) || (x === 0 && y === 0)) return undefined;
    const shrink = Number(transform?.match(/scale\(\s*([^)\s,]+)/)?.[1] ?? 1);
    const scale = Number.isFinite(shrink) && shrink > 0 ? shrink : 1;
    return { start: Math.atan2(y, x), width: width * scale, height: height * scale };
}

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

/** The wheel runs clockwise from -π/2. Leave a scene spanning six o'clock
 * intact, so each ring starts dimming at its first edge on the reading side.
 * Beat captions run clockwise from the marker, including at Midpoint. */
export function previewWedgeSide(start: number, end: number, beat = false) {
    const bottom = Math.PI / 2;
    const epsilon = 1e-8;
    if (!(end > start)) return;
    if (end <= bottom + epsilon) return 'right';
    if (start >= bottom - epsilon || beat) return 'left';
}

/** A mark with no scene borders, from its box around the wheel's centre: one
 * side whole, or split at the vertical line through the centre (x = 0). */
export function previewBoxSide({ x, width }: { x: number; width: number }) {
    const epsilon = 0.5;
    if (!(width > 0)) return;
    if (x + width <= epsilon) return 'left';
    if (x >= -epsilon) return 'right';
    return 'split';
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

// Lay words and key symbols on the upper rim. Measure in CSS pixels so the
// keycap keeps its shape when a split changes the size of the wheel.
export function previewHintArc(radius: number, right: boolean, parts: { width: number; kind: string }[]) {
    // Reserve the same track inside the number squares before and after magnification.
    const track = Math.max(1, radius * 0.885);
    const gap = Math.max(3, Math.min(5, radius * 0.01));
    const limit = track * 0.48;
    const length = (widths: number[]) => widths.reduce((sum, width) => width ? sum + width + gap : sum, -gap);
    let widths = parts.map(part => part.width);
    // Drop the redundant mouse label first, then keep just the two symbols
    // if the translated instruction still won't fit above the subplot.
    if (length(widths) > limit) widths = parts.map(part => part.kind === 'label' ? 0 : part.width);
    if (length(widths) > limit) widths = parts.map(part => part.kind === 'symbol' ? part.width : 0);
    const span = Math.max(0, length(widths)) / track;
    const start = (right ? 0.31 : -0.31) - span / 2;
    let angle = start;
    const angles = widths.map(width => {
        if (!width) return null;
        const center = angle + width / (2 * track);
        angle += (width + gap) / track;
        return center;
    });
    return { track, angles, start, end: start + span };
}

/** The solid backing follows the shortcut arc at the top and its reflection at the bottom. */
export function previewHintBacking(track: number, start: number, end: number, echo: boolean): string {
    const point = (angle: number) => `${track * Math.sin(angle)} ${(echo ? 1 : -1) * track * Math.cos(angle)}`;
    return `M ${point(start)} A ${track} ${track} 0 0 ${echo ? 0 : 1} ${point(end)}`;
}
