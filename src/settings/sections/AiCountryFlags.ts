/**
 * Flags for the Developer country chips in Settings → AI → Local LLM → Recommended models.
 *
 * Every flag is vector shapes drawn at the chip's real size, 20 × 13 CSS px, so it stays sharp at
 * 1x, 2x and 3x. The US flag's 13 stripes are exactly 1 CSS px each. This file holds geometry only:
 * the colours are the --ert-flag-* tokens in rt-ui.css, set by each shape's tone class.
 * Every country gets the same box and the same strength of colour: origin is a fact, never a rating.
 */

export const FLAG_WIDTH = 20;
export const FLAG_HEIGHT = 13;

type FlagShape =
    | { kind: 'rect'; x: number; y: number; w: number; h: number; tone: string }
    | { kind: 'star'; cx: number; cy: number; r: number; towards?: readonly [number, number]; tone: string }
    | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; tone: string };

interface FlagArt {
    /** Drawn in its own proportions, then fitted to the 20 × 13 box. */
    viewBox: string;
    shapes: readonly FlagShape[];
}

/** China: the large star and four small stars, each small star pointing at the large one (30 × 20 grid). */
const CHINA: FlagArt = {
    viewBox: '0 0 30 20',
    shapes: [
        { kind: 'rect', x: 0, y: 0, w: 30, h: 20, tone: 'ert-flag-cn-red' },
        { kind: 'star', cx: 5, cy: 5, r: 3, tone: 'ert-flag-cn-gold' },
        ...([[10, 2], [12, 4], [12, 7], [10, 9]] as const).map(([cx, cy]) => (
            { kind: 'star' as const, cx, cy, r: 1, towards: [5, 5] as const, tone: 'ert-flag-cn-gold' }
        ))
    ]
};

/** France: three equal vertical bands. */
const FRANCE: FlagArt = {
    viewBox: '0 0 3 2',
    shapes: [
        { kind: 'rect', x: 0, y: 0, w: 3, h: 2, tone: 'ert-flag-fr-white' },
        { kind: 'rect', x: 0, y: 0, w: 1, h: 2, tone: 'ert-flag-fr-blue' },
        { kind: 'rect', x: 2, y: 0, w: 1, h: 2, tone: 'ert-flag-fr-red' }
    ]
};

/** United States: 13 stripes of 1 px, seven red, and the blue canton over the top seven. Too small for stars. */
const UNITED_STATES: FlagArt = {
    viewBox: `0 0 ${FLAG_WIDTH} ${FLAG_HEIGHT}`,
    shapes: [
        { kind: 'rect', x: 0, y: 0, w: FLAG_WIDTH, h: FLAG_HEIGHT, tone: 'ert-flag-us-white' },
        ...Array.from({ length: 7 }, (_, i) => (
            { kind: 'rect' as const, x: 0, y: i * 2, w: FLAG_WIDTH, h: 1, tone: 'ert-flag-us-red' }
        )),
        { kind: 'rect', x: 0, y: 0, w: 8, h: 7, tone: 'ert-flag-us-blue' }
    ]
};

/** Not recorded: a plain diagonal hatch, no country's colours. */
const NOT_RECORDED: FlagArt = {
    viewBox: `0 0 ${FLAG_WIDTH} ${FLAG_HEIGHT}`,
    shapes: Array.from({ length: 9 }, (_, i) => {
        const x = i * 4 - FLAG_HEIGHT + 2;
        return { kind: 'line' as const, x1: x, y1: FLAG_HEIGHT, x2: x + FLAG_HEIGHT, y2: 0, tone: 'ert-flag-hatch' };
    })
};

const FLAGS: Readonly<Record<string, FlagArt>> = { CN: CHINA, FR: FRANCE, US: UNITED_STATES };

/** The country codes that have a flag. Any other code draws the Not recorded hatch. */
export const FLAG_COUNTRY_CODES: readonly string[] = Object.keys(FLAGS);

/** A five-pointed star's corners, with one point aimed at `towards` (straight up when absent). */
function starPoints(cx: number, cy: number, r: number, towards?: readonly [number, number]): string {
    const aim = towards ? Math.atan2(towards[1] - cy, towards[0] - cx) : -Math.PI / 2;
    const inner = r * 0.382;
    return Array.from({ length: 10 }, (_, k) => {
        const angle = aim + (k * Math.PI) / 5;
        const radius = k % 2 === 0 ? r : inner;
        return `${(cx + radius * Math.cos(angle)).toFixed(3)},${(cy + radius * Math.sin(angle)).toFixed(3)}`;
    }).join(' ');
}

/** Draw a country's flag into `parent` as one SVG of 20 × 13 CSS px. */
export function drawCountryFlag(parent: HTMLElement, code: string): void {
    const art = FLAGS[code] ?? NOT_RECORDED;
    const svg = parent.createSvg('svg', {
        cls: 'ert-ai-local-models-country-flag-art',
        attr: {
            viewBox: art.viewBox,
            width: String(FLAG_WIDTH),
            height: String(FLAG_HEIGHT),
            preserveAspectRatio: 'none',
            'aria-hidden': 'true',
            focusable: 'false'
        }
    });
    for (const shape of art.shapes) {
        if (shape.kind === 'rect') {
            svg.createSvg('rect', {
                cls: shape.tone,
                attr: { x: String(shape.x), y: String(shape.y), width: String(shape.w), height: String(shape.h), 'shape-rendering': 'crispEdges' }
            });
        } else if (shape.kind === 'star') {
            svg.createSvg('polygon', { cls: shape.tone, attr: { points: starPoints(shape.cx, shape.cy, shape.r, shape.towards) } });
        } else {
            svg.createSvg('line', {
                cls: shape.tone,
                attr: { x1: String(shape.x1), y1: String(shape.y1), x2: String(shape.x2), y2: String(shape.y2) }
            });
        }
    }
}
