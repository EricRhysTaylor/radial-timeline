import { previewBoxSide, previewWedgeSide } from './sceneNavigation';

/**
 * Narrative, Progress and Chronologue dim the side under the scene details
 * along scene borders. Gossamer keeps the half-disc.
 */
export function dimsAlongSceneBorders(mode: string): boolean {
    return mode === 'narrative' || mode === 'progress' || mode === 'chronologue';
}

/**
 * Narrative and Progress share one wheel layout and one hover: the hovered
 * scene is traced on every ring, and it lights again when the details unpin.
 */
export function sharesNarrativeHover(mode: string): boolean {
    return mode === 'narrative' || mode === 'progress';
}

/**
 * Narrative, Progress and Chronologue trace the hovered scene with an even
 * outline on every ring, so a neighbour can't paint over one of its edges.
 * Shift and Alt hide the outline (scenes.css): their own hover takes over.
 * With a scene pinned, these modes still mute the rest and trace the hovered
 * scene, the pinned one staying lit (Eric, 2026-12-16). Gossamer keeps its own.
 */
export function tracesHoveredScene(mode: string): boolean {
    return sharesNarrativeHover(mode) || mode === 'chronologue';
}

/**
 * Once per render. The stylesheet keys on `data-ert-preview-sides` to drop the
 * half-disc, so the list of modes lives only in dimsAlongSceneBorders.
 */
export function markSceneBorderHover(svg: SVGSVGElement, mode: string) {
    if (!dimsAlongSceneBorders(mode)) return;
    svg.setAttribute('data-ert-preview-sides', '');
    markPreviewSides(svg);
}

// Mark the actual painted cells once per render. Numbers live in a separate
// foreground layer and must dim with their owner, even on a shared boundary.
export function markPreviewSides(svg: SVGSVGElement) {
    const sides = new Map<string, string>();
    for (const cell of Array.from(svg.querySelectorAll('.rt-scene-group, .rt-void-cell'))) {
        const side = previewWedgeSide(Number(cell.getAttribute('data-start-angle-raw')),
            Number(cell.getAttribute('data-end-angle-raw')), cell.getAttribute('data-item-type') === 'Beat');
        if (!side) continue;
        cell.setAttribute('data-ert-preview-side', side);
        const id = cell.querySelector('.rt-scene-path')?.id;
        if (id) sides.set(id, side);
    }
    svg.querySelectorAll('.rt-number-square[data-scene-id]').forEach(rect => {
        const side = sides.get(rect.getAttribute('data-scene-id') ?? ''); // SAFE: a square with no id matches no scene
        if (side) rect.closest('.number-square-group')?.setAttribute('data-ert-preview-side', side);
    });
    svg.querySelectorAll('.ert-scene-mark').forEach(mark => {
        const side = sides.get(mark.getAttribute('data-scene-id') ?? ''); // SAFE: a mark with no id matches no scene
        if (side) mark.setAttribute('data-ert-preview-side', side);
    });
    // Chronologue paints each title again above the subplot headlines.
    svg.querySelectorAll('.rt-scene-title-use[data-scene-id]').forEach(title => {
        const side = sides.get(title.getAttribute('data-scene-id') ?? ''); // SAFE: a title with no id matches no scene
        if (side) title.setAttribute('data-ert-preview-side', side);
    });
    svg.querySelectorAll('.act-border').forEach(line => {
        const x = Number(line.getAttribute('x2'));
        if (x) line.setAttribute('data-ert-preview-side', x > 0 ? 'right' : 'left');
    });
}

// Chronologue's rim, its backdrop rings and its rings with no scenes have no
// scene borders: each mark dims whole on its side of the wheel, and one that
// crosses the vertical line through the centre is split there.
const CHRONOLOGUE_MARKS = [
    '.rt-chronological-outer-ticks > line', '.rt-backdrop-micro-outer', '.rt-month-label-outer', '.rt-chronologue-duration-ticks > path',
    '.rt-discontinuity-marker',
    '.ert-time-reference-layer > *', '.ert-placeholder-ring', '.rt-backdrop-ring', '.rt-backdrop-micro-rings'
].join(', ');
const SVG_NS = 'http://www.w3.org/2000/svg';
/** Each wheel gets its own masks: a url(#id) finds the first match in the window, maybe in a hidden view. */
let maskCount = 0;

/** A mark's box in its parent's coordinates: a time-reference break carries its own transform. */
function placedBox(mark: SVGGraphicsElement) {
    const box = mark.getBBox();
    const matrix = mark.transform?.baseVal?.consolidate()?.matrix;
    if (!matrix) return box;
    const xs = [box.x, box.x + box.width].flatMap(x => [box.y, box.y + box.height].map(y => matrix.a * x + matrix.c * y + matrix.e));
    return { x: Math.min(...xs), width: Math.max(...xs) - Math.min(...xs) };
}

/**
 * Run once the wheel is on screen: a mark has no size before then. Returns
 * false when nothing could be measured yet, so the caller tries again.
 */
export function markChronologueSides(svg: SVGSVGElement): boolean {
    const marks = Array.from(svg.querySelectorAll<SVGGraphicsElement>(CHRONOLOGUE_MARKS));
    const boxes = marks.map(placedBox);
    if (marks.length > 0 && boxes.every(box => !(box.width > 0))) return false;
    const split: SVGGraphicsElement[] = [];
    marks.forEach((mark, index) => {
        const side = previewBoxSide(boxes[index]);
        if (side) mark.setAttribute('data-ert-preview-side', side);
        if (side === 'split') split.push(mark);
    });
    if (!split.length) return true;
    const layer = svg.querySelector('#timeline-root');
    if (!layer || layer.querySelector(':scope > .ert-preview-face-masks')) return true;
    // Masks in the wheel's own coordinates, so a split falls exactly at x = 0.
    const defs = layer.insertBefore(svg.ownerDocument.createElementNS(SVG_NS, 'defs'), layer.firstChild);
    defs.classList.add('ert-preview-face-masks');
    const suffix = ++maskCount;
    for (const right of [false, true]) {
        const mask = defs.appendChild(svg.ownerDocument.createElementNS(SVG_NS, 'mask'));
        mask.id = `ert-preview-face-${right ? 'right' : 'left'}-${suffix}`;
        // Inheriting these variables from the SVG would restyle the entire
        // timeline. Only marks spanning the centre line ever use a mask.
        for (const mark of split) {
            mark.style.setProperty(`--ert-preview-face-${right ? 'right' : 'left'}`, `url(#${mask.id})`);
        }
        for (const [key, value] of Object.entries({ maskUnits: 'userSpaceOnUse', x: '-10000', y: '-10000', width: '20000', height: '20000' })) mask.setAttribute(key, value);
        for (const dimmed of [true, false]) {
            const rect = mask.appendChild(svg.ownerDocument.createElementNS(SVG_NS, 'rect'));
            const leftHalf = dimmed !== right;
            rect.setAttribute('class', dimmed ? 'ert-preview-face-dim' : 'ert-preview-face-clear');
            for (const [key, value] of Object.entries({ x: leftHalf ? '-10000' : '0', y: '-10000', width: '10000', height: '20000' })) rect.setAttribute(key, value);
        }
    }
    return true;
}
