import { describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../src/main';
import type { TimelineItem } from '../src/types';
import { writeGossamerScores } from '../src/GossamerCommands';
import { createInMemoryApp } from './helpers/inMemoryObsidian';

// The writer the Gossamer API run uses to put accepted scores into beat notes.
const beatNote = (title: string) => `---\nClass: Beat\nBeat Model: Save The Cat\nTitle: ${title}\n---\n`;
const plotBeats = [
    { title: '1.01 Opening Image', path: 'Books/BookA/Beats/1.01 Opening Image.md', itemType: 'Beat' },
    { title: '2.01 Catalyst', path: 'Books/BookA/Beats/2.01 Catalyst.md', itemType: 'Beat' },
] as TimelineItem[];

function setup() {
    const app = createInMemoryApp({
        'Books/BookA/Beats/1.01 Opening Image.md': beatNote('Opening Image'),
        'Books/BookA/Beats/2.01 Catalyst.md': beatNote('Catalyst'),
    });
    const plugin = {
        app,
        getSceneData: async () => [],
        gossamerLatestOnly: true,
        gossamerVisibleRunIds: [],
        saveGossamerRunFilterState: vi.fn(),
        getTimelineViews: () => [],
    } as unknown as RadialTimelinePlugin;
    return { app, plugin };
}

describe('writeGossamerScores', () => {
    it('writes each accepted score into its beat note, with the run and who produced it', async () => {
        const { app, plugin } = setup();
        const result = await writeGossamerScores(plugin, {
            plotBeats,
            signal: 'tension',
            provider: 'anthropic',
            model: 'claude-opus-5-5',
            attribution: 'Claude Opus 5.5',
            scores: [
                { beatName: 'Opening Image', signal: 'tension', score: 22, justification: 'Quiet unease on the station.' },
                { beatName: 'Catalyst', signal: 'tension', score: 61, justification: 'The distress call lands.' },
            ],
        });

        expect(result.updateCount).toBe(2);
        expect(result.unmatchedBeats).toEqual([]);
        const catalyst = await app.vault.adapter.read('Books/BookA/Beats/2.01 Catalyst.md');
        expect(catalyst).toContain('Gossamer1: 61');
        expect(catalyst).toContain('Gossamer1 Justification: The distress call lands.');
        expect(catalyst).toContain('GossamerProvider1: anthropic');
        expect(catalyst).toContain('GossamerModel1: claude-opus-5-5');
        expect(catalyst).toMatch(/Gossamer Last Updated: .* by Claude Opus 5\.5/);
    });

    it('reports a beat whose note is missing instead of writing it elsewhere', async () => {
        const { app, plugin } = setup();
        const result = await writeGossamerScores(plugin, {
            plotBeats: [plotBeats[0]],
            signal: 'tension',
            provider: 'anthropic',
            model: 'claude-opus-5-5',
            attribution: 'Claude Opus 5.5',
            scores: [
                { beatName: 'Opening Image', signal: 'tension', score: 22, justification: 'Quiet.' },
                { beatName: 'Catalyst', signal: 'tension', score: 61, justification: 'The call.' },
            ],
        });

        expect(result.unmatchedBeats).toEqual(['Catalyst']);
        expect(await app.vault.adapter.read('Books/BookA/Beats/2.01 Catalyst.md')).not.toContain('Gossamer1');
    });
});
