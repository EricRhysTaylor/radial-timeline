/**
 * Settings → Core → the completion card on a finished book. Settings draws
 * this card every time it draws itself. A save on every draw rewrites
 * data.json, Obsidian then draws the open Settings page again, and the two
 * never stop: on a finished book Settings redrew about once a second, and
 * each redraw asked the Local model for a new check.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../tests/mocks/obsidian', async (original) => {
    const dom = await import('../../../tests/mocks/fakeDom');
    return {
        ...await original<typeof import('../../../tests/mocks/obsidian')>(),
        Setting: dom.FakeSetting,
        Notice: dom.FakeNotice
    };
});

import type { App } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import { FakeElement, resetFakeDom } from '../../../tests/mocks/fakeDom';
import { renderCompletionEstimatePreview } from './ProgressSection';

function finishedBook(expanded: boolean | undefined) {
    const saveSettings = vi.fn(async () => {});
    const plugin = {
        settings: { coreCompletionPreviewExpanded: expanded },
        lastSceneData: [{ itemType: 'Scene', title: '15 Epilogue', status: 'Complete', 'Publish Stage': 'Press' }],
        calculateCompletionEstimate: () => null,
        milestonesService: { detectMilestone: () => ({ type: 'book-complete' }) },
        saveSettings
    };
    return { plugin, saveSettings };
}

async function drawSettings(plugin: unknown): Promise<FakeElement> {
    const containerEl = new FakeElement();
    renderCompletionEstimatePreview({
        app: {} as App,
        plugin: plugin as RadialTimelinePlugin,
        containerEl: containerEl as unknown as HTMLElement // SAFE: the fake element stands in for the Settings container
    });
    await Promise.resolve();
    return containerEl;
}

beforeEach(() => resetFakeDom());

describe('completion card on a finished book', () => {
    it('saves nothing when Settings draws it again and again', async () => {
        const { plugin, saveSettings } = finishedBook(true);
        for (let draw = 0; draw < 5; draw += 1) {
            const card = await drawSettings(plugin);
            expect(card.find('ert-completion-preview-book-complete')).toHaveLength(1);
        }
        expect(saveSettings).not.toHaveBeenCalled();
    });

    it('opens a collapsed card once, and saves that once', async () => {
        const { plugin, saveSettings } = finishedBook(false);
        await drawSettings(plugin);
        await drawSettings(plugin);
        await drawSettings(plugin);
        expect(plugin.settings.coreCompletionPreviewExpanded).toBe(true);
        expect(saveSettings).toHaveBeenCalledOnce();
    });
});
