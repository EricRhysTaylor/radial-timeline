/*
 * How each scene status looks: a pattern, a color, or both, from Settings → Core.
 * Every place that paints a status asks here: the wheel, its stage grid, the
 * Timetable's number cells and progress report pictures.
 */
import { colorDifference, completeHexColor, hexToRgb, type Rgb } from '../../utils/colour';
import { STATUS_COLORS, STATUS_HEX, type Status } from '../../utils/constants';
import { escapeXml } from '../../utils/svg';
import { getHeroPattern, HERO_PATTERNS, heroPatternShapesToSvgString, type HeroPattern } from '../components/HeroPatterns';

/** In the order Settings lists them. */
export const LOOK_STATUSES = ['Todo', 'Working', 'Completed', 'Due'] as const satisfies readonly Status[];

/** Working's choice of no pattern. Another status has none by having no choice. */
export const NO_PATTERN_ID = 'none';

export interface StatusLookSettings {
    workingPatternId?: string;
    customWorkingPatterns?: readonly HeroPattern[];
    statusPatterns?: Partial<Record<Exclude<Status, 'Working'>, string>>;
    statusColors?: Partial<Record<Status, string>>;
}

export interface StatusLook {
    pattern: HeroPattern | null;
    /** The author's own color, `#rrggbb`. Null keeps the status's shipped color; Completed then wears its stage's. */
    color: string | null;
}

export type StatusLooks = Readonly<Record<Status, StatusLook>>;

/** The pattern a status wears. A custom pattern that was removed leaves Working on its first pattern and another status on none. */
function statusPattern(settings: StatusLookSettings, status: Status): HeroPattern | null {
    const customs = settings.customWorkingPatterns;
    if (status === 'Working') return settings.workingPatternId === NO_PATTERN_ID ? null : getHeroPattern(settings.workingPatternId, customs);
    const id = settings.statusPatterns?.[status];
    return customs?.find(pattern => pattern.id === id) ?? HERO_PATTERNS.find(pattern => pattern.id === id) ?? null;
}

/** Colors come from data.json and are written into SVG markup: one that is not a color counts as none chosen. */
export function statusLooks(settings: StatusLookSettings): StatusLooks {
    const look = (status: Status): StatusLook => {
        const color: unknown = settings.statusColors?.[status];
        return { pattern: statusPattern(settings, status), color: typeof color === 'string' ? completeHexColor(color) : null };
    };
    return { Todo: look('Todo'), Working: look('Working'), Completed: look('Completed'), Due: look('Due') };
}

/** Every status as it ships. */
export const SHIPPED_STATUS_LOOKS = statusLooks({});

/** The color under a status's pattern, and the whole fill when it has none. Portable markup has no CSS variables. */
export function statusBase(status: Status, stageColor: string, looks: StatusLooks, portable = false): string {
    return looks[status].color ?? (status === 'Completed' ? stageColor : (portable ? STATUS_HEX : STATUS_COLORS)[status]);
}

/** Todo and Working are always tiles in the drawing's defs; Completed and Due are only while they have a pattern. */
export function hasStatusTile(status: Status, looks: StatusLooks): boolean {
    return status === 'Todo' || status === 'Working' || looks[status].pattern !== null;
}

/** What a scene of this status and stage is painted with. */
export function statusFill(status: Status, stage: string, stageColor: string, looks: StatusLooks, portable = false): string {
    return hasStatusTile(status, looks) ? `url(#plaid${status}${stage})` : statusBase(status, stageColor, looks, portable);
}

/** The status and stage of a fill that is a status tile, whichever drawing's defs it points at. */
export function readStatusTile(fill: string): { status: Status; stage: string } | null {
    const tile = /^url\(["']?[^"')]*#(?:[\w-]*-)?plaid(Todo|Working|Completed|Due)([^"')]+)["']?\)/.exec(fill);
    return tile ? { status: tile[1] as Status, stage: tile[2] } : null; // SAFE: the expression admits only these four
}

/** How far every pattern stands out from the color under it, at least, in `colorDifference` steps. */
const PATTERN_STEP = 12;
/** The opacity the built-in patterns are drawn at. One an author made fainter than this stays that much fainter. */
const USUAL_OPACITY = 0.4;

/** The least opacity at which `ink` over `under` stands out by `step`. */
function opacityFor(under: Rgb, ink: Rgb, step: number): number {
    for (let percent = 1; percent < 100; percent++) {
        const mix = (from: number, to: number): number => from + (to - from) * percent / 100;
        const seen = { r: mix(under.r, ink.r), g: mix(under.g, ink.g), b: mix(under.b, ink.b) };
        if (colorDifference(under, seen) >= step) return percent / 100;
    }
    return 1;
}

/**
 * A pattern is a darker shade of the color under it, or a lighter one on a dark color. It takes nothing
 * from the scene's stage, so a status looks the same in every stage.
 */
function motifPaint(base: string, ownOpacity: number): { color: string; opacity: number } {
    // Black and white are strong, so a pattern is drawn lighter than its own opacity.
    const usual = ownOpacity * 0.7;
    const under = hexToRgb(completeHexColor(base) ?? '');
    if (!under) return { color: '#000000', opacity: usual };
    const dark = 0.299 * under.r + 0.587 * under.g + 0.114 * under.b < 110;
    const shade = dark ? { r: 255, g: 255, b: 255 } : { r: 0, g: 0, b: 0 };
    const step = PATTERN_STEP * Math.min(1, ownOpacity / USUAL_OPACITY);
    return { color: dark ? '#ffffff' : '#000000', opacity: Math.max(usual, opacityFor(under, shade, step)) };
}

/**
 * One `<pattern>` for a status and stage. Motifs are Hero Patterns
 * (https://heropatterns.com, CC BY 4.0) by Steve Schoger, or the author's own.
 */
export function renderStatusTile(id: string, status: Status, stageColor: string, looks: StatusLooks, scale = 1, portable = false): string {
    const { pattern } = looks[status];
    const width = (pattern?.tileW ?? 10) * scale;
    const height = (pattern?.tileH ?? 10) * scale;
    let motif = '';
    if (pattern) {
        // Shipped colors are compared by their hex: the CSS variable holds the same one.
        const own = Number(pattern.fillOpacity);
        const paint = motifPaint(statusBase(status, stageColor, looks, true), Number.isFinite(own) ? own : USUAL_OPACITY);
        const fillRule = pattern.fillRule === 'evenodd' || pattern.fillRule === 'nonzero' ? ` fill-rule="${pattern.fillRule}"` : '';
        motif = `
        <g transform="scale(${scale})">
          <g fill="${paint.color}" fill-opacity="${+paint.opacity.toFixed(3)}"${fillRule}>
            ${heroPatternShapesToSvgString(pattern)}
          </g>
        </g>`;
    }
    // The tile has a solid base. Only the motif blends into it.
    return `
      <pattern id="${escapeXml(id)}" patternUnits="userSpaceOnUse" width="${width}" height="${height}">
        <rect width="${width}" height="${height}" fill="${statusBase(status, stageColor, looks, portable)}"/>${motif}
      </pattern>`;
}
