import type { ReadabilityScale } from '../types/settings';

/** Large was the opt-in enlargement before the wheel could follow Obsidian. */
export function normalizeReadability(value: unknown): ReadabilityScale {
    return value === 'large' || value === 'follow' ? 'follow' : 'normal';
}

/** The wheel's 19-unit scene titles can grow by 20%. Tighter labels stop at 15%. */
export function timelineTextSizes(mode: ReadabilityScale = 'normal', fontPx = 16, ringWidth = Infinity) {
    const scale = mode === 'follow' && Number.isFinite(fontPx) ? Math.max(1, fontPx / 16) : 1;
    // Keep extra text out of the centre of thin rings, where the scene numbers sit.
    const titleLimit = Math.max(19, ringWidth * 0.24);
    return {
        title: Math.min(19 * Math.min(1.2, scale), titleLimit),
        labelScale: Math.min(1.15, scale)
    };
}
