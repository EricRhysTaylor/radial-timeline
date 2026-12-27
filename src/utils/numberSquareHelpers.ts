/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */
import { escapeXml } from '../utils/svg';

function hashKey(input: string): string {
    let hash = 0;
    for (let i = 0; i < input.length; i++) {
        hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
    }
    return hash.toString(36);
}

/**
 * Helper function to generate scene IDs for number squares
 */
export function makeSceneId(
    actIndex: number,
    ring: number,
    idx: number,
    isOuterAllScenes: boolean,
    isOuter: boolean,
    uniqueKey?: string
): string {
    const base = isOuterAllScenes && isOuter
        ? `scene-path-${actIndex}-${ring}-outer-${idx}`
        : `scene-path-${actIndex}-${ring}-${idx}`;
    if (!uniqueKey) return base;
    return `${base}-${hashKey(uniqueKey)}`;
}

/**
 * How far number squares grow where they have room. A square is never smaller
 * than today's size (Eric, 2026-12-06), and never more than 1.5× it: at 2× a
 * square in a wide inner ring looked comical next to the outer ring's
 * (Eric, 2026-12-08).
 */
export const NUMBER_SQUARE_FIT = {
    /**
     * A square's height may reach this share of its ring's width (a quarter:
     * at a fifth, squares in tall, wide cells stayed needlessly small; Eric,
     * 2026-12-08). The title clearance below still keeps it off the titles.
     */
    ringShare: 0.25,
    /** Never more than this times today's size. */
    maxScale: 1.5,
    /**
     * Sizes come in steps of this much (1×, 1.25×, 1.5×), so a ring shows at
     * most three sizes rather than a slightly different one per square.
     */
    step: 0.25,
    /** Neighbouring squares on a ring keep this share of the arc between them. */
    arcShare: 0.9,
    /**
     * Half the width of a mark drawn at the middle of a scene's cell (the
     * open-query icon, up to 22.4px; Chronologue's ∞ discontinuity marker),
     * plus a little air. A grown square stops short of it.
     */
    midMarkHalf: 12,
} as const;

export interface NumberSquareFitInput {
    /** Ring band the square sits on: squares on one band share one scale. */
    ringInner: number;
    ringWidth: number;
    /** Square centre, as a distance from the timeline centre and an angle. */
    radius: number;
    angle: number;
    /** Today's square size (before fitting). */
    width: number;
    height: number;
}

/**
 * One scale per square: each square grows as far as its own room allows, so a
 * thin slice somewhere on the ring no longer holds every square on that ring
 * at today's size (Eric, 2026-12-08). The scale is the smallest of
 * - the ring-share limit (square height vs ring width),
 * - the room between the square and the scene title band (`titleClearance`
 *   from the ring's outer edge, so the square never reaches the titles),
 * - for each of the two arcs to its neighbours on the ring: half that arc's
 *   arcShare (each neighbour owns its own half, so two squares never touch),
 *   and the room short of a mark at the arc's middle (midMarkHalf); the square
 *   is axis-aligned, so its reach along the ring is up to half its diagonal,
 * - maxScale, with up to 15% extra room in Follow Obsidian.
 * The base size rounds down to a whole step and never below 1. A square with a non-finite
 * position or size stays at 1 and is left out of its ring's fit. Returns one
 * scale per input, in input order.
 */
export function fitNumberSquareScales(squares: NumberSquareFitInput[], titleClearance: number, labelScale = 1): number[] {
    const byRing = new Map<number, number[]>();
    squares.forEach((sq, i) => {
        const values = [sq.ringInner, sq.ringWidth, sq.radius, sq.angle, sq.width, sq.height];
        if (!values.every(Number.isFinite) || sq.width <= 0 || sq.height <= 0) return;
        const key = Math.round(sq.ringInner * 100) / 100;
        const list = byRing.get(key);
        if (list) list.push(i); else byRing.set(key, [i]);
    });

    const scales = new Array<number>(squares.length).fill(1);
    const halfDiagonal = (sq: NumberSquareFitInput) => Math.hypot(sq.width, sq.height) / 2;
    const norm = (a: number) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    const { ringShare, maxScale, step, arcShare, midMarkHalf } = NUMBER_SQUARE_FIT;

    byRing.forEach(indices => {
        const byAngle = [...indices].sort((a, b) => norm(squares[a].angle) - norm(squares[b].angle));
        const count = byAngle.length;
        /** Arc from byAngle[k] forward to the next square on the ring. */
        const arcAfter = (k: number): number => {
            const p = squares[byAngle[k]];
            const q = squares[byAngle[(k + 1) % count]];
            let gap = norm(q.angle) - norm(p.angle);
            if (k === count - 1) gap += 2 * Math.PI;
            return Math.min(p.radius, q.radius) * gap;
        };
        byAngle.forEach((index, k) => {
            const sq = squares[index];
            const reach = halfDiagonal(sq);
            let scale: number = maxScale * labelScale;
            scale = Math.min(scale, (ringShare * sq.ringWidth) / sq.height);
            const radialRoom = sq.ringInner + sq.ringWidth - titleClearance - sq.radius;
            scale = Math.min(scale, radialRoom / reach);
            if (count > 1) {
                for (const arc of [arcAfter(k), arcAfter((k - 1 + count) % count)]) {
                    scale = Math.min(scale, (arcShare * arc) / 2 / reach);
                    scale = Math.min(scale, (arc / 2 - midMarkHalf) / reach);
                }
            }
            // Follow Obsidian can grow a fitted square only into remaining room.
            const base = Math.min(scale, maxScale);
            const stepped = 1 + Math.floor((base - 1) / step + 1e-9) * step;
            scales[index] = Number.isFinite(stepped) ? Math.max(1, Math.min(scale, stepped * labelScale)) : 1;
        });
    });
    return scales;
}

/**
 * Helper function to generate number square DOM structure
 */
export function generateNumberSquareGroup(
    squareX: number, 
    squareY: number, 
    squareSize: { width: number; height: number }, 
    squareClasses: string, 
    sceneId: string, 
    number: string, 
    textClasses: string,
    grade?: string,
    options?: {
        cornerRadius?: number;
        /** The scene's subplot color (renderer/utils/subplotColors): drag outlines and lit squares paint with it. */
        subplotColor?: string;
        dataAttrs?: Record<string, string | number | boolean | null | undefined>;
        /** Fitted scale (fitNumberSquareScales); squareSize is already scaled. The number's font follows it. */
        scale?: number;
    }
): string {
    const scale = options?.scale ?? 1;
    const cornerRadius = (options?.cornerRadius ?? 0) * Math.min(scale, 1.5);
    const radiusAttr = cornerRadius > 0 ? ` rx="${cornerRadius}" ry="${cornerRadius}"` : '';
    const subplotAttr = options?.subplotColor !== undefined ? ` style="--rt-number-stroke-color: ${escapeXml(options.subplotColor)}"` : ''; // SAFE: inline style used for the dynamic subplot color variable
    const dataAttrString = options?.dataAttrs
        ? Object.entries(options.dataAttrs)
            .filter(([, v]) => v !== undefined && v !== null)
            .map(([k, v]) => `${k}="${escapeXml(String(v))}"`)
            .join(' ')
        : '';
    const dataAttrs = dataAttrString ? ` ${dataAttrString}` : '';
    // Center lining digits on half their cap height. SVG "middle" uses the
    // lowercase x-height instead, which puts numerals high in the square.
    const scaleAttr = scale !== 1 ? ` style="--rt-number-square-scale: ${Number(scale.toFixed(3))}"` : ''; // SAFE: inline style used for the fitted size, which the number's font follows

    return `
        <g class="number-square-group"${dataAttrs}${scaleAttr} transform="translate(${squareX}, ${squareY})">
            <rect 
                x="-${squareSize.width/2}" 
                y="-${squareSize.height/2}" 
                width="${squareSize.width}" 
                height="${squareSize.height}" 
                class="${squareClasses}" 
                data-scene-id="${escapeXml(sceneId)}"
                ${radiusAttr}${subplotAttr}
            />
            <text 
                x="0" 
                y="0" 
                text-anchor="middle" 
                dominant-baseline="alphabetic"
                class="${textClasses}"
                data-scene-id="${escapeXml(sceneId)}"
                dy="0.36em"
            >${number}</text>
        </g>
    `;
}
