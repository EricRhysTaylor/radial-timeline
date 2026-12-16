import { describe, expect, it } from 'vitest';
import { syncGossamerPresentationState } from './GossamerCommands';
import { keepBeatsInActiveSet } from './utils/beatSystemState';

/**
 * A beat deleted in Settings → Story beats → Design leaves its note, and the
 * note keeps its Gossamer scores. Gossamer must stop scoring that beat.
 */
function settingsWithBeats(names: string[]) {
    return {
        activeBookId: 'book',
        books: [{
            id: 'book',
            title: 'The Valley of Fear',
            sourceFolder: 'Valley',
            beatWorkspace: {
                activeTabId: 'tab',
                loadedTabIds: ['tab'],
                tabsById: { tab: { tabId: 'tab', name: 'Mystery and Revelation', beats: names.map((name, i) => ({ name, act: i < 2 ? 1 : 2 })) } },
            },
        }],
    };
}

function beat(file: string, score: number) {
    return {
        itemType: 'Beat',
        title: file,
        path: `Valley/${file}.md`,
        'Beat Model': 'Mystery and Revelation',
        Gossamer1: score,
        GossamerRunId1: 'run-1',
        GossamerCreatedAt1: '2026-12-15T10:00:00.000Z',
    };
}

const scenes = [
    { itemType: 'Scene', title: '1 Birlstone', path: 'Valley/1 Birlstone.md' },
    beat('1.01 The Coded Warning', 20),
    beat('3.01 The Birlstone Murder at the Manor', 40),
    beat('11.01 Terror Defeats the Law', 60),
];

describe('Gossamer after a beat is deleted from the beat set', () => {
    it('leaves the deleted beat out of the run, and keeps scenes', () => {
        const settings = settingsWithBeats(['1.01 The Coded Warning', '3.01 The Birlstone Murder at the Manor']);
        const kept = keepBeatsInActiveSet(scenes, settings);
        expect(kept.map((item) => item.title)).toEqual([
            '1 Birlstone', '1.01 The Coded Warning', '3.01 The Birlstone Murder at the Manor',
        ]);
    });

    it('builds the Gossamer run without the deleted beat, and leaves its score in the note', async () => {
        const plugin = {
            settings: settingsWithBeats(['1.01 The Coded Warning', '3.01 The Birlstone Murder at the Manor']),
            gossamerLatestOnly: false,
            gossamerVisibleRunIds: [] as string[],
        };
        const runs = await syncGossamerPresentationState(plugin as never, scenes as never);
        const beatNames = runs.current.beats.map((entry) => entry.beat);
        expect(beatNames).toHaveLength(2);
        expect(beatNames.some((name) => name.includes('Terror'))).toBe(false);
        expect(scenes[3].Gossamer1).toBe(60);
    });

    it('scores every beat note when no beat set is open', () => {
        const kept = keepBeatsInActiveSet(scenes, { books: [], activeBookId: undefined });
        expect(kept).toHaveLength(4);
    });
});
