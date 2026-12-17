import type { App } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';
import { layoutMemory, rememberLayout, resolveLayout, resumeCanvas } from './timetableLayout';

function setup() {
    let stored: unknown;
    const map = { extension: 'canvas', path: 'Maps/First.canvas' };
    const workspace = {
        getActiveFile: vi.fn(() => ({ extension: 'md' })),
        getLeavesOfType: vi.fn<() => unknown[]>(() => []),
        revealLeaf: vi.fn(), setActiveLeaf: vi.fn(), openLinkText: vi.fn(),
    };
    const app = {
        workspace,
        vault: { getFileByPath: (path: string) => path === map.path ? map : null },
        loadLocalStorage: () => stored,
        saveLocalStorage: (_key: string, value: unknown) => { stored = value; },
    } as unknown as App;
    const choice = { layout: 'outline', source: 'First.base', canvas: map.path } as const;
    return { app, workspace, choice, map };
}

describe('Timetable layout menu', () => {
    it('defaults to Table, shares only the explicit choice, and leaves existing panes alone', () => {
        const { app } = setup();
        const first = layoutMemory(app);
        rememberLayout(app, { layout: 'panels' });
        expect(first.layout).toBe('table');
        expect(resolveLayout(undefined, undefined, layoutMemory(app).layout)).toBe('panels');
        expect(layoutMemory(setup().app).layout).toBe('table');
    });

    it('respects explicit Base layouts, including Table and legacy Outline precedence', () => {
        expect(resolveLayout(false, false, 'panels')).toBe('table');
        expect(resolveLayout(undefined, true, 'outline')).toBe('panels');
        expect(resolveLayout(true, true, 'table')).toBe('outline');
        expect(resolveLayout(true, undefined, 'table')).toBe('outline');
    });

    it('only resumes a map for its original Timetable until another layout is picked', async () => {
        const { app, workspace, choice } = setup();
        rememberLayout(app, choice);
        expect(await resumeCanvas(app, 'Second.base')).toBe(false);
        expect(await resumeCanvas(app, choice.source)).toBe(true);
        expect(workspace.openLinkText).toHaveBeenCalledWith(choice.canvas, '', true);
        rememberLayout(app, { layout: 'table' });
        expect(await resumeCanvas(app, choice.source)).toBe(false);
        expect(workspace.openLinkText).toHaveBeenCalledTimes(1);
    });

    it('reuses a map tab and lets the author return from Canvas', async () => {
        const { app, workspace, choice, map } = setup();
        rememberLayout(app, choice);
        const tab = { getViewState: () => ({ state: { file: map.path } }) };
        workspace.getLeavesOfType.mockReturnValue([tab]);
        expect(await resumeCanvas(app, choice.source)).toBe(true);
        expect(workspace.setActiveLeaf).toHaveBeenCalledWith(tab, { focus: true });
        workspace.getActiveFile.mockReturnValue(map);
        expect(await resumeCanvas(app, choice.source)).toBe(false);
        expect(workspace.openLinkText).not.toHaveBeenCalled();
    });

    it('falls back to the manuscript when a map disappears or cannot open', async () => {
        const { app, workspace, choice } = setup();
        rememberLayout(app, { ...choice, canvas: 'Gone.canvas' });
        expect(await resumeCanvas(app, choice.source)).toBe(false);
        expect(workspace.openLinkText).not.toHaveBeenCalled();
        rememberLayout(app, choice);
        workspace.openLinkText.mockRejectedValue(new Error('Unavailable'));
        const log = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        try { expect(await resumeCanvas(app, choice.source)).toBe(false); }
        finally { log.mockRestore(); }
    });
});
