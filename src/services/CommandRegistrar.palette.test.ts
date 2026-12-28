import { afterEach, describe, expect, it, vi } from 'vitest';
import * as obsidian from 'obsidian';
import type { Command } from 'obsidian';
import { ManuscriptOptionsModal } from '../modals/ManuscriptOptionsModal';
import { TimelineImageExportModal } from '../modals/TimelineImageExportModal';
import { DevToolsPicker } from './DevToolsPicker';
import { TimelineExportService } from './export/TimelineExportService';
import { CommandRegistrar } from './CommandRegistrar';
import { SceneAnalysisService } from './SceneAnalysisService';
import { DEFAULT_SETTINGS } from '../settings/defaults';

function palette(betaFeatures: boolean) {
    const commands = new Map<string, Command>();
    const inquiry = { runOmnibusPass: vi.fn(), openAskEveryQuestion: vi.fn() };
    const app = { workspace: { on: vi.fn() } };
    const plugin = {
        app,
        betaFeatures,
        addCommand: (command: Command) => commands.set(command.id, command),
        registerEvent: vi.fn(),
        getTimelineViews: () => [],
        getInquiryService: () => inquiry,
    };
    const registrar = new CommandRegistrar(plugin as never, app as never); // SAFE: only command registration and Inquiry callbacks run.
    registrar['registerCommands']();
    return { commands, inquiry };
}

describe('Radial Timeline command palette', () => {
    it.each([false, true])('offers the Inquiry tour, open and guided questions in the palette (development build %s)', async dev => {
        const { commands, inquiry } = palette(dev);
        expect([...commands.keys()].filter(id => id.includes('inquiry'))).toEqual([
            'inquiry-quick-tour', 'open-inquiry-view', 'inquiry-ask-every-question',
        ]);
        await commands.get('inquiry-ask-every-question')?.callback?.();
        expect(inquiry.openAskEveryQuestion).toHaveBeenCalledOnce();
        expect(inquiry.runOmnibusPass).not.toHaveBeenCalled();
    });

    it('lists AI activity under AI and preserves the existing hotkey ID', () => {
        expect(palette(false).commands.get('show-ai-activity')?.name).toBe('AI activity');
    });

    it('offers no Inquiry or AI activity on an iPad, and keeps the timeline and export', () => {
        const desktop = palette(false).commands;
        obsidian.Platform.isMobile = true;
        try {
            const tablet = palette(false).commands;
            expect([...desktop.keys()].filter(id => !tablet.has(id))).toEqual([
                'inquiry-quick-tour', 'open-inquiry-view', 'inquiry-ask-every-question', 'show-ai-activity',
            ]);
            expect(tablet.has('open-timeline-view')).toBe(true);
            expect(desktop.get('manuscript-export')?.name).toBe('Export to PDF, Word, Markdown');
            expect(tablet.get('manuscript-export')?.name).toBe('Export to Markdown');
            expect(tablet.has('timeline-quick-tour')).toBe(true);
        } finally {
            obsidian.Platform.isMobile = false;
        }
    });

    it('on an iPad, opens the exporter and offers no Pulse linking', () => {
        const open = vi.spyOn(ManuscriptOptionsModal.prototype, 'open').mockImplementation(() => undefined);
        const linking = () => {
            const commands = new Map<string, Command>();
            new SceneAnalysisService({ addCommand: (command: Command) => commands.set(command.id, command) } as never).registerCommands(); // SAFE: only command registration runs
            return commands.get('link-existing-pulse-findings')?.checkCallback?.(true);
        };
        expect(linking()).toBe(true);
        obsidian.Platform.isMobile = true;
        try {
            const registrar = new CommandRegistrar({ app: {}, settings: { ...DEFAULT_SETTINGS } } as never, {} as never); // SAFE: the window is built, never drawn
            registrar.openManuscriptExportModal();
            expect(open).toHaveBeenCalledOnce();
            expect(linking()).toBe(false);
        } finally {
            obsidian.Platform.isMobile = false;
        }
    });

    it('leaves scene pinning to the timeline', () => {
        expect(palette(true).commands.has('toggle-pinned-scene-details')).toBe(false);
    });

    function openTools() {
        const { commands, inquiry } = palette(true);
        const open = vi.spyOn(DevToolsPicker.prototype, 'open');
        commands.get('dev-tools')?.callback?.();
        expect(open).toHaveBeenCalledOnce();
        return { commands, inquiry, picker: open.mock.contexts[0] };
    }

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('groups development tools in one extra entry', async () => {
        const release = palette(false).commands;
        const { commands: dev, inquiry, picker } = openTools();
        expect(dev.get('dev-tools')?.name).toBe('Developer tools');
        expect([...release.values()].filter(c => c.name.startsWith('Dev'))).toEqual([]);
        expect([...dev.keys()].filter(id => !release.has(id))).toEqual(['dev-tools']);
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        expect(picker.getItems().map(item => picker.getItemText(item))).toEqual([
            'Copy performance report', 'Inquiry omnibus', 'Timeline image export (SVG / PNG)',
        ]);
        await picker.onChooseItem(picker.getItems()[1]);
        expect(inquiry.runOmnibusPass).toHaveBeenCalledOnce();
        expect(inquiry.openAskEveryQuestion).not.toHaveBeenCalled();
        expect(writeText).not.toHaveBeenCalled();
        await picker.onChooseItem(picker.getItems()[0]);
        expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Radial Timeline performance report'));
    });

    it('waits for the image choice and passes the selected format and scale to export', async () => {
        const { picker } = openTools();
        const open = vi.spyOn(TimelineImageExportModal.prototype, 'open');
        const exportImage = vi.spyOn(TimelineExportService.prototype, 'exportImage').mockResolvedValue(undefined);
        await picker.onChooseItem(picker.getItems()[2]);
        expect(open).toHaveBeenCalledOnce();
        expect(exportImage).not.toHaveBeenCalled();
        await open.mock.contexts[0]['handleChoice']({ format: 'png', scale: 2 });
        expect(exportImage).toHaveBeenCalledExactlyOnceWith('png', 2);
    });

    it('reports failed clipboard and Omnibus requests in the picker', async () => {
        const { picker, inquiry } = openTools();
        const notice = vi.spyOn(obsidian, 'Notice');
        const writeText = vi.fn().mockRejectedValue(new Error('Clipboard unavailable'));
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        inquiry.runOmnibusPass.mockRejectedValue(new Error('Cannot open view'));
        await picker.onChooseItem('copyPerformanceReport');
        await picker.onChooseItem('inquiryOmnibusPass');
        expect(notice).toHaveBeenCalledTimes(2);
        expect(notice).toHaveBeenNthCalledWith(1, expect.stringMatching(/Copy performance report.*Clipboard unavailable/));
        expect(notice).toHaveBeenNthCalledWith(2, expect.stringMatching(/Inquiry omnibus.*Cannot open view/));
    });

    it('reports an unexpected export failure after the picker has closed', async () => {
        const { picker } = openTools();
        const notice = vi.spyOn(obsidian, 'Notice');
        const open = vi.spyOn(TimelineImageExportModal.prototype, 'open');
        vi.spyOn(TimelineExportService.prototype, 'exportImage').mockRejectedValue(new Error('View closed'));
        await picker.onChooseItem('exportTimelineImage');
        await open.mock.contexts[0]['handleChoice']({ format: 'svg', scale: 1 });
        expect(notice).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/Timeline image export.*View closed/));
    });
});
