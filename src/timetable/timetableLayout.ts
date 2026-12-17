import type { App, TFile } from 'obsidian';

export type TimetableLayout = 'table' | 'panels' | 'outline';
const layoutKey = 'radial-timeline:last-timetable-layout';

interface LayoutMemory {
    layout: TimetableLayout;
    source?: string;
    canvas?: string;
}

/** Snapshot once per view. Changing layouts in a split must not move the other pane. */
export function layoutMemory(app: App): LayoutMemory {
    const value = app.loadLocalStorage(layoutKey) as Partial<LayoutMemory> | null;
    const layout = value?.layout === 'panels' || value?.layout === 'outline' ? value.layout : 'table';
    return typeof value?.source === 'string' && typeof value.canvas === 'string'
        ? { layout, source: value.source, canvas: value.canvas }
        : { layout };
}

export function rememberLayout(app: App, choice: LayoutMemory): void {
    app.saveLocalStorage(layoutKey, choice);
}

/** Existing Bases choices, including an explicit Table, take precedence over the default. */
export function resolveLayout(outline: unknown, panels: unknown, fallback: TimetableLayout): TimetableLayout {
    if (outline === true) return 'outline';
    if (panels === true) return 'panels';
    return outline === false || panels === false ? 'table' : fallback;
}

/** A Canvas is a different file. Resume it only for its own Timetable and never trap the author on Canvas. */
export async function resumeCanvas(app: App, source: string): Promise<boolean> {
    const choice = layoutMemory(app);
    if (choice.source !== source || !choice.canvas || app.workspace.getActiveFile()?.extension === 'canvas') return false;
    const map = app.vault.getFileByPath(choice.canvas);
    if (map?.extension !== 'canvas') return false;
    try {
        await showCanvas(app, map);
        return true;
    } catch (error) {
        console.warn('[Timetable] Could not reopen Canvas, opening the manuscript instead', error);
        return false;
    }
}

export async function showCanvas(app: App, map: TFile): Promise<void> {
    const open = app.workspace.getLeavesOfType('canvas').find(leaf => leaf.getViewState().state?.file === map.path);
    if (open) {
        await app.workspace.revealLeaf(open);
        app.workspace.setActiveLeaf(open, { focus: true });
    } else {
        await app.workspace.openLinkText(map.path, '', true);
    }
}
