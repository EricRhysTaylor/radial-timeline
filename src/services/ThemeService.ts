import type RadialTimelinePlugin from '../main';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { getOpenDocuments } from '../utils/documents';
import { SUBPLOT_COLOR_SLOTS } from '../renderer/utils/subplotColors';

/** The 16 palette colors the rings paint with: each slot from settings, or its default when unset. */
export function subplotPaletteColors(subplotColors: readonly string[]): string[] {
    return Array.from({ length: SUBPLOT_COLOR_SLOTS }, (_, i) => subplotColors[i] || DEFAULT_SETTINGS.subplotColors[i]); // SAFE: an unset slot paints its default color, as Settings shows it
}

export class ThemeService {
    constructor(private plugin: RadialTimelinePlugin) { }

    /**
     * Color the main window now, and each pop-out window as it opens. Runs while the plugin loads, so the first
     * timeline drawn has the author's colors: Obsidian adds styles.css only after the plugin has loaded, and
     * opens the workspace's tabs before the layout is ready.
     */
    register(): void {
        const { workspace } = this.plugin.app;
        this.applyCssVariablesToDocument(workspace.containerEl.ownerDocument);
        this.plugin.registerEvent(workspace.on('window-open', (win) => this.applyCssVariablesToDocument(win.doc)));
    }

    /** Apply RT CSS variables to the main window and every open popout window. */
    applyCssVariables(): void {
        getOpenDocuments(this.plugin.app.workspace).forEach((doc) => this.applyCssVariablesToDocument(doc));
    }

    /** Apply RT CSS variables to one window's document (e.g. a popout that just opened). */
    applyCssVariablesToDocument(doc: Document): void {
        const root = doc.documentElement;
        const { publishStageColors, subplotColors } = this.plugin.settings;

        Object.entries(publishStageColors).forEach(([stage, color]) => {
            root.style.setProperty(`--rt-publishStageColors-${stage}`, color);
            const rgbValues = this.hexToRGB(color);
            if (rgbValues) {
                root.style.setProperty(`--rt-publishStageColors-${stage}-rgb`, rgbValues);
            }
        });

        if (Array.isArray(subplotColors)) {
            subplotPaletteColors(subplotColors).forEach((color, i) => {
                if (color) root.style.setProperty(`--rt-subplot-colors-${i}`, color);
            });
        }
    }

    private hexToRGB(hex: string): string | null {
        const r = parseInt(hex.slice(1, 3), 16);
        const g = parseInt(hex.slice(3, 5), 16);
        const b = parseInt(hex.slice(5, 7), 16);

        if (isNaN(r) || isNaN(g) || isNaN(b)) {
            return null;
        }

        return `${r}, ${g}, ${b}`;
    }
}
