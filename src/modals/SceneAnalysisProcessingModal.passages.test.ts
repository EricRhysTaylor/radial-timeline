import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { FakeElement, FakeModal, resetFakeDom } from '../../tests/mocks/fakeDom';
import { revokePulsePermission } from '../sceneAnalysis/pulseRunGuard';
import { getCredential } from '../ai/credentials/credentials';
import { AiActivity } from '../ai/activity/aiActivity';
import { SceneAnalysisProcessingModal } from './SceneAnalysisProcessingModal';

const dom = vi.hoisted(() => ({
    selects: [] as FakeElement[]
}));

vi.mock('../../tests/mocks/obsidian', async importOriginal => {
    const actual = await importOriginal<typeof import('obsidian')>();
    const fake = await import('../../tests/mocks/fakeDom');
    class FakeSelect extends fake.FakeElement {
        isConnected = true;
        private onChangeCb?: (value: string) => void;
        constructor() { super('select'); }
        override createEl(tag: string, options?: { value?: string; text?: string } | string) {
            const child = super.createEl(tag, typeof options === 'string' ? options : { text: options?.text });
            if (options && typeof options !== 'string' && options.value !== undefined) child.value = options.value;
            if (tag === 'option' && !this.value) this.value = child.value;
            return child;
        }
        override empty() {
            super.empty();
            this.value = '';
        }
        get options() { return this.children; }
        setChange(cb: (value: string) => void) { this.onChangeCb = cb; }
        pick(value: string) {
            this.value = value;
            this.onChangeCb?.(value);
        }
    }
    class FakeSelectDropdown {
        selectEl: FakeSelect;
        private cb?: (value: string) => void;
        constructor(parent: FakeElement) {
            this.selectEl = new FakeSelect();
            this.selectEl.parent = parent;
            parent.children.push(this.selectEl);
            dom.selects.push(this.selectEl);
        }
        addOption(value: string, label: string) {
            this.selectEl.createEl('option', { value, text: label });
            return this;
        }
        setValue(value: string) { this.selectEl.value = value; return this; }
        getValue() { return this.selectEl.value; }
        onChange(cb: (value: string) => void) {
            this.cb = cb;
            this.selectEl.setChange(value => this.cb?.(value));
            return this;
        }
    }
    return {
        ...actual,
        Modal: fake.FakeModal,
        ButtonComponent: fake.FakeButton,
        DropdownComponent: FakeSelectDropdown,
        Notice: fake.FakeNotice,
        setIcon: vi.fn()
    };
});
vi.mock('../utils/domTooltip', () => ({ setTooltip: vi.fn(), setAccessibleLabel: vi.fn() }));
vi.mock('../ai/credentials/credentials', () => ({ getCredential: vi.fn() }));

class ContentElement extends FakeElement {
    querySelectorAll(): FakeElement[] { return []; }
    override createDiv(options?: Parameters<FakeElement['createDiv']>[0]): FakeElement {
        const el = super.createDiv(options);
        Object.assign(el, { querySelectorAll: () => [] });
        return el;
    }
}

beforeEach(() => {
    vi.clearAllMocks();
    resetFakeDom();
    dom.selects = [];
    vi.mocked(getCredential).mockResolvedValue('');
    vi.stubGlobal('window', { requestAnimationFrame: (callback: () => void) => { callback(); return 1; }, cancelAnimationFrame: vi.fn() });
});

describe('SceneAnalysisProcessingModal passage routing', () => {
    it('shows the schema-capable model for an OpenAI latestPro analysis', () => {
        const plugin = { settings: { aiSettings: { provider: 'openai', modelPolicy: { type: 'latestPro' } } } } as RadialTimelinePlugin;
        const modal = new SceneAnalysisProcessingModal({} as App, plugin, async () => 1, vi.fn());
        expect(modal['getActiveModelDisplayName']()).toContain('Sol');
    });

    it('snapshots normalized aiSettings so retired model migration does not silently cancel AI passage lookup', async () => {
        vi.mocked(getCredential).mockImplementation(async (_, provider) => provider === 'openai' ? 'sk-test' : '');
        const plugin = {
            settings: {
                enableAiSceneAnalysis: true,
                pulsePassageDefault: 'luna',
                logApiInteractions: false,
                aiSettings: {
                    version: 1,
                    provider: 'anthropic',
                    modelPolicy: { type: 'pinned', pinnedAlias: 'claude-haiku-4-5' }
                }
            }
        } as unknown as RadialTimelinePlugin;
        const modal = new SceneAnalysisProcessingModal({} as App, plugin, async () => 1, vi.fn());
        Object.assign(modal, { contentEl: new ContentElement(), titleEl: new FakeElement() });
        const container = new FakeElement();
        (modal as unknown as { addPassageChoice(parent: FakeElement, onChange: () => void): void })
            .addPassageChoice(container, vi.fn());
        await vi.waitFor(() => expect(modal.passageLookup?.model).toBe('luna'));
        expect(modal.passageLookup).toEqual({
            model: 'luna',
            config: JSON.stringify(plugin.settings.aiSettings)
        });
    });

    it('syncs passageLookup to visible Local AI immediately even while cloud credential loading is delayed', () => {
        vi.mocked(getCredential).mockImplementation(() => new Promise(() => undefined));
        const plugin = {
            settings: {
                enableAiSceneAnalysis: true,
                pulsePassageDefault: 'pulse',
                logApiInteractions: false,
                aiSettings: {
                    version: 1,
                    provider: 'ollama',
                    modelPolicy: { type: 'latestStable' },
                    localLlm: { enabled: true, backend: 'ollama', baseUrl: 'http://localhost:11434/v1', defaultModelId: 'qwen3' }
                }
            }
        } as unknown as RadialTimelinePlugin;
        const modal = new SceneAnalysisProcessingModal({} as App, plugin, async () => 1, vi.fn());
        Object.assign(modal, { contentEl: new ContentElement(), titleEl: new FakeElement() });
        const container = new FakeElement();
        (modal as unknown as { addPassageChoice(parent: FakeElement, onChange: () => void): void })
            .addPassageChoice(container, vi.fn());
        expect(dom.selects[0].value).toBe('pulse');
        expect(modal.passageLookup?.model).toBe('pulse');
    });

    it('does not let delayed credential loading change passageLookup after Start opens large-batch confirmation', async () => {
        let release!: (value: string) => void;
        vi.mocked(getCredential).mockImplementation((_plugin, provider) =>
            provider === 'openai' ? new Promise(resolve => { release = resolve; }) : Promise.resolve(''));
        const plugin = {
            settings: {
                enableAiSceneAnalysis: true,
                pulsePassageDefault: 'luna',
                logApiInteractions: false,
                aiSettings: { version: 1, provider: 'anthropic', modelPolicy: { type: 'latestStable' } }
            },
            aiActivity: new AiActivity()
        } as unknown as RadialTimelinePlugin;
        const modal = new SceneAnalysisProcessingModal({} as App, plugin, async () => 60, vi.fn());
        Object.assign(modal, { contentEl: new ContentElement(), titleEl: new FakeElement() });
        modal.open();
        expect(modal.passageLookup?.model).toBe('script');
        await Promise.resolve();
        await modal.contentEl.buttonNamed('Run Pulse').click();
        expect(FakeModal.opened).toHaveLength(2);
        release('sk-test');
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(modal.passageLookup?.model).toBe('script');
    });
});

function startFixture(count: () => Promise<number | string[]>, key: () => Promise<string> = async () => '') {
    vi.mocked(getCredential).mockImplementation((_plugin, provider) => provider === 'openai' ? key() : Promise.resolve(''));
    const plugin = {
        settings: {
            enableAiSceneAnalysis: true, pulsePassageDefault: 'luna',
            aiSettings: { version: 1, provider: 'anthropic', modelPolicy: { type: 'latestStable' } }
        },
        aiActivity: new AiActivity()
    } as unknown as RadialTimelinePlugin;
    const run = vi.fn(async () => {});
    const modal = new SceneAnalysisProcessingModal({} as App, plugin, count, run);
    Object.assign(modal, {
        contentEl: new ContentElement(), titleEl: new FakeElement(),
        showProgressView: vi.fn(), showCompletionSummary: vi.fn()
    });
    modal.open();
    return { modal, plugin, run, start: async () => {
        await Promise.resolve();
        return modal.contentEl.buttonNamed('Run Pulse').click();
    } };
}

it('offers Refresh summaries as the primary action for Summary refresh', async () => {
    const plugin = {
        settings: { aiSettings: { version: 1, provider: 'anthropic', modelPolicy: { type: 'latestStable' } } },
        aiActivity: new AiActivity()
    } as unknown as RadialTimelinePlugin;
    const modal = new SceneAnalysisProcessingModal({} as App, plugin, async () => 1, vi.fn(), true, undefined, false, 'synopsis');
    Object.assign(modal, { contentEl: new ContentElement(), titleEl: new FakeElement() });
    modal.open();
    await Promise.resolve();
    expect(modal.contentEl.buttons.map(button => button.text)).toEqual(['Cancel', 'Refresh summaries']);
});

describe('Pulse start authorization', () => {
    it('keeps passage selection in the Pulse run without a separate saved-links button', async () => {
        const { modal } = startFixture(async () => 1);
        await Promise.resolve();
        expect(modal.contentEl.buttons.map(button => button.text)).toEqual(['Purge all pulse', 'Cancel', 'Run Pulse']);
        expect(dom.selects).toHaveLength(1);
    });

    it('does not approve a replacement scene or a larger scope than displayed', async () => {
        for (const [shown, changed] of [[1, 20], [['a.md'], ['b.md']], [['a.md'], ['a.md', 'b.md']]]) {
            const { start, run } = startFixture(vi.fn().mockResolvedValueOnce(shown).mockResolvedValue(changed));
            await start();
            expect(run).not.toHaveBeenCalled();
        }
    });
    it('checks the actual processing queue against the preview, even at the same count', async () => {
        const { start, run, modal } = startFixture(async () => ['a.md']);
        const checked = vi.fn();
        run.mockImplementationOnce(async () => {
            expect(() => modal.setProcessingQueue([{ id: 'b.md', label: 'B' }])).toThrow();
            checked();
        });
        await start();
        expect(checked).toHaveBeenCalledOnce();
    });
    it('blocks provider drift before Start and synopsis changes during confirmation', async () => {
        const first = startFixture(async () => 1);
        first.plugin.settings.aiSettings!.provider = 'openai';
        await first.start();
        expect(first.run).not.toHaveBeenCalled();
        const second = startFixture(async () => 60);
        await second.start();
        second.plugin.settings.alsoUpdateSynopsis = true;
        await FakeModal.opened.at(-1)!.contentEl.buttonNamed('Continue').click();
        expect(second.run).not.toHaveBeenCalled();
    });

    it.each([1, 60])('discards a pending count of %i after Cancel, even if reopened', async count => {
        let resolve!: (value: number) => void;
        const { modal, start, run } = startFixture(vi.fn<() => Promise<number>>()
            .mockResolvedValueOnce(count).mockImplementationOnce(() => new Promise(done => { resolve = done; })).mockResolvedValue(count));
        const pending = start();
        await Promise.resolve();
        await modal.contentEl.buttonNamed('Cancel').click();
        modal.open();
        resolve(count);
        await pending;
        expect(run).not.toHaveBeenCalled();
        expect(FakeModal.opened).toHaveLength(2);
    });

    it('discards the large batch approval when its parent closes', async () => {
        const { modal, start, run } = startFixture(async () => 60);
        await start();
        const confirmation = FakeModal.opened[1];
        modal.close();
        expect(confirmation.isOpen).toBe(false);
        await confirmation.contentEl.buttonNamed('Continue').click();
        expect(run).not.toHaveBeenCalled();
    });

    it('preserves the visible choice and offers late keys after dismissing confirmation', async () => {
        let release!: (value: string) => void;
        const { modal, start, run } = startFixture(async () => 60, () => new Promise(done => { release = done; }));
        await start();
        release('sk-test');
        await vi.waitFor(() => expect(dom.selects[0].children.map(o => o.value)).toContain('luna'));
        expect(modal.passageLookup?.model).toBe('script');
        FakeModal.opened[1].close();
        expect(run).not.toHaveBeenCalled();
        expect(dom.selects[0].value).toBe('script');
        expect(dom.selects[0].children.map(o => o.value)).toContain('luna');
    });

    it('allows just one start and keeps a running job active when minimized', async () => {
        let finish!: () => void;
        const { modal, start, run } = startFixture(async () => 1);
        run.mockImplementationOnce(() => new Promise<void>(done => { finish = done; }));
        const pending = start();
        await start();
        expect(run).toHaveBeenCalledOnce();
        modal.close();
        expect(modal.isAborted()).toBe(false);
        finish();
        await pending;
    });

    it('rejects a second window and a change of book during the count', async () => {
        const { modal, plugin, start, run } = startFixture(async () => 1);
        const pending = start();
        plugin.settings.activeBookId = 'other';
        await pending;
        plugin.activeBeatsModal = { isProcessing: true } as SceneAnalysisProcessingModal;
        await start();
        expect(run).not.toHaveBeenCalled();
        expect(modal.isProcessing).toBe(false);
    });

    it('invalidates pending approval when AI is turned off and immediately back on', async () => {
        const { start, plugin, run } = startFixture(async () => 60);
        await start();
        plugin.settings.enableAiSceneAnalysis = false;
        revokePulsePermission(plugin);
        plugin.settings.enableAiSceneAnalysis = true;
        await FakeModal.opened[1].contentEl.buttonNamed('Continue').click();
        expect(run).not.toHaveBeenCalled();
        await start();
        await FakeModal.opened[2].contentEl.buttonNamed('Continue').click();
        expect(run).toHaveBeenCalledOnce();
    });

    it('rejects a larger or duplicate queue and latches withdrawal of permission', async () => {
        const { modal, plugin, start, run } = startFixture(async () => 2);
        const item = { id: 'a', label: 'A' };
        const next = { id: 'b', label: 'B' };
        const checks = vi.fn();
        run.mockImplementationOnce(async () => {
            expect(() => modal.setProcessingQueue([item, item])).toThrow();
            expect(() => modal.setProcessingQueue([item, next, { id: 'c', label: 'C' }])).toThrow();
            expect(modal.isAborted()).toBe(false);
            plugin.settings.enableAiSceneAnalysis = false;
            expect(modal.isAborted()).toBe(true);
            plugin.settings.enableAiSceneAnalysis = true;
            expect(modal.isAborted()).toBe(true);
            checks();
        });
        await start();
        expect(checks).toHaveBeenCalledOnce();
    });
});
