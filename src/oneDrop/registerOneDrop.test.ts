import { describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../main';
import { registerOneDrop } from './registerOneDrop';
import { ONE_DROP_VIEW_TYPE, OneDropView } from './OneDropView';

vi.mock('./OneDropView', () => ({
    ONE_DROP_VIEW_TYPE: 'radial-timeline-one-drop',
    OneDropView: class { bring = vi.fn(); },
}));
vi.mock('./importBook', () => ({ unfinishedImport: vi.fn(), obsidianImportDeps: vi.fn() }));

describe('One Drop shortcut compatibility', () => {
    it('keeps both IDs, opens one tab and focuses it without replacing an open draft', async () => {
        const callbacks = new Map<string, () => void>();
        const leaf = { setViewState: vi.fn(), view: Object.create(OneDropView.prototype) };
        const workspace = {
            onLayoutReady: vi.fn(), getLeavesOfType: vi.fn().mockReturnValueOnce([]).mockReturnValue([leaf]),
            getLeaf: vi.fn(() => leaf), revealLeaf: vi.fn(),
        };
        const plugin = {
            registerView: vi.fn(), app: { workspace },
            addCommand: ({ id, callback }: { id: string; callback: () => void }) => callbacks.set(id, callback),
        } as unknown as RadialTimelinePlugin; // SAFE: Obsidian records only the two commands and the factory here.
        registerOneDrop(plugin);
        for (const id of ['onboard-manuscript', 'import-manuscript', 'onboard-manuscript']) {
            callbacks.get(id)!();
            await Promise.resolve();
        }
        expect(workspace.getLeaf).toHaveBeenCalledTimes(1);
        expect(leaf.setViewState).toHaveBeenCalledWith({ type: ONE_DROP_VIEW_TYPE, active: true });
        expect(workspace.revealLeaf).toHaveBeenCalledTimes(3);
    });
});
