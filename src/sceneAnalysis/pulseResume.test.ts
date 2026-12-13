import { describe, expect, it, vi } from 'vitest';
import type { TFile, Vault } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import {
    clearPulseUpdated,
    hasBeenProcessedForBeats,
    isPulseStamp,
    recordPulseUpdated,
    wasPulseUpdatedToday
} from './data';
import { updateSceneAnalysis } from './FileUpdater';
import { purgePulseFields } from './Maintenance';

vi.mock('../utils/logVaultOps', () => ({ snapshotFrontmatterFields: vi.fn(async () => null) }));

const noon = new Date(2026, 11, 12, 12, 0, 0);

describe('Pulse update time', () => {
    it('is kept in the plugin settings as an ISO time, beside the Summary times', () => {
        const settings = { aiUpdateTimestamps: { 'a.md': { summaryUpdated: '2026-12-01T00:00:00.000Z' } } };
        recordPulseUpdated(settings, 'a.md', noon);
        expect(settings.aiUpdateTimestamps['a.md']).toEqual({
            summaryUpdated: '2026-12-01T00:00:00.000Z',
            pulseUpdated: noon.toISOString()
        });
    });

    it('tells Resume which scenes were done today', () => {
        const settings: { aiUpdateTimestamps?: Record<string, { pulseUpdated?: string }> } = {};
        recordPulseUpdated(settings, 'today.md', new Date(2026, 11, 12, 0, 5));
        recordPulseUpdated(settings, 'yesterday.md', new Date(2026, 11, 11, 23, 55));
        expect(wasPulseUpdatedToday(settings, 'today.md', noon)).toBe(true);
        expect(wasPulseUpdatedToday(settings, 'yesterday.md', noon)).toBe(false);
        expect(wasPulseUpdatedToday(settings, 'never.md', noon)).toBe(false);
    });

    it('is forgotten when the scene is purged, and the Summary time is kept', () => {
        const settings = { aiUpdateTimestamps: { 'a.md': { summaryUpdated: 'x', pulseUpdated: noon.toISOString() } } };
        clearPulseUpdated(settings, 'a.md');
        expect(settings.aiUpdateTimestamps['a.md']).toEqual({ summaryUpdated: 'x' });
        expect(wasPulseUpdatedToday(settings, 'a.md', noon)).toBe(false);
    });
});

describe('a scene that has Pulse', () => {
    it('is one with saved analysis, whenever it was written', () => {
        expect(hasBeenProcessedForBeats({ currentSceneAnalysis: ['24 B / Tighten'] })).toBe(true);
        expect(hasBeenProcessedForBeats({ 'Pulse Update': 'Dec 1, 2026, 9:00 AM by Opus' })).toBe(false);
        expect(hasBeenProcessedForBeats({})).toBe(false);
    });
});

describe('saving a Pulse', () => {
    function setup(frontmatter: Record<string, unknown>) {
        const plugin = {
            settings: {},
            app: { fileManager: { processFrontMatter: vi.fn(async (_file: TFile, fn: (fm: Record<string, unknown>) => void) => fn(frontmatter)) } }
        } as unknown as RadialTimelinePlugin;
        return { plugin, file: { path: 'Book/24 Scene.md' } as TFile };
    }
    const lines = {
        previousSceneAnalysis: ['23 Echo + / Sets up the rescue'],
        currentSceneAnalysis: ['24 B / Tighten pacing', 'Pressure + / Escalates'],
        nextSceneAnalysis: []
    };

    it('writes the lines as lists and replaces the flag with a stamp', async () => {
        const frontmatter: Record<string, unknown> = { 'Pulse Update': 'Yes', nextSceneAnalysis: ['old'], 'Pulse Review Warning': 'old' };
        const { plugin, file } = setup(frontmatter);
        expect(await updateSceneAnalysis({} as Vault, file, lines, plugin, 'Opus')).toBe(true);
        expect(frontmatter.previousSceneAnalysis).toEqual(lines.previousSceneAnalysis);
        expect(frontmatter.currentSceneAnalysis).toEqual(lines.currentSceneAnalysis);
        expect(frontmatter).not.toHaveProperty('nextSceneAnalysis');
        expect(frontmatter).not.toHaveProperty('Pulse Review Warning');
        expect(isPulseStamp(frontmatter['Pulse Update'])).toBe(true);
        expect(String(frontmatter['Pulse Update']).endsWith(' by Opus')).toBe(true);
    });

    it('records the time for Resume, whatever language the stamp is written in', async () => {
        const { plugin, file } = setup({});
        await updateSceneAnalysis({} as Vault, file, lines, plugin, 'Opus');
        expect(wasPulseUpdatedToday(plugin.settings, file.path)).toBe(true);
    });

    it('records no time when the note could not be written', async () => {
        const { plugin, file } = setup({});
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.mocked(plugin.app.fileManager.processFrontMatter).mockRejectedValue(new Error('disk full'));
        expect(await updateSceneAnalysis({} as Vault, file, lines, plugin, 'Opus')).toBe(false);
        expect(wasPulseUpdatedToday(plugin.settings, file.path)).toBe(false);
    });
});

describe('purging a scene\'s Pulse', () => {
    it('removes the analysis and clears the stamp a run left in Pulse Update', () => {
        const frontmatter: Record<string, unknown> = {
            Synopsis: 'Kept',
            previousSceneAnalysis: ['a'], currentSceneAnalysis: ['b'], nextSceneAnalysis: ['c'],
            'Pulse Last Updated': 'old', 'Pulse Update': 'Dec 12, 2026, 9:00 AM by Opus'
        };
        expect(purgePulseFields(frontmatter)).toBe(true);
        expect(frontmatter).toEqual({ Synopsis: 'Kept', 'Pulse Update': null });
    });

    it.each(['Yes', true, false, null, ''])('leaves the author\'s own Pulse Update flag (%s) as it is', flag => {
        const frontmatter: Record<string, unknown> = { 'Pulse Update': flag, currentSceneAnalysis: ['b'] };
        expect(purgePulseFields(frontmatter)).toBe(true);
        expect(frontmatter).toEqual({ 'Pulse Update': flag });
    });

    it('reports nothing purged for a scene with no Pulse', () => {
        const frontmatter: Record<string, unknown> = { 'Pulse Update': 'Yes', Synopsis: 'Kept' };
        expect(purgePulseFields(frontmatter)).toBe(false);
        expect(frontmatter).toEqual({ 'Pulse Update': 'Yes', Synopsis: 'Kept' });
    });
});
