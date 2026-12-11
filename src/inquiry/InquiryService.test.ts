import { describe, expect, it, vi } from 'vitest';
import { InquiryService } from './InquiryService';
import { InquiryView } from './InquiryView';

/**
 * After a restart Obsidian restores the Inquiry tab in the background. A
 * command that reveals it must wait until the view has finished opening
 * (sessions loaded, glyph drawn) before it acts on the view.
 */

function setup() {
    let finishOpening!: (ok: boolean) => void;
    const opening = new Promise<boolean>(resolve => { finishOpening = resolve; });
    const view = Object.assign(Object.create(InquiryView.prototype), {
        whenOpened: () => opening,
        openAskEveryQuestion: vi.fn().mockResolvedValue(undefined),
        runOmnibusPass: vi.fn().mockResolvedValue(undefined),
    }) as { openAskEveryQuestion: ReturnType<typeof vi.fn>; runOmnibusPass: ReturnType<typeof vi.fn> }; // SAFE: the view's opening and command entry points only
    const leaf = { view, loadIfDeferred: vi.fn().mockResolvedValue(undefined) };
    const app = { workspace: { getLeavesOfType: () => [leaf], revealLeaf: vi.fn().mockResolvedValue(undefined) } };
    const plugin = { settings: { enableAiSceneAnalysis: true } };
    const service = new InquiryService(app as never, plugin as never); // SAFE: workspace and settings seams only
    return { service, view, finishOpening };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe('InquiryService waits for a restored Inquiry tab', () => {
    it('opens Ask every question only once the view has finished opening', async () => {
        const { service, view, finishOpening } = setup();
        const done = service.openAskEveryQuestion();
        await settle();
        expect(view.openAskEveryQuestion).not.toHaveBeenCalled();
        finishOpening(true);
        await done;
        expect(view.openAskEveryQuestion).toHaveBeenCalledTimes(1);
    });

    it('does not open the card on a view that failed to open', async () => {
        const { service, view, finishOpening } = setup();
        const done = service.openAskEveryQuestion();
        finishOpening(false);
        await done;
        expect(view.openAskEveryQuestion).not.toHaveBeenCalled();
    });

    it('starts the Omnibus pass only once the view has finished opening', async () => {
        const { service, view, finishOpening } = setup();
        const done = service.runOmnibusPass();
        await settle();
        expect(view.runOmnibusPass).not.toHaveBeenCalled();
        finishOpening(true);
        await done;
        expect(view.runOmnibusPass).toHaveBeenCalledTimes(1);
    });
});
