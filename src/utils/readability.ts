import type { ReadabilityScale } from '../types/settings';

/** Large was the opt-in enlargement before the wheel could follow Obsidian. */
export function normalizeReadability(value: unknown): ReadabilityScale {
    return value === 'large' || value === 'follow' ? 'follow' : 'normal';
}

/** Scene titles at the wheel's normal size, in wheel units. */
export const NORMAL_TITLE_SIZE = 19;

/**
 * Obsidian's zoom in one window, never below 1. Obsidian gives each desktop window,
 * pop-outs included, its own Electron window. An iPad has none and no zoom level.
 * The --zoom-factor CSS variable is not enough: with the native window frame it stays at 1.
 */
export function windowZoom(win: Window): number {
    const { electronWindow } = win as Window & { electronWindow?: { webContents: { getZoomFactor(): number } } };
    return electronWindow ? Math.max(1, electronWindow.webContents.getZoomFactor()) : 1;
}

/** The wheel's normal scene titles can grow by 20%. Tighter labels stop at 15%. */
export function timelineTextSizes(mode: ReadabilityScale = 'normal', fontPx = 16, ringWidth = Infinity) {
    const scale = mode === 'follow' && Number.isFinite(fontPx) ? Math.max(1, fontPx / 16) : 1;
    // Keep extra text out of the centre of thin rings, where the scene numbers sit.
    const titleLimit = Math.max(NORMAL_TITLE_SIZE, ringWidth * 0.24);
    return {
        title: Math.min(NORMAL_TITLE_SIZE * Math.min(1.2, scale), titleLimit),
        labelScale: Math.min(1.15, scale)
    };
}
