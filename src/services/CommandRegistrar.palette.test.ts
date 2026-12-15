import { describe, expect, it, vi } from 'vitest';
import { FuzzySuggestModal, type Command } from 'obsidian';
import { CommandRegistrar } from './CommandRegistrar';

function palette(betaFeatures: boolean) {
    const commands = new Map<string, Command>();
    const inquiry = { runOmnibusPass: vi.fn(), openAskEveryQuestion: vi.fn() };
    const plugin = {
        betaFeatures,
        addCommand: (command: Command) => commands.set(command.id, command),
        registerEvent: vi.fn(),
        getTimelineViews: () => [],
        getInquiryService: () => inquiry,
    };
    const app = { workspace: { on: vi.fn() } };
    const registrar = new CommandRegistrar(plugin as never, app as never); // SAFE: only command registration and Inquiry callbacks run.
    registrar['registerCommands']();
    return { commands, inquiry };
}

describe('Radial Timeline command palette', () => {
    it.each([false, true])('keeps only guided questions and Inquiry open in the palette (development build %s)', async dev => {
        const { commands, inquiry } = palette(dev);
        expect([...commands.keys()].filter(id => id.includes('inquiry'))).toEqual([
            'open-inquiry-view', 'inquiry-ask-every-question',
        ]);
        await commands.get('inquiry-ask-every-question')?.callback?.();
        expect(inquiry.openAskEveryQuestion).toHaveBeenCalledOnce();
        expect(inquiry.runOmnibusPass).not.toHaveBeenCalled();
    });

    it('leaves scene pinning to the timeline', () => {
        expect(palette(true).commands.has('toggle-pinned-scene-details')).toBe(false);
    });

    it('groups development tools in one extra entry', async () => {
        const release = palette(false).commands;
        const { commands: dev, inquiry } = palette(true);
        expect(dev.get('dev-tools')?.name).toBe('Developer tools');
        expect([...release.values()].filter(c => c.name.startsWith('Dev'))).toEqual([]);
        expect([...dev.keys()].filter(id => !release.has(id))).toEqual(['dev-tools']);
        const open = vi.spyOn(FuzzySuggestModal.prototype, 'open');
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        try {
            dev.get('dev-tools')?.callback?.();
            const picker = open.mock.contexts[0];
            expect(picker.getItems().map(item => picker.getItemText(item))).toEqual([
                'Copy performance report', 'Inquiry omnibus', 'Timeline image export (SVG / PNG)',
            ]);
            await picker.onChooseItem(picker.getItems()[1], {} as KeyboardEvent);
            expect(inquiry.runOmnibusPass).toHaveBeenCalledOnce();
            expect(inquiry.openAskEveryQuestion).not.toHaveBeenCalled();
            expect(writeText).not.toHaveBeenCalled();
            await picker.onChooseItem(picker.getItems()[0], {} as KeyboardEvent);
            expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Radial Timeline performance report'));
        } finally {
            vi.unstubAllGlobals();
            open.mockRestore();
        }
    });
});
