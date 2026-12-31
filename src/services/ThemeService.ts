import type RadialTimelinePlugin from '../main';
import { getOpenDocuments } from '../utils/documents';
import { paintPalette } from '../renderer/utils/subplotColors';
import { timelineSetup } from '../utils/bookSetup';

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
        const { publishStageColors } = this.plugin.settings;

        Object.entries(publishStageColors).forEach(([stage, color]) => {
            root.style.setProperty(`--rt-publishStageColors-${stage}`, color);
            const rgbValues = this.hexToRGB(color);
            if (rgbValues) {
                root.style.setProperty(`--rt-publishStageColors-${stage}-rgb`, rgbValues);
            }
        });

        // The timeline's book. A view that can show another book wears that book's palette itself.
        paintPalette(root, timelineSetup(this.plugin.settings).subplotColors);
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
