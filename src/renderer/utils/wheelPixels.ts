/** Smoothly bring back detail as a feature grows from tiny to readable. */
export function wheelDetail(pixels: number, tiny: number, readable: number): number {
    const t = Math.max(0, Math.min(1, (pixels - tiny) / (readable - tiny)));
    return t * t * (3 - 2 * t);
}

/** Actual CSS pixels per SVG unit, including viewBox fitting and pane zoom. */
export function wheelScale(svg: SVGSVGElement): number {
    const matrix = svg.getScreenCTM?.();
    return matrix ? Math.hypot(matrix.a, matrix.b) || 1 : 1;
}

/** Measure after layout. A folded pane will report its first usable size on reveal. */
export function watchWheelScale(svg: SVGSVGElement, layout: (scale: number) => void): ResizeObserver | undefined {
    const win = svg.ownerDocument.defaultView;
    if (!win?.ResizeObserver) return;
    let last = 0;
    const observer = new win.ResizeObserver(([entry]) => {
        if (!entry?.contentRect.width || !entry.contentRect.height) return;
        const scale = wheelScale(svg);
        if (scale === last) return;
        last = scale;
        layout(scale);
    });
    observer.observe(svg);
    return observer;
}
