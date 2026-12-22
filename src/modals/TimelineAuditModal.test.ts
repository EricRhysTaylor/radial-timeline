import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { Platform } from 'obsidian';
import type { FakeElement } from '../../tests/mocks/fakeDom';
import { TimelineAuditModal } from './TimelineAuditModal';

vi.mock('../../tests/mocks/obsidian', async (original) => {
    const dom = await import('../../tests/mocks/fakeDom');
    return { ...await original<object>(), Modal: dom.FakeModal, ButtonComponent: dom.FakeButton, Notice: dom.FakeNotice };
});
vi.mock('../ui/aiSetup', () => ({ checkAiAction: vi.fn() }));

/** Every word in the dialog, once its check of the dates has finished. */
function dialogText(): string {
    const plugin = { settings: { enableAiSceneAnalysis: false, aiSettings: { provider: 'anthropic' } }, getActiveBookTitle: () => 'Emma' };
    const modal = new TimelineAuditModal({} as never, plugin as never); // SAFE: only drawing a finished check runs
    const internal = modal as unknown as { result: unknown; render(): void; contentEl: FakeElement }; // SAFE: the private result and drawing
    internal.result = { findings: [], stats: { totalScenes: 3, missingWhen: 0 } };
    internal.render();
    const words = (el: FakeElement): string => [el.text, ...el.children.map(words)].join(' ');
    return words(internal.contentEl);
}

describe('Date audit', () => {
    afterEach(() => { Platform.isMobile = false; });

    it('offers the AI scan on a Mac or PC only, and checks the dates everywhere', () => {
        expect(dialogText()).toContain('AI scan');
        Platform.isMobile = true;
        const onIpad = dialogText();
        expect(onIpad).toContain('Date audit');
        expect(onIpad).toContain('3 scenes');
        expect(onIpad).not.toMatch(/\bAI\b/i);
    });
});

describe('The subplot and character key icon', () => {
    it('is lit while the key shows, in the look of the scene details button beside it', () => {
        const css = readFileSync('src/styles/timeline.css', 'utf8');
        expect(css).toMatch(/subplot-key__trigger\.clickable-icon\[aria-expanded="true"\],\n\.ert-scene-details-toggle\.clickable-icon\[aria-pressed="true"\] \{\n {2}color: var\(--text-accent\);/);
    });
});
