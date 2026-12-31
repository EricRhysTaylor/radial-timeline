import { completeHexColor, cssColorToHex, hexToRgb } from '../../utils/colour';
import { readStatusTile, SHIPPED_STATUS_LOOKS, statusBase, type StatusLooks } from './statusLook';

// Reuse the result across wheels and redraws. Only resolved colors belong here:
// two pop-outs can assign different colors to the same CSS variable.
const inks = new Map<string, string>();
const DARK = 'var(--ert-color-near-black)';
const LIGHT = 'var(--ert-color-white)';

function linear(channel: number): number {
    const s = channel / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

const darkLuminance = linear(17); // --ert-color-near-black (#111)

function chooseInk(color: string, doc?: Document): string {
    const cached = inks.get(color);
    if (cached) return cached;
    const hex = completeHexColor(color) ?? (color && doc?.win ? cssColorToHex(doc, color) : null);
    const rgb = hex && hexToRgb(hex);
    if (!rgb) return LIGHT;
    const y = 0.2126 * linear(rgb.r) + 0.7152 * linear(rgb.g) + 0.0722 * linear(rgb.b);
    const whiteContrast = 1.05 / (y + 0.05);
    const darkContrast = (y + 0.05) / (darkLuminance + 0.05);
    // A narrow band of midtones needs pure black to reach 4.5:1.
    const ink = Math.max(whiteContrast, darkContrast) < 4.5
        ? 'var(--rt-legacy-black)' : darkContrast >= whiteContrast ? DARK : LIGHT;
    if (inks.size >= 256) inks.clear();
    inks.set(color, ink);
    return ink;
}

/**
 * One lookup per distinct paint server or token in this draw, never a style read per scene.
 * A caller that inks status fills passes the looks and stage colors they were painted with.
 */
export function createSceneTitleInk(
    doc?: Document,
    mode?: string,
    painted: { looks: StatusLooks; stageColors: Readonly<Record<string, string>> } = { looks: SHIPPED_STATUS_LOOKS, stageColors: {} }
): (fill: string) => string {
    // Gossamer keeps scene titles quiet against the pale wheel so beats stand out.
    if (mode === 'gossamer') return () => LIGHT;

    const paints = new Map<string, string>();
    let styles: CSSStyleDeclaration | undefined;
    return fill => {
        if (!fill) return LIGHT;
        // Letters over a pattern have a backing in the tile's base color, independent of the motif.
        const tile = readStatusTile(fill);
        const paint = tile ? statusBase(tile.status, painted.stageColors[tile.stage] ?? '', painted.looks) : fill; // SAFE: only a Completed tile reads the stage color, and its caller passes them
        const cached = paints.get(paint);
        if (cached) return cached;
        const token = /^var\(\s*(--[\w-]+)\s*(?:,\s*(.+))?\)$/.exec(paint);
        let color = paint;
        if (token) {
            if (doc?.defaultView) styles ??= doc.defaultView.getComputedStyle(doc.body ?? doc.documentElement);
            color = styles?.getPropertyValue(token[1]).trim() || token[2] || '';
        }
        const ink = chooseInk(color, doc);
        paints.set(paint, ink);
        return ink;
    };
}
