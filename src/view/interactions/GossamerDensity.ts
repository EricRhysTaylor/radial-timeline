import { resizeGossamerNames } from '../../renderer/dom/BeatLabelAdjuster';
import { watchWheelScale, wheelDetail, wheelScale } from '../../renderer/utils/wheelPixels';
import { setWheelDensity } from './WheelDensity';

function fitScores(layer: Element, scale: number): void {
    // Score coordinates are independent of the scene spacing. Keep a point
    // at the exact score if the number would obscure a neighboring score.
    const size = Math.max(16, Math.min(48, 10 / scale));
    const occupied: { x: number; y: number; half: number }[] = [];
    for (const score of layer.querySelectorAll<SVGTextElement>('.rt-gossamer-score-text')) {
        const x = Number(score.getAttribute('x')), y = Number(score.getAttribute('y'));
        const half = size * (0.32 * (score.textContent?.length || 1) + 0.25);
        const crowded = occupied.some(p => Math.abs(p.x - x) < half + p.half && Math.abs(p.y - y) < size * 1.25);
        if (!crowded) occupied.push({ x, y, half });
        score.classList.toggle('ert-score-point', crowded);
        const point = score.nextElementSibling;
        if (point?.classList.contains('ert-score-dot')) {
            if (!crowded) point.remove();
        } else if (crowded) {
            score.after(score.ownerDocument.win.createSvg('circle', {
                cls: 'ert-score-dot', attr: { cx: x, cy: y, r: 5, 'pointer-events': 'none' },
            }));
        }
    }
}

// Interaction setup can run again after paint. Both passes share the render scope.
const watched = new WeakSet<SVGSVGElement>();

export function watchGossamerDensity(svg: SVGSVGElement): () => void {
    if (watched.has(svg)) return () => undefined;
    const segments = Number(svg.dataset.segmentCount || svg.dataset.numActs) || 3;
    const resize = setWheelDensity(svg, segments);
    const fitLayer = (scale: number) => {
        const layer = svg.querySelector('.rt-gossamer-layer');
        if (layer) fitScores(layer, scale);
    };
    const observer = watchWheelScale(svg, scale => {
        resize?.(scale);
        resizeGossamerNames(svg, scale);
        svg.style.setProperty('--ert-score-size', Math.min(48, 10 / scale) + 'px');
        svg.style.setProperty('--ert-range-detail', String(wheelDetail(12 * scale, 5, 9)));
        fitLayer(scale);
    });
    // Score edits can replace just the overlay without resizing the wheel.
    const root = svg.querySelector('#timeline-scene-layer')?.parentElement ?? svg;
    const changes = new MutationObserver(records => {
        if (records.some(record => Array.from(record.addedNodes).some(node =>
            node.nodeType === 1 && (node as Element).classList.contains('rt-gossamer-layer')))) fitLayer(wheelScale(svg));
    });
    changes.observe(root, { childList: true });
    watched.add(svg);
    return () => {
        watched.delete(svg);
        observer?.disconnect();
        changes.disconnect();
    };
}
