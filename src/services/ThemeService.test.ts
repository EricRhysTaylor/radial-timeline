import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type RadialTimelinePlugin from '../main';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import type { RadialTimelineSettings } from '../types/settings';
import { ThemeService } from './ThemeService';

function fakeDocument() {
    const vars: Record<string, string> = {};
    const doc = { documentElement: { style: { setProperty: (name: string, value: string | null) => { if (value === null) delete vars[name]; else vars[name] = value; } } } } as unknown as Document; // SAFE: ThemeService only sets variables on documentElement
    return { doc, vars };
}

describe('ThemeService at startup', () => {
    it("puts the author's colors on the main window at once, before the layout is ready, and on each pop-out as it opens", () => {
        const main = fakeDocument();
        const popout = fakeDocument();
        const handlers = new Map<string, (win: { doc: Document }) => void>();
        const subplotColors = ['#ff0000', ...DEFAULT_SETTINGS.subplotColors.slice(1)];
        const plugin = {
            settings: { ...DEFAULT_SETTINGS, subplotColors },
            // No rootSplit: Obsidian builds the layout after plugins load.
            app: { workspace: { containerEl: { ownerDocument: main.doc }, on: (name: string, handler: (win: { doc: Document }) => void) => { handlers.set(name, handler); return {}; } } },
            registerEvent: () => {},
        } as unknown as RadialTimelinePlugin; // SAFE: only the members register() reads
        new ThemeService(plugin).register();
        expect(main.vars['--rt-subplot-colors-0']).toBe('#ff0000');
        expect(main.vars['--rt-subplot-colors-15']).toBe(DEFAULT_SETTINGS.subplotColors[15]);
        handlers.get('window-open')!({ doc: popout.doc });
        expect(popout.vars['--rt-subplot-colors-0']).toBe('#ff0000');
    });

    it('gives scene titles the color under each pattern, and none where a status has no pattern', () => {
        const main = fakeDocument();
        const settings = { ...DEFAULT_SETTINGS, statusPatterns: {}, statusColors: {} } as RadialTimelineSettings;
        const service = new ThemeService({ settings } as unknown as RadialTimelinePlugin); // SAFE: only the settings are read
        const backings = () => {
            service.applyCssVariablesToDocument(main.doc);
            return ['Todo', 'Working', 'Completed', 'Due'].map(status => main.vars[`--ert-title-backing-${status}`]);
        };
        expect(backings()).toEqual(['none', 'var(--rt-color-working, #f3b3ef)', 'none', 'none']);
        settings.statusPatterns = { Todo: 'signal', Completed: 'signal', Due: 'signal' };
        settings.statusColors = { Due: '#101010' };
        // A completed scene's is its stage's, which base.css names.
        expect(backings()).toEqual(['var(--rt-color-todo, #f6d8f3)', 'var(--rt-color-working, #f3b3ef)', undefined, '#101010']);
    });

    it('is registered before the timeline view, which draws an open tab as soon as it is registered', () => {
        const main = readFileSync('src/main.ts', 'utf8');
        const colored = main.indexOf('this.themeService.register();');
        expect(colored).toBeGreaterThan(-1);
        expect(colored).toBeLessThan(main.indexOf('TIMELINE_VIEW_TYPE,\n            (leaf: WorkspaceLeaf)'));
    });
});
