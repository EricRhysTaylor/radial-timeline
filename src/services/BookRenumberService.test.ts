import { describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../main';
import type { TimelineItem } from '../types';
import type { BookProfile } from '../types/settings';
import type { GetSceneDataOptions } from './SceneDataService';

const modal = vi.hoisted(() => ({
    begin: Promise.resolve(true),
    finish: [] as Array<{ message: string; isError?: boolean }>,
}));
vi.mock('../modals/DragConfirmModal', () => ({
    DragConfirmModal: class {
        waitForBegin = () => modal.begin;
        updateProgress = () => {};
        finishWithDismiss = async (message: string, isError?: boolean) => { modal.finish.push({ message, isError }); };
    },
}));
vi.mock('./SceneReorderService', async (importOriginal) => ({
    ...await importOriginal<typeof import('./SceneReorderService')>(),
    applySceneNumberUpdates: vi.fn(async () => {}),
}));

import { openBookRenumber, planBookRenumber } from './BookRenumberService';
import { applySceneNumberUpdates } from './SceneReorderService';

function bookWithBeats(id: string, folder: string, beatSystem: string): BookProfile {
    return {
        id,
        title: id,
        sourceFolder: folder,
        beatWorkspace: { loadedTabIds: ['tab'], activeTabId: 'tab', tabsById: { tab: { name: beatSystem } } },
    } as unknown as BookProfile; // SAFE: test fixture holds only the fields the renumber reads
}

const scene = (path: string): TimelineItem => ({ title: path, date: '', path, itemType: 'Scene' } as TimelineItem);
const beat = (path: string, model: string): TimelineItem => ({ title: path, date: '', path, itemType: 'Beat', 'Beat Model': model } as TimelineItem);

describe('planBookRenumber', () => {
    // The active book uses Save the Cat; the exported book uses the Hero's Journey.
    const active = bookWithBeats('active', 'Active', 'Save the Cat');
    const other = bookWithBeats('other', 'Other', "Hero's Journey");
    const otherBook: TimelineItem[] = [
        scene('Other/3 Arrival.md'),
        beat('Other/5.01 Call to Adventure.md', "Hero's Journey"),
        scene('Other/7 Return.md'),
    ];

    function pluginReading(items: TimelineItem[]) {
        const getSceneData = vi.fn(async (_options?: GetSceneDataOptions) => items);
        const plugin = {
            settings: { books: [active, other], activeBookId: 'active' },
            getSceneData,
        } as unknown as RadialTimelinePlugin; // SAFE: test double with the two members the plan uses
        return { plugin, getSceneData };
    }

    it('numbers another book with that book’s own beat system', async () => {
        const { plugin, getSceneData } = pluginReading(otherBook);
        const plan = await planBookRenumber(plugin, other);

        expect(getSceneData).toHaveBeenCalledWith({ sourcePath: 'Other', beatBook: other });
        // The Hero's Journey beat stays in the plan, numbered after the scene before it.
        expect(plan.orderedPaths).toContain('Other/5.01 Call to Adventure.md');
        expect(plan.expectedNumbersByPath['Other/5.01 Call to Adventure.md']).toBe('1.01');
        expect(plan.scenePaths).toEqual(['Other/3 Arrival.md', 'Other/7 Return.md']);
    });

    it('reads the active book with its beat system when no book is named', async () => {
        const { plugin, getSceneData } = pluginReading(otherBook);
        const plan = await planBookRenumber(plugin);

        expect(getSceneData).toHaveBeenCalledWith(undefined);
        // Save the Cat is active, so the Hero's Journey beat is not one of this book's beats.
        expect(plan.orderedPaths).not.toContain('Other/5.01 Call to Adventure.md');
    });
});

describe('openBookRenumber', () => {
    const scenesNamed = (...paths: string[]) => paths.map(scene);

    function pluginWith(reads: TimelineItem[][]) {
        let call = 0;
        return {
            settings: { books: [], activeBookId: undefined },
            getSceneData: vi.fn(async () => reads[Math.min(call++, reads.length - 1)]),
            refreshTimelineIfNeeded: vi.fn(),
        } as unknown as RadialTimelinePlugin; // SAFE: test double with the members the renumber uses
    }

    it('renames nothing when the book changed after the list was shown', async () => {
        modal.finish.length = 0;
        vi.mocked(applySceneNumberUpdates).mockClear();
        // Listed: one scene to rename. By Begin, a second scene was added.
        const plugin = pluginWith([
            scenesNamed('Book/2 A.md'),
            scenesNamed('Book/2 A.md', 'Book/5 B.md'),
        ]);

        await openBookRenumber(plugin);

        expect(applySceneNumberUpdates).not.toHaveBeenCalled();
        expect(modal.finish).toHaveLength(1);
        expect(modal.finish[0].isError).toBe(true);
    });

    it('renames the listed notes when the book is unchanged', async () => {
        modal.finish.length = 0;
        vi.mocked(applySceneNumberUpdates).mockClear();
        const plugin = pluginWith([scenesNamed('Book/2 A.md')]);

        await openBookRenumber(plugin);

        expect(applySceneNumberUpdates).toHaveBeenCalledTimes(1);
        expect(modal.finish[0].isError).toBeFalsy();
    });

    it('opens one Renumber window at a time', async () => {
        vi.mocked(applySceneNumberUpdates).mockClear();
        let begin: (value: boolean) => void = () => {};
        modal.begin = new Promise(resolve => { begin = resolve; });
        const plugin = pluginWith([scenesNamed('Book/2 A.md')]);

        const first = openBookRenumber(plugin);
        await vi.waitFor(() => expect(plugin.getSceneData).toHaveBeenCalledTimes(1));
        await openBookRenumber(plugin);
        // The second call read nothing: it stopped at once.
        expect(plugin.getSceneData).toHaveBeenCalledTimes(1);

        begin(false);
        await first;
        modal.begin = Promise.resolve(true);
    });
});
