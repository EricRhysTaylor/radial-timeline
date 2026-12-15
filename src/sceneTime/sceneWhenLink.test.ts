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
});
