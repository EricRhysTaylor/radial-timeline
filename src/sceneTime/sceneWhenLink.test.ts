import { describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { SceneWhenModal } from './SceneWhenModal';

const opened = vi.hoisted(() => vi.fn());
vi.mock('../utils/openPlanetaryTime', () => ({ openPlanetaryTime: opened }));

describe('Scene time’s Link through this scene', () => {
    it('opens the same Link panel in Planet time, with this scene picked', async () => {
        const plugin = { app: {}, settings: {} } as unknown as RadialTimelinePlugin;
        const file = new TFile('Book/18 Morning Edition.md');
        const modal = new SceneWhenModal(plugin, file);
        (modal as unknown as { openLinkPanel(profileId: string, end?: 'world' | 'other'): void }).openLinkPanel('mars-template');
        await vi.waitFor(() => expect(opened).toHaveBeenCalledOnce());
        const [calledWith, request] = opened.mock.calls[0];
        expect(calledWith).toBe(plugin);
        expect(request).toMatchObject({ profileId: 'mars-template', scenePath: file.path });
        // Once Link saves, Scene time opens again on the scene.
        expect(typeof request.onLinked).toBe('function');
    });

    it('stays closed when the link is saved after Scene time was closed', async () => {
        opened.mockClear();
        const plugin = { app: { keymap: { popScope: vi.fn() } }, settings: {} } as unknown as RadialTimelinePlugin; // SAFE: closing reads only these
        const open = vi.spyOn(SceneWhenModal.prototype, 'open').mockImplementation(() => {});
        const modal = Object.assign(new SceneWhenModal(plugin, new TFile('Book/18 Morning Edition.md')), {
            contentEl: { empty: vi.fn() }, close: vi.fn(),
        });
        (modal as unknown as { openLinkPanel(profileId: string): void }).openLinkPanel('mars-template'); // SAFE: the private step behind the Link button
        await vi.waitFor(() => expect(opened).toHaveBeenCalledOnce());
        const { onLinked } = opened.mock.calls[0][1] as { onLinked: () => void };
        onLinked();
        expect(open).toHaveBeenCalledOnce();
        modal.onClose();
        onLinked();
        expect(open).toHaveBeenCalledOnce();
        open.mockRestore();
    });
});
