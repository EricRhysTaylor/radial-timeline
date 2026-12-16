import { describe, expect, it } from 'vitest';
import { syncGossamerPresentationState } from './GossamerCommands';

/**
 * A beat deleted in Settings → Story beats → Design leaves its note, and the
 * note keeps its Gossamer scores. Gossamer stops scoring that beat. A renamed
 * beat is not deleted: Gossamer keeps scoring it under its note.
 */
function settingsWith(names: string[], beatEdits?: unknown) {
    return {
        activeBookId: 'book',
        books: [{
            id: 'book',
            title: 'The Valley of Fear',
            sourceFolder: 'Valley',
            beatWorkspace: {
                activeTabId: 'tab',
                loadedTabIds: ['tab'],
                tabsById: { tab: { tabId: 'tab', name: 'Mystery and Revelation', beats: names.map((name, i) => ({ name, act: i < 2 ? 1 : 2 })), beatEdits } },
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
    beat('3.01 The Birlstone Murder', 40),
    beat('11.01 Terror Defeats the Law', 60),
];

async function scoredBeats(settings: ReturnType<typeof settingsWith>): Promise<string[]> {
    const plugin = { settings, gossamerLatestOnly: false, gossamerVisibleRunIds: [] as string[] };
    const runs = await syncGossamerPresentationState(plugin as never, scenes as never);
    return runs.current.beats.map((entry) => `${entry.beat}:${entry.score}`);
}

describe('Gossamer after Design edits to the beat set', () => {
    it('stops scoring a deleted beat, and leaves its score in the note', async () => {
        const settings = settingsWith(
            ['1.01 The Coded Warning', '3.01 The Birlstone Murder'],
            { schema: 1, deletedNoteKeys: ['terror defeats the law'], renamedFrom: {} },
        );
        const beats = await scoredBeats(settings);
        expect(beats).toHaveLength(2);
        expect(beats.some((name) => name.includes('Terror'))).toBe(false);
        expect(scenes[3].Gossamer1).toBe(60);
    });

    it('keeps scoring a renamed beat under its note', async () => {
        const settings = settingsWith(
            ['1.01 The Coded Warning', '3.01 The Birlstone Murder at the Manor', '11.01 Terror Defeats the Law'],
            { schema: 1, deletedNoteKeys: [], renamedFrom: { 'the birlstone murder at the manor': 'Valley/3.01 The Birlstone Murder.md' } },
        );
        const beats = await scoredBeats(settings);
        expect(beats).toHaveLength(3);
        expect(beats.some((name) => name.includes('Birlstone') && name.endsWith(':40'))).toBe(true);
    });

    it('scores a deleted beat again once the set has a beat with its name', async () => {
        const settings = settingsWith(
            ['1.01 The Coded Warning', '3.01 The Birlstone Murder', '11.01 Terror Defeats the Law'],
            { schema: 1, deletedNoteKeys: ['terror defeats the law'], renamedFrom: {} },
        );
        expect(await scoredBeats(settings)).toHaveLength(3);
    });

    it('ignores stored edits from another schema', async () => {
        const settings = settingsWith(
            ['1.01 The Coded Warning', '3.01 The Birlstone Murder'],
            { schema: 2, deletedNoteKeys: ['terror defeats the law'], renamedFrom: {} },
        );
        expect(await scoredBeats(settings)).toHaveLength(3);
    });
});
